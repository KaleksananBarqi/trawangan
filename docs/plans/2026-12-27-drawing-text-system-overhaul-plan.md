# Rencana Implementasi: Pembenahan Total Sistem Teks Drawing & Text Editor (`@luxalgo/vela@0.8.3`)

- **Tanggal:** 2026-12-27
- **Referensi Riset:** `docs/research/2026-12-27-drawing-text-system-overhaul.md`
- **Panduan Desain Acuan:** `DESIGN.md` (Signature Cyber-Monochrome + Neo-Quant Tonal Shell `ADR-0029`, `Dial: ENERGY 2 / RHYTHM 1 / MOTION 1`)
- **ADR Terkait:** `docs/adr/0038-unified-drawing-typography-contract.md`
- **Arah Terpilih:** **Opsi 3** (Penyatuan UI 1-Pintu tanpa duplikasi + Patch Terkelola & Teruji pada Renderer Teks `@luxalgo/vela@0.8.3`)

---

## 1. Tujuan & Definisi Selesai (*Definition of Done*)

1. **Satu pintu kontrol teks (*Zero Duplication*):** User hanya melihat satu tombol `T` (di floating toolbar dekat objek) untuk mengetik label dan mengatur ukuran/gaya teks. Panel `Label...` (`transform: scale(0.8)`) milik `.vela-dpop` dan tombol `T Teks` duplikat di `.selected-drawing-bar` pojok kanan atas dipensiunkan total.
2. **Satu jiwa visual `trawangan` (`DESIGN.md` & `ADR-0029`):** Floating toolbar `.vela-dpop` dan `DrawingTextPopover` v2 berbagi token tonal matte yang identik (`--bg-panel`, `--bg-elevated`, `--bg-darkest`, `--brand-primary`, `--on-brand-primary`), tanpa efek *box-in-box* (tidak ada border `1px` berisik di setiap tombol/chip), memakai `ToggleSwitch.svelte` resmi untuk toggle biner, `.mono-nums` (`JetBrains Mono` `tabular-nums`) untuk semua angka, dan lolos kontras WCAG AA di seluruh 37 preset (termasuk tema terang *Warta Abang* `#EAEAE5`).
3. **Alur secepat TradingView di seluruh objek ber-teks** (`box`/rectangle, `hline`, `vline`, `hray`, `trendline`, `ray`, `extendedline`, `arrow`, `rotatedrect`, `circle`, `ellipse`, `triangle`, `parallelchannel`, `text`, `callout`, `comment`, `note`, `pricenote`, `pricelabel`, `signpost`):
   - Klik ikon `T` pada floating toolbar di dekat objek: membuka `DrawingTextPopover` v2 tepat menempel di bawah (atau atas bila mentok) floating toolbar.
   - **Double-click** objek ber-teks apa pun (atau tekan `F2` saat objek terpilih): langsung membuka `DrawingTextPopover` v2 yang sama dengan fokus langsung di kotak teks.
4. **Rendering kanvas presisi & rapi di semua objek:**
   - Ukuran font eksak **8-48px** benar-benar dirender sesuai angka piksel (bukan dibulatkan kasar ke 5 tangga `10/12/14/18/28`).
   - **Rectangle (`box`):** Alignment **3x3** nyata (`left/center/right` x `top/center/bottom`) dengan padding tepi rapi serta *word-wrap* dan *clipping* agar teks tidak luber keluar kotak.
   - **Horizontal Line (`hline`) & `hray`:** Posisi horizontal mengacu ke **lebar viewport pane** (`left` / `center` / `right`), sehingga label tidak pernah hilang saat chart di-pan, serta vertikal (`top` di atas garis / `center` di garis / `bottom` di bawah garis).
   - **Trendline / Ray / Extended Line / Arrow:** Posisi `left` (pangkal), `center` (tengah), `right` (ujung) dan `top` / `center` / `bottom` terhadap garis.
   - **Text Background Pill opsional:** Label pada `text`, `hline`, `trendline`, maupun `box` bisa diberi *pill* latar belakang teks sendiri tanpa merusak *fill* transparan milik shape `box`.
