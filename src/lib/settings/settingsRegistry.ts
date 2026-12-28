/**
 * Declarative Settings Registry & Search Engine (`src/lib/settings/settingsRegistry.ts`)
 *
 * Modul pure TypeScript (tanpa import runtime Svelte) sebagai single source of truth untuk:
 * 1. Struktur 4 grup kategori dan 12 tab kanonis pada SettingsModal.
 * 2. Alias resolver agar pemanggilan tab lama (mis. `'typography'`) tetap kompatibel.
 * 3. Indeks pencarian lintas bahasa (`jv`, `id`, `en`) untuk seluruh pengaturan aplikasi.
 * 4. Mesin pencari multi-token case-insensitive dengan pembobotan deterministik.
 */

import type { AppLanguage } from '../i18n';

/** ID grup kategori pada sidebar kiri SettingsModal. */
export type SettingsGroupId =
  | 'workspace'
  | 'notifications_export'
  | 'connectivity_ai'
  | 'system';

/** ID 12 tab kanonis di SettingsModal. */
export type SettingsTabId =
  | 'general'
  | 'chart'
  | 'appearance'
  | 'notifications'
  | 'profile'
  | 'feed'
  | 'broker'
  | 'rembug'
  | 'mcp'
  | 'system'
  | 'about'
  | 'help';

/** Union ID tab yang masih menerima alias legacy (`'typography'`). */
export type LegacySettingsTabId = SettingsTabId | 'typography';

/** Teks lokalisasi 3 bahasa yang selaras dengan sistem i18n trawangan. */
export type TrText = {
  jv: string;
  id: string;
  en: string;
};

/** Definisi grup sidebar beserta urutan tab di dalamnya. */
export type SettingsGroupDef = {
  id: SettingsGroupId;
  label: TrText;
  tabIds: readonly SettingsTabId[];
};

/** Definisi satu tab kanonis di SettingsModal. */
export type SettingsTabDef = {
  id: SettingsTabId;
  groupId: SettingsGroupId;
  label: TrText;
  navKey: string;
  badgeShortcut?: string;
};

/** Satu entri pengaturan yang terindeks pada Settings Search. */
export type SettingsSearchEntry = {
  id: string;
  tabId: SettingsTabId;
  subTabId?: string;
  groupId: SettingsGroupId;
  label: TrText;
  desc: TrText;
  keywords: readonly string[];
};

/** Hasil pencarian beserta skor relevansinya. */
export type SettingsSearchResult = {
  entry: SettingsSearchEntry;
  score: number;
};

/** Keluaran lengkap `searchSettings`: hasil terurut dan jumlah kecocokan per tab. */
export type SettingsSearchOutput = {
  results: SettingsSearchResult[];
  tabMatchCounts: Record<SettingsTabId, number>;
};

/** Sub-tab yang tersedia pada tab berstruktur multi-panel. */
export type AppearanceSubTabId = 'themes' | 'palette' | 'typography';
export type BrokerSubTabId = 'connection' | 'defaults' | 'guide';
export type RembugSubTabId = 'profiles' | 'personas' | 'commands';

/** Daftar 4 grup navigasi sidebar secara berurutan. */
export const SETTINGS_GROUPS: readonly SettingsGroupDef[] = [
  {
    id: 'workspace',
    label: {
      jv: 'Workspace',
      id: 'Workspace',
      en: 'Workspace'
    },
    tabIds: ['general', 'chart', 'appearance']
  },
  {
    id: 'notifications_export',
    label: {
      jv: 'Notifikasi & Ekspor',
      id: 'Notifikasi & Ekspor',
      en: 'Alerts & Export'
    },
    tabIds: ['notifications', 'profile']
  },
  {
    id: 'connectivity_ai',
    label: {
      jv: 'Konektivitas & AI',
      id: 'Konektivitas & AI',
      en: 'Connectivity & AI'
    },
    tabIds: ['feed', 'broker', 'rembug', 'mcp']
  },
  {
    id: 'system',
    label: {
      jv: 'Sistem',
      id: 'Sistem',
      en: 'System'
    },
    tabIds: ['system', 'about', 'help']
  }
] as const;

/** Peta label lokalisasi sub-tab agar badge pencarian dan komponen tab selalu selaras. */
export const SUB_TAB_LABELS: Record<string, TrText> = {
  themes: { jv: 'Tema', id: 'Tema', en: 'Themes' },
  palette: { jv: 'Palet', id: 'Palet', en: 'Palette' },
  typography: { jv: 'Tipografi', id: 'Tipografi', en: 'Typography' },
  connection: { jv: 'Koneksi', id: 'Koneksi', en: 'Connection' },
  defaults: { jv: 'Default', id: 'Default', en: 'Defaults' },
  guide: { jv: 'Panduan', id: 'Panduan', en: 'Guide' },
  profiles: { jv: 'Profil LLM', id: 'Profil LLM', en: 'LLM Profiles' },
  personas: { jv: 'Persona', id: 'Persona', en: 'Personas' },
  commands: { jv: 'Perintah', id: 'Perintah', en: 'Commands' }
};

/** Daftar 12 tab kanonis dalam urutan persis sesuai rencana arsitektur. */
export const SETTINGS_TABS: readonly SettingsTabDef[] = [
  // Grup: Workspace
  {
    id: 'general',
    groupId: 'workspace',
    label: {
      jv: 'Umum & Basa',
      id: 'Umum & Bahasa',
      en: 'General & Language'
    },
    navKey: 'settings.navGeneral'
  },
  {
    id: 'chart',
    groupId: 'workspace',
    label: {
      jv: 'Kanvas & Grafik',
      id: 'Kanvas & Grafik',
      en: 'Canvas & Chart'
    },
    navKey: 'settings.navChart'
  },
  {
    id: 'appearance',
    groupId: 'workspace',
    label: {
      jv: 'Tema & Tipografi',
      id: 'Tema & Tipografi',
      en: 'Themes & Typography'
    },
    navKey: 'settings.navAppearance'
  },
  // Grup: Notifikasi & Ekspor
  {
    id: 'notifications',
    groupId: 'notifications_export',
    label: {
      jv: 'Notifikasi & Relay',
      id: 'Notifikasi & Relay',
      en: 'Notifications & Relay'
    },
    navKey: 'settings.navNotifications'
  },
  {
    id: 'profile',
    groupId: 'notifications_export',
    label: {
      jv: 'Profil & Snapshot',
      id: 'Profil & Snapshot',
      en: 'Profile & Snapshot'
    },
    navKey: 'settings.navProfile'
  },
  // Grup: Konektivitas & AI
  {
    id: 'feed',
    groupId: 'connectivity_ai',
    label: {
      jv: 'Data Feed Pasar',
      id: 'Data Feed',
      en: 'Market Data Feed'
    },
    navKey: 'settings.navFeed'
  },
  {
    id: 'broker',
    groupId: 'connectivity_ai',
    label: {
      jv: 'Broker & Eksekusi',
      id: 'Broker & Eksekusi',
      en: 'Brokers & Execution'
    },
    navKey: 'settings.navBroker'
  },
  {
    id: 'rembug',
    groupId: 'connectivity_ai',
    label: {
      jv: 'Rembug (AI Chat)',
      id: 'Rembug (AI Chat)',
      en: 'Rembug (AI Chat)'
    },
    navKey: 'settings.navRembug'
  },
  {
    id: 'mcp',
    groupId: 'connectivity_ai',
    label: {
      jv: 'Local MCP Bridge',
      id: 'Local MCP Bridge',
      en: 'Local MCP Bridge'
    },
    navKey: 'settings.navMcp'
  },
  // Grup: Sistem
  {
    id: 'system',
    groupId: 'system',
    label: {
      jv: 'Sistem & Telemetri',
      id: 'Sistem & Telemetri',
      en: 'System & Telemetry'
    },
    navKey: 'settings.navSystem'
  },
  {
    id: 'about',
    groupId: 'system',
    label: {
      jv: 'Tentang & Lisensi',
      id: 'Tentang Aplikasi',
      en: 'About & License'
    },
    navKey: 'settings.navAbout'
  },
  {
    id: 'help',
    groupId: 'system',
    label: {
      jv: 'Bantuan & Shortcut',
      id: 'Bantuan & Shortcut',
      en: 'Help & Shortcuts'
    },
    navKey: 'settings.navHelp',
    badgeShortcut: 'F1'
  }
] as const;

/**
 * Indeks deklaratif seluruh pengaturan nyata across 12 tab kanonis.
 *
 * Setiap `id` di sini wajib dipasangkan 1:1 dengan atribut `data-setting-id`
 * pada `SettingRow` atau blok pengaturan terkait di komponen tab.
 */
