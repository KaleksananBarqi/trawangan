import { describe, test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  alertService,
  computeTrendlinePriceAt,
  extractTrendlineGeometryFromDrawing,
} from '../src/lib/services/alertService';
import { ChartDrawingController } from '../src/lib/services/chartDrawingController';
import { PriceScaleOverlayController } from '../src/lib/services/priceScaleOverlayController';
import {
  buildAlertModalInitialDraft,
  buildAlertModalInitSignature,
} from '../src/lib/services/alertFormHelper';
import type { PriceAlert } from '../src/lib/types/market';

describe('Trendline Alert Engine & Lifecycle (#245)', () => {
  describe('Slice 1: computeTrendlinePriceAt & extractTrendlineGeometryFromDrawing', () => {
    test('interpolasi linear naik dan turun pada segmen trendline dalam unit milidetik', () => {
      const rising = {
        p1: { time: 1_700_000_000_000, price: 100 },
        p2: { time: 1_700_000_100_000, price: 200 },
      };

      assert.equal(computeTrendlinePriceAt(rising, 1_700_000_000_000), 100);
      assert.equal(computeTrendlinePriceAt(rising, 1_700_000_050_000), 150);
      assert.equal(computeTrendlinePriceAt(rising, 1_700_000_100_000), 200);

      // Titik jangkar terbalik (p1 lebih kanan dari p2) harus tetap menghasilkan garis miring turun
      const fallingReversed = {
        p1: { time: 1_700_000_100_000, price: 120 },
        p2: { time: 1_700_000_000_000, price: 220 },
      };
      assert.equal(computeTrendlinePriceAt(fallingReversed, 1_700_000_025_000), 195);
    });

    test('menormalisasi anchor timestamp detik (Vela epoch seconds) vs milidetik secara otomatis', () => {
      const secondsAnchor = {
        p1: { time: 1_700_000_000, price: 50_000 },
        p2: { time: 1_700_001_000, price: 51_000 },
      };

      // Query timestamp dalam milidetik tepat di tengah segmen
      const midPrice = computeTrendlinePriceAt(secondsAnchor, 1_700_000_500_000);
      assert.equal(midPrice, 50_500);

      // Query timestamp juga dalam detik tetap bekerja simetris
      const midFromSec = computeTrendlinePriceAt(secondsAnchor, 1_700_000_500);
      assert.equal(midFromSec, 50_500);
    });

    test('guard garis vertikal (t2 === t1) mengembalikan null', () => {
      const vertical = {
        p1: { time: 1_700_000_000_000, price: 100 },
        p2: { time: 1_700_000_000_000, price: 200 },
        extendLeft: true,
        extendRight: true,
      };
      assert.equal(computeTrendlinePriceAt(vertical, 1_700_000_000_000), null);
    });

    test('mematuhi batas segmen vs extendLeft / extendRight, serta tipe ray dan extendedline', () => {
      const t1 = 1_700_000_000_000;
      const t2 = 1_700_000_100_000;

      // Segmen biasa tanpa ekstensi: null di luar [t1, t2]
      const segment = {
        p1: { time: t1, price: 100 },
        p2: { time: t2, price: 200 },
      };
      assert.equal(computeTrendlinePriceAt(segment, t1 - 50_000), null);
      assert.equal(computeTrendlinePriceAt(segment, t2 + 50_000), null);

      // extendRight: tetap aktif setelah t2, tetapi null sebelum t1
      const rightExtended = { ...segment, extendRight: true };
      assert.equal(computeTrendlinePriceAt(rightExtended, t1 - 50_000), null);
      assert.equal(computeTrendlinePriceAt(rightExtended, t2 + 50_000), 250);

      // extendLeft: tetap aktif sebelum t1, tetapi null setelah t2
      const leftExtended = { ...segment, extendLeft: true };
      assert.equal(computeTrendlinePriceAt(leftExtended, t1 - 50_000), 50);
      assert.equal(computeTrendlinePriceAt(leftExtended, t2 + 50_000), null);

      // ray: memanjang ke kanan (seperti extendRight)
      const rayGeo = { ...segment, drawingType: 'ray' };
      assert.equal(computeTrendlinePriceAt(rayGeo, t1 - 50_000), null);
      assert.equal(computeTrendlinePriceAt(rayGeo, t2 + 50_000), 250);

      // extendedline: memanjang ke kedua arah
      const extLineGeo = { ...segment, drawingType: 'extendedline' };
      assert.equal(computeTrendlinePriceAt(extLineGeo, t1 - 50_000), 50);
      assert.equal(computeTrendlinePriceAt(extLineGeo, t2 + 50_000), 250);
    });

    test('extractTrendlineGeometryFromDrawing mengekstrak trendline, ray, dan extendedline secara valid', () => {
      const rayDrawing = {
        id: 'draw-ray-1',
        type: 'ray',
        anchors: [
          { time: 1_700_000_000, price: 60000 },
          { time: 1_700_003_600, price: 61200 },
        ],
      };
      const geo = extractTrendlineGeometryFromDrawing(rayDrawing);
      assert.deepEqual(geo, {
        p1: { time: 1_700_000_000_000, price: 60000 },
        p2: { time: 1_700_003_600_000, price: 61200 },
        extendLeft: false,
        extendRight: true,
        drawingType: 'ray',
      });

      // Objek non-trendline (mis. hline/box) atau garis vertikal harus mengembalikan null
      assert.equal(
        extractTrendlineGeometryFromDrawing({
          id: 'draw-hline',
          type: 'hline',
          anchors: [{ time: 1_700_000_000, price: 60000 }],
        }),
        null
      );
      assert.equal(
        extractTrendlineGeometryFromDrawing({
          id: 'draw-vert',
          type: 'trendline',
          anchors: [
            { time: 1_700_000_000, price: 60000 },
            { time: 1_700_000_000, price: 61000 },
          ],
        }),
        null
      );
    });
  });

  describe('Slice 2: Relative Crossing Evaluation & alertService Trendline Lifecycle', () => {
    beforeEach(async () => {
      await alertService.clearAllAlerts();
    });

    afterEach(async () => {
      await alertService.clearAllAlerts();
    });

    test('crossing_up memicu saat harga turun lebih lambat daripada kemiringan garis turun (perbandingan relatif)', async () => {
      const t0 = 1_700_000_000_000;
      const t1 = 1_700_000_100_000;
      const t2 = 1_700_000_200_000;
      // Garis turun dari 100 (di t1) menjadi 90 (di t2), jadi pada t_mid = t1+50s garis = 95
      const alert = await alertService.addTrendlineAlert({
        symbol: 'SOLUSDT',
        drawingId: 'tl-down-1',
        trendline: {
          p1: { time: t0, price: 110 },
          p2: { time: t2, price: 90 },
          extendRight: true,
        },
        condition: 'crossing_up',
        frequency: 'once',
      });

      assert.equal(alert.alertKind, 'trendline');
      assert.equal(alert.drawingId, 'tl-down-1');
      assert.ok(alertService.getActiveAlertSymbols().includes('SOLUSDT'));

      // Pada t1, line = 100, harga = 99 (di bawah garis)
      let triggered = alertService.evaluateAlerts('SOLUSDT', 99, t1);
      assert.equal(triggered.length, 0);

      // Pada t1 + 50s, line = 95. Harga turun dari 99 -> 96, tetapi kini berada di ATAS garis!
      triggered = alertService.evaluateAlerts('SOLUSDT', 96, t1 + 50_000);
      assert.equal(triggered.length, 1);
      assert.equal(triggered[0].id, alert.id);
      assert.equal(triggered[0].triggered, true);
      assert.equal(triggered[0].triggeredPrice, 96);
    });

    test('crossing_down memicu saat harga naik lebih lambat daripada kemiringan garis naik', async () => {
      const t1 = 1_700_000_000_000;
      const t2 = 1_700_000_100_000;
      // Di t1 line = 100, di t2 line = 110
      const alert = await alertService.addTrendlineAlert({
        symbol: 'ETHUSDT',
        drawingId: 'tl-up-1',
        trendline: {
          p1: { time: t1, price: 100 },
          p2: { time: t2, price: 110 },
          extendRight: true,
        },
        condition: 'crossing_down',
        frequency: 'once',
      });

      // Di t1 + 10s, line = 101, harga = 102 (di atas garis)
      assert.equal(alertService.evaluateAlerts('ETHUSDT', 102, t1 + 10_000).length, 0);

      // Di t1 + 60s, line = 106, harga naik 102 -> 104 (sekarang di BAWAH garis -> crossing_down!)
      const triggered = alertService.evaluateAlerts('ETHUSDT', 104, t1 + 60_000);
      assert.equal(triggered.length, 1);
      assert.equal(triggered[0].id, alert.id);
    });

    test('tidak memicu jika waktu evaluasi berada di luar rentang segmen tanpa extend', async () => {
      const t1 = 1_700_000_000_000;
      const t2 = 1_700_000_100_000;
      await alertService.addTrendlineAlert({
        symbol: 'BTCUSDT',
        drawingId: 'tl-bounded',
        trendline: {
          p1: { time: t1, price: 60000 },
          p2: { time: t2, price: 62000 },
          extendLeft: false,
          extendRight: false,
        },
        condition: 'crossing',
        frequency: 'once',
      });

      // Tick di dalam segmen di bawah garis (t1+50s, line = 61000)
      assert.equal(alertService.evaluateAlerts('BTCUSDT', 60500, t1 + 50_000).length, 0);
      // Tick di luar segmen (t2 + 10s) walau harga 65000 melewati proyeksi, tidak boleh memicu
      assert.equal(alertService.evaluateAlerts('BTCUSDT', 65000, t2 + 10_000).length, 0);
    });

    test('syncTrendlineGeometry dan deleteAlertsByDrawingId menyinkronkan serta membersihkan alert terikat', async () => {
      const t1 = 1_700_000_000_000;
      const t2 = 1_700_000_100_000;
      const created = await alertService.addTrendlineAlert({
        symbol: 'AVAXUSDT',
        drawingId: 'tl-sync-1',
        trendline: {
          p1: { time: t1, price: 30 },
          p2: { time: t2, price: 35 },
          extendRight: true,
        },
        condition: 'crossing_up',
      });

      assert.equal(alertService.getAlertsForDrawing('tl-sync-1').length, 1);

      const syncedCount = await alertService.syncTrendlineGeometry('tl-sync-1', {
        p1: { time: t1, price: 40 },
        p2: { time: t2, price: 45 },
        extendRight: true,
      });
      assert.equal(syncedCount, 1);

      const updated = alertService.getAlerts().find((a) => a.id === created.id);
      assert.equal(updated?.trendline?.p1.price, 40);
      assert.equal(updated?.trendline?.p2.price, 45);

      const deletedCount = await alertService.deleteAlertsByDrawingId('tl-sync-1');
      assert.equal(deletedCount, 1);
      assert.equal(alertService.getAlertsForDrawing('tl-sync-1').length, 0);
    });
  });

  describe('Slice 3: Sinkronisasi Siklus Hidup Drawing <-> Alert di ChartDrawingController', () => {
    beforeEach(async () => {
      await alertService.clearAllAlerts();
    });

    afterEach(async () => {
      await alertService.clearAllAlerts();
    });

    test('event drawing:edited menyinkronkan anchor baru ke trendline alert dan drawing:removed menghapus alert terikat', async () => {
      const controller = new ChartDrawingController();
      const listeners = new Map<string, Array<(payload?: any) => void>>();
      const t1 = 1_700_000_000_000;
      const t2 = 1_700_000_100_000;

      let drawings: any[] = [
        {
          id: 'tl-ctrl-1',
          type: 'trendline',
          paneId: 'price',
          anchors: [
            { time: t1 / 1000, price: 60000 },
            { time: t2 / 1000, price: 62000 },
          ],
        },
      ];

      const mockChart = {
        drawings: {
          all: () => drawings,
          get: (id: string) => drawings.find((d) => d.id === id),
          removeMany: (ids: string[]) => {
            drawings = drawings.filter((d) => !ids.includes(d.id));
          },
          toJSON: () => ({ version: 1, drawings }),
        },
        on: (ev: string, fn: (payload?: any) => void) => {
          const arr = listeners.get(ev) || [];
          arr.push(fn);
          listeners.set(ev, arr);
        },
        off: () => {},
      };

      const mockWorkspace = {
        active: { chart: mockChart, symbol: 'BTCUSDT', timeframe: '15m' },
        cells: () => [mockWorkspace.active],
      };

      controller.attachWorkspace(
        mockWorkspace as any,
        () => 'BTCUSDT',
        () => '15m'
      );

      // Pasang trendline alert terikat ke tl-ctrl-1
      const alert = await alertService.addTrendlineAlert({
        symbol: 'BTCUSDT',
        drawingId: 'tl-ctrl-1',
        trendline: {
          p1: { time: t1, price: 60000 },
          p2: { time: t2, price: 62000 },
        },
        condition: 'crossing_up',
      });

      // Simulasikan drag anchor di kanvas -> drawing:edited
      drawings[0].anchors = [
        { time: t1 / 1000, price: 63000 },
        { time: (t2 + 50_000) / 1000, price: 65000 },
      ];
      for (const fn of listeners.get('drawing:edited') || []) {
        fn({ id: 'tl-ctrl-1' });
      }
      // Tunggu microtask async syncTrendlineGeometry
      await new Promise((r) => setTimeout(r, 15));

      const synced = alertService.getAlerts().find((a) => a.id === alert.id);
      assert.equal(synced?.trendline?.p1.price, 63000);
      assert.equal(synced?.trendline?.p2.price, 65000);
      assert.equal(synced?.trendline?.p2.time, t2 + 50_000);

      // Simulasikan penghapusan drawing via drawing:removed
      drawings = [];
      for (const fn of listeners.get('drawing:removed') || []) {
        fn({ id: 'tl-ctrl-1' });
      }
      await new Promise((r) => setTimeout(r, 15));

      assert.equal(alertService.getAlertsForDrawing('tl-ctrl-1').length, 0);
    });

    test('deleteDrawing(id) juga membersihkan trendline alert terikat', async () => {
      const controller = new ChartDrawingController();
      const t1 = 1_700_000_000_000;
      const t2 = 1_700_000_100_000;
      let drawings: any[] = [
        {
          id: 'tl-del-1',
          type: 'ray',
          anchors: [
            { time: t1, price: 3000 },
            { time: t2, price: 3100 },
          ],
        },
      ];
      const mockChart = {
        drawings: {
          all: () => drawings,
          removeMany: (ids: string[]) => {
            drawings = drawings.filter((d) => !ids.includes(d.id));
          },
          toJSON: () => ({ version: 1, drawings }),
        },
        on: () => {},
        off: () => {},
      };
      const mockWorkspace = {
        active: { chart: mockChart, symbol: 'ETHUSDT', timeframe: '15m' },
        cells: () => [mockWorkspace.active],
      };

      controller.attachWorkspace(
        mockWorkspace as any,
        () => 'ETHUSDT',
        () => '15m'
      );

      await alertService.addTrendlineAlert({
        symbol: 'ETHUSDT',
        drawingId: 'tl-del-1',
        trendline: {
          p1: { time: t1, price: 3000 },
          p2: { time: t2, price: 3100 },
          drawingType: 'ray',
        },
      });
      assert.equal(alertService.getAlertsForDrawing('tl-del-1').length, 1);

      controller.deleteDrawing('tl-del-1');
      await new Promise((r) => setTimeout(r, 15));
      assert.equal(alertService.getAlertsForDrawing('tl-del-1').length, 0);
    });
  });

  describe('Slice 5: Filter Garis Horizontal Palsu & Helper Form Modal Trendline', () => {
    test('PriceScaleOverlayController mengecualikan alertKind trendline dari alertYPositions horizontal', () => {
      const overlay = new PriceScaleOverlayController();
      const mockCoords = {
        priceToY: (price: number) => price,
      };
      const mockChart = {
        renderer: {
          renderer: {
            coords: mockCoords,
            pricePane: { scale: {}, bounds: { top: 0, height: 100000 } },
          },
        },
      };
      overlay.attachChart(
        { getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 100000 }) } as any,
        { active: { chart: mockChart } } as any
      );

      const alerts: PriceAlert[] = [
        {
          id: 'horiz-1',
          symbol: 'BTCUSDT',
          targetPrice: 65000,
          condition: 'crossing',
          frequency: 'once',
          label: 'Horizontal',
          active: true,
          triggered: false,
          createdAt: 1,
        },
        {
          id: 'tl-1',
          symbol: 'BTCUSDT',
          targetPrice: 66000,
          condition: 'crossing_up',
          frequency: 'once',
          label: 'Trendline',
          active: true,
          triggered: false,
          createdAt: 2,
          alertKind: 'trendline',
          drawingId: 'draw-tl-1',
          trendline: {
            p1: { time: 1_700_000_000_000, price: 64000 },
            p2: { time: 1_700_003_600_000, price: 66000 },
          },
        },
      ];

      overlay.updateAlerts(alerts, 'BTCUSDT');
      const positions = overlay.getSnapshot().alertYPositions;
      assert.equal(positions['horiz-1'], 65000);
      assert.equal(positions['tl-1'], undefined);
    });

    test('buildAlertModalInitSignature & buildAlertModalInitialDraft mendukung mode trendline', () => {
      const now = Date.now();
      const drawing = {
        id: 'draw-tl-modal-1',
        type: 'ray',
        anchors: [
          { time: now - 60_000, price: 64000 },
          { time: now + 60_000, price: 66000 },
        ],
      };

      const sig = buildAlertModalInitSignature({
        initialSymbol: 'BTCUSDT',
        trendlineDrawing: drawing,
      });
      assert.ok(sig.includes('trendline:draw-tl-modal-1'));

      const draft = buildAlertModalInitialDraft({
        initialSymbol: 'BTCUSDT',
        currentMarketPrice: 63000,
        trendlineDrawing: drawing,
        referenceTimestampMs: now,
      });
      assert.equal(draft.symbol, 'BTCUSDT');
      assert.equal(draft.condition, 'crossing_up');
      assert.ok(draft.label.toLowerCase().includes('trendline'));
    });
  });
});
