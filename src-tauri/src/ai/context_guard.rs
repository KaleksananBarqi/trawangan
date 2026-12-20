//! Estimator token ringan & *Context Budget Guard* non-destruktif untuk `Rembug` (Fase 3).
//!
//! Tanpa crate tokenizer eksternal (`ADR-0003`):
//! - Estimasi teks: `ceil(chars / 4)`
//! - Estimasi beban tool schema: serialisasi JSON `parameters` + nama + deskripsi
//! - Estimasi lampiran gambar: bobot tetap `768` token per gambar aktif
//! - Ambang pemadatan otomatis: `>= 75%` dari `context_window` profil

use crate::ai::providers::ChatMessage;
use crate::mcp::catalog::ToolDefinition;
use serde::Serialize;

/// Ambang rasio konteks untuk mulai memadatkan payload (ADR-0035 Fase 3: 75%).
pub const COMPACTION_THRESHOLD_RATIO: f64 = 0.75;

/// Ambang *Compact Tool Schema* otomatis untuk model lokal (ADR-0035 Fase 3: `<= 16384`).
pub const COMPACT_SCHEMA_WINDOW_THRESHOLD: u32 = 16_384;

/// Estimasi bobot token per lampiran gambar aktif.
pub const ESTIMATED_IMAGE_TOKENS: u64 = 768;

/// Laporan hasil pemadatan non-destruktif (riwayat SQLite tidak pernah diubah).
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompactionReport {
    pub compacted: bool,
    pub dropped_messages: usize,
    pub compacted_tool_outputs: usize,
    pub estimated_tokens: u64,
    pub context_window: u32,
}

/// Menentukan kapasitas `context_window` efektif dari profil atau fallback cerdas berdasar protokol/URL.
pub fn resolve_context_window(
    configured: Option<u32>,
    protocol: &str,
    base_url: &str,
) -> u32 {
    if let Some(cw) = configured {
        if cw >= 512 {
            return cw;
        }
    }
    let url_lower = base_url.to_lowercase();
    if url_lower.contains("127.0.0.1")
        || url_lower.contains("localhost")
        || url_lower.contains("::1")
        || url_lower.contains("192.168.")
        || url_lower.contains("10.")
    {
        return 16_384;
    }
    match protocol.trim().to_lowercase().as_str() {
        "anthropic" => 200_000,
        "gemini" => 1_000_000,
        _ => {
            if url_lower.contains("groq.com") {
                32_768
            } else {
                128_000
            }
        }
    }
}

/// Estimasi token cepat tanpa tokenizer eksternal: `ceil(chars / 4)`.
pub fn estimate_text_tokens(text: &str) -> u64 {
    let chars = text.chars().count() as u64;
    if chars == 0 {
        0
    } else {
        (chars + 3) / 4
    }
}

/// Estimasi total beban token JSON Schema untuk sekumpulan tool.
pub fn estimate_tools_tokens(tools: &[ToolDefinition]) -> u64 {
    if tools.is_empty() {
        return 0;
    }
    let mut total = 0u64;
    for t in tools {
        let params_len = serde_json::to_string(&t.parameters)
            .map(|s| s.chars().count() as u64)
            .unwrap_or(0);
        let meta_len = (t.name.chars().count() + t.description.chars().count()) as u64;
        // Overhead struktural definisi function per tool (~16 token)
        total += ((meta_len + params_len + 3) / 4) + 16;
    }
    total
}

/// Estimasi token satu pesan dalam riwayat percakapan.
pub fn estimate_message_tokens(msg: &ChatMessage) -> u64 {
    let mut total = 4; // Overhead role & pembungkus
    total += estimate_text_tokens(&msg.content);
    if let Some(ref r) = msg.reasoning_content {
        total += estimate_text_tokens(r);
    }
    for tc in &msg.tool_calls {
        total += estimate_text_tokens(&tc.name);
        if let Ok(s) = serde_json::to_string(&tc.arguments) {
            total += estimate_text_tokens(&s);
        }
    }
    for tr in &msg.tool_results {
        total += estimate_text_tokens(&tr.name) + estimate_text_tokens(&tr.content);
    }
    total += (msg.attachments.len() as u64) * ESTIMATED_IMAGE_TOKENS;
    total
}

/// Estimasi total token payload satu request (system + tools + history).
pub fn estimate_request_tokens(
    system_prompt: &str,
    tools: &[ToolDefinition],
    history: &[ChatMessage],
) -> u64 {
    let mut total = estimate_text_tokens(system_prompt) + estimate_tools_tokens(tools);
    for m in history {
        total += estimate_message_tokens(m);
    }
    total
}

