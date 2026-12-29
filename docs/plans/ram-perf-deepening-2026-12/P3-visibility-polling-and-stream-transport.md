# Deep Plan P3 — Visibility-Aware Broker Polling & Unified Stream Transport (`createWsHeartbeat`)

- **Bagian dari Inisiatif:** [Hub Rencana Deepening RAM & Performa (P1–P7)](./INDEX.md)
- **Kode Plan:** `P3` | **Kekuatan Rekomendasi:** `Strong` | **Prioritas:** `#2` (Gelombang A)
- **Baseline Codebase:** `v0.80.0` (commit `9c8e06d`, 29 Desember 2026)
- **Dokumen Riset Acuan:** [2026-12-29-architecture-ram-performance-deep-dive.md §3](../../research/2026-12-29-architecture-ram-performance-deep-dive.md)
- **Keterkaitan Lintas Plan:**
  - **→ P4 (Boot Shell Seam) & P7 (`ChartTradingOverlay`):** P4 & P7 memastikan stack broker tidak di-parse/mount saat **Opt-In Execution Bridge** OFF; P3 memastikan saat bridge ON, polling tetap ultra-hemat CPU/IPC ketika jendela diminimize dan tidak memicu churn alokasi 6 array/1.5 detik saat state flat.
  - **← P1 (`SeriesCachePool`):** Mengurangi reconnect palsu dari watchdog ganda mencegah *cache thrash* pada namespace `forming-bar` dan `hl-subminute`.
- **Guardrail Wajib:** [ADR-0003](../../adr/0003-core-architecture-and-lightweight-guardrails.md) (hemat CPU/baterai, Idle RAM `60–80 MB`, 0 memory/timer leak di `onDestroy`) & ADR-0031 (isolasi **Opt-In Execution Bridge** + kontinuitas feedback eksekusi).

---

## 1. Diagnosis Kode Primer (Terverifikasi Baris-per-Baris di `9c8e06d`)

### 1.1 Pemborosan Polling & Reaktivitas di `BrokerSessionStore`
- **`src/lib/services/brokerSessionStore.ts` (641 baris):**
  - `pollTimer` (`L278`, `L496–502`) memakai `setInterval(..., 1500)` **tanpa satu pun pengecekan `document.hidden` / `visibilityState`**.
  - Setiap 1,5 detik (`refreshAccount`, `L511–614`), memicu beruntun:
    1. `listBrokerConfigsFn()` (`L521`) → **`40 IPC/menit`** padahal konfigurasi broker hampir statis!
    2. `getBrokerAccountStateFn()` (`L544`) → `40 IPC/menit`
    3. `getBrokerPartialTpSlFn()` (`L548`) → `40 IPC/menit`
    4. Jika MT5: `getMt5ProtectionsFn()` (`L554`) → `40 IPC/menit` + `getMt5SymbolsFn()` tiap 10 detik (`L559–562`) → `6 IPC/menit`.
  - **Total:** **120 IPC/menit** (non-MT5) hingga **166 IPC/menit** (MT5) berjalan terus-menerus walau jendela aplikasi diminimize.
  - Di blok `finally` (`L612`), `this.notify()` **selalu dipanggil** → `getSnapshot()` (`L308–319`) melakukan *shallow clone* **6 array + 1 objek** (`verifiedBrokers`, `positions`, `openOrders`, `protections`, `partialTpSl`, `symbolSpecs`, `tradeHistory`) = **240 alokasi array + 40 alokasi objek/menit** meski saldo/posisi/order tidak berubah sama sekali.
- **`src/lib/services/brokerBridgeService.ts` (`L341–343`):**
  - `invokeTauri()` mengeksekusi `await import('@tauri-apps/api/core')` secara dinamis di **setiap** pemanggilan IPC (alih-alih di-cache sekali di level modul).

