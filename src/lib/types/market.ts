// Tipe Data Pasar & Konfigurasi Chart Trawangan

export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface TickerInfo {
  symbol: string;
  name: string;
  price: number;
  change24h: number;
  high24h: number;
  low24h: number;
  volume24h: number;
}

export interface ProviderConfig {
  id: string;
  name: string;
  rest_url: string;
  ws_url: string;
  is_active: boolean;
}

export type StandardTimeframe =
  | '1s'
  | '5s'
  | '15s'
  | '30s'
  | '1m'
  | '3m'
  | '5m'
  | '15m'
  | '30m'
  | '45m'
  | '1h'
  | '2h'
  | '4h'
  | '6h'
  | '12h'
  | '1D'
  | '1W'
  | '1M';

export type Timeframe = StandardTimeframe | (string & {});

export interface SymbolOption {
  symbol: string;
  baseAsset: string;
  quoteAsset: string;
  name: string;
}

export interface PineScriptRecord {
  id: string;
  title: string;
  code: string;
  is_overlay: boolean;
  created_at: number;
  updated_at: number;
}

export interface ActiveIndicatorInfo {
  id: string;
  title: string;
  source?: string;
  language?: 'pine' | 'native';
  nativeType?: string;
  placement?: 'overlay' | 'own-pane';
  visible: boolean;
  inputs?: Record<string, any>;
  props?: Record<string, any>;
}

export type DrawingToolType =
  // Kontrol kursor, navigasi & ukur
  | 'cursor'
  | 'handpull'
  | 'gesture'
  | 'eraser'
  | 'measure'
  // Garis (Lines)
  | 'trendline'
  | 'hline'
  | 'ray'
  | 'extendedline'
  | 'vline'
  | 'hray'
  | 'crossline'
  | 'infoline'
  | 'trendangle'
  // Saluran & Pitchforks (Channels & Pitchforks)
  | 'parallelchannel'
  | 'disjointchannel'
  | 'flattopbottom'
  | 'regressionchannel'
  | 'pitchfork'
  | 'schiffpitchfork'
  | 'modifiedschiffpitchfork'
  | 'insidepitchfork'
  // Fibonacci & Gann
  | 'fibretracement'
  | 'fibextension'
  | 'fibextensiontrend'
  | 'fibfan'
  | 'fibtimezones'
  | 'fibchannel'
  | 'fibspeedfan'
  | 'trendfibtime'
  | 'fibcircles'
  | 'fibarcs'
  | 'fibwedge'
  | 'fibspiral'
  | 'gannfan'
  | 'gannbox'
  | 'gannsquare'
  // Geometri & Matematika Gelombang
  | 'dedekind'
  | 'sonic'
  | 'supersonic'
  | 'goldensonic'
  | 'goldensupersonic'
  // Pola Harmonik & Elliott Wave
  | 'xabcd'
  | 'abcd'
  | 'elliottimpulse'
  | 'elliottcorrection'
  | 'headshoulders'
  | 'gartley'
  | 'bat'
  | 'butterfly'
  | 'crab'
  | 'shark'
  | 'cypher'
  // Proyeksi, Volume & Pengukuran
  | 'position'
  | 'datepricerange'
  | 'magnifier'
  | 'anchoredvwap'
  | 'fixedrangevp'
  // Bentuk, Kuas & Panah (Shapes, Brushes & Arrows)
  | 'freehand'
  | 'highlighter'
  | 'polyline'
  | 'path'
  | 'box'
  | 'rotatedrect'
  | 'circle'
  | 'ellipse'
  | 'triangle'
  | 'arc'
  | 'curve'
  | 'arrow'
  | 'arrowmarkup'
  | 'arrowmarkdown'
  // Teks & Anotasi (Text & Annotations)
  | 'text'
  | 'callout'
  | 'note'
  | 'pricenote'
  | 'comment'
  | 'pricelabel'
  | 'signpost'
  | 'flagmark'
  | 'iconstamp';

export type SnapMode = 'off' | 'weak' | 'strong';

