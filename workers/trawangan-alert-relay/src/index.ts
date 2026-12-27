// Cloudflare Worker mandiri: trawangan-alert-relay (24/7 Horizontal Price Alert Relay)
// Zero external dependencies — kompatibel Cloudflare Dashboard copy-paste & Wrangler CLI.

export const RELAY_VERSION = '1.1.0';
export const META_HEARTBEAT_INTERVAL_MS = 30 * 60 * 1000;

const KV_KEY_STATE = 'relay:state';
// Key legacy v1.0.0 — tetap dibaca sebagai fallback satu kali saat upgrade agar alert lama tidak hilang.
const KV_KEY_ALERTS = 'relay:alerts';
const KV_KEY_PREV_PRICES = 'relay:prev_prices';
const KV_KEY_TRIGGERED = 'relay:triggered';
const KV_KEY_CHANNELS = 'relay:channels';
const KV_KEY_META = 'relay:meta';

export type RelayAlertCondition =
  | 'crossing'
  | 'crossing_up'
  | 'crossing_down'
  | 'greater_than'
  | 'less_than'
  | 'above'
  | 'below';

export interface RelayAlertItem {
  id: string;
  symbol: string;
  providerId?: string;
  targetPrice: number;
  condition: RelayAlertCondition;
  frequency: 'once' | 'every_time';
  label?: string;
  active: boolean;
  triggered: boolean;
  triggeredAt?: number;
  triggeredPrice?: number;
  alertKind?: string;
  planRole?: string;
}

export interface RelayTriggeredRecord {
  id: string;
  symbol: string;
  providerId?: string;
  triggered: true;
  triggeredAt: number;
  triggeredPrice: number;
  targetPrice: number;
  condition: RelayAlertCondition;
  label?: string;
}

export interface RelayChannelOverrides {
  telegramBotToken?: string;
  telegramChatId?: string;
}

export interface RelayMeta {
  lastCronAt: number | null;
  lastSyncAt: number | null;
  lastError?: string;
}

export interface RelayState {
  alerts: RelayAlertItem[];
  prevPrices: Record<string, number>;
  triggered: RelayTriggeredRecord[];
  channels: RelayChannelOverrides;
  meta: RelayMeta;
}

const lastCronAtMemoryByKV = new WeakMap<KVNamespaceLike, number>();

function getEffectiveLastCronAt(kv: KVNamespaceLike, meta: RelayMeta): number | null {
  const mem = lastCronAtMemoryByKV.get(kv) ?? null;
  if (mem === null) return meta.lastCronAt;
  if (meta.lastCronAt === null) return mem;
  return Math.max(meta.lastCronAt, mem);
}

function isCrossingCondition(condition: RelayAlertCondition): boolean {
  return (
    condition === 'crossing' ||
    condition === 'crossing_up' ||
    condition === 'crossing_down' ||
    condition === 'above' ||
    condition === 'below'
  );
}

export interface KVNamespaceLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface WorkerEnv {
  ALERTS_KV: KVNamespaceLike;
  RELAY_SECRET: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Max-Age': '86400',
};

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...CORS_HEADERS,
    },
  });
}

/**
 * Perbandingan string constant-time untuk mencegah timing attack pada verifikasi Bearer secret.
 */
export function timingSafeEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const aBytes = encoder.encode(a);
  const bBytes = encoder.encode(b);
  const maxLen = Math.max(aBytes.length, bBytes.length);
  let diff = aBytes.length ^ bBytes.length;
  for (let i = 0; i < maxLen; i++) {
    const av = i < aBytes.length ? aBytes[i] : 0;
    const bv = i < bBytes.length ? bBytes[i] : 0;
    diff |= av ^ bv;
  }
  return diff === 0;
}

function isAuthorized(request: Request, env: WorkerEnv): boolean {
  const expected = (env.RELAY_SECRET || '').trim();
  if (!expected) return false;
  const auth = request.headers.get('Authorization') || '';
  if (!auth.startsWith('Bearer ')) return false;
  const token = auth.slice(7).trim();
  if (!token) return false;
  return timingSafeEqual(token, expected);
}

