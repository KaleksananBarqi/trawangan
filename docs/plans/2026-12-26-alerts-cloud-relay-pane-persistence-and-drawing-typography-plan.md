# Plan Implementasi: Perbaikan Alert Engine, Bitunix Webhook & Cloud Relay 24/7, Stabilisasi Pane Gabungan, dan Tipografi Drawing Terpadu

**Tanggal:** 2026-12-26  
**Status:** Selesai dengan Revisi Pasca-Testing  
**Dokumen Terkait:** `ADR-0010` (Alert Management), `ADR-0017` (Background Alert Engine), `ADR-0023` (Workspace State v2 & Pane Layout), `ADR-0025` (SQLite Persistence), `ADR-0027` (DrawingScope & Active Plan Ownership), `ADR-0038` (Unified Drawing Typography Contract)

> [!NOTE]
> **Revisi Pasca-Testing (2026-12-26):**
> 1. **WS2 — Bitunix Super Alert Webhook dihapus:** Pengujian langsung terhadap endpoint `openapi.bitunix.com/.../tv/webhook` terkena blokir WAF/Cloudflare `HTTP 403`. Cloud Alert Relay 24/7 kini fokus penuh pada **Telegram Bot** (`docs/guides/cloud-alert-relay-telegram.md`) dan menyediakan kode Worker siap tempel (`worker-dashboard.js`) langsung di Settings.
> 2. **WS4 — Kustomisasi Tipografi Drawing:** Disesuaikan dengan kapabilitas native `@luxalgo/vela@0.8.3` (5 preset ukuran `tiny`..`huge`, bold, italic, warna, serta `rgba` background/opacity & border untuk shape bergaya box). Rincian lengkap ada di `docs/adr/0038-unified-drawing-typography-contract.md`.
> 3. **Native HTTP IPC:** Seluruh request `GET`/`POST`/`PUT` ber-header kustom dirutekan melalui Rust `reqwest` (`http_get`, `http_post`, `http_put`) untuk menghindari error WebKitGTK `Load failed`.

---

## Ringkasan Keputusan Hasil Grilling

| Workstream | Keputusan Final |
|---|---|
| **WS1 — Bug Alert False Trigger** | (1) Kondisi `crossing`, `crossing_up`, `crossing_down` (`above`/`below`) **wajib** punya minimal 1 *baseline tick* (tidak pernah trigger pada tick pertama startup/reload/baru dibuat); (2) Isolasi evaluasi & `previousTicks` per `providerId:symbol` + migrasi backfill `provider_id` untuk alert lama di SQLite; (3) Pause evaluasi saat user men-drag garis alert di chart; (4) Tampilkan warning visual di modal buat alert jika `greater_than`/`less_than` sudah terlewati harga saat ini. |
| **WS2 — Bitunix Webhook & Cloud Relay 24/7 (Opsi C Hybrid)** | (1) Tambah kanal **Bitunix Super Alert Webhook** langsung di `trawangan` (jalan saat laptop hidup, sejajar Telegram/Discord); (2) Tambah integrasi **OPSIONAL** ke **Cloudflare Worker self-hosted gratis** (auth `Worker URL + Bearer Secret`, Cron 1 menit + KV, khusus Price Alert horizontal) agar notif tetap nyala 24/7 ke Bitunix App / Telegram saat laptop mati; (3) Sediakan template Worker siap deploy + panduan lengkap bahasa Indonesia di `docs/guides/` dan di dalam Settings. |
| **WS3 — Anti-Pecah Pane Gabungan (Stochastic + QT)** | (1) **Event-driven Sticky Pane Topology Reconciliation** tanpa batas timeout keras 3000ms; (2) **Incomplete-Mount Auto-Save Guard** untuk memblokir `pane:changed` menimpa `paneLayout` tersimpan saat indikator belum 100% ter-mount; (3) Update `paneLayout` tersimpan hanya untuk aksi split/reorder eksplisit user setelah mount lengkap (berlaku lintas restart, switch workspace, switch simbol/timeframe, dan toggle hide/show). |
| **WS4 — Kustomisasi Tipografi Drawing + AI & MCP (Jalur A)** | Kontrak `DrawingText` terpadu di seluruh drawing ber-teks (`fontSize` 8–48px / extended scale, `bold`, `italic`, `color`, `backgroundColor` + opacity, `borderColor`, `hAlign`, `vAlign`), perbaikan mismatch key `halign`/`valign` → `hAlign`/`vAlign` terhadap `@luxalgo/vela`, UI seragam di Floating Toolbar + Drawing Settings + Drawing Templates, serta akses penuh via **MCP (`add_chart_drawings`, `update_chart_drawing`)** dan **AI internal (Rembug)**. |
| **Di Luar Cakupan (Out of Scope)** | **Trade Plan ↔ Workspace**: Active Trading Plan sudah tertaut ke `workspaceId` (`ADR-0027`); dibiarkan sesuai perilaku saat ini. |

