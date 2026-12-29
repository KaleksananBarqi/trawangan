import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { createWsHeartbeat } from '../src/lib/services/streamHealthGuard';

interface FakeTimer {
  id: number;
  fn: () => void;
  intervalMs: number;
  cleared: boolean;
}

function withFakeEnv(fn: (ctx: {
  intervals: FakeTimer[];
  fireAllIntervals: () => void;
  setVisibility: (state: 'visible' | 'hidden') => void;
  listenerCount: (type: string) => number;
}) => void) {
  const prevDoc = (globalThis as any).document;
  const prevSetInterval = globalThis.setInterval;
  const prevClearInterval = globalThis.clearInterval;

  let visibilityState: 'visible' | 'hidden' = 'visible';
  const docListeners = new Map<string, Set<() => void>>();
  const intervals: FakeTimer[] = [];
  let nextId = 1;

  (globalThis as any).document = {
    get visibilityState() {
      return visibilityState;
    },
    get hidden() {
      return visibilityState === 'hidden';
    },
    addEventListener(type: string, cb: () => void) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type)!.add(cb);
    },
    removeEventListener(type: string, cb: () => void) {
      docListeners.get(type)?.delete(cb);
    },
  };

  globalThis.setInterval = ((cb: () => void, ms?: number) => {
    const entry: FakeTimer = { id: nextId++, fn: cb, intervalMs: ms ?? 0, cleared: false };
    intervals.push(entry);
    return entry.id as any;
  }) as typeof setInterval;

  globalThis.clearInterval = ((id: any) => {
    const entry = intervals.find((t) => t.id === id);
    if (entry) entry.cleared = true;
  }) as typeof clearInterval;

  try {
    fn({
      intervals,
      fireAllIntervals: () => {
        for (const t of [...intervals]) {
          if (!t.cleared) t.fn();
        }
      },
      setVisibility: (state) => {
        visibilityState = state;
        docListeners.get('visibilitychange')?.forEach((cb) => cb());
      },
      listenerCount: (type) => docListeners.get(type)?.size ?? 0,
    });
  } finally {
    (globalThis as any).document = prevDoc;
    globalThis.setInterval = prevSetInterval;
    globalThis.clearInterval = prevClearInterval;
  }
}

