import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BrokerActions,
  resolveClosePositionVolume,
  resolveQuickBepPrice,
  roundPartialCloseVolume,
} from '../src/lib/services/brokerActions';
import {
  createProtectionDraftFromPreset,
  createProtectionDraftFromRule,
  formatProtectionDraftSummary,
  previewProtectionDraft,
  toMt5PreSetupPayload,
  toMt5ProtectionUpsertPayload,
  validateProtectionDraft,
} from '../src/lib/services/protectionDraft';
import { DEFAULT_BROKER_PROTECTION_PRESET } from '../src/lib/constants/defaults';
import type {
  BrokerPositionItem,
  BrokerProtectionRule,
  Mt5MarketWatchSymbol,
} from '../src/lib/services/brokerBridgeService';

const samplePosLong: BrokerPositionItem = {
  id: '1001',
  symbol: 'EURUSD',
  side: 'LONG',
  size: 0.4,
  entry_price: 1.085,
  unrealized_pnl: 20,
  stop_loss: 1.08,
  take_profit: 1.095,
};

const samplePosShort: BrokerPositionItem = {
  id: '1002',
  symbol: 'XAUUSD',
  side: 'SHORT',
  size: 0.25,
  entry_price: 2650,
  unrealized_pnl: 15,
  stop_loss: 2660,
  take_profit: 2630,
};

const eurusdSpec: Mt5MarketWatchSymbol = {
  symbol: 'EURUSD',
  description: 'Euro vs US Dollar',
  digits: 5,
  point: 0.00001,
  tick_size: 0.00001,
  bid: 1.086,
  ask: 1.0861,
  spread: 10,
  updated_at_ms: Date.now(),
  volume_min: 0.01,
  volume_step: 0.01,
  volume_max: 100,
};

