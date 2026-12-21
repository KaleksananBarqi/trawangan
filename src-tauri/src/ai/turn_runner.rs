//! Orkestrator satu giliran percakapan `Rembug` (terpisah dari binding `#[tauri::command]`).
//!
//! Menampung validasi lampiran gambar, perakitan riwayat DB -> `ChatMessage`,
//! resolusi *Dynamic Toolset*, komposisi *system prompt*, dan persistensi hasil streaming
//! melalui sink event abstrak (`FnMut(AiStreamEvent)`) agar mudah diuji tanpa `tauri::ipc::Channel`.

use crate::ai::context_guard::{resolve_context_window, COMPACT_SCHEMA_WINDOW_THRESHOLD};
use crate::ai::personas::{compose_system_prompt, RembugPersonaView};
use crate::ai::providers::{ChatMessage, ChatToolCall, ChatToolResult, ImageAttachment};
use crate::ai::tool_loop::run_tool_loop_with_adapter;
use crate::ai::protocols::{adapter_for_protocol, LlmWireAdapter};
use crate::ai::{
    AiChatState, AiStreamEvent, MAX_ATTACHMENTS_PER_MESSAGE, MAX_ATTACHMENT_BYTES,
    MAX_TOTAL_ATTACHMENTS_BYTES,
};
use crate::db::ai_chat::{insert_message, update_thread, AiMessage, AiProfileRecord};
use crate::db::DbState;
use crate::mcp::catalog::{
    all_tool_definitions, build_compact_chart_context_text, compact_tool_schema,
    filter_tools_for_profile, ToolDefinition, ToolsetProfile, CORE_MUTATION_TOOLS,
};
use crate::mcp::state::McpContext;
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use serde::Deserialize;
use serde_json::{json, Value};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageAttachmentInput {
    pub mime_type: String,
    pub data_base64: String,
    pub thumb_file: Option<String>,
    pub label: Option<String>,
}

/// Memvalidasi jumlah, MIME type, dan batas ukuran (2 MB/file, 4 MB total) lampiran gambar.
pub fn validate_attachments(
    inputs: &[ImageAttachmentInput],
) -> Result<Vec<ImageAttachment>, String> {
    if inputs.len() > MAX_ATTACHMENTS_PER_MESSAGE {
        return Err(format!(
            "Maksimal {MAX_ATTACHMENTS_PER_MESSAGE} lampiran gambar per pesan."
        ));
    }
    let mut total_bytes: usize = 0;
    let mut out = Vec::with_capacity(inputs.len());
    for (idx, item) in inputs.iter().enumerate() {
        let mime = item.mime_type.trim().to_lowercase();
        if !matches!(mime.as_str(), "image/png" | "image/jpeg" | "image/webp") {
            return Err(format!(
                "Lampiran #{} memakai format '{}' yang tidak didukung (gunakan PNG/JPEG/WebP).",
                idx + 1,
                mime
            ));
        }
        let clean_b64 = item
            .data_base64
            .trim()
            .split_once(",")
            .map(|(_, rest)| rest)
            .unwrap_or(item.data_base64.trim());
        let decoded = BASE64
            .decode(clean_b64)
            .map_err(|e| format!("Data base64 lampiran #{} tidak valid: {e}", idx + 1))?;
        if decoded.len() > MAX_ATTACHMENT_BYTES {
            return Err(format!(
                "Ukuran lampiran #{} melebihi batas maksimal 2 MB.",
                idx + 1
            ));
        }
        total_bytes += decoded.len();
        if total_bytes > MAX_TOTAL_ATTACHMENTS_BYTES {
            return Err("Total ukuran lampiran melebihi batas maksimal 4 MB per pesan.".to_string());
        }
        out.push(ImageAttachment {
            mime_type: mime,
            data_base64: clean_b64.to_string(),
        });
    }
    Ok(out)
}

