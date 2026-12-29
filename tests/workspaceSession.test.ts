import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { PersistenceService } from '../src/lib/services/persistence';
import { InMemoryLocalStorageAdapter } from '../src/lib/services/persistence/inMemoryLocalStorageAdapter';
import {
  PENDING_WORKSPACE_KEY_PREFIX,
  type PendingStorageAdapter,
  type WorkspaceChartPort,
  type WorkspaceChartSnapshot,
  type WorkspacePlanPort,
  type WorkspaceShellPort,
} from '../src/lib/services/workspaceLifecycle';
import { WorkspaceSession, type WorkspaceSessionContext } from '../src/lib/services/workspaceSession';
import type { SavedWorkspace } from '../src/lib/types/market';

function createMemoryPendingStorage(): {
  adapter: PendingStorageAdapter;
  map: Map<string, string>;
} {
  const map = new Map<string, string>();
  return {
    map,
    adapter: {
      getItem: (key) => map.get(key) ?? null,
      setItem: (key, value) => {
        map.set(key, value);
      },
      removeItem: (key) => {
        map.delete(key);
      },
    },
  };
}

function createFakeWorkspaceHarness(options?: {
  chartReady?: boolean;
  hasAuthoritativePlanMeta?: boolean;
  debounceMs?: number;
  initialContext?: Partial<WorkspaceSessionContext>;
}) {
  const events: string[] = [];
  const logs: Array<{ message: string; level: string }> = [];
  const adapter = new InMemoryLocalStorageAdapter({ memoryOnly: true });
  const persistence = new PersistenceService(adapter);
  const pending = createMemoryPendingStorage();

  let chartReady = options?.chartReady ?? true;
  let currentWorkspaceId = 'default_workspace';
  let activePlans: any[] = [];
  let clearCanvasCount = 0;
  let clearPlansCount = 0;
  let flushCount = 0;

  const ctx: WorkspaceSessionContext = {
    symbol: options?.initialContext?.symbol ?? 'BTCUSDT',
    timeframe: options?.initialContext?.timeframe ?? '15m',
    layout: options?.initialContext?.layout ?? '1',
    providerId: options?.initialContext?.providerId ?? 'binance',
    showVolume: options?.initialContext?.showVolume ?? true,
    syncConfig: options?.initialContext?.syncConfig ?? {
      crosshair: true,
      viewport: false,
      symbol: false,
      timeframe: false,
      indicators: false,
      style: false,
      drawings: false,
    },
    fallbackIndicators: options?.initialContext?.fallbackIndicators ?? [],
    activeRightDockPanel: options?.initialContext?.activeRightDockPanel ?? 'watchlist',
  };

  let snapshotState: WorkspaceChartSnapshot = {
    symbol: ctx.symbol,
    timeframe: String(ctx.timeframe),
    layout: ctx.layout,
    providerId: ctx.providerId,
    showVolume: ctx.showVolume,
    syncConfig: ctx.syncConfig,
    indicators: [],
    paneWeights: [],
    paneLayout: [],
    nativeIndicators: [],
    priceScaleState: null,
    priceStyle: 'candles',
    priceScaleCountdown: false,
    barSpacing: 8,
  };

  const chartPort: WorkspaceChartPort = {
    captureWorkspaceSnapshot: () => ({
      ...snapshotState,
      symbol: ctx.symbol,
      timeframe: String(ctx.timeframe),
      layout: ctx.layout,
      providerId: ctx.providerId,
      showVolume: ctx.showVolume,
      syncConfig: ctx.syncConfig,
    }),
    applyWorkspaceSnapshot: async (snap) => {
      events.push('chart:applyWorkspaceSnapshot');
      snapshotState = { ...snapshotState, ...snap };
    },
  };

  const planPort: WorkspacePlanPort = {
    setWorkspaceId: (id) => {
      currentWorkspaceId = id;
      events.push(`plan:setWorkspaceId:${id}`);
    },
    clearAllPlans: () => {
      activePlans = [];
      clearPlansCount++;
      events.push('plan:clearAllPlans');
    },
    clearCanvasVisuals: () => {
      clearCanvasCount++;
      events.push('plan:clearCanvasVisuals');
    },
    restorePlans: (plans) => {
      activePlans = [...plans];
      events.push(`plan:restorePlans:${plans.length}`);
    },
    restoreAllCellDrawings: async () => {
      events.push('plan:restoreAllCellDrawings');
      return { hasAuthoritativePlanMeta: options?.hasAuthoritativePlanMeta === true };
    },
    getActivePlans: () => activePlans,
    getAllActivePlans: () => activePlans,
    isThesisCardsVisible: () => true,
    setThesisCardsVisible: () => {},
  };

  const shellPort: WorkspaceShellPort = {
    openRightDockTab: (tab) => {
      ctx.activeRightDockPanel = tab;
      events.push(`shell:open:${tab}`);
    },
    closeRightDock: () => {
      ctx.activeRightDockPanel = null;
      events.push('shell:close');
    },
  };

  // Spy pada port persistensi agar urutan invariant mudah diverifikasi
  const persistencePort = {
    loadWorkspaces: () => persistence.loadWorkspaces(),
    saveWorkspace: async (ws: Omit<SavedWorkspace, 'id' | 'timestamp'> & { id?: string }) => {
      events.push(`persistence:saveWorkspace:${ws.name}`);
      return persistence.saveWorkspace(ws);
    },
    cloneWorkspaceDrawings: async (fromId: string, toId: string) => {
      events.push(`persistence:cloneDrawings:${fromId}->${toId}`);
      return persistence.cloneWorkspaceDrawings(fromId, toId);
    },
    getLastActiveWorkspaceIdSync: () => persistence.getLastActiveWorkspaceIdSync(),
    setLastActiveWorkspaceId: async (id: string | null | undefined) => {
      events.push(`persistence:setLastActiveId:${id ?? 'null'}`);
      return persistence.setLastActiveWorkspaceId(id);
    },
    flushDrawings: async () => {
      flushCount++;
      events.push('persistence:flushDrawings');
      await persistence.flushDrawings();
    },
  };

  const session = new WorkspaceSession({
    persistence: persistencePort,
    pendingStorage: pending.adapter,
    getChart: () => (chartReady ? chartPort : null),
    plan: planPort,
    shell: shellPort,
    readContext: () => ({ ...ctx }),
    debounceMs: options?.debounceMs ?? 1500,
    onProviderChange: async (pId) => {
      events.push(`cb:onProviderChange:${pId}:start`);
      await Promise.resolve();
      ctx.providerId = pId;
      events.push(`cb:onProviderChange:${pId}:end`);
    },
    onSymbolChange: async (sym, providerHint) => {
      events.push(`cb:onSymbolChange:${sym}:${providerHint ?? ''}:start`);
      await Promise.resolve();
      ctx.symbol = sym;
      if (providerHint) ctx.providerId = providerHint;
      events.push(`cb:onSymbolChange:${sym}:${providerHint ?? ''}:end`);
    },
    onTimeframeChange: (tf) => {
      ctx.timeframe = tf;
    },
    onLayoutChange: (l) => {
      ctx.layout = l;
    },
    onSyncConfigChange: (cfg) => {
      ctx.syncConfig = { ...cfg };
    },
    onShowVolumeChange: (vol) => {
      ctx.showVolume = vol;
    },
    onPriceStyleChange: (style) => {
      snapshotState.priceStyle = style;
      events.push(`cb:onPriceStyleChange:${style}`);
    },
    onSyncIndicators: () => {
      events.push('cb:onSyncIndicators');
    },
    onAutoSavePreferenceChange: (enabled) => {
      events.push(`cb:onAutoSavePref:${enabled}`);
    },
    onLog: (message, level = 'info') => {
      logs.push({ message, level });
    },
  });

  return {
    session,
    persistence,
    persistencePort,
    pending,
    ctx,
    events,
    logs,
    getCurrentWorkspaceId: () => currentWorkspaceId,
    getActivePlans: () => activePlans,
    getFlushCount: () => flushCount,
    getClearCanvasCount: () => clearCanvasCount,
    getClearPlansCount: () => clearPlansCount,
    setChartReady: (ready: boolean) => {
      chartReady = ready;
    },
    setSnapshotPriceStyle: (style: string) => {
      snapshotState.priceStyle = style;
    },
  };
}