### 1.2 Duplikasi *Copy-Paste* Heartbeat & Watchdog di 5 Provider WebSocket
Pembacaan langsung `bitunixProvider.ts:1126–1158`, `bybitProvider.ts:575–602`, dan `customProvider.ts:429–435` menunjukkan pola timer identik yang diulang lintas provider:
- `bitunixProvider.ts` (`L1126`, `L1144`): `pingTimer` (`10s`) + `watchdogTimer` (`3s`, `pingTimedOut || sinceKline >= staleMs`) — **tidak sadar `document.hidden`**.
- `bybitProvider.ts` (`L575`, `L588`): `pingTimer` (`20s`) + `watchdogTimer` (`3s`, rumus `pingTimedOut` identik baris-per-baris dengan Bitunix!) — **tidak sadar `document.hidden`**.
- `customProvider.ts` (`L429`): `watchdogTimer` (`3s`) — **tidak sadar `document.hidden`**.
- `hyperliquidSubMinuteProvider.ts` (`L177`): `pingTimer` (`30s`) — **tidak sadar `document.hidden`**.
- `bitunixCfdProvider.ts` (`L809`): `pingTimer` — sudah punya guard visibility (`L631, L683`), namun tetap menulis loop timer sendiri.
- Sementara itu, `streamHealthGuard.ts` (`L410–430`) **sudah** menjalankan watchdog `5s` yang sadar `document.visibilityState === 'hidden'` (`L413`). Akibatnya, pada 4-Grid Chart terjadi **80–104 timer wake-up/menit** di latar belakang dari provider lokal *di atas* 48 wake-up/menit dari `streamHealthGuard.ts`.

---

## 2. Desain Deep Modules (`/codebase-design` + `GLOSSARY.md`)

### 2.1 Deepening 1 — Visibility-Aware `BrokerSessionStore` + Config Cache + Silent Diff Gate
- **Kategori Dependensi:** `Local-substitutable` (Tauri IPC sudah disuntikkan via `BrokerSessionDeps`).
- **Kontrak Interface Baru pada `BrokerSessionStore` (`src/lib/services/brokerSessionStore.ts`):**
  ```ts
  export interface BrokerPollingPolicy {
    visibleIntervalMs: number;       // default 1_500
    hiddenIntervalMs: number | null; // default 10_000 (null = pause penuh saat hidden)
    maxErrorBackoffMs: number;       // default 15_000
  }

  // Method tambahan pada BrokerSessionStore:
  // - invalidateConfigs(): void        -> tandai cache verifiedBrokers kotor (dipanggil dari Settings / reconnect)
  // - setPollingPolicy(policy: Partial<BrokerPollingPolicy>): void
  ```
- **Invarian Ketat:**
  1. **Single-Flight `setTimeout` Chain (bukan `setInterval`):** Jadwal tick berikutnya baru dipasang setelah `refreshAccount` selesai, sehingga IPC lambat tidak pernah menumpuk.
  2. **Visibility Listener Terkelola:** Pasang `document.addEventListener('visibilitychange', ...)` saat `refCount` naik dari `0 → 1`, dan lepaskan saat `refCount` turun ke `0` atau `bridgeActive` menjadi `false`. Saat transisi `hidden → visible`, segera batalkan timer panjang dan picu 1× `refreshAccount(true)`.
  3. **Cache `verifiedBrokers`:** `listBrokerConfigsFn()` hanya dipanggil ketika `!this.configsLoaded` (awal, toggle `bridgeActive`, atau setelah `invalidateConfigs()`). Menghapus **40 IPC/menit** secara permanen saat steady-state!
  4. **Silent Diff Gate Sebelum `notify()`:** Bandingkan `summary`, `positions`, `openOrders`, `protections`, `partialTpSl`, `symbolSpecs`, dan `stateError` secara struktural ringan; pada `silent = true`, lewati `this.notify()` jika tidak ada perubahan sama sekali dan `diffs.length === 0`.
  5. **Exponential Backoff pada Error IPC:** Jika `refreshAccount` gagal, lipatgandakan jeda polling (`1.5s → 3s → 6s → 12s → max 15s`), lalu reset ke `visibleIntervalMs` begitu 1× sukses.

