import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ChartSessionController } from '../src/lib/services/chartSessionController';
import { executeWorkspaceLoadPipeline, type WorkspacePlanPort } from '../src/lib/services/workspaceLifecycle';
import { createMockChartContainer } from './helpers/mockChartContainer';

function createFakePaneChartHarness(options?: { withMoveIndicator?: boolean; cellId?: string }) {
  const listeners = new Map<string, Set<(payload?: any) => void>>();
  let layoutPanesCalls = 0;
  let invalidateCalls = 0;
  let studyPaneSeq = 0;

  const panesMap = new Map<string, any>([
    ['price', { id: 'price', kind: 'price', order: 0, heightWeight: 3, collapsed: false }],
  ]);

  const indicatorsMeta = new Map<
    string,
    { paneId: string; title: string; source?: string; nativeType?: string; ownScale?: boolean; collapsed?: boolean }
  >();

  const scene = {
    panes: panesMap,
    orderedPanes: () =>
      Array.from(panesMap.values()).sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
    ensurePane: (id: string, kind: string, order: number, heightWeight: number) => {
      const existing = panesMap.get(id);
      if (existing) {
        existing.order = order;
        existing.heightWeight = heightWeight;
        existing.kind = kind;
        return existing;
      }
      const p = { id, kind, order, heightWeight, collapsed: false };
      panesMap.set(id, p);
      return p;
    },
    orderPanes: (orderedIds: string[]) => {
      orderedIds.forEach((id, i) => {
        const p = panesMap.get(id);
        if (p) p.order = i;
      });
    },
    removePane: (id: string) => {
      panesMap.delete(id);
    },
  };

  const nativeRenderer = {
    scene,
    ensurePane: (pane: { id: string; kind: string; order: number; heightWeight?: number }) => {
      return scene.ensurePane(
        pane.id,
        pane.kind,
        pane.order,
        pane.heightWeight ?? (pane.kind === 'price' ? 3 : 1)
      );
    },
    orderPanes: (orderedIds: string[]) => scene.orderPanes(orderedIds),
    layoutPanes: () => {
      layoutPanesCalls++;
    },
    scheduler: {
      invalidate: () => {
        invalidateCalls++;
      },
    },
    applyConfig: () => {},
    getConfig: () => ({ series: { style: 'candles' }, priceScale: { mode: 'price' } }),
  };

  const emit = (event: string, payload?: any) => {
    for (const cb of listeners.get(event) || []) {
      cb(payload);
    }
  };

  const normalizePaneOrders = () => {
    const ordered = scene.orderedPanes();
    ordered.forEach((p: any, idx: number) => {
      p.order = idx;
    });
  };

  const panesObj: any = {
    list: () => {
      const byPane = new Map<string, Array<{ id: string; title: string; ownScale: boolean }>>();
      for (const [id, meta] of indicatorsMeta.entries()) {
        if (!byPane.has(meta.paneId)) byPane.set(meta.paneId, []);
        byPane.get(meta.paneId)!.push({
          id,
          title: meta.title,
          ownScale: Boolean(meta.ownScale),
        });
      }
      return scene.orderedPanes().map((p: any, idx: number) => ({
        id: p.id,
        kind: p.kind,
        order: idx,
        collapsed: Boolean(p.collapsed),
        maximized: false,
        indicators: byPane.get(p.id) ?? [],
      }));
    },
    collapse: (paneId: string, collapsed: boolean) => {
      const p = panesMap.get(paneId);
      if (p) p.collapsed = collapsed;
    },
  };

  if (options?.withMoveIndicator) {
    panesObj.moveIndicator = (id: string, target: any) => {
      const meta = indicatorsMeta.get(id);
      if (!meta) return;
      const oldPaneId = meta.paneId;

      if (target === 'price' || target?.pane === 'price') {
        meta.paneId = 'price';
        meta.ownScale = meta.source?.includes('overlay=true') ? false : true;
      } else if (target && typeof target === 'object' && 'pane' in target) {
        if (!panesMap.has(target.pane)) return;
        meta.paneId = target.pane;
        meta.ownScale = true;
      } else if (target && typeof target === 'object' && 'newPane' in target) {
        studyPaneSeq++;
        const newPaneId = `pane-${id}-${studyPaneSeq}`;
        const ordered = scene.orderedPanes();
        let insertOrder = ordered.length;
        if (target.newPane && typeof target.newPane === 'object' && target.newPane.after) {
          const afterIdx = ordered.findIndex((p: any) => p.id === target.newPane.after);
          if (afterIdx >= 0) {
            insertOrder = afterIdx + 0.5;
          }
        }
        nativeRenderer.ensurePane({ id: newPaneId, kind: 'study', order: insertOrder, heightWeight: 1 });
        normalizePaneOrders();
        meta.paneId = newPaneId;
        meta.ownScale = false;
      }

      if (oldPaneId !== 'price' && oldPaneId !== meta.paneId) {
        const stillUsed = Array.from(indicatorsMeta.values()).some((m) => m.paneId === oldPaneId);
        if (!stillUsed) {
          scene.removePane(oldPaneId);
          normalizePaneOrders();
        }
      }
      emit('indicator:moved', { id, paneId: meta.paneId });
      emit('pane:changed');
    };

    panesObj.move = (paneId: string, dir: 'up' | 'down') => {
      const ordered = scene.orderedPanes().map((p: any) => p.id);
      const i = ordered.indexOf(paneId);
      const j = dir === 'up' ? i - 1 : i + 1;
      if (i > 0 && j > 0 && j < ordered.length) {
        [ordered[i], ordered[j]] = [ordered[j], ordered[i]];
        scene.orderPanes(ordered);
        emit('pane:changed');
      }
    };
  }

  const chart: any = {
    renderer: nativeRenderer,
    indicators: () =>
      Array.from(indicatorsMeta.entries()).map(([id, meta]) => ({
        id,
        title: meta.title,
        source: meta.source || 'plot(close)',
        ...(meta.nativeType ? { nativeType: meta.nativeType } : {}),
        visible: true,
        remove: () => {
          if (!options?.withMoveIndicator) return;
          const oldPane = meta.paneId;
          indicatorsMeta.delete(id);
          if (oldPane !== 'price') {
            const stillUsed = Array.from(indicatorsMeta.values()).some((m) => m.paneId === oldPane);
            if (!stillUsed) {
              scene.removePane(oldPane);
              normalizePaneOrders();
            }
          }
        },
      })),
    panes: panesObj,
    addIndicator: (source: string, opts?: any) => {
      const id = `ind_${indicatorsMeta.size + 1}`;
      const title = opts?.title || 'Mock';
      const isOverlay = Boolean(opts?.overlay || source?.includes('overlay=true'));
      if (isOverlay) {
        indicatorsMeta.set(id, { paneId: 'price', title, source, ownScale: false });
      } else {
        const paneId = `pane-${id}`;
        nativeRenderer.ensurePane({ id: paneId, kind: 'study', order: panesMap.size, heightWeight: 1 });
        indicatorsMeta.set(id, { paneId, title, source, ownScale: false });
      }
      emit('indicator:added', { id });
      emit('pane:changed');
      return { id, title, source, visible: true };
    },
    addNativeIndicator: (nativeType: string, opts?: any) => {
      const id = `native_${nativeType}_${indicatorsMeta.size + 1}`;
      const title = opts?.title || nativeType;
      const paneId = nativeType === 'volume' ? 'price' : `pane-${id}`;
      if (paneId !== 'price') {
        nativeRenderer.ensurePane({ id: paneId, kind: 'study', order: panesMap.size, heightWeight: 1 });
      }
      indicatorsMeta.set(id, { paneId, title, nativeType, ownScale: false });
      emit('indicator:added', { id });
      emit('pane:changed');
      return { id, title, nativeType, visible: true };
    },
    on: (event: string, cb: (payload?: any) => void) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(cb);
      return () => {
        listeners.get(event)?.delete(cb);
      };
    },
  };

  const cell = {
    id: options?.cellId || 'cell_0',
    symbol: 'binance:BTCUSDT',
    timeframe: '15',
    chart,
  };

  const ws = {
    cells: () => [cell],
    cell: () => cell,
    active: cell,
    on: () => () => {},
  };

  const spawnStudyPane = (indId: string, title: string, weight = 1, extra?: { source?: string; nativeType?: string }) => {
    const paneId = `pane-${indId}`;
    const order = panesMap.size;
    nativeRenderer.ensurePane({ id: paneId, kind: 'study', order, heightWeight: weight });
    indicatorsMeta.set(indId, {
      paneId,
      title,
      ownScale: false,
      source: extra?.source,
      nativeType: extra?.nativeType,
    });
    emit('indicator:added', { id: indId });
    emit('pane:changed');
  };

  const spawnOverlayIndicator = (indId: string, title: string, extra?: { source?: string; nativeType?: string }) => {
    indicatorsMeta.set(indId, {
      paneId: 'price',
      title,
      ownScale: false,
      source: extra?.source ?? 'indicator("Overlay", overlay=true)',
      nativeType: extra?.nativeType,
    });
    emit('indicator:added', { id: indId });
    emit('pane:changed');
  };

  return {
    ws,
    chart,
    cell,
    nativeRenderer,
    panesMap,
    indicatorsMeta,
    spawnStudyPane,
    spawnOverlayIndicator,
    getLayoutCalls: () => layoutPanesCalls,
    getInvalidateCalls: () => invalidateCalls,
  };
}

