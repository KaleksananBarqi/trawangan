<script lang="ts">
  import { onMount } from 'svelte';
  import { Check, GripVertical, X } from '@lucide/svelte';
  import {
    brokerSessionStore,
    type BrokerSessionState,
  } from '../../services/brokerSessionStore';
  import {
    placeManualBrokerOrder,
    localizeBrokerBridgeError,
    parseManualNumericInput,
  } from '../../services/brokerBridgeService';
  import { tooltip } from '../../services/tooltipService';
  import { resolveInstrumentIdentity } from '../../services/instrumentIdentity';

  interface Props {
    symbol: string;
    currentPrice?: number | null;
    visible: boolean;
    oneClickOrder: boolean;
    onLog?: (msg: string, level?: 'info' | 'success' | 'warn') => void;
  }

  let {
    symbol,
    currentPrice = null,
    visible,
    oneClickOrder,
    onLog,
  }: Props = $props();

  const STORAGE_KEY = 'trawangan_quick_trade_bar_pos_v1';
  const DEFAULT_POS = { x: 14, y: 44 };

  let session = $state<BrokerSessionState>(brokerSessionStore.getSnapshot());
  let lotInput = $state('0.01');
  let pendingSide = $state<'BUY' | 'SELL' | null>(null);
  let isSending = $state(false);
  let statusMsg = $state<string | null>(null);
  let statusTimer: ReturnType<typeof setTimeout> | null = null;

  // State posisi & drag agar Floating Quick Trade Bar bisa digeser bebas di atas chart
  let wrapEl = $state<HTMLDivElement | null>(null);
  let posX = $state(DEFAULT_POS.x);
  let posY = $state(DEFAULT_POS.y);
  let isDragging = $state(false);
  let dragOrigin = { clientX: 0, clientY: 0, startX: DEFAULT_POS.x, startY: DEFAULT_POS.y };

  function clampPosition(x: number, y: number): { x: number; y: number } {
    const parent = wrapEl?.parentElement;
    if (!parent || !wrapEl) {
      return { x: Math.max(6, x), y: Math.max(6, y) };
    }
    const maxX = Math.max(6, parent.clientWidth - wrapEl.offsetWidth - 6);
    const maxY = Math.max(6, parent.clientHeight - wrapEl.offsetHeight - 6);
    return {
      x: Math.min(maxX, Math.max(6, Math.round(x))),
      y: Math.min(maxY, Math.max(6, Math.round(y))),
    };
  }

  function persistPosition(x: number, y: number) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ x, y }));
    } catch {
      // Abaikan jika penyimpanan lokal tidak tersedia
    }
  }

  function handleDragStart(e: PointerEvent) {
    e.stopPropagation();
    e.preventDefault();
    isDragging = true;
    dragOrigin = {
      clientX: e.clientX,
      clientY: e.clientY,
      startX: posX,
      startY: posY,
    };
    (e.currentTarget as HTMLElement)?.setPointerCapture?.(e.pointerId);
  }

  function handleDragMove(e: PointerEvent) {
    if (!isDragging) return;
    e.stopPropagation();
    const clamped = clampPosition(
      dragOrigin.startX + (e.clientX - dragOrigin.clientX),
      dragOrigin.startY + (e.clientY - dragOrigin.clientY)
    );
    posX = clamped.x;
    posY = clamped.y;
  }

  function handleDragEnd(e: PointerEvent) {
    if (!isDragging) return;
    e.stopPropagation();
    isDragging = false;
    try {
      (e.currentTarget as HTMLElement)?.releasePointerCapture?.(e.pointerId);
    } catch {
      // Abaikan jika pointer capture sudah dilepas
    }
    persistPosition(posX, posY);
  }

  function handleResetPosition() {
    posX = DEFAULT_POS.x;
    posY = DEFAULT_POS.y;
    persistPosition(posX, posY);
  }

  onMount(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { x?: number; y?: number };
        if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
          posX = Math.max(6, parsed.x);
          posY = Math.max(6, parsed.y);
        }
      }
    } catch {
      // Gunakan posisi default jika data tersimpan tidak valid
    }

    const unsub = brokerSessionStore.subscribe((snap) => {
      session = snap;
    });
    return () => {
      unsub();
      if (statusTimer) {
        clearTimeout(statusTimer);
        statusTimer = null;
      }
    };
  });

  const cleanSymbol = $derived(
    resolveInstrumentIdentity(symbol, { activeVenue: session.selectedBroker || undefined }).symbol
  );
  const isMt5Symbol = $derived(
    session.selectedBroker === 'mt5' || symbol.toLowerCase().startsWith('mt5:')
  );
  const spec = $derived(session.symbolSpecs[cleanSymbol]);
  const mt5MarketStatus = $derived.by(() => {
    if (!isMt5Symbol) return null;
    void session.symbolSpecs;
    return brokerSessionStore.getMt5SymbolMarketStatus(cleanSymbol);
  });
  const isMarketBlocked = $derived(
    isMt5Symbol && mt5MarketStatus !== null && mt5MarketStatus.state !== 'OPEN'
  );
  const bidPrice = $derived(spec && spec.bid > 0 ? spec.bid : currentPrice);
  const askPrice = $derived(spec && spec.ask > 0 ? spec.ask : currentPrice);
  const digits = $derived(spec?.digits ?? 2);
  const spreadLabel = $derived(
    spec && spec.spread > 0
      ? `${spec.spread}pt`
      : bidPrice && askPrice && askPrice > bidPrice
        ? (askPrice - bidPrice).toFixed(digits)
        : null
  );

  async function executeMarketOrder(side: 'BUY' | 'SELL') {
    if (isMarketBlocked) return;
    const qty = parseManualNumericInput(lotInput);
    if (qty === undefined || qty <= 0 || !cleanSymbol || isSending) return;
    isSending = true;
    statusMsg = null;
    try {
      const resp = await placeManualBrokerOrder({
        broker_id: session.selectedBroker,
        symbol: cleanSymbol,
        side,
        order_type: 'MARKET',
        quantity: qty,
      });
      pendingSide = null;
      statusMsg = `${side} ${qty} OK`;
      onLog?.(resp.message, 'success');
      await brokerSessionStore.refreshAccount(false);
      if (statusTimer) clearTimeout(statusTimer);
      statusTimer = setTimeout(() => {
        statusMsg = null;
        statusTimer = null;
      }, 2200);
    } catch (err) {
      const msg = localizeBrokerBridgeError(err);
      statusMsg = msg;
      onLog?.(`Quick order gagal: ${msg}`, 'warn');
    } finally {
      isSending = false;
    }
  }

  function handleSideClick(side: 'BUY' | 'SELL') {
    if (isMarketBlocked) return;
    if (oneClickOrder) {
      void executeMarketOrder(side);
    } else {
      pendingSide = side;
    }
  }
