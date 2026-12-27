<script lang="ts">
  import { onMount } from 'svelte';
  import {
    Bell,
    Send,
    MessageSquare,
    Eye,
    EyeOff,
    Cloud,
    Copy,
    Check,
    BookOpen,
    ChevronDown,
    ChevronUp,
    Download,
    Code2,
    ArrowUpRight,
    SlidersHorizontal
  } from '@lucide/svelte';
  import { openExternalUrl } from '../../services/urlService';
  import workerDashboardCode from '../../../../workers/trawangan-alert-relay/worker-dashboard.js?raw';
  import { tr, trInstant } from '../../i18n';
  import {
    isValidDiscordWebhookUrl,
    isValidTelegramConfig,
    sendTestDiscordNotification,
    sendTestNotification,
    sendTestTelegramNotification
  } from '../../services/systemNotificationService';
  import {
    extractCloudRelayConfig,
    getCloudRelayStatusSnapshot,
    isCloudRelayAutoSyncHeld,
    isValidCloudRelayConfig,
    normalizeWorkerBaseUrl,
    subscribeCloudRelayStatus,
    syncHorizontalAlertsToRelay,
    testCloudRelayConnection,
    type CloudRelayStatusSnapshot
  } from '../../services/cloudAlertRelayService';
  import { alertService } from '../../services/alertService';
  import type { AppSettings } from '../../types/market';
  import ToggleSwitch from '../common/ToggleSwitch.svelte';
  import { SettingsSection, SettingRow } from './primitives';
  import './primitives/settings-shared.css';

  const CLOUD_RELAY_GUIDE_URL =
    'https://github.com/KaleksananBarqi/trawangan/blob/main/docs/guides/cloud-alert-relay-telegram.md';

  interface Props {
    settings: AppSettings;
    onUpdateSettings: (newSettings: Partial<AppSettings>) => void;
  }

  let { settings, onUpdateSettings }: Props = $props();

  let testNotificationFeedback = $state<string | null>(null);
  let telegramTestFeedback = $state<{ ok: boolean; text: string } | null>(null);
  let isTestingTelegram = $state(false);
  let showTelegramToken = $state(false);
  let showTelegramConfig = $state(false);

  let discordTestFeedback = $state<{ ok: boolean; text: string } | null>(null);
  let isTestingDiscord = $state(false);
  let showDiscordWebhook = $state(false);
  let showDiscordConfig = $state(false);

  let cloudRelayTestFeedback = $state<{ ok: boolean; text: string } | null>(null);
  let isTestingCloudRelay = $state(false);
  let showCloudRelaySecret = $state(false);
  let showCloudRelayConfig = $state(false);
  let copiedCloudRelaySecret = $state(false);
  let showCloudRelayGuide = $state(false);
  let showWorkerCodePreview = $state(false);
  let copiedWorkerCode = $state(false);
  let workerCodeFeedback = $state<string | null>(null);
  let cloudRelayStatus = $state<CloudRelayStatusSnapshot>(getCloudRelayStatusSnapshot());

  onMount(() => {
    // Berlangganan status sinkronisasi cloud relay secara real-time.
    const unsub = subscribeCloudRelayStatus((snap) => {
      cloudRelayStatus = snap;
    });
    return unsub;
  });

  const isTelegramConfigValid = $derived(
    isValidTelegramConfig(settings.telegramBotToken, settings.telegramChatId)
  );
  const hasDiscordInput = $derived(Boolean((settings.discordWebhookUrl || '').trim()));
  const isDiscordUrlValid = $derived(isValidDiscordWebhookUrl(settings.discordWebhookUrl));

  const hasCloudRelayUrlInput = $derived(Boolean((settings.cloudRelayWorkerUrl || '').trim()));
  const isCloudRelayUrlValid = $derived(Boolean(normalizeWorkerBaseUrl(settings.cloudRelayWorkerUrl)));
  const isCloudRelayReadyForTest = $derived(
    Boolean(normalizeWorkerBaseUrl(settings.cloudRelayWorkerUrl) && (settings.cloudRelaySecret || '').trim())
  );
  const isCloudRelayActive = $derived(isValidCloudRelayConfig(extractCloudRelayConfig(settings)));

  async function handleSendTestNotification() {
    testNotificationFeedback = trInstant(
      'Ngirim notifikasi desktop...',
      'Mengirim notifikasi desktop...',
      'Sending desktop notification...'
    );
    const ok = await sendTestNotification();
    if (ok) {
      testNotificationFeedback = trInstant(
        '✓ Sip! Notifikasi wis mendarat nang desktop!',
        '✓ Notifikasi terkirim ke desktop sistem!',
        '✓ Test notification sent to system desktop!'
      );
    } else {
      testNotificationFeedback = trInstant(
        '⚠ Izin notifikasi desktop durung dibukak, Rek.',
        '⚠ Izin notifikasi desktop belum diizinkan.',
        '⚠ Desktop notification permission is not granted.'
      );
    }
    setTimeout(() => {
      testNotificationFeedback = null;
    }, 4500);
  }

  async function runExternalChannelTest(
    channelLabel: string,
    getTesting: () => boolean,
    setTesting: (v: boolean) => void,
    setFeedback: (fb: { ok: boolean; text: string } | null) => void,
    sender: () => Promise<{ ok: boolean; error?: string }>
  ) {
    if (getTesting()) return;
    setTesting(true);
    setFeedback({
      ok: true,
      text: trInstant(
        `Ngirim tes nang ${channelLabel}...`,
        `Mengirim tes ke ${channelLabel}...`,
        `Sending test to ${channelLabel}...`
      )
    });
    const res = await sender();
    setTesting(false);
    setFeedback(
      res.ok
        ? {
            ok: true,
            text: trInstant(
              `✓ Notifikasi tes melbu nang ${channelLabel}!`,
              `✓ Notifikasi tes terkirim ke ${channelLabel}!`,
              `✓ Test notification delivered to ${channelLabel}!`
            )
          }
        : {
            ok: false,
            text: `⚠ ${trInstant('Gagal', 'Gagal', 'Failed')}: ${res.error || trInstant('Ono error rek', 'Terjadi kesalahan', 'An error occurred')}`
          }
    );
    setTimeout(() => {
      setFeedback(null);
    }, 6000);
  }

  function handleSendTestTelegram() {
    return runExternalChannelTest(
      'Telegram',
      () => isTestingTelegram,
      (v) => (isTestingTelegram = v),
      (fb) => (telegramTestFeedback = fb),
      () =>
        sendTestTelegramNotification(
          settings.telegramBotToken || '',
          settings.telegramChatId || ''
        )
    );
  }

  function handleSendTestDiscord() {
    return runExternalChannelTest(
      'Discord',
      () => isTestingDiscord,
      (v) => (isTestingDiscord = v),
      (fb) => (discordTestFeedback = fb),
      () => sendTestDiscordNotification(settings.discordWebhookUrl || '')
    );
  }

  async function handleTestCloudRelay() {
    if (isTestingCloudRelay || !isCloudRelayReadyForTest) return;
    isTestingCloudRelay = true;
    cloudRelayTestFeedback = {
      ok: true,
      text: trInstant(
        'Ngetes koneksi Worker & ngirim tes Telegram...',
        'Menguji koneksi Worker & kirim tes Telegram...',
        'Testing Worker connection & Telegram delivery...'
      )
    };
    const res = await testCloudRelayConnection(
      {
        cloudRelayEnabled: true,
        cloudRelayWorkerUrl: settings.cloudRelayWorkerUrl || '',
        cloudRelaySecret: settings.cloudRelaySecret || ''
      },
      { sendTestNotification: true }
    );
    isTestingCloudRelay = false;
    if (res.ok) {
      let syncNote = '';
      if (settings.cloudRelayEnabled && !isCloudRelayAutoSyncHeld()) {
        const syncRes = await syncHorizontalAlertsToRelay(
          alertService.getAlerts(),
          {
            cloudRelayEnabled: true,
            cloudRelayWorkerUrl: settings.cloudRelayWorkerUrl || '',
            cloudRelaySecret: settings.cloudRelaySecret || ''
          },
          { debounceMs: 0 }
        );
        if (!syncRes.ok) {
          cloudRelayTestFeedback = {
            ok: false,
            text: `⚠ ${trInstant('Koneksi & tes Telegram OK, tapi gagal sync:', 'Koneksi & tes Telegram OK, tetapi gagal sync:', 'Connection & Telegram test OK, but sync failed:')} ${syncRes.error || ''}`
          };
          setTimeout(() => {
            cloudRelayTestFeedback = null;
          }, 7000);
          return;
        }
        syncNote = ` · ${syncRes.syncedCount ?? 0}`;
      }
      cloudRelayTestFeedback = {
        ok: true,
        text: trInstant(
          `✓ Nyambung & tes terkirim! (${res.activeCount ?? 0} alert aktif nang cloud${syncNote ? ` → ${syncNote.slice(3)} tersinkron` : ''})`,
          `✓ Terhubung & tes terkirim! (${res.activeCount ?? 0} alert aktif di cloud${syncNote ? ` → ${syncNote.slice(3)} tersinkron` : ''})`,
          `✓ Connected & test delivered! (${res.activeCount ?? 0} active alerts in cloud${syncNote ? ` → ${syncNote.slice(3)} synced` : ''})`
        )
      };
    } else {
      cloudRelayTestFeedback = {
        ok: false,
        text: `⚠ ${res.error || trInstant('Gagal nyambung nang Worker', 'Gagal menghubungi Worker', 'Failed to reach Worker')}`
      };
    }
    setTimeout(() => {
      cloudRelayTestFeedback = null;
    }, 7000);
  }

  async function handleCopyCloudRelaySecret() {
    const val = (settings.cloudRelaySecret || '').trim();
    if (!val || typeof navigator === 'undefined' || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(val);
      copiedCloudRelaySecret = true;
      setTimeout(() => {
        copiedCloudRelaySecret = false;
      }, 2000);
    } catch {
      // Abaikan bila izin clipboard ditolak sistem.
    }
  }

  async function handleCopyWorkerCode() {
    if (typeof navigator === 'undefined' || !navigator.clipboard) {
      workerCodeFeedback = trInstant(
        'Fitur salin otomatis ora kasedhiya, gunakno tombol Unduh .js utawa Lihat Kode.',
        'Fitur salin otomatis tidak tersedia, gunakan tombol Unduh .js atau Lihat Kode.',
        'Auto-copy unavailable, use Download .js or View Code.'
      );
      return;
    }
    try {
      await navigator.clipboard.writeText(workerDashboardCode);
      copiedWorkerCode = true;
      workerCodeFeedback = trInstant(
        '✓ Kode Worker tersalin! Tempel nang editor Edit code Cloudflare, klik Deploy.',
        '✓ Kode Worker tersalin! Tempel di editor Edit code Cloudflare, lalu klik Deploy.',
        '✓ Worker code copied! Paste into Cloudflare Edit code, then click Deploy.'
      );
      setTimeout(() => {
        copiedWorkerCode = false;
        workerCodeFeedback = null;
      }, 4500);
    } catch {
      workerCodeFeedback = trInstant(
        'Gagal nyalin otomatis, klik Lihat Kode utawa Unduh .js.',
        'Gagal menyalin otomatis, klik Lihat Kode atau Unduh .js.',
        'Auto-copy failed, click View Code or Download .js.'
      );
    }
  }

  function handleDownloadWorkerCode() {
    if (typeof document === 'undefined' || typeof Blob === 'undefined') return;
    const blob = new Blob([workerDashboardCode], { type: 'text/javascript;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'trawangan-alert-relay.js';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    workerCodeFeedback = trInstant(
      '✓ File trawangan-alert-relay.js diunduh.',
      '✓ File trawangan-alert-relay.js berhasil diunduh.',
      '✓ trawangan-alert-relay.js downloaded.'
    );
    setTimeout(() => {
      workerCodeFeedback = null;
    }, 4000);
  }

  function formatSyncTime(ts: number | null): string {
    if (!ts) return trInstant('Durung tau sync', 'Belum pernah sinkronisasi', 'Never synced');
    return new Date(ts).toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  }
</script>

<div class="settings-page">
  <SettingsSection
    title={$tr('Notifikasi Lokal & Indikator', 'Notifikasi Lokal & Indikator', 'Local & Indicator Notifications')}
    subtitle={$tr(
      'Atur suoro bel, pop-up desktop OS, lan penerusan alert soko indikator Pine Script.',
      'Atur efek suara, notifikasi desktop sistem operasi, dan penyaluran alert dari indikator Pine Script.',
      'Configure audio chimes, native OS desktop notifications, and Pine Script indicator alert routing.'
    )}
  >
    <SettingRow
      settingId="notifications.sound-chime"
      label={$tr('Suoro Bel Alert (Audio Chime)', 'Efek Suara Notifikasi (Audio Chime)', 'Notification Sound Chime')}
      description={$tr(
        'Munekno suoro teng-teng bening pas rega nembus garis Alert.',
        'Bunyikan nada kristal sintetis saat harga menembus level Alert.',
        'Play a synthesized crystal chime whenever price crosses an Alert level.'
      )}
    >
      <ToggleSwitch
        checked={Boolean(settings.soundEnabled)}
        ariaLabel="Efek Suara Notifikasi"
        onchange={(next) => onUpdateSettings({ soundEnabled: next })}
      />
    </SettingRow>

    <SettingRow
      settingId="notifications.desktop-os"
      label={$tr('Notifikasi Desktop OS', 'Notifikasi Desktop Sistem', 'System Desktop Notifications')}
      description={$tr(
        'Kirim pop-up notifikasi asli nang pojok layar OS (Linux, Windows, macOS) pas alert jeblug.',
        'Kirim notifikasi native ke pusat notifikasi OS (Linux, Windows, macOS) saat alert terpicu.',
        'Send native OS desktop notifications (Linux, Windows, macOS) when alerts trigger.'
      )}
    >
      <button
        type="button"
        class="settings-btn"
        onclick={handleSendTestNotification}
        title={$tr('Jajal kirim notifikasi tes nang desktop', 'Kirim notifikasi uji coba ke desktop sistem', 'Send a test notification to your desktop')}
      >
        <Bell size={12} />
        <span>{$tr('Jajal Desktop', 'Tes Desktop', 'Test Desktop')}</span>
      </button>
      <ToggleSwitch
        checked={settings.systemNotificationEnabled !== false}
        ariaLabel="Notifikasi Desktop Sistem"
        onchange={(next) => onUpdateSettings({ systemNotificationEnabled: next })}
      />

      {#snippet footer()}
        {#if testNotificationFeedback}
          <span class="notif-feedback mono-nums">{testNotificationFeedback}</span>
        {/if}
      {/snippet}
    </SettingRow>

    <SettingRow
      settingId="notifications.pine-alerts"
      label={$tr('Notifikasi Indikator (Pine Script)', 'Notifikasi Indikator (Pine Script)', 'Indicator Notifications (Pine Script)')}
      description={$tr(
        'Aktifno utawa mateni toast, suoro, desktop, Telegram & Discord soko alert() indikator. Ora ngganggu Price Alert.',
        'Aktifkan atau matikan toast, suara, desktop, Telegram & Discord dari alert() indikator. Tidak memengaruhi Price Alert.',
        'Enable or disable toast, sound, desktop, Telegram & Discord notifications from indicator alert() calls. Price Alerts stay active.'
      )}
    >
      <ToggleSwitch
        checked={settings.indicatorNotificationsEnabled !== false}
        ariaLabel="Notifikasi Indikator"
        onchange={(next) => onUpdateSettings({ indicatorNotificationsEnabled: next })}
      />
    </SettingRow>
  </SettingsSection>

  <SettingsSection
    title={$tr('Kanal Eksternal & Cloud Relay 24/7', 'Kanal Eksternal & Cloud Relay 24/7', 'External Channels & 24/7 Cloud Relay')}
    subtitle={$tr(
      'Bukak tombol Konfigurasi kanggo ngisi token bot, webhook URL, utawa Cloudflare Worker pribadimu.',
      'Klik Konfigurasi pada tiap kanal untuk mengatur token bot, webhook URL, atau Cloudflare Worker mandiri.',
      'Expand Configure on each channel to set bot tokens, webhook URLs, or your self-hosted Cloudflare Worker.'
    )}
  >
    <!-- Telegram Bot -->
    <SettingRow
      settingId="notifications.telegram-bot"
      label={$tr('Notifikasi Bot Telegram', 'Notifikasi Bot Telegram', 'Telegram Bot Notifications')}
      description={$tr(
        'Terusno Price Alert & Pine Script Alert langsung nang chat utawa grup Telegram-mu.',
        'Teruskan Price Alert & Pine Script Alert ke chat atau grup Telegram Anda.',
        'Forward Price Alerts & Pine Script Alerts straight to your Telegram chat or group.'
      )}
    >
      <span
        class="settings-status-pill {isTelegramConfigValid && settings.telegramNotificationEnabled
          ? 'is-active'
          : isTelegramConfigValid
            ? 'is-warn'
            : 'is-muted'}"
      >
        {#if isTelegramConfigValid && settings.telegramNotificationEnabled}
          {$tr('Aktif', 'Aktif', 'Active')}
        {:else if isTelegramConfigValid}
          {$tr('Nonaktif', 'Nonaktif', 'Paused')}
        {:else}
          {$tr('Belum Dikonfigurasi', 'Belum Dikonfigurasi', 'Not Configured')}
        {/if}
      </span>

      <button
        type="button"
        class="settings-btn"
        onclick={() => (showTelegramConfig = !showTelegramConfig)}
        aria-expanded={showTelegramConfig}
      >
        <SlidersHorizontal size={12} />
        <span>{showTelegramConfig ? $tr('Sembunyikan', 'Sembunyikan', 'Hide') : $tr('Konfigurasi', 'Konfigurasi', 'Configure')}</span>
      </button>

      <ToggleSwitch
        checked={Boolean(settings.telegramNotificationEnabled)}
        ariaLabel="Notifikasi Bot Telegram"
        onchange={(next) => {
          onUpdateSettings({ telegramNotificationEnabled: next });
          if (next && !isTelegramConfigValid) showTelegramConfig = true;
        }}
      />

      {#snippet footer()}
        {#if telegramTestFeedback}
          <span class="notif-feedback {telegramTestFeedback.ok ? '' : 'is-error'} mono-nums">
            {telegramTestFeedback.text}
          </span>
        {/if}

        {#if showTelegramConfig}
          <div class="channel-drawer">
            <div class="channel-fields-grid">
              <div class="channel-field">
                <label class="field-label" for="telegram-bot-token">Bot Token</label>
                <div class="secret-input-wrap">
                  <input
                    id="telegram-bot-token"
                    type={showTelegramToken ? 'text' : 'password'}
                    class="settings-input mono-nums field-grow"
                    placeholder={$tr(
                      'Conto: 123456789:ABCDefGhIJKlmNoPQRsTUVwxyZ',
                      'Contoh: 123456789:ABCDefGhIJKlmNoPQRsTUVwxyZ',
                      'Example: 123456789:ABCDefGhIJKlmNoPQRsTUVwxyZ'
                    )}
                    value={settings.telegramBotToken || ''}
                    oninput={(e) => onUpdateSettings({ telegramBotToken: e.currentTarget.value })}
                    onchange={(e) => onUpdateSettings({ telegramBotToken: e.currentTarget.value.trim() })}
                    autocomplete="off"
                  />
                  <button
                    type="button"
                    class="settings-btn icon-only-btn"
                    onclick={() => (showTelegramToken = !showTelegramToken)}
                    title={showTelegramToken ? $tr('Singidno Token', 'Sembunyikan Token', 'Hide Token') : $tr('Delok Token', 'Lihat Token', 'Show Token')}
                  >
                    {#if showTelegramToken}
                      <EyeOff size={13} />
                    {:else}
                      <Eye size={13} />
                    {/if}
                  </button>
                </div>
              </div>

              <div class="channel-field">
                <label class="field-label" for="telegram-chat-id">Chat ID</label>
                <input
                  id="telegram-chat-id"
                  type="text"
                  class="settings-input mono-nums"
                  placeholder={$tr('Conto: 123456789 utawa -100...', 'Contoh: 123456789 atau -100...', 'Example: 123456789 or -100...')}
                  value={settings.telegramChatId || ''}
                  oninput={(e) => onUpdateSettings({ telegramChatId: e.currentTarget.value })}
                  onchange={(e) => onUpdateSettings({ telegramChatId: e.currentTarget.value.trim() })}
                  autocomplete="off"
                />
              </div>
            </div>

            <div class="drawer-actions">
              <button
                type="button"
                class="settings-btn settings-btn-primary"
                disabled={isTestingTelegram || !isTelegramConfigValid}
                onclick={handleSendTestTelegram}
                title={isTelegramConfigValid
                  ? $tr('Kirim pesen tes nang Bot Telegram', 'Kirim pesan tes ke Bot Telegram', 'Send test message to Telegram Bot')
                  : $tr('Isien dhisik Bot Token karo Chat ID', 'Lengkapi Bot Token & Chat ID terlebih dahulu', 'Fill in Bot Token & Chat ID first')}
              >
                <Send size={12} />
                <span>{isTestingTelegram ? $tr('Ngirim...', 'Mengirim...', 'Sending...') : $tr('Jajal Telegram', 'Tes Telegram', 'Test Telegram')}</span>
              </button>
            </div>
          </div>
        {/if}
      {/snippet}
    </SettingRow>

    <!-- Discord Webhook -->
    <SettingRow
      settingId="notifications.discord-webhook"
      label={$tr('Notifikasi Webhook Discord', 'Notifikasi Webhook Discord', 'Discord Webhook Notifications')}
      description={$tr(
        'Kirim Rich Embed mbois nang channel Discord-mu pas Price Alert utawa Pine Alert muni.',
        'Kirim Rich Embed ke channel Discord Anda saat Price Alert atau Pine Alert terpicu.',
        'Post Rich Embeds to your Discord channel when Price Alerts or Pine Alerts fire.'
      )}
    >
      <span
        class="settings-status-pill {isDiscordUrlValid && settings.discordNotificationEnabled
          ? 'is-active'
          : isDiscordUrlValid
            ? 'is-warn'
            : 'is-muted'}"
      >
        {#if isDiscordUrlValid && settings.discordNotificationEnabled}
          {$tr('Aktif', 'Aktif', 'Active')}
        {:else if isDiscordUrlValid}
          {$tr('Nonaktif', 'Nonaktif', 'Paused')}
        {:else}
          {$tr('Belum Dikonfigurasi', 'Belum Dikonfigurasi', 'Not Configured')}
        {/if}
      </span>

      <button
        type="button"
        class="settings-btn"
        onclick={() => (showDiscordConfig = !showDiscordConfig)}
        aria-expanded={showDiscordConfig}
      >
        <SlidersHorizontal size={12} />
        <span>{showDiscordConfig ? $tr('Sembunyikan', 'Sembunyikan', 'Hide') : $tr('Konfigurasi', 'Konfigurasi', 'Configure')}</span>
      </button>

      <ToggleSwitch
        checked={Boolean(settings.discordNotificationEnabled)}
        ariaLabel="Notifikasi Webhook Discord"
        onchange={(next) => {
          onUpdateSettings({ discordNotificationEnabled: next });
          if (next && !isDiscordUrlValid) showDiscordConfig = true;
        }}
      />

      {#snippet footer()}
        {#if discordTestFeedback}
          <span class="notif-feedback {discordTestFeedback.ok ? '' : 'is-error'} mono-nums">
            {discordTestFeedback.text}
          </span>
        {:else if hasDiscordInput && !isDiscordUrlValid}
          <span class="notif-feedback is-error mono-nums">
            ⚠ {$tr('URL kudu diawali https://discord.com/api/webhooks/', 'URL harus diawali https://discord.com/api/webhooks/', 'URL must start with https://discord.com/api/webhooks/')}
          </span>
        {/if}

        {#if showDiscordConfig}
          <div class="channel-drawer">
            <div class="channel-field">
              <label class="field-label" for="discord-webhook-url">Webhook URL</label>
              <div class="secret-input-wrap">
                <input
                  id="discord-webhook-url"
                  type={showDiscordWebhook ? 'text' : 'password'}
                  class="settings-input mono-nums field-grow {hasDiscordInput && !isDiscordUrlValid ? 'input-invalid' : ''}"
                  placeholder="https://discord.com/api/webhooks/..."
                  value={settings.discordWebhookUrl || ''}
                  oninput={(e) => onUpdateSettings({ discordWebhookUrl: e.currentTarget.value })}
                  onchange={(e) => onUpdateSettings({ discordWebhookUrl: e.currentTarget.value.trim() })}
                  autocomplete="off"
                />
                <button
                  type="button"
                  class="settings-btn icon-only-btn"
                  onclick={() => (showDiscordWebhook = !showDiscordWebhook)}
                  title={showDiscordWebhook ? $tr('Singidno URL', 'Sembunyikan URL', 'Hide URL') : $tr('Delok URL', 'Lihat URL', 'Show URL')}
                >
                  {#if showDiscordWebhook}
                    <EyeOff size={13} />
                  {:else}
                    <Eye size={13} />
                  {/if}
                </button>
              </div>
            </div>

            <div class="drawer-actions">
              <button
                type="button"
                class="settings-btn settings-btn-primary"
                disabled={isTestingDiscord || !isDiscordUrlValid}
                onclick={handleSendTestDiscord}
                title={isDiscordUrlValid
                  ? $tr('Kirim pesen tes nang Discord Webhook', 'Kirim pesan tes ke Discord Webhook', 'Send test message to Discord Webhook')
                  : $tr('Lebokno URL Webhook Discord sing bener dhisik', 'Masukkan URL Webhook Discord yang valid terlebih dahulu', 'Enter a valid Discord Webhook URL first')}
              >
                <MessageSquare size={12} />
                <span>{isTestingDiscord ? $tr('Ngirim...', 'Mengirim...', 'Sending...') : $tr('Jajal Discord', 'Tes Discord', 'Test Discord')}</span>
              </button>
            </div>
          </div>
        {/if}
      {/snippet}
    </SettingRow>

    <!-- Cloudflare Worker Cloud Relay 24/7 -->
    <SettingRow
      settingId="notifications.cloud-relay"
      label={$tr('Cloud Alert Relay 24/7 (Cloudflare Worker)', 'Cloud Alert Relay 24/7 (Cloudflare Worker)', '24/7 Cloud Alert Relay (Cloudflare Worker)')}
      badge={$tr('OPSIONAL', 'OPSIONAL', 'OPTIONAL')}
      description={$tr(
        'Sambungno nang Cloudflare Worker duwekmu dhewe (gratis). Khusus Price Alert horizontal, dicek saben 1 menit meski laptop mati.',
        'Hubungkan ke Cloudflare Worker mandiri milik Anda (gratis). Khusus Price Alert horizontal aktif, interval cek 1 menit meski laptop mati.',
        'Connect to your self-hosted Cloudflare Worker (free tier). Horizontal active Price Alerts only, 1-minute Cron check even while offline.'
      )}
    >
      <span
        class="settings-status-pill {isCloudRelayActive
          ? 'is-active'
          : isCloudRelayReadyForTest
            ? 'is-warn'
            : 'is-muted'}"
      >
        {#if isCloudRelayActive}
          {$tr('Aktif', 'Aktif', 'Active')}
        {:else if isCloudRelayReadyForTest}
          {$tr('Nonaktif', 'Nonaktif', 'Paused')}
        {:else}
          {$tr('Belum Dikonfigurasi', 'Belum Dikonfigurasi', 'Not Configured')}
        {/if}
      </span>

      <button
        type="button"
        class="settings-btn"
        onclick={() => (showCloudRelayConfig = !showCloudRelayConfig)}
        aria-expanded={showCloudRelayConfig}
      >
        <SlidersHorizontal size={12} />
        <span>{showCloudRelayConfig ? $tr('Sembunyikan', 'Sembunyikan', 'Hide') : $tr('Konfigurasi', 'Konfigurasi', 'Configure')}</span>
      </button>

      <ToggleSwitch
        checked={Boolean(settings.cloudRelayEnabled)}
        ariaLabel="Cloud Alert Relay 24/7"
        onchange={(next) => {
          onUpdateSettings({ cloudRelayEnabled: next });
          if (next && !isCloudRelayReadyForTest) showCloudRelayConfig = true;
        }}
      />

      {#snippet footer()}
        <div class="relay-status-line mono-nums">
          <span
            class="settings-status-pill {!isCloudRelayActive
              ? 'is-muted'
              : cloudRelayStatus.state === 'synced'
                ? 'is-active'
                : cloudRelayStatus.state === 'syncing'
                  ? 'is-info'
                  : cloudRelayStatus.state === 'error'
                    ? 'is-error'
                    : 'is-muted'}"
          >
            {#if !isCloudRelayActive}
              {$tr('Sync nonaktif', 'Sinkronisasi nonaktif', 'Sync disabled')}
            {:else if cloudRelayStatus.state === 'syncing'}
              {$tr('Nyinkronno...', 'Menyinkronkan...', 'Syncing...')}
            {:else if cloudRelayStatus.state === 'synced'}
              ✓ {$tr('Sync', 'Tersinkron', 'Synced')} ({cloudRelayStatus.syncedCount}) · {formatSyncTime(cloudRelayStatus.lastSyncAt)}
            {:else if cloudRelayStatus.state === 'error'}
              ⚠ {$tr('Error sync', 'Gagal sync', 'Sync error')}: {cloudRelayStatus.lastError || '-'}
            {:else}
              {$tr('Siap sync', 'Siap sinkronisasi', 'Ready to sync')}
            {/if}
          </span>
        </div>

        {#if cloudRelayTestFeedback}
          <span class="notif-feedback {cloudRelayTestFeedback.ok ? '' : 'is-error'} mono-nums">
            {cloudRelayTestFeedback.text}
          </span>
        {:else if hasCloudRelayUrlInput && !isCloudRelayUrlValid}
          <span class="notif-feedback is-error mono-nums">
            ⚠ {$tr('Worker URL kudu diawali https://', 'Worker URL wajib diawali https://', 'Worker URL must start with https://')}
          </span>
        {/if}

        {#if showCloudRelayConfig}
          <div class="channel-drawer">
            <div class="channel-fields-grid">
              <div class="channel-field">
                <label class="field-label" for="cloud-relay-url">Worker URL</label>
                <input
                  id="cloud-relay-url"
                  type="text"
                  class="settings-input mono-nums {hasCloudRelayUrlInput && !isCloudRelayUrlValid ? 'input-invalid' : ''}"
                  placeholder="https://trawangan-alert-relay.akun.workers.dev"
                  value={settings.cloudRelayWorkerUrl || ''}
                  oninput={(e) => onUpdateSettings({ cloudRelayWorkerUrl: e.currentTarget.value })}
                  onchange={(e) => onUpdateSettings({ cloudRelayWorkerUrl: e.currentTarget.value.trim() })}
                  autocomplete="off"
                />
              </div>

              <div class="channel-field">
                <label class="field-label" for="cloud-relay-secret">Shared Secret (RELAY_SECRET)</label>
                <div class="secret-input-wrap">
                  <input
                    id="cloud-relay-secret"
                    type={showCloudRelaySecret ? 'text' : 'password'}
                    class="settings-input mono-nums field-grow"
                    placeholder={$tr('Tempel RELAY_SECRET...', 'Tempel RELAY_SECRET...', 'Paste RELAY_SECRET...')}
                    value={settings.cloudRelaySecret || ''}
                    oninput={(e) => onUpdateSettings({ cloudRelaySecret: e.currentTarget.value })}
                    onchange={(e) => onUpdateSettings({ cloudRelaySecret: e.currentTarget.value.trim() })}
                    autocomplete="off"
                  />
                  <button
                    type="button"
                    class="settings-btn icon-only-btn"
                    onclick={handleCopyCloudRelaySecret}
                    title={$tr('Salin Shared Secret', 'Salin Shared Secret', 'Copy Shared Secret')}
                  >
                    {#if copiedCloudRelaySecret}
                      <Check size={13} />
                    {:else}
                      <Copy size={13} />
                    {/if}
                  </button>
                  <button
                    type="button"
                    class="settings-btn icon-only-btn"
                    onclick={() => (showCloudRelaySecret = !showCloudRelaySecret)}
                    title={showCloudRelaySecret ? $tr('Singidno Secret', 'Sembunyikan Secret', 'Hide Secret') : $tr('Delok Secret', 'Lihat Secret', 'Show Secret')}
                  >
                    {#if showCloudRelaySecret}
                      <EyeOff size={13} />
                    {:else}
                      <Eye size={13} />
                    {/if}
                  </button>
                </div>
              </div>
            </div>

            <div class="drawer-actions">
              <button
                type="button"
                class="settings-btn settings-btn-primary"
                disabled={isTestingCloudRelay || !isCloudRelayReadyForTest}
                onclick={handleTestCloudRelay}
                title={isCloudRelayReadyForTest
                  ? $tr('Tes koneksi Worker & kirim notif uji coba nang Telegram', 'Uji koneksi Worker & kirim notifikasi uji coba ke Telegram', 'Test Worker health & send Telegram test alert')
                  : $tr('Isien dhisik Worker URL karo Shared Secret', 'Isi Worker URL & Shared Secret terlebih dahulu', 'Enter Worker URL & Shared Secret first')}
              >
                <Cloud size={12} />
                <span>{isTestingCloudRelay ? $tr('Ngetes...', 'Menguji...', 'Testing...') : $tr('Tes Koneksi & Tes Telegram', 'Tes Koneksi & Tes Telegram', 'Test Relay & Telegram')}</span>
              </button>
            </div>

            <div class="relay-worker-code-bar">
              <span class="inline-label">
                <Code2 size={12} />
                <span>{$tr('Kode Worker Cloudflare (siap tempel):', 'Kode Worker Cloudflare (siap tempel):', 'Cloudflare Worker code (ready to paste):')}</span>
              </span>
              <div class="relay-worker-code-actions">
                <button
                  type="button"
                  class="settings-btn"
                  onclick={handleCopyWorkerCode}
                >
                  {#if copiedWorkerCode}
                    <Check size={11} />
                    <span>{$tr('Tersalin!', 'Tersalin!', 'Copied!')}</span>
                  {:else}
                    <Copy size={11} />
                    <span>{$tr('Salin Kode Worker (.js)', 'Salin Kode Worker (.js)', 'Copy Worker Code (.js)')}</span>
                  {/if}
                </button>
                <button
                  type="button"
                  class="settings-btn"
                  onclick={handleDownloadWorkerCode}
                >
                  <Download size={11} />
                  <span>{$tr('Unduh .js', 'Unduh .js', 'Download .js')}</span>
                </button>
                <button
                  type="button"
                  class="settings-btn"
                  onclick={() => (showWorkerCodePreview = !showWorkerCodePreview)}
                >
                  {#if showWorkerCodePreview}
                    <EyeOff size={11} />
                    <span>{$tr('Tutup Kode', 'Tutup Kode', 'Hide Code')}</span>
                  {:else}
                    <Eye size={11} />
                    <span>{$tr('Lihat Kode', 'Lihat Kode', 'View Code')}</span>
                  {/if}
                </button>
              </div>
            </div>

            {#if workerCodeFeedback}
              <div class="notif-feedback">{workerCodeFeedback}</div>
            {/if}

            {#if showWorkerCodePreview}
              <pre class="settings-code-block worker-code-preview"><code>{workerDashboardCode}</code></pre>
            {/if}

            <div class="relay-guide-wrap">
              <button
                type="button"
                class="relay-guide-toggle"
                onclick={() => (showCloudRelayGuide = !showCloudRelayGuide)}
                aria-expanded={showCloudRelayGuide}
              >
                <span class="inline-label">
                  <BookOpen size={12} />
                  <span>{$tr('Panduan Setup Cloudflare & Telegram 24/7', 'Panduan Setup Cloudflare & Telegram 24/7', 'Cloudflare & Telegram 24/7 Setup Guide')}</span>
                </span>
                {#if showCloudRelayGuide}
                  <ChevronUp size={13} />
                {:else}
                  <ChevronDown size={13} />
                {/if}
              </button>

              {#if showCloudRelayGuide}
                <div class="relay-guide-body">
                  <ol class="relay-guide-steps">
                    <li>{$tr('Siapno Bot Telegram (Token + Chat ID soko @BotFather, podo karo kolom Telegram nang dhuwur).', 'Siapkan Bot Telegram (Token + Chat ID dari @BotFather, sama seperti kolom Telegram di atas).', 'Prepare a Telegram Bot (Token + Chat ID from @BotFather, same as the Telegram fields above).')}</li>
                    <li>{$tr('Daftar Cloudflare gratis (tanpa kartu kredit) nang dash.cloudflare.com, terus gawe KV jenenge ALERTS_KV (Storage & Databases → KV).', 'Daftar Cloudflare gratis (tanpa kartu kredit) di dash.cloudflare.com, lalu buat KV bernama ALERTS_KV (Storage & Databases → KV).', 'Sign up free at dash.cloudflare.com (no card required), then create a KV namespace named ALERTS_KV (Storage & Databases → KV).')}</li>
                    <li>{$tr('Gawe Worker anyar (Workers & Pages → Create Worker → Deploy → Edit code), hapus isine, klik "Salin Kode Worker (.js)" nang dhuwur, tempel nang editor → klik Deploy.', 'Buat Worker baru (Workers & Pages → Create Worker → Deploy → Edit code), hapus contohnya, klik "Salin Kode Worker (.js)" di atas, tempel di editor → klik Deploy.', 'Create a Worker (Workers & Pages → Create Worker → Deploy → Edit code), clear sample code, click "Copy Worker Code (.js)" above, paste into the editor → click Deploy.')}</li>
                    <li>{$tr('Nang tab Settings Worker: (a) Bindings → sambungno KV ALERTS_KV; (b) Trigger Events → Cron * * * * *; (c) Variables & Secrets → isi Secret RELAY_SECRET, TELEGRAM_BOT_TOKEN, lan TELEGRAM_CHAT_ID.', 'Di tab Settings Worker: (a) Bindings → hubungkan KV ALERTS_KV; (b) Trigger Events → Cron * * * * *; (c) Variables & Secrets → isi Secret RELAY_SECRET, TELEGRAM_BOT_TOKEN, dan TELEGRAM_CHAT_ID.', 'In Worker Settings: (a) Bindings → bind KV ALERTS_KV; (b) Trigger Events → Cron * * * * *; (c) Variables & Secrets → add Secrets RELAY_SECRET, TELEGRAM_BOT_TOKEN, and TELEGRAM_CHAT_ID.')}</li>
                    <li>{$tr('Salin URL workers.dev lan RELAY_SECRET nang kolom dhuwur, aktifno toggle, terus klik "Tes Koneksi & Tes Telegram".', 'Salin URL workers.dev dan RELAY_SECRET ke kolom di atas, aktifkan toggle, lalu klik "Tes Koneksi & Tes Telegram".', 'Paste your workers.dev URL and RELAY_SECRET above, enable the toggle, then click "Test Relay & Telegram".')}</li>
                  </ol>
                  <div class="relay-guide-doc-path">
                    <span>{$tr('Panduan lengkap klik-per-klik', 'Panduan lengkap klik-per-klik', 'Full click-by-click guide')}:</span>
                    <button
                      type="button"
                      class="settings-btn"
                      onclick={() => openExternalUrl(CLOUD_RELAY_GUIDE_URL)}
                      title={CLOUD_RELAY_GUIDE_URL}
                    >
                      <span>{$tr('Bukak nang GitHub', 'Buka di GitHub', 'Open on GitHub')}</span>
                      <ArrowUpRight size={11} />
                    </button>
                  </div>
                </div>
              {/if}
            </div>
          </div>
        {/if}
      {/snippet}
    </SettingRow>
  </SettingsSection>
</div>

<style>
  .notif-feedback {
    font-size: var(--font-size-sm, 10.5px);
    color: var(--bull-color, #22c55e);
  }

  .notif-feedback.is-error {
    color: var(--status-danger, #ff4466);
  }

  .channel-drawer {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px;
    background-color: var(--bg-surface, #121212);
    border-radius: var(--radius-md, 6px);
  }

  .channel-fields-grid {
    display: grid;
    grid-template-columns: 1.35fr 1fr;
    gap: 10px;
  }

  .channel-field {
    display: flex;
    flex-direction: column;
    gap: 5px;
    min-width: 0;
  }

  .field-label {
    font-size: var(--font-size-base, 11px);
    font-weight: 600;
    color: var(--text-muted, #a3a3a3);
  }

  .secret-input-wrap {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .field-grow {
    flex: 1;
    min-width: 0;
  }

  .icon-only-btn {
    padding: 6px 8px;
    flex-shrink: 0;
  }

  .input-invalid {
    box-shadow: 0 0 0 1.5px var(--status-danger, #ff4466);
  }

  .drawer-actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
  }

  .relay-status-line {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .relay-worker-code-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px;
    padding: 8px 10px;
    background-color: var(--bg-container, #141414);
    border-radius: var(--radius-md, 6px);
  }

  .inline-label {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: var(--font-size-base, 11px);
    font-weight: 600;
    color: var(--text-main, #f7f7f7);
  }

  .relay-worker-code-actions {
    display: inline-flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
  }

  .worker-code-preview {
    max-height: 260px;
    overflow: auto;
    user-select: text;
  }

  .relay-guide-wrap {
    border-radius: var(--radius-md, 6px);
    background-color: var(--bg-container, #141414);
    overflow: hidden;
  }

  .relay-guide-toggle {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    background: transparent;
    border: none;
    color: var(--text-muted, #a3a3a3);
    padding: 8px 10px;
    cursor: pointer;
    transition: background-color 0.14s ease, color 0.14s ease;
  }

  .relay-guide-toggle:hover {
    background-color: var(--bg-hover, #262626);
    color: var(--text-main, #f7f7f7);
  }

  .relay-guide-body {
    padding: 0 12px 12px 12px;
    font-size: var(--font-size-base, 11px);
    color: var(--text-muted, #a3a3a3);
    line-height: 1.5;
  }

  .relay-guide-steps {
    margin: 2px 0 8px 16px;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .relay-guide-doc-path {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    font-size: var(--font-size-sm, 10.5px);
    color: var(--text-dim, #808080);
  }
</style>
