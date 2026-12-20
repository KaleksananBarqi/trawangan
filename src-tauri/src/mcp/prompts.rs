//! Katalog tunggal (*single source of truth*) 8 prompt alur kerja `trawangan`
//! untuk dipakai bersama oleh `Local MCP Bridge` (`rmcp`) dan `Rembug` (`/slash` commands).

/// Definisi satu prompt alur kerja bawaan.
#[derive(Debug, Clone)]
pub struct BuiltinPromptDef {
    pub mcp_name: &'static str,
    pub slash_slug: &'static str,
    pub description_jv: &'static str,
    pub description_id: &'static str,
    pub description_en: &'static str,
    pub auto_attach_snapshot: bool,
    pub prefers_mutations: bool,
    pub template: &'static str,
}

/// 8 slug built-in `Rembug Slash Command` yang dilindungi dari overwrite kustom.
pub const BUILTIN_SLASH_SLUGS: &[&str] = &[
    "analyze",
    "review-plan",
    "audit-strategy",
    "macro-risk",
    "review-pine",
    "visual-audit",
    "annotate",
    "build-plan",
];

pub fn is_builtin_slash_slug(slug: &str) -> bool {
    let clean = slug.trim().trim_start_matches('/').to_lowercase();
    BUILTIN_SLASH_SLUGS.contains(&clean.as_str())
}

