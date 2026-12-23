import type { MarketSearchResult } from '../../types/market';
import type { IMarketFeedService, MarketProviderAdapter, SearchFilterType, SearchSymbolsOptions } from './types';
import {
  KNOWN_QUOTE_ASSETS,
  inferMt5QuoteAsset,
  normalizeProviderId,
  resolveInstrumentIdentity,
} from '../instrumentIdentity';
import {
  groupSearchResultsByAsset,
  type GroupedSearchAsset,
} from './symbolSearchGrouping';
import {
  MACRO_INDEX_CATALOG,
  isMacroIndexSymbol,
  resolveMacroIndexDescriptor,
} from '../macroIndexCatalog';
import { VERIFIED_CRYPTO_ASSETS } from './constants';
import { DUKASCOPY_INSTRUMENTS } from '../dukascopyProvider';
import { BITUNIX_CFD_CATALOG } from '../bitunixCfdCatalog';

/**
 * Daftar token populer tambahan untuk memastikan cakupan offline registry instan (< 10ms).
 * Termasuk koin berawalan 'RE' (RENDER, REEF, REQ, REN, REI) serta koin DeFi/L1 populer.
 */
export const EXTENDED_REGISTRY_ASSETS: Array<{ base: string; name: string }> = [
  ...VERIFIED_CRYPTO_ASSETS,
  { base: 'REEF', name: 'Reef' },
  { base: 'REQ', name: 'Request Network' },
  { base: 'REN', name: 'Ren' },
  { base: 'REI', name: 'Rei Network' },
  { base: 'RESOLV', name: 'Resolv' },
  { base: 'JUP', name: 'Jupiter' },
  { base: 'JTO', name: 'Jito' },
  { base: 'PYTH', name: 'Pyth Network' },
  { base: 'ONDO', name: 'Ondo Finance' },
  { base: 'ORDI', name: 'Ordinals' },
  { base: '1000SATS', name: 'SATS (Ordinals)' },
  { base: 'BLUR', name: 'Blur' },
  { base: 'STRK', name: 'Starknet' },
  { base: 'DYDX', name: 'dYdX' },
  { base: 'RUNE', name: 'THORChain' },
  { base: 'ICP', name: 'Internet Computer' },
  { base: 'FIL', name: 'Filecoin' },
  { base: 'AR', name: 'Arweave' },
  { base: 'STX', name: 'Stacks' },
  { base: 'LDO', name: 'Lido DAO' },
  { base: 'WLD', name: 'Worldcoin' },
  { base: 'TRUMP', name: 'Official Trump' },
  { base: 'HBAR', name: 'Hedera' },
  { base: 'VET', name: 'VeChain' },
  { base: 'CRV', name: 'Curve DAO' },
  { base: 'MKR', name: 'Maker' },
];

/**
 * Daftar pasangan Binance Spot berkuotasi BTC untuk fast lookup offline sub-10ms.
 */
export const POPULAR_BTC_PAIRS: Array<{ base: string; name: string }> = [
  { base: 'ETH', name: 'Ethereum' },
  { base: 'SOL', name: 'Solana' },
  { base: 'BNB', name: 'Binance Coin' },
  { base: 'XRP', name: 'Ripple' },
  { base: 'DOGE', name: 'Dogecoin' },
  { base: 'ADA', name: 'Cardano' },
  { base: 'AVAX', name: 'Avalanche' },
  { base: 'LINK', name: 'Chainlink' },
  { base: 'LTC', name: 'Litecoin' },
  { base: 'NEAR', name: 'NEAR Protocol' },
  { base: 'DOT', name: 'Polkadot' },
  { base: 'SUI', name: 'Sui Network' },
  { base: 'PEPE', name: 'Pepe' },
  { base: 'SHIB', name: 'Shiba Inu' },
  { base: 'RENDER', name: 'Render Token' },
  { base: 'FET', name: 'Artificial Superintelligence Alliance' },
  { base: 'TAO', name: 'Bittensor' },
  { base: 'INJ', name: 'Injective' },
  { base: 'ARB', name: 'Arbitrum' },
  { base: 'OP', name: 'Optimism' },
];

/**
 * Daftar instrumen multi-aset populer Yahoo Finance (Saham Indo IDX, Logam Mulia USD, Indeks AS)
 * untuk pencarian offline instan (< 10ms) dan pemetaan alias.
 */
