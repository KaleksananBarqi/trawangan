/**
 * Formula Expression Engine - Parser AST Deterministik & Disambiguasi Rasio Simbol
 * Mendukung operasi matematika standar (+, -, *, /, ^), tanda kurung bersarang,
 * skalar desimal, unary +/-, prefix bursa eksplisit (BINANCE:, BITUNIX:, YAHOO:, dll.),
 * serta ticker indeks Yahoo (^VIX, ^IXIC) dan futures (GC=F, CL=F).
 */

import { resolveInstrumentIdentity } from '../instrumentIdentity';

export const FORMULA_PREFIX = 'formula:';
export const MAX_FORMULA_LEGS = 6;
export const MAX_FORMULA_AST_DEPTH = 16;

export const KNOWN_PROVIDER_PREFIXES = new Set([
  'BINANCE',
  'BITUNIX',
  'BITUNIX_CFD',
  'BITUNIX-CFD',
  'BYBIT',
  'INDODAX',
  'HYPERLIQUID',
  'COINBASE',
  'YAHOO',
  'DUKASCOPY',
  'MT5',
  'MACRO',
]);

const NATIVE_SINGLE_VENUE_QUOTES = new Set([
  'USDT',
  'USDC',
  'USD',
  'IDR',
  'EUR',
  'GBP',
  'JPY',
  'BTC',
  'ETH',
  'BNB',
  'SOL',
  'FDUSD',
  'DAI',
  'BUSD',
]);

const KNOWN_TRADFI_ALIASES: Record<string, { providerId: string; symbol: string; label?: string }> = {
  XAU: { providerId: 'yahoo', symbol: 'GC=F', label: 'XAU' },
  GOLD: { providerId: 'yahoo', symbol: 'GC=F', label: 'GOLD' },
  XAG: { providerId: 'yahoo', symbol: 'SI=F', label: 'XAG' },
  SILVER: { providerId: 'yahoo', symbol: 'SI=F', label: 'SILVER' },
  DXY: { providerId: 'yahoo', symbol: 'DX-Y.NYB', label: 'DXY' },
  VIX: { providerId: 'yahoo', symbol: '^VIX', label: 'VIX' },
  SPX: { providerId: 'yahoo', symbol: '^GSPC', label: 'SPX' },
  NDX: { providerId: 'yahoo', symbol: '^IXIC', label: 'NDX' },
  IHSG: { providerId: 'yahoo', symbol: '^JKSE', label: 'IHSG' },
  WTI: { providerId: 'yahoo', symbol: 'CL=F', label: 'WTI' },
  OIL: { providerId: 'yahoo', symbol: 'CL=F', label: 'OIL' },
  AAPL: { providerId: 'yahoo', symbol: 'AAPL' },
  GOOG: { providerId: 'yahoo', symbol: 'GOOG' },
  GOOGL: { providerId: 'yahoo', symbol: 'GOOGL' },
  AMZN: { providerId: 'yahoo', symbol: 'AMZN' },
  META: { providerId: 'yahoo', symbol: 'META' },
  FB: { providerId: 'yahoo', symbol: 'META', label: 'FB' },
  MSFT: { providerId: 'yahoo', symbol: 'MSFT' },
  NVDA: { providerId: 'yahoo', symbol: 'NVDA' },
  TSLA: { providerId: 'yahoo', symbol: 'TSLA' },
  GLD: { providerId: 'yahoo', symbol: 'GLD' },
  SLV: { providerId: 'yahoo', symbol: 'SLV' },
  QQQ: { providerId: 'yahoo', symbol: 'QQQ' },
  SPY: { providerId: 'yahoo', symbol: 'SPY' },
  MSTR: { providerId: 'yahoo', symbol: 'MSTR' },
  COIN: { providerId: 'yahoo', symbol: 'COIN' },
  TOTAL: { providerId: 'macro', symbol: 'TOTAL' },
  TOTAL2: { providerId: 'macro', symbol: 'TOTAL2' },
  TOTAL3: { providerId: 'macro', symbol: 'TOTAL3' },
  'BTC.D': { providerId: 'macro', symbol: 'BTC.D' },
  'ETH.D': { providerId: 'macro', symbol: 'ETH.D' },
  'USDT.D': { providerId: 'macro', symbol: 'USDT.D' },
};

