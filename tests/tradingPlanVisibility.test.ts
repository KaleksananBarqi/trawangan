/**
 * Pengujian hide per-plan (visibilitas plan di chart tanpa menghapus data):
 * - Toggle menyembunyikan seluruh drawing milik plan target saja
 * - Context zone tetap tunduk pada toggle global saat plan ditampilkan lagi
 * - Toggle global context zone tidak memunculkan zona milik plan tersembunyi
 * - Status hidden tercermin di record plan (persisten) dan pulih via restorePlans
 * - Proyeksi ulang (edit) plan tersembunyi tetap tersembunyi
 */
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  TradingPlanLifecycle,
  type TradingPlanHostPort,
  type TradingPlanExecutionContext,
  type PlanUndoTransaction
} from '../src/lib/services/tradingPlanLifecycle';
import { parseTradingPlan } from '../src/lib/services/planParserService';
import type { SavedTradingPlanRecord } from '../src/lib/types/market';

class InMemoryTradingPlanHost implements TradingPlanHostPort {
  public drawings: any[] = [];
  public symbol = 'BTCUSDT';
  public providerId = 'binance';
  public timeframe = '15m';
  public deltaT = 900_000;
  public latestCandleTime = 1_700_000_000_000;
  public hasActiveCanvas = true;

  public vaultRecords: SavedTradingPlanRecord[] = [];
  public createdAlertBatches: Array<{ planId: string; symbol: string; entry: number }> = [];
  public syncedPlans: any[] = [];
  public deletedAlertPlanIds: string[] = [];
  public undoTransactions: PlanUndoTransaction[] = [];
  public stateChangedCount = 0;
  public symbolSwitchHistory: string[] = [];

  private nextId = 1;

  getContext(): TradingPlanExecutionContext {
    return {
      symbol: this.symbol,
      providerId: this.providerId,
      timeframe: this.timeframe,
      deltaT: this.deltaT,
      latestCandleTime: this.latestCandleTime,
      hasActiveCanvas: this.hasActiveCanvas
    };
  }

  createCanvasDrawing(spec: any): any {
    const id = spec.id || `draw_${this.nextId++}`;
    const record = structuredClone({
      ...spec,
      id
    });
    this.drawings.push(record);
    return record;
  }

  getCanvasDrawings(): any[] {
    return this.drawings;
  }

  setCanvasDrawingVisibility(id: string, visible: boolean): void {
    const d = this.drawings.find((x) => x.id === id);
    if (d) d.visible = visible;
  }

  removeCanvasDrawings(ids: string[]): void {
    const set = new Set(ids);
    this.drawings = this.drawings.filter((d) => !set.has(d.id));
  }

  async ensureSymbolReady(targetSymbol: string): Promise<void> {
    this.symbolSwitchHistory.push(targetSymbol);
    this.symbol = targetSymbol;
  }

  recordUndoAction(tx: PlanUndoTransaction): void {
    this.undoTransactions.push(tx);
  }

  onStateChanged(): void {
    this.stateChangedCount++;
  }

  saveToVault(record: SavedTradingPlanRecord): void {
    this.vaultRecords.push(structuredClone(record));
  }

  addPlanAlerts(plan: any, symbol: string): void {
    this.createdAlertBatches.push({
      planId: plan.id,
      symbol,
      entry: plan.entry
    });
  }

  syncPlanAlertPrices(plan: any): void {
    this.syncedPlans.push(structuredClone(plan));
  }

  deleteAlertsByPlanId(planId: string): void {
    this.deletedAlertPlanIds.push(planId);
  }
}

const DUAL_ENTRY_BEARISH_MD = `
| Parameter | Nilai |
|---|---|
| Bias | Bearish (Short) |
| E1 | 2166.16 (50% Size - FVG LTF) |
| E2 | 2178.00 (50% Size - Extreme OB) |
| Blended Entry | 2172.08 |
| Stop Loss | 2190.00 |
| TP1 | 2135.42 |
| Alasan TP1 | Internal liquidity |
| TP2 | 2106.00 |
| Alasan TP2 | External liquidity |
`;

const LONG_MD = `
| Parameter | Nilai |
|---|---|
| Bias | Bullish (Long) |
| Entry | 100 |
| Stop Loss | 90 |
| TP1 | 120 |
| TP2 | 140 |
| Area Konteks | FVG 4H 95 - 98 |
`;

const SHORT_MD = `
| Parameter | Nilai |
|---|---|
| Bias | Bearish (Short) |
| Entry | 130 |
| Stop Loss | 140 |
| TP1 | 110 |
`;

