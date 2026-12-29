/**
 * Layanan Klien Frontend untuk Opt-In Execution Bridge (ADR-0031)
 *
 * Menjembatani komunikasi IPC ke Rust Core (`broker_bridge.rs`) dengan fallback aman
 * saat dijalankan di lingkungan web/test non-Tauri.
 */

import type { BrokerId, Candle } from '../types/market';
import { isTauriEnvironment } from '../utils/tauriEnv';
import { trInstant } from '../i18n';
import type { AppLanguage } from '../types/market';

export const DEFAULT_MT5_BRIDGE_PORT = 15555;

export interface BrokerConfigPublic {
  broker_id: BrokerId;
  market_mode: 'futures' | 'spot' | 'cfd';
  api_key_masked: string;
  has_secret: boolean;
  endpoint_url: string;
  is_verified: boolean;
  updated_at: number;
}

export interface SaveBrokerCredentialsInput {
  broker_id: BrokerId;
  market_mode: 'futures' | 'spot' | 'cfd';
  api_key: string;
  api_secret: string;
  endpoint_url?: string;
}

export interface BrokerAccountSummary {
  broker_id: BrokerId;
  connected: boolean;
  currency: string;
  balance: number;
  equity: number;
  available_margin: number;
  server_info: string;
  ea_version?: string | null;
}

export const REQUIRED_MT5_EA_VERSION = '2.12';

/**
 * Memeriksa apakah EA MT5 aktif masih di bawah versi minimum yang mendukung Pre-Setup Pending & Trailing R.
 */
export function isMt5EaOutdated(eaVersion?: string | null): boolean {
  if (!eaVersion || !eaVersion.trim()) return true;
  const parse = (v: string) =>
    v
      .trim()
      .replace(/^v/i, '')
      .split('.')
      .map((n) => parseInt(n, 10) || 0);
  const cur = parse(eaVersion);
  const req = parse(REQUIRED_MT5_EA_VERSION);
  const len = Math.max(cur.length, req.length);
  for (let i = 0; i < len; i++) {
    const a = cur[i] ?? 0;
    const b = req[i] ?? 0;
    if (a < b) return true;
    if (a > b) return false;
  }
  return false;
}

export interface BrokerPositionItem {
  id: string;
  symbol: string;
  side: 'LONG' | 'SHORT';
  size: number;
  entry_price: number;
  unrealized_pnl: number;
  leverage?: number;
  current_price?: number;
  stop_loss?: number;
  take_profit?: number;
}

export interface BrokerOpenOrderItem {
  order_id: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  order_type: string;
  price: number;
  quantity: number;
  stop_loss?: number;
  take_profit?: number;
}

export interface ManualOrderRequest {
  broker_id: BrokerId;
  symbol: string;
  side: 'BUY' | 'SELL';
  order_type: 'MARKET' | 'LIMIT' | 'STOP';
  quantity: number;
  price?: number;
  stop_loss?: number;
  take_profit?: number;
  leverage?: number;
}

export interface ManualOrderResponse {
  success: boolean;
  order_id: string;
  message: string;
}

export interface CloseAllPositionReport {
  position_id: string;
  symbol: string;
  ok: boolean;
  message: string;
}

export interface CloseAllResult {
  success: boolean;
  total: number;
  closed: number;
  failed: number;
  reports: CloseAllPositionReport[];
  message: string;
}

export interface Mt5MarketWatchSymbol {
  symbol: string;
  description: string;
  digits: number;
  point: number;
  tick_size: number;
  bid: number;
  ask: number;
  spread: number;
  updated_at_ms: number;
  contract_size?: number;
  tick_value?: number;
  volume_min?: number;
  volume_step?: number;
  volume_max?: number;
  trade_mode?: number | null;
  market_status?: 'OPEN' | 'CLOSE_ONLY' | 'CLOSED' | string | null;
  next_open_ms?: number | null;
  next_close_ms?: number | null;
  last_tick_time_ms?: number | null;
  server_time_ms?: number | null;
}

