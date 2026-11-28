import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert';
import { InMemoryLocalStorageAdapter } from '../src/lib/services/persistence/inMemoryLocalStorageAdapter';
import { TauriSqliteAdapter } from '../src/lib/services/persistence/tauriSqliteAdapter';
import * as persistenceModule from '../src/lib/services/persistence/index';
import { PersistenceService } from '../src/lib/services/persistence/index';
import type { PriceAlert, PineScriptRecord, AppSettings } from '../src/lib/types/market';
import { resolveAppSettings } from '../src/lib/constants/defaults';

describe('Deep Persistence Module Unit Tests', () => {
  let adapter: InMemoryLocalStorageAdapter;
  let service: PersistenceService;

  beforeEach(() => {
    adapter = new InMemoryLocalStorageAdapter();
    adapter.clearMemory();
    service = new PersistenceService(adapter);
  });

  test('Watchlist: mengembalikan default simbol jika kosong dan dapat disimpan', async () => {
    const initial = await service.loadWatchlist();
    assert.ok(Array.isArray(initial));
    assert.strictEqual(initial.length, 10);
    assert.strictEqual(initial[0], 'BTCUSDT');

    const updated = ['BTCUSDT', 'SOLUSDT', 'ETHUSDT'];
    await service.saveWatchlist(updated);

    const loaded = await service.loadWatchlist();
    assert.deepStrictEqual(loaded, updated);
  });

  test('Drawings: menyimpan dokumen secara debounced dan dapat dihapus', async () => {
    const sym = 'BTCUSDT';
    const tf = '15m';

    const empty = await service.loadDrawings(sym, tf);
    assert.strictEqual(empty, null);

    const mockDoc = { shapes: [{ id: 'trendline_1', x1: 10, y1: 20 }] };
    service.saveDrawingsDebounced(sym, tf, mockDoc, 50);

    // Tunggu timer debounce selesai
    await new Promise((resolve) => setTimeout(resolve, 80));

    const loaded = await service.loadDrawings(sym, tf);
    assert.deepStrictEqual(loaded, mockDoc);

    await service.clearDrawings(sym, tf);
    const cleared = await service.loadDrawings(sym, tf);
    assert.strictEqual(cleared, null);
  });

  test('Price Alerts: dapat menyimpan dan memuat daftar alert', async () => {
    const emptyAlerts = await service.loadAlerts();
    assert.deepStrictEqual(emptyAlerts, []);

    const mockAlerts: PriceAlert[] = [
      {
        id: 'alt_1',
        symbol: 'BTCUSDT',
        targetPrice: 70000,
        condition: 'crossing',
        frequency: 'once',
        label: 'Breakout 70k',
        active: true,
        triggered: false,
        createdAt: Date.now(),
      },
    ];

    await service.saveAlerts(mockAlerts);
    const loaded = await service.loadAlerts();
    assert.strictEqual(loaded.length, 1);
    assert.strictEqual(loaded[0].id, 'alt_1');
    assert.strictEqual(loaded[0].targetPrice, 70000);
  });

  test('Workspaces: alur CRUD penyimpanan dan penghapusan tata letak workspace', async () => {
    const initial = await service.loadWorkspaces();
    assert.deepStrictEqual(initial, []);

    const created = await service.saveWorkspace({
      name: 'Scalping Setup',
      symbol: 'BTCUSDT',
      timeframe: '5m',
      layout: '2x1',
      indicators: [{ title: 'EMA Ribbon', visible: true }],
    });

    assert.ok(created.id);
    assert.strictEqual(created.name, 'Scalping Setup');

    const listAfterSave = await service.loadWorkspaces();
    assert.strictEqual(listAfterSave.length, 1);
    assert.strictEqual(listAfterSave[0].name, 'Scalping Setup');

    await service.deleteWorkspace(created.id);
    const listAfterDelete = await service.loadWorkspaces();
    assert.strictEqual(listAfterDelete.length, 0);
  });

  test('Workspaces: deleteWorkspace membersihkan drawings scoped tanpa menyentuh default_workspace atau workspace lain', async () => {
    const ws1 = await service.saveWorkspace({
      id: 'ws_target',
      name: 'Target',
      symbol: 'BTCUSDT',
      timeframe: '15m',
      layout: '1',
      indicators: [],
    });
    const ws2 = await service.saveWorkspace({
      id: 'ws_keep',
      name: 'Keep',
      symbol: 'ETHUSDT',
      timeframe: '1h',
      layout: '1',
      indicators: [],
    });

    await adapter.saveDrawings(`${ws1.id}:binance:BTCUSDT`, 'GLOBAL', JSON.stringify({ drawings: [{ id: 'a' }] }));
    await adapter.saveDrawings('default_workspace:binance:BTCUSDT', 'GLOBAL', JSON.stringify({ drawings: [{ id: 'b' }] }));
    await adapter.saveDrawings(`${ws2.id}:binance:ETHUSDT`, 'GLOBAL', JSON.stringify({ drawings: [{ id: 'c' }] }));

    await service.deleteWorkspace(ws1.id);

    assert.strictEqual(await service.loadDrawings(`${ws1.id}:binance:BTCUSDT`, 'GLOBAL'), null);
    assert.ok(await service.loadDrawings('default_workspace:binance:BTCUSDT', 'GLOBAL'));
    assert.ok(await service.loadDrawings(`${ws2.id}:binance:ETHUSDT`, 'GLOBAL'));
  });

  test('Pine Scripts: CRUD skrip kustom indikator', async () => {
    const scriptsEmpty = await service.loadScripts();
    assert.deepStrictEqual(scriptsEmpty, []);

    const script: PineScriptRecord = {
      id: 'pine_rsi_custom',
      title: 'Custom RSI v2',
      code: '//@version=5\nindicator("Custom RSI v2")',
      is_overlay: false,
      created_at: Date.now(),
      updated_at: Date.now(),
    };

    await service.saveScript(script);
    const loadedList = await service.loadScripts();
    assert.strictEqual(loadedList.length, 1);
    assert.strictEqual(loadedList[0].title, 'Custom RSI v2');

    await service.deleteScript('pine_rsi_custom');
    const emptyAgain = await service.loadScripts();
    assert.strictEqual(emptyAgain.length, 0);
  });

  test('App Settings: menyimpan dan memuat preferensi pengguna', async () => {
    const initial = await service.loadSettings();
    assert.strictEqual(initial, null);

    const settings = {
      timezone: 'Asia/Tokyo',
      soundEnabled: false,
      showGrid: true,
    };

    await service.saveSettings(settings);
    const loaded = await service.loadSettings();
    assert.deepStrictEqual(loaded, settings);
  });

  test('App Settings: menyimpan dan memuat syncConfig serta autoSaveWorkspace secara persisten', async () => {
    const settings: AppSettings = {
      timezone: 'Asia/Jakarta',
      soundEnabled: true,
      showWatermark: true,
      showGrid: true,
      showReplayBar: false,
      defaultTimeframe: '1h',
      autoSaveWorkspace: false,
      syncConfig: {
        crosshair: false,
        viewport: true,
        symbol: true,
        drawings: false,
        indicators: false,
      },
    };

    await service.saveSettings(settings);
    const loaded = await service.loadSettings();
    assert.deepStrictEqual(loaded, settings);
    assert.strictEqual(loaded?.autoSaveWorkspace, false);
    assert.strictEqual(loaded?.syncConfig?.symbol, true);
    assert.strictEqual(loaded?.syncConfig?.crosshair, false);
  });

  test('App Settings: resolveAppSettings mengembalikan nilai default untuk field yang belum ada', () => {
    // Saat data dari storage kosong atau parsial lama tanpa syncConfig & autoSaveWorkspace
    const partialSettings: Partial<AppSettings> = {
      timezone: 'UTC',
      soundEnabled: false,
    };

    const resolved = resolveAppSettings(partialSettings);
    assert.strictEqual(resolved.timezone, 'UTC');
    assert.strictEqual(resolved.soundEnabled, false);
    assert.strictEqual(resolved.autoSaveWorkspace, true, 'Default autoSaveWorkspace harus true');
    assert.strictEqual(resolved.defaultTimeframe, '15m', 'Default defaultTimeframe harus 15m');
    assert.strictEqual(resolved.showCurrentPriceLine, true, 'Default showCurrentPriceLine harus true');
    assert.strictEqual(resolved.showIndicatorPriceLabels, true, 'Default showIndicatorPriceLabels harus true');
    assert.strictEqual(resolved.showDrawingPriceLabels, true, 'Default showDrawingPriceLabels harus true');
    assert.deepStrictEqual(resolved.syncConfig, {
      crosshair: true,
      viewport: true,
      symbol: false,
      drawings: true,
      indicators: true,
      style: false,
    });
  });


  test('Chart Default Config: menyimpan, memuat, dan menghapus konfigurasi default grafik', async () => {
    const initial = await service.loadChartDefaultConfig();
    assert.strictEqual(initial, null);

    const mockChartConfig = {
      series: { style: 'candles', spacing: 1.2 },
      candles: {
        upColor: '#10b981',
        downColor: '#ef4444',
        bodyVisible: true,
        borderVisible: true,
        borderUpColor: '#10b981',
        borderDownColor: '#ef4444',
        wickVisible: true,
        wickUpColor: '#10b981',
        wickDownColor: '#ef4444',
      },
      animations: {
        zoom: true,
        pan: true,
        autoscale: false,
      },
    };

    await service.saveChartDefaultConfig(mockChartConfig);
    const loaded = await service.loadChartDefaultConfig();
    assert.deepStrictEqual(loaded, mockChartConfig);

    await service.clearChartDefaultConfig();
    const cleared = await service.loadChartDefaultConfig();
    assert.strictEqual(cleared, null);
  });

  test('Price Alerts: menjaga urutan batch replacement & field Plan-Linked Auto-Alerts', async () => {
    await service.saveAlerts([
      {
        id: 'a-2',
        symbol: 'ETHUSDT',
        targetPrice: 3100,
        condition: 'crossing_up',
        frequency: 'once',
        label: 'TP1',
        active: true,
        triggered: false,
        createdAt: 2000,
        planId: 'plan-77',
        planRole: 'tp1',
      },
      {
        id: 'a-1',
        symbol: 'BTCUSDT',
        targetPrice: 88000,
        condition: 'crossing_down',
        frequency: 'every_time',
        label: 'SL',
        active: false,
        triggered: true,
        createdAt: 1000,
        triggeredAt: 2500,
        triggeredPrice: 87990,
        planId: 'plan-77',
        planRole: 'sl',
      },
    ]);

    const loaded = await service.loadAlerts();
    assert.strictEqual(loaded.length, 2);
    assert.strictEqual(loaded[0].id, 'a-2');
    assert.strictEqual(loaded[0].planRole, 'tp1');
    assert.strictEqual(loaded[1].id, 'a-1');
    assert.strictEqual(loaded[1].triggeredAt, 2500);

    await service.saveAlerts([
      {
        id: 'a-3',
        symbol: 'SOLUSDT',
        targetPrice: 200,
        condition: 'crossing',
        frequency: 'once',
        label: 'Baru',
        active: true,
        triggered: false,
        createdAt: 3000,
      },
    ]);
    const replaced = await service.loadAlerts();
    assert.strictEqual(replaced.length, 1);
    assert.strictEqual(replaced[0].id, 'a-3');
  });

  test('Trade Plan Vault: deduplikasi, batas 200 entri terbaru, delete satu entri, dan clear', async () => {
    await service.clearTradingPlanHistory();

    // Simpan lebih dari 200 plan berbeda (entry berbeda agar tidak terdeduplikasi)
    for (let i = 0; i < 205; i++) {
      await service.saveTradingPlanToHistory({
        id: `vault_${i}`,
        symbol: 'BTCUSDT',
        providerId: 'binance',
        timeframe: '15m',
        rawText: `Plan ${i}`,
        plan: {
          bias: 'LONG',
          entry: 50000 + i,
          stopLoss: 49000,
          targets: [{ price: 52000 + i, label: 'TP1' }],
        } as any,
      });
    }

    const capped = await service.loadTradingPlanHistory();
    assert.strictEqual(capped.length, 200);
    assert.strictEqual(capped[0].id, 'vault_204');
    assert.ok(!capped.some((p) => p.id === 'vault_0'));

    // Deduplikasi berdasarkan signature sama memperbarui entri yang ada
    const updated = await service.saveTradingPlanToHistory({
      symbol: 'BTCUSDT.P',
      providerId: 'binance',
      timeframe: '1h',
      rawText: 'Plan 204 revised',
      plan: {
        bias: 'LONG',
        entry: 50204,
        stopLoss: 49000,
        targets: [{ price: 52204, label: 'TP1' }],
      } as any,
    });
    assert.strictEqual(updated.id, 'vault_204');
    const afterDedupe = await service.loadTradingPlanHistory();
    assert.strictEqual(afterDedupe.length, 200);
    assert.strictEqual(afterDedupe[0].timeframe, '1h');

    // Delete satu entri
    const afterDelete = await service.deleteTradingPlanFromHistory('vault_204');
    assert.strictEqual(afterDelete.length, 199);
    assert.ok(!afterDelete.some((p) => p.id === 'vault_204'));

    // Clear penuh
    await service.clearTradingPlanHistory();
    const afterClear = await service.loadTradingPlanHistory();
    assert.strictEqual(afterClear.length, 0);
  });

  test('Watchlist: loadWatchlist/saveWatchlist memproyeksikan registry kanonik tanpa menghapus token #section saat simbol identik', async () => {
    await service.saveWatchlistRegistry({
      activeWatchlistId: 'default',
      watchlists: [
        {
          id: 'default',
          name: 'Daftar Utama',
          items: ['#section:sec_1:TOP:0', 'binance:BTCUSDT', 'binance:ETHUSDT'],
          isPreset: false,
          createdAt: 1000,
          updatedAt: 1000,
        },
      ],
    });

    assert.deepStrictEqual(await service.loadWatchlist(), ['binance:BTCUSDT', 'binance:ETHUSDT']);

    // saveWatchlist dengan simbol non-section sama mempertahankan token #section
    await service.saveWatchlist(['binance:BTCUSDT', 'binance:ETHUSDT']);
    const afterSame = await service.loadWatchlistRegistry();
    assert.deepStrictEqual(afterSame?.watchlists[0].items, [
      '#section:sec_1:TOP:0',
      'binance:BTCUSDT',
      'binance:ETHUSDT',
    ]);

    // saveWatchlist dengan daftar berbeda memperbarui item watchlist aktif
    await service.saveWatchlist(['binance:SOLUSDT']);
    assert.deepStrictEqual(await service.loadWatchlist(), ['binance:SOLUSDT']);
  });

  test('Tiket #187: PersistenceService.loadWatchlist() mempertahankan [] eksplisit dari registry maupun legacy tanpa menimpa DEFAULT_WATCHLIST_SYMBOLS', async () => {
    // 1. Registry aktif ada tetapi kosong ([]) -> wajib kembali [], bukan DEFAULT_WATCHLIST_SYMBOLS
    await service.saveWatchlist([]);
    assert.deepStrictEqual(await service.loadWatchlist(), []);

    // 2. Registry null tetapi adapter.loadWatchlist() mengembalikan [] -> wajib kembali []
    const legacyEmptyAdapter = new InMemoryLocalStorageAdapter({ memoryOnly: true });
    await legacyEmptyAdapter.saveWatchlist([]);
    const legacyEmptyService = new PersistenceService(legacyEmptyAdapter);
    assert.deepStrictEqual(await legacyEmptyService.loadWatchlist(), []);

    // 3. Hanya jika registry null DAN legacy null baru mengembalikan DEFAULT_WATCHLIST_SYMBOLS
    const pristineAdapter = new InMemoryLocalStorageAdapter({ memoryOnly: true });
    const pristineService = new PersistenceService(pristineAdapter);
    assert.deepStrictEqual(await pristineService.loadWatchlist(), persistenceModule.DEFAULT_WATCHLIST_SYMBOLS);
  });

  test('Tiket #179: app_preferences menyimpan settings & chart default config dan menghapus lewat real DELETE (bukan sentinel "")', async () => {
    await service.saveSettings({ theme: 'light', autoSaveWorkspace: false });
    assert.strictEqual((await service.loadSettings())?.theme, 'light');
    assert.strictEqual(
      await adapter.getPreference('app_settings'),
      JSON.stringify({ theme: 'light', autoSaveWorkspace: false })
    );

    const cfg = { series: { style: 'candles' } };
    await service.saveChartDefaultConfig(cfg);
    assert.deepStrictEqual(await service.loadChartDefaultConfig(), cfg);
    assert.ok(await adapter.getPreference('chart_default_config'));

    await service.clearChartDefaultConfig();
    assert.strictEqual(await adapter.getPreference('chart_default_config'), null);
    assert.strictEqual(await service.loadChartDefaultConfig(), null);
  });

  test('Workspaces: cloneWorkspaceDrawings di InMemoryAdapter memiliki parity case-insensitive seperti SQLite', async () => {
    await adapter.saveDrawings('Default_Workspace:binance:BTCUSDT', 'GLOBAL', JSON.stringify({ shapes: [42] }));
    const copied = await service.cloneWorkspaceDrawings('default_workspace', 'WS_MixedCopy');
    assert.strictEqual(copied, 1);
    const loaded = await service.loadDrawings('ws_mixedcopy:binance:BTCUSDT', 'GLOBAL');
    assert.deepStrictEqual(loaded, { shapes: [42] });
  });

  test('Tiket #180: kontrak warisan loadLayoutSlot dan saveLayoutSlot telah dihapus sepenuhnya dari service & adapter', () => {
    assert.strictEqual('loadLayoutSlot' in persistenceModule, false);
    assert.strictEqual('saveLayoutSlot' in persistenceModule, false);
    assert.strictEqual('loadLayoutSlot' in service, false);
    assert.strictEqual('saveLayoutSlot' in service, false);
    assert.strictEqual('loadLayoutSlot' in adapter, false);
    assert.strictEqual('saveLayoutSlot' in adapter, false);

    const tauriAdapter = new TauriSqliteAdapter();
    assert.strictEqual('loadLayoutSlot' in tauriAdapter, false);
    assert.strictEqual('saveLayoutSlot' in tauriAdapter, false);
  });

  test('Tiket #181: loadAllPreferences pada adapter mengembalikan entri terurut key ASC (kosong, isi, hapus)', async () => {
    const empty = await adapter.loadAllPreferences();
    assert.deepStrictEqual(empty, []);

    await adapter.setPreference('chart_default_config', JSON.stringify({ series: { style: 'candles' } }));
    await adapter.setPreference('app_settings', JSON.stringify({ theme: 'dark' }));

    const loaded = await adapter.loadAllPreferences();
    assert.strictEqual(loaded.length, 2);
    assert.strictEqual(loaded[0].key, 'app_settings');
    assert.strictEqual(loaded[0].value_json, JSON.stringify({ theme: 'dark' }));
    assert.strictEqual(typeof loaded[0].updated_at, 'number');
    assert.ok(loaded[0].updated_at > 0);
    assert.strictEqual(loaded[1].key, 'chart_default_config');
    assert.strictEqual(loaded[1].value_json, JSON.stringify({ series: { style: 'candles' } }));

    await adapter.deletePreference('chart_default_config');
    const afterDelete = await adapter.loadAllPreferences();
    assert.strictEqual(afterDelete.length, 1);
    assert.strictEqual(afterDelete[0].key, 'app_settings');
  });

  test('Tiket #181: bootstrap() memuat preferensi ke cache in-memory, idempoten, dan aman sebelum bootstrap', async () => {
    assert.strictEqual(service.isBootstrapped(), false);
    assert.strictEqual(service.getPreferenceSync('app_settings'), null);
    assert.strictEqual(service.getPreferenceSync('chart_default_config'), null);

    const settingsJson = JSON.stringify({ timezone: 'Asia/Jakarta', autoSaveWorkspace: true });
    const chartJson = JSON.stringify({ series: { style: 'candles' } });
    await adapter.setPreference('app_settings', settingsJson);
    await adapter.setPreference('chart_default_config', chartJson);

    let loadAllCalls = 0;
    const origLoadAll = adapter.loadAllPreferences.bind(adapter);
    adapter.loadAllPreferences = async () => {
      loadAllCalls += 1;
      return origLoadAll();
    };

    // Panggilan paralel + berulang harus tetap memanggil loadAllPreferences sekali (idempoten)
    await Promise.all([service.bootstrap(), service.bootstrap()]);
    await service.bootstrap();

    assert.strictEqual(loadAllCalls, 1);
    assert.strictEqual(service.isBootstrapped(), true);
    assert.strictEqual(service.getPreferenceSync('app_settings'), settingsJson);
    assert.strictEqual(service.getPreferenceSync('chart_default_config'), chartJson);

    // Penggantian adapter mereset status bootstrap & cache sinkron
    const freshAdapter = new InMemoryLocalStorageAdapter();
    service.setAdapter(freshAdapter);
    assert.strictEqual(service.isBootstrapped(), false);
    assert.strictEqual(service.getPreferenceSync('app_settings'), null);
  });

  test('Tiket #181: mutasi preferensi menyinkronkan cache sebelum/sesudah bootstrap dan retry aman saat gagal', async () => {
    // Mutasi sebelum bootstrap tetap menyinkronkan cache tanpa crash
    await service.saveSettings({ theme: 'light' });
    assert.strictEqual(service.isBootstrapped(), false);
    assert.strictEqual(service.getPreferenceSync('app_settings'), JSON.stringify({ theme: 'light' }));

    await service.bootstrap();
    assert.strictEqual(service.isBootstrapped(), true);

    const chartCfg = { series: { style: 'bars' } };
    await service.saveChartDefaultConfig(chartCfg);
    assert.strictEqual(service.getPreferenceSync('chart_default_config'), JSON.stringify(chartCfg));

    await service.clearChartDefaultConfig();
    assert.strictEqual(service.getPreferenceSync('chart_default_config'), null);

    // Kegagalan bootstrap pertama tidak menandai bootstrapped, sehingga retry berikutnya tetap berjalan
    const flakyAdapter = new InMemoryLocalStorageAdapter();
    await flakyAdapter.setPreference('app_settings', JSON.stringify({ soundEnabled: false }));
    let attempts = 0;
    const orig = flakyAdapter.loadAllPreferences.bind(flakyAdapter);
    flakyAdapter.loadAllPreferences = async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('IPC error sementara');
      return orig();
    };

    const flakyService = new PersistenceService(flakyAdapter);
    await assert.rejects(() => flakyService.bootstrap(), /IPC error sementara/);
    assert.strictEqual(flakyService.isBootstrapped(), false);
    assert.strictEqual(flakyService.getPreferenceSync('app_settings'), null);

    await flakyService.bootstrap();
    assert.strictEqual(flakyService.isBootstrapped(), true);
    assert.strictEqual(
      flakyService.getPreferenceSync('app_settings'),
      JSON.stringify({ soundEnabled: false })
    );
  });

  test('Tiket #183: bootstrap() memuat providers paralel, getProvidersSync() aman sebelum bootstrap, dan CRUD provider menyinkronkan cache', async () => {
    assert.strictEqual((globalThis as any).localStorage, undefined, 'Uji seam tidak boleh bergantung pada globalThis.localStorage');
    assert.strictEqual(service.isBootstrapped(), false);

    // Fallback aman sebelum bootstrap mengembalikan preset default dengan binance aktif
    const preBootstrap = service.getProvidersSync();
    assert.ok(preBootstrap.length >= 6);
    assert.strictEqual(preBootstrap.find((p) => p.id === 'binance')?.is_active, true);

    // Mutasi objek hasil getProvidersSync() tidak boleh merusak cache internal
    preBootstrap[0].name = 'MUTATED';
    assert.notStrictEqual(service.getProvidersSync()[0].name, 'MUTATED');

    await adapter.saveProvider({
      id: 'custom-node-1',
      name: 'Node Satu',
      rest_url: 'https://node1.example.com',
      ws_url: 'wss://node1.example.com/ws',
      is_active: true,
    });

    let loadProvidersCalls = 0;
    const origLoadProviders = adapter.loadProviders.bind(adapter);
    adapter.loadProviders = async () => {
      loadProvidersCalls += 1;
      return origLoadProviders();
    };

    await service.bootstrap();
    assert.strictEqual(loadProvidersCalls, 1);
    assert.strictEqual(service.isBootstrapped(), true);

    const syncedAfterBoot = service.getProvidersSync();
    assert.strictEqual(syncedAfterBoot.find((p) => p.id === 'custom-node-1')?.is_active, true);
    assert.strictEqual(syncedAfterBoot.find((p) => p.id === 'binance')?.is_active, false);

    // saveProvider memperbarui cache sinkron & mengganti status aktif
    await service.saveProvider({
      id: 'custom-node-2',
      name: 'Node Dua',
      rest_url: 'https://node2.example.com',
      ws_url: '',
      is_active: true,
    });
    assert.strictEqual(service.getProvidersSync().find((p) => p.id === 'custom-node-2')?.is_active, true);
    assert.strictEqual(service.getProvidersSync().find((p) => p.id === 'custom-node-1')?.is_active, false);

    // setActiveProvider memperbarui cache sinkron & adapter
    await service.setActiveProvider('hyperliquid');
    assert.strictEqual(service.getProvidersSync().find((p) => p.id === 'hyperliquid')?.is_active, true);
    assert.strictEqual(service.getProvidersSync().find((p) => p.id === 'custom-node-2')?.is_active, false);
    assert.strictEqual((await service.loadProviders()).find((p) => p.id === 'hyperliquid')?.is_active, true);

    // deleteProvider menghapus dari cache sinkron & adapter
    await service.deleteProvider('custom-node-1');
    assert.strictEqual(service.getProvidersSync().some((p) => p.id === 'custom-node-1'), false);
    assert.strictEqual((await adapter.loadProviders()).some((p) => p.id === 'custom-node-1'), false);

    // setAdapter mereset cache provider kembali ke fallback default
    service.setAdapter(new InMemoryLocalStorageAdapter());
    assert.strictEqual(service.isBootstrapped(), false);
    assert.strictEqual(service.getProvidersSync().some((p) => p.id === 'custom-node-2'), false);
  });

  test('Tiket #183: TauriSqliteAdapter memanggil IPC provider yang tepat & merge default Rust seed_defaults menjaga is_active', async () => {
    const prevWindow = (globalThis as any).window;
    const calls: Array<{ cmd: string; args: any }> = [];
    const sqliteRows = [
      {
        id: 'binance',
        name: 'Binance Official Public',
        rest_url: 'https://api.binance.com',
        ws_url: 'wss://stream.binance.com:9443',
        is_active: false,
      },
      {
        id: 'hyperliquid',
        name: 'Hyperliquid DEX Perpetuals',
        rest_url: 'https://api.hyperliquid.xyz',
        ws_url: 'wss://api.hyperliquid.xyz/ws',
        is_active: true,
      },
      {
        id: 'coinbase',
        name: 'Coinbase Exchange Spot',
        rest_url: 'https://api.exchange.coinbase.com',
        ws_url: 'wss://ws-feed.exchange.coinbase.com',
        is_active: false,
      },
      {
        id: 'bitunix',
        name: 'Bitunix Futures',
        rest_url: 'https://fapi.bitunix.com',
        ws_url: 'wss://fapi.bitunix.com/public/',
        is_active: false,
      },
    ];

    (globalThis as any).window = {
      __TAURI_INTERNALS__: {
        invoke: async (cmd: string, args?: any) => {
          calls.push({ cmd, args });
          if (cmd === 'load_all_app_preferences') return [];
          if (cmd === 'get_data_providers') return sqliteRows.map((r) => ({ ...r }));
          return null;
        },
      },
    };

    try {
      const tauriAdapter = new TauriSqliteAdapter();
      const tauriService = new PersistenceService(tauriAdapter);
      await tauriService.bootstrap();

      const synced = tauriService.getProvidersSync();
      // Pastikan indodax & yahoo tergabung dari DEFAULT_PROVIDERS tanpa merebut status aktif dari hyperliquid
      assert.strictEqual(synced.some((p) => p.id === 'indodax'), true);
      assert.strictEqual(synced.some((p) => p.id === 'yahoo'), true);
      assert.strictEqual(synced.find((p) => p.id === 'hyperliquid')?.is_active, true);
      assert.strictEqual(synced.find((p) => p.id === 'binance')?.is_active, false);

      const customCfg = {
        id: 'custom-sqlite-1',
        name: 'Custom SQLite',
        rest_url: 'https://sqlite-node.example.com',
        ws_url: '',
        is_active: false,
      };
      await tauriService.saveProvider(customCfg);
      await tauriService.setActiveProvider('coinbase');
      await tauriService.setActiveProvider('indodax');
      await tauriService.deleteProvider('custom-sqlite-1');

      assert.ok(calls.some((c) => c.cmd === 'get_data_providers'));
      assert.ok(
        calls.some((c) => c.cmd === 'add_or_update_provider' && c.args?.provider?.id === 'custom-sqlite-1')
      );
      assert.ok(
        calls.some((c) => c.cmd === 'set_active_data_provider' && c.args?.id === 'coinbase')
      );
      // indodax belum di-seed oleh Rust, sehingga aktivasi indodax memastikannya tersimpan dengan is_active: true
      assert.ok(
        calls.some(
          (c) =>
            c.cmd === 'add_or_update_provider' &&
            c.args?.provider?.id === 'indodax' &&
            c.args?.provider?.is_active === true
        )
      );
      assert.ok(
        calls.some((c) => c.cmd === 'delete_data_provider' && c.args?.id === 'custom-sqlite-1')
      );
    } finally {
      (globalThis as any).window = prevWindow;
    }
  });

  test('Tiket #182: sync getters appSettings (termasuk avatar ~2.5 MB & autoSaveWorkspace), chartDefaultConfig, dan lastActiveWorkspaceId lintas bootstrap -> mutasi -> muat ulang', async () => {
    assert.strictEqual(service.getSettingsSync(), null);
    assert.strictEqual(service.getChartDefaultConfigSync(), null);
    assert.strictEqual(service.getLastActiveWorkspaceIdSync(), null);

    await service.bootstrap();

    // Simpan appSettings dengan payload avatar ~2.5 MB & autoSaveWorkspace: false
    const largeAvatar = `data:image/png;base64,${'A'.repeat(2_500_000)}`;
    const nextSettings = {
      theme: 'light' as const,
      autoSaveWorkspace: false,
      autoLoadLastWorkspace: false,
      userProfile: {
        username: 'Trader Nusantara',
        handle: '@nusantara',
        avatarDataUrl: largeAvatar,
      },
    };
    await service.saveSettings(nextSettings);
    assert.deepStrictEqual(service.getSettingsSync(), nextSettings);

    const chartCfg = { candles: { upColor: '#00AAFF' }, margins: { top: 0.25 } };
    await service.saveChartDefaultConfig(chartCfg);
    assert.deepStrictEqual(service.getChartDefaultConfigSync(), chartCfg);

    await service.setLastActiveWorkspaceId('  ws_utama_182  ');
    assert.strictEqual(service.getLastActiveWorkspaceIdSync(), 'ws_utama_182');
    assert.strictEqual(await adapter.getPreference('last_active_workspace_id'), JSON.stringify('ws_utama_182'));

    // Muat ulang melalui instance PersistenceService baru memakai adapter yang sama
    const reloaded = new PersistenceService(adapter);
    assert.strictEqual(reloaded.getSettingsSync(), null);
    await reloaded.bootstrap();

    const reloadedSettings = reloaded.getSettingsSync();
    assert.strictEqual(reloadedSettings?.autoSaveWorkspace, false);
    assert.strictEqual(reloadedSettings?.autoLoadLastWorkspace, false);
    assert.strictEqual(reloadedSettings?.userProfile?.username, 'Trader Nusantara');
    assert.strictEqual(reloadedSettings?.userProfile?.avatarDataUrl?.length, largeAvatar.length);
    assert.deepStrictEqual(reloaded.getChartDefaultConfigSync(), chartCfg);
    assert.strictEqual(reloaded.getLastActiveWorkspaceIdSync(), 'ws_utama_182');

    // Hapus lastActiveWorkspaceId & chartDefaultConfig memakai real DELETE
    await reloaded.setLastActiveWorkspaceId(null);
    assert.strictEqual(reloaded.getLastActiveWorkspaceIdSync(), null);
    assert.strictEqual(await adapter.getPreference('last_active_workspace_id'), null);

    await reloaded.setLastActiveWorkspaceId('ws_temp');
    await reloaded.setLastActiveWorkspaceId('   ');
    assert.strictEqual(reloaded.getLastActiveWorkspaceIdSync(), null);

    await reloaded.clearChartDefaultConfig();
    assert.strictEqual(reloaded.getChartDefaultConfigSync(), null);
  });

  test('Tiket #182: PersistenceService tidak membaca fallback atau menulis mirror localStorage untuk chartDefaultConfig dan Trade Plan Vault', async () => {
    const prevWindow = (globalThis as any).window;
    const mirrorCalls: Array<{ op: string; key: string }> = [];
    const legacyStore = new Map<string, string>([
      ['trawangan_chart_default_config', JSON.stringify({ candles: { upColor: '#999999' } })],
      [
        'trawangan_trade_plan_vault',
        JSON.stringify([
          {
            id: 'legacy_vault_1',
            symbol: 'BTCUSDT',
            providerId: 'binance',
            timeframe: '15m',
            createdAt: 1000,
            updatedAt: 1000,
            rawText: 'LONG BTC',
            plan: { symbol: 'BTCUSDT', bias: 'long', entry: 50000, stopLoss: 49000, targets: [] },
          },
        ]),
      ],
    ]);

    (globalThis as any).window = {
      localStorage: {
        getItem: (key: string) => {
          mirrorCalls.push({ op: 'getItem', key });
          return legacyStore.get(key) ?? null;
        },
        setItem: (key: string, val: string) => {
          mirrorCalls.push({ op: 'setItem', key });
          legacyStore.set(key, val);
        },
        removeItem: (key: string) => {
          mirrorCalls.push({ op: 'removeItem', key });
          legacyStore.delete(key);
        },
      },
    };

    try {
      await service.bootstrap();

      // Tidak boleh membaca fallback legacy localStorage saat adapter kosong
      assert.strictEqual(await service.loadChartDefaultConfig(), null);
      assert.deepStrictEqual(await service.loadTradingPlanHistory(), []);

      // Simpan & hapus chartDefaultConfig tidak boleh menyentuh window.localStorage
      await service.saveChartDefaultConfig({ margins: { top: 0.2 } });
      await service.clearChartDefaultConfig();

      // Simpan, hapus satu, & bersihkan Trade Plan Vault tidak boleh menyentuh window.localStorage
      const savedPlan = await service.saveTradingPlanToHistory({
        symbol: 'ETHUSDT',
        providerId: 'binance',
        timeframe: '1h',
        rawText: 'ETH LONG',
        plan: { symbol: 'ETHUSDT', bias: 'long', entry: 3000, stopLoss: 2900, targets: [{ price: 3200 }] } as any,
      });
      const historyAfterSave = await service.loadTradingPlanHistory();
      assert.strictEqual(historyAfterSave.length, 1);
      assert.strictEqual(historyAfterSave[0].id, savedPlan.id);

      await service.deleteTradingPlanFromHistory(savedPlan.id);
      await service.clearTradingPlanHistory();

      assert.deepStrictEqual(mirrorCalls, []);
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as any).window;
      } else {
        (globalThis as any).window = prevWindow;
      }
    }
  });

  test('Tiket #184: getUiPreferenceSync, setUiPreference, dan removeUiPreference menyinkronkan cache & adapter untuk UiPreferenceKey', async () => {
    const uiKeys: import('../src/lib/services/persistence/types').UiPreferenceKey[] = [
      'left_rail_collapsed',
      'right_dock_state',
      'pine_panel_width',
      'right_panel_width',
      'right_plan_width',
      'drawings_last_used',
      'drawings_favorites',
      'drawings_fav_pos',
      'fav_indicators',
      'recent_searches',
    ];
    assert.strictEqual(uiKeys.length, 10);

    // Pre-populate adapter sebelum bootstrap
    await adapter.setPreference('pine_panel_width', JSON.stringify(520));
    await adapter.setPreference(
      'right_dock_state',
      JSON.stringify({ isOpen: false, activeTab: null, lastOpenedTab: 'alerts' })
    );

    assert.strictEqual(service.getUiPreferenceSync<number>('pine_panel_width'), null);

    await service.bootstrap();

    assert.strictEqual(service.getUiPreferenceSync<number>('pine_panel_width'), 520);
    assert.deepStrictEqual(
      service.getUiPreferenceSync<{ isOpen: boolean; activeTab: string | null; lastOpenedTab: string }>('right_dock_state'),
      { isOpen: false, activeTab: null, lastOpenedTab: 'alerts' }
    );

    // Mutasi via setUiPreference memperbarui cache sinkron & adapter
    await service.setUiPreference('left_rail_collapsed', true);
    assert.strictEqual(service.getUiPreferenceSync<boolean>('left_rail_collapsed'), true);
    assert.strictEqual(await adapter.getPreference('left_rail_collapsed'), 'true');

    await service.setUiPreference('recent_searches', ['BTCUSDT', 'ETHUSDT']);
    assert.deepStrictEqual(service.getUiPreferenceSync<string[]>('recent_searches'), ['BTCUSDT', 'ETHUSDT']);

    // Hapus via removeUiPreference membersihkan cache & adapter
    await service.removeUiPreference('recent_searches');
    assert.strictEqual(service.getUiPreferenceSync<string[]>('recent_searches'), null);
    assert.strictEqual(await adapter.getPreference('recent_searches'), null);

    // Nilai undefined harus ditolak fail-loud
    await assert.rejects(
      () => service.setUiPreference('fav_indicators', undefined as unknown as string[]),
      /JSON/
    );
  });

  test('deleteProvider("coinbase") tetap terhapus lintas loadProviders() dan bootstrap() tanpa menghidupkan ulang default atau mengaktifkan paksa binance', async () => {
    await service.bootstrap();

    await service.deleteProvider('coinbase');
    assert.strictEqual(service.getProvidersSync().some((p) => p.id === 'coinbase'), false);

    // loadProviders() tidak boleh menghidupkan kembali coinbase
    const afterLoad = await service.loadProviders();
    assert.strictEqual(afterLoad.some((p) => p.id === 'coinbase'), false);
    assert.strictEqual(service.getProvidersSync().some((p) => p.id === 'coinbase'), false);

    // Sesi/bootstrap baru dengan adapter yang sama juga tidak boleh memunculkan coinbase kembali
    const secondService = new PersistenceService(adapter);
    await secondService.bootstrap();
    assert.strictEqual(secondService.getProvidersSync().some((p) => p.id === 'coinbase'), false);
    assert.strictEqual((await secondService.loadProviders()).some((p) => p.id === 'coinbase'), false);

    // Menghapus provider yang sedang aktif (binance) tidak boleh mengaktifkan paksa binance kembali saat loadProviders()
    await secondService.deleteProvider('binance');
    const withoutBinance = await secondService.loadProviders();
    assert.strictEqual(withoutBinance.some((p) => p.id === 'binance'), false);
    assert.strictEqual(secondService.getProvidersSync().some((p) => p.id === 'binance'), false);
  });

  test('onPersistenceReady memanggil callback langsung bila sudah bootstrapped, menunggu bootstrap bila belum, dan menghormati pembatalan', async () => {
    const { onPersistenceReady } = await import('../src/lib/services/persistence');

    // 1. Bila belum bootstrapped, menunggu bootstrap selesai
    let earlyCalls = 0;
    const cancelEarly = onPersistenceReady(() => {
      earlyCalls += 1;
    }, service);
    assert.strictEqual(earlyCalls, 0);
    await service.bootstrap();
    await new Promise((r) => setTimeout(r, 0));
    assert.strictEqual(earlyCalls, 1);
    cancelEarly();

    // 2. Bila sudah bootstrapped, dipanggil secara sinkron
    let syncCalls = 0;
    const cancelSync = onPersistenceReady(() => {
      syncCalls += 1;
    }, service);
    assert.strictEqual(syncCalls, 1);
    cancelSync();

    // 3. Pembatalan sebelum bootstrap selesai mencegah callback dijalankan
    const freshService = new PersistenceService(new InMemoryLocalStorageAdapter());
    let cancelledCalls = 0;
    const cancelPending = onPersistenceReady(() => {
      cancelledCalls += 1;
    }, freshService);
    cancelPending();
    await freshService.bootstrap();
    await new Promise((r) => setTimeout(r, 0));
    assert.strictEqual(cancelledCalls, 0);
  });

  test('Tiket #186: kontrak listDrawingKeys telah dihapus dari PersistenceAdapter dan seluruh implementasinya', () => {
    const tauriAdapter = new TauriSqliteAdapter();
    assert.strictEqual('listDrawingKeys' in adapter, false);
    assert.strictEqual('listDrawingKeys' in tauriAdapter, false);
    assert.strictEqual('listDrawingKeys' in service, false);
    assert.strictEqual('listDrawingKeys' in persistenceModule, false);
  });

  test('Tiket #186: InMemoryLocalStorageAdapter({ memoryOnly: true }) terisolasi penuh dari globalThis.localStorage dan clearMemory() deterministik', async () => {
    const prevLocalStorage = (globalThis as any).localStorage;
    const lsMap = new Map<string, string>([
      ['trawangan_drawings_ws_ghost:binance:BTCUSDT_GLOBAL', '{"shapes":[{"id":"ghost"}]}'],
      ['trawangan_pref_app_settings', '{"theme":"light"}'],
      ['trawangan_workspaces', JSON.stringify([{ id: 'ws_ghost', name: 'Ghost' }])],
      ['trawangan_user_watchlist', JSON.stringify(['DOGEUSDT'])],
      ['trawangan_providers', JSON.stringify([{ id: 'custom_ls', name: 'GhostLS', is_active: true }])],
    ]);
    const lsCalls: string[] = [];

    (globalThis as any).localStorage = {
      get length() {
        lsCalls.push('length');
        return lsMap.size;
      },
      key(index: number) {
        lsCalls.push(`key:${index}`);
        return Array.from(lsMap.keys())[index] ?? null;
      },
      getItem(k: string) {
        lsCalls.push(`getItem:${k}`);
        return lsMap.get(k) ?? null;
      },
      setItem(k: string, v: string) {
        lsCalls.push(`setItem:${k}`);
        lsMap.set(k, v);
      },
      removeItem(k: string) {
        lsCalls.push(`removeItem:${k}`);
        lsMap.delete(k);
      },
      clear() {
        lsCalls.push('clear');
        lsMap.clear();
      },
    };

    try {
      const isolated = new InMemoryLocalStorageAdapter({ memoryOnly: true });

      assert.strictEqual(await isolated.loadDrawings('ws_ghost:binance:BTCUSDT', 'GLOBAL'), null);
      assert.strictEqual(await isolated.getPreference('app_settings'), null);
      assert.deepStrictEqual(await isolated.loadAllPreferences(), []);
      assert.deepStrictEqual(await isolated.listWorkspaces(), []);
      assert.strictEqual(await isolated.loadWatchlist(), null);
      assert.strictEqual(await isolated.loadWatchlistRegistry(), null);
      assert.strictEqual((await isolated.loadProviders()).some((p) => p.id === 'custom_ls'), false);
      assert.strictEqual(await isolated.cloneWorkspaceDrawings('ws_ghost', 'ws_target'), 0);

      await isolated.saveDrawings('ws_mem:binance:ETHUSDT', 'GLOBAL', '{"shapes":[{"id":"m1"}]}');
      await isolated.setPreference('app_settings', '{"theme":"dark"}');
      await isolated.upsertWorkspace({
        id: 'ws_mem',
        name: 'MemWS',
        schemaVersion: 2,
        symbol: 'ETHUSDT',
        timeframe: '15m',
        layout: '1',
        indicators: [],
        providerId: 'binance',
        timestamp: 1000,
      });
      await isolated.deleteWorkspace('ws_ghost');
      await isolated.deletePreference('app_settings');
      await isolated.setPreference('pine_panel_width', '420');
      await isolated.clearDrawings('ws_mem:binance:ETHUSDT', 'GLOBAL');

      assert.deepStrictEqual(lsCalls, [], 'Mode memoryOnly tidak boleh membaca atau menulis globalThis.localStorage');
      assert.strictEqual(lsMap.has('trawangan_drawings_ws_ghost:binance:BTCUSDT_GLOBAL'), true);

      // clearMemory() mereset total state internal tanpa rehidrasi dari localStorage
      isolated.clearMemory();
      assert.strictEqual(await isolated.getPreference('pine_panel_width'), null);
      assert.deepStrictEqual(await isolated.loadAllPreferences(), []);
      assert.deepStrictEqual(await isolated.listWorkspaces(), []);
      assert.deepStrictEqual(lsCalls, [], 'Setelah clearMemory(), mode memoryOnly tetap tidak menyentuh localStorage');
    } finally {
      if (prevLocalStorage === undefined) {
        delete (globalThis as any).localStorage;
      } else {
        (globalThis as any).localStorage = prevLocalStorage;
      }
    }
  });

  test('Tiket #186: InMemoryLocalStorageAdapter mempertahankan string kosong "" pada loadDrawings, getPreference, dan cloneWorkspaceDrawings serta tetap mendukung mode Web default', async () => {
    const prevLocalStorage = (globalThis as any).localStorage;
    const lsMap = new Map<string, string>([
      ['trawangan_pref_app_settings', ''],
      ['trawangan_drawings_ws_web:binance:SOLUSDT_GLOBAL', '{"shapes":[{"id":"web1"}]}'],
    ]);

    (globalThis as any).localStorage = {
      get length() {
        return lsMap.size;
      },
      key(index: number) {
        return Array.from(lsMap.keys())[index] ?? null;
      },
      getItem(k: string) {
        return lsMap.has(k) ? lsMap.get(k)! : null;
      },
      setItem(k: string, v: string) {
        lsMap.set(k, v);
      },
      removeItem(k: string) {
        lsMap.delete(k);
      },
      clear() {
        lsMap.clear();
      },
    };

    try {
      // 1. Retensi string kosong "" pada mode memoryOnly
      const memOnly = new InMemoryLocalStorageAdapter({ memoryOnly: true });
      await memOnly.saveDrawings('ws_src:binance:BTCUSDT', 'GLOBAL', '');
      assert.strictEqual(await memOnly.loadDrawings('ws_src:binance:BTCUSDT', 'GLOBAL'), '');

      const copiedCount = await memOnly.cloneWorkspaceDrawings('ws_src', 'ws_dst');
      assert.strictEqual(copiedCount, 1);
      assert.strictEqual(await memOnly.loadDrawings('ws_dst:binance:BTCUSDT', 'GLOBAL'), '');

      // Ghost key dari localStorage tidak ikut terkloning di mode memoryOnly
      assert.strictEqual(await memOnly.cloneWorkspaceDrawings('ws_web', 'ws_dst'), 0);
      assert.strictEqual(await memOnly.loadDrawings('ws_dst:binance:SOLUSDT', 'GLOBAL'), null);

      // 2. Mode Web default (tanpa opsi) tetap membaca & menulis browser localStorage dan mempertahankan ""
      const webAdapter = new InMemoryLocalStorageAdapter();
      assert.strictEqual(await webAdapter.getPreference('app_settings'), '');
      // Pembacaan kedua dari memoryStore cache tetap harus mengembalikan "" (bukan null)
      assert.strictEqual(await webAdapter.getPreference('app_settings'), '');

      await webAdapter.saveDrawings('ws_web:binance:ADAUSDT', '1h', '');
      assert.strictEqual(lsMap.get('trawangan_drawings_ws_web:binance:ADAUSDT_1h'), '');
      assert.strictEqual(await webAdapter.loadDrawings('ws_web:binance:ADAUSDT', '1h'), '');

      const webCopied = await webAdapter.cloneWorkspaceDrawings('ws_web', 'ws_web_copy');
      assert.strictEqual(webCopied, 2);
      assert.strictEqual(await webAdapter.loadDrawings('ws_web_copy:binance:ADAUSDT', '1h'), '');
      assert.strictEqual(
        lsMap.get('trawangan_drawings_ws_web_copy:binance:SOLUSDT_GLOBAL'),
        '{"shapes":[{"id":"web1"}]}'
      );
    } finally {
      if (prevLocalStorage === undefined) {
        delete (globalThis as any).localStorage;
      } else {
        (globalThis as any).localStorage = prevLocalStorage;
      }
    }
  });

  test('Tiket #188: flushDrawings mempropagasi rejection di seluruh cabang (symbol+tf, symbol, global) dan membersihkan timer tertunda', async () => {
    let saveCalls = 0;
    const failingAdapter = new InMemoryLocalStorageAdapter({ memoryOnly: true });
    failingAdapter.saveDrawings = async (sym, tf) => {
      saveCalls += 1;
      throw new Error(`SQLite disk penuh untuk ${sym}:${tf}`);
    };
    const svc = new PersistenceService(failingAdapter);

    // 1. Cabang spesifik symbol + timeframe
    svc.saveDrawingsDebounced('ws1:binance:BTCUSDT', 'GLOBAL', { shapes: [1] }, 30);
    await assert.rejects(
      () => svc.flushDrawings('ws1:binance:BTCUSDT', 'GLOBAL'),
      /SQLite disk penuh untuk ws1:binance:BTCUSDT:GLOBAL/
    );
    assert.strictEqual(saveCalls, 1);

    // 2. Cabang per-symbol
    svc.saveDrawingsDebounced('ws1:binance:ETHUSDT', '15m', { shapes: [2] }, 30);
    svc.saveDrawingsDebounced('ws1:binance:ETHUSDT', '1h', { shapes: [3] }, 30);
    await assert.rejects(
      () => svc.flushDrawings('ws1:binance:ETHUSDT'),
      /SQLite disk penuh untuk ws1:binance:ETHUSDT/
    );
    const callsAfterSymbolFlush = saveCalls;

    // 3. Cabang global (flush seluruh tertunda)
    svc.saveDrawingsDebounced('ws1:binance:SOLUSDT', 'GLOBAL', { shapes: [4] }, 30);
    svc.saveDrawingsDebounced('ws1:binance:ADAUSDT', 'GLOBAL', { shapes: [5] }, 30);
    await assert.rejects(() => svc.flushDrawings(), /SQLite disk penuh/);
    const callsAfterGlobalFlush = saveCalls;
    assert.ok(callsAfterGlobalFlush > callsAfterSymbolFlush);

    // Tunggu melewati delayMs untuk memastikan tidak ada stale timer yang menembak ulang setelah flush gagal
    await new Promise((r) => setTimeout(r, 60));
    assert.strictEqual(saveCalls, callsAfterGlobalFlush);
  });

  test('Tiket #188: saveDrawingsDebounced memicu onError terstruktur, mendukung unsubscribe, dan mengisolasi listener yang melempar error', async () => {
    assert.strictEqual(typeof (persistenceModule as any).onPersistenceError, 'function');

    const rootCause = new Error('SQLite database locked');
    const failingAdapter = new InMemoryLocalStorageAdapter({ memoryOnly: true });
    failingAdapter.saveDrawings = async () => {
      throw rootCause;
    };
    const svc = new PersistenceService(failingAdapter);

    const eventsA: any[] = [];
    const eventsB: any[] = [];

    const unsubThrowing = svc.onError(() => {
      throw new Error('Listener rusak tidak boleh memblokir listener lain');
    });
    const unsubA = svc.onError((evt) => {
      eventsA.push(evt);
    });
    const unsubB = svc.onError((evt) => {
      eventsB.push(evt);
    });

    svc.saveDrawingsDebounced('ws1:binance:BTCUSDT', 'GLOBAL', { shapes: [{ id: 's1' }] }, 25);
    await new Promise((r) => setTimeout(r, 60));

    assert.strictEqual(eventsA.length, 1);
    assert.strictEqual(eventsB.length, 1);
    assert.strictEqual(eventsA[0].operation, 'saveDrawingsDebounced');
    assert.strictEqual(eventsA[0].symbol, 'ws1:binance:BTCUSDT');
    assert.strictEqual(eventsA[0].timeframe, 'GLOBAL');
    assert.strictEqual(eventsA[0].key, 'ws1:binance:BTCUSDT:GLOBAL');
    assert.strictEqual(eventsA[0].error, rootCause);
    assert.ok(eventsA[0].message.includes('SQLite database locked'));
    assert.strictEqual(typeof eventsA[0].timestamp, 'number');
    assert.ok(eventsA[0].timestamp > 0);

    // Unsubscribe listener A & throwing listener, lalu picu kegagalan kedua
    unsubA();
    unsubThrowing();

    svc.saveDrawingsDebounced('ws1:binance:ETHUSDT', '15m', { shapes: [{ id: 's2' }] }, 25);
    await new Promise((r) => setTimeout(r, 60));

    assert.strictEqual(eventsA.length, 1, 'Listener yang sudah unsubscribe tidak boleh dipanggil lagi');
    assert.strictEqual(eventsB.length, 2, 'Listener B yang masih aktif tetap menerima event kedua');
    assert.strictEqual(eventsB[1].symbol, 'ws1:binance:ETHUSDT');
    assert.strictEqual(eventsB[1].timeframe, '15m');

    unsubB();
  });

  test('Tiket #188: JSON korup tetap pulih aman (null / []) sementara error pelemparan adapter selalu me-reject seluruh metode async PersistenceService', async () => {
    // 1. JSON parse korup aman pada loadDrawings, loadSettings, loadChartDefaultConfig (mengembalikan null tanpa melempar)
    const corruptReadAdapter = new InMemoryLocalStorageAdapter({ memoryOnly: true });
    corruptReadAdapter.loadDrawings = async () => '{korup';
    corruptReadAdapter.getPreference = async (key) => {
      if (key === 'app_settings') return '{bukan-json';
      if (key === 'chart_default_config') return '';
      return null;
    };
    const corruptSvc = new PersistenceService(corruptReadAdapter);

    assert.strictEqual(await corruptSvc.loadDrawings('ws1:binance:BTCUSDT', 'GLOBAL'), null);
    assert.strictEqual(await corruptSvc.loadSettings(), null);
    assert.strictEqual(await corruptSvc.loadChartDefaultConfig(), null);

    // 2. Adapter yang me-reject seluruh metode async wajib meneruskan rejection tanpa ditelan
    const boom = new Error('Adapter IPC terputus');
    const rejectingAdapter: import('../src/lib/services/persistence/types').PersistenceAdapter = {
      loadDrawings: async () => { throw boom; },
      saveDrawings: async () => { throw boom; },
      clearDrawings: async () => { throw boom; },
      cloneWorkspaceDrawings: async () => { throw boom; },
      listWorkspaces: async () => { throw boom; },
      upsertWorkspace: async () => { throw boom; },
      deleteWorkspace: async () => { throw boom; },
      listAlerts: async () => { throw boom; },
      replaceAlerts: async () => { throw boom; },
      listTradingPlans: async () => { throw boom; },
      upsertTradingPlan: async () => { throw boom; },
      deleteTradingPlan: async () => { throw boom; },
      clearTradingPlans: async () => { throw boom; },
      loadWatchlist: async () => { throw boom; },
      saveWatchlist: async () => { throw boom; },
      loadWatchlistRegistry: async () => { throw boom; },
      saveWatchlistRegistry: async () => { throw boom; },
      loadScripts: async () => { throw boom; },
      saveScript: async () => { throw boom; },
      deleteScript: async () => { throw boom; },
      getPreference: async () => { throw boom; },
      setPreference: async () => { throw boom; },
      deletePreference: async () => { throw boom; },
      loadAllPreferences: async () => { throw boom; },
      loadProviders: async () => { throw boom; },
      saveProvider: async () => { throw boom; },
      setActiveProvider: async () => { throw boom; },
      deleteProvider: async () => { throw boom; },
      listDrawingTemplates: async () => { throw boom; },
      upsertDrawingTemplate: async () => { throw boom; },
      deleteDrawingTemplate: async () => { throw boom; },
      setDefaultDrawingTemplate: async () => { throw boom; },
    };

    const failSvc = new PersistenceService(rejectingAdapter);
    const asyncCalls: Array<() => Promise<unknown>> = [
      () => failSvc.bootstrap(),
      () => failSvc.setUiPreference('left_rail_collapsed', true),
      () => failSvc.removeUiPreference('left_rail_collapsed'),
      () => failSvc.loadDrawings('BTCUSDT', 'GLOBAL'),
      () => failSvc.clearDrawings('BTCUSDT', 'GLOBAL'),
      () => failSvc.loadScopedDrawings({ workspaceId: 'ws1', providerId: 'binance', symbol: 'BTCUSDT', timeframe: '15m' }),
      () => failSvc.clearScopedDrawings({ workspaceId: 'ws1', providerId: 'binance', symbol: 'BTCUSDT', timeframe: '15m' }),
      () => failSvc.loadWatchlist(),
      () => failSvc.saveWatchlist(['BTCUSDT']),
      () => failSvc.loadWatchlistRegistry(),
      () => failSvc.saveWatchlistRegistry({ activeWatchlistId: 'default', watchlists: [] }),
      () => failSvc.loadAlerts(),
      () => failSvc.saveAlerts([]),
      () => failSvc.loadWorkspaces(),
      () => failSvc.saveWorkspace({ name: 'X', symbol: 'BTCUSDT', timeframe: '15m', layout: '1', indicators: [] }),
      () => failSvc.updateWorkspace({ id: 'w1', name: 'X', symbol: 'BTCUSDT', timeframe: '15m', layout: '1', indicators: [], timestamp: 1 }),
      () => failSvc.deleteWorkspace('w1'),
      () => failSvc.cloneWorkspaceDrawings('w1', 'w2'),
      () => failSvc.setLastActiveWorkspaceId('w1'),
      () => failSvc.setLastActiveWorkspaceId(null),
      () => failSvc.loadScripts(),
      () => failSvc.saveScript({ id: 's1', title: 'S', code: '', is_overlay: true, created_at: 1, updated_at: 1 }),
      () => failSvc.deleteScript('s1'),
      () => failSvc.loadSettings(),
      () => failSvc.saveSettings({ soundEnabled: false }),
      () => failSvc.loadChartDefaultConfig(),
      () => failSvc.saveChartDefaultConfig({}),
      () => failSvc.clearChartDefaultConfig(),
      () => failSvc.loadTradingPlanHistory(),
      () => failSvc.saveTradingPlanToHistory({ symbol: 'BTCUSDT', providerId: 'binance', timeframe: '15m', rawText: '', plan: {} as any }),
      () => failSvc.deleteTradingPlanFromHistory('p1'),
      () => failSvc.clearTradingPlanHistory(),
      () => failSvc.loadProviders(),
      () => failSvc.saveProvider({ id: 'p', name: 'P', rest_url: '', ws_url: '', is_active: false }),
      () => failSvc.setActiveProvider('binance'),
      () => failSvc.deleteProvider('binance'),
    ];

    for (const call of asyncCalls) {
      await assert.rejects(call, /Adapter IPC terputus/);
    }
  });

  test('Tiket #189: saveScopedDrawingsDebounced, flushScopedDrawings, loadScopedDrawings (6-tahap fallback tanpa duplikat), dan clearScopedDrawings', async () => {
    const loadCalls: Array<{ symbol: string; timeframe: string }> = [];
    const origLoad = adapter.loadDrawings.bind(adapter);
    adapter.loadDrawings = async (symbol: string, timeframe: string) => {
      loadCalls.push({ symbol, timeframe });
      return origLoad(symbol, timeframe);
    };

    const scope = {
      workspaceId: 'WS_Alpha',
      providerId: 'Binance',
      symbol: 'btcusdt',
      timeframe: '15m',
    };

    // 1. Debounced save tanpa timeframe default ke GLOBAL + flushScopedDrawings menyimpan ke kunci kanonikal
    const doc = { version: 1, drawings: [{ id: 'scoped_1', type: 'trendline' }] };
    service.saveScopedDrawingsDebounced(
      { workspaceId: 'WS_Alpha', providerId: 'Binance', symbol: 'btcusdt' },
      doc,
      5000
    );
    assert.strictEqual(await adapter.loadDrawings('ws_alpha:binance:BTCUSDT', 'GLOBAL'), null);

    await service.flushScopedDrawings({ workspaceId: 'WS_Alpha', providerId: 'Binance', symbol: 'btcusdt' });
    const persisted = await adapter.loadDrawings('ws_alpha:binance:BTCUSDT', 'GLOBAL');
    assert.ok(persisted);
    assert.deepStrictEqual(JSON.parse(persisted!), doc);

    // Juga mendukung penyimpanan eksplisit pada timeframe spesifik bila diberikan
    const tfDoc = { version: 1, drawings: [{ id: 'scoped_tf_1', type: 'hline' }] };
    service.saveScopedDrawingsDebounced(
      { workspaceId: 'WS_Alpha', providerId: 'Binance', symbol: 'ETHUSDT', timeframe: '4h' },
      tfDoc,
      5000
    );
    await service.flushScopedDrawings({
      workspaceId: 'WS_Alpha',
      providerId: 'Binance',
      symbol: 'ETHUSDT',
      timeframe: '4h',
    });
    assert.deepStrictEqual(
      JSON.parse((await adapter.loadDrawings('ws_alpha:binance:ETHUSDT', '4h'))!),
      tfDoc
    );

    // 2. loadScopedDrawings menemukan dokumen kanonikal pada tahap 1
    loadCalls.length = 0;
    const loadedCanonical = await service.loadScopedDrawings(scope);
    assert.deepStrictEqual(loadedCanonical, doc);
    assert.deepStrictEqual(loadCalls, [{ symbol: 'ws_alpha:binance:BTCUSDT', timeframe: 'GLOBAL' }]);

    // 3. Waterfall 6 tahap untuk provider binance saat tahap sebelumnya kosong
    await adapter.clearDrawings('ws_alpha:binance:BTCUSDT', 'GLOBAL');
    loadCalls.length = 0;
    const emptyRes = await service.loadScopedDrawings(scope);
    assert.strictEqual(emptyRes, null);
    assert.deepStrictEqual(loadCalls, [
      { symbol: 'ws_alpha:binance:BTCUSDT', timeframe: 'GLOBAL' },
      { symbol: 'ws_alpha:binance:BTCUSDT', timeframe: '15m' },
      { symbol: 'binance:BTCUSDT', timeframe: 'GLOBAL' },
      { symbol: 'binance:BTCUSDT', timeframe: '15m' },
      { symbol: 'BTCUSDT', timeframe: 'GLOBAL' },
      { symbol: 'BTCUSDT', timeframe: '15m' },
    ]);

    // 4. Tahap 6 (bare symbol + timeframe) berhasil dipulihkan untuk binance, namun TIDAK untuk bitunix
    await adapter.saveDrawings('BTCUSDT', '15m', JSON.stringify({ drawings: [{ id: 'ancient_tf' }] }));
    const loadedAncient = await service.loadScopedDrawings(scope);
    assert.deepStrictEqual(loadedAncient, { drawings: [{ id: 'ancient_tf' }] });

    loadCalls.length = 0;
    const bitunixEmpty = await service.loadScopedDrawings({
      workspaceId: 'WS_Alpha',
      providerId: 'bitunix',
      symbol: 'BTCUSDT',
      timeframe: '15m',
    });
    assert.strictEqual(bitunixEmpty, null);
    assert.deepStrictEqual(loadCalls, [
      { symbol: 'ws_alpha:bitunix:BTCUSDT', timeframe: 'GLOBAL' },
      { symbol: 'ws_alpha:bitunix:BTCUSDT', timeframe: '15m' },
      { symbol: 'bitunix:BTCUSDT', timeframe: 'GLOBAL' },
      { symbol: 'bitunix:BTCUSDT', timeframe: '15m' },
    ]);

    // 5. Deduplikasi kandidat saat timeframe GLOBAL atau workspaceId kosong
    loadCalls.length = 0;
    await service.loadScopedDrawings({ providerId: 'binance', symbol: 'ETHUSDT', timeframe: 'GLOBAL' });
    assert.deepStrictEqual(loadCalls, [
      { symbol: 'binance:ETHUSDT', timeframe: 'GLOBAL' },
      { symbol: 'ETHUSDT', timeframe: 'GLOBAL' },
    ]);

    // 6. clearScopedDrawings membersihkan GLOBAL, timeframe aktif, dan membatalkan timer debounce tanpa menyentuh workspace lain
    await adapter.saveDrawings('ws_alpha:bitunix:BTCUSDT.P', 'GLOBAL', JSON.stringify({ drawings: [{ id: 'g1' }] }));
    await adapter.saveDrawings('ws_alpha:bitunix:BTCUSDT.P', '1h', JSON.stringify({ drawings: [{ id: 'tf1' }] }));
    await adapter.saveDrawings('ws_beta:bitunix:BTCUSDT.P', 'GLOBAL', JSON.stringify({ drawings: [{ id: 'keep_other_ws' }] }));
    service.saveScopedDrawingsDebounced(
      { workspaceId: 'ws_alpha', providerId: 'bitunix', symbol: 'BTCUSDT.P' },
      { drawings: [{ id: 'pending_should_cancel' }] },
      100
    );

    await service.clearScopedDrawings({
      workspaceId: 'WS_Alpha',
      providerId: 'BITUNIX',
      symbol: 'btcusdt.p',
      timeframe: '1h',
    });

    assert.strictEqual(await adapter.loadDrawings('ws_alpha:bitunix:BTCUSDT.P', 'GLOBAL'), null);
    assert.strictEqual(await adapter.loadDrawings('ws_alpha:bitunix:BTCUSDT.P', '1h'), null);
    assert.ok(await adapter.loadDrawings('ws_beta:bitunix:BTCUSDT.P', 'GLOBAL'));

    // Tunggu melampaui debounce timer 100ms untuk memastikan timer benar-benar dibatalkan
    await new Promise((r) => setTimeout(r, 150));
    assert.strictEqual(await adapter.loadDrawings('ws_alpha:bitunix:BTCUSDT.P', 'GLOBAL'), null);

    // 7. Top-level singleton wrapper exports tersedia
    assert.strictEqual(typeof persistenceModule.loadScopedDrawings, 'function');
    assert.strictEqual(typeof persistenceModule.saveScopedDrawingsDebounced, 'function');
    assert.strictEqual(typeof persistenceModule.flushScopedDrawings, 'function');
    assert.strictEqual(typeof persistenceModule.clearScopedDrawings, 'function');
  });
});

