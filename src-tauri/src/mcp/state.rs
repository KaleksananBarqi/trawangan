//! Manajemen state runtime `MCP Live State Mirror`, antrean `oneshot` IPC frontend,
//! dan *token-bucket rate limiter* per provider untuk fetch OHLCV live.

use crate::mcp::config::{load_or_init_config, McpConfig};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, VecDeque};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

static REQ_COUNTER: AtomicU64 = AtomicU64::new(1);

fn next_req_id() -> String {
    let seq = REQ_COUNTER.fetch_add(1, Ordering::Relaxed);
    format!("mcp-req-{seq}")
}
use tauri::{AppHandle, Emitter};
use tokio::sync::{broadcast, oneshot, RwLock};
use tokio::task::JoinHandle;
use tokio_util::sync::CancellationToken;

/// Batas waktu tunggu respons IPC dari WebView Svelte ke Rust Core.
pub const FRONTEND_IPC_TIMEOUT: Duration = Duration::from_secs(3);

/// Batas waktu tunggu respons IPC khusus aksi mutasi (memuat simbol/layout butuh sedikit lebih lama).
pub const FRONTEND_MUTATION_IPC_TIMEOUT: Duration = Duration::from_secs(5);

/// Kapasitas token-bucket per provider untuk permintaan OHLCV live (30 req/menit).
pub const RATE_LIMIT_CAPACITY: f64 = 30.0;
pub const RATE_LIMIT_REFILL_PER_SEC: f64 = 30.0 / 60.0;

/// Kapasitas token-bucket untuk mutasi MCP per menit (30 mutasi/menit).
pub const MUTATION_RATE_LIMIT_CAPACITY: f64 = 30.0;
pub const MUTATION_RATE_LIMIT_REFILL_PER_SEC: f64 = 30.0 / 60.0;

/// Batas maksimal objek coretan dalam 1 batch `add_chart_drawings`.
pub const MAX_MCP_DRAWING_BATCH: usize = 20;

/// Batas maksimal Price Alert aktif buatan MCP secara bersamaan.
pub const MAX_MCP_ACTIVE_ALERTS: usize = 10;

/// Batas maksimal koneksi subscription MCP simultan (anti-RAM bloat).
pub const MAX_MCP_SUBSCRIBERS: usize = 16;

/// Jendela *coalescing/debounce* minimum per URI notifikasi (500 ms).
pub const EVENT_COALESCE_WINDOW: Duration = Duration::from_millis(500);

/// Kapasitas ring buffer log aktivitas MCP di memori untuk tab Settings.
pub const MAX_MCP_ACTIVITY_LOG: usize = 20;

/// Snapshot konteks terminal live yang disinkronkan dari frontend Svelte.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct McpLiveSnapshot {
    #[serde(default)]
    pub workspace_id: String,
    #[serde(default)]
    pub workspace_name: String,
    #[serde(default)]
    pub layout: String,
    #[serde(default)]
    pub active_cell_index: usize,
    #[serde(default)]
    pub symbol: String,
    #[serde(default)]
    pub provider_id: String,
    #[serde(default)]
    pub timeframe: String,
    #[serde(default)]
    pub price_style: Option<String>,
    #[serde(default)]
    pub timezone: Option<String>,
    #[serde(default)]
    pub visible_range: Option<Value>,
    #[serde(default)]
    pub last_price: Option<f64>,
    #[serde(default)]
    pub cells: Vec<Value>,
    #[serde(default)]
    pub indicators: Vec<Value>,
    #[serde(default)]
    pub strategy_report: Option<Value>,
    #[serde(default)]
    pub drawings: Vec<Value>,
    #[serde(default)]
    pub active_plans: Vec<Value>,
    #[serde(default)]
    pub derivatives: Option<Value>,
    #[serde(default)]
    pub macro_events: Vec<Value>,
    #[serde(default)]
    pub updated_at: i64,
}

#[derive(Debug, Clone)]
struct Bucket {
    tokens: f64,
    last_refill: Instant,
}

/// *Token-bucket rate limiter* per provider untuk melindungi API publik bursa.
#[derive(Debug, Default)]
pub struct ProviderRateLimiter {
    buckets: Mutex<HashMap<String, Bucket>>,
    capacity: f64,
    refill_per_sec: f64,
}

