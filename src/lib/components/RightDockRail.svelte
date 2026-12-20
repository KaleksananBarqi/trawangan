<script lang="ts">
  import {
    Flame,
    Bell,
    Layers,
    TableProperties,
    Sparkles,
    Calendar,
    MessageSquareText,
    Code,
    Zap,
    ChevronRight,
    ChevronLeft
  } from '@lucide/svelte';
  import type { RightDockTab } from '../services/workspaceShellService';
  import type { WorkspaceMode } from '../types/market';
  import { t } from '../i18n';
  import { tooltip } from '../services/tooltipService';

  interface Props {
    isOpen: boolean;
    activeTab: RightDockTab | null;
    workspaceMode?: WorkspaceMode;
    activeAlertsCount?: number;
    activeIndicatorsCount?: number;
    activePlansCount?: number;
    showOrderTab?: boolean;
    onToggleTab: (tab: RightDockTab) => void;
    onToggleHider: () => void;
    onTogglePineMode?: () => void;
  }

  let {
    isOpen,
    activeTab,
    workspaceMode = 'terminal',
    activeAlertsCount = 0,
    activeIndicatorsCount = 0,
    activePlansCount = 0,
    showOrderTab = false,
    onToggleTab,
    onToggleHider,
    onTogglePineMode,
  }: Props = $props();
</script>

