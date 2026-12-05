/**
 * chartPriceScalePolicy.ts
 *
 * Kebijakan skala harga (Y-axis) khusus untuk main price pane candlestick.
 *
 * Masalah:
 * Pada @luxalgo/vela, `computeScales()` selalu menggabungkan seluruh plot indikator
 * overlay, `force_overlay`, `priceLines`, serta objek gambar Pine (box, line, label,
 * polyline, linefill) ke dalam rentang Y-axis main price pane. Jika satu indikator
 * menghasilkan angka nyasar (mis. 0.00 atau level historis jauh di 85,000), candlestick
 * menjadi tertekan gepeng dan sulit dibaca.
 *
 * Solusi:
 * 1. Mode **Scale Price Only** (default aktif): autoscale main price pane hanya
 *    menghitung rentang high/low candlestick yang sedang terlihat.
 * 2. Mode Normal + **Smart Clamp** (saat Scale Price Only dimatikan): indikator tetap
 *    ikut dihitung ke skala Y-axis, namun nilai <= 0 (untuk aset harga positif) dan
 *    nilai outlier di luar ~2x rentang high-low candlestick terlihat otomatis disaring
 *    per titik dan per objek sebelum digabung.
 * 3. Tombol ringkas `P` disisipkan ke `AxisScaleButtons` di sebelah `A` dan `L`
 *    (muncul saat kursor hover di sumbu kanan main price pane).
 */

import { trInstant } from '../i18n';

export const DEFAULT_SCALE_PRICE_ONLY = true;
export const DEFAULT_SMART_CLAMP_MULTIPLIER = 2;

export interface VisiblePriceBounds {
  min: number;
  max: number;
}

export interface SmartClampBounds {
  minAllowed: number;
  maxAllowed: number;
  positiveOnly: boolean;
}

export interface ScaleMargins {
  top: number;
  bottom: number;
}

export interface ComputeMainPaneScaleParams {
  bars: Array<{ high?: number; low?: number; close?: number }>;
  i0: number;
  i1: number;
  vr: { from: number; to: number };
  masterModels: any[];
  allModels: any[];
  candlesHidden?: boolean;
  scalePriceOnly: boolean;
  log?: boolean;
  margins?: ScaleMargins;
  offsetOf?: (modelId: string) => number;
  timeToLogical?: (ms: number) => number;
  barAt?: (logical: number) => { high: number; low: number } | null;
  smartClampMultiplier?: number;
}

export interface MainPanePriceScalePolicyCallbacks {
  getScalePriceOnly: () => boolean;
  onToggleScalePriceOnly: () => void;
  getTooltipText?: () => string;
  tooltipText?: string;
}

const DEFAULT_MARGINS: ScaleMargins = { top: 10, bottom: 10 };

/**
 * Menghitung batas harga minimum dan maksimum dari candlestick yang terlihat pada rentang indeks [i0, i1].
 */
export function computeVisibleCandleBounds(
  bars: Array<{ high?: number; low?: number }>,
  i0: number,
  i1: number
): VisiblePriceBounds | null {
  if (!Array.isArray(bars) || bars.length === 0) return null;
  const start = Math.max(0, Math.floor(i0));
  const end = Math.min(bars.length - 1, Math.ceil(i1));
  if (end < start) return null;

  let min = Infinity;
  let max = -Infinity;
  for (let i = start; i <= end; i += 1) {
    const b = bars[i];
    if (!b) continue;
    if (typeof b.low === 'number' && Number.isFinite(b.low) && b.low < min) min = b.low;
    if (typeof b.high === 'number' && Number.isFinite(b.high) && b.high > max) max = b.high;
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return null;
  return { min, max };
}

/**
 * Menghitung batas toleransi wajar (Smart Clamp) di sekitar rentang candlestick terlihat.
 */
export function computeSmartClampBounds(
  candleBounds: VisiblePriceBounds,
  multiplier: number = DEFAULT_SMART_CLAMP_MULTIPLIER
): SmartClampBounds {
  const positiveOnly = candleBounds.min > 0;
  const rawSpan = candleBounds.max - candleBounds.min;
  const span = Math.max(rawSpan, Math.abs(candleBounds.max) * 0.01, 1e-9);
  const pad = span * Math.max(0.25, multiplier);
  const rawMin = candleBounds.min - pad;
  return {
    minAllowed: positiveOnly ? Math.max(Number.MIN_VALUE, rawMin) : rawMin,
    maxAllowed: candleBounds.max + pad,
    positiveOnly,
  };
}

/**
 * Memeriksa apakah suatu nilai harga valid dan berada di dalam batas Smart Clamp.
 */
export function isPriceWithinSmartBounds(v: unknown, bounds: SmartClampBounds): v is number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return false;
  if (bounds.positiveOnly && v <= 0) return false;
  return v >= bounds.minAllowed && v <= bounds.maxAllowed;
}

