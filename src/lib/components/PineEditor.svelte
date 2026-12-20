<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import {
    EditorView,
    keymap,
    lineNumbers,
    highlightActiveLine,
    highlightActiveLineGutter,
  } from '@codemirror/view';
  import { EditorState, Compartment } from '@codemirror/state';
  import { history, defaultKeymap, historyKeymap } from '@codemirror/commands';
  import { bracketMatching, syntaxHighlighting, HighlightStyle } from '@codemirror/language';
  import { tags as t } from '@lezer/highlight';
  import {
    Play,
    Save,
    FilePlus,
    X,
    Check,
    AlertCircle,
    ChevronDown,
    ChevronUp,
    FileCode,
    PlayCircle,
    BarChart3,
    Terminal,
    Copy,
    List,
    TrendingUp,
    ArrowUpRight,
    ArrowDownRight,
    Filter,
    ShieldCheck,
  } from '@lucide/svelte';
  import { marketFeed } from '../services/market';
  import { saveScript } from '../services/persistence';
  import { runPineStrategyBacktest } from '../services/strategyEngine';
  import {
    runPineValidationGate,
    validateAndDryRunPineScript,
    type PineValidationResult,
  } from '../services/pineValidationService';
  import { pineAlertBridge, type PineWarningRecord } from '../services/pineAlertBridge';
  import PineValidationModal from './PineValidationModal.svelte';
  import { tr } from '../i18n';
  import type {
    Candle,
    StrategyPerformanceSummary,
    StrategyTradeRecord,
    ThemePresetId,
    CustomThemePalette,
  } from '../types/market';
  import { THEME_PRESETS, resolveEffectiveThemeColors } from '../constants/themes';
  import { isDarkColor, withAlpha } from '../utils/colorUtils';

  interface Props {
    isOpen: boolean;
    initialCode?: string;
    initialTitle?: string;
    activeSymbol?: string;
    activeTimeframe?: string;
    providerId?: string;
    themePreset?: ThemePresetId;
    customPalette?: CustomThemePalette | null;
    getActiveCandles?: () => Candle[];
    onClose: () => void;
    onAddToChart: (code: string, title: string) => Promise<boolean>;
    onStrategyUpdate?: (summary: StrategyPerformanceSummary) => void;
  }

  let {
    isOpen,
    initialCode = '',
    initialTitle = 'Trawangan_Alpha_v6.pine',
    activeSymbol = 'BTCUSDT',
    activeTimeframe = '15m',
    providerId = 'binance',
    themePreset = 'signature',
    customPalette,
    getActiveCandles,
    onClose,
    onAddToChart,
    onStrategyUpdate,
  }: Props = $props();

  let editorContainer: HTMLDivElement | null = $state(null);
  let editorView: EditorView | null = null;

  let currentScriptId = $state<string | null>(null);
  let scriptTitle = $state(initialTitle || 'Trawangan_Alpha_v6.pine');
  let saveFeedback = $state(false);
  let isReadOnly = $state(false);
  let stashedActiveScript = $state<{
    code: string;
    title: string;
    id: string | null;
    isReadOnly: boolean;
  } | null>(null);

  // Status & Telemetry
  let isCompiling = $state(false);
  let isBacktesting = $state(false);
  let compileStatus = $state<'ready' | 'success' | 'error'>('ready');
  let compileDurationMs = $state(12);
  let lastErrorMessage = $state<string | null>(null);
  let isValidationModalOpen = $state(false);
  let isValidating = $state(false);
  let validationMode = $state<'save' | 'apply' | 'check'>('apply');
  let validationResult = $state<PineValidationResult | null>(null);

  // Status Bar Cursor Position
  let cursorLine = $state(1);
  let cursorCol = $state(1);

  // Collapsible Bottom Drawer (Console & Strategy Tester)
  let isDrawerOpen = $state(false);
  let activeDrawerTab = $state<'console' | 'performance' | 'trades'>('console');
  let tradeFilter = $state<'all' | 'long' | 'short' | 'open'>('all');

  // Strategy Tester Summary State
  let perf = $state<StrategyPerformanceSummary | null>(null);

  let filteredTrades = $derived.by(() => {
    const list = perf?.trades || [];
    if (tradeFilter === 'long') return list.filter((t) => t.direction === 'long');
    if (tradeFilter === 'short') return list.filter((t) => t.direction === 'short');
    if (tradeFilter === 'open') return list.filter((t) => t.status === 'open');
    return list;
  });

  let consoleLog = $state<{ msg: string; type: 'info' | 'success' | 'warn' | 'error'; time: string }[]>([
    { msg: 'PineTS Runtime Web Worker siap.', type: 'info', time: '12:00:00' },
  ]);
  let unsubPineWarning: (() => void) | null = null;

  const DEFAULT_BOILERPLATE = `//@version=6
strategy("Trawangan_Alpha_v6", overlay=true, margin_long=100, margin_short=100)

// Parameter input
fastLength = input.int(14, "Fast EMA Length")
slowLength = input.int(28, "Slow EMA Length")
src = input.source(close, "Source")

// Moving Averages
fastEMA = ta.ema(src, fastLength)
slowEMA = ta.ema(src, slowLength)

// Entry Conditions
longCondition = ta.crossover(fastEMA, slowEMA)
shortCondition = ta.crossunder(fastEMA, slowEMA)

if (longCondition)
    strategy.entry("Long #1", strategy.long)

if (shortCondition)
    strategy.close("Long #1")

// Plot lines
plot(fastEMA, "EMA Fast", color=#00F090, linewidth=2)
plot(slowEMA, "EMA Slow", color=#3B82F6, linewidth=2)
`;

  const themeCompartment = new Compartment();

  function buildPineHighlightStyle(dark: boolean, accent: string) {
    return HighlightStyle.define([
      { tag: t.keyword, color: dark ? '#FF79C6' : '#9B1D20', fontWeight: '600' },
      { tag: [t.name, t.deleted, t.character, t.propertyName, t.macroName], color: dark ? '#F8F8F2' : '#2D3748' },
      { tag: [t.function(t.variableName), t.labelName], color: dark ? '#50FA7B' : '#1A365D' },
      { tag: [t.color, t.constant(t.name), t.standard(t.name)], color: dark ? '#BD93F9' : '#5E1D1D' },
      { tag: [t.definition(t.name), t.separator], color: dark ? '#F8F8F2' : '#1A202C' },
      { tag: [t.typeName, t.className, t.number, t.changed, t.annotation, t.modifier, t.self, t.namespace], color: dark ? '#FFB86C' : '#C05621' },
      { tag: [t.operator, t.operatorKeyword, t.url, t.escape, t.regexp, t.link, t.special(t.string)], color: dark ? '#8BE9FD' : '#2B6CB0' },
      { tag: [t.meta, t.comment], color: dark ? '#6272A4' : '#718096', fontStyle: 'italic' },
      { tag: t.strong, fontWeight: 'bold' },
      { tag: t.emphasis, fontStyle: 'italic' },
      { tag: t.strikethrough, textDecoration: 'line-through' },
      { tag: t.link, color: accent, textDecoration: 'underline' },
      { tag: t.heading, fontWeight: 'bold', color: accent },
      { tag: [t.atom, t.bool, t.special(t.variableName)], color: dark ? '#BD93F9' : '#805AD5' },
      { tag: [t.processingInstruction, t.string, t.inserted], color: dark ? '#F1FA8C' : '#276749' },
      { tag: t.invalid, color: '#FF5555' },
    ]);
  }

  function buildPineTheme(preset: ThemePresetId = 'signature', palette?: CustomThemePalette) {
    const { background, foreground, textColor, isDark } = resolveEffectiveThemeColors(preset, palette);
    const cfg = THEME_PRESETS[preset] || THEME_PRESETS.signature;
    const isCustom = Boolean(palette && palette.enabled !== false);
    const accent = isCustom && palette?.candles?.bullBody ? palette.candles.bullBody : (cfg.tokens.brandPrimary || '#00F090');

    const themeExtension = EditorView.theme({
      '&': {
        backgroundColor: background,
        color: textColor,
        fontSize: '12px',
        fontFamily: "'JetBrains Mono', 'Fira Code', monospace",
        height: '100%',
      },
      '.cm-content': {
        caretColor: accent,
        padding: '8px 0',
        lineHeight: '1.6',
      },
      '.cm-cursor': {
        borderLeftColor: accent,
        borderLeftWidth: '2px',
      },
      '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
        backgroundColor: withAlpha(accent, 0.22) + ' !important',
      },
      '.cm-gutters': {
        backgroundColor: foreground,
        color: withAlpha(textColor, 0.45),
        borderRight: `1px solid ${withAlpha(textColor, 0.12)}`,
        minWidth: '38px',
      },
      '.cm-activeLineGutter': {
        backgroundColor: withAlpha(textColor, 0.08),
        color: accent,
      },
      '.cm-activeLine': {
        backgroundColor: withAlpha(textColor, 0.04),
      },
      '.cm-line': {
        padding: '0 8px',
      },
    }, { dark: isDark });

    return [
      themeExtension,
      syntaxHighlighting(buildPineHighlightStyle(isDark, accent), { fallback: true })
    ];
  }

  $effect(() => {
    const tp = themePreset;
    const cp = customPalette;
    if (editorView) {
      editorView.dispatch({
        effects: themeCompartment.reconfigure(buildPineTheme(tp, cp || undefined))
      });
    }
  });

  function appendWarningToConsole(warning: PineWarningRecord) {
    const time = new Date(warning.timestamp || Date.now()).toLocaleTimeString('id-ID', { hour12: false });
    const formatted = pineAlertBridge.formatWarningMessage(warning);
    consoleLog = [...consoleLog.slice(-50), { msg: formatted, type: 'warn', time }];
  }

  onMount(() => {
    initEditor(initialCode || DEFAULT_BOILERPLATE);
    for (const existingWarning of pineAlertBridge.getWarningHistory()) {
      appendWarningToConsole(existingWarning);
    }
    unsubPineWarning = pineAlertBridge.onWarning((warning) => {
      appendWarningToConsole(warning);
    });
  });

  onDestroy(() => {
    unsubPineWarning?.();
    unsubPineWarning = null;
    if (editorView) {
      editorView.destroy();
      editorView = null;
    }
  });

  function updateCursorPos(view: EditorView) {
    try {
      const pos = view.state.selection.main.head;
      const line = view.state.doc.lineAt(pos);
      cursorLine = line.number;
      cursorCol = pos - line.from + 1;
    } catch (_) {}
  }

  function initEditor(content: string) {
    if (!editorContainer) return;
    if (editorView) editorView.destroy();

    const startState = EditorState.create({
      doc: content,
      extensions: [
        lineNumbers(),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        bracketMatching(),
        history(),
        keymap.of([
          {
            key: 'Mod-s',
            run: () => {
              handleAddToChart();
              return true;
            },
          },
          ...defaultKeymap,
          ...historyKeymap,
        ]),
        EditorView.updateListener.of((update) => {
          if (update.selectionSet || update.docChanged) {
            updateCursorPos(update.view);
          }
        }),
        themeCompartment.of(buildPineTheme(themePreset, customPalette || undefined)),
      ],
    });

    editorView = new EditorView({
      state: startState,
      parent: editorContainer,
    });
    updateCursorPos(editorView);
  }

  export function loadScript(code: string, title: string, id?: string) {
    scriptTitle = title || 'Custom_Script.pine';
    currentScriptId = id || null;
    isReadOnly = title.includes('[Contoh]') || title.includes('[Bawaan]');

    if (!editorView && editorContainer) {
      initEditor(code);
    } else if (editorView) {
      editorView.dispatch({
        changes: { from: 0, to: editorView.state.doc.length, insert: code },
        selection: { anchor: 0 },
      });
      setTimeout(() => {
        editorView?.requestMeasure();
        editorView?.focus();
      }, 40);
    }
    compileStatus = 'ready';
    lastErrorMessage = null;
    addLog(`Skrip "${scriptTitle}" dimuat ke Pine Editor.`, 'info');
  }

  /**
   * Membuka draf baru (mis. dari `Rembug`) tanpa menimpa skrip aktif sebelumnya.
   * Skrip aktif dicadangkan ke `stashedActiveScript` agar dapat dipulihkan 1-klik.
   */
  export function openDraft(code: string, title: string) {
    const existingCode = getCode();
    if (existingCode.trim().length > 0 && existingCode.trim() !== code.trim()) {
      stashedActiveScript = {
        code: existingCode,
        title: scriptTitle || 'Untitled.pine',
        id: currentScriptId,
        isReadOnly,
      };
    }
    loadScript(code, title, undefined);
    addLog(`Draf baru "${title}" dibuka tanpa menimpa skrip aktif.`, 'info');
  }

  function restoreStashedScript() {
    if (!stashedActiveScript) return;
    const prev = stashedActiveScript;
    stashedActiveScript = null;
    loadScript(prev.code, prev.title, prev.id || undefined);
    isReadOnly = prev.isReadOnly;
  }

  function getCode(): string {
    return editorView ? editorView.state.doc.toString() : '';
  }

  function addLog(msg: string, type: 'info' | 'success' | 'warn' | 'error') {
    const time = new Date().toLocaleTimeString('id-ID', { hour12: false });
    consoleLog = [...consoleLog.slice(-50), { msg, type, time }];
  }

  function jumpToLine(line: number, column = 1) {
    if (!editorView) return;
    try {
      const doc = editorView.state.doc;
      const clampedLine = Math.max(1, Math.min(line, doc.lines));
      const lineInfo = doc.line(clampedLine);
      const colOffset = Math.max(0, Math.min((column || 1) - 1, lineInfo.length));
      const pos = lineInfo.from + colOffset;
      editorView.dispatch({
        selection: { anchor: pos },
        scrollIntoView: true,
      });
      editorView.focus();
    } catch (_) {}
  }

  /**
   * Gerbang validasi terpadu untuk Simpan & Tambah ke Chart:
   * menjalankan cek sintaks (prepare) + runtime dry-run terhadap sample candle aktif
   * sebelum menyimpan ke SQLite atau memasang indikator ke chart.
   */
  async function runUnifiedValidationGate(mode: 'save' | 'apply') {
    const code = getCode();
    if (!code.trim() || isCompiling || isValidating) return;

    isCompiling = true;
    isValidating = true;
    validationMode = mode;
    lastErrorMessage = null;
    const start = performance.now();
    const title = scriptTitle?.trim() || 'Untitled Script';

    addLog(
      mode === 'save'
        ? `Memvalidasi "${title}" sebelum menyimpan...`
        : `Memvalidasi sintaks & runtime dry-run "${title}"...`,
      'info'
    );

    try {
      const sampleCandles = getActiveCandles?.() ?? [];
      const gateResult = await runPineValidationGate({
        mode,
        code,
        title,
        scriptId: currentScriptId,
        candles: sampleCandles,
        symbol: activeSymbol,
        timeframe: activeTimeframe,
        fetchCandlesFallback: (sym, tf, limit) => marketFeed.getCandles(sym, tf, limit),
        saveScript,
        addToChart: onAddToChart,
        onAfterValidatedStrategy: async (declType) => {
          if (declType === 'strategy') {
            await executeStrategyBacktest(true);
          } else {
            perf = null;
          }
        },
      });

      validationResult = gateResult.validation;
      compileDurationMs = gateResult.validation.durationMs || Math.round(performance.now() - start) || 10;

      if (!gateResult.validation.ok) {
        compileStatus = 'error';
        const locStr = gateResult.validation.line
          ? ` (Baris ${gateResult.validation.line}${gateResult.validation.column ? `:${gateResult.validation.column}` : ''})`
          : '';
        lastErrorMessage = `${gateResult.validation.message}${locStr}`;
        isDrawerOpen = true;
        activeDrawerTab = 'console';
        isValidationModalOpen = true;
        addLog(
          `Validasi gagal di tahap ${gateResult.validation.stage}${locStr}: ${gateResult.validation.message}`,
          'error'
        );
        return;
      }

      addLog(
        `Lolos validasi 2 tahap (${gateResult.validation.declarationType}, ${gateResult.validation.sampleBarsCount} sample bars, ${compileDurationMs}ms).`,
        'info'
      );

      if (gateResult.saved && gateResult.scriptId) {
        currentScriptId = gateResult.scriptId;
        saveFeedback = true;
        setTimeout(() => {
          saveFeedback = false;
        }, 2000);
        addLog(`Skrip "${title}" disimpan ke SQLite.`, 'success');
      } else if (gateResult.saveError) {
        console.warn('Gagal autosave ke SQLite:', gateResult.saveError);
        addLog(`Peringatan simpan SQLite: ${gateResult.saveError}`, 'warn');
      }

      if (mode === 'save') {
        if (compileStatus === 'error') {
          compileStatus = 'ready';
        }
        return;
      }

      if (gateResult.applied) {
        compileStatus = 'success';
        addLog(`Kompilasi selesai (${compileDurationMs}ms). Aktif di chart.`, 'success');
      } else {
        compileStatus = 'error';
        lastErrorMessage = gateResult.applyError || 'Gagal menerapkan script ke chart canvas.';
        isDrawerOpen = true;
        activeDrawerTab = 'console';
        addLog(lastErrorMessage, 'error');
      }
    } catch (err: any) {
      compileStatus = 'error';
      lastErrorMessage = err?.message || String(err);
      isDrawerOpen = true;
      activeDrawerTab = 'console';
      addLog(`Runtime error: ${lastErrorMessage}`, 'error');
    } finally {
      isCompiling = false;
      isValidating = false;
    }
  }

  async function handleInspectValidation() {
    const code = getCode();
    if (!code.trim() || isValidating) return;

    validationMode = 'check';
    isValidating = true;
    isValidationModalOpen = true;

    try {
      const result = await validateAndDryRunPineScript({
        code,
        candles: getActiveCandles?.() ?? [],
        symbol: activeSymbol,
        timeframe: activeTimeframe,
        fetchCandlesFallback: (sym, tf, limit) => marketFeed.getCandles(sym, tf, limit),
      });
      validationResult = result;
      if (!result.ok) {
        compileStatus = 'error';
        lastErrorMessage = result.message;
      } else if (compileStatus === 'error') {
        compileStatus = 'ready';
        lastErrorMessage = null;
      }
    } finally {
      isValidating = false;
    }
  }

  async function handleAddToChart() {
    await runUnifiedValidationGate('apply');
  }

  async function handleSaveScript() {
    await runUnifiedValidationGate('save');
  }

  function handleNewScript() {
    currentScriptId = null;
    scriptTitle = 'Custom_Script_v6.pine';
    isReadOnly = false;
    if (editorView) {
      editorView.dispatch({
        changes: { from: 0, to: editorView.state.doc.length, insert: DEFAULT_BOILERPLATE },
        selection: { anchor: 0 },
      });
      setTimeout(() => editorView?.requestMeasure(), 30);
    } else {
      initEditor(DEFAULT_BOILERPLATE);
    }
    compileStatus = 'ready';
    lastErrorMessage = null;
    addLog('Template skrip baru siap diedit.', 'info');
  }

  function handleMakeCopy() {
    currentScriptId = null;
    scriptTitle = `${scriptTitle.replace(/\.pine$/, '')}_Salinan.pine`;
    isReadOnly = false;
    addLog(`Membuat salinan skrip sebagai "${scriptTitle}".`, 'info');
  }

  async function executeStrategyBacktest(silent = false): Promise<StrategyPerformanceSummary | null> {
    const code = getCode();
    if (!code.trim()) return null;

    isBacktesting = true;
    if (!silent) addLog(`Mengambil candle ${activeSymbol} & menjalankan backtest...`, 'info');

    try {
      const candles = await marketFeed.getCandles(activeSymbol, activeTimeframe, 600);
      if (!candles || candles.length === 0) {
        if (!silent) addLog('Tidak ada candle pasar tersedia.', 'error');
        isBacktesting = false;
        return null;
      }

      const res = await runPineStrategyBacktest(code, candles, {
        symbol: activeSymbol,
        timeframe: activeTimeframe,
      });
      if (res.success && res.summary) {
        perf = res.summary;
        onStrategyUpdate?.(res.summary);
        if (!silent) {
          addLog(`Backtest selesai (${res.executionTimeMs}ms). Net Profit: $${res.summary.netProfit}.`, 'success');
          isDrawerOpen = true;
          activeDrawerTab = 'performance';
        }
        return res.summary;
      } else {
        if (!silent) addLog(`Peringatan: ${res.error || 'Bukan tipe strategy()'}`, 'error');
        return null;
      }
    } catch (err: any) {
      if (!silent) addLog(`Error backtester: ${err.message || err}`, 'error');
      return null;
    } finally {
      isBacktesting = false;
    }
  }
