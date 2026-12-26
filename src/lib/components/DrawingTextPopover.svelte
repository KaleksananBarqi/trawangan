<script lang="ts">
  import {
    Type,
    Bold,
    Italic,
    AlignLeft,
    AlignCenter,
    AlignRight,
    AlignVerticalJustifyStart,
    AlignVerticalJustifyCenter,
    AlignVerticalJustifyEnd,
    X,
  } from '@lucide/svelte';
  import { tr } from '../i18n';
  import {
    DRAWING_FONT_SIZE_PRESETS,
    MIN_DRAWING_FONT_SIZE,
    MAX_DRAWING_FONT_SIZE,
    clampDrawingFontSize,
    fontSizeToVelaSize,
    normalizeDrawingText,
    type DrawingTextHAlign,
    type DrawingTextVAlign,
  } from '../services/drawingTextHelper';
  import type { DrawingLike } from '../services/drawingTemplateService';

  interface Props {
    drawing: DrawingLike;
    onUpdateText: (patch: Record<string, unknown>) => void;
    onClose?: () => void;
  }

  let { drawing, onUpdateText, onClose }: Props = $props();

  let currentText = $derived.by(() => normalizeDrawingText(drawing?.text));
  let hasBackground = $derived(
    Boolean(
      currentText.backgroundColor &&
        currentText.backgroundColor.trim().toLowerCase() !== 'transparent'
    )
  );
  let effectiveBgColor = $derived(hasBackground ? currentText.backgroundColor! : '#1e293b');
  let effectiveBgOpacity = $derived(
    typeof currentText.backgroundOpacity === 'number' ? currentText.backgroundOpacity : 0.35
  );
  let effectiveTextColor = $derived(currentText.color || '#f7f7f7');
  let effectiveBorderColor = $derived(currentText.borderColor || '#38bdf8');
  let effectiveBorderWidth = $derived(
    typeof currentText.borderWidth === 'number' ? currentText.borderWidth : 1
  );

  function applyPatch(patch: Record<string, unknown>) {
    onUpdateText(patch);
  }

  function handleFontSizeInput(e: Event) {
    const raw = (e.currentTarget as HTMLInputElement).value;
    const num = Number(raw);
    if (!Number.isFinite(num)) return;
    const clamped = clampDrawingFontSize(num);
    applyPatch({ fontSize: clamped, size: fontSizeToVelaSize(clamped) });
  }

  function handleToggleBackground(e: Event) {
    const checked = (e.currentTarget as HTMLInputElement).checked;
    if (checked) {
      applyPatch({
        backgroundColor: effectiveBgColor,
        backgroundOpacity: effectiveBgOpacity,
      });
    } else {
      applyPatch({
        backgroundColor: 'transparent',
      });
    }
  }

  const hAlignItems: Array<{ id: DrawingTextHAlign; labelId: string; labelJv: string; labelEn: string }> = [
    { id: 'left', labelJv: 'Kiwa', labelId: 'Kiri', labelEn: 'Left' },
    { id: 'center', labelJv: 'Tengah', labelId: 'Tengah', labelEn: 'Center' },
    { id: 'right', labelJv: 'Tengen', labelId: 'Kanan', labelEn: 'Right' },
  ];

  const vAlignItems: Array<{ id: DrawingTextVAlign; labelId: string; labelJv: string; labelEn: string }> = [
    { id: 'top', labelJv: 'Dhuwur', labelId: 'Atas', labelEn: 'Top' },
    { id: 'center', labelJv: 'Tengah', labelId: 'Tengah', labelEn: 'Middle' },
    { id: 'bottom', labelJv: 'Ngisor', labelId: 'Bawah', labelEn: 'Bottom' },
  ];
</script>

<div
  class="dtxt-popover"
  role="dialog"
  tabindex="-1"
  aria-label={$tr('Setelan Teks Gambar', 'Pengaturan Teks Gambar', 'Drawing Text Settings')}
  onclick={(e) => e.stopPropagation()}
  onkeydown={(e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onClose?.();
    }
  }}
  onpointerdown={(e) => e.stopPropagation()}
