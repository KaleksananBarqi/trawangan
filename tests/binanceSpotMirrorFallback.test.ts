import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BinanceAdapter,
  BINANCE_SPOT_MIRROR_BASE_URLS,
  fetchBinanceSpotJsonWithFallback,
} from '../src/lib/services/market/adapters/binanceAdapter';
import { createBinanceFallbackProvider } from '../src/lib/services/binanceFallbackProvider';
import { ChartSessionController } from '../src/lib/services/chartSessionController';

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

describe('Tiket #258: Binance Spot Mirror Fallback (Candle Historis)', () => {
  test('1. Mengekspor daftar endpoint mirror publik resmi Binance Spot sesuai urutan', () => {
    assert.deepEqual(BINANCE_SPOT_MIRROR_BASE_URLS, [
      'https://api.binance.com',
      'https://data-api.binance.vision',
      'https://api1.binance.com',
      'https://api2.binance.com',
      'https://api3.binance.com',
    ]);
  });

  test('2. BinanceAdapter.fetchCandles Spot fallback ke data-api.binance.vision saat endpoint utama gagal', async () => {
    const requestedUrls: string[] = [];

    await withMockFetch(async (url) => {
      requestedUrls.push(url);
      if (url.startsWith('https://api.binance.com/api/v3/klines')) {
        return new Response('Service unavailable from a restricted location', {
          status: 451,
          statusText: 'Unavailable For Legal Reasons',
        });
      }
      if (url.startsWith('https://data-api.binance.vision/api/v3/klines')) {
        return new Response(
          JSON.stringify([
            [1700000000000, '91000.5', '91500.0', '90800.0', '91250.25', '42.5'],
            [1700000900000, '91250.25', '91600.0', '91100.0', '91400.0', '18.75'],
          ]),
          { status: 200 }
        );
      }
      return new Response('Unexpected mirror call', { status: 500 });
    }, async () => {
      const adapter = new BinanceAdapter({ timeoutMs: 1000 });
      const candles = await adapter.fetchCandles('BTCUSDT', '15m', 2);

      assert.equal(candles.length, 2);
      assert.deepEqual(candles[0], {
        time: 1700000000000,
        open: 91000.5,
        high: 91500.0,
        low: 90800.0,
        close: 91250.25,
        volume: 42.5,
      });
      assert.equal(candles[1].close, 91400.0);

      assert.deepEqual(requestedUrls, [
        'https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=15m&limit=2',
        'https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=15m&limit=2',
      ]);
    });
  });

  test('3. BinanceAdapter.fetchCandles Spot mencoba semua mirror berurutan lalu melempar error eksplisit jika semua gagal', async () => {
    const requestedUrls: string[] = [];

    await withMockFetch(async (url) => {
      requestedUrls.push(url);
      if (url.startsWith('https://api.binance.com/')) {
        throw new Error('ECONNRESET');
      }
      if (url.startsWith('https://data-api.binance.vision/')) {
        return new Response('Blocked', { status: 403, statusText: 'Forbidden' });
      }
      if (url.startsWith('https://api1.binance.com/')) {
        return new Response('Bad Gateway', { status: 502, statusText: 'Bad Gateway' });
      }
      if (url.startsWith('https://api2.binance.com/')) {
        return new Response('<html>not json</html>', { status: 200 });
      }
      return new Response('Service Unavailable', { status: 503, statusText: 'Service Unavailable' });
    }, async () => {
      const adapter = new BinanceAdapter({ timeoutMs: 1000 });

      await assert.rejects(
        () => adapter.fetchCandles('BTCUSDT', '1h', 10),
        (err: any) => {
          const msg = err?.message || String(err);
          assert.match(msg, /api\.binance\.com/);
          assert.match(msg, /data-api\.binance\.vision/);
          assert.match(msg, /api3\.binance\.com/);
          return true;
        }
      );

      assert.deepEqual(requestedUrls, [
        'https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=1h&limit=10',
        'https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=1h&limit=10',
        'https://api1.binance.com/api/v3/klines?symbol=BTCUSDT&interval=1h&limit=10',
        'https://api2.binance.com/api/v3/klines?symbol=BTCUSDT&interval=1h&limit=10',
        'https://api3.binance.com/api/v3/klines?symbol=BTCUSDT&interval=1h&limit=10',
      ]);
    });
  });

  test('4. fetchBinanceSpotJsonWithFallback mendukung path kustom dan timeout/network fallback ke api3', async () => {
    const requestedUrls: string[] = [];

    await withMockFetch(async (url) => {
      requestedUrls.push(url);
      if (url.startsWith('https://api3.binance.com/')) {
        return new Response(JSON.stringify({ ok: true, source: 'api3' }), { status: 200 });
      }
      return new Response('Down', { status: 502, statusText: 'Bad Gateway' });
    }, async () => {
      const result = await fetchBinanceSpotJsonWithFallback<{ ok: boolean; source: string }>(
        'api/v3/ticker/24hr?symbol=BTCUSDT',
        { timeoutMs: 1000 }
      );
      assert.deepEqual(result, { ok: true, source: 'api3' });
      assert.equal(requestedUrls.length, 5);
      assert.equal(requestedUrls[0], 'https://api.binance.com/api/v3/ticker/24hr?symbol=BTCUSDT');
      assert.equal(requestedUrls[4], 'https://api3.binance.com/api/v3/ticker/24hr?symbol=BTCUSDT');
    });
  });

  test('5. createBinanceFallbackProvider: fallback getBars Spot ke mirror BinanceAdapter saat BinanceProvider.getBars() melempar error atau kosong, dan mendelegasikan metode lain', async () => {
    const delegatedCalls: string[] = [];
    const innerMock = {
      info: () => {
        delegatedCalls.push('info');
        return { name: 'binance', displayName: 'Binance' };
      },
      getSymbolInfo: async (ticker: string) => {
        delegatedCalls.push(`getSymbolInfo:${ticker}`);
        return { ticker, tickerid: `BINANCE:${ticker}` };
      },
      listSymbols: async () => {
        delegatedCalls.push('listSymbols');
        return [{ ticker: 'BTCUSDT' }];
      },
      subscribe: (ticker: string, timeframe: string, _onBar: (bar: any) => void) => {
        delegatedCalls.push(`subscribe:${ticker}:${timeframe}`);
        return () => delegatedCalls.push('unsub');
      },
      getBars: async (ticker: string) => {
        if (ticker === 'BTCUSDT') {
          throw new Error('api.binance.com and api.binance.us unreachable');
        }
        return [];
      },
    };

    const requestedUrls: string[] = [];
    await withMockFetch(async (url) => {
      requestedUrls.push(url);
      if (url.startsWith('https://api.binance.com/api/v3/klines')) {
        return new Response('Blocked', { status: 451 });
      }
      if (url.startsWith('https://data-api.binance.vision/api/v3/klines')) {
        return new Response(
          JSON.stringify([
            [1700000000000, '91000', '91500', '90800', '91250', '42.5'],
          ]),
          { status: 200 }
        );
      }
      return new Response('Down', { status: 503 });
    }, async () => {
      const provider = createBinanceFallbackProvider({
        innerProvider: innerMock,
        adapter: new BinanceAdapter({ timeoutMs: 1000 }),
      });

      // Delegasi bersih untuk info, getSymbolInfo, listSymbols, subscribe
      assert.deepEqual(provider.info(), { name: 'binance', displayName: 'Binance' });
      assert.deepEqual(await provider.getSymbolInfo('BTCUSDT'), {
        ticker: 'BTCUSDT',
        tickerid: 'BINANCE:BTCUSDT',
      });
      assert.deepEqual(await provider.listSymbols(), [{ ticker: 'BTCUSDT' }]);
      const unsub = provider.subscribe('BTCUSDT', '15', () => {});
      unsub();
      assert.deepEqual(delegatedCalls, [
        'info',
        'getSymbolInfo:BTCUSDT',
        'listSymbols',
        'subscribe:BTCUSDT:15',
        'unsub',
      ]);

      // Spot getBars saat inner melempar error -> fallback ke BinanceAdapter (mirror Spot)
      const barsAfterThrow = await provider.getBars('BTCUSDT', '15', { limit: 1 });
      assert.equal(barsAfterThrow.length, 1);
      assert.equal(barsAfterThrow[0].close, 91250);
      assert.ok(requestedUrls.some((u) => u.includes('data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=15m&limit=1')));

      // Spot getBars saat inner mengembalikan [] -> fallback ke BinanceAdapter
      const barsAfterEmpty = await provider.getBars('ETHUSDT', '60', { limit: 1 });
      assert.equal(barsAfterEmpty.length, 1);
      assert.ok(requestedUrls.some((u) => u.includes('data-api.binance.vision/api/v3/klines?symbol=ETHUSDT&interval=1h&limit=1')));

      // Perpetual (.P) tidak fallback ke mirror Spot ketika inner mengembalikan []
      const countBeforePerp = requestedUrls.length;
      const perpBars = await provider.getBars('BTCUSDT.P', '15', { limit: 1 });
      assert.deepEqual(perpBars, []);
      assert.equal(requestedUrls.length, countBeforePerp);
    });
  });

  test('6. ChartSessionController mendaftarkan Binance fallback provider pada workspace config sehingga chart Spot fallback ke mirror', async () => {
    let capturedWorkspaceConfig: any = null;
    const controller = new ChartSessionController({
      symbol: 'BTCUSDT',
      timeframe: '15m',
      providerId: 'binance',
      workspaceFactory: (_container, cfg) => {
        capturedWorkspaceConfig = cfg;
        const mockCell = {
          id: 'cell_main',
          symbol: cfg.symbol,
          timeframe: cfg.timeframe,
          setSymbol() {},
          setTimeframe() {},
        };
        return {
          cells: () => [mockCell],
          cell: (id: string) => (id === 'cell_main' ? mockCell : null),
          active: mockCell,
          on() {},
          destroy() {},
        };
      },
    });

    const mockContainer: any = {
      nodeType: 1,
      tagName: 'DIV',
      clientWidth: 800,
      clientHeight: 600,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
      addEventListener: () => {},
      removeEventListener: () => {},
    };

    controller.attach(mockContainer);
    assert.equal(typeof capturedWorkspaceConfig?.providers?.binance, 'function');

    await withMockFetch(async (url) => {
      if (url.startsWith('https://api.binance.com/') || url.startsWith('https://api.binance.us/')) {
        return new Response('Restricted location', { status: 451 });
      }
      if (url.startsWith('https://data-api.binance.vision/api/v3/klines')) {
        return new Response(
          JSON.stringify([
            [1700000000000, '93000', '93500', '92800', '93250', '12.5'],
          ]),
          { status: 200 }
        );
      }
      return new Response('Down', { status: 503 });
    }, async () => {
      const binanceProvider = capturedWorkspaceConfig.providers.binance();
      const bars = await binanceProvider.getBars('BTCUSDT', '15', { limit: 1 });
      assert.equal(bars.length, 1);
      assert.equal(bars[0].close, 93250);
    });

    controller.destroy();
  });
});
