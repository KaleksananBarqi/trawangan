import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computePriceRangeOverlapRatio,
  prepareContextZonesForChart
} from '../src/lib/services/contextZoneLayout';

describe('ContextZoneLayout: Deduplikasi, Anti-Tindih Entry Zone, & Seleksi Zona Kunci', () => {
  it('1. computePriceRangeOverlapRatio menghitung rasio tumpang-tindih dengan tepat', () => {
    assert.equal(computePriceRangeOverlapRatio(100, 120, 100, 120), 1);
    assert.equal(computePriceRangeOverlapRatio(100, 110, 120, 130), 0);
    assert.equal(computePriceRangeOverlapRatio(100, 110, 102, 112), 0.8);
  });

  it('2. Menggabungkan duplikat persis dan klaster overlap >= 75% tanpa duplikasi label', () => {
    const zones = [
      { label: '4H FVG Bull', low: 3730, high: 3745, polarity: 'bull' as const },
      { label: '4H FVG Bull', low: 3730, high: 3745, polarity: 'bull' as const },
      { label: '1H FVG Bull', low: 3750, high: 3762, polarity: 'bull' as const },
      { label: '5m FVG Bull', low: 3751, high: 3761, polarity: 'bull' as const }
    ];

    const prepared = prepareContextZonesForChart(zones, {
      corridorLow: 3720,
      corridorHigh: 3820,
      entryPrice: 3756
    });

    assert.equal(prepared.length, 2, 'Harus tergabung menjadi 2 klaster unik');
    assert.equal(prepared[0].label, '1H FVG Bull · 5m FVG Bull');
    assert.equal(prepared[0].low, 3750);
    assert.equal(prepared[0].high, 3762);
    assert.equal(prepared[1].label, '4H FVG Bull');
  });

  it('3. Melewati zona yang tumpang-tindih >= 75% dengan Entry Zone Dual-Entry', () => {
    const zones = [
      { label: '5m FVG Bull', low: 3751, high: 3761, polarity: 'bull' as const },
      { label: '1H OB Bear', low: 3790, high: 3805, polarity: 'bear' as const }
    ];

    const prepared = prepareContextZonesForChart(zones, {
      entryZone: { low: 3750.78, high: 3761.59 },
      corridorLow: 3740,
      corridorHigh: 3820,
      entryPrice: 3756
    });

    assert.equal(prepared.length, 1);
    assert.equal(prepared[0].label, '1H OB Bear');
  });

  it('4. Membatasi maksimal 5 zona default dengan prioritas koridor dan bobot HTF', () => {
    const zones = [
      { label: 'IDM', low: 3700, high: 3705, polarity: 'neutral' as const },
      { label: '15m FVG Bull', low: 3710, high: 3715, polarity: 'bull' as const },
      { label: '4H OB Bull', low: 3740, high: 3748, polarity: 'bull' as const },
      { label: '1H FVG Bull', low: 3752, high: 3758, polarity: 'bull' as const },
      { label: '1H OB Bear', low: 3785, high: 3792, polarity: 'bear' as const },
      { label: '4H FVG Bear', low: 3800, high: 3812, polarity: 'bear' as const },
      { label: '5m FVG Bear', low: 3840, high: 3845, polarity: 'bear' as const },
      { label: 'Equilibrium', low: 3680, high: 3685, polarity: 'neutral' as const }
    ];

    const prepared = prepareContextZonesForChart(zones, {
      corridorLow: 3735,
      corridorHigh: 3815,
      entryPrice: 3755
    });

    assert.equal(prepared.length, 5);
    const labels = prepared.map((z) => z.label);
    assert.ok(labels.includes('4H OB Bull'));
    assert.ok(labels.includes('1H FVG Bull'));
    assert.ok(labels.includes('1H OB Bear'));
    assert.ok(labels.includes('4H FVG Bear'));
    assert.ok(!labels.includes('Equilibrium'));
  });
});
