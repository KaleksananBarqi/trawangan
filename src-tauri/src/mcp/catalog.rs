//! Katalog tunggal (*single source of truth*) skema JSON 27 tool `trawangan`
//! untuk dipakai bersama oleh `Local MCP Bridge` (`rmcp`) dan `Rembug` (AI Chat in-process).

use crate::mcp::data::{
    add_chart_drawings_data, capture_chart_snapshot_data, create_price_alert_data,
    create_trading_plan_data, delete_price_alert_data, focus_chart_symbol_data,
    get_active_chart_state_data, get_active_indicators_data, get_active_trading_plans_data,
    get_chart_drawings_data, get_derivatives_telemetry_data, get_macro_events_data,
    get_multi_timeframe_ohlcv_data, get_ohlcv_candles_data, get_pine_strategy_report_data,
    get_terminal_context_data, manage_chart_indicators_data, read_pine_scripts, read_price_alerts,
    read_trading_plan_vault, read_watchlists, remove_chart_drawings_data, remove_trading_plan_data,
    search_symbols_data, set_chart_viewport_data, update_chart_drawing_data,
    update_trading_plan_data, validate_pine_script_data, CreateTradingPlanInput, ToolCallerPolicy,
    ToolSource, UpdateTradingPlanInput,
};
use crate::mcp::state::McpContext;
use schemars::JsonSchema;
use serde::Deserialize;
use serde_json::{json, Value};
use std::time::Duration;

/// Timeout default per pemanggilan tool in-process dari `Rembug` (ADR-0035: 10 detik).
pub const IN_PROCESS_TOOL_TIMEOUT: Duration = Duration::from_secs(10);

/// Profil *Dynamic Toolset* untuk mengatur jumlah JSON Schema yang dikirim ke model LLM.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ToolsetProfile {
    NoTools,
    CoreReadOnly,
    FullReadOnly,
    FullWithMutations,
}

impl ToolsetProfile {
    pub fn parse(raw: &str) -> Self {
        match raw.trim().to_lowercase().as_str() {
            "no_tools" => Self::NoTools,
            "full_read_only" => Self::FullReadOnly,
            "full_with_mutations" => Self::FullWithMutations,
            _ => Self::CoreReadOnly,
        }
    }
}

/// 8 tool inti baca-saja untuk profil `CoreReadOnly` (default model lokal 8K-16K).
pub const CORE_READ_ONLY_TOOLS: &[&str] = &[
    "get_terminal_context",
    "get_ohlcv_candles",
    "get_multi_timeframe_ohlcv",
    "list_active_indicators",
    "get_active_trading_plans",
    "list_price_alerts",
    "get_derivatives_telemetry",
    "list_macro_events",
];

/// 5 tool mutasi inti kanvas untuk profil `CoreReadOnly` saat mode `ask`/`autonomous`
/// (total 13 tool, hemat beban schema bagi model lokal 8K-16K dibanding seluruh 11 mutasi).
pub const CORE_MUTATION_TOOLS: &[&str] = &[
    "add_chart_drawings",
    "update_chart_drawing",
    "remove_chart_drawings",
    "create_trading_plan",
    "create_price_alert",
];

/// Metadata lengkap satu tool untuk dikonsumsi adapter MCP maupun provider LLM.
#[derive(Debug, Clone)]
pub struct ToolDefinition {
    pub name: &'static str,
    pub description: &'static str,
    pub parameters: Value,
    pub is_mutation: bool,
    pub destructive: bool,
    pub idempotent: bool,
    pub open_world: bool,
}

/// Hasil eksekusi tool in-process (mendukung keluaran JSON maupun gambar multimodal).
#[derive(Debug, Clone)]
pub enum ToolExecOutput {
    Json(Value),
    ImageAndJson { image_base64: String, mime_type: &'static str, meta: Value },
}

/// Kategori error eksekusi tool agar transport adapter (`rmcp`) dapat memetakan kode protokol secara presisi.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ToolExecError {
    NotFound(String),
    InvalidParams(String),
    Execution(String),
}

impl std::fmt::Display for ToolExecError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::NotFound(msg) | Self::InvalidParams(msg) | Self::Execution(msg) => {
                f.write_str(msg)
            }
        }
    }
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
    symbol: String,
    timeframe: Option<String>,
    provider_id: Option<String>,
    cell_index: Option<usize>,
}

#[derive(Debug, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct SetChartViewportArgs {
    action: String,
    from: Option<f64>,
    to: Option<f64>,
    preset: Option<String>,
    bar_spacing: Option<f64>,
    cell_index: Option<usize>,
}

#[derive(Debug, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct ManageChartIndicatorsArgs {
    action: String,
    indicator_type: Option<String>,
    indicator_id: Option<String>,
    inputs: Option<Value>,
    visible: Option<bool>,
    cell_index: Option<usize>,
}

