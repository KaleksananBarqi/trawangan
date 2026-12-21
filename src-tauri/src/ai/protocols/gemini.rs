//! Adapter protokol wire `gemini` (Google Generative Language v1beta SSE + sanitizer skema OpenAPI).

use super::{truncate_err, LlmWireAdapter, WireBoxFuture};
use crate::ai::providers::{ChatToolCall, DeltaKind, ProviderCallConfig, StreamTurnOutput};
use crate::ai::sse::SseParser;
use serde_json::{json, Map, Value};
use std::time::Duration;
use tokio_util::sync::CancellationToken;

/// Adapter protokol Google Gemini API.
#[derive(Debug, Default, Clone, Copy)]
pub struct GeminiAdapter;

/// Membersihkan skema JSON 2020-12 menjadi subset OpenAPI yang diterima Gemini `functionDeclarations`.
pub fn sanitize_schema_for_gemini(schema: &Value) -> Value {
    match schema {
        Value::Object(map) => {
            let mut out = Map::new();
            let mut nullable = false;

            if let Some(t) = map.get("type") {
                match t {
                    Value::String(s) => {
                        out.insert("type".to_string(), Value::String(s.to_uppercase()));
                    }
                    Value::Array(arr) => {
                        let mut non_null: Option<String> = None;
                        for item in arr {
                            if let Some(s) = item.as_str() {
                                if s.eq_ignore_ascii_case("null") {
                                    nullable = true;
                                } else if non_null.is_none() {
                                    non_null = Some(s.to_uppercase());
                                }
                            }
                        }
                        out.insert(
                            "type".to_string(),
                            Value::String(non_null.unwrap_or_else(|| "STRING".to_string())),
                        );
                    }
                    _ => {}
                }
            }

            for (k, v) in map {
                match k.as_str() {
                    "$schema"
                    | "additionalProperties"
                    | "title"
                    | "default"
                    | "$id"
                    | "$defs"
                    | "definitions"
                    | "type" => continue,
                    "properties" => {
                        if let Some(props) = v.as_object() {
                            let mut clean_props = Map::new();
                            for (pk, pv) in props {
                                clean_props.insert(pk.clone(), sanitize_schema_for_gemini(pv));
                            }
                            out.insert("properties".to_string(), Value::Object(clean_props));
                        }
                    }
                    "items" => {
                        out.insert("items".to_string(), sanitize_schema_for_gemini(v));
                    }
                    "anyOf" | "oneOf" => {
                        if let Some(variants) = v.as_array() {
                            let mut chosen: Option<&Value> = None;
                            for variant in variants {
                                if variant.get("type").and_then(|t| t.as_str()) == Some("null") {
                                    nullable = true;
                                } else if chosen.is_none() {
                                    chosen = Some(variant);
                                }
                            }
                            if let Some(c) = chosen {
                                if let Value::Object(cm) = sanitize_schema_for_gemini(c) {
                                    for (ck, cv) in cm {
                                        out.entry(ck).or_insert(cv);
                                    }
                                }
                            }
                        }
                    }
                    _ => {
                        out.insert(k.clone(), sanitize_schema_for_gemini(v));
                    }
                }
            }

            if nullable {
                out.insert("nullable".to_string(), Value::Bool(true));
            }
            if !out.contains_key("type") && out.contains_key("properties") {
                out.insert("type".to_string(), Value::String("OBJECT".to_string()));
            }
            Value::Object(out)
        }
        Value::Array(arr) => Value::Array(arr.iter().map(sanitize_schema_for_gemini).collect()),
        other => other.clone(),
    }
}

