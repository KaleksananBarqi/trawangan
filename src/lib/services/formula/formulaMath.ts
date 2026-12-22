/**
 * Formula Math - Penyelarasan Timestamp Carry-Forward & Sintesis OHLC Interval Arithmetic
 * Menghitung open/close secara eksak dan high/low menggunakan propagasi interval [min, max]
 * agar rasio (A/B) dan selisih (A-B) memiliki wick yang akurat secara matematis.
 */

import type { FormulaAstNode } from './formulaExpressionEngine';

export interface OhlcBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface AlignedLegBar extends OhlcBar {
  carriedForward: boolean;
}

export interface AlignedRow {
  time: number;
  bars: Record<string, AlignedLegBar>;
}

export interface SynthesizedFormulaBar extends OhlcBar {
  hasCarriedForwardLeg: boolean;
}

/**
 * Menyelaraskan beberapa seri bar ke timeline union berbasis batas pembukaan bar (`timeframeMs`).
 * Leg yang pasarnya sedang tutup menggunakan carry-forward close terakhir (flat OHLC).
 * Bar sebelum semua leg memiliki minimal 1 data awal dilewati agar sisi kiri bebas NaN.
 */
export function alignLegSeries(
  seriesByLegId: Record<string, OhlcBar[]>,
  timeframeMs: number
): AlignedRow[] {
  const legIds = Object.keys(seriesByLegId);
  if (legIds.length === 0) return [];

  const safeTfMs = timeframeMs > 0 ? timeframeMs : 60_000;
  const bucketMaps = new Map<string, Map<number, OhlcBar>>();
  const allTimestamps = new Set<number>();

  for (const id of legIds) {
    const map = new Map<number, OhlcBar>();
    const rawBars = seriesByLegId[id] || [];
    for (const bar of rawBars) {
      if (!bar || !Number.isFinite(bar.time) || !Number.isFinite(bar.close)) continue;
      const bucket = Math.floor(bar.time / safeTfMs) * safeTfMs;
      map.set(bucket, {
        time: bucket,
        open: Number.isFinite(bar.open) ? bar.open : bar.close,
        high: Number.isFinite(bar.high) ? bar.high : Math.max(bar.open, bar.close),
        low: Number.isFinite(bar.low) ? bar.low : Math.min(bar.open, bar.close),
        close: bar.close,
        volume: Number.isFinite(bar.volume) ? bar.volume : 0,
      });
      allTimestamps.add(bucket);
    }
    bucketMaps.set(id, map);
  }

  const sortedTimes = Array.from(allTimestamps).sort((a, b) => a - b);
  const lastClose = new Map<string, number>();
  const rows: AlignedRow[] = [];

  for (const t of sortedTimes) {
    const bars: Record<string, AlignedLegBar> = {};
    let missingAny = false;

    for (const id of legIds) {
      const nativeBar = bucketMaps.get(id)?.get(t);
      if (nativeBar) {
        lastClose.set(id, nativeBar.close);
        bars[id] = { ...nativeBar, carriedForward: false };
      } else if (lastClose.has(id)) {
        const prevC = lastClose.get(id)!;
        bars[id] = {
          time: t,
          open: prevC,
          high: prevC,
          low: prevC,
          close: prevC,
          volume: 0,
          carriedForward: true,
        };
      } else {
        missingAny = true;
      }
    }

    if (!missingAny) {
      rows.push({ time: t, bars });
    }
  }

  return rows;
}

/**
 * Mengevaluasi AST pada satu peta harga skalar (`open` atau `close`).
 */
export function evaluateFormulaScalar(
  node: FormulaAstNode,
  pricesByRaw: Record<string, number>,
  rawToLegId?: Map<string, string>
): number {
  if (node.kind === 'number') return node.value;

  if (node.kind === 'symbol') {
    const direct = pricesByRaw[node.raw];
    if (direct !== undefined) return direct;
    const legId = rawToLegId?.get(node.raw);
    if (legId !== undefined && pricesByRaw[legId] !== undefined) {
      return pricesByRaw[legId];
    }
    return NaN;
  }

  if (node.kind === 'unary') {
    const val = evaluateFormulaScalar(node.operand, pricesByRaw, rawToLegId);
    return node.op === '-' ? -val : val;
  }

  const l = evaluateFormulaScalar(node.left, pricesByRaw, rawToLegId);
  const r = evaluateFormulaScalar(node.right, pricesByRaw, rawToLegId);
  if (!Number.isFinite(l) || !Number.isFinite(r)) return NaN;

  switch (node.op) {
    case '+':
      return l + r;
    case '-':
      return l - r;
    case '*':
      return l * r;
    case '/':
      return r === 0 ? NaN : l / r;
    case '^': {
      const res = Math.pow(l, r);
      return Number.isFinite(res) ? res : NaN;
    }
  }
}

