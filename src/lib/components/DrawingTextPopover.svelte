<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { Type, Bold, Italic, X, Minus, Plus } from '@lucide/svelte';
  import { tr } from '../i18n';
  import ToggleSwitch from './common/ToggleSwitch.svelte';
  import {
    DEFAULT_DRAWING_FONT_SIZE,
    MIN_DRAWING_FONT_SIZE,
    MAX_DRAWING_FONT_SIZE,
    clampDrawingFontSize,
    fontSizeToVelaSize,
    hasExplicitDrawingFontSize,
    isHorizontalLineType,
    isLinearDrawingType,
    isMetricDrawingType,
    normalizeDrawingText,
    supportsAlignmentControls,
    supportsTextPill,
    type DrawingTextHAlign,
    type DrawingTextVAlign,
    type NormalizedDrawingText,
  } from '../services/drawingTextHelper';
  import type { DrawingLike } from '../services/drawingTemplateService';

  interface Props {
    drawing: DrawingLike;
    toolLabel?: string;
    drawingText?: NormalizedDrawingText;
    defaultFontSize?: number;
    focusTrigger?: number;
    onUpdateText: (patch: Record<string, unknown>) => void;
    onClose?: (returnFocus?: boolean) => void;
  }

  let {
    drawing,
    toolLabel = '',
    drawingText,
    defaultFontSize = DEFAULT_DRAWING_FONT_SIZE,
    focusTrigger = 0,
    onUpdateText,
    onClose,
  }: Props = $props();

  // 7 chip ukuran cepat 1 baris sesuai spesifikasi Neo-Quant v2
  const QUICK_FONT_SIZES = [10, 12, 14, 16, 18, 24, 32] as const;

  let textareaEl: HTMLTextAreaElement | null = $state(null);
  let lastNonTransparentBg = $state('#1e293b');
  let lastPillOpacity = $state(0.75);
  let fallbackThemeTextColor = $state('#F7F7F7');
  let lastHandledFocusTrigger = $state(-1);
  let fontSizeDraft = $state('12');
  let isFontSizeFocused = $state(false);

  let effectiveDefaultFontSize = $derived(clampDrawingFontSize(defaultFontSize));
  let isMetricDrawing = $derived(isMetricDrawingType(drawing?.type));
  let hasExplicitFontSize = $derived(hasExplicitDrawingFontSize(drawing?.text));
  function getDefaultFontPatch() {
    return {
      fontSize: effectiveDefaultFontSize,
      size: fontSizeToVelaSize(effectiveDefaultFontSize),
    };
  }

  let currentText = $derived.by(() => {
    const base = drawingText ?? normalizeDrawingText(drawing?.text, undefined, effectiveDefaultFontSize);
    // Saat drawing belum punya fontSize/size eksplisit, tampilkan defaultFontSize dari appSettings.fontSize
    // agar teks manual baru terkunci ke skala saat ini dan objek metrik mencerminkan ukuran aktual di kanvas.
    if (!hasExplicitFontSize) {
      return {
        ...base,
        ...getDefaultFontPatch(),
      };
    }
    return base;
  });
  let canAlign = $derived(supportsAlignmentControls(drawing?.type));
  let canPill = $derived(supportsTextPill(drawing?.type));
  let isLinearType = $derived(isLinearDrawingType(drawing?.type));
  let isLineVerticalType = $derived(isLinearType || isHorizontalLineType(drawing?.type));

  let hasPillBg = $derived.by(() => {
    const raw = currentText.backgroundColor?.trim().toLowerCase() ?? '';
    return raw.length > 0 && raw !== 'transparent' && raw !== 'rgba(0, 0, 0, 0)';
  });

  let effectiveBgColor = $derived(
    toSafeHexColor(hasPillBg ? currentText.backgroundColor : lastNonTransparentBg, lastNonTransparentBg)
  );
  let effectiveBgOpacity = $derived(
    typeof currentText.backgroundOpacity === 'number' && Number.isFinite(currentText.backgroundOpacity)
      ? Math.max(0, Math.min(1, currentText.backgroundOpacity))
      : lastPillOpacity
  );
  let effectiveTextColor = $derived(toSafeHexColor(currentText.color, fallbackThemeTextColor));
  let effectiveBorderColor = $derived(toSafeHexColor(currentText.borderColor, '#38bdf8'));
  let effectiveBorderWidth = $derived(
    typeof currentText.borderWidth === 'number' && Number.isFinite(currentText.borderWidth)
      ? Math.max(0, Math.min(6, currentText.borderWidth))
      : 0
  );

  let headerLabel = $derived(toolLabel || String(drawing?.type ?? '').trim());

  let hAlignOptions = $derived<ReadonlyArray<{ value: DrawingTextHAlign; label: string; title: string }>>(
    isLinearType
      ? [
          {
            value: 'left',
            label: $tr('Pangkal', 'Pangkal', 'Start'),
            title: $tr('Sisi kiwa garis (visual)', 'Sisi kiri garis (visual)', 'Visual left side of line'),
          },
          {
            value: 'center',
            label: $tr('Tengah', 'Tengah', 'Middle'),
            title: $tr('Tengah garis', 'Tengah garis', 'Middle of line'),
          },
          {
            value: 'right',
            label: $tr('Ujung', 'Ujung', 'End'),
            title: $tr('Sisi tengen garis (visual)', 'Sisi kanan garis (visual)', 'Visual right side of line'),
          },
        ]
      : [
          { value: 'left', label: $tr('Kiri', 'Kiri', 'Left'), title: $tr('Rata kiwa', 'Rata kiri', 'Align left') },
          { value: 'center', label: $tr('Tengah', 'Tengah', 'Center'), title: $tr('Rata tengah', 'Rata tengah', 'Align center') },
          { value: 'right', label: $tr('Kanan', 'Kanan', 'Right'), title: $tr('Rata tengen', 'Rata kanan', 'Align right') },
        ]
  );

  let vAlignOptions = $derived<ReadonlyArray<{ value: DrawingTextVAlign; label: string }>>(
    isLineVerticalType
      ? [
          { value: 'top', label: $tr('Ndhuwur Garis', 'Atas Garis', 'Above') },
          { value: 'center', label: $tr('Neng Garis', 'Di Garis', 'On Line') },
          { value: 'bottom', label: $tr('Ngisor Garis', 'Bawah Garis', 'Below') },
        ]
      : [
          { value: 'top', label: $tr('Ndhuwur', 'Atas', 'Top') },
          { value: 'center', label: $tr('Tengah', 'Tengah', 'Middle') },
          { value: 'bottom', label: $tr('Ngisor', 'Bawah', 'Bottom') },
        ]
  );

  function toSafeHexColor(raw: string | undefined, fallback: string): string {
    if (!raw) return fallback;
    const clean = raw.trim();
    if (/^#[0-9a-f]{6}$/i.test(clean)) return clean.toUpperCase();
    if (/^#[0-9a-f]{3}$/i.test(clean)) {
      const [r, g, b] = clean.slice(1).split('');
      return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
    }
    const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(clean);
    if (rgb) {
      const hex = [rgb[1], rgb[2], rgb[3]]
        .map((n) => Math.max(0, Math.min(255, Number(n))).toString(16).padStart(2, '0'))
        .join('');
      return `#${hex}`.toUpperCase();
    }
    return fallback;
  }

  function applyPatch(patch: Record<string, unknown>) {
    // Saat user membuat/mengetik teks manual baru yang belum punya fontSize eksplisit,
    // kunci nilai awal defaultFontSize ke d.text.fontSize. Untuk objek metrik, biarkan undefined
    // kecuali user secara eksplisit mengubah ukuran font.
    if (
      !isMetricDrawing &&
      !hasExplicitFontSize &&
      !('fontSize' in patch) &&
      !('size' in patch)
    ) {
      onUpdateText({
        ...patch,
        ...getDefaultFontPatch(),
      });
      return;
    }
    onUpdateText(patch);
  }

  function setFontSize(nextSize: number, syncDraft = true) {
    const clamped = clampDrawingFontSize(nextSize);
    if (syncDraft) {
      fontSizeDraft = String(clamped);
    }
    applyPatch({
      fontSize: clamped,
      size: fontSizeToVelaSize(clamped),
    });
  }

  function handleFontSizeInput(e: Event) {
    const raw = (e.currentTarget as HTMLInputElement).value;
    fontSizeDraft = raw;
    const trimmed = raw.trim();
    // Jangan clamp ketikan sementara seperti '1' saat pengguna sedang mengetik '16'.
    if (!trimmed || !/^-?\d+$/.test(trimmed)) return;
    const parsed = Number.parseInt(trimmed, 10);
    if (Number.isFinite(parsed) && parsed >= MIN_DRAWING_FONT_SIZE && parsed <= MAX_DRAWING_FONT_SIZE) {
      setFontSize(parsed, false);
    }
  }

  function commitFontSizeDraft() {
    isFontSizeFocused = false;
    const trimmed = fontSizeDraft.trim();
    const parsed = trimmed.length > 0 ? Number(trimmed) : currentText.fontSize;
    const clamped = clampDrawingFontSize(Number.isFinite(parsed) ? parsed : currentText.fontSize);
    fontSizeDraft = String(clamped);
    if (clamped !== currentText.fontSize) {
      setFontSize(clamped, true);
    }
  }

  function handleFontSizeKeydown(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      commitFontSizeDraft();
      (e.currentTarget as HTMLInputElement).blur();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      isFontSizeFocused = false;
      fontSizeDraft = String(currentText.fontSize);
      onClose?.(true);
    }
  }

  function refreshFallbackThemeTextColor() {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const cssColor = getComputedStyle(document.documentElement).getPropertyValue('--text-main').trim();
    if (cssColor) {
      fallbackThemeTextColor = toSafeHexColor(cssColor, fallbackThemeTextColor);
    }
  }

  function handleTogglePill(checked: boolean) {
    if (checked) {
      applyPatch({
        backgroundColor: lastNonTransparentBg,
        backgroundOpacity: lastPillOpacity,
      });
    } else {
      if (hasPillBg && currentText.backgroundColor) {
        lastNonTransparentBg = toSafeHexColor(currentText.backgroundColor, lastNonTransparentBg);
      }
      if (typeof currentText.backgroundOpacity === 'number' && Number.isFinite(currentText.backgroundOpacity)) {
        lastPillOpacity = currentText.backgroundOpacity;
      }
      applyPatch({ backgroundColor: 'transparent' });
    }
  }

  function focusTextareaAtEnd() {
    if (!textareaEl) return;
    textareaEl.focus();
    const len = textareaEl.value.length;
    textareaEl.setSelectionRange(len, len);
  }

  function handleTextareaKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose?.(true);
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      onClose?.(true);
      return;
    }
    // Biarkan Enter biasa membuat baris baru di dalam textarea.
    e.stopPropagation();
  }

  function handleArrowGroupKeydown<T extends string | number>(
    e: KeyboardEvent,
    items: readonly T[],
    currentIndex: number,
    onSelect: (value: T) => void
  ) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    e.stopPropagation();
    const delta = e.key === 'ArrowRight' ? 1 : -1;
    const nextIdx = (currentIndex + delta + items.length) % items.length;
    onSelect(items[nextIdx]);
    const parent = (e.currentTarget as HTMLElement).parentElement;
    const buttons = parent?.querySelectorAll('button');
    (buttons?.[nextIdx] as HTMLButtonElement | undefined)?.focus();
  }

  // Simpan warna pill non-transparan terakhir agar toggle OFF -> ON memulihkannya.
  $effect(() => {
    if (hasPillBg && currentText.backgroundColor) {
      lastNonTransparentBg = toSafeHexColor(currentText.backgroundColor, lastNonTransparentBg);
    }
    if (typeof currentText.backgroundOpacity === 'number' && Number.isFinite(currentText.backgroundOpacity)) {
      lastPillOpacity = Math.max(0, Math.min(1, currentText.backgroundOpacity));
    }
  });

  // Sinkronkan draft input ukuran font dari nilai drawing saat input tidak sedang fokus.
  $effect(() => {
    const synced = String(currentText.fontSize);
    if (!isFontSizeFocused && fontSizeDraft !== synced) {
      fontSizeDraft = synced;
    }
  });

  // Segarkan warna teks fallback tema saat popover dibuka ulang atau drawing berganti.
  $effect(() => {
    void drawing?.id;
    void focusTrigger;
    refreshFallbackThemeTextColor();
  });

  // Fokus ulang textarea saat dipicu oleh double-click / F2 selama popover sudah terbuka.
  $effect(() => {
    if (focusTrigger > 0 && focusTrigger !== lastHandledFocusTrigger) {
      lastHandledFocusTrigger = focusTrigger;
      void tick().then(() => focusTextareaAtEnd());
    }
  });

  onMount(() => {
    refreshFallbackThemeTextColor();
    const observer =
      typeof MutationObserver !== 'undefined' && typeof document !== 'undefined'
        ? new MutationObserver(() => {
            refreshFallbackThemeTextColor();
          })
        : null;
    if (observer && typeof document !== 'undefined') {
      const attrs = ['class', 'data-theme', 'style'];
      observer.observe(document.documentElement, { attributes: true, attributeFilter: attrs });
      if (document.body) {
        observer.observe(document.body, { attributes: true, attributeFilter: attrs });
      }
    }
    void tick().then(() => focusTextareaAtEnd());
    return () => {
      observer?.disconnect();
    };
  });
