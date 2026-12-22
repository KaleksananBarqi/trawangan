// Adapter Pasar Bursa Bitunix Terpadu (Futures, TradFi Perpetuals & Spot)
import type { MarketProviderAdapter } from '../types';
import type { Candle, TickerInfo, MarketSearchResult } from '../../../types/market';
import { normalizeTicker } from '../constants';
import { universalFetch } from '../../httpClient';
import {
  BitunixProvider,
  isBitunixSpotSymbol,
  normalizeBitunixSymbol,
} from '../../bitunixProvider';
import { bitunixCatalogService } from '../bitunixCatalogService';

export class BitunixAdapter implements MarketProviderAdapter {
  id = 'bitunix';
  name = 'Bitunix (Futures & Spot)';
  private klineProvider = new BitunixProvider();

  async fetchTicker(symbol: string): Promise<TickerInfo> {
    const batch = await this.fetchBatchTickers([symbol]);
    return (
      batch[symbol] || {
        symbol,
        name: symbol,
        price: 0,
        change24h: 0,
        high24h: 0,
        low24h: 0,
        volume24h: 0,
      }
    );
  }

  async fetchBatchTickers(symbols: string[]): Promise<Record<string, TickerInfo>> {
    if (!symbols || symbols.length === 0) return {};
    const resultMap: Record<string, TickerInfo> = {};

    const futuresSymbols: string[] = [];
    const spotSymbols: string[] = [];
    for (const s of symbols) {
      if (isBitunixSpotSymbol(s)) {
        spotSymbols.push(s);
      } else {
        futuresSymbols.push(s);
      }
    }

    const tasks: Promise<void>[] = [];

    if (futuresSymbols.length > 0) {
      tasks.push(
        (async () => {
          try {
            const res = await universalFetch('https://fapi.bitunix.com/api/v1/futures/market/tickers', {
              timeoutMs: 8000,
            });
            if (!res.ok) return;
            const json = await res.json();
            if (!json || json.code !== 0 || !Array.isArray(json.data)) return;

            const map = new Map<string, Omit<TickerInfo, 'symbol' | 'name'>>();
            for (const item of json.data) {
              const sym = String(item.symbol || '').toUpperCase();
              const last = parseFloat(item.lastPrice || item.last || '0');
              const open = parseFloat(item.open || '0');
              const change = open > 0 ? ((last - open) / open) * 100 : 0;
              map.set(sym, {
                price: last,
                change24h: change,
                high24h: parseFloat(item.high || '0'),
                low24h: parseFloat(item.low || '0'),
                volume24h: parseFloat(item.baseVol || item.quoteVol || '0'),
              });
            }

            for (const s of futuresSymbols) {
              const bare = normalizeTicker(s).replace(/\.P$/i, '').toUpperCase();
              const found = map.get(bare);
              if (found) {
                resultMap[s] = { symbol: s, name: s, ...found };
              }
            }
          } catch (err) {
            console.warn('[BitunixAdapter] Gagal fetch futures batch tickers:', err);
          }
        })()
      );
    }

    if (spotSymbols.length > 0) {
      // Ambil harga terakhir Spot Bitunix secara paralel terbatas (maks 5 koneksi bersamaan)
      tasks.push(
        (async () => {
          const concurrency = 5;
          for (let i = 0; i < spotSymbols.length; i += concurrency) {
            const slice = spotSymbols.slice(i, i + concurrency);
            await Promise.all(
              slice.map(async (s) => {
                const rawSym = normalizeBitunixSymbol(s);
                const price = await this.klineProvider.fetchSpotLastPrice(rawSym);
                if (price !== null && price > 0) {
                  resultMap[s] = {
                    symbol: s,
                    name: s,
                    price,
                    change24h: 0,
                    high24h: price,
                    low24h: price,
                    volume24h: 0,
                  };
                }
              })
            );
          }
        })()
      );
    }

    await Promise.all(tasks);
    return resultMap;
  }

  async fetchCandles(symbol: string, interval: string, limit = 500): Promise<Candle[]> {
    const market = isBitunixSpotSymbol(symbol) ? 'spot' : 'futures';

    try {
      const bars = await this.klineProvider.fetchBarsStrict(
        symbol,
        interval,
        { limit, countBack: limit },
        market
      );
      return bars.map((b) => ({
        time: b.time,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume ?? 0,
      }));
    } catch (err) {
      console.warn('[BitunixAdapter] Gagal fetch candles:', err);
    }

    return [];
  }

  async searchSymbols(
    query: string,
    filterType: 'all' | 'spot' | 'perp' = 'all'
  ): Promise<MarketSearchResult[]> {
    const items = await bitunixCatalogService.search(query, filterType, 40);
    return items.map((item) => ({
      symbol: item.symbol,
      baseAsset: item.baseAsset,
      quoteAsset: item.quoteAsset,
      displayName: item.displayName,
      type: item.market === 'futures' ? 'perp' : 'spot',
      provider:
        item.market === 'spot'
          ? 'Bitunix Spot'
          : item.assetClass === 'tradfi'
            ? 'Bitunix TradFi'
            : 'Bitunix Futures',
    }));
  }
}