/// Mengonversi baris riwayat SQLite menjadi vektor `ChatMessage` yang siap dikirim ke adapter LLM.
pub fn build_history_from_db(
    rows: &[AiMessage],
    active_attachments: Vec<ImageAttachment>,
) -> Vec<ChatMessage> {
    let last_idx = rows.len().saturating_sub(1);
    let mut history = Vec::with_capacity(rows.len());
    for (idx, m) in rows.iter().enumerate() {
        let tool_calls: Vec<ChatToolCall> = m
            .tool_calls_json
            .as_deref()
            .and_then(|s| serde_json::from_str::<Vec<Value>>(s).ok())
            .map(|arr| {
                arr.into_iter()
                    .filter_map(|v| {
                        Some(ChatToolCall {
                            id: v.get("id")?.as_str()?.to_string(),
                            name: v.get("name")?.as_str()?.to_string(),
                            arguments: v.get("arguments").cloned().unwrap_or_else(|| json!({})),
                        })
                    })
                    .collect()
            })
            .unwrap_or_default();

        let tool_results: Vec<ChatToolResult> = m
            .tool_results_json
            .as_deref()
            .and_then(|s| serde_json::from_str::<Vec<Value>>(s).ok())
            .map(|arr| {
                arr.into_iter()
                    .filter_map(|v| {
                        Some(ChatToolResult {
                            tool_call_id: v.get("toolCallId")?.as_str()?.to_string(),
                            name: v.get("name")?.as_str()?.to_string(),
                            content: v.get("content")?.as_str()?.to_string(),
                        })
                    })
                    .collect()
            })
            .unwrap_or_default();

        let attachments = if idx == last_idx && m.role == "user" {
            active_attachments.clone()
        } else {
            Vec::new()
        };

        // Beri catatan placeholder ringan bila pesan user lama punya metadata lampiran
        let content = if idx != last_idx && m.role == "user" && m.attachments_json.is_some() {
            format!("{}\n[Lampiran gambar sebelumnya]", m.content)
        } else {
            m.content.clone()
        };

        // Untuk pesan assistant dengan riwayat tool calls, pertahankan `tool_calls`
        // (dan `reasoning_content` untuk DeepSeek) lalu pisahkan `tool_results` ke pesan `role: "tool"`.
        if m.role == "assistant" {
            let has_paired_results = !tool_calls.is_empty() && !tool_results.is_empty();
            history.push(ChatMessage {
                role: m.role.clone(),
                content,
                reasoning_content: m.reasoning_content.clone(),
                tool_calls: if has_paired_results {
                    tool_calls
                } else {
                    Vec::new()
                },
                tool_results: Vec::new(),
                attachments: Vec::new(),
            });
            if has_paired_results {
                history.push(ChatMessage {
                    role: "tool".to_string(),
                    content: String::new(),
                    reasoning_content: None,
                    tool_calls: Vec::new(),
                    tool_results,
                    attachments: Vec::new(),
                });
            }
        } else {
            history.push(ChatMessage {
                role: m.role.clone(),
                content,
                reasoning_content: m.reasoning_content.clone(),
                tool_calls,
                tool_results,
                attachments,
            });
        }
    }
    history
}

/// Menentukan daftar tool aktif sesuai profil, mode mutasi, dan ukuran *context window*.
pub fn resolve_active_tools(
    supports_tools: bool,
    toolset_raw: &str,
    mutation_mode: &str,
    context_window: u32,
) -> (Vec<ToolDefinition>, bool) {
    if !supports_tools {
        return (Vec::new(), false);
    }
    let profile = ToolsetProfile::parse(toolset_raw);
    if matches!(profile, ToolsetProfile::NoTools) {
        return (Vec::new(), false);
    }
    let allow_mutations = mutation_mode == "ask" || mutation_mode == "autonomous";
    let mut tools = filter_tools_for_profile(profile, allow_mutations);
    if allow_mutations {
        match profile {
            ToolsetProfile::CoreReadOnly => {
                for def in all_tool_definitions() {
                    if def.is_mutation
                        && CORE_MUTATION_TOOLS.contains(&def.name)
                        && !tools.iter().any(|t| t.name == def.name)
                    {
                        tools.push(def);
                    }
                }
            }
            ToolsetProfile::FullReadOnly => {
                for def in all_tool_definitions() {
                    if def.is_mutation && !tools.iter().any(|t| t.name == def.name) {
                        tools.push(def);
                    }
                }
            }
            ToolsetProfile::FullWithMutations | ToolsetProfile::NoTools => {}
        }
    }

    let is_compact = context_window <= COMPACT_SCHEMA_WINDOW_THRESHOLD;
    if is_compact {
        tools = tools.iter().map(compact_tool_schema).collect();
    }
    (tools, is_compact)
}

