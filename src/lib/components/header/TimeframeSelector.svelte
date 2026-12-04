<script lang="ts">
  import { Plus, Clock, X, Star, Trash2, RotateCcw } from '@lucide/svelte';
  import type { Timeframe } from '../../types/market';
  import {
    isSubMinuteTimeframe,
    sortTimeframes,
    supportsSubMinuteTimeframe,
  } from '../../utils/timeframeAdapter';
  import { tr } from '../../i18n';
  import { tooltip } from '../../services/tooltipService';

  interface Props {
    activeTimeframe: Timeframe;
    activeProviderId?: string;
    favoriteTimeframes?: Timeframe[];
    customTimeframes?: string[];
    onTimeframeChange: (tf: Timeframe) => void;
    onFavoriteTimeframesChange?: (tfs: Timeframe[]) => void;
    onCustomTimeframesChange?: (customs: string[]) => void;
  }

  let {
    activeTimeframe,
    activeProviderId = 'binance',
    favoriteTimeframes = ['1m', '5m', '15m', '1h', '4h', '1D'],
    customTimeframes = [],
    onTimeframeChange,
    onFavoriteTimeframesChange,
    onCustomTimeframesChange
  }: Props = $props();

  const sortedFavoriteTimeframes = $derived(sortTimeframes(favoriteTimeframes));
  const isSubMinuteSupported = $derived(supportsSubMinuteTimeframe(activeProviderId));

  const STANDARD_TIMEFRAME_GROUPS = $derived([
    {
      group: $tr('Detik', 'Detik', 'Seconds'),
      isSubMinuteGroup: true,
      items: [
        { id: '1s', label: '1s', desc: $tr('1 Detik', '1 Detik', '1 Second') },
        { id: '5s', label: '5s', desc: $tr('5 Detik', '5 Detik', '5 Seconds') },
        { id: '15s', label: '15s', desc: $tr('15 Detik', '15 Detik', '15 Seconds') },
        { id: '30s', label: '30s', desc: $tr('30 Detik', '30 Detik', '30 Seconds') },
      ],
    },
    {
      group: $tr('Menit', 'Menit', 'Minutes'),
      isSubMinuteGroup: false,
      items: [
        { id: '1m', label: '1m', desc: $tr('1 Menit', '1 Menit', '1 Minute') },
        { id: '3m', label: '3m', desc: $tr('3 Menit', '3 Menit', '3 Minutes') },
        { id: '5m', label: '5m', desc: $tr('5 Menit', '5 Menit', '5 Minutes') },
        { id: '15m', label: '15m', desc: $tr('15 Menit', '15 Menit', '15 Minutes') },
        { id: '30m', label: '30m', desc: $tr('30 Menit', '30 Menit', '30 Minutes') },
        { id: '45m', label: '45m', desc: $tr('45 Menit', '45 Menit', '45 Minutes') },
      ],
    },
    {
      group: $tr('Jam', 'Jam', 'Hours'),
      isSubMinuteGroup: false,
      items: [
        { id: '1h', label: '1h', desc: $tr('1 Jam', '1 Jam', '1 Hour') },
        { id: '2h', label: '2h', desc: $tr('2 Jam', '2 Jam', '2 Hours') },
        { id: '4h', label: '4h', desc: $tr('4 Jam', '4 Jam', '4 Hours') },
        { id: '6h', label: '6h', desc: $tr('6 Jam', '6 Jam', '6 Hours') },
        { id: '12h', label: '12h', desc: $tr('12 Jam', '12 Jam', '12 Hours') },
      ],
    },
    {
      group: $tr('Dino & Minggu', 'Hari & Pekan', 'Days & Weeks'),
      isSubMinuteGroup: false,
      items: [
        { id: '1D', label: '1D', desc: $tr('1 Dino', '1 Hari', '1 Day') },
        { id: '1W', label: '1W', desc: $tr('1 Minggu', '1 Pekan', '1 Week') },
        { id: '1M', label: '1M', desc: $tr('1 Sasi', '1 Bulan', '1 Month') },
      ],
    },
  ]);

  let showTimeframeEditor = $state(false);
  let customTfNumber = $state<string | number>('');
  let customTfUnit = $state<'s' | 'm' | 'h' | 'D'>('m');

  $effect(() => {
    if (!isSubMinuteSupported && customTfUnit === 's') {
      customTfUnit = 'm';
    }
  });

  function toggleFavoriteTimeframe(tf: Timeframe) {
    if (favoriteTimeframes.includes(tf)) {
      if (favoriteTimeframes.length <= 1) return; // Sisakan minimal 1 favorit
      const updated = favoriteTimeframes.filter((t) => t !== tf);
      onFavoriteTimeframesChange?.(updated);
    } else {
      const updated = [...favoriteTimeframes, tf];
      onFavoriteTimeframesChange?.(updated);
    }
  }

  function handleAddCustomTimeframe(e?: Event) {
    e?.preventDefault();
    const num = parseInt(String(customTfNumber).trim(), 10);
    if (isNaN(num) || num <= 0) return;
    if (customTfUnit === 's' && !isSubMinuteSupported) return;
    const newTf = `${num}${customTfUnit}`;

    if (!customTimeframes.includes(newTf)) {
      const updatedCustoms = [...customTimeframes, newTf];
      onCustomTimeframesChange?.(updatedCustoms);
    }
    if (!favoriteTimeframes.includes(newTf)) {
      const updatedFavs = [...favoriteTimeframes, newTf];
      onFavoriteTimeframesChange?.(updatedFavs);
    }
    customTfNumber = '';
    onTimeframeChange(newTf);
  }

  function handleRemoveCustomTimeframe(tf: string) {
    const updatedCustoms = customTimeframes.filter((t) => t !== tf);
    const updatedFavs = favoriteTimeframes.filter((t) => t !== tf);
    onCustomTimeframesChange?.(updatedCustoms);
    onFavoriteTimeframesChange?.(updatedFavs);
  }

  function handleResetDefaultTimeframes() {
    const def: Timeframe[] = ['1m', '5m', '15m', '1h', '4h', '1D'];
    onFavoriteTimeframesChange?.(def);
  }

  function handleGlobalClick(e: MouseEvent) {
    if (!showTimeframeEditor) return;
    const target = e.target as HTMLElement | null;
    if (target && !target.closest('.timeframe-section')) {
      showTimeframeEditor = false;
    }
  }

  function handleGlobalKeyDown(e: KeyboardEvent) {
    if (e.key === 'Escape' && showTimeframeEditor) {
      showTimeframeEditor = false;
    }
  }
