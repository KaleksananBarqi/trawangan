//! Lapisan Hybrid Data Plane untuk Local MCP Bridge.
//! - *Fast-Path SQLite* memakai koneksi *read-only* dengan proyeksi DTO *allowlist*
//!   (dilarang mengakses tabel `app_preferences` sensitif atau `broker_*`).
//! - *Live-Path IPC* mengarahkan query real-time ke frontend Svelte dengan fallback
//!   snapshot/SQLite bertanda `stale: true` saat WebView timeout.

use crate::db::{
    alerts::list_price_alerts as db_list_price_alerts, get_cached_candles, get_drawings,
    get_pine_scripts, get_providers, trading_plans::list_trading_plans as db_list_trading_plans,
    watchlists::load_watchlist_registry as db_load_watchlist_registry,
    workspaces::list_workspaces as db_list_workspaces, Candle,
};
use crate::mcp::state::{
    McpContext, FRONTEND_MUTATION_IPC_TIMEOUT, MAX_MCP_DRAWING_BATCH,
};
use rusqlite::{Connection, OpenFlags};
use serde_json::{json, Map, Value};

/// Batas keras jumlah candle per panggilan MCP untuk menjaga konteks LLM & kuota API.
pub const MAX_OHLCV_LIMIT: u32 = 1000;
pub const DEFAULT_OHLCV_LIMIT: u32 = 200;

/// Membuka koneksi SQLite WAL secara read-only agar tidak memblokir transaksi tulis utama.
pub fn with_readonly_db<T, F>(ctx: &McpContext, f: F) -> Result<T, String>
where
    F: FnOnce(&Connection) -> Result<T, String>,
{
    if !ctx.db_path.exists() {
        return Err("Basis data SQLite trawangan belum tersedia".to_string());
    }
    let flags = OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX;
    let conn = Connection::open_with_flags(&ctx.db_path, flags)
        .map_err(|e| format!("Gagal membuka SQLite read-only: {e}"))?;
    crate::db::configure_readonly_connection(&conn)
        .map_err(|e| format!("Gagal mengonfigurasi PRAGMA SQLite read-only: {e}"))?;
    f(&conn)
}

/// Mengembalikan ringkasan konteks terminal aktif dari `MCP Live State Mirror`,
/// atau fallback ke workspace pertama di SQLite dengan penanda `stale: true`.
pub async fn get_terminal_context_data(ctx: &McpContext) -> Result<Value, String> {
    let snap = ctx.snapshot.read().await.clone();
    if !snap.symbol.is_empty() || !snap.workspace_id.is_empty() {
        return Ok(json!({
            "workspaceId": snap.workspace_id,
            "workspaceName": snap.workspace_name,
            "layout": snap.layout,
            "activeCellIndex": snap.active_cell_index,
            "symbol": snap.symbol,
            "providerId": snap.provider_id,
            "timeframe": snap.timeframe,
            "priceStyle": snap.price_style,
            "timezone": snap.timezone,
            "visibleRange": snap.visible_range,
            "lastPrice": snap.last_price,
            "cells": snap.cells,
            "updatedAt": snap.updated_at,
            "stale": false
        }));
    }

    // Fallback SQLite bila mirror belum menerima sinkronisasi dari frontend
    let workspaces = read_workspaces_list(ctx)?;
    if let Some(first) = workspaces.first() {
        let mut obj = first.as_object().cloned().unwrap_or_default();
        obj.insert("stale".to_string(), Value::Bool(true));
        obj.insert(
            "note".to_string(),
            Value::String("Snapshot live belum tersedia; data berasal dari SQLite tersimpan.".to_string()),
        );
        return Ok(Value::Object(obj));
    }

    Err("Konteks terminal aktif belum tersedia; pastikan jendela trawangan terbuka.".to_string())
}

/// Mengembalikan daftar workspace tersimpan dari SQLite dengan proyeksi field aman.
pub fn read_workspaces_list(ctx: &McpContext) -> Result<Vec<Value>, String> {
    with_readonly_db(ctx, |conn| {
        let raw_list = db_list_workspaces(conn).map_err(|e| e.to_string())?;
        let mut out = Vec::with_capacity(raw_list.len());
        for raw in raw_list {
            if let Ok(val) = serde_json::from_str::<Value>(&raw) {
                let cells_summary = val
                    .get("cells")
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .enumerate()
                            .map(|(idx, c)| {
                                json!({
                                    "cellIndex": idx,
                                    "symbol": c.get("symbol").and_then(|v| v.as_str()).unwrap_or(""),
                                    "providerId": c.get("providerId").and_then(|v| v.as_str()),
                                    "timeframe": c.get("timeframe").and_then(|v| v.as_str()).unwrap_or(""),
                                    "priceStyle": c.get("priceStyle").and_then(|v| v.as_str()),
                                })
                            })
                            .collect::<Vec<_>>()
                    })
                    .unwrap_or_default();

                out.push(json!({
                    "id": val.get("id").and_then(|v| v.as_str()).unwrap_or(""),
                    "name": val.get("name").and_then(|v| v.as_str()).unwrap_or("Workspace"),
                    "schemaVersion": val.get("schemaVersion").and_then(|v| v.as_i64()).unwrap_or(2),
                    "symbol": val.get("symbol").and_then(|v| v.as_str()).unwrap_or(""),
                    "providerId": val.get("providerId").and_then(|v| v.as_str()),
                    "timeframe": val.get("timeframe").and_then(|v| v.as_str()).unwrap_or(""),
                    "layout": val.get("layout").and_then(|v| v.as_str()).unwrap_or("1"),
                    "activeCellIndex": val.get("activeCellIndex").and_then(|v| v.as_u64()).unwrap_or(0),
                    "timestamp": val.get("timestamp").and_then(|v| v.as_i64()),
                    "cells": cells_summary
                }));
            }
        }
        Ok(out)
    })
}

/// Mengembalikan kondisi detail chart aktif (sel aktif, indikator, jumlah drawing, lastPrice).
pub async fn get_active_chart_state_data(ctx: &McpContext) -> Result<Value, String> {
    let snap = ctx.snapshot.read().await.clone();
    if !snap.symbol.is_empty() {
        return Ok(json!({
            "workspaceId": snap.workspace_id,
            "activeCellIndex": snap.active_cell_index,
            "symbol": snap.symbol,
            "providerId": snap.provider_id,
            "timeframe": snap.timeframe,
            "priceStyle": snap.price_style,
            "timezone": snap.timezone,
            "visibleRange": snap.visible_range,
            "lastPrice": snap.last_price,
            "indicators": snap.indicators,
            "drawingsCount": snap.drawings.len(),
            "activePlansCount": snap.active_plans.len(),
            "updatedAt": snap.updated_at,
            "stale": false
        }));
    }

    let fallback = get_terminal_context_data(ctx).await?;
    Ok(fallback)
}

/// Mengembalikan daftar provider pasar publik (tanpa kredensial/rahasia).
pub fn read_providers_list(ctx: &McpContext) -> Result<Vec<Value>, String> {
    with_readonly_db(ctx, |conn| {
        let providers = get_providers(conn).map_err(|e| e.to_string())?;
        Ok(providers
            .into_iter()
            .map(|p| {
                json!({
                    "id": p.id,
                    "name": p.name,
                    "restUrl": p.rest_url,
                    "wsUrl": p.ws_url,
                    "isActive": p.is_active
                })
            })
            .collect())
    })
}

