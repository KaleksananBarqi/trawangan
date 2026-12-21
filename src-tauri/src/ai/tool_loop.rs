//! Loop eksekusi multi-turn *tool calling* asinkron untuk `Rembug` (Fase 1 & Fase 2).
//!
//! Batas keras (`ADR-0035`):
//! - Maksimal `8` iterasi tool-call per giliran (`MAX_TOOL_ITERATIONS`)
//! - Timeout `10 detik` per eksekusi tool (`catalog::IN_PROCESS_TOOL_TIMEOUT`)
//! - Kebijakan mutasi independen (`read_only` | `ask` | `autonomous`) dengan `source_tag = 'chat'`
//! - *In-flight pause* via `oneshot` + `CancellationToken` + timeout 10 menit pada mode `ask`
//! - Aksi yang ditolak/tidak dicentang dikembalikan sebagai `{ "rejectedByUser": true }`

use crate::ai::context_guard::apply_context_budget_guard;
use crate::ai::protocols::{adapter_for_protocol, LlmWireAdapter};
use crate::ai::providers::{
    prune_old_attachments, ChatMessage, ChatToolCall, ChatToolResult, DeltaKind,
    ProviderCallConfig,
};
use crate::ai::{
    AiChatState, AiStreamEvent, MutationActionPreview, TokenUsage, APPROVAL_TIMEOUT,
    MAX_TOOL_ITERATIONS,
};
use crate::mcp::catalog::{execute_tool_in_process, is_mutation_tool, ToolDefinition, ToolExecOutput};
use crate::mcp::data::{ToolCallerPolicy, ToolSource};
use crate::mcp::state::McpContext;
use serde_json::json;
use std::collections::HashSet;
use std::time::Instant;
use tokio_util::sync::CancellationToken;

/// Hasil lengkap satu giliran (termasuk seluruh langkah tool yang telah dieksekusi).
#[derive(Debug)]
pub struct ToolLoopOutcome {
    pub final_content: String,
    pub final_reasoning: String,
    pub tool_calls_executed: Vec<ChatToolCall>,
    pub tool_results_executed: Vec<ChatToolResult>,
    pub usage: TokenUsage,
    pub finish_reason: Option<String>,
    pub cancelled: bool,
    pub escalated_autonomous: bool,
}

fn gen_batch_id() -> String {
    let mut rnd = [0u8; 4];
    let _ = getrandom::getrandom(&mut rnd);
    format!("mb_{}_{}", chrono::Utc::now().timestamp_millis(), hex::encode(rnd))
}

/// Menjalankan loop streaming + tool-calling *in-process* menggunakan adapter protokol produksi.
#[allow(clippy::too_many_arguments)]
pub async fn run_tool_loop<F>(
    ai_state: &AiChatState,
    thread_id: &str,
    mcp_ctx: &McpContext,
    protocol: &str,
    base_url: &str,
    model: &str,
    api_key: &str,
    system_prompt: &str,
    history: Vec<ChatMessage>,
    tools: &[ToolDefinition],
    initial_mutation_mode: &str,
    temperature: Option<f64>,
    max_tokens: Option<u32>,
    context_window: u32,
    cancel: &CancellationToken,
    emit: F,
) -> Result<ToolLoopOutcome, String>
where
    F: FnMut(AiStreamEvent) + Send,
{
    let adapter = adapter_for_protocol(protocol);
    run_tool_loop_with_adapter(
        &adapter,
        ai_state,
        thread_id,
        mcp_ctx,
        protocol,
        base_url,
        model,
        api_key,
        system_prompt,
        history,
        tools,
        initial_mutation_mode,
        temperature,
        max_tokens,
        context_window,
        cancel,
        emit,
    )
    .await
}

