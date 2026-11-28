import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { BybitAdapter } from '../src/lib/services/market/adapters/bybitAdapter';
import { MarketFeedService, resolveSymbolProvider } from '../src/lib/services/market';
import { SymbolSearchEngine } from '../src/lib/services/market/symbolSearchService';

function withMockFetch<T>(
  handler: (url: string, init?: RequestInit) => Promise<Response>,
  fn: () => Promise<T>
): Promise<T> {
  const prevFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    return handler(url, init);
  }) as typeof fetch;

  return fn().finally(() => {
    globalThis.fetch = prevFetch;
  });
}

describe('Tiket #260: BybitAdapter v5, Routing, dan Pencarian Simbol', () => {
  test('1. fetchTicker: memanggil endpoint spot dan linear perpetual serta mengonversi price24hPcnt ke persen', async () => {
    const requestedUrls: string[] = [];

    await withMockFetch(async (url) => {
      requestedUrls.push(url);
      const parsed = new URL(url);
      const category = parsed.searchParams.get('category');
      const symbol = parsed.searchParams.get('symbol');

      if (category === 'spot' && symbol === 'BTCUSDT') {
        return new Response(
          JSON.stringify({
            retCode: 0,
            retMsg: 'OK',
            result: {
              category: 'spot',
              list: [
                {
                  symbol: 'BTCUSDT',
                  lastPrice: '94500.5',
                  price24hPcnt: '0.025',
                  highPrice24h: '95500',
                  lowPrice24h: '91800',
                  volume24h: '12345.67',
                },
              ],
            },
          }),
          { status: 200 }
        );
      }

      if (category === 'linear' && symbol === 'SOLUSDT') {
        return new Response(
          JSON.stringify({
            retCode: 0,
            retMsg: 'OK',
            result: {
              category: 'linear',
              list: [
                {
                  symbol: 'SOLUSDT',
                  lastPrice: '215.4',
                  price24hPcnt: '-0.0125',
                  highPrice24h: '222.0',
                  lowPrice24h: '210.1',
                  volume24h: '890123.4',
                },
              ],
            },
          }),
          { status: 200 }
        );
      }

      return new Response('Upstream Error', { status: 500 });
    }, async () => {
      const adapter = new BybitAdapter({ timeoutMs: 2000 });
      assert.equal(adapter.id, 'bybit');

      const spot = await adapter.fetchTicker('bybit:BTCUSDT');
      assert.equal(spot.symbol, 'BTCUSDT');
      assert.equal(spot.price, 94500.5);
      assert.equal(spot.change24h, 2.5);
      assert.equal(spot.high24h, 95500);
      assert.equal(spot.low24h, 91800);
      assert.equal(spot.volume24h, 12345.67);

      const perp = await adapter.fetchTicker('bybit:SOL/USDT.P');
      assert.equal(perp.symbol, 'SOLUSDT.P');
      assert.equal(perp.price, 215.4);
      assert.equal(perp.change24h, -1.25);
      assert.equal(perp.high24h, 222);
      assert.equal(perp.low24h, 210.1);
      assert.equal(perp.volume24h, 890123.4);

      assert.ok(
        requestedUrls.some((u) => u === 'https://api.bybit.com/v5/market/tickers?category=spot&symbol=BTCUSDT')
      );
      assert.ok(
        requestedUrls.some((u) => u === 'https://api.bybit.com/v5/market/tickers?category=linear&symbol=SOLUSDT')
      );

      // Saat gagal total, mengembalikan ticker bernilai 0 dengan aman
      const missing = await adapter.fetchTicker('UNKNOWNUSDT');
      assert.equal(missing.price, 0);
    });
  });

  test('2. fetchBatchTickers: mengelompokkan spot dan linear perpetual serta melempar error bila seluruh kueri gagal', async () => {
    const requestedUrls: string[] = [];

    await withMockFetch(async (url) => {
      requestedUrls.push(url);
      if (url === 'https://api.bybit.com/v5/market/tickers?category=spot') {
        return new Response(
          JSON.stringify({
            retCode: 0,
            result: {
              category: 'spot',
              list: [
                {
                  symbol: 'BTCUSDT',
                  lastPrice: '95000',
                  price24hPcnt: '0.015',
                  highPrice24h: '96000',
                  lowPrice24h: '93000',
                  volume24h: '5000',
                },
              ],
            },
          }),
          { status: 200 }
        );
      }
      if (url === 'https://api.bybit.com/v5/market/tickers?category=linear') {
        return new Response(
          JSON.stringify({
            retCode: 0,
            result: {
              category: 'linear',
              list: [
                {
                  symbol: 'ETHUSDT',
                  lastPrice: '3400',
                  price24hPcnt: '0.03',
                  highPrice24h: '3450',
                  lowPrice24h: '3300',
                  volume24h: '12000',
                },
              ],
            },
          }),
          { status: 200 }
        );
      }
      return new Response('Bad Gateway', { status: 502, statusText: 'Bad Gateway' });
    }, async () => {
      const adapter = new BybitAdapter();
      const batch = await adapter.fetchBatchTickers(['BTCUSDT', 'ETHUSDT.P']);

      assert.equal(batch['BTCUSDT'].price, 95000);
      assert.equal(batch['BTCUSDT'].change24h, 1.5);
      assert.equal(batch['ETHUSDT.P'].price, 3400);
      assert.equal(batch['ETHUSDT.P'].change24h, 3);
      assert.equal(requestedUrls.length, 2);
    });

    // Uji fail-loud saat seluruh endpoint gagal
    await withMockFetch(async () => {
      return new Response('Service Unavailable', { status: 503, statusText: 'Service Unavailable' });
    }, async () => {
      const adapter = new BybitAdapter();
      await assert.rejects(() => adapter.fetchBatchTickers(['BTCUSDT', 'ETHUSDT.P']));
    });
  });

  test('3. fetchCandles: memetakan interval v5 dan mengurutkan candle reverse-chronological Bybit menjadi ascending', async () => {
    const requestedUrls: string[] = [];

    await withMockFetch(async (url) => {
      requestedUrls.push(url);
      return new Response(
        JSON.stringify({
          retCode: 0,
          retMsg: 'OK',
          result: {
            category: 'linear',
            symbol: 'BTCUSDT',
            // Bybit v5 mengembalikan candle terbaru lebih dulu (reverse chronological)
            list: [
              ['1700007200000', '94200', '94800', '94100', '94600', '150.5', '14200000'],
              ['1700003600000', '93800', '94300', '93600', '94200', '120.2', '11300000'],
              ['1700000000000', '93500', '94000', '93200', '93800', '98.4', '9200000'],
            ],
          },
        }),
        { status: 200 }
      );
    }, async () => {
      const adapter = new BybitAdapter();
      const candles = await adapter.fetchCandles('bybit:BTCUSDT.P', '1h', 200);

      assert.equal(
        requestedUrls[0],
        'https://api.bybit.com/v5/market/kline?category=linear&symbol=BTCUSDT&interval=60&limit=200'
      );
      assert.equal(candles.length, 3);
      assert.equal(candles[0].time, 1700000000000);
      assert.equal(candles[1].time, 1700003600000);
      assert.equal(candles[2].time, 1700007200000);
      assert.equal(candles[0].open, 93500);
      assert.equal(candles[2].close, 94600);
      assert.equal(candles[2].volume, 150.5);
    });

    // Uji propagasi error saat retCode !== 0
    await withMockFetch(async () => {
      return new Response(
        JSON.stringify({ retCode: 10001, retMsg: 'Illegal category' }),
        { status: 200 }
      );
    }, async () => {
      const adapter = new BybitAdapter();
      await assert.rejects(() => adapter.fetchCandles('BTCUSDT', '1D', 50));
    });
  });

  test('4. searchSymbols: memisahkan Spot & Perpetual dan menegakkan Venue Capability Guard untuk quote non-USDT', async () => {
    const adapter = new BybitAdapter();

    const allBtc = await adapter.searchSymbols('BTC', 'all');
    assert.ok(allBtc.some((r) => r.symbol === 'BTCUSDT' && r.type === 'spot' && r.provider === 'Bybit Spot'));
    assert.ok(allBtc.some((r) => r.symbol === 'BTCUSDT.P' && r.type === 'perp' && r.provider === 'Bybit Perpetual'));

    const spotOnly = await adapter.searchSymbols('BTC', 'spot');
    assert.ok(spotOnly.length > 0);
    assert.ok(spotOnly.every((r) => r.type === 'spot' && !r.symbol.endsWith('.P')));

    const perpOnly = await adapter.searchSymbols('BTC', 'perp');
    assert.ok(perpOnly.length > 0);
    assert.ok(perpOnly.every((r) => r.type === 'perp' && r.symbol.endsWith('.P')));

    // Venue Capability Guard: ETHBTC adalah spot-only, tidak boleh memunculkan kontrak .P palsu
    const ethBtc = await adapter.searchSymbols('ETHBTC', 'all');
    assert.ok(ethBtc.some((r) => r.symbol === 'ETHBTC' && r.quoteAsset === 'BTC' && r.type === 'spot'));
    assert.equal(
      ethBtc.some((r) => r.type === 'perp' || r.symbol.endsWith('.P')),
      false,
      'Pasangan non-perpetual ETHBTC tidak boleh memunculkan kontrak .P palsu'
    );
  });

  test('5. MarketFeedService & SymbolSearchEngine: routing prefix bybit: dan isolasi ticker multi-bursa', async () => {
    assert.deepEqual(resolveSymbolProvider('bybit:BTCUSDT'), {
      providerId: 'bybit',
      cleanSymbol: 'BTCUSDT',
    });
    assert.deepEqual(resolveSymbolProvider('BYBIT:BTCUSDT.P', 'binance'), {
      providerId: 'bybit',
      cleanSymbol: 'BTCUSDT.P',
    });

    const hitUrls: string[] = [];
    await withMockFetch(async (url) => {
      hitUrls.push(url);
      if (url.startsWith('https://api.bybit.com/v5/market/tickers?category=spot')) {
        return new Response(
          JSON.stringify({
            retCode: 0,
            result: {
              list: [{ symbol: 'BTCUSDT', lastPrice: '94111', price24hPcnt: '0.01', highPrice24h: '95000', lowPrice24h: '93000', volume24h: '100' }],
            },
          }),
          { status: 200 }
        );
      }
      if (url.startsWith('https://api.bybit.com/v5/market/tickers?category=linear')) {
        return new Response(
          JSON.stringify({
            retCode: 0,
            result: {
              list: [{ symbol: 'BTCUSDT', lastPrice: '94222', price24hPcnt: '0.02', highPrice24h: '95100', lowPrice24h: '93100', volume24h: '200' }],
            },
          }),
          { status: 200 }
        );
      }
      if (url.startsWith('https://api.binance.com/api/v3/ticker/24hr')) {
        return new Response(
          JSON.stringify([
            { symbol: 'BTCUSDT', lastPrice: '94000', priceChangePercent: '0.5', highPrice: '94500', lowPrice: '93500', volume: '300' },
          ]),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    }, async () => {
      const feed = new MarketFeedService();
      try {
        assert.equal(feed.getAdapter('bybit').id, 'bybit');

        const tickers = await feed.getWatchlistTickers([
          'binance:BTCUSDT',
          'bybit:BTCUSDT',
          'bybit:BTCUSDT.P',
        ]);
        assert.equal(tickers['binance:BTCUSDT'].price, 94000);
        assert.equal(tickers['bybit:BTCUSDT'].price, 94111);
        assert.equal(tickers['bybit:BTCUSDT.P'].price, 94222);

        const searchResults = await feed.searchSymbols('BYBIT:BTC');
        assert.ok(searchResults.length >= 2);
        assert.ok(searchResults.every((r) => r.provider.includes('Bybit')));
        assert.ok(searchResults.some((r) => r.symbol === 'BTCUSDT' && r.type === 'spot'));
        assert.ok(searchResults.some((r) => r.symbol === 'BTCUSDT.P' && r.type === 'perp'));
        assert.equal(searchResults[0].baseAsset, 'BTC');

        const btcQuoteResults = await feed.searchSymbols('BYBIT:ETHBTC');
        assert.ok(btcQuoteResults.some((r) => r.symbol === 'ETHBTC' && r.type === 'spot'));
        assert.equal(btcQuoteResults.some((r) => r.symbol.endsWith('.P')), false);
      } finally {
        feed.destroy();
      }
    });

    // Uji SymbolSearchEngine standalone dengan prefix BYBIT: untuk simbol baru
    const standaloneEngine = new SymbolSearchEngine();
    const fallbackBybit = await standaloneEngine.search('BYBIT:MMTUSDT.P');
    assert.ok(
      fallbackBybit.some((r) => r.symbol === 'MMTUSDT.P' && r.provider === 'Bybit Perpetual' && r.type === 'perp')
    );
  });
});
