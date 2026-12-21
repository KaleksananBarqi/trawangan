// Seam internal BrokerAdapter, profil kapabilitas BrokerCapabilities, serta gerbang prasyarat terpusat.

use super::binance::{BinanceAdapter, DEFAULT_BINANCE_FUTURES_BASE};
use super::bitunix::{BitunixAdapter, DEFAULT_BITUNIX_BASE};
use super::mt5::{Mt5BridgeState, Mt5LoopbackAdapter, DEFAULT_MT5_LOOPBACK_ENDPOINT};
use super::{
    load_stored_broker, BrokerAccountSummary, BrokerOpenOrderItem, BrokerPartialTpSlItem,
    BrokerPositionItem, BrokerTradeHistoryItem, CancelPartialTpSlInput, CloseAllPositionReport,
    CloseAllResult, ManualOrderRequest, ManualOrderResponse, ModifyPartialTpSlPriceInput,
    ModifyPendingOrderInput, StoredBrokerRow, UpsertPartialTpSlInput,
};
use crate::db::DbState;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::future::Future;
use std::path::Path;
use std::pin::Pin;

pub(crate) type BoxFuture<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

pub(crate) type BrokerAccountState = (
    BrokerAccountSummary,
    Vec<BrokerPositionItem>,
    Vec<BrokerOpenOrderItem>,
);

/// Deklarasi kemampuan tiap adapter broker agar perintah Tauri tidak menebak perilaku via `match broker_id`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct BrokerCapabilities {
    pub supports_entry_sl_tp: bool,
    pub supports_close_position: bool,
    pub close_requires_volume: bool,
    pub supports_modify_position_tpsl: bool,
    pub supports_modify_pending_order: bool,
    pub supports_partial_tpsl: bool,
    pub supports_trade_history: bool,
}

/// Kontrak internal seragam untuk seluruh konektor broker (Binance, Bitunix, dan Local MT5 Bridge).
pub trait BrokerAdapter: Send + Sync {
    fn capabilities(&self) -> BrokerCapabilities;
    fn verify_connection(&self) -> BoxFuture<'_, Result<BrokerAccountSummary, String>>;
    fn get_account_state(&self) -> BoxFuture<'_, Result<BrokerAccountState, String>>;
    fn place_order<'a>(
        &'a self,
        req: &'a ManualOrderRequest,
    ) -> BoxFuture<'a, Result<ManualOrderResponse, String>>;
    fn cancel_order<'a>(
        &'a self,
        symbol: &'a str,
        order_id: &'a str,
    ) -> BoxFuture<'a, Result<String, String>>;
    fn close_position<'a>(
        &'a self,
        symbol: &'a str,
        position_id: &'a str,
        side: &'a str,
        volume: Option<f64>,
    ) -> BoxFuture<'a, Result<ManualOrderResponse, String>>;
    fn modify_position_tpsl(
        &self,
        symbol: &str,
        position_id: &str,
        sl: Option<f64>,
        tp: Option<f64>,
    ) -> BoxFuture<'_, Result<ManualOrderResponse, String>>;
    fn modify_pending_order(
        &self,
        input: &ModifyPendingOrderInput,
    ) -> BoxFuture<'_, Result<ManualOrderResponse, String>>;
    fn get_partial_tpsl(&self) -> BoxFuture<'_, Result<Vec<BrokerPartialTpSlItem>, String>>;
    fn upsert_partial_tpsl<'a>(
        &'a self,
        input: &'a UpsertPartialTpSlInput,
    ) -> BoxFuture<'a, Result<ManualOrderResponse, String>>;
    fn modify_partial_tpsl_price<'a>(
        &'a self,
        input: &'a ModifyPartialTpSlPriceInput,
    ) -> BoxFuture<'a, Result<ManualOrderResponse, String>>;
    fn cancel_partial_tpsl<'a>(
        &'a self,
        input: &'a CancelPartialTpSlInput,
    ) -> BoxFuture<'a, Result<ManualOrderResponse, String>>;
    fn get_trade_history(
        &self,
        days: u32,
    ) -> BoxFuture<'_, Result<Vec<BrokerTradeHistoryItem>, String>>;
}

/// Validasi dasar permintaan order manual lintas broker agar tidak terduplikasi di tiap adapter.
pub(crate) fn validate_manual_order_request(
    req: &ManualOrderRequest,
) -> Result<(String, String, Option<f64>), String> {
    if !req.quantity.is_finite() || req.quantity <= 0.0 {
        return Err("Quantity / Lot wajib lebih besar dari 0.".to_string());
    }
    let side = req.side.trim().to_uppercase();
    let order_type = req.order_type.trim().to_uppercase();
    let valid_price = req.price.filter(|p| p.is_finite() && *p > 0.0);
    if order_type == "LIMIT" && valid_price.is_none() {
        return Err("Harga LIMIT wajib lebih besar dari 0.".to_string());
    }
    Ok((side, order_type, valid_price))
}