/**
 * Evaluasi kondisi alert — identik dengan logika baseline tick WS1 di alertService.ts.
 * Kondisi crossing/above/below wajib punya minimal satu tick baseline sebelumnya.
 */
export function evaluateRelayCondition(params: {
  condition: RelayAlertCondition;
  prevDiff: number | null;
  currDiff: number;
  hasPrevTick: boolean;
}): boolean {
  const { condition, prevDiff, currDiff, hasPrevTick } = params;
  switch (condition) {
    case 'crossing_up':
    case 'above':
      if (!hasPrevTick || prevDiff === null) return false;
      return prevDiff < 0 && currDiff >= 0;

    case 'crossing_down':
    case 'below':
      if (!hasPrevTick || prevDiff === null) return false;
      return prevDiff > 0 && currDiff <= 0;

    case 'crossing': {
      if (!hasPrevTick || prevDiff === null) return false;
      return (prevDiff < 0 && currDiff >= 0) || (prevDiff > 0 && currDiff <= 0);
    }

    case 'greater_than':
      return currDiff >= 0;

    case 'less_than':
      return currDiff <= 0;

    default:
      return false;
  }
}

const FETCH_TIMEOUT_MS = 8000;
const BITUNIX_CFD_KLINE_URL = 'https://api.bitunix.com/b/cfd-kline/api/protected/v1/agg/realtime';

/**
 * Wrapper fetch dengan AbortController timeout agar Cron Worker tidak menggantung.
 */
async function fetchWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit = {},
  timeoutMs = FETCH_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(`Timeout setelah ${timeoutMs}ms`)), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Escape karakter khusus HTML agar aman dipakai di Telegram `parse_mode: 'HTML'`.
 */
export function escapeHtml(raw: string): string {
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normalizeSymbol(raw: string): string {
  const trimmed = raw.trim().toUpperCase();
  const withoutPrefix = trimmed.includes(':') ? trimmed.split(':').slice(1).join(':') : trimmed;
  return withoutPrefix.replace(/\.P$/, '').replace(/[^A-Z0-9]/g, '');
}

/**
 * Menentukan providerId efektif dengan paritas terhadap `resolveAlertIsolationProvider` di `alertService.ts`.
 * - Jika `providerId` eksplisit diisi, selalu gunakan itu.
 * - Jika simbol memakai prefix `EXCHANGE:SYMBOL`, gunakan prefix tersebut.
 * - Jika simbol berakhiran `.P`, petakan ke `'bitunix'`.
 * - Selain itu, Worker tidak memiliki konteks default provider desktop sehingga memakai `'binance'`
 *   hanya sebagai fallback eksplisit untuk spot kripto umum (simbol non-Binance wajib mengisi `providerId`).
 */
export function resolveProviderId(alert: Pick<RelayAlertItem, 'symbol' | 'providerId'>): string {
  const rawProvider = (alert.providerId || '').trim().toLowerCase();
  if (rawProvider) return rawProvider;
  const sym = (alert.symbol || '').trim();
  const colonIdx = sym.indexOf(':');
  if (colonIdx > 0) {
    const prefix = sym.slice(0, colonIdx).trim().toLowerCase();
    if (prefix) return prefix;
  }
  if (sym.toUpperCase().endsWith('.P')) return 'bitunix';
  return 'binance';
}

/**
 * Saring hanya Price Alert horizontal yang aktif dan valid untuk dievaluasi di Cloud Relay.
 */
export function normalizeRelayAlerts(rawAlerts: unknown): RelayAlertItem[] {
  if (!Array.isArray(rawAlerts)) return [];
  const seen = new Set<string>();
  const out: RelayAlertItem[] = [];

  for (const item of rawAlerts) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<RelayAlertItem>;
    if (!rec.id || typeof rec.id !== 'string') continue;
    if (!rec.symbol || typeof rec.symbol !== 'string') continue;
    if (typeof rec.targetPrice !== 'number' || !Number.isFinite(rec.targetPrice) || rec.targetPrice <= 0) continue;
    if (rec.alertKind === 'trendline' || rec.planRole === 'pine_alert') continue;
    if (!rec.active || rec.triggered) continue;
    if (seen.has(rec.id)) continue;
    seen.add(rec.id);

    out.push({
      id: rec.id,
      symbol: rec.symbol.trim().toUpperCase(),
      providerId: resolveProviderId({ symbol: rec.symbol, providerId: rec.providerId }),
      targetPrice: rec.targetPrice,
      condition: rec.condition || 'crossing',
      frequency: rec.frequency === 'every_time' ? 'every_time' : 'once',
      label: typeof rec.label === 'string' ? rec.label : '',
      active: true,
      triggered: false,
    });
  }
  return out;
}

