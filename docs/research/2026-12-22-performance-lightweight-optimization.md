# Riset Optimasi Performa & Penghematan Sumber Daya `trawangan`

**Tanggal:** 2026-12-22  
**Status:** Riset Teknis & Audit Performa Pra-Implementasi  
**Target Repositori:** `KaleksananBarqi/trawangan` (`v0.75.0`)  
**Acuan Guardrail:** [ADR-0003: Core Architecture and Lightweight Guardrails](../adr/0003-core-architecture-and-lightweight-guardrails.md)

**Sumber Primer yang Diverifikasi:**

1. **Basis Kode & Artefak Build `trawangan`:**
   - [package.json](../../package.json), [vite.config.js](../../vite.config.js), [svelte.config.js](../../svelte.config.js)
   - [src-tauri/Cargo.toml](../../src-tauri/Cargo.toml), [src-tauri/tauri.conf.json](../../src-tauri/tauri.conf.json), [src-tauri/src/main.rs](../../src-tauri/src/main.rs), [src-tauri/src/lib.rs](../../src-tauri/src/lib.rs)
   - [src-tauri/src/db/mod.rs](../../src-tauri/src/db/mod.rs), [src-tauri/src/db/candles.rs](../../src-tauri/src/db/candles.rs), [src-tauri/src/commands.rs](../../src-tauri/src/commands.rs), [src-tauri/src/market.rs](../../src-tauri/src/market.rs)
   - [src/routes/+page.svelte](../../src/routes/+page.svelte), [src/lib/components/WatchlistPanel.svelte](../../src/lib/components/WatchlistPanel.svelte), [src/lib/components/chart.css](../../src/lib/components/chart.css)
   - [src/lib/services/telemetryService.ts](../../src/lib/services/telemetryService.ts), [src/lib/services/priceScaleOverlayController.ts](../../src/lib/services/priceScaleOverlayController.ts), [src/lib/services/market/index.ts](../../src/lib/services/market/index.ts), [src/lib/services/market/derivativesTelemetryService.ts](../../src/lib/services/market/derivativesTelemetryService.ts), [src/lib/services/persistence/index.ts](../../src/lib/services/persistence/index.ts)
   - Artefak build lokal: `build/_app/immutable/nodes/2.dbqEEgLJ.js` (5.1 MB), `build/_app/immutable/assets/2.SPVCRU1h.css` (476 KB)
   - [ADR-0003](../adr/0003-core-architecture-and-lightweight-guardrails.md)

