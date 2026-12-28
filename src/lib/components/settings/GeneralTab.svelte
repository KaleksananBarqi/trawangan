<script lang="ts">
  import { Globe, Play } from '@lucide/svelte';
  import { t, tr, SUPPORTED_LANGUAGES } from '../../i18n';
  import type { AppSettings } from '../../types/market';
  import {
    SUPPORTED_WORLD_CITIES,
    DEFAULT_WORLD_CLOCK_CITIES,
    getTimezoneCatalog,
    getTimezoneMeta
  } from '../../services/worldClockService';
  import ToggleSwitch from '../common/ToggleSwitch.svelte';
  import { SettingsSection, SettingRow } from './primitives';
  import './primitives/settings-shared.css';

  interface Props {
    settings: AppSettings;
    onUpdateSettings: (newSettings: Partial<AppSettings>) => void;
    onNavigateTab?: (tab: string) => void;
    onReplayTutorial?: () => void;
  }

  let { settings, onUpdateSettings, onReplayTutorial }: Props = $props();

  // Pastikan timezone aktif selalu muncul di katalog meski tidak ada di daftar bawaan.
  const timezoneOptions = $derived.by(() => {
    const now = new Date();
    const list = getTimezoneCatalog(now);
    const activeTz = settings.timezone;
    if (activeTz && !list.some((item) => item.timezone === activeTz)) {
      return [getTimezoneMeta(activeTz, now), ...list];
    }
    return list;
  });

  function handleToggleCity(tz: string) {
    const current = settings.worldClockCities ?? DEFAULT_WORLD_CLOCK_CITIES;
    let next: string[];
    if (current.includes(tz)) {
      // Minimal satu kota harus tetap aktif di StatusBar.
      if (current.length <= 1) return;
      next = current.filter((c) => c !== tz);
    } else {
      next = [...current, tz];
    }
    onUpdateSettings({ worldClockCities: next });
  }
</script>