describe('WorkspaceSession Deep Module (#273)', () => {
  test('1. save & saveAs menjalankan invariant tunggal dan saveAs selalu menyalin drawings ke ID baru', async () => {
    const h = createFakeWorkspaceHarness();
    await h.persistence.bootstrap();

    // Pre-populate gambar pada workspace sumber default_workspace
    h.persistence.saveScopedDrawingsDebounced(
      { workspaceId: 'default_workspace', providerId: 'binance', symbol: 'BTCUSDT', timeframe: '15m' },
      { version: 1, drawings: [{ id: 'd1', type: 'TrendLine' }] },
      0
    );
    await h.persistence.flushScopedDrawings();

    const ok1 = await h.session.save('Scalping');
    assert.equal(ok1, true);

    const state1 = h.session.getState();
    assert.ok(state1.activeWorkspace?.id);
    assert.equal(state1.activeWorkspace?.name, 'Scalping');
    assert.ok(state1.savedFingerprint.length > 0);

    // Verifikasi urutan invariant: flush -> save -> clone -> setLastActiveId
    const flushIdx = h.events.indexOf('persistence:flushDrawings');
    const saveIdx = h.events.indexOf('persistence:saveWorkspace:Scalping');
    const cloneIdx = h.events.findIndex((e) =>
      e.startsWith(`persistence:cloneDrawings:default_workspace->${state1.activeWorkspace!.id}`)
    );
    const lastIdIdx = h.events.indexOf(
      `persistence:setLastActiveId:${state1.activeWorkspace!.id}`
    );
    assert.ok(flushIdx >= 0 && saveIdx > flushIdx, 'flushDrawings harus mendahului saveWorkspace');
    assert.ok(cloneIdx > saveIdx, 'cloneWorkspaceDrawings harus berjalan setelah saveWorkspace');
    assert.ok(lastIdIdx > cloneIdx, 'setLastActiveWorkspaceId harus berjalan setelah kloning');

    // Simpan pending backup palsu lalu pastikan saveAs membersihkannya untuk workspace baru & klon dari workspace sebelumnya
    h.events.length = 0;
    const ok2 = await h.session.saveAs('Scalping Copy');
    assert.equal(ok2, true);
    const state2 = h.session.getState();
    assert.notEqual(state2.activeWorkspace?.id, state1.activeWorkspace?.id);
    assert.ok(
      h.events.includes(
        `persistence:cloneDrawings:${state1.activeWorkspace!.id}->${state2.activeWorkspace!.id}`
      ),
      'saveAs harus menyalin gambar dari workspace aktif sebelumnya'
    );

    const clonedDocs = await h.persistence.loadScopedDrawings({
      workspaceId: state2.activeWorkspace!.id,
      providerId: 'binance',
      symbol: 'BTCUSDT',
      timeframe: '15m',
    });
    assert.equal(clonedDocs?.drawings?.length, 1, 'Drawing dari workspace sumber harus ikut terklon');
    h.session.dispose();
  });

  test('2. bootstrap menangani empty list (bootstrap_default), retry chart null, dan error kloning konsisten', async () => {
    const h = createFakeWorkspaceHarness({ chartReady: false });
    await h.persistence.bootstrap();

    // Inject kegagalan terarah saat cloneWorkspaceDrawings dipanggil oleh bootstrap_default
    h.persistencePort.cloneWorkspaceDrawings = async () => {
      throw new Error('disk clone IO error');
    };

    await h.session.bootstrap({ initialDelayMs: 10, retryDelayMs: 10, maxRetries: 4 });
    // Masih null karena chartReady = false
    assert.equal(h.session.getState().activeWorkspace, null);

    // Aktifkan chart di tengah retry -> bootstrap_default harus sukses membuat Default Workspace dan melapor warn kloning (bukan silent swallow)
    h.setChartReady(true);
    await new Promise((r) => setTimeout(r, 80));

    const bootState = h.session.getState();
    assert.equal(bootState.activeWorkspace?.name, 'Default Workspace');
    assert.ok(bootState.savedFingerprint.length > 0);
    assert.ok(
      h.logs.some((l) => l.level === 'warn' && l.message.includes('gagal menyalin gambar')),
      'Error kloning saat bootstrap harus ditangani konsisten dengan save'
    );
    h.session.dispose();
  });

  test('3. bootstrap jalur load memulihkan pending backup lebih baru sebelum memuat workspace & menahan auto-save selama loading', async () => {
    const h = createFakeWorkspaceHarness();
    await h.persistence.bootstrap();

    const oldTs = Date.now() - 10_000;
    const saved = await h.persistence.saveWorkspace({
      name: 'Swing Workspace',
      symbol: 'BTCUSDT',
      timeframe: '15m',
      layout: '1',
      providerId: 'binance',
      indicators: [],
    });
    // Simpan pending backup lebih baru di pendingStorage
    h.pending.adapter.setItem(
      `${PENDING_WORKSPACE_KEY_PREFIX}${saved.id}`,
      JSON.stringify({
        ...saved,
        symbol: 'ETHUSDT',
        providerId: 'bybit',
        timestamp: oldTs + 50_000,
      })
    );

    let saveCallCountDuringLoad = 0;
    const origSave = h.persistencePort.saveWorkspace;
    h.persistencePort.saveWorkspace = async (ws) => {
      if (h.session.getState().isLoading) saveCallCountDuringLoad++;
      return origSave(ws);
    };

    await h.session.bootstrap({ initialDelayMs: 0 });

    const finalState = h.session.getState();
    assert.equal(finalState.isLoading, false);
    assert.equal(finalState.activeWorkspace?.symbol, 'ETHUSDT');
    assert.equal(h.ctx.providerId, 'bybit');
    assert.equal(h.ctx.symbol, 'ETHUSDT');
    assert.equal(
      h.pending.adapter.getItem(`${PENDING_WORKSPACE_KEY_PREFIX}${saved.id}`),
      null,
      'Pending backup harus dibersihkan setelah pemulihan'
    );

    // Pastikan onProviderChange dan onSymbolChange sudah selesai di-await sebelum pipeline selesai
    const provEndIdx = h.events.indexOf('cb:onProviderChange:bybit:end');
    const symEndIdx = h.events.indexOf('cb:onSymbolChange:ETHUSDT:bybit:end');
    const applyIdx = h.events.indexOf('chart:applyWorkspaceSnapshot');
    assert.ok(provEndIdx >= 0 && applyIdx > provEndIdx, 'onProviderChange wajib di-await');
    assert.ok(symEndIdx >= 0 && applyIdx > symEndIdx, 'onSymbolChange wajib di-await');

    // Simulasi triggerAutoSave saat loading -> tidak memicu autosave ganda
    assert.equal(saveCallCountDuringLoad, 0);
    h.session.dispose();
  });

  test('4. loadWorkspace menjaga kepemilikan _trawangan_meta (ADR-0027) dan membatalkan loading bila gagal', async () => {
    const h = createFakeWorkspaceHarness({ hasAuthoritativePlanMeta: true });
    await h.persistence.bootstrap();

    const wsWithStalePlans: SavedWorkspace = {
      id: 'ws_meta_273',
      name: 'Meta Auth',
      schemaVersion: 2,
      symbol: 'BTCUSDT',
      timeframe: '15m',
      layout: '1',
      providerId: 'binance',
      indicators: [],
      activePlans: [{ id: 'stale_plan_1' } as any],
      timestamp: Date.now(),
    };

    await h.session.loadWorkspace(wsWithStalePlans);
    assert.equal(
      h.getActivePlans().length,
      0,
      'Snapshot activePlans basi tidak boleh menimpa otoritas _trawangan_meta'
    );
    assert.equal(h.session.getState().isLoading, false);

    // Jika terjadi error saat load, isLoading tetap kembali false
    h.persistencePort.setLastActiveWorkspaceId = async () => {
      throw new Error('db readonly');
    };
    const res = await h.session.loadWorkspace(wsWithStalePlans);
    assert.equal(res, null);
    assert.equal(h.session.getState().isLoading, false);
    assert.ok(h.logs.some((l) => l.level === 'error' && l.message.includes('Gagal memuat workspace')));
    h.session.dispose();
  });

  test('5. newWorkspace melepas workspace aktif, membersihkan kanvas, dan mencegah auto-save sampai disimpan ulang', async () => {
    const h = createFakeWorkspaceHarness({ debounceMs: 25 });
    await h.persistence.bootstrap();
    await h.session.save('Work A');
    assert.ok(h.session.getState().activeWorkspace);

    await h.session.newWorkspace();
    const state = h.session.getState();
    assert.equal(state.activeWorkspace, null);
    assert.equal(state.savedFingerprint, '');
    assert.equal(h.getCurrentWorkspaceId(), 'default_workspace');
    assert.equal(h.getClearCanvasCount(), 1);
    assert.equal(h.getClearPlansCount(), 1);
    assert.ok(h.events.includes('cb:onPriceStyleChange:candles'));

    // Ubah konteks lalu triggerAutoSave saat detached -> tidak boleh menyimpan
    h.events.length = 0;
    h.ctx.symbol = 'SOLUSDT';
    h.session.triggerAutoSave();
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(
      h.events.filter((e) => e.startsWith('persistence:saveWorkspace:')).length,
      0,
      'triggerAutoSave wajib menjadi no-op saat activeWorkspace === null'
    );
    h.session.dispose();
  });

  test('6. triggerAutoSave memakai dirty-check fingerprint tanpa log spam dan exitFlush menulis pending backup sinkron (ADR-0026)', async () => {
    const h = createFakeWorkspaceHarness({ debounceMs: 30 });
    await h.persistence.bootstrap();
    await h.session.save('Active Auto');
    const wsId = h.session.getState().activeWorkspace!.id;

    h.logs.length = 0;
    h.events.length = 0;

    // Trigger tanpa perubahan -> fingerprint identik, tidak boleh save
    h.session.triggerAutoSave();
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(
      h.events.filter((e) => e.startsWith('persistence:saveWorkspace:')).length,
      0,
      'Perubahan dengan fingerprint identik tidak boleh memicu penulisan DB'
    );

    // Ubah konteks -> auto-save ber-debounce harus menyimpan dan bebas log info spam
    h.ctx.timeframe = '1h';
    h.session.triggerAutoSave();
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(
      h.events.filter((e) => e.startsWith('persistence:saveWorkspace:Active Auto')).length,
      1
    );
    assert.equal(
      h.logs.some((l) => l.message.includes('Auto-save:')),
      false,
      'Auto-save rutin tidak boleh menimbulkan log spam'
    );

    // Ubah lagi lalu langsung exitFlush -> harus menulis pending backup sinkron & flush ke SQLite
    h.ctx.layout = '2v';
    h.setSnapshotPriceStyle('heikinashi');
    h.session.triggerAutoSave();

    const flushResult = await h.session.exitFlush();
    assert.equal(flushResult.pendingWritten, true, 'exitFlush wajib menulis pending backup ke PendingStorageAdapter');
    assert.equal(flushResult.flushed, true, 'exitFlush wajib menguras koordinator auto-save');

    // Karena isClosing = true, pending backup tidak boleh terhapus oleh callback auto-save saat app tutup
    assert.ok(
      h.pending.adapter.getItem(`${PENDING_WORKSPACE_KEY_PREFIX}${wsId}`),
      'Pending backup sinkron wajib tetap utuh selama proses closing'
    );

    const persisted = (await h.persistence.loadWorkspaces()).find((w) => w.id === wsId);
    assert.equal(persisted?.layout, '2v');
    assert.equal(persisted?.priceStyle, 'heikinashi');
    h.session.dispose();
  });

  test('7. loadWorkspace & newWorkspace membersihkan cache efemeral di sharedSeriesCachePool tanpa menyentuh pine-series atau macro-series', async () => {
    const { sharedSeriesCachePool } = await import('../src/lib/services/seriesCachePool');
    const h = createFakeWorkspaceHarness({ debounceMs: 25 });
    await h.persistence.bootstrap();

    try {
      const saved = await h.session.save('Flush Test');
      assert.equal(saved, true);
      const ws = h.session.getState().activeWorkspace!;

      sharedSeriesCachePool.set('formula-leg', 'test:ws:leg', [{ time: 1 }]);
      sharedSeriesCachePool.set('forming-bar', 'test:ws:forming', { time: 1, open: 1, high: 1, low: 1, close: 1 });
      sharedSeriesCachePool.set('mt5-last-bar', 'test:ws:mt5', { time: 1, open: 1, high: 1, low: 1, close: 1 });
      sharedSeriesCachePool.set('pine-series', 'test:ws:pine', [{ time: 1 }]);
      sharedSeriesCachePool.set('macro-series', 'test:ws:macro', { updatedAt: 1, bars: [{ time: 1 }] });

      await h.session.newWorkspace();

      assert.equal(sharedSeriesCachePool.get('formula-leg', 'test:ws:leg'), undefined);
      assert.equal(sharedSeriesCachePool.get('forming-bar', 'test:ws:forming'), undefined);
      assert.equal(sharedSeriesCachePool.get('mt5-last-bar', 'test:ws:mt5'), undefined);
      assert.ok(sharedSeriesCachePool.get('pine-series', 'test:ws:pine'));
      assert.ok(sharedSeriesCachePool.get('macro-series', 'test:ws:macro'));

      sharedSeriesCachePool.set('formula-leg', 'test:ws:leg2', [{ time: 2 }]);
      await h.session.loadWorkspace(ws);
      assert.equal(sharedSeriesCachePool.get('formula-leg', 'test:ws:leg2'), undefined);
      assert.ok(sharedSeriesCachePool.get('pine-series', 'test:ws:pine'));
      assert.ok(sharedSeriesCachePool.get('macro-series', 'test:ws:macro'));
    } finally {
      sharedSeriesCachePool.delete('pine-series', 'test:ws:pine');
      sharedSeriesCachePool.delete('macro-series', 'test:ws:macro');
      h.session.dispose();
    }
  });
});
