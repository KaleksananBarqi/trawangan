use super::*;
use super::adapter::{
    close_all_positions_with_adapter, modify_partial_tpsl_price_with_adapter,
    modify_pending_order_with_adapter, shared_http_client,
    upsert_partial_tpsl_with_adapter, BrokerAdapter, BrokerCapabilities,
};
use super::binance::BinanceAdapter;
use super::bitunix::{strip_bitunix_kind_suffix, BitunixAdapter};
use super::mt5::{
    constant_time_eq, dispatch_mt5_command_with_ack, fetch_mt5_candles_from_cache,
    fetch_mt5_history_from_cache, is_local_mt5_loopback, process_mt5_http_request,
    resolve_mt5_account_snapshot, wait_for_mt5_heartbeat, Mt5Cache, Mt5LoopbackAdapter,
};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use tokio::io::AsyncWriteExt;
use tokio::net::TcpListener;

fn test_vault_dir() -> std::path::PathBuf {
    let dir = std::env::temp_dir().join("trawangan_broker_bridge_test_vault");
    let _ = std::fs::create_dir_all(&dir);
    dir
}

fn seal_secret(plain: &str) -> String {
    crate::crypto_vault::seal_secret_in_dir(&test_vault_dir(), plain).unwrap()
}

fn prepare_adapter_from_conn(
    conn: &rusqlite::Connection,
    mt5_state: &Mt5BridgeState,
    broker_id: &str,
    require_verified: bool,
) -> Result<super::adapter::ResolvedBrokerAdapter, String> {
    super::adapter::prepare_adapter_from_conn(
        conn,
        &test_vault_dir(),
        mt5_state,
        broker_id,
        require_verified,
    )
}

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
    assert_eq!(
        parse_local_mt5_loopback(""),
        Some(("127.0.0.1".to_string(), 15555))
    );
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

    let parsed = read_http_request(&mut server)
        .await
        .expect("Harus berhasil membaca body > 32KB");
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
    assert!(
        !stale.connected,
        "Heartbeat > 10s harus otomatis menjadi connected=false"
    );

    let empty_cache = Mt5Cache::default();
    let err = resolve_mt5_account_snapshot(&empty_cache, 110_001, 16555).unwrap_err();
    assert!(
        err.contains("16555"),
        "Pesan error harus memakai port dinamis, bukan 15555: {}",
        err
    );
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
    assert!(
        err_msg.contains("10018"),
        "Harus memuat retcode asli MT5: {}",
        err_msg
    );
    assert!(
        err_msg.contains("Market closed"),
        "Harus memuat pesan error asli MT5: {}",
        err_msg
    );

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
    let (st_sym, _) = call_mt5(&cache, None, "POST", "/mt5-symbols", "tok-2", &sym_payload);
    assert_eq!(st_sym, "HTTP/1.1 200 OK");
    let syms = cache.lock().unwrap().symbols.clone();
    assert_eq!(syms.len(), 1);
    assert_eq!(syms[0].symbol, "XAUUSDm");
    assert_eq!(syms[0].digits, 2);

    // 2. watchSymbols dikembalikan pada /mt5-sync
    cache
        .lock()
        .unwrap()
        .watch_symbols
        .insert("XAUUSDm".to_string());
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

    let candles = rates_future
        .await
        .expect("Candle historis MT5 harus berhasil");
    assert_eq!(candles.len(), 2);
    assert!((candles[1].close - 2652.5).abs() < 1e-9);

    // 4. POST /mt5-ticks memperbarui bid/ask simbol dan mempertahankan case XAUUSDm
    let tick_payload = serde_json::json!({
        "ticks": [
            { "symbol": "XAUUSDm", "timeMs": 1700000905000i64, "bid": 2655.10, "ask": 2655.40, "last": 2655.10, "volume": 3.0 }
        ]
    })
    .to_string();
    let (st_t, _) = call_mt5(&cache, None, "POST", "/mt5-ticks", "tok-2", &tick_payload);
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
    for path in [
        "/mt5-sync",
        "/mt5-ack",
        "/mt5-symbols",
        "/mt5-rates",
        "/mt5-ticks",
    ] {
        let (st, _) = call_mt5(&cache, None, "POST", path, "", "{}");
        assert_eq!(
            st, "HTTP/1.1 401 Unauthorized",
            "{} harus ditolak saat token kosong",
            path
        );
        let (st2, _) = call_mt5(&cache, None, "POST", path, "apa-saja", "{}");
        assert_eq!(st2, "HTTP/1.1 401 Unauthorized");
    }
    assert!(cache.lock().unwrap().summary.is_none());
}

#[test]
fn test_auth_wrong_token_rejected_and_correct_token_passes() {
    let cache = auth_cache("rahasia-1");
    let (bad, _) = call_mt5(
        &cache,
        None,
        "POST",
        "/mt5-sync",
        "rahasia-2",
        r#"{"balance":1}"#,
    );
    assert_eq!(bad, "HTTP/1.1 401 Unauthorized");
    let (prefix, _) = call_mt5(
        &cache,
        None,
        "POST",
        "/mt5-sync",
        "rahasia",
        r#"{"balance":1}"#,
    );
    assert_eq!(prefix, "HTTP/1.1 401 Unauthorized");
    let (ok, _) = call_mt5(
        &cache,
        None,
        "POST",
        "/mt5-sync",
        "rahasia-1",
        r#"{"balance":1}"#,
    );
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
        assert_eq!(
            g.positions[0].take_profit, None,
            "tp 0 berarti tidak diset"
        );
        assert_eq!(g.orders[0].order_id, "112233");
        assert_eq!(g.orders[0].order_type, "LIMIT");
        assert_eq!(g.orders[0].side, "BUY");
        assert_eq!(g.orders[0].take_profit, Some(1.1));
    }

    // Perintah CLOSE parsial yang diantre harus terkirim ke EA dengan ticket string + volume parsial.
    cache
        .lock()
        .unwrap()
        .pending_commands
        .push_back(serde_json::json!({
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
    assert!(
        err.contains("16666"),
        "Pesan error harus memuat port dinamis: {}",
        err
    );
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
    let sync_body = r#"{"currency":"USD","server":"Headway-Demo","balance":10000,"equity":10015,"freeMargin":9900,"positions":[],"orders":[],"protections":[{"ticket":"777","symbol":"XAUUSD","bepEnabled":true,"bepTriggerR":1.0,"bepOffsetPts":2,"bepDone":false,"trailEnabled":true,"trailDistPts":30,"trailStepPts":10,"partialEnabled":true,"partialPrice":0.0,"partialR":1.5,"partialPct":50,"bepAfterPartial":true,"partialDone":false}]}"#;
    let (st_sync, _) = call_mt5(&cache, None, "POST", "/mt5-sync", "tok-v21", sync_body);
    assert_eq!(st_sync, "HTTP/1.1 200 OK");
    {
        let g = cache.lock().unwrap();
        assert_eq!(g.protections.len(), 1);
        assert_eq!(g.protections[0].ticket, "777");
        assert!(g.protections[0].bep_enabled);
        assert!(g.protections[0].trail_enabled);
        assert!(g.protections[0].partial_enabled);
        assert!((g.protections[0].partial_r - 1.5).abs() < 1e-6);
        assert!((g.protections[0].partial_pct - 50.0).abs() < 1e-6);
    }

    // 3. fetch_mt5_history_from_cache -> /mt5-sync (HISTORY) -> /mt5-history
    let cache_bg = Arc::clone(&cache);
    let hist_fut = fetch_mt5_history_from_cache(&cache, 7, 2000);
    tokio::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(15)).await;
        let (_, resp) = call_mt5(
            &cache_bg,
            None,
            "POST",
            "/mt5-sync",
            "tok-v21",
            r#"{"balance":10000}"#,
        );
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
        })
        .to_string();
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
    assert_eq!(
        g.summary.as_ref().and_then(|s| s.ea_version.as_deref()),
        Some("2.12")
    );
    assert_eq!(g.protections.len(), 1);
    assert!((g.protections[0].trail_dist_r - 0.5).abs() < 1e-6);
    assert!((g.protections[0].trail_act_r - 1.5).abs() < 1e-6);
    assert!(g.protections[0].is_pending_armed);
}

#[test]
fn test_t278_gate_validates_verification_and_resolves_capability_profiles() {
    let conn = rusqlite::Connection::open_in_memory().unwrap();
    ensure_broker_table(&conn).unwrap();
    let mt5_state = Mt5BridgeState::new();

    // 1. Belum dikonfigurasi -> Err
    let err_missing = prepare_adapter_from_conn(&conn, &mt5_state, "binance", true)
        .err()
        .expect("Broker kosong harus ditolak");
    assert!(err_missing.contains("belum dikonfigurasi"), "{}", err_missing);

    // 2. Tersimpan tapi belum terverifikasi -> ditolak oleh verified gate, diizinkan unverified gate
    conn.execute(
        "INSERT INTO broker_credentials (broker_id, market_mode, api_key, api_secret_enc, endpoint_url, is_verified, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        rusqlite::params!["binance", "spot", "k-spot", seal_secret("s-spot"), "https://fapi.binance.com", 0i64, 1i64],
    )
    .unwrap();

    let err_unverified = prepare_adapter_from_conn(&conn, &mt5_state, "binance", true)
        .err()
        .expect("Broker belum terverifikasi harus ditolak verified gate");
    assert!(err_unverified.contains("belum terverifikasi"), "{}", err_unverified);

    let spot_adapter = prepare_adapter_from_conn(&conn, &mt5_state, "binance", false)
        .expect("Unverified gate harus mengizinkan proses verifikasi");
    assert_eq!(
        spot_adapter.capabilities(),
        BrokerCapabilities {
            supports_entry_sl_tp: false,
            supports_close_position: false,
            close_requires_volume: false,
            supports_modify_position_tpsl: false,
            supports_modify_pending_order: true,
            supports_partial_tpsl: false,
            supports_trade_history: false,
        }
    );

    // 3. Binance Futures terverifikasi
    conn.execute(
        "UPDATE broker_credentials SET market_mode = 'futures', is_verified = 1 WHERE broker_id = 'binance'",
        [],
    )
    .unwrap();
    let fut_adapter = prepare_adapter_from_conn(&conn, &mt5_state, "binance", true).unwrap();
    assert_eq!(
        fut_adapter.capabilities(),
        BrokerCapabilities {
            supports_entry_sl_tp: false,
            supports_close_position: true,
            close_requires_volume: true,
            supports_modify_position_tpsl: true,
            supports_modify_pending_order: true,
            supports_partial_tpsl: true,
            supports_trade_history: true,
        }
    );

    // 4. Bitunix terverifikasi
    conn.execute(
        "INSERT INTO broker_credentials (broker_id, market_mode, api_key, api_secret_enc, endpoint_url, is_verified, updated_at)
         VALUES ('bitunix', 'futures', 'k-bx', ?1, 'https://fapi.bitunix.com', 1, 1)",
        rusqlite::params![seal_secret("s-bx")],
    )
    .unwrap();
    let bx_adapter = prepare_adapter_from_conn(&conn, &mt5_state, "bitunix", true).unwrap();
    assert_eq!(
        bx_adapter.capabilities(),
        BrokerCapabilities {
            supports_entry_sl_tp: true,
            supports_close_position: true,
            close_requires_volume: true,
            supports_modify_position_tpsl: true,
            supports_modify_pending_order: true,
            supports_partial_tpsl: true,
            supports_trade_history: true,
        }
    );

    // 5. MT5 terverifikasi
    conn.execute(
        "INSERT INTO broker_credentials (broker_id, market_mode, api_key, api_secret_enc, endpoint_url, is_verified, updated_at)
         VALUES ('mt5', 'cfd', '', ?1, 'http://127.0.0.1:15555', 1, 1)",
        rusqlite::params![seal_secret("tok-mt5")],
    )
    .unwrap();
    let mt5_adapter = prepare_adapter_from_conn(&conn, &mt5_state, "mt5", true).unwrap();
    assert_eq!(
        mt5_adapter.capabilities(),
        BrokerCapabilities {
            supports_entry_sl_tp: true,
            supports_close_position: true,
            close_requires_volume: false,
            supports_modify_position_tpsl: true,
            supports_modify_pending_order: true,
            supports_partial_tpsl: true,
            supports_trade_history: true,
        }
    );

    // 6. Broker tidak dikenal
    conn.execute(
        "INSERT INTO broker_credentials (broker_id, market_mode, api_key, api_secret_enc, endpoint_url, is_verified, updated_at)
         VALUES ('unknown_x', 'futures', 'a', 'b', '', 1, 1)",
        [],
    )
    .unwrap();
    let err_unknown = prepare_adapter_from_conn(&conn, &mt5_state, "unknown_x", true)
        .err()
        .expect("Broker tidak dikenal harus ditolak");
    assert!(err_unknown.contains("tidak dikenal"), "{}", err_unknown);
}

#[derive(Debug, Clone)]
struct RecordedHttpRequest {
    method: String,
    path: String,
    query: String,
    headers: HashMap<String, String>,
    body: String,
}

struct MockHttpResponse {
    status_line: &'static str,
    body: String,
}

impl MockHttpResponse {
    fn json(status_line: &'static str, body: serde_json::Value) -> Self {
        Self {
            status_line,
            body: body.to_string(),
        }
    }
}

/// Server HTTP tiruan lokal berbasis `TcpListener::bind("127.0.0.1:0")` dan `read_http_request`.
struct MockHttpServer {
    addr: std::net::SocketAddr,
    recorded: Arc<Mutex<Vec<RecordedHttpRequest>>>,
    task: tokio::task::JoinHandle<()>,
}

impl MockHttpServer {
    async fn start<F>(handler: F) -> Self
    where
        F: Fn(&RecordedHttpRequest) -> MockHttpResponse + Send + Sync + 'static,
    {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let recorded = Arc::new(Mutex::new(Vec::new()));
        let recorded_ref = Arc::clone(&recorded);
        let handler = Arc::new(handler);

        let task = tokio::spawn(async move {
            loop {
                let Ok((mut socket, _)) = listener.accept().await else {
                    break;
                };
                let rec = Arc::clone(&recorded_ref);
                let h = Arc::clone(&handler);
                tokio::spawn(async move {
                    let parsed = match read_http_request(&mut socket).await {
                        Ok(r) => r,
                        Err(_) => return,
                    };
                    let (path_only, query_only) = match parsed.path.split_once('?') {
                        Some((p, q)) => (p.to_string(), q.to_string()),
                        None => (parsed.path.clone(), String::new()),
                    };
                    let req_rec = RecordedHttpRequest {
                        method: parsed.method,
                        path: path_only,
                        query: query_only,
                        headers: parsed.headers,
                        body: parsed.body,
                    };
                    rec.lock().unwrap().push(req_rec.clone());
                    let resp = h(&req_rec);
                    let raw_resp = format!(
                        "{}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                        resp.status_line,
                        resp.body.len(),
                        resp.body
                    );
                    let _ = socket.write_all(raw_resp.as_bytes()).await;
                });
            }
        });

        Self {
            addr,
            recorded,
            task,
        }
    }

    fn base_url(&self) -> String {
        format!("http://{}", self.addr)
    }

    fn requests(&self) -> Vec<RecordedHttpRequest> {
        self.recorded.lock().unwrap().clone()
    }
}

impl Drop for MockHttpServer {
    fn drop(&mut self) {
        self.task.abort();
    }
}

fn verify_binance_hmac_query(query: &str, secret: &str) {
    let (unsigned, sig) = query
        .rsplit_once("&signature=")
        .expect("Query Binance harus diakhiri &signature=...");
    let expected = hmac_sha256_hex(secret, unsigned);
    assert_eq!(sig, expected, "HMAC-SHA256 signature Binance harus valid");
}

#[tokio::test]
async fn test_t278_binance_spot_verify_and_account_state_with_hmac_signature() {
    let server = MockHttpServer::start(|req| {
        if req.path == "/api/v3/account" {
            MockHttpResponse::json(
                "HTTP/1.1 200 OK",
                serde_json::json!({
                    "balances": [
                        { "asset": "BTC", "free": "0.5", "locked": "0.1" },
                        { "asset": "USDT", "free": "1200.50", "locked": "300.25" }
                    ]
                }),
            )
        } else {
            MockHttpResponse::json(
                "HTTP/1.1 404 Not Found",
                serde_json::json!({ "msg": "unexpected path" }),
            )
        }
    })
    .await;

    let cfg = StoredBrokerRow {
        market_mode: "spot".to_string(),
        api_key: "spot-key".to_string(),
        api_secret_plain: "spot-secret".to_string(),
        endpoint_url: String::new(),
        is_verified: true,
    };
    let adapter = BinanceAdapter::with_base_urls(
        shared_http_client().unwrap(),
        cfg,
        server.base_url(),
        "http://127.0.0.1:9",
    );

    let summary = adapter.verify_connection().await.unwrap();
    assert_eq!(summary.broker_id, "binance");
    assert!(summary.connected);
    assert_eq!(summary.currency, "USDT");
    assert!((summary.balance - 1500.75).abs() < 1e-9);
    assert!((summary.equity - 1500.75).abs() < 1e-9);
    assert!((summary.available_margin - 1200.50).abs() < 1e-9);
    assert_eq!(summary.server_info, "Binance Spot REST");

    let (state_summary, positions, orders) = adapter.get_account_state().await.unwrap();
    assert!((state_summary.balance - 1500.75).abs() < 1e-9);
    assert!(positions.is_empty());
    assert!(orders.is_empty());

    let reqs = server.requests();
    assert_eq!(reqs.len(), 2);
    for r in &reqs {
        assert_eq!(r.method, "GET");
        assert_eq!(r.path, "/api/v3/account");
        assert_eq!(
            r.headers.get("x-mbx-apikey").map(String::as_str),
            Some("spot-key")
        );
        verify_binance_hmac_query(&r.query, "spot-secret");
    }

    // Error API Binance Spot dipetakan eksplisit
    let err_server = MockHttpServer::start(|_| {
        MockHttpResponse::json(
            "HTTP/1.1 401 Unauthorized",
            serde_json::json!({ "code": -2015, "msg": "Invalid API-key" }),
        )
    })
    .await;
    let err_adapter = BinanceAdapter::with_base_urls(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "spot".to_string(),
            api_key: "bad-key".to_string(),
            api_secret_plain: "bad-sec".to_string(),
            endpoint_url: String::new(),
            is_verified: false,
        },
        err_server.base_url(),
        "http://127.0.0.1:9",
    );
    let err = err_adapter.verify_connection().await.unwrap_err();
    assert!(err.contains("Invalid API-key"), "{}", err);
}

#[tokio::test]
async fn test_t278_binance_futures_verify_and_account_state_maps_positions_tpsl_and_orders() {
    let server = MockHttpServer::start(|req| match req.path.as_str() {
        "/fapi/v2/account" => MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!({
                "totalWalletBalance": "5000.0",
                "totalMarginBalance": "5125.5",
                "availableBalance": "4800.25"
            }),
        ),
        "/fapi/v2/positionRisk" => MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!([
                {
                    "symbol": "BTCUSDT",
                    "positionAmt": "0.25",
                    "entryPrice": "90000.0",
                    "unRealizedProfit": "125.5",
                    "leverage": "20"
                },
                {
                    "symbol": "ETHUSDT",
                    "positionAmt": "0",
                    "entryPrice": "0",
                    "unRealizedProfit": "0",
                    "leverage": "10"
                }
            ]),
        ),
        "/fapi/v1/openOrders" => MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!([
                {
                    "orderId": 1001,
                    "symbol": "BTCUSDT",
                    "side": "SELL",
                    "type": "STOP_MARKET",
                    "stopPrice": "88000",
                    "price": "0",
                    "origQty": "0",
                    "closePosition": true,
                    "reduceOnly": true
                },
                {
                    "orderId": 1002,
                    "symbol": "BTCUSDT",
                    "side": "SELL",
                    "type": "TAKE_PROFIT_MARKET",
                    "stopPrice": "95000",
                    "price": "0",
                    "origQty": "0",
                    "closePosition": true,
                    "reduceOnly": true
                },
                {
                    "orderId": 1003,
                    "symbol": "BTCUSDT",
                    "side": "SELL",
                    "type": "TAKE_PROFIT_MARKET",
                    "stopPrice": "93000",
                    "price": "0",
                    "origQty": "0.1",
                    "closePosition": false,
                    "reduceOnly": true
                },
                {
                    "orderId": 1004,
                    "symbol": "SOLUSDT",
                    "side": "BUY",
                    "type": "LIMIT",
                    "price": "150.5",
                    "stopPrice": "0",
                    "origQty": "2.5",
                    "closePosition": false,
                    "reduceOnly": false
                }
            ]),
        ),
        _ => MockHttpResponse::json(
            "HTTP/1.1 404 Not Found",
            serde_json::json!({ "msg": "unexpected path" }),
        ),
    })
    .await;

    let cfg = StoredBrokerRow {
        market_mode: "futures".to_string(),
        api_key: "fut-key".to_string(),
        api_secret_plain: "fut-secret".to_string(),
        endpoint_url: String::new(),
        is_verified: true,
    };
    let adapter = BinanceAdapter::with_base_urls(
        shared_http_client().unwrap(),
        cfg,
        "http://127.0.0.1:9",
        server.base_url(),
    );

    let summary = adapter.verify_connection().await.unwrap();
    assert_eq!(summary.server_info, "Binance USDⓈ-M Futures");
    assert!((summary.balance - 5000.0).abs() < 1e-9);
    assert!((summary.equity - 5125.5).abs() < 1e-9);
    assert!((summary.available_margin - 4800.25).abs() < 1e-9);

    let (state_summary, positions, open_orders) = adapter.get_account_state().await.unwrap();
    assert!((state_summary.equity - 5125.5).abs() < 1e-9);

    assert_eq!(positions.len(), 1);
    assert_eq!(positions[0].id, "BTCUSDT:LONG");
    assert_eq!(positions[0].side, "LONG");
    assert!((positions[0].size - 0.25).abs() < 1e-9);
    assert_eq!(positions[0].leverage, Some(20));
    assert_eq!(positions[0].stop_loss, Some(88000.0));
    assert_eq!(positions[0].take_profit, Some(95000.0));

    assert_eq!(open_orders.len(), 1);
    assert_eq!(open_orders[0].order_id, "1004");
    assert_eq!(open_orders[0].symbol, "SOLUSDT");
    assert!((open_orders[0].price - 150.5).abs() < 1e-9);
    assert!((open_orders[0].quantity - 2.5).abs() < 1e-9);

    let reqs = server.requests();
    assert_eq!(reqs.len(), 4);
    for r in &reqs {
        assert_eq!(r.method, "GET");
        assert_eq!(
            r.headers.get("x-mbx-apikey").map(String::as_str),
            Some("fut-key")
        );
        verify_binance_hmac_query(&r.query, "fut-secret");
    }
}

fn verify_bitunix_sha256_headers(req: &RecordedHttpRequest, expected_api_key: &str, secret: &str) {
    assert_eq!(
        req.headers.get("api-key").map(String::as_str),
        Some(expected_api_key)
    );
    let nonce = req.headers.get("nonce").expect("header nonce wajib ada");
    let ts = req
        .headers
        .get("timestamp")
        .expect("header timestamp wajib ada");
    let sign = req.headers.get("sign").expect("header sign wajib ada");

    // Bitunix OpenAPI: parameter query diurutkan alfabetis dan digabung `key + value` tanpa `&`/`=`
    let mut pairs: Vec<(&str, &str)> = req
        .query
        .split('&')
        .filter(|s| !s.is_empty())
        .filter_map(|kv| kv.split_once('='))
        .collect();
    pairs.sort_by(|a, b| a.0.cmp(b.0));
    let query_concat: String = pairs.into_iter().map(|(k, v)| format!("{}{}", k, v)).collect();

    let first_digest = sha256_hex(&format!(
        "{}{}{}{}{}",
        nonce, ts, expected_api_key, query_concat, req.body
    ));
    let expected_sign = sha256_hex(&format!("{}{}", first_digest, secret));
    assert_eq!(sign, &expected_sign, "Signature Bitunix harus cocok");
}

