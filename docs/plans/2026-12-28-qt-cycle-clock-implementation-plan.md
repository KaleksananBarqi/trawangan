# Implementation Plan: QT Cycle Clock di `MarketSessionsPill`

- **Tanggal:** 2026-12-28
- **Referensi Domain & Arsitektur:**
  - `GLOSSARY.md` (`QT Cycle Clock`, `Exchange Session Hours`, `Neo-Quant Tonal Shell`, `Arekan Localization Engine`)
  - `docs/adr/0040-qt-cycle-clock-and-market-sessions-integration.md`
  - `DESIGN.md` (Neo-Quant Tonal Shell / ADR-0029, WCAG 2.1 AA, Typography Scale, Dual-Theme 37 presets)
  - Rumus acuan 1:1: `src/lib/data/indicatorPresets.ts` (`quarterly-theory-smc`, baris 1539–1630)

---

## Ringkasan Ruang Lingkup

Menggabungkan **QT Cycle Clock** (7 lapis siklus fraktal Quarterly Theory + seluruh milestone `True Opens`, `Best NY 90m`, `Macro Windows`, dan `ICT Silver Bullet`) ke dalam `MarketSessionsPill.svelte` di `StatusBar.svelte` secara *stateless / time-only*.

### Keputusan Kunci yang Dikunci
1. **Rumah & Saklar:** Menyatu di `MarketSessionsPill`, default **ON** (`showQuarterlyTheory: true`), dapat dimatikan lewat **Settings → General → Market Sessions** maupun tombol toggle cepat di footer popover.
2. **7 Lapis Penuh (1:1 dengan `QuarterlyTheory.pine`):** `Yearly`, `Quarterly`, `Monthly`, `Weekly`, `Daily`, `90m`, `Micro (22.5m)`. Label sederhana `Q1–Q4` / `Fri` / `Weekend`.
3. **Semua Milestone Aktif di Bawah 1 Saklar:**
   - **True Opens (NY):** `True Year Open` (Senin pertama April `00:00 NY`), `True Month Open` (Senin penuh ke-2 `00:00 NY`), `True Week Open` (Senin `18:00 NY`), `True Day Open` (`00:00 NY`), `True Asia Open` (`19:30 NY`), `True London Open` (`01:30 NY`), `True NY Open` (`07:30 NY`), `True Afternoon Open` (`13:30 NY`).
   - **Windows Aktif (NY):** `Best NY 90m` (`09:00–10:30 NY`), `Macro 1` (`09:45–10:15 NY`), `Macro 2` (`10:45–11:15 NY`), `Macro 3` (`11:45–12:15 NY`), `Silver Bullet London` (`03:00–04:00 NY`), `Silver Bullet NY AM` (`10:00–11:00 NY`), `Silver Bullet NY PM` (`14:00–15:00 NY`).
4. **Kalender QT NY:** Hari trading QT dimulai `18:00 NY`. Hari Jumat berstatus `Friday (Non-Q)` di baris Weekly (Daily/90m/Micro tetap berjalan). Sabtu–Minggu sebelum `18:00 NY` berstatus `Weekend` dengan countdown ke pembukaan `Weekly Q1` / `Daily Q1 Asia` (Minggu `18:00 NY`).
5. **General-Purpose & Visual Parity:** Tanpa preset `smc-prompt-cli`, tanpa pelabelan kaku AMDX/XAMD, tanpa notifikasi toast/audio. Warna `Q1–Q4` & `Non-Q` memakai palet **Okabe-Ito** identik dengan `quarterly-theory-smc`, seluruh permukaan/radius/tipografi mematuhi `DESIGN.md` (Neo-Quant Tonal Shell).

---

## Workstream 1 — Pure Time Engine: `src/lib/services/quarterlyTheoryService.ts`

Buat modul murni (stateless, zero DOM/store dependency, 100% unit-testable) yang memanfaatkan helper zona waktu DST-aware dari `worldClockService.ts` (`America/New_York`).

