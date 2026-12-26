import type {
  AppSettings,
  BrokerDefaultProtectionPreset,
  MultiChartSyncConfig,
  UserProfileConfig,
  CustomChartBackgroundConfig,
  SecurityWatermarkConfig,
} from '../types/market';
import { DEFAULT_WORLD_CLOCK_CITIES } from '../services/worldClockService';
import { clampMainPaneOpacity } from '../services/mainPaneOpacityAdapter';

/**
 * Konfigurasi bawaan sinkronisasi multi-chart Trawangan
 */
export const DEFAULT_SYNC_CONFIG: MultiChartSyncConfig = {
  crosshair: true,
  viewport: true,
  symbol: false,
  drawings: true,
  indicators: true,
  style: false,
};

/**
 * Nilai bawaan Pre-Setup Proteksi Native EA MT5 (Auto-BEP + Trailing Mode R)
 */
export const DEFAULT_BROKER_PROTECTION_PRESET: BrokerDefaultProtectionPreset = {
  bepEnabled: true,
  bepMode: 'r',
  bepTriggerR: 1.0,
  bepOffsetPts: 2,
  trailEnabled: false,
  trailDistMode: 'r',
  trailDistR: 0.5,
  trailDistPts: 300,
  trailStepPts: 50,
  trailActMode: 'r',
  trailActR: 1.5,
  trailActPts: 0,
  partialEnabled: false,
  partialMode: 'r',
  partialR: 1.0,
  partialPct: 50,
  bepAfterPartial: true,
};

export function resolveBrokerDefaultProtection(
  raw?: Partial<BrokerDefaultProtectionPreset> | null
): BrokerDefaultProtectionPreset {
  if (!raw) return { ...DEFAULT_BROKER_PROTECTION_PRESET };
  const numOr = (val: unknown, fallback: number, min = 0) =>
    typeof val === 'number' && Number.isFinite(val) && val >= min ? val : fallback;
  return {
    bepEnabled: typeof raw.bepEnabled === 'boolean' ? raw.bepEnabled : DEFAULT_BROKER_PROTECTION_PRESET.bepEnabled,
    bepMode: raw.bepMode === 'price' ? 'price' : 'r',
    bepTriggerR: numOr(raw.bepTriggerR, DEFAULT_BROKER_PROTECTION_PRESET.bepTriggerR, 0.1),
    bepOffsetPts: numOr(raw.bepOffsetPts, DEFAULT_BROKER_PROTECTION_PRESET.bepOffsetPts, 0),
    trailEnabled: typeof raw.trailEnabled === 'boolean' ? raw.trailEnabled : DEFAULT_BROKER_PROTECTION_PRESET.trailEnabled,
    trailDistMode: raw.trailDistMode === 'pts' ? 'pts' : 'r',
    trailDistR: numOr(raw.trailDistR, DEFAULT_BROKER_PROTECTION_PRESET.trailDistR, 0.1),
    trailDistPts: numOr(raw.trailDistPts, DEFAULT_BROKER_PROTECTION_PRESET.trailDistPts, 1),
    trailStepPts: numOr(raw.trailStepPts, DEFAULT_BROKER_PROTECTION_PRESET.trailStepPts, 1),
    trailActMode: raw.trailActMode === 'pts' ? 'pts' : 'r',
    trailActR: numOr(raw.trailActR, DEFAULT_BROKER_PROTECTION_PRESET.trailActR, 0),
    trailActPts: numOr(raw.trailActPts, DEFAULT_BROKER_PROTECTION_PRESET.trailActPts, 0),
    partialEnabled: typeof raw.partialEnabled === 'boolean' ? raw.partialEnabled : DEFAULT_BROKER_PROTECTION_PRESET.partialEnabled,
    partialMode: raw.partialMode === 'price' ? 'price' : 'r',
    partialR: numOr(raw.partialR, DEFAULT_BROKER_PROTECTION_PRESET.partialR ?? 1.0, 0.1),
    partialPct: numOr(raw.partialPct, DEFAULT_BROKER_PROTECTION_PRESET.partialPct, 5),
    bepAfterPartial:
      typeof raw.bepAfterPartial === 'boolean'
        ? raw.bepAfterPartial
        : DEFAULT_BROKER_PROTECTION_PRESET.bepAfterPartial,
  };
}

