<script lang="ts">
  import { onDestroy } from 'svelte';
  import {
    SlidersHorizontal,
    RotateCcw,
    Star,
    Crosshair,
    Move,
    Coins,
    PenTool,
    Layers,
    Save
  } from '@lucide/svelte';
  import type { AppSettings, Timeframe } from '../../types/market';
  import { timelineMarksController } from '../../services/timelineMarksController';
  import type { MarketSession } from '../../services/marketSessionService';
  import ToggleSwitch from '../common/ToggleSwitch.svelte';
  import { SettingsSection, SettingRow } from './primitives';
  import { tr, trInstant } from '../../i18n';
  import './primitives/settings-shared.css';

  interface Props {
    settings: AppSettings;
    onUpdateSettings: (newSettings: Partial<AppSettings>) => void;
    onClose: () => void;
    onOpenChartSettings?: (section?: string) => void;
    onSaveChartAsDefault?: () => Promise<boolean> | boolean;
    onResetChartFactory?: () => void;
    sessionState?: { session: MarketSession; sessionAvailable: boolean };
    onSetSession?: (mode: MarketSession) => void;
  }

  let {
    settings,
    onUpdateSettings,
    onClose,
    onOpenChartSettings,
    onSaveChartAsDefault,
    onResetChartFactory,
    sessionState,
    onSetSession
  }: Props = $props();

  const ALL_AVAILABLE_TIMEFRAMES = [
    { id: '1m', label: '1m' },
    { id: '3m', label: '3m' },
    { id: '5m', label: '5m' },
    { id: '15m', label: '15m' },
    { id: '30m', label: '30m' },
    { id: '45m', label: '45m' },
    { id: '1h', label: '1h' },
    { id: '2h', label: '2h' },
    { id: '4h', label: '4h' },
    { id: '6h', label: '6h' },
    { id: '12h', label: '12h' },
    { id: '1D', label: '1D' },
    { id: '1W', label: '1W' },
    { id: '1M', label: '1M' }
  ];

  let saveDefaultFeedback = $state<string | null>(null);
  let resetChartFeedback = $state<string | null>(null);
  let saveDefaultFeedbackTimer: ReturnType<typeof setTimeout> | null = null;
  let resetChartFeedbackTimer: ReturnType<typeof setTimeout> | null = null;

  let currentGridMode = $derived(settings.gridMode || (settings.showGrid === false ? 'hidden' : 'normal'));
  let isMacroMarksVisible = $state(timelineMarksController.isGroupVisible('macro'));
  let isMacroHighImpactOnly = $state(timelineMarksController.isMacroHighImpactOnly());
  let isTradesMarksVisible = $state(timelineMarksController.isGroupVisible('trades'));
  let isJournalMarksVisible = $state(timelineMarksController.isGroupVisible('journal'));

  // Prioritaskan state sesi langsung dari ChartSessionController.
  let currentMarketSession = $derived(sessionState?.session ?? settings.marketSession ?? 'regular');
  let isSessionAvailable = $derived(sessionState?.sessionAvailable ?? false);

  function toggleMacroMarks() {
    const next = !isMacroMarksVisible;
    timelineMarksController.setGroupVisible('macro', next);
    isMacroMarksVisible = next;
  }

  function toggleMacroHighImpactOnly() {
    if (!isMacroMarksVisible) return;
    const next = !isMacroHighImpactOnly;
    timelineMarksController.setMacroHighImpactOnly(next);
    isMacroHighImpactOnly = next;
  }

  function toggleTradesMarks() {
    const next = !isTradesMarksVisible;
    timelineMarksController.setGroupVisible('trades', next);
    isTradesMarksVisible = next;
  }

  function toggleJournalMarks() {
    const next = !isJournalMarksVisible;
    timelineMarksController.setGroupVisible('journal', next);
    isJournalMarksVisible = next;
  }

  function handleToggleFavFromSettings(tf: string) {
    const current = settings.favoriteTimeframes || ['1m', '5m', '15m', '1h', '4h', '1D'];
    if (current.includes(tf)) {
      if (current.length <= 1) return;
      onUpdateSettings({ favoriteTimeframes: current.filter((t) => t !== tf) });
    } else {
      onUpdateSettings({ favoriteTimeframes: [...current, tf] });
    }
  }

  function handleToggleSync(key: 'crosshair' | 'viewport' | 'symbol' | 'drawings' | 'indicators') {
    const currentSync = settings.syncConfig || {
      crosshair: true,
      viewport: true,
      symbol: false,
      drawings: true,
      indicators: true
    };
    const updatedSync = {
      ...currentSync,
      [key]: !currentSync[key]
    };
    onUpdateSettings({ syncConfig: updatedSync });
  }

  async function handleSaveChartAsDefaultClick() {
    if (onSaveChartAsDefault) {
      const ok = await onSaveChartAsDefault();
      saveDefaultFeedback = ok
        ? trInstant(
            '✓ Sip! Setelan chart wis disimpen dadi default permanen!',
            '✓ Konfigurasi chart disimpan sebagai default permanen!',
            '✓ Chart configuration saved as permanent default!'
          )
        : trInstant(
            'Gagal nyimpen setelan chart default.',
            'Gagal menyimpan konfigurasi chart default.',
            'Failed to save default chart configuration.'
          );
      if (saveDefaultFeedbackTimer) clearTimeout(saveDefaultFeedbackTimer);
      saveDefaultFeedbackTimer = setTimeout(() => {
        saveDefaultFeedbackTimer = null;
        saveDefaultFeedback = null;
      }, 3000);
    }
  }

  function handleResetChartFactoryClick() {
    if (onResetChartFactory) {
      onResetChartFactory();
      resetChartFeedback = trInstant(
        '✓ Werna candle wis dibalikno nang setelan pabrik!',
        '✓ Konfigurasi lilin dikembalikan ke default pabrik!',
        '✓ Candlestick configuration restored to factory defaults!'
      );
      if (resetChartFeedbackTimer) clearTimeout(resetChartFeedbackTimer);
      resetChartFeedbackTimer = setTimeout(() => {
        resetChartFeedbackTimer = null;
        resetChartFeedback = null;
      }, 3000);
    }
  }

  onDestroy(() => {
    if (saveDefaultFeedbackTimer) {
      clearTimeout(saveDefaultFeedbackTimer);
      saveDefaultFeedbackTimer = null;
    }
    if (resetChartFeedbackTimer) {
      clearTimeout(resetChartFeedbackTimer);
      resetChartFeedbackTimer = null;
    }
  });
