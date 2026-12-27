# Riset Pembenahan Sistem Teks Drawing & Text Editor (`@luxalgo/vela@0.8.3`)

Tanggal: 2026-12-27  
Konteks: Audit menyeluruh atas masalah UX ganda dan keterbatasan rendering teks pada `box` (rectangle), `hline`/`trendline` (line), objek anotasi (`text`, `callout`, `note`), serta text editor di chart Trawangan pasca commit `67ae102` dan `114c737` (`ADR-0038`).

---

## 1. Diagnosis Akar Masalah (Root Cause)

Berdasarkan inspeksi langsung pada kode Trawangan (`Chart.svelte`, `DrawingTextPopover.svelte`, `drawingTextHelper.ts`, `chartDrawingController.ts`) dan source hasil build `@luxalgo/vela@0.8.3` (`chunk-HMHA733L.js`), ada **dua lapisan masalah** yang membuat pengalaman teks saat ini terasa membingungkan dan jelek:

### A. Masalah UX: Dua Sistem UI yang Saling Duplikasi & Bertabrakan
Saat user memilih objek gambar (misalnya Rectangle / `box`), muncul **dua toolbar sekaligus** dengan desain visual berbeda:

1. **Floating Toolbar Bawaan Vela (`.vela-dpop`)** (`chunk-HMHA733L.js:14761–15005`):
   - Muncul melayang tepat di atas objek: `[drag] [line color] [1px] [line style] [fill] [T] [lock] [delete] [kebab]`.
   - Saat tombol `T` diklik, `toggleTextPanel()` membuka kotak `Label…` + baris kontrol `[Text color] [N v (Text size)] [B] [I]` yang di-hardcode memakai `transform: scale(0.8)` (`line 14989`), sehingga ikon/dropdown terlihat kecil, sempit, dan tidak selaras dengan tema Trawangan.
   - Saat user mengubah ukuran teks di dropdown Vela (`N v`), Vela menambal `text.size` secara langsung tanpa menyentuh `text.fontSize`.
2. **Bilah Pojok Kanan Atas Trawangan (`.selected-drawing-bar` + `DrawingTextPopover.svelte`)** (`Chart.svelte:1658–1701`):
   - Menampilkan `Rectangle (...) | T Teks | Template`.
   - Popover `T Teks` mengulang hampir semua kontrol yang sudah ada di `.vela-dpop`:
     - `Isi Teks` (duplikat `Label…` milik Vela)
     - `Ukuran Teks` 5 chip `Tiny..Huge` (duplikat dropdown `N v` milik Vela)
     - `B`, `I`, `Warna` (duplikat baris bawah `toggleTextPanel` milik Vela)
     - `Latar Belakang Bentuk` & `Border` (duplikat tombol `Fill` & `Line color`/`Line width` di `.vela-dpop`)
3. **Inline Text Editor Vela (`editTextInline`) Sangat Terbatas** (`chunk-HMHA733L.js:15734–16328`):
   - `isInlineEditable(d)` hanya mengembalikan `true` untuk `Callout` dan `TextLabel`.
   - Double-click pada `box`, `hline`, `trendline`, `ray`, atau `parallelchannel` **tidak** membuka inline editor; user dipaksa klik tombol `T` di salah satu dari dua toolbar yang membingungkan.
   - `<textarea>` inline bawaan Vela memakai styling mentah (`placeholder: "Enter Text"`, border tipis 1px) tanpa toolbar format terpadu.

### B. Masalah Renderer Native `@luxalgo/vela@0.8.3`
Inspeksi pada `paintLabel` (`chunk-HMHA733L.js:12609–12629`) dan `labelLayout` (`chunk-HMHA733L.js:13763–13797`) mengungkap alasan kenapa teks di dalam rectangle, line, dan object tetap terasa kaku meskipun kontrak `NormalizedDrawingText` di Trawangan sudah lengkap:

| Tipe Objek | Perilaku Vela Native Saat Ini (`labelLayout` & `paintLabel`) | Dampak ke Trader |
| --- | --- | --- |
| **`box` (Rectangle / OB / FVG)** | Hardcoded center-center: `x = midX`, `top = midY - h/2`, `align = "center"`. **Mengabaikan `text.hAlign` dan `text.vAlign` sepenuhnya.** Tidak ada padding tepi, tidak ada *word-wrap* / *clipping* ke batas box. | Tidak bisa taruh label `OB 15m` di pojok kiri-atas, kanan-atas, atau kanan-bawah seperti TradingView. Teks panjang luber keluar kotak. |
| **`hline` (Horizontal Line)** | Hardcoded `x = pts[0][0] + 8`, `top = pts[0][1] - 4 - lh*lines`, `align = "left"`. | Posisi teks ikut titik klik `pts[0]` (bukan tepi viewport). Jika titik klik tergeser ke kiri layar, label hilang padahal garis horizontal masih terlihat. Tidak bisa pilih Left / Center / Right atau Above / On / Below line. |
| **`trendline` / `ray` / `extendedline`** | Hardcoded di tengah segmen (`midX, midY`), selalu di atas garis (`top = -6 - lh*lines`), selalu miring mengikuti sudut garis. | Tidak bisa atur posisi kiri/tengah/kanan atau atas/bawah garis. |
| **`text` (Text Label)** | Plain `fillText` tanpa dukungan background plate, border, atau padding. | Teks sering bertabrakan dengan candle/grid dan susah dibaca tanpa background pill opsional. |
| **Semua tipe (`namedFontSize`)** | Hanya 5 ukuran diskrit (`tiny: 10`, `small: 12`, `normal: 14`, `large: 18`, `huge: 28`). Nilai numerik `text.fontSize` tidak dibaca. | Ukuran 11px, 13px, 16px, 20px, 24px, 32px di MCP/template/UI terpaksa dibulatkan kasar ke 5 tangga saja. |