export const SETTINGS_SEARCH_INDEX: readonly SettingsSearchEntry[] = [
  // =========================================================================
  // 1. GENERAL (7 entri)
  // =========================================================================
  {
    id: 'general.language',
    tabId: 'general',
    groupId: 'workspace',
    label: {
      jv: 'Basa Terminal',
      id: 'Bahasa Antarmuka',
      en: 'Interface Language'
    },
    desc: {
      jv: 'Pilih basa tampilan terminal: Jawa Ngoko Arekan, Indonesia, utawa Inggris.',
      id: 'Pilih bahasa tampilan terminal: Jawa Ngoko Arekan, Indonesia, atau Inggris.',
      en: 'Choose terminal UI language: Javanese Arekan, Indonesian, or English.'
    },
    keywords: ['bahasa', 'basa', 'language', 'locale', 'i18n', 'jv', 'jawa', 'indonesia', 'english', 'en', 'id']
  },
  {
    id: 'general.replay-tutorial',
    tabId: 'general',
    groupId: 'workspace',
    label: {
      jv: 'Tutorial Start-Up Interaktif',
      id: 'Panduan Tutorial Start-Up',
      en: 'Interactive Startup Tour'
    },
    desc: {
      jv: 'Puterno maneh panduan fitur utama trawangan teko awal.',
      id: 'Putar ulang tur pengenalan fitur utama trawangan dari awal.',
      en: 'Replay the interactive onboarding guide for key workflows.'
    },
    keywords: ['tutorial', 'tour', 'onboarding', 'panduan', 'walkthrough', 'startup', 'spotlight', 'mulai']
  },
  {
    id: 'general.timezone',
    tabId: 'general',
    groupId: 'workspace',
    label: {
      jv: 'Zona Jam Chart',
      id: 'Zona Waktu Chart',
      en: 'Chart Timezone'
    },
    desc: {
      jv: 'Setel zona waktu sumbu ngisor chart lan stempel wektu analisa.',
      id: 'Atur zona waktu sumbu waktu grafik dan jam analisis lokal.',
      en: 'Set the chart time axis timezone and local display clock.'
    },
    keywords: ['timezone', 'zona waktu', 'jam', 'clock', 'utc', 'wib', 'wita', 'wit', 'jakarta', 'new york', 'london', 'tokyo', 'dst']
  },
  {
    id: 'general.world-clocks',
    tabId: 'general',
    groupId: 'workspace',
    label: {
      jv: 'Market Sessions & Kutha Jam Dunia',
      id: 'Market Sessions & Jam Dunia',
      en: 'Market Sessions & World Clocks'
    },
    desc: {
      jv: 'Atur pill sesi bursa nang StatusBar lan pilih kutha aktif (New York, London, Tokyo, Jakarta).',
      id: 'Tampilkan pill sesi bursa di StatusBar dan pilih kota aktif (New York, London, Tokyo, Jakarta).',
      en: 'Show StatusBar market session pills and toggle active cities (New York, London, Tokyo, Jakarta).'
    },
    keywords: ['world clock', 'jam dunia', 'market sessions', 'sesi bursa', 'statusbar', 'new york', 'london', 'tokyo', 'jakarta', 'idx', 'sydney', 'cities']
  },
  {
    id: 'general.quarterly-theory',
    tabId: 'general',
    groupId: 'workspace',
    label: {
      jv: 'Quarterly Theory (QT) Cycle Clock',
      id: 'Quarterly Theory (QT) Cycle Clock',
      en: 'Quarterly Theory (QT) Cycle Clock'
    },
    desc: {
      jv: 'Gabungno 7 lapis siklus QT, True Opens, Macro Windows, lan Silver Bullet nang pill Market Sessions. Yen dipateni, balik nang jam sesi bursa standar.',
      id: 'Gabungkan 7 lapis siklus QT, True Opens, Macro Windows, dan Silver Bullet di pill Market Sessions. Saat nonaktif, kembali ke Exchange Session Hours.',
      en: 'Integrate 7-layer QT cycles, True Opens, Macro Windows, and Silver Bullet into the Market Sessions pill. Falls back to Exchange Session Hours when off.'
    },
    keywords: ['quarterly', 'quarterly theory', 'qt', 'true open', 'true opens', 'macro', 'silver bullet', 'siklus', 'sesi', '90m', 'micro', 'cycle clock', 'market sessions']
  },
  {
    id: 'general.auto-save-workspace',
    tabId: 'general',
    groupId: 'workspace',
    label: {
      jv: 'Simpen Otomatis Workspace (Auto-Save)',
      id: 'Penyimpanan Otomatis Workspace (Auto-Save)',
      en: 'Auto-Save Workspace'
    },
    desc: {
      jv: 'Simpen tata letak chart, tab, lan indikator secara otomatis saben ono owahan.',
      id: 'Simpan tata letak chart, tab, dan indikator secara otomatis saat berubah.',
      en: 'Automatically persist chart layout, tabs, and indicators on every change.'
    },
    keywords: ['auto-save', 'autosave', 'auto save', 'simpan otomatis', 'workspace', 'persistence', 'persistensi', 'layout']
  },
  {
    id: 'general.auto-load-workspace',
    tabId: 'general',
    groupId: 'workspace',
    label: {
      jv: 'Bukak Workspace Terakhir pas Startup',
      id: 'Muat Workspace Terakhir saat Startup',
      en: 'Restore Last Workspace on Startup'
    },
    desc: {
      jv: 'Langsung mbalekno sesi kerja terakhir pas aplikasi dibuka maneh.',
      id: 'Pulihkan otomatis sesi kerja terakhir setiap kali aplikasi dibuka.',
      en: 'Automatically restore your previous workspace session when launching the app.'
    },
    keywords: ['auto-load', 'autoload', 'restore', 'startup', 'muat', 'workspace terakhir', 'last session', 'buka']
  },

  // =========================================================================
  // 2. CHART (20 entri)
  // =========================================================================
  {
    id: 'chart.grid-mode',
    tabId: 'chart',
    groupId: 'workspace',
    label: {
      jv: 'Garis Kotak Latar (Grid Lines)',
      id: 'Garis Grid Latar (Grid Lines)',
      en: 'Background Grid Lines'
    },
    desc: {
      jv: 'Atur tampilan grid kanvas: standar, remeng halus, utawa disingidno.',
      id: 'Atur visibilitas grid kanvas: standar, redup halus, atau tersembunyi.',
      en: 'Configure canvas grid visibility: normal, dimmed, or hidden.'
    },
    keywords: ['grid', 'grid lines', 'garis kotak', 'latar', 'dimmed', 'hidden', 'remeng', 'redup', 'background']
  },
  {
    id: 'chart.watermark',
    tabId: 'chart',
    groupId: 'workspace',
    label: {
      jv: 'Watermark Simbol Gede',
      id: 'Watermark Simbol Besar',
      en: 'Large Symbol Watermark'
    },
    desc: {
      jv: 'Ketokno utawa singidno teks simbol & timeframe gede nang mburi candle.',
      id: 'Tampilkan atau sembunyikan teks simbol dan timeframe besar di belakang lilin.',
      en: 'Show or hide the large background symbol and timeframe watermark.'
    },
    keywords: ['watermark', 'symbol watermark', 'watermark simbol', 'tanda air', 'background text', 'ticker']
  },
  {
    id: 'chart.volume-overlay',
    tabId: 'chart',
    groupId: 'workspace',
    label: {
      jv: 'Balok Volume Market (Native Overlay)',
      id: 'Histogram Volume (Native Overlay)',
      en: 'Volume Bars (Native Overlay)'
    },
    desc: {
      jv: 'Uripno utawa pateni overlay balok volume asli nang ngisor chart.',
      id: 'Aktifkan atau matikan overlay balok volume bawaan di dasar grafik.',
      en: 'Toggle native volume histogram overlay at the bottom of the chart.'
    },
    keywords: ['volume', 'balok volume', 'histogram', 'native overlay', 'vol']
  },
  {
    id: 'chart.hollow-candles',
    tabId: 'chart',
    groupId: 'workspace',
    label: {
      jv: 'Hollow Candles (Candle Munggah Bolong)',
      id: 'Hollow Candles (Lilin Naik Berongga)',
      en: 'Hollow Candles'
    },
    desc: {
      jv: 'Kosongno jeroan awak candle bullish, nyisakno garis pinggir lan sumbu.',
      id: 'Kosongkan isian body lilin bullish, sisakan garis tepi dan sumbu.',
      en: 'Render bullish candle bodies hollow with crisp border and wick.'
    },
    keywords: ['hollow', 'hollow candles', 'candle bolong', 'lilin berongga', 'bullish', 'candlestick', 'wick']
  },
  {
    id: 'chart.main-pane-opacity',
    tabId: 'chart',
    groupId: 'workspace',
    label: {
      jv: 'Transparansi Objek Pane Utama',
      id: 'Opasitas Objek Pane Utama',
      en: 'Main Pane Objects Opacity'
    },
    desc: {
      jv: 'Atur tingkat ketebalan warna objek gambar lan overlay nang pane utama.',
      id: 'Atur opasitas visual objek dan overlay di panel grafik utama.',
      en: 'Adjust visual opacity for objects and overlays in the main chart pane.'
    },
    keywords: ['opacity', 'opasitas', 'transparansi', 'transparency', 'main pane', 'alpha', 'objek']
  },
  {
    id: 'chart.bar-replay',
    tabId: 'chart',
    groupId: 'workspace',
    label: {
      jv: 'Bar Replay Controller',
      id: 'Bar Replay Controller',
      en: 'Bar Replay Controller'
    },
    desc: {
      jv: 'Setelan kontrol putar ulang historis candle kanggo latihan analisa.',
      id: 'Pengaturan kontrol putar ulang candle historis untuk simulasi latihan.',
      en: 'Configure historical bar replay controls for chart practice.'
    },
    keywords: ['replay', 'bar replay', 'putar ulang', 'simulasi', 'backtest', 'latihan', 'playback']
  },
  {
    id: 'chart.trading-session',
    tabId: 'chart',
    groupId: 'workspace',
    label: {
      jv: 'Jam Sesi Bursa (RTH / ETH)',
      id: 'Sesi Perdagangan (RTH / ETH)',
      en: 'Trading Sessions (RTH / ETH)'
    },
    desc: {
      jv: 'Pilih antara Regular Trading Hours (RTH) utawa Extended Trading Hours (ETH).',
      id: 'Pilih antara Regular Trading Hours (RTH) atau Extended Trading Hours (ETH).',
      en: 'Switch between Regular Trading Hours (RTH) and Extended Trading Hours (ETH).'
    },
    keywords: ['rth', 'eth', 'session', 'trading session', 'sesi perdagangan', 'extended hours', 'regular hours', 'pre-market', 'after-hours']
  },
  {
    id: 'chart.current-price-line',
    tabId: 'chart',
    groupId: 'workspace',
    label: {
      jv: 'Garis Rega Saiki (Current Price Line)',
      id: 'Garis Harga Terakhir (Current Price Line)',
      en: 'Current Price Line'
    },
    desc: {
      jv: 'Tampilno garis horizontal putus-putus nang level rega live paling anyar.',
      id: 'Tampilkan garis horizontal putus-putus di level harga live terkini.',
      en: 'Show the horizontal live price line at the current market price.'
    },
    keywords: ['price line', 'current price line', 'garis harga', 'rega saiki', 'last price', 'spot line', 'dashed']
  },
  {
    id: 'chart.bar-countdown',
    tabId: 'chart',
    groupId: 'workspace',
    label: {
      jv: 'Countdown Tutup Candle',
      id: 'Hitung Mundur Penutupan Lilin',
      en: 'Countdown to Bar Close'
    },
    desc: {
      jv: 'Ketokno timer sisa wektu tutup candle nang ngisor label rega sumbu tengen.',
      id: 'Tampilkan hitung mundur penutupan candle di label harga sumbu kanan.',
      en: 'Display a remaining time countdown beneath the right-axis price label.'
    },
    keywords: ['countdown', 'hitung mundur', 'bar close', 'tutup candle', 'timer', 'scale', 'sumbu kanan']
  },
  {
    id: 'chart.indicator-price-labels',
    tabId: 'chart',
    groupId: 'workspace',
    label: {
      jv: 'Badge Angka Indikator nang Sumbu Tengen',
      id: 'Label Nilai Indikator di Skala Kanan',
      en: 'Indicator Value Labels on Scale'
    },
    desc: {
      jv: 'Tampilno pill angka nilai indikator aktif nang skala rega sebelah tengen.',
      id: 'Tampilkan label nilai indikator aktif pada sumbu harga kanan.',
      en: 'Show active indicator value pills on the right price axis.'
    },
    keywords: ['indicator label', 'price scale', 'label indikator', 'skala kanan', 'badge nilai', 'axis label']
  },
  {
    id: 'chart.drawing-price-labels',
    tabId: 'chart',
    groupId: 'workspace',
    label: {
      jv: 'Badge Rega Posisi Long/Short & Gambar',
      id: 'Label Harga Posisi Long/Short & Gambar',
      en: 'Drawing & Long/Short Price Labels'
    },
    desc: {
      jv: 'Ketokno badge rega Entry, TP, lan SL nang sumbu tengen kanggo gambar lan posisi.',
      id: 'Tampilkan badge harga Entry, TP, dan SL pada sumbu kanan untuk gambar dan posisi.',
      en: 'Display Entry, TP, and SL price badges on the right scale for drawings.'
    },
    keywords: ['drawing label', 'long', 'short', 'entry', 'tp', 'sl', 'badge harga', 'position label', 'price scale']
  },
  {
    id: 'chart.alert-lines',
    tabId: 'chart',
    groupId: 'workspace',
    label: {
      jv: 'Garis Price Alert nang Chart',
      id: 'Garis Price Alert di Grafik',
      en: 'Price Alert Lines on Chart'
    },
    desc: {
      jv: 'Ketokno garis lan label alert nang kanvas. Meski disingidno, alarm tetep urip.',
      id: 'Tampilkan garis dan label alert di kanvas. Alarm tetap aktif walau disembunyikan.',
      en: 'Show alert lines and labels on canvas. Alerts continue firing when hidden.'
    },
    keywords: ['alert line', 'price alert', 'garis alert', 'alarm harga', 'canvas line']
  },
  {
    id: 'chart.macro-events',
    tabId: 'chart',
    groupId: 'workspace',
    label: {
      jv: 'Berita Kalender Makroekonomi (FOMC, CPI, NFP)',
      id: 'Tanda Berita Kalender Makroekonomi',
      en: 'Macroeconomic Event Marks'
    },
    desc: {
      jv: 'Pasang tenger rilis berita makro nang sumbu wektu ngisor chart.',
      id: 'Tampilkan penanda jadwal rilis berita makro di sumbu waktu grafik.',
      en: 'Plot macroeconomic news releases along the chart timeline axis.'
    },
    keywords: ['macro', 'events', 'timeline marks', 'fomc', 'cpi', 'nfp', 'berita', 'kalender', 'economic calendar']
  },
  {
    id: 'chart.high-impact-only',
    tabId: 'chart',
    groupId: 'workspace',
    label: {
      jv: 'Mung Berita High Impact Wae',
      id: 'Hanya High Impact di Chart',
      en: 'High-Impact Events Only'
    },
    desc: {
      jv: 'Singidno berita dampak sedheng utawa cilik ben sumbu wektu tetep resik.',
      id: 'Sembunyikan berita Medium/Low agar sumbu waktu tetap bersih.',
      en: 'Filter out medium and low-impact news to keep the timeline clean.'
    },
    keywords: ['high impact', 'berita penting', 'filter macro', 'medium', 'low', 'red folder']
  },
  {
    id: 'chart.trade-plan-marks',
    tabId: 'chart',
    groupId: 'workspace',
    label: {
      jv: 'Tenger Titik Trade Plan (Entry, TP, SL)',
      id: 'Penanda Titik Trade Plan',
      en: 'Trade Plan Timeline Marks'
    },
    desc: {
      jv: 'Tampilno tenger histori rencana trading nang sumbu wektu grafik.',
      id: 'Tampilkan penanda riwayat Trade Plan pada sumbu waktu grafik.',
      en: 'Show Trade Plan historical markers on the chart timeline.'
    },
    keywords: ['trade plan', 'marks', 'penanda plan', 'entry', 'tp', 'sl', 'timeline']
  },
  {
    id: 'chart.journal-pins',
    tabId: 'chart',
    groupId: 'workspace',
    label: {
      jv: 'Catetan Jurnal & Tesis Trader',
      id: 'Catatan Jurnal & Tesis Trader',
      en: 'Trader Journal & Thesis Pins'
    },
    desc: {
      jv: 'Ketokno utawa singidno pin catetan jurnal nang sepanjang grafik.',
      id: 'Tampilkan atau sembunyikan pin catatan jurnal dan tesis di grafik.',
      en: 'Toggle trader journal note and thesis pins on the timeline.'
    },
    keywords: ['journal', 'jurnal', 'thesis', 'tesis', 'pins', 'catatan', 'notes']
  },
  {
    id: 'chart.vela-properties',
    tabId: 'chart',
    groupId: 'workspace',
    label: {
      jv: 'Properti Candle VelaChart & Reset Pabrik',
      id: 'Properti Candle VelaChart & Reset Pabrik',
      en: 'VelaChart Candle Properties & Reset'
    },
    desc: {
      jv: 'Bukak dialog candle/events Vela, simpen dadi default, utawa reset nang pabrik.',
      id: 'Buka dialog pengaturan candle/events Vela, simpan default, atau reset pabrik.',
      en: 'Open native Vela candle/events dialogs, save defaults, or factory reset.'
    },
    keywords: ['vela', 'properties', 'candle settings', 'save as default', 'factory reset', 'reset pabrik', 'events dialog']
  },
  {
    id: 'chart.default-timeframe',
    tabId: 'chart',
    groupId: 'workspace',
    label: {
      jv: 'Timeframe Default (Aplikasi & Multi-Chart)',
      id: 'Timeframe Default (Aplikasi & Multi-Chart)',
      en: 'Default Timeframe (App & Multi-Chart)'
    },
    desc: {
      jv: 'Pilih interval candle bawaan pas mbukak tab utawa layout multi-chart anyar.',
      id: 'Pilih interval lilin bawaan saat membuka tab atau layout multi-chart baru.',
      en: 'Choose the default candle interval for new tabs and multi-chart slots.'
    },
    keywords: ['timeframe', 'default timeframe', 'interval', '1m', '5m', '15m', '1h', '4h', '1d', '1w', 'tf']
  },
  {
    id: 'chart.favorite-timeframes',
    tabId: 'chart',
    groupId: 'workspace',
    label: {
      jv: 'Sematan Timeframe Favorit',
      id: 'Sematan Timeframe Favorit',
      en: 'Pinned Favorite Timeframes'
    },
    desc: {
      jv: 'Pilih timeframe bintang favorit sing kepasang cepet nang bilah ndhuwur.',
      id: 'Kelola daftar timeframe favorit yang disematkan pada bilah atas header.',
      en: 'Pin or unpin quick-access favorite timeframes in the top header bar.'
    },
    keywords: ['favorite timeframe', 'timeframe favorit', 'pinned', 'header tf', 'sematan', 'bintang', 'star']
  },
  {
    id: 'chart.multi-chart-sync',
    tabId: 'chart',
    groupId: 'workspace',
    label: {
      jv: 'Sinkronisasi Multi-Chart Grid',
      id: 'Sinkronisasi Multi-Chart Grid',
      en: 'Multi-Chart Grid Synchronization'
    },
    desc: {
      jv: 'Atur aturan sinkronisasi Crosshair, Viewport, Simbol, Drawings, lan Indikator.',
      id: 'Atur sinkronisasi default untuk Crosshair, Viewport, Simbol, Gambar, dan Indikator.',
      en: 'Set default grid sync rules for Crosshair, Viewport, Symbol, Drawings, and Indicators.'
    },
    keywords: ['sync', 'multi-chart', 'sinkronisasi', 'crosshair', 'viewport', 'drawings', 'indicators', 'grid layout']
  },

  // =========================================================================
  // 3. APPEARANCE (12 entri across 3 sub-tabs: themes | palette | typography)
  // =========================================================================
  {
    id: 'appearance.color-mode',
    tabId: 'appearance',
    subTabId: 'themes',
    groupId: 'workspace',
    label: {
      jv: 'Mode Werna (Sistem / Peteng / Padhang)',
      id: 'Mode Tampilan (Sistem / Gelap / Terang)',
      en: 'Color Mode (System / Dark / Light)'
    },
    desc: {
      jv: 'Pilih mode gelap, terang, utawa manut tema sistem operasi otomatis.',
      id: 'Pilih mode gelap, terang, atau ikuti preferensi sistem operasi secara otomatis.',
      en: 'Select dark mode, light mode, or follow your operating system theme.'
    },
    keywords: ['dark mode', 'light mode', 'mode gelap', 'mode terang', 'peteng', 'padhang', 'system theme', 'os theme', 'tema']
  },
  {
    id: 'appearance.sync-canvas-theme',
    tabId: 'appearance',
    subTabId: 'themes',
    groupId: 'workspace',
    label: {
      jv: 'Sinkronisasi Tema Aplikasi & Kanvas',
      id: 'Sinkronisasi Tema Aplikasi & Kanvas',
      en: 'Sync App & Canvas Themes'
    },
    desc: {
      jv: 'Padakno tema menu aplikasi karo kanvas chart, utawa pisahno dewe-dewe.',
      id: 'Samakan tema UI aplikasi dengan kanvas grafik, atau atur terpisah.',
      en: 'Keep the UI shell and chart canvas themes synced, or decouple them independently.'
    },
    keywords: ['dual theme', 'decouple', 'pisah tema', 'sync theme', 'canvas theme', 'app theme', 'shell theme']
  },
  {
    id: 'appearance.preferred-themes',
    tabId: 'appearance',
    subTabId: 'themes',
    groupId: 'workspace',
    label: {
      jv: 'Tema Favorit Mode Peteng & Padhang',
      id: 'Tema Favorit Mode Gelap & Terang',
      en: 'Preferred Dark & Light Presets'
    },
    desc: {
      jv: 'Setel preset favorit kanggo aplikasi lan kanvas pas pindah mode peteng utawa padhang.',
      id: 'Simpan preset tema favorit untuk aplikasi dan kanvas saat berpindah gelap/terang.',
      en: 'Store separate default presets for app and canvas when toggling dark or light mode.'
    },
    keywords: ['preferred theme', 'tema favorit', 'memory preset', 'dark preset', 'light preset', 'pair tema']
  },
  {
    id: 'appearance.preset-gallery',
    tabId: 'appearance',
    subTabId: 'themes',
    groupId: 'workspace',
    label: {
      jv: 'Galeri 37 Preset Tema & Candlestick',
      id: 'Galeri 37 Preset Tema & Candlestick',
      en: '37 Theme & Candlestick Preset Gallery'
    },
    desc: {
      jv: 'Jelajahi, golek, pasang, duplikasi, utawa busek preset tema Jawa lan trading klasik.',
      id: 'Cari, terapkan, edit, atau hapus preset tema Jawa dan skema klasik.',
      en: 'Browse, search, apply, rename, or delete built-in and custom theme presets.'
    },
    keywords: ['preset', 'theme gallery', 'galeri tema', 'tema jawa', '37 preset', 'tradingview', 'signature', 'custom theme', 'skin']
  },
  {
    id: 'appearance.candle-colors',
    tabId: 'appearance',
    subTabId: 'palette',
    groupId: 'workspace',
    label: {
      jv: 'Werna Candle (Bullish & Bearish)',
      id: 'Warna Candle (Bullish & Bearish)',
      en: 'Candle Colors (Bullish & Bearish)'
    },
    desc: {
      jv: 'Oprek werna body, border, lan wick candle munggah/medhun sak karepmu.',
      id: 'Sesuaikan warna isi, garis tepi, dan sumbu lilin bullish maupun bearish.',
      en: 'Customize bullish and bearish body, border, and wick colors.'
    },
    keywords: ['candle color', 'warna candle', 'bullish', 'bearish', 'wick', 'sumbu', 'body', 'border', 'palette']
  },
  {
    id: 'appearance.base-palette',
    tabId: 'appearance',
    subTabId: 'palette',
    groupId: 'workspace',
    label: {
      jv: 'Studio Palet 9D (Latar, Panel & Aksen)',
      id: 'Studio Palet 9D (Latar, Panel & Aksen)',
      en: '9D Palette Studio (Bg, Panel & Accent)'
    },
    desc: {
      jv: 'Racik werna dasar latar, panel, teks, lan aksen secara presisi nganggo live preview.',
      id: 'Atur warna dasar latar, permukaan panel, teks, dan aksen dengan live preview.',
      en: 'Fine-tune background, panel surface, text, and accent hex tokens with live preview.'
    },
    keywords: ['palette', 'palet', '9d', 'hex', 'accent', 'aksen', 'background', 'panel', 'studio', 'custom color']
  },
  {
    id: 'appearance.canvas-background',
    tabId: 'appearance',
    subTabId: 'palette',
    groupId: 'workspace',
    label: {
      jv: 'Efek Latar Kanvas Chart (Solid / Gradien)',
      id: 'Efek Latar Kanvas Chart (Solid / Gradien)',
      en: 'Custom Canvas Background (Solid / Gradient)'
    },
    desc: {
      jv: 'Manut tema kanvas, werna solid khusus, utawa gradien mendhuwur-mengisor.',
      id: 'Ikuti tema kanvas, warna solid kustom, atau gradien vertikal.',
      en: 'Follow chart theme, pick a solid override, or configure a vertical gradient.'
    },
    keywords: ['canvas background', 'latar kanvas', 'gradient', 'gradien', 'solid color', 'override', 'vertical gradient']
  },
  {
    id: 'appearance.palette-io',
    tabId: 'appearance',
    subTabId: 'palette',
    groupId: 'workspace',
    label: {
      jv: 'Simpen, Impor & Ekspor Palet (Hex / JSON)',
      id: 'Simpan, Impor & Ekspor Palet (Hex / JSON)',
      en: 'Save, Import & Export Palette (Hex / JSON)'
    },
    desc: {
      jv: 'Simpen tema custom anyar, tempel palet teko JSON/Hex, utawa salin konfigurasimu.',
      id: 'Simpan tema baru, impor/tempel palet dari JSON atau teks Hex, atau ekspor ulang.',
      en: 'Save custom themes, paste palettes from JSON/Hex, or copy your configuration.'
    },
    keywords: ['import palette', 'export palette', 'paste json', 'copy hex', 'save theme', 'impor palet', 'ekspor', 'json']
  },
  {
    id: 'appearance.font-ui',
    tabId: 'appearance',
    subTabId: 'typography',
    groupId: 'workspace',
    label: {
      jv: 'Font Menu & Tombol (UI Sans)',
      id: 'Font Family Antarmuka (UI Sans)',
      en: 'Interface Font Family (UI Sans)'
    },
    desc: {
      jv: 'Pilih jenis huruf sans-serif kanggo menu, panel, tombol, lan teks umum.',
      id: 'Pilih jenis font sans-serif untuk menu, panel, tombol, dan teks umum.',
      en: 'Choose the sans-serif typeface used across menus, panels, and buttons.'
    },
    keywords: ['font', 'font ui', 'ui sans', 'font family', 'typography', 'tipografi', 'huruf', 'typeface', 'inter', 'sans']
  },
  {
    id: 'appearance.font-mono',
    tabId: 'appearance',
    subTabId: 'typography',
    groupId: 'workspace',
    label: {
      jv: 'Font Angka Rega & Kode (Monospace)',
      id: 'Font Angka & Kode (Monospace)',
      en: 'Numeric & Code Font (Monospace)'
    },
    desc: {
      jv: 'Pilih huruf monospace kanggo sumbu rega, ticker, log, lan editor Pine Script.',
      id: 'Pilih font monospace untuk angka harga, ticker, log, dan editor Pine Script.',
      en: 'Pick the monospace font for price axes, tickers, logs, and Pine Script editor.'
    },
    keywords: ['font', 'font mono', 'monospace', 'code font', 'numeric', 'angka', 'typography', 'tipografi', 'jetbrains', 'tabular']
  },
  {
    id: 'appearance.ui-density',
    tabId: 'appearance',
    subTabId: 'typography',
    groupId: 'workspace',
    label: {
      jv: 'Rapat-Longgare Tampilan (UI Density)',
      id: 'Kerapatan Tampilan (UI Density)',
      en: 'Interface Density'
    },
    desc: {
      jv: 'Pilih Padet (11px), Standar (12px), utawa Ombo (13.5px) manut ukuran monitormu.',
      id: 'Pilih Padat (11px), Standar (12px), atau Lega (13.5px) sesuai layar monitor.',
      en: 'Switch between Compact (11px), Standard (12px), and Spacious (13.5px) spacing.'
    },
    keywords: ['density', 'ui density', 'kerapatan', 'compact', 'padat', 'standard', 'spacious', 'lega', 'spacing', 'monitor']
  },
  {
    id: 'appearance.font-size',
    tabId: 'appearance',
    subTabId: 'typography',
    groupId: 'workspace',
    label: {
      jv: 'Ukuran Huruf Presisi (Stepper & Slider)',
      id: 'Ukuran Huruf Presisi (Stepper & Slider)',
      en: 'Precision Font Size (Stepper & Slider)'
    },
    desc: {
      jv: 'Setel skala ukuran huruf kelipatan 0.5px lengkap karo preset layar 1080p/2K/4K.',
      id: 'Atur skala ukuran teks bertahap 0.5px lengkap dengan preset monitor 1080p/2K/4K.',
      en: 'Adjust UI font size in 0.5px steps with quick display presets for 1080p/2K/4K.'
    },
    keywords: ['font size', 'ukuran huruf', 'ukuran font', 'text scale', 'skala teks', 'zoom', 'slider', 'stepper', '12px', 'typography']
  },

  // =========================================================================
  // 4. NOTIFICATIONS (6 entri)
  // =========================================================================
  {
    id: 'notifications.sound-chime',
    tabId: 'notifications',
    groupId: 'notifications_export',
    label: {
      jv: 'Suoro Bel Alert (Audio Chime)',
      id: 'Efek Suara Notifikasi (Audio Chime)',
      en: 'Notification Sound Chime'
    },
    desc: {
      jv: 'Setel sworo bel pas Price Alert kesenggol utawa ana pesen penting.',
      id: 'Putar efek suara lonceng ketika Price Alert terpicu.',
      en: 'Play an audio chime whenever a Price Alert is triggered.'
    },
    keywords: ['sound', 'audio', 'chime', 'suara', 'bel', 'ringtone', 'mute', 'alert sound']
  },
  {
    id: 'notifications.desktop-os',
    tabId: 'notifications',
    groupId: 'notifications_export',
    label: {
      jv: 'Notifikasi Desktop OS',
      id: 'Notifikasi Desktop Sistem',
      en: 'System Desktop Notifications'
    },
    desc: {
      jv: 'Kirim pop-up notifikasi asli nang pojok layar OS (Linux, Windows, macOS).',
      id: 'Kirim pop-up notifikasi native sistem operasi di Linux, Windows, atau macOS.',
      en: 'Deliver native operating system toast notifications on Linux, Windows, or macOS.'
    },
    keywords: ['desktop', 'os notification', 'notifikasi desktop', 'native toast', 'popup', 'system alert', 'test desktop']
  },
  {
    id: 'notifications.pine-alerts',
    tabId: 'notifications',
    groupId: 'notifications_export',
    label: {
      jv: 'Notifikasi Indikator (Pine Script)',
      id: 'Notifikasi Indikator (Pine Script)',
      en: 'Pine Script Indicator Alerts'
    },
    desc: {
      jv: 'Aktifno utawa mateni toast, suoro, desktop, Telegram & Discord soko alert() Pine.',
      id: 'Aktifkan atau matikan penyaluran alert() Pine Script ke toast, suara, Telegram, dan Discord.',
      en: 'Control routing of Pine Script alert() signals to toast, audio, desktop, Telegram, and Discord.'
    },
    keywords: ['pine alert', 'indicator notification', 'alert()', 'pine script', 'notifikasi indikator', 'routing']
  },
  {
    id: 'notifications.telegram-bot',
    tabId: 'notifications',
    groupId: 'notifications_export',
    label: {
      jv: 'Notifikasi Bot Telegram',
      id: 'Notifikasi Bot Telegram',
      en: 'Telegram Bot Notifications'
    },
    desc: {
      jv: 'Sambungno Bot Token & Chat ID soko @BotFather gawe nerima alert langsung nang Telegram.',
      id: 'Hubungkan Bot Token dan Chat ID dari @BotFather untuk menerima alert ke Telegram.',
      en: 'Connect your @BotFather Bot Token and Chat ID to push live alerts to Telegram.'
    },
    keywords: ['telegram', 'bot', 'botfather', 'token', 'chat id', 'notif telegram', 'push']
  },
  {
    id: 'notifications.discord-webhook',
    tabId: 'notifications',
    groupId: 'notifications_export',
    label: {
      jv: 'Notifikasi Webhook Discord',
      id: 'Notifikasi Webhook Discord',
      en: 'Discord Webhook Notifications'
    },
    desc: {
      jv: 'Terusno sinyal Price Alert nang channel Discord liwat Webhook URL.',
      id: 'Kirim sinyal Price Alert ke channel Discord menggunakan Webhook URL.',
      en: 'Forward Price Alert signals to a Discord channel via Webhook URL.'
    },
    keywords: ['discord', 'webhook', 'webhook url', 'channel', 'notif discord', 'push']
  },
  {
    id: 'notifications.cloud-relay',
    tabId: 'notifications',
    groupId: 'notifications_export',
    label: {
      jv: 'Cloud Alert Relay 24/7 (Cloudflare Worker)',
      id: 'Cloud Alert Relay 24/7 (Cloudflare Worker)',
      en: '24/7 Cloud Alert Relay (Cloudflare Worker)'
    },
    desc: {
      jv: 'Sambungno Worker Cloudflare pribadimu ben alert Telegram tetep urip meski laptop mati.',
      id: 'Hubungkan Cloudflare Worker pribadi agar alert Telegram aktif 24/7 meski perangkat mati.',
      en: 'Link your own free Cloudflare Worker so Telegram alerts fire 24/7 while offline.'
    },
    keywords: ['cloudflare', 'worker', 'relay', 'cloud relay', '24/7', 'relay_secret', 'shared secret', 'offline alert', 'telegram', '.js']
  },

  // =========================================================================
  // 5. PROFILE (8 entri)
  // =========================================================================
  {
    id: 'profile.avatar',
    tabId: 'profile',
    groupId: 'notifications_export',
    label: {
      jv: 'Foto Profil Trader',
      id: 'Foto Profil Trader',
      en: 'Trader Avatar'
    },
    desc: {
      jv: 'Pasang utawa ganti foto profil kotak (1:1) kanggo Attribution Bar snapshot.',
      id: 'Unggah atau hapus foto profil rasio 1:1 untuk Attribution Bar snapshot.',
      en: 'Upload or remove a square (1:1) avatar shown on snapshot attribution bars.'
    },
    keywords: ['avatar', 'foto profil', 'photo', 'profile picture', 'gambar profil', 'logo']
  },
  {
    id: 'profile.display-name',
    tabId: 'profile',
    groupId: 'notifications_export',
    label: {
      jv: 'Jeneng Trader / Brand',
      id: 'Nama Pengguna (Trader / Brand)',
      en: 'Display Name (Trader / Brand)'
    },
    desc: {
      jv: 'Jeneng utawa brand sing tampil nang Attribution Bar saben ekspor snapshot.',
      id: 'Nama atau inisial brand yang tampil pada Attribution Bar setiap snapshot.',
      en: 'Display name or brand alias rendered inside snapshot attribution bars.'
    },
    keywords: ['display name', 'nama trader', 'brand', 'username', 'profil', 'attribution']
  },
  {
    id: 'profile.handle-bio',
    tabId: 'profile',
    groupId: 'notifications_export',
    label: {
      jv: 'Social Handle & Bio Trader',
      id: 'Social Media Handle & Bio Trader',
      en: 'Social Handle & Trader Bio'
    },
    desc: {
      jv: 'Atur akun X/Telegram lan gaya trading singkat kanggo identitas snapshot.',
      id: 'Isi handle X/Telegram serta bio singkat gaya trading untuk kartu snapshot.',
      en: 'Set your X/Telegram handle and brief trading bio for snapshot cards.'
    },
    keywords: ['handle', 'bio', 'social media', 'twitter', 'x', 'telegram handle', 'deskripsi']
  },
  {
    id: 'profile.anti-theft-watermark',
    tabId: 'profile',
    groupId: 'notifications_export',
    label: {
      jv: 'Watermark Anti-Colong (Anti-Theft)',
      id: 'Watermark Keamanan (Anti-Theft)',
      en: 'Security Watermark (Anti-Theft)'
    },
    desc: {
      jv: 'Aktifno teks watermark miring kustom, atur ketebalan (5% sampai 30%), lan tampilno nang kanvas live.',
      id: 'Aktifkan tanda air diagonal kustom, atur opasitas (5%-30%), dan tampilkan di kanvas aktif.',
      en: 'Enable diagonal anti-theft text watermark, opacity (5%-30%), and live canvas toggle.'
    },
    keywords: ['watermark', 'anti-theft', 'anti-colong', 'tanda air', 'diagonal', 'opacity', 'opasitas', 'security watermark', 'kustom']
  },
  {
    id: 'profile.snapshot-folder',
    tabId: 'profile',
    groupId: 'notifications_export',
    label: {
      jv: 'Folder Nyimpen Snapshot & Preset Cepet',
      id: 'Folder Penyimpanan Snapshot & Preset Cepat',
      en: 'Snapshot Save Directory & Quick Presets'
    },
    desc: {
      jv: 'Pilih folder tujuan ekspor screenshot liwat dialog OS utawa preset Downloads/Pictures.',
      id: 'Pilih direktori ekspor screenshot lewat dialog OS atau preset folder cepat.',
      en: 'Choose the default screenshot output folder or quick Downloads/Pictures presets.'
    },
    keywords: ['snapshot', 'folder snapshot', 'direktori', 'save directory', 'screenshot', 'downloads', 'pictures', 'ekspor']
  },
  {
    id: 'profile.snapshot-resolution',
    tabId: 'profile',
    groupId: 'notifications_export',
    label: {
      jv: 'Resolusi Snapshot (Scale Multiplier)',
      id: 'Resolusi Snapshot (Scale Multiplier)',
      en: 'Snapshot Resolution (Scale Multiplier)'
    },
    desc: {
      jv: 'Tingkat ketajeman gambar sing diekspor mulai HiDPI nganti Ultra HD 6x.',
      id: 'Atur ketajaman gambar tangkapan layar mulai HiDPI hingga Ultra HD 6x.',
      en: 'Control screenshot sharpness from standard HiDPI up to 6x Ultra HD.'
    },
    keywords: ['snapshot', 'resolution', 'resolusi', 'scale multiplier', 'hidpi', 'ultra hd', '6x', '4k', 'export quality']
  },
  {
    id: 'profile.snapshot-frame',
    tabId: 'profile',
    groupId: 'notifications_export',
    label: {
      jv: 'Bingkai & Gaya Ekspor Snapshot Default',
      id: 'Bingkai Branded & Gaya Ekspor Snapshot',
      en: 'Default Snapshot Export Style & Branded Frame'
    },
    desc: {
      jv: 'Pasang bingkai branded lengkap karo Attribution Bar, profil, lan logo trawangan.',
      id: 'Pilih gaya ekspor bawaan dan bingkai branded lengkap dengan Attribution Bar.',
      en: 'Toggle branded export frame complete with attribution bar and terminal mark.'
    },
    keywords: ['snapshot', 'frame', 'branded frame', 'bingkai', 'export style', 'attribution bar', 'gaya ekspor']
  },
  {
    id: 'profile.snapshot-overlays',
    tabId: 'profile',
    groupId: 'notifications_export',
    label: {
      jv: 'Overlay Snapshot (Rega Terakhir & Stempel Waktu)',
      id: 'Overlay Snapshot (Harga Terakhir & Stempel Waktu)',
      en: 'Snapshot Overlays (Last Price & Timestamp)'
    },
    desc: {
      jv: 'Atur apa rega terakhir lan jam analisa lokal dikatutno nang hasil snapshot.',
      id: 'Sertakan harga terakhir dan stempel waktu lokal pada hasil tangkapan layar.',
      en: 'Include last market price and local analysis timestamp inside exported snapshots.'
    },
    keywords: ['snapshot', 'last price', 'harga terakhir', 'timestamp', 'waktu lokal', 'stempel waktu', 'overlay']
  },

  // =========================================================================
  // 6. FEED (3 entri)
  // =========================================================================
  {
    id: 'feed.active-provider',
    tabId: 'feed',
    groupId: 'connectivity_ai',
    label: {
      jv: 'Status Sumber Data Aktif',
      id: 'Feed Aktif Saat Ini',
      en: 'Current Active Feed'
    },
    desc: {
      jv: 'Delok status sambungan lan kesehatan data feed pasar sing lagi urip.',
      id: 'Pantau status koneksi dan kesehatan penyedia data pasar yang sedang aktif.',
      en: 'Inspect connection health and status of the currently active market data feed.'
    },
    keywords: ['feed', 'active feed', 'status koneksi', 'provider', 'sumber data', 'connected', 'stalled', 'blocked']
  },
  {
    id: 'feed.official-exchanges',
    tabId: 'feed',
    groupId: 'connectivity_ai',
    label: {
      jv: 'Bursa & Preset Resmi (Vela Native)',
      id: 'Bursa & Preset Resmi (Vela Native)',
      en: 'Official Exchange Presets (Vela Native)'
    },
    desc: {
      jv: 'Ganti antar provider: Binance, Indodax (IDR), Bitunix, Forex/Emas (Yahoo), lan MT5 lokal.',
      id: 'Pilih penyedia data: Binance, Indodax (IDR), Bitunix, Forex/Emas (Yahoo), dan MT5 lokal.',
      en: 'Switch between Binance, Indodax (IDR), Bitunix, Forex/Gold (Yahoo), and local MT5 feeds.'
    },
    keywords: ['binance', 'indodax', 'bitunix', 'yahoo', 'idr', 'forex', 'gold', 'xauusd', 'tradfi', 'cfd', 'mt5', 'idx', 'saham', 'vela native', 'exchange']
  },
  {
    id: 'feed.custom-node-proxy',
    tabId: 'feed',
    groupId: 'connectivity_ai',
    label: {
      jv: 'Sambungan Node / Proxy Kustom',
      id: 'Koneksi Node / Proxy Kustom',
      en: 'Custom Node / Proxy Connection'
    },
    desc: {
      jv: 'Tambah REST API base URL lan WebSocket stream kustom lengkap karo tes ping.',
      id: 'Tambahkan endpoint REST API dan WebSocket kustom lengkap dengan uji koneksi ping.',
      en: 'Add custom REST API and WebSocket proxy endpoints with built-in ping testing.'
    },
    keywords: ['proxy', 'custom node', 'endpoint', 'rest', 'websocket', 'ws', 'ping', 'custom provider', 'kustom', 'node']
  },

  // =========================================================================
  // 7. BROKER (8 entri across 3 sub-tabs: connection | defaults | guide)
  // =========================================================================
  {
    id: 'broker.risk-acknowledgement',
    tabId: 'broker',
    subTabId: 'connection',
    groupId: 'connectivity_ai',
    label: {
      jv: 'Persetujuan Risiko Mandiri (Unlock Broker)',
      id: 'Persetujuan Risiko Mandiri (Buka Broker)',
      en: 'Self-Custody Risk Acknowledgement'
    },
    desc: {
      jv: 'Tahap wajib sadurunge mbukak kredensial broker. Kabeh API key dienkripsi lokal.',
      id: 'Langkah wajib sebelum membuka pengaturan kredensial broker. API key tersimpan lokal.',
      en: 'Required unlock gate acknowledging local-only credential storage and manual risk.'
    },
    keywords: ['broker', 'risk', 'risiko', 'unlock', 'setuju', 'gas', 'agree', 'self-custody', 'withdrawal']
  },
  {
    id: 'broker.master-switch',
    tabId: 'broker',
    subTabId: 'connection',
    groupId: 'connectivity_ai',
    label: {
      jv: 'Aktifno Tab Manual Order Ticket',
      id: 'Aktifkan Tab Manual Order Ticket',
      en: 'Enable Manual Order Ticket Tab'
    },
    desc: {
      jv: 'Saklar utama kanggo ngetokno utawa nyingidno panel eksekusi order nang dock tengen.',
      id: 'Saklar utama untuk menampilkan atau menyembunyikan tab Order manual di dock kanan.',
      en: 'Master toggle controlling visibility of the Manual Order Ticket in the right dock.'
    },
    keywords: ['order ticket', 'manual order', 'master switch', 'buy sell', 'execution bridge', 'dock kanan', 'opt-in']
  },
  {
    id: 'broker.binance-credentials',
    tabId: 'broker',
    subTabId: 'connection',
    groupId: 'connectivity_ai',
    label: {
      jv: 'Kredensial API Binance (Spot & Futures)',
      id: 'Kredensial API Binance (Spot & Futures)',
      en: 'Binance API Credentials (Spot & Futures)'
    },
    desc: {
      jv: 'Simpen API Key & Secret terenkripsi lokal kanggo mode Spot utawa USD-M Futures.',
      id: 'Simpan API Key & Secret terenkripsi lokal untuk mode pasar Spot atau USD-M Futures.',
      en: 'Store encrypted local API Key & Secret for Binance Spot or USD-M Futures execution.'
    },
    keywords: ['binance', 'api key', 'secret key', 'spot', 'futures', 'usd-m', 'hmac', 'verifikasi', 'broker']
  },
  {
    id: 'broker.bitunix-credentials',
    tabId: 'broker',
    subTabId: 'connection',
    groupId: 'connectivity_ai',
    label: {
      jv: 'Kredensial OpenAPI Bitunix',
      id: 'Kredensial OpenAPI Bitunix',
      en: 'Bitunix OpenAPI Credentials'
    },
    desc: {
      jv: 'Sambungno API Key & Secret Bitunix gawe eksekusi manual perpetual futures.',
      id: 'Hubungkan API Key & Secret Bitunix untuk eksekusi manual perpetual futures.',
      en: 'Connect Bitunix OpenAPI credentials for manual perpetual futures orders.'
    },
    keywords: ['bitunix', 'openapi', 'api key', 'secret', 'perpetual', 'futures', 'broker']
  },
  {
    id: 'broker.mt5-bridge',
    tabId: 'broker',
    subTabId: 'connection',
    groupId: 'connectivity_ai',
    label: {
      jv: 'Local MT5 Socket Bridge & File EA (.mq5)',
      id: 'Local MT5 Socket Bridge & File EA (.mq5)',
      en: 'Local MT5 Socket Bridge & EA File (.mq5)'
    },
    desc: {
      jv: 'Atur endpoint socket lokal, security token, lan undhuh/salin kode EA TrawanganMT5Bridge.',
      id: 'Atur endpoint socket lokal, token keamanan, dan unduh/salin EA TrawanganMT5Bridge.',
      en: 'Configure local MT5 socket endpoint, security token, and download the MQL5 EA bridge.'
    },
    keywords: ['mt5', 'metatrader', 'ea', 'mq5', 'mql5', 'socket bridge', 'security token', 'cfd', 'exness', 'hfm', 'pepperstone']
  },
  {
    id: 'broker.execution-safety',
    tabId: 'broker',
    subTabId: 'defaults',
    groupId: 'connectivity_ai',
    label: {
      jv: 'Kenyamanan & Keamanan Eksekusi',
      id: 'Preferensi Kenyamanan & Keamanan Eksekusi',
      en: 'Execution Comfort & Safety Preferences'
    },
    desc: {
      jv: 'Drag SL/TP instan, one-click order, floating quick Buy/Sell pill, lan suoro feedback EA.',
      id: 'Drag SL/TP instan, one-click order, pill Buy/Sell mengambang, dan audio feedback EA.',
      en: 'Toggle instant SL/TP drag, one-click orders, floating Buy/Sell pill, and EA audio cues.'
    },
    keywords: ['one-click', 'drag sl', 'tp', 'quick buy', 'floating pill', 'audio feedback', 'konfirmasi', 'broker safety']
  },
  {
    id: 'broker.mt5-preset-protection',
    tabId: 'broker',
    subTabId: 'defaults',
    groupId: 'connectivity_ai',
    label: {
      jv: 'Default Pre-Setup Proteksi MT5 (BEP & Trailing)',
      id: 'Default Pre-Setup Proteksi MT5 (BEP & Trailing)',
      en: 'Default MT5 Protection Pre-Setup (BEP & Trailing)'
    },
    desc: {
      jv: 'Otomatis terapno parameter Break Even Point (BEP) & Trailing Stop nang tiket order anyar.',
      id: 'Terapkan otomatis proteksi Break Even Point (BEP) dan Trailing Stop di tiket order baru.',
      en: 'Auto-apply Break Even Point (BEP) and Trailing Stop defaults to new MT5 order tickets.'
    },
    keywords: ['bep', 'break even', 'trailing', 'trailing stop', 'mt5', 'pre-setup', 'armed', 'pending order', 'proteksi']
  },
  {
    id: 'broker.setup-guide',
    tabId: 'broker',
    subTabId: 'guide',
    groupId: 'connectivity_ai',
    label: {
      jv: 'Panduan Lengkap Setup Broker (Step-by-Step)',
      id: 'Panduan Lengkap Setup Broker (Step-by-Step)',
      en: 'Step-by-Step Broker Setup Guide'
    },
    desc: {
      jv: 'Tutorial setup teko nol kanggo Binance API, Bitunix OpenAPI, lan MetaTrader 5 EA.',
      id: 'Tutorial lengkap langkah demi langkah untuk Binance API, Bitunix OpenAPI, dan MT5 EA.',
      en: 'Walkthrough instructions for configuring Binance, Bitunix, and MetaTrader 5 bridge.'
    },
    keywords: ['guide', 'panduan', 'tutorial', 'step-by-step', 'setup mt5', 'metaeditor', 'compile', 'f4', 'f7', 'binance setup']
  },

  // =========================================================================
  // 8. REMBUG (5 entri across 3 sub-tabs: profiles | personas | commands)
  // =========================================================================
  {
    id: 'rembug.llm-profiles',
    tabId: 'rembug',
    subTabId: 'profiles',
    groupId: 'connectivity_ai',
    label: {
      jv: 'Profil LLM (Ollama, LM Studio & Cloud API)',
      id: 'Profil LLM (Ollama, LM Studio & Cloud API)',
      en: 'LLM Profiles (Ollama, LM Studio & Cloud API)'
    },
    desc: {
      jv: 'Atur endpoint Base URL, Model ID, API Key lokal, lan tes koneksi BYOM/BYOK.',
      id: 'Kelola Base URL, Model ID, API Key terenkripsi lokal, serta uji koneksi BYOM/BYOK.',
      en: 'Manage Base URL, Model ID, encrypted local API keys, and connection tests (BYOM/BYOK).'
    },
    keywords: ['rembug', 'llm', 'ollama', 'lm studio', 'openai', 'gemini', 'claude', 'openrouter', 'byok', 'byom', 'api key', 'base url', 'model id', 'ai chat']
  },
  {
    id: 'rembug.default-mutation-mode',
    tabId: 'rembug',
    subTabId: 'profiles',
    groupId: 'connectivity_ai',
    label: {
      jv: 'Mode Mutasi Default (Thread Anyar)',
      id: 'Mode Mutasi Default (Thread Baru)',
      en: 'Default Mutation Mode (New Threads)'
    },
    desc: {
      jv: 'Pilih izin bawaan agen Rembug pas mbukak obrolan anyar.',
      id: 'Tentukan izin mutasi bawaan Rembug setiap kali membuka thread diskusi baru.',
      en: 'Choose the default canvas mutation permission for newly created Rembug threads.'
    },
    keywords: ['rembug', 'mutation mode', 'mode mutasi', 'read-only', 'autonomous', 'thread', 'izin ai']
  },
  {
    id: 'rembug.toolset-footprint',
    tabId: 'rembug',
    subTabId: 'profiles',
    groupId: 'connectivity_ai',
    label: {
      jv: 'Beban Toolset Aktif',
      id: 'Beban Toolset Aktif',
      en: 'Active Toolset Footprint'
    },
    desc: {
      jv: 'Pantau perkiraan pemakaian konteks token soko alat sing dipasang nang Rembug.',
      id: 'Pantau estimasi beban token konteks dari kumpulan tool aktif di Rembug.',
      en: 'Monitor context token footprint of active tools attached to Rembug.'
    },
    keywords: ['rembug', 'toolset', 'token', 'footprint', 'context window', 'beban tool']
  },
  {
    id: 'rembug.personas',
    tabId: 'rembug',
    subTabId: 'personas',
    groupId: 'connectivity_ai',
    label: {
      jv: 'Katalog Persona Rembug',
      id: 'Daftar Persona Rembug',
      en: 'Rembug Persona Catalog'
    },
    desc: {
      jv: 'Gawe, edit, duplikasi/fork, utawa busek karakter gaya analisa AI.',
      id: 'Buat, edit, duplikasi/fork, atau hapus gaya komunikasi dan peran analis AI.',
      en: 'Create, edit, fork, or delete custom AI analyst personas and system prompts.'
    },
    keywords: ['persona', 'personas', 'karakter', 'system prompt', 'fork persona', 'rembug', 'ai personality']
  },
  {
    id: 'rembug.slash-commands',
    tabId: 'rembug',
    subTabId: 'commands',
    groupId: 'connectivity_ai',
    label: {
      jv: 'Slash Commands Rembug',
      id: 'Slash Commands Rembug',
      en: 'Rembug Slash Commands'
    },
    desc: {
      jv: 'Atur pintasan perintah `/` kustom kanggo analisa cepat nang kolom chat Rembug.',
      id: 'Kelola pintasan perintah `/` kustom untuk mempercepat alur diskusi di Rembug.',
      en: 'Configure custom `/` prompt shortcuts for fast workflows inside Rembug chat.'
    },
    keywords: ['slash', 'slash command', 'commands', 'pintasan prompt', 'perintah /', 'rembug', 'shortcut prompt']
  },

  // =========================================================================
  // 9. MCP (5 entri)
  // =========================================================================
  {
    id: 'mcp.server-enable',
    tabId: 'mcp',
    groupId: 'connectivity_ai',
    label: {
      jv: 'Aktifno Server MCP Lokal (127.0.0.1)',
      id: 'Aktifkan Server MCP Lokal (127.0.0.1)',
      en: 'Enable Local MCP Server (127.0.0.1)'
    },
    desc: {
      jv: 'Ngebukak endpoint Streamable HTTP lokal lan file runtime kanggo proxy stdio trawangan-mcp.',
      id: 'Aktifkan endpoint Streamable HTTP loopback dan berkas runtime untuk proxy stdio trawangan-mcp.',
      en: 'Start the loopback Streamable HTTP MCP endpoint and runtime metadata for stdio proxy.'
    },
    keywords: ['mcp', 'local mcp', 'server mcp', '127.0.0.1', 'stdio', 'streamable http', 'ai bridge', 'claude desktop']
  },
  {
    id: 'mcp.allow-mutations',
    tabId: 'mcp',
    groupId: 'connectivity_ai',
    label: {
      jv: 'Idini Mutasi Kanvas (Mode Otonom MCP)',
      id: 'Izinkan Mutasi Kanvas (Mode Otonom MCP)',
      en: 'Allow Canvas Mutations (Autonomous MCP)'
    },
    desc: {
      jv: 'Default OFF. Yen urip, agen AI isok coret chart, masang indikator, lan gawe plan tanpa popup. Broker tetep diblokir.',
      id: 'Default OFF. Jika aktif, agen dapat mengubah chart, indikator, plan, dan alert. Order broker tetap diblokir.',
      en: 'Off by default. Lets MCP agents edit drawings, indicators, plans, and alerts while blocking broker orders.'
    },
    keywords: ['mcp', 'mutation', 'mutasi', 'otonom', 'autonomous', 'read-only', 'source mcp', 'adr-0031']
  },
  {
    id: 'mcp.loopback-port',
    tabId: 'mcp',
    groupId: 'connectivity_ai',
    label: {
      jv: 'Port Loopback Streamable HTTP',
      id: 'Port Loopback Streamable HTTP',
      en: 'Loopback Streamable HTTP Port'
    },
    desc: {
      jv: 'Setel nomor port lokal kanggo sambungan klien MCP eksternal.',
      id: 'Tentukan nomor port loopback lokal untuk koneksi klien MCP.',
      en: 'Configure the local loopback port for external MCP client connections.'
    },
    keywords: ['mcp', 'port', 'loopback', 'http', 'endpoint', 'localhost']
  },
  {
    id: 'mcp.bearer-token',
    tabId: 'mcp',
    groupId: 'connectivity_ai',
    label: {
      jv: 'Bearer Token Lokal (256-bit)',
      id: 'Bearer Token Lokal (256-bit)',
      en: 'Local Bearer Token (256-bit)'
    },
    desc: {
      jv: 'Salin utawa gawe ulang token autentikasi lokal kanggo ngamanake akses MCP.',
      id: 'Salin atau buat ulang token autentikasi 256-bit untuk mengamankan akses server MCP.',
      en: 'Copy or regenerate the 256-bit bearer token protecting local MCP requests.'
    },
    keywords: ['mcp', 'bearer token', 'token', '256-bit', 'auth', 'regenerate', 'keamanan']
  },
  {
    id: 'mcp.client-snippets',
    tabId: 'mcp',
    groupId: 'connectivity_ai',
    label: {
      jv: 'Snippet Konfigurasi Klien, Self-Test & Log',
      id: 'Snippet Konfigurasi Klien, Self-Test & Log',
      en: 'Client Config Snippets, Self-Test & Log'
    },
    desc: {
      jv: 'Salin config Claude Desktop/HTTP, jalanake self-test server/discover, lan pantau 20 aktivitas terakhir.',
      id: 'Salin config Claude Desktop/HTTP, jalankan self-test, dan pantau 20 aktivitas MCP terbaru.',
      en: 'Copy Claude Desktop or HTTP snippets, run self-tests, and inspect recent MCP calls.'
    },
    keywords: ['mcp', 'claude desktop', 'config snippet', 'self-test', 'activity log', 'subscribers', 'discover']
  },

  // =========================================================================
  // 10. SYSTEM (3 entri)
  // =========================================================================
  {
    id: 'system.webgl-telemetry',
    tabId: 'system',
    groupId: 'system',
    label: {
      jv: 'Telemetri WebGL 2.0, RAM & Latency',
      id: 'Telemetri WebGL 2.0, RAM & Latency',
      en: 'WebGL 2.0, RAM & Latency Telemetry'
    },
    desc: {
      jv: 'Pantau FPS render, pemakaian RAM buffer, latensi feed, lan jumlah frame drop.',
      id: 'Pantau FPS render, konsumsi RAM buffer, latensi feed, dan jumlah frame drop.',
      en: 'Monitor WebGL 2.0 rendering FPS, RAM buffer usage, latency, and dropped frames.'
    },
    keywords: ['webgl', 'webgl2', 'telemetry', 'telemetri', 'fps', 'ram', 'memory', 'latency', 'latensi', 'dropped frames', 'gpu', 'performance']
  },
  {
    id: 'system.browser-bridge',
    tabId: 'system',
    groupId: 'system',
    label: {
      jv: 'TradingView Browser Bridge',
      id: 'TradingView Browser Bridge',
      en: 'TradingView Browser Bridge'
    },
    desc: {
      jv: 'Status lan alamat sambungan lokal kanggo jembatan sinkronisasi browser eksternal.',
      id: 'Status dan alamat listener lokal untuk jembatan browser TradingView.',
      en: 'Status and loopback address for the local TradingView browser bridge.'
    },
    keywords: ['bridge', 'browser bridge', 'tradingview', 'listener', 'addr', 'sinkron browser']
  },
  {
    id: 'system.userscript',
    tabId: 'system',
    groupId: 'system',
    label: {
      jv: 'Userscript Browser (Tampermonkey / Violentmonkey)',
      id: 'Userscript Browser (Tampermonkey / Violentmonkey)',
      en: 'Browser Userscript (Tampermonkey / Violentmonkey)'
    },
    desc: {
      jv: 'Salin utawa simpen file `.user.js` kanggo masang jembatan browser nang Chrome/Firefox.',
      id: 'Salin atau unduh berkas `.user.js` untuk dipasang di Tampermonkey atau Violentmonkey.',
      en: 'Copy or download the `.user.js` helper script for Tampermonkey or Violentmonkey.'
    },
    keywords: ['userscript', 'tampermonkey', 'violentmonkey', 'user.js', 'extension', 'browser script', 'ekstensi']
  },

  // =========================================================================
  // 11. ABOUT (4 entri)
  // =========================================================================
  {
    id: 'about.version-updater',
    tabId: 'about',
    groupId: 'system',
    label: {
      jv: 'Versi Aplikasi & Pembaruan (Updater)',
      id: 'Versi Aplikasi & Pembaruan (Updater)',
      en: 'App Version & Updates'
    },
    desc: {
      jv: 'Cek rilis paling anyar, delok catetan rilis GitHub, undhuh/pasang update, utawa cuekno versi.',
      id: 'Periksa versi terbaru, lihat catatan rilis GitHub, pasang update, atau abaikan versi.',
      en: 'Check for new releases, view release notes, install updates, or dismiss badges.'
    },
    keywords: ['update', 'updater', 'pembaruan', 'versi', 'version', 'release notes', 'download', 'restart', 'github release']
  },
  {
    id: 'about.engine-specs',
    tabId: 'about',
    groupId: 'system',
    label: {
      jv: 'Spesifikasi Engine & Arsitektur',
      id: 'Spesifikasi Engine & Arsitektur',
      en: 'Engine & Architecture Specs'
    },
    desc: {
      jv: 'Informasi runtime Tauri v2 Rust, WebGL2 Vela, Pine Script v6, lan database SQLite lokal.',
      id: 'Detail runtime Tauri v2 Rust, WebGL2 Vela, Pine Script v6, dan database SQLite lokal.',
      en: 'Runtime overview of Tauri v2 Rust, WebGL2 Vela, Pine Script v6, and local SQLite.'
    },
    keywords: ['specs', 'engine', 'arsitektur', 'tauri', 'rust', 'sqlite', 'vela', 'pinets', 'spesifikasi']
  },
  {
    id: 'about.license-notice',
    tabId: 'about',
    groupId: 'system',
    label: {
      jv: 'Lisensi Apache 2.0 & Atribusi (NOTICE)',
      id: 'Lisensi Apache 2.0 & Atribusi (NOTICE)',
      en: 'Apache 2.0 License & Attribution (NOTICE)'
    },
    desc: {
      jv: 'Ketentuan lisensi open-source lan kewajiban atribusi pembuat asli nang berkas NOTICE.',
      id: 'Informasi lisensi Apache 2.0 serta kewajiban atribusi eksplisit di berkas NOTICE.',
      en: 'Open-source Apache 2.0 license terms and mandatory creator attribution notice.'
    },
    keywords: ['license', 'lisensi', 'apache', 'notice', 'attribution', 'atribusi', 'copyright', 'open source', 'fork']
  },
  {
    id: 'about.community-links',
    tabId: 'about',
    groupId: 'system',
    label: {
      jv: 'Tautan Resmi, Changelog & Saweria',
      id: 'Tautan Resmi, Changelog & Saweria',
      en: 'Official Links, Changelog & Support'
    },
    desc: {
      jv: 'Akses repo GitHub, riwayat changelog, komunitas diskusi, lan tautan Saweria.',
      id: 'Akses repositori GitHub, riwayat changelog, komunitas, dan dukungan Saweria.',
      en: 'Jump to the GitHub repository, changelog history, community, and Saweria support.'
    },
    keywords: ['github', 'changelog', 'saweria', 'komunitas', 'community', 'support', 'donasi', 'source code', 'links']
  },

  // =========================================================================
  // 12. HELP (3 entri)
  // =========================================================================
  {
    id: 'help.keyboard-shortcuts',
    tabId: 'help',
    groupId: 'system',
    label: {
      jv: 'Daftar Shortcut Keyboard (F1)',
      id: 'Daftar Shortcut Keyboard (F1)',
      en: 'Keyboard Shortcuts Reference (F1)'
    },
    desc: {
      jv: 'Contekan tombol cepet kanggo navigasi chart, replay, gambar, indikator, lan panel.',
      id: 'Panduan lengkap pintasan keyboard untuk navigasi, replay, gambar, dan panel.',
      en: 'Searchable reference of keyboard shortcuts for navigation, replay, tools, and docks.'
    },
    keywords: ['shortcut', 'keyboard', 'pintasan', 'hotkey', 'f1', 'ctrl+k', 'alt+e', 'keybind', 'contekan']
  },
  {
    id: 'help.draw-by-holding',
    tabId: 'help',
    groupId: 'system',
    label: {
      jv: 'Panduan Gestur Draw by Holding & Scribble Erase',
      id: 'Panduan Gestur Draw by Holding & Scribble Erase',
      en: 'Draw by Holding & Scribble Erase Gesture Guide'
    },
    desc: {
      jv: 'Goresno kursor sambil nahan Shift+D utawa ~ kanggo gambar cepet lan hapus zig-zag.',
      id: 'Buka panduan visual gestur menggambar cepat (Shift+D / ~) dan hapus zig-zag.',
      en: 'Visual guide for sketching shapes while holding Shift+D / ~ and zig-zag erasing.'
    },
    keywords: ['gesture', 'gestur', 'draw by holding', 'scribble erase', 'shift+d', 'tilde', 'zig-zag', 'gambar cepat']
  },
  {
    id: 'help.feature-guides',
    tabId: 'help',
    groupId: 'system',
    label: {
      jv: 'Panduan Ringkas Fitur Andalan',
      id: 'Panduan Ringkas Fitur Utama',
      en: 'Core Feature Quick Guides'
    },
    desc: {
      jv: 'Ringkasan Multi-Chart Sync, Pine Script v6 IDE, multi-bursa, lan akses tutorial MT5.',
      id: 'Ringkasan cepat Multi-Chart Sync, Pine Script v6 IDE, data feed, dan tutorial MT5.',
      en: 'Quick summaries for Multi-Chart Sync, Pine Script v6 IDE, exchange feeds, and MT5 setup.'
    },
    keywords: ['guide', 'help', 'bantuan', 'panduan fitur', 'pine ide', 'multi-chart', 'mt5 tutorial', 'quick guide']
  }
] as const;

