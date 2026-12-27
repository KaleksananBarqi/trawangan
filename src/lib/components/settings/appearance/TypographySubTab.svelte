<script lang="ts">
  import { Minus, Plus, RotateCcw } from '@lucide/svelte';
  import { SettingsSection, SettingRow } from '../primitives';
  import {
    UI_FONT_OPTIONS,
    MONO_FONT_OPTIONS,
    FONT_SIZE_PRESETS,
    MIN_FONT_SIZE,
    MAX_FONT_SIZE,
    DEFAULT_FONT_SIZE
  } from '../../../constants/themes';
  import type { AppSettings, UiDensity } from '../../../types/market';
  import { tr } from '../../../i18n';

  interface Props {
    settings: AppSettings;
    onUpdateSettings: (newSettings: Partial<AppSettings>) => void;
  }

  let { settings, onUpdateSettings }: Props = $props();

  // Rune reaktif $derived wajib dipertahankan untuk fallback ukuran font (uji reviewRemediation151)
  let effectiveFontSize = $derived(
    settings.fontSize ??
      (settings.uiDensity === 'compact'
        ? 11
        : settings.uiDensity === 'comfortable'
          ? 13.5
          : DEFAULT_FONT_SIZE)
  );

  function handleSetFontSize(newSize: number) {
    if (isNaN(newSize)) return;
    const clamped = Math.max(
      MIN_FONT_SIZE,
      Math.min(MAX_FONT_SIZE, Math.round(newSize * 2) / 2)
    );
    let density: UiDensity = settings.uiDensity || 'regular';
    if (clamped <= 11) density = 'compact';
    else if (clamped >= 13.5) density = 'comfortable';
    else density = 'regular';

    onUpdateSettings({ fontSize: clamped, uiDensity: density });
  }

  function handleStepFontSize(delta: number) {
    handleSetFontSize(effectiveFontSize + delta);
  }

  function handleSetDensity(density: UiDensity) {
    let size = DEFAULT_FONT_SIZE;
    if (density === 'compact') size = 11;
    else if (density === 'comfortable') size = 13.5;
    onUpdateSettings({ uiDensity: density, fontSize: size });
  }
</script>

