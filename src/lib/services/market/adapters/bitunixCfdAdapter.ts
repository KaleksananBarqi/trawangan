// Adapter pasar Bitunix CFD (TradFi) dengan batas konkurensi batch 4-5 dan on-demand probe simbol.
import type { MarketProviderAdapter, SearchFilterType } from '../types';
import type { Candle, MarketSearchResult, TickerInfo } from '../../../types/market';
import { fetchTickersInChunks } from '../constants';
import {
  normalizeBitunixCfdSymbol,
  resolveBitunixCfdMeta,
  searchBitunixCfdCatalog,
} from '../../bitunixCfdCatalog';
import { BitunixCfdProvider } from '../../bitunixCfdProvider';

export class BitunixCfdAdapter implements MarketProviderAdapter {
  id = 'bitunix-cfd';
  name = 'Bitunix CFD (TradFi)';
  private provider: BitunixCfdProvider;
  private probedSymbols = new Map<string, boolean>();

  constructor(provider?: BitunixCfdProvider) {
    this.provider = provider ?? new BitunixCfdProvider();
  }

  async fetchTicker(symbol: string): Promise<TickerInfo> {
    const clean = normalizeBitunixCfdSymbol(symbol);
    const meta = resolveBitunixCfdMeta(clean);
    const apiSymbol = meta?.apiSymbol ?? clean;
    const displayName = meta?.displayName ?? apiSymbol;

    try {
      const [quote, dailyBars] = await Promise.all([
        this.provider.fetchLatestQuote(apiSymbol).catch(() => null),
        this.provider.fetchBarsStrict(apiSymbol, '1d', { countBack: 2, limit: 2 }).catch(() => []),
      ]);

      const lastDaily = dailyBars.length > 0 ? dailyBars[dailyBars.length - 1] : null;
      const prevDaily = dailyBars.length >= 2 ? dailyBars[dailyBars.length - 2] : null;
      const price = quote && quote.bid > 0 ? quote.bid : lastDaily?.close ?? 0;
      const prevClose = prevDaily?.close ?? lastDaily?.open ?? 0;
      const change24h = price > 0 && prevClose > 0 ? ((price - prevClose) / prevClose) * 100 : 0;

      return {
        symbol: apiSymbol,
        name: displayName,
        price,
        change24h,
        high24h: lastDaily?.high ?? price,
        low24h: lastDaily?.low ?? price,
        volume24h: 0,
      };
    } catch (err) {
      console.warn(`[BitunixCfdAdapter] fetchTicker gagal untuk ${apiSymbol}:`, err);
      return {
        symbol: apiSymbol,
        name: displayName,
        price: 0,
        change24h: 0,
        high24h: 0,
        low24h: 0,
        volume24h: 0,
      };
    }
  }

  async fetchBatchTickers(symbols: string[]): Promise<Record<string, TickerInfo>> {
    if (!symbols || symbols.length === 0) return {};
    return fetchTickersInChunks(symbols, (s) => this.fetchTicker(s), 'BitunixCfdAdapter', 4);
  }

  async fetchCandles(symbol: string, interval: string, limit = 500): Promise<Candle[]> {
    const bars = await this.provider.fetchBarsStrict(symbol, interval, { countBack: limit, limit });
    return bars.map((b) => ({
      time: b.time,
      open: b.open,
      high: b.high,
      low: b.low,
      close: b.close,
      volume: 0,
    }));
  }

  async searchSymbols(
    query: string,
    filterType?: SearchFilterType
  ): Promise<MarketSearchResult[]> {
    if (filterType === 'perp') {
      return [];
    }

    const catalogMatches = searchBitunixCfdCatalog(query);
    const results: MarketSearchResult[] = catalogMatches
      .filter((item) => {
        if (filterType === 'index') return item.category === 'index';
        if (filterType === 'spot') return item.category !== 'index';
        return true;
      })
      .map((item) => ({
        symbol: item.symbol,
        baseAsset: item.base,
        quoteAsset: item.quote,
        displayName: item.displayName,
        type: item.category === 'index' ? 'index' : 'spot',
        provider: 'Bitunix CFD (TradFi)',
      }));

    // On-demand probe (limit=1) jika ticker tak dikenal dicari secara spesifik
    const clean = normalizeBitunixCfdSymbol(query).replace(/-/g, '');
    if (
      clean.length >= 4 &&
      results.length === 0 &&
      (filterType === undefined || filterType === 'all' || filterType === 'spot')
    ) {
      let exists = this.probedSymbols.get(clean);
      if (exists === undefined) {
        exists = await this.provider.probeSymbol(clean);
        this.probedSymbols.set(clean, exists);
      }
      if (exists) {
        const quote = clean.length >= 6 ? clean.slice(-3) : 'USD';
        const base = clean.length >= 6 ? clean.slice(0, -3) : clean;
        results.push({
          symbol: clean,
          baseAsset: base,
          quoteAsset: quote,
          displayName: `${clean} (Bitunix CFD)`,
          type: 'spot',
          provider: 'Bitunix CFD (TradFi)',
        });
      }
    }

    return results;
  }
}