const GROUP_MAP: ReadonlyMap<SettingsGroupId, SettingsGroupDef> = new Map(
  SETTINGS_GROUPS.map((group) => [group.id, group])
);

const TAB_MAP: ReadonlyMap<SettingsTabId, SettingsTabDef> = new Map(
  SETTINGS_TABS.map((tab) => [tab.id, tab])
);

const ENTRY_MAP: ReadonlyMap<string, SettingsSearchEntry> = new Map(
  SETTINGS_SEARCH_INDEX.map((entry) => [entry.id, entry])
);

/**
 * Daftar kanonis seluruh `settingId` yang dikelompokkan per `SettingsTabId`
 * sebagai acuan pemasangan atribut `data-setting-id` di komponen WS3-WS6.
 */
export const SETTINGS_IDS_BY_TAB: Readonly<Record<SettingsTabId, readonly string[]>> = (() => {
  const grouped: Record<SettingsTabId, string[]> = {
    general: [],
    chart: [],
    appearance: [],
    notifications: [],
    profile: [],
    feed: [],
    broker: [],
    rembug: [],
    mcp: [],
    system: [],
    about: [],
    help: []
  };
  for (const entry of SETTINGS_SEARCH_INDEX) {
    grouped[entry.tabId].push(entry.id);
  }
  return grouped;
})();

