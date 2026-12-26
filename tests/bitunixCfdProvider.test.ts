import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  BITUNIX_CFD_CATALOG,
  normalizeBitunixCfdSymbol,
  resolveBitunixCfdMeta,
  searchBitunixCfdCatalog,
} from '../src/lib/services/bitunixCfdCatalog';
import {
  BitunixCfdProvider,
  BitunixCfdSymbolNotFoundError,
  buildBitunixCfdWsUrl,
  computeMaxDecimalsFromRows,
  mapBitunixCfdInterval,
  parseBitunixCfdEnvelope,
  type BitunixCfdBar,
  type BitunixCfdQuote,
  type BitunixCfdWebSocketLike,
} from '../src/lib/services/bitunixCfdProvider';
import {
  BITUNIX_CFD_WS_MESSAGE_TYPE,
  decodeBitunixCfdPushMessage,
} from '../src/lib/services/bitunixCfdProto';
import { BitunixCfdAdapter } from '../src/lib/services/market/adapters/bitunixCfdAdapter';
import { DEFAULT_PROVIDERS } from '../src/lib/services/market/constants';
import {
  normalizeProviderId,
  resolveDrawingStorageKey,
  resolveInstrumentIdentity,
  toVelaProviderId,
} from '../src/lib/services/instrumentIdentity';
import {
  getSymbolSessionSpec,
  isSessionSupported,
} from '../src/lib/services/marketSessionService';
import { isPerpetualInstrument } from '../src/lib/services/market/derivativesTelemetryService';
import { parseFormula } from '../src/lib/services/formula/formulaExpressionEngine';
import { normalizeWorkspace } from '../src/lib/services/persistence/workspaceSchema';
import { PersistenceService } from '../src/lib/services/persistence';
import { InMemoryLocalStorageAdapter } from '../src/lib/services/persistence/inMemoryLocalStorageAdapter';
import {
  filterSearchResultsByCategory,
  resolveCategorySearchPlan,
} from '../src/lib/services/market/symbolSearchService';
import { groupSearchResultsByAsset } from '../src/lib/services/market/symbolSearchGrouping';
import { classifySymbolForLogo } from '../src/lib/services/symbolLogoService';
import type { UniversalResponse } from '../src/lib/services/httpClient';

function mockJsonResponse(payload: unknown, ok = true, status = 200): UniversalResponse {
  const text = JSON.stringify(payload);
  return {
    ok,
    status,
    statusText: ok ? 'OK' : `HTTP ${status}`,
    text: async () => text,
    json: async <T = any>() => payload as T,
  };
}

