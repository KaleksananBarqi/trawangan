// Adapter dan protokol Local MT5 Socket Bridge (127.0.0.1) untuk Opt-In Execution Bridge.
// Menyediakan listener HTTP loopback, antrean perintah EA + ACK oneshot, serta parser payload MT5.

use super::adapter::{
    shared_http_client, validate_manual_order_request, BoxFuture, BrokerAccountState,
    BrokerAdapter, BrokerCapabilities,
};
use super::{
    load_stored_broker, normalize_order_side, normalize_position_side, parse_leverage_opt,
    pick_json_bool, pick_json_f64, pick_json_string, BrokerAccountSummary, BrokerOpenOrderItem,
    BrokerPartialTpSlItem, BrokerPositionItem, BrokerProtectionRule, BrokerTradeHistoryItem,
    CancelPartialTpSlInput, ManualOrderRequest, ManualOrderResponse, ModifyPartialTpSlPriceInput,
    ModifyPendingOrderInput, Mt5CommandAck, Mt5MarketWatchSymbol, Mt5TickPayload,
    SetMt5ProtectionInput, StoredBrokerRow, UpsertPartialTpSlInput, NONCE_COUNTER,
};
use crate::db::DbState;
use rusqlite::Connection;
use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::oneshot;

pub(crate) const DEFAULT_MT5_BRIDGE_PORT: u16 = 15555;
pub(crate) const DEFAULT_MT5_LOOPBACK_ENDPOINT: &str = "http://127.0.0.1:15555";
pub(crate) const MT5_HEARTBEAT_STALE_MS: i64 = 10_000;
const MAX_HTTP_HEADER_BYTES: usize = 64 * 1024;
const MAX_HTTP_BODY_BYTES: usize = 8 * 1024 * 1024;
/// Batas koneksi paralel listener MT5 (EA hanya butuh beberapa koneksi singkat).
const MAX_MT5_CONCURRENT_CONNECTIONS: usize = 8;

#[derive(Default)]
pub(crate) struct Mt5Cache {
    pub(crate) expected_token: String,
    pub(crate) last_seen_ms: i64,
    pub(crate) summary: Option<BrokerAccountSummary>,
    pub(crate) positions: Vec<BrokerPositionItem>,
    pub(crate) orders: Vec<BrokerOpenOrderItem>,
    pub(crate) protections: Vec<BrokerProtectionRule>,
    pub(crate) partial_levels: Vec<BrokerPartialTpSlItem>,
    pub(crate) pending_commands: VecDeque<serde_json::Value>,
    pub(crate) pending_acks: HashMap<String, oneshot::Sender<Mt5CommandAck>>,
    pub(crate) pending_rates: HashMap<String, oneshot::Sender<Result<Vec<crate::db::Candle>, String>>>,
    pub(crate) pending_history:
        HashMap<String, oneshot::Sender<Result<Vec<BrokerTradeHistoryItem>, String>>>,
    pub(crate) symbols: Vec<Mt5MarketWatchSymbol>,
    pub(crate) watch_symbols: HashSet<String>,
}

/// State runtime Local MT5 Socket Bridge; murah di-clone karena seluruh field dibungkus `Arc`.
#[derive(Clone)]
pub struct Mt5BridgeState {
    pub(crate) cache: Arc<Mutex<Mt5Cache>>,
    pub(crate) listener_control:
        Arc<Mutex<Option<(u16, Arc<AtomicBool>, tauri::async_runtime::JoinHandle<()>)>>>,
    pub(crate) app_handle: Arc<Mutex<Option<AppHandle>>>,
}

impl Default for Mt5BridgeState {
    fn default() -> Self {
        Self::new()
    }
}

impl Mt5BridgeState {
    pub fn new() -> Self {
        Self {
            cache: Arc::new(Mutex::new(Mt5Cache::default())),
            listener_control: Arc::new(Mutex::new(None)),
            app_handle: Arc::new(Mutex::new(None)),
        }
    }

    pub fn set_app_handle(&self, app: AppHandle) {
        if let Ok(mut guard) = self.app_handle.lock() {
            *guard = Some(app);
        }
    }

