# Rencana Implementasi: Pembenahan Total UI/UX & Arsitektur Settings (`trawangan`)

Tanggal: 2026-12-27  
Referensi Riset: `docs/research/2026-12-27-settings-ui-ux-architecture-overhaul.md`  
Acuan Desain: `DESIGN.md`, `docs/adr/0029-neo-quant-tonal-shell-and-control-primitives.md`, `docs/adr/0003-core-architecture-and-lightweight-guardrails.md`

---

## 1. Tujuan & Definisi Selesai (*Definition of Done*)

1. **Sidebar Tergrup & Tanpa Duplikasi:** 12 tab tersusun dalam 4 grup logis (*Workspace*, *Notifikasi & Ekspor*, *Konektivitas & AI*, *Sistem*); `NotificationsTab` diekstrak dari `GeneralTab`; `Typography` menjadi sub-tab di `Appearance`; nol duplikasi kontrol Snapshot, Watermark, maupun Timeframe.
2. **Settings Search & Deep-Link Instan:** Search bar sticky di atas Sidebar kiri (`/` & `Ctrl+K`), memakai registry pure TypeScript tanpa mematahkan lazy-loading `TAB_LOADERS`, menampilkan badge hitungan per tab + daftar hasil ber-breadcrumb, serta otomatis melompat, scroll, dan memberi pulse highlight ke `[data-setting-id]`.
3. **Upgraded Floating Modal + Live Peek:** Dimensi stabil `min(1040px, 94vw)` × `min(760px, 84vh)`, tanpa footer `"Selesai"` yang redundan, backdrop `rgba(0,0,0,0.45)`, serta tombol **Intip Chart (Live Peek)** di header saat berada di tab `appearance` atau `chart`.
4. **Primitif UI Terpadu & Dekomposisi Monolith:** Seluruh tab memakai primitif tonal ADR-0029 (`SettingsSection`, `SettingRow`, `SettingsSubTabs`, `settings-shared.css`); `AppearanceTab.svelte` (3.500 baris) dipecah menjadi 3 sub-komponen lazy; progressive disclosure diterapkan pada Notifikasi/Relay, Broker, dan About; badge dev `"FASE 3"` di Rembug dihapus.
5. **Verifikasi Hijau:** `npm run check` (Svelte/TS) dan `npm test` (termasuk `tests/settingsModal.test.ts` & `tests/settingsRegistry.test.ts` baru) lulus 100%, tanpa perubahan breaking pada schema `AppSettings`.

---

## 2. Urutan Workstream (Agent-Ready Execution Plan)

### Workstream 1 (WS1) — Declarative Settings Registry & Search Engine
**Target File Baru:**
- `src/lib/settings/settingsRegistry.ts`
- `tests/settingsRegistry.test.ts`

**Detail Implementasi:**
1. Definisikan tipe kanonis:
   - `SettingsGroupId = 'workspace' | 'notifications_export' | 'connectivity_ai' | 'system'`
   - `SettingsTabId = 'general' | 'chart' | 'appearance' | 'notifications' | 'profile' | 'feed' | 'broker' | 'rembug' | 'mcp' | 'system' | 'about' | 'help'`
   - `LegacySettingsTabId = SettingsTabId | 'typography'`
   - `SettingsSearchEntry`: `{ id, tabId, subTabId?, groupId, label: TrText, desc: TrText, keywords: string[] }`
2. Implementasikan `resolveSettingsTarget(input?: LegacySettingsTabId)` agar `'typography'` otomatis di-map ke `{ tabId: 'appearance', subTabId: 'typography' }`.
3. Daftarkan seluruh ~60+ pengaturan dari ke-12 tab ke `SETTINGS_SEARCH_INDEX` lengkap dengan terjemahan `jv`/`id`/`en` dan sinonim pencarian (`cloudflare`, `worker`, `telegram`, `discord`, `font`, `ukuran huruf`, `watermark`, `snapshot`, `mt5`, `ollama`, `mcp`, `grid`, `timeframe`, `rth`, `eth`, `bep`, dll.).
4. Implementasikan `searchSettings(query: string, lang: AppLanguage)` yang:
   - Melakukan tokenisasi case-insensitive (mendukung multi-kata seperti `"cloud telegram"` atau `"font mono"`).
   - Memberi bobot lebih tinggi untuk match di `label` > `keywords` > `desc`, dan mendukung pencarian lintas bahasa (meski UI sedang berbahasa Jawa/Indo, mengetik `"watermark"` atau `"timezone"` tetap cocok).
   - Mengembalikan hasil terurut + peta `tabMatchCounts: Record<SettingsTabId, number>` untuk badge di sidebar.
