import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ChartSessionController } from '../src/lib/services/chartSessionController';
import { createMockChartContainer } from './helpers/mockChartContainer';

function createFakeReplayWorkspace(options?: {
  activeNull?: boolean;
  atLiveEdge?: boolean;
}) {
  const replayLog: string[] = [];
  const listeners = new Map<string, Set<(payload?: any) => void>>();
  let replayState = {
    active: false,
    playing: false,
    cursorTime: null as number | null,
    remaining: 0,
  };
  const replayBounds = { first: 1700000000000, last: 1700003600000 };

  const emitReplay = (ev: string, payload?: any) => {
    listeners.get(ev)?.forEach((fn) => fn(payload));
  };

  const atLive = options?.atLiveEdge ?? true;
  const makeCell = (id: string, symbol: string) => ({
    id,
    symbol,
    timeframe: '15m',
    chart: {
      rawBars: [
        { time: 1700000000000, close: 100 },
        { time: 1700001800000, close: 105 },
        { time: 1700003600000, close: 110 },
      ],
      getVisibleRange: () => ({
        from: 1700000000000,
        to: atLive ? 1700003600000 : 1700001800000,
      }),
      indicators: () => [],
      panes: { list: () => [{ id: 'price', kind: 'price', indicators: [] }] },
      renderer: {
        renderer: {
          coords: {
            getViewport: () => ({
              barSpacing: 8,
              fromTime: atLive ? 1700000000000 : 1700000000000,
              toTime: atLive ? 1700003600000 : 1700001800000,
            }),
            visibleRange: () => ({
              from: 1700000000000,
              to: atLive ? 1700003600000 : 1700001800000,
            }),
          },
          getConfig: () => ({}),
          applyConfig: () => {},
        },
      },
      on: () => () => {},
    },
    on: () => () => {},
  });

  const cell0 = makeCell('cell_0', 'binance:BTCUSDT');
  const cell1 = makeCell('cell_1', 'binance:ETHUSDT');

  const ws: any = {
    cells: () => [cell0, cell1],
    active: options?.activeNull ? null : cell1,
    setLayout: () => {},
    sync: { set: () => {} },
    destroy: () => {},
    replay: {
      get state() {
        return replayState;
      },
      get bounds() {
        return replayBounds;
      },
      start: async (opts: { from: number }) => {
        replayLog.push(`start:${opts.from}`);
        replayState = {
          active: true,
          playing: false,
          cursorTime: opts.from,
          remaining: 12,
        };
        emitReplay('replay:start');
      },
      play: (speedMs: number) => {
        replayLog.push(`play:${speedMs}`);
        replayState = { ...replayState, playing: true };
        emitReplay('replay:play');
      },
      pause: () => {
        replayLog.push('pause');
        replayState = { ...replayState, playing: false };
        emitReplay('replay:pause');
      },
      step: () => {
        replayLog.push('step');
        if (replayState.remaining <= 0) return false;
        replayState = {
          ...replayState,
          remaining: replayState.remaining - 1,
          cursorTime: (replayState.cursorTime ?? 1700000000000) + 60_000,
        };
        emitReplay('replay:step');
        return true;
      },
      stop: () => {
        replayLog.push('stop');
        replayState = { active: false, playing: false, cursorTime: null, remaining: 0 };
        emitReplay('replay:end', { reason: 'stopped' });
      },
      on: (ev: string, fn: (payload?: any) => void) => {
        if (!listeners.has(ev)) listeners.set(ev, new Set());
        listeners.get(ev)!.add(fn);
        return () => {
          listeners.get(ev)?.delete(fn);
        };
      },
    },
  };

  return { ws, cell0, cell1, replayLog, emitReplay };
}

describe('ChartSessionController Replay & Active Cell Seam (#276)', () => {
  test('1. getActiveCell & getActiveChartContext memilih sel aktif multi-pane serta fallback ke sel pertama', () => {
    const rigActive = createFakeReplayWorkspace({ activeNull: false });
    const ctrl = new ChartSessionController({
      symbol: 'BTCUSDT',
      timeframe: '15m',
      workspaceFactory: () => rigActive.ws,
    });
    ctrl.attach(createMockChartContainer(1200, 720));

    assert.equal(ctrl.getActiveCell()?.id, 'cell_1');
    const activeCtx = ctrl.getActiveChartContext();
    assert.equal(activeCtx.cell?.id, 'cell_1');
    assert.equal(activeCtx.bars.length, 3);
    assert.ok(activeCtx.renderer);
    assert.ok(activeCtx.coords);

    // Fallback saat ws.active null
    rigActive.ws.active = null;
    assert.equal(ctrl.getActiveCell()?.id, 'cell_0');

    // Sebelum attach / sesudah destroy -> null aman
    ctrl.destroy();
    assert.equal(ctrl.getActiveCell(), null);
    assert.deepEqual(ctrl.getActiveChartContext().bars, []);
  });

  test('2. Kontrol replay resmi (start, play, pause, step, stop, subscribeReplayEvents) & konsistensi atLiveEdge', async () => {
    const rig = createFakeReplayWorkspace({ atLiveEdge: true });
    const ctrl = new ChartSessionController({
      symbol: 'BTCUSDT',
      timeframe: '15m',
      workspaceFactory: () => rig.ws,
    });
    ctrl.attach(createMockChartContainer(1200, 720));

    const events: string[] = [];
    const unsub = ctrl.subscribeReplayEvents({
      onUpdate: () => events.push('update'),
      onEnd: (p) => events.push(`end:${p?.reason ?? 'unknown'}`),
    });

    assert.deepEqual(ctrl.getReplayBounds(), { first: 1700000000000, last: 1700003600000 });
    assert.equal(await ctrl.startReplay(1700001800000), true);
    assert.equal(ctrl.getReplayState()?.active, true);

    ctrl.playReplay(250);
    assert.equal(ctrl.getReplayState()?.playing, true);
    ctrl.pauseReplay();
    assert.equal(ctrl.getReplayState()?.playing, false);
    assert.equal(ctrl.stepReplay(2), true);
    assert.equal(ctrl.getReplayState()?.remaining, 10);

    // atLiveEdge tetap terbaca konsisten di snapshot resmi ChartSessionController
    assert.equal(ctrl.captureWorkspaceSnapshot().visibleRange?.atLiveEdge, true);

    assert.equal(ctrl.stopReplay(), true);
    assert.equal(ctrl.getReplayState()?.active, false);
    assert.deepEqual(events, ['update', 'update', 'update', 'update', 'update', 'end:stopped']);

    // Setelah unsubscribe, event baru tidak lagi diterima
    events.length = 0;
    unsub();
    rig.emitReplay('replay:play');
    assert.equal(events.length, 0);

    ctrl.destroy();
  });

  test('3. Chart.svelte tidak lagi menembus seam dengan controller.getWorkspace()', () => {
    const chartSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/lib/components/Chart.svelte'),
      'utf8'
    );
    assert.equal(
      chartSrc.includes('getWorkspace('),
      false,
      'Chart.svelte tidak boleh lagi memanggil getWorkspace()'
    );
    assert.ok(
      chartSrc.includes('controller.getActiveCell()') &&
        chartSrc.includes('controller.attachWorkspaceConsumers(') &&
        chartSrc.includes('controller.startReplay('),
      'Chart.svelte harus memakai seam resmi ChartSessionController'
    );
  });
});
