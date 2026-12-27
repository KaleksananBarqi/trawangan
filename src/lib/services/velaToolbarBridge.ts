// Bridge UI 1-pintu antara floating toolbar `.vela-dpop` milik Vela dan DrawingTextPopover v2 trawangan.

import { isTextCapableDrawingType } from './drawingTextHelper';

export interface RectLike {
  left: number;
  top: number;
  width: number;
  height: number;
  right?: number;
  bottom?: number;
}

export interface ToolbarRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface PopoverSize {
  width: number;
  height: number;
}

export interface FloatingPopoverPosition {
  left: number;
  top: number;
  placement: 'bottom' | 'top';
}

export interface SelectedDrawingSummary {
  id: string;
  type: string;
  hasText: boolean;
}

export interface OpenTextPopoverPayload {
  id: string;
  type: string;
  anchorRect: ToolbarRect;
}

export interface VelaToolbarBridgeLabels {
  buttonTitle?: string;
  buttonAriaLabel?: string;
}

export interface VelaToolbarBridgeOptions {
  container: HTMLElement;
  getSelectedDrawing: () => SelectedDrawingSummary | null;
  isTextPopoverOpen: () => boolean;
  onToggleTextPopover: (anchorRect: ToolbarRect) => void;
  onOpenTextPopover: (payload: OpenTextPopoverPayload) => void;
  labels?: VelaToolbarBridgeLabels;
  getLabels?: () => VelaToolbarBridgeLabels;
}

export interface VelaToolbarBridge {
  sync(): void;
  getToolbarRect(): ToolbarRect | null;
  destroy(): void;
}

const DEFAULT_GAP = 6;
const DEFAULT_PADDING = 8;

const TEXT_BTN_SELECTOR = '.trawangan-dpop-text-btn';
const TEXT_DIVIDER_ATTR = 'data-trawangan-text-divider';
const TEXT_BTN_ATTR = 'data-trawangan-text-btn';
const TRAILING_ACTION_SELECTOR = [
  '[data-tip="Settings"]',
  '[data-tip="Position size"]',
  '[data-tip="Levels"]',
  '[data-tip="Lock"]',
  '[data-tip="Delete"]',
  '[data-tip="More"]',
].join(', ');

// Ikon Lucide `Type` 14px tajam untuk tombol teks terpadu di `.vela-dpop`.
const TYPE_ICON_SVG =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<polyline points="4 7 4 4 20 4 20 7"></polyline>' +
  '<line x1="9" x2="15" y1="20" y2="20"></line>' +
  '<line x1="12" x2="12" y1="4" y2="20"></line>' +
  '</svg>';

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(value, max));
}

function toToolbarRect(rect: RectLike): ToolbarRect {
  const right = typeof rect.right === 'number' ? rect.right : rect.left + rect.width;
  const bottom = typeof rect.bottom === 'number' ? rect.bottom : rect.top + rect.height;
  return {
    left: rect.left,
    top: rect.top,
    right,
    bottom,
    width: rect.width,
    height: rect.height,
  };
}

/**
 * Menghitung posisi floating popover relatif terhadap `containerRect` agar tidak pernah
 * terpotong tepi layar dan otomatis flip ke atas saat ruang bawah sempit.
 */
