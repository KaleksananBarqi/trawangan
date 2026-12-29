# Deep Plan P6 — Idle Pine Worker Reclaim & Linux JSC JIT Verification

- **Kode:** `P6`
- **Kekuatan:** `Worth exploring`
- **Status Deep Plan:** `READY (Deep Plan Lengkap)`
- **Status Implementasi:** `Pending`
- **Hub & Invarian Global:** [INDEX.md](./INDEX.md)
- **Dokumen Riset Primer:** [2026-12-29-architecture-ram-performance-deep-dive.md](../../research/2026-12-29-architecture-ram-performance-deep-dive.md)
- **Guardrail Target:** [ADR-0003](../../adr/0003-core-architecture-and-lightweight-guardrails.md) — §2C Isolasi Worker PineTS, Idle RAM `60–80 MB`, Heavy Load `<= 150 MB`

---

## 1. Masalah & Bukti Primer (`v0.80.0`, commit `9c8e06d`)

Audit sumber primer di jalur runtime PineTS dan konfigurasi WebKitGTK Linux menemukan 2 sumber pemborosan RAM/CPU jangka panjang:

1. **Dedicated Web Worker PineTS hidup selamanya tanpa *tracking* maupun *idle reclaim***:
   - `ensurePineEngine()` (`src/lib/services/chartSessionController.ts:269–278`) mendaftarkan factory `() => pineRuntimeCoordinator.createWorkerEngine()` ke `registerDefaultEngine('pine', ...)`.
   - `pineRuntimeCoordinator.createWorkerEngine()` (`src/lib/services/pineRuntimeCoordinator.ts:246–251`) bersifat *fire-and-forget*: langsung mengembalikan `new TrawanganPineWorkerEngine(...)` **tanpa melacak referensi instance** di dalam coordinator.
   - `TrawanganPineWorkerEngine` (`src/lib/services/pineSeriesAdapter.ts:358–400`) belum menyediakan `terminateIdle()` atau `isIdle()` / `dispose()`, sehingga meski pengguna sudah menghapus seluruh indikator Pine (`0` indikator aktif), *worker heap* dan array `OHLCVBar[]` di cache `pine-series` tetap tertahan sampai aplikasi ditutup.
   - `pineRuntimeCoordinator.dispose()` (`src/lib/services/pineRuntimeCoordinator.ts:599–603`) hanya membersihkan `this.attachedCells` — tidak menghentikan worker engine yang sudah dibuat maupun membatalkan timer idle.
2. **Flag JavaScriptCore Linux mematikan optimasi DFG & Concurrent JIT secara permanen** (`src-tauri/src/lib.rs:20–28`):
   - `LINUX_JSC_WORKAROUND_ENVS` menetapkan `JSC_useDFGJIT=0` dan `JSC_useConcurrentJIT=0`.
   - `apply_linux_webkit_workarounds()` (`src-tauri/src/main.rs:8–14`) sudah menghormati *environment override* pengguna (`if std::env::var_os(key).is_none()`), sehingga eksperimen A/B **tidak memerlukan perubahan kode Rust terlebih dahulu**.
   - Catatan audit di `src-tauri/src/lib.rs:22–24` menegaskan `JSC_useDFGJIT=0` masih dipertahankan sampai stress-test GUI interaktif 15–30 menit (4-Grid + 10 indikator PineTS) di WebKitGTK `2.54.5` mengonfirmasi jalur DFG stabil tanpa crash `WebKitWebProcess`.

---

## 2. Arsitektur Target (*Deep Module & Seam*)

Kita memperdalam `PineRuntimeCoordinator` dan `TrawanganPineWorkerEngine` dengan **seam** *lifecycle tracking* yang tetap menjaga isolasi Worker mutlak (**ADR-0003 §2C**):

