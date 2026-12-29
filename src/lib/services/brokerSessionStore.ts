/**
 * BrokerSessionStore — Single Source of Truth Reaktif untuk Eksekusi Broker (ADR-0031 v2)
 *
 * Menyatukan polling saldo/posisi/order/proteksi/spesifikasi kontrak agar
 * ChartTradingOverlay, FloatingQuickTradeBar, OrderExecutionTab, dan BottomTradingDrawer
 * selalu sinkron tanpa request ganda, serta mendeteksi event eksekusi untuk toast & audio.
 */

import type { BrokerDefaultProtectionPreset, BrokerId } from '../types/market';
import { DEFAULT_BROKER_PROTECTION_PRESET, resolveBrokerDefaultProtection } from '../constants/defaults';
import {
  listBrokerConfigs,
  getBrokerAccountState,
  getMt5Symbols,
  getMt5Protections,
  getBrokerPartialTpSl,
  getBrokerTradeHistory,
  localizeBrokerBridgeError,
  type BrokerAccountSummary,
  type BrokerConfigPublic,
  type BrokerOpenOrderItem,
  type BrokerPartialTpSlItem,
  type BrokerPositionItem,
  type BrokerProtectionRule,
  type BrokerTradeHistoryItem,
  type Mt5MarketWatchSymbol,
} from './brokerBridgeService';
import { playExecutionSound, type ExecutionSoundKind } from './brokerExecutionFeedback';
import { stripMt5Prefix } from './instrumentIdentity';
import {
  resolveMt5MarketStatus,
  type ResolvedMt5MarketStatus,
} from './mt5MarketStatus';
import { diagnosticLogger } from './diagnosticLogService';

export interface DraftOrderPreview {
  brokerId: BrokerId;
  symbol: string;
  side: 'BUY' | 'SELL';
  orderType: 'MARKET' | 'LIMIT' | 'STOP';
  entryPrice: number;
  stopLoss?: number;
  takeProfit?: number;
  quantity: number;
  riskUsd?: number | null;
  rrMultiple?: number | null;
  protectionPreview?: {
    bepTriggerPrice?: number | null;
    trailActPrice?: number | null;
    summaryLabel?: string;
  } | null;
}

export interface DraftOrderPatch {
  entryPrice?: number;
  stopLoss?: number;
  takeProfit?: number;
}

export interface BrokerExecutionFeedbackEvent {
  id: string;
  kind: ExecutionSoundKind;
  message: string;
  timestamp: number;
}

export interface ActiveProtectionPreview {
  ticket: string;
  symbol: string;
  bepTriggerPrice?: number | null;
  trailActPrice?: number | null;
}

/** Menormalkan angka opsional positif (> 0 & finite), selain itu mengembalikan `undefined`. */
function normalizeOptionalPositiveNumber(val?: number | null): number | undefined {
  return typeof val === 'number' && Number.isFinite(val) && val > 0 ? val : undefined;
}

/** Menormalkan angka nullable agar `NaN`/`Infinity`/`undefined` menjadi `null`. */
function normalizeNullableFiniteNumber(val?: number | null): number | null {
  return typeof val === 'number' && Number.isFinite(val) ? val : null;
}

/** Membandingkan dua angka nullable dengan toleransi floating-point. */
function isSameApproxNumber(
  a: number | null | undefined,
  b: number | null | undefined,
  eps = 1e-8
): boolean {
  const normA = typeof a === 'number' && Number.isFinite(a) ? a : null;
  const normB = typeof b === 'number' && Number.isFinite(b) ? b : null;
  if (normA === null || normB === null) return normA === normB;
  return Math.abs(normA - normB) < eps;
}

/** Memastikan pratinjau proteksi aktif identik sehingga tidak memicu notify() berulang. */
function isSameActiveProtectionPreview(
  a: ActiveProtectionPreview | null,
  b: ActiveProtectionPreview | null
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.ticket === b.ticket &&
    a.symbol === b.symbol &&
    isSameApproxNumber(a.bepTriggerPrice, b.bepTriggerPrice) &&
    isSameApproxNumber(a.trailActPrice, b.trailActPrice)
  );
}

