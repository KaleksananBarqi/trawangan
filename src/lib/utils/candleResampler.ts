import type { Candle } from '../types/market';

export interface TradeTick {
  time: number;
  price: number;
  quantity?: number;
  volume?: number;
}

/**
 * Menyintesis array candle (mis. 1s) ke bucket durasi `bucketMs` yang lebih besar
 * (mis. 5s, 15s, 30s) secara deterministik dan terurut kronologis ascending.
 */
export function resampleCandlesToBucketMs(
  candles: readonly Candle[],
  bucketMs: number
): Candle[] {
  if (!Array.isArray(candles) || candles.length === 0 || !Number.isFinite(bucketMs) || bucketMs <= 0) {
    return [];
  }

  // Filter & deduplikasi sub-bar berdasarkan timestamp lalu urutkan ascending agar open/close akurat
  const byTime = new Map<number, Candle>();
  for (const c of candles) {
    if (
      !c ||
      !Number.isFinite(c.time) ||
      !Number.isFinite(c.open) ||
      !Number.isFinite(c.high) ||
      !Number.isFinite(c.low) ||
      !Number.isFinite(c.close)
    ) {
      continue;
    }
    byTime.set(c.time, c);
  }

  const sorted = Array.from(byTime.values()).sort((a, b) => a.time - b.time);
  const buckets = new Map<number, Candle>();

  for (const bar of sorted) {
    const bucketTime = Math.floor(bar.time / bucketMs) * bucketMs;
    const existing = buckets.get(bucketTime);
    const barVol = Number.isFinite(bar.volume) ? (bar.volume as number) : 0;

    if (!existing) {
      buckets.set(bucketTime, {
        time: bucketTime,
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
        volume: barVol,
      });
    } else {
      existing.high = Math.max(existing.high, bar.high);
      existing.low = Math.min(existing.low, bar.low);
      existing.close = bar.close;
      existing.volume = (existing.volume ?? 0) + barVol;
    }
  }

  return Array.from(buckets.values()).sort((a, b) => a.time - b.time);
}

/**
 * Mengagregasi satu tick trade ke candle bucket `bucketMs` secara murni (tanpa mutasi input).
 * Menangani pergantian bucket secara otomatis serta menjaga batas timestamp agar tidak mundur.
 */
export function aggregateTradeToCandle(
  currentCandle: Candle | null | undefined,
  trade: TradeTick,
  bucketMs: number
): Candle {
  const safeBucketMs = Number.isFinite(bucketMs) && bucketMs > 0 ? bucketMs : 1000;
  const price = Number(trade.price);
  const time = Number(trade.time);
  const qtyRaw = trade.quantity ?? trade.volume ?? 0;
  const qty = Number.isFinite(qtyRaw) && qtyRaw > 0 ? qtyRaw : 0;

  if (!Number.isFinite(time) || !Number.isFinite(price)) {
    if (currentCandle) return { ...currentCandle };
    return { time: 0, open: 0, high: 0, low: 0, close: 0, volume: 0 };
  }

  const bucketTime = Math.floor(time / safeBucketMs) * safeBucketMs;

  if (!currentCandle) {
    return {
      time: bucketTime,
      open: price,
      high: price,
      low: price,
      close: price,
      volume: qty,
    };
  }

  // Abaikan tick terlambat yang berada di belakang bucket aktif agar bar tidak regresi
  if (bucketTime < currentCandle.time) {
    return { ...currentCandle };
  }

  if (bucketTime > currentCandle.time) {
    return {
      time: bucketTime,
      open: price,
      high: price,
      low: price,
      close: price,
      volume: qty,
    };
  }

  return {
    time: bucketTime,
    open: currentCandle.open,
    high: Math.max(currentCandle.high, price),
    low: Math.min(currentCandle.low, price),
    close: price,
    volume: (currentCandle.volume ?? 0) + qty,
  };
}

/**
 * Mengagregasi daftar trade historis menjadi deret candle berurutan pada bucket `bucketMs`.
 */
export function aggregateTradesToCandles(
  trades: readonly TradeTick[],
  bucketMs: number
): Candle[] {
  if (!Array.isArray(trades) || trades.length === 0 || !Number.isFinite(bucketMs) || bucketMs <= 0) {
    return [];
  }

  // Urutkan stabil berdasarkan timestamp agar urutan open/close dalam satu bucket konsisten
  const indexed = trades
    .map((t, idx) => ({ t, idx }))
    .filter(
      ({ t }) =>
        t &&
        Number.isFinite(Number(t.time)) &&
        Number.isFinite(Number(t.price)) &&
        Number(t.time) > 0
    )
    .sort((a, b) => Number(a.t.time) - Number(b.t.time) || a.idx - b.idx);

  const candles: Candle[] = [];
  let current: Candle | null = null;

  for (const { t } of indexed) {
    const next = aggregateTradeToCandle(current, t, bucketMs);
    if (!current || next.time > current.time) {
      candles.push(next);
    } else {
      candles[candles.length - 1] = next;
    }
    current = next;
  }

  return candles;
}

/**
 * Agregator streaming untuk menyintesis kline 1s live menjadi bucket lebih besar (5s/15s/30s).
 * Menyimpan snapshot sub-bar per detik agar pembaruan volume kumulatif dalam 1s tidak terhitung ganda.
 */
export class SubBarStreamAggregator {
  private readonly bucketMs: number;
  private subBarsByTime = new Map<number, Candle>();
  private latestBucketTime = -1;

  constructor(bucketMs: number) {
    this.bucketMs = Number.isFinite(bucketMs) && bucketMs > 0 ? bucketMs : 1000;
  }

  public pushSubBar(subBar: Candle): Candle | null {
    if (
      !subBar ||
      !Number.isFinite(subBar.time) ||
      !Number.isFinite(subBar.open) ||
      !Number.isFinite(subBar.high) ||
      !Number.isFinite(subBar.low) ||
      !Number.isFinite(subBar.close)
    ) {
      return null;
    }

    const bucketTime = Math.floor(subBar.time / this.bucketMs) * this.bucketMs;
    if (bucketTime > this.latestBucketTime) {
      this.latestBucketTime = bucketTime;
    }

    this.subBarsByTime.set(subBar.time, { ...subBar });

    // Bersihkan sub-bar yang lebih tua dari 2 bucket untuk menjaga penggunaan memori tetap konstan O(1)
    const pruneBefore = this.latestBucketTime - this.bucketMs * 2;
    for (const ts of this.subBarsByTime.keys()) {
      if (ts < pruneBefore) {
        this.subBarsByTime.delete(ts);
      }
    }

    const bucketEnd = bucketTime + this.bucketMs;
    const inBucket: Candle[] = [];
    for (const bar of this.subBarsByTime.values()) {
      if (bar.time >= bucketTime && bar.time < bucketEnd) {
        inBucket.push(bar);
      }
    }

    const resampled = resampleCandlesToBucketMs(inBucket, this.bucketMs);
    return resampled[0] ?? null;
  }
}