/// Menjalankan loop streaming + tool-calling *in-process* hingga model selesai menjawab,
/// user membatalkan stream, atau mencapai batas `MAX_TOOL_ITERATIONS`.
#[allow(clippy::too_many_arguments)]
pub async fn run_tool_loop_with_adapter<A, F>(
    adapter: &A,
    ai_state: &AiChatState,
    thread_id: &str,
    mcp_ctx: &McpContext,
    protocol: &str,
    base_url: &str,
    model: &str,
    api_key: &str,
    system_prompt: &str,
    mut history: Vec<ChatMessage>,
    tools: &[ToolDefinition],
    initial_mutation_mode: &str,
    temperature: Option<f64>,
    max_tokens: Option<u32>,
    context_window: u32,
    cancel: &CancellationToken,
    mut emit: F,
) -> Result<ToolLoopOutcome, String>
where
    A: LlmWireAdapter,
    F: FnMut(AiStreamEvent) + Send,
{
    let mut agg_content = String::new();
    let mut agg_reasoning = String::new();
    let mut agg_calls = Vec::new();
    let mut agg_results = Vec::new();
    let mut agg_usage = TokenUsage::default();
    let mut last_finish: Option<String> = None;
    let mut current_mode = initial_mutation_mode.trim().to_lowercase();
    let mut escalated_autonomous = false;

    // Pastikan gambar turn lama selalu di-prune menjadi placeholder teks
    prune_old_attachments(&mut history);

    for iter in 0..MAX_TOOL_ITERATIONS {
        if cancel.is_cancelled() {
            return Ok(ToolLoopOutcome {
                final_content: agg_content,
                final_reasoning: agg_reasoning,
                tool_calls_executed: agg_calls,
                tool_results_executed: agg_results,
                usage: agg_usage,
                finish_reason: last_finish,
                cancelled: true,
                escalated_autonomous,
            });
        }

        // Terapkan Context Budget Guard non-destruktif sebelum tiap panggilan LLM (ADR-0035 Fase 3)
        let compact_report =
            apply_context_budget_guard(system_prompt, tools, &mut history, context_window);
        if compact_report.compacted {
            emit(AiStreamEvent::ContextCompacted {
                dropped_messages: compact_report.dropped_messages,
                compacted_tool_outputs: compact_report.compacted_tool_outputs,
                estimated_tokens: compact_report.estimated_tokens,
                context_window: compact_report.context_window,
            });
        }

        let cfg = ProviderCallConfig {
            protocol,
            base_url,
            model,
            api_key,
            system_prompt,
            messages: &history,
            tools,
            temperature,
            max_tokens,
        };

        let mut on_delta = |delta: DeltaKind| match delta {
            DeltaKind::Text(d) => emit(AiStreamEvent::TextDelta { delta: d }),
            DeltaKind::Reasoning(d) => emit(AiStreamEvent::ReasoningDelta { delta: d }),
        };
        let turn = adapter
            .stream_turn(&ai_state.http_client, &cfg, cancel, &mut on_delta)
            .await?;

        agg_usage.prompt_tokens += turn.usage.prompt_tokens;
        agg_usage.completion_tokens += turn.usage.completion_tokens;
        if let Some(c) = turn.usage.cached_tokens {
            agg_usage.cached_tokens = Some(agg_usage.cached_tokens.unwrap_or(0) + c);
        }
        last_finish = turn.finish_reason.clone();

        if !turn.reasoning.is_empty() {
            if !agg_reasoning.is_empty() {
                agg_reasoning.push_str("\n\n");
            }
            agg_reasoning.push_str(&turn.reasoning);
        }
        if !turn.text.is_empty() {
            agg_content.push_str(&turn.text);
        }

        if turn.cancelled {
            return Ok(ToolLoopOutcome {
                final_content: agg_content,
                final_reasoning: agg_reasoning,
                tool_calls_executed: agg_calls,
                tool_results_executed: agg_results,
                usage: agg_usage,
                finish_reason: last_finish,
                cancelled: true,
                escalated_autonomous,
            });
        }

        if turn.tool_calls.is_empty() {
            break;
        }

        // Simpan pesan assistant berisi tool calls agar putaran berikutnya sah
        history.push(ChatMessage {
            role: "assistant".to_string(),
            content: turn.text,
            reasoning_content: if turn.reasoning.is_empty() {
                None
            } else {
                Some(turn.reasoning)
            },
            tool_calls: turn.tool_calls.clone(),
            tool_results: Vec::new(),
            attachments: Vec::new(),
        });

        // Kumpulkan aksi mutasi untuk kartu batch `Ask Before Mutate`
        let mutation_calls: Vec<&ChatToolCall> = turn
            .tool_calls
            .iter()
            .filter(|tc| is_mutation_tool(&tc.name))
            .collect();

        let mut approved_mutation_ids: Option<HashSet<String>> = None;
        let mut timed_out_batch = false;

        if !mutation_calls.is_empty() && current_mode == "ask" {
            let batch_id = gen_batch_id();
            let actions: Vec<MutationActionPreview> = mutation_calls
                .iter()
                .map(|tc| MutationActionPreview {
                    id: tc.id.clone(),
                    name: tc.name.clone(),
                    arguments: tc.arguments.clone(),
                })
                .collect();
            let rx = ai_state.register_approval(&batch_id, thread_id);
            emit(AiStreamEvent::MutationApprovalRequired {
                batch_id: batch_id.clone(),
                actions,
            });

            let decision_res = tokio::select! {
                _ = cancel.cancelled() => {
                    ai_state.remove_approval(&batch_id);
                    return Ok(ToolLoopOutcome {
                        final_content: agg_content,
                        final_reasoning: agg_reasoning,
                        tool_calls_executed: agg_calls,
                        tool_results_executed: agg_results,
                        usage: agg_usage,
                        finish_reason: last_finish,
                        cancelled: true,
                        escalated_autonomous,
                    });
                }
                _ = tokio::time::sleep(APPROVAL_TIMEOUT) => {
                    ai_state.remove_approval(&batch_id);
                    None
                }
                r = rx => r.ok(),
            };

            match decision_res {
                Some(dec) => {
                    let approved_set: HashSet<String> = if dec.rejected_all {
                        HashSet::new()
                    } else {
                        dec.approved_ids.into_iter().collect()
                    };
                    if dec.approve_thread_autonomous && !dec.rejected_all {
                        current_mode = "autonomous".to_string();
                        escalated_autonomous = true;
                    }
                    let approved_count = mutation_calls
                        .iter()
                        .filter(|tc| approved_set.contains(&tc.id))
                        .count();
                    let rejected_count = mutation_calls.len().saturating_sub(approved_count);
                    emit(AiStreamEvent::MutationBatchResolved {
                        batch_id,
                        approved_count,
                        rejected_count,
                        escalated_autonomous,
                    });
                    approved_mutation_ids = Some(approved_set);
                }
                None => {
                    timed_out_batch = true;
                    emit(AiStreamEvent::MutationBatchResolved {
                        batch_id,
                        approved_count: 0,
                        rejected_count: mutation_calls.len(),
                        escalated_autonomous: false,
                    });
                    approved_mutation_ids = Some(HashSet::new());
                }
            }
        }

        let mut step_results = Vec::with_capacity(turn.tool_calls.len());
        for tc in &turn.tool_calls {
            if cancel.is_cancelled() {
                return Ok(ToolLoopOutcome {
                    final_content: agg_content,
                    final_reasoning: agg_reasoning,
                    tool_calls_executed: agg_calls,
                    tool_results_executed: agg_results,
                    usage: agg_usage,
                    finish_reason: last_finish,
                    cancelled: true,
                    escalated_autonomous,
                });
            }

            let is_mut = is_mutation_tool(&tc.name);

            // Jika aksi mutasi ditolak / tidak dicentang / timeout pada kartu batch
            if is_mut {
                if let Some(ref approved) = approved_mutation_ids {
                    if !approved.contains(&tc.id) {
                        let reason = if timed_out_batch {
                            "Persetujuan batch kedaluwarsa (melewati batas 10 menit)."
                        } else {
                            "Ditolak oleh pengguna."
                        };
                        let payload_text =
                            json!({ "rejectedByUser": true, "reason": reason }).to_string();
                        emit(AiStreamEvent::ToolCallStart {
                            id: tc.id.clone(),
                            name: tc.name.clone(),
                            arguments: tc.arguments.clone(),
                        });
                        emit(AiStreamEvent::ToolCallResult {
                            id: tc.id.clone(),
                            name: tc.name.clone(),
                            ok: false,
                            duration_ms: 0,
                            summary: reason.to_string(),
                        });
                        agg_calls.push(tc.clone());
                        let tr = ChatToolResult {
                            tool_call_id: tc.id.clone(),
                            name: tc.name.clone(),
                            content: payload_text,
                        };
                        agg_results.push(tr.clone());
                        step_results.push(tr);
                        continue;
                    }
                }
            }

            emit(AiStreamEvent::ToolCallStart {
                id: tc.id.clone(),
                name: tc.name.clone(),
                arguments: tc.arguments.clone(),
            });

            let allow_mutations = current_mode == "ask" || current_mode == "autonomous";
            let policy = ToolCallerPolicy {
                allow_mutations,
                source_tag: ToolSource::Chat,
            };

            let started = Instant::now();
            let res = tokio::select! {
                _ = cancel.cancelled() => {
                    return Ok(ToolLoopOutcome {
                        final_content: agg_content,
                        final_reasoning: agg_reasoning,
                        tool_calls_executed: agg_calls,
                        tool_results_executed: agg_results,
                        usage: agg_usage,
                        finish_reason: last_finish,
                        cancelled: true,
                        escalated_autonomous,
                    });
                }
                r = execute_tool_in_process(
                    mcp_ctx,
                    policy,
                    &tc.name,
                    tc.arguments.clone(),
                ) => r,
            };

            let duration_ms = started.elapsed().as_millis() as u64;
            let (ok, payload_text, summary) = match res {
                Ok(ToolExecOutput::Json(val)) => {
                    let s = serde_json::to_string(&val).unwrap_or_else(|_| "{}".to_string());
                    let short = format!("{} byte", s.len());
                    (true, truncate_tool_payload(&s), short)
                }
                Ok(ToolExecOutput::ImageAndJson { meta, .. }) => {
                    let s = serde_json::to_string(&meta).unwrap_or_else(|_| "{}".to_string());
                    (true, truncate_tool_payload(&s), "snapshot metadata".to_string())
                }
                Err(err) => (
                    false,
                    json!({ "error": err }).to_string(),
                    truncate_summary(&err),
                ),
            };

            emit(AiStreamEvent::ToolCallResult {
                id: tc.id.clone(),
                name: tc.name.clone(),
                ok,
                duration_ms,
                summary,
            });

            agg_calls.push(tc.clone());
            let tr = ChatToolResult {
                tool_call_id: tc.id.clone(),
                name: tc.name.clone(),
                content: payload_text,
            };
            agg_results.push(tr.clone());
            step_results.push(tr);
        }

        history.push(ChatMessage {
            role: "tool".to_string(),
            content: String::new(),
            reasoning_content: None,
            tool_calls: Vec::new(),
            tool_results: step_results,
            attachments: Vec::new(),
        });

        if iter + 1 == MAX_TOOL_ITERATIONS {
            let note = "\n\n*(Batas 8 iterasi pemanggilan tool tercapai untuk giliran ini.)*";
            agg_content.push_str(note);
            emit(AiStreamEvent::TextDelta {
                delta: note.to_string(),
            });
        }
    }

    if agg_usage.prompt_tokens > 0 || agg_usage.completion_tokens > 0 {
        emit(AiStreamEvent::Usage {
            prompt_tokens: agg_usage.prompt_tokens,
            completion_tokens: agg_usage.completion_tokens,
            cached_tokens: agg_usage.cached_tokens,
        });
    }

    Ok(ToolLoopOutcome {
        final_content: agg_content,
        final_reasoning: agg_reasoning,
        tool_calls_executed: agg_calls,
        tool_results_executed: agg_results,
        usage: agg_usage,
        finish_reason: last_finish,
        cancelled: false,
        escalated_autonomous,
    })
}

