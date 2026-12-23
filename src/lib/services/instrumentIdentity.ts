/**
 * Modul Identitas Instrumen, Normalisasi Simbol, dan Guard Kapabilitas Bursa
 * 
 * Modul ini menjadi Single Source of Truth (SSOT) untuk:
 * 1. Penguraian (parsing) dan identifikasi instrumen perdagangan (spot, perp, futures).
 * 2. Normalisasi string simbol untuk pencocokan multi-sumber (drawing, trading plan, alert, dan overlay harga).
 * 3. Resolusi kunci penyimpanan drawing kanonikal yang bebas inkonsistensi casing.
 * 4. Resolusi format simbol Vela sesuai bursa aktif (Indodax, Hyperliquid, Coinbase, Bitunix, Bybit, Binance).
 * 5. Guard routing bursa otomatis berdasarkan karakteristik simbol dan provider hint.
 */

import {
  formatFormulaSymbol,
  isFormulaSymbol,
  stripFormulaPrefix,
} from './formula/formulaExpressionEngine';
import {
  canonicalizeMacroIndexSymbol,
  hasExplicitNonMacroProvider,
  isMacroIndexSymbol,
  isMacroProviderAlias,
  resolveMacroIndexDescriptor,
} from './macroIndexCatalog';
import {
  DUKASCOPY_KNOWN_SYMBOLS,
  getDukascopyInstrumentMeta,
  normalizeDukascopySymbol,
} from './dukascopyProvider';
import {
  normalizeBitunixCfdSymbol,
  resolveBitunixCfdMeta,
} from './bitunixCfdCatalog';

export type InstrumentContractType = 'spot' | 'perp' | 'futures' | 'index';

export interface ResolveInstrumentOptions {
  /** Konteks venue/provider aktif saat ini (default `'binance'`). */
  activeVenue?: string;
  /** Petunjuk provider eksplisit (mis. nama bursa dari hasil pencarian atau UI). */
  venueHint?: string;
  /** ID workspace untuk penyusunan kunci penyimpanan coretan (`drawingKey`). */
  workspaceId?: string | null;
}

export interface InstrumentIdentity {
  raw: string;
  providerId: string;
  symbol: string;
  canonicalSymbol: string;
  /** Simbol pencarian kanonikal (melengkapi quote default untuk ticker polos kripto, menjaga `custom-*`/`mt5`/`yahoo`/`macro`/`dukascopy`). */
  searchCleanSymbol: string;
  velaKey: string;
  base: string;
  quote: string;
  contractType: InstrumentContractType;
  drawingKey: string;
  isQuoteExplicit: boolean;
  isPerp: boolean;
  isSectionToken: boolean;
}

export const KNOWN_QUOTE_ASSETS = [
  'USDT',
  'USDC',
  'FDUSD',
  'BUSD',
  'BTC',
  'ETH',
  'IDR',
  'USD',
  'EUR',
  'GBP',
  'BNB',
  'TRY',
] as const;

const COMMON_QUOTES = KNOWN_QUOTE_ASSETS;
const QUOTE_JOIN_PATTERN = KNOWN_QUOTE_ASSETS.join('|');
const DELIM_QUOTE_REGEX = new RegExp(`^([A-Za-z0-9]+)[-_](${QUOTE_JOIN_PATTERN})(\\.P)?$`, 'i');
const DEFAULT_EXACT_YAHOO_SYMBOLS = new Set(['QQQ', 'SPY']);

