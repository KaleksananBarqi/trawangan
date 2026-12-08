<script lang="ts">
  import { Calendar, X } from '@lucide/svelte';
  import type { MacroCalendarEvent, MacroImpact } from '../services/timelineMarksController';
  import {
    formatEventDateTimeInTimezone,
    getTimezoneShortLabel
  } from '../services/macroEventsService';
  import {
    computeMacroEventStripLayout,
    clampPopoverLeft,
    type MacroEventStripCluster
  } from '../services/macroEventStripLayout';
  import {
    priceScaleOverlayController,
    type PlotMetrics
  } from '../services/priceScaleOverlayController';
  import { workspaceShellService } from '../services/workspaceShellService';

  interface Props {
    events: readonly MacroCalendarEvent[];
    overlayTick: number;
    timezone?: string;
    isLightCanvas?: boolean;
  }

  let {
    events = [],
    overlayTick = 0,
    timezone = 'Asia/Jakarta',
    isLightCanvas = false
  }: Props = $props();

  let hoveredClusterId = $state<string | null>(null);
  let activeClusterId = $state<string | null>(null);

  const POPOVER_WIDTH = 276;
  const TOOLTIP_MAX_WIDTH = 320;

  // Geometri area plot (tidak termasuk sumbu harga kanan & sumbu waktu bawah)
  const plotMetrics = $derived.by<PlotMetrics | null>(() => {
    void overlayTick;
    return priceScaleOverlayController.getPlotMetrics();
  });

  // Hitung daftar cluster & mode tampilan (mini-chip vs dot solid)
  const clusters = $derived.by<MacroEventStripCluster[]>(() => {
    void overlayTick;
    const metrics = plotMetrics;
    if (!metrics || metrics.plotWidth <= 24 || events.length === 0) return [];

    return computeMacroEventStripLayout(events, {
      plotWidth: metrics.plotWidth,
      getTimeX: (ts) => priceScaleOverlayController.getTimeX(ts)
    });
  });

  const hoveredCluster = $derived.by(() => {
    if (!hoveredClusterId) return null;
    return clusters.find((c) => c.id === hoveredClusterId) ?? null;
  });

  const activeCluster = $derived.by(() => {
    if (!activeClusterId) return null;
    return clusters.find((c) => c.id === activeClusterId) ?? null;
  });

  const activePopoverLeft = $derived.by(() => {
    if (!activeCluster || !plotMetrics) return 8;
    return clampPopoverLeft(activeCluster.x, POPOVER_WIDTH, plotMetrics.plotWidth, 8);
  });

  const hoverTooltipLeft = $derived.by(() => {
    if (!hoveredCluster || !plotMetrics) return 8;
    return clampPopoverLeft(hoveredCluster.x, TOOLTIP_MAX_WIDTH, plotMetrics.plotWidth, 8);
  });

  function impactLabel(impact: MacroImpact): string {
    if (impact === 'high') return 'HIGH';
    if (impact === 'medium') return 'MED';
    return 'LOW';
  }

  function formatEventTime(ts: number): string {
    return `${formatEventDateTimeInTimezone(ts, timezone)} ${getTimezoneShortLabel(timezone, new Date(ts))}`;
  }

  function handleMarkerClick(event: MouseEvent, cluster: MacroEventStripCluster): void {
    event.stopPropagation();
    activeClusterId = activeClusterId === cluster.id ? null : cluster.id;
  }

  function handleOpenEventsTab(event: MouseEvent): void {
    event.stopPropagation();
    activeClusterId = null;
    workspaceShellService.openRightDockTab('events');
  }

  function handleWindowKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && activeClusterId) {
      activeClusterId = null;
    }
  }

  function handleWindowPointerDown(event: PointerEvent): void {
    if (!activeClusterId) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest?.('.macro-strip-popover, .macro-strip-marker')) return;
    activeClusterId = null;
  }
</script>

<svelte:window onkeydown={handleWindowKeyDown} onpointerdown={handleWindowPointerDown} />

