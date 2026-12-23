// Registri terkurasi instrumen Bitunix TradFi CFD yang telah terverifikasi live (70 instrumen).

export type BitunixCfdCategory = 'metal' | 'index' | 'commodity' | 'forex';

export interface BitunixCfdCatalogItem {
  /** Simbol kanonik aplikasi (seragam dengan apiSymbol server untuk isolasi identitas). */
  symbol: string;
  /** Kode simbol resmi pada endpoint REST CFD Bitunix (seluruh non-Forex memakai suffix kuotasi). */
  apiSymbol: string;
  category: BitunixCfdCategory;
  base: string;
  quote: string;
  displayName: string;
  defaultPrecision: number;
  aliases: string[];
}

const FX_MAJOR_MINOR_SPECS: Array<{
  symbol: string;
  name: string;
  aliases?: string[];
}> = [
  { symbol: 'EURUSD', name: 'Euro / US Dollar', aliases: ['EU', 'EUR'] },
  { symbol: 'GBPUSD', name: 'British Pound / US Dollar', aliases: ['GU', 'CABLE', 'GBP'] },
  { symbol: 'AUDUSD', name: 'Australian Dollar / US Dollar', aliases: ['AU', 'AUSSIE'] },
  { symbol: 'NZDUSD', name: 'New Zealand Dollar / US Dollar', aliases: ['NU', 'KIWI'] },
  { symbol: 'USDJPY', name: 'US Dollar / Japanese Yen', aliases: ['UJ', 'JPY'] },
  { symbol: 'AUDCAD', name: 'Australian Dollar / Canadian Dollar' },
  { symbol: 'USDCAD', name: 'US Dollar / Canadian Dollar', aliases: ['UCAD', 'LOONIE'] },
  { symbol: 'USDCHF', name: 'US Dollar / Swiss Franc', aliases: ['UCHF', 'SWISSY'] },
  { symbol: 'CADCHF', name: 'Canadian Dollar / Swiss Franc' },
  { symbol: 'AUDCHF', name: 'Australian Dollar / Swiss Franc' },
  { symbol: 'EURGBP', name: 'Euro / British Pound', aliases: ['EG'] },
  { symbol: 'EURCAD', name: 'Euro / Canadian Dollar' },
  { symbol: 'USDNOK', name: 'US Dollar / Norwegian Krone' },
  { symbol: 'USDSEK', name: 'US Dollar / Swedish Krona' },
  { symbol: 'USDMXN', name: 'US Dollar / Mexican Peso' },
  { symbol: 'AUDJPY', name: 'Australian Dollar / Japanese Yen', aliases: ['AJ'] },
  { symbol: 'CADJPY', name: 'Canadian Dollar / Japanese Yen' },
  { symbol: 'EURJPY', name: 'Euro / Japanese Yen', aliases: ['EJ'] },
  { symbol: 'GBPJPY', name: 'British Pound / Japanese Yen', aliases: ['GJ'] },
  { symbol: 'GBPAUD', name: 'British Pound / Australian Dollar' },
  { symbol: 'GBPCAD', name: 'British Pound / Canadian Dollar' },
  { symbol: 'EURAUD', name: 'Euro / Australian Dollar' },
  { symbol: 'EURCHF', name: 'Euro / Swiss Franc' },
  { symbol: 'CHFJPY', name: 'Swiss Franc / Japanese Yen' },
  { symbol: 'GBPCHF', name: 'British Pound / Swiss Franc' },
  { symbol: 'AUDNZD', name: 'Australian Dollar / New Zealand Dollar' },
  { symbol: 'EURNZD', name: 'Euro / New Zealand Dollar' },
  { symbol: 'NZDCAD', name: 'New Zealand Dollar / Canadian Dollar' },
  { symbol: 'NZDCHF', name: 'New Zealand Dollar / Swiss Franc' },
  { symbol: 'NZDJPY', name: 'New Zealand Dollar / Japanese Yen' },
  { symbol: 'GBPNZD', name: 'British Pound / New Zealand Dollar' },
  { symbol: 'USDPLN', name: 'US Dollar / Polish Zloty' },
  { symbol: 'EURHUF', name: 'Euro / Hungarian Forint' },
  { symbol: 'USDTRY', name: 'US Dollar / Turkish Lira' },
  { symbol: 'USDZAR', name: 'US Dollar / South African Rand' },
  { symbol: 'EURSEK', name: 'Euro / Swedish Krona' },
  { symbol: 'EURNOK', name: 'Euro / Norwegian Krone' },
  { symbol: 'EURPLN', name: 'Euro / Polish Zloty' },
  { symbol: 'EURTRY', name: 'Euro / Turkish Lira' },
  { symbol: 'USDCZK', name: 'US Dollar / Czech Koruna' },
  { symbol: 'USDHUF', name: 'US Dollar / Hungarian Forint' },
  { symbol: 'EURCZK', name: 'Euro / Czech Koruna' },
  { symbol: 'USDSGD', name: 'US Dollar / Singapore Dollar' },
  { symbol: 'NZDSGD', name: 'New Zealand Dollar / Singapore Dollar' },
  { symbol: 'AUDSGD', name: 'Australian Dollar / Singapore Dollar' },
  { symbol: 'CHFSGD', name: 'Swiss Franc / Singapore Dollar' },
  { symbol: 'SGDJPY', name: 'Singapore Dollar / Japanese Yen' },
  { symbol: 'EURSGD', name: 'Euro / Singapore Dollar' },
  { symbol: 'GBPSGD', name: 'British Pound / Singapore Dollar' },
];

