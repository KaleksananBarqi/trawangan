import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createChartCellLifecycle } from '../src/lib/services/chartCellLifecycle';

describe('ChartCellLifecycle — manajemen terpusat timer, waiter, dan unsub', () => {
  it('melacak dan membersihkan seluruh 5 kategori melalui getActiveCounts dan disposeAll()', () => {
    const lifecycle = createChartCellLifecycle();
    const calls: string[] = [];

    assert.equal(lifecycle.isDisposed, false);
    assert.deepEqual(lifecycle.getActiveCounts(), {
      timers: 0,
      waits: 0,
      rangeSubs: 0,
      workspaceSubs: 0,
      configSubs: 0,
    });

    const cancelTimer = lifecycle.scheduleTimeout(() => calls.push('timer'), 500);
    const untrackWait = lifecycle.registerWaitCleanup(() => calls.push('wait'));
    const untrackRange = lifecycle.trackVisibleRangeUnsub(() => calls.push('range'));
    const untrackWs = lifecycle.trackWorkspaceEventUnsub(() => calls.push('ws'));
    const untrackCfg = lifecycle.trackConfigChangedUnsub(() => calls.push('cfg'));

    assert.deepEqual(lifecycle.getActiveCounts(), {
      timers: 1,
      waits: 1,
      rangeSubs: 1,
      workspaceSubs: 1,
      configSubs: 1,
    });

    // Pembatal manual membersihkan entri tanpa mengganggu kategori lain
    cancelTimer();
    untrackWait();
    untrackWait(); // idempoten
    assert.deepEqual(lifecycle.getActiveCounts(), {
      timers: 0,
      waits: 0,
      rangeSubs: 1,
      workspaceSubs: 1,
      configSubs: 1,
    });

    // Tambah lagi agar diuji saat disposeAll
    lifecycle.scheduleTimeout(() => calls.push('timer2'), 500);
    lifecycle.registerWaitCleanup(() => calls.push('wait2'));
    lifecycle.disposeAll();

    assert.equal(lifecycle.isDisposed, true);
    assert.deepEqual(lifecycle.getActiveCounts(), {
      timers: 0,
      waits: 0,
      rangeSubs: 0,
      workspaceSubs: 0,
      configSubs: 0,
    });
    assert.deepEqual(calls.sort(), ['cfg', 'range', 'wait2', 'ws']);

    // disposeAll bersifat idempoten
    lifecycle.disposeAll();
    assert.deepEqual(calls.sort(), ['cfg', 'range', 'wait2', 'ws']);

    // Memanggil unsub yang sudah disimpan pasca disposeAll tetap aman
    untrackRange();
    untrackWs();
    untrackCfg();
    assert.deepEqual(lifecycle.getActiveCounts(), {
      timers: 0,
      waits: 0,
      rangeSubs: 0,
      workspaceSubs: 0,
      configSubs: 0,
    });
  });

  it('clearPendingForRestore hanya membersihkan waits dan rangeSubs', () => {
    const lifecycle = createChartCellLifecycle();
    const cleaned: string[] = [];

    lifecycle.scheduleTimeout(() => {}, 500);
    lifecycle.registerWaitCleanup(() => cleaned.push('wait'));
    lifecycle.trackVisibleRangeUnsub(() => cleaned.push('range'));
    lifecycle.trackWorkspaceEventUnsub(() => cleaned.push('ws'));
    lifecycle.trackConfigChangedUnsub(() => cleaned.push('cfg'));

    lifecycle.clearPendingForRestore();

    assert.deepEqual(cleaned.sort(), ['range', 'wait']);
    assert.deepEqual(lifecycle.getActiveCounts(), {
      timers: 1,
      waits: 0,
      rangeSubs: 0,
      workspaceSubs: 1,
      configSubs: 1,
    });

    lifecycle.disposeAll();
    assert.deepEqual(cleaned.sort(), ['cfg', 'range', 'wait', 'ws']);
  });

  it('disposeAll tetap mengeksekusi seluruh cleanup walau salah satu melempar error', () => {
    const lifecycle = createChartCellLifecycle();
    const cleaned: string[] = [];

    lifecycle.registerWaitCleanup(() => {
      cleaned.push('wait-before');
      throw new Error('wait gagal');
    });
    lifecycle.registerWaitCleanup(() => cleaned.push('wait-after'));
    lifecycle.trackVisibleRangeUnsub(() => {
      cleaned.push('range-err');
      throw new Error('range gagal');
    });
    lifecycle.trackWorkspaceEventUnsub(() => {
      cleaned.push('ws-err');
      throw new Error('ws gagal');
    });
    lifecycle.trackConfigChangedUnsub(() => cleaned.push('cfg-ok'));

    assert.doesNotThrow(() => lifecycle.disposeAll());
    assert.deepEqual(cleaned.sort(), [
      'cfg-ok',
      'range-err',
      'wait-after',
      'wait-before',
      'ws-err',
    ]);
    assert.deepEqual(lifecycle.getActiveCounts(), {
      timers: 0,
      waits: 0,
      rangeSubs: 0,
      workspaceSubs: 0,
      configSubs: 0,
    });
  });

  it('scheduleTimeout menjalankan callback lalu menghapus timer, dan menjadi no-op pasca disposeAll', async () => {
    const lifecycle = createChartCellLifecycle();
    let fired = 0;

    lifecycle.scheduleTimeout(() => {
      fired += 1;
    }, 10);
    assert.equal(lifecycle.getActiveCounts().timers, 1);

    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal(fired, 1);
    assert.equal(lifecycle.getActiveCounts().timers, 0);

    lifecycle.disposeAll();
    const noopCancel = lifecycle.scheduleTimeout(() => {
      fired += 100;
    }, 5);
    assert.equal(lifecycle.getActiveCounts().timers, 0);
    noopCancel();

    await new Promise((resolve) => setTimeout(resolve, 25));
    assert.equal(fired, 1);
  });

  it('registrasi unsub setelah disposeAll langsung mengeksekusi cleanup agar listener tidak bocor', () => {
    const lifecycle = createChartCellLifecycle();
    lifecycle.disposeAll();

    const immediatelyCleaned: string[] = [];
    lifecycle.registerWaitCleanup(() => immediatelyCleaned.push('wait'));
    lifecycle.trackVisibleRangeUnsub(() => immediatelyCleaned.push('range'));
    lifecycle.trackWorkspaceEventUnsub(() => immediatelyCleaned.push('ws'));
    lifecycle.trackConfigChangedUnsub(() => immediatelyCleaned.push('cfg'));

    assert.deepEqual(immediatelyCleaned.sort(), ['cfg', 'range', 'wait', 'ws']);
    assert.deepEqual(lifecycle.getActiveCounts(), {
      timers: 0,
      waits: 0,
      rangeSubs: 0,
      workspaceSubs: 0,
      configSubs: 0,
    });
  });
});