/// Spesifikasi objek tipografi teks terpadu pada drawing (`WS4` / `ADR-0038`).
#[derive(Debug, Clone, Deserialize, serde::Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct DrawingTextSpec {
    /// Isi teks anotasi.
    #[serde(skip_serializing_if = "Option::is_none")]
    value: Option<String>,
    /// Ukuran font dalam piksel (8-48). Disinkronkan dua arah dengan enum `size` Vela.
    #[serde(skip_serializing_if = "Option::is_none")]
    font_size: Option<f64>,
    /// Enum ukuran Vela valid: `tiny` | `small` | `normal` | `large` | `huge` | `auto`.
    #[serde(skip_serializing_if = "Option::is_none")]
    size: Option<String>,
    /// Warna teks (CSS hex/rgba).
    #[serde(skip_serializing_if = "Option::is_none")]
    color: Option<String>,
    /// Teks tebal (bold).
    #[serde(skip_serializing_if = "Option::is_none")]
    bold: Option<bool>,
    /// Teks miring (italic).
    #[serde(skip_serializing_if = "Option::is_none")]
    italic: Option<bool>,
    /// Perataan horizontal: `left` | `center` | `right` (mendukung legacy `middle` -> `center`).
    #[serde(skip_serializing_if = "Option::is_none")]
    h_align: Option<String>,
    /// Perataan vertikal: `top` | `center` | `bottom` (mendukung legacy `middle` -> `center`).
    #[serde(skip_serializing_if = "Option::is_none")]
    v_align: Option<String>,
    /// Warna latar pill teks opsional atau warna fill plate-style (mis. `#0F172A` atau `transparent`).
    #[serde(skip_serializing_if = "Option::is_none")]
    background_color: Option<String>,
    /// Opasitas latar opsional (`0.0` - `1.0`).
    #[serde(skip_serializing_if = "Option::is_none")]
    background_opacity: Option<f64>,
    /// Warna border opsional.
    #[serde(skip_serializing_if = "Option::is_none")]
    border_color: Option<String>,
    /// Ketebalan border opsional dalam piksel.
    #[serde(skip_serializing_if = "Option::is_none")]
    border_width: Option<f64>,
}

/// Input teks drawing: string polos atau objek tipografi terpadu (`DrawingTextSpec`).
#[derive(Debug, Clone, Deserialize, serde::Serialize, JsonSchema)]
#[serde(untagged)]
enum DrawingTextInput {
    Plain(String),
    Rich(DrawingTextSpec),
}

#[derive(Debug, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct DrawingSpecItem {
    #[serde(rename = "type")]
    drawing_type: String,
    anchors: Option<Vec<Value>>,
    price: Option<f64>,
    style: Option<Value>,
    /// String teks atau objek tipografi `{ value, fontSize (8-48), size, color, bold, italic, hAlign, vAlign, backgroundColor, backgroundOpacity, borderColor, borderWidth }`.
    text: Option<DrawingTextInput>,
    pane_id: Option<String>,
    entry: Option<f64>,
    stop_loss: Option<f64>,
    take_profit: Option<f64>,
    metadata: Option<Value>,
}

#[derive(Debug, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct AddChartDrawingsArgs {
    drawings: Vec<DrawingSpecItem>,
    tag: Option<String>,
    cell_index: Option<usize>,
}

#[derive(Debug, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct UpdateChartDrawingArgs {
    id: String,
    anchors: Option<Value>,
    price: Option<f64>,
    style: Option<Value>,
    /// Pembaruan parsial teks atau tipografi `{ value, fontSize (8-48), size, color, bold, italic, hAlign, vAlign, backgroundColor, backgroundOpacity, borderColor, borderWidth }`. Properti yang tidak dikirim (termasuk `value`) dipertahankan.
    text: Option<DrawingTextInput>,
    visible: Option<bool>,
}

#[derive(Debug, Default, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct RemoveChartDrawingsArgs {
    ids: Option<Vec<String>>,
    #[serde(default)]
    clear_ai_only: bool,
}

#[derive(Debug, Default, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct CreateTradingPlanArgs {
    markdown: Option<String>,
    symbol: Option<String>,
    provider_id: Option<String>,
    timeframe: Option<String>,
    direction: Option<String>,
    entry: Option<f64>,
    entry2: Option<f64>,
    entry_zone: Option<Vec<f64>>,
    stop_loss: Option<f64>,
    targets: Option<Vec<f64>>,
    context_zones: Option<Vec<Value>>,
    thesis: Option<String>,
    confluences: Option<Vec<String>>,
    risk_percent: Option<f64>,
    #[serde(default)]
    preview_only: bool,
    #[serde(default)]
    save_to_vault: bool,
}

#[derive(Debug, Default, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct UpdateTradingPlanArgs {
    plan_id: Option<String>,
    direction: Option<String>,
    entry: Option<f64>,
    entry2: Option<f64>,
    stop_loss: Option<f64>,
    targets: Option<Vec<f64>>,
    thesis: Option<String>,
    confluences: Option<Vec<String>>,
    risk_percent: Option<f64>,
    #[serde(default)]
    save_to_vault: bool,
}

#[derive(Debug, Default, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct RemoveTradingPlanArgs {
    plan_id: Option<String>,
    #[serde(default = "default_true")]
    ai_only: bool,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct CreatePriceAlertArgs {
    symbol: String,
    target_price: f64,
    condition: Option<String>,
    frequency: Option<String>,
    label: Option<String>,
    plan_id: Option<String>,
    plan_role: Option<String>,
}

#[derive(Debug, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
struct DeletePriceAlertArgs {
    id: String,
}