/**
 * Menerapkan margin atas/bawah serta proyeksi logaritmik identik dengan `computePaneScale` milik Vela.
 */
export function applyScaleMargins(
  min: number,
  max: number,
  margins: ScaleMargins = DEFAULT_MARGINS,
  log: boolean = false
): { min: number; max: number; log?: boolean } {
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    return { min: 0, max: 1 };
  }
  if (max - min <= Math.max(Math.abs(min), Math.abs(max)) * 1e-12) {
    const mid = (min + max) / 2;
    const pad = Math.abs(mid) * 0.1 || 1;
    return { min: mid - pad, max: mid + pad, log: log && mid - pad > 0 };
  }
  const topPct = typeof margins?.top === 'number' ? margins.top : DEFAULT_MARGINS.top;
  const bottomPct = typeof margins?.bottom === 'number' ? margins.bottom : DEFAULT_MARGINS.bottom;
  const content = Math.max(0.1, 1 - (topPct + bottomPct) / 100);
  const above = topPct / 100 / content;
  const below = bottomPct / 100 / content;

  if (log && min > 0) {
    const lmin = Math.log(min);
    const lmax = Math.log(max);
    const lspan = lmax - lmin;
    return {
      min: Math.exp(lmin - lspan * below),
      max: Math.exp(lmax + lspan * above),
      log: true,
    };
  }

  const span = max - min;
  return { min: min - span * below, max: max + span * above };
}

function isSeriesInScale(spec: any): boolean {
  if (!spec) return false;
  if (spec.display && typeof spec.display === 'object') {
    return spec.display.pane !== false || spec.display.priceScale !== false;
  }
  return spec.visible !== false;
}

function isLineLikeKind(kind: unknown): boolean {
  return (
    kind === 'line' ||
    kind === 'area' ||
    kind === 'histogram' ||
    kind === 'columns' ||
    kind === 'circles' ||
    kind === 'cross' ||
    kind === 'stepline' ||
    kind === 'stepline_diamond'
  );
}

function logicalXOf(
  xloc: unknown,
  x: number,
  indexOffset: number,
  timeToLogical?: (ms: number) => number
): number {
  if (xloc === 'bar_time' && typeof timeToLogical === 'function') {
    return timeToLogical(x);
  }
  return x + indexOffset;
}

function isSpanVisibleInWindow(
  a: number,
  b: number,
  extend: unknown,
  lo: number,
  hi: number,
  exactOnPoint: boolean = false
): boolean {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  if (exactOnPoint && a === b) return a >= lo && a <= hi;
  const minX = Math.min(a, b);
  const maxX = Math.max(a, b);
  if (extend === 'both') return true;
  if (extend === 'left') return maxX >= lo;
  if (extend === 'right') return minX <= hi;
  return maxX >= lo && minX <= hi;
}

/**
 * Mengumpulkan rentang minimum dan maksimum dari series serta objek gambar indikator yang
 * masih berada di dalam batas aman Smart Clamp.
 */