const FOREX_CATALOG: BitunixCfdCatalogItem[] = FX_MAJOR_MINOR_SPECS.map((spec) => {
  const base = spec.symbol.slice(0, 3);
  const quote = spec.symbol.slice(3, 6);
  const isJpyQuote = quote === 'JPY';
  const isExotic = quote === 'HUF' || quote === 'CZK' || quote === 'MXN' || quote === 'NOK' || quote === 'SEK' || quote === 'ZAR' || quote === 'TRY' || quote === 'PLN';
  return {
    symbol: spec.symbol,
    apiSymbol: spec.symbol,
    category: 'forex',
    base,
    quote,
    displayName: `${spec.name} (Bitunix CFD)`,
    defaultPrecision: isJpyQuote ? 3 : isExotic ? 4 : 5,
    aliases: spec.aliases ? [...spec.aliases, `${base}/${quote}`] : [`${base}/${quote}`],
  };
});

export const BITUNIX_CFD_CATALOG: readonly BitunixCfdCatalogItem[] = [
  // Logam Mulia (4)
  {
    symbol: 'XAUUSD',
    apiSymbol: 'XAUUSD',
    category: 'metal',
    base: 'XAU',
    quote: 'USD',
    displayName: 'Gold / US Dollar (Bitunix CFD)',
    defaultPrecision: 2,
    aliases: ['GOLD', 'EMAS', 'XAU', 'XAU/USD'],
  },
  {
    symbol: 'XAGUSD',
    apiSymbol: 'XAGUSD',
    category: 'metal',
    base: 'XAG',
    quote: 'USD',
    displayName: 'Silver / US Dollar (Bitunix CFD)',
    defaultPrecision: 3,
    aliases: ['SILVER', 'PERAK', 'XAG', 'XAG/USD'],
  },
  {
    symbol: 'XPTUSD',
    apiSymbol: 'XPTUSD',
    category: 'metal',
    base: 'XPT',
    quote: 'USD',
    displayName: 'Platinum / US Dollar (Bitunix CFD)',
    defaultPrecision: 2,
    aliases: ['PLATINUM', 'XPT', 'XPT/USD'],
  },
  {
    symbol: 'XPDUSD',
    apiSymbol: 'XPDUSD',
    category: 'metal',
    base: 'XPD',
    quote: 'USD',
    displayName: 'Palladium / US Dollar (Bitunix CFD)',
    defaultPrecision: 2,
    aliases: ['PALLADIUM', 'XPD', 'XPD/USD'],
  },

  // Indeks Global (11)
  {
    symbol: 'US30USD',
    apiSymbol: 'US30USD',
    category: 'index',
    base: 'US30',
    quote: 'USD',
    displayName: 'Dow Jones Industrial Average (Bitunix CFD)',
    defaultPrecision: 2,
    aliases: ['US30', 'DJI', 'DOW', 'WALLSTREET'],
  },
  {
    symbol: 'US500USD',
    apiSymbol: 'US500USD',
    category: 'index',
    base: 'US500',
    quote: 'USD',
    displayName: 'S&P 500 Index (Bitunix CFD)',
    defaultPrecision: 2,
    aliases: ['US500', 'SPX500', 'SP500', 'SPX'],
  },
  {
    symbol: 'NAS100USD',
    apiSymbol: 'NAS100USD',
    category: 'index',
    base: 'NAS100',
    quote: 'USD',
    displayName: 'Nasdaq 100 Index (Bitunix CFD)',
    defaultPrecision: 2,
    aliases: ['NAS100', 'US100', 'NDX', 'NDX100', 'NASDAQ100'],
  },
  {
    symbol: 'FRA40EUR',
    apiSymbol: 'FRA40EUR',
    category: 'index',
    base: 'FRA40',
    quote: 'EUR',
    displayName: 'France CAC 40 Index (Bitunix CFD)',
    defaultPrecision: 2,
    aliases: ['FRA40', 'CAC40', 'CAC'],
  },
  {
    symbol: 'GER40EUR',
    apiSymbol: 'GER40EUR',
    category: 'index',
    base: 'GER40',
    quote: 'EUR',
    displayName: 'Germany DAX 40 Index (Bitunix CFD)',
    defaultPrecision: 2,
    aliases: ['GER40', 'DAX', 'DAX40', 'DE40'],
  },
  {
    symbol: 'UK100GBP',
    apiSymbol: 'UK100GBP',
    category: 'index',
    base: 'UK100',
    quote: 'GBP',
    displayName: 'UK FTSE 100 Index (Bitunix CFD)',
    defaultPrecision: 2,
    aliases: ['UK100', 'FTSE', 'FTSE100'],
  },
  {
    symbol: 'HK50HKD',
    apiSymbol: 'HK50HKD',
    category: 'index',
    base: 'HK50',
    quote: 'HKD',
    displayName: 'Hong Kong Hang Seng 50 Index (Bitunix CFD)',
    defaultPrecision: 2,
    aliases: ['HK50', 'HSI', 'HANGSENG'],
  },
  {
    symbol: 'JPN225JPY',
    apiSymbol: 'JPN225JPY',
    category: 'index',
    base: 'JPN225',
    quote: 'JPY',
    displayName: 'Japan Nikkei 225 Index (Bitunix CFD)',
    defaultPrecision: 2,
    aliases: ['JPN225', 'JP225', 'NIKKEI', 'N225'],
  },
  {
    symbol: 'US2000USD',
    apiSymbol: 'US2000USD',
    category: 'index',
    base: 'US2000',
    quote: 'USD',
    displayName: 'Russell 2000 Index (Bitunix CFD)',
    defaultPrecision: 2,
    aliases: ['US2000', 'RUT', 'RUSSELL2000'],
  },
  {
    symbol: 'ESP35EUR',
    apiSymbol: 'ESP35EUR',
    category: 'index',
    base: 'ESP35',
    quote: 'EUR',
    displayName: 'Spain IBEX 35 Index (Bitunix CFD)',
    defaultPrecision: 2,
    aliases: ['ESP35', 'IBEX35', 'IBEX'],
  },
  {
    symbol: 'SWI20CHF',
    apiSymbol: 'SWI20CHF',
    category: 'index',
    base: 'SWI20',
    quote: 'CHF',
    displayName: 'Switzerland SMI 20 Index (Bitunix CFD)',
    defaultPrecision: 2,
    aliases: ['SWI20', 'SMI', 'SMI20'],
  },

  // Komoditas (6)
  {
    symbol: 'UKOILUSD',
    apiSymbol: 'UKOILUSD',
    category: 'commodity',
    base: 'UKOIL',
    quote: 'USD',
    displayName: 'Brent Crude Oil (Bitunix CFD)',
    defaultPrecision: 3,
    aliases: ['UKOIL', 'BRENT', 'OIL'],
  },
  {
    symbol: 'USOILUSD',
    apiSymbol: 'USOILUSD',
    category: 'commodity',
    base: 'USOIL',
    quote: 'USD',
    displayName: 'WTI Crude Oil (Bitunix CFD)',
    defaultPrecision: 3,
    aliases: ['USOIL', 'WTI', 'CRUDE', 'OIL'],
  },
  {
    symbol: 'NGUSD',
    apiSymbol: 'NGUSD',
    category: 'commodity',
    base: 'NG',
    quote: 'USD',
    displayName: 'Natural Gas (Bitunix CFD)',
    defaultPrecision: 4,
    aliases: ['NG', 'NATGAS', 'GAS'],
  },
  {
    symbol: 'COCOAUSD',
    apiSymbol: 'COCOAUSD',
    category: 'commodity',
    base: 'COCOA',
    quote: 'USD',
    displayName: 'Cocoa (Bitunix CFD)',
    defaultPrecision: 2,
    aliases: ['COCOA'],
  },
  {
    symbol: 'COFFEEUSD',
    apiSymbol: 'COFFEEUSD',
    category: 'commodity',
    base: 'COFFEE',
    quote: 'USD',
    displayName: 'Coffee (Bitunix CFD)',
    defaultPrecision: 3,
    aliases: ['COFFEE'],
  },
  {
    symbol: 'COTTONUSD',
    apiSymbol: 'COTTONUSD',
    category: 'commodity',
    base: 'COTTON',
    quote: 'USD',
    displayName: 'Cotton (Bitunix CFD)',
    defaultPrecision: 3,
    aliases: ['COTTON'],
  },

  // Forex Majors, Minors & Exotics (49)
  ...FOREX_CATALOG,
];