export interface BrokerProtectionRule {
  ticket: string;
  symbol: string;
  bep_enabled: boolean;
  bep_trigger_r: number;
  bep_trigger_price: number;
  bep_offset_pts: number;
  initial_risk_price: number;
  bep_done: boolean;
  trail_enabled: boolean;
  trail_dist_pts: number;
  trail_step_pts: number;
  trail_act_pts: number;
  trail_dist_r: number;
  trail_act_r: number;
  is_pending_armed?: boolean;
  partial_enabled: boolean;
  partial_price: number;
  partial_r: number;
  partial_pct: number;
  bep_after_partial: boolean;
  partial_done: boolean;
}

export type SetMt5ProtectionInput = Omit<
  BrokerProtectionRule,
  'bep_done' | 'partial_done' | 'is_pending_armed'
>;

export interface BrokerTradeHistoryItem {
  id: string;
  symbol: string;
  side: 'LONG' | 'SHORT';
  volume: number;
  entry_price: number;
  exit_price: number;
  realized_pnl: number;
  closed_at_ms: number;
}

export interface ModifyPendingOrderInput {
  broker_id: BrokerId;
  symbol: string;
  order_id: string;
  side: 'BUY' | 'SELL';
  order_type: string;
  quantity: number;
  price: number;
  stop_loss?: number | null;
  take_profit?: number | null;
}

export interface Mt5TickEvent {
  symbol: string;
  time_ms: number;
  bid: number;
  ask: number;
  last: number;
  volume: number;
}

export interface BrokerPartialTpSlItem {
  id: string;
  position_id: string;
  symbol: string;
  kind: 'TP' | 'SL';
  trigger_price: number;
  quantity: number;
  percentage: number;
  bep_after_hit?: boolean;
  status: 'ACTIVE' | 'DONE';
}

export interface UpsertPartialTpSlInput {
  broker_id: BrokerId;
  position_id: string;
  symbol: string;
  side: 'LONG' | 'SHORT';
  kind: 'TP' | 'SL';
  level_id?: string | null;
  trigger_price: number;
  quantity: number;
  percentage: number;
  bep_after_hit?: boolean;
}

export interface ModifyPartialTpSlPriceInput {
  broker_id: BrokerId;
  position_id: string;
  symbol: string;
  side: 'LONG' | 'SHORT';
  kind: 'TP' | 'SL';
  level_id: string;
  trigger_price: number;
  quantity: number;
  percentage: number;
  bep_after_hit?: boolean;
}

export interface CancelPartialTpSlInput {
  broker_id: BrokerId;
  position_id: string;
  symbol: string;
  level_id: string;
}