#[tokio::test]
async fn test_t278_bitunix_verify_and_account_state_with_sha256_signature() {
    let server = MockHttpServer::start(|req| match req.path.as_str() {
        "/api/v1/futures/account" => MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!({
                "code": 0,
                "data": {
                    "available": "2400.5",
                    "margin": "600.25",
                    "crossUnrealizedPNL": "120.75"
                }
            }),
        ),
        "/api/v1/futures/position/get_pending_positions" => MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!({
                "code": 0,
                "data": [
                    {
                        "positionId": "pos-1",
                        "symbol": "BTCUSDT",
                        "side": "SELL",
                        "qty": "0.5",
                        "avgOpenPrice": "92000",
                        "unrealizedPNL": "-45.5",
                        "leverage": "10x",
                        "markPrice": "92091",
                        "slPrice": "93500",
                        "tpPrice": "89000"
                    },
                    {
                        "positionId": "pos-zero",
                        "symbol": "ETHUSDT",
                        "side": "BUY",
                        "qty": "0"
                    }
                ]
            }),
        ),
        "/api/v1/futures/trade/get_pending_orders" => MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!({
                "code": 0,
                "data": {
                    "orderList": [
                        {
                            "orderId": "ord-99",
                            "symbol": "SOLUSDT",
                            "side": "BUY",
                            "orderType": "LIMIT",
                            "price": "140.5",
                            "qty": "3.0",
                            "slPrice": "135.0",
                            "tpPrice": "160.0"
                        }
                    ]
                }
            }),
        ),
        _ => MockHttpResponse::json(
            "HTTP/1.1 404 Not Found",
            serde_json::json!({ "code": -1, "msg": "unexpected path" }),
        ),
    })
    .await;

    let cfg = StoredBrokerRow {
        market_mode: "futures".to_string(),
        api_key: "bx-key".to_string(),
        api_secret_plain: "bx-secret".to_string(),
        endpoint_url: server.base_url(),
        is_verified: true,
    };
    let adapter = BitunixAdapter::with_base_url(shared_http_client().unwrap(), cfg, server.base_url());

    let summary = adapter.verify_connection().await.unwrap();
    assert_eq!(summary.broker_id, "bitunix");
    assert!((summary.balance - 3000.75).abs() < 1e-9);
    assert!((summary.equity - 3121.5).abs() < 1e-9);
    assert!((summary.available_margin - 2400.5).abs() < 1e-9);
    assert_eq!(summary.server_info, "Bitunix Perpetual OpenAPI");

    let (state_summary, positions, orders) = adapter.get_account_state().await.unwrap();
    assert!((state_summary.equity - 3121.5).abs() < 1e-9);
    assert_eq!(positions.len(), 1);
    assert_eq!(positions[0].id, "pos-1");
    assert_eq!(positions[0].side, "SHORT");
    assert!((positions[0].size - 0.5).abs() < 1e-9);
    assert_eq!(positions[0].leverage, Some(10));
    assert_eq!(positions[0].stop_loss, Some(93500.0));
    assert_eq!(positions[0].take_profit, Some(89000.0));

    assert_eq!(orders.len(), 1);
    assert_eq!(orders[0].order_id, "ord-99");
    assert_eq!(orders[0].symbol, "SOLUSDT");
    assert_eq!(orders[0].side, "BUY");
    assert_eq!(orders[0].order_type, "LIMIT");
    assert!((orders[0].price - 140.5).abs() < 1e-9);
    assert!((orders[0].quantity - 3.0).abs() < 1e-9);
    assert_eq!(orders[0].stop_loss, Some(135.0));
    assert_eq!(orders[0].take_profit, Some(160.0));

    let reqs = server.requests();
    assert_eq!(reqs.len(), 4);
    for r in &reqs {
        verify_bitunix_sha256_headers(r, "bx-key", "bx-secret");
    }

    // Error code Bitunix non-zero dipetakan eksplisit
    let err_server = MockHttpServer::start(|_| {
        MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!({ "code": 10002, "msg": "Invalid signature" }),
        )
    })
    .await;
    let err_adapter = BitunixAdapter::with_base_url(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "futures".to_string(),
            api_key: "bx-key".to_string(),
            api_secret_plain: "wrong".to_string(),
            endpoint_url: err_server.base_url(),
            is_verified: false,
        },
        err_server.base_url(),
    );
    let err = err_adapter.verify_connection().await.unwrap_err();
    assert!(err.contains("Invalid signature"), "{}", err);
}

#[tokio::test]
async fn test_t278_mt5_adapter_loopback_and_http_fallback_account_state() {
    // 1. Jalur Loopback: listener lokal + /mt5-sync nyata melalui TCP loopback
    let probe = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = probe.local_addr().unwrap().port();
    drop(probe);

    let endpoint = format!("http://127.0.0.1:{}", port);
    let mt5_state = Mt5BridgeState::new();
    let cfg_loop = StoredBrokerRow {
        market_mode: "cfd".to_string(),
        api_key: String::new(),
        api_secret_plain: "tok-loop".to_string(),
        endpoint_url: endpoint.clone(),
        is_verified: true,
    };
    let loop_adapter =
        Mt5LoopbackAdapter::new(shared_http_client().unwrap(), cfg_loop, mt5_state.clone());

    let sync_url = format!("{}/mt5-sync", endpoint);
    let sync_client = shared_http_client().unwrap();
    let ea_task = tokio::spawn(async move {
        let payload = serde_json::json!({
            "eaVersion": "2.12",
            "currency": "USD",
            "server": "Exness-MT5Trial",
            "balance": 5000.0,
            "equity": 5075.0,
            "freeMargin": 4900.0,
            "positions": [
                {
                    "ticket": 10001,
                    "symbol": "XAUUSDm",
                    "side": "BUY",
                    "volume": 0.1,
                    "priceOpen": 2650.0,
                    "priceCurrent": 2657.5,
                    "profit": 75.0,
                    "sl": 2640.0,
                    "tp": 2680.0
                }
            ],
            "orders": [
                {
                    "ticket": 20002,
                    "symbol": "EURUSD",
                    "side": "SELL",
                    "type": "LIMIT",
                    "price": 1.095,
                    "volume": 0.2
                }
            ]
        });
        // Tunggu listener loopback siap bind
        for _ in 0..20 {
            if let Ok(resp) = sync_client
                .post(&sync_url)
                .header("X-Trawangan-Token", "tok-loop")
                .json(&payload)
                .send()
                .await
            {
                if resp.status().is_success() {
                    return;
                }
            }
            tokio::time::sleep(std::time::Duration::from_millis(25)).await;
        }
        panic!("EA simulasi gagal mengirim /mt5-sync ke listener loopback");
    });

    let summary = loop_adapter.verify_connection().await.unwrap();
    ea_task.await.unwrap();
    assert_eq!(summary.broker_id, "mt5");
    assert_eq!(summary.ea_version.as_deref(), Some("2.12"));
    assert!((summary.balance - 5000.0).abs() < 1e-9);

    let (state_summary, positions, orders) = loop_adapter.get_account_state().await.unwrap();
    assert!(state_summary.connected);
    assert_eq!(positions.len(), 1);
    assert_eq!(positions[0].id, "10001");
    assert_eq!(orders.len(), 1);
    assert_eq!(orders[0].order_id, "20002");

    // 2. Jalur fallback HTTP non-loopback (/account & /positions)
    let server = MockHttpServer::start(|req| match req.path.as_str() {
        "/account" => MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!({
                "currency": "USD",
                "balance": 3000.0,
                "equity": 3050.0,
                "freeMargin": 2800.0,
                "server": "Remote-MT5",
                "eaVersion": "2.12"
            }),
        ),
        "/positions" => MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!({
                "positions": [
                    { "ticket": 301, "symbol": "GBPUSD", "side": "SELL", "volume": 0.2, "priceOpen": 1.27, "profit": 50.0 }
                ],
                "orders": [
                    { "ticket": 401, "symbol": "USDJPY", "side": "BUY", "type": "STOP", "price": 152.0, "volume": 0.1 }
                ]
            }),
        ),
        _ => MockHttpResponse::json(
            "HTTP/1.1 404 Not Found",
            serde_json::json!({ "error": "not found" }),
        ),
    })
    .await;

    let http_adapter = Mt5LoopbackAdapter::with_http_endpoint_only(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "cfd".to_string(),
            api_key: String::new(),
            api_secret_plain: "tok-http".to_string(),
            endpoint_url: server.base_url(),
            is_verified: true,
        },
        mt5_state,
    );

    let http_summary = http_adapter.verify_connection().await.unwrap();
    assert_eq!(http_summary.server_info, "Remote-MT5");
    let (_, http_pos, http_ord) = http_adapter.get_account_state().await.unwrap();
    assert_eq!(http_pos.len(), 1);
    assert_eq!(http_pos[0].id, "301");
    assert_eq!(http_ord.len(), 1);
    assert_eq!(http_ord[0].order_id, "401");

    for r in &server.requests() {
        assert_eq!(
            r.headers.get("x-trawangan-token").map(String::as_str),
            Some("tok-http")
        );
    }
}

#[tokio::test]
async fn test_t278_verify_and_get_state_flow_with_sqlite_gate() {
    let server = MockHttpServer::start(|req| match req.path.as_str() {
        "/api/v3/account" => MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!({
                "balances": [{ "asset": "USDT", "free": "750.0", "locked": "50.0" }]
            }),
        ),
        _ => MockHttpResponse::json("HTTP/1.1 404 Not Found", serde_json::json!({})),
    })
    .await;

    let conn = rusqlite::Connection::open_in_memory().unwrap();
    ensure_broker_table(&conn).unwrap();
    conn.execute(
        "INSERT INTO broker_credentials (broker_id, market_mode, api_key, api_secret_enc, endpoint_url, is_verified, updated_at)
         VALUES ('binance', 'spot', 'k1', ?1, ?2, 0, 1)",
        rusqlite::params![seal_secret("s1"), server.base_url()],
    )
    .unwrap();

    let mt5_state = Mt5BridgeState::new();
    assert!(prepare_adapter_from_conn(&conn, &mt5_state, "binance", true).is_err());

    let unverified = prepare_adapter_from_conn(&conn, &mt5_state, "binance", false).unwrap();
    let summary = unverified.verify_connection().await.unwrap();
    assert!((summary.balance - 800.0).abs() < 1e-9);

    mark_broker_verified(&conn, "binance").unwrap();

    let verified = prepare_adapter_from_conn(&conn, &mt5_state, "binance", true).unwrap();
    let (acc, pos, ord) = verified.get_account_state().await.unwrap();
    assert!((acc.balance - 800.0).abs() < 1e-9);
    assert!(pos.is_empty());
    assert!(ord.is_empty());
}

#[tokio::test]
async fn test_t278_mt5_adapter_loopback_and_http_fallback() {
    // 1. Jalur Loopback in-process: pilih port bebas terlebih dahulu agar tidak bentrok port 15555
    let probe = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let free_port = probe.local_addr().unwrap().port();
    drop(probe);

    let mt5_state = Mt5BridgeState::new();
    let sync_body = serde_json::json!({
        "eaVersion": "2.12",
        "currency": "USD",
        "server": "Exness-MT5Real",
        "balance": 12500.0,
        "equity": 12650.5,
        "freeMargin": 11900.0,
        "positions": [
            { "ticket": 7001, "symbol": "XAUUSDm", "side": "BUY", "volume": 0.2, "priceOpen": 2650.0, "priceCurrent": 2655.0, "profit": 100.0, "sl": 2640.0, "tp": 2680.0 }
        ],
        "orders": [
            { "ticket": 7002, "symbol": "EURUSD", "side": "SELL", "type": "LIMIT", "price": 1.0950, "volume": 0.1 }
        ]
    })
    .to_string();
    {
        let mut g = mt5_state.cache.lock().unwrap();
        g.expected_token = "tok-loop".to_string();
    }
    let (st, _) = call_mt5(
        &mt5_state.cache,
        None,
        "POST",
        "/mt5-sync",
        "tok-loop",
        &sync_body,
    );
    assert_eq!(st, "HTTP/1.1 200 OK");

    let loopback_adapter = Mt5LoopbackAdapter::new(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "cfd".to_string(),
            api_key: String::new(),
            api_secret_plain: "tok-loop".to_string(),
            endpoint_url: format!("http://127.0.0.1:{}", free_port),
            is_verified: true,
        },
        mt5_state.clone(),
    );

    let summary = loopback_adapter.verify_connection().await.unwrap();
    assert_eq!(summary.broker_id, "mt5");
    assert_eq!(summary.server_info, "Exness-MT5Real");
    assert_eq!(summary.ea_version.as_deref(), Some("2.12"));

    let (state_summary, positions, orders) = loopback_adapter.get_account_state().await.unwrap();
    assert!((state_summary.equity - 12650.5).abs() < 1e-9);
    assert_eq!(positions.len(), 1);
    assert_eq!(positions[0].id, "7001");
    assert_eq!(orders.len(), 1);
    assert_eq!(orders[0].order_id, "7002");

    // 2. Jalur non-loopback HTTP fallback (memakai 127.0.0.2 agar tidak dianggap loopback EA lokal)
    let listener = TcpListener::bind("127.0.0.2:0").await.unwrap();
    let http_addr = listener.local_addr().unwrap();
    let http_task = tokio::spawn(async move {
        loop {
            let Ok((mut socket, _)) = listener.accept().await else {
                break;
            };
            tokio::spawn(async move {
                let Ok(req) = read_http_request(&mut socket).await else {
                    return;
                };
                assert_eq!(req.token, "tok-remote");
                let body = match req.path.as_str() {
                    "/account" => serde_json::json!({
                        "currency": "EUR",
                        "balance": 3000.0,
                        "equity": 3050.0,
                        "freeMargin": 2900.0,
                        "server": "Remote-MT5",
                        "eaVersion": "2.12"
                    })
                    .to_string(),
                    "/positions" => serde_json::json!({
                        "positions": [
                            { "ticket": 8801, "symbol": "GBPUSD", "side": "SELL", "volume": 0.3, "priceOpen": 1.26, "profit": 50.0 }
                        ],
                        "orders": []
                    })
                    .to_string(),
                    _ => "{}".to_string(),
                };
                let resp = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    body.len(),
                    body
                );
                let _ = socket.write_all(resp.as_bytes()).await;
            });
        }
    });

    let remote_adapter = Mt5LoopbackAdapter::new(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "cfd".to_string(),
            api_key: String::new(),
            api_secret_plain: "tok-remote".to_string(),
            endpoint_url: format!("http://{}", http_addr),
            is_verified: true,
        },
        Mt5BridgeState::new(),
    );
    let remote_summary = remote_adapter.verify_connection().await.unwrap();
    assert_eq!(remote_summary.currency, "EUR");
    assert_eq!(remote_summary.server_info, "Remote-MT5");
    let (_, remote_pos, remote_ord) = remote_adapter.get_account_state().await.unwrap();
    assert_eq!(remote_pos.len(), 1);
    assert_eq!(remote_pos[0].id, "8801");
    assert!(remote_ord.is_empty());
    http_task.abort();
}

#[tokio::test]
async fn test_t278_verify_then_account_state_lifecycle_via_gate() {
    let server = MockHttpServer::start(|req| match req.path.as_str() {
        "/fapi/v2/account" => MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!({
                "totalWalletBalance": "1000.0",
                "totalMarginBalance": "1000.0",
                "availableBalance": "1000.0"
            }),
        ),
        "/fapi/v2/positionRisk" => MockHttpResponse::json("HTTP/1.1 200 OK", serde_json::json!([])),
        "/fapi/v1/openOrders" => MockHttpResponse::json("HTTP/1.1 200 OK", serde_json::json!([])),
        _ => MockHttpResponse::json("HTTP/1.1 404 Not Found", serde_json::json!({})),
    })
    .await;

    let conn = rusqlite::Connection::open_in_memory().unwrap();
    ensure_broker_table(&conn).unwrap();
    let mt5_state = Mt5BridgeState::new();
    conn.execute(
        "INSERT INTO broker_credentials (broker_id, market_mode, api_key, api_secret_enc, endpoint_url, is_verified, updated_at)
         VALUES (?1, 'futures', ?2, ?3, ?4, 0, 1)",
        rusqlite::params!["binance", "k-life", seal_secret("s-life"), server.base_url()],
    )
    .unwrap();

    // Sebelum verifikasi: verified gate menolak
    assert!(prepare_adapter_from_conn(&conn, &mt5_state, "binance", true).is_err());

    // Alur verifikasi: unverified gate -> verify_connection -> mark_broker_verified
    let unverified = prepare_adapter_from_conn(&conn, &mt5_state, "binance", false).unwrap();
    let summary = unverified.verify_connection().await.unwrap();
    assert_eq!(summary.broker_id, "binance");
    mark_broker_verified(&conn, "binance").unwrap();

    // Setelah verifikasi: verified gate mengizinkan get_account_state
    let verified = prepare_adapter_from_conn(&conn, &mt5_state, "binance", true).unwrap();
    let (state_summary, state_summary_pos, state_summary_ord) = verified.get_account_state().await.unwrap();
    assert!((state_summary.balance - 1000.0).abs() < 1e-9);
    assert!(state_summary_pos.is_empty());
    assert!(state_summary_ord.is_empty());
}

#[tokio::test]
async fn test_t278_mt5_adapter_error_paths_and_sqlite_gate_flow() {
    // 1. Loopback belum menerima heartbeat -> get_account_state menolak dengan pesan port yang jelas
    let probe = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let free_port = probe.local_addr().unwrap().port();
    drop(probe);

    let conn = rusqlite::Connection::open_in_memory().unwrap();
    ensure_broker_table(&conn).unwrap();
    let mt5_state = Mt5BridgeState::new();
    conn.execute(
        "INSERT INTO broker_credentials (broker_id, market_mode, api_key, api_secret_enc, endpoint_url, is_verified, updated_at)
         VALUES ('mt5', 'cfd', '', ?1, ?2, 1, 1)",
        rusqlite::params![seal_secret("tok-empty"), format!("http://127.0.0.1:{}", free_port)],
    )
    .unwrap();

    let adapter = prepare_adapter_from_conn(&conn, &mt5_state, "mt5", true).unwrap();
    let missing_err = adapter.get_account_state().await.unwrap_err();
    assert!(
        missing_err.contains("Belum ada heartbeat") && missing_err.contains(&free_port.to_string()),
        "{}",
        missing_err
    );

    // 2. HTTP fallback 401 -> memetakan pesan error MT5 Bridge secara eksplisit
    let err_server = MockHttpServer::start(|_| {
        MockHttpResponse::json(
            "HTTP/1.1 401 Unauthorized",
            serde_json::json!({ "error": "Token MT5 tidak valid" }),
        )
    })
    .await;

    let http_err_adapter = Mt5LoopbackAdapter::with_http_endpoint_only(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "cfd".to_string(),
            api_key: String::new(),
            api_secret_plain: "wrong-token".to_string(),
            endpoint_url: err_server.base_url(),
            is_verified: false,
        },
        Mt5BridgeState::new(),
    );
    let err = http_err_adapter.verify_connection().await.unwrap_err();
    assert!(err.contains("MT5 Bridge Error: Token MT5 tidak valid"), "{}", err);
}