export interface WatchlistItem {
  symbol: string;
  price: number;
  change24h: number;
  high24h: number;
  low24h: number;
  volume24h: number;
}

export interface MultiChartSyncConfig {
  crosshair: boolean;
  viewport: boolean;
  symbol: boolean;
  drawings: boolean;
  indicators?: boolean;
  timeframe?: boolean;
  style?: boolean;
}

/**
 * Tipe gaya tampilan harga (chart type) institusional yang didukung oleh engine WebGL2 Vela
 */
export type PriceStyle = 'candles' | 'heikinashi' | 'bars' | 'line' | 'area' | 'baseline';

export const VALID_PRICE_STYLES: readonly PriceStyle[] = [
  'candles',
  'heikinashi',
  'bars',
  'line',
  'area',
  'baseline'
] as const;

export function isValidPriceStyle(val: unknown): val is PriceStyle {
  return typeof val === 'string' && (VALID_PRICE_STYLES as readonly string[]).includes(val);
}

export interface PriceStyleOption {
  id: PriceStyle;
  label: string;
  description: string;
}

export const PRICE_STYLE_OPTIONS: readonly PriceStyleOption[] = [
  { id: 'candles', label: 'Candlesticks', description: 'Lilin Jepang standar (OHLC visual penuh)' },
  { id: 'heikinashi', label: 'Heikin-Ashi', description: 'Lilin rata-rata untuk menyaring noise & tren' },
  { id: 'bars', label: 'Bars', description: 'Bilah harga tradisional OHLC' },
  { id: 'line', label: 'Line', description: 'Garis kontinu berbasis harga penutupan' },
  { id: 'area', label: 'Area', description: 'Area gradien berbasis harga penutupan' },
  { id: 'baseline', label: 'Baseline', description: 'Grafik deviasi relatif terhadap nilai acuan dasar' }
] as const;

export type WorkspaceMode = 'terminal' | 'pine';

export type AlertCondition =
  | 'crossing'
  | 'crossing_up'
  | 'crossing_down'
  | 'greater_than'
  | 'less_than'
  | 'above'
  | 'below';

export type AlertFrequency = 'once' | 'every_time';

export type AlertKind = 'price' | 'trendline';

export interface TrendlineAnchor {
  time: number;
  price: number;
}

export interface TrendlineAlertGeometry {
  p1: TrendlineAnchor;
  p2: TrendlineAnchor;
  extendLeft?: boolean;
  extendRight?: boolean;
  drawingType?: 'trendline' | 'ray' | 'extendedline' | string;
}

export interface PriceAlert {
  id: string;
  symbol: string;
  providerId?: string;
  targetPrice: number;
  condition: AlertCondition;
  frequency: AlertFrequency;
  label: string;
  active: boolean;
  triggered: boolean;
  createdAt: number;
  triggeredAt?: number;
  triggeredPrice?: number;
  planId?: string;
  planRole?: 'entry' | 'sl' | string;
  alertKind?: AlertKind;
  drawingId?: string;
  trendline?: TrendlineAlertGeometry;
  indicatorMuteKey?: string;
}

export interface SavedTradingPlanRecord {
  id: string;
  symbol: string;
  providerId?: string;
  timeframe?: string;
  anchorTime?: number;
  stageTimes?: Array<{ startTime: number; endTime: number }>;
  createdAt: number;
  updatedAt: number;
  rawText?: string;
  plan: any;
}

export interface ObjectTreeItem {
  id: string;
  type: 'indicator' | 'drawing';
  label: string;
  visible: boolean;
  locked?: boolean;
}

