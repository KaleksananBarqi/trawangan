# Plan Implementasi: Provider `bitunix-cfd` di `trawangan`

**Tanggal:** 2026-12-23  
**Status:** Siap Eksekusi (Fase 0 Selesai — 70 `apiSymbol` Terverifikasi Live; `EU50EUR` opsional dicek saat coding)  
**Domain Docs Terkait:** `GLOSSARY.md` (`Bitunix CFD Provider`, `CFD Price Side`), `docs/adr/0037-bitunix-cfd-provider-and-bid-ask-toggle.md`, `docs/adr/0006-exchange-aware-drawings-and-multi-provider-watchlist.md`, `docs/adr/0031-opt-in-execution-bridge-and-decoupled-manual-order-ticket.md`, `docs/adr/0034-local-mcp-bridge-and-read-only-context-isolation.md`, `docs/adr/0036-synthetic-formula-expression-engine-and-cross-provider-spread-charting.md`

---

## Ringkasan Keputusan Hasil `/grill-with-docs`

| Keputusan | Ketentuan Final |
|---|---|
| **Provider ID** | Terpisah: **`bitunix-cfd`** (tidak digabung ke `bitunix` Futures/Spot). |
| **Katalog Simbol** | Registri terkurasi **69 instrumen** lintas 4 kategori (Metals, Indices, Commodities, Forex Majors/Minors/Exotics) dengan `apiSymbol` terverifikasi + *on-demand probe* di `SymbolSearchService`. |
| **Saklar Kuotasi** | Pill kompak **`BID \| ASK`** di `Header.svelte` tepat di samping badge `BITUNIX-CFD` (default **`bid`**, tersimpan di workspace, tooltip menampilkan live spread `Ask - Bid`). |
| **Live Update** | **Dual-transport**: WebSocket sub-detik (setelah URL/frame terverifikasi di Fase 0) dengan fallback otomatis ke **REST polling adaptif** (`createPollingSubscription` + `streamHealthGuard`, pause saat `document.hidden`). |
| **Sesi Pasar & Weekend** | Mengikuti `dukascopy`/`mt5` di `marketSessionService.ts` (mengembalikan `null`, tanpa RTH/ETH shading) + penanganan weekend *fail-soft* (tanpa banner error `stalled/blocked` palsu). |
| **Cakupan Subsistem** | Chart, Watchlist, Symbol Search, Synthetic Formula Engine (`ADR-0036`), Local MCP Bridge (`ADR-0034`, read-only). **Dikecualikan** dari `Opt-In Execution Bridge` (`ADR-0031`). |

---

## Fase 0 — Verifikasi Live Wajib (Lakukan di Lokal Sebelum Coding)

> Hasil riset web mengonfirmasi **tidak ada dokumentasi publik** untuk WebSocket CFD Bitunix (hanya referensi umum `wss://api.bitunix.com` di pihak ketiga) serta mengonfirmasi bahwa sebagian kode indeks/komoditas memakai suffix khusus (contoh: **`US30USD`**, **`USOILUSD`** — ditemukan di `https://www.bitunix.com/id-id/cfd/US30USD`).

### 0A. Temuan WebSocket Sub-Detik (Terkonfirmasi DevTools — 2026-12-23)
Endpoint WS yang tertangkap pada `https://www.bitunix.com/id-id/cfd/EURUSD` / `US30USD`:
```text
wss://api.bitunix.com/ws-tide-batch/?from=trad&compress=2&transfer=pb&userid=<userid>&traceId=<uuid>
```
**Implikasi teknis penting (berbeda jauh dari `wss://fapi.bitunix.com/public/`):**
- `from=trad` — kanal khusus TradFi/CFD.
- `transfer=pb` — payload biner **Protobuf** (bukan JSON), sehingga butuh skema `.proto` / decoder biner.
- `compress=2` — payload terkompresi (kemungkinan deflate/gzip/zstd).
- Memakai parameter `userid` serta header `Origin: https://www.bitunix.com` dan cookie sesi/Cloudflare (`__cf_bm`, `acw_tc`).
- **Rekomendasi realistis:** jangan memblokir rilis `bitunix-cfd` demi reverse-engineer Protobuf. Luncurkan dulu dengan **REST polling cepat & adaptif** (`createPollingSubscription`, interval ~1.5–3s saat chart aktif, pause saat `document.hidden`), dan biarkan antarmuka `wsFactory` siap dipakai bila skema `.proto` + koneksi anonim sudah terverifikasi.

### 0B. Hasil Verifikasi Live `apiSymbol` (TERKUNCI — 2026-12-23: **70 OK**)
> **Pola penamaan server:** seluruh instrumen non-Forex memakai **suffix mata uang kuotasi** (mis. `US30USD`, `FRA40EUR`, `UK100GBP`, `HK50HKD`, `JPN225JPY`, `SWI20CHF`, `NGUSD`).