### 1.1 Konstanta Palet Okabe-Ito (Sinkron dengan `indicatorPresets.ts:1539-1544`)
```ts
export const QT_QUARTER_COLORS = {
  1: '#0072B2', // Q1 — Biru
  2: '#E69F00', // Q2 — Amber
  3: '#56B4E9', // Q3 — Cyan
  4: '#CC79A7', // Q4 — Magenta
  0: '#9CA3AF', // Non-Q (Friday / Weekend)
} as const;
```

### 1.2 Tipe Data Utama
```ts
export type QtQuarterNumber = 0 | 1 | 2 | 3 | 4;
export type QtLayerId = 'yearly' | 'quarterly' | 'monthly' | 'weekly' | 'daily' | '90m' | 'micro';
export type QtDailySessionName = 'Asia' | 'London' | 'NY AM' | 'NY PM';
export type QtMilestoneKind = 'quarter_shift' | 'true_open' | 'macro' | 'silver_bullet' | 'best_ny_90m';

export interface QtLayerState {
  id: QtLayerId;
  label: string;                // 'Yearly' | 'Quarterly' | 'Monthly' | 'Weekly' | 'Daily' | '90m' | 'Micro'
  quarter: QtQuarterNumber;     // 1..4 atau 0 (Friday / Weekend)
  badgeText: string;            // 'Q1'..'Q4' | 'Fri' | 'Wknd'
  subLabel?: string;            // mis. 'Asia' | 'London' | 'NY AM' | 'NY PM' untuk Daily, atau 'Non-Q' untuk Fri
  accentColor: string;          // QT_QUARTER_COLORS[quarter]
  progressRatio: number;        // 0..1
  remainingSeconds: number;     // detik tersisa hingga transisi berikutnya pada layer ini
  remainingText: string;        // format ringkas (mis. '18m', '1h 12m', '2d 4h')
}

export interface QtActiveWindow {
  id: string;
  kind: 'macro' | 'silver_bullet' | 'best_ny_90m';
  shortLabel: string;           // 'MACRO' | 'SB LDN' | 'SB NY AM' | 'SB NY PM' | 'BEST 90m'
  label: string;                // 'Macro Window 1 (09:45–10:15 NY)'
  remainingMinutes: number;
  countdownText: string;        // '12m'
}

export interface QtUpcomingMilestone {
  id: string;
  kind: QtMilestoneKind;
  title: string;                // 'True NY Open', 'Macro Window 1', 'Silver Bullet NY AM', 'Daily Q3 (NY AM)', dll.
  nyTimeText: string;           // '07:30 NY' atau 'Sun 18:00 NY'
  refTimeText: string;          // waktu dalam referenceTz user, mis. '19:30 WIB'
  minutesUntil: number;
  countdownText: string;        // '42m', '2h 15m', '1d 4h'
}

export interface QtDailySegment24h {
  quarter: 1 | 2 | 3 | 4;
  label: QtDailySessionName;
  shortCode: string;            // 'Q1'..'Q4'
  accentColor: string;
  segments: Array<{ startPct: number; endPct: number }>; // wrap-around 00:00 di referenceTz
  isActive: boolean;
}

export interface QtTimelineMarker24h {
  id: string;
  kind: 'true_open' | 'macro' | 'silver_bullet';
  label: string;
  pct: number;                  // posisi % pada sumbu 24 jam referenceTz
  endPct?: number;              // diisi untuk window berdurasi (macro / silver_bullet)
}

export interface QuarterlyTheorySummary {
  isWeekend: boolean;
  isFridayNonQ: boolean;
  nyClockText: string;          // 'HH:mm:ss'
  nyTzCode: string;             // 'EST' | 'EDT'
  referenceTzLabel: string;     // 'WIB' | 'UTC' | ...
  nowCursorPct: number;
  layers: QtLayerState[];       // 7 lapis terurut: yearly -> micro
  activeDaily: QtLayerState;
  active90m: QtLayerState;
  activeMicro: QtLayerState;
  activeWindows: QtActiveWindow[];
  pillText: string;             // mis. 'Q2 LDN · 90m Q3 · 18m' | 'MACRO · 12m' | 'QT Weekend · 1d 4h'
  pillAccentColor: string;
  nextTransitionSummary: string;// hero subtitle untuk popover
  dailySegments24h: QtDailySegment24h[];
  timelineMarkers24h: QtTimelineMarker24h[];
  upcomingMilestones: QtUpcomingMilestone[]; // 5 item terdekat terurut kronologis
}
```

