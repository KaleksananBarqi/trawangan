// Helper & adapter untuk konektor Bitunix Perpetual OpenAPI via penandatanganan SHA256.

use super::adapter::{
    opposite_close_side, unsupported_close_position_error, validate_manual_order_request, BoxFuture,
    BrokerAccountState, BrokerAdapter, BrokerCapabilities,
};
use super::{
    clean_exchange_symbol, compute_partial_pct, format_clean_num, normalize_order_side,
    normalize_position_side, parse_leverage_opt, pick_json_f64, pick_json_string, sha256_hex,
    BrokerAccountSummary, BrokerOpenOrderItem, BrokerPartialTpSlItem, BrokerPositionItem,
    BrokerTradeHistoryItem, CancelPartialTpSlInput, ManualOrderRequest, ManualOrderResponse,
    ModifyPartialTpSlPriceInput, ModifyPendingOrderInput, StoredBrokerRow, UpsertPartialTpSlInput,
};

pub struct BitunixAdapter {
    client: reqwest::Client,
    cfg: StoredBrokerRow,
    base_url: String,
}

impl BitunixAdapter {
    pub fn new(client: reqwest::Client, cfg: StoredBrokerRow) -> Self {
        let base_url = bitunix_base_url(&cfg.endpoint_url).to_string();
        Self {
            client,
            cfg,
            base_url,
        }
    }

    #[cfg(test)]
    pub fn with_base_url(
        client: reqwest::Client,
        cfg: StoredBrokerRow,
        base_url: impl Into<String>,
    ) -> Self {
        Self {
            client,
            cfg,
            base_url: base_url.into().trim().trim_end_matches('/').to_string(),
        }
    }

    fn ensure_credentials(&self) -> Result<(), String> {
        if self.cfg.api_key.is_empty() || self.cfg.api_secret_plain.is_empty() {
            return Err("API Key dan Secret Bitunix wajib diisi.".to_string());
        }
        Ok(())
    }

    async fn get_json(&self, path: &str, query_concat: &str) -> Result<serde_json::Value, String> {
        self.ensure_credentials()?;
        bitunix_get_json(
            &self.client,
            &self.base_url,
            path,
            query_concat,
            &self.cfg.api_key,
            &self.cfg.api_secret_plain,
        )
        .await
    }

    async fn post_json(
        &self,
        path: &str,
        body: &serde_json::Value,
    ) -> Result<serde_json::Value, String> {
        self.ensure_credentials()?;
        bitunix_post_json(
            &self.client,
            &self.base_url,
            path,
            body,
            &self.cfg.api_key,
            &self.cfg.api_secret_plain,
        )
        .await
    }

    async fn post_json_checked(
        &self,
        path: &str,
        body: &serde_json::Value,
        default_err: &str,
        err_prefix: &str,
    ) -> Result<serde_json::Value, String> {
        self.ensure_credentials()?;
        let (status, json) = bitunix_post_json_with_status(
            &self.client,
            &self.base_url,
            path,
            body,
            &self.cfg.api_key,
            &self.cfg.api_secret_plain,
        )
        .await?;
        let code = json.get("code").and_then(|c| c.as_i64()).unwrap_or(-1);
        if !status.is_success() || code != 0 {
            let msg = json
                .get("msg")
                .and_then(|v| v.as_str())
                .unwrap_or(default_err);
            return Err(format!("{}: {}", err_prefix, msg));
        }
        Ok(json)
    }