describe('createWsHeartbeat (Feed Connection Guard)', () => {
  test('mengirim ping sesuai interval dan memicu onStale saat pongTimeoutMs terlewati', () => {
    withFakeEnv(({ intervals, fireAllIntervals }) => {
      let nowMs = 1_000;
      const sent: string[] = [];
      const staleReasons: string[] = [];

      const hb = createWsHeartbeat({
        pingIntervalMs: 10_000,
        buildPingFrame: (t) => JSON.stringify({ op: 'ping', ts: t }),
        pongTimeoutMs: 5_000,
        staleMs: 25_000,
        now: () => nowMs,
        onStale: (reason) => staleReasons.push(reason),
      });

      hb.start((frame) => sent.push(frame));
      const pingTimer = intervals.find((t) => t.intervalMs === 10_000);
      const watchdogTimer = intervals.find((t) => t.intervalMs === 3_000);
      assert.ok(pingTimer, 'Harus membuat ping timer 10_000ms');
      assert.ok(watchdogTimer, 'Harus membuat watchdog timer 3_000ms');

      nowMs = 11_000;
      pingTimer.fn();
      assert.deepStrictEqual(sent, [JSON.stringify({ op: 'ping', ts: 11_000 })]);

      // Pong diterima sebelum batas timeout -> tidak stale
      nowMs = 13_000;
      hb.markFrame();
      watchdogTimer.fn();
      assert.strictEqual(staleReasons.length, 0);

      // Ping berikutnya tidak dibalas selama >= 5_000ms -> stale!
      nowMs = 21_000;
      pingTimer.fn();
      nowMs = 26_000;
      watchdogTimer.fn();
      assert.strictEqual(staleReasons.length, 1);
      assert.match(staleReasons[0], /pong|ping/i);

      // Setelah onStale, timer tidak boleh terus menembak
      fireAllIntervals();
      assert.strictEqual(staleReasons.length, 1);
      hb.stop();
    });
  });

  test('memicu onStale saat data kline diam melewati staleMs dan reset saat markData dipanggil', () => {
    withFakeEnv(({ intervals }) => {
      let nowMs = 10_000;
      const staleReasons: string[] = [];

      const hb = createWsHeartbeat({
        staleMs: 20_000,
        now: () => nowMs,
        onStale: (reason) => staleReasons.push(reason),
      });

      hb.start(() => {});
      assert.strictEqual(intervals.length, 1, 'Tanpa pingIntervalMs hanya ada watchdog timer');
      const watchdog = intervals[0];

      nowMs = 25_000;
      hb.markData();
      nowMs = 44_999;
      watchdog.fn();
      assert.strictEqual(staleReasons.length, 0);

      nowMs = 45_000;
      watchdog.fn();
      assert.strictEqual(staleReasons.length, 1);
      assert.match(staleReasons[0], /20000/);
      hb.stop();
    });
  });

  test('menjeda ping & evaluasi stall saat hidden, lalu memberi grace window saat kembali visible', () => {
    withFakeEnv(({ intervals, setVisibility, listenerCount }) => {
      let nowMs = 1_000;
      const sent: string[] = [];
      const staleReasons: string[] = [];

      const hb = createWsHeartbeat({
        pingIntervalMs: 10_000,
        buildPingFrame: () => '{"op":"ping"}',
        pongTimeoutMs: 5_000,
        staleMs: 25_000,
        now: () => nowMs,
        onStale: (reason) => staleReasons.push(reason),
      });

      hb.start((frame) => sent.push(frame));
      assert.strictEqual(listenerCount('visibilitychange'), 1);
      const pingTimer = intervals.find((t) => t.intervalMs === 10_000)!;
      const watchdog = intervals.find((t) => t.intervalMs === 3_000)!;

      // Tab hidden selama 120 detik: tidak boleh mengirim ping atau memicu onStale
      setVisibility('hidden');
      nowMs += 120_000;
      pingTimer.fn();
      watchdog.fn();
      assert.strictEqual(sent.length, 0, 'Tidak boleh mengirim ping saat hidden');
      assert.strictEqual(staleReasons.length, 0, 'Tidak boleh memicu onStale saat hidden');

      // Kembali visible: grace window menyegarkan timestamp agar tidak memicu badai reconnect palsu
      setVisibility('visible');
      watchdog.fn();
      assert.strictEqual(staleReasons.length, 0, 'Grace window harus mencegah false stale saat bangun');

      // Jika tetap mati melewati staleMs setelah bangun, baru lapor stale
      nowMs += 25_000;
      watchdog.fn();
      assert.strictEqual(staleReasons.length, 1);
      assert.strictEqual(listenerCount('visibilitychange'), 0);
    });
  });

  test('melewati cek stall saat isMarketOpen mengembalikan false dan stop() bersifat idempoten', () => {
    withFakeEnv(({ intervals, listenerCount }) => {
      let nowMs = 1_000;
      let marketOpen = false;
      const staleReasons: string[] = [];

      const hb = createWsHeartbeat({
        staleMs: 10_000,
        now: () => nowMs,
        isMarketOpen: () => marketOpen,
        onStale: (reason) => staleReasons.push(reason),
      });

      hb.start(() => {});
      const watchdog = intervals[0];
      nowMs = 60_000;
      watchdog.fn();
      assert.strictEqual(staleReasons.length, 0, 'Saat pasar tutup, stale tidak boleh dipicu');

      marketOpen = true;
      nowMs = 65_000;
      watchdog.fn();
      assert.strictEqual(staleReasons.length, 0, 'Timestamp disegarkan saat pasar tutup');

      // stop() idempoten: membersihkan seluruh timer & listener, 0 callback sesudahnya
      hb.stop();
      hb.stop();
      assert.strictEqual(watchdog.cleared, true);
      assert.strictEqual(listenerCount('visibilitychange'), 0);

      nowMs = 999_999;
      watchdog.fn();
      assert.strictEqual(staleReasons.length, 0);
    });
  });

  test('memanggil onStale bila send() melempar error saat ping', () => {
    withFakeEnv(({ intervals }) => {
      const staleReasons: string[] = [];
      const hb = createWsHeartbeat({
        pingIntervalMs: 5_000,
        buildPingFrame: () => '{"op":"ping"}',
        staleMs: 25_000,
        onStale: (reason) => staleReasons.push(reason),
      });

      hb.start(() => {
        throw new Error('socket closed');
      });

      const pingTimer = intervals.find((t) => t.intervalMs === 5_000)!;
      pingTimer.fn();
      assert.strictEqual(staleReasons.length, 1);
      assert.match(staleReasons[0], /ping/i);
      hb.stop();
    });
  });
});