export function collectClampedIndicatorBounds(params: {
  masterModels: any[];
  allModels: any[];
  i0: number;
  i1: number;
  vr: { from: number; to: number };
  smartBounds: SmartClampBounds;
  offsetOf?: (modelId: string) => number;
  timeToLogical?: (ms: number) => number;
  barAt?: (logical: number) => { high: number; low: number } | null;
}): VisiblePriceBounds | null {
  const {
    masterModels,
    allModels,
    i0,
    i1,
    vr,
    smartBounds,
    offsetOf = () => 0,
    timeToLogical,
    barAt,
  } = params;

  let min = Infinity;
  let max = -Infinity;
  const consider = (v: unknown) => {
    if (isPriceWithinSmartBounds(v, smartBounds)) {
      if (v < min) min = v;
      if (v > max) max = v;
    }
  };

  const considerSeries = (s: any, off: number) => {
    if (!isSeriesInScale(s)) return;
    if (s.kind === 'candle' || s.kind === 'bar') {
      const sBars = Array.isArray(s.bars) ? s.bars : [];
      for (let i = i0; i <= i1; i += 1) {
        const b = sBars[i - off];
        if (b) {
          consider(b.high);
          consider(b.low);
        }
      }
      return;
    }
    if (isLineLikeKind(s.kind) || Array.isArray(s.points)) {
      const pts = Array.isArray(s.points) ? s.points : [];
      for (let i = i0; i <= i1; i += 1) {
        consider(pts[i - off]?.value);
      }
      if (s.style?.base != null) {
        consider(s.style.base);
      }
    }
  };

  const lo = Math.min(vr.from, vr.to);
  const hi = Math.max(vr.from, vr.to);

  const considerModelDrawings = (model: any, wantOverlay: boolean, off: number) => {
    const matchOverlay = (d: any) => Boolean(d?.overlay) === wantOverlay;

    for (const ln of (model?.lines ?? []).filter(matchOverlay)) {
      if (ln.invisible) continue;
      const lx1 = logicalXOf(ln.xloc, ln.x1, off, timeToLogical);
      const lx2 = logicalXOf(ln.xloc, ln.x2, off, timeToLogical);
      if (!isSpanVisibleInWindow(lx1, lx2, ln.extend, lo, hi, true)) continue;
      consider(ln.y1);
      consider(ln.y2);
    }

    for (const bx of (model?.boxes ?? []).filter(matchOverlay)) {
      if (!bx.bgColor && !(bx.borderColor && bx.borderWidth > 0) && !bx.text) continue;
      const lx1 = logicalXOf(bx.xloc, bx.left, off, timeToLogical);
      const lx2 = logicalXOf(bx.xloc, bx.right, off, timeToLogical);
      if (!isSpanVisibleInWindow(lx1, lx2, bx.extend, lo, hi)) continue;
      consider(bx.top);
      consider(bx.bottom);
    }

    for (const lf of (model?.linefills ?? []).filter(matchOverlay)) {
      if (!lf.color || !lf.line1 || !lf.line2) continue;
      const xs = [
        logicalXOf(lf.line1.xloc, lf.line1.x1, off, timeToLogical),
        logicalXOf(lf.line1.xloc, lf.line1.x2, off, timeToLogical),
        logicalXOf(lf.line2.xloc, lf.line2.x1, off, timeToLogical),
        logicalXOf(lf.line2.xloc, lf.line2.x2, off, timeToLogical),
      ];
      const ext = lf.line1.extend !== 'none' || lf.line2.extend !== 'none' ? 'both' : 'none';
      if (!isSpanVisibleInWindow(Math.min(...xs), Math.max(...xs), ext, lo, hi)) continue;
      consider(lf.line1.y1);
      consider(lf.line1.y2);
      consider(lf.line2.y1);
      consider(lf.line2.y2);
    }

    for (const pl of (model?.polylines ?? []).filter(matchOverlay)) {
      if (!Array.isArray(pl.points) || pl.points.length < 2) continue;
      const xs = pl.points.map((p: any) => logicalXOf(p.xloc, p.x, off, timeToLogical));
      if (!isSpanVisibleInWindow(Math.min(...xs), Math.max(...xs), 'none', lo, hi)) continue;
      for (const p of pl.points) consider(p?.price);
    }

    for (const lb of (model?.labels ?? []).filter(matchOverlay)) {
      const lx = logicalXOf(lb.xloc, lb.x, off, timeToLogical);
      if (!isSpanVisibleInWindow(lx, lx, 'none', lo, hi)) continue;
      if (lb.yloc === 'price') {
        consider(lb.y);
      } else if ((lb.yloc === 'abovebar' || lb.yloc === 'belowbar') && typeof barAt === 'function') {
        const bar = barAt(lx);
        if (bar) {
          consider(lb.yloc === 'abovebar' ? bar.high : bar.low);
        }
      }
    }
  };

  for (const model of masterModels) {
    if (!model) continue;
    const off = offsetOf(model.id);
    for (const s of model.series ?? []) {
      if (s?.overlay === true) continue;
      considerSeries(s, off);
    }
    for (const pl of model.priceLines ?? []) {
      consider(pl?.price);
    }
    considerModelDrawings(model, false, off);
  }

  for (const model of allModels) {
    if (!model) continue;
    const off = offsetOf(model.id);
    for (const s of model.series ?? []) {
      if (s?.overlay === true) {
        considerSeries(s, off);
      }
    }
    considerModelDrawings(model, true, off);
  }

  if (!Number.isFinite(min) || !Number.isFinite(max)) return null;
  return { min, max };
}