const BY_SYMBOL_MAP = new Map<string, BitunixCfdCatalogItem>();
const BY_ALIAS_MAP = new Map<string, BitunixCfdCatalogItem>();

for (const item of BITUNIX_CFD_CATALOG) {
  BY_SYMBOL_MAP.set(item.symbol.toUpperCase(), item);
  BY_SYMBOL_MAP.set(item.apiSymbol.toUpperCase(), item);
  for (const alias of item.aliases) {
    const cleanAlias = alias.replace(/[\/\s\-_]/g, '').toUpperCase();
    if (cleanAlias && !BY_ALIAS_MAP.has(cleanAlias)) {
      BY_ALIAS_MAP.set(cleanAlias, item);
    }
  }
}

export const BITUNIX_CFD_KNOWN_SYMBOLS: ReadonlySet<string> = new Set(
  BITUNIX_CFD_CATALOG.map((item) => item.symbol)
);

/**
 * Membersihkan prefix provider (`bitunix-cfd:`, `bitunix_cfd:`) dan pemisah pair (`/` atau `_`).
 */
export function normalizeBitunixCfdSymbol(raw: string): string {
  if (!raw) return '';
  let body = raw.trim();
  const colonIdx = body.indexOf(':');
  if (colonIdx > 0) {
    const prefix = body.slice(0, colonIdx).trim().toLowerCase();
    if (prefix === 'bitunix-cfd' || prefix === 'bitunix_cfd' || prefix === 'bitunixcfd') {
      body = body.slice(colonIdx + 1).trim();
    }
  }
  return body.replace(/[\s\/_]/g, '').toUpperCase();
}