async function readJsonKV<T>(kv: KVNamespaceLike, key: string, fallback: T): Promise<T> {
  const raw = await kv.get(key);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function writeJsonKV(kv: KVNamespaceLike, key: string, value: unknown): Promise<void> {
  await kv.put(key, JSON.stringify(value));
}

async function readRelayState(kv: KVNamespaceLike): Promise<RelayState> {
  const raw = await kv.get(KV_KEY_STATE);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<RelayState>;
      if (parsed && typeof parsed === 'object') {
        return {
          alerts: Array.isArray(parsed.alerts) ? parsed.alerts : [],
          prevPrices:
            parsed.prevPrices && typeof parsed.prevPrices === 'object' && !Array.isArray(parsed.prevPrices)
              ? parsed.prevPrices
              : {},
          triggered: Array.isArray(parsed.triggered) ? parsed.triggered : [],
          channels:
            parsed.channels && typeof parsed.channels === 'object' && !Array.isArray(parsed.channels)
              ? parsed.channels
              : {},
          meta:
            parsed.meta && typeof parsed.meta === 'object'
              ? {
                  lastCronAt: typeof parsed.meta.lastCronAt === 'number' ? parsed.meta.lastCronAt : null,
                  lastSyncAt: typeof parsed.meta.lastSyncAt === 'number' ? parsed.meta.lastSyncAt : null,
                  ...(typeof parsed.meta.lastError === 'string' ? { lastError: parsed.meta.lastError } : {}),
                }
              : { lastCronAt: null, lastSyncAt: null },
        };
      }
    } catch {
      // Lanjut fallback ke key legacy jika JSON rusak
    }
  }

  const [alerts, prevPrices, triggered, channels, meta] = await Promise.all([
    readJsonKV<RelayAlertItem[]>(kv, KV_KEY_ALERTS, []),
    readJsonKV<Record<string, number>>(kv, KV_KEY_PREV_PRICES, {}),
    readJsonKV<RelayTriggeredRecord[]>(kv, KV_KEY_TRIGGERED, []),
    readJsonKV<RelayChannelOverrides>(kv, KV_KEY_CHANNELS, {}),
    readJsonKV<RelayMeta>(kv, KV_KEY_META, { lastCronAt: null, lastSyncAt: null }),
  ]);
  return { alerts, prevPrices, triggered, channels, meta };
}

async function writeRelayState(kv: KVNamespaceLike, state: RelayState): Promise<void> {
  await writeJsonKV(kv, KV_KEY_STATE, state);
}

function formatPrice(val: number): string {
  if (val >= 1000) return val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (val >= 1) return val.toFixed(4);
  return val.toFixed(6);
}

function resolveChannels(env: WorkerEnv, stored: RelayChannelOverrides): RelayChannelOverrides {
  return {
    telegramBotToken: (env.TELEGRAM_BOT_TOKEN || stored.telegramBotToken || '').trim(),
    telegramChatId: (env.TELEGRAM_CHAT_ID || stored.telegramChatId || '').trim(),
  };
}

