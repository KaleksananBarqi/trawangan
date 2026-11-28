/**
 * Dukascopy Bank Market Data Provider untuk Vela WebGL2 Engine
 * Mendukung instrumen Forex Majors/Crosses serta Logam Mulia (XAUUSD, XAGUSD)
 * dan Komoditas gratis tanpa API key melalui backend Rust .bi5 (LZMA1).
 */

import { isMonthlyTimeframe } from '../utils/timeframeAdapter';
import { isTauriEnvironment } from '../utils/tauriEnv';
import { resampleCandles, type OHLCV, type SymbolInfo } from './yahooFinanceProvider';
import {
  createPollingSubscription,
  type ManagedStreamHandle,
  type StreamHealthSink,
} from './streamHealthGuard';

export interface DukascopyInstrumentMeta {
  symbol: string;
  base: string;
  quote: string;
  displayName: string;
  category: 'forex' | 'metal' | 'energy';
  pricescale: number;
  aliases: string[];
}

export const DUKASCOPY_INSTRUMENTS: readonly DukascopyInstrumentMeta[] = [
  // Logam Mulia Spot (Spot Metals USD)
  {
    symbol: 'XAUUSD',
    base: 'XAU',
    quote: 'USD',
    displayName: 'Gold Spot / US Dollar (Dukascopy)',
    category: 'metal',
    pricescale: 1000,
    aliases: ['GOLD', 'EMAS', 'XAU', 'XAUUSD'],
  },
  {
    symbol: 'XAGUSD',
    base: 'XAG',
    quote: 'USD',
    displayName: 'Silver Spot / US Dollar (Dukascopy)',
    category: 'metal',
    pricescale: 1000,
    aliases: ['SILVER', 'PERAK', 'XAG', 'XAGUSD'],
  },
  // Forex Majors
  {
    symbol: 'EURUSD',
    base: 'EUR',
    quote: 'USD',
    displayName: 'Euro / US Dollar',
    category: 'forex',
    pricescale: 100000,
    aliases: ['EU', 'EUR'],
  },
  {
    symbol: 'GBPUSD',
    base: 'GBP',
    quote: 'USD',
    displayName: 'British Pound / US Dollar',
    category: 'forex',
    pricescale: 100000,
    aliases: ['GU', 'CABLE', 'GBP'],
  },
  {
    symbol: 'USDJPY',
    base: 'USD',
    quote: 'JPY',
    displayName: 'US Dollar / Japanese Yen',
    category: 'forex',
    pricescale: 1000,
    aliases: ['UJ', 'JPY'],
  },
  {
    symbol: 'AUDUSD',
    base: 'AUD',
    quote: 'USD',
    displayName: 'Australian Dollar / US Dollar',
    category: 'forex',
    pricescale: 100000,
    aliases: ['AU', 'AUSSIE'],
  },
  {
    symbol: 'USDCAD',
    base: 'USD',
    quote: 'CAD',
    displayName: 'US Dollar / Canadian Dollar',
    category: 'forex',
    pricescale: 100000,
    aliases: ['UCAD', 'LOONIE'],
  },
  {
    symbol: 'USDCHF',
    base: 'USD',
    quote: 'CHF',
    displayName: 'US Dollar / Swiss Franc',
    category: 'forex',
    pricescale: 100000,
    aliases: ['UCHF', 'SWISSY'],
  },
  {
    symbol: 'NZDUSD',
    base: 'NZD',
    quote: 'USD',
    displayName: 'New Zealand Dollar / US Dollar',
    category: 'forex',
    pricescale: 100000,
    aliases: ['NU', 'KIWI'],
  },
  // Forex Minors & Crosses
  {
    symbol: 'EURGBP',
    base: 'EUR',
    quote: 'GBP',
    displayName: 'Euro / British Pound',
    category: 'forex',
    pricescale: 100000,
    aliases: ['EG'],
  },
  {
    symbol: 'EURJPY',
    base: 'EUR',
    quote: 'JPY',
    displayName: 'Euro / Japanese Yen',
    category: 'forex',
    pricescale: 1000,
    aliases: ['EJ'],
  },
  {
    symbol: 'GBPJPY',
    base: 'GBP',
    quote: 'JPY',
    displayName: 'British Pound / Japanese Yen',
    category: 'forex',
    pricescale: 1000,
    aliases: ['GJ'],
  },
  {
    symbol: 'EURCHF',
    base: 'EUR',
    quote: 'CHF',
    displayName: 'Euro / Swiss Franc',
    category: 'forex',
    pricescale: 100000,
    aliases: [],
  },
  {
    symbol: 'EURAUD',
    base: 'EUR',
    quote: 'AUD',
    displayName: 'Euro / Australian Dollar',
    category: 'forex',
    pricescale: 100000,
    aliases: [],
  },
  {
    symbol: 'EURCAD',
    base: 'EUR',
    quote: 'CAD',
    displayName: 'Euro / Canadian Dollar',
    category: 'forex',
    pricescale: 100000,
    aliases: [],
  },
  {
    symbol: 'EURNZD',
    base: 'EUR',
    quote: 'NZD',
    displayName: 'Euro / New Zealand Dollar',
    category: 'forex',
    pricescale: 100000,
    aliases: [],
  },
  {
    symbol: 'AUDJPY',
    base: 'AUD',
    quote: 'JPY',
    displayName: 'Australian Dollar / Japanese Yen',
    category: 'forex',
    pricescale: 1000,
    aliases: ['AJ'],
  },
  {
    symbol: 'AUDCAD',
    base: 'AUD',
    quote: 'CAD',
    displayName: 'Australian Dollar / Canadian Dollar',
    category: 'forex',
    pricescale: 100000,
    aliases: [],
  },
  {
    symbol: 'AUDNZD',
    base: 'AUD',
    quote: 'NZD',
    displayName: 'Australian Dollar / New Zealand Dollar',
    category: 'forex',
    pricescale: 100000,
    aliases: [],
  },
  {
    symbol: 'AUDCHF',
    base: 'AUD',
    quote: 'CHF',
    displayName: 'Australian Dollar / Swiss Franc',
    category: 'forex',
    pricescale: 100000,
    aliases: [],
  },
  {
    symbol: 'GBPAUD',
    base: 'GBP',
    quote: 'AUD',
    displayName: 'British Pound / Australian Dollar',
    category: 'forex',
    pricescale: 100000,
    aliases: [],
  },
  {
    symbol: 'GBPCAD',
    base: 'GBP',
    quote: 'CAD',
    displayName: 'British Pound / Canadian Dollar',
    category: 'forex',
    pricescale: 100000,
    aliases: [],
  },
  {
    symbol: 'GBPCHF',
    base: 'GBP',
    quote: 'CHF',
    displayName: 'British Pound / Swiss Franc',
    category: 'forex',
    pricescale: 100000,
    aliases: [],
  },
  {
    symbol: 'GBPNZD',
    base: 'GBP',
    quote: 'NZD',
    displayName: 'British Pound / New Zealand Dollar',
    category: 'forex',
    pricescale: 100000,
    aliases: [],
  },
  {
    symbol: 'CADJPY',
    base: 'CAD',
    quote: 'JPY',
    displayName: 'Canadian Dollar / Japanese Yen',
    category: 'forex',
    pricescale: 1000,
    aliases: [],
  },
  {
    symbol: 'CADCHF',
    base: 'CAD',
    quote: 'CHF',
    displayName: 'Canadian Dollar / Swiss Franc',
    category: 'forex',
    pricescale: 100000,
    aliases: [],
  },
  {
    symbol: 'CHFJPY',
    base: 'CHF',
    quote: 'JPY',
    displayName: 'Swiss Franc / Japanese Yen',
    category: 'forex',
    pricescale: 1000,
    aliases: [],
  },
  {
    symbol: 'NZDJPY',
    base: 'NZD',
    quote: 'JPY',
    displayName: 'New Zealand Dollar / Japanese Yen',
    category: 'forex',
    pricescale: 1000,
    aliases: [],
  },
  {
    symbol: 'NZDCAD',
    base: 'NZD',
    quote: 'CAD',
    displayName: 'New Zealand Dollar / Canadian Dollar',
    category: 'forex',
    pricescale: 100000,
    aliases: [],
  },
  {
    symbol: 'NZDCHF',
    base: 'NZD',
    quote: 'CHF',
    displayName: 'New Zealand Dollar / Swiss Franc',
    category: 'forex',
    pricescale: 100000,
    aliases: [],
  },
  // Komoditas Energi Spot
  {
    symbol: 'USOIL',
    base: 'USOIL',
    quote: 'USD',
    displayName: 'WTI Crude Oil Spot (Dukascopy)',
    category: 'energy',
    pricescale: 1000,
    aliases: ['WTI', 'OIL', 'LIGHTCMDUSD', 'MINYAK'],
  },
  {
    symbol: 'BRENT',
    base: 'BRENT',
    quote: 'USD',
    displayName: 'Brent Crude Oil Spot (Dukascopy)',
    category: 'energy',
    pricescale: 1000,
    aliases: ['UKOIL', 'BRENTCMDUSD', 'OIL'],
  },
];