function evaluateMainPaneScaleTarget(params: ComputeMainPaneScaleParams): {
  target: { min: number; max: number; log?: boolean };
  smartBounds: SmartClampBounds | null;
} | null {
  if (params.candlesHidden) return null;

  const candleBounds = computeVisibleCandleBounds(params.bars, params.i0, params.i1);
  if (!candleBounds) return null;

  const margins = params.margins ?? DEFAULT_MARGINS;
  const log = Boolean(params.log);

  if (params.scalePriceOnly) {
    return {
      target: applyScaleMargins(candleBounds.min, candleBounds.max, margins, log),
      smartBounds: null,
    };
  }

  const smartBounds = computeSmartClampBounds(
    candleBounds,
    params.smartClampMultiplier ?? DEFAULT_SMART_CLAMP_MULTIPLIER
  );
  const clampedInd = collectClampedIndicatorBounds({
    masterModels: params.masterModels,
    allModels: params.allModels,
    i0: params.i0,
    i1: params.i1,
    vr: params.vr,
    smartBounds,
    offsetOf: params.offsetOf,
    timeToLogical: params.timeToLogical,
    barAt: params.barAt,
  });

  const min = clampedInd ? Math.min(candleBounds.min, clampedInd.min) : candleBounds.min;
  const max = clampedInd ? Math.max(candleBounds.max, clampedInd.max) : candleBounds.max;

  return {
    target: applyScaleMargins(min, max, margins, log),
    smartBounds,
  };
}

/**
 * Menghitung `scaleTarget` efektif untuk main price pane berdasarkan kebijakan aktif:
 * - `candlesHidden`: kembalikan `null` agar perilaku fallback Vela tetap berjalan.
 * - `scalePriceOnly === true`: hanya pakai rentang high/low candlestick terlihat.
 * - `scalePriceOnly === false`: gabungkan candlestick dengan indikator yang lolos Smart Clamp.
 */
export function computeMainPaneScaleTarget(
  params: ComputeMainPaneScaleParams
): { min: number; max: number; log?: boolean } | null {
  return evaluateMainPaneScaleTarget(params)?.target ?? null;
}

function defaultPriceOnlyTooltip(): string {
  return trInstant('Skala Rega Wae (Alt+P)', 'Skala Harga Saja (Alt+P)', 'Scale Price Only (Alt+P)');
}

/**
 * Menyisipkan tombol `P` ("Skala Harga Saja") ke `AxisScaleButtons` bawaan Vela
 * tepat di sebelah tombol `A` dan `L` saat pengguna mengarahkan kursor ke sumbu kanan main price pane.
 */
