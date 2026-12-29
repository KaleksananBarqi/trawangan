# Plan Implementasi: Sinkronisasi Tipografi Metrik Kanvas (`V6`)

Tanggal: 29 Desember 2026
Referensi Riset: `docs/research/2026-12-29-canvas-metric-typography-sync.md`
Referensi ADR: `docs/adr/0039-unified-drawing-text-editor-and-vela-renderer-patch.md` (Amandemen 29 Desember 2026)

## Tujuan
Menyelaraskan seluruh teks metrik, badge, dan anotasi otomatis di kanvas `@luxalgo/vela@0.8.3` dengan **Adaptive UI Typography Scale** (`appSettings.fontSize` dan `fontFamilyMono`), mencegah teks terpotong pada ukuran font besar (`14px-16px`), serta mencegah tabrakan label pada zona Long/Short Position yang sempit.

---

## Workstream 1: Propagasi `monoFontFamily` & Theme Font Baseline ke Vela
**Target file:**
- `src/lib/services/chartVisualChromeCoordinator.ts`
- `src/lib/services/chartSessionController.ts`
- `tests/chartVisualChromeCoordinator.test.ts` (atau test terkait visual chrome)

**Langkah:**
1. Tambahkan `resolveCanvasMonoFontFamily()` di `src/lib/services/chartVisualChromeCoordinator.ts`:
   - Membaca `--font-mono` dari `getComputedStyle(document.documentElement)` (menolak string yang mengandung `var(` karena Canvas 2D akan fallback ke `10px sans-serif`).
   - Fallback default: `"'JetBrains Mono', ui-monospace, SFMono-Regular, monospace"`.
2. Tambahkan properti `monoFontFamily: string` pada `ResolvedVisualThemeState['themeObj']` dan isi dengan `resolveCanvasMonoFontFamily()`.
3. Pastikan setiap panggilan `setTheme(...)` dan perubahan `fontFamilyMono` / `fontSize` pada `ChartSessionController` memicu pembaruan `themeObj` ke `workspace`, `chart`, `renderer`, serta repaint layer drawing (sehingga mengubah slider font di `TypographySubTab` langsung mengubah ukuran teks metrik kanvas secara real-time tanpa reload).

---

## Workstream 2: Upgrade Patch Terkelola `@luxalgo/vela@0.8.3` (`V5 -> V6`)
**Target file:**
- `scripts/patch-vela-drawing-text.mjs`

**Langkah:**
1. Naikkan marker dari `/* TRAWANGAN_VELA_TEXT_PATCH_V5 */` menjadi `/* TRAWANGAN_VELA_TEXT_PATCH_V6 */`, tambahkan `LEGACY_PATCH_MARKER_V5`, dan dukung upgrade *in-place* yang idempoten baik dari file asli Vela maupun dari V1-V5.
2. Tambahkan helper terpusat tepat di bawah `namedFontSize`:
   - `resolveThemeBaseFontSize(theme)`: mengembalikan `Math.max(9, Math.min(32, Math.round(theme.fontSize)))` bila valid, fallback `12`.
   - `resolveCanvasMetricFontSize(theme, delta = 0)`: mengembalikan `Math.max(9, Math.min(32, Math.round(resolveThemeBaseFontSize(theme) + delta)))`.
   - `resolveProportionalNamedFontSize(size, theme, fallbackSize = "small")`: menghitung `basePx = namedFontSize(size) || namedFontSize(fallbackSize) || 12` lalu menskalakan `Math.max(9, Math.min(32, Math.round(basePx * (resolveThemeBaseFontSize(theme) / 12))))`.
   - Perbarui `resolveTextFontSize(text, fallbackSize = "normal", theme = null)`:
     - Jika `typeof text?.fontSize === "number" && Number.isFinite(text.fontSize)` -> kembalikan `Math.max(8, Math.min(48, Math.round(text.fontSize)))` (override eksplisit selalu menang).
     - Jika `fallbackSize === "metric"` -> kembalikan `resolveThemeBaseFontSize(theme)` (default mengikuti `appSettings.fontSize`).
     - Selain itu -> pertahankan perilaku kompatibel `namedFontSize(text?.size ?? fallbackSize) || resolveThemeBaseFontSize(theme)`.