/** Helper untuk membuat peta jumlah kecocokan tab bernilai awal 0 bagi ke-12 tab. */
function createEmptyTabMatchCounts(): Record<SettingsTabId, number> {
  return {
    general: 0,
    chart: 0,
    appearance: 0,
    notifications: 0,
    profile: 0,
    feed: 0,
    broker: 0,
    rembug: 0,
    mcp: 0,
    system: 0,
    about: 0,
    help: 0
  };
}

/**
 * Memetakan ID tab legacy atau input opsional menuju target tab/sub-tab kanonis.
 * - `'typography'` -> `{ tabId: 'appearance', subTabId: 'typography' }`
 * - ID valid -> `{ tabId: input }`
 * - Tidak dikenal / `undefined` -> `{ tabId: 'general' }`
 */
export function resolveSettingsTarget(
  input?: LegacySettingsTabId | string
): { tabId: SettingsTabId; subTabId?: string } {
  if (!input) {
    return { tabId: 'general' };
  }
  if (input === 'typography') {
    return { tabId: 'appearance', subTabId: 'typography' };
  }
  if (TAB_MAP.has(input as SettingsTabId)) {
    return { tabId: input as SettingsTabId };
  }
  return { tabId: 'general' };
}

/** Mengambil teks terjemahan sesuai bahasa aktif dengan fallback ke `jv`. */
export function resolveTrText(text: TrText, lang: AppLanguage): string {
  if (lang === 'id') return text.id;
  if (lang === 'en') return text.en;
  return text.jv;
}

