/**
 * Tes Siklus Hidup Idle Reclaim Worker PineTS (Plan P6.1)
 *
 * Memverifikasi seam publik:
 * 1. Pelacakan eksekusi aktif, terminateIfIdle, dan transparent respawn di TrawanganPineWorkerEngine.
 * 2. Penjadwalan reclaim 60 detik di PineRuntimeCoordinator serta eviksi namespace 'pine-series'.
 */

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { TrawanganPineWorkerEngine } from '../src/lib/services/pineSeriesAdapter';
import {
  PineRuntimeCoordinator,
  IDLE_RECLAIM_DELAY_MS,
} from '../src/lib/services/pineRuntimeCoordinator';
import { createSeriesCachePool, sharedSeriesCachePool } from '../src/lib/services/seriesCachePool';

function createFakeWorkerFactory() {
  let spawnCount = 0;
  let terminateCount = 0;
  const workers: Array<{
    id: number;
    terminated: boolean;
    listeners: Map<string, Array<(event: { data: unknown }) => void>>;
    messages: any[];
    postMessage(msg: any): void;
    addEventListener(type: string, listener: (event: { data: unknown }) => void): void;
    terminate(): void;
    emitMessage(data: any): void;
  }> = [];

  const createWorker = () => {
    const worker = {
      id: ++spawnCount,
      terminated: false,
      listeners: new Map<string, Array<(event: { data: unknown }) => void>>(),
      messages: [] as any[],
      postMessage(msg: any) {
        this.messages.push(msg);
      },
      addEventListener(type: string, listener: (event: { data: unknown }) => void) {
        const list = this.listeners.get(type) ?? [];
        list.push(listener);
        this.listeners.set(type, list);
      },
      terminate() {
        if (!this.terminated) {
          this.terminated = true;
          terminateCount += 1;
        }
      },
      emitMessage(data: any) {
        const list = this.listeners.get('message') ?? [];
        for (const fn of list) fn({ data });
      },
    };
    workers.push(worker);
    return worker;
  };

  return {
    createWorker,
    workers,
    getSpawnCount: () => spawnCount,
    getTerminateCount: () => terminateCount,
  };
}

describe('P6.1 - TrawanganPineWorkerEngine idle tracking & soft reclaim', () => {
  test('tidak terminate saat eksekusi aktif, lalu terminate setelah idle melewati maxIdleMs dan bisa respawn', () => {
    const factory = createFakeWorkerFactory();
    const engine = new TrawanganPineWorkerEngine({
      createWorker: factory.createWorker,
    });

    assert.equal(engine.isIdle(), true);
    assert.equal(engine.isDisposed(), false);

    // Jalankan sesi static -> activeExecutions menjadi 1
    let doneCalled = false;
    const session = engine.execute(
      {
        prepared: { id: 'p1' },
        market: { symbol: 'BTCUSDT', timeframe: '15' },
        bars: [{ time: 1000, open: 1, high: 2, low: 1, close: 2, volume: 10 }],
        mode: 'static',
      },
      {
        onModel: () => {},
        onDone: () => {
          doneCalled = true;
        },
        onError: () => {},
      }
    );

    assert.equal(engine.isIdle(), false);
    assert.equal(factory.getSpawnCount(), 1);
    assert.equal(engine.terminateIfIdle(Date.now() + 120_000, 60_000), false);
    assert.equal(factory.getTerminateCount(), 0);

    // Worker mengirim sinyal selesai -> engine kembali idle
    const firstWorker = factory.workers[0];
    const execMsg = firstWorker.messages.find((m) => m.kind === 'execute');
    firstWorker.emitMessage({ kind: 'done', sessionId: execMsg.sessionId });
    assert.equal(doneCalled, true);
    assert.equal(engine.isIdle(), true);

    // Belum mencapai batas idle 60 detik
    const settledAt = Date.now();
    assert.equal(engine.terminateIfIdle(settledAt + 59_999, 60_000), false);
    assert.equal(factory.getTerminateCount(), 0);

    // Tepat 60 detik idle -> worker dihentikan dan ditandai disposed
    assert.equal(engine.terminateIfIdle(settledAt + 60_000, 60_000), true);
    assert.equal(factory.getTerminateCount(), 1);
    assert.equal(engine.isDisposed(), true);

    // Pemanggilan stop() setelah settled tidak membuat counter negatif
    session.stop();
    assert.equal(engine.isIdle(), true);

    // Pemanggilan execute() berikutnya memicu transparent respawn ke worker baru
    const session2 = engine.execute(
      {
        prepared: { id: 'p2' },
        market: { symbol: 'ETHUSDT', timeframe: '15' },
        bars: [{ time: 2000, open: 1, high: 2, low: 1, close: 2, volume: 10 }],
        mode: 'live',
      },
      {
        onModel: () => {},
        onDone: () => {},
        onError: () => {},
      }
    );

    assert.equal(factory.getSpawnCount(), 2, 'Worker baru harus di-spawn saat execute setelah reclaim');
    assert.equal(engine.isDisposed(), false);
    assert.equal(engine.isIdle(), false, 'Sesi live tetap aktif sampai stop() dipanggil');

    session2.stop();
    assert.equal(engine.isIdle(), true);
  });
});