<div class="settings-page">
  <SettingsSection
    title={$tr('Tipografi & Ukuran Huruf Terminal', 'Tipografi & Skala Teks Antarmuka', 'Typography & Interface Text Scale')}
    subtitle={$tr(
      'Setel model huruf menu, font angka/kode monospace, karo gede-cilike teks ben pas lan seger nang layarmu.',
      'Atur jenis huruf antarmuka, font angka/kode monospace, serta sesuaikan ukuran teks agar optimal di layar monitor Anda.',
      'Customize UI font family, monospace price/code font, and text scaling to match your display resolution.'
    )}
  >
    <SettingRow
      settingId="appearance.font-ui"
      label={$tr('Font Menu & Tombol (UI Sans)', 'Font Family Antarmuka (UI Sans)', 'Interface Font Family (UI Sans)')}
      description={$tr(
        'Huruf gawe navigasi, menu, modal dialog, karo tombol',
        'Font untuk navigasi, menu, dialog modal, dan tombol antarmuka',
        'Font used across navigation bars, menus, dialogs, and buttons'
      )}
    >
      <select
        class="settings-select typo-select"
        value={settings.fontFamilyUi || 'Plus Jakarta Sans'}
        onchange={(e) => onUpdateSettings({ fontFamilyUi: e.currentTarget.value })}
        aria-label="Font Family Antarmuka"
      >
        {#each UI_FONT_OPTIONS as opt}
          <option value={opt.id}>{opt.label}</option>
        {/each}
      </select>
    </SettingRow>

    <SettingRow
      settingId="appearance.font-mono"
      label={$tr('Font Angka Rega & Kode (Monospace)', 'Font Angka & Kode (Monospace)', 'Numeric & Code Font (Monospace)')}
      description={$tr(
        'Huruf presisi gawe digit rega chart, tabel angka, karo editor Pine Script',
        'Font untuk digit harga chart, orderflow, dan editor Pine Script',
        'Fixed-width font for price scales, tabular numbers, and Pine Script IDE'
      )}
    >
      <select
        class="settings-select typo-select mono-nums"
        value={settings.fontFamilyMono || 'JetBrains Mono'}
        onchange={(e) => onUpdateSettings({ fontFamilyMono: e.currentTarget.value })}
        aria-label="Font Angka dan Kode"
      >
        {#each MONO_FONT_OPTIONS as opt}
          <option value={opt.id}>{opt.label}</option>
        {/each}
      </select>
    </SettingRow>

    <SettingRow
      settingId="appearance.ui-density"
      label={$tr('Rapat-Longgare Tampilan (UI Density)', 'Kerapatan Tampilan (UI Density)', 'Interface Density')}
      description={$tr(
        'Jarak padding tombol, header, karo panel terminal',
        'Spasi padding tombol, header, dan elemen visual antarmuka',
        'Padding and spacing density across toolbars, headers, and panels'
      )}
    >
      <div class="density-btn-group" role="radiogroup" aria-label="Kerapatan UI">
        <button
          type="button"
          class="settings-chip {settings.uiDensity === 'compact' ? 'active' : ''}"
          onclick={() => handleSetDensity('compact')}
          title={$tr('Padet gawe layar laptop cilik 13-14 inci', 'Spasi padat untuk layar kecil laptop 13-14 inci', 'Compact spacing for 13-14 inch laptops')}
        >
          <span>{$tr('Padet (11px)', 'Ringkas (11px)', 'Compact (11px)')}</span>
        </button>
        <button
          type="button"
          class="settings-chip {(settings.uiDensity || 'regular') === 'regular' ? 'active' : ''}"
          onclick={() => handleSetDensity('regular')}
          title={$tr('Pas imbang gawe monitor standar 1080p', 'Spasi ideal seimbang untuk monitor standar 1080p', 'Balanced spacing for standard 1080p displays')}
        >
          <span>{$tr('Standar (12px)', 'Standar (12px)', 'Regular (12px)')}</span>
        </button>
        <button
          type="button"
          class="settings-chip {settings.uiDensity === 'comfortable' ? 'active' : ''}"
          onclick={() => handleSetDensity('comfortable')}
          title={$tr('Ombo lega gawe monitor gede 2K / 4K', 'Spasi lega untuk layar resolusi tinggi 2K / 4K', 'Spacious layout for 2K / 4K high-res monitors')}
        >
          <span>{$tr('Ombo (13.5px)', 'Lega (13.5px)', 'Comfortable (13.5px)')}</span>
        </button>
      </div>
    </SettingRow>

    <SettingRow
      settingId="appearance.font-size"
      label={$tr('Ukuran Huruf Presisi (Stepper & Slider)', 'Ukuran Font Presisi (Fine-Tuning Stepper & Slider)', 'Precision Font Size (Stepper & Slider)')}
      description={$tr(
        'Geser slider utawa ketik langsung ukuran huruf ben enak disawang nang laptop 13-14", monitor 1080p, 2K, sampek 4K.',
        'Sesuaikan ukuran teks secara presisi dengan slider, stepper, atau input angka bebas agar pas dengan resolusi layar Anda.',
        'Fine-tune text size using the slider, steppers, or direct input to match your screen size.'
      )}
      badge={`${effectiveFontSize}px`}
      stacked={true}
    >
      <div class="font-controls-bar">
        <button
          type="button"
          class="settings-btn font-step-btn"
          onclick={() => handleStepFontSize(-0.5)}
          title={$tr('Cilikno huruf 0.5px', 'Perkecil font 0.5px', 'Decrease font by 0.5px')}
          aria-label="Perkecil ukuran font"
        >
          <Minus size={13} />
        </button>

        <div class="slider-wrapper">
          <input
            type="range"
            class="font-range-slider"
            min={MIN_FONT_SIZE}
            max={MAX_FONT_SIZE}
            step="0.5"
            value={effectiveFontSize}
            oninput={(e) => handleSetFontSize(parseFloat(e.currentTarget.value))}
            aria-label="Slider ukuran font"
          />
          <div class="slider-ticks">
            <span>{MIN_FONT_SIZE}px (Min)</span>
            <span>12px ({$tr('Default', 'Bawaan', 'Default')})</span>
            <span>{MAX_FONT_SIZE}px ({$tr('Pol', 'Maks', 'Max')})</span>
          </div>
        </div>

        <button
          type="button"
          class="settings-btn font-step-btn"
          onclick={() => handleStepFontSize(0.5)}
          title={$tr('Gedekno huruf 0.5px', 'Perbesar font 0.5px', 'Increase font by 0.5px')}
          aria-label="Perbesar ukuran font"
        >
          <Plus size={13} />
        </button>

        <div class="font-direct-input-box">
          <input
            type="number"
            class="font-number-input mono-nums"
            min={MIN_FONT_SIZE}
            max={MAX_FONT_SIZE}
            step="0.5"
            value={effectiveFontSize}
            onchange={(e) => handleSetFontSize(parseFloat(e.currentTarget.value))}
            aria-label="Input angka ukuran font"
          />
          <span class="font-unit">px</span>
        </div>

        <button
          type="button"
          class="settings-btn settings-btn-ghost"
          onclick={() => handleSetFontSize(DEFAULT_FONT_SIZE)}
          title={$tr('Balikno ukuran awal 12px', 'Kembalikan ke ukuran standar bawaan 12px', 'Reset to default 12px size')}
        >
          <RotateCcw size={12} />
          <span>{$tr('Balikno', 'Reset', 'Reset')}</span>
        </button>
      </div>

      {#snippet footer()}
        <div class="font-presets-row">
          <span class="presets-row-label">{$tr('Preset Layar Monitor:', 'Preset Layar Monitor:', 'Display Presets:')}</span>
          <div class="font-presets-chips">
            {#each FONT_SIZE_PRESETS as preset}
              {@const isActive = Math.abs(effectiveFontSize - preset.size) < 0.25}
              <button
                type="button"
                class="settings-chip preset-size-chip {isActive ? 'active' : ''}"
                onclick={() => handleSetFontSize(preset.size)}
                title={preset.desc}
              >
                <span class="chip-size mono-nums">{preset.size}px</span>
                <span class="chip-label">{preset.label.split(' ')[1] || preset.label}</span>
              </button>
            {/each}
          </div>
        </div>

        <!-- Kotak pratinjau langsung skala tipografi nyata -->
        <div
          class="font-preview-box"
          style="--preview-font-size: {effectiveFontSize}px;"
        >
          <div class="preview-header">
            <span class="preview-title">
              {$tr('Conto Tampilan Langsung (Skala Nyata)', 'Live Preview Tampilan (Skala Nyata)', 'Live Typography Preview (Actual Scale)')}
            </span>
            <span class="preview-badge mono-nums">{effectiveFontSize}px</span>
          </div>
          <div class="preview-content">
            <div class="preview-ui-row">
              <span class="preview-symbol">BTCUSDT</span>
              <span class="preview-tf">15m</span>
              <span class="preview-title-app">trawangan · terminal</span>
              <span class="preview-status-pill">LIVE 60 FPS</span>
            </div>
            <div class="preview-numbers-row mono-nums">
              <span class="preview-metric">O: <strong class="text-bull">64,250.00</strong></span>
              <span class="preview-metric">H: <strong class="text-bull">64,890.50</strong></span>
              <span class="preview-metric">L: <strong class="text-bear">63,900.00</strong></span>
              <span class="preview-metric">C: <strong class="text-bull">64,720.00</strong></span>
              <span class="preview-pnl text-bull">+1.25% (+798.50)</span>
            </div>
          </div>
        </div>
      {/snippet}
    </SettingRow>
  </SettingsSection>
</div>

<style>
  .typo-select {
    min-width: 200px;
  }

  .density-btn-group {
    display: inline-flex;
    align-items: center;
    background-color: var(--bg-container);
    border-radius: var(--radius-md);
    padding: 3px;
    gap: 2px;
    flex-wrap: wrap;
  }

  .font-controls-bar {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    flex-wrap: wrap;
  }

  .font-step-btn {
    width: 30px;
    height: 30px;
    padding: 0;
  }

  .slider-wrapper {
    flex: 1;
    min-width: 180px;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .font-range-slider {
    width: 100%;
    accent-color: var(--brand-primary);
    cursor: pointer;
  }

  .slider-ticks {
    display: flex;
    justify-content: space-between;
    font-size: 9.5px;
    color: var(--text-dim);
  }

  .font-direct-input-box {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    background-color: var(--bg-container);
    border-radius: var(--radius-sm);
    padding: 5px 8px;
  }

  .font-number-input {
    width: 44px;
    background: none;
    border: none;
    color: var(--text-main);
    font-size: 11px;
    text-align: right;
    outline: none;
  }

  .font-unit {
    font-size: 10px;
    color: var(--text-dim);
  }

  .font-presets-row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    padding-top: 6px;
  }

  .presets-row-label {
    font-size: 10.5px;
    color: var(--text-muted);
  }

  .font-presets-chips {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .preset-size-chip .chip-size {
    font-weight: 700;
  }

  .preset-size-chip .chip-label {
    font-size: 9.5px;
    color: var(--text-dim);
  }

  .preset-size-chip.active .chip-label {
    color: var(--brand-primary);
    opacity: 0.9;
  }

  .font-preview-box {
    background-color: var(--bg-darkest);
    border-radius: var(--radius-md);
    padding: 12px 14px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-top: 4px;
  }

  .preview-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding-bottom: 6px;
    box-shadow: inset 0 -1px 0 var(--border-subtle);
  }

  .preview-title {
    font-size: 10px;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-dim);
    font-weight: 600;
  }

  .preview-badge {
    font-size: 10px;
    color: var(--brand-primary);
    font-weight: 700;
    background-color: color-mix(in srgb, var(--brand-primary) 12%, transparent);
    padding: 2px 7px;
    border-radius: 999px;
  }

  .preview-content {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .preview-ui-row {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: var(--preview-font-size, 12px);
    color: var(--text-main);
    flex-wrap: wrap;
  }

  .preview-symbol {
    font-weight: 800;
    color: var(--text-main);
  }

  .preview-tf {
    font-weight: 700;
    color: var(--brand-primary);
    background-color: color-mix(in srgb, var(--brand-primary) 12%, transparent);
    padding: 1px 6px;
    border-radius: var(--radius-xs);
    font-size: 0.85em;
  }

  .preview-title-app {
    color: var(--text-muted);
  }

  .preview-status-pill {
    margin-left: auto;
    font-size: 0.75em;
    font-weight: 700;
    color: var(--bull-color, #00f090);
    background-color: color-mix(in srgb, var(--bull-color, #00f090) 12%, transparent);
    padding: 2px 7px;
    border-radius: 999px;
  }

  .preview-numbers-row {
    display: flex;
    align-items: center;
    gap: 12px;
    font-size: calc(var(--preview-font-size, 12px) * 0.95);
    color: var(--text-muted);
    flex-wrap: wrap;
  }

  .preview-metric {
    font-size: 0.9em;
  }

  .text-bull {
    color: var(--bull-color, #00f090);
  }

  .text-bear {
    color: var(--bear-color, #ff3b69);
  }
</style>
