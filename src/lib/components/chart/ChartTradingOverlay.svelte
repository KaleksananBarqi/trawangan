<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { X, Check, Shield } from '@lucide/svelte';
  import type { Candle } from '../../types/market';
  import { priceScaleOverlayController } from '../../services/priceScaleOverlayController';
  import { chartDrawingController } from '../../services/chartDrawingController';
  import { isEditableElement } from '../../services/commandDispatcher';
  import { resolveInstrumentIdentity, stripMt5Prefix } from '../../services/instrumentIdentity';
  import { findNearestOhlcPoint } from '../../services/priceSnapService';
  import {
    brokerSessionStore,
    type BrokerSessionState,
  } from '../../services/brokerSessionStore';
  import {
    modifyManualBrokerPosition,
    modifyPendingBrokerOrder,
    cancelManualBrokerOrder,
    closeManualBrokerPosition,
    upsertBrokerPartialTpSl,
    modifyBrokerPartialTpSlPrice,
    cancelBrokerPartialTpSl,
    localizeBrokerBridgeError,
    type BrokerOpenOrderItem,
    type BrokerPartialTpSlItem,
    type BrokerPositionItem,
    type BrokerProtectionRule,
  } from '../../services/brokerBridgeService';
  import {
    buildRiskSpecFromMt5Symbol,
    calculateLevelMetrics,
    calculateRemainingPartialAllocation,
    MAX_PARTIAL_LEVELS_PER_SIDE,
    resolvePartialVolumeFromPct,
  } from '../../services/brokerRiskCalculator';
  import PartialLevelPopover, { type PartialPopoverDraft } from './PartialLevelPopover.svelte';
  import BrokerProtectionModal from '../broker/BrokerProtectionModal.svelte';
  import {
    formatProtectionSummaryBadge,
    getProtectionReferenceLinesFromRule,
  } from '../../services/brokerProtectionHelper';
  import { tooltip } from '../../services/tooltipService';
  import { tr } from '../../i18n';

  interface Props {
    symbol: string;
    providerId?: string;
    visible: boolean;
    instantDrag: boolean;
    oneClickOrder: boolean;
    overlayTick: number;
    getCandles: () => Candle[];
    onDraggingChange?: (active: boolean) => void;
    onLog?: (msg: string, level?: 'info' | 'success' | 'warn') => void;
  }

  let {
    symbol,
    providerId = 'binance',
    visible,
    instantDrag,
    oneClickOrder,
    overlayTick,
    getCandles,
    onDraggingChange,
    onLog,
  }: Props = $props();

  let session = $state<BrokerSessionState>(brokerSessionStore.getSnapshot());
  let wrapperEl = $state<HTMLDivElement | null>(null);

  // Mode saklar [E | P] per posisi (default 'E' = Entire Position 100%)
  let positionModes = $state<Record<string, 'E' | 'P'>>({});

  type DragState =
    | { kind: 'pos-sl' | 'pos-tp'; pos: BrokerPositionItem; price: number; prevPrice: number; startClientY: number; moved: boolean }
    | { kind: 'entry-auto'; pos: BrokerPositionItem; mode: 'E' | 'P'; price: number; detectedKind: 'TP' | 'SL' | null; startClientY: number; moved: boolean }
    | { kind: 'partial-new'; pos: BrokerPositionItem; levelKind: 'TP' | 'SL'; price: number; startClientY: number; moved: boolean }
    | { kind: 'partial-move'; pos: BrokerPositionItem; level: BrokerPartialTpSlItem; price: number; prevPrice: number; startClientY: number; moved: boolean }
    | { kind: 'order'; order: BrokerOpenOrderItem; price: number; prevPrice: number; startClientY: number; moved: boolean }
    | { kind: 'draft-entry' | 'draft-sl' | 'draft-tp'; price: number; prevPrice: number; startClientY: number; moved: boolean };

  type PendingConfirm =
    | { kind: 'pos-sl'; pos: BrokerPositionItem; prevPrice: number; nextPrice: number; yPos: number }
    | { kind: 'pos-tp'; pos: BrokerPositionItem; prevPrice: number; nextPrice: number; yPos: number }
    | { kind: 'pos-bep'; pos: BrokerPositionItem; yPos: number }
    | { kind: 'pos-close'; pos: BrokerPositionItem; yPos: number }
    | { kind: 'clear-sl'; pos: BrokerPositionItem; yPos: number }
    | { kind: 'clear-tp'; pos: BrokerPositionItem; yPos: number }
    | { kind: 'partial-move'; pos: BrokerPositionItem; level: BrokerPartialTpSlItem; prevPrice: number; nextPrice: number; yPos: number }
    | { kind: 'partial-cancel'; pos: BrokerPositionItem; level: BrokerPartialTpSlItem; yPos: number }
    | { kind: 'order-move'; order: BrokerOpenOrderItem; prevPrice: number; nextPrice: number; yPos: number }
    | { kind: 'order-cancel'; order: BrokerOpenOrderItem; yPos: number };

  let drag = $state<DragState | null>(null);
  let pendingConfirm = $state<PendingConfirm | null>(null);
  let partialPopover = $state<PartialPopoverDraft | null>(null);
  let editingProtectionPos = $state<BrokerPositionItem | null>(null);
  let editingProtectionOrder = $state<BrokerOpenOrderItem | null>(null);
  let hoveredProtectionTicket = $state<string | null>(null);
  let isApplying = $state(false);
  let overlayError = $state<string | null>(null);

  const hoveredProtectionLines = $derived.by(() => {
    if (!hoveredProtectionTicket) return [];
    const rule = getProtection(hoveredProtectionTicket);
    if (!rule) return [];
    const pos = chartPositions.find((p) => p.id === hoveredProtectionTicket);
    if (pos) {
      const spec = getMt5Spec(pos.symbol);
      return getProtectionReferenceLinesFromRule({
        rule,
        side: pos.side,
        entryPrice: pos.entry_price,
        stopLoss: pos.stop_loss,
        point: spec?.point ?? null,
        digits: spec?.digits ?? 5,
      });
    }
    const ord = chartOrders.find((o) => o.order_id === hoveredProtectionTicket);
    if (ord) {
      const spec = getMt5Spec(ord.symbol);
      return getProtectionReferenceLinesFromRule({
        rule,
        side: ord.side,
        entryPrice: ord.price,
        stopLoss: ord.stop_loss,
        point: spec?.point ?? null,
        digits: spec?.digits ?? 5,
      });
    }
    return [];
  });

  // Optimistic override harga agar garis langsung menetap di titik baru saat dilepas
  // tanpa melompat balik ke harga lama selama menunggu ACK & polling snapshot broker.
  let optimisticPosSl = $state<Record<string, number | null>>({});
  let optimisticPosTp = $state<Record<string, number | null>>({});
  let optimisticPartialPrice = $state<Record<string, number>>({});
  let optimisticOrderPrice = $state<Record<string, number>>({});
  const optimisticTimers = new Map<string, ReturnType<typeof setTimeout>>();

  let rafMoveId: number | null = null;
  let queuedClientY: number | null = null;

  type OptimisticBucket = 'pos-sl' | 'pos-tp' | 'partial' | 'order';

  function clearOptimistic(bucket: OptimisticBucket, id: string) {
    const key = `${bucket}:${id}`;
    const t = optimisticTimers.get(key);
    if (t) {
      clearTimeout(t);
      optimisticTimers.delete(key);
    }
    if (bucket === 'pos-sl' && id in optimisticPosSl) {
      const next = { ...optimisticPosSl };
      delete next[id];
      optimisticPosSl = next;
    } else if (bucket === 'pos-tp' && id in optimisticPosTp) {
      const next = { ...optimisticPosTp };
      delete next[id];
      optimisticPosTp = next;
    } else if (bucket === 'partial' && id in optimisticPartialPrice) {
      const next = { ...optimisticPartialPrice };
      delete next[id];
      optimisticPartialPrice = next;
    } else if (bucket === 'order' && id in optimisticOrderPrice) {
      const next = { ...optimisticOrderPrice };
      delete next[id];
      optimisticOrderPrice = next;
    }
  }

  function setOptimistic(bucket: OptimisticBucket, id: string, value: number | null, ttlMs = 3500) {
    const key = `${bucket}:${id}`;
    const prevTimer = optimisticTimers.get(key);
    if (prevTimer) clearTimeout(prevTimer);

    if (bucket === 'pos-sl') {
      optimisticPosSl = { ...optimisticPosSl, [id]: value };
    } else if (bucket === 'pos-tp') {
      optimisticPosTp = { ...optimisticPosTp, [id]: value };
    } else if (bucket === 'partial' && value !== null) {
      optimisticPartialPrice = { ...optimisticPartialPrice, [id]: value };
    } else if (bucket === 'order' && value !== null) {
      optimisticOrderPrice = { ...optimisticOrderPrice, [id]: value };
    }

    const timer = setTimeout(() => {
      optimisticTimers.delete(key);
      clearOptimistic(bucket, id);
    }, ttlMs);
    optimisticTimers.set(key, timer);
  }

  function reconcileOptimisticOverrides(snap: BrokerSessionState) {
    const eqPrice = (a: number | null | undefined, b: number | null | undefined) => {
      const na = a && a > 0 ? a : null;
      const nb = b && b > 0 ? b : null;
      if (na === null && nb === null) return true;
      if (na === null || nb === null) return false;
      return Math.abs(na - nb) < 1e-6;
    };

    for (const [id, target] of Object.entries(optimisticPosSl)) {
      const pos = snap.positions.find((p) => p.id === id);
      if (!pos || eqPrice(pos.stop_loss, target)) clearOptimistic('pos-sl', id);
    }
    for (const [id, target] of Object.entries(optimisticPosTp)) {
      const pos = snap.positions.find((p) => p.id === id);
      if (!pos || eqPrice(pos.take_profit, target)) clearOptimistic('pos-tp', id);
    }
    for (const [id, target] of Object.entries(optimisticPartialPrice)) {
      const lv = snap.partialTpSl.find((l) => l.id === id);
      if (!lv || eqPrice(lv.trigger_price, target)) clearOptimistic('partial', id);
    }
    for (const [id, target] of Object.entries(optimisticOrderPrice)) {
      const ord = snap.openOrders.find((o) => o.order_id === id);
      if (!ord || eqPrice(ord.price, target)) clearOptimistic('order', id);
    }
  }

  onMount(() => {
    const unsub = brokerSessionStore.subscribe((snap) => {
      session = snap;
      reconcileOptimisticOverrides(snap);
    });
    return () => {
      unsub();
    };
  });

  onDestroy(() => {
    cancelScheduledDragFrame();
    for (const t of optimisticTimers.values()) clearTimeout(t);
    optimisticTimers.clear();
    onDraggingChange?.(false);
  });

  function cancelScheduledDragFrame() {
    if (rafMoveId !== null) {
      cancelAnimationFrame(rafMoveId);
      rafMoveId = null;
    }
    queuedClientY = null;
  }

  const cleanChartSymbol = $derived(
    resolveInstrumentIdentity(symbol, { activeVenue: providerId || session.selectedBroker || undefined }).symbol
  );

  function matchesChartSymbol(brokerSymbol: string): boolean {
    const b = brokerSymbol.trim();
    if (!b || !cleanChartSymbol) return false;
    if (providerId === 'mt5' || session.selectedBroker === 'mt5') {
      return b === cleanChartSymbol;
    }
    return b.toUpperCase() === cleanChartSymbol.toUpperCase();
  }

  const chartPositions = $derived(
    visible ? session.positions.filter((p) => matchesChartSymbol(p.symbol)) : []
  );
  const chartOrders = $derived(
    visible ? session.openOrders.filter((o) => matchesChartSymbol(o.symbol)) : []
  );
  const chartDraft = $derived(
    visible && session.draftPreview && matchesChartSymbol(session.draftPreview.symbol)
      ? session.draftPreview
      : null
  );

  function getPositionMode(posId: string): 'E' | 'P' {
    return positionModes[posId] ?? 'E';
  }

  function setPositionMode(posId: string, mode: 'E' | 'P') {
    positionModes = { ...positionModes, [posId]: mode };
  }

  function getMt5Spec(sym: string) {
    const clean = stripMt5Prefix(sym);
    return (
      session.symbolSpecs[clean] ??
      Object.values(session.symbolSpecs).find((s) => s.symbol.toLowerCase() === clean.toLowerCase())
    );
  }

  function getSpec(sym: string) {
    return buildRiskSpecFromMt5Symbol(getMt5Spec(sym));
  }

  function getProtection(ticket: string): BrokerProtectionRule | undefined {
    return session.protections.find((p) => p.ticket === ticket);
  }

  function getLabeledPositionPartials(posId: string): Array<{
    level: BrokerPartialTpSlItem;
    label: string;
    tone: 'bull' | 'bear';
  }> {
    const tps = session.partialTpSl
      .filter((lv) => lv.position_id === posId && lv.kind === 'TP' && lv.status !== 'DONE')
      .sort((a, b) => a.trigger_price - b.trigger_price)
      .map((level, idx) => ({ level, label: `TP${idx + 1}`, tone: 'bull' as const }));
    const sls = session.partialTpSl
      .filter((lv) => lv.position_id === posId && lv.kind === 'SL' && lv.status !== 'DONE')
      .sort((a, b) => a.trigger_price - b.trigger_price)
      .map((level, idx) => ({ level, label: `SL${idx + 1}`, tone: 'bear' as const }));
    return [...tps, ...sls];
  }

  function getMt5SymbolState(sym: string) {
    if (session.selectedBroker !== 'mt5' && providerId !== 'mt5') return null;
    // Baca session.symbolSpecs secara eksplisit agar reaktif di template Svelte 5
    void session.symbolSpecs;
    return brokerSessionStore.getMt5SymbolMarketStatus(sym);
  }

  function canCreatePartialLevel(posId: string, kind: 'TP' | 'SL'): boolean {
    const alloc = calculateRemainingPartialAllocation({
      levels: session.partialTpSl,
      positionId: posId,
      kind,
    });
    if (alloc.activeCount >= MAX_PARTIAL_LEVELS_PER_SIDE) {
      overlayError = `Maksimal ${MAX_PARTIAL_LEVELS_PER_SIDE} level Partial ${kind} per posisi.`;
      return false;
    }
    if (alloc.remainingPct <= 0) {
      overlayError = `Alokasi Partial ${kind} sudah penuh (100%). Klik garis lama untuk mengubah porsi.`;
      return false;
    }
    return true;
  }

  function resolveQuickBepPrice(pos: BrokerPositionItem): number {
    const prot = getProtection(pos.id);
    const offsetPts = prot?.bep_offset_pts ?? 0;
    const symSpec = getMt5Spec(pos.symbol);
    const point = symSpec?.point ?? 0;
    if (offsetPts > 0 && point > 0) {
      const raw = pos.side === 'LONG' ? pos.entry_price + offsetPts * point : pos.entry_price - offsetPts * point;
      const digits = symSpec?.digits ?? 5;
      return Number(raw.toFixed(digits));
    }
    return pos.entry_price;
  }

  function priceY(price: number): number | null {
    void overlayTick;
    const y = priceScaleOverlayController.getPriceY(price);
    return y !== null && y >= 0 ? y : null;
  }

  function formatPx(price: number): string {
    return priceScaleOverlayController.formatPriceWithQuote(price);
  }

  function formatSignedUsd(v: number): string {
    return `${v >= 0 ? '+' : '-'}$${Math.abs(v).toFixed(2)}`;
  }

  function snapClientYToPrice(clientY: number): number | null {
    const rawPrice = priceScaleOverlayController.getPriceFromClientY(clientY);
    if (rawPrice === null || rawPrice <= 0) return null;
    const rect = wrapperEl?.getBoundingClientRect();
    const localY = rect ? clientY - rect.top : clientY;
    const isMagnet = chartDrawingController.getSnapshot().snapMode !== 'off';
    const snapRes = findNearestOhlcPoint({
      targetPrice: rawPrice,
      targetY: localY,
      candles: getCandles(),
      getPriceY: (p) => priceScaleOverlayController.getPriceY(p),
      tolerancePx: 14,
      isMagnetActive: isMagnet,
      shiftKey: false,
      symbol,
    });
    return snapRes.price;
  }

  function detectTpOrSlByPrice(pos: BrokerPositionItem, price: number): 'TP' | 'SL' {
    if (pos.side === 'LONG') {
      return price >= pos.entry_price ? 'TP' : 'SL';
    }
    return price <= pos.entry_price ? 'TP' : 'SL';
  }

  function beginDrag(e: PointerEvent, next: DragState) {
    e.stopPropagation();
    e.preventDefault();
    pendingConfirm = null;
    partialPopover = null;
    overlayError = null;
    drag = next;
    onDraggingChange?.(true);
  }

  function stopPointerLeak(e: PointerEvent | MouseEvent) {
    e.stopPropagation();
  }

  function startPosDrag(e: PointerEvent, pos: BrokerPositionItem, kind: 'pos-sl' | 'pos-tp', initial: number) {
    if ((e.target as HTMLElement)?.closest('button')) {
      e.stopPropagation();
      return;
    }
    if (getMt5SymbolState(pos.symbol)?.state === 'CLOSED') {
      e.stopPropagation();
      return;
    }
    beginDrag(e, { kind, pos, price: initial, prevPrice: initial, startClientY: e.clientY, moved: false });
  }

  function startEntryTpSlHandle(e: PointerEvent, pos: BrokerPositionItem, targetKind: 'TP' | 'SL') {
    e.stopPropagation();
    if (getMt5SymbolState(pos.symbol)?.state === 'CLOSED') return;
    const mode = getPositionMode(pos.id);
    if (mode === 'P') {
      if (!canCreatePartialLevel(pos.id, targetKind)) return;
      beginDrag(e, {
        kind: 'partial-new',
        pos,
        levelKind: targetKind,
        price: pos.entry_price,
        startClientY: e.clientY,
        moved: false,
      });
      return;
    }

    const existing = targetKind === 'TP' ? (pos.take_profit ?? 0) : (pos.stop_loss ?? 0);
    beginDrag(e, {
      kind: targetKind === 'TP' ? 'pos-tp' : 'pos-sl',
      pos,
      price: existing > 0 ? existing : pos.entry_price,
      prevPrice: existing,
      startClientY: e.clientY,
      moved: false,
    });
  }

  function startEntryBodyDrag(e: PointerEvent, pos: BrokerPositionItem) {
    if ((e.target as HTMLElement)?.closest('button')) {
      e.stopPropagation();
      return;
    }
    if (getMt5SymbolState(pos.symbol)?.state === 'CLOSED') {
      e.stopPropagation();
      return;
    }
    const mode = getPositionMode(pos.id);
    beginDrag(e, {
      kind: 'entry-auto',
      pos,
      mode,
      price: pos.entry_price,
      detectedKind: null,
      startClientY: e.clientY,
      moved: false,
    });
  }

  function startPartialLineDrag(e: PointerEvent, pos: BrokerPositionItem, level: BrokerPartialTpSlItem) {
    if ((e.target as HTMLElement)?.closest('button')) {
      e.stopPropagation();
      return;
    }
    if (getMt5SymbolState(pos.symbol)?.state === 'CLOSED') {
      e.stopPropagation();
      return;
    }
    beginDrag(e, {
      kind: 'partial-move',
      pos,
      level,
      price: level.trigger_price,
      prevPrice: level.trigger_price,
      startClientY: e.clientY,
      moved: false,
    });
  }

  function startOrderDrag(e: PointerEvent, order: BrokerOpenOrderItem) {
    if ((e.target as HTMLElement)?.closest('button')) {
      e.stopPropagation();
      return;
    }
    if (getMt5SymbolState(order.symbol)?.state === 'CLOSED') {
      e.stopPropagation();
      return;
    }
    beginDrag(e, {
      kind: 'order',
      order,
      price: order.price,
      prevPrice: order.price,
      startClientY: e.clientY,
      moved: false,
    });
  }

  function startDraftDrag(e: PointerEvent, kind: 'draft-entry' | 'draft-sl' | 'draft-tp', initial: number) {
    if ((e.target as HTMLElement)?.closest('button') && kind === 'draft-entry') {
      e.stopPropagation();
      return;
    }
    beginDrag(e, { kind, price: initial, prevPrice: initial, startClientY: e.clientY, moved: false });
  }

  function applyDragClientY(clientY: number) {
    if (!drag) return;
    const nextPx = snapClientYToPrice(clientY);
    if (nextPx === null) return;
    const moved = drag.moved || Math.abs(clientY - drag.startClientY) >= 4;

    if (drag.kind === 'entry-auto') {
      const detectedKind = moved ? detectTpOrSlByPrice(drag.pos, nextPx) : null;
      drag = { ...drag, price: nextPx, detectedKind, moved };
      return;
    }

    drag = { ...drag, price: nextPx, moved };
    if (drag.kind === 'draft-entry') {
      brokerSessionStore.updateDraftFromChart({ entryPrice: nextPx });
    } else if (drag.kind === 'draft-sl') {
      brokerSessionStore.updateDraftFromChart({ stopLoss: nextPx });
    } else if (drag.kind === 'draft-tp') {
      brokerSessionStore.updateDraftFromChart({ takeProfit: nextPx });
    }
  }

  function handleWindowPointerMove(e: PointerEvent) {
    if (!drag) return;
    e.preventDefault();
    queuedClientY = e.clientY;
    if (rafMoveId === null) {
      rafMoveId = requestAnimationFrame(() => {
        rafMoveId = null;
        if (queuedClientY !== null) {
          applyDragClientY(queuedClientY);
          queuedClientY = null;
        }
      });
    }
  }

  async function handleWindowPointerUp() {
    if (!drag) return;
    const pendingY = queuedClientY;
    cancelScheduledDragFrame();
    if (pendingY !== null) {
      applyDragClientY(pendingY);
    }

    const finished = drag;
    drag = null;
    onDraggingChange?.(false);

    if (finished.kind === 'draft-entry' || finished.kind === 'draft-sl' || finished.kind === 'draft-tp') {
      return;
    }

    // Klik pada pill garis Partial (< 4px) -> buka mini-popover edit persentase / hapus
    if (finished.kind === 'partial-move' && !finished.moved) {
      const y = priceY(finished.level.trigger_price) ?? 120;
      partialPopover = {
        pos: finished.pos,
        kind: finished.level.kind,
        triggerPrice: finished.level.trigger_price,
        yPos: y,
        editingLevel: finished.level,
      };
      return;
    }

    if (!finished.moved) {
      return;
    }

    const y = priceY(finished.price) ?? 120;

    if (finished.kind === 'entry-auto') {
      const targetKind = finished.detectedKind ?? detectTpOrSlByPrice(finished.pos, finished.price);
      if (finished.mode === 'P') {
        if (!canCreatePartialLevel(finished.pos.id, targetKind)) return;
        partialPopover = {
          pos: finished.pos,
          kind: targetKind,
          triggerPrice: finished.price,
          yPos: y,
          editingLevel: null,
        };
        return;
      }

      const prevPrice = targetKind === 'TP' ? (finished.pos.take_profit ?? 0) : (finished.pos.stop_loss ?? 0);
      if (instantDrag) {
        await applyPositionSlTp(
          finished.pos,
          targetKind === 'SL' ? finished.price : undefined,
          targetKind === 'TP' ? finished.price : undefined
        );
      } else {
        pendingConfirm = {
          kind: targetKind === 'TP' ? 'pos-tp' : 'pos-sl',
          pos: finished.pos,
          prevPrice,
          nextPrice: finished.price,
          yPos: y,
        };
      }
      return;
    }

    if (finished.kind === 'partial-new') {
      partialPopover = {
        pos: finished.pos,
        kind: finished.levelKind,
        triggerPrice: finished.price,
        yPos: y,
        editingLevel: null,
      };
      return;
    }

    if (finished.kind === 'partial-move') {
      if (Math.abs(finished.price - finished.prevPrice) < 1e-8) return;
      if (instantDrag) {
        await applyMovePartialLevel(finished.pos, finished.level, finished.price);
      } else {
        pendingConfirm = {
          kind: 'partial-move',
          pos: finished.pos,
          level: finished.level,
          prevPrice: finished.prevPrice,
          nextPrice: finished.price,
          yPos: y,
        };
      }
      return;
    }

    if (Math.abs(finished.price - finished.prevPrice) < 1e-8) {
      return;
    }

    if (finished.kind === 'pos-sl' || finished.kind === 'pos-tp') {
      if (instantDrag) {
        await applyPositionSlTp(
          finished.pos,
          finished.kind === 'pos-sl' ? finished.price : undefined,
          finished.kind === 'pos-tp' ? finished.price : undefined
        );
      } else {
        pendingConfirm = {
          kind: finished.kind,
          pos: finished.pos,
          prevPrice: finished.prevPrice,
          nextPrice: finished.price,
          yPos: y,
        };
      }
    } else if (finished.kind === 'order') {
      if (instantDrag) {
        await applyMovePendingOrder(finished.order, finished.price);
      } else {
        pendingConfirm = {
          kind: 'order-move',
          order: finished.order,
          prevPrice: finished.prevPrice,
          nextPrice: finished.price,
          yPos: y,
        };
      }
    }
  }

  function handleKeyDown(e: KeyboardEvent) {
    if (isEditableElement(e.target)) return;
    if (drag && e.key === 'Escape') {
      e.preventDefault();
      cancelScheduledDragFrame();
      if (drag.kind === 'draft-entry') {
        brokerSessionStore.updateDraftFromChart({ entryPrice: drag.prevPrice });
      } else if (drag.kind === 'draft-sl') {
        brokerSessionStore.updateDraftFromChart({ stopLoss: drag.prevPrice });
      } else if (drag.kind === 'draft-tp') {
        brokerSessionStore.updateDraftFromChart({ takeProfit: drag.prevPrice });
      }
      drag = null;
      onDraggingChange?.(false);
      return;
    }
    if (pendingConfirm) {
      if (e.key === 'Escape') {
        e.preventDefault();
        pendingConfirm = null;
      } else if (e.key === 'Enter') {
        e.preventDefault();
        void executePendingConfirm();
      }
    } else if (partialPopover && e.key === 'Escape') {
      e.preventDefault();
      partialPopover = null;
    }
  }

  async function applyPositionSlTp(pos: BrokerPositionItem, nextSl?: number, nextTp?: number) {
    isApplying = true;
    overlayError = null;
    if (nextSl !== undefined) {
      setOptimistic('pos-sl', pos.id, nextSl > 0 ? nextSl : null);
    }
    if (nextTp !== undefined) {
      setOptimistic('pos-tp', pos.id, nextTp > 0 ? nextTp : null);
    }
    try {
      const sl = nextSl !== undefined ? nextSl : (pos.stop_loss ?? 0);
      const tp = nextTp !== undefined ? nextTp : (pos.take_profit ?? 0);
      const resp = await modifyManualBrokerPosition(session.selectedBroker, pos.symbol, pos.id, sl, tp);
      onLog?.(resp.message, 'success');
      await brokerSessionStore.refreshAccount(false);
    } catch (err) {
      if (nextSl !== undefined) clearOptimistic('pos-sl', pos.id);
      if (nextTp !== undefined) clearOptimistic('pos-tp', pos.id);
      const msg = localizeBrokerBridgeError(err);
      overlayError = msg;
      onLog?.(`Gagal ubah SL/TP di chart: ${msg}`, 'warn');
    } finally {
      isApplying = false;
    }
  }

  async function applyMovePendingOrder(order: BrokerOpenOrderItem, nextPrice: number) {
    isApplying = true;
    overlayError = null;
    setOptimistic('order', order.order_id, nextPrice);
    try {
      const resp = await modifyPendingBrokerOrder({
        broker_id: session.selectedBroker,
        symbol: order.symbol,
        order_id: order.order_id,
        side: order.side,
        order_type: order.order_type,
        quantity: order.quantity,
        price: nextPrice,
        stop_loss: order.stop_loss ?? null,
        take_profit: order.take_profit ?? null,
      });
      onLog?.(resp.message, 'success');
      await brokerSessionStore.refreshAccount(false);
    } catch (err) {
      clearOptimistic('order', order.order_id);
      const msg = localizeBrokerBridgeError(err);
      overlayError = msg;
      onLog?.(`Gagal geser pending order: ${msg}`, 'warn');
    } finally {
      isApplying = false;
    }
  }

  async function applyUpsertPartialLevel(payload: {
    pos: BrokerPositionItem;
    kind: 'TP' | 'SL';
    levelId: string | null;
    triggerPrice: number;
    quantity: number;
    percentage: number;
    bepAfterHit: boolean;
  }) {
    isApplying = true;
    overlayError = null;
    try {
      const resp = await upsertBrokerPartialTpSl({
        broker_id: session.selectedBroker,
        position_id: payload.pos.id,
        symbol: payload.pos.symbol,
        side: payload.pos.side,
        kind: payload.kind,
        level_id: payload.levelId,
        trigger_price: payload.triggerPrice,
        quantity: payload.quantity,
        percentage: payload.percentage,
        bep_after_hit: payload.bepAfterHit,
      });
      partialPopover = null;
      onLog?.(resp.message, 'success');
      await brokerSessionStore.refreshAccount(false);
    } catch (err) {
      const msg = localizeBrokerBridgeError(err);
      overlayError = msg;
      onLog?.(`Gagal simpan Partial ${payload.kind}: ${msg}`, 'warn');
    } finally {
      isApplying = false;
    }
  }

  async function applyMovePartialLevel(
    pos: BrokerPositionItem,
    level: BrokerPartialTpSlItem,
    nextPrice: number
  ) {
    isApplying = true;
    overlayError = null;
    setOptimistic('partial', level.id, nextPrice);
    try {
      const resp = await modifyBrokerPartialTpSlPrice({
        broker_id: session.selectedBroker,
        position_id: pos.id,
        symbol: pos.symbol,
        side: pos.side,
        kind: level.kind,
        level_id: level.id,
        trigger_price: nextPrice,
        quantity: level.quantity,
        percentage: level.percentage,
        bep_after_hit: Boolean(level.bep_after_hit),
      });
      onLog?.(resp.message, 'success');
      await brokerSessionStore.refreshAccount(false);
    } catch (err) {
      clearOptimistic('partial', level.id);
      const msg = localizeBrokerBridgeError(err);
      overlayError = msg;
      onLog?.(`Gagal geser Partial ${level.kind}: ${msg}`, 'warn');
    } finally {
      isApplying = false;
    }
  }

  async function applyCancelPartialLevel(level: BrokerPartialTpSlItem) {
    isApplying = true;
    overlayError = null;
    try {
      const resp = await cancelBrokerPartialTpSl({
        broker_id: session.selectedBroker,
        position_id: level.position_id,
        symbol: level.symbol,
        level_id: level.id,
      });
      partialPopover = null;
      onLog?.(resp.message, 'info');
      await brokerSessionStore.refreshAccount(false);
    } catch (err) {
      const msg = localizeBrokerBridgeError(err);
      overlayError = msg;
      onLog?.(`Gagal hapus Partial ${level.kind}: ${msg}`, 'warn');
    } finally {
      isApplying = false;
    }
  }

  async function executePendingConfirm() {
    if (!pendingConfirm || isApplying) return;
    const act = pendingConfirm;
    pendingConfirm = null;
    if (act.kind === 'pos-sl') {
      await applyPositionSlTp(act.pos, act.nextPrice, undefined);
    } else if (act.kind === 'pos-tp') {
      await applyPositionSlTp(act.pos, undefined, act.nextPrice);
    } else if (act.kind === 'pos-bep') {
      await applyPositionSlTp(act.pos, resolveQuickBepPrice(act.pos), undefined);
    } else if (act.kind === 'clear-sl') {
      await applyPositionSlTp(act.pos, 0, undefined);
    } else if (act.kind === 'clear-tp') {
      await applyPositionSlTp(act.pos, undefined, 0);
    } else if (act.kind === 'partial-move') {
      await applyMovePartialLevel(act.pos, act.level, act.nextPrice);
    } else if (act.kind === 'partial-cancel') {
      await applyCancelPartialLevel(act.level);
    } else if (act.kind === 'order-move') {
      await applyMovePendingOrder(act.order, act.nextPrice);
    } else if (act.kind === 'pos-close') {
      isApplying = true;
      try {
        const resp = await closeManualBrokerPosition(
          session.selectedBroker,
          act.pos.symbol,
          act.pos.id,
          act.pos.side,
          act.pos.size
        );
        onLog?.(resp.message, 'success');
        await brokerSessionStore.refreshAccount(false);
      } catch (err) {
        const msg = localizeBrokerBridgeError(err);
        overlayError = msg;
        onLog?.(`Gagal tutup posisi: ${msg}`, 'warn');
      } finally {
        isApplying = false;
      }
    } else if (act.kind === 'order-cancel') {
      isApplying = true;
      try {
        const msg = await cancelManualBrokerOrder(session.selectedBroker, act.order.symbol, act.order.order_id);
        onLog?.(msg, 'info');
        await brokerSessionStore.refreshAccount(false);
      } catch (err) {
        const msg = localizeBrokerBridgeError(err);
        overlayError = msg;
        onLog?.(`Gagal batalkan order: ${msg}`, 'warn');
      } finally {
        isApplying = false;
      }
    }
  }

  function requestClickAction(action: PendingConfirm) {
    overlayError = null;
    partialPopover = null;
    if (oneClickOrder) {
      pendingConfirm = action;
      void executePendingConfirm();
    } else {
      pendingConfirm = action;
    }
  }

  function confirmSummaryText(c: PendingConfirm): string {
    if (c.kind === 'pos-sl') return `Ubah SL: ${c.prevPrice > 0 ? formatPx(c.prevPrice) : 'Baru'} → ${formatPx(c.nextPrice)}?`;
    if (c.kind === 'pos-tp') return `Ubah TP: ${c.prevPrice > 0 ? formatPx(c.prevPrice) : 'Baru'} → ${formatPx(c.nextPrice)}?`;
    if (c.kind === 'pos-bep') {
      const bepPx = resolveQuickBepPrice(c.pos);
      return `Quick BEP: geser SL ke ${formatPx(bepPx)}?`;
    }
    if (c.kind === 'pos-close') return `Tutup posisi ${c.pos.side} ${c.pos.size} ${c.pos.symbol}?`;
    if (c.kind === 'clear-sl') return `Hapus Stop Loss ${c.pos.symbol}?`;
    if (c.kind === 'clear-tp') return `Hapus Take Profit ${c.pos.symbol}?`;
    if (c.kind === 'partial-move') {
      return `Geser Partial ${c.level.kind} (${c.level.percentage}%): ${formatPx(c.prevPrice)} → ${formatPx(c.nextPrice)}?`;
    }
    if (c.kind === 'partial-cancel') {
      return `Hapus Partial ${c.level.kind} (${c.level.percentage}%) @ ${formatPx(c.level.trigger_price)}?`;
    }
    if (c.kind === 'order-move') return `Geser ${c.order.side} ${c.order.order_type}: ${formatPx(c.prevPrice)} → ${formatPx(c.nextPrice)}?`;
    return `Batalkan ${c.order.side} ${c.order.order_type} ${c.order.symbol}?`;
  }
