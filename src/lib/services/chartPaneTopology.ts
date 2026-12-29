/**
 * chartPaneTopology.ts
 *
 * Mengenkapsulasi pembacaan keanggotaan indikator per-pane, pencocokan deterministik,
 * serta rekonsiliasi topologi pane (penggabungan indikator seperti QT + Stochastic,
 * perpindahan ke/dari main price pane, dan penyelarasan urutan study pane).
 */

import type { PaneIndicatorMember, PaneLayoutEntry } from '../types/market';

/**
 * Membangun peta `indicatorId -> nativeType` untuk seluruh indikator native aktif pada satu chart.
 */
export function buildNativeTypeMap(chart: any): Map<string, string> {
  const map = new Map<string, string>();
  if (typeof chart?.indicators !== 'function') return map;
  try {
    for (const ind of Array.from(chart.indicators() || []) as any[]) {
      if (ind?.id && typeof ind.nativeType === 'string' && ind.nativeType.length > 0) {
        map.set(ind.id, ind.nativeType);
      }
    }
  } catch (_) {}
  return map;
}

/**
 * Normalisasi nama dasar indikator dengan menghapus suffix parameter dinamis dalam tanda kurung di akhir
 * (contoh: "Stochastic (14, 3, 3)" -> "stochastic").
 */
export function normalizeIndicatorBaseTitle(raw?: string | null): string {
  let cleaned = String(raw || '').trim();
  while (cleaned.length > 0) {
    const next = cleaned.replace(/\s*\([^()]*\)\s*$/, '').trim();
    if (next === cleaned) break;
    cleaned = next;
  }
  return cleaned.replace(/\s+/g, ' ').toLowerCase();
}

type PaneLiveItem = { id?: string; title?: string; shorttitle?: string };

function matchesExactTitle(item: PaneLiveItem, targetTitle: string): boolean {
  if (!targetTitle) return false;
  const t1 = String(item.title || '').trim();
  const t2 = String(item.shorttitle || '').trim();
  return t1 === targetTitle || t2 === targetTitle;
}

function matchesBaseTitle(item: PaneLiveItem, targetBase: string): boolean {
  if (!targetBase) return false;
  const b1 = normalizeIndicatorBaseTitle(item.title);
  const b2 = normalizeIndicatorBaseTitle(item.shorttitle);
  return b1 === targetBase || b2 === targetBase;
}

/**
 * Memeriksa apakah sebuah item indikator live pada pane cocok dengan anggota target `PaneIndicatorMember`.
 * Urutan prioritas:
 * 1. `nativeType` exact match
 * 2. `title` / `shorttitle` exact match
 * 3. Normalized base title tanpa suffix parameter dalam tanda kurung (hanya jika tidak ambigu pada `candidates`).
 */
export function matchesPaneMember(
  item: PaneLiveItem | null | undefined,
  member: PaneIndicatorMember,
  nativeTypeById: Map<string, string>,
  candidates?: PaneLiveItem[]
): boolean {
  if (!item) return false;
  if (member.nativeType && item.id && nativeTypeById.get(item.id) === member.nativeType) {
    return true;
  }
  const targetTitle = (member.title || '').trim();
  if (!targetTitle) return false;
  if (matchesExactTitle(item, targetTitle)) {
    return true;
  }

  const targetBase = normalizeIndicatorBaseTitle(targetTitle);
  if (!targetBase || !matchesBaseTitle(item, targetBase)) {
    return false;
  }

  if (Array.isArray(candidates)) {
    // Jika ada kandidat exact match lain atau lebih dari satu kandidat base title, tolak fallback ambigu
    if (candidates.some((cand) => cand && matchesExactTitle(cand, targetTitle))) {
      return false;
    }
    const baseMatches = candidates.filter((cand) => cand && matchesBaseTitle(cand, targetBase));
    return baseMatches.length === 1;
  }

  return true;
}

/**
 * Mencari indeks item live terbaik untuk satu `PaneIndicatorMember` berdasarkan prioritas 3 tahap.
 */
