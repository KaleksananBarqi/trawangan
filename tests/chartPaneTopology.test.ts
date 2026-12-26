import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  matchesPaneMember,
  arePaneTargetMembersReady,
  reconcilePaneTopology,
  normalizeIndicatorBaseTitle,
} from '../src/lib/services/chartPaneTopology';
import type { PaneIndicatorMember, PaneLayoutEntry } from '../src/lib/types/market';

describe('chartPaneTopology — matchesPaneMember & matching toleran', () => {
  it('memprioritaskan nativeType exact, lalu title/shorttitle exact, lalu base title tanpa suffix parameter', () => {
    const nativeMap = new Map<string, string>([['ind_vol', 'volume']]);

    // Prioritas 1: nativeType exact
    assert.equal(
      matchesPaneMember(
        { id: 'ind_vol', title: 'Volume (20)' },
        { title: 'Vol Custom', nativeType: 'volume', ownScale: false },
        nativeMap
      ),
      true
    );

    // Prioritas 2: title / shorttitle exact
    assert.equal(
      matchesPaneMember(
        { id: 'ind_qt', title: 'Quarterly Theory', shorttitle: 'QT' },
        { title: 'QT', ownScale: true },
        nativeMap
      ),
      true
    );

    // Prioritas 3: normalized base title (abaikan suffix parameter dinamis dalam tanda kurung)
    assert.equal(normalizeIndicatorBaseTitle('Stochastic (14, 3, 3)'), 'stochastic');
    assert.equal(
      matchesPaneMember(
        { id: 'ind_stoch', title: 'Stochastic (14, 1, 3)' },
        { title: 'Stochastic (14, 3, 3)', ownScale: false },
        nativeMap,
        [{ id: 'ind_stoch', title: 'Stochastic (14, 1, 3)' }]
      ),
      true
    );
  });

  it('menolak fallback base title jika terdapat lebih dari satu kandidat ambigu', () => {
    const nativeMap = new Map<string, string>();
    const candidates = [
      { id: 's1', title: 'Stochastic (14, 1, 3)' },
      { id: 's2', title: 'Stochastic (5, 3, 3)' },
    ];
    const member: PaneIndicatorMember = { title: 'Stochastic (14, 3, 3)', ownScale: false };

    assert.equal(matchesPaneMember(candidates[0], member, nativeMap, candidates), false);
    assert.equal(matchesPaneMember(candidates[1], member, nativeMap, candidates), false);

    // Saat kandidat exact ada, exact match tetap menang walau ada base title serupa
    const exactCandidates = [
      { id: 's1', title: 'Stochastic (14, 3, 3)' },
      { id: 's2', title: 'Stochastic (5, 3, 3)' },
    ];
    assert.equal(matchesPaneMember(exactCandidates[0], member, nativeMap, exactCandidates), true);
    assert.equal(matchesPaneMember(exactCandidates[1], member, nativeMap, exactCandidates), false);
  });

  it('arePaneTargetMembersReady & reconcilePaneTopology menggabungkan Stochastic saat suffix parameter berubah namun tidak ambigu', () => {
    const panes = [
      { id: 'price', kind: 'price', order: 0, indicators: [] as any[] },
      { id: 'p1', kind: 'study', order: 1, indicators: [{ id: 's1', title: 'Stochastic (14, 1, 3)', ownScale: false }] },
      { id: 'p2', kind: 'study', order: 2, indicators: [{ id: 'q1', title: 'Quarterly Theory (SMC Prompt)', ownScale: false }] },
    ];

    const moveCalls: Array<{ id: string; target: any }> = [];
    const chart = {
      indicators: () => [
        { id: 's1', title: 'Stochastic (14, 1, 3)' },
        { id: 'q1', title: 'Quarterly Theory (SMC Prompt)' },
      ],
      panes: {
        list: () => panes,
        moveIndicator: (id: string, target: any) => {
          moveCalls.push({ id, target });
          const targetPaneId = typeof target === 'string' ? target : target?.pane;
          if (!targetPaneId) return;
          let found: any = null;
          for (const p of panes) {
            const idx = p.indicators.findIndex((i) => i.id === id);
            if (idx >= 0) {
              [found] = p.indicators.splice(idx, 1);
              break;
            }
          }
          if (found) {
            found.ownScale = true;
            const dest = panes.find((p) => p.id === targetPaneId);
            dest?.indicators.push(found);
          }
        },
        move: () => {},
      },
    };

    const entries: PaneLayoutEntry[] = [
      { signature: 'price', weight: 3 },
      {
        signature: 'Quarterly Theory (SMC Prompt)|Stochastic (14, 3, 3)',
        weight: 0.9,
        indicators: [
          { title: 'Stochastic (14, 3, 3)', ownScale: false },
          { title: 'Quarterly Theory (SMC Prompt)', ownScale: true },
        ],
      },
    ];

    assert.equal(arePaneTargetMembersReady(chart, entries[1].indicators!), true);
    reconcilePaneTopology(chart, null, entries);

    assert.deepEqual(moveCalls, [{ id: 'q1', target: { pane: 'p1' } }]);
    assert.deepEqual(
      panes[1].indicators.map((i) => i.id),
      ['s1', 'q1']
    );
  });

  it('arePaneTargetMembersReady mengembalikan false jika base title ambigu dan tidak ada exact/native match', () => {
    const chart = {
      indicators: () => [
        { id: 's1', title: 'Stochastic (14, 1, 3)' },
        { id: 's2', title: 'Stochastic (5, 3, 3)' },
      ],
      panes: {
        list: () => [
          { id: 'price', kind: 'price', order: 0, indicators: [] },
          { id: 'p1', kind: 'study', order: 1, indicators: [{ id: 's1', title: 'Stochastic (14, 1, 3)', ownScale: false }] },
          { id: 'p2', kind: 'study', order: 2, indicators: [{ id: 's2', title: 'Stochastic (5, 3, 3)', ownScale: false }] },
        ],
      },
    };

    assert.equal(
      arePaneTargetMembersReady(chart, [{ title: 'Stochastic (14, 3, 3)', ownScale: false }]),
      false
    );
  });
});
