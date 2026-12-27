<script lang="ts">
  import {
    X,
    SlidersHorizontal,
    Palette,
    Monitor,
    Bell,
    UserShield,
    Radio,
    Zap,
    Plug,
    MessageSquareText,
    Cpu,
    Info,
    HelpCircle,
    Search,
    Eye,
    EyeOff,
    ChevronRight,
    CornerDownLeft
  } from '@lucide/svelte';
  import { onDestroy, tick, untrack } from 'svelte';
  import type { AppSettings } from '../types/market';
  import type { MarketSession } from '../services/marketSessionService';
  import { updateService, shouldShowUpdateBadge, type UpdateState } from '../services/updateService';
  import { t, tr, currentLanguage } from '../i18n';
  import { tooltip } from '../services/tooltipService';
  import { loadLazyComponent } from '../utils/lazyComponent';
  import {
    SETTINGS_GROUPS,
    SUB_TAB_LABELS,
    resolveSettingsTarget,
    searchSettings,
    getSettingsGroupDef,
    getSettingsTabDef,
    resolveTrText,
    type SettingsTabId,
    type LegacySettingsTabId,
    type SettingsSearchEntry
  } from '../settings/settingsRegistry';
  import { setSettingsHighlightContext } from './settings/primitives';
  import './settings/primitives/settings-shared.css';

  // Loader dinamis murni agar Vite memecah setiap tab menjadi chunk terpisah
  const TAB_LOADERS: Record<SettingsTabId, () => Promise<{ default: any }>> = {
    general: () => import('./settings/GeneralTab.svelte'),
    chart: () => import('./settings/ChartTab.svelte'),
    appearance: () => import('./settings/AppearanceTab.svelte'),
    notifications: () => import('./settings/NotificationsTab.svelte'),
    profile: () => import('./settings/ProfileTab.svelte'),
    feed: () => import('./settings/FeedTab.svelte'),
    broker: () => import('./settings/BrokerExecutionTab.svelte'),
    rembug: () => import('./settings/RembugSettingsTab.svelte'),
    mcp: () => import('./settings/McpTab.svelte'),
    system: () => import('./settings/SystemTab.svelte'),
    about: () => import('./settings/AboutTab.svelte'),
    help: () => import('./settings/HelpTab.svelte')
  };

  // Pemetaan ikon tiap tab kanonis pada sidebar
  const TAB_ICONS: Record<SettingsTabId, typeof SlidersHorizontal> = {
    general: SlidersHorizontal,
    chart: Monitor,
    appearance: Palette,
    notifications: Bell,
    profile: UserShield,
    feed: Radio,
    broker: Zap,
    rembug: MessageSquareText,
    mcp: Plug,
    system: Cpu,
    about: Info,
    help: HelpCircle
  };

  interface Props {
    isOpen: boolean;
    settings: AppSettings;
    activeProviderId?: string;
    initialTab?: LegacySettingsTabId;
    initialSettingId?: string;
    onClose: () => void;
    onUpdateSettings: (newSettings: Partial<AppSettings>) => void;
    onProviderChange?: (providerId: string) => void | Promise<void>;
    onOpenChartSettings?: (section?: string) => void;
    onSaveChartAsDefault?: () => Promise<boolean> | boolean;
    onResetChartFactory?: () => void;
    onOpenGestureGuide?: () => void;
    onReplayTutorial?: () => void;
    sessionState?: { session: MarketSession; sessionAvailable: boolean };
    onSetSession?: (mode: MarketSession) => void;
  }

  let {
    isOpen,
    settings,
    activeProviderId = 'binance',
    initialTab = 'general',
    initialSettingId,
    onClose,
    onUpdateSettings,
    onProviderChange,
    onOpenChartSettings,
    onSaveChartAsDefault,
    onResetChartFactory,
    onOpenGestureGuide,
    onReplayTutorial,
    sessionState,
    onSetSession
  }: Props = $props();

  let activeTab = $state<SettingsTabId>('general');
  let loadedTabs = $state<Partial<Record<SettingsTabId, any>>>({});
  let updateState = $state<UpdateState>(updateService.getSnapshot());
  let unsubUpdate: (() => void) | null = null;

  // State pencarian, deep-link highlight, sub-tab, dan mode Live Peek
  let searchQuery = $state('');
  let isSearchFocused = $state(false);
  let selectedResultIndex = $state(0);
  let isLivePeek = $state(false);
  let highlightedSettingId = $state<string | null>(null);
  let pendingSubTab = $state<{ tabId: SettingsTabId; subTabId: string; nonce: number } | null>(null);

  let searchInputEl = $state<HTMLInputElement | null>(null);
  let modalEl = $state<HTMLDivElement | null>(null);
  let resultListEl = $state<HTMLDivElement | null>(null);

  let subTabNonce = 0;
  let highlightTimer: ReturnType<typeof setTimeout> | null = null;
  let navigationToken = 0;
  let wasOpen = false;
  let previousActiveEl: HTMLElement | null = null;

  // Pasang context highlight agar seluruh SettingRow/SettingsSection nested bereaksi otomatis
  setSettingsHighlightContext(() => highlightedSettingId);

  const trimmedQuery = $derived(searchQuery.trim());
  const isSearchMode = $derived(trimmedQuery.length > 0);
  const searchOutput = $derived(searchSettings(searchQuery, $currentLanguage));
  const searchResults = $derived(searchOutput.results);
  const tabMatchCounts = $derived(searchOutput.tabMatchCounts);
  const canLivePeek = $derived(activeTab === 'appearance' || activeTab === 'chart');

  function clearHighlightTimer() {
    if (highlightTimer !== null) {
      clearTimeout(highlightTimer);
      highlightTimer = null;
    }
  }

  function waitAnimationFrame(): Promise<void> {
    return new Promise((resolve) => {
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => resolve());
      } else {
        setTimeout(resolve, 16);
      }
    });
  }

  function escapeSelectorValue(value: string): string {
    if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
      return CSS.escape(value);
    }
    return value.replace(/["\\]/g, '\\$&');
  }

  async function ensureTabLoaded(tab: SettingsTabId) {
    if (loadedTabs[tab]) return;
    loadedTabs[tab] = await loadLazyComponent(`settings:${tab}`, TAB_LOADERS[tab]);
  }

  /**
   * Berpindah ke tab/sub-tab target, memuat chunk lazy, melakukan scroll ke
   * `[data-setting-id]`, dan menyalakan animasi pulse highlight selama 1600ms.
   */
  async function navigateToSetting(
    tabId: SettingsTabId,
    subTabId?: string,
    settingId?: string
  ) {
    const token = ++navigationToken;
    searchQuery = '';
    selectedResultIndex = 0;
    isLivePeek = false;
    activeTab = tabId;

    if (subTabId) {
      subTabNonce += 1;
      pendingSubTab = { tabId, subTabId, nonce: subTabNonce };
    } else {
      pendingSubTab = null;
    }

    clearHighlightTimer();
    highlightedSettingId = null;

    await ensureTabLoaded(tabId);
    if (token !== navigationToken || !isOpen) return;
    await tick();
    if (token !== navigationToken || !isOpen) return;

    if (!settingId) return;

    // Set highlight sebelum polling agar komponen anak (mis. BrokerExecutionTab)
    // bereaksi ke getHighlightedId() dan me-mount form target yang sesuai
    highlightedSettingId = settingId;
    await tick();
    if (token !== navigationToken || !isOpen) return;

    const selector = `[data-setting-id="${escapeSelectorValue(settingId)}"]`;
    let targetEl: HTMLElement | null = null;

    // Tunggu beberapa frame agar sub-tab lazy atau form kondisional selesai dirender
    for (let attempt = 0; attempt < 10; attempt++) {
      targetEl = modalEl?.querySelector<HTMLElement>(selector) ?? null;
      if (targetEl) break;
      await waitAnimationFrame();
      if (token !== navigationToken || !isOpen) return;
    }

    if (targetEl) {
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    // Tetap bersihkan highlight setelah jeda normal agar tidak macet jika target terkunci
    highlightTimer = setTimeout(() => {
      if (highlightedSettingId === settingId) {
        highlightedSettingId = null;
      }
      highlightTimer = null;
    }, 1600);
  }

  function handleSelectTab(tabId: SettingsTabId) {
    searchQuery = '';
    selectedResultIndex = 0;
    activeTab = tabId;
    if (pendingSubTab && pendingSubTab.tabId !== tabId) {
      pendingSubTab = null;
    }
    if (tabId !== 'appearance' && tabId !== 'chart') {
      isLivePeek = false;
    }
  }

  function handleClearSearch() {
    searchQuery = '';
    selectedResultIndex = 0;
    searchInputEl?.focus();
  }

  function handleSelectSearchResult(entry: SettingsSearchEntry) {
    void navigateToSetting(entry.tabId, entry.subTabId, entry.id);
  }

  function focusSearchInput() {
    if (isLivePeek) {
      isLivePeek = false;
      void tick().then(() => {
        searchInputEl?.focus();
        searchInputEl?.select();
      });
      return;
    }
    searchInputEl?.focus();
    searchInputEl?.select();
  }

  function scrollSelectedResultIntoView() {
    void tick().then(() => {
      const activeEl = resultListEl?.querySelector<HTMLElement>('[data-result-active="true"]');
      activeEl?.scrollIntoView({ block: 'nearest' });
    });
  }

  function isEditableElement(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    return target.isContentEditable;
  }

  // Listener capture-phase agar Ctrl+K, /, dan Esc tidak bocor ke modal global lain
  function handleWindowKeydownCapture(e: KeyboardEvent) {
    if (!isOpen) return;

    const isModK = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k';
    if (isModK) {
      e.preventDefault();
      e.stopPropagation();
      focusSearchInput();
      return;
    }

    if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !isEditableElement(e.target)) {
      e.preventDefault();
      e.stopPropagation();
      focusSearchInput();
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (isLivePeek) {
        isLivePeek = false;
      } else if (trimmedQuery.length > 0) {
        searchQuery = '';
        selectedResultIndex = 0;
      } else {
        onClose();
      }
      return;
    }

    if (e.key === 'Tab' && !isLivePeek && modalEl) {
      const focusable = Array.from(
        modalEl.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((el) => el.offsetParent !== null || el === document.activeElement);

      if (focusable.length === 0) {
        e.preventDefault();
        modalEl.focus();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;

      if (!modalEl.contains(active)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
        return;
      }

      if (e.shiftKey && (active === first || active === modalEl)) {
        e.preventDefault();
        last.focus();
        return;
      }

      if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
        return;
      }
      return;
    }

    if (isSearchMode && searchResults.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        selectedResultIndex = (selectedResultIndex + 1) % searchResults.length;
        scrollSelectedResultIntoView();
        return;
      }

      if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        selectedResultIndex =
          (selectedResultIndex - 1 + searchResults.length) % searchResults.length;
        scrollSelectedResultIntoView();
        return;
      }

      if (e.key === 'Enter') {
        const target = e.target;
        const isInSearchInput = target === searchInputEl;
        const isOnModalShell = target === modalEl || target === document.body;
        if (isInSearchInput || isOnModalShell) {
          const picked = searchResults[selectedResultIndex] ?? searchResults[0];
          if (picked) {
            e.preventDefault();
            e.stopPropagation();
            handleSelectSearchResult(picked.entry);
          }
        }
      }
    }
  }

  function formatSubTabBadge(subTabId: string): string {
    const label = SUB_TAB_LABELS[subTabId];
    return label ? resolveTrText(label, $currentLanguage) : subTabId;
  }

  // Resolusi tab/sub-tab awal dan deep-link saat modal dibuka
  $effect(() => {
    const open = isOpen;
    const tabInput = initialTab;
    const settingInput = initialSettingId;

    if (open && !wasOpen) {
      wasOpen = true;
      untrack(() => {
        previousActiveEl =
          typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;
        const resolved = resolveSettingsTarget(tabInput);
        searchQuery = '';
        selectedResultIndex = 0;
        isLivePeek = false;
        if (settingInput) {
          void navigateToSetting(resolved.tabId, resolved.subTabId, settingInput);
        } else {
          activeTab = resolved.tabId;
          if (resolved.subTabId) {
            subTabNonce += 1;
            pendingSubTab = {
              tabId: resolved.tabId,
              subTabId: resolved.subTabId,
              nonce: subTabNonce
            };
          } else {
            pendingSubTab = null;
          }
        }
        void tick().then(() => {
          if (isOpen && modalEl && !modalEl.contains(document.activeElement)) {
            modalEl.focus({ preventScroll: true });
          }
        });
      });
    } else if (!open && wasOpen) {
      wasOpen = false;
      untrack(() => {
        isLivePeek = false;
        searchQuery = '';
        selectedResultIndex = 0;
        pendingSubTab = null;
        clearHighlightTimer();
        highlightedSettingId = null;
        navigationToken += 1;
        const elToRestore = previousActiveEl;
        previousActiveEl = null;
        if (elToRestore && elToRestore.isConnected) {
          void tick().then(() => {
            if (elToRestore.isConnected) {
              elToRestore.focus();
            }
          });
        }
      });
    }
  });

  // Reset indeks pilihan hasil ketika kata kunci pencarian berubah
  $effect(() => {
    void trimmedQuery;
    selectedResultIndex = 0;
  });

  // Nonaktifkan Live Peek otomatis jika berpindah ke tab selain appearance/chart
  $effect(() => {
    if (!canLivePeek && isLivePeek) {
      isLivePeek = false;
    }
  });

  $effect(() => {
    if (isOpen) {
      void ensureTabLoaded(activeTab);
    }
  });

  // Pasang listener keyboard capture hanya selama modal terbuka
  $effect(() => {
    if (!isOpen || typeof window === 'undefined') return;
    window.addEventListener('keydown', handleWindowKeydownCapture, true);
    return () => {
      window.removeEventListener('keydown', handleWindowKeydownCapture, true);
    };
  });

  $effect(() => {
    if (isOpen) {
      unsubUpdate = updateService.subscribe((s) => {
        updateState = s;
      });
    } else if (unsubUpdate) {
      unsubUpdate();
      unsubUpdate = null;
    }
  });

  onDestroy(() => {
    navigationToken += 1;
    clearHighlightTimer();
    if (unsubUpdate) {
      unsubUpdate();
      unsubUpdate = null;
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', handleWindowKeydownCapture, true);
    }
  });