const BARE_CRYPTO_TICKERS = new Set([
  'BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'ADA', 'DOGE', 'AVAX', 'DOT', 'LINK', 'MATIC', 'POL',
  'SUI', 'TON', 'ARB', 'OP', 'NEAR', 'APT', 'UNI', 'ATOM', 'LTC', 'BCH', 'FIL', 'PEPE',
  'WIF', 'SHIB', 'TRX', 'HYPE', 'AAVE', 'MKR', 'INJ', 'RENDER', 'FET', 'TAO', 'JUP', 'SEI',
]);

export type FormulaToken =
  | { type: 'number'; raw: string; value: number; start: number; end: number }
  | { type: 'symbol'; raw: string; start: number; end: number }
  | { type: 'op'; op: '+' | '-' | '*' | '/' | '^'; start: number; end: number }
  | { type: 'lparen'; start: number; end: number }
  | { type: 'rparen'; start: number; end: number };

export type FormulaAstNode =
  | { kind: 'number'; value: number }
  | { kind: 'symbol'; raw: string; explicitProvider?: string; ticker: string }
  | { kind: 'unary'; op: '+' | '-'; operand: FormulaAstNode }
  | { kind: 'binary'; op: '+' | '-' | '*' | '/' | '^'; left: FormulaAstNode; right: FormulaAstNode };

export interface FormulaLegDescriptor {
  /** Kunci unik di AST: `BINANCE:BTCUSDT` atau `YAHOO:GC=F` */
  id: string;
  /** Token asli dari pengguna, misal `BTC` atau `XAU` */
  raw: string;
  /** ID provider trawangan huruf kecil */
  providerId: string;
  /** Simbol siap dikirim ke provider target */
  symbol: string;
  /** Label ringkas untuk chip UI */
  displayLabel: string;
  /** True bila prefix bursa ditulis eksplisit oleh pengguna */
  explicitProvider: boolean;
  /** True bila aset diperkirakan tidak 24/7 (saham/komoditas/indeks Yahoo) */
  isMarketHoursAsset: boolean;
}

export interface FormulaIntent {
  isFormula: boolean;
  confidence: 'explicit' | 'ratio' | 'none';
  reason?: string;
}

export interface ParsedFormula {
  ok: true;
  expression: string;
  canonicalExpression: string;
  canonicalSymbol: string;
  displayExpression: string;
  ast: FormulaAstNode;
  legs: FormulaLegDescriptor[];
  /** Peta token mentah ke leg.id hasil sekali telusur AST */
  legRawMap: Record<string, string>;
}

export interface FormulaParseError {
  ok: false;
  error: string;
  position?: number;
  incomplete?: boolean;
}

export type FormulaParseResult = ParsedFormula | FormulaParseError;

/**
 * Mengecek apakah string merupakan simbol kanonik formula (`formula:...`).
 */
export function isFormulaSymbol(raw: string | null | undefined): boolean {
  if (!raw || typeof raw !== 'string') return false;
  return raw.trim().toLowerCase().startsWith(FORMULA_PREFIX);
}

/**
 * Mengekstrak teks ekspresi mentah dari simbol `formula:<expr>`.
 */
export function stripFormulaPrefix(raw: string): string {
  let current = raw.trim();
  while (current.toLowerCase().startsWith(FORMULA_PREFIX)) {
    current = current.slice(FORMULA_PREFIX.length).trim();
  }
  return current;
}

/**
 * Membentuk identitas kanonik `formula:<expr>`.
 */