    pub(crate) fn get_app_handle(&self) -> Option<AppHandle> {
        self.app_handle.lock().ok().and_then(|g| g.clone())
    }
}

#[derive(Debug, Clone)]
pub struct ParsedHttpRequest {
    pub method: String,
    pub path: String,
    pub token: String,
    /// Header `Origin` mentah; kosong bila tidak ada (EA MT5 `WebRequest` tidak mengirimnya).
    pub origin: String,
    /// Peta header ternormalisasi huruf kecil untuk inspeksi di server lokal & harness tes.
    pub headers: HashMap<String, String>,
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
    let mut headers = HashMap::new();
    let mut content_length: usize = 0;
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            let key = k.trim();
            let val = v.trim();
            let lower_key = key.to_ascii_lowercase();
            headers.insert(lower_key, val.to_string());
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
        headers,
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

pub(crate) fn next_mt5_cmd_id(prefix: &str) -> String {
    let seq = NONCE_COUNTER.fetch_add(1, Ordering::Relaxed);
    let ts = chrono::Utc::now().timestamp_millis();
    format!("{}-{}-{}", prefix, ts, seq)
}

/// Mengirim perintah ke antrean EA MT5 dan menunggu ACK asli melalui kanal `oneshot`.
pub(crate) async fn dispatch_mt5_command_with_ack(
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
pub(crate) async fn fetch_mt5_candles_from_cache(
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

/// Meminta riwayat trade tertutup dari EA MT5 melalui antrean perintah `HISTORY`.
pub(crate) async fn fetch_mt5_history_from_cache(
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

/// Perbandingan constant-time agar panjang prefiks token yang cocok tidak bocor lewat timing.
pub(crate) fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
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
fn authorize_mt5_request(
    expected_token: &str,
    token_header: &str,
    origin: &str,
) -> Result<(), (&'static str, String)> {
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

pub(crate) fn extract_mt5_ea_version(val: &serde_json::Value) -> Option<String> {
    val.get("eaVersion")
        .or_else(|| val.get("ea_version"))
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

/// Memproses satu request HTTP dari EA MT5 secara terpusat (dipakai oleh listener TCP dan unit test).
pub(crate) fn process_mt5_http_request(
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
                        contract_size: pick_json_f64(item, &["contractSize", "contract_size"])
                            .unwrap_or(1.0),
                        tick_value: pick_json_f64(item, &["tickValue", "tick_value"]).unwrap_or(0.0),
                        volume_min: pick_json_f64(item, &["volumeMin", "volume_min"]).unwrap_or(0.01),
                        volume_step: pick_json_f64(item, &["volumeStep", "volume_step"])
                            .unwrap_or(0.01),
                        volume_max: pick_json_f64(item, &["volumeMax", "volume_max"])
                            .unwrap_or(100.0),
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
                            entry_price: pick_json_f64(t, &["entryPrice", "entry_price"])
                                .unwrap_or(0.0),
                            exit_price: pick_json_f64(t, &["exitPrice", "exit_price"])
                                .unwrap_or(0.0),
                            realized_pnl: pick_json_f64(t, &["profit", "realizedPnl"])
                                .unwrap_or(0.0),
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

pub(crate) fn ensure_mt5_loopback_listener(
    state: &Mt5BridgeState,
    token: &str,
    endpoint_url: &str,
) {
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

pub(crate) fn is_local_mt5_loopback(endpoint: &str) -> bool {
    parse_local_mt5_loopback(endpoint).is_some()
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
                bep_trigger_price: pick_json_f64(p, &["bepTriggerPrice", "bep_trigger_price"])
                    .unwrap_or(0.0),
                bep_offset_pts: pick_json_f64(p, &["bepOffsetPts", "bep_offset_pts"])
                    .unwrap_or(0.0),
                initial_risk_price: pick_json_f64(
                    p,
                    &["initialRiskPrice", "initial_risk_price"],
                )
                .unwrap_or(0.0),
                bep_done: pick_json_bool(p, &["bepDone", "bep_done"]),
                trail_enabled: pick_json_bool(p, &["trailEnabled", "trail_enabled"]),
                trail_dist_pts: pick_json_f64(p, &["trailDistPts", "trail_dist_pts"])
                    .unwrap_or(0.0),
                trail_step_pts: pick_json_f64(p, &["trailStepPts", "trail_step_pts"])
                    .unwrap_or(0.0),
                trail_act_pts: pick_json_f64(p, &["trailActPts", "trail_act_pts"])
                    .unwrap_or(0.0),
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
            let kind = if kind_raw == "SL" {
                "SL".to_string()
            } else {
                "TP".to_string()
            };
            let status_raw = pick_json_string(p, &["status"]).to_ascii_uppercase();
            let status = if status_raw == "DONE" {
                "DONE".to_string()
            } else {
                "ACTIVE".to_string()
            };
            Some(BrokerPartialTpSlItem {
                id,
                position_id,
                symbol,
                kind,
                trigger_price: pick_json_f64(p, &["triggerPrice", "trigger_price", "price"])
                    .unwrap_or(0.0),
                quantity: pick_json_f64(p, &["quantity", "qty"]).unwrap_or(0.0),
                percentage: pick_json_f64(p, &["percentage", "pct"]).unwrap_or(0.0),
                bep_after_hit: pick_json_bool(p, &["bepAfterHit", "bep_after_hit"]),
                status,
            })
        })
        .collect()
}

/// Menyusun snapshot akun MT5 dengan penjaga kedaluwarsa heartbeat (`> 10_000ms` -> `connected = false`).
pub(crate) fn resolve_mt5_account_snapshot(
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

/// Menunggu heartbeat pertama EA MT5 masuk hingga batas `wait_ms` sebelum mengembalikan error verifikasi.
pub(crate) async fn wait_for_mt5_heartbeat(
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

pub struct Mt5LoopbackAdapter {
    client: reqwest::Client,
    cfg: StoredBrokerRow,
    mt5_state: Mt5BridgeState,
    // Dipakai pengujian agar endpoint loopback MockHttpServer tetap menguji jalur HTTP fallback.
    force_http_only: bool,
}

impl Mt5LoopbackAdapter {
    pub fn new(client: reqwest::Client, cfg: StoredBrokerRow, mt5_state: Mt5BridgeState) -> Self {
        Self {
            client,
            cfg,
            mt5_state,
            force_http_only: false,
        }
    }

    /// Membentuk adapter MT5 dari konfigurasi SQLite dengan jaminan mode loopback sudah terverifikasi.
    pub(crate) fn from_verified_loopback_conn(
        conn: &Connection,
        mt5_state: &Mt5BridgeState,
    ) -> Result<Self, String> {
        let cfg = load_stored_broker(conn, "mt5")?;
        if !cfg.is_verified || !is_local_mt5_loopback(&cfg.endpoint_url) {
            return Err("Local MT5 Bridge belum aktif/terverifikasi.".to_string());
        }
        let client = shared_http_client()?;
        Ok(Self::new(client, cfg, mt5_state.clone()))
    }

    pub(crate) fn from_verified_loopback_db(
        db: &DbState,
        mt5_state: &Mt5BridgeState,
    ) -> Result<Self, String> {
        let conn = db.conn.lock().map_err(|e| e.to_string())?;
        Self::from_verified_loopback_conn(&conn, mt5_state)
    }

    pub(crate) fn start_loopback_if_applicable(
        mt5_state: &Mt5BridgeState,
        token: &str,
        endpoint: &str,
    ) {
        if is_local_mt5_loopback(endpoint) {
            ensure_mt5_loopback_listener(mt5_state, token, endpoint);
        }
    }

    fn ensure_listener(&self) {
        if self.uses_loopback() {
            ensure_mt5_loopback_listener(
                &self.mt5_state,
                &self.cfg.api_secret_plain,
                &self.cfg.endpoint_url,
            );
        }
    }

    /// Menyalakan loopback listener secara best-effort bila konfigurasi MT5 tersedia di SQLite.
    fn ensure_listener_best_effort_from_conn(
        conn: Option<&Connection>,
        mt5_state: &Mt5BridgeState,
    ) {
        if let Some(c) = conn {
            if let Ok(cfg) = load_stored_broker(c, "mt5") {
                if is_local_mt5_loopback(&cfg.endpoint_url) {
                    ensure_mt5_loopback_listener(
                        mt5_state,
                        &cfg.api_secret_plain,
                        &cfg.endpoint_url,
                    );
                }
            }
        }
    }

    fn ensure_listener_best_effort_from_db(db: &DbState, mt5_state: &Mt5BridgeState) {
        if let Ok(conn) = db.conn.lock() {
            Self::ensure_listener_best_effort_from_conn(Some(&conn), mt5_state);
        }
    }

    fn strip_mt5_prefix(raw: &str) -> &str {
        let trimmed = raw.trim();
        trimmed
            .strip_prefix("mt5:")
            .or_else(|| trimmed.strip_prefix("MT5:"))
            .unwrap_or(trimmed)
    }

    #[cfg(test)]
    pub fn with_http_endpoint_only(
        client: reqwest::Client,
        cfg: StoredBrokerRow,
        mt5_state: Mt5BridgeState,
    ) -> Self {
        Self {
            client,
            cfg,
            mt5_state,
            force_http_only: true,
        }
    }

    fn uses_loopback(&self) -> bool {
        !self.force_http_only && is_local_mt5_loopback(&self.cfg.endpoint_url)
    }

    fn loopback_port(&self) -> u16 {
        parse_local_mt5_loopback(&self.cfg.endpoint_url)
            .map(|(_, p)| p)
            .unwrap_or(DEFAULT_MT5_BRIDGE_PORT)
    }

    fn http_base_url(&self) -> String {
        let trimmed = self.cfg.endpoint_url.trim().trim_end_matches('/');
        if trimmed.is_empty() {
            format!("http://127.0.0.1:{}", DEFAULT_MT5_BRIDGE_PORT)
        } else {
            trimmed.to_string()
        }
    }

    async fn dispatch_required_loopback_cmd(
        &self,
        cmd: serde_json::Value,
        non_loopback_err: &str,
    ) -> Result<Mt5CommandAck, String> {
        if !self.uses_loopback() {
            return Err(non_loopback_err.to_string());
        }
        self.dispatch_loopback_cmd(cmd).await
    }

    async fn fetch_http_account_summary(&self) -> Result<BrokerAccountSummary, String> {
        let base = self.http_base_url();
        let url = format!("{}/account", base);
        let resp = self
            .client
            .get(&url)
            .header("X-Trawangan-Token", &self.cfg.api_secret_plain)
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

    async fn dispatch_loopback_cmd(
        &self,
        cmd: serde_json::Value,
    ) -> Result<Mt5CommandAck, String> {
        self.ensure_listener();
        dispatch_mt5_command_with_ack(&self.mt5_state.cache, cmd, 8_000).await
    }

    pub(crate) async fn set_position_protection(
        &self,
        input: &SetMt5ProtectionInput,
    ) -> Result<ManualOrderResponse, String> {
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
        let ack = self
            .dispatch_required_loopback_cmd(cmd, "Local MT5 Bridge belum aktif/terverifikasi.")
            .await?;
        Ok(ManualOrderResponse {
            success: true,
            order_id: ack.ticket.unwrap_or_else(|| input.ticket.clone()),
            message: if ack.message.is_empty() {
                "Aturan proteksi EA MT5 diaktifkan.".to_string()
            } else {
                ack.message
            },
        })
    }

    pub(crate) async fn clear_position_protection(
        &self,
        ticket: &str,
    ) -> Result<ManualOrderResponse, String> {
        let cmd = serde_json::json!({
            "action": "CLEAR_PROTECTION",
            "ticket": ticket.trim(),
        });
        let ack = self
            .dispatch_required_loopback_cmd(cmd, "Local MT5 Bridge belum aktif/terverifikasi.")
            .await?;
        Ok(ManualOrderResponse {
            success: true,
            order_id: ticket.to_string(),
            message: if ack.message.is_empty() {
                "Aturan proteksi EA MT5 dihapus.".to_string()
            } else {
                ack.message
            },
        })
    }

    pub(crate) fn list_protections(
        mt5_state: &Mt5BridgeState,
    ) -> Result<Vec<BrokerProtectionRule>, String> {
        let guard = mt5_state.cache.lock().map_err(|e| e.to_string())?;
        Ok(guard.protections.clone())
    }

    pub(crate) fn list_symbols_from_conn(
        conn: Option<&Connection>,
        mt5_state: &Mt5BridgeState,
    ) -> Result<Vec<Mt5MarketWatchSymbol>, String> {
        Self::ensure_listener_best_effort_from_conn(conn, mt5_state);
        let guard = mt5_state.cache.lock().map_err(|e| e.to_string())?;
        Ok(guard.symbols.clone())
    }

    pub(crate) fn list_symbols(
        db: &DbState,
        mt5_state: &Mt5BridgeState,
    ) -> Result<Vec<Mt5MarketWatchSymbol>, String> {
        let conn = db.conn.lock().ok();
        Self::list_symbols_from_conn(conn.as_deref(), mt5_state)
    }

    async fn fetch_candles_cleaned(
        mt5_state: &Mt5BridgeState,
        symbol: &str,
        timeframe: &str,
        limit: Option<usize>,
    ) -> Result<Vec<crate::db::Candle>, String> {
        let clean_sym = Self::strip_mt5_prefix(symbol);
        fetch_mt5_candles_from_cache(
            &mt5_state.cache,
            clean_sym,
            timeframe,
            limit.unwrap_or(500),
            10_000,
        )
        .await
    }

    #[cfg(test)]
    pub(crate) async fn fetch_candles_from_conn(
        conn: Option<&Connection>,
        mt5_state: &Mt5BridgeState,
        symbol: &str,
        timeframe: &str,
        limit: Option<usize>,
    ) -> Result<Vec<crate::db::Candle>, String> {
        Self::ensure_listener_best_effort_from_conn(conn, mt5_state);
        Self::fetch_candles_cleaned(mt5_state, symbol, timeframe, limit).await
    }

    pub(crate) async fn fetch_candles(
        db: &DbState,
        mt5_state: &Mt5BridgeState,
        symbol: &str,
        timeframe: &str,
        limit: Option<usize>,
    ) -> Result<Vec<crate::db::Candle>, String> {
        Self::ensure_listener_best_effort_from_db(db, mt5_state);
        Self::fetch_candles_cleaned(mt5_state, symbol, timeframe, limit).await
    }

    pub(crate) fn update_watch_symbols(
        mt5_state: &Mt5BridgeState,
        symbols: Vec<String>,
    ) -> Result<(), String> {
        let mut guard = mt5_state.cache.lock().map_err(|e| e.to_string())?;
        guard.watch_symbols = symbols
            .into_iter()
            .map(|s| Self::strip_mt5_prefix(&s).to_string())
            .filter(|s| !s.is_empty())
            .collect();
        Ok(())
    }

    async fn post_http_endpoint(
        &self,
        path: &str,
        payload: &serde_json::Value,
        conn_err_prefix: &str,
    ) -> Result<(reqwest::StatusCode, String), String> {
        let base = self.http_base_url();
        let resp = self
            .client
            .post(format!("{}{}", base, path))
            .header("X-Trawangan-Token", &self.cfg.api_secret_plain)
            .json(payload)
            .send()
            .await
            .map_err(|e| format!("{}: {}", conn_err_prefix, e))?;
        let status = resp.status();
        let body = resp.text().await.map_err(|e| e.to_string())?;
        Ok((status, body))
    }
}

impl BrokerAdapter for Mt5LoopbackAdapter {
    fn capabilities(&self) -> BrokerCapabilities {
        BrokerCapabilities {
            supports_entry_sl_tp: true,
            supports_close_position: true,
            close_requires_volume: false,
            supports_modify_position_tpsl: true,
            supports_modify_pending_order: true,
            supports_partial_tpsl: true,
            supports_trade_history: true,
        }
    }

    fn verify_connection(&self) -> BoxFuture<'_, Result<BrokerAccountSummary, String>> {
        Box::pin(async move {
            if self.uses_loopback() {
                let port = self.loopback_port();
                self.ensure_listener();
                wait_for_mt5_heartbeat(&self.mt5_state.cache, port, 2_500).await
            } else {
                self.fetch_http_account_summary().await
            }
        })
    }

    fn get_account_state(&self) -> BoxFuture<'_, Result<BrokerAccountState, String>> {
        Box::pin(async move {
            if self.uses_loopback() {
                let port = self.loopback_port();
                self.ensure_listener();
                let guard = self.mt5_state.cache.lock().map_err(|e| e.to_string())?;
                let now_ms = chrono::Utc::now().timestamp_millis();
                return resolve_mt5_account_snapshot(&guard, now_ms, port);
            }

            let summary = self.fetch_http_account_summary().await?;
            let mut positions = Vec::new();
            let mut open_orders = Vec::new();
            let base = self.http_base_url();
            if let Ok(resp) = self
                .client
                .get(format!("{}/positions", base))
                .header("X-Trawangan-Token", &self.cfg.api_secret_plain)
                .send()
                .await
            {
                if resp.status().is_success() {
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
        })
    }

    fn place_order<'a>(
        &'a self,
        req: &'a ManualOrderRequest,
    ) -> BoxFuture<'a, Result<ManualOrderResponse, String>> {
        Box::pin(async move {
            let (side, order_type, valid_price) = validate_manual_order_request(req)?;
            let clean_sym = req.symbol.trim();
            let mut payload = serde_json::json!({
                "symbol": clean_sym,
                "side": side,
                "orderType": order_type,
                "volume": req.quantity,
                "price": valid_price.unwrap_or(0.0),
                "sl": req.stop_loss.unwrap_or(0.0),
                "tp": req.take_profit.unwrap_or(0.0),
            });

            if self.uses_loopback() {
                if let Some(obj) = payload.as_object_mut() {
                    obj.insert(
                        "action".to_string(),
                        serde_json::Value::String("ORDER".to_string()),
                    );
                }
                let ack = self.dispatch_loopback_cmd(payload).await?;
                let ticket = ack.ticket.unwrap_or_else(|| ack.cmd_id.clone());
                return Ok(ManualOrderResponse {
                    success: true,
                    order_id: ticket.clone(),
                    message: format!(
                        "Order {} {} {} Lot {} berhasil dieksekusi MT5 (Ticket #{}).",
                        side, order_type, req.quantity, clean_sym, ticket
                    ),
                });
            }

            let (status, body) = self
                .post_http_endpoint("/order", &payload, "Gagal menghubungi MT5 Bridge lokal")
                .await?;
            let json: serde_json::Value = serde_json::from_str(&body).map_err(|e| e.to_string())?;
            if !status.is_success() {
                let msg = json
                    .get("error")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Order ditolak oleh MT5");
                return Err(format!("MT5 Order Error: {}", msg));
            }
            let ticket = json
                .get("ticket")
                .map(|v| v.to_string().trim_matches('"').to_string())
                .unwrap_or_else(|| "MT5-OK".to_string());

            Ok(ManualOrderResponse {
                success: true,
                order_id: ticket.clone(),
                message: format!(
                    "Order {} {} Lot {} berhasil dieksekusi di MT5 (Ticket #{}).",
                    side, req.quantity, clean_sym, ticket
                ),
            })
        })
    }

    fn cancel_order<'a>(
        &'a self,
        symbol: &'a str,
        order_id: &'a str,
    ) -> BoxFuture<'a, Result<String, String>> {
        Box::pin(async move {
            if self.uses_loopback() {
                let cmd = serde_json::json!({
                    "action": "CANCEL",
                    "ticket": order_id,
                    "symbol": symbol.trim(),
                });
                let ack = self.dispatch_loopback_cmd(cmd).await?;
                return Ok(format!(
                    "Tiket MT5 #{} dibatalkan ({}).",
                    ack.ticket.unwrap_or_else(|| order_id.to_string()),
                    if ack.message.is_empty() {
                        "OK"
                    } else {
                        &ack.message
                    }
                ));
            }

            let (status, body) = self
                .post_http_endpoint(
                    "/cancel",
                    &serde_json::json!({ "ticket": order_id }),
                    "Gagal menghubungi MT5 Bridge lokal",
                )
                .await?;
            if !status.is_success() {
                return Err(format!("Gagal menutup/membatalkan tiket MT5: {}", body));
            }
            Ok(format!("Tiket MT5 #{} ditutup/dibatalkan.", order_id))
        })
    }

    fn close_position<'a>(
        &'a self,
        symbol: &'a str,
        position_id: &'a str,
        _side: &'a str,
        volume: Option<f64>,
    ) -> BoxFuture<'a, Result<ManualOrderResponse, String>> {
        Box::pin(async move {
            let close_vol = volume.filter(|v| v.is_finite() && *v > 0.0).unwrap_or(0.0);
            if self.uses_loopback() {
                let cmd = serde_json::json!({
                    "action": "CLOSE",
                    "ticket": position_id.trim(),
                    "symbol": symbol.trim(),
                    "volume": close_vol,
                });
                let ack = self.dispatch_loopback_cmd(cmd).await?;
                let ticket = ack.ticket.unwrap_or_else(|| position_id.to_string());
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

            let (status, body) = self
                .post_http_endpoint(
                    "/close",
                    &serde_json::json!({
                        "ticket": position_id.trim(),
                        "symbol": symbol.trim(),
                        "volume": close_vol,
                    }),
                    "Gagal menghubungi MT5 Bridge lokal",
                )
                .await?;
            if !status.is_success() {
                return Err(format!("Gagal menutup posisi MT5: {}", body));
            }
            Ok(ManualOrderResponse {
                success: true,
                order_id: position_id.to_string(),
                message: format!("Posisi {} ditutup.", symbol.trim()),
            })
        })
    }

    fn modify_position_tpsl(
        &self,
        symbol: &str,
        position_id: &str,
        sl: Option<f64>,
        tp: Option<f64>,
    ) -> BoxFuture<'_, Result<ManualOrderResponse, String>> {
        let sym = symbol.trim().to_string();
        let pid = position_id.trim().to_string();
        Box::pin(async move {
            let next_sl = sl.filter(|v| *v > 0.0).unwrap_or(0.0);
            let next_tp = tp.filter(|v| *v > 0.0).unwrap_or(0.0);
            let payload = serde_json::json!({
                "ticket": pid,
                "symbol": sym,
                "sl": next_sl,
                "tp": next_tp,
            });

            if self.uses_loopback() {
                let mut cmd = payload;
                if let Some(obj) = cmd.as_object_mut() {
                    obj.insert(
                        "action".to_string(),
                        serde_json::Value::String("MODIFY".to_string()),
                    );
                }
                let ack = self.dispatch_loopback_cmd(cmd).await?;
                let ticket = ack.ticket.unwrap_or(pid);
                return Ok(ManualOrderResponse {
                    success: true,
                    order_id: ticket.clone(),
                    message: format!(
                        "SL/TP posisi MT5 #{} ({}) diperbarui (SL: {}, TP: {}).",
                        ticket, sym, next_sl, next_tp
                    ),
                });
            }

            let (status, body) = self
                .post_http_endpoint("/modify", &payload, "Gagal menghubungi MT5 Bridge lokal")
                .await?;
            if !status.is_success() {
                return Err(format!("Gagal memodifikasi SL/TP MT5: {}", body));
            }
            Ok(ManualOrderResponse {
                success: true,
                order_id: pid,
                message: format!("SL/TP posisi {} diperbarui.", sym),
            })
        })
    }

    fn modify_pending_order(
        &self,
        input: &ModifyPendingOrderInput,
    ) -> BoxFuture<'_, Result<ManualOrderResponse, String>> {
        let input = input.clone();
        Box::pin(async move {
            if input.price <= 0.0 {
                return Err("Harga order baru wajib lebih besar dari 0.".to_string());
            }
            if self.uses_loopback() {
                let next_sl = input.stop_loss.filter(|v| *v > 0.0).unwrap_or(0.0);
                let next_tp = input.take_profit.filter(|v| *v > 0.0).unwrap_or(0.0);
                let cmd = serde_json::json!({
                    "action": "MODIFY_ORDER",
                    "ticket": input.order_id.trim(),
                    "symbol": input.symbol.trim(),
                    "price": input.price,
                    "sl": next_sl,
                    "tp": next_tp,
                });
                let ack = self.dispatch_loopback_cmd(cmd).await?;
                let ticket = ack.ticket.unwrap_or(input.order_id);
                return Ok(ManualOrderResponse {
                    success: true,
                    order_id: ticket.clone(),
                    message: format!("Pending order MT5 #{} diperbarui @ {}.", ticket, input.price),
                });
            }
            Err("Modify pending order membutuhkan Local MT5 Bridge.".to_string())
        })
    }

    fn get_partial_tpsl(&self) -> BoxFuture<'_, Result<Vec<BrokerPartialTpSlItem>, String>> {
        Box::pin(async move {
            let guard = self.mt5_state.cache.lock().map_err(|e| e.to_string())?;
            Ok(guard.partial_levels.clone())
        })
    }

    fn upsert_partial_tpsl<'a>(
        &'a self,
        input: &'a UpsertPartialTpSlInput,
    ) -> BoxFuture<'a, Result<ManualOrderResponse, String>> {
        Box::pin(async move {
            if input.trigger_price <= 0.0 || input.quantity <= 0.0 || input.percentage <= 0.0 {
                return Err("Harga, jumlah, dan persentase Partial TP/SL wajib lebih besar dari 0.".to_string());
            }
            let kind = if input.kind.trim().eq_ignore_ascii_case("SL") {
                "SL"
            } else {
                "TP"
            };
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
            let ack = self
                .dispatch_required_loopback_cmd(
                    cmd,
                    "Partial TP/SL MT5 membutuhkan Local MT5 Bridge.",
                )
                .await?;
            Ok(ManualOrderResponse {
                success: true,
                order_id: level_id,
                message: if ack.message.is_empty() {
                    format!(
                        "Partial {} {}% MT5 disimpan @ {}.",
                        kind, input.percentage, input.trigger_price
                    )
                } else {
                    ack.message
                },
            })
        })
    }

    fn modify_partial_tpsl_price<'a>(
        &'a self,
        input: &'a ModifyPartialTpSlPriceInput,
    ) -> BoxFuture<'a, Result<ManualOrderResponse, String>> {
        Box::pin(async move {
            if input.trigger_price <= 0.0 {
                return Err("Harga target baru wajib lebih besar dari 0.".to_string());
            }
            let cmd = serde_json::json!({
                "action": "MODIFY_PARTIAL_LEVEL",
                "ticket": input.position_id.trim(),
                "levelId": input.level_id.trim(),
                "price": input.trigger_price,
            });
            let ack = self
                .dispatch_required_loopback_cmd(cmd, "Local MT5 Bridge belum aktif/terverifikasi.")
                .await?;
            Ok(ManualOrderResponse {
                success: true,
                order_id: input.level_id.clone(),
                message: if ack.message.is_empty() {
                    format!("Harga Partial MT5 digeser ke {}.", input.trigger_price)
                } else {
                    ack.message
                },
            })
        })
    }

    fn cancel_partial_tpsl<'a>(
        &'a self,
        input: &'a CancelPartialTpSlInput,
    ) -> BoxFuture<'a, Result<ManualOrderResponse, String>> {
        Box::pin(async move {
            let cmd = serde_json::json!({
                "action": "DELETE_PARTIAL_LEVEL",
                "ticket": input.position_id.trim(),
                "levelId": input.level_id.trim(),
            });
            let ack = self
                .dispatch_required_loopback_cmd(
                    cmd,
                    "Hapus Partial TP/SL MT5 membutuhkan Local MT5 Bridge.",
                )
                .await?;
            Ok(ManualOrderResponse {
                success: true,
                order_id: input.level_id.clone(),
                message: if ack.message.is_empty() {
                    "Level Partial MT5 dihapus.".to_string()
                } else {
                    ack.message
                },
            })
        })
    }

    fn get_trade_history(
        &self,
        days: u32,
    ) -> BoxFuture<'_, Result<Vec<BrokerTradeHistoryItem>, String>> {
        Box::pin(async move {
            let lookback_days = days.clamp(1, 90);
            if self.uses_loopback() {
                self.ensure_listener();
                return fetch_mt5_history_from_cache(&self.mt5_state.cache, lookback_days, 10_000)
                    .await;
            }
            Ok(Vec::new())
        })
    }
}
