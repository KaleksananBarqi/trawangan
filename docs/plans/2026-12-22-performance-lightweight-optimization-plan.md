# Rencana Eksekusi Optimasi Performa & Penghematan Sumber Daya (`trawangan`)

- **Tanggal Rencana:** 22 Desember 2026
- **Baseline:** `v0.75.0` (commit `0b2abf9`)
- **Dokumen Riset Acuan:** [2026-12-22-performance-lightweight-optimization.md](../research/2026-12-22-performance-lightweight-optimization.md)
- **Guardrail Wajib:** [ADR-0003](../adr/0003-core-architecture-and-lightweight-guardrails.md) — Idle RAM `60–80 MB`, Heavy Load `<= 150 MB`, Binary `<= 20 MB`, Cold Startup `< 1.0s`, stabil `60–120 FPS`, nol dependency bloat baru.
- **Format Dokumen:** *Agent-ready execution plan* — dipecah menjadi **5 Gelombang (13 Tiket)** yang bisa dieksekusi bertahap di IDE lokal dengan gerbang verifikasi terukur di setiap akhir gelombang.

---

## 0. Baseline Pengukuran (Wajib Dicatat Sebelum Gelombang 1)

Sebelum menyentuh kode, catat angka baseline lokal di terminal agar setiap gelombang bisa dibandingkan secara objektif:

```bash
# 1. Baseline frontend bundle
npm run build
ls -lh build/_app/immutable/nodes/ build/_app/immutable/assets/

# 2. Baseline Rust test & TypeScript check
npm run check
npm test
cargo test --manifest-path src-tauri/Cargo.toml

# 3. Baseline ukuran binary release (jika sudah ada atau setelah build)
ls -lh src-tauri/target/release/tauri-app 2>/dev/null || true
```

**Baseline Terverifikasi (`v0.75.0`):**
- `build/_app/immutable/nodes/2.*.js`: **5.1 MB**
- `build/_app/immutable/assets/2.*.css`: **476 KB**
- `build/_app/immutable/chunks/`: **208 KB**

---

## Gelombang 1 (P0 — Quick Wins Rust, Build & Dependency Hygiene)

**Target:** Merampingkan dependensi, mengaktifkan kompresi HTTP, meng-tuning SQLite WAL, dan melepas penulisan cache candle dari jalur kritis async IPC.  
**Risiko:** Sangat rendah. **Estimasi:** 0.5–1 hari.

---

### Tiket 1.1 — Hapus Dead Dependency `lucide-svelte`
- **File:** `package.json`, `package-lock.json`
- **Masalah:** `package.json:31` masih memuat `"lucide-svelte": "^1.0.1"`, padahal hasil audit menunjukkan `0` file di `src/` yang mengimpornya (seluruh komponen memakai `@lucide/svelte` `^1.53.0`).
- **Langkah Eksekusi:**
  1. Verifikasi ulang bahwa tidak ada impor `lucide-svelte` di `src/` maupun `tests/`:
     ```bash
     grep -rn "lucide-svelte" src/ tests/
     ```
  2. Hapus `"lucide-svelte"` dari `dependencies` di `package.json` lalu jalankan `npm install --package-lock-only` (atau `npm uninstall lucide-svelte`).
- **Kriteria Terima:**
  - `npm run check`, `npm test`, dan `npm run build` lulus 100%.

---