/**
 * Pengaturan bawaan aplikasi Trawangan
 */
export const DEFAULT_APP_SETTINGS: AppSettings = {
  language: 'jv',
  hasCompletedOnboarding: false,
  executionBridgeEnabled: false,
  executionRiskAccepted: false,
  activeBrokerId: 'binance',
  brokerInstantDrag: false,
  brokerOneClickOrder: false,
  brokerFloatingQuickTrade: false,
  brokerShowChartLines: true,
  brokerAudioFeedback: true,
  brokerAutoApplyProtection: false,
  brokerDefaultProtection: { ...DEFAULT_BROKER_PROTECTION_PRESET },
  timezone: 'Asia/Jakarta',
  soundEnabled: true,
  systemNotificationEnabled: true,
  indicatorNotificationsEnabled: true,
  telegramNotificationEnabled: false,
  telegramBotToken: '',
  telegramChatId: '',
  discordNotificationEnabled: false,
  discordWebhookUrl: '',
  bitunixWebhookEnabled: false,
  bitunixWebhookUrl: '',
  bitunixWebhookTemplate: '',
  cloudRelayEnabled: false,
  cloudRelayWorkerUrl: '',
  cloudRelaySecret: '',
  showWatermark: true,
  showGrid: true,
  gridMode: 'normal',
  showReplayBar: false,
  showCurrentPriceLine: true,
  showPriceScaleCountdown: false,
  showVolume: true,
  showIndicatorPriceLabels: true,
  showDrawingPriceLabels: true,
  hollowCandles: false,
  mainPaneObjectsOpacity: 1,
  showAlertLines: true,
  theme: 'signature',
  themePreset: 'signature',
  chartThemePreset: 'signature',
  syncChartWithAppTheme: true,
  savedUserThemes: [],
  colorModePreference: 'system',
  activeDarkPreset: 'signature',
  activeLightPreset: 'red_folder',
  activeDarkChartPreset: 'signature',
  activeLightChartPreset: 'red_folder',
  fontFamilyUi: 'Plus Jakarta Sans',
  fontFamilyMono: 'JetBrains Mono',
  uiDensity: 'regular',
  fontSize: 12,
  defaultTimeframe: '15m',
  favoriteTimeframes: ['1m', '5m', '15m', '1h', '4h', '1D'],
  customTimeframes: [],
  autoSaveWorkspace: true,
  autoLoadLastWorkspace: true,
  showWorldClocks: true,
  worldClockCities: [...DEFAULT_WORLD_CLOCK_CITIES],
  marketSession: 'regular',
  // Snapshot Preferences (#95, #125 Multi-Scale & Save Directory Setting)
  snapshotIncludeFrame: true,
  snapshotIncludePrice: true,
  snapshotIncludeTimestamp: true,
  snapshotScope: 'active',
  snapshotDirectory: '',
  snapshotScaleMultiplier: 2,
  snapshotThesisLayout: 'side-panel',
  snapshotOrientation: 'desktop',
  snapshotMobileAspect: 'adaptive',
  snapshotMobileCropMode: 'auto-plan',
  snapshotMobileShowThesis: true,
  // Trader Profile & Attribution Settings (#126)
  userProfile: {
    username: '',
    handle: '',
    avatarDataUrl: undefined,
  },
  // Kustomisasi latar belakang grafik (solid & vertikal gradient) (#128)
  customChartBackground: {
    mode: 'theme',
    solidColor: '#0F0F0F',
    gradientTop: '#0F0F0F',
    gradientBottom: '#181A20',
  },
  // Security Watermark Anti-Theft Settings (#127)
  securityWatermark: {
    enabled: false,
    text: '',
    opacity: 0.10,
    showOnLiveCanvas: false,
  },
  syncConfig: { ...DEFAULT_SYNC_CONFIG },
};

/**
 * Menyelesaikan dan menormalkan AppSettings dengan nilai default yang aman
 * jika data dari penyimpanan lokal parsial atau belum lengkap.
 */