export const POPULAR_YAHOO_ASSETS: Array<{
  symbol: string;
  name: string;
  base: string;
  quote: string;
  aliases: string[];
}> = [
  // Logam Mulia (Metals USD)
  { symbol: 'GC=F', name: 'Gold Futures (COMEX USD)', base: 'GC', quote: 'USD', aliases: ['XAUUSD', 'GOLD', 'EMAS', 'XAU'] },
  { symbol: 'SI=F', name: 'Silver Futures (COMEX USD)', base: 'SI', quote: 'USD', aliases: ['XAGUSD', 'SILVER', 'PERAK', 'XAG'] },
  // Indeks Saham AS & Global
  { symbol: '^IXIC', name: 'Nasdaq Composite Index', base: 'IXIC', quote: 'USD', aliases: ['NASDAQ', 'COMPOSITE', 'IXIC'] },
  { symbol: '^NDX', name: 'Nasdaq-100 Index', base: 'NDX', quote: 'USD', aliases: ['NASDAQ100', 'NDX100', 'NAS100', 'US100', 'NDX'] },
  { symbol: 'NQ=F', name: 'Nasdaq-100 Futures (CME)', base: 'NQ', quote: 'USD', aliases: ['NQ', 'NQ1!', 'NAS100', 'US100', 'NASDAQ100', 'NASDAQ'] },
  { symbol: 'QQQ', name: 'Invesco QQQ Trust (Nasdaq-100 ETF)', base: 'QQQ', quote: 'USD', aliases: ['QQQ', 'ETF'] },
  { symbol: '^GSPC', name: 'S&P 500 Index', base: 'GSPC', quote: 'USD', aliases: ['SPX', 'SP500', 'S&P500'] },
  { symbol: 'SPY', name: 'SPDR S&P 500 ETF Trust', base: 'SPY', quote: 'USD', aliases: ['SPY'] },
  // Saham Indonesia (IDX) & IHSG
  { symbol: '^JKSE', name: 'IHSG (Jakarta Composite Index)', base: 'JKSE', quote: 'IDR', aliases: ['IHSG', 'COMPOSITE'] },
  { symbol: '^JKLQ45', name: 'LQ45 Index (IDX)', base: 'JKLQ45', quote: 'IDR', aliases: ['LQ45', 'JKLQ45'] },
  { symbol: 'BBCA.JK', name: 'Bank Central Asia Tbk', base: 'BBCA', quote: 'IDR', aliases: ['BBCA', 'BCA'] },
  { symbol: 'BBRI.JK', name: 'Bank Rakyat Indonesia (Persero) Tbk', base: 'BBRI', quote: 'IDR', aliases: ['BBRI', 'BRI'] },
  { symbol: 'BMRI.JK', name: 'Bank Mandiri (Persero) Tbk', base: 'BMRI', quote: 'IDR', aliases: ['BMRI', 'MANDIRI'] },
  { symbol: 'BBNI.JK', name: 'Bank Negara Indonesia (Persero) Tbk', base: 'BBNI', quote: 'IDR', aliases: ['BBNI', 'BNI'] },
  { symbol: 'TLKM.JK', name: 'Telkom Indonesia (Persero) Tbk', base: 'TLKM', quote: 'IDR', aliases: ['TLKM', 'TELKOM'] },
  { symbol: 'ASII.JK', name: 'Astra International Tbk', base: 'ASII', quote: 'IDR', aliases: ['ASII', 'ASTRA'] },
  { symbol: 'GOTO.JK', name: 'GoTo Gojek Tokopedia Tbk', base: 'GOTO', quote: 'IDR', aliases: ['GOTO'] },
  { symbol: 'ICBP.JK', name: 'Indofood CBP Sukses Makmur Tbk', base: 'ICBP', quote: 'IDR', aliases: ['ICBP'] },
  { symbol: 'UNVR.JK', name: 'Unilever Indonesia Tbk', base: 'UNVR', quote: 'IDR', aliases: ['UNVR'] },
  { symbol: 'ADRO.JK', name: 'Alamtri Resources Indonesia Tbk (Adaro)', base: 'ADRO', quote: 'IDR', aliases: ['ADRO', 'ADARO'] },
  { symbol: 'AMMN.JK', name: 'Amman Mineral Internasional Tbk', base: 'AMMN', quote: 'IDR', aliases: ['AMMN', 'AMMAN'] },
  { symbol: 'BREN.JK', name: 'Barito Renewables Energy Tbk', base: 'BREN', quote: 'IDR', aliases: ['BREN'] },
  { symbol: 'BRPT.JK', name: 'Barito Pacific Tbk', base: 'BRPT', quote: 'IDR', aliases: ['BRPT'] },
  { symbol: 'ANTM.JK', name: 'Aneka Tambang Tbk', base: 'ANTM', quote: 'IDR', aliases: ['ANTM', 'ANTAM'] },
];

/**
 * Representasi pasangan simbol hasil parsing adaptif.
 */
export interface ParsedSymbolPair {
  baseAsset: string;
  quoteAsset: string;
  cleanSymbol: string;
  isQuoteExplicit: boolean;
  isPerp: boolean;
}

export { KNOWN_QUOTE_ASSETS };

/**
 * Adaptive Quote Parser: Memecah query menjadi base & quote asset secara cerdas.
 * Wrapper tipis di atas single seam `resolveInstrumentIdentity`.
 */
export function parseAdaptiveSymbol(raw: string, activeVenue?: string): ParsedSymbolPair {
  const ident = resolveInstrumentIdentity(raw, activeVenue ? { activeVenue } : undefined);
  if (!ident.symbol || ident.isSectionToken) {
    return { baseAsset: '', quoteAsset: 'USDT', cleanSymbol: '', isQuoteExplicit: false, isPerp: false };
  }

  return {
    baseAsset: ident.base,
    quoteAsset: ident.quote,
    cleanSymbol: ident.searchCleanSymbol,
    isQuoteExplicit: ident.isQuoteExplicit,
    isPerp: ident.isPerp,
  };
}

/**
 * Pasangan Indodax bawaan untuk fast IDR offline lookup.
 */
export const POPULAR_INDODAX_PAIRS: Array<{ base: string; quote: string; name: string }> = [
  { base: 'BTC', quote: 'IDR', name: 'Bitcoin Rupiah' },
  { base: 'ETH', quote: 'IDR', name: 'Ethereum Rupiah' },
  { base: 'USDT', quote: 'IDR', name: 'Tether Rupiah' },
  { base: 'SOL', quote: 'IDR', name: 'Solana Rupiah' },
  { base: 'DOGE', quote: 'IDR', name: 'Dogecoin Rupiah' },
  { base: 'XRP', quote: 'IDR', name: 'Ripple Rupiah' },
  { base: 'ADA', quote: 'IDR', name: 'Cardano Rupiah' },
  { base: 'RENDER', quote: 'IDR', name: 'Render Token Rupiah' },
  { base: 'PEPE', quote: 'IDR', name: 'Pepe Rupiah' },
  { base: 'SHIB', quote: 'IDR', name: 'Shiba Inu Rupiah' },
  { base: 'BNB', quote: 'IDR', name: 'Binance Coin Rupiah' },
  { base: 'SUI', quote: 'IDR', name: 'Sui Rupiah' },
  { base: 'NEAR', quote: 'IDR', name: 'NEAR Protocol Rupiah' },
  { base: 'AVAX', quote: 'IDR', name: 'Avalanche Rupiah' },
  { base: 'MATIC', quote: 'IDR', name: 'Polygon Rupiah' },
  { base: 'LINK', quote: 'IDR', name: 'Chainlink Rupiah' },
];

/**
 * Menghitung skor kecocokan multi-tier untuk item hasil pencarian.
 *
 * Tiering Rule:
 * - Exact Match (Base/Ticker persis sama dengan Query) : Score 120
 * - Tier 1: Simbol / BaseAsset berawalan query        : Score 80 - 100
 * - Tier 2: Nama proyek berawalan query               : Score 60 - 75
 * - Tier 3: Kata dalam nama proyek berawalan query    : Score 50 - 59
 * - Tier 4: Substring match dalam ticker atau nama    : Score 20 - 45
 * - Tidak cocok sama sekali                           : Score 0
 */
