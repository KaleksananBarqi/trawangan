import { HyperliquidProvider } from '@luxalgo/vela/providers/hyperliquid';
import {
  HyperliquidAdapter,
  normalizeHyperliquidCoin,
} from './market/adapters/hyperliquidAdapter';
import {
  fromVelaTimeframe,
  isSubMinuteTimeframe,
  timeframeToMs,
} from '../utils/timeframeAdapter';
import { aggregateTradeToCandle } from '../utils/candleResampler';
import type { Candle } from '../types/market';
import type { OHLCV } from './bitunixProvider';
import { sharedSeriesCachePool, type SeriesCachePool } from './seriesCachePool';
import { createWsHeartbeat } from './streamHealthGuard';

export const HYPERLIQUID_SUB_MINUTE_TIMEFRAMES = ['1S', '5S', '15S', '30S'] as const;
const HYPERLIQUID_WS_URL = 'wss://api.hyperliquid.xyz/ws';
const SUB_MINUTE_STALL_MS = 15_000;
const SUB_MINUTE_RECONNECT_MS = 2_000;
const SUB_MINUTE_PING_MS = 30_000;
const SUB_MINUTE_POLL_MS = 1_500;
const MAX_BUFFER_BARS = 1500;

export interface HyperliquidProviderLike {
  info(): any;
  getBars(ticker: string, timeframe: string, range?: any): Promise<any[]>;
  getSymbolInfo(ticker: string): Promise<any>;
  listSymbols(): Promise<any[]>;
  resolveSymbolIcon?(symbol: any): string | undefined;
  subscribe(ticker: string, timeframe: string, onBar: (bar: any) => void): () => void;
}

export interface HyperliquidSubMinuteProviderDeps {
  innerProvider?: HyperliquidProviderLike;
  adapter?: Pick<HyperliquidAdapter, 'fetchCandles'>;
  wsFactory?: (url: string) => WebSocket;
  cachePool?: SeriesCachePool;
}

function parseCoinForStream(ticker: string): string {
  const trimmed = (ticker || '').trim();
  return trimmed.includes('/') ? trimmed : normalizeHyperliquidCoin(trimmed);
}

/**
 * Membungkus HyperliquidProvider bawaan Vela dengan pencegatan timeframe sub-menit
 * (`1s`, `5s`, `15s`, `30s`) melalui agregasi stream WebSocket `trades` dan seed `recentTrades`.
 * Timeframe `>= 1m` didelegasikan langsung ke `HyperliquidProvider` bawaan Vela.
 */
