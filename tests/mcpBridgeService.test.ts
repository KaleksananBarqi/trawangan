import test from 'node:test';
import assert from 'node:assert/strict';
import {
  McpBridgeController,
  normalizeMcpDrawingSpec,
  buildMcpTradingPlanObject,
  mergeMcpTradingPlanRevision,
  type McpFrontendRequestPayload,
  type McpLiveSnapshotPayload,
} from '../src/lib/services/mcpBridgeService';

function createSnapshot(): McpLiveSnapshotPayload {
  return {
    workspaceId: 'ws-1',
    workspaceName: 'Main',
    layout: '1',
    activeCellIndex: 0,
    symbol: 'BTCUSDT',
    providerId: 'binance',
    timeframe: '1h',
    priceStyle: 'candles',
    timezone: 'Asia/Jakarta',
    visibleRange: { from: 100, to: 200 },
    lastPrice: 92500,
    cells: [{ symbol: 'BTCUSDT', providerId: 'binance', timeframe: '1h' }],
    indicators: [{ id: 'rsi-1', title: 'RSI', visible: true }],
    strategyReport: {
      netProfit: 1200,
      winRate: 0.6,
      trades: Array.from({ length: 5 }, (_, idx) => ({ id: idx + 1 })),
    },
    drawings: [{ id: 'line-1', type: 'trendline' }],
    activePlans: [{ id: 'plan-1', bias: 'long', entry: 91000 }],
    derivatives: { symbol: 'BTCUSDT', fundingRate: 0.0001 },
    macroEvents: [],
    updatedAt: 1700000000000,
  };
}

test('McpBridgeController meng-throttle sync_mcp_live_state dan membersihkan timer saat dispose', async () => {
  const calls: Array<{ cmd: string; args: unknown }> = [];
  let listenerCb: ((ev: { payload: McpFrontendRequestPayload }) => void) | null = null;
  let unlistenCalled = false;

  const ctrl = new McpBridgeController({
    throttleMs: 80,
    isTauriFn: () => true,
    invokeFn: async (cmd, args) => {
      calls.push({ cmd, args });
      return undefined as any;
    },
    listenFn: async (_ev, cb) => {
      listenerCb = cb;
      return () => {
        unlistenCalled = true;
      };
    },
  });

  await ctrl.attach({
    readLiveSnapshot: createSnapshot,
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].cmd, 'sync_mcp_live_state');
  assert.ok(listenerCb);

  // Panggilan beruntun cepat harus di-throttle menjadi maksimal 1 panggilan trailing
  ctrl.scheduleSync();
  ctrl.scheduleSync();
  ctrl.scheduleSync();
  assert.equal(calls.length, 1);

  await new Promise((r) => setTimeout(r, 110));
  assert.equal(calls.length, 2);

  ctrl.dispose();
  assert.equal(unlistenCalled, true);
});

test('McpBridgeController merutekan request on-demand dan mengirim resolve_mcp_frontend_response', async () => {
  const responses: Array<Record<string, unknown>> = [];

  const ctrl = new McpBridgeController({
    isTauriFn: () => true,
    invokeFn: async (cmd, args) => {
      if (cmd === 'resolve_mcp_frontend_response' && args) {
        responses.push(args);
      }
      return undefined as any;
    },
    listenFn: async () => () => {},
  });

  await ctrl.attach({
    readLiveSnapshot: createSnapshot,
    fetchOhlcv: async (sym, prov, tf, limit) => [
      { time: 1700000000000, open: 10, high: 12, low: 9, close: 11, volume: limit },
    ],
    searchSymbols: async (q) => [{ symbol: `${q}USDT`, providerId: 'bybit' }],
  });

  await ctrl.handleFrontendRequest({
    reqId: 'req-1',
    action: 'fetch_ohlcv',
    params: { symbol: 'ETHUSDT', providerId: 'bybit', timeframe: '4h', limit: 50 },
  });

  await ctrl.handleFrontendRequest({
    reqId: 'req-2',
    action: 'search_symbols',
    params: { query: 'SOL', limit: 10 },
  });

  await ctrl.handleFrontendRequest({
    reqId: 'req-3',
    action: 'unknown_action',
    params: {},
  });

  assert.equal(responses.length, 3);
  assert.equal(responses[0].reqId, 'req-1');
  assert.equal(responses[0].ok, true);
  assert.equal((responses[0].data as any).candles[0].volume, 50);

  assert.equal(responses[1].reqId, 'req-2');
  assert.equal(responses[1].ok, true);
  assert.equal((responses[1].data as any).results[0].symbol, 'SOLUSDT');

  assert.equal(responses[2].reqId, 'req-3');
  assert.equal(responses[2].ok, false);
  assert.match(String(responses[2].error), /tidak dikenal/);

  ctrl.dispose();
});

