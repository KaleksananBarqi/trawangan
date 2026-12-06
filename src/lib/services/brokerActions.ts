/**
 * Modul BrokerActions: Satu Pintu Aksi Eksekusi, Aturan Volume, & Quick BEP Opt-in Execution Bridge
 *
 * Mengonsolidasikan seluruh mutasi broker dari 5 komponen UI (OrderExecutionTab, BottomTradingDrawer,
 * ChartTradingOverlay, FloatingQuickTradeBar, dan BrokerProtectionModal) agar:
 * 1. Kalkulasi harga Quick BEP dan resolusi volume full/partial close seragam di semua permukaan.
 * 2. Penguncian mutasi bersamaan, pemanggilan refreshAccount(false), pencatatan log,
 *    dan lokalisasi error dijalankan secara konsisten di satu tempat.
 */

import type { BrokerId } from '../types/market';
import {
  cancelBrokerPartialTpSl,
  cancelManualBrokerOrder,
  clearMt5PositionProtection,
  closeAllBrokerPositions,
  closeManualBrokerPosition,
  localizeBrokerBridgeError,
  modifyBrokerPartialTpSlPrice,
  modifyManualBrokerPosition,
  modifyPendingBrokerOrder,
  placeManualBrokerOrder,
  setMt5PositionProtection,
  upsertBrokerPartialTpSl,
  type BrokerPositionItem,
  type BrokerProtectionRule,
  type CancelPartialTpSlInput,
  type CloseAllResult,
  type ManualOrderRequest,
  type ManualOrderResponse,
  type ModifyPendingOrderInput,
  type ModifyPartialTpSlPriceInput,
  type Mt5MarketWatchSymbol,
  type SetMt5ProtectionInput,
  type UpsertPartialTpSlInput,
} from './brokerBridgeService';
import { brokerSessionStore, type BrokerSessionState } from './brokerSessionStore';
import type { ProtectionDraftState } from './protectionDraft';
import { toMt5PreSetupPayload } from './protectionDraft';

export type BrokerActionLogLevel = 'info' | 'success' | 'warn';
export type BrokerActionLogFn = (msg: string, level?: BrokerActionLogLevel) => void;

export interface BrokerActionResult<T = unknown> {
  ok: boolean;
  message: string;
  data?: T;
  warning?: string;
}

export interface BrokerActionsDeps {
  placeManualBrokerOrderFn?: typeof placeManualBrokerOrder;
  closeManualBrokerPositionFn?: typeof closeManualBrokerPosition;
  closeAllBrokerPositionsFn?: typeof closeAllBrokerPositions;
  modifyManualBrokerPositionFn?: typeof modifyManualBrokerPosition;
  modifyPendingBrokerOrderFn?: typeof modifyPendingBrokerOrder;
  cancelManualBrokerOrderFn?: typeof cancelManualBrokerOrder;
  setMt5PositionProtectionFn?: typeof setMt5PositionProtection;
  clearMt5PositionProtectionFn?: typeof clearMt5PositionProtection;
  upsertBrokerPartialTpSlFn?: typeof upsertBrokerPartialTpSl;
  modifyBrokerPartialTpSlPriceFn?: typeof modifyBrokerPartialTpSlPrice;
  cancelBrokerPartialTpSlFn?: typeof cancelBrokerPartialTpSl;
  localizeErrorFn?: (err: unknown) => string;
  getStateFn?: () => Pick<
    BrokerSessionState,
    'selectedBroker' | 'protections' | 'symbolSpecs' | 'defaultProtection'
  >;
  refreshAccountFn?: (force?: boolean) => Promise<void>;
}

/**
 * Menghitung harga Stop Loss Quick Break-Even secara deterministik berdasarkan entry, offset poin EA, dan spesifikasi simbol.
 */
export function resolveQuickBepPrice(
  pos: BrokerPositionItem,
  protection?: BrokerProtectionRule,
  symSpec?: Mt5MarketWatchSymbol
): number {
  const offsetPts = protection?.bep_offset_pts ?? 0;
  const point = symSpec?.point ?? 0;
  if (offsetPts > 0 && point > 0) {
    const raw =
      pos.side === 'LONG'
        ? pos.entry_price + offsetPts * point
        : pos.entry_price - offsetPts * point;
    const digits = symSpec?.digits ?? 5;
    return Number(raw.toFixed(digits));
  }
  return pos.entry_price;
}

/**
 * Membulatkan ukuran penutupan parsial agar menghormati volume_step dan volume_min bila tersedia.
 */