- **Metals (4):** `XAUUSD`, `XAGUSD`, `XPTUSD`, `XPDUSD`
- **Indices (11 terverifikasi):** `US30USD`, `US500USD`, `NAS100USD`, `FRA40EUR`, `GER40EUR`, `UK100GBP`, `HK50HKD`, `JPN225JPY`, `US2000USD`, `ESP35EUR`, `SWI20CHF` *(cek cepat `EU50EUR` bila dibutuhkan)*
- **Commodities (6):** `UKOILUSD`, `USOILUSD`, `NGUSD`, `COCOAUSD`, `COFFEEUSD`, `COTTONUSD`
- **Forex Majors/Minors/Exotics (49):** `EURUSD`, `GBPUSD`, `AUDUSD`, `NZDUSD`, `USDJPY`, `AUDCAD`, `USDCAD`, `USDCHF`, `CADCHF`, `AUDCHF`, `EURGBP`, `EURCAD`, `USDNOK`, `USDSEK`, `USDMXN`, `AUDJPY`, `CADJPY`, `EURJPY`, `GBPJPY`, `GBPAUD`, `GBPCAD`, `EURAUD`, `EURCHF`, `CHFJPY`, `GBPCHF`, `AUDNZD`, `EURNZD`, `NZDCAD`, `NZDCHF`, `NZDJPY`, `GBPNZD`, `USDPLN`, `EURHUF`, `USDTRY`, `USDZAR`, `EURSEK`, `EURNOK`, `EURPLN`, `EURTRY`, `USDCZK`, `USDHUF`, `EURCZK`, `USDSGD`, `NZDSGD`, `AUDSGD`, `CHFSGD`, `SGDJPY`, `EURSGD`, `GBPSGD`
- **Tidak aktif di nama standar:** `DXY`, `DXYUSD`, `USDX` (seluruh alias non-suffixed seperti `US30`, `SPX500`, `US500`, `NAS100`, `US100`, `UKOIL`, `USOIL`, `NG`, `COCOA`, `COFFEE`, `COTTON` juga ditolak — gunakan sebagai `aliases` pencarian saja di `bitunixCfdCatalog.ts`!).

---

## Kontrak Teknis REST (Sudah Terverifikasi dari `smc-prompt-cli`)

- **Base URL:** `https://api.bitunix.com`
- **Kline Path:** `/b/cfd-kline/api/protected/v1/agg/realtime`
- **Interval Map (TERKUNCI):**
  - `1m -> 1min`, `3m -> 3min`, `5m -> 5min`, `15m -> 15min`, `30m -> 30min`
  - `1h -> 60min` (*wajib `60min`, `1h` ditolak!*)
  - `2h -> 2h`, `4h -> 4h`, `6h -> 6h`, `8h -> 8h`, `12h -> 12h`
  - `1d -> 1day`, `1w -> 1week`, `1M -> 1month` (*wajib `1month`, `1M` dianggap 1 menit!*)
- **Validasi Envelope Ganda (WAJIB):** cek `String(json.code) === '0' && String(json.msg || '').toUpperCase() === 'SUCCESS'`. Jangan hanya cek `code === '0'`.
- **Format Baris:** `[ts_sec_str, open_str, high_str, low_str, close_str]` (5 kolom, oldest-first, timestamp open time UTC **detik**, tanpa volume).
- **Pagination:** `limit` aman `1000`, `end=0` untuk terbaru, `end=<oldest_ts>` bersifat *exclusive* (tetap deduplikasi `time` + guard anti-loop).
- **Presisi (`tick_size` / `pricescale`):** server memotong *trailing zero*; wajib pindai `maxDecimals` dari minimal 20 candle (`row[1..4]`).
- **`price_type`:** hanya `bid` dan `ask` yang valid.

---

## Rencana Implementasi Per Workstream

### Workstream 1 — Provider & Katalog (`bitunixCfdProvider.ts` & `bitunixCfdCatalog.ts`)
**File baru:**
- `src/lib/services/bitunixCfdCatalog.ts` — registri statis 69 instrumen terverifikasi Fase 0 (`symbol`, `apiSymbol`, `category`, `base`, `quote`, `displayName`, `defaultPrecision`, `aliases`) + helper `resolveBitunixCfdMeta()`.
- `src/lib/services/bitunixCfdProvider.ts` — mengimplementasikan `getBars`, `fetchBarsStrict`, `fetchLatestQuote` (mengambil `bid` + `ask` + `spread`), `getSymbolInfo` (scan `maxDecimals` anti-truncation), `listSymbols`, `setPriceType('bid' | 'ask')`, `subscribe()` (dual-transport: WS sub-detik bila lolos Fase 0 + fallback otomatis `createPollingSubscription` + `streamHealthGuard`), serta `reconnectAll()`.
- Wajib memakai `universalFetch` (`httpClient.ts`) agar bebas CORS di WebView2/WebKitGTK.