function findBestMemberMatchIndex(
  items: PaneLiveItem[],
  member: PaneIndicatorMember,
  nativeTypeById: Map<string, string>,
  usedIndexes: Set<number>
): number {
  const available = items.filter((_, i) => !usedIndexes.has(i));

  // Tahap 1: nativeType exact
  if (member.nativeType) {
    const idx = items.findIndex(
      (item, i) => !usedIndexes.has(i) && Boolean(item?.id) && nativeTypeById.get(item.id!) === member.nativeType
    );
    if (idx >= 0) return idx;
  }

  // Tahap 2: title / shorttitle exact
  const targetTitle = (member.title || '').trim();
  if (targetTitle) {
    const idx = items.findIndex(
      (item, i) => !usedIndexes.has(i) && matchesExactTitle(item, targetTitle)
    );
    if (idx >= 0) return idx;
  }

  // Tahap 3: normalized base title hanya jika unik di antara kandidat tersedia
  const targetBase = normalizeIndicatorBaseTitle(targetTitle);
  if (targetBase) {
    const matchingAvailable = available.filter((cand) => matchesBaseTitle(cand, targetBase));
    if (matchingAvailable.length === 1) {
      const targetCand = matchingAvailable[0];
      return items.findIndex((item, i) => !usedIndexes.has(i) && item === targetCand);
    }
  }

  return -1;
}

/**
 * Mengekstrak daftar anggota indikator target untuk satu entri `PaneLayoutEntry`
 * (mendukung skema v2 dengan `indicators` maupun fallback signature lama `A|B`).
 */
export function extractPaneMembers(entry: PaneLayoutEntry): PaneIndicatorMember[] {
  if (!entry) return [];
  if (Array.isArray(entry.indicators) && entry.indicators.length > 0) {
    return entry.indicators
      .map((m) => ({
        title: String(m?.title || m?.nativeType || '').trim(),
        ...(m?.nativeType ? { nativeType: m.nativeType } : {}),
        ownScale: Boolean(m?.ownScale),
      }))
      .filter((m) => m.title.length > 0 || Boolean(m.nativeType));
  }

  const sig = (entry.signature || '').trim();
  if (!sig || sig === 'price' || sig.startsWith('study:') || sig === 'study:empty') {
    return [];
  }

  return sig
    .split('|')
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    .map((title, idx) => ({
      title,
      ownScale: idx > 0,
    }));
}

/**
 * Memeriksa apakah seluruh indikator anggota target sudah termuat di `chart.panes.list()`.
 */
export function arePaneTargetMembersReady(
  chart: any,
  targetMembers: PaneIndicatorMember[]
): boolean {
  if (targetMembers.length === 0) return true;
  const listed = typeof chart?.panes?.list === 'function' ? chart.panes.list() || [] : null;
  if (!listed || listed.length === 0) return false;

  const nativeTypeById = buildNativeTypeMap(chart);
  const availableItems: Array<{ id?: string; title?: string; shorttitle?: string }> = [];
  for (const p of listed) {
    for (const it of p?.indicators || []) {
      if (it) availableItems.push(it);
    }
  }

  const usedIndexes = new Set<number>();
  for (const member of targetMembers) {
    const idx = findBestMemberMatchIndex(availableItems, member, nativeTypeById, usedIndexes);
    if (idx < 0) return false;
    usedIndexes.add(idx);
  }
  return true;
}

/**
 * Memeriksa apakah keanggotaan pane live menyimpang dari `entries` yang diinginkan
 * (misalnya indikator gabungan QT+Stochastic terpecah kembali pasca remount saat ganti simbol/timeframe/toggle),
 * tanpa menganggap indikator baru di study pane terpisah sebagai drift.
 */
