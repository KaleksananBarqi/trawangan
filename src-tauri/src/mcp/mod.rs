//! Subsistem `Local MCP Bridge` untuk `trawangan`.
//! Menyediakan server MCP Streamable HTTP lokal (`127.0.0.1`) yang bersifat *opt-in*
//! (Default OFF) dengan isolasi mutlak dari `bridge.rs` (`47831`) dan `Opt-In Execution Bridge`.

pub mod catalog;
pub mod commands;
pub mod config;
pub mod data;
pub mod handler;
pub mod prompts;
pub mod security;
pub mod state;

pub use commands::{
    emit_mcp_domain_event, get_mcp_activity_log, get_mcp_status, regenerate_mcp_token,
    resolve_mcp_frontend_response, set_mcp_config, sync_mcp_live_state, test_mcp_self_check,
};
pub use state::McpServerState;

use std::path::PathBuf;
use tauri::Manager;

/// Menentukan `app_data_dir` dan berkas SQLite `trawangan.db` dari `AppHandle`.
pub fn resolve_paths(app_handle: &tauri::AppHandle) -> (PathBuf, PathBuf) {
    let data_dir = match app_handle.path().app_data_dir() {
        Ok(dir) => dir,
        Err(_) => PathBuf::from("."),
    };
    let db_path = data_dir.join("trawangan.db");
    (data_dir, db_path)
}

/// Menginisialisasi `McpServerState` dan menyalakan server hanya bila konfigurasi tersimpan `enabled == true`.
pub fn init_and_maybe_start_mcp(app_handle: &tauri::AppHandle) {
    let (data_dir, db_path) = resolve_paths(app_handle);
    let mcp_state = McpServerState::new(data_dir, db_path, app_handle.clone());
    let auto_start = mcp_state
        .config
        .lock()
        .map(|c| c.enabled)
        .unwrap_or(false);

    app_handle.manage(mcp_state);

    if auto_start {
        let handle = app_handle.clone();
        tauri::async_runtime::spawn(async move {
            let state = handle.state::<McpServerState>();
            if let Err(err) = commands::start_mcp_server(&state).await {
                eprintln!("[MCP] Gagal auto-start Local MCP Bridge: {err}");
            }
        });
    }
}