---

## Fase 0 — Verifikasi Lokal Cepat Sebelum Coding

Sebelum mengubah kode, lakukan dua verifikasi cepat di mesin lokal:
1. **Inspeksi renderer teks `@luxalgo/vela@0.8.3`** (`node_modules/@luxalgo/vela/dist/`): cek implementasi render `DrawingText` pada canvas untuk memastikan:
   - Bagaimana `text.size` dipetakan ke ukuran piksel (apakah menerima `number` langsung atau hanya enum `'tiny' | 'small' | 'normal' | 'large' | 'huge' | 'auto'`).
   - Apakah renderer sudah membaca properti background/border pada `drawing.text` atau hanya pada `drawing.style`.
   - Catat temuan untuk menentukan strategi Jalur A di WS4 (native direct vs adapter/override bersih vs fallback terukur).
2. **Baseline CI hijau**: pastikan `npm run check`, `npm test`, dan `cargo test --manifest-path src-tauri/Cargo.toml` lulus sebelum perubahan dimulai.

---

## Workstream 1 (WS1): Perbaikan Alert Engine & Isolasi Provider

### Akar Masalah Teridentifikasi
- `src/lib/services/alertService.ts` (`evaluateRelativeCondition`, baris 85–107): ketika `prevDiff === null` dan `hasPrevTick === false` (tick pertama pas app dibuka, setelah reload, atau simbol baru), `crossing_up`/`above` langsung return `currDiff >= 0`, `crossing_down`/`below` return `currDiff <= 0`, dan `crossing` return `Math.abs(currDiff) / currTarget < 0.0005`. Ini menyebabkan alert langsung terpicu padahal harga tidak menyentuh/menembus level.
- `src/lib/services/alertService.ts` (`evaluateAlerts`, baris 868–879): `previousTicks` dan matching alert hanya menggunakan `normalizeSymbolForMatching(symbol)` tanpa `providerId`. Feed dari bursa berbeda (mis. Binance vs Bitunix atau CFD bid/ask) saling menimpa `previousTicks` dan menciptakan *false crossing*.

### Rencana Perubahan

1. **Perketat Evaluasi Kondisi (`src/lib/services/alertService.ts`)**
   - Ubah `evaluateRelativeCondition()`:
     - Untuk `'crossing'`, `'crossing_up'`, `'above'`, `'crossing_down'`, `'below'`: jika `!hasPrevTick || prevDiff === null`, **selalu return `false`**. Tick pertama hanya dipakai untuk menetapkan baseline di `previousTicks`.
     - Pertahankan `'greater_than'` (`currDiff >= 0`) dan `'less_than'` (`currDiff <= 0`) sesuai definisinya.
   - Tambahkan properti opsional `providerId?: string` pada tipe `PriceAlert` (`src/lib/types/market.ts`).
   - Ubah key `previousTicks` dari `normSym` menjadi `${resolvedProvider}:${normSym}`.
   - Perbarui signature `evaluateAlerts(symbol: string, currentPrice: number, timestampMs?: number, providerId?: string)`:
     - Jika `alert.providerId` terisi dan `providerId` diberikan, hanya evaluasi alert yang `alert.providerId === providerId`.
     - Jika `alert.providerId` kosong (legacy), lakukan fallback aman ke provider yang cocok atau provider aktif agar tidak terjadi lintas-bursa.
   - Tambahkan mekanisme **Drag Pause Guard**:
     - `setAlertDragPaused(alertId: string, paused: boolean)` (menyimpan `Set<string>` internal `pausedAlertIds`).
     - Saat `pausedAlertIds.has(alert.id)`, lewati evaluasi alert tersebut.
     - Saat drag selesai (`updateAlert` / `syncTrendlineGeometry` + unpause), biarkan `previousTicks` tetap merekam harga aktual pasar sehingga alert baru terpicu jika harga benar-benar bergerak melewati level baru setelah drag dilepas.

