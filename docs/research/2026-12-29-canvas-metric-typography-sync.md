# Riset Sinkronisasi Tipografi Metrik Kanvas `@luxalgo/vela@0.8.3`

Tanggal: 29 Desember 2026
Konteks: `trawangan` v0.80.0 (`@luxalgo/vela@0.8.3`, `scripts/patch-vela-drawing-text.mjs` V5, `TypographySubTab.svelte`, `chartVisualChromeCoordinator.ts`)

## 1. Latar Belakang Masalah
Pada chart aktif (contoh kasus: 3 setup Long Position bertumpuk di `ETHUSDT.P 15m`), teks bawaan alat posisi (`LONG · R:R 3.28`, `Target +4.85%`, `Stop -1.48%`) tampil lebih besar dan jomplang dibandingkan:
- Skala sumbu harga dan waktu (`12px`, mengikuti `appSettings.fontSize`).
- Label teks manual pada rectangle (`1H OB Bear`, `4H FVG Bear`, `12px`).
- Badge price scale (`TARGET (+3.28R)`, `TP2`, `ENTRY`, `STOP`).

Selain ukuran yang tidak selaras, ketika pengguna mengubah slider **Ukuran Font Presisi** (`appSettings.fontSize`) di `Pengaturan > Tampilan > Tipografi & Skala`, sebagian besar label metrik dan anotasi otomatis di kanvas tidak ikut berubah.

## 2. Audit Menyeluruh `ctx.font` di `chunk-HMHA733L.js`

Seluruh teks di kanvas `@luxalgo/vela@0.8.3` saat ini terbagi dalam 4 jalur terpisah:

| Jalur | Sumber Ukuran Font Saat Ini | Lokasi di `chunk-HMHA733L.js` | Cakupan Elemen | Masalah Utama |
| :--- | :--- | :--- | :--- | :--- |
| **A. Sudah Sinkron** | `scene.style.fontSize` (dari `themeObj.fontSize` = `appSettings.fontSize`) | `10434`, `10835`, `10900` | Price Scale, Time Scale, Crosshair Label | Sudah sinkron, menjadi acuan baseline. |
| **B. Fallback `"normal"` (`14px`)** | `resolveTextFontSize(d.text, "normal")` | `12938-12940` (`paintMeasureBox`), `12974-12985` (`paintPosition`), `13443` (`paintPriceNote`), `13502` (`paintPriceLabel`) | Long/Short Position (`14px` header, `13px` Target/Stop/LossSize), Date & Price Range, Price Note, Price Label | Saat `d.text.fontSize` tidak diset, selalu jatuh ke `14px` (lebih besar dari default UI `12px`) dan tidak reaktif terhadap `appSettings.fontSize`. |
| **C. Hardcoded Piksel & Dimensi Statis** | Konstanta piksel tetap (`10px`, `11px`, `12px`) | `13018` (`paintRegressionChannel`), `13113` & `13217` (`paintMagnifier`), `13229` (`paintPlacementHint`), `13576`/`13587`/`13605` (`paintPattern`), `13675` (`paintInfoLine`), `13732` (`paintTrendAngle`), `15889` (Quick Measure) | Badge `R²`, chip/notice Magnifier, pill Placement Hint, vertex/rasio/nama Pattern, kotak Info Line (`11px monospace` tanpa `theme`), derajat Trend Angle, kotak Quick Measure | Mengabaikan `appSettings.fontSize`; tinggi badge statis (`bh = 18`, `16`, `chipH = 17`, `pillH = 24`, `lh = 16`) berisiko memotong teks jika font dibesarkan ke `14px-16px`; `paintInfoLine` mengabaikan `fontFamilyMono`. |
| **D. Enum `namedFontSize` Tanpa Skala** | `namedFontSize(d.numbersSize / d.labelsSize / "small")` | `12769-12770` (`paintFibRatios`), `12794` (`paintRadialFib`), `12874` (`paintMachFigure`) | Fib Retracement/Extension/Channel, Gann Square, Radial Fib, Mach Figure | Terkunci di tangga fixed `10/12/14/18/28` tanpa skala terhadap `theme.fontSize`. |

### Temuan Tambahan di Kode `trawangan`
1. **`ChartVisualChromeCoordinator` (`src/lib/services/chartVisualChromeCoordinator.ts:218-230`):**
   - Sudah meneruskan `fontSize: Math.max(9, Math.min(32, Math.round(snap.fontSize)))` dan `fontFamily: resolveCanvasFontFamily()` ke `themeObj`.
   - Belum meneruskan `monoFontFamily` (`--font-mono`) ke `themeObj`.
2. **`drawingTextHelper.ts` (`src/lib/services/drawingTextHelper.ts`):**
   - `DEFAULT_DRAWING_FONT_SIZE` bernilai statis `12`, sehingga teks manual baru belum mengambil nilai awal dari `appSettings.fontSize` saat dibuat.
3. **`paintPosition` (`chunk-HMHA733L.js:12978-12985`):**
   - Tidak memiliki guard minimum tinggi/lebar zona; pada zona sempit atau 3 setup bertumpuk, `Target +...%` dan `Stop -...%` tetap dipaksa digambar dan bertabrakan dengan label lain.
   - Offset header `topY = Math.min(ey, sy, ty) - 9` statis (kurang lega saat `fs >= 14`).

## 3. Keputusan Hasil `/grill-with-docs` (Q1 sampai Q8)
1. **Q1 (Baseline Tunggal):** Seluruh teks metrik kanvas diturunkan otomatis dari `appSettings.fontSize` (`theme.fontSize`) dengan skala proporsional/clamp, tanpa menambah slider terpisah di Settings.
2. **Q2 (Override Per-Objek):** `d.text.fontSize` tetap menang jika diset secara eksplisit pada objek; bila kosong/tidak diset, otomatis mengikuti baseline global `theme.fontSize`.
3. **Q3 (Cakupan Penuh):** Semua grup tool kanvas yang masih *hardcoded* diseragamkan sekaligus melalui helper terpusat di `scripts/patch-vela-drawing-text.mjs` (upgrade `V5 -> V6`).
4. **Q4 (Guard Kepadatan Position):** `paintPosition` menyembunyikan label `Target`/`Stop` saat tinggi zona tidak mencukupi (`zoneH < lh + 4`) atau lebar terlalu sempit, dengan jarak header proporsional terhadap `fs`.
5. **Q5 (Fibo/Gann/Mach + Quick Measure):** `paintFibRatios`, `paintRadialFib`, dan `paintMachFigure` diskalakan proporsional dengan faktor `theme.fontSize / 12` (clamp `9-32`), dan Quick Measure (`15889`) ikut baseline global.
6. **Q6 (Badge Dinamis + `monoFontFamily`):** Tinggi/padding kotak badge (`paintInfoLine`, `paintRegressionChannel`, `paintMagnifier`, `paintPlacementHint`, Quick Measure) dihitung dinamis dari `fs`; `monoFontFamily` (`--font-mono`) diteruskan melalui `themeObj` dan dipakai oleh `paintInfoLine`.
7. **Q7 (Semantik Teks Manual vs Metrik):** Teks manual baru mengambil nilai awal dari `appSettings.fontSize` saat dibuat lalu terkunci di `d.text.fontSize`; objek metrik (termasuk Position hasil plot Trading Plan / MCP) membiarkan `d.text.fontSize` `undefined` secara default agar selalu dinamis.
8. **Q8 (Dokumentasi Domain):** Definisi **Adaptive UI Typography Scale** di `GLOSSARY.md` diperluas dan `ADR-0039` diamandemen untuk mencatat perluasan patch `V6`.