</script>

{#if visible && session.verifiedBrokers.length > 0}
  <div
    bind:this={wrapEl}
    class="quick-trade-wrap mono-nums {isDragging ? 'is-dragging' : ''}"
    style="left: {posX}px; top: {posY}px;"
  >
    <div class="quick-trade-pill obsidian-panel">
      <div
        class="qt-drag-handle"
        role="button"
        tabindex="0"
        aria-label="Geser Quick Trade Bar"
        use:tooltip={{ label: 'Geser Quick Trade Bar (Klik 2x reset)', commandId: 'toggle-floating-quick-trade', placement: 'top' }}
        onpointerdown={handleDragStart}
        onpointermove={handleDragMove}
        onpointerup={handleDragEnd}
        onpointercancel={handleDragEnd}
        ondblclick={handleResetPosition}
      >
        <GripVertical size={12} />
      </div>

      <button
        type="button"
        class="qt-btn sell"
        disabled={isSending || isMarketBlocked}
        onclick={() => handleSideClick('SELL')}
        use:tooltip={{ label: isMarketBlocked ? (mt5MarketStatus?.reason || 'Market Tutup') : 'Market SELL / SHORT', placement: 'top' }}
      >
        <span class="qt-side">SELL</span>
        <span class="qt-px">{bidPrice ? bidPrice.toFixed(digits) : '--'}</span>
      </button>

      <div class="qt-lot-box">
        <input
          type="number"
          step="any"
          min="0"
          class="qt-lot-inp"
          bind:value={lotInput}
          aria-label="Quick Lot Size"
        />
        {#if isMarketBlocked && mt5MarketStatus}
          <span class="qt-closed-badge" use:tooltip={{ label: mt5MarketStatus.reason || 'Market Tutup', placement: 'top' }}>
            {mt5MarketStatus.state === 'CLOSE_ONLY' ? 'CLOSE-ONLY' : 'CLOSED'}
          </span>
        {:else if spreadLabel}
          <span class="qt-spread">Spr {spreadLabel}</span>
        {/if}
      </div>

      <button
        type="button"
        class="qt-btn buy"
        disabled={isSending || isMarketBlocked}
        onclick={() => handleSideClick('BUY')}
        use:tooltip={{ label: isMarketBlocked ? (mt5MarketStatus?.reason || 'Market Tutup') : 'Market BUY / LONG', placement: 'top' }}
      >
        <span class="qt-side">BUY</span>
        <span class="qt-px">{askPrice ? askPrice.toFixed(digits) : '--'}</span>
      </button>
    </div>

    {#if pendingSide}
      <div class="qt-confirm obsidian-panel">
        <span>{pendingSide} MARKET {lotInput} {cleanSymbol}?</span>
        <button type="button" class="qt-ok" disabled={isSending} onclick={() => executeMarketOrder(pendingSide!)}>
          <Check size={11} />
          <span>Gas</span>
        </button>
        <button type="button" class="qt-no" onclick={() => (pendingSide = null)}>
          <X size={11} />
        </button>
      </div>
    {:else if statusMsg}
      <div class="qt-status obsidian-panel">{statusMsg}</div>
    {/if}
  </div>
{/if}

<style>
  .quick-trade-wrap {
    position: absolute;
    z-index: 22;
    display: flex;
    flex-direction: column;
    gap: 4px;
    pointer-events: auto;
  }
  .quick-trade-wrap.is-dragging {
    user-select: none;
  }

  .qt-drag-handle {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 4px 2px;
    color: var(--text-dim);
    cursor: grab;
    touch-action: none;
    border-radius: 4px;
  }
  .qt-drag-handle:hover {
    color: var(--text-main);
    background: var(--bg-elevated);
  }
  .quick-trade-wrap.is-dragging .qt-drag-handle {
    cursor: grabbing;
    color: var(--brand-cyan);
  }

  .quick-trade-pill {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 3px 4px;
    border-radius: 7px;
    background: color-mix(in srgb, var(--bg-surface) 92%, transparent);
    border: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.14));
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.45);
  }

  .qt-btn {
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 3px 8px;
    border-radius: 5px;
    border: none;
    cursor: pointer;
    line-height: 1.15;
  }
  .qt-btn.sell {
    background: color-mix(in srgb, var(--bear-color) 18%, transparent);
    color: var(--bear-color);
  }
  .qt-btn.sell:hover { background: color-mix(in srgb, var(--bear-color) 30%, transparent); }
  .qt-btn.buy {
    background: color-mix(in srgb, var(--bull-color) 18%, transparent);
    color: var(--bull-color);
  }
  .qt-btn.buy:hover { background: color-mix(in srgb, var(--bull-color) 30%, transparent); }
  .qt-side { font-size: 9px; font-weight: 800; }
  .qt-px { font-size: 11px; font-weight: 700; }

  .qt-lot-box {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 1px;
  }

  .qt-lot-inp {
    width: 54px;
    padding: 2px 4px;
    border-radius: 4px;
    border: 1px solid rgba(255, 255, 255, 0.1);
    background: var(--bg-panel);
    color: var(--text-main);
    font-size: 11px;
    font-weight: 700;
    text-align: center;
  }

  .qt-spread {
    font-size: 8.5px;
    color: var(--text-dim);
  }
  .qt-closed-badge {
    font-size: 8.5px;
    font-weight: 800;
    color: var(--bear-color);
  }
  .qt-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .qt-confirm,
  .qt-status {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 8px;
    border-radius: 6px;
    background: var(--bg-surface);
    border: 1px solid var(--brand-cyan);
    font-size: 10.5px;
    color: var(--text-main);
  }

  .qt-ok,
  .qt-no {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 2px 6px;
    border-radius: 4px;
    border: none;
    cursor: pointer;
    font-size: 10px;
    font-weight: 700;
  }
  .qt-ok { background: var(--brand-cyan); color: #080a0f; }
  .qt-no { background: var(--bg-elevated); color: var(--text-muted); }
</style>
