// Helper & adapter untuk konektor Binance (Spot & USDⓈ-M Futures) via HMAC-SHA256.

use super::adapter::{
    opposite_close_side, unsupported_close_position_error, BoxFuture, BrokerAccountState,
    BrokerAdapter, BrokerCapabilities,
};
use super::{
    align_qty_to_step, clean_exchange_symbol, compute_partial_pct, hmac_sha256_hex,
    BrokerAccountSummary, BrokerOpenOrderItem, BrokerPartialTpSlItem, BrokerPositionItem,
    ManualOrderResponse, StoredBrokerRow,
};

const DEFAULT_BINANCE_SPOT_BASE: &str = "https://api.binance.com";
const DEFAULT_BINANCE_FUTURES_BASE: &str = "https://fapi.binance.com";

pub struct BinanceAdapter {
    client: reqwest::Client,
    cfg: StoredBrokerRow,
    spot_base_url: String,
    futures_base_url: String,
    is_spot: bool,
}

impl BinanceAdapter {
    pub fn new(client: reqwest::Client, cfg: StoredBrokerRow) -> Self {
        let is_spot = cfg.market_mode == "spot";
        let trimmed = cfg.endpoint_url.trim().trim_end_matches('/');
        // `save_broker_credentials` menyimpan `https://fapi.binance.com` sebagai default generik;
        // abaikan default produksi tersebut agar mode Spot tetap memakai `api.binance.com`,
        // sambil tetap mengizinkan override URL kustom/mock untuk pengujian.
        let is_custom = !trimmed.is_empty()
            && !trimmed.eq_ignore_ascii_case(DEFAULT_BINANCE_FUTURES_BASE)
            && !trimmed.eq_ignore_ascii_case(DEFAULT_BINANCE_SPOT_BASE);
        let spot_base_url = if is_custom {
            trimmed.to_string()
        } else {
            DEFAULT_BINANCE_SPOT_BASE.to_string()
        };
        let futures_base_url = if is_custom {
            trimmed.to_string()
        } else {
            DEFAULT_BINANCE_FUTURES_BASE.to_string()
        };
        Self {
            client,
            cfg,
            spot_base_url,
            futures_base_url,
            is_spot,
        }
    }

    #[cfg(test)]
    pub fn with_base_urls(
        client: reqwest::Client,
        cfg: StoredBrokerRow,
        spot_base_url: impl Into<String>,
        futures_base_url: impl Into<String>,
    ) -> Self {
        let is_spot = cfg.market_mode == "spot";
        Self {
            client,
            cfg,
            spot_base_url: spot_base_url.into().trim_end_matches('/').to_string(),
            futures_base_url: futures_base_url.into().trim_end_matches('/').to_string(),
            is_spot,
        }
    }

    fn active_base_url(&self) -> &str {
        if self.is_spot {
            &self.spot_base_url
        } else {
            &self.futures_base_url
        }
    }

    fn ensure_credentials(&self) -> Result<(), String> {
        if self.cfg.api_key.is_empty() || self.cfg.api_secret_plain.is_empty() {
            return Err("API Key dan Secret Binance wajib diisi.".to_string());
        }
        Ok(())
    }

    async fn signed_request_json(
        &self,
        method: reqwest::Method,
        path: &str,
        extra_query: Option<&str>,
        err_prefix: &str,
        fallback_msg: &str,
    ) -> Result<serde_json::Value, String> {
        self.ensure_credentials()?;
        let ts = chrono::Utc::now().timestamp_millis();
        let query = match extra_query {
            Some(extra) if !extra.is_empty() => {
                format!("{}&timestamp={}&recvWindow=5000", extra, ts)
            }
            _ => format!("timestamp={}&recvWindow=5000", ts),
        };
        let sig = hmac_sha256_hex(&self.cfg.api_secret_plain, &query);
        let url = format!("{}{}?{}&signature={}", self.active_base_url(), path, query, sig);
        let resp = self
            .client
            .request(method, &url)
            .header("X-MBX-APIKEY", &self.cfg.api_key)
            .send()
            .await
            .map_err(|e| format!("Gagal menghubungi Binance: {}", e))?;

        let status = resp.status();
        let json: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
        if !status.is_success() {
            let msg = json
                .get("msg")
                .and_then(|v| v.as_str())
                .unwrap_or(fallback_msg);
            return Err(format!("{}: {}", err_prefix, msg));
        }
        Ok(json)
    }

    async fn signed_get_json(&self, path: &str, extra_query: Option<&str>) -> Result<serde_json::Value, String> {
        self.signed_request_json(
            reqwest::Method::GET,
            path,
            extra_query,
            "Binance API Error",
            "Koneksi Binance ditolak",
        )
        .await
    }

    async fn signed_post_json(
        &self,
        path: &str,
        extra_query: Option<&str>,
        err_prefix: &str,
        fallback_msg: &str,
    ) -> Result<serde_json::Value, String> {
        self.signed_request_json(reqwest::Method::POST, path, extra_query, err_prefix, fallback_msg)
            .await
    }

