/**
 * macroEventStripLayout.ts — Kalkulasi Layout Murni untuk Macro Event Strip
 *
 * Modul tanpa dependensi DOM untuk:
 * 1. Memproyeksikan timestamp acara makroekonomi ke koordinat pixel X pada area plot.
 * 2. Mengelompokkan (clustering) acara yang berdekatan secara horizontal (< 18px).
 * 3. Menentukan kepadatan tampilan adaptif (mini-chip saat zoom lega vs dot solid saat padat).
 * 4. Menjaga posisi popover detail tetap berada di dalam batas viewport plot.
 */

import type { MacroCalendarEvent, MacroImpact } from './timelineMarksController';
import { formatShortEventName } from './macroEventsService';

export type MacroStripDisplayMode = 'chip' | 'dot';

export interface MacroEventStripCluster {
  id: string;
  x: number;
  timestamp: number;
  impact: MacroImpact;
  hasHighImpact: boolean;
  events: MacroCalendarEvent[];
  displayMode: MacroStripDisplayMode;
  chipLabel: string;
}

export interface MacroEventStripLayoutOptions {
  plotWidth: number;
  getTimeX: (timestamp: number) => number | null;
  clusterThresholdPx?: number;
  chipMinSpacingPx?: number;
  edgePaddingPx?: number;
}

const IMPACT_RANK: Record<MacroImpact, number> = {
  high: 3,
  medium: 2,
  low: 1
};

function compareByPriority(a: MacroCalendarEvent, b: MacroCalendarEvent): number {
  const rankDiff = (IMPACT_RANK[b.impact] ?? 0) - (IMPACT_RANK[a.impact] ?? 0);
  if (rankDiff !== 0) return rankDiff;
  return a.timestamp - b.timestamp;
}

/**
 * Menyusun label ringkas untuk mini-chip (misal: "US · CPI", "FOMC", "US · NFP +2").
 * Bebas em-dash sesuai aturan DESIGN.md (R-02).
 */
export function buildMacroChipLabel(events: readonly MacroCalendarEvent[]): string {
  if (!events || events.length === 0) return '';
  const primary = events[0];
  const shortName = formatShortEventName(primary.title);
  const country = primary.country?.trim().toUpperCase();

  // Hindari pengulangan kode negara bila sudah tercakup di shortName (misal "US CPI")
  const hasCountryPrefix =
    Boolean(country) &&
    (shortName.toUpperCase().startsWith(`${country} `) || shortName.toUpperCase() === country);

  const base =
    country && country.length <= 3 && !hasCountryPrefix
      ? `${country} · ${shortName}`
      : shortName;

  return events.length > 1 ? `${base} +${events.length - 1}` : base;
}

/**
 * Menghitung daftar cluster untuk dirender pada MacroEventStripOverlay.
 */
export function computeMacroEventStripLayout(
  events: readonly MacroCalendarEvent[],
  options: MacroEventStripLayoutOptions
): MacroEventStripCluster[] {
  const {
    plotWidth,
    getTimeX,
    clusterThresholdPx = 18,
    chipMinSpacingPx = 72,
    edgePaddingPx = 8
  } = options;

  if (!Array.isArray(events) || events.length === 0 || plotWidth <= edgePaddingPx * 2) {
    return [];
  }

  // 1. Proyeksikan seluruh event dan saring yang berada di dalam rentang plot aktif
  const projected: Array<{ event: MacroCalendarEvent; x: number }> = [];
  const minX = edgePaddingPx;
  const maxX = plotWidth - edgePaddingPx;

  for (const event of events) {
    if (!event || !Number.isFinite(event.timestamp)) continue;
    const x = getTimeX(event.timestamp);
    if (typeof x !== 'number' || !Number.isFinite(x) || x < minX || x > maxX) continue;
    projected.push({ event, x });
  }

  if (projected.length === 0) return [];

  // Urutkan kiri-ke-kanan berdasarkan posisi X agar pengelompokan stabil
  projected.sort((a, b) => a.x - b.x || a.event.timestamp - b.event.timestamp);

  // 2. Pengelompokan horizontal berbasis ambang jarak pixel (< clusterThresholdPx)
  const rawClusters: Array<{ anchorX: number; sumX: number; items: MacroCalendarEvent[] }> = [];
  for (const entry of projected) {
    const last = rawClusters[rawClusters.length - 1];
    if (last && Math.abs(entry.x - last.anchorX) < clusterThresholdPx) {
      last.items.push(entry.event);
      last.sumX += entry.x;
    } else {
      rawClusters.push({
        anchorX: entry.x,
        sumX: entry.x,
        items: [entry.event]
      });
    }
  }

  // 3. Bentuk objek cluster terurut prioritas
  const clusters: MacroEventStripCluster[] = rawClusters.map((raw) => {
    const sortedEvents = [...raw.items].sort(compareByPriority);
    const primary = sortedEvents[0];
    const centerX = Math.round(raw.sumX / raw.items.length);
    const hasHighImpact = sortedEvents.some((e) => e.impact === 'high');
    const impact: MacroImpact = primary.impact;

    return {
      id: `${primary.id}_${sortedEvents.length}`,
      x: Math.max(minX, Math.min(maxX, centerX)),
      timestamp: primary.timestamp,
      impact,
      hasHighImpact,
      events: sortedEvents,
      displayMode: 'dot',
      chipLabel: buildMacroChipLabel(sortedEvents)
    };
  });

  // 4. Penentuan mode adaptif: mini-chip hanya untuk High Impact saat jarak tetangga cukup lega
  const chipSafeEdge = 44;
  for (let i = 0; i < clusters.length; i += 1) {
    const current = clusters[i];
    if (!current.hasHighImpact) {
      current.displayMode = 'dot';
      continue;
    }

    const prev = i > 0 ? clusters[i - 1] : null;
    const next = i < clusters.length - 1 ? clusters[i + 1] : null;
    const distPrev = prev ? current.x - prev.x : Infinity;
    const distNext = next ? next.x - current.x : Infinity;
    const insideChipBounds = current.x >= chipSafeEdge && current.x <= plotWidth - chipSafeEdge;

    if (insideChipBounds && distPrev >= chipMinSpacingPx && distNext >= chipMinSpacingPx) {
      current.displayMode = 'chip';
    } else {
      current.displayMode = 'dot';
    }
  }

  return clusters;
}

/**
 * Menjaga posisi horizontal popover detail agar tidak terpotong tepi kiri/kanan plot.
 */
export function clampPopoverLeft(
  anchorX: number,
  popoverWidth: number,
  plotWidth: number,
  margin: number = 8
): number {
  const ideal = Math.round(anchorX - popoverWidth / 2);
  const maxLeft = Math.max(margin, Math.round(plotWidth - popoverWidth - margin));
  return Math.max(margin, Math.min(maxLeft, ideal));
}
