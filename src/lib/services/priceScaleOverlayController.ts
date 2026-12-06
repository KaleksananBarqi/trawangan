import type { PriceAlert, ActiveIndicatorInfo } from '../types/market';
import {
  extractDrawingPriceBadges,
  extractIndicatorPriceBadges,
  formatPriceLabel,
  formatPriceWithQuoteSymbol,
  type PriceScaleBadge
} from './priceScaleLabelService';
import { isSameInstrument, resolveInstrumentIdentity } from './instrumentIdentity';
import { resolveMacroIndexDescriptor } from './macroIndexCatalog';

export interface PlotMetrics {
  offsetLeft: number;
  offsetTop: number;
  plotWidth: number;
  plotHeight: number;
  timeAxisHeight: number;
}

export interface OverlayPositionsSnapshot {
  tick: number;
  alertYPositions: Record<string, number | null>;
  drawingBadgeYPositions: Record<string, number | null>;
  indicatorBadgeYPositions: Record<string, number | null>;
  drawingPriceBadges: PriceScaleBadge[];
  indicatorPriceBadges: PriceScaleBadge[];
}

type OverlaySubscriber = (snapshot: OverlayPositionsSnapshot) => void;

interface PlotProjectionContext {
  coords: any;
  scale: any;
  bounds: any;
  top: number;
  height: number;
  plotOffset: number;
}

function areYMapsEqual(
  a: Record<string, number | null>,
  b: Record<string, number | null>
): boolean {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!Object.prototype.hasOwnProperty.call(b, key) || a[key] !== b[key]) {
      return false;
    }
  }
  return true;
}

function areBadgeArraysEqual(a: PriceScaleBadge[], b: PriceScaleBadge[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const ba = a[i];
    const bb = b[i];
    if (
      ba.id !== bb.id ||
      ba.price !== bb.price ||
      ba.label !== bb.label ||
      ba.color !== bb.color ||
      ba.bgColor !== bb.bgColor ||
      ba.kind !== bb.kind ||
      ba.title !== bb.title
    ) {
      return false;
    }
  }
  return true;
}

/**
 * PriceScaleOverlayController - Deep Module untuk Penyelarasan Posisi Badge & Alert
 * Mengenkapsulasi kalkulasi matematis harga-ke-koordinat-pixel (Price-to-Y math),
 * pelacakan mutasi live pointer dragging, serta penjadwalan loop 60 FPS requestAnimationFrame.
 */
export class PriceScaleOverlayController {
  private chartContainer: HTMLElement | null = null;
  private workspace: any = null;

  private alerts: PriceAlert[] = [];
  private activeSymbol = '';
  private activeProviderId = 'binance';

  private activeDrawings: any[] = [];
  private showDrawingLabels = true;
  private activeIndicators: ActiveIndicatorInfo[] = [];
  private showIndicatorLabels = true;

  private alertYPositions: Record<string, number | null> = {};
  private drawingBadgeYPositions: Record<string, number | null> = {};
  private indicatorBadgeYPositions: Record<string, number | null> = {};
  private drawingPriceBadges: PriceScaleBadge[] = [];
  private indicatorPriceBadges: PriceScaleBadge[] = [];

  private rafId: number | null = null;
  private continuousSyncTimer: any = null;
  private continuousSyncUntil = 0;
  private liveSyncActive = false;
  private drawingsDirty = false;
  private indicatorsDirty = false;
  private lastExtractedDrawingQuote = '';
  private lastExtractedIndicatorQuote = '';
  private lastTimeViewportSignature = '';
  private tick = 0;
  private subscribers = new Set<OverlaySubscriber>();