export function roundPartialCloseVolume(
  size: number,
  pct: number,
  symSpec?: Mt5MarketWatchSymbol
): number {
  const raw = (size * pct) / 100;
  const step = symSpec?.volume_step && symSpec.volume_step > 0 ? symSpec.volume_step : 0.0001;
  const minVol = symSpec?.volume_min && symSpec.volume_min > 0 ? symSpec.volume_min : step;
  // Normalisasi hasil bagi terlebih dahulu untuk menghindari drift biner IEEE-754 (mis. 0.16665 / 0.0001 = 1666.4999...)
  const snapped = Math.round(Number((raw / step).toFixed(6))) * step;
  const precision = Math.min(8, Math.max(0, String(step).split('.')[1]?.length ?? 4));
  return Number(Math.max(minVol, snapped).toFixed(precision));
}

/**
 * Menentukan volume kirim penutupan posisi secara seragam:
 * - Penutupan penuh di MT5 mengembalikan `undefined` (EA menutup 100% tiket secara penuh tanpa drift pembulatan)
 * - Penutupan penuh di broker lain mengembalikan `pos.size` eksplisit
 * - Penutupan sebagian membulatkan fraksi dengan `roundPartialCloseVolume`
 */
export function resolveClosePositionVolume(
  brokerId: BrokerId,
  pos: BrokerPositionItem,
  pct: number,
  symSpec?: Mt5MarketWatchSymbol,
  explicitVolume?: number
): number | undefined {
  if (explicitVolume !== undefined) {
    const isFullExplicit =
      !Number.isFinite(explicitVolume) ||
      explicitVolume <= 0 ||
      explicitVolume >= pos.size - 1e-8;
    if (isFullExplicit) {
      return brokerId === 'mt5' ? undefined : pos.size;
    }
    return explicitVolume;
  }

  if (pct >= 100) {
    return brokerId === 'mt5' ? undefined : pos.size;
  }
  return roundPartialCloseVolume(pos.size, pct, symSpec);
}

export class BrokerActions {
  private readonly deps: BrokerActionsDeps;
  private mutatingCount = 0;
  private listeners = new Set<(isMutating: boolean) => void>();

  constructor(deps: BrokerActionsDeps = {}) {
    this.deps = deps;
  }

  public getIsMutating(): boolean {
    return this.mutatingCount > 0;
  }

  public subscribe(listener: (isMutating: boolean) => void): () => void {
    this.listeners.add(listener);
    listener(this.getIsMutating());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    const active = this.getIsMutating();
    this.listeners.forEach((fn) => fn(active));
  }

  private getSessionState() {
    return this.deps.getStateFn ? this.deps.getStateFn() : brokerSessionStore.getSnapshot();
  }

  private async refreshAccount(force = false): Promise<void> {
    if (this.deps.refreshAccountFn) {
      await this.deps.refreshAccountFn(force);
      return;
    }
    await brokerSessionStore.refreshAccount(force);
  }

  private localizeError(err: unknown): string {
    return this.deps.localizeErrorFn ? this.deps.localizeErrorFn(err) : localizeBrokerBridgeError(err);
  }

  private async runMutation<T>(options: {
    errorPrefix: string;
    logLevel?: BrokerActionLogLevel;
    onLog?: BrokerActionLogFn;
    execute: () => Promise<{
      data: T;
      message: string;
      ok?: boolean;
      warning?: string;
      logLevel?: BrokerActionLogLevel;
    }>;
  }): Promise<BrokerActionResult<T>> {
    if (this.mutatingCount > 0) {
      return {
        ok: false,
        message: 'Aksi broker lain sedang diproses. Tunggu sebentar.',
      };
    }

    this.mutatingCount++;
    this.notify();
    try {
      const outcome = await options.execute();
      if (outcome.warning) {
        options.onLog?.(outcome.warning, 'warn');
      }
      options.onLog?.(outcome.message, outcome.logLevel ?? options.logLevel ?? 'success');
      await this.refreshAccount(false);
      return {
        ok: outcome.ok ?? true,
        message: outcome.message,
        data: outcome.data,
        ...(outcome.warning ? { warning: outcome.warning } : {}),
      };
    } catch (err) {
      const msg = this.localizeError(err);
      options.onLog?.(`${options.errorPrefix}: ${msg}`, 'warn');
      return {
        ok: false,
        message: msg,
      };
    } finally {
      this.mutatingCount--;
      this.notify();
    }
  }

