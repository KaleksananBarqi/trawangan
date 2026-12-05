import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  attachMainPanePriceScalePolicy,
  computeMainPaneScaleTarget,
  computeSmartClampBounds,
  computeVisibleCandleBounds,
  DEFAULT_SCALE_PRICE_ONLY,
  isPriceWithinSmartBounds,
} from '../src/lib/services/chartPriceScalePolicy';
import { ChartSessionController } from '../src/lib/services/chartSessionController';
import { commandDispatcher } from '../src/lib/services/commandDispatcher';
import { getAppLanguage, setAppLanguage } from '../src/lib/i18n';
import { createMockChartContainer } from './helpers/mockChartContainer';

function createFakeElement(tag: string) {
  const children: any[] = [];
  const listeners = new Map<string, Set<(e: any) => void>>();
  const attrs = new Map<string, string>();
  const classes = new Set<string>();
  const el: any = {
    tagName: tag.toUpperCase(),
    textContent: '',
    title: '',
    type: '',
    style: {} as Record<string, string>,
    children,
    classList: {
      toggle: (name: string, force?: boolean) => {
        const next = force === undefined ? !classes.has(name) : Boolean(force);
        if (next) classes.add(name);
        else classes.delete(name);
        return next;
      },
      contains: (name: string) => classes.has(name),
    },
    setAttribute: (k: string, v: string) => attrs.set(k, String(v)),
    getAttribute: (k: string) => attrs.get(k) ?? null,
    addEventListener: (ev: string, cb: (e: any) => void) => {
      if (!listeners.has(ev)) listeners.set(ev, new Set());
      listeners.get(ev)!.add(cb);
    },
    click: () => {
      for (const cb of listeners.get('click') || []) {
        cb({ stopPropagation: () => {} });
      }
    },
    insertBefore: (node: any, ref: any) => {
      const idx = ref ? children.indexOf(ref) : -1;
      if (idx >= 0) children.splice(idx, 0, node);
      else children.push(node);
      return node;
    },
    appendChild: (node: any) => {
      children.push(node);
      return node;
    },
    get firstChild() {
      return children[0] ?? null;
    },
  };
  return el;
}