#[tokio::test]
async fn test_t279_binance_place_cancel_and_explicit_sl_tp_rejection() {
    let server = MockHttpServer::start(|req| match (req.method.as_str(), req.path.as_str()) {
        ("POST", "/api/v3/order") => MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!({ "orderId": 123456, "status": "NEW" }),
        ),
        ("DELETE", "/api/v3/order") => MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!({ "orderId": 123456, "status": "CANCELED" }),
        ),
        ("POST", "/fapi/v1/leverage") => MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!({ "leverage": 25, "symbol": "ETHUSDT" }),
        ),
        ("POST", "/fapi/v1/order") => MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!({ "orderId": 789012, "status": "FILLED" }),
        ),
        ("DELETE", "/fapi/v1/order") => MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!({ "orderId": 789012, "status": "CANCELED" }),
        ),
        _ => MockHttpResponse::json(
            "HTTP/1.1 404 Not Found",
            serde_json::json!({ "msg": "unexpected path" }),
        ),
    })
    .await;

    let spot_adapter = BinanceAdapter::with_base_urls(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "spot".to_string(),
            api_key: "spot-k".to_string(),
            api_secret_plain: "spot-s".to_string(),
            endpoint_url: String::new(),
            is_verified: true,
        },
        server.base_url(),
        "http://127.0.0.1:9",
    );

    let fut_adapter = BinanceAdapter::with_base_urls(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "futures".to_string(),
            api_key: "fut-k".to_string(),
            api_secret_plain: "fut-s".to_string(),
            endpoint_url: String::new(),
            is_verified: true,
        },
        "http://127.0.0.1:9",
        server.base_url(),
    );

    // 1. Tolak eksplisit SL/TP pada Binance Spot & Futures tanpa mengirim HTTP request
    let sl_err = spot_adapter
        .place_order(&ManualOrderRequest {
            broker_id: "binance".to_string(),
            symbol: "BTCUSDT".to_string(),
            side: "BUY".to_string(),
            order_type: "LIMIT".to_string(),
            quantity: 0.1,
            price: Some(90000.0),
            stop_loss: Some(85000.0),
            take_profit: None,
            leverage: None,
        })
        .await
        .unwrap_err();
    assert!(
        sl_err.contains("Stop Loss") && sl_err.contains("belum mendukung"),
        "Error penolakan SL Binance harus eksplisit: {}",
        sl_err
    );

    let tp_err = fut_adapter
        .place_order(&ManualOrderRequest {
            broker_id: "binance".to_string(),
            symbol: "ETHUSDT".to_string(),
            side: "BUY".to_string(),
            order_type: "MARKET".to_string(),
            quantity: 1.0,
            price: None,
            stop_loss: None,
            take_profit: Some(4000.0),
            leverage: Some(10),
        })
        .await
        .unwrap_err();
    assert!(
        tp_err.contains("Stop Loss") && tp_err.contains("belum mendukung"),
        "Error penolakan TP Binance harus eksplisit: {}",
        tp_err
    );
    assert!(
        server.requests().is_empty(),
        "Order dengan SL/TP pada Binance tidak boleh mengirim request ke bursa"
    );

    // 2. Validasi dasar quantity & harga LIMIT
    let qty_err = fut_adapter
        .place_order(&ManualOrderRequest {
            broker_id: "binance".to_string(),
            symbol: "ETHUSDT".to_string(),
            side: "BUY".to_string(),
            order_type: "MARKET".to_string(),
            quantity: 0.0,
            price: None,
            stop_loss: None,
            take_profit: None,
            leverage: None,
        })
        .await
        .unwrap_err();
    assert!(qty_err.contains("Quantity / Lot"), "{}", qty_err);

    let limit_err = spot_adapter
        .place_order(&ManualOrderRequest {
            broker_id: "binance".to_string(),
            symbol: "BTCUSDT".to_string(),
            side: "BUY".to_string(),
            order_type: "LIMIT".to_string(),
            quantity: 0.1,
            price: Some(0.0),
            stop_loss: None,
            take_profit: None,
            leverage: None,
        })
        .await
        .unwrap_err();
    assert!(limit_err.contains("Harga LIMIT"), "{}", limit_err);
    assert!(server.requests().is_empty());

    // 3. Spot LIMIT BUY & Cancel
    let spot_resp = spot_adapter
        .place_order(&ManualOrderRequest {
            broker_id: "binance".to_string(),
            symbol: "BINANCE:BTC/USDT".to_string(),
            side: "buy".to_string(),
            order_type: "limit".to_string(),
            quantity: 0.5,
            price: Some(90000.0),
            stop_loss: None,
            take_profit: None,
            leverage: None,
        })
        .await
        .unwrap();
    assert!(spot_resp.success);
    assert_eq!(spot_resp.order_id, "123456");

    let spot_cancel = spot_adapter.cancel_order("BINANCE:BTC/USDT", "123456").await.unwrap();
    assert!(spot_cancel.contains("123456"), "{}", spot_cancel);

    // 4. Futures MARKET SELL + leverage 25 & Cancel (stop_loss: Some(0.0) dianggap kosong)
    let fut_resp = fut_adapter
        .place_order(&ManualOrderRequest {
            broker_id: "binance".to_string(),
            symbol: "ETHUSDT.P".to_string(),
            side: "SELL".to_string(),
            order_type: "MARKET".to_string(),
            quantity: 1.5,
            price: None,
            stop_loss: Some(0.0),
            take_profit: None,
            leverage: Some(25),
        })
        .await
        .unwrap();
    assert!(fut_resp.success);
    assert_eq!(fut_resp.order_id, "789012");

    let fut_cancel = fut_adapter.cancel_order("ETHUSDT.P", "789012").await.unwrap();
    assert!(fut_cancel.contains("789012"), "{}", fut_cancel);

    let reqs = server.requests();
    assert_eq!(reqs.len(), 5);
    assert_eq!((reqs[0].method.as_str(), reqs[0].path.as_str()), ("POST", "/api/v3/order"));
    assert!(reqs[0].query.contains("symbol=BTCUSDT"));
    assert!(reqs[0].query.contains("side=BUY"));
    assert!(reqs[0].query.contains("type=LIMIT"));
    assert!(reqs[0].query.contains("timeInForce=GTC"));
    assert!(reqs[0].query.contains("price=90000"));
    assert_eq!(reqs[0].headers.get("x-mbx-apikey").map(String::as_str), Some("spot-k"));
    verify_binance_hmac_query(&reqs[0].query, "spot-s");

    assert_eq!((reqs[1].method.as_str(), reqs[1].path.as_str()), ("DELETE", "/api/v3/order"));
    assert!(reqs[1].query.contains("symbol=BTCUSDT"));
    assert!(reqs[1].query.contains("orderId=123456"));
    verify_binance_hmac_query(&reqs[1].query, "spot-s");

    assert_eq!((reqs[2].method.as_str(), reqs[2].path.as_str()), ("POST", "/fapi/v1/leverage"));
    assert!(reqs[2].query.contains("symbol=ETHUSDT"));
    assert!(reqs[2].query.contains("leverage=25"));
    verify_binance_hmac_query(&reqs[2].query, "fut-s");

    assert_eq!((reqs[3].method.as_str(), reqs[3].path.as_str()), ("POST", "/fapi/v1/order"));
    assert!(reqs[3].query.contains("symbol=ETHUSDT"));
    assert!(reqs[3].query.contains("side=SELL"));
    assert!(reqs[3].query.contains("type=MARKET"));
    verify_binance_hmac_query(&reqs[3].query, "fut-s");

    assert_eq!((reqs[4].method.as_str(), reqs[4].path.as_str()), ("DELETE", "/fapi/v1/order"));
    assert!(reqs[4].query.contains("symbol=ETHUSDT"));
    assert!(reqs[4].query.contains("orderId=789012"));
    verify_binance_hmac_query(&reqs[4].query, "fut-s");

    // 5. Error mapping place & cancel Binance
    let err_server = MockHttpServer::start(|req| match (req.method.as_str(), req.path.as_str()) {
        ("POST", "/fapi/v1/order") => MockHttpResponse::json(
            "HTTP/1.1 400 Bad Request",
            serde_json::json!({ "code": -2010, "msg": "Account has insufficient balance" }),
        ),
        ("DELETE", "/fapi/v1/order") => MockHttpResponse::json(
            "HTTP/1.1 400 Bad Request",
            serde_json::json!({ "code": -2011, "msg": "Unknown order sent." }),
        ),
        _ => MockHttpResponse::json("HTTP/1.1 404 Not Found", serde_json::json!({})),
    })
    .await;

    let err_adapter = BinanceAdapter::with_base_urls(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "futures".to_string(),
            api_key: "fut-k".to_string(),
            api_secret_plain: "fut-s".to_string(),
            endpoint_url: String::new(),
            is_verified: true,
        },
        "http://127.0.0.1:9",
        err_server.base_url(),
    );

    let order_err = err_adapter
        .place_order(&ManualOrderRequest {
            broker_id: "binance".to_string(),
            symbol: "BTCUSDT".to_string(),
            side: "BUY".to_string(),
            order_type: "MARKET".to_string(),
            quantity: 1.0,
            price: None,
            stop_loss: None,
            take_profit: None,
            leverage: None,
        })
        .await
        .unwrap_err();
    assert!(order_err.contains("Binance Order Error: Account has insufficient balance"), "{}", order_err);

    let cancel_err = err_adapter.cancel_order("BTCUSDT", "999").await.unwrap_err();
    assert!(
        cancel_err.contains("Gagal membatalkan order Binance")
            && cancel_err.contains("Unknown order sent."),
        "{}",
        cancel_err
    );
}

#[tokio::test]
async fn test_t279_bitunix_place_and_cancel_orders_with_sha256_headers() {
    let server = MockHttpServer::start(|req| match (req.method.as_str(), req.path.as_str()) {
        ("POST", "/api/v1/futures/trade/place_order") => MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!({
                "code": 0,
                "data": { "orderId": "bx-ord-1" }
            }),
        ),
        ("POST", "/api/v1/futures/trade/cancel_orders") => MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!({
                "code": 0,
                "data": { "successList": [{ "orderId": "bx-ord-1" }] }
            }),
        ),
        _ => MockHttpResponse::json(
            "HTTP/1.1 404 Not Found",
            serde_json::json!({ "code": -1, "msg": "unexpected path" }),
        ),
    })
    .await;

    let adapter = BitunixAdapter::with_base_url(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "futures".to_string(),
            api_key: "bx-k".to_string(),
            api_secret_plain: "bx-s".to_string(),
            endpoint_url: server.base_url(),
            is_verified: true,
        },
        server.base_url(),
    );

    // 1. Validasi dasar quantity & harga LIMIT
    let qty_err = adapter
        .place_order(&ManualOrderRequest {
            broker_id: "bitunix".to_string(),
            symbol: "BTCUSDT".to_string(),
            side: "BUY".to_string(),
            order_type: "MARKET".to_string(),
            quantity: -1.0,
            price: None,
            stop_loss: None,
            take_profit: None,
            leverage: None,
        })
        .await
        .unwrap_err();
    assert!(qty_err.contains("Quantity / Lot"), "{}", qty_err);

    let limit_err = adapter
        .place_order(&ManualOrderRequest {
            broker_id: "bitunix".to_string(),
            symbol: "BTCUSDT".to_string(),
            side: "BUY".to_string(),
            order_type: "LIMIT".to_string(),
            quantity: 0.25,
            price: None,
            stop_loss: None,
            take_profit: None,
            leverage: None,
        })
        .await
        .unwrap_err();
    assert!(limit_err.contains("Harga LIMIT"), "{}", limit_err);
    assert!(server.requests().is_empty());

    // 2. LIMIT BUY dengan SL/TP
    let resp_limit = adapter
        .place_order(&ManualOrderRequest {
            broker_id: "bitunix".to_string(),
            symbol: "BITUNIX:BTC/USDT".to_string(),
            side: "buy".to_string(),
            order_type: "limit".to_string(),
            quantity: 0.25,
            price: Some(91500.0),
            stop_loss: Some(88000.0),
            take_profit: Some(96000.0),
            leverage: None,
        })
        .await
        .unwrap();
    assert!(resp_limit.success);
    assert_eq!(resp_limit.order_id, "bx-ord-1");

    // 3. MARKET SELL tanpa SL/TP
    let resp_mkt = adapter
        .place_order(&ManualOrderRequest {
            broker_id: "bitunix".to_string(),
            symbol: "ETHUSDT-PERP".to_string(),
            side: "SELL".to_string(),
            order_type: "MARKET".to_string(),
            quantity: 2.0,
            price: None,
            stop_loss: Some(0.0),
            take_profit: None,
            leverage: None,
        })
        .await
        .unwrap();
    assert!(resp_mkt.success);
    assert_eq!(resp_mkt.order_id, "bx-ord-1");

    // 4. Cancel order
    let cancel_msg = adapter
        .cancel_order("BITUNIX:BTC/USDT", " bx-ord-1 ")
        .await
        .unwrap();
    assert!(cancel_msg.contains("bx-ord-1"), "{}", cancel_msg);

    let reqs = server.requests();
    assert_eq!(reqs.len(), 3);
    for r in &reqs {
        verify_bitunix_sha256_headers(r, "bx-k", "bx-s");
    }

    let body0: serde_json::Value = serde_json::from_str(&reqs[0].body).unwrap();
    assert_eq!(body0["symbol"], "BTCUSDT");
    assert_eq!(body0["side"], "BUY");
    assert_eq!(body0["tradeSide"], "OPEN");
    assert_eq!(body0["orderType"], "LIMIT");
    assert_eq!(body0["qty"], "0.25");
    assert_eq!(body0["price"], "91500");
    assert_eq!(body0["effect"], "GTC");
    assert_eq!(body0["slPrice"], "88000");
    assert_eq!(body0["tpPrice"], "96000");

    let body1: serde_json::Value = serde_json::from_str(&reqs[1].body).unwrap();
    assert_eq!(body1["symbol"], "ETHUSDT");
    assert_eq!(body1["side"], "SELL");
    assert_eq!(body1["orderType"], "MARKET");
    assert!(body1.get("price").is_none());
    assert!(body1.get("slPrice").is_none());
    assert!(body1.get("tpPrice").is_none());

    let body2: serde_json::Value = serde_json::from_str(&reqs[2].body).unwrap();
    assert_eq!(body2["symbol"], "BTCUSDT");
    assert_eq!(body2["orderList"][0]["orderId"], "bx-ord-1");

    // 5. Error mapping Bitunix place & cancel
    let err_server = MockHttpServer::start(|req| match req.path.as_str() {
        "/api/v1/futures/trade/place_order" => MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!({ "code": 20003, "msg": "Insufficient margin" }),
        ),
        "/api/v1/futures/trade/cancel_orders" => MockHttpResponse::json(
            "HTTP/1.1 400 Bad Request",
            serde_json::json!({ "code": 20008, "msg": "Order already closed" }),
        ),
        _ => MockHttpResponse::json("HTTP/1.1 404 Not Found", serde_json::json!({})),
    })
    .await;

    let err_adapter = BitunixAdapter::with_base_url(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "futures".to_string(),
            api_key: "bx-k".to_string(),
            api_secret_plain: "bx-s".to_string(),
            endpoint_url: err_server.base_url(),
            is_verified: true,
        },
        err_server.base_url(),
    );

    let place_err = err_adapter
        .place_order(&ManualOrderRequest {
            broker_id: "bitunix".to_string(),
            symbol: "BTCUSDT".to_string(),
            side: "BUY".to_string(),
            order_type: "MARKET".to_string(),
            quantity: 1.0,
            price: None,
            stop_loss: None,
            take_profit: None,
            leverage: None,
        })
        .await
        .unwrap_err();
    assert!(place_err.contains("Bitunix Order Error: Insufficient margin"), "{}", place_err);

    let cancel_err = err_adapter.cancel_order("BTCUSDT", "bx-ord-1").await.unwrap_err();
    assert!(cancel_err.contains("Bitunix Cancel Error: Order already closed"), "{}", cancel_err);
}

#[tokio::test]
async fn test_t279_mt5_adapter_place_and_cancel_order_loopback_and_http_fallback() {
    // 1. Jalur Loopback in-process
    let probe = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let free_port = probe.local_addr().unwrap().port();
    drop(probe);

    let mt5_state = Mt5BridgeState::new();
    let adapter = Mt5LoopbackAdapter::new(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "cfd".to_string(),
            api_key: String::new(),
            api_secret_plain: "tok-279".to_string(),
            endpoint_url: format!("http://127.0.0.1:{}", free_port),
            is_verified: true,
        },
        mt5_state.clone(),
    );

    // Validasi STOP tanpa harga & quantity <= 0
    let stop_err = adapter
        .place_order(&ManualOrderRequest {
            broker_id: "mt5".to_string(),
            symbol: "XAUUSDm".to_string(),
            side: "BUY".to_string(),
            order_type: "STOP".to_string(),
            quantity: 0.1,
            price: None,
            stop_loss: None,
            take_profit: None,
            leverage: None,
        })
        .await
        .unwrap_err();
    assert!(stop_err.contains("Harga STOP"), "{}", stop_err);

    // Simulasi EA MT5 menerima ORDER via /mt5-sync lalu membalas /mt5-ack
    let cache_order = Arc::clone(&mt5_state.cache);
    let ea_order_task = tokio::spawn(async move {
        for _ in 0..40 {
            let (_, sync_resp) = call_mt5(
                &cache_order,
                None,
                "POST",
                "/mt5-sync",
                "tok-279",
                r#"{"balance":5000,"equity":5000,"freeMargin":4800}"#,
            );
            let cmd: serde_json::Value = serde_json::from_str(&sync_resp).unwrap();
            if cmd.get("action").and_then(|v| v.as_str()) == Some("ORDER") {
                assert_eq!(cmd["symbol"], "XAUUSDm");
                assert_eq!(cmd["side"], "BUY");
                assert_eq!(cmd["orderType"], "STOP");
                assert!((cmd["volume"].as_f64().unwrap() - 0.15).abs() < 1e-9);
                assert!((cmd["price"].as_f64().unwrap() - 2660.5).abs() < 1e-9);
                assert!((cmd["sl"].as_f64().unwrap() - 2650.0).abs() < 1e-9);
                assert!((cmd["tp"].as_f64().unwrap() - 2690.0).abs() < 1e-9);
                let cmd_id = cmd["cmdId"].as_str().unwrap();
                let ack = serde_json::json!({
                    "cmdId": cmd_id,
                    "ok": true,
                    "ticket": "55001",
                    "retcode": 10009,
                    "message": "Done"
                })
                .to_string();
                let (st, _) = call_mt5(&cache_order, None, "POST", "/mt5-ack", "tok-279", &ack);
                assert_eq!(st, "HTTP/1.1 200 OK");
                return;
            }
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
        panic!("EA simulasi tidak menerima command ORDER");
    });

    let order_resp = adapter
        .place_order(&ManualOrderRequest {
            broker_id: "mt5".to_string(),
            symbol: " XAUUSDm ".to_string(),
            side: "buy".to_string(),
            order_type: "stop".to_string(),
            quantity: 0.15,
            price: Some(2660.5),
            stop_loss: Some(2650.0),
            take_profit: Some(2690.0),
            leverage: None,
        })
        .await
        .unwrap();
    ea_order_task.await.unwrap();
    assert!(order_resp.success);
    assert_eq!(order_resp.order_id, "55001");

    // Simulasi EA MT5 menerima CANCEL via /mt5-sync lalu membalas /mt5-ack
    let cache_cancel = Arc::clone(&mt5_state.cache);
    let ea_cancel_task = tokio::spawn(async move {
        for _ in 0..40 {
            let (_, sync_resp) = call_mt5(
                &cache_cancel,
                None,
                "POST",
                "/mt5-sync",
                "tok-279",
                r#"{"balance":5000,"equity":5000,"freeMargin":4800}"#,
            );
            let cmd: serde_json::Value = serde_json::from_str(&sync_resp).unwrap();
            if cmd.get("action").and_then(|v| v.as_str()) == Some("CANCEL") {
                assert_eq!(cmd["ticket"], "55001");
                assert_eq!(cmd["symbol"], "XAUUSDm");
                let cmd_id = cmd["cmdId"].as_str().unwrap();
                let ack = serde_json::json!({
                    "cmdId": cmd_id,
                    "ok": true,
                    "ticket": "55001",
                    "retcode": 10009,
                    "message": "Deleted"
                })
                .to_string();
                let (st, _) = call_mt5(&cache_cancel, None, "POST", "/mt5-ack", "tok-279", &ack);
                assert_eq!(st, "HTTP/1.1 200 OK");
                return;
            }
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
        panic!("EA simulasi tidak menerima command CANCEL");
    });

    let cancel_msg = adapter.cancel_order(" XAUUSDm ", "55001").await.unwrap();
    ea_cancel_task.await.unwrap();
    assert!(cancel_msg.contains("55001") && cancel_msg.contains("Deleted"), "{}", cancel_msg);

    // Penolakan ACK dari EA MT5 dipetakan ke error MT5 eksplisit
    let cache_rej = Arc::clone(&mt5_state.cache);
    let ea_rej_task = tokio::spawn(async move {
        for _ in 0..40 {
            let (_, sync_resp) = call_mt5(
                &cache_rej,
                None,
                "POST",
                "/mt5-sync",
                "tok-279",
                r#"{"balance":5000,"equity":5000,"freeMargin":4800}"#,
            );
            let cmd: serde_json::Value = serde_json::from_str(&sync_resp).unwrap();
            if cmd.get("action").and_then(|v| v.as_str()) == Some("ORDER") {
                let cmd_id = cmd["cmdId"].as_str().unwrap();
                let ack = serde_json::json!({
                    "cmdId": cmd_id,
                    "ok": false,
                    "retcode": 10018,
                    "message": "Market closed"
                })
                .to_string();
                let _ = call_mt5(&cache_rej, None, "POST", "/mt5-ack", "tok-279", &ack);
                return;
            }
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
    });
    let ack_err = adapter
        .place_order(&ManualOrderRequest {
            broker_id: "mt5".to_string(),
            symbol: "XAUUSDm".to_string(),
            side: "BUY".to_string(),
            order_type: "MARKET".to_string(),
            quantity: 0.1,
            price: None,
            stop_loss: None,
            take_profit: None,
            leverage: None,
        })
        .await
        .unwrap_err();
    ea_rej_task.await.unwrap();
    assert!(ack_err.contains("MT5 Error [10018]: Market closed"), "{}", ack_err);

    // 2. Jalur HTTP fallback non-loopback (/order & /cancel)
    let server = MockHttpServer::start(|req| match (req.method.as_str(), req.path.as_str()) {
        ("POST", "/order") => MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!({ "ticket": 77001 }),
        ),
        ("POST", "/cancel") => MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!({ "ok": true }),
        ),
        _ => MockHttpResponse::json("HTTP/1.1 404 Not Found", serde_json::json!({ "error": "not found" })),
    })
    .await;

    let http_adapter = Mt5LoopbackAdapter::with_http_endpoint_only(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "cfd".to_string(),
            api_key: String::new(),
            api_secret_plain: "tok-http-279".to_string(),
            endpoint_url: server.base_url(),
            is_verified: true,
        },
        mt5_state.clone(),
    );

    let http_ord = http_adapter
        .place_order(&ManualOrderRequest {
            broker_id: "mt5".to_string(),
            symbol: "EURUSD".to_string(),
            side: "SELL".to_string(),
            order_type: "LIMIT".to_string(),
            quantity: 0.2,
            price: Some(1.095),
            stop_loss: Some(1.105),
            take_profit: Some(1.08),
            leverage: None,
        })
        .await
        .unwrap();
    assert_eq!(http_ord.order_id, "77001");

    let http_cancel = http_adapter.cancel_order("EURUSD", "77001").await.unwrap();
    assert!(http_cancel.contains("77001"), "{}", http_cancel);

    let reqs = server.requests();
    assert_eq!(reqs.len(), 2);
    for r in &reqs {
        assert_eq!(
            r.headers.get("x-trawangan-token").map(String::as_str),
            Some("tok-http-279")
        );
    }
    let ord_body: serde_json::Value = serde_json::from_str(&reqs[0].body).unwrap();
    assert_eq!(ord_body["symbol"], "EURUSD");
    assert_eq!(ord_body["side"], "SELL");
    assert_eq!(ord_body["orderType"], "LIMIT");
    let cancel_body: serde_json::Value = serde_json::from_str(&reqs[1].body).unwrap();
    assert_eq!(cancel_body["ticket"], "77001");

    // HTTP fallback error mapping
    let err_server = MockHttpServer::start(|req| match req.path.as_str() {
        "/order" => MockHttpResponse::json(
            "HTTP/1.1 400 Bad Request",
            serde_json::json!({ "error": "Invalid stops" }),
        ),
        "/cancel" => MockHttpResponse::json(
            "HTTP/1.1 404 Not Found",
            serde_json::json!({ "error": "ticket not found" }),
        ),
        _ => MockHttpResponse::json("HTTP/1.1 404 Not Found", serde_json::json!({})),
    })
    .await;
    let http_err_adapter = Mt5LoopbackAdapter::with_http_endpoint_only(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "cfd".to_string(),
            api_key: String::new(),
            api_secret_plain: "tok-http-279".to_string(),
            endpoint_url: err_server.base_url(),
            is_verified: true,
        },
        mt5_state,
    );
    let err_ord = http_err_adapter
        .place_order(&ManualOrderRequest {
            broker_id: "mt5".to_string(),
            symbol: "EURUSD".to_string(),
            side: "BUY".to_string(),
            order_type: "MARKET".to_string(),
            quantity: 0.1,
            price: None,
            stop_loss: None,
            take_profit: None,
            leverage: None,
        })
        .await
        .unwrap_err();
    assert!(err_ord.contains("MT5 Order Error: Invalid stops"), "{}", err_ord);

    let err_cancel = http_err_adapter.cancel_order("EURUSD", "999").await.unwrap_err();
    assert!(
        err_cancel.contains("Gagal menutup/membatalkan tiket MT5")
            && err_cancel.contains("ticket not found"),
        "{}",
        err_cancel
    );
}

