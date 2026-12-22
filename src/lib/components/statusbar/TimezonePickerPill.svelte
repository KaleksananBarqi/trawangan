<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { Clock, ChevronUp, Check } from '@lucide/svelte';
  import {
    formatLocalClockTime,
    getTimezoneCatalog,
    getTimezoneMeta,
    isUtcTimezone,
    resolveSystemTimezone,
  } from '../../services/worldClockService';
  import { tooltip } from '../../services/tooltipService';
  import { uiClockService } from '../../services/uiClockService';
  import { tr } from '../../i18n';

  interface Props {
    now?: Date;
    selectedTimezone?: string;
    onSelectTimezone?: (tz: string) => void;
  }

  let {
    now,
    selectedTimezone = 'Asia/Jakarta',
    onSelectTimezone,
  }: Props = $props();

  let internalNow = $state(new Date());
  let unsubClock: (() => void) | null = null;
  let isOpen = $state(false);

  const effectiveNow = $derived(now ?? internalNow);
  const systemTz = resolveSystemTimezone();
  const activeTz = $derived(selectedTimezone || systemTz);

  const activeClock = $derived(formatLocalClockTime(effectiveNow, activeTz));
  const activeMeta = $derived(getTimezoneMeta(activeTz, effectiveNow));
  const localMeta = $derived(getTimezoneMeta(systemTz, effectiveNow));
  const catalog = $derived(getTimezoneCatalog(effectiveNow));

  const isLocalActive = $derived(activeTz === systemTz);
  const isUtcActive = $derived(isUtcTimezone(activeTz));

  // Tooltip statis terhadap detik agar perubahan jam 1Hz tidak memicu update action berulang
  const triggerTooltipLabel = $derived(
    `${activeMeta.city} (${activeMeta.offsetLabel} · ${activeMeta.tzCode}) · ${$tr('Klik gawe ganti zona jam', 'Klik untuk ubah zona waktu', 'Click to change timezone')}`
  );

  onMount(() => {
    if (!now) {
      unsubClock = uiClockService.subscribeSecond((nowMs) => {
        internalNow = new Date(nowMs);
      });
    }
  });

  onDestroy(() => {
    unsubClock?.();
  });

  function togglePopover() {
    isOpen = !isOpen;
  }

  function selectTimezone(tz: string) {
    onSelectTimezone?.(tz);
    isOpen = false;
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape' && isOpen) {
      isOpen = false;
    }
  }
</script>

<svelte:window onkeydown={handleKeydown} />

