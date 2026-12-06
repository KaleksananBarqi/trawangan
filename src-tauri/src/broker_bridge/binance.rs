// Helper & adapter untuk konektor Binance (Spot & USDⓈ-M Futures) via HMAC-SHA256.

use super::adapter::{
    opposite_close_side, unsupported_close_position_error, validate_manual_order_request, BoxFuture,
    BrokerAccountState, BrokerAdapter, BrokerCapabilities,
};
use super::{
    align_qty_to_step, clean_exchange_symbol, compute_partial_pct, format_clean_num,
    hmac_sha256_hex, pick_json_f64, pick_json_string, BrokerAccountSummary, BrokerOpenOrderItem,
    BrokerPartialTpSlItem, BrokerPositionItem, BrokerTradeHistoryItem, CancelPartialTpSlInput,
    ManualOrderRequest, ManualOrderResponse, ModifyPartialTpSlPriceInput, ModifyPendingOrderInput,
    StoredBrokerRow, UpsertPartialTpSlInput,
};

const DEFAULT_BINANCE_SPOT_BASE: &str = "https://api.binance.com";
pub(crate) const DEFAULT_BINANCE_FUTURES_BASE: &str = "https://fapi.binance.com";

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

    async fn signed_request_raw(
        &self,
        method: reqwest::Method,
        path: &str,
        extra_query: Option<&str>,
    ) -> Result<(reqwest::StatusCode, String), String> {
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
        let body = resp.text().await.map_err(|e| e.to_string())?;
        Ok((status, body))
    }

    async fn signed_request_json(
        &self,
        method: reqwest::Method,
        path: &str,
        extra_query: Option<&str>,
        err_prefix: &str,
        fallback_msg: &str,
    ) -> Result<serde_json::Value, String> {
        let (status, body) = self.signed_request_raw(method, path, extra_query).await?;
        let json: serde_json::Value = serde_json::from_str(&body).map_err(|e| e.to_string())?;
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

    async fn place_futures_close_tpsl(
        &self,
        sym: &str,
        close_side: &str,
        order_type: &str,
        stop_price: f64,
    ) -> Result<(), String> {
        let q = format!(
            "symbol={}&side={}&type={}&stopPrice={}&closePosition=true&workingType=MARK_PRICE",
            sym, close_side, order_type, stop_price
        );
        let (status, body) = self
            .signed_request_raw(reqwest::Method::POST, "/fapi/v1/order", Some(&q))
            .await?;
        let json: serde_json::Value = serde_json::from_str(&body).map_err(|e| e.to_string())?;
        if !status.is_success() {
            let msg = json
                .get("msg")
                .and_then(|v| v.as_str())
                .unwrap_or("Gagal memasang SL/TP Binance");
            return Err(format!("Binance TPSL Error: {}", msg));
        }
        Ok(())
    }

    async fn fetch_futures_positions(&self) -> Vec<BrokerPositionItem> {
        let mut positions = Vec::new();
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
        positions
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

            let mut positions = self.fetch_futures_positions().await;
            let mut open_orders = Vec::new();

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

    fn place_order<'a>(
        &'a self,
        req: &'a ManualOrderRequest,
    ) -> BoxFuture<'a, Result<ManualOrderResponse, String>> {
        Box::pin(async move {
            self.ensure_credentials()?;
            let (side, order_type, valid_price) = validate_manual_order_request(req)?;

            // Tutup celah bug silent drop: tolak eksplisit bila SL/TP diisi karena Binance entry belum memasang SL/TP atomik.
            let has_sl = req.stop_loss.is_some_and(|v| v.is_finite() && v > 0.0);
            let has_tp = req.take_profit.is_some_and(|v| v.is_finite() && v > 0.0);
            if !self.capabilities().supports_entry_sl_tp && (has_sl || has_tp) {
                return Err(
                    "Binance belum mendukung pemasangan Stop Loss / Take Profit langsung saat penempatan order awal. Kosongkan SL/TP saat entry lalu atur SL/TP setelah posisi terbuka."
                        .to_string(),
                );
            }

            let sym = clean_exchange_symbol(&req.symbol);
            if !self.is_spot {
                if let Some(lev) = req.leverage {
                    if (1..=125).contains(&lev) {
                        let q_lev = format!("symbol={}&leverage={}", sym, lev);
                        let _ = self
                            .signed_request_raw(
                                reqwest::Method::POST,
                                "/fapi/v1/leverage",
                                Some(&q_lev),
                            )
                            .await;
                    }
                }
            }

            let mut params_vec = vec![
                format!("symbol={}", sym),
                format!("side={}", side),
                format!("type={}", order_type),
                format!("quantity={}", req.quantity),
            ];
            if order_type == "LIMIT" {
                if let Some(p) = valid_price {
                    params_vec.push("timeInForce=GTC".to_string());
                    params_vec.push(format!("price={}", p));
                }
            }

            let path = if self.is_spot {
                "/api/v3/order"
            } else {
                "/fapi/v1/order"
            };
            let query = params_vec.join("&");
            let (status, body) = self
                .signed_request_raw(reqwest::Method::POST, path, Some(&query))
                .await
                .map_err(|e| format!("Gagal mengirim order ke Binance: {}", e))?;

            let json: serde_json::Value = serde_json::from_str(&body).map_err(|e| e.to_string())?;
            if !status.is_success() {
                let msg = json
                    .get("msg")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Order ditolak Binance");
                return Err(format!("Binance Order Error: {}", msg));
            }
            let order_id = json
                .get("orderId")
                .map(|v| v.to_string().trim_matches('"').to_string())
                .unwrap_or_else(|| "OK".to_string());

            Ok(ManualOrderResponse {
                success: true,
                order_id: order_id.clone(),
                message: format!(
                    "Order {} {} {} berhasil dikirim ke Binance (ID: {}).",
                    side, order_type, sym, order_id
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
            self.ensure_credentials()?;
            let sym = clean_exchange_symbol(symbol);
            let q = format!("symbol={}&orderId={}", sym, order_id.trim());
            let path = if self.is_spot {
                "/api/v3/order"
            } else {
                "/fapi/v1/order"
            };
            let (status, body) = self
                .signed_request_raw(reqwest::Method::DELETE, path, Some(&q))
                .await?;
            if !status.is_success() {
                let msg = serde_json::from_str::<serde_json::Value>(&body)
                    .ok()
                    .and_then(|j| j.get("msg").and_then(|v| v.as_str()).map(str::to_string))
                    .unwrap_or(body);
                return Err(format!("Gagal membatalkan order Binance: {}", msg));
            }
            Ok(format!("Order #{} dibatalkan.", order_id))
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

    fn modify_position_tpsl(
        &self,
        symbol: &str,
        position_id: &str,
        sl: Option<f64>,
        tp: Option<f64>,
    ) -> BoxFuture<'_, Result<ManualOrderResponse, String>> {
        let sym_raw = symbol.to_string();
        let pid = position_id.to_string();
        Box::pin(async move {
            if !self.capabilities().supports_modify_position_tpsl {
                return Err(
                    "Binance Spot tidak mendukung SL/TP terpasang pada posisi; gunakan pending order atau Futures."
                        .to_string(),
                );
            }
            self.ensure_credentials()?;
            let sym = clean_exchange_symbol(&sym_raw);
            let close_side = if pid.to_ascii_uppercase().ends_with(":SHORT") {
                "BUY"
            } else {
                "SELL"
            };
            let next_sl = sl.filter(|v| *v > 0.0).unwrap_or(0.0);
            let next_tp = tp.filter(|v| *v > 0.0).unwrap_or(0.0);

            // Batalkan order STOP_MARKET / TAKE_PROFIT_MARKET closePosition lama untuk simbol & sisi tutup terkait.
            let open_query = format!("symbol={}", sym);
            if let Ok(serde_json::Value::Array(arr)) =
                self.signed_get_json("/fapi/v1/openOrders", Some(&open_query)).await
            {
                for o in arr {
                    let otype = o.get("type").and_then(|v| v.as_str()).unwrap_or("");
                    let oside = o.get("side").and_then(|v| v.as_str()).unwrap_or("");
                    let close_pos = o.get("closePosition").and_then(|v| v.as_bool()).unwrap_or(false);
                    if close_pos
                        && oside == close_side
                        && (otype == "STOP_MARKET" || otype == "TAKE_PROFIT_MARKET")
                    {
                        let oid = o
                            .get("orderId")
                            .map(|v| v.to_string().trim_matches('"').to_string())
                            .unwrap_or_default();
                        if !oid.is_empty() {
                            let del_query = format!("symbol={}&orderId={}", sym, oid);
                            let _ = self
                                .signed_request_raw(
                                    reqwest::Method::DELETE,
                                    "/fapi/v1/order",
                                    Some(&del_query),
                                )
                                .await;
                        }
                    }
                }
            }

            if next_sl > 0.0 {
                self.place_futures_close_tpsl(&sym, close_side, "STOP_MARKET", next_sl)
                    .await?;
            }
            if next_tp > 0.0 {
                self.place_futures_close_tpsl(&sym, close_side, "TAKE_PROFIT_MARKET", next_tp)
                    .await?;
            }

            Ok(ManualOrderResponse {
                success: true,
                order_id: pid,
                message: format!(
                    "SL/TP posisi Binance {} diperbarui (SL: {}, TP: {}).",
                    sym, next_sl, next_tp
                ),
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
            self.ensure_credentials()?;
            let sym = clean_exchange_symbol(&input.symbol);
            let path = if self.is_spot {
                "/api/v3/order"
            } else {
                "/fapi/v1/order"
            };
            let next_sl = input.stop_loss.filter(|v| *v > 0.0).unwrap_or(0.0);
            let next_tp = input.take_profit.filter(|v| *v > 0.0).unwrap_or(0.0);

            let del_query = format!("symbol={}&orderId={}", sym, input.order_id.trim());
            let (del_status, del_body) = self
                .signed_request_raw(reqwest::Method::DELETE, path, Some(&del_query))
                .await?;
            if !del_status.is_success() {
                return Err(format!("Gagal membatalkan order lama Binance: {}", del_body));
            }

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
            let new_query = params_new.join("&");
            let (status, new_body) = self
                .signed_request_raw(reqwest::Method::POST, path, Some(&new_query))
                .await?;
            let json: serde_json::Value =
                serde_json::from_str(&new_body).map_err(|e| e.to_string())?;
            if !status.is_success() {
                let msg = json
                    .get("msg")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Gagal pasang ulang order Binance");
                return Err(format!("Binance Replace Error: {}", msg));
            }
            let new_id = json
                .get("orderId")
                .map(|v| v.to_string().trim_matches('"').to_string())
                .unwrap_or_else(|| input.order_id.clone());

            // Teruskan SL/TP Futures secara best-effort karena order utama pengganti sudah terpasang.
            if !self.is_spot && (next_sl > 0.0 || next_tp > 0.0) {
                let close_side = if side_upper == "BUY" { "SELL" } else { "BUY" };
                if next_sl > 0.0 {
                    let _ = self
                        .place_futures_close_tpsl(&sym, close_side, "STOP_MARKET", next_sl)
                        .await;
                }
                if next_tp > 0.0 {
                    let _ = self
                        .place_futures_close_tpsl(&sym, close_side, "TAKE_PROFIT_MARKET", next_tp)
                        .await;
                }
            }

            Ok(ManualOrderResponse {
                success: true,
                order_id: new_id.clone(),
                message: format!(
                    "Pending order Binance {} digeser ke {} (ID baru: {}).",
                    sym, input.price, new_id
                ),
            })
        })
    }

    fn get_partial_tpsl(&self) -> BoxFuture<'_, Result<Vec<BrokerPartialTpSlItem>, String>> {
        Box::pin(async move {
            if !self.capabilities().supports_partial_tpsl {
                return Ok(Vec::new());
            }
            let positions = self.fetch_futures_positions().await;
            if let Ok(serde_json::Value::Array(arr)) =
                self.signed_get_json("/fapi/v1/openOrders", None).await
            {
                return Ok(parse_binance_partial_tpsl_orders(&arr, &positions));
            }
            Ok(Vec::new())
        })
    }

    fn upsert_partial_tpsl<'a>(
        &'a self,
        input: &'a UpsertPartialTpSlInput,
    ) -> BoxFuture<'a, Result<ManualOrderResponse, String>> {
        Box::pin(async move {
            if !self.capabilities().supports_partial_tpsl {
                return Err("Binance Spot tidak mendukung Partial TP/SL pada posisi terbuka.".to_string());
            }
            if input.trigger_price <= 0.0 || input.quantity <= 0.0 || input.percentage <= 0.0 {
                return Err("Harga, jumlah, dan persentase Partial TP/SL wajib lebih besar dari 0.".to_string());
            }
            self.ensure_credentials()?;
            let kind = if input.kind.trim().eq_ignore_ascii_case("SL") {
                "SL"
            } else {
                "TP"
            };
            let sym = clean_exchange_symbol(&input.symbol);
            let aligned_qty = align_binance_futures_qty(
                &self.client,
                &self.futures_base_url,
                &sym,
                input.quantity,
            )
            .await;

            if let Some(old_id) = input.level_id.as_deref().filter(|s| !s.trim().is_empty()) {
                let q_del = format!("symbol={}&orderId={}", sym, old_id.trim());
                let _ = self
                    .signed_request_raw(reqwest::Method::DELETE, "/fapi/v1/order", Some(&q_del))
                    .await;
            }

            let close_side = if input.side.trim().eq_ignore_ascii_case("SHORT") {
                "BUY"
            } else {
                "SELL"
            };
            let otype = if kind == "SL" {
                "STOP_MARKET"
            } else {
                "TAKE_PROFIT_MARKET"
            };
            let q = format!(
                "symbol={}&side={}&type={}&stopPrice={}&quantity={}&reduceOnly=true&workingType=MARK_PRICE",
                sym,
                close_side,
                otype,
                format_clean_num(input.trigger_price),
                format_clean_num(aligned_qty)
            );
            let (status, text) = self
                .signed_request_raw(reqwest::Method::POST, "/fapi/v1/order", Some(&q))
                .await?;
            let json: serde_json::Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
            if !status.is_success() {
                let msg = json
                    .get("msg")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Gagal pasang Partial TP/SL Binance");
                return Err(format!("Binance Partial TPSL Error: {}", msg));
            }
            let new_id = json
                .get("orderId")
                .map(|v| v.to_string().trim_matches('"').to_string())
                .unwrap_or_default();
            Ok(ManualOrderResponse {
                success: true,
                order_id: new_id,
                message: format!(
                    "Partial {} Binance {} ({}%) dipasang @ {}.",
                    kind, sym, input.percentage, input.trigger_price
                ),
            })
        })
    }

    fn modify_partial_tpsl_price<'a>(
        &'a self,
        input: &'a ModifyPartialTpSlPriceInput,
    ) -> BoxFuture<'a, Result<ManualOrderResponse, String>> {
        Box::pin(async move {
            if !self.capabilities().supports_partial_tpsl {
                return Err("Binance Spot tidak mendukung Partial TP/SL pada posisi terbuka.".to_string());
            }
            if input.trigger_price <= 0.0 {
                return Err("Harga target baru wajib lebih besar dari 0.".to_string());
            }
            let upsert_input = UpsertPartialTpSlInput {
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
            };
            self.upsert_partial_tpsl(&upsert_input).await
        })
    }

    fn cancel_partial_tpsl<'a>(
        &'a self,
        input: &'a CancelPartialTpSlInput,
    ) -> BoxFuture<'a, Result<ManualOrderResponse, String>> {
        Box::pin(async move {
            if !self.capabilities().supports_partial_tpsl {
                return Err("Binance Spot tidak mendukung Partial TP/SL pada posisi terbuka.".to_string());
            }
            let sym = clean_exchange_symbol(&input.symbol);
            let q = format!("symbol={}&orderId={}", sym, input.level_id.trim());
            let (status, txt) = self
                .signed_request_raw(reqwest::Method::DELETE, "/fapi/v1/order", Some(&q))
                .await?;
            if !status.is_success() {
                return Err(format!("Gagal hapus Partial Binance: {}", txt));
            }
            Ok(ManualOrderResponse {
                success: true,
                order_id: input.level_id.clone(),
                message: format!("Level Partial Binance {} dihapus.", sym),
            })
        })
    }

    fn get_trade_history(
        &self,
        days: u32,
    ) -> BoxFuture<'_, Result<Vec<BrokerTradeHistoryItem>, String>> {
        Box::pin(async move {
            if !self.capabilities().supports_trade_history {
                return Ok(Vec::new());
            }
            self.ensure_credentials()?;
            let lookback_days = days.clamp(1, 90);
            let now_ms = chrono::Utc::now().timestamp_millis();
            let start_ms = now_ms - (lookback_days as i64) * 86_400_000;
            // Binance Futures /fapi/v1/userTrades membatasi jendela maksimal 7 hari per panggilan.
            // Pecah rentang > 7 hari menjadi beberapa chunk 7 harian.
            let max_window_ms: i64 = 7 * 86_400_000 - 1_000;
            let mut cursor_end = now_ms;
            let mut seen_ids = std::collections::HashSet::new();
            let mut out = Vec::new();
            while cursor_end > start_ms {
                let chunk_start = (cursor_end - max_window_ms).max(start_ms);
                let extra = format!("startTime={}&endTime={}&limit=100", chunk_start, cursor_end);
                let (status, text) = self
                    .signed_request_raw(reqwest::Method::GET, "/fapi/v1/userTrades", Some(&extra))
                    .await?;
                if status.is_success() {
                    if let Ok(serde_json::Value::Array(arr)) =
                        serde_json::from_str::<serde_json::Value>(&text)
                    {
                        for item in arr.into_iter().rev() {
                            let pnl = pick_json_f64(&item, &["realizedPnl"]).unwrap_or(0.0);
                            if pnl.abs() < 1e-10 {
                                continue;
                            }
                            let sym = pick_json_string(&item, &["symbol"]);
                            let tid = pick_json_string(&item, &["id", "orderId"]);
                            let t_ms = item
                                .get("time")
                                .and_then(|v| v.as_i64())
                                .unwrap_or(now_ms);
                            let item_id = if tid.is_empty() {
                                format!("{}-{}", sym, t_ms)
                            } else {
                                tid
                            };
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
                }
                if chunk_start <= start_ms {
                    break;
                }
                cursor_end = chunk_start - 1;
            }
            out.sort_by(|a, b| b.closed_at_ms.cmp(&a.closed_at_ms));
            Ok(out)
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

pub(crate) async fn align_binance_futures_qty(
    client: &reqwest::Client,
    futures_base_url: &str,
    sym: &str,
    raw_qty: f64,
) -> f64 {
    let base = futures_base_url.trim_end_matches('/');
    if let Ok(resp) = client
        .get(format!("{}/fapi/v1/exchangeInfo?symbol={}", base, sym))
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
