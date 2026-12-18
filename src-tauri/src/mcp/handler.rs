//! Implementasi `rmcp::ServerHandler` untuk Local MCP Bridge (`trawangan`).
//! Menyediakan 13 Resource (12 statis + 1 template RFC 6570), 27 Tool (16 *read-only* + 11 *opt-in mutations*),
//! 8 Prompt terstruktur, serta dukungan push subscription (`2026-07-28` & `2025-11-25`).

use crate::mcp::data::{
    add_chart_drawings_data, capture_chart_snapshot_data, create_price_alert_data,
    create_trading_plan_data, delete_price_alert_data, focus_chart_symbol_data,
    get_active_chart_state_data, get_active_indicators_data, get_active_trading_plans_data,
    get_chart_drawings_data, get_derivatives_telemetry_data, get_macro_events_data,
    get_multi_timeframe_ohlcv_data, get_ohlcv_candles_data, get_pine_strategy_report_data,
    get_terminal_context_data, manage_chart_indicators_data, read_pine_scripts, read_price_alerts,
    read_providers_list, read_trading_plan_vault, read_watchlists, read_workspaces_list,
    remove_chart_drawings_data, remove_trading_plan_data, search_symbols_data,
    set_chart_viewport_data, update_chart_drawing_data, update_trading_plan_data,
    validate_pine_script_data, CreateTradingPlanInput, UpdateTradingPlanInput,
};
use crate::mcp::state::{McpContext, McpDomainEvent, SubscriberGuard, MAX_MCP_SUBSCRIBERS};
use rmcp::{
    ErrorData as McpError, RoleServer, ServerHandler,
    model::{
        CallToolRequestParams, CallToolResponse, CallToolResult, ContentBlock,
        GetPromptRequestParams, GetPromptResponse, GetPromptResult, Implementation, JsonObject,
        ListPromptsResult, ListResourceTemplatesResult, ListResourcesResult, ListToolsResult,
        PaginatedRequestParams, Prompt, PromptArgument, PromptMessage, ProtocolVersion,
        ReadResourceRequestParams, ReadResourceResponse, ReadResourceResult, Resource,
        ResourceContents, ResourceTemplate, ResourceUpdatedNotification,
        ResourceUpdatedNotificationParam, Role, ServerCapabilities, ServerConfig,
        ServerNotification, SubscribeRequestParams, SubscriptionFilter, Tool, ToolAnnotations,
        UnsubscribeRequestParams,
    },
    service::{RequestContext, SubscriptionContext, SubscriptionSendError},
};
use schemars::JsonSchema;
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    borrow::Cow,
    collections::HashSet,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    time::Instant,
};
use tokio::sync::broadcast::error::RecvError;

/// Handler utama MCP `trawangan` Fase 3 (Read-Only Context + Subscriptions + Opt-In Workspace Mutations).
#[derive(Clone)]
pub struct TrawanganMcpHandler {
    pub ctx: McpContext,
    tools: Vec<Tool>,
    resources: Vec<Resource>,
    resource_templates: Vec<ResourceTemplate>,
    prompts: Vec<Prompt>,
    legacy_uris: Arc<Mutex<HashSet<String>>>,
    legacy_task_started: Arc<AtomicBool>,
}

#[derive(Debug, Default, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct EmptyArgs {}

#[derive(Debug, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct GetOhlcvArgs {
    /// Simbol instrumen (mis. `BTCUSDT`, `XAUUSD`, `EURUSD`).
    symbol: String,
    /// ID provider bursa opsional (mis. `binance`, `bybit`, `bitunix`, `hyperliquid`, `yahoo`).
    provider_id: Option<String>,
    /// Timeframe lilin (mis. `1m`, `5m`, `15m`, `1h`, `4h`, `1d`).
    timeframe: String,
    /// Jumlah candle (default `200`, maksimal `1000`).
    limit: Option<u32>,
    /// Sumber data: `"live"` (default, dengan fallback cache) atau `"cache_only"`.
    source: Option<String>,
    /// Jika `true`, kembalikan tuple `[time, open, high, low, close, volume]` untuk hemat token.
    #[serde(default)]
    compact: bool,
}

#[derive(Debug, Default, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct CellIndexArgs {
    /// Indeks sel multi-chart (opsional, default ke sel aktif).
    cell_index: Option<usize>,
}

#[derive(Debug, Default, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct StrategyReportArgs {
    /// Indeks sel multi-chart (opsional, default ke sel aktif).
    cell_index: Option<usize>,
    /// Sertakan hingga 100 riwayat transaksi terakhir (`false` secara default).
    #[serde(default)]
    include_trades: bool,
}

#[derive(Debug, Default, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct ListDrawingsArgs {
    workspace_id: Option<String>,
    provider_id: Option<String>,
    symbol: Option<String>,
    timeframe: Option<String>,
}

#[derive(Debug, Default, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct ListAlertsArgs {
    symbol: Option<String>,
    #[serde(default)]
    active_only: bool,
}

#[derive(Debug, Default, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct ListWatchlistsArgs {
    watchlist_id: Option<String>,
}

#[derive(Debug, Default, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct ListPlanVaultArgs {
    symbol: Option<String>,
    /// Maksimal entri yang dikembalikan (1..50, default 20).
    limit: Option<u32>,
}

#[derive(Debug, Default, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct DerivativesArgs {
    symbol: Option<String>,
    provider_id: Option<String>,
}

#[derive(Debug, Default, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct MacroEventsArgs {
    /// Filter cakupan: `"us_crypto"`, `"all"`, atau `"major"`.
    scope: Option<String>,
    /// Filter kategori: `"all"`, `"macro"`, `"central_bank"`, `"inflation"`, `"employment"`.
    category: Option<String>,
    /// Filter dampak: `"high"`, `"medium"`, `"low"`.
    impact: Option<String>,
}

#[derive(Debug, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct SearchSymbolsArgs {
    /// Kata kunci atau alias (mis. `BTC`, `XAUUSD`, `GOLD`, `NASDAQ`).
    query: String,
    provider_id: Option<String>,
    /// Maksimal hasil (1..50, default 20).
    limit: Option<u32>,
}

#[derive(Debug, Default, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct GetPineScriptArgs {
    /// ID skrip Pine. Kosongkan untuk mendapatkan daftar metadata semua skrip tersimpan.
    id: Option<String>,
}

#[derive(Debug, Default, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct CaptureSnapshotArgs {
    /// Cakupan tangkapan layar: `"active"` (default) atau `"all"` (seluruh grid multi-chart).
    scope: Option<String>,
    /// Sertakan kartu tesis Trade Plan di panel samping snapshot (`false` secara default).
    #[serde(default)]
    include_thesis: bool,
    /// Sertakan frame branding & watermark profil pengguna (`false` secara default demi privasi).
    #[serde(default)]
    branded: bool,
    /// Faktor resolusi gambar: `1` (default) atau `2` (dibatasi maksimal 2 MB).
    scale: Option<u8>,
}

#[derive(Debug, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct GetMultiTimeframeOhlcvArgs {
    /// Simbol instrumen (mis. `BTCUSDT`, `XAUUSD`).
    symbol: String,
    /// ID provider bursa opsional.
    provider_id: Option<String>,
    /// Daftar 1 hingga 4 timeframe untuk analisis top-down (mis. `["1d", "4h", "1h", "15m"]`).
    timeframes: Vec<String>,
    /// Jumlah bar per timeframe (total lintas timeframe <= 1000).
    limit_per_tf: Option<u32>,
    /// Sumber data: `"live"` (default) atau `"cache_only"`.
    source: Option<String>,
    /// Format ringkas `[time, open, high, low, close, volume]` (`true` secara default).
    compact: Option<bool>,
}

