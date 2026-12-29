<script lang="ts">
  import { onMount, onDestroy, untrack, tick } from 'svelte';
  import Header from '../lib/components/Header.svelte';
  import Chart, { type ChartViewHandle } from '../lib/components/Chart.svelte';
  import type { ChartSessionController } from '../lib/services/chartSessionController';
  import DrawingToolbar from '../lib/components/DrawingToolbar.svelte';
  import WatchlistPanel from '../lib/components/WatchlistPanel.svelte';
  import StatusBar from '../lib/components/StatusBar.svelte';
  import TimeframeQuickBar from '../lib/components/TimeframeQuickBar.svelte';
  import AlertNotificationToast from '../lib/components/AlertNotificationToast.svelte';
  import SnapshotToast, { type SnapshotToastData } from '../lib/components/SnapshotToast.svelte';
  import RightDockRail from '../lib/components/RightDockRail.svelte';
  import { loadLazyComponent, getCachedComponent } from '../lib/utils/lazyComponent';
  import { diagnosticLogger, type DiagnosticLogSource } from '../lib/services/diagnosticLogService';
  import { brokerSessionStore } from '../lib/services/brokerSessionStore';
  import { setAppLanguage, tr } from '../lib/i18n';
  import type {
    TradePlanActivationRequest,
    ApplyPlanFromTabOptions,
    UpdatePlanFromTabOptions
  } from '../lib/services/tradePlanFormService';
  import {
    adjustPanelWidthByKeyboard,
    startEdgeResizeSession,
    type EdgeResizeSession
  } from '../lib/services/panelResizeHelper';
  import type { ParsedTradingPlan } from '../lib/services/planParserService';
  import { getAdaptiveTickSize } from '../lib/services/priceSnapService';
  import { formatPriceWithQuoteSymbol } from '../lib/services/priceScaleLabelService';
  import type { MarketSession } from '../lib/services/marketSessionService';
  import { resolveInstrumentIdentity } from '../lib/services/instrumentIdentity';
  import {
    type SnapshotOptions
  } from '../lib/services/chartSnapshotService';
  import { isTauriEnvironment } from '../lib/utils/tauriEnv';
  import { alertService } from '../lib/services/alertService';
  import { pineAlertBridge } from '../lib/services/pineAlertBridge';
  import { workspaceShellService, type WorkspaceShellState } from '../lib/services/workspaceShellService';
  import {
    getFavoriteTools,
    hydrateDrawingToolsFromPersistence,
    toggleFavoritesBarVisible,
  } from '../lib/services/drawingToolsService';
  import {
    ensureNotificationPermission,
    extractNotificationChannelsConfig,
  } from '../lib/services/systemNotificationService';
  import {
    cancelPendingCloudRelaySync,
    extractCloudRelayConfig,
    isCloudRelayAutoSyncHeld,
    isValidCloudRelayConfig,
    runStartupPullBeforeAutoSync,
    setCloudRelayAutoSyncHeld,
    syncHorizontalAlertsToRelay,
  } from '../lib/services/cloudAlertRelayService';
  import { marketFeed } from '../lib/services/market';
  import { ActiveInstrumentContext } from '../lib/services/activeInstrumentContext';
  import { replaySession, type ReplaySnapshot } from '../lib/services/replay';
  import { commandDispatcher } from '../lib/services/commandDispatcher';
  import { chartDrawingController, isSameSymbol } from '../lib/services/chartDrawingController';
  import { resolveSavedPlanHistoricalAnchor } from '../lib/services/tradingPlanLifecycle';
  import { drawingTemplateService } from '../lib/services/drawingTemplateService';
  import { canonicalizeMacroIndexSymbol } from '../lib/services/macroIndexCatalog';
  import { WorkspaceSession, type WorkspaceSessionState } from '../lib/services/workspaceSession';
  import { handleWindowCloseRequest } from '../lib/services/workspaceLifecycle';
  import { isSectionToken, isSymbolInWatchlist, toggleSymbolInWatchlist } from '../lib/services/watchlistUtils';
  import { watchlistRegistry } from '../lib/services/watchlistRegistryService';
  import { formatMultiChartLayoutLabel } from '../lib/utils/workspaceLayoutMeta';
  import type {
    TickerInfo,
    Timeframe,
    ActiveIndicatorInfo,
    DrawingToolType,
    SnapMode,
    MultiChartSyncConfig,
    WorkspaceMode,
    AppSettings,
    ColorModePreference,
    ThemePresetId,
    StrategyPerformanceSummary,
    PriceAlert
  } from '../lib/types/market';
  import { storage } from '../lib/services/persistence';
  import {
    readClampedPanelWidth,
    readMutedIndicatorAlertKeys,
    saveMutedIndicatorAlertKeys
  } from '../lib/services/persistence/uiPreferencesHelper';
  import { chartTabsService, type ChartTabItem } from '../lib/services/chartTabsService';
  import { macroEventsService } from '../lib/services/macroEventsService';
  import type { LegacySettingsTabId } from '../lib/settings/settingsRegistry';
  import { derivativesTelemetryService } from '../lib/services/market/derivativesTelemetryService';
  import type { McpSourceTag } from '../lib/services/mcpBridgeService';
  import { mcpBootFacade } from '../lib/services/mcpBootFacade';
  import { timelineMarksController } from '../lib/services/timelineMarksController';
  import {
    THEME_PRESETS,
    UI_FONT_OPTIONS,
    MONO_FONT_OPTIONS,
    DENSITY_OPTIONS,
    resolveEffectiveThemeColors,
    resolveEffectiveThemePreset,
    resolveEffectiveChartThemePreset,
    resolveThemeConfig,
    generateChartThesisThemeTokens,
    isBuiltInTheme,
    registerUserThemes,
    getNextColorMode
  } from '../lib/constants/themes';
  import {
    resolveThemeState,
    transitionThemeState,
    assembleThemeCssBundle,
    applyThemeCssBundle
  } from '../lib/services/themeEngine';
  import {
    DEFAULT_APP_SETTINGS,
    DEFAULT_SYNC_CONFIG,
    resolveAppSettings
  } from '../lib/constants/defaults';
  import {
    generateVelaThemeTokens,
    isDarkColor,
    withAlpha,
    deriveSurfaceColor
  } from '../lib/utils/colorUtils';
  import {
    getNextFavoriteTimeframe,
    isSubMinuteTimeframe,
    supportsSubMinuteTimeframe,
  } from '../lib/utils/timeframeAdapter';

  import { X, TrendingUp, Sparkles, Layers } from '@lucide/svelte';
  import { updateService } from '../lib/services/updateService';

  // ─── Core Market & Navigation State (Dikelola ActiveInstrumentContext) ───
  const activeInstrumentContext = new ActiveInstrumentContext({
    initialState: {
      symbol: 'BTCUSDT',
      providerId: 'binance',
      timeframe: '1m',
    },
    onSubMinuteFallback: (effectiveTf) => {
      sessionController?.setTimeframe(effectiveTf);
    },
    onLog: (msg, level, source) =>
      addSystemLog(msg, level || 'info', source as DiagnosticLogSource | undefined),
  });
  let activeSymbol = $state(activeInstrumentContext.getState().symbol);
  let activeTimeframe = $state<Timeframe>(activeInstrumentContext.getState().timeframe);
  let currentLayout = $state('1');
  let ticker = $state<TickerInfo | null>(null);
  let activeProviderId = $state(activeInstrumentContext.getState().providerId);
  let activePriceStyle = $state<string>('candles');
  let cfdPriceSide = $state<'bid' | 'ask'>('bid');
  let cfdQuote = $state<{ symbol: string; bid: number; ask: number; spread: number; time: number } | null>(null);
  let lastCfdQuoteKey = '';

  $effect(() => {
    const nextKey = `${activeProviderId}:${activeSymbol}`;
    if (nextKey !== lastCfdQuoteKey) {
      lastCfdQuoteKey = nextKey;
      cfdQuote = null;
    }
  });

  // Dual Workspace Mode: 'terminal' vs 'pine'
  let workspaceMode = $state<WorkspaceMode>('terminal');
  let isPageMounted = $state(false);
  let isPersistenceBootstrapped = $state(false);
  let chartDirtyTick = $state(0);

  // Multi-Chart Sync State
  let syncConfig = $state<MultiChartSyncConfig>({ ...DEFAULT_SYNC_CONFIG });

  // Settings & Preferences State
  let appSettings = $state<AppSettings>({ ...DEFAULT_APP_SETTINGS });

  // System Theme Bridge State (#148)
  let systemIsDark = $state(true);

  // Tema preset efektif yang mengharmonisasikan preferensi pengguna dengan tema OS sistem
  const effectiveThemePreset = $derived(
    resolveEffectiveThemePreset(
      appSettings.colorModePreference ?? 'system',
      systemIsDark,
      appSettings.themePreset ?? 'signature',
      appSettings.activeDarkPreset ?? 'signature',
      appSettings.activeLightPreset ?? 'red_folder'
    )
  );

  // Tema kanvas grafik efektif (dapat didecouple dari tema aplikasi) (#149, ADR-0019)
  const effectiveChartThemePreset = $derived(
    resolveEffectiveChartThemePreset(
      appSettings.syncChartWithAppTheme ?? true,
      effectiveThemePreset,
      appSettings.chartThemePreset ?? 'signature',
      appSettings.colorModePreference ?? 'system',
      systemIsDark,
      appSettings.activeDarkChartPreset,
      appSettings.activeLightChartPreset
    )
  );

  // Daftarkan preset pengguna ke runtime tema secara reaktif (#149)
  $effect(() => {
    registerUserThemes(appSettings.savedUserThemes || []);
  });

  // Sinkronisasi bahasa reaktif (default 'jv' Jawa Ngoko Arekan)
  $effect(() => {
    setAppLanguage(appSettings.language ?? 'jv');
  });

  // Jika fitur Broker Execution Bridge dimatikan saat tab 'order' sedang terbuka, kembalikan ke 'watchlist'
  $effect(() => {
    if (!appSettings.executionBridgeEnabled && shellState.activeRightDockTab === 'order') {
      workspaceShellService.openRightDockTab('watchlist');
    }
  });

  // Pasang host MCP secara lazy saat pengguna membuka tab Rembug meskipun Local MCP Bridge server OFF
  $effect(() => {
    if (isPageMounted && shellState.isRightDockOpen && shellState.activeRightDockTab === 'chat') {
      void mcpBootFacade.ensureAttached();
    }
  });

  // Sinkronisasi preferensi eksekusi opt-in ke BrokerSessionStore
  $effect(() => {
    const bridgeActive = Boolean(appSettings.executionBridgeEnabled);
    const selectedBroker = appSettings.activeBrokerId ?? 'binance';
    const audioEnabled = appSettings.brokerAudioFeedback !== false;
    const autoApplyProtection = Boolean(appSettings.brokerAutoApplyProtection);
    const defaultProtection = appSettings.brokerDefaultProtection;
    untrack(() => {
      brokerSessionStore.setPreferences({
        bridgeActive,
        selectedBroker,
        audioEnabled,
        autoApplyProtection,
        defaultProtection,
      });
    });
  });

  let brokerExecutionToast = $state<{ id: string; message: string; kind: string } | null>(null);
  let favoritesHintToast = $state<string | null>(null);
  let favoritesHintTimer: ReturnType<typeof setTimeout> | null = null;
  let brokerToastTimer: ReturnType<typeof setTimeout> | null = null;

  function handleCycleColorMode() {
    const patch = transitionThemeState(appSettings, { type: 'CYCLE_COLOR_MODE' }, { systemIsDark });
    handleUpdateSettings(patch);
  }

  // Reaktif Sinkronisasi Tema, Token Vela, & Tipografi ke Elemen Root DOM via Deep Theme Engine
  $effect(() => {
    if (typeof document !== 'undefined') {
      const bundle = assembleThemeCssBundle(appSettings, { systemIsDark });
      applyThemeCssBundle(document, bundle);
    }
  });

  // Sinkronisasi ter-throttle konteks live terminal ke Rust MCP Live State Mirror
  let mcpLastChartKey = '';
  let mcpLastPlansSig = '';
  let mcpLastWorkspaceId = '';
  let mcpLastClosedBarTime: number | null = null;
  $effect(() => {
    const bars = sessionController ? sessionController.getActiveBars() : [];
    const activeCellIndex = sessionController ? sessionController.getActiveCellIndex() : 0;
    const closedBarTime = bars.length >= 2 ? (bars[bars.length - 2]?.time ?? null) : null;
    const chartKey = `${activeCellIndex}:${activeProviderId}:${activeSymbol}:${activeTimeframe}`;
    if (chartKey !== mcpLastChartKey || (closedBarTime !== null && closedBarTime !== mcpLastClosedBarTime)) {
      mcpLastChartKey = chartKey;
      mcpLastClosedBarTime = closedBarTime;
      mcpBootFacade.emitDomainEvent('resource_updated', 'trawangan://chart/active/state');
    }

    const plansSig = JSON.stringify((currentActivePlans || []).map((p: any) => `${p?.id}:${p?.entry}:${p?.stopLoss}`));
    if (plansSig !== mcpLastPlansSig) {
      mcpLastPlansSig = plansSig;
      mcpBootFacade.emitDomainEvent('resource_updated', 'trawangan://chart/active/plan');
    }

    const wsId = workspaceState.activeWorkspace?.id || '';
    if (wsId !== mcpLastWorkspaceId) {
      mcpLastWorkspaceId = wsId;
      mcpBootFacade.emitDomainEvent('resources_list_changed');
    }

    void activePriceStyle;
    void currentLayout;
    void activeIndicators;
    void activeDrawings;
    void ticker?.price;
    void appSettings.timezone;
    mcpBootFacade.scheduleSync();
  });


  // Panels & Modals Visibility State
  let isSettingsModalOpen = $state(false);
  let isIndicatorModalOpen = $state(false);
  let isSymbolSearchOpen = $state(false);
  let symbolSearchInitialQuery = $state('');
  let symbolSearchTriggerSource = $state<'keystroke' | 'explicit'>('explicit');
  let isTimeframeQuickBarOpen = $state(false);
  let timeframeQuickBarInitialInput = $state('');
  let isShortcutCheatsheetOpen = $state(false);
  let isDrawByHoldingModalOpen = $state(false);
  let isStartupTutorialOpen = $state(false);
  let planActivationRequest = $state<TradePlanActivationRequest | null>(null);
  let nextPlanActivationNonce = 0;
  let settingsInitialTab = $state<LegacySettingsTabId>('general');
  let isConsoleDrawerOpen = $state(false);

  // Docked Structural Shell Reactive States (Unified WorkspaceShell Deep Module)
  let shellState = $state<WorkspaceShellState>(workspaceShellService.getSnapshot());
  const workspaceSession = new WorkspaceSession({
    getChart: () => sessionController,
    plan: chartDrawingController,
    shell: workspaceShellService,
    readContext: () => ({
      symbol: activeSymbol,
      timeframe: activeTimeframe,
      layout: currentLayout,
      providerId: activeProviderId,
      showVolume: appSettings.showVolume ?? true,
      syncConfig: { ...syncConfig },
      fallbackIndicators: activeIndicators,
      activeRightDockPanel: shellState.isRightDockOpen ? shellState.activeRightDockTab : null,
    }),
    onProviderChange: (pId) => handleProviderChange(pId),
    onSymbolChange: (sym, providerHint) => handleSymbolChange(sym, providerHint),
    onTimeframeChange: (tf) => handleTimeframeChange(tf as Timeframe),
    onLayoutChange: (l) => handleLayoutChange(l),
    onSyncConfigChange: (cfg) => {
      syncConfig = { ...DEFAULT_SYNC_CONFIG, ...cfg };
    },
    onShowVolumeChange: (vol) => handleUpdateSettings({ showVolume: vol }),
    onPriceStyleChange: (style) => {
      activePriceStyle = style;
    },
    onCfdPriceSideChange: (side) => {
      cfdPriceSide = side;
    },
    onSyncIndicators: () => syncActiveIndicators(),
    onAutoSavePreferenceChange: (enabled) => {
      appSettings.autoSaveWorkspace = enabled;
      persistAppSettings();
    },
    onLog: (msg, lvl) => addSystemLog(msg, (lvl as any) || 'info'),
  });
  let workspaceState = $state<WorkspaceSessionState>(workspaceSession.getState());
  let chartSessionState = $state<{ session: MarketSession; sessionAvailable: boolean }>({
    session: 'regular',
    sessionAvailable: false,
  });
  let allAlerts = $state.raw<PriceAlert[]>(alertService.getAlerts());
  let chartTabs = $state<ChartTabItem[]>(chartTabsService.getTabs());
  let activeChartTabId = $state<string>(chartTabsService.getActiveTab()?.id || '');
  let unsubShell: (() => void) | null = null;
  let unsubInstrumentContext: (() => void) | null = null;
  let unsubWorkspaceSession: (() => void) | null = null;
  let unsubAlertsList: (() => void) | null = null;
  let unsubWatchlistRegistry: (() => void) | null = null;
  let unsubChartTabs: (() => void) | null = null;
  let detachMacroTimeline: (() => void) | null = null;
  let unlistenTvBridge: (() => void) | null = null;
  let stopPeriodicUpdateChecks: (() => void) | null = null;
  const pageManagedTimers = new Set<ReturnType<typeof setTimeout>>();
  let resizeDispatchTimer: ReturnType<typeof setTimeout> | null = null;
  let isPageDestroyed = false;

  function schedulePageTimeout(fn: () => void, delayMs: number): ReturnType<typeof setTimeout> {
    const timer = setTimeout(() => {
      pageManagedTimers.delete(timer);
      if (isPageDestroyed) return;
      fn();
    }, delayMs);
    pageManagedTimers.add(timer);
    return timer;
  }

  function scheduleResizeDispatch(delayMs = 40) {
    if (resizeDispatchTimer) {
      clearTimeout(resizeDispatchTimer);
      pageManagedTimers.delete(resizeDispatchTimer);
    }
    resizeDispatchTimer = schedulePageTimeout(() => {
      resizeDispatchTimer = null;
      window.dispatchEvent(new Event('resize'));
    }, delayMs);
  }

  function clearPageManagedTimers() {
    if (resizeDispatchTimer) {
      clearTimeout(resizeDispatchTimer);
      resizeDispatchTimer = null;
    }
    for (const timer of pageManagedTimers) {
      clearTimeout(timer);
    }
    pageManagedTimers.clear();
  }

  // Price Alerts Modals & Toast State
  let isCreateAlertModalOpen = $state(false);
  let createAlertSymbol = $state('BTCUSDT');
  let createAlertTargetPrice = $state<number | undefined>(undefined);
  let editingAlert = $state<PriceAlert | null>(null);
  let createAlertTrendlineDrawing = $state<any>(null);
  let triggeredAlertsToasts = $state<PriceAlert[]>([]);

  // Snapshot State (#94, #125)
  let snapshotToast = $state<SnapshotToastData | null>(null);
  let isSnapshotPreviewOpen = $state(false);
  let isSnapshotProcessing = $state(false);

  // Toast non-blocking saat agen AI (MCP eksternal atau Rembug in-app) melakukan mutasi chart/plan/alert
  let mcpMutationToast = $state<{
    message: string;
    source: McpSourceTag;
    hasMcpDrawings: boolean;
    hasChatDrawings: boolean;
  } | null>(null);
  let mcpMutationToastTimer: ReturnType<typeof setTimeout> | null = null;

  function showMcpMutationToast(message: string, source: McpSourceTag = 'mcp') {
    const drawings = (chartDrawingController.getSnapshot().activeDrawings || []) as any[];
    const hasMcpDrawings = drawings.some((d) => d?.metadata?.source === 'mcp');
    const hasChatDrawings = drawings.some((d) => d?.metadata?.source === 'chat');
    mcpMutationToast = { message, source, hasMcpDrawings, hasChatDrawings };
    if (mcpMutationToastTimer) {
      clearTimeout(mcpMutationToastTimer);
      pageManagedTimers.delete(mcpMutationToastTimer);
    }
    mcpMutationToastTimer = schedulePageTimeout(() => {
      mcpMutationToast = null;
      mcpMutationToastTimer = null;
    }, 6000);
  }

  function clearAiDrawingsFromCanvas(source: McpSourceTag | 'all' = 'mcp'): number {
    return mcpBootFacade.clearMcpDrawingsSync(source);
  }

  async function checkMcpEnabledFromTauri(): Promise<boolean> {
    if (!isTauriEnvironment()) return false;
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const status = await invoke<{ enabled?: boolean }>('get_mcp_status');
      return Boolean(status?.enabled);
    } catch {
      return false;
    }
  }

  function handleRequestCreateAlert(
    sym?: string,
    price?: number,
    alertToEdit?: PriceAlert | null,
    trendlineDrawing?: any
  ) {
    editingAlert = alertToEdit || null;
    createAlertTrendlineDrawing = alertToEdit ? null : (trendlineDrawing || null);
    createAlertSymbol = alertToEdit ? alertToEdit.symbol : (sym || activeSymbol);
    createAlertTargetPrice = alertToEdit ? alertToEdit.targetPrice : price;
    isCreateAlertModalOpen = true;
  }

  function handleDismissAlertToast(id: string) {
    triggeredAlertsToasts = triggeredAlertsToasts.filter((a) => a.id !== id);
  }

  function openRightPlanTab(opts?: {
    subMode?: TradePlanActivationRequest['subMode'];
    planId?: string | null;
    initialText?: string;
  }) {
    const wasPine = workspaceMode === 'pine';
    if (wasPine) {
      handleWorkspaceModeChange('terminal');
    }
    nextPlanActivationNonce += 1;
    planActivationRequest = {
      subMode: opts?.subMode ?? 'form',
      planId: opts?.planId ?? null,
      initialText: opts?.initialText ?? '',
      nonce: nextPlanActivationNonce
    };
    workspaceShellService.openRightDockTab('plan');
    if (wasPine) {
      scheduleResizeDispatch(40);
    }
  }

  function handleConsumePlanActivation(nonce: number) {
    if (planActivationRequest?.nonce === nonce) {
      planActivationRequest = null;
    }
  }

  async function handleApplyPlanFromTab(
    plan: ParsedTradingPlan,
    options?: ApplyPlanFromTabOptions
  ) {
    const targetSym = plan.symbol || activeSymbol;
    const planWithSymbol = {
      ...plan,
      symbol: targetSym
    };
    const autoCreateAlerts = options?.autoCreateAlerts ?? !options?.isFromHistory;
    const savedRec = options?.isFromHistory ? options?.savedRecord : undefined;
    const { anchorTime: historicalAnchorTime, stageTimes: historicalStageTimes } =
      resolveSavedPlanHistoricalAnchor(savedRec);

    const result = await chartDrawingController.applyTradingPlan(planWithSymbol, {
      anchorTime: historicalAnchorTime,
      stageTimes: historicalStageTimes,
      autoCreateAlerts,
      skipVaultSave: Boolean(options?.isFromHistory),
      replaceExistingOnSymbol: Boolean(options?.replaceExistingOnSymbol)
    });
    if (result) {
      if (options?.isFromHistory && historicalAnchorTime) {
        const stageMaxTime = result.drawings
          ?.filter((d: any) => d?.type === 'position' && Array.isArray(d.anchors))
          .flatMap((d: any) => d.anchors.map((a: any) => Number(a?.time || 0)))
          .reduce((max: number, t: number) => (t > max ? t : max), historicalAnchorTime);
        void chartView?.focusTimestamp?.(historicalAnchorTime, stageMaxTime);
      }
      const dualEntryCount =
        Array.isArray(plan.entries) && plan.entries.length > 1 ? plan.entries.length : 0;
      const alertInfo = autoCreateAlerts
        ? ` + ${2 + dualEntryCount + (plan.targets?.length || 0)} Price Alert otomatis`
        : '';
      addSystemLog(
        `Trading Plan ${plan.bias.toUpperCase()} (${planWithSymbol.symbol}) diterapkan ke chart${alertInfo}`,
        'success'
      );
    }
    return result;
  }

  async function handleUpdatePlanFromTab(
    planId: string,
    plan: ParsedTradingPlan,
    options?: UpdatePlanFromTabOptions
  ) {
    const targetSym = plan.symbol || activeSymbol;
    const planWithSymbol = {
      ...plan,
      symbol: targetSym
    };
    const result = await chartDrawingController.updateTradingPlan(planId, planWithSymbol, {
      autoCreateAlerts: options?.autoCreateAlerts
    });
    if (result) {
      addSystemLog(
        `Trading Plan ${plan.bias.toUpperCase()} (${planWithSymbol.symbol}) diperbarui di chart`,
        'success'
      );
    }
    return result;
  }

  // Deep Replay Session Reactive State
  let replaySnapshot = $state<ReplaySnapshot>(replaySession.getSnapshot());

  // Drawing Tools State
  let activeDrawingTool = $state<DrawingToolType | null>('cursor');
  let snapMode = $state<SnapMode>('off');
  let stayMode = $state(false);
  let isDrawingsLocked = $state(false);
  let isDrawingsHidden = $state(false);
  let activeDrawings = $state.raw<any[]>([]);
  let selectedDrawingId = $state<string | null>(null);
  let currentActivePlans = $state.raw<any[]>([]);
  let hasActivePlans = $state(false);
  let showThesisCards = $state(true);
  let showContextZones = $state(true);
  let currentThesisCardGeometries = $state.raw<Record<string, any>>({});

  // Pine Editor Content State
  let editorInitialCode = $state('');
  let editorInitialTitle = $state('Trawangan_Alpha_v6.pine');

  // Active Indicators State (bersih tanpa dummy)
  let activeIndicators = $state<ActiveIndicatorInfo[]>([]);
  let areAllIndicatorsHidden = $state(false);

  // Active Strategy Performance State
  let activeStrategySummary = $state<StrategyPerformanceSummary | null>(null);

  function handleStrategyUpdate(summary: StrategyPerformanceSummary) {
    activeStrategySummary = summary;
  }

  // Watchlist State
  let watchlistSymbols = $state<string[]>([
    'BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT',
    'DOGEUSDT', 'ADAUSDT', 'AVAXUSDT', 'LINKUSDT', 'SUIUSDT'
  ]);
  const isActiveSymbolWatchlisted = $derived(
    isSymbolInWatchlist(watchlistSymbols, activeSymbol, activeProviderId)
  );

  function handleNavigateWatchlist(direction: number) {
    const rawList = watchlistSymbols.length > 0 ? watchlistSymbols : [
      'BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT',
      'DOGEUSDT', 'ADAUSDT', 'AVAXUSDT', 'LINKUSDT', 'SUIUSDT'
    ];
    const list = rawList.filter((item) => !isSectionToken(item));
    if (list.length === 0) return;
    const idx = list.indexOf(activeSymbol);
    if (idx === -1) {
      handleSymbolChange(list[0]);
    } else {
      let nextIdx = (idx + direction) % list.length;
      if (nextIdx < 0) nextIdx += list.length;
      handleSymbolChange(list[nextIdx]);
    }
  }

  let sessionController: ChartSessionController | null = $state(null);
  let chartView: ChartViewHandle | null = $state(null);
  let pineEditorComponent: any = $state(null);

  // Komponen modal, drawer, dan IDE yang dimuat secara lazy (memangkas bundle JS cold boot)
  let PineEditorComp = $state<any>(getCachedComponent('page:PineEditor'));
  let SettingsModalComp = $state<any>(getCachedComponent('page:SettingsModal'));
  let SymbolSearchModalComp = $state<any>(getCachedComponent('page:SymbolSearchModal'));
  let IndicatorModalComp = $state<any>(getCachedComponent('page:IndicatorModal'));
  let IndicatorSettingsModalComp = $state<any>(getCachedComponent('page:IndicatorSettingsModal'));
  let CreateAlertModalComp = $state<any>(getCachedComponent('page:CreateAlertModal'));
  let SnapshotPreviewModalComp = $state<any>(getCachedComponent('page:SnapshotPreviewModal'));
  let ShortcutCheatsheetModalComp = $state<any>(getCachedComponent('page:ShortcutCheatsheetModal'));
  let DrawByHoldingModalComp = $state<any>(getCachedComponent('page:DrawByHoldingModal'));
  let StartupTutorialModalComp = $state<any>(getCachedComponent('page:StartupTutorialModal'));
  let BottomTradingDrawerComp = $state<any>(getCachedComponent('page:BottomTradingDrawer'));
  let DiagnosticConsoleDrawerComp = $state<any>(getCachedComponent('page:DiagnosticConsoleDrawer'));
  let ReplayBarComp = $state<any>(getCachedComponent('page:ReplayBar'));

  const ensurePineEditorLoaded = async () => {
    if (!PineEditorComp) {
      PineEditorComp = await loadLazyComponent('page:PineEditor', () => import('../lib/components/PineEditor.svelte'));
    }
    return PineEditorComp;
  };

  function lazyLoadIfNeeded(
    shouldLoad: boolean,
    current: any,
    load: () => Promise<any>,
    assign: (comp: any) => void
  ) {
    if (shouldLoad && !current) {
      void load().then(assign);
    }
  }

  $effect(() => {
    if (workspaceMode === 'pine') void ensurePineEditorLoaded();
    lazyLoadIfNeeded(isSettingsModalOpen, SettingsModalComp, () => loadLazyComponent('page:SettingsModal', () => import('../lib/components/SettingsModal.svelte')), (c) => (SettingsModalComp = c));
    lazyLoadIfNeeded(isSymbolSearchOpen, SymbolSearchModalComp, () => loadLazyComponent('page:SymbolSearchModal', () => import('../lib/components/SymbolSearchModal.svelte')), (c) => (SymbolSearchModalComp = c));
    lazyLoadIfNeeded(isIndicatorModalOpen, IndicatorModalComp, () => loadLazyComponent('page:IndicatorModal', () => import('../lib/components/IndicatorModal.svelte')), (c) => (IndicatorModalComp = c));
    lazyLoadIfNeeded(isIndicatorSettingsOpen && Boolean(configuringIndicator), IndicatorSettingsModalComp, () => loadLazyComponent('page:IndicatorSettingsModal', () => import('../lib/components/IndicatorSettingsModal.svelte')), (c) => (IndicatorSettingsModalComp = c));
    lazyLoadIfNeeded(isCreateAlertModalOpen, CreateAlertModalComp, () => loadLazyComponent('page:CreateAlertModal', () => import('../lib/components/CreateAlertModal.svelte')), (c) => (CreateAlertModalComp = c));
    lazyLoadIfNeeded(isSnapshotPreviewOpen, SnapshotPreviewModalComp, () => loadLazyComponent('page:SnapshotPreviewModal', () => import('../lib/components/SnapshotPreviewModal.svelte')), (c) => (SnapshotPreviewModalComp = c));
    lazyLoadIfNeeded(isShortcutCheatsheetOpen, ShortcutCheatsheetModalComp, () => loadLazyComponent('page:ShortcutCheatsheetModal', () => import('../lib/components/ShortcutCheatsheetModal.svelte')), (c) => (ShortcutCheatsheetModalComp = c));
    lazyLoadIfNeeded(isDrawByHoldingModalOpen, DrawByHoldingModalComp, () => loadLazyComponent('page:DrawByHoldingModal', () => import('../lib/components/DrawByHoldingModal.svelte')), (c) => (DrawByHoldingModalComp = c));
    lazyLoadIfNeeded(isStartupTutorialOpen, StartupTutorialModalComp, () => loadLazyComponent('page:StartupTutorialModal', () => import('../lib/components/StartupTutorialModal.svelte')), (c) => (StartupTutorialModalComp = c));
    lazyLoadIfNeeded(Boolean(appSettings.executionBridgeEnabled) && workspaceMode === 'terminal', BottomTradingDrawerComp, () => loadLazyComponent('page:BottomTradingDrawer', () => import('../lib/components/broker/BottomTradingDrawer.svelte')), (c) => (BottomTradingDrawerComp = c));
    lazyLoadIfNeeded(isConsoleDrawerOpen, DiagnosticConsoleDrawerComp, () => loadLazyComponent('page:DiagnosticConsoleDrawer', () => import('../lib/components/DiagnosticConsoleDrawer.svelte')), (c) => (DiagnosticConsoleDrawerComp = c));
    lazyLoadIfNeeded(replaySnapshot.active, ReplayBarComp, () => loadLazyComponent('page:ReplayBar', () => import('../lib/components/ReplayBar.svelte')), (c) => (ReplayBarComp = c));
  });
  let unsubTicker: (() => void) | null = null;
  let pinePanelWidth = $state(480);
  let activePineResizeSession: EdgeResizeSession | null = null;

  // Inisialisasi konteks dan log startup ke DiagnosticLogService
  diagnosticLogger.setContextProvider(() => ({
    symbol: activeSymbol,
    providerId: activeProviderId,
    timeframe: activeTimeframe,
    layout: currentLayout,
    brokerId: appSettings.activeBrokerId,
  }));
  if (diagnosticLogger.getSnapshot().entries.length === 0) {
    diagnosticLogger.log({ message: 'Trawangan Native Core initialized via Tauri v2.', level: 'info', source: 'app' });
    diagnosticLogger.log({ message: 'SQLite embedded database connected (rusqlite 0.32).', level: 'info', source: 'persistence' });
    diagnosticLogger.log({ message: 'LuxAlgo Vela WebGL2 context ready.', level: 'success', source: 'chart' });
  }

  let unsubAlertTrigger: (() => void) | null = null;
  let unsubPineBridgePersist: (() => void) | null = null;
  let unsubReplay: (() => void) | null = null;

  $effect(() => {
    if (!isPersistenceBootstrapped) return;
    const sym = activeSymbol;
    if (sym) {
      if (unsubTicker) unsubTicker();
      unsubTicker = untrack(() => {
        return marketFeed.subscribeActiveTicker(sym, (newTicker) => {
          ticker = newTicker;
        });
      });
      return () => {
        if (unsubTicker) {
          unsubTicker();
          unsubTicker = null;
        }
      };
    }
  });

  onMount(() => {
    let isPageActive = true;
    const teardownDiagnostics = diagnosticLogger.installGlobalListeners();
    const unsubPersistenceError = storage.onError((evt) => {
      addSystemLog(evt.message, 'error', 'persistence');
    });

    // Jalankan bootstrap persistence paling awal sebelum inisialisasi shell, feed pasar, atau workspace
    const runStartupHydration = async () => {
      try {
        await storage.bootstrap();
      } catch (err) {
        console.warn('[Startup] Gagal menjalankan bootstrap persistence:', err);
        addSystemLog(
          `Gagal inisialisasi basis data lokal: ${err instanceof Error ? err.message : String(err)}`,
          'error'
        );
      }
      if (!isPageActive) return;

      unsubReplay = replaySession.subscribe((snap) => {
        replaySnapshot = snap;
      });

      unsubShell = workspaceShellService.subscribe((s) => {
        shellState = s;
        scheduleResizeDispatch(40);
      });
      unsubWorkspaceSession = workspaceSession.subscribe((state) => {
        workspaceState = state;
      });
      unsubInstrumentContext = activeInstrumentContext.subscribe((ctx) => {
        activeSymbol = ctx.symbol;
        activeProviderId = ctx.providerId;
        activeTimeframe = ctx.timeframe;
      });
      workspaceShellService.reloadFromPersistence();
      hydrateDrawingToolsFromPersistence();

      // Tahan auto-sync PUT /alerts pertama hingga pull status triggered saat startup selesai dicoba
      setCloudRelayAutoSyncHeld(true);
      unsubAlertsList = alertService.subscribe((list) => {
        allAlerts = list;
        mcpBootFacade.emitDomainEvent('resource_updated', 'trawangan://alerts/list');
        if (isPersistenceBootstrapped && !isCloudRelayAutoSyncHeld()) {
          const relayConfig = extractCloudRelayConfig(appSettings);
          if (isValidCloudRelayConfig(relayConfig)) {
            void syncHorizontalAlertsToRelay(list, relayConfig);
          }
        }
      });

      // Muat preferensi aplikasi tersimpan dari cache sinkron PersistenceService pasca-bootstrap
      try {
        const savedSettings = storage.getSettingsSync();
        appSettings = resolveAppSettings(savedSettings);
        if (appSettings.defaultTimeframe) {
          activeInstrumentContext.hydrate({ timeframe: appSettings.defaultTimeframe }, { syncServices: false });
        }
        if (appSettings.syncConfig) {
          syncConfig = { ...appSettings.syncConfig };
        }
        if (appSettings.autoSaveWorkspace !== undefined) {
          workspaceSession.setAutoSaveEnabled(appSettings.autoSaveWorkspace);
        }

        const savedPineWidth = readClampedPanelWidth('pine_panel_width', 340, 900, storage);
        if (savedPineWidth !== null) {
          pinePanelWidth = savedPineWidth;
        }

        const activeBootProvider = storage.getProvidersSync().find((p) => p.is_active);
        if (activeBootProvider?.id && activeBootProvider.id.toLowerCase() !== 'macro') {
          activeInstrumentContext.hydrate({ providerId: activeBootProvider.id });
        }
      } catch (e) {
        console.warn('Gagal memuat pengaturan tersimpan:', e);
      }

      // Bootstrap Quick Chart Tabs dan sinkronkan ke tab aktif tersimpan
      unsubChartTabs = chartTabsService.subscribe((tabState) => {
        chartTabs = tabState.tabs;
        activeChartTabId = tabState.activeTabId;
      });
      const bootTabsState = await chartTabsService.bootstrap({
        symbol: activeSymbol,
        providerId: activeProviderId,
        timeframe: activeTimeframe,
      });
      if (!isPageActive) return;
      const bootActiveTab = bootTabsState.tabs.find((t) => t.id === bootTabsState.activeTabId);
      if (bootActiveTab) {
        activeInstrumentContext.hydrate({
          symbol: bootActiveTab.symbol,
          providerId: bootActiveTab.providerId,
          timeframe: bootActiveTab.timeframe,
        });
      }

      timelineMarksController.hydrateFromPersistence();
      void drawingTemplateService.hydrate();
      detachMacroTimeline = macroEventsService.attachTimelineController(timelineMarksController);
      void macroEventsService.refresh();

      isPersistenceBootstrapped = true;
      isPageMounted = true;

      if (!appSettings.hasCompletedOnboarding) {
        isStartupTutorialOpen = true;
      }

      // Auto-load workspace terakhir saat startup atau otomatis buat Default Workspace untuk user baru
      void workspaceSession.bootstrap({
        autoLoadLastWorkspace: appSettings.autoLoadLastWorkspace !== false,
      });

      // Sinkronisasi preferensi audio notifikasi, desktop sistem, serta kanal eksternal (Telegram & Discord)
      alertService.setSoundEnabled(appSettings.soundEnabled);
      alertService.setSystemNotificationEnabled(appSettings.systemNotificationEnabled !== false);
      alertService.setNotificationChannelsConfig(extractNotificationChannelsConfig(appSettings));
      const startupRelayConfig = extractCloudRelayConfig(appSettings);
      if (isValidCloudRelayConfig(startupRelayConfig)) {
        void runStartupPullBeforeAutoSync(startupRelayConfig, (statuses) =>
          alertService.applyExternalTriggerStatuses(statuses)
        )
          .then((res) => {
            if (res.ok && res.updatedCount > 0 && isPageActive) {
              addSystemLog(`Cloud Relay: ${res.updatedCount} alert telah terpicu saat offline.`, 'info');
            }
          })
          .finally(() => {
            setCloudRelayAutoSyncHeld(false);
          });
      } else {
        setCloudRelayAutoSyncHeld(false);
      }
      pineAlertBridge.setNotificationsEnabled(appSettings.indicatorNotificationsEnabled !== false);
      const initialMutedIndicatorKeys = readMutedIndicatorAlertKeys(storage);
      pineAlertBridge.hydrateMutedIndicators(initialMutedIndicatorKeys);
      let lastPersistedMutedJson = JSON.stringify(pineAlertBridge.getMutedIndicatorIds());
      unsubPineBridgePersist = pineAlertBridge.onChange(() => {
        const currentMuted = pineAlertBridge.getMutedIndicatorIds();
        const serialized = JSON.stringify(currentMuted);
        if (serialized !== lastPersistedMutedJson) {
          lastPersistedMutedJson = serialized;
          void saveMutedIndicatorAlertKeys(currentMuted, storage).catch(() => {});
        }
      });

      // Verifikasi izin notifikasi native desktop sistem
      ensureNotificationPermission().then((granted) => {
        if (granted && isPageActive) {
          addSystemLog('Notifikasi desktop sistem aktif.', 'info');
        }
      });

      // Pengecekan pembaruan otomatis saat startup dan berkala tiap 6 jam (silent check)
      schedulePageTimeout(() => {
        if (!isPageActive) return;
        updateService.checkForUpdates(true);
      }, 3000);
      stopPeriodicUpdateChecks = updateService.startPeriodicChecks();

      // Dengarkan event saat Price Alert / Pine Script Alert terpicu secara real-time
      unsubAlertTrigger = alertService.onTrigger((alert, actualPrice) => {
        mcpBootFacade.emitDomainEvent('resource_updated', 'trawangan://alerts/list');
        triggeredAlertsToasts = [alert, ...triggeredAlertsToasts.filter((a) => a.id !== alert.id).slice(0, 3)];
        if (alert.planRole === 'pine_alert') {
          addSystemLog(`🔔 Pine Alert Terpicu: ${alert.symbol} — ${alert.label || 'Script Alert'}`, 'warn');
        } else {
          const triggerPriceStr = formatPriceWithQuoteSymbol(
            actualPrice,
            resolveInstrumentIdentity(alert.symbol, { activeVenue: activeProviderId }).quote,
            alert.symbol
          );
          addSystemLog(`🔔 Price Alert Terpicu: ${alert.symbol} di ${triggerPriceStr}`, 'warn');
        }
        schedulePageTimeout(() => {
          if (!isPageActive) return;
          handleDismissAlertToast(alert.id);
        }, 12000);
      });

      marketFeed.getActiveProviderId().then((pId) => {
        if (pId && isPageActive) {
          activeInstrumentContext.hydrate({ providerId: pId });
        }
      });

      unsubWatchlistRegistry = watchlistRegistry.subscribe(({ watchlists, activeId }) => {
        const current = watchlists.find((w) => w.id === activeId);
        if (current) {
          watchlistSymbols = [...current.items];
        }
        mcpBootFacade.emitDomainEvent('resources_list_changed');
      });
      watchlistRegistry.load().catch((err) => {
        console.warn('[Page] Gagal memuat multi-watchlist:', err);
      });
    };

    void runStartupHydration();

    import('@tauri-apps/api/event')
      .then(({ listen }) => {
        if (!isPageActive) return null;
        return listen<{ url?: string; symbol?: string | null; timeframe?: string | null }>(
          'tradingview-bridge-open',
          (event) => {
            if (!isPageActive) return;
            void handleTradingViewBridgeOpen(event.payload);
          }
        );
      })
      .then((unsub) => {
        if (!unsub) return;
        if (!isPageActive) {
          unsub();
          return;
        }
        unlistenTvBridge = unsub;
      })
      .catch(() => {});

    void mcpBootFacade.attachIfEnabled(
      () => ({
        getSessionController: () => sessionController,
        getChartView: () => chartView,
        getWorkspaceMeta: () => ({
          id: workspaceState.activeWorkspace?.id || 'default_workspace',
          name: workspaceState.activeWorkspace?.name || 'Workspace',
          layout: currentLayout,
        }),
        getActiveContext: () => ({
          symbol: activeSymbol,
          providerId: activeProviderId,
          timeframe: activeTimeframe,
          priceStyle: activePriceStyle,
          indicators: activeIndicators,
          ticker: ticker ?? null,
          appSettings,
        }),
        getQuickSnapshotOptions,
        handleSymbolChange,
        handleTimeframeChange,
        syncActiveIndicators,
        openRightPlanTab,
        showMutationToast: showMcpMutationToast,
        clearAiDrawingsFromCanvas,
        afterDomTick: tick,
      }),
      checkMcpEnabledFromTauri
    );

    let lastDerivUpdatedAt = 0;
    const unsubDerivativesMcp = derivativesTelemetryService.subscribe((snap) => {
      if (snap.updatedAt && snap.updatedAt !== lastDerivUpdatedAt) {
        lastDerivUpdatedAt = snap.updatedAt;
        mcpBootFacade.emitDomainEvent('resource_updated', 'trawangan://chart/active/derivatives');
      }
    });

    // Auto-Flush gambar dan simpan pending backup + workspace sebelum aplikasi ditutup (beforeunload & Tauri onCloseRequested)
    const runExitFlush = () => workspaceSession.exitFlush();

    const handleBeforeUnload = () => {
      void runExitFlush();
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    let unlistenCloseRequested: (() => void) | null = null;
    const closeRequestState = { isClosing: false };
    import('@tauri-apps/api/window')
      .then(({ getCurrentWindow }) => {
        if (!isPageActive) return;
        const appWindow = getCurrentWindow();
        appWindow
          .onCloseRequested(async (event) => {
            await handleWindowCloseRequest({
              event,
              appWindow,
              flush: runExitFlush,
              timeoutMs: 1500,
              state: closeRequestState,
            });
          })
          .then((unsub) => {
            if (!isPageActive) {
              unsub();
              return;
            }
            unlistenCloseRequested = unsub;
          })
          .catch(() => {});
      })
      .catch(() => {});

    const openTerminalRightDockTab = (tab: 'objects' | 'alerts' | 'datawindow' | 'events', logMsg: string) => {
      if (workspaceMode === 'pine') {
        handleWorkspaceModeChange('terminal');
      }
      workspaceShellService.toggleRightDockTab(tab);
      addSystemLog(logMsg, 'info');
    };

    const cycleFavoriteTimeframe = (direction: 1 | -1) => {
      // Gunakan urutan durasi yang sama dengan bilah atas dan lewati timeframe detik pada provider non-sub-minute
      const eligibleFavorites = supportsSubMinuteTimeframe(activeProviderId)
        ? appSettings.favoriteTimeframes
        : appSettings.favoriteTimeframes?.filter((tf) => !isSubMinuteTimeframe(tf));
      const targetTf = getNextFavoriteTimeframe(
        eligibleFavorites,
        activeTimeframe,
        direction
      );
      if (targetTf) {
        handleTimeframeChange(targetTf);
      }
    };

    // ─── Daftarkan Binding Perintah Terminal ke Deep CommandDispatcher ───
    const commandUnbinds: (() => void)[] = [
      commandDispatcher.bindHandler('toggle-console', () => {
        isConsoleDrawerOpen = !isConsoleDrawerOpen;
      }),
      commandDispatcher.bindHandler('search-symbol', () => {
        symbolSearchInitialQuery = '';
        symbolSearchTriggerSource = 'explicit';
        isSymbolSearchOpen = true;
      }),
      commandDispatcher.bindHandler('help-cheatsheet-f1', () => {
        isShortcutCheatsheetOpen = true;
      }),
      commandDispatcher.bindHandler('help-cheatsheet-question', () => {
        isShortcutCheatsheetOpen = true;
      }),
      commandDispatcher.bindHandler('open-settings', () => {
        settingsInitialTab = 'general';
        isSettingsModalOpen = true;
      }),
      commandDispatcher.bindHandler('open-indicators', () => {
        isIndicatorModalOpen = true;
      }),
      commandDispatcher.bindHandler('open-indicators-ctrl-i', () => {
        isIndicatorModalOpen = true;
      }),
      commandDispatcher.bindHandler('fullscreen-toggle', () => {
        if (typeof document !== 'undefined') {
          if (!document.fullscreenElement) {
            document.documentElement.requestFullscreen().catch(() => {});
          } else {
            document.exitFullscreen().catch(() => {});
          }
        }
      }),
      commandDispatcher.bindHandler('nav-watchlist-space', (e) => {
        handleNavigateWatchlist(e.shiftKey ? -1 : 1);
      }),
      commandDispatcher.bindHandler('toggle-watchlist', () => {
        workspaceShellService.toggleRightDockTab('watchlist');
        addSystemLog(`Shortcut: Panel Watchlist ${shellState.isRightDockOpen ? 'ditutup' : 'dibuka'} (Alt+W)`, 'info');
      }),
      commandDispatcher.bindHandler('toggle-pine-editor', () => {
        handleWorkspaceModeChange(workspaceMode === 'pine' ? 'terminal' : 'pine');
        addSystemLog(`Shortcut: Beralih ke mode ${workspaceMode === 'pine' ? 'Terminal' : 'Pine IDE'} (Alt+E)`, 'info');
      }),
      commandDispatcher.bindHandler('toggle-left-toolbar', () => {
        workspaceShellService.toggleLeftRail();
        addSystemLog(`Shortcut: Bilah gambar ${shellState.isLeftRailCollapsed ? 'disembunyikan' : 'ditampilkan'} (Alt+T)`, 'info');
      }),
      commandDispatcher.bindHandler('toggle-favorites-bar', () => {
        const favCount = getFavoriteTools().length;
        if (favCount === 0) {
          const hint = 'Belum ada alat di Bilah Favorit — klik ikon bintang pada alat gambar untuk menyematkan';
          favoritesHintToast = hint;
          if (favoritesHintTimer) clearTimeout(favoritesHintTimer);
          favoritesHintTimer = setTimeout(() => {
            favoritesHintToast = null;
            favoritesHintTimer = null;
          }, 3500);
          addSystemLog(hint, 'warn');
          return;
        }
        const visible = toggleFavoritesBarVisible();
        addSystemLog(
          `Shortcut: Bilah Alat Favorit ${visible ? 'ditampilkan' : 'disembunyikan'} (Alt+Shift+F)`,
          'info'
        );
      }),
      commandDispatcher.bindHandler('toggle-gesture-mode', () => {
        chartDrawingController.toggleGestureMode();
        addSystemLog(`Shortcut: Gesture Draw Mode ${chartDrawingController.isGestureMode() ? 'diaktifkan' : 'dinonaktifkan'} (Shift+D)`, 'info');
      }),
      commandDispatcher.bindHandler('draw-handpull', () => {
        chartDrawingController.toggleHandpull();
        addSystemLog(`Shortcut: Hand-Pull ${chartDrawingController.isHandpullMode() ? 'diaktifkan' : 'dinonaktifkan'} (Shift+H)`, 'info');
      }),
      commandDispatcher.bindHandler('draw-hline', () => {
        handleSelectTool('hline');
        addSystemLog('Shortcut: Tool Horizontal Line dipilih (Alt+H)', 'info');
      }),
      commandDispatcher.bindHandler('draw-fibonacci', () => {
        handleSelectTool('fibretracement');
        addSystemLog('Shortcut: Tool Fibonacci Retracement dipilih (Alt+F)', 'info');
      }),
      commandDispatcher.bindHandler('draw-measure', () => {
        handleSelectTool('measure');
        addSystemLog('Shortcut: Tool Penggaris/Measure dipilih (Alt+M)', 'info');
      }),
      commandDispatcher.bindHandler('draw-position', () => {
        handleSelectTool('position');
        addSystemLog('Shortcut: Tool Posisi Long/Short Risk/Reward dipilih (Alt+R)', 'info');
      }),
      commandDispatcher.bindHandler('open-import-plan', () => {
        openRightPlanTab({ subMode: 'form' });
        addSystemLog('Shortcut: Buka tab Trade Plan di panel kanan (Ctrl+Shift+P)', 'info');
      }),
      commandDispatcher.bindHandler('fit-chart-z', () => {
        sessionController?.fitChart();
        addSystemLog('Shortcut: Reset skala/fit grafik (Alt+Z)', 'info');
      }),
      commandDispatcher.bindHandler('fit-chart-f', () => {
        sessionController?.fitChart();
        addSystemLog('Shortcut: Fit grafik ke viewport (F)', 'info');
      }),
      commandDispatcher.bindHandler('toggle-scale-price-only', () => {
        const active = sessionController?.toggleScalePriceOnly();
        addSystemLog(
          `Shortcut: Skala Harga Saja ${active ? 'diaktifkan' : 'dinonaktifkan'} (Alt+P)`,
          'info'
        );
      }),
      commandDispatcher.bindHandler('create-alert-cursor', () => {
        const cursorPrice = chartView?.getLastHoveredPrice() ?? ticker?.price;
        handleRequestCreateAlert(activeSymbol, cursorPrice);
        addSystemLog(`Shortcut: Buat Price Alert untuk ${activeSymbol} (Alt+A)`, 'info');
      }),
      commandDispatcher.bindHandler('next-symbol', () => {
        handleNavigateWatchlist(1);
      }),
      commandDispatcher.bindHandler('prev-symbol', () => {
        handleNavigateWatchlist(-1);
      }),
      commandDispatcher.bindHandler('replay-toggle', () => {
        handleToggleReplay();
      }),
      commandDispatcher.bindHandler('replay-play-pause', () => {
        if (replaySnapshot.active) {
          replaySession.togglePlay();
        }
      }),
      commandDispatcher.bindHandler('replay-step-forward', () => {
        if (replaySnapshot.active) {
          replaySession.step(1);
        }
      }),
      commandDispatcher.bindHandler('replay-step-backward', () => {
        if (replaySnapshot.active) {
          replaySession.stepBack(1);
        }
      }),
      commandDispatcher.bindHandler('replay-fast-forward', () => {
        if (replaySnapshot.active) {
          replaySession.step(10);
        }
      }),
      commandDispatcher.bindHandler('replay-fast-backward', () => {
        if (replaySnapshot.active) {
          replaySession.stepBack(10);
        }
      }),
      commandDispatcher.bindHandler('cancel-action', () => {
        if (replaySnapshot.isSelectingBar) {
          replaySession.cancelBarSelection();
          addSystemLog('Mode pemilihan bar dibatalkan.', 'info');
          return;
        }
        handleSelectTool('cursor');
      }),
      commandDispatcher.bindHandler('draw-delete', () => {
        const deletedIds = chartDrawingController.deleteSelectedDrawing();
        if (deletedIds.length > 0) {
          addSystemLog(`Objek gambar dihapus: ${deletedIds.join(', ')}`, 'info');
        }
      }),
      commandDispatcher.bindHandler('copy-selected-drawing', () => {
        if (chartDrawingController.copySelectedDrawing()) {
          addSystemLog('Shortcut: Objek gambar disalin ke clipboard (Ctrl+C)', 'info');
        }
      }),
      commandDispatcher.bindHandler('paste-drawing', () => {
        const newId = chartDrawingController.pasteDrawing();
        if (newId) {
          addSystemLog(`Shortcut: Objek gambar ditempel (${newId}) (Ctrl+V)`, 'info');
        }
      }),
      commandDispatcher.bindHandler('duplicate-selected-drawing', () => {
        const newId = chartDrawingController.duplicateSelectedDrawing();
        if (newId) {
          addSystemLog(`Shortcut: Duplikasi objek gambar (${newId}) (Ctrl+D)`, 'info');
        }
      }),
      commandDispatcher.bindHandler('toggle-hide-drawings', () => {
        const hidden = chartDrawingController.toggleHide();
        addSystemLog(`Visibilitas objek gambar: ${hidden ? 'DISEMBUNYIKAN' : 'DITAMPILKAN'}`, 'info');
      }),
      commandDispatcher.bindHandler('toggle-hide-indicators', () => {
        if (!sessionController) return;
        const hidden = sessionController.toggleAllIndicatorsVisibility();
        areAllIndicatorsHidden = hidden;
        addSystemLog(`Visibilitas seluruh indikator (Alt+J): ${hidden ? 'DISEMBUNYIKAN' : 'DITAMPILKAN'}`, 'info');
      }),
      commandDispatcher.bindHandler('toggle-lock-drawings', () => {
        const locked = chartDrawingController.toggleLock();
        addSystemLog(`Kunci objek gambar: ${locked ? 'TERKUNCI' : 'TERBUKA'}`, 'info');
      }),
      commandDispatcher.bindHandler('clear-all-drawings', () => {
        chartDrawingController.clearAll().then(() => {
          addSystemLog(`Seluruh objek gambar pada ${activeSymbol} dibersihkan`, 'info');
        });
      }),
      commandDispatcher.bindHandler('toggle-objects-tree', () => {
        openTerminalRightDockTab('objects', 'Shortcut: Beralih panel Object Tree & Indikator (Alt+O)');
      }),
      commandDispatcher.bindHandler('toggle-alerts-dock', () => {
        openTerminalRightDockTab('alerts', 'Shortcut: Beralih panel Price Alerts (Alt+Shift+A)');
      }),
      commandDispatcher.bindHandler('toggle-datawindow-dock', () => {
        openTerminalRightDockTab('datawindow', 'Shortcut: Beralih panel Data Window Inspector (Alt+D)');
      }),
      commandDispatcher.bindHandler('toggle-events-dock', () => {
        openTerminalRightDockTab('events', 'Shortcut: Beralih panel Events & Kalender Makro (Alt+C)');
      }),
      commandDispatcher.bindHandler('toggle-right-dock-hider', () => {
        workspaceShellService.toggleRightDockHider();
      }),
      commandDispatcher.bindHandler('new-chart-tab', () => {
        handleAddChartTab();
      }),
      commandDispatcher.bindHandler('close-chart-tab', () => {
        if (activeChartTabId) {
          void handleCloseChartTab(activeChartTabId);
        }
      }),
      commandDispatcher.bindHandler('next-chart-tab', () => {
        const next = chartTabsService.cycleTab(1);
        if (next) void handleSelectChartTab(next.id);
      }),
      commandDispatcher.bindHandler('prev-chart-tab', () => {
        const prev = chartTabsService.cycleTab(-1);
        if (prev) void handleSelectChartTab(prev.id);
      }),
      ...([1, 2, 3, 4, 5, 6, 7, 8, 9] as const).map((n) =>
        commandDispatcher.bindHandler(`jump-chart-tab-${n}`, () => {
          const target = chartTabsService.focusTabByIndex(n);
          if (target) void handleSelectChartTab(target.id);
        })
      ),
      commandDispatcher.bindHandler('prev-chart-cell', () => {
        sessionController?.focusCellByOffset(-1);
      }),
      commandDispatcher.bindHandler('next-chart-cell', () => {
        sessionController?.focusCellByOffset(1);
      }),
      commandDispatcher.bindHandler('scroll-to-realtime', () => {
        sessionController?.scrollToRealtime();
      }),
      commandDispatcher.bindHandler('toggle-alert-lines', () => {
        const nextVal = !(appSettings.showAlertLines ?? true);
        handleUpdateSettings({ showAlertLines: nextVal });
        addSystemLog(
          `Garis Price Alert di grafik: ${nextVal ? 'TAMPIL' : 'TERSEMBUNYI'} (Alt+Shift+H)`,
          'info'
        );
      }),
      commandDispatcher.bindHandler('prev-favorite-timeframe', () => {
        cycleFavoriteTimeframe(-1);
      }),
      commandDispatcher.bindHandler('next-favorite-timeframe', () => {
        cycleFavoriteTimeframe(1);
      }),
      commandDispatcher.bindHandler('invert-price-scale', () => {
        if (sessionController) {
          const cur = sessionController.getPriceScaleState();
          const nextInvert = !cur?.invert;
          sessionController.applyPriceScaleState({ ...cur, invert: nextInvert });
          addSystemLog(`Invert skala harga: ${nextInvert ? 'AKTIF' : 'NONAKTIF'} (Alt+I)`, 'info');
        }
      }),
      commandDispatcher.bindHandler('cycle-price-style', () => {
        if (sessionController) {
          const nextStyle = sessionController.cyclePriceStyle();
          activePriceStyle = nextStyle;
          addSystemLog(`Siklus gaya lilin grafik: ${nextStyle.toUpperCase()} (Alt+Y)`, 'info');
        }
      }),
      commandDispatcher.bindHandler('cycle-range-preset', () => {
        if (sessionController) {
          void sessionController.cycleRangePreset('next').then((nextPreset: string | null) => {
            if (nextPreset) {
              addSystemLog(`Siklus rentang waktu grafik: ${nextPreset} (Alt+G)`, 'info');
            }
          });
        }
      }),
      commandDispatcher.bindHandler('draw-undo', () => {
        handleUndo();
      }),
      commandDispatcher.bindHandler('draw-redo', () => {
        handleRedo();
      }),
      commandDispatcher.bindHandler('quick-snapshot-copy', (e) => {
        e.preventDefault();
        handleQuickCopySnapshot();
      }),
      // Shortcut Broker & Eksekusi (Opt-In Execution Bridge)
      commandDispatcher.bindHandler('toggle-order-tab', () => {
        isShortcutCheatsheetOpen = false;
        if (!appSettings.executionBridgeEnabled) {
          const msg = 'Order Manual butuh Execution Bridge aktif — tekan Alt+Shift+B untuk Pengaturan Broker.';
          addSystemLog(msg, 'info');
          brokerExecutionToast = { id: `req-${Date.now()}`, message: msg, kind: 'info' };
          if (brokerToastTimer) clearTimeout(brokerToastTimer);
          brokerToastTimer = setTimeout(() => { brokerExecutionToast = null; }, 4200);
          return;
        }
        if (workspaceMode === 'pine') {
          handleWorkspaceModeChange('terminal');
        }
        workspaceShellService.toggleRightDockTab('order');
        addSystemLog('Shortcut: Beralih tab Order Manual di panel kanan (Alt+Shift+O)', 'info');
      }),
      commandDispatcher.bindHandler('toggle-bottom-trading-drawer', () => {
        isShortcutCheatsheetOpen = false;
        if (!appSettings.executionBridgeEnabled) {
          const msg = 'Trading Drawer butuh Execution Bridge aktif — tekan Alt+Shift+B untuk Pengaturan Broker.';
          addSystemLog(msg, 'info');
          brokerExecutionToast = { id: `req-${Date.now()}`, message: msg, kind: 'info' };
          if (brokerToastTimer) clearTimeout(brokerToastTimer);
          brokerToastTimer = setTimeout(() => { brokerExecutionToast = null; }, 4200);
          return;
        }
        workspaceShellService.toggleBottomTradingDrawer();
        addSystemLog('Shortcut: Buka/lipat Bottom Trading Drawer (Alt+Shift+P)', 'info');
      }),
      commandDispatcher.bindHandler('toggle-broker-chart-lines', () => {
        isShortcutCheatsheetOpen = false;
        if (!appSettings.executionBridgeEnabled) {
          const msg = 'Garis Trading butuh Execution Bridge aktif — tekan Alt+Shift+B untuk Pengaturan Broker.';
          addSystemLog(msg, 'info');
          brokerExecutionToast = { id: `req-${Date.now()}`, message: msg, kind: 'info' };
          if (brokerToastTimer) clearTimeout(brokerToastTimer);
          brokerToastTimer = setTimeout(() => { brokerExecutionToast = null; }, 4200);
          return;
        }
        const nextVal = !(appSettings.brokerShowChartLines ?? true);
        handleUpdateSettings({ brokerShowChartLines: nextVal });
        addSystemLog(
          `Garis Trading Broker di grafik: ${nextVal ? 'TAMPIL' : 'TERSEMBUNYI'} (Alt+Shift+L)`,
          'info'
        );
      }),
      commandDispatcher.bindHandler('toggle-floating-quick-trade', () => {
        isShortcutCheatsheetOpen = false;
        if (!appSettings.executionBridgeEnabled) {
          const msg = 'Quick Bar butuh Execution Bridge aktif — tekan Alt+Shift+B untuk Pengaturan Broker.';
          addSystemLog(msg, 'info');
          brokerExecutionToast = { id: `req-${Date.now()}`, message: msg, kind: 'info' };
          if (brokerToastTimer) clearTimeout(brokerToastTimer);
          brokerToastTimer = setTimeout(() => { brokerExecutionToast = null; }, 4200);
          return;
        }
        const nextVal = !(appSettings.brokerFloatingQuickTrade ?? false);
        handleUpdateSettings({ brokerFloatingQuickTrade: nextVal });
        addSystemLog(
          `Floating Quick Trade Bar: ${nextVal ? 'TAMPIL' : 'TERSEMBUNYI'} (Alt+Shift+Q)`,
          'info'
        );
      }),
      commandDispatcher.bindHandler('open-broker-settings', () => {
        isShortcutCheatsheetOpen = false;
        settingsInitialTab = 'broker';
        isSettingsModalOpen = true;
        addSystemLog('Shortcut: Buka Pengaturan Broker & Eksekusi (Alt+Shift+B)', 'info');
      }),
    ];

    const unsubDrawingState = chartDrawingController.subscribe((state) => {
      if (activeDrawingTool !== state.activeTool) activeDrawingTool = state.activeTool;
      if (snapMode !== state.snapMode) snapMode = state.snapMode;
      if (stayMode !== state.stayMode) stayMode = state.stayMode;
      if (isDrawingsLocked !== state.isLocked) isDrawingsLocked = state.isLocked;
      if (isDrawingsHidden !== state.isHidden) isDrawingsHidden = state.isHidden;
      activeDrawings = state.activeDrawings;
      if (selectedDrawingId !== state.selectedDrawingId) selectedDrawingId = state.selectedDrawingId;
      if (currentActivePlans !== state.activePlans) {
        currentActivePlans = state.activePlans || [];
        hasActivePlans = Boolean(state.activePlans && state.activePlans.length > 0);
      }
      const nextShowCards = state.showThesisCards ?? true;
      if (showThesisCards !== nextShowCards) showThesisCards = nextShowCards;
      const nextShowZones = state.showContextZones ?? true;
      if (showContextZones !== nextShowZones) showContextZones = nextShowZones;
      if (currentThesisCardGeometries !== state.thesisCardGeometries) {
        currentThesisCardGeometries = state.thesisCardGeometries || {};
      }
    });

    chartDrawingController.setSymbolReadyHandler(async (targetSym) => {
      if (targetSym && targetSym !== activeSymbol) {
        await handleSymbolChange(targetSym);
        await tick();
      }
    });

    const unsubBrokerEvent = brokerSessionStore.onExecutionEvent((ev) => {
      const level = ev.kind === 'loss' ? 'warn' : 'success';
      addSystemLog(ev.message, level);
      brokerExecutionToast = { id: ev.id, message: ev.message, kind: ev.kind };
      if (brokerToastTimer) clearTimeout(brokerToastTimer);
      brokerToastTimer = setTimeout(() => {
        brokerExecutionToast = null;
      }, 4200);
    });

    const unbindGlobalListener = commandDispatcher.attachGlobalListener(window);
    const unsubTypeToSearch = commandDispatcher.onTypeToSearch((char) => {
      symbolSearchInitialQuery = char;
      symbolSearchTriggerSource = 'keystroke';
      isSymbolSearchOpen = true;
    });
    const unsubTypeTimeframe = commandDispatcher.onTypeTimeframe((digit) => {
      timeframeQuickBarInitialInput = digit;
      isTimeframeQuickBarOpen = true;
    });

    // System Theme Bridge: Dengarkan preferensi prefers-color-scheme OS secara reaktif (#148)
    let detachMediaQuery: (() => void) | undefined;
    if (typeof window !== 'undefined' && window.matchMedia) {
      const mql = window.matchMedia('(prefers-color-scheme: dark)');
      systemIsDark = mql.matches;
      const mqlListener = (e: MediaQueryListEvent) => {
        systemIsDark = e.matches;
      };
      mql.addEventListener('change', mqlListener);
      detachMediaQuery = () => mql.removeEventListener('change', mqlListener);
    }

    return () => {
      isPageActive = false;
      unsubDerivativesMcp();
      mcpBootFacade.dispose();
      teardownDiagnostics();
      unsubPersistenceError();
      clearPageManagedTimers();
      window.removeEventListener('beforeunload', handleBeforeUnload);
      if (unlistenCloseRequested) unlistenCloseRequested();
      workspaceSession.dispose();
      if (unsubWorkspaceSession) {
        unsubWorkspaceSession();
        unsubWorkspaceSession = null;
      }
      if (unsubInstrumentContext) {
        unsubInstrumentContext();
        unsubInstrumentContext = null;
      }
      if (detachMediaQuery) detachMediaQuery();
      unbindGlobalListener();
      unsubTypeToSearch();
      unsubTypeTimeframe();
      unsubDrawingState();
      unsubBrokerEvent();
      if (brokerToastTimer) clearTimeout(brokerToastTimer);
      commandUnbinds.forEach((u) => u());
    };
  });

  onDestroy(() => {
    isPageDestroyed = true;
    clearPageManagedTimers();
    activePineResizeSession?.cancel();
    activePineResizeSession = null;
    if (unsubTicker) unsubTicker();
    if (unsubAlertTrigger) unsubAlertTrigger();
    if (unsubPineBridgePersist) unsubPineBridgePersist();
    if (unsubReplay) unsubReplay();
    if (unsubShell) unsubShell();
    if (unsubAlertsList) unsubAlertsList();
    if (unsubWatchlistRegistry) unsubWatchlistRegistry();
    if (unsubChartTabs) unsubChartTabs();
    if (detachMacroTimeline) detachMacroTimeline();
    if (unlistenTvBridge) unlistenTvBridge();
    if (stopPeriodicUpdateChecks) stopPeriodicUpdateChecks();
  });

  $effect(() => {
    if (!isPersistenceBootstrapped) return;
    chartTabsService.syncActiveTab({
      symbol: activeSymbol,
      providerId: activeProviderId,
      timeframe: activeTimeframe,
    });
  });

  async function handleTradingViewBridgeOpen(payload?: {
    url?: string;
    symbol?: string | null;
    timeframe?: string | null;
  }) {
    const rawInput = payload?.url || payload?.symbol;
    if (!rawInput) return;

    const { parseTradingViewUrl, resolveExternalSymbolWithFallback } = await import(
      '../lib/services/tradingViewBridgeService'
    );
    const parsed = parseTradingViewUrl(rawInput, payload?.timeframe ?? null);
    if (!parsed) {
      addSystemLog(`TradingView Bridge: gagal mengurai target "${rawInput}".`, 'warn');
      return;
    }

    const resolved = await resolveExternalSymbolWithFallback(parsed, marketFeed);
    if (!resolved) {
      addSystemLog(
        `TradingView Bridge: instrumen ${parsed.normalizedSymbol} tidak tersedia di bursa terhubung.`,
        'warn'
      );
      snapshotToast = {
        visible: true,
        type: 'error',
        message: `Simbol ${parsed.normalizedSymbol} tidak tersedia di provider aktif.`,
        timestamp: Date.now(),
      };
      return;
    }

    const nextTimeframe = (parsed.timeframe as Timeframe | undefined) || activeTimeframe;
    chartTabsService.openOrFocusTab({
      symbol: resolved.symbol,
      providerId: resolved.providerId,
      timeframe: nextTimeframe,
    });

    await handleSymbolChange(resolved.symbol, resolved.providerId);
    if (parsed.timeframe && parsed.timeframe !== activeTimeframe) {
      handleTimeframeChange(parsed.timeframe as Timeframe);
    }

    if (resolved.redirectedFrom) {
      const notice = `${resolved.redirectedFrom} tidak tersedia; dialihkan ke ${resolved.providerId.toUpperCase()} (${resolved.symbol}).`;
      addSystemLog(`TradingView Bridge: ${notice}`, 'info');
      snapshotToast = {
        visible: true,
        type: 'saved',
        message: notice,
        timestamp: Date.now(),
      };
    } else {
      addSystemLog(
        `TradingView Bridge membuka ${resolved.symbol} (${resolved.providerId.toUpperCase()})`,
        'success'
      );
    }
  }

  async function handleSelectChartTab(tabId: string) {
    const focused = chartTabsService.focusTab(tabId);
    if (!focused) return;
    await handleSymbolChange(focused.symbol, focused.providerId);
    if (focused.timeframe !== activeTimeframe) {
      handleTimeframeChange(focused.timeframe);
    }
  }

  function handleAddChartTab() {
    chartTabsService.addNewTab({
      symbol: activeSymbol,
      providerId: activeProviderId,
      timeframe: activeTimeframe,
    });
    symbolSearchInitialQuery = '';
    symbolSearchTriggerSource = 'explicit';
    isSymbolSearchOpen = true;
  }

  async function handleCloseChartTab(tabId: string) {
    const prevActiveId = activeChartTabId;
    const closed = chartTabsService.closeTab(tabId);
    if (!closed) return;
    if (prevActiveId === tabId) {
      const nextActive = chartTabsService.getActiveTab();
      if (nextActive) {
        await handleSymbolChange(nextActive.symbol, nextActive.providerId);
        if (nextActive.timeframe !== activeTimeframe) {
          handleTimeframeChange(nextActive.timeframe);
        }
      }
    }
  }

  async function handleSymbolChange(newSym: string, providerHint?: string) {
    await activeInstrumentContext.switchSymbol(newSym, providerHint);
  }

  function handleTimeframeChange(newTf: Timeframe) {
    activeInstrumentContext.switchTimeframe(newTf);
  }

  function handleLayoutChange(newLayout: string) {
    currentLayout = newLayout;
    diagnosticLogger.recordBreadcrumb('chart.layout', newLayout);
    addSystemLog(`Tata letak chart: ${newLayout}`, 'info', 'chart');
  }

  function handleActiveCellChange(cellInfo: {
    symbol: string;
    timeframe: Timeframe;
    providerId?: string;
    persistProvider?: boolean;
  }) {
    void activeInstrumentContext.syncActiveCell(cellInfo);
  }

  function persistAppSettings() {
    void storage.saveSettings(appSettings).catch((e) => {
      console.warn('Gagal menyimpan preferensi aplikasi ke PersistenceService:', e);
    });
  }

  function handleToggleSyncCrosshair() {
    syncConfig.crosshair = !syncConfig.crosshair;
    appSettings.syncConfig = { ...syncConfig };
    persistAppSettings();
    addSystemLog(`Sinkronisasi kursor crosshair: ${syncConfig.crosshair ? 'AKTIF' : 'NONAKTIF'}`, 'info');
  }

  function handleToggleSyncViewport() {
    syncConfig.viewport = !syncConfig.viewport;
    appSettings.syncConfig = { ...syncConfig };
    persistAppSettings();
    addSystemLog(`Sinkronisasi gerakan viewport: ${syncConfig.viewport ? 'AKTIF' : 'NONAKTIF'}`, 'info');
  }

  function handleToggleSyncSymbol() {
    syncConfig.symbol = !syncConfig.symbol;
    appSettings.syncConfig = { ...syncConfig };
    persistAppSettings();
    addSystemLog(`Sinkronisasi simbol market: ${syncConfig.symbol ? 'AKTIF' : 'NONAKTIF'}`, 'info');
  }

  function handleToggleSyncDrawings() {
    syncConfig.drawings = !syncConfig.drawings;
    appSettings.syncConfig = { ...syncConfig };
    persistAppSettings();
    addSystemLog(`Sinkronisasi objek gambar: ${syncConfig.drawings ? 'AKTIF' : 'NONAKTIF'}`, 'info');
  }

  function handleToggleSyncIndicators() {
    syncConfig.indicators = !syncConfig.indicators;
    appSettings.syncConfig = { ...syncConfig };
    persistAppSettings();
    addSystemLog(`Sinkronisasi indikator multi-chart: ${syncConfig.indicators ? 'AKTIF' : 'NONAKTIF'}`, 'info');
    if (syncConfig.indicators && sessionController) {
      sessionController.syncIndicatorsFromActiveCell();
    }
  }

  function handleToggleSyncStyle() {
    syncConfig.style = !syncConfig.style;
    appSettings.syncConfig = { ...syncConfig };
    persistAppSettings();
    addSystemLog(`Sinkronisasi gaya lilin multi-chart: ${syncConfig.style ? 'AKTIF' : 'NONAKTIF'}`, 'info');
    if (syncConfig.style && sessionController) {
      sessionController.syncLayout({ style: syncConfig.style });
    }
  }

  function handlePriceStyleChange(newStyle: string) {
    activePriceStyle = newStyle;
    sessionController?.setPriceStyle(newStyle);
    addSystemLog(`Gaya tampilan harga diubah ke: ${newStyle}`, 'info');
  }


  function handleWorkspaceModeChange(mode: WorkspaceMode) {
    workspaceMode = mode;
    addSystemLog(`Workspace beralih ke mode: ${mode === 'terminal' ? 'Trading Terminal' : 'Pine Script IDE'}`, 'info');
    scheduleResizeDispatch(40);
  }

  function handleStartResizePinePanel(e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    activePineResizeSession?.cancel();
    activePineResizeSession = startEdgeResizeSession({
      startClientX: e.clientX,
      startWidth: pinePanelWidth,
      minWidth: 340,
      maxCap: 850,
      viewportMaxRatio: 0.65,
      edge: 'left-edge',
      preferenceKey: 'pine_panel_width',
      onResize: (nextWidth) => {
        pinePanelWidth = nextWidth;
      },
      onEnd: () => {
        activePineResizeSession = null;
      }
    });
  }

  function handlePineResizerKeyDown(e: KeyboardEvent) {
    const nextWidth = adjustPanelWidthByKeyboard(
      e.key,
      e.shiftKey,
      pinePanelWidth,
      340,
      850,
      'left-edge',
      0.65
    );
    if (nextWidth === null) return;
    e.preventDefault();
    pinePanelWidth = nextWidth;
    void storage.setUiPreference('pine_panel_width', nextWidth).catch(() => {});
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('resize'));
    }
  }

  function handleUpdateSettings(newSettings: Partial<AppSettings>) {
    const nextSettings: AppSettings = { ...appSettings, ...newSettings };
    if ('customPalette' in newSettings && !newSettings.customPalette) {
      nextSettings.customPalette = undefined;
    }
    appSettings = nextSettings;
    if (newSettings.syncConfig !== undefined) {
      syncConfig = { ...newSettings.syncConfig };
    }
    if (newSettings.autoSaveWorkspace !== undefined) {
      workspaceSession.setAutoSaveEnabled(newSettings.autoSaveWorkspace);
    }
    if (newSettings.defaultTimeframe !== undefined) {
      activeInstrumentContext.hydrate({ timeframe: newSettings.defaultTimeframe }, { syncServices: false });
    }
    if (newSettings.soundEnabled !== undefined) {
      alertService.setSoundEnabled(newSettings.soundEnabled);
    }
    if (newSettings.systemNotificationEnabled !== undefined) {
      alertService.setSystemNotificationEnabled(newSettings.systemNotificationEnabled);
    }
    if (newSettings.indicatorNotificationsEnabled !== undefined) {
      pineAlertBridge.setNotificationsEnabled(newSettings.indicatorNotificationsEnabled);
    }
    if (
      newSettings.systemNotificationEnabled !== undefined ||
      newSettings.telegramNotificationEnabled !== undefined ||
      newSettings.telegramBotToken !== undefined ||
      newSettings.telegramChatId !== undefined ||
      newSettings.discordNotificationEnabled !== undefined ||
      newSettings.discordWebhookUrl !== undefined
    ) {
      alertService.setNotificationChannelsConfig(extractNotificationChannelsConfig(nextSettings));
    }
    if (
      newSettings.cloudRelayEnabled !== undefined ||
      newSettings.cloudRelayWorkerUrl !== undefined ||
      newSettings.cloudRelaySecret !== undefined
    ) {
      const nextRelayConfig = extractCloudRelayConfig(nextSettings);
      if (isValidCloudRelayConfig(nextRelayConfig)) {
        void syncHorizontalAlertsToRelay(alertService.getAlerts(), nextRelayConfig);
      } else {
        cancelPendingCloudRelaySync();
      }
    }
    persistAppSettings();
    addSystemLog(`Pengaturan aplikasi diperbarui.`, 'info');
  }

  function handleVelaThemeSelect(_mode: 'dark' | 'light') {
    // Otoritas Tunggal Tema Trawangan: Preferensi pengguna di Trawangan adalah nomor satu.
    // Event internal Vela tidak diizinkan lagi menimpa mode warna atau mereset customPalette.
  }

  function handleToggleVolumeVisibility() {
    const next = !(appSettings.showVolume ?? true);
    handleUpdateSettings({ showVolume: next });
  }

  function handleWatchlistChange(newSymbols: string[]) {
    watchlistSymbols = newSymbols;
  }

  // Helper terpadu untuk menyimpan toggle watchlist aktif dan mencatat log tanpa mengubah status dock kanan (#166)
  async function commitWatchlistToggle(symbol: string, providerId?: string) {
    const res = toggleSymbolInWatchlist(watchlistSymbols, symbol, providerId);
    if (!res.entry) return;
    handleWatchlistChange(res.items);
    await watchlistRegistry.updateActiveItems(res.items);
    addSystemLog(
      res.added
        ? `Simbol ${res.entry} ditambahkan ke watchlist aktif.`
        : `Simbol ${res.entry} dihapus dari watchlist aktif.`,
      res.added ? 'success' : 'info'
    );
  }

  // Toggle cepat simbol & bursa aktif dari tombol Bintang Header tanpa mengubah status buka/tutup dock kanan (#166)
  async function handleToggleActiveWatchlist() {
    await commitWatchlistToggle(activeSymbol, activeProviderId);
  }

  async function handleToggleWatchlistSymbolFromSearch(rawInput: string) {
    const providerHint = rawInput.includes(':') ? undefined : activeProviderId;
    await commitWatchlistToggle(rawInput, providerHint);
  }

  async function handleProviderChange(newProviderId: string) {
    await activeInstrumentContext.switchProvider(newProviderId, { persist: true, logChange: true });
  }

  // Pantau perubahan parameter UI & sinyal chartDirtyTick untuk auto-save workspace ber-debounce
  $effect(() => {
    void [
      activeSymbol,
      activeTimeframe,
      currentLayout,
      activeIndicators,
      syncConfig,
      currentActivePlans,
      showThesisCards,
      activeProviderId,
      shellState.isRightDockOpen,
      shellState.activeRightDockTab,
      appSettings.showVolume,
      snapMode,
      stayMode,
      currentThesisCardGeometries,
      chartDirtyTick,
    ];
    if (isPageMounted && !workspaceState.isLoading) {
      workspaceSession.triggerAutoSave();
    }
  });

  // ─── Drawing Tools Handlers (Didelegasikan ke Deep chartDrawingController) ───
  function handleSelectTool(tool: DrawingToolType | null) {
    chartDrawingController.setTool(tool);
  }

  function handleToggleSnap() {
    chartDrawingController.cycleSnapMode();
  }

  function handleToggleStay() {
    chartDrawingController.toggleStayMode();
  }

  function handleToggleLock() {
    chartDrawingController.toggleLock();
  }

  function handleToggleHide() {
    chartDrawingController.toggleHide();
  }

  function handleUndo() {
    chartDrawingController.undo();
  }

  function handleRedo() {
    chartDrawingController.redo();
  }

  async function handleClearDrawings() {
    await chartDrawingController.clearAll();
    addSystemLog('Seluruh objek gambar di grafik dibersihkan.', 'info');
  }

  function handleClearIndicators() {
    sessionController?.clearAllIndicators();
    activeIndicators = [];
    addSystemLog('Seluruh indikator teknikal di grafik dibersihkan.', 'info');
  }

  async function handleClearAll() {
    await chartDrawingController.clearAll();
    sessionController?.clearAllIndicators();
    activeIndicators = [];
    addSystemLog('Seluruh objek gambar dan indikator di grafik dibersihkan.', 'warn');
  }

  function handleClear() {
    handleClearDrawings();
  }

  // ─── Bar Replay Handlers (Didelegasikan ke Modul Deep replaySession) ───
  function handleToggleReplay() {
    if (replaySnapshot.active) {
      replaySession.close();
      addSystemLog('Bar Replay dinonaktifkan. Kembali ke streaming live.', 'info');
    } else {
      replaySession.open();
      addSystemLog('Bar Replay aktif. Klik candle pada grafik atau pilih tanggal untuk mulai.', 'info');
    }
  }

  // ─── Indicators & Pine Script Handlers ───
  async function handleAddIndicator(code: string, title: string): Promise<boolean> {
    if (sessionController) {
      const ok = await sessionController.addPineIndicator(code, title);
      if (ok) {
        syncActiveIndicators();
        addSystemLog(`Indikator "${title}" berhasil diterapkan ke grafik.`, 'success');
      }
      return ok;
    }
    return false;
  }

  async function handleAddNativeIndicator(type: string, title?: string): Promise<boolean> {
    if (sessionController) {
      const ok = await sessionController.addNativeIndicator(type, undefined, title);
      if (ok) {
        syncActiveIndicators();
        addSystemLog(`Indikator native "${title || type}" berhasil diterapkan ke grafik.`, 'success');
      }
      return ok;
    }
    return false;
  }

  async function handleApplyIndicator(descriptor: any): Promise<boolean> {
    if (sessionController) {
      const ok = await sessionController.addIndicator(descriptor);
      if (ok) {
        syncActiveIndicators();
        addSystemLog(`Indikator "${descriptor?.title || 'Indicator'}" berhasil diterapkan ke grafik.`, 'success');
      }
      return ok;
    }
    return false;
  }

  function syncActiveIndicators() {
    if (sessionController) {
      activeIndicators = sessionController.getActiveIndicators();
    }
  }

  function handleRemoveIndicator(id: string) {
    sessionController?.removeIndicator(id);
    activeIndicators = activeIndicators.filter(i => i.id !== id);
    syncActiveIndicators();
    addSystemLog(`Indikator dihapus: ${id}`, 'info');
  }

  function handleToggleIndicatorVisibility(id: string) {
    sessionController?.toggleIndicatorVisibility(id);
    syncActiveIndicators();
  }

  function openPineWorkspace(afterReady: () => void) {
    workspaceMode = 'pine';
    void ensurePineEditorLoaded().then(async () => {
      await tick();
      schedulePageTimeout(() => {
        afterReady();
        window.dispatchEvent(new Event('resize'));
      }, 40);
    });
  }

  function handleOpenInEditor(code: string, title: string, id?: string) {
    editorInitialCode = code;
    editorInitialTitle = title;
    openPineWorkspace(() => pineEditorComponent?.loadScript(code, title, id));
    addSystemLog(`Membuka "${title}" di Pine Script IDE.`, 'info');
  }

  function handleOpenPineDraft(code: string, title: string) {
    openPineWorkspace(() => pineEditorComponent?.openDraft(code, title));
    addSystemLog(`Membuka draf "${title}" di Pine Script IDE.`, 'info');
  }

  function handleOpenIndicatorInPine(id: string, source?: string) {
    const found = activeIndicators.find((i) => i.id === id);
    const code = source || found?.source || '// Kode indikator tidak tersedia';
    const title = found?.title || 'Indicator.pine';
    handleOpenInEditor(code, title, id);
  }

  // Dynamic Typed Settings Modal State
  let isIndicatorSettingsOpen = $state(false);
  let configuringIndicator = $state<{
    id: string;
    title: string;
    nativeType?: string;
    schema?: any[];
    inputs?: Record<string, any>;
  } | null>(null);

  function handleConfigureIndicator(id: string) {
    if (!id) return;
    const found = activeIndicators.find((i) => i.id === id);
    const title = found?.title || id;
    const nativeType = id.startsWith('native:') ? id.replace(/^native:/, '') : (found?.source || id);

    let schema: any[] = [];
    let currentInputs: Record<string, any> = {};

    if (sessionController) {
      schema = sessionController.getIndicatorInputSchema(id);
      currentInputs = sessionController.getIndicatorInputs(id);
    }

    configuringIndicator = {
      id,
      title,
      nativeType,
      schema,
      inputs: { ...(found?.inputs || {}), ...currentInputs },
    };
    isIndicatorSettingsOpen = true;
  }

  function addSystemLog(
    msg: string,
    level: 'info' | 'success' | 'warn' | 'error',
    source: DiagnosticLogSource = 'app'
  ) {
    diagnosticLogger.log({ message: msg, level, source });
  }

  // ─── Layanan Tangkapan Layar Grafik (Offline Branded Snapshot) (#94) ───
  let snapshotComposerPromise: Promise<typeof import('../lib/services/snapshotComposer')> | null = null;
  function loadSnapshotComposer() {
    if (!snapshotComposerPromise) {
      snapshotComposerPromise = import('../lib/services/snapshotComposer').catch((err) => {
        snapshotComposerPromise = null;
        throw err;
      });
    }
    return snapshotComposerPromise;
  }

  async function getQuickSnapshotOptions(scope: 'active' | 'all' = 'active'): Promise<SnapshotOptions> {
    const { resolveSnapshotRequest } = await loadSnapshotComposer();
    return resolveSnapshotRequest({
      appSettings,
      symbol: activeSymbol,
      timeframe: activeTimeframe,
      providerId: activeProviderId || 'binance',
      lastPrice: ticker?.price ?? null,
      layout: currentLayout,
      scope,
      activePlans: currentActivePlans || [],
      showThesisCards,
      effectiveChartPresetOverride: effectiveChartThemePreset,
    });
  }

  async function handleQuickCopySnapshot() {
    isSnapshotProcessing = true;
    try {
      const scope = appSettings.snapshotScope ?? 'active';
      const thesisLayout = appSettings.snapshotThesisLayout ?? 'side-panel';
      const canvas = chartView?.getChartScreenshotCanvas(scope, thesisLayout);
      if (!canvas) {
        snapshotToast = {
          visible: true,
          type: 'error',
          message: 'Kanvas grafik belum siap atau tidak ditemukan.',
          timestamp: Date.now(),
        };
        return;
      }

      const { composeSnapshotAsync, exportSnapshot } = await loadSnapshotComposer();
      const options = await getQuickSnapshotOptions(scope);
      const composite = await composeSnapshotAsync(canvas, options);
      const exportRes = await exportSnapshot(composite, 'clipboard', options, appSettings.snapshotDirectory);

      if (exportRes.target === 'clipboard') {
        snapshotToast = {
          visible: true,
          type: 'copied',
          message: `Snapshot disalin ke clipboard! (PNG, ${exportRes.scaleMultiplier}x)`,
          thumbnailUrl: exportRes.thumbnailUrl,
          timestamp: Date.now(),
        };
        addSystemLog(`Snapshot ${options.metadata.symbol} disalin ke clipboard (PNG ${exportRes.scaleMultiplier}x)`, 'success');
      } else {
        notifySnapshotSaved(exportRes, exportRes.filename, exportRes.thumbnailUrl, true);
      }
    } catch (err: any) {
      console.error('[Snapshot] Gagal menyalin snapshot:', err);
      snapshotToast = {
        visible: true,
        type: 'error',
        message: err?.message || 'Gagal memproses snapshot grafik.',
        timestamp: Date.now(),
      };
    } finally {
      isSnapshotProcessing = false;
    }
  }

  function notifySnapshotSaved(
    saveRes: { isFallback?: boolean; filePath?: string },
    filename: string,
    thumbUrl?: string,
    isClipboardFallback = false
  ) {
    const isFallback = !!saveRes.isFallback;
    const target = saveRes.filePath || (isFallback ? `Downloads/${filename}` : filename);
    const toastMessage = isClipboardFallback
      ? 'Clipboard tidak diizinkan. Gambar otomatis disimpan ke berkas!'
      : (isFallback ? `Snapshot diunduh ke ${target}` : `Snapshot tersimpan di ${target}`);

    snapshotToast = {
      visible: true,
      type: 'saved',
      message: toastMessage,
      thumbnailUrl: thumbUrl,
      timestamp: Date.now(),
    };

    const logMessage = isClipboardFallback
      ? (isFallback
          ? `Clipboard diblokir. Snapshot dialihkan ke unduhan browser: ${target}`
          : `Clipboard diblokir. Snapshot disimpan di ${target}`)
      : (isFallback
          ? `Snapshot grafik dialihkan ke unduhan browser: ${target}`
          : `Snapshot grafik berhasil disimpan di: ${target}`);

    addSystemLog(logMessage, isClipboardFallback ? 'info' : 'success');
  }

  async function handleQuickDownloadSnapshot() {
    isSnapshotProcessing = true;
    try {
      const scope = appSettings.snapshotScope ?? 'active';
      const thesisLayout = appSettings.snapshotThesisLayout ?? 'side-panel';
      const canvas = chartView?.getChartScreenshotCanvas(scope, thesisLayout);
      if (!canvas) {
        snapshotToast = {
          visible: true,
          type: 'error',
          message: 'Kanvas grafik belum siap atau tidak ditemukan.',
          timestamp: Date.now(),
        };
        return;
      }

      const { composeSnapshotAsync, exportSnapshot } = await loadSnapshotComposer();
      const options = await getQuickSnapshotOptions(scope);
      const composite = await composeSnapshotAsync(canvas, options);
      const exportRes = await exportSnapshot(composite, 'file', options, appSettings.snapshotDirectory);
      if (exportRes.target === 'file') {
        notifySnapshotSaved(exportRes, exportRes.filename, exportRes.thumbnailUrl, false);
      }
    } catch (err: any) {
      console.error('[Snapshot] Gagal mengunduh snapshot:', err);
      snapshotToast = {
        visible: true,
        type: 'error',
        message: err?.message || 'Gagal mengunduh snapshot grafik.',
        timestamp: Date.now(),
      };
    } finally {
      isSnapshotProcessing = false;
    }
  }

  function handleOpenSnapshotPreview() {
    isSnapshotPreviewOpen = true;
    addSystemLog('Membuka dialog pratinjau snapshot...', 'info');
  }

  async function handleExportCsv() {
    const bars = sessionController?.getActiveBars() ?? [];
    if (bars.length === 0) {
      snapshotToast = {
        visible: true,
        type: 'error',
        message: $tr(
          'Data lilin chart durung siap diekspor dadi CSV.',
          'Data candle grafik belum tersedia untuk diekspor ke CSV.',
          'Chart candle data is not ready for CSV export.'
        ),
        timestamp: Date.now(),
      };
      return;
    }

    try {
      const { buildOhlcvCsv, buildCsvFilename, saveCsvToFile } = await import(
        '../lib/services/chartCsvExportService'
      );
      const csvContent = buildOhlcvCsv(bars);
      const filename = buildCsvFilename(activeSymbol, activeTimeframe, activeProviderId);
      const saveRes = await saveCsvToFile(csvContent, filename, appSettings.snapshotDirectory);
      addSystemLog(`Data OHLCV (${bars.length} bar) diekspor ke: ${saveRes.filePath || filename}`, 'success');
      snapshotToast = {
        visible: true,
        type: 'saved',
        message: saveRes.isFallback
          ? $tr(
              `CSV (${bars.length} bar) diundhuh nang ${saveRes.filePath}`,
              `CSV (${bars.length} bar) diunduh ke ${saveRes.filePath}`,
              `CSV (${bars.length} bars) downloaded to ${saveRes.filePath}`
            )
          : $tr(
              `CSV (${bars.length} bar) disimpen nang ${saveRes.filePath}`,
              `CSV (${bars.length} bar) disimpan di ${saveRes.filePath}`,
              `CSV (${bars.length} bars) saved to ${saveRes.filePath}`
            ),
        timestamp: Date.now(),
      };
    } catch (err: any) {
      console.error('[CSV Export] Gagal mengekspor data OHLCV:', err);
      snapshotToast = {
        visible: true,
        type: 'error',
        message:
          err?.message ||
          $tr(
            'Gagal ngekspor data chart nang CSV.',
            'Gagal mengekspor data grafik ke CSV.',
            'Failed to export chart data to CSV.'
          ),
        timestamp: Date.now(),
      };
    }
  }