type Interval = [number, number];

function evalInterval(
  node: FormulaAstNode,
  rangesByLegId: Record<string, Interval>,
  rawToLegId?: Map<string, string>
): Interval | null {
  if (node.kind === 'number') {
    return [node.value, node.value];
  }

  if (node.kind === 'symbol') {
    const direct = rangesByLegId[node.raw];
    if (direct) return direct;
    const legId = rawToLegId?.get(node.raw);
    return legId ? rangesByLegId[legId] ?? null : null;
  }

  if (node.kind === 'unary') {
    const inner = evalInterval(node.operand, rangesByLegId, rawToLegId);
    if (!inner) return null;
    return node.op === '-' ? [-inner[1], -inner[0]] : inner;
  }

  const left = evalInterval(node.left, rangesByLegId, rawToLegId);
  const right = evalInterval(node.right, rangesByLegId, rawToLegId);
  if (!left || !right) return null;

  const [a, b] = left;
  const [c, d] = right;

  let lo: number;
  let hi: number;

  switch (node.op) {
    case '+':
      lo = a + c;
      hi = b + d;
      break;
    case '-':
      lo = a - d;
      hi = b - c;
      break;
    case '*': {
      const corners = [a * c, a * d, b * c, b * d];
      lo = Math.min(...corners);
      hi = Math.max(...corners);
      break;
    }
    case '/': {
      // Hindari pembagian nol di dalam interval penyebut
      if (c <= 0 && d >= 0) return null;
      const corners = [a / c, a / d, b / c, b / d];
      lo = Math.min(...corners);
      hi = Math.max(...corners);
      break;
    }
    case '^': {
      // Pangkat eksak bila eksponen konstan atau basis positif
      const candidates: number[] = [Math.pow(a, c), Math.pow(a, d), Math.pow(b, c), Math.pow(b, d)];
      // Bila eksponen bilangan genap dan interval basis melewati 0, nilai minimum bisa 0
      if (c === d && Number.isInteger(c) && c > 0 && c % 2 === 0 && a <= 0 && b >= 0) {
        candidates.push(0);
      }
      const finite = candidates.filter((v) => Number.isFinite(v));
      if (finite.length === 0) return null;
      lo = Math.min(...finite);
      hi = Math.max(...finite);
      break;
    }
  }

  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return null;
  return [lo, hi];
}

/**
 * Mensintesis seri OHLC dari AST formula dan baris yang telah diselaraskan.
 * Menggunakan interval arithmetic untuk memastikan batas wick `high`/`low` akurat pada pembagian & pengurangan.
 */
export function synthesizeFormulaBars(
  ast: FormulaAstNode,
  alignedRows: AlignedRow[],
  rawToLegId?: Map<string, string>
): SynthesizedFormulaBar[] {
  const result: SynthesizedFormulaBar[] = [];

  for (const row of alignedRows) {
    const openMap: Record<string, number> = {};
    const closeMap: Record<string, number> = {};
    const rangeMap: Record<string, Interval> = {};
    let hasCarriedForwardLeg = false;

    for (const [legId, bar] of Object.entries(row.bars)) {
      openMap[legId] = bar.open;
      closeMap[legId] = bar.close;
      const lo = Math.min(bar.low, bar.open, bar.close);
      const hi = Math.max(bar.high, bar.open, bar.close);
      rangeMap[legId] = [lo, hi];
      if (bar.carriedForward) hasCarriedForwardLeg = true;
    }

    const open = evaluateFormulaScalar(ast, openMap, rawToLegId);
    const close = evaluateFormulaScalar(ast, closeMap, rawToLegId);
    if (!Number.isFinite(open) || !Number.isFinite(close)) continue;

    const bounds = evalInterval(ast, rangeMap, rawToLegId);
    if (!bounds) continue;

    const high = Math.max(open, close, bounds[1]);
    const low = Math.min(open, close, bounds[0]);
    if (!Number.isFinite(high) || !Number.isFinite(low)) continue;

    result.push({
      time: row.time,
      open,
      high,
      low,
      close,
      volume: 0,
      hasCarriedForwardLeg,
    });
  }

  return result;
}
