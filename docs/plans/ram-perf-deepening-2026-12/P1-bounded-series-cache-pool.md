# Deep Plan P1 — Bounded Series Cache Module (`SeriesCachePool`)

- **Bagian dari Inisiatif:** [Hub Rencana Deepening RAM & Performa (P1–P7)](./INDEX.md)
- **Kode Plan:** `P1` | **Kekuatan Rekomendasi:** `Strong` | **Prioritas:** `#1` (Gelombang A)
- **Baseline Codebase:** `v0.80.0` (commit `9c8e06d`, 29 Desember 2026)
- **Dokumen Riset Acuan:** [2026-12-29-architecture-ram-performance-deep-dive.md §1](../../research/2026-12-29-architecture-ram-performance-deep-dive.md)
- **Keterkaitan Lintas Plan:**
  - **→ P2 (`ChartCellLifecycle`):** P1 menyediakan `flushWorkspaceEphemeralCaches()` agar P2 dapat membebaskan cache efemeral saat switch workspace / destroy sel dalam 1 panggilan.
  - **→ P5 (Rust SQLite Storage):** Tiket `P1.2` sekaligus menutup *double-write* SQLite di `pineSeriesAdapter.ts:338-343` agar ukuran DB dan beban page cache P5 tidak berlipat ganda.
  - **→ P6 (Idle Pine Worker Reclaim):** P1 menyediakan `evictNamespace('pine-series')` yang akan dipanggil oleh `PineRuntimeCoordinator` saat worker PineTS direclaim setelah 60 detik idle.
- **Guardrail Wajib:** [ADR-0003](../../adr/0003-core-architecture-and-lightweight-guardrails.md) (Idle RAM `60–80 MB`, Heavy Load `<= 150 MB`, 0 dependency baru, Bucket C `localStorage` makro tetap utuh).

---

## 1. Diagnosis Kode Primer (Terverifikasi Baris-per-Baris di `9c8e06d`)

Saat ini terdapat **8 modul produksi** yang menyimpan cache bar OHLCV atau kuotasi live menggunakan `new Map()` mentah tanpa batas global, tanpa eviksi LRU, dan dengan mekanisme *in-flight* yang terduplikasi atau tidak ada sama sekali:

| # | Modul Target | Simbol `Map` & Baris | Tipe Nilai | TTL Saat Ini | Masalah Memori / Arsitektur Terverifikasi |
| :---: | :--- | :--- | :--- | :--- | :--- |
| 1 | `src/lib/services/formula/formulaChartCoordinator.ts` | `legCache` (L111), `inFlight` (L112), `metaCache` (L113) | `OhlcBar[]`, `FormulaSnapshotMeta` | `LEG_CACHE_TTL_MS = 12_000` (L52) | Tidak ada batas jumlah key di `legCache` maupun `metaCache`; entri expired hanya diabaikan saat key yang sama dibaca ulang (tidak pernah di-evict jika user pindah simbol/formula). |
| 2 | `src/lib/services/macroBasketCoordinator.ts` | `componentCache` (L158), `seriesCache` (L159), `seriesMetaCache` (L160), `inflightSlots` (L162) | `ComponentBarSeries[]` (15–20 koin × ratusan bar!), `Candle[]`, `MacroSeriesCacheMeta` | `seriesFreshTtlMs` / `metadataTtlMs = 15m` | **Tidak punya method `clearCache()` sama sekali**; `componentCache` menahan array multi-koin sangat besar selamanya di JS heap. |
| 3 | `src/lib/services/pineSeriesAdapter.ts` | `inMemoryCache` (L275, L295, L320, L346) | `{ fetchedAt, bars: OHLCVBar[] }` | `60_000` ms (`5_000` ms untuk sub-menit, L297) | Tidak ada batas entri/bar, **tidak ada *singleflight dedup*** (4 indikator pada 4-grid memicu 4 fetch paralel untuk seri sama), **plus double-write SQLite** di L338–343 (`${providerId}:${cleanSymbol}` **dan** bare `cleanSymbol`). |
| 4 | `src/lib/services/hyperliquidSubMinuteProvider.ts` | `liveBarsByKey` (L55, L60, L325) | `Map<number, Candle>` (cap `1,500` bar/key) | Tidak ada | Jumlah key `(coin, bucketMs)` **tak terbatas** dan **tidak dibersihkan saat `unsubscribe`**; 20 koin × 4 bucket = 80 key ≈ **13.4–19.2 MB** tertahan permanen. |
| 5 | `src/lib/services/market/index.ts` | `tickerCache` (L132, L447–448, L715–717, L756–758, L877–879) | `TickerInfo` | Tidak ada | Menyimpan 2 key per simbol (`${providerId}:${norm}` + legacy `norm`) tanpa batas kapasitas; terus tumbuh seiring pencarian/watchlist historis. |
| 6 | `src/lib/services/bitunixProvider.ts` | `formingCache` (L338, L415, L423, L447, L843, L904, L1078) | `OHLCV` | Tidak ada | Key `${symbol}:${interval}` menumpuk permanen lintas sesi ganti pair/timeframe. |
| 7 | `src/lib/services/bitunixCfdProvider.ts` | `latestQuotes` (L331, L370, L499, L518, L744) | `BitunixCfdQuote` | Tidak ada | Tumbuh tanpa batas untuk semua simbol CFD yang pernah disentuh. |
| 8 | `src/lib/services/mt5ChartProvider.ts` | `lastKnownBars` (L62, L147, L172, L206) | `OHLCV` | Tidak ada | Key `${clean}:${normTf}` tidak pernah di-evict setelah unsubscribe. |