5. **Drawer Layers (`LayersTab.svelte`) sinkron:** Preview teks membaca `drawing.text?.value || drawing.text?.content` untuk semua tipe drawing ber-teks.
6. **Nol regresi & patuh guardrail:** `npm run check:vela-patch`, `npm test`, `npm run check`, `npx tsc --noEmit`, `capture_chart_snapshot`, Template Drawing, SQLite persistence, MCP/Rembug (`add_chart_drawings` / `update_chart_drawing`), serta **nol karakter em dash (U+2014)** di seluruh teks UI (`R-02`).

---

## 2. Spesifikasi UI & UX (Selaras `DESIGN.md` & `ADR-0029`)

> `Reading this as: desktop financial charting cockpit module for sovereign technical analysts, in trawangan Signature Neo-Quant Tonal Shell style (ADR-0029), dial ENERGY 2 / RHYTHM 1 / MOTION 1.`

### 2.1. Peta Alur Interaksi Pengguna (*User Flow*)

1. **Saat objek gambar dipilih (1 klik pada Rectangle, Line, atau Object):**
   - Muncul **1 floating toolbar (`.vela-dpop` bertema `trawangan`)** tepat di atas objek terpilih (gap `10px`, otomatis flip ke bawah jika dekat header).
   - Susunan kontrol di floating toolbar:
     `[Grip Drag] [Stroke Color] [Line Width] [Line Style] [Shape Fill] | [T (Trawangan Text Btn)] | [Lock] [Delete] [More]`
   - Di pojok kanan atas, `.selected-drawing-bar` **tidak lagi menampilkan tombol `T Teks`**. Hanya menampilkan aksi non-teks khas `trawangan`: `[Nama Tool] | [Template] | [Alert (khusus trendline)]`.
   - Indikator visual pada tombol `T` di floating bar:
     - Idle (belum ada teks): ikon `Type` warna `--text-muted`, hover `--bg-hover` + `--text-main`.
     - Sudah memiliki isi teks: muncul titik indikator mikro `4px` warna `--brand-primary` di sudut kanan atas ikon `T` (tanpa glow/animasi berdenyut, patuh `MOTION 1`).
     - Aktif (editor terbuka): latar `color-mix(in srgb, var(--brand-primary) 16%, var(--bg-elevated))` + ikon `--brand-primary`.
2. **Saat membuka Editor Teks (klik tombol `T`, double-click objek, atau tekan `F2` saat objek terpilih):**
   - Membuka **satu** `DrawingTextPopover.svelte` v2 tepat di bawah `.vela-dpop` (jarak `6px`, auto-clamp terhadap batas `.chart-wrapper` dan otomatis flip ke atas `.vela-dpop` bila ruang bawah sempit).
   - Fokus otomatis masuk ke textarea `Isi Teks` dengan kursor di akhir teks agar user bisa langsung mengetik tanpa klik kedua.
   - Setiap ketikan dan klik kontrol langsung memperbarui kanvas secara *live* (0 delay, tanpa tombol "Apply" yang memperlambat alur).
3. **Pintasan Keyboard (Bebas Konflik dengan Shortcut Eksisting):**
   - `F2` (saat drawing terpilih & tidak sedang mengetik di input lain): buka/fokus `DrawingTextPopover` v2. *(Catatan: `Alt+T` tetap milik collapse `DrawingToolbar` kiri sesuai `DESIGN.md`.)*
   - `Enter` di dalam textarea: baris baru (`\n`).
   - `Ctrl+Enter` / `Cmd+Enter`: simpan & tutup editor (mengembalikan fokus ke kanvas).
   - `Esc`: tutup editor (perubahan tetap tersimpan karena *live-synced*, atau undo lewat `Ctrl+Z` standar).
   - `ArrowLeft` / `ArrowRight` pada grup segmented (Ukuran / Alignment): navigasi cepat via keyboard.

