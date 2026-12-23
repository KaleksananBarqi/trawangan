<script lang="ts">
  import { onMount, onDestroy } from "svelte";
  import { isSectionToken } from "../services/watchlistUtils";
  import { loadLazyComponent, getCachedComponent } from "../utils/lazyComponent";
  import WatchlistTab from "./right-dock/WatchlistTab.svelte";
  import AlertsTab from "./right-dock/AlertsTab.svelte";
  import LayersTab from "./right-dock/LayersTab.svelte";
  import EventsTab from "./right-dock/EventsTab.svelte";
  import DataWindow from "./DataWindow.svelte";
  import { watchlistRegistry } from "../services/watchlistRegistryService";
  import {
    adjustPanelWidthByKeyboard,
    startEdgeResizeSession,
    type EdgeResizeSession,
  } from "../services/panelResizeHelper";
  import { storage, onPersistenceReady } from "../services/persistence";
  import { readClampedPanelWidth } from "../services/persistence/uiPreferencesHelper";
  import type { RightDockTab } from "../services/workspaceShellService";
  import type { ParsedTradingPlan } from "../services/planParserService";
  import type {
    ApplyPlanFromTabOptions,
    TradePlanActivationRequest,
    TradePlanTabSubMode,
    UpdatePlanFromTabOptions,
  } from "../services/tradePlanFormService";
  import type { ActiveTradingPlan } from "../services/tradingPlanLifecycle";
  import type {
    BrokerDefaultProtectionPreset,
    BrokerId,
    PriceAlert,
    WatchlistRecord,
  } from "../types/market";

  interface Props {
    isOpen: boolean;
    activeTab?: RightDockTab;
    activeSymbol: string;
    activeProviderId?: string;
    activeTimeframe?: string;
    timezone?: string;
    watchlistSymbols?: string[];
    activeIndicators?: {
      id: string;
      title: string;
      language?: "pine" | "native";
      visible: boolean;
      source?: string;
      inputs?: any;
    }[];
    activeDrawings?: any[];
    selectedDrawingId?: string | null;
    showVolume?: boolean;
    onToggleVolumeVisibility?: () => void;
    onSelectSymbol: (symbol: string, providerId?: string) => void;
    onToggleIndicatorVisibility?: (id: string) => void;
    onRemoveIndicator?: (id: string) => void;
    onConfigureIndicator?: (id: string) => void;
    onOpenIndicatorInPine?: (id: string, source?: string) => void;
    onToggleDrawingVisibility?: (id: string) => void;
    onToggleDrawingLock?: (id: string) => void;
    onRemoveDrawing?: (id: string) => void;
    onSelectDrawing?: (id: string | null) => void;
    onBulkHideDrawings?: (hidden: boolean) => void;
    onBulkLockDrawings?: (locked: boolean) => void;
    onBulkDeleteDrawings?: () => void;
    onClearRembugDrawings?: () => void;
    onClearAllAiDrawings?: () => void;
    onWatchlistChange?: (symbols: string[]) => void;
    onRequestCreateAlert?: () => void;
    onRequestEditAlert?: (alert: PriceAlert) => void;
    showAlertLines?: boolean;
    onToggleAlertLines?: () => void;
    indicatorNotificationsEnabled?: boolean;
    onToggleIndicatorNotifications?: () => void;
    activePlans?: ActiveTradingPlan[];
    showThesisCards?: boolean;
    onToggleThesisCards?: () => void;
    showContextZones?: boolean;
    onToggleContextZones?: () => void;
    onRemovePlan?: (id: string) => void;
    onTogglePlanVisibility?: (id: string) => void;
    currentPrice?: number | null;
    tickSize?: number;
    planActivationRequest?: TradePlanActivationRequest | null;
    onConsumePlanActivation?: (nonce: number) => void;
    onApplyPlan?: (
      plan: ParsedTradingPlan,
      options?: ApplyPlanFromTabOptions,
    ) => Promise<any> | any;
    onUpdatePlan?: (
      planId: string,
      plan: ParsedTradingPlan,
      options?: UpdatePlanFromTabOptions,
    ) => Promise<any> | any;
    onEditPlan?: (planId: string) => void;
    onOpenPlanTab?: (subMode?: TradePlanTabSubMode) => void;
    onFocusEventTimestamp?: (timestampMs: number) => void;
    activeBrokerId?: BrokerId;
    brokerInstantDrag?: boolean;
    brokerOneClickOrder?: boolean;
    brokerShowChartLines?: boolean;
    brokerFloatingQuickTrade?: boolean;
    brokerAutoApplyProtection?: boolean;
    brokerDefaultProtection?: BrokerDefaultProtectionPreset;
    onUpdateBrokerPrefs?: (patch: {
      brokerInstantDrag?: boolean;
      brokerOneClickOrder?: boolean;
      brokerShowChartLines?: boolean;
      brokerFloatingQuickTrade?: boolean;
      brokerAutoApplyProtection?: boolean;
      brokerDefaultProtection?: BrokerDefaultProtectionPreset;
    }) => void;
    onSelectBroker?: (brokerId: BrokerId) => void;
    onOpenBrokerSettings?: () => void;
    onOpenRembugSettings?: () => void;
    onPreviewPlanFromRembug?: (rawText: string) => void;
    onOpenPineDraftFromRembug?: (code: string) => void;
    onLog?: (msg: string, level?: "info" | "success" | "warn") => void;
  }

  let {
    isOpen,
    activeTab: propActiveTab,
    activeSymbol,
    activeProviderId = "binance",
    activeTimeframe = "1h",
    timezone,
    watchlistSymbols: propSymbols,
    activeIndicators = [],
    activeDrawings = [],
    selectedDrawingId = null,
    showVolume = true,
    onToggleVolumeVisibility,
    onSelectSymbol,
    onToggleIndicatorVisibility,
    onRemoveIndicator,
    onConfigureIndicator,
    onOpenIndicatorInPine,
    onToggleDrawingVisibility,
    onToggleDrawingLock,
    onRemoveDrawing,
    onSelectDrawing,
    onBulkHideDrawings,
    onBulkLockDrawings,
    onBulkDeleteDrawings,
    onClearRembugDrawings,
    onClearAllAiDrawings,
    onWatchlistChange,
    onRequestCreateAlert,
    onRequestEditAlert,
    showAlertLines = true,
    onToggleAlertLines,
    indicatorNotificationsEnabled = true,
    onToggleIndicatorNotifications,
    activePlans = [],
    showThesisCards = true,
    onToggleThesisCards,
    showContextZones = true,
    onToggleContextZones,
    onRemovePlan,
    onTogglePlanVisibility,
    currentPrice = null,
    tickSize,
    planActivationRequest = null,
    onConsumePlanActivation,
    onApplyPlan,
    onUpdatePlan,
    onEditPlan,
    onOpenPlanTab,
    onFocusEventTimestamp,
    activeBrokerId = "binance",
    brokerInstantDrag = false,
    brokerOneClickOrder = false,
    brokerShowChartLines = true,
    brokerFloatingQuickTrade = false,
    brokerAutoApplyProtection = false,
    brokerDefaultProtection,
    onUpdateBrokerPrefs,
    onSelectBroker,
    onOpenBrokerSettings,
    onOpenRembugSettings,
    onPreviewPlanFromRembug,
    onOpenPineDraftFromRembug,
    onLog,
  }: Props = $props();

  const PREF_KEY_STANDARD_WIDTH = "right_panel_width" as const;
  const PREF_KEY_PLAN_WIDTH = "right_plan_width" as const;
  const PREF_KEY_CHAT_WIDTH = "right_chat_width" as const;
  const STANDARD_BOUNDS = { min: 270, max: 620 };
  const PLAN_BOUNDS = { min: 310, max: 680 };
  const CHAT_BOUNDS = { min: 320, max: 720 };

  const activeTab = $derived<RightDockTab>(propActiveTab ?? "watchlist");
  const activeBounds = $derived(
    activeTab === "plan"
      ? PLAN_BOUNDS
      : activeTab === "chat"
        ? CHAT_BOUNDS
        : STANDARD_BOUNDS,
  );

  let standardPanelWidth = $state(300);
  let planPanelWidth = $state(360);
  let chatPanelWidth = $state(380);
  let isResizingPanel = $state(false);
  const effectivePanelWidth = $derived(
    activeTab === "plan"
      ? planPanelWidth
      : activeTab === "chat"
        ? chatPanelWidth
        : standardPanelWidth,
  );

  let lastTrackedWidthForResize: number | null = null;
  let resizeDispatchTimer: ReturnType<typeof setTimeout> | null = null;
  let activeResizeSession: EdgeResizeSession | null = null;

  let registryWatchlists = $state<WatchlistRecord[]>([]);
  let registryActiveId = $state<string>("default");
  let unsubRegistry: (() => void) | null = null;
  let symbols = $state<string[]>([
    "BTCUSDT",
    "ETHUSDT",
    "SOLUSDT",
    "BNBUSDT",
    "XRPUSDT",
    "DOGEUSDT",
    "ADAUSDT",
    "AVAXUSDT",
    "LINKUSDT",
    "SUIUSDT",
  ]);
  let lastSyncedHash = "";
  const availableSymbolList = $derived(
    symbols.filter((s) => Boolean(s && !isSectionToken(s))),
  );

  const activeWatchlist = $derived.by<WatchlistRecord>(() => {
    const found = registryWatchlists.find((w) => w.id === registryActiveId);
    if (found) return found;
    return {
      id: registryActiveId,
      name: "Daftar Utama",
      items: symbols,
      isPreset: false,
    };
  });

  function persistPanelWidth(tabKind: 'std' | 'plan' | 'chat', width: number) {
    const key =
      tabKind === 'plan'
        ? PREF_KEY_PLAN_WIDTH
        : tabKind === 'chat'
          ? PREF_KEY_CHAT_WIDTH
          : PREF_KEY_STANDARD_WIDTH;
    void storage
      .setUiPreference(key, width)
      .catch(() => {});
  }

  function hydratePanelWidths() {
    const savedStd = readClampedPanelWidth(
      PREF_KEY_STANDARD_WIDTH,
      STANDARD_BOUNDS.min,
      STANDARD_BOUNDS.max,
      storage,
    );
    if (savedStd !== null) {
      standardPanelWidth = savedStd;
    }
    const savedPlan = readClampedPanelWidth(
      PREF_KEY_PLAN_WIDTH,
      PLAN_BOUNDS.min,
      PLAN_BOUNDS.max,
      storage,
    );
    if (savedPlan !== null) {
      planPanelWidth = savedPlan;
    }
    const savedChat = readClampedPanelWidth(
      PREF_KEY_CHAT_WIDTH,
      CHAT_BOUNDS.min,
      CHAT_BOUNDS.max,
      storage,
    );
    if (savedChat !== null) {
      chatPanelWidth = savedChat;
    }
  }

  $effect(() => {
    const open = isOpen;
    const width = effectivePanelWidth;
    if (!open || isResizingPanel) {
      if (!open) lastTrackedWidthForResize = null;
      return;
    }
    if (
      lastTrackedWidthForResize !== null &&
      lastTrackedWidthForResize !== width
    ) {
      if (resizeDispatchTimer !== null) clearTimeout(resizeDispatchTimer);
      resizeDispatchTimer = setTimeout(() => {
        resizeDispatchTimer = null;
        if (typeof window !== "undefined")
          window.dispatchEvent(new Event("resize"));
      }, 40);
    }
    lastTrackedWidthForResize = width;

    return () => {
      if (resizeDispatchTimer !== null) {
        clearTimeout(resizeDispatchTimer);
        resizeDispatchTimer = null;
      }
    };
  });

  function handleStartResizePanel(e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    activeResizeSession?.cancel();
    const tabKind: 'std' | 'plan' | 'chat' =
      activeTab === "plan" ? "plan" : activeTab === "chat" ? "chat" : "std";
    const bounds =
      tabKind === "plan"
        ? PLAN_BOUNDS
        : tabKind === "chat"
          ? CHAT_BOUNDS
          : STANDARD_BOUNDS;
    const preferenceKey =
      tabKind === "plan"
        ? PREF_KEY_PLAN_WIDTH
        : tabKind === "chat"
          ? PREF_KEY_CHAT_WIDTH
          : PREF_KEY_STANDARD_WIDTH;
    isResizingPanel = true;

    activeResizeSession = startEdgeResizeSession({
      startClientX: e.clientX,
      startWidth: effectivePanelWidth,
      minWidth: bounds.min,
      maxCap: bounds.max,
      viewportMaxRatio: 0.58,
      edge: "left-edge",
      preferenceKey,
      onResize: (nextWidth) => {
        if (tabKind === "plan") {
          planPanelWidth = nextWidth;
        } else if (tabKind === "chat") {
          chatPanelWidth = nextWidth;
        } else {
          standardPanelWidth = nextWidth;
        }
      },
      onEnd: (finalWidth) => {
        isResizingPanel = false;
        activeResizeSession = null;
        lastTrackedWidthForResize = finalWidth;
      },
    });
  }

  function handleResizerKeyDown(e: KeyboardEvent) {
    const tabKind: 'std' | 'plan' | 'chat' =
      activeTab === "plan" ? "plan" : activeTab === "chat" ? "chat" : "std";
    const bounds =
      tabKind === "plan"
        ? PLAN_BOUNDS
        : tabKind === "chat"
          ? CHAT_BOUNDS
          : STANDARD_BOUNDS;

    const nextWidth = adjustPanelWidthByKeyboard(
      e.key,
      e.shiftKey,
      effectivePanelWidth,
      bounds.min,
      bounds.max,
      "left-edge",
      0.58,
    );

    if (nextWidth === null) return;
    e.preventDefault();

    if (tabKind === "plan") {
      planPanelWidth = nextWidth;
    } else if (tabKind === "chat") {
      chatPanelWidth = nextWidth;
    } else {
      standardPanelWidth = nextWidth;
    }
    persistPanelWidth(tabKind, nextWidth);
    lastTrackedWidthForResize = nextWidth;
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("resize"));
    }
  }

  $effect(() => {
    if (propSymbols) {
      const h = JSON.stringify(propSymbols);
      if (h !== lastSyncedHash) {
        lastSyncedHash = h;
        symbols = [...propSymbols];
      }
    }
  });

  async function applyWatchlistUpdate(newSymbols: string[]) {
    symbols = [...newSymbols];
    lastSyncedHash = JSON.stringify(newSymbols);
    if (JSON.stringify(newSymbols) !== JSON.stringify(propSymbols)) {
      onWatchlistChange?.(newSymbols);
    }
    await watchlistRegistry.updateActiveItems(newSymbols);
  }

  let cancelPersistenceReady: (() => void) | null = null;

  onMount(() => {
    cancelPersistenceReady = onPersistenceReady(() => {
      if (!isResizingPanel) {
        hydratePanelWidths();
      }
    });

    unsubRegistry = watchlistRegistry.subscribe(
      ({ watchlists: list, activeId }) => {
        registryWatchlists = list;
        registryActiveId = activeId;
        const current = list.find((w) => w.id === activeId);
        if (current) {
          symbols = [...current.items];
          lastSyncedHash = JSON.stringify(symbols);
          if (JSON.stringify(symbols) !== JSON.stringify(propSymbols)) {
            onWatchlistChange?.(symbols);
          }
        }
      },
    );

    watchlistRegistry.load().catch((err) => {
      console.warn("Gagal memuat awal multi-watchlist:", err);
    });
  });

  // Mount-once + lazy-load untuk tab berat agar cold boot hanya memuat tab aktif
  let hasMountedPlan = $state(false);
  let hasMountedChat = $state(false);
  let TradePlanTabComp = $state<any>(getCachedComponent("dock:TradePlanTab"));
  let RembugTabComp = $state<any>(getCachedComponent("dock:RembugTab"));
  let OrderExecutionTabComp = $state<any>(getCachedComponent("dock:OrderExecutionTab"));
  let planFrozenPrice = $state<number | null>(null);
  let chatFrozenPrice = $state<number | null>(null);

  $effect(() => {
    const isPlanActive = isOpen && activeTab === "plan";
    const isChatActive = isOpen && activeTab === "chat";
    const isOrderActive = isOpen && activeTab === "order";

    if (isPlanActive) {
      hasMountedPlan = true;
      planFrozenPrice = currentPrice;
      if (!TradePlanTabComp) {
        void loadLazyComponent("dock:TradePlanTab", () => import("./TradePlanTab.svelte")).then(
          (comp) => {
            TradePlanTabComp = comp;
          },
        );
      }
    }

    if (isChatActive) {
      hasMountedChat = true;
      chatFrozenPrice = currentPrice;
      if (!RembugTabComp) {
        void loadLazyComponent("dock:RembugTab", () => import("./rembug/RembugTab.svelte")).then(
          (comp) => {
            RembugTabComp = comp;
          },
        );
      }
    }

    if (isOrderActive && !OrderExecutionTabComp) {
      void loadLazyComponent(
        "dock:OrderExecutionTab",
        () => import("./right-dock/OrderExecutionTab.svelte"),
      ).then((comp) => {
        OrderExecutionTabComp = comp;
      });
    }
  });

  onDestroy(() => {
    cancelPersistenceReady?.();
    cancelPersistenceReady = null;
    activeResizeSession?.cancel();
    activeResizeSession = null;
    if (resizeDispatchTimer !== null) {
      clearTimeout(resizeDispatchTimer);
      resizeDispatchTimer = null;
    }
    if (unsubRegistry) {
      unsubRegistry();
      unsubRegistry = null;
    }
  });
