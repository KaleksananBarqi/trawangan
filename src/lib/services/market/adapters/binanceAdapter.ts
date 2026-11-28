// Adapter Pasar Bursa Binance (Spot & USD-M Futures)
import type { MarketProviderAdapter } from '../types';
import type { Candle, TickerInfo, MarketSearchResult } from '../../../types/market';
import { normalizeTicker, VERIFIED_CRYPTO_ASSETS } from '../constants';
import {
  isSubMinuteTimeframe,
  timeframeToMs,
  toExchangeInterval,
} from '../../../utils/timeframeAdapter';
import {
  aggregateTradesToCandles,
  resampleCandlesToBucketMs,
} from '../../../utils/candleResampler';
import { parseAdaptiveSymbol } from '../symbolSearchService';
import { universalFetch } from '../../httpClient';

// Urutan mirror publik resmi Binance Spot untuk fallback saat endpoint utama terblokir/timeout
export const BINANCE_SPOT_MIRROR_BASE_URLS = [
  'https://api.binance.com',
  'https://data-api.binance.vision',
  'https://api1.binance.com',
  'https://api2.binance.com',
  'https://api3.binance.com',
] as const;

export interface BinanceSpotFallbackOptions<T> {
  timeoutMs?: number;
  baseUrls?: readonly string[];
  validate?: (data: T) => void;
}

/**
 * Mengambil payload JSON dari endpoint publik Binance Spot dengan fallback berurutan ke daftar mirror resmi.
 * Mengembalikan hasil dari mirror pertama yang merespons valid, atau melempar error ringkas jika semua gagal.
 */
export async function fetchBinanceSpotJsonWithFallback<T = any>(
  pathAndQuery: string,
  options: BinanceSpotFallbackOptions<T> = {}
): Promise<T> {
  const mirrors = options.baseUrls ?? BINANCE_SPOT_MIRROR_BASE_URLS;
  if (mirrors.length === 0) {
    throw new Error('Daftar endpoint mirror Binance Spot kosong');
  }

  const normalizedPath = pathAndQuery.startsWith('/') ? pathAndQuery : `/${pathAndQuery}`;
  const attempts: string[] = [];

  for (const rawBase of mirrors) {
    const base = rawBase.replace(/\/+$/, '');
    const url = `${base}${normalizedPath}`;
    try {
      const res = await universalFetch(url, { timeoutMs: options.timeoutMs });
      if (!res.ok) {
        const statusDesc = res.statusText ? ` ${res.statusText}` : '';
        attempts.push(`${base} -> HTTP ${res.status}${statusDesc}`);
        continue;
      }
      const data = (await res.json()) as T;
      if (options.validate) {
        options.validate(data);
      }
      return data;
    } catch (err: any) {
      const detail = err?.message || String(err);
      attempts.push(`${base} -> ${detail}`);
    }
  }

  throw new Error(
    `Semua endpoint mirror Binance Spot gagal untuk ${normalizedPath}: ${attempts.join('; ')}`
  );
}

function mapBinanceTickerPayload(symbol: string, name: string, data: any): TickerInfo {
  return {
    symbol,
    name,
    price: parseFloat(data.lastPrice),
    change24h: parseFloat(data.priceChangePercent),
    high24h: parseFloat(data.highPrice),
    low24h: parseFloat(data.lowPrice),
    volume24h: parseFloat(data.volume),
  };
}

export class BinanceAdapter implements MarketProviderAdapter {
  id = 'binance';
  name = 'Binance Official Public';
  private timeoutMs: number;

  constructor(options: { timeoutMs?: number } = {}) {
    this.timeoutMs = options.timeoutMs ?? 8000;
  }

  private isTauri(): boolean {
    return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
  }