async function sendNotifications(
  channels: RelayChannelOverrides,
  params: {
    symbol: string;
    price: number;
    target: number;
    condition: string;
    label?: string;
    timeMs: number;
  },
  fetchImpl: typeof fetch
): Promise<{ telegram?: string }> {
  const results: { telegram?: string } = {};

  if (channels.telegramBotToken && channels.telegramChatId) {
    const timeStr = escapeHtml(new Date(params.timeMs).toISOString().replace('T', ' ').slice(0, 19) + ' UTC');
    const safeSymbol = escapeHtml(params.symbol);
    const safeTarget = escapeHtml(formatPrice(params.target));
    const safePrice = escapeHtml(formatPrice(params.price));
    const safeCondition = escapeHtml(params.condition);
    const safeLabel = params.label ? escapeHtml(params.label) : '';
    const text = [
      `<b>🔔 Price Alert (Cloud 24/7): ${safeSymbol}</b>`,
      `<b>Target:</b> <code>$${safeTarget}</code>`,
      `<b>Harga Terpicu:</b> <code>$${safePrice}</code>`,
      `<b>Kondisi:</b> ${safeCondition}`,
      safeLabel ? `<b>Catatan:</b> ${safeLabel}` : '',
      `<b>Waktu:</b> <code>${timeStr}</code>`,
      `<i>trawangan-alert-relay</i>`,
    ]
      .filter(Boolean)
      .join('\n');

    try {
      const res = await fetchWithTimeout(
        fetchImpl,
        `https://api.telegram.org/bot${channels.telegramBotToken}/sendMessage`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: channels.telegramChatId,
            text,
            parse_mode: 'HTML',
            disable_web_page_preview: true,
          }),
        }
      );
      results.telegram = res.ok ? 'ok' : `http_${res.status}`;
    } catch (err) {
      results.telegram = `error:${String(err)}`;
    }
  }

  return results;
}

async function fetchSinglePrice(
  providerId: string,
  symbol: string,
  fetchImpl: typeof fetch
): Promise<number | null> {
  const clean = normalizeSymbol(symbol);
  if (!clean) return null;

  try {
    // Endpoint khusus TradFi CFD Bitunix (envelope ganda code === '0' && msg === 'SUCCESS').
    // Jangan pernah fallback ke endpoint Spot Crypto untuk simbol Forex/Gold seperti XAUUSD.
    if (providerId === 'bitunix-cfd') {
      const qs = new URLSearchParams({
        end: '0',
        interval: '1min',
        limit: '1',
        symbol: clean,
        price_type: 'bid',
      });
      const res = await fetchWithTimeout(fetchImpl, `${BITUNIX_CFD_KLINE_URL}?${qs.toString()}`);
      if (!res.ok) {
        console.warn(`[trawangan-alert-relay] Skip bitunix-cfd ${clean}: HTTP ${res.status}`);
        return null;
      }
      const json = (await res.json()) as { code?: unknown; msg?: unknown; data?: unknown };
      const code = String(json?.code ?? '');
      const msg = String(json?.msg ?? '').toUpperCase();
      if (code !== '0' || msg !== 'SUCCESS' || !Array.isArray(json?.data) || json.data.length === 0) {
        console.warn(
          `[trawangan-alert-relay] Skip bitunix-cfd ${clean}: envelope tidak valid (code=${code}, msg=${String(json?.msg ?? '')})`
        );
        return null;
      }
      const lastRow = json.data[json.data.length - 1];
      const px = Array.isArray(lastRow) ? Number(lastRow[4]) : NaN;
      if (!Number.isFinite(px) || px <= 0) {
        console.warn(`[trawangan-alert-relay] Skip bitunix-cfd ${clean}: harga close tidak valid.`);
        return null;
      }
      return px;
    }

    if (providerId === 'bitunix') {
      const isPerp = symbol.toUpperCase().endsWith('.P');
      if (isPerp) {
        const res = await fetchWithTimeout(
          fetchImpl,
          `https://fapi.bitunix.com/api/v1/futures/market/tickers?symbols=${encodeURIComponent(clean)}`
        );
        if (res.ok) {
          const json = (await res.json()) as any;
          const row = Array.isArray(json?.data) ? json.data[0] : undefined;
          const px = Number(row?.lastPrice ?? row?.markPrice);
          if (Number.isFinite(px) && px > 0) return px;
        }
      }
      const spotRes = await fetchWithTimeout(
        fetchImpl,
        `https://openapi.bitunix.com/api/spot/v1/market/ticker/price?symbol=${encodeURIComponent(clean)}`
      );
      if (spotRes.ok) {
        const json = (await spotRes.json()) as any;
        const px = Number(json?.data?.price ?? json?.data?.lastPrice);
        if (Number.isFinite(px) && px > 0) return px;
      }
      return null;
    }

    if (providerId === 'bybit') {
      const res = await fetchWithTimeout(
        fetchImpl,
        `https://api.bybit.com/v5/market/tickers?category=linear&symbol=${encodeURIComponent(clean)}`
      );
      if (!res.ok) return null;
      const json = (await res.json()) as any;
      const px = Number(json?.result?.list?.[0]?.lastPrice);
      return Number.isFinite(px) && px > 0 ? px : null;
    }

    if (providerId === 'okx') {
      const okxSym = clean.endsWith('USDT') ? `${clean.slice(0, -4)}-USDT-SWAP` : clean;
      const res = await fetchWithTimeout(
        fetchImpl,
        `https://www.okx.com/api/v5/market/ticker?instId=${encodeURIComponent(okxSym)}`
      );
      if (!res.ok) return null;
      const json = (await res.json()) as any;
      const px = Number(json?.data?.[0]?.last);
      return Number.isFinite(px) && px > 0 ? px : null;
    }

    // Default: Binance Spot / Futures (untuk simbol kripto umum tanpa providerId eksplisit)
    const isPerp = symbol.toUpperCase().endsWith('.P');
    const url = isPerp
      ? `https://fapi.binance.com/fapi/v1/ticker/price?symbol=${encodeURIComponent(clean)}`
      : `https://api.binance.com/api/v3/ticker/price?symbol=${encodeURIComponent(clean)}`;
    const res = await fetchWithTimeout(fetchImpl, url);
    if (!res.ok) return null;
    const json = (await res.json()) as any;
    const px = Number(json?.price);
    return Number.isFinite(px) && px > 0 ? px : null;
  } catch (err) {
    console.warn(`[trawangan-alert-relay] Gagal mengambil harga ${providerId}:${clean}: ${String(err)}`);
    return null;
  }
}