export function formatFormulaSymbol(expr: string): string {
  return `${FORMULA_PREFIX}${stripFormulaPrefix(expr)}`;
}

function isIdentStart(ch: string): boolean {
  return /[A-Za-z_]/.test(ch);
}

function isIdentPart(ch: string): boolean {
  return /[A-Za-z0-9_.=]/.test(ch);
}

function isDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9';
}

function canEndValue(prev: FormulaToken | undefined): boolean {
  if (!prev) return false;
  return prev.type === 'number' || prev.type === 'symbol' || prev.type === 'rparen';
}

/**
 * Memecah string persamaan menjadi daftar token leksikal dengan penanganan konteks
 * untuk `^` (operator pangkat vs awalan indeks Yahoo seperti `^VIX`, `^IXIC`) dan `:`.
 */
export function tokenizeFormula(input: string): { ok: true; tokens: FormulaToken[] } | FormulaParseError {
  const tokens: FormulaToken[] = [];
  let i = 0;
  const len = input.length;

  while (i < len) {
    const ch = input[i];

    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    if (ch === '(') {
      tokens.push({ type: 'lparen', start: i, end: i + 1 });
      i += 1;
      continue;
    }

    if (ch === ')') {
      tokens.push({ type: 'rparen', start: i, end: i + 1 });
      i += 1;
      continue;
    }

    const prev = tokens[tokens.length - 1];

    // `^` di awal ekspresi atau setelah operator/`(` diikuti huruf diperlakukan sebagai simbol indeks Yahoo (^VIX)
    if (ch === '^' && !canEndValue(prev) && i + 1 < len && isIdentStart(input[i + 1])) {
      const start = i;
      i += 1;
      while (i < len && isIdentPart(input[i])) i += 1;
      tokens.push({ type: 'symbol', raw: input.slice(start, i), start, end: i });
      continue;
    }

    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '^') {
      tokens.push({ type: 'op', op: ch, start: i, end: i + 1 });
      i += 1;
      continue;
    }

    // Angka / skalar desimal (termasuk `.5`)
    if (isDigit(ch) || (ch === '.' && i + 1 < len && isDigit(input[i + 1]))) {
      const start = i;
      let hasDot = false;
      while (i < len) {
        const c = input[i];
        if (isDigit(c)) {
          i += 1;
        } else if (c === '.' && !hasDot) {
          hasDot = true;
          i += 1;
        } else {
          break;
        }
      }
      const raw = input.slice(start, i);
      const value = Number(raw);
      if (!Number.isFinite(value)) {
        return { ok: false, error: `Angka '${raw}' di posisi ${start + 1} tidak valid`, position: start };
      }
      tokens.push({ type: 'number', raw, value, start, end: i });
      continue;
    }

    // Simbol atau `EXCHANGE:SYMBOL` (mendukung `YAHOO:^IXIC`, `YAHOO:GC=F`, `YAHOO:DX-Y.NYB`, `COINBASE:BTC-USD`, `BITUNIX-CFD:XAUUSD`)
    if (isIdentStart(ch)) {
      const start = i;
      while (i < len && isIdentPart(input[i])) i += 1;

      // Dukung prefix bursa ber-hyphen eksplisit `BITUNIX-CFD:` agar `-` tidak diparsing sebagai operator pengurangan
      if (
        i < len &&
        input[i] === '-' &&
        input.slice(start, i).toUpperCase() === 'BITUNIX' &&
        input.slice(i, i + 5).toUpperCase() === '-CFD:'
      ) {
        i += 4;
      }

      // Tangkap tanda hubung di dalam ticker Yahoo seperti DX-Y.NYB atau BTC-USD hanya jika tepat diikuti huruf/angka
      if (i < len && input[i] === ':') {
        const prefixUpper = input.slice(start, i).toUpperCase();
        if (!KNOWN_PROVIDER_PREFIXES.has(prefixUpper)) {
          return {
            ok: false,
            error: `Prefix bursa '${prefixUpper}:' di posisi ${start + 1} tidak dikenali`,
            position: start,
          };
        }
        i += 1;
        if (i >= len || /\s/.test(input[i]) || input[i] === ')') {
          return {
            ok: false,
            error: `Lanjutkan mengetik simbol setelah '${prefixUpper}:'`,
            position: i,
            incomplete: true,
          };
        }
        // Izinkan awalan `^` untuk ticker indeks Yahoo seperti YAHOO:^VIX
        if (input[i] === '^') {
          i += 1;
        }
        const tickerStart = i;
        while (i < len && (isIdentPart(input[i]) || (input[i] === '-' && prefixUpper === 'YAHOO' && i + 1 < len && isIdentStart(input[i + 1])))) {
          i += 1;
        }
        // Izinkan `BTC-USD` pada prefix Coinbase / Yahoo / Binance-style bila ada tepat sesudah huruf tanpa spasi
        if (
          i === tickerStart &&
          input[tickerStart] !== undefined
        ) {
          return {
            ok: false,
            error: `Simbol tidak valid setelah '${prefixUpper}:' di posisi ${tickerStart + 1}`,
            position: tickerStart,
          };
        }
        // Cek apakah ini `COINBASE:BTC-USD` (hyphenated crypto ticker eksplisit)
        if (
          (prefixUpper === 'COINBASE' || prefixUpper === 'BITUNIX') &&
          i < len &&
          input[i] === '-' &&
          i + 1 < len &&
          isIdentStart(input[i + 1])
        ) {
          const restStart = i + 1;
          let j = restStart;
          while (j < len && isIdentPart(input[j])) j += 1;
          const restUpper = input.slice(restStart, j).toUpperCase();
          if (NATIVE_SINGLE_VENUE_QUOTES.has(restUpper) || restUpper === 'PERP') {
            i = j;
          }
        }
        tokens.push({ type: 'symbol', raw: input.slice(start, i), start, end: i });
        continue;
      }

      // Tangani ticker dengan strip tanpa spasi khusus `DX-Y.NYB` (Yahoo DXY)
      const rawBeforeHyphen = input.slice(start, i);
      if (
        rawBeforeHyphen.toUpperCase() === 'DX' &&
        i + 2 < len &&
        input.slice(i, i + 2).toUpperCase() === '-Y'
      ) {
        i += 2;
        while (i < len && isIdentPart(input[i])) i += 1;
      }

      tokens.push({ type: 'symbol', raw: input.slice(start, i), start, end: i });
      continue;
    }

    return {
      ok: false,
      error: `Karakter '${ch}' di posisi ${i + 1} tidak didukung dalam formula`,
      position: i,
    };
  }

  return { ok: true, tokens };
}

