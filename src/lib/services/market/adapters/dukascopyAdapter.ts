// Adapter Pasar Dukascopy Bank (Forex Majors/Crosses & Spot Metals XAUUSD/XAGUSD)
import type { MarketProviderAdapter, SearchFilterType } from '../types';
import type { Candle, MarketSearchResult, TickerInfo } from '../../../types/market';
import { fetchTickersInChunks } from '../constants';
import {
  DUKASCOPY_INSTRUMENTS,
  DukascopyProvider,
  getDukascopyInstrumentMeta,
  normalizeDukascopySymbol,
} from '../../dukascopyProvider';
import { resolveInstrumentIdentity } from '../../instrumentIdentity';

export class DukascopyAdapter implements MarketProviderAdapter {
  id = 'dukascopy';
  name = 'Dukascopy Bank (Forex & Metals)';
  private provider = new DukascopyProvider();

  async fetchTicker(symbol: string): Promise<TickerInfo> {
    const clean = normalizeDukascopySymbol(symbol);
    const meta = getDukascopyInstrumentMeta(clean);
    const displayName = meta?.displayName || clean;

    try {
      const [latestTick, dailyBars] = await Promise.all([
        this.provider.fetchLatestTick(clean).catch(() => null),
        this.provider.getBars(clean, '1d', { countBack: 2 }).catch(() => []),
      ]);

      const lastDaily = dailyBars.length > 0 ? dailyBars[dailyBars.length - 1] : null;
      const prevDaily = dailyBars.length >= 2 ? dailyBars[dailyBars.length - 2] : null;
      const price = latestTick && latestTick.bid > 0 ? latestTick.bid : lastDaily?.close ?? 0;

      const prevClose = prevDaily?.close ?? lastDaily?.open ?? 0;
      const change24h =
        price > 0 && prevClose > 0 ? ((price - prevClose) / prevClose) * 100 : 0;

      return {
        symbol: clean,
        name: displayName,
        price,
        change24h,
        high24h: lastDaily?.high ?? price,
        low24h: lastDaily?.low ?? price,
        volume24h: lastDaily?.volume ?? 0,
      };
    } catch (err) {
      console.warn(`[DukascopyAdapter] fetchTicker failed for ${clean}:`, err);
      return {
        symbol: clean,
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
    return fetchTickersInChunks(symbols, (s) => this.fetchTicker(s), 'DukascopyAdapter', 4);
  }

  async fetchCandles(symbol: string, interval: string, limit = 500): Promise<Candle[]> {
    const bars = await this.provider.getBars(symbol, interval, { countBack: limit });
    return bars.map((b) => ({
      time: b.time,
      open: b.open,
      high: b.high,
      low: b.low,
      close: b.close,
      volume: b.volume ?? 0,
    }));
  }

  async searchSymbols(
    query: string,
    filterType?: SearchFilterType
  ): Promise<MarketSearchResult[]> {
    if (filterType === 'perp' || filterType === 'index') {
      return [];
    }

    const q = query ? resolveInstrumentIdentity(query, { activeVenue: 'dukascopy' }).symbol : '';
    const results: MarketSearchResult[] = [];

    for (const item of DUKASCOPY_INSTRUMENTS) {
      if (q) {
        const symMatch = item.symbol.includes(q);
        const nameMatch = item.displayName.toUpperCase().includes(q);
        const aliasMatch = item.aliases.some((a) => a.toUpperCase().includes(q));
        if (!symMatch && !nameMatch && !aliasMatch) {
          continue;
        }
      }
      results.push({
        symbol: item.symbol,
        baseAsset: item.base,
        quoteAsset: item.quote,
        displayName: item.displayName,
        type: 'spot',
        provider: 'Dukascopy Bank',
      });
    }

    return results;
  }
}