#[tokio::test]
async fn test_t279_verified_gate_and_resolved_adapter_place_cancel_flow() {
    let server = MockHttpServer::start(|req| match (req.method.as_str(), req.path.as_str()) {
        ("POST", "/fapi/v1/order") => MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!({ "orderId": 44401 }),
        ),
        ("DELETE", "/fapi/v1/order") => MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!({ "orderId": 44401, "status": "CANCELED" }),
        ),
        ("POST", "/api/v1/futures/trade/place_order") => MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!({ "code": 0, "data": { "orderId": "bx-44402" } }),
        ),
        ("POST", "/api/v1/futures/trade/cancel_orders") => MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!({ "code": 0, "data": {} }),
        ),
        _ => MockHttpResponse::json("HTTP/1.1 404 Not Found", serde_json::json!({})),
    })
    .await;

    let conn = rusqlite::Connection::open_in_memory().unwrap();
    ensure_broker_table(&conn).unwrap();
    let mt5_state = Mt5BridgeState::new();

    // Unverified broker ditolak oleh gate sebelum place_order maupun cancel_order
    conn.execute(
        "INSERT INTO broker_credentials (broker_id, market_mode, api_key, api_secret_enc, endpoint_url, is_verified, updated_at)
         VALUES ('binance', 'futures', 'k-bin', ?1, ?2, 0, 1)",
        rusqlite::params![seal_secret("s-bin"), server.base_url()],
    )
    .unwrap();
    assert!(prepare_adapter_from_conn(&conn, &mt5_state, "binance", true).is_err());

    mark_broker_verified(&conn, "binance").unwrap();
    let bin_adapter = prepare_adapter_from_conn(&conn, &mt5_state, "binance", true).unwrap();

    // SL/TP tetap ditolak eksplisit saat lewat ResolvedBrokerAdapter
    let sl_err = bin_adapter
        .place_order(&ManualOrderRequest {
            broker_id: "binance".to_string(),
            symbol: "BTCUSDT".to_string(),
            side: "BUY".to_string(),
            order_type: "MARKET".to_string(),
            quantity: 0.1,
            price: None,
            stop_loss: Some(80000.0),
            take_profit: None,
            leverage: None,
        })
        .await
        .unwrap_err();
    assert!(sl_err.contains("belum mendukung"), "{}", sl_err);

    let bin_ok = bin_adapter
        .place_order(&ManualOrderRequest {
            broker_id: "binance".to_string(),
            symbol: "BTCUSDT".to_string(),
            side: "BUY".to_string(),
            order_type: "MARKET".to_string(),
            quantity: 0.1,
            price: None,
            stop_loss: None,
            take_profit: None,
            leverage: None,
        })
        .await
        .unwrap();
    assert_eq!(bin_ok.order_id, "44401");
    let bin_cancel = bin_adapter.cancel_order("BTCUSDT", "44401").await.unwrap();
    assert!(bin_cancel.contains("44401"));

    // Bitunix via gate
    conn.execute(
        "INSERT INTO broker_credentials (broker_id, market_mode, api_key, api_secret_enc, endpoint_url, is_verified, updated_at)
         VALUES ('bitunix', 'futures', 'k-bx', ?1, ?2, 1, 1)",
        rusqlite::params![seal_secret("s-bx"), server.base_url()],
    )
    .unwrap();
    let bx_adapter = prepare_adapter_from_conn(&conn, &mt5_state, "bitunix", true).unwrap();
    let bx_ok = bx_adapter
        .place_order(&ManualOrderRequest {
            broker_id: "bitunix".to_string(),
            symbol: "ETHUSDT".to_string(),
            side: "SELL".to_string(),
            order_type: "LIMIT".to_string(),
            quantity: 1.0,
            price: Some(3200.0),
            stop_loss: Some(3300.0),
            take_profit: Some(2900.0),
            leverage: None,
        })
        .await
        .unwrap();
    assert_eq!(bx_ok.order_id, "bx-44402");
    let bx_cancel = bx_adapter.cancel_order("ETHUSDT", "bx-44402").await.unwrap();
    assert!(bx_cancel.contains("bx-44402"));
}

#[tokio::test]
async fn test_t282_binance_partial_tpsl_lifecycle_lot_alignment_and_spot_rejection() {
    let server = MockHttpServer::start(|req| match (req.method.as_str(), req.path.as_str()) {
        ("GET", "/fapi/v2/positionRisk") => MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!([
                { "symbol": "BTCUSDT", "positionAmt": "0.5" }
            ]),
        ),
        ("GET", "/fapi/v1/openOrders") => MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!([
                {
                    "orderId": 7101,
                    "symbol": "BTCUSDT",
                    "side": "SELL",
                    "type": "TAKE_PROFIT_MARKET",
                    "stopPrice": "96000",
                    "origQty": "0.2",
                    "closePosition": false,
                    "reduceOnly": true
                }
            ]),
        ),
        ("GET", "/fapi/v1/exchangeInfo") => MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!({
                "symbols": [{
                    "symbol": "BTCUSDT",
                    "filters": [{
                        "filterType": "LOT_SIZE",
                        "stepSize": "0.01",
                        "minQty": "0.01"
                    }]
                }]
            }),
        ),
        ("DELETE", "/fapi/v1/order") => MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!({ "orderId": 7101, "status": "CANCELED" }),
        ),
        ("POST", "/fapi/v1/order") => MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!({ "orderId": 7102 }),
        ),
        _ => MockHttpResponse::json(
            "HTTP/1.1 404 Not Found",
            serde_json::json!({ "msg": "unexpected request" }),
        ),
    })
    .await;

    let futures_adapter = BinanceAdapter::with_base_urls(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "futures".to_string(),
            api_key: "fut-key".to_string(),
            api_secret_plain: "fut-secret".to_string(),
            endpoint_url: String::new(),
            is_verified: true,
        },
        "http://127.0.0.1:9",
        server.base_url(),
    );

    // 1. Daftar Partial TP/SL aktif
    let list = futures_adapter.get_partial_tpsl().await.unwrap();
    assert_eq!(list.len(), 1);
    assert_eq!(list[0].id, "7101");
    assert_eq!(list[0].kind, "TP");
    assert!((list[0].trigger_price - 96000.0).abs() < 1e-9);
    assert!((list[0].quantity - 0.2).abs() < 1e-9);
    assert!((list[0].percentage - 40.0).abs() < 1e-6);

    // 2. Upsert baru dengan raw quantity 0.129 -> wajib selaras stepSize 0.01 menjadi 0.12
    let created = futures_adapter
        .upsert_partial_tpsl(&UpsertPartialTpSlInput {
            broker_id: "binance".to_string(),
            position_id: "BTCUSDT:LONG".to_string(),
            symbol: "BINANCE:BTCUSDT".to_string(),
            side: "LONG".to_string(),
            kind: "TP".to_string(),
            level_id: None,
            trigger_price: 97500.5,
            quantity: 0.129,
            percentage: 25.0,
            bep_after_hit: false,
        })
        .await
        .unwrap();
    assert!(created.success);
    assert_eq!(created.order_id, "7102");

    // 3. Modify harga (cancel lama 7101 + pasang baru 7102)
    let modified = futures_adapter
        .modify_partial_tpsl_price(&ModifyPartialTpSlPriceInput {
            broker_id: "binance".to_string(),
            position_id: "BTCUSDT:LONG".to_string(),
            symbol: "BTCUSDT".to_string(),
            side: "LONG".to_string(),
            kind: "SL".to_string(),
            level_id: "7101".to_string(),
            trigger_price: 88500.0,
            quantity: 0.157,
            percentage: 30.0,
            bep_after_hit: false,
        })
        .await
        .unwrap();
    assert!(modified.success);
    assert_eq!(modified.order_id, "7102");

    // 4. Cancel level
    let canceled = futures_adapter
        .cancel_partial_tpsl(&CancelPartialTpSlInput {
            broker_id: "binance".to_string(),
            position_id: "BTCUSDT:LONG".to_string(),
            symbol: "BTCUSDT".to_string(),
            level_id: "7102".to_string(),
        })
        .await
        .unwrap();
    assert!(canceled.success);
    assert_eq!(canceled.order_id, "7102");

    let reqs = server.requests();
    let post_reqs: Vec<&RecordedHttpRequest> =
        reqs.iter().filter(|r| r.method == "POST" && r.path == "/fapi/v1/order").collect();
    assert_eq!(post_reqs.len(), 2);
    verify_binance_hmac_query(&post_reqs[0].query, "fut-secret");
    assert!(post_reqs[0].query.contains("symbol=BTCUSDT"));
    assert!(post_reqs[0].query.contains("side=SELL"));
    assert!(post_reqs[0].query.contains("type=TAKE_PROFIT_MARKET"));
    assert!(post_reqs[0].query.contains("quantity=0.12&"));
    assert!(post_reqs[0].query.contains("stopPrice=97500.5"));
    assert!(post_reqs[0].query.contains("reduceOnly=true"));

    verify_binance_hmac_query(&post_reqs[1].query, "fut-secret");
    assert!(post_reqs[1].query.contains("type=STOP_MARKET"));
    assert!(post_reqs[1].query.contains("quantity=0.15&"));
    assert!(post_reqs[1].query.contains("stopPrice=88500"));

    let del_reqs: Vec<&RecordedHttpRequest> =
        reqs.iter().filter(|r| r.method == "DELETE" && r.path == "/fapi/v1/order").collect();
    assert_eq!(del_reqs.len(), 2);
    verify_binance_hmac_query(&del_reqs[0].query, "fut-secret");
    assert!(del_reqs[0].query.contains("orderId=7101"));
    verify_binance_hmac_query(&del_reqs[1].query, "fut-secret");
    assert!(del_reqs[1].query.contains("orderId=7102"));

    // 5. Binance Spot: get mengembalikan kosong, sedangkan mutasi Partial TP/SL ditolak eksplisit
    let spot_adapter = BinanceAdapter::with_base_urls(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "spot".to_string(),
            api_key: "spot-key".to_string(),
            api_secret_plain: "spot-secret".to_string(),
            endpoint_url: String::new(),
            is_verified: true,
        },
        "http://127.0.0.1:9",
        "http://127.0.0.1:9",
    );
    assert!(spot_adapter.get_partial_tpsl().await.unwrap().is_empty());
    let spot_upsert_err = spot_adapter
        .upsert_partial_tpsl(&UpsertPartialTpSlInput {
            broker_id: "binance".to_string(),
            position_id: "BTCUSDT:LONG".to_string(),
            symbol: "BTCUSDT".to_string(),
            side: "LONG".to_string(),
            kind: "TP".to_string(),
            level_id: None,
            trigger_price: 97000.0,
            quantity: 0.1,
            percentage: 25.0,
            bep_after_hit: false,
        })
        .await
        .unwrap_err();
    assert!(spot_upsert_err.contains("Spot"), "{}", spot_upsert_err);

    let spot_mod_err = spot_adapter
        .modify_partial_tpsl_price(&ModifyPartialTpSlPriceInput {
            broker_id: "binance".to_string(),
            position_id: "BTCUSDT:LONG".to_string(),
            symbol: "BTCUSDT".to_string(),
            side: "LONG".to_string(),
            kind: "TP".to_string(),
            level_id: "1".to_string(),
            trigger_price: 98000.0,
            quantity: 0.1,
            percentage: 25.0,
            bep_after_hit: false,
        })
        .await
        .unwrap_err();
    assert!(spot_mod_err.contains("Spot"), "{}", spot_mod_err);

    let spot_cancel_err = spot_adapter
        .cancel_partial_tpsl(&CancelPartialTpSlInput {
            broker_id: "binance".to_string(),
            position_id: "BTCUSDT:LONG".to_string(),
            symbol: "BTCUSDT".to_string(),
            level_id: "1".to_string(),
        })
        .await
        .unwrap_err();
    assert!(spot_cancel_err.contains("Spot"), "{}", spot_cancel_err);
}

#[tokio::test]
async fn test_t282_bitunix_partial_tpsl_lifecycle_modify_and_cancel_fallback() {
    use std::sync::atomic::{AtomicBool, Ordering};
    let modify_should_fail = Arc::new(AtomicBool::new(false));
    let modify_flag = Arc::clone(&modify_should_fail);

    let server = MockHttpServer::start(move |req| match (req.method.as_str(), req.path.as_str()) {
        ("GET", "/api/v1/futures/position/get_pending_positions") => MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!({
                "code": 0,
                "data": [{ "positionId": "bx-pos-1", "symbol": "BTCUSDT", "side": "BUY", "qty": "0.5" }]
            }),
        ),
        ("GET", "/api/v1/futures/tpsl/get_pending_orders") => MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!({
                "code": 0,
                "data": {
                    "orderList": [{
                        "id": "bx-ord-1",
                        "positionId": "bx-pos-1",
                        "symbol": "BTCUSDT",
                        "type": "PARTIAL",
                        "tpPrice": "96500",
                        "tpQty": "0.25",
                        "slPrice": "89000",
                        "slQty": "0.25"
                    }]
                }
            }),
        ),
        ("POST", "/api/v1/futures/tpsl/place_order") => MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!({ "code": 0, "data": { "orderId": "bx-ord-new" } }),
        ),
        ("POST", "/api/v1/futures/tpsl/modify_order") => {
            if modify_flag.load(Ordering::SeqCst) {
                MockHttpResponse::json(
                    "HTTP/1.1 200 OK",
                    serde_json::json!({ "code": 10099, "msg": "cannot modify directly" }),
                )
            } else {
                MockHttpResponse::json("HTTP/1.1 200 OK", serde_json::json!({ "code": 0 }))
            }
        }
        ("POST", "/api/v1/futures/tpsl/cancel_order") => {
            MockHttpResponse::json("HTTP/1.1 200 OK", serde_json::json!({ "code": 0 }))
        }
        _ => MockHttpResponse::json(
            "HTTP/1.1 404 Not Found",
            serde_json::json!({ "code": -1, "msg": "unexpected path" }),
        ),
    })
    .await;

    let adapter = BitunixAdapter::with_base_url(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "futures".to_string(),
            api_key: "bx-key".to_string(),
            api_secret_plain: "bx-secret".to_string(),
            endpoint_url: server.base_url(),
            is_verified: true,
        },
        server.base_url(),
    );

    // 1. Get partial TP/SL (memecah dual TP+SL menjadi :TP dan :SL)
    let list = adapter.get_partial_tpsl().await.unwrap();
    assert_eq!(list.len(), 2);
    assert_eq!(list[0].id, "bx-ord-1:TP");
    assert_eq!(list[1].id, "bx-ord-1:SL");
    assert!((list[0].percentage - 50.0).abs() < 1e-6);

    // 2. Upsert baru -> place_order
    let placed = adapter
        .upsert_partial_tpsl(&UpsertPartialTpSlInput {
            broker_id: "bitunix".to_string(),
            position_id: "bx-pos-1".to_string(),
            symbol: "BITUNIX:BTCUSDT".to_string(),
            side: "LONG".to_string(),
            kind: "TP".to_string(),
            level_id: None,
            trigger_price: 97000.0,
            quantity: 0.2,
            percentage: 40.0,
            bep_after_hit: false,
        })
        .await
        .unwrap();
    assert_eq!(placed.order_id, "bx-ord-new");

    // 3. Modify sukses langsung -> memakai modify_order dengan orderId tanpa suffix :TP
    let mod_ok = adapter
        .modify_partial_tpsl_price(&ModifyPartialTpSlPriceInput {
            broker_id: "bitunix".to_string(),
            position_id: "bx-pos-1".to_string(),
            symbol: "BTCUSDT".to_string(),
            side: "LONG".to_string(),
            kind: "TP".to_string(),
            level_id: "bx-ord-1:TP".to_string(),
            trigger_price: 98000.0,
            quantity: 0.25,
            percentage: 50.0,
            bep_after_hit: false,
        })
        .await
        .unwrap();
    assert_eq!(mod_ok.order_id, "bx-ord-1:TP");

    // 4. Modify gagal -> fallback cancel_order + place_order
    modify_should_fail.store(true, Ordering::SeqCst);
    let mod_fallback = adapter
        .modify_partial_tpsl_price(&ModifyPartialTpSlPriceInput {
            broker_id: "bitunix".to_string(),
            position_id: "bx-pos-1".to_string(),
            symbol: "BTCUSDT".to_string(),
            side: "LONG".to_string(),
            kind: "SL".to_string(),
            level_id: "bx-ord-1:SL".to_string(),
            trigger_price: 88500.0,
            quantity: 0.25,
            percentage: 50.0,
            bep_after_hit: false,
        })
        .await
        .unwrap();
    assert_eq!(mod_fallback.order_id, "bx-ord-new");

    // 5. Cancel -> strip suffix :SL pada payload orderId
    let canceled = adapter
        .cancel_partial_tpsl(&CancelPartialTpSlInput {
            broker_id: "bitunix".to_string(),
            position_id: "bx-pos-1".to_string(),
            symbol: "BTCUSDT".to_string(),
            level_id: "bx-ord-1:SL".to_string(),
        })
        .await
        .unwrap();
    assert!(canceled.success);

    let reqs = server.requests();
    for r in &reqs {
        verify_bitunix_sha256_headers(r, "bx-key", "bx-secret");
    }
    let mod_reqs: Vec<&RecordedHttpRequest> = reqs
        .iter()
        .filter(|r| r.path == "/api/v1/futures/tpsl/modify_order")
        .collect();
    assert_eq!(mod_reqs.len(), 2);
    let mod_body0: serde_json::Value = serde_json::from_str(&mod_reqs[0].body).unwrap();
    assert_eq!(mod_body0["orderId"], "bx-ord-1");
    assert_eq!(mod_body0["tpPrice"], "98000");

    let cancel_reqs: Vec<&RecordedHttpRequest> = reqs
        .iter()
        .filter(|r| r.path == "/api/v1/futures/tpsl/cancel_order")
        .collect();
    assert_eq!(cancel_reqs.len(), 2);
    for cr in cancel_reqs {
        let cb: serde_json::Value = serde_json::from_str(&cr.body).unwrap();
        assert_eq!(cb["orderId"], "bx-ord-1");
    }
}

#[tokio::test]
async fn test_t282_mt5_partial_tpsl_in_process_commands_and_guard() {
    let probe = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let free_port = probe.local_addr().unwrap().port();
    drop(probe);

    let mt5_state = Mt5BridgeState::new();
    {
        let mut g = mt5_state.cache.lock().unwrap();
        g.expected_token = "tok-pt".to_string();
    }

    // 1. Sync partialLevels dari EA -> terbaca oleh adapter.get_partial_tpsl()
    let sync_body = serde_json::json!({
        "balance": 10000.0,
        "equity": 10000.0,
        "freeMargin": 9500.0,
        "positions": [],
        "orders": [],
        "partialLevels": [
            {
                "id": "pt-sync-1",
                "positionId": "7001",
                "symbol": "XAUUSDm",
                "kind": "TP",
                "price": 2700.0,
                "quantity": 0.1,
                "percentage": 50.0,
                "bepAfterHit": true,
                "status": "ACTIVE"
            }
        ]
    })
    .to_string();
    let (st, _) = call_mt5(&mt5_state.cache, None, "POST", "/mt5-sync", "tok-pt", &sync_body);
    assert_eq!(st, "HTTP/1.1 200 OK");

    let adapter = Mt5LoopbackAdapter::new(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "cfd".to_string(),
            api_key: String::new(),
            api_secret_plain: "tok-pt".to_string(),
            endpoint_url: format!("http://127.0.0.1:{}", free_port),
            is_verified: true,
        },
        mt5_state.clone(),
    );

    let levels = adapter.get_partial_tpsl().await.unwrap();
    assert_eq!(levels.len(), 1);
    assert_eq!(levels[0].id, "pt-sync-1");
    assert!(levels[0].bep_after_hit);

    // 2. EA in-process responder untuk 3 perintah berturut-turut:
    // SET_PARTIAL_LEVEL, MODIFY_PARTIAL_LEVEL, DELETE_PARTIAL_LEVEL
    let cache_ea = Arc::clone(&mt5_state.cache);
    let captured_cmds = Arc::new(Mutex::new(Vec::<serde_json::Value>::new()));
    let captured_ref = Arc::clone(&captured_cmds);
    let ea_task = tokio::spawn(async move {
        let mut acked = 0usize;
        for _ in 0..200 {
            let (pst, pbody) = call_mt5(&cache_ea, None, "POST", "/mt5-sync", "tok-pt", "{}");
            if pst == "HTTP/1.1 200 OK" {
                let cmd: serde_json::Value = serde_json::from_str(&pbody).unwrap();
                if let Some(cmd_id) = cmd.get("cmdId").and_then(|v| v.as_str()) {
                    captured_ref.lock().unwrap().push(cmd.clone());
                    let ack = serde_json::json!({
                        "cmdId": cmd_id,
                        "ok": true,
                        "message": "ok"
                    })
                    .to_string();
                    let _ = call_mt5(&cache_ea, None, "POST", "/mt5-ack", "tok-pt", &ack);
                    acked += 1;
                }
            }
            if acked >= 3 {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
    });

    let upserted = adapter
        .upsert_partial_tpsl(&UpsertPartialTpSlInput {
            broker_id: "mt5".to_string(),
            position_id: "7001".to_string(),
            symbol: "XAUUSDm".to_string(),
            side: "LONG".to_string(),
            kind: "TP".to_string(),
            level_id: Some("pt-1".to_string()),
            trigger_price: 2710.0,
            quantity: 0.05,
            percentage: 25.0,
            bep_after_hit: true,
        })
        .await
        .unwrap();
    assert!(upserted.success);
    assert_eq!(upserted.order_id, "pt-1");

    let modified = adapter
        .modify_partial_tpsl_price(&ModifyPartialTpSlPriceInput {
            broker_id: "mt5".to_string(),
            position_id: "7001".to_string(),
            symbol: "XAUUSDm".to_string(),
            side: "LONG".to_string(),
            kind: "TP".to_string(),
            level_id: "pt-1".to_string(),
            trigger_price: 2720.0,
            quantity: 0.05,
            percentage: 25.0,
            bep_after_hit: true,
        })
        .await
        .unwrap();
    assert!(modified.success);
    assert_eq!(modified.order_id, "pt-1");

    let canceled = adapter
        .cancel_partial_tpsl(&CancelPartialTpSlInput {
            broker_id: "mt5".to_string(),
            position_id: "7001".to_string(),
            symbol: "XAUUSDm".to_string(),
            level_id: "pt-1".to_string(),
        })
        .await
        .unwrap();
    assert!(canceled.success);

    ea_task.await.unwrap();
    let cmds = captured_cmds.lock().unwrap();
    assert_eq!(cmds.len(), 3);
    assert_eq!(cmds[0]["action"], "SET_PARTIAL_LEVEL");
    assert_eq!(cmds[0]["levelId"], "pt-1");
    assert_eq!(cmds[0]["bepAfterHit"], true);
    assert_eq!(cmds[1]["action"], "MODIFY_PARTIAL_LEVEL");
    assert_eq!(cmds[1]["price"], 2720.0);
    assert_eq!(cmds[2]["action"], "DELETE_PARTIAL_LEVEL");
    assert_eq!(cmds[2]["levelId"], "pt-1");

    // 3. Non-loopback MT5 menolak mutasi Partial TP/SL secara eksplisit
    let remote_adapter = Mt5LoopbackAdapter::with_http_endpoint_only(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "cfd".to_string(),
            api_key: String::new(),
            api_secret_plain: "tok-pt".to_string(),
            endpoint_url: "http://192.168.1.10:15555".to_string(),
            is_verified: true,
        },
        mt5_state,
    );
    let err = remote_adapter
        .upsert_partial_tpsl(&UpsertPartialTpSlInput {
            broker_id: "mt5".to_string(),
            position_id: "7001".to_string(),
            symbol: "XAUUSDm".to_string(),
            side: "LONG".to_string(),
            kind: "TP".to_string(),
            level_id: None,
            trigger_price: 2710.0,
            quantity: 0.05,
            percentage: 25.0,
            bep_after_hit: false,
        })
        .await
        .unwrap_err();
    assert!(err.contains("Local MT5 Bridge"), "{}", err);
}

