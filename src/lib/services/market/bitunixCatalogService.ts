/**
 * BitunixCatalogService - Katalog Langsung Terpadu Bitunix (Futures + TradFi + Spot)
 * Mengambil pasangan perdagangan aktif secara paralel dari:
 * - Futures: https://fapi.bitunix.com/api/v1/futures/market/trading_pairs
 * - Spot:    https://openapi.bitunix.com/api/spot/v1/common/coin_pair/list
 * Dilengkapi cache stale-while-revalidate (TTL 15 menit), deduplikasi request in-flight,
 * klasifikasi TradFi vs Kripto, serta fallback offline ke VERIFIED_CRYPTO_ASSETS.
 */

import { universalFetch } from '../httpClient';
import { VERIFIED_CRYPTO_ASSETS } from './constants';

export interface BitunixCatalogItem {
  /** Simbol kanonik trawangan: 'XAUUSDT.P' (futures), 'BTCUSDC' atau 'BITUNIX:SPOT:BTCUSDT' (spot) */
  symbol: string;
  /** Simbol mentah API Bitunix: 'XAUUSDT' atau 'BTCUSDC' */
  exchangeSymbol: string;
  market: 'futures' | 'spot';
  assetClass: 'crypto' | 'tradfi';
  baseAsset: string;
  quoteAsset: string;
  displayName: string;
  pricePrecision: number;
  volumePrecision: number;
  maxLeverage?: number;
  tradeArea?: string;
}

const FUTURES_CATALOG_URL = 'https://fapi.bitunix.com/api/v1/futures/market/trading_pairs';
const SPOT_CATALOG_URL = 'https://openapi.bitunix.com/api/spot/v1/common/coin_pair/list';
const CATALOG_TTL_MS = 15 * 60 * 1000;
const CATALOG_TIMEOUT_MS = 6000;

const TRADFI_BASE_TOKENS = new Set([
  // Logam & komoditas
  'XAU', 'XAG', 'XPT', 'XPD', 'GOLD', 'SILVER', 'WTI', 'USOIL', 'UKOIL', 'BRENT', 'NATGAS', 'COPPER',
  // Saham AS & ETF populer pada perpetual TradFi Bitunix
  'NVDA', 'AAPL', 'TSLA', 'META', 'MSFT', 'AMZN', 'GOOGL', 'GOOG', 'NFLX', 'AMD', 'INTC',
  'QQQ', 'SPY', 'DIA', 'IWM', 'MSTR', 'COIN', 'PLTR', 'HOOD', 'BABA', 'TSM',
  // Forex & indeks utama
  'EURUSD', 'GBPUSD', 'USDJPY', 'USDCHF', 'AUDUSD', 'USDCAD', 'NZDUSD', 'DXY', 'NAS100', 'SPX500', 'US30',
]);

function parsePrecision(value: unknown, fallback: number): number {
  const n = typeof value === 'string' ? parseInt(value, 10) : Number(value);
  if (Number.isFinite(n) && n >= 0 && n <= 12) return Math.floor(n);
  return fallback;
}

function isTruthyOpenFlag(val: unknown): boolean {
  if (val === true || val === 1) return true;
  if (typeof val === 'string') {
    const clean = val.trim().toLowerCase();
    return clean === '1' || clean === 'true' || clean === 'open' || clean === 'yes';
  }
  return false;
}

/**
 * Mengklasifikasikan apakah sebuah pasangan Bitunix termasuk aset TradFi (logam, komoditas, saham/ETF, forex).
 */
export function classifyBitunixAssetClass(
  baseAsset: string,
  symbol: string,
  tradeArea?: string
): 'crypto' | 'tradfi' {
  const base = baseAsset.trim().toUpperCase();
  const sym = symbol.trim().toUpperCase();
  const area = (tradeArea || '').trim().toLowerCase();

  if (
    area.includes('tradfi') ||
    area.includes('stock') ||
    area.includes('equity') ||
    area.includes('metal') ||
    area.includes('commodity') ||
    area.includes('forex') ||
    area.includes('etf')
  ) {
    return 'tradfi';
  }

  if (TRADFI_BASE_TOKENS.has(base)) return 'tradfi';
  for (const token of TRADFI_BASE_TOKENS) {
    if (token.length >= 4 && sym.startsWith(token)) {
      return 'tradfi';
    }
  }
  return 'crypto';
}

function buildFallbackCatalog(): BitunixCatalogItem[] {
  return VERIFIED_CRYPTO_ASSETS.map((asset) => ({
    symbol: `${asset.base}USDT.P`,
    exchangeSymbol: `${asset.base}USDT`,
    market: 'futures',
    assetClass: 'crypto',
    baseAsset: asset.base,
    quoteAsset: 'USDT',
    displayName: `${asset.name} Perpetual`,
    pricePrecision: asset.base === 'BTC' || asset.base === 'ETH' ? 2 : 4,
    volumePrecision: 3,
  }));
}

