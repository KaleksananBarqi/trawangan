<script lang="ts">
  import {
    Copy,
    CheckCheck,
    RotateCcw,
    Save,
    Clipboard,
    FileText,
    X,
    Moon,
    Sun,
    Edit2
  } from '@lucide/svelte';
  import { SettingsSection, SettingRow } from '../primitives';
  import ToggleSwitch from '../../common/ToggleSwitch.svelte';
  import {
    THEME_PRESETS,
    buildCustomPaletteFromPreset,
    parseCustomPaletteFromText,
    serializeCustomPaletteJson,
    serializeCustomPaletteText,
    resolveThemeConfig
  } from '../../../constants/themes';
  import { transitionThemeState } from '../../../services/themeEngine';
  import {
    commitInPlaceUserThemeEdit,
    commitSaveAsUserTheme
  } from '../../../services/themeEditorController';
  import { isDarkColor } from '../../../utils/colorUtils';
  import { tr } from '../../../i18n';
  import type {
    AppSettings,
    CustomCandleColors,
    CustomChartBackgroundConfig,
    CustomGeneralColors,
    CustomThemeDefinition,
    CustomThemePalette,
    ThemePresetId
  } from '../../../types/market';

  interface Props {
    settings: AppSettings;
    onUpdateSettings: (newSettings: Partial<AppSettings>) => void;
    editTarget?: {
      editingUserThemeId: string | null;
      editingUserThemeName: string | null;
    } | null;
    onClearEditTarget?: () => void;
  }

  let {
    settings,
    onUpdateSettings,
    editTarget = null,
    onClearEditTarget
  }: Props = $props();

  let copyFeedback = $state<string | null>(null);
  let feedbackTimer: ReturnType<typeof setTimeout> | null = null;

  // Dialog 1: Impor / Tempel Palet
  let isPasteModalOpen = $state(false);
  let pasteInputText = $state('');
  let pasteError = $state<string | null>(null);

  // Dialog 2: Simpan Sebagai Tema Baru (Save As)
  let isSaveAsModalOpen = $state(false);
  let saveAsThemeName = $state('');
  let saveAsThemeMode = $state<'dark' | 'light'>('dark');
  let saveAsError = $state<string | null>(null);

  // Dialog 3: Ubah Nama Tema Pengguna
  let isRenameModalOpen = $state(false);
  let renameTargetThemeId = $state<string | null>(null);
  let renameThemeName = $state('');
  let renameError = $state<string | null>(null);

  // State edit warna in-place untuk tema kustom yang dipilih dari galeri
  let editingUserThemeId = $state<string | null>(null);
  let editingUserThemeName = $state<string | null>(null);

  $effect(() => {
    if (editTarget) {
      editingUserThemeId = editTarget.editingUserThemeId;
      editingUserThemeName = editTarget.editingUserThemeName;
    }
  });

  const syncChartWithAppTheme = $derived<boolean>(
    settings.syncChartWithAppTheme ?? true
  );
  const savedUserThemes = $derived<CustomThemeDefinition[]>(
    settings.savedUserThemes || []
  );

  const activeAppPresetConfig = $derived(
    resolveThemeConfig(settings.themePreset || 'signature', savedUserThemes)
  );
  const activeChartPresetConfig = $derived(
    resolveThemeConfig(
      syncChartWithAppTheme
        ? settings.themePreset || 'signature'
        : settings.chartThemePreset || 'signature',
      savedUserThemes
    )
  );

  const defaultPalette = $derived<CustomThemePalette>(
    buildCustomPaletteFromPreset(
      (settings.themePreset || 'signature') as ThemePresetId,
      savedUserThemes
    )
  );
  const currentPalette = $derived<CustomThemePalette>(
    settings.customPalette || defaultPalette
  );
  const isCustomActive = $derived(
    Boolean(settings.customPalette && settings.customPalette.enabled !== false)
  );
  const isPaletteDark = $derived(
    isDarkColor(
      currentPalette.general?.background ||
        activeAppPresetConfig.chart.background ||
        '#0F0F0F'
    )
  );

  // Kustomisasi latar belakang grafik (solid & gradien vertikal)
  const customBg = $derived<CustomChartBackgroundConfig>(
    settings.customChartBackground || {
      mode: 'theme',
      solidColor: '#0F0F0F',
      gradientTop: '#0F0F0F',
      gradientBottom: '#181A20'
    }
  );
  const bgMode = $derived(customBg.mode || 'theme');
  const solidColorVal = $derived(
    customBg.solidColor || activeChartPresetConfig.chart.background || '#0F0F0F'
  );
  const gradientTopVal = $derived(
    customBg.gradientTop || activeChartPresetConfig.chart.background || '#0F0F0F'
  );
  const gradientBottomVal = $derived(customBg.gradientBottom || '#181A20');
  const isCustomBgActive = $derived(bgMode !== 'theme');

  const candleFields: ReadonlyArray<{ key: keyof CustomCandleColors; label: string }> = [
    { key: 'bullBody', label: 'Bullish Body (Naik)' },
    { key: 'bullWick', label: 'Bullish Wick (Sumbu Naik)' },
    { key: 'bullBorder', label: 'Bullish Border (Tepi Naik)' },
    { key: 'bearBody', label: 'Bearish Body (Turun)' },
    { key: 'bearWick', label: 'Bearish Wick (Sumbu Turun)' },
    { key: 'bearBorder', label: 'Bearish Border (Tepi Turun)' }
  ];

  const generalFields: ReadonlyArray<{ key: keyof CustomGeneralColors; label: string }> = [
    { key: 'background', label: 'Background (Latar Utama)' },
    { key: 'foreground', label: 'Foreground (Permukaan Panel)' },
    { key: 'textColor', label: 'Text Color (Teks & Angka Sumbu)' }
  ];

  function showToast(msg: string) {
    copyFeedback = msg;
    if (feedbackTimer) clearTimeout(feedbackTimer);
    feedbackTimer = setTimeout(() => {
      copyFeedback = null;
      feedbackTimer = null;
    }, 2600);
  }

  function sanitizeHex(val: string): string | null {
    let v = val.trim();
    if (!v.startsWith('#') && /^[0-9A-Fa-f]{3,8}$/.test(v)) {
      v = '#' + v;
    }
    if (/^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$/.test(v)) {
      return v;
    }
    return null;
  }

  function handleUpdatePaletteColor<T extends 'candles' | 'general'>(
    section: T,
    key: T extends 'candles'
      ? keyof CustomCandleColors
      : keyof CustomGeneralColors,
    val: string
  ) {
    const clean = sanitizeHex(val);
    if (!clean) return;
    onUpdateSettings({
      customPalette: {
        ...currentPalette,
        enabled: true,
        [section]: {
          ...currentPalette[section],
          [key]: clean
        }
      }
    });
  }

  const handleUpdateCandle = (key: keyof CustomCandleColors, val: string) =>
    handleUpdatePaletteColor('candles', key, val);
  const handleUpdateGeneral = (key: keyof CustomGeneralColors, val: string) =>
    handleUpdatePaletteColor('general', key, val);

  function handleSaveInPlaceThemeColors() {
    if (!editingUserThemeId) return;
    const targetName = editingUserThemeName || 'Tema';
    const patch = commitInPlaceUserThemeEdit(
      settings,
      editingUserThemeId,
      currentPalette,
      isPaletteDark
    );
    onUpdateSettings(patch);
    showToast(`Warna tema "${targetName}" berhasil diperbarui!`);
    editingUserThemeId = null;
    editingUserThemeName = null;
    onClearEditTarget?.();
  }

  function handleCancelEditThemeColors() {
    editingUserThemeId = null;
    editingUserThemeName = null;
    onClearEditTarget?.();
  }

  function handleOpenSaveAs() {
    saveAsThemeName = '';
    saveAsThemeMode = isPaletteDark ? 'dark' : 'light';
    saveAsError = null;
    isSaveAsModalOpen = true;
  }

  function handleConfirmSaveAs() {
    const result = commitSaveAsUserTheme(
      settings,
      saveAsThemeName,
      saveAsThemeMode,
      currentPalette
    );
    if (!result.ok) {
      saveAsError = result.error;
      return;
    }
    onUpdateSettings(result.patch);
    isSaveAsModalOpen = false;
    saveAsThemeName = '';
    saveAsError = null;
    showToast(`Tema "${result.cleanName}" berhasil disimpan!`);
  }

  function handleOpenRenameEditing() {
    if (!editingUserThemeId) return;
    renameTargetThemeId = editingUserThemeId;
    renameThemeName = editingUserThemeName || '';
    renameError = null;
    isRenameModalOpen = true;
  }

  function handleConfirmRename() {
    if (!renameTargetThemeId) return;
    const cleanName = renameThemeName.trim();
    if (!cleanName) {
      renameError = 'Nama tema tidak boleh kosong.';
      return;
    }

    const lowerName = cleanName.toLowerCase();
    const isBuiltInDuplicate = Object.values(THEME_PRESETS).some(
      (p) =>
        p.name.trim().toLowerCase() === lowerName ||
        p.id.toLowerCase() === lowerName
    );
    const isUserDuplicate = savedUserThemes.some(
      (t) =>
        t.id !== renameTargetThemeId &&
        t.name.trim().toLowerCase() === lowerName
    );

    if (isBuiltInDuplicate || isUserDuplicate) {
      renameError = 'Nama tema sudah digunakan, gunakan nama lain.';
      return;
    }

    try {
      const patch = transitionThemeState(settings, {
        type: 'RENAME_USER_THEME',
        themeId: renameTargetThemeId,
        newName: cleanName
      });
      onUpdateSettings(patch);
      if (editingUserThemeId === renameTargetThemeId) {
        editingUserThemeName = cleanName;
      }
      isRenameModalOpen = false;
      renameTargetThemeId = null;
      renameThemeName = '';
      showToast(`Nama tema diperbarui menjadi "${cleanName}"!`);
    } catch (err: any) {
      renameError = err?.message || 'Gagal mengubah nama tema.';
    }
  }

  async function handleCopyJson() {
    try {
      await navigator.clipboard.writeText(
        serializeCustomPaletteJson(currentPalette)
      );
      showToast('JSON palet berhasil disalin!');
    } catch (_) {}
  }

  async function handleCopyText() {
    try {
      await navigator.clipboard.writeText(
        serializeCustomPaletteText(currentPalette)
      );
      showToast('Format teks Hex berhasil disalin!');
    } catch (_) {}
  }

  async function handleCopySingle(hex: string, label: string) {
    try {
      await navigator.clipboard.writeText(hex);
      showToast(`${label} (${hex}) disalin!`);
    } catch (_) {}
  }

  function handleOpenPaste() {
    pasteInputText = '';
    pasteError = null;
    isPasteModalOpen = true;
  }

  function handleApplyPaste() {
    const parsed = parseCustomPaletteFromText(pasteInputText);
    if (parsed) {
      onUpdateSettings({ customPalette: parsed });
      isPasteModalOpen = false;
      pasteInputText = '';
      pasteError = null;
      showToast('Palet kustom berhasil diterapkan!');
    } else {
      pasteError =
        'Format tidak dapat dikenali. Tempel JSON atau teks baris (misal: "Bullish body: #D4A5A5").';
    }
  }

  function handleResetCustomPalette() {
    onUpdateSettings({
      customPalette: undefined,
      customBullColor: undefined,
      customBearColor: undefined
    });
    editingUserThemeId = null;
    editingUserThemeName = null;
    onClearEditTarget?.();
  }

  function handleSetBgMode(mode: 'theme' | 'solid' | 'gradient') {
    onUpdateSettings({
      customChartBackground: {
        ...customBg,
        mode
      }
    });
  }

  function handleUpdateSolidColor(solidColor: string) {
    onUpdateSettings({
      customChartBackground: {
        ...customBg,
        solidColor
      }
    });
  }

  function handleUpdateGradientTop(gradientTop: string) {
    onUpdateSettings({
      customChartBackground: {
        ...customBg,
        gradientTop
      }
    });
  }

  function handleUpdateGradientBottom(gradientBottom: string) {
    onUpdateSettings({
      customChartBackground: {
        ...customBg,
        gradientBottom
      }
    });
  }

  function handleResetCustomBg() {
    onUpdateSettings({
      customChartBackground: {
        ...customBg,
        mode: 'theme'
      }
    });
  }