</script>

<div class="pine-tv-panel">
  <!-- Top Header Toolbar (TradingView Style) -->
  <header class="tv-header">
    <div class="header-left">
      <div class="script-title-box">
        <FileCode size={13} class="icon-code" />
        <input
          type="text"
          bind:value={scriptTitle}
          class="script-name-input mono-nums"
          placeholder="Nama Skrip..."
        />
      </div>

      {#if stashedActiveScript}
        <button
          type="button"
          class="status-pill status-btn"
          title={$tr('Bali menyang skrip sadurunge', 'Kembali ke skrip sebelumnya', 'Restore previous script')}
          onclick={restoreStashedScript}
        >
          <span>{$tr('Bali:', 'Kembali:', 'Back:')} {stashedActiveScript.title}</span>
        </button>
      {/if}

      <!-- Status Pill (dapat diklik untuk membuka dialog pemeriksaan kode) -->
      {#if isCompiling}
        <span class="status-pill compiling">
          {$tr('Validasi...', 'Validasi...', 'Validating...')}
        </span>
      {:else if compileStatus === 'success'}
        <button
          type="button"
          class="status-pill success status-btn"
          title={$tr('Delok laporan pemeriksaan kode', 'Lihat laporan pemeriksaan kode', 'View code check report')}
          onclick={() => (validationResult ? (isValidationModalOpen = true) : handleInspectValidation())}
        >
          <Check size={10} />
          <span>{$tr('Aktif', 'Aktif', 'Active')}</span>
        </button>
      {:else if compileStatus === 'error'}
        <button
          type="button"
          class="status-pill error status-btn"
          title={$tr('Bukak detail error pemeriksaan kode', 'Buka detail error pemeriksaan kode', 'Open code check error details')}
          onclick={() => (validationResult ? (isValidationModalOpen = true) : handleInspectValidation())}
        >
          <AlertCircle size={10} />
          <span>Error</span>
        </button>
      {:else}
        <button
          type="button"
          class="status-pill ready status-btn"
          title={$tr('Cek sintaks & runtime dry-run', 'Periksa sintaks & runtime dry-run', 'Check syntax & runtime dry-run')}
          onclick={handleInspectValidation}
        >
          <ShieldCheck size={10} />
          <span>{$tr('Cek Kode', 'Cek Kode', 'Check')}</span>
        </button>
      {/if}
    </div>

    <!-- Actions Cluster -->
    <div class="header-right">
      <button
        class="tv-btn btn-primary"
        title={$tr('Validasi & pasang nang chart (Ctrl+S)', 'Validasi & terapkan ke chart (Ctrl+S)', 'Validate & apply to chart (Ctrl+S)')}
        disabled={isCompiling || isValidating}
        onclick={handleAddToChart}
      >
        <Play size={11} fill="currentColor" />
        <span>{$tr('Tambah ke Chart', 'Tambah ke Chart', 'Add to Chart')}</span>
      </button>

      <button
        class="tv-btn btn-secondary {saveFeedback ? 'btn-saved' : ''}"
        title={$tr('Validasi & simpen nang basis data offline', 'Validasi & simpan ke basis data offline', 'Validate & save to offline database')}
        disabled={isCompiling || isValidating}
        onclick={handleSaveScript}
      >
        {#if saveFeedback}
          <Check size={11} class="text-bull" />
          <span class="text-bull">{$tr('Kesimpen', 'Tersimpan', 'Saved')}</span>
        {:else}
          <Save size={11} />
          <span>{$tr('Simpen', 'Simpan', 'Save')}</span>
        {/if}
      </button>

      <button
        class="tv-btn btn-icon"
        title="Buat skrip baru"
        onclick={handleNewScript}
      >
        <FilePlus size={13} />
      </button>

      <button
        class="tv-btn btn-icon btn-close"
        title="Tutup Pine IDE (Esc)"
        onclick={onClose}
      >
        <X size={14} />
      </button>
    </div>
  </header>

  <!-- Read-Only Banner (jika skrip bawaan / contoh) -->
  {#if isReadOnly}
    <div class="readonly-banner">
      <AlertCircle size={12} class="banner-icon" />
      <span>Skrip ini hanya dapat dibaca. Untuk mengedit, buat salinan terlebih dahulu.</span>
      <button class="btn-copy-action" onclick={handleMakeCopy}>
        <Copy size={11} />
        <span>Buat Salinan</span>
      </button>
    </div>
  {/if}

  <!-- Error Summary Pill jika ada error kompilasi / validasi -->
  {#if compileStatus === 'error' && lastErrorMessage}
    <button
      type="button"
      class="error-banner"
      onclick={() => {
        if (validationResult) {
          isValidationModalOpen = true;
        } else {
          isDrawerOpen = true;
          activeDrawerTab = 'console';
        }
      }}
    >
      <AlertCircle size={12} class="text-bear" />
      <span class="err-text">{lastErrorMessage}</span>
      <span class="err-hint">
        {$tr('Klik gawe ndelok detail error', 'Klik untuk lihat detail error', 'Click to inspect error')}
      </span>
    </button>
  {/if}

  <!-- Main Code Area (CodeMirror Canvas) -->
  <div class="tv-editor-area" bind:this={editorContainer}></div>

  <!-- Bottom Status Bar -->
  <footer class="tv-status-bar mono-nums">
    <div class="status-left">
      <span>Baris {cursorLine}, Kolom {cursorCol}</span>
      <span class="separator">·</span>
      <span>Pine Script® v6</span>
    </div>

    <div class="status-right">
      <button
        class="drawer-toggle-btn {isDrawerOpen ? 'active' : ''}"
        onclick={() => (isDrawerOpen = !isDrawerOpen)}
      >
        <Terminal size={11} />
        <span>Console & Tester</span>
        {#if isDrawerOpen}
          <ChevronDown size={11} />
        {:else}
          <ChevronUp size={11} />
        {/if}
      </button>
    </div>
  </footer>

  <!-- Collapsible Bottom Drawer (Console & Strategy Tester) -->
  {#if isDrawerOpen}
    <div class="tv-drawer">
      <!-- Drawer Navigation Header -->
      <div class="drawer-tabs-header">
        <div class="tabs-group">
          <button
            class="drawer-tab {activeDrawerTab === 'console' ? 'active' : ''}"
            onclick={() => (activeDrawerTab = 'console')}
          >
            <Terminal size={11} />
            <span>Console ({consoleLog.length})</span>
          </button>

          <button
            class="drawer-tab {activeDrawerTab === 'performance' ? 'active' : ''}"
            onclick={() => (activeDrawerTab = 'performance')}
          >
            <BarChart3 size={11} />
            <span>Strategy Tester</span>
          </button>

          <button
            class="drawer-tab {activeDrawerTab === 'trades' ? 'active' : ''}"
            onclick={() => (activeDrawerTab = 'trades')}
          >
            <List size={11} />
            <span>Riwayat Transaksi ({perf?.trades?.length || 0})</span>
          </button>
        </div>

        <div class="drawer-actions">
          <button
            class="btn-run-backtest"
            disabled={isBacktesting}
            onclick={() => executeStrategyBacktest(false)}
          >
            <PlayCircle size={11} />
            <span>{isBacktesting ? 'Menguji...' : 'Uji Strategi'}</span>
          </button>

          <button
            class="btn-close-drawer"
            title="Sembunyikan drawer"
            onclick={() => (isDrawerOpen = false)}
          >
            <ChevronDown size={13} />
          </button>
        </div>
      </div>

      <!-- Drawer Content Pane -->
      <div class="drawer-body">
        {#if activeDrawerTab === 'console'}
          <div class="console-list mono-nums">
            {#each consoleLog as log}
              <div class="console-row {log.type}">
                <span class="log-time">{log.time}</span>
                <span class="log-msg">{log.msg}</span>
              </div>
            {/each}
          </div>
        {:else if activeDrawerTab === 'performance'}
          {#if perf}
            <div class="perf-metrics-grid mono-nums">
              <div class="metric-box">
                <span class="metric-title">NET PROFIT</span>
                <span class="metric-value {perf.netProfit >= 0 ? 'text-bull' : 'text-bear'}">
                  {perf.netProfit >= 0 ? '+' : ''}${perf.netProfit.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  <small>({perf.netProfitPercent}%)</small>
                </span>
              </div>

              <div class="metric-box">
                <span class="metric-title">WIN RATE</span>
                <span class="metric-value">{perf.winRate}%</span>
              </div>

              <div class="metric-box">
                <span class="metric-title">PROFIT FACTOR</span>
                <span class="metric-value text-cyan">{perf.profitFactor}</span>
              </div>

              <div class="metric-box">
                <span class="metric-title">TOTAL TRADES</span>
                <span class="metric-value">{perf.totalTrades}</span>
              </div>

              <div class="metric-box">
                <span class="metric-title">MAX DRAWDOWN</span>
                <span class="metric-value text-bear">${perf.maxDrawdown} ({perf.maxDrawdownPercent}%)</span>
              </div>

              <div class="metric-box">
                <span class="metric-title">GROSS PROFIT</span>
                <span class="metric-value text-bull">+${perf.grossProfit.toFixed(2)}</span>
              </div>
            </div>
          {:else}
            <div class="empty-perf-notice">
              <BarChart3 size={24} class="empty-icon" />
              <span>Belum ada hasil backtest. Klik <b>Uji Strategi</b> untuk menjalankan evaluasi PineTS.</span>
            </div>
          {/if}
        {:else if activeDrawerTab === 'trades'}
          {#if perf && perf.trades.length > 0}
            <div class="trades-table-wrapper mono-nums">
              <table class="trades-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Status</th>
                    <th>Arah</th>
                    <th>Harga Masuk</th>
                    <th>Harga Keluar</th>
                    <th>Profit ($)</th>
                    <th>Profit (%)</th>
                  </tr>
                </thead>
                <tbody>
                  {#each filteredTrades as t}
                    {@const p = t.profit ?? 0}
                    {@const pp = t.profitPercent ?? 0}
                    <tr>
                      <td>#{t.tradeNum || t.id}</td>
                      <td>{t.status.toUpperCase()}</td>
                      <td class="{t.direction === 'long' ? 'text-bull' : 'text-bear'}">{t.direction.toUpperCase()}</td>
                      <td>${t.entryPrice.toFixed(2)}</td>
                      <td>{t.exitPrice ? `$${t.exitPrice.toFixed(2)}` : 'OPEN'}</td>
                      <td class="{p >= 0 ? 'text-bull' : 'text-bear'}">
                        {p >= 0 ? '+' : ''}${p.toFixed(2)}
                      </td>
                      <td class="{pp >= 0 ? 'text-bull' : 'text-bear'}">
                        {pp >= 0 ? '+' : ''}{pp.toFixed(2)}%
                      </td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
          {:else}
            <div class="empty-perf-notice">
              <List size={24} class="empty-icon" />
              <span>Tidak ada transaksi tercatat pada rentang data ini.</span>
            </div>
          {/if}
        {/if}
      </div>
    </div>
  {/if}

  <PineValidationModal
    isOpen={isValidationModalOpen}
    isChecking={isValidating}
    mode={validationMode}
    {scriptTitle}
    result={validationResult}
    onClose={() => (isValidationModalOpen = false)}
    onJumpToLine={jumpToLine}
    onRetry={handleInspectValidation}
  />
</div>

<style>
  .pine-tv-panel {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    background-color: var(--bg-surface);
    color: var(--text-main);
    border-left: 1px solid var(--border-hairline);
    overflow: hidden;
    position: relative;
    user-select: none;
  }

  /* Header Toolbar */
  .tv-header {
    height: 38px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 10px;
    background-color: var(--bg-panel);
    border-bottom: 1px solid var(--border-hairline);
    flex-shrink: 0;
    gap: 8px;
  }

  .header-left {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    flex: 1;
  }

  .script-title-box {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }

  .icon-code {
    color: var(--bull-color, #00F090);
    flex-shrink: 0;
  }

  .script-name-input {
    background: transparent;
    border: 1px solid transparent;
    color: var(--text-main);
    font-size: 11px;
    font-weight: 600;
    padding: 2px 6px;
    border-radius: 4px;
    max-width: 170px;
    outline: none;
    text-overflow: ellipsis;
    transition: all 0.15s ease;
  }

  .script-name-input:focus,
  .script-name-input:hover {
    border-color: var(--border-bright);
    background-color: var(--bg-container);
  }

  /* Status Pills */
  .status-pill {
    font-size: 9px;
    font-weight: 700;
    padding: 2px 6px;
    border-radius: 10px;
    display: inline-flex;
    align-items: center;
    gap: 3px;
    text-transform: uppercase;
    letter-spacing: 0.3px;
    flex-shrink: 0;
  }

  .status-pill.ready {
    background-color: rgba(148, 163, 184, 0.12);
    color: var(--text-muted);
  }

  .status-pill.success {
    background-color: rgba(0, 240, 144, 0.15);
    color: var(--bull-color, #00F090);
  }

  .status-pill.error {
    background-color: rgba(244, 63, 94, 0.15);
    color: var(--bear-color, #F43F5E);
  }

  .status-pill.compiling {
    background-color: rgba(234, 179, 8, 0.15);
    color: #EAB308;
  }

  .status-btn {
    border: 1px solid transparent;
    cursor: pointer;
    transition: filter 0.14s ease, border-color 0.14s ease;
  }

  .status-btn:hover {
    filter: brightness(1.12);
    border-color: var(--border-bright);
  }

  .error-banner {
    width: 100%;
    text-align: left;
    border-left: none;
    border-right: none;
    border-top: none;
  }

  /* Action Buttons */
  .header-right {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }

  .tv-btn {
    border: none;
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
    border-radius: 4px;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    transition: all 0.15s ease;
  }

  .btn-primary {
    background: var(--brand-primary);
    color: var(--on-brand-primary, #000000);
    padding: 4px 10px;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.25);
  }

  .btn-primary:hover:not(:disabled) {
    filter: brightness(1.1);
    transform: translateY(-0.5px);
  }

  .btn-primary:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  .btn-secondary {
    background-color: var(--bg-elevated);
    color: var(--text-main);
    border: 1px solid var(--border-subtle);
    padding: 4px 8px;
  }

  .btn-secondary:hover {
    background-color: var(--bg-hover);
    color: var(--text-primary);
  }

  .btn-saved {
    border-color: rgba(0, 240, 144, 0.4);
    background-color: rgba(0, 240, 144, 0.08);
  }

  .btn-icon {
    background: transparent;
    color: var(--text-muted);
    padding: 4px;
  }

  .btn-icon:hover {
    background-color: var(--bg-hover);
    color: var(--text-primary);
  }

  .btn-close:hover {
    color: var(--bear-color, #F43F5E);
    background-color: rgba(244, 63, 94, 0.12);
  }

  /* Read-Only & Error Banners */
  .readonly-banner {
    background-color: rgba(234, 179, 8, 0.12);
    border-bottom: 1px solid rgba(234, 179, 8, 0.25);
    color: #FDE047;
    font-size: 10px;
    padding: 5px 10px;
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }

  .banner-icon {
    flex-shrink: 0;
    color: #EAB308;
  }

  .btn-copy-action {
    background-color: #EAB308;
    color: #0F172A;
    border: none;
    font-size: 9px;
    font-weight: 700;
    padding: 2px 6px;
    border-radius: 3px;
    margin-left: auto;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 3px;
  }

  .error-banner {
    background-color: rgba(244, 63, 94, 0.1);
    border-bottom: 1px solid rgba(244, 63, 94, 0.3);
    color: #FDA4AF;
    font-size: 10px;
    padding: 4px 10px;
    display: flex;
    align-items: center;
    gap: 6px;
    cursor: pointer;
    flex-shrink: 0;
  }

  .err-text {
    flex: 1;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .err-hint {
    font-size: 9px;
    color: var(--text-muted);
    text-decoration: underline;
  }

  /* Main Editor Area */
  .tv-editor-area {
    flex: 1;
    width: 100%;
    min-height: 0;
    overflow: hidden;
  }

  .tv-editor-area :global(.cm-editor) {
    height: 100%;
  }

  .tv-editor-area :global(.cm-scroller) {
    overflow: auto;
    font-family: inherit;
  }

  /* Status Bar */
  .tv-status-bar {
    height: 24px;
    background-color: var(--bg-panel);
    border-top: 1px solid var(--border-hairline);
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 10px;
    font-size: 10px;
    color: var(--text-muted);
    flex-shrink: 0;
  }

  .status-left {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .separator {
    color: var(--border-hairline);
  }

  .drawer-toggle-btn {
    background: transparent;
    border: none;
    color: var(--text-muted);
    font-size: 10px;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    cursor: pointer;
    padding: 2px 6px;
    border-radius: 3px;
  }

  .drawer-toggle-btn:hover,
  .drawer-toggle-btn.active {
    color: var(--brand-primary);
    background-color: var(--bg-hover);
  }

  /* Drawer Container */
  .tv-drawer {
    height: 190px;
    background-color: var(--bg-surface);
    border-top: 1px solid var(--border-hairline);
    display: flex;
    flex-direction: column;
    flex-shrink: 0;
    animation: drawerSlide 0.12s ease-out;
  }

  @keyframes drawerSlide {
    from {
      height: 0px;
      opacity: 0;
    }
    to {
      height: 190px;
      opacity: 1;
    }
  }

  .drawer-tabs-header {
    height: 28px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 8px;
    background-color: var(--bg-panel);
    border-bottom: 1px solid var(--border-hairline);
    flex-shrink: 0;
  }

  .tabs-group {
    display: flex;
    gap: 4px;
  }

  .drawer-tab {
    background: transparent;
    border: none;
    color: var(--text-muted);
    font-size: 10px;
    font-weight: 600;
    padding: 3px 8px;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    border-radius: 3px;
  }

  .drawer-tab:hover {
    color: var(--text-main);
  }

  .drawer-tab.active {
    background-color: var(--bg-elevated);
    color: var(--brand-primary);
  }

  .drawer-actions {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .btn-run-backtest {
    background-color: var(--bg-elevated);
    border: 1px solid var(--border-subtle);
    color: var(--brand-primary);
    font-size: 10px;
    font-weight: 600;
    padding: 2px 8px;
    border-radius: 3px;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }

  .btn-run-backtest:hover:not(:disabled) {
    background-color: var(--bg-hover);
  }

  .btn-close-drawer {
    background: transparent;
    border: none;
    color: var(--text-muted);
    cursor: pointer;
    padding: 2px;
    display: flex;
  }

  .btn-close-drawer:hover {
    color: var(--text-main);
  }

  .drawer-body {
    flex: 1;
    overflow-y: auto;
    padding: 6px 10px;
  }

  /* Console logs */
  .console-list {
    display: flex;
    flex-direction: column;
    gap: 3px;
    font-size: 10px;
  }

  .console-row {
    display: flex;
    gap: 8px;
    line-height: 1.4;
  }

  .log-time {
    color: var(--text-muted);
    flex-shrink: 0;
  }

  .console-row.info .log-msg {
    color: var(--text-main);
  }

  .console-row.success .log-msg {
    color: var(--bull-color, #00F090);
  }

  .console-row.warn .log-msg {
    color: #F59E0B;
  }

  .console-row.error .log-msg {
    color: var(--bear-color, #F43F5E);
  }

  /* Performance Grid */
  .perf-metrics-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 6px;
  }

  .metric-box {
    background-color: var(--bg-container);
    border: 1px solid var(--border-hairline);
    border-radius: 4px;
    padding: 6px 8px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .metric-title {
    font-size: 9px;
    color: var(--text-muted);
  }

  .metric-value {
    font-size: 12px;
    font-weight: 700;
    color: #F1F5F9;
  }

  .empty-perf-notice {
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    color: #64748B;
    font-size: 11px;
    text-align: center;
    padding: 20px;
  }

  .empty-icon {
    color: #334155;
  }

  /* Trades Table */
  .trades-table-wrapper {
    overflow-x: auto;
  }

  .trades-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 10px;
    text-align: left;
  }

  .trades-table th {
    color: #64748B;
    font-weight: 600;
    padding: 4px 6px;
    border-bottom: 1px solid #1E293B;
  }

  .trades-table td {
    padding: 4px 6px;
    border-bottom: 1px solid #141B29;
    color: #CBD5E1;
  }

  .text-bull {
    color: var(--bull-color, #00F090);
  }

  .text-bear {
    color: var(--bear-color, #F43F5E);
  }

  .text-cyan {
    color: #38BDF8;
  }
</style>
