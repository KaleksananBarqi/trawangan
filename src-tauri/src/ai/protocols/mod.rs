//! Seam internal `LlmWireAdapter` untuk tiga protokol wire native `Rembug`
//! (`openai_compat`, `anthropic`, dan `gemini`) tanpa dependensi crate tambahan (`ADR-0003`).

pub mod anthropic;
pub mod gemini;
pub mod openai;

use crate::ai::providers::{DeltaKind, ProviderCallConfig, StreamTurnOutput};
use serde_json::Value;
use std::future::Future;
use std::pin::Pin;
use tokio_util::sync::CancellationToken;

pub type WireBoxFuture<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

/// Kontrak seragam untuk tiap adapter protokol wire LLM.
pub trait LlmWireAdapter: Send + Sync {
    fn stream_turn<'a>(
        &'a self,
        client: &'a reqwest::Client,
        cfg: &'a ProviderCallConfig<'a>,
        cancel: &'a CancellationToken,
        on_delta: &'a mut (dyn FnMut(DeltaKind) + Send),
    ) -> WireBoxFuture<'a, Result<StreamTurnOutput, String>>;

    fn fetch_models<'a>(
        &'a self,
        client: &'a reqwest::Client,
        base_url: &'a str,
        api_key: &'a str,
    ) -> WireBoxFuture<'a, Result<Vec<String>, String>>;
}

/// Enum dispatch statis agar jalur runtime tidak membutuhkan alokasi trait object.
pub enum ResolvedWireAdapter {
    OpenAi(openai::OpenAiAdapter),
    Anthropic(anthropic::AnthropicAdapter),
    Gemini(gemini::GeminiAdapter),
}

/// Mengembalikan adapter protokol wire yang sesuai dengan string `protocol`.
pub fn adapter_for_protocol(protocol: &str) -> ResolvedWireAdapter {
    match protocol {
        "anthropic" => ResolvedWireAdapter::Anthropic(anthropic::AnthropicAdapter),
        "gemini" => ResolvedWireAdapter::Gemini(gemini::GeminiAdapter),
        _ => ResolvedWireAdapter::OpenAi(openai::OpenAiAdapter),
    }
}

impl LlmWireAdapter for ResolvedWireAdapter {
    fn stream_turn<'a>(
        &'a self,
        client: &'a reqwest::Client,
        cfg: &'a ProviderCallConfig<'a>,
        cancel: &'a CancellationToken,
        on_delta: &'a mut (dyn FnMut(DeltaKind) + Send),
    ) -> WireBoxFuture<'a, Result<StreamTurnOutput, String>> {
        match self {
            Self::OpenAi(a) => a.stream_turn(client, cfg, cancel, on_delta),
            Self::Anthropic(a) => a.stream_turn(client, cfg, cancel, on_delta),
            Self::Gemini(a) => a.stream_turn(client, cfg, cancel, on_delta),
        }
    }

    fn fetch_models<'a>(
        &'a self,
        client: &'a reqwest::Client,
        base_url: &'a str,
        api_key: &'a str,
    ) -> WireBoxFuture<'a, Result<Vec<String>, String>> {
        match self {
            Self::OpenAi(a) => a.fetch_models(client, base_url, api_key),
            Self::Anthropic(a) => a.fetch_models(client, base_url, api_key),
            Self::Gemini(a) => a.fetch_models(client, base_url, api_key),
        }
    }
}

/// Memotong pesan error HTTP agar ringkas dan aman ditampilkan di antarmuka.
pub(crate) fn truncate_err(raw: &str) -> String {
    let s = raw.trim().replace('\n', " ");
    if s.chars().count() > 200 {
        format!("{}...", s.chars().take(200).collect::<String>())
    } else {
        s
    }
}

/// Mengekstrak daftar `id` model dari respons `{ "data": [{ "id": "..." }] }`.
pub(crate) fn extract_ids_from_data_array(val: &Value) -> Vec<String> {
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