/**
 * Mengurai simbol tunggal dari token mentah menjadi { explicitProvider?, ticker }.
 */
export function splitExplicitProviderToken(raw: string): { explicitProvider?: string; ticker: string } {
  const colonIdx = raw.indexOf(':');
  if (colonIdx > 0) {
    const prefix = raw.slice(0, colonIdx).toUpperCase();
    if (KNOWN_PROVIDER_PREFIXES.has(prefix)) {
      return {
        explicitProvider: prefix.toLowerCase(),
        ticker: raw.slice(colonIdx + 1),
      };
    }
  }
  return { ticker: raw };
}

function resolveSingleLeg(rawToken: string, explicitProvider?: string, tickerInput?: string): FormulaLegDescriptor {
  const ticker = (tickerInput ?? rawToken).trim();
  const upperTicker = ticker.toUpperCase();

  if (explicitProvider) {
    const rawProv = explicitProvider.toLowerCase();
    const prov = rawProv === 'bitunix_cfd' || rawProv === 'bitunix-cfd' ? 'bitunix-cfd' : rawProv;
    const normSym = prov === 'yahoo' || prov === 'mt5' ? ticker : upperTicker;
    const isMarketHours = prov === 'yahoo' || prov === 'dukascopy' || prov === 'bitunix-cfd' || prov === 'mt5';
    return {
      id: `${prov.toUpperCase()}:${normSym}`,
      raw: rawToken,
      providerId: prov,
      symbol: normSym,
      displayLabel: normSym,
      explicitProvider: true,
      isMarketHoursAsset: isMarketHours,
    };
  }

  const alias = KNOWN_TRADFI_ALIASES[upperTicker];
  if (alias) {
    return {
      id: `${alias.providerId.toUpperCase()}:${alias.symbol}`,
      raw: rawToken,
      providerId: alias.providerId,
      symbol: alias.symbol,
      displayLabel: alias.label || alias.symbol,
      explicitProvider: false,
      isMarketHoursAsset: alias.providerId === 'yahoo',
    };
  }

  if (BARE_CRYPTO_TICKERS.has(upperTicker)) {
    const sym = `${upperTicker}USDT`;
    return {
      id: `BINANCE:${sym}`,
      raw: rawToken,
      providerId: 'binance',
      symbol: sym,
      displayLabel: upperTicker,
      explicitProvider: false,
      isMarketHoursAsset: false,
    };
  }

  // Fallback melalui resolveInstrumentIdentity agar mendukung .JK, =F, ^IXIC, BTCUSDT.P, BTCIDR, dll.
  const ident = resolveInstrumentIdentity(ticker);
  const prov = ident.providerId || 'binance';
  const sym = ident.symbol || upperTicker;
  return {
    id: `${prov.toUpperCase()}:${sym}`,
    raw: rawToken,
    providerId: prov,
    symbol: sym,
    displayLabel: upperTicker,
    explicitProvider: false,
    isMarketHoursAsset: prov === 'yahoo' || prov === 'dukascopy' || prov === 'bitunix-cfd' || prov === 'mt5',
  };
}