function createFakeVelaCellForPriceScale() {
  const bars = [
    { time: 1000, open: 45000, high: 53000, low: 44000, close: 48000 },
    { time: 2000, open: 48000, high: 50000, low: 42000, close: 43000 },
    { time: 3000, open: 43000, high: 46500, low: 41000, close: 44600 },
  ];

  const pricePane: any = {
    id: 'price',
    kind: 'price',
    order: 0,
    heightWeight: 3,
    collapsed: false,
    bounds: { top: 0, height: 500 },
    scale: { min: 0, max: 1 },
    scaleTarget: { min: 0, max: 1 },
    manualScale: null,
    initialized: false,
  };

  const studyPane: any = {
    id: 'pane-stoch',
    kind: 'study',
    order: 1,
    heightWeight: 1,
    collapsed: false,
    bounds: { top: 500, height: 150 },
    scale: { min: 0, max: 100 },
    scaleTarget: { min: 0, max: 100 },
    manualScale: null,
    initialized: true,
  };

  const panesMap = new Map<string, any>([
    ['price', pricePane],
    ['pane-stoch', studyPane],
  ]);

  // Indikator overlay bermasalah: plot bernilai 0 dan box historis di 85000 + EMA normal di 48000-54500
  const indicatorsMap = new Map<string, any>([
    [
      'ind_smc',
      {
        id: 'ind_smc',
        paneId: 'price',
        ownScale: false,
        series: [
          {
            kind: 'line',
            overlay: true,
            visible: true,
            points: [{ value: 48000 }, { value: 54500 }, { value: 0 }],
          },
        ],
        priceLines: [{ price: 85000 }, { price: 47000 }],
        boxes: [
          {
            overlay: true,
            xloc: 'bar_index',
            left: 0,
            right: 2,
            extend: 'none',
            top: 85000,
            bottom: 83000,
            bgColor: '#ff0000',
          },
        ],
        lines: [],
        labels: [],
        polylines: [],
        linefills: [],
      },
    ],
  ]);

  const cluster = createFakeElement('div');
  const autoBtn = createFakeElement('button');
  autoBtn.textContent = 'A';
  const logBtn = createFakeElement('button');
  logBtn.textContent = 'L';
  cluster.appendChild(autoBtn);
  cluster.appendChild(logBtn);

  let invalidateCount = 0;
  let configLog = false;
  let configInvert = false;

  const scene: any = {
    panes: panesMap,
    orderedPanes: () => [pricePane, studyPane],
    indicators: indicatorsMap,
    indicatorsForPane: (paneId: string) => (paneId === 'price' ? [indicatorsMap.get('ind_smc')] : []),
    offsetOf: () => 0,
    style: { margins: { top: 10, bottom: 10 } },
    candlesHidden: false,
    logScale: false,
    invertScale: false,
    scaleMode: 'price',
    tradeMarkers: { visible: false },
  };

  const axisScaleButtons: any = {
    cluster,
    autoBtn,
    logBtn,
    hoverPaneId: 'price',
    button: (label: string, title: string, onClick: () => void) => {
      const btn = createFakeElement('button');
      btn.textContent = label;
      btn.title = title;
      btn.className = 'vela-axis-btn';
      btn.addEventListener('click', () => {
        onClick();
        axisScaleButtons.sync();
      });
      return btn;
    },
    sync: () => {
      autoBtn.classList.toggle('vela-axis-on', pricePane.manualScale == null);
      logBtn.classList.toggle('vela-axis-on', Boolean(scene.logScale));
    },
  };

  const nativeRenderer: any = {
    bars,
    scene,
    coords: {
      visibleLogicalRange: () => ({ from: 0, to: 2 }),
      timeToLogical: (ms: number) => bars.findIndex((b) => b.time === ms),
    },
    animator: { active: false },
    axisScaleButtons,
    scheduler: {
      invalidate: () => {
        invalidateCount++;
      },
    },
    // Simulasi perilaku asli Vela yang selalu meng-autoscale sampai 0..85000
    computeScales: () => {
      if (!pricePane.manualScale) {
        pricePane.scaleTarget = { min: 0, max: 85000 };
        pricePane.scale = { min: 0, max: 85000 };
        pricePane.initialized = true;
      }
    },
    applyConfig: (patch: any) => {
      if (patch?.priceScale?.log !== undefined) {
        configLog = Boolean(patch.priceScale.log);
        scene.logScale = configLog;
      }
      if (patch?.priceScale?.invert !== undefined) {
        configInvert = Boolean(patch.priceScale.invert);
        scene.invertScale = configInvert;
      }
    },
    getConfig: () => ({
      series: { style: 'candles' },
      priceScale: { mode: configLog ? 'log' : 'price', log: configLog, invert: configInvert },
    }),
    resetView: () => {
      pricePane.manualScale = null;
      nativeRenderer.computeScales();
    },
  };

  const chart: any = {
    renderer: nativeRenderer,
    indicators: () => [],
    panes: { list: () => [] },
    on: () => () => {},
  };

  const cell: any = {
    id: 'c1',
    symbol: 'bitunix:BTCUSDT',
    timeframe: '15',
    chart,
    resetView: () => nativeRenderer.resetView(),
  };

  const ws = {
    cells: () => [cell],
    cell: () => cell,
    active: cell,
    on: () => () => {},
  };

  return {
    ws,
    cell,
    chart,
    nativeRenderer,
    pricePane,
    studyPane,
    scene,
    axisScaleButtons,
    cluster,
    getInvalidateCount: () => invalidateCount,
  };
}

