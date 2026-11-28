/**
 * Layanan Validasi & Dry-Run Terpadu Pine Script v6 (Issue #234)
 *
 * Menyatukan pemeriksaan skrip Pine Script di balik satu gerbang wajib 2 tahap:
 * 1. Tahap Sintaks & Transpilasi (`new Indicator(code).prepare()`) + ekstraksi baris/kolom error.
 * 2. Tahap Runtime Dry-Run headless via `PineRuntimeCoordinator.createWorkerEngine()` (atau fallback
 *    `PineEngine` di lingkungan tanpa Web Worker) terhadap sample candle aktif sebelum skrip
 *    disimpan atau dipasang ke kanvas chart.
 */

import { Indicator } from 'pinets';
import { PineEngine } from '@luxalgo/vela-pinets';
import type { ExecutionSession, OHLCV, ScriptingEngine } from '@luxalgo/vela';
import { pineRuntimeCoordinator, type PineRuntimeCoordinator } from './pineRuntimeCoordinator';
import { toVelaTimeframe } from '../utils/timeframeAdapter';
import type { Candle, PineScriptRecord } from '../types/market';

export type PineValidationStage = 'syntax' | 'runtime' | 'passed';
export type PineDeclarationType = 'indicator' | 'strategy' | 'library' | 'script';

export interface PineValidationErrorLocation {
  line?: number;
  column?: number;
}

export interface PineValidationResult {
  ok: boolean;
  declarationType: PineDeclarationType;
  stage: PineValidationStage;
  syntaxPassed: boolean;
  runtimePassed: boolean;
  line?: number;
  column?: number;
  message: string;
  details?: string;
  durationMs: number;
  sampleBarsCount: number;
  usedSyntheticFallback?: boolean;
}

type DryRunEngine = ScriptingEngine & { terminate?: () => void };

export interface PineValidationOptions {
  code: string;
  candles?: Candle[];
  symbol?: string;
  timeframe?: string;
  coordinator?: PineRuntimeCoordinator;
  engine?: DryRunEngine;
  timeoutMs?: number;
  sampleLimit?: number;
  fetchCandlesFallback?: (symbol: string, timeframe: string, limit: number) => Promise<Candle[]>;
}

export interface PineValidationGateOptions extends PineValidationOptions {
  mode: 'save' | 'apply';
  scriptId?: string | null;
  title: string;
  saveScript: (record: PineScriptRecord) => Promise<void>;
  addToChart: (code: string, title: string) => Promise<boolean>;
  onAfterValidatedStrategy?: (declarationType: PineDeclarationType) => Promise<void> | void;
}

export interface PineValidationGateResult {
  validation: PineValidationResult;
  saved: boolean;
  applied: boolean;
  scriptId?: string;
  saveError?: string;
  applyError?: string;
}

const DEFAULT_DRY_RUN_TIMEOUT_MS = 5_000;
const DEFAULT_SAMPLE_LIMIT = 150;

/**
 * Mengekstrak nomor baris dan kolom dari error parser/transpiler PineTS atau Acorn.
 */
export function extractPineErrorLocation(err: unknown): PineValidationErrorLocation {
  if (!err || typeof err !== 'object') {
    const raw = String(err ?? '');
    return parseLocationFromMessage(raw);
  }

  const errObj = err as Record<string, any>;
  const locObj = errObj.loc;
  if (locObj && typeof locObj.line === 'number' && Number.isFinite(locObj.line)) {
    return {
      line: locObj.line,
      column: typeof locObj.column === 'number' && Number.isFinite(locObj.column) ? locObj.column : undefined,
    };
  }

  if (typeof errObj.line === 'number' && Number.isFinite(errObj.line)) {
    return {
      line: errObj.line,
      column: typeof errObj.column === 'number' && Number.isFinite(errObj.column) ? errObj.column : undefined,
    };
  }

  const msg = typeof errObj.message === 'string' ? errObj.message : String(err);
  return parseLocationFromMessage(msg);
}

function parseLocationFromMessage(message: string): PineValidationErrorLocation {
  if (!message) return {};

  // Pola PineTS / Acorn: "at 3:10" atau "at line 3, column 10" atau "line 3:10"
  const atColonMatch = /\bat\s+(\d+):(\d+)\b/i.exec(message);
  if (atColonMatch) {
    return {
      line: Number(atColonMatch[1]),
      column: Number(atColonMatch[2]),
    };
  }

  const lineColMatch = /\bline\s+(\d+)\s*[,:]\s*(?:col(?:umn)?\s*)?(\d+)\b/i.exec(message);
  if (lineColMatch) {
    return {
      line: Number(lineColMatch[1]),
      column: Number(lineColMatch[2]),
    };
  }

  const parenColonMatch = /\((\d+):(\d+)\)/.exec(message);
  if (parenColonMatch) {
    return {
      line: Number(parenColonMatch[1]),
      column: Number(parenColonMatch[2]),
    };
  }

  const lineOnlyMatch = /\bline\s+(\d+)\b/i.exec(message);
  if (lineOnlyMatch) {
    return {
      line: Number(lineOnlyMatch[1]),
    };
  }

  return {};
}