export function hasPaneTopologyDrift(chart: any, entries: PaneLayoutEntry[]): boolean {
  if (!Array.isArray(entries) || entries.length === 0) return false;
  const listed = typeof chart?.panes?.list === 'function' ? chart.panes.list() || [] : null;
  if (!listed || listed.length === 0) return false;

  const nativeTypeById = buildNativeTypeMap(chart);
  const liveItems: Array<{ id: string; title?: string; shorttitle?: string; ownScale: boolean; paneId: string }> = [];
  for (const p of listed) {
    for (const item of p?.indicators || []) {
      if (!item?.id) continue;
      liveItems.push({ ...item, ownScale: Boolean(item.ownScale), paneId: p.id });
    }
  }

  const usedIndexes = new Set<number>();

  for (const entry of entries) {
    if (!entry) continue;
    if (entry.signature === 'price') {
      for (const member of entry.indicators || []) {
        const idx = findBestMemberMatchIndex(liveItems, member, nativeTypeById, usedIndexes);
        if (idx < 0) continue;
        usedIndexes.add(idx);
        if (liveItems[idx].paneId !== 'price') return true;
      }
      continue;
    }

    if (entry.signature.startsWith('study:')) continue;
    const members = extractPaneMembers(entry);
    if (members.length === 0) continue;

    const orderedMembers = [
      ...members.filter((m) => !m.ownScale),
      ...members.filter((m) => m.ownScale),
    ];

    const resolved: Array<{ member: PaneIndicatorMember; live: (typeof liveItems)[number] }> = [];
    for (const member of orderedMembers) {
      const idx = findBestMemberMatchIndex(liveItems, member, nativeTypeById, usedIndexes);
      if (idx < 0) continue;
      usedIndexes.add(idx);
      resolved.push({ member, live: liveItems[idx] });
    }
    if (resolved.length === 0) continue;

    const expectedPaneId = resolved[0].live.paneId;
    if (expectedPaneId === 'price') return true;

    for (let i = 0; i < resolved.length; i++) {
      const item = resolved[i].live;
      if (item.paneId !== expectedPaneId) return true;
      if (i === 0 && item.ownScale) return true;
      if (i > 0 && !item.ownScale) return true;
    }
  }

  return false;
}

/**
 * Merekonsiliasi keanggotaan indikator antar-pane (penggabungan QT+Stochastic, pindah ke/dari price,
 * dan urutan study pane) menggunakan `chart.panes.moveIndicator` & `chart.panes.move`.
 */
