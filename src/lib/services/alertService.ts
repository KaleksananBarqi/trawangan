import type {
  PriceAlert,
  AlertCondition,
  AlertFrequency,
  TrendlineAlertGeometry,
} from '../types/market';
import type { ParsedTradingPlan } from './planParserService';
import { loadAlerts, saveAlerts } from './persistence';
import { playAlertChime, playSuccessPip } from './soundService';
import {
  dispatchExternalAlertNotifications,
  sendDesktopAlertNotification,
  type NotificationChannelsConfig,
} from './systemNotificationService';
import { roundToTickSize } from './priceSnapService';
import { normalizeSymbolForMatching, isSameInstrument } from './instrumentIdentity';
import { dedupeByKey } from '../utils/dedupeByKey';
import { buildAutoAlertLabel } from './alertFormHelper';
import {
  normalizeTrendlineTimestampMs,
  isTrendlineAlertDrawingType,
  computeTrendlinePriceAt,
  extractTrendlineGeometryFromDrawing,
} from './trendlineAlertMath';

export {
  normalizeTrendlineTimestampMs,
  isTrendlineAlertDrawingType,
  computeTrendlinePriceAt,
  extractTrendlineGeometryFromDrawing,
};

type TriggerListener = (alert: PriceAlert, actualPrice: number) => void;
type AlertChangeListener = (alerts: PriceAlert[]) => void;

interface PreviousPriceTick {
  price: number;
  timestampMs: number;
}

function normalizeOptionalProviderId(raw?: string): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const clean = raw.trim().toLowerCase();
  return clean || undefined;
}

function extractSymbolProviderPrefix(rawSymbol?: string): string | undefined {
  if (typeof rawSymbol !== 'string') return undefined;
  const trimmed = rawSymbol.trim();
  const colonIdx = trimmed.indexOf(':');
  if (colonIdx <= 0) return undefined;
  return normalizeOptionalProviderId(trimmed.slice(0, colonIdx));
}

function resolveAlertIsolationProvider(alert: Pick<PriceAlert, 'symbol' | 'providerId'>): string | undefined {
  const explicit = normalizeOptionalProviderId(alert.providerId);
  if (explicit) return explicit;
  const prefixed = extractSymbolProviderPrefix(alert.symbol);
  if (prefixed) return prefixed;
  // Alert legacy berakhiran .P diisolasi ke bitunix agar tidak terpicu oleh feed spot bursa lain
  if (alert.symbol && alert.symbol.trim().toUpperCase().endsWith('.P')) {
    return 'bitunix';
  }
  return undefined;
}

function normalizeTrendlineGeometry(geometry: TrendlineAlertGeometry): TrendlineAlertGeometry {
  const dtype = typeof geometry.drawingType === 'string'
    ? geometry.drawingType.trim().toLowerCase()
    : 'trendline';
  return {
    p1: {
      time: normalizeTrendlineTimestampMs(geometry.p1.time),
      price: geometry.p1.price,
    },
    p2: {
      time: normalizeTrendlineTimestampMs(geometry.p2.time),
      price: geometry.p2.price,
    },
    extendLeft: Boolean(geometry.extendLeft) || dtype === 'extendedline',
    extendRight: Boolean(geometry.extendRight) || dtype === 'ray' || dtype === 'extendedline',
    drawingType: dtype,
  };
}

function resolveTrendlineReferencePrice(
  geometry: TrendlineAlertGeometry,
  symbol: string,
  referenceTimestampMs = Date.now()
): number {
  const interpolated = computeTrendlinePriceAt(geometry, referenceTimestampMs);
  const rawPrice = interpolated !== null && Number.isFinite(interpolated) && interpolated > 0
    ? interpolated
    : geometry.p2.price;
  return roundToTickSize(rawPrice, undefined, symbol);
}

/**
 * Mengevaluasi kondisi alert berdasarkan selisih relatif (harga - level target/garis)
 * pada tick sebelumnya dan tick saat ini.
 */
function evaluateRelativeCondition(params: {
  condition: AlertCondition;
  prevDiff: number | null;
  currDiff: number;
  currTarget: number;
  hasPrevTick: boolean;
}): boolean {
  const { condition, prevDiff, currDiff, currTarget, hasPrevTick } = params;

  switch (condition) {
    case 'crossing_up':
    case 'above':
      // Wajib punya minimal satu tick baseline agar tidak terjadi false trigger saat startup/reload
      if (!hasPrevTick || prevDiff === null) return false;
      return prevDiff < 0 && currDiff >= 0;

    case 'crossing_down':
    case 'below':
      if (!hasPrevTick || prevDiff === null) return false;
      return prevDiff > 0 && currDiff <= 0;

    case 'crossing': {
      if (!hasPrevTick || prevDiff === null) return false;
      const crossedUp = prevDiff < 0 && currDiff >= 0;
      const crossedDown = prevDiff > 0 && currDiff <= 0;
      return crossedUp || crossedDown;
    }

    case 'greater_than':
      return currDiff >= 0;

    case 'less_than':
      return currDiff <= 0;

    default:
      return currDiff >= 0;
  }
}