/**
 * Ambil harga terbaru dengan deduplikasi per `providerId:symbol`.
 */
export async function fetchProviderPrices(
  alerts: RelayAlertItem[],
  fetchImpl: typeof fetch = fetch
): Promise<Map<string, number>> {
  const uniqueTargets = new Map<string, { providerId: string; symbol: string }>();
  for (const alert of alerts) {
    if (!alert.active || alert.triggered) continue;
    const providerId = resolveProviderId(alert);
    const norm = normalizeSymbol(alert.symbol);
    const key = `${providerId}:${norm}`;
    if (!uniqueTargets.has(key)) {
      uniqueTargets.set(key, { providerId, symbol: alert.symbol });
    }
  }

  const prices = new Map<string, number>();
  await Promise.all(
    Array.from(uniqueTargets.entries()).map(async ([key, target]) => {
      const px = await fetchSinglePrice(target.providerId, target.symbol, fetchImpl);
      if (px !== null) {
        prices.set(key, px);
      }
    })
  );
  return prices;
}

/**
 * Eksekusi Cron 1 menit: evaluasi seluruh horizontal alert aktif terhadap harga terbaru.
 * Hemat kuota KV Free Tier (1.000 put/hari): hanya menulis ke KV (1 key tunggal `relay:state`)
 * saat ada alert terpicu, baseline harga pertama/berpindah sisi target, atau heartbeat 30 menit.
 */