describe('Kebijakan Skala Harga Main Chart: Scale Price Only & Smart Clamp', () => {
  it('1. Scale Price Only (ON) menghitung skala murni dari candlestick terlihat dan mengabaikan outlier 0 dan 85000', () => {
    const bars = [
      { high: 53000, low: 44000 },
      { high: 50000, low: 42000 },
      { high: 46500, low: 41000 },
    ];
    const target = computeMainPaneScaleTarget({
      bars,
      i0: 0,
      i1: 2,
      vr: { from: 0, to: 2 },
      masterModels: [
        {
          id: 'ind_1',
          series: [{ kind: 'line', overlay: false, points: [{ value: 0 }, { value: 85000 }, { value: 45000 }] }],
          priceLines: [{ price: 90000 }],
          boxes: [{ overlay: false, xloc: 'bar_index', left: 0, right: 2, extend: 'none', top: 85000, bottom: 0, bgColor: '#111' }],
        },
      ],
      allModels: [],
      scalePriceOnly: true,
      log: false,
      margins: { top: 10, bottom: 10 },
    });

    assert.ok(target);
    // Span candle = 53000 - 41000 = 12000, margin 10%/80% = 0.125 * 12000 = 1500
    assert.equal(target.min, 39500);
    assert.equal(target.max, 54500);
  });

  it('2. Mode Log saat Scale Price Only (ON) memproyeksikan margin di ruang logaritmik secara akurat', () => {
    const target = computeMainPaneScaleTarget({
      bars: [
        { high: 40000, low: 20000 },
        { high: 40000, low: 20000 },
      ],
      i0: 0,
      i1: 1,
      vr: { from: 0, to: 1 },
      masterModels: [],
      allModels: [],
      scalePriceOnly: true,
      log: true,
      margins: { top: 10, bottom: 10 },
    });

    assert.ok(target);
    assert.equal(target.log, true);
    assert.ok(target.min > 0 && target.min < 20000);
    assert.ok(target.max > 40000);
  });

  it('3. Mode Normal (Scale Price Only OFF) dengan Smart Clamp membuang 0 & 85000 namun tetap memasukkan level dekat harga (54500)', () => {
    const candleBounds = computeVisibleCandleBounds(
      [
        { high: 53000, low: 44000 },
        { high: 46500, low: 41000 },
      ],
      0,
      1
    )!;
    const smart = computeSmartClampBounds(candleBounds, 2);
    assert.equal(isPriceWithinSmartBounds(0, smart), false);
    assert.equal(isPriceWithinSmartBounds(85000, smart), false);
    assert.equal(isPriceWithinSmartBounds(54500, smart), true);

    const target = computeMainPaneScaleTarget({
      bars: [
        { high: 53000, low: 44000 },
        { high: 46500, low: 41000 },
      ],
      i0: 0,
      i1: 1,
      vr: { from: 0, to: 1 },
      masterModels: [],
      allModels: [
        {
          id: 'ind_overlay',
          series: [
            {
              kind: 'line',
              overlay: true,
              visible: true,
              points: [{ value: 54500 }, { value: 0 }],
            },
          ],
          boxes: [
            {
              overlay: true,
              xloc: 'bar_index',
              left: 0,
              right: 1,
              extend: 'none',
              top: 85000,
              bottom: 83000,
              bgColor: '#f00',
            },
          ],
        },
      ],
      scalePriceOnly: false,
      margins: { top: 10, bottom: 10 },
    });

    assert.ok(target);
    // Max data = 54500 (lolos smart clamp), min data = 41000 (0 ditolak), span = 13500
    assert.ok(target.min > 38000 && target.min < 41000);
    assert.ok(target.max > 54500 && target.max < 60000);
  });

  it('4. Fallback mengembalikan null saat candlesHidden = true agar perilaku asli Vela tetap berjalan', () => {
    const target = computeMainPaneScaleTarget({
      bars: [{ high: 53000, low: 41000 }],
      i0: 0,
      i1: 0,
      vr: { from: 0, to: 0 },
      masterModels: [],
      allModels: [],
      candlesHidden: true,
      scalePriceOnly: true,
    });
    assert.equal(target, null);
  });

  it('5. ChartSessionController: default ON, toggle saat manual drag mengaktifkan Auto, dan status bertahan melewati fitChart()', () => {
    const harness = createFakeVelaCellForPriceScale();
    const persistReasons: string[] = [];
    const controller = new ChartSessionController({
      onPersistableStateChange: (r) => persistReasons.push(r),
    });
    controller.attach(createMockChartContainer(), { workspaceFactory: () => harness.ws });

    // Default ON -> computeScales tidak tercemar 0..85000
    assert.equal(controller.isScalePriceOnlyEnabled(), DEFAULT_SCALE_PRICE_ONLY);
    assert.equal(controller.isScalePriceOnlyEnabled(), true);
    harness.nativeRenderer.computeScales();
    assert.equal(harness.pricePane.scale.min, 39500);
    assert.equal(harness.pricePane.scale.max, 54500);

    // Toggle OFF -> Smart Clamp aktif (54500 ikut masuk, 0 & 85000 dibuang)
    const afterOff = controller.toggleScalePriceOnly();
    assert.equal(afterOff, false);
    assert.ok(persistReasons.includes('priceScale'));
    assert.ok(harness.pricePane.scale.min > 38000);
    assert.ok(harness.pricePane.scale.max > 54500 && harness.pricePane.scale.max < 60000);

    // Simulasi user manual drag sumbu kanan saat OFF
    harness.pricePane.manualScale = { min: 42000, max: 48000 };
    harness.pricePane.scale = { min: 42000, max: 48000 };

    // Menyalakan Scale Price Only (ON) otomatis mengaktifkan Auto (manualScale = null) & snap proporsional
    const afterOn = controller.toggleScalePriceOnly();
    assert.equal(afterOn, true);
    assert.equal(harness.pricePane.manualScale, null);
    assert.equal(harness.pricePane.scale.min, 39500);
    assert.equal(harness.pricePane.scale.max, 54500);

    // fitChart() (Alt+Z / F) tidak mereset status Scale Price Only
    controller.setScalePriceOnly(false);
    controller.fitChart();
    assert.equal(controller.isScalePriceOnlyEnabled(), false);
  });

  it('6. Persistensi priceScaleState menyimpan dan memulihkan scalePriceOnly tanpa menimpa manualScale tersimpan', () => {
    const harness = createFakeVelaCellForPriceScale();
    const controller = new ChartSessionController();
    controller.attach(createMockChartContainer(), { workspaceFactory: () => harness.ws });

    controller.setScalePriceOnly(false);
    const saved = controller.getPriceScaleState();
    assert.equal(saved.scalePriceOnly, false);

    // Restore ke controller dengan workspace yang menyimpan auto: false + manualScale + scalePriceOnly: true
    const ok = controller.applyPriceScaleState({
      mode: 'price',
      log: false,
      invert: false,
      auto: false,
      manualScale: { min: 43000, max: 47000 },
      scalePriceOnly: true,
    });
    assert.equal(ok, true);
    assert.equal(controller.isScalePriceOnlyEnabled(), true);
    assert.deepEqual(harness.pricePane.manualScale, { min: 43000, max: 47000 });
  });

  it('7. Tombol P disisipkan ke AxisScaleButtons di sebelah A & L, tampil hanya saat hover main price pane', () => {
    const harness = createFakeVelaCellForPriceScale();
    let active = true;

    attachMainPanePriceScalePolicy(harness.cell, {
      getScalePriceOnly: () => active,
      onToggleScalePriceOnly: () => {
        active = !active;
      },
      tooltipText: 'Skala Harga Saja (Alt+P)',
    });

    const pBtn = harness.axisScaleButtons.__trawanganPriceOnlyBtn;
    assert.ok(pBtn, 'Tombol P harus tersisip');
    assert.equal(harness.cluster.children[0], pBtn, 'Urutan tombol harus P, A, L');
    assert.equal(harness.cluster.children[1], harness.axisScaleButtons.autoBtn);
    assert.equal(harness.cluster.children[2], harness.axisScaleButtons.logBtn);

    // Hover di main price pane -> tampil & aktif
    harness.axisScaleButtons.hoverPaneId = 'price';
    harness.axisScaleButtons.sync();
    assert.equal(pBtn.style.display, 'inline-flex');
    assert.equal(pBtn.classList.contains('vela-axis-on'), true);

    // Klik tombol P -> status ter-toggle
    pBtn.click();
    assert.equal(active, false);
    assert.equal(pBtn.classList.contains('vela-axis-on'), false);

    // Hover di sub-pane -> tombol P disembunyikan
    harness.axisScaleButtons.hoverPaneId = 'pane-stoch';
    harness.axisScaleButtons.sync();
    assert.equal(pBtn.style.display, 'none');
  });

  it('8. Shortcut Alt+P terdaftar di commandDispatcher dan memicu handler toggle-scale-price-only', () => {
    let toggled = 0;
    const unbind = commandDispatcher.bindHandler('toggle-scale-price-only', () => {
      toggled++;
    });
    try {
      const cmd = commandDispatcher.getCommands().find((c) => c.id === 'toggle-scale-price-only');
      assert.ok(cmd);
      assert.deepEqual(cmd.keys, ['Alt', 'P']);

      const handled = commandDispatcher.dispatch({
        key: 'p',
        code: 'KeyP',
        altKey: true,
        shiftKey: false,
        ctrlKey: false,
        metaKey: false,
        target: null,
        preventDefault: () => {},
        stopPropagation: () => {},
      } as any);

      assert.equal(handled, true);
      assert.equal(toggled, 1);
    } finally {
      unbind();
    }
  });

  it('9. Frame awal dengan animator.active = true tetap langsung snap pricePane.scale ke rentang bersih (wasInitialized)', () => {
    const harness = createFakeVelaCellForPriceScale();
    harness.nativeRenderer.animator.active = true;
    harness.pricePane.initialized = false;

    attachMainPanePriceScalePolicy(harness.cell, {
      getScalePriceOnly: () => true,
      onToggleScalePriceOnly: () => {},
    });

    harness.nativeRenderer.computeScales();
    assert.equal(harness.pricePane.scale.min, 39500);
    assert.equal(harness.pricePane.scale.max, 54500);
  });

  it('10. Memuat workspace lama tanpa priceScaleState mereset scalePriceOnly kembali ke default ON (true)', async () => {
    const harness = createFakeVelaCellForPriceScale();
    const controller = new ChartSessionController();
    controller.attach(createMockChartContainer(), { workspaceFactory: () => harness.ws });

    // User mematikan Scale Price Only pada sesi sebelumnya
    controller.setScalePriceOnly(false);
    assert.equal(controller.isScalePriceOnlyEnabled(), false);

    // Muat workspace lama yang tidak memiliki priceScaleState
    await controller.applyWorkspaceSnapshot({
      symbol: 'BTCUSDT',
      timeframe: '15m',
      layout: '1',
      indicators: [],
    });

    assert.equal(
      controller.isScalePriceOnlyEnabled(),
      true,
      'scalePriceOnly harus kembali default ON (true) saat workspace tidak menyimpan priceScaleState'
    );
  });

  it('11. Tooltip dan aria-label tombol P mengikuti lokalisasi 3 bahasa Arekan (jv/id/en)', () => {
    const prevLang = getAppLanguage();
    try {
      const harness = createFakeVelaCellForPriceScale();
      const controller = new ChartSessionController();
      controller.attach(createMockChartContainer(), { workspaceFactory: () => harness.ws });

      const pBtn = harness.axisScaleButtons.__trawanganPriceOnlyBtn;
      assert.ok(pBtn);

      setAppLanguage('jv');
      harness.axisScaleButtons.sync();
      assert.equal(pBtn.getAttribute('aria-label'), 'Skala Rega Wae (Alt+P)');

      setAppLanguage('id');
      harness.axisScaleButtons.sync();
      assert.equal(pBtn.getAttribute('aria-label'), 'Skala Harga Saja (Alt+P)');

      setAppLanguage('en');
      harness.axisScaleButtons.sync();
      assert.equal(pBtn.getAttribute('aria-label'), 'Scale Price Only (Alt+P)');
    } finally {
      setAppLanguage(prevLang);
    }
  });
});
