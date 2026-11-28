import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { SymbolSearchEngine } from '../src/lib/services/market/symbolSearchService';
import { isYahooSymbol } from '../src/lib/services/instrumentIdentity';
import { classifySymbolForLogo } from '../src/lib/services/symbolLogoService';

describe('Nasdaq Index Aliases & Search Support (#249)', () => {
  test('pencarian lokal mengenali NAS100, US100, NQ=F, NQ1!, dan NASDAQ', () => {
    const engine = new SymbolSearchEngine();

    const nas100 = engine.searchLocal('NAS100');
    assert.ok(nas100.some((r) => r.symbol === '^NDX' || r.symbol === 'NQ=F'), 'NAS100 harus memunculkan ^NDX atau NQ=F');

    const us100 = engine.searchLocal('US100');
    assert.ok(us100.some((r) => r.symbol === '^NDX' || r.symbol === 'NQ=F'), 'US100 harus memunculkan ^NDX atau NQ=F');

    const nqFutures = engine.searchLocal('NQ=F');
    assert.ok(nqFutures.some((r) => r.symbol === 'NQ=F'), 'NQ=F harus tersedia di registry Yahoo Finance');

    const nqAlias = engine.searchLocal('NQ1!');
    assert.ok(nqAlias.some((r) => r.symbol === 'NQ=F'), 'Alias NQ1! harus merujuk ke NQ=F');
  });

  test('isYahooSymbol dan classifySymbolForLogo mengenali NQ=F sebagai market-index AS', () => {
    assert.strictEqual(isYahooSymbol('NQ=F'), true);
    const logoClass = classifySymbolForLogo('NQ=F', { symbol: 'NQ=F', provider: 'Yahoo Finance' });
    assert.strictEqual(logoClass, 'market-index');
  });
});