/** Memastikan draft preview order identik pada seluruh field sebelum memicu subscriber. */
function isSameDraftOrderPreview(
  a: DraftOrderPreview | null,
  b: DraftOrderPreview | null
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const protA = a.protectionPreview ?? null;
  const protB = b.protectionPreview ?? null;
  const sameProt =
    protA === protB ||
    (protA !== null &&
      protB !== null &&
      isSameApproxNumber(protA.bepTriggerPrice, protB.bepTriggerPrice) &&
      isSameApproxNumber(protA.trailActPrice, protB.trailActPrice) &&
      (protA.summaryLabel ?? '') === (protB.summaryLabel ?? ''));
  return (
    a.brokerId === b.brokerId &&
    a.symbol === b.symbol &&
    a.side === b.side &&
    a.orderType === b.orderType &&
    isSameApproxNumber(a.entryPrice, b.entryPrice) &&
    isSameApproxNumber(a.stopLoss, b.stopLoss) &&
    isSameApproxNumber(a.takeProfit, b.takeProfit) &&
    isSameApproxNumber(a.quantity, b.quantity) &&
    isSameApproxNumber(a.riskUsd, b.riskUsd) &&
    isSameApproxNumber(a.rrMultiple, b.rrMultiple) &&
    sameProt
  );
}

export interface BrokerSessionState {
  verifiedBrokers: BrokerConfigPublic[];
  selectedBroker: BrokerId;
  summary: BrokerAccountSummary | null;
  positions: BrokerPositionItem[];
  openOrders: BrokerOpenOrderItem[];
  protections: BrokerProtectionRule[];
  partialTpSl: BrokerPartialTpSlItem[];
  symbolSpecs: Record<string, Mt5MarketWatchSymbol>;
  tradeHistory: BrokerTradeHistoryItem[];
  historyDays: 1 | 7 | 30;
  isLoadingState: boolean;
  isLoadingHistory: boolean;
  stateError: string | null;
  draftPreview: DraftOrderPreview | null;
  activeProtectionPreview: ActiveProtectionPreview | null;
  autoApplyProtection: boolean;
  defaultProtection: BrokerDefaultProtectionPreset;
  lastExecutionEvent: BrokerExecutionFeedbackEvent | null;
}

export interface BrokerPollingPolicy {
  visibleIntervalMs: number;
  hiddenIntervalMs: number | null;
  maxErrorBackoffMs: number;
}

const DEFAULT_POLLING_POLICY: BrokerPollingPolicy = {
  visibleIntervalMs: 1_500,
  hiddenIntervalMs: 10_000,
  maxErrorBackoffMs: 15_000,
};

function isDocumentHidden(): boolean {
  return (
    typeof document !== 'undefined' &&
    (document.visibilityState === 'hidden' || Boolean(document.hidden))
  );
}

/** Perbandingan dangkal dua record datar tanpa alokasi string atau clone. */
function isShallowEqualRecord(
  a: Record<string, unknown> | null | undefined,
  b: Record<string, unknown> | null | undefined
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (let i = 0; i < keysA.length; i += 1) {
    const k = keysA[i];
    if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
    const va = a[k];
    const vb = b[k];
    if (typeof va === 'number' && typeof vb === 'number') {
      if (Number.isNaN(va) && Number.isNaN(vb)) continue;
      if (va !== vb) return false;
      continue;
    }
    if (!Object.is(va, vb)) return false;
  }
  return true;
}

function isShallowEqualArray<T extends object>(a: T[], b: T[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (!isShallowEqualRecord(a[i] as Record<string, unknown>, b[i] as Record<string, unknown>)) {
      return false;
    }
  }
  return true;
}

function isShallowEqualSymbolSpecs(
  a: Record<string, Mt5MarketWatchSymbol>,
  b: Record<string, Mt5MarketWatchSymbol>
): boolean {
  if (a === b) return true;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (let i = 0; i < keysA.length; i += 1) {
    const k = keysA[i];
    if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
    if (
      !isShallowEqualRecord(
        a[k] as unknown as Record<string, unknown>,
        b[k] as unknown as Record<string, unknown>
      )
    ) {
      return false;
    }
  }
  return true;
}

