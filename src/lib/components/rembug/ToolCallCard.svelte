<script lang="ts">
  import { Wrench, CheckCircle2, AlertCircle, Loader2 } from '@lucide/svelte';
  import type { ActiveToolCallItem } from '../../services/aiChatService';

  interface Props {
    item: ActiveToolCallItem;
  }

  let { item }: Props = $props();
  let expanded = $state(false);
  const argsText = $derived(JSON.stringify(item.arguments || {}));
</script>

<div class="tool-card" class:error={item.status === 'error'}>
  <button
    type="button"
    class="tool-head"
    onclick={() => (expanded = !expanded)}
    aria-expanded={expanded}
  >
    <span class="tool-left">
      {#if item.status === 'running'}
        <Loader2 size={12} class="spin" />
      {:else if item.status === 'ok'}
        <CheckCircle2 size={12} class="ok-icon" />
      {:else}
        <AlertCircle size={12} class="err-icon" />
      {/if}
      <Wrench size={11} />
      <span class="tool-name mono-nums">{item.name}</span>
    </span>
    <span class="tool-meta mono-nums">
      {#if item.durationMs !== undefined}
        {item.durationMs}ms
      {:else if item.summary}
        {item.summary}
      {/if}
    </span>
  </button>

  {#if expanded}
    <div class="tool-body mono-nums">
      <div class="tool-row">
        <span class="label">Args</span>
        <span class="val">{argsText}</span>
      </div>
      {#if item.summary}
        <div class="tool-row">
          <span class="label">Info</span>
          <span class="val">{item.summary}</span>
        </div>
      {/if}
    </div>
  {/if}
</div>

<style>
  .tool-card {
    background: var(--bg-surface);
    border-radius: var(--radius-sm, 5px);
    overflow: hidden;
    font-size: 11px;
  }

  .tool-card.error {
    box-shadow: inset 2px 0 0 var(--bear-color);
  }

  .tool-head {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 4px 8px;
    background: transparent;
    border: none;
    color: var(--text-muted);
    cursor: pointer;
    text-align: left;
  }
  .tool-head:hover {
    background: var(--bg-hover);
    color: var(--text-main);
  }
  .tool-head:focus-visible {
    outline: 1.5px solid var(--border-focus);
    outline-offset: -1px;
  }

  .tool-left {
    display: flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
  }

  .tool-name {
    color: var(--text-main);
    font-family: var(--font-code);
    font-size: 10.5px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .tool-meta {
    font-family: var(--font-code);
    font-size: 10px;
    color: var(--text-muted);
    flex-shrink: 0;
  }

  .tool-body {
    padding: 5px 8px 6px;
    display: flex;
    flex-direction: column;
    gap: 3px;
    font-family: var(--font-code);
    font-size: 10px;
    color: var(--text-muted);
    word-break: break-all;
  }

  .tool-row {
    display: flex;
    gap: 6px;
  }

  .label {
    color: var(--text-dim, var(--text-muted));
    min-width: 30px;
    flex-shrink: 0;
  }

  :global(.ok-icon) {
    color: var(--bull-color);
  }
  :global(.err-icon) {
    color: var(--bear-color);
  }
  :global(.spin) {
    animation: rembug-spin 1s linear infinite;
  }

  @keyframes rembug-spin {
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
  }

  @media (prefers-reduced-motion: reduce) {
    :global(.spin) {
      animation: none;
    }
  }
</style>
