// Provider data pasar Bitunix TradFi CFD (OHLC tanpa volume, kuotasi bid/ask, dual-transport WS + fallback REST polling).

import { isMonthlyTimeframe } from '../utils/timeframeAdapter';
import { universalFetch, type UniversalFetchOptions, type UniversalResponse } from './httpClient';
import {
  BITUNIX_CFD_CATALOG,
  normalizeBitunixCfdSymbol,
  resolveBitunixCfdMeta,
} from './bitunixCfdCatalog';
import { isDukascopyMarketOpen } from './dukascopyProvider';
import {
  computeExponentialBackoffMs,
  createPollingSubscription,
  type ManagedStreamHandle,
  type StreamHealthSink,
} from './streamHealthGuard';
import {
  BITUNIX_CFD_WS_MESSAGE_TYPE,
  decodeBitunixCfdPushMessage,
} from './bitunixCfdProto';
import { sharedSeriesCachePool, type SeriesCachePool } from './seriesCachePool';

export const BITUNIX_CFD_BASE_URL = 'https://api.bitunix.com';
export const BITUNIX_CFD_KLINE_PATH = '/b/cfd-kline/api/protected/v1/agg/realtime';
export const BITUNIX_CFD_WS_BASE_URL = 'wss://api.bitunix.com/b/ws-cfd-market/';
export const BITUNIX_CFD_MAX_LIMIT = 1000;
const BITUNIX_CFD_MAX_PAGES = 10;
const BITUNIX_CFD_WS_PING_INTERVAL_MS = 10_000;

