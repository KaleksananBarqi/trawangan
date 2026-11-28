import { BinanceProvider } from '@luxalgo/vela/providers/binance';
import { BinanceAdapter } from './market/adapters/binanceAdapter';
import { fromVelaTimeframe } from '../utils/timeframeAdapter';
import type { OHLCV } from './bitunixProvider';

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
}

/**
 * Membungkus BinanceProvider bawaan Vela dengan fallback mirror Spot resmi
 * melalui BinanceAdapter.fetchCandles (Tauri backend + 5 mirror publik Spot)
 * ketika getBars() gagal atau mengembalikan data kosong untuk simbol Spot.
 */
export function createBinanceFallbackProvider(
  deps: BinanceFallbackProviderDeps = {}
): BinanceProviderLike {
  const inner: BinanceProviderLike = deps.innerProvider ?? new BinanceProvider();
  const adapter = deps.adapter ?? new BinanceAdapter();

  const wrapper: BinanceProviderLike = {
    info: () => inner.info(),
    getSymbolInfo: (ticker: string) => inner.getSymbolInfo(ticker),
    listSymbols: () => inner.listSymbols(),
    subscribe: (ticker: string, timeframe: string, onBar: (bar: any) => void) =>
      inner.subscribe(ticker, timeframe, onBar),
    async getBars(ticker: string, timeframe: string, range: any = {}): Promise<OHLCV[]> {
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
        const normalizedTf = fromVelaTimeframe(timeframe);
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
          );
        }
        return candles;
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