  /**
   * Mengaitkan elemen container chart dan objek workspace Vela
   */
  attachChart(container: HTMLElement | null, workspace: any): () => void {
    this.chartContainer = container;
    this.workspace = workspace;
    this.drawingsDirty = true;
    this.indicatorsDirty = true;

    // Pasang listener event workspace/chart jika tersedia
    const cleanupEvents = this.wireWorkspaceEvents(workspace);
    this.scheduleUpdate();

    return () => {
      cleanupEvents?.();
      if (this.chartContainer === container) {
        this.chartContainer = null;
      }
      if (this.workspace === workspace) {
        this.workspace = null;
      }
      if (this.rafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      if (this.continuousSyncTimer !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(this.continuousSyncTimer);
        this.continuousSyncTimer = null;
      }
      this.continuousSyncUntil = 0;
      this.liveSyncActive = false;
    };
  }

  /**
   * Daftarkan pendengar event viewport & drawing pada workspace Vela untuk menjaga
   * koordinat overlay selalu tersinkronisasi 1:1 dengan sumbu harga kanvas
   */
  private wireWorkspaceEvents(workspace: any): (() => void) | null {
    if (!workspace) return null;
    const cleanups: Array<() => void> = [];

    const onMotion = () => {
      this.scheduleContinuousSync(150);
    };

    // Event bar tick hanya perlu menyegarkan badge indikator 1x pada frame berikutnya
    // tanpa menyalakan continuous 150ms rAF easing loop secara permanen.
    const onBar = () => {
      this.indicatorsDirty = true;
      this.scheduleUpdate();
    };

    try {
      if (typeof workspace.events?.on === 'function') {
        const u1 = workspace.events.on('viewport:changed', onMotion);
        const u2 = workspace.events.on('drawing:created', onMotion);
        const u3 = workspace.events.on('drawing:edited', onMotion);
        const u4 = workspace.events.on('cell:active', onMotion);
        const u5 = workspace.events.on('layout:changed', onMotion);
        if (typeof u1 === 'function') cleanups.push(u1);
        if (typeof u2 === 'function') cleanups.push(u2);
        if (typeof u3 === 'function') cleanups.push(u3);
        if (typeof u4 === 'function') cleanups.push(u4);
        if (typeof u5 === 'function') cleanups.push(u5);
      }

      const activeChart = workspace.active?.chart;
      if (activeChart && typeof activeChart.on === 'function') {
        const subscribeChartEvent = (eventName: string, handler: () => void) => {
          const unsub = activeChart.on(eventName, handler);
          if (typeof unsub === 'function') {
            cleanups.push(unsub);
          } else if (typeof activeChart.off === 'function') {
            cleanups.push(() => activeChart.off(eventName, handler));
          }
        };
        subscribeChartEvent('viewport:changed', onMotion);
        subscribeChartEvent('bar', onBar);
        subscribeChartEvent('history:complete', onBar);
        subscribeChartEvent('data', onBar);
        subscribeChartEvent('indicator:inputs', onBar);
        subscribeChartEvent('pane:changed', onMotion);
      }
    } catch (_) {}

    return () => {
      for (const fn of cleanups) {
        try { fn(); } catch (_) {}
      }
    };
  }

  /**
   * Mengambil quote currency dari simbol aktif
   */
  private getQuoteCurrency(): string {
    const s = (this.activeSymbol || '').trim();
    const macroDesc = resolveMacroIndexDescriptor(s.toUpperCase());
    if (macroDesc) {
      return macroDesc.quoteUnit === '%' ? '%' : 'USD';
    }
    const ident = resolveInstrumentIdentity(s, {
      activeVenue: this.activeProviderId || undefined,
    });
    return ident.quote || 'USDT';
  }

  /**
   * Format harga dengan mikro-presisi kripto yang tepat dan lokalisasi mata uang
   */
  formatPrice(p: number | null, quoteCurrency?: string): string {
    if (p === null || p === undefined || isNaN(p)) return '--';
    const quote = quoteCurrency || this.getQuoteCurrency();
    return formatPriceLabel(p, quote, this.activeSymbol);
  }

  formatPriceWithQuote(p: number | null, quoteCurrency?: string): string {
    if (p === null || p === undefined || isNaN(p)) return '--';
    const quote = quoteCurrency || this.getQuoteCurrency();
    return formatPriceWithQuoteSymbol(p, quote, this.activeSymbol);
  }

  /**
   * Mengambil elemen plot kanvas utama tempat garis harga digambar untuk menghitung
   * offset vertikal relatif terhadap chartContainer
   */
  private getPlotElement(activeChart: any): HTMLElement | null {
    const renderer = activeChart?.renderer?.renderer || activeChart?.renderer;
    return (
      renderer?.plot ||
      renderer?.dataCanvas ||
      renderer?.chromeCanvas ||
      renderer?.wrapper ||
      this.workspace?.active?.host ||
      null
    );
  }

  /**
   * Menghitung offset vertikal (top offset) antara kanvas plot Vela dan container overlay (.chart-wrapper)
   */
  private getPlotVerticalOffset(activeChart: any): number {
    if (!this.chartContainer) return 0;
    try {
      const plotEl = this.getPlotElement(activeChart);
      if (
        plotEl &&
        typeof plotEl.getBoundingClientRect === 'function' &&
        typeof this.chartContainer.getBoundingClientRect === 'function'
      ) {
        const plotRect = plotEl.getBoundingClientRect();
        const containerRect = this.chartContainer.getBoundingClientRect();
        if (plotRect && containerRect) {
          return plotRect.top - containerRect.top;
        }
      }
    } catch (_) {}
    return 0;
  }

  /**
   * Resolusi harga pane secara robust dari Vela scene atau renderer fallback
   */
  private getPricePane(activeChart: any, renderer: any): any {
    if (!activeChart && !renderer) return null;
    return (
      renderer?.scene?.panes?.get?.('price') ||
      renderer?.scene?.panes?.get?.('PRICE') ||
      renderer?.scene?.orderedPanes?.()?.find?.((p: any) => p.kind === 'price') ||
      renderer?.pricePane ||
      (renderer?.panes && renderer.panes[0]) ||
      (renderer?.paneNodeAtY ? renderer.paneNodeAtY(50) : null) ||
      null
    );
  }

  /**
   * Helper internal untuk mendapatkan instans Coords dari Vela Chart Renderer
   */
  private getChartCoords(chart: any): any {
    if (!chart) return null;
    return (
      chart.renderer?.renderer?.coords ||
      chart.renderer?.coords ||
      chart.coords ||
      null
    );
  }

  /**
   * Membangun konteks proyeksi plot satu kali per frame agar pembacaan layout DOM
   * (`getBoundingClientRect`) tidak diulang-ulang pada setiap item overlay.
   */
  private buildProjectionContext(): PlotProjectionContext | null {
    if (!this.workspace || !this.workspace.active) return null;
    try {
      const activeChart = this.workspace.active.chart as any;
      if (!activeChart) return null;

      const coords = this.getChartCoords(activeChart);
      if (!coords || typeof coords.priceToY !== 'function') return null;

      const renderer = activeChart?.renderer?.renderer || activeChart?.renderer;
      const pane = this.getPricePane(activeChart, renderer);
      const scale = pane?.scale || activeChart.scale;
      const bounds = pane?.bounds || activeChart.bounds;
      const top = bounds?.top ?? 0;
      const height = bounds?.height ?? 9999;
      const plotOffset = this.getPlotVerticalOffset(activeChart);

      return { coords, scale, bounds, top, height, plotOffset };
    } catch (_) {
      return null;
    }
  }

  private projectPriceToY(targetPrice: number, ctx: PlotProjectionContext | null): number | null {
    if (!ctx) return null;
    try {
      const rawY = ctx.coords.priceToY(targetPrice, ctx.scale, ctx.bounds);
      if (typeof rawY === 'number' && !isNaN(rawY)) {
        if (rawY < ctx.top - 24 || rawY > ctx.top + ctx.height + 24) {
          return null;
        }
        return Math.round(rawY + ctx.plotOffset);
      }
    } catch (_) {}
    return null;
  }

  /**
   * Hitung koordinat pixel Y presisi untuk harga target pada grafik
   */
  getPriceY(targetPrice: number): number | null {
    return this.projectPriceToY(targetPrice, this.buildProjectionContext());
  }

  /**
   * Hitung koordinat pixel X untuk timestamp tertentu
   */
  getTimeX(targetTime: number): number | null {
    if (!this.workspace || !this.workspace.active) return null;
    try {
      const activeChart = this.workspace.active.chart as any;
      if (!activeChart) return null;

      const coords = this.getChartCoords(activeChart);
      const renderer =
        activeChart?.renderer?.renderer || activeChart?.renderer;
      const pane = this.getPricePane(activeChart, renderer);

      if (coords && typeof coords.timeToX === 'function') {
        const scale = activeChart.timeScale || activeChart.scale;
        const bounds = pane?.bounds || activeChart.bounds;
        const x = coords.timeToX(targetTime, scale, bounds);
        if (typeof x === 'number' && Number.isFinite(x)) {
          return Math.round(x);
        }
      }
    } catch (_) {}
    return null;
  }

  /**
   * Mengembalikan dimensi kontainer sel chart aktif saat ini secara read-only.
   * Pada mode Multi-Chart Grid, memprioritaskan dimensi elemen plot sel aktif
   * agar rasio sumbu dan skala cocok 1:1 dengan tangkapan kanvas sel aktif.
   */
  getContainerSize(): { width: number; height: number } | null {
    if (!this.chartContainer) return null;
    try {
      const activeChart = this.workspace?.active?.chart as any;
      const plotEl = activeChart ? this.getPlotElement(activeChart) : null;
      if (plotEl && typeof plotEl.getBoundingClientRect === 'function') {
        const rect = plotEl.getBoundingClientRect();
        if (rect && rect.width > 0 && rect.height > 0) {
          return {
            width: Math.round(rect.width),
            height: Math.round(rect.height)
          };
        }
      }
    } catch (_) {}
    return {
      width: this.chartContainer.clientWidth || 0,
      height: this.chartContainer.clientHeight || 0
    };
  }

  /**
   * Mengambil geometri area plot aktif (tanpa sumbu harga kanan & tanpa sumbu waktu bawah)
   * relatif terhadap container overlay (.chart-wrapper).
   */
  getPlotMetrics(): PlotMetrics | null {
    if (!this.chartContainer || !this.workspace || !this.workspace.active) {
      return null;
    }
    try {
      const activeChart = this.workspace.active.chart as any;
      if (!activeChart) return null;

      const plotEl = this.getPlotElement(activeChart) || this.chartContainer;
      if (
        !plotEl ||
        typeof plotEl.getBoundingClientRect !== 'function' ||
        typeof this.chartContainer.getBoundingClientRect !== 'function'
      ) {
        return null;
      }

      const plotRect = plotEl.getBoundingClientRect();
      const containerRect = this.chartContainer.getBoundingClientRect();
      if (!plotRect || !containerRect || plotRect.width <= 0 || plotRect.height <= 0) {
        return null;
      }

      const coords = this.getChartCoords(activeChart);
      const renderer = activeChart?.renderer?.renderer || activeChart?.renderer;
      const pane = this.getPricePane(activeChart, renderer);

      const offsetLeft = Math.round(plotRect.left - containerRect.left);
      const offsetTop = Math.round(plotRect.top - containerRect.top);

      // Lebar area data (tidak termasuk sumbu harga kanan)
      const rawPlotWidth =
        (typeof coords?.width === 'number' && coords.width > 0 ? coords.width : null) ??
        (typeof coords?.widthPx === 'number' && coords.widthPx > 0 ? coords.widthPx : null) ??
        (typeof pane?.bounds?.width === 'number' && pane.bounds.width > 0 ? pane.bounds.width : null) ??
        Math.max(0, plotRect.width - 64);

      // Tinggi area seluruh pane di atas sumbu waktu
      let maxPaneBottom = 0;
      const orderedPanes = renderer?.scene?.orderedPanes?.();
      if (Array.isArray(orderedPanes) && orderedPanes.length > 0) {
        for (const p of orderedPanes) {
          const b = p?.bounds;
          if (b && typeof b.top === 'number' && typeof b.height === 'number') {
            maxPaneBottom = Math.max(maxPaneBottom, b.top + b.height);
          }
        }
      } else if (pane?.bounds && typeof pane.bounds.top === 'number' && typeof pane.bounds.height === 'number') {
        maxPaneBottom = pane.bounds.top + pane.bounds.height;
      }

      const plotHeight =
        maxPaneBottom > 0 && maxPaneBottom <= plotRect.height
          ? Math.round(maxPaneBottom)
          : Math.max(0, Math.round(plotRect.height - 26));
      const timeAxisHeight = Math.max(0, Math.round(plotRect.height - plotHeight));

      return {
        offsetLeft,
        offsetTop,
        plotWidth: Math.min(Math.round(rawPlotWidth), Math.round(plotRect.width)),
        plotHeight,
        timeAxisHeight
      };
    } catch (_) {
      return null;
    }
  }

  /**
   * Hitung harga tepat dari koordinat pixel Y mouse
   */
  getPriceFromClientY(clientY: number): number | null {
    if (!this.chartContainer || !this.workspace || !this.workspace.active) {
      return null;
    }
    try {
      const activeChart = this.workspace.active.chart as any;
      const plotEl = this.getPlotElement(activeChart) || this.chartContainer;
      const rect = plotEl.getBoundingClientRect();
      const localY = clientY - rect.top;

      const coords = this.getChartCoords(activeChart);
      const renderer =
        activeChart?.renderer?.renderer || activeChart?.renderer;
      const pane =
        this.getPricePane(activeChart, renderer) ||
        (renderer?.paneNodeAtY ? renderer.paneNodeAtY(localY) : null);

      if (coords && typeof coords.yToPrice === 'function' && pane) {
        const scale = pane.scale || activeChart.scale;
        const bounds = pane.bounds || activeChart.bounds;
        if (scale && bounds) {
          const p = coords.yToPrice(localY, scale, bounds);
          if (typeof p === 'number' && !isNaN(p) && p > 0) {
            return p;
          }
        }
      }
    } catch (err) {
      console.warn('Gagal menghitung harga dari koordinat Y:', err);
    }
    return null;
  }

  /**
   * Perbarui daftar alerts dan simbol aktif
   */
  updateAlerts(alerts: PriceAlert[], activeSymbol: string, activeProviderId?: string): void {
    const nextProv = activeProviderId || this.activeProviderId || 'binance';
    const sameInputs =
      this.alerts === alerts &&
      this.activeSymbol === activeSymbol &&
      this.activeProviderId === nextProv;
    const prevMap = this.alertYPositions;
    this.alerts = alerts;
    this.activeSymbol = activeSymbol;
    this.activeProviderId = nextProv;
    this.recomputeAlertPositions();
    if (sameInputs && areYMapsEqual(prevMap, this.alertYPositions)) {
      return;
    }
    this.notify();
  }

  /**
   * Perbarui koleksi objek gambar aktif
   */
  updateDrawings(drawings: any[], showPriceLabels = true): void {
    this.activeDrawings = drawings;
    this.showDrawingLabels = showPriceLabels;
    this.drawingsDirty = true;
    this.scheduleUpdate();
  }

  /**
   * Perbarui daftar indikator aktif
   */
  updateIndicators(indicators: ActiveIndicatorInfo[], showPriceLabels = true): void {
    this.activeIndicators = indicators;
    this.showIndicatorLabels = showPriceLabels;
    this.indicatorsDirty = true;
    this.scheduleUpdate();
  }

  /**
   * Menyalakan sinkronisasi rAF penuh selama interaksi drag/pan berlangsung agar garis overlay
   * terkunci 1:1 (60/120 FPS) dengan pergerakan kanvas tanpa pernah tertinggal.
   */
  startLiveSync(): void {
    this.liveSyncActive = true;
    this.ensureSyncLoopRunning();
  }

  /**
   * Menghentikan sinkronisasi drag aktif dan meneruskan ekor rAF untuk menangkap inertia/auto-scale.
   */
  stopLiveSync(tailDurationMs = 280): void {
    this.liveSyncActive = false;
    this.scheduleContinuousSync(tailDurationMs);
  }

  /**
   * Jadwalkan sinkronisasi berkelanjutan selama durasi ms tertentu (misal saat auto-scale/pan/zoom easing berjalan).
   * Jika loop rAF sudah berjalan, cukup perpanjang deadline tanpa membatalkan frame yang sedang antre.
   */
  scheduleContinuousSync(durationMs = 200): void {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.continuousSyncUntil = Math.max(this.continuousSyncUntil, now + durationMs);
    this.ensureSyncLoopRunning();
  }

  private ensureSyncLoopRunning(): void {
    if (typeof requestAnimationFrame !== 'function') {
      this.scheduleUpdate();
      return;
    }
    if (this.continuousSyncTimer !== null) {
      return;
    }

    const loop = () => {
      if (this.computeAllPositions()) {
        this.notify();
      }
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (this.liveSyncActive || now < this.continuousSyncUntil) {
        this.continuousSyncTimer = requestAnimationFrame(loop);
      } else {
        this.continuousSyncTimer = null;
      }
    };

    this.continuousSyncTimer = requestAnimationFrame(loop);
  }

  /**
   * Jadwalkan komputasi ulang posisi Y pada animation frame berikutnya (60 FPS sync)
   */
  scheduleUpdate(): void {
    if (this.rafId !== null) return;
    if (typeof requestAnimationFrame !== 'function') {
      if (this.computeAllPositions()) {
        this.notify();
      }
      return;
    }

    this.rafId = requestAnimationFrame(() => {
      this.rafId = null;
      if (this.computeAllPositions()) {
        this.notify();
      }
    });
  }

  /**
   * Komputasi posisi seluruh badge dan alert dalam satu pass konteks proyeksi.
   * Mengembalikan `true` hanya apabila ada perubahan posisi atau daftar badge dibanding frame sebelumnya.
   */
  private computeAllPositions(): boolean {
    const quote = this.getQuoteCurrency();
    const ctx = this.buildProjectionContext();

    // 1. Drawing price badges
    let nextDrawingBadges: PriceScaleBadge[];
    let nextDrawingMap: Record<string, number | null>;
    if (this.showDrawingLabels && this.activeDrawings.length > 0) {
      if (this.drawingsDirty || this.lastExtractedDrawingQuote !== quote) {
        nextDrawingBadges = extractDrawingPriceBadges(this.activeDrawings, undefined, quote, this.activeSymbol);
        this.drawingsDirty = false;
        this.lastExtractedDrawingQuote = quote;
      } else {
        nextDrawingBadges = this.drawingPriceBadges;
      }
      nextDrawingMap = {};
      for (const b of nextDrawingBadges) {
        nextDrawingMap[b.id] = this.projectPriceToY(b.price, ctx);
      }
    } else {
      nextDrawingBadges = [];
      nextDrawingMap = {};
      this.drawingsDirty = false;
    }

    // 2. Indicator price badges (lewati ekstraksi mahal jika hanya drawing yang berubah)
    let nextIndicatorBadges: PriceScaleBadge[];
    let nextIndicatorMap: Record<string, number | null>;
    if (this.showIndicatorLabels && this.activeIndicators.length > 0) {
      if (this.indicatorsDirty || this.lastExtractedIndicatorQuote !== quote) {
        nextIndicatorBadges = extractIndicatorPriceBadges(
          this.activeIndicators,
          undefined,
          quote,
          this.activeSymbol
        );
        this.indicatorsDirty = false;
        this.lastExtractedIndicatorQuote = quote;
      } else {
        nextIndicatorBadges = this.indicatorPriceBadges;
      }
      nextIndicatorMap = {};
      for (const b of nextIndicatorBadges) {
        nextIndicatorMap[b.id] = this.projectPriceToY(b.price, ctx);
      }
    } else {
      nextIndicatorBadges = [];
      nextIndicatorMap = {};
      this.indicatorsDirty = false;
    }

    // 3. Alerts positions
    const nextAlertMap = this.computeAlertPositionMap(ctx);

    // 4. Tanda tangan viewport horizontal + vertikal (pan/zoom/auto-scale/resize) agar seluruh overlay sinkron 1:1
    const coords = ctx?.coords;
    const scale = ctx?.scale;
    const rightEdge = typeof coords?.rightEdgeLogical === 'number' ? coords.rightEdgeLogical.toFixed(3) : '';
    const pxPerBar = typeof coords?.pxPerBar === 'function' ? Number(coords.pxPerBar()).toFixed(3) : '';
    const plotW = typeof coords?.width === 'number' ? Math.round(coords.width) : '';
    const plotH = typeof ctx?.height === 'number' ? Math.round(ctx.height) : '';
    const plotTop = typeof ctx?.top === 'number' ? Math.round(ctx.top) : '';
    const plotOff = typeof ctx?.plotOffset === 'number' ? Math.round(ctx.plotOffset) : '';

    // Lacak perubahan skala harga vertikal (min/max, invert, log, atau probe yToPrice)
    let priceRangeSig = '';
    const rawMin = typeof scale?.min === 'number' ? scale.min : typeof scale?.minPrice === 'number' ? scale.minPrice : null;
    const rawMax = typeof scale?.max === 'number' ? scale.max : typeof scale?.maxPrice === 'number' ? scale.maxPrice : null;
    if (rawMin !== null && rawMax !== null && Number.isFinite(rawMin) && Number.isFinite(rawMax)) {
      priceRangeSig = `${rawMin.toPrecision(8)}:${rawMax.toPrecision(8)}`;
    } else if (ctx && typeof coords?.yToPrice === 'function' && ctx.bounds) {
      try {
        const pTop = coords.yToPrice(ctx.top, scale, ctx.bounds);
        const pBot = coords.yToPrice(ctx.top + Math.min(ctx.height, 2000), scale, ctx.bounds);
        if (typeof pTop === 'number' && typeof pBot === 'number' && Number.isFinite(pTop) && Number.isFinite(pBot)) {
          priceRangeSig = `${pTop.toPrecision(8)}:${pBot.toPrecision(8)}`;
        }
      } catch (_) {}
    }
    const scaleFlags = `${scale?.invert ? '1' : '0'}:${scale?.log || scale?.mode || ''}`;

    const nextTimeViewportSignature = `${rightEdge}|${pxPerBar}|${plotW}|${plotH}|${plotTop}|${plotOff}|${priceRangeSig}|${scaleFlags}`;
    const timeViewportChanged = nextTimeViewportSignature !== this.lastTimeViewportSignature;

    const changed =
      timeViewportChanged ||
      !areBadgeArraysEqual(this.drawingPriceBadges, nextDrawingBadges) ||
      !areBadgeArraysEqual(this.indicatorPriceBadges, nextIndicatorBadges) ||
      !areYMapsEqual(this.drawingBadgeYPositions, nextDrawingMap) ||
      !areYMapsEqual(this.indicatorBadgeYPositions, nextIndicatorMap) ||
      !areYMapsEqual(this.alertYPositions, nextAlertMap);

    if (!changed) {
      return false;
    }

    this.lastTimeViewportSignature = nextTimeViewportSignature;
    this.drawingPriceBadges = nextDrawingBadges;
    this.drawingBadgeYPositions = nextDrawingMap;
    this.indicatorPriceBadges = nextIndicatorBadges;
    this.indicatorBadgeYPositions = nextIndicatorMap;
    this.alertYPositions = nextAlertMap;
    this.tick++;
    return true;
  }

  private computeAlertPositionMap(ctx: PlotProjectionContext | null): Record<string, number | null> {
    // Trendline alert digambar oleh layer garis miring Vela sendiri, bukan garis horizontal DOM
    const matchingAlerts = this.alerts.filter(
      (a) => isSameInstrument(a.symbol, this.activeSymbol) && a.alertKind !== 'trendline'
    );
    const pos: Record<string, number | null> = {};
    for (const a of matchingAlerts) {
      pos[a.id] = this.projectPriceToY(a.targetPrice, ctx);
    }
    return pos;
  }

  private recomputeAlertPositions(): void {
    const ctx = this.buildProjectionContext();
    this.alertYPositions = this.computeAlertPositionMap(ctx);
  }

  /**
   * Mengambil snapshot posisi dan badge saat ini
   */
  getSnapshot(): OverlayPositionsSnapshot {
    return {
      tick: this.tick,
      alertYPositions: { ...this.alertYPositions },
      drawingBadgeYPositions: { ...this.drawingBadgeYPositions },
      indicatorBadgeYPositions: { ...this.indicatorBadgeYPositions },
      drawingPriceBadges: [...this.drawingPriceBadges],
      indicatorPriceBadges: [...this.indicatorPriceBadges]
    };
  }

  /**
   * Berlangganan perubahan posisi overlay
   */
  subscribe(fn: OverlaySubscriber): () => void {
    this.subscribers.add(fn);
    fn(this.getSnapshot());
    return () => {
      this.subscribers.delete(fn);
    };
  }

  private notify(): void {
    const snap = this.getSnapshot();
    for (const fn of this.subscribers) {
      try {
        fn(snap);
      } catch (err) {
        console.error('Error pada subscriber PriceScaleOverlayController:', err);
      }
    }
  }

  /**
   * Bersihkan resource controller saat unmount
   */
  destroy(): void {
    if (this.rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.continuousSyncTimer !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.continuousSyncTimer);
      this.continuousSyncTimer = null;
    }
    this.continuousSyncUntil = 0;
    this.liveSyncActive = false;
    this.subscribers.clear();
  }
}

/**
 * Singleton instance dari PriceScaleOverlayController
 */
export const priceScaleOverlayController = new PriceScaleOverlayController();
