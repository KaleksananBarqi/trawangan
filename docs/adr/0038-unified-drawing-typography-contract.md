# 0038. Kontrak Tipografi Teks Drawing Terpadu dan Batas Renderer `@luxalgo/vela`

## Status
Diterima (*Accepted*), 26 Desember 2026. Batasan renderer `@luxalgo/vela@0.8.3` dan pengaturan UI ganda (*dual-UI*) pada dokumen ini diperluas dan digantikan oleh [ADR-0039](./0039-unified-drawing-text-editor-and-vela-renderer-patch.md).

## Konteks
Pengguna, `DrawingTemplateService`, `Local MCP Bridge` ([ADR-0034](./0034-local-mcp-bridge-and-read-only-context-isolation.md)), dan `Rembug` ([ADR-0035](./0035-rembug-in-app-ai-chat-and-custom-llm-hub.md)) membutuhkan kontrol tipografi teks drawing yang seragam (ukuran font, bold, italic, warna, alignment, serta background/border opsional) lintas seluruh alat gambar ber-teks (`text`, `note`, `callout`, `hline`, `trendline`, `box`, `parallelchannel`, `fibretracement`, dll.).

Inspeksi lokal pada `@luxalgo/vela@0.8.3` (`chunk-HMHA733L.js` dan `chunk-KWI3YDBW.js`) menemukan tiga keterbatasan penting:
1. **`namedFontSize(size)` hanya menerima enum string:** `'tiny'` (10px), `'small'` (12px), `'normal'` (14px), `'large'` (18px), dan `'huge'` (28px). Nilai lain (termasuk angka piksel seperti `24`) mengembalikan **`0`**, membuat teks menghilang dari kanvas.
2. **`paintLabel(ctx, d, proj, theme)` hanya membaca** `text.value`, `text.size` (lewat `namedFontSize`), `text.bold`, `text.italic`, dan `text.color`. Renderer label native belum membaca `text.fontSize`, `text.backgroundColor`, `text.backgroundOpacity`, `text.borderColor`, atau `text.borderWidth`, serta masih memakai posisi/alignment tetap dari `labelLayout(d, proj)` untuk `paintLabel`.
3. **Mismatch properti lama:** `chartDrawingController.ts` sebelumnya menulis `halign: 'center'`, `valign: 'middle'`, dan `align: 'center'` alih-alih `hAlign: 'center'` / `vAlign: 'center'` sesuai interface `DrawingText` Vela. Selain itu, `mcpHostAdapter.ts` sebelumnya menimpa `patch.text` secara penuh saat pembaruan parsial, dan `priceScaleLabelService.ts` hanya membaca `d.text?.content`.

## Pilihan yang Dipertimbangkan
1. **Memodifikasi `node_modules/@luxalgo/vela` secara langsung:** Ditolak karena rapuh terhadap pembaruan paket dan melanggar reproduksibilitas build.
2. **Menambahkan overlay canvas 2D duplikat untuk menggambar ulang seluruh label:** Ditolak sementara karena rawan *desync* terhadap rotasi `trendline`/`ray`, *pan/zoom*, urutan *z-index*, dan ekspor screenshot `capture_chart_snapshot` serta menambah kompleksitas render loop.
3. **Kontrak `NormalizedDrawingText` terpadu + sinkronisasi dua arah `fontSize ↔ size` + pemetaan `style` opt-in (Dipilih):** Menjaga kompatibilitas native Vela tanpa modifikasi `node_modules`, menyiapkan seluruh data tipografi secara kanonikal di SQLite/Template/MCP/Rembug, dan langsung memetakan properti yang sudah didukung renderer native.

