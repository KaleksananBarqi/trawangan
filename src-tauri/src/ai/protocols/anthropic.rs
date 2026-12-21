//! Adapter protokol wire `anthropic` (Claude Messages API + Ephemeral Prompt Caching).

use super::{extract_ids_from_data_array, truncate_err, LlmWireAdapter, WireBoxFuture};
use crate::ai::providers::{ChatToolCall, DeltaKind, ProviderCallConfig, StreamTurnOutput};
use crate::ai::sse::SseParser;
use serde_json::{json, Map, Value};
use std::collections::BTreeMap;
use std::time::Duration;
use tokio_util::sync::CancellationToken;

/// Adapter protokol Anthropic Messages API.
#[derive(Debug, Default, Clone, Copy)]
pub struct AnthropicAdapter;

pub(crate) fn build_anthropic_body(cfg: &ProviderCallConfig<'_>) -> Value {
    let mut messages: Vec<Value> = Vec::new();
    for msg in cfg.messages {
        match msg.role.as_str() {
            "user" => {
                // Anthropic: blok `image` wajib diletakkan SEBELUM blok `text`
                let mut blocks: Vec<Value> = msg
                    .attachments
                    .iter()
                    .map(|img| {
                        json!({
                            "type": "image",
                            "source": {
                                "type": "base64",
                                "media_type": img.mime_type,
                                "data": img.data_base64
                            }
                        })
                    })
                    .collect();
                blocks.push(json!({ "type": "text", "text": msg.content }));
                messages.push(json!({ "role": "user", "content": blocks }));
            }
            "assistant" => {
                let mut blocks: Vec<Value> = Vec::new();
                if !msg.content.is_empty() {
                    blocks.push(json!({ "type": "text", "text": msg.content }));
                }
                for tc in &msg.tool_calls {
                    blocks.push(json!({
                        "type": "tool_use",
                        "id": tc.id,
                        "name": tc.name,
                        "input": tc.arguments
                    }));
                }
                if !blocks.is_empty() {
                    messages.push(json!({ "role": "assistant", "content": blocks }));
                }
            }
            "tool" => {
                let blocks: Vec<Value> = msg
                    .tool_results
                    .iter()
                    .map(|tr| {
                        json!({
                            "type": "tool_result",
                            "tool_use_id": tr.tool_call_id,
                            "content": tr.content
                        })
                    })
                    .collect();
                if !blocks.is_empty() {
                    messages.push(json!({ "role": "user", "content": blocks }));
                }
            }
            _ => {}
        }
    }

    // Urutan prefiks Prompt Caching Anthropic: Tools -> System -> Messages
    let mut body = Map::new();
    body.insert("model".to_string(), Value::String(cfg.model.to_string()));
    body.insert("max_tokens".to_string(), json!(cfg.max_tokens.unwrap_or(4096)));
    body.insert("stream".to_string(), Value::Bool(true));
    if let Some(temp) = cfg.temperature {
        body.insert("temperature".to_string(), json!(temp));
    }

    body.insert(
        "system".to_string(),
        json!([{
            "type": "text",
            "text": cfg.system_prompt,
            "cache_control": { "type": "ephemeral" }
        }]),
    );

    if !cfg.tools.is_empty() {
        let last_idx = cfg.tools.len() - 1;
        let tools_json: Vec<Value> = cfg
            .tools
            .iter()
            .enumerate()
            .map(|(idx, t)| {
                let mut obj = Map::new();
                obj.insert("name".to_string(), Value::String(t.name.to_string()));
                obj.insert(
                    "description".to_string(),
                    Value::String(t.description.to_string()),
                );
                obj.insert("input_schema".to_string(), t.parameters.clone());
                if idx == last_idx {
                    obj.insert("cache_control".to_string(), json!({ "type": "ephemeral" }));
                }
                Value::Object(obj)
            })
            .collect();
        body.insert("tools".to_string(), Value::Array(tools_json));
    }

    body.insert("messages".to_string(), Value::Array(messages));
    Value::Object(body)
}

fn anthropic_messages_url(base_url: &str) -> String {
    let base = base_url.trim().trim_end_matches('/');
    if base.ends_with("/v1/messages") {
        base.to_string()
    } else if base.ends_with("/v1") {
        format!("{base}/messages")
    } else {
        format!("{base}/v1/messages")
    }
}