<div class="tz-picker-wrap">
  <button
    type="button"
    class="telemetry-pill world-clock-pill interactive mono-nums {isOpen ? 'open' : ''} {isUtcActive ? 'active-timezone' : ''}"
    aria-haspopup="dialog"
    aria-expanded={isOpen}
    use:tooltip={{
      label: triggerTooltipLabel,
      placement: 'top',
    }}
    onclick={togglePopover}
  >
    <span class="icon-dim"><Clock size={11} /></span>
    <span class="pill-text">{activeClock.time} {activeClock.tzLabel}</span>
    <span class="chevron-icon {isOpen ? 'rotated' : ''}" aria-hidden="true">
      <ChevronUp size={10} />
    </span>
  </button>

  {#if isOpen}
    <button
      type="button"
      class="popover-backdrop"
      aria-label={$tr('Tutup pilihan zona jam', 'Tutup pemilih zona waktu', 'Close timezone picker')}
      onclick={() => (isOpen = false)}
    ></button>

    <div
      class="timezone-popover"
      role="dialog"
      aria-label={$tr('Pilih Zona Jam', 'Pilih Zona Waktu', 'Select Timezone')}
    >
      <div class="popover-header">
        <span class="popover-title">TIMEZONE</span>
        <span class="active-offset-badge mono-nums">
          {activeMeta.offsetLabel} · {activeMeta.tzCode}
        </span>
      </div>

      <div class="quick-shortcuts">
        <button
          type="button"
          class="shortcut-btn {isLocalActive ? 'active' : ''}"
          onclick={() => selectTimezone(systemTz)}
        >
          <span class="shortcut-label">{$tr('Lokal', 'Lokal', 'Local')} ({localMeta.city})</span>
          <span class="shortcut-meta mono-nums">{localMeta.tzCode}</span>
        </button>

        <button
          type="button"
          class="shortcut-btn {isUtcActive ? 'active' : ''}"
          onclick={() => selectTimezone('UTC')}
        >
          <span class="shortcut-label">UTC</span>
          <span class="shortcut-meta mono-nums">UTC+0</span>
        </button>
      </div>

      <div
        class="timezone-list"
        role="listbox"
        aria-label={$tr('Daftar Zona Jam Trading', 'Daftar Zona Waktu Trading', 'Trading Timezone List')}
      >
        {#each catalog as item (item.timezone)}
          {@const isSelected = activeTz === item.timezone || (item.timezone === 'UTC' && isUtcActive)}
          <button
            type="button"
            role="option"
            aria-selected={isSelected}
            class="timezone-row {isSelected ? 'selected' : ''}"
            onclick={() => selectTimezone(item.timezone)}
          >
            <div class="row-left">
              <span class="row-check" aria-hidden="true">
                {#if isSelected}
                  <Check size={11} />
                {/if}
              </span>
              <span class="row-city">{item.city}</span>
              {#if item.timezone === systemTz}
                <span class="local-tag">{$tr('Lokal', 'Lokal', 'Local')}</span>
              {/if}
            </div>

            <div class="row-right mono-nums">
              <span class="row-offset">{item.offsetLabel} · {item.tzCode}</span>
              <span class="row-time">{item.currentTime}</span>
            </div>
          </button>
        {/each}
      </div>
    </div>
  {/if}
</div>

<style>
  .tz-picker-wrap {
    position: relative;
    display: inline-flex;
    align-items: center;
  }

  .world-clock-pill {
    background: transparent;
    border: none;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 20px;
    padding: 0 6px;
    border-radius: var(--radius-xs, 4px);
    font-size: 10px;
    font-family: var(--font-mono);
    color: var(--text-dim, #94a3b8);
    transition: background-color 0.15s ease, color 0.15s ease;
  }

  .world-clock-pill:hover,
  .world-clock-pill.open {
    color: var(--text-main, #f7f7f7);
    background-color: var(--bg-elevated, #1e1e1e);
  }

  .world-clock-pill.active-timezone {
    color: var(--brand-primary);
    background-color: color-mix(in srgb, var(--brand-primary) 12%, transparent);
    box-shadow: inset 2px 0 0 var(--brand-primary);
  }

  .icon-dim {
    display: inline-flex;
    align-items: center;
    opacity: 0.85;
  }

  .pill-text {
    white-space: nowrap;
  }

  .chevron-icon {
    display: inline-flex;
    align-items: center;
    opacity: 0.7;
    transition: transform 0.15s ease;
  }

  .chevron-icon.rotated {
    transform: rotate(180deg);
  }

  .popover-backdrop {
    position: fixed;
    inset: 0;
    background: transparent;
    border: none;
    cursor: default;
    z-index: 110;
  }

  /* Neo-Quant Level 2 Surface: separasi tonal tanpa border kotak bertumpuk */
  .timezone-popover {
    position: absolute;
    bottom: calc(100% + 8px);
    right: 0;
    width: 310px;
    background-color: var(--bg-panel, #171717);
    border: none;
    border-radius: var(--radius-lg, 8px);
    box-shadow: 0 -8px 24px rgba(0, 0, 0, 0.55), 0 0 0 1px var(--border-subtle, rgba(255, 255, 255, 0.08));
    z-index: 120;
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }

  .popover-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 8px 12px;
    background-color: var(--bg-elevated, #1e1e1e);
  }

  .popover-title {
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.06em;
    color: var(--text-main, #e2e8f0);
  }

  .active-offset-badge {
    font-size: 9.5px;
    color: var(--text-muted, #94a3b8);
  }

  .quick-shortcuts {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px;
    padding: 6px 8px;
    background-color: var(--bg-base, #121212);
  }

  .shortcut-btn {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 5px 8px;
    border-radius: var(--radius-sm, 5px);
    border: none;
    background-color: var(--bg-elevated, #1e1e1e);
    color: var(--text-muted, #cbd5e1);
    font-size: 10px;
    cursor: pointer;
    transition: background-color 0.12s ease, color 0.12s ease;
    min-width: 0;
  }

  .shortcut-btn:hover {
    background-color: var(--bg-hover, #262626);
    color: var(--text-main, #f7f7f7);
  }

  .shortcut-btn.active {
    background-color: color-mix(in srgb, var(--brand-primary) 14%, var(--bg-elevated, #1e1e1e));
    box-shadow: inset 2.5px 0 0 var(--brand-primary);
    color: var(--text-main, #f7f7f7);
  }

  .shortcut-label {
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .shortcut-meta {
    font-size: 9.5px;
    color: var(--text-dim, #94a3b8);
    flex-shrink: 0;
  }

  .timezone-list {
    display: flex;
    flex-direction: column;
    max-height: 280px;
    overflow-y: auto;
    padding: 6px;
    gap: 2px;
  }

  .timezone-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    width: 100%;
    padding: 5px 7px;
    border: none;
    border-radius: var(--radius-sm, 5px);
    background: transparent;
    cursor: pointer;
    text-align: left;
    transition: background-color 0.1s ease;
  }

  .timezone-row:hover {
    background-color: var(--bg-hover, rgba(148, 163, 184, 0.08));
  }

  .timezone-row.selected {
    background-color: color-mix(in srgb, var(--brand-primary) 12%, transparent);
    box-shadow: inset 2.5px 0 0 var(--brand-primary);
  }

  .row-left {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }

  .row-check {
    width: 12px;
    height: 12px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--brand-primary);
    flex-shrink: 0;
  }

  .row-city {
    font-size: 11px;
    font-weight: 500;
    color: var(--text-main, #e2e8f0);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .timezone-row.selected .row-city {
    font-weight: 600;
  }

  .local-tag {
    font-size: 9px;
    font-weight: 600;
    padding: 1px 4px;
    border-radius: 3px;
    background-color: var(--bg-elevated, rgba(148, 163, 184, 0.14));
    color: var(--text-muted, #94a3b8);
    flex-shrink: 0;
  }

  .row-right {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }

  .row-offset {
    font-size: 9.5px;
    color: var(--text-dim, #64748b);
  }

  .row-time {
    font-size: 10.5px;
    font-weight: 600;
    color: var(--text-muted, #cbd5e1);
    min-width: 34px;
    text-align: right;
  }
</style>
