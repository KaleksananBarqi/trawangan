# Riset Mendalam Arsitektur, Penghematan RAM & Performa `trawangan` (Plan P1–P7)

- **Tanggal Riset:** 29 Desember 2026
- **Baseline Repositori:** `KaleksananBarqi/trawangan` `v0.80.0` (commit `9c8e06d`)
- **Metodologi:** `.agents/skills/improve-codebase-architecture` + kosakata `/codebase-design` (**module**, **interface**, **depth**, **seam**, **adapter**, **leverage**, **locality**) + `.agents/skills/chief-of-staff` + domain `GLOSSARY.md`
- **Guardrail Acuan:** [ADR-0003](../adr/0003-core-architecture-and-lightweight-guardrails.md) — Idle RAM `60–80 MB`, Heavy Load `<= 150 MB`, Binary `<= 20 MB`, Cold Startup `< 1.0s`, stabil `60–120 FPS`
- **Rencana Eksekusi Terkait:** [2026-12-29-architecture-ram-performance-deepening-plan.md](../plans/2026-12-29-architecture-ram-performance-deepening-plan.md)

---

## 0. Ringkasan Eksekutif & 3 Koreksi Kritis Hasil Verifikasi Kode Primer

Audit baris-per-baris terhadap kode sumber `v0.80.0` (`9c8e06d`) mengonfirmasi bahwa optimasi gelombang Desember 22 (`manualChunks`, `tokio` minimal, `reqwest` `gzip`, `uiClockService`, `lazyComponent`, penghapusan `backdrop-filter`, dan `prune_old_candles`) sudah aktif. Namun, ditemukan **7 area pemborosan RAM, CPU/IPC idle, GC churn, dan friksi arsitektur yang masih substansial**, sekaligus **3 koreksi faktual penting** terhadap asumsi awal:

