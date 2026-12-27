<script lang="ts">
  /**
   * Item definisi untuk bar sub-tab segmented tonal di dalam tab Settings.
   */
  export interface SettingsSubTabItem {
    id: string;
    label: string;
    count?: number;
    badge?: string;
  }

  interface Props {
    items: ReadonlyArray<SettingsSubTabItem>;
    activeId: string;
    ariaLabel?: string;
    onSelect: (id: string) => void;
  }

  let {
    items,
    activeId,
    ariaLabel = 'Sub-navigasi pengaturan',
    onSelect
  }: Props = $props();

  let tabButtons: Array<HTMLButtonElement | null> = [];

  function focusAndSelect(index: number) {
    if (items.length === 0) return;
    const normalized = (index + items.length) % items.length;
    const target = items[normalized];
    if (!target) return;
    onSelect(target.id);
    tabButtons[normalized]?.focus();
  }

  function handleKeydown(event: KeyboardEvent, index: number) {
    switch (event.key) {
      case 'ArrowRight':
        event.preventDefault();
        focusAndSelect(index + 1);
        break;
      case 'ArrowLeft':
        event.preventDefault();
        focusAndSelect(index - 1);
        break;
      case 'Home':
        event.preventDefault();
        focusAndSelect(0);
        break;
      case 'End':
        event.preventDefault();
        focusAndSelect(items.length - 1);
        break;
    }
  }
</script>

<div class="settings-subtabs" role="tablist" aria-label={ariaLabel}>
  {#each items as item, index (item.id)}
    {@const isActive = item.id === activeId}
    <button
      bind:this={tabButtons[index]}
      type="button"
      role="tab"
      class="settings-subtab-btn"
      class:active={isActive}
      aria-selected={isActive}
      tabindex={isActive ? 0 : -1}
      onclick={() => onSelect(item.id)}
      onkeydown={(event) => handleKeydown(event, index)}
    >
      <span class="settings-subtab-label">{item.label}</span>
      {#if typeof item.count === 'number'}
        <span class="settings-subtab-count mono-nums">{item.count}</span>
      {/if}
      {#if item.badge}
        <span class="settings-subtab-badge">{item.badge}</span>
      {/if}
    </button>
  {/each}
</div>

<style>
  .settings-subtabs {
    display: inline-flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 2px;
    max-width: 100%;
    padding: 3px;
    background-color: var(--bg-panel, #171717);
    border: none;
    border-radius: var(--radius-md, 6px);
  }

  .settings-subtab-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 6px 12px;
    background-color: transparent;
    color: var(--text-muted, #A3A3A3);
    border: none;
    border-radius: var(--radius-sm, 5px);
    font-family: var(--font-ui, sans-serif);
    font-size: var(--font-size-base, 11px);
    font-weight: 600;
    line-height: 1.25;
    cursor: pointer;
    white-space: nowrap;
    transition: background-color 0.14s ease, color 0.14s ease, box-shadow 0.14s ease;
  }

  .settings-subtab-btn:hover:not(.active) {
    background-color: var(--bg-hover, #262626);
    color: var(--text-main, #F7F7F7);
  }

  .settings-subtab-btn.active {
    background-color: var(--bg-elevated, #1E1E1E);
    color: var(--brand-primary, #FF69B4);
    box-shadow: inset 0 -2px 0 var(--brand-primary, #FF69B4);
  }

  .settings-subtab-btn:focus-visible {
    outline: 2px solid var(--border-focus, #FF69B4);
    outline-offset: -1px;
  }

  .settings-subtab-count {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 18px;
    height: 16px;
    padding: 0 5px;
    border-radius: 999px;
    background-color: var(--bg-container, #141414);
    color: var(--text-muted, #A3A3A3);
    font-family: var(--font-code, monospace);
    font-size: var(--font-size-xs, 9px);
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .settings-subtab-btn.active .settings-subtab-count {
    background-color: color-mix(in srgb, var(--brand-primary, #FF69B4) 16%, var(--bg-container, #141414));
    color: var(--brand-primary, #FF69B4);
  }

  .settings-subtab-badge {
    display: inline-flex;
    align-items: center;
    padding: 1px 5px;
    border-radius: 999px;
    background-color: color-mix(in srgb, var(--brand-primary, #FF69B4) 14%, var(--bg-container, #141414));
    color: var(--brand-primary, #FF69B4);
    font-size: var(--font-size-2xs, 8.5px);
    font-weight: 700;
    letter-spacing: 0.03em;
    text-transform: uppercase;
  }

  @media (prefers-reduced-motion: reduce) {
    .settings-subtab-btn {
      transition: none;
    }
  }
</style>