export type ThemePresetId =
  | 'signature'
  | 'binance'
  | 'bitunix'
  | 'tradingview'
  | 'coinglass'
  | 'red_folder'
  | 'ngrembaka'
  | 'kopi_tubruk'
  | 'pundi_arta'
  | 'geni_mrengkang'
  | 'rega_pasar'
  | 'watu_putih'
  | 'samodra_wengi'
  | 'undhuh_dana'
  | 'laku_batin'
  | 'pasar_esuk'
  | 'segara_jero'
  | 'getih_segara'
  | 'tutup_sasi'
  | 'gading_ijo'
  | 'kilat_wengi'
  | 'sekar_jambon'
  | 'kuning_kunir'
  | 'mas_kencana'
  | 'tengah_wengi'
  | 'wangsit_lembah'
  | 'dana_lestari'
  | 'peken_ijo'
  | 'surya_baskara'
  | 'paring_eling'
  | 'sapu_tirta'
  | 'lembayung_awan'
  | 'kopi_klotok'
  | 'rame_sore'
  | 'ayem_tentrem'
  | 'banyu_segara'
  | 'wates_dhuwur';
export type ThemeId = ThemePresetId | string;

/**
 * Preferensi mode tampilan warna antarmuka Trawangan (#148)
 * - 'system': Mengikuti preferensi skema warna sistem operasi host (prefers-color-scheme)
 * - 'dark': Selalu menggunakan mode gelap (default ke activeDarkPreset)
 * - 'light': Selalu menggunakan mode terang (default ke activeLightPreset)
 */
export type ColorModePreference = 'system' | 'dark' | 'light';

export type UiDensity = 'compact' | 'regular' | 'comfortable';

/**
 * 6 Atribut Warna Candlestick Modular (Sesuai Referensi chartthemes.com)
 */
export interface CustomCandleColors {
  bullBody: string;
  bullWick: string;
  bullBorder: string;
  bearBody: string;
  bearWick: string;
  bearBorder: string;
}

/**
 * 3 Atribut Warna Visual Umum (Fondasi Background, Surface Container, dan Teks)
 */
export interface CustomGeneralColors {
  background: string;
  foreground: string;
  textColor: string;
}

/**
 * Palet Kustom Terpadu 9 Dimensi (Unified Custom Palette Matrix)
 */
export interface CustomThemePalette {
  enabled?: boolean;
  candles: CustomCandleColors;
  general: CustomGeneralColors;
}

/**
 * Definisi Preset Tema Kustom Pengguna ("Save As") (#149)
 */
export interface CustomThemeDefinition {
  id: string;
  name: string;
  mode: 'dark' | 'light';
  palette: CustomThemePalette;
  createdAt: number;
  updatedAt: number;
}

/**
 * Konfigurasi profil personal trader untuk atribusi snapshot frame (#126)
 */
export interface UserProfileConfig {
  username: string;
  handle: string;
  bio?: string;
  avatarDataUrl?: string;
}

/**
 * Konfigurasi kustom latar belakang kanvas grafik (#128)
 * Mendukung mode tema bawaan ('theme'), warna tunggal ('solid'), dan gradien vertikal ('gradient').
 */
export interface CustomChartBackgroundConfig {
  mode: 'theme' | 'solid' | 'gradient';
  solidColor?: string;
  gradientTop?: string;
  gradientBottom?: string;
}

/**
 * Konfigurasi tanda air keamanan anti-pencurian semi-transparan pada kanvas (#127)
 */
export interface SecurityWatermarkConfig {
  enabled: boolean;
  text?: string;
  opacity: number; // 0.05 - 0.30, default: 0.10
  showOnLiveCanvas: boolean; // default: false
}

export type GridMode = 'normal' | 'dimmed' | 'hidden';

export type AppLanguage = 'jv' | 'id' | 'en';

export type BrokerId = 'binance' | 'bitunix' | 'mt5';

export type PartialTriggerMode = 'r' | 'price';

export interface BrokerDefaultProtectionPreset {
  bepEnabled: boolean;
  bepMode: PartialTriggerMode;
  bepTriggerR: number;
  bepOffsetPts: number;
  trailEnabled: boolean;
  trailDistMode: 'r' | 'pts';
  trailDistR: number;
  trailDistPts: number;
  trailStepPts: number;
  trailActMode: 'r' | 'pts';
  trailActR: number;
  trailActPts: number;
  partialEnabled: boolean;
  partialMode?: PartialTriggerMode;
  partialR?: number;
  partialPct: number;
  bepAfterPartial: boolean;
}

