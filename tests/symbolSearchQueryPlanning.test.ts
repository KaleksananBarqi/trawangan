import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  executeLocalSymbolSearchPlan,
  executeSymbolSearchPlan,
  filterSearchResultsByCategory,
  resolveCategorySearchPlan,
} from '../src/lib/services/market/symbolSearchService';
import type { MarketSearchResult } from '../src/lib/types/market';

const SAMPLE_ITEMS: MarketSearchResult[] = [
  { symbol: 'BTCUSDT', baseAsset: 'BTC', quoteAsset: 'USDT', displayName: 'Bitcoin', type: 'spot', provider: 'Binance Official' },
  { symbol: 'EURUSD', baseAsset: 'EUR', quoteAsset: 'USD', displayName: 'Euro USD', type: 'spot', provider: 'Dukascopy Feed Custom Label' },
  { symbol: 'XAUUSD', baseAsset: 'XAU', quoteAsset: 'USD', displayName: 'Gold', type: 'spot', provider: 'Dukascopy Bank' },
  { symbol: 'GBPUSDm', baseAsset: 'GBP', quoteAsset: 'USD', displayName: 'Pound', type: 'spot', provider: 'MetaTrader 5 Bridge' },
  { symbol: 'BBCA.JK', baseAsset: 'BBCA', quoteAsset: 'IDR', displayName: 'BCA', type: 'spot', provider: 'Yahoo Feed' },
  { symbol: 'GC=F', baseAsset: 'GC', quoteAsset: 'USD', displayName: 'Gold Futures', type: 'spot', provider: 'Yahoo Finance' },
  { symbol: 'TOTAL', baseAsset: 'TOTAL', quoteAsset: 'USD', displayName: 'Total Crypto Cap', type: 'index', provider: 'Macro Composite Feed' },
];

describe('SymbolSearchService Query Planning & Filtering (#277)', () => {
  test('1. resolveCategorySearchPlan memetakan seluruh 6 kategori secara kanonikal', () => {
    assert.deepEqual(resolveCategorySearchPlan('all', 'mt5'), {
      effectiveExchange: 'mt5',
      effectiveQuote: 'all',
      normalizedSelectedExchange: 'mt5',
    });
    assert.deepEqual(resolveCategorySearchPlan('idx', 'binance'), {
      effectiveExchange: 'yahoo',
      effectiveQuote: 'IDR',
      normalizedSelectedExchange: 'yahoo',
    });
    assert.deepEqual(resolveCategorySearchPlan('forex', 'binance'), {
      effectiveExchange: 'all',
      effectiveQuote: 'all',
      normalizedSelectedExchange: 'all',
    });
    assert.deepEqual(resolveCategorySearchPlan('forex', 'dukascopy'), {
      effectiveExchange: 'dukascopy',
      effectiveQuote: 'all',
      normalizedSelectedExchange: 'dukascopy',
    });
    assert.deepEqual(resolveCategorySearchPlan('metals_indices', 'mt5'), {
      effectiveExchange: 'all',
      effectiveQuote: 'USD',
      normalizedSelectedExchange: 'all',
    });
    assert.deepEqual(resolveCategorySearchPlan('macro', 'yahoo'), {
      effectiveExchange: 'macro',
      effectiveQuote: 'all',
      normalizedSelectedExchange: 'all',
    });
    assert.deepEqual(resolveCategorySearchPlan('crypto', 'mt5'), {
      effectiveExchange: 'all',
      effectiveQuote: 'all',
      normalizedSelectedExchange: 'all',
    });
  });

  test('2. filterSearchResultsByCategory memakai canonical providerId walau label provider UI bervariasi', () => {
    const crypto = filterSearchResultsByCategory(SAMPLE_ITEMS, 'crypto');
    assert.deepEqual(crypto.map((i) => i.symbol), ['BTCUSDT']);

    const forex = filterSearchResultsByCategory(SAMPLE_ITEMS, 'forex');
    assert.deepEqual(forex.map((i) => i.symbol), ['EURUSD', 'XAUUSD', 'GBPUSDm']);

    const macro = filterSearchResultsByCategory(SAMPLE_ITEMS, 'macro');
    assert.deepEqual(macro.map((i) => i.symbol), ['TOTAL']);

    const idx = filterSearchResultsByCategory(SAMPLE_ITEMS, 'idx');
    assert.deepEqual(idx.map((i) => i.symbol), ['BBCA.JK']);

    const metals = filterSearchResultsByCategory(SAMPLE_ITEMS, 'metals_indices');
    assert.deepEqual(metals.map((i) => i.symbol), ['XAUUSD', 'GC=F']);
  });

  test('3. executeLocalSymbolSearchPlan & executeSymbolSearchPlan menggabungkan grup, membatasi 20 preview, dan menjaga macro cache-only', async () => {
    const manyCrypto: MarketSearchResult[] = Array.from({ length: 25 }, (_, i) => ({
      symbol: `COIN${i}USDT`,
      baseAsset: `COIN${i}`,
      quoteAsset: 'USDT',
      displayName: `Coin ${i}`,
      type: 'spot',
      provider: 'Binance Spot',
    }));
    const feedCalls: Array<{ method: string; options: any }> = [];

    const fakeFeed = {
      searchLocalSymbols: (_q: string, opts: any) => {
        feedCalls.push({ method: 'local', options: opts });
        return SAMPLE_ITEMS;
      },
      searchSymbols: async (_q: string, opts: any) => {
        feedCalls.push({ method: 'remote', options: opts });
        return [
          ...manyCrypto,
          { symbol: 'COIN0USDT', baseAsset: 'COIN0', quoteAsset: 'USDT', displayName: 'Coin 0 Bybit', type: 'spot' as const, provider: 'Bybit Spot' },
          { symbol: 'TOTAL', baseAsset: 'TOTAL', quoteAsset: 'USD', displayName: 'Total Cap', type: 'index' as const, provider: 'Macro Index' },
        ];
      },
      getTickerSnapshot: (sym: string) =>
        sym === 'TOTAL' ? { price: 3200000000000, change24h: 1.8 } : null,
    };

    const localOut = executeLocalSymbolSearchPlan(fakeFeed, {
      query: 'EU',
      category: 'forex',
      selectedExchange: 'binance',
      filterType: 'perp',
      activeProviderId: 'mt5',
    });
    assert.equal(localOut.plan.effectiveExchange, 'all');
    assert.deepEqual(localOut.results.map((r) => r.symbol), ['EURUSD', 'XAUUSD', 'GBPUSDm']);

    const remoteOut = await executeSymbolSearchPlan(fakeFeed, {
      query: '',
      category: 'all',
      selectedExchange: 'all',
      filterType: 'all',
      activeProviderId: 'binance',
    });
    assert.equal(remoteOut.grouped.length, 26, '25 crypto + 1 macro setelah grouping deduplikasi');
    assert.equal(remoteOut.previewSymbols.length, 20, 'Pratinjau ticker harus dibatasi maksimal 20 instrumen');
    assert.equal(remoteOut.previewSymbols.includes('TOTAL'), false, 'Macro index tidak boleh masuk antrian fetch pratinjau');
    assert.equal(remoteOut.macroCachedTickers['TOTAL']?.price, 3200000000000);
    assert.equal(feedCalls[0].method, 'local');
    assert.equal(feedCalls[1].method, 'remote');
  });
});