### 2.2. Anatomi & Wireframe `DrawingTextPopover.svelte` v2

Lebar tetap `288px`, padding `10px`, `display: flex; flex-direction: column; gap: 10px;` di atas permukaan **Level 2 Popover (`DESIGN.md`)**.

```text
+--------------------------------------------------+
| [T] Teks · Rectangle                   [Esc] [x] |  <- Header tonal, border-bottom --border-subtle
+--------------------------------------------------+
| +----------------------------------------------+ |
| | Tulis label... (auto-focus, 2-4 baris)       | |  <- Surface --bg-darkest, radius 6px, focus pink
| +----------------------------------------------+ |
|                                                  |
| UKURAN                               [-] [14] [+] |  <- Label --text-muted, stepper .mono-nums (8-48px)
| [ 10 ] [ 12 ] [ 14 ] [ 16 ] [ 18 ] [ 24 ] [ 32 ] |  <- 7 chip 1 baris, tonal --bg-elevated, aktif pink
|                                                  |
| GAYA & WARNA                                     |
| [ B ]  [ I ]              [Warna  [##] #F7F7F7]  |  <- Toggle B/I + swatch warna + kode hex .mono-nums
|                                                  |
| POSISI TEKS  (hanya tampil untuk tipe alignment) |
| Horizontal   [ Kiri  | Tengah | Kanan ]          |  <- Segmented bar --bg-darkest, aktif --bg-elevated
| Vertikal     [ Atas  | Tengah | Bawah ]          |     + garis aksen bawah/kiri --brand-primary
|                                                  |
| Latar Label (Pill)                     (  o )    |  <- ToggleSwitch.svelte resmi (36x20px, ADR-0029)
|   (jika aktif:)                                  |
|   [##]  [========o----]  75%   Border [##] [1px] |  <- 1 baris rapi, warna/opasitas/border pill teks
+--------------------------------------------------+
| [Ctrl+Enter] Selesai · Live di kanvas            |  <- Footer hint mikro (min #8A8A8A, WCAG AA)
+--------------------------------------------------+
```

### 2.3. Kontrak Token Desain (`DESIGN.md` Strict Compliance)