---

## 2. Prinsip Desain Target (Single Source of Truth)

Pembenahan harus memenuhi 4 aturan keras:
1. **Satu tempat saja untuk mengatur teks (Zero Duplication):** User tidak boleh lagi melihat dua tempat berbeda untuk mengetik label atau memilih ukuran font.
2. **Satu bahasa visual (Trawangan Neo-Quant / Obsidian):** Tidak ada lagi campuran panel `transform: scale(0.8)` milik Vela dan popover Svelte milik Trawangan.
3. **Alur secepat TradingView:**
   - Klik objek → muncul **satu** floating toolbar rapi di dekat objek (atau kontrol konsisten) yang berisi warna garis, ketebalan, gaya garis, fill, **tombol Teks / Settings**, Template, Alert (untuk trendline), Lock, Delete.
   - **Double-click** objek apa pun (`box`, `hline`, `trendline`, `text`, `callout`, `note`) → langsung membuka editor teks yang sama (atau inline editor untuk `text`/`callout`).
4. **Apa yang tampil di UI = apa yang benar-benar ter-render di kanvas:** Tidak ada kontrol "hiasan" yang tidak berefek visual di chart.

---

## 3. Perbandingan Opsi Arsitektur Pembenahan

### Opsi 1: Penyatuan UI Saja (Tanpa Menyentuh Renderer Vela)
- **Cara kerja:**
  - Sembunyikan tombol `T` (dan tombol `text.color`/`text.size`/`bold`/`italic`) di `.vela-dpop` via CSS selector spesifik (`[data-tip="Text"]`, dll.) atau ganti `.vela-dpop` sepenuhnya dengan satu **Trawangan Floating Drawing Toolbar** (`SelectedDrawingFloatingBar.svelte`) yang diposisikan di atas bounding box objek terpilih.
  - Hapus duplikasi kontrol `Latar Belakang Bentuk` & `Border` dari `DrawingTextPopover` (karena sudah diwakili tombol Fill & Stroke di toolbar).
  - Hapus tombol `T Teks` terpisah di pojok kanan atas (`.selected-drawing-bar` dilebur ke floating toolbar dekat objek).
- **Kelebihan:** Cepat dieksekusi, nol perubahan ke `node_modules/@luxalgo/vela`, risiko regresi sangat kecil.
- **Kekurangan:** Masalah *rendering* di kanvas tetap ada — `box` tetap hanya bisa center-center (tidak bisa top-left/bottom-right), `hline` tetap hilang saat `pts[0]` di luar viewport, ukuran font tetap mentok 5 tangga Vela, dan `text`/`hline`/`trendline` belum bisa punya background pill.

### Opsi 2: Penyatuan UI + Custom Overlay Layer (Canvas 2D / DOM di atas Vela)
- **Cara kerja:**
  - UI disatukan seperti Opsi 1.
  - Untuk label yang memakai properti lanjutan (`hAlign`/`vAlign`, `fontSize` eksak, background pill), sembunyikan label native Vela dan gambar ulang di overlay Canvas 2D milik Trawangan.
- **Kelebihan:** Tidak menyentuh `node_modules/@luxalgo/vela`.
- **Kekurangan:** Rawan *desync* 1 frame saat pan/zoom cepat, urutan z-index selalu berada di atas candle & drawing lain, harus menduplikasi logika rotasi `trendline` & `capture_chart_snapshot`. (Sudah pernah dievaluasi dan ditolak di `ADR-0038`.)

