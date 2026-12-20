<script lang="ts">
  import { Plus, Trash2, Pencil, Check, X, Search, Download } from '@lucide/svelte';
  import {
    searchAiThreads,
    type AiThread,
    type AiThreadSearchHit,
  } from '../../services/aiChatService';
  import { tr } from '../../i18n';

  interface Props {
    threads: AiThread[];
    activeThreadId: string | null;
    activeSymbol: string;
    onSelect: (threadId: string) => void;
    onCreate: () => void;
    onRename: (threadId: string, title: string) => void;
    onDelete: (threadId: string) => void;
    onExport?: (threadId: string) => void;
    onClose: () => void;
  }

  let {
    threads,
    activeThreadId,
    activeSymbol,
    onSelect,
    onCreate,
    onRename,
    onDelete,
    onExport,
    onClose,
  }: Props = $props();

  let onlyActiveSymbol = $state(false);
  let searchQuery = $state('');
  let searchHits = $state<AiThreadSearchHit[] | null>(null);
  let isSearching = $state(false);
  let editingId = $state<string | null>(null);
  let editTitle = $state('');
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;

  $effect(() => {
    const q = searchQuery.trim();
    const symFilter = onlyActiveSymbol && activeSymbol ? activeSymbol : null;
    if (debounceTimer) clearTimeout(debounceTimer);
    if (!q) {
      searchHits = null;
      isSearching = false;
      return;
    }
    isSearching = true;
    debounceTimer = setTimeout(() => {
      void searchAiThreads(q, symFilter)
        .then((hits) => {
          searchHits = hits;
        })
        .catch(() => {
          searchHits = [];
        })
        .finally(() => {
          isSearching = false;
        });
    }, 200);
    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
    };
  });

  const displayItems = $derived.by<Array<{ thread: AiThread; snippet: string }>>(() => {
    if (searchQuery.trim() && searchHits) {
      return searchHits.map((h) => ({ thread: h.thread, snippet: h.matchSnippet }));
    }
    const base =
      onlyActiveSymbol && activeSymbol
        ? threads.filter((th) => (th.symbolHint || '').toUpperCase() === activeSymbol.toUpperCase())
        : threads;
    return base.map((thread) => ({ thread, snippet: '' }));
  });

  function startEdit(th: AiThread) {
    editingId = th.id;
    editTitle = th.title;
  }

  function commitEdit(id: string) {
    const clean = editTitle.trim();
    if (clean) onRename(id, clean);
    editingId = null;
  }
</script>

