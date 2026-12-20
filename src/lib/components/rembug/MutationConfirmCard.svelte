<script lang="ts">
  import { ShieldAlert, Play, X, Zap } from '@lucide/svelte';
  import type { PendingMutationBatch } from '../../services/aiChatService';
  import { tr } from '../../i18n';

  interface Props {
    batch: PendingMutationBatch;
    onResolve: (decision: {
      approvedIds: string[];
      approveThreadAutonomous: boolean;
      rejectedAll: boolean;
    }) => void;
  }

  let { batch, onResolve }: Props = $props();

  let checkedMap = $state<Record<string, boolean>>({});

  $effect(() => {
    const next: Record<string, boolean> = {};
    for (const action of batch.actions) {
      next[action.id] = true;
    }
    checkedMap = next;
  });

  const selectedCount = $derived(
    batch.actions.filter((a) => checkedMap[a.id] !== false).length
  );

  function summarizeArgs(args: Record<string, unknown>): string {
    try {
      const s = JSON.stringify(args || {});
      return s.length > 110 ? `${s.slice(0, 110)}...` : s;
    } catch {
      return '{}';
    }
  }

  function runSelected(escalate = false) {
    const approvedIds = batch.actions
      .filter((a) => checkedMap[a.id] !== false)
      .map((a) => a.id);
    onResolve({
      approvedIds,
      approveThreadAutonomous: escalate,
      rejectedAll: approvedIds.length === 0,
    });
  }

  function rejectAll() {
    onResolve({
      approvedIds: [],
      approveThreadAutonomous: false,
      rejectedAll: true,
    });
  }
</script>

<div class="confirm-card" role="region" aria-label="Konfirmasi Mutasi Rembug">
  <div class="card-head">
    <ShieldAlert size={13} class="warn-icon" />
    <span class="card-title">
      {$tr(
        `Konfirmasi ${batch.actions.length} aksi mutasi`,
        `Konfirmasi ${batch.actions.length} aksi mutasi`,
        `Confirm ${batch.actions.length} workspace mutations`
      )}
    </span>
  </div>

  <div class="action-list">
    {#each batch.actions as act (act.id)}
      <label class="action-item">
        <input
          type="checkbox"
          checked={checkedMap[act.id] !== false}
          onchange={(e) => {
            checkedMap = {
              ...checkedMap,
              [act.id]: (e.currentTarget as HTMLInputElement).checked,
            };
          }}
        />
        <span class="action-meta">
          <span class="action-name mono-nums">{act.name}</span>
          <span class="action-args mono-nums">{summarizeArgs(act.arguments)}</span>
        </span>
      </label>
    {/each}
  </div>

  <div class="card-actions">
    <button type="button" class="btn-pri" onclick={() => runSelected(false)} disabled={selectedCount === 0}>
      <Play size={11} />
      <span>{$tr(`Jalankan (${selectedCount})`, `Jalankan (${selectedCount})`, `Run (${selectedCount})`)}</span>
    </button>
    <button type="button" class="btn-sec" onclick={rejectAll}>
      <X size={11} />
      <span>{$tr('Tolak Kabeh', 'Tolak Semua', 'Reject All')}</span>
    </button>
    <button
      type="button"
      class="btn-auto"
      onclick={() => runSelected(true)}
      disabled={selectedCount === 0}
      title={$tr('Mung kanggo thread iki', 'Hanya untuk thread ini', 'For this thread only')}
    >
      <Zap size={11} />
      <span>{$tr('Otonom (Thread)', 'Otonom (Thread)', 'Auto (Thread)')}</span>
    </button>
  </div>
</div>

<style>
  .confirm-card {
    background: color-mix(in srgb, var(--brand-primary) 10%, var(--bg-elevated));
    box-shadow: inset 2.5px 0 0 var(--brand-primary);
    border-radius: var(--radius-md, 6px);
    padding: 9px 10px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .card-head {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 11.5px;
    font-weight: 700;
    color: var(--text-main);
  }

  :global(.warn-icon) {
    color: var(--brand-primary);
  }

  .action-list {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .action-item {
    display: flex;
    align-items: flex-start;
    gap: 7px;
    padding: 5px 6px;
    background: var(--bg-surface);
    border-radius: var(--radius-sm, 5px);
    cursor: pointer;
  }

  .action-meta {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .action-name {
    font-family: var(--font-code);
    font-size: 11px;
    font-weight: 600;
    color: var(--brand-cyan);
  }

  .action-args {
    font-family: var(--font-code);
    font-size: 10px;
    color: var(--text-muted);
    word-break: break-all;
  }

  .card-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }

  .btn-pri,
  .btn-sec,
  .btn-auto {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 5px 8px;
    border: none;
    border-radius: var(--radius-sm, 5px);
    font-size: 10.5px;
    font-weight: 700;
    cursor: pointer;
  }

  .btn-pri {
    background: var(--brand-primary);
    color: var(--on-brand-primary, #0f0f0f);
  }
  .btn-sec {
    background: var(--bg-surface);
    color: var(--text-main);
  }
  .btn-auto {
    background: color-mix(in srgb, var(--brand-cyan) 16%, var(--bg-surface));
    color: var(--brand-cyan);
  }
  .btn-pri:disabled,
  .btn-auto:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
</style>
