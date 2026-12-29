# Deep Plan P4 — Boot Shell Seam (`+page.svelte` Eager Import & Lazy MCP Facade)

- **Bagian dari Inisiatif:** [Hub Rencana Deepening RAM & Performa (P1–P7)](./INDEX.md)
- **Kode Plan:** `P4` | **Kekuatan Rekomendasi:** `Strong` | **Prioritas:** `#3` (Gelombang A)
- **Baseline Codebase:** `v0.80.0` (commit `9c8e06d`, 29 Desember 2026)
- **Dokumen Riset Acuan:** [2026-12-29-architecture-ram-performance-deep-dive.md §4](../../research/2026-12-29-architecture-ram-performance-deep-dive.md)
- **Keterkaitan Lintas Plan:**
  - **↔ P7 (`ChartTradingOverlay`):** Keduanya memakai utilitas `loadLazyComponent` (`src/lib/utils/lazyComponent.ts`) untuk mengeluarkan subsistem opt-in dari jalur *cold boot*.
  - **↔ P3 (`brokerSessionStore`):** Mengurangi parse awal fitur opt-in sambil P3 menjaga biaya runtime saat fitur aktif tetap rendah.
- **Guardrail Wajib:** [ADR-0003](../../adr/0003-core-architecture-and-lightweight-guardrails.md) (Cold Startup `< 1.0 detik`, Idle RAM `60–80 MB`, 0 dependency baru) & ADR-0034 (MCP **Default OFF**, 0 beban runtime saat nonaktif).

---

## 1. Diagnosis Kode Primer (Terverifikasi Baris-per-Baris di `9c8e06d`)

### 1.1 Artefak Build Aktual (`build/_app/immutable/`, 27 Des 2026)
- Entry route `+page.svelte` (`nodes/2.Bohh0ZzP.js`): **623 KB**
- Total `chunks/`: **5.1 MB** (`D7lytqF1.js` 2.1 MB, `tiOy0NAU.js` 657 KB, `B0qMgf6M.js` 272 KB, `DIpWBwHn.js` 127 KB, `BX21Ao83.js` 125 KB, `D93FW66r.js` 111 KB, `69DLNw_W.js` 110 KB, `J1E0yMVi.js` 101 KB).

### 1.2 Peta Eager Value Imports & Efek Transitif di `src/routes/+page.svelte`
| Import Statis di `+page.svelte` | Call Site Aktual di `+page.svelte` | Beban Transitif yang Ikut Ter-parse Saat Cold Boot | Tindakan |
| :--- | :--- | :--- | :--- |
| `L103`: `validateAndDryRunPineScript` (`pineValidationService.ts`) | **0 call site** *(dead import!)* | `468` baris | **Hapus dari `+page.svelte`** |
| `L104–105`: `mcpBridge`, `clearMcpDrawingsOnCanvas`, `createMcpBridgeHost` | `L287, 293, 299, 308, 456, 762, 884, 913, 943–944, 976, 1469` | `mcpBridgeService.ts` (1.021 baris) + `mcpHostAdapter.ts` (721 baris) + **impor transitif `mcpBridgeService.ts:11–18`**: `pineValidationService.ts` (468 baris), **`planParserService.ts` (52.3 KB!)**, `tradePlanFormService.ts`, `drawingTextHelper.ts` (21.2 KB) — padahal MCP **Default OFF** (ADR-0034)! | **Ganti dengan `mcpBootFacade` (`< 1 KB`) + dynamic `import()` saat MCP aktif** |
| `L35–39`: `composeSnapshotAsync`, `exportSnapshot`, `resolveSnapshotRequest` (`snapshotComposer.ts`) | `L2052, 2083–2084, 2159–2160` (hanya saat user klik Snapshot/Copy) | `snapshotComposer.ts` (344 baris) → **`chartSnapshotService.ts` (2.200 baris / 71.2 KB)** | **Dynamic `import()` di handler aksi snapshot** |
| `L40–44`: `buildOhlcvCsv`, `buildCsvFilename`, `saveCsvToFile` (`chartCsvExportService.ts`) | `L2199–2201` (hanya saat user klik Export CSV) | `chartCsvExportService.ts` | **Dynamic `import()` di handler ekspor CSV** |
| `L107–110`: `parseTradingViewUrl`, `resolveExternalSymbolWithFallback` (`tradingViewBridgeService.ts`) | `L1530, 1536` (hanya saat event loopback `'tradingview-bridge-open'` datang) | `tradingViewBridgeService.ts` (276 baris) | **Dynamic `import()` di handler `'tradingview-bridge-open'`** *(JANGAN hapus `bridge.rs` maupun `tradingViewBridgeService.ts`!)* |

