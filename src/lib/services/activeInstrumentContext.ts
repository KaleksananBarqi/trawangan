/**
 * Deep Module ActiveInstrumentContext: Satu Pintu Transisi Konteks Instrumen Aktif
 *
 * Mengonsolidasikan state aktif instrumen (`symbol`, `providerId`, `timeframe`) serta seluruh
 * transisi antar simbol, penyedia data pasar (Dynamic Feeder Context), timeframe, dan sel aktif.
 * Menjamin urutan invariant tunggal:
 *   flush drawings -> resolusi identitas InstrumentIdentity -> sub-minute guard ->
 *   pembaruan marketFeed (IMarketFeedService) -> sinkronisasi telemetryService.
 * Sekaligus mempertahankan aturan ADR-0021 bahwa konteks 'macro' tidak menimpa `is_active` SQLite.
 */

import { resolveSubMinuteGuard } from '../utils/timeframeAdapter';
export type SubMinuteGuardResult = ReturnType<typeof resolveSubMinuteGuard>;
import { trInstant } from '../i18n';
import type { Timeframe } from '../types/market';
import { diagnosticLogger } from './diagnosticLogService';
import {
  resolveInstrumentIdentity,
  type InstrumentIdentity,
} from './instrumentIdentity';
import { marketFeed } from './market';
import type { IMarketFeedService } from './market/types';
import { flushDrawings } from './persistence';
import { telemetryService } from './telemetryService';

export interface ActiveInstrumentState {
  symbol: string;
  providerId: string;
  timeframe: Timeframe;
}

export interface ActiveInstrumentTelemetryPort {
  setActiveProvider(providerId: string): void;
}

export interface ActiveInstrumentContextDeps {
  marketFeed?: Pick<IMarketFeedService, 'setActiveProvider' | 'setActiveProviderContext'>;
  telemetry?: ActiveInstrumentTelemetryPort;
  flushDrawings?: () => Promise<void>;
  onSubMinuteFallback?: (effectiveTimeframe: Timeframe, providerId: string) => void;
  onLog?: (message: string, level?: 'info' | 'success' | 'warn' | 'error', source?: string) => void;
  onBreadcrumb?: (category: string, message: string) => void;
  initialState?: Partial<ActiveInstrumentState>;
}

export class ActiveInstrumentContext {
  private state: ActiveInstrumentState;
  private readonly feed: Pick<IMarketFeedService, 'setActiveProvider' | 'setActiveProviderContext'>;
  private readonly telemetry: ActiveInstrumentTelemetryPort;
  private readonly flushDrawingsFn: () => Promise<void>;
  private readonly onSubMinuteFallback?: (effectiveTimeframe: Timeframe, providerId: string) => void;
  private readonly onLog?: (
    message: string,
    level?: 'info' | 'success' | 'warn' | 'error',
    source?: string
  ) => void;
  private readonly onBreadcrumb?: (category: string, message: string) => void;
  private listeners = new Set<(state: ActiveInstrumentState) => void>();

  constructor(deps: ActiveInstrumentContextDeps = {}) {
    this.state = {
      symbol: deps.initialState?.symbol ?? 'BTCUSDT',
      providerId: deps.initialState?.providerId ?? 'binance',
      timeframe: deps.initialState?.timeframe ?? '1m',
    };
    this.feed = deps.marketFeed ?? marketFeed;
    this.telemetry = deps.telemetry ?? telemetryService;
    this.flushDrawingsFn = deps.flushDrawings ?? flushDrawings;
    this.onSubMinuteFallback = deps.onSubMinuteFallback;
    this.onLog = deps.onLog;
    this.onBreadcrumb =
      deps.onBreadcrumb ?? ((cat, msg) => diagnosticLogger.recordBreadcrumb(cat, msg));
  }

  public getState(): ActiveInstrumentState {
    return { ...this.state };
  }

