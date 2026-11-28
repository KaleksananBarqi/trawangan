import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { BinanceAdapter } from '../src/lib/services/market/adapters/binanceAdapter';
import {
  MarketFeedService,
  getFeedConnectionActionHint,
  getFeedConnectionHeadline,
} from '../src/lib/services/market/index';
import { PersistenceService } from '../src/lib/services/persistence/index';
import { InMemoryLocalStorageAdapter } from '../src/lib/services/persistence/inMemoryLocalStorageAdapter';

async function createTestFeed(adapter: BinanceAdapter): Promise<MarketFeedService> {
  const persistence = new PersistenceService(new InMemoryLocalStorageAdapter());
  await persistence.bootstrap();
  const feed = new MarketFeedService(persistence);
  feed.registerAdapter(adapter);
  await feed.setActiveProvider('binance');
  return feed;
}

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

describe('Tiket #259: Binance Spot Ticker Fallback & Saran DNS Cloudflare', () => {
  test('1. BinanceAdapter.fetchTicker Spot fallback ke data-api.binance.vision saat api.binance.com gagal', async () => {
    const requestedUrls: string[] = [];

    await withMockFetch(async (url) => {
      requestedUrls.push(url);
      if (url.startsWith('https://api.binance.com/api/v3/ticker/24hr')) {
        return new Response('Restricted location', { status: 451, statusText: 'Unavailable For Legal Reasons' });
      }
      if (url.startsWith('https://data-api.binance.vision/api/v3/ticker/24hr')) {
        return new Response(
          JSON.stringify({
            symbol: 'BTCUSDT',
            lastPrice: '92500.50',
            priceChangePercent: '3.25',
            highPrice: '93000.00',
            lowPrice: '89500.00',
            volume: '12345.67',
          }),
          { status: 200 }
        );
      }
      return new Response('Unexpected mirror call', { status: 500 });
    }, async () => {
      const adapter = new BinanceAdapter({ timeoutMs: 1000 });
      const ticker = await adapter.fetchTicker('BTCUSDT');

      assert.equal(ticker.symbol, 'BTCUSDT');
      assert.equal(ticker.price, 92500.5);
      assert.equal(ticker.change24h, 3.25);
      assert.equal(ticker.high24h, 93000);
      assert.equal(ticker.low24h, 89500);
      assert.equal(ticker.volume24h, 12345.67);

      assert.deepEqual(requestedUrls, [
        'https://api.binance.com/api/v3/ticker/24hr?symbol=BTCUSDT',
        'https://data-api.binance.vision/api/v3/ticker/24hr?symbol=BTCUSDT',
      ]);
    });
  });

  test('2. BinanceAdapter.fetchBatchTickers Spot fallback ke mirror & menjaga Feed Connection Guard tetap connected', async () => {
    const requestedUrls: string[] = [];

    await withMockFetch(async (url) => {
      requestedUrls.push(url);
      if (url.startsWith('https://api.binance.com/api/v3/ticker/24hr')) {
        return new Response('Restricted location', { status: 451, statusText: 'Unavailable For Legal Reasons' });
      }
      if (url.startsWith('https://data-api.binance.vision/api/v3/ticker/24hr')) {
        return new Response(
          JSON.stringify([
            {
              symbol: 'BTCUSDT',
              lastPrice: '94100.25',
              priceChangePercent: '4.12',
              highPrice: '95000',
              lowPrice: '90000',
              volume: '20100',
            },
            {
              symbol: 'ETHUSDT',
              lastPrice: '3350.80',
              priceChangePercent: '-1.25',
              highPrice: '3420',
              lowPrice: '3300',
              volume: '85000',
            },
          ]),
          { status: 200 }
        );
      }
      return new Response('Unexpected mirror call', { status: 500 });
    }, async () => {
      const adapter = new BinanceAdapter({ timeoutMs: 1000 });
      const feed = await createTestFeed(adapter);
      let latestWatchlist: Record<string, any> = {};
      let latestActiveTicker: any = null;

      const unsubActive = feed.subscribeActiveTicker('BTCUSDT', (t) => {
        latestActiveTicker = t;
      });
      const unsubWatchlist = feed.subscribeWatchlistTickers(['BTCUSDT', 'ETHUSDT'], (map) => {
        latestWatchlist = map;
      });

      await feed.pollTick();

      assert.equal(latestActiveTicker?.price, 94100.25);
      assert.equal(latestActiveTicker?.change24h, 4.12);
      assert.equal(latestWatchlist['ETHUSDT']?.price, 3350.8);
      assert.equal(latestWatchlist['ETHUSDT']?.change24h, -1.25);
      assert.equal(feed.getConnectionStatus().state, 'connected');
      assert.equal(feed.getConnectionStatus().errorCount, 0);
      assert.ok(requestedUrls.some((u) => u.startsWith('https://api.binance.com/api/v3/ticker/24hr')));
      assert.ok(requestedUrls.some((u) => u.startsWith('https://data-api.binance.vision/api/v3/ticker/24hr')));

      unsubActive();
      unsubWatchlist();
      feed.destroy();
    });
  });

  test('3. BinanceAdapter.fetchBatchTickers Spot melempar error jika semua mirror gagal sehingga Guard memicu blocked', async () => {
    const requestedUrls: string[] = [];

    await withMockFetch(async (url) => {
      requestedUrls.push(url);
      if (url.startsWith('https://api2.binance.com/')) {
        return new Response('<html>blocked</html>', { status: 200 });
      }
      return new Response('Forbidden', { status: 403, statusText: 'Forbidden' });
    }, async () => {
      const adapter = new BinanceAdapter({ timeoutMs: 1000 });
      const feed = await createTestFeed(adapter);
      const unsubActive = feed.subscribeActiveTicker('BTCUSDT', () => {});

      await assert.rejects(
        () => adapter.fetchBatchTickers(['BTCUSDT']),
        (err: any) => {
          const msg = err?.message || String(err);
          assert.match(msg, /api\.binance\.com/);
          assert.match(msg, /data-api\.binance\.vision/);
          assert.match(msg, /api3\.binance\.com/);
          return true;
        }
      );

      // Tiga kali pollTick gagal memicu Feed Connection Guard ke status blocked
      await feed.pollTick();
      await feed.pollTick();
      await feed.pollTick();

      const status = feed.getConnectionStatus();
      assert.equal(status.state, 'blocked');
      assert.equal(status.providerId, 'binance');
      assert.equal(status.errorCount, 3);
      assert.ok(status.message?.includes('terhambat'));
      assert.match(status.message || '', /Cloudflare/i);
      assert.match(status.message || '', /1\.1\.1\.1/);
      assert.ok(!(status.message || '').includes('\u2014'));
      assert.ok(requestedUrls.length >= 5);

      unsubActive();
      feed.destroy();
    });
  });

  test('4. Feed Connection Guard menyertakan saran DNS Cloudflare (1.1.1.1) dalam lokalisasi jv, id, en saat Binance blocked atau stalled tanpa em-dash', () => {
    for (const state of ['blocked', 'stalled'] as const) {
      const headline = getFeedConnectionHeadline({ providerId: 'binance', state });
      const hint = getFeedConnectionActionHint({ providerId: 'binance', state });

      for (const lang of ['jv', 'id', 'en'] as const) {
        const text = `${headline[lang]} ${hint[lang]}`;
        assert.match(text, /Cloudflare/i, `Harus menyebut Cloudflare untuk ${state} (${lang})`);
        assert.match(text, /1\.1\.1\.1/, `Harus menyebut 1.1.1.1 untuk ${state} (${lang})`);
        assert.match(text, /DNS/i, `Harus menyebut DNS untuk ${state} (${lang})`);
        assert.match(text, /Indodax/i, `Harus menyertakan opsi ganti bursa Indodax untuk ${state} (${lang})`);
        assert.ok(!text.includes('\u2014'), `Dilarang memakai em-dash pada teks UI (${lang})`);
      }

      assert.notEqual(hint.jv, hint.id);
      assert.notEqual(hint.id, hint.en);
      assert.notEqual(headline.jv, headline.id);
      assert.notEqual(headline.id, headline.en);
    }
  });

  test('5. Provider non-Binance tetap menampilkan opsi ganti bursa tanpa em-dash saat Feed Connection Guard terganggu', () => {
    const headline = getFeedConnectionHeadline({ providerId: 'bitunix', state: 'blocked' });
    const hint = getFeedConnectionActionHint({ providerId: 'bitunix', state: 'blocked' });

    for (const lang of ['jv', 'id', 'en'] as const) {
      const text = `${headline[lang]} ${hint[lang]}`;
      assert.match(text, /BITUNIX/);
      assert.match(text, /Indodax/i);
      assert.ok(!text.includes('1.1.1.1'));
      assert.ok(!text.includes('\u2014'));
    }
  });
});
