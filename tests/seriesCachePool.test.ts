import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createSeriesCachePool,
  DEFAULT_SERIES_CACHE_POLICIES,
  sharedSeriesCachePool,
  type SeriesCacheNamespace,
} from '../src/lib/services/seriesCachePool';

describe('SeriesCachePool', () => {
  test('menolak konfigurasi namespace tidak valid (maxEntries <= 0, maxTotalBars < 0, atau tanpa measureBars)', () => {
    const pool = createSeriesCachePool();
    assert.throws(
      () => pool.registerNamespace('formula-leg', { maxEntries: 0 }),
      RangeError
    );
    assert.throws(
      () => pool.registerNamespace('formula-leg', { maxEntries: -2 }),
      RangeError
    );
    assert.throws(
      () => pool.registerNamespace('formula-leg', { maxEntries: 4, maxTotalBars: -1 }),
      RangeError
    );
    assert.throws(
      () => pool.registerNamespace('formula-leg', { maxEntries: 4, maxTotalBars: 100 }),
      TypeError
    );
  });

  test('melakukan eviksi LRU berdasarkan maxEntries dan mempromosikan entri saat get()', () => {
    const pool = createSeriesCachePool();
    pool.registerNamespace('ticker', { maxEntries: 3 });

    pool.set('ticker', 'A', { price: 1 });
    pool.set('ticker', 'B', { price: 2 });
    pool.set('ticker', 'C', { price: 3 });

    // Akses A agar A menjadi MRU; B menjadi LRU berikutnya
    assert.deepEqual(pool.get('ticker', 'A'), { price: 1 });

    pool.set('ticker', 'D', { price: 4 });

    assert.equal(pool.get('ticker', 'B'), undefined);
    assert.deepEqual(pool.get('ticker', 'A'), { price: 1 });
    assert.deepEqual(pool.get('ticker', 'C'), { price: 3 });
    assert.deepEqual(pool.get('ticker', 'D'), { price: 4 });

    const stats = pool.getStats('ticker');
    assert.equal(stats.entries, 3);
    assert.equal(stats.evictions, 1);
    assert.equal(stats.hits, 4);
    assert.equal(stats.misses, 1);
  });

  test('melakukan eviksi LRU berdasarkan maxTotalBars dan menjaga akuntansi totalBars saat overwrite', () => {
    const pool = createSeriesCachePool();
    pool.registerNamespace('formula-leg', {
      maxEntries: 10,
      maxTotalBars: 10,
      measureBars: (v) => (Array.isArray(v) ? v.length : 0),
    });

    pool.set('formula-leg', 'k1', [1, 2, 3, 4]); // 4 bar
    pool.set('formula-leg', 'k2', [1, 2, 3, 4]); // 8 bar
    assert.equal(pool.getStats('formula-leg').totalBars, 8);

    // Overwrite k1 dengan ukuran berbeda (2 bar -> total 6 bar)
    pool.set('formula-leg', 'k1', [1, 2]);
    assert.equal(pool.getStats('formula-leg').totalBars, 6);

    // Tambah k3 (7 bar -> sementara 13 bar) -> k2 (LRU, 4 bar) harus ter-evict -> sisa 9 bar
    pool.set('formula-leg', 'k3', [1, 2, 3, 4, 5, 6, 7]);
    assert.equal(pool.get('formula-leg', 'k2'), undefined);
    assert.deepEqual(pool.get('formula-leg', 'k1'), [1, 2]);
    assert.equal(pool.get<number[]>('formula-leg', 'k3')?.length, 7);
    assert.equal(pool.getStats('formula-leg').totalBars, 9);
    assert.equal(pool.getStats('formula-leg').evictions, 1);
  });

  test('melindungi key yang di-pin dari eviksi LRU dan langsung mengevict saat unpin()', () => {
    const originalWarn = console.warn;
    console.warn = () => {};
    try {
      const pool = createSeriesCachePool();
      pool.registerNamespace('hl-subminute', {
        maxEntries: 2,
        maxTotalBars: 10,
        measureBars: (v) => (v instanceof Map ? v.size : 0),
      });

      const unpinA = pool.pin('hl-subminute', 'A');
      const unpinA2 = pool.pin('hl-subminute', 'A'); // ref-counted
      pool.set('hl-subminute', 'A', new Map([[1, 'a']]));
      pool.set('hl-subminute', 'B', new Map([[1, 'b']]));
      pool.set('hl-subminute', 'C', new Map([[1, 'c']]));

      // A di-pin sehingga B (LRU non-pinned) yang ter-evict
      assert.ok(pool.get('hl-subminute', 'A'));
      assert.equal(pool.get('hl-subminute', 'B'), undefined);
      assert.ok(pool.get('hl-subminute', 'C'));

      // Pin C dan D lalu masukkan D -> tidak boleh infinite loop
      const unpinC = pool.pin('hl-subminute', 'C');
      const unpinD = pool.pin('hl-subminute', 'D');
      pool.set('hl-subminute', 'D', new Map([[1, 'd']]));
      assert.equal(pool.getStats('hl-subminute').entries, 3);

      // Melepas hanya 1 ref A belum mengizinkan A di-evict
      unpinA();
      assert.equal(pool.getStats('hl-subminute').entries, 3);

      // Melepas ref ke-2 A memicu eviksi tertunda karena kapasitas berlebih
      unpinA2();
      assert.equal(pool.getStats('hl-subminute').entries, 2);
      assert.equal(pool.get('hl-subminute', 'A'), undefined);
      assert.ok(pool.get('hl-subminute', 'C'));
      assert.ok(pool.get('hl-subminute', 'D'));

      // Idempotent unpin
      unpinA2();
      unpinC();
      unpinD();
      assert.equal(pool.getStats('hl-subminute').entries, 2);
    } finally {
      console.warn = originalWarn;
    }
  });

  test('menghormati TTL default maupun override ttlMs per panggilan dengan jam injeksi', () => {
    let nowMs = 1_000;
    const pool = createSeriesCachePool(() => nowMs);
    pool.registerNamespace('pine-series', {
      maxEntries: 10,
      maxTotalBars: 1000,
      ttlMs: 60_000,
      measureBars: (v) => (Array.isArray(v) ? v.length : 0),
    });

    pool.set('pine-series', 'BTC:15m', [1, 2, 3]);
    nowMs = 10_000;
    // Masih valid terhadap TTL default 60s
    assert.deepEqual(pool.get('pine-series', 'BTC:15m'), [1, 2, 3]);
    // Expired terhadap override TTL 5s (contoh sub-menit)
    assert.equal(pool.get('pine-series', 'BTC:15m', { ttlMs: 5_000 }), undefined);
    // Entri yang expired ikut terhapus dan totalBars kembali 0
    assert.equal(pool.getStats('pine-series').entries, 0);
    assert.equal(pool.getStats('pine-series').totalBars, 0);
  });

  test('getOrFetch menggabungkan panggilan paralel (singleflight) dan tidak men-cache error atau array kosong', async () => {
    const pool = createSeriesCachePool();
    pool.registerNamespace('pine-series', {
      maxEntries: 10,
      ttlMs: 60_000,
    });

    let resolveFetch!: (val: number[]) => void;
    let fetchCalls = 0;
    const fetcher = () => {
      fetchCalls += 1;
      return new Promise<number[]>((resolve) => {
        resolveFetch = resolve;
      });
    };

    const p1 = pool.getOrFetch('pine-series', 'ETH:1h', fetcher);
    const p2 = pool.getOrFetch('pine-series', 'ETH:1h', fetcher);
    const p3 = pool.getOrFetch('pine-series', 'ETH:1h', fetcher);
    const p4 = pool.getOrFetch('pine-series', 'ETH:1h', fetcher);
    const p5 = pool.getOrFetch('pine-series', 'ETH:1h', fetcher);

    assert.equal(pool.getStats('pine-series').inFlightCount, 1);
    resolveFetch([10, 20, 30]);

    const results = await Promise.all([p1, p2, p3, p4, p5]);
    assert.equal(fetchCalls, 1);
    assert.deepEqual(results, [
      [10, 20, 30],
      [10, 20, 30],
      [10, 20, 30],
      [10, 20, 30],
      [10, 20, 30],
    ]);
    assert.equal(pool.getStats('pine-series').inFlightCount, 0);

    // Array kosong tidak di-cache secara default
    await pool.getOrFetch('pine-series', 'EMPTY:1h', async () => [] as number[]);
    assert.equal(pool.get('pine-series', 'EMPTY:1h'), undefined);

    // Rejection tidak mengunci inFlight dan tidak men-cache
    await assert.rejects(
      () =>
        pool.getOrFetch('pine-series', 'FAIL:1h', async () => {
          throw new Error('network down');
        }),
      /network down/
    );
    assert.equal(pool.getStats('pine-series').inFlightCount, 0);

    const recovered = await pool.getOrFetch('pine-series', 'FAIL:1h', async () => [99]);
    assert.deepEqual(recovered, [99]);
    assert.deepEqual(pool.get('pine-series', 'FAIL:1h'), [99]);
  });

  test('evictNamespace hanya mengosongkan namespace target dan flushWorkspaceEphemeralCaches hanya menyentuh yang bertanda efemeral', () => {
    const pool = createSeriesCachePool();
    pool.registerNamespace('formula-leg', { maxEntries: 5, evictOnWorkspaceSwitch: true });
    pool.registerNamespace('macro-component', { maxEntries: 5, evictOnWorkspaceSwitch: true });
    pool.registerNamespace('macro-series', { maxEntries: 5, evictOnWorkspaceSwitch: false });
    pool.registerNamespace('pine-series', { maxEntries: 5, evictOnWorkspaceSwitch: false });
    pool.registerNamespace('ticker', { maxEntries: 5, evictOnWorkspaceSwitch: false });

    pool.set('formula-leg', 'f1', [1]);
    pool.set('macro-component', 'm1', [2]);
    pool.set('macro-series', 'ms1', [3]);
    pool.set('pine-series', 'p1', [4]);
    pool.set('ticker', 't1', { p: 5 });

    const flushed = pool.flushWorkspaceEphemeralCaches();
    assert.equal(flushed, 2);
    assert.equal(pool.get('formula-leg', 'f1'), undefined);
    assert.equal(pool.get('macro-component', 'm1'), undefined);
    assert.deepEqual(pool.get('macro-series', 'ms1'), [3]);
    assert.deepEqual(pool.get('pine-series', 'p1'), [4]);
    assert.deepEqual(pool.get('ticker', 't1'), { p: 5 });

    const pineRemoved = pool.evictNamespace('pine-series');
    assert.equal(pineRemoved, 1);
    assert.equal(pool.get('pine-series', 'p1'), undefined);
    assert.deepEqual(pool.get('ticker', 't1'), { p: 5 });

    pool.evictAll();
    assert.equal(pool.getStats().entries, 0);
    assert.equal(pool.getStats().totalBars, 0);
  });

  test('sharedSeriesCachePool mendaftarkan seluruh 11 namespace dengan plafon tepat 56,000 bar', () => {
    const namespaces = Object.keys(DEFAULT_SERIES_CACHE_POLICIES) as SeriesCacheNamespace[];
    assert.equal(namespaces.length, 11);

    const totalBarBudget = namespaces.reduce(
      (sum, ns) => sum + (DEFAULT_SERIES_CACHE_POLICIES[ns].maxTotalBars ?? 0),
      0
    );
    assert.equal(totalBarBudget, 56_000);
    assert.equal(DEFAULT_SERIES_CACHE_POLICIES['pine-series'].evictOnWorkspaceSwitch, false);
    assert.equal(DEFAULT_SERIES_CACHE_POLICIES['macro-series'].evictOnWorkspaceSwitch, false);
    assert.equal(DEFAULT_SERIES_CACHE_POLICIES['macro-meta'].evictOnWorkspaceSwitch, false);
    assert.equal(DEFAULT_SERIES_CACHE_POLICIES['hl-subminute'].evictOnWorkspaceSwitch, true);
    assert.equal(DEFAULT_SERIES_CACHE_POLICIES['formula-leg'].evictOnWorkspaceSwitch, true);
    assert.equal(DEFAULT_SERIES_CACHE_POLICIES['macro-component'].evictOnWorkspaceSwitch, true);

    const stats = sharedSeriesCachePool.getStats();
    assert.ok(stats.entries >= 0);
  });

  test('soak test multi-namespace menjaga plafon keras <= 56,000 bar dengan eviksi aktif', () => {
    const pool = createSeriesCachePool();
    const makeBars = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        time: i * 60_000,
        open: 100,
        high: 101,
        low: 99,
        close: 100.5,
      }));

    // 30 simbol × 4 timeframe di pine-series (600 bar per entri -> mentah 72,000 bar)
    for (let s = 0; s < 30; s++) {
      for (const tf of ['1m', '5m', '15m', '1h']) {
        pool.set('pine-series', `binance:SYM${s}:${tf}`, makeBars(600));
      }
    }

    // 10 koin di hl-subminute (1,000 bar per key -> mentah 10,000 bar)
    for (let c = 0; c < 10; c++) {
      const m = new Map<number, { time: number }>();
      for (let b = 0; b < 1000; b++) m.set(b, { time: b });
      pool.set('hl-subminute', `COIN${c}:5000`, m);
    }

    // 10 formula di formula-leg (1,500 bar per leg -> mentah 15,000 bar)
    for (let f = 0; f < 10; f++) {
      pool.set('formula-leg', `binance:F${f}:1h:500`, makeBars(1500));
    }

    // 6 macro index di macro-component & macro-series
    for (let i = 0; i < 6; i++) {
      pool.set('macro-component', `1h:${i}`, [
        { symbol: 'BTC', bars: makeBars(2000) },
        { symbol: 'ETH', bars: makeBars(2000) },
      ]);
      pool.set('macro-series', `IDX${i}:1h`, { updatedAt: Date.now(), bars: makeBars(2500) });
    }

    const stats = pool.getStats();
    assert.ok(stats.totalBars <= 56_000, `totalBars melebihi plafon: ${stats.totalBars}`);
    assert.ok(stats.evictions > 0, 'Harus terjadi eviksi LRU saat soak test');
    assert.ok(pool.getStats('pine-series').totalBars <= 10_000);
    assert.ok(pool.getStats('hl-subminute').totalBars <= 6_000);
    assert.ok(pool.getStats('formula-leg').totalBars <= 12_000);
    assert.ok(pool.getStats('macro-component').totalBars <= 16_000);
    assert.ok(pool.getStats('macro-series').totalBars <= 12_000);
  });
});