const MT5_KNOWN_QUOTES = [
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

const CRYPTO_PERP_SUFFIX_REGEX = /(?:\.P|-PERP|_PERP|PERP)$/i;

/**
 * Menormalkan ID atau label nama penyedia pasar menjadi identifier kanonik huruf kecil
 * (misal: `'Binance Official Public'` -> `'binance'`, `'Bybit Spot'` -> `'bybit'`, `'custom-1'` -> `'custom-1'`).
 * Prefix `custom*` diperiksa lebih dulu agar nama custom node yang mengandung nama bursa tidak terbajak.
 */
export function normalizeProviderId(rawProvider?: string | null): string {
  if (!rawProvider || typeof rawProvider !== 'string') return 'binance';
  const clean = rawProvider.trim().toLowerCase();
  if (!clean) return 'binance';
  if (clean.startsWith('custom')) {
    return clean.replace(/[^a-z0-9_-]/g, '') || 'custom';
  }
  if (clean.includes('indodax')) return 'indodax';
  if (
    clean === 'bitunix-cfd' ||
    clean === 'bitunix_cfd' ||
    clean === 'bitunixcfd' ||
    (clean.includes('bitunix') && clean.includes('cfd'))
  ) {
    return 'bitunix-cfd';
  }
  if (clean.includes('bitunix')) return 'bitunix';
  if (clean.includes('bybit')) return 'bybit';
  if (clean.includes('binance')) return 'binance';
  if (clean.includes('hyperliquid')) return 'hyperliquid';
  if (clean.includes('coinbase')) return 'coinbase';
  if (clean.includes('yahoo')) return 'yahoo';
  if (clean.includes('dukascopy')) return 'dukascopy';
  if (clean.includes('mt5') || clean.includes('metatrader')) return 'mt5';
  if (clean.includes('macro') || clean === 'cryptocap' || clean === 'index') return 'macro';
  if (clean === 'formula' || clean.includes('formula')) return 'formula';
  return clean.replace(/[^a-z0-9_-]/g, '') || 'binance';
}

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
 * Memecah aset dasar dan kuotasi perkiraan dari simbol broker MT5 (mis. `XAUUSDm` -> `{ base: 'XAU', quote: 'USD' }`).
 */
function splitMt5AssetPair(symbol: string): { base: string; quote: string } {
  const clean = stripMt5Prefix(symbol);
  const withoutDotSuffix = clean.split('.')[0] || clean;
  const stem = withoutDotSuffix.replace(/[a-z]+$/, '');
  const upperStem = (stem || withoutDotSuffix).toUpperCase();
  for (const q of MT5_KNOWN_QUOTES) {
    if (upperStem.endsWith(q) && upperStem.length > q.length) {
      return { base: upperStem.slice(0, -q.length), quote: q };
    }
  }
  return { base: upperStem || clean, quote: 'USD' };
}

/**
 * Mengurai aset kuotasi perkiraan dari simbol broker MT5 (mis. `XAUUSDm` -> `USD`, `EURJPY.raw` -> `JPY`)
 * sambil mempertahankan simbol asli penuh.
 */
export function inferMt5QuoteAsset(symbol: string): string {
  return splitMt5AssetPair(symbol).quote;
}

/**
 * Memeriksa apakah simbol merupakan instrumen bursa Yahoo Finance
 * (Saham Indonesia .JK, Indeks ^, atau Komoditas Berjangka =F)
 */
export function isYahooSymbol(symbol?: string | null): boolean {
  if (!symbol) return false;
  const clean = symbol.includes(':') ? symbol.split(':').slice(1).join(':').trim() : symbol.trim();
  const upper = clean.toUpperCase();
  return upper.endsWith('.JK') || upper.startsWith('^') || upper.endsWith('=F') || upper.includes('=F');
}

const FIAT_ISO_CODES = new Set([
  'USD',
  'EUR',
  'GBP',
  'JPY',
  'AUD',
  'CAD',
  'CHF',
  'NZD',
]);

/**
 * Memeriksa apakah simbol merupakan instrumen Forex/Metals/Commodities Dukascopy
 * (seperti EURUSD, GBPUSD, USDJPY, GBPJPY, XAUUSD, XAGUSD, USOIL, BRENT, atau prefix dukascopy:).
 */
export function isDukascopySymbol(symbol?: string | null): boolean {
  if (!symbol) return false;
  const raw = symbol.trim();
  if (!raw) return false;
  if (raw.includes(':')) {
    const prefix = raw.split(':')[0].trim().toLowerCase();
    if (prefix === 'dukascopy') return true;
    // Jika memiliki prefix provider eksplisit non-dukascopy (mis. binance:, mt5:, yahoo:), jangan klaim
    return false;
  }
  const clean = normalizeDukascopySymbol(raw);
  if (!clean || isYahooSymbol(clean)) return false;
  if (DUKASCOPY_KNOWN_SYMBOLS.has(clean)) return true;
  if (/^[A-Z]{6}$/.test(clean)) {
    const base = clean.slice(0, 3);
    const quote = clean.slice(3, 6);
    if (base !== quote && FIAT_ISO_CODES.has(base) && FIAT_ISO_CODES.has(quote)) {
      return true;
    }
  }
  return false;
}

/**
 * Menormalkan token simbol instrumen dari input tabel/teks/form (mendukung format slash `/`,
 * awalan bursa `:`, instrumen Yahoo `.JK`/`=F`/`^`, serta sufiks derivatif `.P`/`-PERP`).
 */
export function normalizeInstrumentToken(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';

  const symMatch = trimmed.match(/([A-Za-z0-9_\-\.\/\:\=\^]+)/);
  if (!symMatch) return '';

  let token = symMatch[1].trim();
  if (!token) return '';

  // Hapus awalan nama bursa jika eksplisit (mis. "binance:ETH/USDT" -> "ETH/USDT")
  const colonIdx = token.indexOf(':');
  if (colonIdx >= 0) {
    const afterColon = token.slice(colonIdx + 1).trim();
    if (afterColon) {
      token = afterColon;
    }
  }

  // Satukan pasangan berpemisah slash (mis. "ETH/USDT" -> "ETHUSDT", "ETH/USDT.P" -> "ETHUSDT.P")
  token = token.replace(/\//g, '');

  // Gabungkan delimiter '-' atau '_' khusus pasangan kuotasi dikenal (bukan sufiks -PERP)
  const delimQuoteMatch = token.match(DELIM_QUOTE_REGEX);
  if (delimQuoteMatch) {
    token = `${delimQuoteMatch[1]}${delimQuoteMatch[2]}${delimQuoteMatch[3] || ''}`;
  }

  return token.toUpperCase();
}

/**
 * Mengkanonisasikan simbol target instrumen agar base pendek seperti "ETH" / "sol"
 * otomatis dilengkapi dengan quote instrumen aktif (default USDT), sambil mempertahankan
 * pasangan eksplisit, derivatif (.P / -PERP), dan instrumen Yahoo Finance (.JK, =F, ^, QQQ, SPY).
 */
export function resolveCanonicalInstrumentSymbol(
  rawSymbol?: string | null,
  fallbackSymbol = 'BTCUSDT',
  exactSymbols?: ReadonlySet<string>
): string {
  const cleanFallback = fallbackSymbol
    ? normalizeInstrumentToken(fallbackSymbol) || fallbackSymbol.trim().toUpperCase()
    : 'BTCUSDT';

  const explicitNonMacro = hasExplicitNonMacroProvider(rawSymbol);
  const token = rawSymbol ? normalizeInstrumentToken(rawSymbol) : '';
  if (!token) return cleanFallback;

  if (!explicitNonMacro) {
    const macroCanonical = canonicalizeMacroIndexSymbol(token);
    if (macroCanonical) {
      return macroCanonical;
    }
  }

  const rawPrefix = rawSymbol?.includes(':') ? rawSymbol.split(':')[0].trim().toLowerCase() : '';
  if (
    rawPrefix.startsWith('custom') ||
    isYahooSymbol(token) ||
    isDukascopySymbol(rawPrefix === 'dukascopy' ? rawSymbol : token) ||
    DEFAULT_EXACT_YAHOO_SYMBOLS.has(token) ||
    exactSymbols?.has(token)
  ) {
    return token;
  }

  if (token.endsWith('.P') || token.endsWith('PERP')) {
    return token;
  }

  for (const q of KNOWN_QUOTE_ASSETS) {
    const minLen = q === 'BTC' || q === 'ETH' || q === 'BNB' ? q.length + 3 : q.length + 1;
    if (token.length >= minLen && token.endsWith(q)) {
      return token;
    }
  }

  // Untuk input base pendek saja (mis. "ETH" -> "ETHUSDT"), warisi quote dari instrumen referensi
  let targetQuote = 'USDT';
  if (
    cleanFallback &&
    !isYahooSymbol(cleanFallback) &&
    !isDukascopySymbol(cleanFallback) &&
    !isMacroIndexSymbol(cleanFallback) &&
    !DEFAULT_EXACT_YAHOO_SYMBOLS.has(cleanFallback) &&
    !exactSymbols?.has(cleanFallback)
  ) {
    const parsedFallback = parseInstrumentIdentity(cleanFallback);
    if (parsedFallback.quote && parsedFallback.base !== parsedFallback.canonicalSymbol) {
      targetQuote = parsedFallback.quote;
    }
  }

  return `${token}${targetQuote}`;
}

/**
 * Menyusun daftar saran simbol terurut, bebas duplikat, serta menyaring token header section (`#...`).
 */
export function buildSymbolSuggestionList(
  primaryCandidates: Array<string | null | undefined>,
  extraCandidates: ReadonlyArray<string | null | undefined> = []
): string[] {
  const result: string[] = [];
  const seen = new Set<string>();

  const pushUnique = (raw?: string | null) => {
    if (!raw || typeof raw !== 'string') return;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#')) return;
    const token = normalizeInstrumentToken(trimmed) || trimmed.toUpperCase();
    if (!token || token.startsWith('#') || seen.has(token)) return;
    seen.add(token);
    result.push(token);
  };

  for (const c of primaryCandidates) pushUnique(c);
  for (const c of extraCandidates) pushUnique(c);
  return result;
}

/**
 * Normalisasi string simbol perdagangan untuk pencocokan toleran bursa dan sufiks kontrak.
 * Menghilangkan awalan bursa ('binance:'), tanda baca ('-', '_', '/'),
 * serta sufiks kontrak derivatif ('.P', '-PERP', 'PERP').
 */
export function normalizeSymbolForMatching(symbol?: string | null): string {
  if (!symbol) return '';
  const trimmed = symbol.trim();
  if (!trimmed) return '';

  const colonIdx = trimmed.indexOf(':');
  const prefix = colonIdx > 0 ? trimmed.slice(0, colonIdx).trim().toLowerCase() : '';

  // Pertahankan titik dominansi (.D) dan samakan seluruh alias makro ke bentuk kanonikal,
  // kecuali bila simbol memiliki prefix eksplisit non-makro (mis. custom:TOTAL).
  if (!prefix || isMacroProviderAlias(prefix)) {
    const macroCanonical = canonicalizeMacroIndexSymbol(trimmed);
    if (macroCanonical) {
      return macroCanonical;
    }
  }

  // 1. Hilangkan awalan bursa jika ada (misal: 'binance:BTCUSDT' -> 'BTCUSDT')
  const cleanPrefix = colonIdx >= 0 ? trimmed.slice(colonIdx + 1).trim() : trimmed;
  const upper = cleanPrefix.toUpperCase();

  // 2. Hilangkan sufiks kontrak derivatif (.P, -PERP, PERP)
  const strippedSuffix = upper.replace(/\.P$|-PERP$|PERP$/i, '');

  // 3. Hilangkan seluruh tanda baca pemisah pair (misal: BTC/USDT, BTC-USDT, BTC_USDT)
  return strippedSuffix.replace(/[\/\-_]/g, '');
}

/**
 * Membandingkan dua simbol instrumen perdagangan dengan normalisasi nama dan toleransi sufiks kontrak (.P / PERP)
 */
export function isSameInstrument(a?: string | null, b?: string | null): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  const normA = normalizeSymbolForMatching(a);
  const normB = normalizeSymbolForMatching(b);
  if (!normA || !normB) return false;
  return normA === normB;
}

/**
 * Mendeteksi apakah string simbol merepresentasikan kontrak derivatif perpetual (.P, -PERP, PERP).
 */
export function isPerpetualContractSymbol(symbol?: string | null): boolean {
  if (!symbol) return false;
  const trimmed = symbol.trim();
  if (!trimmed) return false;
  const colonIdx = trimmed.indexOf(':');
  const rawToken = (colonIdx >= 0 ? trimmed.slice(colonIdx + 1) : trimmed).trim().toUpperCase();
  return /\.P$|-PERP$|PERP$/i.test(rawToken);
}

/**
 * Membandingkan dua simbol instrumen secara ketat terhadap jenis kontrak (Spot vs Perpetual):
 * BTCUSDT (Spot) tidak pernah dianggap sama dengan BTCUSDT.P (Perpetual),
 * namun tetap menormalisasi pemisah pair dan awalan bursa (mis. binance:BTC/USDT.P === BTCUSDT.P).
 */
export function isSameContractSymbol(a?: string | null, b?: string | null): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  if (isPerpetualContractSymbol(a) !== isPerpetualContractSymbol(b)) {
    return false;
  }
  return isSameInstrument(a, b);
}

