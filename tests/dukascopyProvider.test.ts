import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { DEFAULT_PROVIDERS } from '../src/lib/services/market/constants';
import { MarketFeedService, resolveSymbolProvider } from '../src/lib/services/market';
import { PersistenceService } from '../src/lib/services/persistence';
import { InMemoryLocalStorageAdapter } from '../src/lib/services/persistence/inMemoryLocalStorageAdapter';
import {
  isDukascopySymbol,
  resolveCanonicalInstrumentSymbol,
  resolveVelaSymbolKey,
  routeVenueForSymbol,
  getCellMarketIdentity,
} from '../src/lib/services/instrumentIdentity';
import {
  DukascopyProvider,
  isDukascopyMarketOpen,
  mapDukascopyTimeframe,
} from '../src/lib/services/dukascopyProvider';
import { DukascopyAdapter } from '../src/lib/services/market/adapters/dukascopyAdapter';
import { isPerpetualInstrument } from '../src/lib/services/market/derivativesTelemetryService';
import { StreamGuardCoordinator, wrapProviderWithStreamGuard } from '../src/lib/services/streamHealthGuard';
import { UPSTREAM_ATTRIBUTION_LEDGER } from '../src/lib/constants/attributions';
import { formatWatchlistEntry, parseWatchlistEntry } from '../src/lib/services/watchlistUtils';