export interface AppSettings {
  language?: AppLanguage;
  hasCompletedOnboarding?: boolean;
  executionBridgeEnabled?: boolean;
  executionRiskAccepted?: boolean;
  activeBrokerId?: BrokerId;
  brokerInstantDrag?: boolean;
  brokerOneClickOrder?: boolean;
  brokerFloatingQuickTrade?: boolean;
  brokerShowChartLines?: boolean;
  brokerAudioFeedback?: boolean;
  brokerAutoApplyProtection?: boolean;
  brokerDefaultProtection?: BrokerDefaultProtectionPreset;
  timezone: string;
  soundEnabled: boolean;
  systemNotificationEnabled?: boolean;
  indicatorNotificationsEnabled?: boolean;
  telegramNotificationEnabled?: boolean;
  telegramBotToken?: string;
  telegramChatId?: string;
  discordNotificationEnabled?: boolean;
  discordWebhookUrl?: string;
  bitunixWebhookEnabled?: boolean;
  bitunixWebhookUrl?: string;
  bitunixWebhookTemplate?: string;
  cloudRelayEnabled?: boolean;
  cloudRelayWorkerUrl?: string;
  cloudRelaySecret?: string;
  showWatermark: boolean;
  showGrid: boolean;
  gridMode?: GridMode;
  showReplayBar: boolean;
  showCurrentPriceLine?: boolean;
  showPriceScaleCountdown?: boolean;
  showVolume?: boolean;
  showIndicatorPriceLabels?: boolean;
  showDrawingPriceLabels?: boolean;
  hollowCandles?: boolean;
  mainPaneObjectsOpacity?: number;
  showAlertLines?: boolean;
  theme?: ThemeId | 'obsidian';
  themePreset?: ThemeId;
  chartThemePreset?: ThemeId;
  syncChartWithAppTheme?: boolean;
  savedUserThemes?: CustomThemeDefinition[];
  colorModePreference?: ColorModePreference;
  activeDarkPreset?: ThemeId;
  activeLightPreset?: ThemeId;
  activeDarkChartPreset?: ThemeId;
  activeLightChartPreset?: ThemeId;
  themeFilterMode?: 'all' | 'dark' | 'light';
  customPalette?: CustomThemePalette | null;
  customBullColor?: string;
  customBearColor?: string;
  customChartBackground?: CustomChartBackgroundConfig;
  fontFamilyUi?: string;
  fontFamilyMono?: string;
  uiDensity?: UiDensity;
  fontSize?: number;
  defaultTimeframe?: Timeframe;
  favoriteTimeframes?: Timeframe[];
  customTimeframes?: string[];
  syncConfig?: MultiChartSyncConfig;
  autoSaveWorkspace?: boolean;
  autoLoadLastWorkspace?: boolean;
  showWorldClocks?: boolean;
  worldClockCities?: string[];
  marketSession?: 'regular' | 'extended';
  // Snapshot Preferences (#95, #125 Multi-Scale & Save Directory Setting, #132 Side-by-Side Thesis Layout)
  snapshotIncludeFrame?: boolean;
  snapshotIncludePrice?: boolean;
  snapshotIncludeTimestamp?: boolean;
  snapshotScope?: 'active' | 'all';
  snapshotDirectory?: string;
  snapshotScaleMultiplier?: SnapshotScaleMultiplier;
  snapshotThesisLayout?: SnapshotThesisLayout;
  // Preferensi Mobile Share Mode
  snapshotOrientation?: SnapshotOrientation;
  snapshotMobileAspect?: SnapshotMobileAspect;
  snapshotMobileCropMode?: SnapshotMobileCropMode;
  snapshotMobileShowThesis?: boolean;
  // Trader Profile & Attribution Settings (#126)
  userProfile?: UserProfileConfig;
  // Security Watermark Anti-Theft Settings (#127)
  securityWatermark?: SecurityWatermarkConfig;
}

/**
 * Orientasi keluaran snapshot grafik (Desktop Landscape vs Mobile Portrait).
 */
