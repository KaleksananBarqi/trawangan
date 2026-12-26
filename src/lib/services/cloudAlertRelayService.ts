// Layanan sinkronisasi opsional ke Cloudflare Worker self-hosted (trawangan-alert-relay)
// untuk menjaga Price Alert horizontal tetap aktif 24/7 saat laptop mati.
import type { PriceAlert } from '../types/market';
import { universalFetch, type UniversalFetchOptions, type UniversalResponse } from './httpClient';

export type CloudRelayFetchFn = (
  url: string,
  options?: UniversalFetchOptions
) => Promise<UniversalResponse>;

export interface CloudRelayConfig {
  cloudRelayEnabled?: boolean;
  cloudRelayWorkerUrl?: string;
  cloudRelaySecret?: string;
}

export interface RelayTriggeredStatus {
  id: string;
  symbol?: string;
  triggered: boolean;
  triggeredAt?: number;
  triggeredPrice?: number;
}

export interface CloudRelaySyncResult {
  ok: boolean;
  syncedCount?: number;
  lastSyncAt?: number;
  error?: string;
}

export interface CloudRelayTestResult {
  ok: boolean;
  version?: string;
  activeCount?: number;
  lastCronAt?: number | null;
  testSent?: boolean;
  error?: string;
}

export interface CloudRelayPullResult {
  ok: boolean;
  updatedCount: number;
  triggered: RelayTriggeredStatus[];
  serverNow?: number;
  error?: string;
}

export interface CloudRelayStatusSnapshot {
  state: 'idle' | 'syncing' | 'synced' | 'error';
  lastSyncAt: number | null;
  syncedCount: number;
  lastError: string | null;
}

const DEFAULT_DEBOUNCE_MS = 1500;

let syncTimer: ReturnType<typeof setTimeout> | null = null;
let pendingResolvers: Array<(res: CloudRelaySyncResult) => void> = [];
let autoSyncHeld = false;
let lastPulledServerAt: number | null = null;
let lastStatus: CloudRelayStatusSnapshot = {
  state: 'idle',
  lastSyncAt: null,
  syncedCount: 0,
  lastError: null,
};
const statusListeners = new Set<(snapshot: CloudRelayStatusSnapshot) => void>();

function emitStatus(next: Partial<CloudRelayStatusSnapshot>): void {
  lastStatus = { ...lastStatus, ...next };
  for (const listener of statusListeners) {
    try {
      listener(lastStatus);
    } catch {
      // Abaikan error listener UI agar sinkronisasi tetap stabil
    }
  }
}

export function getCloudRelayStatusSnapshot(): CloudRelayStatusSnapshot {
  return { ...lastStatus };
}

export function subscribeCloudRelayStatus(
  listener: (snapshot: CloudRelayStatusSnapshot) => void
): () => void {
  statusListeners.add(listener);
  listener(lastStatus);
  return () => statusListeners.delete(listener);
}

export function extractCloudRelayConfig(settings: CloudRelayConfig): CloudRelayConfig {
  return {
    cloudRelayEnabled: Boolean(settings.cloudRelayEnabled),
    cloudRelayWorkerUrl: (settings.cloudRelayWorkerUrl || '').trim(),
    cloudRelaySecret: (settings.cloudRelaySecret || '').trim(),
  };
}

/**
 * Normalisasi base URL Worker (wajib HTTPS, atau HTTP localhost/127.0.0.1 untuk dev lokal).
 */
export function normalizeWorkerBaseUrl(rawUrl?: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed || /\s/.test(trimmed)) return '';
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    const isLocalHttp =
      parsed.protocol === 'http:' && (host === 'localhost' || host === '127.0.0.1');
    const isValidHttps =
      parsed.protocol === 'https:' && host.includes('.') && !host.startsWith('.') && !host.endsWith('.');
    if (!isLocalHttp && !isValidHttps) return '';
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function isValidCloudRelayConfig(config?: CloudRelayConfig | null): boolean {
  if (!config?.cloudRelayEnabled) return false;
  const baseUrl = normalizeWorkerBaseUrl(config.cloudRelayWorkerUrl);
  const secret = (config.cloudRelaySecret || '').trim();
  return Boolean(baseUrl && secret);
}

