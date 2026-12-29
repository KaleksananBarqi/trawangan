# 0039. Editor Teks Drawing Satu Pintu dan Patch Terkelola Renderer `@luxalgo/vela@0.8.3`

## Status
Diterima (*Accepted*), 27 Desember 2026. Diamandemen 29 Desember 2026 (Sinkronisasi Tipografi Metrik Kanvas `V6`). Memperluas dan menggantikan sebagian keterbatasan batas renderer serta setup dual-UI pada [ADR-0038](./0038-unified-drawing-typography-contract.md).

## Konteks
Setelah kontrak tipografi `NormalizedDrawingText` diperkenalkan di [ADR-0038](./0038-unified-drawing-typography-contract.md), audit pada kode `trawangan` dan bundle `@luxalgo/vela@0.8.3` (`dist/chunk-HMHA733L.js`) mengidentifikasi dua lapisan masalah yang membuat pengalaman teks drawing tetap tidak konsisten:

1. **Duplikasi UX dua toolbar yang saling bertabrakan:**
   - Saat objek ber-teks dipilih (misalnya Rectangle/`box`), muncul floating toolbar bawaan Vela (`.vela-dpop`) sekaligus bilah kanan atas `trawangan` (`.selected-drawing-bar`).
   - Tombol `T` di `.vela-dpop` membuka panel `Label...` dengan baris kontrol `transform: scale(0.8)` (`Text color`, `Text size`, `B`, `I`) yang menyalin langsung ke `text.size` tanpa menyentuh `text.fontSize`.
   - Di saat yang sama, tombol `T Teks` di `.selected-drawing-bar` membuka `DrawingTextPopover.svelte` yang menduplikasi input isi teks, chip ukuran, gaya `B`/`I`/warna, serta kontrol latar belakang/border bentuk.
