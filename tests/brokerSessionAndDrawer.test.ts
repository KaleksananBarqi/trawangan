import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import {
  BrokerSessionStore,
  diffBrokerExecutionEvents,
} from '../src/lib/services/brokerSessionStore';
import { WorkspaceShellService } from '../src/lib/services/workspaceShellService';
import {
  clampDrawerHeight,
  startVerticalResizeSession,
} from '../src/lib/services/panelResizeHelper';
import { createDefaultCommandDispatcher } from '../src/lib/services/commandDispatcher';

describe('BrokerSessionStore, Diff Feedback, & Bottom Trading Drawer', () => {
  test('diffBrokerExecutionEvents mendeteksi posisi terbuka, close profit/loss, dan Auto-BEP/Partial', () => {
    const events1 = diffBrokerExecutionEvents({
      prevPositions: [],
      nextPositions: [
        {
          id: '101',
          symbol: 'XAUUSD',
          side: 'LONG',
          size: 0.05,
          entry_price: 3680,
          unrealized_pnl: 0,
        },
      ],
      prevOrders: [
        { order_id: 'ord-1', symbol: 'XAUUSD', side: 'BUY', order_type: 'LIMIT', price: 3680, quantity: 0.05 },
      ],
      nextOrders: [],
      prevProtections: [],
      nextProtections: [],
    });
    assert.strictEqual(events1.length, 1);
    assert.strictEqual(events1[0].kind, 'filled');

    const events2 = diffBrokerExecutionEvents({
      prevPositions: [
        {
          id: '101',
          symbol: 'XAUUSD',
          side: 'LONG',
          size: 0.05,
          entry_price: 3680,
          unrealized_pnl: 42.5,
        },
      ],
      nextPositions: [],
      prevOrders: [],
      nextOrders: [],
      prevProtections: [
        {
          ticket: '102',
          symbol: 'EURUSD',
          bep_enabled: true,
          bep_trigger_r: 1,
          bep_trigger_price: 0,
          bep_offset_pts: 2,
          initial_risk_price: 0.002,
          bep_done: false,
          trail_enabled: false,
          trail_dist_pts: 0,
          trail_step_pts: 0,
          trail_act_pts: 0,
          trail_dist_r: 0,
          trail_act_r: 0,
          is_pending_armed: true,
          partial_enabled: true,
          partial_price: 1.09,
          partial_r: 0,
          partial_pct: 50,
          bep_after_partial: true,
          partial_done: false,
        },
      ],
      nextProtections: [
        {
          ticket: '102',
          symbol: 'EURUSD',
          bep_enabled: true,
          bep_trigger_r: 1,
          bep_trigger_price: 0,
          bep_offset_pts: 2,
          initial_risk_price: 0.002,
          bep_done: true,
          trail_enabled: false,
          trail_dist_pts: 0,
          trail_step_pts: 0,
          trail_act_pts: 0,
          trail_dist_r: 0,
          trail_act_r: 0,
          is_pending_armed: false,
          partial_enabled: true,
          partial_price: 1.09,
          partial_r: 0,
          partial_pct: 50,
          bep_after_partial: true,
          partial_done: true,
        },
      ],
    });
    assert.ok(events2.some((e) => e.kind === 'profit'));
    assert.ok(events2.filter((e) => e.kind === 'protection').length === 3);
    assert.ok(events2.some((e) => e.message.includes('kejemput')));
  });

  test('BrokerSessionStore mematikan state saat bridgeActive=false dan memicu audio saat diff terdeteksi', async () => {
    const played: string[] = [];
    let pollStep = 0;

    const store = new BrokerSessionStore({
      listBrokerConfigsFn: async () => [
        {
          broker_id: 'mt5',
          market_mode: 'cfd',
          api_key_masked: 'MT5_••••',
          has_secret: true,
          endpoint_url: 'http://127.0.0.1:15555',
          is_verified: true,
          updated_at: Date.now(),
        },
      ],
      getBrokerAccountStateFn: async () => {
        pollStep += 1;
        return {
          summary: {
            broker_id: 'mt5',
            connected: true,
            currency: 'USD',
            balance: 10_000,
            equity: 10_020,
            available_margin: 9_800,
            server_info: 'Headway-Demo',
          },
          positions:
            pollStep >= 2
              ? [
                  {
                    id: '555',
                    symbol: 'XAUUSD',
                    side: 'LONG',
                    size: 0.05,
                    entry_price: 3680,
                    unrealized_pnl: 20,
                  },
                ]
              : [],
          openOrders: [],
        };
      },
      getMt5ProtectionsFn: async () => [],
      getMt5SymbolsFn: async () => [],
      playSoundFn: (kind, enabled) => {
        if (enabled) played.push(kind);
      },
    });

    store.setPreferences({ bridgeActive: true, selectedBroker: 'mt5', audioEnabled: true });
    await store.refreshAccount(false);
    await store.refreshAccount(true);

    assert.strictEqual(store.getSnapshot().positions.length, 1);
    assert.deepStrictEqual(played, ['filled']);

    // Saat bridge dimatikan, seluruh state posisi/summary dibersihkan
    store.setPreferences({ bridgeActive: false });
    const cleared = store.getSnapshot();
    assert.strictEqual(cleared.summary, null);
    assert.strictEqual(cleared.positions.length, 0);
  });

  test('WorkspaceShellService & startVerticalResizeSession mengelola tinggi/tab Bottom Trading Drawer', () => {
    const storeMap = new Map<string, unknown>();
    const fakePersistence = {
      getUiPreferenceSync: <T,>(k: string) => (storeMap.get(k) as T) ?? null,
      setUiPreference: async (k: string, v: unknown) => {
        storeMap.set(k, v);
      },
    };

    const shell = new WorkspaceShellService(fakePersistence as any);
    assert.strictEqual(shell.getSnapshot().bottomTradingDrawer.isOpen, false);

    shell.setBottomTradingTab('history');
    shell.setBottomTradingHeight(280);
    assert.strictEqual(shell.getSnapshot().bottomTradingDrawer.isOpen, true);
    assert.strictEqual(shell.getSnapshot().bottomTradingDrawer.activeTab, 'history');
    assert.strictEqual(shell.getSnapshot().bottomTradingDrawer.heightPx, 280);

    const reloaded = new WorkspaceShellService(fakePersistence as any);
    assert.strictEqual(reloaded.getSnapshot().bottomTradingDrawer.activeTab, 'history');
    assert.strictEqual(reloaded.getSnapshot().bottomTradingDrawer.heightPx, 280);

    // Uji clampDrawerHeight & startVerticalResizeSession
    assert.strictEqual(clampDrawerHeight(900, 130, 460, 800, 0.5), 400);
    const listeners: Record<string, (ev: any) => void> = {};
    let resizedTo = 210;
    const fakeWin = {
      innerHeight: 900,
      addEventListener: (t: string, fn: (ev: any) => void) => {
        listeners[t] = fn;
      },
      removeEventListener: (t: string) => {
        delete listeners[t];
      },
    };
    const sess = startVerticalResizeSession({
      startClientY: 500,
      startHeight: 210,
      minHeight: 130,
      maxCap: 460,
      onResize: (h) => {
        resizedTo = h;
      },
      windowTarget: fakeWin,
    });
    listeners.pointermove?.({ clientY: 420 }); // tarik ke atas 80px -> 290
    assert.strictEqual(resizedTo, 290);
    listeners.pointerup?.({});
    assert.strictEqual(listeners.pointermove, undefined);
    sess.cancel();
  });

  test('BrokerSessionStore.onDraftDragged memicu listener sinkron sebelum notify saat garis preview diseret', () => {
    const store = new BrokerSessionStore();
    const orderLog: string[] = [];

    store.setDraftPreview({
      brokerId: 'mt5',
      symbol: 'XAUUSD',
      side: 'BUY',
      orderType: 'LIMIT',
      entryPrice: 2650,
      stopLoss: 2640,
      takeProfit: 2670,
      quantity: 0.1,
    });

    const unsubDrag = store.onDraftDragged((patch) => {
      orderLog.push(`drag:${patch.entryPrice ?? ''}:${patch.stopLoss ?? ''}`);
    });
    let subCalls = 0;
    const unsubSnap = store.subscribe(() => {
      subCalls += 1;
      if (subCalls > 1) orderLog.push('notify');
    });

    store.updateDraftFromChart({ entryPrice: 2655.5 });
    assert.strictEqual(store.getSnapshot().draftPreview?.entryPrice, 2655.5);
    assert.deepStrictEqual(orderLog, ['drag:2655.5:', 'notify']);

    unsubDrag();
    unsubSnap();
  });

  test('CommandDispatcher mendaftarkan 5 shortcut Broker & Eksekusi tanpa konflik', () => {
    const dispatcher = createDefaultCommandDispatcher();
    const fired: string[] = [];
    const expected: Array<{ id: string; key: string; code: string }> = [
      { id: 'toggle-order-tab', key: 'o', code: 'KeyO' },
      { id: 'toggle-bottom-trading-drawer', key: 'p', code: 'KeyP' },
      { id: 'toggle-broker-chart-lines', key: 'l', code: 'KeyL' },
      { id: 'toggle-floating-quick-trade', key: 'q', code: 'KeyQ' },
      { id: 'open-broker-settings', key: 'b', code: 'KeyB' },
    ];

    // Bind seluruh command agar konflik dengan shortcut Alt+O/B/L ikut teruji
    for (const cmd of dispatcher.getCommands()) {
      dispatcher.bindHandler(cmd.id, () => {
        fired.push(cmd.id);
      });
    }

    for (const item of expected) {
      const def = dispatcher.get(item.id);
      assert.ok(def, `Shortcut ${item.id} harus terdaftar`);
      assert.strictEqual(def?.category, 'Broker & Eksekusi');
    }

    for (const item of expected) {
      const handled = dispatcher.dispatch({
        altKey: true,
        shiftKey: true,
        ctrlKey: false,
        metaKey: false,
        key: item.key.toUpperCase(),
        code: item.code,
        target: null,
        preventDefault: () => {},
        stopPropagation: () => {},
      } as unknown as KeyboardEvent);
      assert.strictEqual(handled, true, `Shortcut ${item.id} harus tertangani`);
    }

    assert.deepStrictEqual(
      fired,
      expected.map((e) => e.id)
    );
  });

  test('BrokerSessionStore.setDraftPreview idempoten dan menormalisasi nilai non-positif / NaN agar bebas loop $effect', () => {
    const store = new BrokerSessionStore();
    let notifications = 0;
    const unsub = store.subscribe(() => {
      notifications += 1;
    });
    // Abaikan panggilan sinkron awal dari subscribe()
    notifications = 0;

    store.setDraftPreview({
      brokerId: 'mt5',
      symbol: 'BTCUSDT',
      side: 'BUY',
      orderType: 'LIMIT',
      entryPrice: 52000,
      stopLoss: 51000,
      takeProfit: 54000,
      quantity: 0.1,
      riskUsd: 100,
      rrMultiple: 2,
      protectionPreview: {
        bepTriggerPrice: 53000,
        trailActPrice: 53500,
        summaryLabel: 'BEP 1R · TR 1.5R/0.5R',
      },
    });
    assert.strictEqual(notifications, 1);

    // Panggilan kedua dengan nilai ekuivalen tidak boleh memicu notify()
    store.setDraftPreview({
      brokerId: 'mt5',
      symbol: 'BTCUSDT',
      side: 'BUY',
      orderType: 'LIMIT',
      entryPrice: 52000,
      stopLoss: 51000,
      takeProfit: 54000,
      quantity: 0.1,
      riskUsd: 100,
      rrMultiple: 2,
      protectionPreview: {
        bepTriggerPrice: 53000,
        trailActPrice: 53500,
        summaryLabel: 'BEP 1R · TR 1.5R/0.5R',
      },
    });
    assert.strictEqual(notifications, 1, 'Payload draftPreview identik harus idempoten');

    // Nilai non-positif (SL=-5, TP=0) dan NaN dinormalisasi lalu idempoten pada pemanggilan ulang
    store.setDraftPreview({
      brokerId: 'mt5',
      symbol: 'BTCUSDT',
      side: 'BUY',
      orderType: 'LIMIT',
      entryPrice: 52000,
      stopLoss: -5,
      takeProfit: 0,
      quantity: Number.NaN,
      riskUsd: Number.NaN,
      rrMultiple: Number.NaN,
      protectionPreview: {
        bepTriggerPrice: Number.NaN,
        trailActPrice: undefined,
        summaryLabel: 'BEP 1R',
      },
    });
    assert.strictEqual(notifications, 2);
    const snap = store.getSnapshot().draftPreview;
    assert.ok(snap);
    assert.strictEqual(snap?.stopLoss, undefined);
    assert.strictEqual(snap?.takeProfit, undefined);
    assert.strictEqual(snap?.quantity, 0);
    assert.strictEqual(snap?.riskUsd, null);
    assert.strictEqual(snap?.rrMultiple, null);
    assert.strictEqual(snap?.protectionPreview?.bepTriggerPrice, null);

    store.setDraftPreview({
      brokerId: 'mt5',
      symbol: 'BTCUSDT',
      side: 'BUY',
      orderType: 'LIMIT',
      entryPrice: 52000,
      stopLoss: -5,
      takeProfit: 0,
      quantity: Number.NaN,
      riskUsd: Number.NaN,
      rrMultiple: Number.NaN,
      protectionPreview: {
        bepTriggerPrice: Number.NaN,
        trailActPrice: undefined,
        summaryLabel: 'BEP 1R',
      },
    });
    assert.strictEqual(notifications, 2, 'Payload NaN/non-positif berulang tidak boleh memicu notify lagi');

    unsub();
  });

  test('BrokerSessionStore.setActiveProtectionPreview menormalisasi NaN dan idempoten', () => {
    const store = new BrokerSessionStore();
    let notifications = 0;
    const unsub = store.subscribe(() => {
      notifications += 1;
    });
    notifications = 0;

    store.setActiveProtectionPreview({
      ticket: 'ORD2002',
      symbol: 'BTCUSDT',
      bepTriggerPrice: Number.NaN,
      trailActPrice: 53500,
    });
    assert.strictEqual(notifications, 1);
    assert.strictEqual(store.getSnapshot().activeProtectionPreview?.bepTriggerPrice, null);

    store.setActiveProtectionPreview({
      ticket: 'ORD2002',
      symbol: 'BTCUSDT',
      bepTriggerPrice: Number.NaN,
      trailActPrice: 53500,
    });
    assert.strictEqual(notifications, 1, 'activeProtectionPreview NaN berulang harus idempoten');

    unsub();
  });

  test('Regresi struktural: OrderExecutionTab & BrokerProtectionModal membungkus mutasi store di $effect dengan untrack', () => {
    const orderTabSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/lib/components/right-dock/OrderExecutionTab.svelte'),
      'utf8'
    );
    assert.strictEqual(
      orderTabSrc.includes('lastSyncedPresetSig = $state('),
      false,
      'lastSyncedPresetSig harus variabel biasa (bukan $state) agar tidak memicu loop $effect'
    );
    assert.ok(
      /untrack\(\(\)\s*=>\s*\{?[\s\S]*?brokerSessionStore\.setDraftPreview\(/.test(orderTabSrc),
      'brokerSessionStore.setDraftPreview di OrderExecutionTab harus berada di dalam untrack()'
    );

    const modalSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/lib/components/broker/BrokerProtectionModal.svelte'),
      'utf8'
    );
    assert.ok(
      modalSrc.includes('publishedPreviewTicket'),
      'BrokerProtectionModal harus melacak kepemilikan preview via publishedPreviewTicket'
    );
    assert.ok(
      /untrack\(\(\)\s*=>\s*\{[\s\S]*?brokerSessionStore\.setActiveProtectionPreview\(/.test(modalSrc),
      'brokerSessionStore.setActiveProtectionPreview di BrokerProtectionModal harus berada di dalam untrack()'
    );
  });

  test('Regresi interaktivitas: BrokerProtectionModal & Mt5SetupTutorialModal mendukung pointer-events: auto dan tidak terjebak di dalam trading-overlay-root', () => {
    const modalSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/lib/components/broker/BrokerProtectionModal.svelte'),
      'utf8'
    );
    assert.match(
      modalSrc,
      /\.prot-backdrop\s*\{[^}]*pointer-events:\s*auto\s*;/s,
      '.prot-backdrop harus menetapkan pointer-events: auto agar tidak mewarisi pointer-events: none'
    );

    const tutorialSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/lib/components/Mt5SetupTutorialModal.svelte'),
      'utf8'
    );
    assert.match(
      tutorialSrc,
      /\.mt5-tutorial-backdrop\s*\{[^}]*pointer-events:\s*auto\s*;/s,
      '.mt5-tutorial-backdrop harus menetapkan pointer-events: auto'
    );

    const overlaySrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/lib/components/chart/ChartTradingOverlay.svelte'),
      'utf8'
    );
    const overlayRootStart = overlaySrc.indexOf('<div class="trading-overlay-root');
    const styleStart = overlaySrc.indexOf('<style>');
    const modalMountIdx = overlaySrc.indexOf('<BrokerProtectionModal');
    assert.ok(overlayRootStart !== -1 && styleStart !== -1 && modalMountIdx !== -1);
    const rootBlockBeforeStyle = overlaySrc.slice(overlayRootStart, modalMountIdx);
    // Hitung keseimbangan <div> .. </div> sebelum <BrokerProtectionModal> agar modal berada di luar root overlay
    const opens = (rootBlockBeforeStyle.match(/<div\b/g) || []).length;
    const closes = (rootBlockBeforeStyle.match(/<\/div>/g) || []).length;
    assert.strictEqual(
      opens,
      closes,
      'BrokerProtectionModal harus dirender di luar .trading-overlay-root (stacking context z-index: 19 / pointer-events: none)'
    );
  });

  test('P3.1: BrokerSessionStore cache listBrokerConfigsFn sampai invalidateConfigs() dipanggil', async () => {
    let configCalls = 0;
    let accountCalls = 0;
    let version = 1;
    const store = new BrokerSessionStore({
      listBrokerConfigsFn: async () => {
        configCalls += 1;
        return [
          {
            broker_id: 'binance',
            market_mode: 'futures',
            api_key_masked: 'BIN_••••',
            has_secret: true,
            endpoint_url: 'https://fapi.binance.com',
            is_verified: true,
            updated_at: version,
          },
        ];
      },
      getBrokerAccountStateFn: async () => {
        accountCalls += 1;
        return {
          summary: {
            broker_id: 'binance',
            connected: true,
            currency: 'USDT',
            balance: 1000,
            equity: 1000,
            available_margin: 1000,
            server_info: 'Binance',
          },
          positions: [],
          openOrders: [],
        };
      },
      getBrokerPartialTpSlFn: async () => [],
    });

    store.setPreferences({ bridgeActive: true, selectedBroker: 'binance' });
    for (let i = 0; i < 6; i += 1) await Promise.resolve();
    for (let i = 0; i < 5; i += 1) {
      await store.refreshAccount(true);
    }

    assert.strictEqual(configCalls, 1, 'listBrokerConfigsFn harus di-cache selama steady-state');
    assert.strictEqual(accountCalls, 6);

    version = 2;
    store.invalidateConfigs();
    await store.refreshAccount(true);
    assert.strictEqual(configCalls, 2, 'invalidateConfigs() harus memicu fetch ulang konfigurasi');
    assert.strictEqual(store.getSnapshot().verifiedBrokers[0]?.updated_at, 2);
  });

  test('P3.1: BrokerSessionStore silent diff gate melewati notify() saat payload identik', async () => {
    let balance = 1000;
    const store = new BrokerSessionStore({
      listBrokerConfigsFn: async () => [
        {
          broker_id: 'binance',
          market_mode: 'futures',
          api_key_masked: 'BIN_••••',
          has_secret: true,
          endpoint_url: 'https://fapi.binance.com',
          is_verified: true,
          updated_at: 1,
        },
      ],
      getBrokerAccountStateFn: async () => ({
        summary: {
          broker_id: 'binance',
          connected: true,
          currency: 'USDT',
          balance,
          equity: balance,
          available_margin: balance,
          server_info: 'Binance',
        },
        positions: [
          {
            id: 'p1',
            symbol: 'BTCUSDT',
            side: 'LONG',
            size: 0.01,
            entry_price: 90000,
            unrealized_pnl: 5,
          },
        ],
        openOrders: [],
      }),
      getBrokerPartialTpSlFn: async () => [],
    });

    store.setPreferences({ bridgeActive: true, selectedBroker: 'binance' });
    await store.refreshAccount(false);

    let notifications = 0;
    const unsub = store.subscribe(() => {
      notifications += 1;
    });
    notifications = 0; // abaikan sinkron awal

    await store.refreshAccount(true);
    await store.refreshAccount(true);
    assert.strictEqual(notifications, 0, 'Payload identik saat silent poll tidak boleh memanggil listener');

    balance = 1015.5;
    await store.refreshAccount(true);
    assert.strictEqual(notifications, 1, 'Perubahan saldo wajib memicu tepat 1 notify()');
    assert.strictEqual(store.getSnapshot().summary?.balance, 1015.5);

    unsub();
  });

  test('P3.1: Visibility-aware polling (hidden 10s / pause null) dan instant refresh saat visible', async () => {
    const prevDoc = (globalThis as any).document;
    const prevSetTimeout = globalThis.setTimeout;
    const prevClearTimeout = globalThis.clearTimeout;

    let visibilityState: 'visible' | 'hidden' = 'visible';
    const docListeners = new Map<string, Set<() => void>>();
    const scheduled: Array<{ id: number; fn: () => void; delay: number; cleared: boolean }> = [];
    let nextTimerId = 1;
    let accountCalls = 0;

    (globalThis as any).document = {
      get visibilityState() {
        return visibilityState;
      },
      get hidden() {
        return visibilityState === 'hidden';
      },
      addEventListener(type: string, fn: () => void) {
        if (!docListeners.has(type)) docListeners.set(type, new Set());
        docListeners.get(type)!.add(fn);
      },
      removeEventListener(type: string, fn: () => void) {
        docListeners.get(type)?.delete(fn);
      },
    };

    globalThis.setTimeout = ((fn: () => void, delay?: number) => {
      const entry = { id: nextTimerId++, fn, delay: delay ?? 0, cleared: false };
      scheduled.push(entry);
      return entry.id as any;
    }) as typeof setTimeout;

    globalThis.clearTimeout = ((id: any) => {
      const entry = scheduled.find((t) => t.id === id);
      if (entry) entry.cleared = true;
    }) as typeof clearTimeout;

    const flushMicrotasks = async () => {
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
    };

    try {
      const store = new BrokerSessionStore({
        listBrokerConfigsFn: async () => [
          {
            broker_id: 'binance',
            market_mode: 'futures',
            api_key_masked: 'BIN_••••',
            has_secret: true,
            endpoint_url: 'https://fapi.binance.com',
            is_verified: true,
            updated_at: 1,
          },
        ],
        getBrokerAccountStateFn: async () => {
          accountCalls += 1;
          return {
            summary: {
              broker_id: 'binance',
              connected: true,
              currency: 'USDT',
              balance: 1000,
              equity: 1000,
              available_margin: 1000,
              server_info: 'Binance',
            },
            positions: [],
            openOrders: [],
          };
        },
        getBrokerPartialTpSlFn: async () => [],
      });

      store.setPreferences({ bridgeActive: true, selectedBroker: 'binance' });
      await flushMicrotasks();

      const release = store.acquirePolling();
      await flushMicrotasks();
      assert.strictEqual(docListeners.get('visibilitychange')?.size, 1, 'Listener visibilitychange harus aktif');
      assert.strictEqual(scheduled[scheduled.length - 1]?.delay, 1500, 'Jeda awal visible harus 1500ms');

      // Transisi ke hidden -> jeda beralih ke 10_000ms
      visibilityState = 'hidden';
      docListeners.get('visibilitychange')?.forEach((fn) => fn());
      await flushMicrotasks();
      assert.strictEqual(scheduled[scheduled.length - 1]?.delay, 10_000, 'Jeda hidden default harus 10_000ms');

      // Policy null saat hidden -> pause penuh (tidak ada timer aktif baru)
      const countBeforePause = scheduled.length;
      store.setPollingPolicy({ hiddenIntervalMs: null });
      assert.strictEqual(
        scheduled.slice(countBeforePause).length,
        0,
        'hiddenIntervalMs=null harus menjeda polling penuh'
      );
      assert.strictEqual(
        scheduled[scheduled.length - 1]?.cleared,
        true,
        'Timer lama harus dibatalkan saat pause'
      );

      // Kembali visible -> instant refresh 1x & jadwal kembali 1500ms
      const callsBeforeVisible = accountCalls;
      visibilityState = 'visible';
      docListeners.get('visibilitychange')?.forEach((fn) => fn());
      await flushMicrotasks();
      assert.strictEqual(accountCalls, callsBeforeVisible + 1, 'Transisi hidden->visible wajib memicu refresh instan 1x');
      assert.strictEqual(scheduled[scheduled.length - 1]?.delay, 1500, 'Setelah visible jadwal kembali ke 1500ms');

      release();
      assert.strictEqual(docListeners.get('visibilitychange')?.size ?? 0, 0, 'Listener harus dilepas saat refCount=0');
    } finally {
      (globalThis as any).document = prevDoc;
      globalThis.setTimeout = prevSetTimeout;
      globalThis.clearTimeout = prevClearTimeout;
    }
  });

  test('P3.1: Error IPC menerapkan exponential backoff (1.5s -> 3s -> 6s -> 12s -> cap 15s) lalu reset saat sukses', async () => {
    const prevSetTimeout = globalThis.setTimeout;
    const prevClearTimeout = globalThis.clearTimeout;
    const scheduled: Array<{ id: number; fn: () => void; delay: number; cleared: boolean }> = [];
    let nextTimerId = 1;
    let shouldFail = true;

    globalThis.setTimeout = ((fn: () => void, delay?: number) => {
      const entry = { id: nextTimerId++, fn, delay: delay ?? 0, cleared: false };
      scheduled.push(entry);
      return entry.id as any;
    }) as typeof setTimeout;

    globalThis.clearTimeout = ((id: any) => {
      const entry = scheduled.find((t) => t.id === id);
      if (entry) entry.cleared = true;
    }) as typeof clearTimeout;

    const flushMicrotasks = async () => {
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
    };

    try {
      const store = new BrokerSessionStore({
        listBrokerConfigsFn: async () => [
          {
            broker_id: 'binance',
            market_mode: 'futures',
            api_key_masked: 'BIN_••••',
            has_secret: true,
            endpoint_url: 'https://fapi.binance.com',
            is_verified: true,
            updated_at: 1,
          },
        ],
        getBrokerAccountStateFn: async () => {
          if (shouldFail) throw new Error('Network timeout');
          return {
            summary: {
              broker_id: 'binance',
              connected: true,
              currency: 'USDT',
              balance: 1000,
              equity: 1000,
              available_margin: 1000,
              server_info: 'Binance',
            },
            positions: [],
            openOrders: [],
          };
        },
        getBrokerPartialTpSlFn: async () => [],
      });

      store.setPreferences({ bridgeActive: true, selectedBroker: 'binance' });
      await flushMicrotasks();
      const release = store.acquirePolling();
      await flushMicrotasks();

      const observedDelays: number[] = [];
      for (let i = 0; i < 5; i += 1) {
        const last = scheduled.filter((t) => !t.cleared).at(-1);
        assert.ok(last, `Timer backoff ke-${i} harus aktif`);
        observedDelays.push(last.delay);
        last.cleared = true;
        last.fn();
        await flushMicrotasks();
      }
      assert.deepStrictEqual(observedDelays, [3000, 6000, 12000, 15000, 15000]);

      // Begitu 1x sukses, jeda reset ke 1500ms
      shouldFail = false;
      const lastErr = scheduled.filter((t) => !t.cleared).at(-1);
      assert.ok(lastErr);
      lastErr.cleared = true;
      lastErr.fn();
      await flushMicrotasks();
      const recovered = scheduled.filter((t) => !t.cleared).at(-1);
      assert.strictEqual(recovered?.delay, 1500, 'Jeda harus pulih ke 1500ms setelah sukses');

      release();
    } finally {
      globalThis.setTimeout = prevSetTimeout;
      globalThis.clearTimeout = prevClearTimeout;
    }
  });
});
