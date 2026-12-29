import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  toVelaTimeframe,
  fromVelaTimeframe,
  toExchangeInterval,
  timeframeToMinutes,
  timeframeToMs,
  isSubMinuteTimeframe,
  supportsSubMinuteTimeframe,
  resolveSubMinuteGuard,
  sortTimeframes,
  parseQuickTimeframeInput,
} from '../src/lib/utils/timeframeAdapter';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  getTimeframeDurationMs,
} from '../src/lib/services/replay/historicalRange';
import { parseTimeframeToMs } from '../src/lib/services/chartDrawingController';
import {
  resampleCandlesToBucketMs,
  aggregateTradeToCandle,
  aggregateTradesToCandles,
  SubBarStreamAggregator,
} from '../src/lib/utils/candleResampler';
import { BinanceAdapter } from '../src/lib/services/market/adapters/binanceAdapter';
import { createBinanceFallbackProvider } from '../src/lib/services/binanceFallbackProvider';
import { HyperliquidAdapter } from '../src/lib/services/market/adapters/hyperliquidAdapter';
import { createHyperliquidSubMinuteProvider } from '../src/lib/services/hyperliquidSubMinuteProvider';
import { ChartSessionController } from '../src/lib/services/chartSessionController';
import { createPineFetchSeriesAdapter } from '../src/lib/services/pineSeriesAdapter';