/// Mengembalikan daftar `price_alerts` terfilter tanpa mengekspos webhook/token eksternal.
pub fn read_price_alerts(
    ctx: &McpContext,
    symbol: Option<&str>,
    active_only: bool,
) -> Result<Vec<Value>, String> {
    let sym_filter = symbol.map(|s| s.trim().to_uppercase()).filter(|s| !s.is_empty());
    with_readonly_db(ctx, |conn| {
        let items = db_list_price_alerts(conn).map_err(|e| e.to_string())?;
        let filtered = items
            .into_iter()
            .filter(|item| {
                if active_only && !item.get("active").and_then(|v| v.as_bool()).unwrap_or(false) {
                    return false;
                }
                if let Some(target_sym) = &sym_filter {
                    let row_sym = item
                        .get("symbol")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_uppercase();
                    if !row_sym.contains(target_sym) {
                        return false;
                    }
                }
                true
            })
            .collect();
        Ok(filtered)
    })
}

/// Memecah entri watchlist (`providerId:symbol` atau pembatas `#section`).
fn parse_watchlist_entry(raw: &str) -> Value {
    let trimmed = raw.trim();
    if let Some(title) = trimmed.strip_prefix('#') {
        return json!({
            "kind": "section",
            "raw": raw,
            "title": title.trim()
        });
    }
    if let Some((prov, sym)) = trimmed.split_once(':') {
        json!({
            "kind": "instrument",
            "raw": raw,
            "providerId": prov.trim().to_lowercase(),
            "symbol": sym.trim()
        })
    } else {
        json!({
            "kind": "instrument",
            "raw": raw,
            "providerId": "binance",
            "symbol": trimmed
        })
    }
}

/// Mengembalikan `MultiWatchlistRegistry` lengkap atau terfilter berdasarkan `watchlistId`.
pub fn read_watchlists(ctx: &McpContext, watchlist_id: Option<&str>) -> Result<Value, String> {
    let filter_id = watchlist_id.map(str::trim).filter(|s| !s.is_empty());
    with_readonly_db(ctx, |conn| {
        let Some(registry) = db_load_watchlist_registry(conn).map_err(|e| e.to_string())? else {
            return Ok(json!({
                "activeWatchlistId": "default",
                "watchlists": []
            }));
        };

        let active_id = registry
            .get("activeWatchlistId")
            .and_then(|v| v.as_str())
            .unwrap_or("default")
            .to_string();

        let lists = registry
            .get("watchlists")
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default()
            .into_iter()
            .filter(|wl| {
                if let Some(target) = filter_id {
                    wl.get("id").and_then(|v| v.as_str()) == Some(target)
                } else {
                    true
                }
            })
            .map(|wl| {
                let parsed_items = wl
                    .get("items")
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|v| v.as_str())
                            .map(parse_watchlist_entry)
                            .collect::<Vec<_>>()
                    })
                    .unwrap_or_default();

                json!({
                    "id": wl.get("id").and_then(|v| v.as_str()).unwrap_or(""),
                    "name": wl.get("name").and_then(|v| v.as_str()).unwrap_or("Watchlist"),
                    "isPreset": wl.get("isPreset").and_then(|v| v.as_bool()).unwrap_or(false),
                    "createdAt": wl.get("createdAt").and_then(|v| v.as_i64()),
                    "updatedAt": wl.get("updatedAt").and_then(|v| v.as_i64()),
                    "items": parsed_items
                })
            })
            .collect::<Vec<_>>();

        Ok(json!({
            "activeWatchlistId": active_id,
            "watchlists": lists
        }))
    })
}

/// Mengembalikan arsip Trade Plan Vault dari SQLite terfilter simbol dan limit (1..50).
pub fn read_trading_plan_vault(
    ctx: &McpContext,
    symbol: Option<&str>,
    limit: u32,
) -> Result<Vec<Value>, String> {
    let capped = limit.clamp(1, 50) as usize;
    let sym_filter = symbol.map(|s| s.trim().to_uppercase()).filter(|s| !s.is_empty());

    with_readonly_db(ctx, |conn| {
        let plans = db_list_trading_plans(conn).map_err(|e| e.to_string())?;
        let filtered = plans
            .into_iter()
            .filter(|item| {
                if let Some(target) = &sym_filter {
                    let row_sym = item
                        .get("symbol")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_uppercase();
                    if !row_sym.contains(target) {
                        return false;
                    }
                }
                true
            })
            .take(capped)
            .collect();
        Ok(filtered)
    })
}

/// Mengembalikan daftar metadata skrip Pine kustom, atau detail lengkap satu skrip berdasarkan `id`.
pub fn read_pine_scripts(ctx: &McpContext, id: Option<&str>) -> Result<Value, String> {
    let target_id = id.map(str::trim).filter(|s| !s.is_empty());
    with_readonly_db(ctx, |conn| {
        let scripts = get_pine_scripts(conn).map_err(|e| e.to_string())?;
        if let Some(script_id) = target_id {
            if let Some(found) = scripts.into_iter().find(|s| s.id == script_id) {
                return Ok(json!({
                    "script": found
                }));
            }
            return Err(format!("Skrip Pine dengan id '{script_id}' tidak ditemukan."));
        }

        let metadata = scripts
            .into_iter()
            .map(|s| {
                json!({
                    "id": s.id,
                    "title": s.title,
                    "isOverlay": s.is_overlay,
                    "codeLength": s.code.len(),
                    "createdAt": s.created_at,
                    "updatedAt": s.updated_at
                })
            })
            .collect::<Vec<_>>();
        Ok(json!({
            "count": metadata.len(),
            "scripts": metadata
        }))
    })
}

/// Membaca dokumen drawings dari SQLite berdasarkan scope `(workspaceId, providerId, symbol, timeframe)`.
fn read_drawings_from_sqlite(
    ctx: &McpContext,
    workspace_id: &str,
    provider_id: &str,
    symbol: &str,
    timeframe: &str,
) -> Result<Value, String> {
    let composite = if workspace_id.trim().is_empty() {
        format!("{provider_id}:{symbol}")
    } else {
        format!("{workspace_id}:{provider_id}:{symbol}")
    };

    with_readonly_db(ctx, |conn| {
        let raw_opt = get_drawings(conn, &composite, timeframe).map_err(|e| e.to_string())?;
        let Some(raw) = raw_opt else {
            return Ok(json!({
                "workspaceId": workspace_id,
                "providerId": provider_id,
                "symbol": symbol,
                "timeframe": timeframe,
                "drawings": [],
                "activePlans": []
            }));
        };

        let parsed: Value = serde_json::from_str(&raw).unwrap_or(Value::Null);
        let (drawings_val, meta_plans) = match parsed {
            Value::Array(arr) => (Value::Array(arr), Value::Array(Vec::new())),
            Value::Object(mut map) => {
                let meta = map.remove("_trawangan_meta");
                let plans = meta
                    .as_ref()
                    .and_then(|m| m.get("activePlans").or_else(|| m.get("activeTradingPlans")))
                    .cloned()
                    .unwrap_or_else(|| Value::Array(Vec::new()));
                let shapes = map
                    .get("drawings")
                    .or_else(|| map.get("shapes"))
                    .cloned()
                    .unwrap_or_else(|| Value::Object(map));
                (shapes, plans)
            }
            _ => (Value::Array(Vec::new()), Value::Array(Vec::new())),
        };

        Ok(json!({
            "workspaceId": workspace_id,
            "providerId": provider_id,
            "symbol": symbol,
            "timeframe": timeframe,
            "drawings": drawings_val,
            "activePlans": meta_plans
        }))
    })
}

