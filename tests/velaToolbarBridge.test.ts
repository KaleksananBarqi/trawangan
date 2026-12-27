import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFloatingPopoverPosition,
  createVelaToolbarBridge,
  type ToolbarRect,
} from '../src/lib/services/velaToolbarBridge';

describe('computeFloatingPopoverPosition', () => {
  const containerRect = { left: 100, top: 40, width: 1000, height: 600 };
  const popoverSize = { width: 288, height: 320 };

  it('menempatkan popover tepat di bawah anchor saat ruang bawah cukup', () => {
    const anchorRect = { left: 350, top: 120, right: 590, bottom: 156, width: 240, height: 36 };
    const pos = computeFloatingPopoverPosition(anchorRect, containerRect, popoverSize, 6);

    assert.equal(pos.placement, 'bottom');
    assert.equal(pos.left, 250);
    assert.equal(pos.top, 122);
  });

  it('otomatis flip ke atas anchor saat ruang bawah tidak cukup', () => {
    const anchorRect = { left: 350, top: 460, right: 590, bottom: 496, width: 240, height: 36 };
    const pos = computeFloatingPopoverPosition(anchorRect, containerRect, popoverSize, 6);

    assert.equal(pos.placement, 'top');
    assert.equal(pos.left, 250);
    assert.equal(pos.top, 94);
  });

  it('melakukan clamp horizontal ke batas kiri dan kanan container', () => {
    const nearLeft = { left: 80, top: 120, right: 200, bottom: 156, width: 120, height: 36 };
    const posLeft = computeFloatingPopoverPosition(nearLeft, containerRect, popoverSize, 6);
    assert.equal(posLeft.left, 8);

    const nearRight = { left: 960, top: 120, right: 1120, bottom: 156, width: 160, height: 36 };
    const posRight = computeFloatingPopoverPosition(nearRight, containerRect, popoverSize, 6);
    assert.equal(posRight.left, 1000 - 288 - 8);
  });

  it('menangani container sangat kecil dengan aman tanpa koordinat negatif', () => {
    const tinyContainer = { left: 0, top: 0, width: 200, height: 220 };
    const anchor = { left: 40, top: 100, right: 160, bottom: 136, width: 120, height: 36 };
    const pos = computeFloatingPopoverPosition(anchor, tinyContainer, popoverSize, 6);

    assert.equal(pos.left, 8);
    assert.equal(pos.top, 8);
  });

  it('menangani anchor hilang atau berukuran nol dengan fallback center-top yang aman', () => {
    const zeroAnchor = { left: 200, top: 200, right: 200, bottom: 200, width: 0, height: 0 };
    const pos = computeFloatingPopoverPosition(zeroAnchor, containerRect, popoverSize, 6);

    assert.equal(pos.placement, 'bottom');
    assert.equal(pos.left, Math.round((1000 - 288) / 2));
    assert.equal(pos.top, 8);
  });

  it('memilih sisi dengan ruang lebih luas saat atas maupun bawah sama-sama sempit', () => {
    const shortContainer = { left: 0, top: 0, width: 800, height: 400 };
    // Ruang atas ~180 - 6 - 8 = 166, ruang bawah ~400 - 8 - 216 - 6 = 170 -> tetap bottom & ter-clamp
    const slightlyAboveMid = { left: 100, top: 180, right: 300, bottom: 216, width: 200, height: 36 };
    const posBottom = computeFloatingPopoverPosition(slightlyAboveMid, shortContainer, popoverSize, 6);
    assert.equal(posBottom.placement, 'bottom');
    assert.equal(posBottom.top, 400 - 320 - 8);

    // Ruang atas ~240 - 6 - 8 = 226, ruang bawah ~400 - 8 - 276 - 6 = 110 -> flip ke top & ter-clamp
    const belowMid = { left: 100, top: 240, right: 300, bottom: 276, width: 200, height: 36 };
    const posTop = computeFloatingPopoverPosition(belowMid, shortContainer, popoverSize, 6);
    assert.equal(posTop.placement, 'top');
    assert.equal(posTop.top, 8);
  });
});

/**
 * Fake DOM minimal untuk menguji kontrak perilaku `createVelaToolbarBridge` di Node.
 */
class FakeClassList {
  private set = new Set<string>();
  add(name: string) {
    this.set.add(name);
  }
  remove(name: string) {
    this.set.delete(name);
  }
  toggle(name: string, force?: boolean) {
    if (force === undefined) {
      if (this.set.has(name)) {
        this.set.delete(name);
        return false;
      }
      this.set.add(name);
      return true;
    }
    if (force) this.set.add(name);
    else this.set.delete(name);
    return force;
  }
  contains(name: string) {
    return this.set.has(name);
  }
}

