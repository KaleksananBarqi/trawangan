// Modul pengelompokan hasil pencarian multi-bursa menjadi aset unik + daftar venue terurut
import type { MarketSearchResult } from '../../types/market';
import { normalizeProviderId } from '../watchlistUtils';
import { isMacroIndexSymbol } from '../macroIndexCatalog';
import { resolveInstrumentIdentity } from '../instrumentIdentity';

export interface GroupedSearchAsset {
  id: string;
  ticker: string;
  displayName: string;
  baseAsset: string;
  quoteAsset: string;
  primarySymbol: string;
  primaryProvider: string;
  primaryType: 'spot' | 'perp' | 'index';
  venues: MarketSearchResult[];
}

export interface ParsedRecentSearchEntry {
  raw: string;
  symbol: string;
  providerId?: string;
  shortBadge?: string;
}

const PROVIDER_PRIORITY: Record<string, number> = {
  binance: 10,
  bitunix: 20,
  bybit: 30,
  hyperliquid: 40,
  coinbase: 50,
  indodax: 60,
  dukascopy: 70,
  'bitunix-cfd': 72,
  mt5: 80,
  yahoo: 90,
  macro: 95,
  formula: 5,
};

const PROVIDER_SHORT_BADGE: Record<string, string> = {
  binance: 'BN',
  bitunix: 'BX',
  bybit: 'BY',
  hyperliquid: 'HL',
  coinbase: 'CB',
  indodax: 'ID',
  dukascopy: 'DK',
  'bitunix-cfd': 'BC',
  yahoo: 'YF',
  mt5: 'M5',
  macro: 'MC',
  formula: 'FX',
};

const PROVIDER_ICON_MAP: Record<string, string> = {
  binance: '/icons/exchanges/binance.svg',
  bitunix: '/icons/exchanges/bitunix.png',
  bybit: '/icons/exchanges/bybit.png',
  hyperliquid: '/icons/exchanges/hyperliquid.png',
  coinbase: '/icons/exchanges/coinbase.svg',
  indodax: '/icons/exchanges/indodax.png',
  dukascopy: '/icons/exchanges/dukascopy.png',
  'bitunix-cfd': '/icons/exchanges/bitunix.png',
  yahoo: '/icons/exchanges/yahoo.jpg',
  mt5: '/icons/exchanges/mt5.png',
  macro: '/icons/exchanges/macro.svg',
};

/**
 * Mengembalikan path aset ikon lokal untuk bursa bawaan, atau null untuk Custom Node.
 */
export function getProviderIconUrl(rawProvider: string): string | null {
  const norm = normalizeProviderId(rawProvider);
  return PROVIDER_ICON_MAP[norm] ?? null;
}

/**
 * Mengembalikan kode singkat 2 huruf untuk badge bursa pada chip riwayat atau daftar venue.
 */
export function getProviderShortBadge(rawProvider: string): string {
  const norm = normalizeProviderId(rawProvider);
  if (PROVIDER_SHORT_BADGE[norm]) return PROVIDER_SHORT_BADGE[norm];
  const clean = norm.replace(/[^a-z0-9]/gi, '').toUpperCase();
  return clean.slice(0, 2) || 'EX';
}

/**
 * Menentukan kunci pengelompokan kanonik agar instrumen yang sama dari banyak bursa
 * tergabung dalam 1 baris aset di kolom tengah tanpa salah menggabungkan lintas kelas aset.
 */
function resolveAssetGroupKey(item: MarketSearchResult): { key: string; ticker: string } {
  const providerId = normalizeProviderId(item.provider);
  const symUpper = item.symbol.toUpperCase();
  const baseUpper = (item.baseAsset || item.symbol).toUpperCase();

  if (providerId === 'macro' || isMacroIndexSymbol(item.symbol)) {
    return { key: `macro:${symUpper}`, ticker: symUpper };
  }

  if (providerId === 'yahoo') {
    return { key: `yahoo:${symUpper}`, ticker: symUpper };
  }

  if (providerId === 'dukascopy' || providerId === 'bitunix-cfd' || providerId === 'mt5') {
    // Normalisasi simbol MT5 berakhiran titik/sufiks umum (mis. XAUUSDm -> XAUUSD) tetap presisi per simbol
    return { key: `fx:${symUpper}`, ticker: symUpper };
  }

  // Kripto multi-bursa & custom node: gabungkan berdasarkan baseAsset (BTC, ETH, ADA, dll.)
  return { key: `crypto:${baseUpper}`, ticker: baseUpper };
}

/**
 * Membersihkan akhiran generik ("Spot", "Perpetual", "Futures") agar judul aset unik lebih rapi.
 */