#[tokio::test]
async fn test_t282_trade_history_binance_7day_chunking_bitunix_and_mt5() {
    use std::sync::atomic::{AtomicUsize, Ordering};
    let binance_call_idx = Arc::new(AtomicUsize::new(0));
    let call_idx_ref = Arc::clone(&binance_call_idx);
    let now_ms = chrono::Utc::now().timestamp_millis();

    // 1. Binance Futures 14 hari -> wajib chunking <= 7 hari, dedup, filter realizedPnl == 0, sort desc
    let binance_server = MockHttpServer::start(move |req| {
        if req.path != "/fapi/v1/userTrades" {
            return MockHttpResponse::json("HTTP/1.1 404 Not Found", serde_json::json!({}));
        }
        let idx = call_idx_ref.fetch_add(1, Ordering::SeqCst);
        let payload = match idx {
            0 => serde_json::json!([
                { "id": "t-open", "symbol": "BTCUSDT", "side": "BUY", "qty": "0.1", "price": "90000", "realizedPnl": "0", "time": now_ms - 10_000 },
                { "id": "t-1", "symbol": "BTCUSDT", "side": "SELL", "qty": "0.2", "price": "95000", "realizedPnl": "250.5", "time": now_ms - 5_000 }
            ]),
            1 => serde_json::json!([
                { "id": "t-1", "symbol": "BTCUSDT", "side": "SELL", "qty": "0.2", "price": "95000", "realizedPnl": "250.5", "time": now_ms - 5_000 },
                { "id": "t-2", "symbol": "ETHUSDT", "side": "BUY", "qty": "1.5", "price": "3200", "realizedPnl": "-42.0", "time": now_ms - 8 * 86_400_000 }
            ]),
            _ => serde_json::json!([]),
        };
        MockHttpResponse::json("HTTP/1.1 200 OK", payload)
    })
    .await;

    let binance_fut = BinanceAdapter::with_base_urls(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "futures".to_string(),
            api_key: "fut-key".to_string(),
            api_secret_plain: "fut-sec".to_string(),
            endpoint_url: String::new(),
            is_verified: true,
        },
        "http://127.0.0.1:9",
        binance_server.base_url(),
    );
    let b_hist = binance_fut.get_trade_history(14).await.unwrap();
    assert_eq!(b_hist.len(), 2, "t-open (0 PnL) difilter dan t-1 didedup");
    assert_eq!(b_hist[0].id, "t-1");
    assert_eq!(b_hist[0].side, "LONG");
    assert!((b_hist[0].realized_pnl - 250.5).abs() < 1e-9);
    assert_eq!(b_hist[1].id, "t-2");
    assert_eq!(b_hist[1].side, "SHORT");
    assert!((b_hist[1].realized_pnl + 42.0).abs() < 1e-9);

    let b_reqs = binance_server.requests();
    assert!(b_reqs.len() >= 3, "14 hari wajib dipecah >= 3 chunk <= 7 hari, actual {}", b_reqs.len());
    for r in &b_reqs {
        verify_binance_hmac_query(&r.query, "fut-sec");
        let params: HashMap<&str, &str> = r
            .query
            .split('&')
            .filter_map(|kv| kv.split_once('='))
            .collect();
        let st: i64 = params["startTime"].parse().unwrap();
        let et: i64 = params["endTime"].parse().unwrap();
        assert!(et >= st && (et - st) <= 7 * 86_400_000, "Window chunk melampaui 7 hari: {}", et - st);
    }

    // Binance Spot mengembalikan kosong
    let binance_spot = BinanceAdapter::with_base_urls(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "spot".to_string(),
            api_key: "spot-key".to_string(),
            api_secret_plain: "spot-sec".to_string(),
            endpoint_url: String::new(),
            is_verified: true,
        },
        "http://127.0.0.1:9",
        "http://127.0.0.1:9",
    );
    assert!(binance_spot.get_trade_history(14).await.unwrap().is_empty());

    // 2. Bitunix get_trade_history(14)
    let bx_server = MockHttpServer::start(move |req| {
        if req.path == "/api/v1/futures/position/get_history_positions" {
            MockHttpResponse::json(
                "HTTP/1.1 200 OK",
                serde_json::json!({
                    "code": 0,
                    "data": {
                        "positionList": [{
                            "positionId": "bx-hist-1",
                            "symbol": "SOLUSDT",
                            "side": "SELL",
                            "maxQty": "5.0",
                            "avgOpenPrice": "160.0",
                            "avgClosePrice": "152.0",
                            "realizedPNL": "40.0",
                            "mtime": (now_ms - 60_000).to_string()
                        }]
                    }
                }),
            )
        } else {
            MockHttpResponse::json("HTTP/1.1 404 Not Found", serde_json::json!({}))
        }
    })
    .await;

    let bx_adapter = BitunixAdapter::with_base_url(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "futures".to_string(),
            api_key: "bx-key".to_string(),
            api_secret_plain: "bx-sec".to_string(),
            endpoint_url: bx_server.base_url(),
            is_verified: true,
        },
        bx_server.base_url(),
    );
    let bx_hist = bx_adapter.get_trade_history(14).await.unwrap();
    assert_eq!(bx_hist.len(), 1);
    assert_eq!(bx_hist[0].id, "bx-hist-1");
    assert_eq!(bx_hist[0].side, "SHORT");
    assert!((bx_hist[0].volume - 5.0).abs() < 1e-9);
    assert!((bx_hist[0].entry_price - 160.0).abs() < 1e-9);
    assert!((bx_hist[0].exit_price - 152.0).abs() < 1e-9);
    assert!((bx_hist[0].realized_pnl - 40.0).abs() < 1e-9);
    for r in &bx_server.requests() {
        verify_bitunix_sha256_headers(r, "bx-key", "bx-sec");
    }

    // 3. Mt5LoopbackAdapter get_trade_history(7) in-process
    let probe = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let free_port = probe.local_addr().unwrap().port();
    drop(probe);
    let mt5_state = Mt5BridgeState::new();
    {
        mt5_state.cache.lock().unwrap().expected_token = "tok-hist".to_string();
    }
    let mt5_adapter = Mt5LoopbackAdapter::new(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "cfd".to_string(),
            api_key: String::new(),
            api_secret_plain: "tok-hist".to_string(),
            endpoint_url: format!("http://127.0.0.1:{}", free_port),
            is_verified: true,
        },
        mt5_state.clone(),
    );

    let cache_ea = Arc::clone(&mt5_state.cache);
    let ea_hist_task = tokio::spawn(async move {
        for _ in 0..200 {
            let (pst, pbody) = call_mt5(&cache_ea, None, "POST", "/mt5-sync", "tok-hist", "{}");
            if pst == "HTTP/1.1 200 OK" {
                let cmd: serde_json::Value = serde_json::from_str(&pbody).unwrap();
                if cmd.get("action").and_then(|v| v.as_str()) == Some("HISTORY") {
                    let cmd_id = cmd.get("cmdId").and_then(|v| v.as_str()).unwrap();
                    let hist_body = serde_json::json!({
                        "cmdId": cmd_id,
                        "trades": [{
                            "id": "mt5-deal-1",
                            "symbol": "XAUUSDm",
                            "side": "BUY",
                            "volume": 0.25,
                            "entryPrice": 2640.0,
                            "exitPrice": 2655.0,
                            "profit": 375.0,
                            "closedAtMs": now_ms - 120_000
                        }]
                    })
                    .to_string();
                    let (hst, _) = call_mt5(&cache_ea, None, "POST", "/mt5-history", "tok-hist", &hist_body);
                    assert_eq!(hst, "HTTP/1.1 200 OK");
                    break;
                }
            }
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
    });

    let mt5_hist = mt5_adapter.get_trade_history(7).await.unwrap();
    ea_hist_task.await.unwrap();
    assert_eq!(mt5_hist.len(), 1);
    assert_eq!(mt5_hist[0].id, "mt5-deal-1");
    assert_eq!(mt5_hist[0].symbol, "XAUUSDm");
    assert!((mt5_hist[0].realized_pnl - 375.0).abs() < 1e-9);
}

#[tokio::test]
async fn test_t282_sqlite_gate_and_error_paths_for_partial_tpsl_and_history() {
    let server = MockHttpServer::start(|req| match (req.method.as_str(), req.path.as_str()) {
        ("GET", "/fapi/v2/positionRisk") => MockHttpResponse::json("HTTP/1.1 200 OK", serde_json::json!([])),
        ("GET", "/fapi/v1/openOrders") => MockHttpResponse::json("HTTP/1.1 200 OK", serde_json::json!([])),
        ("GET", "/fapi/v1/userTrades") => MockHttpResponse::json("HTTP/1.1 200 OK", serde_json::json!([])),
        ("POST", "/fapi/v1/order") => MockHttpResponse::json(
            "HTTP/1.1 400 Bad Request",
            serde_json::json!({ "code": -2021, "msg": "Order would immediately trigger" }),
        ),
        ("DELETE", "/fapi/v1/order") => MockHttpResponse::json(
            "HTTP/1.1 400 Bad Request",
            serde_json::json!({ "code": -2011, "msg": "Unknown order sent" }),
        ),
        _ => MockHttpResponse::json("HTTP/1.1 404 Not Found", serde_json::json!({})),
    })
    .await;

    let conn = rusqlite::Connection::open_in_memory().unwrap();
    ensure_broker_table(&conn).unwrap();
    let mt5_state = Mt5BridgeState::new();
    conn.execute(
        "INSERT INTO broker_credentials (broker_id, market_mode, api_key, api_secret_enc, endpoint_url, is_verified, updated_at)
         VALUES ('binance', 'futures', 'k-t282', ?1, ?2, 0, 1)",
        rusqlite::params![seal_secret("s-t282"), server.base_url()],
    )
    .unwrap();

    // 1. Belum terverifikasi -> gate menolak dengan pesan yang jelas
    let unverified_err = prepare_adapter_from_conn(&conn, &mt5_state, "binance", true)
        .err()
        .expect("Harus menolak broker belum terverifikasi");
    assert!(unverified_err.contains("belum terverifikasi"), "{}", unverified_err);

    // 2. Setelah terverifikasi -> ResolvedBrokerAdapter mendelegasikan seluruh operasi #282
    mark_broker_verified(&conn, "binance").unwrap();
    let adapter = prepare_adapter_from_conn(&conn, &mt5_state, "binance", true).unwrap();
    assert!(adapter.get_partial_tpsl().await.unwrap().is_empty());
    assert!(adapter.get_trade_history(3).await.unwrap().is_empty());

    // Validasi input angka <= 0 ditolak terpusat sebelum request HTTP
    let invalid_upsert = upsert_partial_tpsl_with_adapter(
        &adapter,
        &UpsertPartialTpSlInput {
            broker_id: "binance".to_string(),
            position_id: "BTCUSDT:LONG".to_string(),
            symbol: "BTCUSDT".to_string(),
            side: "LONG".to_string(),
            kind: "TP".to_string(),
            level_id: None,
            trigger_price: 0.0,
            quantity: 0.1,
            percentage: 25.0,
            bep_after_hit: false,
        },
    )
    .await
    .unwrap_err();
    assert!(invalid_upsert.contains("lebih besar dari 0"), "{}", invalid_upsert);

    let invalid_mod = modify_partial_tpsl_price_with_adapter(
        &adapter,
        &ModifyPartialTpSlPriceInput {
            broker_id: "binance".to_string(),
            position_id: "BTCUSDT:LONG".to_string(),
            symbol: "BTCUSDT".to_string(),
            side: "LONG".to_string(),
            kind: "TP".to_string(),
            level_id: "1".to_string(),
            trigger_price: -5.0,
            quantity: 0.1,
            percentage: 25.0,
            bep_after_hit: false,
        },
    )
    .await
    .unwrap_err();
    assert!(invalid_mod.contains("lebih besar dari 0"), "{}", invalid_mod);

    // Error API Binance pada upsert & cancel dipetakan eksplisit
    let api_upsert_err = adapter
        .upsert_partial_tpsl(&UpsertPartialTpSlInput {
            broker_id: "binance".to_string(),
            position_id: "BTCUSDT:LONG".to_string(),
            symbol: "BTCUSDT".to_string(),
            side: "LONG".to_string(),
            kind: "TP".to_string(),
            level_id: None,
            trigger_price: 99000.0,
            quantity: 0.1,
            percentage: 25.0,
            bep_after_hit: false,
        })
        .await
        .unwrap_err();
    assert!(api_upsert_err.contains("Order would immediately trigger"), "{}", api_upsert_err);

    let api_cancel_err = adapter
        .cancel_partial_tpsl(&CancelPartialTpSlInput {
            broker_id: "binance".to_string(),
            position_id: "BTCUSDT:LONG".to_string(),
            symbol: "BTCUSDT".to_string(),
            level_id: "999".to_string(),
        })
        .await
        .unwrap_err();
    assert!(api_cancel_err.contains("Unknown order sent"), "{}", api_cancel_err);
}

#[tokio::test]
async fn test_t280_binance_futures_close_position_sends_reduce_only_market_and_validates_volume() {
    let server = MockHttpServer::start(|req| {
        if req.method == "POST" && req.path == "/fapi/v1/order" {
            MockHttpResponse::json(
                "HTTP/1.1 200 OK",
                serde_json::json!({
                    "orderId": 884422,
                    "symbol": "BTCUSDT",
                    "status": "FILLED"
                }),
            )
        } else {
            MockHttpResponse::json(
                "HTTP/1.1 404 Not Found",
                serde_json::json!({ "msg": "unexpected path" }),
            )
        }
    })
    .await;

    let adapter = super::binance::BinanceAdapter::with_base_urls(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "futures".to_string(),
            api_key: "key-bf".to_string(),
            api_secret_plain: "sec-bf".to_string(),
            endpoint_url: server.base_url(),
            is_verified: true,
        },
        server.base_url(),
        server.base_url(),
    );

    let resp = adapter
        .close_position("BINANCE:BTCUSDT.P", "BTCUSDT:LONG", "LONG", Some(0.25))
        .await
        .expect("Close position Binance Futures harus berhasil");
    assert!(resp.success);
    assert_eq!(resp.order_id, "884422");
    assert!(resp.message.contains("BTCUSDT") && resp.message.contains("SELL"), "{}", resp.message);

    // Posisi SHORT menutup dengan sisi BUY
    adapter
        .close_position("ETHUSDT", "ETHUSDT:SHORT", "SHORT", Some(1.5))
        .await
        .unwrap();

    // Volume <= 0 atau None harus ditolak sebelum mengirim HTTP request
    let err_zero = adapter
        .close_position("BTCUSDT", "BTCUSDT:LONG", "LONG", Some(0.0))
        .await
        .unwrap_err();
    assert!(err_zero.contains("lebih besar dari 0"), "{}", err_zero);
    let err_none = adapter
        .close_position("BTCUSDT", "BTCUSDT:LONG", "LONG", None)
        .await
        .unwrap_err();
    assert!(err_none.contains("lebih besar dari 0"), "{}", err_none);

    let reqs = server.requests();
    assert_eq!(reqs.len(), 2);
    assert_eq!(reqs[0].method, "POST");
    assert_eq!(reqs[0].path, "/fapi/v1/order");
    assert_eq!(reqs[0].headers.get("x-mbx-apikey").map(String::as_str), Some("key-bf"));
    verify_binance_hmac_query(&reqs[0].query, "sec-bf");
    assert!(reqs[0].query.contains("symbol=BTCUSDT"), "{}", reqs[0].query);
    assert!(reqs[0].query.contains("side=SELL"), "{}", reqs[0].query);
    assert!(reqs[0].query.contains("type=MARKET"), "{}", reqs[0].query);
    assert!(reqs[0].query.contains("quantity=0.25"), "{}", reqs[0].query);
    assert!(reqs[0].query.contains("reduceOnly=true"), "{}", reqs[0].query);

    verify_binance_hmac_query(&reqs[1].query, "sec-bf");
    assert!(reqs[1].query.contains("side=BUY"), "{}", reqs[1].query);
    assert!(reqs[1].query.contains("quantity=1.5"), "{}", reqs[1].query);

    // Error HTTP dari Binance dipetakan secara eksplisit
    let err_server = MockHttpServer::start(|_| {
        MockHttpResponse::json(
            "HTTP/1.1 400 Bad Request",
            serde_json::json!({ "code": -2022, "msg": "ReduceOnly Order is rejected." }),
        )
    })
    .await;
    let err_adapter = super::binance::BinanceAdapter::with_base_urls(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "futures".to_string(),
            api_key: "key-bf".to_string(),
            api_secret_plain: "sec-bf".to_string(),
            endpoint_url: err_server.base_url(),
            is_verified: true,
        },
        err_server.base_url(),
        err_server.base_url(),
    );
    let close_err = err_adapter
        .close_position("BTCUSDT", "BTCUSDT:LONG", "LONG", Some(0.1))
        .await
        .unwrap_err();
    assert!(
        close_err.contains("Binance Close Error: ReduceOnly Order is rejected."),
        "{}",
        close_err
    );
}

#[tokio::test]
async fn test_t280_binance_spot_close_position_returns_explicit_capability_error() {
    let server = MockHttpServer::start(|_| {
        MockHttpResponse::json("HTTP/1.1 200 OK", serde_json::json!({}))
    })
    .await;

    let spot_adapter = super::binance::BinanceAdapter::with_base_urls(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "spot".to_string(),
            api_key: "key-bs".to_string(),
            api_secret_plain: "sec-bs".to_string(),
            endpoint_url: server.base_url(),
            is_verified: true,
        },
        server.base_url(),
        server.base_url(),
    );

    assert!(!spot_adapter.capabilities().supports_close_position);
    let err = spot_adapter
        .close_position("BTCUSDT", "BTCUSDT:LONG", "LONG", Some(0.1))
        .await
        .unwrap_err();
    assert!(
        err.contains("Spot") && err.contains("tidak didukung"),
        "Error Spot harus menyebut keterbatasan kapabilitas secara eksplisit: {}",
        err
    );
    assert!(
        server.requests().is_empty(),
        "Binance Spot tidak boleh mengirim request HTTP saat close_position ditolak oleh kapabilitas"
    );
}

#[tokio::test]
async fn test_t280_bitunix_close_position_sends_trade_side_close_and_validates_volume() {
    let server = MockHttpServer::start(|req| {
        if req.method == "POST" && req.path == "/api/v1/futures/trade/place_order" {
            MockHttpResponse::json(
                "HTTP/1.1 200 OK",
                serde_json::json!({
                    "code": 0,
                    "data": { "orderId": "bx-close-77" }
                }),
            )
        } else {
            MockHttpResponse::json(
                "HTTP/1.1 404 Not Found",
                serde_json::json!({ "code": -1, "msg": "unexpected path" }),
            )
        }
    })
    .await;

    let adapter = BitunixAdapter::with_base_url(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "futures".to_string(),
            api_key: "bx-key".to_string(),
            api_secret_plain: "bx-sec".to_string(),
            endpoint_url: server.base_url(),
            is_verified: true,
        },
        server.base_url(),
    );

    let resp = adapter
        .close_position("BITUNIX:BTCUSDT.P", "pos-77", "LONG", Some(0.4))
        .await
        .expect("Close position Bitunix harus berhasil");
    assert!(resp.success);
    assert_eq!(resp.order_id, "bx-close-77");
    assert!(resp.message.contains("BTCUSDT") && resp.message.contains("SELL"), "{}", resp.message);

    // Volume <= 0 atau None harus ditolak tanpa memanggil server
    assert!(adapter
        .close_position("BTCUSDT", "pos-77", "LONG", Some(0.0))
        .await
        .unwrap_err()
        .contains("lebih besar dari 0"));
    assert!(adapter
        .close_position("BTCUSDT", "pos-77", "LONG", None)
        .await
        .unwrap_err()
        .contains("lebih besar dari 0"));

    let reqs = server.requests();
    assert_eq!(reqs.len(), 1);
    assert_eq!(reqs[0].method, "POST");
    assert_eq!(reqs[0].path, "/api/v1/futures/trade/place_order");
    verify_bitunix_sha256_headers(&reqs[0], "bx-key", "bx-sec");
    let body: serde_json::Value = serde_json::from_str(&reqs[0].body).unwrap();
    assert_eq!(body.get("symbol").and_then(|v| v.as_str()), Some("BTCUSDT"));
    assert_eq!(body.get("side").and_then(|v| v.as_str()), Some("SELL"));
    assert_eq!(body.get("tradeSide").and_then(|v| v.as_str()), Some("CLOSE"));
    assert_eq!(body.get("orderType").and_then(|v| v.as_str()), Some("MARKET"));
    assert_eq!(body.get("qty").and_then(|v| v.as_str()), Some("0.4"));
    assert_eq!(body.get("positionId").and_then(|v| v.as_str()), Some("pos-77"));

    // Error code != 0 dipetakan secara eksplisit
    let err_server = MockHttpServer::start(|_| {
        MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!({ "code": 10004, "msg": "Position not found" }),
        )
    })
    .await;
    let err_adapter = BitunixAdapter::with_base_url(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "futures".to_string(),
            api_key: "bx-key".to_string(),
            api_secret_plain: "bx-sec".to_string(),
            endpoint_url: err_server.base_url(),
            is_verified: true,
        },
        err_server.base_url(),
    );
    let err = err_adapter
        .close_position("BTCUSDT", "pos-77", "SHORT", Some(0.2))
        .await
        .unwrap_err();
    assert!(err.contains("Bitunix Close Error: Position not found"), "{}", err);
}

#[tokio::test]
async fn test_t280_mt5_adapter_full_and_partial_close_in_process_and_http_fallback() {
    // 1. Jalur Loopback in-process: full close (None -> volume 0.0) dan partial close (Some(0.15))
    let probe = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let free_port = probe.local_addr().unwrap().port();
    drop(probe);

    let mt5_state = Mt5BridgeState::new();
    {
        let mut g = mt5_state.cache.lock().unwrap();
        g.expected_token = "tok-mt5-close".to_string();
    }

    let adapter = Mt5LoopbackAdapter::new(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "cfd".to_string(),
            api_key: String::new(),
            api_secret_plain: "tok-mt5-close".to_string(),
            endpoint_url: format!("http://127.0.0.1:{}", free_port),
            is_verified: true,
        },
        mt5_state.clone(),
    );

    // Task EA simulasi yang mengonsumsi 2 perintah CLOSE berturut-turut dan mencatat payloadnya
    let ea_cache = Arc::clone(&mt5_state.cache);
    let ea_task = tokio::spawn(async move {
        let mut captured = Vec::new();
        while captured.len() < 2 {
            let (_, sync_resp) = call_mt5(
                &ea_cache,
                None,
                "POST",
                "/mt5-sync",
                "tok-mt5-close",
                r#"{"balance":5000,"equity":5000,"freeMargin":4800}"#,
            );
            let cmd_json: serde_json::Value = serde_json::from_str(&sync_resp).unwrap();
            if let Some(cmd_id) = cmd_json.get("cmdId").and_then(|v| v.as_str()) {
                let cmd_id_str = cmd_id.to_string();
                let ticket = cmd_json
                    .get("ticket")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                captured.push(cmd_json.clone());
                let ack_body = serde_json::json!({
                    "cmdId": cmd_id_str,
                    "ok": true,
                    "ticket": ticket,
                    "retcode": 10009,
                    "message": "Closed"
                })
                .to_string();
                let (ack_st, _) = call_mt5(
                    &ea_cache,
                    None,
                    "POST",
                    "/mt5-ack",
                    "tok-mt5-close",
                    &ack_body,
                );
                assert_eq!(ack_st, "HTTP/1.1 200 OK");
            } else {
                tokio::time::sleep(std::time::Duration::from_millis(10)).await;
            }
        }
        captured
    });

    let full_resp = adapter
        .close_position("XAUUSDm", "9001", "BUY", None)
        .await
        .expect("Full close MT5 harus berhasil");
    assert!(full_resp.success);
    assert_eq!(full_resp.order_id, "9001");
    assert!(full_resp.message.contains("ditutup penuh"), "{}", full_resp.message);

    let partial_resp = adapter
        .close_position("XAUUSDm", "9002", "SELL", Some(0.15))
        .await
        .expect("Partial close MT5 harus berhasil");
    assert!(partial_resp.success);
    assert_eq!(partial_resp.order_id, "9002");
    assert!(
        partial_resp.message.contains("ditutup parsial 0.15 Lot"),
        "{}",
        partial_resp.message
    );

    let captured_cmds = ea_task.await.unwrap();
    assert_eq!(captured_cmds[0].get("action").and_then(|v| v.as_str()), Some("CLOSE"));
    assert_eq!(captured_cmds[0].get("ticket").and_then(|v| v.as_str()), Some("9001"));
    assert_eq!(captured_cmds[0].get("symbol").and_then(|v| v.as_str()), Some("XAUUSDm"));
    assert_eq!(captured_cmds[0].get("volume").and_then(|v| v.as_f64()), Some(0.0));

    assert_eq!(captured_cmds[1].get("action").and_then(|v| v.as_str()), Some("CLOSE"));
    assert_eq!(captured_cmds[1].get("ticket").and_then(|v| v.as_str()), Some("9002"));
    assert!((captured_cmds[1].get("volume").and_then(|v| v.as_f64()).unwrap() - 0.15).abs() < 1e-9);

    // 2. Jalur HTTP fallback POST /close
    let server = MockHttpServer::start(|req| {
        if req.method == "POST" && req.path == "/close" {
            MockHttpResponse::json("HTTP/1.1 200 OK", serde_json::json!({ "ok": true }))
        } else {
            MockHttpResponse::json("HTTP/1.1 500 Error", serde_json::json!({ "error": "boom" }))
        }
    })
    .await;

    let http_adapter = Mt5LoopbackAdapter::with_http_endpoint_only(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "cfd".to_string(),
            api_key: String::new(),
            api_secret_plain: "tok-http".to_string(),
            endpoint_url: server.base_url(),
            is_verified: true,
        },
        Mt5BridgeState::new(),
    );
    let http_resp = http_adapter
        .close_position("EURUSD", "5511", "BUY", Some(0.3))
        .await
        .expect("HTTP fallback close MT5 harus berhasil");
    assert!(http_resp.success);
    assert_eq!(http_resp.order_id, "5511");

    let reqs = server.requests();
    assert_eq!(reqs.len(), 1);
    assert_eq!(
        reqs[0].headers.get("x-trawangan-token").map(String::as_str),
        Some("tok-http")
    );
    let body: serde_json::Value = serde_json::from_str(&reqs[0].body).unwrap();
    assert_eq!(body.get("ticket").and_then(|v| v.as_str()), Some("5511"));
    assert_eq!(body.get("symbol").and_then(|v| v.as_str()), Some("EURUSD"));
    assert!((body.get("volume").and_then(|v| v.as_f64()).unwrap() - 0.3).abs() < 1e-9);
}