</script>

<div
  class="dtxt-popover"
  role="dialog"
  tabindex="-1"
  aria-label={$tr('Setelan Teks Gambar', 'Pengaturan Teks Gambar', 'Drawing Text Settings')}
  onclick={(e) => e.stopPropagation()}
  onkeydown={(e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose?.(true);
    }
  }}
  onpointerdown={(e) => e.stopPropagation()}
>
  <!-- 1. Header tonal -->
  <div class="dtxt-header">
    <div class="dtxt-title-group">
      <Type size={13} class="dtxt-title-icon" />
      <span class="dtxt-title">
        {$tr('Teks', 'Teks', 'Text')}{#if headerLabel} · {headerLabel}{/if}
      </span>
    </div>
    <div class="dtxt-header-actions">
      <kbd class="dtxt-kbd">Esc</kbd>
      {#if onClose}
        <button
          type="button"
          class="dtxt-close-btn"
          title={$tr('Tutup (Esc)', 'Tutup (Esc)', 'Close (Esc)')}
          aria-label={$tr('Tutup', 'Tutup', 'Close')}
          onclick={(e) => {
            e.stopPropagation();
            onClose?.(true);
          }}
        >
          <X size={12} />
        </button>
      {/if}
    </div>
  </div>

  <!-- 2. Textarea Isi Teks -->
  <div class="dtxt-section">
    <label class="dtxt-sr-only" for="dtxt-value-input">
      {$tr('Isi Teks', 'Isi Teks', 'Text Content')}
    </label>
    <textarea
      bind:this={textareaEl}
      id="dtxt-value-input"
      class="dtxt-textarea"
      rows="3"
      value={currentText.value}
      placeholder={$tr('Tulis label...', 'Tulis label...', 'Write label...')}
      oninput={(e) => applyPatch({ value: (e.currentTarget as HTMLTextAreaElement).value })}
      onkeydown={handleTextareaKeydown}
    ></textarea>
  </div>

  <!-- 3. Ukuran Font (8-48px presisi) -->
  <div class="dtxt-section">
    <div class="dtxt-label-row">
      <span class="dtxt-section-label">{$tr('UKURAN', 'UKURAN', 'SIZE')}</span>
      <div class="dtxt-stepper">
        <button
          type="button"
          class="dtxt-step-btn"
          title={$tr('Cilikake ukuran', 'Perkecil ukuran', 'Decrease font size')}
          aria-label={$tr('Kurangi ukuran', 'Kurangi ukuran', 'Decrease size')}
          disabled={currentText.fontSize <= MIN_DRAWING_FONT_SIZE}
          onclick={() => setFontSize(currentText.fontSize - 1)}
        >
          <Minus size={11} />
        </button>
        <input
          type="number"
          class="dtxt-step-input mono-nums"
          min={MIN_DRAWING_FONT_SIZE}
          max={MAX_DRAWING_FONT_SIZE}
          step="1"
          value={fontSizeDraft}
          aria-label={$tr('Ukuran font piksel', 'Ukuran font piksel', 'Font size pixels')}
          onfocus={() => {
            isFontSizeFocused = true;
            fontSizeDraft = String(currentText.fontSize);
          }}
          oninput={handleFontSizeInput}
          onblur={commitFontSizeDraft}
          onkeydown={handleFontSizeKeydown}
        />
        <button
          type="button"
          class="dtxt-step-btn"
          title={$tr('Gedhekake ukuran', 'Perbesar ukuran', 'Increase font size')}
          aria-label={$tr('Tambah ukuran', 'Tambah ukuran', 'Increase size')}
          disabled={currentText.fontSize >= MAX_DRAWING_FONT_SIZE}
          onclick={() => setFontSize(currentText.fontSize + 1)}
        >
          <Plus size={11} />
        </button>
      </div>
    </div>

    <div
      class="dtxt-size-chips"
      role="group"
      aria-label={$tr('Pilihan ukuran cepet', 'Pilihan ukuran cepat', 'Quick font sizes')}
    >
      {#each QUICK_FONT_SIZES as px, idx (px)}
        <button
          type="button"
          class="dtxt-chip mono-nums {currentText.fontSize === px ? 'is-active' : ''}"
          aria-pressed={currentText.fontSize === px}
          onclick={() => setFontSize(px)}
          onkeydown={(e) => handleArrowGroupKeydown(e, QUICK_FONT_SIZES, idx, (val) => setFontSize(val))}
        >
          {px}
        </button>
      {/each}
    </div>
  </div>

  <!-- 4. Gaya & Warna -->
  <div class="dtxt-section">
    <span class="dtxt-section-label">{$tr('GAYA & WERNA', 'GAYA & WARNA', 'STYLE & COLOR')}</span>
    <div class="dtxt-style-row">
      <button
        type="button"
        class="dtxt-toggle-btn {currentText.bold ? 'is-active' : ''}"
        aria-pressed={Boolean(currentText.bold)}
        title={$tr('Kandel (Bold)', 'Tebal (Bold)', 'Bold')}
        onclick={() => applyPatch({ bold: !currentText.bold })}
      >
        <Bold size={12} />
        <span>B</span>
      </button>
      <button
        type="button"
        class="dtxt-toggle-btn {currentText.italic ? 'is-active' : ''}"
        aria-pressed={Boolean(currentText.italic)}
        title={$tr('Miring (Italic)', 'Miring (Italic)', 'Italic')}
        onclick={() => applyPatch({ italic: !currentText.italic })}
      >
        <Italic size={12} />
        <span>I</span>
      </button>

      <label class="dtxt-color-field" title={$tr('Werna Teks', 'Warna Teks', 'Text Color')}>
        <span class="dtxt-color-label">{$tr('Werna', 'Warna', 'Color')}</span>
        <input
          type="color"
          class="dtxt-swatch-input"
          value={effectiveTextColor}
          aria-label={$tr('Pilih werna teks', 'Pilih warna teks', 'Pick text color')}
          oninput={(e) => applyPatch({ color: (e.currentTarget as HTMLInputElement).value })}
        />
        <span class="dtxt-hex-readout mono-nums">{effectiveTextColor}</span>
      </label>
    </div>
  </div>

  <!-- 5. Posisi Teks (hanya untuk tipe alignment-capable) -->
  {#if canAlign}
    <div class="dtxt-section">
      <span class="dtxt-section-label">{$tr('POSISI TEKS', 'POSISI TEKS', 'TEXT ALIGNMENT')}</span>

      <div class="dtxt-align-row">
        <span class="dtxt-align-label">{$tr('Horizontal', 'Horizontal', 'Horizontal')}</span>
        <div
          class="dtxt-segmented"
          role="group"
          aria-label={$tr('Posisi horizontal', 'Posisi horizontal', 'Horizontal alignment')}
        >
          {#each hAlignOptions as opt, idx (opt.value)}
            <button
              type="button"
              class="dtxt-seg-btn {currentText.hAlign === opt.value ? 'is-active' : ''}"
              title={opt.title}
              aria-pressed={currentText.hAlign === opt.value}
              onclick={() => applyPatch({ hAlign: opt.value })}
              onkeydown={(e) =>
                handleArrowGroupKeydown(
                  e,
                  hAlignOptions.map((o) => o.value),
                  idx,
                  (val) => applyPatch({ hAlign: val })
                )}
            >
              {opt.label}
            </button>
          {/each}
        </div>
      </div>

      <div class="dtxt-align-row">
        <span class="dtxt-align-label">{$tr('Vertikal', 'Vertikal', 'Vertical')}</span>
        <div
          class="dtxt-segmented"
          role="group"
          aria-label={$tr('Posisi vertikal', 'Posisi vertikal', 'Vertical alignment')}
        >
          {#each vAlignOptions as opt, idx (opt.value)}
            <button
              type="button"
              class="dtxt-seg-btn {currentText.vAlign === opt.value ? 'is-active' : ''}"
              aria-pressed={currentText.vAlign === opt.value}
              onclick={() => applyPatch({ vAlign: opt.value })}
              onkeydown={(e) =>
                handleArrowGroupKeydown(
                  e,
                  vAlignOptions.map((o) => o.value),
                  idx,
                  (val) => applyPatch({ vAlign: val })
                )}
            >
              {opt.label}
            </button>
          {/each}
        </div>
      </div>
    </div>
  {/if}

  <!-- 6. Latar Label (Pill) memakai ToggleSwitch resmi (terpisah dari Fill shape box) -->
  {#if canPill}
    <div class="dtxt-section">
      <div class="dtxt-switch-row">
        <span class="dtxt-switch-label">{$tr('Latar Label (Pill)', 'Latar Label (Pill)', 'Label Pill')}</span>
        <ToggleSwitch
          checked={hasPillBg}
          ariaLabel={$tr('Aktifkan latar label pill', 'Aktifkan latar label pill', 'Toggle label pill background')}
          onchange={handleTogglePill}
        />
      </div>

      {#if hasPillBg}
        <div class="dtxt-pill-row">
          <input
            type="color"
            class="dtxt-swatch-input"
            value={effectiveBgColor}
            aria-label={$tr('Werna latar label', 'Warna latar label', 'Label pill color')}
            oninput={(e) =>
              applyPatch({
                backgroundColor: (e.currentTarget as HTMLInputElement).value,
                backgroundOpacity: effectiveBgOpacity,
              })}
          />
          <input
            type="range"
            class="dtxt-range"
            min="0"
            max="1"
            step="0.05"
            value={effectiveBgOpacity}
            aria-label={$tr('Opasitas latar label', 'Opasitas latar label', 'Label pill opacity')}
            oninput={(e) =>
              applyPatch({
                backgroundColor: effectiveBgColor,
                backgroundOpacity: Number((e.currentTarget as HTMLInputElement).value),
              })}
          />
          <span class="dtxt-opacity-val mono-nums">{Math.round(effectiveBgOpacity * 100)}%</span>
          <span class="dtxt-pill-sep">{$tr('Garis', 'Border', 'Border')}</span>
          <input
            type="color"
            class="dtxt-swatch-input"
            value={effectiveBorderColor}
            aria-label={$tr('Werna border label', 'Warna border label', 'Label pill border color')}
            oninput={(e) => applyPatch({ borderColor: (e.currentTarget as HTMLInputElement).value })}
          />
          <input
            type="number"
            class="dtxt-num-input mono-nums"
            min="0"
            max="6"
            step="0.5"
            value={effectiveBorderWidth}
            aria-label={$tr('Tebel border label', 'Tebal border label', 'Label pill border width')}
            onchange={(e) => applyPatch({ borderWidth: Number((e.currentTarget as HTMLInputElement).value) })}
          />
          <span class="dtxt-unit">px</span>
        </div>
      {/if}
    </div>
  {/if}

  <!-- 7. Footer micro hint -->
  <div class="dtxt-footer">
    <kbd class="dtxt-kbd">Ctrl+Enter</kbd>
    <span>{$tr('Rampung · Live ing kanvas', 'Selesai · Live di kanvas', 'Done · Live on canvas')}</span>
  </div>
</div>

<style>
  .dtxt-popover {
    width: 288px;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 10px;
    background-color: var(--bg-panel);
    color: var(--text-main);
    border: 1px solid var(--border-medium);
    border-radius: var(--radius-lg);
    /* Elevasi Level 2 DESIGN.md untuk popover desktop */
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.6);
    font-family: var(--font-ui);
    user-select: none;
  }

  .dtxt-sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }

  .dtxt-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding-bottom: 7px;
    border-bottom: 1px solid var(--border-subtle);
  }

  .dtxt-title-group {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }

  .dtxt-title-group :global(.dtxt-title-icon) {
    color: var(--brand-primary);
    flex-shrink: 0;
  }

  .dtxt-title {
    font-size: 11.5px;
    font-weight: 700;
    color: var(--text-main);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .dtxt-header-actions {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
  }

  .dtxt-kbd {
    display: inline-flex;
    align-items: center;
    padding: 1px 4px;
    border-radius: 2px;
    background-color: var(--bg-darkest);
    color: var(--text-muted);
    font-family: var(--font-code);
    font-size: 9px;
    font-weight: 600;
    line-height: 1.3;
  }

  .dtxt-close-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    padding: 0;
    border: none;
    border-radius: var(--radius-sm);
    background-color: transparent;
    color: var(--text-muted);
    cursor: pointer;
    transition: background-color 120ms ease, color 120ms ease;
  }

  .dtxt-close-btn:hover {
    background-color: var(--bg-hover);
    color: var(--text-main);
  }

  .dtxt-section {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .dtxt-label-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .dtxt-section-label {
    font-size: var(--font-size-sm, 10px);
    font-weight: 600;
    letter-spacing: 0.03em;
    color: var(--text-muted);
  }

  .dtxt-textarea {
    width: 100%;
    box-sizing: border-box;
    resize: vertical;
    min-height: 54px;
    padding: 7px 9px;
    background-color: var(--bg-darkest);
    color: var(--text-main);
    border: 1px solid var(--border-hairline);
    border-radius: var(--radius-md);
    font-size: 11.5px;
    font-family: var(--font-ui);
    line-height: 1.4;
    outline: none;
    transition: border-color 120ms ease, box-shadow 120ms ease;
  }

  .dtxt-textarea::placeholder {
    color: var(--text-muted);
  }

  .dtxt-textarea:focus {
    border-color: var(--brand-primary);
    box-shadow: 0 0 0 1px var(--brand-primary);
  }

  .dtxt-stepper {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 2px;
    border-radius: var(--radius-md);
    background-color: var(--bg-darkest);
  }

  .dtxt-step-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 20px;
    height: 20px;
    padding: 0;
    border: none;
    border-radius: var(--radius-xs);
    background-color: var(--bg-elevated);
    color: var(--text-muted);
    cursor: pointer;
    transition: background-color 120ms ease, color 120ms ease;
  }

  .dtxt-step-btn:hover:not(:disabled) {
    background-color: var(--bg-hover);
    color: var(--text-main);
  }

  .dtxt-step-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .dtxt-step-input {
    width: 34px;
    height: 20px;
    padding: 0 2px;
    border: none;
    background-color: transparent;
    color: var(--text-main);
    font-size: 11px;
    font-weight: 600;
    text-align: center;
    outline: none;
    appearance: textfield;
    -moz-appearance: textfield;
  }

  .dtxt-step-input::-webkit-inner-spin-button,
  .dtxt-step-input::-webkit-outer-spin-button {
    -webkit-appearance: none;
    margin: 0;
  }

  .dtxt-size-chips {
    display: grid;
    grid-template-columns: repeat(7, 1fr);
    gap: 3px;
  }

  .dtxt-chip {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 24px;
    padding: 0;
    border: none;
    border-radius: var(--radius-sm);
    background-color: var(--bg-elevated);
    color: var(--text-muted);
    font-size: 10.5px;
    font-weight: 600;
    cursor: pointer;
    transition: background-color 120ms ease, color 120ms ease;
  }

  .dtxt-chip:hover {
    background-color: var(--bg-hover);
    color: var(--text-main);
  }

  .dtxt-chip.is-active {
    background-color: var(--brand-primary, #ff69b4);
    color: var(--on-brand-primary, #0F0F0F);
  }

  .dtxt-chip.is-active:hover {
    background-color: var(--brand-primary, #ff69b4);
    color: var(--on-brand-primary, #0F0F0F);
    filter: brightness(1.06);
  }

  .dtxt-style-row {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .dtxt-toggle-btn {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    height: 26px;
    padding: 0 9px;
    border: none;
    border-radius: var(--radius-sm);
    background-color: var(--bg-elevated);
    color: var(--text-muted);
    font-size: 11px;
    font-weight: 700;
    cursor: pointer;
    transition: background-color 120ms ease, color 120ms ease;
  }

  .dtxt-toggle-btn:hover {
    background-color: var(--bg-hover);
    color: var(--text-main);
  }

  .dtxt-toggle-btn.is-active {
    background-color: var(--brand-primary, #ff69b4);
    color: var(--on-brand-primary, #0F0F0F);
  }

  .dtxt-toggle-btn.is-active:hover {
    background-color: var(--brand-primary, #ff69b4);
    color: var(--on-brand-primary, #0F0F0F);
    filter: brightness(1.06);
  }

  .dtxt-color-field {
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 26px;
    padding: 0 8px;
    border-radius: var(--radius-sm);
    background-color: var(--bg-elevated);
    cursor: pointer;
    transition: background-color 120ms ease;
  }

  .dtxt-color-field:hover {
    background-color: var(--bg-hover);
  }

  .dtxt-color-label {
    font-size: 10.5px;
    font-weight: 600;
    color: var(--text-muted);
  }

  .dtxt-hex-readout {
    font-size: 10px;
    font-weight: 600;
    color: var(--text-main);
  }

  .dtxt-swatch-input {
    width: 16px;
    height: 16px;
    padding: 0;
    border: none;
    border-radius: 3px;
    background: transparent;
    cursor: pointer;
    flex-shrink: 0;
  }

  .dtxt-align-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .dtxt-align-label {
    font-size: 10.5px;
    font-weight: 600;
    color: var(--text-muted);
    min-width: 58px;
    flex-shrink: 0;
  }

  .dtxt-segmented {
    flex: 1;
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 2px;
    padding: 2px;
    border-radius: var(--radius-md);
    background-color: var(--bg-darkest);
  }

  .dtxt-seg-btn {
    height: 24px;
    padding: 0 4px;
    border: none;
    border-radius: var(--radius-xs);
    background-color: transparent;
    color: var(--text-muted);
    font-size: 10px;
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    transition: background-color 120ms ease, color 120ms ease;
  }

  .dtxt-seg-btn:hover {
    background-color: var(--bg-hover);
    color: var(--text-main);
  }

  .dtxt-seg-btn.is-active {
    background-color: var(--bg-elevated);
    color: var(--text-main);
    box-shadow: inset 0 -2px 0 var(--brand-primary);
  }

  .dtxt-switch-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .dtxt-switch-label {
    font-size: 11px;
    font-weight: 600;
    color: var(--text-main);
  }

  .dtxt-pill-row {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 5px 6px;
    border-radius: var(--radius-md);
    background-color: var(--bg-darkest);
  }

  .dtxt-range {
    flex: 1;
    min-width: 40px;
    accent-color: var(--brand-primary);
    cursor: pointer;
  }

  .dtxt-opacity-val {
    font-size: 9.5px;
    font-weight: 600;
    color: var(--text-muted);
    min-width: 26px;
    text-align: right;
  }

  .dtxt-pill-sep {
    font-size: 9.5px;
    font-weight: 600;
    color: var(--text-muted);
    margin-left: 1px;
  }

  .dtxt-num-input {
    width: 30px;
    height: 20px;
    padding: 0 2px;
    border: none;
    border-radius: var(--radius-xs);
    background-color: var(--bg-elevated);
    color: var(--text-main);
    font-size: 10px;
    font-weight: 600;
    text-align: center;
    outline: none;
  }

  .dtxt-unit {
    font-size: 9.5px;
    color: var(--text-muted);
  }

  .dtxt-footer {
    display: flex;
    align-items: center;
    gap: 6px;
    padding-top: 6px;
    border-top: 1px solid var(--border-subtle);
    font-size: 10px;
    color: var(--text-muted);
  }

  .dtxt-popover button:focus-visible,
  .dtxt-popover input:focus-visible,
  .dtxt-popover textarea:focus-visible {
    outline: 1.5px solid var(--border-focus);
    outline-offset: 1px;
  }

  @media (prefers-reduced-motion: reduce) {
    .dtxt-close-btn,
    .dtxt-textarea,
    .dtxt-step-btn,
    .dtxt-chip,
    .dtxt-toggle-btn,
    .dtxt-color-field,
    .dtxt-seg-btn {
      transition: none;
    }
  }
</style>