<div class="settings-page">
  <SettingsSection
    title={$tr('Bahasa & Orientasi', 'Bahasa & Orientasi', 'Language & Onboarding')}
    subtitle={$tr(
      'Setel basa antarmuka terminal lan putar ulang panduan awal yen dibutuhno.',
      'Atur bahasa antarmuka terminal dan putar ulang panduan fitur utama kapan saja.',
      'Configure terminal language and replay the interactive onboarding tour anytime.'
    )}
  >
    <SettingRow
      settingId="general.language"
      label={$t('settings.langLabel')}
      description={$t('settings.langDesc')}
    >
      <div class="chip-group">
        {#each SUPPORTED_LANGUAGES as lang (lang.code)}
          {@const isActiveLang = (settings.language ?? 'jv') === lang.code}
          <button
            type="button"
            class="settings-chip {isActiveLang ? 'active' : ''}"
            onclick={() => onUpdateSettings({ language: lang.code })}
          >
            <Globe size={11} />
            <span>{lang.badge} · {lang.label}</span>
          </button>
        {/each}
      </div>
    </SettingRow>

    {#if onReplayTutorial}
      <SettingRow
        settingId="general.replay-tutorial"
        label={$t('settings.replayTutorialLabel')}
        description={$t('settings.replayTutorialDesc')}
      >
        <button
          type="button"
          class="settings-btn settings-btn-primary"
          onclick={() => onReplayTutorial?.()}
        >
          <Play size={12} />
          <span>{$t('settings.replayTutorialBtn')}</span>
        </button>
      </SettingRow>
    {/if}
  </SettingsSection>

  <SettingsSection
    title={$tr('Zona Waktu & Sesi Pasar', 'Zona Waktu & Sesi Pasar', 'Timezone & Market Sessions')}
    subtitle={$tr(
      'Patokan jam sumbu waktu candle lan pill jam dunia nang StatusBar.',
      'Waktu referensi untuk sumbu horizontal candle, status bar, dan daftar kota aktif.',
      'Reference timezone for the chart time axis and active world clock pills in StatusBar.'
    )}
  >
    <SettingRow
      settingId="general.timezone"
      label={$tr('Zona Jam Chart', 'Zona Waktu Chart', 'Chart Timezone')}
      description={$tr(
        'Patokan jam gawe sumbu waktu candle nang ngisor chart.',
        'Waktu referensi untuk sumbu horizontal candle, status bar, dan kalender.',
        'Reference timezone for the horizontal candlestick axis, status bar, and calendar.'
      )}
    >
      <select
        class="settings-select mono-nums"
        value={settings.timezone}
        onchange={(e) => onUpdateSettings({ timezone: e.currentTarget.value })}
      >
        {#each timezoneOptions as tz (tz.timezone)}
          <option value={tz.timezone}>{tz.dropdownLabel}</option>
        {/each}
      </select>
    </SettingRow>

    <SettingRow
      settingId="general.world-clocks"
      label={$tr('Market Sessions nang StatusBar', 'Market Sessions di StatusBar', 'Market Sessions in StatusBar')}
      description={$tr(
        'Ketokno pill Market Sessions (New York, London, Tokyo) lengkap karo timeline 24 jam & countdown.',
        'Tampilkan pill Market Sessions beserta timeline 24 jam & countdown di bilah status.',
        'Show Market Sessions pill with 24-hour timeline & countdown in the status bar.'
      )}
    >
      <ToggleSwitch
        checked={settings.showWorldClocks !== false}
        ariaLabel="Market Sessions di StatusBar"
        onchange={(next) => onUpdateSettings({ showWorldClocks: next })}
      />

      {#snippet footer()}
        {#if settings.showWorldClocks !== false}
          <div class="sub-panel">
            <div class="sub-panel-copy">
              <span class="sub-panel-label">
                {$tr('Pilihan Kutha Sesi Bursa', 'Pilihan Sesi Bursa Aktif', 'Active Exchange Cities')}
              </span>
              <span class="sub-panel-desc">
                {$tr(
                  'Default: New York, London, Tokyo. Tambahan: Jakarta (IDX) & Sydney (ASX).',
                  'Bawaan: New York, London, Tokyo. Opsional: Jakarta (IDX) & Sydney (ASX).',
                  'Default: New York, London, Tokyo. Optional: Jakarta (IDX) & Sydney (ASX).'
                )}
              </span>
            </div>
            <div class="chip-group">
              {#each SUPPORTED_WORLD_CITIES as city (city.id)}
                {@const isEnabled = (settings.worldClockCities ?? DEFAULT_WORLD_CLOCK_CITIES).includes(city.timezone)}
                <button
                  type="button"
                  class="settings-chip mono-nums {isEnabled ? 'active' : ''}"
                  onclick={() => handleToggleCity(city.timezone)}
                  title="{isEnabled
                    ? $tr('Klik gawe nyingidno', 'Klik untuk sembunyikan', 'Click to hide')
                    : $tr('Klik gawe ngetokno', 'Klik untuk tampilkan', 'Click to show')} {city.label}"
                >
                  <span class="chip-dot" class:on={isEnabled}></span>
                  <span>{city.label} ({city.shortCode})</span>
                </button>
              {/each}
            </div>
          </div>
        {/if}
      {/snippet}
    </SettingRow>

    <SettingRow
      settingId="general.quarterly-theory"
      disabled={settings.showWorldClocks === false}
      label={$tr(
        'Quarterly Theory (QT) Cycle Clock',
        'Quarterly Theory (QT) Cycle Clock',
        'Quarterly Theory (QT) Cycle Clock'
      )}
      description={$tr(
        settings.showWorldClocks === false
          ? 'Uripno Market Sessions nang StatusBar dhisik gawe nganggo 7 lapis siklus QT, True Opens, Macro Windows, & Silver Bullet.'
          : 'Tampilno 7 lapis siklus QT (Yearly tekan Micro 22.5m), True Opens, Macro Windows, & Silver Bullet nang pill Market Sessions. Yen dipateni, balik nang jam sesi bursa standar.',
        settings.showWorldClocks === false
          ? 'Aktifkan Market Sessions di StatusBar terlebih dahulu untuk menampilkan siklus QT 7 lapis, True Opens, Macro Windows, & Silver Bullet.'
          : 'Gabungkan 7 lapis siklus QT (Yearly hingga Micro 22.5m), True Opens, Macro Windows, & Silver Bullet di pill Market Sessions. Saat nonaktif, kembali ke Exchange Session Hours.',
        settings.showWorldClocks === false
          ? 'Enable Market Sessions in StatusBar first to display 7-layer QT cycles, True Opens, Macro Windows, & Silver Bullet.'
          : 'Show 7-layer QT cycles (Yearly to Micro 22.5m), True Opens, Macro Windows, & Silver Bullet inside the Market Sessions pill. Falls back to Exchange Session Hours when off.'
      )}
    >
      <ToggleSwitch
        checked={settings.showQuarterlyTheory !== false}
        disabled={settings.showWorldClocks === false}
        ariaLabel="Quarterly Theory (QT) Cycle Clock"
        onchange={(next) => onUpdateSettings({ showQuarterlyTheory: next })}
      />
    </SettingRow>
  </SettingsSection>

  <SettingsSection
    title={$tr('Persistensi Workspace', 'Persistensi Workspace', 'Workspace Persistence')}
    subtitle={$tr(
      'Kontrol kepiye aplikasi nyimpen lan mbalekno sesi kerjamu.',
      'Kelola penyimpanan otomatis tata letak serta pemulihan sesi kerja saat aplikasi dibuka.',
      'Manage automatic layout persistence and session restore on startup.'
    )}
  >
    <SettingRow
      settingId="general.auto-save-workspace"
      label={$tr('Simpen Otomatis Workspace (Auto-Save)', 'Penyimpanan Otomatis Workspace (Auto-Save)', 'Auto-Save Workspace')}
      description={$tr(
        'Simpen otomatis tata letak grid, koin, karo oprekanmu pas lagi nganalisa.',
        'Simpan otomatis tata letak grid, simbol, dan perubahan workspace saat bekerja.',
        'Automatically persist grid layout, symbols, and workspace edits while working.'
      )}
    >
      <ToggleSwitch
        checked={settings.autoSaveWorkspace !== false}
        ariaLabel="Penyimpanan Otomatis Workspace"
        onchange={(next) => onUpdateSettings({ autoSaveWorkspace: next })}
      />
    </SettingRow>

    <SettingRow
      settingId="general.auto-load-workspace"
      label={$tr('Bukak Workspace Terakhir pas Startup', 'Muat Workspace Terakhir saat Startup', 'Restore Last Workspace on Startup')}
      description={$tr(
        'Langsung mbukak workspace, koin, indikator, karo layout terakhirmu pas aplikasi urip.',
        'Otomatis memuat workspace, simbol, indikator, dan tata letak terakhir saat aplikasi dibuka.',
        'Automatically reload your last active workspace, symbols, and indicators on launch.'
      )}
    >
      <ToggleSwitch
        checked={settings.autoLoadLastWorkspace !== false}
        ariaLabel="Muat Workspace Terakhir saat Startup"
        onchange={(next) => onUpdateSettings({ autoLoadLastWorkspace: next })}
      />
    </SettingRow>
  </SettingsSection>
</div>

<style>
  .chip-group {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    justify-content: flex-end;
  }

  .sub-panel {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    padding: 10px 12px;
    background-color: var(--bg-surface, #121212);
    border-radius: var(--radius-md, 6px);
  }

  .sub-panel-copy {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .sub-panel-label {
    font-size: var(--font-size-base, 11px);
    font-weight: 600;
    color: var(--text-main, #f7f7f7);
  }

  .sub-panel-desc {
    font-size: var(--font-size-sm, 10.5px);
    color: var(--text-muted, #a3a3a3);
  }

  .chip-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background-color: var(--text-dim, #808080);
  }

  .chip-dot.on {
    background-color: var(--brand-primary, #ff69b4);
  }
</style>
