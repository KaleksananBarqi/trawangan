# Hub Rencana Deepening RAM & Performa `trawangan` (P1–P7)

- **Folder Inisiatif:** `docs/plans/ram-perf-deepening-2026-12/`
- **Tanggal Dibentuk:** 29 Desember 2026
- **Baseline Codebase:** `v0.80.0` (commit `9c8e06d`)
- **Dokumen Riset Primer:** [2026-12-29-architecture-ram-performance-deep-dive.md](../../research/2026-12-29-architecture-ram-performance-deep-dive.md)
- **Ringkasan Master Awal:** [2026-12-29-architecture-ram-performance-deepening-plan.md](../2026-12-29-architecture-ram-performance-deepening-plan.md)
- **Guardrail Mengikat:** [ADR-0003](../../adr/0003-core-architecture-and-lightweight-guardrails.md) — Idle RAM `60–80 MB`, Heavy Load `<= 150 MB`, Binary `<= 20 MB`, Cold Startup `< 1.0s`, stabil `60–120 FPS`

---

## Protokol Wajib untuk Agen AI (Anti-Lupa Lintas Sesi)

Setiap agen AI yang membuka sesi baru untuk melanjutkan inisiatif ini **wajib** mengikuti urutan berikut:
1. **Baca `INDEX.md` ini terlebih dahulu** untuk memahami status terkini P1–P7, keterkaitan antar-plan (*Cross-Plan Interlock*), dan invarian bersama yang tidak boleh dilanggar.
2. **Buka file plan target (`P1-*.md` s/d `P7-*.md`)** sebelum menyentuh kode atau melakukan `/grill-with-docs`.
3. **Verifikasi `git log -n 5 --oneline`** untuk melihat plan mana yang sudah di-merge agar tidak mengulang pekerjaan atau bentrok dengan refactor terbaru.
4. **Setelah selesai deep-planning atau implementasi sebuah plan**, perbarui kolom **Status** dan **Catatan Progres / Commit** pada tabel di bawah ini agar sesi berikutnya langsung mendapatkan *state* akurat.

---

## Peta Status Plan (P1–P7)

| Kode | Nama File Plan | Kekuatan | Status Deep Plan | Status Implementasi | Fokus Utama |
| :---: | :--- | :---: | :---: | :---: | :--- |
| **P1** | [P1-bounded-series-cache-pool.md](./P1-bounded-series-cache-pool.md) | `Strong` | **READY (Deep Plan Lengkap)** | `Done` (`3140813`) | RAM JS Heap: `SeriesCachePool` LRU + `maxTotalBars` + *singleflight* untuk 8 modul cache |
| **P2** | [P2-chart-session-and-drawing-deepening.md](./P2-chart-session-and-drawing-deepening.md) | `Strong` | **READY (Deep Plan Lengkap)** | `Done` (`ba4788a`) | RAM/GC/Locality: `ChartCellLifecycle`, `PaneLayoutTracker`, `DrawingSnapshot` |
| **P3** | [P3-visibility-polling-and-stream-transport.md](./P3-visibility-polling-and-stream-transport.md) | `Strong` | **READY (Deep Plan Lengkap)** | `Done` (`38ad08a`) | CPU Idle & IPC: visibility-aware `brokerSessionStore` + `createWsHeartbeat` 5:1 |
| **P4** | [P4-boot-shell-seam-and-lazy-loading.md](./P4-boot-shell-seam-and-lazy-loading.md) | `Strong` | **READY (Deep Plan Lengkap)** | `Done` (`8db57e9`) | Cold-Boot RAM & Startup: pangkas eager import `+page.svelte` & lazy MCP facade |
| **P5** | [P5-rust-sqlite-storage-seam.md](./P5-rust-sqlite-storage-seam.md) | `Worth exploring` | **READY (Deep Plan Lengkap)** | `Done` (`e504898`) | Native RAM Rust: SQLite `cache_size` `-16000 → -4000`, `shrink_memory`, `spawn_blocking` |
| **P6** | [P6-pine-worker-reclaim-and-linux-jsc.md](./P6-pine-worker-reclaim-and-linux-jsc.md) | `Worth exploring` | **READY (Deep Plan Lengkap)** | `P6.1 Done` (`e16b4ad`) — `P6.2 manual GUI stress-test pending` | Worker RAM & CPU Linux: idle reclaim 60s `PineRuntimeCoordinator` + uji DFG JIT |
| **P7** | [P7-overlay-projection-and-lazy-trading-overlay.md](./P7-overlay-projection-and-lazy-trading-overlay.md) | `Worth exploring` | **READY (Deep Plan Lengkap)** | `Done` (`8333c2d`) | FPS & GC 120Hz: `OverlayProjectionBuffer` double-buffer + lazy `ChartTradingOverlay` |