function createMockCell(id = 'cell_1', symbol = 'BTCUSDT') {
  const listeners = new Map<string, Set<Function>>();
  let indicators: any[] = [];
  const chart = {
    on(event: string, fn: Function) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(fn);
      return () => listeners.get(event)?.delete(fn);
    },
    off(event: string, fn: Function) {
      listeners.get(event)?.delete(fn);
    },
    emit(event: string, payload?: any) {
      const fns = listeners.get(event);
      if (fns) {
        for (const fn of [...fns]) fn(payload);
      }
    },
    indicators() {
      return indicators;
    },
  };

  return {
    id,
    symbol,
    chart,
    setIndicators(list: any[]) {
      indicators = list;
    },
  };
}

describe('P6.1 - PineRuntimeCoordinator 60s idle reclaim', () => {
  test('reclaim worker tepat setelah 60 detik idle (0 indikator) dan memanggil evictNamespace(pine-series)', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
    const factory = createFakeWorkerFactory();
    const coordinator = new PineRuntimeCoordinator();

    // Seed sharedSeriesCachePool namespace 'pine-series' (kontrak P1)
    sharedSeriesCachePool.set('pine-series', 'binance:TESTP6:15m', [
      { time: 1000, open: 1, high: 2, low: 1, close: 2, volume: 10 },
    ]);
    const statsBefore = sharedSeriesCachePool.getStats('pine-series');
    assert.ok(statsBefore.entries >= 1);

    const evictionsBefore = sharedSeriesCachePool.getStats('pine-series').evictions;

    const cell = createMockCell('cell_p6_reclaim', 'BTCUSDT');
    coordinator.attachCell(cell);
    const engine = coordinator.createWorkerEngine({ createWorker: factory.createWorker });

    const session = engine.execute(
      {
        prepared: { id: 'p_reclaim' },
        market: { symbol: 'BTCUSDT', timeframe: '15' },
        bars: [{ time: 1000, open: 1, high: 2, low: 1, close: 2, volume: 10 }],
        mode: 'static',
      },
      { onModel: () => {}, onDone: () => {}, onError: () => {} }
    );
    cell.setIndicators([{ id: 'ind_1', title: 'EMA' }]);
    cell.chart.emit('indicator:added', { id: 'ind_1' });

    // Worker selesai menjalankan static run, tapi indikator masih aktif -> tidak boleh reclaim
    const execMsg = factory.workers[0].messages.find((m) => m.kind === 'execute');
    factory.workers[0].emitMessage({ kind: 'done', sessionId: execMsg.sessionId });
    session.stop();

    t.mock.timers.tick(IDLE_RECLAIM_DELAY_MS * 2);
    assert.equal(factory.getTerminateCount(), 0, 'Tidak boleh terminate selama masih ada indikator aktif');
    assert.equal(
      sharedSeriesCachePool.getStats('pine-series').evictions,
      evictionsBefore,
      'Cache pine-series tidak boleh dieviksi selama indikator masih aktif'
    );

    // Hapus indikator terakhir -> timer 60 detik mulai berjalan
    cell.setIndicators([]);
    cell.chart.emit('indicator:removed', { id: 'ind_1' });

    t.mock.timers.tick(IDLE_RECLAIM_DELAY_MS - 1);
    assert.equal(factory.getTerminateCount(), 0, 'Belum boleh terminate sebelum 60 detik penuh');
    assert.equal(
      sharedSeriesCachePool.getStats('pine-series').evictions,
      evictionsBefore,
      'Cache pine-series belum boleh dieviksi sebelum 60 detik penuh'
    );

    t.mock.timers.tick(1);
    assert.equal(factory.getTerminateCount(), 1, 'Worker harus di-terminate tepat di 60 detik idle');
    assert.equal(engine.isDisposed(), true);
    assert.equal(
      sharedSeriesCachePool.getStats('pine-series').entries,
      0,
      'Namespace pine-series wajib dieviksi saat reclaim idle'
    );
    assert.ok(
      sharedSeriesCachePool.getStats('pine-series').evictions > evictionsBefore,
      'Eviction counter pine-series wajib bertambah saat reclaim idle'
    );

    coordinator.dispose();
  });

  test('script:run baru sebelum 60 detik membatalkan timer reclaim', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 2_000_000 });
    const cachePool = createSeriesCachePool();
    cachePool.set('pine-series', 'binance:ETHUSDT:15m', [
      { time: 1000, open: 1, high: 2, low: 1, close: 2, volume: 10 },
    ]);

    const factory = createFakeWorkerFactory();
    const coordinator = new PineRuntimeCoordinator({
      fetchSeriesOptions: { cachePool },
    });

    const cell = createMockCell('cell_p6_cancel', 'ETHUSDT');
    coordinator.attachCell(cell);
    const engine = coordinator.createWorkerEngine({ createWorker: factory.createWorker });
    const session = engine.execute(
      {
        prepared: { id: 'p_cancel' },
        market: { symbol: 'ETHUSDT', timeframe: '15' },
        bars: [{ time: 1000, open: 1, high: 2, low: 1, close: 2, volume: 10 }],
        mode: 'static',
      },
      { onModel: () => {}, onDone: () => {}, onError: () => {} }
    );
    const execMsg = factory.workers[0].messages.find((m) => m.kind === 'execute');
    factory.workers[0].emitMessage({ kind: 'done', sessionId: execMsg.sessionId });
    session.stop();

    cell.setIndicators([{ id: 'ind_c1', title: 'RSI' }]);
    cell.chart.emit('indicator:added', { id: 'ind_c1' });
    cell.setIndicators([]);
    cell.chart.emit('indicator:removed', { id: 'ind_c1' });

    // Maju 30 detik, lalu script:run baru datang sebelum batas 60 detik
    t.mock.timers.tick(30_000);
    cell.setIndicators([{ id: 'ind_c2', title: 'MACD' }]);
    cell.chart.emit('script:run', { id: 'ind_c2', title: 'MACD', kind: 'indicator' });

    // Lewati 60 detik sejak penghapusan pertama -> worker tidak boleh direclaim
    t.mock.timers.tick(IDLE_RECLAIM_DELAY_MS * 2);
    assert.equal(factory.getTerminateCount(), 0);
    assert.equal(engine.isDisposed(), false);
    assert.equal(cachePool.getStats('pine-series').evictions, 0);

    coordinator.dispose();
  });

  test('tidak terminate saat eksekusi live masih berjalan walau 0 indikator tercatat', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 3_000_000 });
    const cachePool = createSeriesCachePool();
    cachePool.set('pine-series', 'binance:SOLUSDT:5m', [
      { time: 1000, open: 1, high: 2, low: 1, close: 2, volume: 10 },
    ]);

    const factory = createFakeWorkerFactory();
    const coordinator = new PineRuntimeCoordinator({
      fetchSeriesOptions: { cachePool },
    });
    const cell = createMockCell('cell_p6_busy', 'SOLUSDT');
    coordinator.attachCell(cell);

    const engine = coordinator.createWorkerEngine({ createWorker: factory.createWorker });
    const liveSession = engine.execute(
      {
        prepared: { id: 'p_live' },
        market: { symbol: 'SOLUSDT', timeframe: '5' },
        bars: [{ time: 1000, open: 1, high: 2, low: 1, close: 2, volume: 10 }],
        mode: 'live',
      },
      { onModel: () => {}, onDone: () => {}, onError: () => {} }
    );

    cell.chart.emit('indicator:added', { id: 'ind_live' });
    cell.chart.emit('indicator:removed', { id: 'ind_live' });

    t.mock.timers.tick(IDLE_RECLAIM_DELAY_MS * 2);
    assert.equal(factory.getTerminateCount(), 0, 'Worker dengan eksekusi aktif tidak boleh di-terminate');
    assert.equal(cachePool.getStats('pine-series').evictions, 0);

    liveSession.stop();
    coordinator.dispose();
  });

  test('multi-cell hanya reclaim setelah sel terakhir dilepas (disposeCell) dan respawn tetap terlacak', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 4_000_000 });
    const cachePool = createSeriesCachePool();
    cachePool.set('pine-series', 'binance:BTCUSDT:1h', [
      { time: 1000, open: 1, high: 2, low: 1, close: 2, volume: 10 },
    ]);

    const factory = createFakeWorkerFactory();
    const coordinator = new PineRuntimeCoordinator({
      fetchSeriesOptions: { cachePool },
    });

    const cell1 = createMockCell('cell_1', 'BTCUSDT');
    const cell2 = createMockCell('cell_2', 'ETHUSDT');
    coordinator.attachCell(cell1);
    coordinator.attachCell(cell2);
    const engine = coordinator.createWorkerEngine({ createWorker: factory.createWorker });
    void engine.prepare('//@version=6\nindicator("Init")', 'inst_multi');

    cell1.setIndicators([{ id: 'ind_a', title: 'EMA A' }]);
    cell1.chart.emit('indicator:added', { id: 'ind_a' });
    cell2.setIndicators([{ id: 'ind_b', title: 'EMA B' }]);
    cell2.chart.emit('indicator:added', { id: 'ind_b' });

    // Hapus indikator di cell1 saja -> cell2 masih punya indikator aktif
    cell1.setIndicators([]);
    cell1.chart.emit('indicator:removed', { id: 'ind_a' });
    t.mock.timers.tick(IDLE_RECLAIM_DELAY_MS * 2);
    assert.equal(factory.getTerminateCount(), 0);

    // Lepas cell2 -> seluruh indikator aktif menjadi 0 -> timer 60 detik berjalan
    coordinator.disposeCell(cell2);
    t.mock.timers.tick(IDLE_RECLAIM_DELAY_MS);
    assert.equal(factory.getTerminateCount(), 1);
    assert.equal(engine.isDisposed(), true);
    assert.equal(cachePool.getStats('pine-series').entries, 0);

    // Transparent respawn pada engine yang sama lalu lepas lagi -> wajib direclaim kedua kalinya
    const session = engine.execute(
      {
        prepared: { id: 'p_respawn' },
        market: { symbol: 'BTCUSDT', timeframe: '15' },
        bars: [{ time: 2000, open: 1, high: 2, low: 1, close: 2, volume: 10 }],
        mode: 'static',
      },
      { onModel: () => {}, onDone: () => {}, onError: () => {} }
    );
    const execMsg = factory.workers[1].messages.find((m) => m.kind === 'execute');
    factory.workers[1].emitMessage({ kind: 'done', sessionId: execMsg.sessionId });
    session.stop();

    cell1.setIndicators([{ id: 'ind_c', title: 'EMA C' }]);
    cell1.chart.emit('indicator:added', { id: 'ind_c' });
    cell1.setIndicators([]);
    cell1.chart.emit('indicator:removed', { id: 'ind_c' });
    t.mock.timers.tick(IDLE_RECLAIM_DELAY_MS);
    assert.equal(factory.getTerminateCount(), 2, 'Worker hasil respawn wajib bisa direclaim ulang');

    coordinator.dispose();
  });

  test('session.stop() sedikit setelah indicator:removed tetap menjadwalkan ulang sampai 60s penuh', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 5_000_000 });
    const cachePool = createSeriesCachePool();
    const factory = createFakeWorkerFactory();
    const coordinator = new PineRuntimeCoordinator({
      fetchSeriesOptions: { cachePool },
    });

    const cell = createMockCell('cell_p6_stop_delay', 'BTCUSDT');
    coordinator.attachCell(cell);
    const engine = coordinator.createWorkerEngine({ createWorker: factory.createWorker });
    const liveSession = engine.execute(
      {
        prepared: { id: 'p_delay' },
        market: { symbol: 'BTCUSDT', timeframe: '15' },
        bars: [{ time: 1000, open: 1, high: 2, low: 1, close: 2, volume: 10 }],
        mode: 'live',
      },
      { onModel: () => {}, onDone: () => {}, onError: () => {} }
    );

    cell.chart.emit('indicator:added', { id: 'ind_d' });
    cell.chart.emit('indicator:removed', { id: 'ind_d' });

    // stop() dipanggil 100ms setelah indicator:removed
    t.mock.timers.tick(100);
    liveSession.stop();

    // T+60_000 sejak indicator:removed: baru idle 59_900ms
    t.mock.timers.tick(IDLE_RECLAIM_DELAY_MS - 100);
    assert.equal(factory.getTerminateCount(), 0);

    // T+60_100 sejak indicator:removed: sudah idle penuh 60_000ms
    t.mock.timers.tick(100);
    assert.equal(factory.getTerminateCount(), 1);
    assert.equal(engine.isDisposed(), true);

    coordinator.dispose();
  });

  test('menjadwalkan ulang reclaim jika engine masih sibuk saat timer 60s pertama terpicu', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 5_500_000 });
    const cachePool = createSeriesCachePool();
    cachePool.set('pine-series', 'binance:DOGEUSDT:15m', [
      { time: 1000, open: 1, high: 2, low: 1, close: 2, volume: 10 },
    ]);

    const factory = createFakeWorkerFactory();
    const coordinator = new PineRuntimeCoordinator({
      fetchSeriesOptions: { cachePool },
    });

    const cell = createMockCell('cell_p6_reschedule_busy', 'DOGEUSDT');
    coordinator.attachCell(cell);
    const engine = coordinator.createWorkerEngine({ createWorker: factory.createWorker });
    const liveSession = engine.execute(
      {
        prepared: { id: 'p_busy_resched' },
        market: { symbol: 'DOGEUSDT', timeframe: '15' },
        bars: [{ time: 1000, open: 1, high: 2, low: 1, close: 2, volume: 10 }],
        mode: 'live',
      },
      { onModel: () => {}, onDone: () => {}, onError: () => {} }
    );

    cell.chart.emit('indicator:added', { id: 'ind_rb' });
    cell.chart.emit('indicator:removed', { id: 'ind_rb' });

    // Timer 60s pertama terpicu selagi engine masih sibuk -> tidak boleh terminate, namun harus dijadwalkan ulang
    t.mock.timers.tick(IDLE_RECLAIM_DELAY_MS);
    assert.equal(factory.getTerminateCount(), 0);
    assert.equal(cachePool.getStats('pine-series').evictions, 0);

    // Engine selesai tanpa ada event indicator:removed baru
    liveSession.stop();

    // Tunggu siklus timer berikutnya -> worker & cache pine-series wajib direclaim
    t.mock.timers.tick(IDLE_RECLAIM_DELAY_MS * 2);
    assert.equal(factory.getTerminateCount(), 1, 'Worker harus tetap direclaim setelah engine selesai');
    assert.equal(engine.isDisposed(), true);
    assert.equal(cachePool.getStats('pine-series').entries, 0, 'Cache pine-series wajib dieviksi');

    coordinator.dispose();
  });

  test('dispose() membatalkan timer reclaim dan menghentikan seluruh worker terlacak', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 6_000_000 });
    const cachePool = createSeriesCachePool();
    cachePool.set('pine-series', 'binance:BTCUSDT:5m', [
      { time: 1000, open: 1, high: 2, low: 1, close: 2, volume: 10 },
    ]);
    const factory = createFakeWorkerFactory();
    const coordinator = new PineRuntimeCoordinator({
      fetchSeriesOptions: { cachePool },
    });

    const cell = createMockCell('cell_p6_dispose', 'BTCUSDT');
    coordinator.attachCell(cell);
    const engine = coordinator.createWorkerEngine({ createWorker: factory.createWorker });
    engine.prepare('//@version=6\nindicator("Test")', 'inst_1');

    cell.chart.emit('indicator:added', { id: 'ind_disp' });
    cell.chart.emit('indicator:removed', { id: 'ind_disp' });

    // dispose() sebelum 60s -> worker langsung berhenti dan timer dibatalkan
    coordinator.dispose();
    assert.equal(factory.getTerminateCount(), 1);
    assert.equal(engine.isDisposed(), true);

    // Maju melewati 60s -> timer sudah dibatalkan sehingga tidak memicu eviksi atau terminate ganda
    t.mock.timers.tick(IDLE_RECLAIM_DELAY_MS * 2);
    assert.equal(factory.getTerminateCount(), 1);
    assert.equal(cachePool.getStats('pine-series').evictions, 0);
  });
});
