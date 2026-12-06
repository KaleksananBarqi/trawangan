import { test, describe } from 'node:test';
import assert from 'node:assert';
import type { MultiChartSyncConfig, SavedWorkspace } from '../src/lib/types/market';
import { applyLayoutTimeframePolicy } from '../src/lib/constants/defaults';
import {
  ChartSessionController,
  isDrawingSyncEligible,
  getCellMarketIdentity,
  attachDrawingSyncBoundaryGuard
} from '../src/lib/services/chartSessionController';
import {
  buildWorkspaceSnapshotPayload,
  executeWorkspaceLoadPipeline,
  type WorkspacePlanPort,
} from '../src/lib/services/workspaceLifecycle';

function createMockChartCell(id: string, initialTf: string = '15m') {
  let indicatorsList: any[] = [];
  let drawingsList: any[] = [];
  let visibleRange: { from: number; to: number } | null = { from: 1710000000000, to: 1710003600000 };
  let currentSymbol = 'binance:BTCUSDT';
  let currentTimeframe = initialTf;
  let priceStyle = 'candles';
  let barSpacing = 8;
  const heightWeights: number[] = [3, 1];

  const panes = [
    { kind: 'price', heightWeight: 3, manualScale: null, scale: { min: 60000, max: 70000 } },
    { kind: 'oscillator', heightWeight: 1, manualScale: null, scale: { min: 0, max: 100 } }
  ];

  let priceScaleConfig: any = { mode: 'price', log: false };
  let appliedConfig: any = null;

  const cell: any = {
    id,
    symbol: currentSymbol,
    timeframe: currentTimeframe,
    setSymbol(s: string) {
      this.symbol = s;
      currentSymbol = s;
    },
    setTimeframe(tf: string) {
      this.timeframe = tf;
      currentTimeframe = tf;
    },
    chart: {
      id,
      indicators: () => indicatorsList,
      addIndicator: (source: string, opts: any) => {
        const ind = {
          id: `ind_${id}_${Date.now()}_${Math.random()}`,
          title: opts.title,
          source,
          visible: true,
          inputs: opts.inputs || {},
          props: opts.props || {},
          remove: () => {
            indicatorsList = indicatorsList.filter((x) => x !== ind);
          },
          setVisible: (v: boolean) => {
            ind.visible = v;
          },
          setInputs: (inputs: any) => {
            ind.inputs = { ...ind.inputs, ...inputs };
          },
          setProps: (props: any) => {
            ind.props = { ...ind.props, ...props };
          }
        };
        indicatorsList.push(ind);
        return ind;
      },
      drawings: {
        all: () => drawingsList,
        add: (type: string, spec: any) => {
          const d = { id: `draw_${id}_${Date.now()}_${Math.random()}`, type, ...spec };
          drawingsList.push(d);
          return d;
        },
        update: (drawingId: string, patch: any) => {
          const d = drawingsList.find((x) => x.id === drawingId);
          if (d) Object.assign(d, patch);
          return d;
        },
        remove: (drawingId: string) => {
          const idx = drawingsList.findIndex((x) => x.id === drawingId);
          if (idx !== -1) drawingsList.splice(idx, 1);
        },
        setExternalGhost: (_doc: any) => {}
      },
      setVisibleRange: (r: { from: number; to: number }) => {
        visibleRange = r;
      },
      getVisibleRange: () => visibleRange,
      renderer: {
        renderer: {
          scene: {
            panes: {
              get: (k: string) => panes.find((p) => p.kind === k)
            },
            orderedPanes: () => panes,
            showPriceLine: true
          },
          coords: {
            getViewport: () => ({ barSpacing }),
            setViewport: (vp: any) => {
              if (vp.barSpacing) barSpacing = vp.barSpacing;
            }
          },
          getConfig: () => ({
            priceScale: { ...priceScaleConfig },
            series: { style: priceStyle }
          }),
          applyConfig: (cfg: any) => {
            appliedConfig = cfg;
            if (cfg?.series?.style) priceStyle = cfg.series.style;
            if (cfg?.priceScale) priceScaleConfig = { ...priceScaleConfig, ...cfg.priceScale };
          },
          setManualScale: (pane: any, scale: any) => {
            pane.manualScale = scale;
          },
          scheduler: {
            invalidate: () => {}
          },
          factoryConfig: null as any,
          factoryResetDocument: (orig: any) => ({ ...orig, isReset: true })
        }
      }
    }
  };

  return {
    cell,
    getIndicators: () => indicatorsList,
    getDrawings: () => drawingsList,
    getAppliedConfig: () => appliedConfig
  };
}