/**
 * Mengurai payload `/api/v1/futures/market/trading_pairs` menjadi daftar BitunixCatalogItem.
 */
export function parseBitunixFuturesCatalog(json: any): BitunixCatalogItem[] {
  const rows = Array.isArray(json?.data) ? json.data : [];
  const items: BitunixCatalogItem[] = [];

  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const status = String(row.symbolStatus || row.status || 'OPEN').trim().toUpperCase();
    if (status === 'STOP' || status === 'CLOSED' || status === 'DELISTED' || status === 'HALT') {
      continue;
    }

    const exchangeSymbol = String(row.symbol || '').trim().toUpperCase();
    if (!exchangeSymbol) continue;

    const baseAsset = String(row.base || row.baseAsset || exchangeSymbol.replace(/(USDT|USDC|USD)$/, '')).trim().toUpperCase();
    const quoteAsset = String(row.quote || row.quoteAsset || (exchangeSymbol.endsWith('USDC') ? 'USDC' : 'USDT')).trim().toUpperCase();
    const tradeArea = typeof row.tradeArea === 'string' ? row.tradeArea : undefined;
    const assetClass = classifyBitunixAssetClass(baseAsset, exchangeSymbol, tradeArea);
    const maxLev = Number(row.maxLeverage);

    items.push({
      symbol: `${exchangeSymbol}.P`,
      exchangeSymbol,
      market: 'futures',
      assetClass,
      baseAsset,
      quoteAsset,
      displayName: assetClass === 'tradfi' ? `${baseAsset}/${quoteAsset} TradFi Perp` : `${baseAsset}/${quoteAsset} Perpetual`,
      pricePrecision: parsePrecision(row.quotePrecision, assetClass === 'tradfi' ? 2 : 4),
      volumePrecision: parsePrecision(row.basePrecision, 3),
      ...(Number.isFinite(maxLev) && maxLev > 0 ? { maxLeverage: maxLev } : {}),
      ...(tradeArea ? { tradeArea } : {}),
    });
  }

  return items;
}

/**
 * Mengurai payload `/api/spot/v1/common/coin_pair/list` menjadi daftar BitunixCatalogItem.
 */
export function parseBitunixSpotCatalog(json: any): BitunixCatalogItem[] {
  const rows = Array.isArray(json?.data) ? json.data : [];
  const items: BitunixCatalogItem[] = [];

  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    // Hormati flag isOpen & isShow bila disertakan API Bitunix Spot
    if (row.isOpen !== undefined && !isTruthyOpenFlag(row.isOpen)) continue;
    if (row.isShow !== undefined && !isTruthyOpenFlag(row.isShow)) continue;

    const baseAsset = String(row.base || row.baseCoin || '').trim().toUpperCase();
    const quoteAsset = String(row.quote || row.quoteCoin || '').trim().toUpperCase();
    const rawSym = String(row.symbol || `${baseAsset}${quoteAsset}`).trim().toUpperCase();
    if (!rawSym || !baseAsset || !quoteAsset) continue;

    const tradeArea = typeof row.tradeArea === 'string' ? row.tradeArea : undefined;
    const assetClass = classifyBitunixAssetClass(baseAsset, rawSym, tradeArea);

    // Spot USDT memakai prefix eksplisit `SPOT:` agar tidak bentrok dengan referensi legacy Futures tanpa `.P`
    const canonicalSymbol = quoteAsset === 'USDT' ? `BITUNIX:SPOT:${rawSym}` : rawSym;

    items.push({
      symbol: canonicalSymbol,
      exchangeSymbol: rawSym,
      market: 'spot',
      assetClass,
      baseAsset,
      quoteAsset,
      displayName: `${baseAsset}/${quoteAsset} Spot`,
      pricePrecision: parsePrecision(row.quotePrecision, quoteAsset === 'USDT' || quoteAsset === 'USDC' ? 2 : 6),
      volumePrecision: parsePrecision(row.basePrecision, 4),
      ...(tradeArea ? { tradeArea } : {}),
    });
  }

  return items;
}

export class BitunixCatalogService {
  private cache: BitunixCatalogItem[] = [];
  private bySymbol = new Map<string, BitunixCatalogItem>();
  private lastFetchedAt = 0;
  private inFlight: Promise<BitunixCatalogItem[]> | null = null;
  private now: () => number;

  constructor(options?: { now?: () => number }) {
    this.now = options?.now ?? (() => Date.now());
  }

  public clearCache(): void {
    this.cache = [];
    this.bySymbol.clear();
    this.lastFetchedAt = 0;
    this.inFlight = null;
  }

