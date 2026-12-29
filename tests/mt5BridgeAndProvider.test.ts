import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import {
  extractMt5PortFromEndpoint,
  parseManualNumericInput,
  placeManualBrokerOrder,
  closeManualBrokerPosition,
  modifyManualBrokerPosition,
} from '../src/lib/services/brokerBridgeService';
import { generateMt5ExpertAdvisorSource } from '../src/lib/data/mt5BridgeAdvisorTemplate';
import { DEFAULT_PROVIDERS } from '../src/lib/services/market/constants';
import { MarketFeedService, resolveSymbolProvider } from '../src/lib/services/market';
import { Mt5Adapter } from '../src/lib/services/market/adapters/mt5Adapter';
import { Mt5ChartProvider } from '../src/lib/services/mt5ChartProvider';
import { isPerpetualInstrument } from '../src/lib/services/market/derivativesTelemetryService';
import { StreamGuardCoordinator, wrapProviderWithStreamGuard } from '../src/lib/services/streamHealthGuard';
import { ChartSessionController } from '../src/lib/services/chartSessionController';
import { SymbolSearchEngine } from '../src/lib/services/market/symbolSearchService';
import {
  resolveVelaSymbolKey,
  routeVenueForSymbol,
  getCellMarketIdentity,
  resolveDrawingStorageKey,
  parseInstrumentIdentity,
} from '../src/lib/services/instrumentIdentity';
import { formatWatchlistEntry, parseWatchlistEntry } from '../src/lib/services/watchlistUtils';

