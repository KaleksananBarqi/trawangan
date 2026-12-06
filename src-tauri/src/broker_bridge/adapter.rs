// Seam internal BrokerAdapter, profil kapabilitas BrokerCapabilities, serta gerbang prasyarat terpusat.

use super::binance::BinanceAdapter;
use super::bitunix::BitunixAdapter;
use super::mt5::{Mt5BridgeState, Mt5LoopbackAdapter};
use super::{
    http_client_10s, load_stored_broker, BrokerAccountSummary, BrokerOpenOrderItem,
    BrokerPartialTpSlItem, BrokerPositionItem, BrokerTradeHistoryItem, CancelPartialTpSlInput,
    ManualOrderResponse, ModifyPartialTpSlPriceInput, StoredBrokerRow, UpsertPartialTpSlInput,
};
use crate::db::DbState;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::future::Future;
use std::pin::Pin;

pub(crate) type BoxFuture<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

pub(crate) type BrokerAccountState = (
    BrokerAccountSummary,
    Vec<BrokerPositionItem>,
    Vec<BrokerOpenOrderItem>,
);

/// Deklarasi kemampuan tiap adapter broker agar perintah Tauri tidak menebak perilaku via `match broker_id`.
#[allow(dead_code)] // Akan dikonsumsi oleh command eksekusi Wave 2 (#279–#282).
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
    #[allow(dead_code)]
    fn capabilities(&self) -> BrokerCapabilities;
    fn verify_connection(&self) -> BoxFuture<'_, Result<BrokerAccountSummary, String>>;
    fn get_account_state(&self) -> BoxFuture<'_, Result<BrokerAccountState, String>>;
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

/// Menyediakan `reqwest::Client` bersama tanpa duplikasi `Client::builder()` di perintah Tauri.
pub(crate) fn shared_http_client() -> Result<reqwest::Client, String> {
    http_client_10s()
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
    mt5_state: &Mt5BridgeState,
    broker_id: &str,
    require_verified: bool,
) -> Result<ResolvedBrokerAdapter, String> {
    let cfg = load_stored_broker(conn, broker_id)?;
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
    prepare_adapter_from_conn(&conn, mt5_state, broker_id, true)
}

/// Varian gerbang untuk alur verifikasi koneksi sebelum `is_verified` ditandai aktif.
pub(crate) fn prepare_unverified_adapter(
    db: &DbState,
    mt5_state: &Mt5BridgeState,
    broker_id: &str,
) -> Result<ResolvedBrokerAdapter, String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    prepare_adapter_from_conn(&conn, mt5_state, broker_id, false)
}
