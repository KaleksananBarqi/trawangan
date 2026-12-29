# Deep Plan P5 — Rust SQLite Storage Seam (`cache_size`, `shrink_memory`, `with_readonly_db` & `spawn_blocking`)

- **Kode:** `P5`
- **Kekuatan:** `Worth exploring`
- **Status Deep Plan:** `READY (Deep Plan Lengkap)`
- **Status Implementasi:** `Pending`
- **Hub & Invarian Global:** [INDEX.md](./INDEX.md)
- **Dokumen Riset Primer:** [2026-12-29-architecture-ram-performance-deep-dive.md](../../research/2026-12-29-architecture-ram-performance-deep-dive.md)
- **Guardrail Target:** [ADR-0003](../../adr/0003-core-architecture-and-lightweight-guardrails.md) — Idle RAM `60–80 MB`, Heavy Load `<= 150 MB`, Binary `<= 20 MB`, Cold Startup `< 1.0s`

---

## 1. Masalah & Bukti Primer (`v0.80.0`, commit `9c8e06d`)

Audit sumber primer di `src-tauri/src/` menemukan 4 kebocoran memori native dan *blocking hazard* pada lapisan penyimpanan SQLite:

1. **Page cache utama terlalu besar untuk anggaran idle desktop** (`src-tauri/src/db/mod.rs:56`):
   - `init_connection` menyetel `PRAGMA cache_size = -16000;` (**16 MiB** per koneksi utama). Nilai ini memakan **20–27%** dari seluruh target Idle RAM `60–80 MB` hanya untuk *page cache* SQLite, padahal setelah boot aplikasi mayoritas pembacaan candle terjadi di memori JS.
   - Tes `test_pragmas_wal_and_foreign_keys_enabled_on_file_db` (`src-tauri/src/db/mod.rs:150–176`) memeriksa `foreign_keys`, `journal_mode`, `synchronous`, `temp_store`, `busy_timeout`, dan `user_version`, tetapi **belum meng-assert `PRAGMA cache_size`**.
2. **Tidak ada pengembalian halaman memori setelah pemangkasan background** (`src-tauri/src/lib.rs:189–202`):
   - 15 detik pasca-boot, background task menjalankan `db::candles::prune_old_candles(&conn, 3000)` di dalam `spawn_blocking`.
   - Hasil `grep shrink_memory` di seluruh `src-tauri/src/` adalah **0 kecocokan**. Tanpa `PRAGMA shrink_memory;`, alokator SQLite menahan halaman kosong di *heap* native alih-alih mengembalikannya ke OS.
3. **Koneksi read-only MCP membuka cache default tanpa batas & tanpa `busy_timeout`** (`src-tauri/src/mcp/data.rs:24–35`):
   - `with_readonly_db` dipanggil di **8 lokasi** (`L77, 147, 171, 226, 292, 318, 363, 755`).
   - Setiap panggilan membuka koneksi baru via `Connection::open_with_flags(&ctx.db_path, SQLITE_OPEN_READ_ONLY | SQLITE_OPEN_NO_MUTEX)` tanpa menyetel `PRAGMA cache_size` maupun `PRAGMA busy_timeout`. Saat ada *N* query MCP konkuren, SQLite mengalokasikan default `~2 MiB` per koneksi (puncak `16 + 2N MiB`) dan rentan `SQLITE_BUSY` singkat terhadap penulis WAL.
4. **Sync `Mutex::lock()` di dalam `async fn` pada fallback offline** (`src-tauri/src/commands.rs:120–127`):
   - Cabang sukses `fetch_candles` (`L108–114`) sudah memindahkan `db_state.conn.lock()` + `cache_candles` ke `tokio::task::spawn_blocking`.
   - Namun cabang `Err(err)` fallback (`L120–127`) masih memanggil `db.conn.lock()` dan `get_cached_candles` secara sinkron langsung di *worker thread* runtime async Tokio.

*(Catatan Anti-False-Positive: `src-tauri/src/ai/turn_runner.rs:584–587` berada di dalam `#[tokio::test]` — bukan kebocoran koneksi produksi dan tidak perlu disentuh.)*

---

## 2. Arsitektur Target (*Deep Module & Seam*)

Kita memperdalam **seam** penyimpanan SQLite di `src-tauri/src/db/mod.rs` agar kebijakan memori dan timeout berada di satu tempat (**locality** tinggi, **interface** kecil):

- **Konstanta tunggal teruji di `src-tauri/src/db/mod.rs`:**
  - `PRIMARY_CACHE_SIZE_KIB: i64 = -4000` (4 MiB — penghematan langsung **~12 MiB** batas atas native RAM dibanding `-16000`).
  - `READONLY_CACHE_SIZE_KIB: i64 = -1000` (1 MiB per koneksi read-only sementara).
  - `SQLITE_BUSY_TIMEOUT_MS: i64 = 5000`.
- **Helper baru di `src-tauri/src/db/mod.rs`:**
  - `pub fn configure_readonly_connection(conn: &Connection) -> Result<()>` — menyetel `PRAGMA cache_size = -1000; PRAGMA busy_timeout = 5000; PRAGMA temp_store = MEMORY;`.
  - `pub fn reclaim_sqlite_memory(conn: &Connection) -> Result<()>` — menjalankan `PRAGMA shrink_memory;` setelah operasi pemangkasan (`prune_old_candles`).