**Catatan Scope Luar P1 (Sengaja Tidak Digabung Dulu agar Fokus & Aman):**
- `symbolLogoCache.ts:15` (`memoryCache` — string URL kecil), `alertService.ts:143` (`previousTicks` — terikat langsung ke daftar alert aktif yang sudah berbatas), `timelineMarksController.ts:402` (`loadedPlans` — diganti utuh tiap load), `pineStrategyTelemetry.ts:505` (`telemetryMap` — dibersihkan saat dispose cell di P2/P6).

---

## 2. Desain Deep Module: `SeriesCachePool` (`/codebase-design`)

- **Kategori Dependensi:** `In-process` (struktur data memori murni; 0 I/O, 0 dependency eksternal).
- **Lokasi File Baru:** `src/lib/services/seriesCachePool.ts`
- **Penempatan Seam:** Satu modul mendalam yang menyembunyikan seluruh kompleksitas LRU, akuntansi jumlah bar (`totalBars`), kadaluwarsa TTL, *singleflight deduplication*, serta *pinned key* di balik **interface** kecil.

### 2.1 Kontrak Interface TypeScript Lengkap

```ts
export type SeriesCacheNamespace =
  | 'formula-leg'
  | 'formula-meta'
  | 'macro-component'
  | 'macro-series'
  | 'macro-meta'
  | 'pine-series'
  | 'hl-subminute'
  | 'ticker'
  | 'forming-bar'
  | 'cfd-quote'
  | 'mt5-last-bar';

export interface SeriesCachePolicy {
  /** Batas maksimum jumlah key di namespace ini (wajib > 0). */
  maxEntries: number;
  /** Batas maksimum total objek bar OHLCV lintas semua key di namespace ini (opsional, >= 0). */
  maxTotalBars?: number;
  /** TTL default dalam milidetik; undefined berarti tidak kadaluwarsa berdasarkan waktu. */
  ttlMs?: number;
  /** Fungsi penghitung jumlah bar dalam 1 entri (wajib bila maxTotalBars disetel). */
  measureBars?: (value: unknown) => number;
  /** Jika true, ikut dibersihkan saat flushWorkspaceEphemeralCaches() dipanggil (hook P2). */
  evictOnWorkspaceSwitch?: boolean;
}

export interface SeriesCacheStats {
  entries: number;
  totalBars: number;
  hits: number;
  misses: number;
  evictions: number;
  inFlightCount: number;
}

export interface SeriesCachePool {
  registerNamespace(ns: SeriesCacheNamespace, policy: SeriesCachePolicy): void;
  get<T>(ns: SeriesCacheNamespace, key: string, options?: { now?: number; ttlMs?: number }): T | undefined;
  set<T>(ns: SeriesCacheNamespace, key: string, value: T, options?: { now?: number }): void;
  getOrFetch<T>(
    ns: SeriesCacheNamespace,
    key: string,
    fetcher: () => Promise<T>,
    options?: { force?: boolean; now?: number; ttlMs?: number; shouldCache?: (value: T) => boolean }
  ): Promise<T>;
  /** Lindungi key yang sedang disubscribe aktif dari eviksi LRU (ref-counted). */
  pin(ns: SeriesCacheNamespace, key: string): () => void;
  delete(ns: SeriesCacheNamespace, key: string): boolean;
  evictNamespace(ns: SeriesCacheNamespace): number;
  flushWorkspaceEphemeralCaches(): number;
  evictAll(): void;
  getStats(ns?: SeriesCacheNamespace): SeriesCacheStats;
}
```