</script>

<!-- Right Drawer Panel: Watchlist, Alerts, Layers & Trade Plan -->
{#if isOpen}
  <div
    class="right-panel-resizer {isResizingPanel ? 'resizing' : ''}"
    title="Tarik atau gunakan tombol Panah Kiri/Kanan untuk mengubah lebar panel"
    role="slider"
    aria-orientation="vertical"
    aria-label="Ubah lebar panel kanan"
    aria-valuemin={activeBounds.min}
    aria-valuemax={activeBounds.max}
    aria-valuenow={effectivePanelWidth}
    tabindex="0"
    onpointerdown={handleStartResizePanel}
    onkeydown={handleResizerKeyDown}
  >
    <div class="resizer-grip"></div>
  </div>

  <aside
    class="right-panel obsidian-panel"
    style="width: {effectivePanelWidth}px;"
  >
    {#if activeTab === "watchlist"}
      <WatchlistTab
        {symbols}
        {activeSymbol}
        {activeProviderId}
        {registryWatchlists}
        {activeWatchlist}
        {onSelectSymbol}
        onUpdateWatchlist={applyWatchlistUpdate}
      />
    {:else if activeTab === "alerts"}
      <AlertsTab
        {activeSymbol}
        {activeProviderId}
        availableSymbols={availableSymbolList}
        {onSelectSymbol}
        {onRequestCreateAlert}
        {onRequestEditAlert}
        {showAlertLines}
        {onToggleAlertLines}
        {indicatorNotificationsEnabled}
        {onToggleIndicatorNotifications}
      />
    {:else if activeTab === "objects"}
      <LayersTab
        {activeSymbol}
        {activeIndicators}
        {activeDrawings}
        {selectedDrawingId}
        {showVolume}
        {activePlans}
        {showThesisCards}
        {onToggleVolumeVisibility}
        {onToggleIndicatorVisibility}
        {onRemoveIndicator}
        {onConfigureIndicator}
        {onOpenIndicatorInPine}
        {onToggleDrawingVisibility}
        {onToggleDrawingLock}
        {onRemoveDrawing}
        {onSelectDrawing}
        {onBulkHideDrawings}
        {onBulkLockDrawings}
        {onBulkDeleteDrawings}
        {onClearRembugDrawings}
        {onClearAllAiDrawings}
        {onToggleThesisCards}
        {onRemovePlan}
        {onTogglePlanVisibility}
        {onEditPlan}
        {onOpenPlanTab}
      />
    {:else if activeTab === "datawindow"}
      <DataWindow {activeSymbol} />
    {:else if activeTab === "events"}
      <EventsTab {activeSymbol} {timezone} {onFocusEventTimestamp} />
    {:else if activeTab === "order"}
      {#if OrderExecutionTabComp}
        <OrderExecutionTabComp
          {activeSymbol}
          {activeProviderId}
          {currentPrice}
          {activeBrokerId}
          {brokerInstantDrag}
          {brokerOneClickOrder}
          {brokerShowChartLines}
          {brokerFloatingQuickTrade}
          {brokerAutoApplyProtection}
          {brokerDefaultProtection}
          {onUpdateBrokerPrefs}
          {onSelectBroker}
          {onOpenBrokerSettings}
          {onLog}
        />
      {/if}
    {/if}

    <!-- Trade Plan tetap ter-mount setelah pertama dibuka agar draft form dan teks tidak hilang saat pindah tab -->
    <div class="plan-tab-host" class:hidden={activeTab !== "plan"}>
      {#if hasMountedPlan && TradePlanTabComp}
        <TradePlanTabComp
          isActive={isOpen && activeTab === "plan"}
          {activeSymbol}
          availableSymbols={availableSymbolList}
          currentPrice={isOpen && activeTab === "plan" ? currentPrice : planFrozenPrice}
          {tickSize}
          {activePlans}
          {showContextZones}
          {onToggleContextZones}
          activationRequest={planActivationRequest}
          onConsumeActivation={onConsumePlanActivation}
          onApplyPlan={(plan: ParsedTradingPlan, options?: ApplyPlanFromTabOptions) => onApplyPlan?.(plan, options)}
          onUpdatePlan={(planId: string, plan: ParsedTradingPlan, options?: UpdatePlanFromTabOptions) =>
            onUpdatePlan?.(planId, plan, options)}
          {onRemovePlan}
          {onTogglePlanVisibility}
          {onLog}
        />
      {/if}
    </div>

    <!-- Rembug (AI Chat) tetap ter-mount setelah pertama dibuka agar stream dan draf tidak terputus saat pindah tab dock -->
    <div class="rembug-tab-host" class:hidden={activeTab !== "chat"}>
      {#if hasMountedChat && RembugTabComp}
        <RembugTabComp
          isActive={isOpen && activeTab === "chat"}
          {activeSymbol}
          {activeProviderId}
          {activeTimeframe}
          currentPrice={isOpen && activeTab === "chat" ? currentPrice : chatFrozenPrice}
          indicatorsCount={activeIndicators.length}
          plansCount={activePlans.length}
          onOpenSettings={onOpenRembugSettings}
          onPreviewPlan={onPreviewPlanFromRembug}
          onOpenPineDraft={onOpenPineDraftFromRembug}
        />
      {/if}
    </div>
  </aside>
{/if}

<style>
  .right-panel-resizer {
    width: 4px;
    height: 100%;
    background-color: var(--bg-shell, #08080a);
    border: none;
    cursor: col-resize;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    z-index: 32;
    transition: background-color 0.14s ease;
  }

  .right-panel-resizer:hover,
  .right-panel-resizer.resizing,
  .right-panel-resizer:focus-visible {
    background-color: color-mix(in srgb, var(--brand-cyan) 26%, transparent);
    outline: none;
  }

  .right-panel-resizer .resizer-grip {
    width: 1px;
    height: 26px;
    background-color: var(--border-bright);
    border-radius: 1px;
  }

  .right-panel-resizer:hover .resizer-grip,
  .right-panel-resizer.resizing .resizer-grip,
  .right-panel-resizer:focus-visible .resizer-grip {
    background-color: var(--brand-cyan);
  }

  .right-panel {
    width: 300px;
    height: 100%;
    background-color: var(--bg-container);
    border: none;
    display: flex;
    flex-direction: column;
    z-index: 30;
    flex-shrink: 0;
    overflow: hidden;
    contain: layout style;
  }

  .plan-tab-host {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .plan-tab-host.hidden {
    display: none;
  }

  .rembug-tab-host {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .rembug-tab-host.hidden {
    display: none;
  }
</style>
