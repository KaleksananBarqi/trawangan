/**
 * SeriesCachePool - Pool Cache Seri & Kuotasi Terbatas (LRU + Budget Bar + Singleflight)
 *
 * Deep module in-process untuk menyatukan kebijakan kapasitas, eviksi LRU O(1),
 * akuntansi jumlah bar OHLCV lintas key, kadaluwarsa TTL, proteksi key aktif (pin),
 * serta deduplikasi request paralel (singleflight) bagi 8 modul provider/coordinator.
 */

export type SeriesCacheNamespace =
  | 'formula-leg'
  | 'formula-meta'
  | 'macro-component'
  | 'macro-series'
  | 'macro-meta'
  | 'pine-series'
  | 'hl-subminute'
  | 'ticker'
  | 'forming-bar'
  | 'cfd-quote'
  | 'mt5-last-bar';

export interface SeriesCachePolicy {
  /** Batas maksimum jumlah key di namespace ini (wajib > 0). */
  maxEntries: number;
  /** Batas maksimum total objek bar OHLCV lintas semua key di namespace ini (opsional, >= 0). */
  maxTotalBars?: number;
  /** TTL default dalam milidetik; undefined berarti tidak kadaluwarsa berdasarkan waktu. */
  ttlMs?: number;
  /** Fungsi penghitung jumlah bar dalam 1 entri (wajib bila maxTotalBars disetel). */
  measureBars?: (value: unknown) => number;
  /** Jika true, ikut dibersihkan saat flushWorkspaceEphemeralCaches() dipanggil. */
  evictOnWorkspaceSwitch?: boolean;
}

export interface SeriesCacheStats {
  entries: number;
  totalBars: number;
  hits: number;
  misses: number;
  evictions: number;
  inFlightCount: number;
}

export interface SeriesCacheGetOptions {
  now?: number;
  ttlMs?: number;
}

export interface SeriesCacheSetOptions {
  now?: number;
}

export interface SeriesCacheFetchOptions<T> {
  force?: boolean;
  now?: number;
  ttlMs?: number;
  shouldCache?: (value: T) => boolean;
}

export interface SeriesCachePool {
  registerNamespace(ns: SeriesCacheNamespace, policy: SeriesCachePolicy): void;
  get<T>(ns: SeriesCacheNamespace, key: string, options?: SeriesCacheGetOptions): T | undefined;
  set<T>(ns: SeriesCacheNamespace, key: string, value: T, options?: SeriesCacheSetOptions): void;
  getOrFetch<T>(
    ns: SeriesCacheNamespace,
    key: string,
    fetcher: () => Promise<T>,
    options?: SeriesCacheFetchOptions<T>
  ): Promise<T>;
  /** Lindungi key yang sedang disubscribe aktif dari eviksi LRU (ref-counted). */
  pin(ns: SeriesCacheNamespace, key: string): () => void;
  delete(ns: SeriesCacheNamespace, key: string): boolean;
  evictNamespace(ns: SeriesCacheNamespace): number;
  flushWorkspaceEphemeralCaches(): number;
  evictAll(): void;
  getStats(ns?: SeriesCacheNamespace): SeriesCacheStats;
}

interface CacheEntry {
  value: unknown;
  updatedAt: number;
  barCount: number;
}

interface NamespaceBucket {
  policy: SeriesCachePolicy;
  entries: Map<string, CacheEntry>;
  inFlight: Map<string, Promise<unknown>>;
  pins: Map<string, number>;
  totalBars: number;
  hits: number;
  misses: number;
  evictions: number;
}

function defaultShouldCache<T>(value: T): boolean {
  if (Array.isArray(value)) return value.length > 0;
  return value !== undefined && value !== null;
}

function measureArrayLength(value: unknown): number {
  return Array.isArray(value) ? value.length : 0;
}

function measureMacroComponents(value: unknown): number {
  if (!Array.isArray(value)) return 0;
  let total = 0;
  for (const item of value) {
    if (item && typeof item === 'object' && 'bars' in item) {
      const bars = (item as { bars?: unknown }).bars;
      if (Array.isArray(bars)) total += bars.length;
    }
  }
  return total;
}

