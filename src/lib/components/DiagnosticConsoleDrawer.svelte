<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import {
    Terminal,
    X,
    Copy,
    Check,
    FolderOpen,
    Trash2,
    ChevronRight,
    ChevronDown,
    HardDrive,
  } from '@lucide/svelte';
  import {
    diagnosticLogger,
    type DiagnosticLogEntry,
    type DiagnosticLogSnapshot,
  } from '../services/diagnosticLogService';
  import { sharedSeriesCachePool, type SeriesCacheStats } from '../services/seriesCachePool';
  import { isTauriEnvironment } from '../utils/tauriEnv';
  import { tooltip } from '../services/tooltipService';
  import { tr } from '../i18n';

  interface Props {
    onClose: () => void;
  }

  let { onClose }: Props = $props();

  type FilterMode = 'all' | 'error' | 'warn' | 'info' | 'disk';

  let snap = $state<DiagnosticLogSnapshot>(diagnosticLogger.getSnapshot());
  let cacheStats = $state<SeriesCacheStats>(sharedSeriesCachePool.getStats());
  let filter = $state<FilterMode>('all');
  let expandedIds = $state<Record<string, boolean>>({});
  let copied = $state(false);
  let diskLines = $state<string[]>([]);
  let isLoadingDisk = $state(false);
  let isTauri = $state(false);
  let copyTimer: ReturnType<typeof setTimeout> | null = null;

  onMount(() => {
    isTauri = isTauriEnvironment();
    cacheStats = sharedSeriesCachePool.getStats();
    const unsub = diagnosticLogger.subscribe((next) => {
      snap = next;
      cacheStats = sharedSeriesCachePool.getStats();
    });
    return () => {
      unsub();
      if (copyTimer) clearTimeout(copyTimer);
    };
  });

  onDestroy(() => {
    if (copyTimer) clearTimeout(copyTimer);
  });

  const filteredEntries = $derived.by<DiagnosticLogEntry[]>(() => {
    if (filter === 'all') return snap.entries;
    if (filter === 'error') return snap.entries.filter((e) => e.level === 'error');
    if (filter === 'warn') return snap.entries.filter((e) => e.level === 'warn');
    if (filter === 'info') {
      return snap.entries.filter((e) => e.level === 'info' || e.level === 'success');
    }
    return [];
  });

  function hasDetails(entry: DiagnosticLogEntry): boolean {
    return Boolean(
      entry.stack ||
        entry.context ||
        (entry.breadcrumbs && entry.breadcrumbs.length > 0)
    );
  }

  function toggleExpand(id: string) {
    expandedIds = { ...expandedIds, [id]: !expandedIds[id] };
  }

  function handleWindowKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    }
  }

  async function switchFilter(next: FilterMode) {
    filter = next;
    if (next === 'disk' && isTauri) {
      isLoadingDisk = true;
      try {
        await diagnosticLogger.flushToBackend();
        diskLines = await diagnosticLogger.readRecentDiskLogs(150);
      } finally {
        isLoadingDisk = false;
      }
    }
  }

  async function handleCopyBundle() {
    const bundle = diagnosticLogger.buildDiagnosticBundle(50);
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(bundle);
        copied = true;
        if (copyTimer) clearTimeout(copyTimer);
        copyTimer = setTimeout(() => {
          copied = false;
        }, 1800);
      } catch {
        // Abaikan kegagalan izin clipboard
      }
    }
  }

  async function handleOpenFolder() {
    await diagnosticLogger.openLogFolder();
  }

  async function handleClear() {
    await diagnosticLogger.clearAll(filter === 'disk');
    if (filter === 'disk') {
      diskLines = [];
    }
    expandedIds = {};
  }
</script>

<svelte:window onkeydown={handleWindowKeydown} />

<div
  class="console-drawer obsidian-panel"
  role="region"
  aria-label={$tr('Diagnostik Terminal & Log Runtime', 'Diagnostik Terminal & Log Runtime', 'Terminal Diagnostics & Runtime Logs')}