/// Konversi bersama dari input modifikasi harga Partial TP/SL menjadi payload upsert dengan `level_id` terisi.
impl From<&ModifyPartialTpSlPriceInput> for UpsertPartialTpSlInput {
    fn from(input: &ModifyPartialTpSlPriceInput) -> Self {
        Self {
            broker_id: input.broker_id.clone(),
            position_id: input.position_id.clone(),
            symbol: input.symbol.clone(),
            side: input.side.clone(),
            kind: input.kind.clone(),
            level_id: Some(input.level_id.clone()),
            trigger_price: input.trigger_price,
            quantity: input.quantity,
            percentage: input.percentage,
            bep_after_hit: input.bep_after_hit,
        }
    }
}

/// Memvalidasi harga order baru (`> 0.0`) terpusat sekali sebelum mendelegasikan ke adapter.
pub(crate) async fn modify_pending_order_with_adapter<A: BrokerAdapter>(
    adapter: &A,
    input: &ModifyPendingOrderInput,
) -> Result<ManualOrderResponse, String> {
    if !input.price.is_finite() || input.price <= 0.0 {
        return Err("Harga order baru wajib lebih besar dari 0.".to_string());
    }
    adapter.modify_pending_order(input).await
}

/// Memvalidasi angka input Partial TP/SL (`> 0.0`) terpusat sekali sebelum mendelegasikan ke adapter.
pub(crate) async fn upsert_partial_tpsl_with_adapter<A: BrokerAdapter>(
    adapter: &A,
    input: &UpsertPartialTpSlInput,
) -> Result<ManualOrderResponse, String> {
    if !input.trigger_price.is_finite()
        || input.trigger_price <= 0.0
        || !input.quantity.is_finite()
        || input.quantity <= 0.0
        || !input.percentage.is_finite()
        || input.percentage <= 0.0
    {
        return Err(
            "Harga, jumlah, dan persentase Partial TP/SL wajib lebih besar dari 0.".to_string(),
        );
    }
    adapter.upsert_partial_tpsl(input).await
}

/// Memvalidasi harga target baru Partial TP/SL (`> 0.0`) terpusat sekali sebelum mendelegasikan ke adapter.
pub(crate) async fn modify_partial_tpsl_price_with_adapter<A: BrokerAdapter>(
    adapter: &A,
    input: &ModifyPartialTpSlPriceInput,
) -> Result<ManualOrderResponse, String> {
    if !input.trigger_price.is_finite() || input.trigger_price <= 0.0 {
        return Err("Harga target baru wajib lebih besar dari 0.".to_string());
    }
    adapter.modify_partial_tpsl_price(input).await
}

/// Enum dispatch agar pemanggil di lapisan command Tauri tidak membutuhkan alokasi trait object.
pub enum ResolvedBrokerAdapter {
    Binance(BinanceAdapter),
    Bitunix(BitunixAdapter),
    Mt5(Mt5LoopbackAdapter),
}

impl BrokerAdapter for ResolvedBrokerAdapter {
    fn capabilities(&self) -> BrokerCapabilities {
        match self {
            Self::Binance(a) => a.capabilities(),
            Self::Bitunix(a) => a.capabilities(),
            Self::Mt5(a) => a.capabilities(),
        }
    }