- **Tracking & Soft Reclaim di `TrawanganPineWorkerEngine` (`src/lib/services/pineSeriesAdapter.ts`):**
  - Tambahkan pelacakan eksekusi aktif (`activeExecutions: number`), stempel waktu idle terakhir (`lastIdleAt: number`), dan flag `disposed: boolean`.
  - Sediakan **interface** kecil:
    - `isIdle(): boolean` — benar jika `activeExecutions === 0`.
    - `terminateIfIdle(now: number, maxIdleMs: number): boolean` — menghentikan underlying Web Worker secara aman (memakai `super.terminate?.()` / `super.dispose?.()` bila tersedia) hanya saat idle melampaui `maxIdleMs`, menandai `disposed = true`, dan membiarkan eksekusi berikutnya memicu *transparent respawn*.
- **Idle Reclaim Scheduler di `PineRuntimeCoordinator` (`src/lib/services/pineRuntimeCoordinator.ts`):**
  - Simpan `private readonly trackedEngines = new Set<TrawanganPineWorkerEngine>()` saat `createWorkerEngine()` dipanggil.
  - Simpan satu `idleReclaimTimer` (`IDLE_RECLAIM_DELAY_MS = 60_000`) yang **hanya dijadwalkan** saat jumlah indikator aktif seluruh sel turun ke `0` (setelah `indicator:removed` atau `disposeCell`).
  - Saat ada `script:run` baru atau indikator ditambahkan, batalkan `idleReclaimTimer` seketika.
  - Saat timer 60 detik terpicu dan kondisi masih benar-benar `0` indikator aktif:
    1. Hentikan setiap engine yang idle di `trackedEngines` lalu hapus dari `Set`.
    2. Panggil `sharedSeriesCachePool.evictNamespace('pine-series')` (kontrak **P1**).
  - Pada `dispose()` (`L599–603`), batalkan `idleReclaimTimer`, bersihkan `attachedCells`, dan terminate seluruh engine terlacak agar tidak ada worker *orphan*.

---

## 3. Cross-Plan Interlock (Keterkaitan Wajib)

| Plan Terkait | Titik Sambung | Efek & Aturan Koordinasi |
| :--- | :--- | :--- |
| **P1** (`SeriesCachePool`) | `sharedSeriesCachePool.evictNamespace('pine-series')` | Saat P6 menghentikan Dedicated Worker PineTS yang idle 60 detik, P6 wajib memanggil `evictNamespace('pine-series')` agar array `OHLCVBar[]` di main thread juga ikut dibebaskan bersamaan dengan heap worker. |
| **P2** (`ChartCellLifecycle`) | `ChartSessionController.destroy()` (`L5820`) → `pineRuntime.dispose()` | Pemecahan P2 wajib mempertahankan urutan teardown ini (`pineRuntime.dispose()` sebelum `workspace.destroy()`) agar sinyal penghentian sel selalu mematikan `idleReclaimTimer` dan worker P6. |

---

## 4. Tiket Implementasi (2 Tiket Atomik)

### Tiket `P6.1` — Worker Engine Tracking & 60s Idle Reclaim di `PineRuntimeCoordinator`
- **File Target:**
  - `src/lib/services/pineSeriesAdapter.ts`
  - `src/lib/services/pineRuntimeCoordinator.ts`
  - `tests/pineWorkerIdleReclaim.test.ts` *(baru)*
