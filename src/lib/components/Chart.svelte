<script module lang="ts">
  import type { SnapshotThesisLayout } from '../types/market';

  /**
   * Handle sempit untuk operasi view/DOM khusus milik Chart.svelte
   * (di luar kontroler sesi ChartSessionController).
   */
  export interface ChartViewHandle {
    getLastHoveredPrice(): number | null;
    getChartScreenshotCanvas(
      scope?: 'active' | 'all',
      thesisLayout?: SnapshotThesisLayout
    ): HTMLCanvasElement | null;
    openChartSettings(section?: string): void;
    focusTimestamp?(timestampMs: number, endTimeMs?: number): Promise<void> | void;
  }
</script>

<script lang="ts">
  import { onMount, onDestroy, untrack } from 'svelte';
  import './chart.css';
  import { Scissors, Bell, X, WifiOff, Edit3, LayoutTemplate } from '@lucide/svelte';
  import { ChartSessionController } from '../services/chartSessionController';
  import {
    chartDrawingController,
    isSameSymbol,
    type ChartDrawingItem,
    type GestureCreationState,
  } from '../services/chartDrawingController';
  import { drawingTemplateService } from '../services/drawingTemplateService';
  import {
    isTextCapableDrawingType,
    normalizeDrawingText,
  } from '../services/drawingTextHelper';
  import {
    createVelaToolbarBridge,
    computeFloatingPopoverPosition,
    type ToolbarRect,
    type VelaToolbarBridge,
  } from '../services/velaToolbarBridge';
  import { getToolMeta } from '../services/drawingToolsService';
  import { onPersistenceReady } from '../services/persistence';
  import DrawingTemplatePopover from './DrawingTemplatePopover.svelte';
  import DrawingTextPopover from './DrawingTextPopover.svelte';
  import { filterPlansByContractSymbol } from '../services/instrumentIdentity';
  import { priceScaleOverlayController } from '../services/priceScaleOverlayController';
  import { telemetryService } from '../services/telemetryService';
  import { alertService, extractTrendlineGeometryFromDrawing } from '../services/alertService';
  import { resolveAlertLineTone } from '../services/alertLineStyleHelper';
  import { dedupeByKey } from '../utils/dedupeByKey';
  import { dataWindowService } from '../services/dataWindowService';
  import {
    marketFeed,
    getFeedConnectionHeadline,
    getFeedConnectionActionHint,
  } from '../services/market';
  import { tr } from '../i18n';
  import { replaySession } from '../services/replay';
  import { getTimeframeDurationMs } from '../services/replay/historicalRange';
  import { findNearestOhlcPoint } from '../services/priceSnapService';
  import { isEditableElement } from '../services/commandDispatcher';
  import { isTradingPlanText } from '../services/planParserService';
  import {
    renderScreenshotCanvasWithOverlay,
    resolveSecurityWatermarkText
  } from '../services/chartSnapshotService';
  import { THEME_PRESETS, resolveThemeConfig } from '../constants/themes';
  import { isDarkColor } from '../utils/colorUtils';
  import ChartContextMenu from './ChartContextMenu.svelte';
  import RangePresetBar from './RangePresetBar.svelte';
  import MacroEventStripOverlay from './MacroEventStripOverlay.svelte';
  import { brokerSessionStore } from '../services/brokerSessionStore';
  import { getCachedComponent, loadLazyComponent } from '../utils/lazyComponent';
  import type { MacroCalendarEvent } from '../services/timelineMarksController';
  import type {
    Timeframe, ActiveIndicatorInfo, DrawingToolType, MultiChartSyncConfig,
    Candle, StrategyPerformanceSummary, PriceAlert, ThemePresetId,
    CustomChartBackgroundConfig, UserProfileConfig, SecurityWatermarkConfig,
    CustomThemePalette, GridMode
  } from '../types/market';
  import type { PriceScaleBadge } from '../services/priceScaleLabelService';
  import type { FeedConnectionStatus } from '../services/market/types';

  export interface ReplayStateInfo {
    active: boolean; playing: boolean; cursorTime: number | null;
    remaining: number; bounds: { first: number; last: number } | null;
  }

  interface Props {
    symbol: string; timeframe: Timeframe; defaultTimeframe?: Timeframe; layout: string;
    providerId?: string; syncConfig?: MultiChartSyncConfig; showWatermark?: boolean;
    showCurrentPriceLine?: boolean; showPriceScaleCountdown?: boolean; showVolume?: boolean; showIndicatorPriceLabels?: boolean; showDrawingPriceLabels?: boolean;
    onActiveIndicatorsChange?: (indicators: ActiveIndicatorInfo[]) => void;
    onActiveCellChange?: (cellInfo: { symbol: string; timeframe: Timeframe; providerId?: string; persistProvider?: boolean }) => void;
    onPriceStyleChange?: (style: string) => void;
    onReplayStateChange?: (state: ReplayStateInfo) => void;
    onCutoffSelected?: (timestamp: number) => void; onCutoffCancelled?: () => void;
    onStrategyUpdate?: (summary: StrategyPerformanceSummary) => void;
    onRequestCreateAlert?: (symbol: string, price: number) => void;
    onRequestCreateTrendlineAlert?: (symbol: string, drawing: ChartDrawingItem) => void;
    onRequestEditAlert?: (alert: PriceAlert) => void;
    onRequestOpenSettings?: () => void;
    onConfigureIndicator?: (id: string) => void;
    onOpenIndicatorInPine?: (id: string, source?: string) => void;
    onOpenTradePlanPaste?: (initialText?: string) => void;
    onEditPlan?: (planId: string) => void;
    onVelaThemeSelect?: (mode: 'dark' | 'light') => void;
    onPersistableStateChange?: (reason: string) => void;
    onSessionStateChange?: (state: { session: 'regular' | 'extended'; sessionAvailable: boolean }) => void;
    themePreset?: ThemePresetId | string; fontSize?: number; fontFamilyUi?: string; fontFamilyMono?: string; timezone?: string;
    marketSession?: 'regular' | 'extended';
    workspaceId?: string | null;
    gridMode?: GridMode;
    customPalette?: CustomThemePalette | null;
    customBullColor?: string; customBearColor?: string;
    customChartBackground?: CustomChartBackgroundConfig;
    securityWatermark?: SecurityWatermarkConfig;
    userProfile?: UserProfileConfig;
    hollowCandles?: boolean;
    mainPaneObjectsOpacity?: number;
    showAlertLines?: boolean;
    executionBridgeEnabled?: boolean;
    brokerShowChartLines?: boolean;
    brokerInstantDrag?: boolean;
    brokerOneClickOrder?: boolean;
    brokerFloatingQuickTrade?: boolean;
    livePrice?: number | null;
    cfdPriceSide?: 'bid' | 'ask';
    onCfdQuoteUpdate?: (quote: { symbol: string; bid: number; ask: number; spread: number; time: number }) => void;
    onBrokerLog?: (msg: string, level?: 'info' | 'success' | 'warn') => void;
    sessionController?: ChartSessionController | null;
  }

  let {
    symbol, timeframe, defaultTimeframe = '15m', layout, providerId = 'binance',
    themePreset = 'signature', fontSize = 12, fontFamilyUi, fontFamilyMono, timezone = 'Asia/Jakarta',
    marketSession = 'regular',
    workspaceId = 'default_workspace', gridMode = 'normal',
    customPalette, customBullColor, customBearColor, customChartBackground,
    syncConfig = { crosshair: true, viewport: true, symbol: false, drawings: true, indicators: true },
    showWatermark = true, showCurrentPriceLine = true, showPriceScaleCountdown = false, showVolume = true, showIndicatorPriceLabels = true,
    showDrawingPriceLabels = true, hollowCandles = false, mainPaneObjectsOpacity = 1, showAlertLines = true,
    executionBridgeEnabled = false, brokerShowChartLines = true, brokerInstantDrag = false,
    brokerOneClickOrder = false, brokerFloatingQuickTrade = false, livePrice = null,
    cfdPriceSide = 'bid', onCfdQuoteUpdate, onBrokerLog,
    onActiveIndicatorsChange, onActiveCellChange,
    onPriceStyleChange,
    onCutoffCancelled, onRequestCreateAlert, onRequestCreateTrendlineAlert, onRequestEditAlert, onRequestOpenSettings, onConfigureIndicator, onOpenIndicatorInPine, onOpenTradePlanPaste,
    onEditPlan, onVelaThemeSelect, onPersistableStateChange, onSessionStateChange, securityWatermark, userProfile,
    sessionController = $bindable<ChartSessionController | null>(null),
  }: Props = $props();

  let chartWrapperEl: HTMLDivElement | null = $state(null);
  let chartContainer: HTMLDivElement | null = $state(null);
  let isMounted = $state(false);

  const controller = new ChartSessionController({
    symbol, timeframe, defaultTimeframe, layout, providerId, cfdPriceSide, onCfdQuoteUpdate, themePreset,
    fontSize, fontFamilyUi, fontFamilyMono, timezone, session: marketSession, gridMode, customPalette: customPalette || undefined, customBullColor, customBearColor, customChartBackground,
    showCurrentPriceLine, showPriceScaleCountdown, showVolume, showWatermark, hollowCandles, mainPaneObjectsOpacity, syncConfig, onActiveCellChange,
    onPriceStyleChange,
    onActiveIndicatorsChange: (indicators) => {
      priceScaleOverlayController.updateIndicators(indicators, showIndicatorPriceLabels);
      onActiveIndicatorsChange?.(indicators);
    },
    onVelaThemeSelect, onPersistableStateChange
  });
  sessionController = controller;

  $effect(() => {
    controller.setLegendEditHandlers({
      onOpenSettings: onConfigureIndicator,
      onOpenPineEditor: onOpenIndicatorInPine,
    });
  });

  /**
   * Mengekspos instance ChartSessionController bertipe ketat untuk pemanggil shell (#217)
   */
  export function getSessionController(): ChartSessionController {
    return controller;
  }

  let feedConnectionStatus = $state(marketFeed.getConnectionStatus());
  let isDismissedConnectionWarning = $state(false);
  let isSelectingCutoff = $state(false);
  let lastLoadedWorkspaceId = $state<string | null>(null);
  let lastHoveredPrice = $state<number | null>(null);
  let cutlineX = $state<number | null>(null);
  let cutlineY = $state<number | null>(null);
  let hoveredBarDateText = $state('');
  let hoveredBarPriceText = $state('');
  let snappedBarTime = $state<number | null>(null);
  let isSkippingToEnd = false;
  let isLoadingHistoricalContext = false;
  let isHandpullActive = $state(false);
  let isTradingOverlayDragging = $state(false);
  let isGestureActive = $state(false);
  let gestureCreationState = $state.raw<GestureCreationState | null>(null);

  // Lazy-load komponen execution bridge agar tidak ikut di-parse saat Default OFF
  let ChartTradingOverlayComponent = $state.raw<any>(getCachedComponent('chart-trading-overlay'));
  let FloatingQuickTradeBarComponent = $state.raw<any>(getCachedComponent('floating-quick-trade-bar'));

  $effect(() => {
    if (!executionBridgeEnabled || providerId === 'bitunix-cfd') return;
    let cancelled = false;
    if (!ChartTradingOverlayComponent) {
      void loadLazyComponent(
        'chart-trading-overlay',
        () => import('./chart/ChartTradingOverlay.svelte')
      )
        .then((comp) => {
          if (!cancelled) ChartTradingOverlayComponent = comp;
        })
        .catch((err) => {
          console.warn('[Chart] Gagal memuat ChartTradingOverlay secara lazy:', err);
        });
    }
    if (!FloatingQuickTradeBarComponent) {
      void loadLazyComponent(
        'floating-quick-trade-bar',
        () => import('./chart/FloatingQuickTradeBar.svelte')
      )
        .then((comp) => {
          if (!cancelled) FloatingQuickTradeBarComponent = comp;
        })
        .catch((err) => {
          console.warn('[Chart] Gagal memuat FloatingQuickTradeBar secara lazy:', err);
        });
    }
    return () => {
      cancelled = true;
    };
  });
  let gestureInkCanvas: HTMLCanvasElement | null = $state(null);
  let isDrawingGestureStroke = $state(false);
  let isContextMenuOpen = $state(false);
  let contextMenuX = $state(0), contextMenuY = $state(0);
  let contextMenuPrice = $state<number | null>(null), contextMenuTime = $state<number | null>(null);
  let contextMenuTickSize = $state<number | undefined>(undefined);
  let contextMenuDrawingsCount = $state(0);
  let contextMenuIndicatorsCount = $state(0);
  let isContextMenuScalePriceOnly = $state(true);

  let allAlerts = $state.raw<PriceAlert[]>([]);
  let activeSymbolAlerts = $derived.by(() => {
    return dedupeByKey(
      allAlerts.filter((a) => isSameSymbol(a.symbol, symbol)),
      (a) => a.id
    );
  });
  let horizontalSymbolAlerts = $derived.by(() => {
    return activeSymbolAlerts.filter((a) => a.alertKind !== 'trendline');
  });
  let draggingAlertId = $state<string | null>(null);
  let draggingAlertPrice = $state<number | null>(null);
  let overlayTick = $state(0);
  let alertYPositions = $state<Record<string, number | null>>({});
  let drawingBadgeYPositions = $state<Record<string, number | null>>({});
  let indicatorBadgeYPositions = $state<Record<string, number | null>>({});
  let drawingPriceBadges = $state<PriceScaleBadge[]>([]);
  let indicatorPriceBadges = $state<PriceScaleBadge[]>([]);
  let visibleMacroEvents = $state<MacroCalendarEvent[]>([]);
  let activePlans = $state.raw<Array<any>>([]);
  let showThesisCards = $state(true);
  let scopedActivePlans = $derived(
    dedupeByKey(
      filterPlansByContractSymbol(activePlans, symbol),
      (p) => p.id
    )
  );

  let unsubAlerts: (() => void) | null = null;
  let unsubController: (() => void) | null = null;
  let unsubDrawingState: (() => void) | null = null;
  let unsubDrawingDraft: (() => void) | null = null;
  let unsubWorkspaceConsumers: (() => void) | null = null;
  let unsubOverlay: (() => void) | null = null;
  let unsubTimelineMarks: (() => void) | null = null;
  let unsubFeedConnection: (() => void) | null = null;
  let unsubBrokerStatus: (() => void) | null = null;
  let lastTrackedMt5MarketState: string | null = null;
  let unsubReplayEventsFn: (() => void) | null = null;
  let dblClickPaneCaptureTimer: ReturnType<typeof setTimeout> | null = null;
  let lastPointerClientY: number | null = null;
  let currentActiveDrawingTool = $state<DrawingToolType | null>(null);
  let selectedDrawingId = $state<string | null>(null);
  let activeDrawingsSnapshot = $state.raw<ChartDrawingItem[]>([]);
  let drawingStateTick = $state(0);
  let isSelectedTemplatesOpen = $state(false);
  let isSelectedTextSettingsOpen = $state(false);
  let velaToolbarBridge: VelaToolbarBridge | null = null;
  let textPopoverAnchorEl: HTMLDivElement | null = $state(null);
  let textPopoverAnchorRect = $state<ToolbarRect | null>(null);
  let textPopoverPos = $state<{ left: number; top: number; placement: 'bottom' | 'top' }>({
    left: 8,
    top: 8,
    placement: 'bottom',
  });
  let textPopoverFocusTrigger = $state(0);
  let textPopoverResizeObserver: ResizeObserver | null = null;
  let selectedDrawing = $derived.by(() => {
    void drawingStateTick;
    if (!selectedDrawingId) return null;
    return activeDrawingsSnapshot.find((d) => d?.id === selectedDrawingId) ?? null;
  });
  let selectedDrawingLabel = $derived.by(() => {
    const t = selectedDrawing?.type;
    if (!t) return '';
    return getToolMeta(t as DrawingToolType)?.label || t;
  });
  let isSelectedTextCapable = $derived(isTextCapableDrawingType(selectedDrawing?.type));
  let selectedDrawingText = $derived.by(() => {
    void drawingStateTick;
    return normalizeDrawingText(selectedDrawing?.text);
  });
  let textToolbarBtnTitle = $derived($tr('Teks & Tipografi (F2)', 'Teks & Tipografi (F2)', 'Text & Typography (F2)'));
  let textToolbarBtnAriaLabel = $derived($tr('Atur Teks & Tipografi', 'Atur Teks & Tipografi', 'Drawing Text & Typography'));
  let isSelectedTrendlineAlertable = $derived.by(() => {
    return extractTrendlineGeometryFromDrawing(selectedDrawing) !== null;
  });
  let selectedDrawingAlerts = $derived.by(() => {
    if (!selectedDrawing?.id) return [];
    return activeSymbolAlerts.filter(
      (a) => a.alertKind === 'trendline' && a.drawingId === selectedDrawing.id && !a.triggered
    );
  });
  let cancelTemplatePersistenceReady: (() => void) | null = null;
  let lastRawThesisGeometriesRef: Record<string, any> | null = null;

  function scheduleBadgePositionUpdate() { priceScaleOverlayController.scheduleUpdate(); }

  function handleChartWrapperWheel() {
    telemetryService.notifyInteraction();
    priceScaleOverlayController.scheduleContinuousSync(320);
  }

  function handleChartWrapperPointerDown(e: PointerEvent) {
    if (isTradingOverlayDragging) return;
    telemetryService.notifyInteraction();
    lastPointerClientY = e.clientY;
    priceScaleOverlayController.startLiveSync();
  }

  function handleChartWrapperPointerMove(e: PointerEvent) {
    if (isTradingOverlayDragging) return;
    lastPointerClientY = e.clientY;
    // Saat drawing tool aktif digambar ATAU handle posisi Long/Short di mode 'cursor' sedang digeser,
    // pembaruan posisi badge sudah dijadwalkan oleh subscribeDraft() sekali per rAF.
    if (
      e.buttons > 0 &&
      !chartDrawingController.isDraftInteractionActive() &&
      (currentActiveDrawingTool === null ||
        currentActiveDrawingTool === 'cursor' ||
        currentActiveDrawingTool === 'handpull' ||
        currentActiveDrawingTool === 'measure')
    ) {
      priceScaleOverlayController.startLiveSync();
    }
  }

  function handleChartWrapperPointerUp() {
    chartDrawingController.clearDraftInteractionState();
    priceScaleOverlayController.stopLiveSync(280);
    controller.capturePaneLayoutIfChanged();
  }

  function handleWindowPointerRelease() {
    priceScaleOverlayController.stopLiveSync(280);
    // Pastikan drag alert yang dibatalkan atau dilepas di luar badge tidak meninggalkan alert tertahan paused
    if (draggingAlertId !== null) {
      const pausedId = draggingAlertId;
      draggingAlertId = null;
      draggingAlertPrice = null;
      snapInfo = null;
      alertService.setAlertDragPaused(pausedId, false);
    }
  }
  function formatPrice(p: number | null): string { return priceScaleOverlayController.formatPrice(p); }
  function getPriceY(p: number | null): number | null {
    // Konsumsi overlayTick agar Svelte 5 me-recompute pemanggilan getPriceY saat viewport/skala harga berubah
    void overlayTick;
    return p !== null ? priceScaleOverlayController.getPriceY(p) : null;
  }

  let prevOverlaySymbol: string | null = null;
  let prevOverlayTimeframe: Timeframe | null = null;
  let prevShowDrawingLabels: boolean | null = null;
  let prevShowIndicatorLabels: boolean | null = null;
  let prevOverlayAlerts: PriceAlert[] | null = null;
  let prevOverlayPlans: Array<any> | null = null;

  // Satu efek rekonsiliasi terpadu untuk seluruh prop reaktif: mencegah 19 efek terpecah dan membatasi mutasi engine secara idempoten (#217)
  $effect(() => {
    const mounted = isMounted;
    const s = symbol;
    const p = providerId;
    const side = cfdPriceSide;
    const tf = timeframe;
    const l = layout;
    const sc = syncConfig;
    const wsId = workspaceId || 'default_workspace';
    const gm = gridMode;
    const tp = themePreset;
    const fs = fontSize;
    const ffUi = fontFamilyUi;
    const ffMono = fontFamilyMono;
    const cb = customBullColor;
    const cr = customBearColor;
    const cp = customPalette;
    const tz = timezone;
    const ms = marketSession;
    const bg = customChartBackground;
    const showDrawingLabels = showDrawingPriceLabels;
    const pl = showCurrentPriceLine;
    const cd = showPriceScaleCountdown;
    const alerts = allAlerts;
    const v = showVolume;
    const wm = showWatermark;
    const hc = hollowCandles;
    const mpo = mainPaneObjectsOpacity;
    const showIndLabels = showIndicatorPriceLabels;
    const plans = scopedActivePlans;

    untrack(() => {
      chartDrawingController.setWorkspaceId(wsId);
      if (!mounted) {
        lastLoadedWorkspaceId = wsId;
        return;
      }

      controller.applyReactiveProps({
        symbol: s,
        providerId: p,
        cfdPriceSide: side,
        timeframe: tf,
        layout: l,
        syncConfig: sc,
        gridMode: gm,
        themePreset: tp,
        fontSize: fs,
        fontFamilyUi: ffUi,
        fontFamilyMono: ffMono,
        customBullColor: cb,
        customBearColor: cr,
        customPalette: cp !== undefined ? cp : null,
        customChartBackground: bg,
        timezone: tz,
        session: ms,
        showCurrentPriceLine: pl,
        priceScaleCountdown: cd,
        showVolume: v,
        showWatermark: wm,
        hollowCandles: hc,
        mainPaneObjectsOpacity: mpo,
      });

      if (lastLoadedWorkspaceId !== null && lastLoadedWorkspaceId !== wsId && !controller.isRestoring()) {
        chartDrawingController.restoreDrawings(s, tf, p, wsId).catch(() => {});
      }
      lastLoadedWorkspaceId = wsId;

      if (prevOverlaySymbol !== null && s !== prevOverlaySymbol && replaySession.getSnapshot().active) {
        replaySession.close();
      } else if (prevOverlayTimeframe !== null && tf !== prevOverlayTimeframe && replaySession.getSnapshot().active) {
        const savedCursor = replaySession.getSnapshot().cursorTime;
        const { chart } = getActiveChartContext();
        if (chart?.historyComplete) {
          void chart.historyComplete().then(() => {
            if (!replaySession.getSnapshot().active) return;
            const replayState = controller.getReplayState();
            if (!replayState?.active && savedCursor !== null) {
              void startReplay(savedCursor, true);
            } else {
              emitReplayState();
            }
          });
        }
      }

      if (s !== prevOverlaySymbol || tf !== prevOverlayTimeframe) {
        prevOverlayTimeframe = tf;
        refreshCachedCandles();
      }
      if (showDrawingLabels !== prevShowDrawingLabels) {
        prevShowDrawingLabels = showDrawingLabels;
        priceScaleOverlayController.updateDrawings(chartDrawingController.getSnapshot().activeDrawings || [], showDrawingLabels);
      }
      if (s !== prevOverlaySymbol || alerts !== prevOverlayAlerts) {
        priceScaleOverlayController.updateAlerts(alerts, s, providerId);
      }
      if (showIndLabels !== prevShowIndicatorLabels) {
        prevShowIndicatorLabels = showIndLabels;
        priceScaleOverlayController.updateIndicators(controller.getActiveIndicators(), showIndLabels);
      }
      if (plans !== prevOverlayPlans || alerts !== prevOverlayAlerts) {
        prevOverlayPlans = plans;
        controller.getTimelineMarksController().loadTradePlans(plans, alerts);
      }

      prevOverlaySymbol = s;
      prevOverlayAlerts = alerts;
    });
  });

  function updateTextPopoverPosition(explicitAnchorRect?: ToolbarRect | null) {
    const hostEl = chartWrapperEl ?? chartContainer;
    if (!hostEl) return;
    const containerRect = hostEl.getBoundingClientRect();
    const anchor = explicitAnchorRect ?? velaToolbarBridge?.getToolbarRect() ?? textPopoverAnchorRect;
    const popoverSize = {
      width: textPopoverAnchorEl?.offsetWidth || 288,
      height: textPopoverAnchorEl?.offsetHeight || 340,
    };
    textPopoverPos = computeFloatingPopoverPosition(anchor, containerRect, popoverSize, 6);
  }

  function openTextPopover(explicitAnchorRect?: ToolbarRect | null) {
    isSelectedTemplatesOpen = false;
    textPopoverAnchorRect = explicitAnchorRect ?? velaToolbarBridge?.getToolbarRect() ?? textPopoverAnchorRect;
    isSelectedTextSettingsOpen = true;
    textPopoverFocusTrigger += 1;
    updateTextPopoverPosition(textPopoverAnchorRect);
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => updateTextPopoverPosition());
    }
  }

  function closeTextPopover(returnFocus = false) {
    if (!isSelectedTextSettingsOpen) return;
    isSelectedTextSettingsOpen = false;
    if (returnFocus) {
      const target = chartWrapperEl ?? chartContainer;
      if (target && typeof target.focus === 'function') {
        target.focus({ preventScroll: true });
      }
    }
  }

  function toggleTextPopover(explicitAnchorRect?: ToolbarRect | null) {
    if (!selectedDrawing || !isSelectedTextCapable) return;
    if (isSelectedTextSettingsOpen) {
      closeTextPopover(false);
    } else {
      openTextPopover(explicitAnchorRect);
    }
  }

  function handleDocumentPointerDownForTextPopover(e: PointerEvent) {
    if (!isSelectedTextSettingsOpen) return;
    const target = e.target as Element | null;
    if (!target) return;
    if (textPopoverAnchorEl?.contains(target)) return;
    if (target.closest('.vela-dpop')) return;
    closeTextPopover(false);
  }

  function handleWindowResizeForTextPopover() {
    if (!isSelectedTextSettingsOpen) return;
    updateTextPopoverPosition();
  }

  // Sinkronkan tombol T di `.vela-dpop` saat seleksi, isi teks, bahasa, atau status popover berubah.
  $effect(() => {
    void selectedDrawingId;
    void selectedDrawingText.value;
    void isSelectedTextSettingsOpen;
    void textToolbarBtnTitle;
    void textToolbarBtnAriaLabel;
    velaToolbarBridge?.sync();
  });

  // Hitung ulang posisi popover saat ukuran container atau konten popover berubah.
  $effect(() => {
    if (!isSelectedTextSettingsOpen) return;
    const wrapper = chartWrapperEl;
    const anchor = textPopoverAnchorEl;
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      updateTextPopoverPosition();
    });
    if (wrapper) ro.observe(wrapper);
    if (anchor) ro.observe(anchor);
    textPopoverResizeObserver?.disconnect();
    textPopoverResizeObserver = ro;
    updateTextPopoverPosition();
    return () => {
      ro.disconnect();
      if (textPopoverResizeObserver === ro) textPopoverResizeObserver = null;
    };
  });

  onMount(() => {
    isMounted = true;
    if (chartContainer) {
      controller.attach(chartContainer);
      unsubWorkspaceConsumers = controller.attachWorkspaceConsumers({
        container: chartContainer,
        drawingController: chartDrawingController,
        overlayController: priceScaleOverlayController,
        dataWindowService,
        getSymbol: () => symbol,
        getTimeframe: () => timeframe,
        getProviderId: () => providerId || 'binance',
        getWorkspaceId: () => workspaceId || 'default_workspace',
      });
      attachReplayEvents();
      velaToolbarBridge = createVelaToolbarBridge({
        container: chartContainer,
        getSelectedDrawing: () => {
          if (!selectedDrawing?.id || !selectedDrawing?.type) return null;
          return {
            id: selectedDrawing.id,
            type: selectedDrawing.type,
            hasText: selectedDrawingText.value.trim().length > 0,
          };
        },
        isTextPopoverOpen: () => isSelectedTextSettingsOpen,
        onToggleTextPopover: (anchorRect) => {
          toggleTextPopover(anchorRect);
        },
        onOpenTextPopover: ({ id, type, anchorRect }) => {
          if (!isTextCapableDrawingType(type)) return;
          if (selectedDrawingId !== id) {
            selectedDrawingId = id;
          }
          if (chartDrawingController.getSelectedDrawingId() !== id) {
            chartDrawingController.selectDrawing(id);
          }
          openTextPopover(anchorRect);
        },
        getLabels: () => ({
          buttonTitle: textToolbarBtnTitle,
          buttonAriaLabel: textToolbarBtnAriaLabel,
        }),
      });
      chartContainer.addEventListener('pointermove', handleCutoffPointerMove);
      chartContainer.addEventListener('mouseleave', handleCutoffPointerLeave);
      chartContainer.addEventListener('pointerdown', handleCutoffPointerDownCapture, true);
      chartContainer.addEventListener('click', handleCutoffClickCapture, true);
      chartContainer.addEventListener('contextmenu', handleChartContainerContextMenuCapture, true);
    }
    replaySession.bindDriver({
      getBounds: () => getReplayBounds(),
      start: async (targetTime: number) => startReplay(targetTime, false),
      seekTo: async (targetTime: number) => startReplay(targetTime, true),
      skipToEnd: async () => skipToEndReplay(),
      play: (speedMs: number) => { controller.playReplay(speedMs); },
      pause: () => { controller.pauseReplay(); },
      step: (count = 1) => {
        if (!controller.stepReplay(count)) return;
        emitReplayState();
      },
      stepBack: (count = 1) => stepBackReplay(count),
      stop: () => stopReplay(),
      getState: () => readWorkspaceReplayState(),
      enableCutoffVisual: () => enableCutoffSelection(),
      cancelCutoffVisual: () => cancelCutoffSelection()
    });
    unsubController = controller.subscribe((snap) => {
      onSessionStateChange?.({ session: snap.session, sessionAvailable: snap.sessionAvailable });
    });
    unsubAlerts = alertService.subscribe((alerts) => {
      allAlerts = alerts;
      priceScaleOverlayController.updateAlerts(alerts, symbol, providerId);
    });
    unsubDrawingDraft = chartDrawingController.subscribeDraft((draftDrawings) => {
      priceScaleOverlayController.updateDrawings(draftDrawings || [], showDrawingPriceLabels);
    });
    unsubDrawingState = chartDrawingController.subscribe((st) => {
      currentActiveDrawingTool = st.activeTool;
      if (selectedDrawingId !== st.selectedDrawingId) {
        const prevId = selectedDrawingId;
        selectedDrawingId = st.selectedDrawingId;
        if (!st.selectedDrawingId || (prevId && st.selectedDrawingId !== prevId)) {
          isSelectedTemplatesOpen = false;
          isSelectedTextSettingsOpen = false;
          textPopoverAnchorRect = null;
        }
      }
      activeDrawingsSnapshot = (st.activeDrawings || []) as ChartDrawingItem[];
      // Naikkan tick agar derived tipografi ikut segar meski Vela memutasi instance drawing yang sama
      drawingStateTick += 1;
      const nextHandpull = st.activeTool === 'handpull';
      if (isHandpullActive !== nextHandpull) isHandpullActive = nextHandpull;
      const prevGesture = isGestureActive;
      const nextGesture = chartDrawingController.isGestureMode();
      if (nextGesture !== prevGesture) {
        isGestureActive = nextGesture;
        if (nextGesture) {
          syncInkCanvasSize();
        }
      }
      if (gestureCreationState !== st.lastGestureCreation) {
        gestureCreationState = st.lastGestureCreation;
      }
      const nextPlans = st.activePlans || [];
      if (activePlans !== nextPlans) {
        activePlans = nextPlans;
      }
      const nextShowCards = st.showThesisCards ?? true;
      if (showThesisCards !== nextShowCards) {
        showThesisCards = nextShowCards;
      }
      if (lastRawThesisGeometriesRef !== st.thesisCardGeometries) {
        lastRawThesisGeometriesRef = st.thesisCardGeometries;
        const nextGeoms: Record<string, { x: number; y: number; width: number; height: number; isWideMode: boolean; isMinimized: boolean }> = {};
        for (const [planId, geo] of Object.entries(st.thesisCardGeometries || {})) {
          if (geo && typeof geo === 'object') {
            nextGeoms[planId] = {
              x: geo.x,
              y: geo.y,
              width: geo.width,
              height: geo.height ?? 420,
              isWideMode: Boolean(geo.isWideMode),
              isMinimized: Boolean(geo.isMinimized),
            };
          }
        }
        thesisCardGeometries = nextGeoms;
      }
      priceScaleOverlayController.updateDrawings(st.activeDrawings || [], showDrawingPriceLabels);
    });
    unsubOverlay = priceScaleOverlayController.subscribe((coords) => {
      overlayTick = coords.tick;
      alertYPositions = coords.alertYPositions;
      drawingBadgeYPositions = coords.drawingBadgeYPositions;
      indicatorBadgeYPositions = coords.indicatorBadgeYPositions;
      drawingPriceBadges = coords.drawingPriceBadges;
      indicatorPriceBadges = coords.indicatorPriceBadges;
    });
    unsubTimelineMarks = controller.getTimelineMarksController().subscribe(() => {
      visibleMacroEvents = controller.getTimelineMarksController().getVisibleMacroEvents();
    });
    unsubFeedConnection = marketFeed.onConnectionChange((st: FeedConnectionStatus) => {
      feedConnectionStatus = st; if (st.state === 'connected') isDismissedConnectionWarning = false;
    });
    unsubBrokerStatus = brokerSessionStore.subscribe(() => {
      if (providerId !== 'mt5' && !symbol.toLowerCase().startsWith('mt5:')) return;
      const nextState = brokerSessionStore.getMt5SymbolMarketStatus(symbol).state;
      if (lastTrackedMt5MarketState !== null && lastTrackedMt5MarketState !== nextState) {
        controller.refreshActiveMarketStatus();
      }
      lastTrackedMt5MarketState = nextState;
    });
    cancelTemplatePersistenceReady = onPersistenceReady(() => {
      void drawingTemplateService.hydrate();
    });
    window.addEventListener('paste', handleCanvasPaste);
    window.addEventListener('resize', handleWindowResizeForTextPopover);
    window.addEventListener('scroll', handleWindowResizeForTextPopover, true);
    document.addEventListener('pointerdown', handleDocumentPointerDownForTextPopover, true);
  });

  onDestroy(() => {
    isMounted = false;
    cancelTemplatePersistenceReady?.();
    cancelTemplatePersistenceReady = null;
    if (dblClickPaneCaptureTimer) {
      clearTimeout(dblClickPaneCaptureTimer);
      dblClickPaneCaptureTimer = null;
    }
    velaToolbarBridge?.destroy();
    velaToolbarBridge = null;
    textPopoverResizeObserver?.disconnect();
    textPopoverResizeObserver = null;
    unsubController?.(); unsubAlerts?.(); unsubDrawingDraft?.(); unsubDrawingState?.(); unsubOverlay?.(); unsubTimelineMarks?.(); unsubFeedConnection?.(); unsubBrokerStatus?.();
    unsubWorkspaceConsumers?.();
    unsubReplayEventsFn?.();
    unsubReplayEventsFn = null;
    if (chartContainer) {
      chartContainer.removeEventListener('pointermove', handleCutoffPointerMove);
      chartContainer.removeEventListener('mouseleave', handleCutoffPointerLeave);
      chartContainer.removeEventListener('pointerdown', handleCutoffPointerDownCapture, true);
      chartContainer.removeEventListener('click', handleCutoffClickCapture, true);
      chartContainer.removeEventListener('contextmenu', handleChartContainerContextMenuCapture, true);
    }
    window.removeEventListener('paste', handleCanvasPaste);
    window.removeEventListener('resize', handleWindowResizeForTextPopover);
    window.removeEventListener('scroll', handleWindowResizeForTextPopover, true);
    document.removeEventListener('pointerdown', handleDocumentPointerDownForTextPopover, true);
    replaySession.bindDriver(null); sessionController = null; controller.destroy();
  });

  function getActiveChartContext(): { cell: any; chart: any; renderer: any; coords: any; bars: any[] } {
    return controller.getActiveChartContext();
  }

  function formatCutlineDate(epochMs: number): string {
    return new Date(epochMs).toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  }

  function updateCutlineFromPointer(clientX: number, clientY: number): void {
    if (!chartContainer) return;
    const rect = chartContainer.getBoundingClientRect();
    const localX = Math.max(0, Math.min(clientX - rect.left, rect.width));
    const localY = Math.max(0, Math.min(clientY - rect.top, rect.height));
    cutlineY = localY;

    const { coords, bars } = getActiveChartContext();
    if (coords && typeof coords.xToLogical === 'function' && bars.length > 0) {
      const rawLogical = Math.round(coords.xToLogical(localX));
      const idx = Math.max(0, Math.min(bars.length - 1, rawLogical));
      const snappedX = typeof coords.logicalToX === 'function' ? coords.logicalToX(idx) : localX;
      cutlineX = Number.isFinite(snappedX) ? Math.max(0, Math.min(snappedX, rect.width)) : localX;

      const bar = bars[idx];
      if (bar && typeof bar.time === 'number') {
        snappedBarTime = bar.time;
        hoveredBarDateText = formatCutlineDate(bar.time);
        hoveredBarPriceText = typeof bar.close === 'number' ? formatPrice(bar.close) : '';
        return;
      }
    }

    cutlineX = localX;
    snappedBarTime = null;
    hoveredBarDateText = 'Klik lilin untuk potong';
    hoveredBarPriceText = '';
  }

  function handleCutoffPointerMove(e: PointerEvent): void {
    if (!isSelectingCutoff) return;
    updateCutlineFromPointer(e.clientX, e.clientY);
  }

  function handleCutoffPointerLeave(): void {
    if (!isSelectingCutoff) return;
    cutlineX = null;
    cutlineY = null;
    snappedBarTime = null;
  }

  function isCutoffEventIgnored(eventTarget: EventTarget | null): boolean {
    const el = eventTarget as HTMLElement | null;
    return Boolean(el?.closest('button') || el?.closest('.floating-thesis-card'));
  }

  function handleCutoffPointerDownCapture(e: PointerEvent): void {
    if (!isSelectingCutoff || e.button !== 0 || isCutoffEventIgnored(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    updateCutlineFromPointer(e.clientX, e.clientY);
    const chosenTime = snappedBarTime ?? getReplayBounds()?.last ?? null;
    if (chosenTime !== null) {
      void replaySession.setCutoff(chosenTime);
    }
  }

  function handleCutoffClickCapture(e: MouseEvent): void {
    if (!isSelectingCutoff || isCutoffEventIgnored(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
  }

  function enableCutoffSelection(): void {
    isSelectingCutoff = true;
    cutlineX = null;
    cutlineY = null;
    snappedBarTime = null;
    hoveredBarDateText = '';
    hoveredBarPriceText = '';
  }

  function cancelCutoffSelection(): void {
    isSelectingCutoff = false;
    cutlineX = null;
    cutlineY = null;
    snappedBarTime = null;
    onCutoffCancelled?.();
  }

  function readWorkspaceReplayState() {
    return controller.getReplayState();
  }

  function emitReplayState(ev?: { reason?: string }): void {
    if (isLoadingHistoricalContext) return;
    const s = controller.getReplayState();
    const b = controller.getReplayBounds();
    if (!s && !b) return;

    if (ev?.reason === 'finished' || (isSkippingToEnd && ev?.reason === 'stopped')) {
      isSkippingToEnd = false;
      replaySession.notifyDriverState({
        active: true,
        playing: false,
        cursorTime: b?.last ?? s?.cursorTime ?? null,
        remaining: 0,
        bounds: b ?? null,
      });
      return;
    }

    replaySession.notifyDriverState({
      active: Boolean(s?.active) || replaySession.getSnapshot().isSelectingBar,
      playing: Boolean(s?.playing),
      cursorTime: s?.cursorTime ?? null,
      remaining: s?.remaining ?? 0,
      bounds: b ?? null,
    });
  }

  function attachReplayEvents(): void {
    unsubReplayEventsFn?.();
    unsubReplayEventsFn = controller.subscribeReplayEvents({
      onUpdate: () => {
        emitReplayState();
        priceScaleOverlayController.scheduleUpdate();
      },
      onEnd: (payload) => {
        emitReplayState(payload);
        priceScaleOverlayController.scheduleUpdate();
      },
    });
  }

  function getReplayBounds(): { first: number; last: number } | null {
    return controller.getReplayBounds();
  }

  function focusCameraOnTimestamp(targetTime: number, endTime?: number): void {
    const { chart, renderer, bars } = getActiveChartContext();
    if (!chart || bars.length === 0) return;

    let cutIdx = bars.findIndex((b: any) => b.time >= targetTime);
    if (cutIdx === -1) cutIdx = bars.length - 1;

    const isPlanRange = typeof endTime === 'number' && endTime > targetTime;
    const leftIdx = Math.max(0, cutIdx - (isPlanRange ? 25 : 90));
    const barMs = getTimeframeDurationMs(timeframe);
    const rightPad = barMs * (isPlanRange ? 12 : 18);
    const fromTime = bars[leftIdx].time;
    const baseEnd = isPlanRange ? Math.max(bars[cutIdx].time, endTime) : bars[cutIdx].time;
    const toTime = baseEnd + rightPad;

    try {
      if (typeof renderer?.setVisibleRange === 'function') {
        renderer.setVisibleRange({ from: fromTime, to: toTime });
      } else if (typeof chart?.setVisibleRange === 'function') {
        chart.setVisibleRange({ from: fromTime, to: toTime });
      } else if (typeof chart?.setMarket === 'function') {
        void chart.setMarket({ visibleRange: { from: fromTime, to: toTime } });
      }
      priceScaleOverlayController.scheduleContinuousSync(200);
    } catch (_) {}
  }

  async function loadHistoricalBarsToCover(targetTime: number): Promise<any[]> {
    const { chart, bars: initialBars } = getActiveChartContext();
    if (!chart) return [];

    const barMs = getTimeframeDurationMs(timeframe);
    const contextBars = 350;
    const desiredOldest = targetTime - contextBars * barMs;

    if (initialBars.length === 0 || desiredOldest < initialBars[0].time) {
      const spanBars = Math.ceil((Date.now() - desiredOldest) / barMs) + 120;
      const neededBars = Math.min(25000, Math.max(800, initialBars.length + 500, spanBars));
      if (typeof chart.setMarket === 'function') {
        isLoadingHistoricalContext = true;
        try {
          await chart.setMarket({ bars: neededBars });
          if (typeof chart.historyComplete === 'function') {
            await chart.historyComplete();
          }
        } finally {
          isLoadingHistoricalContext = false;
        }
      }
    }

    return getActiveChartContext().bars;
  }

  async function ensureHistoricalContext(targetTime: number): Promise<boolean> {
    const { chart } = getActiveChartContext();
    if (!chart) return false;

    const barMs = getTimeframeDurationMs(timeframe);
    const bars = await loadHistoricalBarsToCover(targetTime);
    if (bars.length < 2) {
      replaySession.notifyDriverState({
        errorMessage: 'Data candle tidak mencukupi untuk memulai replay.',
      });
      return false;
    }

    if (targetTime < bars[0].time - barMs * 5) {
      const earliestLabel = formatCutlineDate(bars[0].time);
      replaySession.notifyDriverState({
        errorMessage: `Histori bursa hanya tersedia mulai ${earliestLabel}.`,
      });
      return false;
    }

    return true;
  }

  async function startReplay(fromTimestamp?: number, isSeek = false): Promise<boolean> {
    if (!controller.getReplayState() && !controller.getReplayBounds()) return false;
    try {
      const targetTime = fromTimestamp ?? Date.now() - 3 * 3600 * 1000;
      const hasContext = await ensureHistoricalContext(targetTime);
      if (!hasContext) return false;

      const { bars } = getActiveChartContext();
      if (bars.length < 2) return false;

      if (isSeek && targetTime >= bars[bars.length - 1].time) {
        return skipToEndReplay();
      }

      const maxCutoff = bars[bars.length - 2].time;
      const effectiveTarget = Math.min(Math.max(targetTime, bars[0].time), maxCutoff);

      if (!(await controller.startReplay(effectiveTarget))) return false;
      focusCameraOnTimestamp(effectiveTarget);
      emitReplayState();
      return true;
    } catch (err) {
      console.warn('[Chart] Gagal memulai Bar Replay:', err);
      replaySession.notifyDriverState({
        errorMessage: 'Gagal memuat sesi Bar Replay pada waktu tersebut.',
      });
      return false;
    }
  }

  async function stepBackReplay(count = 1): Promise<void> {
    const state = controller.getReplayState();
    if (!state && !controller.getReplayBounds()) return;
    const cursor = state?.cursorTime;
    const { bars } = getActiveChartContext();
    if (bars.length === 0) return;

    let targetTime: number;
    if (cursor != null) {
      const curIdx = bars.findIndex((b: any) => b.time >= cursor);
      const safeIdx = curIdx === -1 ? bars.length - 1 : curIdx;
      const prevIdx = Math.max(0, safeIdx - Math.max(1, count));
      targetTime = bars[prevIdx].time;
    } else {
      const prevIdx = Math.max(0, bars.length - 1 - Math.max(1, count));
      targetTime = bars[prevIdx].time;
    }

    await controller.startReplay(targetTime);
    emitReplayState();
    priceScaleOverlayController.scheduleUpdate();
  }

  async function skipToEndReplay(): Promise<boolean> {
    const state = controller.getReplayState();
    if (!state && !controller.getReplayBounds()) return false;
    try {
      if (state?.active) {
        isSkippingToEnd = true;
        controller.stopReplay();
      }
      const b = getReplayBounds();
      replaySession.notifyDriverState({
        active: true,
        playing: false,
        cursorTime: b?.last ?? null,
        remaining: 0,
        bounds: b ?? null,
      });
      return true;
    } catch (_) {
      return false;
    } finally {
      isSkippingToEnd = false;
    }
  }

  function stopReplay(): void {
    isSkippingToEnd = false;
    isSelectingCutoff = false;
    cutlineX = null;
    cutlineY = null;
    snappedBarTime = null;
    controller.stopReplay();
  }

  let cachedCandles = $state<Candle[]>([]);
  let snapInfo = $state<{
    snapped: boolean;
    type: 'high' | 'low' | 'open' | 'close' | null;
    candleY?: number;
    candleX?: number;
    price: number;
  } | null>(null);

  // Pelacakan geometri posisi & dimensi kartu tesis aktif dari controller untuk sinkronisasi snapshot
  let thesisCardGeometries = $state.raw<Record<string, { x: number; y: number; width: number; height: number; isWideMode: boolean; isMinimized: boolean }>>({});

  function handleThesisCardGeometryChange(geo: { planId: string; x: number; y: number; width: number; height: number; isWideMode: boolean; isMinimized: boolean }) {
    chartDrawingController.setThesisCardGeometry(geo.planId, {
      x: geo.x,
      y: geo.y,
      width: geo.width,
      height: geo.height,
      isWideMode: geo.isWideMode,
      isMinimized: geo.isMinimized,
    });
  }

  async function refreshCachedCandles() {
    try {
      const bars = await marketFeed.getCandles(symbol, timeframe, 300);
      if (Array.isArray(bars) && bars.length > 0) {
        cachedCandles = bars;
      }
    } catch (_) {}
  }

  async function handleRetryFeedConnection() {
    isDismissedConnectionWarning = false;
    marketFeed.resetConnectionError();
    void marketFeed.pollTick().catch(() => {});
    await controller.reconnectLiveFeed();
    void refreshCachedCandles();
  }

  function handleAlertPointerDown(e: PointerEvent, alert: PriceAlert) {
    e.stopPropagation();
    draggingAlertId = alert.id;
    draggingAlertPrice = alert.targetPrice;
    // Jeda evaluasi alert selama garis sedang digeser agar tidak memicu false trigger di tengah drag
    alertService.setAlertDragPaused(alert.id, true);
    (e.target as HTMLElement)?.setPointerCapture?.(e.pointerId);
    refreshCachedCandles();
  }

  function handleAlertPointerMove(e: PointerEvent, alert: PriceAlert) {
    if (draggingAlertId !== alert.id) return;
    const rawPrice = priceScaleOverlayController.getPriceFromClientY(e.clientY);
    if (rawPrice !== null && rawPrice > 0) {
      const containerRect = chartContainer?.getBoundingClientRect();
      const localY = containerRect ? e.clientY - containerRect.top : e.clientY;
      const isMagnet = chartDrawingController.getSnapshot().snapMode !== 'off';

      const snapRes = findNearestOhlcPoint({
        targetPrice: rawPrice,
        targetY: localY,
        candles: cachedCandles,
        getPriceY: (p) => priceScaleOverlayController.getPriceY(p),
        tolerancePx: 15,
        isMagnetActive: isMagnet,
        shiftKey: false, // Inversi shift sudah ditangani oleh controller state (menghindari double-inversion)
        symbol,
      });

      draggingAlertPrice = snapRes.price;
      if (snapRes.snapped) {
        const timeX = snapRes.candleTime ? priceScaleOverlayController.getTimeX(snapRes.candleTime) : null;
        snapInfo = {
          snapped: true,
          type: snapRes.snappedType,
          candleY: snapRes.candleY,
          candleX: timeX ?? undefined,
          price: snapRes.price,
        };
      } else {
        snapInfo = null;
      }
      scheduleBadgePositionUpdate();
    }
  }

  function handleAlertPointerUp(e: PointerEvent, alert: PriceAlert) {
    if (draggingAlertId === alert.id) {
      const alertId = alert.id;
      const nextPrice = draggingAlertPrice;
      const shouldUpdate = Boolean(nextPrice && Math.abs(nextPrice - alert.targetPrice) > 0.000001);
      draggingAlertId = null;
      draggingAlertPrice = null;
      snapInfo = null;
      try { (e.target as HTMLElement)?.releasePointerCapture?.(e.pointerId); } catch (_) {}

      if (shouldUpdate && nextPrice !== null) {
        // Lepas jeda evaluasi setelah koordinat baru selesai dipersist agar tidak memicu evaluasi prematur
        void Promise.resolve(alertService.updateAlert(alertId, { targetPrice: nextPrice }))
          .catch(() => {})
          .finally(() => {
            alertService.setAlertDragPaused(alertId, false);
          });
      } else {
        alertService.setAlertDragPaused(alertId, false);
      }
    }
  }

  function handleAlertPointerCancel(e: PointerEvent, alert: PriceAlert) {
    if (draggingAlertId === alert.id) {
      const alertId = alert.id;
      draggingAlertId = null;
      draggingAlertPrice = null;
      snapInfo = null;
      try { (e.target as HTMLElement)?.releasePointerCapture?.(e.pointerId); } catch (_) {}
      // Drag dibatalkan: buang harga sementara dan pastikan alert tidak tertahan di pausedAlertIds
      alertService.setAlertDragPaused(alertId, false);
    }
  }
  /**
   * Mendeteksi apakah klik kanan berada pada sumbu harga (kanan) atau sumbu waktu (bawah)
   * milik sel Vela yang ditargetkan agar menu axis bawaan Vela tetap bisa diakses tanpa tumpang tindih.
   */
  function isContextMenuOnAxis(e: MouseEvent): boolean {
    const target = e.target as HTMLElement | null;
    const allCells = controller.getAllCells();
    const matchedCell =
      allCells.find((c: any) => {
        const hostEl: HTMLElement | null = c?.host || c?.chart?.host || c?.container || null;
        return Boolean(hostEl && target && hostEl.contains(target));
      }) ||
      controller.getActiveCell();

    const hostEl: HTMLElement | null =
      (matchedCell as any)?.host ||
      (matchedCell as any)?.chart?.host ||
      target?.closest?.('.vela-widget, .vela-cell, .vela-chart-host') ||
      chartContainer;
    const rect = hostEl?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return false;

    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    const native = (matchedCell as any)?.chart?.renderer?.renderer || (matchedCell as any)?.chart?.renderer;
    const input = native?.input;
    if (input && typeof input.regionAt === 'function') {
      try {
        const region = input.regionAt(x, y);
        if (typeof region === 'string' && region.length > 0) {
          return region === 'price' || region === 'time';
        }
      } catch (_) {}
    }

    // Fallback konvensi batas sumbu Vela (PRICE_AXIS_W = 60, TIME_AXIS_H = 26)
    return x > rect.width - 60 || y > rect.height - 26;
  }

  function openCustomContextMenu(e: MouseEvent) {
    contextMenuX = e.clientX;
    contextMenuY = e.clientY;
    contextMenuPrice = priceScaleOverlayController.getPriceFromClientY(e.clientY);
    contextMenuTickSize = controller.getActiveTickSize();
    contextMenuTime = Date.now();
    contextMenuDrawingsCount = chartDrawingController.getSnapshot().activeDrawings.length;
    contextMenuIndicatorsCount = controller.getActiveIndicators().length;
    isContextMenuScalePriceOnly = controller.isScalePriceOnlyEnabled();
    isContextMenuOpen = true;
  }

  /**
   * Intercept klik kanan di fase capture pada container Vela:
   * - Area body grafik: hentikan propagasi ke listener contextmenu bawaan Vela dan tampilkan menu terpadu trawangan.
   * - Area sumbu harga/waktu: biarkan menu axis bawaan Vela terbuka sendiri tanpa tumpang tindih.
   */
  function handleChartContainerContextMenuCapture(e: MouseEvent) {
    if (isContextMenuOnAxis(e)) {
      isContextMenuOpen = false;
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    openCustomContextMenu(e);
  }

  function handleContainerContextMenu(e: MouseEvent) {
    const target = e.target as Node | null;
    // Klik kanan di dalam chartContainer sudah ditangani penuh pada fase capture (body -> menu trawangan, axis -> menu Vela)
    if (chartContainer && target && chartContainer.contains(target)) {
      return;
    }
    e.preventDefault();
    openCustomContextMenu(e);
  }

  function handleContainerDblClick(e: MouseEvent) {
    const target = e.target as HTMLElement | null;
    if (target?.closest('button') || target?.closest('.alert-line-badge') || target?.closest('.floating-thesis-card')) {
      return;
    }

    const rect = chartContainer?.getBoundingClientRect();
    if (!rect) return;
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    const cell = controller.getActiveCell();
    const native = cell?.chart?.renderer?.renderer || cell?.chart?.renderer;
    const input = native?.input;
    const coords = typeof input?.deps?.getCoords === 'function' ? input.deps.getCoords() : native?.coords;

    let isAxis = false;
    if (input && typeof input.regionAt === 'function') {
      try {
        const region = input.regionAt(x, y);
        if (region === 'price' || region === 'time') {
          isAxis = true;
        }
      } catch (_) {}
    }

    if (!isAxis && coords) {
      if ((typeof coords.width === 'number' && x > coords.width) || (typeof coords.height === 'number' && y > coords.height)) {
        isAxis = true;
      }
    }

    if (isAxis) {
      controller.fitChart();
    } else {
      chartDrawingController.handleDrawingDblClick();
    }
    // Deteksi reset tinggi pane setelah double-click separator
    controller.capturePaneLayoutIfChanged();
    if (dblClickPaneCaptureTimer) {
      clearTimeout(dblClickPaneCaptureTimer);
    }
    dblClickPaneCaptureTimer = setTimeout(() => {
      dblClickPaneCaptureTimer = null;
      controller.capturePaneLayoutIfChanged();
    }, 0);
  }

  /**
   * Merender screenshot kanvas WebGL2 beserta overlay anotasi DOM & trading plan (#95, #135).
   */
  export function getChartScreenshotCanvas(scope: 'active' | 'all' = 'active', thesisLayout?: SnapshotThesisLayout): HTMLCanvasElement | null {
    const baseCanvas = controller.getScreenshotCanvas(scope);
    if (!baseCanvas) return null;
    if (!chartContainer) return baseCanvas;

    const currentTheme = resolveThemeConfig(themePreset);

    return renderScreenshotCanvasWithOverlay({
      baseCanvas,
      containerWidth: chartContainer.clientWidth || baseCanvas.width,
      containerHeight: chartContainer.clientHeight || baseCanvas.height,
      drawingPriceBadges,
      showDrawingPriceLabels,
      activePlans: scopedActivePlans.filter((p) => !(p as { hidden?: boolean }).hidden),
      showThesisCards,
      thesisLayout,
      cardGeometries: thesisCardGeometries,
      getPriceY: (p) => getPriceY(p),
      formatPrice: (p) => formatPrice(p),
      themeConfig: currentTheme
    });
  }
  /**
   * Mengambil harga terakhir di bawah kursor untuk pembuatan alert cepat (Alt+A).
   */
  export function getLastHoveredPrice(): number | null {
    if (lastPointerClientY !== null) {
      const livePrice = priceScaleOverlayController.getPriceFromClientY(lastPointerClientY);
      if (livePrice !== null) {
        lastHoveredPrice = livePrice;
        return livePrice;
      }
    }
    return lastHoveredPrice;
  }
  /**
   * Membuka dialog pengaturan bawaan renderer Vela pada sel aktif.
   */
  export function openChartSettings(section: string = 'Symbol'): void {
    const cell = controller.getActiveCell();
    const r = cell?.chart?.renderer?.renderer || cell?.chart?.renderer;
    if (r?.openSettings) r.openSettings(section);
    else if (r?.openSettingsDialog) r.openSettingsDialog(section);
  }

  /**
   * Menggeser viewport chart ke timestamp target (dan bila `endTimeMs` diberikan untuk Trade Plan
   * historis, memuat histori candle bila perlu serta membingkai seluruh rentang stage plan).
   */
  export async function focusTimestamp(timestampMs: number, endTimeMs?: number): Promise<void> {
    if (typeof endTimeMs === 'number') {
      await loadHistoricalBarsToCover(timestampMs);
      focusCameraOnTimestamp(timestampMs, endTimeMs);
      return;
    }
    focusCameraOnTimestamp(timestampMs);
  }

  function syncInkCanvasSize() {
    if (gestureInkCanvas && chartContainer) {
      const rect = chartContainer.getBoundingClientRect();
      if (gestureInkCanvas.width !== rect.width || gestureInkCanvas.height !== rect.height) {
        gestureInkCanvas.width = rect.width;
        gestureInkCanvas.height = rect.height;
      }
    }
  }

  function renderLiveInk() {
    if (!gestureInkCanvas) return;
    const ctx = gestureInkCanvas.getContext('2d');
    if (!ctx) return;

    const points = chartDrawingController.getLiveGestureStroke();
    if (points.length < 2) return;

    ctx.clearRect(0, 0, gestureInkCanvas.width, gestureInkCanvas.height);

    ctx.save();
    ctx.strokeStyle = '#38bdf8';
    ctx.fillStyle = '#38bdf8';
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = 'rgba(56, 189, 248, 0.6)';
    ctx.shadowBlur = 8;

    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);

    for (let i = 1; i < points.length; i++) {
      const xc = (points[i - 1].x + points[i].x) / 2;
      const yc = (points[i - 1].y + points[i].y) / 2;
      ctx.quadraticCurveTo(points[i - 1].x, points[i - 1].y, xc, yc);
    }
    ctx.lineTo(points[points.length - 1].x, points[points.length - 1].y);
    ctx.stroke();

    const last = points[points.length - 1];
    ctx.beginPath();
    ctx.arc(last.x, last.y, 3.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function clearLiveInk() {
    if (!gestureInkCanvas) return;
    const ctx = gestureInkCanvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, gestureInkCanvas.width, gestureInkCanvas.height);
    }
  }

  function resetVelaDragState() {
    if (!chartContainer) return;
    try {
      const canvases = chartContainer.querySelectorAll('canvas');
      for (const c of canvases) {
        c.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, cancelable: true }));
        c.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true }));
      }
    } catch (_) {}
  }

  function handleGesturePointerDown(e: PointerEvent) {
    scheduleBadgePositionUpdate();
    chartDrawingController.dismissGestureHUD();
    if (isGestureActive && e.button === 0 && chartContainer) {
      syncInkCanvasSize();
      isDrawingGestureStroke = true;
      const rect = chartContainer.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      chartDrawingController.startGestureStroke(x, y);
      renderLiveInk();
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      e.stopPropagation();
      e.preventDefault();
    }
  }

  function handleGesturePointerMove(e: PointerEvent) {
    scheduleBadgePositionUpdate();
    if (isDrawingGestureStroke && chartContainer) {
      const rect = chartContainer.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      chartDrawingController.addGesturePoint(x, y);
      renderLiveInk();
      e.stopPropagation();
      e.preventDefault();
    }
  }

  function handleGesturePointerUp(e: PointerEvent) {
    if (isDrawingGestureStroke && chartContainer) {
      isDrawingGestureStroke = false;
      const rect = chartContainer.getBoundingClientRect();

      const wicks: Array<{ highY: number; lowY: number }> = [];
      for (const c of cachedCandles.slice(-60)) {
        const hy = getPriceY(c.high);
        const ly = getPriceY(c.low);
        if (hy !== null && ly !== null) {
          wicks.push({ highY: hy, lowY: ly });
        }
      }

      chartDrawingController.finishGestureStroke({
        canvasWidth: rect.width,
        canvasHeight: rect.height,
        wicks,
        wickSnapRadius: 20
      });

      clearLiveInk();
      isGestureActive = chartDrawingController.isGestureMode();
      try {
        (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
      } catch (_) {}
      resetVelaDragState();
      e.stopPropagation();
      e.preventDefault();
    }
  }

  function handleGesturePointerCancel(e: PointerEvent) {
    if (isDrawingGestureStroke) {
      isDrawingGestureStroke = false;
      chartDrawingController.cancelGestureStroke();
      clearLiveInk();
      isGestureActive = chartDrawingController.isGestureMode();
      try {
        (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
      } catch (_) {}
      resetVelaDragState();
      e.stopPropagation();
      e.preventDefault();
    }
  }

  function handleWindowKeyDown(e: KeyboardEvent) {
    // Tab candidate cycling saat Gesture HUD aktif
    if (e.key === 'Tab' && chartDrawingController.isGestureHUDActive()) {
      e.preventDefault();
      e.stopPropagation();
      chartDrawingController.cycleGestureCandidate();
      return;
    }

    // Esc cancel saat Gesture HUD aktif
    if (e.key === 'Escape' && chartDrawingController.isGestureHUDActive()) {
      e.preventDefault();
      e.stopPropagation();
      chartDrawingController.cancelGestureCreation();
      return;
    }

    // F2 membuka/menutup editor teks mengambang untuk drawing terpilih (Alt+T tetap milik DrawingToolbar).
    if (
      e.key === 'F2' &&
      !e.altKey &&
      !e.ctrlKey &&
      !e.metaKey &&
      !isEditableElement(e.target) &&
      selectedDrawing &&
      isSelectedTextCapable
    ) {
      e.preventDefault();
      e.stopPropagation();
      toggleTextPopover();
      return;
    }

    if (e.key === 'Shift') {
      const snap = chartDrawingController.getSnapshot().snapMode;
      const inverted = snap === 'off' ? 'strong' : 'off';
      chartDrawingController.setTemporarySnapMode(inverted);
    }
    // Transient hold tombol `~` (Backquote / Tilde)
    if (!isEditableElement(e.target) && (e.key === '`' || e.code === 'Backquote' || e.key === '~')) {
      chartDrawingController.setTransientGestureHold(true);
      isGestureActive = true;
      syncInkCanvasSize();
    }
  }

  function handleWindowKeyUp(e: KeyboardEvent) {
    if (e.key === 'Shift') {
      chartDrawingController.restoreOriginalSnapMode();
    }
    // Release transient hold saat tombol `~` atau `Shift+D` dilepas (jika sedang gaya hold)
    const isTilde = e.key === '`' || e.code === 'Backquote' || e.key === '~';
    const isShiftOrD = e.key === 'Shift' || e.key === 'd' || e.key === 'D' || e.code === 'KeyD';
    if (isTilde || (isShiftOrD && chartDrawingController.isHoldingGesture())) {
      chartDrawingController.setTransientGestureHold(false);
      isGestureActive = chartDrawingController.isGestureMode();
      resetVelaDragState();
    }
  }

  function handleCanvasPaste(e: ClipboardEvent) {
    if (isEditableElement(e.target)) return;
    const clipboardData = e.clipboardData;
    if (!clipboardData) return;
    const text = clipboardData.getData('text/plain') || clipboardData.getData('text');
    if (text && isTradingPlanText(text)) {
      e.preventDefault();
      onOpenTradePlanPaste?.(text);
    }
  }


  const isLightChartCanvas = $derived.by(() => {
    if (customChartBackground?.mode === 'solid' && customChartBackground.solidColor) {
      return !isDarkColor(customChartBackground.solidColor);
    }
    if (customChartBackground?.mode === 'gradient' && customChartBackground.gradientBottom) {
      return !isDarkColor(customChartBackground.gradientBottom);
    }
    if (customPalette?.enabled && customPalette.general?.background) {
      return !isDarkColor(customPalette.general.background);
    }
    return resolveThemeConfig(themePreset).mode === 'light';
  });

  const chartBackgroundStyle = $derived.by(() => {
    const cfg = resolveThemeConfig(themePreset);
    if (customChartBackground?.mode === 'gradient') {
      const top = customChartBackground.gradientTop || '#0F0F0F';
      const bottom = customChartBackground.gradientBottom || '#181A20';
      return `background: linear-gradient(180deg, ${top}, ${bottom});`;
    }
    if (customChartBackground?.mode === 'solid' && customChartBackground.solidColor) {
      return `background: ${customChartBackground.solidColor};`;
    }
    return `background: ${cfg.chart.background};`;
  });
</script>

<svelte:window
  onkeydown={handleWindowKeyDown}
  onkeyup={handleWindowKeyUp}
  onpointerup={handleWindowPointerRelease}
  onpointercancel={handleWindowPointerRelease}
/>

<div 
  bind:this={chartWrapperEl}
  class="chart-wrapper {isSelectingCutoff ? 'selecting-cutoff' : ''} {isHandpullActive ? 'handpull-mode' : ''} {isGestureActive ? 'gesture-mode' : ''}"
  data-custom-bg={customChartBackground?.mode === 'solid' || customChartBackground?.mode === 'gradient' ? 'true' : 'false'}
  style={chartBackgroundStyle}
  oncontextmenu={handleContainerContextMenu}
  onwheel={handleChartWrapperWheel}
  onpointerdown={handleChartWrapperPointerDown}
  onpointermove={handleChartWrapperPointerMove}
  onpointerup={handleChartWrapperPointerUp}
  onpaste={handleCanvasPaste}
  ondblclick={handleContainerDblClick}
  role="region"
  tabindex="-1"
  aria-label="Area Grafik Utama"
>
  <!-- Lapisan Watermark Keamanan Live Canvas (Diletakkan di lapisan belakang candlestick / z-index 0) -->
  {#if securityWatermark?.enabled && securityWatermark?.showOnLiveCanvas}
    {@const watermarkText = resolveSecurityWatermarkText(securityWatermark, userProfile)}
    <div
      class="live-security-watermark-overlay"
      style="opacity: {securityWatermark.opacity ?? 0.10}; pointer-events: none;"
      aria-hidden="true"
    >
      <span class="live-diagonal-watermark-text mono-nums">
        {watermarkText}
      </span>
    </div>
  {/if}

  <div bind:this={chartContainer} class="vela-container {isTradingOverlayDragging ? 'is-overlay-dragging' : ''}"></div>
  <canvas
    bind:this={gestureInkCanvas}
    class="gesture-ink-canvas {isGestureActive ? 'active' : ''}"
    onpointerdown={handleGesturePointerDown}
    onpointermove={handleGesturePointerMove}
    onpointerup={handleGesturePointerUp}
    onpointercancel={handleGesturePointerCancel}
  ></canvas>

  {#if isGestureActive}
    <div class="gesture-mode-hud mono-nums">
      <span class="gesture-hud-dot"></span>
      <span>GESTURE DRAW</span>
      <span class="gesture-hud-sub">Tahan goresan di kanvas</span>
    </div>
  {/if}

  {#if gestureCreationState}
    {@const active = gestureCreationState.candidates[gestureCreationState.candidateIndex]}
    {@const next = gestureCreationState.candidates.length > 1
      ? gestureCreationState.candidates[(gestureCreationState.candidateIndex + 1) % gestureCreationState.candidates.length]
      : null}
    <div class="gesture-candidate-hud mono-nums" role="status" aria-live="polite">
      <span class="gesture-candidate-tool">{active?.label || active?.tool}</span>
      <span class="gesture-candidate-actions">
        {#if next}
          (Tab: {next.label || next.tool} • Esc: Batalkan)
        {:else}
          (Esc: Batalkan)
        {/if}
      </span>
    </div>
  {/if}

  {#if (feedConnectionStatus.state === 'blocked' || feedConnectionStatus.state === 'stalled') && !isDismissedConnectionWarning}
    {@const feedWarningHeadline = getFeedConnectionHeadline(feedConnectionStatus)}
    {@const feedWarningHint = getFeedConnectionActionHint(feedConnectionStatus)}
    <div class="feed-connection-warning-banner obsidian-card" role="alert">
      <div class="warning-left">
        <WifiOff size={16} class="warning-icon" />
        <span class="warning-text">
          {$tr(feedWarningHeadline.jv, feedWarningHeadline.id, feedWarningHeadline.en)}
          {$tr(feedWarningHint.jv, feedWarningHint.id, feedWarningHint.en)}
        </span>
      </div>
      <div class="warning-actions">
        <button type="button" class="btn-switch-indodax" onclick={() => { onActiveCellChange?.({ symbol: symbol.toUpperCase().endsWith('IDR') ? symbol : 'BTCIDR', timeframe, providerId: 'indodax', persistProvider: true }); }}>{$tr('Ngalih menyang Indodax', 'Beralih ke Indodax', 'Switch to Indodax')}</button>
        <button type="button" class="btn-retry-feed" onclick={handleRetryFeedConnection}>{$tr('Coba Maneh', 'Coba Ulang', 'Retry')}</button>
        <button type="button" class="btn-dismiss-warning" title={$tr('Tutup', 'Tutup', 'Dismiss')} onclick={() => (isDismissedConnectionWarning = true)}><X size={14} /></button>
      </div>
    </div>
  {/if}

  {#if showAlertLines}
    {#each horizontalSymbolAlerts as a (a.id)}
      {@const isDragging = draggingAlertId === a.id}
      {@const displayPrice = isDragging && draggingAlertPrice ? draggingAlertPrice : a.targetPrice}
      {@const yPos = isDragging ? getPriceY(displayPrice) : (a.id in alertYPositions ? alertYPositions[a.id] : getPriceY(displayPrice))}
      {@const tone = resolveAlertLineTone(a)}
      {#if yPos !== null && yPos >= 0}
        <div class="chart-alert-line tone-{tone} {a.triggered ? 'triggered' : ''} {a.active ? 'active' : 'paused'} {isDragging ? 'is-dragging' : ''}" style="top: {yPos}px;">
          <div
            class="alert-line-badge mono-nums {isDragging ? 'dragging' : ''}"
            onpointerdown={(e) => handleAlertPointerDown(e, a)}
            onpointermove={(e) => handleAlertPointerMove(e, a)}
            onpointerup={(e) => handleAlertPointerUp(e, a)}
            onpointercancel={(e) => handleAlertPointerCancel(e, a)}
            ondblclick={(e) => {
              e.stopPropagation();
              onRequestEditAlert?.(a);
            }}
            title="Tahan & geser untuk mengubah harga (Double-click untuk sunting)"
          >
            <Bell size={9} class="badge-bell" />
            <span class="badge-price">{priceScaleOverlayController.formatPriceWithQuote(displayPrice)}</span>
            {#if isDragging && snapInfo?.snapped}
              <span class="badge-snap-tag mono-nums">MAGNET: {snapInfo.type?.toUpperCase()}</span>
            {/if}
            {#if a.label}<span class="badge-lbl">{a.label}</span>{/if}
            <button
              type="button"
              class="badge-edit-btn"
              title="Sunting Alert"
              onclick={(e) => {
                e.stopPropagation();
                onRequestEditAlert?.(a);
              }}
            >
              <Edit3 size={9} />
            </button>
            <button
              type="button"
              class="badge-del-btn"
              title="Hapus Alert"
              onclick={(e) => {
                e.stopPropagation();
                alertService.deleteAlert(a.id);
              }}
            >
              <X size={9} />
            </button>
          </div>
        </div>
      {/if}
    {/each}
  {/if}

  {#if draggingAlertId && snapInfo?.snapped && snapInfo.candleY !== undefined}
    <div
      class="snap-halo-indicator"
      style="top: {snapInfo.candleY}px; {snapInfo.candleX !== undefined ? `left: ${snapInfo.candleX}px; margin-left: -7px;` : 'right: 80px;'}"
      title="Magnet terkunci ke {snapInfo.type?.toUpperCase()}: {formatPrice(snapInfo.price)}"
    >
      <div class="snap-halo-dot"></div>
      <div class="snap-halo-pulse"></div>
    </div>
  {/if}

  {#if executionBridgeEnabled && providerId !== 'bitunix-cfd'}
    {#if ChartTradingOverlayComponent}
      <ChartTradingOverlayComponent
        {symbol}
        {providerId}
        visible={brokerShowChartLines}
        instantDrag={brokerInstantDrag}
        oneClickOrder={brokerOneClickOrder}
        {overlayTick}
        getCandles={() => controller.getActiveBars() ?? cachedCandles}
        onDraggingChange={(active: boolean) => (isTradingOverlayDragging = active)}
        onLog={onBrokerLog}
      />
    {/if}
    {#if FloatingQuickTradeBarComponent}
      <FloatingQuickTradeBarComponent
        {symbol}
        currentPrice={livePrice}
        visible={brokerFloatingQuickTrade}
        oneClickOrder={brokerOneClickOrder}
        onLog={onBrokerLog}
      />
    {/if}
  {/if}

  {#if showDrawingPriceLabels}
    {#each drawingPriceBadges as badge (badge.id)}
      {@const yPos = drawingBadgeYPositions[badge.id] ?? null}
      {#if yPos !== null && yPos >= 0}
        <div class="price-scale-badge-item mono-nums" style="top: {yPos}px; background-color: {badge.bgColor || badge.color}; color: #ffffff; border: 1px solid {badge.color}66;" title="{badge.title || badge.label}: {badge.label || formatPrice(badge.price)}">
          {#if badge.title}<span class="badge-tag">{badge.title}</span>{/if}
          <span class="badge-num">{badge.label || formatPrice(badge.price)}</span>
        </div>
      {/if}
    {/each}
  {/if}

  {#if showIndicatorPriceLabels}
    {#each indicatorPriceBadges as badge (badge.id)}
      {@const yPos = indicatorBadgeYPositions[badge.id] ?? null}
      {#if yPos !== null && yPos >= 0}
        <div class="price-scale-badge-item indicator-badge mono-nums" style="top: {yPos}px; border-left: 3px solid {badge.color}; background-color: {badge.bgColor || '#0f172a'}; color: {badge.color}; border-top: 1px solid rgba(255,255,255,0.08); border-bottom: 1px solid rgba(255,255,255,0.08);" title="{badge.title || badge.label}: {badge.label || formatPrice(badge.price)}">
          {#if badge.title}<span class="badge-tag">{badge.title}</span>{/if}
          <span class="badge-num">{badge.label || formatPrice(badge.price)}</span>
        </div>
      {/if}
    {/each}
  {/if}

  {#if isSelectingCutoff}
    {#if cutlineX !== null}
      <div class="replay-future-curtain" style="left: {cutlineX}px;"></div>
      <div class="vertical-cutline" style="left: {cutlineX}px;">
        <div class="cutline-scissors-badge obsidian-card mono-nums" style="top: {Math.max(48, Math.min((cutlineY ?? 80) - 28, 420))}px;">
          <Scissors size={12} class="badge-cut-icon" />
          <span>{hoveredBarDateText || 'Klik lilin untuk potong'}</span>
          {#if hoveredBarPriceText}
            <span class="cutline-price-tag">{hoveredBarPriceText}</span>
          {/if}
        </div>
      </div>
    {/if}
  {/if}

  <!-- Docked Thesis Preview (ADR-0032): Kartu tesis tidak lagi melayang di atas kanvas WebGL2 -->

  <!-- Akses 1: Bilah Aksi Objek Gambar Terpilih (Apply / Save As / Overwrite / Rename / Delete) -->
  {#if selectedDrawing && selectedDrawing.type && !isGestureActive && !isSelectingCutoff}
    <div
      class="selected-drawing-bar"
      role="toolbar"
      tabindex="-1"
      aria-label={$tr('Aksi Objek Gambar Terpilih', 'Aksi Objek Gambar Terpilih', 'Selected Drawing Actions')}
      onclick={(e) => e.stopPropagation()}
      onpointerdown={(e) => e.stopPropagation()}
    >
      <span class="sdb-tool-pill">{selectedDrawingLabel}</span>
      <div class="sdb-divider"></div>

      <div class="sdb-template-anchor">
        <button
          type="button"
          class="sdb-btn {isSelectedTemplatesOpen ? 'active' : ''}"
          title={$tr('Template Gambar', 'Template Gambar', 'Drawing Templates')}
          onclick={(e) => {
            e.stopPropagation();
            isSelectedTemplatesOpen = !isSelectedTemplatesOpen;
            if (isSelectedTemplatesOpen) isSelectedTextSettingsOpen = false;
          }}
        >
          <LayoutTemplate size={12} />
          <span>{$tr('Template', 'Template', 'Templates')}</span>
        </button>

        {#if isSelectedTemplatesOpen}
          <div class="sdb-popover-wrap">
            <DrawingTemplatePopover
              mode="manage"
              toolType={selectedDrawing.type}
              toolLabel={selectedDrawingLabel}
              drawing={selectedDrawing}
              onApplyTemplate={(tpl) => {
                if (selectedDrawing?.id) {
                  chartDrawingController.applyTemplateToDrawing(selectedDrawing.id, tpl);
                }
                isSelectedTemplatesOpen = false;
              }}
              onClose={() => (isSelectedTemplatesOpen = false)}
            />
          </div>
        {/if}
      </div>

      {#if isSelectedTrendlineAlertable}
        <button
          type="button"
          class="sdb-btn {selectedDrawingAlerts.length > 0 ? 'has-alert' : ''}"
          title={$tr('Pasang Alert nang Trendline', 'Pasang Alert pada Trendline', 'Add Alert on Trendline')}
          onclick={(e) => {
            e.stopPropagation();
            if (selectedDrawing) {
              onRequestCreateTrendlineAlert?.(symbol, selectedDrawing);
            }
          }}
        >
          <Bell size={12} />
          <span>
            {$tr('Alert Trendline', 'Pasang Alert', 'Add Alert')}
          </span>
          {#if selectedDrawingAlerts.length > 0}
            <span class="sdb-alert-badge mono-nums">{selectedDrawingAlerts.length}</span>
          {/if}
        </button>
      {/if}
    </div>
  {/if}

  <!-- Satu pintu editor teks mengambang menempel pada `.vela-dpop` -->
  {#if isSelectedTextSettingsOpen && selectedDrawing && isSelectedTextCapable && !isGestureActive && !isSelectingCutoff}
    <div
      bind:this={textPopoverAnchorEl}
      class="drawing-text-floating-anchor"
      style="left: {textPopoverPos.left}px; top: {textPopoverPos.top}px;"
      data-placement={textPopoverPos.placement}
    >
      <DrawingTextPopover
        drawing={selectedDrawing}
        toolLabel={selectedDrawingLabel}
        drawingText={selectedDrawingText}
        defaultFontSize={fontSize}
        focusTrigger={textPopoverFocusTrigger}
        onUpdateText={(patch) => {
          if (selectedDrawing?.id) {
            chartDrawingController.updateDrawingText(selectedDrawing.id, patch);
          }
        }}
        onClose={(returnFocus) => closeTextPopover(returnFocus)}
      />
    </div>
  {/if}

  <ChartContextMenu
    isOpen={isContextMenuOpen}
    x={contextMenuX}
    y={contextMenuY}
    {symbol}
    {providerId}
    price={contextMenuPrice}
    tickSize={contextMenuTickSize}
    time={contextMenuTime}
    selectedDrawing={selectedDrawing}
    activeDrawingTool={currentActiveDrawingTool}
    drawingsCount={contextMenuDrawingsCount}
    indicatorsCount={contextMenuIndicatorsCount}
    hasVolumeOverlay={showVolume}
    areIndicatorsHidden={controller.areAllIndicatorsHidden()}
    onApplyDrawingTemplate={(drawingId, tpl) => {
      chartDrawingController.applyTemplateToDrawing(drawingId, tpl);
    }}
    onSelectActiveTemplate={(toolType, templateId) => {
      drawingTemplateService.setActiveTemplateForTool(toolType, templateId);
    }}
    onCreateAlert={() => { if (contextMenuPrice) onRequestCreateAlert?.(symbol, contextMenuPrice); isContextMenuOpen = false; }}
    onCreateTrendlineAlert={(drawing) => { onRequestCreateTrendlineAlert?.(symbol, drawing); isContextMenuOpen = false; }}
    onDrawHorizontalLine={() => { chartDrawingController.setTool('hline'); isContextMenuOpen = false; }}
    onResetChartScale={() => controller.fitChart()}
    scalePriceOnly={isContextMenuScalePriceOnly}
    onToggleScalePriceOnly={() => {
      controller.toggleScalePriceOnly();
      isContextMenuScalePriceOnly = controller.isScalePriceOnlyEnabled();
    }}
    onRemoveAllDrawings={() => { void chartDrawingController.clearAll(); }}
    onToggleHideAllIndicators={() => { controller.toggleAllIndicatorsVisibility(); }}
    onRemoveAllIndicators={() => { controller.clearAllIndicators(); }}
    onOpenSettings={onRequestOpenSettings}
    onClose={() => (isContextMenuOpen = false)}
  />

  <!-- Strip Kalender Makroekonomi & Hairline Vertikal Halus di atas Sumbu Waktu -->
  <MacroEventStripOverlay
    events={visibleMacroEvents}
    {overlayTick}
    {timezone}
    isLightCanvas={isLightChartCanvas}
  />

  <!-- Bilah Toolbar Preset Rentang Waktu (1D, 5D, 1M, 3M, 6M, YTD, 1Y, ALL) -->
  <div class="chart-viewport-footer-presets">
    <RangePresetBar {controller} />
  </div>
</div>