export function computeFloatingPopoverPosition(
  anchorRect: RectLike | null | undefined,
  containerRect: RectLike,
  popoverSize: PopoverSize,
  gap: number = DEFAULT_GAP,
  padding: number = DEFAULT_PADDING
): FloatingPopoverPosition {
  const containerWidth = Math.max(0, Number.isFinite(containerRect.width) ? containerRect.width : 0);
  const containerHeight = Math.max(0, Number.isFinite(containerRect.height) ? containerRect.height : 0);
  const popWidth = Math.max(0, Number.isFinite(popoverSize.width) ? popoverSize.width : 0);
  const popHeight = Math.max(0, Number.isFinite(popoverSize.height) ? popoverSize.height : 0);

  const maxLeft = Math.max(padding, containerWidth - popWidth - padding);
  const maxTop = Math.max(padding, containerHeight - popHeight - padding);

  // Fallback center-top bila anchor tidak tersedia atau berukuran nol.
  if (
    !anchorRect ||
    !Number.isFinite(anchorRect.left) ||
    !Number.isFinite(anchorRect.top) ||
    (anchorRect.width <= 0 && anchorRect.height <= 0)
  ) {
    return {
      left: Math.round(clamp((containerWidth - popWidth) / 2, padding, maxLeft)),
      top: Math.round(clamp(padding, padding, maxTop)),
      placement: 'bottom',
    };
  }

  const relLeft = anchorRect.left - containerRect.left;
  const relTop = anchorRect.top - containerRect.top;
  const anchorBottom = typeof anchorRect.bottom === 'number' ? anchorRect.bottom : anchorRect.top + anchorRect.height;
  const relBottom = anchorBottom - containerRect.top;

  const left = Math.round(clamp(relLeft, padding, maxLeft));
  const bottomTop = relBottom + gap;
  const topTop = relTop - popHeight - gap;

  const spaceBelow = containerHeight - padding - relBottom - gap;
  const spaceAbove = relTop - gap - padding;

  if (bottomTop + popHeight <= containerHeight - padding) {
    return {
      left,
      top: Math.round(clamp(bottomTop, padding, maxTop)),
      placement: 'bottom',
    };
  }

  if (topTop >= padding || spaceAbove > spaceBelow) {
    return {
      left,
      top: Math.round(clamp(topTop, padding, maxTop)),
      placement: 'top',
    };
  }

  return {
    left,
    top: Math.round(clamp(bottomTop, padding, maxTop)),
    placement: 'bottom',
  };
}

/**
 * Mencari titik sisip tombol `T` tepat sebelum kelompok aksi akhir (Settings/Levels/Lock/Delete/More)
 * dan divider bawaan Vela agar susunan toolbar konsisten.
 */
function findInsertionReference(bar: HTMLElement): HTMLElement | null {
  const trailing = bar.querySelector(TRAILING_ACTION_SELECTOR) as HTMLElement | null;
  if (!trailing) return null;

  const prev = trailing.previousSibling as HTMLElement | null;
  if (
    prev &&
    prev.tagName === 'DIV' &&
    prev.getAttribute(TEXT_DIVIDER_ATTR) !== '1' &&
    prev.getAttribute(TEXT_BTN_ATTR) !== '1'
  ) {
    return prev;
  }

  return trailing;
}

/**
 * Memasang observer ringan pada `container` untuk:
 * 1. Menyisipkan 1 tombol `T` bergaya trawangan ke dalam `.vela-dpop`.
 * 2. Menyinkronkan indikator `data-has-text` dan `.is-active`.
 * 3. Menangkap event `trawangan:edit-drawing-text` (double-click patch WS1).
 */
