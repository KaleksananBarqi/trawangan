/**
 * Bybit Spot & Linear Perpetual Market Data Provider untuk Vela WebGL2 Engine
 * Mendukung pembacaan candle historis v5 (Spot & Linear .P, reverse-chronological sorting + pagination),
 * live WebSocket streaming (wss://stream.bybit.com/v5/public/spot & linear),
 * heartbeat ping/pong, deteksi silent-stall watchdog, exponential backoff reconnect, dan fallback REST polling.
 */

import { VERIFIED_CRYPTO_ASSETS } from './market/constants';
import {
  BYBIT_REST_BASE,
  parseBybitKlineRows,
  parseBybitSymbol,
  type BybitCategory,
} from './market/adapters/bybitAdapter';
import { toExchangeInterval } from '../utils/timeframeAdapter';
import type { BarRange, OHLCV, SymbolDescriptor, SymbolInfo, WebSocketLike } from './bitunixProvider';
import { universalFetch } from './httpClient';
import {
  computeExponentialBackoffMs,
  createPollingSubscription,
  type ManagedStreamHandle,
  type StreamHealthSink,
} from './streamHealthGuard';

export interface BybitProviderOptions {
  wsFactory?: (url: string) => WebSocketLike;
  healthSink?: StreamHealthSink;
  wsUrl?: string;
  spotWsUrl?: string;
  linearWsUrl?: string;
  staleMs?: number;
  pingIntervalMs?: number;
  pongTimeoutMs?: number;
  pollFallbackMs?: number;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  timeoutMs?: number;
  now?: () => number;
}

export const BYBIT_SPOT_WS_URL = 'wss://stream.bybit.com/v5/public/spot';
export const BYBIT_LINEAR_WS_URL = 'wss://stream.bybit.com/v5/public/linear';

const BYBIT_MAX_KLINE_LIMIT = 1000;
const BYBIT_MAX_PAGES = 10;

const BYBIT_INTERVAL_MS_MAP: Record<string, number> = {
  '1': 60_000,
  '3': 180_000,
  '5': 300_000,
  '15': 900_000,
  '30': 1_800_000,
  '60': 3_600_000,
  '120': 7_200_000,
  '240': 14_400_000,
  '360': 21_600_000,
  '720': 43_200_000,
  D: 86_400_000,
  W: 604_800_000,
  M: 2_592_000_000,
};

function unrefTimer(timer: any): void {
  if (typeof timer?.unref === 'function') {
    timer.unref();
  }
}

export function getBybitIntervalMs(interval: string): number {
  return BYBIT_INTERVAL_MS_MAP[interval] ?? 900_000;
}

function normalizeEpochMs(val?: number): number | undefined {
  if (val == null || !Number.isFinite(val) || val <= 0) return undefined;
  return val < 1e11 ? Math.floor(val * 1000) : Math.floor(val);
}

export class BybitProvider {
  private activeSubscriptions = new Map<string, ManagedStreamHandle>();
  private options: BybitProviderOptions;
  private now: () => number;

  constructor(options: BybitProviderOptions = {}) {
    this.options = options;
    this.now = options.now ?? (() => Date.now());
  }

  public setHealthSink(sink?: StreamHealthSink): void {
    this.options.healthSink = sink;
  }

  info() {
    return {
      name: 'bybit',
      displayName: 'Bybit',
      description: 'Bybit Spot & Linear Perpetual (Public API v5)',
      capabilities: {
        enumerate: true,
        stream: true,
        symbolInfo: true,
      },
    };
  }