/**
 * Menyaring daftar Trade Plan yang cocok secara ketat terhadap simbol kontrak chart aktif
 * (memisahkan Spot vs Perpetual .P secara konsisten di satu titik).
 */
export function filterPlansByContractSymbol<T extends { symbol?: string | null }>(
  plans: T[],
  activeSymbol: string
): T[] {
  return plans.filter((p) => !p.symbol || isSameContractSymbol(p.symbol, activeSymbol));
}

/**
 * Alias kompatibilitas ke belakang untuk isSameInstrument
 */
export const isSameSymbol = isSameInstrument;

/**
 * Menormalkan pasangan simbol kripto/custom (menghilangkan spasi dan pemisah pair, mempertahankan .P).
 */
function formatCryptoOrCustomSymbol(
  providerId: string,
  symbolBody: string,
  base: string,
  quote: string,
  isQuoteExplicit: boolean,
  isPerp: boolean
): string {
  const upperBody = symbolBody.trim().toUpperCase();
  if (providerId === 'coinbase' && upperBody.includes('-')) {
    return upperBody.replace(/\s+/g, '');
  }
  if (providerId === 'hyperliquid' && upperBody.includes('/')) {
    return upperBody
      .split('/')
      .map((seg) => seg.trim())
      .join('/');
  }
  if (providerId.startsWith('custom')) {
    return upperBody.replace(/\s+/g, '');
  }
  if (isQuoteExplicit) {
    const combined = `${base}${quote}`;
    return isPerp ? `${combined}.P` : combined;
  }
  const compact = upperBody.replace(/[\s\/\-_]/g, '').replace(CRYPTO_PERP_SUFFIX_REGEX, '');
  return isPerp ? `${compact}.P` : compact;
}