class FakeElement {
  tagName: string;
  className = '';
  classList = new FakeClassList();
  dataset: Record<string, string> = {};
  attributes = new Map<string, string>();
  children: FakeElement[] = [];
  parentElement: FakeElement | null = null;
  innerHTML = '';
  type = '';
  title = '';
  style: Record<string, string> = {};
  rect: ToolbarRect = { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
  private listeners = new Map<string, Array<(ev: any) => void>>();

  constructor(tagName: string) {
    this.tagName = tagName.toUpperCase();
  }

  get previousSibling(): FakeElement | null {
    if (!this.parentElement) return null;
    const idx = this.parentElement.children.indexOf(this);
    return idx > 0 ? this.parentElement.children[idx - 1] : null;
  }

  get firstElementChild(): FakeElement | null {
    return this.children[0] ?? null;
  }

  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
    if (name === 'class') {
      this.className = value;
      this.classList = new FakeClassList();
      value
        .split(/\s+/)
        .filter(Boolean)
        .forEach((cls) => this.classList.add(cls));
    } else if (name.startsWith('data-')) {
      const camel = name
        .slice(5)
        .replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
      this.dataset[camel] = value;
    } else if (name === 'type') {
      this.type = value;
    } else if (name === 'title') {
      this.title = value;
    }
  }

  getAttribute(name: string): string | null {
    if (name.startsWith('data-')) {
      const camel = name
        .slice(5)
        .replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
      return this.dataset[camel] ?? this.attributes.get(name) ?? null;
    }
    return this.attributes.get(name) ?? null;
  }

  appendChild(child: FakeElement) {
    if (child.parentElement) child.remove();
    child.parentElement = this;
    this.children.push(child);
    return child;
  }

  insertBefore(child: FakeElement, ref: FakeElement | null) {
    if (child.parentElement) child.remove();
    child.parentElement = this;
    if (!ref) {
      this.children.push(child);
      return child;
    }
    const idx = this.children.indexOf(ref);
    if (idx === -1) this.children.push(child);
    else this.children.splice(idx, 0, child);
    return child;
  }

  remove() {
    if (!this.parentElement) return;
    const idx = this.parentElement.children.indexOf(this);
    if (idx !== -1) this.parentElement.children.splice(idx, 1);
    this.parentElement = null;
  }

  getBoundingClientRect(): ToolbarRect {
    return { ...this.rect };
  }

  addEventListener(type: string, fn: (ev: any) => void) {
    const arr = this.listeners.get(type) ?? [];
    arr.push(fn);
    this.listeners.set(type, arr);
  }

  removeEventListener(type: string, fn: (ev: any) => void) {
    const arr = this.listeners.get(type);
    if (!arr) return;
    this.listeners.set(
      type,
      arr.filter((item) => item !== fn)
    );
  }

  dispatchEvent(ev: any): boolean {
    const arr = this.listeners.get(ev.type) ?? [];
    let defaultPrevented = false;
    const wrapped = {
      ...ev,
      preventDefault() {
        defaultPrevented = true;
        ev.preventDefault?.();
      },
      stopPropagation() {
        ev.stopPropagation?.();
      },
    };
    for (const fn of [...arr]) fn(wrapped);
    return !defaultPrevented;
  }

  private matchesSimple(selector: string): boolean {
    if (selector.startsWith('.')) {
      return this.classList.contains(selector.slice(1)) || this.className.split(/\s+/).includes(selector.slice(1));
    }
    const attrMatch = /^\[([a-z-]+)="([^"]+)"\]$/.exec(selector);
    if (attrMatch) {
      return this.getAttribute(attrMatch[1]) === attrMatch[2];
    }
    return this.tagName === selector.toUpperCase();
  }

  querySelector(selector: string): FakeElement | null {
    const list = this.querySelectorAll(selector);
    return list[0] ?? null;
  }

  querySelectorAll(selector: string): FakeElement[] {
    const selectors = selector.split(',').map((s) => s.trim()).filter(Boolean);
    const results: FakeElement[] = [];
    const visit = (node: FakeElement) => {
      for (const child of node.children) {
        if (selectors.some((sel) => child.matchesSimple(sel))) {
          results.push(child);
        }
        visit(child);
      }
    };
    visit(this);
    return results;
  }
}

