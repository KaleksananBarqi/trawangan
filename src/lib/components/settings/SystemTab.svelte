<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { Check, Copy, Database, Download, Link2, Wifi } from "@lucide/svelte";
  import {
    telemetryService,
    type TelemetryData,
  } from "../../services/telemetryService";
  import { tr, trInstant } from "../../i18n";
  import { SettingsSection, SettingRow } from "./primitives";
  import "./primitives/settings-shared.css";
  import userscriptSource from "../../../../scripts/trawangan-tradingview-bridge.user.js?raw";

  interface BridgeStatus {
    active: boolean;
    port: number;
    addr: string;
    error?: string | null;
  }

  let telemetry = $state<TelemetryData>(telemetryService.getSnapshot());
  let unsubTelemetry: (() => void) | null = null;
  let bridgeStatus = $state<BridgeStatus>({
    active: false,
    port: 47831,
    addr: "127.0.0.1:47831",
    error: null,
  });
  let bridgeChecked = $state(false);
  let copySuccess = $state(false);
  let copyTimer: ReturnType<typeof setTimeout> | null = null;

  async function refreshBridgeStatus() {
    try {
      const status = await invoke<BridgeStatus>("get_bridge_status");
      bridgeStatus = status;
    } catch {
      // Fallback probe HTTP untuk mode preview browser di luar Tauri runtime
      try {
        const res = await fetch("http://127.0.0.1:47831/ping", {
          mode: "cors",
        });
        bridgeStatus = {
          active: res.ok,
          port: 47831,
          addr: "127.0.0.1:47831",
          error: res.ok ? null : `HTTP ${res.status}`,
        };
      } catch {
        bridgeStatus = {
          active: false,
          port: 47831,
          addr: "127.0.0.1:47831",
          error: trInstant(
            "Listener mati / durung mlaku",
            "Listener tidak aktif",
            "Listener inactive",
          ),
        };
      }
    } finally {
      bridgeChecked = true;
    }
  }

  async function copyUserscript() {
    try {
      await navigator.clipboard.writeText(userscriptSource);
      copySuccess = true;
      if (copyTimer) clearTimeout(copyTimer);
      copyTimer = setTimeout(() => {
        copySuccess = false;
      }, 2000);
    } catch (err) {
      console.error("[SystemTab] Gagal menyalin userscript:", err);
    }
  }

  function downloadUserscript() {
    const blob = new Blob([userscriptSource], {
      type: "text/javascript;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "trawangan-tradingview-bridge.user.js";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  onMount(() => {
    unsubTelemetry = telemetryService.subscribe((data) => {
      telemetry = data;
    });
    void refreshBridgeStatus();
  });

  onDestroy(() => {
    if (unsubTelemetry) {
      unsubTelemetry();
      unsubTelemetry = null;
    }
    if (copyTimer) {
      clearTimeout(copyTimer);
      copyTimer = null;
    }
  });
</script>

<div class="settings-page">
  <!-- Seksi Telemetri Hardware & Engine Native -->
  <SettingsSection
    settingId="system.webgl-telemetry"
    title={$tr(
      "Status Gaspol WebGL 2.0 & Mesin Native",
      "Status Akselerasi WebGL 2.0 & Native Core",
      "WebGL 2.0 Acceleration & Native Core Status",
    )}
    subtitle={$tr(
      "Info jeroan performa hardware disinggahno nang kene ben kanvas chart-mu tetep resik maksimal.",
      "Informasi telemetri perangkat keras dipindahkan ke sini agar area kerja grafik tetap bersih dan maksimal.",
      "Hardware telemetry lives here so your primary charting canvas stays clean and unobstructed.",
    )}
  >
    <div class="telemetry-grid mono-nums">
      <div class="telemetry-card">
        <span class="card-label"
          >{$tr(
            "Kecepatan Render (Target Rendering)",
            "Target Rendering",
            "Target Rendering",
          )}</span
        >
        <span
          class="card-value {telemetry.fps >= 55
            ? 'text-bull'
            : telemetry.fps >= 30
              ? 'text-amber'
              : 'text-bear'}">{telemetry.fps} FPS</span
        >
        <span class="card-sub">Actual Canvas Frame Rate</span>
      </div>

      <div class="telemetry-card">
        <span class="card-label"
          >{$tr(
            "Panganane RAM (RAM Buffer)",
            "Estimasi RAM Buffer",
            "Estimated RAM Buffer",
          )}</span
        >
        <span class="card-value"
          >{telemetry.memoryMb !== null
            ? `${telemetry.memoryMb.toFixed(1)} MB`
            : "--"}</span
        >
        <span class="card-sub"
          >{telemetry.nativeProcessMb
            ? "Windows Working Set"
            : "JS Heap Memory"}</span
        >
      </div>

      <div class="telemetry-card">
        <span class="card-label">Network Latency (Ping)</span>
        <span
          class="card-value {telemetry.isOnline && telemetry.latencyMs !== null
            ? 'text-cyan'
            : 'text-bear'}"
        >
          {telemetry.isOnline && telemetry.latencyMs !== null
            ? `${telemetry.latencyMs} ms`
            : "Offline / Timeout"}
        </span>
        <span class="card-sub">RTT to {telemetry.providerName}</span>
      </div>

      <div class="telemetry-card">
        <span class="card-label">Packet Drop Health</span>
        <span class="card-value {telemetry.packetDrops > 0 ? 'text-amber' : ''}"
          >{telemetry.packetDrops}
          {$tr("Drop / Meleset", "Gagal / Drop", "Dropped")}</span
        >
        <span class="card-sub"
          >{telemetry.packetDrops === 0
            ? "Zero connection loss"
            : "Detected drops"}</span
        >
      </div>
    </div>

    <div class="status-summary">
      <div class="status-item">
        <Database size={14} class="text-bull" />
        <span>SQLite rusqlite: <strong>Local Offline Active</strong></span>
      </div>
      <div class="status-item">
        <Wifi size={14} class="text-cyan" />
        <span>Engine: <strong>Tauri v2 Native Rust Backend</strong></span>
      </div>
    </div>
  </SettingsSection>

  <!-- Seksi TradingView Browser Bridge -->
  <SettingsSection
    settingId="system.browser-bridge"
    title={`TradingView Browser Bridge (${bridgeStatus.addr})`}
    subtitle={$tr(
      "Nyambut link chart TradingView teko Firefox/Chrome langsung melbu aplikasi liwat loopback HTTP tanpa pop-up izin ribet.",
      "Menangkap tautan chart TradingView dari Firefox/Chrome secara instan via loopback HTTP tanpa dialog izin browser.",
      "Intercepts TradingView chart links from Firefox/Chrome directly into the desktop app via local HTTP loopback.",
    )}
  >
    {#snippet headerActions()}
      <span
        class="settings-status-pill mono-nums {bridgeStatus.active
          ? 'is-active'
          : bridgeChecked
            ? 'is-error'
            : 'is-info'}"
      >
        {bridgeStatus.active ? "ACTIVE" : bridgeChecked ? "OFFLINE" : "CHECKING"}
      </span>
    {/snippet}

    <SettingRow
      settingId="system.userscript"
      stacked={true}
      label={$tr(
        "Userscript Browser (Tampermonkey / Violentmonkey)",
        "Userscript Browser (Tampermonkey / Violentmonkey)",
        "Browser Userscript (Tampermonkey / Violentmonkey)",
      )}
      description={$tr(
        "Pasang Userscript iki nang Tampermonkey utawa Violentmonkey. Tambahno ?notrawangan=1 nang URL nek pingin tetep mbukak nang browser.",
        "Pasang Userscript di Tampermonkey atau Violentmonkey. Tambahkan ?notrawangan=1 pada URL untuk tetap membuka di browser.",
        "Install the Userscript in Tampermonkey or Violentmonkey. Append ?notrawangan=1 to any URL to keep opening it in your browser.",
      )}
    >
      <div class="bridge-meta">
        <Link2 size={14} class="text-cyan" />
        <span class="bridge-hint">
          {$tr(
            "Parameter pengecualian URL:",
            "Parameter pengecualian URL:",
            "URL bypass parameter:",
          )}
          <code>?notrawangan=1</code>
        </span>
      </div>

      {#snippet footer()}
        {#if bridgeStatus.error && !bridgeStatus.active && bridgeChecked}
          <div class="settings-banner is-error mono-nums">
            <span>{bridgeStatus.error}</span>
          </div>
        {/if}

        <div class="bridge-actions">
          <button
            type="button"
            class="settings-btn settings-btn-primary"
            onclick={copyUserscript}
          >
            {#if copySuccess}
              <Check size={13} />
              <span
                >{$tr(
                  "Userscript Wis Kesalin!",
                  "Userscript Tersalin",
                  "Userscript Copied",
                )}</span
              >
            {:else}
              <Copy size={13} />
              <span
                >{$tr(
                  "Salin Userscript (Tampermonkey / Violentmonkey)",
                  "Salin Userscript (Tampermonkey / Violentmonkey)",
                  "Copy Userscript (Tampermonkey / Violentmonkey)",
                )}</span
              >
            {/if}
          </button>

          <button
            type="button"
            class="settings-btn"
            onclick={downloadUserscript}
          >
            <Download size={13} />
            <span
              >{$tr(
                "Simpen File .user.js",
                "Simpan File .user.js",
                "Download .user.js File",
              )}</span
            >
          </button>
        </div>
      {/snippet}
    </SettingRow>
  </SettingsSection>
</div>

<style>
  .telemetry-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }

  .telemetry-card {
    background-color: var(--bg-panel, #171717);
    border: none;
    border-radius: var(--radius-md, 6px);
    padding: 12px 14px;
    display: flex;
    flex-direction: column;
    gap: 4px;
    transition: background-color 0.14s ease;
  }

  .telemetry-card:hover {
    background-color: var(--bg-elevated, #1e1e1e);
  }

  .card-label {
    font-size: var(--font-size-base, 11px);
    color: var(--text-muted, #a3a3a3);
  }

  .card-value {
    font-size: 18px;
    font-weight: 700;
    color: var(--text-main, #f7f7f7);
    line-height: 1.2;
  }

  .card-sub {
    font-size: var(--font-size-sm, 10px);
    color: var(--text-dim, #808080);
  }

  .text-bull {
    color: var(--bull-color, #3fb950);
  }

  .text-bear {
    color: var(--bear-color, #f85149);
  }

  .text-amber {
    color: var(--status-warn, #f59e0b);
  }

  .text-cyan {
    color: var(--brand-cyan, #38bdf8);
  }

  .status-summary {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 16px;
    padding: 10px 14px;
    margin-top: 4px;
    background-color: var(--bg-panel, #171717);
    border: none;
    border-radius: var(--radius-md, 6px);
    font-size: var(--font-size-base, 11px);
    color: var(--text-main, #f7f7f7);
  }

  .status-item {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .bridge-meta {
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: var(--font-size-base, 11px);
    color: var(--text-muted, #a3a3a3);
  }

  .bridge-hint code {
    color: var(--brand-cyan, #38bdf8);
    background-color: var(--bg-container, #141414);
    padding: 2px 6px;
    border-radius: var(--radius-xs, 4px);
    font-family: var(--font-code, monospace);
    font-size: var(--font-size-sm, 10px);
  }

  .bridge-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 2px;
  }

  @media (max-width: 640px) {
    .telemetry-grid {
      grid-template-columns: 1fr;
    }
  }
</style>