### Tiket 1.2 — Gate `devtools` Hanya untuk Debug & Pangkas Fitur `tokio` + Aktifkan `reqwest` `gzip`
- **File:** `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `src-tauri/src/lib.rs`
- **Masalah:**
  - `Cargo.toml:22` selalu menyalakan fitur `devtools` dan `tauri.conf.json:22` menyetel `"devtools": true` pada build release.
  - `Cargo.toml:31` menarik `tokio = { version = "1", features = ["full"] }` padahal hanya 6 fitur yang dipakai (`rt-multi-thread`, `macros`, `sync`, `time`, `net`, `io-util`).
  - `Cargo.toml:32` (`reqwest`) belum mengaktifkan `gzip`, sehingga payload JSON bursa (klines/tickers) ditransfer tanpa kompresi.
- **Langkah Eksekusi:**
  1. Di `src-tauri/Cargo.toml`:
     - Ubah `tauri` menjadi:
       ```toml
       tauri = { version = "2", features = [] }
       ```
       dan tambahkan optional feature:
       ```toml
       [features]
       default = []
       devtools = ["tauri/devtools"]
       ```
     - Ubah `tokio` menjadi fitur spesifik hasil grep codebase:
       ```toml
       tokio = { version = "1", features = ["rt-multi-thread", "macros", "sync", "time", "net", "io-util"] }
       ```
     - Aktifkan `gzip` di `reqwest`:
       ```toml
       reqwest = { version = "0.12", features = ["json", "gzip"] }
       ```
  2. Di `src-tauri/tauri.conf.json:22`:
     - Hapus `"devtools": true` agar build release tidak membuka inspector secara default (saat `cargo tauri dev`, dev mode Tauri v2 tetap bisa membuka devtools via `#[cfg(debug_assertions)]` atau `--features devtools`).
  3. (Opsional untuk `src-tauri/Cargo.toml` `[profile.release]`):
     - Jika ingin ruang headroom lebih lega di bawah batas 20 MB ADR-0003, tambahkan:
       ```toml
       [profile.release.package."*"]
       opt-level = "s"
       ```
       sambil mempertahankan `opt-level = 3` untuk crate inti `tauri-app`.
- **Kriteria Terima:**
  - `cargo check --manifest-path src-tauri/Cargo.toml` dan `cargo test --manifest-path src-tauri/Cargo.toml` lulus tanpa error fitur hilang.
  - `cargo check --manifest-path src-tauri/Cargo.toml --features devtools` juga lulus.
  - Respons HTTP dari `MarketService::get` otomatis mengirim header `Accept-Encoding: gzip` dan mendekode transparan.

---

### Tiket 1.3 — Tuning PRAGMA SQLite WAL & Fire-and-Forget `cache_candles`
- **File:** `src-tauri/src/db/mod.rs`, `src-tauri/src/commands.rs`
- **Masalah:**
  - `src-tauri/src/db/mod.rs:50-55` hanya menyetel `foreign_keys = ON` dan `journal_mode = WAL` (tanpa `synchronous = NORMAL`, `temp_store = MEMORY`, `cache_size`, `busy_timeout`).
  - `src-tauri/src/commands.rs:101-106` menjalankan `cache_candles` secara sinkron di dalam `async fn fetch_candles` sebelum mengembalikan data ke frontend, menahan worker Tokio dan membuat frontend menunggu write disk selesai.
- **Langkah Eksekusi:**
  1. Di `src-tauri/src/db/mod.rs` (`init_connection`):
     ```rust
     conn.execute_batch(
         "PRAGMA foreign_keys = ON;
          PRAGMA journal_mode = WAL;
          PRAGMA synchronous = NORMAL;
          PRAGMA temp_store = MEMORY;
          PRAGMA cache_size = -16000;
          PRAGMA busy_timeout = 5000;",
     )?;
     ```
  2. Tambahkan/perbarui unit test di `src-tauri/src/db/mod.rs` (`test_pragmas_wal_and_foreign_keys_enabled_on_file_db`) untuk memverifikasi `synchronous == 1` (NORMAL), `temp_store == 2` (MEMORY), dan `busy_timeout == 5000`.
  3. Di `src-tauri/src/commands.rs` (`fetch_candles`, baris 100–108):
     - Simpan clone `candles` untuk ditulis ke SQLite secara non-blocking setelah respons siap dikembalikan, atau gunakan `tokio::task::spawn_blocking` dengan `app_handle.state::<DbState>()` (perlu menambah parameter `app: tauri::AppHandle` pada `fetch_candles` agar tidak menahan borrow `State<'_, DbState>` lintas thread) sehingga frontend langsung menerima array candle tanpa menunggu `COMMIT` disk.
  4. Di `src-tauri/src/commands.rs` (`get_process_memory`, baris 392):
     - Ubah menjadi `pub async fn get_process_memory() -> Result<ProcessMemoryInfo, String>` dan bungkus `read_linux_process_tree_memory` di `tokio::task::spawn_blocking` agar I/O `/proc` tidak berjalan di thread utama IPC.
