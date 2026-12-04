import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMt5CalendarWindows,
  isMt5CryptoSymbol,
  resolveMt5MarketStatus,
} from '../src/lib/services/mt5MarketStatus';
import type { Mt5MarketWatchSymbol } from '../src/lib/services/brokerBridgeService';

function makeSym(overrides: Partial<Mt5MarketWatchSymbol> = {}): Mt5MarketWatchSymbol {
  return {
    symbol: 'XAUUSD',
    description: 'Gold vs US Dollar',
    digits: 2,
    point: 0.01,
    tick_size: 0.01,
    bid: 2650.0,
    ask: 2650.25,
    spread: 25,
    updated_at_ms: Date.now(),
    ...overrides,
  };
}

describe('mt5MarketStatus', () => {
  test('mendeteksi simbol kripto 24/7 MT5 dengan benar', () => {
    assert.strictEqual(isMt5CryptoSymbol('BTCUSDm'), true);
    assert.strictEqual(isMt5CryptoSymbol('ETHUSD'), true);
    assert.strictEqual(isMt5CryptoSymbol('XAUUSD'), false);
    assert.strictEqual(isMt5CryptoSymbol('EURUSD'), false);
  });

  test('memprioritaskan status native EA v2.11+ (OPEN, CLOSE_ONLY, CLOSED) + countdown', () => {
    const nowMs = Date.UTC(2026, 11, 5, 10, 0, 0); // Sabtu 10:00 UTC
    const closed = resolveMt5MarketStatus(
      makeSym({
        market_status: 'CLOSED',
        trade_mode: 4,
        next_open_ms: nowMs + 2 * 3_600_000 + 15 * 60_000,
      }),
      'XAUUSD',
      nowMs
    );
    assert.strictEqual(closed.state, 'CLOSED');
    assert.strictEqual(closed.source, 'ea_native');
    assert.strictEqual(closed.countdownText, '2j 15m');

    const closeOnly = resolveMt5MarketStatus(
      makeSym({
        market_status: 'CLOSE_ONLY',
        trade_mode: 3,
      }),
      'XAUUSD',
      nowMs
    );
    assert.strictEqual(closeOnly.state, 'CLOSE_ONLY');
    assert.strictEqual(closeOnly.source, 'ea_native');

    const open = resolveMt5MarketStatus(
      makeSym({
        market_status: 'OPEN',
        trade_mode: 4,
      }),
      'XAUUSD',
      nowMs
    );
    assert.strictEqual(open.state, 'OPEN');

    // Jalur ea_native juga menurunkan OPEN -> CLOSED saat rollover bila tick usang > 3 menit
    const rolloverMs = Date.UTC(2026, 11, 2, 22, 15, 0);
    const staleNative = resolveMt5MarketStatus(
      makeSym({
        market_status: 'OPEN',
        trade_mode: 4,
        server_time_ms: rolloverMs,
        last_tick_time_ms: rolloverMs - 240_000,
      }),
      'XAUUSD',
      rolloverMs
    );
    assert.strictEqual(staleNative.state, 'CLOSED');
    assert.strictEqual(staleNative.source, 'ea_native');
  });

  test('menggunakan smart fallback untuk EA v2.10: XAUUSD tutup di akhir pekan, BTCUSD tetap buka', () => {
    const saturdayMs = Date.UTC(2026, 11, 5, 12, 0, 0); // Sabtu
    const xau = resolveMt5MarketStatus(makeSym({ symbol: 'XAUUSD' }), 'XAUUSD', saturdayMs);
    assert.strictEqual(xau.state, 'CLOSED');
    assert.strictEqual(xau.source, 'fallback_heuristic');
    assert.ok(xau.nextOpenMs && xau.nextOpenMs > saturdayMs);

    const btc = resolveMt5MarketStatus(
      makeSym({ symbol: 'BTCUSDm', description: 'Bitcoin vs USD' }),
      'BTCUSDm',
      saturdayMs
    );
    assert.strictEqual(btc.state, 'OPEN');
    assert.strictEqual(btc.isCrypto24x7, true);
  });

  test('mendeteksi rollover break harian pada fallback EA lama ketika tick usang > 3 menit', () => {
    const rolloverMs = Date.UTC(2026, 11, 2, 22, 15, 0);
    const xau = resolveMt5MarketStatus(
      makeSym({
        symbol: 'XAUUSD',
        server_time_ms: rolloverMs,
        last_tick_time_ms: rolloverMs - 240_000,
      }),
      'XAUUSD',
      rolloverMs
    );
    assert.strictEqual(xau.state, 'CLOSED');
    assert.strictEqual(xau.source, 'fallback_heuristic');
  });

  test('membangun jendela kalender Vela yang tepat untuk OPEN vs CLOSED', () => {
    const nowMs = Date.UTC(2026, 11, 5, 12, 0, 0);
    const closedStatus = resolveMt5MarketStatus(
      makeSym({ market_status: 'CLOSED', next_open_ms: nowMs + 7_200_000 }),
      'XAUUSD',
      nowMs
    );
    const closedReg = buildMt5CalendarWindows(closedStatus, 'regular', nowMs);
    const closedExt = buildMt5CalendarWindows(closedStatus, 'extended', nowMs);
    assert.strictEqual(closedReg.some(([s, e]) => nowMs >= s && nowMs < e), false);
    assert.strictEqual(closedExt.length, 2);
    assert.strictEqual(closedExt[0][0], nowMs);
    assert.ok(closedExt[1][0] > nowMs);

    // Kasus batas 23:59:45 UTC hari kerja: tanggal hari ini harus tetap ada di extended agar tidak false holiday
    const lateUtc = Date.UTC(2026, 11, 2, 23, 59, 45);
    const lateExt = buildMt5CalendarWindows(closedStatus, 'extended', lateUtc);
    const lateDay = new Date(lateUtc).toISOString().slice(0, 10);
    assert.ok(lateExt.some(([s]) => new Date(s).toISOString().slice(0, 10) === lateDay));

    const openStatus = resolveMt5MarketStatus(
      makeSym({ market_status: 'OPEN' }),
      'XAUUSD',
      nowMs
    );
    const openReg = buildMt5CalendarWindows(openStatus, 'regular', nowMs);
    assert.strictEqual(openReg.some(([s, e]) => nowMs >= s && nowMs < e), true);
  });
});