describe('Fase 2: Persistensi Tata Letak Panel Bawah (paneLayout)', () => {
  it('1. getPaneLayout menghasilkan entri berbasis signature yang tahan terhadap perubahan urutan pane', () => {
    const harness = createFakePaneChartHarness();
    const controller = new ChartSessionController();
    controller.attach(createMockChartContainer(), { workspaceFactory: () => harness.ws });

    harness.spawnStudyPane('ind_rsi', 'RSI', 0.45);
    harness.spawnStudyPane('ind_macd', 'MACD', 1.55);
    harness.panesMap.get('price')!.heightWeight = 3.2;

    const layout = controller.getPaneLayout();
    assert.deepEqual(layout, [
      { signature: 'price', weight: 3.2 },
      {
        signature: 'RSI',
        weight: 0.45,
        indicators: [{ title: 'RSI', ownScale: false }],
      },
      {
        signature: 'MACD',
        weight: 1.55,
        indicators: [{ title: 'MACD', ownScale: false }],
      },
    ]);
  });

  it('2. applyPaneLayout menunggu sub-pane worker Pine secara event-driven dan mencocokkan via signature meski urutan terbalik', async () => {
    const harness = createFakePaneChartHarness();
    const controller = new ChartSessionController();
    controller.attach(createMockChartContainer(), { workspaceFactory: () => harness.ws });

    // Jalankan applyPaneLayout SEBELUM sub-pane tercipta (simulasi worker async)
    const applyPromise = controller.applyPaneLayout(
      [
        { signature: 'price', weight: 3.5 },
        { signature: 'RSI', weight: 0.4 },
        { signature: 'MACD', weight: 1.8 },
      ],
      { timeoutMs: 1000 }
    );

    // Simulasikan urutan pane terbalik muncul secara asinkron
    setTimeout(() => {
      harness.spawnStudyPane('ind_macd', 'MACD', 1);
    }, 15);
    setTimeout(() => {
      harness.spawnStudyPane('ind_rsi', 'RSI', 1);
    }, 30);

    const applied = await applyPromise;
    assert.equal(applied, true);
    assert.equal(harness.panesMap.get('price')!.heightWeight, 3.5);
    assert.equal(harness.panesMap.get('pane-ind_rsi')!.heightWeight, 0.4);
    assert.equal(harness.panesMap.get('pane-ind_macd')!.heightWeight, 1.8);
    assert.ok(harness.getLayoutCalls() >= 1);
  });

  it('3. Guard ensurePane mempertahankan heightWeight yang sudah di-restore dari reset default Vela', async () => {
    const harness = createFakePaneChartHarness();
    const controller = new ChartSessionController();
    controller.attach(createMockChartContainer(), { workspaceFactory: () => harness.ws });

    harness.spawnStudyPane('ind_rsi', 'RSI', 1);

    await controller.applyPaneLayout([
      { signature: 'price', weight: 3.6 },
      { signature: 'RSI', weight: 0.35 },
    ]);

    // Simulasikan Vela orchestrator memanggil ensurePane TANPA heightWeight setelah history/model update
    harness.nativeRenderer.ensurePane({ id: 'price', kind: 'price', order: 0 });
    harness.nativeRenderer.ensurePane({ id: 'pane-ind_rsi', kind: 'study', order: 1 });

    assert.equal(harness.panesMap.get('price')!.heightWeight, 3.6, 'Bobot price tidak boleh ter-reset ke 3');
    assert.equal(harness.panesMap.get('pane-ind_rsi')!.heightWeight, 0.35, 'Bobot RSI tidak boleh ter-reset ke 1');
  });

  it('4. capturePaneLayoutIfChanged mendeteksi drag separator pane oleh user dan memicu onPersistableStateChange', () => {
    const harness = createFakePaneChartHarness();
    const reasons: string[] = [];
    const controller = new ChartSessionController({
      onPersistableStateChange: (reason) => reasons.push(reason),
    });
    controller.attach(createMockChartContainer(), { workspaceFactory: () => harness.ws });

    harness.spawnStudyPane('ind_rsi', 'RSI', 1);
    // Rekam kondisi awal
    controller.capturePaneLayoutIfChanged();
    reasons.length = 0;

    // Tanpa perubahan -> false
    assert.equal(controller.capturePaneLayoutIfChanged(), false);
    assert.equal(reasons.length, 0);

    // Simulasi user drag separator (paneResizeBy mengubah heightWeight langsung di scene)
    harness.panesMap.get('price')!.heightWeight = 3.5;
    harness.panesMap.get('pane-ind_rsi')!.heightWeight = 0.5;

    assert.equal(controller.capturePaneLayoutIfChanged(), true);
    assert.ok(reasons.includes('paneLayout'));
  });

  it('5. executeWorkspaceLoadPipeline meneruskan w.paneLayout ke chart.applyPaneLayout', async () => {
    const harness = createFakePaneChartHarness();
    const controller = new ChartSessionController();
    controller.attach(createMockChartContainer(), { workspaceFactory: () => harness.ws });
    harness.spawnStudyPane('ind_rsi', 'RSI', 1);

    const mockPlan: WorkspacePlanPort = {
      setWorkspaceId: () => {},
      clearAllPlans: () => {},
      resetInMemoryPlanState: () => {},
      restorePlans: () => {},
      getActivePlans: () => [],
      getAllActivePlans: () => [],
      isThesisCardsVisible: () => true,
    };

    await executeWorkspaceLoadPipeline({
      workspace: {
        id: 'ws-pane',
        name: 'Compact Bottom',
        symbol: 'BTCUSDT',
        timeframe: '15m',
        layout: '1',
        indicators: [],
        paneLayout: [
          { signature: 'price', weight: 3.7 },
          { signature: 'RSI', weight: 0.3 },
        ],
        timestamp: Date.now(),
      },
      chart: controller as any,
      plan: mockPlan,
      activeProviderId: 'binance',
      onProviderChange: async () => {},
      onSymbolChange: async () => {},
      onTimeframeChange: () => {},
      onLayoutChange: () => {},
      onSyncIndicators: () => {},
    });

    assert.equal(harness.panesMap.get('price')!.heightWeight, 3.7);
    assert.equal(harness.panesMap.get('pane-ind_rsi')!.heightWeight, 0.3);
  });

  it('6. R4: installEnsurePaneGuard menghormati flag userTouchedPaneLayout setelah user menggeser pane secara manual', async () => {
    const receivedEnsurePaneArgs: any[] = [];
    const panesMap = new Map<string, any>([
      ['price', { id: 'price', kind: 'price', order: 0, heightWeight: 3, collapsed: false }],
      ['pane-ind_rsi', { id: 'pane-ind_rsi', kind: 'study', order: 1, heightWeight: 1, collapsed: false }],
    ]);
    const panesList = [
      { id: 'price', kind: 'price', order: 0, collapsed: false, indicators: [] },
      { id: 'pane-ind_rsi', kind: 'study', order: 1, collapsed: false, indicators: [{ id: 'ind_rsi', title: 'RSI' }] },
    ];

    const nativeRenderer: any = {
      scene: {
        panes: panesMap,
        orderedPanes: () => Array.from(panesMap.values()),
      },
      ensurePane: (pane: any) => {
        receivedEnsurePaneArgs.push({ ...pane });
        const target = panesMap.get(pane.id);
        if (target && pane.heightWeight !== undefined) {
          target.heightWeight = pane.heightWeight;
        }
      },
      layoutPanes: () => {},
      scheduler: { invalidate: () => {} },
    };

    const chart = {
      renderer: nativeRenderer,
      panes: { list: () => panesList },
      indicators: () => [{ id: 'ind_rsi', title: 'RSI' }],
      on: () => () => {},
    };
    const cell = { id: 'c1', symbol: 'binance:BTCUSDT', timeframe: '15', chart };
    const ws = { cells: () => [cell], cell: () => cell, active: cell, on: () => () => {} };

    const controller = new ChartSessionController();
    controller.attach(createMockChartContainer(), { workspaceFactory: () => ws });

    await controller.applyPaneLayout([
      { signature: 'price', weight: 3.6 },
      { signature: 'RSI', weight: 0.35 },
    ]);

    // Sebelum user menyentuh layout, ensurePane tanpa heightWeight dijaga agar tetap 0.35
    receivedEnsurePaneArgs.length = 0;
    nativeRenderer.ensurePane({ id: 'pane-ind_rsi', kind: 'study', order: 1 });
    assert.equal(receivedEnsurePaneArgs[0]?.heightWeight, 0.35);

    // Simulasi user drag separator secara manual lalu tertangkap oleh capturePaneLayoutIfChanged
    panesMap.get('price')!.heightWeight = 2.0;
    panesMap.get('pane-ind_rsi')!.heightWeight = 2.0;
    assert.equal(controller.capturePaneLayoutIfChanged(cell), true);

    // Setelah userTouchedPaneLayout aktif, ensurePane tanpa heightWeight diteruskan apa adanya tanpa dipaksa bobot restore lama
    receivedEnsurePaneArgs.length = 0;
    nativeRenderer.ensurePane({ id: 'pane-ind_rsi', kind: 'study', order: 1 });
    assert.equal(
      receivedEnsurePaneArgs[0]?.heightWeight,
      undefined,
      'Guard harus mengalah pada ensurePane asli setelah user menggeser pane secara manual'
    );
  });

  it('7. Menggabungkan QT ke Stochastic di pane bawah tersimpan lengkap dan pulih kembali menjadi 1 pane saat reload', async () => {
    // Sesi 1: user menggabungkan Quarterly Theory ke pane Stochastic + mengatur heightWeight & collapsed
    const h1 = createFakePaneChartHarness({ withMoveIndicator: true });
    const c1 = new ChartSessionController();
    c1.attach(createMockChartContainer(), { workspaceFactory: () => h1.ws });

    h1.spawnStudyPane('ind_stoch', 'Stochastic', 1);
    h1.spawnStudyPane('ind_qt', 'Quarterly Theory (SMC Prompt)', 1);
    h1.chart.panes.moveIndicator('ind_qt', { pane: 'pane-ind_stoch' });
    h1.panesMap.get('price')!.heightWeight = 3.4;
    h1.panesMap.get('pane-ind_stoch')!.heightWeight = 0.85;

    const savedLayout = c1.getPaneLayout();
    assert.equal(savedLayout.length, 2);
    assert.equal(savedLayout[1].signature, 'Quarterly Theory (SMC Prompt)|Stochastic');
    assert.deepEqual(savedLayout[1].indicators, [
      { title: 'Stochastic', ownScale: false },
      { title: 'Quarterly Theory (SMC Prompt)', ownScale: true },
    ]);

    // Sesi 2: workspace di-load ulang -> indikator awalnya ter-mount ke 2 pane terpisah
    const h2 = createFakePaneChartHarness({ withMoveIndicator: true });
    const c2 = new ChartSessionController();
    c2.attach(createMockChartContainer(), { workspaceFactory: () => h2.ws });

    const applyPromise = c2.applyPaneLayout(savedLayout, { timeoutMs: 1000 });
    setTimeout(() => {
      h2.spawnStudyPane('new_stoch', 'Stochastic', 1);
    }, 10);
    setTimeout(() => {
      h2.spawnStudyPane('new_qt', 'Quarterly Theory (SMC Prompt)', 1);
    }, 20);

    const applied = await applyPromise;
    assert.equal(applied, true);

    const restoredPanes = h2.chart.panes.list();
    assert.equal(restoredPanes.length, 2, 'QT dan Stochastic harus tergabung dalam 1 sub-pane');
    assert.deepEqual(
      restoredPanes[1].indicators.map((it: any) => ({ title: it.title, ownScale: it.ownScale })),
      [
        { title: 'Stochastic', ownScale: false },
        { title: 'Quarterly Theory (SMC Prompt)', ownScale: true },
      ]
    );
    assert.equal(h2.panesMap.get('price')!.heightWeight, 3.4);
    assert.equal(h2.panesMap.get(restoredPanes[1].id)!.heightWeight, 0.85);
  });

  it('8. Fallback kompatibilitas workspace lama: signature gabungan A|B tanpa field indicators tetap tergabung saat restore', async () => {
    const h = createFakePaneChartHarness({ withMoveIndicator: true });
    const c = new ChartSessionController();
    c.attach(createMockChartContainer(), { workspaceFactory: () => h.ws });

    h.spawnStudyPane('s1', 'Quarterly Theory (SMC Prompt)', 1);
    h.spawnStudyPane('s2', 'Stochastic', 1);

    const applied = await c.applyPaneLayout([
      { signature: 'price', weight: 3.1 },
      { signature: 'Quarterly Theory (SMC Prompt)|Stochastic', weight: 0.75, collapsed: true },
    ]);
    assert.equal(applied, true);

    const panes = h.chart.panes.list();
    assert.equal(panes.length, 2);
    assert.equal(panes[1].indicators.length, 2);
    assert.equal(panes[1].collapsed, true);
    assert.equal(h.panesMap.get(panes[1].id)!.heightWeight, 0.75);
  });

  it('9. Memindahkan indikator overlay ke sub-pane dan sub-pane ke main chart (price) ikut pulih', async () => {
    const h = createFakePaneChartHarness({ withMoveIndicator: true });
    const c = new ChartSessionController();
    c.attach(createMockChartContainer(), { workspaceFactory: () => h.ws });

    // Simulasi workspace menyimpan: Stochastic pindah ke 'price', sedangkan Double EMA pindah ke sub-pane
    h.spawnOverlayIndicator('ind_ema', 'Double EMA');
    h.spawnStudyPane('ind_stoch', 'Stochastic', 1);

    await c.applyPaneLayout([
      {
        signature: 'price',
        weight: 3.2,
        indicators: [{ title: 'Stochastic', ownScale: true }],
      },
      {
        signature: 'Double EMA',
        weight: 0.7,
        indicators: [{ title: 'Double EMA', ownScale: false }],
      },
    ]);

    const panes = h.chart.panes.list();
    assert.equal(panes.length, 2);
    assert.ok(
      panes[0].indicators.some((it: any) => it.title === 'Stochastic'),
      'Stochastic harus berada di main price pane'
    );
    assert.deepEqual(
      panes[1].indicators.map((it: any) => it.title),
      ['Double EMA']
    );
    assert.equal(h.panesMap.get(panes[1].id)!.heightWeight, 0.7);
  });

  it('10. Urutan beberapa study pane tetap dipertahankan saat restore', async () => {
    const h = createFakePaneChartHarness({ withMoveIndicator: true });
    const c = new ChartSessionController();
    c.attach(createMockChartContainer(), { workspaceFactory: () => h.ws });

    // Worker muncul terbalik: RSI dulu, baru MACD
    h.spawnStudyPane('ind_rsi', 'RSI', 1);
    h.spawnStudyPane('ind_macd', 'MACD', 1);

    await c.applyPaneLayout([
      { signature: 'price', weight: 3.0 },
      { signature: 'MACD', weight: 1.2, indicators: [{ title: 'MACD', ownScale: false }] },
      { signature: 'RSI', weight: 0.6, indicators: [{ title: 'RSI', ownScale: false }] },
    ]);

    const panes = h.chart.panes.list();
    assert.equal(panes[1].indicators[0].title, 'MACD');
    assert.equal(panes[2].indicators[0].title, 'RSI');
  });

  it('11. Multi-chart syncIndicatorsFromActiveCell mempertahankan penggabungan pane ke sel follower', async () => {
    const h1 = createFakePaneChartHarness({ withMoveIndicator: true, cellId: 'c1' });
    const h2 = createFakePaneChartHarness({ withMoveIndicator: true, cellId: 'c2' });
    const ws = {
      cells: () => [h1.cell, h2.cell],
      cell: (id: string) => (id === 'c2' ? h2.cell : h1.cell),
      active: h1.cell,
      on: () => () => {},
    };

    const controller = new ChartSessionController();
    controller.attach(createMockChartContainer(), { workspaceFactory: () => ws });

    await controller.addPineIndicator('indicator("Stochastic", overlay=false)\nplot(50)', 'Stochastic');
    await controller.addPineIndicator(
      'indicator("Quarterly Theory (SMC Prompt)", overlay=false)\nplot(1)',
      'Quarterly Theory (SMC Prompt)'
    );

    const h1Panes = h1.chart.panes.list();
    const stochPaneId = h1Panes.find((p: any) => p.indicators.some((i: any) => i.title === 'Stochastic'))!.id;
    const qtIndId = h1Panes
      .flatMap((p: any) => p.indicators)
      .find((i: any) => i.title === 'Quarterly Theory (SMC Prompt)')!.id;
    h1.chart.panes.moveIndicator(qtIndId, { pane: stochPaneId });

    controller.syncIndicatorsFromActiveCell();
    await new Promise((r) => setTimeout(r, 20));

    const followerPanes = h2.chart.panes.list();
    assert.equal(followerPanes.length, 2, 'Sel follower juga harus menggabungkan QT + Stochastic dalam 1 sub-pane');
    assert.deepEqual(
      followerPanes[1].indicators.map((it: any) => ({ title: it.title, ownScale: it.ownScale })),
      [
        { title: 'Stochastic', ownScale: false },
        { title: 'Quarterly Theory (SMC Prompt)', ownScale: true },
      ]
    );
  });

  it('12. setLayout menambah sel baru tetap mereplikasi pane gabungan QT + Stochastic ke sel chart baru', async () => {
    const h1 = createFakePaneChartHarness({ withMoveIndicator: true, cellId: 'c1' });
    const h2 = createFakePaneChartHarness({ withMoveIndicator: true, cellId: 'c2' });
    let liveCells = [h1.cell];
    const ws: any = {
      cells: () => liveCells,
      cell: (id: string) => liveCells.find((c) => c.id === id) || h1.cell,
      active: h1.cell,
      on: () => () => {},
      setLayout: (layout: string) => {
        liveCells = layout === '1' ? [h1.cell] : [h1.cell, h2.cell];
      },
    };

    const controller = new ChartSessionController({
      syncConfig: { crosshair: true, viewport: true, symbol: false, drawings: true, indicators: true },
    });
    controller.attach(createMockChartContainer(), { workspaceFactory: () => ws });

    await controller.addPineIndicator('indicator("Stochastic", overlay=false)\nplot(50)', 'Stochastic');
    await controller.addPineIndicator(
      'indicator("Quarterly Theory (SMC Prompt)", overlay=false)\nplot(1)',
      'Quarterly Theory (SMC Prompt)'
    );
    const h1Panes = h1.chart.panes.list();
    const stochPaneId = h1Panes.find((p: any) => p.indicators.some((i: any) => i.title === 'Stochastic'))!.id;
    const qtIndId = h1Panes
      .flatMap((p: any) => p.indicators)
      .find((i: any) => i.title === 'Quarterly Theory (SMC Prompt)')!.id;
    h1.chart.panes.moveIndicator(qtIndId, { pane: stochPaneId });

    controller.setLayout('2v');
    await new Promise((r) => setTimeout(r, 20));

    const newCellPanes = h2.chart.panes.list();
    assert.equal(newCellPanes.length, 2, 'Sel chart baru hasil split layout harus tetap menggabungkan QT + Stochastic');
    assert.deepEqual(
      newCellPanes[1].indicators.map((it: any) => ({ title: it.title, ownScale: it.ownScale })),
      [
        { title: 'Stochastic', ownScale: false },
        { title: 'Quarterly Theory (SMC Prompt)', ownScale: true },
      ]
    );
  });

  it('13. setLayout("1") dari multi-chart mempertahankan topologi pane gabungan milik sel aktif', async () => {
    const h1 = createFakePaneChartHarness({ withMoveIndicator: true, cellId: 'c1' });
    const h2 = createFakePaneChartHarness({ withMoveIndicator: true, cellId: 'c2' });
    let liveCells = [h1.cell, h2.cell];
    const ws: any = {
      cells: () => liveCells,
      cell: (id: string) => liveCells.find((c) => c.id === id) || liveCells[0],
      active: h2.cell,
      on: () => () => {},
      setLayout: (layout: string) => {
        if (layout === '1') {
          // Simulasikan Vela yang mereset layout ke sel tunggal pertama saat kembali ke '1'
          liveCells = [h1.cell];
          ws.active = h1.cell;
        }
      },
    };

    const controller = new ChartSessionController({ layout: '2v' });
    controller.attach(createMockChartContainer(), { workspaceFactory: () => ws });

    // Pasang indikator di kedua sel (terpisah di c1, lalu digabung di sel aktif c2)
    await controller.addPineIndicator('indicator("Stochastic", overlay=false)\nplot(50)', 'Stochastic');
    await controller.addPineIndicator(
      'indicator("Quarterly Theory (SMC Prompt)", overlay=false)\nplot(1)',
      'Quarterly Theory (SMC Prompt)'
    );
    const h2Panes = h2.chart.panes.list();
    const c2StochPaneId = h2Panes.find((p: any) => p.indicators.some((i: any) => i.title === 'Stochastic'))!.id;
    const c2QtIndId = h2Panes
      .flatMap((p: any) => p.indicators)
      .find((i: any) => i.title === 'Quarterly Theory (SMC Prompt)')!.id;
    h2.chart.panes.moveIndicator(c2QtIndId, { pane: c2StochPaneId });

    controller.setLayout('1');
    await new Promise((r) => setTimeout(r, 20));

    const singlePanes = h1.chart.panes.list();
    assert.equal(singlePanes.length, 2, 'Layout tunggal setelah revert harus mempertahankan pane gabungan dari activeCell sebelumnya');
  });

  it('14. Live-sync: memindah/menggabungkan indikator di sel aktif saat syncIndicators aktif otomatis menyinkronkan ke follower', async () => {
    const h1 = createFakePaneChartHarness({ withMoveIndicator: true, cellId: 'c1' });
    const h2 = createFakePaneChartHarness({ withMoveIndicator: true, cellId: 'c2' });
    const ws = {
      cells: () => [h1.cell, h2.cell],
      cell: (id: string) => (id === 'c2' ? h2.cell : h1.cell),
      active: h1.cell,
      on: () => () => {},
    };

    const controller = new ChartSessionController({
      layout: '2v',
      syncConfig: { crosshair: true, viewport: true, symbol: false, drawings: true, indicators: true },
    });
    controller.attach(createMockChartContainer(), { workspaceFactory: () => ws });

    await controller.addPineIndicator('indicator("Stochastic", overlay=false)\nplot(50)', 'Stochastic');
    await controller.addPineIndicator(
      'indicator("Quarterly Theory (SMC Prompt)", overlay=false)\nplot(1)',
      'Quarterly Theory (SMC Prompt)'
    );

    // Awalnya kedua sel memiliki 3 pane (price, Stoch, QT)
    assert.equal(h2.chart.panes.list().length, 3);

    // User menggabungkan QT ke Stochastic pada sel aktif
    const h1Panes = h1.chart.panes.list();
    const stochPaneId = h1Panes.find((p: any) => p.indicators.some((i: any) => i.title === 'Stochastic'))!.id;
    const qtIndId = h1Panes
      .flatMap((p: any) => p.indicators)
      .find((i: any) => i.title === 'Quarterly Theory (SMC Prompt)')!.id;
    h1.chart.panes.moveIndicator(qtIndId, { pane: stochPaneId });

    await new Promise((r) => setTimeout(r, 25));

    const followerPanes = h2.chart.panes.list();
    assert.equal(followerPanes.length, 2, 'Follower harus otomatis ikut menggabungkan QT + Stochastic saat indicator:moved');
    assert.deepEqual(
      followerPanes[1].indicators.map((it: any) => ({ title: it.title, ownScale: it.ownScale })),
      [
        { title: 'Stochastic', ownScale: false },
        { title: 'Quarterly Theory (SMC Prompt)', ownScale: true },
      ]
    );
  });

  it('15. WS3 Sticky Guard: indikator QT yang selesai mount melewati timeout tetap otomatis digabung ke Stochastic tanpa auto-save palsu', async () => {
    const h = createFakePaneChartHarness({ withMoveIndicator: true });
    const persistReasons: string[] = [];
    const controller = new ChartSessionController({
      onPersistableStateChange: (reason) => persistReasons.push(reason),
    });
    controller.attach(createMockChartContainer(), { workspaceFactory: () => h.ws });

    const savedLayout = [
      { signature: 'price', weight: 3.4 },
      {
        signature: 'Quarterly Theory (SMC Prompt)|Stochastic',
        weight: 0.85,
        indicators: [
          { title: 'Stochastic', ownScale: false },
          { title: 'Quarterly Theory (SMC Prompt)', ownScale: true },
        ],
      },
    ];

    // Hanya Stochastic yang mount sebelum timeout
    h.spawnStudyPane('ind_stoch', 'Stochastic', 1);
    persistReasons.length = 0;

    // Timeout berakhir saat QT belum ter-mount
    await controller.applyPaneLayout(savedLayout, { timeoutMs: 25 });
    assert.equal(h.chart.panes.list().length, 2, 'Sementara baru ada price + Stochastic');

    // Simulasi QT selesai kompilasi/mount SETELAH timeout berakhir (seperti detik ke-5 pada runtime)
    h.spawnStudyPane('ind_qt', 'Quarterly Theory (SMC Prompt)', 1);

    const panesAfterLateMount = h.chart.panes.list();
    assert.equal(
      panesAfterLateMount.length,
      2,
      'QT yang telat mount wajib otomatis digabungkan kembali ke pane Stochastic'
    );
    assert.deepEqual(
      panesAfterLateMount[1].indicators.map((it: any) => ({ title: it.title, ownScale: it.ownScale })),
      [
        { title: 'Stochastic', ownScale: false },
        { title: 'Quarterly Theory (SMC Prompt)', ownScale: true },
      ]
    );
    assert.equal(h.panesMap.get('price')!.heightWeight, 3.4);
    assert.equal(h.panesMap.get(panesAfterLateMount[1].id)!.heightWeight, 0.85);
    assert.equal(
      persistReasons.length,
      0,
      `Rekonsiliasi sticky mount telat tidak boleh memicu auto-save palsu (got: ${persistReasons.join(', ')})`
    );
  });

  it('16. WS3 Auto-Save Guard: saat mount parsial, pane:changed tidak memicu auto-save dan getPaneLayout/snapshot mengembalikan desiredPaneLayout', async () => {
    const h = createFakePaneChartHarness({ withMoveIndicator: true });
    const persistReasons: string[] = [];
    const controller = new ChartSessionController({
      onPersistableStateChange: (reason) => persistReasons.push(reason),
    });
    controller.attach(createMockChartContainer(), { workspaceFactory: () => h.ws });

    const savedLayout = [
      { signature: 'price', weight: 3.3 },
      {
        signature: 'Quarterly Theory (SMC Prompt)|Stochastic',
        weight: 0.9,
        indicators: [
          { title: 'Stochastic', ownScale: false },
          { title: 'Quarterly Theory (SMC Prompt)', ownScale: true },
        ],
      },
    ];

    // Hanya Stochastic yang mount (mount parsial)
    h.spawnStudyPane('ind_stoch', 'Stochastic', 1);
    persistReasons.length = 0;

    await controller.applyPaneLayout(savedLayout, { timeoutMs: 20 });

    // Simulasi event pane:changed saat QT belum ter-mount
    h.panesMap.get('pane-ind_stoch')!.heightWeight = 1.0;
    assert.equal(controller.capturePaneLayoutIfChanged(h.cell), false);
    assert.deepEqual(controller.getPaneLayout(h.cell), savedLayout);
    assert.deepEqual(controller.captureWorkspaceSnapshot().paneLayout, savedLayout);
    assert.equal(persistReasons.length, 0, 'Mount parsial tidak boleh memicu auto-save');
  });

  it('17. WS3 Explicit User Split: setelah settled, aksi user memisah pane memperbarui desiredPaneLayout dan memancarkan paneLayout', async () => {
    const h = createFakePaneChartHarness({ withMoveIndicator: true });
    const persistReasons: string[] = [];
    const controller = new ChartSessionController({
      onPersistableStateChange: (reason) => persistReasons.push(reason),
    });
    controller.attach(createMockChartContainer(), { workspaceFactory: () => h.ws });

    const savedLayout = [
      { signature: 'price', weight: 3.2 },
      {
        signature: 'Quarterly Theory (SMC Prompt)|Stochastic',
        weight: 0.8,
        indicators: [
          { title: 'Stochastic', ownScale: false },
          { title: 'Quarterly Theory (SMC Prompt)', ownScale: true },
        ],
      },
    ];

    h.spawnStudyPane('ind_stoch', 'Stochastic', 1);
    h.spawnStudyPane('ind_qt', 'Quarterly Theory (SMC Prompt)', 1);
    await controller.applyPaneLayout(savedLayout, { timeoutMs: 200 });
    assert.equal(h.chart.panes.list().length, 2);

    persistReasons.length = 0;
    // User secara eksplisit memisahkan QT ke pane baru
    h.chart.panes.moveIndicator('ind_qt', { newPane: true });

    assert.equal(h.chart.panes.list().length, 3);
    assert.ok(
      persistReasons.includes('paneLayout'),
      `Split eksplisit user wajib memancarkan emitPersistableChange('paneLayout') (got: ${persistReasons.join(', ')})`
    );
    const updatedLayout = controller.getPaneLayout(h.cell);
    assert.equal(updatedLayout.length, 3);

    // Simulasi remount setelah split eksplisit: tidak boleh memaksa QT kembali gabung ke Stochastic!
    h.spawnStudyPane('ind_extra', 'RSI', 1);
    assert.equal(h.chart.panes.list().length, 4);
  });

  it('18. WS3 Symbol/Timeframe/Visibility: desiredPaneLayout dipertahankan dan direkonsiliasi ulang pasca remount di multi-chart per-cell', async () => {
    const h1 = createFakePaneChartHarness({ withMoveIndicator: true, cellId: 'c1' });
    const h2 = createFakePaneChartHarness({ withMoveIndicator: true, cellId: 'c2' });

    const remountSplitQt = (harness: ReturnType<typeof createFakePaneChartHarness>, prefix: string) => {
      // Simulasikan engine membongkar QT & me-remount QT ke pane baru terpisah
      for (const [id, meta] of Array.from(harness.indicatorsMeta.entries())) {
        if (meta.title === 'Quarterly Theory (SMC Prompt)') {
          harness.indicatorsMeta.delete(id);
        }
      }
      harness.spawnStudyPane(`${prefix}_qt_remount`, 'Quarterly Theory (SMC Prompt)', 1);
    };

    const ws: any = {
      cells: () => [h1.cell, h2.cell],
      cell: (id: string) => (id === 'c2' ? h2.cell : h1.cell),
      active: h1.cell,
      on: () => () => {},
    };
    (h1.cell as any).setSymbol = (sym: string) => {
      h1.cell.symbol = sym;
      remountSplitQt(h1, 'sym');
    };
    (h1.cell as any).setTimeframe = (tf: string) => {
      h1.cell.timeframe = tf;
      remountSplitQt(h1, 'tf');
    };

    const persistReasons: string[] = [];
    const controller = new ChartSessionController({
      layout: '2v',
      syncConfig: { crosshair: true, viewport: true, symbol: false, timeframe: false, drawings: true, indicators: false },
      onPersistableStateChange: (reason) => persistReasons.push(reason),
    });
    controller.attach(createMockChartContainer(), { workspaceFactory: () => ws });

    // c1 menggabungkan QT + Stochastic, sedangkan c2 memiliki RSI + MACD terpisah
    h1.spawnStudyPane('c1_stoch', 'Stochastic (14, 3, 3)', 1);
    h1.spawnStudyPane('c1_qt', 'Quarterly Theory (SMC Prompt)', 1);
    h2.spawnStudyPane('c2_rsi', 'RSI', 1);
    h2.spawnStudyPane('c2_macd', 'MACD', 1);

    await controller.applyPaneLayout(
      [
        { signature: 'price', weight: 3.1 },
        {
          signature: 'Quarterly Theory (SMC Prompt)|Stochastic (14, 3, 3)',
          weight: 0.9,
          indicators: [
            { title: 'Stochastic (14, 3, 3)', ownScale: false },
            { title: 'Quarterly Theory (SMC Prompt)', ownScale: true },
          ],
        },
      ],
      { timeoutMs: 200 },
      h1.cell
    );
    await controller.applyPaneLayout(
      [
        { signature: 'price', weight: 3.0 },
        { signature: 'RSI', weight: 0.7, indicators: [{ title: 'RSI', ownScale: false }] },
        { signature: 'MACD', weight: 0.7, indicators: [{ title: 'MACD', ownScale: false }] },
      ],
      { timeoutMs: 200 },
      h2.cell
    );

    assert.equal(h1.chart.panes.list().length, 2);
    assert.equal(h2.chart.panes.list().length, 3);
    persistReasons.length = 0;

    // 1. Ganti simbol di c1 yang memicu remount terpisah
    await controller.setSymbol('ETHUSDT');
    assert.equal(h1.chart.panes.list().length, 2, 'Ganti simbol harus mempertahankan QT+Stochastic di 1 pane');
    assert.equal(h2.chart.panes.list().length, 3, 'Sel c2 tidak boleh terganggu');

    // 2. Ganti timeframe di c1 yang memicu remount terpisah
    controller.setTimeframe('1h');
    assert.equal(h1.chart.panes.list().length, 2, 'Ganti timeframe harus mempertahankan QT+Stochastic di 1 pane');
    assert.equal(
      persistReasons.filter((r) => r === 'paneLayout' || r === 'pane:changed' || r === 'indicator:moved').length,
      0,
      'Remount saat ganti simbol/timeframe tidak boleh memicu auto-save pane palsu'
    );

    // 3. Simulasi toggle hide/show yang memicu remount terpisah
    controller.toggleIndicatorVisibility('c1_qt');
    persistReasons.length = 0;
    remountSplitQt(h1, 'vis');
    assert.equal(h1.chart.panes.list().length, 2, 'Toggle hide/show harus mempertahankan QT+Stochastic di 1 pane');
    assert.equal(
      h1.chart.panes.list()[1].indicators.length,
      2,
      'Anggota pane gabungan harus tetap 2 setelah ganti simbol, timeframe, dan toggle visibilitas'
    );
    assert.deepEqual(
      h2.chart.panes.list().slice(1).map((p: any) => p.indicators[0].title),
      ['RSI', 'MACD']
    );
    assert.equal(
      persistReasons.filter((r) => r === 'paneLayout' || r === 'pane:changed' || r === 'indicator:moved').length,
      0,
      `Remount otomatis tidak boleh memicu auto-save pane palsu (got: ${persistReasons.join(', ')})`
    );
  });
});