### 1.3 Paritas Rumus 7 Lapis (Wajib 1:1 dengan `QuarterlyTheory.pine`)
- Semua kalkulasi memakai `America/New_York` DST-aware via `Intl.DateTimeFormat`.
- **Trading Day Shift (`18:00 NY`):**
  - `nySecOfDay = nyHour * 3600 + nyMin * 60 + nySec`
  - Jika `nyHour >= 18`, tanggal trading bergeser maju +1 hari (`tShifted`), sehingga Minggu `18:00 NY` langsung masuk `Senin` (`monIdx = 0` → `Weekly Q1`, `Daily Q1 Asia`).
  - **Weekend Detection:** Jumat `>= 18:00 NY`, seluruh hari Sabtu, dan Minggu `< 18:00 NY` berstatus `isWeekend = true`. Pada kondisi ini `upcomingMilestones[0]` adalah pembukaan `Weekly Q1 / Asia Q1 (Sun 18:00 NY)`.
- **7 Lapisan Saat Hari Trading Aktif:**
  1. **Yearly:** `qYear = Math.floor((wMonth - 1) / 3) + 1` (memakai bulan hari Kamis `tThu` dari minggu trading berjalan, persis `indicatorPresets.ts:1568-1576`).
  2. **Quarterly:** `qQuart = ((wMonth - 1) % 3) + 1` (`1..3`, bulan ke-1..3 dalam kuartal tahunan).
  3. **Monthly:** `qMonth = Math.min(Math.floor((monDom - 1) / 7) + 1, 4)` (memakai tanggal hari Senin `tMon`, persis `indicatorPresets.ts:1582`).
  4. **Weekly:** `monIdx <= 3 ? monIdx + 1 : 0` (`Senin=Q1`, `Selasa=Q2`, `Rabu=Q3`, `Kamis=Q4`, `Jumat=0 / Fri (Non-Q)`).
  5. **Daily:** `qtSecOfDay = (nySecOfDay - 18 * 3600 + 86400) % 86400`, `qDay = Math.floor(qtSecOfDay / 21600) + 1` (`Q1 Asia 18:00–00:00`, `Q2 London 00:00–06:00`, `Q3 NY AM 06:00–12:00`, `Q4 NY PM 12:00–18:00`).
  6. **90m:** `secInSession = qtSecOfDay % 21600`, `q90m = Math.floor(secInSession / 5400) + 1`.
  7. **Micro (22.5m):** `secIn90m = secInSession % 5400`, `qMicro = Math.floor(secIn90m / 1350) + 1`.
- **Prioritas `pillText` (Saat `showQuarterlyTheory === true`):**
  1. Jika `isWeekend`: `QT Wknd · Q1 in <countdown>`
  2. Jika ada `Macro Window` aktif: `MACRO · <Q_daily> · <countdown>` (mis. `MACRO · Q3 NY · 12m`)
  3. Jika ada `Silver Bullet` aktif: `SB <LDN|NY AM|NY PM> · <countdown>`
  4. Default hari trading: `<Q_daily> <ASIA|LDN|NY AM|NY PM> · 90m Q<n> · <countdown_90m>` (mis. `Q2 LDN · 90m Q3 · 18m`).

---

## Workstream 2 — Settings Persistence & Registry Wiring

1. **`src/lib/types/market.ts`:** Tambah properti opsional pada `AppSettings`:
   ```ts
   showQuarterlyTheory?: boolean;
   ```
2. **`src/lib/constants/defaults.ts`:**
   - Di `DEFAULT_APP_SETTINGS`: `showQuarterlyTheory: true`
   - Di fungsi normalisasi/hidrasi settings (`saved.showQuarterlyTheory ?? DEFAULT_APP_SETTINGS.showQuarterlyTheory ?? true`).
