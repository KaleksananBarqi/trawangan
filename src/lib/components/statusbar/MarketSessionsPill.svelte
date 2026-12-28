<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { EyeOff } from '@lucide/svelte';
  import {
    DEFAULT_WORLD_CLOCK_CITIES,
    formatLocalClockTime,
    getMarketSessionsSummary,
  } from '../../services/worldClockService';
  import {
    getQuarterlyTheorySummary,
    type QuarterlyTheorySummary,
    type QtActiveWindow,
    type QtLayerState,
    type QtMilestoneKind,
  } from '../../services/quarterlyTheoryService';
  import { tr } from '../../i18n';
  import { uiClockService } from '../../services/uiClockService';

  interface Props {
    now?: Date;
    referenceTz?: string;
    activeTimezones?: string[];
    hidden?: boolean;
    showQuarterlyTheory?: boolean;
    onHideFromFooter?: () => void;
    onToggleQuarterlyTheory?: (next: boolean) => void;
  }

  let {
    now,
    referenceTz = 'UTC',
    activeTimezones = DEFAULT_WORLD_CLOCK_CITIES,
    hidden,
    showQuarterlyTheory = true,
    onHideFromFooter,
    onToggleQuarterlyTheory,
  }: Props = $props();

  let internalNow = $state(new Date());
  let unsubClock: (() => void) | null = null;
  let hideTimer: ReturnType<typeof setTimeout> | null = null;
  let isHovered = $state(false);
  let isLockedOpen = $state(false);
  let isHiddenLocal = $state(false);
  let hideHintVisible = $state(false);
  let activeTab = $state<'qt' | 'exchanges'>('qt');
  let qtTabBtn = $state<HTMLButtonElement | null>(null);
  let exchangesTabBtn = $state<HTMLButtonElement | null>(null);

  const effectiveNow = $derived(now ?? internalNow);
  const isFooterHidden = $derived(hidden ?? isHiddenLocal);

  const summary = $derived(
    getMarketSessionsSummary(effectiveNow, referenceTz, activeTimezones)
  );

  // Nol overhead: engine QT hanya dijalankan saat saklar showQuarterlyTheory aktif
  const qtSummary = $derived(
    showQuarterlyTheory ? getQuarterlyTheorySummary(effectiveNow, referenceTz) : null
  );

  const effectiveTab = $derived<'qt' | 'exchanges'>(
    showQuarterlyTheory ? activeTab : 'exchanges'
  );
  const activeNowCursorPct = $derived(
    showQuarterlyTheory && qtSummary ? qtSummary.nowCursorPct : summary.nowCursorPct
  );

  const localClock = $derived(formatLocalClockTime(effectiveNow));
  const utcClock = $derived(formatLocalClockTime(effectiveNow, 'UTC'));
  const nyClockDisplay = $derived(
    qtSummary
      ? { time: qtSummary.nyClockText, tzCode: qtSummary.nyTzCode }
      : null
  );

  const TIMELINE_TICKS = [
    { label: '06:00', leftPct: 25 },
    { label: '12:00', leftPct: 50 },
    { label: '18:00', leftPct: 75 },
    { label: '00:00', leftPct: 100 },
  ];

  const DAILY_STRIP_SHORT: Record<string, string> = {
    Asia: 'ASIA',
    London: 'LDN',
    'NY AM': 'NY AM',
    'NY PM': 'NY PM',
  };

  /** Mengembalikan label ringkas sisi kanan strip QT 24 jam di hover card. */
  function getQtStripLabel(qt: QuarterlyTheorySummary): string {
    if (qt.isWeekend) return 'Wknd';
    const activeMacro = qt.activeWindows.find((w) => w.kind === 'macro');
    if (activeMacro) return 'MACRO';
    const activeSb = qt.activeWindows.find((w) => w.kind === 'silver_bullet');
    if (activeSb) return activeSb.shortLabel;
    const sub = qt.activeDaily.subLabel
      ? (DAILY_STRIP_SHORT[qt.activeDaily.subLabel] ?? qt.activeDaily.subLabel)
      : '';
    return `${qt.activeDaily.badgeText} ${sub}`.trim();
  }

  /** Menyusun ringkasan fase aktif untuk hero card tab QT Cycles. */
  function getHeroPhaseText(qt: QuarterlyTheorySummary): string {
    if (qt.isWeekend) return 'Weekend · Market Closed';
    const dailySub = qt.activeDaily.subLabel ? ` ${qt.activeDaily.subLabel}` : '';
    return `Daily ${qt.activeDaily.badgeText}${dailySub} · 90m ${qt.active90m.badgeText} · Micro ${qt.activeMicro.badgeText}`;
  }

  /** Label tampil untuk tiap baris pada 7-Layer Fractal Stack. */
  function getLayerDisplayLabel(layer: QtLayerState): string {
    return layer.id === 'micro' ? 'Micro 22.5m' : layer.label;
  }

  /** Memetakan jenis window aktif QT ke kelas warna badge semantik. */
  function getActiveWindowBadgeClass(kind: QtActiveWindow['kind']): string {
    switch (kind) {
      case 'macro':
        return 'win-macro';
      case 'silver_bullet':
        return 'win-sb';
      case 'best_ny_90m':
        return 'win-best';
    }
  }

  /** Memetakan jenis milestone ke badge kategori pendek dan kelas warna semantik. */
  function getMilestoneBadgeMeta(kind: QtMilestoneKind): { text: string; cls: string } {
    switch (kind) {
      case 'true_open':
        return { text: 'TRUE', cls: 'kind-true' };
      case 'quarter_shift':
        return { text: 'SHIFT', cls: 'kind-shift' };
      case 'macro':
        return { text: 'MACRO', cls: 'kind-macro' };
      case 'silver_bullet':
        return { text: 'SB', cls: 'kind-sb' };
      case 'best_ny_90m':
        return { text: '90m', cls: 'kind-90m' };
    }
  }

  onMount(() => {
    if (!now) {
      unsubClock = uiClockService.subscribeSecond((nowMs) => {
        internalNow = new Date(nowMs);
      });
    }
  });

  onDestroy(() => {
    unsubClock?.();
    if (hideTimer) clearTimeout(hideTimer);
  });

  function handlePillClick() {
    isLockedOpen = !isLockedOpen;
    if (isLockedOpen) {
      isHovered = false;
    }
  }

  function handleToggleQuarterlyTheory() {
    const next = !showQuarterlyTheory;
    if (next) {
      activeTab = 'qt';
    }
    onToggleQuarterlyTheory?.(next);
  }

  function handleTabKeydown(e: KeyboardEvent) {
    if (!showQuarterlyTheory) return;
    let nextTab: 'qt' | 'exchanges' | null = null;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      nextTab = effectiveTab === 'qt' ? 'exchanges' : 'qt';
    } else if (e.key === 'Home') {
      nextTab = 'qt';
    } else if (e.key === 'End') {
      nextTab = 'exchanges';
    }
    if (nextTab) {
      e.preventDefault();
      activeTab = nextTab;
      const targetBtn = nextTab === 'qt' ? qtTabBtn : exchangesTabBtn;
      targetBtn?.focus();
    }
  }

  function handleHideFromFooter() {
    isLockedOpen = false;
    isHovered = false;
    hideHintVisible = true;
    if (hideTimer) clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      isHiddenLocal = true;
      hideHintVisible = false;
      onHideFromFooter?.();
    }, 1400);
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape' && isLockedOpen) {
      isLockedOpen = false;
    }
  }