### 2.2 Deepening 2 — `createWsHeartbeat` di dalam **Feed Connection Guard** (`streamHealthGuard.ts`)
- **Kategori Dependensi:** `In-process` (mesin state timer & visibility) di atas socket `Remote-owned`.
- **Leverage:** **5:1** — satu implementasi di `src/lib/services/streamHealthGuard.ts` menggantikan 5 blok timer `ping`/`watchdog` duplikat di `bitunixProvider`, `bybitProvider`, `customProvider`, `bitunixCfdProvider`, dan `hyperliquidSubMinuteProvider` (*deletion test* lulus telak).
- **Kontrak Interface:**
  ```ts
  export interface WsHeartbeatSpec {
    /** Interval ping dalam ms; omit/undefined jika provider tidak mengirim ping aktif (mis. customProvider). */
    pingIntervalMs?: number;
    /** Builder payload frame ping spesifik bursa; hanya dipanggil saat pingIntervalMs disetel. */
    buildPingFrame?: (nowMs: number) => string;
    /** Batas waktu menunggu balasan frame/pong setelah ping dikirim (ms). */
    pongTimeoutMs?: number;
    /** Batas waktu tanpa bar/kline baru sebelum dianggap stall (ms). */
    staleMs: number;
    /** Langkah evaluasi watchdog; default Math.max(15, Math.min(Math.floor(staleMs / 2), 3000)). */
    watchdogStepMs?: number;
    /** Clock injeksi untuk unit test deterministik (default Date.now). */
    now?: () => number;
    /** Opsional: lewati cek stall saat pasar non-24/7 sedang tutup. */
    isMarketOpen?: (now: Date) => boolean;
    /** Dipanggil saat ping gagal kirim, pong timeout, atau stream stall. */
    onStale: (reason: string) => void;
  }

  export interface WsHeartbeatHandle {
    /** Panggil saat socket terbuka untuk menyalakan ping & watchdog + listener visibilitychange. */
    start(send: (frame: string) => void): void;
    /** Panggil pada setiap frame masuk (termasuk pong) untuk memperbarui lastFrameAt & reset pending ping. */
    markFrame(): void;
    /** Panggil khusus saat data kline/bar valid diterima untuk memperbarui lastDataAt. */
    markData(): void;
    /** Idempoten: membersihkan pingTimer, watchdogTimer, dan listener visibilitychange tanpa leak. */
    stop(): void;
  }

  export function createWsHeartbeat(spec: WsHeartbeatSpec): WsHeartbeatHandle;
  ```
- **Invarian Ketat:**
  1. Saat `document.visibilityState === 'hidden'`: **jeda** pengiriman ping baru dan evaluasi stall.
  2. Saat kembali `visible`: perbarui `lastFrameAt` & `lastDataAt` dengan *grace window* agar tab yang baru bangun dari sleep tidak langsung memicu badai reconnect palsu; jika koneksi memang sudah mati, `onclose` atau 1× ping segera mendeteksinya.
  3. `stop()` 100% idempoten dan menjamin **0 callback** setelah dipanggil.

---

## 3. Rincian Tiket Implementasi (2 Tiket Utama)

### Tiket P3.1 — Visibility-Aware `brokerSessionStore`, Config Cache, Silent Diff Gate & Cached `invoke`
- **File Edit:**
  - `src/lib/services/brokerBridgeService.ts` (`L341–343`): cache module-level `let cachedInvokePromise: Promise<typeof invoke> | null = null;` agar `invokeTauri` tidak memanggil dynamic `import()` di tiap IPC.
  - `src/lib/services/brokerSessionStore.ts` (`L270–350`, `L482–614`):
    1. Implementasikan `setTimeout` scheduler sadar `visibilitychange` dengan `BrokerPollingPolicy` (`1500ms` visible, `10_000ms` hidden, backoff error cap `15_000ms`).
    2. Cache `verifiedBrokers` + ekspor `invalidateConfigs()`; panggil `brokerSessionStore.invalidateConfigs()` dari titik mutasi konfigurasi broker di `BrokerExecutionTab.svelte` / `SettingsModal`.
    3. Tambahkan pembanding ringan `hasAccountSnapshotChanged(prev, next)` sebelum `this.notify()` di `finally` (`L612`).
- **Tes Baru / Diperbarui:**
  - Tambah/perluas suite tes `brokerSessionStore`:
    1. `document.visibilityState = 'hidden'` mengubah jeda polling dari `1500ms` → `10_000ms` (atau pause jika `null`), lalu transisi ke `'visible'` memicu refresh instan 1×.
    2. `listBrokerConfigsFn` hanya dipanggil **1×** lintas 5 tick silent berturut-turut sampai `invalidateConfigs()` dipanggil.
    3. Payload identik pada silent poll menghasilkan **0** panggilan `listener` (`notify()` dilewati).
    4. Error IPC menerapkan exponential backoff dan pulih ke `1500ms` saat sukses berikutnya.