/** Mengambil definisi tab berdasarkan `SettingsTabId`. */
export function getSettingsTabDef(tabId: SettingsTabId): SettingsTabDef {
  return TAB_MAP.get(tabId) ?? SETTINGS_TABS[0];
}

/** Mengambil definisi grup berdasarkan `SettingsGroupId`. */
export function getSettingsGroupDef(groupId: SettingsGroupId): SettingsGroupDef {
  return GROUP_MAP.get(groupId) ?? SETTINGS_GROUPS[0];
}

/** Mengambil satu entri pencarian berdasarkan `id` kanonisnya. */
export function getSettingsEntryById(id: string): SettingsSearchEntry | undefined {
  return ENTRY_MAP.get(id);
}

/** Memeriksa apakah token muncul tepat di awal salah satu kata dalam teks. */
function isWordStartMatch(text: string, token: string): boolean {
  let idx = text.indexOf(token);
  while (idx !== -1) {
    if (idx === 0 || /[\s/()\-_,.:&]/.test(text[idx - 1])) {
      return true;
    }
    idx = text.indexOf(token, idx + 1);
  }
  return false;
}

/** Menghitung skor terbaik untuk satu token pada seluruh bahasa label, keywords, dan desc. */
function scoreTokenForEntry(
  entry: SettingsSearchEntry,
  token: string,
  lang: AppLanguage
): number {
  let best = 0;

  const langs: readonly AppLanguage[] = ['jv', 'id', 'en'];
  for (const candidateLang of langs) {
    const label = entry.label[candidateLang].toLowerCase();
    const activeBonus = candidateLang === lang ? 1 : 0;

    if (label === token) {
      best = Math.max(best, 120 + activeBonus * 10);
    } else if (label.startsWith(token)) {
      best = Math.max(best, 90 + activeBonus * 8);
    } else if (isWordStartMatch(label, token)) {
      best = Math.max(best, 75 + activeBonus * 6);
    } else if (label.includes(token)) {
      best = Math.max(best, 60 + activeBonus * 5);
    }
  }

  for (const rawKeyword of entry.keywords) {
    const keyword = rawKeyword.toLowerCase();
    if (keyword === token) {
      best = Math.max(best, 45);
    } else if (keyword.startsWith(token)) {
      best = Math.max(best, 35);
    } else if (keyword.includes(token)) {
      best = Math.max(best, 28);
    }
  }

  for (const candidateLang of langs) {
    const desc = entry.desc[candidateLang].toLowerCase();
    const activeBonus = candidateLang === lang ? 1 : 0;
    if (desc.includes(token)) {
      best = Math.max(best, 15 + activeBonus * 2);
    }
  }

  return best;
}