### 2.2 Mekanisme Internal & Invarian Ketat

1. **O(1) Zero-Overhead LRU via JavaScript `Map` Insertion Order:**
   - JavaScript `Map` menjamin urutan iterasi sesuai urutan penyisipan (*insertion order*).
   - Pada setiap `get()` yang *hit* dan belum expired: lakukan `map.delete(key); map.set(key, entry);` untuk mempromosikan key ke posisi *most-recently-used* (MRU) dalam `O(1)` tanpa struktur *doubly-linked list* tambahan.
   - Saat eviksi: iterasi `map.keys()` dari depan (paling lama tidak dipakai / LRU), lewati key yang sedang memiliki `pinCount > 0` atau ada di `inFlight`, lalu hapus sampai `entries <= maxEntries` **dan** `totalBars <= maxTotalBars`.
   - **Edge Case Jika Semua Key di-Pin:** Berhenti setelah 1 lintasan penuh (jangan *infinite loop*) dan catat warning dev; key tetap dibersihkan otomatis saat `unpin()` dipanggil jika kapasitas sedang berlebih.
2. **Akuntansi `totalBars` Akurat:**
   - Setiap `CacheEntry` menyimpan `barCount: number` yang dihitung sekali saat `set()` memakai `policy.measureBars?.(value) ?? 0`.
   - Saat menimpa key yang sudah ada, kurangi `old.barCount` lalu tambahkan `new.barCount` sehingga `namespace.totalBars` selalu 100% sinkron dengan isi `Map`.
3. **Singleflight `getOrFetch` Aman Terhadap Error & Array Kosong:**
   - `options.shouldCache` default: `(v) => Array.isArray(v) ? v.length > 0 : v !== undefined && v !== null`. Ini mencegah hasil error jaringan atau array kosong `[]` menimpa cache atau meracuni cache untuk TTL penuh.
   - Slot `inFlight` **wajib** dihapus dalam blok `finally` agar rejection tidak pernah mengunci key.
4. **Isolasi Tes (`createSeriesCachePool` vs `sharedSeriesCachePool`):**
   - Ekspor fungsi pabrik `createSeriesCachePool(clock?: () => number)` **dan** singleton default `sharedSeriesCachePool` yang sudah meregistrasikan seluruh 11 namespace dengan *default policy* di §2.3.
   - Semua coordinator/provider menerima `cachePool?: SeriesCachePool` opsional di constructor/options (default `sharedSeriesCachePool`), sehingga unit test tidak saling bocor state!

### 2.3 Tabel Default Policy per Namespace (Kalibrasi Awal ADR-0003)

Estimasi ukuran rata-rata 1 objek `OHLCV` di JSC/WebKitGTK ≈ `~140 B`. Target plafon total seluruh cache bar JS heap di P1: **`<= 55,000` bar ≈ `<= 7.7 MB`** (turun drastis dari skenario tak terbatas `27–39 MB`!):

| Namespace | `maxEntries` | `maxTotalBars` | `ttlMs` | `measureBars` | `evictOnWorkspaceSwitch` | Estimasi Max Heap |
| :--- | :---: | :---: | :---: | :--- | :---: | :---: |
| `formula-leg` | `24` | `12_000` | `12_000` | `arr.length` | `true` | `~1.7 MB` |
| `formula-meta` | `32` | — | — | — | `true` | `< 50 KB` |
| `macro-component` | `8` | `16_000` | `15 * 60_000` | `sum(s.bars.length)` | `true` | `~2.2 MB` |
| `macro-series` | `16` | `12_000` | — | `v.bars.length` | `false` | `~1.7 MB` |
| `macro-meta` | `32` | — | — | — | `false` | `< 20 KB` |
| `pine-series` | `24` | `10_000` | `60_000` | `v.length` | `false` *(evict via P6!)* | `~1.4 MB` |
| `hl-subminute` | `8` | `6_000` | — | `map.size` | `true` | `~0.85 MB` |
| `ticker` | `300` | — | — | — | `false` | `~120 KB` |
| `forming-bar` | `64` | — | — | — | `true` | `< 20 KB` |
| `cfd-quote` | `128` | — | — | — | `false` | `< 40 KB` |
| `mt5-last-bar` | `64` | — | — | — | `true` | `< 20 KB` |
| **TOTAL PLAFON** | — | **`56,000` bar** | — | — | — | **`~8.1 MB` (Hard Cap)** |