  private setCache(items: BitunixCatalogItem[]): void {
    this.cache = items;
    this.bySymbol.clear();
    for (const item of items) {
      this.bySymbol.set(item.symbol.toUpperCase(), item);
      // Simpan juga lookup exchangeSymbol bila belum terisi agar presisi mudah ditemukan
      if (!this.bySymbol.has(item.exchangeSymbol.toUpperCase())) {
        this.bySymbol.set(item.exchangeSymbol.toUpperCase(), item);
      }
    }
    this.lastFetchedAt = this.now();
  }

  public async fetchFuturesCatalog(): Promise<BitunixCatalogItem[]> {
    const res = await universalFetch(FUTURES_CATALOG_URL, { timeoutMs: CATALOG_TIMEOUT_MS });
    if (!res.ok) return [];
    const json = await res.json();
    return parseBitunixFuturesCatalog(json);
  }

  public async fetchSpotCatalog(): Promise<BitunixCatalogItem[]> {
    const res = await universalFetch(SPOT_CATALOG_URL, { timeoutMs: CATALOG_TIMEOUT_MS });
    if (!res.ok) return [];
    const json = await res.json();
    return parseBitunixSpotCatalog(json);
  }

  public async getCatalog(forceRefresh = false): Promise<BitunixCatalogItem[]> {
    const age = this.now() - this.lastFetchedAt;
    if (!forceRefresh && this.cache.length > 0 && age < CATALOG_TTL_MS) {
      return this.cache;
    }

    if (this.inFlight) {
      return this.cache.length > 0 && !forceRefresh ? this.cache : this.inFlight;
    }

    const fetchPromise = (async () => {
      const [futuresRes, spotRes] = await Promise.allSettled([
        this.fetchFuturesCatalog(),
        this.fetchSpotCatalog(),
      ]);

      const futures = futuresRes.status === 'fulfilled' ? futuresRes.value : [];
      const spot = spotRes.status === 'fulfilled' ? spotRes.value : [];
      const merged = [...futures, ...spot];

      if (merged.length > 0) {
        this.setCache(merged);
        return merged;
      }

      if (this.cache.length > 0) {
        return this.cache;
      }

      return buildFallbackCatalog();
    })().finally(() => {
      this.inFlight = null;
    });

    this.inFlight = fetchPromise;

    // Stale-while-revalidate: kembalikan cache lama segera sambil refresh berjalan di belakang
    if (!forceRefresh && this.cache.length > 0) {
      void fetchPromise;
      return this.cache;
    }

    return fetchPromise;
  }

  /**
   * Mengambil metadata katalog dari cache in-memory tanpa memicu request jaringan baru.
   */
  public findItemSync(symbol: string): BitunixCatalogItem | null {
    const key = symbol.trim().replace(/^bitunix:/i, '').replace(/[\s\/\-_]/g, '').toUpperCase();
    return this.bySymbol.get(key) ?? this.bySymbol.get(key.replace(/\.P$/i, '')) ?? null;
  }

  /**
   * Mencari simbol Bitunix Futures (termasuk TradFi) & Spot berdasarkan query dengan peringkat relevansi.
   */
  public async search(
    query: string,
    filterType: 'all' | 'spot' | 'perp' = 'all',
    limit = 40
  ): Promise<BitunixCatalogItem[]> {
    const catalog = await this.getCatalog();
    const qRaw = query.trim().toUpperCase().replace(/^BITUNIX:/, '');
    const qClean = qRaw.replace(/[\s\/\-_]/g, '');

    const filtered = catalog.filter((item) => {
      if (filterType === 'spot' && item.market !== 'spot') return false;
      if (filterType === 'perp' && item.market !== 'futures') return false;
      if (!qClean) return true;
      return (
        item.symbol.includes(qClean) ||
        item.exchangeSymbol.includes(qClean) ||
        item.baseAsset.includes(qClean) ||
        item.quoteAsset.includes(qClean) ||
        item.displayName.toUpperCase().includes(qRaw)
      );
    });

    const scoreItem = (item: BitunixCatalogItem): number => {
      if (!qClean) {
        if (item.baseAsset === 'BTC' && item.market === 'futures') return 100;
        if (item.baseAsset === 'ETH' && item.market === 'futures') return 95;
        if (item.baseAsset === 'SOL' && item.market === 'futures') return 90;
        if (item.baseAsset === 'XAU' && item.market === 'futures') return 85;
        return item.market === 'futures' ? 10 : 5;
      }
      if (item.symbol === qClean || item.exchangeSymbol === qClean) return 1000;
      if (item.baseAsset === qClean) return item.market === 'futures' ? 900 : 880;
      if (item.baseAsset.startsWith(qClean)) return item.market === 'futures' ? 750 : 720;
      if (item.exchangeSymbol.startsWith(qClean)) return 650;
      if (item.quoteAsset === qClean) return 500;
      return 200;
    };

    return filtered
      .sort((a, b) => scoreItem(b) - scoreItem(a) || a.symbol.localeCompare(b.symbol))
      .slice(0, limit);
  }
}

export const bitunixCatalogService = new BitunixCatalogService();