/// Memeriksa & memadatkan `history` secara non-destruktif saat payload `>= 75%` dari `context_window`.
///
/// Urutan strategi:
/// 1. Ringkas `tool_results` pada turn lama (pertahankan turn tool paling baru).
/// 2. Hapus pesan tertua (*sliding window*) sambil menjaga minimal 2 pesan terbaru (atau pesan terakhir).
pub fn apply_context_budget_guard(
    system_prompt: &str,
    tools: &[ToolDefinition],
    history: &mut Vec<ChatMessage>,
    context_window: u32,
) -> CompactionReport {
    let budget = ((context_window as f64) * COMPACTION_THRESHOLD_RATIO).floor() as u64;
    let initial_tokens = estimate_request_tokens(system_prompt, tools, history);
    if initial_tokens <= budget || history.is_empty() {
        return CompactionReport {
            compacted: false,
            dropped_messages: 0,
            compacted_tool_outputs: 0,
            estimated_tokens: initial_tokens,
            context_window,
        };
    }

    let mut compacted_tool_outputs = 0usize;
    let mut dropped_messages = 0usize;

    // Cari indeks pesan `tool` terakhir agar hasil tool terbaru tetap utuh
    let last_tool_idx = history.iter().rposition(|m| m.role == "tool");
    for (idx, msg) in history.iter_mut().enumerate() {
        if msg.role == "tool" {
            if Some(idx) == last_tool_idx {
                continue;
            }
            for tr in &mut msg.tool_results {
                let placeholder = format!("[Hasil {} sebelumnya dipadatkan]", tr.name);
                if tr.content.chars().count() > placeholder.chars().count() + 20 {
                    tr.content = placeholder;
                    compacted_tool_outputs += 1;
                }
            }
        }
    }

    // Juga padatkan `reasoning_content` pada turn assistant lama bila masih melebihi anggaran
    if estimate_request_tokens(system_prompt, tools, history) > budget {
        let len = history.len();
        let keep_from = len.saturating_sub(2);
        for msg in history.iter_mut().take(keep_from) {
            if msg.role == "assistant" {
                if let Some(ref r) = msg.reasoning_content {
                    if r.chars().count() > 160 {
                        msg.reasoning_content = None;
                    }
                }
            }
        }
    }

    // Sliding window: buang pesan tertua hingga muat (minimal sisakan 2 pesan terakhir)
    while history.len() > 2 && estimate_request_tokens(system_prompt, tools, history) > budget {
        history.remove(0);
        dropped_messages += 1;
    }

    // Hindari meninggalkan pesan `tool` atau `assistant` yatim di kepala history setelah drop
    while history.len() > 1 && history.first().map(|m| m.role.as_str()) == Some("tool") {
        history.remove(0);
        dropped_messages += 1;
    }

    let final_tokens = estimate_request_tokens(system_prompt, tools, history);
    CompactionReport {
        compacted: compacted_tool_outputs > 0 || dropped_messages > 0,
        dropped_messages,
        compacted_tool_outputs,
        estimated_tokens: final_tokens,
        context_window,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ai::providers::ChatToolResult;
    use crate::mcp::catalog::{all_tool_definitions, compact_tool_schema};

    #[test]
    fn test_estimate_text_tokens_and_context_window_fallback() {
        assert_eq!(estimate_text_tokens(""), 0);
        assert_eq!(estimate_text_tokens("abcd"), 1);
        assert_eq!(estimate_text_tokens("abcde"), 2);

        assert_eq!(resolve_context_window(Some(32768), "openai_compat", "http://127.0.0.1:11434/v1"), 32768);
        assert_eq!(resolve_context_window(None, "openai_compat", "http://127.0.0.1:11434/v1"), 16384);
        assert_eq!(resolve_context_window(None, "anthropic", "https://api.anthropic.com"), 200000);
        assert_eq!(resolve_context_window(None, "gemini", "https://generativelanguage.googleapis.com"), 1000000);
        assert_eq!(resolve_context_window(None, "openai_compat", "https://api.groq.com/openai/v1"), 32768);
    }

    #[test]
    fn test_compact_tool_schema_reduces_token_estimate() {
        let full = all_tool_definitions();
        let compact: Vec<ToolDefinition> = full.iter().map(compact_tool_schema).collect();
        assert!(estimate_tools_tokens(&compact) < estimate_tools_tokens(&full));
    }

    #[test]
    fn test_context_budget_guard_compacts_old_tools_and_drops_oldest() {
        let big_payload = "x".repeat(12_000); // ~3000 tokens
        let mut history = vec![
            ChatMessage {
                role: "user".to_string(),
                content: format!("Pertanyaan lama {}", "a".repeat(4000)),
                reasoning_content: None,
                tool_calls: Vec::new(),
                tool_results: Vec::new(),
                attachments: Vec::new(),
            },
            ChatMessage {
                role: "tool".to_string(),
                content: String::new(),
                reasoning_content: None,
                tool_calls: Vec::new(),
                tool_results: vec![ChatToolResult {
                    tool_call_id: "c1".to_string(),
                    name: "get_ohlcv_candles".to_string(),
                    content: big_payload.clone(),
                }],
                attachments: Vec::new(),
            },
            ChatMessage {
                role: "assistant".to_string(),
                content: "Analisa lama selesai.".to_string(),
                reasoning_content: Some("r".repeat(2000)),
                tool_calls: Vec::new(),
                tool_results: Vec::new(),
                attachments: Vec::new(),
            },
            ChatMessage {
                role: "user".to_string(),
                content: "Pertanyaan terbaru BTC".to_string(),
                reasoning_content: None,
                tool_calls: Vec::new(),
                tool_results: Vec::new(),
                attachments: Vec::new(),
            },
            ChatMessage {
                role: "tool".to_string(),
                content: String::new(),
                reasoning_content: None,
                tool_calls: Vec::new(),
                tool_results: vec![ChatToolResult {
                    tool_call_id: "c2".to_string(),
                    name: "get_terminal_context".to_string(),
                    content: "{\"symbol\":\"BTCUSDT\"}".to_string(),
                }],
                attachments: Vec::new(),
            },
        ];

        let report = apply_context_budget_guard("System", &[], &mut history, 4096);
        assert!(report.compacted);
        assert!(report.compacted_tool_outputs >= 1 || report.dropped_messages >= 1);
        // Pesan user terbaru tetap aman
        assert!(history.iter().any(|m| m.content.contains("Pertanyaan terbaru BTC")));
    }
}