  public subscribe(listener: (state: ActiveInstrumentState) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Memperbarui state awal / hasil bootstrap dan menyinkronkan marketFeed + telemetry secara aman
   * tanpa menulis `is_active` ke basis data SQLite.
   */
  public hydrate(
    next: Partial<ActiveInstrumentState>,
    options: { syncServices?: boolean } = {}
  ): ActiveInstrumentState {
    const syncServices = options.syncServices ?? true;
    const prev = this.state;
    const nextProvider = next.providerId ? next.providerId : prev.providerId;
    const nextSymbol = next.symbol ? next.symbol : prev.symbol;
    const nextTimeframe = next.timeframe ? next.timeframe : prev.timeframe;

    this.state = {
      symbol: nextSymbol,
      providerId: nextProvider,
      timeframe: nextTimeframe,
    };

    if (syncServices && next.providerId) {
      this.feed.setActiveProviderContext?.(nextProvider);
      this.telemetry.setActiveProvider(nextProvider);
    }

    this.notify();
    return this.getState();
  }

  /**
   * Berpindah simbol dengan urutan invariant:
   * resolusi InstrumentIdentity -> pindah provider bila perlu (macro tanpa persist SQLite ADR-0021) ->
   * flush drawings sebelum ganti simbol -> perbarui state & catat log.
   */
  public async switchSymbol(
    rawSymbol: string,
    venueHint?: string
  ): Promise<{ state: ActiveInstrumentState; resolved: InstrumentIdentity }> {
    const resolved = resolveInstrumentIdentity(rawSymbol, {
      activeVenue: this.state.providerId,
      venueHint,
    });
    const targetProvider = resolved.providerId || this.state.providerId;
    const nextSym = resolved.symbol || rawSymbol;

    let flushedByProviderSwitch = false;
    if (targetProvider !== this.state.providerId) {
      flushedByProviderSwitch = true;
      await this.switchProvider(targetProvider, {
        persist: targetProvider !== 'macro',
        logChange: targetProvider !== 'macro',
      });
    }

    if (!flushedByProviderSwitch && this.state.symbol && this.state.symbol !== nextSym) {
      await this.flushDrawingsSafe('sebelum ganti simbol');
    }

    this.state = {
      ...this.state,
      symbol: nextSym,
    };
    this.onBreadcrumb?.('chart.symbol', `${targetProvider}:${nextSym}`);
    this.onLog?.(
      `Simbol berganti ke ${nextSym} (${targetProvider.toUpperCase()})`,
      'info',
      'chart'
    );
    this.notify();
    return { state: this.getState(), resolved };
  }

  /**
   * Berpindah penyedia data pasar (Feed Connection Guard) dengan urutan invariant:
   * flush drawings -> sub-minute guard -> pembaruan marketFeed -> sinkronisasi telemetry.
   * Konteks `'macro'` dijamin tidak memicu persistensi `is_active` (ADR-0021).
   */
  public async switchProvider(
    nextProviderId: string,
    options: { persist?: boolean; logChange?: boolean } = {}
  ): Promise<{ state: ActiveInstrumentState; subMinuteGuard: SubMinuteGuardResult }> {
    if (!nextProviderId) {
      return {
        state: this.getState(),
        subMinuteGuard: resolveSubMinuteGuard(this.state.timeframe, this.state.providerId),
      };
    }

    await this.flushDrawingsSafe('sebelum beralih provider');

    const isMacro = nextProviderId.toLowerCase() === 'macro';
    const shouldPersist = options.persist !== false && !isMacro;

    let effectiveTf = this.state.timeframe;
    const guard = resolveSubMinuteGuard(this.state.timeframe, nextProviderId);
    if (!guard.allowed) {
      effectiveTf = guard.effectiveTimeframe as Timeframe;
      this.onSubMinuteFallback?.(effectiveTf, nextProviderId);
      this.onLog?.(
        trInstant(
          `Provider ${nextProviderId.toUpperCase()} durung ndhukung timeframe detik; timeframe otomatis bali menyang ${guard.effectiveTimeframe}.`,
          `Provider ${nextProviderId.toUpperCase()} belum mendukung timeframe detik; timeframe otomatis dialihkan ke ${guard.effectiveTimeframe}.`,
          `Provider ${nextProviderId.toUpperCase()} does not support sub-minute timeframes; switched to ${guard.effectiveTimeframe}.`
        ),
        'warn'
      );
    }

    if (shouldPersist) {
      await this.feed.setActiveProvider(nextProviderId);
    } else {
      this.feed.setActiveProviderContext?.(nextProviderId);
    }
    this.telemetry.setActiveProvider(nextProviderId);

    this.state = {
      ...this.state,
      providerId: nextProviderId,
      timeframe: effectiveTf,
    };

    if (options.logChange !== false && !isMacro) {
      this.onLog?.(`Data provider beralih ke: ${nextProviderId.toUpperCase()}`, 'success');
    }

    this.notify();
    return { state: this.getState(), subMinuteGuard: guard };
  }

  /**
   * Mengubah timeframe aktif dengan pemeriksaan sub-minute guard terhadap penyedia aktif saat ini.
   */
  public switchTimeframe(nextTf: Timeframe): {
    allowed: boolean;
    effectiveTimeframe: Timeframe;
    state: ActiveInstrumentState;
  } {
    const guard = resolveSubMinuteGuard(nextTf, this.state.providerId);
    if (!guard.allowed) {
      const effectiveTf = guard.effectiveTimeframe as Timeframe;
      this.state = {
        ...this.state,
        timeframe: effectiveTf,
      };
      this.onSubMinuteFallback?.(effectiveTf, this.state.providerId);
      this.onLog?.(
        trInstant(
          `Timeframe ${nextTf} mung didhukung Binance & Hyperliquid; dialihno menyang ${guard.effectiveTimeframe}.`,
          `Timeframe ${nextTf} hanya didukung Binance & Hyperliquid; dialihkan ke ${guard.effectiveTimeframe}.`,
          `Timeframe ${nextTf} is only supported on Binance & Hyperliquid; switched to ${guard.effectiveTimeframe}.`
        ),
        'warn'
      );
      this.notify();
      return { allowed: false, effectiveTimeframe: effectiveTf, state: this.getState() };
    }

    this.state = {
      ...this.state,
      timeframe: nextTf,
    };
    this.onBreadcrumb?.('chart.timeframe', String(nextTf));
    this.onLog?.(`Timeframe aktif: ${nextTf}`, 'info', 'chart');
    this.notify();
    return { allowed: true, effectiveTimeframe: nextTf, state: this.getState() };
  }

  /**
   * Menyinkronkan perubahan sel aktif (atau quick-switch bursa dari UI chart) dengan urutan invariant tunggal:
   * flush drawings -> resolusi InstrumentIdentity -> sub-minute guard -> pembaruan feed -> sinkronisasi telemetri.
   */
  public async syncActiveCell(cellInfo: {
    symbol?: string;
    timeframe?: Timeframe;
    providerId?: string;
    persistProvider?: boolean;
  }): Promise<ActiveInstrumentState> {
    const resolved = cellInfo.symbol
      ? resolveInstrumentIdentity(cellInfo.symbol, {
          activeVenue: this.state.providerId,
          venueHint: cellInfo.providerId,
        })
      : null;

    const nextProvider =
      (resolved ? resolved.providerId : cellInfo.providerId) || this.state.providerId;
    const nextSymbol = (resolved ? resolved.symbol : cellInfo.symbol) || this.state.symbol;
    const providerChanged = nextProvider !== this.state.providerId;
    const symbolChanged = nextSymbol !== this.state.symbol;

    if (providerChanged || symbolChanged) {
      await this.flushDrawingsSafe('sebelum sinkronisasi sel aktif');
    }

    const candidateTf = cellInfo.timeframe ?? this.state.timeframe;
    const guard = resolveSubMinuteGuard(candidateTf, nextProvider);
    const effectiveTf = guard.allowed ? candidateTf : (guard.effectiveTimeframe as Timeframe);
    if (!guard.allowed) {
      this.onSubMinuteFallback?.(effectiveTf, nextProvider);
    }

    if (providerChanged || cellInfo.persistProvider) {
      const isMacro = nextProvider.toLowerCase() === 'macro';
      if (cellInfo.persistProvider && !isMacro) {
        await this.feed.setActiveProvider(nextProvider);
      } else {
        this.feed.setActiveProviderContext?.(nextProvider);
      }
      this.telemetry.setActiveProvider(nextProvider);
    }

    this.state = {
      symbol: nextSymbol,
      providerId: nextProvider,
      timeframe: effectiveTf,
    };
    this.notify();
    return this.getState();
  }

  private async flushDrawingsSafe(context: string): Promise<void> {
    try {
      await this.flushDrawingsFn();
    } catch (err) {
      this.onLog?.(
        `Gagal menguras gambar ${context}: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    }
  }

  private notify(): void {
    const snap = this.getState();
    this.listeners.forEach((fn) => fn(snap));
  }
}