---

## 3. Rincian Tiket Implementasi (4 Tiket Bertahap & Teruji)

### Tiket P1.1 — Bangun Deep Module `SeriesCachePool` & Suite Tes Interface
- **File Baru:**
  - `src/lib/services/seriesCachePool.ts`
  - `tests/seriesCachePool.test.ts`
- **Langkah Eksekusi:**
  1. Implementasikan `createSeriesCachePool`, `DEFAULT_SERIES_CACHE_POLICIES` (sesuai tabel §2.3), dan `sharedSeriesCachePool`.
  2. Validasi `registerNamespace`: tolak `maxEntries <= 0` atau `maxTotalBars < 0` dengan `RangeError`.
  3. Tulis unit test menyeluruh di `tests/seriesCachePool.test.ts`:
     - Eviksi LRU berdasar `maxEntries` + promosi LRU saat `get()`.
     - Eviksi LRU berdasar `maxTotalBars` (menghapus beberapa entri tertua sekaligus hingga `totalBars <= maxTotalBars`) + akurasi `totalBars` saat menimpa key yang sama.
     - Proteksi `pin()` / `unpin()` mencegah key aktif ter-evict, lalu langsung memicu eviksi tertunda saat `unpin()` bila kapasitas sedang berlebih.
     - Kadaluwarsa TTL memakai `now` injeksi (termasuk override `options.ttlMs` per panggilan untuk kasus sub-menit `pine-series` 5 detik vs 60 detik).
     - `getOrFetch()` menggabungkan 5 panggilan paralel menjadi tepat 1 `fetcher()`, tidak men-cache error/rejection, tidak men-cache `[]` bila `shouldCache` menolak, dan membersihkan slot `inFlight` di `finally`.
     - `evictNamespace()` hanya mengosongkan namespace target; `flushWorkspaceEphemeralCaches()` hanya mengosongkan namespace dengan `evictOnWorkspaceSwitch: true`.
- **Kriteria Terima:** `npx vitest run tests/seriesCachePool.test.ts` lulus 100%; `npm run check` 0 error.

---

### Tiket P1.2 — Migrasi `formulaChartCoordinator`, `macroBasketCoordinator`, dan `pineSeriesAdapter` (+ Fix Double-Write SQLite)
- **File Edit:**
  - `src/lib/services/formula/formulaChartCoordinator.ts` (`L52`, `L104–183`)
  - `src/lib/services/macroBasketCoordinator.ts` (`L156–164`, `L255–290`, `L695–735`, `L805–865`, `L995–1040`)
  - `src/lib/services/pineSeriesAdapter.ts` (`L268–353`)
