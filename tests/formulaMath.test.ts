import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseFormula,
  buildFormulaLegRawMap,
} from '../src/lib/services/formula/formulaExpressionEngine';
import {
  alignLegSeries,
  synthesizeFormulaBars,
  evaluateFormulaScalar,
} from '../src/lib/services/formula/formulaMath';

describe('Formula Phase 1: Time-Aligned OHLC Math Core', () => {
  test('1. Evaluasi skalar menghormati prioritas operator & right-associativity pangkat', () => {
    const prec = parseFormula('2 + 3 * 4');
    assert.equal(prec.ok, false); // tanpa simbol pasar ditolak oleh guardrail leg>=1

    const expr = parseFormula('BTC + ETH * 2');
    assert.equal(expr.ok, true);
    if (!expr.ok) return;
    const rawMap = buildFormulaLegRawMap(expr);
    const val = evaluateFormulaScalar(
      expr.ast,
      { 'BINANCE:BTCUSDT': 100, 'BINANCE:ETHUSDT': 20 },
      rawMap
    );
    assert.equal(val, 140);

    const pow = parseFormula('BTC ^ 2 ^ 3');
    assert.equal(pow.ok, true);
    if (!pow.ok) return;
    const powMap = buildFormulaLegRawMap(pow);
    assert.equal(evaluateFormulaScalar(pow.ast, { 'BINANCE:BTCUSDT': 2 }, powMap), 256);
  });

  test('2. Interval arithmetic memastikan wick high >= A.high/B.low dan low <= A.low/B.high', () => {
    const parsed = parseFormula('BINANCE:BTCUSDT / YAHOO:GC=F');
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    const rawMap = buildFormulaLegRawMap(parsed);

    const t0 = Date.UTC(2026, 11, 21, 12, 0, 0);
    const aligned = alignLegSeries(
      {
        'BINANCE:BTCUSDT': [{ time: t0, open: 90000, high: 99000, low: 88000, close: 92000 }],
        'YAHOO:GC=F': [{ time: t0, open: 2500, high: 2600, low: 2200, close: 2400 }],
      },
      3_600_000
    );

    const bars = synthesizeFormulaBars(parsed.ast, aligned, rawMap);
    assert.equal(bars.length, 1);
    assert.equal(bars[0].open, 90000 / 2500);
    assert.equal(bars[0].close, 92000 / 2400);
    assert.equal(bars[0].high, 99000 / 2200);
    assert.equal(bars[0].low, 88000 / 2600);
    assert.equal(bars[0].volume, 0);
  });

  test('3. Cross-market carry-forward mempertahankan kelanjutan rasio BTC/XAU saat akhir pekan', () => {
    const parsed = parseFormula('BTC / XAU');
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    const rawMap = buildFormulaLegRawMap(parsed);

    const fri = Date.UTC(2026, 11, 18, 16, 0, 0);
    const sat = fri + 86_400_000;
    const sun = sat + 86_400_000;
    const mon = sun + 86_400_000;

    const aligned = alignLegSeries(
      {
        'BINANCE:BTCUSDT': [
          { time: fri, open: 90000, high: 91000, low: 89000, close: 90000 },
          { time: sat, open: 90000, high: 92000, low: 90000, close: 91500 },
          { time: sun, open: 91500, high: 93000, low: 91000, close: 92500 },
          { time: mon, open: 92500, high: 94000, low: 92000, close: 93000 },
        ],
        'YAHOO:GC=F': [
          { time: fri, open: 2600, high: 2620, low: 2580, close: 2600 },
          // Sabtu & Minggu pasar tutup
          { time: mon, open: 2600, high: 2650, low: 2590, close: 2640 },
        ],
      },
      86_400_000
    );

    assert.equal(aligned.length, 4);
    assert.equal(aligned[1].bars['YAHOO:GC=F'].carriedForward, true);
    assert.equal(aligned[2].bars['YAHOO:GC=F'].carriedForward, true);
    assert.equal(aligned[3].bars['YAHOO:GC=F'].carriedForward, false);

    const bars = synthesizeFormulaBars(parsed.ast, aligned, rawMap);
    assert.equal(bars.length, 4);
    assert.equal(bars[1].hasCarriedForwardLeg, true);
    assert.equal(bars[1].close, 91500 / 2600);
    assert.equal(bars[3].hasCarriedForwardLeg, false);
    assert.equal(bars[3].close, 93000 / 2640);
  });

  test('4. Pembagian dengan nol menghasilkan bar terfilter aman tanpa NaN/Infinity', () => {
    const parsed = parseFormula('BTC / ETH');
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    const rawMap = buildFormulaLegRawMap(parsed);

    const t0 = Date.UTC(2026, 11, 21, 0, 0, 0);
    const t1 = t0 + 3_600_000;
    const aligned = alignLegSeries(
      {
        'BINANCE:BTCUSDT': [
          { time: t0, open: 100, high: 110, low: 90, close: 105 },
          { time: t1, open: 105, high: 115, low: 95, close: 110 },
        ],
        'BINANCE:ETHUSDT': [
          { time: t0, open: 0, high: 1, low: 0, close: 0 },
          { time: t1, open: 10, high: 12, low: 9, close: 11 },
        ],
      },
      3_600_000
    );

    const bars = synthesizeFormulaBars(parsed.ast, aligned, rawMap);
    assert.equal(bars.length, 1);
    assert.equal(bars[0].time, t1);
    assert.ok(Number.isFinite(bars[0].close));
  });
});