1. **Koreksi P4 (`tradingViewBridgeService.ts` & `src-tauri/src/bridge.rs` BUKAN dead code):**
   - Meski `GLOSSARY.md` menandai *Chart Deep Link Bridge* (`trawangan://`) lama sebagai *DEPRECATED* (Spec #164/#169), `src-tauri/src/bridge.rs` (258 baris) secara aktif menjalankan listener loopback `127.0.0.1:47831` (ditambahkan Nov 2026, tercatat di `docs/research/2026-12-18-mcp-server-foundation.md:57`) **dan** mengekspor `focus_main_window` (`L66`) yang diwajibkan oleh `tauri_plugin_single_instance::init` serta diuji oleh `tests/browserBridgeRemoval.test.ts:81,136-140`. **Keputusan:** jangan dihapus; ubah impor `tradingViewBridgeService.ts` di `+page.svelte:107-110` menjadi *dynamic `import()`* saat event `'tradingview-bridge-open'` datang. Sebaliknya, impor yang benar-benar mati di `+page.svelte:103` adalah `validateAndDryRunPineScript` (`pineValidationService.ts`, 0 call site).
2. **Koreksi P5 (`src-tauri/src/ai/turn_runner.rs:584-587` BUKAN leak koneksi produksi):**
   - Pemanggilan `Connection::open_in_memory()` di `ai/turn_runner.rs:584-587` berada di dalam `#[tokio::test]` (`test_execute_rembug_turn_with_mock_adapter_persists_message`). Koneksi ekstra produksi yang nyata ada di `src-tauri/src/mcp/data.rs:24-36` (`with_readonly_db`, 8 call site).
3. **Koreksi P7 (`ChartTradingOverlay.svelte` SUDAH conditional mount, TETAPI masih static eager import):**
   - `Chart.svelte:1764-1768` sudah membungkus `<ChartTradingOverlay>` dengan `{#if executionBridgeEnabled && providerId !== 'bitunix-cfd'}` (default `false` di `L144`), sehingga **0 DOM node** terbuat saat mode murni charting. Namun `Chart.svelte:73` masih melakukan *static eager import*, sehingga 1.847 baris `ChartTradingOverlay.svelte` beserta `brokerSessionStore`, `brokerBridgeService`, `brokerActions`, dan `brokerRiskCalculator` tetap ikut ter-parse ke chunk awal.

---

## 1. Plan P1 — Bounded Series Cache Module (Eliminasi Unbounded `Map` Heap Leak)

### 1.1 Bukti Kode Primer (`9c8e06d`)

| File | Baris / Byte | Simbol Cache `new Map` Terverifikasi & Baris |
| :--- | :--- | :--- |
| `src/lib/services/formula/formulaChartCoordinator.ts` | 336 / 10,297 B | `legCache` (L111), `inFlight` (L112), `metaCache` (L113) |
| `src/lib/services/macroBasketCoordinator.ts` | 1,040 / 37,785 B | `componentCache` (L158), `seriesCache` (L159), `seriesMetaCache` (L160), `inflightSlots` (L162) |
| `src/lib/services/hyperliquidSubMinuteProvider.ts` | 352 / 11,298 B | `liveBarsByKey` (L55; inner `new Map` L60, dibatasi `MAX_BUFFER_BARS = 1500` per key, namun jumlah key `(coin, bucketMs)` tak terbatas) |
| `src/lib/services/pineSeriesAdapter.ts` | 400 / 12,357 B | `inMemoryCache = new Map<string, { fetchedAt: number; bars: OHLCVBar[] }>()` (L275) |
| `src/lib/services/market/index.ts` | 1,028 / 36,631 B | `tickerCache` (L132), `chartStreamHealth` (L139), `activeSymbolSubscribers` (L128) |
| `src/lib/services/bitunixProvider.ts` | 1,222 / 40,049 B | `formingCache` (L338), `activeSubscriptions` (L337) |
| `src/lib/services/bitunixCfdProvider.ts` | 896 / 28,705 B | `latestQuotes` (L331) |
| `src/lib/services/mt5ChartProvider.ts` | 325 / 10,757 B | `lastKnownBars` (L62), `instanceWatchRefCounts` (L61), `sharedDefaultWatchRefCounts` (L36) |

Cache tambahan tanpa batas yang terdeteksi lewat grep seluruh `src/lib/services/**/*.ts`:
- `src/lib/services/alertService.ts:143` (`previousTicks`)
- `src/lib/services/market/adapters/bitunixCfdAdapter.ts:16` (`probedSymbols`)
- `src/lib/services/symbolLogoCache.ts:15` (`memoryCache`)
- `src/lib/services/timelineMarksController.ts:402` (`loadedPlans`)
- `src/lib/services/pineStrategyTelemetry.ts:505` (`telemetryMap`)

### 1.2 Kuantifikasi Pemborosan & Mode Kegagalan
- **Model pertumbuhan JS Heap:** Tiap objek bar `OHLCV`/`Candle` (`time`, `open`, `high`, `low`, `close`, `volume` + header hidden-class JSC/WebKitGTK) menempati estimasi `~112–160 B`.
  - `hyperliquidSubMinuteProvider.ts`: 1 key penuh (`1,500` bar) = `~170–240 KB`. Beralih 20 koin × 4 bucket sub-menit = 80 key = **13.4–19.2 MB** tertahan permanen.
  - `macroBasketCoordinator.ts` + `formulaChartCoordinator.ts` + `pineSeriesAdapter.ts`: 1 seri `5,000` bar = `~0.56–0.80 MB`; 25 entri `(symbol, timeframe)` lintas ketiganya = **14–20 MB** objek mentah.
  - Total potensi retensi cache JS heap tanpa batas mencapai **27–39 MB** *duplikat* di atas cache SQLite lokal (`src-tauri/src/db/candles.rs`), langsung menekan batas ADR-0003 (`60–80 MB` idle / `<= 150 MB` heavy) dan memicu terminasi `WebKitWebProcess` (`ExceededMemoryLimit`, `src-tauri/src/lib.rs:98`).
- **Jebakan Praktisi (Practitioner Traps):**
  1. Meng-evict key yang sedang dipakai sel grafik aktif atau `request.security()` *in-flight* akan memicu *fetch thrashing*. Solusi: refresh LRU pada setiap `get()` dan lindungi slot *in-flight*.
  2. Metadata cache **Crypto Macro Index** (`trawangan_macro_cache_meta_v1`, `trawangan_macro_metadata_v1`) adalah pengecualian Bucket C ADR-0003; eviksi `seriesCache` di RAM tidak boleh merusak key `localStorage` tersebut.
  3. Slot `inFlight` wajib dibersihkan di blok `finally` agar error jaringan tidak meracuni cache selamanya.

### 1.3 Arsitektur Deepening (`/codebase-design`)
- **Kategori Dependensi:** `In-process` (struktur data memori murni; SQLite tetap di balik seam persistensi Tauri).
- **Deep Module:** `SeriesCachePool` (`src/lib/services/seriesCachePool.ts`).
- **Penempatan Seam:** Berada di antara seluruh produsen bar/kuotasi (`formulaChartCoordinator`, `macroBasketCoordinator`, `hyperliquidSubMinuteProvider`, `pineSeriesAdapter`, `market/index`, `bitunixProvider`, `bitunixCfdProvider`, `mt5ChartProvider`) dan pemanggilnya. Mengonsentrasikan kebijakan LRU, TTL, batas total bar (`maxTotalBars`), *singleflight dedup*, dan statistik memori di satu lokasi (**locality** & **leverage** 8:1).
- **Kontrak Interface:**
  ```ts
  export type SeriesCacheNamespace =
    | 'formula-leg' | 'formula-meta' | 'macro-component' | 'macro-series'
    | 'macro-meta' | 'hl-subminute' | 'pine-series' | 'ticker'
    | 'forming-bar' | 'cfd-quote' | 'mt5-last-bar';

  export interface SeriesCachePolicy {
    maxEntries: number;
    maxTotalBars?: number;
    ttlMs?: number;
    measureBars?: (value: unknown) => number;
  }

  export interface SeriesCacheStats {
    entries: number; totalBars: number; hits: number; misses: number; evictions: number;
  }

  export interface SeriesCachePool {
    registerNamespace(ns: SeriesCacheNamespace, policy: SeriesCachePolicy): void;
    get<T>(ns: SeriesCacheNamespace, key: string, now?: number): T | undefined;
    set<T>(ns: SeriesCacheNamespace, key: string, value: T, now?: number): void;
    getOrFetch<T>(
      ns: SeriesCacheNamespace, key: string, fetcher: () => Promise<T>,
      options?: { force?: boolean; now?: number }
    ): Promise<T>;
    delete(ns: SeriesCacheNamespace, key: string): boolean;
    evictNamespace(ns: SeriesCacheNamespace): number;
    evictAll(): void;
    getStats(ns?: SeriesCacheNamespace): SeriesCacheStats;
  }
  ```
- **Invarian & Mode Error:** Setelah setiap `set()`, selalu berlaku `entries <= maxEntries` dan `totalBars <= maxTotalBars` via eviksi LRU tertua; `getOrFetch()` menggabungkan *N* pemanggil paralel menjadi 1 `fetcher()` dan tidak pernah men-cache rejection; `registerNamespace()` melempar `RangeError` untuk batas `<= 0`.
- **Deletion Test & Cek ADR:** **LULUS** (menghapus 8 implementasi `Map` + `inFlight` dangkal yang tersebar). Patuh penuh ADR-0003 (0 dependency baru, menjaga Bucket C).

---

## 2. Plan P2 — Deepening `ChartSessionController` & `ChartDrawingController`

### 2.1 Bukti Kode Primer (`9c8e06d`)
- Ukuran permukaan gabungan **456,995 byte (12,465 baris)**:
  - `src/lib/services/chartSessionController.ts`: **5,865 baris / 220,221 B**
  - `src/lib/services/chartDrawingController.ts`: **3,421 baris / 114,743 B**
  - `src/lib/components/Chart.svelte`: **1,970 baris / 78,416 B**
  - `src/lib/services/chartStudyManager.ts`: **1,209 baris / 43,615 B**
- Titik serialisasi/kloning mahal terverifikasi:
  - `chartSessionController.ts:1032`: `structuredClone(next.rendererConfig)`
  - `chartSessionController.ts:2049, 4154, 4237`: `JSON.stringify(initLayout / baseline / current)` disimpan di `lastCapturedPaneLayoutByCell = new WeakMap<any, string>()` (L638)
  - `chartDrawingController.ts:2437, 2438, 2439, 2499, 2525, 2538`: **6 titik `JSON.parse(JSON.stringify(...))`** untuk duplikasi drawing, clipboard, dan insert snapshot.
- Titik lifecycle & cleanup terpecah di `chartSessionController.ts`:
  - `visibleRangeCleanupSet` (L622, cleared L1644–1647, deleted L1831/1860, added L1886)
  - `managedTimers` (L642, deleted L1563, added L1567, cleared L1572–1575)
  - `pendingWaitCleanups` (L643, cleared L1579–1582, deleted L1609, added L1626)
  - `lastCapturedPaneLayoutByCell` (L638, reset L2699)
  - `destroy()` (L5793; memanggil `pineRuntime.dispose()` L5820 dan `workspace.destroy()` L5832).

### 2.2 Kuantifikasi Pemborosan & Mode Kegagalan
- **GC Churn:** 6 round-trip `JSON.parse(JSON.stringify(...))` di jalur duplikasi/clipboard drawing mengalokasikan string UTF-16 sementara dan merusak *inline cache* bentuk objek, terasa saat menyalin **Multi-Target Position Plan** kompleks. Diffing layout pane memakai `JSON.stringify` setiap kali proporsi pane berubah.
- **Risiko Kebocoran Memori (Grid Switch 1x1 ↔ 2x2):** Karena teardown tersebar di 4 koleksi terpisah + `destroy()`, satu exception atau *early return* di tengah urutan cleanup berisiko meninggalkan *detached closure* atau listener range yang tertambat ke sel WebGL2 lama (melanggar kriteria penolakan PR #1 ADR-0003).

### 2.3 Arsitektur Deepening (`/codebase-design`)
- **Kategori Dependensi:** `In-process`.
- **3 Deep Module di Seam Domain `GLOSSARY.md`:**
  1. **`ChartCellLifecycle`** (`src/lib/services/chartCellLifecycle.ts`): pemilik tunggal timer, wait-cleanup, dan visible-range unsub dengan `disposeAll()` idempoten berisolasi `try/catch` serta `getActiveCounts()`.
  2. **`PaneLayoutTracker`** (memperdalam `src/lib/services/chartPaneTopology.ts` yang sudah ada): mengganti `WeakMap<any, string>` + `JSON.stringify` dengan pembandingan struktural numerik **Pane Proportion** (0 alokasi string).
  3. **`DrawingSnapshot`** (`src/lib/services/drawingSnapshot.ts`): mengganti 6 panggilan `JSON.parse(JSON.stringify)` di `chartDrawingController.ts` dengan deep-clone struktural bertipe yang secara eksplisit menjaga **Exchange-Aware Drawing Isolation** dan mengosongkan `metadata.planId` saat duplikasi.
- **Deletion Test & Cek ADR:** **LULUS** (4 koleksi cleanup + 3 `JSON.stringify` + 6 `JSON.parse(JSON.stringify)` diringkas ke modul teruji tanpa butuh kanvas WebGL2). Patuh ADR-0003.

---

## 3. Plan P3 — Visibility-Aware Broker Polling & Unified Stream Transport Module

### 3.1 Bukti Kode Primer (`9c8e06d`)
- **`src/lib/services/brokerSessionStore.ts` (641 baris):**
  - `pollTimer` (L278, L496–502): `setInterval(..., 1500)`. Dipanggil melalui `acquirePolling()` (`refCount` L482–494) dari `BottomTradingDrawer.svelte:83` dan `OrderExecutionTab.svelte:395`.
  - **0 pengecekan `document.hidden` / `visibilityState`** di seluruh file.
  - Setiap 1,5 detik (`refreshAccount`, L511–614) mengeksekusi beruntun: (1) `listBrokerConfigsFn()` (L521), (2) `getBrokerAccountStateFn()` (L544), (3) `getBrokerPartialTpSlFn()` (L548), (4) jika MT5: `getMt5ProtectionsFn()` (L554) + `getMt5SymbolsFn()` tiap 10 detik (L559–562).
  - `finally` (L612) selalu memanggil `notify()` → `getSnapshot()` (L308–319) yang melakukan *shallow clone* **6 array + 1 objek** meski data akun tidak berubah sama sekali.
  - `src/lib/services/brokerBridgeService.ts:341-343`: `invokeTauri` memanggil `await import('@tauri-apps/api/core')` pada setiap pemanggilan IPC.
- **Audit `setInterval` & `document.hidden` lintas 5 provider WS + 2 polling:**

| File | Baris | `setInterval` | Interval Ping / Watchdog | Sadar `document.hidden`? |
| :--- | :---: | :--- | :--- | :---: |
| `bitunixProvider.ts` | 1,222 | L1126, L1144 | ping 10s, watchdog 3s | **TIDAK** |
| `bitunixCfdProvider.ts` | 896 | L809 | ping inline | **YA** (L631, L683) |
| `bybitProvider.ts` | 666 | L575, L588 | ping 20s, watchdog 3s | **TIDAK** |
| `customProvider.ts` | 493 | L429 | watchdog 3s | **TIDAK** |
| `hyperliquidSubMinuteProvider.ts` | 352 | L177 | ping 30s | **TIDAK** |
| `streamHealthGuard.ts` | 455 | L410 | watchdog 5s | **YA** (L413) |
| `market/index.ts` | 1,028 | L521 | poll 4s | **YA** (L585) |
| `derivativesTelemetryService.ts` | 423 | L212 | poll 15s (countdown via `uiClockService` L217) | **YA** (L204) |

### 3.2 Kuantifikasi Pemborosan & Mode Kegagalan
- **IPC Fanout `brokerSessionStore` (aktif saat terlihat MAUPUN minimized):**
  - Non-MT5: **3 IPC / 1,5 s = 120 IPC/menit**.
  - MT5: **4 IPC / 1,5 s + 6/menit = 166 IPC/menit**, di mana **40 IPC/menit** adalah `list_broker_configs` yang praktis statis!
  - Churn reaktivitas: **40 `notify()`/menit** = **240 alokasi array + 40 alokasi objek/menit** meski saldo/posisi flat.
- **Wake-up Timer Latar Belakang (4-Grid Chart):** 4 panel × (20 watchdog/menit + 3–6 ping/menit) = **80–104 wake-up/menit** dari provider lokal *di atas* 48 wake-up/menit milik `streamHealthGuard.ts` (layering watchdog ganda yang berisiko memicu balapan reconnect).
- **Jebakan Praktisi:**
  1. Saat kembali `visible` dari `hidden`, `lastMessageAt` perlu grace window + satu *resync* agar watchdog tidak langsung memicu badai reconnect palsu.
  2. Jika pengguna meminimalkan jendela sambil menunggu *limit fill* MT5, `brokerSessionStore` sebaiknya memakai **backoff** (`1.5s` visible → `10s` hidden), bukan berhenti total, agar audio/toast eksekusi tetap berjalan.

### 3.3 Arsitektur Deepening (`/codebase-design`)
- **Kategori Dependensi:** `brokerSessionStore` → `Local-substitutable` (via `BrokerSessionDeps`); heartbeat WS → `In-process` di atas socket `Remote-owned`.
- **Deepening 1 (`brokerSessionStore.ts` + `brokerBridgeService.ts`):**
  - Ganti `setInterval(1500)` menjadi rantai `setTimeout` *single-flight* dengan `PollingPolicy` (`visibleIntervalMs: 1500`, `hiddenIntervalMs: 10_000 | null`) + cache `verifiedBrokers` (invalidasi eksplisit `invalidateConfigs()` saat setting berubah) + *structural diff gate* sebelum `notify()` + cache `invoke` sekali di `brokerBridgeService.ts`.
- **Deepening 2 (`streamHealthGuard.ts` — `createWsHeartbeat(spec)`):**
  - Satukan logika `pingTimer`, `watchdogTimer`, `document.hidden` pause/resume, dan `stop()` idempoten ke dalam satu modul dalam **Feed Connection Guard** (`leverage` **5:1** menggantikan ~200+ baris kode timer duplikat di 5 provider **adapter**).
- **Deletion Test & Cek ADR:** **LULUS KUAT**. Patuh penuh ADR-0003 dan ADR-0031.

---

## 4. Plan P4 — Boot Shell Seam: Pangkas Eager Import `+page.svelte` & Dead Code

### 4.1 Bukti Kode Primer (`9c8e06d`)
- **Artefak Build Aktual (`build/_app/immutable/`, 27 Des 2026):**
  - `nodes/2.Bohh0ZzP.js` (`+page.svelte`): **623 KB**
  - `chunks/`: total **5.1 MB** (terbesar: `D7lytqF1.js` **2.1 MB**, `tiOy0NAU.js` **657 KB**, `B0qMgf6M.js` **272 KB**, `DIpWBwHn.js` **127 KB**, `BX21Ao83.js` **125 KB**, `D93FW66r.js` **111 KB**, `69DLNw_W.js` **110 KB**, `J1E0yMVi.js` **101 KB**).
- **Eager Value Imports di `src/routes/+page.svelte` (3,144 baris, impor L2–149):**
  - `pineValidationService.ts` (468 baris, L103): `validateAndDryRunPineScript` — **0 call site** di `+page.svelte` (*dead eager import*).
  - `mcpBridgeService.ts` (1,021 baris, L104) + `mcpHostAdapter.ts` (721 baris, L105): **1,742 baris** di-parse saat boot walau MCP **Default OFF** (ADR-0034).
  - `snapshotComposer.ts` (344 baris, L35–39) → menarik graf statis `chartSnapshotService.ts` (2,200 baris): **2,544 baris** di-parse saat boot padahal hanya dipanggil di handler aksi snapshot (L2052, L2083–2084, L2159–2160).
  - `tradingViewBridgeService.ts` (276 baris, L107–110): hanya dipakai saat event `'tradingview-bridge-open'` tiba (L926, L1530, L1536).
  - `chartCsvExportService.ts` (L40–44): hanya dipakai saat aksi ekspor CSV.
- **Status `src-tauri/src/bridge.rs` (258 baris):** **AKTIF & WAJIB DIPERTAHANKAN** (loopback `127.0.0.1:47831` + `focus_main_window` untuk `single_instance` + digard oleh `tests/browserBridgeRemoval.test.ts`).

### 4.2 Kuantifikasi Pemborosan & Arsitektur Deepening
- **Dampak Cold-Boot:** ~**5,000+ baris sumber** (`mcp*`, `snapshot*`, `pineValidation`, `tradingViewBridge`, `csvExport`) di-parse dan dievaluasi di main thread sebelum frame WebGL2 pertama interaktif (menggerus target `< 1.0 detik` ADR-0003).
- **Kategori Dependensi:** `In-process` (graf ES module & *code splitting* Vite).
- **Seam yang Diusulkan:**
  1. Konversi handler aksi jarang (`snapshotComposer`, `chartCsvExportService`, `tradingViewBridgeService`) di `+page.svelte` ke `await import(...)` on-demand, dan hapus impor mati `pineValidationService` (L103).
  2. Buat **Boot Facade** tipis (`createLazyMcpBootHandle(isEnabled)`) berbiaya `< 1 KB`: saat MCP OFF, `emitDomainEvent` & `scheduleSync` adalah *no-op* sinkron `O(1)`; `mcpBridgeService` + `mcpHostAdapter` baru di-`import()` sekali saat MCP benar-benar aktif.
- **Deletion Test & Cek ADR:** Hapus `pineValidationService` dari `+page.svelte` (**LULUS**); pertahankan `bridge.rs` & `tradingViewBridgeService.ts` (lazy-load). Patuh penuh ADR-0003 & ADR-0034.

---

## 5. Plan P5 — Rust SQLite `cache_size` Right-Sizing & Unified Storage Seam

### 5.1 Bukti Kode Primer (`9c8e06d`)
- `src-tauri/src/db/mod.rs:26-29`: `DbState { pub conn: Mutex<Connection>, pub app_data_dir: PathBuf }`.
- `src-tauri/src/db/mod.rs:50-62` (`init_connection`): menyetel `PRAGMA cache_size = -16000;` (**16 MiB**), `WAL`, `synchronous = NORMAL`, `temp_store = MEMORY`, `busy_timeout = 5000`. Catatan: unit test `test_pragmas_wal_and_foreign_keys_enabled_on_file_db` (`L158-163`) belum meng-assert `cache_size`.
- `src-tauri/src/lib.rs:189-203`: menjalankan `prune_old_candles(&conn, 3000)` 15 detik pasca-boot tanpa `PRAGMA shrink_memory`. **0 kemunculan `shrink_memory`** di seluruh `src-tauri/src/`.
- `src-tauri/src/mcp/data.rs:24-36` (`with_readonly_db`, **8 call site**: L77, 147, 171, 226, 292, 318, 363, 755): membuka `Connection::open_with_flags(..., READ_ONLY | NO_MUTEX)` baru di tiap panggilan **tanpa `PRAGMA cache_size` dan tanpa `PRAGMA busy_timeout`**.
- `src-tauri/src/commands.rs:120-127`: pada jalur fallback offline di `pub async fn fetch_candles`, `db.conn.lock()` dipanggil **sinkron langsung di thread worker async Tokio** (bukan `spawn_blocking`).
- `src-tauri/src/commands.rs:108`: meng-clone seluruh `Vec<Candle>` (`48 B/bar`) untuk dikirim ke `spawn_blocking`.
- `src-tauri/src/ai/turn_runner.rs:584-587`: diverifikasi hanya di dalam `#[tokio::test]` (bukan kode produksi).

### 5.2 Kuantifikasi Pemborosan & Mode Kegagalan
- **Plafon Page Cache Native RAM:** Koneksi utama `16 MiB` + `N` koneksi readonly MCP paralel × `~2 MiB` (default SQLite `-2000`) = **`16 + 2N` MiB** (4 panggilan MCP paralel = **24 MiB** hanya untuk pager SQLite — **30–40%** dari seluruh budget Idle RAM `60–80 MB` ADR-0003!).
- Menurunkan writer ke `-4000` (4 MiB) dan reader MCP ke `-1000` (1 MiB) memangkas plafon cache writer sebesar **12 MiB (75%)** dan reader sebesar **50%**.
- **Catatan Penting Pengukuran:** SQLite mengalokasikan page cache secara *lazy* sesuai ukuran working set DB. Pada DB kosong/kecil `< 4 MB`, penghematan RSS baru terlihat nyata pada benchmark DB terisi (mis. 50 seri × 3.000 candle ≈ 15–20 MB).
- **Risiko `SQLITE_BUSY` & Blocking:** `with_readonly_db` tanpa `busy_timeout` rentan gagal saat WAL checkpoint, dan `commands.rs:121` bisa memblokir thread async Tokio bila `prune_old_candles` sedang memegang mutex.

### 5.3 Arsitektur Deepening (`/codebase-design`)
- **Kategori Dependensi:** `Local-substitutable` (`trawangan.db` WAL file vs `Connection::open_in_memory()` untuk tes).
- **Deep Module:** Perdalam `DbState` (`src-tauri/src/db/mod.rs`) sebagai **StorageEngine Seam** tunggal dengan `StorageMemoryPolicy` (`writer_cache_kib = -4000`, `reader_cache_kib = -1000`), metode `with_writer`, `with_readonly` (menyetel `cache_size = -1000` & `busy_timeout = 5000`), dan `prune_and_reclaim` (menjalankan `PRAGMA shrink_memory;` bila `total_deleted > 0`).
- **Deletion Test & Cek ADR:** **LULUS**. Patuh penuh ADR-0003 §2E, §3, dan ADR-0025/0026.

---

## 6. Plan P6 — Idle Pine Worker Reclaim & Narrowing Linux JSC JIT

### 6.1 Bukti Kode Primer (`9c8e06d`)
- `src-tauri/src/lib.rs:25-28`: `LINUX_JSC_WORKAROUND_ENVS` menyetel `("JSC_useDFGJIT", "0")` dan `("JSC_useConcurrentJIT", "0")` secara global sebelum inisialisasi GTK (`src-tauri/src/main.rs:8-20`), dengan mekanisme override yang menghormati env var eksplisit pengguna (`std::env::var_os(key).is_none()`).
- `src/lib/services/chartSessionController.ts:269-278, 1253`: `ensurePineEngine()` mendaftarkan factory global `registerDefaultEngine('pine', () => pineRuntimeCoordinator.createWorkerEngine())`.
- `src/lib/services/pineRuntimeCoordinator.ts:246-251`: `createWorkerEngine()` mengembalikan `new TrawanganPineWorkerEngine(...)` secara *fire-and-forget* tanpa menyimpan referensi instance worker.
- `src/lib/services/pineSeriesAdapter.ts:358-400`: `TrawanganPineWorkerEngine extends PineWorkerEngine` belum memiliki metode `terminateIdle()` / `dispose()` untuk menghentikan Dedicated Web Worker secara aman.

### 6.2 Kuantifikasi Pemborosan & Arsitektur Deepening
- **Retensi RAM Worker & Penalti CPU Linux:** Begitu 1 indikator Pine pernah dijalankan lalu dihapus, Dedicated Web Worker + modul `@luxalgo/pinets` tetap hidup selamanya di heap (estimasi `~20–40 MB`, perlu verifikasi empiris RSS lokal). Di Linux, `JSC_useDFGJIT=0` memperlambat seluruh JS main thread (reaktivitas Svelte 5, bridge Vela, pan/zoom), bukan hanya worker.
- **Kategori Dependensi:** `True external` (runtime Dedicated Web Worker WebView & kelas `PineWorkerEngine` dari `@luxalgo/vela-pinets`).
- **Deep Module:** Perdalam `PineRuntimeCoordinator` dengan pelacakan `Set<ManagedPineEngine>` + *idle grace timer* default **60 detik** saat total indikator Pine aktif lintas seluruh sel `=== 0`. Setiap `execute()` / `script:run` membatalkan timer dan melakukan *transparent respawn* jika worker sudah dihentikan.
- **Protokol Benchmark Linux JSC JIT:** Karena `main.rs:10` menghormati env var eksplisit, uji coba 30 menit (`4-Grid + 10 indikator PineTS` termasuk `request.security`) dapat dijalankan langsung tanpa kompilasi ulang lewat `JSC_useDFGJIT=1 JSC_useFTLJIT=0 JSC_useConcurrentJIT=0 <trawangan-bin>`. Hanya persempit `LINUX_JSC_WORKAROUND_ENVS` jika crash `WebKitWebProcess` = `0`.
- **Cek ADR:** Patuh mutlak ADR-0003 §2C (eksekusi Pine tetap 100% di Dedicated Web Worker).

---

## 7. Plan P7 — Zero-Allocation Overlay Projection & Lazy `ChartTradingOverlay`

### 7.1 Bukti Kode Primer (`9c8e06d`)
- Ukuran file: `priceScaleOverlayController.ts` (**806 baris**), `Chart.svelte` (**1,970 baris**), `ChartTradingOverlay.svelte` (**1,847 baris**), `OrderExecutionTab.svelte` (**2,288 baris**).
- `src/lib/services/priceScaleOverlayController.ts:587-757`:
  - `computeAllPositions()` pada **setiap frame rAF** mengalokasikan: `nextDrawingMap = {}` (L631), `nextIndicatorMap = {}` (L654), `this.alerts.filter(...)` + `pos = {}` di `computeAlertPositionMap` (L729–739), serta **6–8 string sementara** (`.toFixed(3)` / `.toPrecision(8)`) untuk `nextTimeViewportSignature` (L672–695).
  - `getSnapshot()` (L748–757) meng-clone 3 map + 2 array di tiap panggilan.
- `src/lib/components/Chart.svelte:73, 144, 1764-1768`:
  - **Sudah conditional mount** (`{#if executionBridgeEnabled && providerId !== 'bitunix-cfd'}`), default `false` — **tetapi masih static eager import** di `L73`, menarik 1.847 baris `ChartTradingOverlay.svelte` + seluruh stack broker ke chunk awal Chart.

### 7.2 Kuantifikasi Pemborosan & Arsitektur Deepening
- **GC Churn 120 Hz:** **4–5 alokasi objek/array + 6–8 alokasi string per frame** = **~480–600 objek/detik + ~720–960 string/detik** saat pan/zoom/live sync.
- **Kategori Dependensi:** `In-process`.
- **Deep Module:**
  1. `OverlayProjectionBuffer` internal di `priceScaleOverlayController.ts`: mengganti string signature dengan *scalar numeric viewport tuple* (0 alokasi string), *double-buffered* position map, dan ambang kotor `OVERLAY_Y_DIRTY_THRESHOLD_PX = 0.25` agar jitter sub-pixel tidak memicu `notify()` ke DOM Svelte.
  2. Konversi `Chart.svelte:73` ke dynamic `import('./chart/ChartTradingOverlay.svelte')` via `lazyComponent.ts` agar mode murni charting benar-benar *zero parse cost* untuk stack broker.

---

## 8. Catatan Transparansi (`UNVERIFIED / GAPS`)

Untuk menjaga akurasi ilmiah sebelum implementasi di IDE lokal, beberapa detail berikut belum diverifikasi secara empiris pada sesi read-only ini dan wajib dikonfirmasi saat tiket dieksekusi:
1. **Pengukuran Heap & RSS Nyata (OS/WebKitGTK):** Estimasi `112–160 B/bar` JS heap (P1), `20–40 MB` Pine Worker heap (P6), dan delta `VmRSS` SQLite `-16000` vs `-4000` pada DB 150k baris (P5) perlu diambil dari snapshot profiler/RSS lokal sebelum menetapkan batas final.
2. **Atribusi Source-Map Chunk `build/_app/immutable/chunks/`:** Kontribusi eksak tiap modul di dalam `D7lytqF1.js` (2.1 MB) dan `tiOy0NAU.js` (657 KB) perlu diperiksa dengan `rollup-plugin-visualizer` atau build-diff saat P4 dieksekusi.
3. **Internal `@luxalgo/vela-pinets` (`PineWorkerEngine`):** Metode teardown/respawn internal di dalam `node_modules/@luxalgo/vela-pinets` perlu dibaca langsung pada Ticket P6.1 sebelum menulis `terminateIdle()`.
4. **Isi `areYMapsEqual` di `priceScaleOverlayController.ts` & body `structuredClone(next.rendererConfig)` di `chartSessionController.ts:1000-1060`:** Perlu dibaca lengkap tepat sebelum pengeditan Ticket P7.1 dan P2.3.