| Elemen | Token CSS (`theme.css`) | Spesifikasi Visual & Rasio Kontras |
| :--- | :--- | :--- |
| **Shell `.vela-dpop` (disinkronkan)** | `--bg-panel` (`#171717`), `--border-medium` (`#2C2C2C`), `--radius-lg` (`8px`) | `box-shadow: 0 8px 24px rgba(0, 0, 0, 0.6)`, `padding: 4px`, `gap: 2px`. Semua tombol `26px x 26px`, radius `--radius-sm` (`5px`), tanpa border per tombol. |
| **Shell `DrawingTextPopover` v2** | `--bg-panel` (`#171717`), `--border-medium` (`#2C2C2C`), `--radius-lg` (`8px`) | Elevation Level 2: `box-shadow: 0 12px 28px rgba(0, 0, 0, 0.6)`. Nol `backdrop-filter` (patuh cap `R-10`). |
| **Textarea & Input Angka** | `--bg-darkest` (`#0F0F0F`), `--border-hairline` (`#222222`), `--radius-md` (`6px`) | Teks `--text-main` (`#F7F7F7`, 17.89:1). Fokus: `border-color: var(--brand-primary)` + `box-shadow: 0 0 0 1px var(--brand-primary)`. |
| **Label Seksi & Metadata** | `--text-muted` (`#A3A3A3`, 7.11:1 di `#171717`) | Ukuran `--font-size-sm` (`10px`), bobot `600`, tracking `0.03em`. Dilarang memakai `--text-dim` lama `#737373` untuk teks `<18px`. |
| **Hint & Footer Micro Copy** | `#8A8A8A` / `var(--text-muted)` (>= 4.83:1 di `#1E1E1E`) | Dilengkapi `<kbd>` mekanis (`9px` `--font-code`, `padding: 1px 4px`, `radius: 2px`, `--bg-darkest`). |
| **Chip Ukuran & Tombol B/I** | Default `--bg-elevated` (`#1E1E1E`), Hover `--bg-hover` (`#262626`), **border: none** | Aktif: `background: color-mix(in srgb, var(--brand-primary) 18%, var(--bg-elevated))`, `color: var(--brand-primary)`. Angka wajib `.mono-nums`. |
| **Segmented Control Posisi** | Track `--bg-darkest` (`#0F0F0F`, `padding: 2px`, `radius: 6px`), item `radius: 4px` | Item aktif: `background: var(--bg-elevated)`, `color: var(--text-main)`, `box-shadow: inset 0 -2px 0 var(--brand-primary)` (penanda tonal tajam tanpa border keras). |
| **Toggle Latar Label (Pill)** | Komponen `ToggleSwitch.svelte` (`src/lib/components/common/ToggleSwitch.svelte`) | Track `36px x 20px`, off `--bg-hover`, on `--brand-primary`, thumb bundar kontras tinggi. |
| **Keyboard Focus (`R-32`)** | `--border-focus` (`#FF69B4`) | `:focus-visible { outline: 1.5px solid var(--border-focus); outline-offset: 1px; }` pada seluruh button, chip, slider, dan swatch. |
| **Transisi & Motion (`MOTION 1`, `R-39`)** | `120ms ease` untuk hover/active warna saja | Nol animasi masuk memantul/loop. Wajib sertakan `@media (prefers-reduced-motion: reduce)` yang mematikan seluruh transisi. |
| **Adaptasi 37 Preset & Mode Terang** | 100% variabel CSS (nol hex gelap hardcoded tanpa fallback token) | Di *Warta Abang* (`#EAEAE5`), tombol aktif memakai `--brand-primary` (`#941B1E`) dan teks kontras via `--on-brand-primary` (`#FFFFFF`). |

### 2.4. Perilaku Kontekstual per Tipe Objek (Tidak Ada Kontrol Palsu)

| Kelompok Tipe Drawing | Kontrol Ukuran (8-48px) | Gaya (B/I/Warna) | Posisi Horizontal & Vertikal | Latar Label (Pill) |
| :--- | :---: | :---: | :--- | :--- |
| **`box` (Rectangle), `rotatedrect`, `circle`, `ellipse`, `triangle`, `parallelchannel`** | Ya | Ya | Ya (3x3: `Kiri/Tengah/Kanan` x `Atas/Tengah/Bawah` di dalam bentuk) | Ya (terpisah dari Fill shape `box`) |
| **`hline`, `hray`** | Ya | Ya | Ya (`Kiri/Tengah/Kanan` viewport x `Atas Garis/Di Garis/Bawah Garis`) | Ya (sangat berguna saat `Di Garis`) |
| **`trendline`, `ray`, `extendedline`, `infoline`, `trendangle`, `arrow`** | Ya | Ya | Ya (`Pangkal/Tengah/Ujung` x `Atas Garis/Di Garis/Bawah Garis`) | Ya |
| **`vline`** | Ya | Ya | Ya (`Kiri/Tengah/Kanan` garis x `Atas/Tengah/Bawah` pane) | Ya |
| **`text`** | Ya | Ya | Disembunyikan (posisi bebas via drag) | Ya (pill latar opsional di balik teks) |
| **`callout`, `comment`, `note`, `pricenote`, `pricelabel`, `signpost`** | Ya | Ya | Disembunyikan (layout plat/gelembung native) | Disembunyikan (warna & border plat sudah diatur tombol Fill/Stroke di `.vela-dpop`) |

---