</script>

<svelte:window onkeydown={handleKeydown} />

{#if !isFooterHidden}
  <div
    class="market-sessions-wrap"
    role="region"
    aria-label="Market Sessions"
    onmouseenter={() => {
      if (!isLockedOpen) isHovered = true;
    }}
    onmouseleave={() => {
      isHovered = false;
    }}
  >
    {#if hideHintVisible}
      <div class="hide-hint-toast">
        {$tr(
          'Disimpen. Uripno maneh ing Settings → General → Market Sessions.',
          'Disembunyikan. Aktifkan lagi di Settings → General → Market Sessions.',
          'Hidden. Re-enable in Settings → General → Market Sessions.'
        )}
      </div>
    {/if}

    <button
      type="button"
      class="market-sessions-pill mono-nums {isLockedOpen ? 'active' : ''}"
      aria-expanded={isLockedOpen}
      title={showQuarterlyTheory
        ? $tr(
            'QT Cycle Clock & Market Sessions: Hover gawe timeline 24 jam, klik gawe detail',
            'QT Cycle Clock & Market Sessions: Hover untuk timeline 24 jam, klik untuk detail',
            'QT Cycle Clock & Market Sessions: Hover for 24h timeline, click for details'
          )
        : $tr(
            'Market Sessions: Hover gawe timeline 24 jam, klik gawe detail jadwal sesi',
            'Market Sessions: Hover untuk timeline 24 jam, klik untuk detail jadwal sesi',
            'Market Sessions: Hover for 24h timeline, click for session schedule details'
          )}
      onclick={handlePillClick}
    >
      <span class="mini-track" aria-hidden="true">
        {#if showQuarterlyTheory && qtSummary}
          {#each qtSummary.dailySegments24h as dailySeg (dailySeg.quarter)}
            {#each dailySeg.segments as seg, idx (idx)}
              <span
                class="mini-seg"
                style="left: {seg.startPct}%; width: {Math.max(4, seg.endPct - seg.startPct)}%; background-color: {dailySeg.accentColor}; opacity: {dailySeg.isActive ? 0.95 : 0.42};"
              ></span>
            {/each}
          {/each}
          <span class="mini-cursor" style="left: {qtSummary.nowCursorPct}%;"></span>
        {:else}
          {#if summary.featuredSession}
            {#each summary.featuredSession.timelineSegments24h as seg, idx (idx)}
              <span
                class="mini-seg"
                style="left: {seg.startPct}%; width: {Math.max(4, seg.endPct - seg.startPct)}%; background-color: {summary.featuredSession.accentColor};"
              ></span>
            {/each}
          {/if}
          <span class="mini-cursor" style="left: {summary.nowCursorPct}%;"></span>
        {/if}
      </span>
      <span class="pill-label">
        {showQuarterlyTheory && qtSummary ? qtSummary.pillText : summary.featuredPillText}
      </span>
    </button>

    {#if isHovered && !isLockedOpen}
      <div class="timeline-hover-card" role="tooltip">
        <div class="timeline-axis">
          <span class="axis-spacer"></span>
          <div class="axis-track">
            {#each TIMELINE_TICKS as tick (tick.label)}
              <span
                class="axis-tick mono-nums"
                style="left: {tick.leftPct}%;"
              >
                {tick.label}
              </span>
            {/each}
          </div>
          <span class="axis-hours-spacer mono-nums">{summary.referenceTzLabel}</span>
        </div>

        <div class="timeline-rows">
          {#if showQuarterlyTheory && qtSummary}
            <div class="timeline-row qt-timeline-row">
              <div class="row-city">
                <span
                  class="city-dot"
                  style="background-color: {qtSummary.pillAccentColor};"
                ></span>
                <span class="city-name qt-strip-name">QT 24h</span>
              </div>

              <div class="row-track qt-row-track">
                {#each qtSummary.dailySegments24h as dailySeg (dailySeg.quarter)}
                  {#each dailySeg.segments as seg, idx (idx)}
                    <span
                      class="row-segment qt-segment"
                      style="left: {seg.startPct}%; width: {Math.max(1, seg.endPct - seg.startPct)}%; background-color: {dailySeg.accentColor}; opacity: {dailySeg.isActive ? 0.92 : 0.36};"
                    ></span>
                  {/each}
                {/each}

                {#each qtSummary.timelineMarkers24h as marker (marker.id)}
                  {#if marker.kind === 'true_open'}
                    <span
                      class="qt-true-open-tick"
                      style="left: {marker.pct}%;"
                      title={marker.label}
                    ></span>
                  {:else}
                    <span
                      class="qt-window-band {marker.kind === 'macro' ? 'band-macro' : 'band-sb'}"
                      style="left: {marker.pct}%; width: {Math.max(1.2, (marker.endPct ?? marker.pct) - marker.pct)}%;"
                      title={marker.label}
                    ></span>
                  {/if}
                {/each}
              </div>

              <span class="row-hours qt-strip-label mono-nums">{getQtStripLabel(qtSummary)}</span>
            </div>
          {/if}

          {#each summary.sessions as session (session.id)}
            <div class="timeline-row">
              <div class="row-city">
                <span
                  class="city-dot"
                  style="background-color: {session.accentColor};"
                ></span>
                <span class="city-name">{session.label}</span>
              </div>

              <div class="row-track">
                {#each session.timelineSegments24h as seg, idx (idx)}
                  <span
                    class="row-segment"
                    style="left: {seg.startPct}%; width: {Math.max(1, seg.endPct - seg.startPct)}%; background-color: {session.accentColor}; opacity: {session.isOpen ? 0.92 : 0.45};"
                  ></span>
                {/each}
              </div>

              <span class="row-hours mono-nums">{session.referenceHoursText}</span>
            </div>
          {/each}

          <div class="cursor-overlay-grid" aria-hidden="true">
            <span></span>
            <div class="cursor-overlay-track">
              <span
                class="now-cursor-line"
                style="left: {activeNowCursorPct}%;"
              ></span>
            </div>
            <span></span>
          </div>
        </div>
      </div>
    {/if}

    {#if isLockedOpen}
      <button
        type="button"
        class="popover-backdrop"
        aria-label={$tr('Tutup popover Market Sessions', 'Tutup popover Market Sessions', 'Close Market Sessions popover')}
        onclick={() => (isLockedOpen = false)}
      ></button>

      <div class="sessions-popover" role="dialog" aria-label="Market Sessions">
        <div class="popover-header">
          <div class="popover-header-top">
            <span class="popover-title">MARKET SESSIONS</span>

            {#if showQuarterlyTheory && qtSummary}
              <div
                class="segmented-control"
                role="tablist"
                aria-label={$tr('Tampilan Market Sessions', 'Tampilan Market Sessions', 'Market Sessions view')}
              >
                <button
                  type="button"
                  role="tab"
                  id="ms-tab-qt"
                  bind:this={qtTabBtn}
                  class="seg-tab {effectiveTab === 'qt' ? 'active' : ''}"
                  aria-selected={effectiveTab === 'qt'}
                  aria-controls="ms-panel-qt"
                  tabindex={effectiveTab === 'qt' ? 0 : -1}
                  onclick={() => (activeTab = 'qt')}
                  onkeydown={handleTabKeydown}
                >
                  QT Cycles
                </button>
                <button
                  type="button"
                  role="tab"
                  id="ms-tab-exchanges"
                  bind:this={exchangesTabBtn}
                  class="seg-tab {effectiveTab === 'exchanges' ? 'active' : ''}"
                  aria-selected={effectiveTab === 'exchanges'}
                  aria-controls="ms-panel-exchanges"
                  tabindex={effectiveTab === 'exchanges' ? 0 : -1}
                  onclick={() => (activeTab = 'exchanges')}
                  onkeydown={handleTabKeydown}
                >
                  Exchanges
                </button>
              </div>
            {/if}
          </div>

          <div class="header-clocks mono-nums">
            <span>Local {localClock.time}</span>
            {#if nyClockDisplay}
              <span class="clock-sep">·</span>
              <span>NY {nyClockDisplay.time} ({nyClockDisplay.tzCode})</span>
            {/if}
            <span class="clock-sep">·</span>
            <span>UTC {utcClock.time}</span>
          </div>
        </div>

        {#if effectiveTab === 'qt' && showQuarterlyTheory && qtSummary}
          <div
            id="ms-panel-qt"
            class="qt-panel"
            role="tabpanel"
            aria-labelledby="ms-tab-qt"
          >
            <div class="qt-hero-card">
              <div class="qt-hero-top">
                <div class="qt-hero-phase">
                  <span
                    class="qt-hero-dot"
                    style="background-color: {qtSummary.pillAccentColor};"
                  ></span>
                  <span class="qt-hero-text">{getHeroPhaseText(qtSummary)}</span>
                </div>

                {#if qtSummary.activeWindows.length > 0}
                  <div class="qt-active-badges">
                    {#each qtSummary.activeWindows as win (win.id)}
                      <span
                        class="qt-win-badge {getActiveWindowBadgeClass(win.kind)}"
                        title={win.label}
                      >
                        {win.shortLabel}
                      </span>
                    {/each}
                  </div>
                {/if}
              </div>

              {#if qtSummary.nextTransitionSummary}
                <div
                  class="qt-hero-next"
                  aria-label={qtSummary.upcomingMilestones[0]
                    ? `${qtSummary.nextTransitionSummary} (${qtSummary.upcomingMilestones[0].nyTimeText})`
                    : qtSummary.nextTransitionSummary}
                >
                  <span class="qt-next-label mono-nums">{qtSummary.nextTransitionSummary}</span>
                </div>
              {/if}
            </div>

            <div class="qt-layers-card">
              {#each qtSummary.layers as layer (layer.id)}
                <div class="qt-layer-row">
                  <span class="qt-layer-label">{getLayerDisplayLabel(layer)}</span>

                  <div class="qt-layer-badge-cell">
                    <span
                      class="qt-quarter-badge"
                      style="--qt-accent: {layer.accentColor};"
                    >
                      <span class="qt-badge-dot" aria-hidden="true"></span>
                      <span>{layer.badgeText}</span>
                    </span>
                    {#if layer.subLabel}
                      <span class="qt-layer-sub">{layer.subLabel}</span>
                    {/if}
                  </div>

                  <div class="qt-layer-track" aria-hidden="true">
                    <div
                      class="qt-layer-fill"
                      style="width: {Math.round(layer.progressRatio * 100)}%; background-color: {layer.accentColor};"
                    ></div>
                  </div>

                  <span class="qt-layer-rem mono-nums">{layer.remainingText}</span>
                </div>
              {/each}
            </div>

            <div class="qt-upcoming-card">
              <div class="qt-section-head">UPCOMING</div>
              <div class="qt-milestones-list">
                {#each qtSummary.upcomingMilestones.slice(0, 5) as milestone (milestone.id)}
                  {@const meta = getMilestoneBadgeMeta(milestone.kind)}
                  <div class="qt-milestone-row">
                    <div class="qt-milestone-main">
                      <span class="qt-kind-badge {meta.cls}">{meta.text}</span>
                      <span class="qt-milestone-title">{milestone.title}</span>
                      <span class="qt-milestone-countdown mono-nums">{milestone.countdownText}</span>
                    </div>
                    <div class="qt-milestone-times mono-nums">
                      <span>{milestone.refTimeText}</span>
                      <span class="clock-sep">·</span>
                      <span>{milestone.nyTimeText}</span>
                    </div>
                  </div>
                {/each}
              </div>
            </div>
          </div>
        {:else}
          <div
            id="ms-panel-exchanges"
            class="popover-list"
            role={showQuarterlyTheory ? 'tabpanel' : undefined}
            aria-labelledby={showQuarterlyTheory ? 'ms-tab-exchanges' : undefined}
          >
            {#each summary.sessions as session (session.id)}
              <div class="session-row">
                <div class="session-row-main">
                  <div class="session-left">
                    <span
                      class="status-dot {session.isOpen ? 'open' : 'closed'}"
                      style="border-color: {session.accentColor}; background-color: {session.isOpen ? session.accentColor : 'transparent'};"
                    ></span>
                    <span class="session-city">{session.label}</span>
                    <span class="session-market">{session.marketName}</span>
                  </div>

                  <div class="session-right">
                    <span class="status-badge {session.isOpen ? 'badge-open' : 'badge-closed'}">
                      {session.statusText}
                    </span>
                    <span class="countdown-text mono-nums">{session.countdownText}</span>
                  </div>
                </div>

                <div class="session-meta-row mono-nums">
                  <span class="session-hours">
                    {session.referenceHoursText} {summary.referenceTzLabel}
                  </span>
                  <span class="session-local-time">
                    Local {session.localTimeText}
                  </span>
                </div>

                {#if session.isOpen || session.sessionProgressRatio > 0}
                  <div class="session-progress-track">
                    <div
                      class="session-progress-fill"
                      style="width: {Math.round(session.sessionProgressRatio * 100)}%; background-color: {session.accentColor};"
                    ></div>
                  </div>
                {/if}
              </div>
            {/each}
          </div>
        {/if}

        <div class="popover-footer">
          <button
            type="button"
            class="footer-action-btn qt-toggle-btn {showQuarterlyTheory ? 'is-on' : ''}"
            aria-pressed={showQuarterlyTheory}
            onclick={handleToggleQuarterlyTheory}
          >
            <span class="toggle-dot" aria-hidden="true"></span>
            <span>QT Cycles: {showQuarterlyTheory ? 'ON' : 'OFF'}</span>
          </button>

          <button
            type="button"
            class="footer-action-btn hide-footer-btn"
            onclick={handleHideFromFooter}
          >
            <EyeOff size={12} />
            <span>Hide from footer</span>
          </button>
        </div>
      </div>
    {/if}
  </div>
{/if}

<style>
  .market-sessions-wrap {
    position: relative;
    display: inline-flex;
    align-items: center;
  }

  .market-sessions-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 20px;
    padding: 0 7px;
    border-radius: var(--radius-sm, 5px);
    background: transparent;
    border: none;
    color: var(--text-muted, #a3a3a3);
    font-size: var(--font-size-sm, 10px);
    font-family: var(--font-code);
    cursor: pointer;
    transition: background-color 0.14s ease, color 0.14s ease;
  }

  .market-sessions-pill:hover,
  .market-sessions-pill.active {
    color: var(--text-main, #f7f7f7);
    background-color: var(--bg-elevated);
  }

  .market-sessions-pill:focus-visible,
  .seg-tab:focus-visible,
  .footer-action-btn:focus-visible {
    outline: 1.5px solid var(--border-focus);
    outline-offset: -1px;
  }

  .mini-track {
    position: relative;
    width: 32px;
    height: 5px;
    border-radius: 999px;
    background-color: color-mix(in srgb, var(--text-muted) 22%, transparent);
    overflow: hidden;
    flex-shrink: 0;
  }

  .mini-seg {
    position: absolute;
    top: 0;
    bottom: 0;
    border-radius: 999px;
    opacity: 0.85;
  }

  .mini-cursor {
    position: absolute;
    top: -1px;
    bottom: -1px;
    width: 1.5px;
    background-color: var(--text-main, #f7f7f7);
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--bg-panel) 85%, transparent);
    transform: translateX(-50%);
  }

  .pill-label {
    white-space: nowrap;
    font-weight: 500;
  }

  /* ── Hover Card Timeline (356px) ── */
  .timeline-hover-card {
    position: absolute;
    bottom: calc(100% + 8px);
    right: 0;
    width: 356px;
    padding: 10px 12px;
    background-color: var(--bg-panel);
    border: none;
    border-radius: var(--radius-lg, 8px);
    box-shadow: 0 -8px 24px color-mix(in srgb, #000000 45%, transparent), 0 0 0 1px var(--border-subtle);
    z-index: 120;
    pointer-events: none;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .timeline-axis {
    display: grid;
    grid-template-columns: 76px 1fr 78px;
    align-items: center;
    gap: 8px;
    font-family: var(--font-code);
    font-size: var(--font-size-xs, 9px);
    color: var(--text-dim, #808080);
  }

  .axis-track {
    position: relative;
    height: 12px;
  }

  .axis-tick {
    position: absolute;
    top: 0;
    transform: translateX(-50%);
    white-space: nowrap;
  }

  .axis-tick:last-child {
    transform: translateX(-100%);
  }

  .axis-hours-spacer {
    text-align: right;
    font-size: var(--font-size-2xs, 8.5px);
    letter-spacing: 0.04em;
  }

  .timeline-rows {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 7px;
  }

  .cursor-overlay-grid {
    position: absolute;
    inset: 0;
    display: grid;
    grid-template-columns: 76px 1fr 78px;
    gap: 8px;
    pointer-events: none;
    z-index: 3;
  }

  .cursor-overlay-track {
    position: relative;
    height: 100%;
  }

  .timeline-row {
    display: grid;
    grid-template-columns: 76px 1fr 78px;
    align-items: center;
    gap: 8px;
  }

  .qt-timeline-row {
    padding: 4px 6px;
    margin: 0 -6px 2px;
    border-radius: var(--radius-sm, 5px);
    background-color: var(--bg-elevated);
  }

  .row-city {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }

  .city-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .city-name {
    font-family: var(--font-ui);
    font-size: var(--font-size-sm, 10px);
    font-weight: 500;
    color: var(--text-main, #f7f7f7);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .qt-strip-name {
    font-weight: 600;
  }

  .row-track {
    position: relative;
    height: 7px;
    border-radius: 999px;
    background-color: color-mix(in srgb, var(--text-muted) 16%, transparent);
    overflow: hidden;
  }

  .qt-row-track {
    height: 9px;
  }

  .row-segment {
    position: absolute;
    top: 0;
    bottom: 0;
    border-radius: 999px;
  }

  .qt-segment {
    border-radius: 0;
  }

  .qt-true-open-tick {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 1.5px;
    background-color: var(--text-main, #f7f7f7);
    opacity: 0.72;
    transform: translateX(-50%);
  }

  .qt-window-band {
    position: absolute;
    pointer-events: none;
  }

  .band-macro {
    top: 0;
    height: 2.5px;
    background-color: var(--text-main, #f7f7f7);
    opacity: 0.9;
  }

  .band-sb {
    bottom: 0;
    height: 2px;
    background-color: var(--brand-primary, #ff69b4);
    opacity: 0.85;
  }

  .now-cursor-line {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 1.5px;
    background-color: var(--text-main, #f7f7f7);
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--bg-panel) 88%, transparent);
    transform: translateX(-50%);
    z-index: 2;
  }

  .row-hours {
    font-family: var(--font-code);
    font-size: var(--font-size-xs, 9px);
    color: var(--text-muted, #a3a3a3);
    text-align: right;
    white-space: nowrap;
  }

  .qt-strip-label {
    color: var(--text-main, #f7f7f7);
    font-weight: 600;
  }

  /* ── Popover Detail (360px, Neo-Quant Tonal Shell) ── */
  .popover-backdrop {
    position: fixed;
    inset: 0;
    background: transparent;
    border: none;
    cursor: default;
    z-index: 110;
  }

  .sessions-popover {
    position: absolute;
    bottom: calc(100% + 8px);
    right: 0;
    width: 360px;
    background-color: var(--bg-panel);
    border: none;
    border-radius: var(--radius-lg, 8px);
    box-shadow: 0 -10px 28px color-mix(in srgb, #000000 50%, transparent), 0 0 0 1px var(--border-subtle);
    z-index: 120;
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }

  .popover-header {
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding: 9px 12px 8px;
    background-color: var(--bg-container);
  }

  .popover-header-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .popover-title {
    font-family: var(--font-ui);
    font-size: var(--font-size-sm, 10px);
    font-weight: 700;
    letter-spacing: 0.06em;
    color: var(--text-main, #f7f7f7);
  }

  .segmented-control {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 2px;
    border-radius: var(--radius-sm, 5px);
    background-color: var(--bg-darkest);
  }

  .seg-tab {
    padding: 3px 8px;
    border: none;
    border-radius: var(--radius-xs, 4px);
    background: transparent;
    color: var(--text-muted, #a3a3a3);
    font-family: var(--font-ui);
    font-size: var(--font-size-sm, 10px);
    font-weight: 600;
    cursor: pointer;
    transition: background-color 0.14s ease, color 0.14s ease;
  }

  .seg-tab:hover {
    color: var(--text-main, #f7f7f7);
    background-color: var(--bg-hover);
  }

  .seg-tab.active {
    color: var(--text-main, #f7f7f7);
    background-color: var(--bg-elevated);
    box-shadow: inset 0 -1.5px 0 var(--brand-primary);
  }

  .header-clocks {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 5px;
    font-family: var(--font-code);
    font-size: var(--font-size-xs, 9px);
    color: var(--text-muted, #a3a3a3);
  }

  .clock-sep {
    color: var(--text-dim, #808080);
  }

  /* ── Tab QT Cycles: 3 Blok Tonal Padat ── */
  .qt-panel {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 8px;
  }

  .qt-hero-card {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 9px 10px;
    border-radius: var(--radius-sm, 5px);
    background-color: var(--bg-elevated);
  }

  .qt-hero-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }

  .qt-hero-phase {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
  }

  .qt-hero-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .qt-hero-text {
    font-family: var(--font-ui);
    font-size: var(--font-size-base, 11px);
    font-weight: 600;
    color: var(--text-main, #f7f7f7);
  }

  .qt-active-badges {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex-wrap: wrap;
  }

  .qt-win-badge {
    padding: 1.5px 5px;
    border-radius: var(--radius-xs, 4px);
    font-family: var(--font-code);
    font-size: var(--font-size-2xs, 8.5px);
    font-weight: 700;
    letter-spacing: 0.03em;
  }

  .win-macro {
    background-color: color-mix(in srgb, #e69f00 22%, transparent);
    color: color-mix(in srgb, #e69f00 45%, var(--text-main));
  }

  .win-sb {
    background-color: color-mix(in srgb, var(--brand-primary) 20%, transparent);
    color: color-mix(in srgb, var(--brand-primary) 45%, var(--text-main));
  }

  .win-best {
    background-color: color-mix(in srgb, #56b4e9 20%, transparent);
    color: color-mix(in srgb, #56b4e9 45%, var(--text-main));
  }

  .qt-hero-next {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: var(--font-size-sm, 10px);
    color: var(--text-muted, #a3a3a3);
  }

  .qt-next-label {
    font-family: var(--font-code);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .qt-layers-card {
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding: 6px 8px;
    border-radius: var(--radius-sm, 5px);
    background-color: var(--bg-container);
  }

  .qt-layer-row {
    display: grid;
    grid-template-columns: 74px 96px 1fr 48px;
    align-items: center;
    gap: 8px;
    padding: 3px 4px;
    border-radius: var(--radius-xs, 4px);
    transition: background-color 0.12s ease;
  }

  .qt-layer-row:hover {
    background-color: var(--bg-hover);
  }

  .qt-layer-label {
    font-family: var(--font-ui);
    font-size: var(--font-size-sm, 10px);
    font-weight: 500;
    color: var(--text-muted, #a3a3a3);
    white-space: nowrap;
  }

  .qt-layer-badge-cell {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
  }

  .qt-quarter-badge {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 1px 5px;
    border-radius: var(--radius-xs, 4px);
    background-color: color-mix(in srgb, var(--qt-accent) 18%, transparent);
    color: color-mix(in srgb, var(--qt-accent) 42%, var(--text-main));
    font-family: var(--font-code);
    font-size: var(--font-size-xs, 9px);
    font-weight: 700;
    line-height: 1.3;
    flex-shrink: 0;
  }

  .qt-badge-dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background-color: var(--qt-accent);
  }

  .qt-layer-sub {
    font-family: var(--font-ui);
    font-size: var(--font-size-xs, 9px);
    color: var(--text-dim, #808080);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .qt-layer-track {
    height: 3px;
    border-radius: 999px;
    background-color: color-mix(in srgb, var(--text-muted) 20%, transparent);
    overflow: hidden;
  }

  .qt-layer-fill {
    height: 100%;
    border-radius: 999px;
    transition: width 0.25s ease;
  }

  .qt-layer-rem {
    font-family: var(--font-code);
    font-size: var(--font-size-xs, 9px);
    color: var(--text-muted, #a3a3a3);
    text-align: right;
    white-space: nowrap;
  }

  .qt-upcoming-card {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 7px 8px;
    border-radius: var(--radius-sm, 5px);
    background-color: var(--bg-container);
  }

  .qt-section-head {
    font-family: var(--font-ui);
    font-size: var(--font-size-xs, 9px);
    font-weight: 700;
    letter-spacing: 0.06em;
    color: var(--text-dim, #808080);
    padding: 0 4px;
  }

  .qt-milestones-list {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .qt-milestone-row {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 3.5px 4px;
    border-radius: var(--radius-xs, 4px);
    transition: background-color 0.12s ease;
  }

  .qt-milestone-row:hover {
    background-color: var(--bg-hover);
  }

  .qt-milestone-main {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }

  .qt-kind-badge {
    min-width: 36px;
    padding: 1px 4px;
    border-radius: var(--radius-xs, 4px);
    font-family: var(--font-code);
    font-size: var(--font-size-2xs, 8.5px);
    font-weight: 700;
    letter-spacing: 0.03em;
    text-align: center;
    flex-shrink: 0;
  }

  .kind-true {
    background-color: color-mix(in srgb, #56b4e9 20%, transparent);
    color: color-mix(in srgb, #56b4e9 44%, var(--text-main));
  }

  .kind-shift {
    background-color: color-mix(in srgb, #0072b2 22%, transparent);
    color: color-mix(in srgb, #0072b2 42%, var(--text-main));
  }

  .kind-macro {
    background-color: color-mix(in srgb, #e69f00 22%, transparent);
    color: color-mix(in srgb, #e69f00 44%, var(--text-main));
  }

  .kind-sb {
    background-color: color-mix(in srgb, #cc79a7 22%, transparent);
    color: color-mix(in srgb, #cc79a7 44%, var(--text-main));
  }

  .kind-90m {
    background-color: color-mix(in srgb, var(--text-muted) 18%, transparent);
    color: var(--text-main);
  }

  .qt-milestone-title {
    flex: 1;
    min-width: 0;
    font-family: var(--font-ui);
    font-size: var(--font-size-sm, 10px);
    font-weight: 500;
    color: var(--text-main, #f7f7f7);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .qt-milestone-countdown {
    font-family: var(--font-code);
    font-size: var(--font-size-xs, 9px);
    font-weight: 600;
    color: var(--text-main, #f7f7f7);
    flex-shrink: 0;
  }

  .qt-milestone-times {
    display: flex;
    align-items: center;
    gap: 5px;
    padding-left: 42px;
    font-family: var(--font-code);
    font-size: var(--font-size-xs, 9px);
    color: var(--text-dim, #808080);
  }

  /* ── Tab Exchanges ── */
  .popover-list {
    display: flex;
    flex-direction: column;
    padding: 8px;
    gap: 6px;
  }

  .session-row {
    display: flex;
    flex-direction: column;
    gap: 4px;
    width: 100%;
    padding: 7px 9px;
    border-radius: var(--radius-sm, 5px);
    background-color: var(--bg-elevated);
  }

  .session-meta-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding-left: 14px;
    font-family: var(--font-code);
    font-size: var(--font-size-xs, 9px);
    color: var(--text-dim, #808080);
  }

  .session-hours {
    color: var(--text-muted, #a3a3a3);
  }

  .session-local-time {
    color: var(--text-dim, #808080);
  }

  .session-row-main {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .session-left {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
  }

  .status-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    border-width: 1.5px;
    border-style: solid;
    flex-shrink: 0;
  }

  .session-city {
    font-family: var(--font-ui);
    font-size: var(--font-size-base, 11px);
    font-weight: 600;
    color: var(--text-main, #f7f7f7);
  }

  .session-market {
    font-family: var(--font-ui);
    font-size: var(--font-size-xs, 9px);
    color: var(--text-dim, #808080);
  }

  .session-right {
    display: flex;
    align-items: center;
    gap: 7px;
    flex-shrink: 0;
  }

  .status-badge {
    font-family: var(--font-code);
    font-size: var(--font-size-xs, 9px);
    font-weight: 700;
    letter-spacing: 0.04em;
    padding: 1px 5px;
    border-radius: var(--radius-xs, 4px);
  }

  .badge-open {
    color: color-mix(in srgb, #16a34a 52%, var(--text-main));
    background-color: color-mix(in srgb, #16a34a 18%, transparent);
  }

  .badge-closed {
    color: var(--text-muted, #a3a3a3);
    background-color: color-mix(in srgb, var(--text-muted) 16%, transparent);
  }

  .countdown-text {
    font-family: var(--font-code);
    font-size: var(--font-size-sm, 10px);
    color: var(--text-muted, #a3a3a3);
    min-width: 82px;
    text-align: right;
  }

  .session-progress-track {
    width: 100%;
    height: 3px;
    border-radius: 999px;
    background-color: color-mix(in srgb, var(--text-muted) 20%, transparent);
    overflow: hidden;
  }

  .session-progress-fill {
    height: 100%;
    border-radius: 999px;
    transition: width 0.25s ease;
  }

  /* ── Popover Footer ── */
  .popover-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 6px 8px;
    background-color: var(--bg-container);
  }

  .footer-action-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 7px;
    border: none;
    border-radius: var(--radius-sm, 5px);
    background: transparent;
    color: var(--text-muted, #a3a3a3);
    font-family: var(--font-ui);
    font-size: var(--font-size-sm, 10px);
    font-weight: 500;
    cursor: pointer;
    transition: background-color 0.12s ease, color 0.12s ease;
  }

  .footer-action-btn:hover {
    background-color: var(--bg-hover);
    color: var(--text-main, #f7f7f7);
  }

  .qt-toggle-btn {
    font-family: var(--font-code);
    font-size: var(--font-size-xs, 9px);
    font-weight: 600;
  }

  .toggle-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background-color: var(--text-dim, #808080);
  }

  .qt-toggle-btn.is-on {
    color: var(--text-main, #f7f7f7);
  }

  .qt-toggle-btn.is-on .toggle-dot {
    background-color: var(--brand-primary, #ff69b4);
  }

  .hide-hint-toast {
    position: absolute;
    bottom: calc(100% + 8px);
    right: 0;
    width: 260px;
    padding: 7px 10px;
    font-family: var(--font-ui);
    font-size: var(--font-size-sm, 10px);
    color: var(--text-main, #f7f7f7);
    background-color: var(--bg-panel);
    border: none;
    border-radius: var(--radius-sm, 5px);
    box-shadow: 0 -4px 14px color-mix(in srgb, #000000 45%, transparent), 0 0 0 1px var(--border-subtle);
    z-index: 130;
  }

  @media (prefers-reduced-motion: reduce) {
    .market-sessions-pill,
    .seg-tab,
    .qt-layer-row,
    .qt-layer-fill,
    .qt-milestone-row,
    .session-progress-fill,
    .footer-action-btn {
      transition-duration: 0.01ms !important;
    }
  }
</style>
