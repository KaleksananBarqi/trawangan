import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { FormulaChartCoordinator } from '../src/lib/services/formula/formulaChartCoordinator';
import { FormulaChartProvider } from '../src/lib/services/formula/formulaChartProvider';
import { FormulaAdapter } from '../src/lib/services/market/adapters/formulaAdapter';
import {
  resolveInstrumentIdentity,
  resolveDrawingStorageKey,
} from '../src/lib/services/instrumentIdentity';
import { isPerpetualInstrument } from '../src/lib/services/market/derivativesTelemetryService';
import { normalizeWorkspace } from '../src/lib/services/persistence/workspaceSchema';
import { getProviderShortBadge } from '../src/lib/services/market/symbolSearchGrouping';
import { formatWatchlistEntry } from '../src/lib/services/watchlistUtils';
import { detectFormulaIntent, stripFormulaPrefix } from '../src/lib/services/formula/formulaExpressionEngine';
import { createSeriesCachePool } from '../src/lib/services/seriesCachePool';

describe('Formula Phase 2: Coordinator, Provider, Adapter & Routing Seams', () => {
  test('1. Coordinator mengambil leg lintas bursa secara paralel & menghitung rasio BTC/XAU + status carry-forward', async () => {
    const t0 = Date.UTC(2026, 11, 18, 12, 0, 0);
    const h = 3_600_000;
    const called: string[] = [];

    const coord = new FormulaChartCoordinator({
      now: () => t0 + 10 * h,
      cachePool: createSeriesCachePool(),
      fetcher: async (providerId, symbol) => {
        called.push(`${providerId}:${symbol}`);
        if (providerId === 'binance' && symbol === 'BTCUSDT') {
          return Array.from({ length: 6 }, (_, i) => ({
            time: t0 + i * h,
            open: 90_000 + i * 200,
            high: 91_000 + i * 200,
            low: 89_500 + i * 200,
            close: 90_200 + i * 200,
            volume: 100,
          }));
        }
        if (providerId === 'yahoo' && symbol === 'GC=F') {
          // Hanya 2 bar pertama; 4 bar berikutnya pasar tutup (carry-forward)
          return [
            { time: t0, open: 2600, high: 2610, low: 2590, close: 2600 },
            { time: t0 + h, open: 2600, high: 2620, low: 2595, close: 2610 },
          ];
        }
        return [];
      },
    });

    const provider = new FormulaChartProvider({ coordinator: coord });
    const bars = await provider.getBars('formula:BINANCE:BTCUSDT/YAHOO:GC=F', '1h', { countBack: 50 });

    assert.equal(bars.length, 6);
    assert.ok(called.includes('binance:BTCUSDT'));
    assert.ok(called.includes('yahoo:GC=F'));
    assert.equal(bars[5].close, (90_200 + 5 * 200) / 2610);

    const meta = coord.getFormulaSnapshotMeta('formula:BINANCE:BTCUSDT/YAHOO:GC=F');
    assert.ok(meta);
    assert.equal(meta?.hasCarryForwardLeg, true);
    assert.equal(meta?.legs.find((l) => l.providerId === 'yahoo')?.isMarketClosed, true);

    const info = await provider.getSymbolInfo('formula:BINANCE:BTCUSDT/YAHOO:GC=F');
    assert.equal(info.exchange, 'FORMULA');
    assert.ok((info.pricescale ?? 0) >= 100);

    // Pagination mundur sebelum bar tertua mengembalikan []
    const older = await provider.getBars('formula:BINANCE:BTCUSDT/YAHOO:GC=F', '1h', { to: t0 - h });
    assert.deepEqual(older, []);
  });

  test('2. FormulaAdapter mendukung fetchTicker, fetchBatchTickers, dan fetchCandles', async () => {
    const t0 = Date.UTC(2026, 11, 20, 0, 0, 0);
    const coord = new FormulaChartCoordinator({
      now: () => t0 + 3_600_000,
      cachePool: createSeriesCachePool(),
      fetcher: async (_p, sym) => {
        if (sym === 'BTCUSDT') {
          return [
            { time: t0, open: 100_000, high: 101_000, low: 99_000, close: 100_000 },
            { time: t0 + 3_600_000, open: 100_000, high: 105_000, low: 100_000, close: 104_000 },
          ];
        }
        return [
          { time: t0, open: 2000, high: 2000, low: 2000, close: 2000 },
          { time: t0 + 3_600_000, open: 2000, high: 2000, low: 2000, close: 2000 },
        ];
      },
    });
    const adapter = new FormulaAdapter(coord);
    const batch = await adapter.fetchBatchTickers(['formula:BINANCE:BTCUSDT/YAHOO:GC=F']);
    const t = batch['formula:BINANCE:BTCUSDT/YAHOO:GC=F'];
    assert.equal(t.price, 52);
    assert.equal(Math.round(t.change24h), 4);
    assert.equal(t.volume24h, 0);

    const candles = await adapter.fetchCandles('formula:BINANCE:BTCUSDT/YAHOO:GC=F', '1h', 10);
    assert.equal(candles.length, 2);
  });

  test('3. Instrument identity, drawing isolation, telemetry bypass, badge FX, & workspace persistence', () => {
    const expr = 'formula:(YAHOO:AAPL*2+YAHOO:GOOG*3)/BINANCE:BTCUSDT';
    const ident = resolveInstrumentIdentity(expr);
    assert.equal(ident.providerId, 'formula');
    assert.equal(ident.symbol, expr);
    assert.equal(ident.contractType, 'index');
    assert.equal(ident.drawingKey, expr);

    const scopedKey = resolveDrawingStorageKey('formula', expr, 'Desk_A');
    assert.equal(scopedKey, `desk_a:${expr}`);

    // Telemetry derivatif harus mati untuk formula
    assert.equal(isPerpetualInstrument(expr, 'formula'), false);
    assert.equal(getProviderShortBadge('formula'), 'FX');

    // Workspace menyimpan & menormalkan providerId: 'formula' secara utuh
    const ws = normalizeWorkspace({
      id: 'ws-fx',
      symbol: expr,
      timeframe: '1h',
      layout: '1',
      providerId: 'formula',
    });
    assert.equal(ws.providerId, 'formula');
    assert.equal(ws.symbol, expr);
    assert.equal(ws.cells?.[0].providerId, 'formula');

    // Regression: formatWatchlistEntry tidak boleh menghasilkan double-prefix formula:formula:...
    assert.equal(formatWatchlistEntry(expr, 'formula'), expr);
    assert.equal(stripFormulaPrefix(`formula:${expr}`), stripFormulaPrefix(expr));
    assert.equal(detectFormulaIntent('BTC/').isFormula, true);
  });

  test('4. Fallback stale cache tetap dipakai saat fetch jaringan gagal pasca TTL kadaluwarsa', async () => {
    const t0 = Date.UTC(2026, 11, 22, 0, 0, 0);
    let nowMs = t0;
    let shouldFail = false;
    let fetchCount = 0;

    const cachePool = createSeriesCachePool(() => nowMs);
    const coord = new FormulaChartCoordinator({
      now: () => nowMs,
      cachePool,
      fetcher: async (_p, sym) => {
        fetchCount++;
        if (shouldFail) {
          throw new Error('Network error');
        }
        return [
          { time: t0, open: 100, high: 102, low: 99, close: sym === 'BTCUSDT' ? 100 : 10 },
          { time: t0 + 3_600_000, open: 100, high: 105, low: 100, close: sym === 'BTCUSDT' ? 120 : 10 },
        ];
      },
    });

    const first = await coord.getFormulaBars('formula:BINANCE:BTCUSDT/BINANCE:ETHUSDT', '1h', 50);
    assert.equal(first.bars.length, 2);
    assert.equal(first.bars[1].close, 12);
    const initialFetches = fetchCount;

    // Lewati TTL 12 detik & simulasikan kegagalan jaringan beruntun
    nowMs += 20_000;
    shouldFail = true;
    const stale1 = await coord.getFormulaBars('formula:BINANCE:BTCUSDT/BINANCE:ETHUSDT', '1h', 50);
    assert.ok(fetchCount > initialFetches, 'TTL kadaluwarsa harus mencoba fetch jaringan ulang');
    assert.equal(stale1.bars.length, 2, 'Fallback stale cache wajib dikembalikan saat fetch gagal');
    assert.equal(stale1.bars[1].close, 12);

    // Panggilan kedua tetap mencoba jaringan (tidak dianggap fresh) dan tetap mendapat stale fallback
    const fetchesBeforeSecond = fetchCount;
    const stale2 = await coord.getFormulaBars('formula:BINANCE:BTCUSDT/BINANCE:ETHUSDT', '1h', 50);
    assert.ok(fetchCount > fetchesBeforeSecond, 'Stale fallback tidak boleh memperpanjang TTL menjadi fresh');
    assert.equal(stale2.bars.length, 2, 'Fallback stale cache tetap tersedia pada kegagalan beruntun');
  });
});