describe('Bitunix CFD Catalog & Provider', () => {
  test('katalog memuat tepat 70 simbol terverifikasi dengan alias pencarian non-suffix', () => {
    assert.strictEqual(BITUNIX_CFD_CATALOG.length, 70);

    const metals = BITUNIX_CFD_CATALOG.filter((item) => item.category === 'metal');
    const indices = BITUNIX_CFD_CATALOG.filter((item) => item.category === 'index');
    const commodities = BITUNIX_CFD_CATALOG.filter((item) => item.category === 'commodity');
    const forex = BITUNIX_CFD_CATALOG.filter((item) => item.category === 'forex');

    assert.strictEqual(metals.length, 4);
    assert.strictEqual(indices.length, 11);
    assert.strictEqual(commodities.length, 6);
    assert.strictEqual(forex.length, 49);

    // Alias pencarian non-suffix mengarah ke apiSymbol ber-suffix mata uang kuotasi
    assert.strictEqual(resolveBitunixCfdMeta('US30')?.apiSymbol, 'US30USD');
    assert.strictEqual(resolveBitunixCfdMeta('USOIL')?.apiSymbol, 'USOILUSD');
    assert.strictEqual(resolveBitunixCfdMeta('NAS100')?.apiSymbol, 'NAS100USD');
    assert.strictEqual(resolveBitunixCfdMeta('SPX500')?.apiSymbol, 'US500USD');
    assert.strictEqual(resolveBitunixCfdMeta('bitunix-cfd:EUR/USD')?.apiSymbol, 'EURUSD');
    assert.strictEqual(normalizeBitunixCfdSymbol('BITUNIX_CFD:xau_usd'), 'XAUUSD');

    const us30Search = searchBitunixCfdCatalog('US30');
    assert.ok(us30Search.some((item) => item.apiSymbol === 'US30USD'));
  });

  test('pemetaan interval mengunci 1h -> 60min, 1d -> 1day, 1w -> 1week, 1M -> 1month', () => {
    assert.strictEqual(mapBitunixCfdInterval('1m'), '1min');
    assert.strictEqual(mapBitunixCfdInterval('3m'), '3min');
    assert.strictEqual(mapBitunixCfdInterval('5m'), '5min');
    assert.strictEqual(mapBitunixCfdInterval('15m'), '15min');
    assert.strictEqual(mapBitunixCfdInterval('30m'), '30min');
    assert.strictEqual(mapBitunixCfdInterval('1h'), '60min');
    assert.strictEqual(mapBitunixCfdInterval('60m'), '60min');
    assert.strictEqual(mapBitunixCfdInterval('2h'), '2h');
    assert.strictEqual(mapBitunixCfdInterval('4h'), '4h');
    assert.strictEqual(mapBitunixCfdInterval('6h'), '6h');
    assert.strictEqual(mapBitunixCfdInterval('8h'), '8h');
    assert.strictEqual(mapBitunixCfdInterval('12h'), '12h');
    assert.strictEqual(mapBitunixCfdInterval('1d'), '1day');
    assert.strictEqual(mapBitunixCfdInterval('1D'), '1day');
    assert.strictEqual(mapBitunixCfdInterval('1w'), '1week');
    assert.strictEqual(mapBitunixCfdInterval('1W'), '1week');
    assert.strictEqual(mapBitunixCfdInterval('1M'), '1month');
    assert.strictEqual(mapBitunixCfdInterval('1mo'), '1month');
  });

  test('validasi envelope ganda menolak code="0" dengan msg bukan SUCCESS', () => {
    assert.throws(
      () => parseBitunixCfdEnvelope({ code: '0', msg: 'invalid parameters', data: [] }),
      /invalid parameters/i
    );
    assert.throws(
      () => parseBitunixCfdEnvelope({ code: '1', msg: 'symbol not enabled', data: [] }),
      BitunixCfdSymbolNotFoundError
    );
    const okRows = parseBitunixCfdEnvelope({
      code: '0',
      msg: 'SUCCESS',
      data: [['1700000000', '1.0681', '1.0685', '1.0680', '1.06845']],
    });
    assert.strictEqual(okRows.length, 1);
  });

  test('pagination mundur end=<oldest_ts> exclusive, deduplikasi, dan urutan oldest-first', async () => {
    const requestedUrls: string[] = [];
    const provider = new BitunixCfdProvider({
      fetchFn: async (url) => {
        requestedUrls.push(url);
        const u = new URL(url);
        const end = u.searchParams.get('end');
        if (end === '0') {
          return mockJsonResponse({
            code: '0',
            msg: 'SUCCESS',
            data: [
              ['1700000900', '1.0681', '1.0682', '1.0680', '1.06815'],
              ['1700001800', '1.06815', '1.0683', '1.0681', '1.06825'],
            ],
          });
        }
        if (end === '1700000900') {
          return mockJsonResponse({
            code: '0',
            msg: 'SUCCESS',
            data: [
              ['1700000000', '1.0679', '1.0681', '1.0678', '1.06805'],
              // Duplikat batas untuk menguji deduplikasi
              ['1700000900', '1.0681', '1.0682', '1.0680', '1.06815'],
            ],
          });
        }
        return mockJsonResponse({ code: '0', msg: 'SUCCESS', data: [] });
      },
    });

    const bars = await provider.fetchBarsStrict('EURUSD', '15m', { countBack: 3 });
    assert.strictEqual(requestedUrls.length, 2);
    assert.match(requestedUrls[0], /interval=15min/);
    assert.match(requestedUrls[0], /end=0/);
    assert.match(requestedUrls[1], /end=1700000900/);

    assert.strictEqual(bars.length, 3);
    assert.deepStrictEqual(
      bars.map((b) => b.time),
      [1700000000_000, 1700000900_000, 1700001800_000]
    );
    assert.strictEqual(bars[0].volume, 0);

    // Pastikan parameter range.from / range.to dalam milidetik dikonversi ke detik saat memanggil REST API
    const rangeBars = await provider.fetchBarsStrict('EURUSD', '15m', {
      from: 1700000900_000,
      to: 1700001800_000,
      countBack: 2,
    });
    assert.match(requestedUrls[requestedUrls.length - 1], /end=1700001800/);
    assert.ok(rangeBars.every((b) => b.time >= 1700000900_000));
  });

  test('perhitungan pricescale anti-truncation dari sampel >= 20 candle', async () => {
    const rows = Array.from({ length: 20 }, (_, i) => [
      String(1700000000 + i * 900),
      '1.0676',
      i === 12 ? '1.06799' : '1.0678',
      '1.0675',
      '1.0677',
    ]);
    assert.strictEqual(computeMaxDecimalsFromRows(rows), 5);

    const provider = new BitunixCfdProvider({
      fetchFn: async () => mockJsonResponse({ code: '0', msg: 'SUCCESS', data: rows }),
    });
    const info = await provider.getSymbolInfo('EURUSD');
    assert.strictEqual(info.pricescale, 100000);
    assert.strictEqual(info.exchange, 'bitunix-cfd');
  });

  test('pergantian price_type bid/ask mengubah query REST dan menghitung spread live', async () => {
    const urls: string[] = [];
    const provider = new BitunixCfdProvider({
      fetchFn: async (url) => {
        urls.push(url);
        const side = new URL(url).searchParams.get('price_type');
        const close = side === 'ask' ? '1.06854' : '1.06845';
        return mockJsonResponse({
          code: '0',
          msg: 'SUCCESS',
          data: [['1700000900', '1.06840', '1.06860', '1.06830', close]],
        });
      },
    });

    assert.strictEqual(provider.getPriceType(), 'bid');
    const quote = await provider.fetchLatestQuote('EURUSD');
    assert.strictEqual(quote.bid, 1.06845);
    assert.strictEqual(quote.ask, 1.06854);
    assert.ok(Math.abs(quote.spread - 0.00009) < 1e-9);

    provider.setPriceType('ask');
    assert.strictEqual(provider.getPriceType(), 'ask');
    await provider.getBars('EURUSD', '15m', { countBack: 1 });
    assert.match(urls[urls.length - 1], /price_type=ask/);
  });

  test('dual-transport subscribe() memakai WS mock lalu fallback otomatis ke REST polling saat WS gagal', async () => {
    let wsInstance: BitunixCfdWebSocketLike | null = null;
    let pollCalls = 0;
    const receivedBars: number[] = [];

    const provider = new BitunixCfdProvider({
      pollIntervalMs: 30,
      wsUrl: 'wss://mock.bitunix.test/cfd',
      // Pastikan test deterministik meski dijalankan saat akhir pekan
      isMarketOpen: () => true,
      wsFactory: () => {
        wsInstance = {
          readyState: 1,
          send: () => {},
          close: () => {},
          onopen: null,
          onmessage: null,
          onclose: null,
          onerror: null,
        };
        return wsInstance;
      },
      fetchFn: async () => {
        pollCalls += 1;
        return mockJsonResponse({
          code: '0',
          msg: 'SUCCESS',
          data: [['1700001800', '1.0684', '1.0687', '1.0683', '1.0686']],
        });
      },
    });

    const unsub = provider.subscribe('EURUSD', '15m', (bar) => {
      receivedBars.push(bar.close);
    });

    assert.ok(wsInstance, 'wsFactory harus dipanggil saat dikonfigurasi');
    (wsInstance as BitunixCfdWebSocketLike).onopen?.();
    (wsInstance as BitunixCfdWebSocketLike).onmessage?.({
      data: JSON.stringify({
        time: 1700001800,
        open: 1.0684,
        high: 1.0686,
        low: 1.0683,
        close: 1.0685,
      }),
    });
    assert.ok(receivedBars.includes(1.0685), 'Bar dari WS mock harus diterima');

    // Simulasikan penutupan WS agar otomatis jatuh ke fallback REST polling
    (wsInstance as BitunixCfdWebSocketLike).onclose?.();
    await new Promise((r) => setTimeout(r, 90));
    unsub();

    assert.ok(pollCalls >= 1, 'Fallback REST polling harus berjalan saat WS ditutup');
    assert.ok(receivedBars.includes(1.0686), 'Bar dari fallback REST harus diterima');
  });

  test('instrumentIdentity memisahkan bitunix-cfd dari bitunix spot dan menormalisasi prefix Vela', () => {
    assert.strictEqual(normalizeProviderId('bitunix-cfd'), 'bitunix-cfd');
    assert.strictEqual(normalizeProviderId('bitunix_cfd'), 'bitunix-cfd');
    assert.strictEqual(normalizeProviderId('Bitunix CFD (TradFi)'), 'bitunix-cfd');
    assert.strictEqual(normalizeProviderId('bitunix'), 'bitunix');
    assert.strictEqual(toVelaProviderId('bitunix-cfd'), 'bitunix_cfd');

    const cfdIdent = resolveInstrumentIdentity('bitunix-cfd:EUR/USD');
    const spotIdent = resolveInstrumentIdentity('bitunix:EURUSD');
    const cfdUnderscore = resolveInstrumentIdentity('BITUNIX_CFD:xau_usd');

    assert.strictEqual(cfdIdent.providerId, 'bitunix-cfd');
    assert.strictEqual(cfdIdent.symbol, 'EURUSD');
    assert.strictEqual(cfdIdent.velaKey, 'bitunix_cfd:EURUSD');
    assert.strictEqual(cfdIdent.isPerp, false);
    assert.strictEqual(spotIdent.providerId, 'bitunix');
    assert.notStrictEqual(cfdIdent.drawingKey, spotIdent.drawingKey);
    assert.strictEqual(cfdUnderscore.providerId, 'bitunix-cfd');
    assert.strictEqual(cfdUnderscore.symbol, 'XAUUSD');

    // Drawing key antara prefix Vela (bitunix_cfd) dan ID kanonik (bitunix-cfd) serta separator '/' harus identik
    assert.strictEqual(
      resolveDrawingStorageKey('bitunix_cfd', 'EURUSD', 'ws1'),
      resolveDrawingStorageKey('bitunix-cfd', 'EURUSD', 'ws1')
    );
    assert.strictEqual(
      resolveDrawingStorageKey('bitunix-cfd', 'EUR/USD', 'ws1'),
      resolveDrawingStorageKey('bitunix_cfd', 'EURUSD', 'ws1')
    );
  });

  test('marketSessionService, derivativesTelemetryService, DEFAULT_PROVIDERS, dan logo mengenali bitunix-cfd', () => {
    const entry = DEFAULT_PROVIDERS.find((p) => p.id === 'bitunix-cfd');
    assert.ok(entry, 'DEFAULT_PROVIDERS harus memuat bitunix-cfd');
    assert.strictEqual(entry.is_active, false);

    assert.strictEqual(getSymbolSessionSpec('EURUSD', 'bitunix-cfd'), null);
    assert.strictEqual(getSymbolSessionSpec('XAUUSD', 'bitunix-cfd'), null);
    assert.strictEqual(isSessionSupported('US30USD', 'bitunix-cfd'), false);

    assert.strictEqual(isPerpetualInstrument('EURUSD', 'bitunix-cfd'), false);
    assert.strictEqual(isPerpetualInstrument('XAUUSD.P', 'bitunix-cfd'), false);

    assert.strictEqual(classifySymbolForLogo('US30USD', { provider: 'Bitunix CFD (TradFi)' }), 'market-index');
    assert.strictEqual(classifySymbolForLogo('USOILUSD', { provider: 'bitunix-cfd' }), 'commodity');
    assert.strictEqual(classifySymbolForLogo('EURUSD', { provider: 'bitunix-cfd' }), 'forex');
  });

  test('Formula Expression Engine mengenali alias BITUNIX_CFD: dan BITUNIX-CFD:', () => {
    const parsedUnderscore = parseFormula('BITUNIX:BTCUSDT.P / BITUNIX_CFD:XAUUSD');
    assert.strictEqual(parsedUnderscore.ok, true);
    if (parsedUnderscore.ok) {
      assert.strictEqual(parsedUnderscore.legs.length, 2);
      assert.strictEqual(parsedUnderscore.legs[1].providerId, 'bitunix-cfd');
      assert.strictEqual(parsedUnderscore.legs[1].symbol, 'XAUUSD');
      assert.strictEqual(parsedUnderscore.legs[1].isMarketHoursAsset, true);
    }

    const parsedHyphen = parseFormula('BITUNIX:BTCUSDT.P / BITUNIX-CFD:US30USD');
    assert.strictEqual(parsedHyphen.ok, true);
    if (parsedHyphen.ok) {
      assert.strictEqual(parsedHyphen.legs[1].providerId, 'bitunix-cfd');
      assert.strictEqual(parsedHyphen.legs[1].symbol, 'US30USD');
    }
  });

  test('BitunixCfdAdapter mendukung on-demand probe (limit=1), kategori pencarian, dan grouping fx', async () => {
    let probedUrl = '';
    const provider = new BitunixCfdProvider({
      fetchFn: async (url) => {
        probedUrl = url;
        return mockJsonResponse({
          code: '0',
          msg: 'SUCCESS',
          data: [['1700000900', '9100.5', '9110.0', '9095.0', '9105.2']],
        });
      },
    });
    const adapter = new BitunixCfdAdapter(provider);
    const probeResults = await adapter.searchSymbols('EU50EUR');
    assert.match(probedUrl, /limit=1/);
    assert.match(probedUrl, /symbol=EU50EUR/);
    assert.strictEqual(probeResults.length, 1);
    assert.strictEqual(probeResults[0].symbol, 'EU50EUR');
    assert.strictEqual(probeResults[0].provider, 'Bitunix CFD (TradFi)');

    assert.strictEqual(resolveCategorySearchPlan('forex', 'bitunix-cfd').effectiveExchange, 'bitunix-cfd');
    assert.strictEqual(
      filterSearchResultsByCategory(
        [{ symbol: 'EURUSD', baseAsset: 'EUR', quoteAsset: 'USD', displayName: 'EURUSD', type: 'spot', provider: 'Bitunix CFD (TradFi)' }],
        'forex'
      ).length,
      1
    );
    const grouped = groupSearchResultsByAsset([
      { symbol: 'EURUSD', baseAsset: 'EUR', quoteAsset: 'USD', displayName: 'EURUSD', type: 'spot', provider: 'Bitunix CFD (TradFi)' },
    ]);
    assert.strictEqual(grouped[0].id, 'fx:EURUSD');
  });

  test('normalizeWorkspace mempertahankan cfdPriceSide secara backward-compatible', () => {
    const legacy = normalizeWorkspace({
      id: 'ws-legacy',
      name: 'Legacy',
      symbol: 'BTCUSDT',
      timeframe: '15m',
      layout: '1',
      providerId: 'binance',
      indicators: [],
    });
    assert.strictEqual(legacy.cfdPriceSide, undefined);

    const cfdWs = normalizeWorkspace({
      id: 'ws-cfd',
      name: 'CFD Ask',
      symbol: 'EURUSD',
      timeframe: '15m',
      layout: '1',
      providerId: 'bitunix-cfd',
      cfdPriceSide: 'ask',
      indicators: [],
    });
    assert.strictEqual(cfdWs.cfdPriceSide, 'ask');
    assert.strictEqual(cfdWs.cells?.[0]?.cfdPriceSide, 'ask');
  });

  test('fetchLatestQuote menjaga spread sebelumnya saat request ask gagal', async () => {
    let failAsk = false;
    const quoteUpdates: number[] = [];
    const provider = new BitunixCfdProvider({
      onQuoteUpdate: (q) => quoteUpdates.push(q.spread),
      fetchFn: async (url) => {
        const side = new URL(url).searchParams.get('price_type');
        if (side === 'ask' && failAsk) {
          throw new Error('ask timeout');
        }
        const close = side === 'ask' ? '1.06854' : '1.06845';
        return mockJsonResponse({
          code: '0',
          msg: 'SUCCESS',
          data: [['1700000900', '1.06840', '1.06860', '1.06830', close]],
        });
      },
    });

    const first = await provider.fetchLatestQuote('EURUSD');
    assert.ok(Math.abs(first.spread - 0.00009) < 1e-9);
    assert.strictEqual(quoteUpdates.length, 1);

    failAsk = true;
    const second = await provider.fetchLatestQuote('EURUSD');
    assert.ok(Math.abs(second.spread - 0.00009) < 1e-9);
    assert.strictEqual(quoteUpdates.length, 1);
  });

  test('PersistenceService otomatis menyertakan bitunix-cfd untuk database legacy', async () => {
    const adapter = new InMemoryLocalStorageAdapter();
    await adapter.saveProvider({
      id: 'binance',
      name: 'Binance Official Public',
      rest_url: 'https://api.binance.com',
      ws_url: 'wss://stream.binance.com:9443',
      is_active: true,
    });
    await adapter.saveProvider({
      id: 'indodax',
      name: 'Indodax Official Spot (IDR)',
      rest_url: 'https://indodax.com',
      ws_url: '',
      is_active: false,
    });
    const service = new PersistenceService(adapter);
    await service.bootstrap();
    const providers = await service.loadProviders();
    const cfd = providers.find((p) => p.id === 'bitunix-cfd');
    assert.ok(cfd, 'bitunix-cfd harus otomatis digabung ke DB existing');
    assert.strictEqual(cfd.is_active, false);
  });

  test('decoder Protobuf protoc.v2 mengurai frame capture live connected, best_price, dan kline', () => {
    const connectedBuf = Buffer.from(
      'EiQwMWEyYTFlZS1kMmY1LTc1NTktODJlNC1iMjFiYzRhYWE4ZWUaCWNvbm5lY3RlZA==',
      'base64'
    );
    const connected = decodeBitunixCfdPushMessage(connectedBuf);
    assert.strictEqual(connected.clientId, '01a2a1ee-d2f5-7559-82e4-b21bc4aaa8ee');
    assert.strictEqual(connected.event, 'connected');
    assert.strictEqual(connected.items.length, 0);

    const bestPriceBuf = Buffer.from(
      'EiQwMWEyYTFlZS1kMmY1LTc1NTktODJlNC1iMjFiYzRhYWE4ZWUaA3N1YiJRChVjZmRfYmVzdF9wcmljZV9ldXJ1c2QQASI2Cg0xNzk4MDEzMTEzNDcxEgZFVVJVU0QaBzEuMDY3ODIiBzEuMDY3OTEqCDEuMDY3ODY1MgExKiMyMDI2LTEyLTIzVDE2OjA1OjEzLjU0Nzg1NTUwNCswODowMA==',
      'base64'
    );
    const bestPrice = decodeBitunixCfdPushMessage(bestPriceBuf);
    assert.strictEqual(bestPrice.event, 'sub');
    assert.strictEqual(bestPrice.items.length, 1);
    assert.strictEqual(bestPrice.items[0].channel, 'cfd_best_price_eurusd');
    assert.strictEqual(bestPrice.items[0].messageType, BITUNIX_CFD_WS_MESSAGE_TYPE.BEST_PRICE);
    assert.strictEqual(bestPrice.items[0].price?.symbol, 'EURUSD');
    assert.strictEqual(bestPrice.items[0].price?.bid, '1.06782');
    assert.strictEqual(bestPrice.items[0].price?.ask, '1.06791');

    const klineBuf = Buffer.from(
      'EiQwMWEyYTFlZi1lNWMyLTcyZmEtYTExNC00NGZiMzk4MzlkNGYaA3N1YiJtChpjZmRfYmlkX2tsaW5lX2V1cnVzZF8xNW1pbhADGk0KGTIwMjYtMTItMjNUMTY6MDY6MjIrMDg6MDASBkVVUlVTRBiA/63ZBiIHMS4wNjgzMSoHMS4wNjc5MzIHMS4wNjgzMzoHMS4wNjc3MyojMjAyNi0xMi0yM1QxNjowNjoyMy42NDk4NzA4NTQrMDg6MDA=',
      'base64'
    );
    const kline = decodeBitunixCfdPushMessage(klineBuf);
    assert.strictEqual(kline.items[0].channel, 'cfd_bid_kline_eurusd_15min');
    assert.strictEqual(kline.items[0].messageType, BITUNIX_CFD_WS_MESSAGE_TYPE.KLINE);
    assert.strictEqual(kline.items[0].kline?.symbol, 'EURUSD');
    assert.ok((kline.items[0].kline?.time ?? 0) > 1_700_000_000);
    assert.strictEqual(kline.items[0].kline?.open, '1.06831');
    assert.strictEqual(kline.items[0].kline?.close, '1.06793');
    assert.strictEqual(kline.items[0].kline?.high, '1.06833');
    assert.strictEqual(kline.items[0].kline?.low, '1.06773');
  });

  test('WS live tick-by-tick mengirim sub JSON, mengurai frame Protobuf kline + best_price, dan mengupdate candle aktif', () => {
    let wsInstance: BitunixCfdWebSocketLike | null = null;
    const sentMessages: string[] = [];
    const bars: BitunixCfdBar[] = [];
    const quotes: BitunixCfdQuote[] = [];

    const builtUrl = buildBitunixCfdWsUrl(undefined, 'trace-123');
    assert.match(builtUrl, /wss:\/\/api\.bitunix\.com\/b\/ws-cfd-market\//);
    assert.match(builtUrl, /from=trad/);
    assert.match(builtUrl, /transfer=pb/);
    assert.match(builtUrl, /traceId=trace-123/);

    const provider = new BitunixCfdProvider({
      wsPingIntervalMs: 60_000,
      onQuoteUpdate: (q) => quotes.push(q),
      wsFactory: () => {
        wsInstance = {
          readyState: 1,
          send: (data) => sentMessages.push(data),
          close: () => {},
          onopen: null,
          onmessage: null,
          onclose: null,
          onerror: null,
        };
        return wsInstance;
      },
      fetchFn: async () => mockJsonResponse({ code: '0', msg: 'SUCCESS', data: [] }),
    });

    const unsub = provider.subscribe('EURUSD', '15m', (bar) => bars.push(bar));
    assert.ok(wsInstance);
    (wsInstance as BitunixCfdWebSocketLike).onopen?.();

    const parsedSubs = sentMessages.map((m) => JSON.parse(m));
    assert.deepStrictEqual(parsedSubs, [
      { event: 'sub', channel: 'cfd_bid_kline_eurusd_15min' },
      { event: 'sub', channel: 'cfd_best_price_eurusd' },
    ]);

    const klineBuf = Buffer.from(
      'EiQwMWEyYTFlZi1lNWMyLTcyZmEtYTExNC00NGZiMzk4MzlkNGYaA3N1YiJtChpjZmRfYmlkX2tsaW5lX2V1cnVzZF8xNW1pbhADGk0KGTIwMjYtMTItMjNUMTY6MDY6MjIrMDg6MDASBkVVUlVTRBiA/63ZBiIHMS4wNjgzMSoHMS4wNjc5MzIHMS4wNjgzMzoHMS4wNjc3MyojMjAyNi0xMi0yM1QxNjowNjoyMy42NDk4NzA4NTQrMDg6MDA=',
      'base64'
    );
    const bestPriceBuf = Buffer.from(
      'EiQwMWEyYTFlZS1kMmY1LTc1NTktODJlNC1iMjFiYzRhYWE4ZWUaA3N1YiJRChVjZmRfYmVzdF9wcmljZV9ldXJ1c2QQASI2Cg0xNzk4MDEzMTEzNDcxEgZFVVJVU0QaBzEuMDY3ODIiBzEuMDY3OTEqCDEuMDY3ODY1MgExKiMyMDI2LTEyLTIzVDE2OjA1OjEzLjU0Nzg1NTUwNCswODowMA==',
      'base64'
    );

    (wsInstance as BitunixCfdWebSocketLike).onmessage?.({
      data: klineBuf.buffer.slice(klineBuf.byteOffset, klineBuf.byteOffset + klineBuf.byteLength),
    });
    assert.strictEqual(bars.length, 1);
    assert.ok(bars[0].time > 10_000_000_000, 'bar.time harus dalam milidetik');
    assert.strictEqual(bars[0].close, 1.06793);

    // Frame best_price harus mengupdate live spread & menggerakkan candle aktif tick-by-tick
    (wsInstance as BitunixCfdWebSocketLike).onmessage?.({
      data: bestPriceBuf.buffer.slice(
        bestPriceBuf.byteOffset,
        bestPriceBuf.byteOffset + bestPriceBuf.byteLength
      ),
    });
    unsub();

    assert.strictEqual(quotes.length, 1);
    assert.strictEqual(quotes[0].bid, 1.06782);
    assert.strictEqual(quotes[0].ask, 1.06791);
    assert.ok(Math.abs(quotes[0].spread - 0.00009) < 1e-9);
    assert.strictEqual(bars.length, 2);
    assert.strictEqual(bars[1].close, 1.06782);
    assert.strictEqual(bars[1].time, bars[0].time);
  });
});