/// Membaca daftar gambar pada scope aktif atau scope yang diminta, memprioritaskan frontend live.
pub async fn get_chart_drawings_data(
    ctx: &McpContext,
    workspace_id: Option<&str>,
    provider_id: Option<&str>,
    symbol: Option<&str>,
    timeframe: Option<&str>,
) -> Result<Value, String> {
    let snap = ctx.snapshot.read().await.clone();
    let ws = workspace_id
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&snap.workspace_id)
        .to_string();
    let prov = provider_id
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&snap.provider_id)
        .to_string();
    let sym = symbol
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&snap.symbol)
        .to_string();
    let tf = timeframe
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&snap.timeframe)
        .to_string();

    let is_active_scope = (ws.is_empty() || ws == snap.workspace_id)
        && (prov.is_empty() || prov == snap.provider_id)
        && (sym.is_empty() || sym == snap.symbol)
        && (tf.is_empty() || tf == snap.timeframe);

    if is_active_scope {
        if let Ok(live) = ctx
            .request_frontend(
                "list_chart_drawings",
                json!({
                    "workspaceId": ws,
                    "providerId": prov,
                    "symbol": sym,
                    "timeframe": tf
                }),
            )
            .await
        {
            return Ok(live);
        }

        if !snap.drawings.is_empty() || !snap.symbol.is_empty() {
            return Ok(json!({
                "workspaceId": snap.workspace_id,
                "providerId": snap.provider_id,
                "symbol": snap.symbol,
                "timeframe": snap.timeframe,
                "drawings": snap.drawings,
                "stale": ctx.app_handle.is_some()
            }));
        }
    }

    if sym.is_empty() || tf.is_empty() {
        return Err("Parameter symbol dan timeframe diperlukan ketika tidak ada chart aktif.".to_string());
    }

    let mut fallback = read_drawings_from_sqlite(ctx, &ws, &prov, &sym, &tf)?;
    if let Some(obj) = fallback.as_object_mut() {
        obj.insert("stale".to_string(), Value::Bool(true));
    }
    Ok(fallback)
}

/// Mengambil Active Trading Plans dari live frontend, snapshot mirror, atau `_trawangan_meta` SQLite.
pub async fn get_active_trading_plans_data(
    ctx: &McpContext,
    cell_index: Option<usize>,
) -> Result<Value, String> {
    if let Ok(live) = ctx
        .request_frontend("get_active_trading_plans", json!({ "cellIndex": cell_index }))
        .await
    {
        return Ok(live);
    }

    let snap = ctx.snapshot.read().await.clone();
    if !snap.active_plans.is_empty() {
        return Ok(json!({
            "symbol": snap.symbol,
            "providerId": snap.provider_id,
            "timeframe": snap.timeframe,
            "activePlans": snap.active_plans,
            "stale": ctx.app_handle.is_some()
        }));
    }

    if !snap.symbol.is_empty() && !snap.timeframe.is_empty() {
        let mut from_db = read_drawings_from_sqlite(
            ctx,
            &snap.workspace_id,
            &snap.provider_id,
            &snap.symbol,
            &snap.timeframe,
        )?;
        let plans = from_db
            .as_object_mut()
            .and_then(|m| m.remove("activePlans"))
            .unwrap_or_else(|| Value::Array(Vec::new()));
        return Ok(json!({
            "symbol": snap.symbol,
            "providerId": snap.provider_id,
            "timeframe": snap.timeframe,
            "activePlans": plans,
            "stale": true
        }));
    }

    Ok(json!({
        "activePlans": [],
        "stale": false
    }))
}

/// Mengambil daftar indikator aktif (live IPC -> snapshot mirror fallback).
pub async fn get_active_indicators_data(
    ctx: &McpContext,
    cell_index: Option<usize>,
) -> Result<Value, String> {
    if let Ok(live) = ctx
        .request_frontend("list_active_indicators", json!({ "cellIndex": cell_index }))
        .await
    {
        return Ok(live);
    }

    let snap = ctx.snapshot.read().await.clone();
    if !snap.symbol.is_empty() || !snap.indicators.is_empty() {
        return Ok(json!({
            "cellIndex": cell_index.unwrap_or(snap.active_cell_index),
            "symbol": snap.symbol,
            "providerId": snap.provider_id,
            "timeframe": snap.timeframe,
            "indicators": snap.indicators,
            "stale": ctx.app_handle.is_some()
        }));
    }

    Err("Daftar indikator aktif belum tersedia; buka chart di trawangan terlebih dahulu.".to_string())
}

/// Mengambil laporan backtest strategi Pine Worker (live IPC -> snapshot mirror fallback).
pub async fn get_pine_strategy_report_data(
    ctx: &McpContext,
    cell_index: Option<usize>,
    include_trades: bool,
) -> Result<Value, String> {
    if let Ok(mut live) = ctx
        .request_frontend(
            "get_pine_strategy_report",
            json!({
                "cellIndex": cell_index,
                "includeTrades": include_trades
            }),
        )
        .await
    {
        cap_strategy_trades(&mut live, include_trades);
        return Ok(live);
    }

    let snap = ctx.snapshot.read().await.clone();
    if let Some(mut report) = snap.strategy_report {
        cap_strategy_trades(&mut report, include_trades);
        if let Some(obj) = report.as_object_mut() {
            obj.insert("stale".to_string(), Value::Bool(ctx.app_handle.is_some()));
        }
        return Ok(report);
    }

    Ok(json!({
        "available": false,
        "message": "Tidak ada strategi Pine dengan laporan backtest aktif pada sel yang dipilih."
    }))
}

fn cap_strategy_trades(report: &mut Value, include_trades: bool) {
    if let Some(obj) = report.as_object_mut() {
        if !include_trades {
            obj.remove("trades");
        } else if let Some(Value::Array(trades)) = obj.get_mut("trades") {
            if trades.len() > 100 {
                let start = trades.len() - 100;
                *trades = trades.split_off(start);
            }
        }
    }
}

/// Mengambil telemetri derivatif (OI, Funding Rate, 24H Volume).
pub async fn get_derivatives_telemetry_data(
    ctx: &McpContext,
    symbol: Option<&str>,
    provider_id: Option<&str>,
) -> Result<Value, String> {
    if let Ok(live) = ctx
        .request_frontend(
            "get_derivatives_telemetry",
            json!({
                "symbol": symbol,
                "providerId": provider_id
            }),
        )
        .await
    {
        return Ok(live);
    }

    let snap = ctx.snapshot.read().await.clone();
    if let Some(mut deriv) = snap.derivatives {
        if let Some(obj) = deriv.as_object_mut() {
            obj.insert("stale".to_string(), Value::Bool(ctx.app_handle.is_some()));
        }
        return Ok(deriv);
    }

    Err("Telemetri derivatif belum tersedia untuk instrumen ini.".to_string())
}