3. **`src/lib/components/settings/GeneralTab.svelte`:**
   - Di dalam `SettingRow` `general.world-clocks` (atau tepat di bawahnya sebagai `SettingRow` `general.quarterly-theory` di dalam `SettingsSection` yang sama, mengikuti primitif `ToggleSwitch` ADR-0029):
     - Label (`Arekan Localization Engine`): `Quarterly Theory (QT) Cycle Clock`
     - Deskripsi: menjelaskan integrasi 7 lapis siklus QT + True Opens/Macro/Silver Bullet di `MarketSessionsPill` dan perilaku fallback ke Exchange Hours saat dimatikan.
     - Disabled/disembunyikan secara rapi atau tetap tampil dengan catatan saat `showWorldClocks === false`.
4. **`src/lib/settings/settingsRegistry.ts`:**
   - Daftarkan entri baru `id: 'general.quarterly-theory'` dengan kata kunci pencarian (`quarterly`, `qt`, `true open`, `macro`, `silver bullet`, `siklus`, `sesi`) agar langsung ditemukan dari kotak pencarian Settings.
5. **`src/routes/+page.svelte` & `src/lib/components/StatusBar.svelte`:**
   - Oper `showQuarterlyTheory={settings?.showQuarterlyTheory !== false}` dan callback `onToggleQuarterlyTheory={(next) => handleUpdateSettings({ showQuarterlyTheory: next })}` ke `<MarketSessionsPill />`.

---

## Workstream 3 — UI/UX Upgrade di `MarketSessionsPill.svelte` (Patuh `DESIGN.md`)

Seluruh styling mematuhi **Neo-Quant Tonal Shell (`DESIGN.md` / ADR-0029)**:
- Permukaan tonal (`--bg-panel`, `--bg-elevated`, `--bg-hover`, `--bg-active`) tanpa border `1px` kotak-dalam-kotak di tiap baris.
- Radius: `var(--radius-sm, 5px)` untuk pill/tab/baris, `var(--radius-lg, 8px)` untuk hover card & popover.
- Tipografi: `--font-ui` untuk label, `--font-code` + `.mono-nums` untuk semua jam/countdown/persentase; hindari `#737373` untuk teks informatif `<18px` (gunakan `--text-muted` atau minimal `#808080`/`#8A8A8A` demi WCAG 2.1 AA di 37 tema gelap & terang).
- Fokus keyboard `:focus-visible` memakai `1.5px solid var(--border-focus)`.

### 3.1 Footer Pill (`StatusBar`, `height: 20px`)
- Saat `showQuarterlyTheory === true`:
  - `mini-track` menampilkan segmen 24 jam **QT Daily (`Q1–Q4` Okabe-Ito)** + kursor putih `nowCursorPct`.
  - `pill-label` menampilkan `qtSummary.pillText` (format QT-first).
- Saat `showQuarterlyTheory === false`:
  - 100% identik dengan perilaku Exchange Hours sebelumnya (`summary.featuredSession` + `summary.featuredPillText`).

### 3.2 Hover Card (`timeline-hover-card`, `width: 356px`)
- Saat `showQuarterlyTheory === true`:
  - Tambahkan **1 baris strip QT 24 jam** di paling atas (di atas baris New York / London / Tokyo) dengan 4 segmen warna Okabe-Ito (`Q1`, `Q2`, `Q3`, `Q4`), penanda tipis `True Opens` & highlight `Macro/SB`, serta 1 garis vertikal `nowCursorPct` yang menembus strip QT dan seluruh baris bursa secara serempak.
  - Sisi kanan baris QT menampilkan label ringkas kuartal berjalan (mis. `Q2 LDN`).
- Saat `showQuarterlyTheory === false`:
  - Hanya menampilkan baris bursa seperti saat ini.

### 3.3 Popover Detail (`sessions-popover`, `width: 360px`)
- **Header Popover:**
  - Judul + **Segmented Control** `[QT Cycles | Exchanges]` saat `showQuarterlyTheory === true` (default terbuka di `QT Cycles`). Saat `showQuarterlyTheory === false`, segmented control disembunyikan dan langsung menampilkan tampilan `Exchanges`.
  - Baris jam live (`mono-nums`): `Local HH:mm:ss · NY HH:mm:ss (EST/EDT) · UTC HH:mm:ss`.
