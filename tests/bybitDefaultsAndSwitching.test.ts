import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import { DEFAULT_PROVIDERS } from '../src/lib/services/market/constants';
import { MarketFeedService } from '../src/lib/services/market';
import { PersistenceService } from '../src/lib/services/persistence';
import { InMemoryLocalStorageAdapter } from '../src/lib/services/persistence/inMemoryLocalStorageAdapter';
import { TelemetryService } from '../src/lib/services/telemetryService';
import { formatWatchlistEntry } from '../src/lib/services/watchlistUtils';
import { isSessionSupported } from '../src/lib/services/marketSessionService';

describe('Tiket #262: Bybit Default Provider, Switching Deterministik, & Telemetri', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
  });

  test('1. DEFAULT_PROVIDERS mencakup konfigurasi bawaan Bybit v5 (non-aktif default)', () => {
    const bybit = DEFAULT_PROVIDERS.find((p) => p.id === 'bybit');
    assert.ok(bybit, 'DEFAULT_PROVIDERS harus menyertakan entry bybit');
    assert.strictEqual(bybit.name, 'Bybit Official (Spot & Perp)');
    assert.strictEqual(bybit.rest_url, 'https://api.bybit.com');
    assert.strictEqual(bybit.ws_url, 'wss://stream.bybit.com/v5/public/linear');
    assert.strictEqual(bybit.is_active, false);

    // Pastikan binance tetap menjadi satu-satunya default aktif awal
    const activeDefaults = DEFAULT_PROVIDERS.filter((p) => p.is_active);
    assert.deepStrictEqual(
      activeDefaults.map((p) => p.id),
      ['binance']
    );
  });

  test('2. MarketFeedService.getSavedProviders() menyertakan Bybit dan setActiveProvider() deterministik', async () => {
    const persistence = new PersistenceService(new InMemoryLocalStorageAdapter());
    await persistence.bootstrap();
    const feed = new MarketFeedService(persistence);

    try {
      const initialProviders = await feed.getSavedProviders();
      assert.ok(
        initialProviders.some((p) => p.id === 'bybit'),
        'getSavedProviders() harus menyertakan bybit'
      );
      assert.strictEqual(await feed.getActiveProviderId(), 'binance');

      // Beralih ke Bybit secara deterministik
      await feed.setActiveProvider('bybit');
      assert.strictEqual(await feed.getActiveProviderId(), 'bybit');

      const afterBybit = await feed.getSavedProviders();
      assert.strictEqual(afterBybit.find((p) => p.id === 'bybit')?.is_active, true);
      assert.strictEqual(afterBybit.find((p) => p.id === 'binance')?.is_active, false);
      assert.strictEqual(
        afterBybit.filter((p) => p.is_active).length,
        1,
        'Hanya satu provider yang boleh aktif setelah switching'
      );

      // Beralih ke Indodax lalu kembali ke Bybit
      await feed.setActiveProvider('indodax');
      assert.strictEqual(await feed.getActiveProviderId(), 'indodax');
      await feed.setActiveProvider('bybit');
      assert.strictEqual(await feed.getActiveProviderId(), 'bybit');
    } finally {
      feed.destroy();
    }
  });

  test('3. Filter exchange=bybit pada searchSymbols dan formatWatchlistEntry menghasilkan prefix bybit:', async () => {
    const persistence = new PersistenceService(new InMemoryLocalStorageAdapter());
    await persistence.bootstrap();
    const feed = new MarketFeedService(persistence);

    try {
      const emptyQueryBybit = await feed.searchSymbols('', { exchange: 'bybit' });
      assert.ok(emptyQueryBybit.length > 0, 'Chip Bybit tanpa query harus menampilkan daftar aset Bybit');
      assert.ok(
        emptyQueryBybit.every((item) => item.provider.toLowerCase().includes('bybit')),
        'Semua hasil chip Bybit harus berasal dari Bybit'
      );

      const btcBybit = await feed.searchSymbols('BTC', { exchange: 'bybit' });
      const spotEntry = btcBybit.find((item) => item.symbol === 'BTCUSDT' && item.type === 'spot');
      const perpEntry = btcBybit.find((item) => item.symbol === 'BTCUSDT.P' && item.type === 'perp');
      assert.ok(spotEntry, 'Harus ada pasangan Bybit Spot BTCUSDT');
      assert.ok(perpEntry, 'Harus ada pasangan Bybit Perpetual BTCUSDT.P');
      assert.strictEqual(formatWatchlistEntry(spotEntry.symbol, spotEntry.provider), 'bybit:BTCUSDT');
      assert.strictEqual(formatWatchlistEntry(perpEntry.symbol, perpEntry.provider), 'bybit:BTCUSDT.P');
    } finally {
      feed.destroy();
    }
  });

  test('4. TelemetryService mengenali Bybit dan menembak endpoint ping publik Bybit v5', async () => {
    const requestedUrls: string[] = [];
    global.fetch = async (input: RequestInfo | URL) => {
      requestedUrls.push(typeof input === 'string' ? input : input.toString());
      return new Response(JSON.stringify({ retCode: 0 }), { status: 200 });
    };

    const telemetry = new TelemetryService();
    try {
      telemetry.setActiveProvider('bybit');
      assert.strictEqual(telemetry.getSnapshot().providerName, 'Bybit');

      await telemetry.measurePing();
      assert.ok(
        requestedUrls.some((u) => u.startsWith('https://api.bybit.com/v5/market/time')),
        `Seharusnya ping ke endpoint Bybit v5, got: ${requestedUrls.join(', ')}`
      );
      assert.strictEqual(telemetry.getSnapshot().isOnline, true);
    } finally {
      telemetry.stop();
    }
  });

  test('5. isSessionSupported mengembalikan false untuk venue kripto 24/7 Bybit', () => {
    assert.strictEqual(isSessionSupported('BTCUSDT', 'bybit'), false);
    assert.strictEqual(isSessionSupported('bybit:BTCUSDT'), false);
    assert.strictEqual(isSessionSupported('bybit:ETHUSDT.P', 'bybit'), false);
  });
});