function attachPriceOnlyAxisButton(native: any): void {
  const axisBtns = native?.axisScaleButtons;
  if (!axisBtns || !axisBtns.cluster || axisBtns.__trawanganPriceOnlyBtnAttached) return;

  const cluster: HTMLElement = axisBtns.cluster;
  const getCallbacks = (): MainPanePriceScalePolicyCallbacks | undefined =>
    native.__trawanganPriceScalePolicyCallbacks;
  const resolveTooltip = (): string =>
    getCallbacks()?.getTooltipText?.() || getCallbacks()?.tooltipText || defaultPriceOnlyTooltip();

  const onToggleClick = () => {
    getCallbacks()?.onToggleScalePriceOnly?.();
  };

  let pBtn: HTMLButtonElement;
  const usesVelaButtonFactory = typeof axisBtns.button === 'function';
  if (usesVelaButtonFactory) {
    pBtn = axisBtns.button('P', resolveTooltip(), onToggleClick);
  } else {
    pBtn = document.createElement('button');
    pBtn.type = 'button';
    pBtn.textContent = 'P';
    pBtn.title = resolveTooltip();
    pBtn.setAttribute('aria-label', resolveTooltip());
    pBtn.className = 'vela-axis-btn';
    pBtn.style.width = '18px';
    pBtn.style.height = '18px';
    pBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      onToggleClick();
      axisBtns.sync?.();
    });
  }

  pBtn.setAttribute('data-vela-price-only-btn', 'true');
  pBtn.style.display = 'none';

  const anchor = axisBtns.autoBtn || cluster.firstChild;
  if (anchor) {
    cluster.insertBefore(pBtn, anchor);
  } else {
    cluster.appendChild(pBtn);
  }

  const origSync = typeof axisBtns.sync === 'function' ? axisBtns.sync.bind(axisBtns) : null;
  axisBtns.sync = function () {
    if (origSync) origSync();
    const isPricePane = axisBtns.hoverPaneId === 'price';
    pBtn.style.display = isPricePane ? 'inline-flex' : 'none';
    // Perkecil celah antar tombol menjadi 2px saat 3 tombol tampil agar tetap muat rapi di kolom 63px
    cluster.style.gap = isPricePane ? '2px' : '4px';
    const liveTooltip = resolveTooltip();
    pBtn.setAttribute('aria-label', liveTooltip);
    if (!usesVelaButtonFactory) {
      pBtn.title = liveTooltip;
    }
    const isActive = Boolean(getCallbacks()?.getScalePriceOnly?.());
    pBtn.classList.toggle('vela-axis-on', isActive);
    pBtn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
  };

  axisBtns.__trawanganPriceOnlyBtn = pBtn;
  axisBtns.__trawanganPriceOnlyBtnAttached = true;

  if (axisBtns.hoverPaneId) {
    axisBtns.sync();
  }
}

/**
 * Memasang kebijakan skala harga main price pane (Scale Price Only & Smart Clamp) serta
 * tombol `P` pada sumbu kanan untuk satu sel atau instans chart Vela.
 */