/** Menghitung bonus kecocokan frasa utuh agar hasil presisi naik ke peringkat teratas. */
function scoreFullQueryBonus(
  entry: SettingsSearchEntry,
  normalizedQuery: string,
  lang: AppLanguage
): number {
  let bonus = 0;
  const langs: readonly AppLanguage[] = ['jv', 'id', 'en'];

  for (const candidateLang of langs) {
    const label = entry.label[candidateLang].toLowerCase();
    const isActive = candidateLang === lang;
    if (label === normalizedQuery) {
      bonus = Math.max(bonus, isActive ? 50 : 40);
    } else if (label.startsWith(normalizedQuery)) {
      bonus = Math.max(bonus, isActive ? 30 : 22);
    } else if (label.includes(normalizedQuery)) {
      bonus = Math.max(bonus, isActive ? 18 : 12);
    }
  }

  if (bonus === 0) {
    for (const rawKeyword of entry.keywords) {
      const keyword = rawKeyword.toLowerCase();
      if (keyword === normalizedQuery) {
        bonus = Math.max(bonus, 10);
      } else if (keyword.includes(normalizedQuery)) {
        bonus = Math.max(bonus, 6);
      }
    }
  }

  return bonus;
}

/**
 * Mesin pencari pengaturan multi-token (AND) lintas bahasa (`jv`, `id`, `en`).
 *
 * Pembobotan: label exact/prefix > label substring > keywords > desc, dengan
 * sedikit boost pada label bahasa aktif untuk memutus seri.
 */