/// Menjalankan satu giliran `Rembug` dengan adapter protokol produksi.
#[allow(clippy::too_many_arguments)]
pub async fn execute_rembug_turn<F>(
    db: &DbState,
    ai_state: &AiChatState,
    mcp_ctx: &McpContext,
    thread_id_str: &str,
    profile_rec: &AiProfileRecord,
    api_key: &str,
    persona: &RembugPersonaView,
    effective_mode: &str,
    include_auto_context: bool,
    auto_context_text: Option<&str>,
    history: Vec<ChatMessage>,
    emit: F,
) -> Result<(), String>
where
    F: FnMut(AiStreamEvent) + Send,
{
    let adapter = adapter_for_protocol(&profile_rec.public.protocol);
    execute_rembug_turn_with_adapter(
        &adapter,
        db,
        ai_state,
        mcp_ctx,
        thread_id_str,
        profile_rec,
        api_key,
        persona,
        effective_mode,
        include_auto_context,
        auto_context_text,
        history,
        emit,
    )
    .await
}

/// Versi dapat-disuntik (*injectable*) dari `execute_rembug_turn` untuk uji integrasi via `MockWireAdapter`.
#[allow(clippy::too_many_arguments)]
pub async fn execute_rembug_turn_with_adapter<A, F>(
    adapter: &A,
    db: &DbState,
    ai_state: &AiChatState,
    mcp_ctx: &McpContext,
    thread_id_str: &str,
    profile_rec: &AiProfileRecord,
    api_key: &str,
    persona: &RembugPersonaView,
    effective_mode: &str,
    include_auto_context: bool,
    auto_context_text: Option<&str>,
    history: Vec<ChatMessage>,
    mut emit: F,
) -> Result<(), String>
where
    A: LlmWireAdapter,
    F: FnMut(AiStreamEvent) + Send,
{
    let auto_context = if include_auto_context {
        if let Some(txt) = auto_context_text.filter(|s| !s.trim().is_empty()) {
            Some(txt.to_string())
        } else {
            let live_txt = build_compact_chart_context_text(mcp_ctx).await;
            if live_txt.is_empty() {
                None
            } else {
                Some(live_txt)
            }
        }
    } else if !profile_rec.public.supports_tools {
        let live_txt = build_compact_chart_context_text(mcp_ctx).await;
        if live_txt.is_empty() {
            None
        } else {
            Some(live_txt)
        }
    } else {
        None
    };

    let context_window = resolve_context_window(
        profile_rec.public.context_window,
        &profile_rec.public.protocol,
        &profile_rec.public.base_url,
    );

    let (tools, _is_compact) = resolve_active_tools(
        profile_rec.public.supports_tools,
        &profile_rec.public.toolset_profile,
        effective_mode,
        context_window,
    );

    let system_prompt = compose_system_prompt(
        persona,
        auto_context.as_deref(),
        profile_rec.public.supports_tools,
        !tools.is_empty(),
    );

    let (stream_seq, cancel_token) = ai_state.begin_stream(thread_id_str);
    let thread_id = thread_id_str.to_string();

    let loop_res = run_tool_loop_with_adapter(
        adapter,
        ai_state,
        &thread_id,
        mcp_ctx,
        &profile_rec.public.protocol,
        &profile_rec.public.base_url,
        &profile_rec.public.model,
        api_key,
        &system_prompt,
        history,
        &tools,
        effective_mode,
        profile_rec.public.temperature,
        profile_rec.public.max_tokens,
        context_window,
        &cancel_token,
        |ev| emit(ev),
    )
    .await;

    ai_state.finish_stream(&thread_id, stream_seq);

    match loop_res {
        Ok(outcome) => {
            if outcome.escalated_autonomous {
                if let Ok(conn) = db.conn.lock() {
                    let _ = update_thread(
                        &conn,
                        &thread_id,
                        None,
                        None,
                        None,
                        Some("autonomous"),
                        None,
                        None,
                    );
                }
            }

            let tool_calls_json = if outcome.tool_calls_executed.is_empty() {
                None
            } else {
                serde_json::to_string(
                    &outcome
                        .tool_calls_executed
                        .iter()
                        .map(|tc| json!({ "id": tc.id, "name": tc.name, "arguments": tc.arguments }))
                        .collect::<Vec<_>>(),
                )
                .ok()
            };
            let tool_results_json = if outcome.tool_results_executed.is_empty() {
                None
            } else {
                serde_json::to_string(
                    &outcome
                        .tool_results_executed
                        .iter()
                        .map(|tr| json!({ "toolCallId": tr.tool_call_id, "name": tr.name, "content": tr.content }))
                        .collect::<Vec<_>>(),
                )
                .ok()
            };
            let usage_json =
                if outcome.usage.prompt_tokens > 0 || outcome.usage.completion_tokens > 0 {
                    serde_json::to_string(&outcome.usage).ok()
                } else {
                    None
                };

            let saved_msg = if !outcome.final_content.is_empty()
                || !outcome.final_reasoning.is_empty()
                || !outcome.tool_calls_executed.is_empty()
            {
                let conn = db
                    .conn
                    .lock()
                    .map_err(|_| "Kunci database SQLite sedang sibuk.".to_string())?;
                Some(
                    insert_message(
                        &conn,
                        &thread_id,
                        "assistant",
                        &outcome.final_content,
                        if outcome.final_reasoning.is_empty() {
                            None
                        } else {
                            Some(&outcome.final_reasoning)
                        },
                        None,
                        tool_calls_json.as_deref(),
                        tool_results_json.as_deref(),
                        usage_json.as_deref(),
                    )
                    .map_err(|e| format!("Gagal menyimpan respons asisten: {e}"))?,
                )
            } else {
                None
            };

            if outcome.cancelled {
                emit(AiStreamEvent::Cancelled);
            } else {
                emit(AiStreamEvent::Done {
                    message_id: saved_msg.map(|m| m.id).unwrap_or_default(),
                    finish_reason: outcome.finish_reason,
                });
            }
            Ok(())
        }
        Err(err) => {
            emit(AiStreamEvent::Error {
                message: err.clone(),
            });
            Err(err)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ai::providers::{DeltaKind, ProviderCallConfig, StreamTurnOutput};
    use crate::ai::protocols::WireBoxFuture;
    use crate::ai::TokenUsage;
    use crate::db::ai_chat::{create_thread, AiProfilePublic};
    use crate::db::init_connection;
    use std::path::PathBuf;
    use std::sync::Mutex;
    use tokio_util::sync::CancellationToken;

    struct MockWireAdapter {
        text: &'static str,
    }

    impl LlmWireAdapter for MockWireAdapter {
        fn stream_turn<'a>(
            &'a self,
            _client: &'a reqwest::Client,
            _cfg: &'a ProviderCallConfig<'a>,
            cancel: &'a CancellationToken,
            on_delta: &'a mut (dyn FnMut(DeltaKind) + Send),
        ) -> WireBoxFuture<'a, Result<StreamTurnOutput, String>> {
            let text = self.text;
            Box::pin(async move {
                if cancel.is_cancelled() {
                    return Ok(StreamTurnOutput {
                        cancelled: true,
                        ..Default::default()
                    });
                }
                on_delta(DeltaKind::Text(text.to_string()));
                Ok(StreamTurnOutput {
                    text: text.to_string(),
                    usage: TokenUsage {
                        prompt_tokens: 10,
                        completion_tokens: 5,
                        cached_tokens: None,
                    },
                    finish_reason: Some("stop".to_string()),
                    ..Default::default()
                })
            })
        }

        fn fetch_models<'a>(
            &'a self,
            _client: &'a reqwest::Client,
            _base_url: &'a str,
            _api_key: &'a str,
        ) -> WireBoxFuture<'a, Result<Vec<String>, String>> {
            Box::pin(async { Ok(vec!["mock-model".to_string()]) })
        }
    }

    #[test]
    fn test_build_history_from_db_replays_tool_calls_and_reasoning() {
        let rows = vec![
            AiMessage {
                id: "m1".to_string(),
                thread_id: "t1".to_string(),
                role: "user".to_string(),
                content: "Cek BTC".to_string(),
                reasoning_content: None,
                attachments_json: None,
                tool_calls_json: None,
                tool_results_json: None,
                usage_json: None,
                created_at: 1,
            },
            AiMessage {
                id: "m2".to_string(),
                thread_id: "t1".to_string(),
                role: "assistant".to_string(),
                content: "BTC bullish.".to_string(),
                reasoning_content: Some("Analisa struktur dulu.".to_string()),
                attachments_json: None,
                tool_calls_json: Some(
                    r#"[{"id":"tc1","name":"get_terminal_context","arguments":{}}]"#.to_string(),
                ),
                tool_results_json: Some(
                    r#"[{"toolCallId":"tc1","name":"get_terminal_context","content":"{\"ok\":true}"}]"#
                        .to_string(),
                ),
                usage_json: None,
                created_at: 2,
            },
            AiMessage {
                id: "m3".to_string(),
                thread_id: "t1".to_string(),
                role: "user".to_string(),
                content: "Lanjutkan".to_string(),
                reasoning_content: None,
                attachments_json: None,
                tool_calls_json: None,
                tool_results_json: None,
                usage_json: None,
                created_at: 3,
            },
        ];

        let history = build_history_from_db(&rows, Vec::new());
        assert_eq!(history.len(), 4);
        assert_eq!(history[1].role, "assistant");
        assert_eq!(history[1].tool_calls.len(), 1);
        assert_eq!(history[1].reasoning_content.as_deref(), Some("Analisa struktur dulu."));
        assert_eq!(history[2].role, "tool");
        assert_eq!(history[2].tool_results.len(), 1);
        assert_eq!(history[2].tool_results[0].tool_call_id, "tc1");
        assert_eq!(history[3].role, "user");
    }

    #[test]
    fn test_validate_attachments_rejects_bad_mime_and_too_many() {
        let bad_mime = vec![ImageAttachmentInput {
            mime_type: "image/gif".to_string(),
            data_base64: "AAAA".to_string(),
            thumb_file: None,
            label: None,
        }];
        assert!(validate_attachments(&bad_mime).is_err());

        let too_many: Vec<ImageAttachmentInput> = (0..4)
            .map(|_| ImageAttachmentInput {
                mime_type: "image/png".to_string(),
                data_base64: "AAAA".to_string(),
                thumb_file: None,
                label: None,
            })
            .collect();
        assert!(validate_attachments(&too_many).is_err());
    }

    #[tokio::test]
    async fn test_execute_rembug_turn_with_mock_adapter_persists_message() {
        let conn = rusqlite::Connection::open_in_memory().unwrap();
        init_connection(&conn).unwrap();
        let thread = create_thread(&conn, "Uji Runner", None, Some("kresna"), None, None).unwrap();
        let db = DbState {
            conn: Mutex::new(conn),
            app_data_dir: PathBuf::from("/tmp/trawangan_runner_test"),
        };
        let ai_state = AiChatState::new();
        let mcp_ctx = McpContext::new(
            PathBuf::from("/tmp/trawangan_runner_test"),
            PathBuf::from("/tmp/trawangan_runner_test/trawangan.db"),
            None,
        );
        let profile = AiProfileRecord {
            public: AiProfilePublic {
                id: "p1".to_string(),
                name: "Mock".to_string(),
                protocol: "openai_compat".to_string(),
                base_url: "http://127.0.0.1:11434/v1".to_string(),
                model: "mock-model".to_string(),
                has_api_key: false,
                api_key_hint: String::new(),
                allow_insecure_http: false,
                supports_tools: true,
                supports_vision: false,
                toolset_profile: "core_read_only".to_string(),
                temperature: None,
                max_tokens: None,
                context_window: Some(16_384),
                is_default: true,
                created_at: 0,
                updated_at: 0,
            },
            api_key_enc: String::new(),
        };
        let persona = RembugPersonaView {
            id: "kresna".to_string(),
            name: "Kresna".to_string(),
            script_glyph: None,
            description: "Test".to_string(),
            system_prompt: "Ringkas.".to_string(),
            is_builtin: true,
            forked_from: None,
        };
        let history = vec![ChatMessage {
            role: "user".to_string(),
            content: "Halo".to_string(),
            reasoning_content: None,
            tool_calls: Vec::new(),
            tool_results: Vec::new(),
            attachments: Vec::new(),
        }];

        let mut events = Vec::new();
        execute_rembug_turn_with_adapter(
            &MockWireAdapter { text: "Siap!" },
            &db,
            &ai_state,
            &mcp_ctx,
            &thread.id,
            &profile,
            "",
            &persona,
            "read_only",
            false,
            None,
            history,
            |ev| events.push(ev),
        )
        .await
        .unwrap();

        assert!(events.iter().any(|e| matches!(e, AiStreamEvent::Done { .. })));
        let conn = db.conn.lock().unwrap();
        let saved = crate::db::ai_chat::list_messages(&conn, &thread.id).unwrap();
        assert_eq!(saved.len(), 1);
        assert_eq!(saved[0].role, "assistant");
        assert_eq!(saved[0].content, "Siap!");
    }
}
