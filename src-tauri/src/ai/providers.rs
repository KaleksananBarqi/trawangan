//! Adapter 3 wire protocol LLM (`openai_compat`, `anthropic`, `gemini`),
//! katalog preset 1-klik lokal/cloud, validasi keamanan transport URL,
//! serta utilitas *Test Koneksi* dan *Model Discovery*.

use crate::ai::sse::SseParser;
use crate::ai::TokenUsage;
use crate::mcp::catalog::ToolDefinition;
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::BTreeMap;
use std::net::IpAddr;
use std::time::Duration;
use tokio_util::sync::CancellationToken;

/// Klasifikasi keamanan transport endpoint custom tanpa menambah crate URL eksternal.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EndpointSecurity {
    Loopback,
    PrivateLan,
    PublicHttps,
    PublicInsecureHttp,
}

impl EndpointSecurity {
    pub fn is_local(&self) -> bool {
        matches!(self, Self::Loopback | Self::PrivateLan)
    }

    pub fn requires_insecure_ack(&self) -> bool {
        matches!(self, Self::PublicInsecureHttp)
    }
}

/// Ekstraksi scheme & host sederhana dari URL HTTP/HTTPS.
pub fn parse_scheme_and_host(raw_url: &str) -> Result<(String, String), String> {
    let trimmed = raw_url.trim();
    let Some((scheme, rest)) = trimmed.split_once("://") else {
        return Err("URL endpoint harus diawali http:// atau https://.".to_string());
    };
    let scheme_lower = scheme.to_lowercase();
    if scheme_lower != "http" && scheme_lower != "https" {
        return Err("Hanya protokol http:// dan https:// yang didukung.".to_string());
    }
    let authority = rest.split(['/', '?', '#']).next().unwrap_or("").trim();
    let authority = authority
        .rsplit_once('@')
        .map(|(_, h)| h)
        .unwrap_or(authority);
    if authority.is_empty() {
        return Err("Host endpoint tidak boleh kosong.".to_string());
    }
    let host = if authority.starts_with('[') {
        authority
            .split(']')
            .next()
            .unwrap_or("")
            .trim_start_matches('[')
            .to_lowercase()
    } else {
        authority.split(':').next().unwrap_or("").to_lowercase()
    };
    if host.is_empty() {
        return Err("Host endpoint tidak valid.".to_string());
    }
    Ok((scheme_lower, host))
}

/// Mengklasifikasikan tingkat keamanan transport endpoint (`Loopback`, `PrivateLan`, `PublicHttps`, `PublicInsecureHttp`).
pub fn classify_endpoint_security(raw_url: &str) -> Result<EndpointSecurity, String> {
    let (scheme, host) = parse_scheme_and_host(raw_url)?;
    if scheme == "https" {
        if host == "localhost" || host == "127.0.0.1" || host == "::1" {
            return Ok(EndpointSecurity::Loopback);
        }
        return Ok(EndpointSecurity::PublicHttps);
    }

    if host == "localhost" || host == "127.0.0.1" || host == "::1" || host.ends_with(".localhost") {
        return Ok(EndpointSecurity::Loopback);
    }

    if let Ok(ip) = host.parse::<IpAddr>() {
        match ip {
            IpAddr::V4(v4) => {
                if v4.is_loopback() {
                    return Ok(EndpointSecurity::Loopback);
                }
                let o = v4.octets();
                if o[0] == 10
                    || (o[0] == 172 && (16..=31).contains(&o[1]))
                    || (o[0] == 192 && o[1] == 168)
                    || (o[0] == 169 && o[1] == 254)
                {
                    return Ok(EndpointSecurity::PrivateLan);
                }
            }
            IpAddr::V6(v6) => {
                if v6.is_loopback() {
                    return Ok(EndpointSecurity::Loopback);
                }
                let seg0 = v6.segments()[0];
                if (seg0 & 0xfe00) == 0xfc00 || (seg0 & 0xffc0) == 0xfe80 {
                    return Ok(EndpointSecurity::PrivateLan);
                }
            }
        }
    }

    Ok(EndpointSecurity::PublicInsecureHttp)
}

/// Preset 1-klik untuk mempercepat setup provider lokal & cloud di `Settings → Rembug`.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderPreset {
    pub id: &'static str,
    pub label: &'static str,
    pub protocol: &'static str,
    pub base_url: &'static str,
    pub default_model: &'static str,
    pub default_toolset: &'static str,
    pub default_context_window: u32,
    pub requires_api_key: bool,
    pub is_local: bool,
}