impl ProviderRateLimiter {
    pub fn new(capacity: f64, refill_per_sec: f64) -> Self {
        Self {
            buckets: Mutex::new(HashMap::new()),
            capacity,
            refill_per_sec,
        }
    }

    /// Mencoba mengambil satu token untuk `provider`. Mengembalikan `Err(retry_after_ms)` jika penuh.
    pub fn try_acquire(&self, provider: &str) -> Result<(), u64> {
        let key = if provider.trim().is_empty() {
            "default".to_string()
        } else {
            provider.trim().to_lowercase()
        };
        let now = Instant::now();
        let mut map = self.buckets.lock().unwrap_or_else(|e| e.into_inner());
        let bucket = map.entry(key).or_insert(Bucket {
            tokens: self.capacity,
            last_refill: now,
        });

        let elapsed = now.duration_since(bucket.last_refill).as_secs_f64();
        bucket.tokens = (bucket.tokens + elapsed * self.refill_per_sec).min(self.capacity);
        bucket.last_refill = now;

        if bucket.tokens >= 1.0 {
            bucket.tokens -= 1.0;
            Ok(())
        } else {
            let needed = 1.0 - bucket.tokens;
            let wait_secs = (needed / self.refill_per_sec).max(0.1);
            Err((wait_secs * 1000.0).ceil() as u64)
        }
    }
}

/// Payload event Tauri yang dikirim dari Rust ke frontend Svelte untuk query on-demand.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpFrontendRequestEvent {
    pub req_id: String,
    pub action: String,
    pub params: Value,
}

/// Event domain yang disiarkan ke seluruh subscriber `subscriptions/listen` aktif.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum McpDomainEvent {
    ResourceUpdated(String),
    ResourcesListChanged,
}

/// Bus notifikasi dengan *coalescing/debounce* 500 ms per URI agar SSE stabil tanpa kehilangan event akhir.
#[derive(Debug)]
pub struct McpEventBus {
    sender: broadcast::Sender<McpDomainEvent>,
    last_emitted: Arc<Mutex<HashMap<String, Instant>>>,
    pending_trailing: Arc<Mutex<HashMap<String, McpDomainEvent>>>,
    coalesce_window: Duration,
}

impl McpEventBus {
    pub fn new(coalesce_window: Duration) -> Self {
        let (sender, _) = broadcast::channel(128);
        Self {
            sender,
            last_emitted: Arc::new(Mutex::new(HashMap::new())),
            pending_trailing: Arc::new(Mutex::new(HashMap::new())),
            coalesce_window,
        }
    }

    /// Memancarkan event seketika jika di luar jendela `coalesce_window`, atau menunda dan memadatkan
    /// ke *trailing emit* terbaru saat jendela masih aktif. Mengembalikan `true` jika langsung disiarkan.
    pub fn emit(&self, event: McpDomainEvent) -> bool {
        let key = match &event {
            McpDomainEvent::ResourceUpdated(uri) => format!("upd:{uri}"),
            McpDomainEvent::ResourcesListChanged => "list_changed".to_string(),
        };

        let now = Instant::now();
        let remaining_wait = {
            let mut map = self.last_emitted.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(prev) = map.get(&key) {
                let elapsed = now.duration_since(*prev);
                if elapsed < self.coalesce_window {
                    Some(self.coalesce_window - elapsed)
                } else {
                    map.insert(key.clone(), now);
                    None
                }
            } else {
                map.insert(key.clone(), now);
                None
            }
        };

        if let Some(wait) = remaining_wait {
            let should_spawn = {
                let mut trailing = self.pending_trailing.lock().unwrap_or_else(|e| e.into_inner());
                let already_scheduled = trailing.contains_key(&key);
                trailing.insert(key.clone(), event);
                !already_scheduled
            };

            if should_spawn {
                if let Ok(rt) = tokio::runtime::Handle::try_current() {
                    let sender = self.sender.clone();
                    let last_emitted = self.last_emitted.clone();
                    let pending_trailing = self.pending_trailing.clone();
                    rt.spawn(async move {
                        tokio::time::sleep(wait).await;
                        let next_ev = {
                            let mut trailing =
                                pending_trailing.lock().unwrap_or_else(|e| e.into_inner());
                            trailing.remove(&key)
                        };
                        if let Some(ev) = next_ev {
                            let mut map = last_emitted.lock().unwrap_or_else(|e| e.into_inner());
                            map.insert(key, Instant::now());
                            drop(map);
                            let _ = sender.send(ev);
                        }
                    });
                }
            }
            return false;
        }

        {
            let mut trailing = self.pending_trailing.lock().unwrap_or_else(|e| e.into_inner());
            trailing.remove(&key);
        }

        let _ = self.sender.send(event);
        true
    }

