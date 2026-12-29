# Deep Plan P7 — Zero-Allocation Overlay Projection & Lazy `ChartTradingOverlay`

- **Kode:** `P7`
- **Kekuatan:** `Worth exploring`
- **Status Deep Plan:** `READY (Deep Plan Lengkap)`
- **Status Implementasi:** `Pending`
- **Hub & Invarian Global:** [INDEX.md](./INDEX.md)
- **Dokumen Riset Primer:** [2026-12-29-architecture-ram-performance-deep-dive.md](../../research/2026-12-29-architecture-ram-performance-deep-dive.md)
- **Guardrail Target:** [ADR-0003](../../adr/0003-core-architecture-and-lightweight-guardrails.md) — stabil `60–120 FPS`, cold startup `< 1.0s`, minim GC pause

---

## 1. Masalah & Bukti Primer (`v0.80.0`, commit `9c8e06d`)

Audit sumber primer di jalur render overlay 120 Hz dan komponen trading `Chart.svelte` menemukan 2 sumber alokasi GC dan beban parse awal yang bisa dipangkas:

1. **Alokasi per-frame di hot path `computeAllPositions()`** (`src/lib/services/priceScaleOverlayController.ts:626–742`):
   - Setiap frame `requestAnimationFrame` (`L587–597`, `L614–619`) mengalokasikan:
     - 3 objek peta baru: `nextDrawingMap`, `nextIndicatorMap`, `nextAlertMap` (`L641, 667, 737`).
     - 1 array baru dari `this.alerts.filter(...)` (`L734–736`).
     - 6 array kunci sementara dari `Object.keys(a)` dan `Object.keys(b)` di dalam `areYMapsEqual` (`L40–45`, dipanggil 3× di `L714–716`).
     - 6–8 string sementara (`rightEdge`, `pxPerBar`, `priceRangeSig`, `scaleFlags`, `nextTimeViewportSignature`) melalui `.toFixed(3)`, `.toPrecision(8)`, dan *template literal* (`L683–707`).
   - Pada layar 120 Hz saat `liveSyncActive` atau pan/zoom berlangsung, ini memicu **~480–600 objek/array per detik** dan **~720–960 string per detik** hanya untuk memutuskan apakah overlay berubah — menyebabkan tekanan GC mikro yang mengganggu kelancaran frame.
2. **Import statis komponen execution bridge padahal Default OFF** (`src/lib/components/Chart.svelte:73–74, 144, 1764–1779`):
   - `Chart.svelte:1764` **sudah** membungkus `<ChartTradingOverlay>` dan `<FloatingQuickTradeBar>` dengan kondisi `{#if executionBridgeEnabled && providerId !== 'bitunix-cfd'}` (default `executionBridgeEnabled = false` di `L144`).
   - Namun `Chart.svelte:73–74` tetap melakukan **static eager import** terhadap `ChartTradingOverlay.svelte` (1.847 baris + stack broker) dan `FloatingQuickTradeBar.svelte`, sehingga seluruh kode tersebut tetap ikut di-parse dan menahan memori JS pada cold boot meski fitur execution bridge mati.

---

## 2. Arsitektur Target (*Deep Module & Seam*)

1. **Numeric Viewport Signature + Double-Buffer Y-Map di `priceScaleOverlayController.ts`:**
   - Ganti pembentukan string `nextTimeViewportSignature` dengan perbandingan skalar numerik langsung pada sebuah struct kecil `ViewportSignature` (`rightEdge`, `pxPerBar`, `plotW`, `plotH`, `plotTop`, `plotOff`, `minPrice`, `maxPrice`, `invert`, `scaleMode`) — **nol string** di hot path rAF.
   - Tambahkan helper *in-place* `fillAndCompareYMap(target, source)` atau double-buffer (`active` vs `scratch` `Record<string, number | null>`) yang:
     - Membandingkan nilai saat mengisi *scratch map* langsung dengan flag boolean `changed`.
     - Jika ada perubahan, cukup tukar referensi (`swap`) `active` ↔ `scratch` dan naikkan `tick`.
     - Menghapus `Object.keys()` dari jalur perbandingan `areYMapsEqual` (ganti dengan loop `for..in` + penghitung kunci tanpa alokasi array).
   - Cache daftar `matchingAlerts` (diperbarui hanya di `setAlerts` / perubahan simbol) agar `computeAlertPositionMap` tidak memanggil `.filter()` di setiap frame rAF.
2. **Lazy Component Loading untuk Trading Overlay di `Chart.svelte`:**
   - Pakai utilitas yang sudah ada `loadLazyComponent` (`src/lib/utils/lazyComponent.ts:19–40`) — **seam** yang sama dengan **P4** — untuk memuat `ChartTradingOverlay.svelte` dan `FloatingQuickTradeBar.svelte` secara dinamis **hanya** saat `executionBridgeEnabled && providerId !== 'bitunix-cfd'`.
   - Jaga `getSnapshot()` (`L752–761`) tetap mengembalikan salinan aman bagi subscriber di luar hot loop rAF sehingga tidak ada regresi reaktivitas Svelte 5.

---

## 3. Cross-Plan Interlock (Keterkaitan Wajib)

