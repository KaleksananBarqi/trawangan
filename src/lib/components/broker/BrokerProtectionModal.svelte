<script lang="ts">
  import { Shield, X, Check, Trash2 } from '@lucide/svelte';
  import {
    setMt5PositionProtection,
    clearMt5PositionProtection,
    localizeBrokerBridgeError,
    parseManualNumericInput,
    type BrokerPositionItem,
    type BrokerProtectionRule,
  } from '../../services/brokerBridgeService';
  import { brokerSessionStore } from '../../services/brokerSessionStore';
  import { tr } from '../../i18n';

  interface Props {
    position: BrokerPositionItem | null;
    existingRule?: BrokerProtectionRule | null;
    onClose: () => void;
    onLog?: (msg: string, level?: 'info' | 'success' | 'warn') => void;
  }

  let { position, existingRule = null, onClose, onLog }: Props = $props();

  let bepEnabled = $state(false);
  let bepMode = $state<'r' | 'price'>('r');
  let bepTriggerR = $state('1.0');
  let bepTriggerPrice = $state('');
  let bepOffsetPts = $state('2');

  let trailEnabled = $state(false);
  let trailDistPts = $state('300');
  let trailStepPts = $state('50');
  let trailActPts = $state('0');

  let partialEnabled = $state(false);
  let partialPrice = $state('');
  let partialPct = $state('50');
  let bepAfterPartial = $state(true);

  let isSaving = $state(false);
  let errorMsg = $state<string | null>(null);

  $effect(() => {
    if (position) {
      bepEnabled = existingRule?.bep_enabled ?? false;
      bepMode = existingRule && existingRule.bep_trigger_price > 0 ? 'price' : 'r';
      bepTriggerR = String(existingRule?.bep_trigger_r && existingRule.bep_trigger_r > 0 ? existingRule.bep_trigger_r : 1.0);
      bepTriggerPrice = existingRule?.bep_trigger_price ? String(existingRule.bep_trigger_price) : '';
      bepOffsetPts = String(existingRule?.bep_offset_pts ?? 2);

      trailEnabled = existingRule?.trail_enabled ?? false;
      trailDistPts = String(existingRule?.trail_dist_pts && existingRule.trail_dist_pts > 0 ? existingRule.trail_dist_pts : 300);
      trailStepPts = String(existingRule?.trail_step_pts && existingRule.trail_step_pts > 0 ? existingRule.trail_step_pts : 50);
      trailActPts = String(existingRule?.trail_act_pts ?? 0);

      partialEnabled = existingRule?.partial_enabled ?? false;
      partialPrice = existingRule?.partial_price ? String(existingRule.partial_price) : '';
      partialPct = String(existingRule?.partial_pct && existingRule.partial_pct > 0 ? existingRule.partial_pct : 50);
      bepAfterPartial = existingRule?.bep_after_partial ?? true;
      errorMsg = null;
    }
  });

  async function handleSave() {
    if (!position || isSaving) return;
    isSaving = true;
    errorMsg = null;
    try {
      const initRisk =
        position.stop_loss && position.stop_loss > 0
          ? Math.abs(position.entry_price - position.stop_loss)
          : 0;

      const resp = await setMt5PositionProtection({
        ticket: position.id,
        symbol: position.symbol,
        bep_enabled: bepEnabled,
        bep_trigger_r: bepMode === 'r' ? (parseManualNumericInput(bepTriggerR) ?? 1.0) : 0,
        bep_trigger_price: bepMode === 'price' ? (parseManualNumericInput(bepTriggerPrice) ?? 0) : 0,
        bep_offset_pts: parseManualNumericInput(bepOffsetPts) ?? 0,
        initial_risk_price: initRisk,
        trail_enabled: trailEnabled,
        trail_dist_pts: parseManualNumericInput(trailDistPts) ?? 0,
        trail_step_pts: parseManualNumericInput(trailStepPts) ?? 10,
        trail_act_pts: parseManualNumericInput(trailActPts) ?? 0,
        partial_enabled: partialEnabled,
        partial_price: parseManualNumericInput(partialPrice) ?? 0,
        partial_pct: parseManualNumericInput(partialPct) ?? 50,
        bep_after_partial: bepAfterPartial,
      });
      onLog?.(resp.message, 'success');
      await brokerSessionStore.refreshAccount(false);
      onClose();
    } catch (err) {
      errorMsg = localizeBrokerBridgeError(err);
    } finally {
      isSaving = false;
    }
  }

  async function handleClear() {
    if (!position || isSaving) return;
    isSaving = true;
    errorMsg = null;
    try {
      const resp = await clearMt5PositionProtection(position.id);
      onLog?.(resp.message, 'info');
      await brokerSessionStore.refreshAccount(false);
      onClose();
    } catch (err) {
      errorMsg = localizeBrokerBridgeError(err);
    } finally {
      isSaving = false;
    }
  }