/// Mengembalikan seluruh 8 prompt bawaan.
pub fn all_builtin_prompts() -> &'static [BuiltinPromptDef] {
    &[
        BuiltinPromptDef {
            mcp_name: "analyze_active_chart_setup",
            slash_slug: "analyze",
            description_jv: "Analisis struktur & setup chart aktif tanpa ngarang rega.",
            description_id: "Analisis teknikal terstruktur dari chart aktif tanpa mengarang harga.",
            description_en: "Structured technical analysis of the active chart without fabricated prices.",
            auto_attach_snapshot: false,
            prefers_mutations: false,
            template: "Baca konteks terminal lewat `get_terminal_context` dan ambil data candle untuk timeframe aktif (serta timeframe lebih tinggi untuk struktur) melalui `get_ohlcv_candles` atau `get_multi_timeframe_ohlcv`. Periksa indikator via `list_active_indicators` dan gambar kanvas via `list_chart_drawings`. Susun analisis objektif hanya berdasarkan angka yang terobservasi di data tool. Catatan tambahan pengguna: {{input}}",
        },
        BuiltinPromptDef {
            mcp_name: "review_active_trading_plan",
            slash_slug: "review-plan",
            description_jv: "Audit Active Trading Plan (entry, SL, TP, R-multiple & alert).",
            description_id: "Evaluasi Active Trading Plan (entry, SL, TP, R-multiple, dan alert) terhadap harga terbaru.",
            description_en: "Evaluate the Active Trading Plan (entry, SL, TP, R-multiple, and alerts) against latest price.",
            auto_attach_snapshot: false,
            prefers_mutations: false,
            template: "Periksa Trading Plan melalui `get_active_trading_plans` (dan `list_trading_plan_vault` jika historis). Bandingkan level Entry, Stop Loss, dan TP dengan candle terbaru via `get_ohlcv_candles`, lalu verifikasi cakupan alert lewat `list_price_alerts`. Catatan tambahan pengguna: {{input}}",
        },
        BuiltinPromptDef {
            mcp_name: "audit_pine_strategy_performance",
            slash_slug: "audit-strategy",
            description_jv: "Audit backtest strategi Pine aktif (PF, drawdown, win rate).",
            description_id: "Audit metrik backtest strategi Pine aktif (profit factor, drawdown, win rate, dan distribusi trade).",
            description_en: "Audit active Pine strategy backtest metrics (profit factor, drawdown, win rate, trade distribution).",
            auto_attach_snapshot: false,
            prefers_mutations: false,
            template: "Ambil laporan strategi menggunakan `get_pine_strategy_report` (dengan `includeTrades: true`) serta parameter indikator aktif lewat `list_active_indicators`. Evaluasi profit factor, max drawdown, win rate, sample size, dan risiko overfit. Catatan tambahan pengguna: {{input}}",
        },
        BuiltinPromptDef {
            mcp_name: "macro_event_risk_check",
            slash_slug: "macro-risk",
            description_jv: "Cek risiko event makro & funding/OI derivatif.",
            description_id: "Cek risiko event kalender makro dan kondisi funding/OI terhadap setup trading yang aktif.",
            description_en: "Check macro calendar event risk and derivatives funding/OI exposure against active setups.",
            auto_attach_snapshot: false,
            prefers_mutations: false,
            template: "Ambil kalender ekonomi via `list_macro_events` (scope: 'us_crypto'), periksa Open Interest & Funding Rate lewat `get_derivatives_telemetry`, dan tinjau eksposur setup aktif dari `get_active_trading_plans`. Catatan tambahan pengguna: {{input}}",
        },
        BuiltinPromptDef {
            mcp_name: "review_pine_script_code",
            slash_slug: "review-pine",
            description_jv: "Audit kode Pine Script v6 (repainting, lookahead, optimasi).",
            description_id: "Audit kode Pine Script v6 tersimpan untuk mendeteksi repainting, lookahead bias, dan peluang optimasi.",
            description_en: "Audit saved Pine Script v6 code for repainting, lookahead bias, and optimization opportunities.",
            auto_attach_snapshot: false,
            prefers_mutations: false,
            template: "Ambil daftar/source code skrip menggunakan `get_pine_script` dan bandingkan dengan laporan runtime dari `get_pine_strategy_report`. Periksa potensi repainting (`request.security` dengan `lookahead_on`), kebocoran bar masa depan, serta efisiensi loop. Catatan tambahan pengguna: {{input}}",
        },
        BuiltinPromptDef {
            mcp_name: "visual_chart_audit",
            slash_slug: "visual-audit",
            description_jv: "Audit visual candlestick & zona likuiditas nganggo snapshot PNG.",
            description_id: "Evaluasi struktur visual candlestick, zona likuiditas, dan Trade Plan menggunakan snapshot PNG chart aktif.",
            description_en: "Visual audit of candlestick structure, liquidity zones, and Trade Plan using a clean PNG chart snapshot.",
            auto_attach_snapshot: true,
            prefers_mutations: false,
            template: "Evaluasi struktur visual candlestick, area likuiditas, momentum, serta posisi level entry/SL/TP dari snapshot PNG chart aktif (mode clean) dipadukan dengan `get_terminal_context` dan `get_active_trading_plans`. Catatan tambahan pengguna: {{input}}",
        },
        BuiltinPromptDef {
            mcp_name: "annotate_market_structure",
            slash_slug: "annotate",
            description_jv: "Analisis multi-TF lalu coret struktur pasar nang kanvas.",
            description_id: "Analisis struktur multi-timeframe, coret struktur teknikal/SMC ke kanvas, lalu verifikasi hasilnya.",
            description_en: "Multi-timeframe analysis, draw market structure annotations onto the canvas, and verify visually.",
            auto_attach_snapshot: false,
            prefers_mutations: true,
            template: "1) Baca konteks aktif lewat `get_terminal_context`. 2) Ambil candle multi-timeframe lewat `get_multi_timeframe_ohlcv`. 3) Gambar level kunci dan struktur (OB/FVG `box`, garis `trendline`/`hline`, `fibretracement`, atau `text`) lewat `add_chart_drawings` dengan koordinat `{\"time\", \"price\"}` yang presisi dari OHLCV. 4) Jelaskan ringkasan anotasi dan invalidasi. Catatan tambahan pengguna: {{input}}",
        },
        BuiltinPromptDef {
            mcp_name: "build_and_plot_trade_plan",
            slash_slug: "build-plan",
            description_jv: "Riset end-to-end, susun Trade Plan nang kanvas & pasang alert.",
            description_id: "Susun analisis menyeluruh, proyeksikan Trade Plan ke kanvas, dan buat Price Alert entry/invalidation.",
            description_en: "End-to-end research, project a validated Trade Plan to the canvas, and create entry/invalidation alerts.",
            auto_attach_snapshot: false,
            prefers_mutations: true,
            template: "1) Baca OHLCV via `get_multi_timeframe_ohlcv`, derivatif via `get_derivatives_telemetry`, kalender makro via `list_macro_events`, dan gambar yang ada via `list_chart_drawings`. 2) Tentukan setup hanya jika R:R objektif memadai; proyeksikan ke kanvas & Tab Plan lewat `create_trading_plan` (saveToVault: false). 3) Pasang Price Alert pada area entry utama dan invalidasi lewat `create_price_alert`. Catatan tambahan pengguna: {{input}}",
        },
    ]
}