### 1.3 Invarian Kritis Loopback Bridge (Jangan Dilanggar!)
- `src-tauri/src/bridge.rs` (258 baris) secara aktif menjalankan loopback `127.0.0.1:47831` (Nov 2026) dan `focus_main_window` (`L66`) yang dibutuhkan oleh `tauri_plugin_single_instance::init` serta diuji oleh `tests/browserBridgeRemoval.test.ts:81,136–140`.
- Oleh karena itu P4 **tidak menghapus** `bridge.rs` maupun `tradingViewBridgeService.ts`; P4 hanya memindahkan impor frontend-nya ke *on-demand* `await import(...)`.

---

## 2. Desain Deep Module: `mcpBootFacade` (`/codebase-design`)

- **Kategori Dependensi:** `In-process` (graf ES module & *code splitting* Vite).
- **Lokasi File Baru:** `src/lib/services/mcpBootFacade.ts` (`< 1 KB`, 0 impor transitif ke `mcpBridgeService`, `mcpHostAdapter`, `planParserService`, atau `pineValidationService`).
- **Penempatan Seam:** Berada di antara `+page.svelte` dan subsistem MCP penuh. Mempertahankan **interface** sinkron `O(1)` yang sudah dipakai 11 call site di `+page.svelte` agar pemanggil tidak perlu diubah menjadi `async` di jalur reaktif panas.

### Kontrak Interface TypeScript
```ts
import type { McpBridgeHostDeps } from './mcpHostAdapter';
import type { McpSourceTag } from './mcpBridgeService';

export interface McpBootFacade {
  /** Memeriksa apakah runtime MCP penuh sudah terpasang. */
  readonly isAttached: boolean;
  /** Memasang runtime MCP penuh secara lazy hanya saat MCP aktif (atau status Rust = enabled). */
  attachIfEnabled(
    getHostDeps: () => McpBridgeHostDeps,
    checkEnabled: () => Promise<boolean>
  ): Promise<boolean>;
  /** O(1) synchronous no-op bila MCP belum attached; meneruskan ke mcpBridge bila sudah attached. */
  emitDomainEvent(kind: 'resource_updated' | 'resources_list_changed', uri?: string): void;
  /** O(1) synchronous no-op bila MCP belum attached; meneruskan ke mcpBridge.scheduleSync() bila attached. */
  scheduleSync(): void;
  /** Menghapus drawing MCP hanya bila runtime aktif atau lazy-load on-demand saat user klik tombol clear. */
  clearMcpDrawings(source?: McpSourceTag): Promise<number>;
  /** Membersihkan runtime bila sudah terpasang; no-op bila belum pernah dimuat. */
  dispose(): void;
}

export function createMcpBootFacade(): McpBootFacade;
```
- **Invarian:**
  1. Saat MCP nonaktif (default ADR-0034), `emitDomainEvent`, `scheduleSync`, dan `dispose` adalah *no-op* sinkron `O(1)` tanpa memicu `import()` sama sekali.
  2. Ketika pengguna mengaktifkan MCP di `McpTab.svelte` (atau saat boot mendeteksi `get_mcp_status().enabled === true`), `attachIfEnabled` memuat `mcpBridgeService` dan `mcpHostAdapter` tepat **1×** (memoized promise), lalu memanggil `mcpBridge.attach(createMcpBridgeHost(getHostDeps()))`.
  3. Seluruh `import type` (`McpBridgeHostDeps`, `McpSourceTag`, `SnapshotOptions`) terhapus saat kompilasi TypeScript (0 byte runtime).

---

## 3. Rincian Tiket Implementasi (2 Tiket Utama)

### Tiket P4.1 — Hapus Dead Import `pineValidationService` & Lazy-Load Snapshot / CSV / TV Loopback di `+page.svelte`
- **File Edit:** `src/routes/+page.svelte` (`L35–44`, `L103`, `L107–110`, `L1528–1542`, `L2050–2205`)
- **File Tes Baru:** `tests/bootShellImportContract.test.ts`
- **Langkah Eksekusi:**
  1. Hapus `import { validateAndDryRunPineScript } from '../lib/services/pineValidationService';` (`L103`).
  2. Ganti impor statis `snapshotComposer` (`L35–39`) dengan `const { resolveSnapshotRequest, composeSnapshotAsync, exportSnapshot } = await import('../lib/services/snapshotComposer');` di dalam fungsi handler snapshot (`L2052`, `L2083`, `L2159` — gunakan helper lokal `loadSnapshotModule()` ber-cache agar hanya resolve 1×).
  3. Ganti impor statis `chartCsvExportService` (`L40–44`) dengan `await import('../lib/services/chartCsvExportService')` di dalam handler ekspor CSV (`L2199–2201`).
  4. Ganti impor statis `tradingViewBridgeService` (`L107–110`) dengan `await import('../lib/services/tradingViewBridgeService')` di dalam handler `'tradingview-bridge-open'` (`L1530–1536`).
  5. Buat tes kontrak statis `tests/bootShellImportContract.test.ts` yang membaca `src/routes/+page.svelte` dan memverifikasi tidak ada *static value import* (non-`import type`) ke `snapshotComposer`, `chartSnapshotService`, `chartCsvExportService`, `pineValidationService`, `tradingViewBridgeService`, `mcpBridgeService`, atau `mcpHostAdapter`.
