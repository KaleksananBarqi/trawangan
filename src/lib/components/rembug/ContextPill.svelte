<script lang="ts">
  import { Eye, EyeOff } from '@lucide/svelte';
  import { tr } from '../../i18n';

  interface Props {
    summary: string;
    enabled: boolean;
    onToggle: () => void;
  }

  let { summary, enabled, onToggle }: Props = $props();
</script>

{#if summary}
  <button
    type="button"
    class="context-pill"
    class:active={enabled}
    onclick={onToggle}
    aria-pressed={enabled}
    title={$tr(
      'Sertakna konteks chart aktif nang pesan iki',
      'Sertakan konteks chart aktif pada pesan ini',
      'Attach active chart context to this message'
    )}
  >
    {#if enabled}
      <Eye size={11} />
    {:else}
      <EyeOff size={11} />
    {/if}
    <span class="pill-text mono-nums">{summary}</span>
  </button>
{/if}

<style>
  .context-pill {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    max-width: 100%;
    padding: 3px 8px;
    border-radius: 999px;
    border: none;
    background: var(--bg-surface);
    color: var(--text-muted);
    font-size: 10.5px;
    cursor: pointer;
    transition: background-color 0.12s ease, color 0.12s ease;
  }

  .context-pill:hover {
    background: var(--bg-hover);
    color: var(--text-main);
  }

  .context-pill.active {
    background: color-mix(in srgb, var(--brand-cyan) 14%, var(--bg-elevated));
    color: var(--brand-cyan);
  }

  .context-pill:focus-visible {
    outline: 1.5px solid var(--border-focus);
    outline-offset: 1px;
  }

  .pill-text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--font-code);
  }
</style>