export function attachMainPanePriceScalePolicy(
  cellOrChart: any,
  callbacks: MainPanePriceScalePolicyCallbacks
): void {
  if (!cellOrChart) return;
  const chart = cellOrChart.chart || cellOrChart.inner || cellOrChart;
  const renderer = chart?.renderer;
  const native = renderer?.renderer || renderer;
  if (!native) return;

  // Simpan/perbarui referensi callback terbaru agar pemanggilan ulang tidak menumpuk wrapper
  native.__trawanganPriceScalePolicyCallbacks = callbacks;

  if (!native.__trawanganPriceScaleComputeAttached && typeof native.computeScales === 'function') {
    const origComputeScales = native.computeScales.bind(native);
    native.computeScales = function () {
      const pricePaneBefore =
        native.scene?.panes?.get?.('price') ||
        (typeof native.scene?.orderedPanes === 'function'
          ? native.scene.orderedPanes().find((p: any) => p.kind === 'price' || p.id === 'price')
          : null);
      // Tangkap status initialized SEBELUM origComputeScales() mengisinya agar snap frame awal tidak terlewat
      const wasInitialized = Boolean(pricePaneBefore?.initialized);

      origComputeScales();

      try {
        const cb: MainPanePriceScalePolicyCallbacks | undefined =
          native.__trawanganPriceScalePolicyCallbacks;
        const scene = native.scene;
        const coords = native.coords;
        const bars = native.bars;
        if (!cb || !scene || !coords || !Array.isArray(bars) || bars.length === 0) return;

        const pricePane =
          scene.panes?.get?.('price') ||
          (typeof scene.orderedPanes === 'function'
            ? scene.orderedPanes().find((p: any) => p.kind === 'price' || p.id === 'price')
            : null);
        if (!pricePane || pricePane.manualScale != null) return;

        const vr = coords.visibleLogicalRange?.();
        if (!vr || !Number.isFinite(vr.from) || !Number.isFinite(vr.to)) return;

        const i0 = Math.max(0, Math.floor(vr.from));
        const i1 = Math.min(bars.length - 1, Math.ceil(vr.to));
        if (i1 < i0) return;

        const models: any[] =
          typeof scene.indicatorsForPane === 'function' ? scene.indicatorsForPane(pricePane.id) : [];
        const masterModels = models.filter((m) => m?.ownScale !== true);
        const allModels: any[] = scene.indicators ? Array.from(scene.indicators.values()) : [];
        const isLog = Boolean(scene.logScale);
        const scalePriceOnly = Boolean(cb.getScalePriceOnly());

        const evaluated = evaluateMainPaneScaleTarget({
          bars,
          i0,
          i1,
          vr,
          masterModels,
          allModels,
          candlesHidden: Boolean(scene.candlesHidden),
          scalePriceOnly,
          log: isLog,
          margins: scene.style?.margins,
          offsetOf: (id: string) => (typeof scene.offsetOf === 'function' ? scene.offsetOf(id) : 0),
          timeToLogical: (ms: number) =>
            typeof coords.timeToLogical === 'function' ? coords.timeToLogical(ms) : NaN,
          barAt: (logical: number) => {
            const b = bars[Math.round(logical)];
            return b ? { high: b.high, low: b.low } : null;
          },
        });

        if (!evaluated) return;

        pricePane.scaleTarget = evaluated.target;

        // Pada mode normal (Smart Clamp), tetap pertahankan jarak marka strategi jika masih berada di batas wajar
        if (
          !scalePriceOnly &&
          evaluated.smartBounds &&
          scene.tradeMarkers?.visible &&
          pricePane.bounds?.height > 0 &&
          typeof native.tradesScaleHints === 'function'
        ) {
          const th = native.tradesScaleHints(vr);
          if (
            th &&
            isPriceWithinSmartBounds(th.min, evaluated.smartBounds) &&
            isPriceWithinSmartBounds(th.max, evaluated.smartBounds)
          ) {
            pricePane.scaleTarget = {
              ...evaluated.target,
              min: Math.min(evaluated.target.min, th.min),
              max: Math.max(evaluated.target.max, th.max),
            };
          }
        }

        if (!native.animator?.active || !wasInitialized) {
          pricePane.scale = { ...pricePane.scaleTarget };
          pricePane.initialized = true;
        }
      } catch (err) {
        console.warn('[PriceScalePolicy] Gagal mengevaluasi kebijakan skala main pane:', err);
      }
    };
    native.__trawanganPriceScaleComputeAttached = true;
  }

  if (native.axisScaleButtons) {
    attachPriceOnlyAxisButton(native);
  } else if (typeof native.mount === 'function' && !native.__trawanganPriceOnlyMountIntercepted) {
    const origMount = native.mount.bind(native);
    native.mount = function (mountContainer: any) {
      const res = origMount(mountContainer);
      try {
        attachPriceOnlyAxisButton(native);
      } catch (_) {}
      return res;
    };
    native.__trawanganPriceOnlyMountIntercepted = true;
  }
}