/**
 * Mencari metadata katalog berdasarkan simbol kanonik maupun alias pencarian non-suffix (mis. US30 -> US30USD).
 */
export function resolveBitunixCfdMeta(raw: string): BitunixCfdCatalogItem | null {
  const clean = normalizeBitunixCfdSymbol(raw);
  if (!clean) return null;
  const direct = BY_SYMBOL_MAP.get(clean);
  if (direct) return direct;
  const aliased = BY_ALIAS_MAP.get(clean);
  if (aliased) return aliased;
  const stripped = clean.replace(/-/g, '');
  return BY_SYMBOL_MAP.get(stripped) || BY_ALIAS_MAP.get(stripped) || null;
}

/**
 * Menyaring katalog CFD lokal berdasarkan kueri simbol, nama tampilan, atau alias.
 */
export function searchBitunixCfdCatalog(query: string): BitunixCfdCatalogItem[] {
  const q = normalizeBitunixCfdSymbol(query).replace(/-/g, '');
  if (!q) {
    return [...BITUNIX_CFD_CATALOG];
  }
  return BITUNIX_CFD_CATALOG.filter((item) => {
    if (item.symbol.includes(q) || item.apiSymbol.includes(q)) return true;
    if (item.base.toUpperCase().includes(q)) return true;
    if (item.displayName.toUpperCase().includes(q)) return true;
    return item.aliases.some((alias) =>
      alias.replace(/[\s\/\-_]/g, '').toUpperCase().includes(q)
    );
  });
}