export function createVelaToolbarBridge(options: VelaToolbarBridgeOptions): VelaToolbarBridge {
  const { container, getSelectedDrawing, isTextPopoverOpen, onToggleTextPopover, onOpenTextPopover } = options;

  let destroyed = false;

  function resolveLabels(): { buttonTitle: string; buttonAriaLabel: string } {
    const dynamic = options.getLabels?.();
    return {
      buttonTitle: dynamic?.buttonTitle ?? options.labels?.buttonTitle ?? 'Teks & Tipografi (F2)',
      buttonAriaLabel: dynamic?.buttonAriaLabel ?? options.labels?.buttonAriaLabel ?? 'Atur Teks & Tipografi',
    };
  }

  function findDpop(): HTMLElement | null {
    return container.querySelector('.vela-dpop') as HTMLElement | null;
  }

  function findBar(dpop: HTMLElement): HTMLElement | null {
    return (dpop.firstElementChild as HTMLElement | null) ?? null;
  }

  function removeInjected(root: HTMLElement): void {
    root.querySelectorAll(TEXT_BTN_SELECTOR).forEach((node) => node.remove());
    root.querySelectorAll(`[${TEXT_DIVIDER_ATTR}="1"]`).forEach((node) => node.remove());
  }

  function getToolbarRect(): ToolbarRect | null {
    const dpop = findDpop();
    if (!dpop) return null;
    const rect = dpop.getBoundingClientRect();
    if (rect.width <= 0 && rect.height <= 0) return null;
    return toToolbarRect(rect);
  }

  function resolveFallbackAnchorRect(): ToolbarRect {
    const cRect = container.getBoundingClientRect();
    const width = Math.min(288, Math.max(120, cRect.width - DEFAULT_PADDING * 2));
    const left = cRect.left + (cRect.width - width) / 2;
    const top = cRect.top + 56;
    return {
      left,
      top,
      right: left + width,
      bottom: top + 1,
      width,
      height: 1,
    };
  }

  function createTextButton(): HTMLButtonElement {
    const { buttonTitle, buttonAriaLabel } = resolveLabels();
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'vela-dpop-btn trawangan-dpop-text-btn';
    btn.setAttribute(TEXT_BTN_ATTR, '1');
    btn.setAttribute('title', buttonTitle);
    btn.setAttribute('aria-label', buttonAriaLabel);
    btn.innerHTML = TYPE_ICON_SVG;

    btn.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
    });

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      e.preventDefault();
      const rect = getToolbarRect() ?? toToolbarRect(btn.getBoundingClientRect());
      onToggleTextPopover(rect);
    });

    return btn;
  }

  function sync(): void {
    if (destroyed) return;
    const dpop = findDpop();
    if (!dpop) return;

    const selected = getSelectedDrawing();
    const textCapable = Boolean(selected && isTextCapableDrawingType(selected.type));

    if (!textCapable) {
      removeInjected(dpop);
      return;
    }

    const bar = findBar(dpop);
    if (!bar) return;

    let btn = bar.querySelector(TEXT_BTN_SELECTOR) as HTMLButtonElement | null;
    if (!btn) {
      btn = createTextButton();
      const refNode = findInsertionReference(bar);
      if (refNode) {
        const prev = refNode.previousSibling as HTMLElement | null;
        const needsLeadingDivider =
          Boolean(prev) &&
          prev?.tagName !== 'DIV' &&
          !(prev?.classList?.contains?.('vela-dpop-grip'));
        if (needsLeadingDivider) {
          const divider = document.createElement('div');
          divider.className = 'trawangan-dpop-divider';
          divider.setAttribute(TEXT_DIVIDER_ATTR, '1');
          bar.insertBefore(divider, refNode);
        }
        bar.insertBefore(btn, refNode);
      } else {
        bar.appendChild(btn);
      }
    }

    const hasTextStr = selected?.hasText ? 'true' : 'false';
    if (btn.getAttribute('data-has-text') !== hasTextStr) {
      btn.setAttribute('data-has-text', hasTextStr);
    }

    const { buttonTitle, buttonAriaLabel } = resolveLabels();
    const active = isTextPopoverOpen();
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    if (btn.getAttribute('title') !== buttonTitle) {
      btn.setAttribute('title', buttonTitle);
    }
    if (btn.getAttribute('aria-label') !== buttonAriaLabel) {
      btn.setAttribute('aria-label', buttonAriaLabel);
    }
  }

  function handleEditDrawingTextEvent(e: Event): void {
    const ev = e as CustomEvent<{ id?: unknown; type?: unknown }>;
    const detail = ev.detail;
    if (!detail || typeof detail.id !== 'string' || typeof detail.type !== 'string') return;
    if (!isTextCapableDrawingType(detail.type)) return;

    ev.preventDefault();
    const anchorRect = getToolbarRect() ?? resolveFallbackAnchorRect();
    onOpenTextPopover({
      id: detail.id,
      type: detail.type,
      anchorRect,
    });
  }

  const observer =
    typeof MutationObserver !== 'undefined'
      ? new MutationObserver(() => {
          sync();
        })
      : null;

  observer?.observe(container, { childList: true, subtree: true });
  container.addEventListener('trawangan:edit-drawing-text', handleEditDrawingTextEvent);

  // Sinkronisasi awal bila `.vela-dpop` sudah tampil saat bridge dipasang.
  sync();

  return {
    sync,
    getToolbarRect,
    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      observer?.disconnect();
      container.removeEventListener('trawangan:edit-drawing-text', handleEditDrawingTextEvent);
      removeInjected(container);
    },
  };
}
