<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { Search, X, Check, Plus, ArrowRight, CornerDownLeft, Sparkles, TrendingUp, Layers } from '@lucide/svelte';
  import { marketFeed } from '../services/market';
  import { getSearchResultKey, parseAdaptiveSymbol } from '../services/market/symbolSearchService';
  import { isMacroIndexSymbol } from '../services/macroIndexCatalog';
  import { formatPriceWithQuoteSymbol } from '../services/priceScaleLabelService';
  import SymbolLogo from './common/SymbolLogo.svelte';
  import { formatWatchlistEntry, isSymbolInWatchlist } from '../services/watchlistUtils';
  import { applySearchInputFocus, type SearchTriggerSource } from '../services/symbolSearchFocusGuard';
  import {
    loadRecentSymbolSearches,
    recordRecentSymbolSearch,
    clearRecentSymbolSearches
  } from '../services/persistence/uiPreferencesHelper';
  import type { MarketSearchResult } from '../types/market';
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
    onClose,
  }: Props = $props();

  const DEFAULT_VISIBLE_LIMIT = 60;

  let query = $state('');
  let filterType = $state<SearchFilterType>('all');
  let assetCategory = $state<'all' | 'crypto' | 'forex' | 'macro' | 'idx' | 'metals_indices'>('all');
  let selectedExchange = $state<string>('all');
  let selectedQuote = $state<'all' | 'IDR' | 'USDT' | 'BTC' | 'USD'>('all');
  let searchResults = $state<MarketSearchResult[]>([]);
  let visibleLimit = $state(DEFAULT_VISIBLE_LIMIT);
  let idxCatalogReady = $state(false);
  let selectedIndex = $state(0);
  let searchInputEl = $state<HTMLInputElement | null>(null);
  let recentSearches = $state<string[]>([]);
  let liveTickerMap = $state<Record<string, { price: number; change24h: number }>>({});
  let availableProviders = $state<import('../types/market').ProviderConfig[]>([]);
  let searchRequestSeq = 0;

  const visibleResults = $derived(searchResults.slice(0, visibleLimit));
  const showYahooDelayBanner = $derived(
    assetCategory === 'idx' ||
      assetCategory === 'metals_indices' ||
      selectedExchange === 'yahoo' ||
      activeProviderId === 'yahoo'
  );

  // Sinkronkan initialQuery serta picu lazy-load katalog IDX saat modal dibuka
  $effect(() => {
    if (isOpen) {
      query = initialQuery || '';
      selectedIndex = 0;
      visibleLimit = DEFAULT_VISIBLE_LIMIT;
      if (!idxCatalogReady) {
        marketFeed.ensureIdxCatalogLoaded?.().then(() => {
          idxCatalogReady = true;
        });
      }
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

  async function addRecentSearch(sym: string) {
    try {
      recentSearches = await recordRecentSymbolSearch(sym, recentSearches);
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

  function filterByAssetCategory(items: MarketSearchResult[]): MarketSearchResult[] {
    if (assetCategory === 'crypto') {
      return items.filter(
        (r) =>
          r.provider !== 'Yahoo Finance' &&
          r.provider !== 'Macro Index' &&
          r.provider !== 'Dukascopy Bank' &&
          r.provider !== 'MetaTrader 5'
      );
    }
    if (assetCategory === 'forex') {
      return items.filter((r) => r.provider === 'Dukascopy Bank');
    }
    if (assetCategory === 'macro') {
      return items.filter((r) => r.provider === 'Macro Index' || isMacroIndexSymbol(r.symbol));
    }
    if (assetCategory === 'idx') {
      return items.filter((r) => r.symbol.endsWith('.JK') || r.symbol === '^JKSE' || r.symbol === '^JKLQ45');
    }
    if (assetCategory === 'metals_indices') {
      return items.filter(
        (r) =>
          r.symbol.includes('=F') ||
          (r.symbol.startsWith('^') && r.symbol !== '^JKSE' && r.symbol !== '^JKLQ45') ||
          r.symbol === 'QQQ' ||
          r.symbol === 'SPY' ||
          (r.provider === 'Dukascopy Bank' &&
            (r.symbol === 'XAUUSD' || r.symbol === 'XAGUSD' || r.symbol === 'USOIL' || r.symbol === 'BRENT'))
      );
    }
    return items;
  }

  // Perbarui hasil pencarian saat query, filter, exchange, atau quote berubah
  $effect(() => {
    if (isOpen) {
      void idxCatalogReady;
      const reqSeq = ++searchRequestSeq;
      visibleLimit = DEFAULT_VISIBLE_LIMIT;
      loadRecentSearches();
      marketFeed.getSavedProviders().then((res) => (availableProviders = res));

      let effectiveExchange = selectedExchange;
      let effectiveQuote = selectedQuote;

      if (assetCategory === 'idx') {
        effectiveExchange = 'yahoo';
        effectiveQuote = 'IDR';
      } else if (assetCategory === 'forex') {
        effectiveExchange = 'dukascopy';
      } else if (assetCategory === 'metals_indices') {
        if (effectiveExchange !== 'yahoo' && effectiveExchange !== 'dukascopy') {
          effectiveExchange = 'all';
        }
        effectiveQuote = 'USD';
      } else if (assetCategory === 'macro') {
        effectiveExchange = 'macro';
        effectiveQuote = 'all';
      } else if (assetCategory === 'crypto') {
        if (effectiveExchange === 'yahoo' || effectiveExchange === 'dukascopy' || effectiveExchange === 'macro') {
          effectiveExchange = 'all';
        }
      }

      // Respon Instan (< 5ms) dari cache lokal / registry offline sebelum agregasi jaringan
      const localResults = filterByAssetCategory(
        marketFeed.searchLocalSymbols(query, {
          filterType,
          exchange: effectiveExchange as any,
          quoteAsset: effectiveQuote,
        })
      );
      if (localResults.length > 0 || assetCategory === 'macro') {
        searchResults = localResults;
        selectedIndex = 0;
      }

      marketFeed
        .searchSymbols(query, {
          filterType,
          exchange: effectiveExchange as any,
          quoteAsset: effectiveQuote,
        })
        .then((res) => {
          if (reqSeq !== searchRequestSeq || !isOpen) return;
          const list = filterByAssetCategory(res);

          searchResults = list;
          selectedIndex = 0;

          // Indeks makro hanya membaca cache in-memory agar modal pencarian tidak memicu request latar belakang.
          const macroCachedPatch: Record<string, { price: number; change24h: number }> = {};
          for (const item of list) {
            if (item.provider === 'Macro Index' || isMacroIndexSymbol(item.symbol)) {
              const snap = marketFeed.getTickerSnapshot(item.symbol);
              if (snap && snap.price > 0) {
                macroCachedPatch[item.symbol] = snap;
              }
            }
          }
          if (Object.keys(macroCachedPatch).length > 0) {
            liveTickerMap = { ...liveTickerMap, ...macroCachedPatch };
          }

          // Ambil preview ticker 24h hanya untuk instrumen bursa non-makro (maks 20 item).
          const nonMacroSymbols = list
            .filter((r) => r.provider !== 'Macro Index' && !isMacroIndexSymbol(r.symbol))
            .slice(0, 20)
            .map((r) => r.symbol);
          if (nonMacroSymbols.length > 0) {
            marketFeed
              .getWatchlistTickers(nonMacroSymbols)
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

  function scrollSelectedIntoView() {
    tick().then(() => {
      const el = document.querySelector('.result-item-row.highlighted');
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
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (visibleResults.length > 0) {
        selectedIndex = (selectedIndex + 1) % visibleResults.length;
        scrollSelectedIntoView();
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (visibleResults.length > 0) {
        selectedIndex = (selectedIndex - 1 + visibleResults.length) % visibleResults.length;
        scrollSelectedIntoView();
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (visibleResults[selectedIndex]) {
        handlePickSymbol(visibleResults[selectedIndex].symbol, visibleResults[selectedIndex].provider);
      }
    }
  }

  function handlePickSymbol(sym: string, providerId?: string) {
    addRecentSearch(sym);
    onSelectSymbol(sym, providerId);
    onClose();
  }

  function handleToggleWatchlist(e: MouseEvent, sym: string) {
    e.stopPropagation();
    e.preventDefault();
    onToggleWatchlistSymbol?.(sym);
  }
</script>

<svelte:window onkeydown={handleKeyDown} />

{#if isOpen}
  <!-- Backdrop -->
  <div
    class="modal-backdrop"
    onclick={onClose}
    role="presentation"
  >
    <!-- Modal Window (Click propagation stopped) -->
    <div
      class="search-modal-card obsidian-panel"
      onclick={(e) => e.stopPropagation()}
      role="dialog"
      aria-modal="true"
      aria-label="Pencarian Simbol Kripto"
    >
      <!-- Top Input & Action Bar -->
      <div class="search-input-header">
        <div class="search-input-box">
          <Search size={16} class="search-icon" />
          <input
            bind:this={searchInputEl}
            bind:value={query}
            type="text"
            placeholder={$tr('Golek koin kripto, forex, saham IDX, utawa emas (conto: BTC, EURUSD, XAUUSD, BBCA.JK)...', 'Cari kripto, forex, saham IDX, atau emas (misal: BTC, EURUSD, XAUUSD, BBCA.JK)...', 'Search crypto, forex, IDX stocks, or gold (e.g. BTC, EURUSD, XAUUSD, BBCA.JK)...')}
            class="modal-input mono-nums"
          />
          {#if query}
            <button
              type="button"
              class="clear-btn"
              title="Hapus pencarian"
              onclick={() => {
                query = '';
                searchInputEl?.focus();
              }}
            >
              <X size={14} />
            </button>
          {/if}
        </div>
        <button
          type="button"
          class="close-modal-btn"
          title="Tutup dialog (Esc)"
          onclick={onClose}
        >
          <X size={16} />
        </button>
      </div>

      <!-- Filter Tabs & Provider Context -->
      <div class="filter-toolbar">
        <!-- Baris Kategori Aset Utama (ADR-0021) -->
        <div class="asset-category-tabs">
          <button
            type="button"
            class="category-tab-btn {assetCategory === 'all' ? 'active' : ''}"
            onclick={() => (assetCategory = 'all')}
          >
            {$tr('Kabeh Aset', 'Semua Aset', 'All Assets')}
          </button>
          <button
            type="button"
            class="category-tab-btn {assetCategory === 'crypto' ? 'active' : ''}"
            onclick={() => (assetCategory = 'crypto')}
          >
            {$tr('Kripto', 'Kripto', 'Crypto')}
          </button>
          <button
            type="button"
            class="category-tab-btn {assetCategory === 'forex' ? 'active' : ''}"
            onclick={() => {
              assetCategory = 'forex';
              filterType = 'all';
              selectedQuote = 'all';
            }}
          >
            {$tr('Forex & Emas', 'Forex & Emas', 'Forex & Gold')}
          </button>
          <button
            type="button"
            class="category-tab-btn {assetCategory === 'macro' ? 'active' : ''}"
            onclick={() => {
              assetCategory = 'macro';
              filterType = 'all';
              selectedQuote = 'all';
              selectedExchange = 'all';
            }}
          >
            {$tr('Makro Kripto', 'Makro Kripto', 'Crypto Macro')}
          </button>
          <button
            type="button"
            class="category-tab-btn {assetCategory === 'idx' ? 'active' : ''}"
            onclick={() => (assetCategory = 'idx')}
          >
            {$tr('Saham Indo (IDX)', 'Saham Indo (IDX)', 'IDX Stocks')}
          </button>
          <button
            type="button"
            class="category-tab-btn {assetCategory === 'metals_indices' ? 'active' : ''}"
            onclick={() => (assetCategory = 'metals_indices')}
          >
            {$tr('Emas & Indeks', 'Komoditas & Indeks', 'Metals & Indices')}
          </button>
        </div>

        <div class="filter-primary-row">
          <div class="filter-tabs">
            <button
              type="button"
              class="filter-tab-btn {filterType === 'all' ? 'active' : ''}"
              onclick={() => (filterType = 'all')}
            >
              {$tr('Kabeh Tipe', 'Semua Tipe', 'All Types')}
            </button>
            <button
              type="button"
              class="filter-tab-btn {filterType === 'spot' ? 'active' : ''}"
              onclick={() => (filterType = 'spot')}
            >
              Spot
            </button>
            <button
              type="button"
              class="filter-tab-btn {filterType === 'perp' ? 'active' : ''}"
              onclick={() => (filterType = 'perp')}
            >
              <span class="perp-dot"></span> Perpetuals (.P)
            </button>
          </div>

          <div class="active-feed-info">
            <span class="feed-label">Sumber:</span>
            <span
              class="feed-badge {activeProviderId}"
              title={activeProviderId === 'macro'
                ? 'Indeks sintetis berbasis konstituen Top-30 non-stablecoin (CoinGecko + DefiLlama + Binance/Coinbase), akurasi ~99.2-99.8% terhadap indeks TradingView, riwayat ~1 tahun.'
                : undefined}
            >
              {activeProviderId === 'macro' ? 'MACRO SYNTHETIC (~1Y)' : activeProviderId === 'yahoo' ? 'YAHOO FINANCE (DELAYED 15M)' : activeProviderId === 'dukascopy' ? 'DUKASCOPY (FOREX & XAU)' : activeProviderId === 'mt5' ? 'MT5 LOCAL BRIDGE' : activeProviderId === 'indodax' ? 'INDODAX SPOT (IDR)' : activeProviderId === 'bitunix' ? 'BITUNIX FUTURES' : activeProviderId === 'bybit' ? 'BYBIT SPOT/PERP' : 'BINANCE SPOT/FUTURES'}
            </span>
          </div>
        </div>

        <!-- Baris Kedua: Exchange & Quote Filter Chips -->
        <div class="sub-filters-row">
          <div class="chips-group">
            <span class="chips-label">Bursa:</span>
            <button
              type="button"
              class="filter-chip {selectedExchange === 'all' ? 'active' : ''}"
              onclick={() => (selectedExchange = 'all')}
            >
              Semua
            </button>
            <button
              type="button"
              class="filter-chip {selectedExchange === 'indodax' ? 'active' : ''}"
              onclick={() => (selectedExchange = 'indodax')}
            >
              Indodax
            </button>
            <button
              type="button"
              class="filter-chip {selectedExchange === 'binance' ? 'active' : ''}"
              onclick={() => (selectedExchange = 'binance')}
            >
              Binance
            </button>
            <button
              type="button"
              class="filter-chip {selectedExchange === 'bitunix' ? 'active' : ''}"
              onclick={() => (selectedExchange = 'bitunix')}
            >
              Bitunix
            </button>
            <button
              type="button"
              class="filter-chip {selectedExchange === 'bybit' ? 'active' : ''}"
              onclick={() => (selectedExchange = 'bybit')}
            >
              Bybit
            </button>
            <button
              type="button"
              class="filter-chip {selectedExchange === 'dukascopy' ? 'active' : ''}"
              onclick={() => (selectedExchange = 'dukascopy')}
            >
              Dukascopy
            </button>
            <button
              type="button"
              class="filter-chip {selectedExchange === 'mt5' ? 'active' : ''}"
              onclick={() => (selectedExchange = 'mt5')}
            >
              MT5
            </button>
            {#each availableProviders.filter((p) => !['binance', 'indodax', 'bitunix', 'bybit', 'dukascopy', 'mt5', 'macro'].includes(p.id)) as cProv (cProv.id)}
              <button
                type="button"
                class="filter-chip {selectedExchange === cProv.id ? 'active' : ''}"
                onclick={() => (selectedExchange = cProv.id)}
              >
                {cProv.name}
              </button>
            {/each}
          </div>

          <div class="chips-divider"></div>

          <div class="chips-group">
            <span class="chips-label">Quote:</span>
            <button
              type="button"
              class="filter-chip {selectedQuote === 'all' ? 'active' : ''}"
              onclick={() => (selectedQuote = 'all')}
            >
              Semua
            </button>
            <button
              type="button"
              class="filter-chip {selectedQuote === 'IDR' ? 'active' : ''}"
              onclick={() => (selectedQuote = 'IDR')}
            >
              IDR (Rp)
            </button>
            <button
              type="button"
              class="filter-chip {selectedQuote === 'USDT' ? 'active' : ''}"
              onclick={() => (selectedQuote = 'USDT')}
            >
              USDT ($)
            </button>
            <button
              type="button"
              class="filter-chip {selectedQuote === 'BTC' ? 'active' : ''}"
              onclick={() => (selectedQuote = 'BTC')}
            >
              BTC (₿)
            </button>
            <button
              type="button"
              class="filter-chip {selectedQuote === 'USD' ? 'active' : ''}"
              onclick={() => (selectedQuote = 'USD')}
            >
              USD ($)
            </button>
          </div>
        </div>
      </div>

      <!-- Results List Container -->
      <div class="results-container">
        {#if showYahooDelayBanner}
          <div class="yahoo-delay-banner">
            <span class="delay-badge mono-nums">DELAYED 15M</span>
            <span class="delay-banner-text">
              {$tr(
                'Data Yahoo Finance (Saham IDX ~960+ emiten, Emas & Indeks) gratis tanpa API key, regane telat ~15 menit sesuai aturan bursa.',
                'Data Yahoo Finance (Saham IDX ~960+ emiten, Komoditas & Indeks) gratis tanpa API key dengan jeda ~15 menit sesuai regulasi bursa.',
                'Yahoo Finance data (960+ IDX stocks, Metals & Indices) is free without an API key, with a ~15m exchange delay.'
              )}
            </span>
          </div>
        {/if}

        {#if !query.trim() && recentSearches.length > 0}
          <div class="recent-searches-box">
            <div class="recent-header">
              <span class="recent-label">Terakhir Dicari</span>
              <button
                type="button"
                class="clear-recent-btn"
                onclick={clearRecentSearches}
              >
                Hapus
              </button>
            </div>
            <div class="recent-chips">
              {#each recentSearches as rSym}
                {@const parsedPair = parseAdaptiveSymbol(rSym)}
                <button
                  type="button"
                  class="recent-chip mono-nums"
                  onclick={() => handlePickSymbol(rSym)}
                >
                  <SymbolLogo baseAsset={parsedPair.baseAsset} quoteAsset={parsedPair.quoteAsset} symbol={rSym} size="xs" />
                  <span>{rSym}</span>
                  <ArrowRight size={10} class="recent-arrow" />
                </button>
              {/each}
            </div>
          </div>
        {/if}

        {#if searchResults.length > 0}
          <div class="results-summary-bar mono-nums">
            <span>
              {#if searchResults.length > visibleResults.length}
                {$tr(
                  `Nampilno ${visibleResults.length} teko ${searchResults.length} instrumen — ketik ticker/jeneng gawe nyaring`,
                  `Menampilkan ${visibleResults.length} dari ${searchResults.length} instrumen — ketik ticker/nama untuk menyaring`,
                  `Showing ${visibleResults.length} of ${searchResults.length} instruments — type ticker/name to filter`
                )}
              {:else}
                {$tr(
                  `${searchResults.length} instrumen ketemu`,
                  `${searchResults.length} instrumen cocok`,
                  `${searchResults.length} matching instruments`
                )}
              {/if}
            </span>
          </div>
          <div class="results-list" role="listbox">
            {#each visibleResults as item, index (getSearchResultKey(item))}
              {@const isWatchlisted = isSymbolInWatchlist(watchlistSymbols, item.symbol, item.provider)}
              {@const isCurrentChart = activeSymbol === item.symbol}
              {@const isHighlighted = selectedIndex === index}
              {@const isMacroItem = item.provider === 'Macro Index' || isMacroIndexSymbol(item.symbol)}
              {@const isYahooItem = item.provider === 'Yahoo Finance'}
              {@const isDukascopyItem = item.provider === 'Dukascopy Bank'}
              {@const isMt5Item = item.provider === 'MetaTrader 5'}

              <div
                class="result-item-row {isHighlighted ? 'highlighted' : ''} {isCurrentChart ? 'current-active' : ''}"
                onclick={() => handlePickSymbol(item.symbol, item.provider)}
                onkeydown={(e) => {
                  if (e.key === 'Enter') handlePickSymbol(item.symbol, item.provider);
                }}
                onmouseenter={() => (selectedIndex = index)}
                role="button"
                tabindex="0"
              >
                <!-- Left: Logo + Symbol + Type Tag + Name -->
                <div class="item-left">
                  <SymbolLogo baseAsset={item.baseAsset} quoteAsset={isMacroItem ? '' : item.quoteAsset} symbol={item.symbol} provider={item.provider} size="md" />
                  <div class="item-text-info">
                    <div class="symbol-title-row">
                      <span class="symbol-name mono-nums">{isMt5Item ? item.symbol : item.baseAsset}</span>
                      {#if !isMt5Item}
                        <span class="quote-currency mono-nums">
                          {#if isMacroItem}
                            {item.quoteAsset === '%' ? '%' : 'USD'}
                          {:else}
                            /{item.quoteAsset}
                          {/if}
                        </span>
                      {/if}
                      {#if item.type === 'index' || isMacroItem}
                        <span class="type-badge index mono-nums">INDEX</span>
                      {:else if item.type === 'perp'}
                        <span class="type-badge perp mono-nums">.P PERP</span>
                      {:else}
                        <span class="type-badge spot mono-nums">SPOT</span>
                      {/if}
                      {#if isYahooItem}
                        <span
                          class="delay-badge mono-nums"
                          title={$tr(
                            'Rega Yahoo Finance telat ~15 menit sesuai aturan bursa',
                            'Harga Yahoo Finance memiliki jeda ~15 menit sesuai regulasi bursa',
                            'Yahoo Finance prices are delayed ~15m per exchange rules'
                          )}
                        >
                          DELAYED 15M
                        </span>
                      {:else if isDukascopyItem}
                        <span
                          class="dukascopy-badge mono-nums"
                          title={$tr(
                            'Feed spot Forex & Logam Mulia gratis saka Dukascopy Bank tanpa API key',
                            'Feed spot Forex & Logam Mulia gratis dari Dukascopy Bank tanpa API key',
                            'Free no-API-key Forex & Spot Metals feed from Dukascopy Bank'
                          )}
                        >
                          DUKASCOPY SPOT
                        </span>
                      {:else if isMt5Item}
                        <span
                          class="dukascopy-badge mono-nums"
                          title={$tr(
                            'Feed langsung saka terminal MetaTrader 5 lokal via EA Bridge',
                            'Feed langsung dari terminal MetaTrader 5 lokal via EA Bridge',
                            'Live feed from your local MetaTrader 5 terminal via EA Bridge'
                          )}
                        >
                          MT5 LOCAL
                        </span>
                      {/if}
                    </div>
                    <div class="item-desc">
                      <span>{item.displayName}</span>
                      <span class="separator">·</span>
                      <span class="venue-tag">{item.provider}</span>
                    </div>
                  </div>
                </div>

                <!-- Right: Live Ticker Preview, Action Button & Active Marker -->
                <div class="item-right">
                  {#if liveTickerMap[item.symbol]}
                    {@const ticker = liveTickerMap[item.symbol]}
                    <div class="ticker-preview-col">
                      <span class="preview-price mono-nums">
                        {formatPricePreview(ticker.price, item.quoteAsset, item.symbol)}
                      </span>
                      <span class="preview-change mono-nums {ticker.change24h >= 0 ? 'pos' : 'neg'}">
                        {ticker.change24h >= 0 ? '+' : ''}{ticker.change24h.toFixed(2)}%
                      </span>
                    </div>
                  {/if}

                  {#if isCurrentChart}
                    <span class="active-chart-badge">
                      <span class="live-dot"></span> Aktif
                    </span>
                  {/if}

                  <button
                    type="button"
                    class="watchlist-toggle-btn {isWatchlisted ? 'in-watchlist' : 'add-action'}"
                    title={isWatchlisted ? 'Hapus dari Watchlist' : 'Tambahkan ke Watchlist'}
                    onclick={(e) => handleToggleWatchlist(e, formatWatchlistEntry(item.symbol, item.provider))}
                    onpointerdown={(e) => e.stopPropagation()}
                  >
                    {#if isWatchlisted}
                      <Check size={12} />
                      <span>Watchlist</span>
                    {:else}
                      <Plus size={12} />
                      <span>Watchlist</span>
                    {/if}
                  </button>

                  <div class="select-indicator" title="Buka Chart">
                    <CornerDownLeft size={13} />
                  </div>
                </div>
              </div>
            {/each}
            {#if searchResults.length > visibleResults.length}
              <button
                type="button"
                class="load-more-btn mono-nums"
                onclick={() => (visibleLimit += DEFAULT_VISIBLE_LIMIT)}
              >
                {$tr(
                  `Tampilno +${Math.min(DEFAULT_VISIBLE_LIMIT, searchResults.length - visibleResults.length)} maneh (${searchResults.length - visibleResults.length} turahan)`,
                  `Muat +${Math.min(DEFAULT_VISIBLE_LIMIT, searchResults.length - visibleResults.length)} lagi (sisa ${searchResults.length - visibleResults.length})`,
                  `Show +${Math.min(DEFAULT_VISIBLE_LIMIT, searchResults.length - visibleResults.length)} more (${searchResults.length - visibleResults.length} remaining)`
                )}
              </button>
            {/if}
          </div>
        {:else}
          <div class="empty-results-box">
            <Search size={28} class="empty-icon" />
            <span class="empty-title">{$tr('Gak nemu koin sing cocok, Rek', 'Tidak ada instrumen yang cocok', 'No matching symbols found')}</span>
            <span class="empty-subtitle">
              {$tr('Jajal golek ticker liyane utawa ketik format', 'Coba cari ticker lain atau gunakan format simbol seperti', 'Try another ticker or symbol format such as')} <code>BTC/IDR</code> / <code>BTCUSDT.P</code>
            </span>
          </div>
        {/if}
      </div>

      <!-- Footer: Keyboard Navigation Helper -->
      <div class="modal-footer">
        <div class="shortcut-hints">
          <span class="shortcut-item">
            <kbd>↑</kbd> <kbd>↓</kbd> {$tr('Geser', 'Navigasi', 'Navigate')}
          </span>
          <span class="shortcut-item">
            <kbd>↵ Enter</kbd> {$tr('Bukak nang Chart', 'Buka di Chart', 'Open Chart')}
          </span>
          <span class="shortcut-item">
            <kbd>Esc</kbd> {$tr('Tutup', 'Tutup', 'Close')}
          </span>
        </div>
        <div class="footer-tip">
          <span>{$tr('Tip: Simbol mburi', 'Tip: Simbol berakhiran', 'Tip: Symbols ending in')} <b>.P</b> {$tr('iku Futures Perpetual', 'memuat data Futures Perpetual', 'load Perpetual Futures')}</span>
        </div>
      </div>
    </div>
  </div>
{/if}

<style>
  .modal-backdrop {
    position: fixed;
    inset: 0;
    z-index: 1000;
    background-color: rgba(0, 0, 0, 0.75);
    backdrop-filter: blur(4px);
    display: flex;
    align-items: flex-start;
    justify-content: center;
    padding-top: 10vh;
    animation: fadeIn 0.15s ease-out;
  }

  @keyframes fadeIn {
    from { opacity: 0; }
    to { opacity: 1; }
  }

  .search-modal-card {
    width: 580px;
    max-width: 92vw;
    background-color: var(--bg-surface, #0F0F0F);
    border: 1px solid var(--border-subtle, #202020);
    border-radius: var(--radius-xl, 10px);
    box-shadow: 0 24px 64px rgba(0, 0, 0, 0.72), 0 0 0 1px rgba(255, 255, 255, 0.04);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    animation: slideDown 0.18s cubic-bezier(0.16, 1, 0.3, 1);
  }

  @keyframes slideDown {
    from {
      opacity: 0;
      transform: translateY(-12px) scale(0.98);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  /* Header Input Area */
  .search-input-header {
    display: flex;
    align-items: center;
    padding: 10px 14px;
    border-bottom: 1px solid var(--border-hairline, #1f2733);
    background-color: var(--bg-panel, #0f141c);
    gap: 10px;
  }

  .search-input-box {
    display: flex;
    align-items: center;
    gap: 10px;
    flex: 1;
  }

  :global(.search-icon) {
    color: var(--brand-primary, #00f090);
    flex-shrink: 0;
  }

  .modal-input {
    background: none;
    border: none;
    outline: none;
    font-size: 14px;
    font-weight: 500;
    color: var(--text-main, #f1f5f9);
    width: 100%;
    letter-spacing: 0.02em;
  }

  .modal-input::placeholder {
    color: var(--text-dim, #64748b);
    font-size: 13px;
  }

  .clear-btn, .close-modal-btn {
    background: none;
    border: none;
    color: var(--text-dim, #64748b);
    padding: 4px;
    border-radius: var(--radius-xs, 4px);
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: all 0.12s ease;
  }

  .clear-btn:hover, .close-modal-btn:hover {
    color: var(--text-main, #f1f5f9);
    background-color: var(--bg-hover, rgba(255, 255, 255, 0.08));
  }

  /* Filter Toolbar */
  .filter-toolbar {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 8px 14px;
    background-color: var(--bg-container, #161e29);
    border-bottom: 1px solid var(--border-hairline, #1f2733);
  }

  /* Asset Category Tabs */
  .asset-category-tabs {
    display: flex;
    align-items: center;
    gap: 6px;
    padding-bottom: 4px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.05);
  }

  .category-tab-btn {
    background: none;
    border: 1px solid transparent;
    color: var(--text-dim, #64748b);
    font-size: 11px;
    font-weight: 600;
    padding: 3px 8px;
    border-radius: var(--radius-xs, 4px);
    cursor: pointer;
    transition: all 0.12s ease;
  }

  .category-tab-btn:hover {
    color: var(--text-main, #f1f5f9);
    background-color: rgba(255, 255, 255, 0.04);
  }

  .category-tab-btn.active {
    color: var(--brand-primary, #00f090);
    background-color: rgba(0, 240, 144, 0.08);
    border-color: rgba(0, 240, 144, 0.25);
  }

  .filter-primary-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .sub-filters-row {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
    padding-top: 4px;
    border-top: 1px solid rgba(255, 255, 255, 0.04);
  }

  .chips-group {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .chips-label {
    font-size: 10px;
    font-weight: 600;
    color: var(--text-dim, #64748b);
    margin-right: 2px;
  }

  .chips-divider {
    width: 1px;
    height: 14px;
    background-color: var(--border-hairline, #2a3441);
  }

  .filter-chip {
    background: none;
    border: 1px solid var(--border-hairline, #2a3441);
    color: var(--text-muted, #94a3b8);
    font-size: 10px;
    font-weight: 500;
    padding: 2px 7px;
    border-radius: var(--radius-xs, 4px);
    cursor: pointer;
    transition: all 0.12s ease;
  }

  .filter-chip:hover {
    color: var(--text-main, #f1f5f9);
    background-color: rgba(255, 255, 255, 0.06);
  }

  .filter-chip.active {
    background-color: rgba(0, 240, 144, 0.12);
    border-color: rgba(0, 240, 144, 0.35);
    color: var(--brand-primary, #00f090);
    font-weight: 600;
  }

  .filter-tabs {
    display: flex;
    gap: 4px;
  }

  .filter-tab-btn {
    background: none;
    border: 1px solid transparent;
    color: var(--text-muted, #94a3b8);
    font-size: 11px;
    font-weight: 600;
    padding: 3px 8px;
    border-radius: var(--radius-xs, 4px);
    cursor: pointer;
    display: flex;
    align-items: center;
    gap: 5px;
    transition: all 0.12s ease;
  }

  .filter-tab-btn:hover {
    color: var(--text-main, #f1f5f9);
    background-color: var(--bg-hover, rgba(255, 255, 255, 0.05));
  }

  .filter-tab-btn.active {
    background-color: rgba(0, 240, 144, 0.12);
    border-color: rgba(0, 240, 144, 0.3);
    color: var(--brand-primary, #00f090);
  }

  .perp-dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background-color: #eab308;
  }

  .active-feed-info {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 10px;
  }

  .feed-label {
    color: var(--text-dim, #64748b);
  }

  .feed-badge {
    font-size: 9px;
    font-weight: 700;
    padding: 1px 5px;
    border-radius: 3px;
    letter-spacing: 0.04em;
  }

  .feed-badge.indodax {
    background-color: rgba(37, 99, 235, 0.15);
    color: #60a5fa;
    border: 1px solid rgba(37, 99, 235, 0.3);
  }

  .feed-badge.bitunix {
    background-color: rgba(6, 182, 212, 0.15);
    color: #22d3ee;
    border: 1px solid rgba(6, 182, 212, 0.3);
  }

  .feed-badge.bybit {
    background-color: color-mix(in srgb, var(--status-warn, #FBBF24) 14%, transparent);
    color: var(--status-warn, #FBBF24);
    border: 1px solid color-mix(in srgb, var(--status-warn, #FBBF24) 32%, transparent);
  }

  .feed-badge.binance {
    background-color: rgba(245, 158, 11, 0.15);
    color: #f59e0b;
    border: 1px solid rgba(245, 158, 11, 0.3);
  }

  .feed-badge.macro {
    background-color: color-mix(in srgb, var(--brand-cyan, #38bdf8) 14%, transparent);
    color: var(--brand-cyan, #38bdf8);
    border: 1px solid color-mix(in srgb, var(--brand-cyan, #38bdf8) 32%, transparent);
  }

  .feed-badge.yahoo {
    background-color: color-mix(in srgb, var(--status-warn, #FBBF24) 14%, transparent);
    color: var(--status-warn, #FBBF24);
    border: 1px solid color-mix(in srgb, var(--status-warn, #FBBF24) 32%, transparent);
  }

  .feed-badge.dukascopy,
  .dukascopy-badge {
    background-color: color-mix(in srgb, var(--brand-cyan, #38bdf8) 14%, transparent);
    color: var(--brand-cyan, #38bdf8);
    border: 1px solid color-mix(in srgb, var(--brand-cyan, #38bdf8) 32%, transparent);
  }

  .dukascopy-badge {
    flex-shrink: 0;
    font-size: 9px;
    font-weight: 700;
    padding: 1px 5px;
    border-radius: 3px;
    letter-spacing: 0.04em;
    line-height: 1.15;
  }

  /* Banner & Badge Jujur DELAYED 15M + Summary Pagination */
  .yahoo-delay-banner {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 7px 14px;
    background-color: color-mix(in srgb, var(--status-warn, #FBBF24) 9%, var(--bg-elevated, #151b24));
    border-bottom: 1px solid color-mix(in srgb, var(--status-warn, #FBBF24) 22%, transparent);
    font-size: 11px;
    line-height: 1.35;
    color: var(--text-muted, #94a3b8);
  }

  .delay-badge {
    flex-shrink: 0;
    font-size: 9px;
    font-weight: 700;
    padding: 1px 5px;
    border-radius: 3px;
    letter-spacing: 0.04em;
    line-height: 1.15;
    background-color: color-mix(in srgb, var(--status-warn, #FBBF24) 16%, transparent);
    color: var(--status-warn, #FBBF24);
    border: 1px solid color-mix(in srgb, var(--status-warn, #FBBF24) 35%, transparent);
  }

  .delay-banner-text {
    color: var(--text-muted, #94a3b8);
  }

  .results-summary-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 5px 14px;
    font-size: 10px;
    color: var(--text-dim, #64748b);
    background-color: var(--bg-elevated, rgba(255, 255, 255, 0.02));
    border-bottom: 1px solid rgba(255, 255, 255, 0.04);
  }

  .load-more-btn {
    width: 100%;
    padding: 9px 14px;
    border: none;
    background-color: var(--bg-elevated, rgba(255, 255, 255, 0.03));
    color: var(--brand-primary, #00f090);
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
    transition: background-color 0.12s ease;
  }

  .load-more-btn:hover {
    background-color: var(--bg-hover, rgba(255, 255, 255, 0.07));
  }

  /* Recent Searches */
  .recent-searches-box {
    padding: 10px 14px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.05);
    background-color: rgba(0, 0, 0, 0.2);
  }

  .recent-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 7px;
  }

  .recent-label {
    font-size: 10px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-dim, #64748b);
  }

  .clear-recent-btn {
    background: none;
    border: none;
    font-size: 10px;
    color: var(--text-dim, #64748b);
    cursor: pointer;
    padding: 0;
  }

  .clear-recent-btn:hover {
    color: #f87171;
  }

  .recent-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .recent-chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    background-color: var(--bg-container, #161e29);
    border: 1px solid var(--border-hairline, #2a3441);
    color: var(--text-main, #f1f5f9);
    font-size: 11px;
    font-weight: 600;
    padding: 3px 8px;
    border-radius: var(--radius-xs, 4px);
    cursor: pointer;
    transition: all 0.12s ease;
  }

  .recent-chip:hover {
    background-color: rgba(0, 240, 144, 0.12);
    border-color: rgba(0, 240, 144, 0.3);
    color: var(--brand-primary, #00f090);
  }

  :global(.recent-arrow) {
    color: var(--text-dim, #64748b);
  }

  /* Ticker Preview Column */
  .ticker-preview-col {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    margin-right: 4px;
    line-height: 1.2;
  }

  .preview-price {
    font-size: 11px;
    font-weight: 600;
    color: var(--text-main, #f1f5f9);
  }

  .preview-change {
    font-size: 10px;
    font-weight: 600;
  }

  .preview-change.pos {
    color: var(--brand-primary, #00f090);
  }

  .preview-change.neg {
    color: #ef4444;
  }

  /* Results List */
  .results-container {
    max-height: 380px;
    overflow-y: auto;
    background-color: var(--bg-surface, #121820);
  }

  .results-list {
    display: flex;
    flex-direction: column;
  }

  .result-item-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 8px 14px;
    border-bottom: 1px solid rgba(30, 41, 59, 0.3);
    cursor: pointer;
    transition: background-color 0.1s ease;
  }

  .result-item-row:hover,
  .result-item-row.highlighted {
    background-color: var(--bg-hover, rgba(255, 255, 255, 0.05));
  }

  .result-item-row.current-active {
    border-left: 2px solid var(--brand-primary, #00f090);
  }

  .item-left {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 10px;
  }

  .item-text-info {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .symbol-title-row {
    display: flex;
    align-items: center;
    gap: 5px;
  }

  .symbol-name {
    font-size: 13px;
    font-weight: 700;
    color: var(--text-main, #f1f5f9);
  }

  .quote-currency {
    font-size: 11px;
    color: var(--text-dim, #64748b);
  }

  .type-badge {
    font-size: 9px;
    font-weight: 700;
    padding: 1px 4px;
    border-radius: 3px;
    letter-spacing: 0.04em;
    line-height: 1;
  }

  .type-badge.perp {
    background-color: rgba(234, 179, 8, 0.16);
    color: #eab308;
    border: 1px solid rgba(234, 179, 8, 0.3);
  }

  .type-badge.spot {
    background-color: rgba(148, 163, 184, 0.12);
    color: #94a3b8;
    border: 1px solid rgba(148, 163, 184, 0.2);
  }

  .type-badge.index {
    background-color: color-mix(in srgb, var(--brand-cyan, #38bdf8) 14%, transparent);
    color: var(--brand-cyan, #38bdf8);
    border: 1px solid color-mix(in srgb, var(--brand-cyan, #38bdf8) 32%, transparent);
  }

  .item-desc {
    display: flex;
    align-items: center;
    gap: 4px;
    font-size: 11px;
    color: var(--text-muted, #94a3b8);
  }

  .separator {
    color: var(--text-dim, #64748b);
  }

  .venue-tag {
    font-size: 10px;
    color: var(--text-dim, #64748b);
  }

  .item-right {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .active-chart-badge {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 10px;
    font-weight: 600;
    color: var(--brand-primary, #00f090);
    background-color: rgba(0, 240, 144, 0.1);
    padding: 2px 6px;
    border-radius: 3px;
  }

  .live-dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background-color: var(--brand-primary, #00f090);
    box-shadow: 0 0 6px var(--brand-primary, #00f090);
  }

  .watchlist-toggle-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 10px;
    font-weight: 600;
    padding: 3px 7px;
    border-radius: var(--radius-xs, 4px);
    cursor: pointer;
    transition: all 0.12s ease;
  }

  .watchlist-toggle-btn.add-action {
    background-color: rgba(255, 255, 255, 0.05);
    border: 1px solid var(--border-hairline, #2a3441);
    color: var(--text-muted, #94a3b8);
  }

  .watchlist-toggle-btn.add-action:hover {
    background-color: rgba(0, 240, 144, 0.15);
    border-color: var(--brand-primary, #00f090);
    color: var(--brand-primary, #00f090);
  }

  .watchlist-toggle-btn.in-watchlist {
    background-color: rgba(59, 130, 246, 0.15);
    border: 1px solid rgba(59, 130, 246, 0.35);
    color: #60a5fa;
  }

  .watchlist-toggle-btn.in-watchlist:hover {
    background-color: rgba(239, 68, 68, 0.15);
    border-color: rgba(239, 68, 68, 0.35);
    color: #f87171;
  }

  .select-indicator {
    color: var(--text-dim, #64748b);
    display: flex;
    align-items: center;
    padding: 2px;
  }

  .result-item-row.highlighted .select-indicator {
    color: var(--brand-primary, #00f090);
  }

  /* Empty State */
  .empty-results-box {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 36px 20px;
    gap: 6px;
    text-align: center;
  }

  :global(.empty-icon) {
    color: var(--text-dim, #64748b);
    margin-bottom: 4px;
    opacity: 0.6;
  }

  .empty-title {
    font-size: 13px;
    font-weight: 600;
    color: var(--text-muted, #94a3b8);
  }

  .empty-subtitle {
    font-size: 11px;
    color: var(--text-dim, #64748b);
  }

  .empty-subtitle code {
    background-color: var(--bg-container, #161e29);
    color: var(--brand-primary, #00f090);
    padding: 1px 4px;
    border-radius: 3px;
    font-family: inherit;
  }

  /* Modal Footer */
  .modal-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 7px 14px;
    background-color: var(--bg-panel, #0f141c);
    border-top: 1px solid var(--border-hairline, #1f2733);
    font-size: 10px;
    color: var(--text-dim, #64748b);
  }

  .shortcut-hints {
    display: flex;
    gap: 12px;
  }

  .shortcut-item {
    display: flex;
    align-items: center;
    gap: 3px;
  }

  kbd {
    background-color: var(--bg-container, #161e29);
    border: 1px solid var(--border-hairline, #2a3441);
    border-radius: 3px;
    padding: 1px 4px;
    font-family: inherit;
    font-size: 9px;
    color: var(--text-muted, #94a3b8);
  }

  .footer-tip b {
    color: var(--brand-primary, #00f090);
  }
</style>