export function reconcilePaneTopology(chart: any, native: any, entries: PaneLayoutEntry[]): void {
  if (typeof chart?.panes?.moveIndicator !== 'function' || typeof chart?.panes?.list !== 'function') {
    return;
  }

  const nativeTypeById = buildNativeTypeMap(chart);
  const claimedIds = new Set<string>();

  const getPaneSnapshot = () =>
    (chart.panes.list() || []) as Array<{
      id: string;
      kind: string;
      order?: number;
      indicators?: Array<{ id: string; title?: string; shorttitle?: string; ownScale?: boolean }>;
    }>;

  const findLiveIndicator = (
    member: PaneIndicatorMember
  ): { id: string; paneId: string; ownScale: boolean } | null => {
    const panes = getPaneSnapshot();
    const candidates: Array<{ id: string; title?: string; shorttitle?: string; ownScale?: boolean; paneId: string }> = [];
    for (const p of panes) {
      for (const item of p.indicators || []) {
        if (!item?.id || claimedIds.has(item.id)) continue;
        candidates.push({ ...item, paneId: p.id });
      }
    }
    const idx = findBestMemberMatchIndex(candidates, member, nativeTypeById, new Set<number>());
    if (idx < 0) return null;
    const hit = candidates[idx];
    return { id: hit.id, paneId: hit.paneId, ownScale: Boolean(hit.ownScale) };
  };

  const locateById = (id: string) => {
    for (const p of getPaneSnapshot()) {
      const hit = (p.indicators || []).find((it) => it.id === id);
      if (hit) {
        return { paneId: p.id, ownScale: Boolean(hit.ownScale), paneIndicators: p.indicators || [] };
      }
    }
    return null;
  };

  try {
    // 1. Pastikan indikator yang seharusnya berada di main price pane dipindah ke 'price'
    const priceEntry = entries.find((e) => e?.signature === 'price');
    if (priceEntry && Array.isArray(priceEntry.indicators) && priceEntry.indicators.length > 0) {
      for (const member of priceEntry.indicators) {
        const live = findLiveIndicator(member);
        if (!live) continue;
        claimedIds.add(live.id);
        if (live.paneId !== 'price') {
          chart.panes.moveIndicator(live.id, 'price');
        }
      }
    }

    // 2. Rekonsiliasi setiap study pane (master ownScale=false + anggota ownScale=true)
    const desiredStudyPaneIds: string[] = [];
    let prevStudyPaneId: string | null = null;

    for (const entry of entries) {
      if (!entry || entry.signature === 'price' || entry.signature.startsWith('study:')) continue;
      const members = extractPaneMembers(entry);
      if (members.length === 0) continue;

      const orderedMembers = [
        ...members.filter((m) => !m.ownScale),
        ...members.filter((m) => m.ownScale),
      ];

      const resolvedList: Array<{ member: PaneIndicatorMember; id: string }> = [];
      for (const m of orderedMembers) {
        const live = findLiveIndicator(m);
        if (live) {
          claimedIds.add(live.id);
          resolvedList.push({ member: m, id: live.id });
        }
      }
      if (resolvedList.length === 0) continue;

      const masterItem = resolvedList[0];
      const masterPos = locateById(masterItem.id);
      if (!masterPos) continue;

      const resolvedIdSet = new Set(resolvedList.map((r) => r.id));
      const hasForeignIndicatorInMasterPane = masterPos.paneIndicators.some(
        (it) =>
          it?.id &&
          !resolvedIdSet.has(it.id) &&
          !members.some((m) => matchesPaneMember(it, m, nativeTypeById))
      );

      // Master harus berada di study pane sendiri (tidak di 'price' dan tidak berbagi dengan indikator asing)
      if (masterPos.paneId === 'price' || hasForeignIndicatorInMasterPane || masterPos.ownScale) {
        chart.panes.moveIndicator(
          masterItem.id,
          prevStudyPaneId ? { newPane: { after: prevStudyPaneId } } : { newPane: true }
        );
      }

      const updatedMasterPos = locateById(masterItem.id);
      const targetPaneId = updatedMasterPos?.paneId;
      if (!targetPaneId || targetPaneId === 'price') continue;

      // Gabungkan seluruh anggota lain ke pane milik master sebagai ownScale
      for (let i = 1; i < resolvedList.length; i++) {
        const child = resolvedList[i];
        const childPos = locateById(child.id);
        if (!childPos) continue;
        if (childPos.paneId !== targetPaneId || !childPos.ownScale) {
          chart.panes.moveIndicator(child.id, { pane: targetPaneId });
        }
      }

      prevStudyPaneId = targetPaneId;
      desiredStudyPaneIds.push(targetPaneId);
    }

    // 3. Selaraskan urutan study pane jika bergeser dari urutan tersimpan
    if (desiredStudyPaneIds.length > 1) {
      const currentStudyIds = getPaneSnapshot()
        .filter((p) => p.kind !== 'price' && p.id !== 'price')
        .map((p) => p.id);
      const desiredSet = new Set(desiredStudyPaneIds);
      const remainingIds = currentStudyIds.filter((id) => !desiredSet.has(id));
      const targetStudyOrder = [...desiredStudyPaneIds, ...remainingIds];

      const needsReorder = targetStudyOrder.some((id, idx) => currentStudyIds[idx] !== id);
      if (needsReorder) {
        if (typeof chart.panes.move === 'function') {
          for (let targetIdx = 0; targetIdx < targetStudyOrder.length; targetIdx++) {
            const paneId = targetStudyOrder[targetIdx];
            let safety = currentStudyIds.length + 2;
            while (safety-- > 0) {
              const liveOrder = getPaneSnapshot()
                .filter((p) => p.kind !== 'price' && p.id !== 'price')
                .map((p) => p.id);
              const curIdx = liveOrder.indexOf(paneId);
              if (curIdx < 0 || curIdx === targetIdx) break;
              chart.panes.move(paneId, curIdx > targetIdx ? 'up' : 'down');
            }
          }
        } else if (typeof native?.orderPanes === 'function') {
          native.orderPanes(['price', ...targetStudyOrder]);
        }
      }
    }
  } catch (err) {
    console.warn('[ChartPaneTopology] Gagal rekonsiliasi topologi pane:', err);
  }
}

