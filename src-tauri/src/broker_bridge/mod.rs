// Modul Opt-In Execution Bridge (ADR-0031)
// Menyediakan enkripsi kredensial lokal di SQLite dan konektor eksekusi manual langsung ke:
// 1. Binance (Spot & USDⓈ-M Futures) via HMAC-SHA256 murni
// 2. Bitunix (Spot & Perpetual Futures) via SHA256 OpenAPI
// 3. Broker CFD / MetaTrader 5 via Local MT5 Socket Bridge (127.0.0.1)

mod adapter;
mod binance;
mod bitunix;
mod mt5;

#[cfg(test)]
mod tests;

pub use binance::parse_binance_partial_tpsl_orders;
pub use bitunix::parse_bitunix_partial_tpsl_orders;
pub use mt5::{
    parse_local_mt5_loopback, parse_mt5_orders, parse_mt5_partial_levels, parse_mt5_positions,
    parse_mt5_protections, read_http_request, HttpReadError, Mt5BridgeState, ParsedHttpRequest,
};

use binance::{align_binance_futures_qty, place_binance_futures_close_tpsl};
use bitunix::{
    bitunix_base_url, bitunix_get_json, bitunix_post_json, bitunix_sign,
    strip_bitunix_kind_suffix,
};
use mt5::{
    dispatch_mt5_command_with_ack, ensure_mt5_loopback_listener, extract_mt5_ea_version,
    fetch_mt5_candles_from_cache, fetch_mt5_history_from_cache, is_local_mt5_loopback,
    next_mt5_cmd_id, resolve_mt5_account_snapshot, wait_for_mt5_heartbeat,
    DEFAULT_MT5_BRIDGE_PORT,
};

use crate::db::DbState;
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::sync::atomic::{AtomicU64, Ordering};
use tauri::{AppHandle, State};

pub(crate) static NONCE_COUNTER: AtomicU64 = AtomicU64::new(1);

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

pub(crate) fn pick_json_string(obj: &serde_json::Value, keys: &[&str]) -> String {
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

pub(crate) fn pick_json_f64(obj: &serde_json::Value, keys: &[&str]) -> Option<f64> {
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

pub(crate) fn parse_leverage_opt(obj: &serde_json::Value) -> Option<u32> {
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

pub(crate) fn normalize_position_side(raw: &str) -> String {
    match raw.trim().to_ascii_uppercase().as_str() {
        "SELL" | "SHORT" | "1" => "SHORT".to_string(),
        _ => "LONG".to_string(),
    }
}

pub(crate) fn normalize_order_side(raw: &str) -> String {
    match raw.trim().to_ascii_uppercase().as_str() {
        "SELL" | "SHORT" | "1" => "SELL".to_string(),
        _ => "BUY".to_string(),
    }
}

pub(crate) fn pick_json_bool(obj: &serde_json::Value, keys: &[&str]) -> bool {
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

pub(crate) fn compute_partial_pct(qty: f64, pos_size: f64) -> f64 {
    if pos_size <= 0.0 || qty <= 0.0 {
        return 0.0;
    }
    let pct = ((qty / pos_size) * 100.0).min(100.0);
    (pct * 100.0).round() / 100.0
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

#[derive(Debug, Clone)]
pub(crate) struct StoredBrokerRow {
    pub(crate) market_mode: String,
    pub(crate) api_key: String,
    pub(crate) api_secret_plain: String,
    pub(crate) endpoint_url: String,
    pub(crate) is_verified: bool,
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

pub(crate) fn sha256_hex(input: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(input.as_bytes());
    hex::encode(hasher.finalize())
}


pub(crate) fn load_stored_broker(conn: &Connection, broker_id: &str) -> Result<StoredBrokerRow, String> {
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

pub(crate) fn clean_exchange_symbol(raw: &str) -> String {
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

pub(crate) fn format_clean_num(val: f64) -> String {
    let s = format!("{:.8}", val);
    let trimmed = s.trim_end_matches('0').trim_end_matches('.');
    if trimmed.is_empty() || trimmed == "-0" {
        "0".to_string()
    } else {
        trimmed.to_string()
    }
}

pub(crate) fn http_client_10s() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| e.to_string())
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

