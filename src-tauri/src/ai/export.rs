//! Utilitas ekspor riwayat thread `Rembug` ke format Markdown terstruktur.
//!
//! Menghasilkan dokumen ramah Obsidian/GitHub dengan YAML frontmatter ringkas,
//! blok *thinking* dan ringkasan *tool calls* terlipat di dalam `<details>`,
//! serta metadata teks ringan untuk lampiran gambar (tanpa blob base64 mentah).

use crate::db::ai_chat::{AiMessage, AiThread};
use chrono::Utc;
use serde_json::Value;

/// Menghasilkan nama file default aman untuk dialog simpan `.md`:
/// `rembug-<symbol>-<slug>-<YYYY-MM-DD>.md`.
pub fn suggested_export_filename(thread: &AiThread) -> String {
    let date = Utc::now().format("%Y-%m-%d").to_string();
    let sym = sanitize_slug(
        thread
            .symbol_hint
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or("global"),
        20,
    );
    let title_slug = sanitize_slug(&thread.title, 40);
    let title_part = if title_slug.is_empty() {
        "thread".to_string()
    } else {
        title_slug
    };
    format!("rembug-{sym}-{title_part}-{date}.md")
}

fn sanitize_slug(raw: &str, max_len: usize) -> String {
    let mut out = String::new();
    let mut prev_dash = false;
    for ch in raw.trim().to_lowercase().chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch);
            prev_dash = false;
        } else if !prev_dash && !out.is_empty() {
            out.push('-');
            prev_dash = true;
        }
        if out.len() >= max_len {
            break;
        }
    }
    out.trim_matches('-').to_string()
}

fn yaml_quote(raw: &str) -> String {
    let escaped = raw
        .replace('\\', "\\\\")
        .replace('"', "\\\"")
        .replace('\n', " ");
    format!("\"{escaped}\"")
}