/// Mengambil kalender makro ekonomi terfilter.
pub async fn get_macro_events_data(
    ctx: &McpContext,
    scope: Option<&str>,
    category: Option<&str>,
    impact: Option<&str>,
) -> Result<Value, String> {
    if let Ok(live) = ctx
        .request_frontend(
            "list_macro_events",
            json!({
                "scope": scope,
                "category": category,
                "impact": impact
            }),
        )
        .await
    {
        return Ok(live);
    }

    let snap = ctx.snapshot.read().await.clone();
    let impact_filter = impact.map(|s| s.trim().to_lowercase()).filter(|s| !s.is_empty());
    let events = snap
        .macro_events
        .into_iter()
        .filter(|ev| {
            if let Some(imp) = &impact_filter {
                let ev_imp = ev
                    .get("impact")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_lowercase();
                if ev_imp != *imp {
                    return false;
                }
            }
            true
        })
        .collect::<Vec<_>>();

    Ok(json!({
        "events": events,
        "stale": ctx.app_handle.is_some()
    }))
}

/// Mencari simbol dan alias lintas bursa melalui `symbolSearchService` frontend.
pub async fn search_symbols_data(
    ctx: &McpContext,
    query: &str,
    provider_id: Option<&str>,
    limit: u32,
) -> Result<Value, String> {
    let clean_query = query.trim();
    if clean_query.is_empty() {
        return Err("Parameter 'query' tidak boleh kosong.".to_string());
    }
    let capped = limit.clamp(1, 50);

    if let Ok(live) = ctx
        .request_frontend(
            "search_symbols",
            json!({
                "query": clean_query,
                "providerId": provider_id,
                "limit": capped
            }),
        )
        .await
    {
        return Ok(live);
    }

    // Fallback ringan: cari kecocokan di daftar watchlist lokal jika frontend tidak merespons
    let wl_data = read_watchlists(ctx, None)?;
    let q_upper = clean_query.to_uppercase();
    let mut matches = Vec::new();
    if let Some(lists) = wl_data.get("watchlists").and_then(|v| v.as_array()) {
        for wl in lists {
            if let Some(items) = wl.get("items").and_then(|v| v.as_array()) {
                for item in items {
                    if item.get("kind").and_then(|v| v.as_str()) != Some("instrument") {
                        continue;
                    }
                    let sym = item.get("symbol").and_then(|v| v.as_str()).unwrap_or("");
                    let prov = item.get("providerId").and_then(|v| v.as_str()).unwrap_or("");
                    if let Some(p_filter) = provider_id.filter(|s| !s.trim().is_empty()) {
                        if !prov.eq_ignore_ascii_case(p_filter.trim()) {
                            continue;
                        }
                    }
                    if sym.to_uppercase().contains(&q_upper) {
                        matches.push(item.clone());
                    }
                    if matches.len() >= capped as usize {
                        break;
                    }
                }
            }
        }
    }

    Ok(json!({
        "query": clean_query,
        "results": matches,
        "stale": true
    }))
}

/// Membaca seri OHLCV dari cache SQLite lokal (mencoba key komposit `provider:symbol` lalu raw `symbol`).
pub fn read_cached_candles_for_mcp(
    ctx: &McpContext,
    provider_id: Option<&str>,
    symbol: &str,
    timeframe: &str,
    limit: u32,
) -> Result<Vec<Candle>, String> {
    let capped = limit.clamp(1, MAX_OHLCV_LIMIT);
    with_readonly_db(ctx, |conn| {
        if let Some(prov) = provider_id.map(str::trim).filter(|s| !s.is_empty()) {
            let scoped = format!("{prov}:{symbol}");
            let cached = get_cached_candles(conn, &scoped, timeframe, capped)
                .map_err(|e| e.to_string())?;
            if !cached.is_empty() {
                return Ok(cached);
            }
        }
        get_cached_candles(conn, symbol, timeframe, capped).map_err(|e| e.to_string())
    })
}

/// Memformat seri candle ke format standar objek atau tuple `compact` `[time, open, high, low, close, volume]`.
pub fn format_candles_payload(
    candles: &[Candle],
    symbol: &str,
    provider_id: &str,
    timeframe: &str,
    source_label: &str,
    stale: bool,
    compact: bool,
) -> Value {
    let formatted_candles = if compact {
        Value::Array(
            candles
                .iter()
                .map(|c| json!([c.time, c.open, c.high, c.low, c.close, c.volume]))
                .collect(),
        )
    } else {
        serde_json::to_value(candles).unwrap_or_else(|_| Value::Array(Vec::new()))
    };

    let mut obj = Map::new();
    obj.insert("symbol".to_string(), Value::String(symbol.to_string()));
    obj.insert("providerId".to_string(), Value::String(provider_id.to_string()));
    obj.insert("timeframe".to_string(), Value::String(timeframe.to_string()));
    obj.insert("count".to_string(), json!(candles.len()));
    obj.insert("compact".to_string(), Value::Bool(compact));
    obj.insert("source".to_string(), Value::String(source_label.to_string()));
    obj.insert("stale".to_string(), Value::Bool(stale));
    obj.insert("candles".to_string(), formatted_candles);
    Value::Object(obj)
}

/// Mengambil seri OHLCV dengan guardrail limit, rate limiter 30 req/menit/provider, dan fallback cache.
pub async fn get_ohlcv_candles_data(
    ctx: &McpContext,
    symbol: &str,
    provider_id: Option<&str>,
    timeframe: &str,
    limit: Option<u32>,
    source: Option<&str>,
    compact: bool,
) -> Result<Value, String> {
    let clean_symbol = symbol.trim();
    let clean_tf = timeframe.trim();
    if clean_symbol.is_empty() || clean_tf.is_empty() {
        return Err("Parameter 'symbol' dan 'timeframe' wajib diisi.".to_string());
    }

    let requested_limit = limit.unwrap_or(DEFAULT_OHLCV_LIMIT);
    if requested_limit == 0 || requested_limit > MAX_OHLCV_LIMIT {
        return Err(format!(
            "Parameter 'limit' harus berada di antara 1 dan {MAX_OHLCV_LIMIT} (diterima: {requested_limit})."
        ));
    }

    let snap = ctx.snapshot.read().await.clone();
    let resolved_provider = provider_id
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_lowercase())
        .unwrap_or_else(|| {
            if !snap.provider_id.is_empty() {
                snap.provider_id.clone()
            } else {
                "binance".to_string()
            }
        });

    let mode = source.map(str::trim).unwrap_or("live");
    if mode == "cache_only" {
        let cached = read_cached_candles_for_mcp(
            ctx,
            Some(&resolved_provider),
            clean_symbol,
            clean_tf,
            requested_limit,
        )?;
        if cached.is_empty() {
            return Err(format!(
                "Cache SQLite kosong untuk {resolved_provider}:{clean_symbol} ({clean_tf})."
            ));
        }
        return Ok(format_candles_payload(
            &cached,
            clean_symbol,
            &resolved_provider,
            clean_tf,
            "sqlite_cache",
            false,
            compact,
        ));
    }

    if mode != "live" {
        return Err(format!(
            "Nilai 'source' tidak valid: '{mode}'. Gunakan 'live' atau 'cache_only'."
        ));
    }

    // Terapkan token-bucket rate limiter 30 req/menit per provider untuk jalur live
    if let Err(retry_ms) = ctx.rate_limiter.try_acquire(&resolved_provider) {
        return Err(format!(
            "Batas laju (30 req/menit) untuk provider '{resolved_provider}' tercapai. Coba lagi dalam {retry_ms} ms atau gunakan source='cache_only'."
        ));
    }

    // Jalur live #1: Frontend MarketFeedService (mendukung semua bursa TypeScript + Binance/Dukascopy)
    if let Ok(live_val) = ctx
        .request_frontend(
            "fetch_ohlcv",
            json!({
                "symbol": clean_symbol,
                "providerId": resolved_provider,
                "timeframe": clean_tf,
                "limit": requested_limit
            }),
        )
        .await
    {
        if let Some(arr) = live_val.get("candles").and_then(|v| v.as_array()) {
            let parsed: Vec<Candle> = arr
                .iter()
                .filter_map(|item| serde_json::from_value::<Candle>(item.clone()).ok())
                .collect();
            if !parsed.is_empty() {
                let start = parsed.len().saturating_sub(requested_limit as usize);
                return Ok(format_candles_payload(
                    &parsed[start..],
                    clean_symbol,
                    &resolved_provider,
                    clean_tf,
                    "live_frontend",
                    false,
                    compact,
                ));
            }
        }
    }

    // Jalur live #2: Direct native Binance Spot jika provider binance dan frontend tidak merespons
    if resolved_provider.starts_with("binance") {
        let market = crate::market::MarketService::new();
        if let Ok(candles) = market
            .fetch_binance_klines(clean_symbol, clean_tf, requested_limit)
            .await
        {
            if !candles.is_empty() {
                return Ok(format_candles_payload(
                    &candles,
                    clean_symbol,
                    &resolved_provider,
                    clean_tf,
                    "live_rust_binance",
                    false,
                    compact,
                ));
            }
        }
    }

    // Fallback ke cache SQLite dengan tanda stale: true
    if let Ok(cached) = read_cached_candles_for_mcp(
        ctx,
        Some(&resolved_provider),
        clean_symbol,
        clean_tf,
        requested_limit,
    ) {
        if !cached.is_empty() {
            return Ok(format_candles_payload(
                &cached,
                clean_symbol,
                &resolved_provider,
                clean_tf,
                "sqlite_cache_fallback",
                true,
                compact,
            ));
        }
    }

    Err(format!(
        "Gagal mengambil OHLCV live maupun cache lokal untuk {resolved_provider}:{clean_symbol} ({clean_tf})."
    ))
}

