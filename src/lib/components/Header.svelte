<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { Layers, Star } from '@lucide/svelte';
  import type {
    Timeframe,
    MultiChartSyncConfig,
    SavedWorkspace,
    ColorModePreference,
    PriceStyle,
    AppLanguage,
  } from '../types/market';
  import { t, tr } from '../i18n';
  import { updateService, type UpdateState } from '../services/updateService';
  import { getNextColorMode } from '../constants/themes';
  import type { ChartTabItem } from '../services/chartTabsService';
  import {
    DerivativesTelemetryService,
    type DerivativesTelemetrySnapshot,
  } from '../services/market/derivativesTelemetryService';

  import TopTabBar from './header/TopTabBar.svelte';
  import DerivativesTelemetryStrip from './header/DerivativesTelemetryStrip.svelte';
  import WorkspaceLayoutMenu from './header/WorkspaceLayoutMenu.svelte';
  import ActionsMenu from './header/ActionsMenu.svelte';
  import TimeframeSelector from './header/TimeframeSelector.svelte';
  import PriceStylePicker from './header/PriceStylePicker.svelte';
  import SnapshotMenu from './header/SnapshotMenu.svelte';
  import SymbolLogo from './common/SymbolLogo.svelte';
  import { resolveInstrumentIdentity } from '../services/instrumentIdentity';
  import { isFormulaSymbol, stripFormulaPrefix } from '../services/formula/formulaExpressionEngine';
  import { sharedFormulaChartCoordinator } from '../services/formula/formulaChartCoordinator';
  import { tooltip } from '../services/tooltipService';

  interface Props {
    activeSymbol: string;
    activeTimeframe: Timeframe;
    currentLayout: string;
    activeProviderId?: string;
    syncConfig?: MultiChartSyncConfig;
    activeIndicators?: { title: string; source?: string; visible: boolean }[];
    isDrawingToolbarVisible?: boolean;
    isReplayActive?: boolean;
    favoriteTimeframes?: Timeframe[];
    customTimeframes?: string[];
    onFavoriteTimeframesChange?: (tfs: Timeframe[]) => void;
    onCustomTimeframesChange?: (customs: string[]) => void;
    onTimeframeChange: (tf: Timeframe) => void;
    onLayoutChange: (layout: string) => void;
    activeWorkspace?: SavedWorkspace | null;
    isAutoSaveWorkspace?: boolean;
    onToggleAutoSaveWorkspace?: () => void;
    onSaveWorkspace?: (name: string, overwriteId?: string) => boolean | void | Promise<boolean | void>;
    onLoadWorkspace?: (w: SavedWorkspace) => void;
    onNewWorkspace?: () => void;
    onLog?: (msg: string, level?: 'info' | 'success' | 'warn' | 'error') => void;
    onToggleSyncCrosshair?: () => void;
    onToggleSyncViewport?: () => void;
    onToggleSyncSymbol?: () => void;
    onToggleSyncDrawings?: () => void;
    onToggleSyncIndicators?: () => void;
    onToggleSyncStyle?: () => void;
    onToggleDrawingToolbar?: () => void;
    onToggleReplay?: () => void;
    onOpenIndicatorModal: () => void;
    onOpenSettingsModal?: (
      tab?: 'general' | 'appearance' | 'chart' | 'feed' | 'broker' | 'system' | 'about' | 'help'
    ) => void;
    language?: AppLanguage;
    onLanguageChange?: (lang: AppLanguage) => void;
    onOpenStartupTutorial?: () => void;
    onOpenSymbolSearch?: (prefillQuery?: string) => void;
    onRequestQuickCopySnapshot?: () => void;
    onRequestQuickDownloadSnapshot?: () => void;
    onExportCsv?: () => void;
    onOpenSnapshotPreview?: () => void;
    snapshotScaleMultiplier?: import('../types/market').SnapshotScaleMultiplier;
    onSnapshotScaleMultiplierChange?: (
      scale: import('../types/market').SnapshotScaleMultiplier
    ) => void;
    isSnapshotProcessing?: boolean;
    chartDimensions?: { width: number; height: number };
    colorModePreference?: ColorModePreference;
    systemIsDark?: boolean;
    onCycleColorMode?: () => void;
    onColorModeChange?: (mode: ColorModePreference) => void;
    isWatchlisted?: boolean;
    onToggleActiveWatchlist?: () => void;
    activePriceStyle?: PriceStyle | string;
    onPriceStyleChange?: (style: PriceStyle) => void;
    hollowCandles?: boolean;
    onToggleHollowCandles?: () => void;
    // Props opsional baru untuk Quick Chart Tabs & Derivatives Telemetry (#227)
    chartTabs?: ChartTabItem[];
    activeChartTabId?: string;
    onSelectChartTab?: (tabId: string) => void;
    onAddChartTab?: () => void;
    onCloseChartTab?: (tabId: string) => void;
    onReorderChartTabs?: (fromIndex: number, toIndex: number) => void;
    telemetrySnapshot?: DerivativesTelemetrySnapshot | null;
    livePrice?: number | null;
    liveChange24h?: number | null;
    cfdPriceSide?: 'bid' | 'ask';
    cfdQuote?: { symbol?: string; bid: number; ask: number; spread: number } | null;
    onCfdPriceSideChange?: (side: 'bid' | 'ask') => void;
  }

  let {
    activeSymbol,
    activeTimeframe,
    currentLayout,
    activeProviderId = 'binance',
    syncConfig = { crosshair: true, viewport: true, symbol: false, drawings: true, indicators: true },
    activeIndicators = [],
    isDrawingToolbarVisible = true,
    isReplayActive = false,
    favoriteTimeframes = ['1m', '5m', '15m', '1h', '4h', '1D'],
    customTimeframes = [],
    onFavoriteTimeframesChange,
    onCustomTimeframesChange,
    onTimeframeChange,
    onLayoutChange,
    activeWorkspace = null,
    isAutoSaveWorkspace = true,
    onToggleAutoSaveWorkspace,
    onSaveWorkspace,
    onLoadWorkspace,
    onNewWorkspace,
    onLog,
    onToggleSyncCrosshair,
    onToggleSyncViewport,
    onToggleSyncSymbol,
    onToggleSyncDrawings,
    onToggleSyncIndicators,
    onToggleSyncStyle,
    onToggleDrawingToolbar,
    onToggleReplay,
    onOpenIndicatorModal,
    onOpenSettingsModal,
    onOpenSymbolSearch,
    onRequestQuickCopySnapshot,
    onRequestQuickDownloadSnapshot,
    onExportCsv,
    onOpenSnapshotPreview,
    snapshotScaleMultiplier,
    onSnapshotScaleMultiplierChange,
    isSnapshotProcessing = false,
    chartDimensions,
    colorModePreference = 'system',
    systemIsDark = true,
    onCycleColorMode,
    onColorModeChange,
    isWatchlisted = false,
    onToggleActiveWatchlist,
    activePriceStyle = 'candles',
    onPriceStyleChange,
    hollowCandles = false,
    onToggleHollowCandles,
    chartTabs,
    activeChartTabId,
    onSelectChartTab,
    onAddChartTab,
    onCloseChartTab,
    onReorderChartTabs,
    telemetrySnapshot,
    livePrice = null,
    liveChange24h = null,
    cfdPriceSide = 'bid',
    cfdQuote = null,
    onCfdPriceSideChange,
    language = 'jv',
    onLanguageChange,
    onOpenStartupTutorial,
  }: Props = $props();

  function handleCycleColorMode() {
    if (onCycleColorMode) {
      onCycleColorMode();
    } else if (onColorModeChange) {
      onColorModeChange(getNextColorMode(colorModePreference));
    }
  }

  const colorModeTooltip = $derived.by(() => {
    if (colorModePreference === 'dark') {
      return $tr('Mode Peteng (Klik gawe pindah nang Mode Padhang)', 'Mode Gelap (Klik untuk beralih ke Mode Terang)', 'Dark Mode (Click for Light Mode)');
    }
    if (colorModePreference === 'light') {
      return $tr('Mode Padhang (Klik gawe Manut Sistem)', 'Mode Terang (Klik untuk beralih ke Ikuti Sistem)', 'Light Mode (Click for System)');
    }
    return $tr(
      `Manut Sistem (${systemIsDark ? 'Peteng' : 'Padhang'}) (Klik gawe Mode Peteng)`,
      `Ikuti Sistem (${systemIsDark ? 'Gelap' : 'Terang'}) (Klik untuk beralih ke Mode Gelap)`,
      `System (${systemIsDark ? 'Dark' : 'Light'}) (Click for Dark Mode)`
    );
  });

  let updateState = $state<UpdateState>(updateService.getSnapshot());
  let unsubUpdate: (() => void) | null = null;

  const localTelemetryService = new DerivativesTelemetryService();
  let localTelemetrySnapshot = $state<DerivativesTelemetrySnapshot | null>(null);
  let unsubTelemetry: (() => void) | null = null;

  const activeParsedSymbol = $derived(
    resolveInstrumentIdentity(activeSymbol, { activeVenue: activeProviderId })
  );
  const isFormulaActive = $derived(
    activeProviderId === 'formula' || isFormulaSymbol(activeSymbol)
  );
  const formulaDisplayLabel = $derived(
    isFormulaActive ? stripFormulaPrefix(activeSymbol) : activeSymbol
  );
  const formulaTooltipText = $derived.by(() => {
    if (!isFormulaActive) return '';
    void livePrice;
    const meta = sharedFormulaChartCoordinator.getFormulaSnapshotMeta(activeSymbol);
    if (!meta || meta.legs.length === 0) {
      return $tr(
        `Formula Sintetis: ${formulaDisplayLabel} (klik gawe edit ekspresi)`,
        `Formula Sintetis: ${formulaDisplayLabel} (klik untuk mengedit ekspresi)`,
        `Synthetic Formula: ${formulaDisplayLabel} (click to edit expression)`
      );
    }
    const lines = meta.legs.map((leg) => {
      const priceText = leg.lastPrice !== null ? leg.lastPrice.toLocaleString('en-US', { maximumFractionDigits: 6 }) : '--';
      const statusText = leg.isMarketClosed
        ? $tr('Pasar Tutup · Carry-Forward', 'Pasar Tutup · Carry-Forward', 'Market Closed · Carry-Forward')
        : $tr('Live', 'Live', 'Live');
      return `${leg.providerId.toUpperCase()} · ${leg.symbol}: ${priceText} (${statusText})`;
    });
    const footer = $tr('Klik gawe edit formula', 'Klik untuk mengedit formula', 'Click to edit formula');
    return `${lines.join('\n')}\n${footer}`;
  });

  const isBitunixCfdActive = $derived(activeProviderId === 'bitunix-cfd');
  const cfdSpreadTooltip = $derived.by(() => {
    if (!isBitunixCfdActive) return '';
    const quoteMatchesActive =
      !cfdQuote?.symbol ||
      cfdQuote.symbol.toUpperCase() === activeParsedSymbol.symbol.toUpperCase();
    if (!cfdQuote || !quoteMatchesActive || cfdQuote.bid <= 0 || cfdQuote.ask <= 0) {
      return $tr(
        'Sisi kuotasi Bitunix CFD (Bid / Ask). Nunggu live spread...',
        'Sisi kuotasi Bitunix CFD (Bid / Ask). Menunggu live spread...',
        'Bitunix CFD quote side (Bid / Ask). Waiting for live spread...'
      );
    }
    const fmt = (val: number) => val.toLocaleString('en-US', { maximumFractionDigits: 6 });
    return `Bid: ${fmt(cfdQuote.bid)} | Ask: ${fmt(cfdQuote.ask)} | Spread: ${fmt(cfdQuote.spread)}`;
  });

  const resolvedTabs = $derived.by<ChartTabItem[]>(() => {
    if (chartTabs && chartTabs.length > 0) return chartTabs;
    return [
      {
        id: 'active-fallback',
        symbol: activeSymbol,
        providerId: activeProviderId,
        timeframe: activeTimeframe,
      },
    ];
  });

  const resolvedActiveTabId = $derived(
    activeChartTabId && resolvedTabs.some((t) => t.id === activeChartTabId)
      ? activeChartTabId
      : resolvedTabs[0]?.id || 'active-fallback'
  );

  const resolvedTelemetry = $derived(
    telemetrySnapshot !== undefined ? telemetrySnapshot : localTelemetrySnapshot
  );

  $effect(() => {
    if (telemetrySnapshot !== undefined) {
      localTelemetryService.stopPolling();
      return;
    }
    localTelemetryService.startPolling(activeSymbol, activeProviderId);
  });

  onMount(() => {
    unsubUpdate = updateService.subscribe((s) => {
      updateState = s;
    });
    unsubTelemetry = localTelemetryService.subscribe((snap) => {
      localTelemetrySnapshot = snap;
    });
  });

  onDestroy(() => {
    if (unsubUpdate) unsubUpdate();
    if (unsubTelemetry) unsubTelemetry();
    localTelemetryService.stopPolling();
  });