## 3. Arsitektur Implementasi (5 Workstream)

### Workstream 1: Patch Terkelola & Teruji untuk Renderer Teks `@luxalgo/vela@0.8.3`

> **Verifikasi Dasar:** Di `chunk-KWI3YDBW.js:124-149`, `Drawing.applySettings()` (`setByPath`) dan `Drawing.serialize()` (`{ ...this.text }`) sudah mempertahankan seluruh field tambahan (`fontSize`, `hAlign`, `vAlign`, `backgroundColor`, `backgroundOpacity`, `borderColor`, `borderWidth`) secara native, termasuk saat undo/redo.

#### File Baru
- **`scripts/patch-vela-drawing-text.mjs`**
  - Script Node.js ESM idempoten dengan:
    - **Version guard:** Memeriksa `node_modules/@luxalgo/vela/package.json === "0.8.3"`. Pada mode `--strict`, gagal dengan pesan jelas bila versi berubah.
    - **Marker idempoten:** `/* TRAWANGAN_VELA_TEXT_PATCH_V1 */` sehingga aman dijalankan berkali-kali di `postinstall`.
    - **Mode `--verify`:** Memvalidasi keberadaan seluruh patch tanpa mengubah file.
  - **Target:** `node_modules/@luxalgo/vela/dist/chunk-HMHA733L.js`.

#### 5 Transformasi Presisi di `chunk-HMHA733L.js`
1. **`resolveTextFontSize(text, fallbackSize = "normal")`** (di bawah `namedFontSize`, `line 8925-8940`):
   - Membaca `text.fontSize` numerik (clamp `8..48` px), fallback ke `namedFontSize(text?.size ?? fallbackSize) || 14`.
   - Dipakai di: `paintLabel` (`12614`), `paintBubble` (`13245`), `measureText` (`13308`), `paintPriceNote` (`13334`), `paintSignpost` (`13393`), `labelLayout` (`13768`), dan `inlineEditorCss` (`16288`).
2. **Helper `wrapTextLines(ctx, value, maxWidth)`:**
   - Memecah baris berdasarkan `\n` lalu membungkus kata otomatis bila `maxWidth > 24` agar teks panjang di dalam `box` tetap rapi dan terbaca.
3. **Upgrade `labelLayout(d, proj)`** (`line 13763-13797`):
   - **`box`:** Membaca `hAlign` (`left`/`center`/`right`, default `center`) & `vAlign` (`top`/`center`/`bottom`, default `center`) dengan padding dalam `padX = 8`, `padY = 6`, `maxWidth`, serta `clip` bounds.
   - **`hline`:** X berbasis `proj.paneRect?.(d.paneId)` (`left: rect.x + 10`, `center: rect.x + rect.width / 2`, `right: rect.x + rect.width - 10`, fallback `pts[0][0] + 8`); Y berbasis `vAlign` (`top: y - 4 - totalH`, `center: y - totalH / 2`, `bottom: y + 4`).
   - **`hray`:** `left: pts[0][0] + 8`, `right: rect.x + rect.width - 10`, `center`: titik tengah keduanya; vertikal sama seperti `hline`.
   - **`vline`:** X terhadap `pts[0][0]` (`left`/`center`/`right`); Y terhadap `paneRect` (`top`/`center`/`bottom`).
   - **`trendline` / `ray` / `extendedline` / `infoline` / `trendangle` / `arrow`:** Titik jangkar kiri-ke-kanan `t = 0.15 | 0.5 | 0.85` sesuai `hAlign`, offset vertikal `-6 - totalH | -totalH / 2 | +6` sesuai `vAlign`, mempertahankan sudut rotasi tegak (*upright*).
   - **`rotatedrect` / `circle` / `ellipse` / `triangle` / `parallelchannel`:** Bounding box dari `pts` dengan `hAlign` & `vAlign`.