export function createHyperliquidSubMinuteProvider(
  deps: HyperliquidSubMinuteProviderDeps = {}
): HyperliquidProviderLike {
  const inner: HyperliquidProviderLike = deps.innerProvider ?? new HyperliquidProvider();
  const adapter = deps.adapter ?? new HyperliquidAdapter();
  const cachePool = deps.cachePool ?? sharedSeriesCachePool;

  // Buffer bar live per (coin, bucketMs) disimpan di SeriesCachePool (max 8 key / 6,000 bar)
  const recordLiveBar = (key: string, bar: Candle) => {
    let map = cachePool.get<Map<number, Candle>>('hl-subminute', key);
    if (!map) {
      map = new Map<number, Candle>();
    }
    map.set(bar.time, { ...bar });
    if (map.size > MAX_BUFFER_BARS) {
      const oldestKey = map.keys().next().value;
      if (oldestKey !== undefined) {
        map.delete(oldestKey);
      }
    }
    cachePool.set('hl-subminute', key, map);
  };

  const subscribeSubMinute = (
    ticker: string,
    normalizedTf: string,
    bucketMs: number,
    onBar: (bar: OHLCV) => void
  ): (() => void) => {
    const coin = parseCoinForStream(ticker);
    const bufferKey = `${coin}:${bucketMs}`;
    // Lindungi key aktif dari eviksi LRU selama subscription berlangsung
    const unpin = cachePool.pin('hl-subminute', bufferKey);
    let closed = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let stallTimer: ReturnType<typeof setTimeout> | null = null;
    let pollTimer: ReturnType<typeof setTimeout> | null = null;
    let currentCandle: Candle | null = null;

    const heartbeat = createWsHeartbeat({
      pingIntervalMs: SUB_MINUTE_PING_MS,
      buildPingFrame: () => JSON.stringify({ method: 'ping' }),
      staleMs: Number.POSITIVE_INFINITY,
      onStale: () => {
        // Kegagalan ping/disconnect ditangani oleh onclose/stallTimer.
      },
    });

    // Seed candle aktif terakhir dari buffer jika sudah ada
    const existingMap = cachePool.get<Map<number, Candle>>('hl-subminute', bufferKey);
    if (existingMap && existingMap.size > 0) {
      const sorted = Array.from(existingMap.values()).sort((a, b) => a.time - b.time);
      currentCandle = { ...sorted[sorted.length - 1] };
    }

    const clearTimers = () => {
      heartbeat.stop();
      if (stallTimer) {
        clearTimeout(stallTimer);
        stallTimer = null;
      }
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (pollTimer) {
        clearTimeout(pollTimer);
        pollTimer = null;
      }
    };

    const startPollingFallback = () => {
      if (closed || pollTimer) return;
      clearTimers();
      try {
        ws?.close();
      } catch {
        // Abaikan error penutupan socket
      }
      ws = null;

      const poll = async () => {
        if (closed) return;
        try {
          const bars = await wrapper.getBars(ticker, normalizedTf, { limit: 3 });
          for (const b of bars) {
            if (!closed) onBar(b);
          }
        } catch {
          // Abaikan error polling sementara
        }
        if (!closed) {
          pollTimer = setTimeout(() => void poll(), SUB_MINUTE_POLL_MS);
          if (typeof (pollTimer as any)?.unref === 'function') (pollTimer as any).unref();
        }
      };

      void poll();
    };

    const createSocket =
      deps.wsFactory ?? (typeof WebSocket !== 'undefined' ? (url: string) => new WebSocket(url) : null);

    if (!createSocket) {
      startPollingFallback();
      return () => {
        closed = true;
        clearTimers();
      };
    }

    const open = () => {
      if (closed || pollTimer) return;
      try {
        ws = createSocket(HYPERLIQUID_WS_URL);
      } catch {
        startPollingFallback();
        return;
      }

      stallTimer = setTimeout(startPollingFallback, SUB_MINUTE_STALL_MS);
      if (typeof (stallTimer as any)?.unref === 'function') (stallTimer as any).unref();

      ws.onopen = () => {
        try {
          ws?.send(
            JSON.stringify({
              method: 'subscribe',
              subscription: { type: 'trades', coin },
            })
          );
        } catch {
          // Abaikan error pengiriman frame awal
        }
        heartbeat.start((frame) => {
          if (closed || pollTimer) return;
          ws?.send(frame);
        });
      };

      ws.onmessage = (ev: MessageEvent) => {
        if (closed || pollTimer) return;
        heartbeat.markFrame();
        try {
          const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : '');
          if (msg?.channel !== 'trades' || !Array.isArray(msg.data) || msg.data.length === 0) {
            return;
          }

          if (stallTimer) {
            clearTimeout(stallTimer);
            stallTimer = null;
          }

          let lastEmittedBucket = currentCandle?.time ?? -1;
          let updatedInBatch = false;

          for (const trade of msg.data) {
            const tradeCoin = trade?.coin ? String(trade.coin) : coin;
            if (
              tradeCoin !== coin &&
              tradeCoin.toUpperCase() !== coin.toUpperCase()
            ) {
              continue;
            }
            const time = Number(trade?.time ?? 0);
            const price = parseFloat(trade?.px);
            const quantity = parseFloat(trade?.sz ?? '0');
            if (!Number.isFinite(time) || time <= 0 || !Number.isFinite(price)) continue;

            const prevCandle = currentCandle;
            const nextCandle = aggregateTradeToCandle(
              currentCandle,
              { time, price, quantity },
              bucketMs
            );

            // Saat melintasi bucket baru, pastikan bar bucket sebelumnya juga di-emit sebelum bucket baru
            if (prevCandle && nextCandle.time > prevCandle.time && prevCandle.time !== lastEmittedBucket) {
              recordLiveBar(bufferKey, prevCandle);
              onBar(prevCandle as OHLCV);
              lastEmittedBucket = prevCandle.time;
            }

            currentCandle = nextCandle;
            recordLiveBar(bufferKey, currentCandle);
            updatedInBatch = true;
          }

          if (updatedInBatch && currentCandle) {
            onBar(currentCandle as OHLCV);
          }
        } catch {
          // Abaikan payload WS corrupt
        }
      };

      ws.onclose = () => {
        heartbeat.stop();
        if (!closed && !pollTimer) {
          reconnectTimer = setTimeout(open, SUB_MINUTE_RECONNECT_MS);
          if (typeof (reconnectTimer as any)?.unref === 'function') (reconnectTimer as any).unref();
        }
      };

      ws.onerror = () => {
        try {
          ws?.close();
        } catch {
          // Abaikan error penutupan socket
        }
      };
    };

    open();

    return () => {
      closed = true;
      clearTimers();
      try {
        ws?.close();
      } catch {
        // Abaikan error penutupan socket
      }
      unpin();
    };
  };

  const wrapper: HyperliquidProviderLike = {
    info: () => {
      const baseInfo = inner.info();
      if (baseInfo && Array.isArray(baseInfo.supportedTimeframes)) {
        const merged = Array.from(
          new Set([...HYPERLIQUID_SUB_MINUTE_TIMEFRAMES, ...baseInfo.supportedTimeframes])
        );
        return { ...baseInfo, supportedTimeframes: merged };
      }
      return baseInfo;
    },
    getSymbolInfo: (ticker: string) => inner.getSymbolInfo(ticker),
    listSymbols: () => inner.listSymbols(),
    subscribe: (ticker: string, timeframe: string, onBar: (bar: any) => void) => {
      const normalizedTf = fromVelaTimeframe(timeframe);
      if (isSubMinuteTimeframe(normalizedTf)) {
        const bucketMs = timeframeToMs(normalizedTf);
        return subscribeSubMinute(ticker, normalizedTf, bucketMs, onBar);
      }
      return inner.subscribe(ticker, timeframe, onBar);
    },
    async getBars(ticker: string, timeframe: string, range: any = {}): Promise<OHLCV[]> {
      const normalizedTf = fromVelaTimeframe(timeframe);
      if (!isSubMinuteTimeframe(normalizedTf)) {
        return inner.getBars(ticker, timeframe, range);
      }

      const coin = parseCoinForStream(ticker);
      const bucketMs = timeframeToMs(normalizedTf);
      const bufferKey = `${coin}:${bucketMs}`;
      const limit = Math.min(
        Math.max(Number(range?.limit ?? range?.countBack ?? 300) || 300, 1),
        1000
      );

      let fetched: Candle[] = [];
      try {
        fetched = await adapter.fetchCandles(ticker, normalizedTf, limit);
      } catch (err) {
        console.warn(
          `[HyperliquidSubMinuteProvider] getBars sub-menit gagal untuk ${ticker} (${normalizedTf}):`,
          err
        );
      }

      const mergedMap = new Map<number, Candle>();
      for (const bar of fetched) {
        mergedMap.set(bar.time, bar);
      }
      const buffered = cachePool.get<Map<number, Candle>>('hl-subminute', bufferKey);
      if (buffered) {
        for (const [ts, bar] of buffered.entries()) {
          mergedMap.set(ts, bar);
        }
      }

      let result = Array.from(mergedMap.values()).sort((a, b) => a.time - b.time);
      const fromMs = range?.from;
      const toMs = range?.to;
      if (fromMs != null || toMs != null) {
        result = result.filter(
          (c) => (fromMs == null || c.time >= fromMs) && (toMs == null || c.time <= toMs)
        );
      }
      if (fromMs == null && result.length > limit) {
        result = result.slice(-limit);
      }
      return result as OHLCV[];
    },
  };

  if (typeof inner.resolveSymbolIcon === 'function') {
    wrapper.resolveSymbolIcon = (symbol: any) => inner.resolveSymbolIcon!(symbol);
  }

  return wrapper;
}