  async fetchTicker(symbol: string): Promise<TickerInfo> {
    const normalized = normalizeTicker(symbol);
    const isPerp = normalized.endsWith('.P');
    const clean = normalized.replace(/\.P$/i, '');

    if (isPerp) {
      try {
        const res = await universalFetch(`https://fapi.binance.com/fapi/v1/ticker/24hr?symbol=${clean}`, {
          timeoutMs: this.timeoutMs,
        });
        if (res.ok) {
          const data = await res.json();
          return mapBinanceTickerPayload(`${clean}.P`, symbol, data);
        }
      } catch (err) {
        console.warn('[BinanceAdapter] Gagal fetch futures ticker:', err);
      }
      return {
        symbol: `${clean}.P`,
        name: symbol,
        price: 0,
        change24h: 0,
        high24h: 0,
        low24h: 0,
        volume24h: 0,
      };
    }

    try {
      const data = await fetchBinanceSpotJsonWithFallback<any>(
        `/api/v3/ticker/24hr?symbol=${encodeURIComponent(clean)}`,
        {
          timeoutMs: this.timeoutMs,
          validate: (payload) => {
            if (!payload || typeof payload !== 'object' || Number.isNaN(parseFloat(payload.lastPrice))) {
              throw new Error('Format respon Binance Spot ticker tidak valid');
            }
          },
        }
      );
      return mapBinanceTickerPayload(clean, symbol, data);
    } catch (err) {
      console.warn('[BinanceAdapter] Gagal fetch spot ticker:', err);
    }

    return {
      symbol: clean,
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

    const spotSymbols: string[] = [];
    const perpSymbols: string[] = [];

    for (const s of symbols) {
      if (s.trim().toUpperCase().endsWith('.P')) {
        perpSymbols.push(s);
      } else {
        spotSymbols.push(s);
      }
    }

    let spotError: any = null;
    let perpError: any = null;

    // 1. Ambil Spot Tickers melalui daftar mirror publik resmi Binance Spot
    if (spotSymbols.length > 0) {
      const cleanSpots = spotSymbols.map((s) => normalizeTicker(s));
      try {
        const encoded = encodeURIComponent(JSON.stringify(cleanSpots));
        const data = await fetchBinanceSpotJsonWithFallback<any[]>(
          `/api/v3/ticker/24hr?symbols=${encoded}`,
          {
            timeoutMs: this.timeoutMs,
            validate: (payload) => {
              if (!Array.isArray(payload)) {
                throw new Error('Format respon Binance Spot batch ticker bukan array');
              }
            },
          }
        );
        for (const item of data) {
          resultMap[item.symbol] = mapBinanceTickerPayload(item.symbol, item.symbol, item);
        }
      } catch (err) {
        spotError = err;
        console.warn('[BinanceAdapter] Gagal fetch batch spot tickers:', err);
      }
    }

    // 2. Ambil Perpetuals Tickers
    if (perpSymbols.length > 0) {
      try {
        const fRes = await universalFetch('https://fapi.binance.com/fapi/v1/ticker/24hr', {
          timeoutMs: this.timeoutMs,
        });
        if (!fRes.ok) {
          perpError = new Error(`Binance Futures Ticker HTTP ${fRes.status} ${fRes.statusText}`);
        } else {
          const fData = await fRes.json();
          const fMap = new Map<string, any>();
          for (const item of fData) {
            fMap.set(item.symbol, {
              price: parseFloat(item.lastPrice),
              change24h: parseFloat(item.priceChangePercent),
              high24h: parseFloat(item.highPrice),
              low24h: parseFloat(item.lowPrice),
              volume24h: parseFloat(item.volume),
            });
          }

          for (const pSym of perpSymbols) {
            const bare = normalizeTicker(pSym).replace(/\.P$/i, '');
            const match = fMap.get(bare);
            if (match) {
              resultMap[pSym] = {
                symbol: pSym,
                name: pSym,
                ...match,
              };
            }
          }
        }
      } catch (fErr) {
        perpError = fErr;
        console.warn('[BinanceAdapter] Gagal fetch batch futures tickers:', fErr);
      }
    }

    // Lempar error bila seluruh kueri Binance gagal sehingga MarketFeedService Guard mencatat status terganggu
    if (Object.keys(resultMap).length === 0 && (spotError || perpError)) {
      throw perpError || spotError;
    }

    return resultMap;
  }

  async fetchCandles(
    symbol: string,
    interval: string,
    limit = 500,
    range?: { from?: number; to?: number }
  ): Promise<Candle[]> {
    const trimmedSym = (symbol || '').trim();
    const normalized = normalizeTicker(trimmedSym);
    const isPerp = normalized.endsWith('.P') || trimmedSym.toUpperCase().includes('.P');
    const cleanSymbol = normalized.replace(/\.P$/i, '').replace(/\.P/gi, '');
    const exchangeInterval = toExchangeInterval(interval, 'binance');

    if (isSubMinuteTimeframe(exchangeInterval)) {
      return this.fetchSubMinuteCandles(cleanSymbol, isPerp, exchangeInterval, limit, range);
    }

    // Rust backend fetch_binance_klines hanya memanggil Spot (/api/v3/klines); kontrak .P langsung diarahkan ke fapi.binance.com
    if (this.isTauri() && !isPerp) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const data = await invoke<Candle[]>('fetch_candles', {
          symbol: cleanSymbol,
          interval: exchangeInterval,
          limit,
          providerId: 'binance',
        });
        if (data && data.length > 0) return data;
      } catch (err) {
        console.warn('[BinanceAdapter] Tauri fetch_candles gagal, fallback ke direct REST:', err);
      }
    }