4. **Upgrade `paintLabel(ctx, d, proj, theme)`** (`line 12609-12629`):
   - Menggunakan `resolveTextFontSize(text)`.
   - Menerapkan `wrapTextLines` bila `layout.maxWidth` ada dan `ctx.clip()` bila `layout.clip` ada.
   - Merender **Text Background Pill** (`roundRect` radius `4px`, `padX = 6`, `padY = 3`) bila `text.backgroundColor` eksplisit non-transparan (dengan `backgroundOpacity` default `0.75` serta border tipis bila `borderWidth > 0`).
5. **Hook Double-Click di `UserDrawingController`** (`line 16363`):
   - Dispatch `CustomEvent("trawangan:edit-drawing-text", { bubbles: true, cancelable: true, detail: { id: hit.id, type: hit.type } })` pada `this.overlayHost` untuk seluruh objek ber-teks. Bila `preventDefault()` dipanggil oleh `trawangan`, skip `editTextInline` mentah Vela.

#### Perubahan `package.json`
- `"postinstall": "node scripts/patch-vela-drawing-text.mjs"`
- `"check:vela-patch": "node scripts/patch-vela-drawing-text.mjs --verify --strict"`

---

### Workstream 2: Penyatuan UI 1-Pintu & Styling Neo-Quant

1. **`src/lib/components/chart.css`**
   - Sembunyikan kontrol teks bawaan `.vela-dpop` (`[data-tip="Text"]`, `[data-tip="Text color"]`, `[data-tip="Text size"]`, `[data-tip="Bold"]`, `[data-tip="Italic"]`).
   - Selaraskan skin `.vela-dpop` dengan token `DESIGN.md` (`--bg-panel`, `--border-medium`, `--radius-lg`, `--text-main`, `--bg-hover`, tanpa border per tombol).
   - Tambah styling `.trawangan-dpop-text-btn` (termasuk titik indikator `4px` `--brand-primary` saat objek ber-teks dan status `.is-active`) serta `.drawing-text-floating-anchor`.
   - Tambah blok `@media (prefers-reduced-motion: reduce)`.

2. **`src/lib/services/velaToolbarBridge.ts`** *(File Baru)*
   - `MutationObserver` ringan pada `velaContainer` yang memantau `.vela-dpop`:
     - Menyisipkan 1 tombol `T` (`.trawangan-dpop-text-btn`) saat drawing terpilih termasuk `TEXT_CAPABLE_DRAWING_TYPES`.
     - Menyinkronkan atribut `data-has-text` dan class `.is-active`.
   - Menangani event `trawangan:edit-drawing-text` (double-click) dengan `e.preventDefault()` dan meneruskan koordinat anchor `.vela-dpop` (atau fallback titik objek) ke `Chart.svelte`.
   - Fungsi murni `computeFloatingPopoverPosition(anchorRect, containerRect, popoverSize)` (mudah di-unit-test) untuk auto-clamp dan flip atas/bawah agar popover tidak pernah terpotong tepi layar.

3. **`src/lib/components/DrawingTextPopover.svelte` (Redesign v2)**
   - Implementasi penuh sesuai wireframe dan tabel token di **Bagian 2.2 - 2.4**.
   - Menggunakan komponen `ToggleSwitch.svelte` dari `src/lib/components/common/ToggleSwitch.svelte` untuk saklar `Latar Label (Pill)`.
   - Teks 3 bahasa (`$tr(Jawa, Indonesia, English)`) yang ringkas, teknis, dan **bebas em dash**.
   - Auto-focus textarea saat mount, dukungan `Ctrl/Cmd+Enter` & `Esc`, dan keyboard arrow navigation pada segmented control.

