import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSetupCaption,
  cleanEpistemicTags,
  extractBaseAssetHashtag
} from '../src/lib/services/snapshotCaptionService';
import { parseTradingPlan, formatPlanPrice } from '../src/lib/services/planParserService';

const SAMPLE_DUAL_LONG_MD = `
| Parameter | Nilai |
|---|---|
| Bias | Bullish (Long) |
| E1 | 93000 (50% Size - FVG) |
| E2 | 91900 (50% Size - OB) |
| Blended Entry | 92450 |
| Stop Loss | 90900 |
| TP1 | 95200 |
| TP2 | 98500 |

**Trade Thesis:** [FAKTA] Harga sweep equal lows 4H. [INFERENSI] Struktur bergeser bullish ke supply atas.
`;

describe('snapshotCaptionService — Caption Maker', () => {
  it('membersihkan tag epistemik [FAKTA]/[INFERENSI]/[SPEKULASI]', () => {
    const cleaned = cleanEpistemicTags(
      '[FAKTA] Sweep low. [INFERENSI] Reclaim VWAP. [SPEKULASI] Lanjut naik.'
    );
    assert.equal(cleaned, 'Sweep low. Reclaim VWAP. Lanjut naik.');
  });

  it('mengekstrak base asset hashtag dengan tepat', () => {
    assert.equal(extractBaseAssetHashtag('BTCUSDT'), 'BTC');
    assert.equal(extractBaseAssetHashtag('ETHUSD'), 'ETH');
    assert.equal(extractBaseAssetHashtag('BBCA.JK'), 'BBCA');
  });

  it('membangun caption lengkap untuk plan dual-entry dengan #NFA #DYOR #DWYOR', () => {
    const plan = parseTradingPlan(SAMPLE_DUAL_LONG_MD);
    const caption = buildSetupCaption(plan, { symbol: 'BTCUSDT', timeframe: '4h' });

    assert.ok(caption.includes('🟢 LONG BTCUSDT · 4H'));
    assert.ok(caption.includes('📌 Entry:'));
    assert.ok(caption.includes('E1:'));
    assert.ok(caption.includes('E2:'));
    assert.ok(caption.includes('🎯 TP1:'));
    assert.ok(caption.includes('🎯 TP2:'));
    assert.ok(caption.includes('🛑 SL:'));
    assert.ok(caption.includes('📝 Trade Thesis:'));
    assert.ok(!caption.includes('[FAKTA]'));
    assert.ok(!caption.includes('[INFERENSI]'));
    assert.ok(caption.includes('#BTCUSDT #BTC #LONG #TradingSetup #NFA #DYOR #DWYOR'));
  });

  it('menghormati opsi includeThesis=false dan includeHashtags=false', () => {
    const plan = parseTradingPlan(SAMPLE_DUAL_LONG_MD);
    const caption = buildSetupCaption(
      plan,
      { symbol: 'BTCUSDT', timeframe: '15m' },
      { includeThesis: false, includeHashtags: false }
    );

    assert.ok(!caption.includes('Trade Thesis'));
    assert.ok(!caption.includes('#NFA'));
    assert.ok(caption.includes('📌 Entry:'));
    assert.ok(caption.includes('🛑 SL:'));
  });

  it('mendukung fallback saat belum ada active plan', () => {
    const caption = buildSetupCaption(null, { symbol: 'SOLUSDT', timeframe: '1h' });
    assert.ok(caption.includes('📊 SOLUSDT · 1H'));
    assert.ok(caption.includes('#SOLUSDT #SOL #TradingSetup #NFA #DYOR #DWYOR'));
  });

  it('membangun caption Single Entry & SHORT dengan benar', () => {
    const shortMd = `
| Parameter | Nilai |
|---|---|
| Bias | Bearish (Short) |
| Entry | 3150 |
| Stop Loss | 3220 |
| TP1 | 3000 |

**Trade Thesis:** [SPEKULASI] Rejection supply H4.
`;
    const plan = parseTradingPlan(shortMd);
    const caption = buildSetupCaption(plan, { symbol: 'ETHUSDT', timeframe: '4h' });

    assert.ok(caption.includes('🔴 SHORT ETHUSDT · 4H'));
    assert.ok(caption.includes(`📌 Entry: ${formatPlanPrice(plan.entry)}`));
    assert.ok(!caption.includes('E1:'));
    assert.ok(caption.includes(`🎯 TP1: ${formatPlanPrice(plan.targets[0].price)}`));
    assert.ok(caption.includes(`🛑 SL: ${formatPlanPrice(plan.stopLoss)} (-1.00R)`));
    assert.ok(caption.includes('Rejection supply H4.'));
    assert.ok(!caption.includes('[SPEKULASI]'));
    assert.ok(caption.includes('#ETHUSDT #ETH #SHORT #TradingSetup #NFA #DYOR #DWYOR'));
  });
});
