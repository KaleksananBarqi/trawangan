//! Subsistem inti **`Rembug`** (In-App AI Chat & Custom LLM Hub) di Rust Core.
//!
//! Menangani koneksi HTTP bebas CORS, parser SSE zero-crate, 3 protokol wire LLM
//! (`openai_compat`, `anthropic`, `gemini`), tool-calling loop in-process terhadap
//! `src-tauri/src/mcp/catalog.rs`, persetujuan mutasi *in-flight* (`Ask Before Mutate`),
//! dan streaming berurutan ke Svelte 5 via `tauri::ipc::Channel`.
//! Mematuhi isolasi mutlak `ADR-0031` (nol eksekusi order broker/MT5).

pub mod commands;
pub mod context_guard;
pub mod export;
pub mod personas;
pub mod protocols;
pub mod providers;
pub mod slash_commands;
pub mod sse;
pub mod tool_loop;
pub mod turn_runner;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::sync::oneshot;
use tokio_util::sync::CancellationToken;

/// Batas maksimal iterasi tool-call per giliran percakapan (ADR-0035).
pub const MAX_TOOL_ITERATIONS: usize = 8;

/// Batas waktu tunggu koneksi HTTP ke endpoint LLM (request stream tidak memakai timeout total pendek).
pub const LLM_CONNECT_TIMEOUT: Duration = Duration::from_secs(15);

/// Batas waktu tunggu kartu konfirmasi batch `Ask Before Mutate` (ADR-0035 Fase 2: 10 menit).
pub const APPROVAL_TIMEOUT: Duration = Duration::from_secs(600);

/// Batas maksimal lampiran gambar per pesan (ADR-0035 Fase 2).
pub const MAX_ATTACHMENTS_PER_MESSAGE: usize = 3;
/// Batas maksimal ukuran 1 gambar (2 MB).
pub const MAX_ATTACHMENT_BYTES: usize = 2 * 1024 * 1024;
/// Batas maksimal ukuran total seluruh gambar dalam 1 pesan (4 MB).
pub const MAX_TOTAL_ATTACHMENTS_BYTES: usize = 4 * 1024 * 1024;

static STREAM_SEQ: AtomicU64 = AtomicU64::new(1);

/// Pratinjau satu aksi mutasi di kartu batch `Ask Before Mutate`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MutationActionPreview {
    pub id: String,
    pub name: String,
    pub arguments: Value,
}

/// Keputusan pengguna atas batch mutasi yang sedang dijeda (*in-flight pause*).
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MutationBatchDecision {
    pub approved_ids: Vec<String>,
    #[serde(default)]
    pub approve_thread_autonomous: bool,
    #[serde(default)]
    pub rejected_all: bool,
}

struct PendingApprovalEntry {
    thread_id: String,
    tx: oneshot::Sender<MutationBatchDecision>,
}

/// State runtime `Rembug` yang dikelola Tauri (`app.manage`).
#[derive(Clone)]
pub struct AiChatState {
    pub active_streams: Arc<Mutex<HashMap<String, (u64, CancellationToken)>>>,
    pending_approvals: Arc<Mutex<HashMap<String, PendingApprovalEntry>>>,
    pub http_client: reqwest::Client,
}

impl Default for AiChatState {
    fn default() -> Self {
        Self::new()
    }
}

impl AiChatState {
    pub fn new() -> Self {
        let http_client = reqwest::Client::builder()
            .connect_timeout(LLM_CONNECT_TIMEOUT)
            .user_agent("trawangan-rembug/0.73.0")
            .build()
            .unwrap_or_default();

        Self {
            active_streams: Arc::new(Mutex::new(HashMap::new())),
            pending_approvals: Arc::new(Mutex::new(HashMap::new())),
            http_client,
        }
    }