/**
 * Membersihkan pesan error teknis dari prefix wrapper agar ringkas dan mudah dipahami pengguna.
 */
function normalizePineErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? 'Unknown error');
  return raw.trim() || 'Terjadi kesalahan saat memeriksa kode Pine Script.';
}

/**
 * Menghasilkan sample candle sintetis minimal hanya ketika chart dan fallback jaringan
 * belum memiliki candle sama sekali, agar validasi runtime tidak terlewati secara diam-diam.
 */
function buildSyntheticFallbackCandles(count = 30): Candle[] {
  const start = Date.now() - count * 60_000;
  return Array.from({ length: count }, (_, idx) => {
    const base = 100 + Math.sin(idx / 4) * 2 + idx * 0.25;
    return {
      time: start + idx * 60_000,
      open: Number(base.toFixed(2)),
      high: Number((base + 1.5).toFixed(2)),
      low: Number((base - 1.2).toFixed(2)),
      close: Number((base + 0.5).toFixed(2)),
      volume: 1_000 + idx * 10,
    };
  });
}

function normalizeSampleCandles(raw: Candle[], sampleLimit: number): OHLCV[] {
  const sliced = raw.slice(-sampleLimit);
  return sliced
    .filter(
      (c) =>
        c &&
        typeof c.time === 'number' &&
        Number.isFinite(c.time) &&
        typeof c.open === 'number' &&
        typeof c.high === 'number' &&
        typeof c.low === 'number' &&
        typeof c.close === 'number'
    )
    .map((c) => ({
      time: c.time,
      open: c.open,
      high: c.high,
      low: c.low,
      close: c.close,
      volume: typeof c.volume === 'number' && Number.isFinite(c.volume) ? c.volume : 0,
    }));
}

function resolveDryRunEngine(
  options: PineValidationOptions,
  coordinator: PineRuntimeCoordinator
): { engine: DryRunEngine; ownsEngine: boolean } {
  if (options.engine) {
    return { engine: options.engine, ownsEngine: false };
  }
  if (typeof Worker !== 'undefined') {
    return { engine: coordinator.createWorkerEngine() as DryRunEngine, ownsEngine: true };
  }
  return { engine: new PineEngine() as DryRunEngine, ownsEngine: true };
}

function executeHeadlessDryRun(
  engine: ScriptingEngine,
  prepared: Awaited<ReturnType<ScriptingEngine['prepare']>>,
  bars: OHLCV[],
  symbol: string,
  timeframe: string,
  coordinator: PineRuntimeCoordinator,
  timeoutMs: number
): Promise<void> {
  return new Promise((resolve, reject) => {
    let session: ExecutionSession | null = null;
    let settled = false;

    const timer = setTimeout(() => {
      finish(() =>
        reject(new Error(`Runtime dry-run melewati batas waktu (${timeoutMs} ms). Periksa loop atau komputasi berat pada skrip.`))
      );
    }, timeoutMs);

    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        session?.stop();
      } catch {
        // Abaikan error saat membersihkan sesi dry-run
      }
      fn();
    };

    try {
      session = engine.execute(
        {
          prepared,
          market: { symbol, timeframe },
          bars,
          fetchSeries: coordinator.getFetchSeriesAdapter(),
          mode: 'static',
        },
        {
          onModel: () => {
            // Model visual tidak dirender selama dry-run headless
          },
          // Sengaja tidak meneruskan onAlert agar dry-run tidak memicu toast/riwayat alert nyata
          onError: (err) => {
            finish(() => reject(err));
          },
          onDone: () => {
            finish(() => resolve());
          },
        }
      );
    } catch (err) {
      finish(() => reject(err));
    }
  });
}

function normalizeDeclarationType(raw: unknown): PineDeclarationType {
  if (raw === 'indicator' || raw === 'strategy' || raw === 'library') {
    return raw;
  }
  return 'script';
}

/**
 * Menjalankan gerbang validasi 2 tahap (sintaks + runtime dry-run headless) untuk kode Pine Script.
 */