export function calculateSearchScore(rawQuery: string, item: MarketSearchResult): number {
  const q = rawQuery.trim().toUpperCase().replace(/[\/\-_]/g, '');
  if (!q) return 50;

  const sym = (item.symbol || '').toUpperCase().replace(/[\/\-_]/g, '');
  const base = (item.baseAsset || '').toUpperCase();
  const name = (item.displayName || '').toUpperCase();

  // 1. Exact Match: BaseAsset atau Simbol persis sama
  if (base === q || sym === q) {
    return 120;
  }
  if (sym === `${q}USDT` || sym === `${q}USDT.P` || sym === `${q}IDR` || sym === `${q}BTC` || sym === `${q}.JK`) {
    return 115;
  }

  // 1b. Symbol Aliasing Engine Match (misal: XAUUSD, GOLD -> GC=F; NASDAQ -> ^IXIC; TOTAL1 -> TOTAL)
  const macroAliasTarget = resolveMacroIndexDescriptor(rawQuery);
  if (macroAliasTarget && item.provider === 'Macro Index' && sym === macroAliasTarget.symbol) {
    return sym === q ? 120 : 119;
  }

  const aliasMatch = POPULAR_YAHOO_ASSETS.find((y) => y.symbol.toUpperCase().replace(/[\/\-_]/g, '') === sym);
  if (aliasMatch && aliasMatch.aliases.some((a) => a.toUpperCase() === q)) {
    return 118; // Hampir setara exact match
  }

  const dukascopyAliasMatch =
    item.provider.toLowerCase().includes('dukascopy')
      ? DUKASCOPY_INSTRUMENTS.find((d) => d.symbol === sym)
      : undefined;
  if (dukascopyAliasMatch && dukascopyAliasMatch.aliases.some((a) => a.toUpperCase() === q)) {
    return 119; // Prioritaskan spot XAUUSD/XAGUSD sejajar berdampingan dengan futures Yahoo
  }

  const bitunixCfdAliasMatch =
    normalizeProviderId(item.provider) === 'bitunix-cfd'
      ? BITUNIX_CFD_CATALOG.find((d) => d.symbol === sym)
      : undefined;
  if (
    bitunixCfdAliasMatch &&
    bitunixCfdAliasMatch.aliases.some((a) => a.replace(/[\/\s\-_]/g, '').toUpperCase() === q)
  ) {
    return 119;
  }

  // 2. Tier 1: Prefix Match pada BaseAsset atau Ticker
  if (base.startsWith(q)) {
    // Beri penalti kecil sebanding dengan selisih panjang agar koin yang lebih ringkas berada di atas,
    // serta offset ringan bagi prefix non-exact .JK agar koin kripto populer (mis. RENDER pada query "RE") tidak tergeser oleh ribuan ticker IDX.
    const lengthDelta = Math.max(0, base.length - q.length);
    const idxPrefixOffset = sym.endsWith('.JK') ? 5 : 0;
    return Math.max(80, 100 - lengthDelta * 2 - idxPrefixOffset);
  }
  if (sym.startsWith(q)) {
    const lengthDelta = Math.max(0, sym.length - q.length);
    return Math.max(80, 95 - lengthDelta * 2);
  }

  // 3. Tier 2: Prefix Match pada Display Name
  if (name.startsWith(q)) {
    return 70;
  }

  // 4. Tier 3: Word-boundary match pada Display Name (misal kata kedua berawalan Q)
  const words = name.split(/\s+/);
  if (words.some((w) => w.startsWith(q))) {
    return 60;
  }

  // 5. Tier 4: Substring Containment (kategori terendah)
  if (base.includes(q)) {
    return 45;
  }
  if (sym.includes(q)) {
    return 35;
  }
  if (name.includes(q)) {
    return 25;
  }

  return 0;
}

/**
 * Mengurutkan hasil pencarian berdasarkan skor multi-tier secara menurun.
 */
export function rankSearchResults(
  query: string,
  items: MarketSearchResult[]
): MarketSearchResult[] {
  const scored = items.map((item) => ({
    item,
    score: calculateSearchScore(query, item),
  }));

  // Filter hanya item yang relevan jika query tidak kosong
  const q = query.trim();
  const filtered = q ? scored.filter((s) => s.score > 0) : scored;

  filtered.sort((a, b) => {
    // 1. Urutkan berdasarkan skor tertinggi
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    // Dahulukan USDT jika query tidak menspesifikasikan kuotasi khusus
    if (a.item.quoteAsset !== b.item.quoteAsset) {
      if (a.item.quoteAsset === 'USDT') return -1;
      if (b.item.quoteAsset === 'USDT') return 1;
    }
    // 2. Jika skor sama, dahulukan simbol yang lebih pendek
    if (a.item.symbol.length !== b.item.symbol.length) {
      return a.item.symbol.length - b.item.symbol.length;
    }
    // 3. Jika masih sama, urutkan alfabetis
    return a.item.symbol.localeCompare(b.item.symbol);
  });

  return filtered.map((s) => s.item);
}

/**
 * Menghasilkan unique key stabil untuk Svelte each block pada item hasil pencarian simbol.
 * Menghindari error `each_key_duplicate` saat beberapa bursa menyediakan simbol yang sama.
 */
export function getSearchResultKey(item: MarketSearchResult): string {
  return `${item.provider || 'unknown'}:${item.symbol}:${item.type || 'spot'}`;
}

/**
 * Mesin Pencarian Simbol Terpadu (Omni-Search Engine).
 * Menggabungkan registry in-memory cepat (< 10ms), agregasi multi-bursa, dan online fallback.
 */
export class SymbolSearchEngine {
  private adapters = new Map<string, MarketProviderAdapter>();
  private localRegistry: MarketSearchResult[] = [];
  private idxCatalogEntries: MarketSearchResult[] = [];
  private idxCatalogLoaded = false;
  private idxCatalogLoadPromise: Promise<void> | null = null;

  constructor() {
    this.initLocalRegistry();
  }

  /**
   * Mengecek apakah katalog lengkap emiten IDX (~900+ .JK) sudah dimuat ke memori.
   */
  public isIdxCatalogLoaded(): boolean {
    return this.idxCatalogLoaded;
  }

