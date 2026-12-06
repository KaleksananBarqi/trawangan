// Helper & adapter untuk konektor Bitunix Perpetual OpenAPI via penandatanganan SHA256.

use super::adapter::{
    opposite_close_side, unsupported_close_position_error, BoxFuture, BrokerAccountState,
    BrokerAdapter, BrokerCapabilities,
};
use super::{
    clean_exchange_symbol, compute_partial_pct, normalize_order_side, normalize_position_side,
    parse_leverage_opt, pick_json_f64, pick_json_string, sha256_hex, BrokerAccountSummary,
    BrokerOpenOrderItem, BrokerPartialTpSlItem, BrokerPositionItem, ManualOrderResponse,
    StoredBrokerRow,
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
            let mut positions = Vec::new();
            let mut open_orders = Vec::new();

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
                .post_json("/api/v1/futures/trade/place_order", &body)
                .await?;
            let code = json.get("code").and_then(|c| c.as_i64()).unwrap_or(-1);
            if code != 0 {
                let msg = json
                    .get("msg")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Gagal menutup posisi Bitunix");
                return Err(format!("Bitunix Close Error: {}", msg));
            }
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

pub(crate) fn bitunix_base_url(endpoint_url: &str) -> &str {
    let trimmed = endpoint_url.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        "https://fapi.bitunix.com"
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

pub(crate) async fn bitunix_post_json(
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
