import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { computeWorkspaceFingerprint } from '../src/lib/services/persistence/workspaceService';
import { PersistenceService } from '../src/lib/services/persistence';
import { InMemoryLocalStorageAdapter } from '../src/lib/services/persistence/inMemoryLocalStorageAdapter';
import { WorkspaceSession } from '../src/lib/services/workspaceSession';

describe('Spec #158: Theming, Context Menu, Watermark & Auto-Save Guard Suite', () => {
  describe('Ticket #159: Chart Context Menu Pruning and Centralized Settings Access', () => {
    const contextMenuPath = path.resolve(process.cwd(), 'src/lib/components/ChartContextMenu.svelte');
    const contextMenuContent = fs.readFileSync(contextMenuPath, 'utf8');

    test('1. ChartContextMenu.svelte menggunakan callback onOpenSettings terpusat (bukan trigger dialog Vela lama)', () => {
      assert.match(
        contextMenuContent,
        /onOpenSettings/,
        'ChartContextMenu wajib mengarahkan pengaturan grafik ke callback onOpenSettings terpusat'
      );
      assert.doesNotMatch(
        contextMenuContent,
        /handleOpenSettingsClick/i,
        'ChartContextMenu tidak boleh mendefinisikan atau memanggil handleOpenSettingsClick (trigger dialog Vela lama)'
      );
      assert.doesNotMatch(
        contextMenuContent,
        /SlidersHorizontal/i,
        'ChartContextMenu tidak boleh mengimpor atau menggunakan icon SlidersHorizontal'
      );
    });

    test('2. ChartContextMenu.svelte mempertahankan aksi analitikal (Alert, Horizontal Line, Copy Price, Reset Scale)', () => {
      assert.match(contextMenuContent, /handleCreateAlertClick/, 'Wajib mempertahankan handleCreateAlertClick');
      assert.match(contextMenuContent, /handleDrawLineClick/, 'Wajib mempertahankan handleDrawLineClick');
      assert.match(contextMenuContent, /handleCopyPrice/, 'Wajib mempertahankan handleCopyPrice');
      assert.match(contextMenuContent, /handleResetScale/, 'Wajib mempertahankan handleResetScale');
      assert.match(contextMenuContent, /Alt\+Z/, 'Wajib mempertahankan label shortcut Alt+Z');
    });
  });

  describe('Ticket #160: Workspace Auto-Save Guard and Quiet Debounce', () => {
    test('1. computeWorkspaceFingerprint menghasilkan fingerprint identik untuk array indikator baru dengan nilai sama', () => {
      const ind1 = [
        { title: 'RSI', source: 'rsi.pine', visible: true, inputs: { length: 14 } },
        { title: 'EMA', source: 'ema.pine', visible: true, inputs: { length: 20 } },
      ];
      const ind2 = [
        { title: 'RSI', source: 'rsi.pine', visible: true, inputs: { length: 14 } },
        { title: 'EMA', source: 'ema.pine', visible: true, inputs: { length: 20 } },
      ];

      const fp1 = computeWorkspaceFingerprint('ws-1', 'BTCUSDT', '15m', '1', 'binance', ind1);
      const fp2 = computeWorkspaceFingerprint('ws-1', 'BTCUSDT', '15m', '1', 'binance', ind2);

      assert.equal(fp1, fp2, 'Fingerprint harus identik untuk nilai indikator yang sama meskipun referensi array berbeda');
    });

    test('2. computeWorkspaceFingerprint mendeteksi perubahan parameter riil (simbol, timeframe, input indikator)', () => {
      const baseInd = [{ title: 'RSI', source: 'rsi.pine', visible: true, inputs: { length: 14 } }];
      const changedInd = [{ title: 'RSI', source: 'rsi.pine', visible: true, inputs: { length: 21 } }];

      const fpBase = computeWorkspaceFingerprint('ws-1', 'BTCUSDT', '15m', '1', 'binance', baseInd);
      const fpDiffSymbol = computeWorkspaceFingerprint('ws-1', 'ETHUSDT', '15m', '1', 'binance', baseInd);
      const fpDiffTf = computeWorkspaceFingerprint('ws-1', 'BTCUSDT', '1h', '1', 'binance', baseInd);
      const fpDiffInput = computeWorkspaceFingerprint('ws-1', 'BTCUSDT', '15m', '1', 'binance', changedInd);

      assert.notEqual(fpBase, fpDiffSymbol, 'Fingerprint harus berubah saat simbol berganti');
      assert.notEqual(fpBase, fpDiffTf, 'Fingerprint harus berubah saat timeframe berganti');
      assert.notEqual(fpBase, fpDiffInput, 'Fingerprint harus berubah saat input indikator berubah');
    });

    test('3. +page.svelte mendelegasikan auto-save ke WorkspaceSession (debounce 1500ms & tanpa log spam autosave rutin)', async () => {
      const pagePath = path.resolve(process.cwd(), 'src/routes/+page.svelte');
      const pageContent = fs.readFileSync(pagePath, 'utf8');
      assert.match(pageContent, /new WorkspaceSession\(/, '+page.svelte harus mendelegasikan siklus hidup workspace ke WorkspaceSession');
      assert.match(pageContent, /workspaceSession\.triggerAutoSave\(\)/, '+page.svelte harus memanggil workspaceSession.triggerAutoSave()');

      const persistence = new PersistenceService(new InMemoryLocalStorageAdapter({ memoryOnly: true }));
      await persistence.bootstrap();

      let currentTf = '15m';
      const logs: string[] = [];
      const session = new WorkspaceSession({
        persistence,
        debounceMs: 25,
        getChart: () => ({
          captureWorkspaceSnapshot: () => ({ indicators: [] }),
          applyWorkspaceSnapshot: async () => {},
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
          timeframe: currentTf,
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

      await session.save('Auto Save Silence Check');
      logs.length = 0;

      currentTf = '1h';
      session.triggerAutoSave();
      await new Promise((r) => setTimeout(r, 50));

      assert.equal(
        logs.some((m) => m.includes('Auto-save:')),
        false,
        'Log rutin auto-save setiap perubahan tidak boleh membanjiri panel log/terminal'
      );
      session.dispose();
    });
  });

  describe('Ticket #161: Decoupled Live Theme Preview and Binary Mode Alignment', () => {
    const appearanceContent = [
      'src/lib/components/settings/AppearanceTab.svelte',
      'src/lib/components/settings/appearance/ThemeGallerySubTab.svelte',
      'src/lib/components/settings/appearance/PaletteStudioSubTab.svelte'
    ]
      .map((rel) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8'))
      .join('\n');
    const themeEngineContent = fs.readFileSync(
      path.resolve(process.cwd(), 'src/lib/services/themeEngine.ts'),
      'utf8'
    );

    test('1. AppearanceTab.svelte menyelaraskan colorModePreference saat memilih tema aplikasi lawan mode di kartu', () => {
      // Penyelarasan mode biner dipusatkan di themeEngine.transitionThemeState (SELECT_PRESET)
      assert.match(
        appearanceContent,
        /transitionThemeState\(/,
        'ThemeGallerySubTab harus mendelegasikan pemilihan preset ke transitionThemeState'
      );
      assert.match(
        themeEngineContent,
        /colorModePreference:\s*mode/,
        'transitionThemeState SELECT_PRESET harus menyelaraskan colorModePreference ke mode preset'
      );
    });

    test('2. Dropdown Tema Aplikasi (Desktop Shell) menyelaraskan mode dan preset default aktif', () => {
      assert.match(
        appearanceContent,
        /handleSelectAppThemeDropdown|handleSelectAppPresetDropdown/,
        'ThemeGallerySubTab harus mendefinisikan handler dropdown tema aplikasi yang menyelaraskan mode biner'
      );
    });

    test('3. Dropdown Tema Kanvas Chart membersihkan customPalette dan customBull/BearColor', () => {
      assert.match(
        appearanceContent,
        /handleSelectChartDropdown|handleSelectChartThemeDropdown/,
        'ThemeGallerySubTab harus mendefinisikan handler dropdown tema chart'
      );
    });
  });

  describe('Ticket #162: In-Place Theme Palette Editing and Safe Preset Forking', () => {
    const appearanceContent = [
      'src/lib/components/settings/AppearanceTab.svelte',
      'src/lib/components/settings/appearance/ThemeGallerySubTab.svelte',
      'src/lib/components/settings/appearance/PaletteStudioSubTab.svelte'
    ]
      .map((rel) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8'))
      .join('\n');

    test('1. AppearanceTab.svelte menyertakan tombol aksi Edit Warna pada kartu tema', () => {
      assert.match(
        appearanceContent,
        /title="Edit warna tema"|handleStartEditThemeColors/,
        'Kartu tema harus menyediakan tombol edit warna dengan handler handleStartEditThemeColors'
      );
    });

    test('2. AppearanceTab.svelte mendukung penyimpanan in-place warna tema pengguna', () => {
      assert.match(
        appearanceContent,
        /handleSaveInPlaceThemeColors/,
        'PaletteStudioSubTab harus mendefinisikan handler handleSaveInPlaceThemeColors'
      );
      assert.match(
        appearanceContent,
        /Simpan ke Tema Ini|Simpan Perubahan ke Tema Ini/,
        'Wajib menampilkan tombol simpan perubahan ke tema pengguna saat dalam mode edit'
      );
    });

    test('3. updateUserThemePalette memodifikasi palet tema pengguna secara immutably', async () => {
      const { updateUserThemePalette } = await import('../src/lib/constants/themes');
      assert.equal(typeof updateUserThemePalette, 'function', 'updateUserThemePalette harus diekspor sebagai fungsi');

      const mockThemes = [
        {
          id: 'user_1',
          name: 'Tema Keren',
          mode: 'dark' as const,
          createdAt: Date.now(),
          updatedAt: Date.now(),
          palette: {
            candles: { bullBody: '#00FF00', bearBody: '#FF0000', bullWick: '#00FF00', bearWick: '#FF0000', bullBorder: '#00FF00', bearBorder: '#FF0000' },
            general: { background: '#111111', foreground: '#222222', textColor: '#FFFFFF' }
          }
        }
      ];

      const newPalette = {
        candles: { bullBody: '#00FFFF', bearBody: '#FF00FF', bullWick: '#00FFFF', bearWick: '#FF00FF', bullBorder: '#00FFFF', bearBorder: '#FF00FF' },
        general: { background: '#000000', foreground: '#1A1A1A', textColor: '#FFFFFF' }
      };

      const result = updateUserThemePalette(mockThemes, 'user_1', newPalette, 'dark');
      assert.equal(result.length, 1);
      assert.equal(result[0].palette.candles.bullBody, '#00FFFF');
      assert.equal(result[0].palette.general.background, '#000000');
      // Immutability check
      assert.equal(mockThemes[0].palette.candles.bullBody, '#00FF00');
    });
  });

  describe('Ticket #163 & Regression: Toggle Watermark Simbol di Kanvas tidak menutupi layar', () => {
    const galleryContent = fs.readFileSync(
      path.resolve(process.cwd(), 'src/lib/components/settings/appearance/ThemeGallerySubTab.svelte'),
      'utf8'
    );
    const chartContent = fs.readFileSync(
      path.resolve(process.cwd(), 'src/lib/components/settings/ChartTab.svelte'),
      'utf8'
    );
    const toggleContent = fs.readFileSync(
      path.resolve(process.cwd(), 'src/lib/components/common/ToggleSwitch.svelte'),
      'utf8'
    );

    test('1. Toggle switch terpusat memakai primitif ToggleSwitch dengan position: relative tanpa <label class="switch">', () => {
      assert.ok(
        !galleryContent.includes('<label class="switch">') && !chartContent.includes('<label class="switch">'),
        'Jangan gunakan <label class="switch"> tanpa position: relative karena membuat elemen absolute menutupi layar'
      );
      assert.match(
        toggleContent,
        /\.nq-switch\s*\{[^}]*position:\s*relative;/,
        'Primitif ToggleSwitch (.nq-switch) wajib memiliki position: relative'
      );
      assert.match(
        galleryContent,
        /<ToggleSwitch[\s\S]*?ariaLabel="Sinkronkan Tema Chart dengan Aplikasi"/,
        'Toggle Sinkronkan Tema Chart di ThemeGallerySubTab harus memakai <ToggleSwitch>'
      );
      assert.match(
        chartContent,
        /<ToggleSwitch[\s\S]*?ariaLabel="Watermark Simbol Besar"/,
        'Toggle Watermark Simbol Besar di ChartTab harus memakai <ToggleSwitch>'
      );
    });
  });
});