/// Membersihkan berkas runtime sementara `mcp-runtime.json` saat aplikasi ditutup.
pub fn cleanup_runtime_file(app_handle: &tauri::AppHandle) {
    let (data_dir, _) = resolve_paths(app_handle);
    config::remove_runtime_file(&data_dir);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{
        alerts::replace_price_alerts, cache_candles, init_connection,
        preferences::set_app_preference, save_pine_script, trading_plans::upsert_trading_plan,
        watchlists::save_watchlist_registry, workspaces::upsert_workspace, Candle, PineScriptRecord,
    };
    use crate::mcp::security::bind_and_spawn_mcp_server;
    use crate::mcp::state::McpContext;
    use rusqlite::Connection;
    use serde_json::{json, Value};
    use std::path::Path;

    fn setup_test_env(temp_dir: &Path) -> PathBuf {
        let db_path = temp_dir.join("trawangan.db");
        let conn = Connection::open(&db_path).unwrap();
        init_connection(&conn).unwrap();

        // Sisipkan workspace tersimpan
        upsert_workspace(
            &conn,
            &json!({
                "id": "ws-test-1",
                "name": "Test Desk",
                "schemaVersion": 2,
                "symbol": "BTCUSDT",
                "providerId": "binance",
                "timeframe": "1h",
                "layout": "1",
                "activeCellIndex": 0,
                "timestamp": 1700000000000i64,
                "cells": [{
                    "symbol": "BTCUSDT",
                    "providerId": "binance",
                    "timeframe": "1h",
                    "priceStyle": "candles"
                }]
            })
            .to_string(),
        )
        .unwrap();

        // Sisipkan alert, watchlist, trade plan vault, pine script, dan cache candle
        replace_price_alerts(
            &conn,
            &json!([{
                "id": "alert-1",
                "symbol": "BTCUSDT",
                "targetPrice": 95000.0,
                "condition": "above",
                "frequency": "once",
                "label": "Breakout",
                "active": true,
                "triggered": false,
                "createdAt": 1700000000000i64
            }])
            .to_string(),
        )
        .unwrap();

        save_watchlist_registry(
            &conn,
            &json!({
                "activeWatchlistId": "default",
                "watchlists": [{
                    "id": "default",
                    "name": "Core",
                    "isPreset": true,
                    "createdAt": 1700000000000i64,
                    "updatedAt": 1700000000000i64,
                    "items": ["#CRYPTO", "binance:BTCUSDT", "bybit:ETHUSDT.P"]
                }]
            })
            .to_string(),
        )
        .unwrap();

        upsert_trading_plan(
            &conn,
            &json!({
                "id": "plan-1",
                "symbol": "BTCUSDT",
                "providerId": "binance",
                "timeframe": "4h",
                "createdAt": 1700000000000i64,
                "updatedAt": 1700000000000i64,
                "plan": { "bias": "long", "entry": 90000.0, "stopLoss": 88000.0, "targets": [95000.0] }
            })
            .to_string(),
        )
        .unwrap();

        save_pine_script(
            &conn,
            &PineScriptRecord {
                id: "script-1".to_string(),
                title: "Session VWAP Guard".to_string(),
                code: "//@version=6\nindicator(\"VWAP\")\nplot(close)".to_string(),
                is_overlay: true,
                created_at: 1700000000000,
                updated_at: 1700000000000,
            },
        )
        .unwrap();

        cache_candles(
            &conn,
            "binance:BTCUSDT",
            "1h",
            &[
                Candle {
                    time: 1700000000000,
                    open: 90000.0,
                    high: 91000.0,
                    low: 89500.0,
                    close: 90500.0,
                    volume: 120.5,
                },
                Candle {
                    time: 1700003600000,
                    open: 90500.0,
                    high: 91500.0,
                    low: 90200.0,
                    close: 91200.0,
                    volume: 98.2,
                },
            ],
        )
        .unwrap();

        // Sisipkan rahasia sensitif di app_preferences & broker_credentials untuk uji anti-kebocoran
        set_app_preference(
            &conn,
            "app_settings",
            &json!({
                "telegramBotToken": "SECRET_TELEGRAM_TOKEN_DO_NOT_LEAK",
                "discordWebhookUrl": "https://discord.com/api/webhooks/SECRET_WEBHOOK",
                "bitunixWebhookUrl": "https://www.bitunix.com/webhook/SECRET_BITUNIX_HOOK",
                "cloudRelaySecret": "SECRET_CLOUD_RELAY_TOKEN"
            })
            .to_string(),
        )
        .unwrap();
        crate::broker_bridge::ensure_broker_table(&conn).unwrap();
        conn.execute(
            "INSERT OR REPLACE INTO broker_credentials (broker_id, market_mode, api_key, api_secret_enc, endpoint_url, is_verified, updated_at)
             VALUES ('binance', 'futures', 'SECRET_BROKER_API_KEY', 'SECRET_CIPHER', '', 1, 1700000000000)",
            [],
        )
        .unwrap();

        db_path
    }

    async fn post_mcp(
        client: &reqwest::Client,
        url: &str,
        token: Option<&str>,
        origin: Option<&str>,
        method_hdr: Option<&str>,
        name_hdr: Option<&str>,
        body: Value,
    ) -> reqwest::Response {
        let mut req = client
            .post(url)
            .header("Accept", "application/json, text/event-stream")
            .header("Content-Type", "application/json")
            .header("MCP-Protocol-Version", "2026-07-28");

        if let Some(tok) = token {
            req = req.header("Authorization", format!("Bearer {tok}"));
        }
        if let Some(orig) = origin {
            req = req.header("Origin", orig);
        }
        if let Some(m) = method_hdr {
            req = req.header("Mcp-Method", m);
        }
        if let Some(n) = name_hdr {
            req = req.header("Mcp-Name", n);
        }

        req.json(&body).send().await.unwrap()
    }

    #[tokio::test]
    async fn test_mcp_security_protocol_and_read_only_catalog() {
        let temp_dir =
            std::env::temp_dir().join(format!("trawangan_mcp_test_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&temp_dir);
        std::fs::create_dir_all(&temp_dir).unwrap();

        let db_path = setup_test_env(&temp_dir);
        let ctx = McpContext::new(temp_dir.clone(), db_path, None);
        let token = config::generate_bearer_token().unwrap();
        let running = bind_and_spawn_mcp_server(ctx.clone(), 0, token.clone(), true)
            .await
            .unwrap();
        let url = format!("http://127.0.0.1:{}/mcp", running.bound_port);
        let client = reqwest::Client::new();

        // 0. Pastikan runtime file tertulis dan bisa dibaca
        let runtime_raw = std::fs::read_to_string(temp_dir.join(config::MCP_RUNTIME_FILENAME)).unwrap();
        assert!(runtime_raw.contains(&running.bound_port.to_string()));

        let discover_payload = json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": "server/discover",
            "params": {
                "_meta": {
                    "io.modelcontextprotocol/protocolVersion": "2026-07-28",
                    "io.modelcontextprotocol/clientCapabilities": {},
                    "io.modelcontextprotocol/clientInfo": { "name": "test-client", "version": "1.0.0" }
                }
            }
        });

        // 1. Tanpa Bearer token -> 401 Unauthorized
        let res_no_auth = post_mcp(
            &client,
            &url,
            None,
            None,
            Some("server/discover"),
            None,
            discover_payload.clone(),
        )
        .await;
        assert_eq!(res_no_auth.status(), reqwest::StatusCode::UNAUTHORIZED);

        // 2. Bearer token salah -> 401 Unauthorized
        let res_bad_auth = post_mcp(
            &client,
            &url,
            Some("wrong-token"),
            None,
            Some("server/discover"),
            None,
            discover_payload.clone(),
        )
        .await;
        assert_eq!(res_bad_auth.status(), reqwest::StatusCode::UNAUTHORIZED);

        // 3. Header Origin jahat (DNS rebinding) -> 403 Forbidden
        let res_bad_origin = post_mcp(
            &client,
            &url,
            Some(&token),
            Some("https://evil.com"),
            Some("server/discover"),
            None,
            discover_payload.clone(),
        )
        .await;
        assert_eq!(res_bad_origin.status(), reqwest::StatusCode::FORBIDDEN);

        // 4. Request valid `server/discover` -> 200 OK & versi 2026-07-28
        let res_ok = post_mcp(
            &client,
            &url,
            Some(&token),
            None,
            Some("server/discover"),
            None,
            discover_payload,
        )
        .await;
        assert_eq!(res_ok.status(), reqwest::StatusCode::OK);
        let discover_json: Value = res_ok.json().await.unwrap();
        let versions = discover_json["result"]["supportedVersions"].as_array().unwrap();
        assert!(versions.iter().any(|v| v == "2026-07-28"));
        assert!(versions.iter().any(|v| v == "2025-11-25"));

        let meta_block = json!({
            "io.modelcontextprotocol/protocolVersion": "2026-07-28",
            "io.modelcontextprotocol/clientCapabilities": {},
            "io.modelcontextprotocol/clientInfo": { "name": "test-client", "version": "1.0.0" }
        });

        // 5. `tools/list` -> 27 tools (16 read-only + 11 opt-in mutations)
        let tools_res: Value = post_mcp(
            &client,
            &url,
            Some(&token),
            None,
            Some("tools/list"),
            None,
            json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": { "_meta": meta_block } }),
        )
        .await
        .json()
        .await
        .unwrap();
        let tools = tools_res["result"]["tools"].as_array().unwrap();
        assert_eq!(tools.len(), 27);
        let readonly_count = tools
            .iter()
            .filter(|t| t["annotations"]["readOnlyHint"] == json!(true))
            .count();
        let mutation_count = tools
            .iter()
            .filter(|t| t["annotations"]["readOnlyHint"] == json!(false))
            .count();
        assert_eq!(readonly_count, 16);
        assert_eq!(mutation_count, 11);

        // 6. `resources/list` (12) + `resources/templates/list` (1) = 13 resources
        let res_list: Value = post_mcp(
            &client,
            &url,
            Some(&token),
            None,
            Some("resources/list"),
            None,
            json!({ "jsonrpc": "2.0", "id": 3, "method": "resources/list", "params": { "_meta": meta_block } }),
        )
        .await
        .json()
        .await
        .unwrap();
        assert_eq!(res_list["result"]["resources"].as_array().unwrap().len(), 12);

        let tpl_list: Value = post_mcp(
            &client,
            &url,
            Some(&token),
            None,
            Some("resources/templates/list"),
            None,
            json!({ "jsonrpc": "2.0", "id": 4, "method": "resources/templates/list", "params": { "_meta": meta_block } }),
        )
        .await
        .json()
        .await
        .unwrap();
        assert_eq!(tpl_list["result"]["resourceTemplates"].as_array().unwrap().len(), 1);

        // 7. `prompts/list` -> 8 prompts (termasuk 2 prompt otonom Fase 3)
        let prompts_list: Value = post_mcp(
            &client,
            &url,
            Some(&token),
            None,
            Some("prompts/list"),
            None,
            json!({ "jsonrpc": "2.0", "id": 5, "method": "prompts/list", "params": { "_meta": meta_block } }),
        )
        .await
        .json()
        .await
        .unwrap();
        assert_eq!(prompts_list["result"]["prompts"].as_array().unwrap().len(), 8);

        // 8. Uji `get_terminal_context` fallback SQLite saat live snapshot kosong -> `stale: true`
        let ctx_call: Value = post_mcp(
            &client,
            &url,
            Some(&token),
            None,
            Some("tools/call"),
            Some("get_terminal_context"),
            json!({
                "jsonrpc": "2.0",
                "id": 6,
                "method": "tools/call",
                "params": {
                    "_meta": meta_block,
                    "name": "get_terminal_context",
                    "arguments": {}
                }
            }),
        )
        .await
        .json()
        .await
        .unwrap();
        assert_eq!(ctx_call["result"]["structuredContent"]["stale"], json!(true));
        assert_eq!(ctx_call["result"]["structuredContent"]["symbol"], json!("BTCUSDT"));

        // 9. Uji `get_ohlcv_candles` cache_only + compact mode & batas hard-cap > 1000
        let ohlcv_ok: Value = post_mcp(
            &client,
            &url,
            Some(&token),
            None,
            Some("tools/call"),
            Some("get_ohlcv_candles"),
            json!({
                "jsonrpc": "2.0",
                "id": 7,
                "method": "tools/call",
                "params": {
                    "_meta": meta_block,
                    "name": "get_ohlcv_candles",
                    "arguments": {
                        "symbol": "BTCUSDT",
                        "providerId": "binance",
                        "timeframe": "1h",
                        "source": "cache_only",
                        "compact": true
                    }
                }
            }),
        )
        .await
        .json()
        .await
        .unwrap();
        assert_eq!(ohlcv_ok["result"]["structuredContent"]["count"], json!(2));
        assert!(ohlcv_ok["result"]["structuredContent"]["candles"][0].is_array());

        let ohlcv_cap_err: Value = post_mcp(
            &client,
            &url,
            Some(&token),
            None,
            Some("tools/call"),
            Some("get_ohlcv_candles"),
            json!({
                "jsonrpc": "2.0",
                "id": 8,
                "method": "tools/call",
                "params": {
                    "_meta": meta_block,
                    "name": "get_ohlcv_candles",
                    "arguments": {
                        "symbol": "BTCUSDT",
                        "timeframe": "1h",
                        "limit": 1500
                    }
                }
            }),
        )
        .await
        .json()
        .await
        .unwrap();
        assert_eq!(ohlcv_cap_err["result"]["isError"], json!(true));

        // 10. Uji nol kebocoran rahasia pada `list_price_alerts` & `read_resource`
        let alerts_call: Value = post_mcp(
            &client,
            &url,
            Some(&token),
            None,
            Some("tools/call"),
            Some("list_price_alerts"),
            json!({
                "jsonrpc": "2.0",
                "id": 9,
                "method": "tools/call",
                "params": {
                    "_meta": meta_block,
                    "name": "list_price_alerts",
                    "arguments": {}
                }
            }),
        )
        .await
        .json()
        .await
        .unwrap();
        let serialized_alerts = alerts_call.to_string();
        assert!(!serialized_alerts.contains("SECRET_TELEGRAM_TOKEN_DO_NOT_LEAK"));
        assert!(!serialized_alerts.contains("SECRET_WEBHOOK"));
        assert!(!serialized_alerts.contains("SECRET_BITUNIX_HOOK"));
        assert!(!serialized_alerts.contains("SECRET_CLOUD_RELAY_TOKEN"));
        assert!(!serialized_alerts.contains("SECRET_BROKER_API_KEY"));

        // 11. Uji rate limiter 30 req/menit per provider
        for _ in 0..30 {
            assert!(ctx.rate_limiter.try_acquire("bybit").is_ok());
        }
        assert!(ctx.rate_limiter.try_acquire("bybit").is_err());

        // 12. Uji `get_multi_timeframe_ohlcv` (valid cache_only & penolakan > 4 TF / > 1000 bar)
        let mtf_ok: Value = post_mcp(
            &client,
            &url,
            Some(&token),
            None,
            Some("tools/call"),
            Some("get_multi_timeframe_ohlcv"),
            json!({
                "jsonrpc": "2.0",
                "id": 10,
                "method": "tools/call",
                "params": {
                    "_meta": meta_block,
                    "name": "get_multi_timeframe_ohlcv",
                    "arguments": {
                        "symbol": "BTCUSDT",
                        "providerId": "binance",
                        "timeframes": ["1h"],
                        "source": "cache_only"
                    }
                }
            }),
        )
        .await
        .json()
        .await
        .unwrap();
        assert_eq!(mtf_ok["result"]["structuredContent"]["series"][0]["count"], json!(2));

        let mtf_err: Value = post_mcp(
            &client,
            &url,
            Some(&token),
            None,
            Some("tools/call"),
            Some("get_multi_timeframe_ohlcv"),
            json!({
                "jsonrpc": "2.0",
                "id": 11,
                "method": "tools/call",
                "params": {
                    "_meta": meta_block,
                    "name": "get_multi_timeframe_ohlcv",
                    "arguments": {
                        "symbol": "BTCUSDT",
                        "timeframes": ["1m", "5m", "15m", "1h", "4h"]
                    }
                }
            }),
        )
        .await
        .json()
        .await
        .unwrap();
        assert_eq!(mtf_err["result"]["isError"], json!(true));

        // 13. Uji ring buffer observabilitas mencatat pemanggilan
        let activity = ctx.recent_activity();
        assert!(!activity.is_empty());
        assert!(activity.len() <= crate::mcp::state::MAX_MCP_ACTIVITY_LOG);

        // 14. Uji batas 16 subscriber simultan & 500 ms coalescing event bus
        let mut guards = Vec::new();
        for _ in 0..crate::mcp::state::MAX_MCP_SUBSCRIBERS {
            guards.push(
                crate::mcp::state::SubscriberGuard::try_acquire(
                    ctx.active_subscribers.clone(),
                    crate::mcp::state::MAX_MCP_SUBSCRIBERS,
                )
                .unwrap(),
            );
        }
        assert!(
            crate::mcp::state::SubscriberGuard::try_acquire(
                ctx.active_subscribers.clone(),
                crate::mcp::state::MAX_MCP_SUBSCRIBERS,
            )
            .is_err()
        );
        drop(guards);
        assert_eq!(
            ctx.active_subscribers.load(std::sync::atomic::Ordering::SeqCst),
            0
        );

        let mut debounce_rx = ctx.event_bus.subscribe();
        assert!(ctx.event_bus.emit(crate::mcp::state::McpDomainEvent::ResourceUpdated(
            "trawangan://chart/active/state".to_string()
        )));
        assert_eq!(
            debounce_rx.recv().await.unwrap(),
            crate::mcp::state::McpDomainEvent::ResourceUpdated(
                "trawangan://chart/active/state".to_string()
            )
        );
        // Emit kedua dalam <500ms di-coalesce, lalu dipancarkan lewat trailing flush setelah jendela lewat
        assert!(!ctx.event_bus.emit(crate::mcp::state::McpDomainEvent::ResourceUpdated(
            "trawangan://chart/active/state".to_string()
        )));
        let trailing_ev = tokio::time::timeout(
            std::time::Duration::from_millis(800),
            debounce_rx.recv(),
        )
        .await
        .unwrap()
        .unwrap();
        assert_eq!(
            trailing_ev,
            crate::mcp::state::McpDomainEvent::ResourceUpdated(
                "trawangan://chart/active/state".to_string()
            )
        );

        // 15. Uji streaming `subscriptions/listen` end-to-end menerima `notifications/resources/updated`
        let mut sub_res = post_mcp(
            &client,
            &url,
            Some(&token),
            None,
            Some("subscriptions/listen"),
            None,
            json!({
                "jsonrpc": "2.0",
                "id": 12,
                "method": "subscriptions/listen",
                "params": {
                    "_meta": meta_block,
                    "notifications": {
                        "resourcesListChanged": true,
                        "resourceSubscriptions": ["trawangan://alerts/list"]
                    }
                }
            }),
        )
        .await;
        assert_eq!(sub_res.status(), reqwest::StatusCode::OK);
        let first_chunk = tokio::time::timeout(
            std::time::Duration::from_secs(2),
            sub_res.chunk(),
        )
        .await
        .unwrap()
        .unwrap()
        .unwrap();
        let first_text = String::from_utf8_lossy(&first_chunk);
        assert!(first_text.contains("notifications/subscriptions/acknowledged"));

        assert!(ctx.event_bus.emit(crate::mcp::state::McpDomainEvent::ResourceUpdated(
            "trawangan://alerts/list".to_string()
        )));
        let second_chunk = tokio::time::timeout(
            std::time::Duration::from_secs(2),
            sub_res.chunk(),
        )
        .await
        .unwrap()
        .unwrap()
        .unwrap();
        let second_text = String::from_utf8_lossy(&second_chunk);
        assert!(second_text.contains("notifications/resources/updated"));
        assert!(second_text.contains("trawangan://alerts/list"));
        drop(sub_res);

        // 16. Uji penolakan mutasi saat `allowMutations == false` (MCP Mutation Gate)
        let blocked_mut: Value = post_mcp(
            &client,
            &url,
            Some(&token),
            None,
            Some("tools/call"),
            Some("focus_chart_symbol"),
            json!({
                "jsonrpc": "2.0",
                "id": 13,
                "method": "tools/call",
                "params": {
                    "_meta": meta_block,
                    "name": "focus_chart_symbol",
                    "arguments": { "symbol": "ETHUSDT", "timeframe": "4h" }
                }
            }),
        )
        .await
        .json()
        .await
        .unwrap();
        assert_eq!(blocked_mut["result"]["isError"], json!(true));
        assert!(blocked_mut["result"]["structuredContent"]["error"]
            .as_str()
            .unwrap_or("")
            .contains("allowMutations"));

        // 17. Uji guardrail Fase 3 setelah `allowMutations = true`:
        //     batch > 20 coretan ditolak, harga Trade Plan inkonsisten ditolak, & rate limit mutasi 30/menit
        ctx.set_allow_mutations(true);
        let over_batch: Vec<Value> = (0..21)
            .map(|i| json!({ "type": "hline", "price": 90000.0 + i as f64 }))
            .collect();
        let batch_err: Value = post_mcp(
            &client,
            &url,
            Some(&token),
            None,
            Some("tools/call"),
            Some("add_chart_drawings"),
            json!({
                "jsonrpc": "2.0",
                "id": 14,
                "method": "tools/call",
                "params": {
                    "_meta": meta_block,
                    "name": "add_chart_drawings",
                    "arguments": { "drawings": over_batch }
                }
            }),
        )
        .await
        .json()
        .await
        .unwrap();
        assert_eq!(batch_err["result"]["isError"], json!(true));
        assert!(batch_err["result"]["structuredContent"]["error"]
            .as_str()
            .unwrap_or("")
            .contains("20"));

        let plan_err: Value = post_mcp(
            &client,
            &url,
            Some(&token),
            None,
            Some("tools/call"),
            Some("create_trading_plan"),
            json!({
                "jsonrpc": "2.0",
                "id": 15,
                "method": "tools/call",
                "params": {
                    "_meta": meta_block,
                    "name": "create_trading_plan",
                    "arguments": {
                        "symbol": "BTCUSDT",
                        "direction": "LONG",
                        "entry": 90000.0,
                        "stopLoss": 92000.0,
                        "targets": [95000.0]
                    }
                }
            }),
        )
        .await
        .json()
        .await
        .unwrap();
        assert_eq!(plan_err["result"]["isError"], json!(true));
        assert!(plan_err["result"]["structuredContent"]["error"]
            .as_str()
            .unwrap_or("")
            .contains("Stop Loss"));

        // 2 panggilan mutasi validasi di atas sudah memakai 2 dari 30 token kuota mutasi
        for _ in 0..28 {
            assert!(ctx.mutation_rate_limiter.try_acquire("mcp_mutations").is_ok());
        }
        assert!(ctx.mutation_rate_limiter.try_acquire("mcp_mutations").is_err());
        ctx.set_allow_mutations(false);

        // Matikan server & bersihkan direktori uji
        running.cancel.cancel();
        let _ = running.task.await;
        config::remove_runtime_file(&temp_dir);
        assert!(!temp_dir.join(config::MCP_RUNTIME_FILENAME).exists());
        let _ = std::fs::remove_dir_all(&temp_dir);
    }
}
