import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BybitProvider,
  BYBIT_LINEAR_WS_URL,
  BYBIT_SPOT_WS_URL,
} from '../src/lib/services/bybitProvider';
import type { OHLCV, WebSocketLike } from '../src/lib/services/bitunixProvider';
import { MarketFeedService } from '../src/lib/services/market';
import { StreamGuardCoordinator, wrapProviderWithStreamGuard } from '../src/lib/services/streamHealthGuard';
import { ChartSessionController, resolveVelaSymbol } from '../src/lib/services/chartSessionController';

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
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

describe('Tiket #261: BybitProvider Vela Feeder & WebSocket v5', () => {
  test('1. info(), getSymbolInfo(), dan listSymbols(): membedakan Spot dan Linear Perpetual (.P)', async () => {
    const provider = new BybitProvider();
    const info = provider.info();

    assert.equal(info.name, 'bybit');
    assert.equal(info.displayName, 'Bybit');
    assert.equal(info.capabilities.enumerate, true);
    assert.equal(info.capabilities.stream, true);
    assert.equal(info.capabilities.symbolInfo, true);

    const spotInfo = await provider.getSymbolInfo('bybit:BTC/USDT');
    assert.equal(spotInfo.tickerid, 'BYBIT:BTCUSDT');
    assert.equal(spotInfo.ticker, 'BTCUSDT');
    assert.equal(spotInfo.exchange, 'BYBIT');
    assert.match(String(spotInfo.description), /Spot/i);

    const perpInfo = await provider.getSymbolInfo('bybit:BTCUSDT.P');
    assert.equal(perpInfo.tickerid, 'BYBIT:BTCUSDT.P');
    assert.equal(perpInfo.ticker, 'BTCUSDT.P');
    assert.equal(perpInfo.exchange, 'BYBIT');
    assert.match(String(perpInfo.description), /Perpetual/i);

    const symbols = await provider.listSymbols();
    assert.ok(symbols.some((s) => s.symbol === 'BTCUSDT'));
    assert.ok(symbols.some((s) => s.symbol === 'BTCUSDT.P'));
  });

  test('2. getBars() & fetchBarsStrict(): Spot vs Linear (.P), reverse-chronological sorting, dan pagination mundur via cursor end', async () => {
    const requestedUrls: string[] = [];

    await withMockFetch(async (url) => {
      requestedUrls.push(url);
      const parsed = new URL(url);
      const category = parsed.searchParams.get('category');
      const symbol = parsed.searchParams.get('symbol');
      const interval = parsed.searchParams.get('interval');
      const limit = Number(parsed.searchParams.get('limit'));
      const end = parsed.searchParams.get('end');

      if (category === 'spot' && symbol === 'ETHBTC' && interval === '60') {
        return new Response(
          JSON.stringify({
            retCode: 0,
            result: {
              list: [
                ['1700007200000', '0.052', '0.053', '0.051', '0.0525', '150'],
                ['1700003600000', '0.051', '0.052', '0.050', '0.052', '120'],
              ],
            },
          }),
          { status: 200 }
        );
      }

      if (category === 'linear' && symbol === 'BTCUSDT' && interval === '15') {
        // Simulasikan 2 halaman pagination mundur (1000 + 200 = 1200 bar)
        if (!end) {
          const base = 1700000000000 + 200 * 900_000;
          const page1 = Array.from({ length: limit }, (_, idx) => {
            const i = limit - 1 - idx; // reverse-chronological
            const t = base + i * 900_000;
            return [String(t), '94000', '94100', '93900', '94050', '10'];
          });
          return new Response(JSON.stringify({ retCode: 0, result: { list: page1 } }), { status: 200 });
        }
        const endNum = Number(end);
        const page2 = Array.from({ length: limit }, (_, idx) => {
          const t = endNum - idx * 900_000 - 1;
          // Selaraskan ke timestamp kelipatan rapi di bawah endNum
          const aligned = Math.floor((endNum - 899_999) / 900_000) * 900_000 - idx * 900_000;
          void t;
          return [String(aligned), '93000', '93100', '92900', '93050', '5'];
        });
        return new Response(JSON.stringify({ retCode: 0, result: { list: page2 } }), { status: 200 });
      }

      return new Response(JSON.stringify({ retCode: 10001, retMsg: 'Bad request' }), { status: 400 });
    }, async () => {
      const provider = new BybitProvider({ timeoutMs: 2000 });

      // Spot non-USDT (ETHBTC) + timeframe 1h -> interval 60, terurut ascending
      const spotBars = await provider.getBars('bybit:ETH/BTC', '1h', { countBack: 2 });
      assert.equal(spotBars.length, 2);
      assert.equal(spotBars[0].time, 1700003600000);
      assert.equal(spotBars[1].time, 1700007200000);
      assert.equal(spotBars[1].close, 0.0525);

      // Linear perpetual (.P) dengan pagination mundur 1200 bar (limit 1000 + 200 via ?end=)
      const perpBars = await provider.getBars('bybit:BTCUSDT.P', '15m', { countBack: 1200 });
      assert.equal(perpBars.length, 1200);
      for (let i = 1; i < perpBars.length; i++) {
        assert.ok(perpBars[i].time > perpBars[i - 1].time, 'Candle harus terurut ascending tanpa duplikat');
      }

      const perpRequests = requestedUrls.filter((u) => u.includes('category=linear&symbol=BTCUSDT'));
      assert.equal(perpRequests.length, 2);
      assert.ok(perpRequests[1].includes('&end='), 'Halaman kedua harus mengirim cursor parameter end');

      // fetchBarsStrict melempar error jika gagal, sedangkan getBars fail-soft []
      await assert.rejects(() => provider.fetchBarsStrict('bybit:FAILUSDT', '15m'));
      const softFail = await provider.getBars('bybit:FAILUSDT', '15m', {});
      assert.deepEqual(softFail, []);
    });
  });

  test('3. subscribe(): memilih WebSocket Spot vs Linear (.P), mengirim subscribe kline.<interval>.<symbol>, heartbeat ping, dan mem-parsing push bar', async () => {
    const sockets: Array<{
      url: string;
      sent: any[];
      closed: boolean;
      emitOpen: () => void;
      emitMessage: (payload: any) => void;
      emitClose: () => void;
    }> = [];

    const createFakeWs = (url: string) => {
      const state: any = {
        url,
        sent: [] as any[],
        closed: false,
        readyState: 0,
        onopen: null as any,
        onmessage: null as any,
        onclose: null as any,
        onerror: null as any,
        send(data: string) {
          state.sent.push(JSON.parse(data));
        },
        close() {
          state.closed = true;
          state.readyState = 3;
        },
        emitOpen() {
          state.readyState = 1;
          state.onopen?.();
        },
        emitMessage(payload: any) {
          state.onmessage?.({ data: JSON.stringify(payload) });
        },
        emitClose() {
          state.readyState = 3;
          state.onclose?.();
        },
      };
      sockets.push(state);
      return state;
    };

    const clearedKeys: string[] = [];
    const reportedStates: Array<{ sourceKey: string; providerId: string; state: string }> = [];

    const provider = new BybitProvider({
      wsFactory: createFakeWs,
      pingIntervalMs: 25,
      staleMs: 5000,
      pongTimeoutMs: 5000,
      healthSink: {
        reportStreamState(sourceKey, providerId, state) {
          reportedStates.push({ sourceKey, providerId, state });
        },
        clearStreamState(sourceKey) {
          clearedKeys.push(sourceKey);
        },
      },
    });

    // A. Spot subscription
    const spotBars: any[] = [];
    const unsubSpot = provider.subscribe('bybit:ETHUSDT', '15m', (bar) => spotBars.push(bar));
    assert.equal(sockets.length, 1);
    assert.equal(sockets[0].url, 'wss://stream.bybit.com/v5/public/spot');

    sockets[0].emitOpen();
    assert.deepEqual(sockets[0].sent[0], {
      op: 'subscribe',
      args: ['kline.15.ETHUSDT'],
    });

    // Tunggu minimal 1 ping heartbeat
    await new Promise((r) => setTimeout(r, 40));
    assert.ok(
      sockets[0].sent.some((frame) => frame.op === 'ping'),
      'Harus mengirim heartbeat { op: "ping" }'
    );
    sockets[0].emitMessage({ op: 'pong', ret_msg: 'pong', success: true });

    // Push bar pertama, forming update di bucket sama, dan frame usang yang harus diabaikan
    sockets[0].emitMessage({
      topic: 'kline.15.ETHUSDT',
      data: [
        {
          start: 1700000900000,
          end: 1700001799999,
          interval: '15',
          open: '2200',
          high: '2215',
          low: '2195',
          close: '2210',
          volume: '45.5',
          confirm: false,
          timestamp: 1700001000000,
        },
      ],
    });
    sockets[0].emitMessage({
      topic: 'kline.15.ETHUSDT',
      data: [
        {
          start: 1700000900000,
          end: 1700001799999,
          interval: '15',
          open: '2200',
          high: '2225',
          low: '2195',
          close: '2220',
          volume: '60.2',
          confirm: true,
          timestamp: 1700001799999,
        },
      ],
    });
    sockets[0].emitMessage({
      topic: 'kline.15.ETHUSDT',
      data: [
        {
          start: 1700000000000, // usang (< currentBar.time)
          open: '2190',
          high: '2200',
          low: '2185',
          close: '2195',
          volume: '10',
        },
      ],
    });

    assert.equal(spotBars.length, 2);
    assert.equal(spotBars[0].close, 2210);
    assert.equal(spotBars[1].high, 2225);
    assert.equal(spotBars[1].close, 2220);
    assert.equal(spotBars[1].volume, 60.2);
    assert.ok(reportedStates.some((s) => s.providerId === 'bybit' && s.state === 'connected'));

    unsubSpot();
    assert.equal(sockets[0].closed, true);
    assert.equal(clearedKeys.length, 1);

    // B. Linear Perpetual (.P) subscription
    const perpBars: any[] = [];
    const unsubPerp = provider.subscribe('bybit:BTCUSDT.P', '1h', (bar) => perpBars.push(bar));
    assert.equal(sockets.length, 2);
    assert.equal(sockets[1].url, 'wss://stream.bybit.com/v5/public/linear');
    sockets[1].emitOpen();
    assert.deepEqual(sockets[1].sent[0], {
      op: 'subscribe',
      args: ['kline.60.BTCUSDT'],
    });
    unsubPerp();
    assert.equal(sockets[1].closed, true);
  });

  test('4. Watchdog, StreamHealthSink, dan Fallback REST Anti-Flicker saat WebSocket Bybit terputus', async () => {
    const feed = new MarketFeedService();
    await feed.setActiveProvider('bybit');

    class FakeDroppingSocket implements WebSocketLike {
      readyState = 1;
      onopen: ((ev?: any) => void) | null = null;
      onmessage: ((ev: { data: any }) => void) | null = null;
      onclose: ((ev?: any) => void) | null = null;
      onerror: ((err?: any) => void) | null = null;
      constructor(public url: string) {
        setTimeout(() => {
          this.readyState = 3;
          this.onclose?.();
        }, 5);
      }
      send() {}
      close() {
        this.readyState = 3;
      }
    }

    let bybitRestOk = true;
    const observedStates: string[] = [];
    const trackingSink = {
      reportStreamState(k: string, p: string, state: any, msg?: string) {
        observedStates.push(state);
        feed.reportStreamState(k, p, state, msg);
      },
      clearStreamState(k: string) {
        feed.clearStreamState(k);
      },
    };

    const bybitProv = new BybitProvider({
      wsFactory: (u) => new FakeDroppingSocket(u),
      healthSink: trackingSink,
      pollFallbackMs: 20,
      baseBackoffMs: 25,
      maxBackoffMs: 40,
      staleMs: 5000,
      pingIntervalMs: 5000,
    });

    await withMockFetch(async (url) => {
      if (url.includes('/v5/market/kline')) {
        if (!bybitRestOk) return new Response('Down', { status: 503 });
        return new Response(
          JSON.stringify({
            retCode: 0,
            result: {
              list: [[String(Date.now() - 60_000), '94100', '94200', '94000', '94150', '15']],
            },
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    }, async () => {
      const wrappedBybit = wrapProviderWithStreamGuard(
        bybitProv,
        'bybit',
        new StreamGuardCoordinator(trackingSink),
        {
          healthSink: trackingSink,
          watchdogCheckMs: 30,
          staleStreamMs: 60,
        }
      );

      const receivedBars: OHLCV[] = [];
      const unsub = wrappedBybit.subscribe('BTCUSDT.P', '15', (b: OHLCV) => receivedBars.push(b));
      await delay(140);

      assert.ok(observedStates.includes('stalled'), 'Putus WS pertama wajib melapor stalled');
      assert.equal(
        feed.getConnectionStatus().state,
        'connected',
        'Saat fallback REST Bybit sehat, status feed harus pulih ke connected'
      );
      assert.ok(receivedBars.length >= 1, 'Fallback REST harus tetap mengirimkan bar ke chart');

      // Anti-flicker saat fallback REST sehat
      const countAtSteady = observedStates.length;
      await delay(80);
      const addedWhileHealthy = observedStates.slice(countAtSteady);
      assert.ok(
        !addedWhileHealthy.includes('stalled') && !addedWhileHealthy.includes('blocked'),
        'Saat fallback REST sehat berkelanjutan, background WS retry tidak boleh mem-flicker stalled/blocked'
      );

      // Saat REST ikut mati -> harus naik ke stalled/blocked lagi
      bybitRestOk = false;
      await delay(130);
      assert.notEqual(
        feed.getConnectionStatus().state,
        'connected',
        'Saat REST fallback ikut gagal, Guard wajib kembali mendeteksi stalled/blocked'
      );

      unsub();
    });
  });

  test('5. ChartSessionController: mendaftarkan bybit pada providers dan merutekan simbol bybit:BTCUSDT.P', async () => {
    let capturedWorkspaceConfig: any = null;
    let activeSymbol = 'bybit:BTCUSDT';

    const controller = new ChartSessionController({
      symbol: 'BTCUSDT',
      timeframe: '15m',
      providerId: 'bybit',
      workspaceFactory: (_container, cfg) => {
        capturedWorkspaceConfig = cfg;
        const mockCell = {
          id: 'cell_main',
          symbol: cfg.symbol,
          timeframe: cfg.timeframe,
          setSymbol(sym: string) {
            activeSymbol = sym;
            this.symbol = sym;
          },
          setTimeframe(tf: string) {
            this.timeframe = tf;
          },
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
      clientWidth: 1200,
      clientHeight: 800,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 1200, height: 800 }),
      addEventListener: () => {},
      removeEventListener: () => {},
    };

    controller.attach(mockContainer);

    assert.ok(capturedWorkspaceConfig, 'Workspace config harus diteruskan ke factory');
    assert.equal(capturedWorkspaceConfig.symbol, 'bybit:BTCUSDT');
    assert.equal(
      typeof capturedWorkspaceConfig.providers?.bybit,
      'function',
      'rawProviderFactories wajib mendaftarkan factory provider bybit'
    );

    const bybitInstance = capturedWorkspaceConfig.providers.bybit();
    assert.equal(bybitInstance.info().name, 'bybit');
    assert.equal(typeof bybitInstance.getBars, 'function');
    assert.equal(typeof bybitInstance.subscribe, 'function');

    await controller.setSymbol('BTCUSDT.P', '1h', 'bybit');
    assert.equal(activeSymbol, 'bybit:BTCUSDT.P');
    assert.equal(resolveVelaSymbol('BTCUSDT.P', 'bybit'), 'bybit:BTCUSDT.P');
    assert.notEqual(resolveVelaSymbol('BTCUSDT.P', 'bybit'), resolveVelaSymbol('BTCUSDT.P', 'binance'));

    controller.destroy();
  });
});