  /**
   * Memuat dan mengindeks katalog lengkap emiten IDX secara lazy (on-demand) satu kali saja
   * agar startup aplikasi tetap ringan sesuai ADR-0003.
   */
  public async ensureIdxCatalogLoaded(): Promise<void> {
    if (this.idxCatalogLoaded) return;
    if (this.idxCatalogLoadPromise) {
      return this.idxCatalogLoadPromise;
    }

    this.idxCatalogLoadPromise = (async () => {
      try {
        const mod = await import('../../data/idxCatalog');
        const existingYahooSymbols = new Set(
          POPULAR_YAHOO_ASSETS.map((item) => item.symbol.toUpperCase())
        );
        const entries: MarketSearchResult[] = [];

        for (const [sym, name] of mod.IDX_INDEX_TUPLES) {
          const upperSym = sym.toUpperCase();
          if (existingYahooSymbols.has(upperSym)) continue;
          entries.push({
            symbol: upperSym,
            baseAsset: upperSym.replace(/^\^/, ''),
            quoteAsset: 'IDR',
            displayName: name,
            type: 'spot',
            provider: 'Yahoo Finance',
          });
        }

        for (const [ticker, name] of mod.IDX_STOCK_TUPLES) {
          const upperTicker = ticker.toUpperCase();
          const yahooSym = `${upperTicker}.JK`;
          if (existingYahooSymbols.has(yahooSym)) continue;
          entries.push({
            symbol: yahooSym,
            baseAsset: upperTicker,
            quoteAsset: 'IDR',
            displayName: name,
            type: 'spot',
            provider: 'Yahoo Finance',
          });
        }

        this.idxCatalogEntries = entries;
        this.idxCatalogLoaded = true;
      } finally {
        this.idxCatalogLoadPromise = null;
      }
    })();

    return this.idxCatalogLoadPromise;
  }

  /**
   * Menginisialisasi registry lokal in-memory untuk sub-10ms lookup offline-first.
   */
  private initLocalRegistry(): void {
    const list: MarketSearchResult[] = [];

    // Pasangan Binance Spot & Futures dari aset terverifikasi & extended
    for (const asset of EXTENDED_REGISTRY_ASSETS) {
      list.push({
        symbol: `${asset.base}USDT.P`,
        baseAsset: asset.base,
        quoteAsset: 'USDT',
        displayName: `${asset.name} Perpetual`,
        type: 'perp',
        provider: 'Binance Futures',
      });
      list.push({
        symbol: `${asset.base}USDT`,
        baseAsset: asset.base,
        quoteAsset: 'USDT',
        displayName: `${asset.name} Spot`,
        type: 'spot',
        provider: 'Binance Spot',
      });
    }

    // Pasangan Indodax IDR
    for (const pair of POPULAR_INDODAX_PAIRS) {
      list.push({
        symbol: `${pair.base}${pair.quote}`,
        baseAsset: pair.base,
        quoteAsset: pair.quote,
        displayName: `${pair.name} Spot`,
        type: 'spot',
        provider: 'Indodax Spot',
      });
    }

    // Pasangan Binance Spot berkuotasi BTC (Venue Capability Guard: spot only, tanpa perp .P)
    for (const pair of POPULAR_BTC_PAIRS) {
      list.push({
        symbol: `${pair.base}BTC`,
        baseAsset: pair.base,
        quoteAsset: 'BTC',
        displayName: `${pair.name} / Bitcoin`,
        type: 'spot',
        provider: 'Binance Spot',
      });
    }

    // Instrumen Yahoo Finance (Saham Indo, Logam Mulia USD, Indeks AS)
    for (const item of POPULAR_YAHOO_ASSETS) {
      list.push({
        symbol: item.symbol,
        baseAsset: item.base,
        quoteAsset: item.quote,
        displayName: item.name,
        type: 'spot',
        provider: 'Yahoo Finance',
      });
    }

    // Instrumen Forex & Spot Metals Dukascopy (gratis tanpa API key)
    for (const item of DUKASCOPY_INSTRUMENTS) {
      list.push({
        symbol: item.symbol,
        baseAsset: item.base,
        quoteAsset: item.quote,
        displayName: item.displayName,
        type: 'spot',
        provider: 'Dukascopy Bank',
      });
    }

    // Indeks makro kripto sintetis (non-tradable, aktif hanya saat grafik dibuka)
    for (const macro of MACRO_INDEX_CATALOG) {
      list.push({
        symbol: macro.symbol,
        baseAsset: macro.symbol,
        quoteAsset: macro.quoteUnit,
        displayName: macro.displayName,
        type: 'index',
        provider: 'Macro Index',
      });
    }

    this.localRegistry = list;
  }

  public registerAdapter(adapter: MarketProviderAdapter): void {
    this.adapters.set(adapter.id, adapter);
  }

  /**
   * Pencarian langsung pada cache memori lokal.
   * Sangat cepat (< 10ms) dan tidak memerlukan koneksi jaringan eksternal.
   */
  public searchLocal(
    query: string,
    options?: SearchSymbolsOptions | SearchFilterType
  ): MarketSearchResult[] {
    let filterType: SearchFilterType = 'all';
    let exchange = 'all';
    let quoteAsset = 'all';

    if (options === 'all' || options === 'spot' || options === 'perp' || options === 'index') {
      filterType = options;
    } else if (options && typeof options === 'object') {
      if (options.filterType) filterType = options.filterType;
      if (options.exchange) exchange = options.exchange;
      if (options.quoteAsset) quoteAsset = options.quoteAsset;
    }

    const q = query.trim().toUpperCase().replace(/[\/\-_]/g, '');

    const includeIdxEntries =
      this.idxCatalogLoaded &&
      (filterType === 'all' || filterType === 'spot') &&
      (exchange === 'all' || exchange === 'yahoo') &&
      (quoteAsset === 'all' || quoteAsset.toUpperCase() === 'IDR');

    const candidatePool = includeIdxEntries
      ? [...this.localRegistry, ...this.idxCatalogEntries]
      : this.localRegistry;

    let filtered = candidatePool.filter((item) => {
      if (filterType !== 'all' && item.type !== filterType) return false;
      if (quoteAsset !== 'all' && (item.quoteAsset || '').toUpperCase() !== quoteAsset.toUpperCase()) {
        return false;
      }
      if (exchange !== 'all') {
        const prov = item.provider.toLowerCase();
        if (!prov.includes(exchange.toLowerCase())) {
          return false;
        }
      }
      return true;
    });

    const ranked = rankSearchResults(q, filtered);
    const finalResults: MarketSearchResult[] = [];
    const seen = new Set<string>();
    for (const item of ranked) {
      const k = getSearchResultKey(item);
      if (!seen.has(k)) {
        seen.add(k);
        finalResults.push(item);
      }
    }
    return finalResults;
  }