export async function runScheduledCheck(
  env: WorkerEnv,
  nowMs = Date.now(),
  fetchImpl: typeof fetch = fetch
): Promise<{ checkedCount: number; triggeredCount: number; pricesFetched: number; kvWritten: boolean }> {
  const state = await readRelayState(env.ALERTS_KV);
  const { alerts, prevPrices, triggered: triggeredRecords, channels: storedChannels, meta } = state;

  lastCronAtMemoryByKV.set(env.ALERTS_KV, nowMs);

  const activeAlerts = alerts.filter((a) => a.active && !a.triggered);
  const heartbeatDue =
    meta.lastCronAt === null || nowMs - meta.lastCronAt >= META_HEARTBEAT_INTERVAL_MS;

  // Fast path saat tidak ada alert aktif: 0 fetch harga & 0 KV put kecuali heartbeat berkala.
  if (activeAlerts.length === 0) {
    if (heartbeatDue) {
      await writeRelayState(env.ALERTS_KV, {
        ...state,
        meta: { ...meta, lastCronAt: nowMs },
      });
    }
    return {
      checkedCount: 0,
      triggeredCount: 0,
      pricesFetched: 0,
      kvWritten: heartbeatDue,
    };
  }

  const priceMap = await fetchProviderPrices(activeAlerts, fetchImpl);
  const channels = resolveChannels(env, storedChannels);

  let triggeredCount = 0;
  let alertsDirty = false;
  const triggeredMap = new Map<string, RelayTriggeredRecord>();
  for (const rec of triggeredRecords) {
    triggeredMap.set(rec.id, rec);
  }

  const nextAlerts = alerts.map((alert) => {
    if (!alert.active || alert.triggered) return alert;
    const providerId = resolveProviderId(alert);
    const key = `${providerId}:${normalizeSymbol(alert.symbol)}`;
    const currentPrice = priceMap.get(key);
    if (currentPrice === undefined) return alert;

    const hasPrevTick = Object.prototype.hasOwnProperty.call(prevPrices, key);
    const prevPrice = hasPrevTick ? prevPrices[key] : null;
    const prevDiff = prevPrice !== null ? prevPrice - alert.targetPrice : null;
    const currDiff = currentPrice - alert.targetPrice;

    const isMet = evaluateRelayCondition({
      condition: alert.condition,
      prevDiff,
      currDiff,
      hasPrevTick,
    });

    if (!isMet) return alert;

    triggeredCount++;
    alertsDirty = true;
    const record: RelayTriggeredRecord = {
      id: alert.id,
      symbol: alert.symbol,
      providerId,
      triggered: true,
      triggeredAt: nowMs,
      triggeredPrice: currentPrice,
      targetPrice: alert.targetPrice,
      condition: alert.condition,
      label: alert.label,
    };
    triggeredMap.set(alert.id, record);

    if (alert.frequency === 'every_time') {
      return { ...alert, triggeredAt: nowMs, triggeredPrice: currentPrice };
    }
    return {
      ...alert,
      active: false,
      triggered: true,
      triggeredAt: nowMs,
      triggeredPrice: currentPrice,
    };
  });

  // Perbarui baseline harga HANYA jika simbol belum punya baseline atau berpindah sisi relatif
  // terhadap target alert crossing yang masih aktif (secara matematis identik dengan update tiap menit).
  const remainingActiveKeys = new Set<string>();
  const remainingCrossingByKey = new Map<string, RelayAlertItem[]>();
  for (const alert of nextAlerts) {
    if (!alert.active || alert.triggered) continue;
    const key = `${resolveProviderId(alert)}:${normalizeSymbol(alert.symbol)}`;
    remainingActiveKeys.add(key);
    if (isCrossingCondition(alert.condition)) {
      const list = remainingCrossingByKey.get(key);
      if (list) list.push(alert);
      else remainingCrossingByKey.set(key, [alert]);
    }
  }

  const nextPrevPrices: Record<string, number> = { ...prevPrices };
  let prevPricesDirty = false;
  for (const [key, currentPrice] of priceMap.entries()) {
    const crossingAlerts = remainingCrossingByKey.get(key);
    if (!crossingAlerts || crossingAlerts.length === 0) continue;

    if (!Object.prototype.hasOwnProperty.call(prevPrices, key)) {
      nextPrevPrices[key] = currentPrice;
      prevPricesDirty = true;
      continue;
    }

    const prevPrice = prevPrices[key];
    const sideChanged = crossingAlerts.some(
      (a) => Math.sign(prevPrice - a.targetPrice) !== Math.sign(currentPrice - a.targetPrice)
    );
    if (sideChanged) {
      nextPrevPrices[key] = currentPrice;
      prevPricesDirty = true;
    }
  }

  // Kirim notifikasi untuk alert yang baru terpicu pada siklus ini
  if (triggeredCount > 0) {
    const freshlyTriggered = nextAlerts.filter(
      (a) => a.triggeredAt === nowMs && typeof a.triggeredPrice === 'number'
    );
    await Promise.all(
      freshlyTriggered.map((a) =>
        sendNotifications(
          channels,
          {
            symbol: a.symbol,
            price: a.triggeredPrice!,
            target: a.targetPrice,
            condition: a.condition,
            label: a.label,
            timeMs: nowMs,
          },
          fetchImpl
        )
      )
    );
  }

  const shouldWrite = alertsDirty || prevPricesDirty || heartbeatDue;
  if (shouldWrite) {
    // Bersihkan key prevPrices yang sudah tidak punya alert aktif saat state memang sedang ditulis
    for (const existingKey of Object.keys(nextPrevPrices)) {
      if (!remainingActiveKeys.has(existingKey)) {
        delete nextPrevPrices[existingKey];
      }
    }

    await writeRelayState(env.ALERTS_KV, {
      alerts: alertsDirty ? nextAlerts : alerts,
      prevPrices: nextPrevPrices,
      triggered: alertsDirty ? Array.from(triggeredMap.values()).slice(-200) : triggeredRecords,
      channels: storedChannels,
      meta: { ...meta, lastCronAt: nowMs },
    });
  }

  return {
    checkedCount: activeAlerts.length,
    triggeredCount,
    pricesFetched: priceMap.size,
    kvWritten: shouldWrite,
  };
}