- **Kriteria Terima:**
  - Seluruh unit test Rust di `db` dan `commands` lulus (`cargo test --manifest-path src-tauri/Cargo.toml`).
  - `fetch_candles` tetap menyimpan cache SQLite untuk timeframe `>= 1m` dan fallback offline tetap bekerja saat network error.

---

## Gelombang 2 (P0 — Eliminasi CPU Idle, Spam Ping 4 Detik & Konsolidasi Timer)

**Target:** Menurunkan wake-up CPU saat idle sebesar 70–90%, menghilangkan polling REST berat tiap 4 detik, dan membuat seluruh timer/polling sadar `document.hidden`.  
**Risiko:** Rendah. **Estimasi:** 1–1.5 hari.

---

### Tiket 2.1 — Visibility-Aware `TelemetryService`, Burst FPS Sampling & Ringankan Ping Target
- **File:** `src/lib/services/telemetryService.ts`, `tests/` (unit test baru/update)
- **Masalah:**
  - `initFpsLoop()` (`telemetryService.ts:113-146`) memanggil `requestAnimationFrame` tanpa henti 60–144x/detik.
  - `pingTimer` (`telemetryService.ts:81-83`) memanggil REST setiap 4 detik, termasuk endpoint payload besar (`bitunix` `trading_pairs`, `hyperliquid` `allMids`, `yahoo` chart JSON, `dukascopy` `.bi5` di baris 225–256).
  - `memoryTimer` (`telemetryService.ts:87-89`) memanggil `invoke('get_process_memory')` setiap 2.5 detik dan melakukan `await import('@tauri-apps/api/core')` berulang kali di baris 194.
  - Tidak ada listener `visibilitychange` (`document.hidden`).
- **Langkah Eksekusi:**
  1. **Cache `invoke` sekali saja** sebagai properti private `private cachedInvoke: typeof invoke | null = null`.
  2. **Pasang `visibilitychange` guard** di `start()` dan bersihkan di `stop()`:
     - Saat `document.hidden === true`: batalkan `rafId`, hentikan `pingTimer`, `memoryTimer`, dan burst timer.
     - Saat `document.hidden === false`: hidupkan kembali loop & picu 1x pengukuran segar.
  3. **Ubah `initFpsLoop()` menjadi Burst Sampling:**
     - Alih-alih `rAF` 100% kontinu, jalankan window pengukuran `600ms` lalu jeda `2400ms` (`setTimeout`) sebelum burst berikutnya — kecuali jika sedang ada interaksi aktif (tambahkan metode publik `telemetryService.notifyInteraction()` yang menjaga rAF aktif selama 2 detik setelah pan/zoom/drag).
     - Ini langsung memangkas wake-up `rAF` saat idle hingga **~80%** tanpa kehilangan pembacaan FPS saat chart bergerak.
  4. **Naikkan Interval & Ringankan Ping Target:**
     - Ubah `memoryTimer` dari `2500ms` → `6000ms` (6 detik).
     - Ubah `pingTimer` dari `4000ms` → `12000ms` (12 detik) dengan guard anti-overlap (`if (this.pingInFlight) return;`).
     - Ganti endpoint ping berat di `getPingTarget`:
       - `bitunix`: gunakan endpoint server time/ping ringan atau `HEAD` jika tersedia; hindari `trading_pairs` penuh.
       - `hyperliquid`: ganti `{"type":"allMids"}` dengan payload minimal atau `{"type":"meta"}` / skip jika WebSocket aktif baru menerima frame `< 10s` (tambahkan `telemetryService.reportStreamActivity(providerId)` yang bisa dipanggil dari `streamHealthGuard` untuk mem-bypass HTTP ping saat WS sehat).
       - `dukascopy` & `yahoo`: naikkan backoff ping ke `30000ms` (30 detik) karena bukan bursa 24/7 tick-by-tick crypto.
- **Kriteria Terima:**
  - Unit test di `tests/` memverifikasi: (a) `document.hidden = true` menghentikan semua timer & `rAF`, (b) `stop()` membersihkan semua listener tanpa leak, (c) `pingInFlight` mencegah request bertumpuk.
  - `npm test` & `npm run check` lulus.

---