/// Batas maksimal timeframe per panggilan `get_multi_timeframe_ohlcv` dan batas total payload PNG 2 MB.
pub const MAX_MTF_TIMEFRAMES: usize = 4;
pub const MAX_SNAPSHOT_BYTES: usize = 2 * 1024 * 1024;
pub const MAX_PINE_VALIDATION_BYTES: usize = 256 * 1024;

/// Mengambil OHLCV hingga 4 timeframe sekaligus dalam satu panggilan (total <= 1000 candle).
pub async fn get_multi_timeframe_ohlcv_data(
    ctx: &McpContext,
    symbol: &str,
    provider_id: Option<&str>,
    timeframes: &[String],
    limit_per_tf: Option<u32>,
    source: Option<&str>,
    compact: bool,
) -> Result<Value, String> {
    let clean_symbol = symbol.trim();
    if clean_symbol.is_empty() {
        return Err("Parameter 'symbol' wajib diisi.".to_string());
    }
    let clean_tfs: Vec<String> = timeframes
        .iter()
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty())
        .collect();
    if clean_tfs.is_empty() || clean_tfs.len() > MAX_MTF_TIMEFRAMES {
        return Err(format!(
            "Parameter 'timeframes' wajib berisi 1 hingga {MAX_MTF_TIMEFRAMES} timeframe."
        ));
    }

    let per_tf = limit_per_tf.unwrap_or_else(|| (MAX_OHLCV_LIMIT / clean_tfs.len() as u32).min(200));
    let total_requested = per_tf as usize * clean_tfs.len();
    if per_tf == 0 || total_requested > MAX_OHLCV_LIMIT as usize {
        return Err(format!(
            "Total candle lintas timeframe ({total_requested}) melebihi batas maksimal {MAX_OHLCV_LIMIT}."
        ));
    }

    let mut series = Vec::with_capacity(clean_tfs.len());
    for tf in &clean_tfs {
        match get_ohlcv_candles_data(
            ctx,
            clean_symbol,
            provider_id,
            tf,
            Some(per_tf),
            source,
            compact,
        )
        .await
        {
            Ok(data) => series.push(data),
            Err(err) => series.push(json!({
                "symbol": clean_symbol,
                "timeframe": tf,
                "error": err
            })),
        }
    }

    Ok(json!({
        "symbol": clean_symbol,
        "providerId": provider_id,
        "limitPerTimeframe": per_tf,
        "compact": compact,
        "series": series
    }))
}

/// Mengambil tangkapan layar PNG kanvas WebGL2 dari frontend (`clean` default, skala 1-2, maks 2 MB).
pub async fn capture_chart_snapshot_data(
    ctx: &McpContext,
    scope: Option<&str>,
    include_thesis: bool,
    branded: bool,
    scale: Option<u8>,
) -> Result<(String, Value), String> {
    use base64::Engine as _;

    let clean_scope = match scope.map(str::trim).unwrap_or("active") {
        "all" => "all",
        "active" => "active",
        other => return Err(format!("Parameter 'scope' tidak valid: '{other}'. Gunakan 'active' atau 'all'.")),
    };
    let clamped_scale = scale.unwrap_or(1).clamp(1, 2);

    let res = ctx
        .request_frontend(
            "capture_chart_snapshot",
            json!({
                "scope": clean_scope,
                "includeThesis": include_thesis,
                "branded": branded,
                "scale": clamped_scale
            }),
        )
        .await?;

    let raw_b64 = res
        .get("imageBase64")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Frontend tidak mengembalikan payload 'imageBase64'.".to_string())?;

    let clean_b64 = raw_b64
        .strip_prefix("data:image/png;base64,")
        .unwrap_or(raw_b64)
        .to_string();

    let decoded = base64::engine::general_purpose::STANDARD
        .decode(&clean_b64)
        .map_err(|e| format!("Payload PNG snapshot bukan base64 valid: {e}"))?;

    if decoded.len() > MAX_SNAPSHOT_BYTES {
        return Err(format!(
            "Ukuran gambar PNG ({} byte) melebihi batas maksimal 2 MB ({MAX_SNAPSHOT_BYTES} byte).",
            decoded.len()
        ));
    }

    let meta = json!({
        "mimeType": "image/png",
        "scope": clean_scope,
        "branded": branded,
        "includeThesis": include_thesis,
        "scale": res.get("scale").and_then(|v| v.as_u64()).unwrap_or(clamped_scale as u64),
        "width": res.get("width"),
        "height": res.get("height"),
        "bytes": decoded.len(),
        "symbol": res.get("symbol"),
        "timeframe": res.get("timeframe"),
        "providerId": res.get("providerId")
    });

    Ok((clean_b64, meta))
}

/// Menjalankan validasi dry-run Pine Script v6 via `pineValidationService` frontend tanpa menyimpan ke DB.
pub async fn validate_pine_script_data(
    ctx: &McpContext,
    code: &str,
    symbol: Option<&str>,
    timeframe: Option<&str>,
) -> Result<Value, String> {
    if code.trim().is_empty() {
        return Err("Parameter 'code' tidak boleh kosong.".to_string());
    }
    if code.len() > MAX_PINE_VALIDATION_BYTES {
        return Err(format!(
            "Ukuran skrip melebihi batas maksimal {} KB.",
            MAX_PINE_VALIDATION_BYTES / 1024
        ));
    }

    ctx.request_frontend(
        "validate_pine_script",
        json!({
            "code": code,
            "symbol": symbol,
            "timeframe": timeframe
        }),
    )
    .await
}