export function resolveAppSettings(saved?: Partial<AppSettings> | null): AppSettings {
  if (!saved) {
    return {
      ...DEFAULT_APP_SETTINGS,
      brokerDefaultProtection: { ...DEFAULT_BROKER_PROTECTION_PRESET },
      syncConfig: { ...DEFAULT_SYNC_CONFIG },
    };
  }

  const mergedSyncConfig: MultiChartSyncConfig = {
    ...DEFAULT_SYNC_CONFIG,
    ...(saved.syncConfig || {}),
  };

  const rawProfile = saved.userProfile;
  const userProfile: UserProfileConfig = {
    username: typeof rawProfile?.username === 'string' ? rawProfile.username : (DEFAULT_APP_SETTINGS.userProfile?.username ?? ''),
    handle: typeof rawProfile?.handle === 'string' ? rawProfile.handle : (DEFAULT_APP_SETTINGS.userProfile?.handle ?? ''),
    avatarDataUrl: typeof rawProfile?.avatarDataUrl === 'string' ? rawProfile.avatarDataUrl : (DEFAULT_APP_SETTINGS.userProfile?.avatarDataUrl ?? undefined),
    ...(typeof rawProfile?.bio === 'string' ? { bio: rawProfile.bio } : {}),
  };

  const rawWatermark = saved.securityWatermark;
  let watermarkOpacity = typeof rawWatermark?.opacity === 'number' && !Number.isNaN(rawWatermark.opacity)
    ? rawWatermark.opacity
    : (DEFAULT_APP_SETTINGS.securityWatermark?.opacity ?? 0.10);
  if (watermarkOpacity < 0.05) watermarkOpacity = 0.05;
  if (watermarkOpacity > 0.30) watermarkOpacity = 0.30;

  const securityWatermark: SecurityWatermarkConfig = {
    enabled: typeof rawWatermark?.enabled === 'boolean'
      ? rawWatermark.enabled
      : (DEFAULT_APP_SETTINGS.securityWatermark?.enabled ?? false),
    text: typeof rawWatermark?.text === 'string'
      ? rawWatermark.text
      : (DEFAULT_APP_SETTINGS.securityWatermark?.text ?? ''),
    opacity: watermarkOpacity,
    showOnLiveCanvas: typeof rawWatermark?.showOnLiveCanvas === 'boolean'
      ? rawWatermark.showOnLiveCanvas
      : (DEFAULT_APP_SETTINGS.securityWatermark?.showOnLiveCanvas ?? false),
  };

  // Buang key legacy fitur yang telah dihapus agar tidak ikut tersebar ulang ke objek AppSettings
  const {
    clipboardWatcherEnabled: _legacyClipboardWatcher,
    clipboardAutoOpen: _legacyClipboardAutoOpen,
    ...sanitizedSaved
  } = saved as Partial<AppSettings> & Record<string, unknown>;

  return {
    ...DEFAULT_APP_SETTINGS,
    ...sanitizedSaved,
    language:
      saved.language === 'jv' || saved.language === 'id' || saved.language === 'en'
        ? saved.language
        : 'jv',
    hasCompletedOnboarding:
      typeof saved.hasCompletedOnboarding === 'boolean'
        ? saved.hasCompletedOnboarding
        : false,
    executionBridgeEnabled:
      typeof saved.executionBridgeEnabled === 'boolean'
        ? saved.executionBridgeEnabled
        : false,
    executionRiskAccepted:
      typeof saved.executionRiskAccepted === 'boolean'
        ? saved.executionRiskAccepted
        : false,
    activeBrokerId:
      saved.activeBrokerId === 'binance' ||
      saved.activeBrokerId === 'bitunix' ||
      saved.activeBrokerId === 'mt5'
        ? saved.activeBrokerId
        : 'binance',
    brokerInstantDrag:
      typeof saved.brokerInstantDrag === 'boolean' ? saved.brokerInstantDrag : false,
    brokerOneClickOrder:
      typeof saved.brokerOneClickOrder === 'boolean' ? saved.brokerOneClickOrder : false,
    brokerFloatingQuickTrade:
      typeof saved.brokerFloatingQuickTrade === 'boolean' ? saved.brokerFloatingQuickTrade : false,
    brokerShowChartLines:
      typeof saved.brokerShowChartLines === 'boolean' ? saved.brokerShowChartLines : true,
    brokerAudioFeedback:
      typeof saved.brokerAudioFeedback === 'boolean' ? saved.brokerAudioFeedback : true,
    brokerAutoApplyProtection:
      typeof saved.brokerAutoApplyProtection === 'boolean' ? saved.brokerAutoApplyProtection : false,
    brokerDefaultProtection: resolveBrokerDefaultProtection(saved.brokerDefaultProtection),
    gridMode:
      saved.gridMode === 'normal' || saved.gridMode === 'dimmed' || saved.gridMode === 'hidden'
        ? saved.gridMode
        : (saved.showGrid === false ? 'hidden' : 'normal'),
    showGrid: saved.gridMode ? saved.gridMode !== 'hidden' : (saved.showGrid ?? true),
    showCurrentPriceLine: saved.showCurrentPriceLine ?? DEFAULT_APP_SETTINGS.showCurrentPriceLine ?? true,
    showPriceScaleCountdown: saved.showPriceScaleCountdown ?? DEFAULT_APP_SETTINGS.showPriceScaleCountdown ?? false,
    showVolume: saved.showVolume ?? DEFAULT_APP_SETTINGS.showVolume ?? true,
    showIndicatorPriceLabels: saved.showIndicatorPriceLabels ?? DEFAULT_APP_SETTINGS.showIndicatorPriceLabels ?? true,
    showDrawingPriceLabels: saved.showDrawingPriceLabels ?? DEFAULT_APP_SETTINGS.showDrawingPriceLabels ?? true,
    hollowCandles:
      typeof saved.hollowCandles === 'boolean'
        ? saved.hollowCandles
        : (DEFAULT_APP_SETTINGS.hollowCandles ?? false),
    mainPaneObjectsOpacity: clampMainPaneOpacity(saved.mainPaneObjectsOpacity),
    showAlertLines:
      typeof saved.showAlertLines === 'boolean'
        ? saved.showAlertLines
        : (DEFAULT_APP_SETTINGS.showAlertLines ?? true),
    colorModePreference:
      saved.colorModePreference === 'dark' ||
      saved.colorModePreference === 'light' ||
      saved.colorModePreference === 'system'
        ? saved.colorModePreference
        : (DEFAULT_APP_SETTINGS.colorModePreference ?? 'system'),
    syncChartWithAppTheme:
      typeof saved.syncChartWithAppTheme === 'boolean'
        ? saved.syncChartWithAppTheme
        : (DEFAULT_APP_SETTINGS.syncChartWithAppTheme ?? true),
    chartThemePreset:
      typeof saved.chartThemePreset === 'string' && saved.chartThemePreset
        ? saved.chartThemePreset
        : (typeof saved.themePreset === 'string' && saved.themePreset
            ? saved.themePreset
            : (DEFAULT_APP_SETTINGS.chartThemePreset ?? 'signature')),
    savedUserThemes: Array.isArray(saved.savedUserThemes)
      ? saved.savedUserThemes.filter((t) => t && typeof t.id === 'string' && typeof t.name === 'string' && t.palette)
      : (DEFAULT_APP_SETTINGS.savedUserThemes ?? []),
    activeDarkPreset:
      typeof saved.activeDarkPreset === 'string' && saved.activeDarkPreset
        ? saved.activeDarkPreset
        : (DEFAULT_APP_SETTINGS.activeDarkPreset ?? 'signature'),
    activeLightPreset:
      typeof saved.activeLightPreset === 'string' && saved.activeLightPreset
        ? saved.activeLightPreset
        : (DEFAULT_APP_SETTINGS.activeLightPreset ?? 'red_folder'),
    activeDarkChartPreset:
      typeof saved.activeDarkChartPreset === 'string' && saved.activeDarkChartPreset
        ? saved.activeDarkChartPreset
        : (typeof saved.chartThemePreset === 'string' && saved.chartThemePreset && saved.chartThemePreset !== 'red_folder'
            ? saved.chartThemePreset
            : (DEFAULT_APP_SETTINGS.activeDarkChartPreset ?? 'signature')),
    activeLightChartPreset:
      typeof saved.activeLightChartPreset === 'string' && saved.activeLightChartPreset
        ? saved.activeLightChartPreset
        : (DEFAULT_APP_SETTINGS.activeLightChartPreset ?? 'red_folder'),
    autoSaveWorkspace: saved.autoSaveWorkspace ?? DEFAULT_APP_SETTINGS.autoSaveWorkspace ?? true,
    autoLoadLastWorkspace: saved.autoLoadLastWorkspace ?? DEFAULT_APP_SETTINGS.autoLoadLastWorkspace ?? true,
    showWorldClocks: saved.showWorldClocks ?? DEFAULT_APP_SETTINGS.showWorldClocks ?? true,
    marketSession:
      saved.marketSession === 'regular' || saved.marketSession === 'extended'
        ? saved.marketSession
        : (DEFAULT_APP_SETTINGS.marketSession ?? 'regular'),
    worldClockCities: saved.worldClockCities ?? DEFAULT_APP_SETTINGS.worldClockCities ?? [
      ...DEFAULT_WORLD_CLOCK_CITIES,
    ],
    defaultTimeframe: saved.defaultTimeframe ?? DEFAULT_APP_SETTINGS.defaultTimeframe ?? '15m',
    indicatorNotificationsEnabled:
      typeof saved.indicatorNotificationsEnabled === 'boolean'
        ? saved.indicatorNotificationsEnabled
        : (DEFAULT_APP_SETTINGS.indicatorNotificationsEnabled ?? true),
    telegramNotificationEnabled:
      typeof saved.telegramNotificationEnabled === 'boolean'
        ? saved.telegramNotificationEnabled
        : (DEFAULT_APP_SETTINGS.telegramNotificationEnabled ?? false),
    telegramBotToken:
      typeof saved.telegramBotToken === 'string'
        ? saved.telegramBotToken
        : (DEFAULT_APP_SETTINGS.telegramBotToken ?? ''),
    telegramChatId:
      typeof saved.telegramChatId === 'string'
        ? saved.telegramChatId
        : (DEFAULT_APP_SETTINGS.telegramChatId ?? ''),
    discordNotificationEnabled:
      typeof saved.discordNotificationEnabled === 'boolean'
        ? saved.discordNotificationEnabled
        : (DEFAULT_APP_SETTINGS.discordNotificationEnabled ?? false),
    discordWebhookUrl:
      typeof saved.discordWebhookUrl === 'string'
        ? saved.discordWebhookUrl
        : (DEFAULT_APP_SETTINGS.discordWebhookUrl ?? ''),
    bitunixWebhookEnabled:
      typeof saved.bitunixWebhookEnabled === 'boolean'
        ? saved.bitunixWebhookEnabled
        : (DEFAULT_APP_SETTINGS.bitunixWebhookEnabled ?? false),
    bitunixWebhookUrl:
      typeof saved.bitunixWebhookUrl === 'string'
        ? saved.bitunixWebhookUrl
        : (DEFAULT_APP_SETTINGS.bitunixWebhookUrl ?? ''),
    bitunixWebhookTemplate:
      typeof saved.bitunixWebhookTemplate === 'string'
        ? saved.bitunixWebhookTemplate
        : (DEFAULT_APP_SETTINGS.bitunixWebhookTemplate ?? ''),
    cloudRelayEnabled:
      typeof saved.cloudRelayEnabled === 'boolean'
        ? saved.cloudRelayEnabled
        : (DEFAULT_APP_SETTINGS.cloudRelayEnabled ?? false),
    cloudRelayWorkerUrl:
      typeof saved.cloudRelayWorkerUrl === 'string'
        ? saved.cloudRelayWorkerUrl
        : (DEFAULT_APP_SETTINGS.cloudRelayWorkerUrl ?? ''),
    cloudRelaySecret:
      typeof saved.cloudRelaySecret === 'string'
        ? saved.cloudRelaySecret
        : (DEFAULT_APP_SETTINGS.cloudRelaySecret ?? ''),
    snapshotIncludeFrame: saved.snapshotIncludeFrame ?? DEFAULT_APP_SETTINGS.snapshotIncludeFrame ?? true,
    snapshotIncludePrice: saved.snapshotIncludePrice ?? DEFAULT_APP_SETTINGS.snapshotIncludePrice ?? true,
    snapshotIncludeTimestamp: saved.snapshotIncludeTimestamp ?? DEFAULT_APP_SETTINGS.snapshotIncludeTimestamp ?? true,
    snapshotScope:
      saved.snapshotScope === 'all' || saved.snapshotScope === 'active'
        ? saved.snapshotScope
        : (DEFAULT_APP_SETTINGS.snapshotScope ?? 'active'),
    snapshotDirectory: saved.snapshotDirectory ?? DEFAULT_APP_SETTINGS.snapshotDirectory ?? '',
    snapshotScaleMultiplier:
      saved.snapshotScaleMultiplier === 1 ||
      saved.snapshotScaleMultiplier === 2 ||
      saved.snapshotScaleMultiplier === 4 ||
      saved.snapshotScaleMultiplier === 6
        ? saved.snapshotScaleMultiplier
        : (DEFAULT_APP_SETTINGS.snapshotScaleMultiplier ?? 2),
    snapshotThesisLayout:
      saved.snapshotThesisLayout === 'side-panel' ||
      saved.snapshotThesisLayout === 'overlay' ||
      saved.snapshotThesisLayout === 'hidden'
        ? saved.snapshotThesisLayout
        : (DEFAULT_APP_SETTINGS.snapshotThesisLayout ?? 'side-panel'),
    snapshotOrientation:
      saved.snapshotOrientation === 'desktop' || saved.snapshotOrientation === 'mobile'
        ? saved.snapshotOrientation
        : (DEFAULT_APP_SETTINGS.snapshotOrientation ?? 'desktop'),
    snapshotMobileAspect:
      saved.snapshotMobileAspect === 'adaptive' || saved.snapshotMobileAspect === 'story-9-16'
        ? saved.snapshotMobileAspect
        : (DEFAULT_APP_SETTINGS.snapshotMobileAspect ?? 'adaptive'),
    snapshotMobileCropMode:
      saved.snapshotMobileCropMode === 'auto-plan' || saved.snapshotMobileCropMode === 'full-chart'
        ? saved.snapshotMobileCropMode
        : (DEFAULT_APP_SETTINGS.snapshotMobileCropMode ?? 'auto-plan'),
    snapshotMobileShowThesis:
      typeof saved.snapshotMobileShowThesis === 'boolean'
        ? saved.snapshotMobileShowThesis
        : (DEFAULT_APP_SETTINGS.snapshotMobileShowThesis ?? true),
    userProfile,
    customChartBackground: {
      mode:
        saved.customChartBackground?.mode === 'solid' ||
        saved.customChartBackground?.mode === 'gradient' ||
        saved.customChartBackground?.mode === 'theme'
          ? saved.customChartBackground.mode
          : 'theme',
      solidColor:
        saved.customChartBackground?.solidColor ||
        DEFAULT_APP_SETTINGS.customChartBackground?.solidColor ||
        '#0F0F0F',
      gradientTop:
        saved.customChartBackground?.gradientTop ||
        DEFAULT_APP_SETTINGS.customChartBackground?.gradientTop ||
        '#0F0F0F',
      gradientBottom:
        saved.customChartBackground?.gradientBottom ||
        DEFAULT_APP_SETTINGS.customChartBackground?.gradientBottom ||
        '#181A20',
    },
    securityWatermark,
    syncConfig: mergedSyncConfig,
  };
}