### Tiket 2.2 — Shared `uiClockService` & Background Throttling untuk Polling Market/Derivatives
- **File:**
  - Baru: `src/lib/services/uiClockService.ts`
  - Edit: `src/lib/components/StatusBar.svelte`, `src/lib/components/statusbar/MarketSessionsPill.svelte`, `src/lib/components/statusbar/NextEventPill.svelte`, `src/lib/components/statusbar/TimezonePickerPill.svelte`, `src/lib/components/right-dock/EventsTab.svelte`, `src/lib/services/market/derivativesTelemetryService.ts`, `src/lib/services/market/index.ts`
- **Masalah:** Minimal 6 timer `setInterval` independen berjalan paralel setiap detik/menit tanpa koordinasi `document.hidden`.
- **Langkah Eksekusi:**
  1. Buat `src/lib/services/uiClockService.ts` yang ringkas (~60 baris):
     - Menyediakan `subscribeSecond(cb: (nowMs: number) => void): () => void` dan `subscribeMinute(cb: (nowMs: number) => void): () => void`.
     - Hanya menjalankan **1 `setInterval(1000)` tunggal** saat subscriber `> 0` dan otomatis berhenti saat subscriber `=== 0` atau saat `document.hidden === true` (lalu langsung memanggil semua listener sekali saat kembali visible).
  2. Migrasikan `StatusBar.svelte:87`, `MarketSessionsPill.svelte:52`, `NextEventPill.svelte:55`, `TimezonePickerPill.svelte:49`, `EventsTab.svelte:126`, dan `countdownTimer` di `derivativesTelemetryService.ts:215` untuk berlangganan ke `uiClockService` (hapus `setInterval` lokal masing-masing).
  3. Di `derivativesTelemetryService.ts:210`:
     - Skip eksekusi `runFetch()` saat `typeof document !== 'undefined' && document.hidden` (karena strip funding/OI hanya tampilan visual di header).
  4. Di `src/lib/services/market/index.ts:565` (`pollTick`):
     - Saat `typeof document !== 'undefined' && document.hidden`, jika ada `activeAlertSymbols`, polling **hanya** simbol yang memiliki alert aktif (lewatkan simbol watchlist non-alert agar hemat bandwidth & CPU saat minimized).
- **Kriteria Terima:**
  - Jumlah `setInterval` aktif saat sesi normal berkurang dari 6+ menjadi 1 UI clock + 1 market polling.
  - Semua test `derivativesTelemetryService.test.ts` dan test market/watchlist lulus 100%.

---

## Gelombang 3 (P1 — Frontend Code Splitting, Lazy Modals & Mount-Once Tabs)

**Target:** Memangkas bundle JS entry cold boot dari **5.1 MB → ~1.5–2.2 MB** (turun 55–70%) dan menghilangkan mount awal komponen yang belum dibuka pengguna.  
**Risiko:** Sedang (perlu menjaga state prop binding & shortcut keyboard tetap mulus). **Estimasi:** 2–3 hari.

---

