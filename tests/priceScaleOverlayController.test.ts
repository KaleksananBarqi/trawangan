// Unit Tests untuk PriceScaleOverlayController
import test from 'node:test';
import assert from 'node:assert/strict';
import { PriceScaleOverlayController } from '../src/lib/services/priceScaleOverlayController';
import type { PriceAlert } from '../src/lib/types/market';

test('PriceScaleOverlayController Deep Module Suite', async (t) => {
  await t.test('1. formatPrice memformat harga kripto dengan mikro-presisi yang tepat', () => {
    const controller = new PriceScaleOverlayController();

    // Harga null / NaN
    assert.equal(controller.formatPrice(null), '--');
    assert.equal(controller.formatPrice(NaN), '--');

    // Harga besar >= 1000
    assert.equal(controller.formatPrice(65432.1), '65,432.10');

    // Harga menengah >= 1
    assert.equal(controller.formatPrice(2.45), '2.4500');

    // Mikro-presisi < 1
    assert.equal(controller.formatPrice(0.000123), '0.000123');
    assert.equal(controller.formatPrice(0.000005), '0.000005');
  });

  await t.test('2. priceToY menghitung koordinat Y dan menyaring harga di luar viewport', () => {
    const controller = new PriceScaleOverlayController();

    // Mock chart container dan pane coords
    const mockContainer = {
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 })
    };

    const mockCoords = {
      priceToY: (price: number, _scale: any, _bounds: any) => {
        // Linear mapping contoh: harga 100 -> y=200, harga 500 -> y=-100 (di luar layar)
        return 600 - price * 4;
      }
    };

    const mockChart = {
      renderer: {
        renderer: {
          coords: mockCoords,
          pricePane: {
            scale: {},
            bounds: { top: 0, height: 600 }
          }
        }
      }
    };

    const mockWorkspace = {
      active: { chart: mockChart }
    };

    controller.attachChart(mockContainer as any, mockWorkspace as any);

    // Harga 100 -> y = 600 - 400 = 200 (di dalam viewport 0..600)
    assert.equal(controller.getPriceY(100), 200);

    // Harga 200 -> y = 600 - 800 = -200 (di luar viewport atas -> harus null)
    assert.equal(controller.getPriceY(200), null);

    // Harga -50 -> y = 600 - (-200) = 800 (di luar viewport bawah -> harus null)
    assert.equal(controller.getPriceY(-50), null);
  });

  await t.test('3. updateAlerts menghasilkan pemetaan posisi Y alert untuk simbol yang cocok', () => {
    const controller = new PriceScaleOverlayController();

    const mockCoords = {
      priceToY: (price: number) => price * 2
    };

    const mockChart = {
      renderer: {
        renderer: {
          coords: mockCoords,
          pricePane: {
            scale: {},
            bounds: { top: 0, height: 1000 }
          }
        }
      }
    };

    controller.attachChart(
      { getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 1000 }) } as any,
      { active: { chart: mockChart } } as any
    );

    const alerts: PriceAlert[] = [
      { id: 'a1', symbol: 'BTCUSDT', targetPrice: 150, condition: 'crossing', frequency: 'once', label: 'Alert 1', active: true, triggered: false, createdAt: 1 },
      { id: 'a2', symbol: 'BTCUSDT.P', targetPrice: 200, condition: 'crossing', frequency: 'once', label: 'Alert 2', active: true, triggered: false, createdAt: 2 },
      { id: 'a3', symbol: 'ETHUSDT', targetPrice: 50, condition: 'crossing', frequency: 'once', label: 'Alert 3', active: true, triggered: false, createdAt: 3 }
    ];

    controller.updateAlerts(alerts, 'BTCUSDT');

    const positions = controller.getSnapshot().alertYPositions;
    assert.equal(positions['a1'], 300);
    assert.equal(positions['a2'], 400);
    assert.equal(positions['a3'], undefined); // Berbeda simbol
  });

  await t.test('4. Subscriptions menerima snapshot posisi saat terjadi update data', () => {
    const controller = new PriceScaleOverlayController();
    let notifyCount = 0;

    const unsub = controller.subscribe(() => {
      notifyCount++;
    });

    controller.updateAlerts([], 'BTCUSDT');
    assert.ok(notifyCount >= 1);

    unsub();
  });

  await t.test('5. Penyelarasan presisi: scene.panes.get("price") dan kompensasi vertical offset plot canvas', () => {
    const controller = new PriceScaleOverlayController();

    const mockContainer = {
      getBoundingClientRect: () => ({ left: 0, top: 100, width: 800, height: 600 })
    };

    // Plot element berada 30px di bawah top container (misalnya ada toolbar atau margin cell)
    const mockPlot = {
      getBoundingClientRect: () => ({ left: 0, top: 130, width: 800, height: 570 })
    };

    const mockCoords = {
      priceToY: (price: number) => {
        return 500 - price * 2;
      },
      yToPrice: (localY: number) => {
        return (500 - localY) / 2;
      }
    };

    // Strukturnya persis Vela NativeRenderer: panes disimpan di Map scene.panes
    const panesMap = new Map();
    panesMap.set('price', {
      scale: {},
      bounds: { top: 0, height: 570 }
    });

    const mockChart = {
      renderer: {
        renderer: {
          coords: mockCoords,
          plot: mockPlot,
          scene: {
            panes: panesMap
          }
        }
      }
    };

    const mockWorkspace = {
      active: { chart: mockChart }
    };

    controller.attachChart(mockContainer as any, mockWorkspace as any);

    // Harga 200 -> rawY = 500 - 400 = 100.
    // Offset plotCanvas vs container: 130 - 100 = 30px.
    // Hasil getPriceY harus dikompensasi: 100 + 30 = 130px.
    assert.equal(controller.getPriceY(200), 130);

    // Pengujian getPriceFromClientY saat dragging mouse pada clientY = 230:
    // clientY (230) - plotRect.top (130) = localY (100) -> price = (500 - 100) / 2 = 200.
    assert.equal(controller.getPriceFromClientY(230), 200);
  });

  await t.test('6. Perubahan skala harga vertikal (scale.min/max) menaikkan tick overlay meski tanpa drawing/alert', () => {
    const controller = new PriceScaleOverlayController();
    const scaleState = { min: 100, max: 200, invert: false };
    const mockCoords = {
      rightEdgeLogical: 50,
      width: 800,
      pxPerBar: () => 10,
      priceToY: (p: number) => 500 - ((p - scaleState.min) / (scaleState.max - scaleState.min)) * 400,
    };
    const panesMap = new Map([
      ['price', { scale: scaleState, bounds: { top: 0, height: 500 } }],
    ]);
    const mockWorkspace = {
      active: {
        chart: {
          renderer: { renderer: { coords: mockCoords, scene: { panes: panesMap } } },
        },
      },
    };

    const ticks: number[] = [];
    controller.subscribe((snap) => ticks.push(snap.tick));
    controller.attachChart(null, mockWorkspace as any);
    const tickAfterAttach = controller.getSnapshot().tick;

    // Ubah skala vertikal saja (misalnya drag sumbu harga / auto-scale)
    scaleState.min = 120;
    scaleState.max = 240;
    controller.scheduleUpdate();

    assert.ok(
      controller.getSnapshot().tick > tickAfterAttach,
      'Tick overlay harus bertambah saat skala harga vertikal berubah'
    );
    controller.destroy();
  });

  await t.test('7. scheduleContinuousSync tidak membatalkan rAF yang sedang antre saat event pan/zoom masuk berturut-turut', () => {
    const controller = new PriceScaleOverlayController();
    const origRaf = (globalThis as any).requestAnimationFrame;
    const origCaf = (globalThis as any).cancelAnimationFrame;
    let rafQueued = 0;
    let cafCalled = 0;
    const callbacks: FrameRequestCallback[] = [];

    (globalThis as any).requestAnimationFrame = (cb: FrameRequestCallback) => {
      rafQueued += 1;
      callbacks.push(cb);
      return rafQueued;
    };
    (globalThis as any).cancelAnimationFrame = () => {
      cafCalled += 1;
    };

    try {
      controller.scheduleContinuousSync(150);
      controller.scheduleContinuousSync(150);
      controller.scheduleContinuousSync(150);
      assert.equal(rafQueued, 1, 'Cukup 1 loop rAF aktif walau dipanggil berkali-kali');
      assert.equal(cafCalled, 0, 'Jangan membatalkan rAF yang sedang antre saat user sedang pan/zoom');
    } finally {
      controller.destroy();
      (globalThis as any).requestAnimationFrame = origRaf;
      (globalThis as any).cancelAnimationFrame = origCaf;
    }
  });
});
