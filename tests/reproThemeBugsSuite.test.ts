import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { computeWorkspaceFingerprint } from '../src/lib/services/persistence/workspaceService';
import { PersistenceService } from '../src/lib/services/persistence';
import { InMemoryLocalStorageAdapter } from '../src/lib/services/persistence/inMemoryLocalStorageAdapter';
import { WorkspaceSession } from '../src/lib/services/workspaceSession';
import { resolveEffectiveThemePreset, resolveEffectiveChartThemePreset, resolveEffectiveThemeColors, THEME_PRESETS } from '../src/lib/constants/themes';
import { generateVelaThemeTokens } from '../src/lib/utils/colorUtils';

describe('Diagnosing Bugs Suite: Workspace Startup Crash, Chart Theme Decoupling & Light Mode Screen Bug', () => {
  describe('Bug 2: Unhandled Promise Rejection on Workspace Auto-load at Startup (via WorkspaceSession)', () => {
    const pagePath = path.resolve(process.cwd(), 'src/routes/+page.svelte');
    const pageContent = fs.readFileSync(pagePath, 'utf8');

    test('1. +page.svelte mendelegasikan startup & load workspace ke WorkspaceSession', () => {
      assert.match(pageContent, /workspaceSession\.bootstrap\(/, '+page.svelte harus memanggil workspaceSession.bootstrap');
      assert.match(pageContent, /workspaceSession\.loadWorkspace\(/, '+page.svelte harus memanggil workspaceSession.loadWorkspace');
    });

    test('2. computeWorkspaceFingerprint dapat dipanggil dengan properti dari objek SavedWorkspace w', () => {
      const mockWorkspace = {
        id: 'ws_test_1',
        name: 'Workspace Test',
        symbol: 'BTCUSDT',
        timeframe: '15m',
        layout: '1',
        providerId: 'binance',
        indicators: []
      };

      assert.doesNotThrow(() => {
        const fp = computeWorkspaceFingerprint(
          mockWorkspace.id || mockWorkspace.name,
          mockWorkspace.symbol,
          mockWorkspace.timeframe,
          mockWorkspace.layout,
          mockWorkspace.providerId,
          mockWorkspace.indicators
        );
        assert.ok(fp.includes('ws_test_1'));
        assert.ok(fp.includes('BTCUSDT'));
      });
    });

    test('3. WorkspaceSession.bootstrap menangkap error auto-load tanpa unhandled promise rejection', async () => {
      const persistence = new PersistenceService(new InMemoryLocalStorageAdapter({ memoryOnly: true }));
      await persistence.bootstrap();
      const saved = await persistence.saveWorkspace({
        name: 'Startup Crash Test',
        symbol: 'BTCUSDT',
        timeframe: '15m',
        layout: '1',
        providerId: 'binance',
        indicators: [],
      });
      await persistence.setLastActiveWorkspaceId(saved.id);

      const logs: string[] = [];
      const session = new WorkspaceSession({
        persistence,
        getChart: () => ({
          captureWorkspaceSnapshot: () => ({ indicators: [] }),
          applyWorkspaceSnapshot: async () => {
            throw new Error('simulated WebGL mount failure');
          },
        }),
        plan: {
          setWorkspaceId: () => {},
          clearAllPlans: () => {},
          restorePlans: () => {},
          getActivePlans: () => [],
          isThesisCardsVisible: () => true,
        },
        readContext: () => ({
          symbol: 'BTCUSDT',
          timeframe: '15m',
          layout: '1',
          providerId: 'binance',
        }),
        onProviderChange: async () => {},
        onSymbolChange: async () => {},
        onTimeframeChange: () => {},
        onLayoutChange: () => {},
        onSyncIndicators: () => {},
        onLog: (msg) => logs.push(msg),
      });

      await session.bootstrap({ initialDelayMs: 0 });
      assert.equal(session.getState().isLoading, false);
      assert.ok(logs.some((m) => m.includes('Gagal memuat workspace')));
      session.dispose();
    });

    test('4. WorkspaceSession.loadWorkspace menunggu onProviderChange dan onSymbolChange sebelum menghitung fingerprint', async () => {
      const persistence = new PersistenceService(new InMemoryLocalStorageAdapter({ memoryOnly: true }));
      await persistence.bootstrap();

      const ctx = {
        symbol: 'BTCUSDT',
        timeframe: '15m',
        layout: '1',
        providerId: 'binance',
      };
      const callOrder: string[] = [];

      const session = new WorkspaceSession({
        persistence,
        getChart: () => ({
          captureWorkspaceSnapshot: () => ({
            symbol: ctx.symbol,
            timeframe: ctx.timeframe,
            layout: ctx.layout,
            providerId: ctx.providerId,
            indicators: [],
          }),
          applyWorkspaceSnapshot: async () => {
            callOrder.push('applySnapshot');
          },
        }),
        plan: {
          setWorkspaceId: () => {},
          clearAllPlans: () => {},
          restorePlans: () => {},
          getActivePlans: () => [],
          isThesisCardsVisible: () => true,
        },
        readContext: () => ({ ...ctx }),
        onProviderChange: async (pId) => {
          await new Promise((r) => setTimeout(r, 5));
          ctx.providerId = pId;
          callOrder.push('providerDone');
        },
        onSymbolChange: async (sym) => {
          await new Promise((r) => setTimeout(r, 5));
          ctx.symbol = sym;
          callOrder.push('symbolDone');
        },
        onTimeframeChange: (tf) => {
          ctx.timeframe = String(tf);
        },
        onLayoutChange: (l) => {
          ctx.layout = l;
        },
        onSyncIndicators: () => {},
      });

      const res = await session.loadWorkspace({
        id: 'ws_await_order',
        name: 'Order Check',
        symbol: 'ETHUSDT',
        timeframe: '1h',
        layout: '1',
        providerId: 'bybit',
        indicators: [],
        timestamp: Date.now(),
      });

      assert.equal(res?.success, true);
      assert.ok(callOrder.indexOf('providerDone') >= 0);
      assert.ok(callOrder.indexOf('symbolDone') > callOrder.indexOf('providerDone'));
      assert.ok(callOrder.indexOf('applySnapshot') > callOrder.indexOf('symbolDone'));
      assert.equal(ctx.providerId, 'bybit');
      assert.equal(ctx.symbol, 'ETHUSDT');
      session.dispose();
    });
  });

  describe('Bug 3 & 1: Tema Kanvas Chart & Layar Putih di Mode Terang', () => {
    const controllerPath = path.resolve(process.cwd(), 'src/lib/services/chartSessionController.ts');
    const controllerContent = fs.readFileSync(controllerPath, 'utf8');
    const appearanceContent = [
      'src/lib/components/settings/AppearanceTab.svelte',
      'src/lib/components/settings/appearance/ThemeGallerySubTab.svelte',
      'src/lib/components/settings/appearance/PaletteStudioSubTab.svelte'
    ]
      .map((rel) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf-8'))
      .join('\n');
    const pagePath = path.resolve(process.cwd(), 'src/routes/+page.svelte');
    const pageContent = fs.readFileSync(pagePath, 'utf8');

    test('1. generateVelaThemeTokens di ChartSessionController harus menyelaraskan background chart lokal', () => {
      const appColors = resolveEffectiveThemeColors('red_folder');
      const chartColors = resolveEffectiveThemeColors('signature');

      assert.equal(appColors.isDark, false, 'red_folder harus terdeteksi mode terang');
      assert.equal(chartColors.isDark, true, 'signature harus terdeteksi mode gelap');

      const chartTokens = generateVelaThemeTokens(chartColors.background, chartColors.textColor, '#242424');
      assert.equal(chartTokens['--vela-bg'], '#0F0F0F');
      assert.equal(chartTokens['--vela-surface'], '#0F0F0F');
      assert.equal(Object.keys(chartTokens).length, 26, 'generateVelaThemeTokens wajib menghasilkan 26 token --vela-*');
    });

    test('2. ChartSessionController.setTheme harus dapat mereset customPalette ke null saat undefined/null diberikan', () => {
      assert.match(
        controllerContent,
        /customPalette\?:\s*CustomThemePalette\s*\|\s*null/,
        'setTheme harus menerima CustomThemePalette | null'
      );
    });

    test('3. ChartSessionController.applyBackground menyuntikkan seluruh 26 token --vela-* via generateVelaThemeTokens ke container lokal chart', () => {
      const coordinatorContent = fs.readFileSync(
        path.resolve(process.cwd(), 'src/lib/services/chartVisualChromeCoordinator.ts'),
        'utf-8'
      );
      assert.match(
        controllerContent,
        /public applyBackground\(\):\s*void\s*\{\s*applyContainerBackground\(/,
        'applyBackground harus mendelegasikan ke applyContainerBackground di chartVisualChromeCoordinator.ts'
      );
      const applyBgMatch = coordinatorContent.match(/export function applyContainerBackground\([\s\S]*$/);
      assert.ok(applyBgMatch, 'applyContainerBackground harus ditemukan');
      const applyBgBody = applyBgMatch[0];

      assert.match(
        applyBgBody,
        /generateVelaThemeTokens\s*\(/,
        'applyContainerBackground wajib memanggil generateVelaThemeTokens untuk mengisolasi seluruh 26 token --vela-* pada kontainer grafik'
      );
      assert.match(
        applyBgBody,
        /Object\.entries\([^)]*\)/,
        'applyContainerBackground wajib mengiterasi seluruh entri token --vela-* dan menyuntikkannya ke container.style'
      );
    });

    test('4. Internal wrappers Vela selalu transparent melalui helper forceTransparent tanpa duplikasi', () => {
      const coordinatorContent = fs.readFileSync(
        path.resolve(process.cwd(), 'src/lib/services/chartVisualChromeCoordinator.ts'),
        'utf-8'
      );
      const applyBgMatch = coordinatorContent.match(/export function applyContainerBackground\([\s\S]*$/);
      assert.ok(applyBgMatch, 'applyContainerBackground harus ditemukan');
      const applyBgBody = applyBgMatch[0];

      assert.match(
        applyBgBody,
        /const\s+forceTransparent\s*=\s*\(\s*el:\s*Element\s*\)\s*=>/,
        'applyContainerBackground wajib mengekstrak helper lokal forceTransparent(el: Element)'
      );
      assert.match(
        applyBgBody,
        /setProperty\(['"]background['"],\s*['"]transparent['"],\s*['"]important['"]\)/,
        'Wrappers internal Vela harus dibuat transparan agar tidak menutupi grafik'
      );
    });

    test('5. ChartSessionController.setTheme dan cell:created memanggil applyBackground() setelah operasi internal Vela', () => {
      const setThemeMatch = controllerContent.match(/public setTheme\([\s\S]*?\):\s*void\s*\{([\s\S]*?)this\.notify\(\);\s*\}/);
      assert.ok(setThemeMatch, 'setTheme harus ditemukan');
      const setThemeBody = setThemeMatch[1];

      // Pastikan applyBackground dipanggil setelah blok if (this.workspace) { ... }
      const lastWorkspaceIdx = setThemeBody.lastIndexOf('this.syncNativeVolumeColors()');
      const lastApplyBgIdx = setThemeBody.lastIndexOf('this.applyBackground()');
      assert.ok(
        lastApplyBgIdx > lastWorkspaceIdx,
        'this.applyBackground() wajib dipanggil kembali setelah blok manipulasi workspace di setTheme()'
      );

      // Pastikan cell:created juga memanggil this.applyBackground()
      assert.match(
        controllerContent,
        /this\.workspace\.on\(['"]cell:created['"],[\s\S]*?this\.applyBackground\(\)/,
        'Event listener cell:created wajib memanggil this.applyBackground() agar wrapper sel baru tetap transparan'
      );
    });

    test('6. AppearanceTab.svelte menggunakan komentar Bahasa Indonesia, snippet themePresetOptions, dan konsisten customPalette: undefined', () => {
      assert.doesNotMatch(
        appearanceContent,
        /Clear any stale custom palette override/,
        'Komentar bahasa Inggris di handleSetColorMode harus sudah diterjemahkan ke bahasa Indonesia'
      );
      assert.match(
        appearanceContent,
        /\{#snippet\s+themePresetOptions\(\)\}/,
        'AppearanceTab wajib mengekstrak {#snippet themePresetOptions()} untuk menghindari duplikasi <optgroup>'
      );
      const renderMatches = appearanceContent.match(/\{@render\s+themePresetOptions\(\)\}/g) || [];
      assert.ok(
        renderMatches.length >= 2,
        'themePresetOptions wajib di-render minimal pada kedua dropdown pemilih tema (Aplikasi & Chart)'
      );
      assert.doesNotMatch(
        appearanceContent,
        /customPalette:\s*null\s+as\s+any/,
        'AppearanceTab wajib menggunakan customPalette: undefined secara konsisten (bukan null as any)'
      );
    });

    test('7. +page.svelte mengisolasi customPalette saat syncChartWithAppTheme === false agar tidak menimpa kedua domain secara membabi-buta', () => {
      assert.match(
        pageContent,
        /syncChartWithAppTheme\s*!==\s*false\s*\?\s*appSettings\.customPalette\s*:\s*undefined/,
        '+page.svelte wajib mengisolasi customPalette saat mode tema aplikasi dan grafik tidak disinkronkan (decoupled)'
      );
    });

    test('8. resolveCanvasFontFamily dan themeObj.fontFamily tidak pernah mengirim sintaksis CSS var(...) ke Canvas 2D', async () => {
      const { resolveCanvasFontFamily } = await import('../src/lib/services/chartVisualChromeCoordinator');
      const family = resolveCanvasFontFamily();
      assert.ok(family.trim().length > 0, 'fontFamily kanvas tidak boleh kosong');
      assert.equal(family.includes('var('), false, 'fontFamily kanvas tidak boleh mengandung CSS var(...)');

      const coordinatorContent = fs.readFileSync(
        path.resolve(process.cwd(), 'src/lib/services/chartVisualChromeCoordinator.ts'),
        'utf-8'
      );
      assert.equal(
        /fontFamily:\s*["']var\(/.test(coordinatorContent),
        false,
        'themeObj.fontFamily tidak boleh di-hardcode memakai var(...)'
      );
    });
  });
});