</script>

<svelte:window
  onkeydown={handleKeyDown}
  onpointermove={handleWindowPointerMove}
  onpointerup={handleWindowPointerUp}
  onpointercancel={handleWindowPointerUp}
/>

{#if visible}
  <div class="trading-overlay-root {drag ? 'is-dragging-overlay' : ''}" bind:this={wrapperEl}>
    <!-- Garis Preview Draft Order -->
    {#if chartDraft}
      {@const yEntry = priceY(chartDraft.entryPrice)}
      {@const draftSpec = getSpec(chartDraft.symbol)}
      {@const draftSide = chartDraft.side === 'BUY' ? 'LONG' : 'SHORT'}
      {#if yEntry !== null}
        <div class="t-line draft-entry {drag?.kind === 'draft-entry' ? 'is-dragging' : ''}" style="top: {yEntry}px;">
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div
            class="t-pill draft line-handle mono-nums"
            onpointerdown={(e) => startDraftDrag(e, 'draft-entry', chartDraft.entryPrice)}
            onmousedown={stopPointerLeak}
            title={$tr('Seret untuk ubah harga entry di form Order', 'Seret untuk ubah harga entry di form Order', 'Drag to adjust entry price in Order ticket')}
          >
            <span class="tag-cyan">PREVIEW {chartDraft.side} {chartDraft.orderType}</span>
            <span>{chartDraft.quantity > 0 ? chartDraft.quantity : '--'}</span>
            {#if chartDraft.riskUsd}
              <span class="dim">Risk ${chartDraft.riskUsd.toFixed(0)}{chartDraft.rrMultiple ? ` · ${chartDraft.rrMultiple}R` : ''}</span>
            {/if}
            <button
              type="button"
              class="pill-drag-chip bull"
              onpointerdown={(e) => startDraftDrag(e, 'draft-tp', chartDraft.takeProfit || chartDraft.entryPrice)}
              onmousedown={stopPointerLeak}
              use:tooltip={{ label: 'Tarik untuk pasang atau ubah Preview TP', placement: 'top' }}
            >TP↕</button>
            <button
              type="button"
              class="pill-drag-chip bear"
              onpointerdown={(e) => startDraftDrag(e, 'draft-sl', chartDraft.stopLoss || chartDraft.entryPrice)}
              onmousedown={stopPointerLeak}
              use:tooltip={{ label: 'Tarik untuk pasang atau ubah Preview SL', placement: 'top' }}
            >SL↕</button>
            <span class="drag-grip">↕</span>
          </div>
          <span class="axis-tag cyan mono-nums">{formatPx(chartDraft.entryPrice)}</span>
        </div>
      {/if}
      {#if chartDraft.stopLoss && chartDraft.stopLoss > 0}
        {@const yDraftSl = priceY(chartDraft.stopLoss)}
        {@const draftSlMetrics = chartDraft.quantity > 0
          ? calculateLevelMetrics({
              side: draftSide,
              entryPrice: chartDraft.entryPrice,
              levelPrice: chartDraft.stopLoss,
              quantity: chartDraft.quantity,
              referenceSlPrice: chartDraft.stopLoss,
              spec: draftSpec,
            })
          : null}
        {#if yDraftSl !== null}
          <div class="t-line draft-sl {drag?.kind === 'draft-sl' ? 'is-dragging' : ''}" style="top: {yDraftSl}px;">
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <div
              class="t-pill sl line-handle mono-nums"
              onpointerdown={(e) => startDraftDrag(e, 'draft-sl', chartDraft.stopLoss!)}
              onmousedown={stopPointerLeak}
              title={$tr('Seret untuk ubah Stop Loss di form Order', 'Seret untuk ubah Stop Loss di form Order', 'Drag to adjust Stop Loss in Order ticket')}
            >
              <span class="tag-bear">PREVIEW SL</span>
              {#if draftSlMetrics}
                <span>{formatSignedUsd(draftSlMetrics.usdDelta)}{draftSlMetrics.usdDelta >= 0 ? ' (LOCK)' : ' (-1.0R)'}</span>
              {/if}
              <span class="drag-grip">↕</span>
            </div>
            <span class="axis-tag bear mono-nums">{formatPx(chartDraft.stopLoss)}</span>
          </div>
        {/if}
      {/if}
      {#if chartDraft.takeProfit && chartDraft.takeProfit > 0}
        {@const yDraftTp = priceY(chartDraft.takeProfit)}
        {@const draftTpMetrics = chartDraft.quantity > 0
          ? calculateLevelMetrics({
              side: draftSide,
              entryPrice: chartDraft.entryPrice,
              levelPrice: chartDraft.takeProfit,
              quantity: chartDraft.quantity,
              referenceSlPrice: chartDraft.stopLoss,
              spec: draftSpec,
            })
          : null}
        {#if yDraftTp !== null}
          <div class="t-line draft-tp {drag?.kind === 'draft-tp' ? 'is-dragging' : ''}" style="top: {yDraftTp}px;">
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <div
              class="t-pill tp line-handle mono-nums"
              onpointerdown={(e) => startDraftDrag(e, 'draft-tp', chartDraft.takeProfit!)}
              onmousedown={stopPointerLeak}
              title={$tr('Seret untuk ubah Take Profit di form Order', 'Seret untuk ubah Take Profit di form Order', 'Drag to adjust Take Profit in Order ticket')}
            >
              <span class="tag-bull">PREVIEW TP</span>
              {#if draftTpMetrics}
                <span>{formatSignedUsd(draftTpMetrics.usdDelta)}{draftTpMetrics.rMultiple !== null ? ` (${draftTpMetrics.rMultiple >= 0 ? '+' : ''}${draftTpMetrics.rMultiple}R)` : ''}</span>
              {/if}
              <span class="drag-grip">↕</span>
            </div>
            <span class="axis-tag bull mono-nums">{formatPx(chartDraft.takeProfit)}</span>
          </div>
        {/if}
      {/if}

      <!-- Garis Referensi Tipis Trigger BEP / Trail Saat Menyusun Draft Order -->
      {#if chartDraft.protectionPreview?.bepTriggerPrice}
        {@const yDraftBep = priceY(chartDraft.protectionPreview.bepTriggerPrice)}
        {#if yDraftBep !== null}
          <div class="t-line prot-ref-line" style="top: {yDraftBep}px;">
            <span class="prot-ref-chip mono-nums">BEP Trigger @ {formatPx(chartDraft.protectionPreview.bepTriggerPrice)}</span>
          </div>
        {/if}
      {/if}
      {#if chartDraft.protectionPreview?.trailActPrice}
        {@const yDraftTrail = priceY(chartDraft.protectionPreview.trailActPrice)}
        {#if yDraftTrail !== null}
          <div class="t-line prot-ref-line trail" style="top: {yDraftTrail}px;">
            <span class="prot-ref-chip mono-nums">Trail Start @ {formatPx(chartDraft.protectionPreview.trailActPrice)}</span>
          </div>
        {/if}
      {/if}
    {/if}

    <!-- Garis Referensi Tipis Trigger BEP / Trail Saat Hover Badge 🛡️ -->
    {#each hoveredProtectionLines as refLine (`${hoveredProtectionTicket}-${refLine.kind}`)}
      {@const yRef = priceY(refLine.price)}
      {#if yRef !== null}
        <div class="t-line prot-ref-line {refLine.kind === 'trail' ? 'trail' : ''}" style="top: {yRef}px;">
          <span class="prot-ref-chip mono-nums">{refLine.label} @ {formatPx(refLine.price)}</span>
        </div>
      {/if}
    {/each}

    <!-- Garis Referensi Tipis Trigger BEP / Trail Saat Edit Proteksi di Modal -->
    {#if session.activeProtectionPreview && matchesChartSymbol(session.activeProtectionPreview.symbol) && hoveredProtectionTicket !== session.activeProtectionPreview.ticket}
      {@const actPrev = session.activeProtectionPreview}
      {#if actPrev.bepTriggerPrice}
        {@const yModBep = priceY(actPrev.bepTriggerPrice)}
        {#if yModBep !== null}
          <div class="t-line prot-ref-line" style="top: {yModBep}px;">
            <span class="prot-ref-chip mono-nums">BEP Trigger @ {formatPx(actPrev.bepTriggerPrice)}</span>
          </div>
        {/if}
      {/if}
      {#if actPrev.trailActPrice}
        {@const yModTrail = priceY(actPrev.trailActPrice)}
        {#if yModTrail !== null}
          <div class="t-line prot-ref-line trail" style="top: {yModTrail}px;">
            <span class="prot-ref-chip mono-nums">Trail Start @ {formatPx(actPrev.trailActPrice)}</span>
          </div>
        {/if}
      {/if}
    {/if}

    <!-- Posisi Terbuka & Garis Entire SL/TP + Multi-Level Partial TP/SL -->
    {#each chartPositions as pos (pos.id)}
      {@const yEntry = priceY(pos.entry_price)}
      {@const prot = getProtection(pos.id)}
      {@const spec = getSpec(pos.symbol)}
      {@const mode = getPositionMode(pos.id)}
      {@const mt5State = getMt5SymbolState(pos.symbol)}
      {@const isMarketClosed = mt5State?.state === 'CLOSED'}
      {@const partialEntries = getLabeledPositionPartials(pos.id)}
      {@const hasPartials = partialEntries.length > 0}
      {@const hasPartialTp = partialEntries.some((p) => p.level.kind === 'TP')}
      {@const autoDragE = drag && drag.kind === 'entry-auto' && drag.pos.id === pos.id && drag.mode === 'E' && drag.moved ? drag : null}
      {@const autoDragP = drag && drag.kind === 'entry-auto' && drag.pos.id === pos.id && drag.mode === 'P' && drag.moved ? drag : null}
      {@const activeSlDrag = drag && drag.kind === 'pos-sl' && drag.pos.id === pos.id ? drag.price : autoDragE?.detectedKind === 'SL' ? autoDragE.price : null}
      {@const activeTpDrag = drag && drag.kind === 'pos-tp' && drag.pos.id === pos.id ? drag.price : autoDragE?.detectedKind === 'TP' ? autoDragE.price : null}
      {@const confirmSlPreview = pendingConfirm && pendingConfirm.kind === 'pos-sl' && pendingConfirm.pos.id === pos.id ? pendingConfirm.nextPrice : null}
      {@const confirmTpPreview = pendingConfirm && pendingConfirm.kind === 'pos-tp' && pendingConfirm.pos.id === pos.id ? pendingConfirm.nextPrice : null}
      {@const hasOptSl = pos.id in optimisticPosSl}
      {@const hasOptTp = pos.id in optimisticPosTp}
      {@const displaySl = activeSlDrag ?? confirmSlPreview ?? (hasOptSl ? optimisticPosSl[pos.id] : (pos.stop_loss ?? null))}
      {@const displayTp = activeTpDrag ?? confirmTpPreview ?? (hasOptTp ? optimisticPosTp[pos.id] : (pos.take_profit ?? null))}
      {@const activeNewPartial = drag && drag.kind === 'partial-new' && drag.pos.id === pos.id && drag.moved
        ? { kind: drag.levelKind, price: drag.price }
        : autoDragP && autoDragP.detectedKind
          ? { kind: autoDragP.detectedKind, price: autoDragP.price }
          : null}

      {#if yEntry !== null}
        <div class="t-line entry {pos.side === 'LONG' ? 'bull' : 'bear'}" style="top: {yEntry}px;">
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div
            class="t-pill entry {isMarketClosed ? 'is-locked' : 'entry-draggable'} mono-nums"
            onpointerdown={(e) => startEntryBodyDrag(e, pos)}
            onmousedown={stopPointerLeak}
            title={isMarketClosed ? mt5State?.reason : 'Tarik dari garis entry ke atas atau bawah untuk pasang TP/SL (Mode E = 100%, Mode P = Partial)'}
          >
            <span class={pos.side === 'LONG' ? 'tag-bull' : 'tag-bear'}>{pos.side} {pos.size}</span>
            <span class="pnl-chip {pos.unrealized_pnl >= 0 ? 'bull' : 'bear'}">
              {formatSignedUsd(pos.unrealized_pnl)}
            </span>

            {#if isMarketClosed}
              <span class="mkt-closed-chip" title={mt5State?.reason}>CLOSED</span>
            {:else}
              <!-- Saklar Kompak [E | P] langsung di Garis Entry -->
              <div class="ep-toggle" role="group" aria-label="Mode TP/SL Entire vs Partial">
                <button
                  type="button"
                  class="ep-btn {mode === 'E' ? 'active' : ''}"
                  aria-pressed={mode === 'E'}
                  onpointerdown={stopPointerLeak}
                  onmousedown={stopPointerLeak}
                  onclick={(e) => {
                    e.stopPropagation();
                    setPositionMode(pos.id, 'E');
                  }}
                  use:tooltip={{ label: 'Mode E: Entire Position (TP/SL 100% posisi)', placement: 'top' }}
                >E</button>
                <button
                  type="button"
                  class="ep-btn {mode === 'P' ? 'active' : ''}"
                  aria-pressed={mode === 'P'}
                  onpointerdown={stopPointerLeak}
                  onmousedown={stopPointerLeak}
                  onclick={(e) => {
                    e.stopPropagation();
                    setPositionMode(pos.id, 'P');
                  }}
                  use:tooltip={{ label: 'Mode P: Partial Position (multi-level hingga 5 TP & 5 SL)', placement: 'top' }}
                >P</button>
              </div>

              <!-- Handle Drag TP & SL selalu siap tarik -->
              <button
                type="button"
                class="pill-drag-chip bull"
                onpointerdown={(e) => startEntryTpSlHandle(e, pos, 'TP')}
                onmousedown={stopPointerLeak}
                use:tooltip={{ label: mode === 'P' ? 'Tarik keluar untuk tambah level Partial TP baru' : 'Tarik keluar untuk pasang atau geser TP seluruh posisi', placement: 'top' }}
              >TP↕</button>
              <button
                type="button"
                class="pill-drag-chip bear"
                onpointerdown={(e) => startEntryTpSlHandle(e, pos, 'SL')}
                onmousedown={stopPointerLeak}
                use:tooltip={{ label: mode === 'P' ? 'Tarik keluar untuk tambah level Partial SL baru' : 'Tarik keluar untuk pasang atau geser SL seluruh posisi', placement: 'top' }}
              >SL↕</button>
            {/if}

            {#if prot && (prot.bep_enabled || prot.trail_enabled || prot.partial_enabled)}
              <button
                type="button"
                class="prot-badge-btn"
                onpointerdown={stopPointerLeak}
                onmousedown={stopPointerLeak}
                onmouseenter={() => (hoveredProtectionTicket = pos.id)}
                onmouseleave={() => {
                  if (hoveredProtectionTicket === pos.id) hoveredProtectionTicket = null;
                }}
                onclick={(e) => {
                  e.stopPropagation();
                  editingProtectionOrder = null;
                  editingProtectionPos = pos;
                }}
                use:tooltip={{ label: `Proteksi EA: ${formatProtectionSummaryBadge(prot)} (Klik edit)`, placement: 'top' }}
              >
                <Shield size={9} />
                <span>{prot.bep_enabled && prot.bep_done ? 'BEP✓ ' : ''}{formatProtectionSummaryBadge(prot)}</span>
              </button>
            {/if}

            <button
              type="button"
              class="pill-act-btn"
              disabled={isMarketClosed}
              onpointerdown={stopPointerLeak}
              onmousedown={stopPointerLeak}
              onclick={() => requestClickAction({ kind: 'pos-bep', pos, yPos: yEntry })}
              use:tooltip={{ label: isMarketClosed ? (mt5State?.reason || 'Market Closed') : 'Quick BEP: pindahkan SL ke harga Entry', placement: 'top' }}
            >BEP</button>
            <button
              type="button"
              class="pill-close-btn"
              disabled={isMarketClosed}
              aria-label="Tutup posisi {pos.symbol}"
              onpointerdown={stopPointerLeak}
              onmousedown={stopPointerLeak}
              onclick={() => requestClickAction({ kind: 'pos-close', pos, yPos: yEntry })}
              use:tooltip={{ label: isMarketClosed ? (mt5State?.reason || 'Market Closed') : 'Tutup posisi', placement: 'top' }}
            ><X size={10} /></button>
          </div>
          <span class="axis-tag primary mono-nums">{formatPx(pos.entry_price)}</span>
        </div>
      {/if}

      <!-- Garis Entire TP (Mode E) -->
      {#if displayTp && displayTp > 0}
        {@const yTp = priceY(displayTp)}
        {@const tpMetrics = calculateLevelMetrics({
          side: pos.side,
          entryPrice: pos.entry_price,
          levelPrice: displayTp,
          quantity: pos.size,
          referenceSlPrice: displaySl,
          spec,
        })}
        {#if yTp !== null}
          <div class="t-line tp {activeTpDrag ? 'is-dragging' : ''}" style="top: {yTp}px;">
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <div
              class="t-pill tp {isMarketClosed ? 'is-locked' : 'line-handle'} mono-nums"
              onpointerdown={(e) => startPosDrag(e, pos, 'pos-tp', displayTp)}
              onmousedown={stopPointerLeak}
              title={isMarketClosed ? mt5State?.reason : 'Seret untuk mengubah Take Profit seluruh posisi'}
            >
              <span class="tag-bull">{hasPartials ? 'TP (All)' : 'TP'}</span>
              <span>{formatSignedUsd(tpMetrics.usdDelta)}{tpMetrics.rMultiple !== null ? ` (${tpMetrics.rMultiple >= 0 ? '+' : ''}${tpMetrics.rMultiple}R)` : ''}</span>
              {#if !isMarketClosed}
                <span class="drag-grip">↕</span>
                <button
                  type="button"
                  class="pill-close-btn"
                  aria-label="Hapus Take Profit {pos.symbol}"
                  onpointerdown={stopPointerLeak}
                  onmousedown={stopPointerLeak}
                  onclick={() => requestClickAction({ kind: 'clear-tp', pos, yPos: yTp })}
                  use:tooltip={{ label: 'Hapus TP', placement: 'top' }}
                ><X size={9} /></button>
              {/if}
            </div>
            <span class="axis-tag bull mono-nums">{formatPx(displayTp)}</span>
          </div>
        {/if}
      {/if}

      <!-- Garis Entire SL (Mode E) -->
      {#if displaySl && displaySl > 0}
        {@const ySl = priceY(displaySl)}
        {@const slMetrics = calculateLevelMetrics({
          side: pos.side,
          entryPrice: pos.entry_price,
          levelPrice: displaySl,
          quantity: pos.size,
          referenceSlPrice: displaySl,
          spec,
        })}
        {#if ySl !== null}
          <div class="t-line sl {activeSlDrag ? 'is-dragging' : ''}" style="top: {ySl}px;">
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <div
              class="t-pill sl {isMarketClosed ? 'is-locked' : 'line-handle'} mono-nums"
              onpointerdown={(e) => startPosDrag(e, pos, 'pos-sl', displaySl)}
              onmousedown={stopPointerLeak}
              title={isMarketClosed ? mt5State?.reason : 'Seret untuk mengubah Stop Loss seluruh posisi'}
            >
              <span class="tag-bear">{hasPartials ? 'SL (All)' : 'SL'}</span>
              <span>{formatSignedUsd(slMetrics.usdDelta)}{slMetrics.usdDelta >= 0 ? ' (LOCK)' : ' (-1.0R)'}</span>
              {#if !isMarketClosed}
                <span class="drag-grip">↕</span>
                <button
                  type="button"
                  class="pill-close-btn"
                  aria-label="Hapus Stop Loss {pos.symbol}"
                  onpointerdown={stopPointerLeak}
                  onmousedown={stopPointerLeak}
                  onclick={() => requestClickAction({ kind: 'clear-sl', pos, yPos: ySl })}
                  use:tooltip={{ label: 'Hapus SL', placement: 'top' }}
                ><X size={9} /></button>
              {/if}
            </div>
            <span class="axis-tag bear mono-nums">{formatPx(displaySl)}</span>
          </div>
        {/if}
      {/if}

      <!-- Ghost Preview saat menarik level Partial TP/SL baru -->
      {#if activeNewPartial}
        {@const yGhost = priceY(activeNewPartial.price)}
        {@const ghostAlloc = calculateRemainingPartialAllocation({ levels: session.partialTpSl, positionId: pos.id, kind: activeNewPartial.kind })}
        {@const ghostPct = ghostAlloc.defaultNextPct > 0 ? ghostAlloc.defaultNextPct : 50}
        {@const ghostQty = resolvePartialVolumeFromPct({ positionSize: pos.size, percentage: ghostPct, spec })}
        {@const ghostMetrics = calculateLevelMetrics({
          side: pos.side,
          entryPrice: pos.entry_price,
          levelPrice: activeNewPartial.price,
          quantity: ghostQty,
          referenceSlPrice: displaySl,
          spec,
        })}
        {#if yGhost !== null}
          <div class="t-line partial {activeNewPartial.kind === 'TP' ? 'partial-tp' : 'partial-sl'} is-dragging" style="top: {yGhost}px;">
            <div class="t-pill partial mono-nums">
              <span class={activeNewPartial.kind === 'TP' ? 'tag-bull' : 'tag-bear'}>
                +PARTIAL {activeNewPartial.kind} ({ghostPct}%)
              </span>
              <span>{formatSignedUsd(ghostMetrics.usdDelta)}{ghostMetrics.rMultiple !== null ? ` (${ghostMetrics.rMultiple >= 0 ? '+' : ''}${ghostMetrics.rMultiple}R)` : ''}</span>
            </div>
            <span class="axis-tag {activeNewPartial.kind === 'TP' ? 'bull' : 'bear'} mono-nums">{formatPx(activeNewPartial.price)}</span>
          </div>
        {/if}
      {/if}

      <!-- Garis Multi-Level Partial TP & SL (TP1..TP5, SL1..SL5) -->
      {#each partialEntries as entry (entry.level.id)}
        {@const lv = entry.level}
        {@const dragLvPrice = drag && drag.kind === 'partial-move' && drag.level.id === lv.id ? drag.price : null}
        {@const confirmLvPrice = pendingConfirm && pendingConfirm.kind === 'partial-move' && pendingConfirm.level.id === lv.id ? pendingConfirm.nextPrice : null}
        {@const optLvPrice = lv.id in optimisticPartialPrice ? optimisticPartialPrice[lv.id] : null}
        {@const px = dragLvPrice ?? confirmLvPrice ?? optLvPrice ?? lv.trigger_price}
        {@const yLv = priceY(px)}
        {@const lvMetrics = calculateLevelMetrics({
          side: pos.side,
          entryPrice: pos.entry_price,
          levelPrice: px,
          quantity: lv.quantity,
          referenceSlPrice: lv.kind === 'TP' ? displaySl : (displaySl ?? px),
          spec,
        })}
        {#if yLv !== null}
          <div class="t-line partial {lv.kind === 'TP' ? 'partial-tp' : 'partial-sl'} {dragLvPrice ? 'is-dragging' : ''}" style="top: {yLv}px;">
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <div
              class="t-pill partial {lv.kind === 'TP' ? 'tp' : 'sl'} {isMarketClosed ? 'is-locked' : 'line-handle'} mono-nums"
              onpointerdown={(e) => startPartialLineDrag(e, pos, lv)}
              onmousedown={stopPointerLeak}
              title={isMarketClosed ? mt5State?.reason : 'Seret untuk ubah harga · Klik untuk ubah % porsi atau hapus'}
            >
              <span class="tag-{entry.tone}">{entry.label} {lv.percentage}%</span>
              <span>{formatSignedUsd(lvMetrics.usdDelta)}{lv.kind === 'TP' && lvMetrics.rMultiple !== null ? ` (${lvMetrics.rMultiple >= 0 ? '+' : ''}${lvMetrics.rMultiple}R)` : ''}</span>
              {#if lv.bep_after_hit}
                <span class="bep-mini-tag">+BEP</span>
              {/if}
              {#if !isMarketClosed}
                <span class="drag-grip">↕</span>
                <button
                  type="button"
                  class="pill-close-btn"
                  aria-label="Hapus {entry.label} {pos.symbol}"
                  onpointerdown={stopPointerLeak}
                  onmousedown={stopPointerLeak}
                  onclick={() => requestClickAction({ kind: 'partial-cancel', pos, level: lv, yPos: yLv })}
                  use:tooltip={{ label: 'Hapus level Partial ini', placement: 'top' }}
                ><X size={9} /></button>
              {/if}
            </div>
            <span class="axis-tag {entry.tone} mono-nums">{formatPx(px)}</span>
          </div>
        {/if}
      {/each}

      <!-- Legacy Auto Partial TP1 dari Proteksi EA v2.10 (tampil jika belum ada di partialEntries TP) -->
      {#if prot && prot.partial_enabled && !prot.partial_done && prot.partial_price > 0 && !hasPartialTp}
        {@const yPartial = priceY(prot.partial_price)}
        {#if yPartial !== null}
          <div class="t-line partial partial-tp" style="top: {yPartial}px;">
            <div class="t-pill partial mono-nums">
              <span class="tag-bull">AUTO PARTIAL {prot.partial_pct}%</span>
              <span class="dim">@ {formatPx(prot.partial_price)}</span>
            </div>
            <span class="axis-tag bull mono-nums">{formatPx(prot.partial_price)}</span>
          </div>
        {/if}
      {/if}
    {/each}

    <!-- Daftar Pending Order -->
    {#each chartOrders as ord (ord.order_id)}
      {@const ordState = getMt5SymbolState(ord.symbol)}
      {@const ordClosed = ordState?.state === 'CLOSED'}
      {@const ordProt = getProtection(ord.order_id)}
      {@const hasOrdProt = Boolean(ordProt && (ordProt.bep_enabled || ordProt.trail_enabled || ordProt.partial_enabled))}
      {@const activeOrdDrag = drag && drag.kind === 'order' && drag.order.order_id === ord.order_id ? drag.price : null}
      {@const confirmOrdPreview = pendingConfirm && pendingConfirm.kind === 'order-move' && pendingConfirm.order.order_id === ord.order_id ? pendingConfirm.nextPrice : null}
      {@const optOrdPrice = ord.order_id in optimisticOrderPrice ? optimisticOrderPrice[ord.order_id] : null}
      {@const displayPrice = activeOrdDrag ?? confirmOrdPreview ?? optOrdPrice ?? ord.price}
      {@const yOrd = priceY(displayPrice)}
      {#if yOrd !== null}
        <div class="t-line pending {activeOrdDrag ? 'is-dragging' : ''}" style="top: {yOrd}px;">
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div
            class="t-pill pending {ordClosed ? 'is-locked' : 'line-handle'} mono-nums"
            onpointerdown={(e) => startOrderDrag(e, ord)}
            onmousedown={stopPointerLeak}
            title={ordClosed ? ordState?.reason : 'Seret untuk memindahkan harga Pending Order'}
          >
            <span class="tag-warn">{ord.side} {ord.order_type} {ord.quantity}</span>
            <span class="dim">@ {formatPx(displayPrice)}</span>
            {#if session.selectedBroker === 'mt5'}
              {#if hasOrdProt && ordProt}
                <button
                  type="button"
                  class="prot-badge-btn armed"
                  onpointerdown={stopPointerLeak}
                  onmousedown={stopPointerLeak}
                  onmouseenter={() => (hoveredProtectionTicket = ord.order_id)}
                  onmouseleave={() => {
                    if (hoveredProtectionTicket === ord.order_id) hoveredProtectionTicket = null;
                  }}
                  onclick={(e) => {
                    e.stopPropagation();
                    editingProtectionPos = null;
                    editingProtectionOrder = ord;
                  }}
                  use:tooltip={{ label: `Pre-Setup ARMED: ${formatProtectionSummaryBadge(ordProt)} (Klik edit)`, placement: 'top' }}
                >
                  <Shield size={9} />
                  <span>ARMED · {formatProtectionSummaryBadge(ordProt)}</span>
                </button>
              {:else if !ordClosed}
                <button
                  type="button"
                  class="prot-badge-btn ghost"
                  aria-label="Pasang Pre-Setup Proteksi {ord.symbol}"
                  onpointerdown={stopPointerLeak}
                  onmousedown={stopPointerLeak}
                  onclick={(e) => {
                    e.stopPropagation();
                    editingProtectionPos = null;
                    editingProtectionOrder = ord;
                  }}
                  use:tooltip={{ label: 'Pasang Pre-Setup BEP / Trailing sebelum kejemput', placement: 'top' }}
                >
                  <Shield size={9} />
                </button>
              {/if}
            {/if}
            {#if !ordClosed}
              <span class="drag-grip">↕</span>
              <button
                type="button"
                class="pill-close-btn"
                aria-label="Batalkan order {ord.symbol}"
                onpointerdown={stopPointerLeak}
                onmousedown={stopPointerLeak}
                onclick={() => requestClickAction({ kind: 'order-cancel', order: ord, yPos: yOrd })}
                use:tooltip={{ label: 'Batalkan pending order', placement: 'top' }}
              ><X size={9} /></button>
            {/if}
          </div>
          <span class="axis-tag warn mono-nums">{formatPx(displayPrice)}</span>
        </div>
      {/if}
    {/each}

    <!-- Mini-Popover Inline untuk Membuat / Mengedit Level Partial TP/SL -->
    {#if partialPopover}
      <PartialLevelPopover
        draft={partialPopover}
        brokerId={session.selectedBroker}
        existingLevels={session.partialTpSl}
        spec={getSpec(partialPopover.pos.symbol)}
        {isApplying}
        formatPrice={formatPx}
        onSubmit={applyUpsertPartialLevel}
        onDelete={applyCancelPartialLevel}
        onClose={() => (partialPopover = null)}
      />
    {/if}

    <!-- Bar Konfirmasi Mengambang (Opsi A - Default AKTIF saat Instant Drag MATI) -->
    {#if pendingConfirm}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div
        class="floating-confirm-bar obsidian-panel mono-nums"
        style="top: {Math.max(44, pendingConfirm.yPos - 18)}px;"
        onpointerdown={stopPointerLeak}
        onmousedown={stopPointerLeak}
      >
        <span class="confirm-msg">{confirmSummaryText(pendingConfirm)}</span>
        <button
          type="button"
          class="btn-apply"
          disabled={isApplying}
          onclick={executePendingConfirm}
        >
          <Check size={11} />
          <span>{isApplying ? '...' : 'Terapkan'}</span>
        </button>
        <button
          type="button"
          class="btn-abort"
          disabled={isApplying}
          onclick={() => (pendingConfirm = null)}
        >Batal</button>
      </div>
    {/if}

    {#if overlayError}
      <div class="overlay-err-toast mono-nums" role="alert">
        <span>{overlayError}</span>
        <button
          type="button"
          aria-label="Tutup pesan error"
          onpointerdown={stopPointerLeak}
          onmousedown={stopPointerLeak}
          onclick={() => (overlayError = null)}
        ><X size={11} /></button>
      </div>
    {/if}
  </div>
{/if}

<BrokerProtectionModal
  position={editingProtectionPos}
  pendingOrder={editingProtectionOrder}
  existingRule={editingProtectionPos
    ? getProtection(editingProtectionPos.id)
    : editingProtectionOrder
      ? getProtection(editingProtectionOrder.order_id)
      : null}
  eaVersion={session.summary?.ea_version}
  onClose={() => {
    editingProtectionPos = null;
    editingProtectionOrder = null;
  }}
  {onLog}
/>

<style>
  .trading-overlay-root {
    position: absolute;
    inset: 0;
    pointer-events: none;
    z-index: 19;
    overflow: hidden;
  }
  .trading-overlay-root.is-dragging-overlay {
    pointer-events: auto;
    cursor: ns-resize;
    user-select: none;
  }

  .t-line {
    position: absolute;
    left: 0;
    right: 68px;
    border-top: 1px dashed var(--brand-cyan);
    transform: translateY(-0.5px);
  }

  .t-line.entry {
    border-top-style: solid;
    border-top-width: 1.5px;
    border-top-color: var(--brand-cyan);
  }
  .t-line.entry.bull { border-top-color: var(--bull-color); }
  .t-line.entry.bear { border-top-color: var(--bear-color); }
  .t-line.tp, .t-line.draft-tp { border-top-color: var(--bull-color); }
  .t-line.sl, .t-line.draft-sl { border-top-color: var(--bear-color); }
  .t-line.pending { border-top-style: dotted; border-top-color: var(--status-warn, #f59e0b); }
  .t-line.partial-tp { border-top-style: dotted; border-top-width: 1.5px; border-top-color: color-mix(in srgb, var(--bull-color) 80%, transparent); }
  .t-line.partial-sl { border-top-style: dotted; border-top-width: 1.5px; border-top-color: color-mix(in srgb, var(--bear-color) 80%, transparent); }
  .t-line.is-dragging { border-top-width: 2px; z-index: 25; }

  .t-pill {
    pointer-events: auto;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    transform: translateY(-50%);
    margin-left: 14px;
    padding: 2px 7px;
    border-radius: var(--radius-sm, 4px);
    background: color-mix(in srgb, var(--bg-surface) 94%, transparent);
    border: 1px solid var(--border-subtle);
    font-size: var(--font-size-base, 11px);
    color: var(--text-main);
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.35);
    white-space: nowrap;
  }

  .t-pill.entry { border-color: color-mix(in srgb, var(--brand-cyan) 60%, transparent); }
  .t-pill.tp { border-color: color-mix(in srgb, var(--bull-color) 65%, transparent); }
  .t-pill.sl { border-color: color-mix(in srgb, var(--bear-color) 65%, transparent); }
  .t-pill.pending { border-color: color-mix(in srgb, var(--status-warn, #f59e0b) 65%, transparent); }
  .t-pill.draft { border-color: var(--brand-cyan); }
  .t-pill.is-locked { opacity: 0.78; cursor: not-allowed; }

  .line-handle,
  .entry-draggable {
    cursor: ns-resize;
    user-select: none;
    touch-action: none;
  }

  .ep-toggle {
    display: inline-flex;
    align-items: center;
    border-radius: var(--radius-xs, 3px);
    overflow: hidden;
    border: 1px solid var(--border-hairline);
    background: var(--bg-panel);
  }
  .ep-btn {
    border: none;
    padding: 1px 5px;
    font-size: var(--font-size-xs, 9.5px);
    font-weight: 800;
    cursor: pointer;
    background: transparent;
    color: var(--text-muted);
    line-height: 1.25;
  }
  .ep-btn.active {
    background: var(--brand-cyan);
    color: var(--on-brand-primary, #080a0f);
  }

  .mkt-closed-chip {
    padding: 0 4px;
    border-radius: var(--radius-xs, 3px);
    font-size: var(--font-size-2xs, 9px);
    font-weight: 800;
    background: color-mix(in srgb, var(--bear-color) 20%, transparent);
    color: var(--bear-color);
  }

  .bep-mini-tag {
    padding: 0 4px;
    border-radius: var(--radius-xs, 3px);
    font-size: var(--font-size-2xs, 8.5px);
    font-weight: 800;
    background: color-mix(in srgb, var(--brand-cyan) 18%, transparent);
    color: var(--brand-cyan);
  }

  .tag-bull { color: var(--bull-color); font-weight: 800; }
  .tag-bear { color: var(--bear-color); font-weight: 800; }
  .tag-cyan { color: var(--brand-cyan); font-weight: 800; }
  .tag-warn { color: var(--status-warn, #f59e0b); font-weight: 800; }
  .dim { color: var(--text-muted); }
  .drag-grip { color: var(--text-dim); font-size: var(--font-size-sm, 10px); }

  .pnl-chip {
    padding: 0 5px;
    border-radius: var(--radius-xs, 3px);
    font-weight: 700;
  }
  .pnl-chip.bull {
    background: color-mix(in srgb, var(--bull-color) 16%, transparent);
    color: var(--bull-color);
  }
  .pnl-chip.bear {
    background: color-mix(in srgb, var(--bear-color) 16%, transparent);
    color: var(--bear-color);
  }

  .prot-badge {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 0 5px;
    border-radius: var(--radius-xs, 3px);
    background: color-mix(in srgb, var(--status-warn, #f59e0b) 16%, transparent);
    color: var(--status-warn, #f59e0b);
    font-weight: 700;
    font-size: var(--font-size-xs, 9.5px);
  }

  .pill-drag-chip {
    padding: 1px 5px;
    border-radius: var(--radius-xs, 3px);
    border: 1px dashed currentColor;
    background: transparent;
    font-size: var(--font-size-xs, 9.5px);
    font-weight: 700;
    cursor: ns-resize;
    touch-action: none;
  }
  .pill-drag-chip.bull { color: var(--bull-color); }
  .pill-drag-chip.bear { color: var(--bear-color); }

  .pill-act-btn,
  .pill-close-btn {
    border: none;
    border-radius: var(--radius-xs, 3px);
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 1px 4px;
    font-size: var(--font-size-xs, 9.5px);
    font-weight: 700;
  }
  .pill-act-btn {
    background: color-mix(in srgb, var(--brand-cyan) 18%, transparent);
    color: var(--brand-cyan);
  }
  .pill-close-btn {
    background: var(--bg-elevated);
    color: var(--text-muted);
  }
  .pill-close-btn:hover {
    background: color-mix(in srgb, var(--bear-color) 28%, transparent);
    color: var(--bear-color);
  }
  .pill-act-btn:disabled,
  .pill-close-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .axis-tag {
    position: absolute;
    right: -66px;
    top: 0;
    transform: translateY(-50%);
    width: 62px;
    text-align: center;
    padding: 1px 3px;
    border-radius: var(--radius-xs, 3px);
    font-size: var(--font-size-xs, 9.5px);
    font-weight: 800;
    color: var(--on-brand-primary, #080a0f);
  }
  .axis-tag.primary { background: var(--brand-cyan); color: var(--on-brand-primary, #080a0f); }
  .axis-tag.bull { background: var(--bull-color); color: var(--on-bull-color, #ffffff); }
  .axis-tag.bear { background: var(--bear-color); color: var(--on-bear-color, #ffffff); }
  .axis-tag.cyan { background: var(--brand-cyan); color: var(--on-brand-primary, #080a0f); }
  .axis-tag.warn { background: var(--status-warn, #f59e0b); color: var(--on-brand-primary, #080a0f); }

  .floating-confirm-bar {
    pointer-events: auto;
    position: absolute;
    left: 50%;
    transform: translateX(-50%);
    z-index: 30;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 5px 10px;
    border-radius: var(--radius-md, 6px);
    background: color-mix(in srgb, var(--bg-surface) 96%, transparent);
    border: 1px solid var(--brand-cyan);
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.5);
    font-size: var(--font-size-base, 11px);
    color: var(--text-main);
  }

  .btn-apply,
  .btn-abort {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    border: none;
    border-radius: var(--radius-sm, 4px);
    padding: 3px 8px;
    font-size: var(--font-size-sm, 10.5px);
    font-weight: 700;
    cursor: pointer;
  }
  .btn-apply {
    background: var(--brand-cyan);
    color: var(--on-brand-primary, #080a0f);
  }
  .btn-abort {
    background: var(--bg-elevated);
    color: var(--text-muted);
  }

  .overlay-err-toast {
    pointer-events: auto;
    position: absolute;
    bottom: 14px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 31;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 5px 10px;
    border-radius: var(--radius-md, 5px);
    background: color-mix(in srgb, var(--bear-color) 20%, var(--bg-surface));
    border: 1px solid var(--bear-color);
    color: var(--text-main);
    font-size: var(--font-size-sm, 10.5px);
  }
  .overlay-err-toast button {
    border: none;
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
    display: inline-flex;
  }

  .prot-badge-btn {
    pointer-events: auto;
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 1px 5px;
    border: none;
    border-radius: 4px;
    background: color-mix(in srgb, var(--brand-cyan) 18%, transparent);
    color: var(--brand-cyan);
    font-size: 9px;
    font-weight: 800;
    cursor: pointer;
    line-height: 1.25;
  }
  .prot-badge-btn.ghost {
    background: rgba(255, 255, 255, 0.06);
    color: var(--text-muted);
  }
  .prot-badge-btn:hover {
    background: color-mix(in srgb, var(--brand-cyan) 30%, transparent);
    color: var(--brand-cyan);
  }

  .t-line.prot-ref-line {
    pointer-events: none;
    border-top: 1px dashed color-mix(in srgb, var(--brand-cyan) 68%, transparent);
    opacity: 0.78;
    display: flex;
    justify-content: flex-end;
    padding-right: 78px;
  }
  .t-line.prot-ref-line.trail {
    border-top-color: color-mix(in srgb, var(--status-warn, #f59e0b) 68%, transparent);
  }
  .prot-ref-chip {
    transform: translateY(-50%);
    padding: 1px 6px;
    border-radius: 4px;
    background: var(--bg-elevated, #1e1e1e);
    color: var(--brand-cyan);
    font-size: 9px;
    font-weight: 700;
    border: 1px solid color-mix(in srgb, var(--brand-cyan) 35%, transparent);
  }
  .t-line.prot-ref-line.trail .prot-ref-chip {
    color: var(--status-warn, #f59e0b);
    border-color: color-mix(in srgb, var(--status-warn, #f59e0b) 35%, transparent);
  }
</style>