{#if plotMetrics && clusters.length > 0}
  <div
    class="macro-event-overlay"
    class:light-canvas={isLightCanvas}
    style="left: {plotMetrics.offsetLeft}px; top: {plotMetrics.offsetTop}px; width: {plotMetrics.plotWidth}px; height: {plotMetrics.plotHeight}px;"
    aria-label="Penanda Kalender Makroekonomi"
  >
    <!-- Lapisan 1: Vertical Hairline halus khusus High Impact -->
    <div class="macro-hairlines-layer" aria-hidden="true">
      {#each clusters as cluster (cluster.id)}
        {#if cluster.hasHighImpact}
          <div
            class="macro-hairline"
            class:highlighted={hoveredClusterId === cluster.id || activeClusterId === cluster.id}
            style="left: {cluster.x}px;"
          ></div>
        {/if}
      {/each}
    </div>

    <!-- Lapisan 2: Event Strip tipis (18px) tepat di atas sumbu waktu -->
    <div class="macro-strip-rail">
      {#each clusters as cluster (cluster.id)}
        {@const isActive = activeClusterId === cluster.id}
        {@const isHovered = hoveredClusterId === cluster.id}
        <button
          type="button"
          class="macro-strip-marker impact-{cluster.impact}"
          class:mode-chip={cluster.displayMode === 'chip'}
          class:mode-dot={cluster.displayMode === 'dot'}
          class:is-active={isActive}
          class:is-hovered={isHovered}
          style="left: {cluster.x}px;"
          aria-expanded={isActive}
          aria-label="{cluster.chipLabel} ({impactLabel(cluster.impact)} impact, {formatEventTime(cluster.timestamp)})"
          onmouseenter={() => (hoveredClusterId = cluster.id)}
          onmouseleave={() => {
            if (hoveredClusterId === cluster.id) hoveredClusterId = null;
          }}
          onclick={(e) => handleMarkerClick(e, cluster)}
        >
          <span class="marker-dot" aria-hidden="true"></span>
          {#if cluster.displayMode === 'chip'}
            <span class="marker-label mono-nums">{cluster.chipLabel}</span>
          {:else if cluster.events.length > 1}
            <span class="marker-count mono-nums">{cluster.events.length}</span>
          {/if}
        </button>
      {/each}
    </div>

    <!-- Lapisan 3: Tooltip ringkas saat hover (jika popover belum terbuka) -->
    {#if hoveredCluster && !activeCluster}
      {@const primary = hoveredCluster.events[0]}
      <div
        class="macro-strip-tooltip"
        style="left: {hoverTooltipLeft}px; max-width: {TOOLTIP_MAX_WIDTH}px;"
        role="tooltip"
      >
        <span class="tooltip-dot impact-{hoveredCluster.impact}" aria-hidden="true"></span>
        {#if primary.country}
          <span class="tooltip-country mono-nums">{primary.country}</span>
          <span class="tooltip-sep" aria-hidden="true">·</span>
        {/if}
        <span class="tooltip-title">{primary.title}</span>
        {#if hoveredCluster.events.length > 1}
          <span class="tooltip-more mono-nums">+{hoveredCluster.events.length - 1}</span>
        {/if}
        <span class="tooltip-sep" aria-hidden="true">·</span>
        <span class="tooltip-time mono-nums">{formatEventTime(primary.timestamp)}</span>
        {#if primary.forecast !== undefined && primary.forecast !== ''}
          <span class="tooltip-sep" aria-hidden="true">·</span>
          <span class="tooltip-forecast mono-nums">Fc {primary.forecast}{primary.unit || ''}</span>
        {/if}
      </div>
    {/if}

    <!-- Lapisan 4: Popover detail saat klik -->
    {#if activeCluster}
      <div
        class="macro-strip-popover"
        style="left: {activePopoverLeft}px; width: {POPOVER_WIDTH}px;"
        role="dialog"
        tabindex="-1"
        aria-label="Detail Acara Makroekonomi"
        onpointerdown={(e) => e.stopPropagation()}
      >
        <div class="popover-header">
          <div class="popover-header-meta">
            <Calendar size={12} />
            <span class="popover-time mono-nums">{formatEventTime(activeCluster.timestamp)}</span>
          </div>
          <button
            type="button"
            class="popover-close-btn"
            aria-label="Tutup detail acara"
            onclick={(e) => {
              e.stopPropagation();
              activeClusterId = null;
            }}
          >
            <X size={12} />
          </button>
        </div>

        <div class="popover-events-list">
          {#each activeCluster.events as item (item.id)}
            <div class="popover-event-row">
              <div class="event-row-top">
                <span class="impact-tag impact-{item.impact} mono-nums">{impactLabel(item.impact)}</span>
                {#if item.country}
                  <span class="country-code mono-nums">{item.country}</span>
                {/if}
                <span class="event-row-title">{item.title}</span>
              </div>

              {#if item.actual !== undefined || item.forecast !== undefined || item.previous !== undefined}
                <div class="event-metrics-grid mono-nums">
                  {#if item.actual !== undefined && item.actual !== ''}
                    <div class="metric-cell">
                      <span class="metric-label">Actual</span>
                      <span class="metric-value">{item.actual}{item.unit || ''}</span>
                    </div>
                  {/if}
                  {#if item.forecast !== undefined && item.forecast !== ''}
                    <div class="metric-cell">
                      <span class="metric-label">Forecast</span>
                      <span class="metric-value">{item.forecast}{item.unit || ''}</span>
                    </div>
                  {/if}
                  {#if item.previous !== undefined && item.previous !== ''}
                    <div class="metric-cell">
                      <span class="metric-label">Prev</span>
                      <span class="metric-value">{item.previous}{item.unit || ''}</span>
                    </div>
                  {/if}
                </div>
              {/if}
            </div>
          {/each}
        </div>

        <div class="popover-footer">
          <button type="button" class="popover-action-btn" onclick={handleOpenEventsTab}>
            Buka Events Tab
          </button>
        </div>
      </div>
    {/if}
  </div>
{/if}

<style>
  .macro-event-overlay {
    position: absolute;
    pointer-events: none;
    z-index: 12;
    overflow: visible;
    /* Token warna default (Dark Canvas) */
    --macro-high: #ff4466;
    --macro-medium: #f59e0b;
    --macro-low: #64748b;
    --macro-chip-bg: rgba(20, 20, 24, 0.92);
    --macro-chip-hover-bg: rgba(34, 34, 40, 0.96);
    --macro-chip-border: rgba(255, 255, 255, 0.12);
    --macro-chip-text: #f7f7f7;
    --macro-hairline-idle: rgba(255, 68, 102, 0.16);
    --macro-hairline-active: rgba(255, 68, 102, 0.44);
  }

  /* Adaptasi untuk tema kanvas terang (misal Warta Abang #EAEAE5) */
  .macro-event-overlay.light-canvas {
    --macro-high: #c81e3a;
    --macro-medium: #b45309;
    --macro-low: #475569;
    --macro-chip-bg: rgba(244, 244, 240, 0.95);
    --macro-chip-hover-bg: rgba(235, 235, 230, 0.98);
    --macro-chip-border: rgba(23, 23, 23, 0.16);
    --macro-chip-text: #171717;
    --macro-hairline-idle: rgba(200, 30, 58, 0.18);
    --macro-hairline-active: rgba(200, 30, 58, 0.46);
  }

  .macro-hairlines-layer {
    position: absolute;
    inset: 0 0 18px 0;
    pointer-events: none;
    overflow: hidden;
  }

  .macro-hairline {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 1px;
    transform: translateX(-0.5px);
    border-left: 1px dashed var(--macro-hairline-idle);
    transition: border-color 140ms ease;
  }

  .macro-hairline.highlighted {
    border-left-color: var(--macro-hairline-active);
  }

  .macro-strip-rail {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 18px;
    pointer-events: none;
  }

  .macro-strip-marker {
    position: absolute;
    bottom: 2px;
    transform: translateX(-50%);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    padding: 0;
    border: 1px solid transparent;
    background: transparent;
    color: var(--macro-chip-text);
    cursor: pointer;
    pointer-events: auto;
    font-family: var(--font-ui, 'Plus Jakarta Sans', sans-serif);
    transition: background-color 140ms ease, border-color 140ms ease, transform 120ms ease;
  }

  .macro-strip-marker:focus-visible {
    outline: 1.5px solid var(--border-focus, #ff69b4);
    outline-offset: 1px;
  }

  /* Mode Dot: sangat ringkas di atas sumbu waktu */
  .macro-strip-marker.mode-dot {
    min-width: 14px;
    height: 14px;
    padding: 0 3px;
    border-radius: 3px;
  }

  .macro-strip-marker.mode-dot:hover,
  .macro-strip-marker.mode-dot.is-active {
    background: var(--macro-chip-hover-bg);
    border-color: var(--macro-chip-border);
  }

  /* Mode Chip: mini-chip tajam (radius 3px, bukan kapsul 9999px) */
  .macro-strip-marker.mode-chip {
    height: 16px;
    padding: 0 5px;
    border-radius: 3px;
    background: var(--macro-chip-bg);
    border-color: var(--macro-chip-border);
    white-space: nowrap;
  }

  .macro-strip-marker.mode-chip:hover,
  .macro-strip-marker.mode-chip.is-active {
    background: var(--macro-chip-hover-bg);
    border-color: var(--macro-high);
  }

  .marker-dot {
    display: inline-block;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .impact-high .marker-dot {
    width: 6px;
    height: 6px;
    background: var(--macro-high);
  }

  .impact-medium .marker-dot {
    width: 5px;
    height: 5px;
    background: var(--macro-medium);
  }

  .impact-low .marker-dot {
    width: 4px;
    height: 4px;
    background: var(--macro-low);
  }

  .marker-label {
    font-family: var(--font-code, 'JetBrains Mono', monospace);
    font-size: var(--font-size-xs, 9px);
    font-weight: 700;
    letter-spacing: 0.02em;
    line-height: 1;
    color: var(--macro-chip-text);
  }

  .marker-count {
    font-family: var(--font-code, 'JetBrains Mono', monospace);
    font-size: var(--font-size-2xs, 8.5px);
    font-weight: 700;
    line-height: 1;
    color: var(--macro-chip-text);
  }

  /* Tooltip ringkas saat hover */
  .macro-strip-tooltip {
    position: absolute;
    bottom: 24px;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    max-width: 320px;
    padding: 4px 8px;
    border-radius: var(--radius-sm, 5px);
    background: var(--bg-elevated, #1e1e1e);
    border: 1px solid var(--border-hairline, #222222);
    color: var(--text-primary, #f7f7f7);
    font-size: var(--font-size-sm, 10px);
    line-height: 1.3;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    box-shadow: 0 6px 18px rgba(0, 0, 0, 0.5);
    pointer-events: none;
    z-index: 20;
  }

  .tooltip-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .tooltip-dot.impact-high {
    background: var(--macro-high);
  }

  .tooltip-dot.impact-medium {
    background: var(--macro-medium);
  }

  .tooltip-dot.impact-low {
    background: var(--macro-low);
  }

  .tooltip-country {
    font-family: var(--font-code, 'JetBrains Mono', monospace);
    font-size: var(--font-size-xs, 9px);
    font-weight: 700;
    color: var(--text-muted, #a3a3a3);
    flex-shrink: 0;
  }

  .tooltip-title {
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .tooltip-forecast {
    font-family: var(--font-code, 'JetBrains Mono', monospace);
    font-weight: 600;
    color: var(--text-primary, #f7f7f7);
    flex-shrink: 0;
  }

  .tooltip-more {
    font-family: var(--font-code, 'JetBrains Mono', monospace);
    font-size: var(--font-size-xs, 9px);
    font-weight: 700;
    color: var(--text-muted, #a3a3a3);
  }

  .tooltip-sep {
    color: var(--text-muted, #8a8a8a);
  }

  .tooltip-time {
    font-family: var(--font-code, 'JetBrains Mono', monospace);
    color: var(--text-muted, #a3a3a3);
    flex-shrink: 0;
  }

  /* Popover detail saat klik (Neo-Quant Level 2 Surface) */
  .macro-strip-popover {
    position: absolute;
    bottom: 24px;
    border-radius: var(--radius-lg, 8px);
    background: var(--bg-panel, #171717);
    border: 1px solid var(--border-medium, #2c2c2c);
    color: var(--text-primary, #f7f7f7);
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.6);
    pointer-events: auto;
    z-index: 30;
    overflow: hidden;
  }

  .popover-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 7px 10px;
    background: var(--bg-elevated, #1e1e1e);
  }

  .popover-header-meta {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--text-muted, #a3a3a3);
    font-size: var(--font-size-sm, 10px);
  }

  .popover-time {
    font-family: var(--font-code, 'JetBrains Mono', monospace);
    font-weight: 600;
    color: var(--text-primary, #f7f7f7);
  }

  .popover-close-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 20px;
    height: 20px;
    border: none;
    border-radius: var(--radius-sm, 5px);
    background: transparent;
    color: var(--text-muted, #a3a3a3);
    cursor: pointer;
    transition: background-color 120ms ease, color 120ms ease;
  }

  .popover-close-btn:hover {
    background: var(--bg-hover, #262626);
    color: var(--text-primary, #f7f7f7);
  }

  .popover-close-btn:focus-visible {
    outline: 1.5px solid var(--border-focus, #ff69b4);
    outline-offset: -1px;
  }

  .popover-events-list {
    display: flex;
    flex-direction: column;
    gap: 3px;
    max-height: 220px;
    overflow-y: auto;
    padding: 6px;
  }

  .popover-event-row {
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding: 7px 8px;
    border-radius: var(--radius-md, 6px);
    background: var(--bg-base, #121212);
  }

  .event-row-top {
    display: flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
  }

  .impact-tag {
    font-family: var(--font-code, 'JetBrains Mono', monospace);
    font-size: var(--font-size-2xs, 8.5px);
    font-weight: 700;
    padding: 1px 4px;
    border-radius: 3px;
    flex-shrink: 0;
  }

  .impact-tag.impact-high {
    background: rgba(255, 68, 102, 0.16);
    color: #ff6b85;
  }

  .impact-tag.impact-medium {
    background: rgba(245, 158, 11, 0.16);
    color: #fbbf24;
  }

  .impact-tag.impact-low {
    background: rgba(100, 116, 139, 0.22);
    color: #cbd5e1;
  }

  /* Override kontras tinggi WCAG AA untuk seluruh App Theme mode terang (misal Warta Abang) */
  :global([data-theme-mode='light']) .impact-tag.impact-high {
    background: rgba(185, 28, 28, 0.12);
    color: #b91c1c;
  }

  :global([data-theme-mode='light']) .impact-tag.impact-medium {
    background: rgba(180, 83, 9, 0.12);
    color: #9a3412;
  }

  :global([data-theme-mode='light']) .impact-tag.impact-low {
    background: rgba(51, 65, 85, 0.12);
    color: #334155;
  }

  .country-code {
    font-family: var(--font-code, 'JetBrains Mono', monospace);
    font-size: var(--font-size-xs, 9px);
    font-weight: 700;
    color: var(--text-muted, #a3a3a3);
    flex-shrink: 0;
  }

  .event-row-title {
    font-size: var(--font-size-base, 11px);
    font-weight: 600;
    color: var(--text-primary, #f7f7f7);
    line-height: 1.3;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .event-metrics-grid {
    display: flex;
    align-items: center;
    gap: 10px;
    font-family: var(--font-code, 'JetBrains Mono', monospace);
    font-size: var(--font-size-sm, 10px);
  }

  .metric-cell {
    display: inline-flex;
    align-items: baseline;
    gap: 4px;
  }

  .metric-label {
    color: var(--text-muted, #8a8a8a);
  }

  .metric-value {
    color: var(--text-primary, #f7f7f7);
    font-weight: 600;
  }

  .popover-footer {
    display: flex;
    justify-content: flex-end;
    padding: 6px 8px;
    background: var(--bg-elevated, #1e1e1e);
  }

  .popover-action-btn {
    padding: 4px 9px;
    border: none;
    border-radius: var(--radius-sm, 5px);
    background: var(--bg-hover, #262626);
    color: var(--text-primary, #f7f7f7);
    font-family: var(--font-ui, 'Plus Jakarta Sans', sans-serif);
    font-size: var(--font-size-sm, 10px);
    font-weight: 600;
    cursor: pointer;
    transition: background-color 120ms ease;
  }

  .popover-action-btn:hover {
    background: var(--bg-active, #2e2e2e);
  }

  .popover-action-btn:focus-visible {
    outline: 1.5px solid var(--border-focus, #ff69b4);
    outline-offset: 1px;
  }

  @media (prefers-reduced-motion: reduce) {
    .macro-hairline,
    .macro-strip-marker,
    .popover-close-btn,
    .popover-action-btn {
      transition-duration: 0.01ms !important;
    }
  }
</style>
