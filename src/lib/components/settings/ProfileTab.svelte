<script lang="ts">
  import {
    User,
    Upload,
    Trash2,
    ShieldCheck,
    Sparkles,
    Folder,
    FolderOpen
  } from '@lucide/svelte';
  import type {
    AppSettings,
    UserProfileConfig,
    SecurityWatermarkConfig,
    SnapshotScaleMultiplier
  } from '../../types/market';
  import {
    openSnapshotFolder,
    pickSnapshotDirectory,
    resolveSecurityWatermarkText
  } from '../../services/chartSnapshotService';
  import ToggleSwitch from '../common/ToggleSwitch.svelte';
  import { SettingsSection, SettingRow } from './primitives';
  import { tr, trInstant } from '../../i18n';
  import './primitives/settings-shared.css';

  interface Props {
    settings: AppSettings;
    onUpdateSettings: (newSettings: Partial<AppSettings>) => void;
  }

  let { settings, onUpdateSettings }: Props = $props();

  let fileInputRef: HTMLInputElement | null = null;
  let fileErrorMessage = $state<string | null>(null);

  // Akses nilai profil saat ini dengan fallback aman.
  const currentProfile = $derived<UserProfileConfig>(
    settings.userProfile || {
      username: '',
      handle: '',
      bio: '',
      avatarDataUrl: undefined
    }
  );

  const initialLetter = $derived.by(() => {
    const name = currentProfile.username?.trim();
    return name && name.length > 0 ? name.charAt(0).toUpperCase() : '';
  });

  const formattedHandlePreview = $derived.by(() => {
    const h = currentProfile.handle?.trim();
    if (!h) return '';
    return h.startsWith('@') ? h : `@${h}`;
  });

  // Akses konfigurasi tanda air keamanan anti-pencurian dengan fallback aman.
  const currentWatermark = $derived<SecurityWatermarkConfig>(
    settings.securityWatermark || {
      enabled: false,
      text: '',
      opacity: 0.1,
      showOnLiveCanvas: false
    }
  );

  function updateWatermark(patch: Partial<SecurityWatermarkConfig>) {
    const updated: SecurityWatermarkConfig = {
      enabled: currentWatermark.enabled,
      text: currentWatermark.text ?? '',
      opacity: currentWatermark.opacity ?? 0.1,
      showOnLiveCanvas: currentWatermark.showOnLiveCanvas ?? false,
      ...patch
    };
    onUpdateSettings({ securityWatermark: updated });
  }

  const effectiveWatermarkText = $derived.by(() => {
    return resolveSecurityWatermarkText(currentWatermark, currentProfile);
  });

  const watermarkPlaceholder = $derived.by(() => {
    const u = currentProfile.username?.trim();
    const h = currentProfile.handle?.trim();
    if (u && h) {
      return `${u} · ${h.startsWith('@') ? h : '@' + h}`;
    }
    if (u) return u;
    if (h) return h.startsWith('@') ? h : `@${h}`;
    return 'misal: Satoshi Nakamoto · @nakamoto';
  });

  const scaleMultiplierOptions: Array<{ value: SnapshotScaleMultiplier; label: string; desc: string }> = [
    { value: 1, label: '1x', desc: 'Standar' },
    { value: 2, label: '2x (HiDPI)', desc: 'HiDPI Retina' },
    { value: 4, label: '4x (4K)', desc: 'Ultra HD 4K' },
    { value: 6, label: '6x (Super HD)', desc: 'Super HD 6K' }
  ];

  const currentScaleMultiplier = $derived<SnapshotScaleMultiplier>(settings.snapshotScaleMultiplier ?? 2);
  const currentIncludeFrame = $derived<boolean>(settings.snapshotIncludeFrame !== false);
  const currentIncludePrice = $derived<boolean>(settings.snapshotIncludePrice !== false);
  const currentIncludeTimestamp = $derived<boolean>(settings.snapshotIncludeTimestamp !== false);

  function updateProfile(patch: Partial<UserProfileConfig>) {
    fileErrorMessage = null;
    const updated: UserProfileConfig = {
      username: currentProfile.username ?? '',
      handle: currentProfile.handle ?? '',
      bio: currentProfile.bio ?? '',
      avatarDataUrl: currentProfile.avatarDataUrl,
      ...patch
    };
    onUpdateSettings({ userProfile: updated });
  }

  function handleTriggerUpload() {
    fileInputRef?.click();
  }

  function handleFileChange(event: Event) {
    const target = event.target as HTMLInputElement;
    const file = target.files?.[0];
    if (!file) return;

    // Batasi ukuran berkas avatar maksimal 2.5 MB demi efisiensi penyimpanan lokal.
    if (file.size > 2.5 * 1024 * 1024) {
      fileErrorMessage = trInstant(
        'Gambar kegeden, Cok! Maksimal 2.5 MB wae.',
        'Ukuran citra terlalu besar (maksimal 2.5 MB). Silakan gunakan gambar yang lebih ringkas.',
        'Image exceeds 2.5 MB limit. Please pick a smaller image.'
      );
      target.value = '';
      return;
    }

    if (!file.type.startsWith('image/')) {
      fileErrorMessage = trInstant(
        'Format file gak cocok. Pilih gambar PNG, JPG, SVG, utawa WebP.',
        'Format berkas tidak didukung. Harap pilih gambar (PNG, JPG, SVG, WebP).',
        'Unsupported format. Please choose PNG, JPG, SVG, or WebP.'
      );
      target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      const result = e.target?.result;
      if (typeof result === 'string') {
        updateProfile({ avatarDataUrl: result });
      }
      target.value = '';
    };
    reader.onerror = () => {
      fileErrorMessage = trInstant(
        'Gagal moco file gambar. Jajal maneh.',
        'Gagal membaca berkas gambar. Silakan coba lagi.',
        'Failed to read image file. Please try again.'
      );
      target.value = '';
    };
    reader.readAsDataURL(file);
  }

  function handleRemoveAvatar() {
    updateProfile({ avatarDataUrl: undefined });
    if (fileInputRef) {
      fileInputRef.value = '';
    }
  }

  async function handlePickSnapshotDirectory() {
    const selected = await pickSnapshotDirectory();
    if (selected) {
      onUpdateSettings({ snapshotDirectory: selected });
    }
  }