const DUKASCOPY_META_BY_SYMBOL = new Map<string, DukascopyInstrumentMeta>(
  DUKASCOPY_INSTRUMENTS.map((item) => [item.symbol, item])
);

export const DUKASCOPY_KNOWN_SYMBOLS = new Set<string>(
  DUKASCOPY_INSTRUMENTS.map((item) => item.symbol)
);

/**
 * Menormalkan simbol menuju simbol kanonikal Dukascopy (mis. `dukascopy:EUR/USD` -> `EURUSD`).
 */
export function normalizeDukascopySymbol(ticker: string): string {
  const clean = (ticker || '')
    .trim()
    .replace(/^dukascopy:/i, '')
    .replace(/[\s\/\-_]/g, '')
    .toUpperCase();
  if (clean === 'WTI' || clean === 'LIGHTCMDUSD') return 'USOIL';
  if (clean === 'UKOIL' || clean === 'BRENTCMDUSD') return 'BRENT';
  return clean;
}

export function getDukascopyInstrumentMeta(symbol: string): DukascopyInstrumentMeta | null {
  const norm = normalizeDukascopySymbol(symbol);
  return DUKASCOPY_META_BY_SYMBOL.get(norm) ?? null;
}

export function getDukascopyPriceScale(symbol: string): number {
  const meta = getDukascopyInstrumentMeta(symbol);
  if (meta) return meta.pricescale;
  const clean = normalizeDukascopySymbol(symbol);
  if (
    clean.includes('JPY') ||
    clean.startsWith('XAU') ||
    clean.startsWith('XAG') ||
    clean.includes('OIL')
  ) {
    return 1000;
  }
  return 100000;
}

