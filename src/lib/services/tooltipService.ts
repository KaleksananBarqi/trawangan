/**
 * Layanan Tooltip Mengambang Global Bergaya Neo-Quant
 *
 * Mengatur tampilan tooltip terpusat untuk tombol aksi dengan dukungan:
 * - Lookup kombinasi tombol otomatis dari commandDispatcher (Single Source of Truth)
 * - Delay awal 180ms + warm-swap 0ms saat berpindah antar tombol berdekatan
 * - Auto-dismiss saat klik, scroll, blur, atau tekan Escape
 * - Pengabaian otomatis pada perangkat layar sentuh (pointer: coarse)
 */

import { getCommandKeys } from './commandDispatcher';

export const TOOLTIP_OPEN_DELAY_MS = 180;
export const TOOLTIP_WARM_WINDOW_MS = 350;

export type TooltipPlacement = 'top' | 'bottom' | 'left' | 'right' | 'auto';

export interface TooltipAnchorRect {
  top: number;
  left: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface TooltipConfig {
  label: string;
  commandId?: string;
  keys?: string[];
  placement?: TooltipPlacement;
  disabled?: boolean;
}

export type TooltipOptions = string | TooltipConfig | null | undefined;

export interface TooltipState {
  visible: boolean;
  label: string;
  keys: string[];
  anchorRect: TooltipAnchorRect | null;
  placement: TooltipPlacement;
}

interface ResolvedTooltip {
  label: string;
  keys: string[];
  placement: TooltipPlacement;
  disabled: boolean;
}

export function resolveTooltipOptions(
  options: TooltipOptions,
  resolveKeysFn: (commandId: string) => string[] | undefined = getCommandKeys
): ResolvedTooltip {
  if (!options) {
    return { label: '', keys: [], placement: 'auto', disabled: true };
  }
  if (typeof options === 'string') {
    const trimmed = options.trim();
    return {
      label: trimmed,
      keys: [],
      placement: 'auto',
      disabled: trimmed.length === 0,
    };
  }
  const label = (options.label || '').trim();
  const keys =
    options.keys && options.keys.length > 0
      ? [...options.keys]
      : options.commandId
        ? resolveKeysFn(options.commandId) ?? []
        : [];
  return {
    label,
    keys,
    placement: options.placement ?? 'auto',
    disabled: Boolean(options.disabled) || label.length === 0,
  };
}

export interface TooltipControllerDeps {
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (id: ReturnType<typeof setTimeout>) => void;
  resolveKeys?: (commandId: string) => string[] | undefined;
  scheduleMicrotask?: (fn: () => void) => void;
}

export function createTooltipController(deps: TooltipControllerDeps = {}) {
  const now = deps.now ?? (() => Date.now());
  const setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((id) => clearTimeout(id));
  const resolveKeys = deps.resolveKeys ?? getCommandKeys;
  const scheduleMicrotask =
    deps.scheduleMicrotask ??
    ((fn: () => void) => {
      if (typeof queueMicrotask === 'function') queueMicrotask(fn);
      else Promise.resolve().then(fn);
    });

  let state: TooltipState = {
    visible: false,
    label: '',
    keys: [],
    anchorRect: null,
    placement: 'auto',
  };

  let activeOwner: unknown = null;
  let openTimer: ReturnType<typeof setTimeout> | null = null;
  let lastClosedAt = 0;
  let updateNotifySeq = 0;
  const listeners = new Set<(snap: TooltipState) => void>();

  function isSameAnchorRect(a: TooltipAnchorRect | null, b: TooltipAnchorRect): boolean {
    if (!a) return false;
    return (
      Math.round(a.top) === Math.round(b.top) &&
      Math.round(a.left) === Math.round(b.left) &&
      Math.round(a.right) === Math.round(b.right) &&
      Math.round(a.bottom) === Math.round(b.bottom) &&
      Math.round(a.width) === Math.round(b.width) &&
      Math.round(a.height) === Math.round(b.height)
    );
  }

  function isSameKeys(a: string[], b: string[]): boolean {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  }

  function getSnapshot(): TooltipState {
    return {
      ...state,
      keys: [...state.keys],
      anchorRect: state.anchorRect ? { ...state.anchorRect } : null,
    };
  }

  function notify() {
    const snap = getSnapshot();
    for (const fn of listeners) {
      fn(snap);
    }
  }

  function clearPendingOpen() {
    if (openTimer !== null) {
      clearTimer(openTimer);
      openTimer = null;
    }
  }

  function subscribe(listener: (snap: TooltipState) => void): () => void {
    listeners.add(listener);
    listener(getSnapshot());
    return () => {
      listeners.delete(listener);
    };
  }

  function show(owner: unknown, options: TooltipOptions, anchorRect: TooltipAnchorRect) {
    const resolved = resolveTooltipOptions(options, resolveKeys);
    if (resolved.disabled) {
      if (activeOwner === owner) hide(owner);
      return;
    }

    clearPendingOpen();
    updateNotifySeq++;
    activeOwner = owner;

    const commitShow = () => {
      if (activeOwner !== owner) return;
      state = {
        visible: true,
        label: resolved.label,
        keys: resolved.keys,
        anchorRect: { ...anchorRect },
        placement: resolved.placement,
      };
      notify();
    };

    const isWarm =
      state.visible || (lastClosedAt > 0 && now() - lastClosedAt <= TOOLTIP_WARM_WINDOW_MS);

    if (isWarm) {
      commitShow();
      return;
    }

    openTimer = setTimer(() => {
      openTimer = null;
      commitShow();
    }, TOOLTIP_OPEN_DELAY_MS);
  }

  function updateIfActive(owner: unknown, options: TooltipOptions, anchorRect: TooltipAnchorRect) {
    if (activeOwner !== owner) return;
    const resolved = resolveTooltipOptions(options, resolveKeys);
    if (resolved.disabled) {
      if (!state.visible) {
        clearPendingOpen();
        activeOwner = null;
        return;
      }
      // Tunda penutupan via microtask agar tidak memicu notify() sinkron dari dalam render_effect
      const seq = ++updateNotifySeq;
      scheduleMicrotask(() => {
        if (seq !== updateNotifySeq || activeOwner !== owner) return;
        hide(owner);
      });
      return;
    }
    if (state.visible) {
      if (
        state.label === resolved.label &&
        state.placement === resolved.placement &&
        isSameKeys(state.keys, resolved.keys) &&
        isSameAnchorRect(state.anchorRect, anchorRect)
      ) {
        return;
      }
      state = {
        visible: true,
        label: resolved.label,
        keys: resolved.keys,
        anchorRect: { ...anchorRect },
        placement: resolved.placement,
      };
      // Tunda notifikasi ke microtask agar action.update() di dalam Svelte render_effect
      // tidak memicu mutasi $state sinkron pada TooltipHost di Batch.flush yang sama
      const seq = ++updateNotifySeq;
      scheduleMicrotask(() => {
        if (seq !== updateNotifySeq || activeOwner !== owner || !state.visible) return;
        notify();
      });
    }
  }

  function hide(owner?: unknown) {
    if (owner !== undefined && activeOwner !== owner) {
      return;
    }
    updateNotifySeq++;
    clearPendingOpen();
    const wasVisible = state.visible;
    activeOwner = null;
    if (wasVisible) {
      lastClosedAt = now();
      state = {
        visible: false,
        label: '',
        keys: [],
        anchorRect: null,
        placement: 'auto',
      };
      notify();
    }
  }

  return {
    getSnapshot,
    subscribe,
    show,
    updateIfActive,
    hide,
  };
}

export const tooltipController = createTooltipController();

let globalDismissAttached = false;

function isCoarsePointerDevice(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  try {
    return window.matchMedia('(pointer: coarse)').matches;
  } catch {
    return false;
  }
}

function ensureGlobalDismissListeners() {
  if (globalDismissAttached || typeof window === 'undefined') return;
  globalDismissAttached = true;

  const dismiss = () => {
    tooltipController.hide();
  };
  const onKeydown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      tooltipController.hide();
    }
  };

  window.addEventListener('pointerdown', dismiss, true);
  window.addEventListener('scroll', dismiss, true);
  window.addEventListener('wheel', dismiss, { passive: true, capture: true });
  window.addEventListener('blur', dismiss);
  window.addEventListener('keydown', onKeydown, true);
}