#[tokio::test]
async fn test_t280_close_all_uses_capabilities_without_broker_branching_for_binance_and_spot() {
    let server = MockHttpServer::start(|req| match (req.method.as_str(), req.path.as_str()) {
        ("GET", "/fapi/v2/account") => MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!({
                "totalWalletBalance": "2000.0",
                "totalMarginBalance": "2050.0",
                "availableBalance": "1800.0"
            }),
        ),
        ("GET", "/fapi/v2/positionRisk") => MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!([
                { "symbol": "BTCUSDT", "positionAmt": "0.2", "entryPrice": "90000", "unRealizedProfit": "50", "leverage": "10" },
                { "symbol": "ETHUSDT", "positionAmt": "-1.5", "entryPrice": "3000", "unRealizedProfit": "-10", "leverage": "5" }
            ]),
        ),
        ("GET", "/fapi/v1/openOrders") => {
            MockHttpResponse::json("HTTP/1.1 200 OK", serde_json::json!([]))
        }
        ("POST", "/fapi/v1/order") => {
            if req.query.contains("symbol=BTCUSDT") {
                MockHttpResponse::json(
                    "HTTP/1.1 200 OK",
                    serde_json::json!({ "orderId": 10001 }),
                )
            } else {
                MockHttpResponse::json(
                    "HTTP/1.1 400 Bad Request",
                    serde_json::json!({ "msg": "Margin insufficient" }),
                )
            }
        }
        _ => MockHttpResponse::json("HTTP/1.1 404 Not Found", serde_json::json!({})),
    })
    .await;

    let conn = rusqlite::Connection::open_in_memory().unwrap();
    ensure_broker_table(&conn).unwrap();
    let mt5_state = Mt5BridgeState::new();

    // 1. Binance Spot -> ditolak oleh gate kapabilitas `supports_close_position = false` sebelum menyentuh HTTP
    conn.execute(
        "INSERT INTO broker_credentials (broker_id, market_mode, api_key, api_secret_enc, endpoint_url, is_verified, updated_at)
         VALUES ('binance', 'spot', 'k-ca', ?1, ?2, 1, 1)",
        rusqlite::params![seal_secret("s-ca"), server.base_url()],
    )
    .unwrap();
    let spot_adapter = prepare_adapter_from_conn(&conn, &mt5_state, "binance", true).unwrap();
    let spot_err = close_all_positions_with_adapter(&spot_adapter)
        .await
        .unwrap_err();
    assert!(
        spot_err.contains("tidak didukung"),
        "close_all pada mode tanpa supports_close_position harus menolak eksplisit: {}",
        spot_err
    );
    assert!(
        server.requests().is_empty(),
        "close_all Spot tidak boleh melakukan HTTP call"
    );

    // 2. Binance Futures -> `close_requires_volume = true` mengirim qty masing-masing posisi
    conn.execute(
        "UPDATE broker_credentials SET market_mode = 'futures' WHERE broker_id = 'binance'",
        [],
    )
    .unwrap();
    let fut_adapter = prepare_adapter_from_conn(&conn, &mt5_state, "binance", true).unwrap();
    let res = close_all_positions_with_adapter(&fut_adapter)
        .await
        .expect("close_all Futures harus mengembalikan rekap laporan");
    assert!(!res.success);
    assert_eq!(res.total, 2);
    assert_eq!(res.closed, 1);
    assert_eq!(res.failed, 1);
    assert_eq!(res.reports.len(), 2);
    assert!(res.reports[0].ok);
    assert_eq!(res.reports[0].symbol, "BTCUSDT");
    assert!(!res.reports[1].ok);
    assert!(res.reports[1].message.contains("Margin insufficient"));

    let post_reqs: Vec<_> = server
        .requests()
        .into_iter()
        .filter(|r| r.method == "POST" && r.path == "/fapi/v1/order")
        .collect();
    assert_eq!(post_reqs.len(), 2);
    assert!(post_reqs[0].query.contains("quantity=0.2"));
    assert!(post_reqs[0].query.contains("side=SELL"));
    assert!(post_reqs[0].query.contains("reduceOnly=true"));
    assert!(post_reqs[1].query.contains("quantity=1.5"));
    assert!(post_reqs[1].query.contains("side=BUY"));
    assert!(post_reqs[1].query.contains("reduceOnly=true"));
}

#[tokio::test]
async fn test_t280_close_all_mt5_omits_volume_via_close_requires_volume_false() {
    let probe = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let free_port = probe.local_addr().unwrap().port();
    drop(probe);

    let conn = rusqlite::Connection::open_in_memory().unwrap();
    ensure_broker_table(&conn).unwrap();
    let mt5_state = Mt5BridgeState::new();
    {
        let mut g = mt5_state.cache.lock().unwrap();
        g.expected_token = "tok-ca-mt5".to_string();
    }
    let sync_body = serde_json::json!({
        "eaVersion": "2.12",
        "currency": "USD",
        "server": "Demo-MT5",
        "balance": 10000.0,
        "equity": 10000.0,
        "freeMargin": 9500.0,
        "positions": [
            { "ticket": 301, "symbol": "XAUUSDm", "side": "BUY", "volume": 0.25, "priceOpen": 2650.0, "profit": 25.0 },
            { "ticket": 302, "symbol": "EURUSD", "side": "SELL", "volume": 0.50, "priceOpen": 1.09, "profit": 10.0 }
        ],
        "orders": []
    })
    .to_string();
    let (st, _) = call_mt5(
        &mt5_state.cache,
        None,
        "POST",
        "/mt5-sync",
        "tok-ca-mt5",
        &sync_body,
    );
    assert_eq!(st, "HTTP/1.1 200 OK");

    conn.execute(
        "INSERT INTO broker_credentials (broker_id, market_mode, api_key, api_secret_enc, endpoint_url, is_verified, updated_at)
         VALUES ('mt5', 'cfd', '', ?1, ?2, 1, 1)",
        rusqlite::params![seal_secret("tok-ca-mt5"), format!("http://127.0.0.1:{}", free_port)],
    )
    .unwrap();

    let ea_cache = Arc::clone(&mt5_state.cache);
    let ea_task = tokio::spawn(async move {
        let mut captured = Vec::new();
        while captured.len() < 2 {
            let (_, sync_resp) = call_mt5(
                &ea_cache,
                None,
                "POST",
                "/mt5-sync",
                "tok-ca-mt5",
                r#"{"balance":10000,"equity":10000,"freeMargin":9500}"#,
            );
            let cmd_json: serde_json::Value = serde_json::from_str(&sync_resp).unwrap();
            if let Some(cmd_id) = cmd_json.get("cmdId").and_then(|v| v.as_str()) {
                let cmd_id_str = cmd_id.to_string();
                let ticket = cmd_json
                    .get("ticket")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                captured.push(cmd_json.clone());
                let ack_body = serde_json::json!({
                    "cmdId": cmd_id_str,
                    "ok": true,
                    "ticket": ticket,
                    "retcode": 10009,
                    "message": "Closed"
                })
                .to_string();
                call_mt5(
                    &ea_cache,
                    None,
                    "POST",
                    "/mt5-ack",
                    "tok-ca-mt5",
                    &ack_body,
                );
            } else {
                tokio::time::sleep(std::time::Duration::from_millis(10)).await;
            }
        }
        captured
    });

    let mt5_adapter = prepare_adapter_from_conn(&conn, &mt5_state, "mt5", true).unwrap();
    assert!(!mt5_adapter.capabilities().close_requires_volume);
    let res = close_all_positions_with_adapter(&mt5_adapter)
        .await
        .expect("close_all MT5 harus berhasil");
    assert!(res.success);
    assert_eq!(res.total, 2);
    assert_eq!(res.closed, 2);
    assert_eq!(res.failed, 0);

    let cmds = ea_task.await.unwrap();
    assert_eq!(cmds[0].get("ticket").and_then(|v| v.as_str()), Some("301"));
    assert_eq!(cmds[0].get("volume").and_then(|v| v.as_f64()), Some(0.0));
    assert_eq!(cmds[1].get("ticket").and_then(|v| v.as_str()), Some("302"));
    assert_eq!(cmds[1].get("volume").and_then(|v| v.as_f64()), Some(0.0));
}

#[tokio::test]
async fn test_t281_binance_modify_position_tpsl_futures_and_spot_rejection() {
    // 1. Mode Spot harus ditolak eksplisit sesuai kapabilitas
    let spot_adapter = BinanceAdapter::with_base_urls(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "spot".to_string(),
            api_key: "k-spot".to_string(),
            api_secret_plain: "s-spot".to_string(),
            endpoint_url: String::new(),
            is_verified: true,
        },
        "http://127.0.0.1:9",
        "http://127.0.0.1:9",
    );
    let spot_err = spot_adapter
        .modify_position_tpsl("BTCUSDT", "BTCUSDT:LONG", Some(85000.0), Some(95000.0))
        .await
        .unwrap_err();
    assert!(spot_err.contains("Binance Spot tidak mendukung"), "{}", spot_err);

    // 2. Mode Futures: batalkan SL/TP closePosition lama untuk sisi tutup terkait, lalu pasang ulang SL & TP baru
    let server = MockHttpServer::start(|req| match (req.method.as_str(), req.path.as_str()) {
        ("GET", "/fapi/v1/openOrders") => MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!([
                {
                    "orderId": 5001,
                    "symbol": "BTCUSDT",
                    "side": "BUY",
                    "type": "STOP_MARKET",
                    "closePosition": true
                },
                {
                    "orderId": 5002,
                    "symbol": "BTCUSDT",
                    "side": "BUY",
                    "type": "TAKE_PROFIT_MARKET",
                    "closePosition": true
                },
                {
                    // Sisi berbeda (SELL untuk posisi LONG), tidak boleh dibatalkan saat modify posisi SHORT
                    "orderId": 5003,
                    "symbol": "BTCUSDT",
                    "side": "SELL",
                    "type": "STOP_MARKET",
                    "closePosition": true
                },
                {
                    // Order partial non-closePosition tidak boleh ikut dibatalkan
                    "orderId": 5004,
                    "symbol": "BTCUSDT",
                    "side": "BUY",
                    "type": "TAKE_PROFIT_MARKET",
                    "closePosition": false
                }
            ]),
        ),
        ("DELETE", "/fapi/v1/order") => {
            MockHttpResponse::json("HTTP/1.1 200 OK", serde_json::json!({ "status": "CANCELED" }))
        }
        ("POST", "/fapi/v1/order") => {
            MockHttpResponse::json("HTTP/1.1 200 OK", serde_json::json!({ "orderId": 9001 }))
        }
        _ => MockHttpResponse::json(
            "HTTP/1.1 404 Not Found",
            serde_json::json!({ "msg": "unexpected request" }),
        ),
    })
    .await;

    let fut_adapter = BinanceAdapter::with_base_urls(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "futures".to_string(),
            api_key: "k-fut".to_string(),
            api_secret_plain: "s-fut".to_string(),
            endpoint_url: String::new(),
            is_verified: true,
        },
        "http://127.0.0.1:9",
        server.base_url(),
    );

    let res = fut_adapter
        .modify_position_tpsl("BINANCE:BTCUSDT.P", "BTCUSDT:SHORT", Some(96000.0), Some(88000.0))
        .await
        .unwrap();
    assert!(res.success);
    assert_eq!(res.order_id, "BTCUSDT:SHORT");

    let reqs = server.requests();
    assert_eq!(reqs.len(), 5, "Harus ada 1 GET openOrders, 2 DELETE order lama, 2 POST SL/TP baru");
    assert_eq!(reqs[0].method, "GET");
    assert_eq!(reqs[0].path, "/fapi/v1/openOrders");
    assert!(reqs[0].query.contains("symbol=BTCUSDT"));
    verify_binance_hmac_query(&reqs[0].query, "s-fut");

    let deleted_ids: Vec<&str> = reqs[1..3]
        .iter()
        .map(|r| {
            assert_eq!(r.method, "DELETE");
            assert_eq!(r.path, "/fapi/v1/order");
            verify_binance_hmac_query(&r.query, "s-fut");
            if r.query.contains("orderId=5001") {
                "5001"
            } else if r.query.contains("orderId=5002") {
                "5002"
            } else {
                panic!("Order tidak terduga ikut dibatalkan: {}", r.query);
            }
        })
        .collect();
    assert_eq!(deleted_ids, vec!["5001", "5002"]);

    assert_eq!(reqs[3].method, "POST");
    assert_eq!(reqs[3].path, "/fapi/v1/order");
    assert!(reqs[3].query.contains("symbol=BTCUSDT"));
    assert!(reqs[3].query.contains("side=BUY"));
    assert!(reqs[3].query.contains("type=STOP_MARKET"));
    assert!(reqs[3].query.contains("stopPrice=96000"));
    assert!(reqs[3].query.contains("closePosition=true"));
    assert!(reqs[3].query.contains("workingType=MARK_PRICE"));
    verify_binance_hmac_query(&reqs[3].query, "s-fut");

    assert_eq!(reqs[4].method, "POST");
    assert_eq!(reqs[4].path, "/fapi/v1/order");
    assert!(reqs[4].query.contains("side=BUY"));
    assert!(reqs[4].query.contains("type=TAKE_PROFIT_MARKET"));
    assert!(reqs[4].query.contains("stopPrice=88000"));
    assert!(reqs[4].query.contains("closePosition=true"));
    assert!(reqs[4].query.contains("workingType=MARK_PRICE"));
    verify_binance_hmac_query(&reqs[4].query, "s-fut");

    // 3. Error path saat Binance Futures menolak pemasangan SL/TP baru
    let err_server = MockHttpServer::start(|req| match (req.method.as_str(), req.path.as_str()) {
        ("GET", "/fapi/v1/openOrders") => MockHttpResponse::json("HTTP/1.1 200 OK", serde_json::json!([])),
        ("POST", "/fapi/v1/order") => MockHttpResponse::json(
            "HTTP/1.1 400 Bad Request",
            serde_json::json!({ "code": -2021, "msg": "Order would immediately trigger." }),
        ),
        _ => MockHttpResponse::json("HTTP/1.1 404 Not Found", serde_json::json!({})),
    })
    .await;
    let err_adapter = BinanceAdapter::with_base_urls(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "futures".to_string(),
            api_key: "k-fut".to_string(),
            api_secret_plain: "s-fut".to_string(),
            endpoint_url: String::new(),
            is_verified: true,
        },
        "http://127.0.0.1:9",
        err_server.base_url(),
    );
    let err = err_adapter
        .modify_position_tpsl("BTCUSDT", "BTCUSDT:LONG", Some(91000.0), None)
        .await
        .unwrap_err();
    assert!(err.contains("Binance TPSL Error: Order would immediately trigger."), "{}", err);
}

#[tokio::test]
async fn test_t281_bitunix_modify_position_tpsl_direct_fallback_and_cancel() {
    // 1. Modify langsung sukses -> tidak memanggil place_order
    let direct_server = MockHttpServer::start(|req| match req.path.as_str() {
        "/api/v1/futures/tpsl/position/modify_order" => MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!({ "code": 0, "data": { "orderId": "tp-1" } }),
        ),
        _ => MockHttpResponse::json(
            "HTTP/1.1 404 Not Found",
            serde_json::json!({ "code": -1, "msg": "unexpected path" }),
        ),
    })
    .await;

    let direct_adapter = BitunixAdapter::with_base_url(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "futures".to_string(),
            api_key: "bx-k".to_string(),
            api_secret_plain: "bx-s".to_string(),
            endpoint_url: direct_server.base_url(),
            is_verified: true,
        },
        direct_server.base_url(),
    );
    let res = direct_adapter
        .modify_position_tpsl("BITUNIX:BTCUSDT.P", "pos-1", Some(89000.0), Some(96000.0))
        .await
        .unwrap();
    assert!(res.success);
    assert_eq!(res.order_id, "pos-1");

    let reqs = direct_server.requests();
    assert_eq!(reqs.len(), 1);
    verify_bitunix_sha256_headers(&reqs[0], "bx-k", "bx-s");
    let body: serde_json::Value = serde_json::from_str(&reqs[0].body).unwrap();
    assert_eq!(body["symbol"], "BTCUSDT");
    assert_eq!(body["positionId"], "pos-1");
    assert_eq!(body["slPrice"], "89000");
    assert_eq!(body["slStopType"], "LAST_PRICE");
    assert_eq!(body["tpPrice"], "96000");
    assert_eq!(body["tpStopType"], "LAST_PRICE");

    // 2. Fallback ke place_order saat modify_order ditolak
    let fallback_server = MockHttpServer::start(|req| match req.path.as_str() {
        "/api/v1/futures/tpsl/position/modify_order" => MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!({ "code": 10001, "msg": "TPSL order missing" }),
        ),
        "/api/v1/futures/tpsl/position/place_order" => {
            MockHttpResponse::json("HTTP/1.1 200 OK", serde_json::json!({ "code": 0 }))
        }
        _ => MockHttpResponse::json("HTTP/1.1 404 Not Found", serde_json::json!({})),
    })
    .await;
    let fallback_adapter = BitunixAdapter::with_base_url(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "futures".to_string(),
            api_key: "bx-k".to_string(),
            api_secret_plain: "bx-s".to_string(),
            endpoint_url: fallback_server.base_url(),
            is_verified: true,
        },
        fallback_server.base_url(),
    );
    let fb_res = fallback_adapter
        .modify_position_tpsl("BTCUSDT", "pos-2", Some(88000.0), None)
        .await
        .unwrap();
    assert!(fb_res.success);
    let fb_reqs = fallback_server.requests();
    assert_eq!(fb_reqs.len(), 2);
    assert_eq!(fb_reqs[0].path, "/api/v1/futures/tpsl/position/modify_order");
    assert_eq!(fb_reqs[1].path, "/api/v1/futures/tpsl/position/place_order");
    verify_bitunix_sha256_headers(&fb_reqs[1], "bx-k", "bx-s");

    // 3. Jika sl dan tp kosong/<= 0 -> batalkan order TPSL aktif untuk positionId terkait
    let cancel_server = MockHttpServer::start(|req| match req.path.as_str() {
        "/api/v1/futures/tpsl/get_pending_orders" => MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!({
                "code": 0,
                "data": {
                    "orderList": [
                        { "id": "tpsl-10", "positionId": "pos-3", "symbol": "BTCUSDT" },
                        { "id": "tpsl-other", "positionId": "pos-999", "symbol": "BTCUSDT" }
                    ]
                }
            }),
        ),
        "/api/v1/futures/tpsl/cancel_order" => {
            MockHttpResponse::json("HTTP/1.1 200 OK", serde_json::json!({ "code": 0 }))
        }
        _ => MockHttpResponse::json("HTTP/1.1 404 Not Found", serde_json::json!({})),
    })
    .await;
    let cancel_adapter = BitunixAdapter::with_base_url(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "futures".to_string(),
            api_key: "bx-k".to_string(),
            api_secret_plain: "bx-s".to_string(),
            endpoint_url: cancel_server.base_url(),
            is_verified: true,
        },
        cancel_server.base_url(),
    );
    let cancel_res = cancel_adapter
        .modify_position_tpsl("BTCUSDT", "pos-3", None, Some(0.0))
        .await
        .unwrap();
    assert!(cancel_res.success);
    assert!(cancel_res.message.contains("dibatalkan"), "{}", cancel_res.message);

    let cancel_reqs = cancel_server.requests();
    assert_eq!(cancel_reqs.len(), 2);
    assert_eq!(cancel_reqs[0].path, "/api/v1/futures/tpsl/get_pending_orders");
    verify_bitunix_sha256_headers(&cancel_reqs[0], "bx-k", "bx-s");
    assert_eq!(cancel_reqs[1].path, "/api/v1/futures/tpsl/cancel_order");
    verify_bitunix_sha256_headers(&cancel_reqs[1], "bx-k", "bx-s");
    let cancel_body: serde_json::Value = serde_json::from_str(&cancel_reqs[1].body).unwrap();
    assert_eq!(cancel_body["symbol"], "BTCUSDT");
    assert_eq!(cancel_body["orderId"], "tpsl-10");
}

