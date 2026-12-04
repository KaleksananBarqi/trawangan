<script lang="ts">
  import { Check, Trash2, X } from '@lucide/svelte';
  import type { BrokerId } from '../../types/market';
  import type { BrokerPartialTpSlItem, BrokerPositionItem } from '../../services/brokerBridgeService';
  import {
    calculateLevelMetrics,
    calculateRemainingPartialAllocation,
    resolvePartialPctFromVolume,
    resolvePartialVolumeFromPct,
    validatePartialAllocation,
    type ContractRiskSpec,
  } from '../../services/brokerRiskCalculator';

  export interface PartialPopoverDraft {
    pos: BrokerPositionItem;
    kind: 'TP' | 'SL';
    triggerPrice: number;
    yPos: number;
    editingLevel?: BrokerPartialTpSlItem | null;
  }

  interface Props {
    draft: PartialPopoverDraft;
    brokerId: BrokerId;
    existingLevels: BrokerPartialTpSlItem[];
    spec: ContractRiskSpec;
    isApplying: boolean;
    formatPrice: (price: number) => string;
    onSubmit: (payload: {
      pos: BrokerPositionItem;
      kind: 'TP' | 'SL';
      levelId: string | null;
      triggerPrice: number;
      quantity: number;
      percentage: number;
      bepAfterHit: boolean;
    }) => Promise<void>;
    onDelete?: (level: BrokerPartialTpSlItem) => Promise<void>;
    onClose: () => void;
  }

  let {
    draft,
    brokerId,
    existingLevels,
    spec,
    isApplying,
    formatPrice,
    onSubmit,
    onDelete,
    onClose,
  }: Props = $props();

  const allocInfo = $derived(
    calculateRemainingPartialAllocation({
      levels: existingLevels,
      positionId: draft.pos.id,
      kind: draft.kind,
      excludeLevelId: draft.editingLevel?.id ?? null,
    })
  );

  let pctInput = $state(50);
  let qtyInput = $state(0.01);
  let bepAfterHit = $state(false);
  let localError = $state<string | null>(null);
  let lastDraftKey = '';

  $effect(() => {
    const key = `${draft.pos.id}:${draft.kind}:${draft.editingLevel?.id ?? 'new'}:${draft.triggerPrice}`;
    if (key === lastDraftKey) return;
    lastDraftKey = key;
    localError = null;
    if (draft.editingLevel) {
      pctInput = draft.editingLevel.percentage;
      qtyInput = draft.editingLevel.quantity;
      bepAfterHit = Boolean(draft.editingLevel.bep_after_hit);
    } else {
      const defPct = allocInfo.defaultNextPct > 0 ? allocInfo.defaultNextPct : 50;
      pctInput = defPct;
      qtyInput = resolvePartialVolumeFromPct({
        positionSize: draft.pos.size,
        percentage: defPct,
        spec,
      });
      bepAfterHit = false;
    }
  });

  function applyPresetPct(pct: number) {
    const clamped = Math.min(allocInfo.remainingPct > 0 ? allocInfo.remainingPct : 100, pct);
    pctInput = clamped;
    qtyInput = resolvePartialVolumeFromPct({
      positionSize: draft.pos.size,
      percentage: clamped,
      spec,
    });
    localError = null;
  }

  function handlePctChange(val: number) {
    const safe = Number.isFinite(val) ? Math.max(0, Math.min(100, val)) : 0;
    pctInput = safe;
    qtyInput = resolvePartialVolumeFromPct({
      positionSize: draft.pos.size,
      percentage: safe,
      spec,
    });
    localError = null;
  }

  function handleQtyChange(val: number) {
    const safe = Number.isFinite(val) ? Math.max(0, Math.min(draft.pos.size, val)) : 0;
    qtyInput = safe;
    pctInput = resolvePartialPctFromVolume(draft.pos.size, safe);
    localError = null;
  }

  const metrics = $derived(
    calculateLevelMetrics({
      side: draft.pos.side,
      entryPrice: draft.pos.entry_price,
      levelPrice: draft.triggerPrice,
      quantity: qtyInput,
      referenceSlPrice: draft.pos.stop_loss,
      spec,
    })
  );

  async function handleConfirm() {
    const check = validatePartialAllocation({
      levels: existingLevels,
      positionId: draft.pos.id,
      kind: draft.kind,
      nextPercentage: pctInput,
      nextVolume: qtyInput,
      positionSize: draft.pos.size,
      editingLevelId: draft.editingLevel?.id ?? null,
    });
    if (!check.ok) {
      localError = check.error;
      return;
    }
    await onSubmit({
      pos: draft.pos,
      kind: draft.kind,
      levelId: draft.editingLevel?.id ?? null,
      triggerPrice: draft.triggerPrice,
      quantity: qtyInput,
      percentage: pctInput,
      bepAfterHit: brokerId === 'mt5' && draft.kind === 'TP' ? bepAfterHit : false,
    });
  }

  function handleKeyDown(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      void handleConfirm();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    }
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  class="partial-popover obsidian-panel mono-nums"
  role="dialog"
  aria-modal="false"
  aria-label={draft.editingLevel ? `Edit Partial ${draft.kind}` : `Pasang Partial ${draft.kind}`}
  style="top: {Math.max(46, draft.yPos - 28)}px;"
  onpointerdown={(e) => e.stopPropagation()}
  onmousedown={(e) => e.stopPropagation()}
  onkeydown={handleKeyDown}