describe('TradingPlanLifecycle — hide per-plan', () => {
  let host: InMemoryTradingPlanHost;
  let lifecycle: TradingPlanLifecycle;

  const drawingsOf = (planId: string) => host.drawings.filter((d) => d.metadata?.planId === planId);
  const isShown = (d: any) => d.visible !== false;

  beforeEach(() => {
    host = new InMemoryTradingPlanHost();
    lifecycle = new TradingPlanLifecycle(host);
    lifecycle.projectPlan(parseTradingPlan(LONG_MD), { planId: 'p_long', autoCreateAlerts: false });
    lifecycle.projectPlan(parseTradingPlan(SHORT_MD), {
      planId: 'p_short',
      autoCreateAlerts: false,
      replaceExistingOnSymbol: false
    });
  });

  it('menyembunyikan seluruh drawing milik plan target saja', () => {
    assert.ok(drawingsOf('p_long').length > 0);
    assert.ok(drawingsOf('p_short').length > 0);

    const visible = lifecycle.togglePlanVisibility('p_short');
    assert.equal(visible, false);
    assert.equal(lifecycle.isPlanVisible('p_short'), false);
    assert.ok(drawingsOf('p_short').every((d) => !isShown(d)));
    assert.ok(drawingsOf('p_long').every(isShown));
    assert.equal(lifecycle.getActivePlans().length, 2, 'Plan tersembunyi tidak boleh terhapus');
  });

  it('mencerminkan status hidden ke record plan dengan referensi objek baru', () => {
    const before = lifecycle.getActivePlans().find((p) => p.id === 'p_short');
    lifecycle.setPlanVisible('p_short', false);
    const after = lifecycle.getActivePlans().find((p) => p.id === 'p_short');
    assert.equal(after?.hidden, true);
    assert.notEqual(before, after, 'Record baru diperlukan agar cache UI ter-invalidasi');

    lifecycle.setPlanVisible('p_short', true);
    const restored = lifecycle.getActivePlans().find((p) => p.id === 'p_short');
    assert.equal(restored?.hidden, undefined);
  });

  it('menghormati toggle global context zone saat plan ditampilkan kembali', () => {
    const zones = () => drawingsOf('p_long').filter((d) => d.metadata?.role === 'context_zone');
    assert.ok(zones().length > 0, 'Fixture harus punya context zone');

    lifecycle.setContextZonesVisible(false);
    lifecycle.setPlanVisible('p_long', false);
    lifecycle.setPlanVisible('p_long', true);

    assert.ok(zones().every((d) => !isShown(d)), 'Zona tetap tersembunyi karena toggle global mati');
    assert.ok(
      drawingsOf('p_long').filter((d) => d.metadata?.role !== 'context_zone').every(isShown)
    );
  });

  it('toggle global context zone tidak memunculkan zona milik plan tersembunyi', () => {
    lifecycle.setPlanVisible('p_long', false);
    lifecycle.setContextZonesVisible(false);
    lifecycle.setContextZonesVisible(true);
    assert.ok(drawingsOf('p_long').every((d) => !isShown(d)));
  });

  it('proyeksi ulang plan tersembunyi (edit) tetap tersembunyi', () => {
    lifecycle.setPlanVisible('p_long', false);
    lifecycle.updatePlan('p_long', parseTradingPlan(LONG_MD.replace('| TP2 | 140 |', '| TP2 | 150 |')), {
      autoCreateAlerts: false
    } as any);
    assert.ok(drawingsOf('p_long').length > 0);
    assert.ok(drawingsOf('p_long').every((d) => !isShown(d)));
    assert.equal(lifecycle.getActivePlans().find((p) => p.id === 'p_long')?.hidden, true);
  });

  it('memulihkan status hidden dari workspace via restorePlans', () => {
    lifecycle.setPlanVisible('p_short', false);
    const saved = structuredClone(lifecycle.getAllActivePlans());

    const host2 = new InMemoryTradingPlanHost();
    const lc2 = new TradingPlanLifecycle(host2);
    lc2.restorePlans(saved);

    assert.equal(lc2.isPlanVisible('p_short'), false);
    assert.equal(lc2.isPlanVisible('p_long'), true);
    const shortDrawings = host2.drawings.filter((d) => d.metadata?.planId === 'p_short');
    assert.ok(shortDrawings.length > 0);
    assert.ok(shortDrawings.every((d) => d.visible === false));
  });

  it('menghapus plan ikut membersihkan status hidden', () => {
    lifecycle.setPlanVisible('p_short', false);
    lifecycle.removePlan('p_short');
    assert.equal(lifecycle.isPlanVisible('p_short'), true);
  });

  it('reconcileCanvasMutation tidak menghapus plan tersembunyi sebagai orphan', () => {
    lifecycle.setPlanVisible('p_short', false);
    lifecycle.reconcileCanvasMutation(host.drawings);
    assert.equal(lifecycle.getActivePlans().length, 2);
    assert.equal(lifecycle.isPlanVisible('p_short'), false);
    assert.ok(drawingsOf('p_short').every((d) => !isShown(d)));
  });

  it('hydrateFromEnvelope memulihkan hiddenPlanIds dan menjaga status hidden', () => {
    lifecycle.setPlanVisible('p_short', false);
    assert.deepEqual(lifecycle.getHiddenPlanIds(), ['p_short']);

    const saved = structuredClone(lifecycle.getAllActivePlans());
    const host2 = new InMemoryTradingPlanHost();
    host2.drawings = structuredClone(host.drawings);
    const lc2 = new TradingPlanLifecycle(host2);
    lc2.hydrateFromEnvelope({
      activePlans: saved,
      planDrawingIds: [
        ['p_long', drawingsOf('p_long').map((d) => d.id)],
        ['p_short', drawingsOf('p_short').map((d) => d.id)]
      ]
    });

    assert.equal(lc2.isPlanVisible('p_short'), false);
    lc2.setPlanVisible('p_long', false);
    assert.equal(lc2.getActivePlans().find((p) => p.id === 'p_short')?.hidden, true);

    lc2.restoreHiddenPlanIds([]);
    assert.equal(lc2.isPlanVisible('p_short'), true);
    assert.equal(lc2.isPlanVisible('p_long'), true);
  });
});