- **Langkah Eksekusi:**
  1. **`formulaChartCoordinator.ts`:**
     - Tambah `cachePool?: SeriesCachePool` di constructor options (default `sharedSeriesCachePool`).
     - Ganti `this.legCache` + `this.inFlight` di `fetchLegBars()` dengan `this.cachePool.getOrFetch('formula-leg', cacheKey, ..., { force: forceRefresh, now: this.now() })`.
     - Ganti `this.metaCache` dengan namespace `'formula-meta'`.
     - `clearCache()` memanggil `evictNamespace('formula-leg')` + `evictNamespace('formula-meta')`.
  2. **`macroBasketCoordinator.ts`:**
     - Tambah `cachePool?: SeriesCachePool` di `MacroCoordinatorOptions` (default `sharedSeriesCachePool`).
     - Ganti `componentCache`, `seriesCache`, dan `seriesMetaCache` ke namespace `'macro-component'`, `'macro-series'`, `'macro-meta'`.
     - Tambahkan method publik `clearMemoryCache(): void` yang meng-evict ketiga namespace tersebut **tanpa menyentuh `localStorage` Bucket C (`trawangan_macro_cache_meta_v1` & `trawangan_macro_metadata_v1`)**.
  3. **`pineSeriesAdapter.ts`:**
     - Tambah `cachePool?: SeriesCachePool` di `PineFetchSeriesAdapterOptions` (pertahankan kompatibilitas `inMemoryCache` opsional bila masih ada tes lama yang menyuntikkannya, atau migrasikan tes tersebut ke `cachePool` sesuai prinsip *replace, don't layer*).
     - Ganti cek manual `inMemoryCache.get/set` (L295–346) dengan `cachePool.getOrFetch('pine-series', cacheKey, ..., { ttlMs: effectiveTtlMs })` sehingga `request.security()` kini otomatis mendapatkan **singleflight dedup** (0 fetch ganda pada 4-grid!).
     - **Bonus Fix Lintas Plan (P1 ↔ P5) di `pineSeriesAdapter.ts:338-343`:** Hapus penulisan ganda `void sqliteSaver(parsed.cleanSymbol, tf, fetchedCandles)`! Simpan **hanya satu kali** di bawah kunci kanonik `providerSymbolKey` (`${parsed.providerId}:${parsed.cleanSymbol}`), karena loader di L308 memang membaca `providerSymbolKey` lebih dulu.
- **Tes yang Diverifikasi / Diperbarui:**
  - `tests/formulaProviderAndWorkspace.test.ts`
  - `tests/macroBasketSynthesis.test.ts`
  - `tests/fetchSeriesAdapter.test.ts` / `tests/pineRuntimeCoordinator.test.ts`
- **Kriteria Terima:** Semua tes lulus; verifikasi dengan tes baru bahwa 4 panggilan `fetchSeries` paralel untuk simbol sama hanya memicu **1×** `networkFetcher` dan **1×** `sqliteSaver`.

---

### Tiket P1.3 — Migrasi `hyperliquidSubMinuteProvider` + Proteksi `pin()` untuk Key Aktif
- **File Edit:**
  - `src/lib/services/hyperliquidSubMinuteProvider.ts` (`L32–70`, `L72–115`, `L303–345`)
- **Langkah Eksekusi:**
  1. Tambah `cachePool?: SeriesCachePool` di `HyperliquidSubMinuteProviderDeps` (default `sharedSeriesCachePool`).
  2. Ganti `const liveBarsByKey = new Map<string, Map<number, Candle>>()` (L55) dengan penyimpanan di namespace `'hl-subminute'`.
  3. Di dalam `subscribeSubMinute`: panggil `const unpin = cachePool.pin('hl-subminute', bufferKey)` saat subscribe dimulai, dan panggil `unpin()` di dalam fungsi *cleanup/unsubscribe*! Dengan ini, koin sub-menit yang sedang aktif di chart **tidak akan pernah di-evict**, sedangkan koin lama yang sudah ditinggalkan otomatis ter-evict oleh LRU begitu user membuka > 8 koin atau total bar > `6,000`.
  4. Pertahankan batas `MAX_BUFFER_BARS = 1500` per key, dan pastikan setiap `recordLiveBar` memanggil `cachePool.set('hl-subminute', bufferKey, map)` (atau helper update bar count) agar akuntansi `totalBars` selalu akurat.
- **Tes yang Diverifikasi / Diperbarui:** `tests/subMinuteTimeframe.test.ts` (tambahkan kasus: subscribe 10 koin berurutan lalu unsubscribe → memverifikasi hanya <= 8 key / <= 6,000 bar tertahan, sedangkan koin yang sedang di-pin tetap utuh).
- **Kriteria Terima:** `npx vitest run tests/subMinuteTimeframe.test.ts` lulus 100%.

---

### Tiket P1.4 — Migrasi Quote/Ticker Caches & Sambungkan Hook Flush Workspace (Jembatan ke P2)
- **File Edit:**
  - `src/lib/services/market/index.ts` (`L132`, `L447–448`, `L715–717`, `L756–758`, `L877–879`)
  - `src/lib/services/bitunixProvider.ts` (`L338`, `L415`, `L423`, `L447`, `L843`, `L904`, `L1078`)
  - `src/lib/services/bitunixCfdProvider.ts` (`L331`, `L370`, `L499`, `L518`, `L744`)
  - `src/lib/services/mt5ChartProvider.ts` (`L62`, `L147`, `L172`, `L206`)
  - `src/routes/+page.svelte` (atau `src/lib/services/workspaceSession.ts` saat perpindahan workspace aktif)
- **Langkah Eksekusi:**
  1. Migrasikan `tickerCache` (`'ticker'`), `formingCache` (`'forming-bar'`), `latestQuotes` (`'cfd-quote'`), dan `lastKnownBars` (`'mt5-last-bar'`) ke `SeriesCachePool`.
  2. Saat user berpindah workspace (melalui `WorkspaceSession` / handler switch workspace di `+page.svelte`), panggil `sharedSeriesCachePool.flushWorkspaceEphemeralCaches()` sehingga seluruh namespace efemeral (`formula-leg`, `formula-meta`, `macro-component`, `hl-subminute` non-pinned, `forming-bar`, `mt5-last-bar`) langsung dibersihkan.
  3. Tambahkan log debug ringkas (hanya saat diagnostic logger aktif) atau ekspos `sharedSeriesCachePool.getStats()` ke `DiagnosticConsoleDrawer` agar konsumsi cache bisa dipantau langsung saat stress test.
- **Tes yang Diverifikasi / Diperbarui:**
  - `tests/bitunixCfdProvider.test.ts`
  - `tests/mt5BridgeAndProvider.test.ts`
  - Seluruh tes `market/` & watchlist (`npm test`).
- **Kriteria Terima:** `npm run check` 0 error; `npm test` 100% lulus; tidak ada lagi `new Map()` cache OHLCV/ticker tanpa batas di 8 modul target.

---

## 4. Protokol Benchmark & Verifikasi Empiris P1

1. **Automated Soak Test (Vitest / Headless):**
   - Simulasikan 30 simbol × 4 timeframe di `pineSeriesAdapter` + 10 koin di `hyperliquidSubMinuteProvider` + 10 formula di `formulaChartCoordinator` + 6 macro index di `macroBasketCoordinator`.
   - Assert `sharedSeriesCachePool.getStats().totalBars <= 56_000` dan `evictions > 0` (membuktikan batas keras bekerja).
2. **Desktop RSS & Heap Check (Lokal):**
   - Buka `trawangan`, catat `Idle RAM` lewat `StatusBar` (`get_process_memory`).
   - Lakukan sesi 15 menit ganti-ganti 20 simbol, 3 formula chart, 2 macro index (`TOTAL`, `USDT.D`), dan 4-grid sub-minute Hyperliquid, lalu ganti workspace.
   - Verifikasi `Heavy Load RAM <= 150 MB` dan setelah kembali ke 1 chart + ganti workspace, RAM turun mendekati baseline (tidak naik monoton menuju `ExceededMemoryLimit`).

---

## 5. Keputusan Terbuka (Opsional untuk `/grill-with-docs` Sebelum Eksekusi)

1. **Plafon `maxTotalBars` (`56,000` bar ≈ `8.1 MB`):** Apakah angka ini sudah pas, atau ingin lebih ketat lagi (mis. `30,000` bar ≈ `4.2 MB`) untuk perangkat RAM 4–8 GB? *(Rekomendasi: mulai dari `56,000` bar agar tidak memicu miss cache pada 4-grid + macro basket, lalu kalibrasi dari data `getStats()` nyata.)*
2. **Penghentian Double-Write SQLite di `pineSeriesAdapter.ts:340-342`:** Apakah ada modul legacy lain yang masih membaca candle Pine dari SQLite menggunakan *bare symbol* tanpa prefix `providerId:`? *(Rekomendasi: cek dengan `grep "get_cached_candles\|load_cached_candles"` sebelum menghapus 3 baris tersebut di Tiket P1.2.)*
3. **Menyertakan `symbolLogoCache.ts`:** Apakah dibiarkan terpisah (ukuran kecil, hanya string URL) atau sekalian diberi cap `maxEntries: 500`? *(Rekomendasi: biarkan terpisah dulu agar P1 fokus 100% pada data seri & kuotasi pasar.)*