### Workstream 2 — Adapter, Routing & Search (`MarketFeedService`)
**File baru & terdampak:**
- `src/lib/services/market/adapters/bitunixCfdAdapter.ts` (baru) — implementasi `MarketProviderAdapter` dengan `id = 'bitunix-cfd'`, `name = 'Bitunix CFD (TradFi)'`, `fetchBatchTickers` dengan batas konkurensi `4–5`, dan `searchSymbols` dari `bitunixCfdCatalog` + *on-demand probe* (`limit=1` ke endpoint CFD) untuk ticker tak dikenal.
- `src/lib/services/market/constants.ts` — tambah entri `bitunix-cfd` ke `DEFAULT_PROVIDERS`.
- `src/lib/services/market/types.ts` — tambah `'bitunix-cfd'` ke union `SearchSymbolsOptions.exchange`.
- `src/lib/services/market/index.ts` — daftarkan `new BitunixCfdAdapter()` di `MarketFeedService`.
- `src/lib/services/instrumentIdentity.ts` — kenali prefix `BITUNIX_CFD:` / `BITUNIX-CFD:` / `bitunix-cfd`, normalisasi hapus `/` dan `_` lalu `.toUpperCase()`, dan pastikan tidak pernah jatuh ke `bitunix` Spot.
- `src/lib/services/marketSessionService.ts` — tambah `prov === 'bitunix-cfd'` ke blok return `null` (mengikuti `dukascopy` & `mt5`).
- `src/lib/services/market/symbolSearchService.ts` — masukkan `'bitunix-cfd'` ke daftar provider yang dikenali.
- `src/lib/services/symbolLogoService.ts` — arahkan ikon `bitunix-cfd` ke aset ikon `bitunix`.
- `src/lib/services/telemetryService.ts` — tambah ping ringan untuk `bitunix-cfd` (`limit=1` pada `EURUSD`).
- `src/lib/services/market/derivativesTelemetryService.ts` — pastikan `isPerpetualInstrument(..., 'bitunix-cfd')` selalu `false` (tanpa polling Funding/OI).

### Workstream 3 — UI Saklar `BID | ASK` & Persistensi Workspace
**File terdampak:**
- `src/lib/components/Header.svelte` — tambahkan segmented pill kompak `BID | ASK` tepat di samping badge `BITUNIX-CFD` (hanya dirender saat `activeProviderId === 'bitunix-cfd'`). Tooltip menampilkan `Bid`, `Ask`, dan `Spread = Ask - Bid` secara live.
- `src/lib/components/Chart.svelte` — teruskan state `cfdPriceSide` (`'bid' | 'ask'`, default `'bid'`) ke instance `BitunixCfdProvider`; saat saklar berubah, reload series candle aktif & sambungkan ulang stream tanpa menghapus coretan kanvas.
- `src/lib/components/settings/FeedTab.svelte` — tambah kartu provider `Bitunix CFD (TradFi)`.
- `src/lib/services/persistence/` — simpan preferensi `cfdPriceSide` (default `'bid'`) per workspace / cell snapshot dengan *backward-compatible default*.
- `src/lib/services/formula/` — pastikan parser prefix Formula Engine mengenali alias `BITUNIX_CFD:` / `BITUNIX-CFD:` sehingga ekspresi seperti `BITUNIX:BTCUSDT.P / BITUNIX_CFD:XAUUSD` langsung berjalan.
- **Batas Keamanan (`ADR-0031`):** pastikan `ChartTradingOverlay.svelte` / `OrderExecutionTab` menonaktifkan penempatan order pada `providerId === 'bitunix-cfd'`.

### Workstream 4 — Unit Tests & Regresi
**File test baru:**
- `tests/bitunixCfdProvider.test.ts` (100% offline dengan mock `universalFetch` & mock `wsFactory`):
  1. Pemetaan seluruh interval (`1h -> 60min`, `1d -> 1day`, `1w -> 1week`, `1M -> 1month`).
  2. Validasi envelope ganda (`code: "0"` + `msg: "invalid parameters"` harus error, bukan sukses kosong).
  3. Pagination mundur `end=<oldest_ts>` *exclusive*, deduplikasi, urutan *oldest-first*.
  4. Perhitungan `pricescale` anti-truncation dari 20 candle (`1.0676` + `1.06799` → `100000`).
  5. Pergantian `price_type` antara `'bid'` dan `'ask'` + kalkulasi spread.
  6. Dual-transport `subscribe()` (WS mock + fallback otomatis ke REST polling saat WS gagal/tutup).
  7. Normalisasi simbol & `instrumentIdentity` (`bitunix-cfd:EUR/USD` ≠ `bitunix:EURUSD`).
  8. `marketSessionService` mengembalikan `null` untuk `bitunix-cfd`.
- Jalankan `npm test` dan `npm run check` (`svelte-check` + `tsc`) setelah implementasi.
