<script lang="ts">
  import {
    SlidersHorizontal,
    Layers,
    History,
    PenTool,
    Crosshair,
    Move,
    Coins,
    Share2,
    ChevronDown,
    Sparkles,
    ChartCandlestick
  } from '@lucide/svelte';
  import type { MultiChartSyncConfig } from '../../types/market';
  import { tr } from '../../i18n';
  import { tooltip } from '../../services/tooltipService';

  interface Props {
    isReplayActive?: boolean;
    isDrawingToolbarVisible?: boolean;
    currentLayout?: string;
    syncConfig?: MultiChartSyncConfig;
    onToggleReplay?: () => void;
    onToggleDrawingToolbar?: () => void;
    onToggleSyncCrosshair?: () => void;
    onToggleSyncViewport?: () => void;
    onToggleSyncSymbol?: () => void;
    onToggleSyncDrawings?: () => void;
    onToggleSyncIndicators?: () => void;
    onToggleSyncStyle?: () => void;
  }

  let {
    isReplayActive = false,
    isDrawingToolbarVisible = true,
    currentLayout = '1',
    syncConfig = { crosshair: true, viewport: true, symbol: false, drawings: true, indicators: true },
    onToggleReplay,
    onToggleDrawingToolbar,
    onToggleSyncCrosshair,
    onToggleSyncViewport,
    onToggleSyncSymbol,
    onToggleSyncDrawings,
    onToggleSyncIndicators,
    onToggleSyncStyle,
  }: Props = $props();

  let showMenu = $state(false);

  function handleGlobalClick(e: MouseEvent) {
    const target = e.target as HTMLElement;
    if (showMenu && !target.closest('.actions-menu-group')) {
      showMenu = false;
    }
  }
</script>

<svelte:window onclick={handleGlobalClick} />

