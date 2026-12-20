# Riset Fitur AI Chat In-App dengan Custom LLM di `trawangan`

**Tanggal:** 2026-12-19  
**Status:** Riset Arsitektur, Cakupan & Branding Pra-Implementasi  
**Target Repositori:** `KaleksananBarqi/trawangan` (`v0.73.0`)

**Sumber Primer yang Diverifikasi:**

1. **Basis Kode & Dokumen Internal `trawangan`:**
   - [src-tauri/Cargo.toml](file:///home/arthex1204/Koding/trawangan/src-tauri/Cargo.toml), [src-tauri/src/lib.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/lib.rs)
   - [src-tauri/src/mcp/mod.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/mcp/mod.rs), [handler.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/mcp/handler.rs), [data.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/mcp/data.rs), [state.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/mcp/state.rs), [config.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/mcp/config.rs), [security.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/mcp/security.rs), [commands.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/mcp/commands.rs)
   - [src-tauri/src/broker_bridge/mod.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/broker_bridge/mod.rs)
   - [src-tauri/src/db/migrations.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/db/migrations.rs), [preferences.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/db/preferences.rs)
   - [src/lib/services/mcpBridgeService.ts](file:///home/arthex1204/Koding/trawangan/src/lib/services/mcpBridgeService.ts), [mcpHostAdapter.ts](file:///home/arthex1204/Koding/trawangan/src/lib/services/mcpHostAdapter.ts), [workspaceShellService.ts](file:///home/arthex1204/Koding/trawangan/src/lib/services/workspaceShellService.ts), [panelResizeHelper.ts](file:///home/arthex1204/Koding/trawangan/src/lib/services/panelResizeHelper.ts), [persistence/types.ts](file:///home/arthex1204/Koding/trawangan/src/lib/services/persistence/types.ts)
   - [src/lib/components/RightDockRail.svelte](file:///home/arthex1204/Koding/trawangan/src/lib/components/RightDockRail.svelte), [WatchlistPanel.svelte](file:///home/arthex1204/Koding/trawangan/src/lib/components/WatchlistPanel.svelte), [SettingsModal.svelte](file:///home/arthex1204/Koding/trawangan/src/lib/components/SettingsModal.svelte), [PineEditor.svelte](file:///home/arthex1204/Koding/trawangan/src/lib/components/PineEditor.svelte)
   - [src/routes/+page.svelte](file:///home/arthex1204/Koding/trawangan/src/routes/+page.svelte), [src/lib/i18n/index.ts](file:///home/arthex1204/Koding/trawangan/src/lib/i18n/index.ts)
   - [package.json](file:///home/arthex1204/Koding/trawangan/package.json), [GLOSSARY.md](file:///home/arthex1204/Koding/trawangan/GLOSSARY.md), [DESIGN.md](file:///home/arthex1204/Koding/trawangan/DESIGN.md), [README.jv.md](file:///home/arthex1204/Koding/trawangan/README.jv.md)
   - [ADR-0003](file:///home/arthex1204/Koding/trawangan/docs/adr/0003-core-architecture-and-lightweight-guardrails.md), [ADR-0022](file:///home/arthex1204/Koding/trawangan/docs/adr/0022-javanese-theme-preset-collection-and-contrast-tokens.md), [ADR-0029](file:///home/arthex1204/Koding/trawangan/docs/adr/0029-neo-quant-tonal-shell-and-control-primitives.md), [ADR-0031](file:///home/arthex1204/Koding/trawangan/docs/adr/0031-opt-in-execution-bridge-and-decoupled-manual-order-ticket.md), [ADR-0032](file:///home/arthex1204/Koding/trawangan/docs/adr/0032-docked-thesis-preview-arekan-i18n-onboarding-and-apache2-license.md), [ADR-0033](file:///home/arthex1204/Koding/trawangan/docs/adr/0033-upstream-engine-and-asset-attribution-governance.md), [ADR-0034](file:///home/arthex1204/Koding/trawangan/docs/adr/0034-local-mcp-bridge-and-read-only-context-isolation.md)

2. **Dokumentasi Resmi Eksternal (Primary Sources):**
   - **OpenAI API:** [Chat Completions Reference](https://platform.openai.com/docs/api-reference/chat), [Responses API Overview](https://platform.openai.com/docs/api-reference/responses/overview), [Streaming Events](https://platform.openai.com/docs/api-reference/chat/streaming-events)
   - **Anthropic Messages API:** [Messages API](https://docs.anthropic.com/en/api/messages), [Messages Streaming](https://docs.anthropic.com/en/api/messages-streaming), [Prompt Caching](https://docs.anthropic.com/en/api/prompt-caching), [API Versioning](https://docs.anthropic.com/en/api/versioning)
   - **Google Gemini API:** [Generate Content / Stream](https://ai.google.dev/api/generate-content), [OpenAI Compatibility](https://ai.google.dev/gemini-api/docs/openai), [Function Calling](https://ai.google.dev/gemini-api/docs/function-calling)
   - **Aggregator & Runtime Lokal:** [OpenRouter API Reference](https://openrouter.ai/docs/api-reference/overview), [Ollama OpenAI Compatibility](https://github.com/ollama/ollama/blob/main/docs/openai.md), [LM Studio OpenAI Compatibility](https://lmstudio.ai/docs/developer/openai-compat)
   - **Desktop Runtime & HTTP:** [Tauri v2 Channels](https://v2.tauri.app/develop/calling-rust/#channels), [Tauri v2 IPC Concept](https://v2.tauri.app/concept/inter-process-communication/), [Rust `reqwest` 0.12 `Response::chunk`](https://docs.rs/reqwest/0.12/reqwest/struct.Response.html#method.chunk)

---

## 1. Ringkasan Eksekutif

Sejak `v0.73.0`, `trawangan` telah memiliki **Local MCP Bridge** ([ADR-0034](file:///home/arthex1204/Koding/trawangan/docs/adr/0034-local-mcp-bridge-and-read-only-context-isolation.md)) untuk menghubungkan agen AI eksternal (Claude Desktop, Cursor, dll.) ke terminal charting. Riset ini merancang pasangan internalnya: **fitur AI Chat langsung di dalam `trawangan`** yang dapat dikoneksikan secara bebas (*Bring Your Own Model / Bring Your Own Key*) ke provider LLM lokal maupun cloud tanpa paywall, tanpa server perantara, dan tanpa telemetri.

Lima kesimpulan arsitektural kunci:

1. **Reuse 100% In-Process atas 27 Tool & 8 Prompt Existing (`src-tauri/src/mcp/data.rs`):**  
   Seluruh logika data, query SQLite read-only, rate limiter, IPC frontend (`mcp-frontend-request` → `resolve_mcp_frontend_response`), serta eksekusi mutasi kanvas **sama sekali tidak terikat pada `rmcp` atau `axum`**. `McpServerState` selalu diinisialisasi saat startup di [lib.rs:51](file:///home/arthex1204/Koding/trawangan/src-tauri/src/lib.rs#L51) dan `mcpBridge.attach(...)` selalu aktif di [+page.svelte:850-877](file:///home/arthex1204/Koding/trawangan/src/routes/+page.svelte#L850-L877) meskipun server HTTP MCP eksternal dimatikan (`enabled: false`). AI Chat internal dapat memanggil seluruh 27 tool langsung *in-process* tanpa melewati loopback `127.0.0.1:47840`.
2. **Eksekusi LLM & Tool-Calling Loop Wajib di Rust Core (`src-tauri/src/ai/`):**  
   Menempatkan HTTP client, parser SSE, dan loop pemanggilan tool di Rust Core mengeliminasi blokir CORS pada WebView, menjaga API Key tetap di luar konteks JavaScript, memungkinkan pembatalan stream bersih lewat `CancellationToken`, dan mengalirkan token ke Svelte 5 dengan urutan terjamin via [`tauri::ipc::Channel`](https://v2.tauri.app/develop/calling-rust/#channels).
3. **Cukup 3 Wire Protocols untuk Menjangkau ~99% Ekosistem LLM:**  
   Adapter **OpenAI-Compatible** (`/v1/chat/completions`), **Anthropic Messages** (`/v1/messages`), dan **Google Gemini Native** (`:streamGenerateContent?alt=sse`) mencakup seluruh model cloud utama maupun lokal (Ollama, LM Studio, llama.cpp, vLLM, OpenRouter, DeepSeek, Groq, xAI, Mistral, OpenAI, Anthropic, Gemini, dan custom reverse proxy).
4. **Zero Dependency Bloat (`ADR-0003`):**  
   Ukuran biner rilis `v0.73.0` tercatat **17 MB** dari batas keras **20 MB** ([ADR-0003 §3](file:///home/arthex1204/Koding/trawangan/docs/adr/0003-core-architecture-and-lightweight-guardrails.md)), menyisakan headroom sekitar **3 MB**. Implementasi yang direkomendasikan memakai **0 crate Cargo baru** (streaming SSE dibangun langsung di atas `reqwest::Response::chunk()` yang sudah tersedia di [Cargo.toml:32](file:///home/arthex1204/Koding/trawangan/src-tauri/Cargo.toml#L32)) dan **0 paket npm baru** (parser Markdown AST internal ringan berbasis komponen Svelte, XSS-safe, `< 15 KB`).
5. **Isolasi Keamanan Mutlak dari `Opt-In Execution Bridge` (`ADR-0031`) & Kredensial Terenkripsi:**  
   AI Chat dilarang keras memiliki tool eksekusi order broker/MT5 atau membaca tabel `broker_credentials`. API Key LLM disimpan terenkripsi di tabel/berkas terisolasi milik Rust Core (tidak plaintext di `app_preferences` seperti token Telegram/Discord, dan diblokir penuh dari `Local MCP Bridge`).

---

## 2. Jawaban #1: Fungsi Fitur AI Chat (Apa Saja yang Bisa Dilakukan)

Seluruh fungsi berikut dipetakan langsung ke kapabilitas dan 27 tool yang sudah hidup di [handler.rs:493-642](file:///home/arthex1204/Koding/trawangan/src-tauri/src/mcp/handler.rs#L493-L642) dan [data.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/mcp/data.rs):

### 2.1 Chart-Aware Live Analysis
- **Auto-Context Pill:** Baris konteks ringkas di atas input chat yang menampilkan `providerId:symbol`, `timeframe`, sel multi-chart aktif, dan jumlah indikator aktif dari `McpLiveSnapshot` ([state.rs:56-95](file:///home/arthex1204/Koding/trawangan/src-tauri/src/mcp/state.rs#L56-L95)). Bisa dihidupkan/matikan per pesan.
- **Pembacaan OHLCV Multi-Timeframe:** Menarik data historis hingga `4` timeframe sekaligus (total `<= 1000` bar) lewat `get_multi_timeframe_ohlcv` atau satu seri via `get_ohlcv_candles` (mode `compact: true` default agar hemat token).
- **Lintas Aset & Bursa:** Mendukung penuh data kripto Spot/Perp (Binance, Indodax IDR, Bitunix, Hyperliquid, Coinbase), saham IDX/emas COMEX/indeks AS (Yahoo Finance), serta `Crypto Macro Index` (`TOTAL`, `TOTAL2`, `TOTAL3`, `OTHERS`, `BTC.D`, `ETH.D`, `USDT.D`) lewat adapter frontend yang sudah aktif.

### 2.2 Privacy-First Visual Chart Audit (Multimodal Vision)
- Tombol 1-klik **"Lampirkan Chart"** memanggil `capture_chart_snapshot` ([data.rs:1025-1091](file:///home/arthex1204/Koding/trawangan/src-tauri/src/mcp/data.rs#L1025-L1091)) dalam mode **`clean` default** (tanpa `Trader Profile Attribution` dan tanpa `Security Watermark`, `scale: 1`, batas `<= 2 MB`).
- Pengguna dapat meminta model multimodal (Claude, GPT-4o/4.1/5, Gemini, Qwen-VL, LLaVA lokal) membaca struktur harga visual, likuiditas, pola candlestick, maupun mengaudit coretan manual yang sedang tampil di kanvas.

### 2.3 Trading Plan Co-Pilot & Post-Mortem Vault
- Membaca rencana aktif kanvas (`get_active_trading_plans`) dan riwayat `Trade Plan Vault` (`list_trading_plan_vault`, limit `1..50`).
- Membantu menyusun, mengkritisi, atau mengevaluasi **Dual-Entry** (`E1` agresif / `E2` moderat + `Blended Entry`), **Context Zone** (`FVG`, `OB`, `IDM`), konsistensi rasio risiko/imbalan (`R-Multiple`), dan pemisahan klaim epistemik `[FAKTA]`, `[INFERENSI]`, `[SPEKULASI]`.
- **Actionable Plan Card:** Jika respons LLM memuat blok rencana terstruktur (JSON atau Markdown yang valid untuk `planParserService`), muncul tombol 1-klik **"Pratinjau di Tab Plan"** tanpa otomatis menimpa kanvas atau mengotori Vault (`saveToVault: false`).

### 2.4 Pine Script v6 & Backtest Strategy Assistant
- Membaca daftar/kode skrip lokal (`get_pine_script`) dan hasil laporan backtest Pine Worker (`get_pine_strategy_report`, termasuk hingga 100 trade terakhir).
- Membuat, menjelaskan, memperbaiki bug, atau mengoptimasi indikator/strategi Pine Script v6.
- **Auto Dry-Run Validation:** LLM dapat menguji hasil kodenya sendiri lewat `validate_pine_script` ([data.rs:1094-1119](file:///home/arthex1204/Koding/trawangan/src-tauri/src/mcp/data.rs#L1094-L1119), batas `256 KB`) di Web Worker frontend tanpa menyimpan/memasang ke chart. Blok kode Pine di chat menyediakan tombol 1-klik **"Buka di Pine Editor"**.

### 2.5 Macro, Derivatives & Watchlist Radar
- Memeriksa jadwal berita ekonomi berdampak tinggi (`list_macro_events` dengan filter `scope`/`category`/`impact`).
- Membaca Open Interest, Funding Rate, dan Volume 24 jam (`get_derivatives_telemetry`).
- Meninjau seluruh `Price Alert` aktif (`list_price_alerts`), `Multi-Watchlist Registry` (`list_watchlists`), dan mencari simbol/alias lintas bursa (`search_symbols`).

### 2.6 Opt-In Autonomous Canvas Mutations (Dengan 3 Tingkat Kebijakan Izin)
Menggunakan 11 mutating tools existing ([handler.rs:575-640](file:///home/arthex1204/Koding/trawangan/src-tauri/src/mcp/handler.rs#L575-L640)):
- **Navigasi & Viewport:** `focus_chart_symbol`, `set_chart_viewport` (`range`, `preset`, `fit_content`, `scroll_to_realtime`, `zoom`).
- **Indikator:** `manage_chart_indicators` (`add`, `remove`, `toggle`, `update_inputs`).
- **Coretan Analitis:** `add_chart_drawings` (batch `1..=20` objek dalam 1 transaksi Undo), `update_chart_drawing`, `remove_chart_drawings` (`clearAiOnly: true` melindungi coretan manual).
- **Trade Plan & Alert:** `create_trading_plan`, `update_trading_plan`, `remove_trading_plan`, `create_price_alert` (maks. `10` alert aktif berlabel), `delete_price_alert`.

Tiga mode kebijakan izin khusus AI Chat (terpisah dari `allowMutations` eksternal milik `Local MCP Bridge`):
1. **`Read-Only` (Default Awal):** Hanya 16 tool baca-saja yang aktif; mutasi diblokir di Rust.
2. **`Ask Before Mutate` (Disarankan saat aktif):** Setiap rencana mutasi menampilkan kartu pratinjau inline dengan tombol **Jalankan / Tolak** (plus opsi "Izinkan untuk sesi ini").
3. **`Autonomous` (Opt-In Penuh):** Mutasi dijalankan langsung dengan rate limiter lokal (`30 aksi/menit`), tanda kepemilikan AI, toast non-blocking + tombol **Undo / Bersihkan Coretan AI**, dan loop verifikasi visual ulang lewat `capture_chart_snapshot`.

### 2.7 Workflow Presets (`/slash` Commands), Custom Persona & Multi-Provider Thread
- **8 Slash Commands** memetakan langsung 8 MCP Prompts di [handler.rs:716-804](file:///home/arthex1204/Koding/trawangan/src-tauri/src/mcp/handler.rs#L716-L804): `/analyze`, `/review-plan`, `/audit-strategy`, `/macro-risk`, `/review-pine`, `/visual-audit`, `/annotate`, `/build-plan`.
- **Custom System Prompt / Persona:** Trader dapat menyimpan instruksi tetap (mis. metodologi SMC, Wyckoff, price action, gaya bahasa Arekan/ID/EN, format output favorit).
- **Pindah Profil LLM per Thread:** Bisa memulai eksplorasi awal dengan model lokal gratis (Ollama/LM Studio), lalu beralih ke model penalaran/vision cloud (via OpenRouter, Anthropic, OpenAI, atau Gemini) di tengah thread yang sama.

---

## 3. Jawaban #2: Cakupan Fitur (In-Scope vs Out-of-Scope)

| Kategori | In-Scope (Masuk Cakupan) | Out-of-Scope (Di Luar Cakupan) |
| :--- | :--- | :--- |
| **Koneksi LLM** | BYOK/BYOM untuk 3 wire protocol (OpenAI-Compatible, Anthropic Messages, Gemini Native) + preset 1-klik (Ollama, LM Studio, llama.cpp, OpenRouter, DeepSeek, Groq, OpenAI, Anthropic, Gemini, Custom URL). Multi-profil & auto-fetch daftar model. | Bundling runtime LLM lokal (Ollama/`llama.cpp`/weights GGUF) di dalam installer (`ADR-0003`: batas biner `20 MB`). Server proxy/cloud LLM milik `trawangan`. Langganan atau kredit AI berbayar. |
| **Akses Data & Tooling** | Reuse 100% in-process 16 read-only + 11 opt-in mutating tools + 8 prompts dari `src-tauri/src/mcp/data.rs`. Dynamic Toolset Profiles + Context Injection fallback untuk model tanpa *function calling*. | Orchestrator/klien untuk menjalankan server MCP eksternal pihak ketiga di Fase 1–2 (tetap terpisah di fitur `Local MCP Bridge` `ADR-0034`). Akses file sembarangan di disk OS atau eksekusi shell. |
| **Batas Eksekusi Pasar** | Penyusunan, kritik, dan proyeksi visual Trade Plan + Price Alert berlabel AI. Pemisahan total dari `Manual Order Ticket`. | **Nol eksekusi order broker/MT5** (Binance, Bitunix, CFD) dan nol akses ke `broker_credentials` (`ADR-0031`). Auto-trading bot atau janji sinyal profit. |
| **UI & UX Terminal** | Panel dock kanan *keep-mounted* (sejajar pola `plan-tab-host` di [WatchlistPanel.svelte:508-527](file:///home/arthex1204/Koding/trawangan/src/lib/components/WatchlistPanel.svelte#L508-L527)), patuh **Neo-Quant Tonal Shell** (`DESIGN.md`), aman di 37 preset tema (gelap & terang), 3 bahasa (`jv` default, `id`, `en`). | Widget chat melayang (*floating bubble*) yang menutupi candlestick, UI framework monolitik, atau parser Markdown HTML eksternal berat. |
| **Data & Privasi** | Riwayat thread/pesan disimpan lokal di SQLite (`schemaVersion: 6`), API Key terenkripsi lokal di Rust Core, ekspor thread ke Markdown, snapshot `clean` default. | Sinkronisasi chat ke cloud, telemetri prompt/respons pengguna, atau penyimpanan API Key plaintext di `app_preferences`. |
| **Kompatibilitas MCP** | AI Chat dan `Local MCP Bridge` dapat berjalan sendiri-sendiri maupun berdampingan. | Mengharuskan user menyalakan port loopback `47840` hanya untuk memakai AI Chat internal. |

---

## 4. Jawaban #3: Eksplorasi & Rekomendasi Branding Nama (Jawa, Pewayangan, Falsafah)

### 4.1 Daftar Anti-Tabrakan (Nama yang Sudah Dipakai di `trawangan`)
Untuk menjaga konsistensi brand, nama fitur AI Chat **tidak boleh** bertabrakan dengan:
- **Identitas inti:** `trawangan` (lowercase), `Penerawangan` (`ꦠꦿꦮꦔꦤ꧀`).
- **32 Nama Preset Tema Jawa ([ADR-0022:14-19](file:///home/arthex1204/Koding/trawangan/docs/adr/0022-javanese-theme-preset-collection-and-contrast-tokens.md)):**  
  *Dark:* `Pundi Arta`, `Samodra Wengi`, `Undhuh Dana`, `Segara Jero`, `Getih Segara`, `Tutup Sasi`, `Kilat Wengi`, `Tengah Wengi`, `Surya Baskara`, `Sapu Tirta`, `Rame Sore`, `Ayem Tentrem`, `Wates Dhuwur`.  
  *Light:* `Warta Abang`, `Ngrembaka`, `Kopi Tubruk`, `Geni Mrengkang`, `Rega Pasar`, `Watu Putih`, `Laku Batin`, `Pasar Esuk`, `Gading Ijo`, `Sekar Jambon`, `Kuning Kunir`, `Mas Kencana`, `Wangsit Lembah`, `Dana Lestari`, `Peken Ijo`, `Paring Eling`, `Lembayung Awan`, `Kopi Klotok`, `Banyu Segara`.
- **Istilah Kanonikal ([GLOSSARY.md](file:///home/arthex1204/Koding/trawangan/GLOSSARY.md)):** `Local MCP Bridge`, `MCP Live State Mirror`, `MCP Mutation Gate`, `MCP-Authored Annotation`, `Opt-In Execution Bridge`, `Manual Order Ticket`, `Docked Thesis Preview`, `Trade Plan Vault`, `Right Dock Rail`, `Neo-Quant Tonal Shell`.
- **Larangan `DESIGN.md` (`R-09`/`R-15`):** Hindari nama template/buzzword seperti *AI Assistant*, *Copilot*, *Smart AI*, *TrawanganGPT*, *Oracle AI*, *AI Powered*.

### 4.2 Matriks 10 Kandidat Kuat Lintas 3 Jalur

| # | Nama | Aksara Jawa | Jalur | Makna / Filosofi | Keterkaitan dengan `trawangan` & `ADR-0031` | Kecocokan `jv` / `id` / `en` | Catatan Plus / Minus |
| :-: | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | **`Rembug`** | `ꦫꦼꦩ꧀ꦧꦸꦒ꧀` | Kata Aksi Jawa & Arekan | Musyawarah, berunding, berdiskusi setara untuk mencari mufakat (`rembugan`). | Tidak menggurui atau sok tahu seperti "peramal"; trader tetap pengambil keputusan akhir, AI adalah teman rembug meja analisa. | Sangat kuat (pendek, 6 huruf, pas di tooltip dock `RightDockRail`). | **+** Jujur, membumi, 0 kesan klenik. **-** Tidak menyebut tokoh/lakon pewayangan. |
| 2 | **`Kresna`** | `ꦏꦽꦱ꧀ꦤ` | Lakon Pewayangan | Raja Dwarawati, ahli strategi Pandawa, pemilik pusaka **Kaca Benggala** (cermin penembus jarak/waktu). | **Kecocokan metafora paling tajam:** *Kaca Benggala* = filosofi *Penerawangan*; dalam Bharatayudha, Kresna menjadi **kusir/co-pilot Arjuna yang tidak ikut menembakkan panah** = persis aturan `ADR-0031` (AI menganalisa, trader yang mengeksekusi manual!). | Kuat sebagai proper noun khas Indonesia/Jawa, keren juga untuk user `en`. | **+** Cerita brand & positioning sangat ikonik. **-** Lebih terasa seperti persona dibanding nama aksi/tab netral. |
| 3 | **`Titen`** | `ꦠꦶꦠꦺꦤ꧀` | Falsafah / Ilmu Jawa | Dari **Ilmu Titen**: metode empiris masyarakat Jawa mengamati, mengingat, dan memetakan pola berulang. | Sangat selaras dengan *charting*, analisis teknikal, backtest Pine Script, dan `Trade Plan Vault`. | Kuat (5 huruf, tajam, mudah dilafalkan user global). | **+** Nuansa *quant* & sains lokal yang segar. **-** Arti aslinya lebih dekat ke "pattern recognition" daripada percakapan. |
| 4 | **`Cangkruk`** | `ꦕꦁꦏꦿꦸꦏ꧀` | Kata Aksi Arekan | Nongkrong ngobrol santai khas Jawa Timur/Suroboyoan (`cangkrukan`). | Sangat menyatu dengan `Arekan Localization Engine` (`jv` default). | Sangat kuat di `jv`/`id`; eksotis tapi kurang jelas maknanya untuk `en`. | **+** Karakter Arekan paling kental & akrab. **-** Sedikit terlalu kasual bila ada user institusional/global. |
| 5 | **`Gunem`** | `ꦒꦸꦤꦼꦩ꧀` | Kata Aksi Jawa | Bercakap-cakap, bertutur kata (`guneman`). | Langsung menggambarkan antarmuka chat dialogis. | Cukup baik, terasa klasik/sastra. | **+** Elegan & ringkas. **-** Kalah akrab dibanding `Rembug` di dialek Arekan. |
| 6 | **`Bedah`** | `ꦧꦼꦣꦃ` | Kata Aksi Jawa/ID | Mengupas, membedah tuntas hingga ke dalam (*bedah chart*, *bedah plan*). | Tajam dan relevan untuk *post-mortem* trade plan serta audit strategi Pine. | Kuat di `jv`/`id`; cukup generik di `en`. | **+** Sangat cocok untuk trader analitis. **-** Terasa lebih pas jadi nama perintah (`/bedah`) dibanding nama ruang chat. |
| 7 | **`Semar`** | `ꦱꦼꦩꦂ` | Lakon Pewayangan | Punakawan tertua, simbol *Kawula Pinandhita* (sederhana tapi berhikmat dalam). | Penasihat yang mengingatkan kesatria dari FOMO dan keserakahan. | Sangat terkenal di Indonesia. | **+** Kuat secara budaya. **-** Cukup sering dipakai produk/UMKM/aplikasi lain di Indonesia (kurang unik secara diferensiasi). |
| 8 | **`Pamomong`** | `ꦥꦩꦺꦴꦩꦺꦴꦁ` | Pepatah / Peran Wayang | Pembimbing/pengasuh yang mengayomi tanpa memaksa (peran Punakawan). | Sejalan dengan *co-pilot* yang mendampingi disiplin trading. | Agak panjang (8 huruf) untuk label dock ringkas. | **+** Makna luhur & unik. **-** Lebih sulit diucapkan oleh pengguna non-Jawa. |
| 9 | **`Bagong`** | `ꦧꦒꦺꦴꦁ` | Lakon Pewayangan | Punakawan paling ceplas-ceplos, jujur blak-blakan, tidak suka basa-basi. | Cocok dengan gaya `README.jv.md` yang blak-blakan anti-FOMO. | Terkenal di Indonesia. | **+** Paling lucu & khas Arekan/Jatim. **-** Bisa memberi kesan komedi, mengurangi kesan presisi quant terminal. |
| 10 | **`Waskita`** | `ꦮꦱ꧀ꦏꦶꦠ` | Pepatah Jawa | Tajam pengamatan & arif bijaksana (berakar dari ungkapan *Weruh Sadurunge Winarah*). | Sangat dekat dengan *Penerawangan* dan kepekaan terhadap struktur pasar. | Anggun dan profesional. | **+** Vibe tenang & berkelas. **-** Sudah cukup populer sebagai nama BUMN/perusahaan (`Waskita`), jadi kurang eksklusif untuk fitur charting. |

### 4.3 Top 3 Rekomendasi Final

1. **Rekomendasi #1 (Paling Seimbang & Membumi): `Rembug`** (`ꦫꦼꦩ꧀ꦧꦸꦒ꧀`)
   - Contoh di UI: Tab dock **`Rembug`**, empty state *"Ayo rembug setup chart iki, Rek."*, label settings **`Rembug (AI Chat)`**.
   - Alasan: Tidak overpromise (bukan peramal harga), pas secara panjang kata, akrab di Jawa/Indonesia, dan terdengar orisinal di ranah global.
2. **Rekomendasi #2 (Paling Ikonik Secara Filosofi Produk): `Kresna`** (`ꦏꦽꦱ꧀ꦤ`)
   - Contoh di UI: Tab dock **`Kresna`**, tagline internal *"Kaca Benggala kanggo chart-mu: Kresna ngatur taktik, koen sing narik pelatuk."*
   - Alasan: Menggabungkan **lakon pewayangan** + **metafora *Kaca Benggala* (`trawangan`)** + **etika kusir non-eksekutor (`ADR-0031`)** dalam satu nama yang sulit ditiru kompetitor.
3. **Rekomendasi #3 (Paling Kuat Nuansa Analitis/Quant): `Titen`** (`ꦠꦶꦠꦺꦤ꧀`)
   - Contoh di UI: Tab dock **`Titen`**, tagline *"Ilmu Titen modern kanggo maca struktur, Pine, lan risiko."*
   - Alasan: Mengangkat sains empiris Jawa (*Ilmu Titen*) ke dalam konteks charting & kuantitatif tanpa nuansa klenik.

*(Alternatif tambahan jika ingin gaya Arekan santai: **`Cangkruk`**; atau jika ingin memadukan keduanya: ruang chat bernama **`Rembug`**, sedangkan persona default penasihatnya diberi nama **`Kresna`**.)*

---

## 5. Jawaban #4: Riset Teknis, Arsitektur, Keamanan, UX & Jebakan Nyata

### 5.1 Audit Reuse In-Process Modul `src-tauri/src/mcp/`
Pemeriksaan langsung terhadap [src-tauri/src/mcp/](file:///home/arthex1204/Koding/trawangan/src-tauri/src/mcp) menunjukkan modul tersebut sudah siap dipakai ulang secara internal tanpa duplikasi logika:

- **Pemisahan Bersih:** [data.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/mcp/data.rs) dan [state.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/mcp/state.rs) **tidak mengimpor `rmcp` maupun `axum`**. Seluruh 27 fungsi tool adalah `pub fn` / `pub async fn` yang menerima `&McpContext` dan mengembalikan `Result<serde_json::Value, String>` (atau `Result<(String, Value), String>` untuk snapshot).
- **Selalu Hidup In-Process:** `McpServerState` (berisi `pub ctx: McpContext`) sudah di-`app.manage(...)` di [lib.rs:51](file:///home/arthex1204/Koding/trawangan/src-tauri/src/lib.rs#L51) lewat [mcp/mod.rs:32-41](file:///home/arthex1204/Koding/trawangan/src-tauri/src/mcp/mod.rs#L32-L41), dan frontend `mcpBridge.attach(...)` aktif di [+page.svelte:850-877](file:///home/arthex1204/Koding/trawangan/src/routes/+page.svelte#L850-L877) meski server HTTP MCP berstatus `enabled: false`.
- **Tiga Refactoring Kecil yang Diperlukan saat Implementasi:**
  1. **Ekstraksi Katalog JSON Schema Tool:** Struct argumen `JsonSchema` (`handler.rs:59-421`) dan `build_catalog_tools()` (`handler.rs:493-642`) saat ini bersifat private. Pindahkan ke modul bersama (mis. `src-tauri/src/mcp/catalog.rs`) agar bisa di-render sebagai definisi MCP **dan** *function calling* OpenAI/Anthropic/Gemini dari satu sumber kebenaran.
  2. **Parameterisasi `ensure_mutation_allowed`:** Saat ini `ensure_mutation_allowed(ctx)` ([data.rs:1126-1139](file:///home/arthex1204/Koding/trawangan/src-tauri/src/mcp/data.rs#L1126-L1139)) membaca langsung `ctx.is_mutations_allowed()` dari `mcp-config.json`. Tambahkan parameter kebijakan (`ToolCallerPolicy { allow_mutations, source_tag }`) agar izin mutasi AI Chat **independen** dari sakelar `Local MCP Bridge` eksternal.
  3. **Generalisasi Kepemilikan Anotasi (`source`):** Perluas pengecekan kepemilikan di [mcpBridgeService.ts:280-328](file:///home/arthex1204/Koding/trawangan/src/lib/services/mcpBridgeService.ts#L280-L328) dan [mcpHostAdapter.ts](file:///home/arthex1204/Koding/trawangan/src/lib/services/mcpHostAdapter.ts) agar mendukung tag asal `'mcp'` maupun `'chat'` (atau tetap `'mcp'` jika ingin 1 tombol "Resik AI" membersihkan keduanya) tanpa menimpa karya manual trader.

### 5.2 Mengapa Rust Core (`src-tauri/src/ai/`) + `tauri::ipc::Channel` + `reqwest::Response::chunk()`?

| Aspek | Rust Core (`src-tauri/src/ai/`) (Direkomendasikan) | Frontend TypeScript (`fetch` di WebView) |
| :--- | :--- | :--- |
| **CORS pada Custom Endpoint** | **Bebas CORS** (Ollama, LM Studio, vLLM, Anthropic API tidak pernah gagal preflight `OPTIONS`). | Rentan blokir CORS di WebView Tauri untuk endpoint lokal/custom tanpa header `Access-Control-Allow-Origin`. |
| **Keamanan API Key** | Key didekripsi & disuntikkan ke header HTTP hanya di memori Rust; **tidak pernah keluar ke WebView**. | Key harus berada di memori JavaScript/WebView. |
| **Tool-Calling Loop** | Langsung memanggil `data.rs` in-process dengan latensi minimal & `CancellationToken`. | Harus bolak-balik Tauri IPC pada setiap langkah tool call. |
| **Overhead Dependensi** | **0 crate baru** — `reqwest::Response::chunk()` sudah tersedia pada `reqwest = "0.12"` di [Cargo.toml:32](file:///home/arthex1204/Koding/trawangan/src-tauri/Cargo.toml#L32) (sudah dipakai di `mcp/mod.rs:672`). | Perlu helper streaming browser manual atau SDK tambahan. |
| **Streaming ke UI** | [`tauri::ipc::Channel`](https://v2.tauri.app/develop/calling-rust/#channels) menjamin urutan chunk delta (`text`, `reasoning`, `tool_call`, `tool_result`, `usage`, `done`, `error`) tanpa overhead broadcast global Tauri Events. | `ReadableStream` langsung namun tanpa isolasi backend. |

> **Catatan `ADR-0003`:** Ukuran biner rilis `v0.73.0` saat ini adalah **17 MB** (batas keras `20 MB`). Pendekatan zero-crate-baru + zero-npm-package-baru memastikan penambahan fitur AI Chat hampir tidak menambah ukuran biner maupun idle RAM (karena tidak ada task latar yang hidup saat chat menganggur).

### 5.3 Spesifikasi 3 Wire Protocols & Jebakan Provider Custom

Berdasarkan dokumentasi resmi [OpenAI](https://platform.openai.com/docs/api-reference/chat), [Anthropic](https://docs.anthropic.com/en/api/messages), [Google Gemini](https://ai.google.dev/api/generate-content), [OpenRouter](https://openrouter.ai/docs/api-reference/overview), [Ollama](https://github.com/ollama/ollama/blob/main/docs/openai.md), dan [LM Studio](https://lmstudio.ai/docs/developer/openai-compat):

| Aspek | OpenAI-Compatible (OpenAI, OpenRouter, DeepSeek, Groq, Ollama, LM Studio, llama.cpp) | Anthropic Messages Native | Google Gemini Native |
| :--- | :--- | :--- | :--- |
| **Endpoint Chat Stream** | `POST {base_url}/chat/completions` (`stream: true`) | `POST {base_url}/v1/messages` (`stream: true`) | `POST {base_url}/v1beta/models/{model}:streamGenerateContent?alt=sse` |
| **Endpoint List Model** | `GET {base_url}/models` (plus fallback Ollama `GET {host}/api/tags`; OpenRouter `?supported_parameters=tools`) | Input manual + daftar preset (atau `GET /v1/models` jika tersedia) | `GET {base_url}/v1beta/models` |
| **Header Auth** | `Authorization: Bearer <key>` (opsional kosong untuk Ollama/LM Studio lokal) | `x-api-key: <key>` + `anthropic-version` (`2023-06-01` kompatibilitas luas; opsi konfigurabel ke versi terbaru) | Query `?key=<key>` atau header `x-goog-api-key: <key>` (header lebih aman agar key tidak bocor di log URL) |
| **SSE Event Streaming** | `data: {choices:[{delta:{content,tool_calls,reasoning_content}}]}` hingga `data: [DONE]` | Named events: `message_start`, `content_block_start`, `content_block_delta` (`text_delta` / `input_json_delta`), `content_block_stop`, `message_delta`, `message_stop`, `ping` | `data: {candidates:[{content:{parts:[{text}|{functionCall}]}}]}` |
| **Format Tool Schema** | `{type:"function", function:{name, description, parameters}}` | `{name, description, input_schema}` | `tools:[{functionDeclarations:[{name, description, parameters}]}]` |
| **Format Vision Base64** | `{type:"image_url", image_url:{url:"data:image/png;base64,..."}}` | `{type:"image", source:{type:"base64", media_type:"image/png", data:"..."}}` (letakkan **sebelum** blok `text`) | `{inline_data:{mime_type:"image/png", data:"..."}}` |

**Daftar Jebakan Nyata Provider Custom (Wajib Ditangani di Adapter Rust):**
1. **Akumulasi `delta.tool_calls` per `index`:** Pada streaming OpenAI-Compatible, argumen JSON dikirim terpotong-potong lintas banyak chunk. Buffer wajib diindeks per `tool_call.index` dan baru di-parse saat `finish_reason` diterima (atau pada Anthropic saat `content_block_stop`).
2. **Fallback `stream_options: {"include_usage": true}`:** Beberapa server kompatibel OpenAI lama atau proxy kustom menolak `stream_options` dengan `HTTP 400`. Adapter wajib mendeteksi error tersebut dan mengulang request 1 kali tanpa `stream_options`.
3. **Preservasi `reasoning_content` (DeepSeek & Thinking Models):** Pada mode penalaran dengan multi-turn *tool calling*, API DeepSeek mewajibkan `reasoning_content` dari pesan assistant sebelumnya dikirim balik utuh pada turn berikutnya (jika hilang/kosong, API mengembalikan `HTTP 400`). Simpan `reasoning_content` pada `ai_messages` dan kirim ulang ke provider OpenAI-Compatible saat membalas hasil tool.
4. **Sanitasi JSON Schema untuk Gemini Native:** Gemini `functionDeclarations` menolak field JSON Schema 2020-12 tertentu seperti `$schema`, `additionalProperties`, dan union `type: ["string", "null"]`. Adapter Gemini wajib melakukan *schema sanitizer* ringan (konversi ke subset OpenAPI schema & `nullable: true`) sebelum request dikirim.
5. **Prompt Caching Anthropic:** Urutan prefiks cache Anthropic bersifat sekuensial: **`Tools` → `System` → `Messages`**. Pasang `cache_control: {"type": "ephemeral"}` pada tool terakhir dan blok system prompt agar penggunaan tool berulang jauh lebih hemat biaya dan cepat.
6. **Model Discovery Tidak Seragam:** Selalu izinkan pengguna **mengetik ID model secara manual** (*custom string override*), sebab tidak semua proxy custom menyediakan endpoint `/models` yang lengkap.

> **Catatan OpenAI Responses API vs Chat Completions:** Meskipun OpenAI memperkenalkan [Responses API](https://platform.openai.com/docs/api-reference/responses/overview) untuk alur *stateful* server-side, **`/v1/chat/completions` tetap wajib menjadi standar adapter utama** karena kompatibilitasnya yang universal di OpenRouter, Ollama, LM Studio, DeepSeek, Groq, vLLM, llama.cpp, serta [endpoint kompatibilitas OpenAI milik Gemini](https://ai.google.dev/gemini-api/docs/openai).

### 5.4 Manajemen Context Window, Dynamic Toolsets & Graceful Degradation
Model lokal (8K–16K token) dapat cepat kehabisan ruang konteks jika 27 JSON Schema tool dikirim sekaligus. Desain yang disarankan:

- **Dynamic Toolset Profiles** (dapat dipilih per profil LLM):
  - `No Tools` (0 schema): percakapan murni / paste teks.
  - `Core Read-Only` (8 tool inti: `get_terminal_context`, `get_ohlcv_candles`, `get_multi_timeframe_ohlcv`, `list_active_indicators`, `get_active_trading_plans`, `list_price_alerts`, `get_derivatives_telemetry`, `list_macro_events`).
  - `Full Read-Only` (16 tool baca-saja).
  - `Full + Mutations` (27 tool, tunduk pada kebijakan izin `Ask Before Mutate` / `Autonomous`).
- **Context Injection Fallback:** Untuk model yang tidak mendukung *tool calling* (`supportsTools: false`), pengguna tetap mendapat analisa akurat karena snapshot ringkas chart aktif + opsi OHLCV compact terakhir dapat disisipkan otomatis ke system/user context.
- **Pruning Gambar & Token:** Gambar base64 dari `capture_chart_snapshot` hanya dikirim utuh pada turn relevan (turn lama diganti placeholder ringkas `[Snapshot chart BTCUSDT 1H sebelumnya]`) agar tidak meledakkan biaya/kuota token.

### 5.5 Arsitektur Keamanan & Privasi
1. **Enkripsi API Key Lokal Terisolasi:**
   - **Jangan** meniru pola plaintext `app_preferences` milik token Telegram/Discord ([preferences.rs](file:///home/arthex1204/Koding/trawangan/src-tauri/src/db/preferences.rs)).
   - Ekstrak mekanisme `seal_secret` / `open_secret` dari [broker_bridge/mod.rs:449-533](file:///home/arthex1204/Koding/trawangan/src-tauri/src/broker_bridge/mod.rs#L449-L533) ke modul utilitas enkripsi lokal bersama di Rust, **dengan perbaikan keamanan nonce**: ganti generator nonce `SystemTime + counter + pid` (`broker_bridge/mod.rs:467-481`) menggunakan **`getrandom = "0.2"`** (16-byte CSPRNG, sudah ada di [Cargo.toml:44](file:///home/arthex1204/Koding/trawangan/src-tauri/Cargo.toml#L44)).
   - Saat dikirim ke UI Svelte, API Key selalu di-mask (`sk-••••abcd`).
   - Tabel `ai_profiles` dan `ai_messages` wajib **diblokir dari akses `Local MCP Bridge`** (tidak diekspos ke resource/tool MCP mana pun).
2. **Keamanan Transport Endpoint Custom:**
   - Izinkan `http://` tanpa peringatan untuk alamat loopback (`127.0.0.1`, `localhost`, `::1`, dan LAN privat opsional dengan lencana `LOCAL`).
   - Untuk remote host non-loopback yang memakai `http://` (bukan `https://`), tampilkan peringatan eksplisit bahwa API Key akan dikirim tanpa enkripsi TLS.
3. **Mitigasi Prompt Injection & Loop Tak Terkendali:**
   - Data eksternal (teks berita makro `list_macro_events`, nama indikator, catatan plan) diperlakukan sebagai data tidak tepercaya (*untrusted tool output*).
   - `ToolCallerPolicy` ditegakkan mutlak di sisi Rust sebelum eksekusi (bukan sekadar instruksi system prompt).
   - Pasang **hard cap `8` iterasi tool-call per turn**, timeout per panggilan tool `10 detik`, rate limiter mutasi `30 aksi/menit`, dan batalkan seluruh stream/loop segera saat tombol **Stop** ditekan (`CancellationToken`).
   - **Garis Merah `ADR-0031`:** Nol tool order broker/MT5 dalam kondisi apa pun.

### 5.6 Integrasi UI/UX (`RightDockRail`, `DESIGN.md` & Parser Markdown XSS-Safe)
- **Host Panel *Keep-Mounted*:** Mengikuti pola `plan-tab-host` di [WatchlistPanel.svelte:508-527](file:///home/arthex1204/Koding/trawangan/src/lib/components/WatchlistPanel.svelte#L508-L527), tab AI Chat dipasang sebagai elemen `<div class="ai-chat-tab-host" class:hidden={activeTab !== "chat"}>` agar stream respons LLM dan draf ketikan **tidak terputus** saat pengguna berpindah sementara ke Watchlist, Alerts, atau Object Tree.
- **Ukuran & Resize:** Tambah kunci `right_chat_width` di `UiPreferenceKey` ([persistence/types.ts:13-30](file:///home/arthex1204/Koding/trawangan/src/lib/services/persistence/types.ts#L13-L30)), default `380px`, rentang `320px–720px` (via [panelResizeHelper.ts](file:///home/arthex1204/Koding/trawangan/src/lib/services/panelResizeHelper.ts)).
- **Kepatuhan `DESIGN.md` (Neo-Quant Tonal Shell):**
  - Dial `ENERGY 2 / RHYTHM 1 / MOTION 1` (transisi `120–180ms`, nol animasi dekoratif loop `> 5 detik`, dukung `prefers-reduced-motion`).
  - Pemisahan tonal murni (`--bg-container`, `--bg-panel`, `--bg-elevated`) tanpa border `1px` box-in-box. Penanda aktif menggunakan `inset 2.5px 0 0 var(--brand-primary)`.
  - Aman penuh di **37 preset tema resmi** (termasuk 19 tema terang seperti *Warta Abang* `#EAEAE5`) dengan `--on-brand-primary` dan rasio kontras teks `>= 4.5:1`.
  - Tipografi: `--font-ui` (`Plus Jakarta Sans`) untuk prosa chat, `--font-code` (`JetBrains Mono`) + `.mono-nums` untuk harga, R-multiple, argumen tool, dan kode Pine.
  - **Strict Don'ts:** Nol em dash (`—`) di UI copy (`R-02`), nol buzzword AI (`R-09`/`R-15`), wajib state Empty / Streaming+Stop / Error+Retry (`R-27`), `:focus-visible`, dan `Escape`.
- **Parser Markdown AST Ringan Internal (0 Paket npm Baru):**  
  Karena `package.json` belum memiliki renderer Markdown (`marked`/`markdown-it`/`dompurify`), bangun parser token/AST Svelte ringan (`< 15 KB`, **tanpa `innerHTML` mentah / XSS-safe**) yang merender lewat `{#each}` untuk: heading (`h1–h4`), paragraf, bold/italic/strikethrough, inline code, fenced code block (dengan tombol *Copy* + tombol khusus *Buka di Pine Editor* untuk `pine`/`pinescript`), list terurut/tak terurut, blockquote, dan tabel Markdown.

### 5.7 Rancangan Skema SQLite (`CURRENT_SCHEMA_VERSION = 6`) & Peta Modul

Saat ini `CURRENT_SCHEMA_VERSION = 5` ([src-tauri/src/db/migrations.rs:5](file:///home/arthex1204/Koding/trawangan/src-tauri/src/db/migrations.rs#L5)). Migrasi v6 menambahkan 3 tabel terisolasi:

1. **`ai_profiles`**: `id`, `name`, `protocol` (`openai_compat` | `anthropic` | `gemini`), `base_url`, `model`, `api_key_enc` (terenkripsi lokal), `api_key_hint`, `supports_tools`, `supports_vision`, `toolset_profile`, `system_prompt`, `temperature`, `max_tokens`, `is_default`, `created_at`, `updated_at`.
2. **`ai_threads`**: `id`, `title`, `profile_id` (nullable FK `SET NULL`), `symbol_hint`, `timeframe_hint`, `mutation_mode` (`read_only` | `ask` | `autonomous`), `created_at`, `updated_at`.
3. **`ai_messages`**: `id`, `thread_id` (FK `CASCADE`), `role` (`user` | `assistant` | `tool`), `content`, `reasoning_content` (nullable, wajib untuk multi-turn DeepSeek/thinking), `attachments_json` (metadata snapshot non-bloated), `tool_calls_json`, `tool_results_json`, `usage_json` (prompt/completion/cached tokens), `created_at`.

**Struktur Modul yang Direncanakan:**
- **Backend Rust:**
  - `src-tauri/src/crypto_vault.rs` (ekstraksi `seal_secret`/`open_secret` + nonce `getrandom` bersama `broker_bridge`).
  - `src-tauri/src/mcp/catalog.rs` (ekstraksi `JsonSchema` & daftar 27 tool agar dipakai bersama `handler.rs` dan `ai/`).
  - `src-tauri/src/ai/{mod.rs, providers.rs, sse.rs, tool_loop.rs, commands.rs}` + `src-tauri/src/db/ai_chat.rs`.
- **Frontend Svelte 5:**
  - `src/lib/services/aiChatService.ts` (state rune, IPC `Channel`, streaming delta, cancel, thread/profile CRUD).
  - `src/lib/utils/markdownAst.ts` (parser AST ringan XSS-safe `< 15 KB`).
  - `src/lib/components/ai-chat/{AiChatTab.svelte, MessageBubble.svelte, MarkdownView.svelte, ToolCallCard.svelte, MutationConfirmCard.svelte, ContextPill.svelte}`.
  - `src/lib/components/settings/AiChatSettingsTab.svelte` (tab baru di `SettingsModal.svelte` untuk profil LLM, preset 1-klik, test koneksi, model discovery, kebijakan mutasi).

### 5.8 Peta Jalan Implementasi Bertahap & Keputusan Terbuka

- **Fase 1 — Fondasi Custom LLM Hub & Read-Only Live Chat:**  
  Migrasi SQLite v6 + `crypto_vault.rs`, 3 adapter wire protocol (OpenAI-Compat, Anthropic, Gemini) + preset lokal/cloud, SSE parser zero-crate + streaming `Channel`, ekstraksi `catalog.rs` untuk 16 read-only tools + fallback context injection, UI dock *keep-mounted* + parser Markdown AST ringan + i18n 3 bahasa (`jv`, `id`, `en`).
- **Fase 2 — Multimodal Vision, Slash Workflows & Controlled Mutations:**  
  Lampiran *Clean Vision Snapshot* (`capture_chart_snapshot`), 8 `/slash` commands + custom persona, mode `Ask Before Mutate` (kartu konfirmasi inline) + `Autonomous` opt-in untuk 11 mutating tools, *Actionable Cards* (Pine dry-run → `PineEditor`, Plan → Tab `Plan`).
- **Fase 3 — Produktivitas Lanjutan & Optimasi Biaya:**  
  Pencarian/ekspor riwayat thread ke Markdown, indikator estimasi token & cache hit rate (`usage`), optimasi prompt caching Anthropic, penyempurnaan *Dynamic Toolset Profiles* untuk model lokal kecil.

**Keputusan Terbuka Sebelum Perumusan ADR & Implementasi:**
1. **Nama Branding Final:** Pilih antara **`Rembug`** (membumi, aksi dialog), **`Kresna`** (lakon pewayangan + *Kaca Benggala* + kusir `ADR-0031`), atau **`Titen`** (sains empiris pola *Ilmu Titen*) — atau kombinasi (`Rembug` sebagai tab + `Kresna` sebagai persona default).
2. **Visibilitas Awal di `RightDockRail`:** Apakah ikon tab AI Chat langsung terlihat di dock kanan (dengan empty state panduan setup singkat saat belum ada profil LLM), atau tersembunyi default seperti tab `Order` sampai diaktifkan di Settings?
3. **Mode Kebijakan Mutasi Default (setelah profil LLM aktif):** Mulai dari **`Read-Only`** (paling konservatif, selaras `ADR-0034`) atau **`Ask Before Mutate`** (interaktif tapi tetap butuh klik konfirmasi pengguna untuk setiap mutasi)?
4. **Cakupan Kepemilikan Coretan/Alert AI:** Samakan label kepemilikan dengan `'mcp'` / `[MCP]` agar satu tombol *"Resik AI"* membersihkan semuanya, atau pisahkan penanda `'chat'` agar coretan agen eksternal dan AI Chat internal dapat dibersihkan terpisah?
