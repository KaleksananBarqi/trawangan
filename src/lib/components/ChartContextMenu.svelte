<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { Bell, Minus, Copy, RotateCcw, Check, LayoutTemplate, ChevronRight, Eraser, Activity, Settings, Eye, EyeOff } from '@lucide/svelte';
  import { resolveInstrumentIdentity } from '../services/instrumentIdentity';
  import { formatCopyPriceValue, formatPriceWithQuoteSymbol } from '../services/priceScaleLabelService';
  import { getToolMeta } from '../services/drawingToolsService';
  import type { ChartDrawingItem } from '../services/chartDrawingController';
  import { extractTrendlineGeometryFromDrawing } from '../services/alertService';
  import type { DrawingTemplate, DrawingToolType } from '../types/market';
  import DrawingTemplatePopover from './DrawingTemplatePopover.svelte';
  import { tr } from '../i18n';

  interface Props {

    isOpen: boolean;
    x: number;
    y: number;
    symbol: string;
    providerId?: string;
    price: number | null;
    tickSize?: number;
    time: number | null;
    selectedDrawing?: ChartDrawingItem | null;
    activeDrawingTool?: DrawingToolType | null;
    drawingsCount?: number;
    indicatorsCount?: number;
    hasVolumeOverlay?: boolean;
    areIndicatorsHidden?: boolean;
    onApplyDrawingTemplate?: (drawingId: string, template: DrawingTemplate) => void;
    onSelectActiveTemplate?: (toolType: string, templateId: string | null) => void;
    onCreateAlert: (symbol: string, price: number) => void;
    onCreateTrendlineAlert?: (drawing: ChartDrawingItem) => void;
    onDrawHorizontalLine?: (price: number) => void;
    onResetChartScale?: () => void;
    scalePriceOnly?: boolean;
    onToggleScalePriceOnly?: () => void;
    onRemoveAllDrawings?: () => void;
    onToggleHideAllIndicators?: () => void;
    onRemoveAllIndicators?: () => void;
    onOpenSettings?: () => void;
    onClose: () => void;
  }

  let {
    isOpen,
    x,
    y,
    symbol,
    providerId,
    price,
    tickSize,
    time,
    selectedDrawing = null,
    activeDrawingTool = null,
    drawingsCount = 0,
    indicatorsCount = 0,
    hasVolumeOverlay = false,
    areIndicatorsHidden = false,
    onApplyDrawingTemplate,
    onSelectActiveTemplate,
    onCreateAlert,
    onCreateTrendlineAlert,
    onDrawHorizontalLine,
    onResetChartScale,
    scalePriceOnly = true,
    onToggleScalePriceOnly,
    onRemoveAllDrawings,
    onToggleHideAllIndicators,
    onRemoveAllIndicators,
    onOpenSettings,
    onClose,
  }: Props = $props();


  let copied = $state(false);
  let isTemplateSubmenuOpen = $state(false);
  let menuEl = $state<HTMLDivElement | null>(null);
  let openedAt = $state(0);

  const NON_DRAWABLE_TOOLS = new Set(['cursor', 'handpull', 'gesture', 'eraser', 'measure']);
  let templateTargetToolType = $derived.by(() => {
    if (selectedDrawing?.type) return selectedDrawing.type;
    if (activeDrawingTool && !NON_DRAWABLE_TOOLS.has(activeDrawingTool)) {
      return activeDrawingTool;
    }
    return null;
  });
  let templateTargetToolLabel = $derived.by(() => {
    if (!templateTargetToolType) return '';
    return getToolMeta(templateTargetToolType as DrawingToolType)?.label || templateTargetToolType;
  });
  let isTrendlineAlertable = $derived(extractTrendlineGeometryFromDrawing(selectedDrawing) !== null);

  // Catat waktu pembukaan menu untuk mencegah click-outside seketika
  $effect(() => {
    if (isOpen) {
      openedAt = Date.now();
    } else {
      isTemplateSubmenuOpen = false;
    }
  });

  /**
   * Action portal untuk memindahkan node DOM langsung ke root body
   * Menghindari masalah overflow: hidden atau stacking context dari chart wrapper
   */
  function portal(node: HTMLElement) {
    document.body.appendChild(node);
    return {
      destroy() {
        if (node.parentNode) {
          node.parentNode.removeChild(node);
        }
      }
    };
  }

  // Pastikan menu tidak keluar dari batas viewport layar
  let adjustedX = $derived.by(() => {
    if (typeof window === 'undefined') return x;
    const menuWidth = 245;
    return Math.max(10, Math.min(x, window.innerWidth - menuWidth - 12));
  });

  let adjustedY = $derived.by(() => {
    if (typeof window === 'undefined') return y;
    const menuHeight = menuEl?.offsetHeight || 340;
    return Math.max(10, Math.min(y, window.innerHeight - menuHeight - 12));
  });

  let submenuPosition = $derived.by(() => {
    if (typeof window === 'undefined') {
      return { left: adjustedX + 244, top: adjustedY };
    }
    const rightSpace = window.innerWidth - (adjustedX + 244);
    const left = rightSpace >= 256 ? adjustedX + 244 : Math.max(8, adjustedX - 252);
    const top = Math.max(10, Math.min(adjustedY, window.innerHeight - 320));
    return { left, top };
  });

  function formatMenuPrice(p: number | null): string {
    if (p === null || p === undefined || isNaN(p) || p <= 0) return '--';
    const quote = symbol
      ? resolveInstrumentIdentity(symbol, { activeVenue: providerId || undefined }).quote
      : 'USDT';
    return formatPriceWithQuoteSymbol(p, quote, symbol);
  }

  function handleCreateAlertClick(e?: MouseEvent) {
    e?.stopPropagation();
    if (price !== null && price > 0) {
      onCreateAlert(symbol, price);
    }
    onClose();
  }

  function handleCreateTrendlineAlertClick(e?: MouseEvent) {
    e?.stopPropagation();
    if (selectedDrawing && isTrendlineAlertable) {
      onCreateTrendlineAlert?.(selectedDrawing);
    }
    onClose();
  }

  function handleDrawLineClick(e?: MouseEvent) {
    e?.stopPropagation();
    if (price !== null && price > 0 && onDrawHorizontalLine) {
      onDrawHorizontalLine(price);
    }
    onClose();
  }

  async function handleCopyPrice(e?: MouseEvent) {
    e?.stopPropagation();
    if (price !== null) {
      const formattedCopyPrice = formatCopyPriceValue(price, tickSize, symbol);
      if (!formattedCopyPrice) {
        onClose();
        return;
      }
      try {
        await navigator.clipboard.writeText(formattedCopyPrice);
        copied = true;
        setTimeout(() => {
          copied = false;
          onClose();
        }, 600);
      } catch (_) {
        onClose();
      }
    }
  }

  function handleResetScale(e?: MouseEvent) {
    e?.stopPropagation();
    onResetChartScale?.();
    onClose();
  }

  function handleRemoveAllDrawings(e?: MouseEvent) {
    e?.stopPropagation();
    if (drawingsCount > 0) {
      onRemoveAllDrawings?.();
    }
    onClose();
  }

  function handleRemoveAllIndicators(e?: MouseEvent) {
    e?.stopPropagation();
    if (indicatorsCount > 0) {
      onRemoveAllIndicators?.();
    }
    onClose();
  }

  function handleOpenSettings(e?: MouseEvent) {
    e?.stopPropagation();
    onOpenSettings?.();
    onClose();
  }

  function handleBackdropClick(e: MouseEvent) {
    // Abaikan jika klik terjadi dalam waktu 180ms dari saat menu dibuka (sisa event mouseup/click saat klik kanan)
    if (Date.now() - openedAt < 180) {
      e.stopPropagation();
      e.preventDefault();
      return;
    }
    onClose();
  }

  function handleKeyDown(e: KeyboardEvent) {
    if (isOpen && e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  }

  onMount(() => {
    window.addEventListener('keydown', handleKeyDown);
  });

  onDestroy(() => {
    window.removeEventListener('keydown', handleKeyDown);
  });
</script>

{#if isOpen}
  <div use:portal class="context-menu-portal-root">
    <!-- Transparent Click-Outside Backdrop dengan pelindung gesture -->
    <div
      class="context-backdrop"
      onclick={handleBackdropClick}
      onpointerdown={handleBackdropClick}
      oncontextmenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (Date.now() - openedAt >= 180) {
          onClose();
        }
      }}
      role="presentation"
    ></div>

    <div
      bind:this={menuEl}
      class="chart-context-menu obsidian-panel"
      style="left: {adjustedX}px; top: {adjustedY}px;"
      role="menu"
      tabindex="-1"
      onclick={(e) => e.stopPropagation()}
      onpointerdown={(e) => e.stopPropagation()}
      oncontextmenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <!-- Header Informasi Harga Kursor -->
      <div class="menu-header mono-nums">
        <span class="sym-badge">{symbol}</span>
        <span class="price-val">{formatMenuPrice(price)}</span>
      </div>

      <div class="menu-divider"></div>

      <!-- Pilihan 1: Buat Price Alert (Aksi Utama Bercahaya Neon) -->
      <button
        type="button"
        class="menu-item primary-action"
        onclick={handleCreateAlertClick}
        disabled={price === null || price <= 0}
      >
        <div class="item-left">
          <span class="icon-wrap bell-icon"><Bell size={13} /></span>
          <span class="item-label font-semibold">+ Buat Alert di {formatMenuPrice(price)}</span>
        </div>
        <span class="shortcut-tag mono-nums">Alt+A</span>
      </button>

      <!-- Pilihan 1b: Pasang Alert pada Trendline (jika objek trendline/ray/extendedline dipilih) -->
      {#if isTrendlineAlertable && onCreateTrendlineAlert}
        <button
          type="button"
          class="menu-item primary-action"
          onclick={handleCreateTrendlineAlertClick}
        >
          <div class="item-left">
            <span class="icon-wrap bell-icon"><Bell size={13} /></span>
            <span class="item-label font-semibold">
              {$tr('Pasang Alert nang Trendline', 'Pasang Alert pada Trendline', 'Add Alert on Trendline')}
            </span>
          </div>
        </button>
      {/if}

      <!-- Pilihan 2: Buat Garis Horizontal -->
      <button
        type="button"
        class="menu-item"
        onclick={handleDrawLineClick}
        disabled={price === null || price <= 0}
      >
        <div class="item-left">
          <span class="icon-wrap"><Minus size={13} /></span>
          <span class="item-label">Horizontal Line</span>
        </div>
        <span class="shortcut-tag mono-nums">Alt+H</span>
      </button>

      <!-- Pilihan 3: Salin Harga -->
      <button
        type="button"
        class="menu-item"
        onclick={handleCopyPrice}
        disabled={price === null}
      >
        <div class="item-left">
          {#if copied}
            <span class="icon-wrap text-emerald"><Check size={13} /></span>
            <span class="item-label text-emerald">Tersalin ke Clipboard!</span>
          {:else}
            <span class="icon-wrap"><Copy size={13} /></span>
            <span class="item-label">Salin Harga</span>
          {/if}
        </div>
      </button>

      <!-- Pilihan 4: Template Gambar (Klik kanan objek terpilih atau alat gambar aktif) -->
      {#if templateTargetToolType}
        <div class="menu-divider"></div>
        <button
          type="button"
          class="menu-item {isTemplateSubmenuOpen ? 'submenu-active' : ''}"
          onclick={(e) => {
            e.stopPropagation();
            isTemplateSubmenuOpen = !isTemplateSubmenuOpen;
          }}
        >
          <div class="item-left">
            <span class="icon-wrap"><LayoutTemplate size={13} /></span>
            <span class="item-label">
              {selectedDrawing
                ? $tr('Template Objek', 'Template Objek', 'Templates')
                : $tr('Template Aktif', 'Template Aktif', 'Active Template')}
              ({templateTargetToolLabel})
            </span>
          </div>
          <span class="icon-wrap"><ChevronRight size={12} /></span>
        </button>
      {/if}

      <div class="menu-divider"></div>

      <!-- Pilihan 5: Reset Skala Chart -->
      <button
        type="button"
        class="menu-item"
        onclick={handleResetScale}
      >
        <div class="item-left">
          <span class="icon-wrap"><RotateCcw size={13} /></span>
          <span class="item-label">Reset Skala Grafik</span>
        </div>
        <span class="shortcut-tag mono-nums">Alt+Z</span>
      </button>

      {#if onToggleScalePriceOnly}
        <button
          type="button"
          class="menu-item {scalePriceOnly ? 'toggle-active' : ''}"
          role="menuitemcheckbox"
          aria-checked={scalePriceOnly}
          onclick={(e) => {
            e.stopPropagation();
            onToggleScalePriceOnly?.();
            onClose();
          }}
        >
          <div class="item-left">
            <span class="icon-wrap {scalePriceOnly ? 'check-active' : 'check-inactive'}">
              <Check size={13} />
            </span>
            <span class="item-label">
              {$tr('Skala Rega Wae', 'Skala Harga Saja', 'Scale Price Only')}
            </span>
          </div>
          <span class="shortcut-tag mono-nums">Alt+P</span>
        </button>
      {/if}

      {#if onRemoveAllDrawings || onRemoveAllIndicators}
        <div class="menu-divider"></div>

        {#if onRemoveAllDrawings}
          <button
            type="button"
            class="menu-item"
            onclick={handleRemoveAllDrawings}
            disabled={drawingsCount <= 0}
          >
            <div class="item-left">
              <span class="icon-wrap"><Eraser size={13} /></span>
              <span class="item-label">
                {$tr('Busak Kabeh Gambar', 'Hapus Semua Gambar', 'Remove Drawings')}
              </span>
            </div>
          </button>
        {/if}

        {#if onToggleHideAllIndicators}
          <button
            type="button"
            class="menu-item"
            onclick={(e) => {
              e.stopPropagation();
              onToggleHideAllIndicators?.();
              onClose();
            }}
            disabled={indicatorsCount <= 0 && !hasVolumeOverlay && !areIndicatorsHidden}
          >
            <div class="item-left">
              <span class="icon-wrap">
                {#if areIndicatorsHidden}
                  <Eye size={13} />
                {:else}
                  <EyeOff size={13} />
                {/if}
              </span>
              <span class="item-label">
                {areIndicatorsHidden
                  ? $tr('Tampilna Kabeh Indikator', 'Tampilkan Semua Indikator', 'Show All Indicators')
                  : $tr('Dhelikna Kabeh Indikator', 'Sembunyikan Semua Indikator', 'Hide All Indicators')}
              </span>
            </div>
            <span class="shortcut-tag mono-nums">Alt+J</span>
          </button>
        {/if}

        {#if onRemoveAllIndicators}
          <button
            type="button"
            class="menu-item"
            onclick={handleRemoveAllIndicators}
            disabled={indicatorsCount <= 0}
          >
            <div class="item-left">
              <span class="icon-wrap"><Activity size={13} /></span>
              <span class="item-label">
                {$tr('Busak Kabeh Indikator', 'Hapus Semua Indikator', 'Remove Indicators')}
              </span>
            </div>
          </button>
        {/if}
      {/if}

      {#if onOpenSettings}
        <div class="menu-divider"></div>

        <button
          type="button"
          class="menu-item"
          onclick={handleOpenSettings}
        >
          <div class="item-left">
            <span class="icon-wrap"><Settings size={13} /></span>
            <span class="item-label">
              {$tr('Setelan Grafik...', 'Pengaturan Grafik...', 'Settings...')}
            </span>
          </div>
        </button>
      {/if}
    </div>

    {#if isTemplateSubmenuOpen && templateTargetToolType}
      <div
        class="context-template-submenu"
        role="presentation"
        style="left: {submenuPosition.left}px; top: {submenuPosition.top}px;"
        onclick={(e) => e.stopPropagation()}
        onpointerdown={(e) => e.stopPropagation()}
      >
        <DrawingTemplatePopover
          mode={selectedDrawing ? 'manage' : 'pre_draw'}
          toolType={templateTargetToolType}
          toolLabel={templateTargetToolLabel}
          drawing={selectedDrawing}
          onApplyTemplate={(tpl) => {
            if (selectedDrawing?.id) {
              onApplyDrawingTemplate?.(selectedDrawing.id, tpl);
            }
            onClose();
          }}
          onSelectActiveTemplate={(templateId) => {
            if (templateTargetToolType) {
              onSelectActiveTemplate?.(templateTargetToolType, templateId);
            }
            onClose();
          }}
          onClose={() => (isTemplateSubmenuOpen = false)}
        />
      </div>
    {/if}
  </div>
{/if}


<style>
  .context-menu-portal-root {
    position: fixed;
    top: 0;
    left: 0;
    width: 0;
    height: 0;
    z-index: 99998;
    pointer-events: none;
  }

  .context-backdrop {
    position: fixed;
    inset: 0;
    width: 100vw;
    height: 100vh;
    z-index: 99998;
    background: transparent;
    pointer-events: auto;
  }

  .chart-context-menu {
    position: fixed;
    z-index: 99999;
    width: 240px;
    background-color: var(--bg-panel, #171717);
    color: var(--text-main, #f7f7f7);
    backdrop-filter: blur(16px);
    border: 1px solid var(--border-medium, #2a3447);
    border-radius: var(--radius-sm, 6px);
    box-shadow: 0 10px 36px rgba(0, 0, 0, 0.4), 0 0 1px var(--border-subtle, rgba(255, 255, 255, 0.15));
    padding: 5px;
    display: flex;
    flex-direction: column;
    animation: menuAppear 0.12s cubic-bezier(0.16, 1, 0.3, 1);
    user-select: none;
    pointer-events: auto;
  }

  @keyframes menuAppear {
    from {
      opacity: 0;
      transform: scale(0.95) translateY(-3px);
    }
    to {
      opacity: 1;
      transform: scale(1) translateY(0);
    }
  }

  .menu-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 6px 8px;
    font-size: 11px;
    color: var(--text-muted, #8b9bb4);
    background-color: var(--bg-elevated, rgba(255, 255, 255, 0.03));
    border-radius: 4px;
    margin-bottom: 2px;
  }

  .sym-badge {
    font-weight: 700;
    color: var(--brand-primary, #00f090);
    background-color: rgba(0, 240, 144, 0.12);
    padding: 2px 5px;
    border-radius: var(--radius-xs, 3px);
    font-size: 9px;
    letter-spacing: 0.05em;
  }

  .price-val {
    font-weight: 700;
    color: var(--text-main, #f0f4f8);
    font-size: 11px;
  }

  .menu-divider {
    height: 1px;
    background-color: var(--border-subtle, var(--border-hairline, rgba(255, 255, 255, 0.08)));
    margin: 4px 0;
  }

  .menu-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    padding: 7px 8px;
    background: transparent;
    border: none;
    border-radius: var(--radius-xs, 4px);
    color: var(--text-main, #e2e8f0);
    font-size: 11px;
    cursor: pointer;
    text-align: left;
    transition: background-color 0.1s ease, color 0.1s ease;
  }

  .menu-item:hover:not(:disabled) {
    background-color: var(--bg-hover, rgba(255, 255, 255, 0.08));
    color: var(--text-main, #ffffff);
  }

  .menu-item:disabled {
    opacity: 0.45;
    color: var(--text-dim, #737373);
    cursor: not-allowed;
  }

  /* Item aksi utama: Buat Alert */
  .menu-item.primary-action {
    color: var(--brand-cyan, #38bdf8);
    background-color: rgba(56, 189, 248, 0.08);
    border: 1px solid rgba(56, 189, 248, 0.2);
    margin-bottom: 2px;
  }

  .menu-item.primary-action:hover:not(:disabled) {
    background-color: rgba(56, 189, 248, 0.22);
    color: #ffffff;
    border-color: rgba(56, 189, 248, 0.4);
    box-shadow: 0 0 10px rgba(56, 189, 248, 0.25);
  }

  .item-left {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .icon-wrap {
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text-muted, #94a3b8);
  }

  .menu-item.primary-action .bell-icon {
    color: var(--brand-cyan, #38bdf8);
  }

  .item-label {
    font-size: 11px;
    white-space: nowrap;
  }

  .shortcut-tag {
    font-size: 9px;
    color: var(--text-dim, #64748b);
    background-color: var(--bg-elevated, rgba(255, 255, 255, 0.06));
    padding: 1px 5px;
    border-radius: var(--radius-xs, 3px);
    border: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.08));
  }

  .menu-item.primary-action .shortcut-tag {
    color: #7dd3fc;
    border-color: rgba(56, 189, 248, 0.3);
    background-color: rgba(56, 189, 248, 0.12);
  }

  .text-emerald {
    color: var(--brand-primary, #00f090) !important;
  }

  .menu-item.submenu-active {
    background-color: var(--bg-elevated, #1e1e1e);
    color: var(--text-main, #f7f7f7);
  }

  .check-active {
    color: var(--brand-primary, #00f090);
    opacity: 1;
  }

  .check-inactive {
    opacity: 0.22;
  }

  .context-template-submenu {
    position: fixed;
    z-index: 100000;
    pointer-events: auto;
  }
</style>