/**
 * Memecah pasangan kripto (base/quote/isQuoteExplicit/isPerp) dari body simbol mentah.
 */
function parseCryptoAssetPair(
  symbolBody: string,
  providerId: string
): { base: string; quote: string; isQuoteExplicit: boolean; isPerp: boolean; canonicalCore: string } {
  const upper = symbolBody.trim().toUpperCase();
  const isPerp = CRYPTO_PERP_SUFFIX_REGEX.test(upper);
  const core = upper.replace(CRYPTO_PERP_SUFFIX_REGEX, '');

  const delimMatch = core.match(/^([A-Z0-9]+)[\/\-_\s]+([A-Z0-9]+)$/);
  if (delimMatch) {
    const base = delimMatch[1];
    const quote = delimMatch[2];
    return {
      base,
      quote,
      isQuoteExplicit: true,
      isPerp,
      canonicalCore: `${base}${quote}`,
    };
  }

  const compact = core.replace(/[\s\/\-_]/g, '');
  for (const q of COMMON_QUOTES) {
    if (compact.endsWith(q) && compact.length > q.length) {
      return {
        base: compact.slice(0, -q.length),
        quote: q,
        isQuoteExplicit: true,
        isPerp,
        canonicalCore: compact,
      };
    }
  }

  return {
    base: compact || upper,
    quote: providerId === 'indodax' ? 'IDR' : 'USDT',
    isQuoteExplicit: false,
    isPerp,
    canonicalCore: compact || upper,
  };
}

/**
 * Menyusun kunci simbol format engine WebGL2 Vela berdasarkan provider dan body simbol.
 */
