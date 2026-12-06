import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { ActiveInstrumentContext } from '../src/lib/services/activeInstrumentContext';

function createFakeContextHarness(initial?: {
  symbol?: string;
  providerId?: string;
  timeframe?: any;
}) {
  const events: string[] = [];
  const logs: Array<{ message: string; level?: string }> = [];
  const persistedProviders: string[] = [];
  const contextProviders: string[] = [];
  const telemetryProviders: string[] = [];
  const subMinuteFallbacks: Array<{ timeframe: string; providerId: string }> = [];

  const ctx = new ActiveInstrumentContext({
    initialState: {
      symbol: initial?.symbol ?? 'BTCUSDT',
      providerId: initial?.providerId ?? 'binance',
      timeframe: initial?.timeframe ?? '1m',
    },
    flushDrawings: async () => {
      events.push('flushDrawings');
    },
    marketFeed: {
      setActiveProvider: async (id: string) => {
        persistedProviders.push(id);
        events.push(`marketFeed.setActiveProvider:${id}`);
      },
      setActiveProviderContext: (id: string) => {
        contextProviders.push(id);
        events.push(`marketFeed.setActiveProviderContext:${id}`);
      },
    },
    telemetry: {
      setActiveProvider: (id: string) => {
        telemetryProviders.push(id);
        events.push(`telemetry.setActiveProvider:${id}`);
      },
    },
    onSubMinuteFallback: (tf, pId) => {
      subMinuteFallbacks.push({ timeframe: String(tf), providerId: pId });
      events.push(`subMinuteFallback:${tf}:${pId}`);
    },
    onLog: (message, level) => {
      logs.push({ message, level });
    },
    onBreadcrumb: (cat, msg) => {
      events.push(`breadcrumb:${cat}:${msg}`);
    },
  });

  return {
    ctx,
    events,
    logs,
    persistedProviders,
    contextProviders,
    telemetryProviders,
    subMinuteFallbacks,
  };
}

describe('ActiveInstrumentContext Deep Module (#275)', () => {
  test('1. flushDrawings selalu berjalan satu kali per transisi dengan urutan invariant yang ketat', async () => {
    const h = createFakeContextHarness({ symbol: 'BTCUSDT', providerId: 'binance', timeframe: '15m' });

    await h.ctx.switchSymbol('bybit:ETHUSDT');
    assert.equal(
      h.events.filter((e) => e === 'flushDrawings').length,
      1,
      'switchSymbol + pindah provider hanya mem-flush drawings 1 kali'
    );
    const flushProvIdx = h.events.indexOf('flushDrawings');
    const provPersistIdx = h.events.indexOf('marketFeed.setActiveProvider:bybit');
    assert.ok(flushProvIdx >= 0 && provPersistIdx > flushProvIdx, 'flushDrawings wajib mendahului setActiveProvider');

    h.events.length = 0;
    await h.ctx.syncActiveCell({ symbol: 'SOLUSDT', providerId: 'hyperliquid', timeframe: '5m' });
    assert.equal(h.events[0], 'flushDrawings', 'syncActiveCell wajib mem-flush drawings sebelum mengganti konteks sel');
    assert.ok(h.events.includes('marketFeed.setActiveProviderContext:hyperliquid'));
    assert.ok(h.events.includes('telemetry.setActiveProvider:hyperliquid'));
    assert.equal(h.ctx.getState().symbol, 'SOLUSDT');
    assert.equal(h.ctx.getState().providerId, 'hyperliquid');

    // syncActiveCell menormalisasi simbol prefiks (mis. indeks makro) lewat InstrumentIdentity
    h.events.length = 0;
    await h.ctx.syncActiveCell({ symbol: 'CRYPTOCAP:TOTAL' });
    assert.equal(h.ctx.getState().providerId, 'macro');
    assert.equal(h.ctx.getState().symbol, 'TOTAL');
  });

  test('2. Sub-minute guard dievaluasi sebelum update marketFeed & telemetry lalu mengalihkan fallback terstandar', async () => {
    const h = createFakeContextHarness({ symbol: 'BTCUSDT', providerId: 'bybit', timeframe: '15m' });

    const tfRes = h.ctx.switchTimeframe('5s');
    assert.equal(tfRes.allowed, false);
    assert.equal(tfRes.effectiveTimeframe, '1m');
    assert.equal(h.ctx.getState().timeframe, '1m');
    assert.ok(h.logs.some((l) => l.level === 'warn' && l.message.includes('5s')));

    // Berpindah ke timeframe detik saat di Binance diizinkan, lalu pindah ke Indodax wajib fallback ke 1m
    const hBin = createFakeContextHarness({ symbol: 'BTCUSDT', providerId: 'binance', timeframe: '1s' });
    assert.equal(hBin.ctx.switchTimeframe('1s').allowed, true);
    const provRes = await hBin.ctx.switchProvider('indodax');
    assert.equal(provRes.subMinuteGuard.allowed, false);
    assert.equal(provRes.state.timeframe, '1m');
    assert.deepEqual(hBin.subMinuteFallbacks, [{ timeframe: '1m', providerId: 'indodax' }]);

    const flushIdx = hBin.events.indexOf('flushDrawings');
    const guardIdx = hBin.events.indexOf('subMinuteFallback:1m:indodax');
    const feedIdx = hBin.events.indexOf('marketFeed.setActiveProvider:indodax');
    const telIdx = hBin.events.indexOf('telemetry.setActiveProvider:indodax');
    assert.ok(flushIdx < guardIdx && guardIdx < feedIdx && feedIdx < telIdx);
  });

  test('3. ADR-0021: transisi ke konteks Macro Index tidak pernah menulis is_active via setActiveProvider', async () => {
    const h = createFakeContextHarness({ symbol: 'BTCUSDT', providerId: 'binance', timeframe: '1h' });

    await h.ctx.switchSymbol('TOTAL');
    assert.equal(h.ctx.getState().providerId, 'macro');
    assert.equal(h.persistedProviders.includes('macro'), false, 'Konteks macro dilarang memanggil setActiveProvider (SQLite is_active)');
    assert.ok(h.contextProviders.includes('macro'), 'Konteks macro harus memakai setActiveProviderContext');
    assert.ok(h.telemetryProviders.includes('macro'), 'Telemetri harus tetap tersinkron ke macro');
  });

  test('4. hydrate menyinkronkan feed & telemetri saat startup tanpa memicu persistensi SQLite', () => {
    const h = createFakeContextHarness();
    const state = h.ctx.hydrate({ symbol: 'XAUUSD', providerId: 'mt5', timeframe: '15m' });

    assert.equal(state.symbol, 'XAUUSD');
    assert.equal(state.providerId, 'mt5');
    assert.equal(state.timeframe, '15m');
    assert.equal(h.persistedProviders.length, 0);
    assert.deepEqual(h.contextProviders, ['mt5']);
    assert.deepEqual(h.telemetryProviders, ['mt5']);
  });
});