</script>

<div class="settings-page">
  <!-- Seksi 1: Identitas Trader & Atribusi Snapshot -->
  <SettingsSection
    title={$tr('Identitas Trader & Jeneng Snapshot', 'Identitas Trader & Atribusi Snapshot', 'Trader Identity & Snapshot Attribution')}
    subtitle={$tr(
      'Pasang foto profil karo jeneng akunmu sing bakal mejeng nang Attribution Bar ngisor gambar snapshot chart. Kabeh disimpen 100% lokal tanpa upload cloud.',
      'Konfigurasikan avatar dan nama pengguna yang disematkan pada Attribution Bar bingkai snapshot grafik. Seluruh data disimpan 100% lokal (offline-first).',
      'Configure your avatar and handle shown on the snapshot Attribution Bar. Stored 100% locally with zero cloud sync.'
    )}
  >
    <SettingRow
      settingId="profile.avatar"
      label={$tr('Foto Profil Trader', 'Foto Profil Trader', 'Trader Avatar')}
      description={$tr(
        'Paling mbois rasio 1:1 (kotak). Bakal njedhul bunder nang Attribution Bar snapshot.',
        'Rekomendasi rasio 1:1 (persegi). Tampil bulat di Attribution Bar snapshot.',
        'Recommended 1:1 square ratio. Rendered circular on the snapshot Attribution Bar.'
      )}
    >
      <div class="avatar-control-wrap">
        <div class="avatar-container">
          {#if currentProfile.avatarDataUrl}
            <img
              src={currentProfile.avatarDataUrl}
              alt={currentProfile.username || 'Avatar Trader'}
              class="avatar-image"
            />
          {:else if initialLetter}
            <div class="avatar-initial-badge">
              <span>{initialLetter}</span>
            </div>
          {:else}
            <div class="avatar-placeholder">
              <User size={24} />
            </div>
          {/if}
        </div>

        <div class="action-buttons-row">
          <button
            type="button"
            class="settings-btn"
            onclick={handleTriggerUpload}
            title={$tr('Pilih foto profil teko komputer', 'Unggah Foto Profil dari Komputer', 'Upload avatar from computer')}
          >
            <Upload size={13} />
            <span>{currentProfile.avatarDataUrl ? $tr('Ganti Foto', 'Ganti Foto', 'Change Photo') : $tr('Pasang Foto', 'Unggah Foto', 'Upload Photo')}</span>
          </button>

          {#if currentProfile.avatarDataUrl}
            <button
              type="button"
              class="settings-btn settings-btn-danger"
              onclick={handleRemoveAvatar}
              title={$tr('Busek Foto Profil', 'Hapus Foto Profil', 'Remove Avatar')}
            >
              <Trash2 size={13} />
              <span>{$tr('Busek', 'Hapus', 'Remove')}</span>
            </button>
          {/if}

          <input
            type="file"
            bind:this={fileInputRef}
            accept="image/png,image/jpeg,image/webp,image/svg+xml"
            onchange={handleFileChange}
            class="hidden-file-input"
            aria-hidden="true"
          />
        </div>
      </div>

      {#snippet footer()}
        {#if fileErrorMessage}
          <div class="settings-banner is-error">{fileErrorMessage}</div>
        {/if}
      {/snippet}
    </SettingRow>

    <SettingRow
      settingId="profile.display-name"
      label={$tr('Jeneng Trader / Brand', 'Nama Pengguna (Trader / Brand)', 'Display Name (Trader / Brand)')}
      description={$tr(
        'Jeneng utawa julukanmu sing mejeng nang Attribution Bar.',
        'Nama atau inisial yang tampil di Attribution Bar.',
        'Name or alias shown on the Attribution Bar.'
      )}
    >
      <input
        type="text"
        class="settings-input profile-text-input"
        placeholder="e.g. Satoshi Nakamoto"
        value={currentProfile.username}
        oninput={(e) => updateProfile({ username: e.currentTarget.value })}
        maxlength={32}
      />
    </SettingRow>

    <SettingRow
      settingId="profile.handle-bio"
      label={$tr('Social Handle & Bio Trader', 'Social Media Handle & Bio Trader', 'Social Handle & Trader Bio')}
      description={$tr(
        'Username X/Telegram lan gaya analisamu kanggo identitas kartu snapshot.',
        'Akun X/Twitter, Telegram, serta deskripsi singkat gaya trading Anda.',
        'Your X/Twitter or Telegram handle and brief trading style tagline.'
      )}
      stacked
    >
      <div class="handle-bio-grid">
        <div class="field-group">
          <span class="field-label">Social Media Handle</span>
          <div class="handle-input-wrapper">
            <span class="handle-prefix">@</span>
            <input
              type="text"
              class="handle-field mono-nums"
              placeholder="nakamoto"
              value={currentProfile.handle?.replace(/^@/, '') ?? ''}
              oninput={(e) => {
                const raw = e.currentTarget.value.trim().replace(/^@/, '');
                updateProfile({ handle: raw ? `@${raw}` : '' });
              }}
              maxlength={30}
            />
          </div>
        </div>

        <div class="field-group">
          <span class="field-label">{$tr('Bio Singkat / Gaya Trading', 'Deskripsi Singkat / Bio Trader', 'Short Bio / Trading Style')}</span>
          <input
            type="text"
            class="settings-input"
            placeholder="e.g. Crypto Analyst & Swing Trader"
            value={currentProfile.bio ?? ''}
            oninput={(e) => updateProfile({ bio: e.currentTarget.value })}
            maxlength={40}
          />
        </div>
      </div>

      {#snippet footer()}
        <div class="preview-card-section">
          <div class="preview-section-header">
            <div class="preview-title-group">
              <Sparkles size={12} />
              <span class="preview-header-label">
                {$tr('Conto Tampilan Attribution Bar Snapshot', 'Pratinjau Attribution Bar Snapshot', 'Snapshot Attribution Bar Preview')}
              </span>
            </div>
            <span class="settings-status-pill {currentProfile.username || currentProfile.handle || currentProfile.avatarDataUrl ? 'is-active' : 'is-muted'}">
              {currentProfile.username || currentProfile.handle || currentProfile.avatarDataUrl
                ? $tr('Profil Pribadi Urip', 'Personal Attribution Aktif', 'Personal Attribution Active')
                : 'Default trawangan Branding'}
            </span>
          </div>

          <div class="attribution-preview-bar">
            <div class="attribution-left">
              <div class="app-logo-box">
                <img
                  src="/static/logo.png"
                  alt="trawangan"
                  class="app-logo-img"
                  onerror={(e) => {
                    (e.currentTarget as HTMLElement).style.display = 'none';
                  }}
                />
                <span class="app-logo-fallback"></span>
              </div>

              {#if currentProfile.username || currentProfile.handle || currentProfile.avatarDataUrl}
                <div class="bar-avatar-wrap">
                  {#if currentProfile.avatarDataUrl}
                    <img
                      src={currentProfile.avatarDataUrl}
                      alt={currentProfile.username || 'Avatar'}
                      class="bar-avatar-img"
                    />
                  {:else}
                    <div class="bar-avatar-initial">
                      <span>{initialLetter || 'T'}</span>
                    </div>
                  {/if}
                </div>

                <span class="bar-username">{currentProfile.username || (formattedHandlePreview ? formattedHandlePreview : 'Trader')}</span>

                {#if currentProfile.username && formattedHandlePreview}
                  <span class="bar-handle mono-nums">{formattedHandlePreview}</span>
                {/if}

                {#if currentProfile.bio}
                  <span class="bar-bio italic">({currentProfile.bio})</span>
                {/if}
              {:else}
                <span class="bar-brand-name">trawangan</span>
              {/if}

              <span class="bar-separator">·</span>
              <span class="bar-instrument mono-nums">BTCUSDT · 15m · BINANCE</span>
            </div>

            <div class="attribution-right">
              <span class="bar-price mono-nums">$67,420.50</span>
              <span class="bar-time mono-nums">31 Okt 2026, 12:00 WIB</span>
              <span class="bar-url mono-nums">kaleksananbarqi.github.io/trawangan</span>
            </div>
          </div>
        </div>
      {/snippet}
    </SettingRow>
  </SettingsSection>

  <!-- Seksi 2: Watermark Keamanan Anti-Theft -->
  <SettingsSection
    settingId="profile.anti-theft-watermark"
    title={$tr('Watermark Anti-Colong (Anti-Theft)', 'Watermark Keamanan (Anti-Theft)', 'Security Watermark (Anti-Theft)')}
    badge="ANTI-THEFT"
    subtitle={$tr(
      'Tempelno watermark miring tipis nang tengah kanvas snapshot ben gambar analisamu gak dicolong maling sinyal.',
      'Sematkan tanda air diagonal semi-transparan pada kanvas snapshot untuk melindungi karya analisis teknis Anda.',
      'Stamp a diagonal semi-transparent watermark across snapshots to protect your technical charts from uncredited reposts.'
    )}
  >
    {#snippet headerActions()}
      <span class="settings-status-pill {currentWatermark.enabled ? 'is-active' : 'is-muted'}">
        <ShieldCheck size={11} />
        <span>{currentWatermark.enabled ? `${$tr('Aktif', 'Aktif', 'Active')} (${Math.round((currentWatermark.opacity ?? 0.1) * 100)}%)` : $tr('Nonaktif', 'Nonaktif', 'Off')}</span>
      </span>
    {/snippet}

    <SettingRow
      label={$tr('Uripno Watermark Anti-Colong', 'Aktifkan Watermark Keamanan', 'Enable Security Watermark')}
      description={$tr(
        'Pasang cap miring nang tengah gambar pas ekspor snapshot.',
        'Sematkan tanda air diagonal pada snapshot dan tangkapan layar grafik.',
        'Embed diagonal watermark on exported chart snapshots.'
      )}
    >
      <ToggleSwitch
        checked={Boolean(currentWatermark.enabled)}
        ariaLabel="Aktifkan Watermark Keamanan"
        onchange={(next) => updateWatermark({ enabled: next })}
      />
    </SettingRow>

    <SettingRow
      label={$tr('Tulisan Watermark Kustom', 'Teks Watermark Kustom', 'Custom Watermark Text')}
      description={$tr(
        'Kosongno wae nek pingin otomatis nganggo jeneng & handle profilmu.',
        'Kosongkan untuk otomatis menggunakan nama pengguna & handle profil.',
        'Leave blank to automatically use your profile name & handle.'
      )}
      disabled={!currentWatermark.enabled}
    >
      <input
        type="text"
        class="settings-input profile-text-input"
        placeholder={watermarkPlaceholder}
        value={currentWatermark.text ?? ''}
        oninput={(e) => updateWatermark({ text: e.currentTarget.value })}
        disabled={!currentWatermark.enabled}
        maxlength={64}
      />
    </SettingRow>

    <SettingRow
      label={$tr('Ketebalan Watermark', 'Opasitas Tanda Air', 'Watermark Opacity')}
      badge={`${Math.round((currentWatermark.opacity ?? 0.1) * 100)}%`}
      description={$tr(
        'Setel sepiro ketoke (5% tipis alus sampek 30% cetho pol).',
        'Atur tingkat transparansi (5% sangat samar hingga 30% tegas).',
        'Adjust transparency from 5% subtle to 30% bold.'
      )}
      disabled={!currentWatermark.enabled}
    >
      <div class="slider-container">
        <input
          type="range"
          class="opacity-range-slider"
          min="0.05"
          max="0.30"
          step="0.01"
          value={currentWatermark.opacity ?? 0.1}
          disabled={!currentWatermark.enabled}
          oninput={(e) => updateWatermark({ opacity: parseFloat(e.currentTarget.value) })}
        />
        <div class="slider-ticks mono-nums">
          <span>5% ({$tr('Tipis', 'Samar', 'Subtle')})</span>
          <span>10% ({$tr('Default', 'Bawaan', 'Default')})</span>
          <span>30% ({$tr('Cetho', 'Tegas', 'Bold')})</span>
        </div>
      </div>
    </SettingRow>

    <SettingRow
      label={$tr('Ketokno Langsung nang Kanvas Live', 'Tampilkan di Kanvas Kerja Aktif', 'Show on Live Chart Canvas')}
      description={$tr(
        'Munculno watermark langsung nang kanvas pas koen lagi live streaming utawa share screen.',
        'Munculkan tanda air langsung di kanvas kerja grafik (cocok untuk live stream & presentasi).',
        'Display watermark directly on the live chart workspace (great for livestreams).'
      )}
      disabled={!currentWatermark.enabled}
    >
      <ToggleSwitch
        checked={Boolean(currentWatermark.showOnLiveCanvas && currentWatermark.enabled)}
        disabled={!currentWatermark.enabled}
        ariaLabel="Tampilkan Watermark di Kanvas Kerja Aktif"
        onchange={(next) => updateWatermark({ showOnLiveCanvas: next })}
      />

      {#snippet footer()}
        <div class="watermark-preview-card">
          <div class="preview-section-header">
            <div class="preview-title-group">
              <Sparkles size={12} />
              <span class="preview-header-label">
                {$tr('Conto Watermark Miring', 'Pratinjau Tanda Air Diagonal', 'Diagonal Watermark Preview')}
              </span>
            </div>
          </div>

          <div class="watermark-stage-box">
            <div class="mock-grid-bg" aria-hidden="true"></div>
            <div
              class="preview-watermark-overlay"
              style="opacity: {currentWatermark.enabled ? (currentWatermark.opacity ?? 0.1) : 0.04};"
            >
              <span class="diagonal-watermark-text mono-nums">
                {effectiveWatermarkText}
              </span>
            </div>
            <div class="mock-candles-decor" aria-hidden="true">
              <span class="mock-candle green" style="height: 28px;"></span>
              <span class="mock-candle green" style="height: 42px;"></span>
              <span class="mock-candle red" style="height: 35px;"></span>
              <span class="mock-candle green" style="height: 50px;"></span>
              <span class="mock-candle red" style="height: 30px;"></span>
              <span class="mock-candle green" style="height: 60px;"></span>
            </div>
          </div>
        </div>
      {/snippet}
    </SettingRow>
  </SettingsSection>

  <!-- Seksi 3: Single Home untuk Seluruh Preferensi Snapshot -->
  <SettingsSection
    title={$tr('Preferensi Snapshot & Ekspor', 'Preferensi Snapshot & Ekspor', 'Snapshot & Export Preferences')}
    badge="SNAPSHOT"
    subtitle={$tr(
      'Siji panggon kanggo folder tujuan, resolusi gambar, bingkai Attribution Bar, lan overlay snapshot.',
      'Satu pusat pengaturan untuk direktori penyimpanan, resolusi ekspor, gaya bingkai, dan overlay snapshot.',
      'Single home for save folder, export resolution, branded frame style, and snapshot overlays.'
    )}
  >
    <SettingRow
      settingId="profile.snapshot-folder"
      label={$tr('Folder Nyimpen Snapshot', 'Folder Penyimpanan Snapshot', 'Snapshot Save Directory')}
      description={$tr(
        'Panggon folder nyimpen file gambar PNG pas koen undhuh snapshot.',
        'Lokasi direktori penyimpanan berkas gambar PNG saat snapshot diunduh.',
        'Folder path where exported PNG chart snapshots are saved.'
      )}
      stacked
    >
      <div class="directory-setting-group">
        <input
          type="text"
          class="settings-input mono-nums directory-input"
          placeholder={$tr('Default: Folder Downloads OS', 'Bawaan: Folder Downloads OS', 'Default: OS Downloads Folder')}
          value={settings.snapshotDirectory || ''}
          onchange={(e) => onUpdateSettings({ snapshotDirectory: e.currentTarget.value.trim() })}
        />
        <button
          type="button"
          class="settings-btn btn-pick-folder"
          title={$tr('Pilih folder liwat dialog asli sistem operasi', 'Pilih folder penyimpanan via dialog native sistem operasi', 'Pick save folder via native OS dialog')}
          onclick={handlePickSnapshotDirectory}
        >
          <FolderOpen size={13} />
          <span>{$tr('Pilih Folder...', 'Pilih Folder...', 'Choose Folder...')}</span>
        </button>
        <button
          type="button"
          class="settings-btn"
          title={$tr('Bukak folder nang File Manager', 'Buka folder penyimpanan di File Manager', 'Open folder in File Manager')}
          onclick={() => openSnapshotFolder(settings.snapshotDirectory)}
        >
          <Folder size={13} />
          <span>{$tr('Bukak Folder', 'Buka Folder', 'Open Folder')}</span>
        </button>
      </div>

      {#snippet footer()}
        <div class="dir-presets-bar">
          <span class="field-label">{$tr('Pilihan Cepet Folder:', 'Pilihan Cepat Direktori:', 'Quick Folder Presets:')}</span>
          <div class="chip-group">
            <button
              type="button"
              class="settings-chip {(!settings.snapshotDirectory || settings.snapshotDirectory === '') ? 'active' : ''}"
              onclick={() => onUpdateSettings({ snapshotDirectory: '' })}
            >
              <span>{$tr('Downloads (Default)', 'Downloads (Bawaan)', 'Downloads (Default)')}</span>
            </button>
            <button
              type="button"
              class="settings-chip {settings.snapshotDirectory === '~/Pictures/Screenshots' ? 'active' : ''}"
              onclick={() => onUpdateSettings({ snapshotDirectory: '~/Pictures/Screenshots' })}
            >
              <span>Pictures/Screenshots</span>
            </button>
            <button
              type="button"
              class="settings-chip {settings.snapshotDirectory === '~/Desktop' ? 'active' : ''}"
              onclick={() => onUpdateSettings({ snapshotDirectory: '~/Desktop' })}
            >
              <span>Desktop</span>
            </button>
          </div>
        </div>
      {/snippet}
    </SettingRow>

    <SettingRow
      settingId="profile.snapshot-resolution"
      label={$tr('Resolusi Bening Snapshot (Scale Multiplier)', 'Resolusi Snapshot Bawaan (Scale Multiplier)', 'Default Snapshot Scale Multiplier')}
      description={$tr(
        'Tingkat ketajeman gambar sing diekspor (HiDPI sampek Super HD 6x).',
        'Tingkat ketajaman kanvas grafik yang dihasilkan (HiDPI hingga Ultra HD 6K).',
        'Output pixel density multiplier (from 1x up to crisp 6x Super HD).'
      )}
    >
      <div class="chip-group">
        {#each scaleMultiplierOptions as opt (opt.value)}
          <button
            type="button"
            class="settings-chip mono-nums {currentScaleMultiplier === opt.value ? 'active' : ''}"
            onclick={() => onUpdateSettings({ snapshotScaleMultiplier: opt.value })}
            title="{opt.desc} ({opt.value}x)"
          >
            <span>{opt.label}</span>
          </button>
        {/each}
      </div>
    </SettingRow>

    <SettingRow
      settingId="profile.snapshot-frame"
      label={$tr('Model Ekspor & Bingkai Branded Frame', 'Gaya Ekspor & Bingkai Branded Frame', 'Snapshot Export Style & Branded Frame')}
      description={$tr(
        'Pilih kartu lengkap karo Attribution Bar (Branded Snapshot Frame) utawa kanvas resik (Clean Chart Export).',
        'Sematkan kartu showcase dengan Attribution Bar (Branded Snapshot Frame) atau ekspor kanvas murni (Clean Chart Export).',
        'Wrap exported chart in a Branded Snapshot Frame with Attribution Bar or export a Clean Chart Export.'
      )}
    >
      <span class="settings-status-pill {currentIncludeFrame ? 'is-info' : 'is-muted'}">
        {#if currentIncludeFrame}
          <Sparkles size={11} />
          <span>Branded Snapshot Frame</span>
        {:else}
          <span>Clean Chart Export</span>
        {/if}
      </span>
      <ToggleSwitch
        checked={currentIncludeFrame}
        label="Bingkai Branded Frame Bawaan"
        onchange={(next) => onUpdateSettings({ snapshotIncludeFrame: next })}
      />
    </SettingRow>

    <SettingRow
      settingId="profile.snapshot-overlays"
      label={$tr('Overlay Snapshot (Rega Terakhir & Stempel Waktu)', 'Overlay Snapshot (Harga Terakhir & Stempel Waktu)', 'Snapshot Overlays (Last Price & Timestamp)')}
      description={$tr(
        'Atur info rega market aktif lan stempel waktu lokal sing dikatutno nang Attribution Bar.',
        'Sertakan nilai harga pasar terakhir dan stempel waktu lokal pada bilah atribusi snapshot.',
        'Include active market price and local capture timestamp inside exported snapshots.'
      )}
      stacked
    >
      <div class="overlay-toggles-grid">
        <div class="overlay-toggle-item">
          <div class="overlay-item-copy">
            <span class="overlay-item-label">{$tr('Katutno Rega Terakhir', 'Sertakan Harga Terakhir', 'Include Last Price')}</span>
            <span class="overlay-item-desc">{$tr('Angka rega market aktif nang Attribution Bar.', 'Tampilkan harga pasar aktif di Attribution Bar.', 'Show active market price on Attribution Bar.')}</span>
          </div>
          <ToggleSwitch
            checked={currentIncludePrice}
            ariaLabel="Sertakan Harga Terakhir"
            onchange={(next) => onUpdateSettings({ snapshotIncludePrice: next })}
          />
        </div>

        <div class="overlay-toggle-item">
          <div class="overlay-item-copy">
            <span class="overlay-item-label">{$tr('Katutno Tanggal & Jam Lokal', 'Sertakan Stempel Waktu Lokal', 'Include Local Timestamp')}</span>
            <span class="overlay-item-desc">{$tr('Info tanggal karo jam analisa pas gambar dijepret.', 'Tampilkan tanggal dan jam lokal saat grafik diambil.', 'Show local capture date and time on footer.')}</span>
          </div>
          <ToggleSwitch
            checked={currentIncludeTimestamp}
            ariaLabel="Sertakan Stempel Waktu Lokal"
            onchange={(next) => onUpdateSettings({ snapshotIncludeTimestamp: next })}
          />
        </div>
      </div>
    </SettingRow>
  </SettingsSection>
</div>

<style>
  .avatar-control-wrap {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .avatar-container {
    width: 48px;
    height: 48px;
    flex-shrink: 0;
    border-radius: 50%;
    overflow: hidden;
    background-color: var(--bg-darkest, #0f0f0f);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .avatar-image {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .avatar-initial-badge {
    width: 100%;
    height: 100%;
    background-color: var(--brand-primary, #ff69b4);
    color: var(--on-brand-primary, #0f0f0f);
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 18px;
    font-weight: 800;
    user-select: none;
  }

  .avatar-placeholder {
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text-dim, #808080);
  }

  .action-buttons-row {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .hidden-file-input {
    display: none;
  }

  .profile-text-input {
    width: 240px;
    max-width: 100%;
  }

  .handle-bio-grid {
    display: grid;
    grid-template-columns: 1fr 1.35fr;
    gap: 10px;
    width: 100%;
  }

  .field-group {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }

  .field-label {
    font-size: var(--font-size-sm, 10.5px);
    font-weight: 600;
    color: var(--text-muted, #a3a3a3);
  }

  .handle-input-wrapper {
    display: flex;
    align-items: center;
    background-color: var(--bg-container, #141414);
    border-radius: var(--radius-sm, 5px);
    padding: 0 0 0 10px;
    transition: background-color 0.14s ease, box-shadow 0.14s ease;
  }

  .handle-input-wrapper:focus-within {
    background-color: var(--bg-elevated, #1e1e1e);
    box-shadow: 0 0 0 2px var(--border-focus, #ff69b4);
  }

  .handle-prefix {
    color: var(--text-dim, #808080);
    font-family: var(--font-code, monospace);
    font-size: var(--font-size-base, 11px);
    font-weight: 600;
    user-select: none;
  }

  .handle-field {
    flex: 1;
    min-width: 0;
    border: none;
    background: transparent;
    color: var(--text-main, #f7f7f7);
    font-size: var(--font-size-base, 11px);
    padding: 6px 10px 6px 4px;
    outline: none;
  }

  /* Pratinjau Attribution Bar */
  .preview-card-section,
  .watermark-preview-card {
    display: flex;
    flex-direction: column;
    gap: 8px;
    background-color: var(--bg-darkest, #0f0f0f);
    border-radius: var(--radius-md, 6px);
    padding: 10px 12px;
  }

  .preview-section-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
  }

  .preview-title-group {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--brand-primary, #ff69b4);
  }

  .preview-header-label {
    font-size: var(--font-size-xs, 10px);
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-dim, #808080);
  }

  .attribution-preview-bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    background-color: var(--bg-surface, #121212);
    border-radius: var(--radius-sm, 5px);
    padding: 9px 12px;
    gap: 14px;
    overflow-x: auto;
  }

  .attribution-left,
  .attribution-right {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }

  .app-logo-box {
    width: 20px;
    height: 20px;
    display: flex;
    align-items: center;
    justify-content: center;
    position: relative;
  }

  .app-logo-img {
    width: 20px;
    height: 20px;
    object-fit: contain;
  }

  .app-logo-fallback {
    position: absolute;
    width: 100%;
    height: 100%;
    border-radius: 5px;
    background: var(--brand-primary, #ff69b4);
    z-index: -1;
  }

  .bar-avatar-wrap {
    width: 18px;
    height: 18px;
    border-radius: 50%;
    overflow: hidden;
    flex-shrink: 0;
  }

  .bar-avatar-img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .bar-avatar-initial {
    width: 100%;
    height: 100%;
    background-color: var(--brand-primary, #ff69b4);
    color: var(--on-brand-primary, #0f0f0f);
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 9px;
    font-weight: 800;
  }

  .bar-username,
  .bar-brand-name {
    font-size: 12px;
    font-weight: 700;
    color: var(--text-main, #f7f7f7);
    white-space: nowrap;
  }

  .bar-handle,
  .bar-time {
    font-size: 10.5px;
    color: var(--text-muted, #a3a3a3);
    white-space: nowrap;
  }

  .bar-bio {
    font-size: 10.5px;
    color: var(--text-dim, #808080);
    white-space: nowrap;
  }

  .bar-separator {
    color: var(--text-dim, #808080);
    font-size: 11px;
  }

  .bar-instrument {
    font-size: 10.5px;
    color: var(--text-muted, #a3a3a3);
    font-weight: 500;
    white-space: nowrap;
  }

  .bar-price {
    font-size: 11.5px;
    font-weight: 700;
    color: var(--text-main, #f7f7f7);
  }

  .bar-url {
    font-size: 9.5px;
    color: var(--text-dim, #808080);
  }

  /* Slider Opasitas Watermark */
  .slider-container {
    width: 240px;
    display: flex;
    flex-direction: column;
    gap: 4px;
    flex-shrink: 0;
  }

  .opacity-range-slider {
    width: 100%;
    height: 4px;
    appearance: none;
    -webkit-appearance: none;
    background: var(--bg-hover, #262626);
    border-radius: 2px;
    outline: none;
    cursor: pointer;
    accent-color: var(--brand-primary, #ff69b4);
  }

  .opacity-range-slider::-webkit-slider-thumb {
    -webkit-appearance: none;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: var(--brand-primary, #ff69b4);
    cursor: pointer;
  }

  .slider-ticks {
    display: flex;
    justify-content: space-between;
    font-size: 9.5px;
    color: var(--text-dim, #808080);
  }

  .watermark-stage-box {
    position: relative;
    height: 100px;
    background-color: var(--bg-surface, #121212);
    border-radius: var(--radius-sm, 5px);
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .mock-grid-bg {
    position: absolute;
    inset: 0;
    background-image:
      linear-gradient(to right, rgba(255, 255, 255, 0.03) 1px, transparent 1px),
      linear-gradient(to bottom, rgba(255, 255, 255, 0.03) 1px, transparent 1px);
    background-size: 24px 24px;
    pointer-events: none;
  }

  .preview-watermark-overlay {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    pointer-events: none;
    transition: opacity 0.15s ease;
  }

  .diagonal-watermark-text {
    transform: rotate(-32deg);
    font-size: 18px;
    font-weight: 800;
    color: #ffffff;
    text-shadow: 0 0 4px rgba(0, 0, 0, 0.8);
    white-space: nowrap;
    user-select: none;
    letter-spacing: 0.06em;
  }

  .mock-candles-decor {
    position: absolute;
    bottom: 8px;
    right: 18px;
    display: flex;
    align-items: flex-end;
    gap: 6px;
    opacity: 0.35;
    pointer-events: none;
  }

  .mock-candle {
    width: 6px;
    border-radius: 1px;
  }

  .mock-candle.green {
    background-color: #089981;
  }

  .mock-candle.red {
    background-color: #f23645;
  }

  /* Folder & Snapshot Controls */
  .directory-setting-group {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    flex-wrap: wrap;
  }

  .directory-input {
    flex: 1;
    min-width: 180px;
  }

  .dir-presets-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px;
  }

  .chip-group {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .overlay-toggles-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: 6px;
    width: 100%;
  }

  .overlay-toggle-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 9px 12px;
    background-color: var(--bg-container, #141414);
    border-radius: var(--radius-sm, 5px);
  }

  .overlay-item-copy {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .overlay-item-label {
    font-size: var(--font-size-base, 11px);
    font-weight: 600;
    color: var(--text-main, #f7f7f7);
  }

  .overlay-item-desc {
    font-size: var(--font-size-sm, 10px);
    color: var(--text-muted, #a3a3a3);
    line-height: 1.35;
  }
</style>
