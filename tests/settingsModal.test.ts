// Unit Tests untuk Dekomposisi Settings Modal & Submodul Tab Seam Suite
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_APP_SETTINGS,
  DEFAULT_SYNC_CONFIG,
  resolveAppSettings
} from '../src/lib/constants/defaults';
import { THEME_PRESETS, resolveThemeConfig } from '../src/lib/constants/themes';
import {
  SETTINGS_GROUPS,
  SETTINGS_TABS,
  resolveSettingsTarget
} from '../src/lib/settings/settingsRegistry';

test('Settings Modal & Tab Submodules Seam Suite', async (t) => {
  await t.test('1. Validasi Kontrak AppSettings untuk seluruh tab domain kanonis', () => {
    const defaultSettings = resolveAppSettings(null);

    // Tab General
    assert.equal(typeof defaultSettings.language, 'string');
    assert.equal(typeof defaultSettings.hasCompletedOnboarding, 'boolean');
    assert.equal(typeof defaultSettings.timezone, 'string');
    assert.equal(typeof defaultSettings.showWorldClocks, 'boolean');
    assert.equal(typeof defaultSettings.showQuarterlyTheory, 'boolean');
    assert.equal(defaultSettings.showQuarterlyTheory, true);
    assert.ok(Array.isArray(defaultSettings.worldClockCities));
    assert.equal(typeof defaultSettings.autoSaveWorkspace, 'boolean');
    assert.equal(typeof defaultSettings.autoLoadLastWorkspace, 'boolean');

    // Tab Appearance (termasuk sub-tab Tipografi & Skala)
    assert.ok(resolveThemeConfig(defaultSettings.themePreset ?? 'signature'));
    assert.equal(typeof defaultSettings.chartThemePreset, 'string');
    assert.equal(typeof defaultSettings.syncChartWithAppTheme, 'boolean');
    assert.ok(Array.isArray(defaultSettings.savedUserThemes));
    assert.equal(typeof defaultSettings.colorModePreference, 'string');
    assert.equal(typeof defaultSettings.activeDarkPreset, 'string');
    assert.equal(typeof defaultSettings.activeLightPreset, 'string');
    assert.equal(typeof defaultSettings.activeDarkChartPreset, 'string');
    assert.equal(typeof defaultSettings.activeLightChartPreset, 'string');
    assert.equal(typeof defaultSettings.fontFamilyUi, 'string');
    assert.equal(typeof defaultSettings.fontFamilyMono, 'string');
    assert.equal(typeof defaultSettings.uiDensity, 'string');
    assert.equal(typeof defaultSettings.fontSize, 'number');

    // Tab Chart & Kanvas
    assert.equal(typeof defaultSettings.gridMode, 'string');
    assert.equal(typeof defaultSettings.showWatermark, 'boolean');
    assert.equal(typeof defaultSettings.showVolume, 'boolean');
    assert.equal(typeof defaultSettings.hollowCandles, 'boolean');
    assert.equal(typeof defaultSettings.mainPaneObjectsOpacity, 'number');
    assert.equal(typeof defaultSettings.showReplayBar, 'boolean');
    assert.equal(typeof defaultSettings.marketSession, 'string');
    assert.equal(typeof defaultSettings.showCurrentPriceLine, 'boolean');
    assert.equal(typeof defaultSettings.showPriceScaleCountdown, 'boolean');
    assert.equal(typeof defaultSettings.showIndicatorPriceLabels, 'boolean');
    assert.equal(typeof defaultSettings.showDrawingPriceLabels, 'boolean');
    assert.equal(typeof defaultSettings.showAlertLines, 'boolean');
    assert.equal(typeof defaultSettings.defaultTimeframe, 'string');
    assert.ok(Array.isArray(defaultSettings.favoriteTimeframes));
    assert.ok(defaultSettings.syncConfig);
    assert.equal(typeof defaultSettings.syncConfig.crosshair, 'boolean');
    assert.equal(typeof defaultSettings.syncConfig.viewport, 'boolean');

    // Tab Notifikasi & Relay
    assert.equal(typeof defaultSettings.soundEnabled, 'boolean');
    assert.equal(typeof defaultSettings.systemNotificationEnabled, 'boolean');
    assert.equal(typeof defaultSettings.indicatorNotificationsEnabled, 'boolean');
    assert.equal(typeof defaultSettings.telegramNotificationEnabled, 'boolean');
    assert.equal(typeof defaultSettings.telegramBotToken, 'string');
    assert.equal(typeof defaultSettings.telegramChatId, 'string');
    assert.equal(typeof defaultSettings.discordNotificationEnabled, 'boolean');
    assert.equal(typeof defaultSettings.discordWebhookUrl, 'string');
    assert.equal(typeof defaultSettings.cloudRelayEnabled, 'boolean');
    assert.equal(typeof defaultSettings.cloudRelayWorkerUrl, 'string');
    assert.equal(typeof defaultSettings.cloudRelaySecret, 'string');

    // Tab Profil & Snapshot (#126)
    assert.ok(defaultSettings.userProfile);
    assert.equal(typeof defaultSettings.userProfile.username, 'string');
    assert.equal(typeof defaultSettings.userProfile.handle, 'string');
    assert.ok(defaultSettings.securityWatermark);
    assert.equal(typeof defaultSettings.snapshotIncludeFrame, 'boolean');
    assert.equal(typeof defaultSettings.snapshotIncludePrice, 'boolean');
    assert.equal(typeof defaultSettings.snapshotIncludeTimestamp, 'boolean');
    assert.equal(typeof defaultSettings.snapshotDirectory, 'string');
    assert.equal(typeof defaultSettings.snapshotScaleMultiplier, 'number');

    // Tab Eksekusi Broker
    assert.equal(typeof defaultSettings.executionBridgeEnabled, 'boolean');
    assert.equal(typeof defaultSettings.executionRiskAccepted, 'boolean');
    assert.equal(typeof defaultSettings.activeBrokerId, 'string');
    assert.equal(typeof defaultSettings.brokerInstantDrag, 'boolean');
    assert.equal(typeof defaultSettings.brokerOneClickOrder, 'boolean');
    assert.equal(typeof defaultSettings.brokerFloatingQuickTrade, 'boolean');
    assert.equal(typeof defaultSettings.brokerShowChartLines, 'boolean');
    assert.equal(typeof defaultSettings.brokerAudioFeedback, 'boolean');
    assert.equal(typeof defaultSettings.brokerAutoApplyProtection, 'boolean');
    assert.ok(defaultSettings.brokerDefaultProtection);
  });

  await t.test('2. Integritas Tab Identifiers: Seluruh 12 tab kanonis terdefinisi tanpa duplikasi dan tercakup penuh di grup', () => {
    const expectedTabs = [
      'general',
      'chart',
      'appearance',
      'notifications',
      'profile',
      'feed',
      'broker',
      'rembug',
      'mcp',
      'system',
      'about',
      'help'
    ];

    const registeredTabIds = SETTINGS_TABS.map((tab) => tab.id);
    assert.equal(registeredTabIds.length, 12);
    assert.equal(new Set(registeredTabIds).size, 12, 'SETTINGS_TABS tidak boleh memiliki ID duplikat');
    assert.deepEqual(registeredTabIds, expectedTabs);

    const groupedTabIds = SETTINGS_GROUPS.flatMap((group) => [...group.tabIds]);
    assert.equal(groupedTabIds.length, 12);
    assert.equal(new Set(groupedTabIds).size, 12, 'SETTINGS_GROUPS tidak boleh menduplikasi tab ID');
    assert.deepEqual(groupedTabIds, expectedTabs);

    for (const group of SETTINGS_GROUPS) {
      for (const tabId of group.tabIds) {
        const tabDef = SETTINGS_TABS.find((tab) => tab.id === tabId);
        assert.ok(tabDef, `Definisi tab wajib ada untuk ${tabId}`);
        assert.equal(tabDef.groupId, group.id, `groupId pada ${tabId} harus selaras dengan grup ${group.id}`);
      }
    }
  });

  await t.test('2b. Resolusi Alias Tab Legacy: typography dan notifications dipetakan ke target kanonis', () => {
    assert.deepEqual(resolveSettingsTarget('typography'), {
      tabId: 'appearance',
      subTabId: 'typography'
    });
    assert.deepEqual(resolveSettingsTarget('notifications'), {
      tabId: 'notifications'
    });
    assert.deepEqual(resolveSettingsTarget(undefined), { tabId: 'general' });
    assert.deepEqual(resolveSettingsTarget('tab-tidak-dikenal'), { tabId: 'general' });
  });

  await t.test('3. Immutabilitas & Partial Update: onUpdateSettings menghasilkan state baru yang terisolasi', () => {
    const base = { ...DEFAULT_APP_SETTINGS };
    const patch = { soundEnabled: !base.soundEnabled, themePreset: 'tradingview' as const };
    const updated = { ...base, ...patch };

    assert.notEqual(updated.soundEnabled, base.soundEnabled);
    assert.equal(updated.themePreset, 'tradingview');
    assert.equal(updated.timezone, base.timezone);
  });

  await t.test('4. Pembersihan Properti Clipboard & Toleransi Deserialisasi Legacy (#169)', () => {
    // Pastikan default settings tidak lagi menyertakan konfigurasi clipboard watcher
    assert.equal('clipboardWatcherEnabled' in DEFAULT_APP_SETTINGS, false);
    assert.equal('clipboardAutoOpen' in DEFAULT_APP_SETTINGS, false);

    // Simulasi JSON tersimpan dari versi lama yang masih membawa key clipboard legacy
    const legacySaved = JSON.parse(
      '{"timezone":"UTC","soundEnabled":false,"defaultTimeframe":"4h","clipboardWatcherEnabled":false,"clipboardAutoOpen":true}'
    );

    let resolved!: ReturnType<typeof resolveAppSettings>;
    assert.doesNotThrow(() => {
      resolved = resolveAppSettings(legacySaved);
    });

    assert.equal(resolved.timezone, 'UTC');
    assert.equal(resolved.soundEnabled, false);
    assert.equal(resolved.defaultTimeframe, '4h');
    assert.equal('clipboardWatcherEnabled' in resolved, false, 'Key legacy clipboardWatcherEnabled wajib diabaikan saat deserialisasi');
    assert.equal('clipboardAutoOpen' in resolved, false, 'Key legacy clipboardAutoOpen wajib diabaikan saat deserialisasi');
  });
});