pub fn builtin_provider_presets() -> Vec<ProviderPreset> {
    vec![
        ProviderPreset {
            id: "ollama",
            label: "Ollama (Local)",
            protocol: "openai_compat",
            base_url: "http://127.0.0.1:11434/v1",
            default_model: "qwen2.5:7b",
            default_toolset: "core_read_only",
            default_context_window: 16384,
            requires_api_key: false,
            is_local: true,
        },
        ProviderPreset {
            id: "lm_studio",
            label: "LM Studio (Local)",
            protocol: "openai_compat",
            base_url: "http://127.0.0.1:1234/v1",
            default_model: "local-model",
            default_toolset: "core_read_only",
            default_context_window: 16384,
            requires_api_key: false,
            is_local: true,
        },
        ProviderPreset {
            id: "llamacpp",
            label: "llama.cpp Server (Local)",
            protocol: "openai_compat",
            base_url: "http://127.0.0.1:8080/v1",
            default_model: "default",
            default_toolset: "core_read_only",
            default_context_window: 16384,
            requires_api_key: false,
            is_local: true,
        },
        ProviderPreset {
            id: "openrouter",
            label: "OpenRouter",
            protocol: "openai_compat",
            base_url: "https://openrouter.ai/api/v1",
            default_model: "anthropic/claude-sonnet-4",
            default_toolset: "full_read_only",
            default_context_window: 128000,
            requires_api_key: true,
            is_local: false,
        },
        ProviderPreset {
            id: "deepseek",
            label: "DeepSeek",
            protocol: "openai_compat",
            base_url: "https://api.deepseek.com/v1",
            default_model: "deepseek-chat",
            default_toolset: "full_read_only",
            default_context_window: 128000,
            requires_api_key: true,
            is_local: false,
        },
        ProviderPreset {
            id: "groq",
            label: "Groq",
            protocol: "openai_compat",
            base_url: "https://api.groq.com/openai/v1",
            default_model: "llama-3.3-70b-versatile",
            default_toolset: "full_read_only",
            default_context_window: 32768,
            requires_api_key: true,
            is_local: false,
        },
        ProviderPreset {
            id: "openai",
            label: "OpenAI",
            protocol: "openai_compat",
            base_url: "https://api.openai.com/v1",
            default_model: "gpt-4.1",
            default_toolset: "full_read_only",
            default_context_window: 128000,
            requires_api_key: true,
            is_local: false,
        },
        ProviderPreset {
            id: "anthropic",
            label: "Anthropic Claude",
            protocol: "anthropic",
            base_url: "https://api.anthropic.com",
            default_model: "claude-sonnet-4-20250514",
            default_toolset: "full_read_only",
            default_context_window: 200000,
            requires_api_key: true,
            is_local: false,
        },
        ProviderPreset {
            id: "gemini",
            label: "Google Gemini",
            protocol: "gemini",
            base_url: "https://generativelanguage.googleapis.com",
            default_model: "gemini-2.5-flash",
            default_toolset: "full_read_only",
            default_context_window: 1000000,
            requires_api_key: true,
            is_local: false,
        },
        ProviderPreset {
            id: "custom",
            label: "Custom OpenAI-Compatible",
            protocol: "openai_compat",
            base_url: "https://api.example.com/v1",
            default_model: "",
            default_toolset: "core_read_only",
            default_context_window: 16384,
            requires_api_key: false,
            is_local: false,
        },
    ]
}

/// Representasi pesan kanonikal internal lintas 3 wire protocol.
#[derive(Debug, Clone)]
pub struct ChatToolCall {
    pub id: String,
    pub name: String,
    pub arguments: Value,
}

#[derive(Debug, Clone)]
pub struct ChatToolResult {
    pub tool_call_id: String,
    pub name: String,
    pub content: String,
}

#[derive(Debug, Clone)]
pub struct ChatMessage {
    pub role: String,
    pub content: String,
    pub reasoning_content: Option<String>,
    pub tool_calls: Vec<ChatToolCall>,
    pub tool_results: Vec<ChatToolResult>,
    /// Lampiran gambar (base64) yang hanya dikirim penuh pada giliran aktif.
    pub attachments: Vec<ImageAttachment>,
}