// ============================================================================
// Fase 3: Opt-In Autonomous Workspace Mutations (Strict ADR-0031 Isolation)
// ============================================================================

/// Sumber pemanggil tool untuk memisahkan kebijakan izin & penanda kepemilikan anotasi.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ToolSource {
    Mcp,
    Chat,
}

/// Kebijakan akses pemanggilan tool (memisahkan `MCP Mutation Gate` dari `Rembug Mutation Policy`).
#[derive(Debug, Clone, Copy)]
pub struct ToolCallerPolicy {
    pub allow_mutations: bool,
    pub source_tag: ToolSource,
}

impl ToolCallerPolicy {
    /// Kebijakan bawaan untuk `Local MCP Bridge` eksternal (membaca `ctx.is_mutations_allowed()`).
    pub fn mcp(ctx: &McpContext) -> Self {
        Self {
            allow_mutations: ctx.is_mutations_allowed(),
            source_tag: ToolSource::Mcp,
        }
    }

    /// Kebijakan baca-saja mutlak untuk `Rembug` V1 (independen penuh dari `Local MCP Bridge`).
    pub fn rembug_read_only() -> Self {
        Self {
            allow_mutations: false,
            source_tag: ToolSource::Chat,
        }
    }
}

/// Memastikan kebijakan mutasi pemanggil aktif dan kuota rate limiter mutasi mencukupi.
pub fn ensure_mutation_allowed_with_policy(
    ctx: &McpContext,
    policy: ToolCallerPolicy,
) -> Result<(), String> {
    if !policy.allow_mutations {
        let msg = match policy.source_tag {
            ToolSource::Mcp => {
                "MCP Mutation Gate nonaktif (allowMutations = false). Aktifkan izin mutasi di Settings -> MCP terlebih dahulu."
            }
            ToolSource::Chat => {
                "Rembug beroperasi dalam mode Read-Only pada V1. Mutasi ruang kerja belum diizinkan."
            }
        };
        return Err(msg.to_string());
    }
    let limiter_key = match policy.source_tag {
        ToolSource::Mcp => "mcp_mutations",
        ToolSource::Chat => "rembug_mutations",
    };
    if let Err(retry_ms) = ctx.mutation_rate_limiter.try_acquire(limiter_key) {
        return Err(format!(
            "Rate limit mutasi tercapai (maks. 30 aksi/menit). Coba lagi dalam {retry_ms} ms."
        ));
    }
    Ok(())
}

/// Memastikan sakelar opt-in `allowMutations` aktif dan kuota rate limiter mutasi mencukupi.
pub fn ensure_mutation_allowed(ctx: &McpContext) -> Result<(), String> {
    // Konteks terskop `Rembug` membawa kebijakan sendiri; default tetap `Local MCP Bridge`.
    let policy = ctx.caller_policy.unwrap_or_else(|| ToolCallerPolicy::mcp(ctx));
    ensure_mutation_allowed_with_policy(ctx, policy)
}

/// Memvalidasi konsistensi arah harga Trading Plan (`LONG`: SL < Entry < TP, `SHORT`: SL > Entry > TP).
pub fn validate_plan_price_consistency(
    direction: &str,
    entries: &[f64],
    stop_loss: Option<f64>,
    targets: &[f64],
) -> Result<(), String> {
    let dir = direction.trim().to_uppercase();
    if dir != "LONG" && dir != "SHORT" {
        return Err(format!(
            "Arah plan '{direction}' tidak valid. Gunakan 'LONG' atau 'SHORT'."
        ));
    }

    if entries.is_empty() {
        return Err("Minimal satu harga entry yang valid wajib diisi.".to_string());
    }
    for &p in entries {
        if !p.is_finite() || p <= 0.0 {
            return Err("Seluruh harga entry harus bernilai positif dan terhingga.".to_string());
        }
    }

    let min_entry = entries.iter().copied().fold(f64::INFINITY, f64::min);
    let max_entry = entries.iter().copied().fold(f64::NEG_INFINITY, f64::max);

    if let Some(sl) = stop_loss {
        if !sl.is_finite() || sl <= 0.0 {
            return Err("Harga Stop Loss harus bernilai positif dan terhingga.".to_string());
        }
        if dir == "LONG" && sl >= min_entry {
            return Err(format!(
                "Plan LONG tidak valid: Stop Loss ({sl}) harus lebih rendah dari Entry ({min_entry})."
            ));
        }
        if dir == "SHORT" && sl <= max_entry {
            return Err(format!(
                "Plan SHORT tidak valid: Stop Loss ({sl}) harus lebih tinggi dari Entry ({max_entry})."
            ));
        }
    }

    for (idx, &tp) in targets.iter().enumerate() {
        if !tp.is_finite() || tp <= 0.0 {
            return Err(format!("Target TP{} harus bernilai positif dan terhingga.", idx + 1));
        }
        if dir == "LONG" && tp <= max_entry {
            return Err(format!(
                "Plan LONG tidak valid: TP{} ({tp}) harus lebih tinggi dari Entry ({max_entry}).",
                idx + 1
            ));
        }
        if dir == "SHORT" && tp >= min_entry {
            return Err(format!(
                "Plan SHORT tidak valid: TP{} ({tp}) harus lebih rendah dari Entry ({min_entry}).",
                idx + 1
            ));
        }
    }

    Ok(())
}

/// Memfokuskan terminal chart ke simbol, timeframe, provider, dan sel multi-chart tertentu.
pub async fn focus_chart_symbol_data(
    ctx: &McpContext,
    symbol: &str,
    timeframe: Option<&str>,
    provider_id: Option<&str>,
    cell_index: Option<usize>,
) -> Result<Value, String> {
    ensure_mutation_allowed(ctx)?;
    let clean_symbol = symbol.trim();
    if clean_symbol.is_empty() {
        return Err("Parameter 'symbol' wajib diisi.".to_string());
    }

    ctx.request_frontend_with_timeout(
        "focus_chart_symbol",
        json!({
            "symbol": clean_symbol,
            "timeframe": timeframe.map(str::trim).filter(|s| !s.is_empty()),
            "providerId": provider_id.map(str::trim).filter(|s| !s.is_empty()),
            "cellIndex": cell_index
        }),
        FRONTEND_MUTATION_IPC_TIMEOUT,
    )
    .await
}