<div class="actions-menu-group">
  <button
    class="actions-trigger-btn {isReplayActive ? 'has-active' : ''}"
    use:tooltip={{ label: $tr('Aksi & Setelan Fitur (Replay, Gambar, Sinkronisasi)', 'Aksi & Pengaturan Fitur (Replay, Draw, Sinkronisasi)', 'Actions & Feature Controls (Replay, Draw, Sync)'), placement: 'bottom' }}
    onclick={() => (showMenu = !showMenu)}
  >
    <SlidersHorizontal size={13} class="trigger-icon" />
    <span>{$tr('Aksi', 'Actions', 'Actions')}</span>
    {#if isReplayActive}
      <span class="replay-dot" title="Bar Replay Active"></span>
    {/if}
    <ChevronDown size={11} class="dropdown-chevron {showMenu ? 'open' : ''}" />
  </button>

  {#if showMenu}
    <div class="actions-dropdown obsidian-panel">
      <!-- ─── BAGIAN 1: ALAT & FITUR UTAMA ─── -->
      <div class="section-title">
        <Sparkles size={11} />
        <span>{$tr('FITUR ANALISA', 'FITUR ANALISIS', 'ANALYSIS TOOLS')}</span>
      </div>

      <div class="menu-items">
        <!-- 1. Bar Replay -->
        <button
          class="action-item-btn {isReplayActive ? 'active-replay' : ''}"
          use:tooltip={{ label: 'Toggle Bar Replay', commandId: 'replay-toggle', placement: 'left' }}
          onclick={() => {
            onToggleReplay?.();
          }}
        >
          <div class="item-left">
            <History size={13} class="item-icon" />
            <div class="item-text">
              <span class="item-title">Bar Replay</span>
              <span class="item-desc">{$tr('Latihan backtest puter ulang candle', 'Backtest simulasi candle', 'Historical candle replay')}</span>
            </div>
          </div>
          <div class="item-right-toggle">
            <span class="toggle-pill {isReplayActive ? 'on' : 'off'}">
              {isReplayActive ? $tr('URIP', 'AKTIF', 'ON') : 'OFF'}
            </span>
            <span class="item-shortcut mono-nums">Shift+R</span>
          </div>
        </button>

        <!-- 2. Alat Gambar (Drawing Toolbar) -->
        <button
          class="action-item-btn {isDrawingToolbarVisible ? 'active-draw' : ''}"
          use:tooltip={{ label: $tr('Toolbar Gambar', 'Toolbar Gambar', 'Drawing Toolbar'), commandId: 'toggle-left-toolbar', placement: 'left' }}
          onclick={() => {
            onToggleDrawingToolbar?.();
          }}
        >
          <div class="item-left">
            <PenTool size={13} class="item-icon" />
            <div class="item-text">
              <span class="item-title">{$tr('Toolbar Gambar', 'Toolbar Gambar', 'Drawing Toolbar')}</span>
              <span class="item-desc">{$tr('Trendline, Fib, Penggaris', 'Trendline, Fib, Penggaris', 'Trendline, Fib, Ruler')}</span>
            </div>
          </div>
          <span class="toggle-pill {isDrawingToolbarVisible ? 'on' : 'off'}">
            {isDrawingToolbarVisible ? $tr('KETOK', 'TAMPIL', 'SHOWN') : $tr('SINGID', 'SEMBUNYI', 'HIDDEN')}
          </span>
        </button>
      </div>

      <div class="divider-line"></div>

      <!-- ─── BAGIAN 2: SINKRONISASI MULTI-CHART ─── -->
      <div class="section-title">
        <Share2 size={11} />
        <span>{$tr('SINKRONISASI MULTI-CHART', 'SINKRONISASI MULTI-CHART', 'MULTI-CHART SYNC')}</span>
        {#if currentLayout === '1'}
          <span class="multi-notice">({$tr('Urip pas multi-chart', 'Aktif saat multi-chart', 'Active in multi-chart')})</span>
        {/if}
      </div>

      <div class="sync-grid">
        <!-- Crosshair -->
        <button
          class="sync-item-btn {syncConfig.crosshair ? 'active' : ''}"
          title={$tr('Sinkronisasi Kursor Crosshair', 'Sinkronisasi Kursor Crosshair', 'Sync Crosshair Cursor')}
          onclick={onToggleSyncCrosshair}
        >
          <Crosshair size={12} />
          <span>Crosshair</span>
          <span class="sync-pip {syncConfig.crosshair ? 'on' : 'off'}"></span>
        </button>

        <!-- Viewport -->
        <button
          class="sync-item-btn {syncConfig.viewport ? 'active' : ''}"
          title={$tr('Sinkronisasi Geseran & Rentang Waktu', 'Sinkronisasi Gerakan & Rentang Waktu Viewport', 'Sync Viewport & Time Range')}
          onclick={onToggleSyncViewport}
        >
          <Move size={12} />
          <span>Viewport</span>
          <span class="sync-pip {syncConfig.viewport ? 'on' : 'off'}"></span>
        </button>

        <!-- Symbol -->
        <button
          class="sync-item-btn {syncConfig.symbol ? 'active' : ''}"
          title={$tr('Sinkronisasi Simbol / Koin', 'Sinkronisasi Simbol/Ticker Pasangan', 'Sync Symbol / Pair')}
          onclick={onToggleSyncSymbol}
        >
          <Coins size={12} />
          <span>{$tr('Koin', 'Simbol', 'Symbol')}</span>
          <span class="sync-pip {syncConfig.symbol ? 'on' : 'off'}"></span>
        </button>

        <!-- Drawings -->
        <button
          class="sync-item-btn {syncConfig.drawings ? 'active' : ''}"
          title={$tr('Sinkronisasi Gambar Analisa', 'Sinkronisasi Objek Gambar Analisis', 'Sync Chart Drawings')}
          onclick={onToggleSyncDrawings}
        >
          <Share2 size={12} />
          <span>{$tr('Gambar', 'Gambar', 'Drawings')}</span>
          <span class="sync-pip {syncConfig.drawings ? 'on' : 'off'}"></span>
        </button>

        <!-- Style -->
        <button
          class="sync-item-btn {syncConfig.style ? 'active' : ''}"
          title={$tr('Sinkronisasi Model Candle', 'Sinkronisasi Gaya Tampilan Harga', 'Sync Price Style')}
          onclick={onToggleSyncStyle}
        >
          <ChartCandlestick size={12} />
          <span>{$tr('Model', 'Gaya', 'Style')}</span>
          <span class="sync-pip {syncConfig.style ? 'on' : 'off'}"></span>
        </button>

        <!-- Indicators -->
        <button
          class="sync-item-btn full-width {syncConfig.indicators ? 'active' : ''}"
          title={$tr('Sinkronisasi Indikator Teknikal', 'Sinkronisasi Indikator Teknikal', 'Sync Technical Indicators')}
          onclick={onToggleSyncIndicators}
        >
          <div class="sync-label-with-icon">
            <Layers size={12} />
            <span>{$tr('Indikator', 'Indikator', 'Indicators')}</span>
          </div>
          <span class="sync-pip {syncConfig.indicators ? 'on' : 'off'}"></span>
        </button>
      </div>
    </div>
  {/if}
</div>

<style>
  .actions-menu-group {
    position: relative;
    display: flex;
    align-items: center;
  }

  .actions-trigger-btn {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 3px 9px;
    height: 26px;
    background-color: var(--bg-elevated);
    border: none;
    border-radius: var(--radius-sm, 5px);
    color: var(--text-muted);
    font-size: var(--font-size-base, 11px);
    font-weight: 500;
    cursor: pointer;
    transition: background-color 0.14s ease, color 0.14s ease;
    white-space: nowrap;
  }

  .actions-trigger-btn:hover {
    background-color: var(--bg-hover);
    color: var(--text-main);
  }

  .actions-trigger-btn.has-active {
    color: var(--brand-primary);
    background-color: color-mix(in srgb, var(--brand-primary) 14%, transparent);
  }

  .actions-trigger-btn.has-active:hover {
    background-color: color-mix(in srgb, var(--brand-primary) 22%, transparent);
  }

  .trigger-icon {
    color: var(--brand-primary);
    flex-shrink: 0;
  }

  .replay-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background-color: #38bdf8;
    box-shadow: 0 0 6px #38bdf8;
  }

  .dropdown-chevron {
    transition: transform 0.15s ease;
    color: var(--text-dim);
  }

  .dropdown-chevron.open {
    transform: rotate(180deg);
  }

  .actions-dropdown {
    position: absolute;
    top: calc(100% + 6px);
    left: 0;
    width: 270px;
    background-color: var(--bg-surface);
    border: 1px solid var(--border-hairline);
    border-radius: var(--radius-sm);
    box-shadow: 0 10px 30px rgba(0, 0, 0, 0.6);
    z-index: 250;
    padding: 8px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .section-title {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 9.5px;
    font-weight: 700;
    letter-spacing: 0.05em;
    color: var(--text-dim);
    text-transform: uppercase;
  }

  .multi-notice {
    font-size: 8.5px;
    color: var(--text-dim);
    font-weight: 400;
    text-transform: none;
  }

  .menu-items {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .action-item-btn {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 6px 8px;
    background-color: var(--bg-base);
    border: 1px solid var(--border-hairline);
    border-radius: var(--radius-xs);
    cursor: pointer;
    text-align: left;
    transition: all 0.12s ease;
  }

  .action-item-btn:hover {
    background-color: var(--bg-hover);
    border-color: var(--border-bright);
  }

  .action-item-btn.active-replay {
    border-color: rgba(56, 189, 248, 0.35);
    background-color: rgba(56, 189, 248, 0.05);
  }

  .item-left {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .item-icon {
    color: var(--text-muted);
    flex-shrink: 0;
  }

  .action-item-btn.active-replay .item-icon {
    color: #38bdf8;
  }

  .item-text {
    display: flex;
    flex-direction: column;
  }

  .item-title {
    font-size: 11px;
    font-weight: 600;
    color: var(--text-main);
    line-height: 1.2;
  }

  .item-desc {
    font-size: 9px;
    color: var(--text-dim);
    line-height: 1.1;
  }

  .item-shortcut {
    font-size: 9px;
    color: var(--text-dim);
  }

  .item-right-toggle {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 2px;
  }

  .toggle-pill {
    font-size: 8.5px;
    font-weight: 700;
    padding: 1px 4px;
    border-radius: 2px;
    letter-spacing: 0.02em;
  }

  .toggle-pill.on {
    background-color: color-mix(in srgb, var(--brand-primary) 14%, transparent);
    color: var(--brand-primary);
    border: none;
  }

  .toggle-pill.off {
    background-color: rgba(255, 255, 255, 0.04);
    color: var(--text-dim);
    border: 1px solid var(--border-hairline);
  }

  .divider-line {
    height: 1px;
    background-color: var(--border-hairline);
    margin: 2px 0;
  }

  .sync-grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 4px;
  }

  .sync-item-btn {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 5px 7px;
    background-color: var(--bg-base);
    border: 1px solid var(--border-hairline);
    border-radius: var(--radius-xs);
    cursor: pointer;
    font-size: 10px;
    color: var(--text-muted);
    transition: all 0.12s ease;
  }

  .sync-item-btn:hover {
    background-color: var(--bg-hover);
    color: var(--text-main);
  }

  .sync-item-btn.active {
    border-color: rgba(56, 189, 248, 0.35);
    color: #38bdf8;
    background-color: rgba(56, 189, 248, 0.06);
  }

  .sync-item-btn.full-width {
    grid-column: span 2;
  }

  .sync-label-with-icon {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .sync-pip {
    width: 5px;
    height: 5px;
    border-radius: 50%;
  }

  .sync-pip.on {
    background-color: #38bdf8;
    box-shadow: 0 0 5px #38bdf8;
  }

  .sync-pip.off {
    background-color: var(--border-bright);
  }
</style>