/**
 * Memeriksa apakah pasar spot Forex/Logam Mulia global Dukascopy sedang buka.
 * Pasar Forex buka Minggu 22:00 UTC sampai Jumat 22:00 UTC (tutup akhir pekan).
 */
export function isDukascopyMarketOpen(now: Date = new Date()): boolean {
  const day = now.getUTCDay(); // 0=Min, 1=Sen, ..., 5=Jum, 6=Sab
  const minutes = now.getUTCHours() * 60 + now.getUTCMinutes();
  const closeBoundary = 22 * 60;

  if (day === 6) return false;
  if (day === 5) return minutes < closeBoundary;
  if (day === 0) return minutes >= closeBoundary;
  return true;
}

/**
 * Memetakan timeframe Vela ke tier feed dasar Dukascopy dan target resampling (detik).
 */
export function mapDukascopyTimeframe(tf: string): {
  baseTimeframe: '1m' | '1h' | '1d';
  resampleTargetSec?: number;
} {
  if (isMonthlyTimeframe(tf)) {
    return { baseTimeframe: '1d', resampleTargetSec: 30 * 86400 };
  }
  const clean = (tf || '').trim().toLowerCase();
  switch (clean) {
    case '1':
    case '1m':
      return { baseTimeframe: '1m' };
    case '3':
    case '3m':
      return { baseTimeframe: '1m', resampleTargetSec: 180 };
    case '5':
    case '5m':
      return { baseTimeframe: '1m', resampleTargetSec: 300 };
    case '15':
    case '15m':
      return { baseTimeframe: '1m', resampleTargetSec: 900 };
    case '30':
    case '30m':
      return { baseTimeframe: '1m', resampleTargetSec: 1800 };
    case '60':
    case '1h':
    case 'h':
      return { baseTimeframe: '1h' };
    case '120':
    case '2h':
      return { baseTimeframe: '1h', resampleTargetSec: 7200 };
    case '240':
    case '4h':
      return { baseTimeframe: '1h', resampleTargetSec: 14400 };
    case '1d':
    case 'd':
      return { baseTimeframe: '1d' };
    case '1w':
    case 'w':
      return { baseTimeframe: '1d', resampleTargetSec: 7 * 86400 };
    default:
      if (clean.endsWith('m')) {
        const mins = Math.max(1, parseInt(clean, 10) || 1);
        return mins === 1
          ? { baseTimeframe: '1m' }
          : { baseTimeframe: '1m', resampleTargetSec: mins * 60 };
      }
      if (clean.endsWith('h')) {
        const hrs = Math.max(1, parseInt(clean, 10) || 1);
        return hrs === 1
          ? { baseTimeframe: '1h' }
          : { baseTimeframe: '1h', resampleTargetSec: hrs * 3600 };
      }
      return { baseTimeframe: '1h' };
  }
}