>
  <div class="dtxt-header">
    <div class="dtxt-title-group">
      <Type size={13} class="dtxt-title-icon" />
      <span class="dtxt-title">{$tr('Tipografi Teks', 'Pengaturan Teks', 'Text Typography')}</span>
    </div>
    {#if onClose}
      <button
        type="button"
        class="dtxt-close-btn"
        title={$tr('Tutup', 'Tutup', 'Close')}
        onclick={(e) => {
          e.stopPropagation();
          onClose?.();
        }}
      >
        <X size={12} />
      </button>
    {/if}
  </div>

  <!-- Isi Teks -->
  <div class="dtxt-section">
    <label class="dtxt-label" for="dtxt-value-input">
      {$tr('Isi Teks', 'Isi Teks', 'Text Content')}
    </label>
    <textarea
      id="dtxt-value-input"
      class="dtxt-textarea"
      rows="2"
      value={currentText.value}
      placeholder={$tr('Tulis label...', 'Tulis label...', 'Write label...')}
      oninput={(e) => applyPatch({ value: (e.currentTarget as HTMLTextAreaElement).value })}
    ></textarea>
  </div>

  <!-- Ukuran Font & Gaya Huruf -->
  <div class="dtxt-section">
    <div class="dtxt-label-row">
      <span class="dtxt-label">{$tr('Ukuran Font', 'Ukuran Font', 'Font Size')}</span>
      <span class="dtxt-enum-badge mono-nums">{currentText.fontSize}px · {currentText.size}</span>
    </div>
    <div class="dtxt-preset-grid">
      {#each DRAWING_FONT_SIZE_PRESETS as preset (preset)}
        <button
          type="button"
          class="dtxt-chip mono-nums {currentText.fontSize === preset ? 'is-active' : ''}"
          onclick={() => applyPatch({ fontSize: preset, size: fontSizeToVelaSize(preset) })}
        >
          {preset}
        </button>
      {/each}
    </div>
    <div class="dtxt-inline-row">
      <input
        type="range"
        class="dtxt-range"
        min={MIN_DRAWING_FONT_SIZE}
        max={MAX_DRAWING_FONT_SIZE}
        step="1"
        value={currentText.fontSize}
        aria-label={$tr('Geser ukuran font', 'Geser ukuran font', 'Font size slider')}
        oninput={handleFontSizeInput}
      />
      <input
        type="number"
        class="dtxt-num-input mono-nums"
        min={MIN_DRAWING_FONT_SIZE}
        max={MAX_DRAWING_FONT_SIZE}
        value={currentText.fontSize}
        aria-label={$tr('Ukuran font piksel', 'Ukuran font piksel', 'Font size pixels')}
        onchange={handleFontSizeInput}
      />
    </div>
  </div>

  <div class="dtxt-section dtxt-style-row">
    <button
      type="button"
      class="dtxt-toggle-btn {currentText.bold ? 'is-active' : ''}"
      title={$tr('Kandel (Bold)', 'Tebal (Bold)', 'Bold')}
      onclick={() => applyPatch({ bold: !currentText.bold })}
    >
      <Bold size={12} />
      <span>B</span>
    </button>
    <button
      type="button"
      class="dtxt-toggle-btn {currentText.italic ? 'is-active' : ''}"
      title={$tr('Miring (Italic)', 'Miring (Italic)', 'Italic')}
      onclick={() => applyPatch({ italic: !currentText.italic })}
    >
      <Italic size={12} />
      <span>I</span>
    </button>
    <label class="dtxt-color-field" title={$tr('Werna Teks', 'Warna Teks', 'Text Color')}>
      <span>{$tr('Werna', 'Warna', 'Color')}</span>
      <input
        type="color"
        value={effectiveTextColor}
        oninput={(e) => applyPatch({ color: (e.currentTarget as HTMLInputElement).value })}
      />
    </label>
  </div>

  <!-- Alignment -->
  <div class="dtxt-section dtxt-align-grid">
    <div class="dtxt-align-col">
      <span class="dtxt-label">{$tr('Rata Horisontal', 'Rata Horizontal', 'H-Align')}</span>
      <div class="dtxt-seg-group">
        {#each hAlignItems as item (item.id)}
          <button
            type="button"
            class="dtxt-seg-btn {currentText.hAlign === item.id ? 'is-active' : ''}"
            title={$tr(item.labelJv, item.labelId, item.labelEn)}
            onclick={() => applyPatch({ hAlign: item.id })}
          >
            {#if item.id === 'left'}
              <AlignLeft size={12} />
            {:else if item.id === 'center'}
              <AlignCenter size={12} />
            {:else}
              <AlignRight size={12} />
            {/if}
          </button>
        {/each}
      </div>
    </div>
    <div class="dtxt-align-col">
      <span class="dtxt-label">{$tr('Rata Vertikal', 'Rata Vertikal', 'V-Align')}</span>
      <div class="dtxt-seg-group">
        {#each vAlignItems as item (item.id)}
          <button
            type="button"
            class="dtxt-seg-btn {currentText.vAlign === item.id ? 'is-active' : ''}"
            title={$tr(item.labelJv, item.labelId, item.labelEn)}
            onclick={() => applyPatch({ vAlign: item.id })}
          >
            {#if item.id === 'top'}
              <AlignVerticalJustifyStart size={12} />
            {:else if item.id === 'center'}
              <AlignVerticalJustifyCenter size={12} />
            {:else}
              <AlignVerticalJustifyEnd size={12} />
            {/if}
          </button>
        {/each}
      </div>
    </div>
  </div>

  <!-- Latar & Border (opt-in) -->
  <div class="dtxt-section">
    <label class="dtxt-check-row">
      <input
        type="checkbox"
        checked={hasBackground}
        onchange={handleToggleBackground}
      />
      <span>{$tr('Aktifno Latar Belakang', 'Aktifkan Latar Belakang', 'Enable Background')}</span>
    </label>

    {#if hasBackground}
      <div class="dtxt-inline-row">
        <input
          type="color"
          class="dtxt-swatch-input"
          value={effectiveBgColor}
          aria-label={$tr('Werna latar', 'Warna latar', 'Background color')}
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
          aria-label={$tr('Opasitas latar', 'Opasitas latar', 'Background opacity')}
          oninput={(e) =>
            applyPatch({
              backgroundColor: effectiveBgColor,
              backgroundOpacity: Number((e.currentTarget as HTMLInputElement).value),
            })}
        />
        <span class="dtxt-opacity-val mono-nums">{Math.round(effectiveBgOpacity * 100)}%</span>
      </div>
    {/if}

    <div class="dtxt-inline-row dtxt-border-row">
      <span class="dtxt-label">{$tr('Border', 'Border', 'Border')}</span>
      <input
        type="color"
        class="dtxt-swatch-input"
        value={effectiveBorderColor}
        aria-label={$tr('Werna border', 'Warna border', 'Border color')}
        oninput={(e) => applyPatch({ borderColor: (e.currentTarget as HTMLInputElement).value })}
      />
      <input
        type="number"
        class="dtxt-num-input mono-nums"
        min="0"
        max="6"
        step="0.5"
        value={effectiveBorderWidth}
        aria-label={$tr('Tebel border', 'Tebal border', 'Border width')}
        onchange={(e) => applyPatch({ borderWidth: Number((e.currentTarget as HTMLInputElement).value) })}
      />
      <span class="dtxt-unit">px</span>
    </div>
  </div>
</div>

<style>
  .dtxt-popover {
    width: 268px;
    background-color: var(--bg-panel, #171717);
    color: var(--text-main, #f7f7f7);
    border: 1px solid var(--border-medium, #2c2c2c);
    border-radius: var(--radius-lg, 8px);
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.55);
    padding: 8px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    z-index: 1250;
    user-select: none;
  }

  .dtxt-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 4px 6px;
    background-color: var(--bg-elevated, #1e1e1e);
    border-radius: var(--radius-sm, 5px);
  }

  .dtxt-title-group {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .dtxt-title-group :global(.dtxt-title-icon) {
    color: var(--brand-cyan, #38bdf8);
  }

  .dtxt-title {
    font-size: 11px;
    font-weight: 700;
    color: var(--text-main, #f7f7f7);
  }

  .dtxt-close-btn {
    background: transparent;
    border: none;
    color: var(--text-muted, #a3a3a3);
    cursor: pointer;
    padding: 2px;
    border-radius: var(--radius-xs, 4px);
    display: flex;
    align-items: center;
  }

  .dtxt-close-btn:hover {
    background-color: var(--bg-hover, #262626);
    color: var(--text-main, #f7f7f7);
  }

  .dtxt-section {
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding: 5px 6px;
    background-color: var(--bg-container, #141414);
    border-radius: var(--radius-sm, 5px);
  }

  .dtxt-label-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .dtxt-label {
    font-size: 10px;
    font-weight: 600;
    color: var(--text-muted, #a3a3a3);
  }

  .dtxt-enum-badge {
    font-size: 10px;
    color: var(--brand-cyan, #38bdf8);
  }

  .dtxt-textarea {
    width: 100%;
    resize: vertical;
    min-height: 44px;
    background-color: var(--bg-base, #121212);
    border: none;
    border-radius: var(--radius-sm, 5px);
    color: var(--text-main, #f7f7f7);
    font-size: 11px;
    padding: 5px 7px;
    outline: none;
    box-sizing: border-box;
    font-family: inherit;
  }

  .dtxt-textarea:focus {
    box-shadow: 0 0 0 1.5px var(--border-focus, #ff69b4);
  }

  .dtxt-preset-grid {
    display: grid;
    grid-template-columns: repeat(8, 1fr);
    gap: 3px;
  }

  .dtxt-chip {
    height: 22px;
    border: none;
    border-radius: var(--radius-xs, 4px);
    background-color: var(--bg-elevated, #1e1e1e);
    color: var(--text-muted, #a3a3a3);
    font-size: 10px;
    font-weight: 600;
    cursor: pointer;
    padding: 0;
  }

  .dtxt-chip:hover {
    background-color: var(--bg-hover, #262626);
    color: var(--text-main, #f7f7f7);
  }

  .dtxt-chip.is-active {
    background-color: var(--brand-primary, #ff69b4);
    color: var(--on-brand-primary, #000000);
  }

  .dtxt-inline-row {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .dtxt-range {
    flex: 1;
    accent-color: var(--brand-primary, #ff69b4);
    cursor: pointer;
  }

  .dtxt-num-input {
    width: 46px;
    height: 24px;
    background-color: var(--bg-base, #121212);
    border: none;
    border-radius: var(--radius-xs, 4px);
    color: var(--text-main, #f7f7f7);
    font-size: 11px;
    text-align: center;
    outline: none;
  }

  .dtxt-style-row {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
  }

  .dtxt-toggle-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    height: 26px;
    padding: 0 10px;
    border: none;
    border-radius: var(--radius-sm, 5px);
    background-color: var(--bg-elevated, #1e1e1e);
    color: var(--text-muted, #a3a3a3);
    font-size: 11px;
    font-weight: 700;
    cursor: pointer;
  }

  .dtxt-toggle-btn:hover {
    background-color: var(--bg-hover, #262626);
    color: var(--text-main, #f7f7f7);
  }

  .dtxt-toggle-btn.is-active {
    background-color: var(--brand-cyan, #38bdf8);
    color: #0b0f17;
  }

  .dtxt-color-field {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 10.5px;
    color: var(--text-muted, #a3a3a3);
    cursor: pointer;
  }

  .dtxt-color-field input[type='color'],
  .dtxt-swatch-input {
    width: 24px;
    height: 22px;
    border: none;
    border-radius: var(--radius-xs, 4px);
    background: transparent;
    padding: 0;
    cursor: pointer;
  }

  .dtxt-align-grid {
    flex-direction: row;
    gap: 8px;
  }

  .dtxt-align-col {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .dtxt-seg-group {
    display: flex;
    gap: 3px;
  }

  .dtxt-seg-btn {
    flex: 1;
    height: 24px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: none;
    border-radius: var(--radius-xs, 4px);
    background-color: var(--bg-elevated, #1e1e1e);
    color: var(--text-muted, #a3a3a3);
    cursor: pointer;
  }

  .dtxt-seg-btn:hover {
    background-color: var(--bg-hover, #262626);
    color: var(--text-main, #f7f7f7);
  }

  .dtxt-seg-btn.is-active {
    background-color: var(--brand-primary, #ff69b4);
    color: var(--on-brand-primary, #000000);
  }

  .dtxt-check-row {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 10.5px;
    color: var(--text-main, #f7f7f7);
    cursor: pointer;
  }

  .dtxt-check-row input {
    accent-color: var(--brand-primary, #ff69b4);
    cursor: pointer;
  }

  .dtxt-opacity-val,
  .dtxt-unit {
    font-size: 10px;
    color: var(--text-muted, #a3a3a3);
    min-width: 28px;
    text-align: right;
  }

  .dtxt-border-row {
    margin-top: 2px;
  }

  .dtxt-border-row .dtxt-label {
    flex: 1;
  }
</style>