function isLikelyCryptoPairRatio(leftRaw: string, rightRaw: string): boolean {
  const left = leftRaw.trim().toUpperCase();
  const right = rightRaw.trim().toUpperCase();
  if (left.includes(':') || right.includes(':')) return false;
  if (!NATIVE_SINGLE_VENUE_QUOTES.has(right)) return false;
  // Bila sisi kiri adalah aset TradFi (misal XAU/USD atau AAPL/USD), perlakukan sebagai rasio bukan pair kripto spot
  const leftAlias = KNOWN_TRADFI_ALIASES[left];
  if (leftAlias && leftAlias.providerId === 'yahoo') return false;
  return true;
}

/**
 * Mendeteksi apakah teks pencarian di SymbolSearchModal mengarah ke mode Formula Sintetis.
 */
export function detectFormulaIntent(query: string): FormulaIntent {
  const raw = query.trim();
  if (!raw) return { isFormula: false, confidence: 'none' };

  if (isFormulaSymbol(raw)) {
    return { isFormula: true, confidence: 'explicit', reason: 'Prefix eksplisit formula:' };
  }

  // Abaikan ticker strip tunggal standar (seperti BTC-USD, DX-Y.NYB, GC=F, ^IXIC)
  if (/^[A-Za-z0-9:^]+-[A-Za-z0-9.]+$/.test(raw) && !raw.includes(' ') && !/[+*\/()]/.test(raw)) {
    return { isFormula: false, confidence: 'none' };
  }

  // Cek operator eksplisit: +, *, (, ), ^ (bukan ^VIX di awal string)
  const hasExplicitBinaryOp = /[+*()]/.test(raw) || /\S\^/.test(raw);
  if (hasExplicitBinaryOp) {
    return { isFormula: true, confidence: 'explicit', reason: 'Mengandung operator matematika eksplisit' };
  }

  // Operator `-` dengan spasi atau antar ekspresi non-ticker (misal SOL - ETH*0.05)
  if (/\s-\s/.test(raw) || /^-[A-Za-z0-9(]/.test(raw)) {
    return { isFormula: true, confidence: 'explicit', reason: 'Mengandung operasi pengurangan atau unary negatif' };
  }

  // Cek ekspresi pembagian `/`
  const slashParts = raw.split('/');
  if (slashParts.length > 2) {
    return { isFormula: true, confidence: 'explicit', reason: 'Mengandung lebih dari satu operator pembagian' };
  }

  if (slashParts.length === 2) {
    const left = slashParts[0].trim();
    const right = slashParts[1].trim();
    if (!left) return { isFormula: false, confidence: 'none' };

    // Dua sisi eksplisit EXCHANGE:SYMBOL atau salah satu berprefix
    if (left.includes(':') || right.includes(':')) {
      return { isFormula: true, confidence: 'explicit', reason: 'Pembagian simbol berprefix bursa' };
    }

    // Pengguna baru mengetik `BTC/` -> tampilkan hint melanjutkan mengetik simbol kedua
    if (!right) {
      return { isFormula: true, confidence: 'ratio', reason: 'Lanjutkan mengetik simbol kedua setelah /' };
    }

    // Pair bursa tunggal normal (BTC/USDT, ETH/BTC, SOL/IDR) tetap masuk pencarian native
    if (isLikelyCryptoPairRatio(left, right)) {
      return { isFormula: false, confidence: 'none' };
    }

    // Rasio lintas aset (BTC/XAU, AAPL/VIX, GLD/BTCUSD, dll.)
    return { isFormula: true, confidence: 'ratio', reason: 'Rasio lintas aset' };
  }

  return { isFormula: false, confidence: 'none' };
}

function formatNumberCanonical(value: number): string {
  return String(value);
}

/**
 * Mencetak AST kembali menjadi string kanonik (`BINANCE:BTCUSDT/YAHOO:GC=F`) atau tampilan manusiawi.
 */
export function serializeFormulaAst(
  node: FormulaAstNode,
  mode: 'canonical' | 'display',
  legMap: Map<string, FormulaLegDescriptor>,
  parentPrecedence = 0
): string {
  const precedenceOf = (n: FormulaAstNode): number => {
    if (n.kind === 'binary') {
      if (n.op === '+' || n.op === '-') return 1;
      if (n.op === '*' || n.op === '/') return 2;
      if (n.op === '^') return 4;
    }
    if (n.kind === 'unary') return 3;
    return 5;
  };

  const wrapIfNeeded = (text: string, prec: number): string =>
    prec < parentPrecedence ? `(${text})` : text;

  if (node.kind === 'number') {
    return formatNumberCanonical(node.value);
  }

  if (node.kind === 'symbol') {
    if (mode === 'canonical') {
      return legMap.get(node.raw)?.id ?? node.raw.toUpperCase();
    }
    return node.raw.toUpperCase();
  }

  if (node.kind === 'unary') {
    const prec = precedenceOf(node);
    const inner = serializeFormulaAst(node.operand, mode, legMap, prec);
    return wrapIfNeeded(`${node.op}${inner}`, prec);
  }

  const prec = precedenceOf(node);
  const rightMinPrec = node.op === '-' || node.op === '/' || node.op === '^' ? prec + 1 : prec;
  const leftMinPrec = node.op === '^' ? prec + 1 : prec;
  const left = serializeFormulaAst(node.left, mode, legMap, leftMinPrec);
  const right = serializeFormulaAst(node.right, mode, legMap, rightMinPrec);
  const sep = mode === 'display' && (node.op === '+' || node.op === '-') ? ` ${node.op} ` : node.op;
  return wrapIfNeeded(`${left}${sep}${right}`, prec);
}

/**
 * Mem-parsing ekspresi formula menjadi AST + daftar leg teresolusi dan string kanonik.
 */
export function parseFormula(rawInput: string): FormulaParseResult {
  const expression = stripFormulaPrefix(rawInput);
  if (!expression) {
    return { ok: false, error: 'Masukkan ekspresi formula (contoh: BTC/XAU)', incomplete: true };
  }

  const tokResult = tokenizeFormula(expression);
  if (!tokResult.ok) return tokResult;

  const { tokens } = tokResult;
  if (tokens.length === 0) {
    return { ok: false, error: 'Masukkan ekspresi formula (contoh: BTC/XAU)', incomplete: true };
  }

  let cursor = 0;

  const peek = () => tokens[cursor];
  const consume = () => tokens[cursor++];

  const parseAdditive = (depth: number): FormulaAstNode => {
    if (depth > MAX_FORMULA_AST_DEPTH) {
      throw { message: `Kedalaman ekspresi melebihi batas maksimal ${MAX_FORMULA_AST_DEPTH}` };
    }
    let left = parseMultiplicative(depth + 1);
    while (true) {
      const t = peek();
      if (t && t.type === 'op' && (t.op === '+' || t.op === '-')) {
        consume();
        const right = parseMultiplicative(depth + 1);
        left = { kind: 'binary', op: t.op, left, right };
      } else {
        break;
      }
    }
    return left;
  };

  const parseMultiplicative = (depth: number): FormulaAstNode => {
    if (depth > MAX_FORMULA_AST_DEPTH) {
      throw { message: `Kedalaman ekspresi melebihi batas maksimal ${MAX_FORMULA_AST_DEPTH}` };
    }
    let left = parseUnary(depth + 1);
    while (true) {
      const t = peek();
      if (t && t.type === 'op' && (t.op === '*' || t.op === '/')) {
        consume();
        const right = parseUnary(depth + 1);
        left = { kind: 'binary', op: t.op, left, right };
      } else {
        break;
      }
    }
    return left;
  };

  const parseUnary = (depth: number): FormulaAstNode => {
    if (depth > MAX_FORMULA_AST_DEPTH) {
      throw { message: `Kedalaman ekspresi melebihi batas maksimal ${MAX_FORMULA_AST_DEPTH}` };
    }
    const t = peek();
    if (t && t.type === 'op' && (t.op === '+' || t.op === '-')) {
      consume();
      const operand = parseUnary(depth + 1);
      return { kind: 'unary', op: t.op, operand };
    }
    return parsePower(depth + 1);
  };

  const parsePower = (depth: number): FormulaAstNode => {
    if (depth > MAX_FORMULA_AST_DEPTH) {
      throw { message: `Kedalaman ekspresi melebihi batas maksimal ${MAX_FORMULA_AST_DEPTH}` };
    }
    const base = parsePrimary(depth + 1);
    const t = peek();
    if (t && t.type === 'op' && t.op === '^') {
      consume();
      // Right-associative: a^b^c === a^(b^c)
      const exponent = parseUnary(depth + 1);
      return { kind: 'binary', op: '^', left: base, right: exponent };
    }
    return base;
  };

  const parsePrimary = (depth: number): FormulaAstNode => {
    if (depth > MAX_FORMULA_AST_DEPTH) {
      throw { message: `Kedalaman ekspresi melebihi batas maksimal ${MAX_FORMULA_AST_DEPTH}` };
    }
    const t = peek();
    if (!t) {
      const last = tokens[tokens.length - 1];
      if (last?.type === 'op') {
        throw {
          message: `Operator '${last.op}' di akhir ekspresi belum lengkap`,
          position: last.start,
          incomplete: true,
        };
      }
      throw {
        message: 'Ekspresi formula belum lengkap',
        position: expression.length,
        incomplete: true,
      };
    }

    if (t.type === 'number') {
      consume();
      return { kind: 'number', value: t.value };
    }

    if (t.type === 'symbol') {
      consume();
      const { explicitProvider, ticker } = splitExplicitProviderToken(t.raw);
      return {
        kind: 'symbol',
        raw: t.raw,
        ...(explicitProvider ? { explicitProvider } : {}),
        ticker,
      };
    }

    if (t.type === 'lparen') {
      consume();
      if (!peek()) {
        throw {
          message: `Tanda kurung '(' di posisi ${t.start + 1} belum ditutup`,
          position: t.start,
          incomplete: true,
        };
      }
      const expr = parseAdditive(depth + 1);
      const closing = peek();
      if (!closing || closing.type !== 'rparen') {
        throw {
          message: `Tanda kurung '(' di posisi ${t.start + 1} belum ditutup`,
          position: t.start,
          incomplete: true,
        };
      }
      consume();
      return expr;
    }

    throw {
      message: `Token tidak terduga di posisi ${t.start + 1}`,
      position: t.start,
    };
  };

  let ast: FormulaAstNode;
  try {
    ast = parseAdditive(0);
    if (cursor < tokens.length) {
      const leftover = tokens[cursor];
      if (leftover.type === 'rparen') {
        return {
          ok: false,
          error: `Tanda kurung ')' berlebih di posisi ${leftover.start + 1}`,
          position: leftover.start,
        };
      }
      return {
        ok: false,
        error: `Operator hilang sebelum '${leftover.type === 'symbol' || leftover.type === 'number' ? leftover.raw : '('}' di posisi ${leftover.start + 1}`,
        position: leftover.start,
      };
    }
  } catch (err: any) {
    return {
      ok: false,
      error: err?.message || 'Formula tidak valid',
      position: err?.position,
      incomplete: Boolean(err?.incomplete),
    };
  }

  // Kumpulkan & resolusi seluruh leg simbol unik
  const legByRaw = new Map<string, FormulaLegDescriptor>();
  const uniqueLegById = new Map<string, FormulaLegDescriptor>();

  const collectLegs = (node: FormulaAstNode) => {
    if (node.kind === 'symbol') {
      if (!legByRaw.has(node.raw)) {
        const leg = resolveSingleLeg(node.raw, node.explicitProvider, node.ticker);
        legByRaw.set(node.raw, leg);
        if (!uniqueLegById.has(leg.id)) {
          uniqueLegById.set(leg.id, leg);
        }
      }
      return;
    }
    if (node.kind === 'unary') {
      collectLegs(node.operand);
      return;
    }
    if (node.kind === 'binary') {
      collectLegs(node.left);
      collectLegs(node.right);
    }
  };

  collectLegs(ast);

  const legs = Array.from(uniqueLegById.values());
  if (legs.length === 0) {
    return {
      ok: false,
      error: 'Formula harus menyertakan minimal satu simbol pasar',
      incomplete: true,
    };
  }
  if (legs.length > MAX_FORMULA_LEGS) {
    return {
      ok: false,
      error: `Maksimal ${MAX_FORMULA_LEGS} simbol dalam satu formula (ditemukan ${legs.length})`,
    };
  }

  const canonicalExpression = serializeFormulaAst(ast, 'canonical', legByRaw);
  const displayExpression = serializeFormulaAst(ast, 'display', legByRaw);
  const legRawMap: Record<string, string> = {};
  for (const [rawKey, leg] of legByRaw.entries()) {
    legRawMap[rawKey] = leg.id;
  }

  return {
    ok: true,
    expression,
    canonicalExpression,
    canonicalSymbol: formatFormulaSymbol(canonicalExpression),
    displayExpression,
    ast,
    legs,
    legRawMap,
  };
}

/**
 * Mengembalikan peta `rawToken -> leg.id` yang sudah dihitung saat `parseFormula`.
 */
export function buildFormulaLegRawMap(parsed: ParsedFormula): Map<string, string> {
  return new Map(Object.entries(parsed.legRawMap));
}
