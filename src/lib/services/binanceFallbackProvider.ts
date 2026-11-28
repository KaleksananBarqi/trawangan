import { BinanceProvider } from '@luxalgo/vela/providers/binance';
import { BinanceAdapter } from './market/adapters/binanceAdapter';
import {
  fromVelaTimeframe,
  isSubMinuteTimeframe,
  timeframeToMs,
} from '../utils/timeframeAdapter';
import {
  aggregateTradeToCandle,
  SubBarStreamAggregator,
} from '../utils/candleResampler';
import type { Candle } from '../types/market';
import type { OHLCV } from './bitunixProvider';

export const BINANCE_SUB_MINUTE_TIMEFRAMES = ['1S', '5S', '15S', '30S'] as const;
const SPOT_WS_URL = 'wss://stream.binance.com:9443';
const FUTURES_WS_URL = 'wss://fstream.binance.com';
const SUB_MINUTE_STALL_MS = 15_000;
const SUB_MINUTE_RECONNECT_MS = 2_000;
const SUB_MINUTE_POLL_MS = 1_500;

export interface BinanceProviderLike {
  info(): any;
  getBars(ticker: string, timeframe: string, range?: any): Promise<any[]>;
  getSymbolInfo(ticker: string): Promise<any>;
  listSymbols(): Promise<any[]>;
  resolveSymbolIcon?(symbol: any): string | undefined;
  subscribe(ticker: string, timeframe: string, onBar: (bar: any) => void): () => void;
}

export interface BinanceFallbackProviderDeps {
  innerProvider?: BinanceProviderLike;
  adapter?: Pick<BinanceAdapter, 'fetchCandles'>;
  wsFactory?: (url: string) => WebSocket;
}

/**
 * Membuka stream WebSocket sub-menit Binance (Spot `@kline_1s` atau Futures `@aggTrade`)
 * dengan fallback polling otomatis bila stream mengalami stall atau lingkungan tanpa WebSocket.
 */