function formatVelaKeyForIdentity(
  providerId: string,
  symbolBody: string,
  resolvedSymbol: string
): string {
  if (providerId === 'macro') {
    return `macro:${resolvedSymbol}`;
  }
  if (providerId === 'mt5') {
    return `mt5:${resolvedSymbol}`;
  }
  if (providerId === 'yahoo') {
    return `yahoo:${resolvedSymbol}`;
  }
  if (providerId === 'dukascopy') {
    return `dukascopy:${resolvedSymbol}`;
  }
  if (providerId === 'bitunix-cfd') {
    return `bitunix_cfd:${resolvedSymbol}`;
  }
  if (providerId === 'indodax') {
    const pair = symbolBody.replace(/[\s\/\-_]/g, '').toUpperCase();
    return `indodax:${pair}`;
  }
  if (providerId === 'hyperliquid') {
    if (symbolBody.includes('/')) {
      const spotPair = symbolBody
        .split('/')
        .map((seg) => seg.trim().toUpperCase())
        .join('/');
      return `hyperliquid:${spotPair}`;
    }
    const coin = symbolBody
      .replace(CRYPTO_PERP_SUFFIX_REGEX, '')
      .replace(/(USDT|USDC|USD)$/i, '')
      .replace(/[\s\/\-_]/g, '')
      .toUpperCase();
    return `hyperliquid:${coin || resolvedSymbol}`;
  }
  if (providerId === 'coinbase') {
    return `coinbase:${normalizeCoinbaseProductId(symbolBody)}`;
  }
  if (providerId.startsWith('custom')) {
    return `${toVelaProviderId(providerId)}:${symbolBody.trim().toUpperCase()}`;
  }
  const resolvedVenue = providerId === 'bitunix' ? 'bitunix' : providerId === 'bybit' ? 'bybit' : 'binance';
  const compact = symbolBody.replace(/[\s\/\-_]/g, '').toUpperCase();
  const isPerp = compact.endsWith('.P');
  const bare = compact.replace(/\.P$/i, '');
  return `${resolvedVenue}:${isPerp ? `${bare}.P` : bare}`;
}

interface ResolvedAssetProps {
  symbol: string;
  canonicalSymbol: string;
  searchCleanSymbol: string;
  base: string;
  quote: string;
  contractType: InstrumentContractType;
  isQuoteExplicit: boolean;
  isPerp: boolean;
}

function resolveYahooAssetProps(upperBody: string): ResolvedAssetProps {
  let base = upperBody;
  let quote = 'USD';
  let contractType: InstrumentContractType = 'spot';
  let isQuoteExplicit = DEFAULT_EXACT_YAHOO_SYMBOLS.has(upperBody);

  if (/^[A-Z0-9]+\.JK$/.test(upperBody)) {
    base = upperBody.slice(0, -3);
    quote = 'IDR';
    isQuoteExplicit = true;
  } else if (upperBody === '^JKSE' || upperBody === '^JKLQ45') {
    base = upperBody.slice(1);
    quote = 'IDR';
    contractType = 'index';
    isQuoteExplicit = true;
  } else if (upperBody.endsWith('=F')) {
    base = upperBody.slice(0, -2);
    contractType = 'futures';
    isQuoteExplicit = true;
  } else if (upperBody.startsWith('^')) {
    base = upperBody.slice(1);
    contractType = 'index';
    isQuoteExplicit = true;
  }

  return {
    symbol: upperBody,
    canonicalSymbol: upperBody,
    searchCleanSymbol: upperBody,
    base,
    quote,
    contractType,
    isQuoteExplicit,
    isPerp: false,
  };
}

function resolveBitunixCfdAssetProps(symbolBody: string): ResolvedAssetProps {
  const norm = normalizeBitunixCfdSymbol(symbolBody).replace(/-/g, '');
  const meta = resolveBitunixCfdMeta(norm);
  const symbol = meta?.apiSymbol ?? norm;
  let base = symbol;
  let quote = 'USD';
  if (meta) {
    base = meta.base;
    quote = meta.quote;
  } else if (/^[A-Z]{6}$/.test(symbol)) {
    base = symbol.slice(0, 3);
    quote = symbol.slice(3, 6);
  }
  return {
    symbol,
    canonicalSymbol: symbol,
    searchCleanSymbol: symbol,
    base,
    quote,
    contractType: meta?.category === 'index' ? 'index' : 'spot',
    isQuoteExplicit: true,
    isPerp: false,
  };
}

function resolveDukascopyAssetProps(symbolBody: string): ResolvedAssetProps {
  const normDuka = normalizeDukascopySymbol(symbolBody);
  const meta = getDukascopyInstrumentMeta(normDuka);
  let base = normDuka;
  let quote = 'USD';
  if (meta) {
    base = meta.base;
    quote = meta.quote;
  } else if (/^[A-Z]{6}$/.test(normDuka)) {
    base = normDuka.slice(0, 3);
    quote = normDuka.slice(3, 6);
  }
  return {
    symbol: normDuka,
    canonicalSymbol: normDuka,
    searchCleanSymbol: normDuka,
    base,
    quote,
    contractType: 'spot',
    isQuoteExplicit: true,
    isPerp: false,
  };
}

/**
 * Titik masuk tunggal (deep module seam) untuk meresolusi identitas instrumen secara kanonik:
 * menyatukan deteksi provider tujuan (Dynamic Feeder Context), simbol venue, simbol kanonik,
 * aset dasar/kuotasi berbasis metadata domain, tipe kontrak, kunci Vela, serta kunci penyimpanan
 * Exchange-Aware Drawing Isolation (ADR-0006, ADR-0021, ADR-0024, ADR-0027).
 */