class AlertService {
  private alerts: PriceAlert[] = [];
  private previousTicks = new Map<string, PreviousPriceTick>();
  private pausedAlertIds = new Set<string>();
  private triggerListeners = new Set<TriggerListener>();
  private changeListeners = new Set<AlertChangeListener>();
  private isLoaded = false;
  private soundEnabled = true;
  private systemNotificationEnabled = true;
  private externalChannelsConfig: NotificationChannelsConfig = {};

  constructor() {
    this.init();
  }

  private async init() {
    if (typeof window === 'undefined') return;
    try {
      const saved = await loadAlerts();
      if (Array.isArray(saved)) {
        this.alerts = dedupeByKey(
          saved.map((a: any) => ({
            ...a,
            frequency: a.frequency || 'once',
            condition: a.condition || 'crossing',
          })),
          (a) => a.id
        );
      }
      this.isLoaded = true;
      this.notifyChanges();
    } catch (err) {
      console.warn('Gagal memuat daftar alert dari storage:', err);
    }
  }

  public setSoundEnabled(enabled: boolean) {
    this.soundEnabled = enabled;
  }

  public isSoundEnabled(): boolean {
    return this.soundEnabled;
  }

  public setSystemNotificationEnabled(enabled: boolean) {
    this.systemNotificationEnabled = enabled;
  }

  public isSystemNotificationEnabled(): boolean {
    return this.systemNotificationEnabled;
  }

  public setNotificationChannelsConfig(config: Partial<NotificationChannelsConfig>): void {
    this.externalChannelsConfig = {
      ...this.externalChannelsConfig,
      ...config,
    };
  }

  public getNotificationChannelsConfig(): NotificationChannelsConfig {
    return { ...this.externalChannelsConfig };
  }

  public getAlerts(): PriceAlert[] {
    return [...this.alerts];
  }

  public getAlertsForSymbol(symbol: string): PriceAlert[] {
    return this.alerts.filter((a) => isSameInstrument(a.symbol, symbol));
  }

  public getAlertsForDrawing(drawingId: string): PriceAlert[] {
    if (!drawingId) return [];
    return this.alerts.filter((a) => a.drawingId === drawingId);
  }

  public setAlertDragPaused(alertId: string, paused: boolean): void {
    if (!alertId) return;
    if (paused) {
      this.pausedAlertIds.add(alertId);
    } else {
      this.pausedAlertIds.delete(alertId);
    }
  }

