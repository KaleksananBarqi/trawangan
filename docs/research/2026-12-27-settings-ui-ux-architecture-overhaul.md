# Riset & Architectural Deepening: Pembenahan UI/UX Settings (`trawangan`)

Tanggal: 2026-12-27  
Konteks: Audit menyeluruh terhadap `src/lib/components/SettingsModal.svelte` dan 12 submodul di `src/lib/components/settings/` yang mulai terasa *bloated*, kurang intuitif, terduplikasi lintas tab, dan belum memiliki pencarian pengaturan.

---

## 1. Diagnosis Akar Masalah (Hasil Audit Codebase)

### A. Skala Bloat & Monolith (`15.222` baris di 13 file / `~460 KB`)

| File | Total Baris | Baris `<style>` | Catatan Audit |
| :--- | ---: | ---: | :--- |
| `AppearanceTab.svelte` | 3.500 | 1.378 | **Monolith 100,6 KB**: Dual Theme Hub + 37 Preset Gallery + Studio Palet 9D + Canvas Background + 3 modal internal. |
| `BrokerExecutionTab.svelte` | 1.553 | 543 | Koneksi broker, default protection, dan tutorial step-by-step ditumpuk dalam satu scroll panjang. |
| `GeneralTab.svelte` | 1.524 | 506 | **Junk drawer** berisi 6 domain tak saling berkaitan (Bahasa, Timezone, Notifikasi + Cloud Relay Worker 24/7, shortcut Tema, Snapshot, Timeframe/Workspace). |
| `ProfileTab.svelte` | 1.259 | 693 | Identitas trader, Watermark Anti-Theft, serta duplikasi pengaturan Snapshot. |
| `AboutTab.svelte` | 1.245 | 688 | Spesifikasi engine, updater, dan blok lisensi/atribusi panjang tanpa accordion. |
| `RembugSettingsTab.svelte` | 1.204 | 393 | 3 sub-tab (`profiles`, `personas`, `commands`), masih memajang badge dev internal `"FASE 3"`. |
| `FeedTab.svelte` | 1.048 | 468 | Bursa resmi Vela Native + custom node/proxy. |
| `ChartTab.svelte` | 955 | 267 | Kanvas, Price Scale, Timeline Marks, Vela Properties, Favorite Timeframes, Multi-Chart Sync. |
| `McpTab.svelte` | 799 | 352 | Local MCP bridge & konfigurasi klien eksternal. |
| `TypographyTab.svelte` | 634 | 377 | Hanya 4 kontrol (UI Font, Mono Font, Density, Font Size), tetapi berdiri sendiri sebagai tab terpisah. |
| `HelpTab.svelte` | 562 | 241 | Shortcut keyboard & panduan gestur (`F1`). |
| `SystemTab.svelte` | 475 | 191 | Telemetri WebGL/RAM/Latency & TradingView Browser Bridge. |
| `SettingsModal.svelte` | 464 | 164 | Shell modal `920px`, 12 tab datar di sidebar `210px`, tanpa grup, tanpa search, tinggi tidak stabil. |
| **Total** | **15.222** | **~6.097** | **~40% total kode adalah duplikasi CSS scoped lintas tab.** |

### B. Visual Drift dari `ADR-0029` (Neo-Quant Tonal Shell)
Karena setiap tab mendeklarasikan ulang `.section-group`, `.section-title`, `.setting-row`, `.setting-info`, `.setting-label`, `.setting-desc`, dan `.select-input` di blok `<style>` masing-masing:
- `SystemTab.svelte` masih memakai `.section-title` uppercase + `border: 1px solid var(--border-subtle, #30363d)` gaya lama.
- `TypographyTab.svelte` mencampur `.setting-row` tanpa border (`border: none`) dengan `.setting-box-column` ber-border `1px` tepat di bawahnya.
- `RembugSettingsTab.svelte` memakai `<h3 class="section-title">` dan badge internal `"FASE 3"` yang tidak semestinya muncul di UI produksi.

### C. Fragmentasi Domain & Duplikasi Kontrol Nyata
1. **Duplikasi Snapshot (`GeneralTab` vs `ProfileTab`):**
   - `GeneralTab.svelte:844–955` mengatur Folder Snapshot, Gaya Ekspor, *Sertakan Harga Terakhir*, dan *Sertakan Waktu Analisis*.
   - `ProfileTab.svelte:494–565` mengatur Resolusi Snapshot, Bingkai Branded Frame, *Sertakan Harga Terakhir* (**duplikat**), dan *Sertakan Stempel Waktu Lokal* (**duplikat**).
2. **Duplikasi Watermark Simbol (`AppearanceTab` vs `ChartTab`):**
   - Muncul di `AppearanceTab.svelte:885` dan `ChartTab.svelte:201`.
3. **Fragmentasi Timeframe (`GeneralTab` vs `ChartTab`):**
   - *Default Timeframe* ada di `GeneralTab.svelte:962`, sedangkan *Pinned Favorite Timeframes* ada di `ChartTab.svelte:539`.
