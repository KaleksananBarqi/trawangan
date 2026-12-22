# ADR-0036: Synthetic Formula Expression Engine dan Cross-Provider Spread Charting

- **Status**: Accepted
- **Date**: 2026-12-22
- **Related**: [[ADR-0021]] (Yahoo Finance & Dynamic Feeder Routing), [[ADR-0024]] (Crypto Macro Index & Synthetic Basket Feeder), [[ADR-0027]] (Drawing Scope & Active Plan Ownership)

## Context
Trader membutuhkan grafik rasio, spread, dan basket lintas bursa secara instan langsung dari `SymbolSearchModal` (`Ctrl+K`) seperti `BTC/XAU`, `AAPL/VIX`, `(AAPL + GOOGL + AMZN + FB)^4`, atau `BINANCE:BTCUSDT / YAHOO:GC=F` tanpa bergantung pada LLM atau konfigurasi backend tambahan.

## Decisions
1. **Namespace Provider Khusus (`providerId = 'formula'`)**:
   - Identitas kanonik disimpan dalam format `formula:<normalized_expression>` agar operator matematika (`+`, `-`, `*`, `/`, `^`, `(`, `)`) tidak terpotong oleh normalisasi simbol reguler, dan terisolasi bersih di Watchlist, Workspace Persistence, serta Exchange-Aware Drawing Isolation.
2. **Parser AST Deterministik Tanpa LLM**:
   - `formulaExpressionEngine.ts` menggunakan tokenizer sadar-konteks (membedakan `^` eksponen vs awalan indeks Yahoo `^VIX`, serta `:` untuk prefix bursa dikenal) dan recursive-descent parser dengan presedensi standar.
   - Disambiguasi `/` otomatis mempertahankan pair bursa tunggal normal (`BTC/USDT`, `ETH/BTC`, `SOL/IDR`) di pencarian native, sedangkan rasio lintas aset (`BTC/XAU`, `AAPL/VIX`) atau ekspresi beroperator mengaktifkan Mode Formula.
3. **Sintesis OHLC Berbasis Interval Arithmetic**:
   - Perhitungan `high/low` naif (`A.high / B.high`) salah secara matematis untuk pembagian dan pengurangan. `formulaMath.ts` mempropagasi interval `[min, max]` dari bawah ke atas AST sehingga rasio `A / B` menghasilkan wick akurat (`high >= A.high / B.low`, `low <= A.low / B.high`).
4. **Cross-Market Carry-Forward Alignment**:
   - Saat menggabungkan aset kripto 24/7 dengan instrumen jam bursa (TradFi Yahoo/MT5/Dukascopy), timeline diselaraskan ke union timestamp dengan membawa harga penutupan terakhir (*forward-fill*) selama pasar leg terkait tutup. Metadata `isMarketClosed` diteruskan ke Header tooltip agar pengguna tahu status carry-forward.
5. **Batas Keamanan & Read-Only Execution Guard**:
   - Maksimal **6 leg simbol unik** per formula dan kedalaman AST maksimal **16** untuk mencegah fan-out jaringan berlebihan.
   - `OrderExecutionTab` dan `derivativesTelemetryService` otomatis menonaktifkan eksekusi order serta polling OI/Funding pada `providerId === 'formula'`.

## Consequences
- Formula sintetis memperoleh paritas penuh dengan terminal charting (timeframe switching, Pine Script v6, drawings terisolasi, watchlist polling, workspace persistence).
- Native Volume otomatis disembunyikan untuk grafik formula karena volume sintetis tidak merepresentasikan likuiditas tunggal.