describe('createVelaToolbarBridge', () => {
  it('menyisipkan 1 tombol T tepat sebelum divider Lock/Delete/More, sinkron status, dan menangani klik + dblClick', () => {
    const prevDoc = (globalThis as any).document;
    const prevObserver = (globalThis as any).MutationObserver;
    const observerInstances: Array<{ cb: () => void; disconnected: boolean }> = [];

    (globalThis as any).document = {
      createElement: (tag: string) => new FakeElement(tag),
    };
    (globalThis as any).MutationObserver = class {
      cb: () => void;
      disconnected = false;
      constructor(cb: () => void) {
        this.cb = cb;
        observerInstances.push(this);
      }
      observe() {}
      disconnect() {
        this.disconnected = true;
      }
    };

    try {
      const container = new FakeElement('div');
      container.rect = { left: 0, top: 0, right: 1000, bottom: 600, width: 1000, height: 600 };

      const dpop = new FakeElement('div');
      dpop.setAttribute('class', 'vela-dpop');
      dpop.rect = { left: 200, top: 100, right: 440, bottom: 136, width: 240, height: 36 };

      const bar = new FakeElement('div');
      const grip = new FakeElement('button');
      grip.setAttribute('class', 'vela-dpop-grip');
      const lineColor = new FakeElement('button');
      lineColor.setAttribute('data-tip', 'Line color');
      const divider = new FakeElement('div');
      const lockBtn = new FakeElement('button');
      lockBtn.setAttribute('data-tip', 'Lock');
      const delBtn = new FakeElement('button');
      delBtn.setAttribute('data-tip', 'Delete');

      bar.appendChild(grip);
      bar.appendChild(lineColor);
      bar.appendChild(divider);
      bar.appendChild(lockBtn);
      bar.appendChild(delBtn);
      dpop.appendChild(bar);
      container.appendChild(dpop);

      let selected: { id: string; type: string; hasText: boolean } | null = {
        id: 'box-1',
        type: 'box',
        hasText: true,
      };
      let popoverOpen = false;
      const toggledRects: ToolbarRect[] = [];
      const openedPayloads: Array<{ id: string; type: string; anchorRect: ToolbarRect }> = [];

      let labelState = {
        buttonTitle: 'Teks & Tipografi (F2)',
        buttonAriaLabel: 'Atur Teks & Tipografi',
      };

      const bridge = createVelaToolbarBridge({
        container: container as unknown as HTMLElement,
        getSelectedDrawing: () => selected,
        isTextPopoverOpen: () => popoverOpen,
        onToggleTextPopover: (rect) => toggledRects.push(rect),
        onOpenTextPopover: (payload) => openedPayloads.push(payload),
        getLabels: () => labelState,
      });

      // Harus hanya ada 1 tombol teks tepat sebelum divider bawaan Vela
      const btns = container.querySelectorAll('.trawangan-dpop-text-btn');
      assert.equal(btns.length, 1);
      const textBtn = btns[0];
      assert.equal(textBtn.getAttribute('data-trawangan-text-btn'), '1');
      assert.equal(textBtn.getAttribute('data-has-text'), 'true');
      assert.equal(textBtn.getAttribute('title'), 'Teks & Tipografi (F2)');
      assert.equal(textBtn.getAttribute('aria-label'), 'Atur Teks & Tipografi');
      assert.equal(textBtn.classList.contains('is-active'), false);
      assert.equal(bar.children.indexOf(textBtn) < bar.children.indexOf(divider), true);
      assert.ok(textBtn.innerHTML.includes('<svg'));

      // Perubahan label dinamis langsung memperbarui title dan aria-label saat sync()
      labelState = {
        buttonTitle: 'Text & Typography (F2)',
        buttonAriaLabel: 'Drawing Text & Typography',
      };
      popoverOpen = true;
      selected = { id: 'box-1', type: 'box', hasText: false };
      bridge.sync();
      assert.equal(textBtn.getAttribute('data-has-text'), 'false');
      assert.equal(textBtn.classList.contains('is-active'), true);
      assert.equal(textBtn.getAttribute('title'), 'Text & Typography (F2)');
      assert.equal(textBtn.getAttribute('aria-label'), 'Drawing Text & Typography');

      // Klik tombol memicu toggle dengan rect toolbar
      textBtn.dispatchEvent({ type: 'click' });
      assert.equal(toggledRects.length, 1);
      assert.equal(toggledRects[0].left, 200);

      // Event dblClick dari patch Vela dicegah default-nya & diteruskan ke callback
      const notPrevented = container.dispatchEvent({
        type: 'trawangan:edit-drawing-text',
        detail: { id: 'box-1', type: 'box' },
      });
      assert.equal(notPrevented, false);
      assert.equal(openedPayloads.length, 1);
      assert.equal(openedPayloads[0].id, 'box-1');
      assert.equal(openedPayloads[0].anchorRect.left, 200);

      // Drawing non-text-capable menghapus tombol teks dari toolbar
      selected = { id: 'pos-1', type: 'longposition', hasText: false };
      bridge.sync();
      assert.equal(container.querySelectorAll('.trawangan-dpop-text-btn').length, 0);

      // dblClick pada non-text-capable tidak di-prevent
      const nonTextResult = container.dispatchEvent({
        type: 'trawangan:edit-drawing-text',
        detail: { id: 'pos-1', type: 'longposition' },
      });
      assert.equal(nonTextResult, true);

      bridge.destroy();
      assert.equal(observerInstances[0].disconnected, true);
    } finally {
      (globalThis as any).document = prevDoc;
      (globalThis as any).MutationObserver = prevObserver;
    }
  });
});