describe('Issue #251: Sub-Minute Timeframe Adapter & Durasi', () => {
  it('1. toVelaTimeframe & fromVelaTimeframe memetakan 1s/5s/15s/30s <-> 1S/5S/15S/30S dengan tepat', () => {
    assert.equal(toVelaTimeframe('1s'), '1S');
    assert.equal(toVelaTimeframe('5s'), '5S');
    assert.equal(toVelaTimeframe('15s'), '15S');
    assert.equal(toVelaTimeframe('30s'), '30S');
    assert.equal(toVelaTimeframe('15S'), '15S');

    assert.equal(fromVelaTimeframe('1S'), '1s');
    assert.equal(fromVelaTimeframe('5S'), '5s');
    assert.equal(fromVelaTimeframe('15S'), '15s');
    assert.equal(fromVelaTimeframe('30S'), '30s');
    assert.equal(fromVelaTimeframe('15s'), '15s');

    assert.equal(toExchangeInterval('1S', 'binance'), '1s');
    assert.equal(toExchangeInterval('15S', 'binance'), '15s');
    assert.equal(parseQuickTimeframeInput('s'), '1s');
    assert.equal(parseQuickTimeframeInput('15S'), '15s');
  });

  it('2. timeframeToMinutes, timeframeToMs, isSubMinuteTimeframe, dan sortTimeframes mengurutkan 1s..1M dengan benar', () => {
    assert.equal(timeframeToMs('1s'), 1_000);
    assert.equal(timeframeToMs('5s'), 5_000);
    assert.equal(timeframeToMs('15s'), 15_000);
    assert.equal(timeframeToMs('30S'), 30_000);
    assert.equal(timeframeToMs('1m'), 60_000);
    assert.equal(timeframeToMs('15'), 900_000);
    assert.equal(timeframeToMs('1h'), 3_600_000);
    assert.equal(timeframeToMs('1D'), 86_400_000);
    assert.equal(timeframeToMs('1W'), 604_800_000);
    assert.equal(timeframeToMs('1M'), 2_592_000_000);

    assert.equal(isSubMinuteTimeframe('1s'), true);
    assert.equal(isSubMinuteTimeframe('5s'), true);
    assert.equal(isSubMinuteTimeframe('15S'), true);
    assert.equal(isSubMinuteTimeframe('30s'), true);
    assert.equal(isSubMinuteTimeframe('1m'), false);
    assert.equal(isSubMinuteTimeframe('15m'), false);
    assert.equal(isSubMinuteTimeframe('1M'), false);

    assert.ok(timeframeToMinutes('1s') < timeframeToMinutes('5s'));
    assert.ok(timeframeToMinutes('30s') < timeframeToMinutes('1m'));
    assert.deepEqual(sortTimeframes(['1M', '1m', '30s', '1h', '1s', '15s', '5s']), [
      '1s',
      '5s',
      '15s',
      '30s',
      '1m',
      '1h',
      '1M',
    ]);
  });

  it('3. supportsSubMinuteTimeframe hanya mengizinkan Binance & Hyperliquid', () => {
    assert.equal(supportsSubMinuteTimeframe('binance'), true);
    assert.equal(supportsSubMinuteTimeframe('Binance'), true);
    assert.equal(supportsSubMinuteTimeframe('hyperliquid'), true);
    assert.equal(supportsSubMinuteTimeframe('yahoo'), false);
    assert.equal(supportsSubMinuteTimeframe('indodax'), false);
    assert.equal(supportsSubMinuteTimeframe('bybit'), false);
    assert.equal(supportsSubMinuteTimeframe('macro'), false);
  });

  it('4. getTimeframeDurationMs (historicalRange) & parseTimeframeToMs (chartDrawingController) menghitung unit detik secara akurat', () => {
    assert.equal(getTimeframeDurationMs('1s'), 1_000);
    assert.equal(getTimeframeDurationMs('5s'), 5_000);
    assert.equal(getTimeframeDurationMs('15s'), 15_000);
    assert.equal(getTimeframeDurationMs('30S'), 30_000);

    assert.equal(parseTimeframeToMs('1s'), 1_000);
    assert.equal(parseTimeframeToMs('15s'), 15_000);
    assert.equal(parseTimeframeToMs('30s'), 30_000);
    assert.equal(parseTimeframeToMs('30S'), 30_000);
  });

  it('5. resampleCandlesToBucketMs mengagregasi kline 1s ke 5s dan 15s dengan OHLCV akurat', () => {
    const oneSecBars = [
      { time: 1_700_000_000_000, open: 100, high: 102, low: 99, close: 101, volume: 1.5 },
      { time: 1_700_000_001_000, open: 101, high: 105, low: 100, close: 104, volume: 2.0 },
      { time: 1_700_000_004_000, open: 104, high: 104, low: 98, close: 99.5, volume: 0.5 },
      // Bucket 5s berikutnya (1_700_000_005_000)
      { time: 1_700_000_005_000, open: 99.5, high: 103, low: 99, close: 102, volume: 3.0 },
      { time: 1_700_000_009_000, open: 102, high: 106, low: 101, close: 105, volume: 1.25 },
    ];

    const res5s = resampleCandlesToBucketMs(oneSecBars, 5_000);
    assert.equal(res5s.length, 2);
    assert.deepEqual(res5s[0], {
      time: 1_700_000_000_000,
      open: 100,
      high: 105,
      low: 98,
      close: 99.5,
      volume: 4.0,
    });
    assert.deepEqual(res5s[1], {
      time: 1_700_000_005_000,
      open: 99.5,
      high: 106,
      low: 99,
      close: 105,
      volume: 4.25,
    });

    // Semua 5 bar masuk satu bucket 15s (karena 1700000000000 % 15000 === 5000 -> bucket 1699999995000)
    const res15s = resampleCandlesToBucketMs(oneSecBars, 15_000);
    assert.equal(res15s.length, 1);
    assert.equal(res15s[0].open, 100);
    assert.equal(res15s[0].high, 106);
    assert.equal(res15s[0].low, 98);
    assert.equal(res15s[0].close, 105);
    assert.equal(res15s[0].volume, 8.25);
  });

  it('6. aggregateTradeToCandle & aggregateTradesToCandles menangani pergantian bucket, akumulasi volume, dan trade berurutan', () => {
    const bucketMs = 15_000;
    const base = 1_700_000_010_000; // kelipatan 15s (1_700_000_010_000 % 15000 === 0)
    let candle = aggregateTradeToCandle(null, { time: base + 500, price: 50_000, quantity: 0.4 }, bucketMs);
    assert.deepEqual(candle, {
      time: base,
      open: 50_000,
      high: 50_000,
      low: 50_000,
      close: 50_000,
      volume: 0.4,
    });

    candle = aggregateTradeToCandle(candle, { time: base + 3_200, price: 50_250, quantity: 0.6 }, bucketMs);
    candle = aggregateTradeToCandle(candle, { time: base + 14_999, price: 49_900, quantity: 1.0 }, bucketMs);
    assert.deepEqual(candle, {
      time: base,
      open: 50_000,
      high: 50_250,
      low: 49_900,
      close: 49_900,
      volume: 2.0,
    });

    // Pergantian bucket ke base + 15_000
    const nextCandle = aggregateTradeToCandle(
      candle,
      { time: base + 15_001, price: 49_950, quantity: 0.25 },
      bucketMs
    );
    assert.deepEqual(nextCandle, {
      time: base + 15_000,
      open: 49_950,
      high: 49_950,
      low: 49_950,
      close: 49_950,
      volume: 0.25,
    });

    // Batch aggregateTradesToCandles
    const batch = aggregateTradesToCandles(
      [
        { time: base + 100, price: 100, quantity: 1 },
        { time: base + 200, price: 105, quantity: 2 },
        { time: base + 16_000, price: 103, quantity: 3 },
      ],
      bucketMs
    );
    assert.equal(batch.length, 2);
    assert.equal(batch[0].volume, 3);
    assert.equal(batch[1].open, 103);
  });

  it('7. SubBarStreamAggregator tidak menghitung ganda volume saat pembaruan kline 1s berulang dalam bucket 5s', () => {
    const agg = new SubBarStreamAggregator(5_000);
    const t0 = 1_700_000_000_000;
    // Update pertama untuk detik ke-0
    agg.pushSubBar({ time: t0, open: 100, high: 101, low: 100, close: 101, volume: 0.5 });
    // Update kedua untuk detik ke-0 (volume 1s kumulatif menjadi 1.2, bukan +1.2)
    const b1 = agg.pushSubBar({ time: t0, open: 100, high: 102, low: 100, close: 101.5, volume: 1.2 });
    assert.equal(b1?.volume, 1.2);
    // Update detik ke-1
    const b2 = agg.pushSubBar({ time: t0 + 1_000, open: 101.5, high: 103, low: 101, close: 102.5, volume: 0.8 });
    assert.deepEqual(b2, {
      time: t0,
      open: 100,
      high: 103,
      low: 100,
      close: 102.5,
      volume: 2.0,
    });
  });

  it('8. Binance Sub-Minute: mencegat getBars() Spot 1s/5s & Futures .P aggTrades serta subscribe() WS', async () => {
    const prevFetch = globalThis.fetch;
    const requestedUrls: string[] = [];
    let innerGetBarsCalled = false;
    let innerSubscribeCalled = false;

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      requestedUrls.push(url);
      if (url.includes('/api/v3/klines') && url.includes('interval=1s')) {
        return new Response(
          JSON.stringify([
            [1_700_000_000_000, '90000', '90020', '89990', '90010', '1.0'],
            [1_700_000_001_000, '90010', '90050', '90005', '90040', '2.0'],
            [1_700_000_005_000, '90040', '90060', '90030', '90055', '1.5'],
          ]),
          { status: 200 }
        );
      }
      if (url.includes('/fapi/v1/aggTrades')) {
        return new Response(
          JSON.stringify([
            { a: 1, p: '91000.0', q: '0.5', T: 1_700_000_001_000 },
            { a: 2, p: '91050.0', q: '1.5', T: 1_700_000_004_000 },
            { a: 3, p: '91020.0', q: '0.8', T: 1_700_000_016_000 },
          ]),
          { status: 200 }
        );
      }
      return new Response('Unexpected URL', { status: 500 });
    }) as typeof fetch;

    const openedWs: Array<{ url: string; onmessage?: (ev: any) => void; closed: boolean }> = [];
    const mockWsFactory = (url: string) => {
      const ws: any = {
        url,
        closed: false,
        close() {
          this.closed = true;
        },
        send() {},
      };
      openedWs.push(ws);
      return ws;
    };

    try {
      const provider = createBinanceFallbackProvider({
        innerProvider: {
          info: () => ({ name: 'binance', supportedTimeframes: ['1', '5', '15'] }),
          getSymbolInfo: async (ticker) => ({ ticker }),
          listSymbols: async () => [],
          getBars: async () => {
            innerGetBarsCalled = true;
            return [];
          },
          subscribe: () => {
            innerSubscribeCalled = true;
            return () => {};
          },
        },
        adapter: new BinanceAdapter({ timeoutMs: 1000 }),
        wsFactory: mockWsFactory as any,
      });

      const info = provider.info();
      assert.ok(info.supportedTimeframes.includes('1S'));
      assert.ok(info.supportedTimeframes.includes('15S'));

      // Spot 1s native
      const spot1s = await provider.getBars('BTCUSDT', '1S', { limit: 10 });
      assert.equal(spot1s.length, 3);
      assert.equal(spot1s[0].close, 90010);
      assert.ok(requestedUrls.some((u) => u.includes('/api/v3/klines') && u.includes('interval=1s')));

      // Spot 5s resampled from 1s
      const spot5s = await provider.getBars('BTCUSDT', '5S', { limit: 10 });
      assert.equal(spot5s.length, 2);
      assert.equal(spot5s[0].open, 90000);
      assert.equal(spot5s[0].high, 90050);
      assert.equal(spot5s[0].close, 90040);
      assert.equal(spot5s[0].volume, 3.0);

      // Futures .P 15s from aggTrades
      const perp15s = await provider.getBars('BTCUSDT.P', '15S', { limit: 10 });
      assert.equal(perp15s.length, 2);
      assert.equal(perp15s[0].open, 91000);
      assert.equal(perp15s[0].high, 91050);
      assert.equal(perp15s[0].volume, 2.0);
      assert.equal(perp15s[1].open, 91020);

      assert.equal(innerGetBarsCalled, false, 'Tidak boleh memanggil inner BinanceProvider untuk sub-minute');

      // Spot 5s WS subscribe (@kline_1s)
      const spotBars: any[] = [];
      const unsubSpot = provider.subscribe('BTCUSDT', '5S', (bar) => spotBars.push(bar));
      assert.equal(openedWs[0].url, 'wss://stream.binance.com:9443/ws/btcusdt@kline_1s');
      openedWs[0].onmessage?.({
        data: JSON.stringify({
          k: { t: 1_700_000_000_000, o: '100', h: '102', l: '99', c: '101', v: '1.0' },
        }),
      });
      openedWs[0].onmessage?.({
        data: JSON.stringify({
          k: { t: 1_700_000_001_000, o: '101', h: '104', l: '100', c: '103', v: '2.5' },
        }),
      });
      assert.equal(spotBars.length, 2);
      assert.equal(spotBars[1].high, 104);
      assert.equal(spotBars[1].volume, 3.5);
      unsubSpot();
      assert.equal(openedWs[0].closed, true);

      // Futures .P 15s WS subscribe (@aggTrade)
      const perpBars: any[] = [];
      const unsubPerp = provider.subscribe('BTCUSDT.P', '15S', (bar) => perpBars.push(bar));
      assert.equal(openedWs[1].url, 'wss://fstream.binance.com/ws/btcusdt@aggTrade');
      openedWs[1].onmessage?.({
        data: JSON.stringify({ e: 'aggTrade', T: 1_700_000_010_500, p: '92000', q: '0.2' }),
      });
      openedWs[1].onmessage?.({
        data: JSON.stringify({ e: 'aggTrade', T: 1_700_000_012_000, p: '92100', q: '0.3' }),
      });
      assert.equal(perpBars.length, 2);
      assert.equal(perpBars[1].open, 92000);
      assert.equal(perpBars[1].high, 92100);
      assert.equal(perpBars[1].volume, 0.5);
      unsubPerp();
      assert.equal(openedWs[1].closed, true);

      assert.equal(innerSubscribeCalled, false);
    } finally {
      globalThis.fetch = prevFetch;
    }
  });

  it('9. Hyperliquid Sub-Minute: mencegat getBars() via recentTrades, subscribe() WS trades, dan terdaftar di ChartSessionController', async () => {
    const prevFetch = globalThis.fetch;
    let innerGetBarsCalled = false;
    let innerSubscribeCalled = false;

    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      if (body.type === 'recentTrades') {
        return new Response(
          JSON.stringify([
            { coin: 'BTC', side: 'B', px: '95000', sz: '0.5', time: 1_700_000_000_200, tid: 1 },
            { coin: 'BTC', side: 'A', px: '95100', sz: '0.75', time: 1_700_000_003_800, tid: 2 },
            { coin: 'BTC', side: 'B', px: '95050', sz: '1.0', time: 1_700_000_016_100, tid: 3 },
          ]),
          { status: 200 }
        );
      }
      return new Response('Unexpected Hyperliquid call', { status: 500 });
    }) as typeof fetch;

    const sentFrames: any[] = [];
    const openedWs: Array<{ url: string; onopen?: () => void; onmessage?: (ev: any) => void; closed: boolean }> = [];
    const mockWsFactory = (url: string) => {
      const ws: any = {
        url,
        closed: false,
        send(data: string) {
          sentFrames.push(JSON.parse(data));
        },
        close() {
          this.closed = true;
        },
      };
      openedWs.push(ws);
      return ws;
    };

    try {
      const provider = createHyperliquidSubMinuteProvider({
        innerProvider: {
          info: () => ({ name: 'hyperliquid', supportedTimeframes: ['1', '5', '15'] }),
          getSymbolInfo: async (ticker) => ({ ticker }),
          listSymbols: async () => [],
          getBars: async () => {
            innerGetBarsCalled = true;
            return [];
          },
          subscribe: () => {
            innerSubscribeCalled = true;
            return () => {};
          },
        },
        adapter: new HyperliquidAdapter({ timeoutMs: 1000 }),
        wsFactory: mockWsFactory as any,
      });

      const info = provider.info();
      assert.ok(info.supportedTimeframes.includes('1S'));
      assert.ok(info.supportedTimeframes.includes('15S'));

      const bars15s = await provider.getBars('BTC', '15S', { limit: 10 });
      assert.equal(bars15s.length, 2);
      assert.equal(bars15s[0].open, 95000);
      assert.equal(bars15s[0].high, 95100);
      assert.equal(bars15s[0].volume, 1.25);
      assert.equal(bars15s[1].open, 95050);
      assert.equal(innerGetBarsCalled, false);

      // Subscribe trades WS
      const streamedBars: any[] = [];
      const unsub = provider.subscribe('BTC', '15S', (bar) => streamedBars.push(bar));
      assert.equal(openedWs[0].url, 'wss://api.hyperliquid.xyz/ws');
      openedWs[0].onopen?.();
      assert.deepEqual(sentFrames[0], {
        method: 'subscribe',
        subscription: { type: 'trades', coin: 'BTC' },
      });

      openedWs[0].onmessage?.({
        data: JSON.stringify({
          channel: 'trades',
          data: [
            { coin: 'BTC', px: '95200', sz: '0.25', time: 1_700_000_017_000 },
            { coin: 'BTC', px: '95300', sz: '0.50', time: 1_700_000_020_000 },
          ],
        }),
      });
      assert.equal(streamedBars.length, 1);
      assert.equal(streamedBars[0].open, 95200);
      assert.equal(streamedBars[0].high, 95300);
      assert.equal(streamedBars[0].volume, 0.75);
      unsub();
      assert.equal(openedWs[0].closed, true);
      assert.equal(innerSubscribeCalled, false);

      // Verifikasi ChartSessionController mendaftarkan Hyperliquid sub-minute provider
      let capturedCfg: any = null;
      const controller = new ChartSessionController({
        symbol: 'BTC',
        timeframe: '15s',
        providerId: 'hyperliquid',
        workspaceFactory: (_c, cfg) => {
          capturedCfg = cfg;
          const mockCell = { id: 'cell_main', symbol: cfg.symbol, timeframe: cfg.timeframe, setSymbol() {}, setTimeframe() {} };
          return { cells: () => [mockCell], cell: () => mockCell, active: mockCell, on() {}, destroy() {} };
        },
      });
      controller.attach({
        nodeType: 1,
        tagName: 'DIV',
        clientWidth: 800,
        clientHeight: 600,
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
        addEventListener: () => {},
        removeEventListener: () => {},
      } as any);
      assert.equal(capturedCfg.timeframe, '15S');
      const hlProvider = capturedCfg.providers.hyperliquid();
      const ctrlBars = await hlProvider.getBars('BTC', '15S', { limit: 10 });
      assert.equal(ctrlBars.length, 2);
      controller.destroy();
    } finally {
      globalThis.fetch = prevFetch;
    }
  });

  it('10. SQLite Cache Guard: createPineFetchSeriesAdapter melewati sqliteLoader/sqliteSaver untuk timeframe sub-menit (< 1m)', async () => {
    let sqliteLoadCalled = false;
    let sqliteSaveCalled = false;
    let networkCalled = false;

    const fetchSeries = createPineFetchSeriesAdapter({
      sqliteLoader: async () => {
        sqliteLoadCalled = true;
        return [];
      },
      sqliteSaver: async () => {
        sqliteSaveCalled = true;
      },
      networkFetcher: async (_sym, interval) => {
        networkCalled = true;
        assert.equal(interval, '15s');
        return [
          { time: 1_700_000_000_000, open: 100, high: 101, low: 99, close: 100.5, volume: 10 },
        ];
      },
    });

    const bars = await fetchSeries('BINANCE:BTCUSDT', '15S', { limit: 10 });
    assert.equal(bars.length, 1);
    assert.equal(networkCalled, true);
    assert.equal(sqliteLoadCalled, false, 'Tidak boleh membaca cache SQLite untuk < 1m');
    assert.equal(sqliteSaveCalled, false, 'Tidak boleh menulis cache SQLite permanen untuk < 1m');
  });

  it('11. resolveSubMinuteGuard & UI TimeframeSelector/TimeframeQuickBar menyediakan grup Detik, unit s, dan guard provider', () => {
    assert.deepEqual(resolveSubMinuteGuard('15s', 'binance'), {
      allowed: true,
      effectiveTimeframe: '15s',
      fallbackApplied: false,
    });
    assert.deepEqual(resolveSubMinuteGuard('15s', 'hyperliquid'), {
      allowed: true,
      effectiveTimeframe: '15s',
      fallbackApplied: false,
    });
    assert.deepEqual(resolveSubMinuteGuard('15s', 'yahoo'), {
      allowed: false,
      effectiveTimeframe: '1m',
      fallbackApplied: true,
    });
    assert.deepEqual(resolveSubMinuteGuard('15m', 'yahoo'), {
      allowed: true,
      effectiveTimeframe: '15m',
      fallbackApplied: false,
    });

    const selectorSrc = readFileSync(
      resolve(process.cwd(), 'src/lib/components/header/TimeframeSelector.svelte'),
      'utf-8'
    );
    assert.match(selectorSrc, /id:\s*'1s'/);
    assert.match(selectorSrc, /id:\s*'5s'/);
    assert.match(selectorSrc, /id:\s*'15s'/);
    assert.match(selectorSrc, /id:\s*'30s'/);
    assert.match(selectorSrc, /'s'\s*\|\s*'m'\s*\|\s*'h'\s*\|\s*'D'/);
    assert.match(selectorSrc, /supportsSubMinuteTimeframe/);

    const quickBarSrc = readFileSync(
      resolve(process.cwd(), 'src/lib/components/TimeframeQuickBar.svelte'),
      'utf-8'
    );
    assert.match(quickBarSrc, /supportsSubMinuteTimeframe/);
    assert.match(quickBarSrc, /isSubMinuteTimeframe/);
  });

  it('12. SeriesCachePool membatasi buffer hl-subminute dan melindungi key aktif yang di-pin', async () => {
    const { createSeriesCachePool } = await import('../src/lib/services/seriesCachePool');
    const pool = createSeriesCachePool();
    const sockets: Array<{
      onopen: (() => void) | null;
      onmessage: ((e: { data: string }) => void) | null;
      onclose: (() => void) | null;
      onerror: (() => void) | null;
      send: (d: string) => void;
      close: () => void;
    }> = [];

    const provider = createHyperliquidSubMinuteProvider({
      cachePool: pool,
      innerProvider: {
        info: () => ({ supportedTimeframes: ['1m'] }),
        getBars: async () => [],
        getSymbolInfo: async () => ({}),
        listSymbols: async () => [],
        subscribe: () => () => {},
      },
      adapter: {
        fetchCandles: async () => [],
      },
      wsFactory: () => {
        const fakeWs = {
          onopen: null as (() => void) | null,
          onmessage: null as ((e: { data: string }) => void) | null,
          onclose: null as (() => void) | null,
          onerror: null as (() => void) | null,
          send: () => {},
          close: () => {},
        };
        sockets.push(fakeWs);
        return fakeWs as unknown as WebSocket;
      },
    });

    // Pin koin pertama tetap aktif selama 10 koin lain masuk dan di-unsubscribe
    const unpinFirst = provider.subscribe('COIN0', '5s', () => {});
    sockets[0].onopen?.();
    sockets[0].onmessage?.({
      data: JSON.stringify({
        channel: 'trades',
        data: [{ coin: 'COIN0', px: '10', sz: '1', time: 100_000 }],
      }),
    });

    for (let i = 1; i <= 10; i++) {
      const unsub = provider.subscribe(`COIN${i}`, '5s', () => {});
      const ws = sockets[i];
      ws.onopen?.();
      ws.onmessage?.({
        data: JSON.stringify({
          channel: 'trades',
          data: [{ coin: `COIN${i}`, px: String(10 + i), sz: '1', time: 100_000 + i * 5000 }],
        }),
      });
      unsub();
    }

    const stats = pool.getStats('hl-subminute');
    assert.ok(stats.entries <= 8, `Harus <= 8 key, dapat ${stats.entries}`);
    assert.ok(stats.totalBars <= 6_000, `Harus <= 6,000 bar, dapat ${stats.totalBars}`);
    assert.ok(stats.evictions > 0, 'Harus terjadi eviksi LRU');

    const coin0Bars = await provider.getBars('COIN0', '5s', { limit: 10 });
    assert.equal(coin0Bars.length, 1, 'COIN0 yang masih di-pin tidak boleh di-evict');
    assert.equal(coin0Bars[0].close, 10);

    unpinFirst();
  });
});
