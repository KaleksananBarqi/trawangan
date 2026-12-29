/**
 * MetaTrader 5 (MT5) Chart Data Provider untuk Vela WebGL2 Engine
 *
 * Menyediakan:
 * 1. Pengambilan OHLCV historis (`CopyRates`) langsung dari terminal MT5 lokal melalui Rust bridge.
 * 2. Aliran tick real-time (`SymbolInfoTick`) melalui Tauri event `mt5-tick` yang diagregasi ke bucket timeframe aktif.
 * 3. Preservasi case asli simbol broker MT5 (mis. `XAUUSDm`, `EURUSD.raw`).
 */

import { isTauriEnvironment } from '../utils/tauriEnv';
import { fromVelaTimeframe, timeframeToMs } from '../utils/timeframeAdapter';
import type { OHLCV, SymbolInfo } from './yahooFinanceProvider';
import type { StreamHealthSink } from './streamHealthGuard';
import {
  fetchMt5Candles,
  getMt5Symbols,
  setMt5WatchSymbols,
  type Mt5MarketWatchSymbol,
  type Mt5TickEvent,
} from './brokerBridgeService';
import { inferMt5QuoteAsset, stripMt5Prefix } from './market/adapters/mt5Adapter';
import {
  buildMt5CalendarWindows,
  isMt5CryptoSymbol,
  resolveMt5MarketStatus,
} from './mt5MarketStatus';
import { sharedSeriesCachePool, type SeriesCachePool } from './seriesCachePool';

export interface Mt5ChartProviderOptions {
  healthSink?: StreamHealthSink;
  fetchCandlesFn?: (symbol: string, timeframe: string, limit: number) => Promise<OHLCV[]>;
  fetchSymbolsFn?: () => Promise<Mt5MarketWatchSymbol[]>;
  setWatchSymbolsFn?: (symbols: string[]) => Promise<void>;
  listenTickFn?: (onTick: (tick: Mt5TickEvent) => void) => () => void | Promise<() => void>;
  cachePool?: SeriesCachePool;
}

const sharedDefaultWatchRefCounts = new Map<string, number>();

/**
 * Menghitung timestamp pembukaan bucket candle (ms) yang deterministik untuk tick real-time MT5.
 */
export function alignMt5BucketTimeMs(timeMs: number, timeframe: string): number {
  const normTf = fromVelaTimeframe(timeframe || '15m');
  if (normTf === '1M' || normTf === 'M') {
    const dt = new Date(timeMs);
    return Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), 1, 0, 0, 0);
  }
  if (normTf === '1W' || normTf === 'W') {
    const dt = new Date(timeMs);
    const dayOfWeek = (dt.getUTCDay() + 6) % 7;
    return (
      Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate(), 0, 0, 0) -
      dayOfWeek * 86_400_000
    );
  }
  const tfMs = Math.max(1000, timeframeToMs(normTf) || 60_000);
  return Math.floor(timeMs / tfMs) * tfMs;
}

export class Mt5ChartProvider {
  private options: Mt5ChartProviderOptions;
  private instanceWatchRefCounts = new Map<string, number>();
  private cachePool: SeriesCachePool;
  private cachedSymbols: Mt5MarketWatchSymbol[] = [];

  constructor(options: Mt5ChartProviderOptions = {}) {
    this.options = options;
    this.cachePool = options.cachePool ?? sharedSeriesCachePool;
  }

  public setHealthSink(sink?: StreamHealthSink): void {
    this.options.healthSink = sink;
  }

  info() {
    return {
      name: 'mt5',
      displayName: 'MetaTrader 5',
      description: 'MetaTrader 5 Local EA Bridge (Live OHLCV CopyRates & SymbolInfoTick)',
      capabilities: {
        enumerate: true,
        stream: true,
        symbolInfo: true,
      },
    };
  }

  private getWatchMap(): Map<string, number> {
    return this.options.setWatchSymbolsFn
      ? this.instanceWatchRefCounts
      : sharedDefaultWatchRefCounts;
  }