- **Isolasi async I/O di `src-tauri/src/commands.rs`:**
  - Cabang fallback `Err(err)` pada `fetch_candles` memakai `tokio::task::spawn_blocking` dengan `app.clone()` yang sama seperti cabang `Ok`.

---

## 3. Cross-Plan Interlock (Keterkaitan Wajib)

| Plan Terkait | Titik Sambung | Efek & Aturan Koordinasi |
| :--- | :--- | :--- |
| **P1** (`SeriesCachePool`) | `pineSeriesAdapter.ts:338–343` | P1 menghilangkan *double-write* SQLite (menulis key `${providerId}:${cleanSymbol}` dan `cleanSymbol` secara identik). Gabungan P1 + P5 mengurangi *write amplification* WAL dan menjaga cache 4 MiB tetap efektif. |
| **P4** (Boot Shell Seam) | MCP Default OFF (`ADR-0034`) | P4 memastikan koneksi MCP di frontend tidak aktif saat Default OFF; P5 memastikan saat MCP ON, 8 call site `with_readonly_db` tidak memicu lonjakan `2N MiB`. |

---

## 4. Tiket Implementasi (2 Tiket Atomik)

### Tiket `P5.1` — Bounded SQLite PRAGMA Seam & Post-Prune Memory Reclaim
- **File Target:**
  - `src-tauri/src/db/mod.rs`
  - `src-tauri/src/mcp/data.rs`
  - `src-tauri/src/lib.rs`
- **Perubahan Spesifik:**
  1. Di `src-tauri/src/db/mod.rs`:
     - Definisikan konstanta `PRIMARY_CACHE_SIZE_KIB = -4000`, `READONLY_CACHE_SIZE_KIB = -1000`, `SQLITE_BUSY_TIMEOUT_MS = 5000`.
     - Perbarui `init_connection` (`L56`) agar memakai `cache_size = -4000`.
     - Tambah `pub fn configure_readonly_connection(conn: &Connection) -> Result<()>` dan `pub fn reclaim_sqlite_memory(conn: &Connection) -> Result<()>`.
     - Perbarui `test_pragmas_wal_and_foreign_keys_enabled_on_file_db` (`L150–176`) untuk meng-assert `PRAGMA cache_size == -4000`.
     - Tambah unit test `test_readonly_connection_pragmas_and_shrink_memory`.
  2. Di `src-tauri/src/mcp/data.rs`:
     - Di dalam `with_readonly_db` (`L24–35`), panggil `crate::db::configure_readonly_connection(&conn)` sebelum `f(&conn)`.
  3. Di `src-tauri/src/lib.rs`:
     - Di dalam task pemangkasan 15 detik (`L193–199`), setelah `let _ = db::candles::prune_old_candles(&conn, 3000);`, panggil `let _ = db::reclaim_sqlite_memory(&conn);`.
- **Invarian & Batasan:**
  - Jangan mengubah `journal_mode = WAL`, `synchronous = NORMAL`, `foreign_keys = ON`, atau `temp_store = MEMORY`.
  - Jangan menambah crate Cargo baru (**ADR-0003 §4**).
  - Jangan menyentuh `src-tauri/src/ai/turn_runner.rs` (unit test only).
- **Verifikasi:**
  - `cargo test --manifest-path src-tauri/Cargo.toml db::tests`

### Tiket `P5.2` — Offload Fallback `fetch_candles` ke `spawn_blocking`
- **File Target:**
  - `src-tauri/src/commands.rs`
- **Perubahan Spesifik:**
  1. Pada `fetch_candles` (`src-tauri/src/commands.rs:118–130`), pindahkan pembacaan fallback `db.conn.lock()` + `get_cached_candles(&conn, &symbol, &interval, candle_limit)` ke `tokio::task::spawn_blocking` memakai `app.clone()` dan `app_handle.try_state::<DbState>()` (selaras dengan pola cabang `Ok` di `L104–115`).
  2. Jika hasil `spawn_blocking` mengembalikan `Ok(Some(cached))` dengan `!cached.is_empty()`, kembalikan `Ok(cached)`; selain itu kembalikan `Err(err)` asli.
  3. Pastikan parameter `db: State<'_, DbState>` tetap tersedia bila masih dipakai di bagian lain fungsi, atau hapus hanya jika benar-benar *unused* agar *signature* command Tauri tidak berubah.
- **Verifikasi:**
  - `cargo check --manifest-path src-tauri/Cargo.toml`
  - `cargo test --manifest-path src-tauri/Cargo.toml`

---

## 5. Estimasi Dampak & Kriteria Selesai

- **Batas atas page cache koneksi utama:** turun dari `16 MiB` → `4 MiB` (**hemat hingga ~12 MiB** native RAM).
- **Koneksi read-only MCP:** dibatasi `1 MiB` per koneksi + `busy_timeout = 5000ms` (menghindari lonjakan `2N MiB` & error lock sementara).
- **Pasca-pruning 15 detik:** memori halaman bebas dikembalikan ke OS melalui `PRAGMA shrink_memory`.
- **Tokio runtime:** nol sync `Mutex::lock()` di jalur fallback jaringan `fetch_candles`.
- **Definisi Selesai (DoD):** seluruh tes Rust `db::tests` lulus dengan assert `cache_size == -4000`, `cargo check` bersih tanpa warning baru, dan status `P5` di [INDEX.md](./INDEX.md) diperbarui ke commit implementasinya.