</script>

<svelte:window onclick={handleGlobalClick} onkeydown={handleGlobalKeyDown} />

<div class="timeframe-section">
  <div class="timeframe-bar">
    {#each sortedFavoriteTimeframes as tf}
      {@const isBlockedSubMin = isSubMinuteTimeframe(tf) && !isSubMinuteSupported}
      <button
        class="tf-btn mono-nums {activeTimeframe === tf ? 'active' : ''} {isBlockedSubMin ? 'subminute-disabled' : ''}"
        disabled={isBlockedSubMin}
        use:tooltip={{
          label: isBlockedSubMin
            ? $tr('Timeframe detik mung didhukung Binance & Hyperliquid', 'Timeframe detik hanya didukung Binance & Hyperliquid', 'Sub-minute timeframes are only supported on Binance & Hyperliquid')
            : $tr(`Ganti timeframe ke ${tf}`, `Ganti timeframe ke ${tf}`, `Switch timeframe to ${tf}`),
          placement: 'bottom',
        }}
        onclick={() => onTimeframeChange(tf)}
      >
        {tf}
      </button>
    {/each}

    <!-- Smart Active Indicator jika timeframe aktif tidak ada di daftar favorit -->
    {#if !favoriteTimeframes.includes(activeTimeframe)}
      <button
        class="tf-btn mono-nums active temporary"
        title="Timeframe aktif saat ini ({activeTimeframe}) - Belum disematkan"
        onclick={() => onTimeframeChange(activeTimeframe)}
      >
        {activeTimeframe}
      </button>
    {/if}

    <!-- Tombol Plus / Kelola Timeframe -->
    <button
      class="tf-add-btn {showTimeframeEditor ? 'active' : ''}"
      aria-label="Kelola Timeframe & Favorit"
      use:tooltip={{ label: 'Kelola Timeframe & Favorit', keys: ['0-9'], placement: 'bottom' }}
      onclick={(e) => {
        e.stopPropagation();
        showTimeframeEditor = !showTimeframeEditor;
      }}
    >
      <Plus size={11} />
    </button>
  </div>

  <!-- Popover Dropdown Kelola Timeframe & Favorit (Obsidian Precision) -->
  {#if showTimeframeEditor}
    <div class="tf-dropdown obsidian-panel" onclick={(e) => e.stopPropagation()}>
      <!-- Header Popover -->
      <div class="tf-popover-header">
        <div class="header-left">
          <Clock size={12} class="brand-accent-icon" />
          <span class="popover-title">Timeframe & Favorit</span>
        </div>
        <div class="header-right">
          <span class="tf-count-badge">{favoriteTimeframes.length} Favorit</span>
          <button
            class="icon-close-btn"
            title="Tutup (Esc)"
            onclick={() => (showTimeframeEditor = false)}
          >
            <X size={12} />
          </button>
        </div>
      </div>

      <!-- Daftar Kategori Timeframe Standar -->
      <div class="tf-scroll-list">
        {#each STANDARD_TIMEFRAME_GROUPS as group}
          {@const groupBlocked = group.isSubMinuteGroup && !isSubMinuteSupported}
          <div class="tf-group-block">
            <div class="tf-group-header">
              <span class="tf-group-label">{group.group.toUpperCase()}</span>
              {#if groupBlocked}
                <span class="tf-provider-hint" title={$tr('Timeframe detik mung didhukung Binance & Hyperliquid', 'Timeframe detik hanya didukung Binance & Hyperliquid', 'Sub-minute timeframes are only supported on Binance & Hyperliquid')}>
                  {$tr('Binance / Hyperliquid wae', 'Khusus Binance / Hyperliquid', 'Binance / Hyperliquid only')}
                </span>
              {/if}
            </div>
            <div class="tf-group-items">
              {#each group.items as item}
                {@const isStarred = favoriteTimeframes.includes(item.id)}
                {@const isCurrent = activeTimeframe === item.id}
                {@const itemDisabled = isSubMinuteTimeframe(item.id) && !isSubMinuteSupported}
                <div class="tf-row {isCurrent ? 'active-row' : ''} {itemDisabled ? 'disabled-row' : ''}">
                  <button
                    class="tf-row-select"
                    disabled={itemDisabled}
                    title={itemDisabled
                      ? $tr('Timeframe detik mung didhukung Binance & Hyperliquid', 'Timeframe detik hanya didukung Binance & Hyperliquid', 'Sub-minute timeframes are only supported on Binance & Hyperliquid')
                      : $tr(`Ganti nang ${item.label} (${item.desc})`, `Ganti ke ${item.label} (${item.desc})`, `Switch to ${item.label} (${item.desc})`)}
                    onclick={() => {
                      if (itemDisabled) return;
                      onTimeframeChange(item.id);
                      showTimeframeEditor = false;
                    }}
                  >
                    <span class="tf-pill-id mono-nums {isCurrent ? 'current-tf' : ''}">
                      {item.label}
                    </span>
                    <span class="tf-row-desc">{item.desc}</span>
                  </button>
                  <button
                    class="tf-star-toggle {isStarred ? 'starred' : ''}"
                    title={isStarred ? $tr('Busek teko bilah nduwur', 'Hapus dari bilah atas', 'Remove from top bar') : $tr('Sematno nang bilah nduwur', 'Sematkan ke bilah atas', 'Pin to top bar')}
                    onclick={() => toggleFavoriteTimeframe(item.id)}
                  >
                    <Star
                      size={11}
                      fill={isStarred ? '#f59e0b' : 'none'}
                      color={isStarred ? '#f59e0b' : 'currentColor'}
                    />
                  </button>
                </div>
              {/each}
            </div>
          </div>
        {/each}

        <!-- Kategori Kustom Jika Ada -->
        {#if customTimeframes && customTimeframes.length > 0}
          <div class="tf-group-block">
            <span class="tf-group-label">{$tr('KUSTOM PANGANGGO', 'KUSTOM PENGGUNA', 'CUSTOM')}</span>
            <div class="tf-group-items">
              {#each customTimeframes as ctf}
                {@const isStarred = favoriteTimeframes.includes(ctf)}
                {@const isCurrent = activeTimeframe === ctf}
                {@const customDisabled = isSubMinuteTimeframe(ctf) && !isSubMinuteSupported}
                <div class="tf-row {isCurrent ? 'active-row' : ''} {customDisabled ? 'disabled-row' : ''}">
                  <button
                    class="tf-row-select"
                    disabled={customDisabled}
                    title={customDisabled
                      ? $tr('Timeframe detik mung didhukung Binance & Hyperliquid', 'Timeframe detik hanya didukung Binance & Hyperliquid', 'Sub-minute timeframes are only supported on Binance & Hyperliquid')
                      : $tr(`Ganti nang ${ctf}`, `Ganti ke ${ctf}`, `Switch to ${ctf}`)}
                    onclick={() => {
                      if (customDisabled) return;
                      onTimeframeChange(ctf);
                      showTimeframeEditor = false;
                    }}
                  >
                    <span class="tf-pill-id mono-nums {isCurrent ? 'current-tf' : ''}">
                      {ctf}
                    </span>
                    <span class="tf-row-desc">{$tr('Interval Kustom', 'Interval Kustom', 'Custom Interval')}</span>
                  </button>
                  <button
                    class="tf-star-toggle {isStarred ? 'starred' : ''}"
                    title={isStarred ? 'Hapus dari bilah atas' : 'Sematkan ke bilah atas'}
                    onclick={() => toggleFavoriteTimeframe(ctf)}
                  >
                    <Star
                      size={11}
                      fill={isStarred ? '#f59e0b' : 'none'}
                      color={isStarred ? '#f59e0b' : 'currentColor'}
                    />
                  </button>
                  <button
                    class="tf-del-btn"
                    title="Hapus timeframe kustom"
                    onclick={() => handleRemoveCustomTimeframe(ctf)}
                  >
                    <Trash2 size={10} />
                  </button>
                </div>
              {/each}
            </div>
          </div>
        {/if}
      </div>

      <!-- Form Tambah Timeframe Kustom Baru -->
      <div class="tf-custom-builder">
        <span class="sub-label">{$tr('Gawe Timeframe Anyar:', 'Buat Timeframe Baru:', 'Create Custom Timeframe:')}</span>
        <form class="custom-builder-form" onsubmit={handleAddCustomTimeframe}>
          <input
            type="number"
            min="1"
            max="1000"
            placeholder={$tr('Angka...', 'Nilai...', 'Value...')}
            bind:value={customTfNumber}
            class="custom-num-input mono-nums"
          />
          <div class="unit-selector">
            <button
              type="button"
              class="unit-btn {customTfUnit === 's' ? 'active' : ''}"
              disabled={!isSubMinuteSupported}
              title={!isSubMinuteSupported
                ? $tr('Timeframe detik mung didhukung Binance & Hyperliquid', 'Timeframe detik hanya didukung Binance & Hyperliquid', 'Sub-minute timeframes are only supported on Binance & Hyperliquid')
                : $tr('Satuan Detik', 'Satuan Detik', 'Seconds')}
              onclick={() => (customTfUnit = 's')}
            >
              {$tr('Detik', 'Detik', 'Sec')}
            </button>
            <button
              type="button"
              class="unit-btn {customTfUnit === 'm' ? 'active' : ''}"
              onclick={() => (customTfUnit = 'm')}
            >
              {$tr('Menit', 'Menit', 'Min')}
            </button>
            <button
              type="button"
              class="unit-btn {customTfUnit === 'h' ? 'active' : ''}"
              onclick={() => (customTfUnit = 'h')}
            >
              {$tr('Jam', 'Jam', 'Hr')}
            </button>
            <button
              type="button"
              class="unit-btn {customTfUnit === 'D' ? 'active' : ''}"
              onclick={() => (customTfUnit = 'D')}
            >
              {$tr('Dino', 'Hari', 'Day')}
            </button>
          </div>
          <button
            type="submit"
            class="custom-add-submit-btn"
            disabled={!customTfNumber || Number(customTfNumber) <= 0 || (customTfUnit === 's' && !isSubMinuteSupported)}
          >
            <Plus size={11} />
            <span>{$tr('Tambah', 'Tambah', 'Add')}</span>
          </button>
        </form>
      </div>

      <!-- Footer Aksi Dropdown -->
      <div class="tf-popover-footer">
        <button
          type="button"
          class="utility-btn"
          title="Kembalikan favorit ke 1m, 5m, 15m, 1h, 4h, 1D"
          onclick={handleResetDefaultTimeframes}
        >
          <RotateCcw size={10} />
          <span>Reset Standar</span>
        </button>
      </div>
    </div>
  {/if}
</div>

<style>
  .timeframe-section {
    position: relative;
    display: flex;
    align-items: center;
  }

  .timeframe-bar {
    display: flex;
    align-items: center;
    gap: 3px;
    background-color: var(--bg-base);
    padding: 2px 4px;
    border-radius: var(--radius-xs);
    border: 1px solid var(--border-hairline);
  }

  .tf-btn {
    background: transparent;
    border: none;
    color: var(--text-muted);
    font-size: 11px;
    font-weight: 600;
    padding: 3px 6px;
    border-radius: var(--radius-xs);
    cursor: pointer;
    transition: all 0.12s ease;
  }

  .tf-btn:hover {
    color: var(--text-main);
    background-color: var(--bg-hover);
  }

  .tf-btn.active {
    color: var(--brand-primary);
    background-color: var(--bg-panel);
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.4);
  }

  .tf-btn.temporary {
    border: 1px dashed var(--brand-primary);
    color: var(--brand-primary);
  }

  .tf-add-btn {
    background: transparent;
    border: none;
    color: var(--text-dim);
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 3px;
    border-radius: var(--radius-xs);
    transition: all 0.12s ease;
  }

  .tf-add-btn:hover,
  .tf-add-btn.active {
    color: var(--brand-primary);
    background-color: var(--bg-hover);
  }

  .tf-dropdown {
    position: absolute;
    top: calc(100% + 6px);
    left: 0;
    width: 270px;
    background-color: var(--bg-surface);
    border: 1px solid var(--border-medium);
    border-radius: var(--radius-sm);
    padding: 10px 12px;
    z-index: 250;
    box-shadow: 0 14px 34px rgba(0, 0, 0, 0.65), 0 0 1px rgba(255, 255, 255, 0.12);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .tf-popover-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-bottom: 6px;
    border-bottom: 1px solid var(--border-hairline);
  }

  .header-left {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .header-right {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .popover-title {
    font-size: 11px;
    font-weight: 700;
    color: var(--text-main);
  }

  .tf-count-badge {
    font-size: 9px;
    background-color: color-mix(in srgb, var(--brand-primary) 14%, transparent);
    color: var(--brand-primary);
    padding: 1px 5px;
    border-radius: 10px;
    font-weight: 600;
  }

  .icon-close-btn {
    background: transparent;
    border: none;
    color: var(--text-muted);
    cursor: pointer;
    padding: 2px;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: var(--radius-xs);
    transition: all 0.1s ease;
  }

  .icon-close-btn:hover {
    color: var(--text-main);
    background-color: var(--bg-hover);
  }

  .tf-scroll-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
    max-height: 220px;
    overflow-y: auto;
    padding-right: 2px;
  }

  .tf-group-block {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .tf-group-label {
    font-size: 9px;
    font-weight: 700;
    color: var(--text-dim);
    letter-spacing: 0.04em;
    padding-left: 2px;
  }

  .tf-group-items {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .tf-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 3px 6px;
    border-radius: var(--radius-xs);
    transition: background-color 0.1s ease;
  }

  .tf-row:hover {
    background-color: var(--bg-hover);
  }

  .tf-row.active-row {
    background-color: color-mix(in srgb, var(--brand-primary) 10%, transparent);
  }

  .tf-row-select {
    display: flex;
    align-items: center;
    gap: 8px;
    background: transparent;
    border: none;
    cursor: pointer;
    flex: 1;
    text-align: left;
    padding: 0;
  }

  .tf-pill-id {
    font-size: 11px;
    font-weight: 600;
    min-width: 28px;
    color: var(--text-main);
  }

  .tf-pill-id.current-tf {
    color: var(--brand-primary);
    font-weight: 700;
  }

  .tf-row-desc {
    font-size: 10px;
    color: var(--text-dim);
  }

  .tf-star-toggle {
    background: transparent;
    border: none;
    cursor: pointer;
    padding: 3px;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 3px;
    color: var(--text-dim);
    opacity: 0.35;
    transition: all 0.12s ease;
  }

  .tf-star-toggle:hover,
  .tf-star-toggle.starred {
    opacity: 1;
    color: #f59e0b;
  }

  .tf-del-btn {
    background: transparent;
    border: none;
    cursor: pointer;
    padding: 2px 4px;
    color: var(--alert-color);
    opacity: 0.4;
    transition: opacity 0.12s ease;
    margin-left: 2px;
  }

  .tf-del-btn:hover {
    opacity: 1;
  }

  .tf-custom-builder {
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding-top: 8px;
    border-top: 1px solid var(--border-hairline);
  }

  .sub-label {
    font-size: 10px;
    font-weight: 600;
    color: var(--text-dim);
  }

  .custom-builder-form {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .custom-num-input {
    width: 60px;
    background-color: var(--bg-base);
    border: 1px solid var(--border-hairline);
    color: var(--text-main);
    font-size: 11px;
    padding: 4px 6px;
    border-radius: var(--radius-xs);
    outline: none;
  }

  .custom-num-input:focus {
    border-color: var(--border-focus);
  }

  .unit-selector {
    display: flex;
    background-color: var(--bg-darkest);
    border: 1px solid var(--border-hairline);
    border-radius: var(--radius-xs);
    padding: 1px;
    gap: 1px;
  }

  .unit-btn {
    background: transparent;
    border: none;
    color: var(--text-dim);
    font-size: 9.5px;
    font-weight: 600;
    padding: 3px 5px;
    border-radius: 2px;
    cursor: pointer;
    transition: all 0.1s ease;
  }

  .unit-btn.active {
    background-color: var(--bg-panel);
    color: var(--brand-primary);
  }

  .unit-btn:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }

  .tf-btn.subminute-disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }

  .tf-group-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }

  .tf-provider-hint {
    font-size: 9px;
    color: var(--text-dim);
    background-color: var(--bg-darkest);
    border: 1px solid var(--border-hairline);
    border-radius: 3px;
    padding: 1px 5px;
  }

  .tf-row.disabled-row {
    opacity: 0.45;
  }

  .tf-row-select:disabled {
    cursor: not-allowed;
  }

  .custom-add-submit-btn {
    display: flex;
    align-items: center;
    gap: 3px;
    background-color: var(--bg-panel);
    border: 1px solid var(--border-hairline);
    color: var(--text-main);
    font-size: 10px;
    font-weight: 600;
    padding: 4px 8px;
    border-radius: var(--radius-xs);
    cursor: pointer;
    margin-left: auto;
    transition: all 0.12s ease;
  }

  .custom-add-submit-btn:hover:not(:disabled) {
    border-color: var(--brand-primary);
    color: var(--brand-primary);
    background-color: var(--bg-hover);
  }

  .custom-add-submit-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .tf-popover-footer {
    display: flex;
    justify-content: flex-end;
    padding-top: 4px;
    border-top: 1px solid var(--border-hairline);
  }

  .utility-btn {
    display: flex;
    align-items: center;
    gap: 4px;
    background: transparent;
    border: none;
    color: var(--text-dim);
    font-size: 10px;
    cursor: pointer;
    padding: 2px 4px;
    border-radius: var(--radius-xs);
    transition: all 0.1s ease;
  }

  .utility-btn:hover {
    color: var(--text-main);
    background-color: var(--bg-hover);
  }
</style>