interface AccountSnapshotSlice {
  summary: BrokerAccountSummary | null;
  positions: BrokerPositionItem[];
  openOrders: BrokerOpenOrderItem[];
  protections: BrokerProtectionRule[];
  partialTpSl: BrokerPartialTpSlItem[];
  symbolSpecs: Record<string, Mt5MarketWatchSymbol>;
  stateError: string | null;
  selectedBroker: BrokerId;
  verifiedBrokers: BrokerConfigPublic[];
}

function hasAccountSnapshotChanged(
  prev: AccountSnapshotSlice,
  next: AccountSnapshotSlice
): boolean {
  return (
    prev.stateError !== next.stateError ||
    prev.selectedBroker !== next.selectedBroker ||
    !isShallowEqualArray(prev.verifiedBrokers, next.verifiedBrokers) ||
    !isShallowEqualRecord(
      prev.summary as unknown as Record<string, unknown> | null,
      next.summary as unknown as Record<string, unknown> | null
    ) ||
    !isShallowEqualArray(prev.positions, next.positions) ||
    !isShallowEqualArray(prev.openOrders, next.openOrders) ||
    !isShallowEqualArray(prev.protections, next.protections) ||
    !isShallowEqualArray(prev.partialTpSl, next.partialTpSl) ||
    !isShallowEqualSymbolSpecs(prev.symbolSpecs, next.symbolSpecs)
  );
}

export interface BrokerSessionDeps {
  listBrokerConfigsFn?: typeof listBrokerConfigs;
  getBrokerAccountStateFn?: typeof getBrokerAccountState;
  getMt5SymbolsFn?: typeof getMt5Symbols;
  getMt5ProtectionsFn?: typeof getMt5Protections;
  getBrokerPartialTpSlFn?: typeof getBrokerPartialTpSl;
  getBrokerTradeHistoryFn?: typeof getBrokerTradeHistory;
  playSoundFn?: (kind: ExecutionSoundKind, enabled?: boolean) => void;
}

/**
 * Membandingkan snapshot posisi/order/proteksi untuk mendeteksi event filled, close, atau Auto-BEP/Partial.
 */
export function diffBrokerExecutionEvents(params: {
  prevPositions: BrokerPositionItem[];
  nextPositions: BrokerPositionItem[];
  prevOrders: BrokerOpenOrderItem[];
  nextOrders: BrokerOpenOrderItem[];
  prevProtections: BrokerProtectionRule[];
  nextProtections: BrokerProtectionRule[];
}): Array<{ kind: ExecutionSoundKind; message: string }> {
  const events: Array<{ kind: ExecutionSoundKind; message: string }> = [];
  const prevPosIds = new Set(params.prevPositions.map((p) => p.id));
  const nextPosIds = new Set(params.nextPositions.map((p) => p.id));
  const nextOrderIds = new Set(params.nextOrders.map((o) => o.order_id));

  for (const p of params.nextPositions) {
    if (!prevPosIds.has(p.id)) {
      events.push({
        kind: 'filled',
        message: `Posisi ${p.side} ${p.size} ${p.symbol} terbuka @ ${p.entry_price}`,
      });
    }
  }

  for (const prevP of params.prevPositions) {
    if (!nextPosIds.has(prevP.id)) {
      const profit = prevP.unrealized_pnl >= 0;
      const sign = profit ? '+' : '-';
      events.push({
        kind: profit ? 'profit' : 'loss',
        message: `Posisi ${prevP.side} ${prevP.symbol} tertutup (${sign}$${Math.abs(prevP.unrealized_pnl).toFixed(2)})`,
      });
    }
  }

  // Jika pending order hilang namun tidak memunculkan posisi baru yang sama, catat order terisi/berubah
  for (const prevO of params.prevOrders) {
    if (!nextOrderIds.has(prevO.order_id)) {
      const hasNewMatch = params.nextPositions.some(
        (p) => !prevPosIds.has(p.id) && p.symbol === prevO.symbol
      );
      if (!hasNewMatch && events.length === 0) {
        events.push({
          kind: 'filled',
          message: `Pending order ${prevO.side} ${prevO.symbol} #${prevO.order_id} selesai/dibatalkan`,
        });
      }
    }
  }

  const prevProtMap = new Map(params.prevProtections.map((r) => [r.ticket, r]));
  for (const nextR of params.nextProtections) {
    const prevR = prevProtMap.get(nextR.ticket);
    if (prevR) {
      if (prevR.is_pending_armed && !nextR.is_pending_armed) {
        events.push({
          kind: 'protection',
          message: `Pending #${nextR.ticket} (${nextR.symbol}) kejemput: Pre-Setup BEP/Trailing aktif!`,
        });
      }
      if (!prevR.bep_done && nextR.bep_done) {
        events.push({
          kind: 'protection',
          message: `Auto-BEP aktif untuk #${nextR.ticket} (${nextR.symbol})`,
        });
      }
      if (!prevR.partial_done && nextR.partial_done) {
        events.push({
          kind: 'protection',
          message: `Auto Partial TP ${nextR.partial_pct}% tereksekusi pada #${nextR.ticket} (${nextR.symbol})`,
        });
      }
    }
  }

  return events;
}