2. **Keterbatasan renderer native `@luxalgo/vela@0.8.3`:**
   - `namedFontSize(size)` hanya mengenali 5 tangga diskrit (`tiny: 10`, `small: 12`, `normal: 14`, `large: 18`, `huge: 28` px) dan mengabaikan `text.fontSize` numerik.
   - `labelLayout()` memaksa `box` pada posisi *center-center* tanpa menghormati `hAlign`/`vAlign`, tanpa padding tepi, dan tanpa *word-wrap*/*clipping*.
   - `hline` dipatok ke `pts[0][0] + 8` alih-alih lebar viewport pane, sehingga label ikut menghilang ke luar layar ketika chart di-pan meskipun garis horizontalnya masih tampak.
   - `paintLabel()` belum mendukung *text background pill* opsional (`text.backgroundColor`, `text.backgroundOpacity`, `text.borderColor`, `text.borderWidth`) untuk label pada `text`, `hline`, `trendline`, maupun `box`.
   - Handler double-click `editTextInline` pada `UserDrawingController` hanya aktif untuk `Callout` dan `TextLabel`, sehingga double-click pada `box`, `hline`, `trendline`, `ray`, atau `parallelchannel` tidak membuka editor teks.

Selain itu, pemetaan `resolveDrawingStylePatchFromText()` sebelumnya masih ikut menyalin `text.backgroundColor` ke `drawing.style.fillColor` pada tipe bentuk seperti `box`, sehingga memberi latar pill pada teks justru merusak transparansi *fill* shape.

## Pilihan yang Dipertimbangkan
1. **Penyatuan UI saja tanpa menyentuh renderer Vela:** Berisiko rendah, tetapi seluruh keterbatasan kanvas tetap bertahan (`box` tidak bisa rata kiri/atas, `hline` hilang saat pan, font mentok 5 tangga, tidak ada pill label).
2. **Custom overlay Canvas 2D di atas Vela:** Tetap ditolak seperti di [ADR-0038](./0038-unified-drawing-typography-contract.md) karena rawan *desync* saat pan/zoom, menabrak urutan *z-index* native, dan menduplikasi logika rotasi serta ekspor `capture_chart_snapshot`.
3. **UI satu pintu + patch terkelola & teruji pada `@luxalgo/vela@0.8.3` + pemisahan tegas Shape Fill vs Text Background Pill (Dipilih):** Menghapus duplikasi UI sepenuhnya dan menyelesaikan akar keterbatasan renderer di jalur Canvas 2D native Vela tanpa menambah overlay paralel.

## Keputusan Arsitektur
1. **UI Satu Pintu via `velaToolbarBridge.ts` dan `DrawingTextPopover.svelte` v2:**
   - Kontrol teks bawaan `.vela-dpop` disembunyikan lewat CSS dan tombol `T Teks` dipensiunkan dari `.selected-drawing-bar` (yang kini hanya menyimpan aksi non-teks khas `trawangan`: nama tool, template, dan alert khusus trendline).
   - `src/lib/services/velaToolbarBridge.ts` menyisipkan satu tombol `T` (`.trawangan-dpop-text-btn`) ke dalam `.vela-dpop` untuk seluruh `TEXT_CAPABLE_DRAWING_TYPES`, memantau status teks aktif (`data-has-text`, `.is-active`), menangkap event double-click `trawangan:edit-drawing-text`, dan menghitung posisi popover ter-clamp lewat fungsi murni `computeFloatingPopoverPosition()`.
   - `src/lib/components/DrawingTextPopover.svelte` v2 dirancang ulang selaras `DESIGN.md` dan [ADR-0029](./0029-neo-quant-tonal-shell-and-control-primitives.md): token tonal matte (tanpa border kotak-dalam-kotak dan tanpa `backdrop-filter`), `ToggleSwitch.svelte` untuk saklar `Latar Label (Pill)`, angka `.mono-nums`, fokus keyboard, dukungan `F2` / double-click / klik tombol `T`, serta `Ctrl+Enter`/`Esc`.
   - Tidak ada kontrol palsu: opsi posisi hanya tampil untuk `ALIGNMENT_CAPABLE_DRAWING_TYPES` dan opsi pill hanya tampil untuk `LABEL_PILL_DRAWING_TYPES`.
2. **Patch Minimal, Idempoten, dan Ber-Guard Versi untuk `@luxalgo/vela@0.8.3`:**
   - `scripts/patch-vela-drawing-text.mjs` memodifikasi `node_modules/@luxalgo/vela/dist/chunk-HMHA733L.js` dengan marker idempoten `/* TRAWANGAN_VELA_TEXT_PATCH_V5 */` (mendukung upgrade in-place dari V1-V4), *version guard* ketat terhadap `0.8.3`, serta invalidasi otomatis cache pre-bundle `node_modules/.vite` (berbasis kode runtime, bukan komentar yang di-strip esbuild).
   - Cakupan transformasi dibatasi pada bagian presisi berikut:
     1. Helper `resolveTextFontSize(text, fallbackSize)` (clamp `8-48` px, fallback `namedFontSize`) dipakai di seluruh jalur render/ukur teks (`paintLabel`, `paintBubble`, `measureText`, `paintPriceNote`, `paintPriceLabel`, `paintMeasureBox`, `paintPosition`, `inlineEditorCss`, dan `labelLayout`).
     2. Helper `wrapTextLines(ctx, value, maxWidth)` dan `resolveTextBackgroundFill(text)`.
     3. Upgrade `labelLayout(d, proj, ctx)` untuk alignment 3x3 pada `box` (padding dalam, `maxWidth`, `clip`), anchor viewport menggunakan shape asli Vela (`paneRect` `{ top, height }` + `proj.width`/`proj.height`) pada `hline`/`crossline`/`hray`/`vline` (termasuk clamp viewport `hray` saat di-pan), jangkar kiri-ke-kanan pada garis miring (`trendline`/`ray`/`extendedline`/`infoline`/`trendangle`/`arrow`), serta bounding box pada shape/kanal/Fib/Gann/`datepricerange` (dengan default `vAlign: "top"` untuk `datepricerange` agar tidak menimpa angka pengukuran di tengah).
     4. Upgrade `paintLabel(ctx, d, proj, theme)` untuk merender ukuran font eksak, word-wrap, clipping, dan *Text Background Pill* opsional dengan border tipis (keduanya hanya digambar saat `backgroundColor` non-transparan).
     5. Hook `CustomEvent("trawangan:edit-drawing-text", { bubbles: true, cancelable: true, detail: { id, type } })` pada `UserDrawingController.dblClick`, serta pemanggilan `this.paintLabel()` setelah `paintMeasureBox()` untuk `datepricerange`.
   - `resolveCanvasFontFamily()` pada `src/lib/services/chartVisualChromeCoordinator.ts` selalu mengirim nama font nyata ke `themeObj.fontFamily` (bukan CSS `var(...)`) karena Canvas 2D `ctx.font` menolak `var(...)` dan jatuh ke `10px sans-serif`.
   - Patch otomatis dijalankan lewat script `postinstall` dan diverifikasi secara ketat lewat `npm run check:vela-patch` (`node scripts/patch-vela-drawing-text.mjs --verify --strict`) di `package.json`, serta diuji menyeluruh oleh `tests/patchVelaDrawingText.test.ts`.
3. **Pemisahan Tegas Shape Fill vs Text Background Pill & Semantik Template:**
   - `src/lib/services/drawingTextHelper.ts` memisahkan tiga set kapabilitas eksplisit: `PLATE_STYLE_DRAWING_TYPES` (`callout`, `comment`, `note`, `pricenote`, `pricelabel`, `signpost`), `LABEL_PILL_DRAWING_TYPES`, dan `ALIGNMENT_CAPABLE_DRAWING_TYPES`.
   - `STYLE_BACKGROUND_CAPABLE_TYPES` dipertahankan sebagai alias kompatibilitas mundur menuju `PLATE_STYLE_DRAWING_TYPES`.
   - `resolveDrawingStylePatchFromText()` kini **hanya** memetakan `backgroundColor`, `backgroundOpacity`, `borderColor`, dan `borderWidth` ke `drawing.style` untuk `PLATE_STYLE_DRAWING_TYPES`. Dengan demikian, *Shape Fill* (`drawing.style.fillColor` / `lineColor`) dan *Text Background Pill* (`drawing.text.backgroundColor` / `backgroundOpacity` / `borderColor` / `borderWidth`) terpisah penuh; memberi pill teks pada `box` tidak lagi menimpa transparansi kotak.
   - `mergeDrawingTextTemplateStyle()` menerapkan `template.text.value` langsung saat `includeText: true` dan `value` template non-kosong (menjaga `value` eksisting bila template kosong atau `includeText: false`, serta menjaga gaya eksisting untuk field yang tidak disetel pada template parsial).
   - Sinkronisasi dua arah `fontSize <-> size` tetap dipertahankan agar kompatibilitas mundur dengan template, SQLite, dan perilaku native tetap utuh.

## Konsekuensi & Trade-off
- **Kelebihan:**
  - Satu pintu editor teks yang konsisten secara visual dengan `DESIGN.md` / [ADR-0029](./0029-neo-quant-tonal-shell-and-control-primitives.md), bebas duplikasi, dan dapat diakses lewat tombol `T`, double-click, maupun `F2`.
  - Rendering tetap 100% di Canvas 2D native Vela: font `8-48` px presisi, alignment 3x3 nyata pada `box`, label `hline` tetap terlihat saat chart di-pan, serta pill latar teks ikut ter-ekspor rapi di `capture_chart_snapshot`.
  - *Fill* transparan milik `box` dan shape lain terlindungi dari mutasi tak sengaja saat mengatur latar label teks.
- **Keamanan Serialisasi MCP & Normalisasi Defensif:**
  - Seluruh field opsional pada struct Rust `DrawingTextSpec` di `src-tauri/src/mcp/catalog.rs` diberi `#[serde(skip_serializing_if = "Option::is_none")]` agar pembaruan parsial dari `Local MCP Bridge` dan `Rembug` tidak mengirim properti `null` yang dapat menimpa state eksisting.
  - Sebagai pertahanan berlapis di sisi TypeScript, helper normalisasi (`normalizeOpacity`, `normalizeBorderWidth`, dan penggabungan teks di `src/lib/services/drawingTextHelper.ts`) bersifat `null`-safe sehingga nilai `null` atau string kosong tetap diperlakukan sebagai tidak disetel (`undefined`) dan tidak merusak nilai sebelumnya.
