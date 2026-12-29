<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import {
    Plug,
    ShieldCheck,
    Copy,
    Check,
    Eye,
    EyeOff,
    RefreshCw,
    Terminal,
    Activity,
  } from '@lucide/svelte';
  import ToggleSwitch from '../common/ToggleSwitch.svelte';
  import { t, tr } from '../../i18n';
  import {
    getMcpStatus,
    setMcpConfig,
    regenerateMcpToken,
    getMcpActivityLog,
    testMcpSelfCheck,
    type McpStatusInfo,
    type McpActivityEntry,
  } from '../../services/mcpBridgeService';
  import { isTauriEnvironment } from '../../utils/tauriEnv';
  import { mcpBootFacade } from '../../services/mcpBootFacade';
  import { SettingsSection, SettingRow } from './primitives';
  import './primitives/settings-shared.css';

  let status = $state<McpStatusInfo | null>(null);
  let activityLog = $state<McpActivityEntry[]>([]);
  let showActivity = $state(false);
  let portInput = $state('47840');
  let showToken = $state(false);
  let isBusy = $state(false);
  let feedback = $state<{ ok: boolean; text: string } | null>(null);
  let copiedKind = $state<'token' | 'claude' | 'http' | null>(null);
  let copiedTimer: ReturnType<typeof setTimeout> | null = null;

  onDestroy(() => {
    if (copiedTimer) {
      clearTimeout(copiedTimer);
      copiedTimer = null;
    }
  });

  const isTauri = isTauriEnvironment();

  async function refreshStatus() {
    if (!isTauri) return;
    try {
      const [s, logs] = await Promise.all([getMcpStatus(), getMcpActivityLog()]);
      status = s;
      activityLog = logs;
      portInput = String(s.configuredPort || 47840);
    } catch (err: any) {
      feedback = { ok: false, text: err?.message || 'Gagal memuat status Local MCP Bridge.' };
    }
  }

  async function handleSelfTest() {
    if (!isTauri || isBusy) return;
    isBusy = true;
    feedback = null;
    try {
      const res = await testMcpSelfCheck();
      await refreshStatus();
      feedback = {
        ok: true,
        text: `Self-test OK (${res.latencyMs} ms) - ${res.serverName ?? 'trawangan'} v${res.serverVersion ?? ''} [${(res.supportedVersions || []).join(', ')}]`,
      };
    } catch (err: any) {
      feedback = { ok: false, text: err?.message || 'Self-test MCP gagal.' };
    } finally {
      isBusy = false;
    }
  }

  onMount(() => {
    void refreshStatus();
  });

  function parsePort(): number {
    const n = Number(portInput);
    if (!Number.isInteger(n) || n < 1024 || n > 65535) {
      throw new Error('Port MCP harus berupa angka antara 1024 dan 65535.');
    }
    return n;
  }

  async function handleToggle(nextEnabled: boolean) {
    if (!isTauri || isBusy) return;
    isBusy = true;
    feedback = null;
    try {
      const port = parsePort();
      const updated = await setMcpConfig(nextEnabled, port, Boolean(status?.allowMutations));
      status = updated;
      if (updated.enabled) {
        void mcpBootFacade.ensureAttached();
      }
      feedback = {
        ok: true,
        text: updated.running
          ? `Local MCP Bridge aktif di 127.0.0.1:${updated.activePort}.`
          : 'Local MCP Bridge dimatikan (0 port terbuka).',
      };
    } catch (err: any) {
      feedback = { ok: false, text: err?.message || 'Gagal mengubah status MCP.' };
    } finally {
      isBusy = false;
    }
  }

  async function handleToggleMutations(nextAllow: boolean) {
    if (!isTauri || isBusy || !status) return;
    isBusy = true;
    feedback = null;
    try {
      const port = parsePort();
      const updated = await setMcpConfig(status.enabled, port, nextAllow);
      status = updated;
      feedback = {
        ok: true,
        text: updated.allowMutations
          ? 'MCP Mutation Gate aktif (mode otonom kanvas, plan & alert diizinkan; eksekusi order broker tetap terblokir).'
          : 'MCP Mutation Gate dimatikan (kembali 100% Read-Only).',
      };
    } catch (err: any) {
      feedback = { ok: false, text: err?.message || 'Gagal mengubah izin mutasi MCP.' };
    } finally {
      isBusy = false;
    }
  }

  async function handleApplyPort() {
    if (!isTauri || isBusy || !status) return;
    isBusy = true;
    feedback = null;
    try {
      const port = parsePort();
      const updated = await setMcpConfig(status.enabled, port, status.allowMutations);
      status = updated;
      feedback = {
        ok: true,
        text: `Port MCP diperbarui ke ${updated.configuredPort}.`,
      };
    } catch (err: any) {
      feedback = { ok: false, text: err?.message || 'Gagal memperbarui port MCP.' };
    } finally {
      isBusy = false;
    }
  }

  async function handleRegenerateToken() {
    if (!isTauri || isBusy) return;
    isBusy = true;
    feedback = null;
    try {
      const updated = await regenerateMcpToken();
      status = updated;
      feedback = {
        ok: true,
        text: 'Bearer Token baru berhasil dibuat. Perbarui konfigurasi klien HTTP Anda.',
      };
    } catch (err: any) {
      feedback = { ok: false, text: err?.message || 'Gagal membuat ulang Bearer Token.' };
    } finally {
      isBusy = false;
    }
  }

  async function copyText(kind: 'token' | 'claude' | 'http', value: string) {
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) return;
    await navigator.clipboard.writeText(value);
    copiedKind = kind;
    if (copiedTimer) {
      clearTimeout(copiedTimer);
    }
    copiedTimer = setTimeout(() => {
      if (copiedKind === kind) copiedKind = null;
      copiedTimer = null;
    }, 1800);
  }

  const claudeConfigSnippet = $derived(
    JSON.stringify(
      {
        mcpServers: {
          trawangan: {
            command: status?.proxyBinaryPath || 'trawangan-mcp',
          },
        },
      },
      null,
      2
    )
  );

  const httpConfigSnippet = $derived(
    JSON.stringify(
      {
        mcpServers: {
          trawangan: {
            type: 'streamable-http',
            url: status?.endpointUrl || `http://127.0.0.1:${portInput || 47840}/mcp`,
            headers: {
              Authorization: `Bearer ${status?.token || '<TOKEN>'}`,
            },
          },
        },
      },
      null,
      2
    )
  );

  const maskedToken = $derived(
    status?.token
      ? `${status.token.slice(0, 8)}••••••••••••••••••••••••••••••••••••••••••••••••${status.token.slice(-8)}`
      : ''
  );