  /**
   * Pencarian agregat lengkap melintasi seluruh adapter bursa dengan online fallback sintetis.
   */
  public async search(
    query: string,
    options?: SearchSymbolsOptions | SearchFilterType
  ): Promise<MarketSearchResult[]> {
    let filterType: SearchFilterType = 'all';
    let exchange = 'all';
    let quoteAsset = 'all';

    if (options === 'all' || options === 'spot' || options === 'perp' || options === 'index') {
      filterType = options;
    } else if (options && typeof options === 'object') {
      if (options.filterType) filterType = options.filterType;
      if (options.exchange) exchange = options.exchange;
      if (options.quoteAsset) quoteAsset = options.quoteAsset;
    }

    // Normalisasi dan parsing adaptif query via single seam InstrumentIdentity
    const trimmedQuery = query.trim();
    const hasPrefix = trimmedQuery.includes(':') && trimmedQuery.indexOf(':') > 0;
    const identQuery = resolveInstrumentIdentity(
      trimmedQuery,
      exchange !== 'all' ? { activeVenue: exchange } : undefined
    );
    const hasMt5Prefix = hasPrefix && identQuery.providerId === 'mt5';
    if (
      hasPrefix &&
      exchange === 'all' &&
      identQuery.providerId &&
      ['binance', 'bitunix', 'bitunix-cfd', 'bybit', 'indodax', 'hyperliquid', 'coinbase', 'yahoo', 'dukascopy', 'mt5'].includes(identQuery.providerId)
    ) {
      exchange = identQuery.providerId;
    }
    const rawQ = hasPrefix ? identQuery.symbol || trimmedQuery : trimmedQuery;
    let effectiveQuery =
      hasMt5Prefix || exchange === 'mt5'
        ? rawQ
        : identQuery.isQuoteExplicit
          ? identQuery.searchCleanSymbol
          : rawQ;
    if (!hasMt5Prefix && exchange !== 'mt5' && identQuery.isQuoteExplicit && quoteAsset === 'all') {
      const qUpper = identQuery.quote.toUpperCase();
      if (['IDR', 'USDT', 'BTC', 'USDC'].includes(qUpper)) {
        quoteAsset = qUpper as any;
      }
    }

    const cleanQ = effectiveQuery.trim().toUpperCase().replace(/[\/\-_]/g, '');

    // Muat katalog IDX secara on-demand hanya jika pencarian berpotensi menyasar emiten IDX / Yahoo
    const shouldLoadIdx =
      !this.idxCatalogLoaded &&
      filterType !== 'perp' &&
      (exchange === 'yahoo' ||
        quoteAsset.toUpperCase() === 'IDR' ||
        (exchange === 'all' &&
          (quoteAsset === 'all' || quoteAsset.toUpperCase() === 'IDR') &&
          (cleanQ.length > 0 || rawQ.toUpperCase().includes('.JK'))));
    if (shouldLoadIdx) {
      await this.ensureIdxCatalogLoaded();
    }

    // Kumpulkan hasil lokal terlebih dahulu
    const localMatches = this.searchLocal(effectiveQuery, { filterType, exchange: exchange as any, quoteAsset: quoteAsset as any });

    // Tentukan adapter bursa target
    let targetAdapters: MarketProviderAdapter[] = [];
    if (exchange !== 'all') {
      const ad = this.adapters.get(exchange);
      if (ad) targetAdapters.push(ad);
    } else {
      targetAdapters = Array.from(this.adapters.values());
    }

    // Jalankan adapter search secara paralel
    const promises = targetAdapters.map(async (ad) => {
      try {
        return await ad.searchSymbols(effectiveQuery, filterType);
      } catch (err) {
        console.warn(`[SymbolSearchEngine] Error adapter ${ad.id}:`, err);
        return [];
      }
    });

    const adapterLists = await Promise.all(promises);

    // Gabungkan seluruh hasil
    const combined: MarketSearchResult[] = [...localMatches];
    for (const list of adapterLists) {
      combined.push(...list);
    }

    // Filter berdasarkan quoteAsset jika ditentukan
    const filteredByQuote = combined.filter((item) => {
      if (quoteAsset !== 'all') {
        if ((item.quoteAsset || '').toUpperCase() !== quoteAsset.toUpperCase()) {
          return false;
        }
      }
      return true;
    });

    // Deduplikasi awal berdasarkan symbol + provider
    const deduplicated: MarketSearchResult[] = [];
    const seen = new Set<string>();
    for (const item of filteredByQuote) {
      const key = `${item.symbol}_${item.provider}`;
      if (!seen.has(key)) {
        seen.add(key);
        deduplicated.push(item);
      }
    }

    // Fallback sintetis untuk kueri eksplisit MT5:<Symbol> (mis. MT5:XAUUSDm) bila belum ada di cache MarketWatch
    if (
      (hasMt5Prefix || exchange === 'mt5') &&
      rawQ.length >= 2 &&
      (filterType === 'all' || filterType === 'spot') &&
      !deduplicated.some((r) => r.provider === 'MetaTrader 5' && r.symbol.toLowerCase() === rawQ.toLowerCase())
    ) {
      deduplicated.unshift({
        symbol: rawQ,
        baseAsset: rawQ,
        quoteAsset: inferMt5QuoteAsset(rawQ),
        displayName: `${rawQ} (MT5 Local Symbol)`,
        type: 'spot',
        provider: 'MetaTrader 5',
      });
    }

    // Dynamic Online Fallback jika query memiliki isi dan belum ada hasil yang cocok persis
    if (
      cleanQ &&
      exchange !== 'mt5' &&
      exchange !== 'macro' &&
      !isMacroIndexSymbol(cleanQ) &&
      !deduplicated.some((r) => r.baseAsset === cleanQ || r.symbol === cleanQ || r.symbol === identQuery.searchCleanSymbol)
    ) {
      const isBinanceAllowed = exchange === 'all' || exchange === 'binance';
      const isBitunixAllowed = exchange === 'all' || exchange === 'bitunix';
      const isBybitAllowed = exchange === 'bybit';
      const isIndodaxAllowed = exchange === 'all' || exchange === 'indodax';
      const isYahooAllowed = exchange === 'all' || exchange === 'yahoo';
      const isExplicitIdxQuery = identQuery.searchCleanSymbol.endsWith('.JK');

      if (identQuery.isQuoteExplicit) {
        // Kuotasi eksplisit (misal ETHBTC, BTCIDR, SOLUSDT, BBTN.JK, dsb.)
        if (isExplicitIdxQuery) {
          // Fallback sintetis untuk ticker emiten IDX 4 huruf yang belum masuk katalog (mis. IPO baru)
          if (isYahooAllowed && (filterType === 'all' || filterType === 'spot') && /^[A-Z]{4}$/.test(identQuery.base)) {
            deduplicated.unshift({
              symbol: `${identQuery.base}.JK`,
              baseAsset: identQuery.base,
              quoteAsset: 'IDR',
              displayName: `${identQuery.base} (IDX Saham)`,
              type: 'spot',
              provider: 'Yahoo Finance',
            });
          }
        } else if (identQuery.quote === 'BTC' && (isBinanceAllowed || isBybitAllowed)) {
          // Venue Capability Guard: Hanya Spot untuk kuotasi BTC (tidak ada futures .P)
          if (filterType === 'all' || filterType === 'spot') {
            if (isBybitAllowed) {
              deduplicated.unshift({
                symbol: `${identQuery.base}BTC`,
                baseAsset: identQuery.base,
                quoteAsset: 'BTC',
                displayName: `${identQuery.base} / Bitcoin Spot`,
                type: 'spot',
                provider: 'Bybit Spot',
              });
            }
            if (isBinanceAllowed) {
              deduplicated.unshift({
                symbol: `${identQuery.base}BTC`,
                baseAsset: identQuery.base,
                quoteAsset: 'BTC',
                displayName: `${identQuery.base} / Bitcoin Spot`,
                type: 'spot',
                provider: 'Binance Spot',
              });
            }
          }
        } else if (identQuery.quote === 'IDR' && isIndodaxAllowed) {
          if (filterType === 'all' || filterType === 'spot') {
            deduplicated.unshift({
              symbol: `${identQuery.base}IDR`,
              baseAsset: identQuery.base,
              quoteAsset: 'IDR',
              displayName: `${identQuery.base}/IDR Spot Pair`,
              type: 'spot',
              provider: 'Indodax Spot',
            });
          }
        } else if (
          (identQuery.quote === 'USDT' || identQuery.quote === 'USDC') &&
          (isBinanceAllowed || isBitunixAllowed || isBybitAllowed)
        ) {
          if (isBitunixAllowed && identQuery.quote === 'USDC' && (filterType === 'all' || filterType === 'spot')) {
            deduplicated.unshift({
              symbol: `${identQuery.base}USDC`,
              baseAsset: identQuery.base,
              quoteAsset: 'USDC',
              displayName: `${identQuery.base}/USDC Spot Pair`,
              type: 'spot',
              provider: 'Bitunix Spot',
            });
          }
          if (isBybitAllowed && identQuery.quote === 'USDT' && (filterType === 'all' || filterType === 'perp')) {
            deduplicated.unshift({
              symbol: `${identQuery.base}USDT.P`,
              baseAsset: identQuery.base,
              quoteAsset: 'USDT',
              displayName: `${identQuery.base} Perpetual Contract`,
              type: 'perp',
              provider: 'Bybit Perpetual',
            });
          }
          if (isBybitAllowed && !identQuery.isPerp && (filterType === 'all' || filterType === 'spot')) {
            deduplicated.unshift({
              symbol: `${identQuery.base}USDT`,
              baseAsset: identQuery.base,
              quoteAsset: 'USDT',
              displayName: `${identQuery.base} Spot Pair`,
              type: 'spot',
              provider: 'Bybit Spot',
            });
          }
          if (isBitunixAllowed && identQuery.quote === 'USDT' && (filterType === 'all' || filterType === 'perp')) {
            deduplicated.unshift({
              symbol: `${identQuery.base}USDT.P`,
              baseAsset: identQuery.base,
              quoteAsset: 'USDT',
              displayName: `${identQuery.base} Perpetual Contract`,
              type: 'perp',
              provider: 'Bitunix Futures',
            });
          }
          if (isBitunixAllowed && identQuery.quote === 'USDT' && !identQuery.isPerp && (filterType === 'all' || filterType === 'spot')) {
            deduplicated.unshift({
              symbol: `BITUNIX:SPOT:${identQuery.base}USDT`,
              baseAsset: identQuery.base,
              quoteAsset: 'USDT',
              displayName: `${identQuery.base}/USDT Spot Pair`,
              type: 'spot',
              provider: 'Bitunix Spot',
            });
          }
          if (isBinanceAllowed && identQuery.quote === 'USDT' && (filterType === 'all' || filterType === 'perp')) {
            deduplicated.unshift({
              symbol: `${identQuery.base}USDT.P`,
              baseAsset: identQuery.base,
              quoteAsset: 'USDT',
              displayName: `${identQuery.base} Perpetual Contract`,
              type: 'perp',
              provider: 'Binance Futures',
            });
          }
          if (isBinanceAllowed && identQuery.quote === 'USDT' && (filterType === 'all' || filterType === 'spot')) {
            deduplicated.unshift({
              symbol: `${identQuery.base}USDT`,
              baseAsset: identQuery.base,
              quoteAsset: 'USDT',
              displayName: `${identQuery.base} Spot Pair`,
              type: 'spot',
              provider: 'Binance Spot',
            });
          }
        }
      } else {
        // Kuotasi implisit / koin tunggal (misal 'SOL') -> fallback USDT & IDR
        const cleanBase = identQuery.base;
        const hasExplicitExchangePrefix = query.includes(':');
        const insertFallback = (item: MarketSearchResult) => {
          if (hasExplicitExchangePrefix || deduplicated.length === 0) {
            deduplicated.unshift(item);
          } else {
            deduplicated.push(item);
          }
        };
        if (cleanBase.length >= 2) {
          if (isBybitAllowed && (quoteAsset === 'all' || quoteAsset === 'USDT')) {
            if (filterType === 'all' || filterType === 'perp') {
              insertFallback({
                symbol: `${cleanBase}USDT.P`,
                baseAsset: cleanBase,
                quoteAsset: 'USDT',
                displayName: `${cleanBase} Perpetual Contract`,
                type: 'perp',
                provider: 'Bybit Perpetual',
              });
            }
            if (filterType === 'all' || filterType === 'spot') {
              insertFallback({
                symbol: `${cleanBase}USDT`,
                baseAsset: cleanBase,
                quoteAsset: 'USDT',
                displayName: `${cleanBase} Spot Pair`,
                type: 'spot',
                provider: 'Bybit Spot',
              });
            }
          }
          if (
            isBitunixAllowed &&
            (hasExplicitExchangePrefix || deduplicated.length === 0) &&
            (quoteAsset === 'all' || quoteAsset === 'USDT')
          ) {
            if (filterType === 'all' || filterType === 'perp') {
              insertFallback({
                symbol: `${cleanBase}USDT.P`,
                baseAsset: cleanBase,
                quoteAsset: 'USDT',
                displayName: `${cleanBase} Perpetual Contract`,
                type: 'perp',
                provider: 'Bitunix Futures',
              });
            }
          }
          if (isBinanceAllowed && (quoteAsset === 'all' || quoteAsset === 'USDT')) {
            if (filterType === 'all' || filterType === 'perp') {
              insertFallback({
                symbol: `${cleanBase}USDT.P`,
                baseAsset: cleanBase,
                quoteAsset: 'USDT',
                displayName: `${cleanBase} Perpetual Contract`,
                type: 'perp',
                provider: 'Binance Futures',
              });
            }
            if (filterType === 'all' || filterType === 'spot') {
              insertFallback({
                symbol: `${cleanBase}USDT`,
                baseAsset: cleanBase,
                quoteAsset: 'USDT',
                displayName: `${cleanBase} Spot Pair`,
                type: 'spot',
                provider: 'Binance Spot',
              });
            }
          }

          if (isIndodaxAllowed && (quoteAsset === 'all' || quoteAsset === 'IDR')) {
            if (filterType === 'all' || filterType === 'spot') {
              deduplicated.push({
                symbol: `${cleanBase}IDR`,
                baseAsset: cleanBase,
                quoteAsset: 'IDR',
                displayName: `${cleanBase}/IDR Spot Pair`,
                type: 'spot',
                provider: 'Indodax Spot',
              });
            }
          }

          if (
            exchange === 'yahoo' &&
            (quoteAsset === 'all' || quoteAsset === 'IDR') &&
            (filterType === 'all' || filterType === 'spot') &&
            /^[A-Z]{4}$/.test(cleanBase)
          ) {
            insertFallback({
              symbol: `${cleanBase}.JK`,
              baseAsset: cleanBase,
              quoteAsset: 'IDR',
              displayName: `${cleanBase} (IDX Saham)`,
              type: 'spot',
              provider: 'Yahoo Finance',
            });
          }
        }
      }
    }

    // Urutkan dengan ranking multi-tier
    const ranked = rankSearchResults(effectiveQuery, deduplicated);

    // Final deduplikasi komprehensif (provider:symbol:type) untuk menjamin key Svelte unik 100%
    const finalResults: MarketSearchResult[] = [];
    const finalSeen = new Set<string>();
    for (const item of ranked) {
      const k = getSearchResultKey(item);
      if (!finalSeen.has(k)) {
        finalSeen.add(k);
        finalResults.push(item);
      }
    }

    return finalResults;
  }
}