  public async placeOrder(
    req: ManualOrderRequest,
    options?: {
      preSetupDraft?: ProtectionDraftState;
      entryPriceForProtection?: number | null;
      onLog?: BrokerActionLogFn;
    }
  ): Promise<BrokerActionResult<ManualOrderResponse>> {
    const placeFn = this.deps.placeManualBrokerOrderFn ?? placeManualBrokerOrder;
    const setProtFn = this.deps.setMt5PositionProtectionFn ?? setMt5PositionProtection;

    return this.runMutation({
      errorPrefix: 'Order gagal',
      onLog: options?.onLog,
      execute: async () => {
        const resp = await placeFn(req);
        let warning: string | undefined;

        if (req.broker_id === 'mt5' && resp.order_id && options?.preSetupDraft) {
          const state = this.getSessionState();
          const protPayload = toMt5PreSetupPayload(options.preSetupDraft, {
            ticket: resp.order_id,
            symbol: req.symbol,
            entryPrice: options.entryPriceForProtection ?? req.price ?? null,
            stopLoss: req.stop_loss ?? null,
            fallbackPreset: state.defaultProtection,
          });
          if (protPayload) {
            try {
              await setProtFn(protPayload);
            } catch (protErr) {
              warning = `Order masuk, tapi Pre-Setup proteksi EA gagal dipasang: ${this.localizeError(protErr)}`;
            }
          }
        }

        return { data: resp, message: resp.message, warning };
      },
    });
  }

  public async closePosition(
    pos: BrokerPositionItem,
    pct = 100,
    options?: {
      brokerId?: BrokerId;
      explicitVolume?: number;
      onLog?: BrokerActionLogFn;
    }
  ): Promise<BrokerActionResult<ManualOrderResponse>> {
    const closeFn = this.deps.closeManualBrokerPositionFn ?? closeManualBrokerPosition;
    const state = this.getSessionState();
    const brokerId = options?.brokerId ?? state.selectedBroker;
    const symSpec = state.symbolSpecs[pos.symbol];
    const targetVolume = resolveClosePositionVolume(
      brokerId,
      pos,
      pct,
      symSpec,
      options?.explicitVolume
    );

    return this.runMutation({
      errorPrefix: 'Close posisi gagal',
      onLog: options?.onLog,
      execute: async () => {
        const resp = await closeFn(brokerId, pos.symbol, pos.id, pos.side, targetVolume);
        return { data: resp, message: resp.message };
      },
    });
  }

  public async closeAllPositions(options?: {
    brokerId?: BrokerId;
    onLog?: BrokerActionLogFn;
  }): Promise<BrokerActionResult<CloseAllResult>> {
    const closeAllFn = this.deps.closeAllBrokerPositionsFn ?? closeAllBrokerPositions;
    const brokerId = options?.brokerId ?? this.getSessionState().selectedBroker;

    return this.runMutation({
      errorPrefix: 'Close All gagal',
      onLog: options?.onLog,
      execute: async () => {
        const resp = await closeAllFn(brokerId);
        const levelOk = resp.failed === 0 && resp.success;
        return {
          data: resp,
          message: resp.message,
          ok: levelOk,
          logLevel: resp.failed > 0 ? 'warn' : 'success',
        };
      },
    });
  }

  public async quickBep(
    pos: BrokerPositionItem,
    options?: { brokerId?: BrokerId; onLog?: BrokerActionLogFn }
  ): Promise<BrokerActionResult<ManualOrderResponse>> {
    const state = this.getSessionState();
    const prot = state.protections.find((r) => r.ticket === pos.id);
    const symSpec = state.symbolSpecs[pos.symbol];
    const bepPrice = resolveQuickBepPrice(pos, prot, symSpec);
    return this.modifyPositionSlTp(pos, bepPrice, pos.take_profit ?? 0, {
      brokerId: options?.brokerId,
      errorPrefix: 'Quick BEP gagal',
      onLog: options?.onLog,
    });
  }

  public async modifyPositionSlTp(
    pos: BrokerPositionItem,
    stopLoss?: number,
    takeProfit?: number,
    options?: { brokerId?: BrokerId; errorPrefix?: string; onLog?: BrokerActionLogFn }
  ): Promise<BrokerActionResult<ManualOrderResponse>> {
    const modifyFn = this.deps.modifyManualBrokerPositionFn ?? modifyManualBrokerPosition;
    const brokerId = options?.brokerId ?? this.getSessionState().selectedBroker;
    const sl = stopLoss !== undefined ? stopLoss : (pos.stop_loss ?? 0);
    const tp = takeProfit !== undefined ? takeProfit : (pos.take_profit ?? 0);

    return this.runMutation({
      errorPrefix: options?.errorPrefix ?? 'Modify SL/TP gagal',
      onLog: options?.onLog,
      execute: async () => {
        const resp = await modifyFn(brokerId, pos.symbol, pos.id, sl, tp);
        return { data: resp, message: resp.message };
      },
    });
  }

