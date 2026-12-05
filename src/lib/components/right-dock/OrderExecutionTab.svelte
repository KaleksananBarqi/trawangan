<script lang="ts">
  import { onDestroy, onMount, untrack } from 'svelte';
  import {
    Zap,
    RefreshCw,
    ShieldAlert,
    Settings,
    BookOpen,
    X,
    Check,
    Trash2,
    SlidersHorizontal,
    Scissors,
    Shield,
    PanelBottom,
    Eye,
    EyeOff,
    AlertTriangle,
    BookmarkCheck,
  } from '@lucide/svelte';
  import type { BrokerDefaultProtectionPreset, BrokerId } from '../../types/market';
  import { resolveInstrumentIdentity } from '../../services/instrumentIdentity';
  import {
    DEFAULT_BROKER_PROTECTION_PRESET,
    resolveBrokerDefaultProtection,
  } from '../../constants/defaults';
  import {
    placeManualBrokerOrder,
    cancelManualBrokerOrder,
    closeManualBrokerPosition,
    modifyManualBrokerPosition,
    setMt5PositionProtection,
    localizeBrokerBridgeError,
    parseManualNumericInput,
    isMt5EaOutdated,
    REQUIRED_MT5_EA_VERSION,
    type BrokerOpenOrderItem,
    type BrokerPositionItem,
  } from '../../services/brokerBridgeService';
  import {
    brokerSessionStore,
    type BrokerSessionState,
  } from '../../services/brokerSessionStore';
  import {
    buildRiskSpecFromMt5Symbol,
    calculateManualOrderSize,
    type OrderSizingMode,
  } from '../../services/brokerRiskCalculator';
  import {
    computeProtectionPreview,
    formatProtectionSummaryBadge,
    validateProtectionRuleRMode,
  } from '../../services/brokerProtectionHelper';
  import { workspaceShellService } from '../../services/workspaceShellService';
  import { tooltip } from '../../services/tooltipService';
  import Mt5SetupTutorialModal from '../Mt5SetupTutorialModal.svelte';
  import BrokerProtectionModal from '../broker/BrokerProtectionModal.svelte';
  import { t, tr, trInstant } from '../../i18n';

  interface Props {
    activeSymbol: string;
    currentPrice?: number | null;
    activeBrokerId?: BrokerId;
    brokerInstantDrag?: boolean;
    brokerOneClickOrder?: boolean;
    brokerShowChartLines?: boolean;
    brokerFloatingQuickTrade?: boolean;
    brokerAutoApplyProtection?: boolean;
    brokerDefaultProtection?: BrokerDefaultProtectionPreset;
    onUpdateBrokerPrefs?: (patch: {
      brokerInstantDrag?: boolean;
      brokerOneClickOrder?: boolean;
      brokerShowChartLines?: boolean;
      brokerFloatingQuickTrade?: boolean;
      brokerAutoApplyProtection?: boolean;
      brokerDefaultProtection?: BrokerDefaultProtectionPreset;
    }) => void;
    onSelectBroker?: (brokerId: BrokerId) => void;
    onOpenBrokerSettings?: () => void;
    onLog?: (msg: string, level?: 'info' | 'success' | 'warn') => void;
  }

  let {
    activeSymbol,
    currentPrice = null,
    activeBrokerId = 'binance',
    brokerInstantDrag = false,
    brokerOneClickOrder = false,
    brokerShowChartLines = true,
    brokerFloatingQuickTrade = false,
    brokerAutoApplyProtection = false,
    brokerDefaultProtection,
    onUpdateBrokerPrefs,
    onSelectBroker,
    onOpenBrokerSettings,
    onLog,
  }: Props = $props();

  let session = $state<BrokerSessionState>(brokerSessionStore.getSnapshot());
  const verifiedBrokers = $derived(session.verifiedBrokers);
  const selectedBroker = $derived(session.selectedBroker);
  const summary = $derived(session.summary);
  const positions = $derived(session.positions);
  const openOrders = $derived(session.openOrders);
  const isLoadingState = $derived(session.isLoadingState);
  const stateError = $derived(session.stateError);

  $effect(() => {
    const targetBroker = activeBrokerId;
    if (!targetBroker) return;
    untrack(() => {
      if (brokerSessionStore.getSnapshot().selectedBroker !== targetBroker) {
        brokerSessionStore.selectBroker(targetBroker);
      }
    });
  });

  // State form order manual (100% input manual, terpisah dari Trade Plan - ADR-0031)
  let orderSymbol = $state('');
  let side = $state<'BUY' | 'SELL'>('BUY');
  let orderType = $state<'MARKET' | 'LIMIT' | 'STOP'>('LIMIT');
  let limitPrice = $state('');
  let sizingMode = $state<OrderSizingMode>('lot');
  let riskValueInput = $state('1.0');
  let quantity = $state('0.01');
  let leverage = $state('10');
  let stopLoss = $state('');
  let takeProfit = $state('');
  let showDraftOnChart = $state(true);

  // Konfigurasi Pre-Setup proteksi EA native untuk order MT5 (LIMIT / STOP / MARKET)
  const resolvedDefaultPreset = untrack(() =>
    resolveBrokerDefaultProtection(brokerDefaultProtection ?? DEFAULT_BROKER_PROTECTION_PRESET)
  );
  const initialAutoApply = untrack(() => Boolean(brokerAutoApplyProtection));
  let showNewOrderProtection = $state(false);
  let newBepEnabled = $state(initialAutoApply ? resolvedDefaultPreset.bepEnabled : false);
  let newBepTriggerR = $state(String(resolvedDefaultPreset.bepTriggerR));
  let newBepOffsetPts = $state(String(resolvedDefaultPreset.bepOffsetPts));
  let newTrailEnabled = $state(initialAutoApply ? resolvedDefaultPreset.trailEnabled : false);
  let newTrailDistMode = $state<'r' | 'pts'>(resolvedDefaultPreset.trailDistMode);
  let newTrailDistR = $state(String(resolvedDefaultPreset.trailDistR));
  let newTrailDistPts = $state(String(resolvedDefaultPreset.trailDistPts));
  let newTrailStepPts = $state(String(resolvedDefaultPreset.trailStepPts));
  let newTrailActMode = $state<'r' | 'pts'>(resolvedDefaultPreset.trailActMode);
  let newTrailActR = $state(String(resolvedDefaultPreset.trailActR));
  let newTrailActPts = $state(String(resolvedDefaultPreset.trailActPts));
  let newPartialEnabled = $state(initialAutoApply ? resolvedDefaultPreset.partialEnabled : false);
  let newPartialPrice = $state('');
  let newPartialPct = $state(String(resolvedDefaultPreset.partialPct));
  let newBepAfterPartial = $state(resolvedDefaultPreset.bepAfterPartial);
  let savedDefaultFlash = $state(false);

  // State tutup posisi, ubah SL/TP, dan proteksi per-posisi / per-pending order
  let closingPosId = $state<string | null>(null);
  let closeVolumeInput = $state('');
  let modifyingPosId = $state<string | null>(null);
  let modifySlInput = $state('');
  let modifyTpInput = $state('');
  let editingProtectionPos = $state<BrokerPositionItem | null>(null);
  let editingProtectionOrder = $state<BrokerOpenOrderItem | null>(null);
  let isMutatingPosition = $state(false);

  function buildPresetFromTicketForm(): BrokerDefaultProtectionPreset {
    return resolveBrokerDefaultProtection({
      bepEnabled: newBepEnabled,
      bepMode: 'r',
      bepTriggerR: parseManualNumericInput(newBepTriggerR) ?? 1.0,
      bepOffsetPts: parseManualNumericInput(newBepOffsetPts) ?? 2,
      trailEnabled: newTrailEnabled,
      trailDistMode: newTrailDistMode,
      trailDistR: parseManualNumericInput(newTrailDistR) ?? 0.5,
      trailDistPts: parseManualNumericInput(newTrailDistPts) ?? 300,
      trailStepPts: parseManualNumericInput(newTrailStepPts) ?? 50,
      trailActMode: newTrailActMode,
      trailActR: parseManualNumericInput(newTrailActR) ?? 1.5,
      trailActPts: parseManualNumericInput(newTrailActPts) ?? 0,
      partialEnabled: newPartialEnabled,
      partialPct: parseManualNumericInput(newPartialPct) ?? 50,
      bepAfterPartial: newBepAfterPartial,
    });
  }

  // Sinkronisasi reaktif ketika default pre-setup atau sakelar auto-apply diubah dari Settings
  let lastSyncedPresetSig = '';

  function applyProtectionPresetToTicket(preset: BrokerDefaultProtectionPreset, autoApply: boolean) {
    newBepEnabled = autoApply ? preset.bepEnabled : false;
    newBepTriggerR = String(preset.bepTriggerR);
    newBepOffsetPts = String(preset.bepOffsetPts);
    newTrailEnabled = autoApply ? preset.trailEnabled : false;
    newTrailDistMode = preset.trailDistMode;
    newTrailDistR = String(preset.trailDistR);
    newTrailDistPts = String(preset.trailDistPts);
    newTrailStepPts = String(preset.trailStepPts);
    newTrailActMode = preset.trailActMode;
    newTrailActR = String(preset.trailActR);
    newTrailActPts = String(preset.trailActPts);
    newPartialEnabled = autoApply ? preset.partialEnabled : false;
    newPartialPct = String(preset.partialPct);
    newBepAfterPartial = preset.bepAfterPartial;
  }

  $effect(() => {
    const preset = resolveBrokerDefaultProtection(
      brokerDefaultProtection ?? DEFAULT_BROKER_PROTECTION_PRESET
    );
    const autoApply = Boolean(brokerAutoApplyProtection);
    const sig = JSON.stringify({ autoApply, preset });
    if (!lastSyncedPresetSig) {
      lastSyncedPresetSig = sig;
      return;
    }
    if (sig !== lastSyncedPresetSig) {
      lastSyncedPresetSig = sig;
      untrack(() => {
        applyProtectionPresetToTicket(preset, autoApply);
      });
    }
  });

  function handleSaveCurrentAsDefault() {
    const preset = buildPresetFromTicketForm();
    lastSyncedPresetSig = JSON.stringify({
      autoApply: Boolean(brokerAutoApplyProtection),
      preset,
    });
    onUpdateBrokerPrefs?.({ brokerDefaultProtection: preset });
    savedDefaultFlash = true;
    onLog?.('Default Pre-Setup Proteksi MT5 tersimpan.', 'success');
    setTimeout(() => {
      savedDefaultFlash = false;
    }, 1500);
  }

  function handleToggleAutoApply(checked: boolean) {
    const preset = resolveBrokerDefaultProtection(
      brokerDefaultProtection ?? DEFAULT_BROKER_PROTECTION_PRESET
    );
    lastSyncedPresetSig = JSON.stringify({ autoApply: checked, preset });
    onUpdateBrokerPrefs?.({ brokerAutoApplyProtection: checked });
    if (checked) {
      applyProtectionPresetToTicket(preset, true);
    }
  }

  let showConfirmDialog = $state(false);
  let showMt5Tutorial = $state(false);
  let isSubmittingOrder = $state(false);
  let orderFeedback = $state<{ ok: boolean; text: string } | null>(null);
  let lastTrackedChartSymbol = '';

  const mt5Config = $derived(verifiedBrokers.find((b) => b.broker_id === 'mt5') || null);

  function extractOrderSymbol(sym: string): string {
    return resolveInstrumentIdentity(sym, { activeVenue: selectedBroker || undefined }).symbol;
  }

  $effect(() => {
    if (activeSymbol && activeSymbol !== lastTrackedChartSymbol) {
      lastTrackedChartSymbol = activeSymbol;
      orderSymbol = extractOrderSymbol(activeSymbol);
    }
  });

  const cleanOrderSym = $derived(String(orderSymbol ?? '').trim());
  const activeContractSpec = $derived(
    selectedBroker === 'mt5'
      ? buildRiskSpecFromMt5Symbol(session.symbolSpecs[cleanOrderSym])
      : null
  );
  const mt5TicketMarketStatus = $derived.by(() => {
    if (selectedBroker !== 'mt5') return null;
    void session.symbolSpecs;
    return brokerSessionStore.getMt5SymbolMarketStatus(cleanOrderSym);
  });
  const isTicketOrderBlocked = $derived(
    selectedBroker === 'mt5' && mt5TicketMarketStatus !== null && mt5TicketMarketStatus.state !== 'OPEN'
  );

  function getPosMarketStatus(sym: string) {
    if (selectedBroker !== 'mt5') return null;
    void session.symbolSpecs;
    return brokerSessionStore.getMt5SymbolMarketStatus(sym);
  }

  const effectiveEntryPrice = $derived.by(() => {
    if (orderType === 'MARKET') {
      const mt5Sym = session.symbolSpecs[cleanOrderSym];
      if (mt5Sym && mt5Sym.bid > 0 && mt5Sym.ask > 0) {
        return side === 'BUY' ? mt5Sym.ask : mt5Sym.bid;
      }
      return currentPrice ?? 0;
    }
    return parseManualNumericInput(limitPrice) ?? currentPrice ?? 0;
  });

  const riskCalc = $derived.by(() => {
    const sizingVal =
      sizingMode === 'lot'
        ? (parseManualNumericInput(quantity) ?? 0)
        : (parseManualNumericInput(riskValueInput) ?? 0);
    return calculateManualOrderSize({
      sizingMode,
      sizingValue: sizingVal,
      accountBalance: summary?.balance ?? 0,
      entryPrice: effectiveEntryPrice,
      stopLossPrice: parseManualNumericInput(stopLoss),
      takeProfitPrice: parseManualNumericInput(takeProfit),
      spec: activeContractSpec,
    });
  });

  const resolvedOrderQuantity = $derived(
    sizingMode === 'lot' ? (parseManualNumericInput(quantity) ?? 0) : riskCalc.quantity
  );

  const ticketRValidation = $derived.by(() => {
    if (selectedBroker !== 'mt5') return { valid: true, usesRMode: false };
    return validateProtectionRuleRMode({
      bepEnabled: newBepEnabled,
      bepMode: 'r',
      bepTriggerR: parseManualNumericInput(newBepTriggerR),
      trailEnabled: newTrailEnabled,
      trailDistMode: newTrailDistMode,
      trailDistR: parseManualNumericInput(newTrailDistR),
      trailDistPts: parseManualNumericInput(newTrailDistPts),
      trailActMode: newTrailActMode,
      trailActR: parseManualNumericInput(newTrailActR),
      trailActPts: parseManualNumericInput(newTrailActPts),
      entryPrice: effectiveEntryPrice,
      stopLoss: parseManualNumericInput(stopLoss),
    });
  });

  const ticketProtectionPreview = $derived.by(() => {
    if (selectedBroker !== 'mt5' || (!newBepEnabled && !newTrailEnabled)) return null;
    const spec = session.symbolSpecs[cleanOrderSym];
    return computeProtectionPreview({
      side,
      entryPrice: effectiveEntryPrice,
      stopLoss: parseManualNumericInput(stopLoss),
      point: spec?.point ?? null,
      digits: spec?.digits ?? 5,
      bepEnabled: newBepEnabled,
      bepMode: 'r',
      bepTriggerR: parseManualNumericInput(newBepTriggerR),
      bepOffsetPts: parseManualNumericInput(newBepOffsetPts),
      trailEnabled: newTrailEnabled,
      trailDistMode: newTrailDistMode,
      trailDistR: parseManualNumericInput(newTrailDistR),
      trailDistPts: parseManualNumericInput(newTrailDistPts),
      trailActMode: newTrailActMode,
      trailActR: parseManualNumericInput(newTrailActR),
      trailActPts: parseManualNumericInput(newTrailActPts),
    });
  });

  const ticketProtectionSummary = $derived(
    formatProtectionSummaryBadge({
      bepEnabled: newBepEnabled,
      bepMode: 'r',
      bepTriggerR: parseManualNumericInput(newBepTriggerR) ?? 1,
      trailEnabled: newTrailEnabled,
      trailDistMode: newTrailDistMode,
      trailDistR: parseManualNumericInput(newTrailDistR) ?? 0.5,
      trailDistPts: parseManualNumericInput(newTrailDistPts) ?? 300,
      trailActMode: newTrailActMode,
      trailActR: parseManualNumericInput(newTrailActR) ?? 0,
      trailActPts: parseManualNumericInput(newTrailActPts) ?? 0,
      partialEnabled: newPartialEnabled,
      partialPct: parseManualNumericInput(newPartialPct) ?? 50,
    })
  );

  const isMt5EaOld = $derived(
    selectedBroker === 'mt5' && Boolean(summary?.connected) && isMt5EaOutdated(summary?.ea_version)
  );

  // Sinkronisasi form ke garis preview putus-putus di chart
  $effect(() => {
    if (
      !showDraftOnChart ||
      verifiedBrokers.length === 0 ||
      !cleanOrderSym ||
      !Number.isFinite(effectiveEntryPrice) ||
      effectiveEntryPrice <= 0
    ) {
      untrack(() => brokerSessionStore.setDraftPreview(null));
      return;
    }
    const slNum = parseManualNumericInput(stopLoss);
    const tpNum = parseManualNumericInput(takeProfit);
    const normalizedSl =
      slNum !== undefined && Number.isFinite(slNum) && slNum > 0 ? slNum : undefined;
    const normalizedTp =
      tpNum !== undefined && Number.isFinite(tpNum) && tpNum > 0 ? tpNum : undefined;
    const isPendingType = orderType === 'LIMIT' || orderType === 'STOP';
    if (!isPendingType && !normalizedSl && !normalizedTp) {
      untrack(() => brokerSessionStore.setDraftPreview(null));
      return;
    }
    const safeQty = Number.isFinite(resolvedOrderQuantity) ? resolvedOrderQuantity : 0;
    const nextProtPrev =
      selectedBroker === 'mt5' && ticketProtectionPreview
        ? {
            bepTriggerPrice: ticketProtectionPreview.bepTriggerPrice,
            trailActPrice: ticketProtectionPreview.trailActPrice,
            summaryLabel: ticketProtectionSummary,
          }
        : null;
    const nextDraft = {
      brokerId: selectedBroker,
      symbol: cleanOrderSym,
      side,
      orderType,
      entryPrice: effectiveEntryPrice,
      stopLoss: normalizedSl,
      takeProfit: normalizedTp,
      quantity: safeQty,
      riskUsd: riskCalc.riskUsd,
      rrMultiple: riskCalc.rrMultiple,
      protectionPreview: nextProtPrev,
    };
    untrack(() => brokerSessionStore.setDraftPreview(nextDraft));
  });

  onMount(() => {
    orderSymbol = extractOrderSymbol(activeSymbol);
    const unsub = brokerSessionStore.subscribe((snap) => {
      session = snap;
    });
    // Sinkronisasi balik sinkron dari drag garis preview di chart ke input form tanpa race condition
    const unsubDrag = brokerSessionStore.onDraftDragged((patch) => {
      if (patch.entryPrice !== undefined && patch.entryPrice > 0) {
        if (orderType === 'MARKET') {
          orderType = 'LIMIT';
        }
        limitPrice = String(patch.entryPrice);
      }
      if (patch.stopLoss !== undefined && patch.stopLoss > 0) {
        stopLoss = String(patch.stopLoss);
      }
      if (patch.takeProfit !== undefined && patch.takeProfit > 0) {
        takeProfit = String(patch.takeProfit);
      }
    });
    const releasePoll = brokerSessionStore.acquirePolling();
    return () => {
      unsub();
      unsubDrag();
      releasePoll();
      brokerSessionStore.setDraftPreview(null);
    };
  });

  onDestroy(() => {
    brokerSessionStore.setDraftPreview(null);
  });

  function switchSizingMode(next: OrderSizingMode) {
    sizingMode = next;
    if (next === 'risk_pct' && (!parseManualNumericInput(riskValueInput) || riskValueInput === '50')) {
      riskValueInput = '1.0';
    } else if (next === 'risk_usd' && (!parseManualNumericInput(riskValueInput) || riskValueInput === '1.0')) {
      riskValueInput = '25';
    }
  }

  function handleFillCurrentMarketPrice() {
    if (currentPrice && currentPrice > 0) {
      limitPrice = String(currentPrice);
    }
  }

  function handlePrepareSubmit() {
    orderFeedback = null;
    const qtyNum = resolvedOrderQuantity;
    if (!cleanOrderSym || Number.isNaN(qtyNum) || qtyNum <= 0) {
      orderFeedback = {
        ok: false,
        text: sizingMode !== 'lot' && !(parseManualNumericInput(stopLoss) ?? 0)
          ? trInstant(
              'Lebokno Stop Loss disik ben Lot otomatis keitung!',
              'Isi Stop Loss terlebih dahulu agar Lot otomatis terhitung dari risiko.',
              'Enter Stop Loss first so Lot size calculates from risk.'
            )
          : trInstant(
              'Isien dhisik Simbol karo Quantity / Lot (> 0) secara manual, Rek!',
              'Isi Simbol dan Ukuran Quantity / Lot (> 0) secara manual.',
              'Enter Symbol and Quantity / Lot (> 0) manually.'
            )
      };
      return;
    }
    if (orderType === 'LIMIT' || orderType === 'STOP') {
      const pNum = parseManualNumericInput(limitPrice);
      if (pNum === undefined || pNum <= 0) {
        orderFeedback = {
          ok: false,
          text: trInstant(
            `Rega ${orderType} wajib diisi manual!`,
            `Harga ${orderType} wajib diisi manual.`,
            `${orderType} price is required.`
          )
        };
        return;
      }
    }
    if (selectedBroker === 'mt5' && !ticketRValidation.valid) {
      orderFeedback = {
        ok: false,
        text: ticketRValidation.reason || 'Stop Loss wajib diisi untuk mode R-Multiple pada Pre-Setup Proteksi.',
      };
      showNewOrderProtection = true;
      return;
    }
    if (brokerOneClickOrder) {
      void handleConfirmSendOrder();
    } else {
      showConfirmDialog = true;
    }
  }

  async function handleConfirmSendOrder() {
    if (isSubmittingOrder) return;
    isSubmittingOrder = true;
    orderFeedback = null;
    try {
      const qtyNum = resolvedOrderQuantity;
      const priceNum =
        orderType === 'LIMIT' || orderType === 'STOP'
          ? parseManualNumericInput(limitPrice)
          : undefined;
      const slParsed = parseManualNumericInput(stopLoss);
      const tpParsed = parseManualNumericInput(takeProfit);
      const levParsed = parseManualNumericInput(leverage);

      const resp = await placeManualBrokerOrder({
        broker_id: selectedBroker,
        symbol: cleanOrderSym,
        side,
        order_type: orderType,
        quantity: qtyNum,
        price: priceNum,
        stop_loss: slParsed !== undefined && slParsed > 0 ? slParsed : undefined,
        take_profit: tpParsed !== undefined && tpParsed > 0 ? tpParsed : undefined,
        leverage: levParsed !== undefined && levParsed > 0 ? Math.trunc(levParsed) : undefined
      });

      if (
        selectedBroker === 'mt5' &&
        resp.order_id &&
        (newBepEnabled || newTrailEnabled || newPartialEnabled)
      ) {
        const initRisk =
          slParsed && slParsed > 0 && effectiveEntryPrice > 0
            ? Math.abs(effectiveEntryPrice - slParsed)
            : 0;
        try {
          await setMt5PositionProtection({
            ticket: resp.order_id,
            symbol: cleanOrderSym,
            bep_enabled: newBepEnabled,
            bep_trigger_r: parseManualNumericInput(newBepTriggerR) ?? 1.0,
            bep_trigger_price: 0,
            bep_offset_pts: parseManualNumericInput(newBepOffsetPts) ?? 2,
            initial_risk_price: initRisk,
            trail_enabled: newTrailEnabled,
            trail_dist_pts:
              newTrailDistMode === 'pts' ? (parseManualNumericInput(newTrailDistPts) ?? 300) : 0,
            trail_step_pts: parseManualNumericInput(newTrailStepPts) ?? 50,
            trail_act_pts:
              newTrailActMode === 'pts' ? (parseManualNumericInput(newTrailActPts) ?? 0) : 0,
            trail_dist_r:
              newTrailDistMode === 'r' ? (parseManualNumericInput(newTrailDistR) ?? 0.5) : 0,
            trail_act_r:
              newTrailActMode === 'r' ? (parseManualNumericInput(newTrailActR) ?? 0) : 0,
            partial_enabled: newPartialEnabled,
            partial_price: parseManualNumericInput(newPartialPrice) ?? 0,
            partial_pct: parseManualNumericInput(newPartialPct) ?? 50,
            bep_after_partial: newBepAfterPartial,
          });
        } catch (protErr) {
          onLog?.(`Order masuk, tapi Pre-Setup proteksi EA gagal dipasang: ${localizeBrokerBridgeError(protErr)}`, 'warn');
        }
      }

      showConfirmDialog = false;
      orderFeedback = { ok: true, text: resp.message };
      onLog?.(resp.message, 'success');
      await brokerSessionStore.refreshAccount(false);
    } catch (err: any) {
      showConfirmDialog = false;
      const msg = localizeBrokerBridgeError(err);
      orderFeedback = { ok: false, text: msg };
      onLog?.(`Order gagal: ${msg}`, 'warn');
    } finally {
      isSubmittingOrder = false;
    }
  }

  async function handleCancelOrder(symbol: string, orderId: string) {
    try {
      const msg = await cancelManualBrokerOrder(selectedBroker, symbol, orderId);
      orderFeedback = { ok: true, text: msg };
      onLog?.(msg, 'info');
      await brokerSessionStore.refreshAccount(false);
    } catch (err: any) {
      orderFeedback = { ok: false, text: localizeBrokerBridgeError(err) };
    }
  }

  function openClosePanel(pos: BrokerPositionItem) {
    modifyingPosId = null;
    if (closingPosId === pos.id) {
      closingPosId = null;
      return;
    }
    closingPosId = pos.id;
    closeVolumeInput = String(pos.size);
  }

  function applyCloseFraction(pos: BrokerPositionItem, pct: 25 | 50 | 100) {
    if (pct === 100) {
      closeVolumeInput = String(pos.size);
      return;
    }
    const raw = (pos.size * pct) / 100;
    const rounded = Math.max(0.0001, Math.round(raw * 10000) / 10000);
    closeVolumeInput = String(rounded);
  }

  async function handleExecuteClosePosition(pos: BrokerPositionItem) {
    if (isMutatingPosition) return;
    isMutatingPosition = true;
    orderFeedback = null;
    try {
      const parsedVol = parseManualNumericInput(closeVolumeInput);
      const isFull =
        parsedVol === undefined || parsedVol <= 0 || parsedVol >= pos.size - 1e-8;
      const targetVol = isFull
        ? selectedBroker === 'mt5'
          ? undefined
          : pos.size
        : parsedVol;

      const resp = await closeManualBrokerPosition(
        selectedBroker,
        pos.symbol,
        pos.id,
        pos.side,
        targetVol
      );
      closingPosId = null;
      orderFeedback = { ok: true, text: resp.message };
      onLog?.(resp.message, 'success');
      await brokerSessionStore.refreshAccount(false);
    } catch (err: any) {
      const msg = localizeBrokerBridgeError(err);
      orderFeedback = { ok: false, text: msg };
      onLog?.(`Close posisi gagal: ${msg}`, 'warn');
    } finally {
      isMutatingPosition = false;
    }
  }

  function openModifyPanel(pos: BrokerPositionItem) {
    closingPosId = null;
    if (modifyingPosId === pos.id) {
      modifyingPosId = null;
      return;
    }
    modifyingPosId = pos.id;
    modifySlInput = pos.stop_loss && pos.stop_loss > 0 ? String(pos.stop_loss) : '';
    modifyTpInput = pos.take_profit && pos.take_profit > 0 ? String(pos.take_profit) : '';
  }

  async function handleExecuteModifySlTp(pos: BrokerPositionItem) {
    if (isMutatingPosition) return;
    isMutatingPosition = true;
    orderFeedback = null;
    try {
      const slNum = parseManualNumericInput(modifySlInput) ?? 0;
      const tpNum = parseManualNumericInput(modifyTpInput) ?? 0;
      const resp = await modifyManualBrokerPosition(
        selectedBroker,
        pos.symbol,
        pos.id,
        slNum,
        tpNum
      );
      modifyingPosId = null;
      orderFeedback = { ok: true, text: resp.message };
      onLog?.(resp.message, 'success');
      await brokerSessionStore.refreshAccount(false);
    } catch (err: any) {
      const msg = localizeBrokerBridgeError(err);
      orderFeedback = { ok: false, text: msg };
      onLog?.(`Modify SL/TP gagal: ${msg}`, 'warn');
    } finally {
      isMutatingPosition = false;
    }
  }
