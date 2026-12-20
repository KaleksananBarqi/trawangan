<script lang="ts">
  import { Copy, Check, RotateCcw } from '@lucide/svelte';
  import MarkdownView from './MarkdownView.svelte';
  import ThinkingBlock from './ThinkingBlock.svelte';
  import ToolCallCard from './ToolCallCard.svelte';
  import ActionablePlanCard from './ActionablePlanCard.svelte';
  import {
    computeCacheHitPercent,
    estimateTextTokensClient,
    formatTokenCount,
    parseStoredUsage,
    readRembugThumbnail,
    type ActiveToolCallItem,
  } from '../../services/aiChatService';
  import { tr } from '../../i18n';

  interface Props {
    role: 'user' | 'assistant' | 'tool';
    content: string;
    threadId?: string | null;
    attachmentsJson?: string | null;
    reasoning?: string | null;
    toolCalls?: ActiveToolCallItem[];
    usageJson?: string | null;
    personaName?: string;
    isStreaming?: boolean;
    isLastAssistant?: boolean;
    activeSymbol?: string;
    activeTimeframe?: string;
    onPreviewPlan?: (rawText: string) => void;
    onOpenPineDraft?: (code: string) => void;
    onRegenerate?: () => void;
  }

  let {
    role,
    content,
    threadId = null,
    attachmentsJson = null,
    reasoning = null,
    toolCalls = [],
    usageJson = null,
    personaName = 'Kresna',
    isStreaming = false,
    isLastAssistant = false,
    activeSymbol,
    activeTimeframe,
    onPreviewPlan,
    onOpenPineDraft,
    onRegenerate,
  }: Props = $props();

  let copiedMsg = $state(false);

  const usageMeta = $derived.by(() => {
    if (role !== 'assistant' || isStreaming) return null;
    const stored = parseStoredUsage(usageJson);
    if (stored) {
      return {
        promptTokens: stored.promptTokens,
        completionTokens: stored.completionTokens,
        cachePct: computeCacheHitPercent(stored.promptTokens, stored.cachedTokens),
        estimated: false,
      };
    }
    if (content.trim().length === 0) return null;
    return {
      promptTokens: 0,
      completionTokens: estimateTextTokensClient(content),
      cachePct: 0,
      estimated: true,
    };
  });

  async function handleCopyMessage() {
    if (!content.trim()) return;
    try {
      await navigator.clipboard.writeText(content);
      copiedMsg = true;
      setTimeout(() => (copiedMsg = false), 1400);
    } catch {
      // Abaikan bila clipboard ditolak
    }
  }

  let thumbUrls = $state<string[]>([]);

  $effect(() => {
    let cancelled = false;
    if (!attachmentsJson || !threadId) {
      thumbUrls = [];
      return;
    }
    try {
      const items = JSON.parse(attachmentsJson) as Array<{ thumbFile?: string | null }>;
      const files = items.map((i) => i.thumbFile).filter((f): f is string => Boolean(f));
      if (files.length === 0) {
        thumbUrls = [];
        return;
      }
      void Promise.all(
        files.map((f) => readRembugThumbnail(threadId, f).catch(() => null))
      ).then((urls) => {
        if (!cancelled) {
          thumbUrls = urls.filter((u): u is string => Boolean(u));
        }
      });
    } catch {
      thumbUrls = [];
    }
    return () => {
      cancelled = true;
    };
  });
</script>