/// Merender seluruh percakapan thread menjadi string Markdown lengkap.
pub fn render_thread_markdown(
    thread: &AiThread,
    messages: &[AiMessage],
    persona_name: &str,
    model_name: &str,
) -> String {
    let exported_at = Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true);
    let mut out = String::new();

    out.push_str("---\n");
    out.push_str(&format!("title: {}\n", yaml_quote(&thread.title)));
    if let Some(sym) = thread.symbol_hint.as_deref().filter(|s| !s.trim().is_empty()) {
        out.push_str(&format!("symbol: {}\n", yaml_quote(sym)));
    }
    if let Some(tf) = thread.timeframe_hint.as_deref().filter(|s| !s.trim().is_empty()) {
        out.push_str(&format!("timeframe: {}\n", yaml_quote(tf)));
    }
    out.push_str(&format!("persona: {}\n", yaml_quote(persona_name)));
    out.push_str(&format!("model: {}\n", yaml_quote(model_name)));
    out.push_str(&format!("mutation_mode: {}\n", yaml_quote(&thread.mutation_mode)));
    out.push_str(&format!("exported_at: {}\n", yaml_quote(&exported_at)));
    out.push_str("---\n\n");

    out.push_str(&format!("# {}\n\n", thread.title.trim()));

    if messages.is_empty() {
        out.push_str("_Belum ada pesan dalam thread ini._\n");
        return out;
    }

    for msg in messages {
        if msg.role == "user" {
            out.push_str("## User\n\n");
            if let Some(att_json) = msg.attachments_json.as_deref() {
                if let Ok(Value::Array(items)) = serde_json::from_str::<Value>(att_json) {
                    if !items.is_empty() {
                        let labels: Vec<String> = items
                            .iter()
                            .enumerate()
                            .map(|(idx, item)| {
                                let label = item
                                    .get("label")
                                    .and_then(|v| v.as_str())
                                    .filter(|s| !s.trim().is_empty())
                                    .unwrap_or("Lampiran gambar");
                                let mime = item
                                    .get("mimeType")
                                    .and_then(|v| v.as_str())
                                    .unwrap_or("image");
                                format!("{}. {} ({})", idx + 1, label, mime)
                            })
                            .collect();
                        out.push_str(&format!("_Lampiran: {}_\n\n", labels.join(", ")));
                    }
                }
            }
            if !msg.content.trim().is_empty() {
                out.push_str(msg.content.trim());
                out.push_str("\n\n");
            }
        } else if msg.role == "assistant" {
            out.push_str(&format!("## {persona_name}\n\n"));

            if let Some(reasoning) = msg
                .reasoning_content
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                out.push_str("<details>\n<summary>Proses Berpikir</summary>\n\n");
                out.push_str(reasoning);
                out.push_str("\n\n</details>\n\n");
            }

            if let Some(calls_json) = msg.tool_calls_json.as_deref() {
                if let Ok(Value::Array(calls)) = serde_json::from_str::<Value>(calls_json) {
                    if !calls.is_empty() {
                        out.push_str(&format!(
                            "<details>\n<summary>Pemanggilan Tool ({})</summary>\n\n",
                            calls.len()
                        ));
                        let results_arr = msg
                            .tool_results_json
                            .as_deref()
                            .and_then(|s| serde_json::from_str::<Value>(s).ok())
                            .and_then(|v| v.as_array().cloned())
                            .unwrap_or_default();

                        for call in &calls {
                            let id = call.get("id").and_then(|v| v.as_str()).unwrap_or("");
                            let name = call.get("name").and_then(|v| v.as_str()).unwrap_or("tool");
                            let args = call
                                .get("arguments")
                                .map(|v| serde_json::to_string(v).unwrap_or_else(|_| "{}".to_string()))
                                .unwrap_or_else(|| "{}".to_string());
                            let res_item = results_arr
                                .iter()
                                .find(|r| r.get("toolCallId").and_then(|v| v.as_str()) == Some(id));
                            let status = if let Some(ri) = res_item {
                                let content = ri.get("content").and_then(|v| v.as_str()).unwrap_or("");
                                if content.contains("\"rejectedByUser\"") {
                                    "ditolak"
                                } else if content.contains("\"error\"") {
                                    "gagal"
                                } else {
                                    "ok"
                                }
                            } else {
                                "-"
                            };
                            out.push_str(&format!("- `{name}` [{status}]: `{args}`\n"));
                        }
                        out.push_str("\n</details>\n\n");
                    }
                }
            }

            if !msg.content.trim().is_empty() {
                out.push_str(msg.content.trim());
                out.push_str("\n\n");
            }

            if let Some(usage_json) = msg.usage_json.as_deref() {
                if let Ok(u) = serde_json::from_str::<Value>(usage_json) {
                    let pin = u.get("promptTokens").and_then(|v| v.as_u64()).unwrap_or(0);
                    let pout = u.get("completionTokens").and_then(|v| v.as_u64()).unwrap_or(0);
                    let cached = u.get("cachedTokens").and_then(|v| v.as_u64()).unwrap_or(0);
                    if pin > 0 || pout > 0 {
                        let cache_note = if cached > 0 && pin > 0 {
                            format!(" · cache {}%", ((cached as f64 / pin as f64) * 100.0).round() as u64)
                        } else {
                            String::new()
                        };
                        out.push_str(&format!("_Token: in {pin} · out {pout}{cache_note}_\n\n"));
                    }
                }
            }
        }
    }

    out.trim_end().to_string() + "\n"
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_thread() -> AiThread {
        AiThread {
            id: "thr_1".to_string(),
            title: "Evaluasi Swing BTC/USDT!".to_string(),
            profile_id: None,
            persona_id: "kresna".to_string(),
            mutation_mode: "ask".to_string(),
            symbol_hint: Some("BTCUSDT".to_string()),
            timeframe_hint: Some("4h".to_string()),
            created_at: 1,
            updated_at: 2,
        }
    }

    #[test]
    fn test_suggested_export_filename() {
        let name = suggested_export_filename(&sample_thread());
        assert!(name.starts_with("rembug-btcusdt-evaluasi-swing-btc-usdt-"));
        assert!(name.ends_with(".md"));
    }

    #[test]
    fn test_render_thread_markdown_includes_frontmatter_and_details() {
        let thread = sample_thread();
        let messages = vec![
            AiMessage {
                id: "m1".to_string(),
                thread_id: "thr_1".to_string(),
                role: "user".to_string(),
                content: "Cek struktur 4H".to_string(),
                reasoning_content: None,
                attachments_json: Some(r#"[{"mimeType":"image/png","label":"Snapshot BTC 4H"}]"#.to_string()),
                tool_calls_json: None,
                tool_results_json: None,
                usage_json: None,
                created_at: 1,
            },
            AiMessage {
                id: "m2".to_string(),
                thread_id: "thr_1".to_string(),
                role: "assistant".to_string(),
                content: "Struktur masih bullish di atas 92000.".to_string(),
                reasoning_content: Some("Meninjau BOS dan FVG terakhir.".to_string()),
                attachments_json: None,
                tool_calls_json: Some(r#"[{"id":"tc1","name":"get_ohlcv_candles","arguments":{"symbol":"BTCUSDT"}}]"#.to_string()),
                tool_results_json: Some(r#"[{"toolCallId":"tc1","name":"get_ohlcv_candles","content":"{\"ok\":true}"}]"#.to_string()),
                usage_json: Some(r#"{"promptTokens":1000,"completionTokens":200,"cachedTokens":600}"#.to_string()),
                created_at: 2,
            },
        ];

        let md = render_thread_markdown(&thread, &messages, "Kresna", "claude-sonnet-4");
        assert!(md.starts_with("---\n"));
        assert!(md.contains("title: \"Evaluasi Swing BTC/USDT!\""));
        assert!(md.contains("symbol: \"BTCUSDT\""));
        assert!(md.contains("persona: \"Kresna\""));
        assert!(md.contains("model: \"claude-sonnet-4\""));
        assert!(md.contains("_Lampiran: 1. Snapshot BTC 4H (image/png)_"));
        assert!(md.contains("<summary>Proses Berpikir</summary>"));
        assert!(md.contains("<summary>Pemanggilan Tool (1)</summary>"));
        assert!(md.contains("`get_ohlcv_candles` [ok]"));
        assert!(md.contains("cache 60%"));
    }
}