fn schema_value<T: JsonSchema>() -> Value {
    let schema = schemars::schema_for!(T);
    serde_json::to_value(schema).unwrap_or_else(|_| json!({ "type": "object" }))
}

fn ro<T: JsonSchema>(name: &'static str, description: &'static str, open_world: bool) -> ToolDefinition {
    ToolDefinition {
        name,
        description,
        parameters: schema_value::<T>(),
        is_mutation: false,
        destructive: false,
        idempotent: true,
        open_world,
    }
}

fn mu<T: JsonSchema>(
    name: &'static str,
    description: &'static str,
    destructive: bool,
    idempotent: bool,
) -> ToolDefinition {
    ToolDefinition {
        name,
        description,
        parameters: schema_value::<T>(),
        is_mutation: true,
        destructive,
        idempotent,
        open_world: false,
    }
}

/// Mengembalikan seluruh 27 definisi tool `trawangan` (16 read-only + 11 opt-in mutations).
pub fn all_tool_definitions() -> Vec<ToolDefinition> {
    vec![
        ro::<EmptyArgs>(
            "get_terminal_context",
            "Read active trawangan workspace, active cell, symbol, providerId, timeframe, priceStyle, timezone, and multi-chart cells.",
            false,
        ),
        ro::<GetOhlcvArgs>(
            "get_ohlcv_candles",
            "Fetch OHLCV candlestick series (max 1000 bars) from live exchange feed or local SQLite cache.",
            true,
        ),
        ro::<CellIndexArgs>(
            "list_active_indicators",
            "List active native Vela and Pine Script indicators on the active or specified chart cell.",
            false,
        ),
        ro::<StrategyReportArgs>(
            "get_pine_strategy_report",
            "Read active Pine Script strategy backtest summary (netProfit, winRate, profitFactor, maxDrawdown, optional recent trades).",
            false,
        ),
        ro::<ListDrawingsArgs>(
            "list_chart_drawings",
            "List technical drawings and annotations scoped by workspace, provider, symbol, and timeframe.",
            false,
        ),
        ro::<ListAlertsArgs>(
            "list_price_alerts",
            "List price and trendline alerts from local SQLite (excluding private notification webhooks/tokens).",
            false,
        ),
        ro::<ListWatchlistsArgs>(
            "list_watchlists",
            "List Multi-Watchlist Registry entries with parsed providerId and symbol.",
            false,
        ),
        ro::<ListPlanVaultArgs>(
            "list_trading_plan_vault",
            "List archived Trading Plans from the local SQLite Trade Plan Vault (max 50).",
            false,
        ),
        ro::<CellIndexArgs>(
            "get_active_trading_plans",
            "Read authoritative Active Trading Plans projected on the chart canvas (_trawangan_meta & live lifecycle).",
            false,
        ),
        ro::<DerivativesArgs>(
            "get_derivatives_telemetry",
            "Read Perpetual derivatives telemetry: Open Interest (USD), Funding Rate, 24H Volume, and funding countdown.",
            true,
        ),
        ro::<MacroEventsArgs>(
            "list_macro_events",
            "List upcoming and recent macro/economic calendar events filtered by scope, category, and impact.",
            true,
        ),
        ro::<SearchSymbolsArgs>(
            "search_symbols",
            "Search canonical symbols and aliases across supported exchanges using trawangan's Symbol Aliasing Engine.",
            true,
        ),
        ro::<GetPineScriptArgs>(
            "get_pine_script",
            "List saved custom Pine Script v6 metadata, or fetch the full source code for a specific script id.",
            false,
        ),
        ro::<CaptureSnapshotArgs>(
            "capture_chart_snapshot",
            "Capture a PNG visual snapshot of the live WebGL2 chart canvas (clean mode & scale 1 by default, max 2 MB).",
            false,
        ),
        ro::<GetMultiTimeframeOhlcvArgs>(
            "get_multi_timeframe_ohlcv",
            "Fetch up to 4 timeframes of OHLCV candles for top-down analysis in a single call (total max 1000 bars).",
            true,
        ),
        ro::<ValidatePineScriptArgs>(
            "validate_pine_script",
            "Dry-run validate Pine Script v6 syntax and runtime against sample bars without saving or plotting on the chart.",
            false,
        ),
        mu::<FocusChartSymbolArgs>(
            "focus_chart_symbol",
            "Requires mutation permission. Switch the active (or specified multi-chart cell) symbol, timeframe, and optional provider.",
            false,
            true,
        ),
        mu::<SetChartViewportArgs>(
            "set_chart_viewport",
            "Requires mutation permission. Pan, zoom (barSpacing), set time range or horizon preset, fitContent, or scrollToRealtime.",
            false,
            true,
        ),
        mu::<ManageChartIndicatorsArgs>(
            "manage_chart_indicators",
            "Requires mutation permission. Add, remove, toggle visibility, or update inputs of chart indicators.",
            false,
            false,
        ),
        mu::<AddChartDrawingsArgs>(
            "add_chart_drawings",
            "Requires mutation permission. Draw up to 20 AI-authored technical annotations in 1 Undo transaction. Field `text` accepts a plain string or typography object `{ value, fontSize (8-48), size ('tiny'|'small'|'normal'|'large'|'huge'|'auto'), color, bold, italic, hAlign, vAlign, backgroundColor, backgroundOpacity (0-1), borderColor, borderWidth }`.",
            false,
            false,
        ),
        mu::<UpdateChartDrawingArgs>(
            "update_chart_drawing",
            "Requires mutation permission. Update coordinates, style, visible, or partial `text` typography `{ value, fontSize (8-48), size, color, bold, italic, hAlign, vAlign, backgroundColor, backgroundOpacity, borderColor, borderWidth }` of an AI-authored drawing (omitted text fields are preserved).",
            false,
            false,
        ),
        mu::<RemoveChartDrawingsArgs>(
            "remove_chart_drawings",
            "Requires mutation permission. Remove AI-authored drawings by id or clearAiOnly: true (manual drawings stay protected).",
            true,
            false,
        ),
        mu::<CreateTradingPlanArgs>(
            "create_trading_plan",
            "Requires mutation permission. Plot a validated structured or Markdown Trading Plan onto the canvas and Plan tab (saveToVault: false default).",
            false,
            false,
        ),
        mu::<UpdateTradingPlanArgs>(
            "update_trading_plan",
            "Requires mutation permission. Revise levels, targets, thesis, or confluences of the active Trading Plan.",
            false,
            false,
        ),
        mu::<RemoveTradingPlanArgs>(
            "remove_trading_plan",
            "Requires mutation permission. Remove an active AI-authored Trading Plan from the chart canvas.",
            true,
            false,
        ),
        mu::<CreatePriceAlertArgs>(
            "create_price_alert",
            "Requires mutation permission. Create an active AI-labeled price alert in SQLite (max 10 concurrent alerts).",
            false,
            false,
        ),
        mu::<DeletePriceAlertArgs>(
            "delete_price_alert",
            "Requires mutation permission. Delete an AI-labeled price alert (manual user alerts stay protected).",
            true,
            false,
        ),
    ]
}