- **Kriteria Terima:**
  - IPC hidden turun dari `120–166/mnt` → **`<= 18/mnt`** (atau `0/mnt` jika policy pause).
  - `list_broker_configs` steady-state turun dari `40/mnt` → **`0/mnt`**.
  - `npm run check` & `npm test` lulus 100%.

### Tiket P3.2 — Implementasi `createWsHeartbeat` di `streamHealthGuard.ts` & Migrasi 5 Provider WS
- **File Edit:**
  - `src/lib/services/streamHealthGuard.ts` (tambah `createWsHeartbeat` + `WsHeartbeatSpec` + `WsHeartbeatHandle`)
  - `src/lib/services/bitunixProvider.ts` (`L1110–1165`)
  - `src/lib/services/bybitProvider.ts` (`L560–610`)
  - `src/lib/services/customProvider.ts` (`L415–455`)
  - `src/lib/services/bitunixCfdProvider.ts` (`L790–825`)
  - `src/lib/services/hyperliquidSubMinuteProvider.ts` (`L165–205`)
- **Langkah Eksekusi:**
  1. Bangun `createWsHeartbeat` di `streamHealthGuard.ts` beserta unit test lengkap di `tests/streamHealthGuard.test.ts` (hidden pause, visible grace window, pong timeout, stale data timeout, idempotent `stop()`).
  2. Ganti blok `pingTimer` & `watchdogTimer` lokal di kelima provider dengan `const heartbeat = createWsHeartbeat({ ... });` (panggil `heartbeat.start(...)` di `onopen`, `heartbeat.markFrame()` di `onmessage`, `heartbeat.markData()` saat bar valid diterima, dan `heartbeat.stop()` di `handleDisconnect` / `unsubscribe`).
  3. Pertahankan prinsip *replace, don't layer*: tes provider cukup memverifikasi format frame ping & delegasi `onStale`, tidak lagi mengulang pengujian mekanisme `setInterval` internal.
- **Kriteria Terima:**
  - `grep -n "setInterval(" src/lib/services/bitunixProvider.ts src/lib/services/bitunixCfdProvider.ts src/lib/services/bybitProvider.ts src/lib/services/customProvider.ts src/lib/services/hyperliquidSubMinuteProvider.ts` menghasilkan **`0`** kecocokan!
  - Seluruh unit test provider & `streamHealthGuard` lulus 100%.

---

## 4. Protokol Benchmark & Verifikasi Empiris P3

1. **Counter IPC 60 Detik (Visible vs Hidden):**
   - Instrumentasi sementara (atau stub test) menghitung total `invokeTauri` selama 60 detik saat **Opt-In Execution Bridge** aktif pada MT5:
     - *Baseline:* `166 IPC/mnt` (visible & hidden), `40 notify()/mnt`.
     - *Target Pasca-P3:* Visible steady-state `<= 126 IPC/mnt` (`0` `list_broker_configs`, `0` redundant `notify()`); Hidden `<= 18 IPC/mnt`.
2. **Audit Wake-up Timer Latar Belakang (4-Grid Chart):**
   - Minimize jendela selama 2 menit dengan 4 panel WS aktif; pastikan 0 ping/watchdog firing selama `document.visibilityState === 'hidden'` dan 0 badai reconnect saat jendela dibuka kembali.

---

## 5. Keputusan Terbuka (Opsional untuk `/grill-with-docs`)

1. **Policy Hidden `brokerSessionStore` (`10_000 ms` vs `null`/pause penuh):** Rekomendasi default **`10_000 ms`** saat `audioEnabled === true` (agar alert suara *limit order fill* MT5 tetap berbunyi saat jendela diminimize), atau **`null`** (pause total) bila `audioEnabled === false` dan tidak ada posisi/order aktif.
2. **Kapan MT5 beralih ke Push Event penuh?** Jika ke depan **Local MT5 Socket Bridge** (`src-tauri/src/broker_bridge/mt5.rs`) memancarkan Tauri event push setiap kali posisi/order berubah, `visibleIntervalMs` bisa dinaikkan dari `1.5s` ke `5–10s` tanpa mengubah interface `BrokerSessionStore`.
