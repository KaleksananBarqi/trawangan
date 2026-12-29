/**
 * FormulaChartCoordinator - Orkestrator Pengambilan Data Lintas Bursa & Cache Leg Formula
 * Mengambil seri OHLC dari banyak provider secara paralel (Binance, Bitunix, Bybit, Yahoo, dll.),
 * menyimpan cache TTL pendek per leg agar penyuntingan koefisien tidak membanjiri API hulu,
 * serta menyimpan metadata snapshot (harga leg terakhir, perubahan 24j, status market closed carry-forward).
 */

import {
  buildFormulaLegRawMap,
  parseFormula,
  type FormulaLegDescriptor,
  type ParsedFormula,
} from './formulaExpressionEngine';
import {
  alignLegSeries,
  evaluateFormulaScalar,
  synthesizeFormulaBars,
  type OhlcBar,
  type SynthesizedFormulaBar,
} from './formulaMath';
import { isMonthlyTimeframe } from '../../utils/timeframeAdapter';
import {
  sharedSeriesCachePool,
  type SeriesCachePool,
} from '../seriesCachePool';

export type FormulaLegCandleFetcher = (
  providerId: string,
  symbol: string,
  timeframe: string,
  limit: number
) => Promise<OhlcBar[]>;

export interface FormulaLegSnapshotMeta {
  id: string;
  raw: string;
  providerId: string;
  symbol: string;
  displayLabel: string;
  lastPrice: number | null;
  change24hPct: number | null;
  lastBarTimeMs: number | null;
  isMarketClosed: boolean;
}

export interface FormulaSnapshotMeta {
  canonicalSymbol: string;
  displayExpression: string;
  price: number | null;
  change24hPct: number | null;
  hasCarryForwardLeg: boolean;
  legs: FormulaLegSnapshotMeta[];
  updatedAt: number;
}

const LEG_CACHE_TTL_MS = 12_000;
const MARKET_CLOSED_STALE_FACTOR = 2.5;

export function getFormulaTimeframeMs(timeframe: string): number {
  if (isMonthlyTimeframe(timeframe)) return 30 * 86_400_000;
  const clean = timeframe.trim().toLowerCase();
  switch (clean) {
    case '1':
    case '1m':
      return 60_000;
    case '3':
    case '3m':
      return 180_000;
    case '5':
    case '5m':
      return 300_000;
    case '15':
    case '15m':
      return 900_000;
    case '30':
    case '30m':
      return 1_800_000;
    case '45':
    case '45m':
      return 2_700_000;
    case '60':
    case '1h':
    case 'h':
      return 3_600_000;
    case '120':
    case '2h':
      return 7_200_000;
    case '240':
    case '4h':
      return 14_400_000;
    case '360':
    case '6h':
      return 21_600_000;
    case '720':
    case '12h':
      return 43_200_000;
    case '1d':
    case 'd':
      return 86_400_000;
    case '1w':
    case 'w':
      return 604_800_000;
    default:
      return 3_600_000;
  }
}

export class FormulaChartCoordinator {
  private fetcher: FormulaLegCandleFetcher | null = null;
  private cachePool: SeriesCachePool;
  private now: () => number;

  constructor(options?: {
    fetcher?: FormulaLegCandleFetcher;
    now?: () => number;
    cachePool?: SeriesCachePool;
  }) {
    this.fetcher = options?.fetcher ?? null;
    this.now = options?.now ?? (() => Date.now());
    this.cachePool = options?.cachePool ?? sharedSeriesCachePool;
  }

  public setCandleFetcher(fetcher: FormulaLegCandleFetcher): void {
    this.fetcher = fetcher;
  }

  public clearCache(): void {
    this.cachePool.evictNamespace('formula-leg');
    this.cachePool.evictNamespace('formula-meta');
  }

  public getFormulaSnapshotMeta(canonicalOrExpr: string): FormulaSnapshotMeta | null {
    const parsed = parseFormula(canonicalOrExpr);
    if (!parsed.ok) return null;
    return this.cachePool.get<FormulaSnapshotMeta>('formula-meta', parsed.canonicalSymbol) ?? null;
  }

