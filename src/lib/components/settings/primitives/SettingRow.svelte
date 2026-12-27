<script lang="ts">
  import type { Snippet } from 'svelte';
  import { useSettingsHighlightContext } from './settingsHighlightContext';

  /**
   * Baris pengaturan blok tonal Neo-Quant tanpa border 1px (ADR-0029).
   * Otomatis memasang `data-setting-id` dan bereaksi terhadap pulse highlight pencarian.
   */
  interface Props {
    settingId?: string;
    label: string;
    description?: string;
    highlighted?: boolean;
    stacked?: boolean;
    disabled?: boolean;
    badge?: string;
    children?: Snippet;
    footer?: Snippet;
  }

  let {
    settingId,
    label,
    description,
    highlighted = false,
    stacked = false,
    disabled = false,
    badge,
    children,
    footer
  }: Props = $props();

  const getHighlightedId = useSettingsHighlightContext();
  const isHighlighted = $derived(
    highlighted || (Boolean(settingId) && getHighlightedId() === settingId)
  );
</script>

<div
  class="setting-row"
  class:is-stacked={stacked}
  class:is-disabled={disabled}
  class:is-highlighted={isHighlighted}
  data-setting-id={settingId || undefined}
  aria-disabled={disabled ? 'true' : undefined}
>
  <div class="setting-row-main">
    <div class="setting-row-copy">
      <div class="setting-row-label-wrap">
        <span class="setting-row-label">{label}</span>
        {#if badge}
          <span class="setting-row-badge">{badge}</span>
        {/if}
      </div>
      {#if description}
        <p class="setting-row-description">{description}</p>
      {/if}
    </div>

    {#if children}
      <div class="setting-row-control">
        {@render children()}
      </div>
    {/if}
  </div>

  {#if footer}
    <div class="setting-row-footer">
      {@render footer()}
    </div>
  {/if}
</div>

<style>
  .setting-row {
    display: flex;
    flex-direction: column;
    gap: 8px;
    background-color: var(--bg-panel, #171717);
    border: none;
    border-radius: var(--radius-md, 6px);
    padding: 11px 14px;
    min-width: 0;
    transition: background-color 0.14s ease, opacity 0.14s ease;
  }

  .setting-row:hover:not(.is-disabled) {
    background-color: var(--bg-elevated, #1E1E1E);
  }

  .setting-row.is-disabled {
    opacity: 0.52;
  }

  .setting-row-main {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    min-width: 0;
  }

  .setting-row.is-stacked .setting-row-main {
    flex-direction: column;
    align-items: stretch;
    gap: 10px;
  }

  .setting-row-copy {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    flex: 1;
  }

  .setting-row-label-wrap {
    display: flex;
    align-items: center;
    gap: 7px;
    flex-wrap: wrap;
  }

  .setting-row-label {
    font-family: var(--font-ui, sans-serif);
    font-size: var(--font-size-md, 12px);
    font-weight: 600;
    color: var(--text-main, #F7F7F7);
    line-height: 1.35;
  }

  .setting-row-badge {
    display: inline-flex;
    align-items: center;
    padding: 1px 6px;
    border-radius: 999px;
    background-color: var(--bg-container, #141414);
    color: var(--text-muted, #A3A3A3);
    font-size: var(--font-size-xs, 9px);
    font-weight: 700;
    letter-spacing: 0.03em;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .setting-row-description {
    margin: 0;
    font-size: var(--font-size-base, 11px);
    color: var(--text-muted, #A3A3A3);
    line-height: 1.45;
  }

  .setting-row-control {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    flex-shrink: 0;
    min-width: 0;
  }

  .setting-row.is-stacked .setting-row-control {
    justify-content: flex-start;
    flex-wrap: wrap;
  }

  .setting-row-footer {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding-top: 2px;
    min-width: 0;
  }

  @media (prefers-reduced-motion: reduce) {
    .setting-row {
      transition: none;
    }
  }
</style>