test('McpBridgeController enforce clean-default snapshot, 2MB fallback scale, dan validate_pine_script', async () => {
  const responses: Array<Record<string, unknown>> = [];
  const captureCalls: Array<{ branded: boolean; includeThesis: boolean; scale: 1 | 2 }> = [];

  const ctrl = new McpBridgeController({
    isTauriFn: () => true,
    invokeFn: async (cmd, args) => {
      if (cmd === 'resolve_mcp_frontend_response' && args) {
        responses.push(args);
      }
      return undefined as any;
    },
    listenFn: async () => () => {},
  });

  // Base64 string yang menghasilkan > 2 MB saat scale === 2, lalu < 2 MB saat scale === 1
  const oversizedB64 = 'A'.repeat(3_000_000);
  const smallPngB64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

  await ctrl.attach({
    readLiveSnapshot: createSnapshot,
    captureChartSnapshot: async (params) => {
      captureCalls.push({
        branded: params.branded,
        includeThesis: params.includeThesis,
        scale: params.scale,
      });
      return {
        imageBase64: params.scale === 2 ? `data:image/png;base64,${oversizedB64}` : smallPngB64,
        scale: params.scale,
        width: 800,
        height: 450,
      };
    },
    validatePineScript: async (params) => ({
      ok: true,
      declarationType: 'indicator',
      stage: 'passed',
      syntaxPassed: true,
      runtimePassed: true,
      message: `Validated for ${params.symbol}`,
      durationMs: 4,
      sampleBarsCount: 50,
    }),
  });

  await ctrl.handleFrontendRequest({
    reqId: 'snap-1',
    action: 'capture_chart_snapshot',
    params: { scope: 'active', scale: 2 },
  });

  await ctrl.handleFrontendRequest({
    reqId: 'pine-1',
    action: 'validate_pine_script',
    params: { code: '//@version=6\nindicator("T")\nplot(close)' },
  });

  assert.equal(captureCalls.length, 2);
  assert.deepEqual(captureCalls[0], { branded: false, includeThesis: false, scale: 2 });
  assert.deepEqual(captureCalls[1], { branded: false, includeThesis: false, scale: 1 });

  assert.equal(responses[0].reqId, 'snap-1');
  assert.equal(responses[0].ok, true);
  assert.equal((responses[0].data as any).imageBase64, smallPngB64);

  assert.equal(responses[1].reqId, 'pine-1');
  assert.equal(responses[1].ok, true);
  assert.equal((responses[1].data as any).ok, true);

  ctrl.dispose();
});

