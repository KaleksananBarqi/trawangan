<script lang="ts">
  import { tick } from 'svelte';
  import { Search, X, Check, Star, ArrowRight, CornerDownLeft, SlidersHorizontal } from '@lucide/svelte';
  import { marketFeed } from '../services/market';
  import {
    executeLocalSymbolSearchPlan,
    executeSymbolSearchPlan,
    getSearchResultKey,
    resolveCategorySearchPlan,
    type SymbolSearchAssetCategory,
  } from '../services/market/symbolSearchService';
  import { resolveInstrumentIdentity } from '../services/instrumentIdentity';
  import {
    resolvePrimaryVenue,
    getProviderShortBadge,
    getProviderIconUrl,
    parseRecentSearchEntry,
    type GroupedSearchAsset,
  } from '../services/market/symbolSearchGrouping';
  import { isMacroIndexSymbol } from '../services/macroIndexCatalog';
  import {
    detectFormulaIntent,
    isFormulaSymbol,
    parseFormula,
    type FormulaParseResult,
  } from '../services/formula/formulaExpressionEngine';
  import { formatPriceWithQuoteSymbol } from '../services/priceScaleLabelService';
  import SymbolLogo from './common/SymbolLogo.svelte';
  import { formatWatchlistEntry, isSymbolInWatchlist, normalizeProviderId } from '../services/watchlistUtils';
  import { applySearchInputFocus, type SearchTriggerSource } from '../services/symbolSearchFocusGuard';
  import {
    loadRecentSymbolSearches,
    recordRecentSymbolSearch,
    clearRecentSymbolSearches,
  } from '../services/persistence/uiPreferencesHelper';
  import type { MarketSearchResult, ProviderConfig } from '../types/market';
  import type { SearchFilterType } from '../services/market/types';
  import { tr } from '../i18n';

  interface Props {
    isOpen: boolean;
    activeSymbol: string;
    activeProviderId?: string;
    watchlistSymbols?: string[];
    initialQuery?: string;
    triggerSource?: SearchTriggerSource;
    onSelectSymbol: (symbol: string, providerId?: string) => void;
    onToggleWatchlistSymbol?: (symbol: string) => void;
    onOpenFeedSettings?: () => void;
    onClose: () => void;
  }

  let {
    isOpen,
    activeSymbol,
    activeProviderId = 'binance',
    watchlistSymbols = [],
    initialQuery = '',
    triggerSource = 'explicit',
    onSelectSymbol,
    onToggleWatchlistSymbol,
    onOpenFeedSettings,
    onClose,
  }: Props = $props();

  const DEFAULT_VISIBLE_LIMIT = 60;

  type AssetCategory = SymbolSearchAssetCategory;

  const BUILTIN_EXCHANGES: Array<{ id: string; label: string; color: string }> = [
    { id: 'binance', label: 'Binance', color: '#f3ba2f' },
    { id: 'bitunix', label: 'Bitunix', color: '#38bdf8' },
    { id: 'bitunix-cfd', label: 'Bitunix CFD', color: '#22d3ee' },
    { id: 'bybit', label: 'Bybit', color: '#f59e0b' },
    { id: 'hyperliquid', label: 'Hyperliquid', color: '#2dd4bf' },
    { id: 'coinbase', label: 'Coinbase', color: '#3b82f6' },
    { id: 'indodax', label: 'Indodax', color: '#60a5fa' },
    { id: 'dukascopy', label: 'Dukascopy', color: '#a78bfa' },
    { id: 'yahoo', label: 'Yahoo Finance', color: '#c084fc' },
    { id: 'mt5', label: 'MetaTrader 5', color: '#34d399' },
  ];

  let query = $state('');
  let filterType = $state<SearchFilterType>('all');
  let assetCategory = $state<AssetCategory>('all');
  let selectedExchange = $state<string>('all');
  let groupedAssets = $state<GroupedSearchAsset[]>([]);
  let visibleLimit = $state(DEFAULT_VISIBLE_LIMIT);
  let idxCatalogReady = $state(false);
  let selectedAssetIndex = $state(0);
  let selectedVenueIndex = $state(0);
  let focusPane = $state<'assets' | 'venues'>('assets');
  let showContextChip = $state(true);
  let searchInputEl = $state<HTMLInputElement | null>(null);
  let recentSearches = $state<string[]>([]);
  let liveTickerMap = $state<Record<string, { price: number; change24h: number }>>({});
  let availableProviders = $state<ProviderConfig[]>([]);
  let failedExchangeIcons = $state<Record<string, boolean>>({});
  let showFormulaHelper = $state(false);
  let searchRequestSeq = 0;

  const FORMULA_OPERATORS = ['/', '+', '-', '*', '^', '()'] as const;
  const FORMULA_PRESETS = ['BTC/XAU', 'ETH/BTC', '(SOL+SUI)/BTC', 'AAPL/VIX'] as const;

  const formulaIntent = $derived(detectFormulaIntent(query));
  const parsedFormula = $derived<FormulaParseResult | null>(
    formulaIntent.isFormula ? parseFormula(query) : null
  );
  const isFormulaCardVisible = $derived(formulaIntent.isFormula || isFormulaSymbol(query));
  const isFormulaHelperVisible = $derived(showFormulaHelper || isFormulaCardVisible);

  function insertFormulaSnippet(snippet: string) {
    const input = searchInputEl;
    if (!input) {
      query = `${query}${snippet}`;
      return;
    }
    const start = input.selectionStart ?? query.length;
    const end = input.selectionEnd ?? query.length;
    const next = `${query.slice(0, start)}${snippet}${query.slice(end)}`;
    query = next;
    const caretOffset = snippet === '()' ? start + 1 : start + snippet.length;
    tick().then(() => {
      input.focus();
      try {
        input.setSelectionRange(caretOffset, caretOffset);
      } catch (_) {}
    });
  }

  const visibleAssets = $derived(groupedAssets.slice(0, visibleLimit));
  const selectedAssetGroup = $derived<GroupedSearchAsset | undefined>(
    visibleAssets[selectedAssetIndex] ?? visibleAssets[0]
  );
  const selectedVenues = $derived<MarketSearchResult[]>(selectedAssetGroup?.venues ?? []);

  const showContractTypeFilter = $derived(assetCategory === 'all' || assetCategory === 'crypto');

  const customExchangeEntries = $derived.by(() => {
    const builtinIds = new Set([...BUILTIN_EXCHANGES.map((e) => e.id), 'macro']);
    return availableProviders
      .filter((p) => !builtinIds.has(p.id))
      .map((p) => ({ id: p.id, label: p.name || p.id, color: '#94a3b8' }));
  });

  const allExchangeEntries = $derived([...BUILTIN_EXCHANGES, ...customExchangeEntries]);

  const parsedRecentEntries = $derived(recentSearches.map((r) => parseRecentSearchEntry(r)));

  const showYahooDelayBanner = $derived(
    assetCategory === 'idx' ||
      assetCategory === 'metals_indices' ||
      selectedExchange === 'yahoo' ||
      selectedAssetGroup?.venues.some((v) => normalizeProviderId(v.provider) === 'yahoo')
  );

  const activeParsedContext = $derived(
    resolveInstrumentIdentity(activeSymbol, { activeVenue: activeProviderId })
  );

  // Sinkronkan state saat modal dibuka serta picu lazy-load katalog IDX
  $effect(() => {
    if (isOpen) {
      query = initialQuery || '';
      selectedAssetIndex = 0;
      selectedVenueIndex = 0;
      focusPane = 'assets';
      showContextChip = Boolean(activeSymbol);
      visibleLimit = DEFAULT_VISIBLE_LIMIT;
      if (!idxCatalogReady) {
        marketFeed.ensureIdxCatalogLoaded?.().then(() => {
          idxCatalogReady = true;
        });
      }
    }
  });

  // Jaga indeks tetap dalam batas daftar ketika hasil berubah
  $effect(() => {
    if (selectedAssetIndex >= visibleAssets.length) {
      selectedAssetIndex = 0;
      selectedVenueIndex = 0;
    }
  });

  $effect(() => {
    if (selectedVenueIndex >= selectedVenues.length) {
      selectedVenueIndex = 0;
    }
  });

  async function loadRecentSearches() {
    try {
      const loaded = await loadRecentSymbolSearches();
      if (isOpen) {
        recentSearches = loaded;
      }
    } catch (_) {}
  }

  async function addRecentSearch(sym: string, providerId?: string) {
    try {
      const normProv = providerId ? normalizeProviderId(providerId) : undefined;
      recentSearches = await recordRecentSymbolSearch(sym, recentSearches, undefined, normProv);
    } catch (_) {}
  }

  async function clearRecentSearches() {
    try {
      recentSearches = await clearRecentSymbolSearches();
    } catch (_) {}
  }

  function formatPricePreview(price: number, quoteAsset = 'USDT', symbol?: string): string {
    if (!price || isNaN(price)) return '-';
    const q = (quoteAsset || 'USDT').toUpperCase();
    if ((symbol && isMacroIndexSymbol(symbol)) || q === '%') {
      return formatPriceWithQuoteSymbol(price, q, symbol);
    }
    if (q === 'IDR') {
      if (price >= 1) {
        return `Rp ${Math.round(price).toLocaleString('id-ID')}`;
      }
      return `Rp ${price.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
    }
    if (q === 'BTC') {
      return `${price.toFixed(8)} ₿`;
    }
    if (q === 'JPY') {
      return `¥${price.toFixed(3)}`;
    }
    if (q === 'CHF' || q === 'CAD' || q === 'AUD' || q === 'NZD' || q === 'GBP' || q === 'EUR') {
      return `${price.toFixed(5)} ${q}`;
    }
    if (price < 0.0001) return `$${price.toFixed(8)}`;
    if (price < 5) return `$${price.toFixed(5)}`;
    return `$${price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  function selectCategory(cat: AssetCategory) {
    assetCategory = cat;
    focusPane = 'assets';
    selectedAssetIndex = 0;
    selectedVenueIndex = 0;
    if (cat !== 'all' && cat !== 'crypto') {
      filterType = 'all';
    }
    selectedExchange = resolveCategorySearchPlan(cat, selectedExchange).normalizedSelectedExchange;
  }

  function getExchangeColor(rawProvider: string): string {
    const norm = normalizeProviderId(rawProvider);
    const found = BUILTIN_EXCHANGES.find((e) => e.id === norm);
    return found?.color ?? '#94a3b8';
  }

  function getGroupTicker(group: GroupedSearchAsset): { price: number; change24h: number } | null {
    if (liveTickerMap[group.primarySymbol]) return liveTickerMap[group.primarySymbol];
    for (const v of group.venues) {
      if (liveTickerMap[v.symbol]) return liveTickerMap[v.symbol];
    }
    return null;
  }

  function isGroupWatchlisted(group: GroupedSearchAsset): boolean {
    return group.venues.some((v) => isSymbolInWatchlist(watchlistSymbols, v.symbol, v.provider));
  }

  // Perbarui hasil pencarian saat query, filter, kategori, atau bursa berubah
  $effect(() => {
    if (isOpen) {
      void idxCatalogReady;
      const reqSeq = ++searchRequestSeq;
      visibleLimit = DEFAULT_VISIBLE_LIMIT;
      loadRecentSearches();
      marketFeed.getSavedProviders().then((res) => (availableProviders = res));

      // Respon Instan (< 5ms) dari cache lokal / registry offline melalui SymbolSearchService
      const localPlan = executeLocalSymbolSearchPlan(marketFeed, {
        query,
        category: assetCategory,
        selectedExchange,
        filterType,
        activeProviderId,
      });
      if (localPlan.results.length > 0 || assetCategory === 'macro') {
        groupedAssets = localPlan.grouped;
        selectedAssetIndex = 0;
        selectedVenueIndex = 0;
      }

      executeSymbolSearchPlan(marketFeed, {
        query,
        category: assetCategory,
        selectedExchange,
        filterType,
        activeProviderId,
      }).then((outcome) => {
        if (reqSeq !== searchRequestSeq || !isOpen) return;
        groupedAssets = outcome.grouped;
        selectedAssetIndex = 0;
        selectedVenueIndex = 0;

        if (Object.keys(outcome.macroCachedTickers).length > 0) {
          liveTickerMap = { ...liveTickerMap, ...outcome.macroCachedTickers };
        }

        if (outcome.previewSymbols.length > 0) {
          marketFeed
            .getWatchlistTickers(outcome.previewSymbols)
            .then((tickers) => {
              liveTickerMap = { ...liveTickerMap, ...tickers };
            })
            .catch(() => {});
        }
      });
    }
  });

  // Auto-focus input saat modal dibuka dengan guard seleksi kontekstual (Tiket #145)
  $effect(() => {
    if (isOpen) {
      tick().then(() => {
        applySearchInputFocus(searchInputEl, triggerSource, query.length);
      });
    }
  });

  function scrollActiveIntoView(selector: string) {
    tick().then(() => {
      const el = document.querySelector(selector);
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    });
  }

  function handleKeyDown(e: KeyboardEvent) {
    if (!isOpen) return;

    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (focusPane === 'assets' && visibleAssets.length > 0) {
        selectedAssetIndex = (selectedAssetIndex + 1) % visibleAssets.length;
        selectedVenueIndex = 0;
        scrollActiveIntoView('.asset-row.highlighted');
      } else if (focusPane === 'venues' && selectedVenues.length > 0) {
        selectedVenueIndex = (selectedVenueIndex + 1) % selectedVenues.length;
        scrollActiveIntoView('.venue-row.highlighted');
      }
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (focusPane === 'assets' && visibleAssets.length > 0) {
        selectedAssetIndex = (selectedAssetIndex - 1 + visibleAssets.length) % visibleAssets.length;
        selectedVenueIndex = 0;
        scrollActiveIntoView('.asset-row.highlighted');
      } else if (focusPane === 'venues' && selectedVenues.length > 0) {
        selectedVenueIndex = (selectedVenueIndex - 1 + selectedVenues.length) % selectedVenues.length;
        scrollActiveIntoView('.venue-row.highlighted');
      }
      return;
    }

    if (e.key === 'ArrowRight') {
      const isInputFocused = document.activeElement === searchInputEl;
      const cursorAtEnd =
        !isInputFocused ||
        !searchInputEl ||
        (searchInputEl.selectionStart === searchInputEl.value.length &&
          searchInputEl.selectionEnd === searchInputEl.value.length);
      if (cursorAtEnd && selectedVenues.length > 0) {
        e.preventDefault();
        focusPane = 'venues';
        scrollActiveIntoView('.venue-row.highlighted');
      }
      return;
    }

    if (e.key === 'ArrowLeft') {
      if (focusPane === 'venues') {
        e.preventDefault();
        focusPane = 'assets';
        scrollActiveIntoView('.asset-row.highlighted');
      }
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      // Jika sedang dalam mode formula, plot hanya saat valid dan jangan jatuh ke aset acak
      if (isFormulaCardVisible && focusPane === 'assets') {
        if (parsedFormula?.ok) {
          handlePickSymbol(parsedFormula.canonicalSymbol, 'formula');
        }
        return;
      }
      if (focusPane === 'venues' && selectedVenues[selectedVenueIndex]) {
        const v = selectedVenues[selectedVenueIndex];
        handlePickSymbol(v.symbol, v.provider);
      } else if (selectedAssetGroup) {
        const primary = resolvePrimaryVenue(selectedAssetGroup, activeProviderId);
        if (primary) {
          handlePickSymbol(primary.symbol, primary.provider);
        }
      }
    }
  }

  function handlePickSymbol(sym: string, providerId?: string) {
    addRecentSearch(sym, providerId);
    onSelectSymbol(sym, providerId);
    onClose();
  }

  function handleToggleWatchlist(e: MouseEvent, item: MarketSearchResult) {
    e.stopPropagation();
    e.preventDefault();
    onToggleWatchlistSymbol?.(formatWatchlistEntry(item.symbol, item.provider));
  }

  function handleToggleAssetPrimaryWatchlist(e: MouseEvent, group: GroupedSearchAsset) {
    e.stopPropagation();
    e.preventDefault();
    const target = resolvePrimaryVenue(group, activeProviderId);
    if (target) {
      onToggleWatchlistSymbol?.(formatWatchlistEntry(target.symbol, target.provider));
    }
  }
</script>

<svelte:window onkeydown={handleKeyDown} />

{#if isOpen}
  <div
    class="modal-backdrop"
    onclick={onClose}
    role="presentation"
  >
    <div
      class="search-shell"
      onclick={(e) => e.stopPropagation()}
      role="dialog"
      aria-modal="true"
      aria-label={$tr('Golek Simbol & Bursa', 'Pencarian Simbol & Bursa', 'Symbol & Exchange Search')}
    >
      <!-- 1. Floating Search Bar -->
      <div class="search-input-card">
        <Search size={16} class="search-icon" />

        {#if showContextChip && activeSymbol}
          <span class="context-chip mono-nums">
            <SymbolLogo
              baseAsset={activeParsedContext.base}
              quoteAsset={activeParsedContext.quote}
              symbol={activeSymbol}
              provider={activeProviderId}
              size="xs"
            />
            <span>{activeSymbol}</span>
            <button
              type="button"
              class="context-chip-close"
              title={$tr('Tutup chip konteks', 'Sembunyikan chip konteks', 'Dismiss context chip')}
              onclick={() => {
                showContextChip = false;
                searchInputEl?.focus();
              }}
            >
              <X size={11} />
            </button>
          </span>
        {/if}

        <input
          bind:this={searchInputEl}
          bind:value={query}
          type="text"
          placeholder={$tr(
            'Golek kripto, forex, saham IDX, emas, utawa makro (conto: BTC, XAUUSD, BBCA)...',
            'Cari kripto, forex, saham IDX, emas, atau makro (misal: BTC, XAUUSD, BBCA)...',
            'Search crypto, forex, IDX stocks, gold, or macro (e.g. BTC, XAUUSD, BBCA)...'
          )}
          class="modal-input"
        />

        {#if query}
          <button
            type="button"
            class="icon-action-btn"
            title={$tr('Busek tulisan', 'Hapus pencarian', 'Clear search')}
            onclick={() => {
              query = '';
              searchInputEl?.focus();
            }}
          >
            <X size={13} />
          </button>
        {/if}

        <button
          type="button"
          class="fx-toggle-btn {isFormulaHelperVisible ? 'active' : ''}"
          title={$tr('Mode Formula Matematika (contoh: BTC/XAU)', 'Mode Formula Matematika (contoh: BTC/XAU)', 'Math Formula Mode (e.g. BTC/XAU)')}
          onclick={() => {
            showFormulaHelper = !showFormulaHelper;
            searchInputEl?.focus();
          }}
        >
          fx
        </button>

        <span class="shortcut-hint mono-nums">Ctrl+K</span>

        <button
          type="button"
          class="icon-action-btn close-btn"
          title={$tr('Tutup dialog (Esc)', 'Tutup dialog (Esc)', 'Close dialog (Esc)')}
          onclick={onClose}
        >
          <X size={15} />
        </button>
      </div>

      <!-- 1b. Formula Helper Strip (tampil otomatis saat mengetik operator atau toggle fx) -->
      {#if isFormulaHelperVisible}
        <div class="formula-helper-strip">
          <div class="formula-ops-group">
            {#each FORMULA_OPERATORS as op (op)}
              <button
                type="button"
                class="formula-op-chip mono-nums"
                onclick={() => insertFormulaSnippet(op)}
              >
                {op}
              </button>
            {/each}
          </div>
          <div class="formula-presets-group">
            {#each FORMULA_PRESETS as preset (preset)}
              <button
                type="button"
                class="formula-preset-chip mono-nums"
                onclick={() => {
                  query = preset;
                  showFormulaHelper = true;
                  tick().then(() => searchInputEl?.focus());
                }}
              >
                {preset}
              </button>
            {/each}
          </div>
        </div>
      {/if}

      <!-- 1c. Live Formula Preview Card -->
      {#if isFormulaCardVisible}
        <div
          class="formula-preview-card {parsedFormula?.ok ? 'valid' : 'pending'}"
          role="button"
          tabindex={parsedFormula?.ok ? 0 : -1}
          onclick={() => {
            if (parsedFormula?.ok) {
              handlePickSymbol(parsedFormula.canonicalSymbol, 'formula');
            }
          }}
          onkeydown={(e) => {
            if (e.key === 'Enter' && parsedFormula?.ok) {
              handlePickSymbol(parsedFormula.canonicalSymbol, 'formula');
            }
          }}
        >
          <div class="formula-preview-header">
            <span class="formula-badge mono-nums">fx FORMULA</span>
            {#if parsedFormula?.ok}
              <span class="formula-hint-ok mono-nums">
                {parsedFormula.legs.length} {$tr('sumber · Carry-forward 24/7', 'sumber · Carry-forward 24/7', 'legs · Carry-forward 24/7')} · {$tr('Pencet Enter gawe plot grafik', 'Tekan Enter untuk plot grafik', 'Press Enter to plot')}
              </span>
            {:else if parsedFormula && !parsedFormula.ok}
              <span class="formula-hint-warn">{parsedFormula.error}</span>
            {/if}
          </div>

          {#if parsedFormula?.ok}
            <div class="formula-preview-expr mono-nums">
              <span class="formula-display-text">{parsedFormula.displayExpression}</span>
              <div class="formula-legs-row">
                {#each parsedFormula.legs as leg (leg.id)}
                  <span class="formula-leg-chip">
                    <span class="formula-leg-prov">{getProviderShortBadge(leg.providerId)}</span>
                    <span class="formula-leg-sym">{leg.symbol}</span>
                  </span>
                {/each}
              </div>
            </div>
          {/if}
        </div>
      {/if}

      <!-- 2. Baris Kategori Tunggal -->
      <div class="category-strip">
        <button
          type="button"
          class="category-pill {assetCategory === 'all' ? 'active' : ''}"
          onclick={() => selectCategory('all')}
        >
          {$tr('Kabeh', 'Semua', 'All')}
        </button>
        <button
          type="button"
          class="category-pill {assetCategory === 'crypto' ? 'active' : ''}"
          onclick={() => selectCategory('crypto')}
        >
          {$tr('Kripto', 'Kripto', 'Crypto')}
        </button>
        <button
          type="button"
          class="category-pill {assetCategory === 'forex' ? 'active' : ''}"
          onclick={() => selectCategory('forex')}
        >
          {$tr('Forex & Emas', 'Forex & Emas', 'Forex & Gold')}
        </button>
        <button
          type="button"
          class="category-pill {assetCategory === 'idx' ? 'active' : ''}"
          onclick={() => selectCategory('idx')}
        >
          {$tr('Saham IDX', 'Saham IDX', 'IDX Stocks')}
        </button>
        <button
          type="button"
          class="category-pill {assetCategory === 'macro' ? 'active' : ''}"
          onclick={() => selectCategory('macro')}
        >
          {$tr('Makro', 'Makro', 'Macro')}
        </button>
        <button
          type="button"
          class="category-pill {assetCategory === 'metals_indices' ? 'active' : ''}"
          onclick={() => selectCategory('metals_indices')}
        >
          {$tr('Komoditas & Indeks', 'Komoditas & Indeks', 'Metals & Indices')}
        </button>
      </div>

      <!-- 3. Badan 3-Kolom (Tipe & Bursa | Aset Unik | Bursa & Kontrak) -->
      <div class="three-pane-card">
        <!-- Kolom Kiri: Tipe & Daftar Bursa Vertikal -->
        <aside class="left-sidebar">
          {#if showContractTypeFilter}
            <div class="sidebar-group">
              <div class="sidebar-heading">{$tr('Tipe', 'Tipe', 'Type')}</div>
              <button
                type="button"
                class="sidebar-item {filterType === 'all' ? 'active' : ''}"
                onclick={() => (filterType = 'all')}
              >
                <span>{$tr('Kabeh Tipe', 'Semua Tipe', 'All Types')}</span>
                {#if filterType === 'all'}<Check size={12} class="sidebar-check" />{/if}
              </button>
              <button
                type="button"
                class="sidebar-item {filterType === 'spot' ? 'active' : ''}"
                onclick={() => (filterType = 'spot')}
              >
                <span>Spot</span>
                {#if filterType === 'spot'}<Check size={12} class="sidebar-check" />{/if}
              </button>
              <button
                type="button"
                class="sidebar-item {filterType === 'perp' ? 'active' : ''}"
                onclick={() => (filterType = 'perp')}
              >
                <span class="item-with-dot"><span class="perp-dot"></span>Perpetuals (.P)</span>
                {#if filterType === 'perp'}<Check size={12} class="sidebar-check" />{/if}
              </button>
            </div>
          {/if}

          <div class="sidebar-group sidebar-exchanges">
            <div class="sidebar-heading">{$tr('Bursa & Sumber', 'Bursa & Sumber', 'Exchanges')}</div>
            <button
              type="button"
              class="sidebar-item {selectedExchange === 'all' ? 'active' : ''}"
              onclick={() => (selectedExchange = 'all')}
            >
              <span class="exchange-row">
                <span class="ex-badge mono-nums" style="background: rgba(148, 163, 184, 0.22); color: var(--text-main);">ALL</span>
                <span class="ex-label">{$tr('Kabeh Bursa', 'Semua Bursa', 'All Exchanges')}</span>
              </span>
              {#if selectedExchange === 'all'}<Check size={12} class="sidebar-check" />{/if}
            </button>

            {#each allExchangeEntries as ex (ex.id)}
              {@const exIconUrl = !failedExchangeIcons[ex.id] ? getProviderIconUrl(ex.id) : null}
              <button
                type="button"
                class="sidebar-item {selectedExchange === ex.id ? 'active' : ''}"
                onclick={() => (selectedExchange = ex.id)}
              >
                <span class="exchange-row">
                  {#if exIconUrl}
                    <img
                      src={exIconUrl}
                      alt={ex.label}
                      class="ex-icon-img"
                      loading="lazy"
                      onerror={() => (failedExchangeIcons = { ...failedExchangeIcons, [ex.id]: true })}
                    />
                  {:else}
                    <span class="ex-badge mono-nums">
                      {getProviderShortBadge(ex.id)}
                    </span>
                  {/if}
                  <span class="ex-label">{ex.label}</span>
                </span>
                {#if selectedExchange === ex.id}<Check size={12} class="sidebar-check" />{/if}
              </button>
            {/each}
          </div>

          {#if onOpenFeedSettings}
            <div class="sidebar-footer">
              <button
                type="button"
                class="custom-node-btn"
                onclick={() => onOpenFeedSettings?.()}
              >
                <SlidersHorizontal size={12} />
                <span>{$tr('Setelan Feed & Custom Node', 'Setelan Feed & Custom Node', 'Feed Settings & Custom Node')}</span>
              </button>
            </div>
          {/if}
        </aside>

        <!-- Kolom Tengah: Aset Unik + Terakhir Dicari -->
        <section class="middle-pane" aria-label={$tr('Daftar Aset', 'Daftar Aset', 'Assets List')}>
          <div class="pane-header">
            <span class="pane-title">
              {$tr('Aset', 'Aset', 'Assets')}
              <span class="pane-count mono-nums">({groupedAssets.length})</span>
            </span>
            {#if showYahooDelayBanner}
              <span
                class="delay-chip mono-nums"
                title={$tr(
                  'Data Yahoo Finance gratis tanpa API key, regane telat ~15 menit sesuai aturan bursa',
                  'Data Yahoo Finance gratis tanpa API key, harga memiliki jeda ~15 menit sesuai regulasi bursa',
                  'Free Yahoo Finance feed has a ~15m exchange delay'
                )}
              >
                DELAYED 15M
              </span>
            {/if}
          </div>

          {#if !query.trim() && parsedRecentEntries.length > 0}
            <div class="recent-strip">
              <div class="recent-strip-header">
                <span class="recent-label">{$tr('Terakhir Digoleki', 'Terakhir Dicari', 'Recent')}</span>
                <button type="button" class="clear-recent-btn" onclick={clearRecentSearches}>
                  {$tr('Busek', 'Hapus', 'Clear')}
                </button>
              </div>
              <div class="recent-chips">
                {#each parsedRecentEntries as rec (rec.raw)}
                  {@const parsedPair = resolveInstrumentIdentity(rec.symbol, { activeVenue: rec.providerId })}
                  <button
                    type="button"
                    class="recent-chip mono-nums"
                    onclick={() => handlePickSymbol(rec.symbol, rec.providerId)}
                  >
                    <SymbolLogo
                      baseAsset={parsedPair.base}
                      quoteAsset={parsedPair.quote}
                      symbol={rec.symbol}
                      provider={rec.providerId}
                      size="xs"
                    />
                    <span>{rec.symbol}</span>
                    {#if rec.shortBadge}
                      <span class="recent-venue-tag">{rec.shortBadge}</span>
                    {/if}
                    <ArrowRight size={10} class="recent-arrow" />
                  </button>
                {/each}
              </div>
            </div>
          {/if}

          <div class="pane-list" role="listbox">
            {#if visibleAssets.length > 0}
              {#each visibleAssets as group, index (group.id)}
                {@const isSelected = selectedAssetIndex === index}
                {@const isFocused = isSelected && focusPane === 'assets'}
                {@const isWatchlisted = isGroupWatchlisted(group)}
                {@const ticker = getGroupTicker(group)}
                {@const isMacroGroup = normalizeProviderId(group.primaryProvider) === 'macro' || isMacroIndexSymbol(group.primarySymbol)}

                <div
                  class="asset-row {isSelected ? 'selected' : ''} {isFocused ? 'highlighted' : ''}"
                  role="option"
                  aria-selected={isSelected}
                  tabindex="0"
                  onmouseenter={() => {
                    if (selectedAssetIndex !== index) {
                      selectedAssetIndex = index;
                      selectedVenueIndex = 0;
                    }
                  }}
                  onclick={() => {
                    selectedAssetIndex = index;
                    selectedVenueIndex = 0;
                    focusPane = 'assets';
                    const primary = resolvePrimaryVenue(group, activeProviderId);
                    if (primary && group.venues.length === 1) {
                      handlePickSymbol(primary.symbol, primary.provider);
                    }
                  }}
                  ondblclick={() => {
                    const primary = resolvePrimaryVenue(group, activeProviderId);
                    if (primary) handlePickSymbol(primary.symbol, primary.provider);
                  }}
                  onkeydown={(e) => {
                    if (e.key === 'Enter') {
                      const primary = resolvePrimaryVenue(group, activeProviderId);
                      if (primary) handlePickSymbol(primary.symbol, primary.provider);
                    }
                  }}
                >
                  <button
                    type="button"
                    class="star-icon-btn {isWatchlisted ? 'active' : ''}"
                    title={isWatchlisted
                      ? $tr('Busek teko Watchlist', 'Hapus dari Watchlist', 'Remove from Watchlist')
                      : $tr('Lebokno Watchlist', 'Tambahkan ke Watchlist', 'Add to Watchlist')}
                    onclick={(e) => handleToggleAssetPrimaryWatchlist(e, group)}
                    onpointerdown={(e) => e.stopPropagation()}
                  >
                    <Star size={12} fill={isWatchlisted ? 'currentColor' : 'none'} />
                  </button>

                  <SymbolLogo
                    baseAsset={group.baseAsset}
                    quoteAsset={isMacroGroup ? '' : group.quoteAsset}
                    symbol={group.primarySymbol}
                    provider={group.primaryProvider}
                    size="sm"
                  />

                  <div class="asset-info">
                    <div class="asset-title-line">
                      <span class="asset-ticker mono-nums">{group.ticker}</span>
                      <span class="venue-count-pill mono-nums">
                        {group.venues.length} {$tr('bursa', 'bursa', group.venues.length > 1 ? 'venues' : 'venue')}
                      </span>
                    </div>
                    <div class="asset-name">{group.displayName}</div>
                  </div>

                  {#if ticker}
                    <div class="asset-price-col mono-nums">
                      <span class="preview-price">
                        {formatPricePreview(ticker.price, group.quoteAsset, group.primarySymbol)}
                      </span>
                      <span class="preview-change {ticker.change24h >= 0 ? 'pos' : 'neg'}">
                        {ticker.change24h >= 0 ? '+' : ''}{ticker.change24h.toFixed(2)}%
                      </span>
                    </div>
                  {/if}
                </div>
              {/each}

              {#if groupedAssets.length > visibleAssets.length}
                <div class="load-more-wrap">
                  <button
                    type="button"
                    class="load-more-btn"
                    onclick={() => (visibleLimit += 60)}
                  >
                    {$tr(
                      `Muat luwih akeh (${groupedAssets.length - visibleAssets.length} maneh)`,
                      `Muat lebih banyak (${groupedAssets.length - visibleAssets.length} tersisa)`,
                      `Load more (${groupedAssets.length - visibleAssets.length} remaining)`
                    )}
                  </button>
                </div>
              {/if}
            {:else}
              <div class="empty-state">
                <p class="empty-title">
                  {$tr('Ora ono instrumen sing cocok', 'Tidak ada instrumen yang cocok', 'No matching instruments')}
                </p>
                <p class="empty-sub">
                  {$tr('Coba ganti kategori, filter bursa, utawa kata kunci.', 'Coba ubah kategori, filter bursa, atau kata kunci pencarian.', 'Try another category, exchange filter, or search query.')}
                </p>
              </div>
            {/if}
          </div>
        </section>

        <!-- Kolom Kanan: Daftar Bursa / Kontrak untuk Aset Terpilih -->
        <section class="right-pane" aria-label={$tr('Bursa & Kontrak', 'Bursa & Kontrak', 'Venues & Contracts')}>
          {#if selectedAssetGroup}
            <div class="pane-header">
              <div class="venue-header-title">
                <span class="venue-asset-ticker mono-nums">{selectedAssetGroup.ticker}</span>
                <span class="venue-asset-name">· {selectedAssetGroup.displayName}</span>
              </div>
              <span class="pane-count mono-nums">
                {selectedVenues.length} {$tr('sumber', 'sumber', selectedVenues.length > 1 ? 'sources' : 'source')}
              </span>
            </div>

            <div class="pane-list" role="listbox">
              {#each selectedVenues as venue, vIdx (getSearchResultKey(venue))}
                {@const venueProvId = normalizeProviderId(venue.provider)}
                {@const isVenueFocused = focusPane === 'venues' && selectedVenueIndex === vIdx}
                {@const isCurrentChart = activeSymbol === venue.symbol && normalizeProviderId(activeProviderId) === venueProvId}
                {@const isWatchlisted = isSymbolInWatchlist(watchlistSymbols, venue.symbol, venue.provider)}
                {@const isYahoo = venueProvId === 'yahoo'}
                {@const isMt5 = venueProvId === 'mt5'}
                {@const isMacro = venueProvId === 'macro' || isMacroIndexSymbol(venue.symbol)}

                <div
                  class="venue-row {isVenueFocused ? 'highlighted' : ''} {isCurrentChart ? 'current-active' : ''}"
                  role="option"
                  aria-selected={isVenueFocused || isCurrentChart}
                  tabindex="0"
                  onmouseenter={() => {
                    selectedVenueIndex = vIdx;
                    focusPane = 'venues';
                  }}
                  onclick={() => handlePickSymbol(venue.symbol, venue.provider)}
                  onkeydown={(e) => {
                    if (e.key === 'Enter') handlePickSymbol(venue.symbol, venue.provider);
                  }}
                >
                  <button
                    type="button"
                    class="star-icon-btn {isWatchlisted ? 'active' : ''}"
                    title={isWatchlisted
                      ? $tr('Busek teko Watchlist', 'Hapus dari Watchlist', 'Remove from Watchlist')
                      : $tr('Lebokno Watchlist', 'Tambahkan ke Watchlist', 'Add to Watchlist')}
                    onclick={(e) => handleToggleWatchlist(e, venue)}
                    onpointerdown={(e) => e.stopPropagation()}
                  >
                    <Star size={12} fill={isWatchlisted ? 'currentColor' : 'none'} />
                  </button>

                  {#if !failedExchangeIcons[venueProvId] && getProviderIconUrl(venue.provider)}
                    <img
                      src={getProviderIconUrl(venue.provider) ?? ''}
                      alt={venue.provider}
                      class="ex-icon-img"
                      loading="lazy"
                      onerror={() => (failedExchangeIcons = { ...failedExchangeIcons, [venueProvId]: true })}
                    />
                  {:else}
                    <span class="ex-badge mono-nums">
                      {getProviderShortBadge(venue.provider)}
                    </span>
                  {/if}

                  <div class="venue-info">
                    <div class="venue-title-line">
                      <span class="venue-symbol mono-nums">{venue.symbol}</span>
                      {#if venue.type === 'perp'}
                        <span class="type-pill perp mono-nums">PERP</span>
                      {:else if venue.type === 'index' || isMacro}
                        <span class="type-pill index mono-nums">INDEX</span>
                      {:else}
                        <span class="type-pill spot mono-nums">SPOT</span>
                      {/if}
                    </div>
                    <div class="venue-provider-name">{venue.provider}</div>
                  </div>

                  <div class="venue-right-meta">
                    {#if isCurrentChart}
                      <span class="active-badge mono-nums">{$tr('Aktif', 'Aktif', 'Active')}</span>
                    {:else if isYahoo}
                      <span class="meta-tag warn mono-nums">DELAYED 15M</span>
                    {:else if isMt5}
                      <span class="meta-tag ok mono-nums">MT5 LOCAL</span>
                    {:else if isMacro}
                      <span class="meta-tag cyan mono-nums">SYNTHETIC</span>
                    {:else}
                      <CornerDownLeft size={12} class="enter-hint-icon" />
                    {/if}
                  </div>
                </div>
              {/each}
            </div>
          {:else}
            <div class="pane-header">
              <span class="pane-title">{$tr('Bursa & Kontrak', 'Bursa & Kontrak', 'Venues & Contracts')}</span>
            </div>
            <div class="empty-state">
              <p class="empty-sub">{$tr('Pilih aset nang tengah gawe ndelok daftar bursane.', 'Pilih aset di kolom tengah untuk melihat daftar bursanya.', 'Select an asset in the middle column to view available venues.')}</p>
            </div>
          {/if}
        </section>
      </div>

      <!-- 4. Footer Keyboard Hints -->
      <div class="modal-footer">
        <div class="footer-keys">
          <span><kbd class="mono-nums">↑↓</kbd> {$tr('Pilih Aset', 'Pilih Aset', 'Select Asset')}</span>
          <span><kbd class="mono-nums">→</kbd> {$tr('Pilih Bursa', 'Pilih Bursa', 'Pick Venue')}</span>
          <span><kbd class="mono-nums">↵</kbd> {$tr('Bukak Chart', 'Buka Chart', 'Open Chart')}</span>
          <span><kbd class="mono-nums">Esc</kbd> {$tr('Tutup', 'Tutup', 'Close')}</span>
        </div>
        <span class="footer-note">
          {$tr('Tip: Gambar & watchlist disimpen per bursa', 'Tip: Gambar & watchlist disimpan per bursa', 'Tip: Drawings & watchlist are isolated per exchange')}
        </span>
      </div>
    </div>
  </div>
{/if}

<style>
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background-color: rgba(0, 0, 0, 0.62);
    z-index: 9999;
    display: flex;
    align-items: flex-start;
    justify-content: center;
    padding: 56px 16px 24px;
    animation: fadeIn 0.12s ease-out;
  }

  @keyframes fadeIn {
    from { opacity: 0; }
    to { opacity: 1; }
  }

  .search-shell {
    width: 920px;
    max-width: 100%;
    display: flex;
    flex-direction: column;
    gap: 8px;
    animation: slideDown 0.15s cubic-bezier(0.16, 1, 0.3, 1);
  }

  @keyframes slideDown {
    from {
      opacity: 0;
      transform: translateY(-8px) scale(0.99);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  /* 1. Floating Search Input Card */
  .search-input-card {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 12px;
    background-color: var(--bg-panel);
    border: none;
    border-radius: var(--radius-xl, 10px);
    box-shadow: 0 18px 42px rgba(0, 0, 0, 0.45);
    transition: box-shadow 0.14s ease;
  }

  .search-input-card:focus-within {
    box-shadow: 0 18px 42px rgba(0, 0, 0, 0.5), 0 0 0 2px var(--border-focus, var(--brand-primary));
  }

  :global(.search-icon) {
    color: var(--text-muted);
    flex-shrink: 0;
  }

  .context-chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 7px;
    background-color: var(--bg-elevated);
    border-radius: var(--radius-sm, 5px);
    font-size: var(--font-size-base, 11px);
    font-weight: 700;
    color: var(--text-main);
    flex-shrink: 0;
  }

  .context-chip-close {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: none;
    border: none;
    color: var(--text-dim);
    cursor: pointer;
    padding: 0;
    margin-left: 2px;
  }

  .context-chip-close:hover {
    color: var(--text-main);
  }

  .modal-input {
    flex: 1;
    min-width: 0;
    background: transparent;
    border: none;
    outline: none;
    color: var(--text-main);
    font-size: var(--font-size-lg, 13px);
    font-weight: 500;
    padding: 2px 0;
  }

  .modal-input::placeholder {
    color: var(--text-dim);
    font-weight: 400;
  }

  .shortcut-hint {
    font-size: var(--font-size-xs, 10px);
    font-weight: 600;
    color: var(--text-dim);
    background-color: var(--bg-elevated);
    padding: 3px 6px;
    border-radius: var(--radius-sm, 5px);
    flex-shrink: 0;
  }

  .icon-action-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    border: none;
    border-radius: var(--radius-sm, 5px);
    background-color: var(--bg-elevated);
    color: var(--text-muted);
    cursor: pointer;
    flex-shrink: 0;
    transition: background-color 0.12s ease, color 0.12s ease;
  }

  .icon-action-btn:hover {
    background-color: var(--bg-hover);
    color: var(--text-main);
  }

  /* 2. Category Strip */
  .category-strip {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 4px;
    background-color: var(--bg-panel);
    border: none;
    border-radius: var(--radius-lg, 8px);
    overflow-x: auto;
    box-shadow: 0 12px 28px rgba(0, 0, 0, 0.35);
  }

  .category-pill {
    padding: 5px 11px;
    border: none;
    border-radius: var(--radius-sm, 5px);
    background: transparent;
    color: var(--text-muted);
    font-size: var(--font-size-base, 11.5px);
    font-weight: 600;
    white-space: nowrap;
    cursor: pointer;
    transition: background-color 0.12s ease, color 0.12s ease;
  }

  .category-pill:hover {
    background-color: var(--bg-elevated);
    color: var(--text-main);
  }

  .category-pill.active {
    background-color: var(--text-main);
    color: var(--bg-darkest, #0f0f0f);
  }

  /* 3. Three-Pane Main Card */
  .three-pane-card {
    display: grid;
    grid-template-columns: 185px minmax(0, 1.25fr) minmax(0, 1fr);
    height: 460px;
    max-height: calc(100vh - 220px);
    min-height: 300px;
    background-color: var(--bg-panel);
    border: none;
    border-radius: var(--radius-xl, 10px);
    overflow: hidden;
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.55);
  }

  /* Left Sidebar */
  .left-sidebar {
    display: flex;
    flex-direction: column;
    background-color: var(--bg-container);
    border-right: 1px solid var(--border-subtle);
    padding: 8px;
    gap: 12px;
    overflow-y: auto;
    min-height: 0;
  }

  .sidebar-group {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .sidebar-heading {
    font-size: var(--font-size-xs, 10px);
    font-weight: 700;
    color: var(--text-dim);
    padding: 2px 8px 4px;
    letter-spacing: 0.03em;
  }

  .sidebar-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    width: 100%;
    padding: 6px 8px;
    border: none;
    border-radius: var(--radius-sm, 5px);
    background: transparent;
    color: var(--text-muted);
    font-size: var(--font-size-base, 11.5px);
    font-weight: 500;
    text-align: left;
    cursor: pointer;
    transition: background-color 0.12s ease, color 0.12s ease;
  }

  .sidebar-item:hover {
    background-color: var(--bg-hover);
    color: var(--text-main);
  }

  .sidebar-item.active {
    background-color: var(--bg-elevated);
    color: var(--text-main);
    font-weight: 600;
    box-shadow: inset 2.5px 0 0 var(--brand-primary);
  }

  :global(.sidebar-check) {
    color: var(--brand-primary);
    flex-shrink: 0;
  }

  .item-with-dot {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .perp-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background-color: var(--status-warn, #fbbf24);
  }

  .exchange-row {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
  }

  .ex-badge {
    width: 18px;
    height: 18px;
    border-radius: 50%;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 8.5px;
    font-weight: 800;
    background-color: var(--bg-elevated);
    color: var(--text-main);
    flex-shrink: 0;
  }

  .ex-icon-img {
    width: 18px;
    height: 18px;
    border-radius: 50%;
    object-fit: cover;
    background-color: var(--bg-elevated);
    flex-shrink: 0;
  }

  .ex-label {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .sidebar-footer {
    margin-top: auto;
    padding-top: 8px;
    border-top: 1px solid var(--border-subtle);
  }

  .custom-node-btn {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 7px 8px;
    border: none;
    border-radius: var(--radius-sm, 5px);
    background-color: color-mix(in srgb, var(--brand-cyan, #38bdf8) 12%, transparent);
    color: var(--brand-cyan, #38bdf8);
    font-size: 10.5px;
    font-weight: 600;
    cursor: pointer;
    text-align: left;
    transition: background-color 0.12s ease;
  }

  .custom-node-btn:hover {
    background-color: color-mix(in srgb, var(--brand-cyan, #38bdf8) 20%, transparent);
  }

  /* Middle & Right Panes */
  .middle-pane,
  .right-pane {
    display: flex;
    flex-direction: column;
    min-height: 0;
    min-width: 0;
  }

  .middle-pane {
    border-right: 1px solid var(--border-subtle);
  }

  .right-pane {
    background-color: color-mix(in srgb, var(--bg-container) 35%, var(--bg-panel));
  }

  .pane-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 12px;
    border-bottom: 1px solid var(--border-subtle);
    flex-shrink: 0;
  }

  .pane-title {
    font-size: var(--font-size-base, 11.5px);
    font-weight: 700;
    color: var(--text-muted);
  }

  .pane-count {
    font-size: var(--font-size-sm, 10.5px);
    color: var(--text-dim);
    font-weight: 600;
  }

  .delay-chip {
    font-size: 9px;
    font-weight: 700;
    padding: 2px 6px;
    border-radius: var(--radius-xs, 4px);
    background-color: color-mix(in srgb, var(--status-warn, #f59e0b) 14%, transparent);
    color: var(--status-warn, #f59e0b);
  }

  /* Recent Searches Strip */
  .recent-strip {
    padding: 7px 10px 8px;
    border-bottom: 1px solid var(--border-subtle);
    background-color: color-mix(in srgb, var(--bg-container) 55%, transparent);
    flex-shrink: 0;
  }

  .recent-strip-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 5px;
  }

  .recent-label {
    font-size: 9.5px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-dim);
  }

  .clear-recent-btn {
    border: none;
    background: none;
    color: var(--text-dim);
    font-size: 10px;
    cursor: pointer;
    padding: 0;
  }

  .clear-recent-btn:hover {
    color: var(--text-main);
  }

  .recent-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }

  .recent-chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 7px;
    border: none;
    border-radius: var(--radius-sm, 5px);
    background-color: var(--bg-elevated);
    color: var(--text-main);
    font-size: 10.5px;
    font-weight: 600;
    cursor: pointer;
    transition: background-color 0.12s ease;
  }

  .recent-chip:hover {
    background-color: var(--bg-hover);
  }

  .recent-venue-tag {
    font-size: 9px;
    font-weight: 700;
    color: var(--text-dim);
    background-color: var(--bg-container);
    padding: 1px 4px;
    border-radius: 3px;
  }

  :global(.recent-arrow) {
    color: var(--text-dim);
  }

  /* Scrollable Pane List */
  .pane-list {
    flex: 1;
    overflow-y: auto;
    padding: 6px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .asset-row,
  .venue-row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 7px 9px;
    border-radius: var(--radius-md, 6px);
    cursor: pointer;
    transition: background-color 0.1s ease;
  }

  .asset-row:hover,
  .venue-row:hover {
    background-color: var(--bg-hover);
  }

  .asset-row.selected,
  .asset-row.highlighted {
    background-color: var(--bg-elevated);
    box-shadow: inset 2.5px 0 0 var(--brand-primary);
  }

  .venue-row.highlighted {
    background-color: var(--bg-elevated);
    box-shadow: inset 2.5px 0 0 var(--brand-cyan, #38bdf8);
  }

  .venue-row.current-active {
    background-color: color-mix(in srgb, var(--brand-primary) 10%, var(--bg-elevated));
    box-shadow: inset 2.5px 0 0 var(--brand-primary);
  }

  .star-icon-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    border: none;
    border-radius: var(--radius-xs, 4px);
    background: transparent;
    color: var(--text-dim);
    cursor: pointer;
    flex-shrink: 0;
    padding: 0;
    transition: color 0.12s ease, background-color 0.12s ease;
  }

  .star-icon-btn:hover {
    background-color: var(--bg-hover);
    color: var(--text-main);
  }

  .star-icon-btn.active {
    color: var(--status-warn, #fbbf24);
  }

  .asset-info,
  .venue-info {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .asset-title-line,
  .venue-title-line {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .asset-ticker,
  .venue-symbol {
    font-size: var(--font-size-md, 12px);
    font-weight: 700;
    color: var(--text-main);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .venue-count-pill {
    font-size: 9.5px;
    font-weight: 600;
    color: var(--text-dim);
    background-color: var(--bg-container);
    padding: 1px 5px;
    border-radius: 4px;
    flex-shrink: 0;
  }

  .asset-name,
  .venue-provider-name {
    font-size: 11px;
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .asset-price-col {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 1px;
    flex-shrink: 0;
  }

  .preview-price {
    font-size: 11.5px;
    font-weight: 600;
    color: var(--text-main);
  }

  .preview-change {
    font-size: 10px;
    font-weight: 600;
  }

  .preview-change.pos {
    color: var(--bull-text, var(--bull-color));
  }

  .preview-change.neg {
    color: var(--bear-color, #ff69b4);
  }

  /* Right Pane Header & Badges */
  .venue-header-title {
    display: flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
  }

  .venue-asset-ticker {
    font-size: var(--font-size-md, 12px);
    font-weight: 700;
    color: var(--text-main);
  }

  .venue-asset-name {
    font-size: 11px;
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .type-pill {
    font-size: 9px;
    font-weight: 700;
    padding: 1px 5px;
    border-radius: 3px;
    background-color: var(--bg-container);
    flex-shrink: 0;
  }

  .type-pill.perp {
    color: var(--status-warn, #fbbf24);
  }

  .type-pill.spot {
    color: var(--brand-cyan, #38bdf8);
  }

  .type-pill.index {
    color: var(--brand-primary);
  }

  .venue-right-meta {
    display: inline-flex;
    align-items: center;
    flex-shrink: 0;
  }

  .active-badge {
    font-size: 9.5px;
    font-weight: 700;
    color: var(--brand-primary);
    background-color: color-mix(in srgb, var(--brand-primary) 14%, transparent);
    padding: 2px 6px;
    border-radius: 4px;
  }

  .meta-tag {
    font-size: 9px;
    font-weight: 700;
    padding: 2px 5px;
    border-radius: 4px;
  }

  .meta-tag.warn {
    color: var(--status-warn, #f59e0b);
    background-color: color-mix(in srgb, var(--status-warn, #f59e0b) 14%, transparent);
  }

  .meta-tag.ok {
    color: var(--status-ok, #22c55e);
    background-color: color-mix(in srgb, var(--status-ok, #22c55e) 14%, transparent);
  }

  .meta-tag.cyan {
    color: var(--brand-cyan, #38bdf8);
    background-color: color-mix(in srgb, var(--brand-cyan, #38bdf8) 14%, transparent);
  }

  :global(.enter-hint-icon) {
    color: var(--text-dim);
    opacity: 0.65;
  }

  .load-more-wrap {
    padding: 8px;
    display: flex;
    justify-content: center;
  }

  .load-more-btn {
    border: none;
    border-radius: var(--radius-sm, 5px);
    background-color: var(--bg-elevated);
    color: var(--text-muted);
    font-size: 11px;
    font-weight: 600;
    padding: 6px 12px;
    cursor: pointer;
  }

  .load-more-btn:hover {
    background-color: var(--bg-hover);
    color: var(--text-main);
  }

  .empty-state {
    padding: 28px 16px;
    text-align: center;
    color: var(--text-dim);
  }

  .empty-title {
    margin: 0 0 4px;
    font-size: 12px;
    font-weight: 600;
    color: var(--text-muted);
  }

  .empty-sub {
    margin: 0;
    font-size: 11px;
    line-height: 1.45;
  }

  /* 4. Modal Footer */
  .modal-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 7px 12px;
    background-color: var(--bg-container);
    border: none;
    border-radius: var(--radius-lg, 8px);
    font-size: 10.5px;
    color: var(--text-dim);
  }

  @media (prefers-reduced-motion: reduce) {
    .modal-backdrop,
    .search-shell {
      animation: none;
    }
  }

  .footer-keys {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 12px;
  }

  .footer-keys kbd {
    display: inline-block;
    padding: 1px 5px;
    border-radius: 4px;
    background-color: var(--bg-elevated);
    color: var(--text-main);
    font-size: 10px;
    font-weight: 600;
    margin-right: 3px;
  }

  .footer-note {
    white-space: nowrap;
  }

  .fx-toggle-btn {
    padding: 2px 7px;
    border-radius: 5px;
    border: none;
    background: var(--surface-pill, color-mix(in srgb, var(--text-primary) 7%, transparent));
    color: var(--text-secondary);
    font-family: ui-monospace, SFMono-Regular, monospace;
    font-style: italic;
    font-weight: 700;
    font-size: 11px;
    cursor: pointer;
    transition: all 0.12s ease;
  }

  .fx-toggle-btn:hover,
  .fx-toggle-btn.active {
    color: var(--brand-primary);
    background: color-mix(in srgb, var(--brand-primary) 16%, transparent);
  }

  .formula-helper-strip {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 6px 10px;
    border-radius: 8px;
    background: var(--surface-card, color-mix(in srgb, var(--text-primary) 4%, transparent));
    flex-wrap: wrap;
  }

  .formula-ops-group,
  .formula-presets-group {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-wrap: wrap;
  }

  .formula-op-chip,
  .formula-preset-chip {
    padding: 2px 7px;
    border-radius: 5px;
    border: none;
    background: var(--surface-pill, color-mix(in srgb, var(--text-primary) 7%, transparent));
    color: var(--text-primary);
    font-size: 11px;
    cursor: pointer;
  }

  .formula-op-chip:hover,
  .formula-preset-chip:hover {
    background: color-mix(in srgb, var(--brand-primary) 18%, transparent);
    color: var(--brand-primary);
  }

  .formula-preview-card {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 10px 12px;
    border-radius: 10px;
    background: color-mix(in srgb, var(--brand-primary) 8%, transparent);
    transition: background 0.12s ease;
  }

  .formula-preview-card.valid {
    background: color-mix(in srgb, var(--status-ok, var(--bull-color)) 10%, transparent);
    cursor: pointer;
  }

  .formula-preview-card.valid:hover {
    background: color-mix(in srgb, var(--status-ok, var(--bull-color)) 16%, transparent);
  }

  .formula-preview-card.pending {
    background: color-mix(in srgb, var(--status-warn) 10%, transparent);
  }

  .formula-preview-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }

  .formula-badge {
    padding: 2px 7px;
    border-radius: 4px;
    font-size: 9.5px;
    font-weight: 700;
    letter-spacing: 0.04em;
    color: var(--brand-primary);
    background: color-mix(in srgb, var(--brand-primary) 16%, transparent);
  }

  .formula-hint-ok {
    font-size: 11px;
    color: var(--status-ok, var(--bull-color));
  }

  .formula-hint-warn {
    font-size: 11px;
    color: var(--status-warn);
  }

  .formula-preview-expr {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }

  .formula-display-text {
    font-size: 13px;
    font-weight: 700;
    color: var(--text-primary);
  }

  .formula-legs-row {
    display: flex;
    align-items: center;
    gap: 5px;
    flex-wrap: wrap;
  }

  .formula-leg-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 6px;
    border-radius: 4px;
    background: var(--surface-pill, color-mix(in srgb, var(--text-primary) 8%, transparent));
    font-size: 10.5px;
  }

  .formula-leg-prov {
    font-weight: 700;
    color: var(--brand-primary);
  }

  .formula-leg-sym {
    color: var(--text-secondary);
  }

  @media (max-width: 760px) {
    .three-pane-card {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    }

    .left-sidebar {
      display: none;
    }

    .footer-note {
      display: none;
    }
  }
</style>