export type SymbolSearchAssetCategory =
  | 'all'
  | 'crypto'
  | 'forex'
  | 'idx'
  | 'macro'
  | 'metals_indices';

export interface CategorySearchPlan {
  effectiveExchange: string;
  effectiveQuote: 'all' | 'IDR' | 'USDT' | 'BTC' | 'USD';
  normalizedSelectedExchange: string;
}

export interface SymbolSearchPlanParams {
  query: string;
  category: SymbolSearchAssetCategory;
  selectedExchange: string;
  filterType: SearchFilterType;
  activeProviderId: string;
  maxPreviewCount?: number;
}

export const DEFAULT_SEARCH_PREVIEW_LIMIT = 20;

const NON_CRYPTO_CANONICAL_PROVIDERS = new Set(['yahoo', 'macro', 'dukascopy', 'bitunix-cfd', 'mt5']);

/**
 * Memetakan kategori aset dan pilihan bursa antarmuka menjadi rencana filter bursa/kuotasi kanonikal tunggal.
 * Digunakan baik saat mengganti tab kategori maupun saat mengeksekusi pencarian agar aturannya selalu identik.
 */
export function resolveCategorySearchPlan(
  category: SymbolSearchAssetCategory,
  selectedExchange: string
): CategorySearchPlan {
  const normEx =
    !selectedExchange || selectedExchange === 'all'
      ? 'all'
      : normalizeProviderId(selectedExchange);

  let effectiveExchange = normEx;
  let effectiveQuote: 'all' | 'IDR' | 'USDT' | 'BTC' | 'USD' = 'all';
  let normalizedSelectedExchange = normEx;

  if (category === 'idx') {
    effectiveExchange = 'yahoo';
    effectiveQuote = 'IDR';
    normalizedSelectedExchange = 'yahoo';
  } else if (category === 'forex') {
    if (normEx !== 'dukascopy' && normEx !== 'bitunix-cfd' && normEx !== 'mt5') {
      effectiveExchange = 'all';
      normalizedSelectedExchange = 'all';
    }
  } else if (category === 'metals_indices') {
    if (normEx !== 'yahoo' && normEx !== 'dukascopy' && normEx !== 'bitunix-cfd') {
      effectiveExchange = 'all';
      normalizedSelectedExchange = 'all';
    }
    effectiveQuote = 'USD';
  } else if (category === 'macro') {
    effectiveExchange = 'macro';
    normalizedSelectedExchange = 'all';
  } else if (category === 'crypto') {
    if (NON_CRYPTO_CANONICAL_PROVIDERS.has(normEx)) {
      effectiveExchange = 'all';
      normalizedSelectedExchange = 'all';
    }
  }

  return {
    effectiveExchange,
    effectiveQuote,
    normalizedSelectedExchange,
  };
}