</script>

{#if isOpen}
  <div
    class="modal-backdrop {isLivePeek ? 'is-live-peek' : ''}"
    onclick={(e) => {
      if (e.target === e.currentTarget && !isLivePeek) onClose();
    }}
    role="presentation"
  >
    <div
      bind:this={modalEl}
      class="settings-modal obsidian-panel {isLivePeek ? 'is-live-peek' : ''}"
      role="dialog"
      aria-modal={!isLivePeek}
      aria-label={$t('settings.title')}
      tabindex="-1"
    >
      <!-- Modal Header -->
      <div class="modal-header">
        <div class="header-title">
          <span class="accent-icon"><SlidersHorizontal size={15} /></span>
          <span class="header-title-text">{$t('settings.title')}</span>
        </div>

        <div class="header-actions">
          {#if !isLivePeek}
            <span class="autosave-hint">
              {$tr('Kesimpen otomatis', 'Tersimpan otomatis', 'Saved automatically')}
            </span>
          {/if}

          {#if canLivePeek}
            <button
              type="button"
              class="peek-btn {isLivePeek ? 'active' : ''}"
              aria-pressed={isLivePeek}
              use:tooltip={{
                label: isLivePeek
                  ? $tr('Metu teko Intip Chart', 'Keluar dari Intip Chart', 'Exit Live Peek')
                  : $tr('Intip Chart karo nyetel langsung', 'Intip Chart sambil menyetel langsung', 'Peek at chart while tweaking live'),
                placement: 'bottom'
              }}
              onclick={() => (isLivePeek = !isLivePeek)}
            >
              {#if isLivePeek}
                <EyeOff size={13} />
              {:else}
                <Eye size={13} />
              {/if}
              <span>{$tr('Intip Chart', 'Intip Chart', 'Live Peek')}</span>
            </button>
          {/if}

          <button
            type="button"
            class="close-btn"
            aria-label={$t('common.close')}
            use:tooltip={{ label: $t('common.close'), keys: ['Esc'], placement: 'left' }}
            onclick={onClose}
          >
            <X size={16} />
          </button>
        </div>
      </div>

      <div class="modal-body">
        <!-- Sidebar Tergrup + Search Bar Sticky (disembunyikan saat mode Intip Chart) -->
        {#if !isLivePeek}
          <aside class="settings-sidebar">
            <div class="sidebar-search-wrap">
              <div class="sidebar-search {isSearchFocused ? 'focused' : ''}">
                <span class="search-icon"><Search size={13} /></span>
                <input
                  bind:this={searchInputEl}
                  bind:value={searchQuery}
                  type="text"
                  role="combobox"
                  aria-expanded={isSearchMode}
                  aria-controls={isSearchMode && searchResults.length > 0 ? 'settings-search-listbox' : undefined}
                  aria-activedescendant={isSearchMode && searchResults.length > 0 ? `settings-search-option-${selectedResultIndex}` : undefined}
                  class="search-input"
                  placeholder={$tr('Golek setelan...', 'Cari setelan...', 'Search settings...')}
                  aria-label={$tr('Golek setelan', 'Cari setelan', 'Search settings')}
                  autocomplete="off"
                  spellcheck="false"
                  onfocus={() => (isSearchFocused = true)}
                  onblur={() => (isSearchFocused = false)}
                />
                {#if trimmedQuery.length > 0}
                  <button
                    type="button"
                    class="search-clear-btn"
                    aria-label={$tr('Busek golekan', 'Hapus pencarian', 'Clear search')}
                    onclick={handleClearSearch}
                  >
                    <X size={12} />
                  </button>
                {:else if !isSearchFocused}
                  <span
                    class="search-hint-chip mono-nums"
                    title={$tr('Pencet / utawa Ctrl+K gawe golek', 'Tekan / atau Ctrl+K untuk mencari', 'Press / or Ctrl+K to search')}
                  >/</span>
                {/if}
              </div>
            </div>

            <nav class="settings-nav" aria-label={$t('settings.title')}>
              {#each SETTINGS_GROUPS as group (group.id)}
                <div class="nav-group">
                  <div class="nav-group-label">{resolveTrText(group.label, $currentLanguage)}</div>
                  {#each group.tabIds as tabId (tabId)}
                    {@const tabDef = getSettingsTabDef(tabId)}
                    {@const TabIcon = TAB_ICONS[tabId]}
                    {@const matchCount = tabMatchCounts[tabId]}
                    {@const isDimmed = isSearchMode && matchCount === 0}
                    <button
                      type="button"
                      class="nav-tab {!isSearchMode && activeTab === tabId ? 'active' : ''} {isDimmed ? 'is-dimmed' : ''}"
                      aria-current={!isSearchMode && activeTab === tabId ? 'page' : undefined}
                      onclick={() => handleSelectTab(tabId)}
                    >
                      <span class="nav-tab-icon"><TabIcon size={14} /></span>
                      <span class="nav-tab-label">{$t(tabDef.navKey)}</span>

                      {#if isSearchMode && matchCount > 0}
                        <span class="tab-match-badge mono-nums">{matchCount}</span>
                      {:else if tabId === 'broker' && settings.executionBridgeEnabled}
                        <span class="tab-update-dot" title={$tr('Urip', 'Aktif', 'Active')}></span>
                      {:else if tabId === 'about' && shouldShowUpdateBadge(updateState)}
                        <span class="tab-update-dot" title={$tr('Ono Update Anyar', 'Pembaruan Tersedia', 'Update Available')}></span>
                      {:else if tabDef.badgeShortcut}
                        <span class="tab-shortcut-badge mono-nums">{tabDef.badgeShortcut}</span>
                      {/if}
                    </button>
                  {/each}
                </div>
              {/each}
            </nav>
          </aside>
        {/if}

        <!-- Viewport Konten Tab atau Hasil Pencarian -->
        <div class="tab-content {isLivePeek ? 'is-live-peek' : ''}">
          {#if isSearchMode && !isLivePeek}
            <div class="search-results-view">
              <div class="search-results-header">
                <div class="search-results-title">
                  {$tr('Hasil golekan', 'Hasil pencarian', 'Search results')}
                  <span class="search-query-pill">"{trimmedQuery}"</span>
                </div>
                <div class="search-results-meta mono-nums">
                  {searchResults.length} {$tr('cocok', 'ditemukan', searchResults.length === 1 ? 'match' : 'matches')}
                </div>
              </div>

              {#if searchResults.length === 0}
                <div class="search-empty-state">
                  <div class="empty-icon-wrap"><Search size={20} /></div>
                  <div class="empty-title">
                    {$tr('Ora ketemu setelan sing cocok', 'Tidak ada setelan yang cocok', 'No matching settings found')}
                  </div>
                  <div class="empty-desc">
                    {$tr(
                      'Coba tembung liya kayata "telegram", "watermark", "font", "mt5", utawa "timeframe".',
                      'Coba kata kunci lain seperti "telegram", "watermark", "font", "mt5", atau "timeframe".',
                      'Try another keyword such as "telegram", "watermark", "font", "mt5", or "timeframe".'
                    )}
                  </div>
                  <button type="button" class="settings-btn" onclick={handleClearSearch}>
                    {$tr('Resiki golekan', 'Bersihkan pencarian', 'Clear search')}
                  </button>
                </div>
              {:else}
                <div
                  id="settings-search-listbox"
                  class="search-results-list"
                  role="listbox"
                  aria-label={$tr('Hasil pencarian setelan', 'Hasil pencarian setelan', 'Settings search results')}
                  bind:this={resultListEl}
                >
                  {#each searchResults as item, idx (item.entry.id)}
                    {@const groupDef = getSettingsGroupDef(item.entry.groupId)}
                    {@const tabDef = getSettingsTabDef(item.entry.tabId)}
                    {@const isSelected = idx === selectedResultIndex}
                    <button
                      id="settings-search-option-{idx}"
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      data-result-active={isSelected ? 'true' : undefined}
                      class="search-result-card {isSelected ? 'is-selected' : ''}"
                      onmouseenter={() => (selectedResultIndex = idx)}
                      onclick={() => handleSelectSearchResult(item.entry)}
                    >
                      <div class="result-card-main">
                        <div class="result-breadcrumb">
                          <span>{resolveTrText(groupDef.label, $currentLanguage)}</span>
                          <ChevronRight size={11} />
                          <span>{$t(tabDef.navKey)}</span>
                          <ChevronRight size={11} />
                          <span class="result-label">{resolveTrText(item.entry.label, $currentLanguage)}</span>
                        </div>
                        <div class="result-desc">
                          {resolveTrText(item.entry.desc, $currentLanguage)}
                        </div>
                      </div>

                      <div class="result-card-aside">
                        {#if item.entry.subTabId}
                          <span class="result-subtab-badge">{formatSubTabBadge(item.entry.subTabId)}</span>
                        {/if}
                        {#if isSelected}
                          <span class="result-enter-hint" aria-hidden="true">
                            <CornerDownLeft size={12} />
                          </span>
                        {/if}
                      </div>
                    </button>
                  {/each}
                </div>
              {/if}
            </div>
          {:else if loadedTabs[activeTab]}
            {@const ActiveTabComp = loadedTabs[activeTab]}
            {@const activeSubTab = pendingSubTab?.tabId === activeTab ? pendingSubTab.subTabId : undefined}
            {@const activeSubTabRequest = pendingSubTab?.tabId === activeTab ? pendingSubTab.nonce : undefined}
            {#if activeTab === 'general'}
              <ActiveTabComp
                {settings}
                {onUpdateSettings}
                onNavigateTab={(tab: string) => {
                  const target = resolveSettingsTarget(tab);
                  void navigateToSetting(target.tabId, target.subTabId);
                }}
                onReplayTutorial={() => {
                  onClose();
                  onReplayTutorial?.();
                }}
              />
            {:else if activeTab === 'appearance'}
              <ActiveTabComp
                {settings}
                {onUpdateSettings}
                initialSubTab={activeSubTab}
                subTabRequest={activeSubTabRequest}
              />
            {:else if activeTab === 'broker'}
              <ActiveTabComp
                {settings}
                {onUpdateSettings}
                initialSubTab={activeSubTab}
                subTabRequest={activeSubTabRequest}
              />
            {:else if activeTab === 'rembug'}
              <ActiveTabComp
                initialSubTab={activeSubTab}
                subTabRequest={activeSubTabRequest}
              />
            {:else if activeTab === 'notifications' || activeTab === 'profile'}
              <ActiveTabComp {settings} {onUpdateSettings} />
            {:else if activeTab === 'chart'}
              <ActiveTabComp
                {settings}
                {onUpdateSettings}
                {onClose}
                {onOpenChartSettings}
                {onSaveChartAsDefault}
                {onResetChartFactory}
                {sessionState}
                {onSetSession}
              />
            {:else if activeTab === 'feed'}
              <ActiveTabComp {activeProviderId} {onProviderChange} />
            {:else if activeTab === 'help'}
              <ActiveTabComp onOpenGestureGuide={() => { onClose(); onOpenGestureGuide?.(); }} />
            {:else}
              <ActiveTabComp />
            {/if}
          {/if}
        </div>
      </div>
    </div>
  </div>
{/if}

<style>
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.45);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 1000;
  }

  .modal-backdrop.is-live-peek {
    background: transparent;
    pointer-events: none;
    justify-content: flex-end;
    align-items: stretch;
    padding: 48px 16px 34px 16px;
  }

  .settings-modal {
    width: min(1040px, 94vw);
    height: min(760px, 84vh);
    background-color: var(--bg-surface, #0F0F0F);
    border: 1px solid var(--border-subtle, #202020);
    border-radius: var(--radius-xl, 10px);
    box-shadow: 0 24px 64px rgba(0, 0, 0, 0.65);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    outline: none;
  }

  .settings-modal.is-live-peek {
    width: min(440px, 46vw);
    height: 100%;
    pointer-events: auto;
    opacity: 0.94;
    box-shadow: -10px 0 36px rgba(0, 0, 0, 0.5);
  }

  .modal-header {
    height: 44px;
    padding: 0 14px 0 16px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    background-color: var(--bg-panel, #171717);
    flex-shrink: 0;
  }

  .header-title {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    font-weight: 600;
    color: var(--text-main, #F7F7F7);
    min-width: 0;
  }

  .header-title-text {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .accent-icon {
    display: flex;
    align-items: center;
    color: var(--brand-primary, #FF69B4);
    flex-shrink: 0;
  }

  .header-actions {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-shrink: 0;
  }

  .autosave-hint {
    font-size: 10.5px;
    color: var(--text-dim, #808080);
    white-space: nowrap;
  }

  .peek-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 4px 9px;
    border: none;
    border-radius: var(--radius-sm, 5px);
    background-color: var(--bg-elevated, #1E1E1E);
    color: var(--text-muted, #A3A3A3);
    font-family: var(--font-ui, sans-serif);
    font-size: 11px;
    font-weight: 500;
    cursor: pointer;
    transition: background-color 0.14s ease, color 0.14s ease;
  }

  .peek-btn:hover {
    background-color: var(--bg-hover, #262626);
    color: var(--text-main, #F7F7F7);
  }

  .peek-btn.active {
    background-color: color-mix(in srgb, var(--brand-primary, #FF69B4) 18%, var(--bg-elevated, #1E1E1E));
    color: var(--brand-primary, #FF69B4);
    font-weight: 600;
  }

  .peek-btn:focus-visible {
    outline: 2px solid var(--border-focus, #FF69B4);
    outline-offset: 1px;
  }

  .close-btn {
    background: var(--bg-elevated, #1E1E1E);
    border: none;
    color: var(--text-muted, #A3A3A3);
    cursor: pointer;
    padding: 5px;
    border-radius: var(--radius-sm, 5px);
    display: flex;
    align-items: center;
    justify-content: center;
    transition: background-color 0.14s ease, color 0.14s ease;
  }

  .close-btn:hover {
    color: var(--text-main, #F7F7F7);
    background-color: var(--bg-hover, #262626);
  }

  .close-btn:focus-visible {
    outline: 2px solid var(--border-focus, #FF69B4);
    outline-offset: 1px;
  }

  .modal-body {
    flex: 1;
    min-height: 0;
    display: flex;
    gap: 2px;
    background-color: var(--bg-shell, #08080A);
  }

  /* Sidebar kiri dengan search bar sticky + daftar grup scrollable */
  .settings-sidebar {
    width: 232px;
    background-color: var(--bg-panel, #171717);
    display: flex;
    flex-direction: column;
    min-height: 0;
    flex-shrink: 0;
  }

  .sidebar-search-wrap {
    padding: 10px 10px 8px 10px;
    flex-shrink: 0;
  }

  .sidebar-search {
    display: flex;
    align-items: center;
    gap: 7px;
    height: 32px;
    padding: 0 8px 0 9px;
    background-color: var(--bg-container, #141414);
    border-radius: var(--radius-sm, 5px);
    transition: background-color 0.14s ease, box-shadow 0.14s ease;
  }

  .sidebar-search:hover {
    background-color: var(--bg-elevated, #1E1E1E);
  }

  .sidebar-search.focused {
    background-color: var(--bg-elevated, #1E1E1E);
    box-shadow: 0 0 0 2px var(--border-focus, #FF69B4);
  }

  .search-icon {
    display: flex;
    align-items: center;
    color: var(--text-dim, #808080);
    flex-shrink: 0;
  }

  .search-input {
    flex: 1;
    min-width: 0;
    background: transparent;
    border: none;
    outline: none;
    color: var(--text-main, #F7F7F7);
    font-family: var(--font-ui, sans-serif);
    font-size: 11.5px;
  }

  .search-input::placeholder {
    color: var(--text-dim, #808080);
  }

  .search-hint-chip {
    font-size: 10px;
    line-height: 1;
    padding: 3px 5px;
    border-radius: var(--radius-xs, 4px);
    background-color: var(--bg-elevated, #1E1E1E);
    color: var(--text-dim, #808080);
    flex-shrink: 0;
  }

  .search-clear-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 2px;
    border: none;
    border-radius: var(--radius-xs, 4px);
    background: transparent;
    color: var(--text-muted, #A3A3A3);
    cursor: pointer;
    flex-shrink: 0;
  }

  .search-clear-btn:hover {
    background-color: var(--bg-hover, #262626);
    color: var(--text-main, #F7F7F7);
  }

  .settings-nav {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 2px 8px 12px 8px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .nav-group {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .nav-group-label {
    padding: 2px 10px 4px 10px;
    font-size: 10px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--text-dim, #808080);
    user-select: none;
  }

  .nav-tab {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 7px 10px;
    border-radius: var(--radius-sm, 5px);
    background: none;
    border: none;
    color: var(--text-muted, #A3A3A3);
    font-family: var(--font-ui, sans-serif);
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    text-align: left;
    transition: background-color 0.14s ease, color 0.14s ease, opacity 0.14s ease;
  }

  .nav-tab:hover {
    color: var(--text-main, #F7F7F7);
    background-color: var(--bg-hover, #262626);
  }

  .nav-tab.active {
    color: var(--brand-primary, #FF69B4);
    background-color: var(--bg-elevated, #1E1E1E);
    box-shadow: inset 2.5px 0 0 var(--brand-primary, #FF69B4);
    font-weight: 600;
  }

  .nav-tab.is-dimmed {
    opacity: 0.5;
  }

  .nav-tab:focus-visible {
    outline: 2px solid var(--border-focus, #FF69B4);
    outline-offset: -1px;
  }

  .nav-tab-icon {
    display: flex;
    align-items: center;
    flex-shrink: 0;
  }

  .nav-tab-label {
    flex: 1;
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .tab-match-badge {
    font-size: 10px;
    font-weight: 600;
    line-height: 1;
    padding: 3px 6px;
    border-radius: 999px;
    background-color: color-mix(in srgb, var(--brand-primary, #FF69B4) 18%, var(--bg-elevated, #1E1E1E));
    color: var(--brand-primary, #FF69B4);
    flex-shrink: 0;
  }

  .tab-shortcut-badge {
    font-size: 9px;
    padding: 1px 5px;
    background: var(--bg-elevated, #1E1E1E);
    border: none;
    border-radius: var(--radius-xs, 4px);
    color: var(--text-dim, #808080);
    flex-shrink: 0;
  }

  .tab-update-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background-color: var(--brand-cyan, #38bdf8);
    margin-left: auto;
    flex-shrink: 0;
  }

  .tab-content {
    flex: 1;
    min-width: 0;
    min-height: 0;
    padding: 18px 22px;
    background-color: var(--bg-surface, #0F0F0F);
    overflow-y: auto;
  }

  .tab-content.is-live-peek {
    padding: 14px 16px;
  }

  /* Tampilan Hasil Pencarian Settings */
  .search-results-view {
    display: flex;
    flex-direction: column;
    gap: 14px;
    min-width: 0;
  }

  .search-results-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding-bottom: 10px;
  }

  .search-results-title {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    font-weight: 600;
    color: var(--text-main, #F7F7F7);
    min-width: 0;
  }

  .search-query-pill {
    padding: 2px 7px;
    border-radius: var(--radius-xs, 4px);
    background-color: var(--bg-elevated, #1E1E1E);
    color: var(--brand-primary, #FF69B4);
    font-size: 11.5px;
    font-weight: 500;
    max-width: 260px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .search-results-meta {
    font-size: 11px;
    color: var(--text-dim, #808080);
    white-space: nowrap;
  }

  .search-results-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .search-result-card {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 11px 14px;
    border: none;
    border-radius: var(--radius-md, 6px);
    background-color: var(--bg-panel, #171717);
    color: var(--text-main, #F7F7F7);
    text-align: left;
    cursor: pointer;
    transition: background-color 0.12s ease, box-shadow 0.12s ease;
  }

  .search-result-card:hover {
    background-color: var(--bg-elevated, #1E1E1E);
  }

  .search-result-card.is-selected {
    background-color: var(--bg-elevated, #1E1E1E);
    box-shadow: inset 2.5px 0 0 var(--brand-primary, #FF69B4);
  }

  .search-result-card:focus-visible {
    outline: 2px solid var(--border-focus, #FF69B4);
    outline-offset: -1px;
  }

  .result-card-main {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
    flex: 1;
  }

  .result-breadcrumb {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px;
    font-size: 11px;
    color: var(--text-dim, #808080);
  }

  .result-label {
    font-size: 12.5px;
    font-weight: 600;
    color: var(--text-main, #F7F7F7);
  }

  .result-desc {
    font-size: 11.5px;
    line-height: 1.45;
    color: var(--text-muted, #A3A3A3);
  }

  .result-card-aside {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }

  .result-subtab-badge {
    font-size: 10px;
    font-weight: 600;
    padding: 2px 7px;
    border-radius: 999px;
    background-color: var(--bg-container, #141414);
    color: var(--text-muted, #A3A3A3);
    white-space: nowrap;
  }

  .result-enter-hint {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    border-radius: var(--radius-xs, 4px);
    background-color: color-mix(in srgb, var(--brand-primary, #FF69B4) 16%, var(--bg-container, #141414));
    color: var(--brand-primary, #FF69B4);
  }

  .search-empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    gap: 10px;
    padding: 56px 24px;
    border-radius: var(--radius-md, 6px);
    background-color: var(--bg-panel, #171717);
  }

  .empty-icon-wrap {
    width: 42px;
    height: 42px;
    border-radius: 50%;
    background-color: var(--bg-elevated, #1E1E1E);
    color: var(--text-dim, #808080);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .empty-title {
    font-size: 13px;
    font-weight: 600;
    color: var(--text-main, #F7F7F7);
  }

  .empty-desc {
    max-width: 380px;
    font-size: 11.5px;
    line-height: 1.5;
    color: var(--text-muted, #A3A3A3);
  }
</style>