### Tiket 3.1 — Bungkus Modal & Drawer dengan `{#if}` + Dynamic `import()` di `+page.svelte`
- **File:** `src/routes/+page.svelte` (baris 3–25 & 2315–2770)
- **Masalah:** Seluruh modal (`SettingsModal`, `SymbolSearchModal`, `IndicatorModal`, `SnapshotPreviewModal`, `CreateAlertModal`, `IndicatorSettingsModal`, `DrawByHoldingModal`, `ShortcutCheatsheetModal`, `StartupTutorialModal`) serta drawer/editor (`PineEditor`, `BottomTradingDrawer`, `DiagnosticConsoleDrawer`, `ReplayBar`) diimpor statis di top-level, bahkan sebagian dirender tanpa `{#if}` (`SettingsModal:2518`, `SymbolSearchModal:2541`, `IndicatorModal:2580`).
- **Langkah Eksekusi:**
  1. Buat helper kecil `src/lib/utils/lazyComponent.ts` (atau pola `{#await import(...)}` dengan cache promise di `+page.svelte`) agar setiap komponen hanya di-download/parse **sekali** saat pertama kali dibuka dan instan pada bukaan berikutnya:
     ```ts
     // Contoh pola cache promise per komponen
     let SettingsModalComp = $state<any>(null);
     async function loadSettingsModal() {
       if (!SettingsModalComp) {
         SettingsModalComp = (await import('../lib/components/SettingsModal.svelte')).default;
       }
     }
     ```
  2. Terapkan lazy-loading + kondisional `{#if is...Open}` untuk daftar prioritas berikut (diurutkan dari yang paling berat):
     - **Tier A (Terberat):**
       1. `PineEditor.svelte` (menarik seluruh **CodeMirror 6**) — muat hanya saat `workspaceMode === 'pine'` atau saat user klik "Buka di Pine Editor".
       2. `SettingsModal.svelte` (menarik 12 tab ~400 KB) — muat hanya saat `isSettingsModalOpen`.
       3. `SnapshotPreviewModal.svelte` (71 KB + `chartSnapshotService` 71 KB) — muat hanya saat `isSnapshotPreviewOpen`.
       4. `IndicatorModal.svelte` (33 KB + `indicatorPresets.ts` 113 KB) — muat hanya saat `isIndicatorModalOpen`.
       5. `SymbolSearchModal.svelte` (50 KB + `idxCatalog.ts` 39 KB) — muat hanya saat `isSymbolSearchOpen`.
     - **Tier B (Sekunder):**
       6. `BottomTradingDrawer.svelte` (33 KB) — muat hanya saat `appSettings.executionBridgeEnabled && isBottomDrawerOpen`.
       7. `CreateAlertModal.svelte` (38 KB), `IndicatorSettingsModal.svelte` (27 KB), `DrawByHoldingModal.svelte` (25 KB), `ReplayBar.svelte` (21 KB), `DiagnosticConsoleDrawer.svelte` (17 KB), `ShortcutCheatsheetModal.svelte` (16 KB), `StartupTutorialModal.svelte` (14 KB).
  3. Pastikan di `SettingsModal.svelte` (baris 26–37), 12 sub-tab (`AppearanceTab` 100 KB, `BrokerExecutionTab` 56 KB, `AboutTab` 38 KB, dll.) juga dimuat secara lazy per `activeTab` sehingga membuka Settings tab `General` tidak mem-parsing `AppearanceTab` maupun `Mt5SetupTutorialModal`.
- **Kriteria Terima:**
  - Membuka tiap modal/drawer lewat klik maupun shortcut keyboard (`Ctrl+K`, `Ctrl+,`, `Ctrl+\``, dll.) bekerja tanpa kedipan atau error.
  - `npm run build` memperlihatkan chunk terpisah untuk `PineEditor`/CodeMirror, `SettingsModal`, `IndicatorModal`, `SymbolSearchModal`, dan `SnapshotPreviewModal`.

---

### Tiket 3.2 — Lazy-Load Data Katalog Statis Besar
- **File:**
  - `src/lib/data/indicatorPresets.ts` (112.8 KB) & pemanggilnya (`IndicatorModal.svelte`, `indicatorCatalogService.ts`)
  - `src/lib/data/idxCatalog.ts` (38.7 KB) & pemanggilnya (`SymbolSearchModal.svelte`)
  - `src/lib/data/mt5BridgeAdvisorTemplate.ts` (55.5 KB) & pemanggilnya (`Mt5SetupTutorialModal.svelte`)
  - `src/lib/constants/attributions.ts` (20.5 KB) & pemanggilnya (`AboutTab.svelte`)
- **Langkah Eksekusi:**
  1. Cek seluruh pemanggil keempat file data tersebut via `grep`.
  2. Pastikan tidak ada file yang dimuat di *startup path* (mis. `indicatorCatalogService.ts` atau `instrumentIdentity.ts`) yang mengimpor statis `INDICATOR_PRESETS` atau `IDX_STOCK_TUPLES` secara langsung di top-level jika hanya dibutuhkan saat pencarian/modal dibuka.
  3. Ubah akses katalog menjadi fungsi async `loadIndicatorPresets()` / `loadIdxCatalog()` dengan memoization di memori.
- **Kriteria Terima:**
  - Tidak ada regresi pada pencarian simbol IDX, daftar preset indikator, generator EA MT5, maupun tab About.

---