2. **Teruskan `providerId` dari Market Feed (`src/lib/services/market/index.ts`)**
   - Di `pollBatchTickers` (sekitar baris 706–710) dan `fetchAndDispatchSingle` (sekitar baris 746), kirim `providerId` masing-masing ticker ke `alertService.evaluateAlerts(sym, ticker.price, Date.now(), providerId)`.
   - Saat membuat alert baru di `CreateAlertModal.svelte`, `AlertsTab.svelte`, `Chart.svelte`, `tradingPlanLifecycle.ts`, dan `mcpHostAdapter.ts`, sertakan `providerId` aktif dari chart/konteks.

3. **Migrasi SQLite Idempoten (`src-tauri/src/db/alerts.rs` & `migrations.rs`)**
   - Tambah kolom `provider_id TEXT` pada `CREATE TABLE IF NOT EXISTS price_alerts` dan `ensure_columns()` via `ALTER TABLE price_alerts ADD COLUMN provider_id TEXT`.
   - Backfill otomatis baris lama yang `provider_id IS NULL`:
     - Jika `symbol` berakhiran `.P` → `'bitunix'`.
     - Selain itu biarkan `NULL` di DB (frontend membaca fallback ke provider aktif saat runtime, atau isi saat alert di-update).
   - Simpan dan baca `providerId` pada `insert_alerts_from_values()` dan `list_price_alerts()`.

4. **UX Guard di Modal & Chart Drag**
   - `src/lib/components/Chart.svelte`: panggil `alertService.setAlertDragPaused(alert.id, true)` saat mulai drag garis alert dan `false` setelah `updateAlert` selesai.
   - `src/lib/components/CreateAlertModal.svelte`: jika user memilih `greater_than` saat `currentPrice >= targetPrice` atau `less_than` saat `currentPrice <= targetPrice`, tampilkan banner peringatan kuning ringan bahwa kondisi sudah terpenuhi dan alert akan langsung terpicu saat disimpan.

### Kriteria Penerimaan & Pengujian WS1
- [ ] Unit test: tick pertama pada `crossing`, `crossing_up`, `crossing_down`, `above`, `below` **tidak pernah** men-trigger alert meski harga sudah di atas/bawah/dekat target.
- [ ] Unit test: tick kedua yang benar-benar menembus target men-trigger alert dengan akurat.
- [ ] Unit test: tick `BTCUSDT` dari `binance` tidak pernah menggeser `previousTicks` atau men-trigger alert `BTCUSDT` milik `bitunix`.
- [ ] Unit test: alert dalam status drag-paused tidak terpicu meski harga melewati target selama drag.
- [ ] Rust test (`src-tauri/src/db/mod.rs`): migrasi tabel lama ke kolom `provider_id` idempoten dan round-trip `providerId` berhasil.

---

## Workstream 2 (WS2): Bitunix Super Alert Webhook + Opsional Cloudflare Worker Cloud Relay 24/7

### 2A. Kanal Bitunix Super Alert Webhook Bawaan (Lokal)

1. **Konfigurasi & Tipe (`src/lib/types/market.ts`, `src/lib/constants/defaults.ts`)**
   - Tambah field pada `AppSettings`:
     - `bitunixWebhookEnabled?: boolean`
     - `bitunixWebhookUrl?: string`
     - `bitunixWebhookTemplate?: string` (opsional, default format teks/JSON yang diterima Bitunix Super Alert Webhook)
     - `cloudRelayEnabled?: boolean`
     - `cloudRelayWorkerUrl?: string`
     - `cloudRelaySecret?: string`
   - Pastikan seluruh field rahasia (`bitunixWebhookUrl`, `cloudRelaySecret`) **tidak pernah bocor** ke MCP (`src-tauri/src/mcp/data.rs` & test anti-leak di `src-tauri/src/mcp/mod.rs`).