</script>

<div class="settings-page mcp-tab-pane">
  <!-- Header Status Local MCP Bridge -->
  <div class="hero-header">
    <div class="hero-left">
      <div class="hero-icon">
        <Plug size={18} />
      </div>
      <div>
        <h3 class="hero-title">{$t('mcp.tabTitle')}</h3>
        <p class="hero-sub">{$t('mcp.tabSubtitle')}</p>
      </div>
    </div>

    <div class="hero-badges">
      {#if status?.running}
        <span class="settings-status-pill is-info mono-nums">
          {$t('mcp.subscribersLabel')}: {status.activeSubscribers}/{status.maxSubscribers}
        </span>
      {/if}
      <span class="settings-status-pill mono-nums {status?.running ? 'is-active' : 'is-muted'}">
        {status?.running ? `RUNNING :${status.activePort}` : 'DEFAULT OFF'}
      </span>
    </div>
  </div>

  <!-- Banner Keamanan Loopback -->
  <div class="settings-banner guard-callout">
    <ShieldCheck size={16} class="guard-icon" />
    <div class="guard-text">
      <strong>{$t('mcp.readOnlyGuard')}</strong>
      <span>
        {$tr(
          'Header Origin browser ditolak (HTTP 403), bind eksklusif 127.0.0.1, lan butuh Bearer Token lokal.',
          'Header Origin browser ditolak (HTTP 403), bind eksklusif 127.0.0.1, dan wajib Bearer Token lokal.',
          'Browser Origin headers are rejected (HTTP 403), bound exclusively to 127.0.0.1, and guarded by a local Bearer Token.'
        )}
      </span>
    </div>
  </div>

  {#if !isTauri}
    <div class="settings-banner is-error">
      <span>
        {$tr(
          'Local MCP Bridge mung mlaku nang aplikasi desktop native Tauri.',
          'Local MCP Bridge hanya tersedia pada aplikasi desktop native Tauri.',
          'Local MCP Bridge is only available in the native Tauri desktop app.'
        )}
      </span>
    </div>
  {:else}
    <!-- Kontrol Server & Keamanan Akses -->
    <SettingsSection
      title={$tr('Kontrol Server & Keamanan', 'Kontrol Server & Keamanan', 'Server & Security Controls')}
    >
      <SettingRow
        settingId="mcp.server-enable"
        label={$t('mcp.enableLabel')}
        description={$t('mcp.enableDesc')}
      >
        <ToggleSwitch
          checked={Boolean(status?.enabled)}
          disabled={isBusy}
          ariaLabel="Toggle Local MCP Bridge"
          onchange={(next) => void handleToggle(next)}
        />
      </SettingRow>

      <SettingRow
        settingId="mcp.allow-mutations"
        label={$t('mcp.allowMutationsLabel')}
        description={$t('mcp.allowMutationsDesc')}
      >
        <ToggleSwitch
          checked={Boolean(status?.allowMutations)}
          disabled={isBusy || !status?.enabled}
          ariaLabel="Toggle MCP Mutation Gate"
          onchange={(next) => void handleToggleMutations(next)}
        />
        {#snippet footer()}
          {#if status?.allowMutations}
            <div class="mutation-warn-note">{$t('mcp.mutationsWarning')}</div>
          {/if}
        {/snippet}
      </SettingRow>

      <SettingRow
        settingId="mcp.loopback-port"
        stacked={true}
        label={$t('mcp.portLabel')}
        description={$tr(
          'Nomor port loopback lokal (1024-65535) kanggo sambungan Streamable HTTP.',
          'Nomor port loopback lokal (1024-65535) untuk koneksi Streamable HTTP.',
          'Local loopback port (1024-65535) for Streamable HTTP client connections.'
        )}
      >
        <div class="inline-group full-width">
          <input
            id="mcp-port-input"
            type="number"
            min="1024"
            max="65535"
            class="settings-input mono-nums port-input"
            bind:value={portInput}
            disabled={isBusy}
          />
          <button
            type="button"
            class="settings-btn"
            disabled={isBusy}
            onclick={() => void handleApplyPort()}
          >
            {$t('mcp.applyPort')}
          </button>
        </div>
        {#snippet footer()}
          {#if status?.endpointUrl}
            <div class="endpoint-meta mono-nums">
              <span>Endpoint: <strong>{status.endpointUrl}</strong></span>
              <span>Runtime: <code>{status.runtimeFilePath}</code></span>
            </div>
          {/if}
        {/snippet}
      </SettingRow>

      <SettingRow
        settingId="mcp.bearer-token"
        stacked={true}
        label={$t('mcp.tokenLabel')}
        description={$tr(
          'Token autentikasi 256-bit lokal. Ganti ulang yen perlu nyabut akses klien lawas.',
          'Token autentikasi 256-bit lokal. Buat ulang untuk mencabut akses klien lama.',
          'Local 256-bit authentication token. Regenerate to revoke previous client configs.'
        )}
      >
        <div class="inline-group full-width">
          <input
            type="text"
            readonly
            class="settings-input mono-nums token-input"
            value={showToken ? status?.token || '' : maskedToken}
          />
          <button
            type="button"
            class="settings-btn icon-only-btn"
            title={showToken ? 'Sembunyikan' : 'Tampilkan'}
            onclick={() => (showToken = !showToken)}
          >
            {#if showToken}<EyeOff size={14} />{:else}<Eye size={14} />{/if}
          </button>
          <button
            type="button"
            class="settings-btn icon-only-btn"
            title="Salin Token"
            onclick={() => status?.token && void copyText('token', status.token)}
          >
            {#if copiedKind === 'token'}<Check size={14} />{:else}<Copy size={14} />{/if}
          </button>
          <button
            type="button"
            class="settings-btn"
            disabled={isBusy}
            onclick={() => void handleRegenerateToken()}
          >
            <RefreshCw size={12} />
            <span>{$t('mcp.regenerateToken')}</span>
          </button>
        </div>
      </SettingRow>
    </SettingsSection>

    <!-- Snippet Konfigurasi Klien AI, Self-Test & Log Aktivitas -->
    <SettingsSection
      settingId="mcp.client-snippets"
      title={$tr('Snippet Konfigurasi Klien AI', 'Snippet Konfigurasi Klien AI', 'AI Client Configuration Snippets')}
      subtitle={$tr(
        'Salin config Claude Desktop utawa HTTP, jalanake self-test, lan pantau log panggilan.',
        'Salin config Claude Desktop atau HTTP, jalankan self-test, dan pantau log panggilan.',
        'Copy Claude Desktop or HTTP snippets, run self-tests, and monitor recent call logs.'
      )}
    >
      <div class="snippet-card">
        <div class="snippet-header">
          <div class="snippet-title">
            <Terminal size={14} />
            <span>Claude Desktop (stdio) &amp; HTTP</span>
          </div>
          <div class="snippet-actions">
            <button
              type="button"
              class="settings-btn"
              disabled={isBusy || !status?.running}
              onclick={() => void handleSelfTest()}
            >
              <Activity size={13} />
              <span>{$t('mcp.selfTest')}</span>
            </button>
            <button
              type="button"
              class="settings-btn btn-accent"
              onclick={() => void copyText('claude', claudeConfigSnippet)}
            >
              {#if copiedKind === 'claude'}<Check size={13} />{:else}<Copy size={13} />{/if}
              <span>{$t('mcp.copyClaudeConfig')}</span>
            </button>
            <button
              type="button"
              class="settings-btn"
              onclick={() => void copyText('http', httpConfigSnippet)}
            >
              {#if copiedKind === 'http'}<Check size={13} />{:else}<Copy size={13} />{/if}
              <span>{$t('mcp.copyHttpConfig')}</span>
            </button>
          </div>
        </div>
        <pre class="settings-code-block mono-nums">{claudeConfigSnippet}</pre>
      </div>

      <div class="snippet-card">
        <div class="snippet-header">
          <button
            type="button"
            class="activity-toggle"
            onclick={() => {
              showActivity = !showActivity;
              if (showActivity) void refreshStatus();
            }}
          >
            <Activity size={14} />
            <span>{$t('mcp.recentActivity')} ({activityLog.length})</span>
          </button>
          <button
            type="button"
            class="settings-btn settings-btn-ghost icon-only-btn"
            title="Refresh"
            onclick={() => void refreshStatus()}
          >
            <RefreshCw size={12} />
          </button>
        </div>
        {#if showActivity}
          {#if activityLog.length === 0}
            <div class="activity-empty">
              {$tr('Durung ono aktivitas MCP nang sesi iki.', 'Belum ada panggilan MCP pada sesi ini.', 'No MCP calls recorded in this session yet.')}
            </div>
          {:else}
            <div class="activity-list mono-nums">
              {#each activityLog as item}
                <div class="activity-row">
                  <span class="act-status {item.ok ? 'ok' : 'err'}">{item.ok ? 'OK' : 'ERR'}</span>
                  <span class="act-method">{item.method}{item.name ? ` · ${item.name}` : ''}</span>
                  <span class="act-dur">{item.durationMs}ms</span>
                </div>
              {/each}
            </div>
          {/if}
        {/if}
      </div>
    </SettingsSection>

    {#if feedback || status?.lastError}
      <div class="settings-banner {feedback?.ok === false || status?.lastError ? 'is-error' : 'is-info success-tone'}">
        <span>{feedback?.text || status?.lastError}</span>
      </div>
    {/if}
  {/if}
</div>

<style>
  .mcp-tab-pane {
    gap: 14px;
    padding-bottom: 12px;
  }

  .hero-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 12px;
    padding: 12px 14px;
    border-radius: var(--radius-md, 6px);
    background-color: var(--bg-panel, #171717);
  }

  .hero-left {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }

  .hero-icon {
    width: 34px;
    height: 34px;
    border-radius: var(--radius-md, 6px);
    display: flex;
    align-items: center;
    justify-content: center;
    background-color: color-mix(in srgb, var(--brand-cyan, #38bdf8) 16%, var(--bg-container, #141414));
    color: var(--brand-cyan, #38bdf8);
    flex-shrink: 0;
  }

  .hero-title {
    margin: 0;
    font-size: 13px;
    font-weight: 700;
    color: var(--text-main, #f7f7f7);
  }

  .hero-sub {
    margin: 2px 0 0;
    font-size: var(--font-size-base, 11px);
    color: var(--text-muted, #a3a3a3);
  }

  .hero-badges {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }

  .guard-callout {
    background-color: color-mix(in srgb, var(--bull-color, #22c55e) 8%, var(--bg-panel, #171717));
    box-shadow: inset 2.5px 0 0 var(--bull-color, #22c55e);
  }

  .mcp-tab-pane :global(.guard-icon) {
    color: var(--bull-color, #22c55e);
    flex-shrink: 0;
    margin-top: 2px;
  }

  .guard-text {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .guard-text span {
    color: var(--text-muted, #a3a3a3);
  }

  .mutation-warn-note {
    font-size: 10.5px;
    font-weight: 600;
    color: var(--brand-primary, #ff69b4);
  }

  .inline-group {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .full-width {
    width: 100%;
  }

  .port-input {
    width: 130px;
  }

  .token-input {
    flex: 1;
    min-width: 160px;
  }

  .icon-only-btn {
    padding: 6px 8px;
  }

  .btn-accent {
    background-color: color-mix(in srgb, var(--brand-cyan, #38bdf8) 16%, var(--bg-container, #141414));
    color: var(--brand-cyan, #38bdf8);
  }

  .btn-accent:hover:not(:disabled) {
    background-color: color-mix(in srgb, var(--brand-cyan, #38bdf8) 25%, var(--bg-container, #141414));
  }

  .endpoint-meta {
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding: 8px 10px;
    border-radius: var(--radius-sm, 5px);
    background-color: var(--bg-container, #141414);
    font-size: 10.5px;
    color: var(--text-muted, #a3a3a3);
    word-break: break-all;
  }

  .snippet-card {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px 14px;
    border-radius: var(--radius-md, 6px);
    background-color: var(--bg-panel, #171717);
  }

  .snippet-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px;
  }

  .snippet-title {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 11.5px;
    font-weight: 700;
    color: var(--text-main, #f7f7f7);
  }

  .snippet-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .success-tone {
    background-color: color-mix(in srgb, var(--bull-color, #22c55e) 12%, var(--bg-panel, #171717));
    box-shadow: inset 2.5px 0 0 var(--bull-color, #22c55e);
  }

  .activity-toggle {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    background: transparent;
    border: none;
    padding: 0;
    color: var(--text-main, #f7f7f7);
    font-size: 11.5px;
    font-weight: 700;
    cursor: pointer;
  }

  .activity-empty {
    font-size: var(--font-size-base, 11px);
    color: var(--text-muted, #a3a3a3);
  }

  .activity-list {
    display: flex;
    flex-direction: column;
    gap: 4px;
    max-height: 180px;
    overflow-y: auto;
  }

  .activity-row {
    display: grid;
    grid-template-columns: 36px 1fr auto;
    align-items: center;
    gap: 8px;
    padding: 6px 9px;
    border-radius: var(--radius-sm, 5px);
    background-color: var(--bg-container, #141414);
    font-size: 10.5px;
  }

  .act-status {
    font-weight: 700;
  }

  .act-status.ok {
    color: var(--bull-color, #22c55e);
  }

  .act-status.err {
    color: var(--bear-color, #f85149);
  }

  .act-method {
    color: var(--text-main, #f7f7f7);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .act-dur {
    color: var(--text-muted, #a3a3a3);
  }
</style>