/**
 * Router HTTP utama Cloudflare Worker.
 */
export async function handleRequest(
  request: Request,
  env: WorkerEnv,
  fetchImpl: typeof fetch = fetch
): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (!isAuthorized(request, env)) {
    return jsonResponse({ ok: false, error: 'Unauthorized: Bearer RELAY_SECRET tidak valid.' }, 401);
  }

  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';

  if (request.method === 'GET' && path === '/health') {
    const state = await readRelayState(env.ALERTS_KV);
    const activeCount = state.alerts.filter((a) => a.active && !a.triggered).length;
    return jsonResponse({
      ok: true,
      version: RELAY_VERSION,
      activeCount,
      lastCronAt: getEffectiveLastCronAt(env.ALERTS_KV, state.meta),
      lastSyncAt: state.meta.lastSyncAt,
    });
  }

  if (request.method === 'GET' && path === '/status') {
    const state = await readRelayState(env.ALERTS_KV);
    return jsonResponse({
      ok: true,
      version: RELAY_VERSION,
      serverNow: Date.now(),
      lastCronAt: getEffectiveLastCronAt(env.ALERTS_KV, state.meta),
      lastSyncAt: state.meta.lastSyncAt,
      alerts: state.alerts,
      triggered: state.triggered,
    });
  }

  if (request.method === 'PUT' && path === '/alerts') {
    let body: any;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ ok: false, error: 'Body JSON tidak valid.' }, 400);
    }

    const incomingAlerts = normalizeRelayAlerts(Array.isArray(body) ? body : body?.alerts);
    const state = await readRelayState(env.ALERTS_KV);
    const prevTriggered = state.triggered;

    const ackTriggeredIds =
      body && typeof body === 'object' && Array.isArray(body.ackTriggeredIds)
        ? new Set<string>(body.ackTriggeredIds.filter((id: unknown): id is string => typeof id === 'string'))
        : new Set<string>();
    const clientSyncedAt =
      body && typeof body === 'object' && typeof body.syncedAt === 'number' && Number.isFinite(body.syncedAt)
        ? body.syncedAt
        : null;

    // Pertahankan entri triggered agar sync awal sebelum GET /status tidak menghapus riwayat offline trigger.
    // Entri hanya dihapus jika di-acknowledge eksplisit atau client sudah pull setelah triggeredAt lalu mengaktifkan ulang.
    const activeIds = new Set(incomingAlerts.map((a) => a.id));
    const prunedTriggered = prevTriggered.filter((t) => {
      if (ackTriggeredIds.has(t.id)) return false;
      if (activeIds.has(t.id) && clientSyncedAt !== null && t.triggeredAt <= clientSyncedAt) {
        return false;
      }
      return true;
    });

    const keptTriggeredById = new Map(prunedTriggered.map((t) => [t.id, t]));
    const mergedAlerts = incomingAlerts.map((alert) => {
      const kept = keptTriggeredById.get(alert.id);
      if (kept && alert.frequency !== 'every_time') {
        // Jaga agar alert `once` yang belum di-ack/re-arm tidak memicu ulang di Cron berikutnya
        return {
          ...alert,
          active: false,
          triggered: true,
          triggeredAt: kept.triggeredAt,
          triggeredPrice: kept.triggeredPrice,
        };
      }
      return alert;
    });

    // Reset baseline simbol bila ada alert baru, diubah target/kondisinya, atau diaktifkan ulang
    // agar prevPrice lama tidak memicu false-trigger pada tick pertama.
    const prevAlertsById = new Map(state.alerts.map((a) => [a.id, a]));
    const nextPrevPrices: Record<string, number> = { ...state.prevPrices };
    const nextActiveKeys = new Set<string>();
    for (const alert of mergedAlerts) {
      if (!alert.active || alert.triggered) continue;
      const key = `${resolveProviderId(alert)}:${normalizeSymbol(alert.symbol)}`;
      nextActiveKeys.add(key);
      const prev = prevAlertsById.get(alert.id);
      const isNewOrModified =
        !prev ||
        prev.targetPrice !== alert.targetPrice ||
        prev.condition !== alert.condition ||
        prev.symbol !== alert.symbol ||
        resolveProviderId(prev) !== resolveProviderId(alert) ||
        !prev.active ||
        prev.triggered;
      if (isNewOrModified) {
        delete nextPrevPrices[key];
      }
    }
    for (const existingKey of Object.keys(nextPrevPrices)) {
      if (!nextActiveKeys.has(existingKey)) {
        delete nextPrevPrices[existingKey];
      }
    }

    // Simpan override kanal opsional jika dikirim dari client
    let nextChannels = state.channels;
    if (body && typeof body === 'object' && body.channels && typeof body.channels === 'object') {
      const ch: RelayChannelOverrides = {};
      if (typeof body.channels.telegramBotToken === 'string') ch.telegramBotToken = body.channels.telegramBotToken.trim();
      if (typeof body.channels.telegramChatId === 'string') ch.telegramChatId = body.channels.telegramChatId.trim();
      nextChannels = ch;
    }

    const nowMs = Date.now();
    await writeRelayState(env.ALERTS_KV, {
      alerts: mergedAlerts,
      prevPrices: nextPrevPrices,
      triggered: prunedTriggered,
      channels: nextChannels,
      meta: { ...state.meta, lastSyncAt: nowMs },
    });

    return jsonResponse({
      ok: true,
      syncedCount: incomingAlerts.length,
      lastSyncAt: nowMs,
    });
  }

  if (request.method === 'POST' && path === '/test') {
    const state = await readRelayState(env.ALERTS_KV);
    const channels = resolveChannels(env, state.channels);
    if (!(channels.telegramBotToken && channels.telegramChatId)) {
      return jsonResponse(
        {
          ok: false,
          error: 'Telegram belum terkonfigurasi di Worker (isi Secret TELEGRAM_BOT_TOKEN dan TELEGRAM_CHAT_ID).',
        },
        400
      );
    }

    const results = await sendNotifications(
      channels,
      {
        symbol: 'BTCUSDT',
        price: 95000,
        target: 95000,
        condition: 'crossing_up',
        label: 'Tes Cloud Alert Relay 24/7 dari Cloudflare Worker',
        timeMs: Date.now(),
      },
      fetchImpl
    );

    const anyOk = results.telegram === 'ok';
    return jsonResponse({ ok: anyOk, results }, anyOk ? 200 : 502);
  }

  return jsonResponse({ ok: false, error: 'Endpoint tidak ditemukan.' }, 404);
}

export default {
  fetch(request: Request, env: WorkerEnv): Promise<Response> {
    return handleRequest(request, env);
  },
  scheduled(_event: unknown, env: WorkerEnv, ctx?: { waitUntil(p: Promise<unknown>): void }): void {
    const task = runScheduledCheck(env, Date.now());
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(task);
    }
  },
};