4. **Overload `GeneralTab`:**
   - Notifikasi Telegram, Discord Webhook, dan seluruh setup Cloudflare Worker Cloud Relay 24/7 (termasuk preview & download kode `.js`) menghabiskan >450 baris di dalam `GeneralTab`.
5. **Navigasi Datar & Test Tertinggal:**
   - 12 tab berderet datar tanpa grup dan tanpa pencarian untuk 60+ pengaturan.
   - `tests/settingsModal.test.ts` masih memvalidasi 9 tab lama (belum mencakup `broker`, `mcp`, `rembug`).

---

## 2. Keputusan Desain & Arsitektur yang Dikunci

Hasil diskusi & evaluasi trade-off untuk terminal charting WebGL2 (`trawangan`):

### A. Permukaan UI: Upgraded Floating Modal + Live Peek (Bukan Full Tab / Drawer)
- **Mengapa tetap Floating Modal:** Membuka/menutup modal tidak memicu reflow atau resize pada kanvas WebGL2 Vela di belakangnya (patuh `ADR-0003` & `ADR-0004`), sekaligus cukup lebar untuk konten padat seperti Galeri 37 Preset Tema, Studio Palet 9D, dan split-grid Rembug.
- **4 Peningkatan Shell Modal:**
  1. **Dimensi stabil (`Fixed Height`):** `width: min(1040px, 94vw)` dan `height: min(760px, 84vh)` agar ukuran modal tidak melompat-lompat saat berpindah antar tab.
  2. **Tombol "Intip Chart" (*Live Peek*) di Header Modal:** Muncul kontekstual saat berada di tab visual (`appearance` atau `chart`). Saat ditahan (*press-and-hold*) atau di-toggle, backdrop menghilang dan modal mengecil/bergeser transparan ke sudut, memungkinkan trader melihat efek perubahan Tema, Palet 9D, Grid, Opacity, atau Font langsung di kanvas chart live (`ADR-0018`).
  3. **Hapus Footer Redundan:** Karena seluruh pengaturan di `trawangan` bersifat *instant auto-apply*, footer 44px yang hanya berisi tombol `"Selesai"` dihapus untuk memberi ruang napas vertikal lebih luas (tutup via `X`, klik backdrop, atau `Esc`).
  4. **Backdrop Lebih Ringan:** Opasitas diturunkan dari `0.62` menjadi `0.45` tanpa `backdrop-filter: blur()` berat (patuh pagar performa GPU & anti-slop `R-10`).

### B. Taksonomi Baru: 12 Tab dalam 4 Grup Kategori (Single Home per Domain)

| Grup | Tab ID | Label | Cakupan Bersih (Tanpa Duplikasi) |
| :--- | :--- | :--- | :--- |
| **Workspace** | `general` | Umum | Bahasa, Timezone, Market Sessions/World Clock, Auto-Save & Auto-Load Workspace, Replay Tutorial. |
| | `chart` | Chart & Kanvas | Grid Mode, Watermark Simbol (satu-satunya tempat), Volume, Hollow Candles, Opacity, Bar Replay, RTH/ETH, Price Scale Labels, Timeline Marks, **Default + Favorite Timeframes**, Multi-Chart Sync, Vela Properties. |
| | `appearance` | Tampilan | Sub-tab internal: **Tema & Preset** · **Studio Palet 9D** · **Tipografi & Skala** (menggabungkan `TypographyTab`). |
| **Notifikasi & Ekspor** | `notifications` | Notifikasi & Relay | *Tab baru hasil ekstraksi dari GeneralTab*: Audio Chime, Desktop OS, Pine Alert, Telegram Bot, Discord Webhook, Cloudflare Worker Cloud Relay 24/7. |
| | `profile` | Profil & Snapshot | Identitas Trader, Watermark Anti-Theft, dan **satu-satunya rumah** semua setting Snapshot (Folder + Quick Presets, Frame/Style, Scale Multiplier, Last Price, Timestamp). |
| **Konektivitas & AI** | `feed` | Data Feed | Bursa resmi Vela Native & custom node/proxy. |
| | `broker` | Eksekusi Broker | Opt-in Execution Bridge, MT5/Broker setup, proteksi default, panduan setup dalam accordion/sub-tab. |
| | `rembug` | Rembug AI | Profil LLM, Persona, Slash Commands (tanpa badge `"FASE 3"`). |
| | `mcp` | MCP Bridge | Local MCP server, status, dan snippet konfigurasi klien. |
| **Sistem** | `system` | Sistem & Bridge | Telemetri hardware WebGL/RAM/Latency & TradingView Browser Bridge. |
| | `about` | Tentang | Versi, in-app updater, spesifikasi engine, lisensi dalam accordion. |
| | `help` | Bantuan (`F1`) | Shortcut keyboard & panduan gestur Draw-by-Holding. |

*Backward compatibility:* Pemanggilan `initialTab: 'typography'` dari kode lama otomatis di-resolve menjadi `{ tab: 'appearance', subTab: 'typography' }`.