</script>

<div class="settings-page">
  <!-- Seksi 1: Kebersihan & Tampilan Kanvas -->
  <SettingsSection
    title={$tr('Resik-Resik & Tampilan Kanvas Chart', 'Kebersihan & Tampilan Canvas', 'Canvas Cleanliness & Display')}
  >
    <SettingRow
      settingId="chart.grid-mode"
      label={$tr('Garis Kotak Latar (Grid Lines)', 'Garis Grid Latar (Grid Lines)', 'Background Grid Lines')}
      description={$tr(
        'Ketokno garis bantu rega karo waktu nganggo pilihan ketebalan.',
        'Tampilkan pemandu koordinat harga dan waktu dengan pilihan intensitas garis.',
        'Display price and time coordinate grid lines with adjustable intensity.'
      )}
    >
      <div class="chip-group" role="radiogroup" aria-label="Garis Grid">
        <button
          type="button"
          class="settings-chip {currentGridMode === 'normal' ? 'active' : ''}"
          onclick={() => onUpdateSettings({ gridMode: 'normal', showGrid: true })}
          title={$tr('Garis grid ketok jelas standar tema', 'Garis grid tampil jelas dengan opasitas tema standar', 'Standard grid visibility')}
        >
          <span>Normal</span>
        </button>
        <button
          type="button"
          class="settings-chip {currentGridMode === 'dimmed' ? 'active' : ''}"
          onclick={() => onUpdateSettings({ gridMode: 'dimmed', showGrid: true })}
          title={$tr('Garis grid remeng-remeng alus', 'Garis grid samar dan redup (transparan halus)', 'Subtle dimmed grid lines')}
        >
          <span>{$tr('Remeng', 'Redup', 'Dimmed')}</span>
        </button>
        <button
          type="button"
          class="settings-chip {currentGridMode === 'hidden' ? 'active' : ''}"
          onclick={() => onUpdateSettings({ gridMode: 'hidden', showGrid: false })}
          title={$tr('Singidno kabeh garis grid ben kanvas resik pol', 'Sembunyikan seluruh garis koordinat horizontal dan vertikal', 'Hide all horizontal and vertical grid lines')}
        >
          <span>{$tr('Singidno', 'Sembunyi', 'Hidden')}</span>
        </button>
      </div>
    </SettingRow>

    <SettingRow
      settingId="chart.watermark"
      label={$tr('Watermark Simbol Gede', 'Watermark Simbol Besar', 'Large Symbol Watermark')}
      description={$tr(
        'Ketokno tulisan simbol samar nang mburine candlestick.',
        'Tampilkan watermark samar di belakang candlestick.',
        'Show subtle ticker watermark behind candlesticks.'
      )}
    >
      <ToggleSwitch
        checked={Boolean(settings.showWatermark)}
        ariaLabel="Watermark Simbol Besar"
        onchange={(next) => onUpdateSettings({ showWatermark: next })}
      />
    </SettingRow>

    <SettingRow
      settingId="chart.volume-overlay"
      label={$tr('Balok Volume Market (Native Overlay)', 'Histogram Volume Pasar (Native Overlay)', 'Market Volume Histogram (Native Overlay)')}
      description={$tr(
        'Ketokno bar volume WebGL2 nang ngisor kanvas candle utama.',
        'Tampilkan bar volume WebGL2 di dasar panel candlestick harga utama.',
        'Render WebGL2 volume bars along the bottom of the main price pane.'
      )}
    >
      <ToggleSwitch
        checked={settings.showVolume !== false}
        ariaLabel="Histogram Volume Pasar"
        onchange={(next) => onUpdateSettings({ showVolume: next })}
      />
    </SettingRow>

    <SettingRow
      settingId="chart.hollow-candles"
      label={$tr('Hollow Candles (Candle Munggah Bolong)', 'Hollow Candles (Body Bullish Transparan)', 'Hollow Candles (Transparent Bullish Body)')}
      description={$tr(
        'Kosongno jeroan awak candle bullish, nyisakno garis pinggir & sumbu.',
        'Kosongkan isian body lilin naik (bullish) dengan garis tepi & sumbu mengikuti warna tema.',
        'Render bullish candles with hollow bodies and themed borders/wicks.'
      )}
    >
      <ToggleSwitch
        checked={Boolean(settings.hollowCandles)}
        ariaLabel="Hollow Candles"
        onchange={(next) => onUpdateSettings({ hollowCandles: next })}
      />
    </SettingRow>

    <SettingRow
      settingId="chart.main-pane-opacity"
      label={$tr('Transparansi Objek Pane Utama', 'Opasitas Objek Pane Utama', 'Main Pane Objects Opacity')}
      badge={`${Math.round((settings.mainPaneObjectsOpacity ?? 1) * 100)}%`}
      description={$tr(
        'Remengno indikator overlay, volume, VPVR, karo gambar nang pane utama tanpa ngganggu candle.',
        'Redupkan indikator overlay, volume overlay, VPVR, dan gambar pada pane harga utama tanpa memengaruhi lilin.',
        'Dim overlay indicators, volume, VPVR, and drawings on the main pane without affecting candles.'
      )}
    >
      <div class="opacity-slider-wrap">
        <input
          type="range"
          min="0.1"
          max="1"
          step="0.05"
          aria-label="Opasitas Objek Pane Utama"
          value={settings.mainPaneObjectsOpacity ?? 1}
          oninput={(e) => onUpdateSettings({ mainPaneObjectsOpacity: parseFloat(e.currentTarget.value) })}
          class="opacity-range"
        />
        <span class="mono-nums opacity-val">
          {Math.round((settings.mainPaneObjectsOpacity ?? 1) * 100)}%
        </span>
      </div>
    </SettingRow>

    <SettingRow
      settingId="chart.bar-replay"
      label="Bar Replay Controller"
      description={$tr(
        'Ketokno toolbar simulasi puter ulang candle lawas nang ndhuwur chart.',
        'Tampilkan toolbar replay candle historis di atas grafik.',
        'Show historical candle replay controls above the chart.'
      )}
    >
      <ToggleSwitch
        checked={Boolean(settings.showReplayBar)}
        ariaLabel="Bar Replay Controller"
        onchange={(next) => onUpdateSettings({ showReplayBar: next })}
      />
    </SettingRow>

    <SettingRow
      settingId="chart.trading-session"
      label={$tr('Jam Sesi Bursa (RTH / ETH)', 'Sesi Perdagangan (RTH / ETH)', 'Trading Sessions (RTH / ETH)')}
      description={isSessionAvailable
        ? $tr(
            'Pilih Regular Trading Hours (RTH) utawa Extended Hours (ETH) lengkap karo warna Pre-Market & Post-Market.',
            'Pilih Regular Trading Hours (RTH) atau Extended Hours (ETH) dengan shading Pre-Market & Post-Market.',
            'Switch between Regular Trading Hours (RTH) and Extended Hours (ETH) with Pre/Post-Market shading.'
          )
        : $tr(
            'Khusus saham & indeks Yahoo Finance. Market kripto 24/7 otomatis nyuekno shading sesi iki.',
            'Aktif untuk saham & indeks Yahoo Finance. Pasar kripto 24/7 otomatis mengabaikan shading sesi.',
            'Active for Yahoo Finance equities & indices. 24/7 crypto markets ignore session shading.'
          )}
    >
      <div class="chip-group" role="group" aria-label="Pilihan Sesi Perdagangan">
        <button
          type="button"
          class="settings-chip {currentMarketSession === 'regular' ? 'active' : ''}"
          onclick={() => {
            if (onSetSession) {
              onSetSession('regular');
            } else {
              onUpdateSettings({ marketSession: 'regular' });
            }
          }}
          title="Regular Trading Hours (RTH)"
        >
          <span>RTH</span>
        </button>
        <button
          type="button"
          class="settings-chip {currentMarketSession === 'extended' ? 'active' : ''}"
          onclick={() => {
            if (onSetSession) {
              onSetSession('extended');
            } else {
              onUpdateSettings({ marketSession: 'extended' });
            }
          }}
          title="Extended Trading Hours (ETH)"
        >
          <span>ETH</span>
        </button>
      </div>
    </SettingRow>
  </SettingsSection>

  <!-- Seksi 2: Skala Harga & Label Sumbu Kanan -->
  <SettingsSection
    title={$tr('Skala Rega & Badge Sumbu Tengen', 'Skala Harga & Label Sumbu Kanan', 'Price Scale & Right Axis Labels')}
    subtitle={$tr(
      'Setel garis rega mendatar karo label rega nang sumbu tengen chart.',
      'Atur visibilitas garis harga horizontal dan label badge harga pada skala sumbu kanan.',
      'Configure horizontal price lines and value badges along the right-hand price scale.'
    )}
  >
    <SettingRow
      settingId="chart.current-price-line"
      label={$tr('Garis Rega Saiki (Current Price Line)', 'Garis Harga Terakhir (Current Price Line)', 'Current Price Line')}
      description={$tr(
        'Ketokno garis mendatar teko rega candle urip sampek skala tengen.',
        'Tampilkan garis horizontal dinamis yang membentang dari harga lilin aktif ke skala kanan.',
        'Draw a live horizontal line from the current bar price to the right scale.'
      )}
    >
      <ToggleSwitch
        checked={settings.showCurrentPriceLine !== false}
        label="Garis Harga Terakhir"
        onchange={(next) => onUpdateSettings({ showCurrentPriceLine: next })}
      />
    </SettingRow>

    <SettingRow
      settingId="chart.bar-countdown"
      label={$tr('Countdown Tutup Candle', 'Hitung Mundur Penutupan Lilin', 'Countdown to Bar Close')}
      description={$tr(
        'Ketokno sisa waktu sakdurunge candle saiki ganti candle anyar.',
        'Tampilkan hitung mundur waktu penutupan lilin aktif pada sumbu harga kanan.',
        'Display remaining time before the active candlestick closes.'
      )}
    >
      <ToggleSwitch
        checked={Boolean(settings.showPriceScaleCountdown)}
        label="Hitung Mundur Penutupan Lilin"
        onchange={(next) => onUpdateSettings({ showPriceScaleCountdown: next })}
      />
    </SettingRow>

    <SettingRow
      settingId="chart.indicator-price-labels"
      label={$tr('Badge Angka Indikator nang Sumbu Tengen', 'Label Nilai Indikator di Skala Kanan', 'Indicator Value Labels on Scale')}
      description={$tr(
        'Ketokno angka terakhir teko indikator sing lagi dipasang nang sumbu tengen.',
        'Tampilkan badge angka nilai terakhir dari indikator teknikal aktif pada sumbu harga kanan.',
        'Show latest value badges for active technical indicators on the price axis.'
      )}
    >
      <ToggleSwitch
        checked={settings.showIndicatorPriceLabels !== false}
        label="Label Nilai Indikator di Skala Kanan"
        onchange={(next) => onUpdateSettings({ showIndicatorPriceLabels: next })}
      />
    </SettingRow>

    <SettingRow
      settingId="chart.drawing-price-labels"
      label={$tr('Badge Rega Posisi Long/Short & Gambar', 'Label Harga Posisi Long/Short & Gambar', 'Drawing & Long/Short Price Labels')}
      description={$tr(
        'Ketokno badge rega Entry, TP, karo SL nang sumbu tengen.',
        'Tampilkan badge harga entry, target keuntungan (TP), dan batas rugi (SL) di sumbu kanan.',
        'Show Entry, TP, and SL price badges for drawings on the right axis.'
      )}
    >
      <ToggleSwitch
        checked={settings.showDrawingPriceLabels !== false}
        label="Label Harga Posisi Long/Short & Gambar"
        onchange={(next) => onUpdateSettings({ showDrawingPriceLabels: next })}
      />
    </SettingRow>

    <SettingRow
      settingId="chart.alert-lines"
      label={$tr('Garis Price Alert nang Chart', 'Garis Price Alert di Grafik', 'Price Alert Lines on Chart')}
      description={$tr(
        'Ketokno garis & label alert nang kanvas (meski disingidno, alarm tetep jalan nang mburi layar).',
        'Tampilkan garis & label alert pada kanvas (notifikasi latar belakang tetap berjalan saat disembunyikan).',
        'Render alert lines on canvas (background alert monitoring stays active when hidden).'
      )}
    >
      <ToggleSwitch
        checked={settings.showAlertLines !== false}
        label="Garis Price Alert di Grafik"
        onchange={(next) => onUpdateSettings({ showAlertLines: next })}
      />
    </SettingRow>
  </SettingsSection>

  <!-- Seksi 3: Penanda Garis Waktu & Berita Makro -->
  <SettingsSection
    title={$tr('Tenger Garis Waktu & Berita Makro (Timeline Marks)', 'Penanda Garis Waktu & Peristiwa Pasar (Timeline Marks)', 'Timeline Marks & Market Events')}
    subtitle={$tr(
      'Pasang tenger rilis berita makro, eksekusi plan, karo catetan jurnal nang garis waktu ngisor chart.',
      'Tampilkan penanda peristiwa ekonomi makro, eksekusi trading plan, dan catatan jurnal pada sumbu waktu chart.',
      'Display macroeconomic releases, trade plan fills, and journal pins along the time axis.'
    )}
  >
    <SettingRow
      settingId="chart.macro-events"
      label={$tr('Berita Kalender Makroekonomi (FOMC, CPI, NFP)', 'Acara Kalender Makroekonomi (FOMC, CPI, NFP)', 'Macroeconomic Calendar Events (FOMC, CPI, NFP)')}
      description={$tr(
        'Ketokno bunderan tenger berita ekonomi nang sumbu waktu chart.',
        'Tampilkan titik penanda rilis ekonomi pada sumbu waktu chart.',
        'Show economic release markers along the chart timeline.'
      )}
    >
      <ToggleSwitch
        checked={isMacroMarksVisible}
        label="Acara Kalender Makroekonomi"
        onchange={() => toggleMacroMarks()}
      />
    </SettingRow>

    <SettingRow
      settingId="chart.high-impact-only"
      label={$tr('Mung Berita High Impact Wae', 'Hanya High Impact di Chart', 'High-Impact Events Only')}
      description={$tr(
        'Singidno berita ecek-ecek (Medium/Low) ben chart gak rame.',
        'Sembunyikan penanda event Medium dan Low Impact dari sumbu waktu chart.',
        'Hide Medium and Low impact markers from the chart timeline.'
      )}
      disabled={!isMacroMarksVisible}
    >
      <ToggleSwitch
        checked={isMacroHighImpactOnly}
        disabled={!isMacroMarksVisible}
        label="Hanya High Impact di Chart"
        onchange={() => toggleMacroHighImpactOnly()}
      />
    </SettingRow>

    <SettingRow
      settingId="chart.trade-plan-marks"
      label={$tr('Tenger Titik Trade Plan (Entry, TP, SL)', 'Titik Eksekusi Rencana Trading (Entry, TP, SL)', 'Trade Plan Touch Markers (Entry, TP, SL)')}
      description={$tr(
        'Ketokno ikon tenger pas candle nyenggol level Entry, TP, utawa SL plan-mu.',
        'Tampilkan penanda glyph visual pada lilin di mana order plan terisi atau tersentuh.',
        'Display glyph markers on bars where trade plan levels were touched.'
      )}
    >
      <ToggleSwitch
        checked={isTradesMarksVisible}
        label="Titik Eksekusi Rencana Trading"
        onchange={() => toggleTradesMarks()}
      />
    </SettingRow>

    <SettingRow
      settingId="chart.journal-pins"
      label={$tr('Catetan Jurnal & Tesis Trader', 'Catatan Jurnal & Tesis Trader', 'Trader Journal & Thesis Pins')}
      description={$tr(
        'Tempelno catetan evaluasi pribadimu nang candle jam tertentu.',
        'Sematkan anotasi personal dan catatan evaluasi pada timestamp candle tertentu.',
        'Pin personal annotations and review notes onto specific bar timestamps.'
      )}
    >
      <ToggleSwitch
        checked={isJournalMarksVisible}
        label="Catatan Jurnal & Tesis Trader"
        onchange={() => toggleJournalMarks()}
      />
    </SettingRow>

    <SettingRow
      label={$tr('Setelan Lanjutan Events (Vela Events Tab)', 'Detail Pengaturan Events (Vela Events Tab)', 'Advanced Events Settings (Vela Events Tab)')}
      description={$tr(
        'Bukak setelan lengkap penanda event nang dialog asli Vela.',
        'Buka konfigurasi lanjutan penanda peristiwa pada dialog bawaan chart.',
        'Open detailed event marker settings in the native Vela dialog.'
      )}
    >
      <button
        type="button"
        class="settings-btn"
        onclick={() => {
          onClose();
          onOpenChartSettings?.('Events');
        }}
        title={$tr('Bukak dialog setelan events Vela', 'Buka dialog pengaturan events bawaan Vela', 'Open Vela events settings')}
      >
        <SlidersHorizontal size={13} />
        <span>{$tr('Bukak Events Settings', 'Buka Events Settings', 'Open Events Settings')}</span>
      </button>
    </SettingRow>
  </SettingsSection>

  <!-- Seksi 4: Properti Candle VelaChart & Reset Pabrik -->
  <SettingsSection
    settingId="chart.vela-properties"
    title={$tr('Werna Candle & Oprekan VelaChart', 'Warna Lilin & Tampilan VelaChart', 'Candlestick Colors & VelaChart Settings')}
    subtitle={$tr(
      'Bukak dialog candle asli Vela, simpen dadi default permanen, utawa balikno nang setelan pabrik.',
      'Buka dialog properti lilin bawaan Vela, simpan sebagai default permanen, atau kembalikan ke pabrik.',
      'Open native Vela candle properties, save permanent defaults, or reset to factory settings.'
    )}
  >
    <SettingRow
      label={$tr('Setelan Candle & Bar (Vela Settings)', 'Pengaturan Lilin & Bar (Vela Settings)', 'Candle & Bar Properties (Vela Settings)')}
      description={$tr(
        'Oprek werna candle, garis pinggir, sumbu, jarak bar, karo animasi liwat modal VelaChart.',
        'Kustomisasi warna candle, borders, wick, spacing, dan animasi via modal VelaChart.',
        'Customize candle colors, borders, wicks, bar spacing, and animations via VelaChart modal.'
      )}
    >
      <button
        type="button"
        class="settings-btn"
        onclick={() => {
          onClose();
          onOpenChartSettings?.('Symbol');
        }}
        title={$tr('Bukak dialog setelan candle Vela', 'Buka dialog pengaturan lilin Vela', 'Open Vela candle settings')}
      >
        <SlidersHorizontal size={13} />
        <span>{$tr('Bukak Chart Settings', 'Buka Chart Settings', 'Open Chart Settings')}</span>
      </button>
    </SettingRow>

    <SettingRow
      label={$tr('Simpen Setelan Chart dadi Default', 'Simpan Konfigurasi Chart sebagai Default', 'Save Current Chart Setup as Default')}
      description={$tr(
        'Dadekno werna candle, skala, karo tampilan Vela saiki dadi patokan default permanen.',
        'Jadikan warna lilin, skala, dan tampilan Vela saat ini sebagai preset konfigurasi default permanen.',
        'Save current Vela colors, scales, and layout properties as your permanent default.'
      )}
    >
      <button
        type="button"
        class="settings-btn settings-btn-primary"
        onclick={handleSaveChartAsDefaultClick}
        title={$tr('Simpen setelan chart saiki dadi default permanen', 'Simpan konfigurasi chart saat ini sebagai default permanen', 'Save current chart setup as default')}
      >
        <Save size={12} />
        <span>{$tr('Simpen dadi Default', 'Simpan sebagai Default', 'Save as Default')}</span>
      </button>

      {#snippet footer()}
        {#if saveDefaultFeedback}
          <span class="action-feedback mono-nums">{saveDefaultFeedback}</span>
        {/if}
      {/snippet}
    </SettingRow>

    <SettingRow
      label={$tr('Balikno Setelan Candle nang Awal Pabrik', 'Reset Konfigurasi Lilin ke Default Pabrik', 'Reset Candle Properties to Factory Defaults')}
      description={$tr(
        'Busek setelan default oprekanmu lan balikno werna asli Vela.',
        'Hapus preset konfigurasi default yang pernah disimpan dan kembalikan ke warna awal bawaan Vela.',
        'Clear saved overrides and restore original Vela candlestick defaults.'
      )}
    >
      <button
        type="button"
        class="settings-btn settings-btn-danger"
        onclick={handleResetChartFactoryClick}
        title={$tr('Balikno setelan candle nang pabrik', 'Kembalikan konfigurasi lilin ke default pabrik', 'Restore factory candle defaults')}
      >
        <RotateCcw size={12} />
        <span>{$tr('Balikno Pabrik', 'Reset ke Pabrik', 'Factory Reset')}</span>
      </button>

      {#snippet footer()}
        {#if resetChartFeedback}
          <span class="action-feedback mono-nums">{resetChartFeedback}</span>
        {/if}
      {/snippet}
    </SettingRow>
  </SettingsSection>

  <!-- Seksi 5: Timeframe (Default + Favorit) -->
  <SettingsSection
    title={$tr('Timeframe Default & Sematan Favorit', 'Timeframe Default & Sematan Favorit', 'Default & Favorite Timeframes')}
    subtitle={$tr(
      'Atur interval candle awal kanggo tab anyar lan pilih timeframe sing mejeng nang bilah ndhuwur.',
      'Atur interval lilin bawaan untuk panel baru dan kelola timeframe favorit pada header grafik.',
      'Set the default interval for new panes and pin quick-access timeframes to the top toolbar.'
    )}
  >
    <SettingRow
      settingId="chart.default-timeframe"
      label={$tr('Timeframe Default (Aplikasi & Multi-Chart)', 'Timeframe Default (Aplikasi & Multi-Chart)', 'Default Timeframe (App & Multi-Chart)')}
      description={$tr(
        'Timeframe candle awal pas mbukak aplikasi utawa mbukak panel anyar.',
        'Interval lilin bawaan saat aplikasi dibuka dan saat panel baru terbentuk.',
        'Initial candle interval when launching the app or spawning new panes.'
      )}
    >
      <select
        class="settings-select mono-nums"
        value={settings.defaultTimeframe || '15m'}
        onchange={(e) => {
          const nextTimeframe: Timeframe = e.currentTarget.value;
          onUpdateSettings({ defaultTimeframe: nextTimeframe });
        }}
      >
        <optgroup label={$tr('Menitan', 'Menit', 'Minutes')}>
          <option value="1m">1m (1 {$tr('Menit', 'Menit', 'Min')})</option>
          <option value="3m">3m (3 {$tr('Menit', 'Menit', 'Min')})</option>
          <option value="5m">5m (5 {$tr('Menit', 'Menit', 'Min')})</option>
          <option value="15m">15m (15 {$tr('Menit - Day Trading', 'Menit - Day Trading', 'Min - Day Trading')})</option>
          <option value="30m">30m (30 {$tr('Menit', 'Menit', 'Min')})</option>
          <option value="45m">45m (45 {$tr('Menit', 'Menit', 'Min')})</option>
        </optgroup>
        <optgroup label={$tr('Jaman', 'Jam', 'Hours')}>
          <option value="1h">1h (1 {$tr('Jam - Swing MTF', 'Jam - Swing MTF', 'Hour - Swing MTF')})</option>
          <option value="2h">2h (2 {$tr('Jam', 'Jam', 'Hours')})</option>
          <option value="4h">4h (4 {$tr('Jam - HTF Analisa', 'Jam - HTF Analisis', 'Hours - HTF Analysis')})</option>
          <option value="6h">6h (6 {$tr('Jam', 'Jam', 'Hours')})</option>
          <option value="12h">12h (12 {$tr('Jam', 'Jam', 'Hours')})</option>
        </optgroup>
        <optgroup label={$tr('Dinoan & Mingguan', 'Hari & Pekan', 'Days & Weeks')}>
          <option value="1D">1D (1 {$tr('Dino - Trend Utama', 'Hari - Trend Utama', 'Day - Primary Trend')})</option>
          <option value="1W">1W (1 {$tr('Minggu', 'Pekan', 'Week')})</option>
          <option value="1M">1M (1 {$tr('Wulan', 'Bulan', 'Month')})</option>
        </optgroup>
      </select>
    </SettingRow>

    <SettingRow
      settingId="chart.favorite-timeframes"
      label={$tr('Sematan Timeframe Favorit nang Header', 'Timeframe Favorit di Header', 'Pinned Header Timeframes')}
      description={$tr(
        'Klik bintang gawe masang utawa nyopot timeframe teko bilah navigasi ndhuwur.',
        'Pilih timeframe mana saja yang tampil di bilah navigasi kilat header grafik.',
        'Click to pin or unpin quick-access intervals in the top chart bar.'
      )}
      stacked
    >
      <div class="tf-favorites-chips-grid">
        {#each ALL_AVAILABLE_TIMEFRAMES as tfOpt (tfOpt.id)}
          {@const isStarred = (settings.favoriteTimeframes || ['1m', '5m', '15m', '1h', '4h', '1D']).includes(tfOpt.id)}
          <button
            type="button"
            class="settings-chip tf-chip {isStarred ? 'starred' : ''}"
            title="{isStarred ? $tr('Copot teko header', 'Lepas sematan', 'Unpin') : $tr('Pasang nang header', 'Sematkan ke bilah atas', 'Pin to header')} {tfOpt.label}"
            onclick={() => handleToggleFavFromSettings(tfOpt.id)}
          >
            <Star size={11} fill={isStarred ? '#f59e0b' : 'none'} color={isStarred ? '#f59e0b' : 'currentColor'} />
            <span class="mono-nums">{tfOpt.label}</span>
          </button>
        {/each}

        {#if settings.customTimeframes && settings.customTimeframes.length > 0}
          {#each settings.customTimeframes as ctf (ctf)}
            {@const isStarred = (settings.favoriteTimeframes || []).includes(ctf)}
            <button
              type="button"
              class="settings-chip tf-chip {isStarred ? 'starred' : ''}"
              title="{isStarred ? $tr('Copot teko header', 'Lepas sematan', 'Unpin') : $tr('Pasang nang header', 'Sematkan ke bilah atas', 'Pin to header')} {ctf}"
              onclick={() => handleToggleFavFromSettings(ctf)}
            >
              <Star size={11} fill={isStarred ? '#f59e0b' : 'none'} color={isStarred ? '#f59e0b' : 'currentColor'} />
              <span class="mono-nums">{ctf}</span>
            </button>
          {/each}
        {/if}
      </div>

      {#snippet footer()}
        <div class="tf-settings-actions">
          <span class="tf-chip-summary">
            {(settings.favoriteTimeframes || ['1m', '5m', '15m', '1h', '4h', '1D']).length}
            {$tr('timeframe kepasang nang bar dhuwur', 'timeframe disematkan di bilah atas', 'timeframes pinned to top bar')}
          </span>
          <button
            type="button"
            class="settings-btn settings-btn-ghost"
            title="1m, 5m, 15m, 1h, 4h, 1D"
            onclick={() => onUpdateSettings({ favoriteTimeframes: ['1m', '5m', '15m', '1h', '4h', '1D'] })}
          >
            <RotateCcw size={11} />
            <span>{$tr('Balikno Standar', 'Reset Standar', 'Reset Defaults')}</span>
          </button>
        </div>
      {/snippet}
    </SettingRow>
  </SettingsSection>

  <!-- Seksi 6: Sinkronisasi Multi-Chart Grid -->
  <SettingsSection
    settingId="chart.multi-chart-sync"
    title={$tr('Sinkronisasi Multi-Chart Grid', 'Sinkronisasi Multi-Chart Grid', 'Multi-Chart Grid Synchronization')}
    subtitle={$tr(
      'Setel opo wae sing melu bareng pas koen mbukak mode 2 Split utawa 4 Grid.',
      'Atur preferensi sinkronisasi bawaan saat menggunakan tata letak multi-chart (2 Split, 4 Grid, dsb.).',
      'Configure default pane synchronization behavior in split/grid multi-chart layouts.'
    )}
  >
    <div class="multichart-sync-settings-grid">
      <div class="sync-setting-card">
        <div class="sync-card-info">
          <div class="sync-card-title">
            <Crosshair size={13} />
            <span>{$tr('Kursor Crosshair', 'Kursor Crosshair', 'Crosshair Cursor')}</span>
          </div>
          <span class="sync-card-desc">
            {$tr('Gerakno kursor barengan nang kabeh kotak chart', 'Sinkronkan koordinat kursor mouse serempak antar panel grafik', 'Sync mouse crosshair coordinates across all panes')}
          </span>
        </div>
        <ToggleSwitch
          checked={settings.syncConfig?.crosshair ?? true}
          ariaLabel="Sinkronisasi Kursor Crosshair"
          onchange={() => handleToggleSync('crosshair')}
        />
      </div>

      <div class="sync-setting-card">
        <div class="sync-card-info">
          <div class="sync-card-title">
            <Move size={13} />
            <span>{$tr('Geseran Waktu (Viewport)', 'Gerakan Viewport (Waktu)', 'Time Viewport (Pan/Zoom)')}</span>
          </div>
          <span class="sync-card-desc">
            {$tr('Zoom lan geser jam candle barengan antar chart', 'Penyelarasan zoom dan pan horizontal rentang waktu candle', 'Align horizontal zoom and time scrolling across panes')}
          </span>
        </div>
        <ToggleSwitch
          checked={settings.syncConfig?.viewport ?? true}
          ariaLabel="Sinkronisasi Viewport"
          onchange={() => handleToggleSync('viewport')}
        />
      </div>

      <div class="sync-setting-card">
        <div class="sync-card-info">
          <div class="sync-card-title">
            <Coins size={13} />
            <span>{$tr('Koin / Simbol Pair', 'Simbol Pasar (Pair)', 'Market Symbol (Pair)')}</span>
          </div>
          <span class="sync-card-desc">
            {$tr('Ganti koin nang siji chart langsung ngganti kabeh chart', 'Ganti simbol di satu chart otomatis mengganti semua chart', 'Changing symbol in one pane updates all panes')}
          </span>
        </div>
        <ToggleSwitch
          checked={settings.syncConfig?.symbol ?? false}
          ariaLabel="Sinkronisasi Simbol Pasar"
          onchange={() => handleToggleSync('symbol')}
        />
      </div>

      <div class="sync-setting-card">
        <div class="sync-card-info">
          <div class="sync-card-title">
            <PenTool size={13} />
            <span>{$tr('Gambar & Garis (Drawings)', 'Objek Gambar (Drawings)', 'Chart Drawings')}</span>
          </div>
          <span class="sync-card-desc">
            {$tr('Trendline, kotak SNR, lan coretan nyambung nang kabeh timeframe', 'Garis tren, horizontal line, dan anotasi gambar tersinkron', 'Sync trendlines, boxes, and annotations across panes')}
          </span>
        </div>
        <ToggleSwitch
          checked={settings.syncConfig?.drawings ?? true}
          ariaLabel="Sinkronisasi Objek Gambar"
          onchange={() => handleToggleSync('drawings')}
        />
      </div>

      <div class="sync-setting-card">
        <div class="sync-card-info">
          <div class="sync-card-title">
            <Layers size={13} />
            <span>{$tr('Indikator Teknikal', 'Indikator Teknikal', 'Technical Indicators')}</span>
          </div>
          <span class="sync-card-desc">
            {$tr('Otomatis nyalin indikator aktif nang kotak chart anyar', 'Duplikasi indikator aktif ke seluruh cell layout baru secara otomatis', 'Automatically clone active indicators into new grid panes')}
          </span>
        </div>
        <ToggleSwitch
          checked={settings.syncConfig?.indicators ?? true}
          ariaLabel="Sinkronisasi Indikator Teknikal"
          onchange={() => handleToggleSync('indicators')}
        />
      </div>
    </div>
  </SettingsSection>
</div>

<style>
  .chip-group {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 2px;
    background-color: var(--bg-container, #141414);
    border-radius: var(--radius-sm, 5px);
  }

  .opacity-slider-wrap {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 150px;
  }

  .opacity-range {
    flex: 1;
    accent-color: var(--brand-primary, #ff69b4);
  }

  .opacity-val {
    font-size: var(--font-size-base, 11px);
    min-width: 36px;
    text-align: right;
    color: var(--text-main, #f7f7f7);
  }

  .action-feedback {
    font-size: var(--font-size-sm, 10.5px);
    color: var(--bull-color, #22c55e);
  }

  .tf-favorites-chips-grid {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .tf-chip.starred {
    background-color: color-mix(in srgb, #f59e0b 14%, var(--bg-elevated, #1e1e1e));
    color: #f59e0b;
    font-weight: 600;
  }

  .tf-settings-actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding-top: 4px;
  }

  .tf-chip-summary {
    font-size: var(--font-size-sm, 10px);
    color: var(--text-dim, #808080);
  }

  .multichart-sync-settings-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
    gap: 4px;
  }

  .sync-setting-card {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 10px 12px;
    background-color: var(--bg-panel, #171717);
    border-radius: var(--radius-md, 6px);
  }

  .sync-card-info {
    display: flex;
    flex-direction: column;
    gap: 2px;
    flex: 1;
    min-width: 0;
  }

  .sync-card-title {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: var(--font-size-base, 11px);
    font-weight: 600;
    color: var(--text-main, #f7f7f7);
  }

  .sync-card-desc {
    font-size: var(--font-size-sm, 10px);
    color: var(--text-muted, #a3a3a3);
    line-height: 1.3;
  }
</style>