export async function validateAndDryRunPineScript(
  options: PineValidationOptions
): Promise<PineValidationResult> {
  const startedAt = performance.now();
  const code = options.code ?? '';

  if (!code.trim()) {
    return {
      ok: false,
      declarationType: 'script',
      stage: 'syntax',
      syntaxPassed: false,
      runtimePassed: false,
      line: 1,
      column: 1,
      message: 'Kode Pine Script masih kosong.',
      durationMs: Math.round(performance.now() - startedAt),
      sampleBarsCount: 0,
    };
  }

  // ─── Tahap 1: Cek Sintaks & Transpilasi via PineTS Indicator.prepare() ───
  let declarationType: PineDeclarationType = 'script';
  try {
    const validator = new Indicator(code);
    await validator.prepare();
    declarationType = normalizeDeclarationType(validator.getDeclarationType?.());
  } catch (err) {
    const loc = extractPineErrorLocation(err);
    const message = normalizePineErrorMessage(err);
    return {
      ok: false,
      declarationType: 'script',
      stage: 'syntax',
      syntaxPassed: false,
      runtimePassed: false,
      line: loc.line,
      column: loc.column,
      message,
      details: err instanceof Error ? err.stack : undefined,
      durationMs: Math.max(1, Math.round(performance.now() - startedAt)),
      sampleBarsCount: 0,
    };
  }

  // ─── Tahap 2: Runtime Dry-Run Headless Terhadap Sample Candle Aktif ───
  const symbol = options.symbol || 'BTCUSDT';
  const rawTimeframe = options.timeframe || '15m';
  const velaTimeframe = toVelaTimeframe(rawTimeframe);
  const sampleLimit = Math.max(20, Math.min(250, options.sampleLimit ?? DEFAULT_SAMPLE_LIMIT));
  const timeoutMs = options.timeoutMs ?? DEFAULT_DRY_RUN_TIMEOUT_MS;

  let sourceCandles = Array.isArray(options.candles) ? options.candles : [];
  if (sourceCandles.length === 0 && options.fetchCandlesFallback) {
    try {
      sourceCandles = (await options.fetchCandlesFallback(symbol, rawTimeframe, sampleLimit)) || [];
    } catch {
      sourceCandles = [];
    }
  }

  let usedSyntheticFallback = false;
  let sampleBars = normalizeSampleCandles(sourceCandles, sampleLimit);
  if (sampleBars.length === 0) {
    sampleBars = normalizeSampleCandles(buildSyntheticFallbackCandles(30), 30);
    usedSyntheticFallback = true;
  }

  const coordinator = options.coordinator ?? pineRuntimeCoordinator;
  const { engine, ownsEngine } = resolveDryRunEngine(options, coordinator);
  const dryRunId = `dryrun_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  try {
    const prepared = await engine.prepare(code, dryRunId);
    await executeHeadlessDryRun(
      engine,
      prepared,
      sampleBars,
      symbol,
      velaTimeframe,
      coordinator,
      timeoutMs
    );

    return {
      ok: true,
      declarationType,
      stage: 'passed',
      syntaxPassed: true,
      runtimePassed: true,
      message: 'Validasi sintaks dan runtime dry-run berhasil.',
      durationMs: Math.max(1, Math.round(performance.now() - startedAt)),
      sampleBarsCount: sampleBars.length,
      usedSyntheticFallback,
    };
  } catch (err) {
    const loc = extractPineErrorLocation(err);
    const message = normalizePineErrorMessage(err);
    return {
      ok: false,
      declarationType,
      stage: 'runtime',
      syntaxPassed: true,
      runtimePassed: false,
      line: loc.line,
      column: loc.column,
      message,
      details: err instanceof Error ? err.stack : undefined,
      durationMs: Math.max(1, Math.round(performance.now() - startedAt)),
      sampleBarsCount: sampleBars.length,
      usedSyntheticFallback,
    };
  } finally {
    if (ownsEngine && typeof engine.terminate === 'function') {
      try {
        engine.terminate();
      } catch {
        // Abaikan error saat terminasi worker dry-run
      }
    }
  }
}

/**
 * Gerbang terpadu untuk aksi Simpan (`save`) dan Tambah ke Chart (`apply`) pada PineEditor.
 * Memblokir persistensi dan pemasangan ke chart apabila salah satu tahap validasi gagal.
 */
export async function runPineValidationGate(
  options: PineValidationGateOptions
): Promise<PineValidationGateResult> {
  const validation = await validateAndDryRunPineScript(options);
  if (!validation.ok) {
    return {
      validation,
      saved: false,
      applied: false,
    };
  }

  const now = Date.now();
  const id = options.scriptId || `script-${now}`;
  const title = options.title?.trim() || 'Untitled Script';
  const record: PineScriptRecord = {
    id,
    title,
    code: options.code,
    is_overlay: /overlay\s*=\s*true/.test(options.code),
    created_at: now,
    updated_at: now,
  };

  let saved = false;
  let saveError: string | undefined;
  try {
    await options.saveScript(record);
    saved = true;
  } catch (err) {
    saveError = normalizePineErrorMessage(err);
  }

  if (options.mode === 'save') {
    return {
      validation,
      saved,
      applied: false,
      scriptId: saved ? id : options.scriptId || undefined,
      saveError,
    };
  }

  if (options.onAfterValidatedStrategy && validation.declarationType === 'strategy') {
    await options.onAfterValidatedStrategy(validation.declarationType);
  }

  let applied = false;
  let applyError: string | undefined;
  try {
    applied = await options.addToChart(options.code, title);
    if (!applied) {
      applyError = 'Gagal menerapkan skrip ke kanvas chart.';
    }
  } catch (err) {
    applyError = normalizePineErrorMessage(err);
  }

  return {
    validation,
    saved,
    applied,
    scriptId: saved ? id : options.scriptId || undefined,
    saveError,
    applyError,
  };
}
