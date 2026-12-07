/**
 * Helper Murni ContextZoneLayout — Deduplikasi, Anti-Tindih Entry Zone, & Seleksi Zona Kunci untuk Chart
 *
 * Memisahkan logika tata letak visual agar `plan.contextZones` hasil parser tetap utuh
 * sementara kotak yang digambar ke kanvas rapi, bebas tumpang-tindih ekstrem, dan terurut.
 */

import { inferZonePolarity, type ContextZone, type ZonePolarity } from './planParserService';

export const MAX_DEFAULT_CONTEXT_ZONES = 5;
export const OVERLAP_MERGE_THRESHOLD = 0.75;
export const CONTEXT_ZONE_RIGHT_EXTENSION_BARS = 18;

export interface PriceRange {
  low: number;
  high: number;
}

export interface PreparedContextZone extends PriceRange {
  label: string;
  polarity: ZonePolarity;
  sourceLabels: string[];
}

export interface PrepareContextZonesOptions {
  entryZone?: PriceRange | null;
  corridorLow?: number;
  corridorHigh?: number;
  entryPrice?: number;
  maxZones?: number;
}

/**
 * Menormalkan pasangan batas harga agar selalu memenuhi `low <= high`.
 */
export function normalizePriceRange(a: number, b: number): PriceRange {
  return a <= b ? { low: a, high: b } : { low: b, high: a };
}

/**
 * Menghitung rasio tumpang-tindih dua rentang harga terhadap rentang yang lebih sempit (0..1).
 */
export function computePriceRangeOverlapRatio(
  aLow: number,
  aHigh: number,
  bLow: number,
  bHigh: number
): number {
  const rA = normalizePriceRange(aLow, aHigh);
  const rB = normalizePriceRange(bLow, bHigh);

  const spanA = rA.high - rA.low;
  const spanB = rB.high - rB.low;
  const tol = Math.max(1e-6, Math.max(Math.abs(rA.low), Math.abs(rB.low)) * 1e-5);

  if (spanA <= 1e-9 && spanB <= 1e-9) {
    return Math.abs(rA.low - rB.low) <= tol ? 1 : 0;
  }
  if (spanA <= 1e-9) {
    return rA.low >= rB.low - tol && rA.low <= rB.high + tol ? 1 : 0;
  }
  if (spanB <= 1e-9) {
    return rB.low >= rA.low - tol && rB.low <= rA.high + tol ? 1 : 0;
  }

  const intersection = Math.max(0, Math.min(rA.high, rB.high) - Math.max(rA.low, rB.low));
  if (intersection <= 0) return 0;

  return Math.min(1, intersection / Math.min(spanA, spanB));
}

function formatMergedZoneLabels(labels: string[]): string {
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const raw of labels) {
    const clean = raw.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(clean);
  }
  if (unique.length === 0) return 'FVG Zone';
  if (unique.length <= 2) return unique.join(' · ');
  return `${unique[0]} · ${unique[1]} +${unique.length - 2}`;
}

function scoreZoneRelevance(
  zone: PreparedContextZone,
  corridor: PriceRange | null,
  entryPrice?: number
): number {
  let score = 0;

  if (corridor) {
    if (zone.high >= corridor.low && zone.low <= corridor.high) {
      score += 40;
    }
    if (typeof entryPrice === 'number' && Number.isFinite(entryPrice) && entryPrice > 0) {
      const mid = (zone.low + zone.high) / 2;
      const dist = Math.abs(mid - entryPrice);
      const span = Math.max(1e-9, corridor.high - corridor.low);
      score += Math.max(0, 30 - (dist / span) * 30);
    }
  }

  const combined = zone.sourceLabels.join(' ').toUpperCase();
  if (/\b(1W|W1|1D|D1|4H|H4|HTF)\b/.test(combined)) {
    score += 20;
  } else if (/\b(1H|H1|2H|MTF)\b/.test(combined)) {
    score += 12;
  } else if (/\b(15M|30M|5M)\b/.test(combined)) {
    score += 5;
  }

  if (/\b(OB|ORDER\s*BLOCK|FVG|SUPPLY|DEMAND)\b/.test(combined)) {
    score += 8;
  } else if (/\b(IDM|INDUCEMENT)\b/.test(combined)) {
    score += 2;
  }

  return score;
}

/**
 * Menyiapkan daftar context zone untuk dirender ke kanvas chart:
 * 1. Lewati zona yang tumpang-tindih >= 75% dengan Entry Zone (jika ada).
 * 2. Gabungkan klaster zona yang tumpang-tindih >= 75% dan buang duplikat label persis.
 * 3. Batasi jumlah zona default (maks 5) berdasarkan relevansi koridor & bobot timeframe/POI.
 */
export function prepareContextZonesForChart(
  zones: ReadonlyArray<ContextZone> | null | undefined,
  options: PrepareContextZonesOptions = {}
): PreparedContextZone[] {
  if (!Array.isArray(zones) || zones.length === 0) return [];

  const maxZones =
    typeof options.maxZones === 'number' && options.maxZones > 0
      ? Math.floor(options.maxZones)
      : MAX_DEFAULT_CONTEXT_ZONES;

  const entryZone = options.entryZone
    ? normalizePriceRange(options.entryZone.low, options.entryZone.high)
    : null;
  const corridor =
    typeof options.corridorLow === 'number' &&
    typeof options.corridorHigh === 'number' &&
    Number.isFinite(options.corridorLow) &&
    Number.isFinite(options.corridorHigh)
      ? normalizePriceRange(options.corridorLow, options.corridorHigh)
      : null;

  const clusters: Array<PriceRange & { labels: string[]; polarity: ZonePolarity }> = [];

  for (const raw of zones) {
    if (!raw || typeof raw.low !== 'number' || typeof raw.high !== 'number') continue;
    if (!Number.isFinite(raw.low) || !Number.isFinite(raw.high)) continue;

    const range = normalizePriceRange(raw.low, raw.high);
    const label = (raw.label || 'FVG Zone').trim();
    const pol: ZonePolarity = raw.polarity || inferZonePolarity(label);

    if (
      entryZone &&
      computePriceRangeOverlapRatio(range.low, range.high, entryZone.low, entryZone.high) >=
        OVERLAP_MERGE_THRESHOLD
    ) {
      continue;
    }

    const existing = clusters.find(
      (c) => computePriceRangeOverlapRatio(range.low, range.high, c.low, c.high) >= OVERLAP_MERGE_THRESHOLD
    );

    if (existing) {
      existing.low = Math.min(existing.low, range.low);
      existing.high = Math.max(existing.high, range.high);
      existing.labels.push(label);
      if (existing.polarity === 'neutral' && pol !== 'neutral') {
        existing.polarity = pol;
      }
    } else {
      clusters.push({
        low: range.low,
        high: range.high,
        labels: [label],
        polarity: pol,
      });
    }
  }

  const prepared: PreparedContextZone[] = clusters.map((c) => ({
    label: formatMergedZoneLabels(c.labels),
    low: c.low,
    high: c.high,
    polarity: c.polarity,
    sourceLabels: c.labels,
  }));

  if (prepared.length <= maxZones) {
    return prepared.sort((a, b) => b.high - a.high);
  }

  return prepared
    .map((zone, idx) => ({
      zone,
      idx,
      score: scoreZoneRelevance(zone, corridor, options.entryPrice),
    }))
    .sort((a, b) => b.score - a.score || a.idx - b.idx)
    .slice(0, maxZones)
    .map((item) => item.zone)
    .sort((a, b) => b.high - a.high);
}
