<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import {
    ChevronUp,
    ChevronDown,
    RefreshCw,
    Shield,
    Trash2,
    X,
    Check,
    Eye,
    EyeOff,
    SlidersHorizontal,
  } from '@lucide/svelte';
  import {
    brokerSessionStore,
    type BrokerSessionState,
  } from '../../services/brokerSessionStore';
  import {
    workspaceShellService,
    type BottomTradingDrawerState,
  } from '../../services/workspaceShellService';
  import { startVerticalResizeSession } from '../../services/panelResizeHelper';
  import {
    closeManualBrokerPosition,
    closeAllBrokerPositions,
    cancelManualBrokerOrder,
    modifyManualBrokerPosition,
    modifyPendingBrokerOrder,
    localizeBrokerBridgeError,
    parseManualNumericInput,
    type BrokerOpenOrderItem,
    type BrokerPositionItem,
    type BrokerProtectionRule,
  } from '../../services/brokerBridgeService';
  import BrokerProtectionModal from './BrokerProtectionModal.svelte';
  import { formatProtectionSummaryBadge } from '../../services/brokerProtectionHelper';
  import { tooltip } from '../../services/tooltipService';
  import { tr as i18nTr } from '../../i18n';

  interface Props {
    oneClickOrder: boolean;
    showChartLines: boolean;
    onToggleChartLines: () => void;
    onLog?: (msg: string, level?: 'info' | 'success' | 'warn') => void;
  }

  let {
    oneClickOrder,
    showChartLines,
    onToggleChartLines,
    onLog,
  }: Props = $props();

  let session = $state<BrokerSessionState>(brokerSessionStore.getSnapshot());
  let drawerState = $state<BottomTradingDrawerState>(
    workspaceShellService.getSnapshot().bottomTradingDrawer
  );

  let isMutating = $state(false);
  let feedback = $state<{ ok: boolean; text: string } | null>(null);
  let confirmCloseAll = $state(false);
  let pendingRowAction = $state<{ label: string; run: () => Promise<void> } | null>(null);
  let editingProtectionPos = $state<BrokerPositionItem | null>(null);
  let editingProtectionOrder = $state<BrokerOpenOrderItem | null>(null);
  let slTpEditPosId = $state<string | null>(null);
  let slInput = $state('');
  let tpInput = $state('');
  let editingOrderId = $state<string | null>(null);
  let orderPriceInput = $state('');
  let orderSlInput = $state('');
  let orderTpInput = $state('');
  let resizeSession: { cancel: () => void } | null = null;

  onMount(() => {
    const unsubBroker = brokerSessionStore.subscribe((snap) => {
      session = snap;
    });
    const unsubShell = workspaceShellService.subscribe((st) => {
      drawerState = st.bottomTradingDrawer;
    });
    const releasePoll = brokerSessionStore.acquirePolling();
    return () => {
      unsubBroker();
      unsubShell();
      releasePoll();
      resizeSession?.cancel();
    };
  });

  onDestroy(() => {
    resizeSession?.cancel();
  });

  const totalFloatingPnl = $derived(
    session.positions.reduce((acc, p) => acc + (p.unrealized_pnl || 0), 0)
  );
  const historyTotalPnl = $derived(
    session.tradeHistory.reduce((acc, h) => acc + (h.realized_pnl || 0), 0)
  );
  const historyWinCount = $derived(
    session.tradeHistory.filter((h) => h.realized_pnl > 0).length
  );
  const historyWinRate = $derived(
    session.tradeHistory.length > 0
      ? ((historyWinCount / session.tradeHistory.length) * 100).toFixed(1)
      : '0.0'
  );

  function getProtection(ticket: string): BrokerProtectionRule | undefined {
    return session.protections.find((r) => r.ticket === ticket);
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

  function handleSplitterPointerDown(e: PointerEvent) {
    e.preventDefault();
    resizeSession?.cancel();
    resizeSession = startVerticalResizeSession({
      startClientY: e.clientY,
      startHeight: drawerState.heightPx,
      minHeight: 130,
      maxCap: 460,
      onResize: (nextH) => {
        workspaceShellService.setBottomTradingHeight(nextH);
      },
      onEnd: (finalH) => {
        workspaceShellService.setBottomTradingHeight(finalH);
      },
    });
  }

  function openTab(tab: 'positions' | 'orders' | 'history') {
    workspaceShellService.setBottomTradingTab(tab);
    if (tab === 'history') {
      void brokerSessionStore.refreshHistory();
    }
  }

  async function handleQuickBep(pos: BrokerPositionItem) {
    if (isMutating) return;
    isMutating = true;
    feedback = null;
    try {
      const resp = await modifyManualBrokerPosition(
        session.selectedBroker,
        pos.symbol,
        pos.id,
        resolveQuickBepPrice(pos),
        pos.take_profit ?? 0
      );
      feedback = { ok: true, text: resp.message };
      onLog?.(resp.message, 'success');
      await brokerSessionStore.refreshAccount(false);
    } catch (err) {
      const msg = localizeBrokerBridgeError(err);
      feedback = { ok: false, text: msg };
      onLog?.(`Quick BEP gagal: ${msg}`, 'warn');
    } finally {
      isMutating = false;
    }
  }

  async function handleCloseFraction(pos: BrokerPositionItem, pct: 50 | 100) {
    if (isMutating) return;
    isMutating = true;
    feedback = null;
    try {
      const targetVol =
        pct === 100
          ? session.selectedBroker === 'mt5'
            ? undefined
            : pos.size
          : Math.max(0.0001, Math.round((pos.size * pct) / 100 * 10000) / 10000);
      const resp = await closeManualBrokerPosition(
        session.selectedBroker,
        pos.symbol,
        pos.id,
        pos.side,
        targetVol
      );
      feedback = { ok: true, text: resp.message };
      onLog?.(resp.message, 'success');
      await brokerSessionStore.refreshAccount(false);
    } catch (err) {
      const msg = localizeBrokerBridgeError(err);
      feedback = { ok: false, text: msg };
      onLog?.(`Close posisi gagal: ${msg}`, 'warn');
    } finally {
      isMutating = false;
    }
  }

  function requestRowAction(label: string, run: () => Promise<void>) {
    if (isMutating) return;
    feedback = null;
    if (oneClickOrder) {
      pendingRowAction = null;
      void run();
    } else {
      pendingRowAction = { label, run };
    }
  }

  async function executePendingRowAction() {
    if (!pendingRowAction || isMutating) return;
    const act = pendingRowAction;
    pendingRowAction = null;
    await act.run();
  }

  async function handleExecuteCloseAll() {
    if (isMutating) return;
    isMutating = true;
    feedback = null;
    try {
      const resp = await closeAllBrokerPositions(session.selectedBroker);
      confirmCloseAll = false;
      feedback = { ok: resp.success, text: resp.message };
      onLog?.(resp.message, resp.failed > 0 ? 'warn' : 'success');
      await brokerSessionStore.refreshAccount(false);
    } catch (err) {
      confirmCloseAll = false;
      const msg = localizeBrokerBridgeError(err);
      feedback = { ok: false, text: msg };
      onLog?.(`Close All gagal: ${msg}`, 'warn');
    } finally {
      isMutating = false;
    }
  }

  async function handleCancelOrder(symbol: string, orderId: string) {
    if (isMutating) return;
    isMutating = true;
    feedback = null;
    try {
      const msg = await cancelManualBrokerOrder(session.selectedBroker, symbol, orderId);
      feedback = { ok: true, text: msg };
      onLog?.(msg, 'info');
      await brokerSessionStore.refreshAccount(false);
    } catch (err) {
      const msg = localizeBrokerBridgeError(err);
      feedback = { ok: false, text: msg };
    } finally {
      isMutating = false;
    }
  }

  function startInlineSlTp(pos: BrokerPositionItem) {
    if (slTpEditPosId === pos.id) {
      slTpEditPosId = null;
      return;
    }
    slTpEditPosId = pos.id;
    slInput = pos.stop_loss && pos.stop_loss > 0 ? String(pos.stop_loss) : '';
    tpInput = pos.take_profit && pos.take_profit > 0 ? String(pos.take_profit) : '';
  }

  async function saveInlineSlTp(pos: BrokerPositionItem) {
    if (isMutating) return;
    isMutating = true;
    feedback = null;
    try {
      const sl = parseManualNumericInput(slInput) ?? 0;
      const tp = parseManualNumericInput(tpInput) ?? 0;
      const resp = await modifyManualBrokerPosition(
        session.selectedBroker,
        pos.symbol,
        pos.id,
        sl,
        tp
      );
      slTpEditPosId = null;
      feedback = { ok: true, text: resp.message };
      onLog?.(resp.message, 'success');
      await brokerSessionStore.refreshAccount(false);
    } catch (err) {
      const msg = localizeBrokerBridgeError(err);
      feedback = { ok: false, text: msg };
    } finally {
      isMutating = false;
    }
  }
  function startInlineOrderModify(ord: BrokerOpenOrderItem) {
    if (editingOrderId === ord.order_id) {
      editingOrderId = null;
      return;
    }
    editingOrderId = ord.order_id;
    orderPriceInput = String(ord.price);
    orderSlInput = ord.stop_loss && ord.stop_loss > 0 ? String(ord.stop_loss) : '';
    orderTpInput = ord.take_profit && ord.take_profit > 0 ? String(ord.take_profit) : '';
  }

  async function saveInlineOrderModify(ord: BrokerOpenOrderItem) {
    if (isMutating) return;
    const nextPrice = parseManualNumericInput(orderPriceInput);
    if (nextPrice === undefined || nextPrice <= 0) {
      feedback = { ok: false, text: 'Harga pending order harus lebih besar dari 0.' };
      return;
    }
    isMutating = true;
    feedback = null;
    try {
      const sl = parseManualNumericInput(orderSlInput);
      const tp = parseManualNumericInput(orderTpInput);
      const resp = await modifyPendingBrokerOrder({
        broker_id: session.selectedBroker,
        symbol: ord.symbol,
        order_id: ord.order_id,
        side: ord.side,
        order_type: ord.order_type,
        quantity: ord.quantity,
        price: nextPrice,
        stop_loss: sl !== undefined && sl > 0 ? sl : null,
        take_profit: tp !== undefined && tp > 0 ? tp : null,
      });
      editingOrderId = null;
      feedback = { ok: true, text: resp.message };
      onLog?.(resp.message, 'success');
      await brokerSessionStore.refreshAccount(false);
    } catch (err) {
      const msg = localizeBrokerBridgeError(err);
      feedback = { ok: false, text: msg };
      onLog?.(`Ubah pending order gagal: ${msg}`, 'warn');
    } finally {
      isMutating = false;
    }
  }
</script>

<section class="bottom-trading-drawer obsidian-panel">
  {#if drawerState.isOpen}
    <div
      class="drawer-resizer"
      role="separator"
      aria-orientation="horizontal"
      onpointerdown={handleSplitterPointerDown}
      use:tooltip={{ label: 'Seret untuk mengatur tinggi panel posisi & riwayat', placement: 'top' }}
    >
      <div class="resizer-pill"></div>
    </div>
  {/if}

  <div class="drawer-bar">
    <div class="bar-left">
      <button
        type="button"
        class="tab-btn {drawerState.isOpen && drawerState.activeTab === 'positions' ? 'active' : ''}"
        onclick={() => openTab('positions')}
      >
        {$i18nTr('Posisi Aktif', 'Posisi Aktif', 'Positions')} ({session.positions.length})
      </button>
      <button
        type="button"
        class="tab-btn {drawerState.isOpen && drawerState.activeTab === 'orders' ? 'active' : ''}"
        onclick={() => openTab('orders')}
      >
        {$i18nTr('Pending Order', 'Pending Orders', 'Pending Orders')} ({session.openOrders.length})
      </button>
      <button
        type="button"
        class="tab-btn {drawerState.isOpen && drawerState.activeTab === 'history' ? 'active' : ''}"
        onclick={() => openTab('history')}
      >
        {$i18nTr('Riwayat Trade', 'Riwayat Trade', 'Trade History')}
      </button>
    </div>

    <div class="bar-right mono-nums">
      {#if session.summary}
        <span class="pnl-summary">
          Floating:
          <strong class={totalFloatingPnl >= 0 ? 'text-bull' : 'text-bear'}>
            {totalFloatingPnl >= 0 ? '+' : '-'}${Math.abs(totalFloatingPnl).toFixed(2)}
          </strong>
        </span>
      {/if}

      <button
        type="button"
        class="mini-tool-btn"
        aria-label={showChartLines ? 'Sembunyikan garis trading' : 'Tampilkan garis trading'}
        use:tooltip={{ label: showChartLines ? 'Sembunyikan garis trading di chart' : 'Tampilkan garis trading di chart', commandId: 'toggle-broker-chart-lines', placement: 'top' }}
        onclick={onToggleChartLines}
      >
        {#if showChartLines}<Eye size={11} />{:else}<EyeOff size={11} />{/if}
      </button>

      {#if session.positions.length > 0}
        {#if confirmCloseAll}
          <span class="close-all-confirm">
            <span>Tutup semua {session.positions.length} posisi?</span>
            <button type="button" class="btn-danger-xs" disabled={isMutating} onclick={handleExecuteCloseAll}>Ya</button>
            <button type="button" class="btn-neutral-xs" onclick={() => (confirmCloseAll = false)}>Batal</button>
          </span>
        {:else}
          <button
            type="button"
            class="btn-close-all"
            disabled={isMutating}
            onclick={() => (oneClickOrder ? handleExecuteCloseAll() : (confirmCloseAll = true))}
          >Close All</button>
        {/if}
      {/if}

      <button
        type="button"
        class="mini-tool-btn"
        aria-label={drawerState.isOpen ? 'Lipat Trading Drawer' : 'Buka Trading Drawer'}
        onclick={() => workspaceShellService.toggleBottomTradingDrawer()}
        use:tooltip={{ label: drawerState.isOpen ? 'Lipat Trading Drawer' : 'Buka Trading Drawer', commandId: 'toggle-bottom-trading-drawer', placement: 'top' }}
      >
        {#if drawerState.isOpen}<ChevronDown size={13} />{:else}<ChevronUp size={13} />{/if}
      </button>
    </div>
  </div>

  {#if drawerState.isOpen}
    <div class="drawer-content custom-scroll" style="height: {drawerState.heightPx}px;">
      {#if pendingRowAction}
        <div class="drawer-confirm-bar mono-nums">
          <span>{pendingRowAction.label}</span>
          <div class="confirm-btns">
            <button type="button" class="btn-danger-xs" disabled={isMutating} onclick={executePendingRowAction}>Ya</button>
            <button type="button" class="btn-neutral-xs" disabled={isMutating} onclick={() => (pendingRowAction = null)}>Batal</button>
          </div>
        </div>
      {/if}

      {#if feedback}
        <div class="drawer-feedback {feedback.ok ? 'ok' : 'err'} mono-nums">
          <span>{feedback.text}</span>
          <button type="button" onclick={() => (feedback = null)}><X size={11} /></button>
        </div>
      {/if}

      {#if drawerState.activeTab === 'positions'}
        {#if session.positions.length === 0}
          <div class="empty-row">{$i18nTr('Durung ono posisi aktif.', 'Tidak ada posisi aktif saat ini.', 'No open positions.')}</div>
        {:else}
          <table class="trade-table mono-nums">
            <thead>
              <tr>
                <th>Simbol</th>
                <th>Arah</th>
                <th>Lot</th>
                <th>Entry → Now</th>
                <th>SL / TP</th>
                <th>Proteksi EA</th>
                <th>PnL</th>
                <th class="right">Aksi Cepat</th>
              </tr>
            </thead>
            <tbody>
              {#each session.positions as pos (pos.id)}
                {@const prot = getProtection(pos.id)}
                {@const posMarket = session.selectedBroker === 'mt5' ? ((void session.symbolSpecs), brokerSessionStore.getMt5SymbolMarketStatus(pos.symbol)) : null}
                {@const posClosed = posMarket?.state === 'CLOSED'}
                <tr>
                  <td>
                    <strong>{pos.symbol}</strong>
                    {#if posMarket && posMarket.state !== 'OPEN'}
                      <span class="mkt-badge {posClosed ? 'closed' : 'warn'}" title={posMarket.reason}>
                        {posClosed ? 'CLOSED' : 'CLOSE-ONLY'}
                      </span>
                    {/if}
                  </td>
                  <td class={pos.side === 'LONG' ? 'text-bull' : 'text-bear'}><strong>{pos.side}</strong></td>
                  <td>{pos.size}</td>
                  <td>{pos.entry_price} → {pos.current_price ?? '--'}</td>
                  <td>
                    {#if slTpEditPosId === pos.id}
                      <div class="inline-sltp">
                        <input type="number" step="any" placeholder="SL" bind:value={slInput} />
                        <input type="number" step="any" placeholder="TP" bind:value={tpInput} />
                        <button type="button" class="act-ok" onclick={() => saveInlineSlTp(pos)}><Check size={10} /></button>
                        <button type="button" class="act-neutral" onclick={() => (slTpEditPosId = null)}><X size={10} /></button>
                      </div>
                    {:else}
                      <span class="text-bear">{pos.stop_loss ?? '--'}</span> / <span class="text-bull">{pos.take_profit ?? '--'}</span>
                    {/if}
                  </td>
                  <td>
                    {#if prot && (prot.bep_enabled || prot.trail_enabled || prot.partial_enabled)}
                      <span class="prot-pill" use:tooltip={{ label: formatProtectionSummaryBadge(prot), placement: 'top' }}>
                        {prot.bep_enabled && prot.bep_done ? 'BEP✓ ' : ''}{formatProtectionSummaryBadge(prot)}
                      </span>
                    {:else}
                      <span class="dim">--</span>
                    {/if}
                  </td>
                  <td class={pos.unrealized_pnl >= 0 ? 'text-bull' : 'text-bear'}>
                    <strong>{pos.unrealized_pnl >= 0 ? '+' : '-'}${Math.abs(pos.unrealized_pnl).toFixed(2)}</strong>
                  </td>
                  <td class="right actions-cell">
                    <button
                      type="button"
                      class="act-btn"
                      disabled={isMutating || posClosed}
                      onclick={() =>
                        requestRowAction(
                          `Quick BEP: geser SL ${pos.symbol} ke ${resolveQuickBepPrice(pos)}?`,
                          () => handleQuickBep(pos)
                        )}
                      use:tooltip={{ label: posClosed ? (posMarket?.reason || 'Market Closed') : 'Geser SL ke harga Entry', placement: 'top' }}
                    >BEP</button>
                    {#if session.selectedBroker === 'mt5'}
                      <button
                        type="button"
                        class="act-btn cyan"
                        onclick={() => {
                          editingProtectionOrder = null;
                          editingProtectionPos = pos;
                        }}
                        use:tooltip={{ label: 'Atur Auto-BEP, Trailing Mode R, & Partial TP', placement: 'top' }}
                      >
                        <Shield size={10} />
                        <span>Protect</span>
                      </button>
                    {/if}
                    <button
                      type="button"
                      class="act-btn"
                      disabled={posClosed}
                      use:tooltip={{ label: posClosed ? (posMarket?.reason || 'Market Closed') : 'Ubah SL / TP posisi', placement: 'top' }}
                      onclick={() => startInlineSlTp(pos)}
                    >SL/TP</button>
                    <button
                      type="button"
                      class="act-btn"
                      disabled={isMutating || posClosed}
                      use:tooltip={{ label: posClosed ? (posMarket?.reason || 'Market Closed') : 'Tutup 50% posisi', placement: 'top' }}
                      onclick={() =>
                        requestRowAction(
                          `Tutup 50% posisi ${pos.side} ${pos.symbol} (${pos.size})?`,
                          () => handleCloseFraction(pos, 50)
                        )}
                    >50%</button>
                    <button
                      type="button"
                      class="act-btn danger"
                      disabled={isMutating || posClosed}
                      use:tooltip={{ label: posClosed ? (posMarket?.reason || 'Market Closed') : 'Tutup penuh posisi', placement: 'top' }}
                      onclick={() =>
                        requestRowAction(
                          `Tutup penuh posisi ${pos.side} ${pos.symbol} (${pos.size})?`,
                          () => handleCloseFraction(pos, 100)
                        )}
                    >Close</button>
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        {/if}
      {:else if drawerState.activeTab === 'orders'}
        {#if session.openOrders.length === 0}
          <div class="empty-row">{$i18nTr('Gak ono pending order.', 'Tidak ada pending order.', 'No pending orders.')}</div>
        {:else}
          <table class="trade-table mono-nums">
            <thead>
              <tr>
                <th>Simbol</th>
                <th>Tipe</th>
                <th>Lot</th>
                <th>Harga</th>
                <th>SL / TP</th>
                <th>Pre-Setup EA</th>
                <th class="right">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {#each session.openOrders as ord (ord.order_id)}
                {@const ordMarket = session.selectedBroker === 'mt5' ? ((void session.symbolSpecs), brokerSessionStore.getMt5SymbolMarketStatus(ord.symbol)) : null}
                {@const ordClosed = ordMarket?.state === 'CLOSED'}
                {@const ordProt = getProtection(ord.order_id)}
                {@const hasOrdProt = Boolean(ordProt && (ordProt.bep_enabled || ordProt.trail_enabled || ordProt.partial_enabled))}
                <tr>
                  <td>
                    <strong>{ord.symbol}</strong>
                    {#if ordClosed}
                      <span class="mkt-badge closed" title={ordMarket?.reason}>CLOSED</span>
                    {/if}
                  </td>
                  <td class="text-warn"><strong>{ord.side} {ord.order_type}</strong></td>
                  <td>{ord.quantity}</td>
                  <td>
                    {#if editingOrderId === ord.order_id}
                      <div class="inline-sltp">
                        <input type="number" step="any" placeholder="Harga" bind:value={orderPriceInput} />
                      </div>
                    {:else}
                      {ord.price}
                    {/if}
                  </td>
                  <td>
                    {#if editingOrderId === ord.order_id}
                      <div class="inline-sltp">
                        <input type="number" step="any" placeholder="SL" bind:value={orderSlInput} />
                        <input type="number" step="any" placeholder="TP" bind:value={orderTpInput} />
                        <button type="button" class="act-ok" disabled={isMutating} onclick={() => saveInlineOrderModify(ord)}><Check size={10} /></button>
                        <button type="button" class="act-neutral" onclick={() => (editingOrderId = null)}><X size={10} /></button>
                      </div>
                    {:else}
                      {ord.stop_loss ?? '--'} / {ord.take_profit ?? '--'}
                    {/if}
                  </td>
                  <td>
                    {#if hasOrdProt && ordProt}
                      <span class="prot-pill armed" use:tooltip={{ label: `ARMED · ${formatProtectionSummaryBadge(ordProt)}`, placement: 'top' }}>
                        ARMED · {formatProtectionSummaryBadge(ordProt)}
                      </span>
                    {:else}
                      <span class="dim">--</span>
                    {/if}
                  </td>
                  <td class="right actions-cell">
                    {#if session.selectedBroker === 'mt5'}
                      <button
                        type="button"
                        class="act-btn cyan"
                        onclick={() => {
                          editingProtectionPos = null;
                          editingProtectionOrder = ord;
                        }}
                        use:tooltip={{ label: hasOrdProt ? 'Ubah Pre-Setup BEP / Trailing' : 'Pasang Pre-Setup BEP / Trailing sebelum kejemput', placement: 'top' }}
                      >
                        <Shield size={10} />
                        <span>{hasOrdProt ? 'Armed' : 'Pre-Setup'}</span>
                      </button>
                    {/if}
                    <button
                      type="button"
                      class="act-btn"
                      disabled={isMutating || ordClosed}
                      onclick={() => startInlineOrderModify(ord)}
                      use:tooltip={{ label: ordClosed ? (ordMarket?.reason || 'Market Closed') : 'Ubah harga, SL, atau TP pending order', placement: 'top' }}
                    >
                      <SlidersHorizontal size={10} />
                      <span>Modify</span>
                    </button>
                    <button
                      type="button"
                      class="act-btn danger"
                      disabled={isMutating || ordClosed}
                      use:tooltip={{ label: ordClosed ? (ordMarket?.reason || 'Market Closed') : 'Batalkan pending order', placement: 'top' }}
                      onclick={() =>
                        requestRowAction(
                          `Batalkan pending order ${ord.side} ${ord.order_type} ${ord.symbol} #${ord.order_id}?`,
                          () => handleCancelOrder(ord.symbol, ord.order_id)
                        )}
                    >
                      <Trash2 size={10} />
                      <span>Cancel</span>
                    </button>
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        {/if}
      {:else}
        <div class="history-hdr mono-nums">
          <div class="range-pills">
            {#each [1, 7, 30] as d}
              <button
                type="button"
                class="range-btn {session.historyDays === d ? 'active' : ''}"
                onclick={() => brokerSessionStore.refreshHistory(d as 1 | 7 | 30)}
              >
                {d === 1 ? 'Hari Ini' : `${d} Hari`}
              </button>
            {/each}
            <button type="button" class="mini-tool-btn" onclick={() => brokerSessionStore.refreshHistory()}>
              <RefreshCw size={11} class={session.isLoadingHistory ? 'spin' : ''} />
            </button>
          </div>
          <div class="hist-stats">
            <span>Realized: <strong class={historyTotalPnl >= 0 ? 'text-bull' : 'text-bear'}>{historyTotalPnl >= 0 ? '+' : '-'}${Math.abs(historyTotalPnl).toFixed(2)}</strong></span>
            <span>Win Rate: <strong>{historyWinRate}%</strong> ({historyWinCount}/{session.tradeHistory.length})</span>
          </div>
        </div>

        {#if session.tradeHistory.length === 0}
          <div class="empty-row">{session.isLoadingHistory ? 'Memuat riwayat trade...' : 'Belum ada riwayat trade tertutup pada rentang waktu ini.'}</div>
        {:else}
          <table class="trade-table mono-nums">
            <thead>
              <tr>
                <th>Waktu</th>
                <th>Simbol</th>
                <th>Arah</th>
                <th>Lot</th>
                <th>Entry → Exit</th>
                <th class="right">Realized PnL</th>
              </tr>
            </thead>
            <tbody>
              {#each session.tradeHistory as item (item.id)}
                <tr>
                  <td class="dim">{item.closed_at_ms > 0 ? new Date(item.closed_at_ms).toLocaleString() : '--'}</td>
                  <td><strong>{item.symbol}</strong></td>
                  <td class={item.side === 'LONG' ? 'text-bull' : 'text-bear'}>{item.side}</td>
                  <td>{item.volume || '--'}</td>
                  <td>{item.entry_price || '--'} → {item.exit_price || '--'}</td>
                  <td class="right {item.realized_pnl >= 0 ? 'text-bull' : 'text-bear'}">
                    <strong>{item.realized_pnl >= 0 ? '+' : '-'}${Math.abs(item.realized_pnl).toFixed(2)}</strong>
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        {/if}
      {/if}
    </div>
  {/if}
</section>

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
  .bottom-trading-drawer {
    display: flex;
    flex-direction: column;
    background: var(--bg-surface);
    border-top: 1px solid rgba(255, 255, 255, 0.08);
    flex-shrink: 0;
  }

  .drawer-resizer {
    height: 6px;
    cursor: ns-resize;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--bg-panel);
  }
  .drawer-resizer:hover .resizer-pill { background: var(--brand-cyan); }
  .resizer-pill {
    width: 36px;
    height: 2px;
    border-radius: 2px;
    background: rgba(255, 255, 255, 0.22);
  }

  .drawer-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 4px 10px;
    background: var(--bg-panel);
    min-height: 28px;
  }

  .bar-left, .bar-right {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .tab-btn {
    border: none;
    background: transparent;
    color: var(--text-muted);
    padding: 3px 8px;
    border-radius: 4px;
    font-size: 10.5px;
    font-weight: 700;
    cursor: pointer;
  }
  .tab-btn.active {
    background: color-mix(in srgb, var(--brand-cyan) 15%, transparent);
    color: var(--brand-cyan);
  }

  .pnl-summary { font-size: 10.5px; color: var(--text-muted); }

  .mini-tool-btn {
    border: none;
    background: var(--bg-elevated);
    color: var(--text-muted);
    padding: 3px 6px;
    border-radius: 4px;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
  }
  .mini-tool-btn:hover { color: var(--text-main); }

  .btn-close-all {
    border: none;
    background: color-mix(in srgb, var(--bear-color) 16%, transparent);
    color: var(--bear-color);
    padding: 3px 8px;
    border-radius: 4px;
    font-size: 10px;
    font-weight: 700;
    cursor: pointer;
  }

  .close-all-confirm {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 10px;
    color: var(--text-main);
  }
  .btn-danger-xs, .btn-neutral-xs {
    border: none;
    border-radius: 3px;
    padding: 2px 6px;
    font-size: 10px;
    font-weight: 700;
    cursor: pointer;
  }
  .btn-danger-xs { background: var(--bear-color); color: #fff; }
  .btn-neutral-xs { background: var(--bg-elevated); color: var(--text-muted); }

  .drawer-content {
    overflow: auto;
    padding: 6px 10px;
    font-size: 11px;
  }

  .drawer-confirm-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 5px 8px;
    border-radius: 5px;
    margin-bottom: 6px;
    background: color-mix(in srgb, var(--brand-cyan) 12%, var(--bg-panel));
    border: 1px solid color-mix(in srgb, var(--brand-cyan) 45%, transparent);
    color: var(--text-main);
    font-size: 10.5px;
  }
  .confirm-btns {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }

  .drawer-feedback {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 5px 8px;
    border-radius: 5px;
    margin-bottom: 6px;
    font-size: 10.5px;
  }
  .drawer-feedback.ok { background: color-mix(in srgb, var(--bull-color) 15%, transparent); color: var(--bull-color); }
  .drawer-feedback.err { background: color-mix(in srgb, var(--bear-color) 15%, transparent); color: var(--bear-color); }
  .drawer-feedback button { border: none; background: transparent; color: inherit; cursor: pointer; }

  .trade-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 10.5px;
  }
  .trade-table th {
    text-align: left;
    color: var(--text-dim);
    font-weight: 600;
    padding: 4px 6px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  }
  .trade-table td {
    padding: 5px 6px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.04);
    white-space: nowrap;
  }
  .trade-table .right { text-align: right; }

  .actions-cell { display: flex; justify-content: flex-end; gap: 4px; }

  .act-btn {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 2px 6px;
    border-radius: 4px;
    border: none;
    background: var(--bg-elevated);
    color: var(--text-main);
    font-size: 10px;
    font-weight: 700;
    cursor: pointer;
  }
  .act-btn.cyan { background: color-mix(in srgb, var(--brand-cyan) 16%, transparent); color: var(--brand-cyan); }
  .act-btn.danger { background: color-mix(in srgb, var(--bear-color) 16%, transparent); color: var(--bear-color); }

  .inline-sltp {
    display: inline-flex;
    align-items: center;
    gap: 3px;
  }
  .inline-sltp input {
    width: 64px;
    padding: 2px 4px;
    border-radius: 3px;
    border: 1px solid rgba(255, 255, 255, 0.14);
    background: var(--bg-panel);
    color: var(--text-main);
    font-size: 10px;
  }
  .act-ok, .act-neutral {
    border: none;
    border-radius: 3px;
    padding: 3px 5px;
    cursor: pointer;
  }
  .act-ok { background: var(--bull-color); color: #080a0f; }
  .act-neutral { background: var(--bg-elevated); color: var(--text-muted); }

  .prot-pill {
    padding: 1px 6px;
    border-radius: 4px;
    background: color-mix(in srgb, var(--status-warn, #f59e0b) 15%, transparent);
    color: var(--status-warn, #f59e0b);
    font-size: 9.5px;
    font-weight: 700;
  }

  .history-hdr {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px;
    margin-bottom: 6px;
  }
  .range-pills, .hist-stats {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 10.5px;
  }
  .range-btn {
    border: none;
    padding: 2px 8px;
    border-radius: 4px;
    background: var(--bg-panel);
    color: var(--text-muted);
    font-size: 10px;
    font-weight: 700;
    cursor: pointer;
  }
  .range-btn.active {
    background: color-mix(in srgb, var(--brand-cyan) 16%, transparent);
    color: var(--brand-cyan);
  }

  .empty-row {
    padding: 16px;
    text-align: center;
    color: var(--text-dim);
    font-size: 11px;
  }

  .text-bull { color: var(--bull-color); }
  .text-bear { color: var(--bear-color); }
  .text-warn { color: var(--status-warn, #f59e0b); }
  .dim { color: var(--text-dim); }

  .mkt-badge {
    display: inline-block;
    margin-left: 5px;
    padding: 0 4px;
    border-radius: var(--radius-xs, 3px);
    font-size: var(--font-size-2xs, 9px);
    font-weight: 800;
  }
  .mkt-badge.closed {
    background: color-mix(in srgb, var(--bear-color) 16%, transparent);
    color: var(--bear-color);
  }
  .mkt-badge.warn {
    background: color-mix(in srgb, var(--status-warn, #f59e0b) 16%, transparent);
    color: var(--status-warn, #f59e0b);
  }
  .act-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .prot-pill.armed {
    color: var(--brand-cyan);
    font-weight: 700;
  }
</style>
