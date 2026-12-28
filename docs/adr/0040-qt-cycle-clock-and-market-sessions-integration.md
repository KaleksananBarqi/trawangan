---
status: accepted
date: 2026-12-28
---

# ADR-0040: QT Cycle Clock Terintegrasi di MarketSessionsPill (Stateless Time-Only & 1:1 dengan QuarterlyTheory.pine)

`trawangan` menyatukan **QT Cycle Clock** (7 lapis siklus fraktal Quarterly Theory + milestone `True Opens`, `Best NY 90m`, `Macro Windows`, dan `ICT Silver Bullet`) ke dalam `MarketSessionsPill` yang sudah ada di `StatusBar` (default menyala via `showQuarterlyTheory: true`, dapat dimatikan pengguna) menggunakan modul kalkulasi murni waktu (*stateless/time-only*) yang menyalin persis rumus `QuarterlyTheory.pine` (`src/lib/data/indicatorPresets.ts`).

Keputusan ini menjaga batas tegas antara **QT Cycle Clock** (siklus waktu algoritmik NY 24 jam, `Friday (Non-Q)` pada baris Weekly, dan transisi `Weekend` menuju `Weekly Q1` Minggu `18:00 NY`) dengan **Exchange Session Hours** (jam operasional bursa saham fisik TSE/LSE/NYSE di `worldClockService.ts`), sekaligus menjaga `trawangan` tetap general-purpose tanpa coupling ke data OHLCV chart maupun preset CLI eksternal (`smc-prompt-cli`).

## Considered Options

1. **Pill Terpisah di `StatusBar`:** Ditolak karena `StatusBar` (`height: 26px`) sudah memuat `NextEventPill`, kalender, `MarketSessionsPill`, `TimezonePickerPill`, dan toggle `RTH/ETH`; menambah pill baru mempersempit ruang horizontal dan memecah urusan waktu pasar menjadi dua kontrol terpisah.
2. **Price-Aware QT Widget (membaca OHLCV chart aktif untuk status Discount/Premium `True Open` & `Asia Q1 Range`):** Ditolak untuk arsitektur jam status karena mengikat komponen global `StatusBar` ke siklus hidup fetch/resampling chart aktif dan berisiko tidak konsisten antar-timeframe/sel multi-chart; level harga tetap menjadi tanggung jawab indikator chart `quarterly-theory-smc`.
3. **Menampilkan Rekomendasi Preset `smc-prompt-cli` & Label Kaku AMDX/XAMD:** Ditolak karena pengguna umum `trawangan` tidak selalu memakai `smc-prompt-cli` dan pelabelan kaku AMDX/XAMD per kuartal rentan bias konfirmasi; UI hanya menampilkan fakta siklus netral (`Q1–Q4`, `Fri`, `Weekend`) serta milestone waktu yang terukur.

## Consequences

- **Satu Sumber Rumus Waktu QT:** `quarterlyTheoryService.ts` harus menjaga kesesuaian 1:1 dengan rumus 7 lapis pada `QuarterlyTheory.pine` (termasuk pergeseran awal hari trading `18:00 NY`, definisi `wMonth`/`monDom` untuk `Yearly`/`Quarterly`/`Monthly`, dan palet warna Okabe-Ito `Q1–Q4` / `Non-Q`) sehingga status di `StatusBar` tidak pernah berselisih dengan pane indikator di kanvas.
- **Zero Overhead pada Chart Engine:** Evaluasi QT berjalan murni dari `Date` (`uiClockService.subscribeSecond` yang sudah dipakai `MarketSessionsPill`) tanpa query OHLCV maupun komunikasi Web Worker.
- **Fallback Bersih Saat Dimatikan:** Ketika `showQuarterlyTheory` dimatikan di `Settings → General → Market Sessions` atau footer popover, `MarketSessionsPill` kembali sepenuhnya ke tampilan **Exchange Session Hours** bawaan tanpa menyisakan UI QT.