2. **Dispatcher Notifikasi (`src/lib/services/systemNotificationService.ts`)**
   - Perluas `NotificationChannelsConfig` dan `extractNotificationChannelsConfig()` dengan `bitunixWebhookEnabled`, `bitunixWebhookUrl`, `bitunixWebhookTemplate`.
   - Tambah validator `isValidBitunixWebhookUrl(url?: string)` (wajib `https://`, domain valid, non-empty).
   - Tambah formatter `formatBitunixWebhookPayload(event: AlertNotificationEvent, customTemplate?: string)` (mendukung placeholder seperti `{{symbol}}`, `{{price}}`, `{{target}}`, `{{condition}}`, `{{label}}`, `{{time}}`).
   - Tambah `sendBitunixWebhookNotification()` & `sendTestBitunixWebhookNotification()` memakai `universalFetch`.
   - Panggil di dalam `dispatchExternalAlertNotifications()` secara paralel bersama Telegram dan Discord (fail-isolated: kegagalan satu kanal tidak memblokir kanal lain).

### 2B. Opsional Cloud Relay 24/7 (Self-Hosted Cloudflare Worker)

1. **Template Cloudflare Worker (`workers/trawangan-alert-relay/`)**
   Buat folder mandiri ringan (tanpa menambah dependency runtime desktop trawangan — patuh `ADR-0003`):
   - `workers/trawangan-alert-relay/wrangler.toml`:
     - Konfigurasi Worker + KV Namespace binding (`ALERTS_KV`) + `[triggers] crons = ["* * * * *"]` (1 menit, kompatibel Cloudflare Free Tier).
   - `workers/trawangan-alert-relay/src/index.ts`:
     - Autentikasi seluruh endpoint HTTP memakai header `Authorization: Bearer <RELAY_SECRET>` (constant-time compare).
     - `GET /health`: mengembalikan `{ ok: true, activeCount, lastCronAt, version }`.
     - `PUT /alerts`: menerima array horizontal `PriceAlert` aktif (`id`, `symbol`, `providerId`, `targetPrice`, `condition`, `frequency`, `label`, `active`, `triggered`) + opsional metadata kanal (`bitunixWebhookUrl`, `telegramBotToken`, `telegramChatId` — atau dibaca dari Cloudflare Worker Secrets agar lebih aman). Menyimpan ke `ALERTS_KV` secara idempoten.
     - `POST /test`: menembak tes notifikasi ke Bitunix Super Alert Webhook (dan/atau Telegram) langsung dari Cloudflare edge untuk verifikasi end-to-end.
     - `scheduled()` (Cron 1 menit):
       - Muat daftar alert aktif dan `prevPrices` dari `ALERTS_KV`.
       - Deduplikasi query harga per `providerId:symbol` dan fetch ticker publik (prioritas: `bitunix` Futures/Spot, `bitunix-cfd` REST ticker, `binance` Spot/Futures, `bybit`, `okx`).
       - Terapkan logika evaluasi yang **sama persis** dengan WS1 (wajib baseline tick pertama agar tidak pernah *false trigger*).
       - Jika terpicu: tembak Bitunix Super Alert Webhook dan/atau Telegram Bot, tandai `triggered: true` (untuk `frequency === 'once'`) dan simpan `triggeredAt` + `triggeredPrice` di KV.
       - Sediakan `GET /status` agar saat trawangan dibuka kembali, aplikasi bisa menarik status alert yang sudah terpicu saat laptop mati dan menyinkronkan statusnya di UI lokal.
   - `workers/trawangan-alert-relay/README.md`: ringkasan teknis deployment via Wrangler CLI maupun Cloudflare Dashboard.

2. **Client Sync di trawangan (`src/lib/services/cloudAlertRelayService.ts`)**
   - Deep module kecil untuk komunikasi dengan Worker milik user:
     - `testCloudRelayConnection(config)`: panggil `GET /health` (+ opsi `POST /test` untuk tes kirim ke Bitunix).
     - `syncHorizontalAlertsToRelay(alerts, config)`: filter hanya alert horizontal aktif (`alertKind !== 'trendline' && planRole !== 'pine_alert'`), debounce 1500ms, kirim `PUT /alerts`.
     - `pullTriggeredStatusFromRelay(config)`: dipanggil saat startup app (jika Cloud Relay aktif) untuk menandai alert lokal yang sudah terpicu di cloud saat laptop mati.
   - Hubungkan ke `alertService.subscribe()` di `src/routes/+page.svelte` (hanya aktif jika `appSettings.cloudRelayEnabled && appSettings.cloudRelayWorkerUrl && appSettings.cloudRelaySecret`).

