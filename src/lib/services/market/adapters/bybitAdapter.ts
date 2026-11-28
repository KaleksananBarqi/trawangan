// Adapter Pasar Bursa Bybit Public API v5 (Spot & Linear Perpetual)
import type { MarketProviderAdapter, SearchFilterType } from '../types';
import type { Candle, TickerInfo, MarketSearchResult } from '../../../types/market';
import { normalizeTicker, VERIFIED_CRYPTO_ASSETS } from '../constants';
import { toExchangeInterval } from '../../../utils/timeframeAdapter';
import { parseAdaptiveSymbol } from '../symbolSearchService';
import { universalFetch } from '../../httpClient';

export const BYBIT_REST_BASE = 'https://api.bybit.com';

export type BybitCategory = 'spot' | 'linear';

export interface ParsedBybitSymbol {
  isPerp: boolean;
  cleanSymbol: string;
  category: BybitCategory;
  displaySymbol: string;
}

/**
 * Mengurai simbol input menuju simbol bersih Bybit serta kategori v5 (`spot` atau `linear`).
 */
export function parseBybitSymbol(rawSymbol: string): ParsedBybitSymbol {
  const normalized = normalizeTicker(rawSymbol);
  const isPerp = normalized.endsWith('.P');
  const cleanSymbol = normalized.replace(/\.P$/i, '');
  return {
    isPerp,
    cleanSymbol,
    category: isPerp ? 'linear' : 'spot',
    displaySymbol: isPerp ? `${cleanSymbol}.P` : cleanSymbol,
  };
}

/**
 * Mengonversi daftar array kline mentah Bybit v5 menjadi array Candle terurut menaik (ascending).
 */
export function parseBybitKlineRows(list: unknown[]): Candle[] {
  if (!Array.isArray(list) || list.length === 0) return [];

  // Bybit v5 mengembalikan klines dalam urutan reverse-chronological (terbaru lebih dulu),
  // sehingga wajib diurutkan menaik berdasarkan timestamp pembukaan lilin.
  const byTime = new Map<number, Candle>();
  for (const row of list) {
    if (!Array.isArray(row) || row.length < 5) continue;
    const time = Number(row[0]);
    const open = parseFloat(row[1]);
    const high = parseFloat(row[2]);
    const low = parseFloat(row[3]);
    const close = parseFloat(row[4]);
    const volume = parseFloat(row[5] ?? '0') || 0;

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

    byTime.set(time, { time, open, high, low, close, volume });
  }

  return Array.from(byTime.values()).sort((a, b) => a.time - b.time);
}

/**
 * Mengonversi item ticker v5 Bybit menjadi TickerInfo standar Trawangan.
 * Catatan: `price24hPcnt` pada Bybit v5 berbentuk rasio desimal (mis. "0.025" = 2.5%).
 */
function mapBybitTickerItem(item: any, displaySymbol: string, displayName: string): TickerInfo {
  const rawPct = parseFloat(item?.price24hPcnt ?? '0');
  const change24h = Number.isFinite(rawPct) ? Number((rawPct * 100).toFixed(4)) : 0;

  return {
    symbol: displaySymbol,
    name: displayName,
    price: parseFloat(item?.lastPrice ?? '0') || 0,
    change24h,
    high24h: parseFloat(item?.highPrice24h ?? '0') || 0,
    low24h: parseFloat(item?.lowPrice24h ?? '0') || 0,
    volume24h: parseFloat(item?.volume24h ?? '0') || 0,
  };
}

export class BybitAdapter implements MarketProviderAdapter {
  id = 'bybit';
  name = 'Bybit Official (Spot & Perp)';
  private timeoutMs: number;

  constructor(options: { timeoutMs?: number } = {}) {
    this.timeoutMs = options.timeoutMs ?? 8000;
  }

  /**
   * Mengambil daftar ticker dari endpoint publik Bybit v5 untuk kategori tertentu.
   */
  private async fetchCategoryTickers(category: BybitCategory, cleanSymbol?: string): Promise<any[]> {
    const query = cleanSymbol
      ? `category=${category}&symbol=${encodeURIComponent(cleanSymbol)}`
      : `category=${category}`;
    const res = await universalFetch(`${BYBIT_REST_BASE}/v5/market/tickers?${query}`, {
      timeoutMs: this.timeoutMs,
    });

    if (!res.ok) {
      throw new Error(`Bybit Ticker HTTP ${res.status} ${res.statusText}`);
    }

    const json = await res.json();
    if (!json || json.retCode !== 0 || !Array.isArray(json.result?.list)) {
      throw new Error(`Respon error dari Bybit Tickers API: ${json?.retCode ?? 'unknown'} ${json?.retMsg || ''}`);
    }

    return json.result.list;
  }

  async fetchTicker(symbol: string): Promise<TickerInfo> {
    const parsed = parseBybitSymbol(symbol);

    try {
      const list = await this.fetchCategoryTickers(parsed.category, parsed.cleanSymbol);
      if (list.length > 0) {
        return mapBybitTickerItem(list[0], parsed.displaySymbol, symbol);
      }
    } catch (err) {
      console.warn('[BybitAdapter] Gagal fetch ticker:', err);
    }

    return {
      symbol: parsed.displaySymbol,
      name: symbol,
      price: 0,
      change24h: 0,
      high24h: 0,
      low24h: 0,
      volume24h: 0,
    };
  }

