import { describe, it } from 'node:test';
import assert from 'node:assert';
import { PineEngine } from '@luxalgo/vela-pinets';
import { resolveReadableOhlcColor } from '../src/lib/utils/colorUtils';
import { INDICATOR_PRESETS, isPineOverlayDeclaration } from '../src/lib/data/indicatorPresets';

function buildSyntheticBars(count = 500) {
  const baseTime = Date.UTC(2026, 11, 1, 0, 0, 0);
  return Array.from({ length: count }, (_, i) => {
    const wave = Math.sin(i / 25) * 2000;
    const jump = i % 30 === 0 ? 450 : 0;
    const base = 60000 + wave + jump;
    const open = base;
    const close = base + (i % 2 === 0 ? 65 : -55);
    const high = Math.max(open, close) + 180;
    const low = Math.min(open, close) - 180;
    return {
      time: baseTime + i * 5 * 60 * 1000,
      open,
      high,
      low,
      close,
      volume: 1200 + i * 10,
    };
  });
}

describe('OHLC Readability Contrast Fallback', () => {
  it('fallback ke borderColor saat candle bullish transparan (mode Hollow Candles)', () => {
    const resolved = resolveReadableOhlcColor('#0F0F0F', 'rgba(0, 0, 0, 0)', '#F7F7F7', '#D1D4DC');
    assert.strictEqual(resolved, '#F7F7F7');
  });

  it('fallback ke borderColor saat body candle hitam/gelap di latar gelap', () => {
    const resolved = resolveReadableOhlcColor('#0B0E11', '#000000', '#FFFFFF', '#E5E7EB');
    assert.strictEqual(resolved, '#FFFFFF');
  });

  it('fallback ke textMain jika bodyColor dan borderColor sama-sama berkontras rendah', () => {
    const resolved = resolveReadableOhlcColor('#0F0F0F', 'transparent', '#141414', '#F7F7F7');
    assert.strictEqual(resolved, '#F7F7F7');
  });

  it('mempertahankan warna body jika rasio kontras terhadap latar sudah cukup (>= 3.0)', () => {
    const bullResolved = resolveReadableOhlcColor('#0B0E11', '#2962FF', '#1E40AF', '#F7F7F7');
    const bearResolved = resolveReadableOhlcColor('#0B0E11', '#FF6D00', '#C2410C', '#F7F7F7');
    assert.strictEqual(bullResolved, '#2962FF');
    assert.strictEqual(bearResolved, '#FF6D00');
  });
});

describe('isPineOverlayDeclaration', () => {
  it('tidak terkecoh oleh force_overlay=true atau komentar // overlay=true', () => {
    const qtCode = `//@version=6
// Komentar overlay=true diabaikan
indicator("QT", overlay=false)
line.new(bar_index, low, bar_index, high, force_overlay=true)`;
    assert.strictEqual(isPineOverlayDeclaration(qtCode), false);
    assert.strictEqual(isPineOverlayDeclaration('indicator("EMA", overlay=true)'), true);
    assert.strictEqual(isPineOverlayDeclaration('indicator("SMC", overlay = true)'), true);
  });
});

describe('5 Indikator Blind Mode (Siap Pakai & Kompatibel PineEngine)', () => {
  const targetIds = [
    'double-ema',
    'stochastic-533',
    'all-in-one-pdh-pdl-fvg-vwap',
    'quarterly-theory-smc',
    'smc-luxalgo',
  ];

  it('semua 5 preset terdaftar dengan konfigurasi overlay & Blind Mode yang benar', () => {
    for (const id of targetIds) {
      const preset = INDICATOR_PRESETS.find((p) => p.id === id);
      assert.ok(preset, `Preset ${id} harus ada di INDICATOR_PRESETS`);
    }

    const qt = INDICATOR_PRESETS.find((p) => p.id === 'quarterly-theory-smc')!;
    assert.strictEqual(qt.overlay, false);
    assert.strictEqual(isPineOverlayDeclaration(qt.sourceCode), false);
    assert.ok(qt.sourceCode.includes('#0072B2') && qt.sourceCode.includes('#E69F00'));
    assert.ok(qt.sourceCode.includes('#56B4E9') && qt.sourceCode.includes('#CC79A7'));

    const stoch = INDICATOR_PRESETS.find((p) => p.id === 'stochastic-533')!;
    assert.strictEqual(stoch.overlay, false);
    assert.ok(stoch.sourceCode.includes('#2962FF') && stoch.sourceCode.includes('#FF6D00'));

    const doubleEma = INDICATOR_PRESETS.find((p) => p.id === 'double-ema')!;
    assert.ok(!doubleEma.sourceCode.includes('color.green') && !doubleEma.sourceCode.includes('color.red'));

    const smc = INDICATOR_PRESETS.find((p) => p.id === 'smc-luxalgo')!;
    assert.match(smc.sourceCode, /showPremiumDiscountZonesInput\s*=\s*input\(\s*true,/);
    assert.ok(!smc.sourceCode.includes('#089981') && !smc.sourceCode.includes('#F23645'));
    assert.ok(!smc.sourceCode.includes('#00ff68') && !smc.sourceCode.includes('#ff0008'));
  });

  it('seluruh 5 preset berhasil dikompilasi dan dieksekusi oleh PineEngine tanpa error', async () => {
    const engine = new PineEngine();
    const bars = buildSyntheticBars(500);

    for (const id of targetIds) {
      const preset = INDICATOR_PRESETS.find((p) => p.id === id)!;
      const prepared = await engine.prepare(preset.sourceCode, `preset_${id}`);
      let lastModel: any = null;

      await new Promise<void>((resolve, reject) => {
        engine.execute(
          {
            prepared,
            market: { symbol: 'BTCUSDT', timeframe: '5' },
            bars,
            mode: 'static',
            fetchSeries: async () => bars,
          },
          {
            onModel: (m) => {
              lastModel = m;
            },
            onError: (err) => reject(err),
            onDone: () => resolve(),
          }
        );
      });

      assert.ok(lastModel, `Model output harus terbentuk untuk preset ${id}`);

      if (id === 'quarterly-theory-smc') {
        assert.strictEqual(lastModel.overlay, false, 'Quarterly Theory harus membuka pane bawah (overlay=false)');
        assert.strictEqual(lastModel.fills?.length, 5, 'Quarterly Theory harus merender 5 baris strip kuartal');
      }

      if (id === 'smc-luxalgo') {
        assert.ok((lastModel.boxes?.length ?? 0) >= 3, 'SMC LuxAlgo harus otomatis menampilkan kotak Premium/Equilibrium/Discount');
        const labelTexts = (lastModel.labels || []).map((l: any) => l.text);
        assert.ok(labelTexts.includes('Premium'), 'SMC LuxAlgo harus menampilkan label Premium');
        assert.ok(labelTexts.includes('Equilibrium'), 'SMC LuxAlgo harus menampilkan label Equilibrium');
        assert.ok(labelTexts.includes('Discount'), 'SMC LuxAlgo harus menampilkan label Discount');
      }
    }
  });
});
