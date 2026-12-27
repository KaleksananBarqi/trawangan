<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import {
    Coffee,
    RefreshCw,
    Sparkles,
    Info,
    Download,
    ExternalLink,
    Check,
    AlertCircle,
    Package,
    RotateCcw,
    EyeOff,
    ChevronDown,
    ShieldCheck
  } from '@lucide/svelte';
  import { openExternalUrl } from '../../services/urlService';
  import { updateService, formatBytes, type InstallKind, type UpdateState } from '../../services/updateService';
  import { currentLanguage, t, tr } from '../../i18n';
  import {
    ATTRIBUTION_CATEGORIES,
    TRADEMARK_DISCLAIMER,
    getAttributionsByCategory,
    resolveLocalizedAttributionText
  } from '../../constants/attributions';
  import { SettingsSection, useSettingsHighlightContext } from './primitives';
  import './primitives/settings-shared.css';

  const getHighlightedId = useSettingsHighlightContext();

  let updateState = $state<UpdateState>(updateService.getSnapshot());
  let unsubUpdate: (() => void) | null = null;
  let showManualAssets = $state(false);

  const envLabel = $derived.by(() => {
    const env = updateState.installEnvironment;
    if (!env) return null;
    const kindMap: Record<InstallKind, string> = {
      rpm: 'Linux · RPM',
      deb: 'Linux · DEB',
      pacman: 'Linux · Arch (Pacman)',
      appimage: 'Linux · AppImage',
      flatpak: 'Linux · Flatpak (Store)',
      windows: 'Windows',
      macos: 'macOS',
      dev: $tr('Mode Oprek Dev', 'Mode Pengembangan', 'Development Mode'),
      'linux-unknown': 'Linux',
      unknown: env.os,
    };
    const base = kindMap[env.installKind] ?? env.os;
    return `${base} (${env.arch})`;
  });

  const isUpdateCardVisible = $derived(
    Boolean(
      updateState.updateInfo?.isUpdateAvailable &&
        (updateState.status === 'available' ||
          updateState.status === 'downloading' ||
          updateState.status === 'ready_to_install' ||
          updateState.status === 'installing' ||
          updateState.status === 'error')
    )
  );

  const isBusyUpdating = $derived(
    updateState.status === 'checking' ||
      updateState.status === 'downloading' ||
      updateState.status === 'installing'
  );

  onMount(() => {
    updateService.init();
    unsubUpdate = updateService.subscribe((s) => {
      updateState = s;
    });
  });

  onDestroy(() => {
    if (unsubUpdate) {
      unsubUpdate();
      unsubUpdate = null;
    }
  });

  async function handleCheckUpdate() {
    await updateService.checkForUpdates(false);
  }
</script>