fn truncate_tool_payload(raw: &str) -> String {
    const MAX_CHARS: usize = 24_000;
    if raw.chars().count() <= MAX_CHARS {
        raw.to_string()
    } else {
        format!(
            "{}...(truncated)",
            raw.chars().take(MAX_CHARS).collect::<String>()
        )
    }
}

fn truncate_summary(raw: &str) -> String {
    if raw.chars().count() <= 120 {
        raw.to_string()
    } else {
        format!("{}...", raw.chars().take(120).collect::<String>())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ai::MutationBatchDecision;

    #[test]
    fn test_approval_register_resolve_and_cancel() {
        let state = AiChatState::new();
        let mut rx = state.register_approval("batch_1", "thr_a");
        assert!(state.resolve_approval(
            "batch_1",
            MutationBatchDecision {
                approved_ids: vec!["call_1".to_string()],
                approve_thread_autonomous: false,
                rejected_all: false,
            }
        ));
        let dec = rx.try_recv().unwrap();
        assert_eq!(dec.approved_ids, vec!["call_1"]);
        assert!(!dec.rejected_all);

        // Hapus per thread membatalkan approval yang menunggu
        let mut rx2 = state.register_approval("batch_2", "thr_b");
        state.cancel_thread_approvals("thr_b");
        assert!(rx2.try_recv().is_err());
    }
}