  public async modifyPendingOrder(
    input: ModifyPendingOrderInput,
    options?: { onLog?: BrokerActionLogFn }
  ): Promise<BrokerActionResult<ManualOrderResponse>> {
    const modifyOrderFn = this.deps.modifyPendingBrokerOrderFn ?? modifyPendingBrokerOrder;
    return this.runMutation({
      errorPrefix: 'Gagal ubah pending order',
      onLog: options?.onLog,
      execute: async () => {
        const resp = await modifyOrderFn(input);
        return { data: resp, message: resp.message };
      },
    });
  }

  public async cancelOrder(
    symbol: string,
    orderId: string,
    options?: { brokerId?: BrokerId; onLog?: BrokerActionLogFn }
  ): Promise<BrokerActionResult<string>> {
    const cancelFn = this.deps.cancelManualBrokerOrderFn ?? cancelManualBrokerOrder;
    const brokerId = options?.brokerId ?? this.getSessionState().selectedBroker;

    return this.runMutation({
      errorPrefix: 'Gagal batalkan order',
      logLevel: 'info',
      onLog: options?.onLog,
      execute: async () => {
        const msg = await cancelFn(brokerId, symbol, orderId);
        return { data: msg, message: msg };
      },
    });
  }

  public async upsertProtection(
    input: SetMt5ProtectionInput,
    options?: { onLog?: BrokerActionLogFn }
  ): Promise<BrokerActionResult<ManualOrderResponse>> {
    const setProtFn = this.deps.setMt5PositionProtectionFn ?? setMt5PositionProtection;
    return this.runMutation({
      errorPrefix: 'Gagal menyimpan proteksi EA',
      onLog: options?.onLog,
      execute: async () => {
        const resp = await setProtFn(input);
        return { data: resp, message: resp.message };
      },
    });
  }

  public async clearProtection(
    ticket: string,
    options?: { onLog?: BrokerActionLogFn }
  ): Promise<BrokerActionResult<ManualOrderResponse>> {
    const clearProtFn = this.deps.clearMt5PositionProtectionFn ?? clearMt5PositionProtection;
    return this.runMutation({
      errorPrefix: 'Gagal menghapus proteksi EA',
      logLevel: 'info',
      onLog: options?.onLog,
      execute: async () => {
        const resp = await clearProtFn(ticket);
        return { data: resp, message: resp.message };
      },
    });
  }

  public async upsertPartialTpSl(
    input: UpsertPartialTpSlInput,
    options?: { onLog?: BrokerActionLogFn }
  ): Promise<BrokerActionResult<ManualOrderResponse>> {
    const upsertFn = this.deps.upsertBrokerPartialTpSlFn ?? upsertBrokerPartialTpSl;
    return this.runMutation({
      errorPrefix: `Gagal simpan Partial ${input.kind}`,
      onLog: options?.onLog,
      execute: async () => {
        const resp = await upsertFn(input);
        return { data: resp, message: resp.message };
      },
    });
  }

  public async modifyPartialTpSlPrice(
    input: ModifyPartialTpSlPriceInput,
    options?: { onLog?: BrokerActionLogFn }
  ): Promise<BrokerActionResult<ManualOrderResponse>> {
    const modifyFn = this.deps.modifyBrokerPartialTpSlPriceFn ?? modifyBrokerPartialTpSlPrice;
    return this.runMutation({
      errorPrefix: `Gagal geser Partial ${input.kind}`,
      onLog: options?.onLog,
      execute: async () => {
        const resp = await modifyFn(input);
        return { data: resp, message: resp.message };
      },
    });
  }

  public async cancelPartialTpSl(
    input: CancelPartialTpSlInput,
    options?: { onLog?: BrokerActionLogFn }
  ): Promise<BrokerActionResult<ManualOrderResponse>> {
    const cancelFn = this.deps.cancelBrokerPartialTpSlFn ?? cancelBrokerPartialTpSl;
    return this.runMutation({
      errorPrefix: 'Gagal hapus level Partial',
      logLevel: 'info',
      onLog: options?.onLog,
      execute: async () => {
        const resp = await cancelFn(input);
        return { data: resp, message: resp.message };
      },
    });
  }
}

export const brokerActions = new BrokerActions();
