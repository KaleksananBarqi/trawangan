<script lang="ts">
  import { FileCheck2 } from '@lucide/svelte';
  import { parseTradingPlan, type ParsedTradingPlan } from '../../services/planParserService';
  import { tr } from '../../i18n';

  interface Props {
    content: string;
    onPreviewPlan?: (rawText: string) => void;
  }

  let { content, onPreviewPlan }: Props = $props();

  const detectedPlan = $derived.by<ParsedTradingPlan | null>(() => {
    if (!content || content.trim().length < 24) return null;
    try {
      const parsed = parseTradingPlan(content);
      const hasEntry = Boolean(parsed?.entry && parsed.entry > 0);
      const hasExit = Boolean(
        (parsed?.stopLoss && parsed.stopLoss > 0) ||
          (parsed?.targets && parsed.targets.length > 0)
      );
      return parsed && hasEntry && hasExit ? parsed : null;
    } catch {
      return null;
    }
  });
</script>

{#if detectedPlan && onPreviewPlan}
  <div class="plan-card">
    <div class="plan-meta">
      <span class="plan-bias mono-nums" class:bull={detectedPlan.bias === 'bullish'} class:bear={detectedPlan.bias === 'bearish'}>
        {detectedPlan.bias === 'bearish' ? 'SHORT' : 'LONG'}
      </span>
      <span class="plan-entry mono-nums">E: {detectedPlan.entry}</span>
      {#if detectedPlan.stopLoss}
        <span class="plan-sl mono-nums">SL: {detectedPlan.stopLoss}</span>
      {/if}
      {#if detectedPlan.targets?.length}
        <span class="plan-tp mono-nums">TP: {detectedPlan.targets.length}</span>
      {/if}
    </div>
    <button type="button" class="plan-btn" onclick={() => onPreviewPlan(content)}>
      <FileCheck2 size={12} />
      <span>{$tr('Pratinjau nang Tab Plan', 'Pratinjau di Tab Plan', 'Preview in Plan Tab')}</span>
    </button>
  </div>
{/if}

<style>
  .plan-card {
    margin-top: 4px;
    padding: 6px 8px;
    border-radius: var(--radius-sm, 5px);
    background: var(--bg-surface);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }

  .plan-meta {
    display: flex;
    align-items: center;
    gap: 6px;
    font-family: var(--font-code);
    font-size: 10.5px;
    color: var(--text-muted);
  }

  .plan-bias {
    font-weight: 700;
    padding: 1px 5px;
    border-radius: 3px;
    background: var(--bg-elevated);
  }
  .plan-bias.bull { color: var(--bull-color); }
  .plan-bias.bear { color: var(--bear-color); }

  .plan-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 4px 8px;
    border: none;
    border-radius: 4px;
    background: color-mix(in srgb, var(--brand-cyan) 16%, var(--bg-elevated));
    color: var(--brand-cyan);
    font-size: 10.5px;
    font-weight: 700;
    cursor: pointer;
  }
  .plan-btn:hover {
    background: color-mix(in srgb, var(--brand-cyan) 24%, var(--bg-elevated));
  }
</style>
