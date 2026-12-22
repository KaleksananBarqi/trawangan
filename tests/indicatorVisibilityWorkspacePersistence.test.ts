import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { IndicatorRegistry } from '../src/lib/services/indicatorRegistry';
import { ChartStudyManager } from '../src/lib/services/chartStudyManager';
import { normalizeWorkspace } from '../src/lib/services/persistence/workspaceSchema';
import { computeWorkspaceFingerprint } from '../src/lib/services/persistence/workspaceService';

function createMockHandle(opts: {
  id: string;
  title: string;
  source?: string;
  nativeType?: string;
  visible?: boolean;
}) {
  const handle: any = {
    id: opts.id,
    title: opts.title,
    source: opts.source,
    nativeType: opts.nativeType,
    visible: opts.visible ?? true,
    setVisibleCalls: [] as boolean[],
    setVisible(v: boolean) {
      this.visible = Boolean(v);
      this.setVisibleCalls.push(Boolean(v));
    },
    remove() {
      this.removed = true;
    },
    inputValues() {
      return this.inputs || {};
    },
    setInputs(next: Record<string, any>) {
      this.inputs = { ...(this.inputs || {}), ...next };
    },
  };
  return handle;
}

function createMockCell(id: string) {
  const mounted: any[] = [];
  let seq = 0;
  const chart: any = {
    indicators: () => mounted.filter((m) => !m.removed),
    addIndicator(source: string, opts: any = {}) {
      seq += 1;
      const h = createMockHandle({
        id: `${id}-pine-${seq}`,
        title: opts.title || 'Indicator',
        source,
        visible: true,
      });
      mounted.push(h);
      return h;
    },
    addNativeIndicator(type: string, opts: any = {}) {
      seq += 1;
      const h = createMockHandle({
        id: `${id}-native-${seq}`,
        title: opts.title || type,
        nativeType: type,
        visible: true,
      });
      mounted.push(h);
      return h;
    },
    panes: {
      list: () => [],
    },
  };
  return { id, chart, mounted };
}