    /// Mendaftarkan `CancellationToken` baru untuk `thread_id` (dan membatalkan stream lama jika ada).
    pub fn begin_stream(&self, thread_id: &str) -> (u64, CancellationToken) {
        let seq = STREAM_SEQ.fetch_add(1, Ordering::Relaxed);
        let token = CancellationToken::new();
        let mut map = self
            .active_streams
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        if let Some((_, prev)) = map.insert(thread_id.to_string(), (seq, token.clone())) {
            prev.cancel();
        }
        self.cancel_thread_approvals(thread_id);
        (seq, token)
    }

    /// Menghapus token stream saat giliran selesai (hanya bila ID run masih sama).
    pub fn finish_stream(&self, thread_id: &str, seq: u64) {
        let mut map = self
            .active_streams
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        if let Some((existing_seq, _)) = map.get(thread_id) {
            if *existing_seq == seq {
                map.remove(thread_id);
            }
        }
    }

    /// Membatalkan stream aktif pada `thread_id`. Mengembalikan `true` jika ada stream aktif.
    pub fn cancel_stream(&self, thread_id: &str) -> bool {
        self.cancel_thread_approvals(thread_id);
        let mut map = self
            .active_streams
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        if let Some((_, token)) = map.remove(thread_id) {
            token.cancel();
            return true;
        }
        false
    }

    /// Mendaftarkan `oneshot` baru untuk batch konfirmasi `Ask Before Mutate`.
    pub fn register_approval(
        &self,
        batch_id: &str,
        thread_id: &str,
    ) -> oneshot::Receiver<MutationBatchDecision> {
        let (tx, rx) = oneshot::channel();
        let mut map = self
            .pending_approvals
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        map.insert(
            batch_id.to_string(),
            PendingApprovalEntry {
                thread_id: thread_id.to_string(),
                tx,
            },
        );
        rx
    }

    /// Menghapus entri approval yang kedaluwarsa atau dibatalkan.
    pub fn remove_approval(&self, batch_id: &str) {
        let mut map = self
            .pending_approvals
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        map.remove(batch_id);
    }

    /// Mengirim keputusan pengguna ke batch mutasi yang sedang menunggu.
    pub fn resolve_approval(&self, batch_id: &str, decision: MutationBatchDecision) -> bool {
        let entry = {
            let mut map = self
                .pending_approvals
                .lock()
                .unwrap_or_else(|e| e.into_inner());
            map.remove(batch_id)
        };
        if let Some(e) = entry {
            return e.tx.send(decision).is_ok();
        }
        false
    }

    /// Membuang seluruh approval yang tertunda pada satu thread (saat Stop / hapus thread).
    pub fn cancel_thread_approvals(&self, thread_id: &str) {
        let mut map = self
            .pending_approvals
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        map.retain(|_, v| v.thread_id != thread_id);
    }
}

/// Statistik pemakaian token yang dikembalikan provider LLM.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TokenUsage {
    pub prompt_tokens: u64,
    pub completion_tokens: u64,
    pub cached_tokens: Option<u64>,
}

/// Event streaming berurutan dari Rust Core ke UI Svelte 5 melalui `tauri::ipc::Channel`.
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum AiStreamEvent {
    TextDelta {
        delta: String,
    },
    ReasoningDelta {
        delta: String,
    },
    ToolCallStart {
        id: String,
        name: String,
        arguments: Value,
    },
    ToolCallResult {
        id: String,
        name: String,
        ok: bool,
        duration_ms: u64,
        summary: String,
    },
    MutationApprovalRequired {
        batch_id: String,
        actions: Vec<MutationActionPreview>,
    },
    MutationBatchResolved {
        batch_id: String,
        approved_count: usize,
        rejected_count: usize,
        escalated_autonomous: bool,
    },
    Usage {
        prompt_tokens: u64,
        completion_tokens: u64,
        cached_tokens: Option<u64>,
    },
    ContextCompacted {
        dropped_messages: usize,
        compacted_tool_outputs: usize,
        estimated_tokens: u64,
        context_window: u32,
    },
    Done {
        message_id: String,
        finish_reason: Option<String>,
    },
    Error {
        message: String,
    },
    Cancelled,
}