    fn verify_connection(&self) -> BoxFuture<'_, Result<BrokerAccountSummary, String>> {
        match self {
            Self::Binance(a) => a.verify_connection(),
            Self::Bitunix(a) => a.verify_connection(),
            Self::Mt5(a) => a.verify_connection(),
        }
    }

    fn get_account_state(&self) -> BoxFuture<'_, Result<BrokerAccountState, String>> {
        match self {
            Self::Binance(a) => a.get_account_state(),
            Self::Bitunix(a) => a.get_account_state(),
            Self::Mt5(a) => a.get_account_state(),
        }
    }

    fn place_order<'a>(
        &'a self,
        req: &'a ManualOrderRequest,
    ) -> BoxFuture<'a, Result<ManualOrderResponse, String>> {
        match self {
            Self::Binance(a) => a.place_order(req),
            Self::Bitunix(a) => a.place_order(req),
            Self::Mt5(a) => a.place_order(req),
        }
    }

    fn cancel_order<'a>(
        &'a self,
        symbol: &'a str,
        order_id: &'a str,
    ) -> BoxFuture<'a, Result<String, String>> {
        match self {
            Self::Binance(a) => a.cancel_order(symbol, order_id),
            Self::Bitunix(a) => a.cancel_order(symbol, order_id),
            Self::Mt5(a) => a.cancel_order(symbol, order_id),
        }
    }

    fn close_position<'a>(
        &'a self,
        symbol: &'a str,
        position_id: &'a str,
        side: &'a str,
        volume: Option<f64>,
    ) -> BoxFuture<'a, Result<ManualOrderResponse, String>> {
        match self {
            Self::Binance(a) => a.close_position(symbol, position_id, side, volume),
            Self::Bitunix(a) => a.close_position(symbol, position_id, side, volume),
            Self::Mt5(a) => a.close_position(symbol, position_id, side, volume),
        }
    }

    fn modify_position_tpsl(
        &self,
        symbol: &str,
        position_id: &str,
        sl: Option<f64>,
        tp: Option<f64>,
    ) -> BoxFuture<'_, Result<ManualOrderResponse, String>> {
        match self {
            Self::Binance(a) => a.modify_position_tpsl(symbol, position_id, sl, tp),
            Self::Bitunix(a) => a.modify_position_tpsl(symbol, position_id, sl, tp),
            Self::Mt5(a) => a.modify_position_tpsl(symbol, position_id, sl, tp),
        }
    }

    fn modify_pending_order(
        &self,
        input: &ModifyPendingOrderInput,
    ) -> BoxFuture<'_, Result<ManualOrderResponse, String>> {
        match self {
            Self::Binance(a) => a.modify_pending_order(input),
            Self::Bitunix(a) => a.modify_pending_order(input),
            Self::Mt5(a) => a.modify_pending_order(input),
        }
    }

    fn get_partial_tpsl(&self) -> BoxFuture<'_, Result<Vec<BrokerPartialTpSlItem>, String>> {
        match self {
            Self::Binance(a) => a.get_partial_tpsl(),
            Self::Bitunix(a) => a.get_partial_tpsl(),
            Self::Mt5(a) => a.get_partial_tpsl(),
        }
    }

    fn upsert_partial_tpsl<'a>(
        &'a self,
        input: &'a UpsertPartialTpSlInput,
    ) -> BoxFuture<'a, Result<ManualOrderResponse, String>> {
        match self {
            Self::Binance(a) => a.upsert_partial_tpsl(input),
            Self::Bitunix(a) => a.upsert_partial_tpsl(input),
            Self::Mt5(a) => a.upsert_partial_tpsl(input),
        }
    }

    fn modify_partial_tpsl_price<'a>(
        &'a self,
        input: &'a ModifyPartialTpSlPriceInput,
    ) -> BoxFuture<'a, Result<ManualOrderResponse, String>> {
        match self {
            Self::Binance(a) => a.modify_partial_tpsl_price(input),
            Self::Bitunix(a) => a.modify_partial_tpsl_price(input),
            Self::Mt5(a) => a.modify_partial_tpsl_price(input),
        }
    }

    fn cancel_partial_tpsl<'a>(
        &'a self,
        input: &'a CancelPartialTpSlInput,
    ) -> BoxFuture<'a, Result<ManualOrderResponse, String>> {
        match self {
            Self::Binance(a) => a.cancel_partial_tpsl(input),
            Self::Bitunix(a) => a.cancel_partial_tpsl(input),
            Self::Mt5(a) => a.cancel_partial_tpsl(input),
        }
    }

    fn get_trade_history(
        &self,
        days: u32,
    ) -> BoxFuture<'_, Result<Vec<BrokerTradeHistoryItem>, String>> {
        match self {
            Self::Binance(a) => a.get_trade_history(days),
            Self::Bitunix(a) => a.get_trade_history(days),
            Self::Mt5(a) => a.get_trade_history(days),
        }
    }
}

/// Menentukan sisi order penutup berlawanan dengan arah posisi terbuka.
pub(crate) fn opposite_close_side(side: &str) -> &'static str {
    if side.trim().eq_ignore_ascii_case("LONG") || side.trim().eq_ignore_ascii_case("BUY") {
        "SELL"
    } else {
        "BUY"
    }
}

/// Pesan error kapabilitas eksplisit ketika broker/mode aktif tidak mendukung penutupan posisi langsung.
pub(crate) fn unsupported_close_position_error(detail: &str) -> String {
    format!(
        "Penutupan posisi satu-klik tidak didukung ({}); gunakan order berlawanan atau terminal broker.",
        detail
    )
}