3. **UI Settings & Panduan Lengkap Pengguna**
   - `src/lib/components/settings/GeneralTab.svelte`:
     - Tambahkan kartu **Bitunix Super Alert Webhook** (toggle aktif, input URL webhook, template pesan opsional, tombol **"Tes Kirim ke Bitunix"**).
     - Tambahkan kartu **Cloud Alert Relay 24/7 (Opsional — Laptop Mati Tetap Aktif)** dengan:
       - Toggle aktif/nonaktif (default: **NONAKTIF / opsional**).
       - Input `Worker URL` dan `Shared Secret` (masked password input + tombol salin/intip).
       - Info singkat cakupan (khusus Price Alert horizontal, interval cek 1 menit).
       - Tombol **"Tes Koneksi & Tes Bitunix"** + badge status sync terakhir.
       - Tombol/accordion **"Panduan Setup Cloudflare & Bitunix"** yang merangkum langkah cepat + link ke panduan lengkap.
   - **Dokumen Panduan Lengkap (`docs/guides/cloud-alert-relay-bitunix.md`)** dalam Bahasa Indonesia yang ramah pemula:
     1. Cara mengambil **Bitunix Super Alert Webhook URL** di website Bitunix (Chart → Super Alert → Tab TradingView → Copy Webhook URL) & cara mengaktifkan Push Notification di Bitunix Mobile App.
     2. Cara daftar akun **Cloudflare Workers gratis** (tanpa kartu kredit untuk free tier).
     3. Cara membuat **KV Namespace (`ALERTS_KV`)** dan men-deploy `workers/trawangan-alert-relay` (dua jalur: via Cloudflare Dashboard copy-paste 1 file **atau** via `npx wrangler deploy`).
     4. Cara mengisi Environment Secrets di Cloudflare (`RELAY_SECRET`, `BITUNIX_WEBHOOK_URL`, opsional `TELEGRAM_BOT_TOKEN` & `TELEGRAM_CHAT_ID`).
     5. Cara menghubungkan `Worker URL` & `Shared Secret` di `trawangan → Settings → General`.
     6. Cara verifikasi end-to-end (tes tombol kirim → cek pop-up di HP Bitunix App → tutup laptop / tes dengan target dekat).
     7. Troubleshooting umum (error 401 secret salah, KV belum di-bind, Cron belum aktif, batas 100.000 request/hari free tier).

### Kriteria Penerimaan & Pengujian WS2
- [ ] Unit test `systemNotificationService.test.ts`: validasi URL Bitunix Webhook, formatting payload, dispatch paralel fail-isolated.
- [ ] Unit test `cloudAlertRelayService.test.ts`: hanya horizontal price alerts yang di-sync (trendline & Pine alert tersaring), debounce bekerja, auth header terkirim, `pullTriggeredStatusFromRelay` memperbarui status lokal.
- [ ] Unit test Worker (`workers/trawangan-alert-relay`): evaluasi crossing butuh baseline tick, auth 401 jika secret salah, `once` alert hanya terpicu sekali.
- [ ] Rust MCP security test: `bitunixWebhookUrl` dan `cloudRelaySecret` tidak bocor di `list_price_alerts` maupun resource MCP mana pun.

---

## Workstream 3 (WS3): Stabilisasi Pane Gabungan (Stochastic + QT) & Proteksi Auto-Save

### Akar Masalah Teridentifikasi
- Di `src/lib/services/chartSessionController.ts` (`applyPaneLayout`, baris 3996–4009): `waitForChartCondition(chart, ['indicator:added', 'pane:changed'], allTargetsReady, 3000)` menyerah setelah **3 detik**. Jika indikator Pine Script (seperti Quarterly Theory) selesai kompilasi/mount lewat 3 detik — atau di-remount saat ganti simbol/timeframe/toggle visibilitas — indikator lahir di pane baru terpisah.
- Segera setelah itu, listener `chart.on('pane:changed', ...)` (baris 2074–2076) memanggil `capturePaneLayoutIfChanged()` dan `emitPersistableChange('pane:changed')`, sehingga auto-save **menimpa `paneLayout` tersimpan** di workspace dengan kondisi terpisah secara permanen.

### Rencana Perubahan

