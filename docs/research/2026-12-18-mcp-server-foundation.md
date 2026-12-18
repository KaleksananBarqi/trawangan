# Riset Pondasi Dukungan Model Context Protocol (MCP) di `trawangan`

**Tanggal:** 2026-12-18  
**Status:** Riset Arsitektur & Desain Pondasi (Tindak Lanjut [Issue #239](https://github.com/KaleksananBarqi/trawangan/issues/239))  
**Target Repositori:** `KaleksananBarqi/trawangan` (`v0.72.0`)  

**Sumber Primer yang Diverifikasi:**
1. **Basis Kode & Dokumen Internal `trawangan`:**
   - [src-tauri/Cargo.toml](file:///home/arthex1204/Koding/trawangan/src-tauri/Cargo.toml), [src-tauri/src/main.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/main.rs), [src-tauri/src/lib.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/lib.rs)
   - [src-tauri/src/bridge.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/bridge.rs), [src-tauri/src/commands.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/commands.rs), [src-tauri/src/market.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/market.rs)
   - [src-tauri/src/db/mod.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/db/mod.rs), [migrations.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/db/migrations.rs), [candles.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/db/candles.rs), [workspaces.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/db/workspaces.rs), [drawings.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/db/drawings.rs), [trading_plans.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/db/trading_plans.rs), [alerts.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/db/alerts.rs), [watchlists.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/db/watchlists.rs), [providers.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/db/providers.rs), [scripts.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/db/scripts.rs), [preferences.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/db/preferences.rs)
   - [src-tauri/src/broker_bridge/mod.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/broker_bridge/mod.rs), [src-tauri/src/broker_bridge/mt5.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/broker_bridge/mt5.rs)
   - [src/lib/types/market.ts](file:///home/arthex1204/Koding/trawangan/src/lib/types/market.ts), [activeInstrumentContext.ts](file:///home/arthex1204/Koding/trawangan/src/lib/services/activeInstrumentContext.ts), [workspaceSession.ts](file:///home/arthex1204/Koding/trawangan/src/lib/services/workspaceSession.ts), [chartSessionController.ts](file:///home/arthex1204/Koding/trawangan/src/lib/services/chartSessionController.ts), [chartStudyManager.ts](file:///home/arthex1204/Koding/trawangan/src/lib/services/chartStudyManager.ts), [chartDrawingController.ts](file:///home/arthex1204/Koding/trawangan/src/lib/services/chartDrawingController.ts), [tradingPlanLifecycle.ts](file:///home/arthex1204/Koding/trawangan/src/lib/services/tradingPlanLifecycle.ts), [planParserService.ts](file:///home/arthex1204/Koding/trawangan/src/lib/services/planParserService.ts), [alertService.ts](file:///home/arthex1204/Koding/trawangan/src/lib/services/alertService.ts), [src/lib/services/market/index.ts](file:///home/arthex1204/Koding/trawangan/src/lib/services/market/index.ts), [src/lib/services/persistence/types.ts](file:///home/arthex1204/Koding/trawangan/src/lib/services/persistence/types.ts), [src/routes/+page.svelte](file:///home/arthex1204/Koding/trawangan/src/routes/+page.svelte)
   - [GLOSSARY.md](file:///home/arthex1204/Koding/trawangan/GLOSSARY.md), [ADR-0003](file:///home/arthex1204/Koding/trawangan/docs/adr/0003-core-architecture-and-lightweight-guardrails.md), [ADR-0007](file:///home/arthex1204/Koding/trawangan/docs/adr/0007-unified-object-tree-and-browser-deep-link-bridge.md), [ADR-0025](file:///home/arthex1204/Koding/trawangan/docs/adr/0025-normalized-sqlite-persistence-and-typed-seam.md), [ADR-0027](file:///home/arthex1204/Koding/trawangan/docs/adr/0027-drawing-scope-and-unified-active-plan-ownership.md), [ADR-0031](file:///home/arthex1204/Koding/trawangan/docs/adr/0031-opt-in-execution-bridge-and-decoupled-manual-order-ticket.md)
2. **Spesifikasi Resmi Model Context Protocol (MCP):**
   - [MCP Specification 2026-07-28 (Latest)](https://modelcontextprotocol.io/specification/2026-07-28/index.md) & [Key Changes 2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28/changelog.md)
   - [MCP Discovery (`server/discover`)](https://modelcontextprotocol.io/specification/2026-07-28/server/discover.md)
   - [MCP Streamable HTTP Transport](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http.md)
   - [MCP stdio Transport](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/stdio.md)
   - [MCP Subscriptions (`subscriptions/listen`)](https://modelcontextprotocol.io/specification/2026-07-28/basic/patterns/subscriptions.md)
   - [MCP Resources](https://modelcontextprotocol.io/specification/2026-07-28/server/resources.md), [MCP Tools](https://modelcontextprotocol.io/specification/2026-07-28/server/tools.md), [MCP Prompts](https://modelcontextprotocol.io/specification/2026-07-28/server/prompts.md)
   - [MCP Specification 2025-11-25 (Previous Session-Based Revision)](https://modelcontextprotocol.io/specification/2025-11-25/index.md)
3. **Official Rust MCP SDK (`rmcp`):**
   - [crates.io/crates/rmcp](https://crates.io/crates/rmcp) (`v3.16.0`) & [github.com/modelcontextprotocol/rust-sdk](https://github.com/modelcontextprotocol/rust-sdk)
   - [crates/rmcp/Cargo.toml](https://raw.githubusercontent.com/modelcontextprotocol/rust-sdk/main/crates/rmcp/Cargo.toml), [crates/rmcp/src/model.rs](https://raw.githubusercontent.com/modelcontextprotocol/rust-sdk/main/crates/rmcp/src/model.rs), [crates/rmcp/src/model/tool.rs](https://raw.githubusercontent.com/modelcontextprotocol/rust-sdk/main/crates/rmcp/src/model/tool.rs), [crates/rmcp/src/transport/streamable_http_server/tower.rs](https://raw.githubusercontent.com/modelcontextprotocol/rust-sdk/main/crates/rmcp/src/transport/streamable_http_server/tower.rs)
   - Contoh resmi `rmcp`: [counter_streamhttp.rs](https://raw.githubusercontent.com/modelcontextprotocol/rust-sdk/main/examples/servers/src/counter_streamhttp.rs), [counter_stdio.rs](https://raw.githubusercontent.com/modelcontextprotocol/rust-sdk/main/examples/servers/src/counter_stdio.rs), [subscriptions_streamhttp.rs](https://raw.githubusercontent.com/modelcontextprotocol/rust-sdk/main/examples/servers/src/subscriptions_streamhttp.rs)

---

## 1. Ringkasan Eksekutif

[GitHub Issue #239](https://github.com/KaleksananBarqi/trawangan/issues/239) mengusulkan penyediaan antarmuka **Model Context Protocol (MCP)** lokal yang bersifat *opt-in* agar AI agent atau sistem eksternal dapat membaca data pasar (OHLCV), kondisi chart aktif, indikator, daftar alert, serta Trade Plan dari `trawangan` tanpa paywall dan tanpa telemetri.

Hasil audit internal dan riset spesifikasi MCP menghasilkan **lima kesimpulan arsitektural kunci**:

1. **Pola Transport Hibrida Wajib untuk Aplikasi Desktop Tauri:**  
   MCP server utama **harus berjalan *embedded* di dalam proses Rust Tauri** menggunakan **Streamable HTTP** (`127.0.0.1:<port>/mcp`), dipasangkan dengan **binary pendamping tipis (`trawangan-mcp`)** sebagai proxy `stdio`-ke-HTTP untuk klien yang mewajibkan *subprocess spawning* (seperti Claude Desktop atau Cursor). Alasan teknis utamanya adalah `trawangan` memakai `tauri_plugin_single_instance` ([lib.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/lib.rs#L18)) dan kompilasi `#![cfg_attr(..., windows_subsystem = "windows")]` ([main.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/main.rs#L2)) yang memutus konsol `stdin`/`stdout` pada rilis Windows.
2. **Realitas Terbelahnya Sumber Kebenaran State (Rust SQLite vs Frontend Svelte/Worker):**  
   Di `trawangan`, SQLite lokal ([src-tauri/src/db/](file:///home/arthex1204/Koding/trawangan/src-tauri/src/db/mod.rs)) **tidak menyimpan seluruh state live**. Simbol/timeframe aktif (`ActiveInstrumentContext`), indikator native WebGL2 (`@luxalgo/vela`), hasil kalkulasi skrip Pine di Dedicated Web Worker (`@luxalgo/vela-pinets`), gambar yang belum di-*flush* (`ChartDrawingController`), serta sebagian besar adapter feed bursa (Bybit, Bitunix, Hyperliquid, Coinbase, Indodax, Yahoo, Macro Index) hidup di **Frontend TypeScript/Svelte**. Karena itu, MCP server Rust membutuhkan **State Snapshot Mirror & Request-Reply IPC Bridge** ke frontend untuk membaca konteks chart live.
3. **Kesesuaian Spesifikasi MCP `2026-07-28` & Kompatibilitas Mundur `2025-11-25` via `rmcp 3.16.0`:**  
   Spesifikasi terbaru MCP (`2026-07-28`) mengubah arsitektur menjadi *stateless* tanpa `initialize` handshake dan `Mcp-Session-Id`, serta mengganti `resources/subscribe` dengan `subscriptions/listen`. Untungnya, crate resmi **`rmcp` v`3.16.0`** mendukung **keduanya** (`ProtocolVersion::V_2026_07_28` dan `ProtocolVersion::V_2025_11_25` dengan `legacy_session_mode`), sehingga `trawangan` dapat patuh pada spesifikasi terbaru sekaligus tetap kompatibel dengan klien AI yang masih memakai sesi `2025-11-25`.
4. **Isolasi Keamanan Tegas dari `bridge.rs` (`47831`) dan `Opt-In Execution Bridge` (`ADR-0031`):**  
   Listener loopback yang sudah ada di [bridge.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/bridge.rs#L150) sengaja memasang `Access-Control-Allow-Origin: *` tanpa autentikasi untuk userscript browser. Endpoint MCP **tidak boleh** berbagi listener tersebut; server MCP wajib berjalan di port terpisah dengan validasi `Host` loopback, penolakan ketat `Origin` browser (`HTTP 403 Forbidden`, memanggil `.enforce_origin_validation()` di `rmcp`), Bearer Token lokal, serta **pelarangan total eksekusi order broker** agar tetap patuh pada [ADR-0031](file:///home/arthex1204/Koding/trawangan/docs/adr/0031-opt-in-execution-bridge-and-decoupled-manual-order-ticket.md).
5. **Trade-Off Anggaran Sumber Daya (`ADR-0003`):**  
   [ADR-0003](file:///home/arthex1204/Koding/trawangan/docs/adr/0003-core-architecture-and-lightweight-guardrails.md#L56-L75) menetapkan batas ukuran biner installer maksimal **20 MB** dan aturan audit dependensi **< 150 KB** per penambahan library. Menambahkan `rmcp` + `axum` + `schemars` hampir pasti melampaui ambang 150 KB; oleh sebab itu integrasi harus mengaktifkan fitur minimal (`default-features = false`), menjaga fitur **Default OFF** (*zero runtime overhead* saat nonaktif), dan mengukur selisih ukuran biner release sebelum merge.

---

## 2. Audit Internal Codebase `trawangan`

### 2.1 Stack Rust Tauri & Pola Loopback yang Sudah Ada

Berdasarkan [src-tauri/Cargo.toml](file:///home/arthex1204/Koding/trawangan/src-tauri/Cargo.toml) dan [src-tauri/src/lib.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/lib.rs):
- **Runtime & Dependensi Inti:** Tauri v`2`, `tokio` v`1` (`features = ["full"]`), `serde` v`1`, `serde_json` v`1`, `rusqlite` v`0.32` (`bundled`), `reqwest` v`0.12` (`json`), `sha2` v`0.10`, `base64` v`0.22`, `chrono` v`0.4`. Profil rilis memakai `lto = true`, `opt-level = 3`, `panic = "abort"`, `strip = true`.
- **Single-Instance Guard:** [lib.rs:18-26](file:///home/arthex1204/Koding/trawangan/src-tauri/src/lib.rs#L18-L26) menginisialisasi `tauri_plugin_single_instance` yang langsung memfokuskan jendela utama saat proses kedua diluncurkan.
- **Sub-sistem Loopback Existing #1 — TradingView Bridge (`127.0.0.1:47831`):**  
  Meskipun [ADR-0007](file:///home/arthex1204/Koding/trawangan/docs/adr/0007-unified-object-tree-and-browser-deep-link-bridge.md) mencatat penghentian `trawangan://` deep-link dan Tampermonkey lama pada Spec `#164`/`#169`, implementasi loopback baru ditambahkan pada November 2026 di [src-tauri/src/bridge.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/bridge.rs#L7-L258). Listener ini memakai `tokio::net::TcpListener` mentah pada `127.0.0.1:47831` untuk `GET /ping` dan `GET /open`, mengembalikan header `Access-Control-Allow-Origin: *`, lalu meneruskan event `"tradingview-bridge-open"` ke Svelte ([src/routes/+page.svelte:766](file:///home/arthex1204/Koding/trawangan/src/routes/+page.svelte#L766)). **Catatan keamanan:** CORS `*` pada port `47831` tidak aman jika dipakai ulang untuk MCP karena mengizinkan situs web sembarangan membaca data lokal pengguna.
- **Sub-sistem Loopback Existing #2 — Local MT5 Socket Bridge (`127.0.0.1:15555`):**  
  Diimplementasikan pada [src-tauri/src/broker_bridge/mt5.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/broker_bridge/mt5.rs#L26-L59) dengan `Mt5BridgeState`, validasi token lokal (`expected_token`), serta mekanisme antrean perintah + *oneshot channel* (`pending_acks`, `pending_rates`). Pola *oneshot request-reply* ini menjadi referensi internal yang sangat relevan untuk menjembatani panggilan MCP Rust ke state Svelte frontend.

### 2.2 Peta Data: SQLite (Rust) vs Live Runtime State (Svelte / Web Worker)

Basis data SQLite lokal (`trawangan.db`) diinisialisasi dengan `PRAGMA foreign_keys = ON` dan `PRAGMA journal_mode = WAL` pada `CURRENT_SCHEMA_VERSION = 5` ([src-tauri/src/db/mod.rs:48-55](file:///home/arthex1204/Koding/trawangan/src-tauri/src/db/mod.rs#L48-L55), [migrations.rs:5](file:///home/arthex1204/Koding/trawangan/src-tauri/src/db/migrations.rs#L5)). Mode `WAL` memungkinkan pembacaan konkurensi yang aman oleh MCP handler tanpa memblokir transaksi tulis utama.

Namun, audit terhadap layanan frontend menunjukkan pembagian lokasi data sebagai berikut:

| Domain Data | Lokasi di SQLite (Rust) | Lokasi Live / Sumber Otoritatif Sebenarnya | Implikasi untuk MCP Server |
| :--- | :--- | :--- | :--- |
| **OHLCV Candles** | Tabel `candles` ([candles.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/db/candles.rs)) hanya cache untuk TF `>= 1m`; TF sub-menit dilewati ([commands.rs:43-52](file:///home/arthex1204/Koding/trawangan/src-tauri/src/commands.rs#L43-L52)). | Fetcher native Rust hanya ada untuk **Binance Spot** ([market.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/market.rs)), **Dukascopy**, dan **MT5**. Provider **Bybit, Bitunix, Hyperliquid, Coinbase, Indodax, Yahoo, Macro Index** ada di adapter TypeScript ([src/lib/services/market/adapters/](file:///home/arthex1204/Koding/trawangan/src/lib/services/market/adapters)). | Rust tidak bisa membaca OHLCV live semua bursa hanya dari `market.rs` tanpa *bridge* ke `MarketFeedService` frontend atau memindahkan adapter ke Rust. |
| **Active Chart & Cell State** | Tabel `workspaces` menyimpan `SavedWorkspace` v2 ([workspaces.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/db/workspaces.rs)). | State aktif real-time (`symbol`, `providerId`, `timeframe`, sel aktif, `visibleRange`) dipegang oleh [`ActiveInstrumentContext`](file:///home/arthex1204/Koding/trawangan/src/lib/services/activeInstrumentContext.ts) & [`WorkspaceSession`](file:///home/arthex1204/Koding/trawangan/src/lib/services/workspaceSession.ts). | SQLite hanya berisi snapshot tersimpan terakhir (atau tertunda jika auto-save mati). Live state harus disinkronkan dari Svelte ke Rust. |
| **Indikator & Strategy Telemetry** | Tabel `scripts` ([scripts.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/db/scripts.rs)) hanya menyimpan source code Pine kustom; `workspaces.layout_json` menyimpan daftar config indikator. | Kalkulasi 76 indikator native berjalan di main thread `@luxalgo/vela`, sedangkan Pine Script & `StrategyBacktestReport` berjalan di Dedicated Web Worker `@luxalgo/vela-pinets` ([chartStudyManager.ts](file:///home/arthex1204/Koding/trawangan/src/lib/services/chartStudyManager.ts), [chartSessionController.ts](file:///home/arthex1204/Koding/trawangan/src/lib/services/chartSessionController.ts)). | Rust tidak menjalankan JS/Web Worker; untuk membaca nilai indikator terbaru atau hasil backtest strategi, frontend harus mem-publish ringkasannya ke state bridge Rust. |
| **Drawings & Active Trade Plan** | Tabel `drawings` berkolom `(workspace_id, provider_id, symbol, timeframe)` menyimpan geometri gambar + envelope `_trawangan_meta` ([drawings.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/db/drawings.rs), [ADR-0027](file:///home/arthex1204/Koding/trawangan/docs/adr/0027-drawing-scope-and-unified-active-plan-ownership.md)). | [`ChartDrawingController`](file:///home/arthex1204/Koding/trawangan/src/lib/services/chartDrawingController.ts) & [`TradingPlanLifecycle`](file:///home/arthex1204/Koding/trawangan/src/lib/services/tradingPlanLifecycle.ts) memegang state mutasi kanvas sebelum *debounce flush* ke SQLite. | Sumber otoritatif Active Trade Plan adalah `_trawangan_meta` + memori `TradingPlanLifecycle`, **bukan** tabel `trading_plans` (arsip Vault). |
| **Trade Plan Vault (Arsip)** | Tabel `trading_plans` (maksimal 200 baris, [trading_plans.rs:5](file:///home/arthex1204/Koding/trawangan/src-tauri/src/db/trading_plans.rs#L5)). | Ditulis saat plan diterapkan/diedit eksplisit ([ADR-0027](file:///home/arthex1204/Koding/trawangan/docs/adr/0027-drawing-scope-and-unified-active-plan-ownership.md)). | Dapat dibaca langsung dari SQLite Rust sebagai riwayat plan historis. |
| **Price Alerts & Trendline Alerts** | Tabel `price_alerts` ([alerts.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/db/alerts.rs)) lengkap dengan `plan_id`, `plan_role`, `alert_kind`, `drawing_id`, `geometry_json`. | Evaluasi pemicu & update status dijalankan [`AlertService`](file:///home/arthex1204/Koding/trawangan/src/lib/services/alertService.ts) lalu ditulis batch via `replace_price_alerts`. | Dapat dibaca langsung dari SQLite Rust; notifikasi trigger real-time berasal dari `AlertService`. |
| **Watchlists & Preferences** | Tabel relasional `watchlists` + `watchlist_items` ([watchlists.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/db/watchlists.rs)) dan `app_preferences` ([preferences.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/db/preferences.rs)). | Dihidrasi saat startup ke memori UI ([persistence/types.ts](file:///home/arthex1204/Koding/trawangan/src/lib/services/persistence/types.ts)). | Dapat dibaca langsung dari SQLite Rust (kecuali filter sensitif pada `app_settings` seperti token Telegram/Discord!). |

### 2.3 Batasan Arsitektur & Domain Guardrails (`GLOSSARY.md` & ADR)

Berdasarkan [GLOSSARY.md](file:///home/arthex1204/Koding/trawangan/GLOSSARY.md), [ADR-0003](file:///home/arthex1204/Koding/trawangan/docs/adr/0003-core-architecture-and-lightweight-guardrails.md), dan [ADR-0031](file:///home/arthex1204/Koding/trawangan/docs/adr/0031-opt-in-execution-bridge-and-decoupled-manual-order-ticket.md), integrasi MCP wajib menaati batasan berikut:
1. **Charting-First & Zero-Paywall Parity:** Fitur MCP tidak boleh mensyaratkan akun cloud, langganan berbayar, atau mengirim telemetri keluar.
2. **Local-Only & Opt-In:** MCP server harus nonaktif secara bawaan (`mcpServerEnabled: false` di `app_settings`) dan hanya mendengarkan alamat loopback lokal.
3. **Pemisahan Mutlak dari Eksekusi Broker (`Opt-In Execution Bridge`):** Sesuai `ADR-0031`, `Trading Plan Lifecycle` terpisah tegas dari `Manual Order Ticket`. **MCP tidak boleh mengekspos tool untuk menempatkan, mengubah, atau menutup order broker** (Binance, Bitunix, MT5), maupun membaca kredensial API terenkripsi di `broker_bridge`.

---

## 3. Riset Primary Sources Eksternal: Spesifikasi MCP & Ekosistem Rust (`rmcp`)

### 3.1 Evolusi Spesifikasi Resmi MCP (`2025-11-25` vs `2026-07-28`)

Berdasarkan [MCP Specification 2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28/index.md) dan [Changelog 2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28/changelog.md), spesifikasi MCP menggunakan penomoran versi berbasis tanggal (`YYYY-MM-DD`) di atas **JSON-RPC 2.0 (UTF-8)**. Revisi `2026-07-28` membawa perubahan struktural besar dibanding [2025-11-25](https://modelcontextprotocol.io/specification/2025-11-25/index.md):

| Aspek Protokol | Revisi `2025-11-25` (Session-Based) | Revisi `2026-07-28` (Latest — Stateless) | Sumber Primer |
| :--- | :--- | :--- | :--- |
| **Lifecycle & Sesi** | Memakai handshake `initialize` + `notifications/initialized`; Streamable HTTP memakai header `Mcp-Session-Id`. | **Stateless total:** handshake `initialize` dan `Mcp-Session-Id` dihapus. Setiap request membawa metadata di `_meta` (`io.modelcontextprotocol/protocolVersion`, `clientCapabilities`, `clientInfo`). | [changelog.md](https://modelcontextprotocol.io/specification/2026-07-28/changelog.md) |
| **Discovery** | Capabilities dinegosiasikan saat `initialize`. | Server **WAJIB** mengimplementasikan RPC `server/discover` untuk mengiklankan `supportedVersions`, `capabilities`, dan `serverInfo`. | [discover.md](https://modelcontextprotocol.io/specification/2026-07-28/server/discover.md) |
| **Subscriptions & Push** | HTTP GET SSE stream + `resources/subscribe` / `unsubscribe`. | Digantikan oleh **`subscriptions/listen`** (POST-response SSE stream berumur panjang dengan filter `toolsListChanged`, `promptsListChanged`, `resourcesListChanged`, `resourceSubscriptions`) dengan korelasi `io.modelcontextprotocol/subscriptionId`. | [subscriptions.md](https://modelcontextprotocol.io/specification/2026-07-28/basic/patterns/subscriptions.md) |
| **Interaksi Server -> Client** | Server mengirim JSON-RPC request (`elicitation/create`, `sampling/createMessage`) melalui SSE stream. | Digantikan pola **Multi Round-Trip Requests (MRTR)**: server mengembalikan `InputRequiredResult` (`resultType: "input_required"`) dan klien mengirim `inputResponses` pada retry request. | [tools.md](https://modelcontextprotocol.io/specification/2026-07-28/server/tools.md), [streamable-http.md](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http.md) |
| **Header HTTP Wajib** | `MCP-Protocol-Version` (mulai `2025-06-18`), `Mcp-Session-Id`. | `MCP-Protocol-Version`, **`Mcp-Method`**, dan **`Mcp-Name`** (untuk `tools/call`, `resources/read`, `prompts/get`) wajib ada & cocok dengan payload (mismatch -> `400 Bad Request` / error `-32020` `HeaderMismatch`). | [streamable-http.md](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http.md) |
| **Caching & Error** | Resource not found memakai `-32002`. | Menambahkan `ttlMs` & `cacheScope` (`"public"`/`"private"`) pada `CacheableResult`; resource not found memakai `-32602` (`Invalid Params`); `resultType: "complete"` wajib pada semua hasil standar. | [changelog.md](https://modelcontextprotocol.io/specification/2026-07-28/changelog.md), [resources.md](https://modelcontextprotocol.io/specification/2026-07-28/server/resources.md) |
| **Fitur Deprecated** | HTTP+SSE (`2024-11-05`) deprecated sejak `2025-03-26`. | Roots, Sampling, Logging (`logging/setLevel`), serta HTTP+SSE (`2024-11-05`) berstatus **Deprecated**. Log standar diarahkan ke `stderr` (stdio) atau OpenTelemetry. | [changelog.md](https://modelcontextprotocol.io/specification/2026-07-28/changelog.md) |

### 3.2 Primitif Inti MCP & Relevansinya bagi `trawangan`

1. **Resources (*Application-Driven*)** ([resources.md](https://modelcontextprotocol.io/specification/2026-07-28/server/resources.md)):
   - Diekspos melalui `resources/list`, `resources/templates/list` (format [RFC 6570](https://datatracker.ietf.org/doc/html/rfc6570)), dan `resources/read`.
   - Mendukung skema URI kustom yang valid menurut RFC 3986 (misal `trawangan://...`), konten teks (`application/json`, `text/plain`) maupun biner base64 (`image/png` untuk snapshot chart), serta `annotations` (`audience`, `priority`, `lastModified`).
   - Cocok untuk state pasif yang berubah sesuai konteks user: simbol aktif, posisi OHLCV terbaru, daftar alert, watchlist, dan definisi Trade Plan.
2. **Tools (*Model-Controlled*)** ([tools.md](https://modelcontextprotocol.io/specification/2026-07-28/server/tools.md)):
   - Diekspos via `tools/list` (urutan deterministik dianjurkan demi prompt cache LLM) dan dipanggil via `tools/call`.
   - Mendukung `inputSchema` dan `outputSchema` berbasis **JSON Schema 2020-12**, serta `structuredContent` (disertai `TextContent` JSON ter-serialisasi untuk kompatibilitas mundur).
   - Memiliki **`ToolAnnotations`** ([model/tool.rs:54-92](https://raw.githubusercontent.com/modelcontextprotocol/rust-sdk/main/crates/rmcp/src/model/tool.rs)):
     - `readOnlyHint` (`bool`, default `false`): menandakan tool hanya membaca dan tidak memodifikasi lingkungan.
     - `destructiveHint` (`bool`, default `true` saat `readOnlyHint: false`): menandakan potensi perubahan destruktif vs aditif (`false`).
     - `idempotentHint` (`bool`, default `false`): aman diulang dengan argumen identik.
     - `openWorldHint` (`bool`, default `true`): `false` untuk domain tertutup lokal (`trawangan` state/SQLite), `true` untuk tool yang memicu fetch jaringan eksternal ke API bursa.
   - **Peringatan Spesifikasi:** Semua field `ToolAnnotations` bersifat **hint tidak tepercaya** bagi klien; server tetap **wajib** menegakkan kontrol akses, validasi input, dan konfirmasi manusia di sisi aplikasi.
   - Memisahkan **Protocol Errors** (JSON-RPC `error`, mis. `-32602` parameter tidak valid) dari **Tool Execution Errors** (`result.isError: true` dengan pesan yang bisa diperbaiki oleh LLM).
3. **Prompts (*User-Controlled*)** ([prompts.md](https://modelcontextprotocol.io/specification/2026-07-28/server/prompts.md)):
   - Diekspos via `prompts/list` dan `prompts/get` untuk alur kerja yang dipilih eksplisit oleh pengguna (misal slash-command di chat AI untuk mengevaluasi konfluensi setup chart aktif atau melakukan post-mortem Trade Plan).

### 3.3 Transport & Keamanan Lokal (`Streamable HTTP` vs `stdio`)

1. **Streamable HTTP** ([streamable-http.md](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http.md)):
   - Satu endpoint HTTP POST (misal `http://127.0.0.1:47840/mcp`) dengan header `Accept: application/json, text/event-stream`.
   - Server dapat menjawab `application/json` (untuk query cepat seperti OHLCV atau daftar alert) atau `text/event-stream` (untuk progres/streaming `subscriptions/listen` disertai SSE keep-alive `:\r\n`).
   - **Persyaratan Keamanan Wajib untuk Server Lokal** (mitigasi DNS rebinding):
     1. **WAJIB** memvalidasi header `Origin` pada setiap koneksi masuk; jika `Origin` ada dan tidak valid, **WAJIB** mengembalikan `HTTP 403 Forbidden`.
     2. **SEBAIKNYA** bind secara eksklusif ke `127.0.0.1` (bukan `0.0.0.0`).
     3. **SEBAIKNYA** menerapkan autentikasi lokal (misal `Authorization: Bearer <local_token>`).
2. **stdio Transport** ([stdio.md](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/stdio.md)):
   - Klien meluncurkan proses anak; pesan JSON-RPC dipisahkan newline (`\n`) via `stdin`/`stdout` (dilarang ada *embedded newline* atau output log non-JSON di `stdout`; seluruh log harus ke `stderr`).
   - Pada `2026-07-28`, klien modern melakukan probe `server/discover` di `stdio` sebelum jatuh ke fallback `initialize` jika berhadapan dengan server `2025-11-25` atau lebih lama.

### 3.4 Evaluasi Official Rust SDK (`rmcp` v`3.16.0`)

Hasil inspeksi langsung terhadap [crates.io/crates/rmcp](https://crates.io/crates/rmcp) dan [crates/rmcp/Cargo.toml](https://raw.githubusercontent.com/modelcontextprotocol/rust-sdk/main/crates/rmcp/Cargo.toml):

- **Versi & Kompatibilitas Toolchain:** `rmcp` v`3.16.0` memakai Rust Edition `2024` dan mensyaratkan `rust-version = "1.88"`. Lingkungan pengembangan `trawangan` saat ini memiliki `rustc 1.99.1` / `cargo 1.99.1` sehingga memenuhi syarat MSRV dan Cargo dapat mengompilasi dependensi `edition = "2024"` dari crate `edition = "2021"` ([src-tauri/Cargo.toml](file:///home/arthex1204/Koding/trawangan/src-tauri/Cargo.toml)).
- **Keselarasan Runtime:** `rmcp` dibangun di atas `tokio = "1"`, `serde = "1.0"`, `serde_json = "1.0"`, dan `schemars = "1.0"`, yang cocok dengan stack `tokio = "1"` dan `serde = "1"` milik `trawangan`. (Catatan minor: `rmcp` menarik `sha2 = "0.11"` dan `base64 = "0.23"` bila fitur `auth`/`base64`/`skill-digest` diaktifkan, sedikit lebih baru dari `sha2 = "0.10"` dan `base64 = "0.22"` di `trawangan`, sehingga perlu menonaktifkan default features agar tidak menggandakan crate yang tidak perlu).
- **Dukungan Protokol Ganda (`2026-07-28` & `2025-11-25`):** Di [model.rs:168-232](https://raw.githubusercontent.com/modelcontextprotocol/rust-sdk/main/crates/rmcp/src/model.rs), `ProtocolVersion` mendukung `V_2026_07_28`, `V_2025_11_25` (`LATEST_WITH_INITIALIZE`), `V_2025_06_18`, `V_2025_03_26`, dan `V_2024_11_05`. Ini krusial karena ekosistem klien MCP (Claude Desktop, Cursor, IDE lain) masih dalam masa transisi antara `2025-11-25` (`legacy_session_mode: true`) dan `2026-07-28` (stateless).
- **Integrasi Axum & Temuan Penting Konfigurasi Keamanan `rmcp`:**  
  `StreamableHttpService` ([tower.rs:1513](https://raw.githubusercontent.com/modelcontextprotocol/rust-sdk/main/crates/rmcp/src/transport/streamable_http_server/tower.rs)) mengimplementasikan `tower_service::Service`, sehingga dapat dipasang langsung ke `axum::Router::new().route_service("/mcp", service)`.  
  Namun, audit [tower.rs:245-387](https://raw.githubusercontent.com/modelcontextprotocol/rust-sdk/main/crates/rmcp/src/transport/streamable_http_server/tower.rs) menemukan **jebakan default**:
  - `allowed_hosts` default ke `["localhost", "127.0.0.1", "::1"]` (**aman**).
  - `allowed_origins` default ke `vec![]` dengan `validate_empty_origin_allowlist = false` (**validasi Origin NONAKTIF secara default** demi kompatibilitas mundur!). Implementasi `trawangan` **WAJIB** memanggil `.enforce_origin_validation()` pada `StreamableHttpServerConfig` agar setiap request HTTP yang membawa header `Origin` browser ditolak dengan `403 Forbidden`, sementara klien CLI/agent lokal tanpa `Origin` tetap lolos.

---

## 4. Sintesis Desain Pondasi MCP untuk `trawangan`

### 4.1 Pilihan Arsitektur: Embedded Loopback Server + Thin `stdio` Proxy Binary

Ada tiga opsi arsitektur yang dievaluasi:
1. **Opsi A — Standalone Binary Terpisah Membaca SQLite Langsung:** Gagal mengakses live chart state (`ActiveInstrumentContext`), indikator native Vela, hasil Pine Script Web Worker, dan adapter bursa TypeScript; juga berisiko bentrok state dengan aplikasi GUI yang sedang berjalan.
2. **Opsi B — Subcommand `--mcp-stdio` di Binary GUI Utama (`trawangan`):** Tidak andal di Windows karena `#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]` di [src-tauri/src/main.rs:2](file:///home/arthex1204/Koding/trawangan/src-tauri/src/main.rs#L2) tidak melampirkan `stdin`/`stdout`, serta menanggung biaya startup binary GUI & `tauri_plugin_single_instance`.
3. **Opsi C (Direkomendasikan) — Embedded Streamable HTTP Server di Tauri Rust + Thin `stdio`-to-HTTP Proxy Binary (`trawangan-mcp`):**
   - **Di dalam proses Tauri (`src-tauri/src/mcp/`):** Ketika user mengaktifkan MCP di Settings (Default OFF), Rust men-spawn router `axum` + `rmcp::StreamableHttpService` pada `127.0.0.1:<port>` (port default misal `47840`, fallback ephemeral jika bentrok), dilindungi validasi `Host`, `.enforce_origin_validation()`, dan `Bearer Token` acak 256-bit.
   - **Akses Data Lintas Lapisan (Hybrid Data Plane):**
     - *Fast-Path SQLite (Rust langsung):* membaca `price_alerts`, `trading_plans` (Vault), `watchlists`, `providers`, `scripts`, dan cache `candles`.
     - *Live-Path Frontend State Bridge (Rust <-> Svelte IPC):* Frontend secara periodik/reaktif menyinkronkan ringkasan state ringkas (`McpLiveSnapshot` berisi active cell, symbol, providerId, timeframe, daftar indikator aktif & metadata, active plans) ke Rust `McpState` via Tauri command `sync_mcp_live_state`; sedangkan operasi on-demand (seperti *fetch OHLCV bursa TypeScript* atau *evaluasi/ekstrak data indikator Vela/Pine terbaru* atau *capture snapshot PNG*) dipanggil via pola **event + oneshot correlation ID** (`mcp-frontend-request` -> Svelte `invoke("resolve_mcp_frontend_response", { reqId, payload })`), meniru pola `pending_acks` di [mt5.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/broker_bridge/mt5.rs#L44).
   - **Pendamping `trawangan-mcp` (Binari Kecil `stdio`):** Binari Rust murni (tanpa Tauri/WebKitGTK, ukuran sangat kecil) yang membaca file penemuan lokal (`<app_data_dir>/mcp-runtime.json` berisi `port`, `pid`, dan `token`) lalu mem-proxy JSON-RPC `stdin`/`stdout` ke endpoint Streamable HTTP `http://127.0.0.1:<port>/mcp`. Jika aplikasi GUI `trawangan` sedang tutup, proxy mengembalikan error terstruktur yang ramah LLM (*"trawangan desktop app is not running; please launch trawangan and enable Local MCP Server"*).

```mermaid
flowchart LR
    subgraph External["External AI Agents & Clients"]
        C1["Claude Desktop / Cursor (stdio)"]
        C2["Custom Agent / Bot (Streamable HTTP)"]
    end

    subgraph Proxy["Standalone Binary: trawangan-mcp"]
        P1["stdio JSON-RPC <-> Streamable HTTP Client"]
    end

    subgraph TauriCore["trawangan Desktop (Rust Core)"]
        Auth["Security Middleware (127.0.0.1 + Origin 403 + Bearer Auth)"]
        RMCP["rmcp ServerHandler + StreamableHttpService (/mcp)"]
        McpState["McpState (Live Snapshot Mirror + Oneshot Request Map)"]
        SQLite["SQLite WAL (candles, alerts, watchlists, drawings, trading_plans)"]
        RustFeed["Native Market Fetchers (Binance Spot, Dukascopy, MT5)"]
    end

    subgraph SvelteUI["Svelte 5 Frontend & Workers"]
        Bridge["IPC Event Listener & State Mirror"]
        Services["ActiveInstrumentContext / AlertService / TradingPlanLifecycle"]
        Chart["Vela WebGL2 + PineWorkerEngine (Indicators & Strategies)"]
        TSFeed["MarketFeedService (Bybit, Bitunix, Hyperliquid, Yahoo, Macro)"]
    end

    C1 -->|"stdin / stdout (newline JSON-RPC)"| P1
    P1 -->|"HTTP POST + Bearer + Mcp-Method/Name"| Auth
    C2 -->|"HTTP POST / SSE (127.0.0.1:47840/mcp)"| Auth
    Auth --> RMCP
    RMCP --> SQLite
    RMCP --> RustFeed
    RMCP <-->|"Snapshot Read & Oneshot Req/Res"| McpState
    McpState <-->|"Tauri Events & Commands"| Bridge
    Bridge --> Services
    Services --> Chart
    Services --> TSFeed
```

### 4.2 Katalog Awal Primitif MCP (`Resources`, `Tools`, `Prompts`)

Seluruh katalog di bawah dirancang mengikuti prinsip **Read-Only First**, kontrak JSON terketik selaras dengan [src/lib/types/market.ts](file:///home/arthex1204/Koding/trawangan/src/lib/types/market.ts), dan tanpa menyentuh `Opt-In Execution Bridge` (`ADR-0031`).

#### A. Resources (`trawangan://` URI Scheme)

| URI / URI Template | Nama & MIME Type | Sumber Data | Deskripsi & Catatan |
| :--- | :--- | :--- | :--- |
| `trawangan://workspace/active` | `active_workspace` (`application/json`) | `McpState` (mirror dari `WorkspaceSession` + `ActiveInstrumentContext`) | Konteks terminal aktif: `workspaceId`, `name`, `layout`, `activeCellIndex`, `symbol`, `providerId`, `timeframe`, dan daftar `cells`. |
| `trawangan://chart/active/state` | `active_chart_state` (`application/json`) | `McpState` + Frontend Bridge | Kondisi detail sel aktif: `symbol`, `providerId`, `timeframe`, `priceStyle`, `timezone`, `visibleRange`, `lastPrice`, `indicators` aktif, dan jumlah `drawings`. |
| `trawangan://chart/active/plan` | `active_trading_plan` (`application/json`) | `TradingPlanLifecycle` / `drawings._trawangan_meta` | Active Trading Plan kanonikal (`bias`, `entry`, `entries` Dual-Entry, `stopLoss`, `targets` + `rMultiple`, `contextZones`, `tradeThesis`, `confluenceScore`). |
| `trawangan://alerts/list` | `price_alerts` (`application/json`) | SQLite `price_alerts` | Daftar seluruh `PriceAlert` (price & trendline) lengkap dengan status `active`, `triggered`, `planId`, `planRole`. |
| `trawangan://watchlists/registry` | `watchlist_registry` (`application/json`) | SQLite `watchlists` & `watchlist_items` | `MultiWatchlistRegistry` (`activeWatchlistId` dan seluruh daftar pantau beserta token section/simbol `providerId:symbol`). |
| `trawangan://vault/plans` | `trading_plan_vault` (`application/json`) | SQLite `trading_plans` | Arsip maksimal 200 `SavedTradingPlanRecord` terbaru (ringkasan metadata + tesis). |
| `trawangan://providers/list` | `market_providers` (`application/json`) | SQLite `providers` | Daftar provider data pasar tersedia (`binance`, `bitunix`, `bybit`, `hyperliquid`, `coinbase`, `indodax`, `yahoo`, `dukascopy`, `mt5`, `macro`) tanpa kredensial privat. |
| `trawangan://market/ohlcv/{provider}/{symbol}/{timeframe}` *(Template RFC 6570)* | `market_ohlcv_series` (`application/json`) | SQLite `candles` / Fetcher | Akses seri OHLCV default (mis. 200 bar terakhir) untuk pasangan `provider:symbol` pada `timeframe` tertentu. |

#### B. Tools (`tools/list` & `tools/call`)

| Nama Tool | Fase | `ToolAnnotations` (`readOnly`, `destructive`, `idempotent`, `openWorld`) | Input Schema Ringkas | Output Terstruktur & Safety Guard |
| :--- | :---: | :--- | :--- | :--- |
| `get_terminal_context` | F1 | `readOnly: true`, `destructive: false`, `idempotent: true`, `openWorld: false` | `{}` (kosong, `additionalProperties: false`) | Mengembalikan `workspace`, `activeCell`, `symbol`, `providerId`, `timeframe`, `priceStyle`, `timezone`, dan daftar sel multi-chart. |
| `get_ohlcv_candles` | F1 | `readOnly: true`, `destructive: false`, `idempotent: true`, `openWorld: true` | `{ symbol, providerId?, timeframe, limit?: 1..1000, source?: "cache_only" \| "live" }` | Mengembalikan array `Candle` (`time`, `open`, `high`, `low`, `close`, `volume`) + metadata `tickSize` & sumber data. Hard-cap `limit <= 1000`. |
| `list_active_indicators` | F1 | `readOnly: true`, `destructive: false`, `idempotent: true`, `openWorld: false` | `{ cellIndex?: number }` | Daftar indikator native & Pine aktif pada sel beserta `inputs`, `placement`, `visible`, dan nilai output bar terakhir (jika tersedia di mirror). |
| `get_pine_strategy_report` | F1 | `readOnly: true`, `destructive: false`, `idempotent: true`, `openWorld: false` | `{ cellIndex?: number, includeTrades?: boolean }` | Mengembalikan `StrategyPerformanceSummary` (`netProfit`, `winRate`, `profitFactor`, `maxDrawdown`, `currentPosition`, opsional max 100 `trades` terbaru). |
| `list_chart_drawings` | F1 | `readOnly: true`, `destructive: false`, `idempotent: true`, `openWorld: false` | `{ workspaceId?, providerId?, symbol?, timeframe? }` | Mengembalikan ringkasan objek gambar (`id`, `type`, `paneId`, `anchors`, `text`, `locked`, `visible`) dari scope aktif atau SQLite `drawings`. |
| `list_price_alerts` | F1 | `readOnly: true`, `destructive: false`, `idempotent: true`, `openWorld: false` | `{ symbol?, activeOnly?: boolean }` | Mengembalikan daftar `PriceAlert` terfilter tanpa mengekspos webhook URL/token Telegram/Discord dari `app_settings`. |
| `list_watchlists` | F1 | `readOnly: true`, `destructive: false`, `idempotent: true`, `openWorld: false` | `{ watchlistId? }` | Mengembalikan daftar pantau (`MultiWatchlistRegistry`) berikut simbol ter-parsing (`providerId`, `symbol`). |
| `list_trading_plan_vault` | F1 | `readOnly: true`, `destructive: false`, `idempotent: true`, `openWorld: false` | `{ symbol?, limit?: 1..50 }` | Mengembalikan arsip Trade Plan Vault dari SQLite (`id`, `symbol`, `timeframe`, `createdAt`, `bias`, `entry`, `stopLoss`, `targets`). |
| `get_active_trading_plans` | F1 | `readOnly: true`, `destructive: false`, `idempotent: true`, `openWorld: false` | `{ cellIndex?: number }` | Mengembalikan `ActiveTradingPlan[]` otoritatif (`_trawangan_meta` + kalkulasi R-multiple live). |
| `capture_chart_snapshot` | F2 | `readOnly: true`, `destructive: false`, `idempotent: false`, `openWorld: false` | `{ scope?: "active" \| "all", includeThesis?: boolean }` | Meminta `ChartSnapshotService` merender PNG kanvas WebGL2 dan mengembalikannya sebagai MCP `ImageContent` (`image/png`) agar model multimodal dapat melihat chart. |
| `focus_chart_symbol` | F3 | `readOnly: false`, `destructive: false`, `idempotent: true`, `openWorld: true` | `{ symbol, providerId?, timeframe?, cellIndex? }` | Mengarahkan chart aktif ke simbol/timeframe tertentu via `ActiveInstrumentContext` (memerlukan izin opt-in mutasi workspace). |
| `draft_trading_plan` | F3 | `readOnly: false`, `destructive: false`, `idempotent: false`, `openWorld: false` | `{ rawMarkdownPlan: string, symbol?, timeframe? }` | Mengurai teks lewat [`PlanParserService`](file:///home/arthex1204/Koding/trawangan/src/lib/services/planParserService.ts) deterministik, memvalidasi rasio risiko, lalu membuka **pratinjau konfirmasi di UI Trawangan** (atau `InputRequiredResult` MRTR) sebelum diterapkan ke kanvas. |
| `propose_price_alert` | F3 | `readOnly: false`, `destructive: false`, `idempotent: false`, `openWorld: false` | `{ symbol, targetPrice, condition, frequency?, label? }` | Menyiapkan draft `PriceAlert` yang disanitasi oleh `Tick-Aligned Price Guard` dan meminta persetujuan pengguna sebelum disimpan ke `AlertService`. |

> **Aturan Keras Katalog Tool:**  
> Tidak ada tool `place_broker_order`, `cancel_broker_order`, `modify_position`, maupun `execute_pine_arbitrary` dari luar. Semua mutasi di Fase 3 hanya menyentuh lapisan **perencanaan & visualisasi charting**, tetap mempertahankan pemisahan mutlak terhadap `Manual Order Ticket` ([ADR-0031](file:///home/arthex1204/Koding/trawangan/docs/adr/0031-opt-in-execution-bridge-and-decoupled-manual-order-ticket.md)).

#### C. Prompts (`prompts/list` & `prompts/get`)

1. `analyze_active_chart_setup` (Argumen opsional: `focus_style` seperti `"smc"` / `"price_action"`, `lookback_bars`): Menginstruksikan agent membaca `trawangan://chart/active/state`, mengambil OHLCV (`get_ohlcv_candles`) multi-timeframe, memeriksa `list_active_indicators` dan `list_chart_drawings`, lalu menyusun analisis teknikal terstruktur tanpa mengarang level harga di luar data.
2. `review_active_trading_plan` (Argumen opsional: `plan_id`): Menggabungkan `trawangan://chart/active/plan`, `get_ohlcv_candles`, dan `list_price_alerts` untuk mengevaluasi posisi entry/SL/TP terhadap struktur candle terbaru dan kelengkapan `Plan-Linked Auto-Alerts`.
3. `audit_pine_strategy_performance` (Argumen opsional: `cell_index`): Memanfaatkan `get_pine_strategy_report` dan `list_active_indicators` untuk mengulas metrik `profitFactor`, `maxDrawdownPercent`, serta distribusi win/loss strategi Pine yang sedang berjalan.

---

## 5. Roadmap Implementasi Bertahap

### Fase 1: Read-Only Foundation + Dual Transport (`Streamable HTTP` & `stdio` Proxy)
- **Lingkup:**
  1. Tambahkan modul `src-tauri/src/mcp/` (`rmcp = "3.16"` dengan fitur minimal `server`, `macros`, `schemars`, `transport-streamable-http-server`, plus `axum = "0.8"` di belakang Cargo feature `mcp` atau target standar setelah audit ukuran biner).
  2. Implementasikan `McpServerState` & Pengaturan Opt-In di `app_settings` (`mcpServerEnabled: false`, `mcpPort: 47840`, `mcpAllowWriteTools: false`, regenerasi Bearer Token lokal).
  3. Terapkan lapisan keamanan wajib: bind `127.0.0.1`, `StreamableHttpServerConfig::default().enforce_origin_validation().with_json_response(true)` (mendukung kedua versi `2026-07-28` dan `2025-11-25`), serta Axum middleware pengecekan `Authorization: Bearer <token>`.
  4. Buat mekanisme `sync_mcp_live_state` + `McpFrontendBridge` (request-reply via Tauri Event & oneshot channel) untuk membaca state chart live, indikator, dan adapter market TypeScript.
  5. Rilis seluruh Resource & Tool Fase 1 (100% `readOnlyHint: true`) serta binary pendamping `trawangan-mcp` (`stdio`-to-HTTP proxy).
- **Kriteria Selesai:** Klien `MCP Inspector`, Claude Desktop (`trawangan-mcp`), dan script HTTP client terautentikasi dapat membaca konteks chart aktif, OHLCV, alerts, watchlists, dan Trade Plan secara read-only; request dengan header `Origin: https://evil.com` ditolak `403 Forbidden`; fitur dalam kondisi OFF memakai 0 port dan ~0 MB RAM tambahan.

### Fase 2: Subscriptions & Real-Time Chart Context
- **Lingkup:**
  1. Implementasikan `ServerHandler::listen` (`SubscriptionContext`) pada `rmcp` untuk mendukung `subscriptions/listen` (`2026-07-28`) dan notifikasi kompatibel `2025-11-25`.
  2. Alirkan event domain dari Svelte/Rust ke subscriber yang opt-in:
     - `notifications/resources/updated` untuk `trawangan://chart/active/state` saat pergantian simbol/timeframe/cell atau penutupan candle baru (*bar close*, bukan setiap tick milidetik untuk mencegah *flood*).
     - `notifications/resources/updated` untuk `trawangan://alerts/list` saat alert terpicu (`AlertService`) dan `trawangan://chart/active/plan` saat *Bidirectional Sync* plan diperbarui.
     - `notifications/resources/list_changed` saat workspace atau watchlist berubah.
  3. Tambahkan tool `capture_chart_snapshot` (mengembalikan `ImageContent` PNG dari kanvas Vela WebGL2 melalui `ChartSnapshotService`).
- **Kriteria Selesai:** AI agent yang terhubung via `subscriptions/listen` menerima pembaruan kontekstual saat trader mengganti pair di terminal atau saat alert terpicu, dengan mekanisme *coalescing/debounce* sehingga koneksi SSE tetap stabil.

### Fase 3: Opt-In Workspace Mutations & Draft Trade Plan dengan Konfirmasi Manusia
- **Lingkup:**
  1. Tambahkan sakelar terpisah `mcpAllowMutations: false` (Default OFF, mensyaratkan persetujuan eksplisit terpisah dari pengaktifan MCP read-only).
  2. Implementasikan tool mutasi ringan: `focus_chart_symbol`, `draft_trading_plan` (berbasis `PlanParserService` deterministik, membuka pratinjau di tab `Plan` / modal konfirmasi user sebelum diproyeksikan ke kanvas), dan `propose_price_alert` (berbasis konfirmasi user sebelum disimpan ke SQLite).
  3. Opsional: dukung pola **MRTR (`InputRequiredResult` / `elicitation/create`)** pada `2026-07-28` apabila klien MCP mendukung konfirmasi interaktif di sisi host, namun **tetap wajib ada gerbang konfirmasi visual di UI `trawangan`** sebagai pertahanan berlapis (*defense in depth*).
- **Kriteria Selesai:** Agent dapat membantu menyusun draf Trade Plan atau mengarahkan grafik ke simbol tertentu tanpa pernah mengubah state persisten atau menulis alert tanpa persetujuan eksplisit pengguna.

---

## 6. Risiko, Edge Cases, dan Trade-Off Teknis

1. **Sinkronisasi State Frontend Svelte vs Backend Rust:**
   - *Risiko:* Jika tab UI `trawangan` sedang memproses load workspace atau belum mem-flush `ChartDrawingController`, state Rust dan frontend bisa tidak sinkron (*stale read*), atau jika jendela UI diminimize/throttled oleh OS/WebView, callback request-reply ke frontend melambat.
   - *Mitigasi:* Terapkan batas waktu ketat (*timeout* 2–3 detik) pada jalur `oneshot` Rust -> Frontend dengan fallback baca SQLite (ditandai `stale: true` di metadata respons), serta *throttle* `sync_mcp_live_state` maksimal 2–4 Hz pada perubahan UI non-kritis.
2. **Backpressure, Payload Size, & Rate Limiting OHLCV:**
   - *Risiko:* Agen AI yang meminta 5.000+ candle berulang kali dapat memicu *rate limit* / pemblokiran IP dari API publik bursa (Binance, Bybit, Yahoo) maupun membengkakkan context window LLM.
   - *Mitigasi:* Terapkan `limit` maksimal ketat (mis. 1.000 candle per panggilan `get_ohlcv_candles`), aktifkan cache SQLite untuk TF `>= 1m`, terapkan *token-bucket rate limiter* lokal per provider pada endpoint MCP, dan sediakan opsi `compact: true` (format array ringkas atau ringkasan OHLCV).
3. **Manajemen Port, Multi-Instance, & Penemuan Klien:**
   - *Risiko:* Port tetap (`47840`) bisa bentrok dengan proses lain di mesin pengguna; karena `tauri_plugin_single_instance` aktif, hanya ada satu instance `trawangan` per user.
   - *Mitigasi:* Coba bind `127.0.0.1:47840` terlebih dahulu, fallback ke port ephemeral `127.0.0.1:0` jika bentrok, lalu tulis file penemuan `<app_data_dir>/mcp-runtime.json` (`{ "port": ..., "pid": ..., "token": "..." }`) dengan izin file ketat (`0600` di Unix, ACL user-only di Windows) dan hapus file tersebut saat shutdown bersih (`RunEvent::Exit`).
4. **Kebocoran Data Sensitif dari `app_preferences` & `broker_bridge`:**
   - *Risiko:* Tabel `app_preferences` (`app_settings`) menyimpan `telegramBotToken`, `discordWebhookUrl`, serta informasi profil pengguna ([src/lib/types/market.ts:464-467](file:///home/arthex1204/Koding/trawangan/src/lib/types/market.ts#L464-L467)); tabel `broker_configs` menyimpan kredensial broker terenkripsi.
   - *Mitigasi:* MCP server wajib memakai *allowlist* proyeksi DTO yang eksplisit untuk setiap Resource/Tool—**dilarang** melakukan `SELECT *` mentah atau mengekspor blob `app_settings` dan tabel `broker_*` ke MCP.
5. **Kepatuhan Anggaran Ukuran Biner & RAM (`ADR-0003`):**
   - *Trade-Off:* `rmcp` + `axum` + `schemars` + `tower` menambah jumlah crate dependensi dan ukuran binary release di luar ambang 150 KB pada `ADR-0003 §4`, meskipun tetap jauh di bawah batas keras installer 20 MB jika profil LTO + `strip = true` dipertahankan.
   - *Mitigasi:* Jadikan integrasi MCP di belakang Cargo feature (mis. `mcp-server`) pada tahap eksperimental, gunakan `rmcp` dengan `default-features = false` dan hanya fitur yang diperlukan (`server`, `macros`, `schemars`, `transport-streamable-http-server`), serta lakukan pengukuran ukuran `.AppImage` / `.exe` dan *idle RAM footprint* (< 80 MB) sebagai gerbang PR sebelum diaktifkan pada rilis reguler.
6. **Fragmentasi Protokol Ekosistem (`2025-11-25` vs `2026-07-28`):**
   - *Trade-Off:* Sebagian besar klien desktop komersial (Claude Desktop, Cursor, dll.) mengadopsi revisi `2025-11-25` (`initialize` + `Mcp-Session-Id`) secara bertahap sebelum bermigrasi penuh ke mode stateless `2026-07-28`. Memaksa mode stateless murni sejak hari pertama dapat menolak klien yang ada.
   - *Mitigasi:* Pertahankan konfigurasi default `rmcp` yang mendukung negosiasi `V_2026_07_28` sekaligus `V_2025_11_25` (`legacy_session_mode: true` pada server `rmcp`, yang secara otomatis tetap melayani request `2026-07-28` secara stateless per dokumentasi [tower.rs:230-233](https://raw.githubusercontent.com/modelcontextprotocol/rust-sdk/main/crates/rmcp/src/transport/streamable_http_server/tower.rs)), sambil mewajibkan header `Host` loopback, validasi `Origin` ketat, dan `Bearer Token`.

---

## 7. Rekomendasi Langkah Berikutnya

1. **Ratifikasi ADR Baru (mis. `ADR-0034`):** Menetapkan kontrak keamanan, isolasi total dari `Opt-In Execution Bridge` (`ADR-0031`), pemisahan dari `bridge.rs` (`47831`), serta pengecualian terukur atas aturan 150 KB dependensi `ADR-0003` untuk modul MCP.
2. **Prototype & Benchmark Ukuran Biner (`Cargo feature = "mcp"`):** Uji kompilasi `rmcp = "3.16"` + `axum = "0.8"` di `src-tauri` pada mode `--release` untuk memverifikasi delta ukuran biner dan konsumsi RAM idle sebelum masuk ke implementasi Fase 1.
3. **Implementasi Fase 1 Read-Only:** Fokus lebih dulu pada Resource & Tool baca-saja (`get_terminal_context`, `get_ohlcv_candles`, `list_price_alerts`, `list_watchlists`, `get_active_trading_plans`) beserta binary `trawangan-mcp` agar nilai guna bagi pengguna AI agent segera tervalidasi tanpa risiko mutasi state.
