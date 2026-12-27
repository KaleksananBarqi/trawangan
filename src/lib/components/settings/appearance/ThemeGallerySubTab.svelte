<script lang="ts">
  import {
    Check,
    RotateCcw,
    Sun,
    Moon,
    Palette,
    FileText,
    X,
    Monitor,
    Trash2,
    Edit2,
    Download,
    Link2,
    Unlink,
    BarChart2,
    Search,
    CheckCheck
  } from '@lucide/svelte';
  import { SettingsSection, SettingRow } from '../primitives';
  import ToggleSwitch from '../../common/ToggleSwitch.svelte';
  import {
    THEME_PRESETS,
    serializeCustomPaletteText,
    resolveThemeConfig,
    buildThemeConfigFromUserTheme,
    isBuiltInTheme
  } from '../../../constants/themes';
  import { transitionThemeState } from '../../../services/themeEngine';
  import { beginThemeColorEdit } from '../../../services/themeEditorController';
  import { tr } from '../../../i18n';
  import type {
    AppSettings,
    ColorModePreference,
    CustomThemeDefinition,
    CustomThemePalette
  } from '../../../types/market';

  interface Props {
    settings: AppSettings;
    onUpdateSettings: (newSettings: Partial<AppSettings>) => void;
    onEditThemeColors?: (payload: {
      editingUserThemeId: string | null;
      editingUserThemeName: string | null;
      palette: CustomThemePalette;
    }) => void;
  }

  let { settings, onUpdateSettings, onEditThemeColors }: Props = $props();

  const filterMode = $derived<'all' | 'dark' | 'light'>(
    settings.themeFilterMode || 'all'
  );
  let themeSearchQuery = $state('');
  let toastMessage = $state<string | null>(null);
  let toastTimer: ReturnType<typeof setTimeout> | null = null;

  // State pemisahan tema aplikasi vs kanvas chart (dual-theme decoupling)
  const syncChartWithAppTheme = $derived<boolean>(
    settings.syncChartWithAppTheme ?? true
  );
  const savedUserThemes = $derived<CustomThemeDefinition[]>(
    settings.savedUserThemes || []
  );
  let targetThemeSelection = $state<'app' | 'chart'>('app');

  // State dialog ubah nama preset pengguna langsung di galeri
  let isRenameModalOpen = $state(false);
  let renameTargetThemeId = $state<string | null>(null);
  let renameThemeName = $state('');
  let renameError = $state<string | null>(null);

  const allAvailablePresets = $derived.by(() => {
    const builtIns = Object.values(THEME_PRESETS);
    const customPresets = savedUserThemes.map((u) =>
      buildThemeConfigFromUserTheme(u)
    );
    return [...builtIns, ...customPresets];
  });

  const darkPresets = $derived(
    allAvailablePresets.filter((p) => p.mode === 'dark')
  );
  const lightPresets = $derived(
    allAvailablePresets.filter((p) => p.mode === 'light')
  );

  const filteredPresets = $derived.by(() => {
    const base =
      filterMode === 'dark'
        ? darkPresets
        : filterMode === 'light'
          ? lightPresets
          : allAvailablePresets;
    const q = themeSearchQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        (p.badge && p.badge.toLowerCase().includes(q)) ||
        p.id.toLowerCase().includes(q)
    );
  });

  const colorModePref = $derived<ColorModePreference>(
    settings.colorModePreference || 'system'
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

  function showToast(msg: string) {
    toastMessage = msg;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastMessage = null;
      toastTimer = null;
    }, 2600);
  }

  function getSystemIsDark(): boolean {
    if (typeof window !== 'undefined' && window.matchMedia) {
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
    return true;
  }

  function setFilterMode(mode: 'all' | 'dark' | 'light') {
    onUpdateSettings({ themeFilterMode: mode });
  }

  function handleSetColorMode(mode: ColorModePreference) {
    const patch = transitionThemeState(
      settings,
      { type: 'SET_COLOR_MODE', mode },
      { systemIsDark: getSystemIsDark() }
    );
    onUpdateSettings(patch);
  }

  function handleSetDarkPreset(presetId: string) {
    const patch = transitionThemeState(settings, {
      type: 'SET_MODE_PRESET_MEMORY',
      slot: 'appDark',
      presetId
    });
    onUpdateSettings(patch);
  }

  function handleSetLightPreset(presetId: string) {
    const patch = transitionThemeState(settings, {
      type: 'SET_MODE_PRESET_MEMORY',
      slot: 'appLight',
      presetId
    });
    onUpdateSettings(patch);
  }

  function handleSetDarkChartPreset(presetId: string) {
    const patch = transitionThemeState(settings, {
      type: 'SET_MODE_PRESET_MEMORY',
      slot: 'chartDark',
      presetId
    });
    onUpdateSettings(patch);
  }

  function handleSetLightChartPreset(presetId: string) {
    const patch = transitionThemeState(settings, {
      type: 'SET_MODE_PRESET_MEMORY',
      slot: 'chartLight',
      presetId
    });
    onUpdateSettings(patch);
  }

  function handleSelectChartPreset(preset: { id: string; mode: 'dark' | 'light' }) {
    const patch = transitionThemeState(
      settings,
      { type: 'SELECT_PRESET', target: 'chart', presetId: preset.id },
      { systemIsDark: getSystemIsDark() }
    );
    onUpdateSettings(patch);
  }

  function handleSelectAppPreset(preset: { id: string; mode: 'dark' | 'light' }) {
    const patch = transitionThemeState(
      settings,
      { type: 'SELECT_PRESET', target: 'app', presetId: preset.id },
      { systemIsDark: getSystemIsDark() }
    );
    onUpdateSettings(patch);
  }

  function handleSelectBothPreset(preset: { id: string; mode: 'dark' | 'light' }) {
    const patch = transitionThemeState(
      settings,
      { type: 'SELECT_PRESET', target: 'both', presetId: preset.id },
      { systemIsDark: getSystemIsDark() }
    );
    onUpdateSettings(patch);
  }

  function handleSelectAppThemeDropdown(selectedId: string) {
    const target = allAvailablePresets.find((p) => p.id === selectedId);
    handleSelectAppPreset({ id: selectedId, mode: target?.mode || 'dark' });
  }

  function handleSelectChartThemeDropdown(selectedId: string) {
    const target = allAvailablePresets.find((p) => p.id === selectedId);
    handleSelectChartPreset({ id: selectedId, mode: target?.mode || 'dark' });
  }

  function handleSelectPreset(preset: { id: string; mode: 'dark' | 'light' }) {
    if (syncChartWithAppTheme) {
      handleSelectBothPreset(preset);
    } else if (targetThemeSelection === 'app') {
      handleSelectAppPreset(preset);
    } else {
      handleSelectChartPreset(preset);
    }
  }

  function handleToggleSyncChart(checked: boolean) {
    const patch = transitionThemeState(settings, {
      type: 'SET_SYNC_WITH_APP',
      sync: checked
    });
    onUpdateSettings({
      ...patch,
      customPalette: undefined
    });
    if (checked) {
      targetThemeSelection = 'app';
    }
  }

  function handleStartEditThemeColors(preset: any, e?: MouseEvent) {
    e?.stopPropagation();
    const session = beginThemeColorEdit(preset, savedUserThemes);
    if (onEditThemeColors) {
      onEditThemeColors(session);
    } else {
      onUpdateSettings({ customPalette: session.palette });
    }
  }

  function handleOpenRename(themeId: string, currentName: string, e: MouseEvent) {
    e.stopPropagation();
    renameTargetThemeId = themeId;
    renameThemeName = currentName;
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
      isRenameModalOpen = false;
      renameTargetThemeId = null;
      renameThemeName = '';
      showToast(`Nama tema diperbarui menjadi "${cleanName}"!`);
    } catch (err: any) {
      renameError = err?.message || 'Gagal mengubah nama tema.';
    }
  }

  function handleDeleteUserTheme(themeId: string, themeName: string, e: MouseEvent) {
    e.stopPropagation();
    try {
      const patch = transitionThemeState(settings, {
        type: 'DELETE_USER_THEME',
        themeId
      });
      onUpdateSettings(patch);
      showToast(`Tema "${themeName}" berhasil dihapus.`);
    } catch (err: any) {
      showToast(`Gagal menghapus: ${err?.message || 'Error'}`);
    }
  }

  async function handleExportUserThemeText(themeId: string, themeName: string, e: MouseEvent) {
    e.stopPropagation();
    const userTheme = savedUserThemes.find((t) => t.id === themeId);
    if (!userTheme) return;
    try {
      await navigator.clipboard.writeText(
        serializeCustomPaletteText(userTheme.palette)
      );
      showToast(`Palet teks "${themeName}" disalin ke clipboard!`);
    } catch (_) {}
  }

  async function handleExportUserThemeJson(themeId: string, themeName: string, e: MouseEvent) {
    e.stopPropagation();
    const userTheme = savedUserThemes.find((t) => t.id === themeId);
    if (!userTheme) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(userTheme, null, 2));
      showToast(`Tema "${themeName}" disalin ke clipboard sebagai JSON!`);
    } catch (_) {}
  }