describe('Track B: Indicator Visibility Workspace Persistence', () => {
  test('1. Sembunyikan Pine indicator lewat toggleStudyVisibility -> fingerprint berubah & pulih tersembunyi', async () => {
    const registry = new IndicatorRegistry();
    const persistReasons: string[] = [];
    const manager = new ChartStudyManager(registry, {
      onPersistableChange: (reason) => persistReasons.push(reason),
    });

    const cell = createMockCell('cell-0');
    const added = await manager.addStudyToCells([cell], {
      language: 'pine',
      title: 'EMA 21',
      source: 'plot(ta.ema(close, 21))',
      visible: true,
    });
    assert.equal(added.ok, true);

    const beforeSnap = manager.captureCellStudies(cell);
    const fpBefore = computeWorkspaceFingerprint({
      id: 'ws-vis',
      symbol: 'BTCUSDT',
      timeframe: '15m',
      layout: '1',
      providerId: 'binance',
      indicators: beforeSnap.pine,
    });

    const nextVis = manager.toggleStudyVisibility(added.firstHandle.id, true);
    assert.equal(nextVis, false);
    assert.ok(persistReasons.includes('indicator:visibility'));

    const afterSnap = manager.captureCellStudies(cell);
    assert.equal(afterSnap.pine[0].visible, false);

    const normalized = normalizeWorkspace({
      id: 'ws-vis',
      symbol: 'BTCUSDT',
      timeframe: '15m',
      layout: '1',
      providerId: 'binance',
      indicators: afterSnap.pine,
      nativeIndicators: afterSnap.native,
    });
    assert.equal(normalized.indicators[0].visible, false);
    assert.notEqual(computeWorkspaceFingerprint(normalized), fpBefore);

    // Restore ke cell baru
    const restoreRegistry = new IndicatorRegistry();
    const restoreManager = new ChartStudyManager(restoreRegistry);
    const restoredCell = createMockCell('cell-restore');
    await restoreManager.restoreCellStudies(restoredCell, afterSnap);
    const restoredSnap = restoreManager.captureCellStudies(restoredCell);
    assert.equal(restoredSnap.pine.length, 1);
    assert.equal(restoredSnap.pine[0].visible, false);
    assert.equal(restoredCell.chart.indicators()[0].visible, false);
  });

  test('2. Klik ikon mata pada legend Vela (indicator:visibility) menyinkronkan registry dan sel follower', async () => {
    const registry = new IndicatorRegistry();
    const volumeEvents: boolean[] = [];
    const manager = new ChartStudyManager(registry, {
      onVolumeVisibilityChanged: (_cell, visible) => volumeEvents.push(visible),
    });

    const cell0 = createMockCell('cell-0');
    const cell1 = createMockCell('cell-1');
    const added = await manager.addStudyToCells([cell0, cell1], {
      language: 'pine',
      title: 'RSI 14',
      source: 'plot(ta.rsi(close, 14))',
      visible: true,
    });
    assert.equal(added.handles.length, 2);

    // Simulasi klik mata langsung di Vela pada cell0 (handle berubah langsung tanpa lewat toggleStudyVisibility)
    added.handles[0].visible = false;
    manager.syncExternalVisibility(cell0, { id: added.handles[0].id, visible: false }, true);

    assert.equal(registry.getEntry(added.handles[0].id)?.visible, false);
    assert.equal(added.handles[1].visible, false, 'Sel follower harus ikut disembunyikan saat sync aktif');

    // Simulasi volume disembunyikan lewat legend Vela
    const vol = await manager.addStudyToCells([cell0], {
      language: 'native',
      nativeType: 'volume',
      title: 'Volume',
      visible: true,
    });
    vol.firstHandle.visible = false;
    manager.syncExternalVisibility(cell0, { id: vol.firstHandle.id }, false);
    assert.equal(registry.getEntry(vol.firstHandle.id)?.visible, false);
    assert.deepEqual(volumeEvents, [false]);
  });

  test('3. Dua instance Pine dengan judul identik (EMA) mempertahankan visibilitas per-instance', async () => {
    const registry = new IndicatorRegistry();
    const manager = new ChartStudyManager(registry);
    const cell = createMockCell('cell-dup');

    await manager.addStudy(
      cell,
      { language: 'pine', title: 'EMA', source: 'plot(ta.ema(close, 20))', visible: true },
      { deduplicate: false, register: true }
    );
    const hiddenHandle = await manager.addStudy(
      cell,
      { language: 'pine', title: 'EMA', source: 'plot(ta.ema(close, 50))', visible: false },
      { deduplicate: false, register: true }
    );

    assert.equal(cell.chart.indicators().length, 2);
    assert.equal(hiddenHandle.visible, false);

    const snap = manager.captureCellStudies(cell);
    assert.equal(snap.pine.length, 2);
    assert.deepEqual(
      snap.pine.map((p) => p.visible),
      [true, false]
    );

    // Pastikan restore tanpa deduplicate melestarikan kedua instance & status mata masing-masing
    const cell2 = createMockCell('cell-dup-restore');
    const reg2 = new IndicatorRegistry();
    const mgr2 = new ChartStudyManager(reg2);
    for (const p of snap.pine) {
      await mgr2.addStudy(
        cell2,
        {
          language: 'pine',
          title: p.title,
          source: p.source,
          visible: p.visible !== false,
        },
        { deduplicate: false, register: true }
      );
    }
    const restored = mgr2.captureCellStudies(cell2);
    assert.equal(restored.pine.length, 2);
    assert.deepEqual(
      restored.pine.map((p) => p.visible),
      [true, false]
    );
  });

  test('4. Native Volume Overlay tersembunyi tetap tersembunyi setelah restore & fingerprint mendeteksi perubahan', async () => {
    const registry = new IndicatorRegistry();
    const manager = new ChartStudyManager(registry);
    const cell = createMockCell('cell-vol');

    const added = await manager.addStudyToCells([cell], {
      language: 'native',
      nativeType: 'volume',
      title: 'Volume',
      visible: true,
    });
    const fpVisible = computeWorkspaceFingerprint({
      id: 'ws-vol',
      symbol: 'BTCUSDT',
      timeframe: '15m',
      layout: '1',
      providerId: 'binance',
      nativeIndicators: manager.captureCellStudies(cell).native,
    });

    manager.toggleStudyVisibility(added.firstHandle.id, true);
    const snap = manager.captureCellStudies(cell, { includeUnregisteredVolume: true });
    assert.equal(snap.native[0].visible, false);

    const fpHidden = computeWorkspaceFingerprint({
      id: 'ws-vol',
      symbol: 'BTCUSDT',
      timeframe: '15m',
      layout: '1',
      providerId: 'binance',
      nativeIndicators: snap.native,
    });
    assert.notEqual(fpHidden, fpVisible);

    // Restore ke cell yang sudah memiliki Volume default visible: true
    const restoreCell = createMockCell('cell-vol-restore');
    const existingVol = restoreCell.chart.addNativeIndicator('volume');
    assert.equal(existingVol.visible, true);

    const reg2 = new IndicatorRegistry();
    const mgr2 = new ChartStudyManager(reg2);
    await mgr2.restoreCellStudies(restoreCell, snap);
    assert.equal(existingVol.visible, false, 'Volume eksisting wajib disembunyikan sesuai snapshot');
  });

  test('5. Bulk hide (toggleAllStudiesVisibility) memicu persistensi dan memutasi handle + volume + registry', async () => {
    const registry = new IndicatorRegistry();
    const persistReasons: string[] = [];
    const volEvents: boolean[] = [];
    const manager = new ChartStudyManager(registry, {
      onPersistableChange: (reason) => persistReasons.push(reason),
      onVolumeVisibilityChanged: (_cell, visible) => volEvents.push(visible),
    });

    const cell = createMockCell('cell-bulk');
    await manager.addStudy(cell, {
      language: 'pine',
      title: 'MACD',
      source: 'plot(close)',
      visible: true,
    });
    await manager.addStudy(cell, {
      language: 'native',
      nativeType: 'volume',
      title: 'Volume',
      visible: true,
    });

    persistReasons.length = 0;
    const isHidden = manager.toggleAllStudiesVisibility(cell);
    assert.equal(isHidden, true);
    assert.ok(persistReasons.includes('indicator:visibility'));
    assert.deepEqual(volEvents, [false]);
    for (const ind of cell.chart.indicators()) {
      assert.equal(ind.visible, false);
      assert.equal(registry.getEntry(ind.id)?.visible, false);
    }

    const snap = manager.captureCellStudies(cell);
    assert.equal(snap.pine[0].visible, false);
    assert.equal(snap.native[0].visible, false);
  });

  test('6. Multi-cell workspace dengan syncConfig.indicators = false menyimpan & memulihkan visibilitas independen', async () => {
    const registry = new IndicatorRegistry();
    const manager = new ChartStudyManager(registry);
    const cell0 = createMockCell('cell-0');
    const cell1 = createMockCell('cell-1');

    await manager.addStudy(
      cell0,
      { language: 'pine', title: 'Supertrend', source: 'plot(close)', visible: false },
      { deduplicate: false, register: true }
    );
    await manager.addStudy(
      cell1,
      { language: 'pine', title: 'Supertrend', source: 'plot(close)', visible: true },
      { deduplicate: false, register: true }
    );

    const ws = normalizeWorkspace({
      id: 'ws-multi',
      symbol: 'BTCUSDT',
      timeframe: '15m',
      layout: '2v',
      providerId: 'binance',
      syncConfig: { indicators: false },
      cells: [
        { symbol: 'BTCUSDT', timeframe: '15m', providerId: 'binance', indicators: manager.captureCellStudies(cell0).pine },
        { symbol: 'ETHUSDT', timeframe: '15m', providerId: 'binance', indicators: manager.captureCellStudies(cell1).pine },
      ],
    });

    assert.equal(ws.cells?.[0].indicators?.[0].visible, false);
    assert.equal(ws.cells?.[1].indicators?.[0].visible, true);

    const fp = computeWorkspaceFingerprint(ws);
    const wsToggled = normalizeWorkspace({
      ...ws,
      cells: [
        { ...ws.cells![0], indicators: [{ ...ws.cells![0].indicators![0], visible: true }] },
        ws.cells![1],
      ],
    });
    assert.notEqual(computeWorkspaceFingerprint(wsToggled), fp);
  });
});