pub(crate) fn process_anthropic_sse_event(
    event_name: Option<&str>,
    raw_data: &str,
    out: &mut StreamTurnOutput,
    active_tools: &mut BTreeMap<usize, (String, String, String)>,
    on_delta: &mut (dyn FnMut(DeltaKind) + Send),
) {
    let Ok(val) = serde_json::from_str::<Value>(raw_data.trim()) else {
        return;
    };
    let kind = event_name.or_else(|| val.get("type").and_then(|v| v.as_str()));

    match kind {
        Some("message_start") => {
            if let Some(usage) = val.get("message").and_then(|m| m.get("usage")) {
                if let Some(pt) = usage.get("input_tokens").and_then(|v| v.as_u64()) {
                    out.usage.prompt_tokens = pt;
                }
                if let Some(cached) = usage
                    .get("cache_read_input_tokens")
                    .and_then(|v| v.as_u64())
                {
                    out.usage.cached_tokens = Some(cached);
                }
            }
        }
        Some("content_block_start") => {
            let idx = val.get("index").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
            if let Some(cb) = val.get("content_block") {
                if cb.get("type").and_then(|v| v.as_str()) == Some("tool_use") {
                    let id = cb
                        .get("id")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string();
                    let name = cb
                        .get("name")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string();
                    active_tools.insert(idx, (id, name, String::new()));
                }
            }
        }
        Some("content_block_delta") => {
            let idx = val.get("index").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
            if let Some(delta) = val.get("delta") {
                match delta.get("type").and_then(|v| v.as_str()) {
                    Some("text_delta") => {
                        if let Some(t) = delta.get("text").and_then(|v| v.as_str()) {
                            if !t.is_empty() {
                                out.text.push_str(t);
                                on_delta(DeltaKind::Text(t.to_string()));
                            }
                        }
                    }
                    Some("thinking_delta") => {
                        if let Some(t) = delta.get("thinking").and_then(|v| v.as_str()) {
                            if !t.is_empty() {
                                out.reasoning.push_str(t);
                                on_delta(DeltaKind::Reasoning(t.to_string()));
                            }
                        }
                    }
                    Some("input_json_delta") => {
                        if let Some(part) = delta.get("partial_json").and_then(|v| v.as_str()) {
                            if let Some(slot) = active_tools.get_mut(&idx) {
                                slot.2.push_str(part);
                            }
                        }
                    }
                    _ => {}
                }
            }
        }
        Some("message_delta") => {
            if let Some(sr) = val
                .get("delta")
                .and_then(|d| d.get("stop_reason"))
                .and_then(|v| v.as_str())
            {
                out.finish_reason = Some(sr.to_string());
            }
            if let Some(ct) = val
                .get("usage")
                .and_then(|u| u.get("output_tokens"))
                .and_then(|v| v.as_u64())
            {
                out.usage.completion_tokens = ct;
            }
        }
        _ => {}
    }
}

