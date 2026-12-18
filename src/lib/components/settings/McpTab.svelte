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

<div class="mcp-tab-pane">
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
        <span class="sub-pill mono-nums">
          {$t('mcp.subscribersLabel')}: {status.activeSubscribers}/{status.maxSubscribers}
        </span>
      {/if}
      <span class="status-pill mono-nums {status?.running ? 'on' : 'off'}">
        {status?.running ? `RUNNING :${status.activePort}` : 'DEFAULT OFF'}
      </span>
    </div>
  </div>

  <div class="guard-callout">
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
    <div class="feedback-banner err">
      {$tr(
        'Local MCP Bridge mung mlaku nang aplikasi desktop native Tauri.',
        'Local MCP Bridge hanya tersedia pada aplikasi desktop native Tauri.',
        'Local MCP Bridge is only available in the native Tauri desktop app.'
      )}
    </div>
  {:else}
    <div class="master-switch-card">
      <div class="switch-info">
        <span class="switch-title">{$t('mcp.enableLabel')}</span>
        <span class="switch-desc">{$t('mcp.enableDesc')}</span>
      </div>
      <ToggleSwitch
        checked={Boolean(status?.enabled)}
        disabled={isBusy}
        ariaLabel="Toggle Local MCP Bridge"
        onchange={(next) => void handleToggle(next)}
      />
    </div>

    <div class="master-switch-card mutation-gate-card {status?.allowMutations ? 'active' : ''}">
      <div class="switch-info">
        <span class="switch-title">{$t('mcp.allowMutationsLabel')}</span>
        <span class="switch-desc">{$t('mcp.allowMutationsDesc')}</span>
        {#if status?.allowMutations}
          <span class="mutation-warn-note">{$t('mcp.mutationsWarning')}</span>
        {/if}
      </div>
      <ToggleSwitch
        checked={Boolean(status?.allowMutations)}
        disabled={isBusy || !status?.enabled}
        ariaLabel="Toggle MCP Mutation Gate"
        onchange={(next) => void handleToggleMutations(next)}
      />
    </div>

    <div class="config-card">
      <div class="field-row">
        <div class="field">
          <label for="mcp-port-input">{$t('mcp.portLabel')}</label>
          <div class="inline-group">
            <input
              id="mcp-port-input"
              type="number"
              min="1024"
              max="65535"
              class="input-ctrl mono-nums"
              bind:value={portInput}
              disabled={isBusy}
            />
            <button
              type="button"
              class="btn-secondary"
              disabled={isBusy}
              onclick={() => void handleApplyPort()}
            >
              {$t('mcp.applyPort')}
            </button>
          </div>
        </div>

        <div class="field">
          <span class="field-label">{$t('mcp.tokenLabel')}</span>
          <div class="inline-group">
            <input
              type="text"
              readonly
              class="input-ctrl mono-nums"
              value={showToken ? status?.token || '' : maskedToken}
            />
            <button
              type="button"
              class="icon-btn"
              title={showToken ? 'Sembunyikan' : 'Tampilkan'}
              onclick={() => (showToken = !showToken)}
            >
              {#if showToken}<EyeOff size={14} />{:else}<Eye size={14} />{/if}
            </button>
            <button
              type="button"
              class="icon-btn"
              title="Salin Token"
              onclick={() => status?.token && void copyText('token', status.token)}
            >
              {#if copiedKind === 'token'}<Check size={14} />{:else}<Copy size={14} />{/if}
            </button>
            <button
              type="button"
              class="btn-secondary"
              disabled={isBusy}
              onclick={() => void handleRegenerateToken()}
            >
              <RefreshCw size={12} />
              <span>{$t('mcp.regenerateToken')}</span>
            </button>
          </div>
        </div>
      </div>

      {#if status?.endpointUrl}
        <div class="endpoint-meta mono-nums">
          <span>Endpoint: <strong>{status.endpointUrl}</strong></span>
          <span>Runtime: <code>{status.runtimeFilePath}</code></span>
        </div>
      {/if}
    </div>

    <div class="snippet-card">
      <div class="snippet-header">
        <div class="snippet-title">
          <Terminal size={14} />
          <span>{$tr('Snippet Konfigurasi Klien AI', 'Snippet Konfigurasi Klien AI', 'AI Client Configuration Snippets')}</span>
        </div>
        <div class="snippet-actions">
          <button
            type="button"
            class="btn-secondary"
            disabled={isBusy || !status?.running}
            onclick={() => void handleSelfTest()}
          >
            <Activity size={13} />
            <span>{$t('mcp.selfTest')}</span>
          </button>
          <button
            type="button"
            class="btn-accent"
            onclick={() => void copyText('claude', claudeConfigSnippet)}
          >
            {#if copiedKind === 'claude'}<Check size={13} />{:else}<Copy size={13} />{/if}
            <span>{$t('mcp.copyClaudeConfig')}</span>
          </button>
          <button
            type="button"
            class="btn-secondary"
            onclick={() => void copyText('http', httpConfigSnippet)}
          >
            {#if copiedKind === 'http'}<Check size={13} />{:else}<Copy size={13} />{/if}
            <span>{$t('mcp.copyHttpConfig')}</span>
          </button>
        </div>
      </div>
      <pre class="code-preview mono-nums">{claudeConfigSnippet}</pre>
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
        <button type="button" class="icon-btn" title="Refresh" onclick={() => void refreshStatus()}>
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

    {#if feedback || status?.lastError}
      <div class="feedback-banner {feedback?.ok === false || status?.lastError ? 'err' : 'ok'}">
        {feedback?.text || status?.lastError}
      </div>
    {/if}
  {/if}
</div>

<style>
  .mcp-tab-pane {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 4px 2px 16px;
  }

  .hero-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 14px;
    border-radius: 8px;
    background: var(--bg-panel);
  }

  .hero-left {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .hero-icon {
    width: 34px;
    height: 34px;
    border-radius: 8px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: color-mix(in srgb, var(--brand-cyan) 16%, transparent);
    color: var(--brand-cyan);
    flex-shrink: 0;
  }

  .hero-title {
    margin: 0;
    font-size: 13px;
    font-weight: 700;
    color: var(--text-main);
  }

  .hero-sub {
    margin: 2px 0 0;
    font-size: 11px;
    color: var(--text-muted);
  }

  .status-pill {
    padding: 4px 9px;
    border-radius: 999px;
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.04em;
    flex-shrink: 0;
  }

  .status-pill.on {
    background: color-mix(in srgb, var(--bull-color) 18%, transparent);
    color: var(--bull-color);
  }

  .status-pill.off {
    background: var(--bg-surface);
    color: var(--text-muted);
  }

  .guard-callout {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 10px 12px;
    border-radius: 8px;
    background: color-mix(in srgb, var(--bull-color) 8%, var(--bg-panel));
    font-size: 11px;
    color: var(--text-main);
  }

  .mcp-tab-pane :global(.guard-icon) {
    color: var(--bull-color);
    flex-shrink: 0;
    margin-top: 2px;
  }

  .guard-text {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .guard-text span {
    color: var(--text-muted);
  }

  .master-switch-card {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 14px;
    border-radius: 8px;
    background: var(--bg-panel);
  }

  .switch-info {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .switch-title {
    font-size: 12px;
    font-weight: 700;
    color: var(--text-main);
  }

  .switch-desc {
    font-size: 11px;
    color: var(--text-muted);
  }

  .mutation-gate-card {
    border: 1px solid transparent;
  }

  .mutation-gate-card.active {
    border-color: color-mix(in srgb, var(--brand-pink) 45%, transparent);
    background: color-mix(in srgb, var(--brand-pink) 7%, var(--bg-panel));
  }

  .mutation-warn-note {
    margin-top: 4px;
    font-size: 10.5px;
    font-weight: 600;
    color: var(--brand-pink);
  }

  .config-card,
  .snippet-card {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px 14px;
    border-radius: 8px;
    background: var(--bg-panel);
  }

  .field-row {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .field label,
  .field-label {
    font-size: 11px;
    font-weight: 600;
    color: var(--text-muted);
  }

  .inline-group {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .input-ctrl {
    flex: 1;
    min-width: 0;
    padding: 7px 10px;
    border-radius: 6px;
    border: 1px solid transparent;
    background: var(--bg-surface);
    color: var(--text-main);
    font-size: 11.5px;
  }

  .icon-btn,
  .btn-secondary,
  .btn-accent {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 7px 10px;
    border-radius: 6px;
    border: none;
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
    flex-shrink: 0;
  }

  .icon-btn,
  .btn-secondary {
    background: var(--bg-elevated);
    color: var(--text-main);
  }

  .btn-accent {
    background: color-mix(in srgb, var(--brand-cyan) 16%, transparent);
    color: var(--brand-cyan);
  }

  .icon-btn:disabled,
  .btn-secondary:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .endpoint-meta {
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding: 8px 10px;
    border-radius: 6px;
    background: var(--bg-surface);
    font-size: 10.5px;
    color: var(--text-muted);
    word-break: break-all;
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
    color: var(--text-main);
  }

  .snippet-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .code-preview {
    margin: 0;
    padding: 10px;
    border-radius: 6px;
    background: var(--bg-surface);
    color: var(--text-muted);
    font-size: 11px;
    overflow-x: auto;
  }

  .feedback-banner {
    padding: 9px 12px;
    border-radius: 6px;
    font-size: 11px;
  }

  .feedback-banner.ok {
    background: color-mix(in srgb, var(--bull-color) 14%, transparent);
    color: var(--bull-color);
  }

  .feedback-banner.err {
    background: color-mix(in srgb, var(--bear-color) 14%, transparent);
    color: var(--bear-color);
  }

  .hero-badges {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }

  .sub-pill {
    padding: 4px 8px;
    border-radius: 999px;
    font-size: 10px;
    font-weight: 600;
    background: var(--bg-surface);
    color: var(--brand-cyan);
  }

  .activity-toggle {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    background: transparent;
    border: none;
    padding: 0;
    color: var(--text-main);
    font-size: 11.5px;
    font-weight: 700;
    cursor: pointer;
  }

  .activity-empty {
    font-size: 11px;
    color: var(--text-muted);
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
    padding: 5px 8px;
    border-radius: 5px;
    background: var(--bg-surface);
    font-size: 10.5px;
  }

  .act-status {
    font-weight: 700;
  }

  .act-status.ok {
    color: var(--bull-color);
  }

  .act-status.err {
    color: var(--bear-color);
  }

  .act-method {
    color: var(--text-main);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .act-dur {
    color: var(--text-muted);
  }
</style>