pub(crate) fn build_gemini_body(cfg: &ProviderCallConfig<'_>) -> Value {
    let mut contents: Vec<Value> = Vec::new();
    for msg in cfg.messages {
        match msg.role.as_str() {
            "user" => {
                let mut parts: Vec<Value> = vec![json!({ "text": msg.content })];
                for img in &msg.attachments {
                    parts.push(json!({
                        "inline_data": {
                            "mime_type": img.mime_type,
                            "data": img.data_base64
                        }
                    }));
                }
                contents.push(json!({ "role": "user", "parts": parts }));
            }
            "assistant" => {
                let mut parts: Vec<Value> = Vec::new();
                if !msg.content.is_empty() {
                    parts.push(json!({ "text": msg.content }));
                }
                for tc in &msg.tool_calls {
                    parts.push(json!({
                        "functionCall": {
                            "name": tc.name,
                            "args": tc.arguments
                        }
                    }));
                }
                if !parts.is_empty() {
                    contents.push(json!({ "role": "model", "parts": parts }));
                }
            }
            "tool" => {
                let parts: Vec<Value> = msg
                    .tool_results
                    .iter()
                    .map(|tr| {
                        let parsed = serde_json::from_str::<Value>(&tr.content)
                            .unwrap_or_else(|_| json!({ "result": tr.content }));
                        json!({
                            "functionResponse": {
                                "name": tr.name,
                                "response": { "content": parsed }
                            }
                        })
                    })
                    .collect();
                if !parts.is_empty() {
                    contents.push(json!({ "role": "user", "parts": parts }));
                }
            }
            _ => {}
        }
    }

    let mut body = Map::new();
    body.insert(
        "systemInstruction".to_string(),
        json!({ "parts": [{ "text": cfg.system_prompt }] }),
    );
    body.insert("contents".to_string(), Value::Array(contents));

    let mut gen_cfg = Map::new();
    if let Some(temp) = cfg.temperature {
        gen_cfg.insert("temperature".to_string(), json!(temp));
    }
    if let Some(max_t) = cfg.max_tokens {
        gen_cfg.insert("maxOutputTokens".to_string(), json!(max_t));
    }
    if !gen_cfg.is_empty() {
        body.insert("generationConfig".to_string(), Value::Object(gen_cfg));
    }

    if !cfg.tools.is_empty() {
        let decls: Vec<Value> = cfg
            .tools
            .iter()
            .map(|t| {
                json!({
                    "name": t.name,
                    "description": t.description,
                    "parameters": sanitize_schema_for_gemini(&t.parameters)
                })
            })
            .collect();
        body.insert("tools".to_string(), json!([{ "functionDeclarations": decls }]));
    }

    Value::Object(body)
}

fn gemini_stream_url(base_url: &str, model: &str) -> String {
    let base = base_url.trim().trim_end_matches('/');
    let clean_model = model.trim().trim_start_matches("models/");
    if base.ends_with("/v1beta") {
        format!("{base}/models/{clean_model}:streamGenerateContent?alt=sse")
    } else {
        format!("{base}/v1beta/models/{clean_model}:streamGenerateContent?alt=sse")
    }
}

pub(crate) fn process_gemini_sse_event(
    raw_data: &str,
    out: &mut StreamTurnOutput,
    on_delta: &mut (dyn FnMut(DeltaKind) + Send),
) {
    let data = raw_data.trim();
    if data.is_empty() || data == "[DONE]" {
        return;
    }
    let Ok(val) = serde_json::from_str::<Value>(data) else {
        return;
    };

    if let Some(um) = val.get("usageMetadata") {
        if let Some(pt) = um.get("promptTokenCount").and_then(|v| v.as_u64()) {
            out.usage.prompt_tokens = pt;
        }
        if let Some(ct) = um.get("candidatesTokenCount").and_then(|v| v.as_u64()) {
            out.usage.completion_tokens = ct;
        }
        if let Some(cached) = um.get("cachedContentTokenCount").and_then(|v| v.as_u64()) {
            out.usage.cached_tokens = Some(cached);
        }
    }

    let Some(candidate) = val
        .get("candidates")
        .and_then(|c| c.as_array())
        .and_then(|a| a.first())
    else {
        return;
    };

    if let Some(reason) = candidate.get("finishReason").and_then(|v| v.as_str()) {
        out.finish_reason = Some(reason.to_string());
    }

    let Some(parts) = candidate
        .get("content")
        .and_then(|c| c.get("parts"))
        .and_then(|p| p.as_array())
    else {
        return;
    };

    for part in parts {
        if let Some(text) = part.get("text").and_then(|v| v.as_str()) {
            if !text.is_empty() {
                if part.get("thought").and_then(|v| v.as_bool()) == Some(true) {
                    out.reasoning.push_str(text);
                    on_delta(DeltaKind::Reasoning(text.to_string()));
                } else {
                    out.text.push_str(text);
                    on_delta(DeltaKind::Text(text.to_string()));
                }
            }
        }
        if let Some(fc) = part.get("functionCall") {
            if let Some(name) = fc.get("name").and_then(|v| v.as_str()) {
                let args = fc.get("args").cloned().unwrap_or_else(|| json!({}));
                let call_idx = out.tool_calls.len();
                out.tool_calls.push(ChatToolCall {
                    id: format!("gem_call_{call_idx}"),
                    name: name.to_string(),
                    arguments: args,
                });
            }
        }
    }
}