function cleanAssetDisplayName(rawName: string, fallbackTicker: string): string {
  const trimmed = (rawName || '').trim();
  if (!trimmed) return fallbackTicker;
  const cleaned = trimmed
    .replace(/\s+(Spot|Perpetual|Perp|Futures|USD-M|USDT-M)$/i, '')
    .trim();
  return cleaned || trimmed;
}

/**
 * Mengurutkan daftar bursa di dalam satu aset berdasarkan relevansi terhadap bursa aktif.
 */
function sortVenuesForAsset(
  venues: MarketSearchResult[],
  activeProviderId: string
): MarketSearchResult[] {
  const normActive = normalizeProviderId(activeProviderId);

  return [...venues].sort((a, b) => {
    const aProv = normalizeProviderId(a.provider);
    const bProv = normalizeProviderId(b.provider);

    // 1. Bursa yang sedang aktif di chart selalu naik ke posisi pertama
    const aIsActive = aProv === normActive ? 0 : 1;
    const bIsActive = bProv === normActive ? 0 : 1;
    if (aIsActive !== bIsActive) return aIsActive - bIsActive;

    // 2. Prioritas bursa utama
    const aPrio = PROVIDER_PRIORITY[aProv] ?? 100;
    const bPrio = PROVIDER_PRIORITY[bProv] ?? 100;
    if (aPrio !== bPrio) return aPrio - bPrio;

    // 3. Jika bursa sama, utamakan USDT lalu spot/perp konsisten
    const aQuoteScore = a.quoteAsset === 'USDT' ? 0 : a.quoteAsset === 'USD' ? 1 : 2;
    const bQuoteScore = b.quoteAsset === 'USDT' ? 0 : b.quoteAsset === 'USD' ? 1 : 2;
    if (aQuoteScore !== bQuoteScore) return aQuoteScore - bQuoteScore;

    if (a.type !== b.type) {
      return a.type === 'perp' ? -1 : 1;
    }

    return a.symbol.localeCompare(b.symbol);
  });
}

/**
 * Mengelompokkan hasil pencarian datar menjadi daftar aset unik beserta semua bursa/kontraknya.
 * Urutan kemunculan pertama aset dari hasil pencarian tetap dipertahankan agar ranking pencarian akurat.
 */
export function groupSearchResultsByAsset(
  results: MarketSearchResult[],
  activeProviderId = 'binance'
): GroupedSearchAsset[] {
  const groupMap = new Map<
    string,
    {
      id: string;
      ticker: string;
      venues: MarketSearchResult[];
    }
  >();

  for (const item of results) {
    const { key, ticker } = resolveAssetGroupKey(item);
    let entry = groupMap.get(key);
    if (!entry) {
      entry = { id: key, ticker, venues: [] };
      groupMap.set(key, entry);
    }
    entry.venues.push(item);
  }

  const grouped: GroupedSearchAsset[] = [];
  for (const entry of groupMap.values()) {
    const sortedVenues = sortVenuesForAsset(entry.venues, activeProviderId);
    const primary = sortedVenues[0];
    grouped.push({
      id: entry.id,
      ticker: entry.ticker,
      displayName: cleanAssetDisplayName(primary.displayName, entry.ticker),
      baseAsset: primary.baseAsset || entry.ticker,
      quoteAsset: primary.quoteAsset || 'USDT',
      primarySymbol: primary.symbol,
      primaryProvider: primary.provider,
      primaryType: primary.type,
      venues: sortedVenues,
    });
  }

  return grouped;
}

/**
 * Menentukan bursa prioritas untuk langsung dibuka saat user menekan Enter pada sebuah aset.
 */
export function resolvePrimaryVenue(
  group: GroupedSearchAsset | undefined,
  activeProviderId = 'binance'
): MarketSearchResult | null {
  if (!group || group.venues.length === 0) return null;
  const normActive = normalizeProviderId(activeProviderId);
  const matchingActive = group.venues.find(
    (v) => normalizeProviderId(v.provider) === normActive
  );
  return matchingActive || group.venues[0];
}

/**
 * Mengurai string riwayat pencarian terbaru (mendukung format baru `provider:SYMBOL` maupun lama `SYMBOL`).
 */
export function parseRecentSearchEntry(raw: string): ParsedRecentSearchEntry {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return { raw: '', symbol: '' };
  }
  const colonIdx = trimmed.indexOf(':');
  const ident = resolveInstrumentIdentity(trimmed);
  if (colonIdx > 0 && colonIdx < trimmed.length - 1) {
    return {
      raw: trimmed,
      symbol: ident.symbol,
      providerId: ident.providerId,
      shortBadge: getProviderShortBadge(ident.providerId),
    };
  }
  return {
    raw: trimmed,
    symbol: ident.symbol || trimmed.toUpperCase(),
  };
}
