# Rencana Implementasi Mendalam: Arsitektur, Penghematan RAM & Performa (`trawangan`) — Plan P1–P7

- **Tanggal Rencana:** 29 Desember 2026
- **Baseline Codebase:** `v0.80.0` (commit `9c8e06d`)
- **Dokumen Riset Primer:** [2026-12-29-architecture-ram-performance-deep-dive.md](../research/2026-12-29-architecture-ram-performance-deep-dive.md)
- **Guardrail Wajib:** [ADR-0003](../adr/0003-core-architecture-and-lightweight-guardrails.md) — Idle RAM `60–80 MB`, Heavy Load `<= 150 MB`, Binary `<= 20 MB`, Cold Startup `< 1.0s`, stabil `60–120 FPS`
- **Format:** *Agent-ready execution plan* — **7 Plan (16 Tiket Terukur)** lengkap dengan kontrak **interface**, strategi tes (*replace, don't layer*), protokol benchmark, serta daftar keputusan terbuka untuk `/grill-with-docs`.

---

## 0. Ringkasan Peta Tiket & Urutan Eksekusi

| Urutan | Plan | Kekuatan | Jumlah Tiket | Target Utama |
| :---: | :--- | :--- | :---: | :--- |
| **1** | **P1 — Bounded Series Cache Module** | `Strong` | 3 (`P1.1–P1.3`) | Hentikan pertumbuhan JS heap tak terbatas (potensi `27–39 MB` duplikat bar) |
| **2** | **P3 — Visibility-Aware Broker Polling & Unified Stream Transport** | `Strong` | 2 (`P3.1–P3.2`) | Pangkas `120–166 IPC/mnt` & `80–104` timer wake-up/mnt saat idle/minimized |
| **3** | **P4 — Boot Shell Seam (`+page.svelte` & Dead Import Pruning)** | `Strong` | 2 (`P4.1–P4.2`) | Pangkas ~5.000 baris eager parse cold-boot (`2.*.js` saat ini `623 KB`) |
| **4** | **P5 — Rust SQLite `cache_size` Right-Sizing & Unified Storage Seam** | `Worth exploring` | 2 (`P5.1–P5.2`) | Turunkan plafon pager SQLite dari `16 + 2N MiB` → `4 + 1N MiB` + `shrink_memory` |
| **5** | **P2 — Deepening `ChartSessionController` & `ChartDrawingController`** | `Strong` | 3 (`P2.1–P2.3`) | Hapus 6× `JSON.parse(JSON.stringify)` & 3× `JSON.stringify` + satukan teardown sel |
| **6** | **P6 — Idle Pine Worker Reclaim & Narrowing Linux JSC JIT** | `Worth exploring` | 3 (`P6.1–P6.3`) | Reclaim worker heap saat 0 indikator Pine aktif + benchmark DFG JIT Linux |
| **7** | **P7 — Zero-Allocation Overlay Projection & Lazy `ChartTradingOverlay`** | `Worth exploring` | 2 (`P7.1–P7.2`) | Nol alokasi string/map per frame rAF 120Hz + lazy-load `ChartTradingOverlay` (1.847 baris) |

---

## Plan P1 — Bounded Series Cache Module (Eliminasi Unbounded `Map` Heap Leak)

**Tujuan:** Menarik 8+ cache `new Map()` mentah yang tersebar ke satu **deep module** `SeriesCachePool` dengan batas entri, batas total bar (`maxTotalBars`), TTL, eviksi LRU, dan *singleflight dedup*.

### Tiket P1.1 — Bangun Deep Module `SeriesCachePool` & Tes Interface
- **File Baru:** `src/lib/services/seriesCachePool.ts`, `tests/seriesCachePool.test.ts`
- **Langkah Eksekusi:**
  1. Implementasikan `SeriesCachePool` dengan namespace bertipe (`formula-leg`, `formula-meta`, `macro-component`, `macro-series`, `macro-meta`, `hl-subminute`, `pine-series`, `ticker`, `forming-bar`, `cfd-quote`, `mt5-last-bar`), `registerNamespace(ns, policy)`, `get`, `set`, `getOrFetch` (singleflight dengan pembersihan `finally`), `delete`, `evictNamespace`, `evictAll`, dan `getStats`.
  2. Pastikan eviksi LRU otomatis menjaga `entries <= maxEntries` dan `totalBars <= maxTotalBars` di setiap `set()`, serta melempar `RangeError` jika policy `<= 0`.
  3. Tulis unit test di `tests/seriesCachePool.test.ts` mencakup: LRU promotion & eviction, `maxTotalBars` enforcement, TTL expiry dengan clock injeksi, singleflight dedup + error passthrough tanpa cache poisoning, dan isolasi `evictNamespace`.
- **Kriteria Terima:** `npm test` lulus 100% pada `seriesCachePool.test.ts`; 0 dependency baru.

### Tiket P1.2 — Migrasi Cache Array Bar Terbesar (Formula, Macro, Pine, Hyperliquid Sub-Minute)
- **File:** `src/lib/services/formula/formulaChartCoordinator.ts` (`L111–113`), `src/lib/services/macroBasketCoordinator.ts` (`L158–162`), `src/lib/services/pineSeriesAdapter.ts` (`L275`), `src/lib/services/hyperliquidSubMinuteProvider.ts` (`L55–69`)
- **Langkah Eksekusi:**
  1. Ganti `legCache`/`inFlight`/`metaCache`, `componentCache`/`seriesCache`/`seriesMetaCache`/`inflightSlots`, `inMemoryCache`, dan batas key `liveBarsByKey` dengan `SeriesCachePool` (tetap pertahankan pengecualian Bucket C `localStorage` untuk metadata makro ADR-0003).
  2. Tetapkan budget bar awal (mis. total <= `40,000–60,000` bar lintas namespace ≈ `<= 8–10 MB` JS heap).
  3. Perbarui/ganti tes dangkal di `tests/formulaProviderAndWorkspace.test.ts`, `tests/macroBasketSynthesis.test.ts`, `tests/subMinuteTimeframe.test.ts`, dan `tests/fetchSeriesAdapter.test.ts`.
- **Kriteria Terima:** Seluruh suite tes terkait lulus; tidak ada lagi `Map` bar tanpa batas di 4 file tersebut.

### Tiket P1.3 — Migrasi Cache Quote/Ticker & Hook Flush Workspace
- **File:** `src/lib/services/market/index.ts` (`L132`), `src/lib/services/bitunixProvider.ts` (`L338`), `src/lib/services/bitunixCfdProvider.ts` (`L331`), `src/lib/services/mt5ChartProvider.ts` (`L62`)
- **Langkah Eksekusi:**
  1. Migrasikan `tickerCache`, `formingCache`, `latestQuotes`, dan `lastKnownBars` ke namespace `SeriesCachePool` dengan batas `maxEntries` (mis. `256–512`).
  2. Pasang hook pembersihan namespace efemeral saat pergantian workspace.
- **Benchmark & Keputusan Terbuka:** Soak test 30 simbol × 4 TF + 5 formula + 3 macro basket; ukur RSS & `getStats()`. Keputusan untuk `/grill-with-docs`: batas pasti `maxTotalBars` per namespace & apakah `symbolLogoCache.ts` + `pineStrategyTelemetry.ts` ikut digabung.

---

## Plan P2 — Deepening `ChartSessionController` & `ChartDrawingController`

**Tujuan:** Mengurai friksi *god-module* (`457 KB` gabungan), menghentikan 6× `JSON.parse(JSON.stringify)` dan 3× `JSON.stringify` di jalur panas, serta menjamin teardown 0-leak saat switch grid 1x1 ↔ 2x2.

### Tiket P2.1 — Ekstrak `DrawingSnapshot` (Eliminasi 6× `JSON.parse(JSON.stringify)`)
- **File:** Baru `src/lib/services/drawingSnapshot.ts` + `tests/drawingSnapshot.test.ts`; Edit `src/lib/services/chartDrawingController.ts` (`L2437–2439`, `L2499`, `L2525`, `L2538`)
- **Langkah Eksekusi:**
  1. Buat helper `cloneDrawing`, `cloneForDuplicate` (menghapus `metadata.planId` tanpa mutasi sumber), dan `cloneStyleOrText` berbasis kloning struktural bertipe.
  2. Ganti keenam panggilan `JSON.parse(JSON.stringify(...))` di `chartDrawingController.ts`.
  3. Tambahkan tes interface di `tests/drawingSnapshot.test.ts` dan verifikasi `tests/drawingClipboard.test.ts`, `tests/exchangeAwareDrawing.test.ts`, `tests/bugReproEntryOverlapAndDrawingDuplicate.test.ts`.
- **Kriteria Terima:** `grep "JSON.parse(JSON.stringify" src/lib/services/chartDrawingController.ts` mengembalikan `0` hasil; seluruh tes drawing lulus.

### Tiket P2.2 — Tambahkan `PaneLayoutTracker` ke `chartPaneTopology.ts` (Eliminasi 3× `JSON.stringify`)
- **File:** `src/lib/services/chartPaneTopology.ts`, `src/lib/services/chartSessionController.ts` (`L638`, `L2049`, `L2699`, `L4154`, `L4237`)
- **Langkah Eksekusi:**
  1. Tambahkan `PaneLayoutTracker` (`hasChanged`, `record`, `reset`) berbasis `WeakMap<object, Readonly<Record<string, number>>>` dengan komparasi numerik langsung (0 alokasi string).
  2. Ganti `lastCapturedPaneLayoutByCell` di `chartSessionController.ts`.
- **Kriteria Terima:** `0` panggilan `JSON.stringify` pada jalur diffing layout pane; `tests/chartPaneTopology.test.ts` & `tests/workspacePaneLayout.test.ts` lulus.

### Tiket P2.3 — Ekstrak `ChartCellLifecycle` dari `chartSessionController.ts`
- **File:** Baru `src/lib/services/chartCellLifecycle.ts` + `tests/chartCellLifecycle.test.ts`; Edit `src/lib/services/chartSessionController.ts` (`L622`, `L642–643`, `L1563–1647`, `L1831–1886`, `L5793–5832`)
- **Langkah Eksekusi:**
  1. Konsolidasikan `managedTimers`, `pendingWaitCleanups`, dan `visibleRangeCleanupSet` ke `ChartCellLifecycle` dengan `disposeAll()` idempoten berisolasi `try/catch` dan `getActiveCounts()`.
  2. Audit juga `structuredClone(next.rendererConfig)` di `L1032` (baca `L1000–1060` untuk memutuskan apakah bisa diganti shallow/typed clone).
- **Benchmark & Kriteria Terima:** 20× switch grid 1x1 ↔ 2x2 menghasilkan `getActiveCounts() === { timers: 0, waits: 0, rangeSubs: 0 }`; `tests/chartSessionController.test.ts` lulus.

---

## Plan P3 — Visibility-Aware Broker Polling & Unified Stream Transport Module

**Tujuan:** Memangkas `120–166 IPC/menit` saat idle/minimized, menghapus `40 IPC/menit` `list_broker_configs` yang mubazir, serta menyatukan 5 implementasi timer WS ke `streamHealthGuard.ts`.

### Tiket P3.1 — Visibility-Aware `brokerSessionStore` + Config Cache + Silent Diff Gate
- **File:** `src/lib/services/brokerSessionStore.ts` (`L278`, `L308–350`, `L482–614`), `src/lib/services/brokerBridgeService.ts` (`L341–343`)
- **Langkah Eksekusi:**
  1. Cache promise `import('@tauri-apps/api/core')` sekali saja di level modul `brokerBridgeService.ts`.
  2. Ganti `setInterval(..., 1500)` di `brokerSessionStore.ts:498` dengan rantai `setTimeout` *single-flight* berdasar `PollingPolicy` (`visibleIntervalMs = 1500`, `hiddenIntervalMs = 10_000` + refresh 1× instan saat `visibilitychange → visible`).
  3. Cache `verifiedBrokers` (panggil `listBrokerConfigsFn` hanya saat init, `bridgeActive` berubah, atau `invalidateConfigs()` dipanggil dari Settings).
  4. Tambahkan *structural equality gate* sebelum memanggil `notify()` pada silent refresh, plus exponential backoff (cap `15s`) saat IPC error.
- **Kriteria Terima:** Saat hidden, IPC turun dari `120–166/mnt` → `<= 18/mnt`; saat visible steady-state, `list_broker_configs` turun dari `40/mnt` → `0/mnt`; 0 `notify()` saat state akun tidak berubah.

### Tiket P3.2 — `createWsHeartbeat` di `streamHealthGuard.ts` & Migrasi 5 Provider WS
- **File:** `src/lib/services/streamHealthGuard.ts`, `src/lib/services/bitunixProvider.ts` (`L1126,1144`), `src/lib/services/bitunixCfdProvider.ts` (`L809`), `src/lib/services/bybitProvider.ts` (`L575,588`), `src/lib/services/customProvider.ts` (`L429`), `src/lib/services/hyperliquidSubMinuteProvider.ts` (`L177`)
- **Langkah Eksekusi:**
  1. Tambahkan `createWsHeartbeat(spec: WsHeartbeatSpec): WsHeartbeatHandle` di `streamHealthGuard.ts` yang otomatis menjeda ping & watchdog saat `document.hidden === true` dan melakukan *grace resync* saat kembali visible.
  2. Ganti blok `pingTimer`/`watchdogTimer` lokal di kelima provider dengan `createWsHeartbeat`, dan hapus overlap watchdog ganda.
- **Kriteria Terima:** `0` `setInterval` heartbeat/watchdog lokal di 5 provider; seluruh tes provider & `streamHealthGuard` lulus.
- **Keputusan Terbuka (`/grill-with-docs`):** Apakah mode hidden `brokerSessionStore` menggunakan `10_000 ms` (menjaga audio alert *limit fill* MT5) atau jeda penuh (`null`)?

---

## Plan P4 — Boot Shell Seam (`+page.svelte` Eager Import & Dead Import Pruning)

**Tujuan:** Memangkas ~5.000 baris kode yang ter-parse saat cold boot (baseline `nodes/2.Bohh0ZzP.js` = `623 KB`) tanpa merusak loopback bridge `127.0.0.1:47831` maupun `single_instance`.

### Tiket P4.1 — Hapus Dead Import `pineValidationService` & Lazy-Load Snapshot / CSV / TV Loopback Bridge
- **File:** `src/routes/+page.svelte` (`L35–44`, `L103`, `L107–110`, `L1530–1536`, `L2052–2160`)
- **Langkah Eksekusi:**
  1. Verifikasi ulang `0` referensi `validateAndDryRunPineScript` di `+page.svelte` lalu hapus `L103`.
  2. Ubah static value import `snapshotComposer`, `chartCsvExportService`, dan `tradingViewBridgeService` menjadi `await import(...)` di dalam masing-masing handler aksi/event. (**Jangan hapus `src-tauri/src/bridge.rs` maupun `tradingViewBridgeService.ts`** karena aktif untuk loopback `127.0.0.1:47831` dan `focus_main_window`.)
  3. Tambahkan tes kontrak import cold-boot agar `+page.svelte` tidak kembali mengimpor statis modul aksi jarang.
- **Kriteria Terima:** `npm run build` memisahkan chunk async untuk snapshot, CSV, dan TV bridge; `tests/browserBridgeRemoval.test.ts` dan `tradingViewBridgeService.test.ts` lulus 100%.

### Tiket P4.2 — Lazy MCP Boot Facade (Default OFF per ADR-0034)
- **File:** Baru `src/lib/services/mcpBridgeFacade.ts` (atau gated entry di `mcpBridgeService.ts`); Edit `src/routes/+page.svelte` (`L104–105`, `L287–308`, `L456`, `L762`, `L884`, `L913`, `L943–944`, `L976`, `L1469`)
- **Langkah Eksekusi:**
  1. Buat `createLazyMcpBootHandle(isEnabled)` (`< 1 KB`): saat MCP OFF, `emitDomainEvent` dan `scheduleSync` adalah *no-op* sinkron `O(1)`.
  2. Baru panggil `await import('./mcpBridgeService')` + `await import('./mcpHostAdapter')` sekali saat konfigurasi MCP aktif.
- **Benchmark & Kriteria Terima:** Bandingkan ukuran `build/_app/immutable/nodes/2.*.js` (baseline `623 KB`) dan cold startup time (`< 1.0s` ADR-0003). Keputusan terbuka: apakah perlu merapikan entri *Chart Deep Link Bridge* di `GLOSSARY.md` agar menjelaskan status aktif loopback `127.0.0.1:47831`.

---

## Plan P5 — Rust SQLite `cache_size` Right-Sizing & Unified Storage Seam

**Tujuan:** Menurunkan plafon RAM page cache SQLite dari `16 + 2N MiB` menjadi `4 + 1N MiB`, menambahkan `PRAGMA shrink_memory` pasca-pruning, dan menghilangkan blocking lock di thread async Tokio.

### Tiket P5.1 — Right-Size `PRAGMA cache_size` & Tambah `prune_and_reclaim` (`PRAGMA shrink_memory`)
- **File:** `src-tauri/src/db/mod.rs` (`L50–62`, `L158`), `src-tauri/src/lib.rs` (`L189–203`)
- **Langkah Eksekusi:**
  1. Ubah `PRAGMA cache_size = -16000;` menjadi konstanta `WRITER_CACHE_SIZE_KIB = -4000` (4 MiB).
  2. Tambahkan `DbState::prune_and_reclaim(max_per_series)` yang menjalankan `prune_old_candles` lalu `PRAGMA shrink_memory;` bila `total_deleted > 0`.
  3. Perluas `test_pragmas_wal_and_foreign_keys_enabled_on_file_db` di `db/mod.rs:158` untuk meng-assert `cache_size == -4000`, serta tambah tes `prune_and_reclaim`.
- **Kriteria Terima:** `cargo test --manifest-path src-tauri/Cargo.toml` lulus 100%.

### Tiket P5.2 — Satukan PRAGMA `with_readonly_db` MCP & Bungkus `commands.rs:121` di `spawn_blocking`
- **File:** `src-tauri/src/mcp/data.rs` (`L24–36`), `src-tauri/src/commands.rs` (`L119–128`)
- **Langkah Eksekusi:**
  1. Terapkan `PRAGMA cache_size = -1000; PRAGMA busy_timeout = 5000;` di `with_readonly_db` (atau delegasikan ke `DbState::with_readonly`).
  2. Pindahkan jalur fallback offline `get_cached_candles` di `commands.rs:121` ke `tokio::task::spawn_blocking`.
- **Benchmark & Keputusan Terbuka:** Uji pada DB fixture `50 seri × 3.000 candle` (~15–20 MB); ukur `VmRSS` & p95 `get_cached_candles(limit=1000)` pada `-16000` vs `-4000` vs `-2000`. Naikkan ke `-8000` hanya jika p95 regresi `> 10 ms`.

---

## Plan P6 — Idle Pine Worker Reclaim & Narrowing Linux JSC JIT

**Tujuan:** Membebaskan RAM Dedicated Web Worker PineTS saat `0` indikator Pine aktif (grace 60 detik) serta memvalidasi keamanan pengaktifan DFG JIT di Linux WebKitGTK.

### Tiket P6.1 — Audit Teardown `@luxalgo/vela-pinets` & Tambah `terminateIdle()` pada `TrawanganPineWorkerEngine`
- **File:** `src/lib/services/pineSeriesAdapter.ts` (`L358–400`), `src/lib/services/pineRuntimeCoordinator.ts` (`L246–251`)
- **Langkah Eksekusi:**
  1. Inspeksi implementasi internal `PineWorkerEngine` di `node_modules/@luxalgo/vela-pinets` untuk mekanisme `terminate()` dan re-inisialisasi worker.
  2. Implementasikan interface `ManagedPineEngine` (`terminateIdle()`, `isTerminated`, transparent respawn pada `execute()` berikutnya) dan bersihkan closure `serveFetch`.

### Tiket P6.2 — Idle Grace Timer 60 Detik di `PineRuntimeCoordinator`
- **File:** `src/lib/services/pineRuntimeCoordinator.ts`, `tests/pineRuntimeCoordinator.test.ts`
- **Langkah Eksekusi:**
  1. Lacak seluruh engine aktif dalam `Set<ManagedPineEngine>`.
  2. Saat `getActivePineIndicatorCount() === 0` lintas seluruh sel, jalankan timer `idleGraceMs = 60_000`; batalkan segera bila `execute()` / `script:run` masuk.
  3. Tambahkan tes interface (Vitest fake timers): reclaim setelah 60s, cancel saat indikator baru masuk, tidak reclaim pada 4-grid bila 1 sel masih aktif, dan respawn mulus.
- **Kriteria Terima:** Seluruh tes lulus; penurunan RSS terverifikasi 60 detik setelah indikator Pine terakhir dihapus.

### Tiket P6.3 — Benchmark & Stress-Test Narrowing Linux JSC JIT
- **File:** `src-tauri/src/lib.rs` (`L25–28`)
- **Protokol Uji (WebKitGTK 2.54.5, tanpa rebuild):**
  1. Jalankan `JSC_useDFGJIT=1 JSC_useFTLJIT=0 JSC_useConcurrentJIT=0 ./src-tauri/target/release/tauri-app`.
  2. Stress-test 30 menit: 4-Grid + 10 indikator PineTS (termasuk `request.security`), ganti simbol/TF cepat, pan/zoom.
  3. **Aturan Keputusan:** Ubah `LINUX_JSC_WORKAROUND_ENVS` menjadi `JSC_useFTLJIT=0` + `JSC_useConcurrentJIT=0` **hanya jika** crash `WebKitWebProcess` = `0`. Jika ada crash, pertahankan `JSC_useDFGJIT=0` dan catat versi WebKitGTK-nya.

---

## Plan P7 — Zero-Allocation Overlay Projection & Lazy `ChartTradingOverlay`

**Tujuan:** Mengeliminasi churn ~480–600 objek/detik + ~720–960 string/detik pada rAF 120 Hz dan menghilangkan *eager parse* 1.847 baris `ChartTradingOverlay.svelte` di mode murni charting.

### Tiket P7.1 — `OverlayProjectionBuffer` (Double-Buffer & Numeric Viewport Tuple) di `PriceScaleOverlayController`
- **File:** `src/lib/services/priceScaleOverlayController.ts` (`L587–757`), `tests/priceScaleOverlayController.test.ts`
- **Langkah Eksekusi:**
  1. Inspeksi `areYMapsEqual` terlebih dahulu; ganti string `nextTimeViewportSignature` (`L672–695`) dengan pembandingan tuple numerik `ViewportSignatureState` (0 alokasi string).
  2. Gunakan *double-buffered* map posisi + `OVERLAY_Y_DIRTY_THRESHOLD_PX = 0.25` sehingga pergeseran sub-pixel `< 0.25px` tidak memicu `notify()` ke DOM Svelte, dan pastikan nilai `NaN`/non-finite selalu dipetakan ke `null`.
  3. Cache array `matchingAlerts` hanya saat `alerts` atau `activeSymbol` berubah (bukan `.filter()` tiap frame rAF).
- **Kriteria Terima:** Unit test memverifikasi perubahan `< 0.25px` tidak memanggil subscriber, sedangkan `>= 0.25px` memicu update; `0` alokasi string pada hot loop rAF.

### Tiket P7.2 — Lazy-Load `ChartTradingOverlay.svelte` di `Chart.svelte`
- **File:** `src/lib/components/Chart.svelte` (`L73`, `L1764–1768`)
- **Langkah Eksekusi:**
  1. Hapus static import `ChartTradingOverlay` di `Chart.svelte:73`.
  2. Muat `ChartTradingOverlay.svelte` secara dinamis via `loadLazyComponent` hanya ketika `executionBridgeEnabled && providerId !== 'bitunix-cfd'` bernilai `true`.
- **Kriteria Terima:** `npm run build` memisahkan `ChartTradingOverlay` ke chunk async; 0 regresi saat **Opt-In Execution Bridge** diaktifkan dan garis posisi/order tampil di kanvas.

---

## Gerbang Verifikasi Akhir (Delivery Gate Lintas P1–P7)

1. **Integritas Tipe & Tes:** `npm run check` (0 error), `npm test` (100% lulus), `cargo test --manifest-path src-tauri/Cargo.toml` (100% lulus).
2. **Audit Target ADR-0003:**
   - **Idle RAM Footprint:** `60–80 MB` (verifikasi via `get_process_memory` + OS Task Manager)
   - **Heavy Load RAM (4-Grid + 10 Indikator):** `<= 150 MB` setelah soak test 30 menit
   - **Cold Startup Time:** `< 1.0 detik` (entry `nodes/2.*.js` turun signifikan dari baseline `623 KB`)
   - **Frame Rate Rendering:** Stabil `60–120 FPS` tanpa minor-GC stutter
   - **Background Idle IPC:** `<= 18 IPC/mnt` saat minimized (turun dari `120–166 IPC/mnt`)
