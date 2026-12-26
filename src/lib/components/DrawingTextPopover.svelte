<script lang="ts">
  import { Type, Bold, Italic, X } from '@lucide/svelte';
  import { tr } from '../i18n';
  import {
    VELA_RENDERED_SIZE_PRESETS,
    normalizeDrawingText,
    supportsStyleBackground,
    type NormalizedDrawingText,
  } from '../services/drawingTextHelper';
  import type { DrawingLike } from '../services/drawingTemplateService';

  interface Props {
    drawing: DrawingLike;
    drawingText?: NormalizedDrawingText;
    onUpdateText: (patch: Record<string, unknown>) => void;
    onClose?: () => void;
  }

  let { drawing, drawingText, onUpdateText, onClose }: Props = $props();

  let currentText = $derived(drawingText ?? normalizeDrawingText(drawing?.text));
  let canStyleBackground = $derived(supportsStyleBackground(drawing?.type));
  let hasBackground = $derived(
    Boolean(
      currentText.backgroundColor &&
        currentText.backgroundColor.trim().toLowerCase() !== 'transparent' &&
        currentText.backgroundColor.trim().toLowerCase() !== 'rgba(0, 0, 0, 0)'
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
      <span class="dtxt-title">{$tr('Tipografi Teks', 'Teks & Tipografi', 'Text & Typography')}</span>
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

  <!-- 5 Ukuran Nyata Renderer Vela -->
  <div class="dtxt-section">
    <div class="dtxt-label-row">
      <span class="dtxt-label">{$tr('Ukuran Teks', 'Ukuran Teks', 'Text Size')}</span>
      <span class="dtxt-enum-badge mono-nums">{currentText.fontSize}px</span>
    </div>
    <div class="dtxt-size-grid">
      {#each VELA_RENDERED_SIZE_PRESETS as preset (preset.size)}
        <button
          type="button"
          class="dtxt-chip mono-nums {currentText.size === preset.size ? 'is-active' : ''}"
          title="{preset.label} ({preset.px}px)"
          onclick={() => applyPatch({ fontSize: preset.px, size: preset.size })}
        >
          <span class="dtxt-chip-label">{preset.label}</span>
          <span class="dtxt-chip-px">{preset.px}</span>
        </button>
      {/each}
    </div>
  </div>

  <!-- Gaya & Warna Teks -->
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

  <!-- Latar & Border hanya tampil pada tipe yang benar-benar menggambar fill/stroke di kanvas Vela -->
  {#if canStyleBackground}
    <div class="dtxt-section">
      <label class="dtxt-check-row">
        <input
          type="checkbox"
          checked={hasBackground}
          onchange={handleToggleBackground}
        />
        <span>{$tr('Latar Belakang Bentuk', 'Latar Belakang Bentuk', 'Shape Background')}</span>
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
  {:else}
    <div class="dtxt-hint">
      {$tr(
        'Posisi & garis label ngetutke bentuk asli Vela. Kanggo latar/border, gunakno Box, Note, utawa Callout.',
        'Posisi label mengikuti aturan engine Vela. Untuk latar/border teks, gunakan Box, Note, atau Callout.',
        'Label placement follows Vela defaults. For background/border plates, use Box, Note, or Callout.'
      )}
    </div>
  {/if}
</div>

<style>
  .dtxt-popover {
    width: 268px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 10px;
    background-color: var(--bg-panel, #171717);
    color: var(--text-main, #f7f7f7);
    border: 1px solid var(--border-medium, #2c2c2c);
    border-radius: var(--radius-lg, 8px);
    box-shadow: 0 12px 28px rgba(0, 0, 0, 0.55);
    user-select: none;
  }

  .dtxt-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding-bottom: 6px;
    border-bottom: 1px solid var(--border-subtle, #202020);
  }

  .dtxt-title-group {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .dtxt-title-group :global(.dtxt-title-icon) {
    color: var(--brand-cyan, #38bdf8);
  }

  .dtxt-title {
    font-size: 11.5px;
    font-weight: 700;
    color: var(--text-main, #f7f7f7);
  }

  .dtxt-close-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    border: none;
    border-radius: var(--radius-sm, 5px);
    background-color: transparent;
    color: var(--text-muted, #a3a3a3);
    cursor: pointer;
  }

  .dtxt-close-btn:hover {
    background-color: var(--bg-hover, #262626);
    color: var(--text-main, #f7f7f7);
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
    gap: 6px;
  }

  .dtxt-label {
    font-size: 10.5px;
    font-weight: 600;
    color: var(--text-muted, #a3a3a3);
  }

  .dtxt-enum-badge {
    font-size: 10px;
    font-weight: 600;
    padding: 1px 6px;
    border-radius: 999px;
    background-color: var(--bg-elevated, #1e1e1e);
    color: var(--brand-cyan, #38bdf8);
  }

  .dtxt-textarea {
    width: 100%;
    box-sizing: border-box;
    resize: vertical;
    min-height: 44px;
    padding: 6px 8px;
    background-color: var(--bg-elevated, #1e1e1e);
    color: var(--text-main, #f7f7f7);
    border: none;
    border-radius: var(--radius-sm, 5px);
    font-size: 11.5px;
    font-family: inherit;
    outline: none;
  }

  .dtxt-textarea:focus {
    box-shadow: 0 0 0 1px var(--brand-primary, #ff69b4);
  }

  .dtxt-size-grid {
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: 4px;
  }

  .dtxt-chip {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1px;
    padding: 5px 2px;
    border: none;
    border-radius: var(--radius-sm, 5px);
    background-color: var(--bg-elevated, #1e1e1e);
    color: var(--text-muted, #a3a3a3);
    cursor: pointer;
  }

  .dtxt-chip-label {
    font-size: 9.5px;
    font-weight: 700;
    line-height: 1.1;
  }

  .dtxt-chip-px {
    font-size: 9px;
    opacity: 0.75;
    line-height: 1.1;
  }

  .dtxt-chip:hover {
    background-color: var(--bg-hover, #262626);
    color: var(--text-main, #f7f7f7);
  }

  .dtxt-chip.is-active {
    background-color: color-mix(in srgb, var(--brand-primary, #ff69b4) 22%, var(--bg-elevated, #1e1e1e));
    color: var(--brand-primary, #ff69b4);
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
    width: 48px;
    height: 24px;
    padding: 0 5px;
    text-align: center;
    background-color: var(--bg-elevated, #1e1e1e);
    color: var(--text-main, #f7f7f7);
    border: none;
    border-radius: var(--radius-sm, 5px);
    font-size: 11px;
    outline: none;
  }

  .dtxt-style-row {
    flex-direction: row;
    align-items: center;
    gap: 6px;
  }

  .dtxt-toggle-btn {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    height: 26px;
    padding: 0 9px;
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
    background-color: color-mix(in srgb, var(--brand-primary, #ff69b4) 22%, var(--bg-elevated, #1e1e1e));
    color: var(--brand-primary, #ff69b4);
  }

  .dtxt-color-field {
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 26px;
    padding: 0 7px;
    border-radius: var(--radius-sm, 5px);
    background-color: var(--bg-elevated, #1e1e1e);
    font-size: 10.5px;
    color: var(--text-muted, #a3a3a3);
    cursor: pointer;
  }

  .dtxt-color-field input[type='color'],
  .dtxt-swatch-input {
    width: 18px;
    height: 18px;
    padding: 0;
    border: none;
    border-radius: 3px;
    background: transparent;
    cursor: pointer;
  }

  .dtxt-check-row {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 11px;
    color: var(--text-main, #f7f7f7);
    cursor: pointer;
  }

  .dtxt-check-row input[type='checkbox'] {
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
    padding-top: 2px;
  }

  .dtxt-border-row .dtxt-label {
    margin-right: auto;
  }

  .dtxt-hint {
    font-size: 10px;
    line-height: 1.4;
    color: var(--text-muted, #a3a3a3);
    background-color: var(--bg-elevated, #1e1e1e);
    border-radius: var(--radius-sm, 5px);
    padding: 6px 8px;
  }
</style>