/**
 * Menyaring hasil pencarian berdasarkan kategori aset menggunakan providerId kanonik (tahan perubahan label UI).
 */
export function filterSearchResultsByCategory(
  items: MarketSearchResult[],
  category: SymbolSearchAssetCategory
): MarketSearchResult[] {
  if (category === 'crypto') {
    return items.filter((r) => !NON_CRYPTO_CANONICAL_PROVIDERS.has(normalizeProviderId(r.provider)));
  }
  if (category === 'forex') {
    return items.filter((r) => {
      const prov = normalizeProviderId(r.provider);
      return prov === 'dukascopy' || prov === 'bitunix-cfd' || prov === 'mt5';
    });
  }
  if (category === 'macro') {
    return items.filter(
      (r) => normalizeProviderId(r.provider) === 'macro' || isMacroIndexSymbol(r.symbol)
    );
  }
  if (category === 'idx') {
    return items.filter(
      (r) => r.symbol.endsWith('.JK') || r.symbol === '^JKSE' || r.symbol === '^JKLQ45'
    );
  }
  if (category === 'metals_indices') {
    return items.filter((r) => {
      const prov = normalizeProviderId(r.provider);
      return (
        r.symbol.includes('=F') ||
        (r.symbol.startsWith('^') && r.symbol !== '^JKSE' && r.symbol !== '^JKLQ45') ||
        r.symbol === 'QQQ' ||
        r.symbol === 'SPY' ||
        (prov === 'dukascopy' &&
          (r.symbol === 'XAUUSD' ||
            r.symbol === 'XAGUSD' ||
            r.symbol === 'USOIL' ||
            r.symbol === 'BRENT')) ||
        (prov === 'bitunix-cfd' &&
          BITUNIX_CFD_CATALOG.some((c) => c.symbol === r.symbol && c.category !== 'forex'))
      );
    });
  }
  return items;
}