    let raw: any[];
    if (isPerp) {
      const res = await universalFetch(
        `https://fapi.binance.com/fapi/v1/klines?symbol=${cleanSymbol}&interval=${exchangeInterval}&limit=${limit}`,
        { timeoutMs: this.timeoutMs }
      );
      if (!res.ok) {
        throw new Error(`Respon error dari Binance API: ${res.status} ${res.statusText}`);
      }
      raw = await res.json();
    } else {
      raw = await fetchBinanceSpotJsonWithFallback<any[]>(
        `/api/v3/klines?symbol=${cleanSymbol}&interval=${exchangeInterval}&limit=${limit}`,
        {
          timeoutMs: this.timeoutMs,
          validate: (data) => {
            if (!Array.isArray(data)) {
              throw new Error('Format respon Binance Spot bukan array klines');
            }
          },
        }
      );
    }

    return raw.map((item: any[]) => ({
      time: Number(item[0]),
      open: parseFloat(item[1]),
      high: parseFloat(item[2]),
      low: parseFloat(item[3]),
      close: parseFloat(item[4]),
      volume: parseFloat(item[5]),
    }));
  }

  /**
   * Mengambil data candle sub-menit (< 1m) tanpa menulis cache SQLite permanen:
   * - Spot 1s: langsung dari `/api/v3/klines?interval=1s` via mirror Spot resmi
   * - Spot 5s/15s/30s: resample dari klines `1s`
   * - Futures `.P`: agregasi dari `/fapi/v1/aggTrades`
   */
  private async fetchSubMinuteCandles(
    cleanSymbol: string,
    isPerp: boolean,
    exchangeInterval: string,
    limit: number,
    range?: { from?: number; to?: number }
  ): Promise<Candle[]> {
    const bucketMs = timeframeToMs(exchangeInterval);
    if (bucketMs <= 0) return [];
    const safeLimit = Math.max(1, Math.min(limit || 300, 1000));

    if (isPerp) {
      const params = new URLSearchParams({
        symbol: cleanSymbol,
        limit: '1000',
      });
      if (range?.to != null) {
        params.set('endTime', String(Math.floor(range.to)));
      }
      if (range?.from != null) {
        const end = range.to != null ? Math.floor(range.to) : Date.now();
        // Binance aggTrades membatasi rentang startTime..endTime maksimal 1 jam
        const clampedStart = Math.max(Math.floor(range.from), end - 3_600_000);
        params.set('startTime', String(clampedStart));
        if (range.to == null) {
          params.set('endTime', String(end));
        }
      }

      const res = await universalFetch(
        `https://fapi.binance.com/fapi/v1/aggTrades?${params.toString()}`,
        { timeoutMs: this.timeoutMs }
      );
      if (!res.ok) {
        throw new Error(`Respon error dari Binance Futures aggTrades: ${res.status} ${res.statusText}`);
      }
      const rawTrades = await res.json();
      if (!Array.isArray(rawTrades)) return [];

      const trades = rawTrades.map((t: any) => ({
        time: Number(t.T),
        price: parseFloat(t.p),
        quantity: parseFloat(t.q),
      }));
      const candles = aggregateTradesToCandles(trades, bucketMs);
      return candles.length > safeLimit ? candles.slice(-safeLimit) : candles;
    }

    // Spot: fetch kline 1s native lalu resample bila bucketMs > 1000
    const secRatio = Math.max(1, Math.round(bucketMs / 1000));
    const needed1s = Math.min(3000, safeLimit * secRatio + (secRatio > 1 ? secRatio : 0));
    const oneSecCandles: Candle[] = [];
    let cursorEndTime = range?.to != null ? Math.floor(range.to) : undefined;
    let remaining = needed1s;
    let pages = 0;

    while (remaining > 0 && pages < 3) {
      pages++;
      const chunkLimit = Math.min(1000, remaining);
      const params = new URLSearchParams({
        symbol: cleanSymbol,
        interval: '1s',
        limit: String(chunkLimit),
      });
      if (range?.from != null && pages === 1) {
        params.set('startTime', String(Math.floor(range.from)));
      }
      if (cursorEndTime != null) {
        params.set('endTime', String(cursorEndTime));
      }

      const raw = await fetchBinanceSpotJsonWithFallback<any[]>(
        `/api/v3/klines?${params.toString()}`,
        {
          timeoutMs: this.timeoutMs,
          validate: (data) => {
            if (!Array.isArray(data)) {
              throw new Error('Format respon Binance Spot 1s bukan array klines');
            }
          },
        }
      );

      if (!raw || raw.length === 0) break;

      const mapped: Candle[] = raw.map((item: any[]) => ({
        time: Number(item[0]),
        open: parseFloat(item[1]),
        high: parseFloat(item[2]),
        low: parseFloat(item[3]),
        close: parseFloat(item[4]),
        volume: parseFloat(item[5]),
      }));
      oneSecCandles.unshift(...mapped);
      remaining -= mapped.length;

      if (mapped.length < chunkLimit || range?.from != null) {
        break;
      }
      cursorEndTime = mapped[0].time - 1;
    }

    const result =
      bucketMs === 1000
        ? resampleCandlesToBucketMs(oneSecCandles, 1000)
        : resampleCandlesToBucketMs(oneSecCandles, bucketMs);

    return result.length > safeLimit ? result.slice(-safeLimit) : result;
  }

  async searchSymbols(
    query: string,
    filterType: 'all' | 'spot' | 'perp' = 'all'
  ): Promise<MarketSearchResult[]> {
    const q = query.trim().toUpperCase();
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
            provider: 'Binance Futures',
          });
        }
        if (filterType === 'all' || filterType === 'spot') {
          results.push({
            symbol: `${asset.base}USDT`,
            baseAsset: asset.base,
            quoteAsset: 'USDT',
            displayName: `${asset.name} Spot`,
            type: 'spot',
            provider: 'Binance Spot',
          });
        }
      }
    }

    if (q && !results.some((r) => r.symbol.startsWith(q))) {
      const parsed = parseAdaptiveSymbol(q);
      const isCryptoQuote = parsed.isQuoteExplicit && parsed.quoteAsset !== 'USDT' && parsed.quoteAsset !== 'USDC';
      if (isCryptoQuote) {
        // Venue Capability Guard: Pasangan kripto-ke-kripto (misal BTC, ETH quote) hanya tersedia di Spot, supresi sintesis Futures .P
        if (filterType === 'all' || filterType === 'spot') {
          results.unshift({
            symbol: `${parsed.baseAsset}${parsed.quoteAsset}`,
            baseAsset: parsed.baseAsset,
            quoteAsset: parsed.quoteAsset,
            displayName: `${parsed.baseAsset} / ${parsed.quoteAsset} Spot Pair`,
            type: 'spot',
            provider: 'Binance Spot',
          });
        }
      } else {
        const cleanBase = parsed.baseAsset || q.replace(/USDT$/i, '').replace(/\.P$/i, '');
        if (filterType === 'all' || filterType === 'perp') {
          results.unshift({
            symbol: `${cleanBase}USDT.P`,
            baseAsset: cleanBase,
            quoteAsset: 'USDT',
            displayName: `${cleanBase} Perpetual Contract`,
            type: 'perp',
            provider: 'Binance Futures',
          });
        }
        if (filterType === 'all' || filterType === 'spot') {
          results.unshift({
            symbol: `${cleanBase}USDT`,
            baseAsset: cleanBase,
            quoteAsset: 'USDT',
            displayName: `${cleanBase} Spot Pair`,
            type: 'spot',
            provider: 'Crypto Spot',
          });
        }
      }
    }

    return results.slice(0, 30);
  }
}