#[tokio::test]
async fn test_t281_mt5_modify_position_tpsl_loopback_and_http_fallback() {
    // 1. Jalur Loopback: dispatch MODIFY dan terima ACK via /mt5-sync + /mt5-ack
    let probe = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let free_port = probe.local_addr().unwrap().port();
    drop(probe);

    let mt5_state = Mt5BridgeState::new();
    {
        let mut g = mt5_state.cache.lock().unwrap();
        g.expected_token = "tok-mod".to_string();
    }
    let loopback_adapter = Mt5LoopbackAdapter::new(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "cfd".to_string(),
            api_key: String::new(),
            api_secret_plain: "tok-mod".to_string(),
            endpoint_url: format!("http://127.0.0.1:{}", free_port),
            is_verified: true,
        },
        mt5_state.clone(),
    );

    let cache_clone = Arc::clone(&mt5_state.cache);
    let ea_task = tokio::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        let (st, sync_resp) = call_mt5(
            &cache_clone,
            None,
            "POST",
            "/mt5-sync",
            "tok-mod",
            r#"{"currency":"USD","server":"Exness","balance":1000,"equity":1000,"freeMargin":900,"positions":[],"orders":[]}"#,
        );
        assert_eq!(st, "HTTP/1.1 200 OK");
        let cmd: serde_json::Value = serde_json::from_str(&sync_resp).unwrap();
        assert_eq!(cmd["action"], "MODIFY");
        assert_eq!(cmd["ticket"], "10001");
        assert_eq!(cmd["symbol"], "XAUUSDm");
        assert!((cmd["sl"].as_f64().unwrap() - 2645.0).abs() < 1e-9);
        assert!((cmd["tp"].as_f64().unwrap() - 2690.0).abs() < 1e-9);

        let ack = serde_json::json!({
            "cmdId": cmd["cmdId"],
            "ok": true,
            "ticket": "10001",
            "retcode": 10009,
            "message": "Modified"
        })
        .to_string();
        let (ack_st, _) = call_mt5(&cache_clone, None, "POST", "/mt5-ack", "tok-mod", &ack);
        assert_eq!(ack_st, "HTTP/1.1 200 OK");
    });

    let loop_res = loopback_adapter
        .modify_position_tpsl("XAUUSDm", "10001", Some(2645.0), Some(2690.0))
        .await
        .unwrap();
    ea_task.await.unwrap();
    assert!(loop_res.success);
    assert_eq!(loop_res.order_id, "10001");

    // 2. Jalur HTTP fallback (/modify) + error mapping
    let ok_server = MockHttpServer::start(|req| match (req.method.as_str(), req.path.as_str()) {
        ("POST", "/modify") => {
            MockHttpResponse::json("HTTP/1.1 200 OK", serde_json::json!({ "ok": true }))
        }
        _ => MockHttpResponse::json("HTTP/1.1 404 Not Found", serde_json::json!({})),
    })
    .await;
    let http_adapter = Mt5LoopbackAdapter::with_http_endpoint_only(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "cfd".to_string(),
            api_key: String::new(),
            api_secret_plain: "tok-http".to_string(),
            endpoint_url: ok_server.base_url(),
            is_verified: true,
        },
        Mt5BridgeState::new(),
    );
    let http_res = http_adapter
        .modify_position_tpsl("EURUSD", "301", Some(1.08), None)
        .await
        .unwrap();
    assert!(http_res.success);
    assert_eq!(http_res.order_id, "301");
    let reqs = ok_server.requests();
    assert_eq!(reqs.len(), 1);
    assert_eq!(
        reqs[0].headers.get("x-trawangan-token").map(String::as_str),
        Some("tok-http")
    );
    let body: serde_json::Value = serde_json::from_str(&reqs[0].body).unwrap();
    assert_eq!(body["ticket"], "301");
    assert_eq!(body["symbol"], "EURUSD");
    assert!((body["sl"].as_f64().unwrap() - 1.08).abs() < 1e-9);
    assert!((body["tp"].as_f64().unwrap() - 0.0).abs() < 1e-9);

    let err_server = MockHttpServer::start(|_| {
        MockHttpResponse::json(
            "HTTP/1.1 400 Bad Request",
            serde_json::json!({ "error": "Invalid stops" }),
        )
    })
    .await;
    let err_adapter = Mt5LoopbackAdapter::with_http_endpoint_only(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "cfd".to_string(),
            api_key: String::new(),
            api_secret_plain: "tok-http".to_string(),
            endpoint_url: err_server.base_url(),
            is_verified: true,
        },
        Mt5BridgeState::new(),
    );
    let err = err_adapter
        .modify_position_tpsl("EURUSD", "301", Some(1.08), None)
        .await
        .unwrap_err();
    assert!(err.contains("Gagal memodifikasi SL/TP MT5:"), "{}", err);
}

#[tokio::test]
async fn test_t281_binance_modify_pending_order_spot_and_futures_cancel_replace() {
    // 1. Binance Futures LIMIT cancel-replace dengan penerusan SL/TP
    let fut_server = MockHttpServer::start(|req| match (req.method.as_str(), req.path.as_str()) {
        ("DELETE", "/fapi/v1/order") => {
            MockHttpResponse::json("HTTP/1.1 200 OK", serde_json::json!({ "status": "CANCELED" }))
        }
        ("POST", "/fapi/v1/order") => {
            MockHttpResponse::json("HTTP/1.1 200 OK", serde_json::json!({ "orderId": 77002 }))
        }
        _ => MockHttpResponse::json(
            "HTTP/1.1 404 Not Found",
            serde_json::json!({ "msg": "unexpected path" }),
        ),
    })
    .await;

    let fut_adapter = BinanceAdapter::with_base_urls(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "futures".to_string(),
            api_key: "k-fut".to_string(),
            api_secret_plain: "s-fut".to_string(),
            endpoint_url: String::new(),
            is_verified: true,
        },
        "http://127.0.0.1:9",
        fut_server.base_url(),
    );

    // Validasi harga <= 0 ditolak terpusat sebelum memanggil adapter
    let bad_price_err = modify_pending_order_with_adapter(
        &fut_adapter,
        &ModifyPendingOrderInput {
            broker_id: "binance".to_string(),
            symbol: "BTCUSDT".to_string(),
            order_id: "77001".to_string(),
            side: "BUY".to_string(),
            order_type: "LIMIT".to_string(),
            quantity: 0.1,
            price: 0.0,
            stop_loss: None,
            take_profit: None,
        },
    )
    .await
    .unwrap_err();
    assert!(bad_price_err.contains("lebih besar dari 0"), "{}", bad_price_err);

    let fut_res = fut_adapter
        .modify_pending_order(&ModifyPendingOrderInput {
            broker_id: "binance".to_string(),
            symbol: "BINANCE:BTCUSDT.P".to_string(),
            order_id: "77001".to_string(),
            side: "buy".to_string(),
            order_type: "limit".to_string(),
            quantity: 0.25,
            price: 89500.0,
            stop_loss: Some(88000.0),
            take_profit: Some(94000.0),
        })
        .await
        .unwrap();
    assert!(fut_res.success);
    assert_eq!(fut_res.order_id, "77002");

    let reqs = fut_server.requests();
    assert_eq!(reqs.len(), 4, "Harus ada 1 DELETE, 1 POST order baru, 1 POST SL, 1 POST TP");
    assert_eq!(reqs[0].method, "DELETE");
    assert_eq!(reqs[0].path, "/fapi/v1/order");
    assert!(reqs[0].query.contains("symbol=BTCUSDT"));
    assert!(reqs[0].query.contains("orderId=77001"));
    verify_binance_hmac_query(&reqs[0].query, "s-fut");

    assert_eq!(reqs[1].method, "POST");
    assert_eq!(reqs[1].path, "/fapi/v1/order");
    assert!(reqs[1].query.contains("side=BUY"));
    assert!(reqs[1].query.contains("type=LIMIT"));
    assert!(reqs[1].query.contains("quantity=0.25"));
    assert!(reqs[1].query.contains("timeInForce=GTC"));
    assert!(reqs[1].query.contains("price=89500"));
    verify_binance_hmac_query(&reqs[1].query, "s-fut");

    assert_eq!(reqs[2].method, "POST");
    assert!(reqs[2].query.contains("side=SELL"));
    assert!(reqs[2].query.contains("type=STOP_MARKET"));
    assert!(reqs[2].query.contains("stopPrice=88000"));
    assert!(reqs[2].query.contains("closePosition=true"));
    verify_binance_hmac_query(&reqs[2].query, "s-fut");

    assert_eq!(reqs[3].method, "POST");
    assert!(reqs[3].query.contains("side=SELL"));
    assert!(reqs[3].query.contains("type=TAKE_PROFIT_MARKET"));
    assert!(reqs[3].query.contains("stopPrice=94000"));
    assert!(reqs[3].query.contains("closePosition=true"));
    verify_binance_hmac_query(&reqs[3].query, "s-fut");

    // 2. Varian STOP_MARKET tanpa SL/TP
    fut_adapter
        .modify_pending_order(&ModifyPendingOrderInput {
            broker_id: "binance".to_string(),
            symbol: "BTCUSDT".to_string(),
            order_id: "77002".to_string(),
            side: "SELL".to_string(),
            order_type: "STOP_MARKET".to_string(),
            quantity: 0.1,
            price: 87000.0,
            stop_loss: None,
            take_profit: None,
        })
        .await
        .unwrap();
    let reqs_after = fut_server.requests();
    assert_eq!(reqs_after.len(), 6);
    assert!(reqs_after[5].query.contains("type=STOP_MARKET"));
    assert!(reqs_after[5].query.contains("stopPrice=87000"));
    assert!(!reqs_after[5].query.contains("timeInForce=GTC"));

    // 3. Binance Spot menolak SL/TP sebelum membatalkan order lama, lalu sukses tanpa SL/TP
    let spot_server = MockHttpServer::start(|req| match (req.method.as_str(), req.path.as_str()) {
        ("DELETE", "/api/v3/order") => {
            MockHttpResponse::json("HTTP/1.1 200 OK", serde_json::json!({ "status": "CANCELED" }))
        }
        ("POST", "/api/v3/order") => {
            MockHttpResponse::json("HTTP/1.1 200 OK", serde_json::json!({ "orderId": "sp-9" }))
        }
        _ => MockHttpResponse::json("HTTP/1.1 404 Not Found", serde_json::json!({})),
    })
    .await;
    let spot_adapter = BinanceAdapter::with_base_urls(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "spot".to_string(),
            api_key: "k-spot".to_string(),
            api_secret_plain: "s-spot".to_string(),
            endpoint_url: String::new(),
            is_verified: true,
        },
        spot_server.base_url(),
        "http://127.0.0.1:9",
    );
    let spot_sl_err = spot_adapter
        .modify_pending_order(&ModifyPendingOrderInput {
            broker_id: "binance".to_string(),
            symbol: "ETHUSDT".to_string(),
            order_id: "sp-1".to_string(),
            side: "BUY".to_string(),
            order_type: "LIMIT".to_string(),
            quantity: 1.5,
            price: 2900.0,
            stop_loss: Some(2700.0),
            take_profit: Some(3300.0),
        })
        .await
        .unwrap_err();
    assert!(spot_sl_err.contains("Spot"), "{}", spot_sl_err);
    assert!(
        spot_server.requests().is_empty(),
        "Order lama Spot tidak boleh dibatalkan saat SL/TP ditolak"
    );

    let spot_res = spot_adapter
        .modify_pending_order(&ModifyPendingOrderInput {
            broker_id: "binance".to_string(),
            symbol: "ETHUSDT".to_string(),
            order_id: "sp-1".to_string(),
            side: "BUY".to_string(),
            order_type: "LIMIT".to_string(),
            quantity: 1.5,
            price: 2900.0,
            stop_loss: None,
            take_profit: None,
        })
        .await
        .unwrap();
    assert_eq!(spot_res.order_id, "sp-9");
    let spot_reqs = spot_server.requests();
    assert_eq!(spot_reqs.len(), 2);
    assert_eq!(spot_reqs[0].path, "/api/v3/order");
    assert_eq!(spot_reqs[1].path, "/api/v3/order");
    verify_binance_hmac_query(&spot_reqs[0].query, "s-spot");
    verify_binance_hmac_query(&spot_reqs[1].query, "s-spot");

    // 4. Error saat cancel order lama gagal
    let cancel_err_server = MockHttpServer::start(|_| {
        MockHttpResponse::json(
            "HTTP/1.1 400 Bad Request",
            serde_json::json!({ "code": -2011, "msg": "Unknown order sent." }),
        )
    })
    .await;
    let cancel_err_adapter = BinanceAdapter::with_base_urls(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "futures".to_string(),
            api_key: "k-fut".to_string(),
            api_secret_plain: "s-fut".to_string(),
            endpoint_url: String::new(),
            is_verified: true,
        },
        "http://127.0.0.1:9",
        cancel_err_server.base_url(),
    );
    let del_err = cancel_err_adapter
        .modify_pending_order(&ModifyPendingOrderInput {
            broker_id: "binance".to_string(),
            symbol: "BTCUSDT".to_string(),
            order_id: "missing".to_string(),
            side: "BUY".to_string(),
            order_type: "LIMIT".to_string(),
            quantity: 0.1,
            price: 88000.0,
            stop_loss: None,
            take_profit: None,
        })
        .await
        .unwrap_err();
    assert!(del_err.contains("Gagal membatalkan order lama Binance"), "{}", del_err);

    // 5. Binance Futures mempropagasikan error place_futures_close_tpsl jika pemasangan SL/TP gagal
    let tpsl_err_server = MockHttpServer::start(|req| match (req.method.as_str(), req.path.as_str()) {
        ("DELETE", "/fapi/v1/order") => {
            MockHttpResponse::json("HTTP/1.1 200 OK", serde_json::json!({ "status": "CANCELED" }))
        }
        ("POST", "/fapi/v1/order") if req.query.contains("closePosition=true") => {
            MockHttpResponse::json(
                "HTTP/1.1 400 Bad Request",
                serde_json::json!({ "code": -2021, "msg": "SL would immediately trigger." }),
            )
        }
        ("POST", "/fapi/v1/order") => {
            MockHttpResponse::json("HTTP/1.1 200 OK", serde_json::json!({ "orderId": 77003 }))
        }
        _ => MockHttpResponse::json("HTTP/1.1 404 Not Found", serde_json::json!({})),
    })
    .await;
    let tpsl_err_adapter = BinanceAdapter::with_base_urls(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "futures".to_string(),
            api_key: "k-fut".to_string(),
            api_secret_plain: "s-fut".to_string(),
            endpoint_url: String::new(),
            is_verified: true,
        },
        "http://127.0.0.1:9",
        tpsl_err_server.base_url(),
    );
    let tpsl_err = tpsl_err_adapter
        .modify_pending_order(&ModifyPendingOrderInput {
            broker_id: "binance".to_string(),
            symbol: "BTCUSDT".to_string(),
            order_id: "77001".to_string(),
            side: "BUY".to_string(),
            order_type: "LIMIT".to_string(),
            quantity: 0.1,
            price: 89000.0,
            stop_loss: Some(88000.0),
            take_profit: None,
        })
        .await
        .unwrap_err();
    assert!(tpsl_err.contains("SL would immediately trigger"), "{}", tpsl_err);
}

#[tokio::test]
async fn test_t281_bitunix_modify_pending_order_direct_and_cancel_replace_fallback() {
    // 1. Modify langsung sukses -> tidak memanggil cancel_orders / place_order
    let direct_server = MockHttpServer::start(|req| match req.path.as_str() {
        "/api/v1/futures/trade/modify_order" => {
            MockHttpResponse::json("HTTP/1.1 200 OK", serde_json::json!({ "code": 0 }))
        }
        _ => MockHttpResponse::json("HTTP/1.1 404 Not Found", serde_json::json!({})),
    })
    .await;
    let direct_adapter = BitunixAdapter::with_base_url(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "futures".to_string(),
            api_key: "bx-k".to_string(),
            api_secret_plain: "bx-s".to_string(),
            endpoint_url: direct_server.base_url(),
            is_verified: true,
        },
        direct_server.base_url(),
    );
    let direct_res = direct_adapter
        .modify_pending_order(&ModifyPendingOrderInput {
            broker_id: "bitunix".to_string(),
            symbol: "BITUNIX:SOLUSDT.P".to_string(),
            order_id: "ord-10".to_string(),
            side: "BUY".to_string(),
            order_type: "LIMIT".to_string(),
            quantity: 3.0,
            price: 145.5,
            stop_loss: Some(138.0),
            take_profit: Some(165.0),
        })
        .await
        .unwrap();
    assert!(direct_res.success);
    assert_eq!(direct_res.order_id, "ord-10");
    let d_reqs = direct_server.requests();
    assert_eq!(d_reqs.len(), 1);
    verify_bitunix_sha256_headers(&d_reqs[0], "bx-k", "bx-s");
    let d_body: serde_json::Value = serde_json::from_str(&d_reqs[0].body).unwrap();
    assert_eq!(d_body["orderId"], "ord-10");
    assert_eq!(d_body["symbol"], "SOLUSDT");
    assert_eq!(d_body["price"], "145.5");
    assert_eq!(d_body["qty"], "3");
    assert_eq!(d_body["slPrice"], "138");
    assert_eq!(d_body["tpPrice"], "165");

    // 2. Fallback cancel-replace saat modify_order ditolak
    let fb_server = MockHttpServer::start(|req| match req.path.as_str() {
        "/api/v1/futures/trade/modify_order" => MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!({ "code": 20001, "msg": "Modify not allowed" }),
        ),
        "/api/v1/futures/trade/cancel_orders" => {
            MockHttpResponse::json("HTTP/1.1 200 OK", serde_json::json!({ "code": 0 }))
        }
        "/api/v1/futures/trade/place_order" => MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!({ "code": 0, "data": { "orderId": "ord-22" } }),
        ),
        _ => MockHttpResponse::json("HTTP/1.1 404 Not Found", serde_json::json!({})),
    })
    .await;
    let fb_adapter = BitunixAdapter::with_base_url(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "futures".to_string(),
            api_key: "bx-k".to_string(),
            api_secret_plain: "bx-s".to_string(),
            endpoint_url: fb_server.base_url(),
            is_verified: true,
        },
        fb_server.base_url(),
    );
    let fb_res = fb_adapter
        .modify_pending_order(&ModifyPendingOrderInput {
            broker_id: "bitunix".to_string(),
            symbol: "BTCUSDT".to_string(),
            order_id: "ord-21".to_string(),
            side: "sell".to_string(),
            order_type: "LIMIT".to_string(),
            quantity: 0.4,
            price: 93000.0,
            stop_loss: Some(94500.0),
            take_profit: Some(89000.0),
        })
        .await
        .unwrap();
    assert!(fb_res.success);
    assert_eq!(fb_res.order_id, "ord-22");
    assert!(fb_res.message.contains("cancel-replace"), "{}", fb_res.message);

    let fb_reqs = fb_server.requests();
    assert_eq!(fb_reqs.len(), 3);
    assert_eq!(fb_reqs[0].path, "/api/v1/futures/trade/modify_order");
    assert_eq!(fb_reqs[1].path, "/api/v1/futures/trade/cancel_orders");
    verify_bitunix_sha256_headers(&fb_reqs[1], "bx-k", "bx-s");
    let cancel_body: serde_json::Value = serde_json::from_str(&fb_reqs[1].body).unwrap();
    assert_eq!(cancel_body["symbol"], "BTCUSDT");
    assert_eq!(cancel_body["orderList"][0]["orderId"], "ord-21");

    assert_eq!(fb_reqs[2].path, "/api/v1/futures/trade/place_order");
    verify_bitunix_sha256_headers(&fb_reqs[2], "bx-k", "bx-s");
    let place_body: serde_json::Value = serde_json::from_str(&fb_reqs[2].body).unwrap();
    assert_eq!(place_body["side"], "SELL");
    assert_eq!(place_body["tradeSide"], "OPEN");
    assert_eq!(place_body["orderType"], "LIMIT");
    assert_eq!(place_body["effect"], "GTC");
    assert_eq!(place_body["price"], "93000");
    assert_eq!(place_body["qty"], "0.4");
    assert_eq!(place_body["slPrice"], "94500");
    assert_eq!(place_body["tpPrice"], "89000");

    // 3. Error saat cancel_orders gagal setelah modify_order ditolak
    let err_server = MockHttpServer::start(|req| match req.path.as_str() {
        "/api/v1/futures/trade/modify_order" => MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!({ "code": -1, "msg": "Order filled" }),
        ),
        "/api/v1/futures/trade/cancel_orders" => MockHttpResponse::json(
            "HTTP/1.1 200 OK",
            serde_json::json!({ "code": -1, "msg": "Cancel rejected" }),
        ),
        _ => MockHttpResponse::json("HTTP/1.1 404 Not Found", serde_json::json!({})),
    })
    .await;
    let err_adapter = BitunixAdapter::with_base_url(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "futures".to_string(),
            api_key: "bx-k".to_string(),
            api_secret_plain: "bx-s".to_string(),
            endpoint_url: err_server.base_url(),
            is_verified: true,
        },
        err_server.base_url(),
    );
    let err = err_adapter
        .modify_pending_order(&ModifyPendingOrderInput {
            broker_id: "bitunix".to_string(),
            symbol: "BTCUSDT".to_string(),
            order_id: "ord-99".to_string(),
            side: "BUY".to_string(),
            order_type: "LIMIT".to_string(),
            quantity: 0.1,
            price: 85000.0,
            stop_loss: None,
            take_profit: None,
        })
        .await
        .unwrap_err();
    assert!(err.contains("Bitunix Modify Order Error:"), "{}", err);
}

#[tokio::test]
async fn test_t281_mt5_modify_pending_order_loopback_and_http_rejection() {
    // 1. Jalur Loopback: dispatch MODIFY_ORDER dan terima ACK via /mt5-sync + /mt5-ack
    let probe = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let free_port = probe.local_addr().unwrap().port();
    drop(probe);

    let mt5_state = Mt5BridgeState::new();
    {
        let mut g = mt5_state.cache.lock().unwrap();
        g.expected_token = "tok-ord".to_string();
    }
    let loopback_adapter = Mt5LoopbackAdapter::new(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "cfd".to_string(),
            api_key: String::new(),
            api_secret_plain: "tok-ord".to_string(),
            endpoint_url: format!("http://127.0.0.1:{}", free_port),
            is_verified: true,
        },
        mt5_state.clone(),
    );

    let cache_clone = Arc::clone(&mt5_state.cache);
    let ea_task = tokio::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        let (st, sync_resp) = call_mt5(
            &cache_clone,
            None,
            "POST",
            "/mt5-sync",
            "tok-ord",
            r#"{"currency":"USD","server":"Exness","balance":1000,"equity":1000,"freeMargin":900,"positions":[],"orders":[]}"#,
        );
        assert_eq!(st, "HTTP/1.1 200 OK");
        let cmd: serde_json::Value = serde_json::from_str(&sync_resp).unwrap();
        assert_eq!(cmd["action"], "MODIFY_ORDER");
        assert_eq!(cmd["ticket"], "20002");
        assert_eq!(cmd["symbol"], "EURUSD");
        assert!((cmd["price"].as_f64().unwrap() - 1.0985).abs() < 1e-9);
        assert!((cmd["sl"].as_f64().unwrap() - 1.0920).abs() < 1e-9);
        assert!((cmd["tp"].as_f64().unwrap() - 1.1100).abs() < 1e-9);

        let ack = serde_json::json!({
            "cmdId": cmd["cmdId"],
            "ok": true,
            "ticket": "20002",
            "retcode": 10009,
            "message": "Order modified"
        })
        .to_string();
        let (ack_st, _) = call_mt5(&cache_clone, None, "POST", "/mt5-ack", "tok-ord", &ack);
        assert_eq!(ack_st, "HTTP/1.1 200 OK");
    });

    let res = loopback_adapter
        .modify_pending_order(&ModifyPendingOrderInput {
            broker_id: "mt5".to_string(),
            symbol: "EURUSD".to_string(),
            order_id: "20002".to_string(),
            side: "BUY".to_string(),
            order_type: "LIMIT".to_string(),
            quantity: 0.2,
            price: 1.0985,
            stop_loss: Some(1.0920),
            take_profit: Some(1.1100),
        })
        .await
        .unwrap();
    ea_task.await.unwrap();
    assert!(res.success);
    assert_eq!(res.order_id, "20002");

    // 2. Non-loopback HTTP endpoint menolak modify pending order
    let http_adapter = Mt5LoopbackAdapter::with_http_endpoint_only(
        shared_http_client().unwrap(),
        StoredBrokerRow {
            market_mode: "cfd".to_string(),
            api_key: String::new(),
            api_secret_plain: "tok-http".to_string(),
            endpoint_url: "http://127.0.0.1:19999".to_string(),
            is_verified: true,
        },
        Mt5BridgeState::new(),
    );
    let http_err = http_adapter
        .modify_pending_order(&ModifyPendingOrderInput {
            broker_id: "mt5".to_string(),
            symbol: "EURUSD".to_string(),
            order_id: "20002".to_string(),
            side: "BUY".to_string(),
            order_type: "LIMIT".to_string(),
            quantity: 0.2,
            price: 1.0985,
            stop_loss: None,
            take_profit: None,
        })
        .await
        .unwrap_err();
    assert!(
        http_err.contains("Modify pending order membutuhkan Local MT5 Bridge"),
        "{}",
        http_err
    );
}