/// Memfilter definisi tool berdasarkan *Dynamic Toolset Profile* dan izin mutasi pemanggil.
pub fn filter_tools_for_profile(profile: ToolsetProfile, allow_mutations: bool) -> Vec<ToolDefinition> {
    if matches!(profile, ToolsetProfile::NoTools) {
        return Vec::new();
    }
    let all = all_tool_definitions();
    match profile {
        ToolsetProfile::NoTools => Vec::new(),
        ToolsetProfile::CoreReadOnly => all
            .into_iter()
            .filter(|t| !t.is_mutation && CORE_READ_ONLY_TOOLS.contains(&t.name))
            .collect(),
        ToolsetProfile::FullReadOnly => all.into_iter().filter(|t| !t.is_mutation).collect(),
        ToolsetProfile::FullWithMutations => {
            if allow_mutations {
                all
            } else {
                all.into_iter().filter(|t| !t.is_mutation).collect()
            }
        }
    }
}

/// Memangkas deskripsi panjang pada definisi tool dan properti JSON Schema secara rekursif
/// sambil mempertahankan nama parameter, tipe, enum, dan `required` (mode *Compact Schema* lokal).
pub fn compact_tool_schema(def: &ToolDefinition) -> ToolDefinition {
    fn strip_verbose_fields(val: &mut Value) {
        match val {
            Value::Object(map) => {
                map.remove("description");
                map.remove("$schema");
                map.remove("title");
                for v in map.values_mut() {
                    strip_verbose_fields(v);
                }
            }
            Value::Array(arr) => {
                for v in arr.iter_mut() {
                    strip_verbose_fields(v);
                }
            }
            _ => {}
        }
    }

    let mut params = def.parameters.clone();
    strip_verbose_fields(&mut params);
    let short_desc = def
        .description
        .split('.')
        .next()
        .unwrap_or(def.description)
        .trim();
    ToolDefinition {
        name: def.name,
        description: short_desc,
        parameters: params,
        is_mutation: def.is_mutation,
        destructive: def.destructive,
        idempotent: def.idempotent,
        open_world: def.open_world,
    }
}

/// Mengecek apakah nama tool termasuk kategori mutasi.
pub fn is_mutation_tool(name: &str) -> bool {
    matches!(
        name,
        "focus_chart_symbol"
            | "set_chart_viewport"
            | "manage_chart_indicators"
            | "add_chart_drawings"
            | "update_chart_drawing"
            | "remove_chart_drawings"
            | "create_trading_plan"
            | "update_trading_plan"
            | "remove_trading_plan"
            | "create_price_alert"
            | "delete_price_alert"
    )
}

fn parse_tool_args<T: for<'de> Deserialize<'de>>(args: Value) -> Result<T, ToolExecError> {
    let val = if args.is_null() { json!({}) } else { args };
    serde_json::from_value(val)
        .map_err(|e| ToolExecError::InvalidParams(format!("Parameter tool tidak valid: {e}")))
}