/// Gambar terlampir (base64 mentah tanpa prefiks `data:`), maks. 3 per pesan.
#[derive(Debug, Clone)]
pub struct ImageAttachment {
    pub mime_type: String,
    pub data_base64: String,
}

/// Placeholder teks pengganti gambar turn lama agar payload & biaya token tidak membengkak.
pub const OLD_ATTACHMENT_PLACEHOLDER: &str = "[Lampiran gambar sebelumnya]";

/// Memangkas gambar pada seluruh pesan pengguna KECUALI pesan pengguna terakhir (turn aktif);
/// gambar lama diganti placeholder teks ringkas.
pub fn prune_old_attachments(messages: &mut [ChatMessage]) {
    let last_user_idx = messages.iter().rposition(|m| m.role == "user");
    for (idx, msg) in messages.iter_mut().enumerate() {
        if msg.role != "user" || msg.attachments.is_empty() {
            continue;
        }
        if Some(idx) == last_user_idx {
            continue;
        }
        let count = msg.attachments.len();
        msg.attachments.clear();
        if !msg.content.contains(OLD_ATTACHMENT_PLACEHOLDER) {
            msg.content = format!(
                "{}\n{} ({} gambar)",
                msg.content, OLD_ATTACHMENT_PLACEHOLDER, count
            );
        }
    }
}

/// Konfigurasi satu pemanggilan streaming ke provider LLM.
pub struct ProviderCallConfig<'a> {
    pub protocol: &'a str,
    pub base_url: &'a str,
    pub model: &'a str,
    pub api_key: &'a str,
    pub system_prompt: &'a str,
    pub messages: &'a [ChatMessage],
    pub tools: &'a [ToolDefinition],
    pub temperature: Option<f64>,
    pub max_tokens: Option<u32>,
}

/// Hasil satu putaran streaming LLM sebelum kemungkinan eksekusi tool.
#[derive(Debug, Default)]
pub struct StreamTurnOutput {
    pub text: String,
    pub reasoning: String,
    pub tool_calls: Vec<ChatToolCall>,
    pub usage: TokenUsage,
    pub finish_reason: Option<String>,
    pub cancelled: bool,
}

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

/// Akumulator fragment `delta.tool_calls` streaming OpenAI-Compatible yang diindeks per `index`.
#[derive(Debug, Default)]
pub struct OpenAiToolCallAccumulator {
    slots: BTreeMap<usize, (String, String, String)>,
}