    pub fn subscribe(&self) -> broadcast::Receiver<McpDomainEvent> {
        self.sender.subscribe()
    }
}

/// Penjaga RAII untuk menghitung subscriber aktif (`<= MAX_MCP_SUBSCRIBERS`).
#[derive(Debug)]
pub struct SubscriberGuard {
    counter: Arc<AtomicUsize>,
}

impl SubscriberGuard {
    pub fn try_acquire(counter: Arc<AtomicUsize>, max_subscribers: usize) -> Result<Self, String> {
        let mut current = counter.load(Ordering::SeqCst);
        loop {
            if current >= max_subscribers {
                return Err(format!(
                    "Batas maksimal {max_subscribers} subscriber MCP simultan telah tercapai."
                ));
            }
            match counter.compare_exchange_weak(
                current,
                current + 1,
                Ordering::SeqCst,
                Ordering::SeqCst,
            ) {
                Ok(_) => return Ok(Self { counter }),
                Err(observed) => current = observed,
            }
        }
    }
}

impl Drop for SubscriberGuard {
    fn drop(&mut self) {
        self.counter.fetch_sub(1, Ordering::SeqCst);
    }
}

/// Entri observabilitas ringan (tanpa argumen sensitif) untuk ring buffer 20 panggilan MCP terakhir.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpActivityEntry {
    pub timestamp_ms: i64,
    pub method: String,
    pub name: Option<String>,
    pub ok: bool,
    pub duration_ms: u64,
    pub error: Option<String>,
}

/// Mendeteksi path absolut biner pendamping `trawangan-mcp` secara portabel.
pub fn detect_trawangan_mcp_binary_path() -> Option<String> {
    let exe_name = if cfg!(windows) {
        "trawangan-mcp.exe"
    } else {
        "trawangan-mcp"
    };

    if let Ok(curr) = std::env::current_exe() {
        if let Some(dir) = curr.parent() {
            let sibling = dir.join(exe_name);
            if sibling.is_file() {
                return Some(sibling.to_string_lossy().to_string());
            }
        }
    }

    if let Ok(cwd) = std::env::current_dir() {
        for rel in [
            format!("crates/trawangan-mcp/target/release/{exe_name}"),
            format!("crates/trawangan-mcp/target/debug/{exe_name}"),
        ] {
            let candidate = cwd.join(rel);
            if candidate.is_file() {
                return Some(candidate.to_string_lossy().to_string());
            }
        }
    }

    if let Some(path_var) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path_var) {
            let candidate = dir.join(exe_name);
            if candidate.is_file() {
                return Some(candidate.to_string_lossy().to_string());
            }
        }
    }

    None
}

/// Konteks bersama yang digunakan oleh handler MCP maupun layer HTTP/IPC.
#[derive(Clone)]
pub struct McpContext {
    pub app_data_dir: PathBuf,
    pub db_path: PathBuf,
    pub snapshot: Arc<RwLock<McpLiveSnapshot>>,
    pub pending_requests: Arc<Mutex<HashMap<String, oneshot::Sender<Result<Value, String>>>>>,
    pub rate_limiter: Arc<ProviderRateLimiter>,
    pub mutation_rate_limiter: Arc<ProviderRateLimiter>,
    pub allow_mutations: Arc<AtomicBool>,
    pub event_bus: Arc<McpEventBus>,
    pub active_subscribers: Arc<AtomicUsize>,
    pub activity_log: Arc<Mutex<VecDeque<McpActivityEntry>>>,
    pub http_client: reqwest::Client,
    pub app_handle: Option<AppHandle>,
    /// Kebijakan pemanggil terskop (`None` = `Local MCP Bridge` eksternal, `Some` = `Rembug` in-process).
    pub caller_policy: Option<crate::mcp::data::ToolCallerPolicy>,
}