/// Menjalankan tool dengan penegakan `ToolCallerPolicy` dan mengembalikan kategori error terstruktur.
/// Dipakai langsung oleh adapter `rmcp` (`handler.rs`) maupun `execute_tool_in_process` (`Rembug`).
pub async fn execute_tool_with_policy(
    ctx: &McpContext,
    policy: ToolCallerPolicy,
    name: &str,
    args: Value,
) -> Result<ToolExecOutput, ToolExecError> {
    if is_mutation_tool(name) && !policy.allow_mutations {
        let msg = match policy.source_tag {
            ToolSource::Mcp => "MCP Mutation Gate nonaktif (allowMutations = false).",
            ToolSource::Chat => {
                "Rembug beroperasi dalam mode Read-Only pada V1. Mutasi ruang kerja ditolak."
            }
        };
        return Err(ToolExecError::Execution(msg.to_string()));
    }

    // Konteks terskop: seluruh fungsi mutasi memakai kebijakan & penanda sumber pemanggil ini
    let scoped_ctx = ctx.with_policy(policy);
    dispatch_tool_raw(&scoped_ctx, name, args).await
}

/// Menjalankan tool secara *in-process* dengan batas waktu 10 detik dan penegakan kebijakan mutlak di Rust.
pub async fn execute_tool_in_process(
    ctx: &McpContext,
    policy: ToolCallerPolicy,
    name: &str,
    args: Value,
) -> Result<ToolExecOutput, String> {
    let fut = execute_tool_with_policy(ctx, policy, name, args);
    match tokio::time::timeout(IN_PROCESS_TOOL_TIMEOUT, fut).await {
        Ok(res) => res.map_err(|e| e.to_string()),
        Err(_) => Err(format!(
            "Eksekusi tool '{name}' melewati batas waktu ({} detik).",
            IN_PROCESS_TOOL_TIMEOUT.as_secs()
        )),
    }
}