/**
 * Menghasilkan pengelompokan aset, snapshot cache khusus indeks makro, dan daftar simbol pratinjau terbatasi.
 */
export function extractSearchPreviewPlan(
  items: MarketSearchResult[],
  activeProviderId: string,
  getTickerSnapshot?: (symbol: string) => { price: number; change24h: number } | null,
  maxPreviewCount = DEFAULT_SEARCH_PREVIEW_LIMIT
): {
  grouped: GroupedSearchAsset[];
  macroCachedTickers: Record<string, { price: number; change24h: number }>;
  previewSymbols: string[];
} {
  const macroCachedTickers: Record<string, { price: number; change24h: number }> = {};
  if (typeof getTickerSnapshot === 'function') {
    for (const item of items) {
      const isMacro =
        normalizeProviderId(item.provider) === 'macro' || isMacroIndexSymbol(item.symbol);
      if (!isMacro) continue;
      const snap = getTickerSnapshot(item.symbol);
      if (snap && snap.price > 0) {
        macroCachedTickers[item.symbol] = snap;
      }
    }
  }

  const grouped = groupSearchResultsByAsset(items, activeProviderId);
  const previewSymbols = grouped
    .filter(
      (g) =>
        normalizeProviderId(g.primaryProvider) !== 'macro' && !isMacroIndexSymbol(g.primarySymbol)
    )
    .slice(0, Math.max(0, maxPreviewCount))
    .map((g) => g.primarySymbol);

  return { grouped, macroCachedTickers, previewSymbols };
}

/**
 * Menjalankan tier-1 pencarian lokal instan dari cache/katalog offline melalui seam IMarketFeedService.
 */
export function executeLocalSymbolSearchPlan(
  feed: Pick<IMarketFeedService, 'searchLocalSymbols'>,
  params: SymbolSearchPlanParams
): {
  plan: CategorySearchPlan;
  results: MarketSearchResult[];
  grouped: GroupedSearchAsset[];
} {
  const plan = resolveCategorySearchPlan(params.category, params.selectedExchange);
  const raw =
    feed.searchLocalSymbols?.(params.query, {
      filterType: params.filterType,
      exchange: plan.effectiveExchange as any,
      quoteAsset: plan.effectiveQuote,
    }) ?? [];
  const results = filterSearchResultsByCategory(raw, params.category);
  const grouped = groupSearchResultsByAsset(results, params.activeProviderId);
  return { plan, results, grouped };
}

/**
 * Menjalankan orkestrasi pencarian multi-tier (remote/gabungan + filter kategori + pratinjau ticker)
 * melalui seam IMarketFeedService.
 */
export async function executeSymbolSearchPlan(
  feed: Pick<IMarketFeedService, 'searchSymbols'> & {
    getTickerSnapshot?: (symbol: string) => { price: number; change24h: number } | null;
  },
  params: SymbolSearchPlanParams
): Promise<{
  plan: CategorySearchPlan;
  results: MarketSearchResult[];
  grouped: GroupedSearchAsset[];
  macroCachedTickers: Record<string, { price: number; change24h: number }>;
  previewSymbols: string[];
}> {
  const plan = resolveCategorySearchPlan(params.category, params.selectedExchange);
  const raw = await feed.searchSymbols(params.query, {
    filterType: params.filterType,
    exchange: plan.effectiveExchange as any,
    quoteAsset: plan.effectiveQuote,
  });
  const results = filterSearchResultsByCategory(raw, params.category);
  const { grouped, macroCachedTickers, previewSymbols } = extractSearchPreviewPlan(
    results,
    params.activeProviderId,
    feed.getTickerSnapshot?.bind(feed),
    params.maxPreviewCount ?? DEFAULT_SEARCH_PREVIEW_LIMIT
  );
  return {
    plan,
    results,
    grouped,
    macroCachedTickers,
    previewSymbols,
  };
}