/**
 * Melakukan resampling bar Dukascopy untuk timeframe turunan (5m/15m/30m dari 1m, 2h/4h dari 1h, 1w/1M dari 1d).
 */
export function resampleDukascopyBars(
  bars: OHLCV[],
  baseTimeframe: '1m' | '1h' | '1d',
  resampleTargetSec?: number,
  isMonthly = false
): OHLCV[] {
  if (!bars || bars.length === 0 || !resampleTargetSec) return bars || [];

  if (baseTimeframe === '1h' && resampleTargetSec > 3600) {
    return resampleCandles(bars, resampleTargetSec);
  }

  const targetMs = resampleTargetSec * 1000;
  const buckets = new Map<number, OHLCV>();
  for (const c of bars) {
    let bucketTime = Math.floor(c.time / targetMs) * targetMs;
    if (isMonthly) {
      const dt = new Date(c.time);
      bucketTime = Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), 1, 0, 0, 0);
    } else if (resampleTargetSec === 7 * 86400) {
      const dt = new Date(c.time);
      const dayOfWeek = (dt.getUTCDay() + 6) % 7; // Senin = 0
      bucketTime =
        Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate(), 0, 0, 0) -
        dayOfWeek * 86400_000;
    }

    const existing = buckets.get(bucketTime);
    if (!existing) {
      buckets.set(bucketTime, {
        time: bucketTime,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume ?? 0,
      });
    } else {
      existing.high = Math.max(existing.high, c.high);
      existing.low = Math.min(existing.low, c.low);
      existing.close = c.close;
      existing.volume = (existing.volume ?? 0) + (c.volume ?? 0);
    }
  }

  return Array.from(buckets.values()).sort((a, b) => a.time - b.time);
}

export interface DukascopyLatestTick {
  time_ms: number;
  ask: number;
  bid: number;
  ask_volume: number;
  bid_volume: number;
}

export interface DukascopyProviderOptions {
  healthSink?: StreamHealthSink;
  pollIntervalMs?: number;
  maxBackoffMs?: number;
  respectMarketHours?: boolean;
  isMarketOpen?: (now: Date) => boolean;
  fetchCandlesFn?: (
    symbol: string,
    timeframe: string,
    limit: number,
    endTsMs?: number
  ) => Promise<OHLCV[]>;
  fetchLatestTickFn?: (symbol: string) => Promise<DukascopyLatestTick | null>;
}

export class DukascopyProvider {
  private activeSubscriptions = new Map<string, ManagedStreamHandle>();
  private options: DukascopyProviderOptions;

  constructor(options: DukascopyProviderOptions = {}) {
    this.options = options;
  }

  public setHealthSink(sink?: StreamHealthSink): void {
    this.options.healthSink = sink;
  }

  info() {
    return {
      name: 'dukascopy',
      displayName: 'Dukascopy Bank',
      description: 'Dukascopy Bank Free Forex & Spot Metals Feed (No API Key)',
      capabilities: {
        enumerate: true,
        stream: true,
        symbolInfo: true,
      },
    };
  }

  public cleanDukascopyTicker(ticker: string): string {
    return normalizeDukascopySymbol(ticker);
  }

  private async invokeFetchCandles(
    symbol: string,
    timeframe: string,
    limit: number,
    endTsMs?: number
  ): Promise<OHLCV[]> {
    if (this.options.fetchCandlesFn) {
      return this.options.fetchCandlesFn(symbol, timeframe, limit, endTsMs);
    }
    if (!isTauriEnvironment()) {
      return [];
    }
    const { invoke } = await import('@tauri-apps/api/core');
    return invoke<OHLCV[]>('fetch_dukascopy_candles', {
      symbol,
      timeframe,
      limit,
      endTsMs: endTsMs ?? null,
    });
  }

  public async fetchLatestTick(ticker: string): Promise<DukascopyLatestTick | null> {
    const clean = normalizeDukascopySymbol(ticker);
    if (!clean) return null;
    if (this.options.fetchLatestTickFn) {
      return this.options.fetchLatestTickFn(clean);
    }
    if (!isTauriEnvironment()) {
      return null;
    }
    const { invoke } = await import('@tauri-apps/api/core');
    return invoke<DukascopyLatestTick | null>('fetch_dukascopy_latest_tick', {
      symbol: clean,
    });
  }

