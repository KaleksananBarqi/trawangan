import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  detectFormulaIntent,
  parseFormula,
  stripFormulaPrefix,
} from '../src/lib/services/formula/formulaExpressionEngine';
import { getProviderShortBadge } from '../src/lib/services/market/symbolSearchGrouping';

describe('Formula Phase 3: Search Modal Preview & Header Click-to-Edit Semantics', () => {
  test('1. Query rasio dan basket menampilkan intent formula & token leg siap render chip', () => {
    const presets = ['BTC/XAU', 'ETH/BTC', '(SOL+SUI)/BTC', 'AAPL/VIX'];

    // BTC/XAU, (SOL+SUI)/BTC, AAPL/VIX otomatis memicu kartu preview
    assert.equal(detectFormulaIntent(presets[0]).isFormula, true);
    assert.equal(detectFormulaIntent(presets[2]).isFormula, true);
    assert.equal(detectFormulaIntent(presets[3]).isFormula, true);
    // ETH/BTC polos tetap memberi prioritas pair native kecuali memakai prefix eksplisit
    assert.equal(detectFormulaIntent(presets[1]).isFormula, false);
    assert.equal(detectFormulaIntent('BINANCE:ETHUSDT/BINANCE:BTCUSDT').isFormula, true);

    const parsed = parseFormula('BTC/XAU');
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.deepEqual(
      parsed.legs.map((l) => `${getProviderShortBadge(l.providerId)}:${l.symbol}`),
      ['BN:BTCUSDT', 'YF:GC=F']
    );
  });

  test('2. Ekspresi belum selesai menghasilkan status incomplete yang ramah pengguna', () => {
    const incompleteParen = parseFormula('(SOL+SUI');
    assert.equal(incompleteParen.ok, false);
    if (!incompleteParen.ok) {
      assert.equal(incompleteParen.incomplete, true);
      assert.ok(incompleteParen.error.includes("')'") || incompleteParen.error.includes('belum ditutup'));
    }

    const stripped = stripFormulaPrefix('formula:BINANCE:BTCUSDT/YAHOO:GC=F');
    assert.equal(stripped, 'BINANCE:BTCUSDT/YAHOO:GC=F');
  });
});