<aside class="right-dock-rail" aria-label="Bilah Dock Kanan TradingView Parity">
  <!-- Top Tool Icons Cluster -->
  <div class="dock-cluster top-cluster">
    <!-- 1. Watchlist -->
    <button
      type="button"
      class="dock-btn {isOpen && activeTab === 'watchlist' && workspaceMode !== 'pine' ? 'active' : ''}"
      aria-label={$t('dock.watchlist')}
      use:tooltip={{ label: $t('dock.watchlist'), commandId: 'toggle-watchlist', placement: 'left' }}
      onclick={() => onToggleTab('watchlist')}
    >
      <Flame size={16} class="dock-icon" />
    </button>

    <!-- 2. Price Alerts -->
    <button
      type="button"
      class="dock-btn {isOpen && activeTab === 'alerts' && workspaceMode !== 'pine' ? 'active' : ''}"
      aria-label="{$t('dock.alerts')} ({activeAlertsCount})"
      use:tooltip={{ label: `${$t('dock.alerts')} (${activeAlertsCount})`, commandId: 'toggle-alerts-dock', placement: 'left' }}
      onclick={() => onToggleTab('alerts')}
    >
      <Bell size={16} class="dock-icon" />
      {#if activeAlertsCount > 0}
        <span class="dock-badge mono-nums">{activeAlertsCount}</span>
      {/if}
    </button>

    <!-- 3. Object Tree / Layers -->
    <button
      type="button"
      class="dock-btn {isOpen && activeTab === 'objects' && workspaceMode !== 'pine' ? 'active' : ''}"
      aria-label="{$t('dock.objects')} ({activeIndicatorsCount})"
      use:tooltip={{ label: `${$t('dock.objects')} (${activeIndicatorsCount})`, commandId: 'toggle-objects-tree', placement: 'left' }}
      onclick={() => onToggleTab('objects')}
    >
      <Layers size={16} class="dock-icon" />
      {#if activeIndicatorsCount > 0}
        <span class="dock-badge count-muted mono-nums">{activeIndicatorsCount}</span>
      {/if}
    </button>

    <!-- 4. Data Window Inspector -->
    <button
      type="button"
      class="dock-btn {isOpen && activeTab === 'datawindow' && workspaceMode !== 'pine' ? 'active' : ''}"
      aria-label={$t('dock.datawindow')}
      use:tooltip={{ label: $t('dock.datawindow'), commandId: 'toggle-datawindow-dock', placement: 'left' }}
      onclick={() => onToggleTab('datawindow')}
    >
      <TableProperties size={16} class="dock-icon" />
    </button>

    <!-- 5. Trade Plan (Preview, Form, Teks & Vault) -->
    <button
      type="button"
      class="dock-btn {isOpen && activeTab === 'plan' && workspaceMode !== 'pine' ? 'active' : ''}"
      aria-label="{$t('dock.plan')} ({activePlansCount})"
      use:tooltip={{ label: `${$t('dock.plan')} (${activePlansCount})`, commandId: 'open-import-plan', placement: 'left' }}
      onclick={() => onToggleTab('plan')}
    >
      <Sparkles size={16} class="dock-icon" />
      {#if activePlansCount > 0}
        <span class="dock-badge count-cyan mono-nums">{activePlansCount}</span>
      {/if}
    </button>

    <!-- 6. Macro Events Calendar -->
    <button
      type="button"
      class="dock-btn {isOpen && activeTab === 'events' && workspaceMode !== 'pine' ? 'active' : ''}"
      aria-label={$t('dock.events')}
      use:tooltip={{ label: $t('dock.events'), commandId: 'toggle-events-dock', placement: 'left' }}
      onclick={() => onToggleTab('events')}
    >
      <Calendar size={16} class="dock-icon" />
    </button>

    <!-- 7. Rembug (In-App AI Chat) -->
    <button
      type="button"
      class="dock-btn {isOpen && activeTab === 'chat' && workspaceMode !== 'pine' ? 'active' : ''}"
      aria-label={$t('dock.chat')}
      use:tooltip={{ label: $t('dock.chat'), commandId: 'toggle-rembug-dock', placement: 'left' }}
      onclick={() => onToggleTab('chat')}
    >
      <MessageSquareText size={16} class="dock-icon" />
    </button>

    <!-- 7. Opt-In Manual Order Ticket (Hanya muncul saat Broker Execution Bridge ON) -->
    {#if showOrderTab}
      <button
        type="button"
        class="dock-btn order-dock-btn {isOpen && activeTab === 'order' && workspaceMode !== 'pine' ? 'active' : ''}"
        aria-label={$t('dock.order')}
        use:tooltip={{ label: $t('dock.order'), commandId: 'toggle-order-tab', placement: 'left' }}
        onclick={() => onToggleTab('order')}
      >
        <Zap size={16} class="dock-icon" />
      </button>
    {/if}

    <div class="dock-divider"></div>

    <!-- 4. Pine Script IDE Mode Shortcut -->
    <button
      type="button"
      class="dock-btn {workspaceMode === 'pine' ? 'active pine-active' : ''}"
      aria-label={$t('dock.pine')}
      use:tooltip={{ label: $t('dock.pine'), commandId: 'toggle-pine-editor', placement: 'left' }}
      onclick={() => onTogglePineMode?.()}
    >
      <Code size={16} class="dock-icon" />
    </button>
  </div>

  <!-- Bottom Cluster: Hider Chevron -->
  <div class="dock-cluster bottom-cluster">
    <button
      type="button"
      class="dock-btn hider-btn"
      aria-label={isOpen || workspaceMode === 'pine' ? $t('dock.hidePanel') : $t('dock.openPanel')}
      use:tooltip={{ label: isOpen || workspaceMode === 'pine' ? $t('dock.hidePanel') : $t('dock.openPanel'), commandId: 'toggle-right-dock-hider', placement: 'left' }}
      onclick={onToggleHider}
    >
      {#if isOpen || workspaceMode === 'pine'}
        <ChevronRight size={15} />
      {:else}
        <ChevronLeft size={15} />
      {/if}
    </button>
  </div>
</aside>

<style>
  .right-dock-rail {
    width: 38px;
    min-width: 38px;
    height: 100%;
    background-color: var(--bg-container);
    border: none;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    align-items: center;
    padding: 6px 0;
    user-select: none;
    z-index: 40;
    flex-shrink: 0;
  }

  .dock-cluster {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    width: 100%;
  }

  .dock-divider {
    width: 20px;
    height: 1px;
    background-color: var(--border-subtle);
    margin: 4px 0;
  }

  .dock-btn {
    position: relative;
    width: 32px;
    height: 32px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: transparent;
    border: none;
    border-radius: var(--radius-sm, 5px);
    color: var(--text-muted);
    cursor: pointer;
    transition: background-color 0.12s cubic-bezier(0.16, 1, 0.3, 1), color 0.12s ease;
    padding: 0;
  }

  .dock-btn:hover {
    background-color: var(--bg-hover);
    color: var(--text-main);
  }

  .dock-btn:focus-visible {
    outline: 1.5px solid var(--border-focus);
    outline-offset: -1px;
  }

  .dock-btn.active {
    background-color: var(--bg-elevated);
    color: var(--brand-cyan);
  }

  .dock-btn.pine-active {
    background-color: var(--bg-elevated);
    color: var(--brand-primary);
  }

  .dock-btn.active::before {
    content: '';
    position: absolute;
    right: -3px;
    top: 6px;
    bottom: 6px;
    width: 2.5px;
    background-color: currentColor;
    border-radius: 2px 0 0 2px;
  }

  .dock-badge {
    position: absolute;
    top: 2px;
    right: 2px;
    min-width: 13px;
    height: 13px;
    padding: 0 3px;
    border-radius: 7px;
    background: var(--bear-color);
    color: var(--on-bear-color, #0F0F0F);
    font-size: var(--font-size-2xs, 8.5px);
    font-weight: 700;
    display: flex;
    align-items: center;
    justify-content: center;
    line-height: 1;
    box-shadow: 0 0 6px var(--bear-glow);
  }

  .dock-badge.count-muted {
    background: var(--bg-elevated);
    color: var(--text-main);
    box-shadow: none;
  }

  .dock-badge.count-cyan {
    background: var(--brand-cyan);
    color: var(--bg-darkest);
    box-shadow: none;
  }

  .hider-btn {
    color: var(--text-muted);
  }

  .hider-btn:hover {
    color: var(--text-main);
    background-color: var(--bg-hover);
  }
</style>