impl McpContext {
    /// Membuat salinan konteks terskop dengan kebijakan pemanggil tertentu (murah: hanya `Arc` clone).
    pub fn with_policy(&self, policy: crate::mcp::data::ToolCallerPolicy) -> Self {
        let mut scoped = self.clone();
        scoped.caller_policy = Some(policy);
        scoped
    }

    /// Label sumber pemanggil untuk penanda kepemilikan anotasi (`'mcp'` atau `'chat'`).
    pub fn source_tag_label(&self) -> &'static str {
        match self.caller_policy.map(|p| p.source_tag) {
            Some(crate::mcp::data::ToolSource::Chat) => "chat",
            _ => "mcp",
        }
    }

    pub fn new(app_data_dir: PathBuf, db_path: PathBuf, app_handle: Option<AppHandle>) -> Self {
        let http_client = reqwest::Client::builder()
            .timeout(Duration::from_secs(10))
            .user_agent("trawangan-mcp/0.72.0")
            .build()
            .unwrap_or_default();

        Self {
            app_data_dir,
            db_path,
            snapshot: Arc::new(RwLock::new(McpLiveSnapshot::default())),
            pending_requests: Arc::new(Mutex::new(HashMap::new())),
            rate_limiter: Arc::new(ProviderRateLimiter::new(
                RATE_LIMIT_CAPACITY,
                RATE_LIMIT_REFILL_PER_SEC,
            )),
            mutation_rate_limiter: Arc::new(ProviderRateLimiter::new(
                MUTATION_RATE_LIMIT_CAPACITY,
                MUTATION_RATE_LIMIT_REFILL_PER_SEC,
            )),
            allow_mutations: Arc::new(AtomicBool::new(false)),
            event_bus: Arc::new(McpEventBus::new(EVENT_COALESCE_WINDOW)),
            active_subscribers: Arc::new(AtomicUsize::new(0)),
            activity_log: Arc::new(Mutex::new(VecDeque::with_capacity(MAX_MCP_ACTIVITY_LOG))),
            http_client,
            app_handle,
            caller_policy: None,
        }
    }

    /// Mencatat riwayat panggilan MCP ke ring buffer berkapasitas 20 entri terbaru.
    pub fn record_activity(
        &self,
        method: &str,
        name: Option<&str>,
        ok: bool,
        duration_ms: u64,
        error: Option<&str>,
    ) {
        let entry = McpActivityEntry {
            timestamp_ms: chrono::Utc::now().timestamp_millis(),
            method: method.to_string(),
            name: name.map(str::to_string),
            ok,
            duration_ms,
            error: error.map(|s| s.chars().take(180).collect()),
        };
        let mut log = self.activity_log.lock().unwrap_or_else(|e| e.into_inner());
        if log.len() >= MAX_MCP_ACTIVITY_LOG {
            log.pop_back();
        }
        log.push_front(entry);
    }

    /// Mengembalikan daftar aktivitas MCP terbaru untuk UI Settings.
    pub fn recent_activity(&self) -> Vec<McpActivityEntry> {
        let log = self.activity_log.lock().unwrap_or_else(|e| e.into_inner());
        log.iter().cloned().collect()
    }

    /// Memeriksa apakah sakelar opt-in `allowMutations` sedang aktif.
    pub fn is_mutations_allowed(&self) -> bool {
        self.allow_mutations.load(Ordering::SeqCst)
    }

    /// Memperbarui status sakelar opt-in `allowMutations`.
    pub fn set_allow_mutations(&self, allowed: bool) {
        self.allow_mutations.store(allowed, Ordering::SeqCst);
    }

    /// Mengirim permintaan on-demand ke frontend Svelte dan menunggu balasan via `oneshot`.
    pub async fn request_frontend(&self, action: &str, params: Value) -> Result<Value, String> {
        self.request_frontend_with_timeout(action, params, FRONTEND_IPC_TIMEOUT)
            .await
    }

    /// Mengirim permintaan ke frontend Svelte dengan batas waktu tunggu kustom.
    pub async fn request_frontend_with_timeout(
        &self,
        action: &str,
        params: Value,
        timeout: Duration,
    ) -> Result<Value, String> {
        let Some(handle) = &self.app_handle else {
            return Err("Frontend bridge tidak tersedia pada mode headless/test".to_string());
        };

        let req_id = next_req_id();
        let (tx, rx) = oneshot::channel();

        {
            let mut pending = self
                .pending_requests
                .lock()
                .map_err(|_| "Kunci pending_requests MCP rusak".to_string())?;
            pending.insert(req_id.clone(), tx);
        }

        // Sisipkan penanda sumber pemanggil agar frontend menegakkan isolasi `'chat'` vs `'mcp'`
        let mut params = params;
        if let Value::Object(map) = &mut params {
            map.insert(
                "sourceTag".to_string(),
                Value::String(self.source_tag_label().to_string()),
            );
        }

        let payload = McpFrontendRequestEvent {
            req_id: req_id.clone(),
            action: action.to_string(),
            params,
        };

        if let Err(err) = handle.emit("mcp-frontend-request", payload) {
            if let Ok(mut pending) = self.pending_requests.lock() {
                pending.remove(&req_id);
            }
            return Err(format!("Gagal mengirim event ke frontend: {err}"));
        }

        match tokio::time::timeout(timeout, rx).await {
            Ok(Ok(res)) => res,
            Ok(Err(_)) => Err("Kanal respons frontend ditutup sebelum membalas".to_string()),
            Err(_) => {
                if let Ok(mut pending) = self.pending_requests.lock() {
                    pending.remove(&req_id);
                }
                Err(format!(
                    "Timeout menunggu respons frontend Svelte ({} detik)",
                    timeout.as_secs()
                ))
            }
        }
    }

    /// Menyelesaikan permintaan frontend yang tertunda dari Tauri command `resolve_mcp_frontend_response`.
    pub fn resolve_frontend(&self, req_id: &str, ok: bool, data: Option<Value>, error: Option<String>) {
        let tx_opt = {
            let mut pending = match self.pending_requests.lock() {
                Ok(guard) => guard,
                Err(poisoned) => poisoned.into_inner(),
            };
            pending.remove(req_id)
        };

        if let Some(tx) = tx_opt {
            let outcome = if ok {
                Ok(data.unwrap_or(Value::Null))
            } else {
                Err(error.unwrap_or_else(|| "Permintaan frontend gagal".to_string()))
            };
            let _ = tx.send(outcome);
        }
    }
}