<div class="msg-row" class:user={role === 'user'} class:assistant={role !== 'user'}>
  {#if role === 'user'}
    <div class="user-bubble">
      {#if thumbUrls.length > 0}
        <div class="user-thumbs">
          {#each thumbUrls as url, i (`th-${i}`)}
            <img src={url} alt={`Lampiran ${i + 1}`} />
          {/each}
        </div>
      {/if}
      {#if content}
        <div>{content}</div>
      {/if}
    </div>
  {:else}
    <div class="assistant-bubble">
      <div class="assistant-head">
        <span class="persona-label">{personaName}</span>
        {#if isStreaming}
          <span class="streaming-dot" aria-label="Streaming"></span>
        {/if}
      </div>

      {#if reasoning}
        <ThinkingBlock
          {reasoning}
          {isStreaming}
          hasAnswerText={content.trim().length > 0}
        />
      {/if}

      {#if toolCalls.length > 0}
        <div class="tool-list">
          {#each toolCalls as tc (tc.id)}
            <ToolCallCard item={tc} />
          {/each}
        </div>
      {/if}

      {#if content.trim().length > 0}
        <MarkdownView
          {content}
          {activeSymbol}
          {activeTimeframe}
          {onOpenPineDraft}
        />
        {#if !isStreaming}
          <ActionablePlanCard {content} {onPreviewPlan} />
        {/if}
      {:else if isStreaming && !reasoning && toolCalls.length === 0}
        <div class="waiting-line">...</div>
      {/if}

      {#if !isStreaming && (content.trim().length > 0 || usageMeta)}
        <div class="assistant-foot">
          <div class="usage-meta mono-nums">
            {#if usageMeta}
              {#if usageMeta.estimated}
                <span>~out {formatTokenCount(usageMeta.completionTokens)}</span>
              {:else}
                <span>in {formatTokenCount(usageMeta.promptTokens)} · out {formatTokenCount(usageMeta.completionTokens)}</span>
                {#if usageMeta.cachePct > 0}
                  <span class="cache-badge">cache {usageMeta.cachePct}%</span>
                {/if}
              {/if}
            {/if}
          </div>
          <div class="msg-actions">
            {#if content.trim().length > 0}
              <button
                type="button"
                class="micro-btn"
                onclick={handleCopyMessage}
                title={$tr('Salin pesan', 'Salin pesan', 'Copy message')}
                aria-label={$tr('Salin pesan', 'Salin pesan', 'Copy message')}
              >
                {#if copiedMsg}
                  <Check size={11} />
                {:else}
                  <Copy size={11} />
                {/if}
              </button>
            {/if}
            {#if isLastAssistant && onRegenerate}
              <button
                type="button"
                class="micro-btn"
                onclick={onRegenerate}
                title={$tr('Baleni jawaban iki nganggo model/persona aktif', 'Ulangi jawaban ini dengan model/persona aktif', 'Regenerate with active model/persona')}
                aria-label={$tr('Ulangi jawaban', 'Ulangi jawaban', 'Regenerate response')}
              >
                <RotateCcw size={11} />
              </button>
            {/if}
          </div>
        </div>
      {/if}
    </div>
  {/if}
</div>

<style>
  .msg-row {
    display: flex;
    width: 100%;
  }

  .msg-row.user {
    justify-content: flex-end;
  }

  .msg-row.assistant {
    justify-content: flex-start;
  }

  .user-bubble {
    max-width: 88%;
    background: color-mix(in srgb, var(--brand-primary) 16%, var(--bg-elevated));
    color: var(--text-main);
    padding: 8px 11px;
    border-radius: 10px 10px 2px 10px;
    font-size: 12.5px;
    line-height: 1.45;
    white-space: pre-wrap;
    word-break: break-word;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .user-thumbs {
    display: flex;
    gap: 5px;
    flex-wrap: wrap;
  }

  .user-thumbs img {
    width: 68px;
    height: 48px;
    object-fit: cover;
    border-radius: 5px;
    background: var(--bg-surface);
  }

  .assistant-bubble {
    width: 100%;
    background: var(--bg-elevated);
    padding: 8px 10px;
    border-radius: 4px 10px 10px 10px;
    box-shadow: inset 2.5px 0 0 var(--brand-cyan);
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .assistant-head {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 10.5px;
    font-weight: 700;
    color: var(--brand-cyan);
    letter-spacing: 0.02em;
  }

  .streaming-dot {
    width: 6px;
    height: 6px;
    border-radius: 999px;
    background: var(--brand-primary);
  }

  .tool-list {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin-bottom: 2px;
  }

  .waiting-line {
    color: var(--text-muted);
    font-size: 12px;
  }

  .assistant-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-top: 2px;
    padding-top: 3px;
  }

  .usage-meta {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 9.5px;
    color: var(--text-muted);
    opacity: 0.85;
  }

  .cache-badge {
    padding: 0 4px;
    border-radius: 3px;
    background: color-mix(in srgb, var(--bull-color) 16%, transparent);
    color: var(--bull-color);
    font-weight: 600;
  }

  .msg-actions {
    display: flex;
    align-items: center;
    gap: 2px;
    flex-shrink: 0;
  }

  .micro-btn {
    width: 20px;
    height: 20px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: none;
    border-radius: 4px;
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
  }
  .micro-btn:hover {
    background: var(--bg-surface);
    color: var(--text-main);
  }
  .micro-btn:focus-visible {
    outline: 1.5px solid var(--border-focus);
  }
</style>