  private async syncWatchSymbols(symbols: string[]): Promise<void> {
    const setter = this.options.setWatchSymbolsFn ?? setMt5WatchSymbols;
    try {
      await setter(symbols);
    } catch (err) {
      console.warn('[Mt5ChartProvider] Gagal memperbarui watchSymbols:', err);
    }
  }

  private async retainWatchSymbol(symbol: string): Promise<void> {
    const map = this.getWatchMap();
    map.set(symbol, (map.get(symbol) ?? 0) + 1);
    await this.syncWatchSymbols(Array.from(map.keys()));
  }

  private async releaseWatchSymbol(symbol: string): Promise<void> {
    const map = this.getWatchMap();
    const cur = map.get(symbol) ?? 0;
    if (cur <= 1) {
      map.delete(symbol);
    } else {
      map.set(symbol, cur - 1);
    }
    await this.syncWatchSymbols(Array.from(map.keys()));
  }

  public async fetchBarsStrict(
    ticker: string,
    timeframe: string,
    range: any = {}
  ): Promise<OHLCV[]> {
    const clean = stripMt5Prefix(ticker);
    if (!clean) return [];

    const normTf = fromVelaTimeframe(timeframe || '15m');
    const countBack = Math.max(1, Math.min(5000, Number(range?.countBack || range?.limit || 500)));
    const loader = this.options.fetchCandlesFn ?? fetchMt5Candles;
    const rawBars = await loader(clean, normTf, countBack);
    if (!Array.isArray(rawBars) || rawBars.length === 0) {
      return [];
    }

    const bars = rawBars
      .map((b) => ({
        time: b.time < 10_000_000_000 ? b.time * 1000 : b.time,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume ?? 0,
      }))
      .sort((a, b) => a.time - b.time);

    const last = bars[bars.length - 1];
    if (last) {
      this.cachePool.set('mt5-last-bar', `${clean}:${normTf}`, { ...last });
    }
    return bars.length > countBack ? bars.slice(-countBack) : bars;
  }

  async getBars(ticker: string, timeframe: string, range: any): Promise<OHLCV[]> {
    const clean = stripMt5Prefix(ticker);
    try {
      return await this.fetchBarsStrict(ticker, timeframe, range);
    } catch (err: any) {
      console.warn(`[Mt5ChartProvider] getBars error untuk ${clean}:`, err?.message || err);
      return [];
    }
  }

  subscribe(
    ticker: string,
    timeframe: string,
    onBar: (b: OHLCV) => void
  ): () => void {
    const clean = stripMt5Prefix(ticker);
    const normTf = fromVelaTimeframe(timeframe || '15m');
    const barKey = `${clean}:${normTf}`;
    const subKey = `mt5:${clean}:${normTf}:${Date.now()}:${Math.random().toString(36).slice(2, 6)}`;
    let stopped = false;
    const cachedLastBar = this.cachePool.get<OHLCV>('mt5-last-bar', barKey);
    let currentBar: OHLCV | null = cachedLastBar ? { ...cachedLastBar } : null;
    let unlisten: (() => void) | null = null;

    const handleTick = (tick: Mt5TickEvent) => {
      if (stopped || !tick || tick.symbol !== clean) return;
      const price = tick.bid > 0 ? tick.bid : tick.last;
      if (!Number.isFinite(price) || price <= 0) return;
      const rawTime = tick.time_ms > 0 ? tick.time_ms : Date.now();
      const timeMs = rawTime < 10_000_000_000 ? rawTime * 1000 : rawTime;
      const bucketTime = alignMt5BucketTimeMs(timeMs, normTf);
      const tickVol = Number.isFinite(tick.volume) && tick.volume > 0 ? tick.volume : 1;

      if (!currentBar || bucketTime > currentBar.time) {
        currentBar = {
          time: bucketTime,
          open: price,
          high: price,
          low: price,
          close: price,
          volume: tickVol,
        };
      } else {
        currentBar = {
          time: currentBar.time,
          open: currentBar.open,
          high: Math.max(currentBar.high, price),
          low: Math.min(currentBar.low, price),
          close: price,
          volume: (currentBar.volume ?? 0) + tickVol,
        };
      }

      this.cachePool.set('mt5-last-bar', barKey, { ...currentBar });
      this.options.healthSink?.reportStreamState(subKey, 'mt5', 'connected');
      onBar({ ...currentBar });
    };

    void this.retainWatchSymbol(clean);

    if (this.options.listenTickFn) {
      Promise.resolve(this.options.listenTickFn(handleTick)).then((fn) => {
        if (stopped) {
          try {
            fn?.();
          } catch {}
        } else {
          unlisten = fn;
        }
      });
    } else if (isTauriEnvironment()) {
      import('@tauri-apps/api/event')
        .then(({ listen }) => listen<Mt5TickEvent>('mt5-tick', (event) => handleTick(event.payload)))
        .then((fn) => {
          if (stopped) {
            fn();
          } else {
            unlisten = fn;
          }
        })
        .catch((err) => {
          console.warn('[Mt5ChartProvider] Gagal subscribe event mt5-tick:', err);
        });
    }

    return () => {
      stopped = true;
      if (unlisten) {
        try {
          unlisten();
        } catch {}
        unlisten = null;
      }
      this.options.healthSink?.clearStreamState?.(subKey);
      void this.releaseWatchSymbol(clean);
    };
  }