export interface LayoutTimeframePolicyParams {
  activeCell: any;
  cells: any[];
  defaultTimeframe?: string;
  syncTimeframe?: boolean;
}

/**
 * Menerapkan kebijakan timeframe saat layout multi-chart diperluas atau berganti:
 * - Cell aktif mempertahankan timeframe analisis saat ini.
 * - Cell tambahan/baru diinisialisasi dengan defaultTimeframe dari pengaturan.
 * - Jika syncTimeframe aktif, seluruh cell diselaraskan ke timeframe cell aktif.
 */
export function applyLayoutTimeframePolicy(params: LayoutTimeframePolicyParams): void {
  const { activeCell, cells, defaultTimeframe = '15m', syncTimeframe = false } = params;
  if (!cells || cells.length === 0) return;

  const activeTf = activeCell?.timeframe;

  for (const cell of cells) {
    if (cell === activeCell) {
      continue;
    }
    if (syncTimeframe && activeTf) {
      if (typeof cell.setTimeframe === 'function' && cell.timeframe !== activeTf) {
        cell.setTimeframe(activeTf);
      }
    } else if (defaultTimeframe) {
      if (typeof cell.setTimeframe === 'function' && cell.timeframe !== defaultTimeframe) {
        cell.setTimeframe(defaultTimeframe);
      }
    }
  }
}