function measureMacroSeries(value: unknown): number {
  if (!value || typeof value !== 'object') return 0;
  const bars = (value as { bars?: unknown }).bars;
  return Array.isArray(bars) ? bars.length : 0;
}

function measureMapSize(value: unknown): number {
  return value instanceof Map ? value.size : 0;
}

/**
 * Kebijakan default seluruh 11 namespace dengan total plafon keras 56,000 bar (~8.1 MB JS heap).
 */
export const DEFAULT_SERIES_CACHE_POLICIES: Record<SeriesCacheNamespace, SeriesCachePolicy> = {
  'formula-leg': {
    maxEntries: 24,
    maxTotalBars: 12_000,
    ttlMs: 12_000,
    measureBars: measureArrayLength,
    evictOnWorkspaceSwitch: true,
  },
  'formula-meta': {
    maxEntries: 32,
    evictOnWorkspaceSwitch: true,
  },
  'macro-component': {
    maxEntries: 8,
    maxTotalBars: 16_000,
    ttlMs: 15 * 60_000,
    measureBars: measureMacroComponents,
    evictOnWorkspaceSwitch: true,
  },
  'macro-series': {
    maxEntries: 16,
    maxTotalBars: 12_000,
    measureBars: measureMacroSeries,
    evictOnWorkspaceSwitch: false,
  },
  'macro-meta': {
    maxEntries: 32,
    evictOnWorkspaceSwitch: false,
  },
  'pine-series': {
    maxEntries: 24,
    maxTotalBars: 10_000,
    ttlMs: 60_000,
    measureBars: measureArrayLength,
    // Dibersihkan oleh P6 saat idle worker direclaim agar cache selaras siklus hidup worker
    evictOnWorkspaceSwitch: false,
  },
  'hl-subminute': {
    maxEntries: 8,
    maxTotalBars: 6_000,
    measureBars: measureMapSize,
    evictOnWorkspaceSwitch: true,
  },
  ticker: {
    maxEntries: 300,
    evictOnWorkspaceSwitch: false,
  },
  'forming-bar': {
    maxEntries: 64,
    evictOnWorkspaceSwitch: true,
  },
  'cfd-quote': {
    maxEntries: 128,
    evictOnWorkspaceSwitch: false,
  },
  'mt5-last-bar': {
    maxEntries: 64,
    evictOnWorkspaceSwitch: true,
  },
};

function validatePolicy(ns: SeriesCacheNamespace, policy: SeriesCachePolicy): void {
  if (!Number.isFinite(policy.maxEntries) || policy.maxEntries <= 0) {
    throw new RangeError(
      `[SeriesCachePool] maxEntries untuk namespace "${ns}" harus > 0.`
    );
  }
  if (policy.maxTotalBars !== undefined) {
    if (!Number.isFinite(policy.maxTotalBars) || policy.maxTotalBars < 0) {
      throw new RangeError(
        `[SeriesCachePool] maxTotalBars untuk namespace "${ns}" harus >= 0.`
      );
    }
    if (typeof policy.measureBars !== 'function') {
      throw new TypeError(
        `[SeriesCachePool] measureBars wajib disetel bila maxTotalBars aktif pada namespace "${ns}".`
      );
    }
  }
}