async fn dispatch_tool_raw(
    ctx: &McpContext,
    name: &str,
    args: Value,
) -> Result<ToolExecOutput, ToolExecError> {
    match name {
        "get_terminal_context" => {
            let _: EmptyArgs = parse_tool_args(args)?;
            get_terminal_context_data(ctx)
                .await
                .map(ToolExecOutput::Json)
                .map_err(ToolExecError::Execution)
        }
        "get_ohlcv_candles" => {
            let a: GetOhlcvArgs = parse_tool_args(args)?;
            get_ohlcv_candles_data(
                ctx,
                &a.symbol,
                a.provider_id.as_deref(),
                &a.timeframe,
                a.limit,
                a.source.as_deref(),
                a.compact,
            )
            .await
            .map(ToolExecOutput::Json)
            .map_err(ToolExecError::Execution)
        }
        "list_active_indicators" => {
            let a: CellIndexArgs = parse_tool_args(args)?;
            get_active_indicators_data(ctx, a.cell_index)
                .await
                .map(ToolExecOutput::Json)
                .map_err(ToolExecError::Execution)
        }
        "get_pine_strategy_report" => {
            let a: StrategyReportArgs = parse_tool_args(args)?;
            get_pine_strategy_report_data(ctx, a.cell_index, a.include_trades)
                .await
                .map(ToolExecOutput::Json)
                .map_err(ToolExecError::Execution)
        }
        "list_chart_drawings" => {
            let a: ListDrawingsArgs = parse_tool_args(args)?;
            get_chart_drawings_data(
                ctx,
                a.workspace_id.as_deref(),
                a.provider_id.as_deref(),
                a.symbol.as_deref(),
                a.timeframe.as_deref(),
            )
            .await
            .map(ToolExecOutput::Json)
            .map_err(ToolExecError::Execution)
        }
        "list_price_alerts" => {
            let a: ListAlertsArgs = parse_tool_args(args)?;
            let alerts = read_price_alerts(ctx, a.symbol.as_deref(), a.active_only)
                .map_err(ToolExecError::Execution)?;
            Ok(ToolExecOutput::Json(json!({ "count": alerts.len(), "alerts": alerts })))
        }
        "list_watchlists" => {
            let a: ListWatchlistsArgs = parse_tool_args(args)?;
            read_watchlists(ctx, a.watchlist_id.as_deref())
                .map(ToolExecOutput::Json)
                .map_err(ToolExecError::Execution)
        }
        "list_trading_plan_vault" => {
            let a: ListPlanVaultArgs = parse_tool_args(args)?;
            let plans = read_trading_plan_vault(ctx, a.symbol.as_deref(), a.limit.unwrap_or(20))
                .map_err(ToolExecError::Execution)?;
            Ok(ToolExecOutput::Json(json!({ "count": plans.len(), "plans": plans })))
        }
        "get_active_trading_plans" => {
            let a: CellIndexArgs = parse_tool_args(args)?;
            get_active_trading_plans_data(ctx, a.cell_index)
                .await
                .map(ToolExecOutput::Json)
                .map_err(ToolExecError::Execution)
        }
        "get_derivatives_telemetry" => {
            let a: DerivativesArgs = parse_tool_args(args)?;
            get_derivatives_telemetry_data(ctx, a.symbol.as_deref(), a.provider_id.as_deref())
                .await
                .map(ToolExecOutput::Json)
                .map_err(ToolExecError::Execution)
        }
        "list_macro_events" => {
            let a: MacroEventsArgs = parse_tool_args(args)?;
            get_macro_events_data(
                ctx,
                a.scope.as_deref(),
                a.category.as_deref(),
                a.impact.as_deref(),
            )
            .await
            .map(ToolExecOutput::Json)
            .map_err(ToolExecError::Execution)
        }
        "search_symbols" => {
            let a: SearchSymbolsArgs = parse_tool_args(args)?;
            search_symbols_data(ctx, &a.query, a.provider_id.as_deref(), a.limit.unwrap_or(20))
                .await
                .map(ToolExecOutput::Json)
                .map_err(ToolExecError::Execution)
        }
        "get_pine_script" => {
            let a: GetPineScriptArgs = parse_tool_args(args)?;
            read_pine_scripts(ctx, a.id.as_deref())
                .map(ToolExecOutput::Json)
                .map_err(ToolExecError::Execution)
        }
        "capture_chart_snapshot" => {
            let a: CaptureSnapshotArgs = parse_tool_args(args)?;
            let (b64, meta) = capture_chart_snapshot_data(
                ctx,
                a.scope.as_deref(),
                a.include_thesis,
                a.branded,
                a.scale,
            )
            .await
            .map_err(ToolExecError::Execution)?;
            Ok(ToolExecOutput::ImageAndJson {
                image_base64: b64,
                mime_type: "image/png",
                meta,
            })
        }
        "get_multi_timeframe_ohlcv" => {
            let a: GetMultiTimeframeOhlcvArgs = parse_tool_args(args)?;
            get_multi_timeframe_ohlcv_data(
                ctx,
                &a.symbol,
                a.provider_id.as_deref(),
                &a.timeframes,
                a.limit_per_tf,
                a.source.as_deref(),
                a.compact.unwrap_or(true),
            )
            .await
            .map(ToolExecOutput::Json)
            .map_err(ToolExecError::Execution)
        }
        "validate_pine_script" => {
            let a: ValidatePineScriptArgs = parse_tool_args(args)?;
            validate_pine_script_data(ctx, &a.code, a.symbol.as_deref(), a.timeframe.as_deref())
                .await
                .map(ToolExecOutput::Json)
                .map_err(ToolExecError::Execution)
        }
        "get_active_chart_state" => get_active_chart_state_data(ctx)
            .await
            .map(ToolExecOutput::Json)
            .map_err(ToolExecError::Execution),
        "focus_chart_symbol" => {
            let a: FocusChartSymbolArgs = parse_tool_args(args)?;
            focus_chart_symbol_data(
                ctx,
                &a.symbol,
                a.timeframe.as_deref(),
                a.provider_id.as_deref(),
                a.cell_index,
            )
            .await
            .map(ToolExecOutput::Json)
            .map_err(ToolExecError::Execution)
        }
        "set_chart_viewport" => {
            let a: SetChartViewportArgs = parse_tool_args(args)?;
            set_chart_viewport_data(
                ctx,
                &a.action,
                a.from,
                a.to,
                a.preset.as_deref(),
                a.bar_spacing,
                a.cell_index,
            )
            .await
            .map(ToolExecOutput::Json)
            .map_err(ToolExecError::Execution)
        }
        "manage_chart_indicators" => {
            let a: ManageChartIndicatorsArgs = parse_tool_args(args)?;
            manage_chart_indicators_data(
                ctx,
                &a.action,
                a.indicator_type.as_deref(),
                a.indicator_id.as_deref(),
                a.inputs,
                a.visible,
                a.cell_index,
            )
            .await
            .map(ToolExecOutput::Json)
            .map_err(ToolExecError::Execution)
        }
        "add_chart_drawings" => {
            let a: AddChartDrawingsArgs = parse_tool_args(args)?;
            let drawing_values = a
                .drawings
                .into_iter()
                .map(|item| {
                    let text_val = item
                        .text
                        .and_then(|t| serde_json::to_value(t).ok())
                        .unwrap_or(Value::Null);
                    json!({
                        "type": item.drawing_type,
                        "anchors": item.anchors,
                        "price": item.price,
                        "style": item.style,
                        "text": if text_val.is_null() { Value::Null } else { text_val },
                        "paneId": item.pane_id,
                        "entry": item.entry,
                        "stopLoss": item.stop_loss,
                        "takeProfit": item.take_profit,
                        "metadata": item.metadata
                    })
                })
                .collect();
            add_chart_drawings_data(ctx, drawing_values, a.tag.as_deref(), a.cell_index)
                .await
                .map(ToolExecOutput::Json)
                .map_err(ToolExecError::Execution)
        }
        "update_chart_drawing" => {
            let a: UpdateChartDrawingArgs = parse_tool_args(args)?;
            let text_val = a.text.and_then(|t| serde_json::to_value(t).ok());
            update_chart_drawing_data(ctx, &a.id, a.anchors, a.price, a.style, text_val, a.visible)
                .await
                .map(ToolExecOutput::Json)
                .map_err(ToolExecError::Execution)
        }
        "remove_chart_drawings" => {
            let a: RemoveChartDrawingsArgs = parse_tool_args(args)?;
            remove_chart_drawings_data(ctx, a.ids, a.clear_ai_only)
                .await
                .map(ToolExecOutput::Json)
                .map_err(ToolExecError::Execution)
        }
        "create_trading_plan" => {
            let a: CreateTradingPlanArgs = parse_tool_args(args)?;
            create_trading_plan_data(
                ctx,
                CreateTradingPlanInput {
                    markdown: a.markdown,
                    symbol: a.symbol,
                    provider_id: a.provider_id,
                    timeframe: a.timeframe,
                    direction: a.direction,
                    entry: a.entry,
                    entry2: a.entry2,
                    entry_zone: a.entry_zone,
                    stop_loss: a.stop_loss,
                    targets: a.targets,
                    context_zones: a.context_zones,
                    thesis: a.thesis,
                    confluences: a.confluences,
                    risk_percent: a.risk_percent,
                    preview_only: a.preview_only,
                    save_to_vault: a.save_to_vault,
                },
            )
            .await
            .map(ToolExecOutput::Json)
            .map_err(ToolExecError::Execution)
        }
        "update_trading_plan" => {
            let a: UpdateTradingPlanArgs = parse_tool_args(args)?;
            update_trading_plan_data(
                ctx,
                UpdateTradingPlanInput {
                    plan_id: a.plan_id,
                    direction: a.direction,
                    entry: a.entry,
                    entry2: a.entry2,
                    stop_loss: a.stop_loss,
                    targets: a.targets,
                    thesis: a.thesis,
                    confluences: a.confluences,
                    risk_percent: a.risk_percent,
                    save_to_vault: a.save_to_vault,
                },
            )
            .await
            .map(ToolExecOutput::Json)
            .map_err(ToolExecError::Execution)
        }
        "remove_trading_plan" => {
            let a: RemoveTradingPlanArgs = parse_tool_args(args)?;
            remove_trading_plan_data(ctx, a.plan_id.as_deref(), a.ai_only)
                .await
                .map(ToolExecOutput::Json)
                .map_err(ToolExecError::Execution)
        }
        "create_price_alert" => {
            let a: CreatePriceAlertArgs = parse_tool_args(args)?;
            create_price_alert_data(
                ctx,
                &a.symbol,
                a.target_price,
                a.condition.as_deref(),
                a.frequency.as_deref(),
                a.label.as_deref(),
                a.plan_id.as_deref(),
                a.plan_role.as_deref(),
            )
            .await
            .map(ToolExecOutput::Json)
            .map_err(ToolExecError::Execution)
        }
        "delete_price_alert" => {
            let a: DeletePriceAlertArgs = parse_tool_args(args)?;
            delete_price_alert_data(ctx, &a.id)
                .await
                .map(ToolExecOutput::Json)
                .map_err(ToolExecError::Execution)
        }
        other => Err(ToolExecError::NotFound(format!("Tool tidak dikenali: '{other}'"))),
    }
}

