<script lang="ts">
  import { onMount } from 'svelte';
  import { X, Check, Shield } from '@lucide/svelte';
  import type { Candle } from '../../types/market';
  import { priceScaleOverlayController } from '../../services/priceScaleOverlayController';
  import { chartDrawingController } from '../../services/chartDrawingController';
  import { isEditableElement } from '../../services/commandDispatcher';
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
    localizeBrokerBridgeError,
    type BrokerOpenOrderItem,
    type BrokerPositionItem,
    type BrokerProtectionRule,
  } from '../../services/brokerBridgeService';
  import {
    buildRiskSpecFromMt5Symbol,
    calculateLevelMetrics,
  } from '../../services/brokerRiskCalculator';
  import { tr } from '../../i18n';

  interface Props {
    symbol: string;
    providerId?: string;
    visible: boolean;
    instantDrag: boolean;
    oneClickOrder: boolean;
    overlayTick: number;
    getCandles: () => Candle[];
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
    onLog,
  }: Props = $props();

  let session = $state<BrokerSessionState>(brokerSessionStore.getSnapshot());
  let wrapperEl = $state<HTMLDivElement | null>(null);

  type DragState =
    | { kind: 'pos-sl' | 'pos-tp'; pos: BrokerPositionItem; price: number; prevPrice: number }
    | { kind: 'order'; order: BrokerOpenOrderItem; price: number; prevPrice: number }
    | { kind: 'draft-entry' | 'draft-sl' | 'draft-tp'; price: number; prevPrice: number };

  type PendingConfirm =
    | { kind: 'pos-sl'; pos: BrokerPositionItem; prevPrice: number; nextPrice: number; yPos: number }
    | { kind: 'pos-tp'; pos: BrokerPositionItem; prevPrice: number; nextPrice: number; yPos: number }
    | { kind: 'pos-bep'; pos: BrokerPositionItem; yPos: number }
    | { kind: 'pos-close'; pos: BrokerPositionItem; yPos: number }
    | { kind: 'clear-sl'; pos: BrokerPositionItem; yPos: number }
    | { kind: 'clear-tp'; pos: BrokerPositionItem; yPos: number }
    | { kind: 'order-move'; order: BrokerOpenOrderItem; prevPrice: number; nextPrice: number; yPos: number }
    | { kind: 'order-cancel'; order: BrokerOpenOrderItem; yPos: number };

  let drag = $state<DragState | null>(null);
  let pendingConfirm = $state<PendingConfirm | null>(null);
  let isApplying = $state(false);
  let overlayError = $state<string | null>(null);

  onMount(() => {
    const unsub = brokerSessionStore.subscribe((snap) => {
      session = snap;
    });
    return () => {
      unsub();
    };
  });

  const cleanChartSymbol = $derived(symbol.replace(/^[^:]+:/, '').trim());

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

  function getSpec(sym: string) {
    return buildRiskSpecFromMt5Symbol(session.symbolSpecs[sym]);
  }

  function getProtection(ticket: string): BrokerProtectionRule | undefined {
    return session.protections.find((p) => p.ticket === ticket);
  }

  function resolveQuickBepPrice(pos: BrokerPositionItem): number {
    const prot = getProtection(pos.id);
    const offsetPts = prot?.bep_offset_pts ?? 0;
    const symSpec = session.symbolSpecs[pos.symbol];
    const point = symSpec?.point ?? 0;
    if (offsetPts > 0 && point > 0) {
      const raw = pos.side === 'LONG' ? pos.entry_price + offsetPts * point : pos.entry_price - offsetPts * point;
      const digits = symSpec?.digits ?? 5;
      return Number(raw.toFixed(digits));
    }
    return pos.entry_price;
  }

  function priceY(price: number): number | null {
    // overlayTick dibaca untuk menyegarkan kalkulasi posisi Y saat viewport bergeser/zoom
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

  function startPosDrag(e: PointerEvent, pos: BrokerPositionItem, kind: 'pos-sl' | 'pos-tp', initial: number) {
    if ((e.target as HTMLElement)?.closest('button')) return;
    e.stopPropagation();
    e.preventDefault();
    pendingConfirm = null;
    overlayError = null;
    drag = { kind, pos, price: initial, prevPrice: initial };
    (e.currentTarget as HTMLElement)?.setPointerCapture?.(e.pointerId);
  }

  function startDragOutLevel(e: PointerEvent, pos: BrokerPositionItem, kind: 'pos-sl' | 'pos-tp') {
    e.stopPropagation();
    e.preventDefault();
    pendingConfirm = null;
    overlayError = null;
    drag = { kind, pos, price: pos.entry_price, prevPrice: 0 };
    (e.currentTarget as HTMLElement)?.setPointerCapture?.(e.pointerId);
  }

  function startOrderDrag(e: PointerEvent, order: BrokerOpenOrderItem) {
    if ((e.target as HTMLElement)?.closest('button')) return;
    e.stopPropagation();
    e.preventDefault();
    pendingConfirm = null;
    overlayError = null;
    drag = { kind: 'order', order, price: order.price, prevPrice: order.price };
    (e.currentTarget as HTMLElement)?.setPointerCapture?.(e.pointerId);
  }

  function startDraftDrag(e: PointerEvent, kind: 'draft-entry' | 'draft-sl' | 'draft-tp', initial: number) {
    e.stopPropagation();
    e.preventDefault();
    drag = { kind, price: initial, prevPrice: initial };
    (e.currentTarget as HTMLElement)?.setPointerCapture?.(e.pointerId);
  }

  function handlePointerMove(e: PointerEvent) {
    if (!drag) return;
    const nextPx = snapClientYToPrice(e.clientY);
    if (nextPx === null) return;
    drag = { ...drag, price: nextPx };
    if (drag.kind === 'draft-entry') {
      brokerSessionStore.updateDraftFromChart({ entryPrice: nextPx });
    } else if (drag.kind === 'draft-sl') {
      brokerSessionStore.updateDraftFromChart({ stopLoss: nextPx });
    } else if (drag.kind === 'draft-tp') {
      brokerSessionStore.updateDraftFromChart({ takeProfit: nextPx });
    }
  }

  async function handlePointerUp(e: PointerEvent) {
    if (!drag) return;
    const finished = drag;
    drag = null;
    try {
      (e.currentTarget as HTMLElement)?.releasePointerCapture?.(e.pointerId);
    } catch {}

    if (finished.kind === 'draft-entry' || finished.kind === 'draft-sl' || finished.kind === 'draft-tp') {
      return;
    }

    if (Math.abs(finished.price - finished.prevPrice) < 1e-8) {
      return;
    }

    const y = priceY(finished.price) ?? 120;
    if (finished.kind === 'pos-sl' || finished.kind === 'pos-tp') {
      if (instantDrag) {
        await applyPositionSlTp(finished.pos, finished.kind === 'pos-sl' ? finished.price : undefined, finished.kind === 'pos-tp' ? finished.price : undefined);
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
    if (e.key === 'Escape') {
      if (drag) {
        if (drag.kind === 'draft-entry') brokerSessionStore.updateDraftFromChart({ entryPrice: drag.prevPrice });
        if (drag.kind === 'draft-sl') brokerSessionStore.updateDraftFromChart({ stopLoss: drag.prevPrice });
        if (drag.kind === 'draft-tp') brokerSessionStore.updateDraftFromChart({ takeProfit: drag.prevPrice });
        drag = null;
      } else if (pendingConfirm) {
        pendingConfirm = null;
      }
    } else if (e.key === 'Enter' && pendingConfirm && !isApplying) {
      // Cegah tombol Enter di dalam input/textarea lain mengeksekusi konfirmasi chart secara tidak sengaja
      if (isEditableElement(e.target)) return;
      e.preventDefault();
      void executePendingConfirm();
    }
  }

  async function applyPositionSlTp(pos: BrokerPositionItem, nextSl?: number | null, nextTp?: number | null) {
    isApplying = true;
    overlayError = null;
    try {
      const finalSl = nextSl !== undefined ? nextSl : (pos.stop_loss ?? 0);
      const finalTp = nextTp !== undefined ? nextTp : (pos.take_profit ?? 0);
      const resp = await modifyManualBrokerPosition(
        session.selectedBroker,
        pos.symbol,
        pos.id,
        finalSl ?? 0,
        finalTp ?? 0
      );
      onLog?.(resp.message, 'success');
      await brokerSessionStore.refreshAccount(false);
    } catch (err) {
      const msg = localizeBrokerBridgeError(err);
      overlayError = msg;
      onLog?.(`Gagal ubah SL/TP: ${msg}`, 'warn');
    } finally {
      isApplying = false;
    }
  }

  async function applyMovePendingOrder(order: BrokerOpenOrderItem, nextPrice: number) {
    isApplying = true;
    overlayError = null;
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
      const msg = localizeBrokerBridgeError(err);
      overlayError = msg;
      onLog?.(`Gagal geser pending order: ${msg}`, 'warn');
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
          session.selectedBroker === 'mt5' ? undefined : act.pos.size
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
    if (c.kind === 'order-move') return `Geser ${c.order.side} ${c.order.order_type}: ${formatPx(c.prevPrice)} → ${formatPx(c.nextPrice)}?`;
    return `Batalkan ${c.order.side} ${c.order.order_type} ${c.order.symbol}?`;
  }
</script>

<svelte:window onkeydown={handleKeyDown} />

{#if visible}
  <div class="trading-overlay-root" bind:this={wrapperEl}>
    <!-- Garis Preview Draft Order -->
    {#if chartDraft}
      {@const yEntry = priceY(chartDraft.entryPrice)}
      {@const draftSpec = getSpec(chartDraft.symbol)}
      {@const draftSide = chartDraft.side === 'BUY' ? 'LONG' : 'SHORT'}
      {#if yEntry !== null}
        <div class="t-line draft-entry {drag?.kind === 'draft-entry' ? 'is-dragging' : ''}" style="top: {yEntry}px;">
          <div
            class="t-pill draft line-handle mono-nums"
            onpointerdown={(e) => startDraftDrag(e, 'draft-entry', chartDraft.entryPrice)}
            onpointermove={handlePointerMove}
            onpointerup={handlePointerUp}
            onpointercancel={handlePointerUp}
            title={$tr('Seret untuk ubah harga entry di form Order', 'Seret untuk ubah harga entry di form Order', 'Drag to adjust entry price in Order ticket')}
          >
            <span class="tag-cyan">PREVIEW {chartDraft.side} {chartDraft.orderType}</span>
            <span>{chartDraft.quantity > 0 ? chartDraft.quantity : '--'}</span>
            {#if chartDraft.riskUsd}
              <span class="dim">Risk ${chartDraft.riskUsd.toFixed(0)}{chartDraft.rrMultiple ? ` · ${chartDraft.rrMultiple}R` : ''}</span>
            {/if}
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
            <div
              class="t-pill sl line-handle mono-nums"
              onpointerdown={(e) => startDraftDrag(e, 'draft-sl', chartDraft.stopLoss!)}
              onpointermove={handlePointerMove}
              onpointerup={handlePointerUp}
              onpointercancel={handlePointerUp}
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
            <div
              class="t-pill tp line-handle mono-nums"
              onpointerdown={(e) => startDraftDrag(e, 'draft-tp', chartDraft.takeProfit!)}
              onpointermove={handlePointerMove}
              onpointerup={handlePointerUp}
              onpointercancel={handlePointerUp}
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
    {/if}

    <!-- Posisi Terbuka & Garis SL / TP / Partial TP Terkait -->
    {#each chartPositions as pos (pos.id)}
      {@const yEntry = priceY(pos.entry_price)}
      {@const prot = getProtection(pos.id)}
      {@const spec = getSpec(pos.symbol)}
      {@const activeSlDrag = drag && drag.kind === 'pos-sl' && drag.pos.id === pos.id ? drag.price : null}
      {@const activeTpDrag = drag && drag.kind === 'pos-tp' && drag.pos.id === pos.id ? drag.price : null}
      {@const confirmSlPreview = pendingConfirm && pendingConfirm.kind === 'pos-sl' && pendingConfirm.pos.id === pos.id ? pendingConfirm.nextPrice : null}
      {@const confirmTpPreview = pendingConfirm && pendingConfirm.kind === 'pos-tp' && pendingConfirm.pos.id === pos.id ? pendingConfirm.nextPrice : null}
      {@const displaySl = activeSlDrag ?? confirmSlPreview ?? pos.stop_loss ?? null}
      {@const displayTp = activeTpDrag ?? confirmTpPreview ?? pos.take_profit ?? null}

      {#if yEntry !== null}
        <div class="t-line entry {pos.side === 'LONG' ? 'bull' : 'bear'}" style="top: {yEntry}px;">
          <div class="t-pill entry mono-nums">
            <span class={pos.side === 'LONG' ? 'tag-bull' : 'tag-bear'}>{pos.side} {pos.size}</span>
            <span class="pnl-chip {pos.unrealized_pnl >= 0 ? 'bull' : 'bear'}">
              {formatSignedUsd(pos.unrealized_pnl)}
            </span>
            {#if prot && (prot.bep_enabled || prot.trail_enabled || prot.partial_enabled)}
              <span class="prot-badge" title="Proteksi EA MT5 aktif">
                <Shield size={9} />
                <span>
                  {prot.bep_enabled ? (prot.bep_done ? 'BEP✓' : `BEP ${prot.bep_trigger_r || ''}R`) : ''}
                  {prot.trail_enabled ? ' TRAIL' : ''}
                </span>
              </span>
            {/if}
            {#if !displayTp}
              <button
                type="button"
                class="pill-drag-chip bull"
                onpointerdown={(e) => startDragOutLevel(e, pos, 'pos-tp')}
                onpointermove={handlePointerMove}
                onpointerup={handlePointerUp}
                onpointercancel={handlePointerUp}
                title="Klik & tarik naik/turun untuk pasang Take Profit"
              >+TP</button>
            {/if}
            {#if !displaySl}
              <button
                type="button"
                class="pill-drag-chip bear"
                onpointerdown={(e) => startDragOutLevel(e, pos, 'pos-sl')}
                onpointermove={handlePointerMove}
                onpointerup={handlePointerUp}
                onpointercancel={handlePointerUp}
                title="Klik & tarik naik/turun untuk pasang Stop Loss"
              >+SL</button>
            {/if}
            <button
              type="button"
              class="pill-act-btn"
              onclick={() => requestClickAction({ kind: 'pos-bep', pos, yPos: yEntry })}
              title="Quick BEP: pindahkan SL ke harga Entry"
            >BEP</button>
            <button
              type="button"
              class="pill-close-btn"
              onclick={() => requestClickAction({ kind: 'pos-close', pos, yPos: yEntry })}
              title="Tutup posisi"
            ><X size={10} /></button>
          </div>
          <span class="axis-tag primary mono-nums">{formatPx(pos.entry_price)}</span>
        </div>
      {/if}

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
            <div
              class="t-pill tp line-handle mono-nums"
              onpointerdown={(e) => startPosDrag(e, pos, 'pos-tp', displayTp)}
              onpointermove={handlePointerMove}
              onpointerup={handlePointerUp}
              onpointercancel={handlePointerUp}
              title="Seret untuk mengubah Take Profit"
            >
              <span class="tag-bull">TP</span>
              <span>{formatSignedUsd(tpMetrics.usdDelta)}{tpMetrics.rMultiple !== null ? ` (${tpMetrics.rMultiple >= 0 ? '+' : ''}${tpMetrics.rMultiple}R)` : ''}</span>
              <span class="drag-grip">↕</span>
              <button
                type="button"
                class="pill-close-btn"
                onclick={() => requestClickAction({ kind: 'clear-tp', pos, yPos: yTp })}
                title="Hapus TP"
              ><X size={9} /></button>
            </div>
            <span class="axis-tag bull mono-nums">{formatPx(displayTp)}</span>
          </div>
        {/if}
      {/if}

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
            <div
              class="t-pill sl line-handle mono-nums"
              onpointerdown={(e) => startPosDrag(e, pos, 'pos-sl', displaySl)}
              onpointermove={handlePointerMove}
              onpointerup={handlePointerUp}
              onpointercancel={handlePointerUp}
              title="Seret untuk mengubah Stop Loss"
            >
              <span class="tag-bear">SL</span>
              <span>{formatSignedUsd(slMetrics.usdDelta)}{slMetrics.usdDelta >= 0 ? ' (LOCK)' : ' (-1.0R)'}</span>
              <span class="drag-grip">↕</span>
              <button
                type="button"
                class="pill-close-btn"
                onclick={() => requestClickAction({ kind: 'clear-sl', pos, yPos: ySl })}
                title="Hapus SL"
              ><X size={9} /></button>
            </div>
            <span class="axis-tag bear mono-nums">{formatPx(displaySl)}</span>
          </div>
        {/if}
      {/if}

      {#if prot && prot.partial_enabled && !prot.partial_done && prot.partial_price > 0}
        {@const yPartial = priceY(prot.partial_price)}
        {#if yPartial !== null}
          <div class="t-line partial" style="top: {yPartial}px;">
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
      {@const activeOrdDrag = drag && drag.kind === 'order' && drag.order.order_id === ord.order_id ? drag.price : null}
      {@const confirmOrdPreview = pendingConfirm && pendingConfirm.kind === 'order-move' && pendingConfirm.order.order_id === ord.order_id ? pendingConfirm.nextPrice : null}
      {@const displayPrice = activeOrdDrag ?? confirmOrdPreview ?? ord.price}
      {@const yOrd = priceY(displayPrice)}
      {#if yOrd !== null}
        <div class="t-line pending {activeOrdDrag ? 'is-dragging' : ''}" style="top: {yOrd}px;">
          <div
            class="t-pill pending line-handle mono-nums"
            onpointerdown={(e) => startOrderDrag(e, ord)}
            onpointermove={handlePointerMove}
            onpointerup={handlePointerUp}
            onpointercancel={handlePointerUp}
            title="Seret untuk memindahkan harga Pending Order"
          >
            <span class="tag-warn">{ord.side} {ord.order_type} {ord.quantity}</span>
            <span class="dim">@ {formatPx(displayPrice)}</span>
            <span class="drag-grip">↕</span>
            <button
              type="button"
              class="pill-close-btn"
              onclick={() => requestClickAction({ kind: 'order-cancel', order: ord, yPos: yOrd })}
              title="Batalkan order"
            ><X size={9} /></button>
          </div>
          <span class="axis-tag warn mono-nums">{formatPx(displayPrice)}</span>
        </div>
      {/if}
    {/each}

    <!-- Bar Konfirmasi Mengambang (Opsi A - Default AKTIF) -->
    {#if pendingConfirm}
      <div
        class="floating-confirm-bar obsidian-panel mono-nums"
        style="top: {Math.max(44, pendingConfirm.yPos - 18)}px;"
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
      <div class="overlay-err-toast mono-nums">
        <span>{overlayError}</span>
        <button type="button" onclick={() => (overlayError = null)}><X size={11} /></button>
      </div>
    {/if}
  </div>
{/if}

<style>
  .trading-overlay-root {
    position: absolute;
    inset: 0;
    pointer-events: none;
    z-index: 19;
    overflow: hidden;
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
  .t-line.partial { border-top-style: dotted; border-top-color: color-mix(in srgb, var(--bull-color) 70%, transparent); }
  .t-line.is-dragging { border-top-width: 2px; z-index: 25; }

  .t-pill {
    pointer-events: auto;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    transform: translateY(-50%);
    margin-left: 14px;
    padding: 2px 7px;
    border-radius: 4px;
    background: color-mix(in srgb, var(--bg-surface) 94%, transparent);
    border: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.14));
    font-size: 10.5px;
    color: var(--text-main);
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.35);
    white-space: nowrap;
  }

  .t-pill.entry { border-color: color-mix(in srgb, var(--brand-cyan) 60%, transparent); }
  .t-pill.tp { border-color: color-mix(in srgb, var(--bull-color) 65%, transparent); }
  .t-pill.sl { border-color: color-mix(in srgb, var(--bear-color) 65%, transparent); }
  .t-pill.pending { border-color: color-mix(in srgb, var(--status-warn, #f59e0b) 65%, transparent); }
  .t-pill.draft { border-color: var(--brand-cyan); }

  .line-handle {
    cursor: ns-resize;
    user-select: none;
    touch-action: none;
  }

  .tag-bull { color: var(--bull-color); font-weight: 800; }
  .tag-bear { color: var(--bear-color); font-weight: 800; }
  .tag-cyan { color: var(--brand-cyan); font-weight: 800; }
  .tag-warn { color: var(--status-warn, #f59e0b); font-weight: 800; }
  .dim { color: var(--text-muted); }
  .drag-grip { color: var(--text-dim); font-size: 10px; }

  .pnl-chip {
    padding: 0 5px;
    border-radius: 3px;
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
    border-radius: 3px;
    background: color-mix(in srgb, var(--status-warn, #f59e0b) 16%, transparent);
    color: var(--status-warn, #f59e0b);
    font-weight: 700;
    font-size: 9.5px;
  }

  .pill-drag-chip {
    padding: 1px 5px;
    border-radius: 3px;
    border: 1px dashed currentColor;
    background: transparent;
    font-size: 9.5px;
    font-weight: 700;
    cursor: ns-resize;
    touch-action: none;
  }
  .pill-drag-chip.bull { color: var(--bull-color); }
  .pill-drag-chip.bear { color: var(--bear-color); }

  .pill-act-btn,
  .pill-close-btn {
    border: none;
    border-radius: 3px;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .pill-act-btn {
    padding: 1px 5px;
    background: var(--bg-elevated);
    color: var(--text-main);
    font-size: 9.5px;
    font-weight: 700;
  }
  .pill-act-btn:hover { background: var(--bg-hover); }

  .pill-close-btn {
    padding: 2px;
    background: color-mix(in srgb, var(--bear-color) 14%, transparent);
    color: var(--bear-color);
  }
  .pill-close-btn:hover { background: color-mix(in srgb, var(--bear-color) 28%, transparent); }

  .axis-tag {
    position: absolute;
    right: -66px;
    top: 0;
    transform: translateY(-50%);
    min-width: 64px;
    padding: 1px 5px;
    border-radius: 3px 0 0 3px;
    font-size: 10px;
    font-weight: 700;
    text-align: center;
    color: #0b0e14;
  }
  .axis-tag.primary, .axis-tag.cyan { background: var(--brand-cyan); }
  .axis-tag.bull { background: var(--bull-color); }
  .axis-tag.bear { background: var(--bear-color); color: #ffffff; }
  .axis-tag.warn { background: var(--status-warn, #f59e0b); }

  .floating-confirm-bar {
    pointer-events: auto;
    position: absolute;
    right: 84px;
    z-index: 30;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 5px 9px;
    border-radius: 6px;
    background: var(--bg-surface);
    border: 1px solid var(--brand-cyan);
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.55);
    font-size: 11px;
  }

  .confirm-msg { color: var(--text-main); font-weight: 600; }

  .btn-apply,
  .btn-abort {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 3px 8px;
    border-radius: 4px;
    border: none;
    font-size: 10.5px;
    font-weight: 700;
    cursor: pointer;
  }
  .btn-apply { background: var(--brand-cyan); color: #080a0f; }
  .btn-abort { background: var(--bg-elevated); color: var(--text-muted); }

  .overlay-err-toast {
    pointer-events: auto;
    position: absolute;
    bottom: 36px;
    right: 84px;
    z-index: 32;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 10px;
    border-radius: 6px;
    background: color-mix(in srgb, var(--bear-color) 20%, var(--bg-surface));
    border: 1px solid var(--bear-color);
    color: var(--bear-color);
    font-size: 10.5px;
  }
  .overlay-err-toast button {
    border: none;
    background: transparent;
    color: inherit;
    cursor: pointer;
  }
</style>
