import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { buildOhlcvCsv, buildCsvFilename } from '../src/lib/services/chartCsvExportService';
import { ChartSessionController } from '../src/lib/services/chartSessionController';

describe('Chart CSV Export Service & Active Bars Seam (#243)', () => {
  test('buildOhlcvCsv memformat header dan baris OHLCV terurut kronologis dengan timestamp ISO dan epoch ms', () => {
    const csv = buildOhlcvCsv([
      { time: 1700003600000, open: 102, high: 105, low: 101, close: 104, volume: 250 },
      { time: 1700000000000, open: 100, high: 103, low: 99, close: 102, volume: 120.5 },
    ]);

    const lines = csv.trim().split('\n');
    assert.strictEqual(lines[0], 'time_iso,timestamp_ms,open,high,low,close,volume');
    assert.strictEqual(lines.length, 3);
    assert.strictEqual(lines[1], '2023-11-14T22:13:20.000Z,1700000000000,100,103,99,102,120.5');
    assert.strictEqual(lines[2], '2023-11-14T23:13:20.000Z,1700003600000,102,105,101,104,250');
  });

  test('buildCsvFilename menghasilkan nama file aman dengan simbol, provider, dan timeframe', () => {
    const filename = buildCsvFilename('yahoo:^IXIC', '4h', 'yahoo');
    assert.ok(filename.endsWith('.csv'));
    assert.ok(!filename.includes(':'));
    assert.ok(!filename.includes('/'));
    assert.ok(filename.includes('IXIC'));
    assert.ok(filename.includes('4h'));
  });

  test('ChartSessionController.getActiveBars mengekstrak candle dari sel aktif secara bersih', () => {
    const sampleBars = [
      { time: 1700000000000, open: 100, high: 103, low: 99, close: 102, volume: 10 },
      { time: 1700003600000, open: 102, high: 105, low: 101, close: 104, volume: 20 },
    ];
    const mockCell = {
      id: 'cell_1',
      symbol: 'binance:BTCUSDT',
      timeframe: '60',
      chart: {
        orchestrator: {
          bars: sampleBars,
        },
      },
    };
    const mockWs = {
      cells: () => [mockCell],
      cell: () => mockCell,
      active: mockCell,
      on: () => {},
      destroy: () => {},
    };

    const controller = new ChartSessionController({
      workspaceFactory: () => mockWs,
    });
    controller.attach({ nodeType: 1 } as any);

    const bars = controller.getActiveBars();
    assert.strictEqual(bars.length, 2);
    assert.strictEqual(bars[0].close, 102);
    assert.strictEqual(bars[1].volume, 20);
  });
});
