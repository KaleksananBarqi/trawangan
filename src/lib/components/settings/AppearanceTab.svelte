<script lang="ts">
  import { onDestroy } from 'svelte';
  import {
    SettingsSubTabs,
    type SettingsSubTabItem
  } from './primitives';
  import './primitives/settings-shared.css';
  import { loadLazyComponent, getCachedComponent } from '../../utils/lazyComponent';
  import { THEME_PRESETS } from '../../constants/themes';
  import { tr } from '../../i18n';
  import type { AppearanceSubTabId } from '../../settings/settingsRegistry';
  import type { AppSettings, CustomThemePalette } from '../../types/market';

  interface Props {
    settings: AppSettings;
    onUpdateSettings: (newSettings: Partial<AppSettings>) => void;
    initialSubTab?: AppearanceSubTabId;
    subTabRequest?: number;
  }

  type EditTargetPayload = {
    editingUserThemeId: string | null;
    editingUserThemeName: string | null;
  };

  let {
    settings,
    onUpdateSettings,
    initialSubTab = 'themes',
    subTabRequest = 0
  }: Props = $props();

  const SUB_TAB_LOADERS: Record<AppearanceSubTabId, () => Promise<{ default: any }>> = {
    themes: () => import('./appearance/ThemeGallerySubTab.svelte'),
    palette: () => import('./appearance/PaletteStudioSubTab.svelte'),
    typography: () => import('./appearance/TypographySubTab.svelte')
  };

  const VALID_SUB_TABS: ReadonlySet<string> = new Set(['themes', 'palette', 'typography']);

  function normalizeSubTab(value?: string): AppearanceSubTabId {
    return value && VALID_SUB_TABS.has(value) ? (value as AppearanceSubTabId) : 'themes';
  }

  let activeSubTab = $state<AppearanceSubTabId>('themes');
  let loadedSubTabs = $state<Partial<Record<AppearanceSubTabId, any>>>({});
  let loadErrors = $state<Partial<Record<AppearanceSubTabId, string>>>({});
  let pendingEditTarget = $state<EditTargetPayload | null>(null);
  let lastSubTabRequest = -1;
  let lastInitialSubTab: AppearanceSubTabId | null = null;
  let isDisposed = false;

  const totalPresetCount = $derived(
    Object.keys(THEME_PRESETS).length + (settings.savedUserThemes?.length || 0)
  );

  const subTabItems = $derived<SettingsSubTabItem[]>([
    {
      id: 'themes',
      label: $tr('Tema & Preset', 'Tema & Preset', 'Themes & Presets'),
      count: totalPresetCount
    },
    {
      id: 'palette',
      label: $tr('Studio Palet 9D', 'Studio Palet 9D', '9D Palette Studio')
    },
    {
      id: 'typography',
      label: $tr('Tipografi & Skala', 'Tipografi & Skala', 'Typography & Scale')
    }
  ]);

  function ensureSubTabLoaded(tabId: AppearanceSubTabId) {
    if (loadedSubTabs[tabId]) return;
    const cached = getCachedComponent(`settings.appearance.${tabId}`);
    if (cached) {
      loadedSubTabs = { ...loadedSubTabs, [tabId]: cached };
      return;
    }

    loadErrors = { ...loadErrors, [tabId]: undefined };
    loadLazyComponent(`settings.appearance.${tabId}`, SUB_TAB_LOADERS[tabId])
      .then((comp) => {
        if (isDisposed) return;
        loadedSubTabs = { ...loadedSubTabs, [tabId]: comp };
      })
      .catch((err) => {
        if (isDisposed) return;
        loadErrors = {
          ...loadErrors,
          [tabId]: err instanceof Error ? err.message : 'Gagal memuat sub-tab tampilan.'
        };
      });
  }

  function handleSelectSubTab(id: string) {
    const next = normalizeSubTab(id);
    activeSubTab = next;
    ensureSubTabLoaded(next);
  }

  // Sinkronkan sub-tab dari deep-link pencarian; `subTabRequest` memaksa aktivasi ulang meski ID sama.
  $effect(() => {
    const target = normalizeSubTab(initialSubTab);
    const req = subTabRequest ?? 0;
    if (req !== lastSubTabRequest || target !== lastInitialSubTab) {
      lastSubTabRequest = req;
      lastInitialSubTab = target;
      activeSubTab = target;
      ensureSubTabLoaded(target);
    }
  });

  function handleEditThemeColors(payload: {
    editingUserThemeId: string | null;
    editingUserThemeName: string | null;
    palette: CustomThemePalette;
  }) {
    onUpdateSettings({ customPalette: payload.palette });
    pendingEditTarget = {
      editingUserThemeId: payload.editingUserThemeId,
      editingUserThemeName: payload.editingUserThemeName
    };
    activeSubTab = 'palette';
    ensureSubTabLoaded('palette');
  }

  function handleClearEditTarget() {
    pendingEditTarget = null;
  }

  onDestroy(() => {
    isDisposed = true;
  });

  const ActiveSubTabComponent = $derived(loadedSubTabs[activeSubTab] ?? null);
  const activeLoadError = $derived(loadErrors[activeSubTab] ?? null);
</script>

<div class="settings-page appearance-shell">
  <div class="appearance-subtabs-bar">
    <SettingsSubTabs
      items={subTabItems}
      activeId={activeSubTab}
      ariaLabel={$tr('Sub-tab tampilan', 'Sub-tab tampilan', 'Appearance sub-tabs')}
      onSelect={handleSelectSubTab}
    />
  </div>

  <div class="appearance-subtab-panel" role="tabpanel">
    {#if ActiveSubTabComponent}
      {#if activeSubTab === 'themes'}
        <ActiveSubTabComponent
          {settings}
          {onUpdateSettings}
          onEditThemeColors={handleEditThemeColors}
        />
      {:else if activeSubTab === 'palette'}
        <ActiveSubTabComponent
          {settings}
          {onUpdateSettings}
          editTarget={pendingEditTarget}
          onClearEditTarget={handleClearEditTarget}
        />
      {:else}
        <ActiveSubTabComponent {settings} {onUpdateSettings} />
      {/if}
    {:else if activeLoadError}
      <div class="settings-banner is-error">
        <span>{activeLoadError}</span>
      </div>
    {:else}
      <div class="appearance-loading-state">
        <span>{$tr('Ngemot panel tampilan...', 'Memuat panel tampilan...', 'Loading appearance panel...')}</span>
      </div>
    {/if}
  </div>
</div>

<style>
  .appearance-shell {
    gap: 14px;
  }

  .appearance-subtabs-bar {
    display: flex;
    align-items: center;
    justify-content: flex-start;
  }

  .appearance-subtab-panel {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .appearance-loading-state {
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 160px;
    padding: 24px;
    border-radius: var(--radius-md, 6px);
    background-color: var(--bg-panel, #171717);
    color: var(--text-muted, #A3A3A3);
    font-size: var(--font-size-base, 11px);
  }
</style>