test('Helper Fase 3 menormalisasi drawing alias, menyematkan source mcp, dan membangun/merevisi Trade Plan', () => {
  const hline = normalizeMcpDrawingSpec(
    { type: 'horizontal_line', price: 94200, style: { lineColor: '#ff69b4' } },
    { tag: 'sr', fallbackTime: 1700000000000 }
  );
  assert.equal(hline.type, 'hline');
  assert.equal(hline.price, 94200);
  assert.equal(hline.metadata.source, 'mcp');
  assert.equal(hline.metadata.mcpTag, 'sr');
  assert.equal(hline.anchors[0].price, 94200);

  const fvg = normalizeMcpDrawingSpec({ type: 'fvg', text: 'FVG H4' });
  assert.equal(fvg.type, 'box');
  assert.equal(fvg.metadata.source, 'mcp');
  assert.equal(fvg.text.value, 'FVG H4');
  assert.equal(fvg.text.size, 'small');
  assert.equal(fvg.text.hAlign, 'left');
  assert.equal(fvg.text.vAlign, 'top');

  const styledText = normalizeMcpDrawingSpec({
    type: 'text',
    text: {
      value: 'BOS Bullish',
      fontSize: 24,
      bold: true,
      italic: true,
      halign: 'center',
      valign: 'middle',
      color: '#22C55E',
      backgroundColor: '#052E16',
      backgroundOpacity: 0.7,
    },
  });
  assert.equal(styledText.text.value, 'BOS Bullish');
  assert.equal(styledText.text.fontSize, 24);
  assert.equal(styledText.text.size, 'huge');
  assert.equal(styledText.text.hAlign, 'center');
  assert.equal(styledText.text.vAlign, 'center');
  assert.equal(styledText.text.bold, true);
  assert.equal(styledText.text.italic, true);
  assert.equal(styledText.text.backgroundColor, '#052E16');
  assert.equal(styledText.text.backgroundOpacity, 0.7);

  // Objek metrik hasil MCP tidak boleh diam-diam mengunci fontSize/size kecuali diminta eksplisit
  const metricPos = normalizeMcpDrawingSpec({
    type: 'long_position',
    text: { value: 'R:R 3.0' },
  });
  assert.equal(metricPos.type, 'position');
  assert.equal(metricPos.text.value, 'R:R 3.0');
  assert.equal(metricPos.text.fontSize, undefined);
  assert.equal(metricPos.text.size, undefined);

  const metricRangeExplicit = normalizeMcpDrawingSpec({
    type: 'datepricerange',
    text: { value: 'Impulse +5%', fontSize: 16 },
  });
  assert.equal(metricRangeExplicit.text.fontSize, 16);
  assert.equal(metricRangeExplicit.text.size, 'large');

  const jsonPlan = buildMcpTradingPlanObject(
    {
      symbol: 'ethusdt',
      direction: 'LONG',
      entry: 3200,
      entry2: 3150,
      stopLoss: 3080,
      targets: [3400, 3550],
      thesis: 'Sweep SSL H1 + FVG rebalance',
      confluences: ['OB 4H', 'Bullish Divergence'],
      riskPercent: 1.5,
    },
    { symbol: 'BTCUSDT', timeframe: '1h' }
  );
  assert.equal(jsonPlan.source, 'mcp');
  assert.equal(jsonPlan.symbol, 'ETHUSDT');
  assert.equal(jsonPlan.bias, 'bullish');
  assert.equal(jsonPlan.stopLoss, 3080);
  assert.equal(jsonPlan.targets.length, 2);

  const revised = mergeMcpTradingPlanRevision(jsonPlan, {
    stopLoss: 3100,
    targets: [3450],
  });
  assert.equal(revised.source, 'mcp');
  assert.equal(revised.stopLoss, 3100);
  assert.equal(revised.targets[0].price, 3450);

  const mdPlan = buildMcpTradingPlanObject(
    {
      markdown: '| Arah | LONG |\n| Entry | 90000 |\n| Stop Loss | 88500 |\n| TP1 | 93000 |',
    },
    { symbol: 'BTCUSDT', timeframe: '1h' }
  );
  assert.equal(mdPlan.source, 'mcp');
  assert.equal(mdPlan.entry, 90000);
  assert.equal(mdPlan.stopLoss, 88500);

  // Validasi harus menolak harga inkonsisten pada jalur Markdown maupun revisi parsial
  assert.throws(
    () =>
      buildMcpTradingPlanObject(
        {
          markdown: '| Arah | LONG |\n| Entry | 90000 |\n| Stop Loss | 92500 |\n| TP1 | 95000 |',
        },
        { symbol: 'BTCUSDT', timeframe: '1h' }
      ),
    /Validasi harga Trade Plan gagal/
  );
  assert.throws(
    () =>
      mergeMcpTradingPlanRevision(jsonPlan, {
        stopLoss: 3500,
      }),
    /Validasi harga Trade Plan gagal/
  );
});