describe('Issue #248: Dukascopy Free Forex & Commodities (XAUUSD) Provider', () => {
  test('1. DEFAULT_PROVIDERS dan PersistenceService menyertakan dukascopy (non-aktif default)', async () => {
    const dukascopy = DEFAULT_PROVIDERS.find((p) => p.id === 'dukascopy');
    assert.ok(dukascopy, 'DEFAULT_PROVIDERS harus menyertakan dukascopy');
    assert.strictEqual(dukascopy.is_active, false);
    assert.match(dukascopy.rest_url, /datafeed\.dukascopy\.com/);

    const persistence = new PersistenceService(new InMemoryLocalStorageAdapter());
    await persistence.bootstrap();
    const list = await persistence.loadProviders();
    assert.ok(list.some((p) => p.id === 'dukascopy'));
    assert.strictEqual(list.find((p) => p.id === 'binance')?.is_active, true);
  });

  test('2. instrumentIdentity mengenali Forex majors/crosses & XAUUSD/XAGUSD ke venue dukascopy', () => {
    assert.strictEqual(isDukascopySymbol('EURUSD'), true);
    assert.strictEqual(isDukascopySymbol('GBPUSD'), true);
    assert.strictEqual(isDukascopySymbol('USDJPY'), true);
    assert.strictEqual(isDukascopySymbol('GBPJPY'), true);
    assert.strictEqual(isDukascopySymbol('XAUUSD'), true);
    assert.strictEqual(isDukascopySymbol('XAGUSD'), true);
    assert.strictEqual(isDukascopySymbol('dukascopy:EUR/USD'), true);

    // Kripto & Yahoo tidak boleh diklasifikasikan sebagai Dukascopy
    assert.strictEqual(isDukascopySymbol('BTCUSDT'), false);
    assert.strictEqual(isDukascopySymbol('ETHBTC'), false);
    assert.strictEqual(isDukascopySymbol('BBCA.JK'), false);
    assert.strictEqual(isDukascopySymbol('GC=F'), false);

    assert.strictEqual(resolveCanonicalInstrumentSymbol('XAUUSD'), 'XAUUSD');
    assert.strictEqual(resolveCanonicalInstrumentSymbol('EURUSD'), 'EURUSD');
    assert.strictEqual(resolveVelaSymbolKey('EURUSD', 'binance'), 'dukascopy:EURUSD');
    assert.strictEqual(resolveVelaSymbolKey('XAUUSD', 'binance'), 'dukascopy:XAUUSD');
    assert.strictEqual(routeVenueForSymbol('XAUUSD', 'binance'), 'dukascopy');
    assert.strictEqual(routeVenueForSymbol('EURUSD', 'binance'), 'dukascopy');
    assert.deepStrictEqual(getCellMarketIdentity({ symbol: 'dukascopy:XAUUSD' }), {
      providerId: 'dukascopy',
      symbol: 'XAUUSD',
    });

    assert.deepStrictEqual(resolveSymbolProvider('XAUUSD', 'binance'), {
      providerId: 'dukascopy',
      cleanSymbol: 'XAUUSD',
    });
    assert.deepStrictEqual(resolveSymbolProvider('dukascopy:EUR/USD', 'binance'), {
      providerId: 'dukascopy',
      cleanSymbol: 'EURUSD',
    });
  });

  test('3. DukascopyProvider: pricescale instrumen, mapping timeframe, dan resampling bar', async () => {
    const provider = new DukascopyProvider({
      fetchCandlesFn: async (_sym, tf) => {
        if (tf === '1m') {
          return [
            { time: 1_704_153_600_000, open: 2050.0, high: 2051.0, low: 2049.5, close: 2050.5, volume: 10 },
            { time: 1_704_153_660_000, open: 2050.5, high: 2052.5, low: 2050.2, close: 2052.0, volume: 12 },
          ];
        }
        return [];
      },
    });

    const eurusdInfo = await provider.getSymbolInfo('EURUSD');
    const usdjpyInfo = await provider.getSymbolInfo('USDJPY');
    const xauInfo = await provider.getSymbolInfo('XAUUSD');
    assert.strictEqual(eurusdInfo.pricescale, 100000);
    assert.strictEqual(usdjpyInfo.pricescale, 1000);
    assert.strictEqual(xauInfo.pricescale, 1000);

    assert.deepStrictEqual(mapDukascopyTimeframe('15m'), { baseTimeframe: '1m', resampleTargetSec: 900 });
    assert.deepStrictEqual(mapDukascopyTimeframe('4h'), { baseTimeframe: '1h', resampleTargetSec: 14400 });

    const bars5m = await provider.getBars('XAUUSD', '5m', { countBack: 50 });
    assert.strictEqual(bars5m.length, 1);
    assert.strictEqual(bars5m[0].open, 2050.0);
    assert.strictEqual(bars5m[0].high, 2052.5);
    assert.strictEqual(bars5m[0].low, 2049.5);
    assert.strictEqual(bars5m[0].close, 2052.0);
    assert.strictEqual(bars5m[0].volume, 22);
  });

  test('4. isDukascopyMarketOpen mendeteksi jam buka vs tutup akhir pekan Forex UTC', () => {
    // Rabu 12:00 UTC -> Buka
    assert.strictEqual(isDukascopyMarketOpen(new Date('2025-01-08T12:00:00Z')), true);
    // Sabtu 12:00 UTC -> Tutup
    assert.strictEqual(isDukascopyMarketOpen(new Date('2025-01-11T12:00:00Z')), false);
    // Jumat 22:30 UTC -> Tutup
    assert.strictEqual(isDukascopyMarketOpen(new Date('2025-01-10T22:30:00Z')), false);
    // Minggu 21:00 UTC -> Tutup
    assert.strictEqual(isDukascopyMarketOpen(new Date('2025-01-12T21:00:00Z')), false);
    // Minggu 22:05 UTC -> Buka
    assert.strictEqual(isDukascopyMarketOpen(new Date('2025-01-12T22:05:00Z')), true);
  });

  test('5. SymbolSearchEngine: XAUUSD Dukascopy Spot berdampingan jelas dengan GC=F Yahoo Futures', async () => {
    const persistence = new PersistenceService(new InMemoryLocalStorageAdapter());
    await persistence.bootstrap();
    const feed = new MarketFeedService(persistence);

    try {
      const xauResults = await feed.searchSymbols('XAUUSD');
      const dukascopyXau = xauResults.find(
        (r) => r.symbol === 'XAUUSD' && r.provider.toLowerCase().includes('dukascopy')
      );
      const yahooGc = xauResults.find(
        (r) => r.symbol === 'GC=F' && r.provider === 'Yahoo Finance'
      );
      assert.ok(dukascopyXau, 'Pencarian XAUUSD harus menampilkan XAUUSD Spot dari Dukascopy');
      assert.ok(yahooGc, 'Pencarian XAUUSD harus tetap menampilkan GC=F COMEX Futures dari Yahoo Finance');

      const fxResults = await feed.searchSymbols('EURUSD', { exchange: 'dukascopy' });
      assert.ok(fxResults.some((r) => r.symbol === 'EURUSD' && r.provider.toLowerCase().includes('dukascopy')));

      const prefixedResults = await feed.searchSymbols('DUKASCOPY:GBPJPY');
      assert.ok(prefixedResults.some((r) => r.symbol === 'GBPJPY' && r.provider.toLowerCase().includes('dukascopy')));

      assert.strictEqual(formatWatchlistEntry('XAUUSD', 'Dukascopy Bank'), 'dukascopy:XAUUSD');
      assert.deepStrictEqual(parseWatchlistEntry('XAUUSD'), { providerId: 'dukascopy', symbol: 'XAUUSD' });
    } finally {
      feed.destroy();
    }
  });

  test('6. NON_DERIVATIVE_PROVIDERS, StreamGuard weekend guard, DukascopyAdapter, dan Attribution Ledger', async () => {
    assert.strictEqual(isPerpetualInstrument('XAUUSD', 'dukascopy'), false);
    assert.strictEqual(isPerpetualInstrument('BTCUSDT.P', 'dukascopy'), false);

    // StreamHealthGuard tidak boleh menganggap dukascopy blocked saat akhir pekan tutup
    const events: string[] = [];
    const coord = new StreamGuardCoordinator({
      reportStreamState: (_k, _p, state) => events.push(state),
    });
    const inner = {
      getBars: async () => [],
      subscribe: (_t: string, _tf: string, _onBar: (b: any) => void) => () => {},
    };
    const wrapped = wrapProviderWithStreamGuard(inner, 'dukascopy', coord, {
      staleStreamMs: 20,
      watchdogCheckMs: 10,
      isMarketOpen: () => false,
    });
    const unsub = wrapped.subscribe('EURUSD', '1m', () => {});
    await new Promise((r) => setTimeout(r, 70));
    unsub();
    assert.strictEqual(
      events.some((s) => s === 'blocked' || s === 'stalled'),
      false,
      'Watchdog tidak boleh melaporkan stalled/blocked saat pasar Forex Dukascopy tutup'
    );

    const adapter = new DukascopyAdapter();
    const adapterSearch = await adapter.searchSymbols('emas');
    assert.ok(adapterSearch.some((r) => r.symbol === 'XAUUSD'));

    const attr = UPSTREAM_ATTRIBUTION_LEDGER.find((e) => e.id === 'dukascopy-bank');
    assert.ok(attr, 'UPSTREAM_ATTRIBUTION_LEDGER harus memuat dukascopy-bank');
    assert.strictEqual(attr.category, 'data_sources');
    assert.ok(!attr.role.jv.includes('\u2014') && !attr.role.id.includes('\u2014') && !attr.role.en.includes('\u2014'));
  });
});
