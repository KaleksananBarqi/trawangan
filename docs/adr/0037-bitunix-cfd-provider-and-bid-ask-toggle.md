# ADR-0037: Provider Terpisah `bitunix-cfd` dan Saklar Kuotasi `BID / ASK`

- **Status**: Implemented (70 `apiSymbol` terverifikasi live; live WebSocket anonim `/b/ws-cfd-market/` Raw Protobuf `protoc.v2` aktif dengan fallback REST polling adaptif)
- **Date**: 2026-12-23
- **Related**: [[ADR-0003]] (Core Architecture & Lightweight Guardrails), [[ADR-0006]] (Exchange-Aware Drawings & Watchlist), [[ADR-0031]] (Opt-In Execution Bridge), [[ADR-0034]] (Local MCP Bridge), [[ADR-0036]] (Synthetic Formula Expression Engine)

## Context
`trawangan` (`v0.76.0`) telah mengintegrasikan katalog terpadu `bitunix` (`fb59183`) untuk **Bitunix Futures / TradFi Perpetual** (`fapi.bitunix.com`, akhiran `.P`) dan **Bitunix Spot** (`openapi.bitunix.com`). Namun, lini produk **Bitunix TradFi CFD** (69 instrumen Forex Major/Minor/Exotic, Logam Mulia, Indeks Global, dan Komoditas) beroperasi pada endpoint web internal terpisah:

```text
GET https://api.bitunix.com/b/cfd-kline/api/protected/v1/agg/realtime
    ?end=0&interval=15min&limit=100&symbol=EURUSD&price_type=bid
```

Endpoint tersebut memiliki kontrak yang berbeda fundamental dari Futures maupun Spot:
- **Tanpa volume** (payload 5 kolom `[ts_sec, open, high, low, close]`).
- **Hanya kuotasi `bid` dan `ask`** (`mid` dan `last` ditolak).
- **Jadwal pasar TradFi** (tutup di akhir pekan, bukan 24/7).
- **Validasi envelope jebakan**: parameter salah tetap mengembalikan HTTP 200 dengan `code: "0"` namun `msg: "invalid parameters..."` dan `data: []`.
- **Risiko tabrakan simbol di `bitunixProvider.ts`**: `NON_USDT_SPOT_QUOTES` memuat `USD` dan `EUR`, sehingga simbol `EURUSD`/`XAUUSD` akan salah dirutekan ke Bitunix Spot jika dimasukkan ke `providerId = 'bitunix'`.

## Decisions
1. **Namespace Provider Terpisah (`providerId = 'bitunix-cfd'`)**:
   - Memisahkan `bitunix-cfd` dari `bitunix` agar mematuhi **Exchange-Aware Drawing Isolation** (`ADR-0006`), tidak merusak routing Futures/Spot yang sudah stabil di `v0.76.0`, dan konsisten dengan arsitektur `smc-prompt-cli`.
2. **Saklar UI `BID | ASK` di `Header.svelte`**:
   - Menyediakan pill kompak `BID | ASK` tepat di samping badge venue `BITUNIX-CFD` (hanya muncul saat chart aktif di `bitunix-cfd`). Default adalah **`bid`** (standar charting Forex/SMC). Preferensi tersimpan di workspace, disertai tooltip live spread (`Ask - Bid`).
3. **Katalog Terkurasi 70+ Instrumen Terverifikasi + On-Demand Probe**:
   - Menanam registri terkurasi **70 instrumen Bitunix TradFi CFD terverifikasi live** (4 Logam, 11 Indeks, 6 Komoditas, 49 Forex Major/Minor/Exotic — plus `EU50EUR` yang perlu satu cek cepat) dengan aturan penamaan **suffix mata uang kuotasi** (`US30USD`, `US500USD`, `NAS100USD`, `FRA40EUR`, `GER40EUR`, `UK100GBP`, `HK50HKD`, `JPN225JPY`, `US2000USD`, `ESP35EUR`, `SWI20CHF`, `UKOILUSD`, `USOILUSD`, `NGUSD`, `COCOAUSD`, `COFFEEUSD`, `COTTONUSD`), ditambah dukungan *on-demand probe* di `SymbolSearchService`.
4. **Live Stream Dual-Transport: WS Publik `/b/ws-cfd-market/` (Raw Protobuf `protoc.v2`) + Fallback REST Polling Adaptif**:
   - Investigasi live capture membuktikan halaman CFD Bitunix **tidak** memakai `/ws-tide-batch/`, melainkan endpoint publik anonim:
     `wss://api.bitunix.com/b/ws-cfd-market/?from=trad&compress=2&transfer=pb&traceId=<uuid>`
   - Koneksi berjalan **tanpa `userid`, tanpa cookie, dan tanpa kompresi payload** (byte awal `0x12`, Protobuf mentah `protoc.v2`). Pesan keluar berupa JSON text (`sub` `cfd_<bid|ask>_kline_<symbol>_<interval>`, `cfd_best_price_<symbol>`, dan `ping` heartbeat).
   - `bitunixCfdProvider.ts` memakai decoder zero-dependency (`bitunixCfdProto.ts`) untuk update *tick-by-tick* sekaligus menjaga fallback otomatis ke **REST polling adaptif** (`createPollingSubscription` + `streamHealthGuard`, pause saat `document.hidden`, dan *reconnect backoff*) saat WS putus/gagal.
5. **Integrasi Read-Only ke Subsistem Analisis & Isolasi Execution Bridge**:
   - `bitunix-cfd` terhubung penuh ke **Chart, Watchlist, Symbol Search, Synthetic Formula Engine (`ADR-0036`)**, dan **Local MCP Bridge (`ADR-0034`, read-only OHLC)**.
   - Dikecualikan secara eksplisit dari **Opt-In Execution Bridge (`ADR-0031`)** karena tidak ada OpenAPI resmi untuk eksekusi order CFD.
6. **Sesi Pasar Non-RTH (`marketSessionService.ts`)**:
   - Mengikuti pola `dukascopy` dan `mt5` (mengembalikan `null`, tanpa shading RTH/ETH) dengan penanganan akhir pekan *fail-soft* agar tidak memunculkan peringatan *ISP block* palsu ketika pasar tutup.

## Consequences
- Risiko endpoint internal tidak terdokumentasi (*undocumented web API*) diisolasi di satu provider/adapter (`bitunixCfdProvider.ts` & `bitunixCfdAdapter.ts`), sehingga perubahan skema di masa depan tidak berdampak pada provider kripto utama.
- Native Volume otomatis bernilai `0` / disembunyikan untuk grafik `bitunix-cfd`.