>
  <div class="drawer-header">
    <div class="drawer-left">
      <div class="drawer-title">
        <Terminal size={13} class="text-bull" />
        <span>{$tr('Log Runtime & Diagnostik', 'Log Runtime & Diagnostik', 'Runtime & Diagnostic Logs')}</span>
        <span class="log-badge mono-nums">{snap.entries.length}</span>
      </div>

      <span
        class="cache-stats-pill mono-nums"
        use:tooltip={{
          label: $tr(
            `Pool cache seri: ${cacheStats.entries} entri, ${cacheStats.totalBars} bar, hit ${cacheStats.hits}, miss ${cacheStats.misses}, eviksi ${cacheStats.evictions}, in-flight ${cacheStats.inFlightCount}`,
            `Pool cache seri: ${cacheStats.entries} entri, ${cacheStats.totalBars} bar, hit ${cacheStats.hits}, miss ${cacheStats.misses}, eviksi ${cacheStats.evictions}, in-flight ${cacheStats.inFlightCount}`,
            `Series cache pool: ${cacheStats.entries} entries, ${cacheStats.totalBars} bars, ${cacheStats.hits} hits, ${cacheStats.misses} misses, ${cacheStats.evictions} evictions, ${cacheStats.inFlightCount} in-flight`
          ),
          placement: 'top'
        }}
      >
        Cache {cacheStats.entries} · {cacheStats.totalBars}b · H{cacheStats.hits}/M{cacheStats.misses} · E{cacheStats.evictions}
      </span>

      <div class="filter-pills" role="tablist" aria-label={$tr('Filter level log', 'Filter level log', 'Filter log level')}>
        <button
          type="button"
          role="tab"
          aria-selected={filter === 'all'}
          class="filter-btn {filter === 'all' ? 'active' : ''}"
          onclick={() => switchFilter('all')}
        >{$tr('Kabeh', 'Semua', 'All')}</button>
        <button
          type="button"
          role="tab"
          aria-selected={filter === 'error'}
          class="filter-btn err {filter === 'error' ? 'active' : ''}"
          onclick={() => switchFilter('error')}
        >
          <span>Error</span>
          {#if snap.errorCount > 0}
            <span class="cnt-pill err mono-nums">{snap.errorCount}</span>
          {/if}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={filter === 'warn'}
          class="filter-btn warn {filter === 'warn' ? 'active' : ''}"
          onclick={() => switchFilter('warn')}
        >
          <span>Warn</span>
          {#if snap.warnCount > 0}
            <span class="cnt-pill warn mono-nums">{snap.warnCount}</span>
          {/if}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={filter === 'info'}
          class="filter-btn {filter === 'info' ? 'active' : ''}"
          onclick={() => switchFilter('info')}
        >Info</button>
        {#if isTauri}
          <button
            type="button"
            role="tab"
            aria-selected={filter === 'disk'}
            class="filter-btn {filter === 'disk' ? 'active' : ''}"
            use:tooltip={{ label: $tr('Waca berkas log nang disk (kalebu sesi sakdurunge)', 'Baca berkas log tersimpan (termasuk sesi sebelum restart)', 'Read saved disk log files (including prior sessions)'), placement: 'top' }}
            onclick={() => switchFilter('disk')}
          >
            <HardDrive size={10} />
            <span>{$tr('Berkas Log', 'Disk Log', 'Disk Log')}</span>
          </button>
        {/if}
      </div>
    </div>

    <div class="drawer-actions">
      <button
        type="button"
        class="action-btn {copied ? 'copied' : ''}"
        use:tooltip={{ label: $tr('Salin paket diagnostik + stack trace + breadcrumbs', 'Salin laporan diagnostik + stack trace + breadcrumbs', 'Copy diagnostic report + stack trace + breadcrumbs'), placement: 'top' }}
        onclick={handleCopyBundle}
      >
        {#if copied}
          <Check size={11} />
          <span>{$tr('Kesalin', 'Tersalin', 'Copied')}</span>
        {:else}
          <Copy size={11} />
          <span>{$tr('Salin Diagnostik', 'Salin Diagnostik', 'Copy Diagnostics')}</span>
        {/if}
      </button>

      {#if isTauri}
        <button
          type="button"
          class="action-btn"
          use:tooltip={{ label: $tr('Bukak folder berkas log lokal', 'Buka folder berkas log lokal di File Manager', 'Open local log folder in File Manager'), placement: 'top' }}
          onclick={handleOpenFolder}
        >
          <FolderOpen size={11} />
          <span>{$tr('Folder Log', 'Folder Log', 'Log Folder')}</span>
        </button>
      {/if}

      <button
        type="button"
        class="action-btn"
        aria-label={$tr('Resiki log', 'Bersihkan log', 'Clear logs')}
        use:tooltip={{ label: filter === 'disk' ? $tr('Busak berkas log nang disk', 'Hapus berkas log di disk', 'Clear disk log files') : $tr('Resiki log sesi iki', 'Bersihkan log sesi ini', 'Clear current session logs'), placement: 'top' }}
        onclick={handleClear}
      >
        <Trash2 size={11} />
      </button>

      <button
        type="button"
        class="btn-close-drawer"
        aria-label={$tr('Tutup Console Drawer', 'Tutup Console Drawer', 'Close Console Drawer')}
        use:tooltip={{ label: $tr('Tutup Console Drawer', 'Tutup Console Drawer', 'Close Console Drawer'), commandId: 'toggle-console', placement: 'left' }}
        onclick={onClose}
      >
        <X size={14} />
      </button>
    </div>
  </div>

  <div class="drawer-content">
    {#if filter === 'disk'}
      {#if isLoadingDisk}
        <div class="empty-msg">{$tr('Njupuk berkas log lokal...', 'Memuat berkas log lokal...', 'Loading local log files...')}</div>
      {:else if diskLines.length === 0}
        <div class="empty-msg">{$tr('Durung ono berkas log nang disk.', 'Belum ada berkas log tersimpan di disk.', 'No saved log files on disk yet.')}</div>
      {:else}
        {#each diskLines as line}
          <div class="disk-line mono-nums {line.includes('[ERROR]') ? 'error' : line.includes('[WARN]') ? 'warn' : ''}">
            {line}
          </div>
        {/each}
      {/if}
    {:else if filteredEntries.length === 0}
      <div class="empty-msg">{$tr('Ora ono log nang filter iki.', 'Tidak ada log pada filter ini.', 'No logs matching this filter.')}</div>
    {:else}
      {#each filteredEntries as item (item.id)}
        {@const expandable = hasDetails(item)}
        {@const expanded = Boolean(expandedIds[item.id])}
        <div class="log-entry {item.level}">
          <div class="log-row">
            {#if expandable}
              <button
                type="button"
                class="expand-btn"
                aria-label={$tr('Bukak detail diagnostik', 'Tampilkan detail diagnostik', 'Toggle diagnostic details')}
                aria-expanded={expanded}
                onclick={() => toggleExpand(item.id)}
              >
                {#if expanded}
                  <ChevronDown size={11} />
                {:else}
                  <ChevronRight size={11} />
                {/if}
              </button>
            {:else}
              <span class="expand-spacer"></span>
            {/if}
            <span class="log-ts mono-nums">[{item.time}]</span>
            <span class="log-src mono-nums">{item.source}</span>
            <span class="log-text">{item.message}</span>
            {#if item.count && item.count > 1}
              <span class="repeat-badge mono-nums">x{item.count}</span>
            {/if}
          </div>

          {#if expandable && expanded}
            <div class="log-details">
              {#if item.context}
                <div class="detail-block">
                  <span class="detail-label">Context:</span>
                  <code class="mono-nums">{JSON.stringify(item.context)}</code>
                </div>
              {/if}
              {#if item.breadcrumbs && item.breadcrumbs.length > 0}
                <div class="detail-block">
                  <span class="detail-label">Breadcrumbs ({item.breadcrumbs.length}):</span>
                  <ul class="crumb-list mono-nums">
                    {#each item.breadcrumbs as crumb}
                      <li>{crumb}</li>
                    {/each}
                  </ul>
                </div>
              {/if}
              {#if item.stack}
                <div class="detail-block">
                  <span class="detail-label">Stack Trace:</span>
                  <pre class="stack-pre mono-nums">{item.stack}</pre>
                </div>
              {/if}
            </div>
          {/if}
        </div>
      {/each}
    {/if}
  </div>
</div>

<style>
  .console-drawer {
    position: absolute;
    bottom: 26px;
    left: 0;
    right: 0;
    height: 220px;
    background-color: var(--bg-panel);
    box-shadow: 0 -8px 24px rgba(0, 0, 0, 0.55);
    z-index: 45;
    display: flex;
    flex-direction: column;
    gap: 2px;
    background-clip: padding-box;
    animation: slideUp 0.15s ease-out;
  }

  @keyframes slideUp {
    from {
      opacity: 0;
      transform: translateY(6px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  .drawer-header {
    min-height: 30px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 3px 10px;
    background-color: var(--bg-container);
    flex-shrink: 0;
  }

  .drawer-left {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    overflow-x: auto;
  }

  .drawer-title {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: var(--font-size-base, 11px);
    font-weight: 700;
    color: var(--text-main);
    white-space: nowrap;
  }

  .log-badge {
    font-size: var(--font-size-xs, 9px);
    color: var(--text-muted);
    background-color: var(--bg-elevated);
    padding: 1px 5px;
    border-radius: var(--radius-xs, 4px);
  }

  .cache-stats-pill {
    font-size: var(--font-size-xs, 9px);
    color: var(--text-muted);
    background-color: var(--bg-base);
    padding: 1px 6px;
    border-radius: var(--radius-xs, 4px);
    white-space: nowrap;
    flex-shrink: 0;
  }

  .filter-pills {
    display: inline-flex;
    align-items: center;
    gap: 3px;
  }

  .filter-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 7px;
    border: none;
    border-radius: var(--radius-xs, 4px);
    background: transparent;
    color: var(--text-muted);
    font-size: var(--font-size-sm, 10px);
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
  }

  .filter-btn:hover {
    background: var(--bg-hover);
    color: var(--text-main);
  }

  .filter-btn.active {
    background: var(--bg-elevated);
    color: var(--text-main);
  }

  .filter-btn.err.active {
    color: var(--bear-color, #ef4444);
  }

  .filter-btn.warn.active {
    color: var(--status-warn, #f59e0b);
  }

  .cnt-pill {
    padding: 0 4px;
    border-radius: 3px;
    font-size: var(--font-size-xs, 9px);
    font-weight: 800;
  }

  .cnt-pill.err {
    background: color-mix(in srgb, var(--bear-color, #ef4444) 20%, transparent);
    color: var(--bear-color, #ef4444);
  }

  .cnt-pill.warn {
    background: color-mix(in srgb, var(--status-warn, #f59e0b) 20%, transparent);
    color: var(--status-warn, #f59e0b);
  }

  .drawer-actions {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    flex-shrink: 0;
  }

  .action-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 3px 8px;
    border: none;
    border-radius: var(--radius-xs, 4px);
    background: var(--bg-elevated);
    color: var(--text-muted);
    font-size: var(--font-size-sm, 10px);
    font-weight: 600;
    cursor: pointer;
  }

  .action-btn:hover {
    background: var(--bg-hover);
    color: var(--text-main);
  }

  .action-btn.copied {
    color: var(--bull-color);
  }

  .btn-close-drawer {
    background: none;
    border: none;
    color: var(--text-muted);
    cursor: pointer;
    padding: 3px;
    border-radius: var(--radius-xs, 4px);
    display: flex;
  }

  .btn-close-drawer:hover {
    background: var(--bg-hover);
    color: var(--text-main);
  }

  .drawer-content {
    flex: 1;
    overflow-y: auto;
    padding: 6px 10px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: var(--font-size-sm, 10px);
  }

  .empty-msg {
    padding: 16px 8px;
    color: var(--text-muted);
    font-size: var(--font-size-base, 11px);
  }

  .log-entry {
    display: flex;
    flex-direction: column;
    border-radius: 3px;
  }

  .log-row {
    display: flex;
    align-items: flex-start;
    gap: 6px;
    line-height: 1.45;
    padding: 1px 2px;
  }

  .expand-btn {
    border: none;
    background: transparent;
    color: var(--text-muted);
    padding: 1px;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    flex-shrink: 0;
  }

  .expand-btn:hover {
    color: var(--text-main);
  }

  .expand-spacer {
    width: 13px;
    flex-shrink: 0;
  }

  .log-ts {
    color: var(--text-dim);
    flex-shrink: 0;
  }

  .log-src {
    padding: 0 5px;
    border-radius: 3px;
    background: var(--bg-base);
    color: var(--text-muted);
    font-size: var(--font-size-xs, 9px);
    flex-shrink: 0;
  }

  .log-text {
    word-break: break-word;
  }

  .log-entry.info .log-text {
    color: var(--text-muted);
  }

  .log-entry.success .log-text {
    color: var(--bull-color);
  }

  .log-entry.warn .log-text {
    color: var(--status-warn, #f59e0b);
  }

  .log-entry.error .log-text {
    color: var(--bear-color, #ef4444);
  }

  .repeat-badge {
    padding: 0 5px;
    border-radius: 3px;
    background: color-mix(in srgb, var(--bear-color, #ef4444) 18%, transparent);
    color: var(--bear-color, #ef4444);
    font-size: var(--font-size-xs, 9px);
    font-weight: 800;
    flex-shrink: 0;
  }

  .log-details {
    margin: 2px 0 4px 20px;
    padding: 6px 8px;
    border-radius: var(--radius-xs, 4px);
    background: var(--bg-base);
    display: flex;
    flex-direction: column;
    gap: 5px;
    color: var(--text-muted);
  }

  .detail-block {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .detail-label {
    font-size: var(--font-size-xs, 9px);
    font-weight: 700;
    color: var(--text-muted);
    text-transform: uppercase;
  }

  .crumb-list {
    margin: 0;
    padding-left: 14px;
    font-size: var(--font-size-sm, 10px);
    line-height: 1.4;
  }

  .stack-pre {
    margin: 0;
    white-space: pre-wrap;
    word-break: break-word;
    font-size: var(--font-size-sm, 10px);
    line-height: 1.4;
    color: var(--text-main);
    max-height: 120px;
    overflow-y: auto;
  }

  .disk-line {
    white-space: pre-wrap;
    word-break: break-word;
    line-height: 1.4;
    color: var(--text-muted);
  }

  .disk-line.error {
    color: var(--bear-color, #ef4444);
  }

  .disk-line.warn {
    color: var(--status-warn, #f59e0b);
  }

  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after {
      animation-duration: 0.01ms !important;
      animation-iteration-count: 1 !important;
      transition-duration: 0.01ms !important;
      scroll-behavior: auto !important;
    }
  }
</style>