  private async fetchLegBars(
    leg: FormulaLegDescriptor,
    timeframe: string,
    limit: number,
    forceRefresh: boolean
  ): Promise<OhlcBar[]> {
    if (!this.fetcher) return [];

    const cacheKey = `${leg.providerId}:${leg.symbol}:${timeframe}:${Math.max(limit, 100)}`;
    const nowMs = this.now();
    // Ambil kandidat fallback sebelum getOrFetch menghapus entri TTL yang sudah kadaluwarsa
    const staleFallback = this.cachePool.get<OhlcBar[]>('formula-leg', cacheKey, {
      now: nowMs,
      ttlMs: Number.POSITIVE_INFINITY,
    });
    let fetchSucceeded = false;

    return this.cachePool.getOrFetch<OhlcBar[]>(
      'formula-leg',
      cacheKey,
      async () => {
        try {
          const raw = await this.fetcher!(leg.providerId, leg.symbol, timeframe, limit);
          fetchSucceeded = true;
          return (raw || [])
            .filter((b) => b && Number.isFinite(b.time) && Number.isFinite(b.close))
            .map((b) => ({
              time: b.time < 10_000_000_000 ? b.time * 1000 : b.time,
              open: Number.isFinite(b.open) ? b.open : b.close,
              high: Number.isFinite(b.high) ? b.high : Math.max(b.open, b.close),
              low: Number.isFinite(b.low) ? b.low : Math.min(b.open, b.close),
              close: b.close,
              volume: Number.isFinite(b.volume) ? b.volume : 0,
            }))
            .sort((a, b) => a.time - b.time);
        } catch (_) {
          if (staleFallback && staleFallback.length > 0) {
            // Simpan ulang sebagai stale (sudah melewati TTL) agar request berikutnya tetap mencoba jaringan
            // tanpa memperpanjang kesegaran cache maupun melanggar batas kapasitas SeriesCachePool.
            this.cachePool.set('formula-leg', cacheKey, staleFallback, {
              now: nowMs - LEG_CACHE_TTL_MS,
            });
            return staleFallback;
          }
          return [];
        }
      },
      {
        force: forceRefresh,
        now: nowMs,
        ttlMs: LEG_CACHE_TTL_MS,
        shouldCache: (value) => fetchSucceeded && value.length > 0,
      }
    );
  }

  private updateMeta(
    parsed: ParsedFormula,
    seriesByLegId: Record<string, OhlcBar[]>,
    synthesized: SynthesizedFormulaBar[],
    timeframeMs: number
  ): FormulaSnapshotMeta {
    const latestRowTime =
      synthesized.length > 0 ? synthesized[synthesized.length - 1].time : this.now();
    const legsMeta: FormulaLegSnapshotMeta[] = parsed.legs.map((leg) => {
      const bars = seriesByLegId[leg.id] || [];
      const last = bars[bars.length - 1];
      const prev = bars.length >= 2 ? bars[bars.length - 2] : undefined;
      const lastBarTimeMs = last ? last.time : null;
      const isMarketClosed =
        leg.isMarketHoursAsset &&
        lastBarTimeMs !== null &&
        latestRowTime - lastBarTimeMs > timeframeMs * MARKET_CLOSED_STALE_FACTOR;
      const change24hPct =
        last && prev && prev.close > 0 ? ((last.close - prev.close) / prev.close) * 100 : null;

      return {
        id: leg.id,
        raw: leg.raw,
        providerId: leg.providerId,
        symbol: leg.symbol,
        displayLabel: leg.displayLabel,
        lastPrice: last ? last.close : null,
        change24hPct,
        lastBarTimeMs,
        isMarketClosed,
      };
    });

    const lastSyn = synthesized[synthesized.length - 1];
    const prevSyn = synthesized.length >= 2 ? synthesized[synthesized.length - 2] : undefined;
    const change24hPct =
      lastSyn && prevSyn && prevSyn.close !== 0
        ? ((lastSyn.close - prevSyn.close) / Math.abs(prevSyn.close)) * 100
        : null;

    const meta: FormulaSnapshotMeta = {
      canonicalSymbol: parsed.canonicalSymbol,
      displayExpression: parsed.displayExpression,
      price: lastSyn ? lastSyn.close : null,
      change24hPct,
      hasCarryForwardLeg:
        legsMeta.some((l) => l.isMarketClosed) || Boolean(lastSyn?.hasCarriedForwardLeg),
      legs: legsMeta,
      updatedAt: this.now(),
    };
    this.cachePool.set('formula-meta', parsed.canonicalSymbol, meta, { now: this.now() });
    return meta;
  }

