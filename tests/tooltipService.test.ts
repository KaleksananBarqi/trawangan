import { describe, test } from 'node:test';
import assert from 'node:assert';
import {
  commandDispatcher,
  getCommandKeys,
} from '../src/lib/services/commandDispatcher';
import {
  createTooltipController,
  resolveTooltipOptions,
  TOOLTIP_OPEN_DELAY_MS,
  TOOLTIP_WARM_WINDOW_MS,
} from '../src/lib/services/tooltipService';
import { getDrawingToolCommandId } from '../src/lib/services/drawingToolsService';

describe('Tooltip Shortcut Global & Conflict Cleanup', () => {
  test('Alt+R eksklusif milik draw-position dan cycle-range-preset memakai Alt+G', () => {
    const posCmd = commandDispatcher.get('draw-position');
    const rangeCmd = commandDispatcher.get('cycle-range-preset');

    assert.ok(posCmd);
    assert.ok(rangeCmd);
    assert.deepStrictEqual(posCmd.keys, ['Alt', 'R']);
    assert.deepStrictEqual(rangeCmd.keys, ['Alt', 'G']);
    assert.deepStrictEqual(getCommandKeys('toggle-watchlist'), ['Alt', 'W']);
    assert.strictEqual(getCommandKeys('tidak-ada-id'), undefined);
  });

  test('resolveTooltipOptions menarik shortcut dari commandDispatcher dan mendukung label tanpa shortcut', () => {
    const withCmd = resolveTooltipOptions({
      label: 'Watchlist',
      commandId: 'toggle-watchlist',
      placement: 'left',
    });
    assert.strictEqual(withCmd.label, 'Watchlist');
    assert.deepStrictEqual(withCmd.keys, ['Alt', 'W']);
    assert.strictEqual(withCmd.placement, 'left');
    assert.strictEqual(withCmd.disabled, false);

    const noShortcut = resolveTooltipOptions('Simpan ke Favorit');
    assert.strictEqual(noShortcut.label, 'Simpan ke Favorit');
    assert.deepStrictEqual(noShortcut.keys, []);
    assert.strictEqual(noShortcut.disabled, false);

    const disabledTip = resolveTooltipOptions({ label: '   ' });
    assert.strictEqual(disabledTip.disabled, true);
  });

  test('createTooltipController menerapkan delay 180ms lalu warm-swap 0ms dalam 350ms', () => {
    let clock = 1000;
    let nextTimerId = 1;
    const timers = new Map<number, () => void>();

    const ctrl = createTooltipController({
      now: () => clock,
      setTimer: (fn) => {
        const id = nextTimerId++;
        timers.set(id, fn);
        return id as unknown as ReturnType<typeof setTimeout>;
      },
      clearTimer: (id) => {
        timers.delete(id as unknown as number);
      },
    });

    const rect1 = { top: 10, left: 20, right: 50, bottom: 36, width: 30, height: 26 };
    const rect2 = { top: 10, left: 60, right: 90, bottom: 36, width: 30, height: 26 };

    const btn1 = { id: 'btn1' };
    const btn2 = { id: 'btn2' };

    // Hover pertama: belum muncul sebelum 180ms
    ctrl.show(btn1, { label: 'Watchlist', commandId: 'toggle-watchlist' }, rect1);
    assert.strictEqual(ctrl.getSnapshot().visible, false);
    assert.strictEqual(timers.size, 1);

    // Timer selesai pada 180ms -> muncul
    clock += TOOLTIP_OPEN_DELAY_MS;
    for (const fn of Array.from(timers.values())) {
      timers.clear();
      fn();
    }
    assert.strictEqual(ctrl.getSnapshot().visible, true);
    assert.deepStrictEqual(ctrl.getSnapshot().keys, ['Alt', 'W']);

    // Tutup btn1 lalu pindah cepat ke btn2 dalam < 350ms -> muncul instan (0ms)
    ctrl.hide(btn1);
    assert.strictEqual(ctrl.getSnapshot().visible, false);

    clock += 100;
    ctrl.show(btn2, { label: 'Alerts', commandId: 'toggle-alerts-dock' }, rect2);
    assert.strictEqual(ctrl.getSnapshot().visible, true);
    assert.strictEqual(ctrl.getSnapshot().label, 'Alerts');
    assert.deepStrictEqual(ctrl.getSnapshot().keys, ['Alt', 'Shift', 'A']);

    // Tutup dan tunggu lewat 350ms -> kembali butuh delay 180ms
    ctrl.hide(btn2);
    clock += TOOLTIP_WARM_WINDOW_MS + 50;
    ctrl.show(btn1, { label: 'Watchlist', commandId: 'toggle-watchlist' }, rect1);
    assert.strictEqual(ctrl.getSnapshot().visible, false);
    assert.strictEqual(timers.size, 1);
  });

  test('hide(ownerLain) tidak menutup tooltip aktif milik node lain', () => {
    let clock = 500;
    const ctrl = createTooltipController({
      now: () => clock,
      setTimer: (fn) => {
        fn();
        return 1 as unknown as ReturnType<typeof setTimeout>;
      },
      clearTimer: () => {},
    });

    const ownerA = { id: 'A' };
    const ownerB = { id: 'B' };
    const rect = { top: 0, left: 0, right: 20, bottom: 20, width: 20, height: 20 };

    ctrl.show(ownerA, { label: 'Aksi A' }, rect);
    assert.strictEqual(ctrl.getSnapshot().visible, true);

    ctrl.hide(ownerB);
    assert.strictEqual(ctrl.getSnapshot().visible, true);

    ctrl.hide(ownerA);
    assert.strictEqual(ctrl.getSnapshot().visible, false);
  });

  test('getDrawingToolCommandId menarik shortcut aktual dari commandDispatcher (tanpa Alt+T pada trendline)', () => {
    assert.strictEqual(getDrawingToolCommandId('trendline'), undefined);
    assert.strictEqual(getDrawingToolCommandId('measure'), 'draw-measure');
    assert.strictEqual(getDrawingToolCommandId('box'), 'draw-box');
    assert.strictEqual(getDrawingToolCommandId('position'), 'draw-position');

    const measureTip = resolveTooltipOptions({
      label: 'Measure Ruler',
      commandId: getDrawingToolCommandId('measure'),
    });
    assert.deepStrictEqual(measureTip.keys, ['Alt', 'M']);

    const boxTip = resolveTooltipOptions({
      label: 'Rectangle',
      commandId: getDrawingToolCommandId('box'),
    });
    assert.deepStrictEqual(boxTip.keys, ['Alt', 'B']);
  });
});