#[derive(Debug, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct ValidatePineScriptArgs {
    /// Kode sumber Pine Script v6 yang ingin divalidasi secara dry-run.
    code: String,
    /// Simbol sampel opsional untuk uji runtime.
    symbol: Option<String>,
    /// Timeframe sampel opsional untuk uji runtime.
    timeframe: Option<String>,
}

#[derive(Debug, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct FocusChartSymbolArgs {
    /// Simbol instrumen tujuan (mis. `BTCUSDT`, `XAUUSD`, `BBCA.JK`).
    symbol: String,
    /// Timeframe target opsional (mis. `15m`, `1h`, `4h`, `1D`).
    timeframe: Option<String>,
    /// ID provider bursa opsional (mis. `binance`, `bybit`, `bitunix`, `hyperliquid`, `yahoo`).
    provider_id: Option<String>,
    /// Indeks sel multi-chart opsional yang akan difokuskan terlebih dahulu.
    cell_index: Option<usize>,
}

#[derive(Debug, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct SetChartViewportArgs {
    /// Aksi viewport: `"range"`, `"preset"`, `"fit_content"`, `"scroll_to_realtime"`, atau `"zoom"`.
    action: String,
    /// Batas awal waktu (epoch seconds/ms) untuk aksi `"range"`.
    from: Option<f64>,
    /// Batas akhir waktu (epoch seconds/ms) untuk aksi `"range"`.
    to: Option<f64>,
    /// Preset horizon waktu untuk aksi `"preset"` (mis. `"1D"`, `"5D"`, `"1M"`, `"3M"`, `"1Y"`).
    preset: Option<String>,
    /// Kerapatan zoom horizontal candle untuk aksi `"zoom"` (`1.0`..`120.0`).
    bar_spacing: Option<f64>,
    /// Indeks sel multi-chart opsional (default ke sel aktif).
    cell_index: Option<usize>,
}

#[derive(Debug, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct ManageChartIndicatorsArgs {
    /// Aksi indikator: `"add"`, `"remove"`, `"toggle"`, atau `"update_inputs"`.
    action: String,
    /// Tipe/nama indikator untuk aksi `"add"` (mis. `"EMA"`, `"RSI"`, `"MACD"`, `"BB"`, `"ATR"`, `"VWAP"`).
    indicator_type: Option<String>,
    /// ID indikator aktif target untuk `"remove"`, `"toggle"`, atau `"update_inputs"`.
    indicator_id: Option<String>,
    /// Objek parameter input indikator (mis. `{ "length": 21 }`).
    inputs: Option<Value>,
    /// Status visibilitas eksplisit (`true`/`false`) untuk aksi `"toggle"`.
    visible: Option<bool>,
    /// Indeks sel multi-chart opsional (default ke sel aktif).
    cell_index: Option<usize>,
}

#[derive(Debug, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct DrawingSpecItem {
    /// Tipe gambar Vela/trawangan (mis. `trendline`, `hline`, `vline`, `ray`, `box`, `fibretracement`, `arrow`, `text`, `callout`, `long_position`, `short_position`).
    #[serde(rename = "type")]
    drawing_type: String,
    /// Daftar titik koordinat data `{ "time": <ms|sec>, "price": <number> }`.
    anchors: Option<Vec<Value>>,
    /// Harga tunggal praktis untuk tipe `hline`.
    price: Option<f64>,
    /// Opsi gaya visual (`lineColor`, `lineWidth`, `lineStyle`, `fillColor`, `textColor`).
    style: Option<Value>,
    /// Konten teks atau objek konfigurasi teks anotasi (`content`/`value`, warna, ukuran).
    text: Option<Value>,
    /// ID pane target opsional (default `"price"`).
    pane_id: Option<String>,
    /// Harga entry praktis bila memakai tipe posisi (`long_position` / `short_position`).
    entry: Option<f64>,
    /// Harga Stop Loss praktis bila memakai tipe posisi.
    stop_loss: Option<f64>,
    /// Harga Take Profit praktis bila memakai tipe posisi.
    take_profit: Option<f64>,
    /// Metadata tambahan opsional.
    metadata: Option<Value>,
}

#[derive(Debug, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct AddChartDrawingsArgs {
    /// Daftar 1 hingga 20 objek coretan teknikal yang ditambahkan dalam 1 langkah Undo.
    drawings: Vec<DrawingSpecItem>,
    /// Label kategori anotasi opsional (mis. `"smc"`, `"liquidity"`, `"sr"`).
    tag: Option<String>,
    /// Indeks sel multi-chart opsional.
    cell_index: Option<usize>,
}

#[derive(Debug, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct UpdateChartDrawingArgs {
    /// ID objek coretan buatan MCP (`source: 'mcp'`) yang ingin diperbarui.
    id: String,
    /// Koordinat anchors baru `[{ "time": ..., "price": ... }]`.
    anchors: Option<Value>,
    /// Harga baru untuk horizontal line.
    price: Option<f64>,
    /// Pembaruan style (`lineColor`, `lineWidth`, `lineStyle`, `fillColor`).
    style: Option<Value>,
    /// Pembaruan teks anotasi.
    text: Option<Value>,
    /// Status tampil/sembunyi opsional.
    visible: Option<bool>,
}

#[derive(Debug, Default, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct RemoveChartDrawingsArgs {
    /// Daftar ID coretan buatan MCP (`source: 'mcp'`) yang ingin dihapus.
    ids: Option<Vec<String>>,
    /// Jika `true`, hapus seluruh coretan bertanda `source: 'mcp'` di chart aktif (coretan manual tetap aman).
    #[serde(default)]
    clear_ai_only: bool,
}

#[derive(Debug, Default, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct CreateTradingPlanArgs {
    /// Teks Trade Plan Markdown (opsional, diparsing secara deterministik oleh `PlanParserService`).
    markdown: Option<String>,
    /// Simbol instrumen (default ke chart aktif).
    symbol: Option<String>,
    /// Provider data opsional.
    provider_id: Option<String>,
    /// Timeframe analisis opsional.
    timeframe: Option<String>,
    /// Arah posisi: `"LONG"` atau `"SHORT"`.
    direction: Option<String>,
    /// Harga Entry utama (`E1`).
    entry: Option<f64>,
    /// Harga Entry kedua (`E2`, opsional untuk Dual-Entry).
    entry2: Option<f64>,
    /// Zona entry rentang `[low, high]` opsional.
    entry_zone: Option<Vec<f64>>,
    /// Harga Stop Loss (`SL`).
    stop_loss: Option<f64>,
    /// Daftar harga target `TP1..TPn`.
    targets: Option<Vec<f64>>,
    /// Daftar zona konteks POI (`[{ "label": "OB 4H", "low": ..., "high": ... }]`).
    context_zones: Option<Vec<Value>>,
    /// Narasi Trade Thesis.
    thesis: Option<String>,
    /// Daftar faktor konfluensi.
    confluences: Option<Vec<String>>,
    /// Persentase risiko per trade (default `1`).
    risk_percent: Option<f64>,
    /// Jika `true`, hanya buka pratinjau draf di Tab `Plan` tanpa memplot ke kanvas (`false` secara default).
    #[serde(default)]
    preview_only: bool,
    /// Jika `true`, arsipkan sekaligus ke SQLite Trade Plan Vault (`false` secara default agar vault tidak kotor).
    #[serde(default)]
    save_to_vault: bool,
}