- **Risiko & Checklist Upgrade `@luxalgo/vela` di Atas `0.8.3`:**
  Patch bergantung pada struktur internal `dist/chunk-HMHA733L.js` versi `0.8.3`. Karena itu, setiap kali menaikkan versi `@luxalgo/vela` di `package.json`:
  1. Periksa changelog/source `@luxalgo/vela` baru: bila fitur `fontSize` numerik, `hAlign`/`vAlign` pada `box`/`hline`, text background pill, dan hook double-click sudah tersedia secara native, pensiunkan `scripts/patch-vela-drawing-text.mjs` serta script `postinstall`/`check:vela-patch`.
  2. Jika keterbatasan masih ada, sesuaikan `EXPECTED_VELA_VERSION` dan anchor string pada `scripts/patch-vela-drawing-text.mjs` (serta naikkan versi marker bila transformasi berubah).
  3. Jalankan `node scripts/patch-vela-drawing-text.mjs` lalu `npm run check:vela-patch` hingga lulus dalam mode `--verify --strict`.
  4. Jalankan `tests/patchVelaDrawingText.test.ts` dan seluruh `npm test` untuk memverifikasi idempotensi serta perilaku `resolveTextFontSize`/`labelLayout`/`paintLabel`.
  5. Lakukan QA visual singkat pada `box`, `hline`, `trendline`, `text`, dan `callout` di tema gelap maupun terang serta verifikasi hasil `capture_chart_snapshot`.

