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
 * Memeriksa apakah sebuah item indikator live pada pane cocok dengan anggota target `PaneIndicatorMember`.
 */
export function matchesPaneMember(
  item: { id?: string; title?: string; shorttitle?: string } | null | undefined,
  member: PaneIndicatorMember,
  nativeTypeById: Map<string, string>
): boolean {
  if (!item) return false;
  if (member.nativeType && item.id && nativeTypeById.get(item.id) === member.nativeType) {
    return true;
  }
  const targetTitle = (member.title || '').trim();
  if (!targetTitle) return false;
  const t1 = String(item.title || '').trim();
  const t2 = String(item.shorttitle || '').trim();
  return t1 === targetTitle || t2 === targetTitle;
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
    const idx = availableItems.findIndex(
      (item, i) => !usedIndexes.has(i) && matchesPaneMember(item, member, nativeTypeById)
    );
    if (idx < 0) return false;
    usedIndexes.add(idx);
  }
  return true;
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
    // Prioritaskan kecocokan nativeType, lalu fallback pencocokan judul exact
    const passOrder = member.nativeType ? [true, false] : [false];
    for (const matchNativeOnly of passOrder) {
      for (const p of panes) {
        for (const item of p.indicators || []) {
          if (!item?.id || claimedIds.has(item.id)) continue;
          if (matchNativeOnly) {
            if (nativeTypeById.get(item.id) === member.nativeType) {
              return { id: item.id, paneId: p.id, ownScale: Boolean(item.ownScale) };
            }
          } else if (matchesPaneMember(item, member, nativeTypeById)) {
            return { id: item.id, paneId: p.id, ownScale: Boolean(item.ownScale) };
          }
        }
      }
    }
    return null;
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