3. Terapkan pembaruan per painter di `chunk-HMHA733L.js`:
   - **`paintPosition(ctx, d, proj, theme)`:**
     - `const fs = resolveTextFontSize(d.text, "metric", theme);`
     - `const subFs = Math.max(9, fs - 1);`
     - `const headerGap = Math.max(7, Math.round(fs * 0.75));`
     - `const topY = Math.min(ey, sy, ty) - headerGap;`
     - Guard kepadatan: hitung `profitH = Math.abs(ty - ey)`, `lossH = Math.abs(sy - ey)`, `minZoneH = Math.round(subFs * 1.35) + 4`, `minZoneW = 48`. Hanya gambar `targetLabel()` jika `profitH >= minZoneH && w >= minZoneW`, dan hanya gambar `stopLabel()` jika `lossH >= minZoneH && w >= minZoneW`.
   - **`paintMeasureBox(ctx, d, proj, theme)`:**
     - Ganti `resolveTextFontSize(d.text, "normal")` -> `resolveTextFontSize(d.text, "metric", theme)`.
   - **`paintPriceNote(ctx, d, proj, theme)` & `paintPriceLabel(ctx, d, proj, theme)`:**
     - Ganti `resolveTextFontSize(text, "normal")` -> `resolveTextFontSize(text, "metric", theme)`.
   - **`paintFibRatios`, `paintRadialFib`, `paintMachFigure`:**
     - Gunakan `resolveProportionalNamedFontSize(d.numbersSize, theme, "small")`, `resolveProportionalNamedFontSize(d.labelsSize, theme, "small")`, dan `resolveProportionalNamedFontSize("small", theme, "small")`.
   - **`paintRegressionChannel(ctx, d, proj, theme)`:**
     - `fs = resolveCanvasMetricFontSize(theme, -1)`, tinggi badge dinamis `badgeH = Math.max(16, Math.round(fs * 1.45))`, `pad = Math.max(5, Math.round(fs * 0.45))`.
   - **`paintMagnifier` & `paintMagnifierNotice`:**
     - Chip timeframe `fs = resolveCanvasMetricFontSize(theme, -2)`, `chipH = Math.max(17, Math.round(fs * 1.6))`.
     - Notice loading `fs = resolveCanvasMetricFontSize(theme, -1)`.
   - **`paintPlacementHint`:**
     - `fs = resolveCanvasMetricFontSize(theme, -1)`, `pillH = Math.max(22, Math.round(fs * 2.1))`.
   - **`paintPattern`:**
     - Vertex & nama pattern `bold ${resolveCanvasMetricFontSize(theme, 0)}px ${theme.fontFamily}`, rasio kaki `${resolveCanvasMetricFontSize(theme, -1)}px ${theme.fontFamily}`.
   - **`paintInfoLine`:**
     - Ubah callsite `this.paintInfoLine(ctx, d, proj)` -> `this.paintInfoLine(ctx, d, proj, theme)` dan signature `paintInfoLine(ctx, d, proj, theme)`.
     - Gunakan `fs = resolveCanvasMetricFontSize(theme, -1)`, `monoFamily = theme?.monoFontFamily || "monospace"`, `ctx.font = \`${fs}px ${monoFamily}\``, serta tinggi kotak dinamis `bh = Math.max(18, Math.round(fs * 1.6))`.
   - **`paintTrendAngle`:**
     - Gunakan `fs = resolveCanvasMetricFontSize(theme, -1)`.
   - **Quick Measure (`paintLabel` di sekitar baris `15887`):**
     - Gunakan `fs = resolveCanvasMetricFontSize(theme, 0)`, `lh = Math.round(fs * 1.35)`, `h = lines.length * lh + 8`, dan `y + 4 + lh / 2 + i * lh`.
