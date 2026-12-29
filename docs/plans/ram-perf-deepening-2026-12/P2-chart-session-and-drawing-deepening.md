# Deep Plan P2 — Deepening `ChartSessionController` & `ChartDrawingController`

- **Bagian dari Inisiatif:** [Hub Rencana Deepening RAM & Performa (P1–P7)](./INDEX.md)
- **Kode Plan:** `P2` | **Kekuatan Rekomendasi:** `Strong` | **Prioritas:** `#5` (Gelombang B)
- **Baseline Codebase:** `v0.80.0` (commit `9c8e06d`, 29 Desember 2026)
- **Dokumen Riset Acuan:** [2026-12-29-architecture-ram-performance-deep-dive.md §2](../../research/2026-12-29-architecture-ram-performance-deep-dive.md)
- **Keterkaitan Lintas Plan:**
  - **← P1 (`SeriesCachePool`):** `beginWorkspaceRestore()` (`chartSessionController.ts:1547`) adalah titik sambung alami untuk memanggil `sharedSeriesCachePool.flushWorkspaceEphemeralCaches()` saat pengguna berpindah workspace.
  - **→ P6 (`PineRuntimeCoordinator`):** `destroy()` (`chartSessionController.ts:5820`) memanggil `this.pineRuntime.dispose()` sebelum `this.workspace.destroy()` (`L5832`); urutan teardown ini **wajib dipertahankan** agar *idle worker reclaim* P6 selalu menerima sinyal dispose sel secara akurat.
  - **→ P7 (`PriceScaleOverlayController`):** Memperketat lifecycle teardown di `ChartCellLifecycle` memastikan listener visible-range tidak tertinggal memicu proyeksi overlay pada sel yang sudah dihancurkan.