#[derive(Debug, Default, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct UpdateTradingPlanArgs {
    /// ID Trading Plan target (opsional, default ke plan aktif pada chart).
    plan_id: Option<String>,
    /// Revisi arah (`"LONG"` / `"SHORT"`).
    direction: Option<String>,
    /// Revisi Entry 1.
    entry: Option<f64>,
    /// Revisi Entry 2.
    entry2: Option<f64>,
    /// Revisi Stop Loss.
    stop_loss: Option<f64>,
    /// Revisi daftar harga target `TP1..TPn`.
    targets: Option<Vec<f64>>,
    /// Revisi narasi tesis.
    thesis: Option<String>,
    /// Revisi daftar konfluensi.
    confluences: Option<Vec<String>>,
    /// Revisi persentase risiko.
    risk_percent: Option<f64>,
    /// Jika `true`, ikut simpan pembaruan ke Trade Plan Vault (`false` default).
    #[serde(default)]
    save_to_vault: bool,
}

#[derive(Debug, Default, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct RemoveTradingPlanArgs {
    /// ID Trading Plan yang ingin dihapus dari kanvas (kosongkan untuk plan aktif saat ini).
    plan_id: Option<String>,
    /// Jika `true`, hanya izinkan menghapus plan buatan MCP.
    #[serde(default = "default_true")]
    ai_only: bool,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct CreatePriceAlertArgs {
    /// Simbol instrumen (mis. `BTCUSDT`, `XAUUSD`).
    symbol: String,
    /// Level harga trigger alert.
    target_price: f64,
    /// Kondisi trigger: `"crossing"` (default), `"crossing_up"`, `"crossing_down"`, `"above"`, `"below"`, `"greater_than"`, `"less_than"`.
    condition: Option<String>,
    /// Frekuensi: `"once"` (default) atau `"every_time"`.
    frequency: Option<String>,
    /// Catatan/label alert (otomatis diawali `[MCP]`).
    label: Option<String>,
    /// ID Trading Plan terkait opsional.
    plan_id: Option<String>,
    /// Peran pada plan opsional (`"entry"` atau `"sl"`).
    plan_role: Option<String>,
}

#[derive(Debug, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct DeletePriceAlertArgs {
    /// ID Price Alert bertanda `[MCP]` yang ingin dihapus (alert manual user terlindungi).
    id: String,
}

fn schema_for<T: JsonSchema>() -> Arc<JsonObject> {
    let schema = schemars::schema_for!(T);
    let value = serde_json::to_value(schema).unwrap_or_else(|_| json!({ "type": "object" }));
    let obj = value.as_object().cloned().unwrap_or_default();
    Arc::new(obj)
}

fn parse_args<T: for<'de> Deserialize<'de>>(
    arguments: Option<JsonObject>,
) -> Result<T, McpError> {
    let val = Value::Object(arguments.unwrap_or_default());
    serde_json::from_value(val)
        .map_err(|e| McpError::invalid_params(format!("Parameter tool tidak valid: {e}"), None))
}

fn json_tool_result(outcome: Result<Value, String>) -> Result<CallToolResponse, McpError> {
    match outcome {
        Ok(val) => Ok(CallToolResult::structured(val).into()),
        Err(err) => Ok(CallToolResult::structured_error(json!({ "error": err })).into()),
    }
}

fn json_resource_response(uri: &str, outcome: Result<Value, String>) -> Result<ReadResourceResponse, McpError> {
    let val = outcome.map_err(|e| McpError::internal_error(e, None))?;
    let text = serde_json::to_string_pretty(&val)
        .map_err(|e| McpError::internal_error(format!("Gagal serialisasi JSON resource: {e}"), None))?;
    let contents = ResourceContents::text(text, uri).with_mime_type("application/json");
    Ok(ReadResourceResult::new(vec![contents]).into())
}

fn readonly_annotations(open_world: bool) -> ToolAnnotations {
    ToolAnnotations::new()
        .read_only(true)
        .destructive(false)
        .idempotent(true)
        .open_world(open_world)
}

fn mutation_annotations(destructive: bool, idempotent: bool) -> ToolAnnotations {
    ToolAnnotations::new()
        .read_only(false)
        .destructive(destructive)
        .idempotent(idempotent)
        .open_world(false)
}

fn make_tool<T: JsonSchema>(
    name: &'static str,
    description: &'static str,
    open_world: bool,
) -> Tool {
    Tool::new(name, description, schema_for::<T>()).with_annotations(readonly_annotations(open_world))
}

fn make_mutation_tool<T: JsonSchema>(
    name: &'static str,
    description: &'static str,
    destructive: bool,
    idempotent: bool,
) -> Tool {
    Tool::new(name, description, schema_for::<T>())
        .with_annotations(mutation_annotations(destructive, idempotent))
}

fn make_resource(uri: &str, name: &str, description: &str) -> Resource {
    Resource::new(uri, name)
        .with_description(description)
        .with_mime_type("application/json")
}

fn build_catalog_tools() -> Vec<Tool> {
    vec![
        make_tool::<EmptyArgs>(
            "get_terminal_context",
            "Read active trawangan workspace, active cell, symbol, providerId, timeframe, priceStyle, timezone, and multi-chart cells.",
            false,
        ),
        make_tool::<GetOhlcvArgs>(
            "get_ohlcv_candles",
            "Fetch OHLCV candlestick series (max 1000 bars) from live exchange feed or local SQLite cache.",
            true,
        ),
        make_tool::<CellIndexArgs>(
            "list_active_indicators",
            "List active native Vela and Pine Script indicators on the active or specified chart cell.",
            false,
        ),
        make_tool::<StrategyReportArgs>(
            "get_pine_strategy_report",
            "Read active Pine Script strategy backtest summary (netProfit, winRate, profitFactor, maxDrawdown, optional recent trades).",
            false,
        ),
        make_tool::<ListDrawingsArgs>(
            "list_chart_drawings",
            "List technical drawings and annotations scoped by workspace, provider, symbol, and timeframe.",
            false,
        ),
        make_tool::<ListAlertsArgs>(
            "list_price_alerts",
            "List price and trendline alerts from local SQLite (excluding private notification webhooks/tokens).",
            false,
        ),
        make_tool::<ListWatchlistsArgs>(
            "list_watchlists",
            "List Multi-Watchlist Registry entries with parsed providerId and symbol.",
            false,
        ),
        make_tool::<ListPlanVaultArgs>(
            "list_trading_plan_vault",
            "List archived Trading Plans from the local SQLite Trade Plan Vault (max 50).",
            false,
        ),
        make_tool::<CellIndexArgs>(
            "get_active_trading_plans",
            "Read authoritative Active Trading Plans projected on the chart canvas (_trawangan_meta & live lifecycle).",
            false,
        ),
        make_tool::<DerivativesArgs>(
            "get_derivatives_telemetry",
            "Read Perpetual derivatives telemetry: Open Interest (USD), Funding Rate, 24H Volume, and funding countdown.",
            true,
        ),
        make_tool::<MacroEventsArgs>(
            "list_macro_events",
            "List upcoming and recent macro/economic calendar events filtered by scope, category, and impact.",
            true,
        ),
        make_tool::<SearchSymbolsArgs>(
            "search_symbols",
            "Search canonical symbols and aliases across supported exchanges using trawangan's Symbol Aliasing Engine.",
            true,
        ),
        make_tool::<GetPineScriptArgs>(
            "get_pine_script",
            "List saved custom Pine Script v6 metadata, or fetch the full source code for a specific script id.",
            false,
        ),
        make_tool::<CaptureSnapshotArgs>(
            "capture_chart_snapshot",
            "Capture a PNG visual snapshot of the live WebGL2 chart canvas (clean mode & scale 1 by default, max 2 MB).",
            false,
        ),
        make_tool::<GetMultiTimeframeOhlcvArgs>(
            "get_multi_timeframe_ohlcv",
            "Fetch up to 4 timeframes of OHLCV candles for top-down analysis in a single call (total max 1000 bars).",
            true,
        ),
        make_tool::<ValidatePineScriptArgs>(
            "validate_pine_script",
            "Dry-run validate Pine Script v6 syntax and runtime against sample bars without saving or plotting on the chart.",
            false,
        ),
        make_mutation_tool::<FocusChartSymbolArgs>(
            "focus_chart_symbol",
            "Requires allowMutations: true. Switch the active (or specified multi-chart cell) symbol, timeframe, and optional provider.",
            false,
            true,
        ),
        make_mutation_tool::<SetChartViewportArgs>(
            "set_chart_viewport",
            "Requires allowMutations: true. Pan, zoom (barSpacing), set time range or horizon preset, fitContent, or scrollToRealtime.",
            false,
            true,
        ),
        make_mutation_tool::<ManageChartIndicatorsArgs>(
            "manage_chart_indicators",
            "Requires allowMutations: true. Add, remove, toggle visibility, or update inputs of chart indicators.",
            false,
            false,
        ),
        make_mutation_tool::<AddChartDrawingsArgs>(
            "add_chart_drawings",
            "Requires allowMutations: true. Draw up to 20 MCP-authored technical annotations on the canvas in 1 Undo transaction.",
            false,
            false,
        ),
        make_mutation_tool::<UpdateChartDrawingArgs>(
            "update_chart_drawing",
            "Requires allowMutations: true. Update coordinates, style, text, or visibility of an MCP-authored drawing.",
            false,
            false,
        ),
        make_mutation_tool::<RemoveChartDrawingsArgs>(
            "remove_chart_drawings",
            "Requires allowMutations: true. Remove MCP-authored drawings by id or clearAiOnly: true (manual drawings stay protected).",
            true,
            false,
        ),
        make_mutation_tool::<CreateTradingPlanArgs>(
            "create_trading_plan",
            "Requires allowMutations: true. Plot a validated structured or Markdown Trading Plan onto the canvas and Plan tab (saveToVault: false default).",
            false,
            false,
        ),
        make_mutation_tool::<UpdateTradingPlanArgs>(
            "update_trading_plan",
            "Requires allowMutations: true. Revise levels, targets, thesis, or confluences of the active Trading Plan.",
            false,
            false,
        ),
        make_mutation_tool::<RemoveTradingPlanArgs>(
            "remove_trading_plan",
            "Requires allowMutations: true. Remove an active MCP-authored Trading Plan from the chart canvas.",
            true,
            false,
        ),
        make_mutation_tool::<CreatePriceAlertArgs>(
            "create_price_alert",
            "Requires allowMutations: true. Create an active [MCP]-labeled price alert in SQLite (max 10 concurrent MCP alerts).",
            false,
            false,
        ),
        make_mutation_tool::<DeletePriceAlertArgs>(
            "delete_price_alert",
            "Requires allowMutations: true. Delete an [MCP]-labeled price alert (manual user alerts stay protected).",
            true,
            false,
        ),
    ]
}