  /**
   * Mengambil candle historis Bybit v5 secara ketat dengan pagination mundur via cursor `end`.
   * Melempar error apabila seluruh permintaan gagal agar guard koneksi dapat mendeteksi gangguan.
   */
  public async fetchBarsStrict(
    ticker: string,
    timeframe: string,
    range: BarRange = {}
  ): Promise<OHLCV[]> {
    const parsed = parseBybitSymbol(ticker);
    const interval = toExchangeInterval(timeframe, 'bybit');
    const wantLimit = Math.min(Math.max(range?.limit ?? range?.countBack ?? 300, 1), 5000);
    const timeoutMs = this.options.timeoutMs ?? 8000;
    const fromMs = normalizeEpochMs(range?.from);
    const toMs = normalizeEpochMs(range?.to);

    const byTime = new Map<number, OHLCV>();
    let cursorEndTime = toMs;
    let lastError: unknown = null;

    for (let page = 0; page < BYBIT_MAX_PAGES; page++) {
      const remaining = wantLimit - byTime.size;
      if (remaining <= 0) break;

      const pageLimit = Math.min(Math.max(remaining, 1), BYBIT_MAX_KLINE_LIMIT);
      const url = new URL(`${BYBIT_REST_BASE}/v5/market/kline`);
      url.searchParams.set('category', parsed.category);
      url.searchParams.set('symbol', parsed.cleanSymbol);
      url.searchParams.set('interval', interval);
      url.searchParams.set('limit', String(pageLimit));
      if (cursorEndTime != null) {
        url.searchParams.set('end', String(cursorEndTime));
      }

      try {
        const res = await universalFetch(url.toString(), { timeoutMs });
        if (!res.ok) {
          throw new Error(`Bybit HTTP Error: ${res.status} ${res.statusText}`);
        }
        const json = await res.json();
        if (!json || json.retCode !== 0 || !Array.isArray(json.result?.list)) {
          throw new Error(
            `Bybit API Error: ${json?.retCode ?? 'unknown'} ${json?.retMsg || 'Invalid payload'}`
          );
        }

        const chunk = parseBybitKlineRows(json.result.list);
        if (chunk.length === 0) break;

        for (const bar of chunk) {
          if (fromMs == null || bar.time >= fromMs) {
            byTime.set(bar.time, bar);
          }
        }

        const oldestInChunk = chunk[0].time;
        if (fromMs != null && oldestInChunk <= fromMs) break;
        if (chunk.length < pageLimit) break;
        if (byTime.size >= wantLimit) break;

        const nextCursor = oldestInChunk - 1;
        if (cursorEndTime != null && nextCursor >= cursorEndTime) break;
        cursorEndTime = nextCursor;
      } catch (err) {
        lastError = err;
        break;
      }
    }

    if (byTime.size > 0) {
      let bars = Array.from(byTime.values()).sort((a, b) => a.time - b.time);
      if (fromMs != null) {
        bars = bars.filter((b) => b.time >= fromMs);
      }
      if (toMs != null) {
        bars = bars.filter((b) => b.time <= toMs);
      }
      return bars.length > wantLimit ? bars.slice(-wantLimit) : bars;
    }

    if (lastError) {
      throw lastError;
    }

    return [];
  }

  /**
   * Mengambil candle historis dari Bybit Public API v5 (fail-soft untuk kompatibilitas Vela)
   */
  async getBars(ticker: string, timeframe: string, range: BarRange = {}): Promise<OHLCV[]> {
    try {
      return await this.fetchBarsStrict(ticker, timeframe, range);
    } catch (_) {
      return [];
    }
  }

  /**
   * Mengembalikan metadata simbol untuk legend, skala harga, dan header status Vela
   */
  async getSymbolInfo(ticker: string): Promise<SymbolInfo> {
    const parsed = parseBybitSymbol(ticker);
    const kindLabel = parsed.isPerp ? 'Linear Perpetual' : 'Spot';

    return {
      tickerid: `BYBIT:${parsed.displaySymbol}`,
      name: parsed.displaySymbol,
      ticker: parsed.displaySymbol,
      description: `${parsed.cleanSymbol} ${kindLabel} (Bybit)`,
      type: 'crypto',
      session: '24x7',
      exchange: 'BYBIT',
      listed_exchange: 'BYBIT',
      timezone: 'Etc/UTC',
      minmov: 1,
      pricescale: parsed.cleanSymbol.includes('BTC') || parsed.cleanSymbol.includes('ETH') ? 100 : 10000,
      has_intraday: true,
      supported_resolutions: ['1', '3', '5', '15', '30', '60', '120', '240', '360', '720', '1D', '1W', '1M'],
      volume_precision: 4,
    };
  }

  /**
   * Katalog simbol utama Bybit (Spot dan Linear Perpetual)
   */
  async listSymbols(): Promise<SymbolDescriptor[]> {
    const list: SymbolDescriptor[] = [];
    for (const asset of VERIFIED_CRYPTO_ASSETS.slice(0, 10)) {
      list.push({
        symbol: `${asset.base}USDT.P`,
        ticker: `${asset.base}USDT.P`,
        description: `${asset.name} / TetherUS Linear Perpetual`,
        type: 'crypto',
      });
      list.push({
        symbol: `${asset.base}USDT`,
        ticker: `${asset.base}USDT`,
        description: `${asset.name} / TetherUS Spot`,
        type: 'crypto',
      });
    }
    return list;
  }

