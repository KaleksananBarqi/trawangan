import { describe, test } from 'node:test';
import assert from 'node:assert';
import {
  computeProtectionPreview,
  formatProtectionSummaryBadge,
  getProtectionReferenceLinesFromRule,
  resolvePartialRuleTriggerPrice,
  validateProtectionRuleRMode,
} from '../src/lib/services/brokerProtectionHelper';
import { isMt5EaOutdated } from '../src/lib/services/brokerBridgeService';
import {
  DEFAULT_BROKER_PROTECTION_PRESET,
  resolveAppSettings,
  resolveBrokerDefaultProtection,
} from '../src/lib/constants/defaults';
import { BrokerSessionStore } from '../src/lib/services/brokerSessionStore';
import {
  createProtectionDraftFromRule,
  toMt5ProtectionUpsertPayload,
} from '../src/lib/services/protectionDraft';

describe('Pre-Setup Proteksi BEP & Trailing Mode R', () => {
  test('validateProtectionRuleRMode menolak mode R jika Stop Loss kosong atau sama dengan Entry', () => {
    const noSl = validateProtectionRuleRMode({
      bepEnabled: true,
      bepMode: 'r',
      bepTriggerR: 1.0,
      trailEnabled: true,
      trailDistMode: 'r',
      trailDistR: 0.5,
      trailActMode: 'r',
      trailActR: 1.5,
      entryPrice: 2650,
      stopLoss: null,
    });
    assert.strictEqual(noSl.valid, false);
    assert.strictEqual(noSl.usesRMode, true);
    assert.ok(noSl.reason?.includes('Stop Loss wajib diisi'));

    const samePrice = validateProtectionRuleRMode({
      bepEnabled: false,
      bepMode: 'r',
      trailEnabled: true,
      trailDistMode: 'r',
      trailDistR: 0.5,
      trailActMode: 'pts',
      trailActPts: 0,
      entryPrice: 2650,
      stopLoss: 2650,
    });
    assert.strictEqual(samePrice.valid, false);

    // Mode Points tidak wajib SL
    const ptsOnly = validateProtectionRuleRMode({
      bepEnabled: false,
      bepMode: 'price',
      trailEnabled: true,
      trailDistMode: 'pts',
      trailDistPts: 300,
      trailActMode: 'pts',
      trailActPts: 150,
      entryPrice: 2650,
      stopLoss: null,
    });
    assert.strictEqual(ptsOnly.valid, true);
    assert.strictEqual(ptsOnly.usesRMode, false);

    // Mode R dengan SL valid -> lolos
    const validR = validateProtectionRuleRMode({
      bepEnabled: true,
      bepMode: 'r',
      bepTriggerR: 1.0,
      trailEnabled: true,
      trailDistMode: 'r',
      trailDistR: 0.5,
      trailActMode: 'r',
      trailActR: 1.5,
      entryPrice: 2650,
      stopLoss: 2640,
    });
    assert.strictEqual(validR.valid, true);
    assert.strictEqual(validR.usesRMode, true);
  });

  test('computeProtectionPreview menghitung harga trigger BEP & Trailing mode R untuk BUY & SELL', () => {
    // BUY XAUUSD: Entry 2650, SL 2640 -> 1R = 10.00 (1000 pt jika point = 0.01)
    const buyPrev = computeProtectionPreview({
      side: 'BUY',
      entryPrice: 2650,
      stopLoss: 2640,
      point: 0.01,
      digits: 2,
      bepEnabled: true,
      bepMode: 'r',
      bepTriggerR: 1.0,
      bepOffsetPts: 5,
      trailEnabled: true,
      trailDistMode: 'r',
      trailDistR: 0.5,
      trailActMode: 'r',
      trailActR: 1.5,
    });
    assert.strictEqual(buyPrev.oneR, 10);
    assert.strictEqual(buyPrev.bepTriggerPrice, 2660);
    assert.strictEqual(buyPrev.bepSlPrice, 2650.05);
    assert.strictEqual(buyPrev.trailActPrice, 2665);
    assert.strictEqual(buyPrev.trailDistPtsApprox, 500);
    assert.strictEqual(buyPrev.trailActPtsApprox, 1500);
    assert.strictEqual(buyPrev.trailInitialSlAtAct, 2660);

    // SELL EURUSD: Entry 1.1000, SL 1.1020 -> 1R = 0.0020
    const sellPrev = computeProtectionPreview({
      side: 'SELL',
      entryPrice: 1.1,
      stopLoss: 1.102,
      point: 0.00001,
      digits: 5,
      bepEnabled: true,
      bepMode: 'r',
      bepTriggerR: 1.0,
      bepOffsetPts: 2,
      trailEnabled: true,
      trailDistMode: 'r',
      trailDistR: 0.5,
      trailActMode: 'r',
      trailActR: 2.0,
    });
    assert.ok(sellPrev.oneR !== null && Math.abs(sellPrev.oneR - 0.002) < 1e-8);
    assert.strictEqual(sellPrev.bepTriggerPrice, 1.098);
    assert.strictEqual(sellPrev.bepSlPrice, 1.09998);
    assert.strictEqual(sellPrev.trailActPrice, 1.096);
    assert.strictEqual(sellPrev.trailInitialSlAtAct, 1.097);
  });

  test('formatProtectionSummaryBadge & getProtectionReferenceLinesFromRule merangkum rule ARMED', () => {
    const rule = {
      ticket: '9001',
      symbol: 'XAUUSD',
      bep_enabled: true,
      bep_trigger_r: 1.0,
      bep_trigger_price: 0,
      bep_offset_pts: 2,
      initial_risk_price: 10,
      bep_done: false,
      trail_enabled: true,
      trail_dist_pts: 0,
      trail_step_pts: 50,
      trail_act_pts: 0,
      trail_dist_r: 0.5,
      trail_act_r: 1.5,
      is_pending_armed: true,
      partial_enabled: false,
      partial_price: 0,
      partial_r: 0,
      partial_pct: 50,
      bep_after_partial: true,
      partial_done: false,
    };

    assert.strictEqual(formatProtectionSummaryBadge(rule), 'BEP 1R · TR 1.5R/0.5R');

    const lines = getProtectionReferenceLinesFromRule({
      rule,
      side: 'BUY',
      entryPrice: 2650,
      stopLoss: 2640,
      point: 0.01,
      digits: 2,
    });
    assert.strictEqual(lines.length, 2);
    assert.deepStrictEqual(lines[0], { kind: 'bep', label: 'BEP 1R', price: 2660 });
    assert.deepStrictEqual(lines[1], { kind: 'trail', label: 'Trail 1.5R', price: 2665 });
  });

  test('isMt5EaOutdated mendeteksi versi EA < 2.12 atau kosong', () => {
    assert.strictEqual(isMt5EaOutdated(null), true);
    assert.strictEqual(isMt5EaOutdated(undefined), true);
    assert.strictEqual(isMt5EaOutdated(''), true);
    assert.strictEqual(isMt5EaOutdated('2.11'), true);
    assert.strictEqual(isMt5EaOutdated('2.10'), true);
    assert.strictEqual(isMt5EaOutdated('2.12'), false);
    assert.strictEqual(isMt5EaOutdated('v2.12'), false);
    assert.strictEqual(isMt5EaOutdated('2.13'), false);
  });

  test('resolveAppSettings menjaga brokerAutoApplyProtection & brokerDefaultProtection', () => {
    const def = resolveAppSettings(undefined);
    assert.strictEqual(def.brokerAutoApplyProtection, false);
    assert.deepStrictEqual(def.brokerDefaultProtection, DEFAULT_BROKER_PROTECTION_PRESET);

    const customPreset = resolveBrokerDefaultProtection({
      trailEnabled: true,
      trailActMode: 'r',
      trailActR: 2.0,
      trailDistMode: 'r',
      trailDistR: 0.75,
    });
    const merged = resolveAppSettings({
      brokerAutoApplyProtection: true,
      brokerDefaultProtection: customPreset,
    });
    assert.strictEqual(merged.brokerAutoApplyProtection, true);
    assert.strictEqual(merged.brokerDefaultProtection?.trailEnabled, true);
    assert.strictEqual(merged.brokerDefaultProtection?.trailActR, 2.0);
    assert.strictEqual(merged.brokerDefaultProtection?.trailDistR, 0.75);
  });

  test('BrokerSessionStore menyimpan defaultProtection & activeProtectionPreview untuk garis referensi modal', () => {
    const store = new BrokerSessionStore();
    store.setPreferences({
      autoApplyProtection: true,
      defaultProtection: {
        ...DEFAULT_BROKER_PROTECTION_PRESET,
        bepTriggerR: 1.2,
        trailEnabled: true,
      },
    });
    assert.strictEqual(store.getSnapshot().autoApplyProtection, true);
    assert.strictEqual(store.getSnapshot().defaultProtection.bepTriggerR, 1.2);
    assert.strictEqual(store.getSnapshot().defaultProtection.trailEnabled, true);

    store.setActiveProtectionPreview({
      ticket: '7711',
      symbol: 'XAUUSD',
      bepTriggerPrice: 2660,
      trailActPrice: 2665,
    });
    assert.deepStrictEqual(store.getSnapshot().activeProtectionPreview, {
      ticket: '7711',
      symbol: 'XAUUSD',
      bepTriggerPrice: 2660,
      trailActPrice: 2665,
    });

    store.setActiveProtectionPreview(null);
    assert.strictEqual(store.getSnapshot().activeProtectionPreview, null);
  });

  test('Partial TP1 Mode R: validasi SL, preview harga TP1, badge, & round-trip payload', () => {
    const missingSl = validateProtectionRuleRMode({
      bepEnabled: false,
      bepMode: 'r',
      trailEnabled: false,
      trailDistMode: 'pts',
      trailActMode: 'pts',
      partialEnabled: true,
      partialMode: 'r',
      partialR: 1.5,
      entryPrice: 3800,
      stopLoss: null,
    });
    assert.strictEqual(missingSl.valid, false);
    assert.strictEqual(missingSl.usesRMode, true);

    const buyPrev = computeProtectionPreview({
      side: 'BUY',
      entryPrice: 3800,
      stopLoss: 3790,
      digits: 2,
      point: 0.01,
      bepEnabled: false,
      bepMode: 'r',
      trailEnabled: false,
      trailDistMode: 'pts',
      trailActMode: 'pts',
      partialEnabled: true,
      partialMode: 'r',
      partialR: 1.5,
    });
    assert.strictEqual(buyPrev.partialTriggerPrice, 3815);

    const sellPrev = computeProtectionPreview({
      side: 'SELL',
      entryPrice: 3800,
      stopLoss: 3810,
      digits: 2,
      point: 0.01,
      bepEnabled: false,
      bepMode: 'r',
      trailEnabled: false,
      trailDistMode: 'pts',
      trailActMode: 'pts',
      partialEnabled: true,
      partialMode: 'r',
      partialR: 1.5,
    });
    assert.strictEqual(sellPrev.partialTriggerPrice, 3785);

    const pricePrev = computeProtectionPreview({
      side: 'BUY',
      entryPrice: 3800,
      stopLoss: null,
      digits: 2,
      bepEnabled: false,
      bepMode: 'r',
      trailEnabled: false,
      trailDistMode: 'pts',
      trailActMode: 'pts',
      partialEnabled: true,
      partialMode: 'price',
      partialPrice: 3822.5,
    });
    assert.strictEqual(pricePrev.partialTriggerPrice, 3822.5);

    assert.strictEqual(
      formatProtectionSummaryBadge({
        bepEnabled: false,
        trailEnabled: false,
        partialEnabled: true,
        partialMode: 'r',
        partialR: 1.5,
        partialPct: 50,
      }),
      'PT 50%@1.5R'
    );
    assert.strictEqual(
      formatProtectionSummaryBadge({
        bepEnabled: false,
        trailEnabled: false,
        partialEnabled: true,
        partialMode: 'price',
        partialPrice: 3822.5,
        partialPct: 50,
      }),
      'PT 50%'
    );

    const draftFromRRule = createProtectionDraftFromRule({
      ticket: '5511',
      symbol: 'XAUUSD',
      bep_enabled: false,
      bep_trigger_r: 1,
      bep_trigger_price: 0,
      bep_offset_pts: 2,
      initial_risk_price: 10,
      bep_done: false,
      trail_enabled: false,
      trail_dist_pts: 300,
      trail_step_pts: 50,
      trail_act_pts: 0,
      trail_dist_r: 0,
      trail_act_r: 0,
      partial_enabled: true,
      partial_price: 0,
      partial_r: 1.5,
      partial_pct: 50,
      bep_after_partial: true,
      partial_done: false,
    });
    assert.strictEqual(draftFromRRule.partialMode, 'r');
    assert.strictEqual(draftFromRRule.partialR, '1.5');

    const payload = toMt5ProtectionUpsertPayload(draftFromRRule, {
      ticket: '5511',
      symbol: 'XAUUSD',
      entryPrice: 3800,
      stopLoss: 3790,
    });
    const missingSlEmptyPartialR = validateProtectionRuleRMode({
      bepEnabled: false,
      bepMode: 'r',
      trailEnabled: false,
      trailDistMode: 'pts',
      trailActMode: 'pts',
      partialEnabled: true,
      partialMode: 'r',
      partialR: undefined,
      entryPrice: 3800,
      stopLoss: null,
    });
    assert.strictEqual(missingSlEmptyPartialR.valid, false);
    assert.strictEqual(missingSlEmptyPartialR.usesRMode, true);

    assert.strictEqual(payload.partial_enabled, true);
    assert.strictEqual(payload.partial_r, 1.5);
    assert.strictEqual(payload.partial_price, 0);

    // Pengujian resolvePartialRuleTriggerPrice untuk BUY, SELL, fallback SL, mode harga, dan partial_done
    const rRuleBuy = {
      ticket: '5512',
      symbol: 'XAUUSD',
      bep_enabled: false,
      bep_trigger_r: 1,
      bep_trigger_price: 0,
      bep_offset_pts: 2,
      initial_risk_price: 0,
      bep_done: false,
      trail_enabled: false,
      trail_dist_pts: 300,
      trail_step_pts: 50,
      trail_act_pts: 0,
      trail_dist_r: 0,
      trail_act_r: 0,
      partial_enabled: true,
      partial_price: 0,
      partial_r: 1.5,
      partial_pct: 50,
      bep_after_partial: true,
      partial_done: false,
    };
    assert.strictEqual(
      resolvePartialRuleTriggerPrice(rRuleBuy, { side: 'BUY', entryPrice: 3800, stopLoss: 3790 }),
      3815
    );
    assert.strictEqual(
      resolvePartialRuleTriggerPrice(rRuleBuy, { side: 'SELL', entryPrice: 3800, stopLoss: 3810 }),
      3785
    );
    assert.strictEqual(
      resolvePartialRuleTriggerPrice(
        { ...rRuleBuy, partial_price: 3825, partial_r: 0 },
        { side: 'BUY', entryPrice: 3800, stopLoss: 3790 }
      ),
      3825
    );
    assert.strictEqual(
      resolvePartialRuleTriggerPrice(
        { ...rRuleBuy, partial_done: true },
        { side: 'BUY', entryPrice: 3800, stopLoss: 3790 }
      ),
      null
    );
  });
});