fn build_catalog_resources() -> (Vec<Resource>, Vec<ResourceTemplate>) {
    let resources = vec![
        make_resource(
            "trawangan://workspace/active",
            "active_workspace",
            "Konteks terminal aktif: workspaceId, layout, activeCellIndex, symbol, providerId, timeframe, dan daftar cells.",
        ),
        make_resource(
            "trawangan://workspaces/list",
            "saved_workspaces",
            "Daftar seluruh workspace tersimpan di SQLite lokal.",
        ),
        make_resource(
            "trawangan://chart/active/state",
            "active_chart_state",
            "Kondisi detail chart aktif: instrumen, harga terakhir, visibleRange, indikator aktif, dan jumlah drawing.",
        ),
        make_resource(
            "trawangan://chart/active/plan",
            "active_trading_plan",
            "Active Trading Plan kanonikal pada grafik aktif beserta entry, SL, target multi-TP, dan context zones.",
        ),
        make_resource(
            "trawangan://chart/active/derivatives",
            "active_derivatives_telemetry",
            "Snapshot telemetri derivatif sel aktif (Open Interest, Funding Rate, 24H Volume).",
        ),
        make_resource(
            "trawangan://alerts/list",
            "price_alerts",
            "Daftar seluruh PriceAlert (price & trendline) beserta status aktif/terpicu dan kaitan planId.",
        ),
        make_resource(
            "trawangan://watchlists/registry",
            "watchlist_registry",
            "Multi-Watchlist Registry lengkap beserta simbol ter-parsing (`providerId:symbol`).",
        ),
        make_resource(
            "trawangan://vault/plans",
            "trading_plan_vault",
            "Arsip historis Trade Plan Vault (maksimal 50 entri terbaru).",
        ),
        make_resource(
            "trawangan://providers/list",
            "market_providers",
            "Daftar provider data pasar yang tersedia di trawangan tanpa kredensial privat.",
        ),
        make_resource(
            "trawangan://scripts/list",
            "saved_pine_scripts",
            "Daftar metadata skrip Pine Script v6 kustom yang tersimpan di SQLite.",
        ),
        make_resource(
            "trawangan://macro/events",
            "macro_events",
            "Jadwal kalender ekonomi dan event makro aktif.",
        ),
        Resource::new("trawangan://chart/active/snapshot.png", "active_chart_snapshot_png")
            .with_description("Tangkapan layar PNG bersih kanvas WebGL2 chart aktif (maks 2 MB).")
            .with_mime_type("image/png"),
    ];

    let templates = vec![ResourceTemplate::new(
        "trawangan://market/ohlcv/{provider}/{symbol}/{timeframe}",
        "market_ohlcv_series",
    )
    .with_description("Akses seri OHLCV 200 bar terakhir untuk pasangan provider/symbol/timeframe tertentu.")
    .with_mime_type("application/json")];

    (resources, templates)
}

fn build_catalog_prompts() -> Vec<Prompt> {
    vec![
        Prompt::new(
            "analyze_active_chart_setup",
            Some("Susun analisis teknikal terstruktur dari chart aktif trawangan tanpa mengarang level harga."),
            Some(vec![
                PromptArgument::new("focus_style")
                    .with_description("Gaya analisis (mis. smc, price_action, orderflow)")
                    .with_required(false),
                PromptArgument::new("lookback_bars")
                    .with_description("Jumlah candle referensi (mis. 200)")
                    .with_required(false),
            ]),
        ),
        Prompt::new(
            "review_active_trading_plan",
            Some("Evaluasi Active Trading Plan (entry, SL, TP, R-multiple, dan kelengkapan alert) terhadap harga terbaru."),
            Some(vec![PromptArgument::new("plan_id")
                .with_description("ID plan spesifik (opsional)")
                .with_required(false)]),
        ),
        Prompt::new(
            "audit_pine_strategy_performance",
            Some("Audit metrik backtest strategi Pine aktif (profit factor, drawdown, win rate, dan distribusi trade)."),
            Some(vec![PromptArgument::new("cell_index")
                .with_description("Indeks sel multi-chart (opsional)")
                .with_required(false)]),
        ),
        Prompt::new(
            "macro_event_risk_check",
            Some("Cek risiko event kalender makro dan kondisi funding/OI terhadap setup trading yang sedang aktif."),
            Some(vec![
                PromptArgument::new("scope")
                    .with_description("Filter kalender: us_crypto, major, atau all")
                    .with_required(false),
                PromptArgument::new("symbol")
                    .with_description("Simbol target (opsional, default ke chart aktif)")
                    .with_required(false),
            ]),
        ),
        Prompt::new(
            "review_pine_script_code",
            Some("Audit kode Pine Script v6 tersimpan untuk mendeteksi repainting, lookahead bias, dan peluang optimasi."),
            Some(vec![PromptArgument::new("script_id")
                .with_description("ID skrip Pine yang akan diaudit")
                .with_required(true)]),
        ),
        Prompt::new(
            "visual_chart_audit",
            Some("Evaluasi struktur visual candlestick, zona likuiditas, dan Trade Plan menggunakan snapshot PNG chart aktif."),
            Some(vec![PromptArgument::new("focus_style")
                .with_description("Gaya analisis visual (mis. smc, price_action, breakout)")
                .with_required(false)]),
        ),
        Prompt::new(
            "annotate_market_structure",
            Some("Analisis struktur multi-timeframe, coret struktur teknikal/SMC ke kanvas, lalu verifikasi hasilnya lewat snapshot visual."),
            Some(vec![
                PromptArgument::new("symbol")
                    .with_description("Simbol target (opsional, default ke chart aktif)")
                    .with_required(false),
                PromptArgument::new("timeframes")
                    .with_description("Daftar timeframe analisis (mis. '4h,1h,15m')")
                    .with_required(false),
                PromptArgument::new("style")
                    .with_description("Pendekatan anotasi (mis. smc, sr, price_action)")
                    .with_required(false),
            ]),
        ),
        Prompt::new(
            "build_and_plot_trade_plan",
            Some("Susun analisis menyeluruh, pasang indikator konfirmasi bila diperlukan, proyeksikan Trade Plan ke kanvas, dan buat Price Alert entry/invalidation."),
            Some(vec![
                PromptArgument::new("symbol")
                    .with_description("Simbol target (opsional, default ke chart aktif)")
                    .with_required(false),
                PromptArgument::new("timeframe")
                    .with_description("Timeframe eksekusi (mis. 15m, 1h, 4h)")
                    .with_required(false),
                PromptArgument::new("risk_percent")
                    .with_description("Persentase risiko modal per setup (default 1)")
                    .with_required(false),
                PromptArgument::new("setup_bias")
                    .with_description("Preferensi arah atau kondisi (opsional: auto, long, short)")
                    .with_required(false),
            ]),
        ),
    ]
}

