# 0034. Local MCP Bridge, Hybrid Transport, and Read-Only Context Isolation

## Status
Diterima (*Accepted*), 18 Desember 2026.

## Konteks
Pengguna membutuhkan integrasi **Model Context Protocol (MCP)** lokal agar agen AI (seperti Claude Desktop, Cursor, atau klien HTTP kustom) dapat membaca konteks chart aktif, data OHLCV lintas bursa, indikator, telemetri derivatif, kalender makro, daftar alert, skrip Pine, dan Trading Plan dari `trawangan` tanpa paywall dan tanpa telemetri eksternal ([Issue #239](https://github.com/KaleksananBarqi/trawangan/issues/239)).

Namun, tiga kendala teknis dan arsitektural di `trawangan` membatasi pendekatan naive:
1. Aplikasi memakai `tauri_plugin_single_instance` dan `windows_subsystem = "windows"`, sehingga binary GUI utama tidak cocok dijalankan sebagai subprocess `stdio` MCP.
2. Sebagian state otoritatif (instrumen aktif, indikator WebGL2 Vela, strategi Pine Worker, dan mayoritas adapter bursa TypeScript) hidup di frontend Svelte, bukan di SQLite Rust.
3. Listener loopback `src-tauri/src/bridge.rs` (port `47831`) memakai `Access-Control-Allow-Origin: *` tanpa autentikasi, sementara `Opt-In Execution Bridge` (`ADR-0031`) mewajibkan pemisahan mutlak dari lapisan perencanaan dan eksekusi order broker.

## Keputusan Arsitektur

1. **Transport Hibrida (`Embedded Streamable HTTP` + `trawangan-mcp` `stdio` Proxy)**:
   - Server MCP utama tertanam di proses Rust Tauri (`src-tauri/src/mcp/`) menggunakan `rmcp` + `axum` di alamat loopback eksklusif `127.0.0.1:<port>/mcp` (default `47840`, fallback ephemeral), mendukung revisi MCP `2026-07-28` (stateless) sekaligus kompatibilitas mundur `2025-11-25` (`legacy_session_mode`).
   - Klien berbasis *subprocess* dilayani melalui crate Rust mandiri tanpa dependensi GUI di `crates/trawangan-mcp/`, yang membaca berkas penemuan `<app_data_dir>/mcp-runtime.json` (`0600`) dan mem-proxy JSON-RPC `stdin`/`stdout` ke endpoint Streamable HTTP lokal.

2. **Isolasi Keamanan & Kepatuhan `ADR-0031`**:
   - **Default OFF & Konfigurasi Terisolasi:** Fitur mati secara bawaan (`enabled: false`). Konfigurasi dan `Bearer Token` 256-bit persisten disimpan di `<app_data_dir>/mcp-config.json` (`0600`), terpisah dari tabel `app_preferences` dan ekspor workspace.
   - **Proteksi DNS Rebinding & Autentikasi:** Endpoint MCP terpisah total dari `bridge.rs` (`47831`), mengaktifkan `.enforce_origin_validation()` (`HTTP 403` untuk header `Origin` tidak sah) dan validasi *constant-time* `Authorization: Bearer <token>` (`HTTP 401`).
   - **Fase 1 100% Read-Only & Tanpa Akses Broker:** Seluruh 13 tool Fase 1 beranotasi `readOnlyHint: true`. Modul MCP dilarang mengekspos tool eksekusi order maupun membaca tabel `broker_*` dan rahasia `app_preferences` (`telegramBotToken`, `discordWebhookUrl`).

3. **Hybrid Data Plane (`MCP Live State Mirror`)**:
   - SQLite WAL dibaca langsung via proyeksi DTO *allowlist* untuk alert, watchlist, Trade Plan Vault, skrip Pine, dan cache candle.
   - Data live frontend disinkronkan secara ter-throttle (`2–4 Hz`) ke `McpServerState` dan dilengkapi kanal *request-reply* berbasis `oneshot` ber-timeout 3 detik dengan fallback aman (`stale: true`).

4. **Pengecualian Terukur terhadap Ambang 150 KB `ADR-0003 §4`**:
   - Menambahkan `rmcp`, `axum`, dan `schemars` melampaui ambang 150 KB per penambahan dependensi di `ADR-0003 §4`.
   - Pengecualian ini disetujui dengan syarat: fitur dependensi disetel minimal (`default-features = false`), server berstatus **Default OFF** (*zero runtime port & near-zero RAM overhead* saat nonaktif), dan total ukuran installer/biner rilis tetap berada jauh di bawah batas keras **20 MB** `ADR-0003 §3`.

## Alternatif yang Ditolak
- **Binary terpisah pembaca SQLite langsung:** Ditolak karena tidak dapat mengakses state chart live, adapter bursa TypeScript, indikator Vela, maupun hasil backtest Pine Worker.
- **Subcommand `--mcp-stdio` di binary GUI utama:** Ditolak karena terbentur `tauri_plugin_single_instance`, penutupan konsol `stdin`/`stdout` pada build Windows GUI, dan overhead startup WebView.
- **Berbagi port `47831` milik `bridge.rs`:** Ditolak karena CORS `*` tanpa token membuka celah DNS rebinding / eksfiltrasi data lokal oleh situs web sembarangan.

## Konsekuensi
- Agen AI lokal memperoleh akses baca terstruktur terhadap terminal `trawangan` lewat Streamable HTTP maupun `stdio` tanpa mengubah alur keamanan eksekusi broker.
- Pengawasan ukuran biner rilis (`cargo build --release`) menjadi bagian wajib dari verifikasi setiap perubahan pada modul MCP.

## Amandemen Fase 2 (18 Desember 2026) — Coalesced Subscriptions, Vision Snapshot, & Read-Only Enhancements
Memperluas `Local MCP Bridge` dengan dukungan konteks real-time dan multimodal sambil mempertahankan batas **100% Read-Only**:
1. **Push Subscriptions (`subscriptions/listen` & Fallback `2025-11-25`)**:
   - Jalur utama memakai `subscriptions/listen` (`2026-07-28`, long-lived POST SSE stream) dengan fallback `resources/subscribe`/`unsubscribe` (`2025-11-25`).
   - Seluruh event dipadatkan (*coalesced*) dengan jendela debounce minimal **500 ms per URI**, membatasi update chart hanya pada perubahan instrumen/sel atau *bar close* (nol tick milidetik), serta membatasi maksimal **16 subscriber aktif bersamaan**.
2. **Privacy-First Multimodal Chart Snapshot (`capture_chart_snapshot` & `trawangan://chart/active/snapshot.png`)**:
   - Snapshot kanvas WebGL2 memakai mode `clean` secara default (menghapus `Trader Profile Attribution` dan `Security Watermark` agar identitas personal tidak bocor ke model eksternal tanpa izin eksplisit `branded: true`).
   - Resolusi dibatasi pada `scale` default `1` (maksimal `2`) dan ukuran payload didekode maksimal **2 MB**.
3. **Concurrent Streaming `trawangan-mcp` & Ekspansi Read-Only**:
   - Proxy `trawangan-mcp` memproses request secara konkuren dan mengalirkan SSE *chunk-by-chunk* ke `stdout` (mendukung `notifications/cancelled`).
   - Penambahan tool baca-saja `get_multi_timeframe_ohlcv` (maks. 4 timeframe, total `<= 1000` bar) dan `validate_pine_script` (*dry-run* tanpa simpan/eksekusi kanvas), ring buffer observabilitas 20 panggilan di memori, serta deteksi path absolut `trawangan-mcp`.

## Amandemen Fase 3 (18 Desember 2026) — Opt-In Autonomous Workspace Mutations
Memperluas `Local MCP Bridge` agar agen AI dapat bernavigasi, memasang indikator, menggambar anotasi teknikal, menyusun Trade Plan, serta mengelola Price Alert secara otonom dengan pagar pembatas ketat:
1. **`MCP Mutation Gate` (`allowMutations: false` Default OFF)**:
   - Izin mutasi dipisahkan ke sakelar `allowMutations` di `<app_data_dir>/mcp-config.json` dan tab Settings → MCP, terpisah dari sakelar aktivasi server MCP baca-saja (`enabled`).
   - Saat `allowMutations = false`, seluruh 11 tool mutasi ditolak sebelum menyentuh kanvas atau SQLite.
   - Seluruh batas mutlak `ADR-0031` tetap berlaku penuh: nol tool eksekusi order broker/MT5 dan nol akses baca/tulis ke `broker_credentials` maupun rahasia `app_preferences`.
2. **Mode Otonom Penuh dengan Perlindungan Kepemilikan (`MCP-Authored Annotation`)**:
   - Saat `allowMutations = true`, navigasi (`focus_chart_symbol`, `set_chart_viewport`), indikator (`manage_chart_indicators`), coretan (`add_chart_drawings`, `update_chart_drawing`, `remove_chart_drawings`), rencana perdagangan (`create_trading_plan`, `update_trading_plan`, `remove_trading_plan`), serta pengingat harga (`create_price_alert`, `delete_price_alert`) dieksekusi langsung tanpa modal blokir agar alur analisis visual agent tetap lancar.
   - Coretan buatan AI wajib bertanda `metadata.source = 'mcp'`, dibatasi maksimal **20 objek per batch** dalam **1 transaksi Undo** (`Ctrl+Z`), dan agen dilarang mengubah atau menghapus coretan manual trader.
   - Rencana perdagangan buatan AI memvalidasi konsistensi arah harga (`SL` vs `Entry` vs `Targets`), mendukung input JSON terstruktur maupun Markdown deterministik (`PlanParserService`), dan memakai kebijakan default `saveToVault: false` agar *Trade Plan Vault* tidak tercemar draf otomatis tanpa permintaan eksplisit.
   - Pengingat harga buatan AI wajib menyematkan prefix `[MCP]`, dibatasi maksimal **10 alert aktif buatan MCP** secara bersamaan, dan `delete_price_alert` hanya diizinkan menghapus alert berlabel `[MCP]`.
3. **Rate Limiter Mutasi, Toast Non-Blocking, & Loop Verifikasi Visual**:
   - Endpoint mutasi dilindungi *token-bucket rate limiter* lokal (**30 aksi mutasi/menit**) serta timeout IPC frontend 5 detik.
   - UI terminal menampilkan *toast* non-blocking singkat saat MCP mengubah chart (beserta aksi cepat *Undo* dan *Bersihkan Coretan AI*), dan dua MCP Prompt baru (`annotate_market_structure`, `build_and_plot_trade_plan`) mendorong agent melakukan verifikasi visual ulang lewat `capture_chart_snapshot`.