export type SnapshotOrientation = 'desktop' | 'mobile';

/**
 * Mode rasio kartu pada Mobile Share Mode:
 * - 'adaptive': Lebar tetap 540px logis dengan tinggi blok tesis memanjang otomatis (full teks)
 * - 'story-9-16': Tinggi terkunci 9:16 (540x960 logis) dengan penyederhanaan otomatis jika tesis terlalu panjang
 */
export type SnapshotMobileAspect = 'adaptive' | 'story-9-16';

/**
 * Mode pemotongan area chart pada Mobile Share Mode:
 * - 'auto-plan': Otomatis memotong di sekitar Trade Plan aktif (dapat digeser/zoom manual)
 * - 'full-chart': Menampilkan seluruh lebar chart aktif tanpa pemotongan
 */
export type SnapshotMobileCropMode = 'auto-plan' | 'full-chart';

/**
 * Tata letak tampilan rencana trading (Trading Plan Thesis) pada hasil ekspor tangkapan layar (#132, #133)
 * - 'side-panel': Panel tesis khusus di sisi kanan grafik dengan kanvas candlestick bersih
 * - 'overlay': Kartu tesis mengambang langsung di atas grafik lilin (legacy mode)
 * - 'hidden': Tesis disembunyikan seluruhnya dari hasil tangkapan layar
 */
export type SnapshotThesisLayout = 'side-panel' | 'overlay' | 'hidden';

/**
 * Pilihan faktor pengali resolusi untuk ekspor snapshot grafik (#125)
 * Mendukung 1x (Web Standar), 2x (HiDPI Retina), 4x (Ultra HD 4K), dan 6x (Super HD 6K).
 */
export type SnapshotScaleMultiplier = 1 | 2 | 4 | 6;


export interface StrategyTradeRecord {
  id: string;
  tradeNum: number;
  direction: 'long' | 'short';
  entryPrice: number;
  entryTime: number;
  entryComment?: string;
  exitPrice?: number;
  exitTime?: number;
  exitComment?: string;
  size: number;
  profit?: number;
  profitPercent?: number;
  status: 'open' | 'closed';
  maxDrawdown?: number;
  maxRunup?: number;
}

/** Satu titik data pada kurva ekuitas hasil backtest strategi */
export interface StrategyEquityPoint {
  time: number;
  equity: number;
}

export interface StrategyPerformanceSummary {
  strategyTitle?: string;
  netProfit: number;
  netProfitPercent: number;
  grossProfit: number;
  grossLoss: number;
  profitFactor: number;
  winRate: number;
  totalTrades: number;
  winningTrades: number;
  losingTrades: number;
  evenTrades: number;
  maxDrawdown: number;
  maxDrawdownPercent: number;
  initialCapital: number;
  equity: number;
  openTrades: number;
  currentPosition: {
    size: number;
    avgPrice: number;
    direction: 'flat' | 'long' | 'short';
    unrealizedPnl: number;
    unrealizedPnlPercent: number;
  };
  trades: StrategyTradeRecord[];
  equityCurve?: StrategyEquityPoint[];
}

/** Laporan backtest strategi kanonikal yang selalu menyertakan kurva ekuitas */
export interface StrategyBacktestReport extends StrategyPerformanceSummary {
  equityCurve: StrategyEquityPoint[];
}

export interface PriceScaleState {
  mode?: 'price' | 'log' | 'percent' | string;
  log?: boolean;
  invert?: boolean;
  auto?: boolean;
  manualScale?: { min: number; max: number } | null;
  scalePriceOnly?: boolean;
}

export interface PaneIndicatorMember {
  title: string;
  nativeType?: string;
  ownScale?: boolean;
}

export interface PaneLayoutEntry {
  signature: string;
  weight: number;
  collapsed?: boolean;
  indicators?: PaneIndicatorMember[];
}

export interface NativeIndicatorSnapshot {
  type: string;
  inputs?: Record<string, unknown>;
  visible: boolean;
  placement: 'overlay' | 'own-pane';
}