5. Tulis unit test di `tests/settingsRegistry.test.ts` untuk validasi integritas grup/tab, alias `'typography'`, akurasi ranking pencarian lintas bahasa, dan keunikan `id`.

---

### Workstream 2 (WS2) — Primitif UI Settings Terpadu (ADR-0029)
**Target File Baru:**
- `src/lib/components/settings/primitives/settings-shared.css`
- `src/lib/components/settings/primitives/SettingsSection.svelte`
- `src/lib/components/settings/primitives/SettingRow.svelte`
- `src/lib/components/settings/primitives/SettingsSubTabs.svelte`

**Detail Implementasi:**
1. **`settings-shared.css`:** Sentralisasi kelas utilitas tonal ADR-0029 tanpa border keras (`--bg-panel`, `--bg-elevated`, `--bg-hover`, `--radius-md`/`--radius-sm`), kontrol `.settings-select`, `.settings-input`, `.settings-chip`, `.settings-status-pill`, `.settings-btn`, serta animasi `@keyframes setting-highlight-pulse` untuk target `[data-setting-id].is-highlighted`.
2. **`SettingsSection.svelte`:** Props `{ title, subtitle?, collapsible?, defaultOpen?, badge?, headerActions? }`. Menggunakan surface tonal bersih, tanpa garis tepi kotak-dalam-kotak.
3. **`SettingRow.svelte`:** Props `{ settingId?: string, label: string, description?: string, highlighted?: boolean, stacked?: boolean }`. Otomatis memasang atribut `data-setting-id={settingId}` dan kelas `is-highlighted` ketika cocok dengan `highlightedSettingId` dari context/store Settings.
4. **`SettingsSubTabs.svelte`:** Props `{ items: Array<{ id, label, count?, icon? }>, activeId: string, onSelect: (id: string) => void }`. Konsisten untuk `Appearance`, `Rembug`, dan `Broker`.

---

### Workstream 3 (WS3) — Upgrade Shell `SettingsModal.svelte` (Grouped Nav, Search, Live Peek)
**Target File Modifikasi:**
- `src/lib/components/SettingsModal.svelte`
- `src/lib/components/Header.svelte` & `src/lib/components/header/TopTabBar.svelte` & `src/routes/+page.svelte` (ekspor/gunakan tipe `LegacySettingsTabId` dari `settingsRegistry.ts` agar tidak lagi duplikasi union string di 4 file).

**Detail Implementasi:**
1. **Dimensi & Layout Shell:**
   - Ubah `.settings-modal` menjadi `width: min(1040px, 94vw); height: min(760px, 84vh);` (hapus `min-height: 520px` yang bikin tinggi berubah-ubah).
   - Turunkan `.modal-backdrop` menjadi `background: rgba(0, 0, 0, 0.45);`.
   - Hapus `.modal-footer` (`Selesai`) sepenuhnya; pindahkan info singkat *"Perubahan tersimpan otomatis"* secara halus di header kanan dekat tombol `X` (opsional / ultra-minimal).
2. **Grouped Sidebar (`232px`) + Sticky Search Bar:**
   - Input pencarian di paling atas sidebar dengan ikon `Search`, placeholder `Cari setelan...`, badge hint `/` atau `Ctrl+K`, dan tombol clear `X`.
   - Render 4 grup kategori dari `SETTINGS_GROUPS` dengan *micro-label* (`10px`, uppercase, `letter-spacing: 0.06em`, `var(--text-dim)`).
   - Saat `searchQuery.trim().length > 0`:
     - Tampilkan badge angka jumlah kecocokan di tiap tab yang cocok (tab tanpa hasil tetap terlihat redup agar struktur tidak loncat).
     - Panel kanan menampilkan **Search Results View** (daftar kartu hasil ber-breadcrumb `Grup › Tab › Label`, deskripsi singkat, navigasi `↑`/`↓`/`Enter`).