## Keputusan Arsitektur
1. **Single Normalizer (`src/lib/services/drawingTextHelper.ts`):**
   - Seluruh jalur tulis (`ChartDrawingController`, `DrawingTemplateService`, `mcpBridgeService`, `mcpHostAdapter`, dan UI) wajib melewati `normalizeDrawingText(raw, existing?)`.
   - `text.size` **selalu** dijamin berupa enum valid Vela (`'tiny' | 'small' | 'normal' | 'large' | 'huge' | 'auto'`) yang disinkronkan dua arah dengan `text.fontSize` (`8–48` px): `<=10 → tiny`, `11–12 → small`, `13–15 → normal`, `16–20 → large`, `>=21 → huge`.
   - Input legacy (`content`, `halign`, `valign: 'middle'`, `align`, dan angka pada `size`) dinormalisasi otomatis ke `value`, `hAlign`, `vAlign`, `fontSize`, dan `size`.
   - *Partial merge* terhadap `existing` wajib menjaga `value` dan properti tipografi lain yang tidak dikirim.
2. **Perilaku `box` Transparan & `context_zone` Tetap Utuh:**
   - Kotak (`box`) biasa tetap default transparan (`fillColor: 'transparent'`) **kecuali** pengguna atau agen secara eksplisit menyetel `text.backgroundColor` non-transparan.
   - `metadata.role === 'context_zone'` tetap mempertahankan alignment pinggirnya dan tidak dipaksa rata tengah.
   - Untuk tipe bentuk/anotasi yang mendukung `style` (seperti `box`), `resolveDrawingStylePatchFromText()` memetakan `backgroundColor`, `backgroundOpacity`, `borderColor`, dan `borderWidth` secara opt-in ke `drawing.style`.
3. **Template Tanpa Menghapus Teks Eksisting:**
   - `buildPatchFromTemplate()` tetap tidak menyertakan `text` ketika `includeText === false`.
   - Ketika `includeText === true`, seluruh gaya tipografi template diterapkan, namun `existingDrawing.text.value` yang non-kosong selalu dipertahankan (`template.text.value` hanya menjadi default saat drawing belum memiliki teks).
4. **UI Seragam & Kontrak MCP/Rembug:**
   - `selected-drawing-bar` di `Chart.svelte` menyediakan kontrol cepat (preset `10–48`, input angka `8–48`, Bold, Italic, color picker) serta popover `DrawingTextPopover.svelte` (isi teks, slider ukuran, B/I, warna, background/opacity, border, `hAlign`/`vAlign`) untuk seluruh `TEXT_CAPABLE_DRAWING_TYPES`.
   - `src-tauri/src/mcp/catalog.rs` mengekspos `DrawingTextInput` (`Plain(String)` | `Rich(DrawingTextSpec)`) sebagai *single source of truth* untuk `Local MCP Bridge` dan `Rembug`, sehingga keduanya dapat membaca dan memperbarui tipografi secara parsial.

## Konsekuensi & Batasan Jujur
- **Rendering saat ini di `@luxalgo/vela@0.8.3`:**
  - Ukuran font langsung ter-render dalam 5 tangga diskrit Vela (`10, 12, 14, 18, 28` px), sementara nilai eksak `fontSize` (`8–48` px) tetap tersimpan utuh di state, template, dan SQLite sehingga siap dirender *pixel-exact* begitu renderer Vela mendukung `fontSize` angka.
  - Properti `bold`, `italic`, dan `color` ter-render langsung di seluruh label Vela.
  - Properti `backgroundColor`/`backgroundOpacity`/`borderColor`/`borderWidth` ter-render langsung pada tipe bentuk ber-`style` (`box` dll.), namun belum membingkai label teks melayang pada `hline`/`trendline`/`text` hingga renderer `paintLabel` Vela mendukungnya.
  - `hAlign`/`vAlign` tersimpan kanonikal (`'center'` bukan `'middle'`) dan dipakai oleh tipe yang sudah menghormati alignment; `paintLabel` native Vela masih memakai layout tetap untuk `hline`/`trendline`/`text`.
- **Nol regresi:** `node_modules` tidak disentuh, teks tidak pernah hilang menjadi `0px`, `context_zone` tetap aman, dan pembaruan parsial dari UI maupun AI tidak menghapus isi teks manual pengguna.