<div class="thread-drawer">
  <div class="drawer-head">
    <span class="drawer-title">{$tr('Riwayat Rembug', 'Riwayat Rembug', 'Rembug Threads')}</span>
    <div class="drawer-actions">
      <button type="button" class="icon-btn" onclick={onCreate} title={$tr('Anyar', 'Baru', 'New')}>
        <Plus size={14} />
      </button>
      <button type="button" class="icon-btn" onclick={onClose} title={$tr('Tutup', 'Tutup', 'Close')}>
        <X size={14} />
      </button>
    </div>
  </div>

  <div class="search-wrap">
    <Search size={12} />
    <input
      type="text"
      class="search-input"
      bind:value={searchQuery}
      placeholder={$tr('Golek judul utawa isi...', 'Cari judul atau isi...', 'Search title or messages...')}
      aria-label={$tr('Golek thread', 'Cari thread', 'Search threads')}
    />
    {#if searchQuery}
      <button
        type="button"
        class="icon-btn"
        onclick={() => (searchQuery = '')}
        aria-label={$tr('Resiki', 'Bersihkan', 'Clear')}
      >
        <X size={11} />
      </button>
    {/if}
  </div>

  {#if activeSymbol}
    <button
      type="button"
      class="filter-chip"
      class:active={onlyActiveSymbol}
      onclick={() => (onlyActiveSymbol = !onlyActiveSymbol)}
    >
      <span class="mono-nums">{activeSymbol}</span>
      <span>{onlyActiveSymbol ? $tr('Mung simbol iki', 'Hanya simbol ini', 'Active symbol only') : $tr('Kabeh thread', 'Semua thread', 'All threads')}</span>
    </button>
  {/if}

  <div class="thread-list">
    {#if isSearching}
      <div class="empty-list">{$tr('Nggoleki...', 'Mencari...', 'Searching...')}</div>
    {:else if displayItems.length === 0}
      <div class="empty-list">
        {searchQuery.trim()
          ? $tr('Ora ono hasil sing cocok.', 'Tidak ada hasil yang cocok.', 'No matching threads.')
          : $tr('Durung ono obrolan.', 'Belum ada thread.', 'No threads yet.')}
      </div>
    {:else}
      {#each displayItems as item (item.thread.id)}
        {@const th = item.thread}
        <div class="thread-item" class:active={th.id === activeThreadId}>
          {#if editingId === th.id}
            <input
              type="text"
              class="rename-input"
              bind:value={editTitle}
              onkeydown={(e) => {
                if (e.key === 'Enter') commitEdit(th.id);
                if (e.key === 'Escape') editingId = null;
              }}
            />
            <button type="button" class="icon-btn" onclick={() => commitEdit(th.id)} aria-label="Simpan">
              <Check size={12} />
            </button>
          {:else}
            <button type="button" class="thread-select" onclick={() => onSelect(th.id)}>
              <span class="thread-title">{th.title}</span>
              {#if th.symbolHint}
                <span class="thread-meta mono-nums">{th.symbolHint}{th.timeframeHint ? ` · ${th.timeframeHint}` : ''}</span>
              {/if}
              {#if item.snippet}
                <span class="thread-snippet">{item.snippet}</span>
              {/if}
            </button>
            <div class="item-actions">
              {#if onExport}
                <button
                  type="button"
                  class="icon-btn"
                  onclick={() => onExport(th.id)}
                  title={$tr('Ekspor Markdown', 'Ekspor Markdown', 'Export Markdown')}
                  aria-label="Ekspor Markdown"
                >
                  <Download size={11} />
                </button>
              {/if}
              <button type="button" class="icon-btn" onclick={() => startEdit(th)} aria-label="Ganti nama">
                <Pencil size={11} />
              </button>
              <button type="button" class="icon-btn danger" onclick={() => onDelete(th.id)} aria-label="Hapus">
                <Trash2 size={11} />
              </button>
            </div>
          {/if}
        </div>
      {/each}
    {/if}
  </div>
</div>

<style>
  .thread-drawer {
    background: var(--bg-panel);
    padding: 8px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    max-height: 290px;
  }

  .search-wrap {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 3px 7px;
    border-radius: var(--radius-sm, 5px);
    background: var(--bg-surface);
    color: var(--text-muted);
  }
  .search-wrap:focus-within {
    outline: 1.5px solid var(--border-focus);
  }

  .search-input {
    flex: 1;
    min-width: 0;
    border: none;
    background: transparent;
    color: var(--text-main);
    font-size: 11px;
    font-family: var(--font-ui);
    padding: 2px 0;
  }
  .search-input:focus {
    outline: none;
  }

  .thread-snippet {
    font-size: 9.5px;
    color: var(--text-muted);
    opacity: 0.9;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .drawer-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .drawer-title {
    font-size: 11px;
    font-weight: 700;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  .drawer-actions {
    display: flex;
    gap: 4px;
  }

  .filter-chip {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 4px 8px;
    border: none;
    border-radius: var(--radius-sm, 5px);
    background: var(--bg-surface);
    color: var(--text-muted);
    font-size: 10.5px;
    cursor: pointer;
  }
  .filter-chip.active {
    background: color-mix(in srgb, var(--brand-cyan) 14%, var(--bg-elevated));
    color: var(--brand-cyan);
  }

  .thread-list {
    display: flex;
    flex-direction: column;
    gap: 3px;
    overflow-y: auto;
  }

  .empty-list {
    font-size: 11px;
    color: var(--text-muted);
    text-align: center;
    padding: 12px 0;
  }

  .thread-item {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 4px 6px;
    border-radius: var(--radius-sm, 5px);
    background: transparent;
  }
  .thread-item:hover {
    background: var(--bg-hover);
  }
  .thread-item.active {
    background: var(--bg-elevated);
    box-shadow: inset 2.5px 0 0 var(--brand-primary);
  }

  .thread-select {
    flex: 1;
    min-width: 0;
    border: none;
    background: transparent;
    color: var(--text-main);
    text-align: left;
    cursor: pointer;
    padding: 2px 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .thread-title {
    font-size: 11.5px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .thread-meta {
    font-size: 9.5px;
    color: var(--text-muted);
  }

  .item-actions {
    display: flex;
    gap: 2px;
    flex-shrink: 0;
  }

  .rename-input {
    flex: 1;
    min-width: 0;
    background: var(--bg-surface);
    border: none;
    color: var(--text-main);
    font-size: 11.5px;
    padding: 3px 6px;
    border-radius: 4px;
  }
  .rename-input:focus {
    outline: 1.5px solid var(--border-focus);
  }

  .icon-btn {
    background: transparent;
    border: none;
    color: var(--text-muted);
    cursor: pointer;
    padding: 3px;
    border-radius: 4px;
    display: flex;
    align-items: center;
  }
  .icon-btn:hover {
    background: var(--bg-elevated);
    color: var(--text-main);
  }
  .icon-btn.danger:hover {
    color: var(--bear-color);
  }
  .icon-btn:focus-visible {
    outline: 1.5px solid var(--border-focus);
  }
</style>