---

## Grafik Keterkaitan Antar-Plan (*Cross-Plan Interlock Matrix*)

Agar agen tidak membuat solusi terisolasi yang saling tumpang-tindih atau merusak *seam* plan lain:

| Plan Sumber | Terkait Dengan | Kontrak / Titik Sambung Bersama (*Shared Seam*) |
| :--- | :--- | :--- |
| **P1** (`SeriesCachePool`) | **P2** (`ChartCellLifecycle`) | P1 mengekspor `sharedSeriesCachePool.evictNamespace(...)` dan `flushWorkspaceEphemeralCaches()` agar P2 (saat switch workspace / destroy sel) bisa memanggil satu pintu pembersihan memori tanpa mengimpor 8 provider satu per satu. |
| **P1** (`SeriesCachePool`) | **P5** (Rust SQLite Storage) | P1 memperbaiki *double-write* SQLite di `pineSeriesAdapter.ts:338-343` (yang selama ini menulis seri identik 2× di bawah key `${providerId}:${cleanSymbol}` dan `cleanSymbol`), sehingga langsung meringankan beban halaman cache & ukuran DB yang di-tuning oleh P5. |
| **P1** (`SeriesCachePool`) | **P6** (Idle Pine Worker Reclaim) | Saat P6 menghentikan Dedicated Web Worker PineTS setelah 60 detik idle (`0` indikator aktif), P6 wajib memanggil `sharedSeriesCachePool.evictNamespace('pine-series')` agar array `OHLCVBar[]` di main thread juga ikut dibebaskan bersamaan dengan heap worker. |
| **P3** (`brokerSessionStore`) | **P4** (Boot Shell Seam) & **P7** (`ChartTradingOverlay`) | P4 & P7 menunda pemuatan `ChartTradingOverlay` dan modul broker saat **Opt-In Execution Bridge** OFF; P3 memastikan saat ON pun polling tidak memboroskan `120–166 IPC/mnt` ketika jendela hidden. |
| **P4** (Boot Shell Seam) | **P7** (`ChartTradingOverlay`) | Keduanya memakai utilitas `loadLazyComponent` (`src/lib/utils/lazyComponent.ts`) yang sama untuk memisahkan modul *on-demand* dari entry chunk `nodes/2.*.js`. |
| **P2** (`ChartCellLifecycle`) | **P6** (`PineRuntimeCoordinator`) | `ChartSessionController.destroy()` (`L5820`) memanggil `pineRuntime.dispose()`; pemecahan P2 wajib mempertahankan urutan teardown ini agar *idle reclaim* P6 tidak kehilangan sinyal sel yang dihancurkan. |

---

## Invarian Global Lintas P1–P7 (Tidak Boleh Dilanggar)

1. **Nol Dependency Bloat Baru (ADR-0003 §4):** Seluruh solusi P1–P7 dibangun dengan TypeScript/Rust standar tanpa menambah pustaka npm atau crate Cargo baru.
2. **Pengecualian Bucket C `localStorage` Tetap Utuh (ADR-0003 §2E / ADR-0024):** Eviksi RAM di P1 tidak boleh menghapus atau merusak key `trawangan_macro_cache_meta_v1` dan `trawangan_macro_metadata_v1`.
3. **Loopback Bridge `127.0.0.1:47831` & `focus_main_window` Tetap Utuh (P4):** Jangan menghapus `src-tauri/src/bridge.rs` maupun `tradingViewBridgeService.ts` (digard oleh `tests/browserBridgeRemoval.test.ts`).
4. **Isolasi Pine Worker Tetap Mutlak (ADR-0003 §2C / P6):** Reclaim hanya menghentikan worker yang benar-benar idle (`0` indikator aktif) dengan *transparent respawn*; eksekusi Pine tidak pernah dipindahkan ke main thread.
5. **Kosakata `/codebase-design` & `GLOSSARY.md`:** Setiap modul baru harus berjenis **deep module** dengan **interface** kecil, **seam** jelas, dan strategi tes *replace, don't layer*.

---

## Urutan Rekomendasi Eksekusi & Deep-Planning

1. **Gelombang A (RAM Heap & Idle CPU — Dampak Terbesar):** **P1** *(Deep Plan Ready)* → **P3** → **P4**
2. **Gelombang B (Native RAM & Lifecycle Stability):** **P5** → **P2**
3. **Gelombang C (Worker Reclaim, Linux JIT & 120Hz Polish):** **P6** → **P7**