1. **Event-Driven Sticky Pane Topology Guard (`src/lib/services/chartSessionController.ts`)**
   - Tambahkan state per-cell:
     - `desiredPaneLayoutByCell = new WeakMap<any, PaneLayoutEntry[]>()`
     - `isPaneTopologySettledByCell = new WeakMap<any, boolean>()`
   - Saat `applyPaneLayout(entries, opts, cell)` dipanggil:
     - Simpan `entries` ke `desiredPaneLayoutByCell.set(targetCell, entries)` dan set `isPaneTopologySettledByCell.set(targetCell, false)`.
     - Jalankan rekonsiliasi segera jika `allTargetsReady()`. Jika belum semua indikator ter-mount setelah `timeoutMs`, **jangan buang `desiredPaneLayoutByCell`**.
   - Pada listener `indicator:added` (dan hook selesai kompilasi Pine / selesai reload indikator saat ganti simbol, ganti timeframe, atau toggle show/hide indikator):
     - Jika cell punya `desiredPaneLayoutByCell` yang belum *settled* (atau setelah indikator di-remount ulang), panggil `reconcilePaneTopology(chart, native, desiredEntries)` di dalam `withSuppressedPersistEvents()`.
     - Begitu `arePaneTargetMembersReady(chart, targetMembers)` terpenuhi dan rekonsiliasi + bobot tinggi selesai diterapkan, tandai `isPaneTopologySettledByCell.set(targetCell, true)` dan perbarui baseline `lastCapturedPaneLayoutByCell`.

2. **Incomplete-Mount Auto-Save Guard (`src/lib/services/chartSessionController.ts`)**
   - Di `capturePaneLayoutIfChanged(cell, options)` dan listener `pane:changed`:
     - Jika `this.isRestoringWorkspace` **ATAU** `isPaneTopologySettledByCell.get(targetCell) === false` (indikator target pada cell belum 100% ter-mount):
       - **Tolak** penimpaan `lastCapturedPaneLayoutByCell` dan **jangan** panggil `emitPersistableChange('paneLayout')` / `emitPersistableChange('pane:changed')`.
   - Di `getPaneLayout(cell)` saat membangun snapshot workspace (`captureWorkspaceSnapshot`):
     - Jika cell masih dalam status belum *settled* (`isPaneTopologySettledByCell.get(cell) === false`) dan `desiredPaneLayoutByCell.has(cell)`, kembalikan `desiredPaneLayoutByCell.get(cell)` daripada layout live yang masih terpisah separuh!

3. **Explicit User Split Detection & Matching Toleran (`src/lib/services/chartPaneTopology.ts`)**
   - Setelah `isPaneTopologySettledByCell.get(targetCell) === true`, setiap `pane:changed` berikutnya dianggap aksi eksplisit user (mis. *Move to new pane*, *Merge pane*, atau reorder pane): perbarui `desiredPaneLayoutByCell` dengan layout live terbaru dan pancarkan `emitPersistableChange('paneLayout')`.
   - Perkuat `matchesPaneMember()` di `chartPaneTopology.ts`:
     - Urutan prioritas matching: (1) `nativeType` exact, (2) `title`/`shorttitle` exact, (3) normalized base title (mengabaikan suffix parameter dinamis dalam tanda kurung seperti `Stochastic (14, 3, 3)` → `Stochastic`, hanya jika tidak ambigu).
   - Pastikan saat **ganti simbol**, **ganti timeframe**, atau **toggle hide/show indikator**, `desiredPaneLayoutByCell` dipertahankan dan di-reconcile ulang jika Vela sempat membongkar/membuat ulang pane.

### Kriteria Penerimaan & Pengujian WS3
- [ ] Unit test: QT + Stochastic digabung di 1 pane → simulasi QT selesai mount di detik ke-5 (> 3000ms) → otomatis bergabung kembali ke 1 pane tanpa menimpa workspace dengan layout terpisah.
- [ ] Unit test: saat mount parsial (baru Stochastic yang muncul), event `pane:changed` tidak memicu auto-save yang merusak `paneLayout` tersimpan.
- [ ] Unit test: setelah semua indikator *settled*, aksi eksplisit user memisah pane (`moveIndicator` ke `newPane`) **berhasil** memperbarui `paneLayout` tersimpan.
- [ ] Unit test: ganti simbol/timeframe & toggle hide/show mempertahankan keanggotaan pane gabungan dan urutan pane (termasuk di multi-chart per-cell).