/** Pola pesan error Rust (broker_bridge.rs) beserta terjemahan 3 bahasa (jv, id, en). */
const BRIDGE_ERROR_MAP: ReadonlyArray<{ match: RegExp; jv: string; id: string; en: string }> = [
  {
    match: /Invalid X-Trawangan-Token/i,
    jv: 'Token bridge MT5 ora cocog. Padakno token nang EA karo nang pengaturan Broker.',
    id: 'Token bridge MT5 tidak cocok. Samakan token di EA dengan pengaturan Broker.',
    en: 'MT5 bridge token mismatch. Make the EA token match the Broker settings.',
  },
  {
    match: /token is not configured/i,
    jv: 'Token bridge MT5 durung disetel. Simpen API Secret (token) nang pengaturan Broker disik.',
    id: 'Token bridge MT5 belum diatur. Simpan API Secret (token) di pengaturan Broker terlebih dahulu.',
    en: 'MT5 bridge token is not set. Save the API Secret (token) in Broker settings first.',
  },
  {
    match: /origin is not allowed/i,
    jv: 'Request teko browser ditolak. Bridge MT5 mung nompo request teko EA.',
    id: 'Permintaan dari browser ditolak. Bridge MT5 hanya menerima permintaan dari EA.',
    en: 'Browser request rejected. The MT5 bridge only accepts requests from the EA.',
  },
  {
    match: /Gagal membaca socket|Gagal membaca body HTTP/i,
    jv: 'Gagal moco data socket teko EA MT5. Jajal maneh.',
    id: 'Gagal membaca data socket dari EA MT5. Coba lagi.',
    en: 'Failed to read socket data from the MT5 EA. Please retry.',
  },
  {
    match: /Timeout membaca (header|body) HTTP/i,
    jv: 'Request EA MT5 kebacut suwe (timeout) pas diwoco.',
    id: 'Permintaan EA MT5 melewati batas waktu (timeout) saat dibaca.',
    en: 'The MT5 EA request timed out while being read.',
  },
  {
    match: /Payload melebihi batas|Request header terlalu besar/i,
    jv: 'Data teko EA MT5 kegedhen lan ditolak.',
    id: 'Data dari EA MT5 terlalu besar dan ditolak.',
    en: 'Data from the MT5 EA is too large and was rejected.',
  },
  {
    match: /Koneksi ditutup sebelum header|Body HTTP terpotong|Baris request HTTP tidak valid|Header Content-Length tidak valid/i,
    jv: 'Request EA MT5 rusak utawa kepotong. Jajal maneh.',
    id: 'Permintaan EA MT5 rusak atau terpotong. Coba lagi.',
    en: 'The MT5 EA request was malformed or truncated. Please retry.',
  },
  {
    match: /Timeout menunggu konfirmasi \(ACK\)/i,
    jv: 'Timeout nunggu konfirmasi (ACK) teko EA. Pastikno MT5 urip lan Algo Trading ijo.',
    id: 'Timeout menunggu konfirmasi (ACK) dari EA. Pastikan MT5 aktif dan Algo Trading hijau.',
    en: 'Timed out waiting for the EA confirmation (ACK). Make sure MT5 is running and Algo Trading is green.',
  },
  {
    match: /Kanal konfirmasi MT5 terputus|Kanal data candle MT5 terputus/i,
    jv: 'Sambungan nang EA MT5 pedot sakdurunge data teko.',
    id: 'Koneksi ke EA MT5 terputus sebelum data diterima.',
    en: 'The connection to the MT5 EA dropped before data arrived.',
  },
  {
    match: /Timeout mengambil candle MT5/i,
    jv: 'Timeout njupuk candle MT5. Pastikno EA TrawanganMT5Bridge urip nang chart MT5.',
    id: 'Timeout mengambil candle MT5. Pastikan EA TrawanganMT5Bridge aktif di chart MT5.',
    en: 'Timed out fetching MT5 candles. Make sure the TrawanganMT5Bridge EA is attached to an MT5 chart.',
  },
  {
    match: /Simbol MT5 kosong/i,
    jv: 'Simbol MT5 kosong.',
    id: 'Simbol MT5 kosong.',
    en: 'The MT5 symbol is empty.',
  },
];

/**
 * Memetakan pesan error mentah dari Rust Core ke teks 3 bahasa.
 * Pesan yang tidak dikenal (mis. error asli broker "MT5 Error [retcode]: ...") dikembalikan apa adanya.
 */
export function localizeBrokerBridgeError(err: unknown, lang?: AppLanguage): string {
  const raw =
    typeof err === 'string' ? err : (err as { message?: string } | null)?.message || String(err ?? '');
  for (const entry of BRIDGE_ERROR_MAP) {
    if (entry.match.test(raw)) return trInstant(entry.jv, entry.id, entry.en, lang);
  }
  return raw;
}

const inMemoryFallbackConfigs = new Map<BrokerId, BrokerConfigPublic>();

let cachedInvokePromise: Promise<(cmd: string, args?: Record<string, unknown>) => Promise<any>> | null = null;

async function invokeTauri<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!cachedInvokePromise) {
    cachedInvokePromise = import('@tauri-apps/api/core')
      .then((mod) => mod.invoke)
      .catch((err) => {
        cachedInvokePromise = null;
        throw err;
      });
  }
  const invoke = await cachedInvokePromise;
  return invoke(cmd, args) as Promise<T>;
}

/**
 * Mengekstrak nomor port TCP dari endpoint lokal MT5 (default 15555 bila kosong/invalid).
 */