function subscribeBinanceSubMinute(
  ticker: string,
  timeframe: string,
  bucketMs: number,
  onBar: (bar: OHLCV) => void,
  fetchLatestBars: () => Promise<OHLCV[]>,
  wsFactory?: (url: string) => WebSocket
): () => void {
  const trimmed = ticker.trim().toUpperCase();
  const isPerp = trimmed.endsWith('.P');
  const apiSymbol = trimmed.replace(/\.P$/i, '').toLowerCase();

  let closed = false;
  let ws: WebSocket | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let stallTimer: ReturnType<typeof setTimeout> | null = null;
  let pollTimer: ReturnType<typeof setTimeout> | null = null;

  const subBarAggregator = !isPerp && bucketMs > 1000 ? new SubBarStreamAggregator(bucketMs) : null;
  let currentPerpCandle: Candle | null = null;

  const clearTimers = () => {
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
    if (stallTimer) {
      clearTimeout(stallTimer);
      stallTimer = null;
    }
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    try {
      ws?.close();
    } catch {
      // Abaikan error saat menutup socket stall
    }
    ws = null;

    const poll = async () => {
      if (closed) return;
      try {
        const bars = await fetchLatestBars();
        for (const bar of bars) {
          if (!closed) onBar(bar);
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
    wsFactory ?? (typeof WebSocket !== 'undefined' ? (url: string) => new WebSocket(url) : null);

  if (!createSocket) {
    startPollingFallback();
    return () => {
      closed = true;
      clearTimers();
    };
  }

  const streamUrl = isPerp
    ? `${FUTURES_WS_URL}/ws/${apiSymbol}@aggTrade`
    : `${SPOT_WS_URL}/ws/${apiSymbol}@kline_1s`;

  const open = () => {
    if (closed) return;
    try {
      ws = createSocket(streamUrl);
    } catch {
      startPollingFallback();
      return;
    }

    stallTimer = setTimeout(startPollingFallback, SUB_MINUTE_STALL_MS);
    if (typeof (stallTimer as any)?.unref === 'function') (stallTimer as any).unref();

    ws.onmessage = (ev: MessageEvent) => {
      if (closed || pollTimer) return;
      try {
        const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : '');
        if (!msg || typeof msg !== 'object') return;

        if (!isPerp && msg.k) {
          if (stallTimer) {
            clearTimeout(stallTimer);
            stallTimer = null;
          }
          const k = msg.k;
          const klineBar: Candle = {
            time: Number(k.t),
            open: Number(k.o),
            high: Number(k.h),
            low: Number(k.l),
            close: Number(k.c),
            volume: Number(k.v ?? 0),
          };
          if (!Number.isFinite(klineBar.time) || !Number.isFinite(klineBar.close)) return;

          if (subBarAggregator) {
            const agg = subBarAggregator.pushSubBar(klineBar);
            if (agg) onBar(agg as OHLCV);
          } else {
            onBar(klineBar as OHLCV);
          }
          return;
        }

        if (isPerp && (msg.e === 'aggTrade' || (msg.p != null && msg.q != null))) {
          if (stallTimer) {
            clearTimeout(stallTimer);
            stallTimer = null;
          }
          const time = Number(msg.T ?? msg.E);
          const price = Number(msg.p);
          const quantity = Number(msg.q ?? 0);
          if (!Number.isFinite(time) || !Number.isFinite(price)) return;

          currentPerpCandle = aggregateTradeToCandle(
            currentPerpCandle,
            { time, price, quantity },
            bucketMs
          );
          onBar(currentPerpCandle as OHLCV);
        }
      } catch {
        // Abaikan payload WS non-JSON atau corrupt
      }
    };

    ws.onclose = () => {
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
  };
}

/**
 * Membungkus BinanceProvider bawaan Vela dengan:
 * 1. Pencegatan penuh timeframe sub-menit (`1s`, `5s`, `15s`, `30s`) untuk Spot & Futures `.P`
 *    (karena `BinanceProvider` bawaan Vela menolak interval `< 1m`).
 * 2. Fallback mirror Spot resmi melalui BinanceAdapter.fetchCandles ketika getBars() primer gagal.
 */
export function createBinanceFallbackProvider(
  deps: BinanceFallbackProviderDeps = {}
): BinanceProviderLike {
  const inner: BinanceProviderLike = deps.innerProvider ?? new BinanceProvider();
  const adapter = deps.adapter ?? new BinanceAdapter();

  const wrapper: BinanceProviderLike = {
    info: () => {
      const baseInfo = inner.info();
      if (baseInfo && Array.isArray(baseInfo.supportedTimeframes)) {
        const merged = Array.from(
          new Set([...BINANCE_SUB_MINUTE_TIMEFRAMES, ...baseInfo.supportedTimeframes])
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
        return subscribeBinanceSubMinute(
          ticker,
          normalizedTf,
          bucketMs,
          onBar,
          () => wrapper.getBars(ticker, normalizedTf, { limit: 3 }),
          deps.wsFactory
        );
      }
      return inner.subscribe(ticker, timeframe, onBar);
    },
    async getBars(ticker: string, timeframe: string, range: any = {}): Promise<OHLCV[]> {
      const normalizedTf = fromVelaTimeframe(timeframe);
      if (isSubMinuteTimeframe(normalizedTf)) {
        try {
          const limit = Math.min(
            Math.max(Number(range?.limit ?? range?.countBack ?? 300) || 300, 1),
            1000
          );
          const fetchFn = adapter.fetchCandles as (
            s: string,
            i: string,
            l: number,
            r?: { from?: number; to?: number }
          ) => Promise<Candle[]>;
          const candles = await fetchFn.call(adapter, ticker, normalizedTf, limit, {
            from: range?.from,
            to: range?.to,
          });
          const fromMs = range?.from;
          const toMs = range?.to;
          const filtered =
            fromMs != null || toMs != null
              ? candles.filter(
                  (c) => (fromMs == null || c.time >= fromMs) && (toMs == null || c.time <= toMs)
                )
              : candles;
          return filtered as OHLCV[];
        } catch (subErr) {
          console.warn(
            `[BinanceFallbackProvider] getBars sub-menit gagal untuk ${ticker} (${normalizedTf}):`,
            subErr
          );
          return [];
        }
      }

      const isPerp = ticker.trim().toUpperCase().endsWith('.P');
      if (isPerp) {
        return await inner.getBars(ticker, timeframe, range);
      }

      try {
        const primaryBars = await inner.getBars(ticker, timeframe, range);
        if (Array.isArray(primaryBars) && primaryBars.length > 0) {
          return primaryBars;
        }
      } catch (err) {
        console.warn(
          `[BinanceFallbackProvider] getBars primer gagal untuk ${ticker}, beralih ke mirror Spot:`,
          err
        );
      }

      try {
        const limit = Math.min(
          Math.max(Number(range?.limit ?? range?.countBack ?? 500) || 500, 1),
          1000
        );
        const candles = await adapter.fetchCandles(ticker, normalizedTf, limit);
        const fromMs = range?.from;
        const toMs = range?.to;
        if (fromMs != null || toMs != null) {
          return candles.filter(
            (c) => (fromMs == null || c.time >= fromMs) && (toMs == null || c.time <= toMs)
          ) as OHLCV[];
        }
        return candles as OHLCV[];
      } catch (fallbackErr) {
        console.warn(
          `[BinanceFallbackProvider] Fallback mirror Spot gagal untuk ${ticker}:`,
          fallbackErr
        );
        return [];
      }
    },
  };

  if (typeof inner.resolveSymbolIcon === 'function') {
    wrapper.resolveSymbolIcon = (symbol: any) => inner.resolveSymbolIcon!(symbol);
  }

  return wrapper;
}