export function resolveInstrumentIdentity(
  rawSymbol?: string | null,
  options: ResolveInstrumentOptions = {}
): InstrumentIdentity {
  const raw = typeof rawSymbol === 'string' ? rawSymbol.trim() : '';
  if (!raw || raw.startsWith('#section:')) {
    return {
      raw,
      providerId: '',
      symbol: '',
      canonicalSymbol: '',
      searchCleanSymbol: '',
      velaKey: '',
      base: '',
      quote: 'USDT',
      contractType: 'spot',
      drawingKey: '',
      isQuoteExplicit: false,
      isPerp: false,
      isSectionToken: raw.startsWith('#section:'),
    };
  }

  // Jaga ekspresi matematika formula:... utuh tanpa memotong operator (+, -, *, /, ^, ())
  if (isFormulaSymbol(raw)) {
    const expr = stripFormulaPrefix(raw);
    const canonical = formatFormulaSymbol(expr);
    const workspaceTrimmed = options.workspaceId?.trim();
    const baseDrawingKey = canonical;
    return {
      raw,
      providerId: 'formula',
      symbol: canonical,
      canonicalSymbol: canonical,
      searchCleanSymbol: expr,
      velaKey: canonical,
      base: expr,
      quote: 'FX',
      contractType: 'index',
      drawingKey: workspaceTrimmed ? `${workspaceTrimmed.toLowerCase()}:${baseDrawingKey}` : baseDrawingKey,
      isQuoteExplicit: true,
      isPerp: false,
      isSectionToken: false,
    };
  }

  const activeVenue = options.activeVenue ? normalizeProviderId(options.activeVenue) : 'binance';
  const hasHint = typeof options.venueHint === 'string' && options.venueHint.trim().length > 0;
  const normalizedHint = hasHint ? normalizeProviderId(options.venueHint) : '';

  const colonIdx = raw.indexOf(':');
  const hasColon = colonIdx > 0;
  const rawPrefix = hasColon ? raw.slice(0, colonIdx).trim() : '';
  const explicitPrefix = rawPrefix ? normalizeProviderId(rawPrefix) : '';
  const symbolBody = colonIdx >= 0 ? raw.slice(colonIdx + 1).trim() : raw;
  const upperBody = symbolBody.toUpperCase();

  if (!symbolBody) {
    return {
      raw,
      providerId: explicitPrefix || activeVenue,
      symbol: '',
      canonicalSymbol: '',
      searchCleanSymbol: '',
      velaKey: '',
      base: '',
      quote: 'USDT',
      contractType: 'spot',
      drawingKey: '',
      isQuoteExplicit: false,
      isPerp: false,
      isSectionToken: false,
    };
  }

  // Isolasi mutlak untuk prefix non-macro eksplisit maupun provider custom-*
  const explicitNonMacro =
    hasExplicitNonMacroProvider(raw, options.venueHint) ||
    (!hasColon && activeVenue.startsWith('custom'));

  const macroCandidate = explicitNonMacro ? null : resolveMacroIndexDescriptor(symbolBody);
  const yahooCandidate = isYahooSymbol(upperBody);

  // Tentukan providerId tujuan secara deterministik
  let providerId: string;
  if (hasColon && explicitPrefix.startsWith('custom') && !normalizedHint.startsWith('custom')) {
    providerId = explicitPrefix;
  } else if (hasHint) {
    // Hanya izinkan override makro bila hint berasal dari default legacy ('binance'/'macro') dan tanpa prefix eksplisit
    if (
      !hasColon &&
      !explicitNonMacro &&
      macroCandidate &&
      (normalizedHint === 'macro' || normalizedHint === 'binance')
    ) {
      providerId = 'macro';
    } else {
      providerId = normalizedHint;
    }
  } else if (hasColon) {
    if (isMacroProviderAlias(explicitPrefix) || (!explicitNonMacro && macroCandidate)) {
      providerId = 'macro';
    } else {
      providerId = explicitPrefix;
    }
  } else if (activeVenue.startsWith('custom')) {
    providerId = activeVenue;
  } else if (macroCandidate) {
    providerId = 'macro';
  } else if (yahooCandidate) {
    providerId = 'yahoo';
  } else if (activeVenue === 'mt5') {
    providerId = 'mt5';
  } else if (activeVenue === 'bitunix-cfd') {
    providerId = 'bitunix-cfd';
  } else if (isDukascopySymbol(upperBody)) {
    providerId = 'dukascopy';
  } else if (upperBody.endsWith('IDR')) {
    providerId = 'indodax';
  } else if (upperBody.endsWith('.P') && activeVenue === 'indodax') {
    providerId = 'bitunix';
  } else if (upperBody.includes('USDT') && activeVenue === 'indodax') {
    providerId = 'binance';
  } else if (activeVenue === 'macro') {
    // Hindari simbol non-makro terjebak di provider non-tradable macro
    providerId = 'binance';
  } else {
    providerId = activeVenue || 'binance';
  }

  // Resolusi properti aset sesuai provider tujuan melalui dispatcher strategi ringkas
  let props: ResolvedAssetProps;
  if (providerId === 'macro') {
    const sym = macroCandidate ? macroCandidate.symbol : upperBody;
    props = {
      symbol: sym,
      canonicalSymbol: sym,
      searchCleanSymbol: sym,
      base: sym,
      quote: macroCandidate ? macroCandidate.quoteUnit : 'USD',
      contractType: 'index',
      isQuoteExplicit: Boolean(macroCandidate),
      isPerp: false,
    };
  } else if (providerId === 'mt5') {
    const mt5Pair = splitMt5AssetPair(symbolBody);
    props = {
      symbol: symbolBody,
      canonicalSymbol: symbolBody,
      searchCleanSymbol: symbolBody,
      base: mt5Pair.base,
      quote: mt5Pair.quote,
      contractType: 'spot',
      isQuoteExplicit: true,
      isPerp: false,
    };
  } else if (providerId === 'bitunix-cfd') {
    props = resolveBitunixCfdAssetProps(symbolBody);
  } else if (providerId === 'dukascopy') {
    props = resolveDukascopyAssetProps(symbolBody);
  } else if (providerId === 'yahoo' || (!providerId.startsWith('custom') && yahooCandidate)) {
    props = resolveYahooAssetProps(upperBody);
  } else {
    const cryptoPair = parseCryptoAssetPair(symbolBody, providerId);
    const sym = formatCryptoOrCustomSymbol(
      providerId,
      symbolBody,
      cryptoPair.base,
      cryptoPair.quote,
      cryptoPair.isQuoteExplicit,
      cryptoPair.isPerp
    );
    const isCustom = providerId.startsWith('custom');
    const canonicalSymbol = isCustom ? sym : cryptoPair.canonicalCore;
    props = {
      symbol: sym,
      canonicalSymbol,
      searchCleanSymbol:
        isCustom || cryptoPair.isQuoteExplicit
          ? canonicalSymbol
          : `${cryptoPair.base}${cryptoPair.quote}`,
      base: cryptoPair.base,
      quote: cryptoPair.quote,
      contractType:
        !isCustom && (cryptoPair.isPerp || providerId === 'hyperliquid')
          ? 'perp'
          : 'spot',
      isQuoteExplicit: cryptoPair.isQuoteExplicit,
      isPerp: cryptoPair.isPerp,
    };
  }

  const baseDrawingKey = `${providerId}:${props.symbol}`;
  const workspaceTrimmed = options.workspaceId?.trim();
  const drawingKey = workspaceTrimmed
    ? `${workspaceTrimmed.toLowerCase()}:${baseDrawingKey}`
    : baseDrawingKey;
  const velaKey = formatVelaKeyForIdentity(providerId, symbolBody, props.symbol);

  return {
    raw,
    providerId,
    symbol: props.symbol,
    canonicalSymbol: props.canonicalSymbol,
    searchCleanSymbol: props.searchCleanSymbol,
    velaKey,
    base: props.base,
    quote: props.quote,
    contractType: props.contractType,
    drawingKey,
    isQuoteExplicit: props.isQuoteExplicit,
    isPerp: props.isPerp,
    isSectionToken: false,
  };
}