- **Kriteria Terima:**
  - `npm run build` memisahkan chunk async untuk snapshot, CSV, dan TV bridge.
  - `tests/bootShellImportContract.test.ts`, `tests/browserBridgeRemoval.test.ts`, dan `src/lib/services/__tests__/tradingViewBridgeService.test.ts` lulus 100%.

### Tiket P4.2 — Implementasi `mcpBootFacade.ts` & Migrasi `+page.svelte` (Default OFF ADR-0034)
- **File Baru:** `src/lib/services/mcpBootFacade.ts`, `tests/mcpBootFacade.test.ts`
- **File Edit:** `src/routes/+page.svelte` (`L104–105`, `L287–308`, `L456`, `L762`, `L884`, `L913`, `L943–944`, `L976`, `L1469`), `src/lib/components/settings/McpTab.svelte` (pastikan saat user menyalakan toggle MCP di Settings, `mcpBootFacade.attachIfEnabled(...)` dipicu).
- **Langkah Eksekusi:**
  1. Bangun `createMcpBootFacade()` dengan loader injeksi opsional (agar mudah dites di Vitest tanpa menarik runtime Tauri).
  2. Ganti seluruh pemanggilan `mcpBridge` / `createMcpBridgeHost` / `clearMcpDrawingsOnCanvas` di `+page.svelte` melalui `mcpBootFacade`.
  3. Di `onMount` `+page.svelte` (`L943`): panggil `void mcpBootFacade.attachIfEnabled(() => ({ ... }), checkMcpEnabledFromTauri)` di mana `checkMcpEnabledFromTauri` hanya memanggil `invoke('get_mcp_status')` (ringan, tanpa mengimpor `mcpBridgeService.ts`!).
  4. Tulis tes interface di `tests/mcpBootFacade.test.ts`:
     - Saat `checkEnabled() === false`, loader tidak dipanggil sama sekali; `emitDomainEvent`, `scheduleSync`, dan `dispose` adalah no-op aman.
     - Saat `checkEnabled() === true`, loader dipanggil tepat 1× meski `attachIfEnabled` dipanggil paralel, dan event selanjutnya diteruskan ke `mcpBridge`.
- **Kriteria Terima:**
  - `npm run check` & `npm test` lulus 100%.
  - Cold boot saat MCP OFF tidak mengunduh/mem-parse chunk `mcpBridgeService`, `mcpHostAdapter`, `planParserService`, maupun `pineValidationService`.

---

## 4. Protokol Benchmark & Verifikasi Empiris P4

1. **Perbandingan Ukuran Chunk Build:**
   - Jalankan `npm run build` lalu bandingkan `ls -lh build/_app/immutable/nodes/2.*.js` terhadap baseline **`623 KB`** (`2.Bohh0ZzP.js`).
   - Verifikasi munculnya chunk terpisah untuk `chartSnapshotService` (~71 KB src), `mcpBridgeService` + `planParserService` (~100+ KB src), dan `tradingViewBridgeService`.
2. **Cold Startup Time (ADR-0003 `< 1.0 detik`):**
   - Ukur waktu dari peluncuran biner hingga kanvas WebGL2 interaktif pada kondisi MCP OFF dan Execution Bridge OFF.

---

## 5. Keputusan Terbuka (Opsional untuk `/grill-with-docs`)

1. **Pembaruan Entri `GLOSSARY.md` untuk Loopback Bridge `127.0.0.1:47831`:** Saat ini `GLOSSARY.md` menandai *Chart Deep Link Bridge* (`trawangan://`) sebagai *DEPRECATED* (Spec #164), tetapi belum menamai ulang listener loopback `127.0.0.1:47831` (Nov 2026) yang aktif. *(Rekomendasi: tambahkan 1 kalimat klarifikasi di `GLOSSARY.md` saat eksekusi P4 agar agen masa depan tidak salah mengira `bridge.rs` adalah dead code.)*
2. **Dynamic Split Kamus `i18n` (`jv`/`id`/`en`):** Saat ini `src/lib/i18n/index.ts` berukuran 28.5 KB (~9 KB gzip). *(Rekomendasi: tunda split i18n kecuali setelah P4 selesai ukuran `nodes/2.*.js` masih di atas target, karena kompleksitas async i18n pada first-paint bisa menimbulkan FOUC teks.)*