export function createSeriesCachePool(clock: () => number = () => Date.now()): SeriesCachePool {
  const buckets = new Map<SeriesCacheNamespace, NamespaceBucket>();

  function getBucket(ns: SeriesCacheNamespace): NamespaceBucket {
    const existing = buckets.get(ns);
    if (existing) return existing;
    const defaultPolicy = DEFAULT_SERIES_CACHE_POLICIES[ns];
    if (!defaultPolicy) {
      throw new RangeError(`[SeriesCachePool] Namespace tidak dikenal: "${ns}".`);
    }
    const created: NamespaceBucket = {
      policy: { ...defaultPolicy },
      entries: new Map(),
      inFlight: new Map(),
      pins: new Map(),
      totalBars: 0,
      hits: 0,
      misses: 0,
      evictions: 0,
    };
    buckets.set(ns, created);
    return created;
  }

  function isOverCapacity(bucket: NamespaceBucket): boolean {
    if (bucket.entries.size > bucket.policy.maxEntries) return true;
    if (
      bucket.policy.maxTotalBars !== undefined &&
      bucket.totalBars > bucket.policy.maxTotalBars
    ) {
      return true;
    }
    return false;
  }

  function evictIfNeeded(ns: SeriesCacheNamespace, bucket: NamespaceBucket): void {
    if (!isOverCapacity(bucket)) return;

    // Satu lintasan penuh dari LRU (depan Map) ke MRU tanpa alokasi array tambahan;
    // iterasi keys() pada Map JavaScript aman menghapus entri yang sedang dikunjungi.
    for (const key of bucket.entries.keys()) {
      if (!isOverCapacity(bucket)) break;
      if ((bucket.pins.get(key) ?? 0) > 0) continue;
      if (bucket.inFlight.has(key)) continue;

      const entry = bucket.entries.get(key);
      if (!entry) continue;
      bucket.entries.delete(key);
      bucket.totalBars = Math.max(0, bucket.totalBars - entry.barCount);
      bucket.evictions += 1;
    }

    if (isOverCapacity(bucket)) {
      console.warn(
        `[SeriesCachePool] Namespace "${ns}" masih melebihi batas (entries=${bucket.entries.size}/${bucket.policy.maxEntries}, bars=${bucket.totalBars}/${bucket.policy.maxTotalBars ?? '∞'}) karena semua kandidat sedang di-pin atau in-flight.`
      );
    }
  }

  function removeEntry(bucket: NamespaceBucket, key: string): boolean {
    const entry = bucket.entries.get(key);
    if (!entry) return false;
    bucket.entries.delete(key);
    bucket.totalBars = Math.max(0, bucket.totalBars - entry.barCount);
    return true;
  }

  return {
    registerNamespace(ns: SeriesCacheNamespace, policy: SeriesCachePolicy): void {
      validatePolicy(ns, policy);
      const existing = buckets.get(ns);
      if (!existing) {
        buckets.set(ns, {
          policy: { ...policy },
          entries: new Map(),
          inFlight: new Map(),
          pins: new Map(),
          totalBars: 0,
          hits: 0,
          misses: 0,
          evictions: 0,
        });
        return;
      }

      existing.policy = { ...policy };
      let recalculatedBars = 0;
      for (const entry of existing.entries.values()) {
        entry.barCount = policy.measureBars ? Math.max(0, policy.measureBars(entry.value)) : 0;
        recalculatedBars += entry.barCount;
      }
      existing.totalBars = recalculatedBars;
      evictIfNeeded(ns, existing);
    },

    get<T>(
      ns: SeriesCacheNamespace,
      key: string,
      options?: SeriesCacheGetOptions
    ): T | undefined {
      const bucket = getBucket(ns);
      const entry = bucket.entries.get(key);
      if (!entry) {
        bucket.misses += 1;
        return undefined;
      }

      const effectiveTtl = options?.ttlMs ?? bucket.policy.ttlMs;
      if (effectiveTtl !== undefined) {
        const now = options?.now ?? clock();
        if (now - entry.updatedAt >= effectiveTtl) {
          removeEntry(bucket, key);
          bucket.misses += 1;
          return undefined;
        }
      }

      // Promosi LRU O(1): hapus lalu sisipkan ulang agar berada di akhir urutan iterasi Map
      bucket.entries.delete(key);
      bucket.entries.set(key, entry);
      bucket.hits += 1;
      return entry.value as T;
    },

    set<T>(
      ns: SeriesCacheNamespace,
      key: string,
      value: T,
      options?: SeriesCacheSetOptions
    ): void {
      const bucket = getBucket(ns);
      const barCount = bucket.policy.measureBars
        ? Math.max(0, bucket.policy.measureBars(value))
        : 0;
      const updatedAt = options?.now ?? clock();

      const existing = bucket.entries.get(key);
      if (existing) {
        bucket.totalBars = Math.max(0, bucket.totalBars - existing.barCount);
        bucket.entries.delete(key);
      }

      bucket.entries.set(key, { value, updatedAt, barCount });
      bucket.totalBars += barCount;
      evictIfNeeded(ns, bucket);
    },

    async getOrFetch<T>(
      ns: SeriesCacheNamespace,
      key: string,
      fetcher: () => Promise<T>,
      options?: SeriesCacheFetchOptions<T>
    ): Promise<T> {
      const bucket = getBucket(ns);
      const force = options?.force ?? false;

      if (!force) {
        const cached = this.get<T>(ns, key, { now: options?.now, ttlMs: options?.ttlMs });
        if (cached !== undefined) return cached;

        const existingFlight = bucket.inFlight.get(key);
        if (existingFlight) return existingFlight as Promise<T>;
      }

      const shouldCache = options?.shouldCache ?? defaultShouldCache;
      let promise: Promise<T> | undefined;
      const flight = (async () => {
        try {
          const value = await fetcher();
          if (shouldCache(value)) {
            this.set(ns, key, value, { now: options?.now });
          }
          return value;
        } finally {
          if (promise && bucket.inFlight.get(key) === promise) {
            bucket.inFlight.delete(key);
          }
        }
      })();
      promise = flight;

      bucket.inFlight.set(key, flight);
      return flight;
    },

    pin(ns: SeriesCacheNamespace, key: string): () => void {
      const bucket = getBucket(ns);
      bucket.pins.set(key, (bucket.pins.get(key) ?? 0) + 1);
      let released = false;

      return () => {
        if (released) return;
        released = true;
        const current = bucket.pins.get(key) ?? 0;
        if (current <= 1) {
          bucket.pins.delete(key);
          evictIfNeeded(ns, bucket);
        } else {
          bucket.pins.set(key, current - 1);
        }
      };
    },

    delete(ns: SeriesCacheNamespace, key: string): boolean {
      const bucket = getBucket(ns);
      return removeEntry(bucket, key);
    },

    evictNamespace(ns: SeriesCacheNamespace): number {
      const bucket = buckets.get(ns);
      if (!bucket) return 0;
      const removed = bucket.entries.size;
      bucket.entries.clear();
      bucket.totalBars = 0;
      bucket.evictions += removed;
      return removed;
    },

    flushWorkspaceEphemeralCaches(): number {
      let totalRemoved = 0;
      for (const bucket of buckets.values()) {
        if (!bucket.policy.evictOnWorkspaceSwitch) continue;
        // Hormati key yang masih aktif di-pin (mis. subscription sub-minute di sel aktif)
        const keysSnapshot = Array.from(bucket.entries.keys());
        for (const key of keysSnapshot) {
          if ((bucket.pins.get(key) ?? 0) > 0) continue;
          if (removeEntry(bucket, key)) {
            bucket.evictions += 1;
            totalRemoved += 1;
          }
        }
      }
      return totalRemoved;
    },

    evictAll(): void {
      for (const bucket of buckets.values()) {
        const removed = bucket.entries.size;
        bucket.entries.clear();
        bucket.totalBars = 0;
        bucket.evictions += removed;
      }
    },

    getStats(ns?: SeriesCacheNamespace): SeriesCacheStats {
      if (ns !== undefined) {
        const bucket = getBucket(ns);
        return {
          entries: bucket.entries.size,
          totalBars: bucket.totalBars,
          hits: bucket.hits,
          misses: bucket.misses,
          evictions: bucket.evictions,
          inFlightCount: bucket.inFlight.size,
        };
      }

      const agg: SeriesCacheStats = {
        entries: 0,
        totalBars: 0,
        hits: 0,
        misses: 0,
        evictions: 0,
        inFlightCount: 0,
      };
      for (const bucket of buckets.values()) {
        agg.entries += bucket.entries.size;
        agg.totalBars += bucket.totalBars;
        agg.hits += bucket.hits;
        agg.misses += bucket.misses;
        agg.evictions += bucket.evictions;
        agg.inFlightCount += bucket.inFlight.size;
      }
      return agg;
    },
  };
}

/** Singleton global yang sudah meregistrasikan seluruh 11 namespace dengan kebijakan default. */
export const sharedSeriesCachePool: SeriesCachePool = (() => {
  const pool = createSeriesCachePool();
  for (const [ns, policy] of Object.entries(DEFAULT_SERIES_CACHE_POLICIES) as Array<
    [SeriesCacheNamespace, SeriesCachePolicy]
  >) {
    pool.registerNamespace(ns, policy);
  }
  return pool;
})();