>
  <div class="pp-hdr">
    <span class="pp-title {draft.kind === 'TP' ? 'bull' : 'bear'}">
      {draft.editingLevel ? `Edit Partial ${draft.kind}` : `Pasang Partial ${draft.kind}`}
      · {formatPrice(draft.triggerPrice)}
    </span>
    <span class="pp-rem">Sisa: {allocInfo.remainingPct}%</span>
    <button type="button" class="pp-icon-btn" aria-label="Tutup popover Partial" onclick={onClose} title="Tutup (Esc)">
      <X size={11} />
    </button>
  </div>

  <div class="pp-presets">
    {#each [25, 50, 75, 100] as p}
      <button
        type="button"
        class="pp-preset-btn {Math.abs(pctInput - p) < 0.2 ? 'active' : ''}"
        disabled={allocInfo.remainingPct > 0 && p > allocInfo.remainingPct + 0.05 && allocInfo.remainingPct < 99.9}
        onclick={() => applyPresetPct(p)}
      >
        {p}%
      </button>
    {/each}
  </div>

  <div class="pp-inputs">
    <label class="pp-field">
      <span>Porsi (%)</span>
      <input
        type="number"
        min="1"
        max="100"
        step="1"
        value={pctInput}
        oninput={(e) => handlePctChange(Number((e.target as HTMLInputElement).value))}
      />
    </label>
    <label class="pp-field">
      <span>Qty / Lot</span>
      <input
        type="number"
        min="0"
        max={draft.pos.size}
        step="any"
        value={qtyInput}
        oninput={(e) => handleQtyChange(Number((e.target as HTMLInputElement).value))}
      />
    </label>
  </div>

  <div class="pp-metrics">
    <span>Est. PnL:</span>
    <strong class={metrics.usdDelta >= 0 ? 'bull' : 'bear'}>
      {metrics.usdDelta >= 0 ? '+' : '-'}${Math.abs(metrics.usdDelta).toFixed(2)}
      {#if metrics.rMultiple !== null}
        ({metrics.rMultiple >= 0 ? '+' : ''}{metrics.rMultiple}R)
      {/if}
    </strong>
  </div>

  {#if brokerId === 'mt5' && draft.kind === 'TP'}
    <label class="pp-bep-chk">
      <input type="checkbox" bind:checked={bepAfterHit} />
      <span>Auto-BEP setelah kena</span>
    </label>
  {/if}

  {#if localError}
    <div class="pp-err">{localError}</div>
  {/if}

  <div class="pp-actions">
    {#if draft.editingLevel && onDelete}
      <button
        type="button"
        class="pp-btn-del"
        disabled={isApplying}
        onclick={() => draft.editingLevel && onDelete(draft.editingLevel)}
        title="Hapus level Partial ini"
      >
        <Trash2 size={11} />
        <span>Hapus</span>
      </button>
    {/if}
    <div class="pp-actions-right">
      <button type="button" class="pp-btn-cancel" disabled={isApplying} onclick={onClose}>
        Batal
      </button>
      <button type="button" class="pp-btn-ok" disabled={isApplying} onclick={handleConfirm}>
        <Check size={11} />
        <span>{isApplying ? '...' : draft.editingLevel ? 'Simpan' : 'Pasang'}</span>
      </button>
    </div>
  </div>
</div>

<style>
  .partial-popover {
    pointer-events: auto;
    position: absolute;
    left: 16px;
    z-index: 32;
    width: 256px;
    padding: 8px 10px;
    border-radius: var(--radius-lg, 8px);
    background: color-mix(in srgb, var(--bg-surface) 97%, transparent);
    border: 1px solid color-mix(in srgb, var(--brand-cyan) 55%, transparent);
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.55);
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: var(--font-size-base, 11px);
    color: var(--text-main);
  }

  .pp-hdr {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .pp-title {
    font-weight: 800;
    flex: 1;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .pp-title.bull, .bull { color: var(--bull-color); }
  .pp-title.bear, .bear { color: var(--bear-color); }
  .pp-rem {
    font-size: var(--font-size-xs, 9.5px);
    color: var(--text-muted);
  }
  .pp-icon-btn {
    border: none;
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
    padding: 2px;
    display: inline-flex;
  }
  .pp-icon-btn:hover { color: var(--text-main); }

  .pp-presets {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 4px;
  }
  .pp-preset-btn {
    border: none;
    border-radius: var(--radius-sm, 4px);
    background: var(--bg-panel);
    color: var(--text-muted);
    padding: 3px 0;
    font-size: var(--font-size-sm, 10px);
    font-weight: 700;
    cursor: pointer;
  }
  .pp-preset-btn:hover:not(:disabled) {
    background: var(--bg-elevated);
    color: var(--text-main);
  }
  .pp-preset-btn.active {
    background: color-mix(in srgb, var(--brand-cyan) 22%, transparent);
    color: var(--brand-cyan);
  }
  .pp-preset-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .pp-inputs {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px;
  }
  .pp-field {
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: var(--font-size-xs, 9.5px);
    color: var(--text-muted);
  }
  .pp-field input {
    width: 100%;
    padding: 3px 5px;
    border-radius: var(--radius-sm, 4px);
    border: 1px solid var(--border-hairline);
    background: var(--bg-panel);
    color: var(--text-main);
    font-size: var(--font-size-base, 11px);
    font-weight: 700;
    box-sizing: border-box;
  }

  .pp-metrics {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: var(--font-size-sm, 10px);
    color: var(--text-muted);
  }

  .pp-bep-chk {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: var(--font-size-sm, 10px);
    color: var(--text-main);
    cursor: pointer;
  }

  .pp-err {
    font-size: var(--font-size-xs, 9.5px);
    color: var(--bear-color);
    background: color-mix(in srgb, var(--bear-color) 12%, transparent);
    padding: 3px 6px;
    border-radius: var(--radius-sm, 4px);
  }

  .pp-actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    margin-top: 2px;
  }
  .pp-actions-right {
    display: flex;
    align-items: center;
    gap: 5px;
    margin-left: auto;
  }
  .pp-btn-ok,
  .pp-btn-cancel,
  .pp-btn-del {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    border: none;
    border-radius: var(--radius-sm, 4px);
    padding: 3px 8px;
    font-size: var(--font-size-sm, 10px);
    font-weight: 700;
    cursor: pointer;
  }
  .pp-btn-ok {
    background: var(--brand-cyan);
    color: var(--on-brand-primary, #080a0f);
  }
  .pp-btn-cancel {
    background: var(--bg-elevated);
    color: var(--text-muted);
  }
  .pp-btn-del {
    background: color-mix(in srgb, var(--bear-color) 18%, transparent);
    color: var(--bear-color);
  }
  .pp-btn-ok:disabled,
  .pp-btn-cancel:disabled,
  .pp-btn-del:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
</style>