#[tokio::test]
async fn test_t281_modify_lifecycle_via_verified_gate() {
    let server = MockHttpServer::start(|req| match (req.method.as_str(), req.path.as_str()) {
        ("GET", "/fapi/v1/openOrders") => MockHttpResponse::json("HTTP/1.1 200 OK", serde_json::json!([])),
        ("DELETE", "/fapi/v1/order") => {
            MockHttpResponse::json("HTTP/1.1 200 OK", serde_json::json!({ "status": "CANCELED" }))
        }
        ("POST", "/fapi/v1/order") => {
            MockHttpResponse::json("HTTP/1.1 200 OK", serde_json::json!({ "orderId": 88002 }))
        }
        _ => MockHttpResponse::json("HTTP/1.1 404 Not Found", serde_json::json!({})),
    })
    .await;

    let conn = rusqlite::Connection::open_in_memory().unwrap();
    ensure_broker_table(&conn).unwrap();
    let mt5_state = Mt5BridgeState::new();
    conn.execute(
        "INSERT INTO broker_credentials (broker_id, market_mode, api_key, api_secret_enc, endpoint_url, is_verified, updated_at)
         VALUES ('binance', 'futures', 'k-gate', ?1, ?2, 0, 1)",
        rusqlite::params![seal_secret("s-gate"), server.base_url()],
    )
    .unwrap();

    // Sebelum verifikasi: gate menolak modify
    assert!(prepare_adapter_from_conn(&conn, &mt5_state, "binance", true).is_err());

    mark_broker_verified(&conn, "binance").unwrap();
    let adapter = prepare_adapter_from_conn(&conn, &mt5_state, "binance", true).unwrap();

    let pos_res = adapter
        .modify_position_tpsl("BTCUSDT", "BTCUSDT:LONG", Some(87000.0), Some(96000.0))
        .await
        .unwrap();
    assert!(pos_res.success);

    let ord_res = adapter
        .modify_pending_order(&ModifyPendingOrderInput {
            broker_id: "binance".to_string(),
            symbol: "BTCUSDT".to_string(),
            order_id: "88001".to_string(),
            side: "BUY".to_string(),
            order_type: "LIMIT".to_string(),
            quantity: 0.2,
            price: 89000.0,
            stop_loss: None,
            take_profit: None,
        })
        .await
        .unwrap();
    assert_eq!(ord_res.order_id, "88002");
}

#[tokio::test]
async fn test_t283_mt5_protection_commands_via_adapter_and_verified_gate() {
    let conn = rusqlite::Connection::open_in_memory().unwrap();
    ensure_broker_table(&conn).unwrap();
    let mt5_state = Mt5BridgeState::new();

    // 1. Belum ada config MT5 -> ditolak
    let err_missing = Mt5LoopbackAdapter::from_verified_loopback_conn(&conn, &test_vault_dir(), &mt5_state)
        .err()
        .unwrap();
    assert!(err_missing.contains("belum dikonfigurasi"), "{}", err_missing);

    // 2. Belum terverifikasi -> ditolak dengan pesan gate loopback MT5
    let probe = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let free_port = probe.local_addr().unwrap().port();
    drop(probe);
    let loopback_url = format!("http://127.0.0.1:{}", free_port);

    conn.execute(
        "INSERT INTO broker_credentials (broker_id, market_mode, api_key, api_secret_enc, endpoint_url, is_verified, updated_at)
         VALUES ('mt5', 'cfd', '', ?1, ?2, 0, 1)",
        rusqlite::params![seal_secret("tok-prot"), loopback_url],
    )
    .unwrap();
    let err_unverified = Mt5LoopbackAdapter::from_verified_loopback_conn(&conn, &test_vault_dir(), &mt5_state)
        .err()
        .unwrap();
    assert!(
        err_unverified.contains("Local MT5 Bridge belum aktif/terverifikasi"),
        "{}",
        err_unverified
    );

    // 3. Terverifikasi tapi non-loopback -> ditolak
    conn.execute(
        "UPDATE broker_credentials SET is_verified = 1, endpoint_url = 'https://remote-mt5.example.com' WHERE broker_id = 'mt5'",
        [],
    )
    .unwrap();
    let err_remote = Mt5LoopbackAdapter::from_verified_loopback_conn(&conn, &test_vault_dir(), &mt5_state)
        .err()
        .unwrap();
    assert!(
        err_remote.contains("Local MT5 Bridge belum aktif/terverifikasi"),
        "{}",
        err_remote
    );

    // 4. Terverifikasi & loopback -> set_position_protection & clear_position_protection kirim command EA
    conn.execute(
        "UPDATE broker_credentials SET endpoint_url = ?1 WHERE broker_id = 'mt5'",
        rusqlite::params![loopback_url],
    )
    .unwrap();
    let adapter = Mt5LoopbackAdapter::from_verified_loopback_conn(&conn, &test_vault_dir(), &mt5_state).unwrap();

    let cache_set = Arc::clone(&mt5_state.cache);
    let ea_set = tokio::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        let (st, sync_resp) = call_mt5(
            &cache_set,
            None,
            "POST",
            "/mt5-sync",
            "tok-prot",
            r#"{"currency":"USD","server":"Exness","balance":1000,"equity":1000,"freeMargin":900,"positions":[],"orders":[]}"#,
        );
        assert_eq!(st, "HTTP/1.1 200 OK");
        let cmd: serde_json::Value = serde_json::from_str(&sync_resp).unwrap();
        assert_eq!(cmd["action"], "SET_PROTECTION");
        assert_eq!(cmd["ticket"], "30001");
        assert_eq!(cmd["symbol"], "XAUUSD");
        assert_eq!(cmd["bepEnabled"], true);
        assert_eq!(cmd["trailEnabled"], true);
        assert_eq!(cmd["partialEnabled"], true);
        assert!((cmd["partialR"].as_f64().unwrap() - 1.25).abs() < 1e-6);

        let ack = serde_json::json!({
            "cmdId": cmd["cmdId"],
            "ok": true,
            "ticket": "30001",
            "retcode": 0,
            "message": ""
        })
        .to_string();
        let (ack_st, _) = call_mt5(&cache_set, None, "POST", "/mt5-ack", "tok-prot", &ack);
        assert_eq!(ack_st, "HTTP/1.1 200 OK");
    });

    let set_res = adapter
        .set_position_protection(&SetMt5ProtectionInput {
            ticket: " 30001 ".to_string(),
            symbol: " XAUUSD ".to_string(),
            bep_enabled: true,
            bep_trigger_r: 1.5,
            bep_trigger_price: 2655.0,
            bep_offset_pts: 10.0,
            initial_risk_price: 5.0,
            trail_enabled: true,
            trail_dist_pts: 25.0,
            trail_step_pts: 5.0,
            trail_act_pts: 15.0,
            trail_dist_r: 0.5,
            trail_act_r: 1.0,
            partial_enabled: true,
            partial_price: 2670.0,
            partial_r: 1.25,
            partial_pct: 50.0,
            bep_after_partial: true,
        })
        .await
        .unwrap();
    ea_set.await.unwrap();
    assert!(set_res.success);
    assert_eq!(set_res.order_id, "30001");
    assert_eq!(set_res.message, "Aturan proteksi EA MT5 diaktifkan.");

    let cache_clr = Arc::clone(&mt5_state.cache);
    let ea_clr = tokio::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        let (st, sync_resp) = call_mt5(
            &cache_clr,
            None,
            "POST",
            "/mt5-sync",
            "tok-prot",
            r#"{"currency":"USD","server":"Exness","balance":1000,"equity":1000,"freeMargin":900,"positions":[],"orders":[]}"#,
        );
        assert_eq!(st, "HTTP/1.1 200 OK");
        let cmd: serde_json::Value = serde_json::from_str(&sync_resp).unwrap();
        assert_eq!(cmd["action"], "CLEAR_PROTECTION");
        assert_eq!(cmd["ticket"], "30001");

        let ack = serde_json::json!({
            "cmdId": cmd["cmdId"],
            "ok": true,
            "ticket": "30001",
            "retcode": 0,
            "message": "Proteksi dibersihkan EA"
        })
        .to_string();
        let (ack_st, _) = call_mt5(&cache_clr, None, "POST", "/mt5-ack", "tok-prot", &ack);
        assert_eq!(ack_st, "HTTP/1.1 200 OK");
    });

    let clr_res = adapter.clear_position_protection(" 30001 ").await.unwrap();
    ea_clr.await.unwrap();
    assert!(clr_res.success);
    assert_eq!(clr_res.order_id, " 30001 ");
    assert_eq!(clr_res.message, "Proteksi dibersihkan EA");
}

#[tokio::test]
async fn test_t283_mt5_market_data_and_watch_symbols_via_adapter() {
    let conn = rusqlite::Connection::open_in_memory().unwrap();
    ensure_broker_table(&conn).unwrap();
    let mt5_state = Mt5BridgeState::new();

    // 1. Sebelum ada config MT5 di DB, list_symbols_from_conn tetap aman (best-effort)
    {
        let mut g = mt5_state.cache.lock().unwrap();
        g.protections.push(BrokerProtectionRule {
            ticket: "40001".to_string(),
            symbol: "EURUSD".to_string(),
            bep_enabled: true,
            bep_trigger_r: 1.0,
            bep_trigger_price: 1.1,
            bep_offset_pts: 5.0,
            initial_risk_price: 0.005,
            bep_done: false,
            trail_enabled: false,
            trail_dist_pts: 0.0,
            trail_step_pts: 0.0,
            trail_act_pts: 0.0,
            trail_dist_r: 0.0,
            trail_act_r: 0.0,
            is_pending_armed: false,
            partial_enabled: false,
            partial_price: 0.0,
            partial_r: 0.0,
            partial_pct: 0.0,
            bep_after_partial: false,
            partial_done: false,
        });
        g.symbols.push(Mt5MarketWatchSymbol {
            symbol: "EURUSD".to_string(),
            description: "Euro vs US Dollar".to_string(),
            digits: 5,
            point: 0.00001,
            tick_size: 0.00001,
            bid: 1.095,
            ask: 1.0952,
            spread: 20,
            updated_at_ms: 1000,
            contract_size: 100000.0,
            tick_value: 1.0,
            volume_min: 0.01,
            volume_step: 0.01,
            volume_max: 100.0,
            trade_mode: None,
            market_status: None,
            next_open_ms: None,
            next_close_ms: None,
            last_tick_time_ms: None,
            server_time_ms: None,
        });
    }
    let protections = Mt5LoopbackAdapter::list_protections(&mt5_state).unwrap();
    assert_eq!(protections.len(), 1);
    assert_eq!(protections[0].ticket, "40001");

    let symbols_no_cfg = Mt5LoopbackAdapter::list_symbols_from_conn(Some(&conn), Some(&test_vault_dir()), &mt5_state).unwrap();
    assert_eq!(symbols_no_cfg.len(), 1);
    assert_eq!(symbols_no_cfg[0].symbol, "EURUSD");

    // 2. update_watch_symbols membersihkan prefix mt5:/MT5: dan item kosong
    Mt5LoopbackAdapter::update_watch_symbols(
        &mt5_state,
        vec![
            " mt5:EURUSD ".to_string(),
            "MT5:XAUUSD".to_string(),
            "   ".to_string(),
            "mt5:".to_string(),
        ],
    )
    .unwrap();
    {
        let g = mt5_state.cache.lock().unwrap();
        assert_eq!(g.watch_symbols.len(), 2);
        assert!(g.watch_symbols.contains("EURUSD"));
        assert!(g.watch_symbols.contains("XAUUSD"));
    }

    // 3. Dengan config loopback MT5 di DB, fetch_candles_from_conn menyalakan listener best-effort & membersihkan prefix
    let probe = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let free_port = probe.local_addr().unwrap().port();
    drop(probe);
    let loopback_url = format!("http://127.0.0.1:{}", free_port);
    conn.execute(
        "INSERT INTO broker_credentials (broker_id, market_mode, api_key, api_secret_enc, endpoint_url, is_verified, updated_at)
         VALUES ('mt5', 'cfd', '', ?1, ?2, 1, 1)",
        rusqlite::params![seal_secret("tok-candles"), loopback_url],
    )
    .unwrap();

    // list_symbols_from_conn sinkronkan token ke cache via ensure_mt5_loopback_listener
    let symbols_with_cfg = Mt5LoopbackAdapter::list_symbols_from_conn(Some(&conn), Some(&test_vault_dir()), &mt5_state).unwrap();
    assert_eq!(symbols_with_cfg.len(), 1);
    assert_eq!(mt5_state.cache.lock().unwrap().expected_token, "tok-candles");

    let cache_clone = Arc::clone(&mt5_state.cache);
    let ea_task = tokio::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        let (st, sync_resp) = call_mt5(
            &cache_clone,
            None,
            "POST",
            "/mt5-sync",
            "tok-candles",
            r#"{"currency":"USD","server":"Exness","balance":1000,"equity":1000,"freeMargin":900,"positions":[],"orders":[]}"#,
        );
        assert_eq!(st, "HTTP/1.1 200 OK");
        let cmd: serde_json::Value = serde_json::from_str(&sync_resp).unwrap();
        assert_eq!(cmd["action"], "RATES");
        assert_eq!(cmd["symbol"], "EURUSD");
        assert_eq!(cmd["timeframe"], "15m");
        assert_eq!(cmd["count"], 100);

        let rates_body = serde_json::json!({
            "cmdId": cmd["cmdId"],
            "bars": [
                { "time": 1700000000, "open": 1.09, "high": 1.095, "low": 1.089, "close": 1.094, "volume": 120.0 }
            ]
        })
        .to_string();
        let (rst, _) = call_mt5(&cache_clone, None, "POST", "/mt5-rates", "tok-candles", &rates_body);
        assert_eq!(rst, "HTTP/1.1 200 OK");
    });

    let candles = Mt5LoopbackAdapter::fetch_candles_from_conn(
        Some(&conn),
        Some(&test_vault_dir()),
        &mt5_state,
        " MT5:EURUSD ",
        "15m",
        Some(100),
    )
    .await
    .unwrap();
    ea_task.await.unwrap();
    assert_eq!(candles.len(), 1);
    assert!((candles[0].close - 1.094).abs() < 1e-9);
}

#[tokio::test]
async fn test_t283_endpoint_defaults_save_hook_and_capabilities_alignment() {
    use super::adapter::default_broker_endpoint;

    // 1. Default endpoint bersumber dari masing-masing modul adapter
    assert_eq!(default_broker_endpoint("mt5"), "http://127.0.0.1:15555");
    assert_eq!(default_broker_endpoint("bitunix"), "https://fapi.bitunix.com");
    assert_eq!(default_broker_endpoint("binance"), "https://fapi.binance.com");

    // 2. save_broker_credentials_with_conn mengisi default endpoint dan mengaktifkan listener MT5
    let probe = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let free_port = probe.local_addr().unwrap().port();
    drop(probe);
    let mt5_loopback_url = format!("http://127.0.0.1:{}", free_port);

    let conn = rusqlite::Connection::open_in_memory().unwrap();
    ensure_broker_table(&conn).unwrap();
    let mt5_state = Mt5BridgeState::new();

    let saved_bx = save_broker_credentials_with_conn(
        &conn,
        &test_vault_dir(),
        &mt5_state,
        SaveBrokerCredentialsInput {
            broker_id: "bitunix".to_string(),
            market_mode: "futures".to_string(),
            api_key: "bx-key-1234".to_string(),
            api_secret: "bx-sec-5678".to_string(),
            endpoint_url: None,
        },
    )
    .unwrap();
    assert_eq!(saved_bx.endpoint_url, "https://fapi.bitunix.com");
    assert!(!saved_bx.is_verified);

    let saved_mt5 = save_broker_credentials_with_conn(
        &conn,
        &test_vault_dir(),
        &mt5_state,
        SaveBrokerCredentialsInput {
            broker_id: "mt5".to_string(),
            market_mode: "cfd".to_string(),
            api_key: String::new(),
            api_secret: "tok-saved-283".to_string(),
            endpoint_url: Some(mt5_loopback_url.clone()),
        },
    )
    .unwrap();
    assert_eq!(saved_mt5.endpoint_url, mt5_loopback_url);
    assert_eq!(mt5_state.cache.lock().unwrap().expected_token, "tok-saved-283");

    // 3. Audit keselarasan BrokerCapabilities keempat profil adapter
    let client = shared_http_client().unwrap();
    let spot = BinanceAdapter::new(
        client.clone(),
        StoredBrokerRow {
            market_mode: "spot".to_string(),
            api_key: "k".to_string(),
            api_secret_plain: "s".to_string(),
            endpoint_url: default_broker_endpoint("binance").to_string(),
            is_verified: true,
        },
    );
    assert_eq!(
        spot.capabilities(),
        BrokerCapabilities {
            supports_entry_sl_tp: false,
            supports_close_position: false,
            close_requires_volume: false,
            supports_modify_position_tpsl: false,
            supports_modify_pending_order: true,
            supports_partial_tpsl: false,
            supports_trade_history: false,
        }
    );

    let futures = BinanceAdapter::new(
        client.clone(),
        StoredBrokerRow {
            market_mode: "futures".to_string(),
            api_key: "k".to_string(),
            api_secret_plain: "s".to_string(),
            endpoint_url: default_broker_endpoint("binance").to_string(),
            is_verified: true,
        },
    );
    assert_eq!(
        futures.capabilities(),
        BrokerCapabilities {
            supports_entry_sl_tp: false,
            supports_close_position: true,
            close_requires_volume: true,
            supports_modify_position_tpsl: true,
            supports_modify_pending_order: true,
            supports_partial_tpsl: true,
            supports_trade_history: true,
        }
    );

    let bitunix = BitunixAdapter::new(
        client.clone(),
        StoredBrokerRow {
            market_mode: "futures".to_string(),
            api_key: "k".to_string(),
            api_secret_plain: "s".to_string(),
            endpoint_url: default_broker_endpoint("bitunix").to_string(),
            is_verified: true,
        },
    );
    assert_eq!(
        bitunix.capabilities(),
        BrokerCapabilities {
            supports_entry_sl_tp: true,
            supports_close_position: true,
            close_requires_volume: true,
            supports_modify_position_tpsl: true,
            supports_modify_pending_order: true,
            supports_partial_tpsl: true,
            supports_trade_history: true,
        }
    );

    let mt5 = Mt5LoopbackAdapter::new(
        client,
        StoredBrokerRow {
            market_mode: "cfd".to_string(),
            api_key: String::new(),
            api_secret_plain: "tok".to_string(),
            endpoint_url: default_broker_endpoint("mt5").to_string(),
            is_verified: true,
        },
        mt5_state,
    );
    assert_eq!(
        mt5.capabilities(),
        BrokerCapabilities {
            supports_entry_sl_tp: true,
            supports_close_position: true,
            close_requires_volume: false,
            supports_modify_position_tpsl: true,
            supports_modify_pending_order: true,
            supports_partial_tpsl: true,
            supports_trade_history: true,
        }
    );
}

#[tokio::test]
async fn test_mt5_capabilities_reflect_loopback_vs_non_loopback() {
    let client = shared_http_client().unwrap();
    let mt5_state = Mt5BridgeState::new();
    {
        let mut g = mt5_state.cache.lock().unwrap();
        g.partial_levels.push(BrokerPartialTpSlItem {
            id: "pt-stale".to_string(),
            position_id: "1".to_string(),
            symbol: "EURUSD".to_string(),
            kind: "TP".to_string(),
            trigger_price: 1.12,
            quantity: 0.1,
            percentage: 50.0,
            bep_after_hit: false,
            status: "ACTIVE".to_string(),
        });
    }

    let loopback = Mt5LoopbackAdapter::new(
        client.clone(),
        StoredBrokerRow {
            market_mode: "cfd".to_string(),
            api_key: String::new(),
            api_secret_plain: "tok".to_string(),
            endpoint_url: "http://127.0.0.1:15555".to_string(),
            is_verified: true,
        },
        mt5_state.clone(),
    );
    assert_eq!(
        loopback.capabilities(),
        BrokerCapabilities {
            supports_entry_sl_tp: true,
            supports_close_position: true,
            close_requires_volume: false,
            supports_modify_position_tpsl: true,
            supports_modify_pending_order: true,
            supports_partial_tpsl: true,
            supports_trade_history: true,
        }
    );

    let expected_non_loopback_caps = BrokerCapabilities {
        supports_entry_sl_tp: true,
        supports_close_position: true,
        close_requires_volume: false,
        supports_modify_position_tpsl: true,
        supports_modify_pending_order: false,
        supports_partial_tpsl: false,
        supports_trade_history: false,
    };

    let remote_url = Mt5LoopbackAdapter::new(
        client.clone(),
        StoredBrokerRow {
            market_mode: "cfd".to_string(),
            api_key: String::new(),
            api_secret_plain: "tok".to_string(),
            endpoint_url: "http://192.168.1.50:15555".to_string(),
            is_verified: true,
        },
        mt5_state.clone(),
    );
    assert_eq!(remote_url.capabilities(), expected_non_loopback_caps);
    assert!(remote_url.get_partial_tpsl().await.unwrap().is_empty());
    assert!(remote_url.get_trade_history(7).await.unwrap().is_empty());

    let http_only = Mt5LoopbackAdapter::with_http_endpoint_only(
        client,
        StoredBrokerRow {
            market_mode: "cfd".to_string(),
            api_key: String::new(),
            api_secret_plain: "tok".to_string(),
            endpoint_url: "http://127.0.0.1:15555".to_string(),
            is_verified: true,
        },
        mt5_state,
    );
    assert_eq!(http_only.capabilities(), expected_non_loopback_caps);
    assert!(http_only.get_partial_tpsl().await.unwrap().is_empty());
    assert!(http_only.get_trade_history(7).await.unwrap().is_empty());
}

#[test]
fn test_validate_manual_order_request_only_requires_price_for_limit() {
    use super::adapter::validate_manual_order_request;

    let limit_err = validate_manual_order_request(&ManualOrderRequest {
        broker_id: "binance".to_string(),
        symbol: "BTCUSDT".to_string(),
        side: "buy".to_string(),
        order_type: "limit".to_string(),
        quantity: 0.1,
        price: None,
        stop_loss: None,
        take_profit: None,
        leverage: None,
    })
    .unwrap_err();
    assert!(limit_err.contains("Harga LIMIT"), "{}", limit_err);

    // STOP tanpa price diizinkan oleh validasi dasar (validasi STOP tetap spesifik di Mt5LoopbackAdapter)
    let stop_ok = validate_manual_order_request(&ManualOrderRequest {
        broker_id: "binance".to_string(),
        symbol: "BTCUSDT".to_string(),
        side: "buy".to_string(),
        order_type: "stop".to_string(),
        quantity: 0.1,
        price: None,
        stop_loss: None,
        take_profit: None,
        leverage: None,
    })
    .unwrap();
    assert_eq!(stop_ok, ("BUY".to_string(), "STOP".to_string(), None));
}

#[test]
fn test_modify_partial_tpsl_price_converts_into_upsert_input() {
    let mod_input = ModifyPartialTpSlPriceInput {
        broker_id: "bitunix".to_string(),
        position_id: "pos-1".to_string(),
        symbol: "BTCUSDT".to_string(),
        side: "LONG".to_string(),
        kind: "TP".to_string(),
        level_id: "lvl-9".to_string(),
        trigger_price: 99500.0,
        quantity: 0.25,
        percentage: 50.0,
        bep_after_hit: true,
    };
    let upsert = UpsertPartialTpSlInput::from(&mod_input);
    assert_eq!(upsert.broker_id, "bitunix");
    assert_eq!(upsert.position_id, "pos-1");
    assert_eq!(upsert.symbol, "BTCUSDT");
    assert_eq!(upsert.side, "LONG");
    assert_eq!(upsert.kind, "TP");
    assert_eq!(upsert.level_id.as_deref(), Some("lvl-9"));
    assert!((upsert.trigger_price - 99500.0).abs() < 1e-9);
    assert!((upsert.quantity - 0.25).abs() < 1e-9);
    assert!((upsert.percentage - 50.0).abs() < 1e-9);
    assert!(upsert.bep_after_hit);
}