### Tiket 3.3 — Mount-Once Guard untuk `TradePlanTab` & `RembugTab` di `WatchlistPanel.svelte`
- **File:** `src/lib/components/WatchlistPanel.svelte` (baris 564–601)
- **Masalah:** `TradePlanTab` dan `RembugTab` langsung ter-mount sejak boot awal di dalam `<div class:hidden>` meski pengguna belum pernah membuka tab `plan` atau `chat`, dan keduanya menerima prop `currentPrice` yang berubah setiap tick harga.
- **Langkah Eksekusi:**
  1. Tambahkan state mount-once di `WatchlistPanel.svelte`:
     ```ts
     let hasMountedPlan = $state(false);
     let hasMountedChat = $state(false);

     $effect(() => {
       if (isOpen && activeTab === 'plan') hasMountedPlan = true;
       if (isOpen && activeTab === 'chat') hasMountedChat = true;
     });
     ```
  2. Bungkus `<TradePlanTab>` dengan `{#if hasMountedPlan}` dan `<RembugTab>` dengan `{#if hasMountedChat}` (tetap di dalam `<div class:hidden={activeTab !== ...}>` agar begitu dibuka sekali, draf & stream AI tetap *keep-mounted* sesuai ADR-0035!).
  3. Gunakan lazy `import()` untuk `TradePlanTab.svelte`, `RembugTab.svelte`, dan `OrderExecutionTab.svelte` sehingga bundle mereka juga tidak ikut masuk ke cold boot entry.
  4. Saat tab tidak aktif (`!(isOpen && activeTab === 'plan')`), tahan pembaruan prop `currentPrice` frekuensi tinggi (kirim snapshot harga terakhir yang dibekukan sampai tab aktif lagi).
- **Kriteria Terima:**
  - Cold boot hanya me-mount tab `watchlist` (atau tab terakhir yang aktif).
  - Pindah tab dari `chat` saat streaming LLM ke `watchlist` lalu kembali ke `chat` tetap menjaga stream aktif tanpa terputus.

---

### Tiket 3.4 — Konfigurasi `manualChunks` di `vite.config.js`
- **File:** `vite.config.js`
- **Langkah Eksekusi:**
  1. Tambahkan blok `build.rollupOptions.output.manualChunks` di `vite.config.js`:
     - `vendor-codemirror`: paket `@codemirror/*` dan `codemirror`
     - `vendor-vela`: `@luxalgo/vela` dan `@luxalgo/vela-pinets`
     - `vendor-pinets`: `pinets`
     - `vendor-icons`: `@lucide/svelte`
  2. Jalankan `npm run build` dan ukur ulang ukuran `build/_app/immutable/nodes/2.*.js` serta `build/_app/immutable/assets/2.*.css`.
- **Kriteria Terima:**
  - Ukuran `build/_app/immutable/nodes/2.*.js` turun dari **5.1 MB** menjadi **<= 2.2 MB**.
  - Tidak ada circular chunk warning dari Rollup/Vite.

---

## Gelombang 4 (P1 — GPU Compositor, WebGL2 Overlay & CSS Containment)

**Target:** Menghilangkan stutter GPU/VRAM saat pan/zoom chart di Linux WebKitGTK dan Windows WebView2.  
**Risiko:** Rendah (murni visual/CSS). **Estimasi:** 1 hari.

---

### Tiket 4.1 — Hapus `backdrop-filter: blur(...)` pada Overlay Persisten di Atas WebGL2 Canvas
- **File:**
  - `src/lib/components/chart.css` (baris `63`, `85`, `240`, `329`, `429`)
  - `src/lib/components/DrawingToolbar.svelte` (baris `1349`)
  - `src/lib/components/ReplayBar.svelte` (baris `520`)
  - `src/lib/components/ChartContextMenu.svelte` (baris `554`)
  - `src/lib/components/AlertNotificationToast.svelte` (baris `140`) & `SnapshotToast.svelte` (baris `159`)