2. **Dokumentasi Resmi Eksternal (Primary Sources):**
   - **SQLite PRAGMA & WAL Performance:** [SQLite WAL Mode](https://www.sqlite.org/wal.html), [PRAGMA synchronous](https://www.sqlite.org/pragma.html#pragma_synchronous), [PRAGMA cache_size & temp_store](https://www.sqlite.org/pragma.html#pragma_cache_size)
   - **Tauri v2 App Size & Performance:** [Tauri v2 App Size Optimization](https://v2.tauri.app/concept/size/), [Tauri v2 Async Commands](https://v2.tauri.app/develop/calling-rust/#async-commands)
   - **Vite / Rollup Code Splitting:** [Vite Build Options & manualChunks](https://vite.dev/config/build-options.html)
   - **MDN Web Performance:** [Page Visibility API (`document.hidden`)](https://developer.mozilla.org/en-US/docs/Web/API/Page_Visibility_API), [`backdrop-filter` Compositing Cost](https://developer.mozilla.org/en-US/docs/Web/CSS/backdrop-filter)
   - **Rust `reqwest` Compression:** [`reqwest` 0.12 Optional Features (`gzip`, `brotli`)](https://docs.rs/reqwest/0.12/reqwest/#optional-features)

---

## 1. Ringkasan Eksekutif

Berdasarkan audit langsung terhadap kode sumber dan artefak build `v0.75.0`, `trawangan` memiliki fondasi arsitektur yang sangat sehat (Tauri v2 + Rust + Svelte 5 Runes + WebGL2 Vela + SQLite lokal). Namun, pertumbuhan fitur pesat hingga `v0.75.0` (Rembug AI, Broker Bridge MT5/Binance/Bitunix, 37 tema, Pine IDE, Multi-Chart, Snapshot Studio) memunculkan **6 bottleneck utama** yang langsung membebani *cold startup time*, konsumsi CPU saat idle, beban GPU compositor, RAM, dan ukuran biner terhadap *Hard Resource Budgets* di [ADR-0003 §3](../adr/0003-core-architecture-and-lightweight-guardrails.md) (Idle RAM `60–80 MB`, Heavy Load `<= 150 MB`, Binary `<= 20 MB`, Cold Startup `< 1.0s`, stabil `60–120 FPS`).

Lima temuan berdampak paling besar:

1. **Bundle JS Monolitik 5.1 MB + 476 KB CSS Dimuat Sekaligus di Cold Boot:**  
   Hasil build di `build/_app/immutable/nodes/2.dbqEEgLJ.js` berukuran **5.1 MB** (1 file tunggal) karena seluruh modal berat, `PineEditor` (beserta CodeMirror 6), `SettingsModal` (12 tab), `IndicatorModal` (beserta `indicatorPresets.ts` 112.8 KB), `SymbolSearchModal` (`idxCatalog.ts` 38.7 KB), `SnapshotPreviewModal` (`chartSnapshotService.ts` 71.2 KB), dan `Mt5SetupTutorialModal` (`mt5BridgeAdvisorTemplate.ts` 55.5 KB) diimpor statis di [src/routes/+page.svelte:3-25](../../src/routes/+page.svelte#L3-L25).
2. **CPU & Jaringan Tidak Pernah Idle karena Loop `rAF` 60–144Hz dan Polling Tanpa `document.hidden`:**  
   [TelemetryService](../../src/lib/services/telemetryService.ts#L76-L89) menjalankan loop `requestAnimationFrame` permanen untuk menghitung FPS, menembak REST ping setiap **4 detik** (termasuk endpoint JSON besar seperti `trading_pairs` Bitunix dan `allMids` Hyperliquid), dan memanggil IPC `get_process_memory` setiap **2.5 detik** — semuanya tetap menyala bahkan saat jendela diminimalkan atau chart diam.
3. **28 Deklarasi `backdrop-filter: blur(...)` di Atas WebGL2 Canvas:**  
   Terdapat 28 aturan `backdrop-filter` di 20 file, termasuk 5 di [chart.css](../../src/lib/components/chart.css#L63-L429) dan `blur(16px)` di [DrawingToolbar.svelte:1349](../../src/lib/components/DrawingToolbar.svelte#L1349). Di WebKitGTK (Linux) dan WebView2, `backdrop-filter` yang menimpa `<canvas>` WebGL2 memicu *GPU framebuffer readback & offscreen blur pass* pada setiap frame render.
4. **Penalti Global JIT di Linux (`JSC_useDFGJIT=0` + `JSC_useConcurrentJIT=0`):**  
   Workaround stabilitas WebKitGTK di [src-tauri/src/lib.rs:22-25](../../src-tauri/src/lib.rs#L22-L25) dan [src-tauri/src/main.rs:8-14](../../src-tauri/src/main.rs#L8-L14) mematikan tier-2/3 optimizing JIT (DFG & FTL) secara global di seluruh proses WebView, bukan hanya di Worker. Dampaknya makin terasa karena JS harus mem-parsing bundle 5.1 MB tanpa optimizing JIT.
5. **SQLite WAL Belum Di-Tuning + Cache Candle Tanpa Batas + Kompresi HTTP Nonaktif:**  
   [db/mod.rs:50-55](../../src-tauri/src/db/mod.rs#L50-L55) hanya menyetel `journal_mode = WAL` tanpa `synchronous = NORMAL`, `cache_size`, `temp_store = MEMORY`, atau `busy_timeout`; tabel `candles` ([db/candles.rs](../../src-tauri/src/db/candles.rs)) belum memiliki retensi/pruning sehingga ukuran DB tumbuh tanpa batas; dan `reqwest` di [Cargo.toml:32](../../src-tauri/Cargo.toml#L32) belum mengaktifkan `gzip`/`brotli`.

---

## 2. Analisis Mendalam per Lapisan Sistem

### 2.1 Frontend Bundle Size, Code Splitting & Cold Startup (Impact: Sangat Tinggi)

#### Fakta Primer
- **Artefak Build Saat Ini:**
  - `build/_app/immutable/nodes/2.dbqEEgLJ.js`: **5.1 MB** (seluruh halaman `+page.svelte` dan hampir seluruh dependency masuk ke satu chunk utama).
  - `build/_app/immutable/assets/2.SPVCRU1h.css`: **476 KB**.
  - Total chunk terpisah di `build/_app/immutable/chunks/` hanya **208 KB** (terbesar 56 KB).
- **Penyebab Utama di [src/routes/+page.svelte:3-25](../../src/routes/+page.svelte#L3-L25):**
  Seluruh komponen modal, drawer, dan fitur sekunder diimpor secara statis (*eager import*) pada top-level:
  - `PineEditor.svelte` (40.7 KB) → menarik seluruh paket **CodeMirror 6** (`codemirror`, `@codemirror/view`, `@codemirror/state`, `@codemirror/language`, `@codemirror/commands`).
  - `SettingsModal.svelte` → menarik 12 tab pengaturan sekaligus, termasuk `AppearanceTab.svelte` (100.6 KB), `BrokerExecutionTab.svelte` (56.2 KB), `AboutTab.svelte` (38.3 KB + `attributions.ts` 20.5 KB), `Mt5SetupTutorialModal.svelte` (33.4 KB + `mt5BridgeAdvisorTemplate.ts` 55.5 KB).
  - `IndicatorModal.svelte` (32.8 KB) → menarik `indicatorPresets.ts` (**112.8 KB** string Pine Script mentah).
  - `SymbolSearchModal.svelte` (50.3 KB) → menarik `idxCatalog.ts` (**38.7 KB** daftar saham IDX).
  - `SnapshotPreviewModal.svelte` (71.1 KB) → menarik `chartSnapshotService.ts` (**71.2 KB**).
  - Modal jarang dipakai lain: `CreateAlertModal.svelte` (37.6 KB), `IndicatorSettingsModal.svelte` (26.5 KB), `DrawByHoldingModal.svelte` (24.5 KB), `ReplayBar.svelte` (21.4 KB), `ShortcutCheatsheetModal.svelte` (16.2 KB), `StartupTutorialModal.svelte` (13.8 KB), `BottomTradingDrawer.svelte` (32.6 KB), `DiagnosticConsoleDrawer.svelte` (17.1 KB).
- **Mount Tidak Perlu di [WatchlistPanel.svelte:565-600](../../src/lib/components/WatchlistPanel.svelte#L565-L600):**
  `TradePlanTab` (34.5 KB + 6 sub-komponen ~110 KB) dan `RembugTab` (31.1 KB + 10 sub-komponen) langsung ter-mount sejak detik 0 dalam `<div class:hidden>` meski pengguna tidak pernah membuka tab `plan` atau `chat`, dan keduanya menerima prop `{currentPrice}` yang berubah tiap tick.

#### Rekomendasi Optimasi
1. **Dynamic `import()` untuk Seluruh Modal, Drawer & Pine Editor:**
   Gunakan pola lazy component loader Svelte 5 (mis. memuat `SettingsModal`, `IndicatorModal`, `SymbolSearchModal`, `SnapshotPreviewModal`, `PineEditor`, `BottomTradingDrawer`, `DiagnosticConsoleDrawer`, `CreateAlertModal`, `ShortcutCheatsheetModal`, `DrawByHoldingModal`, `StartupTutorialModal` hanya saat `isOpen === true` pertama kali).
2. **Dynamic `import()` untuk Data Statis Besar:**
   Pindahkan impor `INDICATOR_PRESETS` (112.8 KB), `IDX_STOCK_TUPLES` (38.7 KB), `mt5BridgeAdvisorTemplate` (55.5 KB), dan `UPSTREAM_ATTRIBUTION_LEDGER` (20.5 KB) ke `await import(...)` saat tab/modal terkait dibuka.
3. **Mount-Once Guard pada Tab Keep-Mounted di `WatchlistPanel.svelte`:**
   Tambahkan flag `hasOpenedPlan` dan `hasOpenedChat` (mulai `false`, menjadi `true` saat tab pertama kali dipilih). Tab tetap *keep-mounted* setelah dibuka agar draf/stream tidak hilang, tetapi **0 KB DOM & 0 reaktivitas** saat tidak pernah dibuka. Saat `isActive === false`, hindari meneruskan prop high-frequency seperti `currentPrice` ke pohon komponen tersembunyi.
4. **Konfigurasi `build.rollupOptions.output.manualChunks` di [vite.config.js](../../vite.config.js):**
   Pisahkan vendor besar (`vela`, `pinets`, `codemirror`, `lucide`) agar tidak menyatu ke entry node `2.*.js` dan dapat dimuat *on-demand*.

**Estimasi Dampak:** Penurunan ukuran JS entry cold boot dari **5.1 MB → ~1.5–2.2 MB** (turun 55–70%), memangkas waktu parse/compile JS awal dan RAM WebView saat idle.

---

### 2.2 CPU Idle, Background Polling & Timer Consolidation (Impact: Tinggi)

#### Fakta Primer
1. **Loop `rAF` Tanpa Henti di [telemetryService.ts:113-146](../../src/lib/services/telemetryService.ts#L113-L146):**
   `initFpsLoop()` memanggil `requestAnimationFrame(tick)` terus-menerus sejak `StatusBar` berlangganan. Ini memaksa WebView membangunkan *main thread* dan compositor 60–144 kali/detik meski chart sedang diam total atau jendela di-minimize.
2. **REST Ping Setiap 4 Detik ke Endpoint Berat di [telemetryService.ts:81-83, 225-256](../../src/lib/services/telemetryService.ts#L225-L256):**
   - `bitunix`: menarik `GET /api/v1/futures/market/trading_pairs` (payload daftar seluruh pair futures!) setiap 4 detik.
   - `hyperliquid`: `POST {"type":"allMids"}` (payload seluruh mid-price koin!) setiap 4 detik.
   - `yahoo`: `GET /v8/finance/chart/GC=F?interval=1d&range=1d` setiap 4 detik.
   - `dukascopy`: mengunduh file biner `.bi5` setiap 4 detik.
   - Semuanya lewat `universalFetch` → Tauri IPC `http_get`/`http_post` → alokasi `String` di Rust → serialisasi IPC → parsing di JS.
3. **IPC Memori Setiap 2.5 Detik di [telemetryService.ts:87-89](../../src/lib/services/telemetryService.ts#L87-L89) & [commands.rs:392-516](../../src-tauri/src/commands.rs#L392-L516):**
   Memanggil `invoke('get_process_memory')` setiap 2.5 detik tanpa jeda saat idle/hidden. Di Linux, `read_linux_process_tree_memory` melakukan `fs::read_dir("/proc/{pid}/task")` dan membaca banyak file `/proc/{pid}/status` secara sinkron di thread command Tauri. Selain itu, `telemetryService.ts:194` memanggil `await import('@tauri-apps/api/core')` di dalam setiap pemanggilan `measureMemory()` alih-alih menyimpan referensi `invoke` sekali.
4. **Fragmentasi Timer `setInterval` di UI & Service:**
   Terdeteksi minimal **6 timer paralel** yang aktif terus saat sesi normal:
   - `StatusBar.svelte:87` (`1000ms` jam)
   - `MarketSessionsPill.svelte:52` (sesi pasar)
   - `NextEventPill.svelte:55` (countdown event)
   - `TimezonePickerPill.svelte:49` (jam zona waktu)
   - `EventsTab.svelte:126` (countdown tab event)
   - `derivativesTelemetryService.ts:215` (`1000ms` countdown funding + `15000ms` 3x parallel REST fetch di `fetchBinanceFutures`)
   - `market/index.ts:510` (polling loop watchlist & ticker)
   Tidak ada mekanisme global `visibilitychange` (`document.hidden`) untuk menurunkan frekuensi atau menjeda loop UI saat jendela tertutup/minimized.

#### Rekomendasi Optimasi
1. **Visibility-Aware Telemetry & Lazy FPS Sampling:**
   - Pasang listener `document.addEventListener('visibilitychange', ...)` di `TelemetryService`: saat `document.hidden === true`, hentikan `rafId`, `pingTimer`, dan `memoryTimer` sepenuhnya; lanjutkan saat jendela kembali terlihat.
   - Ubah pengukuran FPS dari loop `rAF` 100% kontinu menjadi **burst sampling** (mis. ukur selama 600ms setiap 2–3 detik saat tidak ada interaksi aktif, dan aktif kontinu hanya saat pan/zoom/drag atau saat tooltip/diagnostic dibuka) — atau beri opsi menampilkan FPS on-demand.
   - Perpanjang interval `measureMemory()` dari `2.5s` → `5s–10s`, cache fungsi `invoke` sekali saja, dan jalankan `read_linux_process_tree_memory` di `async fn` + `spawn_blocking` agar tidak pernah menahan thread IPC.
2. **Ringankan Endpoint Ping & Perpanjang Interval:**
   - Naikkan interval `pingTimer` dari `4s` → `10s–15s` (atau gunakan `HEAD` request / endpoint ringan khusus server time; hindari menarik payload `trading_pairs` penuh atau `allMids` hanya untuk cek RTT!).
   - Jika WebSocket aktif sudah menerima heartbeat/pong atau tick baru dalam 5 detik terakhir, `isOnline` sudah terbukti sehat sehingga HTTP ping bisa di-skip/backoff.
3. **Konsolidasi Shared UI Clock Ticker (`1s` & `60s`):**
   - Satukan timer `StatusBar`, `TimezonePickerPill`, `MarketSessionsPill`, `NextEventPill`, dan `derivativesTelemetryService` countdown ke satu service `uiClockService` (1 `setInterval(1000)` tunggal yang otomatis pause saat `document.hidden`).
4. **Background Throttling pada Polling Market & Derivatives:**
   - Saat `document.hidden === true`, perlambat `derivativesTelemetryService` (`15s` → pause total karena hanya elemen visual header) dan turunkan cadence polling watchlist non-alert di `market/index.ts` (tetap pertahankan polling untuk simbol yang punya `PriceAlert` aktif).

**Estimasi Dampak:** Penurunan wake-up CPU saat idle sebesar **70–90%**, pengurangan trafik REST latar belakang secara drastis, dan baterai laptop jauh lebih awet.

---

### 2.3 GPU Compositor & WebGL2 Overhead (`backdrop-filter`) (Impact: Sedang–Tinggi)

#### Fakta Primer
- Ditemukan **28 deklarasi `backdrop-filter`** di 20 file CSS/Svelte, termasuk elemen yang **selalu tampil di atas kanvas WebGL2**:
  - [src/lib/components/chart.css](../../src/lib/components/chart.css): baris `63` (`blur(8px)`), `85` (`blur(10px)`), `154` (`grayscale(0.4)`), `240` (`blur(10px)`), `329` (`blur(8px)`), `429` (`blur(4px)`).
  - [src/lib/components/DrawingToolbar.svelte:1349](../../src/lib/components/DrawingToolbar.svelte#L1349): `blur(16px)`.
  - [src/lib/components/ChartContextMenu.svelte:554](../../src/lib/components/ChartContextMenu.svelte#L554): `blur(16px)`.
  - [src/lib/components/ReplayBar.svelte:520](../../src/lib/components/ReplayBar.svelte#L520): `blur(14px)`.
  - [src/lib/components/AlertNotificationToast.svelte:140](../../src/lib/components/AlertNotificationToast.svelte#L140) & [SnapshotToast.svelte:159](../../src/lib/components/SnapshotToast.svelte#L159): `blur(12px)`.
- Pada engine WebKitGTK (Linux) maupun WebView2 (Windows dengan GPU terintegrasi), `backdrop-filter: blur()` yang berada di atas `<canvas>` WebGL2 yang di-redraw pada 60–120 FPS memaksa compositor menyalin tekstur WebGL2 ke framebuffer perantara dan menjalankan *Gaussian blur pass* setiap frame. Ini sering menyebabkan micro-stutter saat pan/zoom dan kenaikan penggunaan VRAM/RAM proses GPU.

#### Rekomendasi Optimasi
1. **Hapus `backdrop-filter` pada Overlay Persisten di Atas Kanvas:**
   Ganti permukaan floating/HUD di [chart.css](../../src/lib/components/chart.css), [DrawingToolbar.svelte](../../src/lib/components/DrawingToolbar.svelte), dan [ReplayBar.svelte](../../src/lib/components/ReplayBar.svelte) menjadi warna permukaan solid / high-opacity (`rgba(..., 0.94)` dengan border tipis sesuai token *Neo-Quant Tonal Shell* di `DESIGN.md`).
2. **Sediakan Mode "Reduced Visual Effects / Lite Mode" (Opsional di Settings):**
   Menonaktifkan `backdrop-filter` dan `box-shadow` kompleks lewat satu class CSS root (`html.perf-lite * { backdrop-filter: none !important; }`) untuk perangkat low-end atau Linux Wayland/WebKitGTK.
3. **Isolasi Layout dengan CSS `contain: layout style paint`:**
   Terapkan `contain: strict` atau `contain: layout paint` pada container panel kanan (`WatchlistTab`, `AlertsTab`, `LayersTab`, `RembugTab`) agar pembaruan harga/DOM di panel samping tidak memicu recalculation layout ke area chart.

---

### 2.4 Linux WebKitGTK & JavaScriptCore JIT Workaround (Impact: Tinggi di Linux)

#### Fakta Primer
- Di [src-tauri/src/lib.rs:22-25](../../src-tauri/src/lib.rs#L22-L25) dan [src-tauri/src/main.rs:8-14](../../src-tauri/src/main.rs#L8-L14):
  ```rust
  pub const LINUX_JSC_WORKAROUND_ENVS: &[(&str, &str)] = &[
      ("JSC_useDFGJIT", "0"),
      ("JSC_useConcurrentJIT", "0"),
  ];
  ```
- Workaround ini dipasang untuk mencegah crash `SIGSEGV`/`SIGABRT` pada `WebKitWebProcess` saat tier-up JIT di dalam Web Worker PineTS (commit `0b2abf9`).
- **Konsekuensi Performa:** Mematikan `JSC_useDFGJIT=0` secara otomatis juga mematikan **FTL JIT** (tier optimasi tertinggi JavaScriptCore) di **seluruh** konteks JS — termasuk *main thread*, engine Vela WebGL2 JS bridge, parser JSON/plan, dan reaktivitas Svelte 5. Akibatnya, kode hot-path JS berjalan di Baseline JIT / LLInt (bisa 3x–10x lebih lambat untuk komputasi loop padat).

#### Rekomendasi Optimasi
1. **Uji Narrowing Flag JIT di Linux:**
   Lakukan benchmark & stress-test PineTS Worker pada target WebKitGTK dengan kombinasi yang lebih sempit:
   - Uji `JSC_useFTLJIT=0` + `JSC_useConcurrentJIT=0` (tetap mengaktifkan **DFG JIT** yang memberi lonjakan kecepatan besar tanpa tier FTL B3/Air yang paling sering memicu crash di Linux).
   - Catat hasil stabilitas di `WebProcessReloadGuard` (yang sudah terpasang di `lib.rs:65-139`).
2. **Kurangi Beban JS di Main Thread (Sinergi dengan §2.1 & §2.5):**
   Selama workaround JIT masih diperlukan di Linux, mengecilkan bundle JS (dari 5.1 MB) dan memindahkan operasi berat (seperti agregasi/resampling candle, filter katalog besar, dan kompresi HTTP) ke Rust Core memberikan dampak terasa paling signifikan bagi pengguna Linux.

---

### 2.5 Rust Core, SQLite Persistence & IPC Throughput (Impact: Sedang–Tinggi)

#### Fakta Primer
1. **PRAGMA SQLite Belum Optimal untuk WAL ([src-tauri/src/db/mod.rs:50-55](../../src-tauri/src/db/mod.rs#L50-L55)):**
   Saat ini hanya menjalankan:
   ```sql
   PRAGMA foreign_keys = ON;
   PRAGMA journal_mode = WAL;
   ```
   Tanpa `PRAGMA synchronous = NORMAL;`, SQLite tetap memakai default `FULL` yang melakukan `fsync()` ekstra pada setiap transaksi tulis (mis. saat auto-save drawings, update workspace, atau cache candles).
2. **Tabel `candles` Tanpa Batas Retensi / Pruning ([src-tauri/src/db/candles.rs:16-60](../../src-tauri/src/db/candles.rs#L16-L60)):**
   Setiap pemanggilan `fetch_candles` untuk timeframe `>= 1m` menyisipkan batch candle ke tabel `candles` tanpa mekanisme pembersihan baris lama atau batas kapasitas per `(symbol, timeframe)`. Seiring bulan pemakaian lintas banyak simbol/exchange, file `trawangan.db` dan WAL akan membengkak dan memperlambat query serta memperbesar page cache RAM.
3. **Single `Mutex<Connection>` Dipakai Langsung di Dalam `async fn` ([src-tauri/src/commands.rs:55-123](../../src-tauri/src/commands.rs#L55-L123)):**
   - `fetch_candles` (sebuah `async fn` di runtime Tokio) mengunci `db.conn.lock()` dan menjalankan `cache_candles` (transaksi tulis ratusan baris SQLite) secara sinkron di thread worker Tokio.
   - Seluruh command baca & tulis (workspace, drawings, alerts, plans, Rembug AI, broker bridge) berebut satu `Mutex<Connection>` tunggal. Padahal dengan `journal_mode = WAL`, SQLite mendukung **pembaca konkuren bersamaan dengan 1 penulis** (seperti pola `with_readonly_db` yang sudah dipakai di `src-tauri/src/mcp/data.rs`!).
4. **`reqwest::Client` Tanpa Kompresi HTTP ([src-tauri/Cargo.toml:32](../../src-tauri/Cargo.toml#L32) & [src-tauri/src/market.rs:21-26](../../src-tauri/src/market.rs#L21-L26)):**
   `reqwest = { version = "0.12", features = ["json"] }` tidak mengaktifkan fitur `gzip` atau `brotli`. Respons klines, ticker, dan daftar simbol dari exchange umumnya berformat JSON yang sangat repetitif; tanpa `Accept-Encoding: gzip`, bandwidth dan alokasi buffer `String` di Rust & IPC bisa 4x–6x lebih besar dari seharusnya.

#### Rekomendasi Optimasi
1. **Tambahkan PRAGMA Tuning Standar WAL di [src-tauri/src/db/mod.rs:51-54](../../src-tauri/src/db/mod.rs#L51-L54):**
   ```sql
   PRAGMA foreign_keys = ON;
   PRAGMA journal_mode = WAL;
   PRAGMA synchronous = NORMAL;
   PRAGMA temp_store = MEMORY;
   PRAGMA cache_size = -16000;
   PRAGMA busy_timeout = 5000;
   ```
   *(Catatan: `synchronous = NORMAL` pada mode WAL dijamin crash-safe terhadap kerusakan database oleh dokumentasi resmi SQLite, dan memangkas latensi write secara signifikan.)*
2. **Tambahkan Retention Policy & Periodic Pruning pada Cache `candles`:**
   - Terapkan batas maksimum mis. `2.000–3.000` bar terbaru per `(symbol, timeframe)` atau TTL `30 hari` untuk candle yang tidak pernah diakses, dijalankan ringan secara asinkron (mis. 1x saat startup di background task `tokio::spawn` setelah delay 15 detik, ditambah `PRAGMA optimize;` sebelum exit).
3. **Pindahkan Operasi SQLite Berat dari Tokio Async Thread & Kurangi Lock Contention:**
   - Pada `fetch_candles`, jalankan `cache_candles` secara fire-and-forget di background (`tokio::task::spawn_blocking`) agar respons candle segera kembali ke frontend tanpa menunggu transaksi disk selesai!
   - Pertimbangkan memisahkan koneksi read-only pool ringan (atau `Connection` khusus baca) untuk query paralel saat startup/Rembug agar tidak saling blok dengan penulisan `cache_candles` atau `save_drawings`.
4. **Aktifkan `gzip` pada `reqwest` di `src-tauri/Cargo.toml`:**
   Ubah menjadi `reqwest = { version = "0.12", features = ["json", "gzip"] }` (dampak ukuran binary sangat kecil dibanding penghematan bandwidth & latensi jaringan 70–80% pada payload JSON exchange).

---

### 2.6 Ukuran Binary Installer & Dependency Hygiene (Impact: Sedang, Kritis untuk Batas 20 MB ADR-0003)

#### Fakta Primer
1. **Duplikasi Paket Icon di [package.json:22 & 31](../../package.json#L22-L31):**
   - `"@lucide/svelte": "^1.53.0"` → aktif dipakai di seluruh `src/`.
   - `"lucide-svelte": "^1.0.1"` → **0 file di `src/` yang mengimpornya** (dead dependency).
2. **`devtools` Aktif Permanen di Build Release:**
   - [src-tauri/Cargo.toml:22](../../src-tauri/Cargo.toml#L22): `tauri = { version = "2", features = ["devtools"] }`
   - [src-tauri/tauri.conf.json:22](../../src-tauri/tauri.conf.json#L22): `"devtools": true`
   Mengaktifkan `devtools` pada build produksi menambah ukuran biner dan eksposur inspector WebView di release.
3. **`tokio` Memakai `features = ["full"]` ([src-tauri/Cargo.toml:31](../../src-tauri/Cargo.toml#L31)):**
   Menarik fitur yang tidak dipakai (seperti `io-std`, `signal`, `process`, `fs` jika tidak diperlukan), menambah waktu compile dan ukuran binary.
4. **Profile Release `opt-level = 3` ([src-tauri/Cargo.toml:52-57](../../src-tauri/Cargo.toml#L52-L57)):**
   `opt-level = 3` memaksimalkan *inlining* dan *loop unrolling* yang memperbesar ukuran biner. Jika ukuran biner rilis `v0.75.0` mendekati hard limit **20 MB** ([ADR-0003 §3](../adr/0003-core-architecture-and-lightweight-guardrails.md)), beralih ke `opt-level = "s"` (atau mempertahankan `opt-level = 3` hanya untuk crate lokal dan `"s"` untuk dependency via `[profile.release.package."*"]`) adalah kompromi ideal antara kecepatan dan ukuran biner.

#### Rekomendasi Optimasi
1. Hapus `"lucide-svelte"` dari `package.json` dan bersihkan `package-lock.json`.
2. Pindahkan fitur `devtools` di `src-tauri/Cargo.toml` ke optional feature (mis. `[features] devtools = ["tauri/devtools"]`) dan hapus `"devtools": true` dari `tauri.conf.json` produksi (buka hanya via `#[cfg(debug_assertions)]` di `lib.rs` jika dibutuhkan saat dev).
3. Ganti `tokio = { version = "1", features = ["full"] }` menjadi fitur minimal yang benar-benar dipakai (`rt-multi-thread`, `macros`, `sync`, `time`, `net`, `io-util`, plus `process` jika dipakai `updater.rs`).
4. Audit folder `static/` (235 file) untuk memastikan ikon/aset tidak duplikat atau terlalu besar, serta aktifkan optimasi SVG jika belum dikompresi.

---

## 3. Matriks Prioritas Eksekusi (Roadmap)

| Prioritas | Item Optimasi | Area | Usaha | Dampak Utama |
| :--- | :--- | :--- | :--- | :--- |
| **P0 (Quick Win)** | Hapus `lucide-svelte` duplikat, gate `devtools` hanya untuk debug, pangkas `tokio` features, aktifkan `reqwest` `gzip` | Build / Rust | Rendah (0.5 hari) | Ukuran biner lebih ramping, fetch REST 70–80% lebih hemat bandwidth |
| **P0 (Quick Win)** | Tambahkan SQLite WAL PRAGMA (`synchronous = NORMAL`, `cache_size = -16000`, `temp_store = MEMORY`, `busy_timeout = 5000`) + fire-and-forget `cache_candles` via `spawn_blocking` | Rust / SQLite | Rendah (0.5 hari) | Write disk & load chart lebih responsif, bebas block Tokio worker |
| **P0 (Quick Win)** | Visibility pause (`document.hidden`) di `TelemetryService`, hentikan `rAF` kontinu saat idle, perbaiki endpoint ping berat (`bitunix`/`hyperliquid`/`dukascopy`), konsolidasi UI clock | Frontend / CPU | Rendah–Sedang (1 hari) | CPU idle turun 70–90%, hemat baterai, nol spam REST 4-detikan |
| **P1 (High Impact)** | Lazy-load modal berat, `PineEditor` (CodeMirror 6), `SettingsModal`, `IndicatorModal` (`indicatorPresets.ts`), `SymbolSearchModal` (`idxCatalog.ts`), `SnapshotPreviewModal` + Vite `manualChunks` | Frontend / Bundle | Sedang (2–3 hari) | Bundle entry turun dari **5.1 MB → ~1.5–2.2 MB**, cold startup & idle RAM turun drastis |
| **P1 (High Impact)** | Mount-once guard pada `TradePlanTab` & `RembugTab` di `WatchlistPanel.svelte` + hapus `backdrop-filter` di overlay persisten atas WebGL2 (`chart.css`, `DrawingToolbar`, `ReplayBar`) | Frontend / GPU | Rendah–Sedang (1 hari) | FPS pan/zoom lebih stabil, VRAM/RAM WebView lebih rendah |
| **P2 (Deepening)** | Retention/pruning otomatis tabel `candles` SQLite + `PRAGMA optimize` saat exit | Rust / SQLite | Sedang (1 hari) | Cegah pembengkakan `trawangan.db` jangka panjang |
| **P2 (Deepening)** | Eksperimen narrowing flag Linux JSC (`JSC_useFTLJIT=0` vs `JSC_useDFGJIT=0`) + benchmark stabilitas PineTS Worker | Linux / WebKitGTK | Sedang (1–2 hari) | Potensi akselerasi JS 3x–5x di Linux tanpa mengorbankan crash-safety |

---

## 4. Rencana Pengukuran & Verifikasi (Before vs After)

Agar setiap tahap optimasi terukur objektif terhadap target [ADR-0003 §3](../adr/0003-core-architecture-and-lightweight-guardrails.md), catat 5 metrik berikut sebelum dan sesudah tiap gelombang implementasi:

1. **Ukuran Bundle Cold Boot:** Ukuran total file JS & CSS pada initial load di `build/_app/immutable/nodes/` (`npm run build`). Baseline saat ini: **`5.1 MB` JS + `476 KB` CSS**.
2. **Cold Startup Time:** Waktu dari eksekusi biner hingga event pertama WebGL2 chart interaktif (diukur via `performance.now()` di `Chart.svelte` saat candle pertama selesai ter-render). Target: **`< 1.0s`**.
3. **Idle CPU & RAM (5 menit setelah boot, 1 chart aktif, tanpa interaksi):** Diukur via `get_process_memory` / `htop` / Task Manager. Target RAM: **`60–80 MB`**, Idle CPU: **`< 1–2%`**.
4. **Heavy Load RAM & FPS (4-Grid Chart + 10 Indikator + Pan/Zoom cepat):** Diukur via telemetri FPS & memori. Target: **`<= 150 MB`**, stabil **`60–120 FPS`**.
5. **Ukuran Binary Release:** Ukuran artefak `src-tauri/target/release/tauri-app` dan paket installer `.AppImage`/`.deb`/`.exe`. Target: **`<= 20 MB`**.