<div class="settings-page about-pane">
  <!-- Kartu Hero Merek & Pembaruan Aplikasi -->
  <div
    class="about-hero-card"
    class:is-highlighted={getHighlightedId() === 'about.version-updater'}
    data-setting-id="about.version-updater"
  >
    <div class="about-logo-frame">
      <img src="/logo-icon.svg" alt="trawangan logo" class="about-logo-img" />
    </div>
    <div class="about-hero-details">
      <div class="about-title-row">
        <h3 class="about-app-name">trawangan</h3>
        <span class="settings-status-pill is-info mono-nums">v{updateState.currentVersion} · {$tr('Stabil Pol', 'Stabil', 'Stable')}</span>
        {#if envLabel}
          <span class="settings-status-pill is-active mono-nums" title={$tr('Paket sistem sing kedeteksi', 'Lingkungan paket terdeteksi', 'Detected package environment')}>{envLabel}</span>
        {/if}
      </div>
      <div class="about-javanese-tagline">
        <span class="javanese-script">ꦠꦿꦮꦔꦤ꧀</span>
        <span class="tagline-separator">·</span>
        <span class="tagline-text">{$t('about.tagline')}</span>
      </div>
      <p class="about-description">
        {$t('about.desc')}
      </p>

      <!-- Tombol Aksi Hero -->
      <div class="about-actions-row">
        <button
          type="button"
          class="settings-btn btn-coffee-saweria"
          onclick={() => openExternalUrl('https://saweria.co/arthex1204')}
          title={$tr('Traktir kopi dev trawangan nang Saweria rek!', 'Dukung pengembangan trawangan di Saweria', 'Support trawangan development on Saweria')}
        >
          <Coffee size={14} class="saweria-coffee-icon" />
          <span>{$tr('Tukokno Kopi Cak (Saweria)', 'Belikan Saya Kopi (Saweria)', 'Buy Me a Coffee (Saweria)')}</span>
          <ExternalLink size={12} class="external-pill-icon" />
        </button>

        <button
          type="button"
          class="settings-btn"
          onclick={handleCheckUpdate}
          disabled={isBusyUpdating}
          title={$tr('Cek ono update rilis anyar opo gak', 'Periksa ketersediaan versi rilis terbaru', 'Check for the latest release version')}
        >
          <RefreshCw size={13} class={updateState.status === 'checking' ? 'spin' : ''} />
          <span>{updateState.status === 'checking' ? $tr('Nggoleki...', 'Memeriksa...', 'Checking...') : $tr('Cek Update Anyar', 'Periksa Pembaruan', 'Check for Updates')}</span>
        </button>
      </div>

      <!-- Banner Penjaga Store-Managed (Flatpak/Store) -->
      {#if updateState.updateStrategy === 'store-managed'}
        <div class="settings-banner is-info mono-nums">
          <Package size={14} />
          <span>{$tr('Aplikasi iki dipasang liwat Flatpak/Store. Update diurus langsung karo Software Center utawa', 'Aplikasi terpasang melalui Flatpak/Store. Pembaruan dikelola oleh Software Center atau', 'Installed via Flatpak/Store. Updates are managed by Software Center or')} <code>flatpak update</code>.</span>
        </div>
      {/if}

      <!-- Kartu Update Dinamis -->
      {#if isUpdateCardVisible && updateState.updateInfo}
        {@const info = updateState.updateInfo}
        {@const isDismissed = updateState.dismissedVersion === info.latestVersion}
        <div class="update-card-featured">
          <div class="update-card-header">
            <div class="update-badge-glow">
              <Sparkles size={14} class="sparkle-icon" />
              <span>{$tr('ONO UPDATE ANYAR REK!', 'PEMBARUAN BARU TERSEDIA', 'NEW UPDATE AVAILABLE')}</span>
            </div>
            <span class="settings-status-pill is-active mono-nums">{info.latestTag}</span>
          </div>

          <div class="update-card-body">
            <div class="version-comparison-row mono-nums">
              <div class="version-chip current">
                <span class="chip-label">{$tr('Saiki', 'Saat Ini', 'Current')}</span>
                <span class="chip-val">v{updateState.currentVersion}</span>
              </div>
              <span class="comparison-arrow">➔</span>
              <div class="version-chip latest">
                <span class="chip-label">{$tr('Versi Anyar', 'Rilis Baru', 'Latest')}</span>
                <span class="chip-val">{info.latestTag}</span>
              </div>
              {#if info.publishedAt}
                <span class="published-date">({info.publishedAt})</span>
              {/if}
            </div>

            <!-- Ringkasan Catatan Rilis -->
            <div class="release-notes-box">
              <div class="notes-header">
                <Info size={13} />
                <span>{$tr('Catetan Oprekan Anyar', 'Catatan Pembaruan', 'Release Notes')} ({info.releaseName})</span>
              </div>
              <pre class="settings-code-block notes-content">{info.releaseNotes}</pre>
            </div>

            {#if updateState.updateStrategy === 'store-managed'}
              <div class="update-card-actions">
                <button
                  type="button"
                  class="settings-btn"
                  onclick={() => openExternalUrl(info.releaseUrl)}
                  title={$tr('Bukak catetan rilis komplit nang GitHub', 'Buka catatan rilis lengkap di GitHub', 'View full release notes on GitHub')}
                >
                  <ExternalLink size={13} />
                  <span>{$tr('Delok Rilis nang GitHub', 'Lihat Catatan Rilis di GitHub', 'View Release Notes on GitHub')}</span>
                </button>
              </div>
            {:else if updateState.status === 'downloading'}
              <div class="update-progress-box mono-nums">
                <div class="progress-meta">
                  <span>{$tr('Ngundhuh', 'Mengunduh', 'Downloading')} {info.matchedAsset?.name ?? $tr('update', 'pembaruan', 'update')}...</span>
                  <span>
                    {Math.round(updateState.downloadProgress?.percent ?? 0)}%
                    {#if updateState.downloadProgress?.totalBytes}
                      · {formatBytes(updateState.downloadProgress.downloadedBytes)} / {formatBytes(updateState.downloadProgress.totalBytes)}
                    {/if}
                  </span>
                </div>
                <div class="progress-track">
                  <div
                    class="progress-fill"
                    style="width: {Math.min(100, Math.max(0, updateState.downloadProgress?.percent ?? 0))}%"
                  ></div>
                </div>
              </div>
            {:else if updateState.status === 'ready_to_install' || updateState.status === 'installing'}
              {#if updateState.statusMessage}
                <div class="settings-banner is-info mono-nums">
                  <Info size={13} />
                  <span>{updateState.statusMessage}</span>
                </div>
              {/if}
              <div class="update-card-actions">
                <button
                  type="button"
                  class="settings-btn settings-btn-primary"
                  disabled={updateState.status === 'installing'}
                  onclick={() => updateService.installAndRelaunch()}
                >
                  {#if updateState.status === 'installing'}
                    <RefreshCw size={14} class="spin" />
                    <span>{$tr('Masang Update...', 'Memasang Pembaruan...', 'Installing Update...')}</span>
                  {:else}
                    <RotateCcw size={14} />
                    <span>{$tr('Pasang & Restart Saiki', 'Pasang & Restart Sekarang', 'Install & Restart Now')}</span>
                  {/if}
                </button>

                {#if updateState.canRetryFallbackGui}
                  <button
                    type="button"
                    class="settings-btn"
                    onclick={() => updateService.openStagedPackageWithSystemGui()}
                    title={$tr('Bukak file installer liwat Software Center sistem', 'Buka berkas installer lewat Software Center sistem', 'Open staged installer with system Software Center')}
                  >
                    <Package size={13} />
                    <span>{$tr('Bukak Software Center', 'Buka Software Center', 'Open Software Center')}</span>
                  </button>
                {/if}
              </div>
              {#if updateState.updateStrategy === 'linux-package' && updateState.status === 'ready_to_install'}
                <p class="update-hint-text">
                  {$tr('Bakal njedhul dialog password sistem gawe masang paket', 'Dialog autentikasi sistem akan muncul untuk memasang paket', 'A system authentication prompt will appear to install')} {info.matchedAsset?.name ?? 'Linux'}, {$tr('terus aplikasi langsung restart dewe.', 'lalu aplikasi akan dibuka ulang otomatis.', 'then the app will relaunch automatically.')}
                </p>
              {/if}
            {:else}
              <!-- Status available / error -->
              <div class="update-card-actions">
                {#if updateState.updateStrategy === 'tauri-updater' || updateState.updateStrategy === 'linux-package'}
                  <button
                    type="button"
                    class="settings-btn settings-btn-primary"
                    onclick={() => updateService.downloadUpdate()}
                    title="{$tr('Undhuh lan verifikasi langsung nang jero aplikasi:', 'Unduh dan verifikasi langsung di dalam aplikasi:', 'Download and verify directly inside the app:')} {info.matchedAsset?.name ?? info.latestTag}"
                  >
                    <Download size={14} />
                    <span>{$tr('Undhuh & Pasang Update', 'Unduh & Pasang Pembaruan', 'Download & Install Update')}</span>
                  </button>
                {:else if info.matchedAsset}
                  <button
                    type="button"
                    class="settings-btn settings-btn-primary"
                    onclick={() => openExternalUrl(info.matchedAsset!.browserDownloadUrl)}
                    title="{$tr('Undhuh file rilis:', 'Unduh file rilis:', 'Download release asset:')} {info.matchedAsset.name}"
                  >
                    <Download size={14} />
                    <span>{$tr('Undhuh', 'Unduh', 'Download')} {info.matchedAsset.name}</span>
                  </button>
                {:else}
                  <button
                    type="button"
                    class="settings-btn settings-btn-primary"
                    onclick={() => openExternalUrl(info.releaseUrl)}
                    title={$tr('Bukak rilis lan undhuh installer resmi', 'Buka rilis dan unduh installer', 'Open release page and download installer')}
                  >
                    <Download size={14} />
                    <span>{$tr('Undhuh Installer Resmi', 'Unduh Installer Resmi', 'Download Official Installer')}</span>
                  </button>
                {/if}

                {#if !isDismissed}
                  <button
                    type="button"
                    class="settings-btn"
                    onclick={() => updateService.dismissCurrentUpdate()}
                    title={$tr('Singidno titik notifikasi gawe versi iki', 'Sembunyikan lencana notifikasi untuk versi ini', 'Dismiss update badge for this version')}
                  >
                    <EyeOff size={13} />
                    <span>{$tr('Cuekno Versi Iki', 'Abaikan Versi Ini', 'Ignore This Version')}</span>
                  </button>
                {:else}
                  <button
                    type="button"
                    class="settings-btn"
                    onclick={() => updateService.clearDismissedUpdate()}
                    title={$tr('Ketokno maneh lencana notifikasi versi iki', 'Tampilkan kembali lencana notifikasi versi ini', 'Show update badge again')}
                  >
                    <Sparkles size={13} />
                    <span>{$tr('Ketokno Notifikasi', 'Tampilkan Notifikasi', 'Show Notification')}</span>
                  </button>
                {/if}

                <button
                  type="button"
                  class="settings-btn"
                  onclick={() => openExternalUrl(info.releaseUrl)}
                  title={$tr('Bukak catetan rilis nang GitHub', 'Buka catatan rilis lengkap di GitHub', 'Open full release notes on GitHub')}
                >
                  <ExternalLink size={13} />
                  <span>GitHub</span>
                </button>
              </div>
            {/if}

            {#if updateState.errorMessage}
              <div class="settings-banner is-error mono-nums">
                <AlertCircle size={14} />
                <span>{updateState.errorMessage}</span>
              </div>
            {/if}

            {#if info.assets.length > 0}
              <div class="manual-assets-drawer">
                <button
                  type="button"
                  class="manual-assets-toggle"
                  onclick={() => (showManualAssets = !showManualAssets)}
                >
                  <span>{$tr('Undhuh Format Liyane (Manual)', 'Unduh Format Lain (Manual)', 'Download Other Formats (Manual)')} · {info.assets.length} {$tr('paket', 'paket', 'packages')}</span>
                  <ChevronDown size={13} class={showManualAssets ? 'rotated' : ''} />
                </button>
                {#if showManualAssets}
                  <div class="manual-assets-list mono-nums">
                    {#each info.assets as asset}
                      <button
                        type="button"
                        class="manual-asset-row {info.matchedAsset?.name === asset.name ? 'matched' : ''}"
                        onclick={() => openExternalUrl(asset.browserDownloadUrl)}
                      >
                        <span class="asset-name">{asset.name}</span>
                        <span class="asset-size">{asset.size > 0 ? `${formatBytes(asset.size)} ` : ''}↗</span>
                      </button>
                    {/each}
                  </div>
                {/if}
              </div>
            {/if}
          </div>
        </div>
      {:else if updateState.status === 'latest'}
        <div class="settings-banner is-info status-latest mono-nums">
          <Check size={14} />
          <span>✓ {$tr(`Sip! Koen wis nggawe versi paling anyar (v${updateState.currentVersion}). Mesin siap gaspol!`, `Anda sudah menggunakan versi rilis terbaru (v${updateState.currentVersion}). Sistem berada pada performa optimal.`, `You are running the latest release (v${updateState.currentVersion}). System is running at peak performance.`)}</span>
          {#if updateState.lastChecked}
            <span class="check-time">· {$tr('Dicek jam', 'Dicek pukul', 'Checked at')} {updateState.lastChecked.toLocaleTimeString('id-ID', { hour12: false })}</span>
          {/if}
        </div>
      {:else if updateState.status === 'error'}
        <div class="settings-banner is-error mono-nums">
          <AlertCircle size={14} />
          <span>{updateState.errorMessage || $tr('Gagal nyambung nang server GitHub, Cok.', 'Gagal menghubungi server GitHub.', 'Failed to reach GitHub servers.')}</span>
        </div>
      {:else if updateState.status === 'checking'}
        <div class="settings-banner is-info mono-nums">
          <RefreshCw size={13} class="spin" />
          <span>{$tr('Sik nggoleki info update teko server GitHub...', 'Memeriksa ketersediaan pembaruan dari server GitHub...', 'Checking GitHub servers for updates...')}</span>
        </div>
      {/if}
    </div>
  </div>

  <!-- Spesifikasi Mesin & Arsitektur -->
  <SettingsSection
    settingId="about.engine-specs"
    title={$tr('Jeroan Mesin & Arsitektur', 'Spesifikasi Engine & Arsitektur', 'Engine & Architecture Specs')}
  >
    <div class="specs-grid">
      <div class="spec-card">
        <span class="spec-key">Core Charting Engine</span>
        <span class="spec-val">LuxAlgo Vela (WebGL2 Native Canvas)</span>
      </div>
      <div class="spec-card">
        <span class="spec-key">Scripting Runtime</span>
        <span class="spec-val">Pine Script v6 (PineTS AST Engine)</span>
      </div>
      <div class="spec-card">
        <span class="spec-key">Desktop Shell Host</span>
        <span class="spec-val">Tauri v2 + Rust Native x64</span>
      </div>
      <div class="spec-card">
        <span class="spec-key">User Interface</span>
        <span class="spec-val">Svelte 5 + Vite (Zero Run-Time VDOM)</span>
      </div>
      <div class="spec-card">
        <span class="spec-key">{$tr('Database Lokal', 'Database Lokal', 'Local Database')}</span>
        <span class="spec-val">SQLite Local Embedded (rusqlite)</span>
      </div>
      <div class="spec-card">
        <span class="spec-key">{$tr('Lisensi Software', 'Lisensi Software', 'Software License')}</span>
        <span class="spec-val">Apache License 2.0 + NOTICE</span>
      </div>
    </div>
  </SettingsSection>

  <!-- Lisensi Apache 2.0 & Atribusi Pihak Ketiga (Collapsible Progressive Disclosure) -->
  <SettingsSection
    settingId="about.license-notice"
    title={$t('about.licenseTitle')}
    subtitle={$tr(
      'Ketentuan lisensi Apache 2.0, kewajiban atribusi NOTICE, lan katalog pustaka open-source.',
      'Ketentuan lisensi Apache 2.0, kewajiban atribusi NOTICE, dan katalog pustaka open-source.',
      'Apache 2.0 license terms, mandatory NOTICE attribution, and upstream open-source ledger.'
    )}
    collapsible={true}
    defaultOpen={false}
    badge="Apache-2.0"
  >
    <div class="license-content">
      <div class="notice-attribution-card">
        <div class="notice-header-row">
          <ShieldCheck size={15} class="text-cyan" />
          <strong>Apache-2.0 Mandatory Attribution Notice (Section 4d)</strong>
        </div>
        <p class="notice-body-text">
          {$t('about.licenseBody')}
        </p>
        <div class="notice-credit-box mono-nums">
          Based on trawangan (https://github.com/KaleksananBarqi/trawangan) · Created by Kaleksanan Barqi Aji Massani (@KaleksananBarqi / @arthex1204)
        </div>
      </div>

      <!-- Katalog Atribusi Engine, Pustaka & Aset Visual (ADR-0033) -->
      <div class="ledger-header-block">
        <h4 class="ledger-main-title">
          {$tr(
            'Atribusi Engine, Pustaka & Aset Open-Source',
            'Atribusi Engine, Pustaka & Aset Open-Source',
            'Open-Source Engine, Library & Asset Attributions'
          )}
        </h4>
        <p class="ledger-subtitle">
          {$tr(
            'trawangan dibangun ing ndhuwur ekosistem open-source lan aset publik iki. Klik kartu gawe mbukak proyek asline.',
            'trawangan dibangun di atas ekosistem open-source dan aset publik berikut. Klik kartu untuk membuka repositori aslinya.',
            'trawangan is built upon these open-source engines, libraries, and public assets. Click any card to visit its upstream project.'
          )}
        </p>
      </div>

      <div class="ledger-categories">
        {#each ATTRIBUTION_CATEGORIES as cat (cat.id)}
          {@const entries = getAttributionsByCategory(cat.id)}
          <div class="ledger-category-block">
            <div class="ledger-category-header">
              <div class="ledger-category-title-wrap">
                <span class="ledger-category-title">
                  {resolveLocalizedAttributionText(cat.title, $currentLanguage)}
                </span>
                <span class="ledger-category-sub">
                  {resolveLocalizedAttributionText(cat.subtitle, $currentLanguage)}
                </span>
              </div>
              <span class="ledger-count-badge mono-nums">{entries.length}</span>
            </div>

            <div class="ledger-cards-grid">
              {#each entries as item (item.id)}
                <button
                  type="button"
                  class="ledger-entry-card"
                  onclick={() => openExternalUrl(item.url)}
                  title={`${item.name} · ${item.license} (${item.url})`}
                >
                  <div class="ledger-entry-top">
                    <div class="ledger-entry-name-col">
                      <span class="ledger-entry-name">{item.name}</span>
                      <span class="ledger-entry-scope mono-nums">{item.packageOrScope}</span>
                    </div>
                    <span class="ledger-license-badge mono-nums">{item.license}</span>
                  </div>
                  <p class="ledger-entry-role">
                    {resolveLocalizedAttributionText(item.role, $currentLanguage)}
                  </p>
                  <div class="ledger-entry-footer">
                    <span class="ledger-entry-author">{item.author}</span>
                    <span class="ledger-entry-link">
                      <ExternalLink size={11} />
                    </span>
                  </div>
                </button>
              {/each}
            </div>
          </div>
        {/each}
      </div>

      <div class="trademark-disclaimer-card">
        <Info size={14} class="text-amber disclaimer-icon" />
        <p class="trademark-disclaimer-text">
          {resolveLocalizedAttributionText(TRADEMARK_DISCLAIMER, $currentLanguage)}
        </p>
      </div>
    </div>
  </SettingsSection>

  <!-- Tautan Resmi & Komunitas -->
  <SettingsSection
    settingId="about.community-links"
    title={$tr('Link Resmi & Tongkrongan', 'Tautan Resmi & Komunitas', 'Official Links & Community')}
  >
    <div class="about-links-grid">
      <button
        type="button"
        class="about-link-card"
        onclick={() => openExternalUrl('https://github.com/KaleksananBarqi/trawangan')}
      >
        <div class="link-card-left">
          <ExternalLink size={14} class="text-cyan" />
          <div class="link-card-text">
            <span class="link-card-title">GitHub Repository</span>
            <span class="link-card-sub">{$tr('Source code bukaan, diskusi & oprek bareng', 'Kode sumber terbuka, diskusi & kontribusi', 'Open-source code, discussions & contributions')}</span>
          </div>
        </div>
        <span class="link-arrow">↗</span>
      </button>

      <button
        type="button"
        class="about-link-card"
        onclick={() => openExternalUrl('https://github.com/KaleksananBarqi/trawangan/releases')}
      >
        <div class="link-card-left">
          <RefreshCw size={14} class="text-bull" />
          <div class="link-card-text">
            <span class="link-card-title">{$tr('Catetan Rilis (Changelog)', 'Catatan Rilis (Changelog)', 'Release Notes (Changelog)')}</span>
            <span class="link-card-sub">{$tr('Riwayat versi, fitur anyar & tambalan bug', 'Riwayat versi, fitur baru & perbaikan bug', 'Version history, new features & bug fixes')}</span>
          </div>
        </div>
        <span class="link-arrow">↗</span>
      </button>

      <button
        type="button"
        class="about-link-card coffee-variant"
        onclick={() => openExternalUrl('https://saweria.co/arthex1204')}
      >
        <div class="link-card-left">
          <Coffee size={14} class="text-amber" />
          <div class="link-card-text">
            <span class="link-card-title">{$tr('Traktir Kopi Saweria (@arthex1204)', 'Saweria Donasi (@arthex1204)', 'Saweria Tip Jar (@arthex1204)')}</span>
            <span class="link-card-sub">{$tr('Suntikan bensin kopi ben proyek iki tetep gaspol gratis!', 'Dukungan kopi pengembang untuk kelanjutan proyek', 'Support independent development with a coffee')}</span>
          </div>
        </div>
        <span class="link-arrow">↗</span>
      </button>
    </div>
  </SettingsSection>

  <!-- Meta Footer -->
  <div class="about-footer-meta">
    <p>{$tr('trawangan · Digawe tenanan gawe arek-arek trader teknikal & analis mandiri sing wegah dipalak langganan.', 'trawangan · Dibuat dengan dedikasi untuk trader teknikal & analis independen.', 'trawangan · Crafted with dedication for independent technical traders & analysts.')}</p>
    <p class="meta-copyright">Copyright © 2026 Kaleksanan Barqi Aji Massani (@KaleksananBarqi / @arthex1204). Licensed under Apache-2.0 with Mandatory Attribution NOTICE.</p>
  </div>
</div>

<style>
  .about-pane {
    gap: 18px;
  }

  .about-hero-card {
    display: flex;
    gap: 16px;
    padding: 16px;
    background-color: var(--bg-panel, #171717);
    border: none;
    border-radius: var(--radius-md, 6px);
  }

  .about-logo-frame {
    width: 48px;
    height: 48px;
    flex-shrink: 0;
  }

  .about-logo-img {
    width: 100%;
    height: 100%;
    object-fit: contain;
  }

  .about-hero-details {
    display: flex;
    flex-direction: column;
    gap: 8px;
    flex: 1;
    min-width: 0;
  }

  .about-title-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
  }

  .about-app-name {
    font-size: 18px;
    font-weight: 800;
    margin: 0;
    color: var(--text-main, #f7f7f7);
  }

  .about-javanese-tagline {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: var(--font-size-base, 11px);
    color: var(--text-dim, #808080);
  }

  .javanese-script {
    font-size: 13px;
    color: var(--status-warn, #f59e0b);
  }

  .about-description {
    font-size: var(--font-size-base, 11px);
    color: var(--text-muted, #a3a3a3);
    line-height: 1.5;
    margin: 0;
  }

  .about-actions-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin-top: 2px;
  }

  .btn-coffee-saweria {
    background-color: color-mix(in srgb, var(--status-warn, #f59e0b) 15%, var(--bg-elevated, #1e1e1e));
    color: var(--status-warn, #f59e0b);
  }

  .btn-coffee-saweria:hover:not(:disabled) {
    background-color: color-mix(in srgb, var(--status-warn, #f59e0b) 24%, var(--bg-elevated, #1e1e1e));
  }

  .status-latest {
    background-color: color-mix(in srgb, var(--bull-color, #22c55e) 12%, var(--bg-container, #141414));
    box-shadow: inset 2.5px 0 0 var(--bull-color, #22c55e);
  }

  .update-card-featured {
    background-color: var(--bg-container, #141414);
    border: none;
    box-shadow: inset 2.5px 0 0 var(--brand-cyan, #38bdf8);
    border-radius: var(--radius-md, 6px);
    padding: 12px 14px;
    margin-top: 6px;
  }

  .update-card-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    margin-bottom: 8px;
  }

  .update-badge-glow {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: var(--font-size-sm, 10px);
    font-weight: 700;
    color: var(--brand-cyan, #38bdf8);
  }

  .version-comparison-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    font-size: var(--font-size-base, 11px);
    margin-bottom: 8px;
  }

  .version-chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 8px;
    border-radius: var(--radius-xs, 4px);
    background-color: var(--bg-elevated, #1e1e1e);
  }

  .chip-label {
    font-size: var(--font-size-xs, 9px);
    color: var(--text-dim, #808080);
  }

  .chip-val {
    font-weight: 700;
    color: var(--text-main, #f7f7f7);
  }

  .release-notes-box {
    margin-bottom: 8px;
  }

  .notes-header {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: var(--font-size-sm, 10px);
    color: var(--text-muted, #a3a3a3);
    margin-bottom: 4px;
  }

  .notes-content {
    white-space: pre-wrap;
    max-height: 120px;
    overflow-y: auto;
  }

  .update-card-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .update-progress-box {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 8px 10px;
    background-color: var(--bg-elevated, #1e1e1e);
    border-radius: var(--radius-sm, 5px);
    margin-bottom: 8px;
  }

  .progress-meta {
    display: flex;
    justify-content: space-between;
    font-size: var(--font-size-base, 11px);
    color: var(--text-main, #f7f7f7);
  }

  .progress-track {
    width: 100%;
    height: 6px;
    background-color: var(--bg-panel, #171717);
    border-radius: 999px;
    overflow: hidden;
  }

  .progress-fill {
    height: 100%;
    background: linear-gradient(90deg, var(--bull-color, #22c55e), var(--brand-cyan, #38bdf8));
    transition: width 0.15s ease;
  }

  .update-hint-text {
    font-size: var(--font-size-sm, 10px);
    color: var(--text-muted, #a3a3a3);
    margin: 6px 0 0 0;
  }

  .manual-assets-drawer {
    margin-top: 10px;
    padding-top: 8px;
    border-top: 1px solid var(--border-hairline, rgba(255, 255, 255, 0.06));
  }

  .manual-assets-toggle {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    background: transparent;
    border: none;
    color: var(--text-muted, #a3a3a3);
    font-size: var(--font-size-sm, 10px);
    cursor: pointer;
    padding: 2px 0;
  }

  .manual-assets-toggle:hover {
    color: var(--text-main, #f7f7f7);
  }

  .manual-assets-list {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin-top: 6px;
  }

  .manual-asset-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 6px 9px;
    background-color: var(--bg-elevated, #1e1e1e);
    border: none;
    border-radius: var(--radius-sm, 5px);
    color: var(--text-main, #f7f7f7);
    font-size: var(--font-size-sm, 10px);
    cursor: pointer;
    text-align: left;
  }

  .manual-asset-row:hover {
    background-color: var(--bg-hover, #262626);
  }

  .manual-asset-row.matched {
    box-shadow: inset 2px 0 0 var(--bull-color, #22c55e);
  }

  .asset-size {
    color: var(--text-muted, #a3a3a3);
  }

  .specs-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
  }

  .spec-card {
    padding: 10px 12px;
    background-color: var(--bg-panel, #171717);
    border: none;
    border-radius: var(--radius-md, 6px);
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .spec-key {
    font-size: var(--font-size-sm, 10px);
    color: var(--text-dim, #808080);
  }

  .spec-val {
    font-size: var(--font-size-base, 11px);
    font-weight: 600;
    color: var(--text-main, #f7f7f7);
  }

  .license-content {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding-top: 6px;
  }

  .notice-attribution-card {
    padding: 12px 14px;
    background-color: var(--bg-panel, #171717);
    border: none;
    box-shadow: inset 2.5px 0 0 var(--brand-cyan, #38bdf8);
    border-radius: var(--radius-md, 6px);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .notice-header-row {
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: 11.5px;
    color: var(--text-main, #f7f7f7);
  }

  .notice-body-text {
    margin: 0;
    font-size: var(--font-size-base, 11px);
    line-height: 1.5;
    color: var(--text-muted, #a3a3a3);
  }

  .notice-credit-box {
    padding: 8px 10px;
    border-radius: var(--radius-sm, 5px);
    background-color: var(--bg-container, #141414);
    font-size: 10.5px;
    color: var(--brand-primary, #ff69b4);
  }

  .ledger-header-block {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .ledger-main-title {
    margin: 0;
    font-size: var(--font-size-md, 12px);
    font-weight: 700;
    color: var(--text-main, #f7f7f7);
  }

  .ledger-subtitle {
    margin: 0;
    font-size: var(--font-size-base, 11px);
    line-height: 1.45;
    color: var(--text-dim, #808080);
  }

  .ledger-categories {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .ledger-category-block {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .ledger-category-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 2px 2px;
  }

  .ledger-category-title-wrap {
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .ledger-category-title {
    font-size: 11.5px;
    font-weight: 700;
    color: var(--text-main, #f7f7f7);
  }

  .ledger-category-sub {
    font-size: var(--font-size-sm, 10px);
    color: var(--text-dim, #808080);
  }

  .ledger-count-badge {
    font-size: var(--font-size-sm, 10px);
    font-weight: 700;
    padding: 2px 7px;
    border-radius: var(--radius-sm, 5px);
    background-color: var(--bg-elevated, #1e1e1e);
    color: var(--brand-primary, #ff69b4);
  }

  .ledger-cards-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
  }

  .ledger-entry-card {
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding: 10px 12px;
    background-color: var(--bg-panel, #171717);
    border: none;
    border-radius: var(--radius-md, 6px);
    text-align: left;
    cursor: pointer;
    transition: background-color 0.14s ease;
  }

  .ledger-entry-card:hover {
    background-color: var(--bg-elevated, #1e1e1e);
  }

  .ledger-entry-top {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
  }

  .ledger-entry-name-col {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
  }

  .ledger-entry-name {
    font-size: 11.5px;
    font-weight: 700;
    color: var(--text-main, #f7f7f7);
  }

  .ledger-entry-scope {
    font-size: 9.5px;
    color: var(--brand-cyan, #38bdf8);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .ledger-license-badge {
    flex-shrink: 0;
    font-size: 9px;
    font-weight: 700;
    padding: 2px 6px;
    border-radius: var(--radius-xs, 4px);
    background-color: var(--bg-elevated, #1e1e1e);
    color: var(--text-muted, #a3a3a3);
  }

  .ledger-entry-role {
    margin: 0;
    font-size: 10.5px;
    line-height: 1.45;
    color: var(--text-muted, #a3a3a3);
  }

  .ledger-entry-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-top: auto;
    padding-top: 2px;
  }

  .ledger-entry-author {
    font-size: 9.5px;
    color: var(--text-dim, #808080);
  }

  .ledger-entry-link {
    color: var(--text-dim, #808080);
    display: inline-flex;
    align-items: center;
  }

  .ledger-entry-card:hover .ledger-entry-link {
    color: var(--brand-primary, #ff69b4);
  }

  .trademark-disclaimer-card {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 10px 12px;
    background-color: var(--bg-panel, #171717);
    border-radius: var(--radius-md, 6px);
  }

  :global(.disclaimer-icon) {
    flex-shrink: 0;
    margin-top: 2px;
  }

  .trademark-disclaimer-text {
    margin: 0;
    font-size: var(--font-size-sm, 10px);
    line-height: 1.5;
    color: var(--text-dim, #808080);
  }

  .about-links-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: 8px;
  }

  .about-link-card {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 11px 13px;
    background-color: var(--bg-panel, #171717);
    border: none;
    border-radius: var(--radius-md, 6px);
    cursor: pointer;
    text-align: left;
    transition: background-color 0.14s ease;
  }

  .about-link-card:hover {
    background-color: var(--bg-elevated, #1e1e1e);
  }

  .link-card-left {
    display: flex;
    align-items: center;
    gap: 9px;
  }

  .link-card-text {
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .link-card-title {
    font-size: var(--font-size-base, 11px);
    font-weight: 600;
    color: var(--text-main, #f7f7f7);
  }

  .link-card-sub {
    font-size: var(--font-size-sm, 10px);
    color: var(--text-dim, #808080);
  }

  .link-arrow {
    color: var(--text-dim, #808080);
    font-size: 12px;
  }

  .about-footer-meta {
    text-align: center;
    font-size: var(--font-size-sm, 10px);
    color: var(--text-dim, #808080);
    padding: 14px 0 4px 0;
    border-top: 1px solid var(--border-hairline, rgba(255, 255, 255, 0.06));
  }

  .about-footer-meta p {
    margin: 2px 0;
  }

  .about-pane :global(.text-cyan) { color: var(--brand-cyan, #38bdf8); }
  .about-pane :global(.text-bull) { color: var(--bull-color, #3fb950); }
  .about-pane :global(.text-amber) { color: var(--status-warn, #f59e0b); }

  :global(.rotated) {
    transform: rotate(180deg);
    transition: transform 0.15s ease;
  }

  :global(.spin) {
    animation: spin 1s linear infinite;
  }

  @keyframes spin {
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
  }

  @media (max-width: 680px) {
    .ledger-cards-grid,
    .specs-grid {
      grid-template-columns: 1fr;
    }
  }
</style>
