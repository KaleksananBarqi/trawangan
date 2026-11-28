/**
 * Unit & Integration Tests untuk Pine Validation & Runtime Dry-Run Gate (Issue #234)
 *
 * Menguji seam publik:
 * 1. `validateAndDryRunPineScript`: Tahap 1 (sintaks + ekstraksi baris/kolom) dan
 *    Tahap 2 (runtime dry-run headless terhadap sample candle aktif + timeout guard).
 * 2. `runPineValidationGate`: Penyatuan tombol Simpan dan Tambah ke Chart di bawah
 *    gerbang validasi wajib yang memblokir persistensi dan mounting chart bila gagal.
 */

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateAndDryRunPineScript,
  runPineValidationGate,
  extractPineErrorLocation,
} from '../src/lib/services/pineValidationService';
import type { Candle } from '../src/lib/types/market';

const SAMPLE_CANDLES: Candle[] = Array.from({ length: 40 }, (_, idx) => {
  const base = 60000 + idx * 50;
  return {
    time: 1700000000000 + idx * 60_000,
    open: base,
    high: base + 80,
    low: base - 40,
    close: base + 30,
    volume: 100 + idx,
  };
});

describe('Pine Validation & Runtime Dry-Run Gate (#234)', () => {
  test('extractPineErrorLocation mengekstrak nomor baris dan kolom dari pesan error PineTS/Acorn', () => {
    const loc1 = extractPineErrorLocation(
      new Error("Failed to transpile Pine Script version 6: Unexpected token EOF '' at 3:10")
    );
    assert.strictEqual(loc1.line, 3);
    assert.strictEqual(loc1.column, 10);

    const loc2 = extractPineErrorLocation(new Error('Syntax error on line 12, column 4'));
    assert.strictEqual(loc2.line, 12);
    assert.strictEqual(loc2.column, 4);

    const loc3 = extractPineErrorLocation({ message: 'Bad token', loc: { line: 7, column: 2 } });
    assert.strictEqual(loc3.line, 7);
    assert.strictEqual(loc3.column, 2);
  });

  test('Tahap 1 gagal pada error sintaks beserta nomor baris dan tidak menjalankan runtime dry-run', async () => {
    const badSyntax = `//@version=6
indicator("Broken Syntax")
x = (1 + `;

    const result = await validateAndDryRunPineScript({
      code: badSyntax,
      candles: SAMPLE_CANDLES,
      symbol: 'BTCUSDT',
      timeframe: '15m',
    });

    assert.strictEqual(result.ok, false);
    assert.strictEqual(result.stage, 'syntax');
    assert.strictEqual(result.syntaxPassed, false);
    assert.strictEqual(result.runtimePassed, false);
    assert.strictEqual(result.line, 3);
    assert.ok(result.message.length > 0);
  });

  test('Tahap 2 menangkap error runtime pada script yang lolos sintaks saat dry-run terhadap sample candle', async () => {
    const badRuntime = `//@version=6
indicator("Broken Runtime", overlay=true)
plot(nonExistentVariable)`;

    const result = await validateAndDryRunPineScript({
      code: badRuntime,
      candles: SAMPLE_CANDLES,
      symbol: 'BTCUSDT',
      timeframe: '15m',
    });

    assert.strictEqual(result.ok, false);
    assert.strictEqual(result.stage, 'runtime');
    assert.strictEqual(result.syntaxPassed, true);
    assert.strictEqual(result.runtimePassed, false);
    assert.strictEqual(result.sampleBarsCount, 40);
    assert.ok(result.message.includes('nonExistentVariable'));
  });

  test('Script indicator() dan strategy() valid lolos kedua tahap validasi beserta jumlah sample bar', async () => {
    const validIndicator = `//@version=6
indicator("Valid EMA", overlay=true)
ema20 = ta.ema(close, 20)
if close > ema20
    alert("Above EMA", alert.freq_once_per_bar)
plot(ema20, color=color.green)`;

    const resInd = await validateAndDryRunPineScript({
      code: validIndicator,
      candles: SAMPLE_CANDLES,
      symbol: 'BTCUSDT',
      timeframe: '15m',
    });

    assert.strictEqual(resInd.ok, true);
    assert.strictEqual(resInd.stage, 'passed');
    assert.strictEqual(resInd.syntaxPassed, true);
    assert.strictEqual(resInd.runtimePassed, true);
    assert.strictEqual(resInd.declarationType, 'indicator');
    assert.strictEqual(resInd.sampleBarsCount, 40);

    const validStrategy = `//@version=6
strategy("Valid Strat", overlay=true)
if ta.crossover(ta.ema(close, 5), ta.ema(close, 10))
    strategy.entry("Long", strategy.long)
plot(close)`;

    const resStrat = await validateAndDryRunPineScript({
      code: validStrategy,
      candles: SAMPLE_CANDLES,
      symbol: 'BTCUSDT',
      timeframe: '15m',
    });

    assert.strictEqual(resStrat.ok, true);
    assert.strictEqual(resStrat.stage, 'passed');
    assert.strictEqual(resStrat.declarationType, 'strategy');
  });

  test('Tahap 2 memakai fetchCandlesFallback atau synthetic fallback jika active candles kosong agar runtime error tetap tertangkap', async () => {
    const badRuntime = `//@version=6
indicator("Offline Runtime Check")
plot(missingSymbolVar)`;

    let fallbackCalled = false;
    const result = await validateAndDryRunPineScript({
      code: badRuntime,
      candles: [],
      symbol: 'ETHUSDT',
      timeframe: '1h',
      fetchCandlesFallback: async () => {
        fallbackCalled = true;
        return [];
      },
    });

    assert.strictEqual(fallbackCalled, true);
    assert.strictEqual(result.ok, false);
    assert.strictEqual(result.stage, 'runtime');
    assert.strictEqual(result.usedSyntheticFallback, true);
    assert.ok(result.sampleBarsCount > 0);
  });

  test('Tahap 2 memicu timeout aman bila engine tidak merespons dalam batas waktu', async () => {
    const hangingEngine: any = {
      language: 'pine',
      capabilities: { streaming: false, visibleRange: false, inputs: false, props: false },
      prepare: async () => ({
        language: 'pine',
        inputs: [],
        meta: { title: 'Hang', overlay: false },
        reactsToViewport: false,
        token: {},
      }),
      execute: () => ({
        stop: () => {},
      }),
      terminate: () => {},
    };

    const result = await validateAndDryRunPineScript({
      code: '//@version=6\nindicator("Hang")\nplot(close)',
      candles: SAMPLE_CANDLES,
      engine: hangingEngine,
      timeoutMs: 60,
    });

    assert.strictEqual(result.ok, false);
    assert.strictEqual(result.stage, 'runtime');
    assert.strictEqual(result.syntaxPassed, true);
    assert.strictEqual(result.runtimePassed, false);
  });

  test('runPineValidationGate memblokir saveScript dan addToChart saat validasi gagal pada mode save maupun apply', async () => {
    let savedCount = 0;
    let addedCount = 0;

    const failSave = await runPineValidationGate({
      mode: 'save',
      code: '//@version=6\nindicator("Bad")\nplot(missingVar)',
      title: 'Bad.pine',
      candles: SAMPLE_CANDLES,
      saveScript: async () => {
        savedCount++;
      },
      addToChart: async () => {
        addedCount++;
        return true;
      },
    });

    assert.strictEqual(failSave.validation.ok, false);
    assert.strictEqual(failSave.saved, false);
    assert.strictEqual(failSave.applied, false);
    assert.strictEqual(savedCount, 0, 'Save gagal validasi tidak boleh menyimpan ke SQLite');
    assert.strictEqual(addedCount, 0, 'Save gagal validasi tidak boleh memasang ke chart');

    const failApply = await runPineValidationGate({
      mode: 'apply',
      code: '//@version=6\nindicator("BadSyntax")\nx = (1 +',
      title: 'BadSyntax.pine',
      candles: SAMPLE_CANDLES,
      saveScript: async () => {
        savedCount++;
      },
      addToChart: async () => {
        addedCount++;
        return true;
      },
    });

    assert.strictEqual(failApply.validation.ok, false);
    assert.strictEqual(failApply.saved, false);
    assert.strictEqual(failApply.applied, false);
    assert.strictEqual(savedCount, 0);
    assert.strictEqual(addedCount, 0, 'Apply gagal validasi tidak boleh memasang ke chart');
  });

  test('runPineValidationGate menyimpan saat mode save lolos tanpa memaksa mount, dan menyimpan + mount saat mode apply lolos', async () => {
    let savedTitle = '';
    let addedTitle = '';

    const validCode = '//@version=6\nindicator("Clean EMA", overlay=true)\nplot(ta.ema(close, 9))';

    const okSave = await runPineValidationGate({
      mode: 'save',
      code: validCode,
      title: 'Clean_EMA.pine',
      candles: SAMPLE_CANDLES,
      saveScript: async (rec) => {
        savedTitle = rec.title;
      },
      addToChart: async (_code, title) => {
        addedTitle = title;
        return true;
      },
    });

    assert.strictEqual(okSave.validation.ok, true);
    assert.strictEqual(okSave.saved, true);
    assert.strictEqual(okSave.applied, false);
    assert.strictEqual(savedTitle, 'Clean_EMA.pine');
    assert.strictEqual(addedTitle, '');

    const okApply = await runPineValidationGate({
      mode: 'apply',
      code: validCode,
      title: 'Clean_EMA.pine',
      candles: SAMPLE_CANDLES,
      saveScript: async (rec) => {
        savedTitle = rec.title;
      },
      addToChart: async (_code, title) => {
        addedTitle = title;
        return true;
      },
    });

    assert.strictEqual(okApply.validation.ok, true);
    assert.strictEqual(okApply.saved, true);
    assert.strictEqual(okApply.applied, true);
    assert.strictEqual(addedTitle, 'Clean_EMA.pine');
  });
});