| Plan Terkait | Titik Sambung | Efek & Aturan Koordinasi |
| :--- | :--- | :--- |
| **P3** (`brokerSessionStore`) | Visibility-aware polling | P3 menekan `120–166 IPC/mnt` saat execution bridge ON dan jendela hidden; P7 memastikan saat execution bridge OFF, `ChartTradingOverlay` & `FloatingQuickTradeBar` tidak pernah ikut di-load/parse. |
| **P4** (Boot Shell Seam) | `src/lib/utils/lazyComponent.ts` | P4 dan P7 berbagi helper `loadLazyComponent` / `getCachedComponent` yang sama untuk memisahkan modul *on-demand* dari entry bundle. |

---

## 4. Tiket Implementasi (2 Tiket Atomik)

### Tiket `P7.1` — Zero-Allocation Viewport Signature & Double-Buffer Y-Map
- **File Target:**
  - `src/lib/services/priceScaleOverlayController.ts`
  - `tests/priceScaleOverlayZeroAlloc.test.ts` *(baru)*
- **Perubahan Spesifik:**
  1. Ganti implementasi `areYMapsEqual` (`L40–45`) agar memakai loop `for (const k in a)` + pencocokan jumlah kunci tanpa memanggil `Object.keys(a)` / `Object.keys(b)`.
  2. Tambah field `lastViewportSig` berbasis angka primitif (`rightEdge`, `pxPerBar`, `plotW`, `plotH`, `plotTop`, `plotOff`, `minPrice`, `maxPrice`, `invert`, `scaleMode`) dan helper `hasViewportChanged(...)` yang membandingkan angka dengan toleransi presisi (`1e-4` untuk `rightEdge`/`pxPerBar`, `1e-8` relatif atau `Math.abs` untuk harga) — **hapus pembuatan string `L683–707`**.
  3. Cache `matchingAlerts` ketika `alerts` atau `activeSymbol` berubah (`setAlerts`), lalu iterasi langsung array cache tersebut di `computeAlertPositionMap` (`L732–742`).
  4. Gunakan pasangan *scratch map* (`scratchDrawingMap`, `scratchIndicatorMap`, `scratchAlertMap`) untuk mengisi hasil proyeksi dan menukar referensi (`swap`) hanya saat `changed === true`.
  5. Buat `tests/priceScaleOverlayZeroAlloc.test.ts` yang memverifikasi:
     - Frame identik berturut-turut mengembalikan `false` dan tidak menaikkan `tick`.
     - Perubahan harga/pan/zoom/invert/log memicu `true` dan memperbarui `getSnapshot()`.
     - Perubahan daftar alert atau simbol langsung memperbarui `matchingAlerts` tanpa stale entry.
- **Invarian & Batasan:**
  - `getSnapshot()` tetap mengembalikan salinan objek yang aman untuk UI Svelte.
  - Tidak ada perubahan perilaku visual pada badge drawing, indicator, maupun alert horizontal.
- **Verifikasi:**
  - `npx vitest run tests/priceScaleOverlayZeroAlloc.test.ts`

### Tiket `P7.2` — Lazy-Load `ChartTradingOverlay` & `FloatingQuickTradeBar`
- **File Target:**
  - `src/lib/components/Chart.svelte`
- **Perubahan Spesifik:**
  1. Hapus static import `ChartTradingOverlay` dan `FloatingQuickTradeBar` di `src/lib/components/Chart.svelte:73–74`.
  2. Saat `executionBridgeEnabled && providerId !== 'bitunix-cfd'` bernilai `true` (via `$effect`), muat kedua komponen menggunakan `loadLazyComponent` dari `src/lib/utils/lazyComponent.ts`:
     - `loadLazyComponent('chart-trading-overlay', () => import('./chart/ChartTradingOverlay.svelte'))`
     - `loadLazyComponent('floating-quick-trade-bar', () => import('./chart/FloatingQuickTradeBar.svelte'))`
  3. Render `<ChartTradingOverlayComponent ... />` dan `<FloatingQuickTradeBarComponent ... />` di blok `{#if executionBridgeEnabled && providerId !== 'bitunix-cfd'}` (`L1764–1779`) setelah komponen selesai dimuat, dengan seluruh props yang identik.
- **Verifikasi:**
  - `npm run build` — pastikan `ChartTradingOverlay` terpisah ke chunk *lazy* tersendiri (tidak ikut masuk chunk utama `Chart.svelte`).
  - Uji manual singkat: aktifkan/nonaktifkan execution bridge untuk memastikan garis order & quick trade bar muncul normal.

---

## 5. Estimasi Dampak & Kriteria Selesai

- **GC pressure 120 Hz:** nol alokasi string viewport signature, nol `Object.keys()` array, dan nol `alerts.filter()` per frame rAF.
- **Cold startup & idle RAM:** modul `ChartTradingOverlay.svelte` (1.847 baris + broker stack) dan `FloatingQuickTradeBar.svelte` benar-benar keluar dari jalur parse awal saat execution bridge OFF.
- **Definisi Selesai (DoD):** `tests/priceScaleOverlayZeroAlloc.test.ts` lulus hijau, `npm run build` memisahkan chunk lazy trading overlay dengan bersih, dan status `P7` di [INDEX.md](./INDEX.md) diperbarui ke commit implementasinya.