### C. Settings Search Sticky di Atas Sidebar + Declarative Registry (Tetap Lazy-Loaded)
- **Tantangan Arsitektur:** `SettingsModal.svelte` menggunakan `TAB_LOADERS` (dynamic `import()` per tab) agar 460 KB komponen Settings tidak membebani bundle awal (`2026-12-22-performance-lightweight-optimization-plan.md`). Pencarian tidak boleh meng-import komponen Svelte secara eager.
- **Solusi Deep Module (`src/lib/settings/settingsRegistry.ts`):**
  - Katalog metadata murni TypeScript (`~5 KB`, nol import Svelte) yang menjadi *single source of truth* untuk:
    1. Struktur grup & daftar tab sidebar (`SETTINGS_GROUPS`, `SETTINGS_TABS`).
    2. Alias resolver untuk backward compatibility (`resolveSettingsTarget`).
    3. Indeks pencarian seluruh 60+ pengaturan (`SETTINGS_SEARCH_INDEX`) berisi `id`, `tabId`, `subTabId?`, `label` (`jv`/`id`/`en`), `desc` (`jv`/`id`/`en`), dan `keywords` lintas bahasa.
    4. Mesin pencari deterministik `searchSettings(query, lang)` (<1ms, token & prefix scoring).
- **UX Search Bar:**
  - Sticky di paling atas Sidebar kiri (`width: 232px`), dengan shortcut `/` dan `Ctrl+K` (saat modal terbuka, `SettingsModal` mencegat `Ctrl+K` dengan `preventDefault()` + `stopPropagation()` agar tidak memicu `SymbolSearchModal` global di `+page.svelte`).
  - **Dual Feedback:** Saat mengetik, sidebar menampilkan **badge jumlah kecocokan** per tab, dan panel kanan menampilkan **Search Results View** ber-breadcrumb (`Notifikasi & Relay › Bot Telegram`) dengan navigasi keyboard `↑`/`↓`/`Enter`/`Esc`.
  - **Scroll & Pulse Highlight:** Memilih hasil pencarian langsung membuka `tabId` (+ `subTabId`), menunggu lazy mount selesai, lalu memanggil `scrollIntoView({ behavior: 'smooth', block: 'center' })` + efek highlight 1,5 detik pada elemen `[data-setting-id="..."]`.

### D. Primitif UI Settings & Pemecahan Monolith
- **Primitif Bersama (`src/lib/components/settings/primitives/`):**
  - `SettingsSection.svelte` (header, deskripsi, aksi kanan, opsi `collapsible` accordion).
  - `SettingRow.svelte` (otomatis memasang `data-setting-id`, dukungan state highlight dari Search, layout tonal ADR-0029 tanpa border).
  - `SettingsSubTabs.svelte` (bar sub-tab segmented seragam untuk `Appearance`, `Rembug`, `Broker`).
  - `settings-shared.css` (satu sumber gaya untuk `.select-input`, `.mode-chip`, `.status-banner`, tombol aksi — memangkas ribuan baris CSS duplikat).
- **Pecah `AppearanceTab.svelte` (3.500 baris):** Menjadi shell tipis dengan `SettingsSubTabs` yang me-lazy-load 3 sub-komponen: `ThemeGallerySubTab.svelte`, `PaletteStudioSubTab.svelte`, dan `TypographySubTab.svelte`.
- **Progressive Disclosure:** Kartu konfigurasi berat (Telegram, Discord, Cloudflare Worker Cloud Relay 24/7, Broker Step-by-Step Guide, daftar lisensi About) tampil ringkas dengan *status pill* dan baru mengembang saat dibutuhkan.

---

## 3. Risiko & Guardrail Teknis

1. **Bentrok Shortcut `Ctrl+K` & `Esc`:** `+page.svelte` mengikat `Ctrl+K` ke `SymbolSearchModal` dan `Esc` ke penutupan modal. Listener keyboard di `SettingsModal` harus berjalan di fase capture atau menghentikan propagasi saat `isOpen === true`:
   - `Ctrl+K` / `/` → fokus input search (kecuali fokus sedang di dalam `<input>` / `<textarea>` / `<select>` untuk `/`).
   - `Esc` saat query search tidak kosong → kosongkan query dulu; `Esc` saat query kosong (atau saat Live Peek aktif) → matikan Live Peek atau tutup modal.
2. **Keamanan Lazy Mount pada Deep-Link Highlight:** Karena tab di-load secara async lewat `loadLazyComponent`, mekanisme scroll-to-setting wajib menunggu `tick()` setelah `loadedTabs[activeTab]` tersedia (dengan `requestAnimationFrame` fallback singkat) sebelum mencari `[data-setting-id="..."]`.
3. **Zero Regression pada Persistensi `AppSettings`:** Pemindahan posisi kontrol antar tab **tidak mengubah schema `AppSettings` maupun SQLite persistence** — seluruh key tetap 100% identik, sehingga data user lama langsung kompatibel tanpa migrasi DB.