    async fn fetch_pending_positions(&self) -> Vec<BrokerPositionItem> {
        let mut positions = Vec::new();
        if let Ok(json) = self
            .get_json("/api/v1/futures/position/get_pending_positions", "")
            .await
        {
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
                        id: if pid.is_empty() {
                            format!("{}:{}", sym, side)
                        } else {
                            pid
                        },
                        symbol: sym,
                        side,
                        size: qty.abs(),
                        entry_price: pick_json_f64(item, &["avgOpenPrice", "entryPrice"])
                            .unwrap_or(0.0),
                        unrealized_pnl: pick_json_f64(item, &["unrealizedPNL", "unrealizedPnl"])
                            .unwrap_or(0.0),
                        leverage: parse_leverage_opt(item),
                        current_price: pick_json_f64(item, &["markPrice", "lastPrice"]),
                        stop_loss: pick_json_f64(item, &["slPrice"]).filter(|v| *v > 0.0),
                        take_profit: pick_json_f64(item, &["tpPrice"]).filter(|v| *v > 0.0),
                    });
                }
            }
        }
        positions
    }

    async fn fetch_account_summary(&self) -> Result<BrokerAccountSummary, String> {
        let json = self
            .get_json("/api/v1/futures/account?marginCoin=USDT", "marginCoinUSDT")
            .await?;
        let code = json.get("code").and_then(|c| c.as_i64()).unwrap_or(-1);
        if code != 0 {
            let msg = json
                .get("msg")
                .and_then(|v| v.as_str())
                .unwrap_or("Otentikasi Bitunix gagal");
            return Err(format!("Bitunix API Error: {}", msg));
        }
        let data = json.get("data").cloned().unwrap_or(serde_json::Value::Null);
        let avail = pick_json_f64(&data, &["available"]).unwrap_or(0.0);
        let margin = pick_json_f64(&data, &["margin"]).unwrap_or(0.0);
        let pnl = pick_json_f64(&data, &["crossUnrealizedPNL"]).unwrap_or(0.0);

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
}

impl BrokerAdapter for BitunixAdapter {
    fn capabilities(&self) -> BrokerCapabilities {
        BrokerCapabilities {
            supports_entry_sl_tp: true,
            supports_close_position: true,
            close_requires_volume: true,
            supports_modify_position_tpsl: true,
            supports_modify_pending_order: true,
            supports_partial_tpsl: true,
            supports_trade_history: true,
        }
    }

