import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeMacroEventStripLayout,
  buildMacroChipLabel,
  clampPopoverLeft
} from '../src/lib/services/macroEventStripLayout';
import {
  TimelineMarksController,
  type MacroCalendarEvent
} from '../src/lib/services/timelineMarksController';

function makeEvent(overrides: Partial<MacroCalendarEvent> = {}): MacroCalendarEvent {
  return {
    id: overrides.id ?? 'evt_1',
    title: overrides.title ?? 'US Consumer Price Index (CPI YoY)',
    timestamp: overrides.timestamp ?? 1796000000000,
    impact: overrides.impact ?? 'high',
    country: overrides.country ?? 'US',
    currency: overrides.currency ?? 'USD',
    relevantSymbols: overrides.relevantSymbols ?? ['*'],
    ...overrides
  };
}

test.describe('MacroEventStripLayout & TimelineMarks Decoupling', () => {
  test('1. Mengelompokkan event berdekatan (< 18px) dan memprioritaskan impact tertinggi', () => {
    const lowEvt = makeEvent({ id: 'low_1', title: 'Crude Oil Inventories', timestamp: 1000, impact: 'low' });
    const highEvt = makeEvent({ id: 'high_1', title: 'FOMC Rate Decision', timestamp: 2000, impact: 'high' });
    const medEvt = makeEvent({ id: 'med_1', title: 'Core Retail Sales', timestamp: 3000, impact: 'medium' });

    const xMap = new Map<number, number>([
      [1000, 200],
      [2000, 210], // jarak 10px dari anchor 200 -> satu cluster
      [3000, 350]  // jarak jauh -> cluster terpisah
    ]);

    const clusters = computeMacroEventStripLayout([lowEvt, highEvt, medEvt], {
      plotWidth: 800,
      getTimeX: (ts) => xMap.get(ts) ?? null
    });

    assert.equal(clusters.length, 2);
    assert.equal(clusters[0].events.length, 2);
    assert.equal(clusters[0].impact, 'high');
    assert.equal(clusters[0].hasHighImpact, true);
    assert.equal(clusters[0].events[0].id, 'high_1');
    assert.equal(clusters[0].displayMode, 'chip');
    assert.ok(clusters[0].chipLabel.includes('+1'));

    assert.equal(clusters[1].events.length, 1);
    assert.equal(clusters[1].impact, 'medium');
    assert.equal(clusters[1].hasHighImpact, false);
    assert.equal(clusters[1].displayMode, 'dot');
  });

  test('2. Adaptive zoom density: High Impact beralih ke dot saat tetangga terlalu rapat (< 72px)', () => {
    const e1 = makeEvent({ id: 'e1', title: 'US CPI', timestamp: 1000, impact: 'high' });
    const e2 = makeEvent({ id: 'e2', title: 'US NFP', timestamp: 2000, impact: 'high' });

    const tightX = new Map<number, number>([
      [1000, 200],
      [2000, 240] // jarak 40px (< 72px, >= 18px)
    ]);

    const tightClusters = computeMacroEventStripLayout([e1, e2], {
      plotWidth: 800,
      getTimeX: (ts) => tightX.get(ts) ?? null
    });

    assert.equal(tightClusters.length, 2);
    assert.equal(tightClusters[0].displayMode, 'dot');
    assert.equal(tightClusters[1].displayMode, 'dot');

    const wideX = new Map<number, number>([
      [1000, 200],
      [2000, 320] // jarak 120px (>= 72px)
    ]);

    const wideClusters = computeMacroEventStripLayout([e1, e2], {
      plotWidth: 800,
      getTimeX: (ts) => wideX.get(ts) ?? null
    });

    assert.equal(wideClusters.length, 2);
    assert.equal(wideClusters[0].displayMode, 'chip');
    assert.equal(wideClusters[1].displayMode, 'chip');
  });

  test('3. Menyaring event di luar rentang plot [edgePadding, plotWidth - edgePadding]', () => {
    const events = [
      makeEvent({ id: 'left_out', timestamp: 1000 }),
      makeEvent({ id: 'inside', timestamp: 2000 }),
      makeEvent({ id: 'right_out', timestamp: 3000 })
    ];
    const xMap = new Map<number, number>([
      [1000, -12],
      [2000, 250],
      [3000, 810]
    ]);

    const clusters = computeMacroEventStripLayout(events, {
      plotWidth: 800,
      getTimeX: (ts) => xMap.get(ts) ?? null
    });

    assert.equal(clusters.length, 1);
    assert.equal(clusters[0].events[0].id, 'inside');
  });

  test('4. High Impact dekat tepi kiri/kanan plot (< 44px) otomatis turun ke mode dot agar chip tidak terpotong', () => {
    const leftEdgeEvt = makeEvent({ id: 'edge_left', timestamp: 1000, impact: 'high' });
    const rightEdgeEvt = makeEvent({ id: 'edge_right', timestamp: 2000, impact: 'high' });
    const xMap = new Map<number, number>([
      [1000, 20],
      [2000, 780]
    ]);

    const clusters = computeMacroEventStripLayout([leftEdgeEvt, rightEdgeEvt], {
      plotWidth: 800,
      getTimeX: (ts) => xMap.get(ts) ?? null
    });

    assert.equal(clusters.length, 2);
    assert.equal(clusters[0].displayMode, 'dot');
    assert.equal(clusters[1].displayMode, 'dot');
  });

  test('5. buildMacroChipLabel bebas em-dash dan tidak menduplikasi kode negara', () => {
    const single = buildMacroChipLabel([
      makeEvent({ title: 'Consumer Price Index (CPI YoY)', country: 'US' })
    ]);
    assert.ok(!single.includes('\u2014'), 'Label tidak boleh mengandung karakter em-dash');
    assert.ok(single.startsWith('US'), `Label harus diawali kode negara, dapat: ${single}`);

    const clustered = buildMacroChipLabel([
      makeEvent({ id: 'a', title: 'FOMC Rate Decision', country: 'US' }),
      makeEvent({ id: 'b', title: 'Initial Jobless Claims', country: 'US' })
    ]);
    assert.ok(clustered.endsWith('+1'));
  });

  test('6. clampPopoverLeft menjaga popover (276px) dan tooltip (320px) di dalam batas kiri dan kanan plot', () => {
    assert.equal(clampPopoverLeft(10, 276, 800, 8), 8);
    assert.equal(clampPopoverLeft(790, 276, 800, 8), 516);
    assert.equal(clampPopoverLeft(400, 276, 800, 8), 262);
    // Tooltip 320px di tepi kanan tidak boleh meluber ke price scale
    assert.equal(clampPopoverLeft(780, 320, 800, 8), 472);
  });

  test('7. TimelineMarksController tidak mengirim macro marks ke Vela native secara default, tapi menyediakan getVisibleMacroEvents()', () => {
    const controller = new TimelineMarksController();
    let pushedToVela: any[] = [];
    const mockChart = {
      marks: {
        defineGroup: () => {},
        setGroupVisible: () => {},
        set: (marks: any[]) => {
          pushedToVela = marks;
        },
        add: () => {},
        remove: () => {},
        clear: () => {
          pushedToVela = [];
        }
      },
      on: () => () => {}
    };

    controller.attachSingleCellOrChart(mockChart);
    controller.loadMacroEvents([
      makeEvent({ id: 'm_high', impact: 'high', relevantSymbols: ['*'] }),
      makeEvent({ id: 'm_med', impact: 'medium', relevantSymbols: ['*'] })
    ]);
    controller.loadJournalNotes([
      { id: 'j_1', symbol: 'BTCUSDT', time: 1796000000000, title: 'Thesis', note: 'Breakout' }
    ]);
    controller.syncForMarket('BTCUSDT', 'binance');

    // Native Vela marks hanya boleh berisi non-macro (journal), bukan lingkaran macro
    assert.equal(
      pushedToVela.some((m) => m.group?.startsWith('macro')),
      false,
      'Macro marks tidak boleh dikirim ke renderer native Vela secara default'
    );
    assert.equal(
      pushedToVela.some((m) => m.group === 'journal'),
      true,
      'Journal marks tetap harus dikirim ke renderer native Vela'
    );

    // Overlay macro strip tetap menerima kedua event makro
    assert.equal(controller.getVisibleMacroEvents().length, 2);

    // Toggle High Impact Only harus langsung memfilter getVisibleMacroEvents()
    controller.setMacroHighImpactOnly(true, false);
    const highOnly = controller.getVisibleMacroEvents();
    assert.equal(highOnly.length, 1);
    assert.equal(highOnly[0].id, 'm_high');

    // Mematikan grup macro harus mengosongkan getVisibleMacroEvents()
    controller.setGroupVisible('macro', false);
    assert.equal(controller.getVisibleMacroEvents().length, 0);
  });
});