  /**
   * Mengambil candle historis Dukascopy secara ketat (melempar error jika backend gagal).
   */
  public async fetchBarsStrict(
    ticker: string,
    timeframe: string,
    range: any = {}
  ): Promise<OHLCV[]> {
    const clean = normalizeDukascopySymbol(ticker);
    if (!clean) return [];

    const countBack = Math.max(1, Math.min(2000, Number(range?.countBack || range?.limit || 300)));
    const endTsMs = typeof range?.to === 'number' ? range.to : undefined;
    const { baseTimeframe, resampleTargetSec } = mapDukascopyTimeframe(timeframe);
    const isMonthly = isMonthlyTimeframe(timeframe);

    // Apabila backend Tauri langsung mengembalikan target timeframe, tetap dukung resampling
    // bila caller/mock hanya menyediakan candle baseTimeframe.
    const factor = resampleTargetSec
      ? Math.max(
          1,
          Math.ceil(
            resampleTargetSec /
              (baseTimeframe === '1m' ? 60 : baseTimeframe === '1h' ? 3600 : 86400)
          )
        )
      : 1;
    const rawLimit = Math.min(2000, countBack * factor);

    const rawBars = await this.invokeFetchCandles(clean, baseTimeframe, rawLimit, endTsMs);
    if (!Array.isArray(rawBars) || rawBars.length === 0) {
      return [];
    }

    const resampled = resampleDukascopyBars(rawBars, baseTimeframe, resampleTargetSec, isMonthly);
    return resampled.length > countBack ? resampled.slice(-countBack) : resampled;
  }

  /**
   * Mengambil candle historis dengan fail-soft untuk kompatibilitas engine Vela.
   */
  async getBars(ticker: string, timeframe: string, range: any): Promise<OHLCV[]> {
    const clean = normalizeDukascopySymbol(ticker);
    try {
      return await this.fetchBarsStrict(ticker, timeframe, range);
    } catch (err: any) {
      console.warn(`[DukascopyProvider] getBars error for ${clean}:`, err?.message || err);
      return [];
    }
  }

  public reconnectAll(): void {
    for (const handle of this.activeSubscriptions.values()) {
      handle.reconnect();
    }
  }

  /**
   * Polling ringan untuk pembaruan candle terkini dengan guard jam akhir pekan Forex.
   */
  subscribe(
    ticker: string,
    timeframe: string,
    onBar: (b: OHLCV) => void
  ): () => void {
    const clean = normalizeDukascopySymbol(ticker);
    const subKey = `dukascopy:${clean}:${timeframe}:${Date.now()}:${Math.random().toString(36).slice(2, 6)}`;
    const respectMarketHours = this.options.respectMarketHours ?? true;
    const checkMarketOpen = this.options.isMarketOpen ?? ((d: Date) => isDukascopyMarketOpen(d));

    return createPollingSubscription<OHLCV>({
      sourceKey: subKey,
      providerId: 'dukascopy',
      pollIntervalMs: this.options.pollIntervalMs ?? 12000,
      maxBackoffMs: this.options.maxBackoffMs ?? 60000,
      healthSink: this.options.healthSink,
      fetchLatest: async () => {
        if (respectMarketHours && !checkMarketOpen(new Date())) {
          return null;
        }
        const bars = await this.fetchBarsStrict(ticker, timeframe, { countBack: 2 });
        return bars.length > 0 ? bars[bars.length - 1] : null;
      },
      onBar,
      onRegister: (handle) => {
        this.activeSubscriptions.set(subKey, handle);
        return () => {
          this.activeSubscriptions.delete(subKey);
        };
      },
    });
  }

  async getSymbolInfo(ticker: string): Promise<SymbolInfo> {
    const clean = normalizeDukascopySymbol(ticker);
    const meta = getDukascopyInstrumentMeta(clean);
    const pricescale = getDukascopyPriceScale(clean);
    const type =
      meta?.category === 'metal' || meta?.category === 'energy' ? 'commodity' : 'forex';

    return {
      ticker: clean,
      name: clean,
      tickerid: `dukascopy:${clean}`,
      description: meta?.displayName || clean,
      type,
      session: '24x5',
      timezone: 'Etc/UTC',
      minmov: 1,
      pricescale,
      has_intraday: true,
      supported_resolutions: ['1', '5', '15', '30', '60', '120', '240', '1D', '1W', '1M'],
      volume_precision: 2,
    };
  }
}