</script>

<div class="order-execution-tab custom-scroll">
  <div class="tab-top-bar">
    <div class="title-wrap">
      <Zap size={13} class="text-cyan" />
      <span class="tab-title">{$t('broker.orderTabTitle')}</span>
    </div>
    <div class="top-actions">
      <button
        type="button"
        class="icon-btn"
        aria-label="Bottom Trading Drawer"
        use:tooltip={{ label: $tr('Buka Bottom Trading Drawer', 'Buka Bottom Trading Drawer', 'Toggle Bottom Trading Drawer'), commandId: 'toggle-bottom-trading-drawer', placement: 'bottom' }}
        onclick={() => workspaceShellService.toggleBottomTradingDrawer()}
      >
        <PanelBottom size={12} />
      </button>
      <button
        type="button"
        class="icon-btn"
        aria-label={brokerShowChartLines ? 'Sembunyikan garis chart' : 'Tampilkan garis chart'}
        use:tooltip={{ label: brokerShowChartLines ? 'Sembunyikan garis trading chart' : 'Tampilkan garis trading chart', commandId: 'toggle-broker-chart-lines', placement: 'bottom' }}
        onclick={() => onUpdateBrokerPrefs?.({ brokerShowChartLines: !brokerShowChartLines })}
      >
        {#if brokerShowChartLines}<Eye size={12} />{:else}<EyeOff size={12} />{/if}
      </button>
      <button
        type="button"
        class="icon-btn"
        aria-label="Tutorial Setup MT5"
        use:tooltip={{ label: $tr('Panduan MT5', 'Tutorial Setup MT5', 'MT5 Setup Guide'), placement: 'bottom' }}
        onclick={() => (showMt5Tutorial = true)}
      >
        <BookOpen size={12} />
      </button>
      <button
        type="button"
        class="icon-btn"
        aria-label="Refresh Saldo & Posisi"
        use:tooltip={{ label: $tr('Segarno Saldo & Posisi', 'Refresh Saldo & Posisi', 'Refresh Balance & Positions'), placement: 'bottom' }}
        onclick={() => brokerSessionStore.refreshAccount(false)}
      >
        <RefreshCw size={12} class={isLoadingState ? 'spin' : ''} />
      </button>
      <button
        type="button"
        class="icon-btn"
        aria-label="Pengaturan Broker"
        use:tooltip={{ label: $tr('Bukak Setelan Broker', 'Buka Pengaturan Broker', 'Open Broker Settings'), commandId: 'open-broker-settings', placement: 'bottom' }}
        onclick={() => onOpenBrokerSettings?.()}
      >
        <Settings size={12} />
      </button>
    </div>
  </div>

  <!-- Pemberitahuan pemisahan dari Trade Plan -->
  <div class="decoupled-banner">
    <ShieldAlert size={12} />
    <span>{$t('broker.planSeparatedNotice')}</span>
  </div>

  {#if verifiedBrokers.length === 0}
    <div class="empty-broker-box">
      <p>{$tr('Durung ono akun broker sing wis diverifikasi, Rek.', 'Belum ada akun broker yang terverifikasi.', 'No verified broker accounts yet.')}</p>
      <div class="empty-actions">
        <button type="button" class="btn-setup" onclick={() => onOpenBrokerSettings?.()}>
          <Settings size={13} />
          <span>{$tr('Setup Kunci API Broker', 'Setup Kredensial Broker', 'Setup Broker Credentials')}</span>
        </button>
        <button type="button" class="btn-tutorial-link" onclick={() => (showMt5Tutorial = true)}>
          <BookOpen size={12} />
          <span>{$tr('Tutorial Setup MT5', 'Panduan Setup MT5', 'MT5 Setup Guide')}</span>
        </button>
      </div>
    </div>
  {:else}
    <!-- Pemilih Broker Aktif -->
    <div class="broker-selector-row">
      {#each verifiedBrokers as b (b.broker_id)}
        <button
          type="button"
          class="broker-chip {selectedBroker === b.broker_id ? 'active' : ''}"
          onclick={() => {
            brokerSessionStore.selectBroker(b.broker_id);
            onSelectBroker?.(b.broker_id);
          }}
        >
          {b.broker_id.toUpperCase()}
        </button>
      {/each}
    </div>

    <!-- Ringkasan Saldo Akun -->
    {#if summary}
      <div class="account-summary-grid mono-nums">
        <div class="metric-box">
          <span class="m-lbl">Balance</span>
          <span class="m-val">{summary.balance.toFixed(2)} {summary.currency}</span>
        </div>
        <div class="metric-box">
          <span class="m-lbl">Equity</span>
          <span class="m-val">{summary.equity.toFixed(2)} {summary.currency}</span>
        </div>
        <div class="metric-box full">
          <div class="summary-status-row">
            <span class="m-lbl">Free Margin · {summary.server_info}</span>
            <span class="conn-pill {summary.connected ? 'live' : 'stale'}">
              {summary.connected ? 'LIVE' : 'STALE / OFFLINE'}
            </span>
          </div>
          <span class="m-val text-cyan">{summary.available_margin.toFixed(2)} {summary.currency}</span>
        </div>
      </div>
      {#if !summary.connected && selectedBroker === 'mt5'}
        <div class="feedback err">
          <span>{$tr('Heartbeat EA MT5 mandek > 10 detik. Cek terminal MT5 & Algo Trading!', 'Heartbeat EA MT5 terputus > 10 detik. Periksa terminal MT5 & tombol Algo Trading!', 'MT5 EA heartbeat stale > 10s. Check MT5 terminal & Algo Trading!')}</span>
          <button type="button" class="inline-help-btn" onclick={() => (showMt5Tutorial = true)}>
            {$tr('Solusi', 'Lihat Panduan', 'Troubleshoot')}
          </button>
        </div>
      {:else if isMt5EaOld}
        <div class="ea-outdated-bar mono-nums">
          <div class="ea-outdated-text">
            <AlertTriangle size={12} />
            <span>
              EA MT5 terdeteksi versi {summary?.ea_version || '< 2.12'}. Update ke <strong>v{REQUIRED_MT5_EA_VERSION}</strong> untuk Pre-Setup Pending &amp; Trailing R.
            </span>
          </div>
          <button type="button" class="inline-help-btn warn" onclick={() => (showMt5Tutorial = true)}>
            Update EA
          </button>
        </div>
      {/if}
    {:else if stateError}
      <div class="feedback err mono-nums">{stateError}</div>
    {/if}

    <!-- Form Tiket Order Manual -->
    <div class="ticket-card">
      <div class="side-toggle">
        <button
          type="button"
          class="side-btn buy {side === 'BUY' ? 'active' : ''}"
          onclick={() => (side = 'BUY')}
        >
          BUY / LONG
        </button>
        <button
          type="button"
          class="side-btn sell {side === 'SELL' ? 'active' : ''}"
          onclick={() => (side = 'SELL')}
        >
          SELL / SHORT
        </button>
      </div>

      <div class="type-toggle-3">
        <button
          type="button"
          class="type-btn {orderType === 'LIMIT' ? 'active' : ''}"
          onclick={() => (orderType = 'LIMIT')}
        >
          LIMIT
        </button>
        <button
          type="button"
          class="type-btn {orderType === 'MARKET' ? 'active' : ''}"
          onclick={() => (orderType = 'MARKET')}
        >
          MARKET
        </button>
        {#if selectedBroker === 'mt5'}
          <button
            type="button"
            class="type-btn {orderType === 'STOP' ? 'active' : ''}"
            onclick={() => (orderType = 'STOP')}
          >
            STOP
          </button>
        {/if}
      </div>

      <div class="field-group">
        <label for="ord-sym">Symbol ({selectedBroker === 'mt5' ? 'mis. XAUUSDm / EURUSD' : 'mis. BTCUSDT'})</label>
        <input id="ord-sym" type="text" class="inp mono-nums" bind:value={orderSymbol} />
      </div>

      {#if orderType === 'LIMIT' || orderType === 'STOP'}
        <div class="field-group">
          <div class="lbl-row">
            <label for="ord-price">
              {orderType === 'STOP'
                ? $tr('Rega Stop', 'Harga Stop', 'Stop Price')
                : $tr('Rega Limit', 'Harga Limit', 'Limit Price')}
            </label>
            {#if currentPrice}
              <button type="button" class="link-btn mono-nums" onclick={handleFillCurrentMarketPrice}>
                {$tr('Gawe Last', 'Pakai Last', 'Use Last')} ({currentPrice})
              </button>
            {/if}
          </div>
          <input id="ord-price" type="number" step="any" class="inp mono-nums" placeholder="0.00" bind:value={limitPrice} />
        </div>
      {/if}

      <!-- Kalkulator Risiko & Mode Ukuran -->
      <div class="risk-box">
        <div class="lbl-row">
          <span class="risk-title">{$tr('Kalkulator Ukuran', 'Kalkulator Risiko & Lot', 'Risk & Lot Sizing')}</span>
          <div class="risk-mode-pills">
            <button type="button" class="rm-btn {sizingMode === 'lot' ? 'active' : ''}" onclick={() => switchSizingMode('lot')}>Lot</button>
            <button type="button" class="rm-btn {sizingMode === 'risk_pct' ? 'active' : ''}" onclick={() => switchSizingMode('risk_pct')}>Risk %</button>
            <button type="button" class="rm-btn {sizingMode === 'risk_usd' ? 'active' : ''}" onclick={() => switchSizingMode('risk_usd')}>Risk $</button>
          </div>
        </div>

        <div class="two-cols">
          {#if sizingMode === 'lot'}
            <div class="field-group">
              <label for="ord-qty">{selectedBroker === 'mt5' ? 'Volume (Lot)' : $tr('Quantity (Koin)', 'Quantity (Koin)', 'Quantity (Coin)')}</label>
              <input
                id="ord-qty"
                type="number"
                step="any"
                class="inp mono-nums"
                placeholder={selectedBroker === 'mt5' ? '0.01' : '0.001'}
                bind:value={quantity}
              />
            </div>
          {:else}
            <div class="field-group">
              <label for="ord-risk">{sizingMode === 'risk_pct' ? 'Risiko (% Balance)' : 'Risiko ($ USD)'}</label>
              <input
                id="ord-risk"
                type="number"
                step="any"
                class="inp mono-nums"
                bind:value={riskValueInput}
              />
            </div>
            <div class="field-group">
              <label>Lot Terhitung</label>
              <input
                type="text"
                readonly
                class="inp mono-nums calc-lot"
                value={resolvedOrderQuantity > 0 ? resolvedOrderQuantity : '--'}
              />
            </div>
          {/if}

          {#if selectedBroker !== 'mt5'}
            <div class="field-group">
              <label for="ord-lev">Leverage (x)</label>
              <input id="ord-lev" type="number" min="1" max="125" class="inp mono-nums" bind:value={leverage} />
            </div>
          {/if}
        </div>

        {#if riskCalc.riskUsd !== null || riskCalc.rrMultiple !== null}
          <div class="risk-summary mono-nums">
            {#if riskCalc.riskUsd !== null}
              <span>Risiko: <strong class="text-bear">-${riskCalc.riskUsd.toFixed(2)}</strong>{riskCalc.riskPct !== null ? ` (${riskCalc.riskPct}%)` : ''}</span>
            {/if}
            {#if riskCalc.rewardUsd !== null}
              <span>Target: <strong class="text-bull">+${riskCalc.rewardUsd.toFixed(2)}</strong>{riskCalc.rrMultiple !== null ? ` (${riskCalc.rrMultiple}R)` : ''}</span>
            {/if}
          </div>
        {/if}
      </div>

      <div class="two-cols">
        <div class="field-group">
          <label for="ord-sl">Stop Loss ({$tr('Opsional', 'Opsional', 'Optional')})</label>
          <input id="ord-sl" type="number" step="any" class="inp mono-nums" placeholder="--" bind:value={stopLoss} />
        </div>
        <div class="field-group">
          <label for="ord-tp">Take Profit ({$tr('Opsional', 'Opsional', 'Optional')})</label>
          <input id="ord-tp" type="number" step="any" class="inp mono-nums" placeholder="--" bind:value={takeProfit} />
        </div>
      </div>

      <!-- Pre-Setup Proteksi EA MT5 untuk semua tipe order (LIMIT, STOP, MARKET) -->
      {#if selectedBroker === 'mt5'}
        <div class="prot-accordion {newBepEnabled || newTrailEnabled || newPartialEnabled ? 'has-armed' : ''}">
          <button
            type="button"
            class="prot-trigger"
            use:tooltip={{ label: 'Atur Auto-BEP, Trailing Mode R, & Partial TP sebelum order kejemput', placement: 'left' }}
            onclick={() => (showNewOrderProtection = !showNewOrderProtection)}
          >
            <span class="prot-hdr-left">
              <Shield size={11} class={newBepEnabled || newTrailEnabled || newPartialEnabled ? 'text-cyan' : ''} />
              <span>Pre-Setup Proteksi</span>
              <span class="prot-summary-pill mono-nums {newBepEnabled || newTrailEnabled || newPartialEnabled ? 'active' : ''}">
                {ticketProtectionSummary}
              </span>
            </span>
            <span>{showNewOrderProtection ? '−' : '+'}</span>
          </button>

          {#if showNewOrderProtection}
            <div class="prot-fields mono-nums">
              <div class="prot-preset-bar">
                <label class="chk-row auto-apply-chk" use:tooltip={{ label: 'Otomatis aktifkan aturan default ini di setiap tiket order baru', placement: 'left' }}>
                  <input
                    type="checkbox"
                    checked={brokerAutoApplyProtection}
                    onchange={(e) => handleToggleAutoApply((e.target as HTMLInputElement).checked)}
                  />
                  <span>Auto-terapkan</span>
                </label>
                <button
                  type="button"
                  class="save-default-btn"
                  use:tooltip={{ label: 'Simpan konfigurasi ini sebagai Default Pre-Setup permanen', placement: 'left' }}
                  onclick={handleSaveCurrentAsDefault}
                >
                  <BookmarkCheck size={10} />
                  <span>{savedDefaultFlash ? 'Tersimpan!' : 'Simpan sbg Default'}</span>
                </button>
              </div>

              <label class="chk-row">
                <input type="checkbox" bind:checked={newBepEnabled} />
                <span>Auto-BEP di</span>
                <input type="number" step="0.1" min="0.1" class="mini-num" bind:value={newBepTriggerR} />
                <span>R (+<input type="number" step="1" class="mini-num" bind:value={newBepOffsetPts} />pt)</span>
              </label>

              <div class="trail-preset-block">
                <label class="chk-row">
                  <input type="checkbox" bind:checked={newTrailEnabled} />
                  <span>Trailing Stop</span>
                </label>
                {#if newTrailEnabled}
                  <div class="trail-subgrid">
                    <div class="trail-subrow">
                      <span>Aktif di</span>
                      <div class="mini-unit-group">
                        <input
                          type="number"
                          step={newTrailActMode === 'r' ? '0.1' : '10'}
                          min="0"
                          class="mini-num"
                          bind:value={newTrailActR}
                          hidden={newTrailActMode !== 'r'}
                        />
                        <input
                          type="number"
                          step="10"
                          min="0"
                          class="mini-num"
                          bind:value={newTrailActPts}
                          hidden={newTrailActMode !== 'pts'}
                        />
                        <button
                          type="button"
                          class="unit-toggle-mini {newTrailActMode === 'r' ? 'active' : ''}"
                          onclick={() => (newTrailActMode = 'r')}
                        >R</button>
                        <button
                          type="button"
                          class="unit-toggle-mini {newTrailActMode === 'pts' ? 'active' : ''}"
                          onclick={() => (newTrailActMode = 'pts')}
                        >pt</button>
                      </div>
                    </div>

                    <div class="trail-subrow">
                      <span>Jarak</span>
                      <div class="mini-unit-group">
                        <input
                          type="number"
                          step="0.1"
                          min="0.1"
                          class="mini-num"
                          bind:value={newTrailDistR}
                          hidden={newTrailDistMode !== 'r'}
                        />
                        <input
                          type="number"
                          step="10"
                          min="1"
                          class="mini-num"
                          bind:value={newTrailDistPts}
                          hidden={newTrailDistMode !== 'pts'}
                        />
                        <button
                          type="button"
                          class="unit-toggle-mini {newTrailDistMode === 'r' ? 'active' : ''}"
                          onclick={() => (newTrailDistMode = 'r')}
                        >R</button>
                        <button
                          type="button"
                          class="unit-toggle-mini {newTrailDistMode === 'pts' ? 'active' : ''}"
                          onclick={() => (newTrailDistMode = 'pts')}
                        >pt</button>
                      </div>
                    </div>

                    <div class="trail-subrow">
                      <span>Step</span>
                      <div class="mini-unit-group">
                        <input type="number" step="5" min="1" class="mini-num" bind:value={newTrailStepPts} />
                        <span class="unit-lbl">pt</span>
                      </div>
                    </div>
                  </div>
                {/if}
              </div>

              <label class="chk-row">
                <input type="checkbox" bind:checked={newPartialEnabled} />
                <span>Partial</span>
                <input type="number" step="5" class="mini-num" bind:value={newPartialPct} />
                <span>% @ <input type="number" step="any" class="mini-num wide" placeholder="TP1" bind:value={newPartialPrice} /></span>
              </label>
              {#if newPartialEnabled}
                <label class="chk-row">
                  <input type="checkbox" bind:checked={newBepAfterPartial} />
                  <span>Auto-BEP setelah TP1 kena</span>
                </label>
              {/if}

              {#if ticketProtectionPreview && (ticketProtectionPreview.bepTriggerPrice || ticketProtectionPreview.trailActPrice)}
                <div class="prot-live-preview">
                  {#if ticketProtectionPreview.bepTriggerPrice}
                    <span>BEP @ <strong>{ticketProtectionPreview.bepTriggerPrice}</strong></span>
                  {/if}
                  {#if ticketProtectionPreview.trailActPrice}
                    <span>
                      Trail @ <strong>{ticketProtectionPreview.trailActPrice}</strong>
                      {ticketProtectionPreview.trailDistPtsApprox ? ` (≈${ticketProtectionPreview.trailDistPtsApprox}pt)` : ''}
                    </span>
                  {/if}
                </div>
              {/if}

              {#if !ticketRValidation.valid}
                <div class="prot-r-warn">{ticketRValidation.reason}</div>
              {/if}
            </div>
          {/if}
        </div>
      {:else}
        <div class="prot-note-nonmt5">
          Pre-Setup BEP &amp; Trailing otomatis aktif di sisi EA MT5 (berjalan meski chart tidak dipantau).
        </div>
      {/if}

      <!-- Toggle UX & Keamanan Cepat (keduanya default MATI) -->
      <div class="quick-safety-row">
        <label class="safety-chk" use:tooltip={{ label: 'Default MATI: seret garis di chart memunculkan bar konfirmasi', placement: 'left' }}>
          <input
            type="checkbox"
            checked={brokerInstantDrag}
            onchange={(e) => onUpdateBrokerPrefs?.({ brokerInstantDrag: (e.target as HTMLInputElement).checked })}
          />
          <span>Drag Instan</span>
        </label>
        <label class="safety-chk" use:tooltip={{ label: 'Default MATI: klik Buy/Sell/Close tetap minta konfirmasi', placement: 'left' }}>
          <input
            type="checkbox"
            checked={brokerOneClickOrder}
            onchange={(e) => onUpdateBrokerPrefs?.({ brokerOneClickOrder: (e.target as HTMLInputElement).checked })}
          />
          <span>One-Click</span>
        </label>
        <label class="safety-chk" use:tooltip={{ label: 'Widget mini Buy/Sell mengambang di pojok kiri atas chart', commandId: 'toggle-floating-quick-trade', placement: 'left' }}>
          <input
            type="checkbox"
            checked={brokerFloatingQuickTrade}
            onchange={(e) => onUpdateBrokerPrefs?.({ brokerFloatingQuickTrade: (e.target as HTMLInputElement).checked })}
          />
          <span>Quick Bar</span>
        </label>
      </div>

      {#if orderFeedback}
        <div class="feedback {orderFeedback.ok ? 'ok' : 'err'} mono-nums">
          <span>{orderFeedback.text}</span>
        </div>
      {/if}

      {#if isTicketOrderBlocked && mt5TicketMarketStatus}
        <div class="mkt-guard-banner {mt5TicketMarketStatus.state === 'CLOSE_ONLY' ? 'warn' : 'closed'} mono-nums" title={mt5TicketMarketStatus.reason}>
          <span class="mkt-guard-title">
            {mt5TicketMarketStatus.state === 'CLOSE_ONLY'
              ? $tr('Mode Close-Only', 'Mode Close-Only', 'Close-Only Mode')
              : $tr('Pasar Tutup', 'Market Closed', 'Market Closed')} · {cleanOrderSym}
          </span>
          {#if mt5TicketMarketStatus.countdownText}
            <span class="mkt-guard-sub">{$tr('Bukak', 'Buka dalam', 'Opens in')} {mt5TicketMarketStatus.countdownText}</span>
          {/if}
        </div>
      {/if}

      <button
        type="button"
        class="submit-order-btn {side === 'BUY' ? 'buy' : 'sell'}"
        disabled={isTicketOrderBlocked}
        use:tooltip={{ label: isTicketOrderBlocked ? (mt5TicketMarketStatus?.reason || 'Market Tutup') : '', disabled: !isTicketOrderBlocked, placement: 'left' }}
        onclick={() => {
          if (!isTicketOrderBlocked) handlePrepareSubmit();
        }}
      >
        <span>
          {#if isTicketOrderBlocked}
            {mt5TicketMarketStatus?.state === 'CLOSE_ONLY'
              ? $tr('Close-Only (Order Anyar Dikunci)', 'Close-Only (Order Baru Dikunci)', 'Close-Only (New Orders Locked)')
              : $tr('Market Closed (Draft Tetep Iso)', 'Market Closed (Draft Tetap Aktif)', 'Market Closed (Draft Still Active)')}
          {:else}
            {side === 'BUY' ? $tr('Tembak Manual BUY / LONG', 'Kirim Manual BUY / LONG', 'Place Manual BUY / LONG') : $tr('Tembak Manual SELL / SHORT', 'Kirim Manual SELL / SHORT', 'Place Manual SELL / SHORT')}
          {/if}
        </span>
      </button>
    </div>

    <!-- Daftar Posisi Terbuka & Pending Order -->
    <div class="positions-section">
      <span class="sec-hdr">{$tr('POSISI URIP', 'POSISI AKTIF', 'OPEN POSITIONS')} ({positions.length})</span>
      {#if positions.length === 0}
        <div class="empty-mini">{$tr('Durung ono posisi sing kebukak.', 'Tidak ada posisi terbuka.', 'No open positions.')}</div>
      {:else}
        {#each positions as pos (pos.id)}
          {@const posMarket = getPosMarketStatus(pos.symbol)}
          {@const posClosed = posMarket?.state === 'CLOSED'}
          <div class="pos-card mono-nums">
            <div class="pos-row">
              <div>
                <strong class={pos.side === 'LONG' ? 'text-bull' : 'text-bear'}>{pos.side}</strong>
                <span> {pos.symbol} · {pos.size}</span>
                {#if posMarket && posMarket.state !== 'OPEN'}
                  <span class="pos-mkt-tag {posClosed ? 'closed' : 'warn'}" title={posMarket.reason}>
                    {posClosed ? 'CLOSED' : 'CLOSE-ONLY'}
                  </span>
                {/if}
                <div class="sub-meta">
                  Entry: {pos.entry_price}{#if pos.current_price} · Now: {pos.current_price}{/if}
                </div>
                {#if pos.stop_loss || pos.take_profit}
                  <div class="sub-meta">
                    {#if pos.stop_loss}SL: {pos.stop_loss}{/if}
                    {#if pos.stop_loss && pos.take_profit} · {/if}
                    {#if pos.take_profit}TP: {pos.take_profit}{/if}
                  </div>
                {/if}
              </div>
              <div class="pos-right">
                <span class={pos.unrealized_pnl >= 0 ? 'text-bull' : 'text-bear'}>
                  {pos.unrealized_pnl >= 0 ? '+' : ''}{pos.unrealized_pnl.toFixed(2)}
                </span>
                <div class="pos-actions">
                  {#if selectedBroker === 'mt5'}
                    <button
                      type="button"
                      class="pos-act-btn"
                      use:tooltip={{ label: 'Atur Auto-BEP, Trailing Mode R, & Partial TP di EA MT5', placement: 'left' }}
                      onclick={() => {
                        editingProtectionOrder = null;
                        editingProtectionPos = pos;
                      }}
                    >
                      <Shield size={10} />
                      <span>Protect</span>
                    </button>
                  {/if}
                  <button
                    type="button"
                    class="pos-act-btn"
                    disabled={posClosed}
                    use:tooltip={{ label: posClosed ? (posMarket?.reason || 'Market Closed') : $tr('Oprek SL/TP', 'Modify SL/TP', 'Modify SL/TP'), placement: 'left' }}
                    onclick={() => openModifyPanel(pos)}
                  >
                    <SlidersHorizontal size={10} />
                    <span>SL/TP</span>
                  </button>
                  <button
                    type="button"
                    class="pos-act-btn close"
                    disabled={posClosed}
                    use:tooltip={{ label: posClosed ? (posMarket?.reason || 'Market Closed') : $tr('Tutup Posisi (Penuh / Parsial)', 'Tutup Posisi (Penuh / Parsial)', 'Close Position (Full / Partial)'), placement: 'left' }}
                    onclick={() => openClosePanel(pos)}
                  >
                    <Scissors size={10} />
                    <span>Close</span>
                  </button>
                </div>
              </div>
            </div>

            {#if closingPosId === pos.id}
              <div class="inline-editor">
                <div class="pct-row">
                  <button type="button" class="pct-btn" onclick={() => applyCloseFraction(pos, 25)}>25%</button>
                  <button type="button" class="pct-btn" onclick={() => applyCloseFraction(pos, 50)}>50%</button>
                  <button type="button" class="pct-btn" onclick={() => applyCloseFraction(pos, 100)}>100%</button>
                </div>
                <div class="inline-form-row">
                  <input
                    type="number"
                    step="any"
                    min="0"
                    max={pos.size}
                    class="inp-mini mono-nums"
                    placeholder="Lot"
                    bind:value={closeVolumeInput}
                  />
                  <button
                    type="button"
                    class="btn-inline-apply danger"
                    disabled={isMutatingPosition}
                    onclick={() => handleExecuteClosePosition(pos)}
                  >
                    {$tr('Tutup', 'Eksekusi Close', 'Confirm Close')}
                  </button>
                </div>
              </div>
            {/if}

            {#if modifyingPosId === pos.id}
              <div class="inline-editor">
                <div class="inline-form-row">
                  <input
                    type="number"
                    step="any"
                    class="inp-mini mono-nums"
                    placeholder="SL (0 = hapus)"
                    bind:value={modifySlInput}
                  />
                  <input
                    type="number"
                    step="any"
                    class="inp-mini mono-nums"
                    placeholder="TP (0 = hapus)"
                    bind:value={modifyTpInput}
                  />
                </div>
                <div class="inline-form-row end">
                  <button type="button" class="pct-btn" onclick={() => (modifyingPosId = null)}>
                    {$t('common.cancel')}
                  </button>
                  <button
                    type="button"
                    class="btn-inline-apply"
                    disabled={isMutatingPosition}
                    onclick={() => handleExecuteModifySlTp(pos)}
                  >
                    {$tr('Simpen SL/TP', 'Update SL/TP', 'Update SL/TP')}
                  </button>
                </div>
              </div>
            {/if}
          </div>
        {/each}
      {/if}

      <span class="sec-hdr" style="margin-top: 6px;">PENDING ORDERS ({openOrders.length})</span>
      {#if openOrders.length === 0}
        <div class="empty-mini">{$tr('Gak ono antrean limit/stop order.', 'Tidak ada antrean pending order.', 'No pending orders.')}</div>
      {:else}
        {#each openOrders as ord (ord.order_id)}
          {@const ordMarket = getPosMarketStatus(ord.symbol)}
          {@const ordClosed = ordMarket?.state === 'CLOSED'}
          {@const ordProt = session.protections.find((r) => r.ticket === ord.order_id)}
          {@const hasOrdProt = Boolean(ordProt && (ordProt.bep_enabled || ordProt.trail_enabled || ordProt.partial_enabled))}
          <div class="pos-row mono-nums">
            <div>
              <strong>{ord.side} {ord.order_type}</strong>
              <span> {ord.symbol}</span>
              {#if hasOrdProt && ordProt}
                <span
                  class="ord-armed-badge"
                  use:tooltip={{ label: `Pre-Setup ARMED: ${formatProtectionSummaryBadge(ordProt)}`, placement: 'left' }}
                >
                  <Shield size={9} /> ARMED
                </span>
              {/if}
              {#if ordClosed}
                <span class="pos-mkt-tag closed" use:tooltip={{ label: ordMarket?.reason || 'Market Closed', placement: 'left' }}>CLOSED</span>
              {/if}
              <div class="sub-meta">
                Qty: {ord.quantity} @ {ord.price}
                {#if ord.stop_loss} · SL: {ord.stop_loss}{/if}
              </div>
            </div>
            <div class="ord-actions-row">
              {#if selectedBroker === 'mt5'}
                <button
                  type="button"
                  class="pos-act-btn {hasOrdProt ? 'armed' : ''}"
                  aria-label="Pre-Setup Proteksi Pending {ord.symbol}"
                  use:tooltip={{ label: hasOrdProt && ordProt ? `Ubah Pre-Setup (${formatProtectionSummaryBadge(ordProt)})` : 'Pasang Pre-Setup BEP / Trailing sebelum kejemput', placement: 'left' }}
                  onclick={() => {
                    editingProtectionPos = null;
                    editingProtectionOrder = ord;
                  }}
                >
                  <Shield size={10} />
                </button>
              {/if}
              <button
                type="button"
                class="cancel-ord-btn"
                disabled={ordClosed}
                aria-label="Batalkan Order {ord.symbol}"
                use:tooltip={{ label: ordClosed ? (ordMarket?.reason || 'Market Closed') : $tr('Batalkan Order', 'Batalkan Order', 'Cancel Order'), placement: 'left' }}
                onclick={() => handleCancelOrder(ord.symbol, ord.order_id)}
              >
                <Trash2 size={11} />
              </button>
            </div>
          </div>
        {/each}
      {/if}
    </div>
  {/if}
</div>

<!-- Explicit Confirmation Modal before Sending Order -->
{#if showConfirmDialog}
  <div class="confirm-backdrop" role="dialog" aria-modal="true">
    <div class="confirm-dialog obsidian-panel">
      <div class="confirm-hdr">
        <span>{$tr('Konfirmasi Tembak Order Manual', 'Konfirmasi Eksekusi Order Manual', 'Confirm Manual Order Execution')}</span>
        <button type="button" class="icon-btn" onclick={() => (showConfirmDialog = false)}>
          <X size={13} />
        </button>
      </div>
      <div class="confirm-body mono-nums">
        <div class="c-row"><span>{$tr('Broker Tujuan:', 'Broker Tujuan:', 'Target Broker:')}</span><strong>{selectedBroker.toUpperCase()}</strong></div>
        <div class="c-row"><span>{$tr('Koin / Simbol:', 'Simbol:', 'Symbol:')}</span><strong>{orderSymbol}</strong></div>
        <div class="c-row"><span>{$tr('Arah & Tipe:', 'Arah & Tipe:', 'Side & Type:')}</span><strong class={side === 'BUY' ? 'text-bull' : 'text-bear'}>{side} {orderType}</strong></div>
        <div class="c-row"><span>{$tr('Rega:', 'Harga:', 'Price:')}</span><strong>{orderType === 'MARKET' ? 'MARKET' : limitPrice}</strong></div>
        <div class="c-row"><span>Quantity / Lot:</span><strong>{resolvedOrderQuantity}</strong></div>
        {#if stopLoss}<div class="c-row"><span>Stop Loss:</span><strong>{stopLoss}</strong></div>{/if}
        {#if takeProfit}<div class="c-row"><span>Take Profit:</span><strong>{takeProfit}</strong></div>{/if}
      </div>
      <div class="confirm-ftr">
        <button type="button" class="btn-cancel" onclick={() => (showConfirmDialog = false)}>
          {$t('common.cancel')}
        </button>
        <button
          type="button"
          class="btn-confirm {side === 'BUY' ? 'buy' : 'sell'}"
          disabled={isSubmittingOrder}
          onclick={handleConfirmSendOrder}
        >
          <Check size={13} />
          <span>{isSubmittingOrder ? $tr('Ngirim...', 'Mengirim...', 'Sending...') : $tr('Gas! Tembak Saiki', 'Ya, Eksekusi Sekarang', 'Confirm & Place Order')}</span>
        </button>
      </div>
    </div>
  </div>
{/if}

<Mt5SetupTutorialModal
  isOpen={showMt5Tutorial}
  endpointUrl={mt5Config?.endpoint_url || 'http://127.0.0.1:15555'}
  onClose={() => (showMt5Tutorial = false)}
/>

<BrokerProtectionModal
  position={editingProtectionPos}
  pendingOrder={editingProtectionOrder}
  existingRule={editingProtectionPos
    ? (session.protections.find((r) => r.ticket === editingProtectionPos?.id) ?? null)
    : editingProtectionOrder
      ? (session.protections.find((r) => r.ticket === editingProtectionOrder?.order_id) ?? null)
      : null}
  eaVersion={summary?.ea_version}
  onOpenMt5Tutorial={() => {
    editingProtectionPos = null;
    editingProtectionOrder = null;
    showMt5Tutorial = true;
  }}
  onClose={() => {
    editingProtectionPos = null;
    editingProtectionOrder = null;
  }}
  {onLog}
/>

<style>
  .order-execution-tab {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 10px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .tab-top-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .title-wrap {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.05em;
    color: var(--text-main);
  }

  .top-actions {
    display: flex;
    gap: 4px;
  }

  .icon-btn {
    padding: 5px;
    border-radius: 5px;
    border: none;
    background: var(--bg-elevated);
    color: var(--text-muted);
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .icon-btn:hover {
    color: var(--text-main);
    background: var(--bg-hover);
  }

  .decoupled-banner {
    display: flex;
    align-items: flex-start;
    gap: 6px;
    padding: 7px 9px;
    border-radius: 6px;
    background: color-mix(in srgb, var(--status-warn) 11%, transparent);
    color: var(--status-warn, #f59e0b);
    font-size: 10.5px;
    line-height: 1.4;
  }

  .broker-selector-row {
    display: flex;
    gap: 5px;
  }

  .broker-chip {
    flex: 1;
    padding: 6px;
    border-radius: 5px;
    border: 1px solid transparent;
    background: var(--bg-panel);
    color: var(--text-muted);
    font-size: 10.5px;
    font-weight: 800;
    cursor: pointer;
  }

  .broker-chip.active {
    border-color: var(--brand-cyan);
    color: var(--brand-cyan);
    background: color-mix(in srgb, var(--brand-cyan) 13%, transparent);
  }

  .account-summary-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 5px;
  }

  .metric-box {
    padding: 7px 8px;
    border-radius: 6px;
    background: var(--bg-panel);
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .metric-box.full {
    grid-column: 1 / -1;
  }

  .summary-status-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }

  .conn-pill {
    font-size: 9px;
    font-weight: 800;
    padding: 1px 6px;
    border-radius: 999px;
  }

  .conn-pill.live {
    background: color-mix(in srgb, var(--bull-color) 18%, transparent);
    color: var(--bull-color);
  }

  .conn-pill.stale {
    background: color-mix(in srgb, var(--bear-color) 20%, transparent);
    color: var(--bear-color);
  }

  .m-lbl {
    font-size: 9.5px;
    color: var(--text-dim);
  }

  .m-val {
    font-size: 11.5px;
    font-weight: 700;
    color: var(--text-main);
  }

  .ticket-card {
    padding: 10px;
    border-radius: 8px;
    background: var(--bg-panel);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .side-toggle {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px;
  }

  .type-toggle-3 {
    display: flex;
    gap: 4px;
  }

  .type-toggle-3 .type-btn {
    flex: 1;
  }

  .side-btn,
  .type-btn {
    padding: 6px;
    border-radius: 5px;
    border: 1px solid transparent;
    background: var(--bg-elevated);
    color: var(--text-muted);
    font-size: 10.5px;
    font-weight: 800;
    cursor: pointer;
  }

  .side-btn.buy.active {
    background: color-mix(in srgb, var(--bull-color) 18%, transparent);
    border-color: var(--bull-color);
    color: var(--bull-color);
  }

  .side-btn.sell.active {
    background: color-mix(in srgb, var(--bear-color) 18%, transparent);
    border-color: var(--bear-color);
    color: var(--bear-color);
  }

  .type-btn.active {
    background: color-mix(in srgb, var(--brand-cyan) 15%, transparent);
    border-color: var(--brand-cyan);
    color: var(--brand-cyan);
  }

  .two-cols {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px;
  }

  .field-group {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .lbl-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }

  .field-group label {
    font-size: 10px;
    font-weight: 600;
    color: var(--text-muted);
  }

  .link-btn {
    background: none;
    border: none;
    color: var(--brand-cyan);
    font-size: 9.5px;
    cursor: pointer;
    padding: 0;
  }

  .inp {
    padding: 6px 8px;
    border-radius: 5px;
    border: 1px solid transparent;
    background: var(--bg-surface);
    color: var(--text-main);
    font-size: 11px;
    width: 100%;
  }

  .submit-order-btn {
    padding: 8px;
    border-radius: 6px;
    border: none;
    font-size: 11.5px;
    font-weight: 800;
    cursor: pointer;
  }

  .submit-order-btn.buy,
  .btn-confirm.buy {
    background: var(--bull-color);
    color: #0b0e14;
  }

  .submit-order-btn.sell,
  .btn-confirm.sell {
    background: var(--bear-color);
    color: #0b0e14;
  }

  .feedback {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 6px 8px;
    border-radius: 5px;
    font-size: 10.5px;
  }

  .feedback.ok {
    background: color-mix(in srgb, var(--bull-color) 14%, transparent);
    color: var(--bull-color);
  }

  .feedback.err {
    background: color-mix(in srgb, var(--bear-color) 14%, transparent);
    color: var(--bear-color);
  }

  .inline-help-btn {
    padding: 2px 6px;
    border-radius: 4px;
    border: none;
    background: var(--bg-elevated);
    color: var(--text-main);
    font-size: 9.5px;
    font-weight: 700;
    cursor: pointer;
    flex-shrink: 0;
  }

  .positions-section {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .sec-hdr {
    font-size: 9.5px;
    font-weight: 800;
    letter-spacing: 0.05em;
    color: var(--text-dim);
  }

  .empty-mini {
    font-size: 10.5px;
    color: var(--text-dim);
    padding: 6px 0;
  }

  .pos-card {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 6px 8px;
    border-radius: 6px;
    background: var(--bg-panel);
    font-size: 10.5px;
  }

  .pos-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }

  .pos-card .pos-row {
    padding: 0;
    background: transparent;
  }

  .pos-right {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 4px;
  }

  .pos-actions {
    display: flex;
    gap: 4px;
  }

  .pos-act-btn {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 2px 6px;
    border-radius: 4px;
    border: none;
    background: var(--bg-elevated);
    color: var(--text-muted);
    font-size: 9.5px;
    font-weight: 700;
    cursor: pointer;
  }

  .pos-act-btn:hover {
    color: var(--text-main);
    background: var(--bg-hover);
  }

  .pos-act-btn.close {
    background: color-mix(in srgb, var(--bear-color) 16%, transparent);
    color: var(--bear-color);
  }

  .inline-editor {
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding: 6px;
    border-radius: 5px;
    background: var(--bg-surface);
  }

  .pct-row {
    display: flex;
    gap: 4px;
  }

  .pct-btn {
    flex: 1;
    padding: 3px 6px;
    border-radius: 4px;
    border: none;
    background: var(--bg-elevated);
    color: var(--text-muted);
    font-size: 9.5px;
    font-weight: 700;
    cursor: pointer;
  }

  .pct-btn:hover {
    color: var(--text-main);
    background: var(--bg-hover);
  }

  .inline-form-row {
    display: flex;
    gap: 5px;
    align-items: center;
  }

  .inline-form-row.end {
    justify-content: flex-end;
  }

  .inp-mini {
    flex: 1;
    min-width: 0;
    padding: 4px 6px;
    border-radius: 4px;
    border: none;
    background: var(--bg-panel);
    color: var(--text-main);
    font-size: 10.5px;
  }

  .btn-inline-apply {
    padding: 4px 8px;
    border-radius: 4px;
    border: none;
    background: var(--brand-cyan);
    color: #080a0f;
    font-size: 10px;
    font-weight: 800;
    cursor: pointer;
    white-space: nowrap;
  }

  .btn-inline-apply.danger {
    background: var(--bear-color);
    color: #080a0f;
  }

  .sub-meta {
    font-size: 9.5px;
    color: var(--text-dim);
  }

  .cancel-ord-btn {
    padding: 4px 6px;
    border-radius: 4px;
    border: none;
    background: color-mix(in srgb, var(--bear-color) 15%, transparent);
    color: var(--bear-color);
    cursor: pointer;
  }

  .empty-broker-box {
    padding: 20px 12px;
    text-align: center;
    font-size: 11px;
    color: var(--text-muted);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
  }

  .empty-actions {
    display: flex;
    flex-direction: column;
    gap: 6px;
    align-items: center;
  }

  .btn-setup {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 7px 12px;
    border-radius: 6px;
    border: none;
    background: var(--brand-primary);
    color: #0b0e14;
    font-size: 11px;
    font-weight: 700;
    cursor: pointer;
  }

  .btn-tutorial-link {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 5px 10px;
    border-radius: 5px;
    border: none;
    background: var(--bg-elevated);
    color: var(--brand-cyan);
    font-size: 10.5px;
    font-weight: 700;
    cursor: pointer;
  }

  .confirm-backdrop {
    position: fixed;
    inset: 0;
    z-index: 1500;
    background: rgba(8, 10, 15, 0.78);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
  }

  .confirm-dialog {
    width: 360px;
    max-width: 94vw;
    background: var(--bg-surface);
    box-shadow: 0 24px 64px rgba(0, 0, 0, 0.72);
    border-radius: 10px;
    overflow: hidden;
  }

  .confirm-hdr {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 10px 14px;
    background: var(--bg-panel);
    font-size: 12px;
    font-weight: 800;
  }

  .confirm-body {
    padding: 12px 14px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 11.5px;
  }

  .c-row {
    display: flex;
    justify-content: space-between;
  }

  .confirm-ftr {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    padding: 10px 14px;
    background: var(--bg-panel);
  }

  .btn-cancel {
    padding: 6px 12px;
    border-radius: 6px;
    border: none;
    background: var(--bg-elevated);
    color: var(--text-muted);
    font-size: 11px;
    cursor: pointer;
  }

  .btn-confirm {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 6px 12px;
    border-radius: 6px;
    border: none;
    font-size: 11px;
    font-weight: 800;
    cursor: pointer;
  }

  .text-bull { color: var(--bull-color); }
  .text-bear { color: var(--bear-color); }
  .text-cyan { color: var(--brand-cyan); }

  .risk-box {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 7px 8px;
    border-radius: 6px;
    background: var(--bg-surface);
  }
  .risk-title { font-size: 10px; font-weight: 700; color: var(--text-muted); }
  .risk-mode-pills { display: flex; gap: 3px; }
  .rm-btn {
    border: none;
    padding: 2px 6px;
    border-radius: 4px;
    background: var(--bg-elevated);
    color: var(--text-muted);
    font-size: 9.5px;
    font-weight: 700;
    cursor: pointer;
  }
  .rm-btn.active { background: var(--brand-cyan); color: #080a0f; }
  .calc-lot { color: var(--brand-cyan); font-weight: 800; }
  .risk-summary {
    display: flex;
    justify-content: space-between;
    font-size: 10px;
    color: var(--text-muted);
  }

  .prot-accordion {
    border-radius: 6px;
    background: var(--bg-surface);
    overflow: hidden;
  }
  .prot-trigger {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 6px 8px;
    border: none;
    background: transparent;
    color: var(--text-main);
    font-size: 10px;
    font-weight: 700;
    cursor: pointer;
  }
  .prot-trigger span { display: inline-flex; align-items: center; gap: 5px; }
  .prot-fields {
    padding: 0 8px 8px;
    display: flex;
    flex-direction: column;
    gap: 5px;
    font-size: 10px;
    color: var(--text-muted);
  }
  .chk-row { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
  .mini-num {
    width: 44px;
    padding: 2px 4px;
    border-radius: 3px;
    border: 1px solid rgba(255, 255, 255, 0.1);
    background: var(--bg-panel);
    color: var(--text-main);
    font-size: 10px;
  }
  .mini-num.wide { width: 64px; }

  .quick-safety-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 4px 2px;
    font-size: 10px;
    color: var(--text-muted);
  }
  .safety-chk { display: inline-flex; align-items: center; gap: 4px; cursor: pointer; }

  .mkt-guard-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 5px 8px;
    border-radius: var(--radius-sm, 5px);
    font-size: var(--font-size-sm, 10px);
    font-weight: 700;
  }
  .mkt-guard-banner.closed {
    background: color-mix(in srgb, var(--bear-color) 14%, transparent);
    color: var(--bear-color);
  }
  .mkt-guard-banner.warn {
    background: color-mix(in srgb, var(--status-warn, #f59e0b) 14%, transparent);
    color: var(--status-warn, #f59e0b);
  }
  .mkt-guard-sub {
    font-weight: 600;
    opacity: 0.9;
  }
  .pos-mkt-tag {
    display: inline-block;
    margin-left: 4px;
    padding: 0 4px;
    border-radius: var(--radius-xs, 3px);
    font-size: var(--font-size-2xs, 9px);
    font-weight: 800;
  }
  .pos-mkt-tag.closed {
    background: color-mix(in srgb, var(--bear-color) 16%, transparent);
    color: var(--bear-color);
  }
  .pos-mkt-tag.warn {
    background: color-mix(in srgb, var(--status-warn, #f59e0b) 16%, transparent);
    color: var(--status-warn, #f59e0b);
  }
  .submit-order-btn:disabled,
  .pos-act-btn:disabled,
  .cancel-ord-btn:disabled {
    opacity: 0.48;
    cursor: not-allowed;
  }

  .ea-outdated-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 6px 8px;
    border-radius: 6px;
    background: color-mix(in srgb, var(--status-warn, #f59e0b) 14%, transparent);
    color: var(--status-warn, #f59e0b);
    font-size: 10px;
    line-height: 1.35;
  }
  .ea-outdated-text {
    display: flex;
    align-items: flex-start;
    gap: 5px;
  }
  .inline-help-btn.warn {
    background: var(--bg-elevated);
    border: 1px solid var(--status-warn, #f59e0b);
    color: var(--status-warn, #f59e0b);
  }

  .prot-accordion.has-armed {
    box-shadow: inset 2px 0 0 var(--brand-cyan);
  }
  .prot-hdr-left {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
  }
  .prot-summary-pill {
    font-size: 9px;
    font-weight: 700;
    padding: 1px 5px;
    border-radius: 4px;
    background: var(--bg-panel);
    color: var(--text-muted);
    max-width: 150px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .prot-summary-pill.active {
    background: color-mix(in srgb, var(--brand-cyan) 16%, transparent);
    color: var(--brand-cyan);
  }
  .prot-preset-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding-bottom: 4px;
    border-bottom: 1px dashed rgba(255, 255, 255, 0.08);
  }
  .auto-apply-chk {
    font-size: 9.5px;
    color: var(--text-main);
  }
  .save-default-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 6px;
    border-radius: 4px;
    border: none;
    background: var(--bg-elevated);
    color: var(--brand-cyan);
    font-size: 9.5px;
    font-weight: 700;
    cursor: pointer;
  }
  .save-default-btn:hover {
    background: var(--bg-hover);
  }
  .trail-preset-block {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .trail-subgrid {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding-left: 16px;
  }
  .trail-subrow {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }
  .mini-unit-group {
    display: inline-flex;
    align-items: center;
    gap: 3px;
  }
  .unit-toggle-mini {
    border: none;
    padding: 1px 5px;
    border-radius: 3px;
    background: var(--bg-elevated);
    color: var(--text-muted);
    font-size: 9px;
    font-weight: 700;
    cursor: pointer;
  }
  .unit-toggle-mini.active {
    background: var(--brand-cyan);
    color: var(--on-brand-primary, #0f0f0f);
  }
  .unit-lbl {
    font-size: 9px;
    color: var(--text-muted);
  }
  .prot-live-preview {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    padding: 4px 6px;
    border-radius: 4px;
    background: color-mix(in srgb, var(--brand-cyan) 10%, transparent);
    color: var(--text-main);
    font-size: 9.5px;
  }
  .prot-r-warn {
    padding: 4px 6px;
    border-radius: 4px;
    background: color-mix(in srgb, var(--bear-color) 16%, transparent);
    color: var(--bear-color);
    font-size: 9.5px;
    line-height: 1.3;
  }
  .prot-note-nonmt5 {
    padding: 5px 8px;
    border-radius: 5px;
    background: var(--bg-surface);
    color: var(--text-dim);
    font-size: 9.5px;
    line-height: 1.35;
  }
  .ord-armed-badge {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    margin-left: 4px;
    padding: 0 5px;
    border-radius: 4px;
    background: color-mix(in srgb, var(--brand-cyan) 18%, transparent);
    color: var(--brand-cyan);
    font-size: 9px;
    font-weight: 800;
  }
  .ord-actions-row {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
  .pos-act-btn.armed {
    background: color-mix(in srgb, var(--brand-cyan) 20%, transparent);
    color: var(--brand-cyan);
  }
</style>
