<script lang="ts">
  import { onMount, tick } from 'svelte';
  import {
    tooltipController,
    type TooltipAnchorRect,
    type TooltipPlacement,
    type TooltipState,
  } from '../../services/tooltipService';

  const VIEWPORT_MARGIN = 8;
  const ANCHOR_GAP = 8;

  let snap = $state<TooltipState>(tooltipController.getSnapshot());
  let tipEl = $state<HTMLDivElement | null>(null);
  let coords = $state<{ x: number; y: number; ready: boolean }>({ x: 0, y: 0, ready: false });

  function resolvePreferredPlacement(
    anchor: TooltipAnchorRect,
    preferred: TooltipPlacement,
    vw: number,
    vh: number
  ): Exclude<TooltipPlacement, 'auto'> {
    if (preferred !== 'auto') return preferred;
    if (anchor.left < 64) return 'right';
    if (vw - anchor.right < 64) return 'left';
    if (anchor.top < 56) return 'bottom';
    if (vh - anchor.bottom < 56) return 'top';
    return 'bottom';
  }

  function computePosition(
    anchor: TooltipAnchorRect,
    tipW: number,
    tipH: number,
    preferred: TooltipPlacement
  ): { x: number; y: number } {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 720;

    let side = resolvePreferredPlacement(anchor, preferred, vw, vh);

    // Auto-flip jika sisi pilihan keluar dari batas viewport
    if (side === 'bottom' && anchor.bottom + ANCHOR_GAP + tipH > vh - VIEWPORT_MARGIN) {
      if (anchor.top - ANCHOR_GAP - tipH >= VIEWPORT_MARGIN) side = 'top';
    } else if (side === 'top' && anchor.top - ANCHOR_GAP - tipH < VIEWPORT_MARGIN) {
      if (anchor.bottom + ANCHOR_GAP + tipH <= vh - VIEWPORT_MARGIN) side = 'bottom';
    } else if (side === 'right' && anchor.right + ANCHOR_GAP + tipW > vw - VIEWPORT_MARGIN) {
      if (anchor.left - ANCHOR_GAP - tipW >= VIEWPORT_MARGIN) side = 'left';
    } else if (side === 'left' && anchor.left - ANCHOR_GAP - tipW < VIEWPORT_MARGIN) {
      if (anchor.right + ANCHOR_GAP + tipW <= vw - VIEWPORT_MARGIN) side = 'right';
    }

    let x = 0;
    let y = 0;
    const centerX = anchor.left + anchor.width / 2;
    const centerY = anchor.top + anchor.height / 2;

    if (side === 'top') {
      x = centerX - tipW / 2;
      y = anchor.top - ANCHOR_GAP - tipH;
    } else if (side === 'bottom') {
      x = centerX - tipW / 2;
      y = anchor.bottom + ANCHOR_GAP;
    } else if (side === 'left') {
      x = anchor.left - ANCHOR_GAP - tipW;
      y = centerY - tipH / 2;
    } else {
      x = anchor.right + ANCHOR_GAP;
      y = centerY - tipH / 2;
    }

    const maxX = Math.max(VIEWPORT_MARGIN, vw - tipW - VIEWPORT_MARGIN);
    const maxY = Math.max(VIEWPORT_MARGIN, vh - tipH - VIEWPORT_MARGIN);

    return {
      x: Math.round(Math.min(maxX, Math.max(VIEWPORT_MARGIN, x))),
      y: Math.round(Math.min(maxY, Math.max(VIEWPORT_MARGIN, y))),
    };
  }

  async function reposition() {
    if (!snap.visible || !snap.anchorRect) {
      coords = { x: 0, y: 0, ready: false };
      return;
    }
    await tick();
    if (!tipEl || !snap.visible || !snap.anchorRect) return;
    const tipW = tipEl.offsetWidth || 160;
    const tipH = tipEl.offsetHeight || 28;
    const next = computePosition(snap.anchorRect, tipW, tipH, snap.placement);
    coords = { x: next.x, y: next.y, ready: true };
  }

  onMount(() => {
    const unsub = tooltipController.subscribe((next) => {
      snap = next;
      void reposition();
    });
    return () => {
      unsub();
    };
  });
</script>

{#if snap.visible && snap.label}
  <div
    bind:this={tipEl}
    class="neo-tooltip-host"
    class:is-ready={coords.ready}
    role="tooltip"
    style="left: {coords.x}px; top: {coords.y}px;"
  >
    <span class="neo-tooltip-label">{snap.label}</span>
    {#if snap.keys.length > 0}
      <span class="neo-tooltip-keys" aria-hidden="true">
        {#each snap.keys as k}
          <kbd class="neo-tooltip-kbd">{k}</kbd>
        {/each}
      </span>
    {/if}
  </div>
{/if}

<style>
  .neo-tooltip-host {
    position: fixed;
    z-index: 9999;
    pointer-events: none;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    max-width: 320px;
    padding: 5px 8px;
    border-radius: 6px;
    background: var(--bg-elevated, #1e1e1e);
    color: var(--text-main, #f7f7f7);
    border: 1px solid var(--border-medium, rgba(255, 255, 255, 0.14));
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.48);
    font-family: var(--font-ui, sans-serif);
    font-size: 11px;
    font-weight: 600;
    line-height: 1.25;
    white-space: nowrap;
    opacity: 0;
    transform: translateY(2px);
    transition: opacity 90ms ease-out, transform 90ms ease-out;
  }

  .neo-tooltip-host.is-ready {
    opacity: 1;
    transform: translateY(0);
  }

  @media (prefers-reduced-motion: reduce) {
    .neo-tooltip-host {
      transition: none;
      transform: none;
    }
  }

  .neo-tooltip-label {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .neo-tooltip-keys {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    flex-shrink: 0;
  }

  .neo-tooltip-kbd {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 18px;
    height: 17px;
    padding: 0 5px;
    border-radius: 4px;
    background: var(--bg-panel, #171717);
    border: 1px solid var(--border-bright, rgba(255, 255, 255, 0.18));
    color: var(--text-muted, #a3a3a3);
    font-family: var(--font-code, monospace);
    font-size: 10px;
    font-weight: 700;
    line-height: 1;
  }
</style>