</script>

{#if position}
  <div class="prot-backdrop" role="dialog" aria-modal="true" onclick={onClose}>
    <div class="prot-modal obsidian-panel" onclick={(e) => e.stopPropagation()}>
      <div class="prot-hdr">
        <div class="hdr-title">
          <Shield size={14} class="text-cyan" />
          <span>{$tr('Proteksi Posisi Native EA MT5', 'Proteksi Posisi Native EA MT5', 'Native MT5 EA Position Protection')}</span>
        </div>
        <button type="button" class="close-btn" onclick={onClose}><X size={14} /></button>
      </div>

      <div class="prot-body">
        <div class="pos-banner mono-nums">
          <strong>#{position.id} · {position.side} {position.size} {position.symbol}</strong>
          <span>Entry: {position.entry_price} · SL: {position.stop_loss ?? '--'}</span>
        </div>

        <p class="native-note">
          {$tr(
            'Otomasi mlaku langsung nang EA MT5 & kesimpen nang disk (MQL5/Files/trawangan_protections.csv), dadi tetep aman sanajan trawangan ditutup.',
            'Aturan ini berjalan langsung di dalam EA MT5 & tersimpan ke disk sehingga tetap aktif meski aplikasi trawangan ditutup atau MT5 di-restart.',
            'Rules run natively inside the MT5 EA and persist to disk so they stay active even if trawangan closes.'
          )}
        </p>

        <!-- Auto-BEP -->
        <div class="rule-card">
          <label class="rule-toggle">
            <input type="checkbox" bind:checked={bepEnabled} />
            <strong>Auto-BEP (Geser SL ke Entry + Offset)</strong>
          </label>
          {#if bepEnabled}
            <div class="rule-grid mono-nums">
              <label>
                <span>Pemicu</span>
                <select bind:value={bepMode} class="inp">
                  <option value="r">Target R-Multiple</option>
                  <option value="price">Target Harga</option>
                </select>
              </label>
              {#if bepMode === 'r'}
                <label>
                  <span>R-Multiple (mis. 1.0)</span>
                  <input type="number" step="0.1" class="inp" bind:value={bepTriggerR} />
                </label>
              {:else}
                <label>
                  <span>Harga Pemicu</span>
                  <input type="number" step="any" class="inp" bind:value={bepTriggerPrice} />
                </label>
              {/if}
              <label>
                <span>Offset (Points)</span>
                <input type="number" step="1" class="inp" bind:value={bepOffsetPts} />
              </label>
            </div>
          {/if}
        </div>

        <!-- Trailing Stop -->
        <div class="rule-card">
          <label class="rule-toggle">
            <input type="checkbox" bind:checked={trailEnabled} />
            <strong>Trailing Stop</strong>
          </label>
          {#if trailEnabled}
            <div class="rule-grid mono-nums">
              <label>
                <span>Jarak Trail (Points)</span>
                <input type="number" step="10" class="inp" bind:value={trailDistPts} />
              </label>
              <label>
                <span>Step Minimum (Points)</span>
                <input type="number" step="5" class="inp" bind:value={trailStepPts} />
              </label>
              <label>
                <span>Aktivasi (Points, 0=auto)</span>
                <input type="number" step="10" class="inp" bind:value={trailActPts} />
              </label>
            </div>
          {/if}
        </div>

        <!-- Auto Partial TP1 -->
        <div class="rule-card">
          <label class="rule-toggle">
            <input type="checkbox" bind:checked={partialEnabled} />
            <strong>Auto Partial TP (1 Level)</strong>
          </label>
          {#if partialEnabled}
            <div class="rule-grid mono-nums">
              <label>
                <span>Harga TP1</span>
                <input type="number" step="any" class="inp" bind:value={partialPrice} />
              </label>
              <label>
                <span>Tutup (% Lot)</span>
                <input type="number" min="10" max="90" step="5" class="inp" bind:value={partialPct} />
              </label>
              <label class="inline-chk">
                <input type="checkbox" bind:checked={bepAfterPartial} />
                <span>Auto-BEP setelah TP1</span>
              </label>
            </div>
          {/if}
        </div>

        {#if errorMsg}
          <div class="err-box mono-nums">{errorMsg}</div>
        {/if}
      </div>

      <div class="prot-ftr">
        {#if existingRule}
          <button type="button" class="btn-danger" disabled={isSaving} onclick={handleClear}>
            <Trash2 size={12} />
            <span>Hapus Proteksi</span>
          </button>
        {:else}
          <span></span>
        {/if}
        <div class="ftr-right">
          <button type="button" class="btn-cancel" onclick={onClose}>Batal</button>
          <button type="button" class="btn-save" disabled={isSaving} onclick={handleSave}>
            <Check size={12} />
            <span>{isSaving ? 'Menyimpan...' : 'Aktifkan ke EA MT5'}</span>
          </button>
        </div>
      </div>
    </div>
  </div>
{/if}

<style>
  .prot-backdrop {
    position: fixed;
    inset: 0;
    z-index: 1680;
    background: rgba(6, 8, 12, 0.78);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
  }

  .prot-modal {
    width: 460px;
    max-width: 95vw;
    background: var(--bg-surface);
    border-radius: 10px;
    box-shadow: 0 24px 64px rgba(0, 0, 0, 0.72);
    overflow: hidden;
  }

  .prot-hdr {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 11px 14px;
    background: var(--bg-panel);
  }

  .hdr-title {
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: 12px;
    font-weight: 800;
    color: var(--text-main);
  }

  .close-btn {
    border: none;
    background: var(--bg-elevated);
    color: var(--text-muted);
    padding: 5px;
    border-radius: 5px;
    cursor: pointer;
  }

  .prot-body {
    padding: 12px 14px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    max-height: 70vh;
    overflow-y: auto;
  }

  .pos-banner {
    display: flex;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 6px;
    padding: 7px 10px;
    border-radius: 6px;
    background: var(--bg-panel);
    font-size: 11px;
    color: var(--text-main);
  }

  .native-note {
    margin: 0;
    font-size: 10.5px;
    color: var(--text-muted);
    line-height: 1.45;
  }

  .rule-card {
    padding: 9px 10px;
    border-radius: 7px;
    background: var(--bg-panel);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .rule-toggle {
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: 11.5px;
    cursor: pointer;
  }

  .rule-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 7px;
  }

  .rule-grid label {
    display: flex;
    flex-direction: column;
    gap: 3px;
    font-size: 10px;
    color: var(--text-muted);
  }

  .rule-grid .inline-chk {
    flex-direction: row;
    align-items: center;
    gap: 5px;
    padding-top: 16px;
    color: var(--text-main);
  }

  .inp {
    width: 100%;
    padding: 5px 7px;
    border-radius: 5px;
    border: 1px solid rgba(255, 255, 255, 0.08);
    background: var(--bg-surface);
    color: var(--text-main);
    font-size: 11px;
  }

  .err-box {
    padding: 7px 9px;
    border-radius: 5px;
    background: color-mix(in srgb, var(--bear-color) 16%, transparent);
    color: var(--bear-color);
    font-size: 10.5px;
  }

  .prot-ftr {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 10px 14px;
    background: var(--bg-panel);
  }

  .ftr-right { display: flex; gap: 8px; }

  .btn-cancel, .btn-save, .btn-danger {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 6px 11px;
    border-radius: 6px;
    border: none;
    font-size: 11px;
    font-weight: 700;
    cursor: pointer;
  }
  .btn-cancel { background: var(--bg-elevated); color: var(--text-muted); }
  .btn-save { background: var(--brand-cyan); color: #080a0f; }
  .btn-danger { background: color-mix(in srgb, var(--bear-color) 18%, transparent); color: var(--bear-color); }
  .text-cyan { color: var(--brand-cyan); }
</style>
