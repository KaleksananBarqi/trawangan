<script lang="ts">
  import {
    Search,
    X,
    HelpCircle,
    Grid,
    Code,
    Radio,
    Pencil,
    Sparkles,
    Zap,
    BookOpen,
  } from "@lucide/svelte";
  import Mt5SetupTutorialModal from "../Mt5SetupTutorialModal.svelte";
  import {
    SHORTCUT_GLOSSARY,
    filterShortcuts,
  } from "../../services/commandDispatcher";
  import { tr } from "../../i18n";
  import { SettingsSection, useSettingsHighlightContext } from "./primitives";
  import "./primitives/settings-shared.css";

  interface Props {
    onOpenGestureGuide?: () => void;
  }

  let { onOpenGestureGuide }: Props = $props();

  const getHighlightedId = useSettingsHighlightContext();

  let helpSearchQuery = $state("");
  let showMt5Tutorial = $state(false);

  let filteredShortcuts = $derived.by(() => {
    return filterShortcuts(helpSearchQuery);
  });

  let groupedShortcuts = $derived.by(() => {
    const groups: Record<string, typeof SHORTCUT_GLOSSARY> = {};
    for (const item of filteredShortcuts) {
      if (!groups[item.category]) groups[item.category] = [];
      groups[item.category].push(item);
    }
    return groups;
  });

  function translateCategoryName(
    cat: string,
    trFn: (jv: string, id: string, en: string) => string,
  ): string {
    switch (cat) {
      case "Navigasi & Simbol":
        return trFn(
          "Navigasi & Golek Koin",
          "Navigasi & Simbol",
          "Navigation & Symbols",
        );
      case "Alat Gambar (Drawing Tools)":
        return trFn(
          "Alat Gambar (Drawing Tools)",
          "Alat Gambar (Drawing Tools)",
          "Drawing Tools",
        );
      case "Alat Gambar & Anotasi":
        return trFn(
          "Alat Gambar & Corat-Coret",
          "Alat Gambar & Anotasi",
          "Drawings & Annotations",
        );
      case "Bar Replay (Simulasi)":
        return trFn(
          "Bar Replay (Latihan Backtest)",
          "Bar Replay (Simulasi)",
          "Bar Replay (Simulation)",
        );
      case "Analisis & Indikator":
        return trFn(
          "Analisa & Indikator",
          "Analisis & Indikator",
          "Analysis & Indicators",
        );
      case "Skala & Tampilan Grafik":
        return trFn(
          "Skala & Tampilan Chart",
          "Skala & Tampilan Grafik",
          "Scale & Chart View",
        );
      case "Timeframe Cepat":
        return trFn(
          "Pindah Timeframe Kilat",
          "Timeframe Cepat",
          "Quick Timeframes",
        );
      case "Sistem & Bantuan":
        return trFn("Sistem & Bantuan", "Sistem & Bantuan", "System & Help");
      default:
        return cat;
    }
  }
</script>