  /**
   * Mengambil seluruh leg secara paralel dan mensintesis bar OHLC terpadu.
   */
  public async getFormulaBars(
    rawExpression: string,
    timeframe: string,
    limit = 300,
    options?: { forceRefresh?: boolean }
  ): Promise<{ bars: SynthesizedFormulaBar[]; meta: FormulaSnapshotMeta | null }> {
    const parsed = parseFormula(rawExpression);
    if (!parsed.ok) {
      return { bars: [], meta: null };
    }

    const tfMs = getFormulaTimeframeMs(timeframe);
    const fetchLimit = Math.min(Math.max(limit, 50), 1000);
    const seriesByLegId: Record<string, OhlcBar[]> = {};

    await Promise.all(
      parsed.legs.map(async (leg) => {
        seriesByLegId[leg.id] = await this.fetchLegBars(
          leg,
          timeframe,
          fetchLimit,
          Boolean(options?.forceRefresh)
        );
      })
    );

    const hasAnyLegEmpty = parsed.legs.some((leg) => (seriesByLegId[leg.id] || []).length === 0);
    if (hasAnyLegEmpty) {
      const meta = this.updateMeta(parsed, seriesByLegId, [], tfMs);
      return { bars: [], meta };
    }

    const rawToLegId = buildFormulaLegRawMap(parsed);
    const aligned = alignLegSeries(seriesByLegId, tfMs);
    const bars = synthesizeFormulaBars(parsed.ast, aligned, rawToLegId);
    const meta = this.updateMeta(parsed, seriesByLegId, bars, tfMs);

    return {
      bars: bars.length > fetchLimit ? bars.slice(-fetchLimit) : bars,
      meta,
    };
  }

  /**
   * Menghitung nilai ticker terbaru formula untuk Watchlist / Header tooltip.
   */
  public async getFormulaTicker(rawExpression: string): Promise<{
    price: number;
    change24h: number;
    high24h: number;
    low24h: number;
    meta: FormulaSnapshotMeta | null;
  }> {
    const parsed = parseFormula(rawExpression);
    if (!parsed.ok) {
      return { price: 0, change24h: 0, high24h: 0, low24h: 0, meta: null };
    }

    const { bars, meta } = await this.getFormulaBars(parsed.canonicalSymbol, '1h', 25, {
      forceRefresh: false,
    });
    if (bars.length === 0) {
      // Fallback cepat evaluasi titik terakhir jika tidak cukup overlap 1h
      const lastPrices: Record<string, number> = {};
      for (const leg of meta?.legs || []) {
        if (leg.lastPrice !== null) lastPrices[leg.id] = leg.lastPrice;
      }
      const spot = evaluateFormulaScalar(parsed.ast, lastPrices, buildFormulaLegRawMap(parsed));
      return {
        price: Number.isFinite(spot) ? spot : 0,
        change24h: 0,
        high24h: Number.isFinite(spot) ? spot : 0,
        low24h: Number.isFinite(spot) ? spot : 0,
        meta,
      };
    }

    const tail = bars[bars.length - 1];
    const openRef = bars[0];
    const change24h =
      openRef.close !== 0 ? ((tail.close - openRef.close) / Math.abs(openRef.close)) * 100 : 0;
    const high24h = bars.reduce((max, b) => Math.max(max, b.high), -Infinity);
    const low24h = bars.reduce((min, b) => Math.min(min, b.low), Infinity);

    return {
      price: tail.close,
      change24h: Number.isFinite(change24h) ? change24h : 0,
      high24h: Number.isFinite(high24h) ? high24h : tail.close,
      low24h: Number.isFinite(low24h) ? low24h : tail.close,
      meta,
    };
  }
}

export const sharedFormulaChartCoordinator = new FormulaChartCoordinator();