4. **`src/lib/components/Chart.svelte`**
   - Hapus tombol `T Teks` dan `<DrawingTextPopover>` dari `.selected-drawing-bar` (`lines 1670-1701`).
   - Pasang `velaToolbarBridge` dan handler keyboard `F2` (saat `selectedDrawing` aktif dan `isTextCapableDrawingType`).
   - Render satu `<DrawingTextPopover>` di dalam `.drawing-text-floating-anchor` dengan posisi ter-clamp.
   - Tutup otomatis saat `selectedDrawing` berubah/hilang atau klik di luar popover dan `.vela-dpop`.

---

### Workstream 3: Pembaruan Kontrak Data & Drawer Layers

1. **`src/lib/services/drawingTextHelper.ts`**
   - Pisahkan konstanta:
     - `PLATE_STYLE_DRAWING_TYPES` (`callout`, `comment`, `note`, `pricenote`, `pricelabel`, `signpost`)
     - `LABEL_PILL_DRAWING_TYPES` (`box`, `hline`, `hray`, `vline`, `trendline`, `ray`, `extendedline`, `infoline`, `trendangle`, `arrow`, `text`, `rotatedrect`, `circle`, `ellipse`, `triangle`, `parallelchannel`)
     - `ALIGNMENT_CAPABLE_DRAWING_TYPES` (seluruh tipe yang mendukung `hAlign`/`vAlign`)
   - Ekspor helper `supportsAlignmentControls(type)` dan `supportsTextPill(type)`.
   - Perbarui `resolveDrawingStylePatchFromText()`: hanya memetakan ke `drawing.style` untuk `PLATE_STYLE_DRAWING_TYPES`, sehingga `text.backgroundColor` pada `box` tidak lagi menimpa `box.style.fillColor`.
   - Pertahankan sinkronisasi dua arah `fontSize <-> size` untuk kompatibilitas mundur penuh.

2. **`src/lib/services/chartDrawingController.ts`**
   - Pastikan `updateDrawingText()` mempertahankan seluruh properti `NormalizedDrawingText` tanpa kehilangan alignment atau pill background saat update parsial.
   - Jaga default `box` transparan (`fillColor: 'transparent'`) dan jaga `context_zone` tidak tertimpa alignment default.

3. **`src/lib/components/right-dock/LayersTab.svelte`**
   - Perbaiki baris 185 agar membaca `(drawing.text?.value || drawing.text?.content || '').trim()`.
   - Tampilkan cuplikan label pada item `box`, `hline`, dan `trendline` di daftar Layers bila objek memiliki teks (misal `Rectangle · "OB 15m"`).

4. **Verifikasi MCP & Rembug (`mcpHostAdapter.ts`, `mcpBridgeService.ts`, `src-tauri/src/mcp/catalog.rs`)**
   - Pastikan pembaruan parsial `fontSize`, `hAlign`, `vAlign`, `backgroundColor`, `backgroundOpacity` dari AI langsung ter-render presisi tanpa perubahan breaking pada schema MCP.

---

### Workstream 4: Dokumentasi & ADR

- Buat `docs/adr/0039-unified-drawing-text-editor-and-vela-renderer-patch.md` (atau perbarui status di `ADR-0038`) untuk mencatat:
  1. Penyatuan UI 1-pintu lewat `velaToolbarBridge.ts` + `DrawingTextPopover.svelte` v2 sesuai `DESIGN.md`.
  2. Patch minimal terkelola pada `@luxalgo/vela@0.8.3` beserta version guard & unit test.
  3. Pemisahan tegas antara *Shape Fill* (`drawing.style.fillColor`) dan *Text Background Pill* (`drawing.text.backgroundColor`).

---

### Workstream 5: Pengujian & Validasi Kualitas

#### 1. Automated Unit Tests (`npm test`)
- **`tests/patchVelaDrawingText.test.ts`** *(Baru)*:
  - Idempotensi patch (jalankan 2x menghasilkan output identik) & verifikasi `--verify --strict`.
  - `resolveTextFontSize` (angka `11`, `16`, `24`, clamp `8..48`, fallback enum).
  - `labelLayout` untuk `box` (kombinasi 3x3), `hline` berbasis `paneRect` (tetap tampil saat `pts[0][0] < 0`), dan `trendline` (`left/center/right` x `top/center/bottom`).
