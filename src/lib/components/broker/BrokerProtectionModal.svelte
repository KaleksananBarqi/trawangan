<script lang="ts">
  import { onDestroy, onMount, untrack } from 'svelte';
  import { Shield, X, Check, Trash2, AlertTriangle, BookOpen, RotateCcw } from '@lucide/svelte';
  import {
    setMt5PositionProtection,
    clearMt5PositionProtection,
    localizeBrokerBridgeError,
    parseManualNumericInput,
    isMt5EaOutdated,
    REQUIRED_MT5_EA_VERSION,
    type BrokerOpenOrderItem,
    type BrokerPositionItem,
    type BrokerProtectionRule,
  } from '../../services/brokerBridgeService';
  import {
    brokerSessionStore,
    type BrokerSessionState,
  } from '../../services/brokerSessionStore';
  import {
    computeProtectionPreview,
    validateProtectionRuleRMode,
  } from '../../services/brokerProtectionHelper';
  import type { BrokerDefaultProtectionPreset } from '../../types/market';
  import {
    DEFAULT_BROKER_PROTECTION_PRESET,
    resolveBrokerDefaultProtection,
  } from '../../constants/defaults';
  import { tooltip } from '../../services/tooltipService';
  import Mt5SetupTutorialModal from '../Mt5SetupTutorialModal.svelte';
  import { diagnosticLogger } from '../../services/diagnosticLogService';
  import { tr } from '../../i18n';

  interface Props {
    position?: BrokerPositionItem | null;
    pendingOrder?: BrokerOpenOrderItem | null;
    existingRule?: BrokerProtectionRule | null;
    eaVersion?: string | null;
    defaultPreset?: BrokerDefaultProtectionPreset;
    autoApplyDefault?: boolean;
    onOpenMt5Tutorial?: () => void;
    onClose: () => void;
    onLog?: (msg: string, level?: 'info' | 'success' | 'warn') => void;
  }

  let {
    position = null,
    pendingOrder = null,
    existingRule = null,
    eaVersion = null,
    defaultPreset,
    autoApplyDefault,
    onOpenMt5Tutorial,
    onClose,
    onLog,
  }: Props = $props();

  let sessionSnap = $state<BrokerSessionState>(brokerSessionStore.getSnapshot());
  let showInternalMt5Tutorial = $state(false);
  let publishedPreviewTicket: string | null = null;

  function clearOwnedPreview() {
    if (!publishedPreviewTicket) return;
    const ownedTicket = publishedPreviewTicket;
    publishedPreviewTicket = null;
    const current = brokerSessionStore.getSnapshot().activeProtectionPreview;
    if (current && current.ticket === ownedTicket) {
      brokerSessionStore.setActiveProtectionPreview(null);
    }
  }

  onMount(() => {
    const unsub = brokerSessionStore.subscribe((snap) => {
      sessionSnap = snap;
    });
    return () => {
      unsub();
      clearOwnedPreview();
    };
  });

  onDestroy(() => {
    clearOwnedPreview();
  });

  const resolvedPreset = $derived(
    resolveBrokerDefaultProtection(
      defaultPreset ?? sessionSnap.defaultProtection ?? DEFAULT_BROKER_PROTECTION_PRESET
    )
  );
  const effectiveAutoApply = $derived(
    autoApplyDefault !== undefined ? autoApplyDefault : sessionSnap.autoApplyProtection
  );

  const activeTarget = $derived.by(() => {
    if (position) {
      return {
        kind: 'position' as const,
        ticket: position.id,
        symbol: position.symbol,
        side: position.side,
        size: position.size,
        entryPrice: position.entry_price,
        stopLoss: position.stop_loss ?? null,
        subtitle: `Entry: ${position.entry_price} · SL: ${position.stop_loss ?? '--'}`,
      };
    }
    if (pendingOrder) {
      return {
        kind: 'pending' as const,
        ticket: pendingOrder.order_id,
        symbol: pendingOrder.symbol,
        side: pendingOrder.side,
        size: pendingOrder.quantity,
        entryPrice: pendingOrder.price,
        stopLoss: pendingOrder.stop_loss ?? null,
        subtitle: `${pendingOrder.order_type} @ ${pendingOrder.price} · SL: ${pendingOrder.stop_loss ?? '--'}`,
      };
    }
    return null;
  });

  let bepEnabled = $state(false);
  let bepMode = $state<'r' | 'price'>('r');
  let bepTriggerR = $state('1.0');
  let bepTriggerPrice = $state('');
  let bepOffsetPts = $state('2');

  let trailEnabled = $state(false);
  let trailDistMode = $state<'r' | 'pts'>('r');
  let trailDistR = $state('0.5');
  let trailDistPts = $state('300');
  let trailStepPts = $state('50');
  let trailActMode = $state<'r' | 'pts'>('r');
  let trailActR = $state('1.5');
  let trailActPts = $state('0');

  let partialEnabled = $state(false);
  let partialPrice = $state('');
  let partialPct = $state('50');
  let bepAfterPartial = $state(true);

  let isSaving = $state(false);
  let errorMsg = $state<string | null>(null);

  let lastInitTicket = '';

  function applyDefaultPresetToModal(forceEnable: boolean) {
    const p = resolvedPreset;
    bepEnabled = forceEnable ? p.bepEnabled : false;
    bepMode = p.bepMode === 'price' ? 'price' : 'r';
    bepTriggerR = String(p.bepTriggerR);
    bepTriggerPrice = '';
    bepOffsetPts = String(p.bepOffsetPts);

    trailEnabled = forceEnable ? p.trailEnabled : false;
    trailDistMode = p.trailDistMode;
    trailDistR = String(p.trailDistR);
    trailDistPts = String(p.trailDistPts);
    trailStepPts = String(p.trailStepPts);
    trailActMode = p.trailActMode;
    trailActR = String(p.trailActR);
    trailActPts = String(p.trailActPts);

    partialEnabled = forceEnable ? p.partialEnabled : false;
    partialPrice = '';
    partialPct = String(p.partialPct);
    bepAfterPartial = p.bepAfterPartial;
  }

  $effect(() => {
    const tId = activeTarget?.ticket ?? '';
    if (!activeTarget) {
      lastInitTicket = '';
      return;
    }
    if (tId !== lastInitTicket) {
      lastInitTicket = tId;
      diagnosticLogger.recordBreadcrumb('broker.protectionModal', `open ${activeTarget.kind}#${tId}`);
      if (existingRule) {
        bepEnabled = existingRule.bep_enabled;
        bepMode = existingRule.bep_trigger_price > 0 ? 'price' : 'r';
        bepTriggerR = String(
          existingRule.bep_trigger_r > 0 ? existingRule.bep_trigger_r : resolvedPreset.bepTriggerR
        );
        bepTriggerPrice =
          existingRule.bep_trigger_price > 0 ? String(existingRule.bep_trigger_price) : '';
        bepOffsetPts = String(existingRule.bep_offset_pts);

        trailEnabled = existingRule.trail_enabled;
        const hasExistingDistR = existingRule.trail_dist_r > 0;
        const hasExistingDistPts = existingRule.trail_dist_pts > 0;
        trailDistMode = hasExistingDistR || !hasExistingDistPts ? 'r' : 'pts';
        trailDistR = String(
          existingRule.trail_dist_r > 0 ? existingRule.trail_dist_r : resolvedPreset.trailDistR
        );
        trailDistPts = String(
          existingRule.trail_dist_pts > 0
            ? existingRule.trail_dist_pts
            : resolvedPreset.trailDistPts
        );
        trailStepPts = String(
          existingRule.trail_step_pts > 0
            ? existingRule.trail_step_pts
            : resolvedPreset.trailStepPts
        );
        const hasExistingActR = existingRule.trail_act_r > 0;
        const hasExistingActPts = existingRule.trail_act_pts > 0;
        trailActMode = hasExistingActR || !hasExistingActPts ? 'r' : 'pts';
        trailActR = String(
          existingRule.trail_act_r > 0 ? existingRule.trail_act_r : resolvedPreset.trailActR
        );
        trailActPts = String(existingRule.trail_act_pts);

        partialEnabled = existingRule.partial_enabled;
        partialPrice = existingRule.partial_price > 0 ? String(existingRule.partial_price) : '';
        partialPct = String(
          existingRule.partial_pct > 0 ? existingRule.partial_pct : resolvedPreset.partialPct
        );
        bepAfterPartial = existingRule.bep_after_partial;
      } else {
        applyDefaultPresetToModal(Boolean(effectiveAutoApply));
      }
      errorMsg = null;
    }
  });

  const eaOutdated = $derived(isMt5EaOutdated(eaVersion));

  const rValidation = $derived.by(() => {
    if (!activeTarget) return { valid: true, usesRMode: false };
    return validateProtectionRuleRMode({
      bepEnabled,
      bepMode,
      bepTriggerR: parseManualNumericInput(bepTriggerR),
      bepTriggerPrice: parseManualNumericInput(bepTriggerPrice),
      trailEnabled,
      trailDistMode,
      trailDistR: parseManualNumericInput(trailDistR),
      trailDistPts: parseManualNumericInput(trailDistPts),
      trailActMode,
      trailActR: parseManualNumericInput(trailActR),
      trailActPts: parseManualNumericInput(trailActPts),
      entryPrice: activeTarget.entryPrice,
      stopLoss: activeTarget.stopLoss,
    });
  });

  const livePreview = $derived.by(() => {
    if (!activeTarget) return null;
    const spec = sessionSnap.symbolSpecs[activeTarget.symbol];
    return computeProtectionPreview({
      side: activeTarget.side,
      entryPrice: activeTarget.entryPrice,
      stopLoss: activeTarget.stopLoss,
      point: spec?.point ?? null,
      digits: spec?.digits ?? 5,
      bepEnabled,
      bepMode,
      bepTriggerR: parseManualNumericInput(bepTriggerR),
      bepTriggerPrice: parseManualNumericInput(bepTriggerPrice),
      bepOffsetPts: parseManualNumericInput(bepOffsetPts),
      trailEnabled,
      trailDistMode,
      trailDistR: parseManualNumericInput(trailDistR),
      trailDistPts: parseManualNumericInput(trailDistPts),
      trailActMode,
      trailActR: parseManualNumericInput(trailActR),
      trailActPts: parseManualNumericInput(trailActPts),
    });
  });

  // Sinkronkan garis referensi trigger BEP & Trailing ke ChartTradingOverlay saat modal terbuka
  $effect(() => {
    const target = activeTarget;
    const isProtEnabled = bepEnabled || trailEnabled;
    const isValidR = rValidation.valid;
    const preview = livePreview;

    if (!target || !isProtEnabled || !isValidR || !preview) {
      untrack(() => {
        clearOwnedPreview();
      });
      return;
    }
    if (!preview.bepTriggerPrice && !preview.trailActPrice) {
      untrack(() => {
        clearOwnedPreview();
      });
      return;
    }
    untrack(() => {
      publishedPreviewTicket = target.ticket;
      brokerSessionStore.setActiveProtectionPreview({
        ticket: target.ticket,
        symbol: target.symbol,
        bepTriggerPrice: preview.bepTriggerPrice,
        trailActPrice: preview.trailActPrice,
      });
    });
  });

  function handleKeydown(e: KeyboardEvent) {
    if (!activeTarget || showInternalMt5Tutorial) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    }
  }

  function handleOpenEaTutorial() {
    if (onOpenMt5Tutorial) {
      onOpenMt5Tutorial();
    } else {
      showInternalMt5Tutorial = true;
    }
  }

  async function handleSave() {
    if (!activeTarget || isSaving) return;
    if (!rValidation.valid) {
      errorMsg = rValidation.reason ?? 'Stop Loss wajib diisi untuk mode R-Multiple.';
      return;
    }
    isSaving = true;
    errorMsg = null;
    try {
      const initRisk =
        activeTarget.stopLoss && activeTarget.stopLoss > 0
          ? Math.abs(activeTarget.entryPrice - activeTarget.stopLoss)
          : 0;

      const resp = await setMt5PositionProtection({
        ticket: activeTarget.ticket,
        symbol: activeTarget.symbol,
        bep_enabled: bepEnabled,
        bep_trigger_r: bepMode === 'r' ? (parseManualNumericInput(bepTriggerR) ?? 1.0) : 0,
        bep_trigger_price: bepMode === 'price' ? (parseManualNumericInput(bepTriggerPrice) ?? 0) : 0,
        bep_offset_pts: parseManualNumericInput(bepOffsetPts) ?? 0,
        initial_risk_price: initRisk,
        trail_enabled: trailEnabled,
        trail_dist_pts: trailDistMode === 'pts' ? (parseManualNumericInput(trailDistPts) ?? 0) : 0,
        trail_step_pts: parseManualNumericInput(trailStepPts) ?? 10,
        trail_act_pts: trailActMode === 'pts' ? (parseManualNumericInput(trailActPts) ?? 0) : 0,
        trail_dist_r: trailDistMode === 'r' ? (parseManualNumericInput(trailDistR) ?? 0.5) : 0,
        trail_act_r: trailActMode === 'r' ? (parseManualNumericInput(trailActR) ?? 0) : 0,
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
    if (!activeTarget || isSaving) return;
    isSaving = true;
    errorMsg = null;
    try {
      const resp = await clearMt5PositionProtection(activeTarget.ticket);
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

<svelte:window onkeydown={handleKeydown} />

{#if activeTarget}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div
    class="prot-backdrop"
    role="dialog"
    aria-modal="true"
    onpointerdown={(e) => e.stopPropagation()}
    onmousedown={(e) => e.stopPropagation()}
    onclick={onClose}
  >
    <div class="prot-modal obsidian-panel" onclick={(e) => e.stopPropagation()}>
      <div class="prot-hdr">
        <div class="hdr-title">
          <Shield size={14} class="text-cyan" />
          <span>
            {activeTarget.kind === 'pending'
              ? $tr('Pre-Setup Proteksi Pending (EA MT5)', 'Pre-Setup Proteksi Pending (EA MT5)', 'Pending Pre-Setup Protection (MT5 EA)')
              : $tr('Proteksi Posisi Native EA MT5', 'Proteksi Posisi Native EA MT5', 'Native MT5 EA Position Protection')}
          </span>
        </div>
        <div class="hdr-actions">
          <button
            type="button"
            class="preset-load-btn"
            use:tooltip={{ label: 'Terapkan nilai Default Pre-Setup ke form ini', placement: 'top' }}
            onclick={() => applyDefaultPresetToModal(true)}
          >
            <RotateCcw size={11} />
            <span>Muat Default</span>
          </button>
          <button
            type="button"
            class="close-btn"
            aria-label="Tutup"
            use:tooltip={{ label: 'Tutup', keys: ['Esc'], placement: 'left' }}
            onclick={onClose}
          >
            <X size={14} />
          </button>
        </div>
      </div>

      <div class="prot-body">
        <div class="pos-banner mono-nums">
          <div class="banner-left">
            {#if activeTarget.kind === 'pending'}
              <span class="armed-chip">ARMED</span>
            {/if}
            <strong>#{activeTarget.ticket} · {activeTarget.side} {activeTarget.size} {activeTarget.symbol}</strong>
          </div>
          <span>{activeTarget.subtitle}</span>
        </div>

        {#if eaOutdated}
          <div class="ea-warn-banner">
            <div class="ea-warn-left">
              <AlertTriangle size={13} />
              <span>
                EA MT5 terdeteksi versi {eaVersion || 'lama (< 2.12)'}. Update &amp; compile ulang EA ke <strong>v{REQUIRED_MT5_EA_VERSION}</strong> agar Pre-Setup Pending &amp; Trailing R bekerja.
              </span>
            </div>
            <button
              type="button"
              class="ea-upd-btn"
              use:tooltip={{ label: 'Buka panduan & salin kode EA v2.12 terbaru', placement: 'top' }}
              onclick={handleOpenEaTutorial}
            >
              <BookOpen size={11} />
              <span>Update EA</span>
            </button>
          </div>
        {/if}

        <p class="native-note">
          {activeTarget.kind === 'pending'
            ? $tr(
                'Aturan iki langsung ke-arm nang EA MT5 & kesimpen nang disk. Begitu pending order kejemput, EA ngitung ulang 1R aktual & langsung njaga BEP/Trailing sanajan trawangan ditutup.',
                'Aturan ini di-arm di EA MT5 & tersimpan ke disk. Begitu pending order kejemput, EA menghitung ulang 1R aktual dan langsung menjalankan BEP/Trailing meski trawangan ditutup.',
                'Armed natively in MT5 EA & saved to disk. Once filled, EA recalculates live 1R and manages BEP/Trailing even if trawangan closes.'
              )
            : $tr(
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
                  <input type="number" step="0.1" min="0.1" class="inp" bind:value={bepTriggerR} />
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

        <!-- Trailing Stop (Dukung Mode R & Points) -->
        <div class="rule-card">
          <label class="rule-toggle">
            <input type="checkbox" bind:checked={trailEnabled} />
            <strong>Trailing Stop (Mode R / Points)</strong>
          </label>
          {#if trailEnabled}
            <div class="trail-rows mono-nums">
              <div class="trail-row">
                <div class="field-hdr">
                  <span>Aktivasi Trailing</span>
                  <div class="unit-switch">
                    <button
                      type="button"
                      class="unit-btn {trailActMode === 'r' ? 'active' : ''}"
                      onclick={() => (trailActMode = 'r')}
                    >R</button>
                    <button
                      type="button"
                      class="unit-btn {trailActMode === 'pts' ? 'active' : ''}"
                      onclick={() => (trailActMode = 'pts')}
                    >pts</button>
                  </div>
                </div>
                {#if trailActMode === 'r'}
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    class="inp"
                    aria-label="Aktivasi Trailing (R-Multiple)"
                    placeholder="mis. 1.5 (0=auto)"
                    bind:value={trailActR}
                  />
                {:else}
                  <input
                    type="number"
                    step="10"
                    min="0"
                    class="inp"
                    aria-label="Aktivasi Trailing (Points)"
                    placeholder="0 = auto"
                    bind:value={trailActPts}
                  />
                {/if}
              </div>

              <div class="trail-row">
                <div class="field-hdr">
                  <span>Jarak Trail</span>
                  <div class="unit-switch">
                    <button
                      type="button"
                      class="unit-btn {trailDistMode === 'r' ? 'active' : ''}"
                      onclick={() => (trailDistMode = 'r')}
                    >R</button>
                    <button
                      type="button"
                      class="unit-btn {trailDistMode === 'pts' ? 'active' : ''}"
                      onclick={() => (trailDistMode = 'pts')}
                    >pts</button>
                  </div>
                </div>
                {#if trailDistMode === 'r'}
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    class="inp"
                    aria-label="Jarak Trailing (R-Multiple)"
                    placeholder="mis. 0.5"
                    bind:value={trailDistR}
                  />
                {:else}
                  <input
                    type="number"
                    step="10"
                    min="1"
                    class="inp"
                    aria-label="Jarak Trailing (Points)"
                    placeholder="300"
                    bind:value={trailDistPts}
                  />
                {/if}
              </div>

              <label class="trail-row">
                <span>Step Minimum (Points)</span>
                <input type="number" step="5" min="1" class="inp" bind:value={trailStepPts} />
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

        {#if livePreview && (bepEnabled || trailEnabled)}
          <div class="preview-strip mono-nums">
            {#if livePreview.oneR}
              <span>1R = {livePreview.oneR.toFixed(5)}</span>
            {/if}
            {#if bepEnabled && livePreview.bepTriggerPrice}
              <span>BEP Trigger @ <strong>{livePreview.bepTriggerPrice}</strong></span>
            {/if}
            {#if trailEnabled && livePreview.trailActPrice}
              <span>
                Trail Aktif @ <strong>{livePreview.trailActPrice}</strong>
                {livePreview.trailDistPtsApprox ? ` (jarak ≈${livePreview.trailDistPtsApprox}pt)` : ''}
              </span>
            {/if}
          </div>
        {/if}

        {#if !rValidation.valid}
          <div class="err-box mono-nums">{rValidation.reason}</div>
        {:else if errorMsg}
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
          <button
            type="button"
            class="btn-save"
            disabled={isSaving || !rValidation.valid}
            onclick={handleSave}
          >
            <Check size={12} />
            <span>
              {isSaving
                ? 'Menyimpan...'
                : activeTarget.kind === 'pending'
                  ? 'Aktifkan Pre-Setup (ARMED)'
                  : 'Aktifkan ke EA MT5'}
            </span>
          </button>
        </div>
      </div>
    </div>
  </div>
{/if}

{#if showInternalMt5Tutorial}
  <Mt5SetupTutorialModal
    isOpen={showInternalMt5Tutorial}
    onClose={() => (showInternalMt5Tutorial = false)}
  />
{/if}

<style>
  .prot-backdrop {
    pointer-events: auto;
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
    width: 490px;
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

  .hdr-actions {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .preset-load-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 4px 8px;
    border-radius: 5px;
    border: none;
    background: var(--bg-elevated);
    color: var(--brand-cyan);
    font-size: 10px;
    font-weight: 700;
    cursor: pointer;
  }
  .preset-load-btn:hover {
    background: var(--bg-hover);
  }

  .close-btn {
    border: none;
    background: var(--bg-elevated);
    color: var(--text-muted);
    padding: 5px;
    border-radius: 5px;
    cursor: pointer;
    display: inline-flex;
  }

  .prot-body {
    padding: 12px 14px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    max-height: 74vh;
    overflow-y: auto;
  }

  .pos-banner {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
    padding: 7px 10px;
    border-radius: 6px;
    background: var(--bg-panel);
    font-size: 11px;
    color: var(--text-main);
  }

  .banner-left {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .armed-chip {
    padding: 1px 6px;
    border-radius: 4px;
    background: color-mix(in srgb, var(--brand-cyan) 20%, transparent);
    color: var(--brand-cyan);
    font-size: 9.5px;
    font-weight: 800;
    letter-spacing: 0.04em;
  }

  .ea-warn-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 7px 9px;
    border-radius: 6px;
    background: color-mix(in srgb, var(--status-warn, #f59e0b) 14%, transparent);
    color: var(--status-warn, #f59e0b);
    font-size: 10.5px;
    line-height: 1.35;
  }

  .ea-warn-left {
    display: flex;
    align-items: flex-start;
    gap: 6px;
  }

  .ea-upd-btn {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 4px 8px;
    border-radius: 5px;
    border: 1px solid var(--status-warn, #f59e0b);
    background: var(--bg-elevated);
    color: var(--status-warn, #f59e0b);
    font-size: 10px;
    font-weight: 700;
    cursor: pointer;
  }
  .ea-upd-btn:hover {
    background: var(--bg-hover);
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

  .rule-grid,
  .trail-rows {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 7px;
  }

  .rule-grid label,
  .trail-row {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 10px;
    color: var(--text-muted);
  }

  .field-hdr {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 4px;
  }

  .unit-switch {
    display: inline-flex;
    background: var(--bg-surface);
    border-radius: 4px;
    padding: 1px;
    gap: 1px;
  }

  .unit-btn {
    border: none;
    background: transparent;
    color: var(--text-muted);
    font-size: 9px;
    font-weight: 700;
    padding: 1px 5px;
    border-radius: 3px;
    cursor: pointer;
  }

  .unit-btn.active {
    background: var(--brand-cyan);
    color: var(--on-brand-primary, #0f0f0f);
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
    border: 1px solid var(--border-hairline, rgba(255, 255, 255, 0.1));
    background: var(--bg-surface);
    color: var(--text-main);
    font-size: 11px;
  }

  .preview-strip {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    padding: 7px 9px;
    border-radius: 6px;
    background: color-mix(in srgb, var(--brand-cyan) 10%, transparent);
    color: var(--text-main);
    font-size: 10.5px;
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
  .btn-save { background: var(--brand-cyan); color: var(--on-brand-primary, #0f0f0f); }
  .btn-save:disabled { opacity: 0.45; cursor: not-allowed; }
  .btn-danger { background: color-mix(in srgb, var(--bear-color) 18%, transparent); color: var(--bear-color); }
  .text-cyan { color: var(--brand-cyan); }
</style>