impl TrawanganMcpHandler {
    pub fn new(ctx: McpContext) -> Self {
        let (resources, resource_templates) = build_catalog_resources();
        Self {
            ctx,
            tools: build_catalog_tools(),
            resources,
            resource_templates,
            prompts: build_catalog_prompts(),
            legacy_uris: Arc::new(Mutex::new(HashSet::new())),
            legacy_task_started: Arc::new(AtomicBool::new(false)),
        }
    }

    /// Mengurai URI template `trawangan://market/ohlcv/{provider}/{symbol}/{timeframe}`.
    fn parse_ohlcv_template_uri(uri: &str) -> Option<(String, String, String)> {
        let rest = uri.strip_prefix("trawangan://market/ohlcv/")?;
        let parts: Vec<&str> = rest.split('/').collect();
        if parts.len() != 3 || parts.iter().any(|p| p.trim().is_empty()) {
            return None;
        }
        Some((
            parts[0].trim().to_string(),
            parts[1].trim().to_string(),
            parts[2].trim().to_string(),
        ))
    }
}

impl ServerHandler for TrawanganMcpHandler {
    fn get_info(&self) -> ServerConfig {
        let caps = ServerCapabilities::builder()
            .enable_tools()
            .enable_resources()
            .enable_resources_subscribe()
            .enable_resources_list_changed()
            .enable_prompts()
            .build();
        ServerConfig::new(caps)
            .with_protocol_version(ProtocolVersion::V_2026_07_28)
            .with_server_info(Implementation::new("trawangan", env!("CARGO_PKG_VERSION")))
            .with_instructions(
                "Local MCP Bridge for trawangan desktop charting terminal (Read-Only by default). \
                 Inspect live chart context, OHLCV candles, indicators, Pine strategies, \
                 derivatives telemetry, macro calendar, alerts, watchlists, and Trading Plans. \
                 Autonomous canvas/plan/alert mutations are available only when allowMutations is explicitly enabled; \
                 broker order execution remains strictly isolated and blocked (ADR-0031).",
            )
    }

