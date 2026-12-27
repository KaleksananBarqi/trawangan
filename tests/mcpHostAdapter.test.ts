import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createMcpBridgeHost } from '../src/lib/services/mcpHostAdapter';
import { chartDrawingController } from '../src/lib/services/chartDrawingController';
import { PersistenceService } from '../src/lib/services/persistence';
import { InMemoryLocalStorageAdapter } from '../src/lib/services/persistence/inMemoryLocalStorageAdapter';
import { DrawingTemplateService } from '../src/lib/services/drawingTemplateService';

describe('WS4: mcpHostAdapter typography normalization & partial merge', () => {
  it('addChartDrawings dan updateChartDrawing mendukung objek tipografi penuh & partial merge aman', async () => {
    const store: any[] = [];
    const mockChart = {
      on() {},
      off() {},
      drawings: {
        all: () => store,
        get: (id: string) => store.find((d) => d.id === id) || null,
        toJSON: () => ({ version: 1, drawings: store }),
        create: (init: any) => {
          const item = { id: init.id || `mcp_dw_${store.length + 1}`, ...init };
          store.push(item);
          return item;
        },
        update: (id: string, patch: any) => {
          const target = store.find((d) => d.id === id);
          if (!target) return;
          if (patch.style) target.style = { ...(target.style || {}), ...patch.style };
          if (patch.text !== undefined) target.text = { ...patch.text };
          if (patch.anchors) target.anchors = patch.anchors;
          if (typeof patch.visible === 'boolean') target.visible = patch.visible;
        },
      },
    };
    const mockSessionController = {
      getActiveCell: () => ({ chart: mockChart }),
      getActiveBars: () => [{ time: 1700000000000, close: 95000 }],
      getMultiChartCells: () => [],
    };
    const mockWorkspace = {
      active: { symbol: 'BTCUSDT', timeframe: '15m', providerId: 'binance', chart: mockChart },
      cells: () => [{ symbol: 'BTCUSDT', timeframe: '15m', providerId: 'binance', chart: mockChart }],
    };

    const adapter = new InMemoryLocalStorageAdapter({ memoryOnly: true });
    const persistence = new PersistenceService(adapter);
    await persistence.bootstrap();
    const prevTemplates = (chartDrawingController as any).templateService;
    (chartDrawingController as any).templateService = new DrawingTemplateService(persistence);
    chartDrawingController.attachWorkspace(
      mockWorkspace as any,
      () => 'BTCUSDT',
      () => '15m',
      () => 'binance',
      () => 'default_workspace'
    );

    const handlers = createMcpBridgeHost({
      getSessionController: () => mockSessionController,
      getActiveContext: () => ({
        symbol: 'BTCUSDT',
        providerId: 'binance',
        timeframe: '15m',
        indicators: [],
        drawings: store,
      } as any),
      syncActiveIndicators: () => {},
      clearAiDrawingsFromCanvas: () => 0,
      showMutationToast: () => {},
      focusChartSymbol: async () => ({ ok: true }),
      setChartViewport: async () => ({ ok: true }),
      getActiveChartSnapshotCanvas: () => null,
      getPineEditorContext: () => null,
      getLastStrategyReport: () => null,
      getDerivativesTelemetry: async () => ({}),
      getMacroEvents: async () => [],
    } as any);

    try {
      assert.ok(handlers.addChartDrawings, 'addChartDrawings wajib tersedia');
      assert.ok(handlers.updateChartDrawing, 'updateChartDrawing wajib tersedia');
      const addRes = (await handlers.addChartDrawings({
        drawings: [
          {
            type: 'box',
            anchors: [
              { time: 1700000000000, price: 94000 },
              { time: 1700003600000, price: 95000 },
            ],
            text: {
              value: 'OB Demand 15m',
              fontSize: 16,
              color: '#E2E8F0',
              bold: true,
              halign: 'center',
              valign: 'middle',
              backgroundColor: '#0F172A',
              backgroundOpacity: 0.45,
              borderColor: '#38BDF8',
              borderWidth: 1,
            },
          },
        ],
        tag: 'smc',
        sourceTag: 'mcp',
      })) as { ok: boolean; createdIds: string[] };
      assert.equal(addRes.ok, true);
      const id = addRes.createdIds[0];
      const created = store.find((d) => d.id === id);
      assert.equal(created.text.value, 'OB Demand 15m');
      assert.equal(created.text.fontSize, 16);
      assert.equal(created.text.size, 'large');
      assert.equal(created.text.hAlign, 'center');
      assert.equal(created.text.vAlign, 'center');
      assert.equal(created.text.bold, true);
      assert.equal(created.text.backgroundColor, '#0F172A');
      assert.equal(created.text.backgroundOpacity, 0.45);
      assert.equal(created.text.borderColor, '#38BDF8');
      assert.equal(created.text.borderWidth, 1);
      // Text pill pada box tidak menimpa fillColor/lineColor shape box
      assert.equal(created.style.fillColor, 'transparent');

      // Partial update dari AI: hanya perbesar font ke 32 & italic tanpa menghapus value/bold/bg
      const updRes = (await handlers.updateChartDrawing({
        id,
        text: { fontSize: 32, italic: true },
        sourceTag: 'mcp',
      })) as { ok: boolean };
      assert.equal(updRes.ok, true);
      assert.equal(created.text.value, 'OB Demand 15m');
      assert.equal(created.text.fontSize, 32);
      assert.equal(created.text.size, 'huge');
      assert.equal(created.text.bold, true);
      assert.equal(created.text.italic, true);
      assert.equal(created.text.color, '#E2E8F0');
      assert.equal(created.text.backgroundColor, '#0F172A');
      assert.equal(created.text.backgroundOpacity, 0.45);
    } finally {
      (chartDrawingController as any).templateService = prevTemplates;
    }
  });
});
