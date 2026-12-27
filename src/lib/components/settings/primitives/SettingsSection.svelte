<script lang="ts">
  import { untrack, type Snippet } from 'svelte';
  import { ChevronDown } from '@lucide/svelte';
  import { useSettingsHighlightContext } from './settingsHighlightContext';

  /**
   * Primitif seksi pengaturan tonal Neo-Quant (ADR-0029).
   * Mendukung mode collapsible aksesibel dan deep-link highlight melalui `settingId`.
   */
  interface Props {
    title: string;
    subtitle?: string;
    collapsible?: boolean;
    defaultOpen?: boolean;
    badge?: string;
    settingId?: string;
    headerActions?: Snippet;
    children?: Snippet;
  }

  let {
    title,
    subtitle,
    collapsible = false,
    defaultOpen = true,
    badge,
    settingId,
    headerActions,
    children
  }: Props = $props();

  const getHighlightedId = useSettingsHighlightContext();
  const isHighlighted = $derived(Boolean(settingId) && getHighlightedId() === settingId);

  // Status lokal buka/tutup mengikuti nilai awal `defaultOpen` dan hanya berubah bila prop berganti.
  let isOpen = $state(untrack(() => defaultOpen));
  let prevDefaultOpen = untrack(() => defaultOpen);
  $effect(() => {
    if (defaultOpen !== prevDefaultOpen) {
      prevDefaultOpen = defaultOpen;
      isOpen = defaultOpen;
    }
  });

  const generatedId = $props.id();
  const contentId = $derived(`${generatedId}-content`);

  function toggleOpen() {
    isOpen = !isOpen;
  }
</script>

<section
  class="settings-section"
  class:is-collapsible={collapsible}
  class:is-open={!collapsible || isOpen}
  class:is-highlighted={isHighlighted}
  data-setting-id={settingId || undefined}
>
  {#if collapsible}
    <div class="settings-section-header-bar">
      <button
        type="button"
        class="settings-section-toggle"
        aria-expanded={isOpen}
        aria-controls={contentId}
        onclick={toggleOpen}
      >
        <div class="settings-section-heading">
          <div class="settings-section-title-row">
            <h3 class="settings-section-title">{title}</h3>
            {#if badge}
              <span class="settings-section-badge">{badge}</span>
            {/if}
          </div>
          {#if subtitle}
            <p class="settings-section-subtitle">{subtitle}</p>
          {/if}
        </div>
        <span class="settings-section-chevron" class:rotated={isOpen} aria-hidden="true">
          <ChevronDown size={15} strokeWidth={2} />
        </span>
      </button>

      {#if headerActions}
        <div class="settings-section-actions">
          {@render headerActions()}
        </div>
      {/if}
    </div>

    <div
      id={contentId}
      class="settings-section-collapse"
      class:open={isOpen}
      aria-hidden={!isOpen}
      inert={!isOpen}
    >
      <div class="settings-section-collapse-inner">
        <div class="settings-section-body">
          {@render children?.()}
        </div>
      </div>
    </div>
  {:else}
    <div class="settings-section-header">
      <div class="settings-section-heading">
        <div class="settings-section-title-row">
          <h3 class="settings-section-title">{title}</h3>
          {#if badge}
            <span class="settings-section-badge">{badge}</span>
          {/if}
        </div>
        {#if subtitle}
          <p class="settings-section-subtitle">{subtitle}</p>
        {/if}
      </div>

      {#if headerActions}
        <div class="settings-section-actions">
          {@render headerActions()}
        </div>
      {/if}
    </div>

    <div class="settings-section-body">
      {@render children?.()}
    </div>
  {/if}
</section>

<style>
  .settings-section {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }

  .settings-section-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    padding: 0 2px;
  }

  .settings-section-header-bar {
    display: flex;
    align-items: stretch;
    gap: 8px;
    background-color: var(--bg-panel, #171717);
    border-radius: var(--radius-md, 6px);
    padding: 4px 6px 4px 4px;
    transition: background-color 0.14s ease;
  }

  .settings-section-header-bar:hover {
    background-color: var(--bg-elevated, #1E1E1E);
  }

  .settings-section-toggle {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 7px 10px;
    background: transparent;
    border: none;
    border-radius: var(--radius-sm, 5px);
    color: inherit;
    text-align: left;
    cursor: pointer;
  }

  .settings-section-toggle:focus-visible {
    outline: 2px solid var(--border-focus, #FF69B4);
    outline-offset: -1px;
  }

  .settings-section-heading {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .settings-section-title-row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .settings-section-title {
    margin: 0;
    font-family: var(--font-ui, sans-serif);
    font-size: var(--font-size-md, 12px);
    font-weight: 700;
    letter-spacing: -0.01em;
    color: var(--text-main, #F7F7F7);
    line-height: 1.35;
  }

  .settings-section-badge {
    display: inline-flex;
    align-items: center;
    padding: 1px 7px;
    border-radius: 999px;
    background-color: color-mix(in srgb, var(--brand-primary, #FF69B4) 14%, var(--bg-container, #141414));
    color: var(--brand-primary, #FF69B4);
    font-size: var(--font-size-xs, 9px);
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .settings-section-subtitle {
    margin: 0;
    font-size: var(--font-size-base, 11px);
    color: var(--text-muted, #A3A3A3);
    line-height: 1.45;
  }

  .settings-section-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
    align-self: center;
  }

  .settings-section-chevron {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--text-muted, #A3A3A3);
    flex-shrink: 0;
    transition: transform 0.18s ease, color 0.14s ease;
  }

  .settings-section-chevron.rotated {
    transform: rotate(180deg);
    color: var(--text-main, #F7F7F7);
  }

  .settings-section-collapse {
    display: grid;
    grid-template-rows: 0fr;
    opacity: 0;
    visibility: hidden;
    transition: grid-template-rows 0.18s ease, opacity 0.16s ease, visibility 0.18s ease;
  }

  .settings-section-collapse.open {
    grid-template-rows: 1fr;
    opacity: 1;
    visibility: visible;
  }

  .settings-section-collapse-inner {
    overflow: hidden;
    min-height: 0;
  }

  .settings-section-body {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }

  /* Menjaga jarak bersih ketika section collapsible sedang tertutup */
  .settings-section.is-collapsible:not(.is-open) {
    gap: 0;
  }

  @media (prefers-reduced-motion: reduce) {
    .settings-section-header-bar,
    .settings-section-chevron,
    .settings-section-collapse {
      transition: none;
    }
  }
</style>