4. Perbarui `verifyVelaTextPatch(source)` dan `invalidateViteCacheIfNeeded()` untuk mengecek marker dan signature runtime `V6`.

---

## Workstream 3: Semantik Default Teks Manual vs Objek Metrik
**Target file:**
- `src/lib/components/DrawingTextPopover.svelte`
- `src/lib/components/Chart.svelte`
- `src/lib/services/drawingTextHelper.ts`

**Langkah:**
1. Teruskan prop `defaultFontSize={fontSize}` dari `Chart.svelte` ke `DrawingTextPopover.svelte`.
2. Di `DrawingTextPopover.svelte` (dan helper normalisasi teks saat user membuat/mengetik teks manual baru), gunakan `defaultFontSize` (yang berasal dari `appSettings.fontSize`) sebagai nilai awal bila `drawing.text?.fontSize` belum ada, lalu simpan ke `d.text.fontSize` saat user mengetik/menyimpan teks manual.
3. Audit seluruh jalur pembuatan objek metrik (`PositionTool`, `MeasureBox`, `PriceNote`, `PriceLabel`, termasuk Trading Plan / MCP plotting) untuk memastikan `text.fontSize` tidak diisi secara paksa saat inisialisasi default (biarkan `undefined` agar tetap reaktif terhadap `appSettings.fontSize`).

---

## Workstream 4: Pengujian Otomatis & Verifikasi QA
**Target file:**
- `tests/patchVelaDrawingText.test.ts`
- `tests/drawingTextHelper.test.ts`
- Test visual chrome / coordinator

**Skenario Uji Wajib:**
1. **Unit test patch V6 (`tests/patchVelaDrawingText.test.ts`):**
   - Idempotensi patch dari file mentah Vela `0.8.3` dan upgrade in-place dari V5 ke V6.
   - `resolveTextFontSize(undefined, "metric", { fontSize: 12 })` -> `12`, `{ fontSize: 15 }` -> `15`.
   - `resolveTextFontSize({ fontSize: 18 }, "metric", { fontSize: 12 })` -> `18` (override per objek menang).
   - `resolveProportionalNamedFontSize("small", { fontSize: 15 })` -> `15`, `("large", { fontSize: 15 })` -> `23`.
   - Verifikasi `paintInfoLine` menerima `theme`, memakai `theme.monoFontFamily`, dan menghitung `bh` dinamis.
   - Verifikasi guard `minZoneH` / `minZoneW` pada `paintPosition`.
2. **CI Checks:**
   - `node scripts/patch-vela-drawing-text.mjs`
   - `npm run check:vela-patch`
   - `npm test`
   - `npm run check`
   - `npx tsc --noEmit`
3. **Checklist QA Visual Manual (di layar 1080p dan simulasi skala 10px / 12px / 15px):**
   - Geser slider `Ukuran Font Presisi` di `Appearance > Tipografi & Skala` (sambil klik *Live Peek*): verifikasi `LONG · R:R`, `Target`, `Stop`, `InfoLine`, `Fib Retracement`, `Pattern`, `Regression Channel`, `Trend Angle`, dan `Quick Measure` langsung berubah ukuran serentak.
   - Uji 3 Long Position rapat di `ETHUSDT.P 15m` dan zoom out: verifikasi label `Target`/`Stop` sembunyi rapi saat zona terlalu sempit dan tidak saling menabrak.
   - Ganti `Font Angka & Kode (Monospace)` dan pastikan kotak `InfoLine` ikut berganti typeface.
   - Buat rectangle baru dengan teks manual pada `14px`, lalu turunkan slider UI ke `11px`: teks manual rectangle tetap `14px`, sedangkan `LONG · R:R` turun ke `11px`.
   - Ekspor `capture_chart_snapshot` dan pastikan ukuran font pada gambar ekspor identik dengan kanvas aktif.
