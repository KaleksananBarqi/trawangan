//! Adapter protokol wire `openai_compat` (OpenAI, DeepSeek, OpenRouter, Ollama, LM Studio, dll.).

use super::{extract_ids_from_data_array, truncate_err, LlmWireAdapter, WireBoxFuture};
use crate::ai::providers::{ChatToolCall, DeltaKind, ProviderCallConfig, StreamTurnOutput};
use crate::ai::sse::SseParser;
use serde_json::{json, Map, Value};
use std::collections::BTreeMap;
use std::time::Duration;
use tokio_util::sync::CancellationToken;

/// Adapter protokol OpenAI-Compatible.
#[derive(Debug, Default, Clone, Copy)]
pub struct OpenAiAdapter;

/// Akumulator fragment `delta.tool_calls` streaming OpenAI-Compatible yang diindeks per `index`.
#[derive(Debug, Default)]
pub struct OpenAiToolCallAccumulator {
    slots: BTreeMap<usize, (String, String, String)>,
}

impl OpenAiToolCallAccumulator {
    pub fn push_delta(
        &mut self,
        index: usize,
        id: Option<&str>,
        name: Option<&str>,
        args_chunk: Option<&str>,
    ) {
        let entry = self
            .slots
            .entry(index)
            .or_insert_with(|| (String::new(), String::new(), String::new()));
        if let Some(i) = id.filter(|s| !s.is_empty()) {
            entry.0 = i.to_string();
        }
        if let Some(n) = name.filter(|s| !s.is_empty()) {
            entry.1.push_str(n);
        }
        if let Some(a) = args_chunk {
            entry.2.push_str(a);
        }
    }

    pub fn finalize(self) -> Vec<ChatToolCall> {
        self.slots
            .into_iter()
            .filter_map(|(idx, (id, name, raw_args))| {
                if name.trim().is_empty() {
                    return None;
                }
                let final_id = if id.is_empty() {
                    format!("call_{idx}")
                } else {
                    id
                };
                let parsed = if raw_args.trim().is_empty() {
                    json!({})
                } else {
                    serde_json::from_str::<Value>(&raw_args).unwrap_or_else(|_| json!({}))
                };
                Some(ChatToolCall {
                    id: final_id,
                    name,
                    arguments: parsed,
                })
            })
            .collect()
    }
}

