import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { IDX_INDEX_TUPLES, IDX_STOCK_TUPLES } from '../src/lib/data/idxCatalog';
import {
  getSearchResultKey,
  parseAdaptiveSymbol,
  SymbolSearchEngine,
} from '../src/lib/services/market/symbolSearchService';
import { resolveCoinLogoUrl } from '../src/lib/services/symbolLogoService';
import type { MarketProviderAdapter } from '../src/lib/services/market/types';

describe('IDX Complete Catalog & Search Integration Suite (#247)', () => {
  describe('1. Katalog Statis Kompak Emiten IDX (~900+ .JK)', () => {
    test('memuat >= 900 emiten saham IDX valid tanpa duplikat ticker dan mencakup indeks ^JKSE serta ^JKLQ45', () => {
      assert.ok(
        IDX_STOCK_TUPLES.length >= 900,
        `Katalog IDX minimal harus memuat 900 emiten, saat ini: ${IDX_STOCK_TUPLES.length}`
      );

      const seenTickers = new Set<string>();
      for (const [ticker, name] of IDX_STOCK_TUPLES) {
        assert.match(ticker, /^[A-Z]{4}$/, `Ticker IDX tidak valid: ${ticker}`);
        assert.ok(name.trim().length > 0, `Nama emiten kosong untuk ticker ${ticker}`);
        assert.equal(seenTickers.has(ticker), false, `Terdapat ticker duplikat di katalog IDX: ${ticker}`);
        seenTickers.add(ticker);
      }

      const requiredTickers = [
        'BBTN',
        'BBCA',
        'BBRI',
        'BMRI',
        'BBNI',
        'TLKM',
        'ASII',
        'GOTO',
        'BREN',
        'AMMN',
        'PANI',
        'AADI',
        'CDIA',
        'ADRO',
        'BRIS',
        'ARTO',
        'CUAN',
      ];
      for (const ticker of requiredTickers) {
        assert.equal(seenTickers.has(ticker), true, `Emiten wajib ${ticker} belum ada di katalog IDX`);
      }

      const indexSymbols = IDX_INDEX_TUPLES.map(([sym]) => sym);
      assert.equal(indexSymbols.includes('^JKSE'), true, 'Indeks ^JKSE wajib ada di katalog IDX');
      assert.equal(indexSymbols.includes('^JKLQ45'), true, 'Indeks ^JKLQ45 wajib ada di katalog IDX');
    });
  });

  describe('2. Lazy Hydration & Pencarian Katalog IDX di SymbolSearchEngine', () => {
    test('tidak menghidrasi 900+ emiten IDX saat konstruksi awal, dan hanya memuat on-demand saat pencarian IDX/umum dijalankan', async () => {
      const engine = new SymbolSearchEngine();
      assert.equal(engine.isIdxCatalogLoaded(), false, 'Startup tidak boleh langsung memuat 900+ entri IDX');

      // Pencarian khusus Binance USDT tidak boleh memicu lazy-load katalog IDX
      await engine.search('BTC', { exchange: 'binance', quoteAsset: 'USDT' });
      assert.equal(engine.isIdxCatalogLoaded(), false, 'Pencarian Binance USDT tidak perlu memuat katalog IDX');

      // Pencarian BBTN memicu lazy-load dan mengembalikan BBTN.JK
      const bbtnResults = await engine.search('BBTN');
      assert.equal(engine.isIdxCatalogLoaded(), true, 'Katalog IDX wajib ter-load setelah pencarian BBTN');
      const bbtn = bbtnResults.find((r) => r.symbol === 'BBTN.JK');
      assert.ok(bbtn, 'BBTN.JK harus ditemukan di hasil pencarian');
      assert.equal(bbtn?.baseAsset, 'BBTN');
      assert.equal(bbtn?.quoteAsset, 'IDR');
      assert.equal(bbtn?.provider, 'Yahoo Finance');
      assert.equal(bbtn?.type, 'spot');
    });

    test('pencarian lokal setelah hidrasi mendukung ticker, prefix, nama perusahaan, dan ^JKLQ45 dalam < 25ms tanpa duplikat key', async () => {
      const engine = new SymbolSearchEngine();
      await engine.ensureIdxCatalogLoaded();

      const t0 = performance.now();
      const byName = engine.searchLocal('Bank Tabungan Negara', { exchange: 'yahoo', quoteAsset: 'IDR' });
      const elapsed = performance.now() - t0;
      assert.ok(byName.some((r) => r.symbol === 'BBTN.JK'), 'Pencarian nama perusahaan harus menemukan BBTN.JK');
      assert.ok(elapsed < 25, `Pencarian katalog IDX lokal terlalu lambat: ${elapsed.toFixed(2)}ms`);

      const byPrefix = engine.searchLocal('BBT', { exchange: 'yahoo', quoteAsset: 'IDR' });
      assert.ok(byPrefix.some((r) => r.symbol === 'BBTN.JK'), 'Pencarian prefix BBT harus menemukan BBTN.JK');

      const lq45 = engine.searchLocal('LQ45', { exchange: 'yahoo', quoteAsset: 'IDR' });
      assert.ok(lq45.some((r) => r.symbol === '^JKLQ45'), 'Pencarian LQ45 harus menemukan ^JKLQ45');

      const allIdx = await engine.search('', { exchange: 'yahoo', quoteAsset: 'IDR' });
      assert.ok(allIdx.length >= 970, `Seluruh instrumen IDX + indeks harus >= 970, saat ini: ${allIdx.length}`);

      const keys = allIdx.map((item) => getSearchResultKey(item));
      assert.equal(new Set(keys).size, keys.length, 'Seluruh hasil katalog IDX wajib memiliki key unik');
    });
  });

  describe('3. Dynamic Synthetic Fallback .JK & Adaptive Quote Parsing', () => {
    test('parseAdaptiveSymbol mengenali simbol IDX .JK serta indeks ^JKSE dan ^JKLQ45 sebagai IDR', () => {
      const bbtn = parseAdaptiveSymbol('BBTN.JK');
      assert.equal(bbtn.baseAsset, 'BBTN');
      assert.equal(bbtn.quoteAsset, 'IDR');
      assert.equal(bbtn.cleanSymbol, 'BBTN.JK');
      assert.equal(bbtn.isQuoteExplicit, true);
      assert.equal(bbtn.isPerp, false);

      const lq45 = parseAdaptiveSymbol('^JKLQ45');
      assert.equal(lq45.baseAsset, 'JKLQ45');
      assert.equal(lq45.quoteAsset, 'IDR');
      assert.equal(lq45.cleanSymbol, '^JKLQ45');
      assert.equal(lq45.isQuoteExplicit, true);
    });

    test('mensintesis fallback Yahoo Finance .JK untuk kueri 4 huruf .JK yang belum ada di katalog (mis. IPO baru)', async () => {
      const engine = new SymbolSearchEngine();
      const emptyYahoo: MarketProviderAdapter = {
        id: 'yahoo',
        name: 'Yahoo Finance',
        fetchTicker: async () => ({} as any),
        fetchBatchTickers: async () => ({}),
        fetchCandles: async () => [],
        searchSymbols: async () => [],
      };
      engine.registerAdapter(emptyYahoo);

      const results = await engine.search('ZZYX.JK');
      const synthetic = results.find((r) => r.symbol === 'ZZYX.JK' && r.provider === 'Yahoo Finance');
      assert.ok(synthetic, 'Kueri ZZYX.JK harus menghasilkan fallback sintetis Yahoo Finance');
      assert.equal(synthetic?.baseAsset, 'ZZYX');
      assert.equal(synthetic?.quoteAsset, 'IDR');
      assert.equal(synthetic?.type, 'spot');
      assert.equal(
        results.some((r) => r.symbol.includes('.JKUSDT') || r.symbol.includes('.JKIDR')),
        false,
        'Kueri .JK tidak boleh bocor menjadi pasangan kripto .JKUSDT / .JKIDR'
      );

      const yahooScoped = await engine.search('ZZYX', { exchange: 'yahoo' });
      assert.ok(
        yahooScoped.some((r) => r.symbol === 'ZZYX.JK' && r.provider === 'Yahoo Finance'),
        'Kueri 4 huruf pada exchange yahoo juga wajib menyediakan fallback ZZYX.JK'
      );
    });
  });

  describe('4. Logo Indeks IDX, Pagination 60 Baris & Konsistensi Badge DELAYED 15M', () => {
    test('resolveCoinLogoUrl mengenali ^JKLQ45 sebagai market-index Indonesia (bendera ID)', () => {
      const lq45 = resolveCoinLogoUrl('JKLQ45', { symbol: '^JKLQ45', provider: 'Yahoo Finance' });
      assert.equal(lq45.assetClass, 'market-index');
      assert.equal(lq45.primary, '/icons/flags/id.svg');
    });

    test('SymbolSearchModal membatasi render awal (<= 60 baris), menampilkan indikator total cocok, memuat katalog IDX lazy, dan jujur menampilkan badge DELAYED 15M', () => {
      const modalSrc = fs.readFileSync(
        path.resolve('src/lib/components/SymbolSearchModal.svelte'),
        'utf8'
      );
      const headerSrc = fs.readFileSync(
        path.resolve('src/lib/components/Header.svelte'),
        'utf8'
      );
      const statusBarSrc = fs.readFileSync(
        path.resolve('src/lib/components/StatusBar.svelte'),
        'utf8'
      );

      const searchServiceSrc = fs.readFileSync(
        path.resolve('src/lib/services/market/symbolSearchService.ts'),
        'utf8'
      );

      assert.match(modalSrc, /ensureIdxCatalogLoaded/, 'Modal harus memicu lazy-load katalog IDX saat dibuka');
      assert.match(modalSrc, /executeSymbolSearchPlan/, 'Modal harus mendelegasikan perencanaan kueri ke SymbolSearchService');
      assert.match(searchServiceSrc, /\^JKLQ45/, 'Filter kategori IDX di SymbolSearchService harus menyertakan ^JKLQ45');
      assert.match(modalSrc, /DEFAULT_VISIBLE_LIMIT\s*=\s*60/, 'Modal wajib membatasi slice render awal maksimal 60 baris');
      assert.match(modalSrc, /visibleAssets/, 'Loop render modal wajib memakai visibleAssets yang terpaginasi');
      assert.match(modalSrc, /groupedAssets\.length/, 'Modal wajib menampilkan indikator total aset yang cocok');

      // Konsistensi badge DELAYED 15M di baris modal Yahoo/IDX, banner modal, Header, dan StatusBar
      assert.match(modalSrc, /item\.provider\s*===\s*'Yahoo Finance'.*DELAYED 15M|DELAYED 15M/s);
      const delayedMatches = modalSrc.match(/DELAYED 15M/g) || [];
      assert.ok(
        delayedMatches.length >= 2,
        `SymbolSearchModal harus menampilkan badge DELAYED 15M pada banner dan baris hasil Yahoo/IDX (ditemukan: ${delayedMatches.length})`
      );
      assert.match(headerSrc, /DELAYED 15M/);
      assert.match(statusBarSrc, /DELAYED 15M/);
    });
  });
});
