# Architectural Deepening Research & Execution Plan (`trawangan`)

- **Tanggal Riset:** 21 Desember 2026
- **Baseline Commit:** `31ef703` (`v0.74.0` + Local MCP Bridge CLI helper)
- **Metodologi:** `improve-codebase-architecture` + kosakata arsitektur `codebase-design` (**module**, **interface**, **depth**, **seam**, **adapter**, **leverage**, **locality**) + bahasa domain `GLOSSARY.md` + pagar `docs/adr/`
- **Tujuan Dokumen:** Menyediakan hasil riset arsitektur berbasis *hotspot* perubahan terkini (`v0.67.0`–`v0.74.0`) sekaligus rencana eksekusi bertahap (*agent-ready*) agar dapat langsung dijalankan oleh AI agent di IDE lokal.

---

## 1. Ringkasan Eksekutif & Analisis Hotspot (YAGNI)

Berdasarkan inspeksi riwayat commit `v0.67.0` hingga `v0.74.0` (`git log -n 40 --stat`), laju pertumbuhan fitur `trawangan` sangat tinggi, dengan ~25.700 baris baru dalam dua rilis terakhir (`v0.73.0` `Local MCP Bridge` dan `v0.74.0` `Rembug`). Refaktor besar sebelumnya (`#272` `BrokerAdapter` seam di Rust dan `a1632eb` ekstraksi `WorkspaceSession`, `ActiveInstrumentContext`, `BrokerActions`, `ProtectionDraft`) berhasil merapikan beberapa area, tetapi meninggalkan **6 titik friksi arsitektural** pada area yang paling aktif berubah:

| Area / Berkas Hotspot | Ukuran Saat Ini | Frekuensi Sentuh (`v0.67`–`v0.74`) | Sinyal Friksi Utama |
| :--- | ---: | :--- | :--- |
| `src-tauri/src/mcp/handler.rs` + `catalog.rs` + `data.rs` | 1.440 + 1.058 + 1.717 L | Sangat tinggi (`v0.73`, `v0.74`) | Duplikasi 26 struct `*Args` & dua switch dispatch 27 tool |
| `src-tauri/src/crypto_vault.rs` vs `broker_bridge/mod.rs` | 232 L vs ~85 L legacy | Tinggi (`v0.68`, `v0.74`) | Dua mekanisme enkripsi rahasia paralel (AEAD vs XOR-SHA256 non-AEAD) |
| `src-tauri/src/ai/providers.rs` + `commands.rs` + `RembugTab.svelte` | 1.653 + 1.368 + 1.493 L | Sangat tinggi (`v0.74`) | 3 wire protocol bercabang via `match` tanpa trait **adapter**; state streaming & approval tertanam di view Svelte |
| `SnapshotPreviewModal.svelte` + `chartSnapshotService.ts` + `thesisOverlayEngine.ts` + `+page.svelte` | 2.339 + 2.200 + 2.689 L | Sangat tinggi (`v0.68`, `v0.70`, `v0.71`) | Logika komposisi `Branded Snapshot Frame` & `Themed Thesis Overlay` bocor ke modal dan diduplikasi di `+page.svelte` |
| `chartSessionController.ts` + `chartDrawingController.ts` + `+page.svelte` | 5.857 + 3.300 + 3.027 L | Sangat tinggi (hampir setiap rilis) | God-facade ber-**interface** sangat lebar (~95 & ~85 metode publik) dengan puluhan wrapper pass-through dangkal |
| `AppearanceTab.svelte` | 3.531 L | Sedang (`v0.67`+) | View pengaturan tema monolitik mencampur state `In-Place Theme Color Editing`, preset forking, dan rendering UI |

### Pagar Arsitektur yang Wajib Dipatuhi Selama Eksekusi (Non-Negotiable)
1. **ADR-0003 (Ringan & Anti-Bloat):** Tidak boleh menambah crate Cargo atau paket npm baru; ukuran biner rilis harus tetap `<= 20 MB` (terakhir `v0.73.0` di ~17 MB); nol memory leak pada listener/worker; nol kalkulasi berat di main thread.
2. **ADR-0031 (`Opt-In Execution Bridge` Isolation):** `Local MCP Bridge` dan `Rembug` tetap 100% terisolasi dari eksekusi order broker/MT5 dan dilarang membaca kredensial broker.
3. **ADR-0025 / ADR-0026 / ADR-0027:** Persistensi tetap melalui `PersistenceAdapter` SQLite, `DrawingScope` tetap utuh, dan `_trawangan_meta` tetap menjadi otoritas tunggal `Trading Plan Lifecycle`.
4. **ADR-0034 & ADR-0035:** Kontrak eksternal MCP (`2026-07-28` + `2025-11-25`), isolasi `AI-Authored Annotation` (`'mcp'` vs `'chat'`), dan 3 wire protocol `Rembug` tidak boleh mengalami regresi perilaku.

---

## 2. Katalog Kandidat Deepening (Hasil Riset)

---

### Kandidat 1: Penyatuan Seam Dispatch & Skema Tool `Local MCP Bridge` + `Rembug`
- **Recommendation Strength:** `Strong`
- **Files:**
  - `src-tauri/src/mcp/catalog.rs` (1.058 baris)
  - `src-tauri/src/mcp/handler.rs` (1.440 baris)
  - `src-tauri/src/mcp/data.rs` (1.717 baris)
- **Dependency Category:** `Local-substitutable` (SQLite in-memory/temp + fake `McpContext`). Dua **adapter** nyata sudah ada (`rmcp` Streamable HTTP transport di `handler.rs` dan in-process `Rembug` `tool_loop.rs`).
- **ADR Alignment:** Selaras penuh dengan `ADR-0034` dan `ADR-0035 §2` (yang sudah menargetkan `catalog.rs` sebagai *single source of truth* schema, tetapi belum menyelesaikan penyatuan parsing argumen & dispatch di `handler.rs`).

#### Problem
Saat ini `handler.rs` (baris 61–422) dan `catalog.rs` (baris 88–376) **menduplikasi 26 struct `*Args` secara identik** (`EmptyArgs`, `GetOhlcvArgs`, `CreateTradingPlanArgs`, `AddChartDrawingsArgs`, dst.) sekaligus memelihara dua blok `match` dispatch 27 tool yang terpisah (`TrawanganMcpHandler::call_tool` vs `catalog::dispatch_tool_raw`). Akibatnya, **locality** rusak: setiap kali satu parameter tool, validasi, atau perilaku `ToolCallerPolicy` diubah, pengembang harus menyunting dua berkas secara sinkron dan rawan terjadi drift antara agen MCP eksternal dan `Rembug`.