## Amandemen (29 Desember 2026): Sinkronisasi Tipografi Metrik Kanvas (`V6`)
### Konteks Tambahan
Audit lanjutan pada seluruh pemanggilan `ctx.font` di `node_modules/@luxalgo/vela/dist/chunk-HMHA733L.js` menemukan bahwa meskipun sumbu harga/waktu sudah mengikuti `appSettings.fontSize` (`themeObj.fontSize`), label metrik otomatis dan alat gambar kanvas masih terpecah menjadi tiga jalur yang tidak konsisten:
1. `paintPosition` (`LONG · R:R`, `Target`, `Stop`, `lossSize`), `paintMeasureBox`, `paintPriceNote`, dan `paintPriceLabel` jatuh ke fallback `"normal"` (`14px`) saat `d.text.fontSize` tidak diset, sehingga tampil jomplang dibanding sumbu harga `12px`.
2. `paintRegressionChannel` (`11px`), `paintMagnifier` (`10px`/`11px`), `paintPlacementHint` (`11px`), `paintPattern` (`bold 12px`/`11px`), `paintInfoLine` (`11px monospace`, tanpa parameter `theme`), `paintTrendAngle` (`11px`), dan Quick Measure (`12px`) masih menggunakan ukuran piksel serta tinggi badge statis yang di-hardcode.
3. `paintFibRatios`, `paintRadialFib`, dan `paintMachFigure` menggunakan `namedFontSize(d.numbersSize | d.labelsSize | "small")` tanpa diskalakan terhadap `theme.fontSize`.

### Keputusan Amandemen
1. **Baseline Tunggal dari `theme.fontSize` (`appSettings.fontSize`):**
   - Menambahkan helper terpusat di patch `V6` (`/* TRAWANGAN_VELA_TEXT_PATCH_V6 */`) pada `scripts/patch-vela-drawing-text.mjs`:
     - `resolveThemeBaseFontSize(theme)`: membaca `theme?.fontSize` dengan clamp aman (`9-32`, fallback `12`).
     - `resolveCanvasMetricFontSize(theme, delta = 0)`: menghitung ukuran teks metrik kanvas proporsional (`Math.max(9, Math.min(32, Math.round(base + delta)))`).
     - `resolveProportionalNamedFontSize(namedSize, theme)`: menskalakan enum `namedFontSize` pada Fibonacci, Radial Fib, Gann, dan Mach dengan faktor `base / 12` (clamp `9-32`), sehingga opsi ukuran per-tool tetap berfungsi secara proporsional lintas resolusi layar.
     - `resolveTextFontSize(text, fallbackSize, theme)`: jika `text?.fontSize` eksplisit ada, pakai nilai override tersebut (`8-48`); jika tidak ada, gunakan `theme?.fontSize` bila `fallbackSize` kosong/metrik, atau fallback proporsional agar objek metrik tanpa override otomatis mengikuti `appSettings.fontSize`.
2. **Prioritas Override Per-Objek vs Semantik Teks Manual:**
   - Objek metrik (`PositionTool`, `MeasureBox`, `PriceNote`, `PriceLabel`, termasuk hasil plot Trading Plan dan MCP) membiarkan `d.text.fontSize` tetap `undefined` secara default agar selalu reaktif terhadap slider `appSettings.fontSize`, namun tetap menghormati `d.text.fontSize` jika pengguna sengaja melakukan override.
   - Teks manual baru (`box`, `hline`, `trendline`, `callout`, `note`, `signpost`, `text`) mengambil nilai awal dari `appSettings.fontSize` saat dibuat lalu menguncinya di `d.text.fontSize` agar tata letak analisis tersimpan tidak bergeser ketika ukuran huruf UI diubah di kemudian hari.
3. **Dimensi Badge Dinamis & Propagasi `monoFontFamily`:**
   - `ChartVisualChromeCoordinator` menambahkan `resolveCanvasMonoFontFamily()` (`--font-mono`) dan meneruskan `monoFontFamily` ke `themeObj`.
   - `paintInfoLine` menerima `theme` dari pemanggilnya, memakai `theme.monoFontFamily || "monospace"`, dan bersama `paintRegressionChannel`, `paintMagnifier`, `paintPlacementHint`, serta Quick Measure menghitung tinggi/padding kotak badge secara dinamis dari `fs` agar teks tidak terpotong pada `14px-16px`.
4. **Guard Kepadatan Label pada `paintPosition`:**
   - `paintPosition` menyembunyikan label `Target` / `Stop` secara otomatis ketika tinggi zona tidak cukup memuat satu baris teks (`zoneH < lh + 4`) atau lebar kotak terlalu sempit, serta menghitung jarak header secara proporsional terhadap `fs` agar tidak menabrak garis batas atas.