pub(crate) fn build_openai_body(
    cfg: &ProviderCallConfig<'_>,
    include_stream_options: bool,
) -> Value {
    let mut messages: Vec<Value> = vec![json!({
        "role": "system",
        "content": cfg.system_prompt
    })];

    for msg in cfg.messages {
        match msg.role.as_str() {
            "user" => {
                if msg.attachments.is_empty() {
                    messages.push(json!({ "role": "user", "content": msg.content }));
                } else {
                    let mut parts: Vec<Value> =
                        vec![json!({ "type": "text", "text": msg.content })];
                    for img in &msg.attachments {
                        parts.push(json!({
                            "type": "image_url",
                            "image_url": {
                                "url": format!("data:{};base64,{}", img.mime_type, img.data_base64)
                            }
                        }));
                    }
                    messages.push(json!({ "role": "user", "content": parts }));
                }
            }
            "assistant" => {
                let mut obj = Map::new();
                obj.insert("role".to_string(), Value::String("assistant".to_string()));
                if !msg.content.is_empty() {
                    obj.insert("content".to_string(), Value::String(msg.content.clone()));
                } else if !msg.tool_calls.is_empty() {
                    obj.insert("content".to_string(), Value::Null);
                } else {
                    obj.insert("content".to_string(), Value::String(String::new()));
                }
                // Wajib kirim balik `reasoning_content` (DeepSeek/thinking multi-turn tool calling)
                if let Some(ref rc) = msg.reasoning_content {
                    if !rc.is_empty() {
                        obj.insert("reasoning_content".to_string(), Value::String(rc.clone()));
                    }
                }
                if !msg.tool_calls.is_empty() {
                    let tcs: Vec<Value> = msg
                        .tool_calls
                        .iter()
                        .map(|tc| {
                            json!({
                                "id": tc.id,
                                "type": "function",
                                "function": {
                                    "name": tc.name,
                                    "arguments": serde_json::to_string(&tc.arguments).unwrap_or_else(|_| "{}".to_string())
                                }
                            })
                        })
                        .collect();
                    obj.insert("tool_calls".to_string(), Value::Array(tcs));
                }
                messages.push(Value::Object(obj));
            }
            "tool" => {
                for tr in &msg.tool_results {
                    messages.push(json!({
                        "role": "tool",
                        "tool_call_id": tr.tool_call_id,
                        "name": tr.name,
                        "content": tr.content
                    }));
                }
            }
            _ => {}
        }
    }

    let mut body = Map::new();
    body.insert("model".to_string(), Value::String(cfg.model.to_string()));
    body.insert("messages".to_string(), Value::Array(messages));
    body.insert("stream".to_string(), Value::Bool(true));

    if include_stream_options {
        body.insert("stream_options".to_string(), json!({ "include_usage": true }));
    }
    if let Some(temp) = cfg.temperature {
        body.insert("temperature".to_string(), json!(temp));
    }
    if let Some(max_t) = cfg.max_tokens {
        body.insert("max_tokens".to_string(), json!(max_t));
    }
    if !cfg.tools.is_empty() {
        let tools_json: Vec<Value> = cfg
            .tools
            .iter()
            .map(|t| {
                json!({
                    "type": "function",
                    "function": {
                        "name": t.name,
                        "description": t.description,
                        "parameters": t.parameters
                    }
                })
            })
            .collect();
        body.insert("tools".to_string(), Value::Array(tools_json));
    }

    Value::Object(body)
}

fn openai_chat_url(base_url: &str) -> String {
    let base = base_url.trim().trim_end_matches('/');
    if base.ends_with("/chat/completions") {
        base.to_string()
    } else {
        format!("{base}/chat/completions")
    }
}

async fn send_openai_request(
    client: &reqwest::Client,
    url: &str,
    api_key: &str,
    body: &Value,
) -> Result<reqwest::Response, String> {
    let mut req = client.post(url).header("content-type", "application/json");
    if !api_key.trim().is_empty() {
        req = req.header("authorization", format!("Bearer {}", api_key.trim()));
    }
    req.json(body)
        .send()
        .await
        .map_err(|e| format!("Gagal menghubungi endpoint LLM: {e}"))
}

pub(crate) fn process_openai_sse_event(
    raw_data: &str,
    out: &mut StreamTurnOutput,
    tc_acc: &mut OpenAiToolCallAccumulator,
    on_delta: &mut (dyn FnMut(DeltaKind) + Send),
) {
    let data = raw_data.trim();
    if data.is_empty() || data == "[DONE]" {
        return;
    }
    let Ok(val) = serde_json::from_str::<Value>(data) else {
        return;
    };

    if let Some(usage) = val.get("usage") {
        if let Some(pt) = usage.get("prompt_tokens").and_then(|v| v.as_u64()) {
            out.usage.prompt_tokens = pt;
        }
        if let Some(ct) = usage.get("completion_tokens").and_then(|v| v.as_u64()) {
            out.usage.completion_tokens = ct;
        }
        if let Some(cached) = usage
            .get("prompt_tokens_details")
            .and_then(|d| d.get("cached_tokens"))
            .and_then(|v| v.as_u64())
        {
            out.usage.cached_tokens = Some(cached);
        }
    }

    let Some(choice) = val.get("choices").and_then(|c| c.as_array()).and_then(|a| a.first())
    else {
        return;
    };

    if let Some(reason) = choice.get("finish_reason").and_then(|v| v.as_str()) {
        out.finish_reason = Some(reason.to_string());
    }

    let Some(delta) = choice.get("delta") else {
        return;
    };

    if let Some(rc) = delta
        .get("reasoning_content")
        .or_else(|| delta.get("reasoning"))
        .and_then(|v| v.as_str())
    {
        if !rc.is_empty() {
            out.reasoning.push_str(rc);
            on_delta(DeltaKind::Reasoning(rc.to_string()));
        }
    }

    if let Some(content) = delta.get("content").and_then(|v| v.as_str()) {
        if !content.is_empty() {
            out.text.push_str(content);
            on_delta(DeltaKind::Text(content.to_string()));
        }
    }

    if let Some(tcs) = delta.get("tool_calls").and_then(|v| v.as_array()) {
        for tc in tcs {
            let idx = tc.get("index").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
            let id = tc.get("id").and_then(|v| v.as_str());
            let name = tc
                .get("function")
                .and_then(|f| f.get("name"))
                .and_then(|v| v.as_str());
            let args_chunk = tc
                .get("function")
                .and_then(|f| f.get("arguments"))
                .and_then(|v| v.as_str());
            tc_acc.push_delta(idx, id, name, args_chunk);
        }
    }
}

