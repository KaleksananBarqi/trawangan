// Adapter Pasar MetaTrader 5 Lokal (MarketWatch Symbols, Live Bid/Ask Tick, & Historical CopyRates)
import type { MarketProviderAdapter, SearchFilterType } from '../types';
import type { Candle, MarketSearchResult, TickerInfo } from '../../../types/market';
import {
  fetchMt5Candles,
  getMt5Symbols,
  type Mt5MarketWatchSymbol,
} from '../../brokerBridgeService';

const KNOWN_FIAT_OR_CRYPTO_QUOTES = [
  'USDT',
  'USDC',
  'USD',
  'EUR',
  'GBP',
  'JPY',
  'CHF',
  'AUD',
  'CAD',
  'NZD',
  'IDR',
] as const;

/**
 * Menghapus prefix `mt5:` tanpa mengubah huruf besar/kecil asli simbol broker MT5 (mis. `MT5:XAUUSDm` -> `XAUUSDm`).
 */
export function stripMt5Prefix(rawSymbol: string): string {
  const trimmed = (rawSymbol || '').trim();
  if (!trimmed) return '';
  const colonIdx = trimmed.indexOf(':');
  if (colonIdx > 0 && trimmed.slice(0, colonIdx).trim().toLowerCase() === 'mt5') {
    return trimmed.slice(colonIdx + 1).trim();
  }
  return trimmed;
}

/**
 * Mengurai aset kuotasi perkiraan dari simbol broker MT5 (mis. `XAUUSDm` -> `USD`, `EURJPY.raw` -> `JPY`)
 * sambil mempertahankan simbol asli penuh.
 */
export function inferMt5QuoteAsset(symbol: string): string {
  const clean = stripMt5Prefix(symbol);
  const withoutDotSuffix = clean.split('.')[0] || clean;
  const stem = withoutDotSuffix.replace(/[a-z]+$/, '');
  const upperStem = (stem || withoutDotSuffix).toUpperCase();
  for (const q of KNOWN_FIAT_OR_CRYPTO_QUOTES) {
    if (upperStem.endsWith(q) && upperStem.length > q.length) {
      return q;
    }
  }
  return 'USD';
}

export interface Mt5AdapterOptions {
  fetchSymbolsFn?: () => Promise<Mt5MarketWatchSymbol[]>;
  fetchCandlesFn?: (symbol: string, interval: string, limit: number) => Promise<Candle[]>;
}

export class Mt5Adapter implements MarketProviderAdapter {
  id = 'mt5';
  name = 'MetaTrader 5';
  private options: Mt5AdapterOptions;
  private cachedSymbols: Mt5MarketWatchSymbol[] = [];

  constructor(options: Mt5AdapterOptions = {}) {
    this.options = options;
  }

  private async loadMarketWatchSymbols(): Promise<Mt5MarketWatchSymbol[]> {
    const loader = this.options.fetchSymbolsFn ?? getMt5Symbols;
    try {
      const list = await loader();
      if (Array.isArray(list)) {
        this.cachedSymbols = list;
        return list;
      }
    } catch (err) {
      console.warn('[Mt5Adapter] Gagal memuat simbol MarketWatch MT5:', err);
    }
    return this.cachedSymbols;
  }

  async fetchTicker(symbol: string): Promise<TickerInfo> {
    const clean = stripMt5Prefix(symbol);
    const symbols = await this.loadMarketWatchSymbols();
    const found =
      symbols.find((s) => s.symbol === clean) ??
      symbols.find((s) => s.symbol.toLowerCase() === clean.toLowerCase());

    let price = found && found.bid > 0 ? found.bid : 0;
    let high24h = price;
    let low24h = price;
    let change24h = 0;

    try {
      const daily = await this.fetchCandles(clean, '1D', 2);
      if (daily.length > 0) {
        const last = daily[daily.length - 1];
        const prev = daily.length >= 2 ? daily[daily.length - 2] : null;
        if (price <= 0) price = last.close;
        high24h = last.high;
        low24h = last.low;
        const ref = prev?.close ?? last.open;
        if (price > 0 && ref > 0) {
          change24h = ((price - ref) / ref) * 100;
        }
      }
    } catch {
      // Fallback aman ke bid/ask MarketWatch apabila CopyRates belum siap
    }

    return {
      symbol: found?.symbol || clean,
      name: found?.description || `${clean} (MT5)`,
      price,
      change24h,
      high24h,
      low24h,
      volume24h: 0,
    };
  }

  async fetchBatchTickers(symbols: string[]): Promise<Record<string, TickerInfo>> {
    if (!symbols || symbols.length === 0) return {};
    const mwList = await this.loadMarketWatchSymbols();
    const out: Record<string, TickerInfo> = {};
    for (const raw of symbols) {
      const clean = stripMt5Prefix(raw);
      const found =
        mwList.find((s) => s.symbol === clean) ??
        mwList.find((s) => s.symbol.toLowerCase() === clean.toLowerCase());
      if (found && found.bid > 0) {
        out[raw] = {
          symbol: found.symbol,
          name: found.description || found.symbol,
          price: found.bid,
          change24h: 0,
          high24h: found.bid,
          low24h: found.bid,
          volume24h: 0,
        };
      }
    }
    return out;
  }

  async fetchCandles(symbol: string, interval: string, limit = 500): Promise<Candle[]> {
    const clean = stripMt5Prefix(symbol);
    const loader = this.options.fetchCandlesFn ?? fetchMt5Candles;
    const bars = await loader(clean, interval, limit);
    return Array.isArray(bars) ? bars : [];
  }

  async searchSymbols(
    query: string,
    filterType?: SearchFilterType
  ): Promise<MarketSearchResult[]> {
    if (filterType === 'perp' || filterType === 'index') {
      return [];
    }
    const cleanQ = stripMt5Prefix(query).toLowerCase();
    const mwList = await this.loadMarketWatchSymbols();
    const results: MarketSearchResult[] = [];

    for (const item of mwList) {
      if (cleanQ) {
        const symMatch = item.symbol.toLowerCase().includes(cleanQ);
        const descMatch = (item.description || '').toLowerCase().includes(cleanQ);
        if (!symMatch && !descMatch) continue;
      }
      results.push({
        symbol: item.symbol,
        baseAsset: item.symbol,
        quoteAsset: inferMt5QuoteAsset(item.symbol),
        displayName: item.description || `${item.symbol} (MT5 MarketWatch)`,
        type: 'spot',
        provider: 'MetaTrader 5',
        price: item.bid > 0 ? item.bid : undefined,
      });
    }

    return results;
  }
}