### Opsi 3: Penyatuan UI Penuh + Patch Terkelola & Teruji pada Renderer Teks Vela (**Direkomendasikan**)
- **Cara kerja (2 Pilar):**
  1. **Pilar UI (100% di kode Trawangan):**
     - **Matikan `.vela-dpop` bawaan Vela** (atau nonaktifkan penuh via CSS/DOM hook) dan bangun **satu** `DrawingFloatingToolbar.svelte` milik Trawangan (termasuk drag handle, stroke color/width/style, fill color+opacity, tombol **Teks**, **Template**, **Alert**, **Lock**, **Delete**) yang posisinya menempel rapi di atas objek terpilih — sehingga `.selected-drawing-bar` di pojok kanan atas bisa dipensiunkan total!
     - **Satu Editor Teks Terpadu (`DrawingTextPopover.svelte` v2):**
       - Muncul langsung menempel di bawah `DrawingFloatingToolbar` saat klik ikon `T` atau saat **double-click** pada `box` / `hline` / `trendline` / `text` / `callout`.
       - Kontrol yang bersih & 100% fungsional:
         - Input teks multi-baris (`Ctrl+Enter` simpan, `Esc` tutup, live preview langsung di kanvas).
         - **Satu** pemilih ukuran font (preset pixel bersih `10, 12, 14, 16, 18, 20, 24, 28, 32` + input angka `8–48px`).
         - Gaya: `Bold`, `Italic`, `Warna Teks`.
         - **Posisi / Alignment Grid** (kontekstual per tipe objek):
           - `box`: Horizontal (`Left | Center | Right`) × Vertical (`Top | Middle | Bottom`) + opsional `Inside / Outside`? (minimal 3×3 inside-box dengan padding 8px).
           - `hline` / `trendline` / `ray`: Horizontal (`Left | Center | Right`) × Vertical (`Top | Middle | Bottom`).
         - **Text Background Pill (opsional)** khusus label teks (`text`, `hline`, `trendline`), terpisah jelas dari Fill/Border milik `box` itu sendiri!
  2. **Pilar Renderer (Patch Ringan, Terverifikasi, & Reproducible pada `@luxalgo/vela@0.8.3`):**
     - Mengingat `@luxalgo/vela` sudah di-pin di `package.json`, kita bisa menerapkan patch minimal (~50 baris, otomatis terpasang via script `postinstall` + guard versi `0.8.3` + unit test) pada 3 fungsi kecil di `chunk-HMHA733L.js`:
       1. `namedFontSize(size)` / `paintLabel`: baca `text.fontSize` numerik (8–48px) terlebih dahulu sebelum fallback ke enum `text.size`.
       2. `labelLayout(d, proj)`:
          - `box`: hormati `text.hAlign` (`left` / `center` / `right`) dan `text.vAlign` (`top` / `center` / `bottom`) dengan padding dalam 8px dari tepi kotak.
          - `hline`: hormati `text.hAlign` terhadap **lebar viewport pane** (`left` / `center` / `right`, sehingga label tidak pernah hilang saat pan!) dan `text.vAlign` (`top` di atas garis, `center` menimpa garis dengan background, `bottom` di bawah garis).
          - `trendline`/`ray`/`extendedline`: hormati `text.hAlign` (dekat titik awal / tengah / dekat titik akhir) dan `text.vAlign` (atas / tengah / bawah garis).
       3. `paintLabel`: gambar background pill/rounded rect opsional (`text.backgroundColor` + `text.backgroundOpacity` + `text.borderColor`/`borderWidth`) di belakang teks bila diaktifkan, serta *clip* / *word-wrap* rapi untuk `box` agar teks tidak bocor keluar rectangle.
     - **Keuntungan besar:** Tetap 100% native Canvas 2D Vela → nol *desync* pan/zoom, rotasi trendline mulus, z-index akurat, dan otomatis ikut ter-render sempurna saat ekspor `capture_chart_snapshot` & kontrol AI MCP/Rembug!

---

## 4. Peta Eksekusi Bertahap (Jika Disetujui)

1. **Fase 1 — Penyatuan UI (Zero Duplication):**
   - Pensiunkan tombol `T` & `toggleTextPanel` bawaan `.vela-dpop` (atau ganti seluruh `.vela-dpop` + `.selected-drawing-bar` menjadi satu `DrawingFloatingToolbar.svelte` bergaya Obsidian).
   - Hilangkan kontrol duplikat (Fill/Border milik shape dipisah dari tipografi teks).
   - Aktifkan double-click pada `box`, `hline`, `trendline`, dan objek ber-teks lainnya untuk membuka satu editor teks yang sama.
2. **Fase 2 — Upgrade Renderer Teks Vela (Patch Terkelola + Guard Versi):**
   - Implementasi patch `fontSize` eksak (8–48px), `hAlign`/`vAlign` nyata untuk `box` / `hline` / `trendline`, anchor `hline` berbasis viewport, dan text background pill opsional.
   - Tambah script verifikasi + unit test agar upgrade `@luxalgo/vela` di masa depan langsung memberi peringatan jelas jika offset berubah.
3. **Fase 3 — Sinkronisasi Template, Persistence, & MCP/Rembug:**
   - Pastikan seluruh preset template, SQLite, dan tool MCP/Rembug (`update_chart_drawing` / `add_chart_drawings`) memakai kontrak yang sama tanpa regresi.
   - Update `ADR-0038` (atau buat `ADR-0039`) untuk mencatat keputusan akhir.
