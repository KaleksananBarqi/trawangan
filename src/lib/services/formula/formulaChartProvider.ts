/**
 * FormulaChartProvider - Implementasi Vela Provider untuk Grafik Persamaan Sintetis (`formula:...`)
 * Mendukung histori lintas bursa dengan carry-forward alignment, presisi harga adaptif,
 * serta live update melalui REST polling terlindung (`streamHealthGuard`).
 */

import { parseFormula, stripFormulaPrefix } from './formulaExpressionEngine';
import {
  FormulaChartCoordinator,
  sharedFormulaChartCoordinator,
} from './formulaChartCoordinator';
import {
  createPollingSubscription,
  type ManagedStreamHandle,
  type StreamHealthSink,
} from '../streamHealthGuard';
import type { OHLCV, SymbolInfo } from '../yahooFinanceProvider';

export interface FormulaChartProviderOptions {
  coordinator?: FormulaChartCoordinator;
  healthSink?: StreamHealthSink;
  pollIntervalMs?: number;
  maxBackoffMs?: number;
}

function computeAdaptivePricescale(samplePrice: number | null | undefined): number {
  const abs = Math.abs(samplePrice ?? 0);
  if (!Number.isFinite(abs) || abs === 0) return 10_000;
  if (abs >= 10_000) return 10;
  if (abs >= 100) return 100;
  if (abs >= 1) return 10_000;
  if (abs >= 0.01) return 1_000_000;
  return 100_000_000;
}

export class FormulaChartProvider {
  private coordinator: FormulaChartCoordinator;
  private activeSubscriptions = new Map<string, ManagedStreamHandle>();
  private healthSink?: StreamHealthSink;
  private pollIntervalMs: number;
  private maxBackoffMs: number;

  constructor(options: FormulaChartProviderOptions = {}) {
    this.coordinator = options.coordinator ?? sharedFormulaChartCoordinator;
    this.healthSink = options.healthSink;
    this.pollIntervalMs = options.pollIntervalMs ?? 4000;
    this.maxBackoffMs = options.maxBackoffMs ?? 15_000;
  }

  public setHealthSink(sink?: StreamHealthSink): void {
    this.healthSink = sink;
  }

  public getActiveSubscriptionCount(): number {
    return this.activeSubscriptions.size;
  }

  info() {
    return {
      name: 'formula',
      displayName: 'Formula (Synthetic)',
      description: 'Grafik persamaan matematika antar-simbol lintas bursa (+, -, *, /, ^)',
      capabilities: {
        enumerate: false,
        stream: true,
        symbolInfo: true,
      },
    };
  }

  async getBars(ticker: string, timeframe: string, range: any = {}): Promise<OHLCV[]> {
    const expr = stripFormulaPrefix(ticker);
    const parsed = parseFormula(expr);
    if (!parsed.ok) return [];

    const countBack = Number(range?.countBack || range?.limit) || 300;
    try {
      const { bars } = await this.coordinator.getFormulaBars(expr, timeframe, countBack);
      if (bars.length === 0) return [];

      if (range?.to !== undefined && range?.to !== null) {
        const rawTo = Number(range.to);
        if (Number.isFinite(rawTo) && rawTo > 0) {
          const toMs = rawTo < 1e11 ? rawTo * 1000 : rawTo;
          if (toMs < bars[0].time) {
            return [];
          }
          const latestTime = bars[bars.length - 1].time;
          if (toMs < latestTime) {
            return bars.filter((b) => b.time <= toMs);
          }
        }
      }

      return bars;
    } catch (err: any) {
      console.warn(`[FormulaChartProvider] getBars error untuk ${expr}:`, err?.message || err);
      return [];
    }
  }

  async getSymbolInfo(ticker: string): Promise<SymbolInfo> {
    const expr = stripFormulaPrefix(ticker);
    const parsed = parseFormula(expr);
    const meta = this.coordinator.getFormulaSnapshotMeta(expr);
    const pricescale = computeAdaptivePricescale(meta?.price);

    return {
      tickerid: parsed.ok ? parsed.canonicalSymbol : `formula:${expr}`,
      name: parsed.ok ? parsed.displayExpression : expr,
      ticker: parsed.ok ? parsed.canonicalSymbol : `formula:${expr}`,
      description: parsed.ok
        ? `Synthetic Formula: ${parsed.displayExpression}`
        : `Synthetic Formula: ${expr}`,
      type: 'index',
      session: '24x7',
      exchange: 'FORMULA',
      listed_exchange: 'FORMULA',
      timezone: 'Etc/UTC',
      minmov: 1,
      pricescale,
      has_intraday: true,
      supported_resolutions: ['1', '5', '15', '30', '60', '240', '1D', '1W', '1M'],
      volume_precision: 0,
    };
  }

  subscribe(ticker: string, timeframe: string, onBar: (bar: OHLCV) => void): () => void {
    const expr = stripFormulaPrefix(ticker);
    const sourceKey = `formula:${expr}:${timeframe}:${Date.now()}:${Math.random().toString(36).slice(2, 6)}`;
    const pollIntervalMs = this.pollIntervalMs;

    return createPollingSubscription<OHLCV>({
      sourceKey,
      providerId: 'formula',
      pollIntervalMs,
      maxBackoffMs: this.maxBackoffMs,
      healthSink: this.healthSink,
      fetchLatest: async () => {
        const { bars } = await this.coordinator.getFormulaBars(expr, timeframe, 50, {
          forceRefresh: true,
        });
        return bars.length > 0 ? bars[bars.length - 1] : null;
      },
      onBar,
      onRegister: (handle) => {
        this.activeSubscriptions.set(sourceKey, handle);
        return () => this.activeSubscriptions.delete(sourceKey);
      },
    });
  }
}