function readAnchorRect(node: HTMLElement): TooltipAnchorRect {
  const rect = node.getBoundingClientRect();
  return {
    top: rect.top,
    left: rect.left,
    right: rect.right,
    bottom: rect.bottom,
    width: rect.width,
    height: rect.height,
  };
}

/**
 * Svelte action `use:tooltip` untuk memasang tooltip shortcut Neo-Quant ke tombol/elemen interaktif.
 */
export function tooltip(node: HTMLElement, initialOptions: TooltipOptions) {
  let currentOptions = initialOptions;

  // Pastikan native title dihapus agar tidak muncul tooltip ganda dari OS/browser
  if (node.hasAttribute('title')) {
    node.removeAttribute('title');
  }

  ensureGlobalDismissListeners();

  const handlePointerEnter = (e: PointerEvent) => {
    if (e.pointerType === 'touch' || isCoarsePointerDevice()) return;
    tooltipController.show(node, currentOptions, readAnchorRect(node));
  };

  const handlePointerLeave = () => {
    tooltipController.hide(node);
  };

  const handleFocusIn = () => {
    // Tampilkan tooltip saat fokus keyboard (:focus-visible) agar navigasi Tab tetap informatif
    if (typeof node.matches === 'function') {
      try {
        if (!node.matches(':focus-visible')) return;
      } catch {
        return;
      }
    }
    tooltipController.show(node, currentOptions, readAnchorRect(node));
  };

  const handleFocusOut = () => {
    tooltipController.hide(node);
  };

  const handlePointerDown = () => {
    tooltipController.hide(node);
  };

  node.addEventListener('pointerenter', handlePointerEnter);
  node.addEventListener('pointerleave', handlePointerLeave);
  node.addEventListener('focusin', handleFocusIn);
  node.addEventListener('focusout', handleFocusOut);
  node.addEventListener('pointerdown', handlePointerDown);

  return {
    update(nextOptions: TooltipOptions) {
      currentOptions = nextOptions;
      if (node.hasAttribute('title')) {
        node.removeAttribute('title');
      }
      tooltipController.updateIfActive(node, currentOptions, readAnchorRect(node));
    },
    destroy() {
      node.removeEventListener('pointerenter', handlePointerEnter);
      node.removeEventListener('pointerleave', handlePointerLeave);
      node.removeEventListener('focusin', handleFocusIn);
      node.removeEventListener('focusout', handleFocusOut);
      node.removeEventListener('pointerdown', handlePointerDown);
      tooltipController.hide(node);
    },
  };
}