/// Menghasilkan ringkasan konteks chart aktif sebagai *fallback Context Injection*
/// ketika `supports_tools = false` atau *Auto-Context Pill* aktif.
pub async fn build_compact_chart_context_text(ctx: &McpContext) -> String {
    let snap = ctx.snapshot.read().await;
    if snap.symbol.trim().is_empty() {
        return String::new();
    }
    let last_price_str = snap
        .last_price
        .map(|p| format!("{p}"))
        .unwrap_or_else(|| "-".to_string());
    let mut lines = vec![format!(
        "Active Chart: {}:{} | Timeframe: {} | Last Price: {} | Layout: {} (Cell #{})",
        if snap.provider_id.is_empty() { "unknown" } else { &snap.provider_id },
        snap.symbol,
        if snap.timeframe.is_empty() { "?" } else { &snap.timeframe },
        last_price_str,
        if snap.layout.is_empty() { "1" } else { &snap.layout },
        snap.active_cell_index + 1,
    )];
    if !snap.indicators.is_empty() {
        let names: Vec<String> = snap
            .indicators
            .iter()
            .filter_map(|v| {
                v.get("title")
                    .or_else(|| v.get("name"))
                    .or_else(|| v.get("type"))
                    .and_then(|s| s.as_str())
                    .map(str::to_string)
            })
            .take(12)
            .collect();
        if !names.is_empty() {
            lines.push(format!("Active Indicators ({}): {}", snap.indicators.len(), names.join(", ")));
        }
    }
    if !snap.active_plans.is_empty() {
        lines.push(format!("Active Trading Plans on Canvas: {}", snap.active_plans.len()));
    }
    if let Some(tz) = &snap.timezone {
        if !tz.is_empty() {
            lines.push(format!("Timezone: {tz}"));
        }
    }
    lines.join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_catalog_counts_and_toolset_filters() {
        let all = all_tool_definitions();
        assert_eq!(all.len(), 27);
        assert_eq!(all.iter().filter(|t| !t.is_mutation).count(), 16);
        assert_eq!(all.iter().filter(|t| t.is_mutation).count(), 11);

        assert_eq!(filter_tools_for_profile(ToolsetProfile::NoTools, false).len(), 0);
        assert_eq!(filter_tools_for_profile(ToolsetProfile::CoreReadOnly, false).len(), 8);
        assert_eq!(filter_tools_for_profile(ToolsetProfile::FullReadOnly, false).len(), 16);
        assert_eq!(filter_tools_for_profile(ToolsetProfile::FullWithMutations, false).len(), 16);
        assert_eq!(filter_tools_for_profile(ToolsetProfile::FullWithMutations, true).len(), 27);
        assert_eq!(CORE_MUTATION_TOOLS.len(), 5);
        for name in CORE_MUTATION_TOOLS {
            assert!(all.iter().any(|t| t.name == *name && t.is_mutation), "Missing core mutation tool: {name}");
        }
    }

    #[tokio::test]
    async fn test_execute_in_process_blocks_mutation_for_rembug_v1() {
        let temp_dir = std::env::temp_dir().join(format!(
            "trawangan_catalog_policy_test_{}",
            chrono::Utc::now().timestamp_nanos_opt().unwrap_or(1)
        ));
        let ctx = McpContext::new(temp_dir.clone(), temp_dir.join("trawangan.db"), None);
        // Bahkan jika sakelar MCP eksternal ON, policy Rembug V1 tetap wajib menolak mutasi!
        ctx.set_allow_mutations(true);

        let res = execute_tool_in_process(
            &ctx,
            ToolCallerPolicy::rembug_read_only(),
            "focus_chart_symbol",
            json!({ "symbol": "BTCUSDT" }),
        )
        .await;
        assert!(res.is_err());
        assert!(res.unwrap_err().contains("Read-Only"));
    }

    #[tokio::test]
    async fn test_all_registered_tools_are_dispatched_by_catalog() {
        let temp_dir = std::env::temp_dir().join(format!(
            "trawangan_catalog_dispatch_test_{}",
            chrono::Utc::now().timestamp_nanos_opt().unwrap_or(1)
        ));
        let ctx = McpContext::new(temp_dir.clone(), temp_dir.join("trawangan.db"), None);
        ctx.set_allow_mutations(false);
        let policy = ToolCallerPolicy::mcp(&ctx);

        for def in all_tool_definitions() {
            let res = execute_tool_with_policy(&ctx, policy, def.name, json!({})).await;
            assert!(
                !matches!(res, Err(ToolExecError::NotFound(_))),
                "Tool terdaftar '{}' tidak memiliki cabang dispatch di catalog.rs",
                def.name
            );
        }

        let missing = execute_tool_with_policy(&ctx, policy, "nonexistent_tool_xyz", json!({})).await;
        assert!(matches!(missing, Err(ToolExecError::NotFound(_))));
    }

    #[tokio::test]
    async fn test_mcp_policy_blocks_mutation_when_gate_off() {
        let temp_dir = std::env::temp_dir().join(format!(
            "trawangan_catalog_mcp_gate_test_{}",
            chrono::Utc::now().timestamp_nanos_opt().unwrap_or(1)
        ));
        let ctx = McpContext::new(temp_dir.clone(), temp_dir.join("trawangan.db"), None);
        ctx.set_allow_mutations(false);

        let err = execute_tool_with_policy(
            &ctx,
            ToolCallerPolicy::mcp(&ctx),
            "focus_chart_symbol",
            json!({ "symbol": "BTCUSDT" }),
        )
        .await
        .unwrap_err();
        assert!(matches!(err, ToolExecError::Execution(msg) if msg.contains("MCP Mutation Gate")));
    }

    #[test]
    fn test_drawing_text_schema_supports_plain_and_rich_typography() {
        let plain: AddChartDrawingsArgs = serde_json::from_value(json!({
            "drawings": [{ "type": "hline", "price": 90000, "text": "Key Level" }]
        }))
        .expect("Plain string text wajib diterima");
        assert!(matches!(plain.drawings[0].text, Some(DrawingTextInput::Plain(ref s)) if s == "Key Level"));

        let rich: UpdateChartDrawingArgs = serde_json::from_value(json!({
            "id": "dw-1",
            "text": {
                "fontSize": 24,
                "bold": true,
                "italic": true,
                "hAlign": "center",
                "vAlign": "center",
                "color": "#38BDF8",
                "backgroundColor": "#0F172A",
                "backgroundOpacity": 0.6,
                "borderColor": "#38BDF8",
                "borderWidth": 1.5
            }
        }))
        .expect("Rich typography partial update wajib diterima");
        match rich.text {
            Some(DrawingTextInput::Rich(spec)) => {
                assert_eq!(spec.font_size, Some(24.0));
                assert_eq!(spec.bold, Some(true));
                assert_eq!(spec.italic, Some(true));
                assert_eq!(spec.h_align.as_deref(), Some("center"));
                assert_eq!(spec.v_align.as_deref(), Some("center"));
                assert_eq!(spec.background_color.as_deref(), Some("#0F172A"));
                assert_eq!(spec.background_opacity, Some(0.6));
                assert_eq!(spec.border_width, Some(1.5));
                assert!(spec.value.is_none());
            }
            other => panic!("Seharusnya Rich typography spec, dapat: {:?}", other),
        }

        let defs = all_tool_definitions();
        let upd_def = defs
            .iter()
            .find(|d| d.name == "update_chart_drawing")
            .expect("update_chart_drawing wajib terdaftar");
        let schema_str = serde_json::to_string(&upd_def.parameters).unwrap();
        for key in ["fontSize", "bold", "italic", "hAlign", "vAlign", "backgroundColor", "backgroundOpacity", "borderColor", "borderWidth"] {
            assert!(schema_str.contains(key), "Schema update_chart_drawing wajib memuat field '{}'", key);
        }
    }
}