</script>

<div class="settings-page">
  <!-- Bagian 1: Manajemen Simpan, Impor & Ekspor Palet -->
  <SettingsSection
    settingId="appearance.palette-io"
    title={$tr('Simpen, Impor & Ekspor Palet (Hex / JSON)', 'Simpan, Impor & Ekspor Palet (Hex / JSON)', 'Save, Import & Export Palette (Hex / JSON)')}
    subtitle={$tr(
      'Oprek werna candle utawa latar nang ngisor gawe live preview, terus simpen dadi preset pribadi anyar.',
      'Ubah warna di bawah dengan live preview, lalu simpan sebagai tema pribadi atau salin konfigurasi paletnya.',
      'Customize colors below with live preview, then save as a custom preset or share via Hex/JSON.'
    )}
    badge={isCustomActive ? $tr('Live Preview Urip', 'Live Preview Aktif', 'Live Preview') : `${activeAppPresetConfig.name}`}
  >
    {#snippet headerActions()}
      <span class="settings-status-pill {isPaletteDark ? 'is-info' : 'is-warn'}">
        {#if isPaletteDark}
          <Moon size={10} />
          <span>{$tr('Peteng', 'Gelap', 'Dark')}</span>
        {:else}
          <Sun size={10} />
          <span>{$tr('Padhang', 'Terang', 'Light')}</span>
        {/if}
      </span>
    {/snippet}

    {#if editingUserThemeId}
      <div class="in-place-edit-banner">
        <span>
          {$tr('Lagi Ngoprek Werna:', 'Sedang Mengedit Warna:', 'Editing Theme:')}
          <strong>{editingUserThemeName}</strong>
        </span>
        <div class="in-place-actions">
          <button
            type="button"
            class="settings-btn"
            onclick={handleOpenRenameEditing}
          >
            <Edit2 size={12} />
            <span>{$tr('Ganti Jeneng', 'Ubah Nama', 'Rename')}</span>
          </button>
          <button
            type="button"
            class="settings-btn settings-btn-primary"
            onclick={handleSaveInPlaceThemeColors}
          >
            <Save size={12} />
            <span>{$tr('Simpen Oprekan', 'Simpan ke Tema Ini', 'Save Changes')}</span>
          </button>
          <button
            type="button"
            class="settings-btn settings-btn-ghost"
            onclick={handleCancelEditThemeColors}
          >
            <X size={12} />
            <span>{$tr('Batal', 'Batal', 'Cancel')}</span>
          </button>
        </div>
      </div>
    {/if}

    <div class="palette-io-bar">
      <button
        type="button"
        class="settings-btn settings-btn-primary"
        onclick={handleOpenSaveAs}
      >
        <Save size={12} />
        <span>{$tr('Simpen Dadi Tema Anyar', 'Simpan Sebagai Tema Baru', 'Save As New Theme')}</span>
      </button>
      <button type="button" class="settings-btn" onclick={handleOpenPaste}>
        <Clipboard size={12} />
        <span>{$tr('Impor / Paste', 'Impor / Tempel', 'Import / Paste')}</span>
      </button>
      <button type="button" class="settings-btn" onclick={handleCopyText}>
        <FileText size={12} />
        <span>{$tr('Salin Hex', 'Salin Hex', 'Copy Hex')}</span>
      </button>
      <button type="button" class="settings-btn" onclick={handleCopyJson}>
        <Copy size={12} />
        <span>{$tr('Salin JSON', 'Salin JSON', 'Copy JSON')}</span>
      </button>
      <button
        type="button"
        class="settings-btn settings-btn-ghost"
        onclick={handleResetCustomPalette}
        disabled={!isCustomActive}
      >
        <RotateCcw size={12} />
        <span>{$tr('Balikno', 'Reset', 'Reset')}</span>
      </button>

      {#if copyFeedback}
        <span class="settings-status-pill is-active io-toast">
          <CheckCheck size={11} />
          <span>{copyFeedback}</span>
        </span>
      {/if}
    </div>
  </SettingsSection>

  <!-- Bagian 2: Warna Candlestick -->
  <SettingsSection
    settingId="appearance.candle-colors"
    title={$tr('Werna Candle (Bullish & Bearish)', 'Warna Candle (Bullish & Bearish)', 'Candle Colors (Bullish & Bearish)')}
    subtitle={$tr(
      'Setel werna awak (Body), sumbu (Wick), karo garis pinggir (Border) candle.',
      'Sesuaikan warna isi, garis tepi, dan sumbu lilin bullish maupun bearish.',
      'Customize bullish and bearish body, border, and wick colors.'
    )}
  >
    <SettingRow
      label={$tr('Hollow Candles (Candle Munggah Bolong)', 'Hollow Candles (Lilin Naik Berongga)', 'Hollow Candles')}
      description={$tr(
        'Kosongno jeroan awak candle bullish, nyisakno garis pinggir lan sumbu.',
        'Kosongkan isian body candle bullish, sisakan garis tepi dan sumbu.',
        'Render bullish candle bodies hollow with crisp border and wick.'
      )}
    >
      <ToggleSwitch
        checked={Boolean(settings.hollowCandles)}
        ariaLabel="Hollow Candles"
        onchange={(checked) => onUpdateSettings({ hollowCandles: checked })}
      />
    </SettingRow>

    <div class="studio-pickers-grid">
      {#each candleFields as field (field.key)}
        {@const value = currentPalette.candles[field.key]}
        <div class="studio-picker-card">
          <div class="picker-top">
            <span class="picker-name">{field.label}</span>
            <button
              type="button"
              class="btn-mini-copy"
              onclick={() => handleCopySingle(value, field.label)}
              title="Salin kode hex"
              aria-label={`Salin ${field.label}`}
            >
              <Copy size={10} />
            </button>
          </div>
          <div class="picker-bottom">
            <input
              type="color"
              class="color-chip"
              {value}
              onchange={(e) => handleUpdateCandle(field.key, e.currentTarget.value)}
              aria-label={field.label}
            />
            <input
              type="text"
              class="settings-input hex-box mono-nums"
              {value}
              maxlength="7"
              onchange={(e) => handleUpdateCandle(field.key, e.currentTarget.value)}
              aria-label={`Hex ${field.label}`}
            />
          </div>
        </div>
      {/each}
    </div>
  </SettingsSection>

  <!-- Bagian 3: Studio Palet 9D (Fondasi Latar, Panel & Teks) -->
  <SettingsSection
    settingId="appearance.base-palette"
    title={$tr('Studio Palet 9D (Latar, Panel & Teks)', 'Studio Palet 9D (Latar, Panel & Teks)', '9D Palette Studio (Bg, Panel & Text)')}
    subtitle={$tr(
      'Ngatur werna dasar kanvas/aplikasi, panel, karo tulisan sumbu.',
      'Atur warna dasar latar, permukaan panel, dan teks sumbu dengan live preview.',
      'Fine-tune background, panel surface, and scale text hex tokens with live preview.'
    )}
  >
    <div class="studio-pickers-grid general-grid">
      {#each generalFields as field (field.key)}
        {@const value = currentPalette.general[field.key]}
        <div class="studio-picker-card">
          <div class="picker-top">
            <span class="picker-name">{field.label}</span>
            <button
              type="button"
              class="btn-mini-copy"
              onclick={() => handleCopySingle(value, field.label)}
              title="Salin kode hex"
              aria-label={`Salin ${field.label}`}
            >
              <Copy size={10} />
            </button>
          </div>
          <div class="picker-bottom">
            <input
              type="color"
              class="color-chip"
              {value}
              onchange={(e) => handleUpdateGeneral(field.key, e.currentTarget.value)}
              aria-label={field.label}
            />
            <input
              type="text"
              class="settings-input hex-box mono-nums"
              {value}
              maxlength="7"
              onchange={(e) => handleUpdateGeneral(field.key, e.currentTarget.value)}
              aria-label={`Hex ${field.label}`}
            />
          </div>
        </div>
      {/each}
    </div>
  </SettingsSection>

  <!-- Bagian 4: Efek Latar Kanvas Chart Khusus (Solid / Gradien) -->
  <SettingsSection
    settingId="appearance.canvas-background"
    title={$tr('Efek Latar Kanvas Chart (Solid / Gradien)', 'Efek Latar Kanvas Chart (Solid / Gradien)', 'Custom Canvas Background (Solid / Gradient)')}
    subtitle={$tr(
      'Opsional: timpa khusus latar kanvas chart nganggo werna solid utawa gradien mendhuwur-mengisor.',
      'Ikuti tema kanvas, warna solid kustom, atau gradien vertikal tanpa mengubah tema utama.',
      'Follow chart theme, pick a solid override, or configure a vertical gradient.'
    )}
  >
    {#snippet headerActions()}
      <span class="settings-status-pill {isCustomBgActive ? 'is-info' : 'is-muted'}">
        {isCustomBgActive
          ? $tr('Override Urip', 'Override Aktif', 'Override Active')
          : $tr('Manut Tema', 'Ikuti Tema', 'Theme Default')}
      </span>
      <button
        type="button"
        class="settings-btn settings-btn-ghost"
        onclick={handleResetCustomBg}
        disabled={!isCustomBgActive}
      >
        <RotateCcw size={11} />
        <span>{$tr('Reset', 'Reset', 'Reset')}</span>
      </button>
    {/snippet}

    <SettingRow
      label={$tr('Mode Latar Kanvas', 'Mode Latar Kanvas', 'Canvas Backdrop Mode')}
      description={$tr(
        'Pilih antara bawaan tema, satu werna solid, utawa gradien vertikal.',
        'Pilih bawaan tema aktif, warna solid khusus, atau gradasi vertikal.',
        'Choose between active theme default, solid color, or vertical gradient.'
      )}
      stacked={true}
    >
      <div class="bg-mode-group" role="radiogroup" aria-label="Mode Latar Belakang Grafik">
        <button
          type="button"
          class="settings-chip {bgMode === 'theme' ? 'active' : ''}"
          role="radio"
          aria-checked={bgMode === 'theme'}
          onclick={() => handleSetBgMode('theme')}
        >
          <span>{$tr('Default Tema Chart', 'Bawaan Tema Chart', 'Chart Theme Default')}</span>
        </button>
        <button
          type="button"
          class="settings-chip {bgMode === 'solid' ? 'active' : ''}"
          role="radio"
          aria-checked={bgMode === 'solid'}
          onclick={() => handleSetBgMode('solid')}
        >
          <span>{$tr('Werna Solid Khusus', 'Warna Solid Khusus', 'Custom Solid Color')}</span>
        </button>
        <button
          type="button"
          class="settings-chip {bgMode === 'gradient' ? 'active' : ''}"
          role="radio"
          aria-checked={bgMode === 'gradient'}
          onclick={() => handleSetBgMode('gradient')}
        >
          <span>{$tr('Gradien Mendhuwur-Mengisor', 'Gradien Vertikal', 'Vertical Gradient')}</span>
        </button>
      </div>

      {#snippet footer()}
        {#if bgMode === 'solid'}
          <div class="studio-pickers-grid single-bg-grid">
            <div class="studio-picker-card">
              <div class="picker-top">
                <span class="picker-name">Warna Latar Solid</span>
                <span class="mono-nums hex-readout">{solidColorVal}</span>
              </div>
              <div class="picker-bottom">
                <input
                  type="color"
                  class="color-chip"
                  value={solidColorVal}
                  onchange={(e) => handleUpdateSolidColor(e.currentTarget.value)}
                  aria-label="Warna Latar Solid"
                />
                <input
                  type="text"
                  class="settings-input hex-box mono-nums"
                  value={solidColorVal}
                  maxlength="7"
                  onchange={(e) => {
                    const clean = sanitizeHex(e.currentTarget.value);
                    if (clean) handleUpdateSolidColor(clean);
                  }}
                />
              </div>
            </div>
          </div>
        {:else if bgMode === 'gradient'}
          <div class="gradient-config-wrap">
            <div class="gradient-preview-wrap">
              <span class="picker-name">Pratinjau Gradien Vertikal</span>
              <div
                class="gradient-live-strip"
                style="background: linear-gradient(180deg, {gradientTopVal}, {gradientBottomVal});"
              ></div>
            </div>
            <div class="studio-pickers-grid general-grid">
              <div class="studio-picker-card">
                <div class="picker-top">
                  <span class="picker-name">Warna Atas (Top)</span>
                  <span class="mono-nums hex-readout">{gradientTopVal}</span>
                </div>
                <div class="picker-bottom">
                  <input
                    type="color"
                    class="color-chip"
                    value={gradientTopVal}
                    onchange={(e) => handleUpdateGradientTop(e.currentTarget.value)}
                    aria-label="Warna Atas Gradien"
                  />
                  <input
                    type="text"
                    class="settings-input hex-box mono-nums"
                    value={gradientTopVal}
                    maxlength="7"
                    onchange={(e) => {
                      const clean = sanitizeHex(e.currentTarget.value);
                      if (clean) handleUpdateGradientTop(clean);
                    }}
                  />
                </div>
              </div>

              <div class="studio-picker-card">
                <div class="picker-top">
                  <span class="picker-name">Warna Bawah (Bottom)</span>
                  <span class="mono-nums hex-readout">{gradientBottomVal}</span>
                </div>
                <div class="picker-bottom">
                  <input
                    type="color"
                    class="color-chip"
                    value={gradientBottomVal}
                    onchange={(e) => handleUpdateGradientBottom(e.currentTarget.value)}
                    aria-label="Warna Bawah Gradien"
                  />
                  <input
                    type="text"
                    class="settings-input hex-box mono-nums"
                    value={gradientBottomVal}
                    maxlength="7"
                    onchange={(e) => {
                      const clean = sanitizeHex(e.currentTarget.value);
                      if (clean) handleUpdateGradientBottom(clean);
                    }}
                  />
                </div>
              </div>
            </div>
          </div>
        {/if}
      {/snippet}
    </SettingRow>
  </SettingsSection>

  <!-- Dialog 1: Impor / Tempel Palet -->
  {#if isPasteModalOpen}
    <div
      class="studio-modal-scrim"
      onclick={() => (isPasteModalOpen = false)}
      role="presentation"
    >
      <div
        class="studio-modal-card"
        role="dialog"
        aria-modal="true"
        aria-label="Impor atau Tempel Palet"
        tabindex="-1"
        onclick={(e) => e.stopPropagation()}
        onkeydown={(e) => e.key === 'Escape' && (isPasteModalOpen = false)}
      >
        <div class="modal-header">
          <div class="modal-title-row">
            <Clipboard size={15} />
            <span class="modal-title">Impor / Tempel Palet Tema</span>
          </div>
          <button
            type="button"
            class="settings-btn settings-btn-ghost btn-icon-close"
            onclick={() => (isPasteModalOpen = false)}
            aria-label="Tutup dialog"
          >
            <X size={14} />
          </button>
        </div>

        <p class="modal-desc">
          Tempelkan konfigurasi JSON atau format teks daftar warna (seperti salinan dari chartthemes.com):
        </p>

        <textarea
          class="settings-textarea paste-textarea mono-nums"
          bind:value={pasteInputText}
          placeholder={`Contoh teks:\nBearish body: #9B1D20\nBearish wick: #7F4F4F\nBullish body: #D4A5A5\nBackground color: #edede9\nText color: #4A0E0F`}
          rows="8"
        ></textarea>

        {#if pasteError}
          <div class="settings-banner is-error">{pasteError}</div>
        {/if}

        <div class="modal-footer">
          <button
            type="button"
            class="settings-btn settings-btn-ghost"
            onclick={() => (isPasteModalOpen = false)}
          >
            Batal
          </button>
          <button
            type="button"
            class="settings-btn settings-btn-primary"
            onclick={handleApplyPaste}
          >
            Terapkan Palet
          </button>
        </div>
      </div>
    </div>
  {/if}

  <!-- Dialog 2: Simpan Sebagai Tema Baru (Save As) -->
  {#if isSaveAsModalOpen}
    <div
      class="studio-modal-scrim"
      onclick={() => (isSaveAsModalOpen = false)}
      role="presentation"
    >
      <div
        class="studio-modal-card"
        role="dialog"
        aria-modal="true"
        aria-label="Simpan Sebagai Tema Baru"
        tabindex="-1"
        onclick={(e) => e.stopPropagation()}
        onkeydown={(e) => e.key === 'Escape' && (isSaveAsModalOpen = false)}
      >
        <div class="modal-header">
          <div class="modal-title-row">
            <Save size={15} />
            <span class="modal-title">Simpan Sebagai Tema Baru (Save As)</span>
          </div>
          <button
            type="button"
            class="settings-btn settings-btn-ghost btn-icon-close"
            onclick={() => (isSaveAsModalOpen = false)}
            aria-label="Tutup dialog"
          >
            <X size={14} />
          </button>
        </div>

        <p class="modal-desc">
          Simpan racikan warna saat ini ke koleksi tema pribadi Anda agar muncul di Galeri Preset.
        </p>

        <div class="modal-form-group">
          <label class="modal-label" for="saveAsThemeName">Nama Tema Baru</label>
          <input
            id="saveAsThemeName"
            type="text"
            class="settings-input modal-input"
            placeholder="Contoh: Cyberpunk Neon, Kopi Sore"
            bind:value={saveAsThemeName}
            onkeydown={(e) => e.key === 'Enter' && handleConfirmSaveAs()}
          />
        </div>

        <div class="modal-form-group">
          <span class="modal-label">Kategori Mode Warna</span>
          <div class="bg-mode-group" role="radiogroup" aria-label="Mode Tema">
            <button
              type="button"
              class="settings-chip {saveAsThemeMode === 'dark' ? 'active' : ''}"
              onclick={() => (saveAsThemeMode = 'dark')}
            >
              <Moon size={11} />
              <span>Mode Gelap (Dark)</span>
            </button>
            <button
              type="button"
              class="settings-chip {saveAsThemeMode === 'light' ? 'active' : ''}"
              onclick={() => (saveAsThemeMode = 'light')}
            >
              <Sun size={11} />
              <span>Mode Terang (Light)</span>
            </button>
          </div>
        </div>

        {#if saveAsError}
          <div class="settings-banner is-error">{saveAsError}</div>
        {/if}

        <div class="modal-footer">
          <button
            type="button"
            class="settings-btn settings-btn-ghost"
            onclick={() => (isSaveAsModalOpen = false)}
          >
            Batal
          </button>
          <button
            type="button"
            class="settings-btn settings-btn-primary"
            onclick={handleConfirmSaveAs}
          >
            Simpan Tema
          </button>
        </div>
      </div>
    </div>
  {/if}

  <!-- Dialog 3: Ubah Nama Tema Pengguna -->
  {#if isRenameModalOpen}
    <div
      class="studio-modal-scrim"
      onclick={() => (isRenameModalOpen = false)}
      role="presentation"
    >
      <div
        class="studio-modal-card"
        role="dialog"
        aria-modal="true"
        aria-label="Ubah Nama Tema"
        tabindex="-1"
        onclick={(e) => e.stopPropagation()}
        onkeydown={(e) => e.key === 'Escape' && (isRenameModalOpen = false)}
      >
        <div class="modal-header">
          <div class="modal-title-row">
            <Edit2 size={15} />
            <span class="modal-title">Ubah Nama Tema</span>
          </div>
          <button
            type="button"
            class="settings-btn settings-btn-ghost btn-icon-close"
            onclick={() => (isRenameModalOpen = false)}
            aria-label="Tutup dialog"
          >
            <X size={14} />
          </button>
        </div>

        <div class="modal-form-group">
          <label class="modal-label" for="studioRenameThemeName">Nama Baru</label>
          <input
            id="studioRenameThemeName"
            type="text"
            class="settings-input modal-input"
            bind:value={renameThemeName}
            onkeydown={(e) => e.key === 'Enter' && handleConfirmRename()}
          />
        </div>

        {#if renameError}
          <div class="settings-banner is-error">{renameError}</div>
        {/if}

        <div class="modal-footer">
          <button
            type="button"
            class="settings-btn settings-btn-ghost"
            onclick={() => (isRenameModalOpen = false)}
          >
            Batal
          </button>
          <button
            type="button"
            class="settings-btn settings-btn-primary"
            onclick={handleConfirmRename}
          >
            Simpan Perubahan
          </button>
        </div>
      </div>
    </div>
  {/if}
</div>

<style>
  .in-place-edit-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    padding: 10px 12px;
    background-color: color-mix(in srgb, var(--brand-primary) 12%, var(--bg-panel));
    border-radius: var(--radius-md);
    box-shadow: inset 2.5px 0 0 var(--brand-primary);
    font-size: 11.5px;
    color: var(--text-main);
  }

  .in-place-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .palette-io-bar {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    padding: 10px 12px;
    background-color: var(--bg-panel);
    border-radius: var(--radius-md);
  }

  .io-toast {
    margin-left: auto;
  }

  .studio-pickers-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
    gap: 6px;
    margin-top: 4px;
  }

  .general-grid {
    grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  }

  .single-bg-grid {
    max-width: 290px;
  }

  .studio-picker-card {
    display: flex;
    flex-direction: column;
    gap: 7px;
    padding: 10px 12px;
    background-color: var(--bg-panel);
    border-radius: var(--radius-md);
    transition: background-color 0.14s ease;
  }

  .studio-picker-card:hover {
    background-color: var(--bg-elevated);
  }

  .picker-top {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
  }

  .picker-name {
    font-size: 10.5px;
    font-weight: 600;
    color: var(--text-muted);
  }

  .hex-readout {
    font-size: 10.5px;
    font-weight: 700;
    color: var(--text-main);
  }

  .btn-mini-copy {
    background: transparent;
    border: none;
    color: var(--text-dim);
    cursor: pointer;
    padding: 3px;
    display: inline-flex;
    align-items: center;
    border-radius: 4px;
    transition: background-color 0.12s ease, color 0.12s ease;
  }

  .btn-mini-copy:hover {
    color: var(--text-main);
    background-color: var(--bg-hover);
  }

  .picker-bottom {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .color-chip {
    appearance: none;
    -webkit-appearance: none;
    width: 32px;
    height: 28px;
    border: none;
    background: transparent;
    cursor: pointer;
    border-radius: var(--radius-sm);
    padding: 0;
    flex-shrink: 0;
  }

  .color-chip::-webkit-color-swatch-wrapper {
    padding: 0;
  }

  .color-chip::-webkit-color-swatch {
    border: none;
    border-radius: var(--radius-sm);
    box-shadow: inset 0 0 0 1px rgba(128, 128, 128, 0.35);
  }

  .hex-box {
    flex: 1;
    font-weight: 600;
  }

  .bg-mode-group {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
  }

  .gradient-config-wrap {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .gradient-preview-wrap {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .gradient-live-strip {
    height: 30px;
    width: 100%;
    border-radius: var(--radius-md);
    box-shadow: inset 0 0 0 1px rgba(128, 128, 128, 0.25);
  }

  /* Dialog modal tonal ADR-0029 (tanpa backdrop-filter blur dan tanpa border keras) */
  .studio-modal-scrim {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.52);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 1000;
    padding: 20px;
  }

  .studio-modal-card {
    background-color: var(--bg-panel);
    border: none;
    border-radius: var(--radius-lg, 10px);
    width: 100%;
    max-width: 500px;
    padding: 18px 20px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    box-shadow: 0 24px 48px rgba(0, 0, 0, 0.48);
  }

  .modal-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }

  .modal-title-row {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    font-weight: 700;
    color: var(--text-main);
  }

  .btn-icon-close {
    padding: 4px;
  }

  .modal-desc {
    font-size: 11px;
    color: var(--text-muted);
    line-height: 1.45;
    margin: 0;
  }

  .modal-form-group {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .modal-label {
    font-size: 11px;
    font-weight: 600;
    color: var(--text-muted);
  }

  .modal-input {
    width: 100%;
    font-size: 12px;
    padding: 8px 10px;
  }

  .paste-textarea {
    width: 100%;
    font-family: var(--font-code, monospace);
    font-size: 11px;
    padding: 10px;
  }

  .modal-footer {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 4px;
  }
</style>