    async fn fetch_account_summary(&self) -> Result<BrokerAccountSummary, String> {
        let path = if self.is_spot {
            "/api/v3/account"
        } else {
            "/fapi/v2/account"
        };
        let json = self.signed_get_json(path, None).await?;
        if self.is_spot {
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
}

impl BrokerAdapter for BinanceAdapter {
    fn capabilities(&self) -> BrokerCapabilities {
        if self.is_spot {
            BrokerCapabilities {
                supports_entry_sl_tp: false,
                supports_close_position: false,
                close_requires_volume: false,
                supports_modify_position_tpsl: false,
                supports_modify_pending_order: true,
                supports_partial_tpsl: false,
                supports_trade_history: false,
            }
        } else {
            BrokerCapabilities {
                supports_entry_sl_tp: false,
                supports_close_position: true,
                close_requires_volume: true,
                supports_modify_position_tpsl: true,
                supports_modify_pending_order: true,
                supports_partial_tpsl: true,
                supports_trade_history: true,
            }
        }
    }

    fn verify_connection(&self) -> BoxFuture<'_, Result<BrokerAccountSummary, String>> {
        Box::pin(async move { self.fetch_account_summary().await })
    }

    fn get_account_state(&self) -> BoxFuture<'_, Result<BrokerAccountState, String>> {
        Box::pin(async move {
            let summary = self.fetch_account_summary().await?;
            if self.is_spot {
                return Ok((summary, Vec::new(), Vec::new()));
            }

            let mut positions = Vec::new();
            let mut open_orders = Vec::new();

            if let Ok(serde_json::Value::Array(arr)) =
                self.signed_get_json("/fapi/v2/positionRisk", None).await
            {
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
                        let side = if amt > 0.0 { "LONG" } else { "SHORT" };
                        positions.push(BrokerPositionItem {
                            id: format!("{}:{}", sym, side),
                            symbol: sym,
                            side: side.to_string(),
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

            if let Ok(serde_json::Value::Array(arr)) =
                self.signed_get_json("/fapi/v1/openOrders", None).await
            {
                for o in arr {
                    let otype = o
                        .get("type")
                        .and_then(|v| v.as_str())
                        .unwrap_or("LIMIT")
                        .to_string();
                    let side = o
                        .get("side")
                        .and_then(|v| v.as_str())
                        .unwrap_or("BUY")
                        .to_string();
                    let sym = o
                        .get("symbol")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string();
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
                    let close_pos = o
                        .get("closePosition")
                        .and_then(|v| v.as_bool())
                        .unwrap_or(false);
                    let reduce_only = o
                        .get("reduceOnly")
                        .and_then(|v| v.as_bool())
                        .unwrap_or(false);
                    if close_pos
                        && (otype == "STOP_MARKET" || otype == "TAKE_PROFIT_MARKET")
                        && price_val > 0.0
                    {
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
                    if reduce_only
                        && !close_pos
                        && (otype == "STOP_MARKET" || otype == "TAKE_PROFIT_MARKET")
                    {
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

            Ok((summary, positions, open_orders))
        })
    }

    fn close_position<'a>(
        &'a self,
        symbol: &'a str,
        position_id: &'a str,
        side: &'a str,
        volume: Option<f64>,
    ) -> BoxFuture<'a, Result<ManualOrderResponse, String>> {
        Box::pin(async move {
            // Tolak eksplisit sebelum membuat query agar mode Spot tidak pernah jatuh ke error generik.
            if !self.capabilities().supports_close_position {
                return Err(unsupported_close_position_error("mode Binance Spot"));
            }
            let close_vol = volume.filter(|v| v.is_finite() && *v > 0.0).unwrap_or(0.0);
            if close_vol <= 0.0 {
                return Err("Volume penutupan posisi wajib lebih besar dari 0.".to_string());
            }

            let sym = clean_exchange_symbol(symbol);
            let close_side = opposite_close_side(side);
            let query = format!(
                "symbol={}&side={}&type=MARKET&quantity={}&reduceOnly=true",
                sym, close_side, close_vol
            );
            let json = self
                .signed_post_json("/fapi/v1/order", Some(&query), "Binance Close Error", "Close gagal")
                .await?;
            let oid = json
                .get("orderId")
                .map(|v| v.to_string().trim_matches('"').to_string())
                .unwrap_or_else(|| position_id.to_string());
            Ok(ManualOrderResponse {
                success: true,
                order_id: oid,
                message: format!("Posisi {} ditutup ({} {}).", sym, close_vol, close_side),
            })
        })
    }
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
            kind: if otype == "STOP_MARKET" {
                "SL".to_string()
            } else {
                "TP".to_string()
            },
            trigger_price: stop_price,
            quantity: qty,
            percentage: compute_partial_pct(qty, pos.size),
            bep_after_hit: false,
            status: "ACTIVE".to_string(),
        });
    }
    out
}

pub(crate) async fn place_binance_futures_close_tpsl(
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
        let msg = json
            .get("msg")
            .and_then(|v| v.as_str())
            .unwrap_or("Gagal memasang SL/TP Binance");
        return Err(format!("Binance TPSL Error: {}", msg));
    }
    Ok(())
}

pub(crate) async fn align_binance_futures_qty(
    client: &reqwest::Client,
    sym: &str,
    raw_qty: f64,
) -> f64 {
    if let Ok(resp) = client
        .get(format!("https://fapi.binance.com/fapi/v1/exchangeInfo?symbol={}", sym))
        .send()
        .await
    {
        if let Ok(json) = resp.json::<serde_json::Value>().await {
            if let Some(symbols) = json.get("symbols").and_then(|v| v.as_array()) {
                if let Some(info) = symbols
                    .iter()
                    .find(|s| s.get("symbol").and_then(|v| v.as_str()) == Some(sym))
                {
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