export interface VisibleRangeSnapshot {
  from: number;
  to: number;
  atLiveEdge?: boolean;
}

export interface WorkspaceTrackSizes {
  cols?: number[];
  rows?: number[];
}

export interface CellSnapshot {
  symbol: string;
  timeframe: string;
  providerId: string;
  priceStyle?: string;
  priceScaleCountdown?: boolean;
  barSpacing?: number;
  priceScaleState?: PriceScaleState | null;
  paneLayout?: PaneLayoutEntry[];
  indicators?: SavedWorkspaceIndicator[];
  nativeIndicators?: NativeIndicatorSnapshot[];
  visibleRange?: VisibleRangeSnapshot | null;
  rendererConfig?: Record<string, unknown>;
  session?: string;
  bars?: number;
  cfdPriceSide?: 'bid' | 'ask';
}

export interface SavedWorkspaceIndicator {
  title: string;
  source?: string;
  visible: boolean;
  inputs?: Record<string, any>;
  props?: Record<string, any>;
}

export interface SavedWorkspace {
  id: string;
  name: string;
  schemaVersion?: number;
  symbol: string;
  timeframe: string;
  layout: string;
  providerId?: string;
  paneWeights?: number[];
  paneLayout?: PaneLayoutEntry[];
  priceScaleState?: PriceScaleState | null;
  priceStyle?: string;
  priceScaleCountdown?: boolean;
  barSpacing?: number;
  showVolume?: boolean;
  cfdPriceSide?: 'bid' | 'ask';
  nativeIndicators?: NativeIndicatorSnapshot[];
  visibleRange?: VisibleRangeSnapshot | null;
  cells?: CellSnapshot[];
  trackSizes?: WorkspaceTrackSizes;
  activeCellIndex?: number;
  activeRightDockPanel?: string | null;
  syncConfig?: MultiChartSyncConfig;
  activePlans?: any[];
  showThesisCards?: boolean;
  thesisCardGeometry?: Record<string, {
    x: number;
    y: number;
    width: number;
    height?: number;
    isWideMode?: boolean;
    isMinimized?: boolean;
  }>;
  drawingToolbar?: {
    snapMode?: SnapMode;
    stayMode?: boolean;
  };
  indicators: SavedWorkspaceIndicator[];
  timestamp: number;
}


export interface MarketSearchResult {
  symbol: string;
  baseAsset: string;
  quoteAsset: string;
  displayName: string;
  type: 'spot' | 'perp' | 'index';
  provider: string;
  price?: number;
  change24h?: number;
}

export interface WatchlistRecord {
  id: string;
  name: string;
  items: string[];
  isPreset?: boolean;
  createdAt?: number;
  updatedAt?: number;
}

export interface MultiWatchlistRegistry {
  activeWatchlistId: string;
  watchlists: WatchlistRecord[];
}

export type { VisibleRangePreset, RangePresetConfig } from '../services/rangePresetService';

export interface DrawingTemplateStyle {
  lineColor?: string;
  lineWidth?: number;
  lineStyle?: string | number;
  fillColor?: string;
  fillOpacity?: number;
  arrowLeft?: boolean;
  arrowRight?: boolean;
  [key: string]: unknown;
}

export interface DrawingTemplateText {
  value?: string;
  content?: string;
  fontSize?: number;
  color?: string;
  size?: 'tiny' | 'small' | 'normal' | 'large' | 'huge' | 'auto' | string;
  hAlign?: 'left' | 'center' | 'right' | string;
  vAlign?: 'top' | 'center' | 'bottom' | string;
  bold?: boolean;
  italic?: boolean;
  backgroundColor?: string;
  backgroundOpacity?: number;
  borderColor?: string;
  borderWidth?: number;
  [key: string]: unknown;
}

export interface DrawingTemplate {
  id: string;
  toolType: DrawingToolType | string;
  name: string;
  style: DrawingTemplateStyle;
  text: DrawingTemplateText | null;
  props: Record<string, unknown> | null;
  includeText: boolean;
  isDefault: boolean;
  createdAt: number;
  updatedAt: number;
}