export function extractMt5PortFromEndpoint(endpointUrl?: string | null): number {
  const trimmed = (endpointUrl || '').trim();
  if (!trimmed) return DEFAULT_MT5_BRIDGE_PORT;
  const withoutScheme = trimmed.replace(/^https?:\/\//i, '');
  const authority = withoutScheme.split('/')[0] || '';
  const colonIdx = authority.lastIndexOf(':');
  if (colonIdx > 0) {
    const parsed = parseInt(authority.slice(colonIdx + 1), 10);
    if (Number.isInteger(parsed) && parsed > 0 && parsed <= 65535) {
      return parsed;
    }
  }
  return DEFAULT_MT5_BRIDGE_PORT;
}

export function buildMt5WebRequestUrl(endpointUrl?: string | null): string {
  const port = extractMt5PortFromEndpoint(endpointUrl);
  return `http://127.0.0.1:${port}`;
}

/**
 * Mengurai nilai input numerik Svelte (`string | number | null | undefined`) secara aman
 * karena `<input type="number">` menghasilkan `number` atau `null` saat diubah pengguna.
 */
export function parseManualNumericInput(val: string | number | null | undefined): number | undefined {
  if (val === null || val === undefined) return undefined;
  if (typeof val === 'number') return Number.isFinite(val) ? val : undefined;
  const trimmed = val.trim();
  if (!trimmed) return undefined;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function isRiskAcknowledgementValid(rawInput: string): boolean {
  const cleaned = rawInput.trim().toUpperCase();
  return cleaned === 'SETUJU' || cleaned === 'GAS' || cleaned === 'AGREE';
}

export async function listBrokerConfigs(): Promise<BrokerConfigPublic[]> {
  if (!isTauriEnvironment()) {
    return Array.from(inMemoryFallbackConfigs.values());
  }
  return invokeTauri<BrokerConfigPublic[]>('list_broker_configs');
}

export async function saveBrokerCredentials(
  input: SaveBrokerCredentialsInput
): Promise<BrokerConfigPublic> {
  if (!isTauriEnvironment()) {
    const rec: BrokerConfigPublic = {
      broker_id: input.broker_id,
      market_mode: input.market_mode,
      api_key_masked: input.api_key ? `${input.api_key.slice(0, 4)}••••` : '••••',
      has_secret: Boolean(input.api_secret),
      endpoint_url:
        input.endpoint_url ||
        (input.broker_id === 'mt5'
          ? `http://127.0.0.1:${DEFAULT_MT5_BRIDGE_PORT}`
          : input.broker_id === 'bitunix'
            ? 'https://fapi.bitunix.com'
            : 'https://fapi.binance.com'),
      is_verified: false,
      updated_at: Date.now()
    };
    inMemoryFallbackConfigs.set(input.broker_id, rec);
    return rec;
  }
  return invokeTauri<BrokerConfigPublic>('save_broker_credentials', { input });
}

export async function deleteBrokerCredentials(brokerId: BrokerId): Promise<void> {
  if (!isTauriEnvironment()) {
    inMemoryFallbackConfigs.delete(brokerId);
    return;
  }
  await invokeTauri<void>('delete_broker_credentials', { brokerId });
}

export async function verifyBrokerConnection(brokerId: BrokerId): Promise<BrokerAccountSummary> {
  if (!isTauriEnvironment()) {
    const existing = inMemoryFallbackConfigs.get(brokerId);
    if (!existing) {
      throw new Error('Simpan kredensial broker terlebih dahulu sebelum verifikasi.');
    }
    inMemoryFallbackConfigs.set(brokerId, { ...existing, is_verified: true, updated_at: Date.now() });
    return {
      broker_id: brokerId,
      connected: true,
      currency: brokerId === 'mt5' ? 'USD' : 'USDT',
      balance: 1000,
      equity: 1000,
      available_margin: 1000,
      server_info: `${brokerId.toUpperCase()} Simulated Dev Mode`
    };
  }
  return invokeTauri<BrokerAccountSummary>('verify_broker_connection', { brokerId });
}

export async function getBrokerAccountState(brokerId: BrokerId): Promise<{
  summary: BrokerAccountSummary;
  positions: BrokerPositionItem[];
  openOrders: BrokerOpenOrderItem[];
}> {
  if (!isTauriEnvironment()) {
    return {
      summary: {
        broker_id: brokerId,
        connected: true,
        currency: brokerId === 'mt5' ? 'USD' : 'USDT',
        balance: 1000,
        equity: 1000,
        available_margin: 1000,
        server_info: `${brokerId.toUpperCase()} Simulated Dev Mode`
      },
      positions: [],
      openOrders: []
    };
  }
  const [summary, positions, openOrders] = await invokeTauri<
    [BrokerAccountSummary, BrokerPositionItem[], BrokerOpenOrderItem[]]
  >('get_broker_account_state', { brokerId });
  return { summary, positions, openOrders };
}

export async function placeManualBrokerOrder(
  req: ManualOrderRequest
): Promise<ManualOrderResponse> {
  if (req.quantity <= 0 || Number.isNaN(req.quantity)) {
    throw new Error('Ukuran Quantity / Lot harus lebih besar dari 0.');
  }
  if ((req.order_type === 'LIMIT' || req.order_type === 'STOP') && (!req.price || req.price <= 0)) {
    throw new Error(`Harga ${req.order_type} harus lebih besar dari 0.`);
  }
  if (!isTauriEnvironment()) {
    return {
      success: true,
      order_id: `SIM-${Date.now()}`,
      message: `[Simulated] Order ${req.side} ${req.order_type} ${req.quantity} ${req.symbol} diterima.`
    };
  }
  return invokeTauri<ManualOrderResponse>('place_manual_broker_order', { req });
}

export async function cancelManualBrokerOrder(
  brokerId: BrokerId,
  symbol: string,
  orderId: string
): Promise<string> {
  if (!isTauriEnvironment()) {
    return `[Simulated] Order #${orderId} dibatalkan.`;
  }
  return invokeTauri<string>('cancel_manual_broker_order', {
    brokerId,
    symbol,
    orderId
  });
}

export async function closeManualBrokerPosition(
  brokerId: BrokerId,
  symbol: string,
  positionId: string,
  side: 'LONG' | 'SHORT',
  volume?: number
): Promise<ManualOrderResponse> {
  if (volume !== undefined && (Number.isNaN(volume) || volume <= 0)) {
    throw new Error('Volume penutupan posisi harus lebih besar dari 0.');
  }
  if (!isTauriEnvironment()) {
    return {
      success: true,
      order_id: positionId,
      message: volume
        ? `[Simulated] Posisi #${positionId} (${symbol}) ditutup parsial ${volume}.`
        : `[Simulated] Posisi #${positionId} (${symbol}) ditutup penuh.`
    };
  }
  return invokeTauri<ManualOrderResponse>('close_manual_broker_position', {
    brokerId,
    symbol,
    positionId,
    side,
    volume: volume ?? null
  });
}

export async function modifyManualBrokerPosition(
  brokerId: BrokerId,
  symbol: string,
  positionId: string,
  sl?: number | null,
  tp?: number | null
): Promise<ManualOrderResponse> {
  if (!isTauriEnvironment()) {
    return {
      success: true,
      order_id: positionId,
      message: `[Simulated] SL/TP posisi #${positionId} (${symbol}) diperbarui.`
    };
  }
  return invokeTauri<ManualOrderResponse>('modify_manual_broker_position', {
    brokerId,
    symbol,
    positionId,
    sl: sl ?? null,
    tp: tp ?? null
  });
}

export async function modifyPendingBrokerOrder(
  input: ModifyPendingOrderInput
): Promise<ManualOrderResponse> {
  if (input.price <= 0 || Number.isNaN(input.price)) {
    throw new Error('Harga order baru wajib lebih besar dari 0.');
  }
  if (!isTauriEnvironment()) {
    return {
      success: true,
      order_id: input.order_id,
      message: `[Simulated] Pending order #${input.order_id} (${input.symbol}) digeser ke ${input.price}.`
    };
  }
  return invokeTauri<ManualOrderResponse>('modify_pending_broker_order', {
    input: {
      ...input,
      stop_loss: input.stop_loss ?? null,
      take_profit: input.take_profit ?? null
    }
  });
}

export async function setMt5PositionProtection(
  input: SetMt5ProtectionInput
): Promise<ManualOrderResponse> {
  if (!isTauriEnvironment()) {
    return {
      success: true,
      order_id: input.ticket,
      message: `[Simulated] Proteksi EA MT5 untuk #${input.ticket} (${input.symbol}) aktif.`
    };
  }
  return invokeTauri<ManualOrderResponse>('set_mt5_position_protection', { input });
}

export async function clearMt5PositionProtection(ticket: string): Promise<ManualOrderResponse> {
  if (!isTauriEnvironment()) {
    return {
      success: true,
      order_id: ticket,
      message: `[Simulated] Proteksi EA MT5 #${ticket} dihapus.`
    };
  }
  return invokeTauri<ManualOrderResponse>('clear_mt5_position_protection', { ticket });
}

export async function getMt5Protections(): Promise<BrokerProtectionRule[]> {
  if (!isTauriEnvironment()) {
    return [];
  }
  return invokeTauri<BrokerProtectionRule[]>('get_mt5_protections');
}

export async function getBrokerPartialTpSl(brokerId: BrokerId): Promise<BrokerPartialTpSlItem[]> {
  if (!isTauriEnvironment()) {
    return [];
  }
  return invokeTauri<BrokerPartialTpSlItem[]>('get_broker_partial_tpsl', { brokerId });
}

export async function upsertBrokerPartialTpSl(
  input: UpsertPartialTpSlInput
): Promise<ManualOrderResponse> {
  if (!isTauriEnvironment()) {
    return {
      success: true,
      order_id: input.level_id || `sim-pt-${Date.now()}`,
      message: `[Simulated] Partial ${input.kind} ${input.percentage}% @ ${input.trigger_price} tersimpan.`
    };
  }
  return invokeTauri<ManualOrderResponse>('upsert_broker_partial_tpsl', {
    input: {
      ...input,
      level_id: input.level_id ?? null,
      bep_after_hit: Boolean(input.bep_after_hit)
    }
  });
}

export async function modifyBrokerPartialTpSlPrice(
  input: ModifyPartialTpSlPriceInput
): Promise<ManualOrderResponse> {
  if (!isTauriEnvironment()) {
    return {
      success: true,
      order_id: input.level_id,
      message: `[Simulated] Partial ${input.kind} digeser ke ${input.trigger_price}.`
    };
  }
  return invokeTauri<ManualOrderResponse>('modify_broker_partial_tpsl_price', {
    input: {
      ...input,
      bep_after_hit: Boolean(input.bep_after_hit)
    }
  });
}

export async function cancelBrokerPartialTpSl(
  input: CancelPartialTpSlInput
): Promise<ManualOrderResponse> {
  if (!isTauriEnvironment()) {
    return {
      success: true,
      order_id: input.level_id,
      message: `[Simulated] Level Partial #${input.level_id} dihapus.`
    };
  }
  return invokeTauri<ManualOrderResponse>('cancel_broker_partial_tpsl', { input });
}

export async function getBrokerTradeHistory(
  brokerId: BrokerId,
  days = 7
): Promise<BrokerTradeHistoryItem[]> {
  if (!isTauriEnvironment()) {
    return [];
  }
  return invokeTauri<BrokerTradeHistoryItem[]>('get_broker_trade_history', {
    brokerId,
    days
  });
}

export async function closeAllBrokerPositions(brokerId: BrokerId): Promise<CloseAllResult> {
  if (!isTauriEnvironment()) {
    return {
      success: true,
      total: 0,
      closed: 0,
      failed: 0,
      reports: [],
      message: `[Simulated] Seluruh posisi ${brokerId.toUpperCase()} ditutup.`
    };
  }
  return invokeTauri<CloseAllResult>('close_all_broker_positions', { brokerId });
}

export async function getMt5Symbols(): Promise<Mt5MarketWatchSymbol[]> {
  if (!isTauriEnvironment()) {
    return [];
  }
  return invokeTauri<Mt5MarketWatchSymbol[]>('get_mt5_symbols');
}

export async function fetchMt5Candles(
  symbol: string,
  timeframe: string,
  limit = 500
): Promise<Candle[]> {
  if (!isTauriEnvironment()) {
    return [];
  }
  return invokeTauri<Candle[]>('fetch_mt5_candles', {
    symbol,
    timeframe,
    limit
  });
}

export async function setMt5WatchSymbols(symbols: string[]): Promise<void> {
  if (!isTauriEnvironment()) {
    return;
  }
  await invokeTauri<void>('set_mt5_watch_symbols', { symbols });
}

export async function downloadMt5ExpertAdvisorFile(
  port = DEFAULT_MT5_BRIDGE_PORT,
  localToken = 'trawangan-mt5-local'
): Promise<void> {
  if (typeof document === 'undefined') return;
  const { generateMt5ExpertAdvisorSource } = await import('../data/mt5BridgeAdvisorTemplate');
  const content = generateMt5ExpertAdvisorSource(port, localToken);
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'TrawanganMT5Bridge.mq5';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