- **Perubahan Spesifik:**
  1. Di `TrawanganPineWorkerEngine` (`src/lib/services/pineSeriesAdapter.ts:358–400`):
     - Tambah counter `activeExecutions` dan `lastIdleAt` pada `execute(req, handlers)` (increment saat mulai, decrement di `finally`/callback selesai/error).
     - Tambah method `isIdle()` dan `disposeWorker()` / `terminateIfIdle(now, maxIdleMs)`.
  2. Di `PineRuntimeCoordinator` (`src/lib/services/pineRuntimeCoordinator.ts:246–251, 315–359, 599–603`):
     - Lacak setiap engine hasil `createWorkerEngine()` ke `this.trackedEngines`.
     - Sediakan helper `scheduleIdleReclaimIfEmpty()` yang hanya berjalan saat seluruh sel di `this.attachedCells` memiliki `0` indikator aktif dan tidak ada engine yang sedang mengeksekusi.
     - Batalkan timer seketika pada `script:run`.
     - Saat timer `60_000 ms` terpicu, terminate seluruh engine idle, hapus dari `trackedEngines`, dan panggil `sharedSeriesCachePool.evictNamespace('pine-series')` (fallback aman ke `clearPineSeriesCache()` bila P1 belum di-merge).
     - Bersihkan timer & seluruh engine di `dispose()`.
  3. Buat `tests/pineWorkerIdleReclaim.test.ts` dengan fake timer untuk memverifikasi:
     - Worker **tidak** di-terminate selama masih ada indikator aktif atau eksekusi berjalan.
     - Worker di-terminate tepat setelah 60 detik idle (`0` indikator aktif) dan `evictNamespace('pine-series')` dipanggil sekali.
     - `script:run` baru sebelum 60 detik membatalkan timer reclaim.
     - `dispose()` membersihkan timer dan worker terlacak.
- **Invarian & Batasan:**
  - Eksekusi Pine **tidak pernah** dipindahkan ke main thread (**ADR-0003 §2C**).
  - *Transparent respawn*: jika user menambahkan indikator lagi setelah worker di-reclaim, `ensurePineEngine()` / factory tetap dapat membuat engine baru dengan normal.
- **Verifikasi:**
  - `npx vitest run tests/pineWorkerIdleReclaim.test.ts`

### Tiket `P6.2` — Protokol Stress-Test & Keputusan `JSC_useDFGJIT` di Linux
- **File Target:**
  - `src-tauri/src/lib.rs` *(hanya komentar/konstanta jika stress-test LULUS)*
  - `docs/research/2026-12-29-architecture-ram-performance-deep-dive.md` *(lampiran hasil uji)*
- **Langkah Verifikasi (Tanpa Ubah Default Sebelum Lulus):**
  1. Karena `main.rs:8–14` sudah menghormati env override, jalankan stress-test manual di Linux dengan:
     `JSC_useDFGJIT=1 JSC_useConcurrentJIT=0 <binary-trawangan>`
  2. Beban uji wajib sesuai catatan `src-tauri/src/lib.rs:22–24`: **4-Grid aktif + 10 indikator PineTS**, durasi **15–30 menit** interaktif (ganti symbol/timeframe, scroll/zoom, hapus-tambah indikator).
  3. **Kriteria Keputusan:**
     - **Jika LULUS** (0 crash `WebKitWebProcess` dan pengurangan CPU/waktu eksekusi Pine terukur): hapus `("JSC_useDFGJIT", "0")` dari `LINUX_JSC_WORKAROUND_ENVS`, tetap simpan `("JSC_useConcurrentJIT", "0")` hingga uji lanjutan terpisah.
     - **Jika GAGAL** (ada `SIGSEGV`/`SIGABRT`/reload guard terpicu): pertahankan `JSC_useDFGJIT=0` apa adanya dan catat versi WebKitGTK yang gagal di komentar `lib.rs:22`.

---

## 5. Estimasi Dampak & Kriteria Selesai

- **RAM saat chart tanpa indikator (idle):** seluruh heap Dedicated Worker PineTS + cache `pine-series` main thread dibebaskan otomatis setelah 60 detik.
- **CPU PineTS di Linux:** berpotensi naik signifikan bila `JSC_useDFGJIT=1` lulus stress-test tanpa mengorbankan stabilitas `WebKitWebProcess`.
- **Definisi Selesai (DoD):** `tests/pineWorkerIdleReclaim.test.ts` lulus hijau, hasil stress-test `JSC_useDFGJIT=1` terdokumentasi jelas (keputusan *keep* atau *drop*), dan status `P6` di [INDEX.md](./INDEX.md) diperbarui.
