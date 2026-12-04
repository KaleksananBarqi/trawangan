// Modul Opt-In Execution Bridge (ADR-0031)
// Menyediakan enkripsi kredensial lokal di SQLite dan konektor eksekusi manual langsung ke:
// 1. Binance (Spot & USDⓈ-M Futures) via HMAC-SHA256 murni
// 2. Bitunix (Spot & Perpetual Futures) via SHA256 OpenAPI
// 3. Broker CFD / MetaTrader 5 via Local MT5 Socket Bridge (127.0.0.1)

use crate::db::DbState;
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, State};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::oneshot;

static NONCE_COUNTER: AtomicU64 = AtomicU64::new(1);

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Mt5CommandAck {
    pub cmd_id: String,
    pub ok: bool,
    pub ticket: Option<String>,
    pub retcode: Option<i64>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Mt5MarketWatchSymbol {
    pub symbol: String,
    pub description: String,
    pub digits: u32,
    pub point: f64,
    pub tick_size: f64,
    pub bid: f64,
    pub ask: f64,
    pub spread: i64,
    pub updated_at_ms: i64,
    #[serde(default)]
    pub contract_size: f64,
    #[serde(default)]
    pub tick_value: f64,
    #[serde(default)]
    pub volume_min: f64,
    #[serde(default)]
    pub volume_step: f64,
    #[serde(default)]
    pub volume_max: f64,
    #[serde(default)]
    pub trade_mode: Option<i64>,
    #[serde(default)]
    pub market_status: Option<String>,
    #[serde(default)]
    pub next_open_ms: Option<i64>,
    #[serde(default)]
    pub next_close_ms: Option<i64>,
    #[serde(default)]
    pub last_tick_time_ms: Option<i64>,
    #[serde(default)]
    pub server_time_ms: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Mt5TickPayload {
    pub symbol: String,
    pub time_ms: i64,
    pub bid: f64,
    pub ask: f64,
    pub last: f64,
    pub volume: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BrokerProtectionRule {
    pub ticket: String,
    pub symbol: String,
    #[serde(default)]
    pub bep_enabled: bool,
    #[serde(default)]
    pub bep_trigger_r: f64,
    #[serde(default)]
    pub bep_trigger_price: f64,
    #[serde(default)]
    pub bep_offset_pts: f64,
    #[serde(default)]
    pub initial_risk_price: f64,
    #[serde(default)]
    pub bep_done: bool,
    #[serde(default)]
    pub trail_enabled: bool,
    #[serde(default)]
    pub trail_dist_pts: f64,
    #[serde(default)]
    pub trail_step_pts: f64,
    #[serde(default)]
    pub trail_act_pts: f64,
    #[serde(default)]
    pub trail_dist_r: f64,
    #[serde(default)]
    pub trail_act_r: f64,
    #[serde(default)]
    pub is_pending_armed: bool,
    #[serde(default)]
    pub partial_enabled: bool,
    #[serde(default)]
    pub partial_price: f64,
    #[serde(default)]
    pub partial_pct: f64,
    #[serde(default)]
    pub bep_after_partial: bool,
    #[serde(default)]
    pub partial_done: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BrokerTradeHistoryItem {
    pub id: String,
    pub symbol: String,
    pub side: String,
    pub volume: f64,
    pub entry_price: f64,
    pub exit_price: f64,
    pub realized_pnl: f64,
    pub closed_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModifyPendingOrderInput {
    pub broker_id: String,
    pub symbol: String,
    pub order_id: String,
    pub side: String,
    pub order_type: String,
    pub quantity: f64,
    pub price: f64,
    pub stop_loss: Option<f64>,
    pub take_profit: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CloseAllPositionReport {
    pub position_id: String,
    pub symbol: String,
    pub ok: bool,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CloseAllResult {
    pub success: bool,
    pub total: usize,
    pub closed: usize,
    pub failed: usize,
    pub reports: Vec<CloseAllPositionReport>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SetMt5ProtectionInput {
    pub ticket: String,
    pub symbol: String,
    pub bep_enabled: bool,
    pub bep_trigger_r: f64,
    pub bep_trigger_price: f64,
    pub bep_offset_pts: f64,
    pub initial_risk_price: f64,
    pub trail_enabled: bool,
    pub trail_dist_pts: f64,
    pub trail_step_pts: f64,
    pub trail_act_pts: f64,
    #[serde(default)]
    pub trail_dist_r: f64,
    #[serde(default)]
    pub trail_act_r: f64,
    pub partial_enabled: bool,
    pub partial_price: f64,
    pub partial_pct: f64,
    pub bep_after_partial: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BrokerPartialTpSlItem {
    pub id: String,
    pub position_id: String,
    pub symbol: String,
    pub kind: String, // "TP" | "SL"
    pub trigger_price: f64,
    pub quantity: f64,
    pub percentage: f64,
    #[serde(default)]
    pub bep_after_hit: bool,
    pub status: String, // "ACTIVE" | "DONE"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpsertPartialTpSlInput {
    pub broker_id: String,
    pub position_id: String,
    pub symbol: String,
    pub side: String, // "LONG" | "SHORT"
    pub kind: String, // "TP" | "SL"
    pub level_id: Option<String>,
    pub trigger_price: f64,
    pub quantity: f64,
    pub percentage: f64,
    #[serde(default)]
    pub bep_after_hit: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModifyPartialTpSlPriceInput {
    pub broker_id: String,
    pub position_id: String,
    pub symbol: String,
    pub side: String,
    pub kind: String,
    pub level_id: String,
    pub trigger_price: f64,
    pub quantity: f64,
    pub percentage: f64,
    #[serde(default)]
    pub bep_after_hit: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CancelPartialTpSlInput {
    pub broker_id: String,
    pub position_id: String,
    pub symbol: String,
    pub level_id: String,
}

#[derive(Default)]
struct Mt5Cache {
    expected_token: String,
    last_seen_ms: i64,
    summary: Option<BrokerAccountSummary>,
    positions: Vec<BrokerPositionItem>,
    orders: Vec<BrokerOpenOrderItem>,
    protections: Vec<BrokerProtectionRule>,
    partial_levels: Vec<BrokerPartialTpSlItem>,
    pending_commands: VecDeque<serde_json::Value>,
    pending_acks: HashMap<String, oneshot::Sender<Mt5CommandAck>>,
    pending_rates: HashMap<String, oneshot::Sender<Result<Vec<crate::db::Candle>, String>>>,
    pending_history: HashMap<String, oneshot::Sender<Result<Vec<BrokerTradeHistoryItem>, String>>>,
    symbols: Vec<Mt5MarketWatchSymbol>,
    watch_symbols: HashSet<String>,
}

pub struct Mt5BridgeState {
    cache: Arc<Mutex<Mt5Cache>>,
    listener_control: Mutex<Option<(u16, Arc<AtomicBool>, tauri::async_runtime::JoinHandle<()>)>>,
    app_handle: Mutex<Option<AppHandle>>,
}

impl Mt5BridgeState {
    pub fn new() -> Self {
        Self {
            cache: Arc::new(Mutex::new(Mt5Cache::default())),
            listener_control: Mutex::new(None),
            app_handle: Mutex::new(None),
        }
    }

    pub fn set_app_handle(&self, app: AppHandle) {
        if let Ok(mut guard) = self.app_handle.lock() {
            *guard = Some(app);
        }
    }

    fn get_app_handle(&self) -> Option<AppHandle> {
        self.app_handle.lock().ok().and_then(|g| g.clone())
    }
}

const MAX_HTTP_HEADER_BYTES: usize = 64 * 1024;
const MAX_HTTP_BODY_BYTES: usize = 8 * 1024 * 1024;
/// Batas koneksi paralel listener MT5 (EA hanya butuh beberapa koneksi singkat).
const MAX_MT5_CONCURRENT_CONNECTIONS: usize = 8;

#[derive(Debug, Clone)]
pub struct ParsedHttpRequest {
    pub method: String,
    pub path: String,
    pub token: String,
    /// Header `Origin` mentah; kosong bila tidak ada (EA MT5 `WebRequest` tidak mengirimnya).
    pub origin: String,
    pub body: String,
}

#[derive(Debug, Clone)]
pub struct HttpReadError {
    pub status_code: u16,
    pub message: String,
}

/// Membaca satu request HTTP lengkap dari stream async hingga batas header `\r\n\r\n` dan panjang `Content-Length`.
pub async fn read_http_request<R: AsyncReadExt + Unpin>(
    reader: &mut R,
) -> Result<ParsedHttpRequest, HttpReadError> {
    let mut raw = Vec::with_capacity(4096);
    let mut chunk = [0u8; 4096];
    let header_end = loop {
        if let Some(pos) = raw.windows(4).position(|w| w == b"\r\n\r\n") {
            break pos;
        }
        if raw.len() >= MAX_HTTP_HEADER_BYTES {
            return Err(HttpReadError {
                status_code: 431,
                message: "Request header terlalu besar".to_string(),
            });
        }
        let n = tokio::time::timeout(std::time::Duration::from_secs(5), reader.read(&mut chunk))
            .await
            .map_err(|_| HttpReadError {
                status_code: 408,
                message: "Timeout membaca header HTTP".to_string(),
            })?
            .map_err(|e| HttpReadError {
                status_code: 400,
                message: format!("Gagal membaca socket: {}", e),
            })?;
        if n == 0 {
            return Err(HttpReadError {
                status_code: 400,
                message: "Koneksi ditutup sebelum header selesai".to_string(),
            });
        }
        raw.extend_from_slice(&chunk[..n]);
    };

    let head_str = String::from_utf8_lossy(&raw[..header_end]);
    let mut lines = head_str.lines();
    let first_line = lines.next().unwrap_or("");
    let mut parts = first_line.split_whitespace();
    let method = parts.next().unwrap_or("").to_ascii_uppercase();
    let path = parts.next().unwrap_or("").to_string();
    if method.is_empty() || path.is_empty() {
        return Err(HttpReadError {
            status_code: 400,
            message: "Baris request HTTP tidak valid".to_string(),
        });
    }

    let mut token = String::new();
    let mut origin = String::new();
    let mut content_length: usize = 0;
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            let key = k.trim();
            let val = v.trim();
            if key.eq_ignore_ascii_case("X-Trawangan-Token") {
                token = val.to_string();
            } else if key.eq_ignore_ascii_case("Origin") {
                origin = val.to_string();
            } else if key.eq_ignore_ascii_case("Content-Length") {
                content_length = val.parse::<usize>().map_err(|_| HttpReadError {
                    status_code: 400,
                    message: "Header Content-Length tidak valid".to_string(),
                })?;
            }
        }
    }

    if content_length > MAX_HTTP_BODY_BYTES {
        return Err(HttpReadError {
            status_code: 413,
            message: format!("Payload melebihi batas maksimum {} byte", MAX_HTTP_BODY_BYTES),
        });
    }

    let body_start = header_end + 4;
    let mut body_bytes = raw[body_start..].to_vec();
    while body_bytes.len() < content_length {
        let remaining = content_length - body_bytes.len();
        let to_read = remaining.min(65536);
        let mut body_chunk = vec![0u8; to_read];
        let n = tokio::time::timeout(
            std::time::Duration::from_secs(5),
            reader.read(&mut body_chunk),
        )
        .await
        .map_err(|_| HttpReadError {
            status_code: 408,
            message: "Timeout membaca body HTTP".to_string(),
        })?
        .map_err(|e| HttpReadError {
            status_code: 400,
            message: format!("Gagal membaca body HTTP: {}", e),
        })?;
        if n == 0 {
            return Err(HttpReadError {
                status_code: 400,
                message: "Body HTTP terpotong sebelum Content-Length terpenuhi".to_string(),
            });
        }
        body_bytes.extend_from_slice(&body_chunk[..n]);
    }
    body_bytes.truncate(content_length);

    Ok(ParsedHttpRequest {
        method,
        path,
        token,
        origin,
        body: String::from_utf8_lossy(&body_bytes).into_owned(),
    })
}

fn format_mt5_ack_error(ack: &Mt5CommandAck) -> String {
    let code_prefix = ack
        .retcode
        .map(|c| format!(" [{}]", c))
        .unwrap_or_default();
    let msg = if ack.message.trim().is_empty() {
        "Eksekusi ditolak oleh terminal MT5".to_string()
    } else {
        ack.message.trim().to_string()
    };
    format!("MT5 Error{}: {}", code_prefix, msg)
}

fn next_mt5_cmd_id(prefix: &str) -> String {
    let seq = NONCE_COUNTER.fetch_add(1, Ordering::Relaxed);
    let ts = chrono::Utc::now().timestamp_millis();
    format!("{}-{}-{}", prefix, ts, seq)
}

/// Mengirim perintah ke antrean EA MT5 dan menunggu ACK asli melalui kanal `oneshot`.
async fn dispatch_mt5_command_with_ack(
    cache: &Arc<Mutex<Mt5Cache>>,
    mut cmd: serde_json::Value,
    timeout_ms: u64,
) -> Result<Mt5CommandAck, String> {
    let cmd_id = next_mt5_cmd_id("mt5cmd");
    if let Some(obj) = cmd.as_object_mut() {
        obj.insert("cmdId".to_string(), serde_json::Value::String(cmd_id.clone()));
        obj.insert("queueId".to_string(), serde_json::Value::String(cmd_id.clone()));
    }
    let (tx, rx) = oneshot::channel();
    {
        let mut guard = cache.lock().map_err(|e| e.to_string())?;
        guard.pending_acks.insert(cmd_id.clone(), tx);
        guard.pending_commands.push_back(cmd);
    }

    match tokio::time::timeout(std::time::Duration::from_millis(timeout_ms), rx).await {
        Ok(Ok(ack)) => {
            if ack.ok {
                Ok(ack)
            } else {
                Err(format_mt5_ack_error(&ack))
            }
        }
        Ok(Err(_)) => {
            if let Ok(mut guard) = cache.lock() {
                guard.pending_acks.remove(&cmd_id);
            }
            Err("Kanal konfirmasi MT5 terputus sebelum ACK diterima.".to_string())
        }
        Err(_) => {
            if let Ok(mut guard) = cache.lock() {
                guard.pending_acks.remove(&cmd_id);
            }
            Err("Timeout menunggu konfirmasi (ACK) dari EA TrawanganMT5Bridge.mq5. Pastikan terminal MT5 aktif dan Algo Trading menyala hijau.".to_string())
        }
    }
}

/// Meminta candle historis (`CopyRates`) dari EA MT5 melalui antrean perintah `RATES` dan menunggu hasil via `POST /mt5-rates`.
async fn fetch_mt5_candles_from_cache(
    cache: &Arc<Mutex<Mt5Cache>>,
    symbol: &str,
    timeframe: &str,
    limit: usize,
    timeout_ms: u64,
) -> Result<Vec<crate::db::Candle>, String> {
    let clean_sym = symbol.trim();
    if clean_sym.is_empty() {
        return Err("Simbol MT5 kosong.".to_string());
    }
    let cmd_id = next_mt5_cmd_id("mt5rates");
    let cmd = serde_json::json!({
        "action": "RATES",
        "cmdId": cmd_id,
        "symbol": clean_sym,
        "timeframe": timeframe.trim(),
        "count": limit.clamp(1, 5000),
    });
    let (tx, rx) = oneshot::channel();
    {
        let mut guard = cache.lock().map_err(|e| e.to_string())?;
        guard.pending_rates.insert(cmd_id.clone(), tx);
        guard.pending_commands.push_back(cmd);
    }

    match tokio::time::timeout(std::time::Duration::from_millis(timeout_ms), rx).await {
        Ok(Ok(res)) => res,
        Ok(Err(_)) => {
            if let Ok(mut guard) = cache.lock() {
                guard.pending_rates.remove(&cmd_id);
            }
            Err("Kanal data candle MT5 terputus.".to_string())
        }
        Err(_) => {
            if let Ok(mut guard) = cache.lock() {
                guard.pending_rates.remove(&cmd_id);
            }
            Err(format!(
                "Timeout mengambil candle MT5 untuk {}. Pastikan EA TrawanganMT5Bridge aktif di chart MT5.",
                clean_sym
            ))
        }
    }
}

/// Perbandingan constant-time agar panjang prefiks token yang cocok tidak bocor lewat timing.
fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    let mut diff = usize::from(a.len() != b.len());
    let max = a.len().max(b.len());
    for i in 0..max {
        let x = a.get(i).copied().unwrap_or(0);
        let y = b.get(i).copied().unwrap_or(0);
        diff |= (x ^ y) as usize;
    }
    diff == 0
}

/// Otorisasi request bridge MT5 (fail-closed): tolak bila `Origin` browser ada, token belum di-set, atau token salah.
fn authorize_mt5_request(expected_token: &str, token_header: &str, origin: &str) -> Result<(), (&'static str, String)> {
    // EA MT5 tidak pernah mengirim Origin; keberadaannya berarti request dari browser (CSRF / DNS-rebinding).
    if !origin.trim().is_empty() {
        return Err((
            "HTTP/1.1 403 Forbidden",
            serde_json::json!({ "error": "Browser origin is not allowed" }).to_string(),
        ));
    }
    if expected_token.is_empty() {
        return Err((
            "HTTP/1.1 401 Unauthorized",
            serde_json::json!({ "error": "MT5 bridge token is not configured" }).to_string(),
        ));
    }
    if !constant_time_eq(token_header.as_bytes(), expected_token.as_bytes()) {
        return Err((
            "HTTP/1.1 401 Unauthorized",
            serde_json::json!({ "error": "Invalid X-Trawangan-Token" }).to_string(),
        ));
    }
    Ok(())
}

fn extract_mt5_ea_version(val: &serde_json::Value) -> Option<String> {
    val.get("eaVersion")
        .or_else(|| val.get("ea_version"))
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

/// Memproses satu request HTTP dari EA MT5 secara terpusat (dipakai oleh listener TCP dan unit test).
fn process_mt5_http_request(
    cache_ref: &Arc<Mutex<Mt5Cache>>,
    app_handle: Option<&AppHandle>,
    method: &str,
    path: &str,
    token_header: &str,
    origin: &str,
    body: &str,
) -> (&'static str, String) {
    let route_path = path.split('?').next().unwrap_or(path);
    if method != "POST" {
        return (
            "HTTP/1.1 200 OK",
            serde_json::json!({ "service": "trawangan-mt5-bridge", "ok": true }).to_string(),
        );
    }

    // Validasi token lokal untuk seluruh endpoint POST
    {
        let guard = cache_ref.lock().unwrap_or_else(|e| e.into_inner());
        if let Err(resp) = authorize_mt5_request(&guard.expected_token, token_header, origin) {
            return resp;
        }
    }

    match route_path {
        "/mt5-sync" => {
            let Ok(val) = serde_json::from_str::<serde_json::Value>(body.trim()) else {
                return (
                    "HTTP/1.1 400 Bad Request",
                    serde_json::json!({ "error": "Invalid JSON payload" }).to_string(),
                );
            };
            let mut guard = cache_ref.lock().unwrap_or_else(|e| e.into_inner());
            guard.last_seen_ms = chrono::Utc::now().timestamp_millis();
            let ea_ver = extract_mt5_ea_version(&val);
            guard.summary = Some(BrokerAccountSummary {
                broker_id: "mt5".to_string(),
                connected: true,
                currency: val
                    .get("currency")
                    .and_then(|v| v.as_str())
                    .unwrap_or("USD")
                    .to_string(),
                balance: val.get("balance").and_then(|v| v.as_f64()).unwrap_or(0.0),
                equity: val.get("equity").and_then(|v| v.as_f64()).unwrap_or(0.0),
                available_margin: val
                    .get("freeMargin")
                    .and_then(|v| v.as_f64())
                    .unwrap_or(0.0),
                server_info: val
                    .get("server")
                    .and_then(|v| v.as_str())
                    .unwrap_or("MT5 Local EA Bridge")
                    .to_string(),
                ea_version: ea_ver,
            });
            if let Some(arr) = val.get("positions").and_then(|v| v.as_array()) {
                guard.positions = parse_mt5_positions(arr);
            }
            if let Some(arr) = val.get("orders").and_then(|v| v.as_array()) {
                guard.orders = parse_mt5_orders(arr);
            }
            if let Some(arr) = val.get("protections").and_then(|v| v.as_array()) {
                guard.protections = parse_mt5_protections(arr);
            }
            if let Some(arr) = val.get("partialLevels").and_then(|v| v.as_array()) {
                guard.partial_levels = parse_mt5_partial_levels(arr);
            }
            let watch_list: Vec<serde_json::Value> = guard
                .watch_symbols
                .iter()
                .map(|s| serde_json::Value::String(s.clone()))
                .collect();
            let mut next_cmd = guard
                .pending_commands
                .pop_front()
                .unwrap_or_else(|| serde_json::json!({ "ok": true }));
            if let Some(obj) = next_cmd.as_object_mut() {
                obj.insert("watchSymbols".to_string(), serde_json::Value::Array(watch_list));
            }
            ("HTTP/1.1 200 OK", next_cmd.to_string())
        }
        "/mt5-ack" => {
            let Ok(val) = serde_json::from_str::<serde_json::Value>(body.trim()) else {
                return (
                    "HTTP/1.1 400 Bad Request",
                    serde_json::json!({ "error": "Invalid JSON payload" }).to_string(),
                );
            };
            let cmd_id = pick_json_string(&val, &["cmdId", "queueId", "cmd_id"]);
            if cmd_id.is_empty() {
                return (
                    "HTTP/1.1 400 Bad Request",
                    serde_json::json!({ "error": "Missing cmdId" }).to_string(),
                );
            }
            let ok = val.get("ok").and_then(|v| v.as_bool()).unwrap_or(false);
            let ticket_raw = pick_json_string(&val, &["ticket", "orderId", "deal"]);
            let ticket = if ticket_raw.is_empty() || ticket_raw == "0" {
                None
            } else {
                Some(ticket_raw)
            };
            let retcode = val.get("retcode").and_then(|v| v.as_i64());
            let message = pick_json_string(&val, &["message", "error"]);
            let ack = Mt5CommandAck {
                cmd_id: cmd_id.clone(),
                ok,
                ticket,
                retcode,
                message,
            };
            let tx = {
                let mut guard = cache_ref.lock().unwrap_or_else(|e| e.into_inner());
                guard.last_seen_ms = chrono::Utc::now().timestamp_millis();
                guard.pending_acks.remove(&cmd_id)
            };
            if let Some(sender) = tx {
                let _ = sender.send(ack);
            }
            ("HTTP/1.1 200 OK", serde_json::json!({ "ok": true }).to_string())
        }
        "/mt5-symbols" => {
            let Ok(val) = serde_json::from_str::<serde_json::Value>(body.trim()) else {
                return (
                    "HTTP/1.1 400 Bad Request",
                    serde_json::json!({ "error": "Invalid JSON payload" }).to_string(),
                );
            };
            let now_ms = chrono::Utc::now().timestamp_millis();
            let normalize_epoch_ms = |v: Option<i64>| -> Option<i64> {
                v.filter(|t| *t > 0)
                    .map(|t| if t < 10_000_000_000 { t * 1000 } else { t })
            };
            let top_server_ms = normalize_epoch_ms(
                val.get("serverTimeMs")
                    .or_else(|| val.get("server_time_ms"))
                    .or_else(|| val.get("serverTimeSec"))
                    .and_then(|v| v.as_i64()),
            );
            let mut parsed = Vec::new();
            if let Some(arr) = val.get("symbols").and_then(|v| v.as_array()) {
                for item in arr {
                    let sym = pick_json_string(item, &["symbol", "name"]);
                    if sym.is_empty() {
                        continue;
                    }
                    let raw_status = pick_json_string(item, &["marketStatus", "market_status"]);
                    let market_status = if raw_status.is_empty() {
                        None
                    } else {
                        Some(raw_status)
                    };
                    parsed.push(Mt5MarketWatchSymbol {
                        symbol: sym,
                        description: pick_json_string(item, &["description", "desc"]),
                        digits: item.get("digits").and_then(|v| v.as_u64()).unwrap_or(5) as u32,
                        point: pick_json_f64(item, &["point"]).unwrap_or(0.00001),
                        tick_size: pick_json_f64(item, &["tickSize", "tick_size"]).unwrap_or(0.00001),
                        bid: pick_json_f64(item, &["bid"]).unwrap_or(0.0),
                        ask: pick_json_f64(item, &["ask"]).unwrap_or(0.0),
                        spread: item.get("spread").and_then(|v| v.as_i64()).unwrap_or(0),
                        updated_at_ms: now_ms,
                        contract_size: pick_json_f64(item, &["contractSize", "contract_size"]).unwrap_or(1.0),
                        tick_value: pick_json_f64(item, &["tickValue", "tick_value"]).unwrap_or(0.0),
                        volume_min: pick_json_f64(item, &["volumeMin", "volume_min"]).unwrap_or(0.01),
                        volume_step: pick_json_f64(item, &["volumeStep", "volume_step"]).unwrap_or(0.01),
                        volume_max: pick_json_f64(item, &["volumeMax", "volume_max"]).unwrap_or(100.0),
                        trade_mode: item
                            .get("tradeMode")
                            .or_else(|| item.get("trade_mode"))
                            .and_then(|v| v.as_i64()),
                        market_status,
                        next_open_ms: normalize_epoch_ms(
                            item.get("nextOpenMs")
                                .or_else(|| item.get("next_open_ms"))
                                .or_else(|| item.get("nextOpenEpochSec"))
                                .and_then(|v| v.as_i64()),
                        ),
                        next_close_ms: normalize_epoch_ms(
                            item.get("nextCloseMs")
                                .or_else(|| item.get("next_close_ms"))
                                .or_else(|| item.get("nextCloseEpochSec"))
                                .and_then(|v| v.as_i64()),
                        ),
                        last_tick_time_ms: normalize_epoch_ms(
                            item.get("lastTickTimeMs")
                                .or_else(|| item.get("last_tick_time_ms"))
                                .or_else(|| item.get("lastTickTimeSec"))
                                .and_then(|v| v.as_i64()),
                        ),
                        server_time_ms: normalize_epoch_ms(
                            item.get("serverTimeMs")
                                .or_else(|| item.get("server_time_ms"))
                                .or_else(|| item.get("serverTimeSec"))
                                .and_then(|v| v.as_i64()),
                        )
                        .or(top_server_ms),
                    });
                }
            }
            let count = parsed.len();
            let mut guard = cache_ref.lock().unwrap_or_else(|e| e.into_inner());
            guard.last_seen_ms = now_ms;
            guard.symbols = parsed;
            (
                "HTTP/1.1 200 OK",
                serde_json::json!({ "ok": true, "count": count }).to_string(),
            )
        }
        "/mt5-rates" => {
            let Ok(val) = serde_json::from_str::<serde_json::Value>(body.trim()) else {
                return (
                    "HTTP/1.1 400 Bad Request",
                    serde_json::json!({ "error": "Invalid JSON payload" }).to_string(),
                );
            };
            let cmd_id = pick_json_string(&val, &["cmdId", "queueId", "cmd_id"]);
            if cmd_id.is_empty() {
                return (
                    "HTTP/1.1 400 Bad Request",
                    serde_json::json!({ "error": "Missing cmdId" }).to_string(),
                );
            }
            let ok = val.get("ok").and_then(|v| v.as_bool()).unwrap_or(true);
            let err_msg = pick_json_string(&val, &["message", "error"]);
            let result = if !ok {
                Err(if err_msg.is_empty() {
                    "Gagal mengambil data CopyRates dari MT5".to_string()
                } else {
                    err_msg
                })
            } else {
                let mut candles = Vec::new();
                if let Some(arr) = val.get("bars").and_then(|v| v.as_array()) {
                    for b in arr {
                        let raw_time = b.get("time").and_then(|v| v.as_i64()).unwrap_or(0);
                        if raw_time <= 0 {
                            continue;
                        }
                        let time_ms = if raw_time < 10_000_000_000 {
                            raw_time * 1000
                        } else {
                            raw_time
                        };
                        let open = pick_json_f64(b, &["open"]).unwrap_or(0.0);
                        let high = pick_json_f64(b, &["high"]).unwrap_or(open);
                        let low = pick_json_f64(b, &["low"]).unwrap_or(open);
                        let close = pick_json_f64(b, &["close"]).unwrap_or(open);
                        let volume = pick_json_f64(b, &["volume", "tickVolume"]).unwrap_or(0.0);
                        candles.push(crate::db::Candle {
                            time: time_ms,
                            open,
                            high,
                            low,
                            close,
                            volume,
                        });
                    }
                }
                candles.sort_by_key(|c| c.time);
                Ok(candles)
            };
            let tx = {
                let mut guard = cache_ref.lock().unwrap_or_else(|e| e.into_inner());
                guard.last_seen_ms = chrono::Utc::now().timestamp_millis();
                guard.pending_rates.remove(&cmd_id)
            };
            if let Some(sender) = tx {
                let _ = sender.send(result);
            }
            ("HTTP/1.1 200 OK", serde_json::json!({ "ok": true }).to_string())
        }
        "/mt5-ticks" => {
            let Ok(val) = serde_json::from_str::<serde_json::Value>(body.trim()) else {
                return (
                    "HTTP/1.1 400 Bad Request",
                    serde_json::json!({ "error": "Invalid JSON payload" }).to_string(),
                );
            };
            let now_ms = chrono::Utc::now().timestamp_millis();
            let mut ticks = Vec::new();
            if let Some(arr) = val.get("ticks").and_then(|v| v.as_array()) {
                for item in arr {
                    let sym = pick_json_string(item, &["symbol"]);
                    if sym.is_empty() {
                        continue;
                    }
                    let raw_time = item
                        .get("timeMs")
                        .or_else(|| item.get("time_ms"))
                        .or_else(|| item.get("time"))
                        .and_then(|v| v.as_i64())
                        .unwrap_or(now_ms);
                    let time_ms = if raw_time > 0 && raw_time < 10_000_000_000 {
                        raw_time * 1000
                    } else {
                        raw_time
                    };
                    let bid = pick_json_f64(item, &["bid"]).unwrap_or(0.0);
                    let ask = pick_json_f64(item, &["ask"]).unwrap_or(bid);
                    let last = pick_json_f64(item, &["last"]).unwrap_or(bid);
                    let volume = pick_json_f64(item, &["volume"]).unwrap_or(0.0);
                    ticks.push(Mt5TickPayload {
                        symbol: sym,
                        time_ms,
                        bid,
                        ask,
                        last,
                        volume,
                    });
                }
            }
            {
                let mut guard = cache_ref.lock().unwrap_or_else(|e| e.into_inner());
                guard.last_seen_ms = now_ms;
                for tick in &ticks {
                    if let Some(existing) = guard.symbols.iter_mut().find(|s| s.symbol == tick.symbol)
                    {
                        if tick.bid > 0.0 {
                            existing.bid = tick.bid;
                        }
                        if tick.ask > 0.0 {
                            existing.ask = tick.ask;
                        }
                        existing.updated_at_ms = now_ms;
                    }
                }
            }
            if let Some(app) = app_handle {
                for tick in &ticks {
                    let _ = app.emit("mt5-tick", tick);
                }
            }
            (
                "HTTP/1.1 200 OK",
                serde_json::json!({ "ok": true, "count": ticks.len() }).to_string(),
            )
        }
        "/mt5-history" => {
            let Ok(val) = serde_json::from_str::<serde_json::Value>(body.trim()) else {
                return (
                    "HTTP/1.1 400 Bad Request",
                    serde_json::json!({ "error": "Invalid JSON payload" }).to_string(),
                );
            };
            let cmd_id = pick_json_string(&val, &["cmdId", "queueId", "cmd_id"]);
            if cmd_id.is_empty() {
                return (
                    "HTTP/1.1 400 Bad Request",
                    serde_json::json!({ "error": "Missing cmdId" }).to_string(),
                );
            }
            let ok = val.get("ok").and_then(|v| v.as_bool()).unwrap_or(true);
            let err_msg = pick_json_string(&val, &["message", "error"]);
            let result = if !ok {
                Err(if err_msg.is_empty() {
                    "Gagal mengambil riwayat trade MT5".to_string()
                } else {
                    err_msg
                })
            } else {
                let mut items = Vec::new();
                if let Some(arr) = val.get("trades").and_then(|v| v.as_array()) {
                    for t in arr {
                        let sym = pick_json_string(t, &["symbol"]);
                        if sym.is_empty() {
                            continue;
                        }
                        let raw_time = t
                            .get("timeMs")
                            .or_else(|| t.get("time_ms"))
                            .and_then(|v| v.as_i64())
                            .unwrap_or(0);
                        items.push(BrokerTradeHistoryItem {
                            id: pick_json_string(t, &["ticket", "id"]),
                            symbol: sym,
                            side: normalize_position_side(&pick_json_string(t, &["side"])),
                            volume: pick_json_f64(t, &["volume"]).unwrap_or(0.0),
                            entry_price: pick_json_f64(t, &["entryPrice", "entry_price"]).unwrap_or(0.0),
                            exit_price: pick_json_f64(t, &["exitPrice", "exit_price"]).unwrap_or(0.0),
                            realized_pnl: pick_json_f64(t, &["profit", "realizedPnl"]).unwrap_or(0.0),
                            closed_at_ms: raw_time,
                        });
                    }
                }
                Ok(items)
            };
            let tx = {
                let mut guard = cache_ref.lock().unwrap_or_else(|e| e.into_inner());
                guard.last_seen_ms = chrono::Utc::now().timestamp_millis();
                guard.pending_history.remove(&cmd_id)
            };
            if let Some(sender) = tx {
                let _ = sender.send(result);
            }
            ("HTTP/1.1 200 OK", serde_json::json!({ "ok": true }).to_string())
        }
        _ => (
            "HTTP/1.1 200 OK",
            serde_json::json!({ "service": "trawangan-mt5-bridge", "ok": true }).to_string(),
        ),
    }
}

fn ensure_mt5_loopback_listener(state: &Mt5BridgeState, token: &str, endpoint_url: &str) {
    if let Ok(mut guard) = state.cache.lock() {
        guard.expected_token = token.to_string();
    }
    let Some((_, port)) = parse_local_mt5_loopback(endpoint_url) else {
        return;
    };

    let mut ctrl = state.listener_control.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((active_port, alive, handle)) = ctrl.take() {
        if active_port == port && alive.load(Ordering::SeqCst) {
            *ctrl = Some((active_port, alive, handle));
            return;
        }
        alive.store(false, Ordering::SeqCst);
        handle.abort();
    }

    let cache = Arc::clone(&state.cache);
    let app_opt = state.get_app_handle();
    let bind_addr = format!("127.0.0.1:{}", port);
    let alive = Arc::new(AtomicBool::new(true));
    let alive_task = Arc::clone(&alive);

    let join_handle = tauri::async_runtime::spawn(async move {
        let Ok(listener) = TcpListener::bind(&bind_addr).await else {
            eprintln!("[MT5 Bridge] Gagal bind loopback listener di {}", bind_addr);
            alive_task.store(false, Ordering::SeqCst);
            return;
        };
        // Batasi koneksi paralel agar alokasi body (hingga 8 MiB per koneksi) tidak menumpuk (ADR-0003).
        let conn_limit = Arc::new(tokio::sync::Semaphore::new(MAX_MT5_CONCURRENT_CONNECTIONS));
        loop {
            let Ok((mut socket, _)) = listener.accept().await else {
                continue;
            };
            let Ok(permit) = Arc::clone(&conn_limit).try_acquire_owned() else {
                // Kapasitas penuh: balas 503 singkat lalu tutup tanpa membaca body.
                tokio::spawn(async move {
                    let _ = socket
                        .write_all(b"HTTP/1.1 503 Service Unavailable\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
                        .await;
                });
                continue;
            };
            let cache_ref = Arc::clone(&cache);
            let app_ref = app_opt.clone();
            tokio::spawn(async move {
                let _permit = permit; // dilepas otomatis saat task selesai
                let req = match read_http_request(&mut socket).await {
                    Ok(r) => r,
                    Err(e) => {
                        let status = match e.status_code {
                            413 => "HTTP/1.1 413 Payload Too Large",
                            408 => "HTTP/1.1 408 Request Timeout",
                            _ => "HTTP/1.1 400 Bad Request",
                        };
                        let err_json = serde_json::json!({ "error": e.message }).to_string();
                        let resp = format!(
                            "{}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                            status,
                            err_json.len(),
                            err_json
                        );
                        let _ = socket.write_all(resp.as_bytes()).await;
                        return;
                    }
                };

                let (status_line, resp_json) = process_mt5_http_request(
                    &cache_ref,
                    app_ref.as_ref(),
                    &req.method,
                    &req.path,
                    &req.token,
                    &req.origin,
                    &req.body,
                );

                let resp = format!(
                    "{}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    status_line,
                    resp_json.len(),
                    resp_json
                );
                let _ = socket.write_all(resp.as_bytes()).await;
            });
        }
    });
    *ctrl = Some((port, alive, join_handle));
}

const DEFAULT_MT5_BRIDGE_PORT: u16 = 15555;

/// Mengurai endpoint MT5 lokal menjadi pasangan `(host_loopback, port)` jika mengarah ke loopback.
pub fn parse_local_mt5_loopback(endpoint: &str) -> Option<(String, u16)> {
    let trimmed = endpoint.trim();
    if trimmed.is_empty() {
        return Some(("127.0.0.1".to_string(), DEFAULT_MT5_BRIDGE_PORT));
    }
    let lower = trimmed.to_ascii_lowercase();
    let without_scheme = lower.strip_prefix("http://")?;
    let authority = without_scheme.split('/').next().unwrap_or("");
    if authority.is_empty() {
        return None;
    }
    let (host, port) = if let Some((h, p_str)) = authority.split_once(':') {
        let port = p_str.parse::<u16>().ok().filter(|p| *p > 0)?;
        (h, port)
    } else {
        (authority, DEFAULT_MT5_BRIDGE_PORT)
    };
    if host == "127.0.0.1" || host == "localhost" {
        Some(("127.0.0.1".to_string(), port))
    } else {
        None
    }
}

fn is_local_mt5_loopback(endpoint: &str) -> bool {
    parse_local_mt5_loopback(endpoint).is_some()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BrokerConfigPublic {
    pub broker_id: String,
    pub market_mode: String, // "futures" | "spot" | "cfd"
    pub api_key_masked: String,
    pub has_secret: bool,
    pub endpoint_url: String,
    pub is_verified: bool,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SaveBrokerCredentialsInput {
    pub broker_id: String,
    pub market_mode: String,
    pub api_key: String,
    pub api_secret: String,
    pub endpoint_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BrokerAccountSummary {
    pub broker_id: String,
    pub connected: bool,
    pub currency: String,
    pub balance: f64,
    pub equity: f64,
    pub available_margin: f64,
    pub server_info: String,
    #[serde(default)]
    pub ea_version: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BrokerPositionItem {
    pub id: String,
    pub symbol: String,
    pub side: String, // "LONG" | "SHORT"
    pub size: f64,
    pub entry_price: f64,
    pub unrealized_pnl: f64,
    pub leverage: Option<u32>,
    #[serde(default)]
    pub current_price: Option<f64>,
    #[serde(default)]
    pub stop_loss: Option<f64>,
    #[serde(default)]
    pub take_profit: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BrokerOpenOrderItem {
    pub order_id: String,
    pub symbol: String,
    pub side: String,       // "BUY" | "SELL"
    pub order_type: String, // "LIMIT" | "MARKET" | "STOP"
    pub price: f64,
    pub quantity: f64,
    #[serde(default)]
    pub stop_loss: Option<f64>,
    #[serde(default)]
    pub take_profit: Option<f64>,
}

const MT5_HEARTBEAT_STALE_MS: i64 = 10_000;

fn pick_json_string(obj: &serde_json::Value, keys: &[&str]) -> String {
    for k in keys {
        if let Some(val) = obj.get(*k) {
            if let Some(s) = val.as_str() {
                let trimmed = s.trim();
                if !trimmed.is_empty() {
                    return trimmed.to_string();
                }
            } else if val.is_u64() || val.is_i64() {
                return val.to_string();
            }
        }
    }
    String::new()
}

fn pick_json_f64(obj: &serde_json::Value, keys: &[&str]) -> Option<f64> {
    for k in keys {
        if let Some(val) = obj.get(*k) {
            if let Some(n) = val.as_f64() {
                if n.is_finite() {
                    return Some(n);
                }
            } else if let Some(s) = val.as_str() {
                if let Ok(n) = s.trim().parse::<f64>() {
                    if n.is_finite() {
                        return Some(n);
                    }
                }
            }
        }
    }
    None
}

fn parse_leverage_opt(obj: &serde_json::Value) -> Option<u32> {
    let val = obj.get("leverage")?;
    if let Some(n) = val.as_u64() {
        return u32::try_from(n).ok();
    }
    if let Some(s) = val.as_str() {
        let cleaned = s.trim().trim_end_matches(['x', 'X']).trim();
        return cleaned.parse::<u32>().ok();
    }
    None
}

fn normalize_position_side(raw: &str) -> String {
    match raw.trim().to_ascii_uppercase().as_str() {
        "SELL" | "SHORT" | "1" => "SHORT".to_string(),
        _ => "LONG".to_string(),
    }
}

fn normalize_order_side(raw: &str) -> String {
    match raw.trim().to_ascii_uppercase().as_str() {
        "SELL" | "SHORT" | "1" => "SELL".to_string(),
        _ => "BUY".to_string(),
    }
}

/// Mengurai array posisi MT5 dengan dukungan field kanonikal (`ticket`, `volume`, `priceOpen`, `priceCurrent`, `profit`, `sl`, `tp`) dan alias kompatibilitas lama.
pub fn parse_mt5_positions(arr: &[serde_json::Value]) -> Vec<BrokerPositionItem> {
    arr.iter()
        .map(|p| {
            let symbol = pick_json_string(p, &["symbol"]);
            let side = normalize_position_side(&pick_json_string(p, &["side", "type"]));
            let mut id = pick_json_string(p, &["ticket", "id", "positionId"]);
            if id.is_empty() && !symbol.is_empty() {
                id = format!("{}:{}", symbol, side);
            }
            BrokerPositionItem {
                id,
                symbol,
                side,
                size: pick_json_f64(p, &["volume", "size", "lots"]).unwrap_or(0.0),
                entry_price: pick_json_f64(p, &["priceOpen", "entryPrice", "price"]).unwrap_or(0.0),
                unrealized_pnl: pick_json_f64(p, &["profit", "unrealizedPnl"]).unwrap_or(0.0),
                leverage: parse_leverage_opt(p),
                current_price: pick_json_f64(p, &["priceCurrent", "markPrice", "currentPrice"]),
                stop_loss: pick_json_f64(p, &["sl", "stopLoss"]).filter(|v| *v > 0.0),
                take_profit: pick_json_f64(p, &["tp", "takeProfit"]).filter(|v| *v > 0.0),
            }
        })
        .collect()
}

/// Mengurai array pending order MT5 dengan dukungan field kanonikal (`ticket`, `type`, `volume`, `price`, `sl`, `tp`) dan alias kompatibilitas lama.
pub fn parse_mt5_orders(arr: &[serde_json::Value]) -> Vec<BrokerOpenOrderItem> {
    arr.iter()
        .map(|o| {
            let order_type = pick_json_string(o, &["type", "orderType"]);
            let side = normalize_order_side(&pick_json_string(o, &["side"]));
            BrokerOpenOrderItem {
                order_id: pick_json_string(o, &["ticket", "orderId", "id"]),
                symbol: pick_json_string(o, &["symbol"]),
                side,
                order_type: if order_type.is_empty() {
                    "LIMIT".to_string()
                } else {
                    order_type.to_ascii_uppercase()
                },
                price: pick_json_f64(o, &["price", "priceOpen"]).unwrap_or(0.0),
                quantity: pick_json_f64(o, &["volume", "quantity", "size"]).unwrap_or(0.0),
                stop_loss: pick_json_f64(o, &["sl", "stopLoss"]).filter(|v| *v > 0.0),
                take_profit: pick_json_f64(o, &["tp", "takeProfit"]).filter(|v| *v > 0.0),
            }
        })
        .collect()
}

fn pick_json_bool(obj: &serde_json::Value, keys: &[&str]) -> bool {
    for k in keys {
        if let Some(val) = obj.get(*k) {
            if let Some(b) = val.as_bool() {
                return b;
            }
            if let Some(n) = val.as_i64() {
                return n != 0;
            }
        }
    }
    false
}

/// Mengurai array aturan proteksi native EA MT5 (Auto-BEP, Trailing Stop, Auto Partial TP).
pub fn parse_mt5_protections(arr: &[serde_json::Value]) -> Vec<BrokerProtectionRule> {
    arr.iter()
        .filter_map(|p| {
            let ticket = pick_json_string(p, &["ticket"]);
            let symbol = pick_json_string(p, &["symbol"]);
            if ticket.is_empty() || symbol.is_empty() {
                return None;
            }
            Some(BrokerProtectionRule {
                ticket,
                symbol,
                bep_enabled: pick_json_bool(p, &["bepEnabled", "bep_enabled"]),
                bep_trigger_r: pick_json_f64(p, &["bepTriggerR", "bep_trigger_r"]).unwrap_or(0.0),
                bep_trigger_price: pick_json_f64(p, &["bepTriggerPrice", "bep_trigger_price"]).unwrap_or(0.0),
                bep_offset_pts: pick_json_f64(p, &["bepOffsetPts", "bep_offset_pts"]).unwrap_or(0.0),
                initial_risk_price: pick_json_f64(p, &["initialRiskPrice", "initial_risk_price"]).unwrap_or(0.0),
                bep_done: pick_json_bool(p, &["bepDone", "bep_done"]),
                trail_enabled: pick_json_bool(p, &["trailEnabled", "trail_enabled"]),
                trail_dist_pts: pick_json_f64(p, &["trailDistPts", "trail_dist_pts"]).unwrap_or(0.0),
                trail_step_pts: pick_json_f64(p, &["trailStepPts", "trail_step_pts"]).unwrap_or(0.0),
                trail_act_pts: pick_json_f64(p, &["trailActPts", "trail_act_pts"]).unwrap_or(0.0),
                trail_dist_r: pick_json_f64(p, &["trailDistR", "trail_dist_r"]).unwrap_or(0.0),
                trail_act_r: pick_json_f64(p, &["trailActR", "trail_act_r"]).unwrap_or(0.0),
                is_pending_armed: pick_json_bool(p, &["isPendingArmed", "is_pending_armed"]),
                partial_enabled: pick_json_bool(p, &["partialEnabled", "partial_enabled"]),
                partial_price: pick_json_f64(p, &["partialPrice", "partial_price"]).unwrap_or(0.0),
                partial_pct: pick_json_f64(p, &["partialPct", "partial_pct"]).unwrap_or(0.0),
                bep_after_partial: pick_json_bool(p, &["bepAfterPartial", "bep_after_partial"]),
                partial_done: pick_json_bool(p, &["partialDone", "partial_done"]),
            })
        })
        .collect()
}

pub fn parse_mt5_partial_levels(arr: &[serde_json::Value]) -> Vec<BrokerPartialTpSlItem> {
    arr.iter()
        .filter_map(|p| {
            let id = pick_json_string(p, &["id", "levelId"]);
            let position_id = pick_json_string(p, &["positionId", "position_id", "ticket"]);
            let symbol = pick_json_string(p, &["symbol"]);
            if id.is_empty() || position_id.is_empty() || symbol.is_empty() {
                return None;
            }
            let kind_raw = pick_json_string(p, &["kind"]).to_ascii_uppercase();
            let kind = if kind_raw == "SL" { "SL".to_string() } else { "TP".to_string() };
            let status_raw = pick_json_string(p, &["status"]).to_ascii_uppercase();
            let status = if status_raw == "DONE" { "DONE".to_string() } else { "ACTIVE".to_string() };
            Some(BrokerPartialTpSlItem {
                id,
                position_id,
                symbol,
                kind,
                trigger_price: pick_json_f64(p, &["triggerPrice", "trigger_price", "price"]).unwrap_or(0.0),
                quantity: pick_json_f64(p, &["quantity", "qty"]).unwrap_or(0.0),
                percentage: pick_json_f64(p, &["percentage", "pct"]).unwrap_or(0.0),
                bep_after_hit: pick_json_bool(p, &["bepAfterHit", "bep_after_hit"]),
                status,
            })
        })
        .collect()
}

fn compute_partial_pct(qty: f64, pos_size: f64) -> f64 {
    if pos_size <= 0.0 || qty <= 0.0 {
        return 0.0;
    }
    let pct = ((qty / pos_size) * 100.0).min(100.0);
    (pct * 100.0).round() / 100.0
}

pub fn parse_binance_partial_tpsl_orders(
    open_orders_arr: &[serde_json::Value],
    positions: &[BrokerPositionItem],
) -> Vec<BrokerPartialTpSlItem> {
    let mut out = Vec::new();
    for o in open_orders_arr {
        let otype = o.get("type").and_then(|v| v.as_str()).unwrap_or("");
        if otype != "STOP_MARKET" && otype != "TAKE_PROFIT_MARKET" {
            continue;
        }
        let close_pos = o.get("closePosition").and_then(|v| v.as_bool()).unwrap_or(false);
        let reduce_only = o.get("reduceOnly").and_then(|v| v.as_bool()).unwrap_or(false);
        if close_pos || !reduce_only {
            continue;
        }
        let sym = o.get("symbol").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let oside = o.get("side").and_then(|v| v.as_str()).unwrap_or("");
        let target_pos_side = if oside == "SELL" { "LONG" } else { "SHORT" };
        let Some(pos) = positions.iter().find(|p| p.symbol == sym && p.side == target_pos_side) else {
            continue;
        };
        let qty = o
            .get("origQty")
            .and_then(|v| v.as_str())
            .and_then(|s| s.parse::<f64>().ok())
            .unwrap_or(0.0);
        let stop_price = o
            .get("stopPrice")
            .and_then(|v| v.as_str())
            .and_then(|s| s.parse::<f64>().ok())
            .unwrap_or(0.0);
        if qty <= 0.0 || stop_price <= 0.0 {
            continue;
        }
        let oid = o
            .get("orderId")
            .map(|v| v.to_string().trim_matches('"').to_string())
            .unwrap_or_default();
        if oid.is_empty() {
            continue;
        }
        out.push(BrokerPartialTpSlItem {
            id: oid,
            position_id: pos.id.clone(),
            symbol: sym,
            kind: if otype == "STOP_MARKET" { "SL".to_string() } else { "TP".to_string() },
            trigger_price: stop_price,
            quantity: qty,
            percentage: compute_partial_pct(qty, pos.size),
            bep_after_hit: false,
            status: "ACTIVE".to_string(),
        });
    }
    out
}

pub fn parse_bitunix_partial_tpsl_orders(
    tpsl_arr: &[serde_json::Value],
    positions: &[BrokerPositionItem],
) -> Vec<BrokerPartialTpSlItem> {
    let mut out = Vec::new();
    for item in tpsl_arr {
        let oid = pick_json_string(item, &["id", "orderId"]);
        let pid = pick_json_string(item, &["positionId"]);
        let sym = pick_json_string(item, &["symbol"]);
        let otype = pick_json_string(item, &["type"]).to_ascii_uppercase();
        if oid.is_empty() || sym.is_empty() || otype == "POSITION_TPSL" {
            continue;
        }
        let pos_opt = positions
            .iter()
            .find(|p| (!pid.is_empty() && p.id == pid) || (pid.is_empty() && p.symbol == sym));
        let pos_id = pos_opt
            .map(|p| p.id.clone())
            .unwrap_or_else(|| if !pid.is_empty() { pid.clone() } else { sym.clone() });
        let pos_size = pos_opt.map(|p| p.size).unwrap_or(0.0);

        let tp_price = pick_json_f64(item, &["tpPrice"]).unwrap_or(0.0);
        let tp_qty = pick_json_f64(item, &["tpQty"]).unwrap_or(0.0);
        let sl_price = pick_json_f64(item, &["slPrice"]).unwrap_or(0.0);
        let sl_qty = pick_json_f64(item, &["slQty"]).unwrap_or(0.0);
        let has_both = tp_price > 0.0 && tp_qty > 0.0 && sl_price > 0.0 && sl_qty > 0.0;

        if tp_price > 0.0 && tp_qty > 0.0 {
            out.push(BrokerPartialTpSlItem {
                id: if has_both { format!("{}:TP", oid) } else { oid.clone() },
                position_id: pos_id.clone(),
                symbol: sym.clone(),
                kind: "TP".to_string(),
                trigger_price: tp_price,
                quantity: tp_qty,
                percentage: compute_partial_pct(tp_qty, pos_size),
                bep_after_hit: false,
                status: "ACTIVE".to_string(),
            });
        }

        if sl_price > 0.0 && sl_qty > 0.0 {
            out.push(BrokerPartialTpSlItem {
                id: if has_both { format!("{}:SL", oid) } else { oid },
                position_id: pos_id,
                symbol: sym,
                kind: "SL".to_string(),
                trigger_price: sl_price,
                quantity: sl_qty,
                percentage: compute_partial_pct(sl_qty, pos_size),
                bep_after_hit: false,
                status: "ACTIVE".to_string(),
            });
        }
    }
    out
}

/// Menyusun snapshot akun MT5 dengan penjaga kedaluwarsa heartbeat (`> 10_000ms` -> `connected = false`).
fn resolve_mt5_account_snapshot(
    cache: &Mt5Cache,
    now_ms: i64,
    port: u16,
) -> Result<(BrokerAccountSummary, Vec<BrokerPositionItem>, Vec<BrokerOpenOrderItem>), String> {
    let mut summary = cache.summary.clone().ok_or_else(|| {
        format!(
            "Belum ada heartbeat dari EA TrawanganMT5Bridge.mq5 di 127.0.0.1:{}.",
            port
        )
    })?;
    if cache.last_seen_ms <= 0 || now_ms.saturating_sub(cache.last_seen_ms) > MT5_HEARTBEAT_STALE_MS
    {
        summary.connected = false;
    }
    Ok((summary, cache.positions.clone(), cache.orders.clone()))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ManualOrderRequest {
    pub broker_id: String,
    pub symbol: String,
    pub side: String,       // "BUY" | "SELL"
    pub order_type: String, // "MARKET" | "LIMIT"
    pub quantity: f64,
    pub price: Option<f64>,
    pub stop_loss: Option<f64>,
    pub take_profit: Option<f64>,
    pub leverage: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ManualOrderResponse {
    pub success: bool,
    pub order_id: String,
    pub message: String,
}

struct StoredBrokerRow {
    market_mode: String,
    api_key: String,
    api_secret_plain: String,
    endpoint_url: String,
    is_verified: bool,
}

pub fn ensure_broker_table(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS broker_credentials (
            broker_id TEXT PRIMARY KEY,
            market_mode TEXT NOT NULL DEFAULT 'futures',
            api_key TEXT NOT NULL DEFAULT '',
            api_secret_enc TEXT NOT NULL DEFAULT '',
            endpoint_url TEXT NOT NULL DEFAULT '',
            is_verified INTEGER NOT NULL DEFAULT 0,
            updated_at INTEGER NOT NULL
        );",
    )
}

fn derive_local_vault_key() -> [u8; 32] {
    let host_hint = std::env::var("HOSTNAME")
        .or_else(|_| std::env::var("COMPUTERNAME"))
        .unwrap_or_else(|_| "trawangan_local_host".to_string());
    let user_hint = std::env::var("USER")
        .or_else(|_| std::env::var("USERNAME"))
        .unwrap_or_else(|_| "trader".to_string());
    let mut hasher = Sha256::new();
    hasher.update(b"trawangan_vault_v1::");
    hasher.update(host_hint.as_bytes());
    hasher.update(b"::");
    hasher.update(user_hint.as_bytes());
    let digest = hasher.finalize();
    let mut key = [0u8; 32];
    key.copy_from_slice(&digest);
    key
}

fn generate_nonce_16() -> [u8; 16] {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let seq = NONCE_COUNTER.fetch_add(1, Ordering::Relaxed);
    let mut h = Sha256::new();
    h.update(nanos.to_le_bytes());
    h.update(seq.to_le_bytes());
    h.update(std::process::id().to_le_bytes());
    let digest = h.finalize();
    let mut out = [0u8; 16];
    out.copy_from_slice(&digest[..16]);
    out
}

fn xor_sha256_stream(key: &[u8; 32], nonce: Option<&[u8]>, data: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(data.len());
    for (idx, b) in data.iter().enumerate() {
        let mut block_hasher = Sha256::new();
        block_hasher.update(key);
        if let Some(n) = nonce {
            block_hasher.update(n);
        }
        block_hasher.update((idx as u64).to_le_bytes());
        let stream_byte = block_hasher.finalize()[0];
        out.push(b ^ stream_byte);
    }
    out
}

fn seal_secret(plain: &str) -> String {
    if plain.is_empty() {
        return String::new();
    }
    let key = derive_local_vault_key();
    let nonce = generate_nonce_16();
    let out = xor_sha256_stream(&key, Some(&nonce), plain.as_bytes());
    format!("v2:{}:{}", hex::encode(nonce), BASE64.encode(out))
}

fn open_secret(encoded: &str) -> String {
    if encoded.is_empty() {
        return String::new();
    }
    let key = derive_local_vault_key();
    if let Some(rest) = encoded.strip_prefix("v2:") {
        let Some((nonce_hex, b64)) = rest.split_once(':') else {
            return String::new();
        };
        let Ok(nonce) = hex::decode(nonce_hex) else {
            return String::new();
        };
        let Ok(cipher) = BASE64.decode(b64) else {
            return String::new();
        };
        let out = xor_sha256_stream(&key, Some(&nonce), &cipher);
        return String::from_utf8(out).unwrap_or_default();
    }

    // Kompatibilitas mundur format v1 (tanpa nonce)
    let Ok(cipher) = BASE64.decode(encoded) else {
        return String::new();
    };
    let out = xor_sha256_stream(&key, None, &cipher);
    String::from_utf8(out).unwrap_or_default()
}

fn mask_key(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.len() <= 8 {
        if trimmed.is_empty() {
            return String::new();
        }
        return "••••••••".to_string();
    }
    format!("{}••••{}", &trimmed[..4], &trimmed[trimmed.len() - 4..])
}

/// Implementasi murni RFC 2104 HMAC-SHA256 menggunakan crate `sha2` tanpa dependensi eksternal tambahan
pub fn hmac_sha256_hex(secret: &str, message: &str) -> String {
    const BLOCK_SIZE: usize = 64;
    let mut key_block = [0u8; BLOCK_SIZE];
    let secret_bytes = secret.as_bytes();
    if secret_bytes.len() > BLOCK_SIZE {
        let mut hasher = Sha256::new();
        hasher.update(secret_bytes);
        let digest = hasher.finalize();
        key_block[..32].copy_from_slice(&digest);
    } else {
        key_block[..secret_bytes.len()].copy_from_slice(secret_bytes);
    }

    let mut ipad = [0x36u8; BLOCK_SIZE];
    let mut opad = [0x5cu8; BLOCK_SIZE];
    for i in 0..BLOCK_SIZE {
        ipad[i] ^= key_block[i];
        opad[i] ^= key_block[i];
    }

    let mut inner = Sha256::new();
    inner.update(ipad);
    inner.update(message.as_bytes());
    let inner_digest = inner.finalize();

    let mut outer = Sha256::new();
    outer.update(opad);
    outer.update(inner_digest);
    hex::encode(outer.finalize())
}

fn sha256_hex(input: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(input.as_bytes());
    hex::encode(hasher.finalize())
}

/// Tanda tangan Bitunix OpenAPI: SHA256(SHA256(nonce + timestamp + apiKey + queryParams + body) + secretKey)
fn bitunix_sign(
    nonce: &str,
    timestamp: &str,
    api_key: &str,
    query_concat: &str,
    body_str: &str,
    secret_key: &str,
) -> String {
    let digest_first = sha256_hex(&format!(
        "{}{}{}{}{}",
        nonce, timestamp, api_key, query_concat, body_str
    ));
    sha256_hex(&format!("{}{}", digest_first, secret_key))
}

fn load_stored_broker(conn: &Connection, broker_id: &str) -> Result<StoredBrokerRow, String> {
    ensure_broker_table(conn).map_err(|e| e.to_string())?;
    conn.query_row(
        "SELECT market_mode, api_key, api_secret_enc, endpoint_url, is_verified FROM broker_credentials WHERE broker_id = ?1",
        params![broker_id],
        |row| {
            let enc: String = row.get(2)?;
            let verified_int: i64 = row.get(4)?;
            Ok(StoredBrokerRow {
                market_mode: row.get(0)?,
                api_key: row.get(1)?,
                api_secret_plain: open_secret(&enc),
                endpoint_url: row.get(3)?,
                is_verified: verified_int != 0,
            })
        },
    )
    .map_err(|_| format!("Kredensial untuk broker '{}' belum dikonfigurasi.", broker_id))
}

fn clean_exchange_symbol(raw: &str) -> String {
    raw.split(':')
        .next_back()
        .unwrap_or(raw)
        .trim()
        .trim_end_matches(".P")
        .trim_end_matches("-PERP")
        .replace(['/', '-'], "")
        .to_uppercase()
}

#[tauri::command]
pub fn list_broker_configs(db: State<'_, DbState>) -> Result<Vec<BrokerConfigPublic>, String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    ensure_broker_table(&conn).map_err(|e| e.to_string())?;
    let mut stmt = conn
        .prepare(
            "SELECT broker_id, market_mode, api_key, api_secret_enc, endpoint_url, is_verified, updated_at
             FROM broker_credentials ORDER BY broker_id ASC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| {
            let key: String = row.get(2)?;
            let enc: String = row.get(3)?;
            let verified_int: i64 = row.get(5)?;
            Ok(BrokerConfigPublic {
                broker_id: row.get(0)?,
                market_mode: row.get(1)?,
                api_key_masked: mask_key(&key),
                has_secret: !enc.is_empty(),
                endpoint_url: row.get(4)?,
                is_verified: verified_int != 0,
                updated_at: row.get(6)?,
            })
        })
        .map_err(|e| e.to_string())?;

    let mut out = Vec::new();
    for item in rows {
        out.push(item.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

#[tauri::command]
pub fn save_broker_credentials(
    app: AppHandle,
    db: State<'_, DbState>,
    mt5_state: State<'_, Mt5BridgeState>,
    input: SaveBrokerCredentialsInput,
) -> Result<BrokerConfigPublic, String> {
    mt5_state.set_app_handle(app);
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    ensure_broker_table(&conn).map_err(|e| e.to_string())?;

    let existing_secret_enc: Option<String> = conn
        .query_row(
            "SELECT api_secret_enc FROM broker_credentials WHERE broker_id = ?1",
            params![input.broker_id],
            |r| r.get(0),
        )
        .ok();

    let existing_key: Option<String> = conn
        .query_row(
            "SELECT api_key FROM broker_credentials WHERE broker_id = ?1",
            params![input.broker_id],
            |r| r.get(0),
        )
        .ok();

    let final_key = if input.api_key.trim().is_empty() {
        existing_key.unwrap_or_default()
    } else {
        input.api_key.trim().to_string()
    };

    let final_enc = if input.api_secret.trim().is_empty() {
        existing_secret_enc.clone().unwrap_or_default()
    } else {
        seal_secret(input.api_secret.trim())
    };

    let default_endpoint = match input.broker_id.as_str() {
        "mt5" => "http://127.0.0.1:15555",
        "bitunix" => "https://fapi.bitunix.com",
        _ => "https://fapi.binance.com",
    };
    let endpoint = input
        .endpoint_url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(default_endpoint)
        .to_string();

    let now = chrono::Utc::now().timestamp_millis();
    if input.broker_id == "mt5" && is_local_mt5_loopback(&endpoint) {
        let plain_token = if input.api_secret.trim().is_empty() {
            existing_secret_enc
                .as_deref()
                .map(open_secret)
                .unwrap_or_default()
        } else {
            input.api_secret.trim().to_string()
        };
        ensure_mt5_loopback_listener(mt5_state.inner(), &plain_token, &endpoint);
    }
    conn.execute(
        "INSERT OR REPLACE INTO broker_credentials
         (broker_id, market_mode, api_key, api_secret_enc, endpoint_url, is_verified, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, 0, ?6)",
        params![
            input.broker_id,
            input.market_mode,
            final_key,
            final_enc,
            endpoint,
            now
        ],
    )
    .map_err(|e| e.to_string())?;

    Ok(BrokerConfigPublic {
        broker_id: input.broker_id,
        market_mode: input.market_mode,
        api_key_masked: mask_key(&final_key),
        has_secret: !final_enc.is_empty(),
        endpoint_url: endpoint,
        is_verified: false,
        updated_at: now,
    })
}

#[tauri::command]
pub fn delete_broker_credentials(db: State<'_, DbState>, broker_id: String) -> Result<(), String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    ensure_broker_table(&conn).map_err(|e| e.to_string())?;
    conn.execute(
        "DELETE FROM broker_credentials WHERE broker_id = ?1",
        params![broker_id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

async fn fetch_account_summary_internal(
    broker_id: &str,
    cfg: &StoredBrokerRow,
) -> Result<BrokerAccountSummary, String> {
    let client = http_client_10s()?;

    match broker_id {
        "binance" => {
            if cfg.api_key.is_empty() || cfg.api_secret_plain.is_empty() {
                return Err("API Key dan Secret Binance wajib diisi.".to_string());
            }
            let ts = chrono::Utc::now().timestamp_millis();
            let query = format!("timestamp={}&recvWindow=5000", ts);
            let sig = hmac_sha256_hex(&cfg.api_secret_plain, &query);
            let is_spot = cfg.market_mode == "spot";
            let base = if is_spot {
                "https://api.binance.com"
            } else {
                "https://fapi.binance.com"
            };
            let path = if is_spot {
                "/api/v3/account"
            } else {
                "/fapi/v2/account"
            };
            let url = format!("{}{}?{}&signature={}", base, path, query, sig);
            let resp = client
                .get(&url)
                .header("X-MBX-APIKEY", &cfg.api_key)
                .send()
                .await
                .map_err(|e| format!("Gagal menghubungi Binance: {}", e))?;

            let status = resp.status();
            let json: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
            if !status.is_success() {
                let msg = json
                    .get("msg")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Koneksi Binance ditolak");
                return Err(format!("Binance API Error: {}", msg));
            }

            if is_spot {
                let mut usdt_free = 0.0;
                let mut usdt_locked = 0.0;
                if let Some(arr) = json.get("balances").and_then(|v| v.as_array()) {
                    for b in arr {
                        if b.get("asset").and_then(|a| a.as_str()) == Some("USDT") {
                            usdt_free = b
                                .get("free")
                                .and_then(|v| v.as_str())
                                .and_then(|s| s.parse::<f64>().ok())
                                .unwrap_or(0.0);
                            usdt_locked = b
                                .get("locked")
                                .and_then(|v| v.as_str())
                                .and_then(|s| s.parse::<f64>().ok())
                                .unwrap_or(0.0);
                        }
                    }
                }
                Ok(BrokerAccountSummary {
                    broker_id: "binance".to_string(),
                    connected: true,
                    currency: "USDT".to_string(),
                    balance: usdt_free + usdt_locked,
                    equity: usdt_free + usdt_locked,
                    available_margin: usdt_free,
                    server_info: "Binance Spot REST".to_string(),
                    ea_version: None,
                })
            } else {
                let wallet: f64 = json
                    .get("totalWalletBalance")
                    .and_then(|v| v.as_str())
                    .and_then(|s| s.parse().ok())
                    .unwrap_or(0.0);
                let margin_bal: f64 = json
                    .get("totalMarginBalance")
                    .and_then(|v| v.as_str())
                    .and_then(|s| s.parse().ok())
                    .unwrap_or(wallet);
                let avail: f64 = json
                    .get("availableBalance")
                    .and_then(|v| v.as_str())
                    .and_then(|s| s.parse().ok())
                    .unwrap_or(wallet);
                Ok(BrokerAccountSummary {
                    broker_id: "binance".to_string(),
                    connected: true,
                    currency: "USDT".to_string(),
                    balance: wallet,
                    equity: margin_bal,
                    available_margin: avail,
                    server_info: "Binance USDⓈ-M Futures".to_string(),
                    ea_version: None,
                })
            }
        }
        "bitunix" => {
            if cfg.api_key.is_empty() || cfg.api_secret_plain.is_empty() {
                return Err("API Key dan Secret Bitunix wajib diisi.".to_string());
            }
            let ts = chrono::Utc::now().timestamp_millis().to_string();
            let nonce = format!("trw{}", ts);
            let query_concat = "marginCoinUSDT";
            let sign = bitunix_sign(&nonce, &ts, &cfg.api_key, query_concat, "", &cfg.api_secret_plain);
            let base = if cfg.endpoint_url.is_empty() {
                "https://fapi.bitunix.com"
            } else {
                cfg.endpoint_url.trim_end_matches('/')
            };
            let url = format!("{}/api/v1/futures/account?marginCoin=USDT", base);
            let resp = client
                .get(&url)
                .header("api-key", &cfg.api_key)
                .header("nonce", &nonce)
                .header("timestamp", &ts)
                .header("sign", &sign)
                .header("Content-Type", "application/json")
                .send()
                .await
                .map_err(|e| format!("Gagal menghubungi Bitunix: {}", e))?;

            let status = resp.status();
            let json: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
            let code = json.get("code").and_then(|c| c.as_i64()).unwrap_or(-1);
            if !status.is_success() || code != 0 {
                let msg = json
                    .get("msg")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Otentikasi Bitunix gagal");
                return Err(format!("Bitunix API Error: {}", msg));
            }
            let data = json.get("data").cloned().unwrap_or(serde_json::Value::Null);
            let avail = data
                .get("available")
                .and_then(|v| v.as_str().and_then(|s| s.parse::<f64>().ok()).or_else(|| v.as_f64()))
                .unwrap_or(0.0);
            let margin = data
                .get("margin")
                .and_then(|v| v.as_str().and_then(|s| s.parse::<f64>().ok()).or_else(|| v.as_f64()))
                .unwrap_or(0.0);
            let pnl = data
                .get("crossUnrealizedPNL")
                .and_then(|v| v.as_str().and_then(|s| s.parse::<f64>().ok()).or_else(|| v.as_f64()))
                .unwrap_or(0.0);

            Ok(BrokerAccountSummary {
                broker_id: "bitunix".to_string(),
                connected: true,
                currency: "USDT".to_string(),
                balance: avail + margin,
                equity: avail + margin + pnl,
                available_margin: avail,
                server_info: "Bitunix Perpetual OpenAPI".to_string(),
                ea_version: None,
            })
        }
        "mt5" => {
            let base = cfg.endpoint_url.trim().trim_end_matches('/');
            let url = format!("{}/account", base);
            let resp = client
                .get(&url)
                .header("X-Trawangan-Token", &cfg.api_secret_plain)
                .send()
                .await
                .map_err(|e| {
                    format!(
                        "Tidak dapat terhubung ke Local MT5 Bridge di {} ({}). Pastikan terminal MetaTrader 5 dan EA TrawanganMT5Bridge sedang aktif.",
                        base, e
                    )
                })?;

            let status = resp.status();
            let json: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
            if !status.is_success() {
                let msg = json
                    .get("error")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Token MT5 lokal tidak cocok");
                return Err(format!("MT5 Bridge Error: {}", msg));
            }
            let ea_ver = extract_mt5_ea_version(&json);
            Ok(BrokerAccountSummary {
                broker_id: "mt5".to_string(),
                connected: true,
                currency: json
                    .get("currency")
                    .and_then(|v| v.as_str())
                    .unwrap_or("USD")
                    .to_string(),
                balance: json.get("balance").and_then(|v| v.as_f64()).unwrap_or(0.0),
                equity: json.get("equity").and_then(|v| v.as_f64()).unwrap_or(0.0),
                available_margin: json
                    .get("freeMargin")
                    .and_then(|v| v.as_f64())
                    .unwrap_or(0.0),
                server_info: json
                    .get("server")
                    .and_then(|v| v.as_str())
                    .unwrap_or("MT5 Local EA Bridge")
                    .to_string(),
                ea_version: ea_ver,
            })
        }
        _ => Err(format!("Broker '{}' tidak dikenal.", broker_id)),
    }
}

/// Menunggu heartbeat pertama EA MT5 masuk hingga batas `wait_ms` sebelum mengembalikan error verifikasi.
async fn wait_for_mt5_heartbeat(
    cache: &Arc<Mutex<Mt5Cache>>,
    port: u16,
    wait_ms: u64,
) -> Result<BrokerAccountSummary, String> {
    let deadline = tokio::time::Instant::now() + std::time::Duration::from_millis(wait_ms);
    loop {
        {
            let guard = cache.lock().map_err(|e| e.to_string())?;
            let now = chrono::Utc::now().timestamp_millis();
            if let Some(s) = &guard.summary {
                if now - guard.last_seen_ms <= 20_000 {
                    return Ok(s.clone());
                }
            }
        }
        let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
        if remaining.is_zero() {
            return Err(format!(
                "Listener MT5 aktif di 127.0.0.1:{}, tetapi EA TrawanganMT5Bridge.mq5 belum mengirim heartbeat. Pastikan EA sudah dipasang di chart MT5 & Algo Trading berwarna hijau.",
                port
            ));
        }
        tokio::time::sleep(remaining.min(std::time::Duration::from_millis(150))).await;
    }
}

#[tauri::command]
pub async fn verify_broker_connection(
    app: AppHandle,
    db: State<'_, DbState>,
    mt5_state: State<'_, Mt5BridgeState>,
    broker_id: String,
) -> Result<BrokerAccountSummary, String> {
    mt5_state.set_app_handle(app);
    let cfg = {
        let conn = db.conn.lock().map_err(|e| e.to_string())?;
        load_stored_broker(&conn, &broker_id)?
    };

    let summary = if broker_id == "mt5" && is_local_mt5_loopback(&cfg.endpoint_url) {
        let port = parse_local_mt5_loopback(&cfg.endpoint_url)
            .map(|(_, p)| p)
            .unwrap_or(DEFAULT_MT5_BRIDGE_PORT);
        ensure_mt5_loopback_listener(mt5_state.inner(), &cfg.api_secret_plain, &cfg.endpoint_url);
        wait_for_mt5_heartbeat(&mt5_state.cache, port, 2_500).await?
    } else {
        fetch_account_summary_internal(&broker_id, &cfg).await?
    };

    {
        let conn = db.conn.lock().map_err(|e| e.to_string())?;
        let now = chrono::Utc::now().timestamp_millis();
        conn.execute(
            "UPDATE broker_credentials SET is_verified = 1, updated_at = ?1 WHERE broker_id = ?2",
            params![now, broker_id],
        )
        .map_err(|e| e.to_string())?;
    }

    Ok(summary)
}

#[tauri::command]
pub async fn get_broker_account_state(
    app: AppHandle,
    db: State<'_, DbState>,
    mt5_state: State<'_, Mt5BridgeState>,
    broker_id: String,
) -> Result<(BrokerAccountSummary, Vec<BrokerPositionItem>, Vec<BrokerOpenOrderItem>), String> {
    mt5_state.set_app_handle(app);
    let cfg = {
        let conn = db.conn.lock().map_err(|e| e.to_string())?;
        load_stored_broker(&conn, &broker_id)?
    };
    if !cfg.is_verified {
        return Err("Broker belum terverifikasi. Jalankan 'Tes Koneksi & Verifikasi' di Pengaturan terlebih dahulu.".to_string());
    }

    if broker_id == "mt5" && is_local_mt5_loopback(&cfg.endpoint_url) {
        let port = parse_local_mt5_loopback(&cfg.endpoint_url)
            .map(|(_, p)| p)
            .unwrap_or(DEFAULT_MT5_BRIDGE_PORT);
        ensure_mt5_loopback_listener(mt5_state.inner(), &cfg.api_secret_plain, &cfg.endpoint_url);
        let guard = mt5_state.cache.lock().map_err(|e| e.to_string())?;
        let now_ms = chrono::Utc::now().timestamp_millis();
        return resolve_mt5_account_snapshot(&guard, now_ms, port);
    }

    let summary = fetch_account_summary_internal(&broker_id, &cfg).await?;
    let mut positions = Vec::new();
    let mut open_orders = Vec::new();

    let client = http_client_10s()?;

    if broker_id == "binance" && cfg.market_mode != "spot" {
        let ts = chrono::Utc::now().timestamp_millis();
        let q = format!("timestamp={}&recvWindow=5000", ts);
        let sig = hmac_sha256_hex(&cfg.api_secret_plain, &q);
        if let Ok(resp) = client
            .get(format!("https://fapi.binance.com/fapi/v2/positionRisk?{}&signature={}", q, sig))
            .header("X-MBX-APIKEY", &cfg.api_key)
            .send()
            .await
        {
            if let Ok(serde_json::Value::Array(arr)) = resp.json::<serde_json::Value>().await {
                for item in arr {
                    let amt: f64 = item
                        .get("positionAmt")
                        .and_then(|v| v.as_str())
                        .and_then(|s| s.parse().ok())
                        .unwrap_or(0.0);
                    if amt.abs() > 0.0 {
                        let sym = item
                            .get("symbol")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .to_string();
                        let entry: f64 = item
                            .get("entryPrice")
                            .and_then(|v| v.as_str())
                            .and_then(|s| s.parse().ok())
                            .unwrap_or(0.0);
                        let pnl: f64 = item
                            .get("unRealizedProfit")
                            .and_then(|v| v.as_str())
                            .and_then(|s| s.parse().ok())
                            .unwrap_or(0.0);
                        let lev: Option<u32> = item
                            .get("leverage")
                            .and_then(|v| v.as_str())
                            .and_then(|s| s.parse().ok());
                        positions.push(BrokerPositionItem {
                            id: format!("{}:{}", sym, if amt > 0.0 { "LONG" } else { "SHORT" }),
                            symbol: sym,
                            side: if amt > 0.0 { "LONG".to_string() } else { "SHORT".to_string() },
                            size: amt.abs(),
                            entry_price: entry,
                            unrealized_pnl: pnl,
                            leverage: lev,
                            current_price: None,
                            stop_loss: None,
                            take_profit: None,
                        });
                    }
                }
            }
        }

        let ts2 = chrono::Utc::now().timestamp_millis();
        let q2 = format!("timestamp={}&recvWindow=5000", ts2);
        let sig2 = hmac_sha256_hex(&cfg.api_secret_plain, &q2);
        if let Ok(resp) = client
            .get(format!("https://fapi.binance.com/fapi/v1/openOrders?{}&signature={}", q2, sig2))
            .header("X-MBX-APIKEY", &cfg.api_key)
            .send()
            .await
        {
            if let Ok(serde_json::Value::Array(arr)) = resp.json::<serde_json::Value>().await {
                for o in arr {
                    let otype = o.get("type").and_then(|v| v.as_str()).unwrap_or("LIMIT").to_string();
                    let side = o.get("side").and_then(|v| v.as_str()).unwrap_or("BUY").to_string();
                    let sym = o.get("symbol").and_then(|v| v.as_str()).unwrap_or("").to_string();
                    let price_val = o
                        .get("price")
                        .and_then(|v| v.as_str())
                        .and_then(|s| s.parse::<f64>().ok())
                        .filter(|p| *p > 0.0)
                        .or_else(|| {
                            o.get("stopPrice")
                                .and_then(|v| v.as_str())
                                .and_then(|s| s.parse::<f64>().ok())
                                .filter(|p| *p > 0.0)
                        })
                        .unwrap_or(0.0);
                    let close_pos = o.get("closePosition").and_then(|v| v.as_bool()).unwrap_or(false);
                    let reduce_only = o.get("reduceOnly").and_then(|v| v.as_bool()).unwrap_or(false);
                    if close_pos && (otype == "STOP_MARKET" || otype == "TAKE_PROFIT_MARKET") && price_val > 0.0 {
                        let target_pos_side = if side == "SELL" { "LONG" } else { "SHORT" };
                        for p in &mut positions {
                            if p.symbol == sym && p.side == target_pos_side {
                                if otype == "STOP_MARKET" {
                                    p.stop_loss = Some(price_val);
                                } else {
                                    p.take_profit = Some(price_val);
                                }
                            }
                        }
                        continue;
                    }
                    // Order reduceOnly non-closePosition (STOP_MARKET / TAKE_PROFIT_MARKET) dikelola sebagai Partial TP/SL
                    if reduce_only && !close_pos && (otype == "STOP_MARKET" || otype == "TAKE_PROFIT_MARKET") {
                        continue;
                    }
                    open_orders.push(BrokerOpenOrderItem {
                        order_id: o
                            .get("orderId")
                            .map(|v| v.to_string().trim_matches('"').to_string())
                            .unwrap_or_default(),
                        symbol: sym,
                        side,
                        order_type: otype,
                        price: price_val,
                        quantity: o
                            .get("origQty")
                            .and_then(|v| v.as_str())
                            .and_then(|s| s.parse().ok())
                            .unwrap_or(0.0),
                        stop_loss: None,
                        take_profit: None,
                    });
                }
            }
        }
    } else if broker_id == "bitunix" {
        let base = if cfg.endpoint_url.trim().is_empty() {
            "https://fapi.bitunix.com"
        } else {
            cfg.endpoint_url.trim().trim_end_matches('/')
        };
        if let Ok(json) = bitunix_get_json(&client, base, "/api/v1/futures/position/get_pending_positions", "", &cfg.api_key, &cfg.api_secret_plain).await {
            if let Some(arr) = json.get("data").and_then(|v| v.as_array()) {
                for item in arr {
                    let qty = pick_json_f64(item, &["qty", "positionQty"]).unwrap_or(0.0);
                    if qty.abs() <= 0.0 {
                        continue;
                    }
                    let sym = pick_json_string(item, &["symbol"]);
                    let side = normalize_position_side(&pick_json_string(item, &["side"]));
                    let pid = pick_json_string(item, &["positionId", "id"]);
                    positions.push(BrokerPositionItem {
                        id: if pid.is_empty() { format!("{}:{}", sym, side) } else { pid },
                        symbol: sym,
                        side,
                        size: qty.abs(),
                        entry_price: pick_json_f64(item, &["avgOpenPrice", "entryPrice"]).unwrap_or(0.0),
                        unrealized_pnl: pick_json_f64(item, &["unrealizedPNL", "unrealizedPnl"]).unwrap_or(0.0),
                        leverage: parse_leverage_opt(item),
                        current_price: pick_json_f64(item, &["markPrice", "lastPrice"]),
                        stop_loss: pick_json_f64(item, &["slPrice"]).filter(|v| *v > 0.0),
                        take_profit: pick_json_f64(item, &["tpPrice"]).filter(|v| *v > 0.0),
                    });
                }
            }
        }
        if let Ok(json) = bitunix_get_json(&client, base, "/api/v1/futures/trade/get_pending_orders", "", &cfg.api_key, &cfg.api_secret_plain).await {
            let list = json
                .get("data")
                .and_then(|d| d.get("orderList").or_else(|| Some(d)))
                .and_then(|v| v.as_array());
            if let Some(arr) = list {
                for o in arr {
                    open_orders.push(BrokerOpenOrderItem {
                        order_id: pick_json_string(o, &["orderId", "id"]),
                        symbol: pick_json_string(o, &["symbol"]),
                        side: normalize_order_side(&pick_json_string(o, &["side"])),
                        order_type: {
                            let ot = pick_json_string(o, &["orderType", "type"]);
                            if ot.is_empty() { "LIMIT".to_string() } else { ot.to_ascii_uppercase() }
                        },
                        price: pick_json_f64(o, &["price"]).unwrap_or(0.0),
                        quantity: pick_json_f64(o, &["qty", "origQty"]).unwrap_or(0.0),
                        stop_loss: pick_json_f64(o, &["slPrice"]).filter(|v| *v > 0.0),
                        take_profit: pick_json_f64(o, &["tpPrice"]).filter(|v| *v > 0.0),
                    });
                }
            }
        }
    } else if broker_id == "mt5" {
        let base = if cfg.endpoint_url.trim().is_empty() {
            "http://127.0.0.1:15555"
        } else {
            cfg.endpoint_url.trim().trim_end_matches('/')
        };
        if let Ok(resp) = client
            .get(format!("{}/positions", base))
            .header("X-Trawangan-Token", &cfg.api_secret_plain)
            .send()
            .await
        {
            if let Ok(json) = resp.json::<serde_json::Value>().await {
                if let Some(arr) = json.get("positions").and_then(|v| v.as_array()) {
                    positions = parse_mt5_positions(arr);
                }
                if let Some(arr) = json.get("orders").and_then(|v| v.as_array()) {
                    open_orders = parse_mt5_orders(arr);
                }
            }
        }
    }

    Ok((summary, positions, open_orders))
}

#[tauri::command]
pub async fn place_manual_broker_order(
    db: State<'_, DbState>,
    mt5_state: State<'_, Mt5BridgeState>,
    req: ManualOrderRequest,
) -> Result<ManualOrderResponse, String> {
    if req.quantity <= 0.0 {
        return Err("Quantity / Lot wajib lebih besar dari 0.".to_string());
    }
    let cfg = {
        let conn = db.conn.lock().map_err(|e| e.to_string())?;
        load_stored_broker(&conn, &req.broker_id)?
    };
    if !cfg.is_verified {
        return Err("Broker belum terverifikasi. Lakukan verifikasi di Pengaturan terlebih dahulu.".to_string());
    }

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(12))
        .build()
        .map_err(|e| e.to_string())?;

    let side = req.side.trim().to_uppercase();
    let order_type = req.order_type.trim().to_uppercase();

    match req.broker_id.as_str() {
        "binance" => {
            let sym = clean_exchange_symbol(&req.symbol);
            let is_spot = cfg.market_mode == "spot";
            let base = if is_spot {
                "https://api.binance.com"
            } else {
                "https://fapi.binance.com"
            };

            if !is_spot {
                if let Some(lev) = req.leverage {
                    if lev >= 1 && lev <= 125 {
                        let ts_lev = chrono::Utc::now().timestamp_millis();
                        let q_lev = format!("symbol={}&leverage={}&timestamp={}", sym, lev, ts_lev);
                        let sig_lev = hmac_sha256_hex(&cfg.api_secret_plain, &q_lev);
                        let _ = client
                            .post(format!("https://fapi.binance.com/fapi/v1/leverage?{}&signature={}", q_lev, sig_lev))
                            .header("X-MBX-APIKEY", &cfg.api_key)
                            .send()
                            .await;
                    }
                }
            }

            let ts = chrono::Utc::now().timestamp_millis();
            let mut params_vec = vec![
                format!("symbol={}", sym),
                format!("side={}", side),
                format!("type={}", order_type),
                format!("quantity={}", req.quantity),
            ];
            if order_type == "LIMIT" {
                let p = req.price.ok_or_else(|| "Harga Limit wajib diisi.".to_string())?;
                params_vec.push("timeInForce=GTC".to_string());
                params_vec.push(format!("price={}", p));
            }
            params_vec.push(format!("timestamp={}", ts));
            params_vec.push("recvWindow=5000".to_string());

            let query = params_vec.join("&");
            let sig = hmac_sha256_hex(&cfg.api_secret_plain, &query);
            let path = if is_spot { "/api/v3/order" } else { "/fapi/v1/order" };
            let url = format!("{}{}?{}&signature={}", base, path, query, sig);

            let resp = client
                .post(&url)
                .header("X-MBX-APIKEY", &cfg.api_key)
                .send()
                .await
                .map_err(|e| format!("Gagal mengirim order ke Binance: {}", e))?;

            let status = resp.status();
            let json: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
            if !status.is_success() {
                let msg = json.get("msg").and_then(|v| v.as_str()).unwrap_or("Order ditolak Binance");
                return Err(format!("Binance Order Error: {}", msg));
            }
            let order_id = json
                .get("orderId")
                .map(|v| v.to_string().trim_matches('"').to_string())
                .unwrap_or_else(|| "OK".to_string());

            Ok(ManualOrderResponse {
                success: true,
                order_id: order_id.clone(),
                message: format!("Order {} {} {} berhasil dikirim ke Binance (ID: {}).", side, order_type, sym, order_id),
            })
        }
        "bitunix" => {
            let sym = clean_exchange_symbol(&req.symbol);
            let ts = chrono::Utc::now().timestamp_millis().to_string();
            let nonce = format!("trword{}", ts);
            let mut body_obj = serde_json::json!({
                "symbol": sym,
                "side": side,
                "tradeSide": "OPEN",
                "orderType": order_type,
                "qty": req.quantity.to_string(),
            });
            if order_type == "LIMIT" {
                let p = req.price.ok_or_else(|| "Harga Limit wajib diisi.".to_string())?;
                body_obj["price"] = serde_json::Value::String(p.to_string());
                body_obj["effect"] = serde_json::Value::String("GTC".to_string());
            }
            if let Some(tp) = req.take_profit.filter(|v| *v > 0.0) {
                body_obj["tpPrice"] = serde_json::Value::String(tp.to_string());
            }
            if let Some(sl) = req.stop_loss.filter(|v| *v > 0.0) {
                body_obj["slPrice"] = serde_json::Value::String(sl.to_string());
            }
            let body_str = serde_json::to_string(&body_obj).map_err(|e| e.to_string())?;
            let sign = bitunix_sign(&nonce, &ts, &cfg.api_key, "", &body_str, &cfg.api_secret_plain);
            let base = if cfg.endpoint_url.is_empty() {
                "https://fapi.bitunix.com"
            } else {
                cfg.endpoint_url.trim_end_matches('/')
            };
            let url = format!("{}/api/v1/futures/trade/place_order", base);
            let resp = client
                .post(&url)
                .header("api-key", &cfg.api_key)
                .header("nonce", &nonce)
                .header("timestamp", &ts)
                .header("sign", &sign)
                .header("Content-Type", "application/json")
                .body(body_str)
                .send()
                .await
                .map_err(|e| format!("Gagal mengirim order ke Bitunix: {}", e))?;

            let status = resp.status();
            let json: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
            let code = json.get("code").and_then(|c| c.as_i64()).unwrap_or(-1);
            if !status.is_success() || code != 0 {
                let msg = json.get("msg").and_then(|v| v.as_str()).unwrap_or("Order ditolak Bitunix");
                return Err(format!("Bitunix Order Error: {}", msg));
            }
            let order_id = json
                .get("data")
                .and_then(|d| d.get("orderId"))
                .and_then(|v| v.as_str())
                .unwrap_or("OK")
                .to_string();

            Ok(ManualOrderResponse {
                success: true,
                order_id: order_id.clone(),
                message: format!("Order {} {} {} berhasil dikirim ke Bitunix (ID: {}).", side, order_type, sym, order_id),
            })
        }
        "mt5" => {
            if (order_type == "LIMIT" || order_type == "STOP")
                && req.price.filter(|p| *p > 0.0).is_none()
            {
                return Err(format!("Harga {} wajib lebih besar dari 0.", order_type));
            }
            if is_local_mt5_loopback(&cfg.endpoint_url) {
                ensure_mt5_loopback_listener(
                    mt5_state.inner(),
                    &cfg.api_secret_plain,
                    &cfg.endpoint_url,
                );
                let cmd = serde_json::json!({
                    "action": "ORDER",
                    "symbol": req.symbol.trim(),
                    "side": side,
                    "orderType": order_type,
                    "volume": req.quantity,
                    "price": req.price.unwrap_or(0.0),
                    "sl": req.stop_loss.unwrap_or(0.0),
                    "tp": req.take_profit.unwrap_or(0.0),
                });
                let ack = dispatch_mt5_command_with_ack(&mt5_state.cache, cmd, 8_000).await?;
                let ticket = ack.ticket.unwrap_or_else(|| ack.cmd_id.clone());
                return Ok(ManualOrderResponse {
                    success: true,
                    order_id: ticket.clone(),
                    message: format!(
                        "Order {} {} {} Lot {} berhasil dieksekusi MT5 (Ticket #{}).",
                        side,
                        order_type,
                        req.quantity,
                        req.symbol.trim(),
                        ticket
                    ),
                });
            }
            let base = cfg.endpoint_url.trim().trim_end_matches('/');
            let payload = serde_json::json!({
                "symbol": req.symbol.trim(),
                "side": side,
                "orderType": order_type,
                "volume": req.quantity,
                "price": req.price.unwrap_or(0.0),
                "sl": req.stop_loss.unwrap_or(0.0),
                "tp": req.take_profit.unwrap_or(0.0),
            });
            let resp = client
                .post(format!("{}/order", base))
                .header("X-Trawangan-Token", &cfg.api_secret_plain)
                .json(&payload)
                .send()
                .await
                .map_err(|e| format!("Gagal menghubungi MT5 Bridge lokal: {}", e))?;

            let status = resp.status();
            let json: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
            if !status.is_success() {
                let msg = json.get("error").and_then(|v| v.as_str()).unwrap_or("Order ditolak oleh MT5");
                return Err(format!("MT5 Order Error: {}", msg));
            }
            let ticket = json
                .get("ticket")
                .map(|v| v.to_string().trim_matches('"').to_string())
                .unwrap_or_else(|| "MT5-OK".to_string());

            Ok(ManualOrderResponse {
                success: true,
                order_id: ticket.clone(),
                message: format!("Order {} {} Lot {} berhasil dieksekusi di MT5 (Ticket #{}).", side, req.quantity, req.symbol.trim(), ticket),
            })
        }
        _ => Err("Broker tidak didukung.".to_string()),
    }
}

#[tauri::command]
pub async fn cancel_manual_broker_order(
    db: State<'_, DbState>,
    mt5_state: State<'_, Mt5BridgeState>,
    broker_id: String,
    symbol: String,
    order_id: String,
) -> Result<String, String> {
    let cfg = {
        let conn = db.conn.lock().map_err(|e| e.to_string())?;
        load_stored_broker(&conn, &broker_id)?
    };
    let client = http_client_10s()?;

    match broker_id.as_str() {
        "binance" => {
            let sym = clean_exchange_symbol(&symbol);
            let ts = chrono::Utc::now().timestamp_millis();
            let q = format!("symbol={}&orderId={}&timestamp={}&recvWindow=5000", sym, order_id, ts);
            let sig = hmac_sha256_hex(&cfg.api_secret_plain, &q);
            let is_spot = cfg.market_mode == "spot";
            let url = if is_spot {
                format!("https://api.binance.com/api/v3/order?{}&signature={}", q, sig)
            } else {
                format!("https://fapi.binance.com/fapi/v1/order?{}&signature={}", q, sig)
            };
            let resp = client
                .delete(&url)
                .header("X-MBX-APIKEY", &cfg.api_key)
                .send()
                .await
                .map_err(|e| e.to_string())?;
            if !resp.status().is_success() {
                let txt = resp.text().await.unwrap_or_default();
                return Err(format!("Gagal membatalkan order Binance: {}", txt));
            }
            Ok(format!("Order #{} dibatalkan.", order_id))
        }
        "bitunix" => {
            let sym = clean_exchange_symbol(&symbol);
            let base = bitunix_base_url(&cfg.endpoint_url);
            let body = serde_json::json!({
                "symbol": sym,
                "orderList": [{ "orderId": order_id.trim() }]
            });
            let json = bitunix_post_json(&client, base, "/api/v1/futures/trade/cancel_orders", &body, &cfg.api_key, &cfg.api_secret_plain).await?;
            let code = json.get("code").and_then(|c| c.as_i64()).unwrap_or(-1);
            if code != 0 {
                let msg = json.get("msg").and_then(|v| v.as_str()).unwrap_or("Gagal batalkan order Bitunix");
                return Err(format!("Bitunix Cancel Error: {}", msg));
            }
            Ok(format!("Order Bitunix #{} dibatalkan.", order_id))
        }
        "mt5" => {
            if is_local_mt5_loopback(&cfg.endpoint_url) {
                ensure_mt5_loopback_listener(
                    mt5_state.inner(),
                    &cfg.api_secret_plain,
                    &cfg.endpoint_url,
                );
                let cmd = serde_json::json!({
                    "action": "CANCEL",
                    "ticket": order_id,
                    "symbol": symbol.trim(),
                });
                let ack = dispatch_mt5_command_with_ack(&mt5_state.cache, cmd, 8_000).await?;
                return Ok(format!(
                    "Tiket MT5 #{} dibatalkan ({}).",
                    ack.ticket.unwrap_or(order_id),
                    if ack.message.is_empty() { "OK" } else { &ack.message }
                ));
            }
            let base = cfg.endpoint_url.trim().trim_end_matches('/');
            let resp = client
                .post(format!("{}/cancel", base))
                .header("X-Trawangan-Token", &cfg.api_secret_plain)
                .json(&serde_json::json!({ "ticket": order_id }))
                .send()
                .await
                .map_err(|e| e.to_string())?;
            if !resp.status().is_success() {
                let txt = resp.text().await.unwrap_or_default();
                return Err(format!("Gagal menutup/membatalkan tiket MT5: {}", txt));
            }
            Ok(format!("Tiket MT5 #{} ditutup/dibatalkan.", order_id))
        }
        _ => Err("Pembatalan order untuk broker ini silakan lakukan via pasangan order berlawanan atau terminal.".to_string()),
    }
}

#[tauri::command]
pub async fn close_manual_broker_position(
    db: State<'_, DbState>,
    mt5_state: State<'_, Mt5BridgeState>,
    broker_id: String,
    symbol: String,
    position_id: String,
    side: String,
    volume: Option<f64>,
) -> Result<ManualOrderResponse, String> {
    let cfg = {
        let conn = db.conn.lock().map_err(|e| e.to_string())?;
        load_stored_broker(&conn, &broker_id)?
    };
    if !cfg.is_verified {
        return Err("Broker belum terverifikasi.".to_string());
    }
    let close_vol = volume.filter(|v| *v > 0.0).unwrap_or(0.0);

    match broker_id.as_str() {
        "mt5" => {
            if is_local_mt5_loopback(&cfg.endpoint_url) {
                ensure_mt5_loopback_listener(
                    mt5_state.inner(),
                    &cfg.api_secret_plain,
                    &cfg.endpoint_url,
                );
                let cmd = serde_json::json!({
                    "action": "CLOSE",
                    "ticket": position_id.trim(),
                    "symbol": symbol.trim(),
                    "volume": close_vol,
                });
                let ack = dispatch_mt5_command_with_ack(&mt5_state.cache, cmd, 8_000).await?;
                let ticket = ack.ticket.unwrap_or_else(|| position_id.clone());
                return Ok(ManualOrderResponse {
                    success: true,
                    order_id: ticket.clone(),
                    message: if close_vol > 0.0 {
                        format!(
                            "Posisi MT5 #{} ({}) ditutup parsial {} Lot.",
                            ticket,
                            symbol.trim(),
                            close_vol
                        )
                    } else {
                        format!("Posisi MT5 #{} ({}) ditutup penuh.", ticket, symbol.trim())
                    },
                });
            }
            let client = reqwest::Client::builder()
                .timeout(std::time::Duration::from_secs(10))
                .build()
                .map_err(|e| e.to_string())?;
            let base = cfg.endpoint_url.trim().trim_end_matches('/');
            let resp = client
                .post(format!("{}/close", base))
                .header("X-Trawangan-Token", &cfg.api_secret_plain)
                .json(&serde_json::json!({
                    "ticket": position_id.trim(),
                    "symbol": symbol.trim(),
                    "volume": close_vol,
                }))
                .send()
                .await
                .map_err(|e| e.to_string())?;
            if !resp.status().is_success() {
                let txt = resp.text().await.unwrap_or_default();
                return Err(format!("Gagal menutup posisi MT5: {}", txt));
            }
            Ok(ManualOrderResponse {
                success: true,
                order_id: position_id,
                message: format!("Posisi {} ditutup.", symbol.trim()),
            })
        }
        "binance" if cfg.market_mode != "spot" => {
            if close_vol <= 0.0 {
                return Err("Volume penutupan posisi wajib lebih besar dari 0.".to_string());
            }
            let sym = clean_exchange_symbol(&symbol);
            let close_side = if side.trim().eq_ignore_ascii_case("LONG")
                || side.trim().eq_ignore_ascii_case("BUY")
            {
                "SELL"
            } else {
                "BUY"
            };
            let ts = chrono::Utc::now().timestamp_millis();
            let q = format!(
                "symbol={}&side={}&type=MARKET&quantity={}&reduceOnly=true&timestamp={}&recvWindow=5000",
                sym, close_side, close_vol, ts
            );
            let sig = hmac_sha256_hex(&cfg.api_secret_plain, &q);
            let client = reqwest::Client::builder()
                .timeout(std::time::Duration::from_secs(10))
                .build()
                .map_err(|e| e.to_string())?;
            let resp = client
                .post(format!("https://fapi.binance.com/fapi/v1/order?{}&signature={}", q, sig))
                .header("X-MBX-APIKEY", &cfg.api_key)
                .send()
                .await
                .map_err(|e| e.to_string())?;
            let status = resp.status();
            let json: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
            if !status.is_success() {
                let msg = json.get("msg").and_then(|v| v.as_str()).unwrap_or("Close gagal");
                return Err(format!("Binance Close Error: {}", msg));
            }
            let oid = json
                .get("orderId")
                .map(|v| v.to_string().trim_matches('"').to_string())
                .unwrap_or(position_id);
            Ok(ManualOrderResponse {
                success: true,
                order_id: oid,
                message: format!("Posisi {} ditutup ({} {}).", sym, close_vol, close_side),
            })
        }
        "bitunix" => {
            if close_vol <= 0.0 {
                return Err("Volume penutupan posisi Bitunix wajib lebih besar dari 0.".to_string());
            }
            let sym = clean_exchange_symbol(&symbol);
            let close_side = if side.trim().eq_ignore_ascii_case("LONG")
                || side.trim().eq_ignore_ascii_case("BUY")
            {
                "SELL"
            } else {
                "BUY"
            };
            let base = bitunix_base_url(&cfg.endpoint_url);
            let client = reqwest::Client::builder()
                .timeout(std::time::Duration::from_secs(10))
                .build()
                .map_err(|e| e.to_string())?;
            let body = serde_json::json!({
                "symbol": sym,
                "side": close_side,
                "tradeSide": "CLOSE",
                "orderType": "MARKET",
                "qty": close_vol.to_string(),
                "positionId": position_id.trim(),
            });
            let json = bitunix_post_json(&client, base, "/api/v1/futures/trade/place_order", &body, &cfg.api_key, &cfg.api_secret_plain).await?;
            let code = json.get("code").and_then(|c| c.as_i64()).unwrap_or(-1);
            if code != 0 {
                let msg = json.get("msg").and_then(|v| v.as_str()).unwrap_or("Gagal menutup posisi Bitunix");
                return Err(format!("Bitunix Close Error: {}", msg));
            }
            let oid = json
                .get("data")
                .and_then(|d| d.get("orderId"))
                .and_then(|v| v.as_str())
                .unwrap_or(&position_id)
                .to_string();
            Ok(ManualOrderResponse {
                success: true,
                order_id: oid,
                message: format!("Posisi Bitunix {} ditutup ({} {}).", sym, close_vol, close_side),
            })
        }
        _ => Err("Penutupan posisi satu-klik untuk broker ini belum didukung; gunakan order berlawanan atau terminal broker.".to_string()),
    }
}

#[tauri::command]
pub async fn modify_manual_broker_position(
    db: State<'_, DbState>,
    mt5_state: State<'_, Mt5BridgeState>,
    broker_id: String,
    symbol: String,
    position_id: String,
    sl: Option<f64>,
    tp: Option<f64>,
) -> Result<ManualOrderResponse, String> {
    let cfg = {
        let conn = db.conn.lock().map_err(|e| e.to_string())?;
        load_stored_broker(&conn, &broker_id)?
    };
    if !cfg.is_verified {
        return Err("Broker belum terverifikasi.".to_string());
    }

    let next_sl = sl.filter(|v| *v > 0.0).unwrap_or(0.0);
    let next_tp = tp.filter(|v| *v > 0.0).unwrap_or(0.0);

    match broker_id.as_str() {
        "mt5" => {
            if is_local_mt5_loopback(&cfg.endpoint_url) {
                ensure_mt5_loopback_listener(mt5_state.inner(), &cfg.api_secret_plain, &cfg.endpoint_url);
                let cmd = serde_json::json!({
                    "action": "MODIFY",
                    "ticket": position_id.trim(),
                    "symbol": symbol.trim(),
                    "sl": next_sl,
                    "tp": next_tp,
                });
                let ack = dispatch_mt5_command_with_ack(&mt5_state.cache, cmd, 8_000).await?;
                let ticket = ack.ticket.unwrap_or_else(|| position_id.clone());
                return Ok(ManualOrderResponse {
                    success: true,
                    order_id: ticket.clone(),
                    message: format!(
                        "SL/TP posisi MT5 #{} ({}) diperbarui (SL: {}, TP: {}).",
                        ticket,
                        symbol.trim(),
                        next_sl,
                        next_tp
                    ),
                });
            }

            let client = reqwest::Client::builder()
                .timeout(std::time::Duration::from_secs(10))
                .build()
                .map_err(|e| e.to_string())?;
            let base = cfg.endpoint_url.trim().trim_end_matches('/');
            let resp = client
                .post(format!("{}/modify", base))
                .header("X-Trawangan-Token", &cfg.api_secret_plain)
                .json(&serde_json::json!({
                    "ticket": position_id.trim(),
                    "symbol": symbol.trim(),
                    "sl": next_sl,
                    "tp": next_tp,
                }))
                .send()
                .await
                .map_err(|e| e.to_string())?;
            if !resp.status().is_success() {
                let txt = resp.text().await.unwrap_or_default();
                return Err(format!("Gagal memodifikasi SL/TP MT5: {}", txt));
            }
            Ok(ManualOrderResponse {
                success: true,
                order_id: position_id,
                message: format!("SL/TP posisi {} diperbarui.", symbol.trim()),
            })
        }
        "binance" => {
            if cfg.market_mode == "spot" {
                return Err("Binance Spot tidak mendukung SL/TP terpasang pada posisi; gunakan pending order atau Futures.".to_string());
            }
            let sym = clean_exchange_symbol(&symbol);
            let close_side = if position_id.to_ascii_uppercase().ends_with(":SHORT") {
                "BUY"
            } else {
                "SELL"
            };
            let client = reqwest::Client::builder()
                .timeout(std::time::Duration::from_secs(10))
                .build()
                .map_err(|e| e.to_string())?;

            // Batalkan order STOP_MARKET / TAKE_PROFIT_MARKET closePosition lama untuk simbol & sisi tutup terkait.
            let ts = chrono::Utc::now().timestamp_millis();
            let q = format!("symbol={}&timestamp={}&recvWindow=5000", sym, ts);
            let sig = hmac_sha256_hex(&cfg.api_secret_plain, &q);
            if let Ok(resp) = client
                .get(format!("https://fapi.binance.com/fapi/v1/openOrders?{}&signature={}", q, sig))
                .header("X-MBX-APIKEY", &cfg.api_key)
                .send()
                .await
            {
                if let Ok(serde_json::Value::Array(arr)) = resp.json::<serde_json::Value>().await {
                    for o in arr {
                        let otype = o.get("type").and_then(|v| v.as_str()).unwrap_or("");
                        let oside = o.get("side").and_then(|v| v.as_str()).unwrap_or("");
                        let close_pos = o.get("closePosition").and_then(|v| v.as_bool()).unwrap_or(false);
                        if close_pos && oside == close_side && (otype == "STOP_MARKET" || otype == "TAKE_PROFIT_MARKET") {
                            let oid = o.get("orderId").map(|v| v.to_string().trim_matches('"').to_string()).unwrap_or_default();
                            if !oid.is_empty() {
                                let ts_del = chrono::Utc::now().timestamp_millis();
                                let q_del = format!("symbol={}&orderId={}&timestamp={}&recvWindow=5000", sym, oid, ts_del);
                                let sig_del = hmac_sha256_hex(&cfg.api_secret_plain, &q_del);
                                let _ = client
                                    .delete(format!("https://fapi.binance.com/fapi/v1/order?{}&signature={}", q_del, sig_del))
                                    .header("X-MBX-APIKEY", &cfg.api_key)
                                    .send()
                                    .await;
                            }
                        }
                    }
                }
            }

            if next_sl > 0.0 {
                place_binance_futures_close_tpsl(&client, &cfg, &sym, close_side, "STOP_MARKET", next_sl).await?;
            }
            if next_tp > 0.0 {
                place_binance_futures_close_tpsl(&client, &cfg, &sym, close_side, "TAKE_PROFIT_MARKET", next_tp).await?;
            }
            Ok(ManualOrderResponse {
                success: true,
                order_id: position_id,
                message: format!("SL/TP posisi Binance {} diperbarui (SL: {}, TP: {}).", sym, next_sl, next_tp),
            })
        }
        "bitunix" => {
            let sym = clean_exchange_symbol(&symbol);
            let base = bitunix_base_url(&cfg.endpoint_url);
            let client = reqwest::Client::builder()
                .timeout(std::time::Duration::from_secs(10))
                .build()
                .map_err(|e| e.to_string())?;
            let mut body = serde_json::json!({
                "symbol": sym,
                "positionId": position_id.trim(),
            });
            if next_tp > 0.0 {
                body["tpPrice"] = serde_json::Value::String(next_tp.to_string());
                body["tpStopType"] = serde_json::Value::String("LAST_PRICE".to_string());
            }
            if next_sl > 0.0 {
                body["slPrice"] = serde_json::Value::String(next_sl.to_string());
                body["slStopType"] = serde_json::Value::String("LAST_PRICE".to_string());
            }
            if next_tp <= 0.0 && next_sl <= 0.0 {
                // Batalkan order TPSL yang masih aktif untuk posisi ini di Bitunix
                let tpsl_path = format!("/api/v1/futures/tpsl/get_pending_orders?symbol={}", sym);
                let q_concat = format!("symbol{}", sym);
                if let Ok(list_json) = bitunix_get_json(&client, base, &tpsl_path, &q_concat, &cfg.api_key, &cfg.api_secret_plain).await {
                    let orders = list_json
                        .get("data")
                        .and_then(|d| d.get("orderList").or_else(|| Some(d)))
                        .and_then(|v| v.as_array());
                    if let Some(arr) = orders {
                        for item in arr {
                            let pid = pick_json_string(item, &["positionId"]);
                            let oid = pick_json_string(item, &["id", "orderId"]);
                            if !oid.is_empty() && (pid.is_empty() || pid == position_id.trim()) {
                                let cancel_body = serde_json::json!({
                                    "symbol": sym,
                                    "orderId": oid,
                                });
                                let _ = bitunix_post_json(&client, base, "/api/v1/futures/tpsl/cancel_order", &cancel_body, &cfg.api_key, &cfg.api_secret_plain).await;
                            }
                        }
                    }
                }
                return Ok(ManualOrderResponse {
                    success: true,
                    order_id: position_id,
                    message: format!("SL/TP posisi Bitunix {} dibatalkan.", sym),
                });
            }
            let mod_res = bitunix_post_json(&client, base, "/api/v1/futures/tpsl/position/modify_order", &body, &cfg.api_key, &cfg.api_secret_plain).await;
            let ok = match &mod_res {
                Ok(v) => v.get("code").and_then(|c| c.as_i64()) == Some(0),
                Err(_) => false,
            };
            if !ok {
                let place_json = bitunix_post_json(&client, base, "/api/v1/futures/tpsl/position/place_order", &body, &cfg.api_key, &cfg.api_secret_plain).await?;
                let code = place_json.get("code").and_then(|c| c.as_i64()).unwrap_or(-1);
                if code != 0 {
                    let msg = place_json.get("msg").and_then(|v| v.as_str()).unwrap_or("Gagal modify SL/TP Bitunix");
                    return Err(format!("Bitunix TPSL Error: {}", msg));
                }
            }
            Ok(ManualOrderResponse {
                success: true,
                order_id: position_id,
                message: format!("SL/TP posisi Bitunix {} diperbarui.", sym),
            })
        }
        _ => Err("Broker tidak didukung untuk modifikasi posisi.".to_string()),
    }
}

fn bitunix_base_url(endpoint_url: &str) -> &str {
    let trimmed = endpoint_url.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        "https://fapi.bitunix.com"
    } else {
        trimmed
    }
}

async fn bitunix_get_json(
    client: &reqwest::Client,
    base: &str,
    path: &str,
    query_concat: &str,
    api_key: &str,
    secret: &str,
) -> Result<serde_json::Value, String> {
    let ts = chrono::Utc::now().timestamp_millis().to_string();
    let nonce = format!("trwget{}", ts);
    let sign = bitunix_sign(&nonce, &ts, api_key, query_concat, "", secret);
    let url = format!("{}{}", base, path);
    let resp = client
        .get(&url)
        .header("api-key", api_key)
        .header("nonce", &nonce)
        .header("timestamp", &ts)
        .header("sign", &sign)
        .header("Content-Type", "application/json")
        .send()
        .await
        .map_err(|e| format!("Gagal menghubungi Bitunix: {}", e))?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

async fn bitunix_post_json(
    client: &reqwest::Client,
    base: &str,
    path: &str,
    body: &serde_json::Value,
    api_key: &str,
    secret: &str,
) -> Result<serde_json::Value, String> {
    let ts = chrono::Utc::now().timestamp_millis().to_string();
    let nonce = format!("trwpost{}", ts);
    let body_str = serde_json::to_string(body).map_err(|e| e.to_string())?;
    let sign = bitunix_sign(&nonce, &ts, api_key, "", &body_str, secret);
    let url = format!("{}{}", base, path);
    let resp = client
        .post(&url)
        .header("api-key", api_key)
        .header("nonce", &nonce)
        .header("timestamp", &ts)
        .header("sign", &sign)
        .header("Content-Type", "application/json")
        .body(body_str)
        .send()
        .await
        .map_err(|e| format!("Gagal mengirim request ke Bitunix: {}", e))?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

async fn place_binance_futures_close_tpsl(
    client: &reqwest::Client,
    cfg: &StoredBrokerRow,
    sym: &str,
    close_side: &str,
    order_type: &str,
    stop_price: f64,
) -> Result<(), String> {
    let ts = chrono::Utc::now().timestamp_millis();
    let q = format!(
        "symbol={}&side={}&type={}&stopPrice={}&closePosition=true&workingType=MARK_PRICE&timestamp={}&recvWindow=5000",
        sym, close_side, order_type, stop_price, ts
    );
    let sig = hmac_sha256_hex(&cfg.api_secret_plain, &q);
    let resp = client
        .post(format!("https://fapi.binance.com/fapi/v1/order?{}&signature={}", q, sig))
        .header("X-MBX-APIKEY", &cfg.api_key)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = resp.status();
    let json: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
    if !status.is_success() {
        let msg = json.get("msg").and_then(|v| v.as_str()).unwrap_or("Gagal memasang SL/TP Binance");
        return Err(format!("Binance TPSL Error: {}", msg));
    }
    Ok(())
}

#[tauri::command]
pub async fn modify_pending_broker_order(
    db: State<'_, DbState>,
    mt5_state: State<'_, Mt5BridgeState>,
    input: ModifyPendingOrderInput,
) -> Result<ManualOrderResponse, String> {
    if input.price <= 0.0 {
        return Err("Harga order baru wajib lebih besar dari 0.".to_string());
    }
    let cfg = {
        let conn = db.conn.lock().map_err(|e| e.to_string())?;
        load_stored_broker(&conn, &input.broker_id)?
    };
    if !cfg.is_verified {
        return Err("Broker belum terverifikasi.".to_string());
    }
    let next_sl = input.stop_loss.filter(|v| *v > 0.0).unwrap_or(0.0);
    let next_tp = input.take_profit.filter(|v| *v > 0.0).unwrap_or(0.0);

    match input.broker_id.as_str() {
        "mt5" => {
            if is_local_mt5_loopback(&cfg.endpoint_url) {
                ensure_mt5_loopback_listener(mt5_state.inner(), &cfg.api_secret_plain, &cfg.endpoint_url);
                let cmd = serde_json::json!({
                    "action": "MODIFY_ORDER",
                    "ticket": input.order_id.trim(),
                    "symbol": input.symbol.trim(),
                    "price": input.price,
                    "sl": next_sl,
                    "tp": next_tp,
                });
                let ack = dispatch_mt5_command_with_ack(&mt5_state.cache, cmd, 8_000).await?;
                let ticket = ack.ticket.unwrap_or_else(|| input.order_id.clone());
                return Ok(ManualOrderResponse {
                    success: true,
                    order_id: ticket.clone(),
                    message: format!("Pending order MT5 #{} diperbarui @ {}.", ticket, input.price),
                });
            }
            Err("Modify pending order membutuhkan Local MT5 Bridge.".to_string())
        }
        "binance" => {
            let client = reqwest::Client::builder()
                .timeout(std::time::Duration::from_secs(10))
                .build()
                .map_err(|e| e.to_string())?;
            let sym = clean_exchange_symbol(&input.symbol);
            let is_spot = cfg.market_mode == "spot";
            let base = if is_spot { "https://api.binance.com" } else { "https://fapi.binance.com" };
            let path = if is_spot { "/api/v3/order" } else { "/fapi/v1/order" };

            let ts_del = chrono::Utc::now().timestamp_millis();
            let q_del = format!("symbol={}&orderId={}&timestamp={}&recvWindow=5000", sym, input.order_id.trim(), ts_del);
            let sig_del = hmac_sha256_hex(&cfg.api_secret_plain, &q_del);
            let del_resp = client
                .delete(format!("{}{}?{}&signature={}", base, path, q_del, sig_del))
                .header("X-MBX-APIKEY", &cfg.api_key)
                .send()
                .await
                .map_err(|e| e.to_string())?;
            if !del_resp.status().is_success() {
                let txt = del_resp.text().await.unwrap_or_default();
                return Err(format!("Gagal membatalkan order lama Binance: {}", txt));
            }

            let ts_new = chrono::Utc::now().timestamp_millis();
            let otype_upper = input.order_type.trim().to_uppercase();
            let side_upper = input.side.trim().to_uppercase();
            let mut params_new = vec![
                format!("symbol={}", sym),
                format!("side={}", side_upper),
                format!("type={}", otype_upper),
                format!("quantity={}", input.quantity),
            ];
            if otype_upper == "STOP_MARKET" || otype_upper == "TAKE_PROFIT_MARKET" {
                params_new.push(format!("stopPrice={}", input.price));
            } else if otype_upper == "STOP" || otype_upper == "TAKE_PROFIT" {
                params_new.push("timeInForce=GTC".to_string());
                params_new.push(format!("stopPrice={}", input.price));
                params_new.push(format!("price={}", input.price));
            } else {
                params_new.push("timeInForce=GTC".to_string());
                params_new.push(format!("price={}", input.price));
            }
            params_new.push(format!("timestamp={}", ts_new));
            params_new.push("recvWindow=5000".to_string());
            let q_new = params_new.join("&");
            let sig_new = hmac_sha256_hex(&cfg.api_secret_plain, &q_new);
            let new_resp = client
                .post(format!("{}{}?{}&signature={}", base, path, q_new, sig_new))
                .header("X-MBX-APIKEY", &cfg.api_key)
                .send()
                .await
                .map_err(|e| e.to_string())?;
            let status = new_resp.status();
            let json: serde_json::Value = new_resp.json().await.map_err(|e| e.to_string())?;
            if !status.is_success() {
                let msg = json.get("msg").and_then(|v| v.as_str()).unwrap_or("Gagal pasang ulang order Binance");
                return Err(format!("Binance Replace Error: {}", msg));
            }
            let new_id = json
                .get("orderId")
                .map(|v| v.to_string().trim_matches('"').to_string())
                .unwrap_or_else(|| input.order_id.clone());

            // Teruskan SL/TP untuk Binance Futures agar tidak hilang saat cancel-replace
            if cfg.market_mode != "spot" && (next_sl > 0.0 || next_tp > 0.0) {
                let close_side = if side_upper == "BUY" { "SELL" } else { "BUY" };
                if next_sl > 0.0 {
                    let ts_sl = chrono::Utc::now().timestamp_millis();
                    let q_sl = format!(
                        "symbol={}&side={}&type=STOP_MARKET&stopPrice={}&closePosition=true&timestamp={}&recvWindow=5000",
                        sym, close_side, next_sl, ts_sl
                    );
                    let sig_sl = hmac_sha256_hex(&cfg.api_secret_plain, &q_sl);
                    let _ = client
                        .post(format!("{}{}?{}&signature={}", base, path, q_sl, sig_sl))
                        .header("X-MBX-APIKEY", &cfg.api_key)
                        .send()
                        .await;
                }
                if next_tp > 0.0 {
                    let ts_tp = chrono::Utc::now().timestamp_millis();
                    let q_tp = format!(
                        "symbol={}&side={}&type=TAKE_PROFIT_MARKET&stopPrice={}&closePosition=true&timestamp={}&recvWindow=5000",
                        sym, close_side, next_tp, ts_tp
                    );
                    let sig_tp = hmac_sha256_hex(&cfg.api_secret_plain, &q_tp);
                    let _ = client
                        .post(format!("{}{}?{}&signature={}", base, path, q_tp, sig_tp))
                        .header("X-MBX-APIKEY", &cfg.api_key)
                        .send()
                        .await;
                }
            }

            Ok(ManualOrderResponse {
                success: true,
                order_id: new_id.clone(),
                message: format!("Pending order Binance {} digeser ke {} (ID baru: {}).", sym, input.price, new_id),
            })
        }
        "bitunix" => {
            let client = reqwest::Client::builder()
                .timeout(std::time::Duration::from_secs(10))
                .build()
                .map_err(|e| e.to_string())?;
            let sym = clean_exchange_symbol(&input.symbol);
            let base = bitunix_base_url(&cfg.endpoint_url);
            let mut body = serde_json::json!({
                "orderId": input.order_id.trim(),
                "symbol": sym,
                "price": input.price.to_string(),
                "qty": input.quantity.to_string(),
            });
            if next_tp > 0.0 {
                body["tpPrice"] = serde_json::Value::String(next_tp.to_string());
            }
            if next_sl > 0.0 {
                body["slPrice"] = serde_json::Value::String(next_sl.to_string());
            }
            let json = bitunix_post_json(&client, base, "/api/v1/futures/trade/modify_order", &body, &cfg.api_key, &cfg.api_secret_plain).await?;
            let code = json.get("code").and_then(|c| c.as_i64()).unwrap_or(-1);
            if code == 0 {
                return Ok(ManualOrderResponse {
                    success: true,
                    order_id: input.order_id,
                    message: format!("Pending order Bitunix {} diperbarui @ {}.", sym, input.price),
                });
            }

            // Fallback cancel-replace jika modify_order Bitunix ditolak
            let cancel_body = serde_json::json!({
                "symbol": sym,
                "orderList": [{ "orderId": input.order_id.trim() }],
            });
            let cancel_json = bitunix_post_json(
                &client,
                base,
                "/api/v1/futures/trade/cancel_orders",
                &cancel_body,
                &cfg.api_key,
                &cfg.api_secret_plain,
            )
            .await?;
            let cancel_code = cancel_json.get("code").and_then(|c| c.as_i64()).unwrap_or(-1);
            if cancel_code != 0 {
                let msg = json.get("msg").and_then(|v| v.as_str()).unwrap_or("Gagal modify pending order Bitunix");
                return Err(format!("Bitunix Modify Order Error: {}", msg));
            }

            let mut place_body = serde_json::json!({
                "symbol": sym,
                "qty": input.quantity.to_string(),
                "price": input.price.to_string(),
                "side": input.side.trim().to_uppercase(),
                "tradeSide": "OPEN",
                "orderType": "LIMIT",
                "effect": "GTC",
            });
            if next_tp > 0.0 {
                place_body["tpPrice"] = serde_json::Value::String(next_tp.to_string());
            }
            if next_sl > 0.0 {
                place_body["slPrice"] = serde_json::Value::String(next_sl.to_string());
            }
            let place_json = bitunix_post_json(
                &client,
                base,
                "/api/v1/futures/trade/place_order",
                &place_body,
                &cfg.api_key,
                &cfg.api_secret_plain,
            )
            .await?;
            let place_code = place_json.get("code").and_then(|c| c.as_i64()).unwrap_or(-1);
            if place_code != 0 {
                let msg = place_json.get("msg").and_then(|v| v.as_str()).unwrap_or("Gagal replace pending order Bitunix");
                return Err(format!("Bitunix Replace Order Error: {}", msg));
            }
            let new_id = place_json
                .get("data")
                .and_then(|d| d.get("orderId"))
                .and_then(|v| v.as_str())
                .unwrap_or(&input.order_id)
                .to_string();
            Ok(ManualOrderResponse {
                success: true,
                order_id: new_id.clone(),
                message: format!("Pending order Bitunix {} digeser via cancel-replace @ {} (ID: {}).", sym, input.price, new_id),
            })
        }
        _ => Err("Broker tidak didukung.".to_string()),
    }
}

#[tauri::command]
pub async fn set_mt5_position_protection(
    db: State<'_, DbState>,
    mt5_state: State<'_, Mt5BridgeState>,
    input: SetMt5ProtectionInput,
) -> Result<ManualOrderResponse, String> {
    let cfg = {
        let conn = db.conn.lock().map_err(|e| e.to_string())?;
        load_stored_broker(&conn, "mt5")?
    };
    if !cfg.is_verified || !is_local_mt5_loopback(&cfg.endpoint_url) {
        return Err("Local MT5 Bridge belum aktif/terverifikasi.".to_string());
    }
    ensure_mt5_loopback_listener(mt5_state.inner(), &cfg.api_secret_plain, &cfg.endpoint_url);
    let cmd = serde_json::json!({
        "action": "SET_PROTECTION",
        "ticket": input.ticket.trim(),
        "symbol": input.symbol.trim(),
        "bepEnabled": input.bep_enabled,
        "bepTriggerR": input.bep_trigger_r,
        "bepTriggerPrice": input.bep_trigger_price,
        "bepOffsetPts": input.bep_offset_pts,
        "initialRiskPrice": input.initial_risk_price,
        "trailEnabled": input.trail_enabled,
        "trailDistPts": input.trail_dist_pts,
        "trailStepPts": input.trail_step_pts,
        "trailActPts": input.trail_act_pts,
        "trailDistR": input.trail_dist_r,
        "trailActR": input.trail_act_r,
        "partialEnabled": input.partial_enabled,
        "partialPrice": input.partial_price,
        "partialPct": input.partial_pct,
        "bepAfterPartial": input.bep_after_partial,
    });
    let ack = dispatch_mt5_command_with_ack(&mt5_state.cache, cmd, 8_000).await?;
    Ok(ManualOrderResponse {
        success: true,
        order_id: ack.ticket.unwrap_or(input.ticket),
        message: if ack.message.is_empty() {
            "Aturan proteksi EA MT5 diaktifkan.".to_string()
        } else {
            ack.message
        },
    })
}

#[tauri::command]
pub async fn clear_mt5_position_protection(
    db: State<'_, DbState>,
    mt5_state: State<'_, Mt5BridgeState>,
    ticket: String,
) -> Result<ManualOrderResponse, String> {
    let cfg = {
        let conn = db.conn.lock().map_err(|e| e.to_string())?;
        load_stored_broker(&conn, "mt5")?
    };
    if !cfg.is_verified || !is_local_mt5_loopback(&cfg.endpoint_url) {
        return Err("Local MT5 Bridge belum aktif/terverifikasi.".to_string());
    }
    ensure_mt5_loopback_listener(mt5_state.inner(), &cfg.api_secret_plain, &cfg.endpoint_url);
    let cmd = serde_json::json!({
        "action": "CLEAR_PROTECTION",
        "ticket": ticket.trim(),
    });
    let ack = dispatch_mt5_command_with_ack(&mt5_state.cache, cmd, 8_000).await?;
    Ok(ManualOrderResponse {
        success: true,
        order_id: ticket,
        message: if ack.message.is_empty() {
            "Aturan proteksi EA MT5 dihapus.".to_string()
        } else {
            ack.message
        },
    })
}

#[tauri::command]
pub fn get_mt5_protections(
    mt5_state: State<'_, Mt5BridgeState>,
) -> Result<Vec<BrokerProtectionRule>, String> {
    let guard = mt5_state.cache.lock().map_err(|e| e.to_string())?;
    Ok(guard.protections.clone())
}

fn format_clean_num(val: f64) -> String {
    let s = format!("{:.8}", val);
    let trimmed = s.trim_end_matches('0').trim_end_matches('.');
    if trimmed.is_empty() || trimmed == "-0" {
        "0".to_string()
    } else {
        trimmed.to_string()
    }
}

fn http_client_10s() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| e.to_string())
}

fn strip_bitunix_kind_suffix(raw_id: &str) -> &str {
    raw_id
        .trim()
        .strip_suffix(":TP")
        .or_else(|| raw_id.trim().strip_suffix(":SL"))
        .unwrap_or(raw_id.trim())
}

pub fn align_qty_to_step(raw_qty: f64, step_size: f64, min_qty: f64) -> f64 {
    if !raw_qty.is_finite() || raw_qty <= 0.0 {
        return min_qty.max(0.0);
    }
    let step = if step_size > 0.0 { step_size } else { 0.001 };
    let min_v = if min_qty > 0.0 { min_qty } else { step };
    let steps = ((raw_qty + 1e-12) / step).floor();
    let aligned = (steps * step).max(min_v);
    (aligned * 1e8).round() / 1e8
}

async fn align_binance_futures_qty(client: &reqwest::Client, sym: &str, raw_qty: f64) -> f64 {
    if let Ok(resp) = client
        .get(format!("https://fapi.binance.com/fapi/v1/exchangeInfo?symbol={}", sym))
        .send()
        .await
    {
        if let Ok(json) = resp.json::<serde_json::Value>().await {
            if let Some(symbols) = json.get("symbols").and_then(|v| v.as_array()) {
                if let Some(info) = symbols.iter().find(|s| s.get("symbol").and_then(|v| v.as_str()) == Some(sym)) {
                    if let Some(filters) = info.get("filters").and_then(|v| v.as_array()) {
                        for f in filters {
                            if f.get("filterType").and_then(|v| v.as_str()) == Some("LOT_SIZE") {
                                let step = f
                                    .get("stepSize")
                                    .and_then(|v| v.as_str())
                                    .and_then(|s| s.parse::<f64>().ok())
                                    .unwrap_or(0.0);
                                let min_q = f
                                    .get("minQty")
                                    .and_then(|v| v.as_str())
                                    .and_then(|s| s.parse::<f64>().ok())
                                    .unwrap_or(0.0);
                                if step > 0.0 {
                                    return align_qty_to_step(raw_qty, step, min_q);
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    raw_qty
}

#[tauri::command]
pub async fn get_broker_partial_tpsl(
    db: State<'_, DbState>,
    mt5_state: State<'_, Mt5BridgeState>,
    broker_id: String,
) -> Result<Vec<BrokerPartialTpSlItem>, String> {
    if broker_id == "mt5" {
        let guard = mt5_state.cache.lock().map_err(|e| e.to_string())?;
        return Ok(guard.partial_levels.clone());
    }

    let cfg = {
        let conn = db.conn.lock().map_err(|e| e.to_string())?;
        load_stored_broker(&conn, &broker_id)?
    };
    if !cfg.is_verified {
        return Ok(Vec::new());
    }

    let client = http_client_10s()?;

    if broker_id == "binance" {
        if cfg.market_mode == "spot" {
            return Ok(Vec::new());
        }
        let mut positions = Vec::new();
        let ts = chrono::Utc::now().timestamp_millis();
        let q = format!("timestamp={}&recvWindow=5000", ts);
        let sig = hmac_sha256_hex(&cfg.api_secret_plain, &q);
        if let Ok(resp) = client
            .get(format!("https://fapi.binance.com/fapi/v2/positionRisk?{}&signature={}", q, sig))
            .header("X-MBX-APIKEY", &cfg.api_key)
            .send()
            .await
        {
            if let Ok(serde_json::Value::Array(arr)) = resp.json::<serde_json::Value>().await {
                for item in arr {
                    let amt: f64 = item
                        .get("positionAmt")
                        .and_then(|v| v.as_str())
                        .and_then(|s| s.parse().ok())
                        .unwrap_or(0.0);
                    if amt.abs() > 0.0 {
                        let sym = item.get("symbol").and_then(|v| v.as_str()).unwrap_or("").to_string();
                        let side = if amt > 0.0 { "LONG" } else { "SHORT" }.to_string();
                        positions.push(BrokerPositionItem {
                            id: format!("{}:{}", sym, side),
                            symbol: sym,
                            side,
                            size: amt.abs(),
                            entry_price: 0.0,
                            unrealized_pnl: 0.0,
                            leverage: None,
                            current_price: None,
                            stop_loss: None,
                            take_profit: None,
                        });
                    }
                }
            }
        }
        let ts2 = chrono::Utc::now().timestamp_millis();
        let q2 = format!("timestamp={}&recvWindow=5000", ts2);
        let sig2 = hmac_sha256_hex(&cfg.api_secret_plain, &q2);
        if let Ok(resp) = client
            .get(format!("https://fapi.binance.com/fapi/v1/openOrders?{}&signature={}", q2, sig2))
            .header("X-MBX-APIKEY", &cfg.api_key)
            .send()
            .await
        {
            if let Ok(serde_json::Value::Array(arr)) = resp.json::<serde_json::Value>().await {
                return Ok(parse_binance_partial_tpsl_orders(&arr, &positions));
            }
        }
        return Ok(Vec::new());
    }

    if broker_id == "bitunix" {
        let base = bitunix_base_url(&cfg.endpoint_url);
        let mut positions = Vec::new();
        if let Ok(json) = bitunix_get_json(&client, base, "/api/v1/futures/position/get_pending_positions", "", &cfg.api_key, &cfg.api_secret_plain).await {
            if let Some(arr) = json.get("data").and_then(|v| v.as_array()) {
                for item in arr {
                    let qty = pick_json_f64(item, &["qty", "positionQty"]).unwrap_or(0.0);
                    if qty.abs() <= 0.0 {
                        continue;
                    }
                    let sym = pick_json_string(item, &["symbol"]);
                    let side = normalize_position_side(&pick_json_string(item, &["side"]));
                    let pid = pick_json_string(item, &["positionId", "id"]);
                    positions.push(BrokerPositionItem {
                        id: if pid.is_empty() { format!("{}:{}", sym, side) } else { pid },
                        symbol: sym,
                        side,
                        size: qty.abs(),
                        entry_price: 0.0,
                        unrealized_pnl: 0.0,
                        leverage: None,
                        current_price: None,
                        stop_loss: None,
                        take_profit: None,
                    });
                }
            }
        }
        if let Ok(json) = bitunix_get_json(&client, base, "/api/v1/futures/tpsl/get_pending_orders", "", &cfg.api_key, &cfg.api_secret_plain).await {
            let list = json
                .get("data")
                .and_then(|d| d.get("orderList").or_else(|| Some(d)))
                .and_then(|v| v.as_array());
            if let Some(arr) = list {
                return Ok(parse_bitunix_partial_tpsl_orders(arr, &positions));
            }
        }
        return Ok(Vec::new());
    }

    Ok(Vec::new())
}

#[tauri::command]
pub async fn upsert_broker_partial_tpsl(
    db: State<'_, DbState>,
    mt5_state: State<'_, Mt5BridgeState>,
    input: UpsertPartialTpSlInput,
) -> Result<ManualOrderResponse, String> {
    if input.trigger_price <= 0.0 || input.quantity <= 0.0 || input.percentage <= 0.0 {
        return Err("Harga, jumlah, dan persentase Partial TP/SL wajib lebih besar dari 0.".to_string());
    }
    let kind = if input.kind.trim().eq_ignore_ascii_case("SL") { "SL" } else { "TP" };
    let cfg = {
        let conn = db.conn.lock().map_err(|e| e.to_string())?;
        load_stored_broker(&conn, &input.broker_id)?
    };
    if !cfg.is_verified {
        return Err("Broker belum terverifikasi.".to_string());
    }

    match input.broker_id.as_str() {
        "mt5" => {
            if !is_local_mt5_loopback(&cfg.endpoint_url) {
                return Err("Partial TP/SL MT5 membutuhkan Local MT5 Bridge.".to_string());
            }
            ensure_mt5_loopback_listener(mt5_state.inner(), &cfg.api_secret_plain, &cfg.endpoint_url);
            let level_id = input
                .level_id
                .clone()
                .filter(|s| !s.trim().is_empty())
                .unwrap_or_else(|| next_mt5_cmd_id("pt"));
            let cmd = serde_json::json!({
                "action": "SET_PARTIAL_LEVEL",
                "ticket": input.position_id.trim(),
                "levelId": level_id,
                "symbol": input.symbol.trim(),
                "kind": kind,
                "price": input.trigger_price,
                "quantity": input.quantity,
                "percentage": input.percentage,
                "bepAfterHit": input.bep_after_hit,
            });
            let ack = dispatch_mt5_command_with_ack(&mt5_state.cache, cmd, 8_000).await?;
            Ok(ManualOrderResponse {
                success: true,
                order_id: level_id,
                message: if ack.message.is_empty() {
                    format!("Partial {} {}% MT5 disimpan @ {}.", kind, input.percentage, input.trigger_price)
                } else {
                    ack.message
                },
            })
        }
        "binance" => {
            if cfg.market_mode == "spot" {
                return Err("Binance Spot tidak mendukung Partial TP/SL pada posisi terbuka.".to_string());
            }
            let client = http_client_10s()?;
            let sym = clean_exchange_symbol(&input.symbol);
            let aligned_qty = align_binance_futures_qty(&client, &sym, input.quantity).await;
            if let Some(old_id) = input.level_id.as_deref().filter(|s| !s.trim().is_empty()) {
                let ts_del = chrono::Utc::now().timestamp_millis();
                let q_del = format!("symbol={}&orderId={}&timestamp={}&recvWindow=5000", sym, old_id.trim(), ts_del);
                let sig_del = hmac_sha256_hex(&cfg.api_secret_plain, &q_del);
                let _ = client
                    .delete(format!("https://fapi.binance.com/fapi/v1/order?{}&signature={}", q_del, sig_del))
                    .header("X-MBX-APIKEY", &cfg.api_key)
                    .send()
                    .await;
            }
            let close_side = if input.side.trim().eq_ignore_ascii_case("SHORT") { "BUY" } else { "SELL" };
            let otype = if kind == "SL" { "STOP_MARKET" } else { "TAKE_PROFIT_MARKET" };
            let ts = chrono::Utc::now().timestamp_millis();
            let q = format!(
                "symbol={}&side={}&type={}&stopPrice={}&quantity={}&reduceOnly=true&workingType=MARK_PRICE&timestamp={}&recvWindow=5000",
                sym,
                close_side,
                otype,
                format_clean_num(input.trigger_price),
                format_clean_num(aligned_qty),
                ts
            );
            let sig = hmac_sha256_hex(&cfg.api_secret_plain, &q);
            let resp = client
                .post(format!("https://fapi.binance.com/fapi/v1/order?{}&signature={}", q, sig))
                .header("X-MBX-APIKEY", &cfg.api_key)
                .send()
                .await
                .map_err(|e| e.to_string())?;
            let status = resp.status();
            let json: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
            if !status.is_success() {
                let msg = json.get("msg").and_then(|v| v.as_str()).unwrap_or("Gagal pasang Partial TP/SL Binance");
                return Err(format!("Binance Partial TPSL Error: {}", msg));
            }
            let new_id = json
                .get("orderId")
                .map(|v| v.to_string().trim_matches('"').to_string())
                .unwrap_or_default();
            Ok(ManualOrderResponse {
                success: true,
                order_id: new_id,
                message: format!("Partial {} Binance {} ({}%) dipasang @ {}.", kind, sym, input.percentage, input.trigger_price),
            })
        }
        "bitunix" => {
            let client = http_client_10s()?;
            let sym = clean_exchange_symbol(&input.symbol);
            let base = bitunix_base_url(&cfg.endpoint_url);
            let px_str = format_clean_num(input.trigger_price);
            let qty_str = format_clean_num(input.quantity);

            let build_body = |with_order_id: Option<&str>| {
                let mut b = serde_json::json!({
                    "symbol": sym,
                    "positionId": input.position_id.trim(),
                });
                if let Some(oid) = with_order_id {
                    b["orderId"] = serde_json::Value::String(strip_bitunix_kind_suffix(oid).to_string());
                }
                if kind == "TP" {
                    b["tpPrice"] = serde_json::Value::String(px_str.clone());
                    b["tpQty"] = serde_json::Value::String(qty_str.clone());
                    b["tpOrderType"] = serde_json::Value::String("MARKET".to_string());
                    b["tpStopType"] = serde_json::Value::String("MARK_PRICE".to_string());
                } else {
                    b["slPrice"] = serde_json::Value::String(px_str.clone());
                    b["slQty"] = serde_json::Value::String(qty_str.clone());
                    b["slOrderType"] = serde_json::Value::String("MARKET".to_string());
                    b["slStopType"] = serde_json::Value::String("MARK_PRICE".to_string());
                }
                b
            };

            if let Some(old_id) = input.level_id.as_deref().filter(|s| !s.trim().is_empty()) {
                let raw_oid = strip_bitunix_kind_suffix(old_id);
                let mod_body = build_body(Some(raw_oid));
                let mod_json = bitunix_post_json(&client, base, "/api/v1/futures/tpsl/modify_order", &mod_body, &cfg.api_key, &cfg.api_secret_plain).await?;
                if mod_json.get("code").and_then(|c| c.as_i64()) == Some(0) {
                    return Ok(ManualOrderResponse {
                        success: true,
                        order_id: old_id.to_string(),
                        message: format!("Partial {} Bitunix {} diperbarui @ {}.", kind, sym, input.trigger_price),
                    });
                }
                let cancel_body = serde_json::json!({ "symbol": sym, "orderId": raw_oid });
                let _ = bitunix_post_json(&client, base, "/api/v1/futures/tpsl/cancel_order", &cancel_body, &cfg.api_key, &cfg.api_secret_plain).await;
            }

            let place_body = build_body(None);
            let place_json = bitunix_post_json(&client, base, "/api/v1/futures/tpsl/place_order", &place_body, &cfg.api_key, &cfg.api_secret_plain).await?;
            let code = place_json.get("code").and_then(|c| c.as_i64()).unwrap_or(-1);
            if code != 0 {
                let msg = place_json.get("msg").and_then(|v| v.as_str()).unwrap_or("Gagal memasang Partial TP/SL Bitunix");
                return Err(format!("Bitunix Partial TPSL Error: {}", msg));
            }
            let new_id = place_json
                .get("data")
                .map(|d| pick_json_string(d, &["orderId", "id"]))
                .unwrap_or_default();
            Ok(ManualOrderResponse {
                success: true,
                order_id: new_id,
                message: format!("Partial {} Bitunix {} ({}%) dipasang @ {}.", kind, sym, input.percentage, input.trigger_price),
            })
        }
        _ => Err("Broker tidak didukung untuk Partial TP/SL.".to_string()),
    }
}

#[tauri::command]
pub async fn modify_broker_partial_tpsl_price(
    db: State<'_, DbState>,
    mt5_state: State<'_, Mt5BridgeState>,
    input: ModifyPartialTpSlPriceInput,
) -> Result<ManualOrderResponse, String> {
    if input.trigger_price <= 0.0 {
        return Err("Harga target baru wajib lebih besar dari 0.".to_string());
    }
    if input.broker_id == "mt5" {
        let cfg = {
            let conn = db.conn.lock().map_err(|e| e.to_string())?;
            load_stored_broker(&conn, "mt5")?
        };
        if !cfg.is_verified || !is_local_mt5_loopback(&cfg.endpoint_url) {
            return Err("Local MT5 Bridge belum aktif/terverifikasi.".to_string());
        }
        ensure_mt5_loopback_listener(mt5_state.inner(), &cfg.api_secret_plain, &cfg.endpoint_url);
        let cmd = serde_json::json!({
            "action": "MODIFY_PARTIAL_LEVEL",
            "ticket": input.position_id.trim(),
            "levelId": input.level_id.trim(),
            "price": input.trigger_price,
        });
        let ack = dispatch_mt5_command_with_ack(&mt5_state.cache, cmd, 8_000).await?;
        return Ok(ManualOrderResponse {
            success: true,
            order_id: input.level_id,
            message: if ack.message.is_empty() {
                format!("Harga Partial MT5 digeser ke {}.", input.trigger_price)
            } else {
                ack.message
            },
        });
    }

    upsert_broker_partial_tpsl(
        db,
        mt5_state,
        UpsertPartialTpSlInput {
            broker_id: input.broker_id,
            position_id: input.position_id,
            symbol: input.symbol,
            side: input.side,
            kind: input.kind,
            level_id: Some(input.level_id),
            trigger_price: input.trigger_price,
            quantity: input.quantity,
            percentage: input.percentage,
            bep_after_hit: input.bep_after_hit,
        },
    )
    .await
}

#[tauri::command]
pub async fn cancel_broker_partial_tpsl(
    db: State<'_, DbState>,
    mt5_state: State<'_, Mt5BridgeState>,
    input: CancelPartialTpSlInput,
) -> Result<ManualOrderResponse, String> {
    let cfg = {
        let conn = db.conn.lock().map_err(|e| e.to_string())?;
        load_stored_broker(&conn, &input.broker_id)?
    };
    if !cfg.is_verified {
        return Err("Broker belum terverifikasi.".to_string());
    }

    match input.broker_id.as_str() {
        "mt5" => {
            if !is_local_mt5_loopback(&cfg.endpoint_url) {
                return Err("Hapus Partial TP/SL MT5 membutuhkan Local MT5 Bridge.".to_string());
            }
            ensure_mt5_loopback_listener(mt5_state.inner(), &cfg.api_secret_plain, &cfg.endpoint_url);
            let cmd = serde_json::json!({
                "action": "DELETE_PARTIAL_LEVEL",
                "ticket": input.position_id.trim(),
                "levelId": input.level_id.trim(),
            });
            let ack = dispatch_mt5_command_with_ack(&mt5_state.cache, cmd, 8_000).await?;
            Ok(ManualOrderResponse {
                success: true,
                order_id: input.level_id,
                message: if ack.message.is_empty() {
                    "Level Partial MT5 dihapus.".to_string()
                } else {
                    ack.message
                },
            })
        }
        "binance" => {
            let client = http_client_10s()?;
            let sym = clean_exchange_symbol(&input.symbol);
            let ts = chrono::Utc::now().timestamp_millis();
            let q = format!("symbol={}&orderId={}&timestamp={}&recvWindow=5000", sym, input.level_id.trim(), ts);
            let sig = hmac_sha256_hex(&cfg.api_secret_plain, &q);
            let resp = client
                .delete(format!("https://fapi.binance.com/fapi/v1/order?{}&signature={}", q, sig))
                .header("X-MBX-APIKEY", &cfg.api_key)
                .send()
                .await
                .map_err(|e| e.to_string())?;
            if !resp.status().is_success() {
                let txt = resp.text().await.unwrap_or_default();
                return Err(format!("Gagal hapus Partial Binance: {}", txt));
            }
            Ok(ManualOrderResponse {
                success: true,
                order_id: input.level_id,
                message: format!("Level Partial Binance {} dihapus.", sym),
            })
        }
        "bitunix" => {
            let client = http_client_10s()?;
            let sym = clean_exchange_symbol(&input.symbol);
            let base = bitunix_base_url(&cfg.endpoint_url);
            let raw_oid = strip_bitunix_kind_suffix(&input.level_id);
            let cancel_body = serde_json::json!({
                "symbol": sym,
                "orderId": raw_oid,
            });
            let json = bitunix_post_json(&client, base, "/api/v1/futures/tpsl/cancel_order", &cancel_body, &cfg.api_key, &cfg.api_secret_plain).await?;
            let code = json.get("code").and_then(|c| c.as_i64()).unwrap_or(-1);
            if code != 0 {
                let msg = json.get("msg").and_then(|v| v.as_str()).unwrap_or("Gagal hapus Partial Bitunix");
                return Err(format!("Bitunix Cancel TPSL Error: {}", msg));
            }
            Ok(ManualOrderResponse {
                success: true,
                order_id: input.level_id,
                message: format!("Level Partial Bitunix {} dihapus.", sym),
            })
        }
        _ => Err("Broker tidak didukung.".to_string()),
    }
}

async fn fetch_mt5_history_from_cache(
    cache: &Arc<Mutex<Mt5Cache>>,
    days: u32,
    timeout_ms: u64,
) -> Result<Vec<BrokerTradeHistoryItem>, String> {
    let cmd_id = next_mt5_cmd_id("mt5hist");
    let cmd = serde_json::json!({
        "action": "HISTORY",
        "cmdId": cmd_id,
        "days": days.clamp(1, 90),
    });
    let (tx, rx) = oneshot::channel();
    {
        let mut guard = cache.lock().map_err(|e| e.to_string())?;
        guard.pending_history.insert(cmd_id.clone(), tx);
        guard.pending_commands.push_back(cmd);
    }

    match tokio::time::timeout(std::time::Duration::from_millis(timeout_ms), rx).await {
        Ok(Ok(res)) => res,
        Ok(Err(_)) => {
            if let Ok(mut guard) = cache.lock() {
                guard.pending_history.remove(&cmd_id);
            }
            Err("Kanal riwayat trade MT5 terputus.".to_string())
        }
        Err(_) => {
            if let Ok(mut guard) = cache.lock() {
                guard.pending_history.remove(&cmd_id);
            }
            Err("Timeout mengambil riwayat trade MT5.".to_string())
        }
    }
}

#[tauri::command]
pub async fn get_broker_trade_history(
    db: State<'_, DbState>,
    mt5_state: State<'_, Mt5BridgeState>,
    broker_id: String,
    days: Option<u32>,
) -> Result<Vec<BrokerTradeHistoryItem>, String> {
    let cfg = {
        let conn = db.conn.lock().map_err(|e| e.to_string())?;
        load_stored_broker(&conn, &broker_id)?
    };
    if !cfg.is_verified {
        return Err("Broker belum terverifikasi.".to_string());
    }
    let lookback_days = days.unwrap_or(7).clamp(1, 90);
    let now_ms = chrono::Utc::now().timestamp_millis();
    let start_ms = now_ms - (lookback_days as i64) * 86_400_000;

    match broker_id.as_str() {
        "mt5" => {
            if is_local_mt5_loopback(&cfg.endpoint_url) {
                ensure_mt5_loopback_listener(mt5_state.inner(), &cfg.api_secret_plain, &cfg.endpoint_url);
                return fetch_mt5_history_from_cache(&mt5_state.cache, lookback_days, 10_000).await;
            }
            Ok(Vec::new())
        }
        "binance" => {
            if cfg.market_mode == "spot" {
                return Ok(Vec::new());
            }
            let client = reqwest::Client::builder()
                .timeout(std::time::Duration::from_secs(10))
                .build()
                .map_err(|e| e.to_string())?;
            // Binance Futures /fapi/v1/userTrades membatasi jendela maksimal 7 hari per panggilan.
            // Pecah rentang > 7 hari (misalnya 30 hari) menjadi beberapa chunk 7 harian.
            let max_window_ms: i64 = 7 * 86_400_000 - 1_000;
            let mut cursor_end = now_ms;
            let mut seen_ids = std::collections::HashSet::new();
            let mut out = Vec::new();
            while cursor_end > start_ms {
                let chunk_start = (cursor_end - max_window_ms).max(start_ms);
                let req_ts = chrono::Utc::now().timestamp_millis();
                let q = format!(
                    "startTime={}&endTime={}&limit=100&timestamp={}&recvWindow=5000",
                    chunk_start, cursor_end, req_ts
                );
                let sig = hmac_sha256_hex(&cfg.api_secret_plain, &q);
                let resp = client
                    .get(format!("https://fapi.binance.com/fapi/v1/userTrades?{}&signature={}", q, sig))
                    .header("X-MBX-APIKEY", &cfg.api_key)
                    .send()
                    .await
                    .map_err(|e| e.to_string())?;
                if let Ok(serde_json::Value::Array(arr)) = resp.json::<serde_json::Value>().await {
                    for item in arr.into_iter().rev() {
                        let pnl = pick_json_f64(&item, &["realizedPnl"]).unwrap_or(0.0);
                        if pnl.abs() < 1e-10 {
                            continue;
                        }
                        let sym = pick_json_string(&item, &["symbol"]);
                        let tid = pick_json_string(&item, &["id", "orderId"]);
                        let t_ms = item.get("time").and_then(|v| v.as_i64()).unwrap_or(now_ms);
                        let item_id = if tid.is_empty() { format!("{}-{}", sym, t_ms) } else { tid };
                        if !seen_ids.insert(item_id.clone()) {
                            continue;
                        }
                        let raw_side = pick_json_string(&item, &["side"]).to_ascii_uppercase();
                        // Trade penutup SELL menutup posisi LONG; trade penutup BUY menutup posisi SHORT.
                        let pos_side = if raw_side == "BUY" { "SHORT" } else { "LONG" };
                        let qty = pick_json_f64(&item, &["qty"]).unwrap_or(0.0);
                        let exit_px = pick_json_f64(&item, &["price"]).unwrap_or(0.0);
                        out.push(BrokerTradeHistoryItem {
                            id: item_id,
                            symbol: sym,
                            side: pos_side.to_string(),
                            volume: qty,
                            entry_price: 0.0,
                            exit_price: exit_px,
                            realized_pnl: pnl,
                            closed_at_ms: t_ms,
                        });
                    }
                }
                if chunk_start <= start_ms {
                    break;
                }
                cursor_end = chunk_start - 1;
            }
            out.sort_by(|a, b| b.closed_at_ms.cmp(&a.closed_at_ms));
            Ok(out)
        }
        "bitunix" => {
            let client = reqwest::Client::builder()
                .timeout(std::time::Duration::from_secs(10))
                .build()
                .map_err(|e| e.to_string())?;
            let base = bitunix_base_url(&cfg.endpoint_url);
            let path = format!("/api/v1/futures/position/get_history_positions?startTime={}&endTime={}&limit=100", start_ms, now_ms);
            let q_concat = format!("endTime{}limit100startTime{}", now_ms, start_ms);
            let json = bitunix_get_json(&client, base, &path, &q_concat, &cfg.api_key, &cfg.api_secret_plain).await?;
            let mut out = Vec::new();
            let list = json
                .get("data")
                .and_then(|d| d.get("positionList").or_else(|| Some(d)))
                .and_then(|v| v.as_array());
            if let Some(arr) = list {
                for item in arr {
                    out.push(BrokerTradeHistoryItem {
                        id: pick_json_string(item, &["positionId", "id"]),
                        symbol: pick_json_string(item, &["symbol"]),
                        side: normalize_position_side(&pick_json_string(item, &["side"])),
                        volume: pick_json_f64(item, &["maxQty", "qty"]).unwrap_or(0.0),
                        entry_price: pick_json_f64(item, &["entryPrice", "avgOpenPrice"]).unwrap_or(0.0),
                        exit_price: pick_json_f64(item, &["closePrice", "avgClosePrice"]).unwrap_or(0.0),
                        realized_pnl: pick_json_f64(item, &["realizedPNL", "realizedPnl"]).unwrap_or(0.0),
                        closed_at_ms: item
                            .get("mtime")
                            .or_else(|| item.get("ctime"))
                            .and_then(|v| v.as_str().and_then(|s| s.parse::<i64>().ok()).or_else(|| v.as_i64()))
                            .unwrap_or(now_ms),
                    });
                }
            }
            Ok(out)
        }
        _ => Err("Broker tidak didukung.".to_string()),
    }
}

#[tauri::command]
pub async fn close_all_broker_positions(
    app: AppHandle,
    db: State<'_, DbState>,
    mt5_state: State<'_, Mt5BridgeState>,
    broker_id: String,
) -> Result<CloseAllResult, String> {
    let (_, positions, _) =
        get_broker_account_state(app, db.clone(), mt5_state.clone(), broker_id.clone()).await?;
    let total = positions.len();
    if total == 0 {
        return Ok(CloseAllResult {
            success: true,
            total: 0,
            closed: 0,
            failed: 0,
            reports: Vec::new(),
            message: "Tidak ada posisi terbuka untuk ditutup.".to_string(),
        });
    }

    let mut closed = 0usize;
    let mut failed = 0usize;
    let mut reports = Vec::with_capacity(total);
    for pos in positions {
        let vol = if broker_id == "mt5" { None } else { Some(pos.size) };
        match close_manual_broker_position(
            db.clone(),
            mt5_state.clone(),
            broker_id.clone(),
            pos.symbol.clone(),
            pos.id.clone(),
            pos.side.clone(),
            vol,
        )
        .await
        {
            Ok(resp) => {
                closed += 1;
                reports.push(CloseAllPositionReport {
                    position_id: pos.id,
                    symbol: pos.symbol,
                    ok: true,
                    message: resp.message,
                });
            }
            Err(e) => {
                failed += 1;
                reports.push(CloseAllPositionReport {
                    position_id: pos.id,
                    symbol: pos.symbol,
                    ok: false,
                    message: e,
                });
            }
        }
    }

    let message = if failed == 0 {
        format!("Seluruh {} posisi berhasil ditutup.", closed)
    } else if closed > 0 {
        format!("{} dari {} posisi ditutup ({} gagal).", closed, total, failed)
    } else {
        format!("Gagal menutup {} posisi.", failed)
    };

    Ok(CloseAllResult {
        success: failed == 0,
        total,
        closed,
        failed,
        reports,
        message,
    })
}

#[tauri::command]
pub fn get_mt5_symbols(
    app: AppHandle,
    db: State<'_, DbState>,
    mt5_state: State<'_, Mt5BridgeState>,
) -> Result<Vec<Mt5MarketWatchSymbol>, String> {
    mt5_state.set_app_handle(app);
    if let Ok(conn) = db.conn.lock() {
        if let Ok(cfg) = load_stored_broker(&conn, "mt5") {
            if is_local_mt5_loopback(&cfg.endpoint_url) {
                ensure_mt5_loopback_listener(
                    mt5_state.inner(),
                    &cfg.api_secret_plain,
                    &cfg.endpoint_url,
                );
            }
        }
    }
    let guard = mt5_state.cache.lock().map_err(|e| e.to_string())?;
    Ok(guard.symbols.clone())
}

#[tauri::command]
pub async fn fetch_mt5_candles(
    app: AppHandle,
    db: State<'_, DbState>,
    mt5_state: State<'_, Mt5BridgeState>,
    symbol: String,
    timeframe: String,
    limit: Option<usize>,
) -> Result<Vec<crate::db::Candle>, String> {
    mt5_state.set_app_handle(app);
    if let Ok(conn) = db.conn.lock() {
        if let Ok(cfg) = load_stored_broker(&conn, "mt5") {
            if is_local_mt5_loopback(&cfg.endpoint_url) {
                ensure_mt5_loopback_listener(
                    mt5_state.inner(),
                    &cfg.api_secret_plain,
                    &cfg.endpoint_url,
                );
            }
        }
    }
    let clean_sym = symbol.trim().strip_prefix("mt5:").or_else(|| symbol.trim().strip_prefix("MT5:")).unwrap_or(symbol.trim());
    fetch_mt5_candles_from_cache(
        &mt5_state.cache,
        clean_sym,
        &timeframe,
        limit.unwrap_or(500),
        10_000,
    )
    .await
}

#[tauri::command]
pub fn set_mt5_watch_symbols(
    app: AppHandle,
    mt5_state: State<'_, Mt5BridgeState>,
    symbols: Vec<String>,
) -> Result<(), String> {
    mt5_state.set_app_handle(app);
    let mut guard = mt5_state.cache.lock().map_err(|e| e.to_string())?;
    guard.watch_symbols = symbols
        .into_iter()
        .map(|s| {
            let trimmed = s.trim();
            trimmed
                .strip_prefix("mt5:")
                .or_else(|| trimmed.strip_prefix("MT5:"))
                .unwrap_or(trimmed)
                .to_string()
        })
        .filter(|s| !s.is_empty())
        .collect();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Helper tes: request sah EA MT5 (tanpa header Origin).
    fn call_mt5(
        cache: &Arc<Mutex<Mt5Cache>>,
        app: Option<&AppHandle>,
        method: &str,
        path: &str,
        token: &str,
        body: &str,
    ) -> (&'static str, String) {
        process_mt5_http_request(cache, app, method, path, token, "", body)
    }

    #[test]
    fn test_slice1_dynamic_loopback_port_parsing_and_guard() {
        assert_eq!(parse_local_mt5_loopback(""), Some(("127.0.0.1".to_string(), 15555)));
        assert_eq!(
            parse_local_mt5_loopback("http://127.0.0.1:16555"),
            Some(("127.0.0.1".to_string(), 16555))
        );
        assert_eq!(
            parse_local_mt5_loopback("http://localhost:17001/"),
            Some(("127.0.0.1".to_string(), 17001))
        );
        assert_eq!(
            parse_local_mt5_loopback("http://127.0.0.1"),
            Some(("127.0.0.1".to_string(), 15555))
        );
        assert_eq!(parse_local_mt5_loopback("http://192.168.1.50:15555"), None);
        assert_eq!(parse_local_mt5_loopback("https://example.com:15555"), None);

        assert!(is_local_mt5_loopback("http://127.0.0.1:16555"));
        assert!(is_local_mt5_loopback("http://localhost:17001"));
        assert!(!is_local_mt5_loopback("http://10.0.0.2:15555"));
    }

    #[tokio::test]
    async fn test_slice2_http_parser_reads_split_headers_and_full_content_length_body() {
        let large_payload = format!(
            "{{\"pad\":\"{}\",\"balance\":12500.5}}",
            "A".repeat(45_000)
        );
        let raw_req = format!(
            "POST /mt5-sync HTTP/1.1\r\nHost: 127.0.0.1:16555\r\nx-trawangan-token: secret-123\r\ncontent-length: {}\r\n\r\n{}",
            large_payload.len(),
            large_payload
        );

        let (mut client, mut server) = tokio::io::duplex(4096);
        let write_task = tokio::spawn(async move {
            let bytes = raw_req.as_bytes();
            // Kirim header terpecah dan body dalam banyak chunk kecil (< 32KB dan > 32KB total)
            for chunk in bytes.chunks(19) {
                client.write_all(chunk).await.unwrap();
                tokio::task::yield_now().await;
            }
            client.shutdown().await.unwrap();
        });

        let parsed = read_http_request(&mut server).await.expect("Harus berhasil membaca body > 32KB");
        write_task.await.unwrap();

        assert_eq!(parsed.method, "POST");
        assert_eq!(parsed.path, "/mt5-sync");
        assert_eq!(parsed.token, "secret-123");
        assert_eq!(parsed.body, large_payload);
    }

    #[tokio::test]
    async fn test_slice2_http_parser_rejects_oversized_content_length() {
        let raw_req = format!(
            "POST /mt5-rates HTTP/1.1\r\nContent-Length: {}\r\n\r\n{{}}",
            9 * 1024 * 1024
        );
        let (mut client, mut server) = tokio::io::duplex(1024);
        client.write_all(raw_req.as_bytes()).await.unwrap();
        let err = read_http_request(&mut server).await.unwrap_err();
        assert_eq!(err.status_code, 413);
    }

    #[test]
    fn test_slice3_json_alignment_canonical_and_legacy_aliases() {
        let positions_val = serde_json::json!([
            {
                "ticket": 987654321u64,
                "symbol": "XAUUSDm",
                "side": "BUY",
                "volume": 0.15,
                "priceOpen": 2650.25,
                "priceCurrent": 2654.80,
                "profit": 68.25,
                "sl": 2642.0,
                "tp": 2670.0,
                "leverage": "200x"
            },
            {
                "id": "legacy-2",
                "symbol": "EURUSD",
                "side": "SHORT",
                "size": 0.5,
                "entryPrice": 1.0850,
                "markPrice": 1.0830,
                "unrealizedPnl": 100.0,
                "leverage": 100
            }
        ]);
        let parsed_pos = parse_mt5_positions(positions_val.as_array().unwrap());
        assert_eq!(parsed_pos.len(), 2);
        assert_eq!(parsed_pos[0].id, "987654321");
        assert_eq!(parsed_pos[0].symbol, "XAUUSDm");
        assert_eq!(parsed_pos[0].side, "LONG");
        assert!((parsed_pos[0].size - 0.15).abs() < 1e-9);
        assert!((parsed_pos[0].entry_price - 2650.25).abs() < 1e-9);
        assert_eq!(parsed_pos[0].current_price, Some(2654.80));
        assert!((parsed_pos[0].unrealized_pnl - 68.25).abs() < 1e-9);
        assert_eq!(parsed_pos[0].stop_loss, Some(2642.0));
        assert_eq!(parsed_pos[0].take_profit, Some(2670.0));
        assert_eq!(parsed_pos[0].leverage, Some(200));

        assert_eq!(parsed_pos[1].id, "legacy-2");
        assert_eq!(parsed_pos[1].side, "SHORT");
        assert!((parsed_pos[1].size - 0.5).abs() < 1e-9);
        assert!((parsed_pos[1].entry_price - 1.0850).abs() < 1e-9);
        assert_eq!(parsed_pos[1].current_price, Some(1.0830));
        assert!((parsed_pos[1].unrealized_pnl - 100.0).abs() < 1e-9);
        assert_eq!(parsed_pos[1].leverage, Some(100));

        let orders_val = serde_json::json!([
            {
                "ticket": 112233u64,
                "symbol": "XAUUSDm",
                "side": "SELL",
                "type": "STOP",
                "price": 2640.0,
                "volume": 0.1,
                "sl": 2650.0,
                "tp": 2620.0
            },
            {
                "orderId": "ord-legacy",
                "symbol": "GBPUSD",
                "side": "LONG",
                "orderType": "LIMIT",
                "price": 1.2500,
                "quantity": 0.25
            }
        ]);
        let parsed_ord = parse_mt5_orders(orders_val.as_array().unwrap());
        assert_eq!(parsed_ord.len(), 2);
        assert_eq!(parsed_ord[0].order_id, "112233");
        assert_eq!(parsed_ord[0].side, "SELL");
        assert_eq!(parsed_ord[0].order_type, "STOP");
        assert!((parsed_ord[0].quantity - 0.1).abs() < 1e-9);
        assert_eq!(parsed_ord[0].stop_loss, Some(2650.0));
        assert_eq!(parsed_ord[0].take_profit, Some(2620.0));

        assert_eq!(parsed_ord[1].order_id, "ord-legacy");
        assert_eq!(parsed_ord[1].side, "BUY");
        assert_eq!(parsed_ord[1].order_type, "LIMIT");
        assert!((parsed_ord[1].quantity - 0.25).abs() < 1e-9);
    }

    #[test]
    fn test_slice3_heartbeat_staleness_guard() {
        let mut cache = Mt5Cache::default();
        cache.last_seen_ms = 100_000;
        cache.summary = Some(BrokerAccountSummary {
            broker_id: "mt5".to_string(),
            connected: true,
            currency: "USD".to_string(),
            balance: 5000.0,
            equity: 5120.0,
            available_margin: 4800.0,
            server_info: "Exness-MT5Real".to_string(),
            ea_version: Some("2.12".to_string()),
        });

        let (fresh, _, _) = resolve_mt5_account_snapshot(&cache, 108_000, 16555).unwrap();
        assert!(fresh.connected, "Heartbeat <= 10s harus tetap connected=true");

        let (stale, _, _) = resolve_mt5_account_snapshot(&cache, 110_001, 16555).unwrap();
        assert!(!stale.connected, "Heartbeat > 10s harus otomatis menjadi connected=false");

        let empty_cache = Mt5Cache::default();
        let err = resolve_mt5_account_snapshot(&empty_cache, 110_001, 16555).unwrap_err();
        assert!(err.contains("16555"), "Pesan error harus memakai port dinamis, bukan 15555: {}", err);
    }

    #[tokio::test]
    async fn test_slice4_ack_channel_success_error_and_timeout() {
        let cache = Arc::new(Mutex::new(Mt5Cache {
            expected_token: "tok-1".to_string(),
            ..Default::default()
        }));

        // 1. Sukses ACK melalui POST /mt5-ack
        let cache_clone = Arc::clone(&cache);
        let ack_future = dispatch_mt5_command_with_ack(
            &cache,
            serde_json::json!({ "action": "ORDER", "symbol": "XAUUSDm", "side": "BUY" }),
            2000,
        );
        let sim_ea = tokio::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(15)).await;
            let (status, sync_resp) = call_mt5(
                &cache_clone,
                None,
                "POST",
                "/mt5-sync",
                "tok-1",
                r#"{"currency":"USD","server":"Exness","balance":1000,"equity":1000,"freeMargin":900,"positions":[],"orders":[]}"#,
            );
            assert_eq!(status, "HTTP/1.1 200 OK");
            let sync_val: serde_json::Value = serde_json::from_str(&sync_resp).unwrap();
            let cmd_id = sync_val["cmdId"].as_str().unwrap().to_string();

            let ack_body = serde_json::json!({
                "cmdId": cmd_id,
                "ok": true,
                "ticket": "55443322",
                "retcode": 10009,
                "message": "Request executed"
            })
            .to_string();
            let (ack_status, _) = call_mt5(
                &cache_clone,
                None,
                "POST",
                "/mt5-ack",
                "tok-1",
                &ack_body,
            );
            assert_eq!(ack_status, "HTTP/1.1 200 OK");
        });

        let ack = ack_future.await.expect("ACK sukses harus diterima");
        sim_ea.await.unwrap();
        assert!(ack.ok);
        assert_eq!(ack.ticket.as_deref(), Some("55443322"));
        assert_eq!(ack.retcode, Some(10009));

        // 2. Pesan error asli MT5
        let cache_err = Arc::clone(&cache);
        let err_future = dispatch_mt5_command_with_ack(
            &cache,
            serde_json::json!({ "action": "ORDER", "symbol": "XAUUSDm", "side": "BUY" }),
            2000,
        );
        tokio::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(15)).await;
            let (_, sync_resp) = call_mt5(
                &cache_err,
                None,
                "POST",
                "/mt5-sync",
                "tok-1",
                r#"{"balance":1000,"equity":1000,"freeMargin":900}"#,
            );
            let cmd_id = serde_json::from_str::<serde_json::Value>(&sync_resp).unwrap()["cmdId"]
                .as_str()
                .unwrap()
                .to_string();
            let ack_body = serde_json::json!({
                "cmdId": cmd_id,
                "ok": false,
                "retcode": 10018,
                "message": "Market closed"
            })
            .to_string();
            call_mt5(&cache_err, None, "POST", "/mt5-ack", "tok-1", &ack_body);
        });

        let err_msg = err_future.await.unwrap_err();
        assert!(err_msg.contains("10018"), "Harus memuat retcode asli MT5: {}", err_msg);
        assert!(err_msg.contains("Market closed"), "Harus memuat pesan error asli MT5: {}", err_msg);

        // 3. Timeout membersihkan pending_acks
        let timeout_err = dispatch_mt5_command_with_ack(
            &cache,
            serde_json::json!({ "action": "CANCEL", "ticket": "123" }),
            40,
        )
        .await
        .unwrap_err();
        assert!(timeout_err.to_lowercase().contains("timeout"));
        assert!(cache.lock().unwrap().pending_acks.is_empty());
    }

    #[tokio::test]
    async fn test_slice4_mt5_symbols_rates_ticks_and_watch_symbols_endpoints() {
        let cache = Arc::new(Mutex::new(Mt5Cache {
            expected_token: "tok-2".to_string(),
            ..Default::default()
        }));

        // 1. MarketWatch symbol sync mempertahankan huruf kecil 'm' pada XAUUSDm
        let sym_payload = serde_json::json!({
            "symbols": [
                {
                    "symbol": "XAUUSDm",
                    "description": "Gold vs US Dollar (Micro)",
                    "digits": 2,
                    "point": 0.01,
                    "tickSize": 0.01,
                    "bid": 2651.25,
                    "ask": 2651.55
                }
            ]
        })
        .to_string();
        let (st_sym, _) =
            call_mt5(&cache, None, "POST", "/mt5-symbols", "tok-2", &sym_payload);
        assert_eq!(st_sym, "HTTP/1.1 200 OK");
        let syms = cache.lock().unwrap().symbols.clone();
        assert_eq!(syms.len(), 1);
        assert_eq!(syms[0].symbol, "XAUUSDm");
        assert_eq!(syms[0].digits, 2);

        // 2. watchSymbols dikembalikan pada /mt5-sync
        cache.lock().unwrap().watch_symbols.insert("XAUUSDm".to_string());
        let (_, sync_resp) = call_mt5(
            &cache,
            None,
            "POST",
            "/mt5-sync",
            "tok-2",
            r#"{"balance":1000,"equity":1000,"freeMargin":900}"#,
        );
        let sync_val: serde_json::Value = serde_json::from_str(&sync_resp).unwrap();
        assert_eq!(sync_val["watchSymbols"][0], "XAUUSDm");

        // 3. Historical OHLCV via RATES -> POST /mt5-rates
        let cache_rates = Arc::clone(&cache);
        let rates_future = fetch_mt5_candles_from_cache(&cache, "XAUUSDm", "15m", 2, 2000);
        tokio::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(15)).await;
            let (_, sync_resp) = call_mt5(
                &cache_rates,
                None,
                "POST",
                "/mt5-sync",
                "tok-2",
                r#"{"balance":1000,"equity":1000,"freeMargin":900}"#,
            );
            let sync_val: serde_json::Value = serde_json::from_str(&sync_resp).unwrap();
            assert_eq!(sync_val["action"], "RATES");
            assert_eq!(sync_val["symbol"], "XAUUSDm");
            let cmd_id = sync_val["cmdId"].as_str().unwrap();
            let rates_payload = serde_json::json!({
                "cmdId": cmd_id,
                "ok": true,
                "bars": [
                    { "time": 1700000000000i64, "open": 2650.0, "high": 2652.0, "low": 2649.5, "close": 2651.0, "volume": 120.0 },
                    { "time": 1700000900000i64, "open": 2651.0, "high": 2653.0, "low": 2650.5, "close": 2652.5, "volume": 95.0 }
                ]
            })
            .to_string();
            let (st_r, _) = call_mt5(
                &cache_rates,
                None,
                "POST",
                "/mt5-rates",
                "tok-2",
                &rates_payload,
            );
            assert_eq!(st_r, "HTTP/1.1 200 OK");
        });

        let candles = rates_future.await.expect("Candle historis MT5 harus berhasil");
        assert_eq!(candles.len(), 2);
        assert!((candles[1].close - 2652.5).abs() < 1e-9);

        // 4. POST /mt5-ticks memperbarui bid/ask simbol dan mempertahankan case XAUUSDm
        let tick_payload = serde_json::json!({
            "ticks": [
                { "symbol": "XAUUSDm", "timeMs": 1700000905000i64, "bid": 2655.10, "ask": 2655.40, "last": 2655.10, "volume": 3.0 }
            ]
        })
        .to_string();
        let (st_t, _) =
            call_mt5(&cache, None, "POST", "/mt5-ticks", "tok-2", &tick_payload);
        assert_eq!(st_t, "HTTP/1.1 200 OK");
        let updated = cache.lock().unwrap().symbols[0].clone();
        assert!((updated.bid - 2655.10).abs() < 1e-9);
        assert!((updated.ask - 2655.40).abs() < 1e-9);
    }

    fn auth_cache(token: &str) -> Arc<Mutex<Mt5Cache>> {
        Arc::new(Mutex::new(Mt5Cache {
            expected_token: token.to_string(),
            ..Default::default()
        }))
    }

    #[test]
    fn test_auth_fail_closed_empty_token_rejects_all_mutation_endpoints() {
        let cache = auth_cache("");
        for path in ["/mt5-sync", "/mt5-ack", "/mt5-symbols", "/mt5-rates", "/mt5-ticks"] {
            let (st, _) = call_mt5(&cache, None, "POST", path, "", "{}");
            assert_eq!(st, "HTTP/1.1 401 Unauthorized", "{} harus ditolak saat token kosong", path);
            let (st2, _) = call_mt5(&cache, None, "POST", path, "apa-saja", "{}");
            assert_eq!(st2, "HTTP/1.1 401 Unauthorized");
        }
        assert!(cache.lock().unwrap().summary.is_none());
    }

    #[test]
    fn test_auth_wrong_token_rejected_and_correct_token_passes() {
        let cache = auth_cache("rahasia-1");
        let (bad, _) = call_mt5(&cache, None, "POST", "/mt5-sync", "rahasia-2", r#"{"balance":1}"#);
        assert_eq!(bad, "HTTP/1.1 401 Unauthorized");
        let (prefix, _) = call_mt5(&cache, None, "POST", "/mt5-sync", "rahasia", r#"{"balance":1}"#);
        assert_eq!(prefix, "HTTP/1.1 401 Unauthorized");
        let (ok, _) = call_mt5(&cache, None, "POST", "/mt5-sync", "rahasia-1", r#"{"balance":1}"#);
        assert_eq!(ok, "HTTP/1.1 200 OK");
    }

    #[test]
    fn test_auth_browser_origin_rejected_even_with_valid_token() {
        let cache = auth_cache("rahasia-1");
        let (st, body) = process_mt5_http_request(
            &cache,
            None,
            "POST",
            "/mt5-sync",
            "rahasia-1",
            "https://evil.example",
            r#"{"balance":1}"#,
        );
        assert_eq!(st, "HTTP/1.1 403 Forbidden");
        assert!(body.contains("origin"));
        assert!(cache.lock().unwrap().summary.is_none());
    }

    #[tokio::test]
    async fn test_http_parser_captures_origin_header() {
        let raw = "POST /mt5-sync HTTP/1.1\r\nOrigin: http://evil.example\r\nContent-Length: 2\r\n\r\n{}";
        let (mut client, mut server) = tokio::io::duplex(1024);
        client.write_all(raw.as_bytes()).await.unwrap();
        let parsed = read_http_request(&mut server).await.unwrap();
        assert_eq!(parsed.origin, "http://evil.example");
    }

    #[test]
    fn test_constant_time_eq_semantics() {
        assert!(constant_time_eq(b"abc", b"abc"));
        assert!(!constant_time_eq(b"abc", b"abd"));
        assert!(!constant_time_eq(b"abc", b"abcd"));
        assert!(!constant_time_eq(b"", b"a"));
    }

    /// Kontrak #237: payload `/mt5-sync` persis seperti keluaran StringFormat EA, lalu CLOSE parsial sampai ke EA.
    #[test]
    fn test_contract_ea_sync_payload_and_partial_close_command_reach_ea() {
        let cache = auth_cache("tok-c");
        let ea_body = r#"{"currency":"USD","server":"Exness","balance":1000.00,"equity":1010.50,"freeMargin":900.00,
          "positions":[{"ticket":987654321,"symbol":"XAUUSDm","side":"SHORT","volume":0.2000,"priceOpen":2650.250000,"priceCurrent":2640.000000,"profit":20.50,"sl":2660.000000,"tp":0.000000,"leverage":200}],
          "orders":[{"ticket":112233,"symbol":"EURUSD","side":"BUY","type":"LIMIT","price":1.085000,"volume":0.1000,"sl":0.000000,"tp":1.100000}]}"#;
        let (st, _) = call_mt5(&cache, None, "POST", "/mt5-sync", "tok-c", ea_body);
        assert_eq!(st, "HTTP/1.1 200 OK");
        {
            let g = cache.lock().unwrap();
            assert_eq!(g.positions[0].id, "987654321");
            assert_eq!(g.positions[0].side, "SHORT");
            assert!((g.positions[0].size - 0.2).abs() < 1e-9);
            assert!((g.positions[0].unrealized_pnl - 20.5).abs() < 1e-9);
            assert_eq!(g.positions[0].stop_loss, Some(2660.0));
            assert_eq!(g.positions[0].take_profit, None, "tp 0 berarti tidak diset");
            assert_eq!(g.orders[0].order_id, "112233");
            assert_eq!(g.orders[0].order_type, "LIMIT");
            assert_eq!(g.orders[0].side, "BUY");
            assert_eq!(g.orders[0].take_profit, Some(1.1));
        }

        // Perintah CLOSE parsial yang diantre harus terkirim ke EA dengan ticket string + volume parsial.
        cache.lock().unwrap().pending_commands.push_back(serde_json::json!({
            "action": "CLOSE", "ticket": "987654321", "symbol": "XAUUSDm", "volume": 0.05, "cmdId": "c-1"
        }));
        let (_, resp) = call_mt5(&cache, None, "POST", "/mt5-sync", "tok-c", r#"{"balance":1}"#);
        // EA mendeteksi aksi lewat pencarian substring ini.
        assert!(resp.contains("\"action\":\"CLOSE\""), "resp: {}", resp);
        let v: serde_json::Value = serde_json::from_str(&resp).unwrap();
        assert_eq!(v["ticket"], "987654321");
        assert!((v["volume"].as_f64().unwrap() - 0.05).abs() < 1e-9);
    }

    #[tokio::test]
    async fn test_wait_for_mt5_heartbeat_waits_for_sync_and_times_out_when_missing() {
        let cache = auth_cache("tok-wait");
        let cache_bg = Arc::clone(&cache);
        tokio::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(80)).await;
            let (st, _) = call_mt5(
                &cache_bg,
                None,
                "POST",
                "/mt5-sync",
                "tok-wait",
                r#"{"currency":"USD","server":"Headway-Demo","balance":1000,"equity":1000,"freeMargin":950}"#,
            );
            assert_eq!(st, "HTTP/1.1 200 OK");
        });

        let summary = wait_for_mt5_heartbeat(&cache, 15555, 800)
            .await
            .expect("Harus menerima heartbeat yang masuk dalam jendela tunggu");
        assert_eq!(summary.server_info, "Headway-Demo");

        let empty_cache = auth_cache("tok-empty");
        let err = wait_for_mt5_heartbeat(&empty_cache, 16666, 80)
            .await
            .unwrap_err();
        assert!(err.contains("16666"), "Pesan error harus memuat port dinamis: {}", err);
    }

    #[tokio::test]
    async fn test_contract_specs_protections_and_history_endpoints() {
        let cache = auth_cache("tok-v21");

        // 1. /mt5-symbols menerima contractSize, tickValue, volumeMin, volumeStep, volumeMax
        let sym_body = r#"{"symbols":[{"symbol":"XAUUSD","description":"Gold","digits":2,"point":0.01,"tickSize":0.01,"bid":3680.0,"ask":3680.25,"spread":25,"contractSize":100.0,"tickValue":1.0,"volumeMin":0.01,"volumeStep":0.01,"volumeMax":50.0}]}"#;
        let (st, _) = call_mt5(&cache, None, "POST", "/mt5-symbols", "tok-v21", sym_body);
        assert_eq!(st, "HTTP/1.1 200 OK");
        {
            let g = cache.lock().unwrap();
            assert!((g.symbols[0].contract_size - 100.0).abs() < 1e-6);
            assert!((g.symbols[0].tick_value - 1.0).abs() < 1e-6);
            assert!((g.symbols[0].volume_step - 0.01).abs() < 1e-6);
        }

        // 2. /mt5-sync memparsing protections array
        let sync_body = r#"{"currency":"USD","server":"Headway-Demo","balance":10000,"equity":10015,"freeMargin":9900,"positions":[],"orders":[],"protections":[{"ticket":"777","symbol":"XAUUSD","bepEnabled":true,"bepTriggerR":1.0,"bepOffsetPts":2,"bepDone":false,"trailEnabled":true,"trailDistPts":30,"trailStepPts":10,"partialEnabled":true,"partialPrice":3690.0,"partialPct":50,"bepAfterPartial":true,"partialDone":false}]}"#;
        let (st_sync, _) = call_mt5(&cache, None, "POST", "/mt5-sync", "tok-v21", sync_body);
        assert_eq!(st_sync, "HTTP/1.1 200 OK");
        {
            let g = cache.lock().unwrap();
            assert_eq!(g.protections.len(), 1);
            assert_eq!(g.protections[0].ticket, "777");
            assert!(g.protections[0].bep_enabled);
            assert!(g.protections[0].trail_enabled);
            assert!(g.protections[0].partial_enabled);
            assert!((g.protections[0].partial_pct - 50.0).abs() < 1e-6);
        }

        // 3. fetch_mt5_history_from_cache -> /mt5-sync (HISTORY) -> /mt5-history
        let cache_bg = Arc::clone(&cache);
        let hist_fut = fetch_mt5_history_from_cache(&cache, 7, 2000);
        tokio::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(15)).await;
            let (_, resp) = call_mt5(&cache_bg, None, "POST", "/mt5-sync", "tok-v21", r#"{"balance":10000}"#);
            let v: serde_json::Value = serde_json::from_str(&resp).unwrap();
            assert_eq!(v["action"], "HISTORY");
            let cmd_id = v["cmdId"].as_str().unwrap();
            let hbody = serde_json::json!({
                "cmdId": cmd_id,
                "ok": true,
                "trades": [{
                    "ticket": "9001",
                    "symbol": "XAUUSD",
                    "side": "LONG",
                    "volume": 0.05,
                    "entryPrice": 3670.0,
                    "exitPrice": 3682.0,
                    "profit": 60.0,
                    "timeMs": 1796280000000i64
                }]
            }).to_string();
            call_mt5(&cache_bg, None, "POST", "/mt5-history", "tok-v21", &hbody);
        });
        let history = hist_fut.await.expect("Riwayat MT5 harus diterima");
        assert_eq!(history.len(), 1);
        assert_eq!(history[0].symbol, "XAUUSD");
        assert!((history[0].realized_pnl - 60.0).abs() < 1e-6);
    }

    #[test]
    fn test_v211_market_status_and_multi_partial_tpsl_parsers() {
        let cache = auth_cache("tok-v211");
        let sym_body = r#"{"serverTimeSec":1796450000,"symbols":[
            {"symbol":"XAUUSD","description":"Gold","digits":2,"point":0.01,"tickSize":0.01,"bid":3680.0,"ask":3680.25,"spread":25,"tradeMode":4,"marketStatus":"CLOSED","nextOpenEpochSec":1796510000,"lastTickTimeSec":1796449000},
            {"symbol":"BTCUSD","description":"Bitcoin","digits":2,"point":0.01,"tickSize":0.01,"bid":95000.0,"ask":95010.0,"spread":10,"tradeMode":4,"marketStatus":"OPEN"}
        ]}"#;
        let (st_sym, _) = call_mt5(&cache, None, "POST", "/mt5-symbols", "tok-v211", sym_body);
        assert_eq!(st_sym, "HTTP/1.1 200 OK");
        {
            let g = cache.lock().unwrap();
            assert_eq!(g.symbols.len(), 2);
            assert_eq!(g.symbols[0].market_status.as_deref(), Some("CLOSED"));
            assert_eq!(g.symbols[0].trade_mode, Some(4));
            assert_eq!(g.symbols[0].next_open_ms, Some(1796510000 * 1000));
            assert_eq!(g.symbols[0].server_time_ms, Some(1796450000 * 1000));
            assert_eq!(g.symbols[1].market_status.as_deref(), Some("OPEN"));
        }

        let sync_body = r#"{"currency":"USD","server":"Exness","balance":10000,"equity":10000,"freeMargin":9900,"positions":[],"orders":[],
            "partialLevels":[
                {"id":"pt-1","positionId":"777","symbol":"XAUUSD","kind":"TP","triggerPrice":3700.0,"quantity":0.05,"percentage":50.0,"bepAfterHit":true,"status":"ACTIVE"},
                {"id":"pt-2","positionId":"777","symbol":"XAUUSD","kind":"SL","triggerPrice":3660.0,"quantity":0.05,"percentage":50.0,"bepAfterHit":false,"status":"ACTIVE"}
            ]}"#;
        let (st_sync, _) = call_mt5(&cache, None, "POST", "/mt5-sync", "tok-v211", sync_body);
        assert_eq!(st_sync, "HTTP/1.1 200 OK");
        {
            let g = cache.lock().unwrap();
            assert_eq!(g.partial_levels.len(), 2);
            assert_eq!(g.partial_levels[0].kind, "TP");
            assert!(g.partial_levels[0].bep_after_hit);
            assert_eq!(g.partial_levels[1].kind, "SL");
        }

        // Binance Futures partial parser (memfilter reduceOnly=true & closePosition=false)
        let binance_pos = vec![BrokerPositionItem {
            id: "BTCUSDT:LONG".to_string(),
            symbol: "BTCUSDT".to_string(),
            side: "LONG".to_string(),
            size: 0.4,
            entry_price: 90000.0,
            unrealized_pnl: 0.0,
            leverage: None,
            current_price: None,
            stop_loss: None,
            take_profit: None,
        }];
        let binance_orders = vec![
            serde_json::json!({ "orderId": 101, "symbol": "BTCUSDT", "side": "SELL", "type": "TAKE_PROFIT_MARKET", "stopPrice": "95000", "origQty": "0.1", "reduceOnly": true, "closePosition": false }),
            serde_json::json!({ "orderId": 102, "symbol": "BTCUSDT", "side": "SELL", "type": "STOP_MARKET", "stopPrice": "88000", "origQty": "0", "reduceOnly": true, "closePosition": true }),
        ];
        let b_partials = parse_binance_partial_tpsl_orders(&binance_orders, &binance_pos);
        assert_eq!(b_partials.len(), 1);
        assert_eq!(b_partials[0].id, "101");
        assert_eq!(b_partials[0].kind, "TP");
        assert!((b_partials[0].percentage - 25.0).abs() < 1e-6);

        // Bitunix partial parser
        let bitunix_pos = vec![BrokerPositionItem {
            id: "pos-bx-1".to_string(),
            symbol: "ETHUSDT".to_string(),
            side: "LONG".to_string(),
            size: 2.0,
            entry_price: 3000.0,
            unrealized_pnl: 0.0,
            leverage: None,
            current_price: None,
            stop_loss: None,
            take_profit: None,
        }];
        let bitunix_tpsl = vec![
            serde_json::json!({ "id": "bx-1", "positionId": "pos-bx-1", "symbol": "ETHUSDT", "type": "TPSL", "tpPrice": "3300", "tpQty": "1.0" }),
            serde_json::json!({ "id": "bx-both", "positionId": "pos-bx-1", "symbol": "ETHUSDT", "type": "TPSL", "tpPrice": "3400", "tpQty": "0.5", "slPrice": "2700", "slQty": "0.5" }),
            serde_json::json!({ "id": "bx-full", "positionId": "pos-bx-1", "symbol": "ETHUSDT", "type": "POSITION_TPSL", "slPrice": "2800" }),
        ];
        let bx_partials = parse_bitunix_partial_tpsl_orders(&bitunix_tpsl, &bitunix_pos);
        assert_eq!(bx_partials.len(), 3);
        assert_eq!(bx_partials[0].id, "bx-1");
        assert_eq!(bx_partials[1].id, "bx-both:TP");
        assert_eq!(bx_partials[2].id, "bx-both:SL");
        assert_eq!(strip_bitunix_kind_suffix("bx-both:TP"), "bx-both");
        assert!((align_qty_to_step(0.129, 0.01, 0.01) - 0.12).abs() < 1e-9);
        assert!((bx_partials[0].percentage - 50.0).abs() < 1e-6);
    }

    #[test]
    fn test_mt5_v212_ea_version_and_trailing_r_armed_sync() {
        let cache = Arc::new(Mutex::new(Mt5Cache {
            expected_token: "tok-v212".to_string(),
            ..Default::default()
        }));
        let sync_body = serde_json::json!({
            "eaVersion": "2.12",
            "currency": "USD",
            "server": "Exness-MT5Trial",
            "balance": 2000.0,
            "equity": 2000.0,
            "freeMargin": 1900.0,
            "positions": [],
            "orders": [
                { "ticket": 7711, "symbol": "XAUUSD", "side": "BUY", "type": "LIMIT", "price": 2650.0, "volume": 0.1, "sl": 2640.0, "tp": 2680.0 }
            ],
            "protections": [
                {
                    "ticket": "7711",
                    "symbol": "XAUUSD",
                    "bepEnabled": true,
                    "bepTriggerR": 1.0,
                    "bepTriggerPrice": 0.0,
                    "bepOffsetPts": 2.0,
                    "initialRiskPrice": 10.0,
                    "bepDone": false,
                    "trailEnabled": true,
                    "trailDistPts": 0.0,
                    "trailStepPts": 50.0,
                    "trailActPts": 0.0,
                    "trailDistR": 0.5,
                    "trailActR": 1.5,
                    "isPendingArmed": true,
                    "partialEnabled": false,
                    "partialPrice": 0.0,
                    "partialPct": 50.0,
                    "bepAfterPartial": true,
                    "partialDone": false
                }
            ]
        })
        .to_string();

        let (status, _) = call_mt5(&cache, None, "POST", "/mt5-sync", "tok-v212", &sync_body);
        assert_eq!(status, "HTTP/1.1 200 OK");
        let g = cache.lock().unwrap();
        assert_eq!(g.summary.as_ref().and_then(|s| s.ea_version.as_deref()), Some("2.12"));
        assert_eq!(g.protections.len(), 1);
        assert!((g.protections[0].trail_dist_r - 0.5).abs() < 1e-6);
        assert!((g.protections[0].trail_act_r - 1.5).abs() < 1e-6);
        assert!(g.protections[0].is_pending_armed);
    }
}
