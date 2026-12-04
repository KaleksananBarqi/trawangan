<script lang="ts">
  import {
    LayoutGrid,
    FolderOpen,
    Layers,
    Save,
    X,
    RefreshCw,
    Check,
    Plus,
    ChevronDown,
    Square,
    Columns2,
    Rows2,
    Grid2X2
  } from '@lucide/svelte';
  import type { SavedWorkspace } from '../../types/market';
  import { loadWorkspaces, deleteWorkspace } from '../../services/persistence';
  import { tr } from '../../i18n';
  import { tooltip } from '../../services/tooltipService';
  import {
    MULTI_CHART_LAYOUT_OPTIONS,
    type WorkspaceLayoutIconKey,
  } from '../../utils/workspaceLayoutMeta';

  interface Props {
    currentLayout: string;
    onLayoutChange: (layout: string) => void;
    activeWorkspace?: SavedWorkspace | null;
    isAutoSaveWorkspace?: boolean;
    onToggleAutoSaveWorkspace?: () => void;
    onSaveWorkspace?: (name: string, overwriteId?: string) => boolean | void | Promise<boolean | void>;
    onLoadWorkspace?: (w: SavedWorkspace) => void;
    onNewWorkspace?: () => void;
    onLog?: (msg: string, level?: 'info' | 'success' | 'warn' | 'error') => void;
  }

  let {
    currentLayout = '1',
    onLayoutChange,
    activeWorkspace = null,
    isAutoSaveWorkspace = true,
    onToggleAutoSaveWorkspace,
    onSaveWorkspace,
    onLoadWorkspace,
    onNewWorkspace,
    onLog,
  }: Props = $props();

  let showMenu = $state(false);
  let savedWorkspaces = $state<SavedWorkspace[]>([]);
  let workspaceNameInput = $state('');
  let overwriteFeedback = $state(false);
  let itemOverwriteFeedbackId = $state<string | null>(null);

  // Peta kunci ikon tata letak ke komponen ikon Lucide yang sesuai
  const layoutIcons: Record<WorkspaceLayoutIconKey, typeof Square> = {
    single: Square,
    rows: Rows2,
    cols: Columns2,
    grid: Grid2X2,
  };

  const layouts = MULTI_CHART_LAYOUT_OPTIONS.map((option) => ({
    ...option,
    icon: layoutIcons[option.iconKey],
  }));

  let currentLayoutLabel = $derived.by(() => {
    const found = layouts.find((l) => l.id === currentLayout);
    return found ? found.label : '1 Chart';
  });

  let duplicateTarget = $derived.by(() => {
    const trimmed = workspaceNameInput.trim().toLowerCase();
    if (!trimmed) return null;
    return savedWorkspaces.find((w) => w.name.trim().toLowerCase() === trimmed) || null;
  });

  async function loadWorkspacesList() {
    try {
      savedWorkspaces = await loadWorkspaces();
    } catch (err) {
      console.warn('[WorkspaceLayoutMenu] Gagal memuat daftar workspace:', err);
      onLog?.(
        `Gagal memuat daftar workspace: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    }
  }

  async function executeSaveWorkspace(name: string, overwriteId?: string): Promise<boolean> {
    if (!onSaveWorkspace) return false;
    try {
      const saved = await onSaveWorkspace(name, overwriteId);
      return saved !== false;
    } catch (err) {
      console.warn('[WorkspaceLayoutMenu] Gagal menyimpan workspace:', err);
      onLog?.(
        `Gagal menyimpan workspace "${name}": ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
      return false;
    }
  }

  function scheduleWorkspaceListRefresh(delayMs = 120, onRefresh?: () => void) {
    setTimeout(() => {
      onRefresh?.();
      void loadWorkspacesList();
    }, delayMs);
  }

  function resetInputAndRefreshWorkspaceList() {
    workspaceNameInput = '';
    scheduleWorkspaceListRefresh(120);
  }

  function flashSaveFeedback(setFeedback: (active: boolean) => void) {
    setFeedback(true);
    scheduleWorkspaceListRefresh(1500, () => setFeedback(false));
  }

  async function handleSaveWorkspace() {
    const name = workspaceNameInput.trim();
    if (!name || !onSaveWorkspace) return;
    if (await executeSaveWorkspace(name)) {
      resetInputAndRefreshWorkspaceList();
    }
  }

  function handleNewWorkspaceClick() {
    if (onNewWorkspace) {
      onNewWorkspace();
    }
    workspaceNameInput = '';
  }

  async function handleOverwriteActive() {
    if (!activeWorkspace || !onSaveWorkspace) return;
    if (!(await executeSaveWorkspace(activeWorkspace.name, activeWorkspace.id))) return;
    flashSaveFeedback((active) => {
      overwriteFeedback = active;
    });
  }

  async function handleOverwriteItem(w: SavedWorkspace) {
    if (!onSaveWorkspace) return;
    if (!(await executeSaveWorkspace(w.name, w.id))) return;
    flashSaveFeedback((active) => {
      itemOverwriteFeedbackId = active ? w.id : null;
    });
  }

  async function handleConfirmOverwriteDuplicate(target: SavedWorkspace) {
    if (!onSaveWorkspace) return;
    if (await executeSaveWorkspace(target.name, target.id)) {
      resetInputAndRefreshWorkspaceList();
    }
  }

  function handleLoadWorkspace(w: SavedWorkspace) {
    if (onLoadWorkspace) {
      onLoadWorkspace(w);
    }
    showMenu = false;
  }

  async function handleDeleteWorkspace(id: string) {
    try {
      await deleteWorkspace(id);
      await loadWorkspacesList();
    } catch (err) {
      console.warn('[WorkspaceLayoutMenu] Gagal menghapus workspace:', err);
      onLog?.(
        `Gagal menghapus workspace: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    }
  }

  function handleLayoutSelect(id: string) {
    onLayoutChange(id);
  }

  function handleGlobalClick(e: MouseEvent) {
    const target = e.target as HTMLElement;
    if (showMenu && !target.closest('.workspace-layout-group')) {
      showMenu = false;
    }
  }
</script>

<svelte:window onclick={handleGlobalClick} />

<div class="workspace-layout-group">
  <button
    class="menu-trigger-btn {activeWorkspace ? 'has-active' : ''}"
    use:tooltip={{ label: 'Pilih Layout Grid & Kelola Workspace', placement: 'bottom' }}
    onclick={() => {
      showMenu = !showMenu;
      if (showMenu) loadWorkspacesList();
    }}
  >
    <LayoutGrid size={13} class="trigger-icon" />
    <span class="trigger-label">
      {#if activeWorkspace}
        {activeWorkspace.name} <small class="layout-badge">({currentLayoutLabel})</small>
      {:else}
        {currentLayoutLabel}
      {/if}
    </span>
    {#if isAutoSaveWorkspace && activeWorkspace}
      <span class="autosave-dot" title="Auto-Save aktif untuk {activeWorkspace.name}"></span>
    {/if}
    <ChevronDown size={11} class="dropdown-chevron {showMenu ? 'open' : ''}" />
  </button>

  {#if showMenu}
    <div class="menu-dropdown obsidian-panel">
      <!-- ─── SEKSI 1: PILIHAN LAYOUT GRID ─── -->
      <div class="section-container">
        <div class="section-title">
          <LayoutGrid size={11} />
          <span>{$tr('TATA LETAK MULTI-CHART', 'TATA LETAK MULTI-CHART', 'MULTI-CHART LAYOUT')}</span>
        </div>
        <div class="grid-options">
          {#each layouts as l}
            {@const IconComponent = l.icon}
            <button
              class="grid-option-card {currentLayout === l.id ? 'active' : ''}"
              use:tooltip={{ label: `Pilih tata letak ${l.label} (${l.desc})`, placement: 'bottom' }}
              onclick={() => handleLayoutSelect(l.id)}
            >
              <div class="grid-icon-wrap">
                <IconComponent size={14} />
              </div>
              <div class="grid-info">
                <span class="grid-name">{l.label}</span>
                <span class="grid-desc">{l.desc}</span>
              </div>
              {#if currentLayout === l.id}
                <div class="active-indicator-pip"></div>
              {/if}
            </button>
          {/each}
        </div>
      </div>

      <div class="divider-line"></div>

      <!-- ─── SEKSI 2: PENGELOLAAN WORKSPACE ─── -->
      <div class="section-container">
        <div class="section-header-flex">
          <div class="section-title">
            <FolderOpen size={11} />
            <span>{$tr('WORKSPACE KESIMPEN', 'WORKSPACE TERORGANISIR', 'SAVED WORKSPACES')}</span>
          </div>
          <div class="header-action-btns">
            <button
              type="button"
              class="new-workspace-btn"
              use:tooltip={{ label: $tr('Mulai lembar kerja baru tanpa workspace lama', 'Mulai lembar kerja baru tanpa keterikatan workspace lama', 'Start a fresh unlinked workspace'), placement: 'bottom' }}
              onclick={handleNewWorkspaceClick}
            >
              <Plus size={10} />
              <span>{$tr('Anyar', 'Baru', 'New')}</span>
            </button>
            <button
              type="button"
              class="autosave-toggle-btn {isAutoSaveWorkspace ? 'active' : ''}"
              use:tooltip={{ label: 'Toggle penyimpanan otomatis ke workspace aktif', placement: 'bottom' }}
              onclick={() => onToggleAutoSaveWorkspace?.()}
            >
              <span class="autosave-indicator {isAutoSaveWorkspace ? 'on' : 'off'}"></span>
              <span>Auto-Save</span>
            </button>
          </div>
        </div>

        <!-- Kartu Workspace Aktif Saat Ini -->
        {#if activeWorkspace}
          <div class="active-workspace-card">
            <div class="active-workspace-top">
              <div class="active-workspace-meta">
                <span class="active-tag">{$tr('URIP', 'AKTIF', 'ACTIVE')}</span>
                <span class="active-name" title={activeWorkspace.name}>{activeWorkspace.name}</span>
              </div>
              <button
                type="button"
                class="unlink-btn"
                onclick={handleNewWorkspaceClick}
                use:tooltip={{ label: $tr('Lepas kaitan dari workspace ini', 'Lepas kaitan dari workspace ini agar tidak menimpanya', 'Unlink from this workspace'), placement: 'left' }}
              >
                <Plus size={10} />
                <span>{$tr('Copot', 'Lepas Tautan', 'Unlink')}</span>
              </button>
            </div>
            <button
              class="quick-overwrite-btn {overwriteFeedback ? 'saved' : ''}"
              onclick={handleOverwriteActive}
              use:tooltip={{ label: $tr('Simpan & timpa ke workspace aktif ini', 'Simpan & timpa perubahan sekarang ke workspace aktif ini', 'Save & overwrite active workspace'), placement: 'left' }}
            >
              {#if overwriteFeedback}
                <Check size={11} />
                <span>{$tr('Wis Kesimpen!', 'Tersimpan!', 'Saved!')}</span>
              {:else}
                <Save size={11} />
                <span>{$tr('Simpen Oprekan', 'Simpan Perubahan', 'Save Changes')}</span>
              {/if}
            </button>
          </div>
        {:else}
          <div class="unlinked-workspace-banner">
            <span class="unlinked-tag">{$tr('LEMBAR KERJA ANYAR', 'LEMBAR KERJA BARU', 'NEW WORKSPACE')}</span>
            <span class="unlinked-hint">{$tr('Oprekan saiki durung nyangkut workspace kesimpen.', 'Perubahan saat ini belum terkait workspace tersimpan.', 'Current layout is not linked to a saved workspace.')}</span>
          </div>
        {/if}

        <!-- Form Simpan Workspace Baru -->
        <div class="workspace-save-form">
          <input
            type="text"
            placeholder={$tr('Ketik jeneng workspace anyar...', 'Simpan nama workspace baru...', 'New workspace name...')}
            bind:value={workspaceNameInput}
            class="workspace-input"
            onkeydown={(e) => {
              if (e.key === 'Enter') handleSaveWorkspace();
            }}
          />
          <button
            onclick={handleSaveWorkspace}
            class="workspace-save-submit"
            use:tooltip={{ label: $tr('Simpan sebagai Workspace Baru', 'Simpan sebagai Workspace Baru', 'Save as New Workspace'), placement: 'bottom' }}
          >
            <Save size={11} />
            <span>{$tr('Simpen', 'Simpan', 'Save')}</span>
          </button>
        </div>

        {#if duplicateTarget}
          <div class="duplicate-warning">
            <span class="duplicate-text">"{duplicateTarget.name}" {$tr('wis ono rek.', 'sudah ada.', 'already exists.')}</span>
            <button
              class="duplicate-overwrite-btn"
              onclick={() => handleConfirmOverwriteDuplicate(duplicateTarget)}
              title={$tr('Timpa data workspace iki', 'Timpa data workspace ini', 'Overwrite workspace')}
            >
              {$tr('Timpa', 'Timpa', 'Overwrite')}
            </button>
          </div>
        {/if}

        <!-- Daftar Workspace Tersimpan -->
        <div class="workspace-list-header">{$tr('Daftar Kesimpen', 'Daftar Tersimpan', 'Saved List')}</div>
        <div class="workspace-list">
          {#if savedWorkspaces.length === 0}
            <div class="workspace-empty">{$tr('Durung ono workspace kesimpen', 'Belum ada workspace tersimpan', 'No saved workspaces yet')}</div>
          {/if}
          {#each savedWorkspaces as w (w.id)}
            <div class="workspace-item {activeWorkspace?.id === w.id ? 'is-active' : ''}">
              <button class="workspace-load-btn" onclick={() => handleLoadWorkspace(w)}>
                <Layers size={11} class="workspace-icon {activeWorkspace?.id === w.id ? 'active-icon' : ''}" />
                <span class="workspace-name">{w.name}</span>
                {#if activeWorkspace?.id === w.id}
                  <span class="active-pill">Aktif</span>
                {/if}
              </button>

              <div class="workspace-actions">
                <button
                  class="workspace-action-btn overwrite {itemOverwriteFeedbackId === w.id ? 'saved' : ''}"
                  aria-label="Timpa {w.name}"
                  use:tooltip={{ label: `Timpa ${w.name} dengan tata letak saat ini`, placement: 'left' }}
                  onclick={() => handleOverwriteItem(w)}
                >
                  {#if itemOverwriteFeedbackId === w.id}
                    <Check size={10} />
                  {:else}
                    <RefreshCw size={10} />
                  {/if}
                </button>

                <button
                  class="workspace-action-btn delete"
                  aria-label="Hapus {w.name}"
                  use:tooltip={{ label: `Hapus ${w.name}`, placement: 'left' }}
                  onclick={() => handleDeleteWorkspace(w.id)}
                >
                  <X size={10} />
                </button>
              </div>
            </div>
          {/each}
        </div>
      </div>
    </div>
  {/if}
</div>

<style>
  .workspace-layout-group {
    position: relative;
    display: flex;
    align-items: center;
  }

  .menu-trigger-btn {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 3px 9px;
    height: 26px;
    background-color: var(--bg-elevated);
    border: none;
    border-radius: var(--radius-sm, 5px);
    color: var(--text-muted);
    font-size: var(--font-size-base, 11px);
    font-weight: 500;
    cursor: pointer;
    transition: background-color 0.14s ease, color 0.14s ease;
    white-space: nowrap;
  }

  .menu-trigger-btn:hover {
    background-color: var(--bg-hover);
    color: var(--text-main);
  }

  .menu-trigger-btn.has-active {
    color: var(--brand-primary);
    background-color: color-mix(in srgb, var(--brand-primary) 14%, transparent);
  }

  .menu-trigger-btn.has-active:hover {
    background-color: color-mix(in srgb, var(--brand-primary) 22%, transparent);
  }

  .trigger-icon {
    color: var(--brand-primary);
    flex-shrink: 0;
  }

  .trigger-label {
    max-width: 140px;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .layout-badge {
    font-size: 10px;
    color: var(--text-dim);
    font-weight: 400;
  }

  .autosave-dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background-color: var(--brand-primary);
    box-shadow: 0 0 6px var(--brand-primary);
    flex-shrink: 0;
  }

  .dropdown-chevron {
    transition: transform 0.15s ease;
    color: var(--text-dim);
  }

  .dropdown-chevron.open {
    transform: rotate(180deg);
  }

  .menu-dropdown {
    position: absolute;
    top: calc(100% + 6px);
    left: 0;
    width: 310px;
    background-color: var(--bg-surface);
    border: 1px solid var(--border-hairline);
    border-radius: var(--radius-sm);
    box-shadow: 0 10px 30px rgba(0, 0, 0, 0.6);
    z-index: 250;
    padding: 8px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .section-container {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .section-header-flex {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .section-title {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 9.5px;
    font-weight: 700;
    letter-spacing: 0.05em;
    color: var(--text-dim);
    text-transform: uppercase;
  }

  .grid-options {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 4px;
  }

  .grid-option-card {
    position: relative;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 8px;
    background-color: var(--bg-base);
    border: 1px solid var(--border-hairline);
    border-radius: var(--radius-xs);
    cursor: pointer;
    text-align: left;
    transition: all 0.12s ease;
  }

  .grid-option-card:hover {
    background-color: var(--bg-hover);
    border-color: var(--border-bright);
  }

  .grid-option-card.active {
    background-color: color-mix(in srgb, var(--brand-primary) 10%, transparent);
    border-color: var(--brand-primary);
  }

  .grid-icon-wrap {
    color: var(--text-muted);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .grid-option-card.active .grid-icon-wrap {
    color: var(--brand-primary);
  }

  .grid-info {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .grid-name {
    font-size: 11px;
    font-weight: 600;
    color: var(--text-main);
    line-height: 1.2;
  }

  .grid-desc {
    font-size: 9px;
    color: var(--text-dim);
    line-height: 1.1;
  }

  .active-indicator-pip {
    position: absolute;
    top: 5px;
    right: 5px;
    width: 4px;
    height: 4px;
    border-radius: 50%;
    background-color: var(--brand-primary);
  }

  .divider-line {
    height: 1px;
    background-color: var(--border-hairline);
    margin: 2px 0;
  }

  .header-action-btns {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .new-workspace-btn {
    display: flex;
    align-items: center;
    gap: 3px;
    padding: 2px 5px;
    background-color: var(--bg-container);
    border: 1px solid var(--border-hairline);
    border-radius: var(--radius-xs);
    font-size: 9px;
    color: var(--text-muted);
    cursor: pointer;
    transition: all 0.12s ease;
  }

  .new-workspace-btn:hover {
    background-color: var(--bg-hover);
    color: var(--text-main);
  }

  .autosave-toggle-btn {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 2px 6px;
    background-color: var(--bg-container);
    border: 1px solid var(--border-hairline);
    border-radius: var(--radius-xs);
    font-size: 9px;
    color: var(--text-muted);
    cursor: pointer;
    transition: all 0.12s ease;
  }

  .autosave-toggle-btn.active {
    border-color: color-mix(in srgb, var(--brand-primary) 40%, transparent);
    color: var(--brand-primary);
  }

  .autosave-indicator {
    width: 5px;
    height: 5px;
    border-radius: 50%;
  }

  .autosave-indicator.on {
    background-color: var(--brand-primary);
    box-shadow: 0 0 5px var(--brand-primary);
  }

  .autosave-indicator.off {
    background-color: var(--text-dim);
  }

  .active-workspace-card {
    background-color: color-mix(in srgb, var(--brand-primary) 8%, transparent);
    border: 1px solid color-mix(in srgb, var(--brand-primary) 28%, transparent);
    border-radius: var(--radius-xs);
    padding: 6px 8px;
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .active-workspace-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .active-workspace-meta {
    display: flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
  }

  .active-tag {
    font-size: 8.5px;
    font-weight: 700;
    padding: 1px 4px;
    background-color: var(--brand-primary);
    color: var(--on-brand-primary, #000000);
    border-radius: 2px;
  }

  .active-name {
    font-size: 11px;
    font-weight: 600;
    color: var(--text-main);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .unlink-btn {
    display: flex;
    align-items: center;
    gap: 2px;
    font-size: 9px;
    color: var(--text-dim);
    background: none;
    border: none;
    cursor: pointer;
    padding: 1px 4px;
    border-radius: var(--radius-xs);
  }

  .unlink-btn:hover {
    color: var(--text-main);
    background-color: rgba(255, 255, 255, 0.05);
  }

  .quick-overwrite-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    padding: 4px;
    background-color: color-mix(in srgb, var(--brand-primary) 14%, transparent);
    border: none;
    color: var(--brand-primary);
    border-radius: var(--radius-xs);
    font-size: 10px;
    font-weight: 600;
    cursor: pointer;
    transition: all 0.12s ease;
  }

  .quick-overwrite-btn:hover {
    background-color: color-mix(in srgb, var(--brand-primary) 22%, transparent);
  }

  .quick-overwrite-btn.saved {
    background-color: var(--brand-primary);
    color: var(--on-brand-primary, #000000);
  }

  .unlinked-workspace-banner {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 5px 7px;
    background-color: var(--bg-base);
    border: 1px dashed var(--border-hairline);
    border-radius: var(--radius-xs);
  }

  .unlinked-tag {
    font-size: 8.5px;
    font-weight: 700;
    color: var(--text-dim);
  }

  .unlinked-hint {
    font-size: 9px;
    color: var(--text-muted);
  }

  .workspace-save-form {
    display: flex;
    gap: 4px;
  }

  .workspace-input {
    flex: 1;
    background-color: var(--bg-base);
    border: 1px solid var(--border-hairline);
    border-radius: var(--radius-xs);
    padding: 4px 6px;
    font-size: 10.5px;
    color: var(--text-main);
    outline: none;
  }

  .workspace-input:focus {
    border-color: var(--brand-primary);
  }

  .workspace-save-submit {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 4px 8px;
    background-color: var(--bg-container);
    border: 1px solid var(--border-hairline);
    border-radius: var(--radius-xs);
    font-size: 10px;
    font-weight: 600;
    color: var(--text-main);
    cursor: pointer;
  }

  .workspace-save-submit:hover {
    background-color: var(--bg-hover);
    border-color: var(--border-bright);
  }

  .duplicate-warning {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 3px 6px;
    background-color: rgba(239, 68, 68, 0.08);
    border: 1px solid rgba(239, 68, 68, 0.3);
    border-radius: var(--radius-xs);
  }

  .duplicate-text {
    font-size: 9.5px;
    color: #ef4444;
  }

  .duplicate-overwrite-btn {
    padding: 2px 5px;
    background-color: #ef4444;
    color: #fff;
    border: none;
    border-radius: 2px;
    font-size: 9px;
    font-weight: 600;
    cursor: pointer;
  }

  .workspace-list-header {
    font-size: 9px;
    font-weight: 700;
    color: var(--text-dim);
    text-transform: uppercase;
    letter-spacing: 0.04em;
    margin-top: 2px;
  }

  .workspace-list {
    max-height: 120px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .workspace-empty {
    font-size: 9.5px;
    color: var(--text-dim);
    text-align: center;
    padding: 8px 0;
  }

  .workspace-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 2px 4px;
    border-radius: var(--radius-xs);
    background-color: var(--bg-base);
    border: 1px solid transparent;
  }

  .workspace-item:hover {
    background-color: var(--bg-hover);
  }

  .workspace-item.is-active {
    border-color: color-mix(in srgb, var(--brand-primary) 28%, transparent);
    background-color: color-mix(in srgb, var(--brand-primary) 8%, transparent);
  }

  .workspace-load-btn {
    display: flex;
    align-items: center;
    gap: 5px;
    background: none;
    border: none;
    color: var(--text-muted);
    font-size: 10.5px;
    cursor: pointer;
    flex: 1;
    text-align: left;
    min-width: 0;
  }

  .workspace-load-btn:hover {
    color: var(--text-main);
  }

  .workspace-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .active-pill {
    font-size: 8px;
    background-color: color-mix(in srgb, var(--brand-primary) 16%, transparent);
    color: var(--brand-primary);
    padding: 1px 3px;
    border-radius: 2px;
  }

  .workspace-actions {
    display: flex;
    align-items: center;
    gap: 2px;
  }

  .workspace-action-btn {
    background: none;
    border: none;
    padding: 2px 3px;
    border-radius: 2px;
    color: var(--text-dim);
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .workspace-action-btn:hover {
    background-color: var(--bg-hover);
    color: var(--text-main);
  }

  .workspace-action-btn.delete:hover {
    color: #ef4444;
  }

  .workspace-action-btn.overwrite.saved {
    color: var(--brand-primary);
  }
</style>