  async getSymbolInfo(ticker: string): Promise<SymbolInfo> {
    const clean = stripMt5Prefix(ticker);
    const loader = this.options.fetchSymbolsFn ?? getMt5Symbols;
    try {
      const list = await loader();
      if (Array.isArray(list) && list.length > 0) {
        this.cachedSymbols = list;
      }
    } catch {
      // Gunakan cache terakhir
    }

    const meta =
      this.cachedSymbols.find((s) => s.symbol === clean) ??
      this.cachedSymbols.find((s) => s.symbol.toLowerCase() === clean.toLowerCase());

    let pricescale = 100000;
    if (meta && Number.isFinite(meta.digits) && meta.digits >= 0 && meta.digits <= 8) {
      pricescale = Math.pow(10, meta.digits);
    } else {
      const upper = clean.toUpperCase();
      if (upper.includes('JPY') || upper.includes('XAU') || upper.includes('XAG')) {
        pricescale = 1000;
      }
    }

    const quote = inferMt5QuoteAsset(clean);
    const isCrypto = isMt5CryptoSymbol(meta?.symbol || clean, meta?.description || '');
    return {
      ticker: meta?.symbol || clean,
      name: meta?.symbol || clean,
      tickerid: `mt5:${meta?.symbol || clean}`,
      description: meta?.description || `${clean} (${quote} · MT5)`,
      type: clean.toUpperCase().includes('XAU') || clean.toUpperCase().includes('XAG')
        ? 'commodity'
        : isCrypto
          ? 'crypto'
          : 'forex',
      session: isCrypto ? '24x7' : '0000-2359',
      timezone: 'Etc/UTC',
      minmov: 1,
      pricescale,
      has_intraday: true,
      supported_resolutions: ['1', '3', '5', '15', '30', '60', '120', '240', '360', '720', '1D', '1W', '1M'],
      volume_precision: 2,
    };
  }

  /**
   * Kontrak resmi Vela `MarketStatusTracker`: menyinkronkan status Market Open / Market Closed
   * per simbol MT5 berdasarkan metadata EA v2.11+ dan fallback jadwal 24x5.
   */
  async getCalendar(
    ticker: string,
    range: { from?: number; to?: number; session?: 'regular' | 'extended' } = {}
  ): Promise<Array<[number, number]>> {
    const clean = stripMt5Prefix(ticker);
    const loader = this.options.fetchSymbolsFn ?? getMt5Symbols;
    try {
      const list = await loader();
      if (Array.isArray(list) && list.length > 0) {
        this.cachedSymbols = list;
      }
    } catch {
      // Pertahankan cache simbol terakhir saat polling sementara gagal
    }

    const meta =
      this.cachedSymbols.find((s) => s.symbol === clean) ??
      this.cachedSymbols.find((s) => s.symbol.toLowerCase() === clean.toLowerCase());
    const status = resolveMt5MarketStatus(meta, clean);
    const sess = range?.session === 'extended' ? 'extended' : 'regular';
    return buildMt5CalendarWindows(status, sess);
  }
}