- **Masalah:** `backdrop-filter: blur(8px..16px)` di atas `<canvas>` WebGL2 yang di-redraw 60–120 FPS memaksa compositor menyalin framebuffer GPU dan menjalankan blur pass tiap frame.
- **Langkah Eksekusi:**
  1. Pada elemen HUD/toolbar yang **terus menimpa kanvas** (`chart.css`, `DrawingToolbar.svelte`, `ReplayBar.svelte`), hapus `backdrop-filter` dan ganti background menjadi token permukaan *Neo-Quant Tonal Shell* (`var(--bg-panel)` / `color-mix(in srgb, var(--bg-panel) 95%, transparent)` dengan border crisp `1px solid var(--border-subtle)`).
  2. Untuk modal overlay (`SettingsModal`, `IndicatorModal`, `SymbolSearchModal`, dll.), turunkan atau hapus `backdrop-filter` pada `.modal-backdrop` menjadi scrim solid semi-transparan (`rgba(0, 0, 0, 0.62)`), yang jauh lebih ringan saat modal terbuka di atas chart live.
  3. Verifikasi kontras pada tema gelap (`signature`, `pundi_arta`) dan tema terang (`red_folder`, `warta_abang`) agar tetap patuh WCAG.
- **Kriteria Terima:**
  - `grep -rn "backdrop-filter" src/lib/components/chart.css src/lib/components/DrawingToolbar.svelte src/lib/components/ReplayBar.svelte` mengembalikan 0 hasil.
  - Tampilan visual tetap tajam di tema gelap & terang.

---

### Tiket 4.2 — CSS `contain: layout paint` pada Panel Dock Kanan & Opsi "Lite Mode" (Opsional)
- **File:** `src/lib/components/WatchlistPanel.svelte`, `src/lib/components/right-dock/WatchlistTab.svelte`, `src/styles/theme.css`
- **Langkah Eksekusi:**
  1. Tambahkan `contain: layout style;` pada `.right-panel` di `WatchlistPanel.svelte` dan `contain: content;` pada item baris watchlist di `WatchlistTab.svelte` sehingga update harga ticker per-baris tidak memicu recalculation layout ke container chart WebGL2.
  2. (Opsional) Tambahkan toggle `reducedVisualEffects` di `AppSettings` (`GeneralTab`/`SystemTab`) yang menempelkan class `.perf-lite` di `<html>` untuk menonaktifkan seluruh `backdrop-filter` dan animasi transisi CSS pada perangkat low-end.
- **Kriteria Terima:**
  - Tidak ada pemotongan (*clipping*) pada tooltip/dropdown yang keluar dari panel kanan (gunakan `contain: layout style`, bukan `contain: paint` jika ada popover non-portal di dalam panel).

---

## Gelombang 5 (P2 — Deepening: SQLite Candle Retention & Eksperimen Linux JSC JIT)

**Target:** Menjaga ukuran database lokal tetap ramping dalam pemakaian jangka panjang dan memulihkan kecepatan eksekusi JS di Linux secara aman.  
**Risiko:** Sedang (khususnya eksperimen JSC JIT Linux perlu pengujian stabilitas). **Estimasi:** 1.5–2 hari.

---

### Tiket 5.1 — Retention Policy & Pruning Otomatis Tabel `candles` + `PRAGMA optimize`
- **File:** `src-tauri/src/db/candles.rs`, `src-tauri/src/lib.rs`
- **Masalah:** Tabel `candles` (`db/candles.rs`) menyimpan setiap hasil `fetch_candles` tanpa batas jumlah baris per `(symbol, timeframe)` sehingga `trawangan.db` tumbuh terus-menerus.
- **Langkah Eksekusi:**
  1. Tambahkan fungsi `pub fn prune_old_candles(conn: &Connection, max_per_series: usize) -> Result<usize>` di `src-tauri/src/db/candles.rs`:
     - Ambil daftar pasangan unik `(symbol, timeframe)` yang memiliki jumlah baris `> max_per_series` (mis. `max_per_series = 3000`).
     - Untuk tiap seri yang melebihi batas, hapus baris dengan `timestamp` lebih lama dari baris ke-`max_per_series` terbaru dalam 1 transaksi singkat.
  2. Panggil `prune_old_candles` secara asinkron di background (`tokio::spawn` dengan `tokio::time::sleep(Duration::from_secs(15))` + `spawn_blocking`) dari `setup()` di `src-tauri/src/lib.rs` agar tidak memengaruhi cold startup time.
  3. Di `RunEvent::Exit` (`src-tauri/src/lib.rs:303`), jalankan `let _ = conn.execute_batch("PRAGMA optimize;");` (cepat, non-blocking) agar query planner SQLite tetap optimal.
  4. Tambahkan unit test di `src-tauri/src/db/candles.rs` yang menyisipkan 3.500 candle pada 1 seri dan memverifikasi `prune_old_candles(&conn, 3000)` menyisakan tepat 3.000 candle terbaru.