3. **Keyboard Handling Aman:**
   - Pasang `svelte:window` / listener capture saat `isOpen`:
     - `Ctrl+K` / `Cmd+K` → `preventDefault(); stopPropagation();` lalu fokus input search (tidak membocorkan ke `SymbolSearchModal`).
     - `/` (jika fokus bukan di input/textarea/select) → fokus input search.
     - `Esc` → urutan prioritas: (1) matikan Live Peek jika aktif, (2) kosongkan `searchQuery` jika ada, (3) tutup modal `onClose()`.
4. **Jump, Scroll & Pulse Highlight:**
   - Saat hasil pencarian dipilih (atau saat deep-link `initialSettingId` diberikan): set `activeTab`, `activeSubTab`, kosongkan `searchQuery`, tunggu `ensureTabLoaded(activeTab)` + `tick()`, cari `[data-setting-id="${id}"]`, panggil `scrollIntoView({ behavior: 'smooth', block: 'center' })`, dan set `highlightedSettingId = id` selama `1600ms`.
5. **Mode "Intip Chart" (*Live Peek*):**
   - Tampilkan tombol `Eye` ("Intip Chart") di header modal saat `activeTab === 'appearance' || activeTab === 'chart'`.
   - Saat aktif: backdrop menjadi `background: transparent; pointer-events: none;`, dan `.settings-modal` bergeser rapi ke kanan/sudut dengan ukuran ramping atau opasitas terkontrol (tetap `pointer-events: auto` pada modal agar user bisa terus klik preset tema/slider sambil melihat chart live!).

---

### Workstream 4 (WS4) — Reorganisasi Domain & Eliminasi Duplikasi
**Target File:**
- **Baru:** `src/lib/components/settings/NotificationsTab.svelte`
- **Modifikasi:** `GeneralTab.svelte`, `ProfileTab.svelte`, `ChartTab.svelte`

**Detail Implementasi:**
1. **Ekstrak `NotificationsTab.svelte` dari `GeneralTab.svelte`:**
   - Pindahkan seluruh state, handler, dan UI untuk: Audio Chime, Desktop OS Notifications, Pine Script Indicator Notifications, Telegram Bot, Discord Webhook, dan Cloudflare Worker Cloud Relay 24/7 (`workerDashboardCode`, copy/download `.js`, guide).
   - Terapkan **Progressive Disclosure**: Telegram, Discord, dan Cloud Relay tampil sebagai kartu ringkas dengan *status pill* (`Aktif` / `Belum Dikonfigurasi`) + `ToggleSwitch` + tombol *Konfigurasi*. Form token/secret, tombol test, dan kode Worker hanya mengembang saat aktif atau dibuka.
2. **Rampingkan `GeneralTab.svelte`:**
   - Sisakan hanya: Bahasa, Replay Tutorial, Timezone, Market Sessions & World Clock Cities, Workspace Auto-Save, dan Restore Last Workspace on Startup.
   - Hapus total: seluruh bagian Notifikasi/Cloud Relay, shortcut Tema, seluruh bagian Snapshot, dan Default Timeframe. Target ukuran turun dari 1.524 baris menjadi ~300–400 baris.
3. **Konsolidasi `ProfileTab.svelte` (Single Home Snapshot):**
   - Pindahkan `Folder Penyimpanan Snapshot` + `Quick Folder Presets` dari `GeneralTab` ke bagian *Preferensi Snapshot* di `ProfileTab`.
   - Pertahankan Resolusi (Scale Multiplier), Gaya/Bingkai Branded Frame, *Sertakan Harga Terakhir*, dan *Sertakan Stempel Waktu* sebagai satu-satunya sumber kontrol.
4. **Konsolidasi `ChartTab.svelte`:**
   - Pindahkan `Default Timeframe (Aplikasi & Multi-Chart)` dari `GeneralTab` ke section *Timeframe* di `ChartTab` tepat di atas *Pinned Favorite Timeframes*.
   - Pasang `settingId` pada setiap `SettingRow` agar cocok 1:1 dengan `settingsRegistry.ts`.

