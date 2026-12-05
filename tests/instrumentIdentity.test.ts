import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveInstrumentIdentity,
  normalizeSymbolForMatching,
  isSameInstrument,
  isSameSymbol,
  parseInstrumentIdentity,
  resolveDrawingStorageKey,
  resolveDrawingKey,
  resolveVelaSymbolKey,
  resolveVelaSymbol,
  routeVenueForSymbol,
  getCellMarketIdentity,
  type ResolveInstrumentOptions,
} from '../src/lib/services/instrumentIdentity';
import { resolveSymbolProvider } from '../src/lib/services/market';
import { parseAdaptiveSymbol } from '../src/lib/services/market/symbolSearchService';
import { formatWatchlistEntry, parseWatchlistEntry } from '../src/lib/services/watchlistUtils';

describe('Instrument Identity & Venue Capability Engine Suite (Candidate #5)', () => {
  describe('1. normalizeSymbolForMatching & isSameInstrument', () => {
    test('menghilangkan awalan bursa, tanda baca delimiter, dan sufiks kontrak derivatif', () => {
      assert.strictEqual(normalizeSymbolForMatching('binance:BTCUSDT'), 'BTCUSDT');
      assert.strictEqual(normalizeSymbolForMatching('BINANCE:btcusdt.p'), 'BTCUSDT');
      assert.strictEqual(normalizeSymbolForMatching('BTC/USDT'), 'BTCUSDT');
      assert.strictEqual(normalizeSymbolForMatching('BTC-USDT-PERP'), 'BTCUSDT');
      assert.strictEqual(normalizeSymbolForMatching('sol_usdt_perp'), 'SOLUSDT');
      assert.strictEqual(normalizeSymbolForMatching(''), '');
      assert.strictEqual(normalizeSymbolForMatching(null), '');
      assert.strictEqual(normalizeSymbolForMatching(undefined), '');
    });

    test('isSameInstrument membandingkan kesetaraan simbol lintas bursa dan format kontrak', () => {
      assert.strictEqual(isSameInstrument('BTCUSDT', 'BTCUSDT'), true);
      assert.strictEqual(isSameInstrument('btcusdt', 'BTCUSDT'), true);
      assert.strictEqual(isSameInstrument('binance:BTCUSDT', 'BTCUSDT'), true);
      assert.strictEqual(isSameInstrument('BTCUSDT.P', 'BTCUSDT'), true);
      assert.strictEqual(isSameInstrument('BTC-PERP', 'binance:BTC'), true);
      assert.strictEqual(isSameInstrument('BTC/IDR', 'indodax:BTCIDR'), true);
      assert.strictEqual(isSameInstrument('BTCUSDT', 'ETHUSDT'), false);
      assert.strictEqual(isSameInstrument(null, 'BTCUSDT'), false);
      assert.strictEqual(isSameInstrument('BTCUSDT', undefined), false);
    });

    test('isSameSymbol berfungsi sebagai alias kompatibel ke belakang', () => {
      assert.strictEqual(isSameSymbol('SOLUSDT-PERP', 'SOLUSDT'), true);
      assert.strictEqual(isSameSymbol('ETHUSDT', 'BTCUSDT'), false);
    });
  });

  describe('2. parseInstrumentIdentity', () => {
    test('mengurai simbol spot standar', () => {
      const parsed = parseInstrumentIdentity('BTCUSDT');
      assert.strictEqual(parsed.providerId, 'binance');
      assert.strictEqual(parsed.symbol, 'BTCUSDT');
      assert.strictEqual(parsed.canonicalSymbol, 'BTCUSDT');
      assert.strictEqual(parsed.base, 'BTC');
      assert.strictEqual(parsed.quote, 'USDT');
      assert.strictEqual(parsed.contractType, 'spot');
    });

    test('mengurai simbol derivatif perp dengan sufiks .P', () => {
      const parsed = parseInstrumentIdentity('ETHUSDT.P');
      assert.strictEqual(parsed.symbol, 'ETHUSDT.P');
      assert.strictEqual(parsed.canonicalSymbol, 'ETHUSDT');
      assert.strictEqual(parsed.base, 'ETH');
      assert.strictEqual(parsed.quote, 'USDT');
      assert.strictEqual(parsed.contractType, 'perp');
    });

    test('mengurai simbol dengan awalan provider eksplisit', () => {
      const parsed = parseInstrumentIdentity('indodax:BTCIDR');
      assert.strictEqual(parsed.providerId, 'indodax');
      assert.strictEqual(parsed.symbol, 'BTCIDR');
      assert.strictEqual(parsed.canonicalSymbol, 'BTCIDR');
      assert.strictEqual(parsed.base, 'BTC');
      assert.strictEqual(parsed.quote, 'IDR');
    });

    test('mengurai simbol Bybit spot vs linear perpetual secara terpisah', () => {
      const spot = parseInstrumentIdentity('bybit:BTCUSDT');
      assert.strictEqual(spot.providerId, 'bybit');
      assert.strictEqual(spot.symbol, 'BTCUSDT');
      assert.strictEqual(spot.canonicalSymbol, 'BTCUSDT');
      assert.strictEqual(spot.contractType, 'spot');

      const perp = parseInstrumentIdentity('bybit:BTCUSDT.P');
      assert.strictEqual(perp.providerId, 'bybit');
      assert.strictEqual(perp.symbol, 'BTCUSDT.P');
      assert.strictEqual(perp.canonicalSymbol, 'BTCUSDT');
      assert.strictEqual(perp.contractType, 'perp');
    });
  });

  describe('3. resolveDrawingStorageKey & resolveDrawingKey', () => {
    test('menghasilkan kunci kanonikal berhuruf besar untuk simbol dan huruf kecil untuk bursa', () => {
      const key = resolveDrawingStorageKey('binance', 'btcusdt');
      assert.strictEqual(key, 'binance:BTCUSDT');
    });

    test('mengekstrak provider dari simbol jika terkandung format provider:symbol', () => {
      const key = resolveDrawingStorageKey('binance', 'bitunix:solusdt');
      assert.strictEqual(key, 'bitunix:SOLUSDT');
    });

    test('menyertakan workspaceId yang ternormalisasi huruf kecil saat disediakan', () => {
      const key = resolveDrawingStorageKey('binance', 'BTCUSDT', 'My_Workspace');
      assert.strictEqual(key, 'my_workspace:binance:BTCUSDT');
    });

    test('resolveDrawingKey identik dengan resolveDrawingStorageKey', () => {
      assert.strictEqual(
        resolveDrawingKey('binance', 'ETHUSDT', 'ws-1'),
        resolveDrawingStorageKey('binance', 'ETHUSDT', 'ws-1')
      );
    });
  });

  describe('4. resolveVelaSymbolKey & resolveVelaSymbol', () => {
    test('memformat simbol sesuai bursa target', () => {
      assert.strictEqual(resolveVelaSymbolKey('BTC/IDR', 'indodax'), 'indodax:BTCIDR');
      assert.strictEqual(resolveVelaSymbolKey('BTCUSDT', 'hyperliquid'), 'hyperliquid:BTC');
      assert.strictEqual(resolveVelaSymbolKey('BTCUSDT.P', 'coinbase'), 'coinbase:BTC-USD');
      assert.strictEqual(resolveVelaSymbolKey('btcusdt.p', 'bitunix'), 'bitunix:BTCUSDT.P');
      assert.strictEqual(resolveVelaSymbolKey('btcusdt', 'bybit'), 'bybit:BTCUSDT');
      assert.strictEqual(resolveVelaSymbolKey('btcusdt.p', 'bybit'), 'bybit:BTCUSDT.P');
      assert.strictEqual(resolveVelaSymbolKey('bybit:ETH/USDT.P', 'binance'), 'bybit:ETHUSDT.P');
      assert.strictEqual(resolveVelaSymbolKey('btcusdt', 'binance'), 'binance:BTCUSDT');
    });

    test('resolveVelaSymbol berfungsi sebagai alias', () => {
      assert.strictEqual(resolveVelaSymbol('ETHUSDT', 'binance'), 'binance:ETHUSDT');
    });
  });

  describe('5. routeVenueForSymbol', () => {
    test('mengarahkan simbol IDR ke Indodax', () => {
      assert.strictEqual(routeVenueForSymbol('BTCIDR', 'binance'), 'indodax');
    });

    test('mengarahkan kontrak .P dari Indodax ke Bitunix', () => {
      assert.strictEqual(routeVenueForSymbol('BTCUSDT.P', 'indodax'), 'bitunix');
    });

    test('mengarahkan simbol USDT dari Indodax ke Binance', () => {
      assert.strictEqual(routeVenueForSymbol('BTCUSDT', 'indodax'), 'binance');
    });

    test('menghormati petunjuk venueHint eksplisit', () => {
      assert.strictEqual(routeVenueForSymbol('BTCUSDT', 'binance', 'hyperliquid'), 'hyperliquid');
      assert.strictEqual(routeVenueForSymbol('BTCUSDT', 'binance', 'coinbase'), 'coinbase');
      assert.strictEqual(routeVenueForSymbol('BTCUSDT', 'binance', 'Bybit Spot'), 'bybit');
      assert.strictEqual(routeVenueForSymbol('BTCUSDT.P', 'binance', 'Bybit Perpetual'), 'bybit');
      assert.strictEqual(routeVenueForSymbol('bybit:SOLUSDT.P', 'binance'), 'bybit');
    });
  });

  describe('6. getCellMarketIdentity', () => {
    test('mengembalikan default saat cell kosong', () => {
      assert.deepStrictEqual(getCellMarketIdentity(null), { providerId: 'binance', symbol: '' });
    });

    test('mengekstrak bursa dan simbol dari format cell', () => {
      assert.deepStrictEqual(
        getCellMarketIdentity({ symbol: 'bitunix:SOLUSDT' }),
        { providerId: 'bitunix', symbol: 'SOLUSDT' }
      );
      assert.deepStrictEqual(
        getCellMarketIdentity({ symbol: 'BTCIDR' }),
        { providerId: 'indodax', symbol: 'BTCIDR' }
      );
    });
  });

  describe('7. Interface Tunggal resolveInstrumentIdentity (Table-Driven Matrix #271)', () => {
    interface IdentityMatrixCase {
      name: string;
      input: string;
      options?: ResolveInstrumentOptions;
      expected: {
        providerId: string;
        symbol: string;
        canonicalSymbol: string;
        base: string;
        quote: string;
        contractType: 'spot' | 'perp' | 'futures' | 'index';
        drawingKey: string;
        velaKey: string;
      };
    }

    const matrix: IdentityMatrixCase[] = [
      {
        name: 'simbol polos kripto spot',
        input: 'btcusdt',
        expected: {
          providerId: 'binance',
          symbol: 'BTCUSDT',
          canonicalSymbol: 'BTCUSDT',
          base: 'BTC',
          quote: 'USDT',
          contractType: 'spot',
          drawingKey: 'binance:BTCUSDT',
          velaKey: 'binance:BTCUSDT',
        },
      },
      {
        name: 'simbol polos tanpa quote eksplisit',
        input: 'sol',
        expected: {
          providerId: 'binance',
          symbol: 'SOL',
          canonicalSymbol: 'SOL',
          base: 'SOL',
          quote: 'USDT',
          contractType: 'spot',
          drawingKey: 'binance:SOL',
          velaKey: 'binance:SOL',
        },
      },
      {
        name: 'simbol berprefix bursa perpetual Bybit',
        input: 'bybit:eth/usdt.p',
        expected: {
          providerId: 'bybit',
          symbol: 'ETHUSDT.P',
          canonicalSymbol: 'ETHUSDT',
          base: 'ETH',
          quote: 'USDT',
          contractType: 'perp',
          drawingKey: 'bybit:ETHUSDT.P',
          velaKey: 'bybit:ETHUSDT.P',
        },
      },
      {
        name: 'simbol MT5 case-sensitive dengan prefix',
        input: 'MT5:XAUUSDm',
        expected: {
          providerId: 'mt5',
          symbol: 'XAUUSDm',
          canonicalSymbol: 'XAUUSDm',
          base: 'XAU',
          quote: 'USD',
          contractType: 'spot',
          drawingKey: 'mt5:XAUUSDm',
          velaKey: 'mt5:XAUUSDm',
        },
      },
      {
        name: 'simbol MT5 case-sensitive dengan konteks venue aktif mt5',
        input: 'EURUSD.raw',
        options: { activeVenue: 'mt5', workspaceId: 'Desk_1' },
        expected: {
          providerId: 'mt5',
          symbol: 'EURUSD.raw',
          canonicalSymbol: 'EURUSD.raw',
          base: 'EUR',
          quote: 'USD',
          contractType: 'spot',
          drawingKey: 'desk_1:mt5:EURUSD.raw',
          velaKey: 'mt5:EURUSD.raw',
        },
      },
      {
        name: 'Crypto Macro Index kapitalisasi dan dominasi',
        input: 'total1',
        expected: {
          providerId: 'macro',
          symbol: 'TOTAL',
          canonicalSymbol: 'TOTAL',
          base: 'TOTAL',
          quote: 'USD',
          contractType: 'index',
          drawingKey: 'macro:TOTAL',
          velaKey: 'macro:TOTAL',
        },
      },
      {
        name: 'Crypto Macro Index dominasi BTC.D dengan prefix alias CRYPTOCAP',
        input: 'CRYPTOCAP:btcd',
        options: { workspaceId: 'Main' },
        expected: {
          providerId: 'macro',
          symbol: 'BTC.D',
          canonicalSymbol: 'BTC.D',
          base: 'BTC.D',
          quote: '%',
          contractType: 'index',
          drawingKey: 'main:macro:BTC.D',
          velaKey: 'macro:BTC.D',
        },
      },
      {
        name: 'transisi keluar dari venue macro ke pair kripto reguler',
        input: 'BTCUSDT',
        options: { activeVenue: 'macro' },
        expected: {
          providerId: 'binance',
          symbol: 'BTCUSDT',
          canonicalSymbol: 'BTCUSDT',
          base: 'BTC',
          quote: 'USDT',
          contractType: 'spot',
          drawingKey: 'binance:BTCUSDT',
          velaKey: 'binance:BTCUSDT',
        },
      },
      {
        name: 'custom-* provider menjaga isolasi dari macro maupun bursa bawaan',
        input: 'custom-1:TOTAL',
        expected: {
          providerId: 'custom-1',
          symbol: 'TOTAL',
          canonicalSymbol: 'TOTAL',
          base: 'TOTAL',
          quote: 'USDT',
          contractType: 'spot',
          drawingKey: 'custom-1:TOTAL',
          velaKey: 'custom_1:TOTAL',
        },
      },
      {
        name: 'custom-* activeVenue tidak ter-reroute saat membuka BTCIDR atau XAUUSD',
        input: 'BTCIDR',
        options: { activeVenue: 'custom-binance' },
        expected: {
          providerId: 'custom-binance',
          symbol: 'BTCIDR',
          canonicalSymbol: 'BTCIDR',
          base: 'BTC',
          quote: 'IDR',
          contractType: 'spot',
          drawingKey: 'custom-binance:BTCIDR',
          velaKey: 'custom_binance:BTCIDR',
        },
      },
      {
        name: 'pasangan Dukascopy Forex dan Logam Mulia',
        input: 'dukascopy:eur/usd',
        expected: {
          providerId: 'dukascopy',
          symbol: 'EURUSD',
          canonicalSymbol: 'EURUSD',
          base: 'EUR',
          quote: 'USD',
          contractType: 'spot',
          drawingKey: 'dukascopy:EURUSD',
          velaKey: 'dukascopy:EURUSD',
        },
      },
      {
        name: 'Dukascopy XAUUSD tanpa prefix',
        input: 'xauusd',
        expected: {
          providerId: 'dukascopy',
          symbol: 'XAUUSD',
          canonicalSymbol: 'XAUUSD',
          base: 'XAU',
          quote: 'USD',
          contractType: 'spot',
          drawingKey: 'dukascopy:XAUUSD',
          velaKey: 'dukascopy:XAUUSD',
        },
      },
      {
        name: 'saham Indonesia IDX (.JK) mengurai base dan quote IDR',
        input: 'bbca.jk',
        expected: {
          providerId: 'yahoo',
          symbol: 'BBCA.JK',
          canonicalSymbol: 'BBCA.JK',
          base: 'BBCA',
          quote: 'IDR',
          contractType: 'spot',
          drawingKey: 'yahoo:BBCA.JK',
          velaKey: 'yahoo:BBCA.JK',
        },
      },
      {
        name: 'indeks IDX (^JKSE) dan komoditas Yahoo (=F)',
        input: 'gc=f',
        expected: {
          providerId: 'yahoo',
          symbol: 'GC=F',
          canonicalSymbol: 'GC=F',
          base: 'GC',
          quote: 'USD',
          contractType: 'futures',
          drawingKey: 'yahoo:GC=F',
          velaKey: 'yahoo:GC=F',
        },
      },
    ];

    for (const tc of matrix) {
      test(tc.name, () => {
        const res = resolveInstrumentIdentity(tc.input, tc.options);
        assert.strictEqual(res.providerId, tc.expected.providerId);
        assert.strictEqual(res.symbol, tc.expected.symbol);
        assert.strictEqual(res.canonicalSymbol, tc.expected.canonicalSymbol);
        assert.strictEqual(res.base, tc.expected.base);
        assert.strictEqual(res.quote, tc.expected.quote);
        assert.strictEqual(res.contractType, tc.expected.contractType);
        assert.strictEqual(res.drawingKey, tc.expected.drawingKey);
        assert.strictEqual(res.velaKey, tc.expected.velaKey);
      });
    }
  });

  describe('8. Konsistensi Lintas Subsistem & Regresi Drawing Isolation Key (ADR-0027)', () => {
    test('resolveSymbolProvider, parseWatchlistEntry, routeVenueForSymbol, dan resolveInstrumentIdentity selalu sepakat', () => {
      const inputs = [
        'BTCUSDT',
        'bitunix:SOLUSDT.P',
        'BTCIDR',
        'BBCA.JK',
        'GC=F',
        '^IXIC',
        'EURUSD',
        'XAUUSD',
        'MT5:XAUUSDm',
        'TOTAL',
        'BTC.D',
        'custom-1:ETHUSDT',
      ];

      for (const raw of inputs) {
        const ident = resolveInstrumentIdentity(raw);
        const feedResolved = resolveSymbolProvider(raw, 'binance');
        const watchlistParsed = parseWatchlistEntry(raw);
        const routedVenue = routeVenueForSymbol(raw, 'binance');

        assert.strictEqual(feedResolved.providerId, ident.providerId, `feed provider mismatch for ${raw}`);
        assert.strictEqual(feedResolved.cleanSymbol, ident.symbol, `feed symbol mismatch for ${raw}`);
        assert.strictEqual(watchlistParsed.providerId, ident.providerId, `watchlist provider mismatch for ${raw}`);
        assert.strictEqual(watchlistParsed.symbol, ident.symbol, `watchlist symbol mismatch for ${raw}`);
        assert.strictEqual(routedVenue, ident.providerId, `routeVenue mismatch for ${raw}`);
      }
    });

    test('parseAdaptiveSymbol membersihkan prefix bursa dengan benar dan mengenali .JK / MT5 / custom-*', () => {
      const prefixed = parseAdaptiveSymbol('binance:ETH/BTC');
      assert.strictEqual(prefixed.baseAsset, 'ETH');
      assert.strictEqual(prefixed.quoteAsset, 'BTC');
      assert.strictEqual(prefixed.cleanSymbol, 'ETHBTC');

      const idx = parseAdaptiveSymbol('BBCA.JK');
      assert.strictEqual(idx.baseAsset, 'BBCA');
      assert.strictEqual(idx.quoteAsset, 'IDR');
      assert.strictEqual(idx.cleanSymbol, 'BBCA.JK');

      const mt5 = parseAdaptiveSymbol('MT5:XAUUSDm');
      assert.strictEqual(mt5.baseAsset, 'XAU');
      assert.strictEqual(mt5.quoteAsset, 'USD');
      assert.strictEqual(mt5.cleanSymbol, 'XAUUSDm');

      const custom = parseAdaptiveSymbol('custom-1:TOTAL');
      assert.strictEqual(custom.baseAsset, 'TOTAL');
      assert.strictEqual(custom.cleanSymbol, 'TOTAL');
    });

    test('prioritas activeVenue mt5 menjaga Forex/CFD di mt5 namun tetap merutekan macro/Yahoo dan menghormati venueHint', () => {
      assert.strictEqual(resolveInstrumentIdentity('XAUUSD', { activeVenue: 'mt5' }).providerId, 'mt5');
      assert.strictEqual(resolveInstrumentIdentity('XAUUSDm', { activeVenue: 'mt5' }).symbol, 'XAUUSDm');
      assert.strictEqual(resolveInstrumentIdentity('TOTAL', { activeVenue: 'mt5' }).providerId, 'macro');
      assert.strictEqual(resolveInstrumentIdentity('BBCA.JK', { activeVenue: 'mt5' }).providerId, 'yahoo');
      assert.strictEqual(
        resolveInstrumentIdentity('TOTAL', { activeVenue: 'binance', venueHint: 'mt5' }).providerId,
        'mt5'
      );
    });

    test('formatWatchlistEntry konsisten untuk Yahoo, MT5, Dukascopy, Macro, dan Custom', () => {
      assert.strictEqual(formatWatchlistEntry('BBCA.JK'), 'yahoo:BBCA.JK');
      assert.strictEqual(formatWatchlistEntry('XAUUSDm', 'MetaTrader 5'), 'mt5:XAUUSDm');
      assert.strictEqual(formatWatchlistEntry('custom-1:BTCUSDT'), 'custom-1:BTCUSDT');
      assert.strictEqual(formatWatchlistEntry('btcd'), 'macro:BTC.D');
    });

    test('regresi kompatibilitas penuh kunci penyimpanan Exchange-Aware Drawing Isolation (ADR-0027)', () => {
      const keyMatrix: Array<[string | undefined, string, string | null | undefined, string]> = [
        ['binance', 'btcusdt', undefined, 'binance:BTCUSDT'],
        ['binance', 'btcusdt', 'default_workspace', 'default_workspace:binance:BTCUSDT'],
        ['BITUNIX', 'btcusdt.p', 'WS_1', 'ws_1:bitunix:BTCUSDT.P'],
        ['mt5', 'XAUUSDm', 'Desk_A', 'desk_a:mt5:XAUUSDm'],
        ['binance', 'MT5:EURUSD.raw', 'Desk_A', 'desk_a:mt5:EURUSD.raw'],
        ['binance', 'btcd', 'ws1', 'ws1:macro:BTC.D'],
        ['custom-1', 'TOTAL', 'ws1', 'ws1:custom-1:TOTAL'],
        ['binance', 'custom:TOTAL', undefined, 'custom:TOTAL'],
        ['yahoo', 'BBCA.JK', 'idx_ws', 'idx_ws:yahoo:BBCA.JK'],
        [undefined, 'BBCA.JK', 'idx_ws', 'idx_ws:yahoo:BBCA.JK'],
        ['dukascopy', 'EURUSD', 'fx_ws', 'fx_ws:dukascopy:EURUSD'],
        [undefined, 'EURUSD', 'fx_ws', 'fx_ws:dukascopy:EURUSD'],
        // Kompatibilitas kunci historis: providerId eksplisit dan delimiter tidak terhapus paksa
        ['bybit', 'BBCA.JK', undefined, 'bybit:BBCA.JK'],
        ['binance', 'BTC/USDT', undefined, 'binance:BTC/USDT'],
      ];

      for (const [prov, sym, ws, expected] of keyMatrix) {
        assert.strictEqual(resolveDrawingStorageKey(prov, sym, ws), expected);
        assert.strictEqual(resolveDrawingKey(prov, sym, ws), expected);
      }

      assert.strictEqual(
        resolveInstrumentIdentity('BBCA.JK', { workspaceId: 'idx_ws' }).drawingKey,
        'idx_ws:yahoo:BBCA.JK'
      );
      assert.strictEqual(
        resolveInstrumentIdentity('EURUSD', { workspaceId: 'fx_ws' }).drawingKey,
        'fx_ws:dukascopy:EURUSD'
      );
    });
  });
});