#### Solution
Jadikan `catalog.rs` sebagai satu **module** dalam (*deep module*) yang memegang penuh definisi `*Args`, deserialisasi, penegakan `ToolCallerPolicy`, dan eksekusi tool (`execute_tool_in_process` -> `Result<ToolExecOutput, String>`). Ubah `handler.rs` menjadi **adapter** transport `rmcp` yang tipis (~450 baris): `call_tool` cukup membangun `ToolCallerPolicy::mcp(...)`, memanggil `catalog::execute_tool_in_process`, lalu mengonversi `ToolExecOutput::{Json, Image}` menjadi `CallToolResponse`.

#### Deletion Test
Menghapus 26 struct `*Args` duplikat dan 27 cabang `match` di `handler.rs` langsung menghilangkan ~650+ baris pass-through tanpa memindahkan kompleksitas ke pemanggil—seluruh logika berkonsentrasi di `catalog.rs`.

#### Benefits (Locality, Leverage, Testability)
- **Locality:** Perubahan argumen, default value, atau aturan mutasi `AI-Authored Annotation` cukup diedit sekali di `catalog.rs`.
- **Leverage:** Baik `Local MCP Bridge` maupun `Rembug` otomatis mendapat perilaku validasi dan error contract yang identik.
- **Testability (Replace, Don't Layer):** Seluruh pengujian kontrak 27 tool cukup menargetkan **interface** `catalog::execute_tool_in_process` dengan kedua kebijakan (`ToolCallerPolicy::mcp` dan `ToolCallerPolicy::rembug`); `handler.rs` hanya perlu uji tipis konversi `ToolExecOutput` -> `CallToolResponse`.

#### Before / After Diagram
```mermaid
flowchart LR
  subgraph BEFORE["Before (Duplicated Args & Dispatch)"]
    MCPClient["rmcp HTTP/stdio"] --> Handler["handler.rs (1440L)<br/>26 *Args + 27-arm match"]
    RembugLoop["ai/tool_loop.rs"] --> Catalog["catalog.rs (1058L)<br/>26 *Args + 27-arm match"]
    Handler --> Data["mcp/data.rs"]
    Catalog --> Data
  end

  subgraph AFTER["After (Deep Tool Execution Module)"]
    MCPClient2["rmcp HTTP/stdio"] --> ThinHandler["handler.rs (~450L)<br/>rmcp Transport Adapter"]
    RembugLoop2["ai/tool_loop.rs"] --> DeepCatalog["catalog.rs (Deep Module)<br/>Single *Args + Policy + Dispatch"]
    ThinHandler -->|"ToolCallerPolicy::mcp"| DeepCatalog
    DeepCatalog --> Data2["mcp/data.rs"]
  end
```

---

### Kandidat 2: Konsolidasi Seam Enkripsi Kredensial AEAD (`crypto_vault` + `broker_bridge`)
- **Recommendation Strength:** `Strong`
- **Files:**
  - `src-tauri/src/crypto_vault.rs` (232 baris)
  - `src-tauri/src/broker_bridge/mod.rs` (baris 449–533 & 588–735)
  - `src-tauri/src/broker_bridge/tests.rs`
- **Dependency Category:** `Local-substitutable` (direktori temp untuk `.vault-key`). Dua pemanggil nyata (`ai_chat` dan `broker_bridge`).
- **ADR Alignment:** Memenuhi langsung catatan konsekuensi `ADR-0035` ("`broker_bridge` ke depannya dapat dimigrasikan ke `src-tauri/src/crypto_vault.rs` (`chacha20poly1305`) secara *backward-compatible*") tanpa melanggar `ADR-0031` (hanya berbagi utilitas kriptografi, bukan tabel atau state runtime).

#### Problem
`trawangan` saat ini memiliki dua implementasi enkripsi rahasia at-rest yang paralel:
1. `crypto_vault.rs`: memakai AEAD teraudit `chacha20poly1305` + master key acak 256-bit (`<app_data_dir>/.vault-key`, `chmod 0600`) untuk API key `Rembug`.
2. `broker_bridge/mod.rs` (baris 449–533): masih memakai stream cipher kustom non-AEAD `xor_sha256_stream` dengan kunci deterministik `HOSTNAME + USER` (`trawangan_vault_v1::`) untuk API secret `Opt-In Execution Bridge` (Binance, Bitunix, token MT5).

Selain berisiko keamanan (tidak terautentikasi dan kunci deterministik), kode kriptografi tersebar di dua lokasi.

#### Solution
Perdalam `crypto_vault.rs` agar menyediakan satu **interface** versi-sadar (`seal_secret_in_dir` berprefiks `v2:` AEAD, dan `open_secret_with_legacy_fallback` yang mendeteksi `v2:` -> AEAD, atau `v1:`/raw -> dekoder legacy privat di dalam `crypto_vault.rs`). Saat `broker_bridge` menyimpan kredensial, ia selalu menulis format `v2:` AEAD; saat membaca kredensial lama, ia mendekripsi secara transparan (opsional lazy re-encrypt ke `v2:`). Hapus seluruh fungsi `derive_local_vault_key` dan `xor_sha256_stream` dari `broker_bridge/mod.rs`.

#### Deletion Test
Menghapus blok `derive_local_vault_key` + `xor_sha256_stream` + `seal_secret` + `open_secret` (~85 baris) dari `broker_bridge/mod.rs` menghilangkan seluruh kriptografi kustom dari domain broker dan memusatkan semua logika penyimpanan rahasia di `crypto_vault.rs`.

#### Benefits (Locality, Leverage, Testability)
- **Locality:** Audit keamanan, rotasi kunci, dan penanganan izin file `0600` terkonsentrasi di satu **module** (`crypto_vault.rs`).
- **Leverage:** Seluruh rahasia pengguna (`Rembug` LLM key dan `Opt-In Execution Bridge` secret) dilindungi AEAD yang sama.
- **Testability:** Uji round-trip AEAD, tamper detection, dan backward-compatible migration `v1` -> `v2` cukup diuji sekali di **interface** `crypto_vault.rs` menggunakan direktori temporer.

#### Before / After Diagram
```mermaid
flowchart TB
  subgraph BEFORE["Before (Split Secret Sealing)"]
    AI["db/ai_chat.rs"] --> Vault["crypto_vault.rs<br/>ChaCha20-Poly1305 AEAD (.vault-key)"]
    Broker["broker_bridge/mod.rs"] --> LegacyXor["Inline xor_sha256_stream<br/>HOSTNAME+USER deterministic key"]
  end

  subgraph AFTER["After (Unified AEAD Seam)"]
    AI2["db/ai_chat.rs"] --> DeepVault["crypto_vault.rs (Deep Module)<br/>v2 AEAD + Private v1 Read Fallback"]
    Broker2["broker_bridge/mod.rs"] --> DeepVault
  end
```

---

### Kandidat 3: Seam `LlmWireAdapter` & Pemisahan `Rembug` Turn Orchestrator (Rust + Svelte)
- **Recommendation Strength:** `Strong`
- **Files:**
  - `src-tauri/src/ai/providers.rs` (1.653 baris)
  - `src-tauri/src/ai/commands.rs` (1.368 baris)
  - `src-tauri/src/ai/tool_loop.rs` (465 baris)
  - `src/lib/components/rembug/RembugTab.svelte` (1.493 baris)
  - `src/lib/services/aiChatService.ts` (658 baris)
- **Dependency Category:** `True external` (endpoint HTTP/SSE LLM) untuk Rust wire protocol -> cocok dengan trait **port/adapter**; `Remote but owned` (Tauri IPC) untuk frontend `Rembug` -> cocok dengan port transport injeksi.
- **ADR Alignment:** Selaras penuh dengan `ADR-0035` (3 protokol wire native, Rust in-process runtime, `Ask Before Mutate`, `Context Budget Guard`, 0 dependensi baru).

#### Problem
1. **Backend Rust (`providers.rs` 1.653 L + `commands.rs` 1.368 L):**
   - Tiga protokol wire (`openai_compat`, `anthropic`, `gemini`) bercampur dalam satu file `providers.rs` dengan cabang `match protocol` berulang di `stream_chat_turn`, `fetch_provider_models`, dan `test_connection`. Menambah atau memperbaiki *quirk* satu protokol (mis. reasoning delta, cache token, schema sanitizer) memaksa navigasi 1.600+ baris yang saling bercampur.
   - `commands.rs` mencampur 20+ `#[tauri::command]` wrapper dengan logika domain inti: `validate_attachments`, `build_history_from_db`, `resolve_active_tools`, dan `execute_rembug_turn` (~500+ baris). Karena `execute_rembug_turn` terikat langsung pada `tauri::ipc::Channel` dan `reqwest::Client`, alur turn + `Context Budget Guard` + approval loop sulit diuji secara *end-to-end* tanpa server HTTP nyata.
2. **Frontend Svelte (`RembugTab.svelte` 1.493 L):**
   - Komponen view Svelte mengelola langsung state streaming (`applyStreamEvent`), akumulasi token/context budget, penyaringan `/slash` command, validasi lampiran gambar (size/MIME/max 3), serta alur batch approval mutasi. State machine percakapan tidak dapat diuji di Vitest tanpa rendering DOM Svelte.

#### Solution
1. **Rust Wire Seam (`src-tauri/src/ai/protocols/`):** Definisikan trait internal `LlmWireAdapter` (`stream_turn`, `fetch_models`, `test_connection`) dengan 3 **adapter** nyata: `openai.rs`, `anthropic.rs`, dan `gemini.rs` (plus `MockWireAdapter` di test). `providers.rs` menjadi router tipis + katalog preset + `classify_endpoint_security`.
2. **Rust Turn Module (`src-tauri/src/ai/turn_runner.rs`):** Ekstrak `validate_attachments`, `build_history_from_db`, `resolve_active_tools`, dan `execute_rembug_turn` dari `commands.rs` ke **module** `turn_runner.rs` yang menerima `LlmWireAdapter` dan sink event abstrak (`Fn(AiStreamEvent)`), sehingga `commands.rs` murni berisi binding `#[tauri::command]`.
3. **Frontend Headless Module (`src/lib/services/rembugSessionController.ts`):** Ekstrak state machine percakapan (`applyStreamEvent`, attachment queue & validation, slash expansion, token budget computation, send/regenerate/stop/approve) ke **module** TypeScript murni dengan port `RembugTransportPort` yang diinjeksi, sehingga `RembugTab.svelte` menyusut menjadi presentation layer tipis (~500–650 baris).

#### Deletion Test
- Memindahkan logika turn dari `commands.rs` dan memisahkan 3 protokol dari `providers.rs` menghilangkan pencampuran transport Tauri dengan logika orkestrasi LLM.
- Menghapus state machine inline dari `RembugTab.svelte` memusatkan seluruh aturan UI state `Rembug` di satu **module** yang langsung bisa diuji via Vitest.

#### Benefits (Locality, Leverage, Testability)
- **Locality:** Bug parser SSE Anthropic atau sanitizer Gemini terisolasi di berkas **adapter** masing-masing (~350–450 baris).
- **Leverage:** `turn_runner` dan `RembugSessionController` bisa diuji lintas skenario kompleks (streaming -> tool call -> `Ask Before Mutate` pause -> partial reject -> context compaction -> regenerate) secara deterministik dalam hitungan milidetik.
- **Testability:** Mengganti uji fragmentasi helper dengan uji integrasi di **interface** `RembugTurnRunner` dan `RembugSessionController`.

#### Before / After Diagram
```mermaid
flowchart LR
  subgraph BEFORE["Before (Monolithic Protocol & UI Glue)"]
    Tab["RembugTab.svelte (1493L)<br/>UI + Stream State + Attachments + Slash"] --> Cmd["ai/commands.rs (1368L)<br/>IPC + History + Turn Runner"]
    Cmd --> Prov["ai/providers.rs (1653L)<br/>OpenAI + Anthropic + Gemini match"]
  end

  subgraph AFTER["After (Clean Wire & Session Seams)"]
    ThinTab["RembugTab.svelte (~550L)<br/>Thin View"] --> Session["rembugSessionController.ts<br/>Testable State Machine"]
    Session --> ThinCmd["ai/commands.rs (~450L)<br/>Tauri IPC Shell"]
    ThinCmd --> Runner["ai/turn_runner.rs<br/>Deep Turn Orchestrator"]
    Runner --> Trait["LlmWireAdapter Seam"]
    Trait --> OA["protocols/openai.rs"]
    Trait --> AN["protocols/anthropic.rs"]
    Trait --> GM["protocols/gemini.rs"]
  end
```

---

### Kandidat 4: Penyatuan Seam Komposisi `Branded Snapshot Frame` (`SnapshotComposer`)
- **Recommendation Strength:** `Strong`
- **Files:**
  - `src/lib/components/SnapshotPreviewModal.svelte` (2.339 baris)
  - `src/lib/services/chartSnapshotService.ts` (2.200 baris)
  - `src/lib/services/thesisOverlayEngine.ts` (2.689 baris)
  - `src/lib/services/mobileSnapshotCrop.ts` (649 baris)
  - `src/lib/services/snapshotCaptionService.ts` (144 baris)
  - `src/routes/+page.svelte` (baris 1929–2110: `getActiveSnapshotMetadata`, `getQuickSnapshotOptions`, `handleQuickCopySnapshot`, `handleQuickDownloadSnapshot`)
- **Dependency Category:** `In-process` (kalkulasi dimensi, crop transform, resolusi tema, caption, opsi komposit) + `Local-substitutable` (HTML5 Canvas / clipboard / file save port).
- **ADR Alignment:** Selaras dengan `ADR-0012` (`Branded Snapshot Frame`), `ADR-0015` (`Trader Profile Attribution`, `Security Watermark`), dan `ADR-0019` (`Themed Thesis Overlay`).

#### Problem
Subsistem snapshot saat ini menyebar ~7.200+ baris di 5 berkas dan disentuh berulang kali di `v0.68` (Mobile Share Mode), `v0.70` (Timezone sync), dan `v0.71` (Bottom panel hero levels & caption maker). Masalah **locality** paling terasa adalah:
1. Perakitan `SnapshotOptions`, resolusi `Chart Canvas Theme` efektif, dan pemilihan plan aktif dilakukan **di dua tempat berbeda**: di dalam `SnapshotPreviewModal.svelte` (`buildCurrentSnapshotOptions`, `getEffectiveChartThemeConfig`, `generateCurrentComposite`) dan di `+page.svelte` (`getActiveSnapshotMetadata`, `getQuickSnapshotOptions`, `handleQuickCopySnapshot`, `handleQuickDownloadSnapshot`).
2. `SnapshotPreviewModal.svelte` (2.339 baris) mencampur state kontrol modal, drag/wheel crop pointer math, debounced preview rendering, manajemen ObjectURL, caption dirty-tracking, dan persistensi preferensi dalam satu file Svelte besar.

#### Solution
Bangun satu **module** dalam `SnapshotComposer` (`src/lib/services/snapshotComposer.ts`) dengan **interface** kecil:
- `resolveSnapshotRequest(context, overrides)` -> menyatukan resolusi tema kanvas, metadata instrumen, timezone, profil trader, dan plan aktif untuk jalur Quick Snapshot maupun Preview Modal.
- `composeSnapshot(sourceCanvas, request)` -> mengorkestrasi `mobileSnapshotCrop`, `chartSnapshotService`, dan `thesisOverlayEngine` secara internal (menjadikan `mobileSnapshotCrop` dan renderer internal sebagai *internal seam*).
- `exportSnapshot(canvas, target: 'clipboard' | 'file', metadata)` & `buildCaption(request)`.

Jadikan `SnapshotPreviewModal.svelte` dan handler snapshot di `+page.svelte` pemanggil tipis dari **interface** `SnapshotComposer`.

#### Deletion Test
Menghapus `getActiveSnapshotMetadata`, `getQuickSnapshotOptions`, `getEffectiveChartThemeConfig`, dan `buildCurrentSnapshotOptions` dari `+page.svelte` dan `SnapshotPreviewModal.svelte` langsung menghilangkan duplikasi jalur Quick vs Preview; perbaikan tema atau timezone snapshot otomatis berlaku di kedua jalur.

#### Benefits (Locality, Leverage, Testability)
- **Locality:** Tidak ada lagi bug "di Preview benar, di `Ctrl+Shift+S` Quick Snapshot meleset" (seperti yang berulang saat update timezone atau tema).
- **Leverage:** Penambahan mode ekspor baru (atau panggilan `capture_chart_snapshot` dari `Local MCP Bridge` / `Rembug`) dapat memakai kontrak yang sama.
- **Testability:** Logika resolusi opsi, crop clamp, fallback off-screen, dan caption dapat diuji penuh melalui **interface** `SnapshotComposer` tanpa mount `SnapshotPreviewModal.svelte`.

#### Before / After Diagram
```mermaid
flowchart TB
  subgraph BEFORE["Before (Split Quick vs Preview Orchestration)"]
    Page["+page.svelte<br/>Quick Snapshot Options + Copy/Save"] --> SnapSvc["chartSnapshotService.ts (2200L)"]
    Modal["SnapshotPreviewModal.svelte (2339L)<br/>Theme Resolve + Options + Crop Math + Caption"] --> SnapSvc
    Modal --> Crop["mobileSnapshotCrop.ts"]
    Modal --> Caption["snapshotCaptionService.ts"]
    SnapSvc --> Thesis["thesisOverlayEngine.ts (2689L)"]
  end

  subgraph AFTER["After (Unified SnapshotComposer Seam)"]
    Page2["+page.svelte (Thin Quick Trigger)"] --> Composer["snapshotComposer.ts (Deep Module)<br/>resolveRequest / compose / export / buildCaption"]
    Modal2["SnapshotPreviewModal.svelte (~900L)<br/>UI Controls + Preview Canvas"] --> Composer
    Composer -.->|"internal seams"| Internal["chartSnapshotService + mobileSnapshotCrop<br/>+ thesisOverlayEngine + snapshotCaptionService"]
  end
```

---

### Kandidat 5: Pendalaman & Pemangkasan Pass-Through pada `ChartSessionController` & `ChartDrawingController`
- **Recommendation Strength:** `Worth exploring`
- **Files:**
  - `src/lib/services/chartSessionController.ts` (5.857 baris, ~95 metode publik)
  - `src/lib/services/chartDrawingController.ts` (3.300 baris, ~85 metode publik)
  - `src/lib/services/tradingPlanLifecycle.ts` (70,4 KB)
  - `src/routes/+page.svelte` (3.027 baris)
- **Dependency Category:** `In-process` + `Local-substitutable` (Vela engine fake/stub yang sudah ada di test suite).
- **ADR Alignment:** Harus mempertahankan `WorkspaceChartPort`, `ADR-0023` (`Workspace State v2`, `Cell Snapshot`, `Pane Signature`), dan `ADR-0027` (`DrawingScope`, `_trawangan_meta`).

#### Problem
Dua berkas terbesar di seluruh repositori (`chartSessionController.ts` 5.857 L dan `chartDrawingController.ts` 3.300 L) telah berkembang menjadi *wide-interface god-facades*:
1. **`ChartSessionController`** memiliki ~95 metode publik yang mencampur 8 tanggung jawab berbeda: registrasi provider Vela, visual chrome (tema, hollow candle guard, statusline contrast guard, background, watermark, grid), manajemen viewport & skala harga (visible range, range presets, bar spacing, countdown, scale-price-only), topologi pane, indikator/Pine study, replay pass-through (7 metode), snapshot workspace, dan screenshot canvas.
2. **`ChartDrawingController`** memiliki ~85 metode publik, termasuk **~20 metode pass-through dangkal** yang hanya meneruskan panggilan ke `TradingPlanLifecycle` (`applyTradingPlan`, `updateTradingPlan`, `getActivePlans`, `isThesisCardsVisible`, `setContextZonesVisible`, `togglePlanVisibility`, `getThesisCardGeometries`, `restorePlans`, dst.).
3. **`+page.svelte`** (3.027 baris) masih menyimpan 50+ fungsi `handle*` satu baris yang meneruskan event antar child component ke controller.

#### Solution
Lakukan dekomposisi bertahap yang *surgical* (tanpa memecah `WorkspaceChartPort` sekaligus):
1. **Putus Tunneling `TradingPlanLifecycle`:** Biarkan pemanggil (`TradePlanTab`, `LayersTab`, `SnapshotPreviewModal`, `mcpHostAdapter`) berinteraksi langsung dengan **interface** `TradingPlanLifecycle` (yang sudah menerima port drawing), lalu hapus ~20 wrapper pass-through di `ChartDrawingController`.
2. **Ekstrak `ChartVisualChromeCoordinator` dari `ChartSessionController`:** Pindahkan `resolveActiveThemeVisualState`, `setTheme`, `applyBackground`, `setCustomChartBackground`, `setGridMode`, `setWatermarkVisible`, `installHollowCandleChromeGuard`, `installStatuslineContrastGuard`, dan `syncGlobalVisualChromeToCells` (~700 baris) ke **module** kohesif internal yang dipanggil `ChartSessionController` lewat 1 metode `syncVisualChrome(props)`.
3. **Ekstrak `ChartViewportScaleCoordinator` dari `ChartSessionController`:** Pindahkan manajemen `visibleRange`, `rangePreset`, `barSpacing`, `priceScaleState`, `scalePriceOnly`, dan `priceScaleCountdown` (~900 baris) ke **module** kohesif yang menyatukan seluruh logika skala & viewport (menggabungkan `chartPriceScalePolicy.ts` dan `chartPriceScaleInputGuard.ts` di belakang satu **seam**).

#### Deletion Test
Menghapus ~20 wrapper `TradingPlanLifecycle` dari `ChartDrawingController` menghilangkan lapisan indirection murni. Memindahkan chrome visual dan viewport/scale dari `ChartSessionController` memangkas ~1.600 baris dari god-class dan menyempitkan permukaan kognitif saat menyentuh fitur tema atau skala harga.

#### Benefits (Locality, Leverage, Testability)
- **Locality:** Perbaikan kontras OHLC statusline, hollow candle, atau timezone/viewport tidak lagi memerlukan membaca file 5.857 baris.
- **Leverage:** AI agent dan kontributor dapat menavigasi sub-domain chart dalam konteks `< 1.000` baris per **module**.
- **Testability:** `ChartVisualChromeCoordinator` dan `ChartViewportScaleCoordinator` dapat diuji langsung melalui stub sel Vela yang kecil alih-alih membangun seluruh `ChartSessionController`.

#### Before / After Diagram
```mermaid
flowchart LR
  subgraph BEFORE["Before (Wide God-Facades & Pass-Throughs)"]
    Callers["TradePlanTab / LayersTab / +page"] --> DrawCtrl["ChartDrawingController (3300L)<br/>~85 methods (20+ plan pass-throughs)"]
    DrawCtrl --> PlanLife["TradingPlanLifecycle"]
    ChartUI["Chart.svelte / +page"] --> SessCtrl["ChartSessionController (5857L)<br/>~95 methods (8 mixed domains)"]
  end

  subgraph AFTER["After (Cohesive Seams)"]
    Callers2["TradePlanTab / LayersTab / +page"] --> PlanLife2["TradingPlanLifecycle (Direct Seam)"]
    Callers2 --> DrawCtrl2["ChartDrawingController (~2400L)<br/>Drawings + Gesture + Undo"]
    ChartUI2["Chart.svelte / +page"] --> SessCtrl2["ChartSessionController (~4200L)<br/>Lifecycle + WorkspaceChartPort"]
    SessCtrl2 --> Chrome["ChartVisualChromeCoordinator"]
    SessCtrl2 --> Viewport["ChartViewportScaleCoordinator"]
  end
```

---

### Kandidat 6: Ekstraksi `ThemeEditorController` dari `AppearanceTab.svelte`
- **Recommendation Strength:** `Worth exploring`
- **Files:**
  - `src/lib/components/settings/AppearanceTab.svelte` (3.531 baris)
  - `src/lib/services/themeEngine.ts` (22,1 KB)
- **Dependency Category:** `In-process` (pure state transitions untuk preset, forking, live preview rollback, dan 9-channel `Custom Theme Palette`).
- **ADR Alignment:** Selaras dengan `ADR-0016`, `ADR-0017`, `ADR-0018` (`In-Place Theme Color Editing`, `Canvas Watermark Guard`), `ADR-0019` (`Chart Mode Preset Memory`), dan `ADR-0022`.

#### Problem
`AppearanceTab.svelte` (3.531 baris) adalah komponen Svelte terbesar di repositori. Ia menampung seluruh logika *live preview*, *forking* preset bawaan saat warna diubah, manajemen `User Theme Preset` (Save As / Rename / Delete), `Custom Canvas Background`, dan `Canvas Watermark Guard` sekaligus markup dan CSS.

#### Solution
Perdalam `themeEngine.ts` (atau tambah **module** pendamping `src/lib/services/themeEditorController.ts`) untuk memegang state machine editor tema (fork-on-edit, dirty tracking, live preview commit/rollback), dan pecah `AppearanceTab.svelte` menjadi sub-panel presentasi yang fokus (`ThemePresetGallery.svelte`, `PaletteEditorPanel.svelte`, `CanvasAppearancePanel.svelte`).

#### Deletion Test
Menghapus logika mutasi/forking tema dari `AppearanceTab.svelte` memusatkan semua aturan bisnis tema di belakang **interface** `themeEngine` / `themeEditorController` sehingga aman dari regresi saat UI settings dirombak.

---

## 3. Rekomendasi Utama (Top Recommendation)

Urutan prioritas eksekusi berdasarkan rasio **Leverage / Risiko** dan frekuensi perubahan terkini:

1. **Prioritas #1 — Kandidat 1 (`mcp/catalog.rs` + `mcp/handler.rs`):** ROI tertinggi dengan risiko terendah. Menghapus ~650+ baris duplikasi langsung di area paling aktif (`v0.73`–`v0.74`) dan menutup risiko drift permanen antara `Local MCP Bridge` dan `Rembug`.
2. **Prioritas #2 — Kandidat 2 (`crypto_vault.rs` + `broker_bridge/mod.rs`):** Nilai keamanan tertinggi + utang teknis eksplisit dari `ADR-0035`. Cakupan kecil, terisolasi di Rust, mudah diverifikasi dengan unit test migrasi `v1 -> v2`.
3. **Prioritas #3 — Kandidat 3 (`ai/providers.rs` + `ai/commands.rs` + `RembugTab.svelte`):** Mengamankan arsitektur `Rembug` selagi masih segar pasca `v0.74.0`, sebelum fitur AI Fase 4+ menumpuk di atas file 1.500+ baris.
4. **Prioritas #4 — Kandidat 4 (`SnapshotComposer`):** Menghilangkan duplikasi Quick Snapshot vs Preview Modal di area yang disentuh di 3 dari 6 rilis terakhir.
5. **Prioritas #5 & #6 — Kandidat 5 (`ChartSessionController`/`ChartDrawingController`) & Kandidat 6 (`AppearanceTab.svelte`):** Dikerjakan setelah Wave 1–2 hijau total, secara bertahap per *slice* kecil agar tidak memicu regresi WebGL2/Vela.

---

## 4. Rencana Eksekusi Bertahap (Agent-Ready Execution Plan)

Panduan ini dirancang agar dapat langsung dieksekusi oleh AI agent di IDE lokal (satu Wave / satu Ticket per branch/PR agar diff bersih dan mudah direview).

### Perintah Verifikasi Standar (Wajib Hijau di Setiap Wave)
```bash
# 1. Type check Svelte & TypeScript
npm run check

# 2. Unit & integration tests Frontend (Vitest)
npm test

# 3. Unit & integration tests Rust Core (Tauri)
cargo test --manifest-path src-tauri/Cargo.toml

# 4. Check crate stdio proxy MCP
cargo check --manifest-path crates/trawangan-mcp/Cargo.toml
```

---

### Wave 1: Quick Wins Ber-Leverage Tinggi di Rust Core (Kandidat 1 & 2)

#### Ticket 1A: Unifikasi Tool Args & Dispatch di `src-tauri/src/mcp/catalog.rs`
- **Target Files:** `src-tauri/src/mcp/catalog.rs`, `src-tauri/src/mcp/handler.rs`
- **Langkah Eksekusi:**
  1. Audit seluruh 26 struct `*Args` di `handler.rs` (baris 61–422) vs `catalog.rs` (baris 88–376); pastikan setiap field, `#[serde(default)]`, dan doc-comment `JsonSchema` di `catalog.rs` adalah superset yang akurat.
  2. Pastikan `catalog::execute_tool_in_process(ctx, name, args, policy)` menangani seluruh 27 tool (termasuk `capture_chart_snapshot` yang mengembalikan `ToolExecOutput::Image { mime_type, base64_data, summary_json }` serta seluruh tool read-only & mutasi) dan menghormati `ToolCallerPolicy`.
  3. Di `handler.rs`, hapus 26 struct `*Args` duplikat dan 27 cabang `match` di `call_tool`; delegasikan langsung ke `catalog::execute_tool_in_process` dengan `ToolCallerPolicy::mcp(...)` dan buat 1 helper `tool_exec_output_to_call_response(ToolExecOutput) -> CallToolResponse`.
  4. Pastikan pencatatan `McpActivityEntry` dan timeout IPC tetap identik untuk panggilan MCP eksternal.
- **Test Strategy (Replace, Don't Layer):**
  - Tambahkan/pertahankan uji di `src-tauri/src/mcp/` yang memverifikasi semua 27 nama tool di `all_tool_definitions()` ter-dispatch oleh `execute_tool_in_process` (uji kelengkapan 1-to-1 agar tidak pernah ada tool terdaftar tanpa handler).
  - Verifikasi `ToolCallerPolicy::mcp` vs `ToolCallerPolicy::rembug` menolak mutasi saat gate OFF dan menerapkan tag sumber (`'mcp'` vs `'chat'`) saat ON.
- **Acceptance Criteria:**
  - `handler.rs` tidak lagi mendefinisikan struct `*Args` tool.
  - `handler.rs` menyusut signifikan (target `< 650` baris).
  - `cargo test --manifest-path src-tauri/Cargo.toml` hijau 100%.

#### Ticket 1B: Migrasi `broker_bridge` ke AEAD `crypto_vault.rs`
- **Target Files:** `src-tauri/src/crypto_vault.rs`, `src-tauri/src/broker_bridge/mod.rs`, `src-tauri/src/broker_bridge/tests.rs`
- **Langkah Eksekusi:**
  1. Perluas `src-tauri/src/crypto_vault.rs` dengan:
     - `seal_secret_v2_in_dir(dir: &Path, plain: &str) -> Result<String, String>` (prefiks `v2:` + AEAD `chacha20poly1305`).
     - `open_secret_with_legacy_fallback(dir: &Path, encoded: &str) -> Result<String, String>`: jika berprefiks `v2:` -> buka via AEAD; jika bukan -> jalankan dekoder legacy `v1:`/raw XOR-SHA256 secara privat di dalam `crypto_vault.rs`.
  2. Di `broker_bridge/mod.rs`, teruskan `app_data_dir` ke fungsi baca/simpan kredensial (atau simpan path `app_data_dir` di `DbState`/state helper yang sudah tersedia), ganti panggilan `seal_secret`/`open_secret` lokal dengan `crypto_vault::*`.
  3. Hapus `derive_local_vault_key`, `xor_sha256_stream`, `seal_secret`, dan `open_secret` dari `broker_bridge/mod.rs`.
  4. Saat `broker_bridge` membaca secret format legacy dan melakukan save berikutnya, pastikan tersimpan ulang dalam format `v2:` AEAD.
- **Test Strategy:**
  - Tambah unit test di `crypto_vault.rs`: round-trip `v2:`, penolakan ciphertext yang dimodifikasi (AEAD auth tag check), dan pembacaan sukses atas payload legacy `v1:` / raw.
  - Perbarui helper insert test di `broker_bridge/tests.rs` agar memakai `crypto_vault` dengan temp dir.
- **Acceptance Criteria:**
  - Nol implementasi XOR cipher tersisa di `src-tauri/src/broker_bridge/`.
  - Kredensial broker lama milik pengguna tetap terbaca mulus tanpa memaksa input ulang.
  - `cargo test --manifest-path src-tauri/Cargo.toml` hijau 100%.

---

### Wave 2: Pendalaman Arsitektur `Rembug` & `Branded Snapshot Frame` (Kandidat 3 & 4)

#### Ticket 2A: Trait `LlmWireAdapter` & `RembugTurnRunner` di Rust (`src-tauri/src/ai/`)
- **Target Files:**
  - Baru: `src-tauri/src/ai/protocols/mod.rs`, `openai.rs`, `anthropic.rs`, `gemini.rs`
  - Baru: `src-tauri/src/ai/turn_runner.rs`
  - Edit: `src-tauri/src/ai/providers.rs`, `src-tauri/src/ai/commands.rs`, `src-tauri/src/ai/mod.rs`
- **Langkah Eksekusi:**
  1. Definisikan trait `LlmWireAdapter` di `protocols/mod.rs`:
     - `stream_turn(&self, client, cfg, cancel, on_delta) -> Result<StreamTurnOutput, String>`
     - `fetch_models(&self, client, base_url, api_key) -> Result<Vec<String>, String>`
     - `test_connection(&self, client, base_url, api_key, model) -> Result<String, String>`
  2. Pindahkan builder body, URL helper, dan SSE event processor per protokol ke `openai.rs`, `anthropic.rs`, dan `gemini.rs`. Pertahankan `providers.rs` untuk `EndpointSecurity`, `ProviderPreset`, `ChatMessage`/`StreamTurnOutput`, dan resolver `adapter_for_protocol(protocol)`.
  3. Pindahkan `validate_attachments`, `build_history_from_db`, `resolve_active_tools`, dan `execute_rembug_turn` dari `commands.rs` ke `turn_runner.rs`, mengganti ketergantungan langsung `tauri::ipc::Channel` dengan closure/trait `emit: impl Fn(AiStreamEvent) + Send + Sync`.
  4. `commands.rs` cukup meneruskan event closure ke `channel.send(ev)`.
- **Test Strategy:**
  - Uji unit tiap protokol (`openai.rs`, `anthropic.rs`, `gemini.rs`) untuk akumulasi `tool_calls`, `reasoning_content`, `cached_tokens`, dan Gemini schema sanitizer.
  - Uji integrasi `turn_runner.rs` memakai `MockWireAdapter` (menguji tool loop, `Ask Before Mutate` pause/reject, `Context Budget Guard` compaction, dan pembatalan `CancellationToken`).
- **Acceptance Criteria:**
  - `providers.rs` `< 450` baris, `commands.rs` `< 650` baris.
  - Nol crate baru; `cargo test --manifest-path src-tauri/Cargo.toml` hijau 100%.

#### Ticket 2B: Ekstraksi `RembugSessionController` dari `RembugTab.svelte`
- **Target Files:**
  - Baru: `src/lib/services/rembugSessionController.ts`
  - Baru: `tests/rembugSessionController.test.ts`
  - Edit: `src/lib/components/rembug/RembugTab.svelte`
- **Langkah Eksekusi:**
  1. Definisikan `RembugTransportPort` (wrapping fungsi `aiChatService.ts`) agar dapat di-stub di Vitest.
  2. Pindahkan `applyStreamEvent`, state manajemen lampiran gambar (`addImageFile`, `attachChartSnapshot`, validasi maks 3 file / 2 MB / total 4 MB), logika filter & ekspansi `/slash` command, kalkulasi rasio konteks & `contextHighWarning`, serta alur `send`, `regenerateLast`, `stop`, dan `resolveMutationBatch` ke `RembugSessionController`.
  3. Hubungkan `RembugTab.svelte` ke snapshot reaktif controller sehingga markup Svelte hanya fokus pada rendering dan event binding.
- **Test Strategy:**
  - Tulis `tests/rembugSessionController.test.ts` menguji seluruh siklus hidup percakapan melalui **interface** `RembugSessionController` dengan fake `RembugTransportPort`.
- **Acceptance Criteria:**
  - `RembugTab.svelte` menyusut dari 1.493 baris ke target `< 750` baris.
  - `npm run check` & `npm test` hijau 100%.

#### Ticket 2C: Unifikasi `SnapshotComposer` (`+page.svelte` + `SnapshotPreviewModal.svelte`)
- **Target Files:**
  - Baru: `src/lib/services/snapshotComposer.ts`
  - Baru: `tests/snapshotComposer.test.ts`
  - Edit: `src/lib/components/SnapshotPreviewModal.svelte`, `src/routes/+page.svelte`
- **Langkah Eksekusi:**
  1. Pindahkan resolusi tema kanvas efektif (`getEffectiveChartThemeConfig`), perakitan `SnapshotMetadata` & `SnapshotOptions` (desktop, mobile 9:16/4:5, clean vs branded), orkestrasi `generateComposite`, ekspor clipboard/download, dan pembangunan caption ke `snapshotComposer.ts`.
  2. Ganti `getActiveSnapshotMetadata`, `getQuickSnapshotOptions`, `handleQuickCopySnapshot`, dan `handleQuickDownloadSnapshot` di `+page.svelte` agar memanggil `snapshotComposer`.
  3. Ganti `buildCurrentSnapshotOptions`, `getEffectiveChartThemeConfig`, dan `generateCurrentComposite` di `SnapshotPreviewModal.svelte` agar memanggil `snapshotComposer`.
- **Test Strategy:**
  - Uji paritas opsi Quick Snapshot vs Preview Modal di `tests/snapshotComposer.test.ts` (tema terpisah App vs Chart Canvas, timezone aktif, mobile auto-crop vs manual transform, clean mode tanpa watermark/profil).
  - Pastikan semua test snapshot lama (`tests/mobileSnapshotShare.test.ts`, `tests/sideBySide*.test.ts`, `tests/snapshotCaptionService.test.ts`) tetap hijau; hapus uji duplikat yang mengetes detail internal lama.
- **Acceptance Criteria:**
  - Nol duplikasi perakitan `SnapshotOptions` antara `+page.svelte` dan `SnapshotPreviewModal.svelte`.
  - `npm run check` & `npm test` hijau 100%.

---

### Wave 3: Pendalaman Subsistem Chart & Settings (Kandidat 5 & 6)

#### Ticket 3A: Putus Pass-Through `TradingPlanLifecycle` di `ChartDrawingController`
- **Target Files:** `src/lib/services/chartDrawingController.ts`, `src/lib/services/tradingPlanLifecycle.ts`, pemanggil di `TradePlanTab.svelte`, `LayersTab.svelte`, `SnapshotPreviewModal.svelte`, `mcpHostAdapter.ts`, `+page.svelte`
- **Langkah Eksekusi:**
  1. Audit seluruh metode plan di `ChartDrawingController` (baris ~2664–2895) dan klasifikasikan mana yang murni forwarding ke `TradingPlanLifecycle`.
  2. Ekspos instance `TradingPlanLifecycle` langsung sebagai dependensi/prop bagi panel `Plan`, `Layers`, `Snapshot`, dan `mcpHostAdapter`, lalu hapus wrapper pass-through dari `ChartDrawingController`.
  3. Pastikan sinkronisasi dua arah saat drawing digeser (`handleDrawingMutated`) tetap memanggil hook `TradingPlanLifecycle` secara internal.
- **Acceptance Criteria:**
  - ~20 metode pass-through terhapus dari `ChartDrawingController`.
  - Seluruh test `tradingPlan*.test.ts` dan `chartDrawingController.test.ts` hijau 100%.

#### Ticket 3B: Ekstraksi `ChartVisualChromeCoordinator` & `ChartViewportScaleCoordinator` dari `ChartSessionController`
- **Target Files:**
  - Baru: `src/lib/services/chartVisualChromeCoordinator.ts`
  - Baru: `src/lib/services/chartViewportScaleCoordinator.ts`
  - Edit: `src/lib/services/chartSessionController.ts`
- **Langkah Eksekusi:**
  1. Ekstrak seluruh logika visual chrome (tema, hollow candle guard, statusline contrast guard, background, watermark, grid, session renderer) ke `ChartVisualChromeCoordinator` dengan **interface** kecil (`applyReactiveChrome`, `syncCellChrome`, `setTheme`, `applyBackground`).
  2. Ekstrak seluruh logika viewport & skala harga (`visibleRange`, `rangePreset`, `barSpacing`, `priceScaleState`, `scalePriceOnly`, `priceScaleCountdown`) ke `ChartViewportScaleCoordinator`.
  3. Pertahankan `WorkspaceChartPort` di `ChartSessionController` 100% kompatibel agar `WorkspaceSession` dan test `unifiedWorkspaceRestore.test.ts` tidak perlu berubah kontraknya.
- **Acceptance Criteria:**
  - `chartSessionController.ts` menyusut >= 1.500 baris.
  - Seluruh test chart, theme, price scale, dan workspace restore hijau 100%.

#### Ticket 3C: Ekstraksi `ThemeEditorController` dari `AppearanceTab.svelte`
- **Target Files:**
  - Baru: `src/lib/services/themeEditorController.ts`
  - Baru: `src/lib/components/settings/ThemePresetGallery.svelte`, `PaletteEditorPanel.svelte`, `CanvasAppearancePanel.svelte`
  - Edit: `src/lib/components/settings/AppearanceTab.svelte`
- **Langkah Eksekusi:**
  1. Ekstrak logika *fork-on-edit*, live preview rollback, dan manajemen `User Theme Preset` ke `themeEditorController.ts` dengan unit test Vitest.
  2. Pecah markup 3.531 baris `AppearanceTab.svelte` menjadi 3 sub-panel presentasi tipis yang mematuhi `DESIGN.md` (`Neo-Quant Tonal Shell`).
- **Acceptance Criteria:**
  - `AppearanceTab.svelte` menyusut signifikan (target `< 900` baris).
  - `npm run check` & `npm test` hijau 100%.

---

## 5. Checklist Eksekusi Cepat untuk Agen IDE Lokal

Salin prompt singkat berikut saat ingin mengeksekusi salah satu Wave di IDE lokal:

> "Baca `docs/plans/2026-12-21-codebase-architecture-deepening-plan.md` dan `AGENTS.md`. Kerjakan **Wave 1 (Ticket 1A dan 1B)** secara berurutan dengan menjaga seluruh pagar `ADR-0003`, `ADR-0031`, `ADR-0034`, dan `ADR-0035`. Jalankan seluruh perintah verifikasi (`npm run check`, `npm test`, `cargo test --manifest-path src-tauri/Cargo.toml`, `cargo check --manifest-path crates/trawangan-mcp/Cargo.toml`) setelah setiap ticket selesai."