- **Tab `QT Cycles` (3 blok tonal padat, `gap: 6px`, tanpa border box-in-box):**
  1. **Now & Next Hero Card (`--bg-elevated`):**
     - Kiri: dot warna Okabe-Ito + fase aktif (`Daily Q2 London · 90m Q3 · Micro Q2`, atau status `Weekend` saat libur).
     - Kanan: badge window aktif bila ada (`MACRO`, `SB NY AM`, `BEST 90m`) dengan warna aksen terkendali.
     - Baris bawah: `Next: <milestone terdekat>` + countdown live (`mono-nums`).
  2. **7-Layer Fractal Stack:**
     - Daftar 7 baris rapat (`Yearly`, `Quarterly`, `Monthly`, `Weekly`, `Daily`, `90m`, `Micro 22.5m`) dengan:
       - Nama layer (`--font-ui`, `10.5px`)
       - Pill kuartal (`Q1`..`Q4` atau `Fri`/`Wknd`) beraksen Okabe-Ito (tint latar + kontras teks aman di dark & light mode)
       - Progress bar horizontal tipis (`height: 3px`)
       - Sisa waktu transisi (`remainingText`, `mono-nums`, rata kanan)
  3. **Upcoming ("Nanti Apa"):**
     - Daftar 4–5 event kronologis terdekat (`True Opens`, `Quarter Shifts`, `Macro Windows`, `Silver Bullet`) lengkap dengan badge kategori singkat, jam dalam `settings.timezone` user, jam `NY`, dan countdown live.
- **Tab `Exchanges`:**
  - Tetap mempertahankan daftar sesi bursa (`New York`, `London`, `Tokyo`, dll.) beserta status `OPEN/CLOSED`, countdown, dan progress bar yang sudah ada.
- **Footer Popover:**
  - Baris aksi ringkas: tombol toggle cepat `QT Cycles: ON/OFF` (`onToggleQuarterlyTheory`) + tombol `Hide from footer` yang sudah ada.

---

## Workstream 4 — Pengujian & Verifikasi (CI Parity)

1. **Unit Test Baru (`tests/quarterlyTheoryService.test.ts`):**
   - Verifikasi paritas 7 lapis terhadap `QuarterlyTheory.pine` pada:
     - Winter (`EST = UTC-5`, Desember) dan Summer (`EDT = UTC-4`, Juli) — memastikan DST otomatis tepat tanpa pergeseran 1 jam.
     - Batas transisi `17:59:59 NY` → `18:00:00 NY` (pergantian hari trading QT).
     - Minggu `17:59 NY` (`isWeekend: true`, countdown `1m` ke `Weekly Q1`) → Minggu `18:00 NY` (`Weekly Q1`, `Daily Q1 Asia`, `90m Q1`, `Micro Q1`).
     - Hari Jumat (`Weekly = 0 / Fri`, `isFridayNonQ: true`, Daily/90m/Micro tetap aktif) → Jumat `18:00 NY` (`isWeekend: true`).
     - Deteksi `Macro Windows` (`09:45–10:15`, `10:45–11:15`, `11:45–12:15 NY`), `Best NY 90m` (`09:00–10:30 NY`), dan 3 jendela `ICT Silver Bullet` (`03:00–04:00`, `10:00–11:00`, `14:00–15:00 NY`).
     - Wrap-around `dailySegments24h` untuk `referenceTz = 'Asia/Jakarta'` (WIB) dan `'UTC'`.
2. **Component / Integration Test (`tests/marketSessionsPill.test.ts` atau perluasan test existing):**
   - Pill menampilkan teks QT-first saat `showQuarterlyTheory = true` dan kembali ke Exchange Hours saat `showQuarterlyTheory = false`.
   - Hover card menampilkan strip QT 24 jam + baris bursa saat QT aktif.
   - Popover menampilkan tab `QT Cycles` (7 lapis + Upcoming) & `Exchanges`, serta toggle cepat di footer memanggil `onToggleQuarterlyTheory`.
3. **Verifikasi Build & Lint:**
   - `npm test`
   - `npm run check`
   - `npx tsc --noEmit`