  async fetchBatchTickers(symbols: string[]): Promise<Record<string, TickerInfo>> {
    if (!symbols || symbols.length === 0) return {};
    const resultMap: Record<string, TickerInfo> = {};

    const grouped: Record<BybitCategory, Array<{ raw: string; parsed: ParsedBybitSymbol }>> = {
      spot: [],
      linear: [],
    };

    for (const raw of symbols) {
      if (!raw || !raw.trim()) continue;
      const parsed = parseBybitSymbol(raw);
      grouped[parsed.category].push({ raw, parsed });
    }

    let lastError: any = null;

    await Promise.all(
      (['spot', 'linear'] as BybitCategory[]).map(async (category) => {
        const entries = grouped[category];
        if (entries.length === 0) return;

        try {
          const list = await this.fetchCategoryTickers(category);
          const byCleanSymbol = new Map<string, any>();
          for (const item of list) {
            if (item?.symbol) {
              byCleanSymbol.set(String(item.symbol).toUpperCase(), item);
            }
          }

          for (const { raw, parsed } of entries) {
            const match = byCleanSymbol.get(parsed.cleanSymbol);
            if (match) {
              const ticker = mapBybitTickerItem(match, parsed.displaySymbol, raw);
              resultMap[raw] = ticker;
              if (parsed.displaySymbol !== raw) {
                resultMap[parsed.displaySymbol] = ticker;
              }
            }
          }
        } catch (err) {
          lastError = err;
          console.warn(`[BybitAdapter] Gagal fetch batch ${category} tickers:`, err);
        }
      })
    );

    // Lempar error bila seluruh kueri Bybit gagal agar Feed Connection Guard mencatat status terganggu
    if (Object.keys(resultMap).length === 0 && lastError) {
      throw lastError;
    }

    return resultMap;
  }

  async fetchCandles(symbol: string, interval: string, limit = 500): Promise<Candle[]> {
    const parsed = parseBybitSymbol(symbol);
    const bybitInterval = toExchangeInterval(interval, 'bybit');
    const safeLimit = Math.min(Math.max(Math.floor(limit) || 200, 1), 1000);

    const url =
      `${BYBIT_REST_BASE}/v5/market/kline` +
      `?category=${parsed.category}&symbol=${encodeURIComponent(parsed.cleanSymbol)}` +
      `&interval=${encodeURIComponent(bybitInterval)}&limit=${safeLimit}`;

    const res = await universalFetch(url, { timeoutMs: this.timeoutMs });
    if (!res.ok) {
      throw new Error(`Respon error dari Bybit API: ${res.status} ${res.statusText}`);
    }

    const json = await res.json();
    if (!json || json.retCode !== 0 || !Array.isArray(json.result?.list)) {
      throw new Error(`Respon error dari Bybit Kline API: ${json?.retCode ?? 'unknown'} ${json?.retMsg || ''}`);
    }

    return parseBybitKlineRows(json.result.list);
  }

  async searchSymbols(
    query: string,
    filterType: SearchFilterType = 'all'
  ): Promise<MarketSearchResult[]> {
    if (filterType === 'index') {
      return [];
    }

    const q = query.trim().replace(/^BYBIT:/i, '').trim().toUpperCase();
    const results: MarketSearchResult[] = [];

    for (const asset of VERIFIED_CRYPTO_ASSETS) {
      const match =
        !q ||
        asset.base.includes(q) ||
        asset.name.toUpperCase().includes(q) ||
        `${asset.base}USDT`.includes(q);

      if (match) {
        if (filterType === 'all' || filterType === 'perp') {
          results.push({
            symbol: `${asset.base}USDT.P`,
            baseAsset: asset.base,
            quoteAsset: 'USDT',
            displayName: `${asset.name} Perpetual`,
            type: 'perp',
            provider: 'Bybit Perpetual',
          });
        }
        if (filterType === 'all' || filterType === 'spot') {
          results.push({
            symbol: `${asset.base}USDT`,
            baseAsset: asset.base,
            quoteAsset: 'USDT',
            displayName: `${asset.name} Spot`,
            type: 'spot',
            provider: 'Bybit Spot',
          });
        }
      }
    }

    if (q && !results.some((r) => r.symbol.startsWith(q))) {
      const parsed = parseAdaptiveSymbol(q);
      const isCryptoQuote =
        parsed.isQuoteExplicit && parsed.quoteAsset !== 'USDT' && parsed.quoteAsset !== 'USDC';

      if (isCryptoQuote) {
        // Venue Capability Guard: pasangan non-USDT/USDC (mis. ETHBTC) hanya tersedia di Spot, tanpa kontrak .P palsu
        if (filterType === 'all' || filterType === 'spot') {
          results.unshift({
            symbol: `${parsed.baseAsset}${parsed.quoteAsset}`,
            baseAsset: parsed.baseAsset,
            quoteAsset: parsed.quoteAsset,
            displayName: `${parsed.baseAsset} / ${parsed.quoteAsset} Spot`,
            type: 'spot',
            provider: 'Bybit Spot',
          });
        }
      } else {
        const quote = parsed.isQuoteExplicit ? parsed.quoteAsset : 'USDT';
        const cleanBase = parsed.baseAsset || q.replace(/(USDT|USDC)$/i, '').replace(/\.P$/i, '');
        if (cleanBase) {
          if (filterType === 'all' || filterType === 'perp') {
            results.unshift({
              symbol: `${cleanBase}${quote}.P`,
              baseAsset: cleanBase,
              quoteAsset: quote,
              displayName: `${cleanBase} Perpetual Contract`,
              type: 'perp',
              provider: 'Bybit Perpetual',
            });
          }
          if (!parsed.isPerp && (filterType === 'all' || filterType === 'spot')) {
            results.unshift({
              symbol: `${cleanBase}${quote}`,
              baseAsset: cleanBase,
              quoteAsset: quote,
              displayName: `${cleanBase} Spot Pair`,
              type: 'spot',
              provider: 'Bybit Spot',
            });
          }
        }
      }
    }

    return results.slice(0, 30);
  }
}