<div class="settings-page">
  <!-- Seksi Daftar Shortcut Keyboard -->
  <SettingsSection
    settingId="help.keyboard-shortcuts"
    title={$tr(
      "Markas Bantuan & Contekan Shortcut",
      "Pusat Bantuan & Panduan Shortcut",
      "Help Center & Keyboard Shortcuts",
    )}
    subtitle={$tr(
      "Apalno tombol shortcut iki ben tanganmu sat-set pas nggambar SNR, mbukak koin, lan nganalisa market.",
      "Gunakan tombol pintas keyboard berikut untuk mempercepat navigasi grafik, eksekusi alat gambar, dan analisis pasar.",
      "Master these keyboard shortcuts to speed up chart navigation, drawing execution, and market analysis.",
    )}
  >
    {#snippet headerActions()}
      <span class="settings-status-pill is-muted mono-nums help-f1-badge">
        <span>{$tr("Shortcut:", "Shortcut:", "Shortcut:")}</span>
        <kbd class="kbd-key">F1</kbd> / <kbd class="kbd-key">?</kbd>
      </span>
    {/snippet}

    <!-- Input Pencarian Cepat Shortcut -->
    <div class="shortcut-search-box">
      <Search size={14} class="search-icon-dim" />
      <input
        type="text"
        placeholder={$tr(
          "Golek tombol shortcut (conto: replay, alt, kursor, fit)...",
          "Cari tombol shortcut (e.g. replay, alt, kursor, fit)...",
          "Search shortcuts (e.g. replay, alt, cursor, fit)...",
        )}
        bind:value={helpSearchQuery}
        class="shortcut-search-input"
      />
      {#if helpSearchQuery}
        <button
          type="button"
          class="clear-search-btn"
          aria-label="Hapus pencarian shortcut"
          onclick={() => (helpSearchQuery = "")}
        >
          <X size={12} />
        </button>
      {/if}
    </div>

    <!-- Daftar Shortcut Per Kategori -->
    <div class="shortcut-categories-container">
      {#if Object.keys(groupedShortcuts).length === 0}
        <div class="empty-shortcut-state">
          <HelpCircle size={24} class="text-dim" />
          <span
            >{$tr(
              `Gak nemu shortcut sing cocok karo "${helpSearchQuery}", Rek.`,
              `Tidak ada tombol shortcut yang cocok dengan "${helpSearchQuery}".`,
              `No keyboard shortcuts matched "${helpSearchQuery}".`,
            )}</span
          >
        </div>
      {/if}

      {#each Object.entries(groupedShortcuts) as [categoryName, items]}
        <div class="shortcut-category-card">
          <div class="category-header">
            <span class="category-title"
              >{translateCategoryName(categoryName, $tr)}</span
            >
            <span class="category-count mono-nums"
              >{items.length} {$tr("shortcut", "pintasan", "shortcuts")}</span
            >
          </div>

          <div class="shortcut-items-table">
            {#each items as item}
              <div class="shortcut-row">
                <div class="shortcut-keys-wrapper">
                  {#each item.keys as keyPart, idx}
                    <kbd class="kbd-key mono-nums">{keyPart}</kbd>
                    {#if idx < item.keys.length - 1}
                      <span class="kbd-plus">+</span>
                    {/if}
                  {/each}
                </div>
                <div class="shortcut-desc">{item.desc}</div>
              </div>
            {/each}
          </div>
        </div>
      {/each}
    </div>
  </SettingsSection>

  <!-- Panduan Fitur Inti (Quick Guide) -->
  <SettingsSection
    settingId="help.feature-guides"
    title={$tr(
      "Contekan Kilat Fitur Andalan",
      "Panduan Ringkas Fitur Utama",
      "Core Feature Quick Guides",
    )}
  >
    <div class="feature-guides-grid">
      <div class="feature-guide-card">
        <div class="guide-card-header">
          <Grid size={14} class="text-cyan" />
          <span class="guide-card-title"
            >{$tr(
              "Multi-Chart & Sinkronisasi",
              "Multi-Chart & Sinkronisasi",
              "Multi-Chart & Grid Sync",
            )}</span
          >
        </div>
        <p class="guide-card-body">
          {$tr(
            "Pilih tata letak multi-chart (1, 2 Horisontal, 2 Vertikal, 4 Grid) liwat menu Workspace & Layout. Uripno sinkronisasi kursor crosshair, geseran waktu viewport, koin, lan gambar langsung teko menu Actions nang header.",
            "Pilih tata letak multi-chart (1, 2 Horisontal, 2 Vertikal, 4 Grid) lewat menu Workspace & Layout. Aktifkan sinkronisasi kursor crosshair, gerakan waktu viewport, simbol, dan objek gambar secara langsung lewat menu Actions di header.",
            "Switch multi-chart layouts (1, 2 Horizontal, 2 Vertical, 4 Grid) via the Workspace & Layout menu. Toggle crosshair, time viewport, symbol, and drawing sync from the header Actions menu.",
          )}
        </p>
      </div>

      <div class="feature-guide-card">
        <div class="guide-card-header">
          <Code size={14} class="text-bull" />
          <span class="guide-card-title">Pine Script v6 IDE & Backtester</span>
        </div>
        <p class="guide-card-body">
          {$tr(
            "Bukak Pine Script v6 IDE liwat ikon <> nang Right Dock Rail, Library Indikator (Edit di IDE / + Buat Skrip Baru), Unified Object Tree, utawa pencet Alt+E gawe ngoprek indikator lan ngetes strategi nang Web Worker lokal.",
            "Buka Pine Script v6 IDE lewat ikon <> di Right Dock Rail, Library Indikator (Edit di IDE / + Buat Skrip Baru), ikon <> pada Unified Object Tree, atau pintasan Alt+E untuk membuat, menyunting, dan mengevaluasi indikator serta strategi kuantitatif di Web Worker independen.",
            "Open the Pine Script v6 IDE via the <> icon in the Right Dock Rail, Indicator Library, Unified Object Tree, or press Alt+E to write and backtest custom indicators inside an isolated Web Worker.",
          )}
        </p>
      </div>

      <div class="feature-guide-card">
        <div class="guide-card-header">
          <Radio size={14} class="text-amber" />
          <span class="guide-card-title"
            >{$tr(
              "Data Feed Multi-Bursa",
              "Data Feed Binance & Bitunix",
              "Multi-Exchange Market Feeds",
            )}</span
          >
        </div>
        <p class="guide-card-body">
          {$tr(
            "Gonta-ganti sumber data live antarane Binance, Indodax IDR, Bitunix Futures, Hyperliquid, lan Coinbase nang tab Data Feed Pasar. Kabeh koin spot, perpetual .P, saham IDX, lan XAUUSD langsung jalan mulus!",
            "Ganti penyedia feed live antara Binance Futures dan Bitunix Futures di tab Data Feed. trawangan Terminal mendukung format koin perpetual standar dan simbol .P secara mulus.",
            "Switch live market feeds across Binance, Indodax IDR, Bitunix Futures, Hyperliquid, and Coinbase in the Data Feed tab with seamless .P perpetual symbol support.",
          )}
        </p>
      </div>

      <div
        class="feature-guide-card"
        class:is-highlighted={getHighlightedId() === "help.draw-by-holding"}
        data-setting-id="help.draw-by-holding"
      >
        <div class="guide-card-header">
          <Pencil size={14} class="text-cyan" />
          <span class="guide-card-title">Draw by Holding (Gesture Engine)</span>
        </div>
        <p class="guide-card-body">
          {$tr(
            "Tahan tombol ~ utawa pencet Shift+D nang kanvas chart gawe nggambar bebas sat-set! Goresanmu otomatis dadi Trend Line, Ray, Horizontal Line, Box, Ellipse, Fib, Polyline, Arrow, utawa coret zig-zag (Scribble to Erase) gawe mbusek.",
            "Tahan tombol ~ atau aktifkan mode Shift+D di kanvas grafik untuk menggambar bebas. Goresan otomatis dikenali menjadi Trend Line, Ray, Horizontal Line, Box, Ellipse, Fib, Polyline, Arrow, atau Scribble to Erase.",
            "Hold ~ or toggle Shift+D on the chart canvas to sketch freehand. Strokes automatically snap into Trend Lines, Rays, Horizontal Lines, Boxes, Ellipses, Fibs, Polylines, Arrows, or Scribble-to-Erase.",
          )}
        </p>
        {#if onOpenGestureGuide}
          <button
            type="button"
            class="settings-btn guide-action-btn"
            onclick={() => onOpenGestureGuide?.()}
          >
            <Sparkles size={11} />
            <span
              >{$tr(
                "Bukak Panduan Gambar...",
                "Buka Panduan Visual...",
                "Open Visual Gesture Guide...",
              )}</span
            >
          </button>
        {/if}
      </div>

      <div class="feature-guide-card">
        <div class="guide-card-header">
          <Zap size={14} class="text-cyan" />
          <span class="guide-card-title">MetaTrader 5 (MT5) Local Bridge</span>
        </div>
        <p class="guide-card-body">
          {$tr(
            "Sambungno terminal MT5 lokal nang PC-mu (Windows utawa Linux/Wine) gawe narik chart live CopyRates, simbol MarketWatch (MT5:), lan eksekusi order manual (Opt-In).",
            "Hubungkan terminal desktop MetaTrader 5 lokal di PC Anda (Windows atau Linux/Wine) untuk feed grafik CopyRates, simbol MarketWatch (MT5:), dan eksekusi order manual (Opt-In).",
            "Connect your local MetaTrader 5 desktop terminal (Windows or Linux/Wine) for live CopyRates charts, MarketWatch symbols (MT5:), and opt-in manual execution."
          )}
        </p>
        <button
          type="button"
          class="settings-btn guide-action-btn"
          onclick={() => (showMt5Tutorial = true)}
        >
          <BookOpen size={11} />
          <span>{$tr("Bukak Tutorial Setup MT5...", "Buka Tutorial Setup MT5...", "Open MT5 Setup Tutorial...")}</span>
        </button>
      </div>
    </div>
  </SettingsSection>
</div>

<Mt5SetupTutorialModal
  isOpen={showMt5Tutorial}
  onClose={() => (showMt5Tutorial = false)}
/>

<style>
  .help-f1-badge {
    gap: 5px;
    padding: 4px 8px;
    border-radius: var(--radius-sm, 5px);
  }

  .shortcut-search-box {
    display: flex;
    align-items: center;
    gap: 8px;
    background-color: var(--bg-container, #141414);
    border: none;
    border-radius: var(--radius-md, 6px);
    padding: 7px 12px;
    margin-bottom: 6px;
    transition: background-color 0.14s ease, box-shadow 0.14s ease;
  }

  .shortcut-search-box:focus-within {
    background-color: var(--bg-elevated, #1e1e1e);
    box-shadow: 0 0 0 2px var(--border-focus, #ff69b4);
  }

  .shortcut-search-input {
    background: transparent;
    border: none;
    color: var(--text-main, #f7f7f7);
    font-size: var(--font-size-md, 12px);
    outline: none;
    flex: 1;
    min-width: 0;
  }

  .shortcut-search-input::placeholder {
    color: var(--text-dim, #808080);
  }

  .clear-search-btn {
    background: transparent;
    border: none;
    color: var(--text-dim, #808080);
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 2px;
    border-radius: var(--radius-xs, 4px);
  }

  .clear-search-btn:hover {
    color: var(--text-main, #f7f7f7);
    background-color: var(--bg-hover, #262626);
  }

  .shortcut-categories-container {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .shortcut-category-card {
    background-color: var(--bg-panel, #171717);
    border: none;
    border-radius: var(--radius-md, 6px);
    overflow: hidden;
  }

  .category-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 8px 12px;
    background-color: var(--bg-elevated, #1e1e1e);
  }

  .category-title {
    font-size: var(--font-size-base, 11px);
    font-weight: 700;
    color: var(--text-main, #f7f7f7);
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .category-count {
    font-size: var(--font-size-sm, 10px);
    color: var(--text-dim, #808080);
  }

  .shortcut-items-table {
    display: flex;
    flex-direction: column;
  }

  .shortcut-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 7px 12px;
    border-bottom: 1px solid var(--border-hairline, rgba(255, 255, 255, 0.05));
    font-size: var(--font-size-base, 11px);
  }

  .shortcut-row:last-child {
    border-bottom: none;
  }

  .shortcut-keys-wrapper {
    display: flex;
    align-items: center;
    gap: 3px;
    flex-shrink: 0;
  }

  .kbd-key {
    background-color: var(--bg-container, #141414);
    border: none;
    border-radius: var(--radius-xs, 4px);
    padding: 2px 6px;
    font-size: var(--font-size-sm, 10px);
    font-weight: 600;
    color: var(--text-main, #f7f7f7);
    box-shadow: inset 0 -1px 0 rgba(255, 255, 255, 0.08);
  }

  .kbd-plus {
    color: var(--text-dim, #808080);
    font-size: 9px;
  }

  .shortcut-desc {
    color: var(--text-muted, #a3a3a3);
    text-align: right;
  }

  .empty-shortcut-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    padding: 28px;
    border-radius: var(--radius-md, 6px);
    background-color: var(--bg-panel, #171717);
    color: var(--text-dim, #808080);
    font-size: var(--font-size-md, 12px);
  }

  .feature-guides-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: 8px;
  }

  .feature-guide-card {
    background-color: var(--bg-panel, #171717);
    border: none;
    border-radius: var(--radius-md, 6px);
    padding: 12px 14px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    transition: background-color 0.14s ease;
  }

  .feature-guide-card:hover {
    background-color: var(--bg-elevated, #1e1e1e);
  }

  .guide-card-header {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .guide-card-title {
    font-size: var(--font-size-base, 11px);
    font-weight: 700;
    color: var(--text-main, #f7f7f7);
  }

  .guide-card-body {
    font-size: 10.5px;
    color: var(--text-muted, #a3a3a3);
    line-height: 1.45;
    margin: 0;
  }

  .guide-action-btn {
    margin-top: 4px;
    align-self: flex-start;
    padding: 5px 9px;
    font-size: var(--font-size-sm, 10px);
    background-color: color-mix(in srgb, var(--brand-cyan, #38bdf8) 14%, var(--bg-container, #141414));
    color: var(--brand-cyan, #38bdf8);
  }

  .guide-action-btn:hover:not(:disabled) {
    background-color: color-mix(in srgb, var(--brand-cyan, #38bdf8) 24%, var(--bg-container, #141414));
  }

  .feature-guides-grid :global(.text-cyan) { color: var(--brand-cyan, #38bdf8); }
  .feature-guides-grid :global(.text-bull) { color: var(--bull-color, #3fb950); }
  .feature-guides-grid :global(.text-amber) { color: var(--status-warn, #f59e0b); }
  :global(.search-icon-dim) { color: var(--text-dim, #808080); flex-shrink: 0; }
  :global(.text-dim) { color: var(--text-dim, #808080); }
</style>