- **`tests/velaToolbarBridge.test.ts`** *(Baru)*:
  - Pengujian `computeFloatingPopoverPosition` (flip atas saat dekat bawah chart, clamp kiri/kanan).
- **`tests/drawingTextHelper.test.ts`** *(Update)*:
  - Pengujian `supportsAlignmentControls`, `supportsTextPill`, serta verifikasi bahwa `text.backgroundColor` pada `box` tidak mengubah `box.style.fillColor`.
- **`tests/drawingTemplateService.test.ts` & `tests/mcpHostAdapter.test.ts`**:
  - Pastikan seluruh test eksisting tetap lulus.

#### 2. Verifikasi CI & Audit Desain
- `npm run check:vela-patch`
- `npm test`
- `npm run check`
- `npx tsc --noEmit`
- Audit cepat anti-slop `DESIGN.md`: pastikan nol em dash (U+2014) di file yang disentuh, nol border kotak-dalam-kotak, dan seluruh warna terikat CSS variable.

#### 3. Manual QA Checklist (`npm run tauri dev`)
- [ ] **Zero Duplication:** Pilih Rectangle / Line / Object, pastikan hanya ada **1** tombol `T` (di floating toolbar dekat objek) dan tidak ada tombol `T Teks` di pojok kanan atas.
- [ ] **Visual Coherence (Dark & Light):** Uji di tema **Signature** (`#0F0F0F`) dan tema terang **Warta Abang** (`#EAEAE5`) untuk memastikan floating bar `.vela-dpop` dan `DrawingTextPopover` v2 menyatu mulus dan teks terbaca jelas (WCAG AA).
- [ ] **Akses Cepat:** Uji buka editor via klik tombol `T`, **double-click** pada `box`/`hline`/`trendline`/`text`/`callout`, serta tombol `F2`; uji tutup via `Ctrl+Enter` dan `Esc`.
- [ ] **Rectangle (`box`):** Uji ukuran font presisi (`11px`, `16px`, `24px`), alignment 3x3 (`Kiri-Atas`, `Tengah`, `Kanan-Bawah`), teks panjang (wrap & tidak luber), serta toggle `Latar Label (Pill)` tanpa merusak transparansi kotak.
- [ ] **Horizontal Line (`hline`) & Trendline:** Uji `Kanan + Atas Garis` lalu pan chart jauh ke kiri/kanan (label tetap menempel rapi di viewport).
- [ ] **Layers Drawer & Snapshot:** Pastikan label terbaru muncul di `LayersTab` dan seluruh gaya teks ter-render identik di `capture_chart_snapshot` serta tersimpan utuh setelah reload SQLite.

---

## 4. Urutan Eksekusi

1. **Step 1:** Buat `scripts/patch-vela-drawing-text.mjs` + integrasi `package.json` + `tests/patchVelaDrawingText.test.ts` -> jalankan patch & pastikan test hijau.
2. **Step 2:** Update `src/lib/services/drawingTextHelper.ts`, `src/lib/services/chartDrawingController.ts`, dan `src/lib/components/right-dock/LayersTab.svelte` -> jalankan unit test terkait.
3. **Step 3:** Buat `src/lib/services/velaToolbarBridge.ts` + `tests/velaToolbarBridge.test.ts`, redesign `src/lib/components/DrawingTextPopover.svelte` v2 (memakai `ToggleSwitch.svelte` & token `DESIGN.md`), lalu update `src/lib/components/Chart.svelte` dan `src/lib/components/chart.css`.
4. **Step 4:** Tulis `ADR-0039` (atau perbarui `ADR-0038`), jalankan seluruh suite validasi (`check:vela-patch`, `test`, `check`, `tsc --noEmit`), dan lakukan QA visual di tema gelap & terang.
