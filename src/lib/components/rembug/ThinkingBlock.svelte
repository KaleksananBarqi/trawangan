<script lang="ts">
  import { Brain, ChevronDown, ChevronRight } from '@lucide/svelte';
  import { tr } from '../../i18n';

  interface Props {
    reasoning: string;
    isStreaming?: boolean;
    hasAnswerText?: boolean;
  }

  let { reasoning, isStreaming = false, hasAnswerText = false }: Props = $props();

  let isOpen = $state(false);
  let userToggled = $state(false);

  // Terbuka otomatis saat model sedang berpikir, lalu terlipat otomatis begitu teks jawaban mengalir
  $effect(() => {
    if (userToggled) return;
    if (isStreaming && !hasAnswerText) {
      isOpen = true;
    } else if (hasAnswerText) {
      isOpen = false;
    }
  });

  function toggle() {
    userToggled = true;
    isOpen = !isOpen;
  }
</script>

{#if reasoning.trim().length > 0}
  <div class="thinking-wrap">
    <button type="button" class="thinking-toggle" onclick={toggle} aria-expanded={isOpen}>
      <span class="thinking-left">
        <Brain size={12} />
        <span>
          {#if isStreaming && !hasAnswerText}
            {$tr('Lagi mikir...', 'Sedang berpikir...', 'Thinking...')}
          {:else}
            {$tr('Ringkasan Nalar', 'Proses Nalar', 'Reasoning Trace')}
          {/if}
        </span>
      </span>
      {#if isOpen}
        <ChevronDown size={13} />
      {:else}
        <ChevronRight size={13} />
      {/if}
    </button>

    {#if isOpen}
      <div class="thinking-body mono-nums">{reasoning}</div>
    {/if}
  </div>
{/if}

<style>
  .thinking-wrap {
    background: var(--bg-surface);
    border-radius: var(--radius-sm, 5px);
    overflow: hidden;
    margin-bottom: 6px;
  }

  .thinking-toggle {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 5px 8px;
    background: transparent;
    border: none;
    color: var(--text-muted);
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
    transition: background-color 0.12s ease, color 0.12s ease;
  }

  .thinking-toggle:hover {
    background: var(--bg-hover);
    color: var(--text-main);
  }

  .thinking-toggle:focus-visible {
    outline: 1.5px solid var(--border-focus);
    outline-offset: -1px;
  }

  .thinking-left {
    display: flex;
    align-items: center;
    gap: 5px;
  }

  .thinking-body {
    padding: 6px 9px 8px;
    font-size: 11px;
    line-height: 1.45;
    color: var(--text-muted);
    white-space: pre-wrap;
    word-break: break-word;
    max-height: 180px;
    overflow-y: auto;
    box-shadow: inset 2px 0 0 var(--border-bright);
  }
</style>
