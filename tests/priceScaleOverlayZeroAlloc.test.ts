// Unit & Regression Tests untuk Zero-Allocation Overlay Projection (Plan P7.1)
import test from 'node:test';
import assert from 'node:assert/strict';
import { PriceScaleOverlayController } from '../src/lib/services/priceScaleOverlayController';
import type { ActiveIndicatorInfo, PriceAlert } from '../src/lib/types/market';

function createMockEnv(options?: {
  min?: number;
  max?: number;
  rightEdgeLogical?: number;
  pxPerBar?: number;
  invert?: boolean;
  log?: boolean;
  mode?: string;
  width?: number;
  height?: number;
  top?: number;
}) {
  const scaleState: Record<string, any> = {
    min: options?.min ?? 100,
    max: options?.max ?? 200,
    invert: options?.invert ?? false,
    log: options?.log ?? false,
    mode: options?.mode ?? 'linear',
  };

  const coordState = {
    rightEdgeLogical: options?.rightEdgeLogical ?? 50,
    pxPerBarValue: options?.pxPerBar ?? 10,
    width: options?.width ?? 800,
  };

  const boundsState = {
    top: options?.top ?? 0,
    height: options?.height ?? 500,
  };

  const mockCoords = {
    get rightEdgeLogical() {
      return coordState.rightEdgeLogical;
    },
    get width() {
      return coordState.width;
    },
    pxPerBar: () => coordState.pxPerBarValue,
    priceToY: (p: number) => {
      const range = scaleState.max - scaleState.min || 1;
      const ratio = (p - scaleState.min) / range;
      const normalized = scaleState.invert ? ratio : 1 - ratio;
      return boundsState.top + normalized * boundsState.height;
    },
    yToPrice: (y: number) => {
      const ratio = (y - boundsState.top) / (boundsState.height || 1);
      const normalized = scaleState.invert ? ratio : 1 - ratio;
      return scaleState.min + normalized * (scaleState.max - scaleState.min);
    },
  };

  const panesMap = new Map([
    ['price', { scale: scaleState, bounds: boundsState }],
  ]);

  const workspace = {
    active: {
      chart: {
        renderer: {
          renderer: {
            coords: mockCoords,
            scene: { panes: panesMap },
          },
        },
      },
    },
  };

  const container = {
    getBoundingClientRect: () => ({
      left: 0,
      top: 0,
      width: coordState.width,
      height: boundsState.height,
    }),
  };

  return { scaleState, coordState, boundsState, workspace, container };
}

function withSyncRaf<T>(fn: (flushFrame: () => void) => T): T {
  const origRaf = (globalThis as any).requestAnimationFrame;
  const origCaf = (globalThis as any).cancelAnimationFrame;
  let nextId = 1;
  const queue = new Map<number, FrameRequestCallback>();

  (globalThis as any).requestAnimationFrame = (cb: FrameRequestCallback) => {
    const id = nextId++;
    queue.set(id, cb);
    return id;
  };
  (globalThis as any).cancelAnimationFrame = (id: number) => {
    queue.delete(id);
  };

  const flushFrame = () => {
    const batch = Array.from(queue.entries());
    queue.clear();
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    for (const [, cb] of batch) {
      cb(now);
    }
  };

  try {
    return fn(flushFrame);
  } finally {
    (globalThis as any).requestAnimationFrame = origRaf;
    (globalThis as any).cancelAnimationFrame = origCaf;
  }
}

function makeAlert(id: string, symbol: string, targetPrice: number, alertKind?: 'price' | 'trendline'): PriceAlert {
  return {
    id,
    symbol,
    targetPrice,
    condition: 'crossing',
    frequency: 'once',
    label: `Alert ${id}`,
    active: true,
    triggered: false,
    createdAt: 1,
    alertKind,
  };
}