export interface PaneLayoutTracker {
  /** Mengembalikan true jika layout berubah dibanding baseline terakhir untuk cell ini; false jika pertama kali dicatat atau sama. */
  recordAndDetectChange(cell: object, current: readonly PaneLayoutEntry[]): boolean;
  /** Menyimpan baseline tanpa menandai perubahan (dipakai saat init/restore). */
  setBaseline(cell: object, baseline: readonly PaneLayoutEntry[]): void;
  hasBaseline(cell: object): boolean;
  reset(): void;
}

const DEFAULT_PANE_WEIGHT_EPSILON = 1e-4;

function clonePaneLayoutSnapshot(entries: readonly PaneLayoutEntry[]): PaneLayoutEntry[] {
  return entries.map((entry) => ({
    signature: entry.signature,
    weight: entry.weight,
    collapsed: Boolean(entry.collapsed),
    ...(entry.indicators
      ? {
          indicators: entry.indicators.map((m) => ({
            title: m.title,
            ...(m.nativeType !== undefined ? { nativeType: m.nativeType } : {}),
            ownScale: Boolean(m.ownScale),
          })),
        }
      : {}),
  }));
}

/**
 * Membandingkan dua snapshot layout pane secara struktural tanpa serialisasi JSON.
 * Perubahan `weight` di dalam `weightEpsilon` diabaikan untuk menyerap derau float resize.
 */
export function arePaneLayoutsEqual(
  a: readonly PaneLayoutEntry[] | undefined,
  b: readonly PaneLayoutEntry[] | undefined,
  weightEpsilon: number = DEFAULT_PANE_WEIGHT_EPSILON
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.length !== b.length) return false;

  for (let i = 0; i < a.length; i++) {
    const entryA = a[i];
    const entryB = b[i];
    if (entryA.signature !== entryB.signature) return false;
    if (Boolean(entryA.collapsed) !== Boolean(entryB.collapsed)) return false;
    if (Math.abs(entryA.weight - entryB.weight) > weightEpsilon) return false;

    const indA = entryA.indicators ?? [];
    const indB = entryB.indicators ?? [];
    if (indA.length !== indB.length) return false;

    for (let j = 0; j < indA.length; j++) {
      const mA = indA[j];
      const mB = indB[j];
      if (mA.title !== mB.title) return false;
      if (mA.nativeType !== mB.nativeType) return false;
      if (Boolean(mA.ownScale) !== Boolean(mB.ownScale)) return false;
    }
  }

  return true;
}

/**
 * Membuat pelacak perubahan layout pane per cell berbasis WeakMap sehingga
 * baseline otomatis di-GC saat objek cell Vela dihancurkan.
 */
export function createPaneLayoutTracker(
  weightEpsilon: number = DEFAULT_PANE_WEIGHT_EPSILON
): PaneLayoutTracker {
  let baselines = new WeakMap<object, PaneLayoutEntry[]>();

  return {
    recordAndDetectChange(cell: object, current: readonly PaneLayoutEntry[]): boolean {
      const prev = baselines.get(cell);
      if (prev === undefined) {
        baselines.set(cell, clonePaneLayoutSnapshot(current));
        return false;
      }
      if (arePaneLayoutsEqual(prev, current, weightEpsilon)) {
        return false;
      }
      baselines.set(cell, clonePaneLayoutSnapshot(current));
      return true;
    },

    setBaseline(cell: object, baseline: readonly PaneLayoutEntry[]): void {
      baselines.set(cell, clonePaneLayoutSnapshot(baseline));
    },

    hasBaseline(cell: object): boolean {
      return baselines.has(cell);
    },

    reset(): void {
      baselines = new WeakMap();
    },
  };
}