export class BrokerSessionStore {
  private state: BrokerSessionState = {
    verifiedBrokers: [],
    selectedBroker: 'binance',
    summary: null,
    positions: [],
    openOrders: [],
    protections: [],
    partialTpSl: [],
    symbolSpecs: {},
    tradeHistory: [],
    historyDays: 7,
    isLoadingState: false,
    isLoadingHistory: false,
    stateError: null,
    draftPreview: null,
    activeProtectionPreview: null,
    autoApplyProtection: false,
    defaultProtection: { ...DEFAULT_BROKER_PROTECTION_PRESET },
    lastExecutionEvent: null,
  };

  private listeners = new Set<(snap: BrokerSessionState) => void>();
  private eventListeners = new Set<(ev: BrokerExecutionFeedbackEvent) => void>();
  private draftDragListeners = new Set<(patch: DraftOrderPatch) => void>();
  private deps: Required<BrokerSessionDeps>;
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private refCount = 0;
  private refreshInFlight = false;
  private hasInitializedDiff = false;
  private configsLoaded = false;
  private configsVersion = 0;
  private configsLoadPromise: Promise<BrokerConfigPublic[]> | null = null;
  private consecutiveErrors = 0;
  private pollingPolicy: BrokerPollingPolicy = { ...DEFAULT_POLLING_POLICY };
  private visibilityListenerAttached = false;
  private lastKnownHidden = false;
  private audioEnabled = true;
  private bridgeActive = false;
  private lastSpecFetchMs = 0;

  private readonly handleVisibilityChange = () => {
    const hidden = isDocumentHidden();
    const wasHidden = this.lastKnownHidden;
    this.lastKnownHidden = hidden;

    if (!this.bridgeActive || this.refCount <= 0) return;

    if (hidden) {
      // Jadwalkan ulang dengan jeda hidden (atau pause penuh bila null)
      this.stopPollingTimer();
      this.scheduleNextPoll();
      return;
    }

    if (wasHidden && !hidden) {
      // Transisi hidden -> visible: batalkan timer panjang & segarkan seketika 1x
      this.stopPollingTimer();
      if (this.state.verifiedBrokers.length > 0 || !this.configsLoaded) {
        void this.refreshAccount(true);
      }
    }
  };

  constructor(deps: BrokerSessionDeps = {}) {
    this.deps = {
      listBrokerConfigsFn: deps.listBrokerConfigsFn ?? listBrokerConfigs,
      getBrokerAccountStateFn: deps.getBrokerAccountStateFn ?? getBrokerAccountState,
      getMt5SymbolsFn: deps.getMt5SymbolsFn ?? getMt5Symbols,
      getMt5ProtectionsFn: deps.getMt5ProtectionsFn ?? getMt5Protections,
      getBrokerPartialTpSlFn: deps.getBrokerPartialTpSlFn ?? getBrokerPartialTpSl,
      getBrokerTradeHistoryFn: deps.getBrokerTradeHistoryFn ?? getBrokerTradeHistory,
      playSoundFn: deps.playSoundFn ?? playExecutionSound,
    };
  }