  /**
   * Mengembalikan daftar target unik (simbol + providerId opsional) dari seluruh alert aktif
   * agar polling background memantau bursa yang benar untuk tiap alert.
   */
  public getActiveAlertTargets(): Array<{ symbol: string; providerId?: string }> {
    const seen = new Set<string>();
    const targets: Array<{ symbol: string; providerId?: string }> = [];
    for (const alert of this.alerts) {
      if (!alert.active || alert.triggered || !alert.symbol) continue;
      const clean = normalizeSymbolForMatching(alert.symbol);
      if (!clean) continue;
      const providerId = resolveAlertIsolationProvider(alert);
      const dedupeKey = `${providerId || 'default'}:${clean}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      targets.push({ symbol: clean, ...(providerId ? { providerId } : {}) });
    }
    return targets;
  }

  /**
   * Mengembalikan daftar simbol unik dari seluruh alert yang berstatus aktif dan belum terpicu
   */
  public getActiveAlertSymbols(): string[] {
    const activeSymbols = new Set<string>();
    for (const alert of this.alerts) {
      if (alert.active && !alert.triggered && alert.symbol) {
        const clean = normalizeSymbolForMatching(alert.symbol);
        if (clean) {
          activeSymbols.add(clean);
        }
      }
    }
    return Array.from(activeSymbols);
  }

  public subscribe(listener: AlertChangeListener): () => void {
    this.changeListeners.add(listener);
    listener(this.getAlerts());
    return () => this.changeListeners.delete(listener);
  }

  public onTrigger(listener: TriggerListener): () => void {
    this.triggerListeners.add(listener);
    return () => this.triggerListeners.delete(listener);
  }

  private notifyChanges() {
    const copy = this.getAlerts();
    for (const listener of this.changeListeners) {
      listener(copy);
    }
  }

  private async save() {
    this.notifyChanges();
    try {
      await saveAlerts(this.alerts);
    } catch (err) {
      console.warn('Gagal menyimpan alerts ke storage:', err);
    }
  }

  /**
   * Tambah alert baru
   */
  public async addAlert(params: {
    symbol: string;
    providerId?: string;
    targetPrice: number;
    condition?: AlertCondition;
    frequency?: AlertFrequency;
    label?: string;
    planId?: string;
    planRole?: 'entry' | 'sl' | string;
  }): Promise<PriceAlert> {
    const cleanSymbol = params.symbol.trim().toUpperCase();
    const cleanTargetPrice = roundToTickSize(params.targetPrice, undefined, cleanSymbol);
    const resolvedProviderId =
      normalizeOptionalProviderId(params.providerId) || extractSymbolProviderPrefix(params.symbol);
    const newAlert: PriceAlert = {
      id: 'alt_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      symbol: cleanSymbol,
      ...(resolvedProviderId ? { providerId: resolvedProviderId } : {}),
      targetPrice: cleanTargetPrice,
      condition: params.condition || 'crossing',
      frequency: params.frequency || 'once',
      label: params.label?.trim() || buildAutoAlertLabel(cleanSymbol, cleanTargetPrice),
      active: true,
      triggered: false,
      createdAt: Date.now(),
      ...(params.planId ? { planId: params.planId } : {}),
      ...(params.planRole ? { planRole: params.planRole } : {}),
    };

    this.alerts = [newAlert, ...this.alerts];
    await this.save();
    playSuccessPip();
    return newAlert;
  }

  /**
   * Menambahkan alert baru yang terikat pada objek gambar Trendline/Ray/ExtendedLine.
   */
  public async addTrendlineAlert(params: {
    symbol: string;
    providerId?: string;
    drawingId: string;
    trendline: TrendlineAlertGeometry;
    condition?: AlertCondition;
    frequency?: AlertFrequency;
    label?: string;
    referenceTimestampMs?: number;
  }): Promise<PriceAlert> {
    const cleanSymbol = params.symbol.trim().toUpperCase();
    const normalizedGeometry = normalizeTrendlineGeometry(params.trendline);
    const refTs = params.referenceTimestampMs ?? Date.now();
    const refPrice = resolveTrendlineReferencePrice(normalizedGeometry, cleanSymbol, refTs);
    const resolvedProviderId =
      normalizeOptionalProviderId(params.providerId) || extractSymbolProviderPrefix(params.symbol);

    const newAlert: PriceAlert = {
      id: 'alt_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      symbol: cleanSymbol,
      ...(resolvedProviderId ? { providerId: resolvedProviderId } : {}),
      targetPrice: refPrice,
      condition: params.condition || 'crossing',
      frequency: params.frequency || 'once',
      label: params.label?.trim() || `Trendline ${cleanSymbol} @ ${refPrice}`,
      active: true,
      triggered: false,
      createdAt: Date.now(),
      alertKind: 'trendline',
      drawingId: params.drawingId,
      trendline: normalizedGeometry,
    };

    this.alerts = [newAlert, ...this.alerts];
    await this.save();
    playSuccessPip();
    return newAlert;
  }

  /**
   * Menyinkronkan koordinat anchor trendline ketika user menggeser objek gambar di kanvas.
   */
  public async syncTrendlineGeometry(
    drawingId: string,
    geometry: TrendlineAlertGeometry,
    referenceTimestampMs = Date.now()
  ): Promise<number> {
    if (!drawingId) return 0;
    const normalizedGeometry = normalizeTrendlineGeometry(geometry);
    let updatedCount = 0;

    this.alerts = this.alerts.map((a) => {
      if (a.drawingId !== drawingId || a.alertKind !== 'trendline') return a;
      if (a.triggered && a.frequency === 'once') return a;

      const nextTargetPrice = resolveTrendlineReferencePrice(
        normalizedGeometry,
        a.symbol,
        referenceTimestampMs
      );
      updatedCount += 1;
      return {
        ...a,
        targetPrice: nextTargetPrice,
        trendline: normalizedGeometry,
      };
    });

    if (updatedCount > 0) {
      await this.save();
    }
    return updatedCount;
  }

  /**
   * Menghapus seluruh alert yang terikat pada suatu objek gambar (`drawingId`).
   */
  public async deleteAlertsByDrawingId(drawingId: string): Promise<number> {
    if (!drawingId) return 0;
    const beforeCount = this.alerts.length;
    this.alerts = this.alerts.filter((a) => a.drawingId !== drawingId);
    const removedCount = beforeCount - this.alerts.length;
    if (removedCount > 0) {
      await this.save();
    }
    return removedCount;
  }

  /**
   * Membangun daftar spesifikasi alert untuk suatu Trade Plan (Single maupun Dual-Entry + SL + TP1..TPn).
   */
  private buildExpectedPlanAlertSpecs(
    plan: ParsedTradingPlan & { symbol?: string },
    fallbackSymbol = 'BTCUSDT'
  ): Array<{
    planRole: string;
    symbol: string;
    targetPrice: number;
    condition: AlertCondition;
    label: string;
    orderOffset: number;
  }> {
    if (!plan || !plan.entry || !plan.stopLoss) return [];
    const symbol = (plan.symbol || fallbackSymbol || 'BTCUSDT').trim().toUpperCase();
    const isBearish = plan.bias === 'bearish' || plan.stopLoss > plan.entry;
    const biasTag = isBearish ? 'SHORT PLAN' : 'LONG PLAN';
    const hasEntries = Array.isArray(plan.entries) && plan.entries.length > 0;
    const specs: Array<{
      planRole: string;
      symbol: string;
      targetPrice: number;
      condition: AlertCondition;
      label: string;
      orderOffset: number;
    }> = [];

    // 1. Titik Entry (Blended / Utama)
    const cleanEntry = roundToTickSize(plan.entry, undefined, symbol);
    const entryLabel = hasEntries
      ? `⚡ [${biasTag}] Blended Entry @ ${cleanEntry}`
      : `⚡ [${biasTag}] Entry @ ${cleanEntry}`;
    specs.push({
      planRole: 'entry',
      symbol,
      targetPrice: cleanEntry,
      condition: 'crossing',
      label: entryLabel,
      orderOffset: 0,
    });

    // 1b. Level Dual-Entry (E1, E2, dst.)
    if (hasEntries) {
      plan.entries!.forEach((e, idx) => {
        if (typeof e.price !== 'number' || isNaN(e.price) || e.price <= 0) return;
        const cleanPrice = roundToTickSize(e.price, undefined, symbol);
        const weightBadge = typeof e.weight === 'number' ? ` (${Math.round(e.weight * 100)}%)` : '';
        const levelLabel = e.label || `Entry ${idx + 1}`;
        specs.push({
          planRole: e.id,
          symbol,
          targetPrice: cleanPrice,
          condition: 'crossing',
          label: `⚡ [${biasTag}] ${levelLabel}${weightBadge} @ ${cleanPrice}`,
          orderOffset: idx + 1,
        });
      });
    }

    // 2. Titik Stop Loss (SL)
    const cleanSL = roundToTickSize(plan.stopLoss, undefined, symbol);
    specs.push({
      planRole: 'sl',
      symbol,
      targetPrice: cleanSL,
      condition: isBearish ? 'crossing_up' : 'crossing_down',
      label: `🛡️ [${biasTag}] Stop Loss (-1.00R) @ ${cleanSL}`,
      orderOffset: 1,
    });

    // 3. Setiap Target Profit (TP1..TPn)
    if (Array.isArray(plan.targets)) {
      for (let i = 0; i < plan.targets.length; i++) {
        const tgt = plan.targets[i];
        if (!tgt || typeof tgt.price !== 'number' || isNaN(tgt.price) || tgt.price <= 0) continue;
        const cleanTp = roundToTickSize(tgt.price, undefined, symbol);
        const tpName = tgt.label || `TP${i + 1}`;
        const rBadge =
          typeof tgt.rMultiple === 'number' && !isNaN(tgt.rMultiple)
            ? ` (+${tgt.rMultiple.toFixed(2)}R)`
            : '';

        specs.push({
          planRole: `tp${i + 1}`,
          symbol,
          targetPrice: cleanTp,
          condition: isBearish ? 'crossing_down' : 'crossing_up',
          label: `🎯 [${biasTag}] ${tpName}${rBadge} @ ${cleanTp}`,
          orderOffset: 2 + i,
        });
      }
    }

    return specs;
  }

  /**
   * Memeriksa apakah suatu Trade Plan memiliki minimal satu alert aktif yang belum terpicu.
   */
  public hasActiveAlertsForPlan(planId: string): boolean {
    if (!planId) return false;
    return this.alerts.some((a) => a.planId === planId && !a.triggered);
  }

  /**
   * Provisikan sekumpulan Plan-Linked Auto-Alerts (Entry, SL, dan TP1..TPn) secara atomik
   * ketika sebuah Trade Plan diterapkan ke grafik (ADR-0019)
   */
  public async addPlanAlerts(
    plan: ParsedTradingPlan & { id?: string; symbol?: string; providerId?: string },
    fallbackSymbol = 'BTCUSDT',
    fallbackProviderId?: string
  ): Promise<PriceAlert[]> {
    const specs = this.buildExpectedPlanAlertSpecs(plan, fallbackSymbol);
    if (specs.length === 0) return [];
    const planId = plan.id || `plan_${Date.now()}`;
    const now = Date.now();
    const resolvedProviderId =
      normalizeOptionalProviderId(plan.providerId) ||
      normalizeOptionalProviderId(fallbackProviderId) ||
      extractSymbolProviderPrefix(plan.symbol || fallbackSymbol);

    // Bersihkan alert aktif lama dengan planId yang sama agar tidak duplikat
    this.alerts = this.alerts.filter((a) => !(a.planId === planId && !a.triggered));

    const created: PriceAlert[] = specs.map((spec) => ({
      id: `alt_${now}_${spec.planRole}_${Math.random().toString(36).slice(2, 6)}`,
      symbol: spec.symbol,
      ...(resolvedProviderId ? { providerId: resolvedProviderId } : {}),
      targetPrice: spec.targetPrice,
      condition: spec.condition,
      frequency: 'once',
      label: spec.label,
      active: true,
      triggered: false,
      createdAt: now + spec.orderOffset,
      planId,
      planRole: spec.planRole,
    }));

    this.alerts = [...created, ...this.alerts];
    await this.save();
    playSuccessPip();
    return created;
  }

  /**
   * Merekonsiliasi seluruh alert terkait Trade Plan saat diedit in-place:
   * - Memperbarui harga, kondisi arah (crossing_up/down), label, dan simbol pada role yang masih ada
   * - Menambahkan alert baru untuk role tambahan (mis. TP baru atau pindah ke Dual-Entry)
   * - Menghapus alert non-triggered untuk role yang dihapus, atau menghapus semuanya jika `enabled === false`
   */
  public async reconcilePlanAlerts(
    plan: ParsedTradingPlan & { id: string; symbol?: string; providerId?: string },
    options?: { enabled?: boolean; fallbackSymbol?: string; fallbackProviderId?: string }
  ): Promise<PriceAlert[]> {
    if (!plan || !plan.id) return [];

    if (options?.enabled === false) {
      await this.deleteAlertsByPlanId(plan.id);
      return [];
    }

    const specs = this.buildExpectedPlanAlertSpecs(plan, options?.fallbackSymbol || 'BTCUSDT');
    if (specs.length === 0) return [];
    const resolvedProviderId =
      normalizeOptionalProviderId(plan.providerId) ||
      normalizeOptionalProviderId(options?.fallbackProviderId) ||
      extractSymbolProviderPrefix(plan.symbol || options?.fallbackSymbol);

    const expectedByRole = new Map(specs.map((s) => [s.planRole, s]));
    const matchedRoles = new Set<string>();
    const existingActiveCount = this.alerts.filter((a) => a.planId === plan.id && !a.triggered).length;
    let changed = false;

    const nextAlerts: PriceAlert[] = [];
    for (const a of this.alerts) {
      if (a.planId !== plan.id || a.triggered) {
        nextAlerts.push(a);
        continue;
      }

      const role = a.planRole;
      const spec = role ? expectedByRole.get(role) : undefined;
      if (!spec || (role && matchedRoles.has(role))) {
        // Role ini tidak ada lagi pada plan hasil edit (mis. TP dikurangi atau turun ke Single Entry)
        changed = true;
        continue;
      }

      if (role) matchedRoles.add(role);

      if (
        a.symbol !== spec.symbol ||
        (resolvedProviderId && a.providerId !== resolvedProviderId) ||
        a.targetPrice !== spec.targetPrice ||
        a.condition !== spec.condition ||
        a.label !== spec.label
      ) {
        changed = true;
        nextAlerts.push({
          ...a,
          symbol: spec.symbol,
          ...(resolvedProviderId ? { providerId: resolvedProviderId } : {}),
          targetPrice: spec.targetPrice,
          condition: spec.condition,
          label: spec.label,
        });
      } else {
        nextAlerts.push(a);
      }
    }

    const now = Date.now();
    const created: PriceAlert[] = [];
    for (const spec of specs) {
      if (!matchedRoles.has(spec.planRole)) {
        changed = true;
        created.push({
          id: `alt_${now}_${spec.planRole}_${Math.random().toString(36).slice(2, 6)}`,
          symbol: spec.symbol,
          ...(resolvedProviderId ? { providerId: resolvedProviderId } : {}),
          targetPrice: spec.targetPrice,
          condition: spec.condition,
          frequency: 'once',
          label: spec.label,
          active: true,
          triggered: false,
          createdAt: now + spec.orderOffset,
          planId: plan.id,
          planRole: spec.planRole,
        });
      }
    }

    if (changed) {
      this.alerts = [...created, ...nextAlerts];
      await this.save();
      if (existingActiveCount === 0 && created.length > 0) {
        playSuccessPip();
      }
    }

    return this.alerts.filter((a) => a.planId === plan.id && !a.triggered);
  }

  /**
   * Menghapus seluruh alert aktif (yang belum terpicu) yang terikat pada suatu Trade Plan (`planId`)
   * Dipanggil otomatis ketika Trade Plan dihapus atau dibatalkan (Undo) dari kanvas (ADR-0019)
   */
  public async deleteAlertsByPlanId(planId: string): Promise<number> {
    if (!planId) return 0;
    const beforeCount = this.alerts.length;
    this.alerts = this.alerts.filter((a) => !(a.planId === planId && !a.triggered));
    const removedCount = beforeCount - this.alerts.length;
    if (removedCount > 0) {
      await this.save();
    }
    return removedCount;
  }

  /**
   * Menyinkronkan harga target alert yang terikat pada Trade Plan jika pengguna menggeser kotak posisi di kanvas
   */
  public async syncPlanAlertPrices(plan: ParsedTradingPlan & { id: string }): Promise<void> {
    if (!plan || !plan.id) return;
    const isBearish = plan.bias === 'bearish' || plan.stopLoss > plan.entry;
    const biasTag = isBearish ? 'SHORT PLAN' : 'LONG PLAN';
    let changed = false;

    this.alerts = this.alerts.map((a) => {
      if (a.planId !== plan.id || a.triggered) return a;
      if (a.planRole === 'entry' && typeof plan.entry === 'number') {
        const cleanEntry = roundToTickSize(plan.entry, undefined, a.symbol);
        const hasEntries = Array.isArray(plan.entries) && plan.entries.length > 0;
        const entryLabel = hasEntries ? `⚡ [${biasTag}] Blended Entry @ ${cleanEntry}` : `⚡ [${biasTag}] Entry @ ${cleanEntry}`;
        if (a.targetPrice !== cleanEntry || a.label !== entryLabel) {
          changed = true;
          return {
            ...a,
            targetPrice: cleanEntry,
            label: entryLabel,
          };
        }
      } else if (Array.isArray(plan.entries) && (a.planRole === 'e1' || a.planRole === 'e2')) {
        const matched = plan.entries.find((e) => e.id === a.planRole);
        if (matched && typeof matched.price === 'number') {
          const cleanPrice = roundToTickSize(matched.price, undefined, a.symbol);
          const weightBadge = typeof matched.weight === 'number' ? ` (${Math.round(matched.weight * 100)}%)` : '';
          const levelLabel = matched.label || a.planRole.toUpperCase();
          const newLabel = `⚡ [${biasTag}] ${levelLabel}${weightBadge} @ ${cleanPrice}`;
          if (a.targetPrice !== cleanPrice || a.label !== newLabel) {
            changed = true;
            return {
              ...a,
              targetPrice: cleanPrice,
              label: newLabel,
            };
          }
        }
      } else if (a.planRole === 'sl' && typeof plan.stopLoss === 'number') {
        const cleanSL = roundToTickSize(plan.stopLoss, undefined, a.symbol);
        const newLabel = `🛡️ [${biasTag}] Stop Loss (-1.00R) @ ${cleanSL}`;
        if (a.targetPrice !== cleanSL || a.label !== newLabel) {
          changed = true;
          return {
            ...a,
            targetPrice: cleanSL,
            label: newLabel,
          };
        }
      } else if (a.planRole?.startsWith('tp') && Array.isArray(plan.targets)) {
        const idx = parseInt(a.planRole.slice(2), 10) - 1;
        const tgt = plan.targets[idx];
        if (tgt && typeof tgt.price === 'number') {
          const cleanTp = roundToTickSize(tgt.price, undefined, a.symbol);
          const tpName = tgt.label || `TP${idx + 1}`;
          const rBadge =
            typeof tgt.rMultiple === 'number' && !isNaN(tgt.rMultiple)
              ? ` (+${tgt.rMultiple.toFixed(2)}R)`
              : '';
          const newLabel = `🎯 [${biasTag}] ${tpName}${rBadge} @ ${cleanTp}`;
          if (a.targetPrice !== cleanTp || a.label !== newLabel) {
            changed = true;
            return {
              ...a,
              targetPrice: cleanTp,
              label: newLabel,
            };
          }
        }
      }
      return a;
    });

    if (changed) {
      await this.save();
    }
  }

  /**
   * Perbarui alert yang sudah ada
   */
  public async updateAlert(id: string, updates: Partial<PriceAlert>): Promise<PriceAlert | null> {
    let updatedTarget: PriceAlert | null = null;
    const cleanUpdates = { ...updates };
    if (typeof cleanUpdates.symbol === 'string') {
      const normalizedSymbol = cleanUpdates.symbol.trim().toUpperCase();
      if (normalizedSymbol) {
        cleanUpdates.symbol = normalizedSymbol;
      } else {
        delete cleanUpdates.symbol;
      }
    }
    if (typeof cleanUpdates.targetPrice === 'number') {
      const existingAlert = this.alerts.find((a) => a.id === id);
      const refSymbol = cleanUpdates.symbol || existingAlert?.symbol;
      cleanUpdates.targetPrice = roundToTickSize(cleanUpdates.targetPrice, undefined, refSymbol);
    }

    this.alerts = this.alerts.map((a) => {
      if (a.id === id) {
        updatedTarget = { ...a, ...cleanUpdates };
        return updatedTarget;
      }
      return a;
    });
    await this.save();
    playSuccessPip();
    return updatedTarget;
  }

  /**
   * Toggle status aktif / jeda
   */
  public async toggleAlertActive(id: string): Promise<void> {
    this.alerts = this.alerts.map((a) => {
      if (a.id === id) {
        const nextActive = !a.active;
        return {
          ...a,
          active: nextActive,
          // Jika diaktifkan kembali dari kondisi triggered, reset triggered flag
          triggered: nextActive && a.triggered ? false : a.triggered,
        };
      }
      return a;
    });
    await this.save();
  }

  /**
   * Hapus alert berdasarkan ID
   */
  public async deleteAlert(id: string): Promise<void> {
    this.pausedAlertIds.delete(id);
    this.alerts = this.alerts.filter((a) => a.id !== id);
    await this.save();
  }

  /**
   * Hapus seluruh alert milik simbol tertentu
   * Mengembalikan jumlah alert yang berhasil dihapus
   */
  public async deleteAlertsBySymbol(symbol: string): Promise<number> {
    if (!symbol) return 0;
    const beforeCount = this.alerts.length;
    // Pertahankan alert yang simbolnya TIDAK cocok dengan target simbol
    this.alerts = this.alerts.filter((a) => !isSameInstrument(a.symbol, symbol));
    const removedCount = beforeCount - this.alerts.length;
    // Hanya panggil save jika memang ada yang terhapus
    if (removedCount > 0) {
      await this.save();
    }
    return removedCount;
  }

  /**
   * Hapus seluruh alert yang sudah berstatus terpicu (triggered: true)
   * Jika parameter symbol diberikan, hanya menghapus alert terpicu milik simbol tersebut
   * Mengembalikan jumlah alert yang berhasil dihapus
   */
  public async deleteTriggeredAlerts(symbol?: string): Promise<number> {
    const beforeCount = this.alerts.length;
    this.alerts = this.alerts.filter((a) => {
      // Alert yang belum terpicu → selalu dipertahankan
      if (!a.triggered) return true;
      // Alert terpicu dengan filter simbol → hapus hanya jika simbol cocok
      if (symbol) return !isSameInstrument(a.symbol, symbol);
      // Alert terpicu tanpa filter → hapus semua
      return false;
    });
    const removedCount = beforeCount - this.alerts.length;
    // Hanya panggil save jika memang ada yang terhapus
    if (removedCount > 0) {
      await this.save();
    }
    return removedCount;
  }

  /**
   * Hapus seluruh alert (digunakan untuk reset total atau pengujian)
   */
  public async clearAllAlerts(): Promise<void> {
    this.alerts = [];
    this.previousTicks.clear();
    this.pausedAlertIds.clear();
    await this.save();
  }

  /**
   * Reset alert yang sudah triggered menjadi aktif kembali
   */
  public async resetTriggeredAlert(id: string): Promise<void> {
    this.alerts = this.alerts.map((a) => {
      if (a.id === id) {
        return { ...a, active: true, triggered: false };
      }
      return a;
    });
    await this.save();
  }

  /**
   * Menerapkan status alert yang sudah terpicu di Cloud Alert Relay saat laptop mati.
   * Tidak memicu ulang notifikasi lokal agar tidak terjadi duplikasi alert.
   */
  public async applyExternalTriggerStatuses(
    statuses: Array<{
      id: string;
      triggered: boolean;
      triggeredAt?: number;
      triggeredPrice?: number;
    }>
  ): Promise<number> {
    if (!Array.isArray(statuses) || statuses.length === 0) return 0;
    const statusById = new Map(statuses.filter((s) => s && s.id && s.triggered).map((s) => [s.id, s]));
    if (statusById.size === 0) return 0;

    let updatedCount = 0;
    this.alerts = this.alerts.map((alert) => {
      const ext = statusById.get(alert.id);
      if (!ext) return alert;
      const isEveryTime = alert.frequency === 'every_time';
      // Lewati bila event cloud yang sama/lebih lama sudah tercatat agar tidak menulis ulang DB
      if (isEveryTime) {
        if ((alert.triggeredAt || 0) >= (ext.triggeredAt || 0) && ext.triggeredAt !== undefined) {
          return alert;
        }
      } else if (alert.triggered && (alert.triggeredAt || 0) >= (ext.triggeredAt || 0)) {
        return alert;
      }
      updatedCount++;
      return {
        ...alert,
        // Alert every_time tetap berstatus belum selesai (triggered: false) agar terus dievaluasi & tersinkron ke cloud
        triggered: !isEveryTime,
        active: isEveryTime,
        triggeredAt: ext.triggeredAt ?? alert.triggeredAt ?? Date.now(),
        triggeredPrice: ext.triggeredPrice ?? alert.triggeredPrice,
      };
    });

    if (updatedCount > 0) {
      await this.save();
    }
    return updatedCount;
  }

  /**
   * Mengirimkan alert Pine Script langsung ke pipeline alert terminal (in-app toast & audio chime)
   */
  public dispatchPineAlert(params: {
    id?: string;
    symbol: string;
    message: string;
    indicatorTitle?: string;
    indicatorMuteKey?: string;
    timestamp?: number;
    freq?: string;
    barIndex?: number;
  }): PriceAlert {
    const now = params.timestamp || Date.now();
    const cleanSymbol = (params.symbol || 'CHART').trim().toUpperCase();
    const titleTag = params.indicatorTitle ? `[${params.indicatorTitle}] ` : '';
    const alertId = params.id || `alt_pine_${now}_${Math.random().toString(36).slice(2, 7)}`;

    const alertRecord: PriceAlert = {
      id: alertId,
      symbol: cleanSymbol,
      targetPrice: 0,
      condition: 'crossing',
      frequency: (params.freq as AlertFrequency) || 'once',
      label: `${titleTag}${params.message}`,
      active: false,
      triggered: true,
      createdAt: now,
      triggeredAt: now,
      triggeredPrice: undefined,
      planRole: 'pine_alert',
      ...(params.indicatorMuteKey ? { indicatorMuteKey: params.indicatorMuteKey } : {}),
    };

    if (this.soundEnabled) {
      playAlertChime();
    }

    for (const listener of this.triggerListeners) {
      try {
        listener(alertRecord, 0);
      } catch (err) {
        console.warn('[AlertService] Error pada trigger listener:', err);
      }
    }

    return alertRecord;
  }

  /**
   * Evaluasi harga real-time terhadap seluruh alert aktif untuk simbol tersebut,
   * mencakup price alert horizontal maupun trendline alert dinamis berbasis waktu.
   */
  public evaluateAlerts(
    symbol: string,
    currentPrice: number,
    timestampMs = Date.now(),
    providerId?: string
  ): PriceAlert[] {
    if (!currentPrice || isNaN(currentPrice) || currentPrice <= 0) return [];

    const normSym = normalizeSymbolForMatching(symbol);
    const incomingProvider =
      normalizeOptionalProviderId(providerId) || extractSymbolProviderPrefix(symbol);
    const tickKey = `${incomingProvider || 'default'}:${normSym}`;
    const normalizedTs = normalizeTrendlineTimestampMs(timestampMs);
    const evalTs = Number.isFinite(normalizedTs) ? normalizedTs : Date.now();
    const prevTick = this.previousTicks.get(tickKey);
    this.previousTicks.set(tickKey, { price: currentPrice, timestampMs: evalTs });

    const triggeredList: PriceAlert[] = [];

    let hasChanges = false;
    this.alerts = this.alerts.map((alert) => {
      const aNorm = normalizeSymbolForMatching(alert.symbol);
      if (aNorm !== normSym || !alert.active || alert.triggered || this.pausedAlertIds.has(alert.id)) {
        return alert;
      }

      const alertProvider = resolveAlertIsolationProvider(alert);
      // Isolasi lintas provider: jika keduanya teridentifikasi dan berbeda bursa, lewati evaluasi
      if (alertProvider && incomingProvider && alertProvider !== incomingProvider) {
        return alert;
      }

      let isMet = false;
      let effectiveTarget = alert.targetPrice;

      if (alert.alertKind === 'trendline') {
        const currLine = computeTrendlinePriceAt(alert.trendline, evalTs);
        if (currLine !== null && Number.isFinite(currLine) && currLine > 0) {
          const prevLine = prevTick
            ? computeTrendlinePriceAt(alert.trendline, prevTick.timestampMs)
            : null;
          const prevDiff = prevTick && prevLine !== null ? prevTick.price - prevLine : null;
          const currDiff = currentPrice - currLine;
          isMet = evaluateRelativeCondition({
            condition: alert.condition,
            prevDiff,
            currDiff,
            currTarget: currLine,
            hasPrevTick: Boolean(prevTick),
          });
          if (isMet) {
            effectiveTarget = roundToTickSize(currLine, undefined, alert.symbol);
          }
        }
      } else {
        const target = alert.targetPrice;
        const prevDiff = prevTick ? prevTick.price - target : null;
        const currDiff = currentPrice - target;
        isMet = evaluateRelativeCondition({
          condition: alert.condition,
          prevDiff,
          currDiff,
          currTarget: target,
          hasPrevTick: Boolean(prevTick),
        });
      }

      if (isMet) {
        hasChanges = true;
        const isEveryTime = alert.frequency === 'every_time';
        const updatedAlert: PriceAlert = {
          ...alert,
          targetPrice: effectiveTarget,
          // Alert every_time tetap aktif & belum selesai agar dapat terpicu ulang dan tetap tersinkron ke cloud
          triggered: !isEveryTime,
          triggeredAt: evalTs,
          triggeredPrice: currentPrice,
          active: isEveryTime,
        };

        triggeredList.push(updatedAlert);
        return updatedAlert;
      }

      return alert;
    });

    if (hasChanges) {
      this.save();
      if (this.soundEnabled && triggeredList.length > 0) {
        playAlertChime();
      }
      if (triggeredList.length > 0) {
        for (const t of triggeredList) {
          if (this.systemNotificationEnabled) {
            sendDesktopAlertNotification({
              symbol: t.symbol,
              targetPrice: t.targetPrice,
              actualPrice: currentPrice,
              condition: t.condition,
              label: t.label,
            });
          }
          dispatchExternalAlertNotifications(
            {
              kind: 'price',
              symbol: t.symbol,
              targetPrice: t.targetPrice,
              actualPrice: currentPrice,
              condition: t.condition,
              label: t.label,
              timestamp: t.triggeredAt,
            },
            this.externalChannelsConfig
          );
        }
      }
      for (const t of triggeredList) {
        for (const listener of this.triggerListeners) {
          listener(t, currentPrice);
        }
      }
    }

    return triggeredList;
  }
}

// Export singleton instance
export const alertService = new AlertService();