/**
 * Mengurai string simbol dan petunjuk bursa menjadi representasi InstrumentIdentity terstruktur.
 * Alias tipis di atas `resolveInstrumentIdentity`.
 */
export function parseInstrumentIdentity(rawSymbol: string, providerHint?: string): InstrumentIdentity {
  return resolveInstrumentIdentity(rawSymbol, { activeVenue: providerHint });
}

/**
 * Menghasilkan kunci persistensi gabungan workspace, bursa, dan simbol yang ternormalisasi kanonikal.
 * Mempertahankan kompatibilitas penuh ADR-0006, ADR-0021, ADR-0024, dan ADR-0027 dengan menghormati
 * `providerId` eksplisit yang diteruskan pemanggil serta menjaga karakter asli simbol (`BTC/USDT`, `XAUUSDm`).
 */
export function resolveDrawingStorageKey(
  providerId: string | undefined,
  symbol: string,
  workspaceId?: string | null
): string {
  const clean = symbol ? symbol.trim() : 'BTCUSDT';
  const rawHasColon = clean.includes(':');
  const hasExplicitProviderArg = typeof providerId === 'string' && providerId.trim().length > 0;

  if (!hasExplicitProviderArg && !rawHasColon) {
    return resolveInstrumentIdentity(clean, { workspaceId }).drawingKey;
  }

  const explicitNonMacro = hasExplicitNonMacroProvider(clean, providerId);
  let provider = normalizeProviderId(providerId || 'binance');
  let normalizedSymbol =
    provider === 'mt5'
      ? clean
      : provider === 'bitunix-cfd'
        ? normalizeBitunixCfdSymbol(clean).replace(/-/g, '')
        : clean.toUpperCase();

  if (rawHasColon) {
    const colonIdx = clean.indexOf(':');
    provider = normalizeProviderId(clean.slice(0, colonIdx).trim().toLowerCase() || 'binance');
    const rawRest = clean.slice(colonIdx + 1).trim();
    normalizedSymbol =
      provider === 'mt5'
        ? rawRest
        : provider === 'bitunix-cfd'
          ? normalizeBitunixCfdSymbol(rawRest).replace(/-/g, '')
          : rawRest.toUpperCase();
  }

  if (!explicitNonMacro && (!rawHasColon || isMacroProviderAlias(provider))) {
    const macroCanonical = canonicalizeMacroIndexSymbol(normalizedSymbol);
    if (macroCanonical) {
      provider = 'macro';
      normalizedSymbol = macroCanonical;
    }
  }

  const baseKey = `${provider}:${normalizedSymbol}`;
  if (workspaceId && workspaceId.trim()) {
    return `${workspaceId.trim().toLowerCase()}:${baseKey}`;
  }
  return baseKey;
}