</script>

{#snippet themePresetOptions()}
  <optgroup label={$tr('Tema Peteng (Dark)', 'Tema Gelap (Dark)', 'Dark Themes')}>
    {#each darkPresets as p}
      <option value={p.id}>{p.name} {p.badge ? `(${p.badge})` : ''}</option>
    {/each}
  </optgroup>
  <optgroup label={$tr('Tema Padhang (Light)', 'Tema Terang (Light)', 'Light Themes')}>
    {#each lightPresets as p}
      <option value={p.id}>{p.name} {p.badge ? `(${p.badge})` : ''}</option>
    {/each}
  </optgroup>
{/snippet}

<div class="settings-page">
  <!-- Bagian 1: Pusat Kendali Mode Warna & Dual Theme Hub -->
  <SettingsSection
    title={$tr('Pusat Kendali Tema Aplikasi & Kanvas', 'Pusat Kendali Tema Aplikasi & Kanvas', 'App & Canvas Theme Hub')}
    subtitle={$tr(
      'Atur mode gelap/terang global serta pisahkan atau samakan tema antarmuka dengan kanvas grafik.',
      'Atur mode gelap/terang global serta samakan atau pisahkan tema antarmuka dengan kanvas grafik.',
      'Control global dark/light mode and sync or decouple the UI shell from the chart canvas.'
    )}
  >
    <SettingRow
      settingId="appearance.color-mode"
      label={$tr('Mode Werna (Sistem / Peteng / Padhang)', 'Mode Tampilan (Sistem / Gelap / Terang)', 'Color Mode (System / Dark / Light)')}
      description={$tr(
        'Pilih mode gelap, terang, utawa manut tema sistem operasi otomatis.',
        'Pilih mode gelap, terang, atau ikuti preferensi sistem operasi secara otomatis.',
        'Select dark mode, light mode, or follow your operating system theme.'
      )}
    >
      <div class="mode-chip-group" role="radiogroup" aria-label="Preferensi Mode Warna">
        <button
          type="button"
          class="settings-chip {colorModePref === 'system' ? 'active' : ''}"
          onclick={() => handleSetColorMode('system')}
          title={$tr('Manut tema OS otomatis', 'Ikuti tema sistem operasi secara otomatis', 'Follow operating system color scheme')}
        >
          <Monitor size={12} />
          <span>{$tr('Manut Sistem', 'Ikuti Sistem', 'System')}</span>
        </button>
        <button
          type="button"
          class="settings-chip {colorModePref === 'dark' ? 'active' : ''}"
          onclick={() => handleSetColorMode('dark')}
          title={$tr('Gawe Mode Peteng', 'Gunakan Mode Gelap', 'Use Dark Mode')}
        >
          <Moon size={12} />
          <span>{$tr('Mode Peteng', 'Mode Gelap', 'Dark Mode')}</span>
        </button>
        <button
          type="button"
          class="settings-chip {colorModePref === 'light' ? 'active' : ''}"
          onclick={() => handleSetColorMode('light')}
          title={$tr('Gawe Mode Padhang', 'Gunakan Mode Terang', 'Use Light Mode')}
        >
          <Sun size={12} />
          <span>{$tr('Mode Padhang', 'Mode Terang', 'Light Mode')}</span>
        </button>
      </div>
    </SettingRow>

    <SettingRow
      settingId="appearance.sync-canvas-theme"
      label={$tr('Sinkronisasi Tema Aplikasi & Kanvas', 'Sinkronisasi Tema Aplikasi & Kanvas', 'Sync App & Canvas Themes')}
      description={$tr(
        'Padakno tema menu aplikasi karo kanvas chart, utawa pisahno dewe-dewe.',
        'Samakan tema UI aplikasi dengan kanvas grafik, atau atur terpisah.',
        'Keep the UI shell and chart canvas themes synced, or decouple them independently.'
      )}
    >
      <div class="sync-control-wrap">
        <span class="settings-status-pill {syncChartWithAppTheme ? 'is-active' : 'is-info'}">
          {#if syncChartWithAppTheme}
            <Link2 size={11} />
            <span>{$tr('Tersinkron', 'Tersinkron', 'Synced')}</span>
          {:else}
            <Unlink size={11} />
            <span>{$tr('Terpisah', 'Terpisah', 'Decoupled')}</span>
          {/if}
        </span>
        <ToggleSwitch
          checked={syncChartWithAppTheme}
          ariaLabel="Sinkronkan Tema Chart dengan Aplikasi"
          onchange={handleToggleSyncChart}
        />
      </div>
    </SettingRow>

    <!-- 2 Kartu Domain: Tema Aplikasi vs Tema Kanvas Chart -->
    <div class="dual-domain-cards">
      <div
        class="domain-card {!syncChartWithAppTheme && targetThemeSelection === 'app' ? 'active-target' : ''}"
        onclick={() => {
          if (!syncChartWithAppTheme) targetThemeSelection = 'app';
        }}
        role="button"
        tabindex="0"
        onkeydown={(e) => {
          if (!syncChartWithAppTheme && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            targetThemeSelection = 'app';
          }
        }}
      >
        <div class="domain-card-top">
          <div class="domain-title-wrap">
            <Monitor size={15} class="domain-icon" />
            <div>
              <div class="domain-title">{$tr('Tema Aplikasi (Menu & Panel UI)', 'Tema Aplikasi (Menu & Panel UI)', 'App Shell Theme (Menus & Panels)')}</div>
              <div class="domain-subtitle">Header, Watchlist, Sidebar, Dialog & Pine IDE</div>
            </div>
          </div>
          {#if !syncChartWithAppTheme}
            <span class="target-focus-badge {targetThemeSelection === 'app' ? 'active' : ''}">
              {targetThemeSelection === 'app'
                ? $tr('Lagi Dioprek', 'Sedang Diatur', 'Editing')
                : $tr('Klik gawe Ngatur', 'Klik untuk Atur', 'Click to Edit')}
            </span>
          {/if}
        </div>

        <div
          class="domain-selector-row"
          role="presentation"
          onclick={(e) => e.stopPropagation()}
        >
          <div class="domain-mini-swatches">
            <span
              class="mini-dot"
              style="background: {activeAppPresetConfig.tokens.bgDarkest};"
              title="Latar UI"
            ></span>
            <span
              class="mini-dot"
              style="background: {activeAppPresetConfig.tokens.brandPrimary};"
              title="Aksen UI"
            ></span>
          </div>
          <select
            class="settings-select domain-select"
            value={settings.themePreset || 'signature'}
            onchange={(e) => handleSelectAppThemeDropdown(e.currentTarget.value)}
            aria-label="Pilih Tema Aplikasi"
          >
            {@render themePresetOptions()}
          </select>
        </div>
      </div>

      <div
        class="domain-card {!syncChartWithAppTheme && targetThemeSelection === 'chart' ? 'active-target' : ''}"
        onclick={() => {
          if (!syncChartWithAppTheme) targetThemeSelection = 'chart';
        }}
        role="button"
        tabindex="0"
        onkeydown={(e) => {
          if (!syncChartWithAppTheme && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            targetThemeSelection = 'chart';
          }
        }}
      >
        <div class="domain-card-top">
          <div class="domain-title-wrap">
            <BarChart2 size={15} class="domain-icon" />
            <div>
              <div class="domain-title">{$tr('Tema Kanvas Chart (Grafik & Candle)', 'Tema Kanvas Chart (Grafik & Lilin)', 'Chart Canvas Theme (Candles & Grid)')}</div>
              <div class="domain-subtitle">
                {$tr('Latar chart, candlestick bull/bear, grid & crosshair', 'Latar grafik, candlestick bull/bear, grid & crosshair', 'Chart background, bull/bear candles, grid & crosshair')}
              </div>
            </div>
          </div>
          {#if syncChartWithAppTheme}
            <button
              type="button"
              class="settings-btn btn-unlink-quick"
              onclick={(e) => {
                e.stopPropagation();
                handleToggleSyncChart(false);
                targetThemeSelection = 'chart';
              }}
              title={$tr('Pisahno tema chart ben isok bedo karo aplikasi', 'Pisahkan tema chart agar bisa berbeda dari tema aplikasi', 'Decouple chart theme from app theme')}
            >
              <Unlink size={11} />
              <span>{$tr('Pisahno', 'Bedakan', 'Decouple')}</span>
            </button>
          {:else}
            <span class="target-focus-badge {targetThemeSelection === 'chart' ? 'active' : ''}">
              {targetThemeSelection === 'chart'
                ? $tr('Lagi Dioprek', 'Sedang Diatur', 'Editing')
                : $tr('Klik gawe Ngatur', 'Klik untuk Atur', 'Click to Edit')}
            </span>
          {/if}
        </div>

        <div
          class="domain-selector-row"
          role="presentation"
          onclick={(e) => e.stopPropagation()}
        >
          <div class="domain-mini-swatches">
            <span
              class="mini-dot"
              style="background: {activeChartPresetConfig.chart.background};"
              title="Latar Chart"
            ></span>
            <span
              class="mini-dot"
              style="background: {activeChartPresetConfig.chart.upColor};"
              title="Bullish Candle"
            ></span>
            <span
              class="mini-dot"
              style="background: {activeChartPresetConfig.chart.downColor};"
              title="Bearish Candle"
            ></span>
          </div>
          {#if syncChartWithAppTheme}
            <div class="synced-chart-readout">
              <Link2 size={12} />
              <span>{$tr('Manut Tema Aplikasi', 'Mengikuti Tema Aplikasi', 'Following App Theme')} ({activeAppPresetConfig.name})</span>
            </div>
          {:else}
            <select
              class="settings-select domain-select"
              value={settings.chartThemePreset || 'signature'}
              onchange={(e) => handleSelectChartThemeDropdown(e.currentTarget.value)}
              aria-label="Pilih Tema Kanvas Chart"
            >
              {@render themePresetOptions()}
            </select>
          {/if}
        </div>
      </div>
    </div>

    <p class="watermark-location-hint">
      {$tr(
        'Catetan: pengaturan Watermark Simbol Besar saiki dipusatno nang tab Chart & Kanvas.',
        'Catatan: toggle Watermark Simbol Besar kini dipusatkan di tab Chart & Kanvas.',
        'Note: the Large Symbol Watermark toggle now lives in the Chart & Canvas tab.'
      )}
    </p>
  </SettingsSection>

  <!-- Bagian 2: Memori Tema Favorit Gelap & Terang (Collapsible) -->
  <SettingsSection
    settingId="appearance.preferred-themes"
    title={$tr('Tema Favorit Mode Peteng & Padhang', 'Tema Favorit Mode Gelap & Terang', 'Preferred Dark & Light Presets')}
    subtitle={$tr(
      'Simpen pasangan preset otomatis pas pindah antara mode peteng lan padhang.',
      'Simpan preset favorit untuk aplikasi dan kanvas saat berpindah gelap/terang.',
      'Store separate default presets for app and canvas when toggling dark or light mode.'
    )}
    collapsible={true}
    defaultOpen={false}
  >
    <SettingRow
      label={$tr('Tema Aplikasi Favorit (Mode Peteng)', 'Tema Aplikasi Favorit (Mode Gelap)', 'Preferred App Theme (Dark Mode)')}
      description={$tr(
        'Otomatis digawe pas Mode Peteng urip.',
        'Otomatis dipakai untuk menu & panel UI saat Mode Gelap aktif.',
        'Automatically applied to UI shell when Dark Mode is active.'
      )}
    >
      <select
        class="settings-select preferred-select"
        value={settings.activeDarkPreset || 'signature'}
        onchange={(e) => handleSetDarkPreset(e.currentTarget.value)}
        aria-label="Tema Aplikasi Favorit Mode Gelap"
      >
        {#each darkPresets as p}
          <option value={p.id}>{p.name}</option>
        {/each}
      </select>
    </SettingRow>

    <SettingRow
      label={$tr('Tema Aplikasi Favorit (Mode Padhang)', 'Tema Aplikasi Favorit (Mode Terang)', 'Preferred App Theme (Light Mode)')}
      description={$tr(
        'Otomatis digawe pas Mode Padhang urip.',
        'Otomatis dipakai untuk menu & panel UI saat Mode Terang aktif.',
        'Automatically applied to UI shell when Light Mode is active.'
      )}
    >
      <select
        class="settings-select preferred-select"
        value={settings.activeLightPreset || 'red_folder'}
        onchange={(e) => handleSetLightPreset(e.currentTarget.value)}
        aria-label="Tema Aplikasi Favorit Mode Terang"
      >
        {#each lightPresets as p}
          <option value={p.id}>{p.name}</option>
        {/each}
      </select>
    </SettingRow>

    {#if !syncChartWithAppTheme}
      <SettingRow
        label={$tr('Tema Kanvas Favorit (Mode Peteng)', 'Tema Kanvas Favorit (Mode Gelap)', 'Preferred Canvas Theme (Dark Mode)')}
        description={$tr(
          'Simpenan tema kanvas chart pas Mode Peteng urip.',
          'Memori tema kanvas chart saat Mode Gelap aktif (terpisah).',
          'Remembered chart canvas theme in Dark Mode.'
        )}
      >
        <select
          class="settings-select preferred-select"
          value={settings.activeDarkChartPreset || settings.chartThemePreset || 'signature'}
          onchange={(e) => handleSetDarkChartPreset(e.currentTarget.value)}
          aria-label="Tema Kanvas Favorit Mode Gelap"
        >
          {@render themePresetOptions()}
        </select>
      </SettingRow>

      <SettingRow
        label={$tr('Tema Kanvas Favorit (Mode Padhang)', 'Tema Kanvas Favorit (Mode Terang)', 'Preferred Canvas Theme (Light Mode)')}
        description={$tr(
          'Simpenan tema kanvas chart pas Mode Padhang urip.',
          'Memori tema kanvas chart saat Mode Terang aktif (terpisah).',
          'Remembered chart canvas theme in Light Mode.'
        )}
      >
        <select
          class="settings-select preferred-select"
          value={settings.activeLightChartPreset || 'red_folder'}
          onchange={(e) => handleSetLightChartPreset(e.currentTarget.value)}
          aria-label="Tema Kanvas Favorit Mode Terang"
        >
          {@render themePresetOptions()}
        </select>
      </SettingRow>
    {/if}
  </SettingsSection>

  <!-- Bagian 3: Galeri 37 Preset Tema & Candlestick -->
  <SettingsSection
    settingId="appearance.preset-gallery"
    title={$tr('Galeri Preset Tema & Candlestick', 'Galeri Preset Tema & Candlestick', 'Theme & Candlestick Preset Gallery')}
    subtitle={syncChartWithAppTheme
      ? $tr(
          'Klik kartu tema gawe masang barengan nang Aplikasi & Kanvas Chart.',
          'Klik kartu tema di bawah untuk menerapkan sekaligus ke Aplikasi & Kanvas Chart.',
          'Click any theme card below to apply it to both the App Shell & Chart Canvas.'
        )
      : $tr(
          'Mode pisah aktif: klik kartu gawe masang nang target aktif, utawa klik tombol langsung nang kartune.',
          'Mode terpisah aktif: klik kartu untuk menerapkan ke target aktif, atau gunakan tombol langsung pada kartu.',
          'Decoupled mode active: click a card to apply to the selected target, or use the direct buttons on each card.'
        )}
    badge={`${allAvailablePresets.length} preset`}
  >
    {#snippet headerActions()}
      {#if toastMessage}
        <span class="settings-status-pill is-active toast-pill">
          <CheckCheck size={11} />
          <span>{toastMessage}</span>
        </span>
      {/if}
    {/snippet}

    <div class="presets-toolbar">
      <div class="preset-search-box">
        <Search size={12} class="preset-search-icon" />
        <input
          type="text"
          class="preset-search-input"
          placeholder={$tr('Golek jeneng tema Jawa utawa karakter...', 'Cari nama tema Jawa atau karakter...', 'Search theme name or mood...')}
          bind:value={themeSearchQuery}
          aria-label="Cari Preset Tema"
        />
        {#if themeSearchQuery.trim()}
          <button
            type="button"
            class="preset-search-clear"
            onclick={() => (themeSearchQuery = '')}
            title={$tr('Busek golekane', 'Hapus kata kunci pencarian', 'Clear search')}
            aria-label="Hapus kata kunci pencarian"
          >
            <X size={11} />
          </button>
        {/if}
      </div>

      <div class="mode-chip-group" role="radiogroup" aria-label="Filter Mode Tema">
        <button
          type="button"
          class="settings-chip {filterMode === 'all' ? 'active' : ''}"
          onclick={() => setFilterMode('all')}
        >
          <span>{$tr('Kabeh', 'Semua', 'All')} ({allAvailablePresets.length})</span>
        </button>
        <button
          type="button"
          class="settings-chip {filterMode === 'dark' ? 'active' : ''}"
          onclick={() => setFilterMode('dark')}
        >
          <Moon size={11} />
          <span>{$tr('Peteng', 'Gelap', 'Dark')} ({darkPresets.length})</span>
        </button>
        <button
          type="button"
          class="settings-chip {filterMode === 'light' ? 'active' : ''}"
          onclick={() => setFilterMode('light')}
        >
          <Sun size={11} />
          <span>{$tr('Padhang', 'Terang', 'Light')} ({lightPresets.length})</span>
        </button>
      </div>
    </div>

    {#if filteredPresets.length === 0}
      <div class="presets-empty-state">
        <p>
          {$tr(
            `Gak nemu tema sing cocok karo "${themeSearchQuery}".`,
            `Tidak ada preset tema yang cocok dengan pencarian "${themeSearchQuery}".`,
            `No theme presets matched "${themeSearchQuery}".`
          )}
        </p>
        <button
          type="button"
          class="settings-btn"
          onclick={() => {
            themeSearchQuery = '';
            setFilterMode('all');
          }}
        >
          <RotateCcw size={11} />
          <span>{$tr('Ketokno Kabeh Tema', 'Tampilkan Semua Tema', 'Show All Themes')}</span>
        </button>
      </div>
    {:else}
      <div class="theme-presets-grid">
        {#each filteredPresets as preset (preset.id)}
          {@const isSelectedApp = (settings.themePreset || 'signature') === preset.id}
          {@const isSelectedChart = syncChartWithAppTheme
            ? isSelectedApp
            : (settings.chartThemePreset || 'signature') === preset.id}
          {@const isSelected = syncChartWithAppTheme
            ? isSelectedApp
            : isSelectedApp || isSelectedChart}
          {@const isCustom = !isBuiltInTheme(preset.id)}
          <div
            class="theme-card {isSelected ? 'selected' : ''}"
            onclick={() => handleSelectPreset(preset)}
            role="button"
            tabindex="0"
            onkeydown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleSelectPreset(preset);
              }
            }}
          >
            <div class="theme-card-header">
              <span class="theme-name">{preset.name}</span>
              <div class="card-badges">
                {#if isCustom}
                  <span class="mode-pill custom">CUSTOM</span>
                {/if}
                {#if preset.mode === 'light'}
                  <span class="mode-pill light"><Sun size={9} /> LIGHT</span>
                {:else}
                  <span class="mode-pill dark"><Moon size={9} /> DARK</span>
                {/if}
              </div>
            </div>

            <p class="theme-desc">{preset.description}</p>

            <div class="theme-swatches">
              <div class="swatch-item" title="Latar Kanvas ({preset.tokens.bgDarkest})">
                <span
                  class="swatch-color"
                  style="background-color: {preset.tokens.bgDarkest};"
                ></span>
                <span class="swatch-label">{$tr('Latar', 'Latar', 'Bg')}</span>
              </div>
              <div class="swatch-item" title="Candlestick Bull ({preset.chart.upColor})">
                <span
                  class="swatch-color"
                  style="background-color: {preset.chart.upColor};"
                ></span>
                <span class="swatch-label">Bull</span>
              </div>
              <div class="swatch-item" title="Candlestick Bear ({preset.chart.downColor})">
                <span
                  class="swatch-color"
                  style="background-color: {preset.chart.downColor};"
                ></span>
                <span class="swatch-label">Bear</span>
              </div>
              <div class="swatch-item" title="Aksen Brand ({preset.tokens.brandPrimary})">
                <span
                  class="swatch-color"
                  style="background-color: {preset.tokens.brandPrimary};"
                ></span>
                <span class="swatch-label">{$tr('Aksen', 'Aksen', 'Accent')}</span>
              </div>
            </div>

            <div
              class="theme-card-footer"
              role="presentation"
              onclick={(e) => e.stopPropagation()}
            >
              {#if syncChartWithAppTheme}
                <div class="theme-status">
                  {#if isSelectedApp}
                    <span class="status-active">
                      <Check size={12} />
                      <span>{$tr('Urip', 'Aktif', 'Active')}</span>
                    </span>
                  {:else}
                    <button
                      type="button"
                      class="btn-apply-direct"
                      onclick={() => handleSelectBothPreset(preset)}
                    >
                      {$tr('Gawe Tema Iki', 'Pakai', 'Apply')}
                    </button>
                  {/if}
                </div>
              {:else}
                <div class="decoupled-card-buttons">
                  <button
                    type="button"
                    class="btn-domain-apply {isSelectedApp ? 'active' : ''}"
                    onclick={() => handleSelectAppPreset(preset)}
                    title={$tr('Pasang tema iki nang Aplikasi', 'Terapkan tema ini ke antarmuka Aplikasi', 'Apply to App Shell')}
                  >
                    {#if isSelectedApp}
                      <Check size={10} />
                    {/if}
                    <span>{$tr('Aplikasi', 'Aplikasi', 'App')}</span>
                  </button>
                  <button
                    type="button"
                    class="btn-domain-apply {isSelectedChart ? 'active' : ''}"
                    onclick={() => handleSelectChartPreset(preset)}
                    title={$tr('Pasang tema iki nang Kanvas Chart', 'Terapkan tema ini ke Kanvas Chart', 'Apply to Chart Canvas')}
                  >
                    {#if isSelectedChart}
                      <Check size={10} />
                    {/if}
                    <span>Chart</span>
                  </button>
                </div>
              {/if}

              <div class="custom-card-actions">
                <button
                  type="button"
                  class="btn-card-action"
                  title={$tr('Oprek werna tema nang Studio Palet', 'Edit warna tema di Studio Palet', 'Edit theme colors in Palette Studio')}
                  onclick={(e) => handleStartEditThemeColors(preset, e)}
                >
                  <Palette size={11} />
                </button>
                {#if isCustom}
                  <button
                    type="button"
                    class="btn-card-action"
                    title={$tr('Ganti jeneng tema', 'Ubah nama tema', 'Rename theme')}
                    onclick={(e) => handleOpenRename(preset.id, preset.name, e)}
                  >
                    <Edit2 size={11} />
                  </button>
                  <button
                    type="button"
                    class="btn-card-action"
                    title={$tr('Salin palet teks Hex', 'Ekspor palet sebagai teks Hex', 'Copy Hex palette')}
                    onclick={(e) => handleExportUserThemeText(preset.id, preset.name, e)}
                  >
                    <FileText size={11} />
                  </button>
                  <button
                    type="button"
                    class="btn-card-action"
                    title={$tr('Salin tema JSON', 'Ekspor tema sebagai JSON', 'Copy theme JSON')}
                    onclick={(e) => handleExportUserThemeJson(preset.id, preset.name, e)}
                  >
                    <Download size={11} />
                  </button>
                  <button
                    type="button"
                    class="btn-card-action btn-card-delete"
                    title={$tr('Busek tema', 'Hapus tema', 'Delete theme')}
                    onclick={(e) => handleDeleteUserTheme(preset.id, preset.name, e)}
                  >
                    <Trash2 size={11} />
                  </button>
                {/if}
              </div>
            </div>
          </div>
        {/each}
      </div>
    {/if}
  </SettingsSection>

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
            <span class="modal-title">{$tr('Ganti Jeneng Tema', 'Ubah Nama Tema', 'Rename Theme')}</span>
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
          <label class="modal-label" for="galleryRenameThemeName">
            {$tr('Jeneng Anyar', 'Nama Baru', 'New Name')}
          </label>
          <input
            id="galleryRenameThemeName"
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
            {$tr('Batal', 'Batal', 'Cancel')}
          </button>
          <button
            type="button"
            class="settings-btn settings-btn-primary"
            onclick={handleConfirmRename}
          >
            {$tr('Simpen Owahe', 'Simpan Perubahan', 'Save Changes')}
          </button>
        </div>
      </div>
    </div>
  {/if}
</div>

<style>
  .mode-chip-group {
    display: inline-flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 3px;
    background-color: var(--bg-container);
    border-radius: var(--radius-md);
    padding: 3px;
  }

  .sync-control-wrap {
    display: inline-flex;
    align-items: center;
    gap: 10px;
  }

  .dual-domain-cards {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
    gap: 8px;
    margin-top: 4px;
  }

  .domain-card {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px 14px;
    background-color: var(--bg-panel);
    border: none;
    border-radius: var(--radius-md);
    cursor: pointer;
    transition: background-color 0.14s ease, box-shadow 0.14s ease;
  }

  .domain-card:hover {
    background-color: var(--bg-elevated);
  }

  .domain-card.active-target {
    background-color: var(--bg-elevated);
    box-shadow: inset 0 0 0 1.5px var(--brand-primary);
  }

  .domain-card-top {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
  }

  .domain-title-wrap {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    min-width: 0;
  }

  .domain-title-wrap :global(.domain-icon) {
    color: var(--brand-primary);
    margin-top: 2px;
    flex-shrink: 0;
  }

  .domain-title {
    font-size: 12px;
    font-weight: 700;
    color: var(--text-main);
  }

  .domain-subtitle {
    font-size: 10.5px;
    color: var(--text-muted);
    margin-top: 1px;
  }

  .target-focus-badge {
    font-size: 9.5px;
    font-weight: 700;
    padding: 2px 7px;
    border-radius: 999px;
    background-color: var(--bg-container);
    color: var(--text-muted);
    white-space: nowrap;
  }

  .target-focus-badge.active {
    background-color: color-mix(in srgb, var(--brand-primary) 16%, transparent);
    color: var(--brand-primary);
  }

  .btn-unlink-quick {
    padding: 4px 8px;
    font-size: 10px;
  }

  .domain-selector-row {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: auto;
  }

  .domain-mini-swatches {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 5px 7px;
    background-color: var(--bg-darkest);
    border-radius: var(--radius-sm);
    flex-shrink: 0;
  }

  .mini-dot {
    width: 11px;
    height: 11px;
    border-radius: 3px;
    box-shadow: inset 0 0 0 1px rgba(128, 128, 128, 0.35);
    display: inline-block;
  }

  .domain-select {
    flex: 1;
    font-weight: 600;
  }

  .synced-chart-readout {
    flex: 1;
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 11px;
    font-weight: 600;
    color: var(--text-muted);
    background-color: var(--bg-container);
    padding: 6px 10px;
    border-radius: var(--radius-sm);
    min-width: 0;
  }

  .watermark-location-hint {
    margin: 4px 2px 0;
    font-size: 10.5px;
    color: var(--text-dim);
  }

  .preferred-select {
    min-width: 210px;
  }

  .toast-pill {
    font-size: 10px;
  }

  .presets-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    margin-bottom: 6px;
  }

  .preset-search-box {
    position: relative;
    display: flex;
    align-items: center;
    flex: 1;
    min-width: 200px;
    max-width: 320px;
    background-color: var(--bg-panel);
    border-radius: var(--radius-sm);
    padding: 0 9px;
    height: 30px;
    transition: background-color 0.14s ease, box-shadow 0.14s ease;
  }

  .preset-search-box:focus-within {
    background-color: var(--bg-elevated);
    box-shadow: 0 0 0 2px var(--border-focus);
  }

  .preset-search-box :global(.preset-search-icon) {
    color: var(--text-dim);
    flex-shrink: 0;
    margin-right: 6px;
  }

  .preset-search-input {
    flex: 1;
    min-width: 0;
    background: transparent;
    border: none;
    color: var(--text-main);
    font-size: 11px;
    outline: none;
  }

  .preset-search-input::placeholder {
    color: var(--text-dim);
  }

  .preset-search-clear {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: transparent;
    border: none;
    color: var(--text-muted);
    cursor: pointer;
    padding: 2px;
    border-radius: 4px;
  }

  .preset-search-clear:hover {
    color: var(--text-main);
    background-color: var(--bg-hover);
  }

  .presets-empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    padding: 28px 16px;
    background-color: var(--bg-panel);
    border-radius: var(--radius-md);
    text-align: center;
    font-size: 11.5px;
    color: var(--text-muted);
  }

  .presets-empty-state p {
    margin: 0;
  }

  .theme-presets-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(225px, 1fr));
    gap: 8px;
  }

  .theme-card {
    display: flex;
    flex-direction: column;
    gap: 8px;
    background-color: var(--bg-panel);
    border: none;
    border-radius: var(--radius-md);
    padding: 12px;
    cursor: pointer;
    text-align: left;
    transition: background-color 0.14s ease, box-shadow 0.14s ease;
  }

  .theme-card:hover {
    background-color: var(--bg-elevated);
  }

  .theme-card.selected {
    background-color: var(--bg-elevated);
    box-shadow: inset 0 0 0 1.5px var(--brand-primary);
  }

  .theme-card-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 6px;
  }

  .theme-name {
    font-size: 12px;
    font-weight: 700;
    color: var(--text-main);
  }

  .card-badges {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
  }

  .mode-pill {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    font-size: 8.5px;
    font-weight: 700;
    padding: 2px 6px;
    border-radius: 999px;
  }

  .mode-pill.light {
    background-color: color-mix(in srgb, var(--status-warn) 16%, transparent);
    color: color-mix(in srgb, var(--status-warn) 82%, var(--text-main));
  }

  .mode-pill.dark {
    background-color: color-mix(in srgb, var(--brand-cyan) 14%, transparent);
    color: color-mix(in srgb, var(--brand-cyan) 82%, var(--text-main));
  }

  .mode-pill.custom {
    background-color: color-mix(in srgb, var(--brand-primary) 16%, transparent);
    color: var(--brand-primary);
  }

  .theme-desc {
    font-size: 10.5px;
    color: var(--text-muted);
    line-height: 1.38;
    min-height: 28px;
    margin: 0;
  }

  .theme-swatches {
    display: flex;
    gap: 10px;
    padding: 6px 8px;
    background-color: var(--bg-darkest);
    border-radius: var(--radius-sm);
  }

  .swatch-item {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 3px;
  }

  .swatch-color {
    width: 20px;
    height: 12px;
    border-radius: 3px;
    box-shadow: inset 0 0 0 1px rgba(128, 128, 128, 0.35);
    display: inline-block;
  }

  .swatch-label {
    font-size: 8px;
    color: var(--text-dim);
    text-transform: uppercase;
    font-weight: 600;
  }

  .theme-card-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    margin-top: auto;
    padding-top: 4px;
    width: 100%;
  }

  .theme-status {
    font-size: 10.5px;
    font-weight: 600;
  }

  .status-active {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--brand-primary);
  }

  .btn-apply-direct {
    background-color: var(--bg-container);
    border: none;
    color: var(--text-main);
    font-size: 10px;
    font-weight: 600;
    padding: 4px 9px;
    border-radius: var(--radius-sm);
    cursor: pointer;
    transition: background-color 0.14s ease, color 0.14s ease;
  }

  .btn-apply-direct:hover {
    background-color: color-mix(in srgb, var(--brand-primary) 16%, var(--bg-container));
    color: var(--brand-primary);
  }

  .decoupled-card-buttons {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-wrap: wrap;
  }

  .btn-domain-apply {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    font-size: 9.5px;
    font-weight: 600;
    padding: 4px 8px;
    border-radius: var(--radius-sm);
    background-color: var(--bg-container);
    border: none;
    color: var(--text-muted);
    cursor: pointer;
    transition: background-color 0.14s ease, color 0.14s ease;
  }

  .btn-domain-apply:hover {
    color: var(--text-main);
    background-color: var(--bg-hover);
  }

  .btn-domain-apply.active {
    background-color: color-mix(in srgb, var(--brand-primary) 16%, var(--bg-container));
    color: var(--brand-primary);
    font-weight: 700;
  }

  .custom-card-actions {
    display: flex;
    align-items: center;
    gap: 3px;
    margin-left: auto;
  }

  .btn-card-action {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background-color: var(--bg-container);
    border: none;
    color: var(--text-muted);
    border-radius: var(--radius-sm);
    width: 24px;
    height: 24px;
    padding: 0;
    cursor: pointer;
    transition: background-color 0.12s ease, color 0.12s ease;
  }

  .btn-card-action:hover {
    color: var(--text-main);
    background-color: var(--bg-hover);
  }

  .btn-card-action.btn-card-delete:hover {
    color: var(--status-danger, #ff4466);
    background-color: color-mix(in srgb, var(--status-danger, #ff4466) 14%, var(--bg-container));
  }

  /* Dialog ubah nama (tanpa backdrop blur dan tanpa border keras, selaras ADR-0029) */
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
    max-width: 440px;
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

  .modal-footer {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 4px;
  }
</style>