    fn supported_protocol_versions(&self) -> Cow<'static, [ProtocolVersion]> {
        Cow::Borrowed(&[
            ProtocolVersion::V_2026_07_28,
            ProtocolVersion::V_2025_11_25,
            ProtocolVersion::V_2025_06_18,
            ProtocolVersion::V_2025_03_26,
        ])
    }

    async fn list_resources(
        &self,
        _request: Option<PaginatedRequestParams>,
        _context: RequestContext<RoleServer>,
    ) -> Result<ListResourcesResult, McpError> {
        Ok(ListResourcesResult::with_all_items(self.resources.clone()))
    }

    async fn list_resource_templates(
        &self,
        _request: Option<PaginatedRequestParams>,
        _context: RequestContext<RoleServer>,
    ) -> Result<ListResourceTemplatesResult, McpError> {
        Ok(ListResourceTemplatesResult::with_all_items(
            self.resource_templates.clone(),
        ))
    }

    async fn read_resource(
        &self,
        request: ReadResourceRequestParams,
        _context: RequestContext<RoleServer>,
    ) -> Result<ReadResourceResponse, McpError> {
        let started = Instant::now();
        let uri = request.uri.as_str();
        let outcome: Result<ReadResourceResponse, McpError> = match uri {
            "trawangan://workspace/active" => {
                json_resource_response(uri, get_terminal_context_data(&self.ctx).await)
            }
            "trawangan://workspaces/list" => {
                let list = read_workspaces_list(&self.ctx);
                json_resource_response(uri, list.map(|w| json!({ "workspaces": w })))
            }
            "trawangan://chart/active/state" => {
                json_resource_response(uri, get_active_chart_state_data(&self.ctx).await)
            }
            "trawangan://chart/active/plan" => {
                json_resource_response(uri, get_active_trading_plans_data(&self.ctx, None).await)
            }
            "trawangan://chart/active/derivatives" => json_resource_response(
                uri,
                get_derivatives_telemetry_data(&self.ctx, None, None).await,
            ),
            "trawangan://alerts/list" => {
                let alerts = read_price_alerts(&self.ctx, None, false);
                json_resource_response(uri, alerts.map(|a| json!({ "alerts": a })))
            }
            "trawangan://watchlists/registry" => {
                json_resource_response(uri, read_watchlists(&self.ctx, None))
            }
            "trawangan://vault/plans" => {
                let plans = read_trading_plan_vault(&self.ctx, None, 50);
                json_resource_response(uri, plans.map(|p| json!({ "plans": p })))
            }
            "trawangan://providers/list" => {
                let providers = read_providers_list(&self.ctx);
                json_resource_response(uri, providers.map(|p| json!({ "providers": p })))
            }
            "trawangan://scripts/list" => {
                json_resource_response(uri, read_pine_scripts(&self.ctx, None))
            }
            "trawangan://macro/events" => {
                json_resource_response(uri, get_macro_events_data(&self.ctx, None, None, None).await)
            }
            "trawangan://chart/active/snapshot.png" => {
                match capture_chart_snapshot_data(&self.ctx, Some("active"), false, false, Some(1)).await {
                    Ok((b64, _meta)) => {
                        let contents = ResourceContents::blob(b64, uri).with_mime_type("image/png");
                        Ok(ReadResourceResult::new(vec![contents]).into())
                    }
                    Err(err) => Err(McpError::internal_error(err, None)),
                }
            }
            _ => {
                if let Some((provider, symbol, timeframe)) = Self::parse_ohlcv_template_uri(uri) {
                    let data = get_ohlcv_candles_data(
                        &self.ctx,
                        &symbol,
                        Some(&provider),
                        &timeframe,
                        Some(200),
                        Some("live"),
                        false,
                    )
                    .await;
                    json_resource_response(uri, data)
                } else {
                    Err(McpError::resource_not_found(
                        format!("Resource URI tidak dikenal: {uri}"),
                        None,
                    ))
                }
            }
        };

        let dur = started.elapsed().as_millis() as u64;
        match &outcome {
            Ok(_) => self.ctx.record_activity("resources/read", Some(uri), true, dur, None),
            Err(err) => self.ctx.record_activity(
                "resources/read",
                Some(uri),
                false,
                dur,
                Some(&err.message),
            ),
        }
        outcome
    }

    fn accepted_subscription_filter(
        &self,
        requested: &SubscriptionFilter,
    ) -> Option<SubscriptionFilter> {
        let mut builder = SubscriptionFilter::builder();
        if requested.resources_list_changed == Some(true) {
            builder = builder.resources_list_changed();
        }
        if let Some(uris) = &requested.resource_subscriptions {
            let valid_uris: Vec<String> = uris
                .iter()
                .filter(|u| u.starts_with("trawangan://"))
                .cloned()
                .collect();
            if !valid_uris.is_empty() {
                builder = builder.resource_subscriptions(valid_uris);
            }
        }
        Some(builder.build())
    }

    async fn listen(&self, context: SubscriptionContext) -> Result<(), McpError> {
        let _guard = SubscriberGuard::try_acquire(
            self.ctx.active_subscribers.clone(),
            MAX_MCP_SUBSCRIBERS,
        )
        .map_err(|err| McpError::internal_error(err, None))?;

        let mut rx = self.ctx.event_bus.subscribe();
        loop {
            tokio::select! {
                _ = context.cancelled() => break,
                ev = rx.recv() => {
                    match ev {
                        Ok(McpDomainEvent::ResourceUpdated(uri)) => {
                            match context.sink().notify_resource_updated(uri).await {
                                Ok(()) | Err(SubscriptionSendError::NotificationNotAccepted(_)) => {}
                                Err(_) => break,
                            }
                        }
                        Ok(McpDomainEvent::ResourcesListChanged) => {
                            match context.sink().notify_resource_list_changed().await {
                                Ok(()) | Err(SubscriptionSendError::NotificationNotAccepted(_)) => {}
                                Err(_) => break,
                            }
                        }
                        Err(RecvError::Lagged(_)) => continue,
                        Err(RecvError::Closed) => break,
                    }
                }
            }
        }
        Ok(())
    }

    #[allow(deprecated)]
    async fn subscribe(
        &self,
        request: SubscribeRequestParams,
        context: RequestContext<RoleServer>,
    ) -> Result<(), McpError> {
        if !request.uri.starts_with("trawangan://") {
            return Err(McpError::invalid_params(
                format!("URI resource tidak didukung untuk subscribe: {}", request.uri),
                None,
            ));
        }

        {
            let mut uris = self.legacy_uris.lock().unwrap_or_else(|e| e.into_inner());
            uris.insert(request.uri);
        }

        if !self.legacy_task_started.swap(true, Ordering::SeqCst) {
            let Ok(guard) = SubscriberGuard::try_acquire(
                self.ctx.active_subscribers.clone(),
                MAX_MCP_SUBSCRIBERS,
            ) else {
                self.legacy_task_started.store(false, Ordering::SeqCst);
                return Err(McpError::internal_error(
                    format!("Batas maksimal {MAX_MCP_SUBSCRIBERS} subscriber MCP tercapai"),
                    None,
                ));
            };

            let peer = context.peer.clone();
            let uris_ref = self.legacy_uris.clone();
            let flag_ref = self.legacy_task_started.clone();
            let mut rx = self.ctx.event_bus.subscribe();

            tokio::spawn(async move {
                let _guard = guard;
                while !peer.is_transport_closed() {
                    match rx.recv().await {
                        Ok(McpDomainEvent::ResourceUpdated(uri)) => {
                            let is_subscribed = {
                                let set = uris_ref.lock().unwrap_or_else(|e| e.into_inner());
                                set.contains(&uri)
                            };
                            if is_subscribed {
                                let notif = ServerNotification::ResourceUpdatedNotification(
                                    ResourceUpdatedNotification::new(
                                        ResourceUpdatedNotificationParam::new(uri),
                                    ),
                                );
                                if peer.send_notification(notif).await.is_err() {
                                    break;
                                }
                            }
                        }
                        Ok(McpDomainEvent::ResourcesListChanged) => {
                            if peer.notify_resource_list_changed().await.is_err() {
                                break;
                            }
                        }
                        Err(RecvError::Lagged(_)) => continue,
                        Err(RecvError::Closed) => break,
                    }
                }
                flag_ref.store(false, Ordering::SeqCst);
            });
        }

        Ok(())
    }

    #[allow(deprecated)]
    async fn unsubscribe(
        &self,
        request: UnsubscribeRequestParams,
        _context: RequestContext<RoleServer>,
    ) -> Result<(), McpError> {
        let mut uris = self.legacy_uris.lock().unwrap_or_else(|e| e.into_inner());
        uris.remove(&request.uri);
        Ok(())
    }

    async fn list_tools(
        &self,
        _request: Option<PaginatedRequestParams>,
        _context: RequestContext<RoleServer>,
    ) -> Result<ListToolsResult, McpError> {
        Ok(ListToolsResult::with_all_items(self.tools.clone()))
    }

    fn get_tool(&self, name: &str) -> Option<Tool> {
        self.tools.iter().find(|t| t.name == name).cloned()
    }

    async fn call_tool(
        &self,
        request: CallToolRequestParams,
        _context: RequestContext<RoleServer>,
    ) -> Result<CallToolResponse, McpError> {
        let started = Instant::now();
        let name = request.name.as_ref().to_string();
        let outcome: Result<CallToolResponse, McpError> = match name.as_str() {
            "get_terminal_context" => {
                let _: EmptyArgs = parse_args(request.arguments)?;
                json_tool_result(get_terminal_context_data(&self.ctx).await)
            }
            "get_ohlcv_candles" => {
                let args: GetOhlcvArgs = parse_args(request.arguments)?;
                json_tool_result(
                    get_ohlcv_candles_data(
                        &self.ctx,
                        &args.symbol,
                        args.provider_id.as_deref(),
                        &args.timeframe,
                        args.limit,
                        args.source.as_deref(),
                        args.compact,
                    )
                    .await,
                )
            }
            "list_active_indicators" => {
                let args: CellIndexArgs = parse_args(request.arguments)?;
                json_tool_result(get_active_indicators_data(&self.ctx, args.cell_index).await)
            }
            "get_pine_strategy_report" => {
                let args: StrategyReportArgs = parse_args(request.arguments)?;
                json_tool_result(
                    get_pine_strategy_report_data(&self.ctx, args.cell_index, args.include_trades)
                        .await,
                )
            }
            "list_chart_drawings" => {
                let args: ListDrawingsArgs = parse_args(request.arguments)?;
                json_tool_result(
                    get_chart_drawings_data(
                        &self.ctx,
                        args.workspace_id.as_deref(),
                        args.provider_id.as_deref(),
                        args.symbol.as_deref(),
                        args.timeframe.as_deref(),
                    )
                    .await,
                )
            }
            "list_price_alerts" => {
                let args: ListAlertsArgs = parse_args(request.arguments)?;
                let alerts = read_price_alerts(&self.ctx, args.symbol.as_deref(), args.active_only)
                    .map(|list| json!({ "count": list.len(), "alerts": list }));
                json_tool_result(alerts)
            }
            "list_watchlists" => {
                let args: ListWatchlistsArgs = parse_args(request.arguments)?;
                json_tool_result(read_watchlists(&self.ctx, args.watchlist_id.as_deref()))
            }
            "list_trading_plan_vault" => {
                let args: ListPlanVaultArgs = parse_args(request.arguments)?;
                let plans = read_trading_plan_vault(
                    &self.ctx,
                    args.symbol.as_deref(),
                    args.limit.unwrap_or(20),
                )
                .map(|list| json!({ "count": list.len(), "plans": list }));
                json_tool_result(plans)
            }
            "get_active_trading_plans" => {
                let args: CellIndexArgs = parse_args(request.arguments)?;
                json_tool_result(get_active_trading_plans_data(&self.ctx, args.cell_index).await)
            }
            "get_derivatives_telemetry" => {
                let args: DerivativesArgs = parse_args(request.arguments)?;
                json_tool_result(
                    get_derivatives_telemetry_data(
                        &self.ctx,
                        args.symbol.as_deref(),
                        args.provider_id.as_deref(),
                    )
                    .await,
                )
            }
            "list_macro_events" => {
                let args: MacroEventsArgs = parse_args(request.arguments)?;
                json_tool_result(
                    get_macro_events_data(
                        &self.ctx,
                        args.scope.as_deref(),
                        args.category.as_deref(),
                        args.impact.as_deref(),
                    )
                    .await,
                )
            }
            "search_symbols" => {
                let args: SearchSymbolsArgs = parse_args(request.arguments)?;
                json_tool_result(
                    search_symbols_data(
                        &self.ctx,
                        &args.query,
                        args.provider_id.as_deref(),
                        args.limit.unwrap_or(20),
                    )
                    .await,
                )
            }
            "get_pine_script" => {
                let args: GetPineScriptArgs = parse_args(request.arguments)?;
                json_tool_result(read_pine_scripts(&self.ctx, args.id.as_deref()))
            }
            "capture_chart_snapshot" => {
                let args: CaptureSnapshotArgs = parse_args(request.arguments)?;
                match capture_chart_snapshot_data(
                    &self.ctx,
                    args.scope.as_deref(),
                    args.include_thesis,
                    args.branded,
                    args.scale,
                )
                .await
                {
                    Ok((b64, meta)) => Ok(CallToolResult::success(vec![
                        ContentBlock::image(b64, "image/png"),
                        ContentBlock::text(meta.to_string()),
                    ])
                    .into()),
                    Err(err) => Ok(CallToolResult::structured_error(json!({ "error": err })).into()),
                }
            }
            "get_multi_timeframe_ohlcv" => {
                let args: GetMultiTimeframeOhlcvArgs = parse_args(request.arguments)?;
                json_tool_result(
                    get_multi_timeframe_ohlcv_data(
                        &self.ctx,
                        &args.symbol,
                        args.provider_id.as_deref(),
                        &args.timeframes,
                        args.limit_per_tf,
                        args.source.as_deref(),
                        args.compact.unwrap_or(true),
                    )
                    .await,
                )
            }
            "validate_pine_script" => {
                let args: ValidatePineScriptArgs = parse_args(request.arguments)?;
                json_tool_result(
                    validate_pine_script_data(
                        &self.ctx,
                        &args.code,
                        args.symbol.as_deref(),
                        args.timeframe.as_deref(),
                    )
                    .await,
                )
            }
            "focus_chart_symbol" => {
                let args: FocusChartSymbolArgs = parse_args(request.arguments)?;
                json_tool_result(
                    focus_chart_symbol_data(
                        &self.ctx,
                        &args.symbol,
                        args.timeframe.as_deref(),
                        args.provider_id.as_deref(),
                        args.cell_index,
                    )
                    .await,
                )
            }
            "set_chart_viewport" => {
                let args: SetChartViewportArgs = parse_args(request.arguments)?;
                json_tool_result(
                    set_chart_viewport_data(
                        &self.ctx,
                        &args.action,
                        args.from,
                        args.to,
                        args.preset.as_deref(),
                        args.bar_spacing,
                        args.cell_index,
                    )
                    .await,
                )
            }
            "manage_chart_indicators" => {
                let args: ManageChartIndicatorsArgs = parse_args(request.arguments)?;
                json_tool_result(
                    manage_chart_indicators_data(
                        &self.ctx,
                        &args.action,
                        args.indicator_type.as_deref(),
                        args.indicator_id.as_deref(),
                        args.inputs,
                        args.visible,
                        args.cell_index,
                    )
                    .await,
                )
            }
            "add_chart_drawings" => {
                let args: AddChartDrawingsArgs = parse_args(request.arguments)?;
                let drawing_values = args
                    .drawings
                    .into_iter()
                    .map(|item| {
                        json!({
                            "type": item.drawing_type,
                            "anchors": item.anchors,
                            "price": item.price,
                            "style": item.style,
                            "text": item.text,
                            "paneId": item.pane_id,
                            "entry": item.entry,
                            "stopLoss": item.stop_loss,
                            "takeProfit": item.take_profit,
                            "metadata": item.metadata
                        })
                    })
                    .collect();
                json_tool_result(
                    add_chart_drawings_data(
                        &self.ctx,
                        drawing_values,
                        args.tag.as_deref(),
                        args.cell_index,
                    )
                    .await,
                )
            }
            "update_chart_drawing" => {
                let args: UpdateChartDrawingArgs = parse_args(request.arguments)?;
                json_tool_result(
                    update_chart_drawing_data(
                        &self.ctx,
                        &args.id,
                        args.anchors,
                        args.price,
                        args.style,
                        args.text,
                        args.visible,
                    )
                    .await,
                )
            }
            "remove_chart_drawings" => {
                let args: RemoveChartDrawingsArgs = parse_args(request.arguments)?;
                json_tool_result(
                    remove_chart_drawings_data(&self.ctx, args.ids, args.clear_ai_only).await,
                )
            }
            "create_trading_plan" => {
                let args: CreateTradingPlanArgs = parse_args(request.arguments)?;
                json_tool_result(
                    create_trading_plan_data(
                        &self.ctx,
                        CreateTradingPlanInput {
                            markdown: args.markdown,
                            symbol: args.symbol,
                            provider_id: args.provider_id,
                            timeframe: args.timeframe,
                            direction: args.direction,
                            entry: args.entry,
                            entry2: args.entry2,
                            entry_zone: args.entry_zone,
                            stop_loss: args.stop_loss,
                            targets: args.targets,
                            context_zones: args.context_zones,
                            thesis: args.thesis,
                            confluences: args.confluences,
                            risk_percent: args.risk_percent,
                            preview_only: args.preview_only,
                            save_to_vault: args.save_to_vault,
                        },
                    )
                    .await,
                )
            }
            "update_trading_plan" => {
                let args: UpdateTradingPlanArgs = parse_args(request.arguments)?;
                json_tool_result(
                    update_trading_plan_data(
                        &self.ctx,
                        UpdateTradingPlanInput {
                            plan_id: args.plan_id,
                            direction: args.direction,
                            entry: args.entry,
                            entry2: args.entry2,
                            stop_loss: args.stop_loss,
                            targets: args.targets,
                            thesis: args.thesis,
                            confluences: args.confluences,
                            risk_percent: args.risk_percent,
                            save_to_vault: args.save_to_vault,
                        },
                    )
                    .await,
                )
            }
            "remove_trading_plan" => {
                let args: RemoveTradingPlanArgs = parse_args(request.arguments)?;
                json_tool_result(
                    remove_trading_plan_data(&self.ctx, args.plan_id.as_deref(), args.ai_only).await,
                )
            }
            "create_price_alert" => {
                let args: CreatePriceAlertArgs = parse_args(request.arguments)?;
                json_tool_result(
                    create_price_alert_data(
                        &self.ctx,
                        &args.symbol,
                        args.target_price,
                        args.condition.as_deref(),
                        args.frequency.as_deref(),
                        args.label.as_deref(),
                        args.plan_id.as_deref(),
                        args.plan_role.as_deref(),
                    )
                    .await,
                )
            }
            "delete_price_alert" => {
                let args: DeletePriceAlertArgs = parse_args(request.arguments)?;
                json_tool_result(delete_price_alert_data(&self.ctx, &args.id).await)
            }
            _ => Err(McpError::method_not_found::<
                rmcp::model::CallToolRequestMethod,
            >()),
        };

        let dur = started.elapsed().as_millis() as u64;
        match &outcome {
            Ok(CallToolResponse::Complete(res)) if res.is_error == Some(true) => {
                self.ctx.record_activity("tools/call", Some(&name), false, dur, Some("tool_error"));
            }
            Ok(_) => self.ctx.record_activity("tools/call", Some(&name), true, dur, None),
            Err(err) => self.ctx.record_activity(
                "tools/call",
                Some(&name),
                false,
                dur,
                Some(&err.message),
            ),
        }
        outcome
    }

    async fn list_prompts(
        &self,
        _request: Option<PaginatedRequestParams>,
        _context: RequestContext<RoleServer>,
    ) -> Result<ListPromptsResult, McpError> {
        Ok(ListPromptsResult::with_all_items(self.prompts.clone()))
    }

    async fn get_prompt(
        &self,
        request: GetPromptRequestParams,
        _context: RequestContext<RoleServer>,
    ) -> Result<GetPromptResponse, McpError> {
        let args = request.arguments.unwrap_or_default();
        let arg_str = |key: &str, default: &str| -> String {
            args.get(key)
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or(default)
                .to_string()
        };

        let (description, prompt_text) = match request.name.as_str() {
            "analyze_active_chart_setup" => {
                let style = arg_str("focus_style", "price_action");
                let lookback = arg_str("lookback_bars", "200");
                (
                    "Analisis setup chart aktif secara objektif",
                    format!(
                        "Baca konteks terminal lewat `get_terminal_context` dan `trawangan://chart/active/state`. \
                         Ambil {lookback} candle untuk timeframe aktif (serta timeframe lebih tinggi untuk struktur) melalui `get_ohlcv_candles`. \
                         Periksa indikator via `list_active_indicators` dan gambar kanvas via `list_chart_drawings`. \
                         Susun analisis bergaya '{style}' hanya berdasarkan angka yang benar-benar terobservasi di data tool."
                    ),
                )
            }
            "review_active_trading_plan" => {
                let plan_id = arg_str("plan_id", "aktif saat ini");
                (
                    "Review Active Trading Plan terhadap struktur harga & alert",
                    format!(
                        "Periksa Trading Plan ({plan_id}) melalui `get_active_trading_plans` (dan `list_trading_plan_vault` jika historis). \
                         Bandingkan level Entry, Stop Loss, dan TP dengan candle terbaru via `get_ohlcv_candles`, lalu verifikasi cakupan alert lewat `list_price_alerts`."
                    ),
                )
            }
            "audit_pine_strategy_performance" => {
                let cell = arg_str("cell_index", "aktif");
                (
                    "Audit performa strategi Pine Script",
                    format!(
                        "Ambil laporan strategi pada sel {cell} menggunakan `get_pine_strategy_report` (dengan `includeTrades: true`) \
                         serta parameter indikator aktif lewat `list_active_indicators`. Evaluasi profit factor, max drawdown, win rate, dan risiko overfit."
                    ),
                )
            }
            "macro_event_risk_check" => {
                let scope = arg_str("scope", "us_crypto");
                let symbol = arg_str("symbol", "instrumen aktif");
                (
                    "Pemeriksaan risiko event makro & derivatif",
                    format!(
                        "Ambil kalender ekonomi via `list_macro_events` (scope: '{scope}'), periksa Open Interest & Funding Rate untuk {symbol} lewat `get_derivatives_telemetry`, \
                         dan tinjau eksposur setup aktif dari `get_active_trading_plans`."
                    ),
                )
            }
            "review_pine_script_code" => {
                let script_id = arg_str("script_id", "");
                if script_id.is_empty() {
                    self.ctx.record_activity(
                        "prompts/get",
                        Some(&request.name),
                        false,
                        0,
                        Some("missing script_id"),
                    );
                    return Err(McpError::invalid_params(
                        "Argumen 'script_id' wajib diisi untuk prompt review_pine_script_code",
                        None,
                    ));
                }
                (
                    "Audit kode Pine Script v6 lokal",
                    format!(
                        "Ambil source code skrip '{script_id}' menggunakan `get_pine_script` dan bandingkan dengan laporan runtime dari `get_pine_strategy_report`. \
                         Periksa potensi repainting (`request.security` dengan `lookahead_on`), kebocoran bar masa depan, serta efisiensi loop."
                    ),
                )
            }
            "visual_chart_audit" => {
                let style = arg_str("focus_style", "price_action");
                (
                    "Audit visual grafik berbasis multimodal PNG",
                    format!(
                        "Panggil `capture_chart_snapshot` (default clean mode) bersama `get_terminal_context` dan `get_active_trading_plans`. \
                         Bandingkan struktur visual candlestick, zona likuiditas, serta posisi level entry/SL/TP untuk analisis bergaya '{style}'."
                    ),
                )
            }
            "annotate_market_structure" => {
                let symbol = arg_str("symbol", "chart aktif");
                let tfs = arg_str("timeframes", "4h,1h,15m");
                let style = arg_str("style", "smc");
                (
                    "Analisis & coret struktur pasar langsung di kanvas dengan self-check visual",
                    format!(
                        "1) Baca konteks aktif lewat `get_terminal_context` (fokuskan simbol {symbol} via `focus_chart_symbol` jika diperlukan). \
                         2) Ambil candle multi-timeframe ({tfs}) lewat `get_multi_timeframe_ohlcv` dan potret kanvas awal lewat `capture_chart_snapshot`. \
                         3) Gambar level kunci dan struktur '{style}' (OB/FVG `box`, garis `trendline`/`hline`, `fibretracement`, atau `text`) lewat `add_chart_drawings` dengan koordinat `{{\"time\", \"price\"}}` yang presisi dari OHLCV. \
                         4) Panggil `capture_chart_snapshot` lagi untuk memverifikasi kejelasan visual coretanmu, lalu perbaiki lewat `update_chart_drawing` bila masih berdesakan."
                    ),
                )
            }
            "build_and_plot_trade_plan" => {
                let symbol = arg_str("symbol", "chart aktif");
                let tf = arg_str("timeframe", "1h");
                let risk = arg_str("risk_percent", "1");
                let bias = arg_str("setup_bias", "auto");
                (
                    "Riset end-to-end, susun Trade Plan ke kanvas, & pasang Price Alert",
                    format!(
                        "1) Fokuskan chart ke {symbol} ({tf}) jika belum aktif, lalu baca OHLCV via `get_multi_timeframe_ohlcv`, derivatif via `get_derivatives_telemetry`, kalender makro via `list_macro_events`, dan gambar yang ada via `list_chart_drawings`. \
                         2) Bila butuh konfirmasi indikator tambahan, pasang indikator relevan lewat `manage_chart_indicators`. \
                         3) Tentukan setup (bias: '{bias}') hanya jika R:R objektif memadai; proyeksikan ke kanvas & Tab Plan lewat `create_trading_plan` (riskPercent: {risk}, saveToVault: false). \
                         4) Pasang Price Alert pada area entry utama dan invalidasi lewat `create_price_alert`, lalu panggil `capture_chart_snapshot` untuk audit akhir."
                    ),
                )
            }
            _ => {
                self.ctx.record_activity(
                    "prompts/get",
                    Some(&request.name),
                    false,
                    0,
                    Some("prompt not found"),
                );
                return Err(McpError::invalid_params(
                    format!("Prompt '{}' tidak ditemukan", request.name),
                    None,
                ))
            }
        };

        self.ctx
            .record_activity("prompts/get", Some(&request.name), true, 0, None);
        Ok(
            GetPromptResult::new(vec![PromptMessage::new_text(Role::User, prompt_text)])
                .with_description(description)
                .into(),
        )
    }
}