impl LlmWireAdapter for OpenAiAdapter {
    fn stream_turn<'a>(
        &'a self,
        client: &'a reqwest::Client,
        cfg: &'a ProviderCallConfig<'a>,
        cancel: &'a CancellationToken,
        on_delta: &'a mut (dyn FnMut(DeltaKind) + Send),
    ) -> WireBoxFuture<'a, Result<StreamTurnOutput, String>> {
        Box::pin(async move {
            let url = openai_chat_url(cfg.base_url);
            let body_with_opts = build_openai_body(cfg, true);
            let mut resp = send_openai_request(client, &url, cfg.api_key, &body_with_opts).await?;

            // Fallback 1x tanpa `stream_options` jika server menolak dengan HTTP 400
            if resp.status() == reqwest::StatusCode::BAD_REQUEST {
                let err_text = resp.text().await.unwrap_or_default();
                if err_text.to_lowercase().contains("stream_options") {
                    let body_plain = build_openai_body(cfg, false);
                    resp = send_openai_request(client, &url, cfg.api_key, &body_plain).await?;
                } else {
                    return Err(format!("HTTP 400 dari endpoint LLM: {}", truncate_err(&err_text)));
                }
            }

            if !resp.status().is_success() {
                let status = resp.status();
                let err_text = resp.text().await.unwrap_or_default();
                return Err(format!(
                    "HTTP {status} dari endpoint LLM: {}",
                    truncate_err(&err_text)
                ));
            }

            let mut out = StreamTurnOutput::default();
            let mut parser = SseParser::new();
            let mut tc_acc = OpenAiToolCallAccumulator::default();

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
                    Err(e) => return Err(format!("Koneksi stream LLM terputus: {e}")),
                };
                for ev in parser.push_chunk(&chunk) {
                    process_openai_sse_event(&ev.data, &mut out, &mut tc_acc, on_delta);
                }
            }
            for ev in parser.finish() {
                process_openai_sse_event(&ev.data, &mut out, &mut tc_acc, on_delta);
            }

            out.tool_calls = tc_acc.finalize();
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
            let timeout = Duration::from_secs(10);
            let url = if base.ends_with("/models") {
                base.to_string()
            } else {
                format!("{base}/models")
            };
            let mut req = client.get(&url).timeout(timeout);
            if !api_key.trim().is_empty() {
                req = req.header("authorization", format!("Bearer {}", api_key.trim()));
            }
            if let Ok(resp) = req.send().await {
                if resp.status().is_success() {
                    if let Ok(val) = resp.json::<Value>().await {
                        let list = extract_ids_from_data_array(&val);
                        if !list.is_empty() {
                            return Ok(list);
                        }
                    }
                }
            }

            // Fallback khusus Ollama: GET {host}/api/tags
            let ollama_host = base.strip_suffix("/v1").unwrap_or(base);
            let tags_url = format!("{ollama_host}/api/tags");
            let resp = client
                .get(&tags_url)
                .timeout(timeout)
                .send()
                .await
                .map_err(|e| {
                    format!("Gagal mengambil daftar model dari /models maupun /api/tags: {e}")
                })?;
            if !resp.status().is_success() {
                return Err(format!("HTTP {} dari endpoint daftar model.", resp.status()));
            }
            let val: Value = resp
                .json()
                .await
                .map_err(|e| format!("Respons /api/tags tidak valid: {e}"))?;
            let mut models = Vec::new();
            if let Some(arr) = val.get("models").and_then(|v| v.as_array()) {
                for item in arr {
                    if let Some(name) = item.get("name").and_then(|v| v.as_str()) {
                        models.push(name.to_string());
                    }
                }
            }
            models.sort();
            Ok(models)
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ai::providers::{ChatMessage, ImageAttachment};

    #[test]
    fn test_openai_tool_call_accumulator() {
        let mut acc = OpenAiToolCallAccumulator::default();
        acc.push_delta(0, Some("call_abc"), Some("get_ohlcv"), None);
        acc.push_delta(0, None, Some("_candles"), Some("{\"symbol\":\"BTC"));
        acc.push_delta(0, None, None, Some("USDT\",\"timeframe\":\"1h\"}"));
        let calls = acc.finalize();
        assert_eq!(calls.len(), 1);
        assert_eq!(calls[0].id, "call_abc");
        assert_eq!(calls[0].name, "get_ohlcv_candles");
        assert_eq!(calls[0].arguments["symbol"], "BTCUSDT");
    }

    #[test]
    fn test_openai_body_preserves_reasoning_content() {
        let msgs = vec![ChatMessage {
            role: "assistant".to_string(),
            content: String::new(),
            reasoning_content: Some("Langkah cek struktur.".to_string()),
            tool_calls: vec![ChatToolCall {
                id: "call_1".to_string(),
                name: "get_terminal_context".to_string(),
                arguments: json!({}),
            }],
            tool_results: Vec::new(),
            attachments: Vec::new(),
        }];
        let body = build_openai_body(
            &ProviderCallConfig {
                protocol: "openai_compat",
                base_url: "https://api.deepseek.com/v1",
                model: "deepseek-reasoner",
                api_key: "sk-ds",
                system_prompt: "sys",
                messages: &msgs,
                tools: &[],
                temperature: None,
                max_tokens: None,
            },
            true,
        );
        assert_eq!(body["messages"][1]["reasoning_content"], "Langkah cek struktur.");
        assert_eq!(body["stream_options"]["include_usage"], true);
    }

    #[test]
    fn test_openai_vision_payload_and_sse_cached_tokens() {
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
        let body = build_openai_body(
            &ProviderCallConfig {
                protocol: "openai_compat",
                base_url: "https://example.com",
                model: "m",
                api_key: "k",
                system_prompt: "sys",
                messages: &msgs,
                tools: &[],
                temperature: None,
                max_tokens: None,
            },
            false,
        );
        assert_eq!(body["messages"][1]["content"][0]["type"], "text");
        assert_eq!(body["messages"][1]["content"][1]["type"], "image_url");
        assert_eq!(
            body["messages"][1]["content"][1]["image_url"]["url"],
            "data:image/png;base64,AAAA"
        );

        let mut out = StreamTurnOutput::default();
        let mut acc = OpenAiToolCallAccumulator::default();
        let mut deltas = Vec::new();
        process_openai_sse_event(
            r#"{"usage":{"prompt_tokens":120,"completion_tokens":30,"prompt_tokens_details":{"cached_tokens":64}},"choices":[{"delta":{"reasoning_content":"pikir","content":"jawab"}}]}"#,
            &mut out,
            &mut acc,
            &mut |d| deltas.push(d),
        );
        assert_eq!(out.usage.prompt_tokens, 120);
        assert_eq!(out.usage.completion_tokens, 30);
        assert_eq!(out.usage.cached_tokens, Some(64));
        assert_eq!(out.reasoning, "pikir");
        assert_eq!(out.text, "jawab");
        assert_eq!(deltas.len(), 2);
    }
}
