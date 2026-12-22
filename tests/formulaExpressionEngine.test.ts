import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseFormula,
  detectFormulaIntent,
  tokenizeFormula,
  isFormulaSymbol,
  stripFormulaPrefix,
  formatFormulaSymbol,
} from '../src/lib/services/formula/formulaExpressionEngine';

describe('Formula Phase 1: Expression Engine', () => {
  test('1. Disambiguasi intent: pair normal vs rasio lintas aset vs formula eksplisit', () => {
    assert.equal(detectFormulaIntent('BTC/USDT').isFormula, false);
    assert.equal(detectFormulaIntent('ETH/BTC').isFormula, false);
    assert.equal(detectFormulaIntent('SOL/IDR').isFormula, false);
    assert.equal(detectFormulaIntent('BTC-USD').isFormula, false);

    assert.equal(detectFormulaIntent('BTC/XAU').isFormula, true);
    assert.equal(detectFormulaIntent('BTC/XAU').confidence, 'ratio');
    assert.equal(detectFormulaIntent('AAPL/VIX').isFormula, true);
    assert.equal(detectFormulaIntent('GLD/BTCUSD').isFormula, true);

    assert.equal(detectFormulaIntent('(AAPL + GOOGL + AMZN + FB)^4').confidence, 'explicit');
    assert.equal(detectFormulaIntent('((AAPL*2) + (GOOG*3)) / BTCUSD').confidence, 'explicit');
    assert.equal(detectFormulaIntent('SOL - ETH*0.05').confidence, 'explicit');
    assert.equal(detectFormulaIntent('BINANCE:BTCUSDT / YAHOO:GC=F').confidence, 'explicit');
    assert.equal(detectFormulaIntent('BITUNIX:BTCUSDT.P / BITUNIX:XAUUSDT.P').confidence, 'explicit');
  });

  test('2. Precedence, associativity, unary, skalar desimal, dan Yahoo ^VIX / GC=F', () => {
    const basket = parseFormula('(AAPL + GOOGL + AMZN + FB)^4');
    assert.equal(basket.ok, true);
    if (basket.ok) {
      assert.equal(basket.legs.length, 4);
      assert.equal(basket.legs.find((l) => l.raw === 'FB')?.symbol, 'META');
      assert.equal(basket.canonicalExpression, '(YAHOO:AAPL+YAHOO:GOOGL+YAHOO:AMZN+YAHOO:META)^4');
    }

    const vixRatio = parseFormula('AAPL/VIX');
    assert.equal(vixRatio.ok, true);
    if (vixRatio.ok) {
      assert.equal(vixRatio.canonicalSymbol, 'formula:YAHOO:AAPL/YAHOO:^VIX');
      assert.equal(vixRatio.legs[1].isMarketHoursAsset, true);
    }

    const explicit = parseFormula('BINANCE:BTCUSDT / YAHOO:GC=F');
    assert.equal(explicit.ok, true);
    if (explicit.ok) {
      assert.equal(explicit.canonicalSymbol, 'formula:BINANCE:BTCUSDT/YAHOO:GC=F');
      assert.equal(explicit.legs.length, 2);
    }

    const rawVix = tokenizeFormula('^VIX^2');
    assert.equal(rawVix.ok, true);
    if (rawVix.ok) {
      assert.equal(rawVix.tokens[0].type, 'symbol');
      assert.equal(rawVix.tokens[1].type, 'op');
      assert.equal(rawVix.tokens[2].type, 'number');
    }

    const decimal = parseFormula('SOL - ETH*.5');
    assert.equal(decimal.ok, true);
    if (decimal.ok) {
      assert.equal(decimal.legs.length, 2);
    }

    const unary = parseFormula('(-1)*DXY');
    assert.equal(unary.ok, true);
    if (unary.ok) {
      assert.equal(unary.legs[0].symbol, 'DX-Y.NYB');
    }
  });

  test('3. Helper prefix formula: tetap idempoten', () => {
    assert.equal(isFormulaSymbol('formula:BINANCE:BTCUSDT/YAHOO:GC=F'), true);
    assert.equal(isFormulaSymbol('BTCUSDT'), false);
    assert.equal(stripFormulaPrefix('formula:BTC/XAU'), 'BTC/XAU');
    assert.equal(formatFormulaSymbol('BTC/XAU'), 'formula:BTC/XAU');
    assert.equal(formatFormulaSymbol('formula:BTC/XAU'), 'formula:BTC/XAU');
  });

  test('4. Guardrail error: kurung tidak tertutup, operator menggantung, dan >6 leg', () => {
    const unclosed = parseFormula('(AAPL + GOOGL');
    assert.equal(unclosed.ok, false);
    if (!unclosed.ok) {
      assert.ok(unclosed.error.includes('belum ditutup'));
      assert.equal(unclosed.incomplete, true);
    }

    const trailingOp = parseFormula('BTC/');
    assert.equal(trailingOp.ok, false);
    if (!trailingOp.ok) {
      assert.ok(trailingOp.error.includes('belum lengkap'));
      assert.equal(trailingOp.incomplete, true);
    }

    const tooMany = parseFormula('BTC + ETH + SOL + XRP + ADA + DOGE + AVAX');
    assert.equal(tooMany.ok, false);
    if (!tooMany.ok) {
      assert.ok(tooMany.error.includes('Maksimal 6'));
    }

    const badPrefix = parseFormula('FOOBAR:BTCUSDT / ETH');
    assert.equal(badPrefix.ok, false);
  });
});