/// Mengatur rentang waktu terlihat, preset horizon, zoom (`barSpacing`), atau navigasi real-time chart.
pub async fn set_chart_viewport_data(
    ctx: &McpContext,
    action: &str,
    from: Option<f64>,
    to: Option<f64>,
    preset: Option<&str>,
    bar_spacing: Option<f64>,
    cell_index: Option<usize>,
) -> Result<Value, String> {
    ensure_mutation_allowed(ctx)?;
    let clean_action = action.trim().to_lowercase();
    match clean_action.as_str() {
        "range" => {
            let (Some(f), Some(t)) = (from, to) else {
                return Err("Aksi 'range' membutuhkan parameter 'from' dan 'to' (epoch ms/detik).".to_string());
            };
            if !f.is_finite() || !t.is_finite() || f >= t {
                return Err("Parameter 'from' harus lebih kecil dari 'to'.".to_string());
            }
        }
        "preset" => {
            if preset.map(str::trim).filter(|s| !s.is_empty()).is_none() {
                return Err("Aksi 'preset' membutuhkan parameter 'preset' (mis. '1D', '1W', '1M').".to_string());
            }
        }
        "zoom" => {
            let Some(spacing) = bar_spacing else {
                return Err("Aksi 'zoom' membutuhkan parameter 'barSpacing' (2.0..80.0).".to_string());
            };
            if !spacing.is_finite() || !(1.0..=120.0).contains(&spacing) {
                return Err("Parameter 'barSpacing' harus berada di antara 1.0 dan 120.0.".to_string());
            }
        }
        "fit_content" | "scroll_to_realtime" => {}
        other => {
            return Err(format!(
                "Aksi viewport '{other}' tidak dikenal. Gunakan 'range', 'preset', 'fit_content', 'scroll_to_realtime', atau 'zoom'."
            ));
        }
    }

    ctx.request_frontend_with_timeout(
        "set_chart_viewport",
        json!({
            "action": clean_action,
            "from": from,
            "to": to,
            "preset": preset.map(str::trim).filter(|s| !s.is_empty()),
            "barSpacing": bar_spacing,
            "cellIndex": cell_index
        }),
        FRONTEND_MUTATION_IPC_TIMEOUT,
    )
    .await
}

/// Mengelola indikator pada chart aktif (`add`, `remove`, `toggle`, `update_inputs`).
pub async fn manage_chart_indicators_data(
    ctx: &McpContext,
    action: &str,
    indicator_type: Option<&str>,
    indicator_id: Option<&str>,
    inputs: Option<Value>,
    visible: Option<bool>,
    cell_index: Option<usize>,
) -> Result<Value, String> {
    ensure_mutation_allowed(ctx)?;
    let clean_action = action.trim().to_lowercase();
    match clean_action.as_str() {
        "add" => {
            if indicator_type.map(str::trim).filter(|s| !s.is_empty()).is_none() {
                return Err("Aksi 'add' membutuhkan parameter 'indicatorType' (mis. 'EMA', 'RSI', 'MACD', 'BB').".to_string());
            }
        }
        "remove" | "toggle" | "update_inputs" => {
            if indicator_id.map(str::trim).filter(|s| !s.is_empty()).is_none() {
                return Err(format!("Aksi '{clean_action}' membutuhkan parameter 'indicatorId'."));
            }
        }
        other => {
            return Err(format!(
                "Aksi indikator '{other}' tidak dikenal. Gunakan 'add', 'remove', 'toggle', atau 'update_inputs'."
            ));
        }
    }

    ctx.request_frontend_with_timeout(
        "manage_chart_indicators",
        json!({
            "action": clean_action,
            "indicatorType": indicator_type.map(str::trim).filter(|s| !s.is_empty()),
            "indicatorId": indicator_id.map(str::trim).filter(|s| !s.is_empty()),
            "inputs": inputs,
            "visible": visible,
            "cellIndex": cell_index
        }),
        FRONTEND_MUTATION_IPC_TIMEOUT,
    )
    .await
}

/// Menambahkan 1..=20 coretan teknikal `source: 'mcp'` ke kanvas dalam 1 transaksi Undo.
pub async fn add_chart_drawings_data(
    ctx: &McpContext,
    drawings: Vec<Value>,
    tag: Option<&str>,
    cell_index: Option<usize>,
) -> Result<Value, String> {
    ensure_mutation_allowed(ctx)?;
    if drawings.is_empty() || drawings.len() > MAX_MCP_DRAWING_BATCH {
        return Err(format!(
            "Parameter 'drawings' harus berisi 1 hingga {MAX_MCP_DRAWING_BATCH} objek per panggilan."
        ));
    }

    for (idx, item) in drawings.iter().enumerate() {
        let dtype = item
            .get("type")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .unwrap_or("");
        if dtype.is_empty() {
            return Err(format!("Item coretan pada indeks {idx} wajib memiliki field 'type'."));
        }
    }

    ctx.request_frontend_with_timeout(
        "add_chart_drawings",
        json!({
            "drawings": drawings,
            "tag": tag.map(str::trim).filter(|s| !s.is_empty()),
            "cellIndex": cell_index
        }),
        FRONTEND_MUTATION_IPC_TIMEOUT,
    )
    .await
}

/// Memperbarui coretan teknikal buatan MCP (`source: 'mcp'`).
pub async fn update_chart_drawing_data(
    ctx: &McpContext,
    id: &str,
    anchors: Option<Value>,
    price: Option<f64>,
    style: Option<Value>,
    text: Option<Value>,
    visible: Option<bool>,
) -> Result<Value, String> {
    ensure_mutation_allowed(ctx)?;
    let clean_id = id.trim();
    if clean_id.is_empty() {
        return Err("Parameter 'id' wajib diisi.".to_string());
    }

    ctx.request_frontend_with_timeout(
        "update_chart_drawing",
        json!({
            "id": clean_id,
            "anchors": anchors,
            "price": price,
            "style": style,
            "text": text,
            "visible": visible
        }),
        FRONTEND_MUTATION_IPC_TIMEOUT,
    )
    .await
}

/// Menghapus coretan buatan MCP (`source: 'mcp'`) via daftar ID atau `clearAiOnly: true`.
pub async fn remove_chart_drawings_data(
    ctx: &McpContext,
    ids: Option<Vec<String>>,
    clear_ai_only: bool,
) -> Result<Value, String> {
    ensure_mutation_allowed(ctx)?;
    let clean_ids: Vec<String> = ids
        .unwrap_or_default()
        .into_iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();

    if !clear_ai_only && clean_ids.is_empty() {
        return Err("Berikan daftar 'ids' yang ingin dihapus atau set 'clearAiOnly: true'.".to_string());
    }

    ctx.request_frontend_with_timeout(
        "remove_chart_drawings",
        json!({
            "ids": clean_ids,
            "clearAiOnly": clear_ai_only
        }),
        FRONTEND_MUTATION_IPC_TIMEOUT,
    )
    .await
}

/// Input terstruktur untuk pembuatan Trading Plan melalui MCP.
#[derive(Debug, Default)]
pub struct CreateTradingPlanInput {
    pub markdown: Option<String>,
    pub symbol: Option<String>,
    pub provider_id: Option<String>,
    pub timeframe: Option<String>,
    pub direction: Option<String>,
    pub entry: Option<f64>,
    pub entry2: Option<f64>,
    pub entry_zone: Option<Vec<f64>>,
    pub stop_loss: Option<f64>,
    pub targets: Option<Vec<f64>>,
    pub context_zones: Option<Vec<Value>>,
    pub thesis: Option<String>,
    pub confluences: Option<Vec<String>>,
    pub risk_percent: Option<f64>,
    pub preview_only: bool,
    pub save_to_vault: bool,
}

/// Input terstruktur untuk revisi Trading Plan aktif melalui MCP.
#[derive(Debug, Default)]
pub struct UpdateTradingPlanInput {
    pub plan_id: Option<String>,
    pub direction: Option<String>,
    pub entry: Option<f64>,
    pub entry2: Option<f64>,
    pub stop_loss: Option<f64>,
    pub targets: Option<Vec<f64>>,
    pub thesis: Option<String>,
    pub confluences: Option<Vec<String>>,
    pub risk_percent: Option<f64>,
    pub save_to_vault: bool,
}