test('PriceScaleOverlayController Zero-Allocation Projection (P7.1)', async (t) => {
  await t.test('1. Frame identik berturut-turut tidak menaikkan tick dan tidak memicu subscriber', () => {
    withSyncRaf((flushFrame) => {
      const controller = new PriceScaleOverlayController();
      const { container, workspace } = createMockEnv();
      const ticks: number[] = [];

      controller.subscribe((snap) => ticks.push(snap.tick));
      controller.attachChart(container as any, workspace as any);
      flushFrame();

      const tickAfterFirst = controller.getSnapshot().tick;
      const notifyAfterFirst = ticks.length;
      assert.ok(tickAfterFirst >= 1, 'Frame pertama harus menaikkan tick');

      // Jadwalkan beberapa frame identik berturut-turut
      for (let i = 0; i < 5; i++) {
        controller.scheduleUpdate();
        flushFrame();
      }

      assert.equal(controller.getSnapshot().tick, tickAfterFirst, 'Tick tidak boleh naik saat viewport & overlay identik');
      assert.equal(ticks.length, notifyAfterFirst, 'Subscriber tidak boleh dipanggil ulang saat tidak ada perubahan');
      controller.destroy();
    });
  });

  await t.test('2. Perubahan harga, pan, zoom, invert, dan scale mode menaikkan tick dan memperbarui snapshot', () => {
    withSyncRaf((flushFrame) => {
      const controller = new PriceScaleOverlayController();
      const { container, workspace, scaleState, coordState } = createMockEnv();

      controller.attachChart(container as any, workspace as any);
      controller.updateAlerts([makeAlert('a1', 'BTCUSDT', 150)], 'BTCUSDT');
      flushFrame();

      const assertTickBumps = (label: string, mutate: () => void) => {
        const before = controller.getSnapshot().tick;
        mutate();
        controller.scheduleUpdate();
        flushFrame();
        const after = controller.getSnapshot().tick;
        assert.ok(after > before, `${label} harus menaikkan tick`);
      };

      // Pan horizontal
      assertTickBumps('Perubahan rightEdgeLogical (pan)', () => {
        coordState.rightEdgeLogical = 62.5;
      });

      // Zoom horizontal
      assertTickBumps('Perubahan pxPerBar (zoom)', () => {
        coordState.pxPerBarValue = 14.25;
      });

      // Perubahan rentang harga vertikal
      const yBeforePriceChange = controller.getSnapshot().alertYPositions['a1'];
      assertTickBumps('Perubahan scale.min/max', () => {
        scaleState.min = 120;
        scaleState.max = 220;
      });
      const yAfterPriceChange = controller.getSnapshot().alertYPositions['a1'];
      assert.notEqual(yAfterPriceChange, yBeforePriceChange, 'Posisi Y alert harus ikut bergeser saat rentang harga berubah');

      // Toggle invert
      const yBeforeInvert = controller.getSnapshot().alertYPositions['a1'];
      assertTickBumps('Perubahan scale.invert', () => {
        scaleState.invert = true;
      });
      const yAfterInvert = controller.getSnapshot().alertYPositions['a1'];
      assert.notEqual(yAfterInvert, yBeforeInvert, 'Posisi Y alert harus ikut terbalik saat invert diaktifkan');

      // Perubahan scale mode (log / mode)
      assertTickBumps('Perubahan scale.log', () => {
        scaleState.log = true;
      });
      assertTickBumps('Perubahan scale.mode', () => {
        scaleState.mode = 'percent';
      });

      // Toleransi mikro: perubahan jauh di bawah threshold tidak memicu update palsu
      const tickStable = controller.getSnapshot().tick;
      coordState.rightEdgeLogical += 1e-6;
      controller.scheduleUpdate();
      flushFrame();
      assert.equal(controller.getSnapshot().tick, tickStable, 'Perubahan di bawah toleransi presisi tidak boleh memicu tick palsu');

      controller.destroy();
    });
  });

  await t.test('3. Perubahan daftar alert atau simbol memperbarui matchingAlerts tanpa stale entry', () => {
    withSyncRaf((flushFrame) => {
      const controller = new PriceScaleOverlayController();
      const { container, workspace } = createMockEnv({ min: 0, max: 500, height: 500 });

      controller.attachChart(container as any, workspace as any);
      flushFrame();

      controller.updateAlerts(
        [
          makeAlert('btc-1', 'BTCUSDT', 100),
          makeAlert('btc-trend', 'BTCUSDT', 150, 'trendline'),
          makeAlert('eth-1', 'ETHUSDT', 200),
        ],
        'BTCUSDT'
      );

      let snap = controller.getSnapshot();
      assert.equal(snap.alertYPositions['btc-1'], 400);
      assert.equal(snap.alertYPositions['btc-trend'], undefined, 'Trendline alert tidak boleh masuk peta garis horizontal');
      assert.equal(snap.alertYPositions['eth-1'], undefined, 'Alert beda simbol tidak boleh muncul');

      // Ganti simbol ke ETHUSDT -> entry BTCUSDT harus hilang
      controller.updateAlerts(
        [
          makeAlert('btc-1', 'BTCUSDT', 100),
          makeAlert('eth-1', 'ETHUSDT', 200),
        ],
        'ETHUSDT'
      );

      snap = controller.getSnapshot();
      assert.equal(snap.alertYPositions['btc-1'], undefined, 'Stale entry BTCUSDT harus terhapus saat pindah simbol');
      assert.equal(snap.alertYPositions['eth-1'], 300);

      // Pastikan frame berikutnya juga konsisten (tidak memunculkan kembali stale entry dari scratch buffer)
      controller.scheduleUpdate();
      flushFrame();
      snap = controller.getSnapshot();
      assert.equal(snap.alertYPositions['btc-1'], undefined);
      assert.equal(snap.alertYPositions['eth-1'], 300);

      // Kosongkan alert -> semua entry hilang
      controller.updateAlerts([], 'ETHUSDT');
      controller.scheduleUpdate();
      flushFrame();
      snap = controller.getSnapshot();
      assert.deepEqual(snap.alertYPositions, {});

      controller.destroy();
    });
  });

  await t.test('4. Double-buffer drawing & indicator tidak menyimpan stale entry setelah item dihapus', () => {
    withSyncRaf((flushFrame) => {
      const controller = new PriceScaleOverlayController();
      const { container, workspace, coordState } = createMockEnv({ min: 0, max: 500, height: 500 });

      controller.attachChart(container as any, workspace as any);
      flushFrame();

      // Awal: 2 drawing horizontal & 2 indikator
      controller.updateDrawings(
        [
          { id: 'd1', type: 'hline', anchors: [{ time: 1, price: 100 }], style: { lineColor: '#ff0000' } },
          { id: 'd2', type: 'hline', anchors: [{ time: 1, price: 250 }], style: { lineColor: '#00ff00' } },
        ],
        true
      );
      controller.updateIndicators(
        [
          { id: 'ind1', title: 'EMA', visible: true, lastValue: 200, color: '#00aaff' } as unknown as ActiveIndicatorInfo,
          { id: 'ind2', title: 'SMA', visible: true, lastValue: 300, color: '#ffaa00' } as unknown as ActiveIndicatorInfo,
        ],
        true
      );
      flushFrame();

      const snap1 = controller.getSnapshot();
      assert.equal(snap1.drawingPriceBadges.length, 2);
      assert.equal(snap1.indicatorPriceBadges.length, 2);
      const d1Id = snap1.drawingPriceBadges[0].id;
      const d2Id = snap1.drawingPriceBadges[1].id;
      const i1Id = snap1.indicatorPriceBadges[0].id;
      const i2Id = snap1.indicatorPriceBadges[1].id;
      assert.equal(typeof snap1.drawingBadgeYPositions[d1Id], 'number');
      assert.equal(typeof snap1.drawingBadgeYPositions[d2Id], 'number');
      assert.equal(typeof snap1.indicatorBadgeYPositions[i1Id], 'number');
      assert.equal(typeof snap1.indicatorBadgeYPositions[i2Id], 'number');

      // Hapus d2 & ind2
      controller.updateDrawings(
        [{ id: 'd1', type: 'hline', anchors: [{ time: 1, price: 100 }], style: { lineColor: '#ff0000' } }],
        true
      );
      controller.updateIndicators(
        [{ id: 'ind1', title: 'EMA', visible: true, lastValue: 200, color: '#00aaff' } as unknown as ActiveIndicatorInfo],
        true
      );
      flushFrame();

      const snap2 = controller.getSnapshot();
      assert.equal(snap2.drawingBadgeYPositions[d2Id], undefined, 'Stale drawing Y harus hilang setelah dihapus');
      assert.equal(snap2.indicatorBadgeYPositions[i2Id], undefined, 'Stale indicator Y harus hilang setelah dihapus');

      // Pan beberapa frame untuk memastikan swap bolak-balik double-buffer tetap bebas stale entry
      for (let i = 0; i < 4; i++) {
        coordState.rightEdgeLogical += 1;
        controller.scheduleUpdate();
        flushFrame();
      }
      const snap3 = controller.getSnapshot();
      assert.equal(snap3.drawingBadgeYPositions[d2Id], undefined, 'Stale drawing Y tidak boleh muncul kembali setelah swap buffer');
      assert.equal(snap3.indicatorBadgeYPositions[i2Id], undefined, 'Stale indicator Y tidak boleh muncul kembali setelah swap buffer');
      assert.equal(typeof snap3.drawingBadgeYPositions[d1Id], 'number');
      assert.equal(typeof snap3.indicatorBadgeYPositions[i1Id], 'number');

      // Sembunyikan semua label -> peta harus kosong
      controller.updateDrawings([], false);
      controller.updateIndicators([], false);
      flushFrame();
      const snap4 = controller.getSnapshot();
      assert.deepEqual(snap4.drawingBadgeYPositions, {});
      assert.deepEqual(snap4.indicatorBadgeYPositions, {});
      assert.deepEqual(snap4.drawingPriceBadges, []);
      assert.deepEqual(snap4.indicatorPriceBadges, []);

      controller.destroy();
    });
  });

  await t.test('5. getSnapshot() mengembalikan salinan aman bagi UI Svelte', () => {
    withSyncRaf((flushFrame) => {
      const controller = new PriceScaleOverlayController();
      const { container, workspace } = createMockEnv({ min: 0, max: 500, height: 500 });

      controller.attachChart(container as any, workspace as any);
      controller.updateAlerts([makeAlert('a1', 'BTCUSDT', 250)], 'BTCUSDT');
      flushFrame();

      const snap = controller.getSnapshot();
      snap.alertYPositions['a1'] = -999;
      snap.alertYPositions['injected'] = 123;
      snap.drawingPriceBadges.push({
        id: 'fake',
        price: 1,
        label: '1',
        color: '#000',
        kind: 'drawing',
      });

      const snapAfter = controller.getSnapshot();
      assert.equal(snapAfter.alertYPositions['a1'], 250, 'Mutasi snapshot tidak boleh merusak state internal');
      assert.equal(snapAfter.alertYPositions['injected'], undefined);
      assert.equal(snapAfter.drawingPriceBadges.length, 0);

      controller.destroy();
    });
  });

  await t.test('6. Hot path rAF pan/zoom tidak memanggil Object.keys() dan tidak memanggil alerts.filter()', () => {
    withSyncRaf((flushFrame) => {
      const controller = new PriceScaleOverlayController();
      const { container, workspace, coordState } = createMockEnv({ min: 0, max: 500, height: 500 });

      const alerts = [
        makeAlert('a1', 'BTCUSDT', 100),
        makeAlert('a2', 'BTCUSDT', 200),
        makeAlert('a3', 'ETHUSDT', 300),
      ];

      controller.attachChart(container as any, workspace as any);
      controller.updateAlerts(alerts, 'BTCUSDT');
      controller.updateDrawings(
        [{ id: 'd1', type: 'hline', points: [{ time: 1, price: 150 }], color: '#00ff00' }],
        true
      );
      flushFrame();

      const origObjectKeys = Object.keys;
      const origFilter = alerts.filter;
      let objectKeysCalls = 0;
      let filterCalls = 0;

      Object.keys = ((obj: object) => {
        objectKeysCalls++;
        return origObjectKeys(obj);
      }) as typeof Object.keys;

      alerts.filter = ((...args: Parameters<typeof origFilter>) => {
        filterCalls++;
        return origFilter.apply(alerts, args);
      }) as typeof alerts.filter;

      try {
        for (let i = 0; i < 60; i++) {
          coordState.rightEdgeLogical += 0.5;
          controller.scheduleUpdate();
          flushFrame();
        }
      } finally {
        Object.keys = origObjectKeys;
        alerts.filter = origFilter;
        controller.destroy();
      }

      assert.equal(objectKeysCalls, 0, 'Hot path rAF tidak boleh memanggil Object.keys()');
      assert.equal(filterCalls, 0, 'Hot path rAF tidak boleh memanggil alerts.filter()');
    });
  });
});