</script>

<div class="app-layout">
  <!-- Top Master Navigation & Titlebar -->
  <Header
    {activeSymbol}
    {activeTimeframe}
    {currentLayout}
    {activeProviderId}
    {syncConfig}
    {activeIndicators}
    isDrawingToolbarVisible={!shellState.isLeftRailCollapsed}
    isReplayActive={replaySnapshot.active}
    isWatchlisted={isActiveSymbolWatchlisted}
    onToggleActiveWatchlist={handleToggleActiveWatchlist}
    onTimeframeChange={handleTimeframeChange}
    onLayoutChange={handleLayoutChange}
    activeWorkspace={workspaceState.activeWorkspace}
    isAutoSaveWorkspace={workspaceState.isAutoSaveEnabled}
    onToggleAutoSaveWorkspace={() => workspaceSession.toggleAutoSave()}
    onSaveWorkspace={(name, overwriteId) => workspaceSession.save(name, overwriteId)}
    onLoadWorkspace={(w) => workspaceSession.loadWorkspace(w)}
    onNewWorkspace={() => workspaceSession.newWorkspace()}
    onLog={(msg, level) => addSystemLog(msg, level || 'info')}
    onToggleSyncCrosshair={handleToggleSyncCrosshair}
    onToggleSyncViewport={handleToggleSyncViewport}
    onToggleSyncSymbol={handleToggleSyncSymbol}
    onToggleSyncDrawings={handleToggleSyncDrawings}
    onToggleSyncIndicators={handleToggleSyncIndicators}
    onToggleSyncStyle={handleToggleSyncStyle}
    onToggleDrawingToolbar={() => workspaceShellService.toggleLeftRail()}
    onToggleReplay={handleToggleReplay}
    onOpenIndicatorModal={() => (isIndicatorModalOpen = true)}
    onOpenSettingsModal={(tab: LegacySettingsTabId = 'general') => {
      settingsInitialTab = tab;
      isSettingsModalOpen = true;
    }}
    onOpenSymbolSearch={(prefillQuery) => {
      symbolSearchInitialQuery = typeof prefillQuery === 'string' ? prefillQuery : '';
      symbolSearchTriggerSource = 'explicit';
      isSymbolSearchOpen = true;
    }}
    favoriteTimeframes={appSettings.favoriteTimeframes}
    customTimeframes={appSettings.customTimeframes}
    onFavoriteTimeframesChange={(tfs) => handleUpdateSettings({ favoriteTimeframes: tfs })}
    onCustomTimeframesChange={(customs) => handleUpdateSettings({ customTimeframes: customs })}
    onRequestQuickCopySnapshot={handleQuickCopySnapshot}
    onRequestQuickDownloadSnapshot={handleQuickDownloadSnapshot}
    onExportCsv={handleExportCsv}
    onOpenSnapshotPreview={handleOpenSnapshotPreview}
    snapshotScaleMultiplier={appSettings.snapshotScaleMultiplier ?? 2}
    onSnapshotScaleMultiplierChange={(multiplier) => handleUpdateSettings({ snapshotScaleMultiplier: multiplier })}
    {isSnapshotProcessing}
    colorModePreference={appSettings.colorModePreference ?? 'system'}
    {systemIsDark}
    onCycleColorMode={handleCycleColorMode}
    {activePriceStyle}
    onPriceStyleChange={handlePriceStyleChange}
    hollowCandles={appSettings.hollowCandles ?? false}
    onToggleHollowCandles={() => handleUpdateSettings({ hollowCandles: !appSettings.hollowCandles })}
    {chartTabs}
    {activeChartTabId}
    onSelectChartTab={handleSelectChartTab}
    onAddChartTab={handleAddChartTab}
    onCloseChartTab={handleCloseChartTab}
    onReorderChartTabs={(fromIdx, toIdx) => chartTabsService.reorderTabs(fromIdx, toIdx)}
    livePrice={ticker?.price ?? null}
    liveChange24h={ticker?.change24h ?? null}
    {cfdPriceSide}
    {cfdQuote}
    onCfdPriceSideChange={(side) => {
      cfdPriceSide = side;
      void sessionController?.setCfdPriceSide(side);
      workspaceSession.triggerAutoSave();
    }}
    language={appSettings.language ?? 'jv'}
    onLanguageChange={(lang) => handleUpdateSettings({ language: lang })}
    onOpenStartupTutorial={() => (isStartupTutorialOpen = true)}
  />

  <!-- Main Viewport Area -->
  <main class="main-workspace {workspaceMode}">
    <!-- WORKSPACE UNIFIED VIEWPORT (Docked Structural Shell: Left Rail | Chart Canvas | Drawer Panel | Right Dock Rail) -->
    <div class="workspace-viewport mode-{workspaceMode}">
      {#if isPersistenceBootstrapped}
        <!-- 1. DOCKED LEFT RAIL: Drawing Toolbar (Lebar 44px struktural, zero overlap lilin) -->
      {#if workspaceMode === 'terminal'}
        <DrawingToolbar
          isCollapsed={shellState.isLeftRailCollapsed}
          onToggleCollapse={() => workspaceShellService.toggleLeftRail()}
          activeTool={activeDrawingTool}
          {snapMode}
          {stayMode}
          isLocked={isDrawingsLocked}
          isHidden={isDrawingsHidden}
          onSelectTool={handleSelectTool}
          onToggleSnap={handleToggleSnap}
          onToggleStay={handleToggleStay}
          onToggleLock={handleToggleLock}
          onToggleHide={handleToggleHide}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onClear={handleClear}
          onClearDrawings={handleClearDrawings}
          onClearIndicators={handleClearIndicators}
          onClearAll={handleClearAll}
          onOpenGestureGuide={() => (isDrawByHoldingModalOpen = true)}
          {hasActivePlans}
          {showThesisCards}
          onToggleThesisCards={() => openRightPlanTab({ subMode: 'preview' })}
        />
      {/if}

      <!-- 2. FLUID CENTER: Chart Canvas Area (Mulai tepat di sebelah kanan toolbar kiri) -->
      <div class="chart-canvas-area">
        <div class="chart-stage-wrap">
          <!-- Dynamic Floating Signal Badge (Tampil hanya saat mode Pine IDE dan ada strategi) -->
          {#if workspaceMode === 'pine' && activeStrategySummary}
            <div class="floating-strategy-badge obsidian-panel mono-nums">
              <div class="badge-item">
                <span class="badge-pip {activeStrategySummary.currentPosition.direction === 'long' ? 'badge-pip-bull' : activeStrategySummary.currentPosition.direction === 'short' ? 'badge-pip-bear' : ''}"></span>
                <span class="badge-bold">
                  POSITION: {activeStrategySummary.currentPosition.direction.toUpperCase()}
                  {#if activeStrategySummary.currentPosition.direction !== 'flat'}
                    ({activeStrategySummary.currentPosition.size} {activeSymbol.replace('USDT', '')})
                  {/if}
                </span>
              </div>
              <div class="badge-divider"></div>
              <div class="badge-item">
                <span class="badge-label">NET PnL:</span>
                <span class="{activeStrategySummary.netProfit >= 0 ? 'badge-val-bull' : 'badge-val-bear'}">
                  {activeStrategySummary.netProfit >= 0 ? '+' : ''}${activeStrategySummary.netProfit.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  ({activeStrategySummary.netProfitPercent >= 0 ? '+' : ''}{activeStrategySummary.netProfitPercent}%)
                </span>
              </div>
              <div class="badge-divider"></div>
              <div class="badge-item">
                <span class="badge-label">WIN RATE:</span>
                <span class="badge-val">{activeStrategySummary.winRate}%</span>
              </div>
            </div>
          {/if}

          <!-- WebGL2 Vela Chart Core (PERSISTENT SINGLETON INSTANCE) -->
          <Chart
            bind:this={chartView}
            bind:sessionController={sessionController}
            symbol={activeSymbol}
            timeframe={activeTimeframe}
            defaultTimeframe={appSettings.defaultTimeframe || '15m'}
            layout={currentLayout}
            providerId={activeProviderId}
            workspaceId={workspaceState.activeWorkspace?.id || 'default_workspace'}
            gridMode={appSettings.gridMode || 'normal'}
            themePreset={effectiveChartThemePreset as any}
            customPalette={appSettings.syncChartWithAppTheme !== false ? appSettings.customPalette : undefined}
            customBullColor={appSettings.customBullColor}
            customBearColor={appSettings.customBearColor}
            customChartBackground={appSettings.customChartBackground}
            fontSize={appSettings.fontSize || 12}
            fontFamilyUi={appSettings.fontFamilyUi}
            fontFamilyMono={appSettings.fontFamilyMono}
            timezone={appSettings.timezone || 'Asia/Jakarta'}
            marketSession={appSettings.marketSession ?? 'regular'}
            {syncConfig}
            showWatermark={appSettings.showWatermark}
            showCurrentPriceLine={appSettings.showCurrentPriceLine ?? true}
            showPriceScaleCountdown={appSettings.showPriceScaleCountdown ?? false}
            showVolume={appSettings.showVolume ?? true}
            showIndicatorPriceLabels={appSettings.showIndicatorPriceLabels ?? true}
            showDrawingPriceLabels={appSettings.showDrawingPriceLabels ?? true}
            hollowCandles={appSettings.hollowCandles ?? false}
            mainPaneObjectsOpacity={appSettings.mainPaneObjectsOpacity ?? 1}
            showAlertLines={appSettings.showAlertLines ?? true}
            executionBridgeEnabled={Boolean(appSettings.executionBridgeEnabled)}
            brokerShowChartLines={appSettings.brokerShowChartLines !== false}
            brokerInstantDrag={Boolean(appSettings.brokerInstantDrag)}
            brokerOneClickOrder={Boolean(appSettings.brokerOneClickOrder)}
            brokerFloatingQuickTrade={Boolean(appSettings.brokerFloatingQuickTrade)}
            livePrice={ticker?.price ?? null}
            {cfdPriceSide}
            onCfdQuoteUpdate={(quote) => {
              const activeIdent = resolveInstrumentIdentity(activeSymbol, { activeVenue: activeProviderId });
              if (
                activeProviderId === 'bitunix-cfd' &&
                quote.symbol.toUpperCase() === activeIdent.symbol.toUpperCase()
              ) {
                cfdQuote = quote;
              }
            }}
            onBrokerLog={(msg, level) => addSystemLog(msg, level || 'info')}
            securityWatermark={appSettings.securityWatermark}
            userProfile={appSettings.userProfile}
            onActiveIndicatorsChange={(list) => {
              activeIndicators = list;
              areAllIndicatorsHidden = sessionController?.areAllIndicatorsHidden() ?? false;
            }}
            onActiveCellChange={handleActiveCellChange}
            onPriceStyleChange={(style) => (activePriceStyle = style)}
            onStrategyUpdate={handleStrategyUpdate}
            onRequestCreateAlert={handleRequestCreateAlert}
            onRequestCreateTrendlineAlert={(sym, drawing) =>
              handleRequestCreateAlert(sym, undefined, null, drawing)
            }
            onRequestEditAlert={(alert) => handleRequestCreateAlert(alert.symbol, alert.targetPrice, alert)}
            onRequestOpenSettings={() => (isSettingsModalOpen = true)}
            onConfigureIndicator={handleConfigureIndicator}
            onOpenIndicatorInPine={handleOpenIndicatorInPine}
            onOpenTradePlanPaste={(text) =>
              openRightPlanTab({
                subMode: text ? 'text' : 'form',
                initialText: text || ''
              })
            }
            onEditPlan={(planId) => openRightPlanTab({ subMode: 'form', planId })}
            onVelaThemeSelect={handleVelaThemeSelect}
            onSessionStateChange={(st) => {
              chartSessionState = st;
            }}
            onPersistableStateChange={() => (chartDirtyTick += 1)}
          />

          {#if replaySnapshot.active && ReplayBarComp}
            <ReplayBarComp
              onClose={() => {
                replaySession.close();
                addSystemLog('Bar Replay ditutup. Kembali ke data pasar live.', 'info');
              }}
            />
          {/if}
        </div>

        {#if appSettings.executionBridgeEnabled && workspaceMode === 'terminal' && BottomTradingDrawerComp}
          <BottomTradingDrawerComp
            oneClickOrder={Boolean(appSettings.brokerOneClickOrder)}
            showChartLines={appSettings.brokerShowChartLines !== false}
            onToggleChartLines={() =>
              handleUpdateSettings({ brokerShowChartLines: appSettings.brokerShowChartLines === false })
            }
            onLog={(msg: string, level?: 'info' | 'success' | 'warn') => addSystemLog(msg, level || 'info')}
          />
        {/if}
      </div>

      <!-- 3. RIGHT DRAWER COLUMN: Side-by-side Pine Editor atau Drawer Watchlist -->
      {#if workspaceMode === 'pine'}
        <!-- Draggable Resizer Splitter -->
        <div
          class="side-panel-resizer"
          title="Tarik atau gunakan tombol Panah Kiri/Kanan untuk mengubah lebar Pine IDE"
          role="slider"
          aria-orientation="vertical"
          aria-label="Ubah lebar panel Pine IDE"
          aria-valuemin={340}
          aria-valuemax={850}
          aria-valuenow={pinePanelWidth}
          tabindex="0"
          onpointerdown={handleStartResizePinePanel}
          onkeydown={handlePineResizerKeyDown}
        >
          <div class="resizer-grip"></div>
        </div>

        <div class="side-panel-container" style="width: {pinePanelWidth}px">
          {#if PineEditorComp}
            <PineEditorComp
              bind:this={pineEditorComponent}
              isOpen={true}
              initialCode={editorInitialCode}
              initialTitle={editorInitialTitle}
              activeSymbol={activeSymbol}
              activeTimeframe={activeTimeframe}
              providerId={activeProviderId}
              themePreset={(effectiveThemePreset as ThemePresetId) || 'signature'}
              customPalette={appSettings.customPalette}
              getActiveCandles={() => sessionController?.getActiveBars() ?? []}
              onClose={() => handleWorkspaceModeChange('terminal')}
              onAddToChart={handleAddIndicator}
              onStrategyUpdate={handleStrategyUpdate}
            />
          {/if}
        </div>
      {:else if shellState.isRightDockOpen}
        <WatchlistPanel
          isOpen={shellState.isRightDockOpen}
          activeTab={shellState.activeRightDockTab || shellState.lastOpenedRightDockTab}
          {activeSymbol}
          {activeProviderId}
          {activeTimeframe}
          timezone={appSettings.timezone}
          {watchlistSymbols}
          {activeIndicators}
          {activeDrawings}
          {selectedDrawingId}
          showVolume={appSettings.showVolume ?? true}
          onToggleVolumeVisibility={handleToggleVolumeVisibility}
          showAlertLines={appSettings.showAlertLines ?? true}
          onToggleAlertLines={() => handleUpdateSettings({ showAlertLines: appSettings.showAlertLines === false })}
          indicatorNotificationsEnabled={appSettings.indicatorNotificationsEnabled !== false}
          onToggleIndicatorNotifications={() => handleUpdateSettings({ indicatorNotificationsEnabled: appSettings.indicatorNotificationsEnabled === false })}
          onSelectSymbol={handleSymbolChange}
          onWatchlistChange={handleWatchlistChange}
          onToggleIndicatorVisibility={handleToggleIndicatorVisibility}
          onRemoveIndicator={handleRemoveIndicator}
          onConfigureIndicator={handleConfigureIndicator}
          onOpenIndicatorInPine={handleOpenIndicatorInPine}
          onToggleDrawingVisibility={(id) => chartDrawingController.toggleDrawingVisibility(id)}
          onToggleDrawingLock={(id) => chartDrawingController.toggleDrawingLock(id)}
          onRemoveDrawing={(id) => chartDrawingController.deleteDrawing(id)}
          onSelectDrawing={(id) => chartDrawingController.selectDrawing(id)}
          onBulkHideDrawings={(hidden) => chartDrawingController.bulkHideDrawings(hidden)}
          onBulkLockDrawings={(locked) => chartDrawingController.bulkLockDrawings(locked)}
          onBulkDeleteDrawings={() => chartDrawingController.bulkDeleteDrawings()}
          onClearRembugDrawings={() => {
            void mcpBootFacade.clearMcpDrawings('chat');
          }}
          onClearAllAiDrawings={() => {
            void mcpBootFacade.clearMcpDrawings('all');
          }}
          activePlans={currentActivePlans}
          {showThesisCards}
          onToggleThesisCards={() => chartDrawingController.planLifecycle.toggleThesisCardsVisible()}
          {showContextZones}
          onToggleContextZones={() => chartDrawingController.planLifecycle.toggleContextZonesVisible()}
          onRemovePlan={(id) => chartDrawingController.removePlan(id)}
          onTogglePlanVisibility={(id) => chartDrawingController.planLifecycle.togglePlanVisibility(id)}
          currentPrice={ticker?.price ?? null}
          tickSize={ticker?.price ? getAdaptiveTickSize(ticker.price, undefined, activeSymbol) : undefined}
          {planActivationRequest}
          onConsumePlanActivation={handleConsumePlanActivation}
          onApplyPlan={handleApplyPlanFromTab}
          onUpdatePlan={handleUpdatePlanFromTab}
          onEditPlan={(planId) => openRightPlanTab({ subMode: 'form', planId })}
          onOpenPlanTab={(subMode = 'preview') => openRightPlanTab({ subMode })}
          onFocusEventTimestamp={(ts) => chartView?.focusTimestamp?.(ts)}
          activeBrokerId={appSettings.activeBrokerId ?? 'binance'}
          brokerInstantDrag={Boolean(appSettings.brokerInstantDrag)}
          brokerOneClickOrder={Boolean(appSettings.brokerOneClickOrder)}
          brokerShowChartLines={appSettings.brokerShowChartLines !== false}
          brokerFloatingQuickTrade={Boolean(appSettings.brokerFloatingQuickTrade)}
          brokerAutoApplyProtection={Boolean(appSettings.brokerAutoApplyProtection)}
          brokerDefaultProtection={appSettings.brokerDefaultProtection}
          onUpdateBrokerPrefs={(patch) => handleUpdateSettings(patch)}
          onSelectBroker={(bId) => handleUpdateSettings({ activeBrokerId: bId })}
          onOpenBrokerSettings={() => {
            settingsInitialTab = 'broker';
            isSettingsModalOpen = true;
          }}
          onOpenRembugSettings={() => {
            settingsInitialTab = 'rembug';
            isSettingsModalOpen = true;
          }}
          onPreviewPlanFromRembug={(rawText) =>
            openRightPlanTab({ subMode: 'preview', initialText: rawText })}
          onOpenPineDraftFromRembug={(code) =>
            handleOpenPineDraft(code, `Rembug_Draft_${new Date().toISOString().slice(11, 16).replace(':', '')}.pine`)}
          onLog={(msg, level) => addSystemLog(msg, level || 'info')}
          onRequestCreateAlert={() => handleRequestCreateAlert(activeSymbol)}
          onRequestEditAlert={(alert) => handleRequestCreateAlert(alert.symbol, alert.targetPrice, alert)}
        />
      {/if}

      <!-- 4. PERMANENT RIGHT DOCK RAIL: Ikon Vertikal 38px selalu hadir di tepi kanan -->
      <RightDockRail
        isOpen={shellState.isRightDockOpen}
        activeTab={shellState.activeRightDockTab}
        {workspaceMode}
        activeAlertsCount={allAlerts.filter((a) => a.active && !a.triggered).length}
        activeIndicatorsCount={activeIndicators.length}
        activePlansCount={currentActivePlans.filter((p) => !p.symbol || isSameSymbol(p.symbol, activeSymbol)).length}
        showOrderTab={Boolean(appSettings.executionBridgeEnabled)}
        onToggleTab={(tab) => {
          if (workspaceMode === 'pine') {
            handleWorkspaceModeChange('terminal');
          }
          if (tab === 'plan') {
            planActivationRequest = null;
          }
          workspaceShellService.toggleRightDockTab(tab);
        }}
        onToggleHider={() => {
          if (workspaceMode === 'pine') {
            handleWorkspaceModeChange('terminal');
          } else {
            workspaceShellService.toggleRightDockHider();
          }
        }}
        onTogglePineMode={() => {
          handleWorkspaceModeChange(workspaceMode === 'pine' ? 'terminal' : 'pine');
        }}
      />
      {/if}
    </div>
  </main>

  <!-- Interactive Terminal Console Drawer (Collapsible [Ctrl+`]) -->
  {#if isConsoleDrawerOpen && DiagnosticConsoleDrawerComp}
    <DiagnosticConsoleDrawerComp onClose={() => (isConsoleDrawerOpen = false)} />
  {/if}

  <!-- Bottom System Status Bar (Fixed 26px) -->
  <StatusBar
    isConsoleOpen={isConsoleDrawerOpen}
    settings={appSettings}
    session={chartSessionState.session}
    sessionAvailable={chartSessionState.sessionAvailable}
    areIndicatorsHidden={areAllIndicatorsHidden}
    onRestoreIndicators={() => {
      if (!sessionController) return;
      const hidden = sessionController.toggleAllIndicatorsVisibility();
      areAllIndicatorsHidden = hidden;
      addSystemLog(`Visibilitas seluruh indikator (Alt+J): ${hidden ? 'DISEMBUNYIKAN' : 'DITAMPILKAN'}`, 'info');
    }}
    onHideMarketSessionsFooter={() => handleUpdateSettings({ showWorldClocks: false })}
    onToggleQuarterlyTheory={(next) => handleUpdateSettings({ showQuarterlyTheory: next })}
    onOpenEventsTab={() => workspaceShellService.openRightDockTab('events')}
    onSelectTimezone={(tz) => handleUpdateSettings({ timezone: tz })}
    onToggleSession={() => {
      const next = sessionController?.toggleSession() ?? ((appSettings.marketSession ?? 'regular') === 'regular' ? 'extended' : 'regular');
      handleUpdateSettings({ marketSession: next });
    }}
    onToggleConsole={() => (isConsoleDrawerOpen = !isConsoleDrawerOpen)}
    onOpenAbout={() => {
      settingsInitialTab = 'about';
      isSettingsModalOpen = true;
    }}
  />

  <!-- Preferences & Settings Modal (Clean Screen Policy) -->
  {#if isSettingsModalOpen && SettingsModalComp}
    <SettingsModalComp
      isOpen={isSettingsModalOpen}
      settings={appSettings}
      {activeProviderId}
      initialTab={settingsInitialTab}
      sessionState={chartSessionState}
      onSetSession={(mode: MarketSession) => {
        sessionController?.setSession(mode);
        handleUpdateSettings({ marketSession: mode });
      }}
      onClose={() => {
        isSettingsModalOpen = false;
      }}
      onUpdateSettings={handleUpdateSettings}
      onProviderChange={handleProviderChange}
      onOpenChartSettings={(sec?: string) => chartView?.openChartSettings(sec)}
      onSaveChartAsDefault={() => sessionController?.saveCurrentSettingsAsDefault() ?? false}
      onResetChartFactory={() => sessionController?.resetSettingsToFactory()}
      onOpenGestureGuide={() => (isDrawByHoldingModalOpen = true)}
      onReplayTutorial={() => (isStartupTutorialOpen = true)}
    />
  {/if}

  <!-- Symbol Search Modal (Global via Header / Ctrl+K / Watchlist) -->
  {#if isSymbolSearchOpen && SymbolSearchModalComp}
    <SymbolSearchModalComp
      isOpen={isSymbolSearchOpen}
      activeSymbol={activeSymbol}
      {activeProviderId}
      {watchlistSymbols}
      initialQuery={symbolSearchInitialQuery}
      triggerSource={symbolSearchTriggerSource}
      onSelectSymbol={handleSymbolChange}
      onToggleWatchlistSymbol={handleToggleWatchlistSymbolFromSearch}
      onOpenFeedSettings={() => {
        isSymbolSearchOpen = false;
        settingsInitialTab = 'feed';
        isSettingsModalOpen = true;
      }}
      onClose={() => {
        isSymbolSearchOpen = false;
        symbolSearchInitialQuery = '';
        symbolSearchTriggerSource = 'explicit';
      }}
    />
  {/if}

  <!-- Timeframe Quick Input Bar (Pill Melayang saat mengetik angka di kanvas) -->
  <TimeframeQuickBar
    isOpen={isTimeframeQuickBarOpen}
    initialInput={timeframeQuickBarInitialInput}
    currentTimeframe={activeTimeframe}
    {activeProviderId}
    onApply={(newTf) => {
      handleTimeframeChange(newTf as Timeframe);
      sessionController?.setTimeframe(activeTimeframe);
    }}
    onClose={() => {
      isTimeframeQuickBarOpen = false;
      timeframeQuickBarInitialInput = '';
    }}
  />


  <!-- Indicator Library Modal -->
  {#if isIndicatorModalOpen && IndicatorModalComp}
    <IndicatorModalComp
      isOpen={isIndicatorModalOpen}
      onClose={() => (isIndicatorModalOpen = false)}
      onSelectIndicator={handleAddIndicator}
      onSelectNativeIndicator={handleAddNativeIndicator}
      onApplyIndicator={handleApplyIndicator}
      onOpenInEditor={handleOpenInEditor}
    />
  {/if}

  <!-- Dynamic Native & Pine Indicator Settings Dialog -->
  {#if isIndicatorSettingsOpen && configuringIndicator && IndicatorSettingsModalComp}
    <IndicatorSettingsModalComp
      isOpen={isIndicatorSettingsOpen}
      indicatorId={configuringIndicator.id}
      indicatorTitle={configuringIndicator.title}
      nativeType={configuringIndicator.nativeType}
      schema={configuringIndicator.schema}
      inputs={configuringIndicator.inputs}
      themePreset={effectiveChartThemePreset as any}
      customPalette={appSettings.syncChartWithAppTheme !== false ? appSettings.customPalette : undefined}
      customCandleColors={{ bullColor: appSettings.customBullColor, bearColor: appSettings.customBearColor }}
      onClose={() => {
        isIndicatorSettingsOpen = false;
        configuringIndicator = null;
      }}
      onChange={(draft: Record<string, any>) => {
        if (sessionController && configuringIndicator) {
          sessionController.updateIndicatorInputs(configuringIndicator.id, draft);
        }
      }}
      onRevert={(prev: Record<string, any>) => {
        if (sessionController && configuringIndicator) {
          sessionController.updateIndicatorInputs(configuringIndicator.id, prev);
        }
      }}
      onApply={(finalInputs: Record<string, any>) => {
        if (sessionController && configuringIndicator) {
          sessionController.updateIndicatorInputs(configuringIndicator.id, finalInputs);
        }
        addSystemLog(`Pengaturan parameter indikator "${configuringIndicator?.title}" diperbarui.`, 'info');
      }}
    />
  {/if}

  <!-- Create & Edit Price Alert Modal -->
  {#if isCreateAlertModalOpen && CreateAlertModalComp}
    <CreateAlertModalComp
      isOpen={isCreateAlertModalOpen}
      chartSymbol={activeSymbol}
      providerId={activeProviderId}
      chartTickSize={ticker?.price ? getAdaptiveTickSize(ticker.price, undefined, activeSymbol) : undefined}
      initialSymbol={createAlertSymbol}
      initialPrice={createAlertTargetPrice}
      editingAlert={editingAlert}
      trendlineDrawing={createAlertTrendlineDrawing}
      currentMarketPrice={ticker?.price || 0}
      availableSymbols={watchlistSymbols}
      onClose={() => {
        isCreateAlertModalOpen = false;
        editingAlert = null;
        createAlertTrendlineDrawing = null;
      }}
      onCreated={(newAlert: any) => {
        const targetSym = newAlert.symbol || activeSymbol;
        const priceStr = formatPriceWithQuoteSymbol(
          newAlert.targetPrice,
          resolveInstrumentIdentity(targetSym, { activeVenue: activeProviderId }).quote,
          targetSym
        );
        addSystemLog(`Price Alert dibuat: ${newAlert.symbol} @ ${priceStr}`, 'success');
      }}
      onUpdated={(upAlert: any) => {
        const targetSym = upAlert.symbol || activeSymbol;
        const priceStr = formatPriceWithQuoteSymbol(
          upAlert.targetPrice,
          resolveInstrumentIdentity(targetSym, { activeVenue: activeProviderId }).quote,
          targetSym
        );
        addSystemLog(`Price Alert diperbarui: ${upAlert.symbol} @ ${priceStr}`, 'success');
      }}
    />
  {/if}

  <!-- Alert Triggered Floating Toasts -->
  <AlertNotificationToast
    alerts={triggeredAlertsToasts}
    {activeProviderId}
    onSelectSymbol={handleSymbolChange}
    onMuteIndicator={(muteKey) => {
      pineAlertBridge.setIndicatorAlertMuted(muteKey, true);
      addSystemLog(`Notifikasi indikator dibisukan (${muteKey}).`, 'info');
    }}
    onDismiss={handleDismissAlertToast}
  />

  {#if favoritesHintToast}
    <div class="broker-exec-toast obsidian-panel kind-protection" role="status" aria-live="polite">
      <span>{favoritesHintToast}</span>
      <button type="button" onclick={() => (favoritesHintToast = null)}><X size={12} /></button>
    </div>
  {/if}

  {#if brokerExecutionToast}
    <div class="broker-exec-toast obsidian-panel mono-nums kind-{brokerExecutionToast.kind}">
      <span>{brokerExecutionToast.message}</span>
      <button type="button" onclick={() => (brokerExecutionToast = null)}><X size={12} /></button>
    </div>
  {/if}

  {#if mcpMutationToast}
    <div class="mcp-mutation-toast obsidian-panel mono-nums" role="status" aria-live="polite">
      <span class="mcp-toast-badge">{mcpMutationToast.source === 'chat' ? 'REMBUG' : 'MCP'}</span>
      <span class="mcp-toast-msg">{mcpMutationToast.message}</span>
      <button
        type="button"
        class="mcp-toast-action"
        onclick={() => {
          chartDrawingController.undo();
          mcpMutationToast = null;
        }}
      >
        Undo
      </button>
      {#if mcpMutationToast.hasChatDrawings}
        <button
          type="button"
          class="mcp-toast-action danger"
          onclick={() => {
            void mcpBootFacade.clearMcpDrawings('chat');
            mcpMutationToast = null;
          }}
        >
          {$tr('Resik Rembug', 'Bersihkan Coretan Rembug', 'Clear Rembug')}
        </button>
      {/if}
      {#if mcpMutationToast.hasMcpDrawings || mcpMutationToast.hasChatDrawings}
        <button
          type="button"
          class="mcp-toast-action danger"
          onclick={() => {
            void mcpBootFacade.clearMcpDrawings('all');
            mcpMutationToast = null;
          }}
        >
          {$tr('Resik Kabeh AI', 'Bersihkan Semua AI', 'Clear All AI')}
        </button>
      {/if}
      <button
        type="button"
        class="mcp-toast-close"
        aria-label="Tutup notifikasi MCP"
        onclick={() => (mcpMutationToast = null)}
      >
        <X size={12} />
      </button>
    </div>
  {/if}

  <!-- Snapshot Quick Toast Feedback (#94) -->
  <SnapshotToast
    toast={snapshotToast}
    onDismiss={() => { snapshotToast = null; }}
    onQuickDownload={handleQuickDownloadSnapshot}
    onOpenPreview={handleOpenSnapshotPreview}
  />

  <!-- Interactive Snapshot Preview Modal (#95, #135) -->
  {#if isSnapshotPreviewOpen && SnapshotPreviewModalComp}
    <SnapshotPreviewModalComp
      isOpen={isSnapshotPreviewOpen}
      {activeSymbol}
      {activeTimeframe}
      {activeProviderId}
      currentPrice={ticker?.price || null}
      {currentLayout}
      {appSettings}
      activePlans={currentActivePlans}
      {showThesisCards}
      getScreenshotCanvas={(scope: any, thesisLayout: any) => chartView?.getChartScreenshotCanvas(scope, thesisLayout) || null}
      onUpdateSettings={handleUpdateSettings}
      onClose={() => { isSnapshotPreviewOpen = false; }}
      onLog={(msg: string, type?: 'info' | 'success' | 'warn') => addSystemLog(msg, type || 'info')}
    />
  {/if}

  <!-- Kamus Glosarium Keyboard Shortcuts Modal (? / F1) -->
  {#if isShortcutCheatsheetOpen && ShortcutCheatsheetModalComp}
    <ShortcutCheatsheetModalComp
      isOpen={isShortcutCheatsheetOpen}
      onClose={() => (isShortcutCheatsheetOpen = false)}
      onOpenGestureGuide={() => (isDrawByHoldingModalOpen = true)}
    />
  {/if}

  <!-- Modal Panduan Visual Draw by Holding (Tiket #107) -->
  {#if isDrawByHoldingModalOpen && DrawByHoldingModalComp}
    <DrawByHoldingModalComp
      isOpen={isDrawByHoldingModalOpen}
      onClose={() => (isDrawByHoldingModalOpen = false)}
    />
  {/if}

  <!-- Interactive First-Run Startup Spotlight Tour (ADR-0032) -->
  {#if isStartupTutorialOpen && StartupTutorialModalComp}
    <StartupTutorialModalComp
      isOpen={isStartupTutorialOpen}
      settings={appSettings}
      onUpdateSettings={handleUpdateSettings}
      onComplete={() => (isStartupTutorialOpen = false)}
      onOpenBrokerSettings={() => {
        settingsInitialTab = 'broker';
        isSettingsModalOpen = true;
      }}
    />
  {/if}
</div>

<style>
  .app-layout {
    width: 100vw;
    height: 100vh;
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 2px;
    background-color: var(--bg-shell, #08080A);
    color: var(--text-main);
    overflow: hidden;
    position: relative;
    font-family: var(--font-sans);
  }

  .main-workspace {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-height: 0;
    overflow: hidden;
    position: relative;
  }

  /* WORKSPACE UNIFIED VIEWPORT STYLING */
  .workspace-viewport {
    display: flex;
    flex-direction: row;
    flex: 1;
    gap: 2px;
    width: 100%;
    height: 100%;
    min-height: 0;
    overflow: hidden;
    position: relative;
  }

  .chart-canvas-area {
    flex: 1;
    position: relative;
    width: 100%;
    height: 100%;
    min-height: 0;
    min-width: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .chart-stage-wrap {
    flex: 1;
    min-height: 0;
    position: relative;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .broker-exec-toast {
    position: fixed;
    right: 54px;
    bottom: 42px;
    z-index: 1620;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 12px;
    border-radius: 7px;
    background: var(--bg-surface);
    border: 1px solid var(--brand-cyan);
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.55);
    font-size: 11px;
    color: var(--text-main);
  }
  .broker-exec-toast.kind-profit { border-color: var(--bull-color); }
  .broker-exec-toast.kind-loss { border-color: var(--bear-color); }
  .broker-exec-toast.kind-protection { border-color: var(--status-warn, #f59e0b); }
  .broker-exec-toast button {
    border: none;
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
    padding: 0;
  }

  .mcp-mutation-toast {
    position: fixed;
    right: 54px;
    bottom: 84px;
    z-index: 1625;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 7px 10px;
    border-radius: 7px;
    background: var(--bg-surface);
    border: 1px solid var(--brand-pink, #ff69b4);
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.55);
    font-size: 11px;
    color: var(--text-main);
  }
  .mcp-toast-badge {
    padding: 1px 5px;
    border-radius: 4px;
    background: color-mix(in srgb, var(--brand-pink) 16%, transparent);
    color: var(--brand-pink);
    font-weight: 700;
    font-size: 10px;
  }
  .mcp-toast-msg {
    max-width: 280px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .mcp-toast-action {
    border: 1px solid var(--border-subtle, color-mix(in srgb, var(--text-main) 14%, transparent));
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
    color: var(--text-main);
    border-radius: 4px;
    padding: 2px 7px;
    font-size: 10px;
    font-weight: 600;
    cursor: pointer;
  }
  .mcp-toast-action:hover {
    border-color: var(--brand-cyan);
    color: var(--brand-cyan);
  }
  .mcp-toast-action.danger:hover {
    border-color: var(--bear-color);
    color: var(--bear-color);
  }
  .mcp-toast-close {
    border: none;
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
    padding: 0;
  }

  /* Draggable Splitter Handle between Chart and Pine IDE */
  .side-panel-resizer {
    width: 4px;
    height: 100%;
    background-color: var(--bg-shell, #08080A);
    border: none;
    cursor: col-resize;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    z-index: 25;
    transition: background-color 0.15s ease;
  }

  .side-panel-resizer:hover,
  .side-panel-resizer:active,
  .side-panel-resizer:focus-visible {
    background-color: var(--brand-cyan);
    outline: none;
  }

  .resizer-grip {
    width: 1px;
    height: 24px;
    background-color: var(--border-bright, #334155);
  }

  .side-panel-container {
    height: 100%;
    min-height: 0;
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    z-index: 20;
  }

  /* Side Panel Layout */

  .text-bull {
    color: var(--bull-color);
  }

  @keyframes slideUp {
    from {
      transform: translateY(100%);
    }
    to {
      transform: translateY(0);
    }
  }
</style>