---

## Workstream 4 (WS4): Kustomisasi Tipografi Drawing Seragam + Akses Penuh AI & MCP

### Fakta Teknis & Mismatch yang Ditemukan
- `@luxalgo/vela@0.8.3` mendefinisikan:
  ```ts
  interface DrawingText {
    value: string;
    color?: string;
    size: 'tiny' | 'small' | 'normal' | 'large' | 'huge' | 'auto';
    hAlign: 'left' | 'center' | 'right';
    vAlign: 'top' | 'center' | 'bottom';
    bold?: boolean;
    italic?: boolean;
  }
  ```
- Di `src/lib/services/chartDrawingController.ts` (baris 2637–2640 & 2932–2940), kode lama menulis `halign`/`valign: 'middle'` (lowercase & value berbeda dari `'center'`).

### Rencana Perubahan

1. **Kontrak & Normalizer Terpadu (`src/lib/services/drawingTextHelper.ts`)**
   - Definisikan tipe `NormalizedDrawingText`:
     - `value: string`
     - `fontSize?: number` (rentang `8`–`48` px, default `12`)
     - `size: 'tiny' | 'small' | 'normal' | 'large' | 'huge' | 'auto'` (otomatis disinkronkan dua arah dengan `fontSize`, mis. `<=10: tiny`, `11–12: small`, `13–15: normal`, `16–20: large`, `>=21: huge`)
     - `color?: string`
     - `bold?: boolean`
     - `italic?: boolean`
     - `hAlign: 'left' | 'center' | 'right'`
     - `vAlign: 'top' | 'center' | 'bottom'`
     - `backgroundColor?: string` (opsional, transparan jika tidak aktif)
     - `backgroundOpacity?: number` (`0`–`1`)
     - `borderColor?: string`
     - `borderWidth?: number`
   - Buat `normalizeDrawingText(raw, existing?)` yang:
     - Menerima input string maupun objek parsial (backward-compatible dengan `content`, `halign`, `valign: 'middle'`, `align`).
     - Melakukan *merge* aman terhadap `existing` agar pembaruan parsial (mis. ubah `fontSize` saja atau `bold` saja) tidak menghapus `value` atau properti lain.
   - Perbaiki `src/lib/services/chartDrawingController.ts` agar menggunakan `hAlign`/`vAlign: 'center'` melalui `normalizeDrawingText()`.

2. **Integrasi Rendering ke `@luxalgo/vela` (Jalur A + Fallback Terukur)**
   - Berdasarkan hasil Fase 0:
     - **Jalur utama**: jika canvas renderer Vela dapat menerima ukuran piksel `fontSize` & background/border secara bersih (via adapter/override terisolasi pada renderer atau opsi `DrawingText`), aktifkan dukungan penuh 8–48px + background/border box untuk seluruh drawing ber-teks.
     - **Fallback terukur** (jika modifikasi internal Vela terlalu rapuh terhadap upgrade): gunakan penuh 6 preset Vela (`tiny` s/d `huge` + `auto`) + `color`, `bold`, `italic`, `hAlign`, `vAlign` secara native, serta petakan `fontSize` (8–48px) ke preset Vela terdekat + terapkan background/border pada drawing yang mendukung `style.fillColor`/`style.borderColor` (seperti `text`, `callout`, `note`, `box`). Catat keputusan akhir di ADR singkat (`docs/adr/`).

3. **UI Seragam: Floating Toolbar, Drawing Settings Modal, & Drawing Templates**
   - Pastikan **seluruh** drawing yang mendukung teks (`text`, `note`, `pricenote`, `comment`, `callout`, `pricelabel`, `signpost`, serta label pada `trendline`, `ray`, `hline`, `vline`, `hray`, `extendedline`, `box`, `parallelchannel`, `fibretracement`, `fibextension`, dll.) mendapat kontrol yang sama:
     - **Floating Toolbar (akses cepat)**: dropdown/stepper ukuran font (preset `10, 12, 14, 16, 20, 24, 32, 48` + input angka), toggle **B** (Bold), toggle **I** (Italic), color picker teks.
     - **Drawing Settings Modal/Popover**: tab/bagian **Teks** lengkap (isi teks, ukuran font, Bold, Italic, warna teks, toggle Background + warna + opacity, Border, `hAlign` Kiri/Tengah/Kanan, `vAlign` Atas/Tengah/Bawah).
     - **Drawing Templates (`src/lib/services/drawingTemplateService.ts` & `DrawingTemplatePopover.svelte`)**: simpan seluruh properti tipografi `text` di template; saat menerapkan template ke drawing yang sudah ada, terapkan gaya tipografi tanpa menghapus isi `text.value` yang sudah ditulis user (kecuali drawing belum punya teks dan template menyediakan default).