</script>

<header class="header-shell">
  <TopTabBar
    tabs={resolvedTabs}
    activeTabId={resolvedActiveTabId}
    onSelectTab={onSelectChartTab}
    onAddTab={onAddChartTab ?? onOpenSymbolSearch}
    onCloseTab={onCloseChartTab}
    onReorderTabs={onReorderChartTabs}
    {onOpenSymbolSearch}
    {updateState}
    {colorModePreference}
    {colorModeTooltip}
    onCycleColorMode={handleCycleColorMode}
    {onOpenSettingsModal}
    {language}
    {onLanguageChange}
    {onOpenStartupTutorial}
  />

  <div class="chart-sub-header">
    <!-- Simbol Aktif (+ Bursa Pasif) & Quick Watchlist -->
    <div class="symbol-section">
      <button
        type="button"
        class="symbol-badge-btn"
        aria-label={$tr('Cari simbol, pair & bursa', 'Cari simbol, pair & bursa', 'Find symbols, pairs & exchanges')}
        use:tooltip={{
          label: isFormulaActive
            ? formulaTooltipText
            : $tr('Cari simbol, pair & bursa', 'Cari simbol, pair & bursa', 'Find symbols, pairs & exchanges'),
          commandId: isFormulaActive ? undefined : 'search-symbol',
          placement: 'bottom',
        }}
        onclick={() => onOpenSymbolSearch?.(isFormulaActive ? formulaDisplayLabel : undefined)}
      >
        {#if isFormulaActive}
          <span class="fx-header-badge mono-nums">fx</span>
          <span class="active-sym-title formula-sym-title mono-nums">{formulaDisplayLabel}</span>
          <span class="merged-venue-pill formula mono-nums">FORMULA</span>
        {:else}
          <SymbolLogo
            baseAsset={activeParsedSymbol.base}
            quoteAsset={activeParsedSymbol.quote}
            symbol={activeSymbol}
            provider={activeProviderId}
            size="sm"
          />
          <span class="active-sym-title mono-nums">{activeSymbol}</span>
          <span class="merged-venue-pill {activeProviderId} mono-nums">
            {activeProviderId.toUpperCase()}
          </span>
        {/if}
      </button>

      {#if isBitunixCfdActive}
        <div
          class="cfd-side-toggle mono-nums"
          role="group"
          aria-label={$tr('Sisi kuotasi Bitunix CFD', 'Sisi kuotasi Bitunix CFD', 'Bitunix CFD quote side')}
          use:tooltip={{ label: cfdSpreadTooltip, placement: 'bottom' }}
        >
          <button
            type="button"
            class="cfd-side-btn {cfdPriceSide === 'bid' ? 'active' : ''}"
            aria-pressed={cfdPriceSide === 'bid'}
            onclick={() => onCfdPriceSideChange?.('bid')}
          >
            BID
          </button>
          <button
            type="button"
            class="cfd-side-btn {cfdPriceSide === 'ask' ? 'active' : ''}"
            aria-pressed={cfdPriceSide === 'ask'}
            onclick={() => onCfdPriceSideChange?.('ask')}
          >
            ASK
          </button>
        </div>
      {/if}

      <button
        type="button"
        class="watchlist-star-btn {isWatchlisted ? 'active' : ''}"
        aria-pressed={isWatchlisted}
        aria-label={isWatchlisted
          ? $tr(`Busek ${activeSymbol} teko Watchlist Aktif`, `Hapus ${activeSymbol} dari Watchlist Aktif`, `Remove ${activeSymbol} from Active Watchlist`)
          : $tr(`Lebokno ${activeSymbol} nang Watchlist Aktif`, `Tambahkan ${activeSymbol} ke Watchlist Aktif`, `Add ${activeSymbol} to Active Watchlist`)}
        use:tooltip={{
          label: isWatchlisted
            ? $tr('Hapus dari Watchlist Aktif', 'Hapus dari Watchlist Aktif', 'Remove from Active Watchlist')
            : $tr('Tambahkan ke Watchlist Aktif', 'Tambahkan ke Watchlist Aktif', 'Add to Active Watchlist'),
          placement: 'bottom',
        }}
        onclick={() => onToggleActiveWatchlist?.()}
      >
        <Star size={13} fill={isWatchlisted ? 'currentColor' : 'none'} />
      </button>

      {#if activeProviderId === 'yahoo'}
        <span
          class="delayed-badge mono-nums"
          title="Data Yahoo Finance (Saham Indo IDX & US) mengalami jeda waktu ~15 menit sesuai regulasi bursa"
        >
          DELAYED 15M
        </span>
      {:else if activeProviderId === 'macro'}
        <span
          class="synthetic-badge mono-nums"
          title="Indeks makro dihitung lokal dari basket terkalibrasi (CoinGecko + DefiLlama + Binance/Coinbase) hanya saat grafik ini aktif"
        >
          SYNTHETIC (~1Y)
        </span>
      {/if}
    </div>

    <div class="divider"></div>

    <TimeframeSelector
      {activeTimeframe}
      {activeProviderId}
      {favoriteTimeframes}
      {customTimeframes}
      {onTimeframeChange}
      {onFavoriteTimeframesChange}
      {onCustomTimeframesChange}
    />

    <div class="divider"></div>

    <PriceStylePicker
      {activePriceStyle}
      onPriceStyleChange={(style) => onPriceStyleChange?.(style)}
      {hollowCandles}
      {onToggleHollowCandles}
    />

    <div class="divider"></div>

    <DerivativesTelemetryStrip
      snapshot={resolvedTelemetry}
      {livePrice}
      {liveChange24h}
    />

    <div class="spacer"></div>

    <WorkspaceLayoutMenu
      {currentLayout}
      {onLayoutChange}
      {activeWorkspace}
      {isAutoSaveWorkspace}
      {onToggleAutoSaveWorkspace}
      {onSaveWorkspace}
      {onLoadWorkspace}
      {onNewWorkspace}
      {onLog}
    />

    <div class="divider"></div>

    <ActionsMenu
      {isReplayActive}
      {isDrawingToolbarVisible}
      {currentLayout}
      {syncConfig}
      {onToggleReplay}
      {onToggleDrawingToolbar}
      {onToggleSyncCrosshair}
      {onToggleSyncViewport}
      {onToggleSyncSymbol}
      {onToggleSyncDrawings}
      {onToggleSyncIndicators}
      {onToggleSyncStyle}
    />

    <div class="divider"></div>

    <div class="actions-section">
      <button
        type="button"
        class="action-btn indicator-header-btn {activeIndicators && activeIndicators.length > 0 ? 'has-active' : ''}"
        aria-label={$tr('Buka Katalog Indikator Teknikal', 'Buka Perpustakaan Indikator Teknikal', 'Open Technical Indicator Library')}
        use:tooltip={{
          label: $tr('Katalog Indikator Teknikal (Pine v6)', 'Indikator Teknikal (Pine Script v6)', 'Technical Indicators (Pine Script v6)'),
          commandId: 'open-indicators',
          placement: 'bottom',
        }}
        onclick={onOpenIndicatorModal}
      >
        <Layers
          size={13}
          class={activeIndicators && activeIndicators.length > 0 ? 'text-brand' : 'text-cyan-accent'}
        />
        <span>{$t('header.indicators')}</span>
        {#if activeIndicators && activeIndicators.length > 0}
          <span class="count-badge mono-nums">{activeIndicators.length}</span>
        {/if}
      </button>

      <SnapshotMenu
        {onRequestQuickCopySnapshot}
        {onRequestQuickDownloadSnapshot}
        {onExportCsv}
        {onOpenSnapshotPreview}
        currentScaleMultiplier={snapshotScaleMultiplier}
        onScaleMultiplierChange={onSnapshotScaleMultiplierChange}
        isProcessing={isSnapshotProcessing}
        {chartDimensions}
      />
    </div>
  </div>
</header>

<style>
  .header-shell {
    display: flex;
    flex-direction: column;
    background-color: var(--bg-container);
    border: none;
    z-index: 100;
  }

  .chart-sub-header {
    height: 36px;
    background-color: var(--bg-container);
    display: flex;
    align-items: center;
    padding: 0 10px;
    gap: 7px;
  }

  .divider {
    width: 1px;
    height: 14px;
    background-color: var(--border-subtle);
    flex-shrink: 0;
  }

  .symbol-section {
    display: flex;
    align-items: center;
    gap: 4px;
    position: relative;
    flex-shrink: 0;
  }

  .symbol-badge-btn {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 3px 9px;
    height: 26px;
    background-color: var(--bg-elevated);
    border: none;
    border-radius: var(--radius-sm, 5px);
    cursor: pointer;
    transition: background-color 0.14s ease;
  }

  .symbol-badge-btn:hover {
    background-color: var(--bg-hover);
  }

  .active-sym-title {
    font-size: var(--font-size-md, 12px);
    font-weight: 700;
    color: var(--text-main);
    letter-spacing: 0.02em;
  }

  .watchlist-star-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    padding: 0;
    background-color: var(--bg-elevated);
    border: none;
    border-radius: var(--radius-sm, 5px);
    color: var(--text-muted);
    cursor: pointer;
    flex-shrink: 0;
    transition: background-color 0.14s ease, color 0.14s ease;
  }

  .watchlist-star-btn:hover {
    background-color: var(--bg-hover);
    color: var(--text-main);
  }

  .watchlist-star-btn.active {
    color: var(--status-warn);
    background-color: color-mix(in srgb, var(--status-warn) 14%, transparent);
  }

  .watchlist-star-btn.active:hover {
    background-color: color-mix(in srgb, var(--status-warn) 22%, transparent);
  }

  .merged-venue-pill {
    display: inline-flex;
    align-items: center;
    font-size: var(--font-size-xs, 9px);
    font-weight: 700;
    padding: 2px 5.5px;
    border-radius: var(--radius-xs, 4px);
    letter-spacing: 0.04em;
    line-height: 1.1;
    background-color: var(--bg-container);
    color: var(--text-muted);
  }

  .merged-venue-pill.binance,
  .merged-venue-pill.bybit,
  .merged-venue-pill.yahoo {
    background-color: color-mix(in srgb, var(--status-warn, #f59e0b) 14%, transparent);
    color: var(--status-warn, #f59e0b);
  }

  .merged-venue-pill.bitunix,
  .merged-venue-pill.bitunix-cfd,
  .merged-venue-pill.hyperliquid,
  .merged-venue-pill.macro {
    background-color: color-mix(in srgb, var(--brand-cyan, #38bdf8) 14%, transparent);
    color: var(--brand-cyan, #38bdf8);
  }

  .cfd-side-toggle {
    display: inline-flex;
    align-items: center;
    padding: 1px;
    border-radius: var(--radius-sm, 5px);
    background-color: var(--bg-container);
    border: 1px solid var(--border-subtle);
    gap: 1px;
    align-self: center;
  }

  .cfd-side-btn {
    border: none;
    background: transparent;
    color: var(--text-muted);
    font-size: var(--font-size-xs, 9px);
    font-weight: 700;
    line-height: 1.1;
    padding: 2px 5.5px;
    border-radius: calc(var(--radius-sm, 5px) - 1px);
    cursor: pointer;
    transition: background-color 0.12s ease, color 0.12s ease;
  }

  .cfd-side-btn:hover {
    color: var(--text-base);
  }

  .cfd-side-btn.active {
    background-color: color-mix(in srgb, var(--brand-cyan, #38bdf8) 20%, transparent);
    color: var(--brand-cyan, #38bdf8);
  }

  .merged-venue-pill.indodax,
  .merged-venue-pill.coinbase,
  .merged-venue-pill.dukascopy {
    background-color: color-mix(in srgb, var(--brand-primary) 14%, transparent);
    color: var(--brand-primary);
  }

  .merged-venue-pill.mt5 {
    background-color: color-mix(in srgb, var(--status-ok, #22c55e) 14%, transparent);
    color: var(--status-ok, #22c55e);
  }

  .merged-venue-pill.formula,
  .fx-header-badge {
    background-color: color-mix(in srgb, var(--brand-primary) 16%, transparent);
    color: var(--brand-primary);
  }

  .fx-header-badge {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 1px 5px;
    border-radius: 4px;
    font-style: italic;
    font-weight: 800;
    font-size: 10px;
  }

  .formula-sym-title {
    max-width: 190px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .delayed-badge,
  .synthetic-badge {
    font-size: 8.5px;
    font-weight: 700;
    padding: 3px 6px;
    border-radius: var(--radius-sm, 5px);
    letter-spacing: 0.04em;
    white-space: nowrap;
    align-self: center;
  }

  .delayed-badge {
    color: var(--status-warn, #f59e0b);
    background-color: color-mix(in srgb, var(--status-warn, #f59e0b) 14%, transparent);
  }

  .synthetic-badge {
    color: var(--brand-cyan, #38bdf8);
    background-color: color-mix(in srgb, var(--brand-cyan, #38bdf8) 14%, transparent);
  }

  .spacer {
    flex: 1;
    min-width: 8px;
  }

  .actions-section {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
  }

  .action-btn {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 3px 9px;
    height: 26px;
    background-color: var(--bg-elevated);
    border: none;
    border-radius: var(--radius-sm, 5px);
    color: var(--text-muted);
    font-size: var(--font-size-base, 11px);
    cursor: pointer;
    transition: background-color 0.14s ease, color 0.14s ease;
  }

  .action-btn:hover {
    background-color: var(--bg-hover);
    color: var(--text-main);
  }

  .indicator-header-btn {
    color: var(--brand-cyan);
  }

  .indicator-header-btn:hover {
    background-color: color-mix(in srgb, var(--brand-cyan) 14%, transparent);
    color: var(--text-main);
  }

  .indicator-header-btn.has-active {
    color: var(--brand-primary);
    background-color: color-mix(in srgb, var(--brand-primary) 12%, transparent);
  }

  .indicator-header-btn .count-badge {
    background: var(--brand-primary);
    color: var(--on-brand-primary);
    font-size: 9px;
    font-weight: 700;
    padding: 0 4.5px;
    height: 14px;
    border-radius: 7px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    line-height: 1;
    margin-left: 2px;
  }

  .text-brand {
    color: var(--brand-primary);
  }

  .text-cyan-accent {
    color: var(--brand-cyan);
  }
</style>