impl LlmWireAdapter for GeminiAdapter {
    fn stream_turn<'a>(
        &'a self,
        client: &'a reqwest::Client,
        cfg: &'a ProviderCallConfig<'a>,
        cancel: &'a CancellationToken,
        on_delta: &'a mut (dyn FnMut(DeltaKind) + Send),
    ) -> WireBoxFuture<'a, Result<StreamTurnOutput, String>> {
        Box::pin(async move {
            let url = gemini_stream_url(cfg.base_url, cfg.model);
            let body = build_gemini_body(cfg);
            let mut resp = client
                .post(&url)
                .header("content-type", "application/json")
                .header("x-goog-api-key", cfg.api_key.trim())
                .json(&body)
                .send()
                .await
                .map_err(|e| format!("Gagal menghubungi Google Gemini API: {e}"))?;

            if !resp.status().is_success() {
                let status = resp.status();
                let err_text = resp.text().await.unwrap_or_default();
                return Err(format!(
                    "HTTP {status} dari Gemini API: {}",
                    truncate_err(&err_text)
                ));
            }

            let mut out = StreamTurnOutput::default();
            let mut parser = SseParser::new();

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
                    Err(e) => return Err(format!("Stream Gemini terputus: {e}")),
                };
                for ev in parser.push_chunk(&chunk) {
                    process_gemini_sse_event(&ev.data, &mut out, on_delta);
                }
            }
            for ev in parser.finish() {
                process_gemini_sse_event(&ev.data, &mut out, on_delta);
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
            let url = if base.ends_with("/v1beta") {
                format!("{base}/models")
            } else {
                format!("{base}/v1beta/models")
            };
            let resp = client
                .get(&url)
                .header("x-goog-api-key", api_key.trim())
                .timeout(Duration::from_secs(10))
                .send()
                .await
                .map_err(|e| format!("Gagal mengambil daftar model Gemini: {e}"))?;
            if !resp.status().is_success() {
                return Err(format!("HTTP {} saat mengambil daftar model.", resp.status()));
            }
            let val: Value = resp
                .json()
                .await
                .map_err(|e| format!("Respons daftar model tidak valid: {e}"))?;
            let mut models = Vec::new();
            if let Some(arr) = val.get("models").and_then(|v| v.as_array()) {
                for item in arr {
                    if let Some(name) = item.get("name").and_then(|v| v.as_str()) {
                        models.push(name.trim_start_matches("models/").to_string());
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
    fn test_gemini_schema_sanitizer_removes_forbidden_fields() {
        let raw = json!({
            "$schema": "https://json-schema.org/draft/2020-12/schema",
            "type": "object",
            "additionalProperties": false,
            "properties": {
                "symbol": { "type": "string", "title": "Symbol" },
                "limit": { "type": ["integer", "null"], "default": 100 }
            },
            "required": ["symbol"]
        });
        let clean = sanitize_schema_for_gemini(&raw);
        assert!(clean.get("$schema").is_none());
        assert!(clean.get("additionalProperties").is_none());
        assert_eq!(clean["type"], "OBJECT");
        assert_eq!(clean["properties"]["limit"]["type"], "INTEGER");
        assert_eq!(clean["properties"]["limit"]["nullable"], true);
        assert!(clean["properties"]["symbol"].get("title").is_none());
    }

    #[test]
    fn test_gemini_vision_payload_and_sse_parsing() {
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
        let gem = build_gemini_body(&ProviderCallConfig {
            protocol: "gemini",
            base_url: "https://example.com",
            model: "gemini-2.5-flash",
            api_key: "k",
            system_prompt: "sys",
            messages: &msgs,
            tools: &[],
            temperature: None,
            max_tokens: None,
        });
        assert_eq!(gem["contents"][0]["parts"][0]["text"], "Audit chart ini");
        assert_eq!(gem["contents"][0]["parts"][1]["inline_data"]["mime_type"], "image/png");
        assert_eq!(gem["contents"][0]["parts"][1]["inline_data"]["data"], "AAAA");

        let mut out = StreamTurnOutput::default();
        let mut dummy = |_d: DeltaKind| {};
        process_gemini_sse_event(
            r#"{"usageMetadata":{"promptTokenCount":80,"candidatesTokenCount":25,"cachedContentTokenCount":10},"candidates":[{"finishReason":"STOP","content":{"parts":[{"text":"pikir","thought":true},{"text":"halo"},{"functionCall":{"name":"get_terminal_context","args":{}}}]}}]}"#,
            &mut out,
            &mut dummy,
        );
        assert_eq!(out.usage.prompt_tokens, 80);
        assert_eq!(out.usage.completion_tokens, 25);
        assert_eq!(out.usage.cached_tokens, Some(10));
        assert_eq!(out.reasoning, "pikir");
        assert_eq!(out.text, "halo");
        assert_eq!(out.tool_calls.len(), 1);
        assert_eq!(out.tool_calls[0].name, "get_terminal_context");
    }
}