4. **Akses Penuh untuk MCP & AI Internal (Rembug)**
   - **MCP Schema (`src-tauri/src/mcp/catalog.rs`)**:
     - Perbarui dokumentasi/schema `DrawingSpecItem.text` (`add_chart_drawings`) dan `UpdateChartDrawingArgs.text` (`update_chart_drawing`) agar memaparkan secara jelas struktur objek `text`:
       `{ value, fontSize, size, color, bold, italic, hAlign, vAlign, backgroundColor, backgroundOpacity, borderColor }`.
   - **MCP Host Adapter (`src/lib/services/mcpHostAdapter.ts`)**:
     - Di `addChartDrawings` dan `updateChartDrawing` (sekitar baris 433–437): ganti overwrite langsung `patch.text = text` dengan `normalizeDrawingText(text, existing.text)` sehingga AI/MCP bisa melakukan *partial update* tipografi (mis. memperbesar font ke `24` atau set `bold: true`) tanpa merusak teks atau alignment yang ada.
   - **AI Internal / Rembug (`src-tauri/src/ai/`)**:
     - Pastikan definisi tool/instruksi prompt AI internal yang memanggil `add_chart_drawings` / `update_chart_drawing` juga mencantumkan dukungan field tipografi teks tersebut agar Rembug bisa langsung memakainya saat diminta memperbesar/menata teks di chart.

### Kriteria Penerimaan & Pengujian WS4
- [ ] Unit test `drawingTextHelper.test.ts`: normalisasi string/legacy (`halign`/`valign: 'middle'`), sinkronisasi `fontSize ↔ size`, partial merge tidak menghapus `value`.
- [ ] Unit test `drawingTemplateService.test.ts`: template menyimpan & menerapkan gaya teks (`fontSize`, `bold`, `italic`, `color`, `hAlign`, `vAlign`, background/border) tanpa menimpa `value` eksisting.
- [ ] Unit test `mcpHostAdapter.test.ts` & Rust MCP test: `add_chart_drawings` dan `update_chart_drawing` dengan objek `text` bertipografi lengkap tersimpan, ter-render, dan round-trip bersih ke SQLite.
- [ ] Verifikasi manual di desktop: ubah ukuran font, bold, italic, warna, alignment pada `Text`, `Callout`, `Horizontal Line`, `Trendline`, dan `Box` → simpan workspace → restart app → seluruh gaya teks tetap utuh.

---

## Urutan Eksekusi yang Disarankan untuk IDE Agent Lokal

1. **Fase 0**: Inspeksi `@luxalgo/vela` text renderer + pastikan baseline `npm run check`, `npm test`, `cargo test` hijau.
2. **WS1 (Alert Engine Fix)** — prioritas tertinggi, menyentuh core bug paling mengganggu dan jadi fondasi logika baseline tick untuk WS2.
3. **WS3 (Anti-Pecah Pane Gabungan)** — perbaikan terisolasi di `chartSessionController.ts` & `chartPaneTopology.ts`, berdampak langsung ke stabilitas harian workspace.
4. **WS4 (Tipografi Drawing + AI/MCP)** — satu kontrak terpadu dari `drawingTextHelper.ts` → UI → `drawingTemplateService.ts` → `mcpHostAdapter.ts` → `mcp/catalog.rs`.
5. **WS2 (Bitunix Webhook + Opsional Cloudflare Worker + Panduan)** — mulai dari kanal Bitunix Webhook lokal (2A), lalu paket Worker + client sync (2B), terakhir panduan user lengkap (`docs/guides/cloud-alert-relay-bitunix.md`).

---

## Gerbang Verifikasi Akhir (Wajib Sebelum Merge)

Jalankan seluruh pemeriksaan berikut dan pastikan semuanya lulus tanpa error:
```bash
npm run check
npx tsc --noEmit
npm test
cargo check --manifest-path src-tauri/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml
```
