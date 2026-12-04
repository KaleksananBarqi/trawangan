import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  alignVolumeToStep,
  buildRiskSpecFromMt5Symbol,
  calculateLevelMetrics,
  calculateManualOrderSize,
  calculateRemainingPartialAllocation,
  resolvePartialPctFromVolume,
  resolvePartialVolumeFromPct,
  validatePartialAllocation,
} from '../src/lib/services/brokerRiskCalculator';
import type { BrokerPartialTpSlItem } from '../src/lib/services/brokerBridgeService';

describe('Broker Risk Calculator & Level Metrics (ADR-0031 v2)', () => {
  test('menghitung Lot otomatis dari Risk % dan Risk $ pada kontrak Gold (XAUUSD)', () => {
    const spec = buildRiskSpecFromMt5Symbol({
      symbol: 'XAUUSD',
      description: 'Gold vs USD',
      digits: 2,
      point: 0.01,
      tick_size: 0.01,
      tick_value: 1.0,
      contract_size: 100,
      volume_min: 0.01,
      volume_step: 0.01,
      volume_max: 50,
      bid: 3680,
      ask: 3680.25,
      spread: 25,
      updated_at_ms: Date.now(),
    });

    // Balance $10,000, Risk 1% ($100), Entry 3680, SL 3670 (jarak $10 = $1000 per 1.00 Lot) -> 0.10 Lot
    const pctRes = calculateManualOrderSize({
      sizingMode: 'risk_pct',
      sizingValue: 1.0,
      accountBalance: 10_000,
      entryPrice: 3680,
      stopLossPrice: 3670,
      takeProfitPrice: 3705,
      spec,
    });
    assert.strictEqual(pctRes.quantity, 0.1);
    assert.strictEqual(pctRes.riskUsd, 100);
    assert.strictEqual(pctRes.riskPct, 1);
    assert.strictEqual(pctRes.rewardUsd, 250);
    assert.strictEqual(pctRes.rrMultiple, 2.5);
    assert.strictEqual(pctRes.usedFallbackSpec, false);

    // Risk $50 dengan jarak $10 -> 0.05 Lot
    const usdRes = calculateManualOrderSize({
      sizingMode: 'risk_usd',
      sizingValue: 50,
      accountBalance: 10_000,
      entryPrice: 3680,
      stopLossPrice: 3670,
      spec,
    });
    assert.strictEqual(usdRes.quantity, 0.05);
    assert.strictEqual(usdRes.riskUsd, 50);
  });

  test('menghormati kelipatan volumeStep, batas volumeMin dan volumeMax', () => {
    assert.strictEqual(alignVolumeToStep(0.002, 0.01, 0.01, 50), 0.01);
    assert.strictEqual(alignVolumeToStep(0.149, 0.01, 0.05, 50), 0.1);
    assert.strictEqual(alignVolumeToStep(120, 0.01, 0.01, 50), 50);
  });

  test('menghitung estimasi $ dan R-multiple untuk pil garis SL/TP LONG dan SHORT', () => {
    const spec = { tickSize: 0.01, tickValue: 1.0, contractSize: 100 };

    const tpLong = calculateLevelMetrics({
      side: 'LONG',
      entryPrice: 3678,
      levelPrice: 3694,
      quantity: 0.05,
      referenceSlPrice: 3671.6,
      spec,
    });
    assert.strictEqual(tpLong.usdDelta, 80);
    assert.strictEqual(tpLong.rMultiple, 2.5);

    const slShort = calculateLevelMetrics({
      side: 'SHORT',
      entryPrice: 3680,
      levelPrice: 3685,
      quantity: 0.1,
      referenceSlPrice: 3685,
      spec,
    });
    assert.strictEqual(slShort.usdDelta, -50);
    assert.strictEqual(slShort.rMultiple, -1);
  });

  test('mengelola alokasi multi-level Partial TP/SL (maks 5 level, total <= 100%, konversi % <-> lot)', () => {
    const spec = { volumeMin: 0.01, volumeStep: 0.01, volumeMax: 50 };
    const existing: BrokerPartialTpSlItem[] = [
      {
        id: 'tp-1',
        position_id: 'pos-1',
        symbol: 'XAUUSD',
        kind: 'TP',
        trigger_price: 2700,
        quantity: 0.1,
        percentage: 50,
        status: 'ACTIVE',
      },
    ];

    const rem = calculateRemainingPartialAllocation({
      levels: existing,
      positionId: 'pos-1',
      kind: 'TP',
    });
    assert.strictEqual(rem.activeCount, 1);
    assert.strictEqual(rem.usedPct, 50);
    assert.strictEqual(rem.remainingPct, 50);
    assert.strictEqual(rem.defaultNextPct, 50);

    const vol25 = resolvePartialVolumeFromPct({ positionSize: 0.2, percentage: 25, spec });
    assert.strictEqual(vol25, 0.05);
    assert.strictEqual(resolvePartialPctFromVolume(0.2, 0.05), 25);

    const validNext = validatePartialAllocation({
      levels: existing,
      positionId: 'pos-1',
      kind: 'TP',
      nextPercentage: 50,
      nextVolume: 0.1,
      positionSize: 0.2,
    });
    assert.strictEqual(validNext.ok, true);

    const overPct = validatePartialAllocation({
      levels: existing,
      positionId: 'pos-1',
      kind: 'TP',
      nextPercentage: 60,
      nextVolume: 0.12,
      positionSize: 0.2,
    });
    assert.strictEqual(overPct.ok, false);

    // 5 level SL maksimal
    const fiveSl: BrokerPartialTpSlItem[] = Array.from({ length: 5 }, (_, idx) => ({
      id: `sl-${idx}`,
      position_id: 'pos-1',
      symbol: 'XAUUSD',
      kind: 'SL',
      trigger_price: 2630 - idx,
      quantity: 0.02,
      percentage: 10,
      status: 'ACTIVE',
    }));
    const sixthSl = validatePartialAllocation({
      levels: fiveSl,
      positionId: 'pos-1',
      kind: 'SL',
      nextPercentage: 10,
      nextVolume: 0.02,
      positionSize: 0.2,
    });
    assert.strictEqual(sixthSl.ok, false);
  });
});
