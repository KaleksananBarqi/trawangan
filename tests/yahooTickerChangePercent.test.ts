import { describe, test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { YahooFinanceAdapter } from '../src/lib/services/market/adapters/yahooAdapter';

const originalFetch = globalThis.fetch;

describe('YahooFinanceAdapter Ticker Percentage Accuracy (#236)', () => {
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  test('mengutamakan previousClose di atas chartPreviousClose agar persentase tidak meleset (kasus MU +19% vs +2%)', async () => {
    globalThis.fetch = (async () => ({
      ok: true,
      status: 200,
      statusText: 'OK',
      json: async () => ({
        chart: {
          result: [
            {
              meta: {
                symbol: 'MU',
                shortName: 'Micron Technology, Inc.',
                regularMarketPrice: 119.0,
                previousClose: 100.0,
                chartPreviousClose: 116.67,
                regularMarketDayHigh: 120.0,
                regularMarketDayLow: 101.0,
                regularMarketVolume: 50000000,
              },
              timestamp: [1731974400, 1732060800],
              indicators: {
                quote: [{ close: [100.0, 119.0] }],
              },
            },
          ],
        },
      }),
    })) as any;

    const adapter = new YahooFinanceAdapter();
    const ticker = await adapter.fetchTicker('MU');

    assert.strictEqual(ticker.price, 119.0);
    assert.ok(Math.abs(ticker.change24h - 19.0) < 0.01, `Seharusnya +19%, tetapi dapat ${ticker.change24h}%`);
  });

  test('memakai close bar harian sebelumnya ketika meta.previousClose tidak tersedia', async () => {
    globalThis.fetch = (async () => ({
      ok: true,
      status: 200,
      statusText: 'OK',
      json: async () => ({
        chart: {
          result: [
            {
              meta: {
                symbol: 'MU',
                regularMarketPrice: 119.0,
                chartPreviousClose: 116.67,
              },
              timestamp: [1731888000, 1731974400, 1732060800],
              indicators: {
                quote: [{ close: [95.0, 100.0, 119.0] }],
              },
            },
          ],
        },
      }),
    })) as any;

    const adapter = new YahooFinanceAdapter();
    const ticker = await adapter.fetchTicker('MU');

    assert.ok(Math.abs(ticker.change24h - 19.0) < 0.01, `Seharusnya +19% dari close bar sebelumnya (100), bukan ${ticker.change24h}%`);
  });

  test('menangani bar terakhir null dengan memakai close valid terakhir sebagai H-1', async () => {
    globalThis.fetch = (async () => ({
      ok: true,
      status: 200,
      statusText: 'OK',
      json: async () => ({
        chart: {
          result: [
            {
              meta: {
                symbol: 'MU',
                regularMarketPrice: 119.0,
                chartPreviousClose: 116.67,
              },
              timestamp: [1731888000, 1731974400, 1732060800],
              indicators: {
                quote: [{ close: [95.0, 100.0, null] }],
              },
            },
          ],
        },
      }),
    })) as any;

    const adapter = new YahooFinanceAdapter();
    const ticker = await adapter.fetchTicker('MU');

    assert.ok(Math.abs(ticker.change24h - 19.0) < 0.01);
  });

  test('tetap fallback ke chartPreviousClose jika previousClose dan bar harian tidak tersedia', async () => {
    globalThis.fetch = (async () => ({
      ok: true,
      status: 200,
      statusText: 'OK',
      json: async () => ({
        chart: {
          result: [
            {
              meta: {
                symbol: 'BBCA.JK',
                regularMarketPrice: 10200,
                chartPreviousClose: 10000,
              },
              timestamp: [1732060800],
              indicators: {
                quote: [{ close: [10200] }],
              },
            },
          ],
        },
      }),
    })) as any;

    const adapter = new YahooFinanceAdapter();
    const ticker = await adapter.fetchTicker('BBCA.JK');

    assert.ok(Math.abs(ticker.change24h - 2.0) < 0.01);
  });
});