/**
 * Saring hanya Price Alert horizontal yang aktif dan belum terpicu.
 * Alert trendline dan Pine Script sengaja dikecualikan karena dievaluasi di desktop.
 */
export function filterHorizontalActiveAlerts(alerts: PriceAlert[]): Array<{
  id: string;
  symbol: string;
  providerId?: string;
  targetPrice: number;
  condition: PriceAlert['condition'];
  frequency: PriceAlert['frequency'];
  label: string;
  active: boolean;
  triggered: boolean;
}> {
  return alerts
    .filter((a) => {
      if (!a || !a.active || a.triggered) return false;
      if (a.alertKind === 'trendline') return false;
      if (a.planRole === 'pine_alert') return false;
      if (typeof a.targetPrice !== 'number' || !Number.isFinite(a.targetPrice) || a.targetPrice <= 0) {
        return false;
      }
      return Boolean(a.id && a.symbol);
    })
    .map((a) => ({
      id: a.id,
      symbol: a.symbol,
      ...(a.providerId ? { providerId: a.providerId } : {}),
      targetPrice: a.targetPrice,
      condition: a.condition,
      frequency: a.frequency,
      label: a.label || '',
      active: a.active,
      triggered: a.triggered,
    }));
}

function buildAuthHeaders(secret: string, includeJson = false): Record<string, string> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${secret.trim()}`,
  };
  if (includeJson) {
    headers['Content-Type'] = 'application/json';
  }
  return headers;
}

/**
 * Membatalkan timer debounce sinkronisasi yang tertunda (dipakai saat cleanup/test).
 */
export function cancelPendingCloudRelaySync(): void {
  if (syncTimer !== null) {
    clearTimeout(syncTimer);
    syncTimer = null;
  }
  pendingResolvers = [];
}

/**
 * Menahan atau melepas auto-sync `PUT /alerts` selama pull startup berlangsung.
 */
export function setCloudRelayAutoSyncHeld(held: boolean): void {
  autoSyncHeld = held;
}

export function isCloudRelayAutoSyncHeld(): boolean {
  return autoSyncHeld;
}

/**
 * Mengatur ulang state koordinasi sync (dipakai saat cleanup/unit test).
 */
export function resetCloudRelaySyncState(): void {
  cancelPendingCloudRelaySync();
  autoSyncHeld = false;
  lastPulledServerAt = null;
}

/**
 * Mengirim daftar alert horizontal aktif ke `PUT /alerts` pada Cloudflare Worker dengan debounce 1500ms.
 */
export function syncHorizontalAlertsToRelay(
  alerts: PriceAlert[],
  config: CloudRelayConfig,
  options?: {
    debounceMs?: number;
    fetchImpl?: CloudRelayFetchFn;
    syncedAt?: number | null;
    ackTriggeredIds?: string[];
  }
): Promise<CloudRelaySyncResult> {
  const baseUrl = normalizeWorkerBaseUrl(config.cloudRelayWorkerUrl);
  const secret = (config.cloudRelaySecret || '').trim();
  if (!config.cloudRelayEnabled || !baseUrl || !secret) {
    return Promise.resolve({ ok: false, error: 'Cloud Relay belum aktif atau konfigurasi belum lengkap.' });
  }

  const fetchImpl = options?.fetchImpl ?? universalFetch;
  const debounceMs = options?.debounceMs ?? DEFAULT_DEBOUNCE_MS;
  const payloadAlerts = filterHorizontalActiveAlerts(alerts);
  const effectiveSyncedAt =
    options?.syncedAt !== undefined ? options.syncedAt : lastPulledServerAt;
  const ackTriggeredIds = Array.isArray(options?.ackTriggeredIds)
    ? options.ackTriggeredIds.filter((id) => typeof id === 'string' && id.trim().length > 0)
    : [];

  return new Promise<CloudRelaySyncResult>((resolve) => {
    pendingResolvers.push(resolve);
    if (syncTimer !== null) {
      clearTimeout(syncTimer);
    }

    syncTimer = setTimeout(async () => {
      const resolvers = pendingResolvers;
      pendingResolvers = [];
      syncTimer = null;

      emitStatus({ state: 'syncing', lastError: null });
      let result: CloudRelaySyncResult;

      try {
        const bodyPayload: Record<string, unknown> = { alerts: payloadAlerts };
        if (typeof effectiveSyncedAt === 'number' && Number.isFinite(effectiveSyncedAt)) {
          bodyPayload.syncedAt = effectiveSyncedAt;
        }
        if (ackTriggeredIds.length > 0) {
          bodyPayload.ackTriggeredIds = ackTriggeredIds;
        }

        const res = await fetchImpl(`${baseUrl}/alerts`, {
          method: 'PUT',
          headers: buildAuthHeaders(secret, true),
          body: JSON.stringify(bodyPayload),
          timeoutMs: 10000,
        });

        const rawText = await res.text().catch(() => '');
        if (!res.ok) {
          result = {
            ok: false,
            error: `Worker HTTP ${res.status}${rawText ? `: ${rawText.slice(0, 180)}` : ''}`,
          };
          emitStatus({ state: 'error', lastError: result.error || 'Sync gagal' });
        } else {
          let parsed: any = {};
          try {
            parsed = rawText ? JSON.parse(rawText) : {};
          } catch {
            parsed = {};
          }
          const syncedCount = typeof parsed.syncedCount === 'number' ? parsed.syncedCount : payloadAlerts.length;
          const lastSyncAt = typeof parsed.lastSyncAt === 'number' ? parsed.lastSyncAt : Date.now();
          result = { ok: true, syncedCount, lastSyncAt };
          emitStatus({ state: 'synced', syncedCount, lastSyncAt, lastError: null });
        }
      } catch (err: any) {
        result = { ok: false, error: err?.message || String(err) };
        emitStatus({ state: 'error', lastError: result.error || 'Sync gagal' });
      }

      for (const fn of resolvers) {
        fn(result);
      }
    }, Math.max(0, debounceMs));
  });
}

/**
 * Uji koneksi Worker (`GET /health`) dan opsional kirim notifikasi uji coba (`POST /test`).
 */
export async function testCloudRelayConnection(
  config: CloudRelayConfig,
  options?: { sendTestNotification?: boolean; fetchImpl?: CloudRelayFetchFn }
): Promise<CloudRelayTestResult> {
  const baseUrl = normalizeWorkerBaseUrl(config.cloudRelayWorkerUrl);
  const secret = (config.cloudRelaySecret || '').trim();
  if (!baseUrl || !secret) {
    return {
      ok: false,
      error: 'Worker URL (HTTPS) dan Shared Secret wajib diisi.',
    };
  }

  const fetchImpl = options?.fetchImpl ?? universalFetch;
  try {
    const healthRes = await fetchImpl(`${baseUrl}/health`, {
      method: 'GET',
      headers: buildAuthHeaders(secret),
      timeoutMs: 10000,
    });
    const healthText = await healthRes.text().catch(() => '');
    if (!healthRes.ok) {
      return {
        ok: false,
        error: `Health check gagal (HTTP ${healthRes.status})${healthText ? `: ${healthText.slice(0, 160)}` : ''}`,
      };
    }

    let healthJson: any = {};
    try {
      healthJson = healthText ? JSON.parse(healthText) : {};
    } catch {
      healthJson = {};
    }

    const clearStaleErrorStatus = () => {
      if (lastStatus.state === 'error') {
        emitStatus({ state: 'idle', lastError: null });
      }
    };

    if (!options?.sendTestNotification) {
      clearStaleErrorStatus();
      return {
        ok: true,
        version: healthJson.version,
        activeCount: typeof healthJson.activeCount === 'number' ? healthJson.activeCount : 0,
        lastCronAt: healthJson.lastCronAt ?? null,
        testSent: false,
      };
    }

    const testRes = await fetchImpl(`${baseUrl}/test`, {
      method: 'POST',
      headers: buildAuthHeaders(secret, true),
      body: JSON.stringify({ source: 'trawangan-settings' }),
      timeoutMs: 10000,
    });
    const testText = await testRes.text().catch(() => '');
    if (!testRes.ok) {
      return {
        ok: false,
        version: healthJson.version,
        activeCount: typeof healthJson.activeCount === 'number' ? healthJson.activeCount : 0,
        lastCronAt: healthJson.lastCronAt ?? null,
        testSent: false,
        error: `Koneksi OK, tapi tes kirim gagal (HTTP ${testRes.status})${testText ? `: ${testText.slice(0, 160)}` : ''}`,
      };
    }

    clearStaleErrorStatus();
    return {
      ok: true,
      version: healthJson.version,
      activeCount: typeof healthJson.activeCount === 'number' ? healthJson.activeCount : 0,
      lastCronAt: healthJson.lastCronAt ?? null,
      testSent: true,
    };
  } catch (err: any) {
    return {
      ok: false,
      error: err?.message || String(err),
    };
  }
}

/**
 * Menarik status alert yang sudah terpicu di Cloud Relay saat laptop mati dan menerapkannya ke lokal.
 */
export async function pullTriggeredStatusFromRelay(
  config: CloudRelayConfig,
  applyStatuses?: (statuses: RelayTriggeredStatus[]) => Promise<number> | number,
  fetchImpl: CloudRelayFetchFn = universalFetch
): Promise<CloudRelayPullResult> {
  if (!isValidCloudRelayConfig(config)) {
    return { ok: false, updatedCount: 0, triggered: [], error: 'Cloud Relay belum aktif.' };
  }

  const baseUrl = normalizeWorkerBaseUrl(config.cloudRelayWorkerUrl);
  const secret = (config.cloudRelaySecret || '').trim();

  try {
    const res = await fetchImpl(`${baseUrl}/status`, {
      method: 'GET',
      headers: buildAuthHeaders(secret),
      timeoutMs: 10000,
    });
    const rawText = await res.text().catch(() => '');
    if (!res.ok) {
      return {
        ok: false,
        updatedCount: 0,
        triggered: [],
        error: `Status HTTP ${res.status}${rawText ? `: ${rawText.slice(0, 160)}` : ''}`,
      };
    }

    const parsed = rawText ? JSON.parse(rawText) : {};
    const triggered: RelayTriggeredStatus[] = Array.isArray(parsed?.triggered)
      ? parsed.triggered.filter((item: any) => item && typeof item.id === 'string' && item.triggered)
      : [];
    const serverNow =
      typeof parsed?.serverNow === 'number' && Number.isFinite(parsed.serverNow)
        ? parsed.serverNow
        : undefined;
    if (serverNow !== undefined) {
      lastPulledServerAt = serverNow;
    }

    const updatedCount = applyStatuses && triggered.length > 0 ? await applyStatuses(triggered) : 0;
    return { ok: true, updatedCount, triggered, ...(serverNow !== undefined ? { serverNow } : {}) };
  } catch (err: any) {
    return {
      ok: false,
      updatedCount: 0,
      triggered: [],
      error: err?.message || String(err),
    };
  }
}

/**
 * Menjalankan pull status triggered saat startup sambil menahan auto-sync `PUT /alerts`.
 * Tahanan selalu dilepas pada blok `finally` baik sukses maupun gagal agar tidak deadlock.
 */
export async function runStartupPullBeforeAutoSync(
  config: CloudRelayConfig,
  applyStatuses?: (statuses: RelayTriggeredStatus[]) => Promise<number> | number,
  fetchImpl: CloudRelayFetchFn = universalFetch
): Promise<CloudRelayPullResult> {
  if (!isValidCloudRelayConfig(config)) {
    setCloudRelayAutoSyncHeld(false);
    return { ok: false, updatedCount: 0, triggered: [], error: 'Cloud Relay belum aktif.' };
  }
  setCloudRelayAutoSyncHeld(true);
  try {
    return await pullTriggeredStatusFromRelay(config, applyStatuses, fetchImpl);
  } finally {
    setCloudRelayAutoSyncHeld(false);
  }
}
