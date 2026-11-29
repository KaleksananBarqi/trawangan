import { describe, test } from 'node:test';
import assert from 'node:assert';
import type { MarketSearchResult } from '../src/lib/types/market';
import {
  groupSearchResultsByAsset,
  resolvePrimaryVenue,
  getProviderShortBadge,
  getProviderIconUrl,
  parseRecentSearchEntry,
} from '../src/lib/services/market/symbolSearchGrouping';

describe('Symbol Search 3-Pane Grouping & Recent Entry Helpers', () => {
  const sampleResults: MarketSearchResult[] = [
    {
      symbol: 'BTCUSDT',
      baseAsset: 'BTC',
      quoteAsset: 'USDT',
      displayName: 'Bitcoin Spot',
      type: 'spot',
      provider: 'Binance Spot',
    },
    {
      symbol: 'BTCUSDT.P',
      baseAsset: 'BTC',
      quoteAsset: 'USDT',
      displayName: 'Bitcoin Perpetual',
      type: 'perp',
      provider: 'Bitunix Futures',
    },
    {
      symbol: 'BTCIDR',
      baseAsset: 'BTC',
      quoteAsset: 'IDR',
      displayName: 'Bitcoin Spot',
      type: 'spot',
      provider: 'Indodax Spot',
    },
    {
      symbol: 'XAUUSD',
      baseAsset: 'XAU',
      quoteAsset: 'USD',
      displayName: 'Gold Spot',
      type: 'spot',
      provider: 'Dukascopy Bank',
    },
    {
      symbol: 'XAUUSD',
      baseAsset: 'XAU',
      quoteAsset: 'USD',
      displayName: 'Gold Spot',
      type: 'spot',
      provider: 'MetaTrader 5',
    },
    {
      symbol: 'BBCA.JK',
      baseAsset: 'BBCA',
      quoteAsset: 'IDR',
      displayName: 'Bank Central Asia Tbk',
      type: 'spot',
      provider: 'Yahoo Finance',
    },
  ];

  test('mengelompokkan kripto multi-bursa, forex/MT5, dan saham IDX tanpa duplikasi', () => {
    const groups = groupSearchResultsByAsset(sampleResults, 'bitunix');
    assert.strictEqual(groups.length, 3);

    const btc = groups[0];
    assert.strictEqual(btc.ticker, 'BTC');
    assert.strictEqual(btc.displayName, 'Bitcoin');
    assert.strictEqual(btc.venues.length, 3);
    // Bursa aktif (bitunix) naik ke posisi pertama
    assert.strictEqual(btc.venues[0].provider, 'Bitunix Futures');
    assert.strictEqual(btc.venues[0].symbol, 'BTCUSDT.P');

    const xau = groups[1];
    assert.strictEqual(xau.ticker, 'XAUUSD');
    assert.strictEqual(xau.venues.length, 2);

    const bbca = groups[2];
    assert.strictEqual(bbca.ticker, 'BBCA.JK');
    assert.strictEqual(bbca.venues.length, 1);
  });

  test('resolvePrimaryVenue memilih bursa aktif jika tersedia, atau bursa pertama', () => {
    const groups = groupSearchResultsByAsset(sampleResults, 'binance');
    const btc = groups[0];

    const fromBitunix = resolvePrimaryVenue(btc, 'bitunix');
    assert.strictEqual(fromBitunix?.provider, 'Bitunix Futures');

    const fromHyperliquid = resolvePrimaryVenue(btc, 'hyperliquid');
    assert.strictEqual(fromHyperliquid?.provider, 'Binance Spot');
  });

  test('parseRecentSearchEntry mendukung format baru provider:symbol dan warisan tanpa prefix', () => {
    const modern = parseRecentSearchEntry('bitunix:BTCUSDT.P');
    assert.strictEqual(modern.symbol, 'BTCUSDT.P');
    assert.strictEqual(modern.providerId, 'bitunix');
    assert.strictEqual(modern.shortBadge, 'BX');

    const legacy = parseRecentSearchEntry('GOLD.JK');
    assert.strictEqual(legacy.symbol, 'GOLD.JK');
    assert.strictEqual(legacy.providerId, undefined);
    assert.strictEqual(legacy.shortBadge, undefined);
  });

  test('getProviderShortBadge menghasilkan kode 2 huruf konsisten', () => {
    assert.strictEqual(getProviderShortBadge('Hyperliquid DEX Perpetuals'), 'HL');
    assert.strictEqual(getProviderShortBadge('Yahoo Finance'), 'YF');
    assert.strictEqual(getProviderShortBadge('MetaTrader 5'), 'M5');
  });

  test('getProviderIconUrl mengembalikan path ikon lokal bursa bawaan dan null untuk custom node', () => {
    assert.strictEqual(getProviderIconUrl('Binance Futures'), '/icons/exchanges/binance.svg');
    assert.strictEqual(getProviderIconUrl('Bitunix Futures'), '/icons/exchanges/bitunix.png');
    assert.strictEqual(getProviderIconUrl('Hyperliquid'), '/icons/exchanges/hyperliquid.png');
    assert.strictEqual(getProviderIconUrl('Yahoo Finance'), '/icons/exchanges/yahoo.jpg');
    assert.strictEqual(getProviderIconUrl('my-custom-node'), null);
  });
});