describe('BrokerActions & ProtectionDraft Modules (#274)', () => {
  test('1. resolveQuickBepPrice menghitung entry +/- offset poin secara identik untuk LONG & SHORT', () => {
    const prot: BrokerProtectionRule = {
      ticket: '1001',
      symbol: 'EURUSD',
      bep_enabled: true,
      bep_trigger_r: 1.0,
      bep_trigger_price: 0,
      bep_offset_pts: 15,
      initial_risk_price: 0.005,
      bep_done: false,
      trail_enabled: false,
      trail_dist_pts: 300,
      trail_step_pts: 50,
      trail_act_pts: 0,
      trail_dist_r: 0.5,
      trail_act_r: 1.5,
      partial_enabled: false,
      partial_price: 0,
      partial_r: 0,
      partial_pct: 50,
      bep_after_partial: true,
      partial_done: false,
    };

    assert.equal(resolveQuickBepPrice(samplePosLong, prot, eurusdSpec), 1.08515);
    assert.equal(
      resolveQuickBepPrice(samplePosShort, { ...prot, bep_offset_pts: 25 }, {
        ...eurusdSpec,
        symbol: 'XAUUSD',
        digits: 2,
        point: 0.01,
      }),
      2649.75
    );
    assert.equal(resolveQuickBepPrice(samplePosLong, undefined, eurusdSpec), 1.085);
  });

  test('2. resolveClosePositionVolume & roundPartialCloseVolume menyamakan semantik full/partial close per broker', () => {
    // MT5 full close -> undefined agar EA menutup penuh tiket
    assert.equal(resolveClosePositionVolume('mt5', samplePosLong, 100, eurusdSpec), undefined);
    // Non-MT5 full close -> explicit size
    assert.equal(resolveClosePositionVolume('binance', samplePosLong, 100), 0.4);
    // Partial close 50% dan 25% menghormati step
    assert.equal(roundPartialCloseVolume(0.4, 50, eurusdSpec), 0.2);
    assert.equal(resolveClosePositionVolume('mt5', samplePosLong, 25, eurusdSpec), 0.1);
    assert.equal(resolveClosePositionVolume('binance', { ...samplePosLong, size: 0.3333 }, 50), 0.1667);
  });

  test('3. BrokerActions menjaga urutan mutasi -> refreshAccount, mencegah mutasi ganda, dan melokalisasi error', async () => {
    const events: string[] = [];
    const logs: Array<{ msg: string; level?: string }> = [];
    let releaseFirstIpc!: () => void;

    const actions = new BrokerActions({
      getStateFn: () => ({
        selectedBroker: 'mt5',
        protections: [],
        symbolSpecs: { EURUSD: eurusdSpec },
        defaultProtection: DEFAULT_BROKER_PROTECTION_PRESET,
      }),
      closeManualBrokerPositionFn: async (brokerId, symbol, posId, side, volume) => {
        events.push(`close:${brokerId}:${symbol}:${posId}:${side}:${String(volume)}`);
        await new Promise<void>((resolve) => {
          releaseFirstIpc = resolve;
        });
        return { success: true, order_id: posId, message: 'Posisi ditutup penuh' };
      },
      refreshAccountFn: async (force) => {
        events.push(`refresh:${String(force)}`);
      },
      modifyManualBrokerPositionFn: async () => {
        throw new Error('Timeout menunggu konfirmasi (ACK)');
      },
      localizeErrorFn: (err) =>
        String(err).includes('ACK') ? 'Timeout ACK EA MT5' : String(err),
    });

    const p1 = actions.closePosition(samplePosLong, 100, {
      onLog: (msg, level) => logs.push({ msg, level }),
    });
    assert.equal(actions.getIsMutating(), true);

    // Panggilan bersamaan ditolak oleh lock mutasi
    const pConcurrent = await actions.quickBep(samplePosLong);
    assert.equal(pConcurrent.ok, false);
    assert.ok(pConcurrent.message.includes('sedang diproses'));

    releaseFirstIpc();
    const res1 = await p1;
    assert.equal(res1.ok, true);
    assert.equal(actions.getIsMutating(), false);
    assert.deepEqual(events, [
      'close:mt5:EURUSD:1001:LONG:undefined',
      'refresh:false',
    ]);
    assert.equal(logs[0]?.level, 'success');

    // Error IPC terlokalisasi dengan rapi
    const resErr = await actions.quickBep(samplePosLong, {
      onLog: (msg, level) => logs.push({ msg, level }),
    });
    assert.equal(resErr.ok, false);
    assert.equal(resErr.message, 'Timeout ACK EA MT5');
    assert.equal(logs[logs.length - 1]?.level, 'warn');

    // closeAllPositions dengan failed > 0 hanya mencatat satu log bertipe 'warn' (tidak ganda)
    const partialCloseLogs: Array<{ msg: string; level?: string }> = [];
    const partialActions = new BrokerActions({
      getStateFn: () => ({
        selectedBroker: 'mt5',
        protections: [],
        symbolSpecs: {},
        defaultProtection: DEFAULT_BROKER_PROTECTION_PRESET,
      }),
      closeAllBrokerPositionsFn: async () => ({
        success: true,
        total: 2,
        closed: 1,
        failed: 1,
        reports: [],
        message: '1 posisi ditutup, 1 gagal',
      }),
      refreshAccountFn: async () => {},
    });
    const resPartial = await partialActions.closeAllPositions({
      onLog: (msg, level) => partialCloseLogs.push({ msg, level }),
    });
    assert.equal(resPartial.ok, false);
    assert.equal(partialCloseLogs.length, 1);
    assert.equal(partialCloseLogs[0].level, 'warn');
  });

  test('4. ProtectionDraft menyamakan default pre-setup & modal edit serta memvalidasi mode R', () => {
    const preSetupDraft = createProtectionDraftFromPreset(DEFAULT_BROKER_PROTECTION_PRESET, {
      autoApply: true,
    });
    const modalFallbackDraft = createProtectionDraftFromRule(
      {
        ticket: '2001',
        symbol: 'EURUSD',
        bep_enabled: true,
        bep_trigger_r: 0,
        bep_trigger_price: 0,
        bep_offset_pts: Number.NaN as any,
        initial_risk_price: 0.005,
        bep_done: false,
        trail_enabled: true,
        trail_dist_pts: 0,
        trail_step_pts: 0,
        trail_act_pts: 0,
        trail_dist_r: 0.5,
        trail_act_r: 1.5,
        partial_enabled: false,
        partial_price: 0,
        partial_r: 0,
        partial_pct: 0,
        bep_after_partial: true,
        partial_done: false,
      },
      DEFAULT_BROKER_PROTECTION_PRESET
    );

    // Kosongkan field numerik untuk menguji kesamaan fallback serialisasi pre-setup vs modal edit
    preSetupDraft.bepOffsetPts = '';
    modalFallbackDraft.bepOffsetPts = '';
    preSetupDraft.trailDistMode = 'pts';
    modalFallbackDraft.trailDistMode = 'pts';
    preSetupDraft.trailDistPts = '';
    modalFallbackDraft.trailDistPts = '';
    preSetupDraft.trailStepPts = '';
    modalFallbackDraft.trailStepPts = '';

    const prePayload = toMt5PreSetupPayload(preSetupDraft, {
      ticket: '2001',
      symbol: 'EURUSD',
      entryPrice: 1.085,
      stopLoss: 1.08,
    });
    const modalPayload = toMt5ProtectionUpsertPayload(modalFallbackDraft, {
      ticket: '2001',
      symbol: 'EURUSD',
      entryPrice: 1.085,
      stopLoss: 1.08,
    });

    assert.ok(prePayload);
    assert.equal(prePayload!.bep_offset_pts, DEFAULT_BROKER_PROTECTION_PRESET.bepOffsetPts);
    assert.equal(modalPayload.bep_offset_pts, DEFAULT_BROKER_PROTECTION_PRESET.bepOffsetPts);
    assert.equal(prePayload!.trail_dist_pts, DEFAULT_BROKER_PROTECTION_PRESET.trailDistPts);
    assert.equal(modalPayload.trail_dist_pts, DEFAULT_BROKER_PROTECTION_PRESET.trailDistPts);
    assert.equal(prePayload!.trail_step_pts, DEFAULT_BROKER_PROTECTION_PRESET.trailStepPts);
    assert.equal(modalPayload.trail_step_pts, DEFAULT_BROKER_PROTECTION_PRESET.trailStepPts);

    // Validasi mode R wajib punya Stop Loss sah
    const rDraft = createProtectionDraftFromPreset(DEFAULT_BROKER_PROTECTION_PRESET, { autoApply: true });
    assert.equal(validateProtectionDraft(rDraft, { entryPrice: 1.085, stopLoss: null }).valid, false);
    assert.equal(validateProtectionDraft(rDraft, { entryPrice: 1.085, stopLoss: 1.08 }).valid, true);

    const preview = previewProtectionDraft(rDraft, {
      side: 'LONG',
      entryPrice: 1.085,
      stopLoss: 1.08,
      point: 0.00001,
      digits: 5,
    });
    assert.equal(preview.bepTriggerPrice, 1.09);
    assert.ok(formatProtectionDraftSummary(rDraft).includes('BEP 1R'));
  });
});