---

### Workstream 5 (WS5) — Dekomposisi Monolith `AppearanceTab.svelte` (3.500 Baris)
**Target File:**
- **Modifikasi:** `src/lib/components/settings/AppearanceTab.svelte` (menjadi shell tipis ~120 baris dengan `SettingsSubTabs` + lazy loader internal)
- **Baru:**
  - `src/lib/components/settings/appearance/ThemeGallerySubTab.svelte` (Dual App/Canvas Theme Hub + 37 Preset Gallery + pencarian preset)
  - `src/lib/components/settings/appearance/PaletteStudioSubTab.svelte` (9D Custom Palette Studio + Custom Canvas Background + 3 modal dialog Save/Paste/Rename)
  - `src/lib/components/settings/appearance/TypographySubTab.svelte` (migrasi isi `TypographyTab.svelte` menggunakan primitif ADR-0029)
- **Hapus / Deprekasi:** `src/lib/components/settings/TypographyTab.svelte` (setelah seluruh referensi dialihkan ke `appearance` sub-tab `typography`).
- **Bersihkan Duplikasi:** Hapus toggle *Watermark Simbol Besar* dari `ThemeGallerySubTab` (cukup satu rumah di `ChartTab`, atau ganti jadi tautan deep-link kecil bila diperlukan).

---

### Workstream 6 (WS6) — Migrasi Primitif Tab Lain, Progressive Disclosure & Verifikasi
**Target File:**
- `src/lib/components/settings/BrokerExecutionTab.svelte`: pindahkan *Panduan Lengkap Setup Broker (Step-by-Step)* ke `SettingsSection` collapsible (atau sub-tab `Panduan`), migrasikan CSS ke primitif.
- `src/lib/components/settings/RembugSettingsTab.svelte`: gunakan `SettingsSubTabs` bersama, hapus `<span class="ro-pill">FASE 3</span>`, migrasikan CSS ke primitif.
- `src/lib/components/settings/SystemTab.svelte`: migrasikan `.section-title` & kartu telemetri dari gaya border lama ke primitif tonal ADR-0029.
- `src/lib/components/settings/AboutTab.svelte`: bungkus bagian lisensi/atribusi panjang ke `SettingsSection` collapsible.
- `src/lib/components/settings/FeedTab.svelte`, `McpTab.svelte`, `HelpTab.svelte`: adopsi primitif bersama + pasang `data-setting-id` pada item utama agar 100% terindeks oleh Search.
- `tests/settingsModal.test.ts`: perbarui test integritas tab menjadi 12 tab kanonis + test alias `'typography'` + test `AppSettings` contract untuk seluruh domain termasuk `notifications` & `broker`.

---

## 3. Verifikasi Wajib Sebelum Merge

```bash
# 1. Type check Svelte & TypeScript
npm run check

# 2. Unit & integration tests (termasuk settingsRegistry & settingsModal)
npm test

# 3. Verifikasi bundle & lazy-splitting (pastikan tab tetap terpisah di chunk)
npm run build
```

**Checklist Uji Manual Cepat:**
- [ ] Buka Settings → tekan `/` atau `Ctrl+K` → pastikan fokus masuk ke Search Settings (bukan membuka `SymbolSearchModal`).
- [ ] Cari `"cloudflare"`, `"telegram"`, `"font"`, `"watermark"`, `"mt5"`, `"timeframe"` → klik hasil → tab terbuka, scroll tepat ke baris, dan pulse highlight muncul.
- [ ] Uji tombol **Intip Chart (Live Peek)** di tab `Tampilan` dan `Chart` → ganti preset tema & grid mode sambil melihat chart live tanpa reflow WebGL2.
- [ ] Uji seluruh entry point lama: Header gear icon, TopTabBar update badge (`about`), Rembug `"Atur Profil LLM"` (`rembug`), SymbolSearch `"Atur Feed"` (`feed`), dan `F1` (`help`).
- [ ] Pastikan tinggi modal tetap stabil saat berpindah antar semua 12 tab di tema gelap & terang.