export function searchSettings(query: string, lang: AppLanguage): SettingsSearchOutput {
  const tabMatchCounts = createEmptyTabMatchCounts();
  const normalizedQuery = query.trim().toLowerCase();

  if (!normalizedQuery) {
    return { results: [], tabMatchCounts };
  }

  const tokens = normalizedQuery.split(/\s+/).filter(Boolean);
  const scored: Array<{ result: SettingsSearchResult; index: number }> = [];

  for (let i = 0; i < SETTINGS_SEARCH_INDEX.length; i++) {
    const entry = SETTINGS_SEARCH_INDEX[i];
    let totalScore = 0;
    let matchedAll = true;

    for (const token of tokens) {
      const tokenScore = scoreTokenForEntry(entry, token, lang);
      if (tokenScore === 0) {
        matchedAll = false;
        break;
      }
      totalScore += tokenScore;
    }

    if (!matchedAll) {
      continue;
    }

    totalScore += scoreFullQueryBonus(entry, normalizedQuery, lang);
    tabMatchCounts[entry.tabId] += 1;
    scored.push({
      result: { entry, score: totalScore },
      index: i
    });
  }

  scored.sort((a, b) => {
    if (b.result.score !== a.result.score) {
      return b.result.score - a.result.score;
    }
    return a.index - b.index;
  });

  return {
    results: scored.map((item) => item.result),
    tabMatchCounts
  };
}
