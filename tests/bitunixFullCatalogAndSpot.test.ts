import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BitunixProvider,
  normalizeBitunixSymbol,
  isBitunixPerpSymbol,
  isBitunixSpotSymbol,
  mapBitunixSpotTimeframe,
} from '../src/lib/services/bitunixProvider';
import {
  BitunixCatalogService,
  parseBitunixFuturesCatalog,
  parseBitunixSpotCatalog,
} from '../src/lib/services/market/bitunixCatalogService';
import { BitunixAdapter } from '../src/lib/services/market/adapters/bitunixAdapter';
import { isPerpetualInstrument } from '../src/lib/services/market/derivativesTelemetryService';
import { resolveInstrumentIdentity } from '../src/lib/services/instrumentIdentity';

async function withMockFetch<T>(
  handler: (url: string) => Promise<Response>,
  fn: () => Promise<T>
): Promise<T> {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    return handler(url);
  }) as typeof fetch;
  try {
    return await fn();
  } finally {
    globalThis.fetch = originalFetch;
  }
}

describe('Track C: Bitunix Full Catalog (Futures TradFi/Crypto + Spot USDC)', () => {
  test('1. normalizeBitunixSymbol mempertahankan quote USDC/USDT/BTC tanpa memaksa USDT', () => {
    assert.equal(normalizeBitunixSymbol('BTCUSDC'), 'BTCUSDC');
    assert.equal(normalizeBitunixSymbol('BITUNIX:ETH/USDC'), 'ETHUSDC');
    assert.equal(normalizeBitunixSymbol('XAUUSDT.P'), 'XAUUSDT');
    assert.equal(normalizeBitunixSymbol('NVDAUSDT.P'), 'NVDAUSDT');
    assert.equal(normalizeBitunixSymbol('ETHBTC'), 'ETHBTC');
    assert.equal(normalizeBitunixSymbol('BTC'), 'BTCUSDT');

    assert.equal(isBitunixPerpSymbol('BTCUSDT.P'), true);
    assert.equal(isBitunixPerpSymbol('BTCUSDC'), false);
    assert.equal(isBitunixSpotSymbol('BTCUSDC'), true);
    assert.equal(isBitunixSpotSymbol('BTCUSDT.P'), false);
    assert.equal(isBitunixSpotSymbol('BTCUSDT', 'spot'), true);
    assert.equal(isBitunixSpotSymbol('BITUNIX:SPOT:BTCUSDT'), true);
    assert.equal(normalizeBitunixSymbol('BITUNIX:SPOT:BTCUSDT'), 'BTCUSDT');
  });

  test('2. BitunixCatalogService mem-parsing Futures TradFi/Crypto + Spot USDC dan memfilter STOP/closed', () => {
    const futures = parseBitunixFuturesCatalog({
      code: 0,
      data: [
        { symbol: 'BTCUSDT', base: 'BTC', quote: 'USDT', symbolStatus: 'OPEN', quotePrecision: 2, basePrecision: 3, maxLeverage: 125 },
        { symbol: 'XAUUSDT', base: 'XAU', quote: 'USDT', symbolStatus: 'OPEN', quotePrecision: 2, basePrecision: 3, maxLeverage: 50 },
        { symbol: 'NVDAUSDT', base: 'NVDA', quote: 'USDT', symbolStatus: 'OPEN', quotePrecision: 2, basePrecision: 2, maxLeverage: 20 },
        { symbol: 'DEADUSDT', base: 'DEAD', quote: 'USDT', symbolStatus: 'STOP', quotePrecision: 4, basePrecision: 1 },
      ],
    });

    assert.equal(futures.length, 3);
    assert.equal(futures.find((i) => i.symbol === 'XAUUSDT.P')?.assetClass, 'tradfi');
    assert.equal(futures.find((i) => i.symbol === 'NVDAUSDT.P')?.assetClass, 'tradfi');
    assert.equal(futures.find((i) => i.symbol === 'BTCUSDT.P')?.assetClass, 'crypto');
    assert.equal(futures.find((i) => i.exchangeSymbol === 'DEADUSDT'), undefined);

    const spot = parseBitunixSpotCatalog({
      code: 0,
      data: [
        { base: 'BTC', quote: 'USDC', isOpen: '1', isShow: '1', quotePrecision: 2, basePrecision: 5 },
        { base: 'ETH', quote: 'USDC', isOpen: 1, isShow: 1, quotePrecision: 2, basePrecision: 4 },
        { base: 'OLD', quote: 'USDT', isOpen: '0', isShow: '1', quotePrecision: 4, basePrecision: 2 },
      ],
    });

    assert.equal(spot.length, 2);
    assert.equal(spot[0].symbol, 'BTCUSDC');
    assert.equal(spot[0].market, 'spot');
    assert.equal(spot[1].symbol, 'ETHUSDC');
  });

  test('3. BitunixCatalogService search mengurutkan kecocokan eksak dan filter spot/perp', async () => {
    const svc = new BitunixCatalogService();
    await withMockFetch(
      async (url) => {
        if (url.includes('/futures/market/trading_pairs')) {
          return new Response(
            JSON.stringify({
              code: 0,
              data: [
                { symbol: 'XAUUSDT', base: 'XAU', quote: 'USDT', symbolStatus: 'OPEN', quotePrecision: 2, basePrecision: 3 },
                { symbol: 'BTCUSDT', base: 'BTC', quote: 'USDT', symbolStatus: 'OPEN', quotePrecision: 2, basePrecision: 3 },
              ],
            }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({
            code: 0,
            data: [
              { base: 'BTC', quote: 'USDC', isOpen: '1', isShow: '1', quotePrecision: 2, basePrecision: 5 },
            ],
          }),
          { status: 200 }
        );
      },
      async () => {
        const tradfi = await svc.search('XAU', 'perp');
        assert.equal(tradfi.length, 1);
        assert.equal(tradfi[0].symbol, 'XAUUSDT.P');
        assert.equal(tradfi[0].assetClass, 'tradfi');

        const spot = await svc.search('USDC', 'spot');
        assert.equal(spot.length, 1);
        assert.equal(spot[0].symbol, 'BTCUSDC');
      }
    );
  });

  test('4. BitunixProvider merutekan BTCUSDC ke openapi.bitunix.com Spot dengan interval & timestamp ISO8601', async () => {
    assert.equal(mapBitunixSpotTimeframe('1h'), '60');
    assert.equal(mapBitunixSpotTimeframe('1D'), 'D');
    assert.equal(mapBitunixSpotTimeframe('4h'), '240');

    const requested: string[] = [];
    const fakeNow = Date.UTC(2026, 11, 22, 12, 30, 0);
    await withMockFetch(
      async (url) => {
        requested.push(url);
        if (url.includes('/api/spot/v1/market/kline/history')) {
          return new Response(
            JSON.stringify({
              code: 0,
              data: [
                { ts: '2026-12-22T11:00:00Z', open: '95000', high: '95500', low: '94900', close: '95200', volume: '12.5' },
                { ts: '2026-12-22T10:00:00Z', open: '94800', high: '95100', low: '94700', close: '95000', volume: '8.2' },
              ],
            }),
            { status: 200 }
          );
        }
        if (url.includes('/api/spot/v1/market/last_price')) {
          return new Response(JSON.stringify({ code: 0, data: { price: '95350' } }), { status: 200 });
        }
        return new Response('{}', { status: 404 });
      },
      async () => {
        const provider = new BitunixProvider({ now: () => fakeNow });
        const bars = await provider.getBars('BTCUSDC', '1h', { limit: 10 });
        assert.ok(requested.some((u) => u.includes('openapi.bitunix.com/api/spot/v1/market/kline/history')));
        assert.ok(requested.some((u) => u.includes('interval=60')));
        assert.equal(bars.length, 3);
        assert.equal(bars[0].time, Date.parse('2026-12-22T10:00:00Z'));
        assert.equal(bars[2].close, 95350);
      }
    );
  });

  test('5. BitunixAdapter.fetchBatchTickers memisahkan Futures (.P) dan Spot (tanpa .P)', async () => {
    const adapter = new BitunixAdapter();
    await withMockFetch(
      async (url) => {
        if (url.includes('/futures/market/tickers')) {
          return new Response(
            JSON.stringify({
              code: 0,
              data: [
                { symbol: 'BTCUSDT', lastPrice: '96000', open: '95000', high: '96500', low: '94500', baseVol: '1000' },
                { symbol: 'XAUUSDT', lastPrice: '2650.5', open: '2640', high: '2655', low: '2638', baseVol: '500' },
              ],
            }),
            { status: 200 }
          );
        }
        if (url.includes('/api/spot/v1/market/last_price') && url.includes('BTCUSDC')) {
          return new Response(JSON.stringify({ code: 0, data: { price: '95950' } }), { status: 200 });
        }
        return new Response('{}', { status: 404 });
      },
      async () => {
        const batch = await adapter.fetchBatchTickers(['BTCUSDT.P', 'XAUUSDT.P', 'BTCUSDC']);
        assert.equal(batch['BTCUSDT.P']?.price, 96000);
        assert.equal(batch['XAUUSDT.P']?.price, 2650.5);
        assert.equal(batch['BTCUSDC']?.price, 95950);
      }
    );
  });

  test('6. Telemetry & instrumentIdentity membedakan Bitunix Spot vs Futures (.P)', () => {
    assert.equal(isPerpetualInstrument('BTCUSDT.P', 'bitunix'), true);
    assert.equal(isPerpetualInstrument('XAUUSDT.P', 'bitunix'), true);
    assert.equal(isPerpetualInstrument('BTCUSDC', 'bitunix'), false);
    assert.equal(isPerpetualInstrument('BTCUSDT', 'bitunix'), false);

    const spotIdent = resolveInstrumentIdentity('bitunix:BTCUSDC');
    assert.equal(spotIdent.contractType, 'spot');
    const perpIdent = resolveInstrumentIdentity('bitunix:BTCUSDT.P');
    assert.equal(perpIdent.contractType, 'perp');
  });
});
