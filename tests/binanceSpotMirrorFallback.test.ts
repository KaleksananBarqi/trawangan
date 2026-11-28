import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BinanceAdapter,
  BINANCE_SPOT_MIRROR_BASE_URLS,
  fetchBinanceSpotJsonWithFallback,
} from '../src/lib/services/market/adapters/binanceAdapter';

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
});