impl OpenAiToolCallAccumulator {
    pub fn push_delta(&mut self, index: usize, id: Option<&str>, name: Option<&str>, args_chunk: Option<&str>) {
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

fn build_openai_body(cfg: &ProviderCallConfig<'_>, include_stream_options: bool) -> Value {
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

fn build_anthropic_body(cfg: &ProviderCallConfig<'_>) -> Value {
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
                obj.insert("description".to_string(), Value::String(t.description.to_string()));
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

fn build_gemini_body(cfg: &ProviderCallConfig<'_>) -> Value {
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

fn openai_chat_url(base_url: &str) -> String {
    let base = base_url.trim().trim_end_matches('/');
    if base.ends_with("/chat/completions") {
        base.to_string()
    } else {
        format!("{base}/chat/completions")
    }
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

fn gemini_stream_url(base_url: &str, model: &str) -> String {
    let base = base_url.trim().trim_end_matches('/');
    let clean_model = model.trim().trim_start_matches("models/");
    if base.ends_with("/v1beta") {
        format!("{base}/models/{clean_model}:streamGenerateContent?alt=sse")
    } else {
        format!("{base}/v1beta/models/{clean_model}:streamGenerateContent?alt=sse")
    }
}

/// Menjalankan 1 putaran streaming terhadap salah satu dari 3 protokol wire LLM.
pub async fn stream_chat_turn<F>(
    client: &reqwest::Client,
    cfg: &ProviderCallConfig<'_>,
    cancel: &CancellationToken,
    mut on_delta: F,
) -> Result<StreamTurnOutput, String>
where
    F: FnMut(DeltaKind),
{
    match cfg.protocol {
        "anthropic" => stream_anthropic(client, cfg, cancel, &mut on_delta).await,
        "gemini" => stream_gemini(client, cfg, cancel, &mut on_delta).await,
        _ => stream_openai_compat(client, cfg, cancel, &mut on_delta).await,
    }
}

/// Jenis delta yang diteruskan ke pemanggil streaming.
#[derive(Debug, Clone)]
pub enum DeltaKind {
    Text(String),
    Reasoning(String),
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

async fn stream_openai_compat<F>(
    client: &reqwest::Client,
    cfg: &ProviderCallConfig<'_>,
    cancel: &CancellationToken,
    on_delta: &mut F,
) -> Result<StreamTurnOutput, String>
where
    F: FnMut(DeltaKind),
{
    let url = openai_chat_url(cfg.base_url);
    let body_with_opts = build_openai_body(cfg, true);
    let mut resp = send_openai_request(client, &url, cfg.api_key, &body_with_opts).await?;

    // Fallback 1x tanpa `stream_options` jika server OpenAI-Compatible menolak dengan HTTP 400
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
        return Err(format!("HTTP {status} dari endpoint LLM: {}", truncate_err(&err_text)));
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
}

fn process_openai_sse_event<F>(
    raw_data: &str,
    out: &mut StreamTurnOutput,
    tc_acc: &mut OpenAiToolCallAccumulator,
    on_delta: &mut F,
) where
    F: FnMut(DeltaKind),
{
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

    let Some(choice) = val.get("choices").and_then(|c| c.as_array()).and_then(|a| a.first()) else {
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

async fn stream_anthropic<F>(
    client: &reqwest::Client,
    cfg: &ProviderCallConfig<'_>,
    cancel: &CancellationToken,
    on_delta: &mut F,
) -> Result<StreamTurnOutput, String>
where
    F: FnMut(DeltaKind),
{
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
        return Err(format!("HTTP {status} dari Anthropic API: {}", truncate_err(&err_text)));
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
            process_anthropic_sse_event(ev.event.as_deref(), &ev.data, &mut out, &mut active_tools, on_delta);
        }
    }
    for ev in parser.finish() {
        process_anthropic_sse_event(ev.event.as_deref(), &ev.data, &mut out, &mut active_tools, on_delta);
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
}

fn process_anthropic_sse_event<F>(
    event_name: Option<&str>,
    raw_data: &str,
    out: &mut StreamTurnOutput,
    active_tools: &mut BTreeMap<usize, (String, String, String)>,
    on_delta: &mut F,
) where
    F: FnMut(DeltaKind),
{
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
                if let Some(cached) = usage.get("cache_read_input_tokens").and_then(|v| v.as_u64()) {
                    out.usage.cached_tokens = Some(cached);
                }
            }
        }
        Some("content_block_start") => {
            let idx = val.get("index").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
            if let Some(cb) = val.get("content_block") {
                if cb.get("type").and_then(|v| v.as_str()) == Some("tool_use") {
                    let id = cb.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
                    let name = cb.get("name").and_then(|v| v.as_str()).unwrap_or("").to_string();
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
            if let Some(sr) = val.get("delta").and_then(|d| d.get("stop_reason")).and_then(|v| v.as_str()) {
                out.finish_reason = Some(sr.to_string());
            }
            if let Some(ct) = val.get("usage").and_then(|u| u.get("output_tokens")).and_then(|v| v.as_u64()) {
                out.usage.completion_tokens = ct;
            }
        }
        _ => {}
    }
}

async fn stream_gemini<F>(
    client: &reqwest::Client,
    cfg: &ProviderCallConfig<'_>,
    cancel: &CancellationToken,
    on_delta: &mut F,
) -> Result<StreamTurnOutput, String>
where
    F: FnMut(DeltaKind),
{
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
        return Err(format!("HTTP {status} dari Gemini API: {}", truncate_err(&err_text)));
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
}

fn process_gemini_sse_event<F>(raw_data: &str, out: &mut StreamTurnOutput, on_delta: &mut F)
where
    F: FnMut(DeltaKind),
{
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

    let Some(candidate) = val.get("candidates").and_then(|c| c.as_array()).and_then(|a| a.first()) else {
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

/// Mengambil daftar model dari provider (plus fallback `/api/tags` untuk Ollama lokal).
pub async fn fetch_provider_models(
    client: &reqwest::Client,
    protocol: &str,
    base_url: &str,
    api_key: &str,
) -> Result<Vec<String>, String> {
    let base = base_url.trim().trim_end_matches('/');
    let req_client = client;
    let timeout = Duration::from_secs(10);

    match protocol {
        "anthropic" => {
            let url = if base.ends_with("/v1") {
                format!("{base}/models")
            } else {
                format!("{base}/v1/models")
            };
            let resp = req_client
                .get(&url)
                .header("x-api-key", api_key.trim())
                .header("anthropic-version", "2023-06-01")
                .timeout(timeout)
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
        }
        "gemini" => {
            let url = if base.ends_with("/v1beta") {
                format!("{base}/models")
            } else {
                format!("{base}/v1beta/models")
            };
            let resp = req_client
                .get(&url)
                .header("x-goog-api-key", api_key.trim())
                .timeout(timeout)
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
        }
        _ => {
            let url = if base.ends_with("/models") {
                base.to_string()
            } else {
                format!("{base}/models")
            };
            let mut req = req_client.get(&url).timeout(timeout);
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
            let resp = req_client
                .get(&tags_url)
                .timeout(timeout)
                .send()
                .await
                .map_err(|e| format!("Gagal mengambil daftar model dari /models maupun /api/tags: {e}"))?;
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
        }
    }
}

fn extract_ids_from_data_array(val: &Value) -> Vec<String> {
    let mut out = Vec::new();
    if let Some(arr) = val.get("data").and_then(|v| v.as_array()) {
        for item in arr {
            if let Some(id) = item.get("id").and_then(|v| v.as_str()) {
                out.push(id.to_string());
            }
        }
    }
    out.sort();
    out
}

/// Uji konektivitas ringan ke endpoint & model menggunakan *list models* atau ping pendek.
pub async fn test_connection(
    client: &reqwest::Client,
    protocol: &str,
    base_url: &str,
    model: &str,
    api_key: &str,
    allow_insecure_http: bool,
) -> Result<String, String> {
    let sec = classify_endpoint_security(base_url)?;
    if sec.requires_insecure_ack() && !allow_insecure_http {
        return Err(
            "Endpoint publik memakai http:// tanpa enkripsi TLS. Centang konfirmasi risiko terlebih dahulu."
                .to_string(),
        );
    }

    if let Ok(models) = fetch_provider_models(client, protocol, base_url, api_key).await {
        if !models.is_empty() {
            let found = models.iter().any(|m| m == model.trim());
            if found {
                return Ok(format!(
                    "Terhubung ({} model ditemukan, model '{}' tersedia).",
                    models.len(),
                    model.trim()
                ));
            }
            return Ok(format!(
                "Endpoint merespons ({} model ditemukan). Pastikan ID model '{}' sudah tepat.",
                models.len(),
                model.trim()
            ));
        }
    }

    // Fallback ping streaming minimal
    let cancel = CancellationToken::new();
    let cfg = ProviderCallConfig {
        protocol,
        base_url,
        model,
        api_key,
        system_prompt: "Reply with OK.",
        messages: &[ChatMessage {
            role: "user".to_string(),
            content: "ping".to_string(),
            reasoning_content: None,
            tool_calls: Vec::new(),
            tool_results: Vec::new(),
            attachments: Vec::new(),
        }],
        tools: &[],
        temperature: Some(0.0),
        max_tokens: Some(8),
    };
    let res = tokio::time::timeout(
        Duration::from_secs(15),
        stream_chat_turn(client, &cfg, &cancel, |_| {}),
    )
    .await
    .map_err(|_| "Uji koneksi melewati batas waktu 15 detik.".to_string())??;
    Ok(format!(
        "Terhubung ke '{}' (respons: '{}').",
        model.trim(),
        truncate_err(&res.text)
    ))
}

fn truncate_err(raw: &str) -> String {
    let s = raw.trim().replace('\n', " ");
    if s.chars().count() > 200 {
        format!("{}...", s.chars().take(200).collect::<String>())
    } else {
        s
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_classify_endpoint_security() {
        assert_eq!(
            classify_endpoint_security("http://127.0.0.1:11434/v1").unwrap(),
            EndpointSecurity::Loopback
        );
        assert_eq!(
            classify_endpoint_security("http://localhost:1234/v1").unwrap(),
            EndpointSecurity::Loopback
        );
        assert_eq!(
            classify_endpoint_security("http://192.168.1.42:8080/v1").unwrap(),
            EndpointSecurity::PrivateLan
        );
        assert_eq!(
            classify_endpoint_security("http://10.0.0.5:11434/v1").unwrap(),
            EndpointSecurity::PrivateLan
        );
        assert_eq!(
            classify_endpoint_security("https://openrouter.ai/api/v1").unwrap(),
            EndpointSecurity::PublicHttps
        );
        assert_eq!(
            classify_endpoint_security("http://api.example.com/v1").unwrap(),
            EndpointSecurity::PublicInsecureHttp
        );
    }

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
    fn test_anthropic_body_enables_prompt_caching() {
        let tool = ToolDefinition {
            name: "get_terminal_context",
            description: "Read context",
            parameters: json!({ "type": "object", "properties": {} }),
            is_mutation: false,
            destructive: false,
            idempotent: true,
            open_world: false,
        };
        let body = build_anthropic_body(&ProviderCallConfig {
            protocol: "anthropic",
            base_url: "https://api.anthropic.com",
            model: "claude-sonnet-4-20250514",
            api_key: "sk-ant-test",
            system_prompt: "You are Kresna",
            messages: &[],
            tools: &[tool],
            temperature: Some(0.2),
            max_tokens: Some(1024),
        });
        assert_eq!(body["system"][0]["cache_control"]["type"], "ephemeral");
        assert_eq!(body["tools"][0]["cache_control"]["type"], "ephemeral");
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

    fn sample_user_with_image(text: &str) -> ChatMessage {
        ChatMessage {
            role: "user".to_string(),
            content: text.to_string(),
            reasoning_content: None,
            tool_calls: Vec::new(),
            tool_results: Vec::new(),
            attachments: vec![ImageAttachment {
                mime_type: "image/png".to_string(),
                data_base64: "AAAA".to_string(),
            }],
        }
    }

    fn call_cfg<'a>(protocol: &'a str, msgs: &'a [ChatMessage]) -> ProviderCallConfig<'a> {
        ProviderCallConfig {
            protocol,
            base_url: "https://example.com",
            model: "m",
            api_key: "k",
            system_prompt: "sys",
            messages: msgs,
            tools: &[],
            temperature: None,
            max_tokens: None,
        }
    }

    #[test]
    fn test_vision_payload_per_wire_protocol() {
        let msgs = vec![sample_user_with_image("Audit chart ini")];

        // OpenAI-Compatible: content array berisi text + image_url data URL
        let openai = build_openai_body(&call_cfg("openai_compat", &msgs), false);
        assert_eq!(openai["messages"][1]["content"][0]["type"], "text");
        assert_eq!(openai["messages"][1]["content"][1]["type"], "image_url");
        assert_eq!(
            openai["messages"][1]["content"][1]["image_url"]["url"],
            "data:image/png;base64,AAAA"
        );

        // Anthropic: blok image HARUS sebelum blok text
        let anth = build_anthropic_body(&call_cfg("anthropic", &msgs));
        assert_eq!(anth["messages"][0]["content"][0]["type"], "image");
        assert_eq!(anth["messages"][0]["content"][0]["source"]["media_type"], "image/png");
        assert_eq!(anth["messages"][0]["content"][1]["type"], "text");

        // Gemini: parts berisi text lalu inline_data
        let gem = build_gemini_body(&call_cfg("gemini", &msgs));
        assert_eq!(gem["contents"][0]["parts"][0]["text"], "Audit chart ini");
        assert_eq!(gem["contents"][0]["parts"][1]["inline_data"]["mime_type"], "image/png");
        assert_eq!(gem["contents"][0]["parts"][1]["inline_data"]["data"], "AAAA");
    }

    #[test]
    fn test_prune_old_attachments_keeps_only_latest_user_turn() {
        let mut msgs = vec![
            sample_user_with_image("Turn lama"),
            ChatMessage {
                role: "assistant".to_string(),
                content: "Jawaban".to_string(),
                reasoning_content: None,
                tool_calls: Vec::new(),
                tool_results: Vec::new(),
                attachments: Vec::new(),
            },
            sample_user_with_image("Turn aktif"),
        ];
        prune_old_attachments(&mut msgs);
        assert!(msgs[0].attachments.is_empty());
        assert!(msgs[0].content.contains(OLD_ATTACHMENT_PLACEHOLDER));
        assert_eq!(msgs[2].attachments.len(), 1);
        assert!(!msgs[2].content.contains(OLD_ATTACHMENT_PLACEHOLDER));

        // Idempoten: pemangkasan ulang tidak menggandakan placeholder
        prune_old_attachments(&mut msgs);
        assert_eq!(msgs[0].content.matches(OLD_ATTACHMENT_PLACEHOLDER).count(), 1);
    }
}