/// Menutup seluruh posisi terbuka melalui kontrak `BrokerAdapter` dan profil `BrokerCapabilities`
/// tanpa percabangan `broker_id`.
pub(crate) async fn close_all_positions_with_adapter<A: BrokerAdapter>(
    adapter: &A,
) -> Result<CloseAllResult, String> {
    let caps = adapter.capabilities();
    if !caps.supports_close_position {
        return Err(unsupported_close_position_error(
            "mode/broker aktif tidak mendukung penutupan posisi langsung",
        ));
    }

    let (_, positions, _) = adapter.get_account_state().await?;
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
        // Semantik penuh vs wajib-volume dikendalikan oleh profil kapabilitas, bukan `broker_id`.
        let vol = if caps.close_requires_volume {
            Some(pos.size)
        } else {
            None
        };
        match adapter
            .close_position(&pos.symbol, &pos.id, &pos.side, vol)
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

/// Menyediakan `reqwest::Client` bersama dengan timeout 10 detik tanpa duplikasi builder di perintah Tauri.
pub(crate) fn shared_http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| e.to_string())
}

/// Mengembalikan endpoint bawaan untuk konfigurasi DB berdasarkan definisi masing-masing adapter.
pub(crate) fn default_broker_endpoint(broker_id: &str) -> &'static str {
    match broker_id {
        "mt5" => DEFAULT_MT5_LOOPBACK_ENDPOINT,
        "bitunix" => DEFAULT_BITUNIX_BASE,
        _ => DEFAULT_BINANCE_FUTURES_BASE,
    }
}

/// Hook persiapan bridge lokal ketika kredensial broker disimpan (mis. listener loopback MT5).
pub(crate) fn prepare_bridge_on_credential_save(
    broker_id: &str,
    mt5_state: &Mt5BridgeState,
    plain_secret: &str,
    endpoint: &str,
) {
    if broker_id == "mt5" {
        Mt5LoopbackAdapter::start_loopback_if_applicable(mt5_state, plain_secret, endpoint);
    }
}

pub(crate) fn resolve_broker_adapter(
    broker_id: &str,
    cfg: StoredBrokerRow,
    client: reqwest::Client,
    mt5_state: Mt5BridgeState,
) -> Result<ResolvedBrokerAdapter, String> {
    match broker_id {
        "binance" => Ok(ResolvedBrokerAdapter::Binance(BinanceAdapter::new(client, cfg))),
        "bitunix" => Ok(ResolvedBrokerAdapter::Bitunix(BitunixAdapter::new(client, cfg))),
        "mt5" => Ok(ResolvedBrokerAdapter::Mt5(Mt5LoopbackAdapter::new(
            client, cfg, mt5_state,
        ))),
        _ => Err(format!("Broker '{}' tidak dikenal.", broker_id)),
    }
}

/// Gerbang prasyarat terpusat berbasis koneksi SQLite (memudahkan pengujian unit tanpa `AppHandle`).
pub(crate) fn prepare_adapter_from_conn(
    conn: &Connection,
    vault_dir: &Path,
    mt5_state: &Mt5BridgeState,
    broker_id: &str,
    require_verified: bool,
) -> Result<ResolvedBrokerAdapter, String> {
    let cfg = load_stored_broker(conn, vault_dir, broker_id)?;
    if require_verified && !cfg.is_verified {
        return Err(
            "Broker belum terverifikasi. Jalankan 'Tes Koneksi & Verifikasi' di Pengaturan terlebih dahulu."
                .to_string(),
        );
    }
    let client = shared_http_client()?;
    resolve_broker_adapter(broker_id, cfg, client, mt5_state.clone())
}

/// Gerbang prasyarat terpusat untuk perintah pasca-verifikasi (wajib `is_verified = true`).
pub(crate) fn prepare_verified_adapter(
    db: &DbState,
    mt5_state: &Mt5BridgeState,
    broker_id: &str,
) -> Result<ResolvedBrokerAdapter, String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    prepare_adapter_from_conn(&conn, &db.app_data_dir, mt5_state, broker_id, true)
}

/// Varian gerbang untuk alur verifikasi koneksi sebelum `is_verified` ditandai aktif.
pub(crate) fn prepare_unverified_adapter(
    db: &DbState,
    mt5_state: &Mt5BridgeState,
    broker_id: &str,
) -> Result<ResolvedBrokerAdapter, String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    prepare_adapter_from_conn(&conn, &db.app_data_dir, mt5_state, broker_id, false)
}