impl LlmWireAdapter for AnthropicAdapter {
    fn stream_turn<'a>(
        &'a self,
        client: &'a reqwest::Client,
        cfg: &'a ProviderCallConfig<'a>,
        cancel: &'a CancellationToken,
        on_delta: &'a mut (dyn FnMut(DeltaKind) + Send),
    ) -> WireBoxFuture<'a, Result<StreamTurnOutput, String>> {
        Box::pin(async move {
            let url = anthropic_messages_url(cfg.base_url);
            let body = build_anthropic_body(cfg);
            let mut resp = client
                .post(&url)
                .header("content-type", "application/json")
                .header("x-api-key", cfg.api_key.trim())
                .header("anthropic-version", "2023-06-01")
                .json(&body)
                .send()
                .await
                .map_err(|e| format!("Gagal menghubungi Anthropic API: {e}"))?;

            if !resp.status().is_success() {
                let status = resp.status();
                let err_text = resp.text().await.unwrap_or_default();
                return Err(format!(
                    "HTTP {status} dari Anthropic API: {}",
                    truncate_err(&err_text)
                ));
            }

            let mut out = StreamTurnOutput::default();
            let mut parser = SseParser::new();
            let mut active_tools: BTreeMap<usize, (String, String, String)> = BTreeMap::new();

            loop {
                let chunk_res = tokio::select! {
                    _ = cancel.cancelled() => {
                        out.cancelled = true;
                        break;
                    }
                    c = resp.chunk() => c,
                };
                let chunk = match chunk_res {
                    Ok(Some(b)) => b,
                    Ok(None) => break,
                    Err(e) => return Err(format!("Stream Anthropic terputus: {e}")),
                };
                for ev in parser.push_chunk(&chunk) {
                    process_anthropic_sse_event(
                        ev.event.as_deref(),
                        &ev.data,
                        &mut out,
                        &mut active_tools,
                        on_delta,
                    );
                }
            }
            for ev in parser.finish() {
                process_anthropic_sse_event(
                    ev.event.as_deref(),
                    &ev.data,
                    &mut out,
                    &mut active_tools,
                    on_delta,
                );
            }

            for (_, (id, name, raw_json)) in active_tools {
                if !name.is_empty() {
                    let parsed = if raw_json.trim().is_empty() {
                        json!({})
                    } else {
                        serde_json::from_str(&raw_json).unwrap_or_else(|_| json!({}))
                    };
                    out.tool_calls.push(ChatToolCall {
                        id,
                        name,
                        arguments: parsed,
                    });
                }
            }
            Ok(out)
        })
    }

    fn fetch_models<'a>(
        &'a self,
        client: &'a reqwest::Client,
        base_url: &'a str,
        api_key: &'a str,
    ) -> WireBoxFuture<'a, Result<Vec<String>, String>> {
        Box::pin(async move {
            let base = base_url.trim().trim_end_matches('/');
            let url = if base.ends_with("/v1") {
                format!("{base}/models")
            } else {
                format!("{base}/v1/models")
            };
            let resp = client
                .get(&url)
                .header("x-api-key", api_key.trim())
                .header("anthropic-version", "2023-06-01")
                .timeout(Duration::from_secs(10))
                .send()
                .await
                .map_err(|e| format!("Gagal mengambil daftar model Anthropic: {e}"))?;
            if !resp.status().is_success() {
                return Err(format!("HTTP {} saat mengambil daftar model.", resp.status()));
            }
            let val: Value = resp
                .json()
                .await
                .map_err(|e| format!("Respons daftar model tidak valid: {e}"))?;
            Ok(extract_ids_from_data_array(&val))
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ai::providers::{ChatMessage, ImageAttachment};
    use crate::mcp::catalog::ToolDefinition;

    #[test]
    fn test_anthropic_body_enables_prompt_caching_and_image_order() {
        let tool = ToolDefinition {
            name: "get_terminal_context",
            description: "Read context",
            parameters: json!({ "type": "object", "properties": {} }),
            is_mutation: false,
            destructive: false,
            idempotent: true,
            open_world: false,
        };
        let msgs = vec![ChatMessage {
            role: "user".to_string(),
            content: "Audit chart ini".to_string(),
            reasoning_content: None,
            tool_calls: Vec::new(),
            tool_results: Vec::new(),
            attachments: vec![ImageAttachment {
                mime_type: "image/png".to_string(),
                data_base64: "AAAA".to_string(),
            }],
        }];
        let body = build_anthropic_body(&ProviderCallConfig {
            protocol: "anthropic",
            base_url: "https://api.anthropic.com",
            model: "claude-sonnet-4-20250514",
            api_key: "sk-ant-test",
            system_prompt: "You are Kresna",
            messages: &msgs,
            tools: &[tool],
            temperature: Some(0.2),
            max_tokens: Some(1024),
        });
        assert_eq!(body["system"][0]["cache_control"]["type"], "ephemeral");
        assert_eq!(body["tools"][0]["cache_control"]["type"], "ephemeral");
        assert_eq!(body["messages"][0]["content"][0]["type"], "image");
        assert_eq!(body["messages"][0]["content"][0]["source"]["media_type"], "image/png");
        assert_eq!(body["messages"][0]["content"][1]["type"], "text");
    }

    #[test]
    fn test_anthropic_sse_accumulates_thinking_text_tools_and_cache() {
        let mut out = StreamTurnOutput::default();
        let mut tools = BTreeMap::new();
        let mut dummy = |_d: DeltaKind| {};
        process_anthropic_sse_event(
            Some("message_start"),
            r#"{"message":{"usage":{"input_tokens":50,"cache_read_input_tokens":20}}}"#,
            &mut out,
            &mut tools,
            &mut dummy,
        );
        process_anthropic_sse_event(
            Some("content_block_start"),
            r#"{"index":1,"content_block":{"type":"tool_use","id":"tu_1","name":"get_terminal_context"}}"#,
            &mut out,
            &mut tools,
            &mut dummy,
        );
        process_anthropic_sse_event(
            Some("content_block_delta"),
            r#"{"index":0,"delta":{"type":"thinking_delta","thinking":"cek"}}"#,
            &mut out,
            &mut tools,
            &mut dummy,
        );
        process_anthropic_sse_event(
            Some("content_block_delta"),
            r#"{"index":1,"delta":{"type":"input_json_delta","partial_json":"{\"a\":1}"}}"#,
            &mut out,
            &mut tools,
            &mut dummy,
        );
        process_anthropic_sse_event(
            Some("message_delta"),
            r#"{"delta":{"stop_reason":"tool_use"},"usage":{"output_tokens":15}}"#,
            &mut out,
            &mut tools,
            &mut dummy,
        );
        assert_eq!(out.usage.prompt_tokens, 50);
        assert_eq!(out.usage.cached_tokens, Some(20));
        assert_eq!(out.usage.completion_tokens, 15);
        assert_eq!(out.reasoning, "cek");
        assert_eq!(out.finish_reason.as_deref(), Some("tool_use"));
        assert_eq!(tools.get(&1).unwrap().2, r#"{"a":1}"#);
    }
}