describe('Issue #237: Direct MT5 Local Bridge (Phase 1 + Phase 2 + Tutorial)', () => {
  test('Slice 1: Dynamic port extraction dan EA TrawanganMT5Bridge.mq5 mencakup Phase 1 + Phase 2 lengkap', () => {
    assert.strictEqual(extractMt5PortFromEndpoint('http://127.0.0.1:16888'), 16888);
    assert.strictEqual(extractMt5PortFromEndpoint('http://localhost:17001/'), 17001);
    assert.strictEqual(extractMt5PortFromEndpoint(''), 15555);
    assert.strictEqual(extractMt5PortFromEndpoint(undefined), 15555);

    const ea = generateMt5ExpertAdvisorSource(16888, 'token-rahasia');
    assert.ok(ea.includes('http://127.0.0.1:16888'), 'EA harus memakai port dinamis');
    assert.ok(ea.includes('token-rahasia'), 'EA harus menyematkan token lokal');

    // Canonical JSON snapshot fields
    assert.ok(ea.includes('\\"ticket\\":%I64u') || ea.includes('\\"ticket\\"'), 'Positions/Orders harus mengirim field ticket');
    assert.ok(ea.includes('string pattern = "\\"" + key + "\\":\\"";'), 'ExtractJsonString harus memakai escape quote MQL5 yang valid');
    assert.ok(ea.includes('int end = StringFind(json, "\\"", start);'), 'ExtractJsonString StringFind harus memakai escape quote MQL5 yang valid');
    assert.ok(ea.includes('ExtractJsonUlong'), 'EA harus mendukung parsing ticket string & integer via ExtractJsonUlong');
    assert.ok(ea.includes('SetTypeFillingBySymbol'), 'EA harus menyesuaikan filling mode simbol broker');
    assert.ok(ea.includes('WebRequest gagal'), 'EA harus mencatat kegagalan WebRequest ke tab Experts');
    assert.ok(ea.includes('\\"volume\\":'), 'Positions/Orders harus mengirim field volume');
    assert.ok(ea.includes('\\"priceOpen\\":'), 'Positions harus mengirim priceOpen');
    assert.ok(ea.includes('\\"priceCurrent\\":'), 'Positions harus mengirim priceCurrent');
    assert.ok(ea.includes('\\"profit\\":'), 'Positions harus mengirim profit');
    assert.ok(ea.includes('\\"sl\\":') && ea.includes('\\"tp\\":'), 'Positions/Orders harus mengirim sl & tp');

    // Phase 1 execution actions + ACK
    assert.ok(ea.includes('/mt5-ack'), 'EA harus mengirim ACK ke /mt5-ack');
    assert.ok(ea.includes('BuyStop') && ea.includes('SellStop'), 'EA harus mendukung STOP order');
    assert.ok(ea.includes('PositionClosePartial') && ea.includes('PositionClose'), 'EA harus mendukung CLOSE penuh & parsial');
    assert.ok(ea.includes('PositionModify'), 'EA harus mendukung MODIFY SL/TP');

    // Phase 2 feed & symbol sync
    assert.ok(ea.includes('SymbolsTotal(true)') && ea.includes('/mt5-symbols'), 'EA harus menyinkronkan simbol MarketWatch ke /mt5-symbols');
    assert.ok(ea.includes('CopyRates') && ea.includes('/mt5-rates'), 'EA harus menangani RATES dengan CopyRates ke /mt5-rates');
    assert.ok(ea.includes('watchSymbols') && ea.includes('SymbolInfoTick') && ea.includes('/mt5-ticks'), 'EA harus mengirim tick real-time watchSymbols ke /mt5-ticks');

    // v2.10 Native Protection, Contract Specs, Modify Pending Order, & History
    assert.ok(ea.includes('contractSize') && ea.includes('tickValue') && ea.includes('volumeStep'), 'EA harus mengirim spesifikasi kontrak untuk Risk Calculator');
    assert.ok(ea.includes('MODIFY_ORDER') && ea.includes('OrderModify'), 'EA harus mendukung geser pending order');
    assert.ok(ea.includes('SET_PROTECTION') && ea.includes('CLEAR_PROTECTION') && ea.includes('trawangan_protections.csv'), 'EA harus mendukung proteksi Auto-BEP/Trailing/Partial TP tahan restart');
    assert.ok(ea.includes('HISTORY') && ea.includes('/mt5-history') && ea.includes('HistorySelect'), 'EA harus mendukung riwayat trade tertutup');

    // v2.11 Per-symbol Market Status & Multi-level Partial TP/SL
    assert.ok(ea.includes('EvaluateSymbolMarketStatus') && ea.includes('SymbolInfoSessionTrade') && ea.includes('marketStatus'), 'EA v2.11 harus mengirim status sesi market per simbol');
    assert.ok(ea.includes('SET_PARTIAL_LEVEL') && ea.includes('MODIFY_PARTIAL_LEVEL') && ea.includes('DELETE_PARTIAL_LEVEL'), 'EA v2.11 harus mendukung multi-level Partial TP/SL');
    assert.ok(ea.includes('trawangan_partial_levels.csv') && ea.includes('partialLevels'), 'EA v2.11 harus mem-persist dan mengirim partialLevels');
  });

  test('Slice 2: Validasi STOP order, Close Position (full & partial), dan Modify SL/TP di brokerBridgeService', async () => {
    await assert.rejects(
      () =>
        placeManualBrokerOrder({
          broker_id: 'mt5',
          symbol: 'XAUUSDm',
          side: 'BUY',
          order_type: 'STOP',
          quantity: 0.1,
        }),
      /Harga STOP harus lebih besar dari 0/
    );

    const stopOk = await placeManualBrokerOrder({
      broker_id: 'mt5',
      symbol: 'XAUUSDm',
      side: 'BUY',
      order_type: 'STOP',
      quantity: 0.1,
      price: 2660.5,
      stop_loss: 2650,
      take_profit: 2690,
    });
    assert.strictEqual(stopOk.success, true);

    await assert.rejects(
      () => closeManualBrokerPosition('mt5', 'XAUUSDm', '12345', 'LONG', 0),
      /lebih besar dari 0/
    );
    const fullClose = await closeManualBrokerPosition('mt5', 'XAUUSDm', '12345', 'LONG');
    assert.strictEqual(fullClose.success, true);
    const partialClose = await closeManualBrokerPosition('mt5', 'XAUUSDm', '12345', 'LONG', 0.05);
    assert.strictEqual(partialClose.success, true);
    const modResp = await modifyManualBrokerPosition('mt5', 'XAUUSDm', '12345', 2652.0, 2685.0);
    assert.strictEqual(modResp.success, true);
  });

  test('Slice 3: Preservasi case asli simbol MT5 (MT5:XAUUSDm) di seluruh routing, identity, watchlist, dan search', async () => {
    const mt5Prov = DEFAULT_PROVIDERS.find((p) => p.id === 'mt5');
    assert.ok(mt5Prov, 'DEFAULT_PROVIDERS harus menyertakan mt5');
    assert.strictEqual(mt5Prov.is_active, false);

    // Case asli suffix broker harus tetap utuh (XAUUSDm, bukan XAUUSDM)
    assert.deepStrictEqual(resolveSymbolProvider('MT5:XAUUSDm', 'binance'), {
      providerId: 'mt5',
      cleanSymbol: 'XAUUSDm',
    });
    assert.deepStrictEqual(resolveSymbolProvider('XAUUSDm', 'mt5'), {
      providerId: 'mt5',
      cleanSymbol: 'XAUUSDm',
    });
    assert.strictEqual(resolveVelaSymbolKey('MT5:XAUUSDm', 'binance'), 'mt5:XAUUSDm');
    assert.strictEqual(resolveVelaSymbolKey('XAUUSDm', 'mt5'), 'mt5:XAUUSDm');
    assert.strictEqual(routeVenueForSymbol('MT5:XAUUSDm', 'binance'), 'mt5');
    assert.deepStrictEqual(getCellMarketIdentity({ symbol: 'MT5:XAUUSDm' }), {
      providerId: 'mt5',
      symbol: 'XAUUSDm',
    });
    assert.strictEqual(resolveDrawingStorageKey('mt5', 'XAUUSDm', 'default'), 'default:mt5:XAUUSDm');
    assert.strictEqual(parseInstrumentIdentity('MT5:XAUUSDm').symbol, 'XAUUSDm');

    // Watchlist format & parse
    assert.strictEqual(formatWatchlistEntry('XAUUSDm', 'MetaTrader 5'), 'mt5:XAUUSDm');
    assert.deepStrictEqual(parseWatchlistEntry('mt5:XAUUSDm'), {
      providerId: 'mt5',
      symbol: 'XAUUSDm',
    });

    // Mt5Adapter & SymbolSearchEngine
    const adapter = new Mt5Adapter({
      fetchSymbolsFn: async () => [
        {
          symbol: 'XAUUSDm',
          description: 'Gold vs US Dollar Micro',
          digits: 2,
          point: 0.01,
          tick_size: 0.01,
          bid: 2651.2,
          ask: 2651.5,
          spread: 30,
          updated_at_ms: Date.now(),
        },
        {
          symbol: 'EURUSD.raw',
          description: 'Euro vs US Dollar Raw',
          digits: 5,
          point: 0.00001,
          tick_size: 0.00001,
          bid: 1.085,
          ask: 1.0851,
          spread: 1,
          updated_at_ms: Date.now(),
        },
      ],
    });

    const engine = new SymbolSearchEngine();
    engine.registerAdapter(adapter);
    const results = await engine.search('MT5:XAUUSDm');
    assert.ok(results.length >= 1);
    assert.strictEqual(results[0].symbol, 'XAUUSDm');
    assert.strictEqual(results[0].provider, 'MetaTrader 5');

    // MarketFeedService juga mendaftarkan adapter mt5
    const feed = new MarketFeedService();
    assert.strictEqual(feed.getAdapter('mt5').id, 'mt5');
    feed.destroy();
  });

  test('Slice 4: Mt5ChartProvider OHLCV + live tick aggregation, ChartSessionController, NON_DERIVATIVE_PROVIDERS & streamHealthGuard', async () => {
    const watchedCalls: string[][] = [];
    type TickHandler = (tick: { symbol: string; time_ms: number; bid: number; ask: number; last: number; volume: number }) => void;
    const tickState: { cb: TickHandler | null } = { cb: null };

    const provider = new Mt5ChartProvider({
      fetchCandlesFn: async (sym, tf, limit) => {
        assert.strictEqual(sym, 'XAUUSDm');
        assert.strictEqual(tf, '15m');
        assert.strictEqual(limit, 100);
        return [
          {
            time: 1_700_000_000_000,
            open: 2650.0,
            high: 2652.0,
            low: 2649.0,
            close: 2651.5,
            volume: 100,
          },
        ];
      },
      fetchSymbolsFn: async () => [
        {
          symbol: 'XAUUSDm',
          description: 'Gold Micro',
          digits: 2,
          point: 0.01,
          tick_size: 0.01,
          bid: 2651.5,
          ask: 2651.8,
          spread: 30,
          updated_at_ms: Date.now(),
        },
      ],
      setWatchSymbolsFn: async (syms) => {
        watchedCalls.push([...syms]);
      },
      listenTickFn: (cb) => {
        tickState.cb = cb;
        return () => {
          tickState.cb = null;
        };
      },
    });

    const bars = await provider.getBars('mt5:XAUUSDm', '15m', { countBack: 100 });
    assert.strictEqual(bars.length, 1);
    assert.strictEqual(bars[0].close, 2651.5);

    const symInfo = await provider.getSymbolInfo('mt5:XAUUSDm');
    assert.strictEqual(symInfo.ticker, 'XAUUSDm');
    assert.strictEqual(symInfo.pricescale, 100);

    const receivedBars: any[] = [];
    const unsub = provider.subscribe('mt5:XAUUSDm', '15m', (b) => {
      receivedBars.push(b);
    });
    await new Promise((r) => setTimeout(r, 10));
    assert.ok(watchedCalls.some((w) => w.includes('XAUUSDm')), 'Subscribe harus mendaftarkan XAUUSDm ke watchSymbols');
    assert.ok(tickState.cb, 'Harus mendengarkan event mt5-tick');

    // Emit 2 tick dalam bucket 15m yang sama (bucket = 1_700_000_100_000 ms)
    const baseMs = 1_700_000_100_000;
    const emitTick = tickState.cb!;
    emitTick({ symbol: 'XAUUSDm', time_ms: baseMs, bid: 2652.0, ask: 2652.3, last: 2652.0, volume: 1 });
    emitTick({ symbol: 'XAUUSDm', time_ms: baseMs + 5000, bid: 2654.2, ask: 2654.5, last: 2654.2, volume: 2 });
    // Tick simbol lain harus diabaikan
    emitTick({ symbol: 'EURUSDm', time_ms: baseMs + 6000, bid: 1.09, ask: 1.091, last: 1.09, volume: 1 });

    assert.strictEqual(receivedBars.length, 2);
    assert.strictEqual(receivedBars[1].open, 2652.0);
    assert.strictEqual(receivedBars[1].high, 2654.2);
    assert.strictEqual(receivedBars[1].close, 2654.2);
    assert.strictEqual(receivedBars[1].volume, 3);

    unsub();
    await new Promise((r) => setTimeout(r, 10));
    assert.deepStrictEqual(watchedCalls[watchedCalls.length - 1], []);

    // Guard derivatif & streamHealthGuard
    assert.strictEqual(isPerpetualInstrument('XAUUSDm', 'mt5'), false);
    const coord = new StreamGuardCoordinator();
    const guarded = wrapProviderWithStreamGuard(provider as any, 'mt5', coord);
    assert.ok(guarded);

    // ChartSessionController mendaftarkan mt5 factory
    let capturedProviders: Record<string, any> = {};
    const controller = new ChartSessionController({
      symbol: 'XAUUSDm',
      timeframe: '15m',
      providerId: 'mt5',
      workspaceFactory: (_c, cfg) => {
        capturedProviders = cfg.providers || {};
        return {
          getActiveCell: () => null,
          getCells: () => [],
          on: () => () => {},
          destroy: () => {},
        };
      },
    });
    controller.attach({} as HTMLElement);
    assert.ok(typeof capturedProviders.mt5 === 'function', 'ChartSessionController harus mendaftarkan factory provider mt5');
    controller.destroy();
  });

  test('Slice 5: Kontrak UI OrderExecutionTab, BrokerExecutionTab (tanpa hardcode 15555), SymbolSearchModal, HelpTab, & Mt5SetupTutorialModal', () => {
    const root = process.cwd();
    const tutorialSrc = fs.readFileSync(
      path.join(root, 'src/lib/components/Mt5SetupTutorialModal.svelte'),
      'utf8'
    );
    const brokerTabSrc = fs.readFileSync(
      path.join(root, 'src/lib/components/settings/BrokerExecutionTab.svelte'),
      'utf8'
    );
    const orderTabSrc = fs.readFileSync(
      path.join(root, 'src/lib/components/right-dock/OrderExecutionTab.svelte'),
      'utf8'
    );
    const helpTabSrc = fs.readFileSync(
      path.join(root, 'src/lib/components/settings/HelpTab.svelte'),
      'utf8'
    );
    const searchModalSrc = fs.readFileSync(
      path.join(root, 'src/lib/components/SymbolSearchModal.svelte'),
      'utf8'
    );

    // Tutorial Modal: 3 bahasa, Linux/Wine & Windows, Allow WebRequest dinamis, Algo Trading, MT5: search, kode error
    assert.ok(tutorialSrc.includes('$tr('), 'Tutorial modal harus mendukung 3 bahasa jv/id/en');
    assert.ok(tutorialSrc.includes('Linux') && tutorialSrc.includes('Wine'), 'Harus memuat panduan Windows & Linux/Wine');
    assert.ok(tutorialSrc.includes('Allow WebRequest'), 'Harus memuat langkah Allow WebRequest');
    assert.ok(tutorialSrc.includes('Algo Trading'), 'Harus memuat aktivasi Algo Trading');
    assert.ok(tutorialSrc.includes('MT5:'), 'Harus memuat panduan pencarian MT5:');
    for (const code of ['4060', '10018', '10016', '10019']) {
      assert.ok(tutorialSrc.includes(code), `Harus memuat troubleshooting kode error MT5 ${code}`);
    }
    assert.ok(tutorialSrc.includes('--bg-surface') && tutorialSrc.includes('--bg-panel'));

    // BrokerExecutionTab: tidak ada hardcode 15555 pada download/copy/preview EA
    assert.ok(!brokerTabSrc.includes('generateMt5ExpertAdvisorSource(15555'), 'Tidak boleh hardcode 15555 di generateMt5ExpertAdvisorSource');
    assert.ok(!brokerTabSrc.includes('downloadMt5ExpertAdvisorFile(15555'), 'Tidak boleh hardcode 15555 di downloadMt5ExpertAdvisorFile');
    assert.ok(brokerTabSrc.includes('extractMt5PortFromEndpoint'), 'Harus memakai extractMt5PortFromEndpoint');
    assert.ok(brokerTabSrc.includes('Mt5SetupTutorialModal'), 'BrokerExecutionTab harus menautkan Mt5SetupTutorialModal');
    assert.ok(brokerTabSrc.includes('handleCopyMt5WebRequestUrl'), 'Tutorial inline MT5 harus punya tombol salin URL WebRequest');
    assert.ok(tutorialSrc.includes('inline-copy-btn') && tutorialSrc.includes('handleCopyUrl'), 'Tutorial modal MT5 harus punya tombol salin URL WebRequest');

    // OrderExecutionTab: Market/Limit/Stop, Close 25%/50%/100%, Modify SL/TP, auto-refresh, tutorial link, decoupled ADR-0031
    assert.ok(orderTabSrc.includes("'STOP'") && orderTabSrc.includes('STOP'));
    assert.ok(orderTabSrc.includes('parseManualNumericInput'), 'Input numerik Svelte 5 harus diurai aman tanpa .trim() pada number');
    assert.strictEqual(parseManualNumericInput(3650.5), 3650.5);
    assert.strictEqual(parseManualNumericInput(' 3680.25 '), 3680.25);
    assert.strictEqual(parseManualNumericInput(''), undefined);
    assert.strictEqual(parseManualNumericInput(null), undefined);
    const sessionStoreSrc = fs.readFileSync(
      path.join(root, 'src/lib/services/brokerSessionStore.ts'),
      'utf8'
    );
    const chartOverlaySrc = fs.readFileSync(
      path.join(root, 'src/lib/components/chart/ChartTradingOverlay.svelte'),
      'utf8'
    );
    const quickBarSrc = fs.readFileSync(
      path.join(root, 'src/lib/components/chart/FloatingQuickTradeBar.svelte'),
      'utf8'
    );
    const bottomDrawerSrc = fs.readFileSync(
      path.join(root, 'src/lib/components/broker/BottomTradingDrawer.svelte'),
      'utf8'
    );
    const protModalSrc = fs.readFileSync(
      path.join(root, 'src/lib/components/broker/BrokerProtectionModal.svelte'),
      'utf8'
    );

    const brokerActionsSrc = fs.readFileSync(
      path.join(root, 'src/lib/services/brokerActions.ts'),
      'utf8'
    );
    const protectionDraftSrc = fs.readFileSync(
      path.join(root, 'src/lib/services/protectionDraft.ts'),
      'utf8'
    );

    assert.ok(orderTabSrc.includes('brokerActions') && brokerActionsSrc.includes('closeManualBrokerPosition'));
    assert.ok(brokerActionsSrc.includes('modifyManualBrokerPosition'));
    assert.ok(orderTabSrc.includes('25%') && orderTabSrc.includes('50%') && orderTabSrc.includes('100%'));
    assert.ok(
      orderTabSrc.includes('acquirePolling') &&
        sessionStoreSrc.includes('acquirePolling') &&
        sessionStoreSrc.includes('setTimeout') &&
        sessionStoreSrc.includes('clearTimeout')
    );
    assert.ok(orderTabSrc.includes('calculateManualOrderSize') && orderTabSrc.includes('risk_pct') && orderTabSrc.includes('risk_usd'));
    assert.ok(orderTabSrc.includes('Mt5SetupTutorialModal'));
    assert.ok(!orderTabSrc.includes('tradingPlans') && !orderTabSrc.includes('TradePlanTab'));

    // Trading UX & 2 Sakelar Instan Terpisah (ADR-0031 v2)
    assert.ok(brokerTabSrc.includes('brokerInstantDrag') && brokerTabSrc.includes('brokerOneClickOrder'));
    assert.ok(brokerTabSrc.includes('brokerFloatingQuickTrade') && brokerTabSrc.includes('brokerShowChartLines'));
    assert.ok(chartOverlaySrc.includes('floating-confirm-bar') && chartOverlaySrc.includes('instantDrag'));
    assert.ok(chartOverlaySrc.includes('startEntryTpSlHandle') && chartOverlaySrc.includes('calculateLevelMetrics'));
    assert.ok(chartOverlaySrc.includes('ep-toggle') && chartOverlaySrc.includes('PartialLevelPopover'));
    assert.ok(quickBarSrc.includes('quick-trade-pill') && quickBarSrc.includes('oneClickOrder'));
    assert.ok(bottomDrawerSrc.includes('startVerticalResizeSession') && bottomDrawerSrc.includes('brokerActions.closeAllPositions'));
    assert.ok(brokerActionsSrc.includes('closeAllBrokerPositions'));
    assert.ok(protModalSrc.includes('brokerActions.upsertProtection') && protectionDraftSrc.includes('toMt5ProtectionUpsertPayload'));
    assert.ok(protModalSrc.includes('trawangan_protections.csv'));

    // HelpTab & SymbolSearchModal
    assert.ok(helpTabSrc.includes('Mt5SetupTutorialModal'));
    assert.ok(searchModalSrc.includes("selectedExchange === 'mt5'") || searchModalSrc.includes("'mt5'"));
    assert.ok(searchModalSrc.includes('MetaTrader 5'));
  });

  test('v2.11: Mt5ChartProvider.getCalendar sinkron status CLOSED/OPEN & EA v2.11 memuat Market Status + Multi-Level Partial', async () => {
    const providerClosed = new Mt5ChartProvider({
      fetchSymbolsFn: async () => [
        {
          symbol: 'XAUUSD',
          description: 'Gold',
          digits: 2,
          point: 0.01,
          tick_size: 0.01,
          bid: 2650,
          ask: 2650.25,
          spread: 25,
          updated_at_ms: Date.now(),
          market_status: 'CLOSED',
          trade_mode: 4,
          next_open_ms: Date.now() + 3_600_000,
        },
      ],
    });
    const info = await providerClosed.getSymbolInfo('mt5:XAUUSD');
    assert.strictEqual(info.session, '0000-2359');
    const now = Date.now();
    const regClosed = await providerClosed.getCalendar('mt5:XAUUSD', { session: 'regular' });
    assert.strictEqual(regClosed.some(([s, e]) => now >= s && now < e), false);

    const ea = generateMt5ExpertAdvisorSource(15555, 'tok-v212');
    assert.ok(ea.includes('#property version   "2.12"'));
    assert.ok(ea.includes('\\"eaVersion\\":\\"2.12\\"'));
    assert.ok(ea.includes('EvaluateSymbolMarketStatus'));
    assert.ok(ea.includes('SymbolInfoSessionTrade'));
    assert.ok(ea.includes('SET_PARTIAL_LEVEL'));
    assert.ok(ea.includes('MODIFY_PARTIAL_LEVEL'));
    assert.ok(ea.includes('DELETE_PARTIAL_LEVEL'));
    assert.ok(ea.includes('partialLevels'));
    // v2.12 Pre-Setup Pending ARMED + Trailing R + backward-compatible CSV
    assert.ok(ea.includes('trailDistR') && ea.includes('trailActR'));
    assert.ok(ea.includes('isPendingArmed') && ea.includes('riskSyncedOnFill'));
    assert.ok(ea.includes('OrderSelect(ticket)') && ea.includes('if(n >= 21)') && ea.includes('if(n < 17) continue;'));
  });
});