function generateTraceId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `cfd-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Membangun URL WebSocket publik CFD Bitunix (anonim, tanpa userid/cookie, raw Protobuf).
 */
export function buildBitunixCfdWsUrl(baseUrl = BITUNIX_CFD_WS_BASE_URL, traceId = generateTraceId()): string {
  const cleanBase = baseUrl.includes('?') ? baseUrl.split('?')[0] : baseUrl;
  const params = new URLSearchParams({
    from: 'trad',
    compress: '2',
    transfer: 'pb',
    traceId,
  });
  return `${cleanBase}?${params.toString()}`;
}

export type BitunixCfdPriceType = 'bid' | 'ask';

export interface BitunixCfdBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface BitunixCfdQuote {
  symbol: string;
  bid: number;
  ask: number;
  spread: number;
  time: number;
}

export interface BitunixCfdBarRange {
  from?: number;
  to?: number;
  limit?: number;
  countBack?: number;
}

export interface BitunixCfdSymbolInfo {
  ticker: string;
  name: string;
  tickerid: string;
  description: string;
  type: string;
  session: string;
  exchange: string;
  listed_exchange: string;
  timezone: string;
  minmov: number;
  pricescale: number;
  has_intraday: boolean;
  supported_resolutions: string[];
  volume_precision: number;
  [key: string]: unknown;
}

export interface BitunixCfdWebSocketLike {
  readyState?: number;
  binaryType?: string;
  send(data: string): void;
  close(): void;
  onopen: ((ev?: any) => void) | null;
  onmessage: ((ev: { data: any }) => void) | null;
  onclose: ((ev?: any) => void) | null;
  onerror: ((err?: any) => void) | null;
}

export interface BitunixCfdProviderOptions {
  fetchFn?: (url: string, options?: UniversalFetchOptions) => Promise<UniversalResponse>;
  /** Set ke `null` untuk menonaktifkan WS dan memaksa REST polling saja. */
  wsFactory?: ((url: string) => BitunixCfdWebSocketLike) | null;
  wsUrl?: string;
  wsPingIntervalMs?: number;
  wsReconnectBaseMs?: number;
  wsReconnectMaxMs?: number;
  healthSink?: StreamHealthSink;
  baseUrl?: string;
  timeoutMs?: number;
  pollIntervalMs?: number;
  initialPriceType?: BitunixCfdPriceType;
  getPriceType?: () => BitunixCfdPriceType;
  onQuoteUpdate?: (quote: BitunixCfdQuote) => void;
  isMarketOpen?: (now: Date) => boolean;
  cachePool?: SeriesCachePool;
}

export class BitunixCfdSymbolNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BitunixCfdSymbolNotFoundError';
  }
}

export class BitunixCfdApiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BitunixCfdApiError';
  }
}

const SUPPORTED_RESOLUTIONS = [
  '1', '3', '5', '15', '30', '60', '120', '240', '360', '480', '720', '1D', '1W', '1M',
];

const INTERVAL_MAP: Record<string, string> = {
  '1': '1min',
  '1m': '1min',
  '1min': '1min',
  '3': '3min',
  '3m': '3min',
  '3min': '3min',
  '5': '5min',
  '5m': '5min',
  '5min': '5min',
  '15': '15min',
  '15m': '15min',
  '15min': '15min',
  '30': '30min',
  '30m': '30min',
  '30min': '30min',
  '60': '60min',
  '60m': '60min',
  '60min': '60min',
  '1h': '60min',
  '120': '2h',
  '2h': '2h',
  '240': '4h',
  '4h': '4h',
  '360': '6h',
  '6h': '6h',
  '480': '8h',
  '8h': '8h',
  '720': '12h',
  '12h': '12h',
  '1d': '1day',
  '1day': '1day',
  'd': '1day',
  '1w': '1week',
  '1week': '1week',
  'w': '1week',
  '1mo': '1month',
  '1month': '1month',
};

/**
 * Memetakan timeframe chart ke parameter interval API CFD Bitunix.
 * `1M` dipetakan ke `1month` agar tidak dianggap 1 menit oleh server.
 */
export function mapBitunixCfdInterval(timeframe: string): string {
  const raw = String(timeframe || '15m').trim();
  if (!raw) return '15min';
  if (isMonthlyTimeframe(raw)) {
    return '1month';
  }
  const lower = raw.toLowerCase();
  if (INTERVAL_MAP[lower]) {
    return INTERVAL_MAP[lower];
  }
  return '15min';
}

/**
 * Memvalidasi envelope ganda API CFD Bitunix (`code === '0'` dan `msg.toUpperCase() === 'SUCCESS'`).
 */
export function parseBitunixCfdEnvelope(payload: unknown): string[][] {
  if (!payload || typeof payload !== 'object') {
    throw new BitunixCfdApiError('Respons API Bitunix CFD tidak valid (bukan objek JSON).');
  }
  const json = payload as { code?: unknown; msg?: unknown; data?: unknown };
  const code = String(json.code ?? '');
  const msg = String(json.msg ?? '');
  const upperMsg = msg.toUpperCase();

  if (code !== '0' || upperMsg !== 'SUCCESS') {
    const detail = msg || `code=${code}`;
    if (
      upperMsg.includes('SYMBOL NOT ENABLED') ||
      upperMsg.includes('NOT SUPPORT') ||
      upperMsg.includes('INVALID SYMBOL') ||
      code === '1'
    ) {
      throw new BitunixCfdSymbolNotFoundError(`Simbol CFD tidak tersedia: ${detail}`);
    }
    throw new BitunixCfdApiError(`Respons API Bitunix CFD gagal: ${detail}`);
  }

  return Array.isArray(json.data) ? (json.data as string[][]) : [];
}

function countDecimals(rawVal: string | number): number {
  const text = String(rawVal ?? '').trim();
  const dotIdx = text.indexOf('.');
  if (dotIdx < 0) return 0;
  return text.length - dotIdx - 1;
}

/**
 * Memindai jumlah desimal maksimum dari kolom OHLC untuk menghindari pemotongan trailing zero server.
 */
export function computeMaxDecimalsFromRows(
  rows: ReadonlyArray<ReadonlyArray<string | number>>,
  fallback = 2
): number {
  let maxDec = 0;
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 5) continue;
    for (let i = 1; i <= 4; i++) {
      const dec = countDecimals(row[i]);
      if (dec > maxDec) maxDec = dec;
    }
  }
  return maxDec > 0 ? Math.min(maxDec, 8) : fallback;
}

function toMsTimestamp(raw: number): number {
  return raw < 10_000_000_000 ? Math.floor(raw) * 1000 : Math.floor(raw);
}

function toSecTimestamp(raw: number): number {
  return raw >= 10_000_000_000 ? Math.floor(raw / 1000) : Math.floor(raw);
}

function parseRowToBar(row: ReadonlyArray<string | number>): BitunixCfdBar | null {
  if (!Array.isArray(row) || row.length < 5) return null;
  const time = Number(row[0]);
  const open = Number(row[1]);
  const high = Number(row[2]);
  const low = Number(row[3]);
  const close = Number(row[4]);
  if (
    !Number.isFinite(time) ||
    !Number.isFinite(open) ||
    !Number.isFinite(high) ||
    !Number.isFinite(low) ||
    !Number.isFinite(close) ||
    time <= 0
  ) {
    return null;
  }
  // Konversi open time UTC detik dari API Bitunix CFD ke milidetik sesuai kontrak DataProvider Vela
  return {
    time: toMsTimestamp(time),
    open,
    high,
    low,
    close,
    volume: 0,
  };
}

function parseWsBar(raw: unknown): BitunixCfdBar | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const time = Number(obj.time ?? obj.t ?? obj.ts);
  const open = Number(obj.open ?? obj.o);
  const high = Number(obj.high ?? obj.h);
  const low = Number(obj.low ?? obj.l);
  const close = Number(obj.close ?? obj.c);
  if (
    !Number.isFinite(time) ||
    !Number.isFinite(open) ||
    !Number.isFinite(high) ||
    !Number.isFinite(low) ||
    !Number.isFinite(close) ||
    time <= 0
  ) {
    return null;
  }
  return {
    time: toMsTimestamp(time),
    open,
    high,
    low,
    close,
    volume: 0,
  };
}

export class BitunixCfdProvider {
  private readonly fetchFn: (url: string, options?: UniversalFetchOptions) => Promise<UniversalResponse>;
  private readonly wsFactory: ((url: string) => BitunixCfdWebSocketLike) | null;
  private readonly wsUrl: string;
  private readonly wsPingIntervalMs: number;
  private readonly wsReconnectBaseMs: number;
  private readonly wsReconnectMaxMs: number;
  private readonly healthSink?: StreamHealthSink;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly pollIntervalMs: number;
  private readonly getPriceTypeExternal?: () => BitunixCfdPriceType;
  private readonly onQuoteUpdate?: (quote: BitunixCfdQuote) => void;
  private readonly isMarketOpen: (now: Date) => boolean;

  private priceType: BitunixCfdPriceType;
  private cachePool: SeriesCachePool;
  private activeHandles = new Set<ManagedStreamHandle>();

  constructor(options: BitunixCfdProviderOptions = {}) {
    this.fetchFn = options.fetchFn ?? universalFetch;
    if (options.wsFactory === null) {
      this.wsFactory = null;
    } else if (options.wsFactory) {
      this.wsFactory = options.wsFactory;
    } else if (typeof globalThis.WebSocket === 'function') {
      this.wsFactory = (url) => new globalThis.WebSocket(url) as unknown as BitunixCfdWebSocketLike;
    } else {
      this.wsFactory = null;
    }
    this.wsUrl = options.wsUrl ?? BITUNIX_CFD_WS_BASE_URL;
    this.wsPingIntervalMs = options.wsPingIntervalMs ?? BITUNIX_CFD_WS_PING_INTERVAL_MS;
    this.wsReconnectBaseMs = options.wsReconnectBaseMs ?? 2_000;
    this.wsReconnectMaxMs = options.wsReconnectMaxMs ?? 30_000;
    this.healthSink = options.healthSink;
    this.baseUrl = (options.baseUrl ?? BITUNIX_CFD_BASE_URL).replace(/\/+$/, '');
    this.timeoutMs = options.timeoutMs ?? 10_000;
    this.pollIntervalMs = options.pollIntervalMs ?? 2_000;
    this.priceType = options.initialPriceType ?? 'bid';
    this.getPriceTypeExternal = options.getPriceType;
    this.onQuoteUpdate = options.onQuoteUpdate;
    this.isMarketOpen = options.isMarketOpen ?? isDukascopyMarketOpen;
    this.cachePool = options.cachePool ?? sharedSeriesCachePool;
  }

  public getPriceType(): BitunixCfdPriceType {
    const ext = this.getPriceTypeExternal?.();
    return ext === 'ask' || ext === 'bid' ? ext : this.priceType;
  }

  public setPriceType(side: BitunixCfdPriceType): void {
    this.priceType = side === 'ask' ? 'ask' : 'bid';
  }

  public getLatestQuoteSnapshot(symbol: string): BitunixCfdQuote | null {
    const key = this.resolveApiSymbol(symbol);
    return this.cachePool.get<BitunixCfdQuote>('cfd-quote', key) ?? null;
  }

  private resolveApiSymbol(rawSymbol: string): string {
    const meta = resolveBitunixCfdMeta(rawSymbol);
    if (meta) return meta.apiSymbol;
    return normalizeBitunixCfdSymbol(rawSymbol);
  }

  private buildKlineUrl(
    apiSymbol: string,
    interval: string,
    limit: number,
    endSec: number,
    priceType: BitunixCfdPriceType
  ): string {
    const safeLimit = Math.max(1, Math.min(BITUNIX_CFD_MAX_LIMIT, Math.floor(limit)));
    const safeEnd = Math.max(0, Math.floor(endSec));
    const params = new URLSearchParams({
      end: String(safeEnd),
      interval,
      limit: String(safeLimit),
      symbol: apiSymbol,
      price_type: priceType,
    });
    return `${this.baseUrl}${BITUNIX_CFD_KLINE_PATH}?${params.toString()}`;
  }

  private async fetchRawRows(
    apiSymbol: string,
    interval: string,
    limit: number,
    endSec: number,
    priceType: BitunixCfdPriceType
  ): Promise<string[][]> {
    const url = this.buildKlineUrl(apiSymbol, interval, limit, endSec, priceType);
    const res = await this.fetchFn(url, { timeoutMs: this.timeoutMs });
    if (!res.ok) {
      throw new BitunixCfdApiError(`HTTP ${res.status} saat mengambil kline ${apiSymbol}: ${res.statusText}`);
    }
    const json = await res.json();
    return parseBitunixCfdEnvelope(json);
  }

  /**
   * Mengambil candle historis dengan validasi envelope ketat dan pagination mundur `end` eksklusif.
   */
  public async fetchBarsStrict(
    symbol: string,
    timeframe: string,
    range: BitunixCfdBarRange = {},
    priceTypeOverride?: BitunixCfdPriceType
  ): Promise<BitunixCfdBar[]> {
    const apiSymbol = this.resolveApiSymbol(symbol);
    if (!apiSymbol) {
      throw new BitunixCfdSymbolNotFoundError('Simbol CFD kosong.');
    }

    const interval = mapBitunixCfdInterval(timeframe);
    const side = priceTypeOverride ?? this.getPriceType();
    const targetCount = Math.max(1, range.countBack ?? range.limit ?? 500);
    const perPage = Math.max(1, Math.min(BITUNIX_CFD_MAX_LIMIT, range.limit ?? targetCount));
    const byTime = new Map<number, BitunixCfdBar>();
    const fromSec = typeof range.from === 'number' && range.from > 0 ? toSecTimestamp(range.from) : 0;
    const fromMs = fromSec > 0 ? fromSec * 1000 : 0;
    let cursorEndSec = typeof range.to === 'number' && range.to > 0 ? toSecTimestamp(range.to) : 0;

    for (let page = 0; page < BITUNIX_CFD_MAX_PAGES; page++) {
      const rows = await this.fetchRawRows(apiSymbol, interval, perPage, cursorEndSec, side);
      if (rows.length === 0) break;

      let oldestInPageMs = Number.POSITIVE_INFINITY;
      let addedCount = 0;
      for (const row of rows) {
        const bar = parseRowToBar(row);
        if (!bar) continue;
        if (bar.time < oldestInPageMs) oldestInPageMs = bar.time;
        if (!byTime.has(bar.time)) {
          byTime.set(bar.time, bar);
          addedCount += 1;
        }
      }

      if (!Number.isFinite(oldestInPageMs) || addedCount === 0) break;
      if (byTime.size >= targetCount) break;
      const oldestInPageSec = Math.floor(oldestInPageMs / 1000);
      if (fromSec > 0 && oldestInPageSec <= fromSec) break;
      // Guard anti-loop bila cursor tidak bergerak mundur
      if (cursorEndSec > 0 && oldestInPageSec >= cursorEndSec) break;
      cursorEndSec = oldestInPageSec;
    }

    const sorted = Array.from(byTime.values()).sort((a, b) => a.time - b.time);
    const filtered = fromMs > 0 ? sorted.filter((b) => b.time >= fromMs) : sorted;
    if (filtered.length > targetCount) {
      return filtered.slice(filtered.length - targetCount);
    }
    return filtered;
  }

  public async getBars(
    symbol: string,
    timeframe: string,
    range: BitunixCfdBarRange = {}
  ): Promise<BitunixCfdBar[]> {
    return this.fetchBarsStrict(symbol, timeframe, range);
  }

  /**
   * Mengambil kuotasi bid + ask terbaru dan menghitung spread live (`ask - bid`).
   */
  public async fetchLatestQuote(symbol: string): Promise<BitunixCfdQuote> {
    const apiSymbol = this.resolveApiSymbol(symbol);
    let askFailed = false;
    const [bidRows, askRows] = await Promise.all([
      this.fetchRawRows(apiSymbol, '1min', 1, 0, 'bid'),
      this.fetchRawRows(apiSymbol, '1min', 1, 0, 'ask').catch(() => {
        askFailed = true;
        return [] as string[][];
      }),
    ]);

    const bidBar = bidRows.length > 0 ? parseRowToBar(bidRows[bidRows.length - 1]) : null;
    const askBar = askRows.length > 0 ? parseRowToBar(askRows[askRows.length - 1]) : null;

    if (!bidBar && !askBar) {
      throw new BitunixCfdApiError(`Data kuotasi kosong untuk ${apiSymbol}.`);
    }

    const prevQuote = this.cachePool.get<BitunixCfdQuote>('cfd-quote', apiSymbol) ?? null;
    const bid = bidBar?.close ?? askBar!.close;
    const hasFreshAsk = !askFailed && askBar !== null;
    const ask = hasFreshAsk
      ? askBar.close
      : prevQuote && prevQuote.ask >= bid
        ? prevQuote.ask
        : bid;
    const spread = Math.max(0, Number((ask - bid).toFixed(8)));
    const quote: BitunixCfdQuote = {
      symbol: apiSymbol,
      bid,
      ask,
      spread,
      time: bidBar?.time ?? askBar!.time,
    };

    // Jangan timpa cache spread valid sebelumnya dengan spread 0 palsu saat request ask gagal
    if (hasFreshAsk || !prevQuote) {
      this.cachePool.set('cfd-quote', apiSymbol, quote);
      this.onQuoteUpdate?.(quote);
    }
    return quote;
  }

  /**
   * Mengambil metadata simbol dengan pemindaian `maxDecimals` dari minimal 20 candle untuk mencegah pemotongan presisi.
   */
  public async getSymbolInfo(symbol: string): Promise<BitunixCfdSymbolInfo> {
    const apiSymbol = this.resolveApiSymbol(symbol);
    const meta = resolveBitunixCfdMeta(apiSymbol);
    const fallbackDecimals = meta?.defaultPrecision ?? (apiSymbol.includes('JPY') ? 3 : 5);

    let precision = fallbackDecimals;
    try {
      const rows = await this.fetchRawRows(apiSymbol, '15min', 20, 0, this.getPriceType());
      precision = Math.max(fallbackDecimals, computeMaxDecimalsFromRows(rows, fallbackDecimals));
    } catch {
      precision = fallbackDecimals;
    }

    const pricescale = Math.pow(10, precision);
    return {
      ticker: apiSymbol,
      name: apiSymbol,
      tickerid: `bitunix_cfd:${apiSymbol}`,
      description: meta?.displayName ?? `${apiSymbol} (Bitunix CFD)`,
      type: meta?.category ?? 'forex',
      session: '24x5',
      exchange: 'bitunix-cfd',
      listed_exchange: 'Bitunix CFD',
      timezone: 'UTC',
      minmov: 1,
      pricescale,
      has_intraday: true,
      supported_resolutions: SUPPORTED_RESOLUTIONS,
      volume_precision: 0,
    };
  }

  public async listSymbols(): Promise<Array<{ symbol: string; ticker: string; description: string; type: string }>> {
    return BITUNIX_CFD_CATALOG.map((item) => ({
      symbol: item.symbol,
      ticker: item.apiSymbol,
      description: item.displayName,
      type: item.category,
    }));
  }

  /**
   * Melakukan probe ringan `limit=1` untuk memastikan simbol CFD di luar katalog aktif di server.
   */
  public async probeSymbol(rawSymbol: string): Promise<boolean> {
    const clean = normalizeBitunixCfdSymbol(rawSymbol);
    if (!clean || clean.length < 3) return false;
    try {
      const rows = await this.fetchRawRows(clean, '15min', 1, 0, 'bid');
      return rows.length > 0;
    } catch {
      return false;
    }
  }

  /**
   * Berlangganan pembaruan bar secara dual-transport:
   * memakai WebSocket Protobuf publik `/b/ws-cfd-market/` (tick-by-tick Bid/Ask & Kline),
   * dan otomatis fallback ke REST polling adaptif + backoff reconnect saat WS gagal/tutup.
   */
  public subscribe(
    symbol: string,
    timeframe: string,
    onBar: (bar: BitunixCfdBar) => void
  ): () => void {
    const apiSymbol = this.resolveApiSymbol(symbol);
    const interval = mapBitunixCfdInterval(timeframe);
    const symbolLower = apiSymbol.toLowerCase();
    const sourceKey = `bitunix-cfd:${apiSymbol}:${timeframe}:${Date.now()}:${Math.random().toString(36).slice(2, 6)}`;
    let stopped = false;
    let ws: BitunixCfdWebSocketLike | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let reconnectAttempt = 0;
    let unsubPolling: (() => void) | null = null;
    let lastLiveBar: BitunixCfdBar | null = null;

    const clearTimers = () => {
      if (pingTimer !== null) {
        clearInterval(pingTimer);
        pingTimer = null;
      }
      if (reconnectTimer !== null) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    };

    const emitBar = (bar: BitunixCfdBar) => {
      if (stopped) return;
      if (!lastLiveBar || bar.time >= lastLiveBar.time) {
        lastLiveBar = { ...bar };
      }
      onBar(bar);
    };

    const startPollingFallback = () => {
      if (stopped || unsubPolling) return;
      unsubPolling = createPollingSubscription<BitunixCfdBar>({
        sourceKey,
        providerId: 'bitunix-cfd',
        pollIntervalMs: this.pollIntervalMs,
        healthSink: this.healthSink,
        fetchLatest: async () => {
          if (typeof document !== 'undefined' && document.hidden) {
            return null;
          }
          if (!this.isMarketOpen(new Date())) {
            return null;
          }
          const bars = await this.fetchBarsStrict(apiSymbol, timeframe, { countBack: 1, limit: 1 });
          void this.fetchLatestQuote(apiSymbol).catch(() => {});
          return bars.length > 0 ? bars[bars.length - 1] : null;
        },
        onBar: (bar) => {
          emitBar(bar);
        },
      });
    };

    const stopPollingFallback = () => {
      if (unsubPolling) {
        unsubPolling();
        unsubPolling = null;
      }
    };

    const closeWs = () => {
      if (pingTimer !== null) {
        clearInterval(pingTimer);
        pingTimer = null;
      }
      if (ws) {
        try {
          ws.onopen = null;
          ws.onmessage = null;
          ws.onerror = null;
          ws.onclose = null;
          ws.close();
        } catch {
          // Abaikan error saat menutup socket lama
        }
        ws = null;
      }
    };

    const scheduleWsReconnect = () => {
      if (stopped || !this.wsFactory || reconnectTimer !== null) return;
      const delayMs = computeExponentialBackoffMs(
        reconnectAttempt++,
        this.wsReconnectBaseMs,
        this.wsReconnectMaxMs
      );
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        if (stopped) return;
        if ((typeof document !== 'undefined' && document.hidden) || !this.isMarketOpen(new Date())) {
          scheduleWsReconnect();
          return;
        }
        connectWs();
      }, delayMs);
      if (typeof (reconnectTimer as any)?.unref === 'function') {
        (reconnectTimer as any).unref();
      }
    };

    const handleProtoMessage = (rawBytes: ArrayBuffer | Uint8Array, socket: BitunixCfdWebSocketLike) => {
      const msg = decodeBitunixCfdPushMessage(rawBytes);
      if (msg.ping && msg.ping > 0) {
        try {
          socket.send(JSON.stringify({ event: 'pong', pong: msg.ping }));
        } catch {
          // Abaikan jika socket sudah tertutup
        }
      }

      if (msg.event === 'connected') {
        this.healthSink?.reportStreamState(sourceKey, 'bitunix-cfd', 'connected');
      }

      const activeSide = this.getPriceType();
      for (const item of msg.items) {
        if (item.messageType === BITUNIX_CFD_WS_MESSAGE_TYPE.KLINE && item.kline) {
          const k = item.kline;
          const time = toMsTimestamp(Number(k.time));
          const open = Number(k.open);
          const high = Number(k.high);
          const low = Number(k.low);
          const close = Number(k.close);
          if (
            Number.isFinite(time) &&
            time > 0 &&
            Number.isFinite(open) &&
            Number.isFinite(high) &&
            Number.isFinite(low) &&
            Number.isFinite(close)
          ) {
            this.healthSink?.reportStreamState(sourceKey, 'bitunix-cfd', 'connected');
            emitBar({ time, open, high, low, close, volume: 0 });
          }
          continue;
        }

        if (item.messageType === BITUNIX_CFD_WS_MESSAGE_TYPE.BEST_PRICE && item.price) {
          const p = item.price;
          const bid = Number(p.bid);
          const ask = Number(p.ask);
          const quoteTime = toMsTimestamp(Number(p.ts) || Date.now());
          if (Number.isFinite(bid) && bid > 0 && Number.isFinite(ask) && ask > 0) {
            const quote: BitunixCfdQuote = {
              symbol: apiSymbol,
              bid,
              ask,
              spread: Math.max(0, Number((ask - bid).toFixed(8))),
              time: quoteTime,
            };
            this.cachePool.set('cfd-quote', apiSymbol, quote);
            this.onQuoteUpdate?.(quote);
            this.healthSink?.reportStreamState(sourceKey, 'bitunix-cfd', 'connected');

            // Gerakkan candle aktif tick-by-tick mengikuti sisi bid/ask yang sedang dipilih
            const tickPrice = activeSide === 'ask' ? ask : bid;
            if (lastLiveBar) {
              emitBar({
                time: lastLiveBar.time,
                open: lastLiveBar.open,
                high: Math.max(lastLiveBar.high, tickPrice),
                low: Math.min(lastLiveBar.low, tickPrice),
                close: tickPrice,
                volume: 0,
              });
            }
          }
        }
      }
    };

    const connectWs = () => {
      if (stopped || !this.wsFactory || !this.wsUrl) {
        startPollingFallback();
        return;
      }
      if (reconnectTimer !== null) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      try {
        const targetUrl =
          this.wsUrl === BITUNIX_CFD_WS_BASE_URL ? buildBitunixCfdWsUrl(this.wsUrl) : this.wsUrl;
        const socket = this.wsFactory(targetUrl);
        if ('binaryType' in socket) {
          socket.binaryType = 'arraybuffer';
        }
        ws = socket;
        socket.onopen = () => {
          if (stopped) return;
          reconnectAttempt = 0;
          stopPollingFallback();
          // Laporkan connected setelah stopPollingFallback agar status tidak ikut terhapus oleh clearStreamState
          this.healthSink?.reportStreamState(sourceKey, 'bitunix-cfd', 'connected');

          const activeSide = this.getPriceType();
          try {
            socket.send(
              JSON.stringify({
                event: 'sub',
                channel: `cfd_${activeSide}_kline_${symbolLower}_${interval}`,
              })
            );
            socket.send(
              JSON.stringify({
                event: 'sub',
                channel: `cfd_best_price_${symbolLower}`,
              })
            );
          } catch {
            startPollingFallback();
            return;
          }

          if (pingTimer !== null) clearInterval(pingTimer);
          pingTimer = setInterval(() => {
            if (stopped || ws !== socket) return;
            try {
              socket.send(JSON.stringify({ event: 'ping', ping: Math.floor(Date.now() / 1000) }));
            } catch {
              // Socket akan ditangani oleh onclose/onerror
            }
          }, this.wsPingIntervalMs);
          if (typeof (pingTimer as any)?.unref === 'function') {
            (pingTimer as any).unref();
          }
        };
        socket.onmessage = (ev) => {
          if (stopped) return;
          try {
            if (ev.data instanceof ArrayBuffer || ev.data instanceof Uint8Array) {
              handleProtoMessage(ev.data, socket);
              return;
            }
            if (typeof Blob !== 'undefined' && ev.data instanceof Blob) {
              void ev.data
                .arrayBuffer()
                .then((buf) => {
                  if (!stopped) handleProtoMessage(buf, socket);
                })
                .catch(() => {});
              return;
            }
            // Fallback frame teks JSON (dipakai oleh mock WS sederhana)
            const parsed = typeof ev.data === 'string' ? JSON.parse(ev.data) : ev.data;
            const bar = parseWsBar(parsed);
            if (bar) {
              this.healthSink?.reportStreamState(sourceKey, 'bitunix-cfd', 'connected');
              emitBar(bar);
            }
          } catch {
            // Abaikan frame yang gagal diurai tanpa memutus aliran live
          }
        };
        socket.onerror = () => {
          if (stopped) return;
          startPollingFallback();
        };
        socket.onclose = () => {
          if (stopped) return;
          clearTimers();
          ws = null;
          startPollingFallback();
          scheduleWsReconnect();
        };
      } catch {
        startPollingFallback();
        scheduleWsReconnect();
      }
    };

    const handle: ManagedStreamHandle = {
      reconnect: () => {
        if (stopped) return;
        reconnectAttempt = 0;
        clearTimers();
        closeWs();
        stopPollingFallback();
        connectWs();
      },
      stop: () => {
        stopped = true;
        clearTimers();
        closeWs();
        stopPollingFallback();
        this.healthSink?.clearStreamState?.(sourceKey);
      },
    };

    this.activeHandles.add(handle);
    connectWs();

    return () => {
      handle.stop();
      this.activeHandles.delete(handle);
    };
  }

  public async reconnectAll(): Promise<void> {
    const handles = Array.from(this.activeHandles);
    await Promise.allSettled(handles.map((h) => Promise.resolve(h.reconnect())));
  }
}