- **Guardrail Wajib:** [ADR-0003](../../adr/0003-core-architecture-and-lightweight-guardrails.md) (PR Rejection Criterion #1: 0 memory leak di `onDestroy`, 60–120 FPS, 0 dependency baru).

---

## 1. Diagnosis Kode Primer (Terverifikasi Baris-per-Baris di `9c8e06d`)

Permukaan gabungan subsistem grafik inti mencapai **456,995 byte (12,465 baris)**:
- `src/lib/services/chartSessionController.ts`: **5,865 baris / 220,221 B**
- `src/lib/services/chartDrawingController.ts`: **3,421 baris / 114,743 B**
- `src/lib/components/Chart.svelte`: **1,970 baris / 78,416 B**
- `src/lib/services/chartStudyManager.ts`: **1,209 baris / 43,615 B**

### 1.1 Temuan Spesifik Hasil Pembacaan Body Kode

1. **6× `JSON.parse(JSON.stringify(...))` di `chartDrawingController.ts` (`L2432–2539`):**
   - `L2437`: `style: source.style ? JSON.parse(JSON.stringify(source.style)) : undefined`
   - `L2438`: `text: source.text ? JSON.parse(JSON.stringify(source.text)) : undefined`
   - `L2439`: `metadata: source.metadata ? { ...JSON.parse(JSON.stringify(source.metadata)), planId: undefined } : undefined`
   - `L2499`: `drawings: [JSON.parse(JSON.stringify(inserted))]` (di `syncNativeInsertedDrawing`)
   - `L2525`: `this.drawingClipboard = JSON.parse(JSON.stringify(source))` (di `copySelectedDrawing`)
   - `L2538`: `return this.drawingClipboard ? JSON.parse(JSON.stringify(this.drawingClipboard)) : null` (di `getDrawingClipboard`)
   - *Dampak:* Setiap duplikasi/copy/paste drawing atau **Multi-Target Position Plan** mengalokasikan string UTF-16 perantara lalu mem-parse ulang seluruh pohon objek.
2. **3× `JSON.stringify` untuk Diffing Layout Pane di `chartSessionController.ts` (`L638`, `L2049`, `L4154`, `L4226–4258`):**
   - `lastCapturedPaneLayoutByCell = new WeakMap<any, string>()` (`L638`) menyimpan hasil `JSON.stringify(current)` (`current` bertipe `PaneLayoutEntry[]` dari `this.studyManager.getPaneLayout(targetCell)` di `L4234`).
   - Setiap kali `capturePaneLayoutIfChanged` dipanggil pasca drag/double-click separator pane, ia menserialisasi seluruh array `PaneLayoutEntry[]` ke string hanya untuk mengecek `prev === serialized`.
3. **5 Koleksi Teardown Terpisah + Temuan Leak `subscribers` di `chartSessionController.ts` (`L1547–1649`, `L5793–5843`):**
   - Cleanup tersebar di `managedTimers` (`L642`, `L1561–1576`), `pendingWaitCleanups` (`L643`, `L1578–1583`, `L1606–1640`), `visibleRangeCleanupSet` (`L622`, `L1643–1649`), `workspaceEventUnsubs` (`L1585–1590`), dan `configChangedUnsubs` (`L5805–5808`), ditambah `viewportPersistTimer` (`L1555`, `L5800`).
   - **Temuan Baru:** Pada akhir `destroy()` (`L5842`), `this.notify()` dipanggil tetapi `this.subscribers` (`L538`) **tidak pernah di-`.clear()`**! Jika pemanggil gagal memanggil unsub-nya saat unmount, referensi closure Svelte tetap tertambat ke controller yang sudah mati.
4. **Catatan Verifikasi `structuredClone(next.rendererConfig)` (`L1031–1034`):**
   - Baris `1031` sudah dipagari oleh `!this.arePlainValuesEqual(this.lastAppliedReactiveRendererConfig, next.rendererConfig)` sehingga hanya terpanggil saat config benar-benar berubah, **dan** helper internal `cloneRendererConfigValue` sudah tersedia di `L1653`. Bisa diselaraskan ke `cloneRendererConfigValue(next.rendererConfig)` agar konsisten tanpa overhead `structuredClone` lintas-WebKit.

---

## 2. Desain 3 Deep Modules (`/codebase-design` + `GLOSSARY.md`)

- **Kategori Dependensi:** `In-process` (seluruhnya state memori, timer, dan kloning struktural; 0 I/O, 0 dependency baru).

### 2.1 Deep Module 1 — `DrawingSnapshot` (`src/lib/services/drawingSnapshot.ts`)
- **Seam:** Menangani seluruh kloning objek gambar teknikal, *clipboard*, dan *undo snapshot* dengan menjaga **Exchange-Aware Drawing Isolation**.
- **Kontrak Interface:**
  ```ts
  export function clonePlainData<T>(value: T): T;

  export interface DuplicateDrawingOptions {
    newId: string;
    pixelOffset: number;
    clonedAnchors?: unknown[];
    clonedPoints?: unknown[];
  }

  export function cloneDrawingSnapshot<T extends Record<string, unknown>>(source: T): T;

  export function cloneDrawingForDuplicate<T extends Record<string, unknown>>(
    source: T,
    options: DuplicateDrawingOptions
  ): T;
  ```
- **Invarian:** (1) Kloning rekursif langsung atas *plain object* & array (0 `JSON.stringify`/parse); (2) `cloneDrawingForDuplicate` selalu menyetel `metadata.planId = undefined` tanpa memutasi `source.metadata`; (3) Aman terhadap `undefined` dan nilai primitif; melindungi dari *circular reference* via `WeakMap` internal jika objek Vela menyisipkan back-reference.

### 2.2 Deep Module 2 — `PaneLayoutTracker` (memperdalam `src/lib/services/chartPaneTopology.ts`)
- **Seam:** Alih-alih membuat file baru yang dangkal, perluas `chartPaneTopology.ts` yang sudah menjadi pemilik domain **Pane Proportion** & topologi pane.
- **Kontrak Interface:**
  ```ts
  export interface PaneLayoutEntryLike {
    id?: string;
    kind?: string;
    heightWeight: number;
    members?: readonly { id?: string; type?: string; title?: string }[];
  }

  export interface PaneLayoutTracker {
    /** Mengembalikan true jika layout berubah dibanding baseline terakhir untuk cell ini; false jika pertama kali dicatat atau sama. */
    recordAndDetectChange(cell: object, current: readonly PaneLayoutEntryLike[]): boolean;
    /** Menyimpan baseline tanpa menandai perubahan (dipakai saat init/restore). */
    setBaseline(cell: object, baseline: readonly PaneLayoutEntryLike[]): void;
    hasBaseline(cell: object): boolean;
    reset(): void;
  }

  export function arePaneLayoutsEqual(
    a: readonly PaneLayoutEntryLike[] | undefined,
    b: readonly PaneLayoutEntryLike[] | undefined,
    weightEpsilon?: number // default 1e-4
  ): boolean;

  export function createPaneLayoutTracker(): PaneLayoutTracker;
  ```
- **Invarian:** (1) Menyimpan snapshot struktural ringan di `WeakMap<object, PaneLayoutEntryLike[]>` (otomatis GC saat cell Vela dihancurkan); (2) Komparasi berbasis `length`, `id`/`kind`, `Math.abs(a.heightWeight - b.heightWeight) <= weightEpsilon`, dan `members`—**0 alokasi string**.

### 2.3 Deep Module 3 — `ChartCellLifecycle` (`src/lib/services/chartCellLifecycle.ts`)
- **Seam:** Pemilik tunggal seluruh timer terkelola, *pending condition waiters*, *visible-range unsubs*, dan *event unsubs* yang sebelumnya tercecer di 5 field berbeda di `ChartSessionController`.
- **Kontrak Interface:**
  ```ts
  export interface LifecycleActiveCounts {
    timers: number;
    waits: number;
    rangeSubs: number;
    workspaceSubs: number;
    configSubs: number;
  }

  export interface ChartCellLifecycle {
    readonly isDisposed: boolean;
    scheduleTimeout(fn: () => void, delayMs: number): () => void;
    registerWaitCleanup(cleanup: () => void): () => void;
    trackVisibleRangeUnsub(unsub: () => void): () => void;
    trackWorkspaceEventUnsub(unsub: () => void): () => void;
    trackConfigChangedUnsub(unsub: () => void): () => void;
    clearPendingForRestore(): void; // membersihkan rangeSubs + waits saat beginWorkspaceRestore()
    disposeAll(): void;             // idempoten; try/catch per item; nol leak
    getActiveCounts(): LifecycleActiveCounts;
  }

  export function createChartCellLifecycle(): ChartCellLifecycle;
  ```
- **Invarian:** (1) `disposeAll()` idempoten dan membungkus setiap cleanup dengan `try/catch` sehingga 1 listener yang melempar error tidak membatalkan cleanup lainnya; (2) Segera setelah `disposeAll()`, `getActiveCounts()` pasti `{ timers: 0, waits: 0, rangeSubs: 0, workspaceSubs: 0, configSubs: 0 }`; (3) `scheduleTimeout` yang dipanggil setelah `isDisposed === true` menjadi *no-op* aman.

---

## 3. Rincian Tiket Implementasi (3 Tiket Bertahap & Teruji)

### Tiket P2.1 — Ekstrak `DrawingSnapshot` & Eliminasi 6× `JSON.parse(JSON.stringify)`
- **File Baru:** `src/lib/services/drawingSnapshot.ts`, `tests/drawingSnapshot.test.ts`
- **File Edit:** `src/lib/services/chartDrawingController.ts` (`L2432–2448`, `L2499`, `L2525`, `L2538`)
- **Langkah Eksekusi:**
  1. Implementasikan `clonePlainData`, `cloneDrawingSnapshot`, dan `cloneDrawingForDuplicate` di `drawingSnapshot.ts`.
  2. Ganti 6 panggilan `JSON.parse(JSON.stringify(...))` di `chartDrawingController.ts`.
  3. Tulis tes interface di `tests/drawingSnapshot.test.ts` (mutasi hasil clone tidak memengaruhi sumber, `metadata.planId` kosong pada duplicate, nested `style`/`text`/`anchors` terisolasi, tahan objek *circular*).
- **Kriteria Terima:**
  - `grep "JSON.parse(JSON.stringify" src/lib/services/chartDrawingController.ts` menghasilkan `0` kecocokan.
  - `tests/drawingSnapshot.test.ts`, `tests/drawingClipboard.test.ts`, `tests/exchangeAwareDrawing.test.ts`, dan `tests/bugReproEntryOverlapAndDrawingDuplicate.test.ts` lulus 100%.

### Tiket P2.2 — Perdalam `chartPaneTopology.ts` dengan `PaneLayoutTracker` (Eliminasi 3× `JSON.stringify`)
- **File Edit:**
  - `src/lib/services/chartPaneTopology.ts` (tambah `arePaneLayoutsEqual` & `createPaneLayoutTracker`)
  - `src/lib/services/chartSessionController.ts` (`L638`, `L2046–2050`, `L2699`, `L4154`, `L4226–4258`)
- **Langkah Eksekusi:**
  1. Implementasikan `arePaneLayoutsEqual` dan `createPaneLayoutTracker` di `chartPaneTopology.ts`.
  2. Ganti `lastCapturedPaneLayoutByCell` di `chartSessionController.ts` dengan `this.paneLayoutTracker`.
  3. Tambahkan tes interface di `tests/chartPaneTopology.test.ts`: memverifikasi perubahan `heightWeight` di bawah epsilon (`1e-5`) diabaikan, perubahan di atas epsilon / perubahan jumlah pane / perubahan `members` terdeteksi, dan baseline pertama mengembalikan `false`.
- **Kriteria Terima:**
  - `0` pemanggilan `JSON.stringify` pada jalur `capturePaneLayoutIfChanged` / `lastCapturedPaneLayoutByCell`.
  - `tests/chartPaneTopology.test.ts` dan `tests/workspacePaneLayout.test.ts` lulus 100%.

### Tiket P2.3 — Ekstrak `ChartCellLifecycle`, Tutup Leak `subscribers`, & Sambungkan Hook P1
- **File Baru:** `src/lib/services/chartCellLifecycle.ts`, `tests/chartCellLifecycle.test.ts`
- **File Edit:** `src/lib/services/chartSessionController.ts` (`L622`, `L642–643`, `L1032`, `L1547–1649`, `L1831–1886`, `L5793–5843`)
- **Langkah Eksekusi:**
  1. Implementasikan `createChartCellLifecycle()` dan suite tes di `tests/chartCellLifecycle.test.ts` (verifikasi `disposeAll()` idempoten, tahan cleanup yang melempar error, `getActiveCounts()` nol mutlak, dan `scheduleTimeout` pasca-dispose adalah no-op).
  2. Migrasikan `managedTimers`, `pendingWaitCleanups`, `visibleRangeCleanupSet`, `workspaceEventUnsubs`, dan `configChangedUnsubs` di `chartSessionController.ts` ke `this.lifecycle`.
  3. Di `destroy()` (`L5842–5843`): pertahankan urutan `this.pineRuntime.dispose()` (`L5820`) → `this.workspace.destroy()` (`L5832`) → `this.notify()` → **tambahkan `this.subscribers.clear()`** agar tidak ada closure tertinggal.
  4. Di `beginWorkspaceRestore()` (`L1547`): panggil `this.lifecycle.clearPendingForRestore()` (dan bila P1 sudah mendarat, panggil `sharedSeriesCachePool.flushWorkspaceEphemeralCaches()`).
  5. Ganti `structuredClone(next.rendererConfig)` di `L1032` dengan `cloneRendererConfigValue(next.rendererConfig)` agar konsisten dengan helper di `L1653`.
- **Kriteria Terima:**
  - `tests/chartCellLifecycle.test.ts`, `tests/chartSessionController.test.ts`, `tests/chartReactiveProps.test.ts`, `tests/chartReplayAndActiveCellSeam.test.ts`, dan `tests/workspaceDrawingAndGridDecoupling.test.ts` lulus 100%.

---

## 4. Protokol Benchmark & Verifikasi Empiris P2

1. **Grid-Switch Leak Test (1x1 ↔ 2x2 × 20 Siklus):**
   - Jalankan 20× perpindahan layout 1-chart ↔ 4-grid lalu panggil `destroy()`; assert `lifecycle.getActiveCounts()` seluruhnya `0` dan `subscribers.size === 0`.
2. **Drawing Duplicate Micro-Benchmark:**
   - Ukur waktu & alokasi duplikasi 50 objek **Multi-Target Position Plan** sebelum (`JSON.parse(JSON.stringify)`) vs sesudah (`DrawingSnapshot`).

---

## 5. Keputusan Terbuka (Opsional untuk `/grill-with-docs`)

1. **Epsilon `arePaneLayoutsEqual`:** Nilai `1e-4` cukup untuk menyerap derau float saat resize separator Vela; turunkan ke `1e-3` bila Vela memancarkan jitter lebih besar saat drag cepat.
2. **Apakah `ChartSessionController` perlu dipecah lebih lanjut di luar 3 modul ini?** *(Rekomendasi: cukup 3 modul terfokus ini dulu di P2 agar risiko regresi rendah dan hasil RAM/GC langsung terukur; pemecahan lanjutan seperti `StudyManager` atau `StreamCoordinator` sudah dipisah sebelumnya.)*