/// Pegangan server HTTP MCP yang sedang berjalan.
pub struct RunningMcpServer {
    pub bound_port: u16,
    pub token: String,
    pub cancel: CancellationToken,
    pub task: JoinHandle<()>,
}

/// State Tauri terkelola untuk Local MCP Bridge.
pub struct McpServerState {
    pub ctx: McpContext,
    pub config: Mutex<McpConfig>,
    pub running: Mutex<Option<RunningMcpServer>>,
    pub last_error: Mutex<Option<String>>,
}

impl McpServerState {
    pub fn new(app_data_dir: PathBuf, db_path: PathBuf, app_handle: AppHandle) -> Self {
        let config = load_or_init_config(&app_data_dir).unwrap_or_default();
        let ctx = McpContext::new(app_data_dir, db_path, Some(app_handle));
        ctx.set_allow_mutations(config.allow_mutations);

        Self {
            ctx,
            config: Mutex::new(config),
            running: Mutex::new(None),
            last_error: Mutex::new(None),
        }
    }
}

/// Status publik Local MCP Bridge untuk antarmuka Settings (tanpa mengekspos rahasia eksternal).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpStatusPayload {
    pub enabled: bool,
    pub allow_mutations: bool,
    pub running: bool,
    pub configured_port: u16,
    pub active_port: Option<u16>,
    pub token: String,
    pub endpoint_url: Option<String>,
    pub runtime_file_path: String,
    pub last_error: Option<String>,
    pub active_subscribers: usize,
    pub max_subscribers: usize,
    pub proxy_binary_path: Option<String>,
}