/**
 * Alias kompatibilitas ke belakang untuk resolveDrawingStorageKey
 */
export const resolveDrawingKey = resolveDrawingStorageKey;

/**
 * Mengonversi ID provider agar aman diparsing oleh regex ProviderRegistry Vela (`/^(?:([A-Za-z0-9_.]+):)?(.+)$/`)
 * karena karakter tanda hubung ('-') tidak dikenali sebagai prefix provider oleh Vela.
 */
export function toVelaProviderId(providerId: string): string {
  const clean = (providerId || 'binance').trim().toLowerCase();
  if (clean === 'bitunix-cfd' || clean === 'bitunix_cfd') {
    return 'bitunix_cfd';
  }
  if (clean.startsWith('custom')) {
    return clean.replace(/-/g, '_');
  }
  return clean;
}

/**
 * Menormalkan berbagai variasi simbol menuju ID produk resmi Coinbase Exchange (format BASE-QUOTE).
 * Menjaga pair eksplisit seperti 'ETH-BTC' / 'ETH/BTC' -> 'ETH-BTC',
 * serta menghindari duplikasi '-USD-USD' pada 'BTCUSD' maupun sufiks kontrak '.P'.
 */
export function normalizeCoinbaseProductId(symbol: string): string {
  if (!symbol) return 'BTC-USD';
  let product = symbol
    .trim()
    .replace(/^coinbase:/i, '')
    .trim()
    .replace(/\.P$/i, '')
    .replace(/-PERP$/i, '')
    .replace(/_PERP$/i, '')
    .replace(/PERP$/i, '')
    .replace(/[\/_]/g, '-')
    .replace(/\s+/g, '')
    .toUpperCase();

  if (!product) return 'BTC-USD';

  if (product.endsWith('-USDT')) {
    return `${product.slice(0, -5)}-USD`;
  }

  if (product.includes('-')) {
    return product;
  }

  if (product.endsWith('USDT') && product.length > 4) {
    return `${product.slice(0, -4)}-USD`;
  }
  if (product.endsWith('USDC') && product.length > 4) {
    return `${product.slice(0, -4)}-USDC`;
  }
  if (product.endsWith('USD') && product.length > 3) {
    return `${product.slice(0, -3)}-USD`;
  }
  if (product.endsWith('BTC') && product.length > 3) {
    return `${product.slice(0, -3)}-BTC`;
  }
  if (product.endsWith('ETH') && product.length > 3) {
    return `${product.slice(0, -3)}-ETH`;
  }
  if (product.endsWith('EUR') && product.length > 3) {
    return `${product.slice(0, -3)}-EUR`;
  }

  return `${product}-USD`;
}

/**
 * Normalisasi format simbol pair ke format Vela sesuai bursa aktif
 */
export function resolveVelaSymbolKey(sym: string, pId: string): string {
  if (!sym) return 'binance:BTCUSDT';
  return resolveInstrumentIdentity(sym, { activeVenue: pId || 'binance' }).velaKey;
}

/**
 * Alias kompatibilitas ke belakang untuk resolveVelaSymbolKey
 */
export const resolveVelaSymbol = resolveVelaSymbolKey;

/**
 * Guard penentuan bursa (venue routing) berdasarkan nama simbol dan petunjuk bursa
 */
export function routeVenueForSymbol(
  symbol: string,
  currentVenue: string = 'binance',
  venueHint?: string
): string {
  return resolveInstrumentIdentity(symbol, {
    activeVenue: currentVenue,
    venueHint,
  }).providerId || currentVenue || 'binance';
}

/**
 * Ekstraksi providerId dan symbol dari cell atau chart secara kanonikal
 */
export function getCellMarketIdentity(cell: any): { providerId: string; symbol: string } {
  if (!cell) return { providerId: 'binance', symbol: '' };

  const rawSymbol = String(cell.symbol || cell.chart?.symbol || '').trim();
  const rawProvider = String(cell.providerId || cell.provider || '').trim().toLowerCase();

  if (!rawSymbol) {
    return {
      providerId: rawProvider ? normalizeProviderId(rawProvider) : 'binance',
      symbol: '',
    };
  }

  const colonIdx = rawSymbol.indexOf(':');
  const rawPrefix = colonIdx > 0 ? rawSymbol.slice(0, colonIdx).trim().toLowerCase() : '';

  // Jika cell memakai prefix Vela custom_* sementara cell.providerId menyimpan custom-*, prioritaskan ID asli custom-*
  if (rawPrefix.startsWith('custom') && rawProvider.startsWith('custom')) {
    const resolved = resolveInstrumentIdentity(rawSymbol, { activeVenue: rawProvider });
    return {
      providerId: toVelaProviderId(rawProvider) === rawPrefix ? rawProvider : resolved.providerId,
      symbol: resolved.symbol,
    };
  }

  const resolved = resolveInstrumentIdentity(rawSymbol, {
    activeVenue: rawProvider || undefined,
  });
  return {
    providerId: resolved.providerId,
    symbol: resolved.symbol,
  };
}
