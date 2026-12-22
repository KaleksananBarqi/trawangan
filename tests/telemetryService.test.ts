import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import { TelemetryService } from '../src/lib/services/telemetryService';
import { UiClockService } from '../src/lib/services/uiClockService';

describe('Deep Real-Time Telemetry Module Unit Tests', () => {
  let telemetry: TelemetryService;
  const originalFetch = global.fetch;
  const originalWindow = (globalThis as any).window;
  const originalDocument = (globalThis as any).document;

  beforeEach(() => {
    telemetry = new TelemetryService();
  });

  afterEach(() => {
    telemetry.stop();
    global.fetch = originalFetch;
    if (originalWindow === undefined) delete (globalThis as any).window;
    else (globalThis as any).window = originalWindow;
    if (originalDocument === undefined) delete (globalThis as any).document;
    else (globalThis as any).document = originalDocument;
  });

  test('1. Initial State & Subscription: menerima snapshot telemetri awal', () => {
    const snap = telemetry.getSnapshot();
    assert.strictEqual(typeof snap.fps, 'number');
    assert.strictEqual(snap.memoryMb, null);
    assert.strictEqual(snap.packetDrops, 0);
    assert.strictEqual(snap.providerName, 'Binance');

    let receivedData: any = null;
    const unsub = telemetry.subscribe((data) => {
      receivedData = data;
    });

    assert.notStrictEqual(receivedData, null);
    assert.strictEqual(receivedData.providerName, 'Binance');

    unsub();
  });

  test('2. Provider Switching: mengubah nama provider target ping secara reaktif', () => {
    let currentProvider = '';
    const unsub = telemetry.subscribe((data) => {
      currentProvider = data.providerName;
    });

    telemetry.setActiveProvider('bitunix');
    assert.strictEqual(currentProvider, 'Bitunix');

    telemetry.setActiveProvider('hyperliquid');
    assert.strictEqual(currentProvider, 'Hyperliquid');

    telemetry.setActiveProvider('custom-dex');
    assert.strictEqual(currentProvider, 'Custom Feed');

    unsub();
  });

  test('3. Network Latency: mengukur RTT saat endpoint merespons dengan sukses', async () => {
    global.fetch = async () => {
      return new Response(JSON.stringify({}), { status: 200 });
    };

    await telemetry.measurePing();
    const snap = telemetry.getSnapshot();

    assert.strictEqual(snap.isOnline, true);
    assert.notStrictEqual(snap.latencyMs, null);
    assert.strictEqual(typeof snap.latencyMs, 'number');
    assert.ok((snap.latencyMs as number) >= 0);
  });

  test('4. Packet Drop & Offline Detection: menangani kegagalan jaringan atau timeout', async () => {
    global.fetch = async () => {
      throw new Error('Network Connection Aborted / Timeout');
    };

    const initialDrops = telemetry.getSnapshot().packetDrops;
    await telemetry.measurePing();
    const snap = telemetry.getSnapshot();

    assert.strictEqual(snap.isOnline, false);
    assert.strictEqual(snap.latencyMs, null);
    assert.strictEqual(snap.packetDrops, initialDrops + 1);
  });

  test('5. Memory Measurement: membaca heap atau memori proses tanpa fallback dummy', async () => {
    await telemetry.measureMemory();
    const snap = telemetry.getSnapshot();

    assert.ok(snap.memoryMb === null || (typeof snap.memoryMb === 'number' && snap.memoryMb > 0));
  });

  test('6. Unsubscribe Lifecycle: subscriber yang berhenti tidak lagi menerima event', () => {
    let callCount = 0;
    const unsub = telemetry.subscribe(() => {
      callCount++;
    });

    assert.strictEqual(callCount, 1);

    telemetry.setActiveProvider('bitunix');
    assert.strictEqual(callCount, 2);

    unsub();

    telemetry.setActiveProvider('binance');
    assert.strictEqual(callCount, 2);
  });

  const createMockDocument = (initialHidden: boolean) => {
    const listeners = new Map<string, Set<() => void>>();
    const mockDoc = {
      hidden: initialHidden,
      addEventListener: (ev: string, cb: () => void) => {
        if (!listeners.has(ev)) listeners.set(ev, new Set());
        listeners.get(ev)!.add(cb);
      },
      removeEventListener: (ev: string, cb: () => void) => {
        listeners.get(ev)?.delete(cb);
      },
    };
    return {
      listeners,
      mockDoc,
      setHidden(next: boolean) {
        mockDoc.hidden = next;
        listeners.get('visibilitychange')?.forEach((cb) => cb());
      },
    };
  };

  test('7. Visibility Guard & Cleanup: document.hidden menghentikan timer dan stop() melepas listener', () => {
    const env = createMockDocument(true);
    (globalThis as any).window = {};
    (globalThis as any).document = env.mockDoc;
    global.fetch = async () => new Response('{}', { status: 200 });

    telemetry.start();
    assert.strictEqual(telemetry.hasActiveTimers(), false);
    assert.strictEqual(env.listeners.get('visibilitychange')?.size, 1);

    // Kembali visible -> timer hidup
    env.setHidden(false);
    assert.strictEqual(telemetry.hasActiveTimers(), true);

    // Hidden lagi -> semua timer dihentikan
    env.setHidden(true);
    assert.strictEqual(telemetry.hasActiveTimers(), false);

    // stop() melepas listener tanpa leak
    telemetry.stop();
    assert.strictEqual(env.listeners.get('visibilitychange')?.size, 0);
  });

  test('8. Anti-Overlap Ping & Stream Activity Bypass', async () => {
    let fetchCalls = 0;
    let resolveFetch!: () => void;
    global.fetch = async () => {
      fetchCalls++;
      await new Promise<void>((resolve) => {
        resolveFetch = resolve;
      });
      return new Response('{}', { status: 200 });
    };

    const p1 = telemetry.measurePing();
    const p2 = telemetry.measurePing();
    assert.strictEqual(fetchCalls, 1, 'Request kedua harus ditahan saat ping pertama masih berjalan');
    resolveFetch();
    await Promise.all([p1, p2]);

    // Saat stream WS baru aktif, allowStreamBypass melewati HTTP ping
    telemetry.reportStreamActivity('binance');
    await telemetry.measurePing({ allowStreamBypass: true });
    assert.strictEqual(fetchCalls, 1, 'Ping periodik harus di-bypass saat WS baru menerima data');
  });

  test('9. UiClockService: satu timer bersama dan berhenti saat subscriber 0 atau hidden', () => {
    const env = createMockDocument(false);
    (globalThis as any).document = env.mockDoc;

    const clock = new UiClockService();
    const unsub1 = clock.subscribeSecond(() => {});
    const unsub2 = clock.subscribeMinute(() => {});
    assert.strictEqual(clock.hasActiveTimer(), true);
    assert.strictEqual(env.listeners.get('visibilitychange')?.size, 1);

    env.setHidden(true);
    assert.strictEqual(clock.hasActiveTimer(), false);

    env.setHidden(false);
    assert.strictEqual(clock.hasActiveTimer(), true);

    unsub1();
    assert.strictEqual(clock.hasActiveTimer(), true);
    unsub2();
    assert.strictEqual(clock.hasActiveTimer(), false);
    assert.strictEqual(env.listeners.get('visibilitychange')?.size, 0);
  });
});