- **Kriteria Terima:**
  - `cargo test --manifest-path src-tauri/Cargo.toml` lulus termasuk unit test pruning.
  - Tidak memperlambat startup (`0ms` di critical path).

---

### Tiket 5.2 — Eksperimen & Benchmark Narrowing Flag Linux JSC JIT
- **File:** `src-tauri/src/lib.rs` (baris 22–25), `src-tauri/src/main.rs` (baris 8–14)
- **Masalah:** `JSC_useDFGJIT=0` mematikan DFG & FTL JIT di seluruh proses WebView Linux, memperlambat main thread, Vela bridge, dan reaktivitas Svelte.
- **Langkah Eksekusi (Eksperimen Terukur):**
  1. Uji menjalankan biner Linux secara manual dengan override env (kode `main.rs:10` sudah menghormati env eksplisit user!):
     ```bash
     JSC_useDFGJIT=1 JSC_useFTLJIT=0 JSC_useConcurrentJIT=0 ./src-tauri/target/release/tauri-app
     ```
  2. Lakukan stress test selama 15–30 menit:
     - Buka 4-Grid Chart + 10 indikator PineTS (termasuk skrip yang memakai async generator / `request.security()`).
     - Pan/zoom cepat, ganti simbol & timeframe berulang kali, buka Rembug AI.
     - Pantau log `webkit-process` (`DiagnosticConsoleDrawer`) apakah muncul `WebKitWebProcess berhenti mendadak`.
  3. Bandingkan cold startup time, CPU usage, dan FPS dengan baseline `JSC_useDFGJIT=0`.
  4. **Keputusan:**
     - Jika **0 crash** selama stress test → ubah `LINUX_JSC_WORKAROUND_ENVS` di `src-tauri/src/lib.rs:22-25` menjadi `("JSC_useFTLJIT", "0")` + `("JSC_useConcurrentJIT", "0")`.
     - Jika masih terjadi crash pada tier DFG di WebKitGTK target → pertahankan `JSC_useDFGJIT=0` dan dokumentasikan temuan versi WebKitGTK-nya di komentar `lib.rs`.
- **Kriteria Terima:**
  - Keputusan didukung bukti stress-test nyata tanpa regresi stabilitas renderer di Linux.

---

## Ringkasan Gerbang Verifikasi Akhir (Delivery Gate)

Setelah seluruh gelombang selesai, jalankan checklist wajib berikut:

1. **Type & Test Integrity:**
   - `npm run check` → 0 errors
   - `npm test` → seluruh test suite lulus
   - `cargo test --manifest-path src-tauri/Cargo.toml` → seluruh test Rust lulus
2. **Perbandingan Metrik Terhadap ADR-0003:**
   | Metrik | Baseline (`v0.75.0`) | Target Pasca-Optimasi | Hard Limit ADR-0003 |
   | :--- | :--- | :--- | :--- |
   | Entry JS Cold Boot (`nodes/2.*.js`) | `5.1 MB` | `<= 2.2 MB` | — |
   | Idle CPU (5 menit, 1 chart) | (ukur lokal) | `< 1–2%` | — |
   | Idle RAM Footprint | (ukur lokal) | `60–80 MB` | `<= 80 MB` |
   | Heavy Load RAM (4-Grid + 10 Indikator) | (ukur lokal) | `<= 150 MB` | `<= 150 MB` |
   | Cold Startup Time | (ukur lokal) | `< 1.0 detik` | `< 1.0 detik` |
   | Ukuran Binary Installer | `~17 MB` | `<= 16–17 MB` | `<= 20 MB` |
   | Frame Rate Rendering | (ukur lokal) | Stabil `60–120 FPS` | `60–120 FPS` |