/// Menyusun & memproyeksikan Trading Plan ke kanvas dan Tab `Plan` (mendukung JSON atau Markdown).
pub async fn create_trading_plan_data(
    ctx: &McpContext,
    input: CreateTradingPlanInput,
) -> Result<Value, String> {
    ensure_mutation_allowed(ctx)?;

    let has_md = input.markdown.as_deref().map(str::trim).is_some_and(|s| !s.is_empty());
    if !has_md {
        let dir = input
            .direction
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| "Parameter 'direction' ('LONG'/'SHORT') wajib diisi jika tidak memakai 'markdown'.".to_string())?;
        let mut entries = Vec::new();
        if let Some(e1) = input.entry {
            entries.push(e1);
        }
        if let Some(e2) = input.entry2 {
            entries.push(e2);
        }
        if let Some(zone) = &input.entry_zone {
            for &z in zone {
                entries.push(z);
            }
        }
        let sl = input.stop_loss.ok_or_else(|| {
            "Parameter 'stopLoss' wajib diisi jika tidak memakai 'markdown'.".to_string()
        })?;
        let tps = input.targets.as_deref().unwrap_or(&[]);
        validate_plan_price_consistency(dir, &entries, Some(sl), tps)?;
    }

    ctx.request_frontend_with_timeout(
        "create_trading_plan",
        json!({
            "markdown": input.markdown.as_deref().map(str::trim).filter(|s| !s.is_empty()),
            "symbol": input.symbol.as_deref().map(str::trim).filter(|s| !s.is_empty()),
            "providerId": input.provider_id.as_deref().map(str::trim).filter(|s| !s.is_empty()),
            "timeframe": input.timeframe.as_deref().map(str::trim).filter(|s| !s.is_empty()),
            "direction": input.direction.as_deref().map(|d| d.trim().to_uppercase()),
            "entry": input.entry,
            "entry2": input.entry2,
            "entryZone": input.entry_zone,
            "stopLoss": input.stop_loss,
            "targets": input.targets,
            "contextZones": input.context_zones,
            "thesis": input.thesis,
            "confluences": input.confluences,
            "riskPercent": input.risk_percent,
            "previewOnly": input.preview_only,
            "saveToVault": input.save_to_vault
        }),
        FRONTEND_MUTATION_IPC_TIMEOUT,
    )
    .await
}

/// Merevisi Active Trading Plan pada kanvas dan Tab `Plan`.
pub async fn update_trading_plan_data(
    ctx: &McpContext,
    input: UpdateTradingPlanInput,
) -> Result<Value, String> {
    ensure_mutation_allowed(ctx)?;

    if input.direction.is_none()
        && input.entry.is_none()
        && input.entry2.is_none()
        && input.stop_loss.is_none()
        && input.targets.is_none()
        && input.thesis.is_none()
        && input.confluences.is_none()
        && input.risk_percent.is_none()
    {
        return Err("Minimal satu field revisi Trade Plan wajib diberikan.".to_string());
    }

    if let (Some(dir), Some(e1)) = (input.direction.as_deref(), input.entry) {
        let mut entries = vec![e1];
        if let Some(e2) = input.entry2 {
            entries.push(e2);
        }
        validate_plan_price_consistency(
            dir,
            &entries,
            input.stop_loss,
            input.targets.as_deref().unwrap_or(&[]),
        )?;
    }

    ctx.request_frontend_with_timeout(
        "update_trading_plan",
        json!({
            "planId": input.plan_id.as_deref().map(str::trim).filter(|s| !s.is_empty()),
            "direction": input.direction.as_deref().map(|d| d.trim().to_uppercase()),
            "entry": input.entry,
            "entry2": input.entry2,
            "stopLoss": input.stop_loss,
            "targets": input.targets,
            "thesis": input.thesis,
            "confluences": input.confluences,
            "riskPercent": input.risk_percent,
            "saveToVault": input.save_to_vault
        }),
        FRONTEND_MUTATION_IPC_TIMEOUT,
    )
    .await
}

/// Menghapus Active Trading Plan dari kanvas chart aktif.
pub async fn remove_trading_plan_data(
    ctx: &McpContext,
    plan_id: Option<&str>,
    ai_only: bool,
) -> Result<Value, String> {
    ensure_mutation_allowed(ctx)?;
    ctx.request_frontend_with_timeout(
        "remove_trading_plan",
        json!({
            "planId": plan_id.map(str::trim).filter(|s| !s.is_empty()),
            "aiOnly": ai_only
        }),
        FRONTEND_MUTATION_IPC_TIMEOUT,
    )
    .await
}

/// Membuat Price Alert baru bertanda `[MCP]` (maksimal 10 alert aktif MCP secara bersamaan).
pub async fn create_price_alert_data(
    ctx: &McpContext,
    symbol: &str,
    target_price: f64,
    condition: Option<&str>,
    frequency: Option<&str>,
    label: Option<&str>,
    plan_id: Option<&str>,
    plan_role: Option<&str>,
) -> Result<Value, String> {
    ensure_mutation_allowed(ctx)?;
    let clean_symbol = symbol.trim();
    if clean_symbol.is_empty() {
        return Err("Parameter 'symbol' wajib diisi.".to_string());
    }
    if !target_price.is_finite() || target_price <= 0.0 {
        return Err("Parameter 'targetPrice' harus berupa angka positif yang terhingga.".to_string());
    }

    let clean_condition = condition.map(str::trim).unwrap_or("crossing").to_lowercase();
    let valid_conditions = [
        "crossing",
        "crossing_up",
        "crossing_down",
        "greater_than",
        "less_than",
        "above",
        "below",
    ];
    if !valid_conditions.contains(&clean_condition.as_str()) {
        return Err(format!(
            "Kondisi alert '{clean_condition}' tidak valid. Gunakan salah satu: {}.",
            valid_conditions.join(", ")
        ));
    }

    let clean_freq = frequency.map(str::trim).unwrap_or("once").to_lowercase();
    if clean_freq != "once" && clean_freq != "every_time" {
        return Err("Parameter 'frequency' hanya mendukung 'once' atau 'every_time'.".to_string());
    }

    ctx.request_frontend_with_timeout(
        "create_price_alert",
        json!({
            "symbol": clean_symbol,
            "targetPrice": target_price,
            "condition": clean_condition,
            "frequency": clean_freq,
            "label": label.map(str::trim).filter(|s| !s.is_empty()),
            "planId": plan_id.map(str::trim).filter(|s| !s.is_empty()),
            "planRole": plan_role.map(str::trim).filter(|s| !s.is_empty())
        }),
        FRONTEND_MUTATION_IPC_TIMEOUT,
    )
    .await
}

/// Menghapus Price Alert buatan MCP (wajib bertanda `[MCP]`, alert manual tetap terlindungi).
pub async fn delete_price_alert_data(ctx: &McpContext, id: &str) -> Result<Value, String> {
    ensure_mutation_allowed(ctx)?;
    let clean_id = id.trim();
    if clean_id.is_empty() {
        return Err("Parameter 'id' wajib diisi.".to_string());
    }

    ctx.request_frontend_with_timeout(
        "delete_price_alert",
        json!({ "id": clean_id }),
        FRONTEND_MUTATION_IPC_TIMEOUT,
    )
    .await
}