  public getMt5SymbolMarketStatus(symbol: string): ResolvedMt5MarketStatus {
    const clean = stripMt5Prefix(symbol);
    const spec =
      this.state.symbolSpecs[clean] ??
      Object.values(this.state.symbolSpecs).find(
        (s) => s.symbol.toLowerCase() === clean.toLowerCase()
      );
    return resolveMt5MarketStatus(spec, clean);
  }

  public getSnapshot(): BrokerSessionState {
    return {
      ...this.state,
      verifiedBrokers: [...this.state.verifiedBrokers],
      positions: [...this.state.positions],
      openOrders: [...this.state.openOrders],
      protections: [...this.state.protections],
      partialTpSl: [...this.state.partialTpSl],
      symbolSpecs: { ...this.state.symbolSpecs },
      tradeHistory: [...this.state.tradeHistory],
    };
  }

  public subscribe(listener: (snap: BrokerSessionState) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public onExecutionEvent(listener: (ev: BrokerExecutionFeedbackEvent) => void): () => void {
    this.eventListeners.add(listener);
    return () => {
      this.eventListeners.delete(listener);
    };
  }

  /**
   * Mendaftarkan listener sinkron saat garis preview order diseret dari chart
   * agar form OrderExecutionTab ter-update sebelum effect sinkronisasi berjalan.
   */
  public onDraftDragged(listener: (patch: DraftOrderPatch) => void): () => void {
    this.draftDragListeners.add(listener);
    return () => {
      this.draftDragListeners.delete(listener);
    };
  }

  private notify() {
    const snap = this.getSnapshot();
    this.listeners.forEach((fn) => fn(snap));
  }

  public setPreferences(params: {
    bridgeActive?: boolean;
    selectedBroker?: BrokerId;
    audioEnabled?: boolean;
    autoApplyProtection?: boolean;
    defaultProtection?: BrokerDefaultProtectionPreset;
  }) {
    let shouldRefresh = false;
    let changed = false;
    if (typeof params.audioEnabled === 'boolean') {
      this.audioEnabled = params.audioEnabled;
    }
    if (
      typeof params.autoApplyProtection === 'boolean' &&
      params.autoApplyProtection !== this.state.autoApplyProtection
    ) {
      this.state.autoApplyProtection = params.autoApplyProtection;
      changed = true;
    }
    if (params.defaultProtection) {
      const normalized = resolveBrokerDefaultProtection(params.defaultProtection);
      if (JSON.stringify(normalized) !== JSON.stringify(this.state.defaultProtection)) {
        this.state.defaultProtection = normalized;
        changed = true;
      }
    }
    if (typeof params.bridgeActive === 'boolean' && params.bridgeActive !== this.bridgeActive) {
      this.bridgeActive = params.bridgeActive;
      if (!this.bridgeActive) {
        this.stopPollingTimer();
        this.detachVisibilityListener();
        this.configsLoaded = false;
        this.configsVersion += 1;
        this.configsLoadPromise = null;
        this.consecutiveErrors = 0;
        this.hasInitializedDiff = false;
        this.state.summary = null;
        this.state.positions = [];
        this.state.openOrders = [];
        this.state.protections = [];
        this.state.partialTpSl = [];
        this.state.draftPreview = null;
        this.state.activeProtectionPreview = null;
        changed = true;
      } else {
        this.configsLoaded = false;
        this.configsVersion += 1;
        this.configsLoadPromise = null;
        this.consecutiveErrors = 0;
        shouldRefresh = true;
        if (this.refCount > 0) {
          this.attachVisibilityListener();
        }
      }
    }
    if (params.selectedBroker && params.selectedBroker !== this.state.selectedBroker) {
      this.state.selectedBroker = params.selectedBroker;
      this.hasInitializedDiff = false;
      shouldRefresh = true;
      changed = true;
    }
    if (changed) {
      this.notify();
    }
    if (shouldRefresh && this.bridgeActive) {
      void this.refreshAccount(false);
    }
  }

  public setActiveProtectionPreview(preview: ActiveProtectionPreview | null) {
    const normalized: ActiveProtectionPreview | null = preview
      ? {
          ticket: preview.ticket,
          symbol: preview.symbol,
          bepTriggerPrice: normalizeNullableFiniteNumber(preview.bepTriggerPrice),
          trailActPrice: normalizeNullableFiniteNumber(preview.trailActPrice),
        }
      : null;
    if (isSameActiveProtectionPreview(this.state.activeProtectionPreview, normalized)) {
      return;
    }
    this.state.activeProtectionPreview = normalized;
    this.notify();
  }

  public selectBroker(brokerId: BrokerId) {
    if (this.state.selectedBroker === brokerId) return;
    this.state.selectedBroker = brokerId;
    diagnosticLogger.recordBreadcrumb('broker.select', brokerId);
    this.hasInitializedDiff = false;
    this.state.tradeHistory = [];
    this.notify();
    if (this.bridgeActive) {
      void this.refreshAccount(false);
    }
  }

  public setDraftPreview(preview: DraftOrderPreview | null) {
    const normalized: DraftOrderPreview | null =
      preview && Number.isFinite(preview.entryPrice) && preview.entryPrice > 0
        ? {
            brokerId: preview.brokerId,
            symbol: preview.symbol,
            side: preview.side,
            orderType: preview.orderType,
            entryPrice: preview.entryPrice,
            stopLoss: normalizeOptionalPositiveNumber(preview.stopLoss),
            takeProfit: normalizeOptionalPositiveNumber(preview.takeProfit),
            quantity: Number.isFinite(preview.quantity) ? preview.quantity : 0,
            riskUsd: normalizeNullableFiniteNumber(preview.riskUsd),
            rrMultiple: normalizeNullableFiniteNumber(preview.rrMultiple),
            protectionPreview: preview.protectionPreview
              ? {
                  bepTriggerPrice: normalizeNullableFiniteNumber(
                    preview.protectionPreview.bepTriggerPrice
                  ),
                  trailActPrice: normalizeNullableFiniteNumber(
                    preview.protectionPreview.trailActPrice
                  ),
                  summaryLabel: preview.protectionPreview.summaryLabel,
                }
              : null,
          }
        : null;
    if (isSameDraftOrderPreview(this.state.draftPreview, normalized)) {
      return;
    }
    this.state.draftPreview = normalized;
    this.notify();
  }

  public updateDraftFromChart(patch: DraftOrderPatch) {
    if (!this.state.draftPreview) return;
    this.state.draftPreview = {
      ...this.state.draftPreview,
      ...patch,
    };
    this.draftDragListeners.forEach((fn) => fn(patch));
    this.notify();
  }

  /** Menandai cache daftar konfigurasi broker kotor agar dimuat ulang pada refresh berikutnya. */
  public invalidateConfigs(): void {
    this.configsLoaded = false;
    this.configsVersion += 1;
    this.configsLoadPromise = null;
  }

  /** Mengubah kebijakan interval polling secara dinamis (termasuk jeda hidden / pause null). */
  public setPollingPolicy(policy: Partial<BrokerPollingPolicy>): void {
    this.pollingPolicy = {
      visibleIntervalMs:
        policy.visibleIntervalMs !== undefined
          ? Math.max(250, policy.visibleIntervalMs)
          : this.pollingPolicy.visibleIntervalMs,
      hiddenIntervalMs:
        policy.hiddenIntervalMs !== undefined
          ? policy.hiddenIntervalMs === null
            ? null
            : Math.max(500, policy.hiddenIntervalMs)
          : this.pollingPolicy.hiddenIntervalMs,
      maxErrorBackoffMs:
        policy.maxErrorBackoffMs !== undefined
          ? Math.max(500, policy.maxErrorBackoffMs)
          : this.pollingPolicy.maxErrorBackoffMs,
    };
    if (this.bridgeActive && this.refCount > 0 && !this.refreshInFlight) {
      this.stopPollingTimer();
      this.scheduleNextPoll();
    }
  }

  public acquirePolling(): () => void {
    this.refCount += 1;
    if (this.bridgeActive && this.refCount === 1) {
      this.consecutiveErrors = 0;
      this.attachVisibilityListener();
      if (!this.refreshInFlight) {
        void this.refreshAccount(false);
      } else {
        this.scheduleNextPoll();
      }
    }
    return () => {
      this.refCount = Math.max(0, this.refCount - 1);
      if (this.refCount === 0) {
        this.stopPollingTimer();
        this.detachVisibilityListener();
      }
    };
  }

  private attachVisibilityListener() {
    if (this.visibilityListenerAttached || typeof document === 'undefined') return;
    this.lastKnownHidden = isDocumentHidden();
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    this.visibilityListenerAttached = true;
  }

  private detachVisibilityListener() {
    if (!this.visibilityListenerAttached || typeof document === 'undefined') return;
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.visibilityListenerAttached = false;
  }

  private computeNextPollDelayMs(): number | null {
    if (isDocumentHidden()) {
      return this.pollingPolicy.hiddenIntervalMs;
    }
    const base = this.pollingPolicy.visibleIntervalMs;
    if (this.consecutiveErrors <= 0) return base;
    return Math.min(base * Math.pow(2, this.consecutiveErrors), this.pollingPolicy.maxErrorBackoffMs);
  }

  private scheduleNextPoll() {
    if (!this.bridgeActive || this.refCount <= 0) return;
    if (this.state.verifiedBrokers.length === 0 && this.configsLoaded) return;
    if (this.pollTimer !== null) return;

    const delayMs = this.computeNextPollDelayMs();
    if (delayMs === null) return;

    this.pollTimer = setTimeout(() => {
      this.pollTimer = null;
      if (!this.bridgeActive || this.refCount <= 0) return;
      if (this.state.verifiedBrokers.length === 0 && this.configsLoaded) return;
      void this.refreshAccount(true);
    }, delayMs);
    if (typeof (this.pollTimer as any)?.unref === 'function') {
      (this.pollTimer as any).unref();
    }
  }

  private stopPollingTimer() {
    if (this.pollTimer !== null) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
  }

  public async refreshAccount(silent = false): Promise<void> {
    if (silent && this.refreshInFlight) return;
    this.stopPollingTimer();
    this.refreshInFlight = true;
    if (!silent) {
      this.state.isLoadingState = true;
      this.state.stateError = null;
      this.notify();
    }

    const prevSlice: AccountSnapshotSlice = {
      summary: this.state.summary,
      positions: this.state.positions,
      openOrders: this.state.openOrders,
      protections: this.state.protections,
      partialTpSl: this.state.partialTpSl,
      symbolSpecs: this.state.symbolSpecs,
      stateError: this.state.stateError,
      selectedBroker: this.state.selectedBroker,
      verifiedBrokers: this.state.verifiedBrokers,
    };
    let emittedExecutionEvents = 0;

    try {
      if (!this.configsLoaded) {
        const reqVersion = this.configsVersion;
        if (!this.configsLoadPromise) {
          this.configsLoadPromise = this.deps.listBrokerConfigsFn().finally(() => {
            if (this.configsVersion === reqVersion) {
              this.configsLoadPromise = null;
            }
          });
        }
        const all = await this.configsLoadPromise;
        if (this.configsVersion === reqVersion) {
          this.state.verifiedBrokers = all.filter((c) => c.is_verified);
          this.configsLoaded = true;
        }
      }

      const verified = this.state.verifiedBrokers;
      if (verified.length === 0) {
        this.state.summary = null;
        this.state.positions = [];
        this.state.openOrders = [];
        this.state.protections = [];
        this.state.partialTpSl = [];
        this.hasInitializedDiff = false;
        this.consecutiveErrors = 0;
        return;
      }

      if (!verified.some((b) => b.broker_id === this.state.selectedBroker)) {
        this.state.selectedBroker = verified[0].broker_id;
        this.hasInitializedDiff = false;
      }

      const prevPos = this.state.positions;
      const prevOrd = this.state.openOrders;
      const prevProt = this.state.protections;

      const res = await this.deps.getBrokerAccountStateFn(this.state.selectedBroker);
      let nextProtections: BrokerProtectionRule[] = [];
      let nextPartials: BrokerPartialTpSlItem[] = [];
      let nextSymbolSpecs = this.state.symbolSpecs;
      try {
        nextPartials = await this.deps.getBrokerPartialTpSlFn(this.state.selectedBroker);
      } catch {
        nextPartials = [];
      }
      if (this.state.selectedBroker === 'mt5') {
        try {
          nextProtections = await this.deps.getMt5ProtectionsFn();
        } catch {
          nextProtections = [];
        }
        const now = Date.now();
        if (now - this.lastSpecFetchMs > 10_000 || Object.keys(this.state.symbolSpecs).length === 0) {
          this.lastSpecFetchMs = now;
          try {
            const syms = await this.deps.getMt5SymbolsFn();
            const map: Record<string, Mt5MarketWatchSymbol> = {};
            for (const s of syms) {
              map[s.symbol] = s;
            }
            nextSymbolSpecs = map;
          } catch {
            // abaikan kegagalan sementara refresh simbol
          }
        }
      }

      this.state.summary = res.summary;
      this.state.positions = res.positions;
      this.state.openOrders = res.openOrders;
      this.state.protections = nextProtections;
      this.state.partialTpSl = nextPartials;
      this.state.symbolSpecs = nextSymbolSpecs;
      this.state.stateError = null;
      this.consecutiveErrors = 0;

      if (this.hasInitializedDiff) {
        const diffs = diffBrokerExecutionEvents({
          prevPositions: prevPos,
          nextPositions: res.positions,
          prevOrders: prevOrd,
          nextOrders: res.openOrders,
          prevProtections: prevProt,
          nextProtections,
        });
        emittedExecutionEvents = diffs.length;
        for (const d of diffs) {
          const ev: BrokerExecutionFeedbackEvent = {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            kind: d.kind,
            message: d.message,
            timestamp: Date.now(),
          };
          this.state.lastExecutionEvent = ev;
          this.deps.playSoundFn(d.kind, this.audioEnabled);
          this.eventListeners.forEach((fn) => fn(ev));
        }
      } else {
        this.hasInitializedDiff = true;
      }
    } catch (err) {
      this.consecutiveErrors += 1;
      this.state.stateError = localizeBrokerBridgeError(err);
      diagnosticLogger.recordBreadcrumb('broker.error', this.state.stateError);
    } finally {
      this.refreshInFlight = false;
      if (!silent) {
        this.state.isLoadingState = false;
      }
      const nextSlice: AccountSnapshotSlice = {
        summary: this.state.summary,
        positions: this.state.positions,
        openOrders: this.state.openOrders,
        protections: this.state.protections,
        partialTpSl: this.state.partialTpSl,
        symbolSpecs: this.state.symbolSpecs,
        stateError: this.state.stateError,
        selectedBroker: this.state.selectedBroker,
        verifiedBrokers: this.state.verifiedBrokers,
      };
      if (!silent || emittedExecutionEvents > 0 || hasAccountSnapshotChanged(prevSlice, nextSlice)) {
        this.notify();
      }
      this.scheduleNextPoll();
    }
  }

  public async refreshHistory(days?: 1 | 7 | 30): Promise<void> {
    if (days) this.state.historyDays = days;
    if (this.state.verifiedBrokers.length === 0) {
      this.state.tradeHistory = [];
      this.notify();
      return;
    }
    this.state.isLoadingHistory = true;
    this.notify();
    try {
      const items = await this.deps.getBrokerTradeHistoryFn(
        this.state.selectedBroker,
        this.state.historyDays
      );
      this.state.tradeHistory = items;
    } catch (err) {
      this.state.stateError = localizeBrokerBridgeError(err);
      diagnosticLogger.recordBreadcrumb('broker.error', this.state.stateError);
    } finally {
      this.state.isLoadingHistory = false;
      this.notify();
    }
  }
}

export const brokerSessionStore = new BrokerSessionStore();