    fn verify_connection(&self) -> BoxFuture<'_, Result<BrokerAccountSummary, String>> {
        Box::pin(async move { self.fetch_account_summary().await })
    }

    fn get_account_state(&self) -> BoxFuture<'_, Result<BrokerAccountState, String>> {
        Box::pin(async move {
            let summary = self.fetch_account_summary().await?;
            let positions = self.fetch_pending_positions().await;
            let mut open_orders = Vec::new();

            if let Ok(json) = self
                .get_json("/api/v1/futures/trade/get_pending_orders", "")
                .await
            {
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
                                if ot.is_empty() {
                                    "LIMIT".to_string()
                                } else {
                                    ot.to_ascii_uppercase()
                                }
                            },
                            price: pick_json_f64(o, &["price"]).unwrap_or(0.0),
                            quantity: pick_json_f64(o, &["qty", "origQty"]).unwrap_or(0.0),
                            stop_loss: pick_json_f64(o, &["slPrice"]).filter(|v| *v > 0.0),
                            take_profit: pick_json_f64(o, &["tpPrice"]).filter(|v| *v > 0.0),
                        });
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
            self.ensure_credentials()?;
            let (side, order_type, valid_price) = validate_manual_order_request(req)?;
            let sym = clean_exchange_symbol(&req.symbol);

            let mut body_obj = serde_json::json!({
                "symbol": sym,
                "side": side,
                "tradeSide": "OPEN",
                "orderType": order_type,
                "qty": req.quantity.to_string(),
            });
            if order_type == "LIMIT" {
                if let Some(p) = valid_price {
                    body_obj["price"] = serde_json::Value::String(p.to_string());
                    body_obj["effect"] = serde_json::Value::String("GTC".to_string());
                }
            }
            if let Some(tp) = req.take_profit.filter(|v| v.is_finite() && *v > 0.0) {
                body_obj["tpPrice"] = serde_json::Value::String(tp.to_string());
            }
            if let Some(sl) = req.stop_loss.filter(|v| v.is_finite() && *v > 0.0) {
                body_obj["slPrice"] = serde_json::Value::String(sl.to_string());
            }

            let json = self
                .post_json_checked(
                    "/api/v1/futures/trade/place_order",
                    &body_obj,
                    "Order ditolak Bitunix",
                    "Bitunix Order Error",
                )
                .await?;

            let order_id = json
                .get("data")
                .map(|d| pick_json_string(d, &["orderId"]))
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "OK".to_string());

            Ok(ManualOrderResponse {
                success: true,
                order_id: order_id.clone(),
                message: format!(
                    "Order {} {} {} berhasil dikirim ke Bitunix (ID: {}).",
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
            let body = serde_json::json!({
                "symbol": sym,
                "orderList": [{ "orderId": order_id.trim() }]
            });
            self.post_json_checked(
                "/api/v1/futures/trade/cancel_orders",
                &body,
                "Gagal batalkan order Bitunix",
                "Bitunix Cancel Error",
            )
            .await?;
            Ok(format!("Order Bitunix #{} dibatalkan.", order_id))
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
            if !self.capabilities().supports_close_position {
                return Err(unsupported_close_position_error("Bitunix"));
            }
            let close_vol = volume.filter(|v| v.is_finite() && *v > 0.0).unwrap_or(0.0);
            if close_vol <= 0.0 {
                return Err(
                    "Volume penutupan posisi Bitunix wajib lebih besar dari 0.".to_string(),
                );
            }

            let sym = clean_exchange_symbol(symbol);
            let close_side = opposite_close_side(side);
            let body = serde_json::json!({
                "symbol": sym,
                "side": close_side,
                "tradeSide": "CLOSE",
                "orderType": "MARKET",
                "qty": close_vol.to_string(),
                "positionId": position_id.trim(),
            });
            let json = self
                .post_json_checked(
                    "/api/v1/futures/trade/place_order",
                    &body,
                    "Gagal menutup posisi Bitunix",
                    "Bitunix Close Error",
                )
                .await?;
            let oid = json
                .get("data")
                .and_then(|d| d.get("orderId"))
                .and_then(|v| v.as_str())
                .unwrap_or(position_id)
                .to_string();
            Ok(ManualOrderResponse {
                success: true,
                order_id: oid,
                message: format!("Posisi Bitunix {} ditutup ({} {}).", sym, close_vol, close_side),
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
        let pid = position_id.trim().to_string();
        Box::pin(async move {
            self.ensure_credentials()?;
            let sym = clean_exchange_symbol(&sym_raw);
            let next_sl = sl.filter(|v| *v > 0.0).unwrap_or(0.0);
            let next_tp = tp.filter(|v| *v > 0.0).unwrap_or(0.0);

            if next_tp <= 0.0 && next_sl <= 0.0 {
                // Batalkan order TPSL yang masih aktif untuk posisi ini di Bitunix
                let tpsl_path = format!("/api/v1/futures/tpsl/get_pending_orders?symbol={}", sym);
                let q_concat = format!("symbol{}", sym);
                if let Ok(list_json) = self.get_json(&tpsl_path, &q_concat).await {
                    let orders = list_json
                        .get("data")
                        .and_then(|d| d.get("orderList").or_else(|| Some(d)))
                        .and_then(|v| v.as_array());
                    if let Some(arr) = orders {
                        for item in arr {
                            let item_pid = pick_json_string(item, &["positionId"]);
                            let oid = pick_json_string(item, &["id", "orderId"]);
                            if !oid.is_empty() && (item_pid.is_empty() || item_pid == pid) {
                                let cancel_body = serde_json::json!({
                                    "symbol": sym,
                                    "orderId": oid,
                                });
                                let _ = self
                                    .post_json("/api/v1/futures/tpsl/cancel_order", &cancel_body)
                                    .await;
                            }
                        }
                    }
                }
                return Ok(ManualOrderResponse {
                    success: true,
                    order_id: pid,
                    message: format!("SL/TP posisi Bitunix {} dibatalkan.", sym),
                });
            }

            let mut body = serde_json::json!({
                "symbol": sym,
                "positionId": pid,
            });
            if next_tp > 0.0 {
                body["tpPrice"] = serde_json::Value::String(next_tp.to_string());
                body["tpStopType"] = serde_json::Value::String("LAST_PRICE".to_string());
            }
            if next_sl > 0.0 {
                body["slPrice"] = serde_json::Value::String(next_sl.to_string());
                body["slStopType"] = serde_json::Value::String("LAST_PRICE".to_string());
            }

            let mod_res = self
                .post_json("/api/v1/futures/tpsl/position/modify_order", &body)
                .await;
            let ok = matches!(
                &mod_res,
                Ok(v) if v.get("code").and_then(|c| c.as_i64()) == Some(0)
            );
            if !ok {
                self.post_json_checked(
                    "/api/v1/futures/tpsl/position/place_order",
                    &body,
                    "Gagal modify SL/TP Bitunix",
                    "Bitunix TPSL Error",
                )
                .await?;
            }

            Ok(ManualOrderResponse {
                success: true,
                order_id: pid,
                message: format!("SL/TP posisi Bitunix {} diperbarui.", sym),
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
            let next_sl = input.stop_loss.filter(|v| *v > 0.0).unwrap_or(0.0);
            let next_tp = input.take_profit.filter(|v| *v > 0.0).unwrap_or(0.0);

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

            let json = self
                .post_json("/api/v1/futures/trade/modify_order", &body)
                .await?;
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
            let cancel_json = self
                .post_json("/api/v1/futures/trade/cancel_orders", &cancel_body)
                .await?;
            let cancel_code = cancel_json
                .get("code")
                .and_then(|c| c.as_i64())
                .unwrap_or(-1);
            if cancel_code != 0 {
                let msg = cancel_json
                    .get("msg")
                    .and_then(|v| v.as_str())
                    .or_else(|| json.get("msg").and_then(|v| v.as_str()))
                    .unwrap_or("Gagal modify pending order Bitunix");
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
            let place_json = self
                .post_json_checked(
                    "/api/v1/futures/trade/place_order",
                    &place_body,
                    "Gagal replace pending order Bitunix",
                    "Bitunix Replace Order Error",
                )
                .await?;
            let new_id = place_json
                .get("data")
                .and_then(|d| d.get("orderId"))
                .and_then(|v| v.as_str())
                .unwrap_or(&input.order_id)
                .to_string();
            Ok(ManualOrderResponse {
                success: true,
                order_id: new_id.clone(),
                message: format!(
                    "Pending order Bitunix {} digeser via cancel-replace @ {} (ID: {}).",
                    sym, input.price, new_id
                ),
            })
        })
    }

    fn get_partial_tpsl(&self) -> BoxFuture<'_, Result<Vec<BrokerPartialTpSlItem>, String>> {
        Box::pin(async move {
            let positions = self.fetch_pending_positions().await;
            if let Ok(json) = self
                .get_json("/api/v1/futures/tpsl/get_pending_orders", "")
                .await
            {
                let list = json
                    .get("data")
                    .and_then(|d| d.get("orderList").or_else(|| Some(d)))
                    .and_then(|v| v.as_array());
                if let Some(arr) = list {
                    return Ok(parse_bitunix_partial_tpsl_orders(arr, &positions));
                }
            }
            Ok(Vec::new())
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
            self.ensure_credentials()?;
            let kind = if input.kind.trim().eq_ignore_ascii_case("SL") {
                "SL"
            } else {
                "TP"
            };
            let sym = clean_exchange_symbol(&input.symbol);
            let px_str = format_clean_num(input.trigger_price);
            let qty_str = format_clean_num(input.quantity);

            let build_body = |with_order_id: Option<&str>| {
                let mut b = serde_json::json!({
                    "symbol": sym,
                    "positionId": input.position_id.trim(),
                });
                if let Some(oid) = with_order_id {
                    b["orderId"] =
                        serde_json::Value::String(strip_bitunix_kind_suffix(oid).to_string());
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
                let mod_json = self
                    .post_json("/api/v1/futures/tpsl/modify_order", &mod_body)
                    .await?;
                if mod_json.get("code").and_then(|c| c.as_i64()) == Some(0) {
                    return Ok(ManualOrderResponse {
                        success: true,
                        order_id: old_id.to_string(),
                        message: format!(
                            "Partial {} Bitunix {} diperbarui @ {}.",
                            kind, sym, input.trigger_price
                        ),
                    });
                }
                let cancel_body = serde_json::json!({ "symbol": sym, "orderId": raw_oid });
                let _ = self
                    .post_json("/api/v1/futures/tpsl/cancel_order", &cancel_body)
                    .await;
            }

            let place_body = build_body(None);
            let place_json = self
                .post_json_checked(
                    "/api/v1/futures/tpsl/place_order",
                    &place_body,
                    "Gagal memasang Partial TP/SL Bitunix",
                    "Bitunix Partial TPSL Error",
                )
                .await?;
            let new_id = place_json
                .get("data")
                .map(|d| pick_json_string(d, &["orderId", "id"]))
                .unwrap_or_default();
            Ok(ManualOrderResponse {
                success: true,
                order_id: new_id,
                message: format!(
                    "Partial {} Bitunix {} ({}%) dipasang @ {}.",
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
            self.ensure_credentials()?;
            let sym = clean_exchange_symbol(&input.symbol);
            let raw_oid = strip_bitunix_kind_suffix(&input.level_id);
            let cancel_body = serde_json::json!({
                "symbol": sym,
                "orderId": raw_oid,
            });
            self.post_json_checked(
                "/api/v1/futures/tpsl/cancel_order",
                &cancel_body,
                "Gagal hapus Partial Bitunix",
                "Bitunix Cancel TPSL Error",
            )
            .await?;
            Ok(ManualOrderResponse {
                success: true,
                order_id: input.level_id.clone(),
                message: format!("Level Partial Bitunix {} dihapus.", sym),
            })
        })
    }

    fn get_trade_history(
        &self,
        days: u32,
    ) -> BoxFuture<'_, Result<Vec<BrokerTradeHistoryItem>, String>> {
        Box::pin(async move {
            let lookback_days = days.clamp(1, 90);
            let now_ms = chrono::Utc::now().timestamp_millis();
            let start_ms = now_ms - (lookback_days as i64) * 86_400_000;
            let path = format!(
                "/api/v1/futures/position/get_history_positions?startTime={}&endTime={}&limit=100",
                start_ms, now_ms
            );
            let q_concat = format!("endTime{}limit100startTime{}", now_ms, start_ms);
            let json = self.get_json(&path, &q_concat).await?;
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
                        entry_price: pick_json_f64(item, &["entryPrice", "avgOpenPrice"])
                            .unwrap_or(0.0),
                        exit_price: pick_json_f64(item, &["closePrice", "avgClosePrice"])
                            .unwrap_or(0.0),
                        realized_pnl: pick_json_f64(item, &["realizedPNL", "realizedPnl"])
                            .unwrap_or(0.0),
                        closed_at_ms: item
                            .get("mtime")
                            .or_else(|| item.get("ctime"))
                            .and_then(|v| {
                                v.as_str()
                                    .and_then(|s| s.parse::<i64>().ok())
                                    .or_else(|| v.as_i64())
                            })
                            .unwrap_or(now_ms),
                    });
                }
            }
            Ok(out)
        })
    }
}

/// Tanda tangan Bitunix OpenAPI: SHA256(SHA256(nonce + timestamp + apiKey + queryParams + body) + secretKey)
pub(crate) fn bitunix_sign(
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

pub(crate) const DEFAULT_BITUNIX_BASE: &str = "https://fapi.bitunix.com";

pub(crate) fn bitunix_base_url(endpoint_url: &str) -> &str {
    let trimmed = endpoint_url.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        DEFAULT_BITUNIX_BASE
    } else {
        trimmed
    }
}

pub(crate) async fn bitunix_get_json(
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

pub(crate) async fn bitunix_post_json_with_status(
    client: &reqwest::Client,
    base: &str,
    path: &str,
    body: &serde_json::Value,
    api_key: &str,
    secret: &str,
) -> Result<(reqwest::StatusCode, serde_json::Value), String> {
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
    let status = resp.status();
    let json = resp
        .json::<serde_json::Value>()
        .await
        .map_err(|e| e.to_string())?;
    Ok((status, json))
}

pub(crate) async fn bitunix_post_json(
    client: &reqwest::Client,
    base: &str,
    path: &str,
    body: &serde_json::Value,
    api_key: &str,
    secret: &str,
) -> Result<serde_json::Value, String> {
    let (_, json) = bitunix_post_json_with_status(client, base, path, body, api_key, secret).await?;
    Ok(json)
}

pub(crate) fn strip_bitunix_kind_suffix(raw_id: &str) -> &str {
    raw_id
        .trim()
        .strip_suffix(":TP")
        .or_else(|| raw_id.trim().strip_suffix(":SL"))
        .unwrap_or(raw_id.trim())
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