describe('Multi-Chart Synchronization Engine Unit Tests (ChartSessionController Seam)', () => {
  test('1. MultiChartSyncConfig & syncLayout: memverifikasi nilai default dan update terisolasi pada ChartSessionController', () => {
    const controller = new ChartSessionController();
    const snapshot = controller.getSnapshot();

    assert.strictEqual(snapshot.syncConfig.crosshair, true, 'Crosshair wajib aktif secara default');
    assert.strictEqual(snapshot.syncConfig.viewport, true, 'Viewport wajib aktif secara default agar kursor & gerakan tersinkron');
    assert.strictEqual(snapshot.syncConfig.symbol, false, 'Symbol independen secara default');
    assert.strictEqual(snapshot.syncConfig.drawings, true, 'Drawings sinkron antar chart');
    assert.strictEqual(snapshot.syncConfig.indicators, true, 'Indicators wajib aktif secara default');

    // Toggle Viewport
    controller.syncLayout({ viewport: false });
    assert.strictEqual(controller.getSnapshot().syncConfig.viewport, false);
    controller.syncLayout({ viewport: true });
    assert.strictEqual(controller.getSnapshot().syncConfig.viewport, true);

    // Toggle Crosshair
    controller.syncLayout({ crosshair: false });
    assert.strictEqual(controller.getSnapshot().syncConfig.crosshair, false);

    // Toggle Symbol
    controller.syncLayout({ symbol: true });
    assert.strictEqual(controller.getSnapshot().syncConfig.symbol, true);

    // Toggle Indicators
    controller.syncLayout({ indicators: false });
    assert.strictEqual(controller.getSnapshot().syncConfig.indicators, false);
    controller.syncLayout({ indicators: true });
    assert.strictEqual(controller.getSnapshot().syncConfig.indicators, true);

    // Toggle Style (#193)
    controller.syncLayout({ style: true });
    assert.strictEqual(controller.getSnapshot().syncConfig.style, true);
    controller.syncLayout({ style: false });
    assert.strictEqual(controller.getSnapshot().syncConfig.style, false);

    controller.destroy();
  });

  test('2. Auto-Clone Indicators on setLayout: cell baru mewarisi seluruh indikator dari chart utama via controller', async () => {
    const mock0 = createMockChartCell('cell_0');
    const mock1 = createMockChartCell('cell_1');

    const mockWs = {
      cells: () => [mock0.cell, mock1.cell],
      active: mock0.cell,
      setLayout: (_ly: string) => {},
      sync: { set: () => {} },
      destroy: () => {}
    };

    const controller = new ChartSessionController({
      workspaceFactory: () => mockWs,
      syncConfig: { crosshair: true, viewport: true, symbol: false, drawings: true, indicators: true }
    });

    controller.attach({ nodeType: 1 } as any);

    // Pasang 3 indikator pada controller
    await controller.addPineIndicator('plot(ta.ema(close, 20))', 'EMA 20', { length: 20 });
    await controller.addPineIndicator('plot(ta.rsi(close, 14))', 'RSI', { length: 14 });
    await controller.addPineIndicator('plot(ta.macd(close, 12, 26, 9))', 'MACD');

    // Ubah layout grid ke 2 chart
    controller.setLayout('2');

    const cell1Indicators = mock1.getIndicators();
    assert.strictEqual(cell1Indicators.length, 3, 'Cell 1 harus mewarisi ke-3 indikator');
    assert.strictEqual(cell1Indicators[0].title, 'EMA 20');
    assert.strictEqual(cell1Indicators[1].title, 'RSI');
    assert.strictEqual(cell1Indicators[2].title, 'MACD');

    controller.destroy();
  });

  test('3. Indicator Reconciliation on syncLayout: menyelaraskan follower cell saat indikator disinkronkan kembali', async () => {
    const mock0 = createMockChartCell('cell_0');
    const mock1 = createMockChartCell('cell_1');

    const mockWs = {
      cells: () => [mock0.cell, mock1.cell],
      active: mock0.cell,
      setLayout: () => {},
      sync: { set: () => {} },
      destroy: () => {}
    };

    const controller = new ChartSessionController({
      workspaceFactory: () => mockWs,
      syncConfig: { crosshair: true, viewport: true, symbol: false, drawings: true, indicators: false }
    });

    controller.attach({ nodeType: 1 } as any);

    // Active cell memiliki 2 indikator
    await controller.addPineIndicator('code1', 'EMA 20');
    await controller.addPineIndicator('code2', 'Bollinger Bands');

    // Follower cell memiliki custom indikator yang berbeda
    mock1.cell.chart.addIndicator('code3', { title: 'Stochastic RSI' });
    assert.strictEqual(mock1.getIndicators().length, 1);
    assert.strictEqual(mock1.getIndicators()[0].title, 'Stochastic RSI');

    // Aktifkan sinkronisasi indikator kembali
    controller.syncLayout({ indicators: true });

    // Follower cell harus dibersihkan dari indikator lama dan diselaraskan dengan active cell
    const cell1Indicators = mock1.getIndicators();
    assert.strictEqual(cell1Indicators.length, 2);
    assert.strictEqual(cell1Indicators[0].title, 'EMA 20');
    assert.strictEqual(cell1Indicators[1].title, 'Bollinger Bands');

    controller.destroy();
  });

  test('4. Revert to Single Chart Layout: mempertahankan indikator dari cell aktif saat kembali ke layout 1', async () => {
    const mock0 = createMockChartCell('cell_0');
    const mock1 = createMockChartCell('cell_1');

    // Jadikan cell 1 sebagai active cell yang terfokus
    const mockWs = {
      cells: () => [mock0.cell, mock1.cell],
      active: mock1.cell,
      setLayout: () => {},
      sync: { set: () => {} },
      destroy: () => {}
    };

    const controller = new ChartSessionController({
      workspaceFactory: () => mockWs
    });

    controller.attach({ nodeType: 1 } as any);

    // Pasang indikator pada active cell (cell 1)
    await controller.addPineIndicator('codeST', 'SuperTrend');

    // Tambahkan indikator sampah lama di cell 0
    mock0.cell.chart.addIndicator('codeOld', { title: 'Old Indicator' });

    // Revert kembali ke layout 1 chart
    controller.setLayout('1');

    const activeIndicators = controller.getActiveIndicators();
    assert.strictEqual(activeIndicators.length, 1);
    assert.strictEqual(activeIndicators[0].title, 'SuperTrend');

    controller.destroy();
  });

  test('5. Vela Sync Mapping & Viewport Alignment: controller.syncLayout memetakan flag ke workspace.sync dan menyelaraskan visible range', () => {
    const mock0 = createMockChartCell('cell_0');
    const mock1 = createMockChartCell('cell_1');
    const mock2 = createMockChartCell('cell_2');

    const appliedSettings: Record<string, boolean> = {};

    const mockWs = {
      cells: () => [mock0.cell, mock1.cell, mock2.cell],
      active: mock0.cell,
      setLayout: () => {},
      sync: {
        set: (key: string, val: boolean) => {
          appliedSettings[key] = Boolean(val);
        }
      },
      destroy: () => {}
    };

    const controller = new ChartSessionController({
      workspaceFactory: () => mockWs
    });

    controller.attach({ nodeType: 1 } as any);

    controller.syncLayout({
      crosshair: true,
      viewport: true,
      symbol: false,
      drawings: true
    });

    assert.strictEqual(appliedSettings['crosshair'], true);
    assert.strictEqual(appliedSettings['viewport'], true);
    assert.strictEqual(appliedSettings['symbol'], false);
    assert.strictEqual(appliedSettings['drawings'], true);

    // Verifikasi perataan rentang viewport ke follower cells
    assert.deepStrictEqual(mock1.cell.chart.getVisibleRange(), mock0.cell.chart.getVisibleRange());
    assert.deepStrictEqual(mock2.cell.chart.getVisibleRange(), mock0.cell.chart.getVisibleRange());

    controller.destroy();
  });

  test('6. Atomic Workspace State Snapshot & Restoration: buildWorkspaceSnapshotPayload & executeWorkspaceLoadPipeline memulihkan seluruh visual properties', async () => {
    const mock0 = createMockChartCell('cell_0');

    const mockWs = {
      cells: () => [mock0.cell],
      active: mock0.cell,
      setLayout: () => {},
      sync: { set: () => {} },
      destroy: () => {}
    };

    const controller = new ChartSessionController({
      symbol: 'BTCUSDT',
      timeframe: '15m',
      providerId: 'indodax',
      workspaceFactory: () => mockWs
    });

    controller.attach({ nodeType: 1 } as any);

    // Set properties
    controller.applyPaneWeights([3, 1.25]);
    controller.applyPriceScaleState({
      mode: 'log',
      auto: false,
      manualScale: { min: 65000, max: 71000 }
    });
    controller.setPriceStyle('heikinashi');
    controller.setBarSpacing(14.5);
    await controller.addPineIndicator('pine', 'Stochastic Oscillator', { periodK: 14, periodD: 3, smoothK: 3 });

    // Snapshot via jalur produksi WorkspaceChartPort
    const saved = buildWorkspaceSnapshotPayload({
      name: 'Scalping Layout Pro',
      symbol: controller.getSnapshot().symbol,
      timeframe: controller.getSnapshot().timeframe,
      layout: controller.getSnapshot().layout,
      providerId: controller.getSnapshot().providerId,
      showVolume: controller.getSnapshot().showVolume,
      syncConfig: controller.getSnapshot().syncConfig,
      chart: controller,
    });

    assert.strictEqual(saved.name, 'Scalping Layout Pro');
    assert.strictEqual(saved.symbol, 'BTCUSDT');
    assert.strictEqual(saved.timeframe, '15m');
    assert.strictEqual(saved.providerId, 'indodax');
    assert.deepStrictEqual(saved.paneWeights, [3, 1.25]);
    assert.strictEqual(saved.priceScaleState?.mode, 'log');
    assert.strictEqual(saved.priceStyle, 'heikinashi');
    assert.strictEqual(saved.barSpacing, 14.5);
    assert.strictEqual(saved.indicators.length, 1);
    assert.strictEqual(saved.indicators[0].title, 'Stochastic Oscillator');

    // Pulihkan pada instans controller baru melalui pipeline produksi
    const newMock = createMockChartCell('new_cell');
    const newWs = {
      cells: () => [newMock.cell],
      active: newMock.cell,
      setLayout: () => {},
      sync: { set: () => {} },
      destroy: () => {}
    };

    const restoredController = new ChartSessionController({
      workspaceFactory: () => newWs
    });
    restoredController.attach({ nodeType: 1 } as any);

    const noopPlanPort: WorkspacePlanPort = {
      setWorkspaceId: () => {},
      clearAllPlans: () => {},
      restorePlans: () => {},
      getActivePlans: () => [],
      isThesisCardsVisible: () => true,
    };

    await executeWorkspaceLoadPipeline({
      workspace: {
        ...saved,
        id: 'ws_restored',
        timestamp: Date.now()
      } as SavedWorkspace,
      chart: restoredController,
      plan: noopPlanPort,
      activeProviderId: 'binance',
      onProviderChange: async () => {},
      onSymbolChange: async (sym) => {
        await restoredController.setSymbol(sym, (saved.timeframe as any) || '15m', saved.providerId || 'binance');
      },
      onTimeframeChange: () => {},
      onLayoutChange: (l) => restoredController.setLayout(l),
      onSyncConfigChange: (cfg) => restoredController.syncLayout(cfg),
      onShowVolumeChange: (vol) => restoredController.setShowVolume(vol),
      onSyncIndicators: () => {},
    });

    const restoredSnap = restoredController.getSnapshot();
    assert.strictEqual(restoredSnap.symbol, 'BTCUSDT');
    assert.strictEqual(restoredSnap.timeframe, '15m');
    assert.strictEqual(restoredSnap.providerId, 'indodax');
    assert.strictEqual(restoredController.getPaneWeights()[0], 3);
    assert.strictEqual(restoredController.getPriceStyle(), 'heikinashi');
    assert.strictEqual(restoredController.getBarSpacing(), 14.5);
    assert.strictEqual(restoredSnap.activeIndicators.length, 1);
    assert.strictEqual(restoredSnap.activeIndicators[0].title, 'Stochastic Oscillator');

    controller.destroy();
    restoredController.destroy();
  });

  test('7. Programmatic Chart Settings Persistence: saveCurrentSettingsAsDefault & resetSettingsToFactory tanpa DOM MutationObserver', async () => {
    const mock0 = createMockChartCell('cell_0');
    const mock1 = createMockChartCell('cell_1');

    const mockWs = {
      cells: () => [mock0.cell, mock1.cell],
      active: mock0.cell,
      setLayout: () => {},
      sync: { set: () => {} },
      destroy: () => {}
    };

    const controller = new ChartSessionController({
      workspaceFactory: () => mockWs
    });

    controller.attach({ nodeType: 1 } as any);

    // Simpan pengaturan saat ini sebagai default
    const ok = await controller.saveCurrentSettingsAsDefault();
    assert.strictEqual(ok, true);

    // Pastikan factoryConfig terdistribusi ke seluruh cell
    assert.ok(mock0.cell.chart.renderer.renderer.factoryConfig);
    assert.ok(mock1.cell.chart.renderer.renderer.factoryConfig);

    // Reset pengaturan ke factory
    await controller.resetSettingsToFactory();

    controller.destroy();
  });

  test('8. Crosshair External Coordinates: menghitung visibilitas kursor lintas panel', () => {
    function isCrosshairInBounds(x: number, y: number, width: number, height: number): boolean {
      return x >= 0 && x <= width && y >= 0 && y <= height;
    }

    const canvasWidth = 800;
    const canvasHeight = 500;

    const syncedX = 420;
    const syncedY = 250;
    assert.strictEqual(isCrosshairInBounds(syncedX, syncedY, canvasWidth, canvasHeight), true);

    const outOfBoundsX = -150;
    const outOfBoundsY = 250;
    assert.strictEqual(isCrosshairInBounds(outOfBoundsX, outOfBoundsY, canvasWidth, canvasHeight), false);
  });

  test('9. Layout Expansion Timeframe Policy: cell baru mengadopsi defaultTimeframe sedangkan cell aktif dipertahankan', () => {
    const activeCell = {
      id: 'cell_active',
      timeframe: '1h',
      setTimeframe(tf: string) { this.timeframe = tf; }
    };

    const newCell1 = {
      id: 'cell_new_1',
      timeframe: '1m',
      setTimeframe(tf: string) { this.timeframe = tf; }
    };

    const newCell2 = {
      id: 'cell_new_2',
      timeframe: '1m',
      setTimeframe(tf: string) { this.timeframe = tf; }
    };

    const cells = [activeCell, newCell1, newCell2];

    applyLayoutTimeframePolicy({
      activeCell,
      cells,
      defaultTimeframe: '15m',
      syncTimeframe: false,
    });

    assert.strictEqual(activeCell.timeframe, '1h', 'Cell aktif tidak boleh tertimpa timeframe-nya');
    assert.strictEqual(newCell1.timeframe, '15m', 'Cell baru 1 harus diinisialisasi dengan defaultTimeframe 15m');
    assert.strictEqual(newCell2.timeframe, '15m', 'Cell baru 2 harus diinisialisasi dengan defaultTimeframe 15m');

    applyLayoutTimeframePolicy({
      activeCell,
      cells,
      defaultTimeframe: '15m',
      syncTimeframe: true,
    });

    assert.strictEqual(activeCell.timeframe, '1h');
    assert.strictEqual(newCell1.timeframe, '1h');
    assert.strictEqual(newCell2.timeframe, '1h');
  });

  test('10. Multi-Chart Drawing Boundary: isolasi total drawing antara bursa berbeda (Binance vs Bitunix) pada aset yang sama', () => {
    const mock0 = createMockChartCell('cell_0');
    mock0.cell.symbol = 'binance:BTCUSDT';
    mock0.cell.providerId = 'binance';

    const mock1 = createMockChartCell('cell_1');
    mock1.cell.symbol = 'bitunix:BTCUSDT';
    mock1.cell.providerId = 'bitunix';

    // Mock workspace dengan Vela sync methods
    const drawingLinks = new Map();
    const mockWs: any = {
      cells: () => [mock0.cell, mock1.cell],
      cellsById: new Map([['cell_0', mock0.cell], ['cell_1', mock1.cell]]),
      active: mock0.cell,
      setLayout: () => {},
      sync: { set: () => {}, state: () => ({ drawings: true }) },
      syncOpts: { drawings: true },
      drawingLinks,
      drawingSyncBusy: false,
      propagateDrawing(originId: string, drawingId: string) {
        // Implementasi raw vela tanpa boundary guard
        const originCell = this.cellsById.get(originId);
        const doc = originCell.chart.drawings.all().find((d: any) => d.id === drawingId);
        for (const [id, cell] of this.cellsById.entries()) {
          if (id === originId) continue;
          cell.chart.drawings.add(doc.type, { ...doc });
        }
      },
      destroy: () => {}
    };

    const controller = new ChartSessionController({
      workspaceFactory: () => mockWs,
      syncConfig: { crosshair: true, viewport: true, symbol: false, drawings: true, indicators: true }
    });

    controller.attach({ nodeType: 1 } as any);

    // Verifikasi boundary eligibility langsung
    assert.strictEqual(
      controller.isDrawingSyncEligible(mock0.cell, mock1.cell),
      false,
      'Cell dengan bursa berbeda (binance vs bitunix) TIDAK boleh eligible untuk sync drawings'
    );

    // Tambah drawing pada cell_0 (Binance)
    const d0 = mock0.cell.chart.drawings.add('horizontal_line', { anchors: [{ price: 67000, time: 1000 }] });
    assert.strictEqual(mock0.getDrawings().length, 1);

    // Picu propagasi drawing dari cell_0
    mockWs.propagateDrawing('cell_0', d0.id);

    // Cell_1 (Bitunix) HARUS tetap 0 drawing karena isolasi bursa aktif
    assert.strictEqual(
      mock1.getDrawings().length,
      0,
      'Cell 1 (Bitunix) wajib 0 drawing karena boundary guard mencegah kebocoran dari Binance'
    );

    controller.destroy();
  });

  test('11. Multi-Chart Drawing Sync: sinkronisasi mulus antar timeframe berbeda pada bursa yang sama (Binance 15m vs Binance 1h)', () => {
    const mock0 = createMockChartCell('cell_0', '15m');
    mock0.cell.symbol = 'binance:BTCUSDT';
    mock0.cell.providerId = 'binance';

    const mock1 = createMockChartCell('cell_1', '1h');
    mock1.cell.symbol = 'binance:BTCUSDT';
    mock1.cell.providerId = 'binance';

    const drawingLinks = new Map();
    const mockWs: any = {
      cells: () => [mock0.cell, mock1.cell],
      cellsById: new Map([['cell_0', mock0.cell], ['cell_1', mock1.cell]]),
      active: mock0.cell,
      setLayout: () => {},
      sync: { set: () => {}, state: () => ({ drawings: true }) },
      syncOpts: { drawings: true },
      drawingLinks,
      drawingSyncBusy: false,
      propagateDrawing(originId: string, drawingId: string) {
        const originCell = this.cellsById.get(originId);
        const doc = originCell.chart.drawings.all().find((d: any) => d.id === drawingId);
        for (const [id, cell] of this.cellsById.entries()) {
          if (id === originId) continue;
          cell.chart.drawings.add(doc.type, { ...doc });
        }
      },
      destroy: () => {}
    };

    const controller = new ChartSessionController({
      workspaceFactory: () => mockWs,
      syncConfig: { crosshair: true, viewport: true, symbol: false, drawings: true, indicators: true }
    });

    controller.attach({ nodeType: 1 } as any);

    assert.strictEqual(
      controller.isDrawingSyncEligible(mock0.cell, mock1.cell),
      true,
      'Cell dengan bursa dan simbol yang sama wajib eligible meskipun timeframe berbeda'
    );

    // Tambah drawing pada cell_0 (Binance 15m)
    const d0 = mock0.cell.chart.drawings.add('trendline', { anchors: [{ price: 65000, time: 1000 }, { price: 68000, time: 2000 }] });
    assert.strictEqual(mock0.getDrawings().length, 1);

    // Propagasi
    mockWs.propagateDrawing('cell_0', d0.id);

    // Cell_1 (Binance 1h) HARUS menerima drawing hasil sinkronisasi
    assert.strictEqual(mock1.getDrawings().length, 1, 'Cell 1 (Binance 1h) wajib menerima drawing hasil sinkronisasi');
    assert.strictEqual(mock1.getDrawings()[0].type, 'trendline');

    controller.destroy();
  });

  test('12. Helper getCellMarketIdentity & isDrawingSyncEligible corner cases', () => {
    assert.deepStrictEqual(getCellMarketIdentity(null), { providerId: 'binance', symbol: '' });
    assert.deepStrictEqual(getCellMarketIdentity({ symbol: 'BTCUSDT' }), { providerId: 'binance', symbol: 'BTCUSDT' });
    assert.deepStrictEqual(getCellMarketIdentity({ symbol: 'BTCIDR' }), { providerId: 'indodax', symbol: 'BTCIDR' });
    assert.deepStrictEqual(getCellMarketIdentity({ symbol: 'bitunix:SOLUSDT' }), { providerId: 'bitunix', symbol: 'SOLUSDT' });
    assert.deepStrictEqual(getCellMarketIdentity({ symbol: 'hyperliquid:ETH' }), { providerId: 'hyperliquid', symbol: 'ETH' });

    // Perbedaan aset pada bursa yang sama
    assert.strictEqual(
      isDrawingSyncEligible({ symbol: 'binance:BTCUSDT' }, { symbol: 'binance:ETHUSDT' }),
      false,
      'Aset berbeda tidak boleh eligible'
    );

    // Perbedaan bursa pada aset yang sama
    assert.strictEqual(
      isDrawingSyncEligible({ symbol: 'binance:BTCUSDT' }, { symbol: 'bitunix:BTCUSDT' }),
      false,
      'Bursa berbeda tidak boleh eligible'
    );

    // Kesamaan identitas lengkap
    assert.strictEqual(
      isDrawingSyncEligible({ symbol: 'binance:BTCUSDT' }, { symbol: 'binance:BTCUSDT' }),
      true,
      'Identitas provider dan simbol identik wajib eligible'
    );
  });

  test('13. Inisialisasi crosshair sync menunda aktivasi hingga sel kanvas selesai dibuat', () => {
    const mock0 = createMockChartCell('cell_0');
    let bootCrosshairOption: boolean | undefined;
    const syncCalls: Array<{ key: string; val: boolean }> = [];

    const mockWs = {
      cells: () => [mock0.cell],
      active: mock0.cell,
      setLayout: () => {},
      sync: {
        set: (key: string, val: boolean) => {
          syncCalls.push({ key, val: Boolean(val) });
        }
      },
      destroy: () => {}
    };

    const controllerEnabled = new ChartSessionController({
      syncConfig: { crosshair: true, viewport: true, symbol: false, drawings: true, indicators: true },
      workspaceFactory: (_container, cfg) => {
        bootCrosshairOption = cfg?.sync?.crosshair;
        return mockWs;
      }
    });

    controllerEnabled.attach({ nodeType: 1 } as any);
    assert.strictEqual(bootCrosshairOption, false, 'Opsi crosshair saat konstruksi workspace wajib false agar tidak memicu warning pra-sel');
    assert.deepStrictEqual(syncCalls, [{ key: 'crosshair', val: true }]);
    controllerEnabled.destroy();

    syncCalls.length = 0;
    const controllerDisabled = new ChartSessionController({
      syncConfig: { crosshair: false, viewport: true, symbol: false, drawings: true, indicators: true },
      workspaceFactory: (_container, cfg) => {
        bootCrosshairOption = cfg?.sync?.crosshair;
        return mockWs;
      }
    });

    controllerDisabled.attach({ nodeType: 1 } as any);
    assert.strictEqual(bootCrosshairOption, false);
    assert.deepStrictEqual(syncCalls, []);
    controllerDisabled.destroy();
  });
});