test('McpBridgeController merutekan seluruh 11 aksi mutasi Fase 3 secara akurat', async () => {
  const responses: Array<Record<string, unknown>> = [];
  const invokedActions: string[] = [];

  const ctrl = new McpBridgeController({
    isTauriFn: () => true,
    invokeFn: async (cmd, args) => {
      if (cmd === 'resolve_mcp_frontend_response' && args) {
        responses.push(args);
      }
      return undefined as any;
    },
    listenFn: async () => () => {},
  });

  await ctrl.attach({
    readLiveSnapshot: createSnapshot,
    focusChartSymbol: async (p) => {
      invokedActions.push(`focus:${p.symbol}`);
      return { ok: true };
    },
    setChartViewport: async (p) => {
      invokedActions.push(`viewport:${p.action}`);
      return { ok: true };
    },
    manageChartIndicators: async (p) => {
      invokedActions.push(`ind:${p.action}:${p.indicatorType}`);
      return { ok: true };
    },
    addChartDrawings: async (p) => {
      invokedActions.push(`draw:add:${p.drawings.length}`);
      return { ok: true, count: p.drawings.length };
    },
    updateChartDrawing: async (p) => {
      invokedActions.push(`draw:upd:${p.id}`);
      return { ok: true };
    },
    removeChartDrawings: async (p) => {
      invokedActions.push(`draw:del:${p.clearAiOnly}`);
      return { ok: true };
    },
    createTradingPlan: async () => {
      invokedActions.push('plan:create');
      return { ok: true };
    },
    updateTradingPlan: async () => {
      invokedActions.push('plan:update');
      return { ok: true };
    },
    removeTradingPlan: async () => {
      invokedActions.push('plan:remove');
      return { ok: true };
    },
    createPriceAlert: async (p) => {
      invokedActions.push(`alert:create:${p.symbol}`);
      return { ok: true };
    },
    deletePriceAlert: async (p) => {
      invokedActions.push(`alert:delete:${p.id}`);
      return { ok: true };
    },
  });

  const actions: Array<{ action: string; params: Record<string, any> }> = [
    { action: 'focus_chart_symbol', params: { symbol: 'SOLUSDT', timeframe: '4h' } },
    { action: 'set_chart_viewport', params: { action: 'fit_content' } },
    { action: 'manage_chart_indicators', params: { action: 'add', indicatorType: 'EMA' } },
    { action: 'add_chart_drawings', params: { drawings: [{ type: 'hline', price: 90000 }] } },
    { action: 'update_chart_drawing', params: { id: 'drw-1', price: 90500 } },
    { action: 'remove_chart_drawings', params: { clearAiOnly: true } },
    { action: 'create_trading_plan', params: { direction: 'LONG', entry: 90000, stopLoss: 88000 } },
    { action: 'update_trading_plan', params: { stopLoss: 88500 } },
    { action: 'remove_trading_plan', params: { aiOnly: true } },
    { action: 'create_price_alert', params: { symbol: 'BTCUSDT', targetPrice: 95000 } },
    { action: 'delete_price_alert', params: { id: 'alt-1' } },
  ];

  for (let i = 0; i < actions.length; i++) {
    await ctrl.handleFrontendRequest({
      reqId: `mut-${i}`,
      action: actions[i].action,
      params: actions[i].params,
    });
  }

  assert.equal(responses.length, 11);
  assert.ok(responses.every((r) => r.ok === true));
  assert.deepEqual(invokedActions, [
    'focus:SOLUSDT',
    'viewport:fit_content',
    'ind:add:EMA',
    'draw:add:1',
    'draw:upd:drw-1',
    'draw:del:true',
    'plan:create',
    'plan:update',
    'plan:remove',
    'alert:create:BTCUSDT',
    'alert:delete:alt-1',
  ]);

  ctrl.dispose();
});
