//! Adapter 3 wire protocol LLM (`openai_compat`, `anthropic`, `gemini`),
//! katalog preset 1-klik lokal/cloud, validasi keamanan transport URL,
//! serta utilitas *Test Koneksi* dan *Model Discovery*.

use crate::ai::protocols::{adapter_for_protocol, truncate_err, LlmWireAdapter};
use crate::ai::TokenUsage;
use crate::mcp::catalog::ToolDefinition;
use serde::{Deserialize, Serialize};
use serde_json::Value;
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

pub use crate::ai::protocols::gemini::sanitize_schema_for_gemini;
pub use crate::ai::protocols::openai::OpenAiToolCallAccumulator;

/// Jenis delta yang diteruskan ke pemanggil streaming.
#[derive(Debug, Clone)]
pub enum DeltaKind {
    Text(String),
    Reasoning(String),
}

/// Menjalankan 1 putaran streaming terhadap salah satu dari 3 protokol wire LLM.
pub async fn stream_chat_turn<F>(
    client: &reqwest::Client,
    cfg: &ProviderCallConfig<'_>,
    cancel: &CancellationToken,
    mut on_delta: F,
) -> Result<StreamTurnOutput, String>
where
    F: FnMut(DeltaKind) + Send,
{
    let adapter = adapter_for_protocol(cfg.protocol);
    adapter.stream_turn(client, cfg, cancel, &mut on_delta).await
}

/// Mengambil daftar model dari provider (plus fallback `/api/tags` untuk Ollama lokal).
pub async fn fetch_provider_models(
    client: &reqwest::Client,
    protocol: &str,
    base_url: &str,
    api_key: &str,
) -> Result<Vec<String>, String> {
    let adapter = adapter_for_protocol(protocol);
    adapter.fetch_models(client, base_url, api_key).await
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
    fn test_prune_old_attachments_keeps_only_latest_user_turn() {
        let sample = |text: &str| ChatMessage {
            role: "user".to_string(),
            content: text.to_string(),
            reasoning_content: None,
            tool_calls: Vec::new(),
            tool_results: Vec::new(),
            attachments: vec![ImageAttachment {
                mime_type: "image/png".to_string(),
                data_base64: "AAAA".to_string(),
            }],
        };
        let mut msgs = vec![
            sample("Turn lama"),
            ChatMessage {
                role: "assistant".to_string(),
                content: "Jawaban".to_string(),
                reasoning_content: None,
                tool_calls: Vec::new(),
                tool_results: Vec::new(),
                attachments: Vec::new(),
            },
            sample("Turn aktif"),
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