  private resolveWsUrl(category: BybitCategory): string {
    if (this.options.wsUrl) return this.options.wsUrl;
    return category === 'linear'
      ? (this.options.linearWsUrl ?? BYBIT_LINEAR_WS_URL)
      : (this.options.spotWsUrl ?? BYBIT_SPOT_WS_URL);
  }

  private createSocket(url: string): WebSocketLike | null {
    if (this.options.wsFactory) {
      return this.options.wsFactory(url);
    }
    if (typeof WebSocket !== 'undefined') {
      return new WebSocket(url) as unknown as WebSocketLike;
    }
    return null;
  }

  /**
   * Memaksa penyambungan ulang seluruh live stream Bybit yang sedang aktif
   */
  public reconnectAll(): void {
    for (const handle of this.activeSubscriptions.values()) {
      handle.reconnect();
    }
  }

  /**
   * Live streaming WebSocket publik Bybit v5 (Spot & Linear) dengan heartbeat ping/pong,
   * watchdog silent-stall, hybrid REST polling fallback, dan reconnect backoff eksponensial.
   */
  subscribe(ticker: string, timeframe: string, onBar: (bar: OHLCV) => void): () => void {
    const parsed = parseBybitSymbol(ticker);
    const interval = toExchangeInterval(timeframe, 'bybit');
    const topic = `kline.${interval}.${parsed.cleanSymbol}`;
    const sourceKey = `bybit:${parsed.displaySymbol}:${interval}:${Date.now()}:${Math.random().toString(36).slice(2, 6)}`;
    const pollFallbackMs = this.options.pollFallbackMs ?? 4000;
    const maxBackoffMs = this.options.maxBackoffMs ?? 15000;

    if (!this.options.wsFactory && typeof WebSocket === 'undefined') {
      return createPollingSubscription<OHLCV>({
        sourceKey,
        providerId: 'bybit',
        pollIntervalMs: pollFallbackMs,
        maxBackoffMs,
        healthSink: this.options.healthSink,
        fetchLatest: async () => {
          const bars = await this.fetchBarsStrict(ticker, timeframe, { countBack: 3 });
          return bars.length > 0 ? bars[bars.length - 1] : null;
        },
        onBar,
        onRegister: (handle) => {
          this.activeSubscriptions.set(sourceKey, handle);
          return () => this.activeSubscriptions.delete(sourceKey);
        },
      });
    }

    const wsUrl = this.resolveWsUrl(parsed.category);
    const staleMs = this.options.staleMs ?? 25000;
    const pingIntervalMs = this.options.pingIntervalMs ?? 20000;
    const pongTimeoutMs = this.options.pongTimeoutMs ?? 5000;
    const baseBackoffMs = this.options.baseBackoffMs ?? 1000;
    const intervalMs = getBybitIntervalMs(interval);

    let closed = false;
    let ws: WebSocketLike | null = null;
    let reconnectAttempt = 0;
    let pollErrorCount = 0;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;
    let watchdogTimer: ReturnType<typeof setInterval> | null = null;
    let fallbackPollTimer: ReturnType<typeof setTimeout> | null = null;
    let fallbackPollInFlight = false;
    let fallbackActive = false;
    let fallbackHealthy = false;

    let lastKlineAt = this.now();
    let lastFrameAt = this.now();
    let lastPingSentAt: number | null = null;
    let currentBar: OHLCV | null = null;

    const clearSocketTimers = () => {
      if (pingTimer !== null) {
        clearInterval(pingTimer);
        pingTimer = null;
      }
      if (watchdogTimer !== null) {
        clearInterval(watchdogTimer);
        watchdogTimer = null;
      }
    };

    const clearReconnectTimer = () => {
      if (reconnectTimer !== null) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    };

    const stopFallbackPolling = () => {
      fallbackActive = false;
      if (fallbackPollTimer !== null) {
        clearTimeout(fallbackPollTimer);
        fallbackPollTimer = null;
      }
    };

    const syncTailFromRest = async (emitToGuardAsFailure = true) => {
      if (closed || fallbackPollInFlight) return;
      fallbackPollInFlight = true;
      try {
        const bars = await this.fetchBarsStrict(ticker, timeframe, { countBack: 4 });
        if (closed) return;
        if (bars.length === 0) {
          if (emitToGuardAsFailure) {
            fallbackHealthy = false;
            pollErrorCount++;
            const state = pollErrorCount >= 3 ? 'blocked' : 'stalled';
            this.options.healthSink?.reportStreamState(
              sourceKey,
              'bybit',
              state,
              `Fallback REST Bybit ${parsed.displaySymbol} mengembalikan data kosong.`
            );
          }
          return;
        }

        pollErrorCount = 0;
        const latestBars = bars.slice(-2);
        const tailBar = latestBars[latestBars.length - 1];
        if (emitToGuardAsFailure && tailBar && Number.isFinite(tailBar.close) && tailBar.close > 0) {
          fallbackHealthy = true;
          this.options.healthSink?.reportStreamState(sourceKey, 'bybit', 'connected');
        }
        for (const bar of latestBars) {
          if (!currentBar || bar.time >= currentBar.time) {
            currentBar = { ...bar };
          }
          onBar(bar);
        }
      } catch (err: any) {
        if (!closed && emitToGuardAsFailure) {
          fallbackHealthy = false;
          pollErrorCount++;
          const state = pollErrorCount >= 3 ? 'blocked' : 'stalled';
          this.options.healthSink?.reportStreamState(
            sourceKey,
            'bybit',
            state,
            `Gagal menyinkronkan feed candle Bybit ${parsed.displaySymbol}: ${err?.message || 'Koneksi terputus'}`
          );
        }
      } finally {
        fallbackPollInFlight = false;
      }
    };

    const scheduleFallbackPoll = (delayMs: number) => {
      if (closed || !fallbackActive) return;
      if (fallbackPollTimer !== null) {
        clearTimeout(fallbackPollTimer);
        fallbackPollTimer = null;
      }
      fallbackPollTimer = setTimeout(() => {
        fallbackPollTimer = null;
        void (async () => {
          await syncTailFromRest(true);
          if (!closed && fallbackActive) {
            const backoff =
              pollErrorCount > 0
                ? computeExponentialBackoffMs(pollErrorCount - 1, Math.min(pollFallbackMs, 2000), maxBackoffMs)
                : pollFallbackMs;
            scheduleFallbackPoll(backoff);
          }
        })();
      }, delayMs);
      unrefTimer(fallbackPollTimer);
    };

    const startFallbackPolling = (immediate = false) => {
      if (closed) return;
      if (!fallbackActive) {
        fallbackActive = true;
        if (immediate) {
          void syncTailFromRest(true);
        }
        scheduleFallbackPoll(pollFallbackMs);
      } else if (immediate) {
        void syncTailFromRest(true);
      }
    };

    const detachSocketHandlers = (socket: WebSocketLike | null) => {
      if (!socket) return;
      socket.onopen = null;
      socket.onmessage = null;
      socket.onclose = null;
      socket.onerror = null;
    };

    const closeSocketSafely = (socket: WebSocketLike | null) => {
      if (!socket) return;
      detachSocketHandlers(socket);
      try {
        socket.close();
      } catch (_) {}
    };

    const scheduleReconnect = () => {
      if (closed || reconnectTimer !== null) return;
      const delayMs = computeExponentialBackoffMs(reconnectAttempt, baseBackoffMs, maxBackoffMs);
      reconnectAttempt++;
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        if (!closed) {
          openSocket();
        }
      }, delayMs);
      unrefTimer(reconnectTimer);
    };

    const handleDisconnect = (reason: string) => {
      if (closed) return;
      clearSocketTimers();
      closeSocketSafely(ws);
      ws = null;
      if (!fallbackHealthy) {
        this.options.healthSink?.reportStreamState(
          sourceKey,
          'bybit',
          reconnectAttempt >= 2 ? 'blocked' : 'stalled',
          reason
        );
      }
      startFallbackPolling(true);
      scheduleReconnect();
    };

    const processKlineItems = (items: any[]) => {
      for (const item of items) {
        const time = Number(item?.start);
        const open = parseFloat(item?.open);
        const high = parseFloat(item?.high);
        const low = parseFloat(item?.low);
        const close = parseFloat(item?.close);
        const volume = item?.volume !== undefined ? parseFloat(item.volume) : 0;

        if (
          !Number.isFinite(time) ||
          time <= 0 ||
          !Number.isFinite(open) ||
          !Number.isFinite(high) ||
          !Number.isFinite(low) ||
          !Number.isFinite(close)
        ) {
          continue;
        }

        lastKlineAt = this.now();
        reconnectAttempt = 0;
        pollErrorCount = 0;
        fallbackHealthy = false;
        stopFallbackPolling();
        this.options.healthSink?.reportStreamState(sourceKey, 'bybit', 'connected');

        if (currentBar && time < currentBar.time) {
          continue;
        }

        const emittedBar: OHLCV = {
          time,
          open,
          high,
          low,
          close,
          volume: Number.isFinite(volume) ? volume : 0,
        };

        const prevTrackedTime = currentBar?.time;
        currentBar = emittedBar;
        if (prevTrackedTime !== undefined && time - prevTrackedTime > intervalMs * 1.5) {
          void syncTailFromRest(false);
        }

        onBar(emittedBar);
      }
    };

    const openSocket = () => {
      if (closed) return;
      clearReconnectTimer();
      clearSocketTimers();
      closeSocketSafely(ws);

      const socket = this.createSocket(wsUrl);
      if (!socket) {
        startFallbackPolling(true);
        return;
      }
      ws = socket;
      const nowMs = this.now();
      lastFrameAt = nowMs;
      lastKlineAt = nowMs;
      lastPingSentAt = null;

      socket.onopen = () => {
        if (closed || ws !== socket) return;
        const openedAt = this.now();
        lastFrameAt = openedAt;
        lastKlineAt = openedAt;
        lastPingSentAt = null;

        try {
          socket.send(
            JSON.stringify({
              op: 'subscribe',
              args: [topic],
            })
          );
        } catch (err: any) {
          handleDisconnect(`Gagal mengirim subscribe Bybit WS: ${err?.message || err}`);
          return;
        }

        pingTimer = setInterval(() => {
          if (closed || ws !== socket) return;
          try {
            lastPingSentAt = this.now();
            socket.send(JSON.stringify({ op: 'ping' }));
          } catch (_) {
            handleDisconnect('Gagal mengirim ping heartbeat Bybit WS');
          }
        }, pingIntervalMs);
        unrefTimer(pingTimer);
      };

      const watchdogStepMs = Math.max(15, Math.min(Math.floor(staleMs / 2), 3000));
      watchdogTimer = setInterval(() => {
        if (closed || ws !== socket) return;
        const nowCheck = this.now();
        const sinceKline = nowCheck - lastKlineAt;
        const sincePing = lastPingSentAt !== null ? nowCheck - lastPingSentAt : 0;
        const pingTimedOut =
          lastPingSentAt !== null && sincePing >= pongTimeoutMs && lastFrameAt < lastPingSentAt;

        if (pingTimedOut || sinceKline >= staleMs) {
          handleDisconnect(
            `Stream Bybit WS (${parsed.displaySymbol} ${interval}) tidak menerima update selama ${sinceKline}ms; menyambung ulang...`
          );
        }
      }, watchdogStepMs);
      unrefTimer(watchdogTimer);

      socket.onmessage = (ev: { data: any }) => {
        if (closed || ws !== socket) return;
        lastFrameAt = this.now();
        lastPingSentAt = null;

        try {
          const raw = typeof ev.data === 'string' ? ev.data : String(ev.data ?? '');
          if (!raw) return;
          const msg = JSON.parse(raw);
          if (msg?.op === 'pong' || msg?.ret_msg === 'pong' || msg?.op === 'subscribe') {
            return;
          }
          if (msg?.topic === topic && Array.isArray(msg?.data)) {
            processKlineItems(msg.data);
          }
        } catch (_) {}
      };

      socket.onclose = () => {
        if (closed || ws !== socket) return;
        handleDisconnect(`Koneksi WebSocket Bybit (${parsed.displaySymbol}) terputus.`);
      };

      socket.onerror = () => {
        if (closed || ws !== socket) return;
        handleDisconnect(`Error koneksi WebSocket Bybit (${parsed.displaySymbol}).`);
      };
    };

    const handle: ManagedStreamHandle = {
      reconnect: () => {
        if (closed) return;
        reconnectAttempt = 0;
        pollErrorCount = 0;
        fallbackHealthy = false;
        stopFallbackPolling();
        clearReconnectTimer();
        clearSocketTimers();
        closeSocketSafely(ws);
        ws = null;
        openSocket();
        void syncTailFromRest(false);
      },
      stop: () => {
        closed = true;
        clearReconnectTimer();
        clearSocketTimers();
        stopFallbackPolling();
        closeSocketSafely(ws);
        ws = null;
        this.options.healthSink?.clearStreamState?.(sourceKey);
        this.activeSubscriptions.delete(sourceKey);
      },
    };

    this.activeSubscriptions.set(sourceKey, handle);
    openSocket();

    return () => {
      handle.stop();
    };
  }
}
