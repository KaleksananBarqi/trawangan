/**
 * Resolver Status Market per Simbol untuk MetaTrader 5 (MT5)
 *
 * Menyelesaikan status trading setiap simbol MT5 menjadi 3 state:
 * - `OPEN`       : Simbol bisa dibuka, dimodifikasi, dan ditutup.
 * - `CLOSE_ONLY` : Broker membatasi simbol hanya untuk menutup posisi atau mengatur proteksi.
 * - `CLOSED`     : Pasar sedang tutup (weekend, jeda rollover harian, libur, atau trade mode disabled).
 *
 * Sumber kebenaran utama berasal dari EA MT5 v2.11+ (`market_status`, `trade_mode`, jadwal sesi).
 * Jika pengguna masih memakai EA lama (v2.10), digunakan *smart fallback* jadwal 24x5 + umur tick
 * khusus instrumen non-kripto agar aset kripto 24/7 (`BTCUSD`, `ETHUSD`) tidak salah dianggap tutup.
 */

import type { Mt5MarketWatchSymbol } from './brokerBridgeService';
import { isDukascopyMarketOpen } from './dukascopyProvider';

export type Mt5SymbolMarketState = 'OPEN' | 'CLOSE_ONLY' | 'CLOSED';

export interface ResolvedMt5MarketStatus {
  state: Mt5SymbolMarketState;
  source: 'ea_native' | 'fallback_heuristic';
  reason: string;
  tradeMode: number | null;
  nextOpenMs: number | null;
  nextCloseMs: number | null;
  countdownText: string | null;
  isCrypto24x7: boolean;
}

const CRYPTO_BASE_TOKENS = [
  'BTC',
  'ETH',
  'SOL',
  'XRP',
  'BNB',
  'ADA',
  'DOGE',
  'LTC',
  'DOT',
  'AVAX',
  'LINK',
  'TON',
  'SUI',
  'TRX',
  'MATIC',
  'POL',
  'BCH',
  'SHIB',
  'PEPE',
];

/**
 * Mendeteksi apakah simbol MT5 adalah instrumen kripto 24/7 (mis. BTCUSDm, ETHUSD).
 */
export function isMt5CryptoSymbol(symbol: string, description = ''): boolean {
  const clean = symbol.trim().toUpperCase();
  const desc = description.trim().toUpperCase();
  if (desc.includes('BITCOIN') || desc.includes('ETHEREUM') || desc.includes('CRYPTO')) {
    return true;
  }
  return CRYPTO_BASE_TOKENS.some(
    (tok) =>
      clean.startsWith(`${tok}USD`) ||
      clean.startsWith(`${tok}EUR`) ||
      clean.startsWith(`${tok}/`) ||
      clean === tok
  );
}

/**
 * Memformat sisa waktu menuju pembukaan/penutupan pasar (mis. "2j 15m" atau "45m").
 */
export function formatMarketCountdown(targetMs: number | null, nowMs = Date.now()): string | null {
  if (!targetMs || !Number.isFinite(targetMs) || targetMs <= nowMs) return null;
  const diffMin = Math.ceil((targetMs - nowMs) / 60_000);
  if (diffMin <= 0) return null;
  const days = Math.floor(diffMin / 1440);
  const hours = Math.floor((diffMin % 1440) / 60);
  const mins = diffMin % 60;
  if (days > 0) return `${days}h ${hours}j`;
  if (hours > 0) return mins > 0 ? `${hours}j ${mins}m` : `${hours}j`;
  return `${mins}m`;
}

/**
 * Menghitung estimasi pembukaan pasar 24x5 berikutnya (Minggu 22:00 UTC) untuk fallback EA lama.
 */
export function estimateNext24x5OpenMs(nowMs = Date.now()): number {
  const d = new Date(nowMs);
  const day = d.getUTCDay();
  const utcMinutes = d.getUTCHours() * 60 + d.getUTCMinutes();

  // Sabtu -> Minggu 22:00 UTC; Jumat >= 22:00 UTC -> Minggu 22:00 UTC; Minggu < 22:00 UTC -> hari ini 22:00 UTC
  let daysToSunday = 0;
  if (day === 5 && utcMinutes >= 22 * 60) {
    daysToSunday = 2;
  } else if (day === 6) {
    daysToSunday = 1;
  } else if (day === 0 && utcMinutes < 22 * 60) {
    daysToSunday = 0;
  } else {
    // Jika masih di hari kerja namun rollover break (~22:00-23:00 UTC), anggap buka 23:05 UTC hari ini
    const rolloverTarget = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 23, 5, 0, 0);
    if (rolloverTarget > nowMs) return rolloverTarget;
    return rolloverTarget + 86_400_000;
  }

  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + daysToSunday, 22, 0, 0, 0);
}

/**
 * Menyelesaikan status pasar sebuah simbol MT5 dari metadata MarketWatch EA + smart fallback.
 */
export function resolveMt5MarketStatus(
  spec: Mt5MarketWatchSymbol | undefined | null,
  symbol: string,
  nowMs = Date.now()
): ResolvedMt5MarketStatus {
  const symName = (spec?.symbol || symbol || '').trim();
  const isCrypto = isMt5CryptoSymbol(symName, spec?.description || '');

  // Prioritas 1: Data native dari EA v2.11+
  const nativeRaw = spec?.market_status?.trim().toUpperCase();
  if (nativeRaw === 'OPEN' || nativeRaw === 'CLOSE_ONLY' || nativeRaw === 'CLOSED') {
    const tradeMode = typeof spec?.trade_mode === 'number' ? spec.trade_mode : null;
    const nextOpenMs =
      typeof spec?.next_open_ms === 'number' && spec.next_open_ms > 0 ? spec.next_open_ms : null;
    const nextCloseMs =
      typeof spec?.next_close_ms === 'number' && spec.next_close_ms > 0 ? spec.next_close_ms : null;

    let reason = 'Pasar aktif';
    let effectiveState: Mt5SymbolMarketState = nativeRaw;
    const lastTickMs =
      typeof spec?.last_tick_time_ms === 'number' && spec.last_tick_time_ms > 0
        ? spec.last_tick_time_ms
        : null;
    const serverMs =
      typeof spec?.server_time_ms === 'number' && spec.server_time_ms > 0
        ? spec.server_time_ms
        : nowMs;
    const utcDate = new Date(nowMs);
    const utcMinutes = utcDate.getUTCHours() * 60 + utcDate.getUTCMinutes();
    const inRolloverWindow = utcMinutes >= 21 * 60 + 55 && utcMinutes <= 23 * 60 + 5;

    if (
      effectiveState === 'OPEN' &&
      !isCrypto &&
      inRolloverWindow &&
      lastTickMs &&
      serverMs - lastTickMs > 180_000
    ) {
      effectiveState = 'CLOSED';
      reason = 'Jeda rollover harian broker (tidak ada tick baru > 3 menit)';
    } else if (effectiveState === 'CLOSE_ONLY') {
      reason = 'Mode Close-Only dari broker (hanya tutup posisi atau ubah SL/TP)';
    } else if (effectiveState === 'CLOSED') {
      reason =
        tradeMode === 0
          ? 'Trading dinonaktifkan oleh broker untuk simbol ini'
          : 'Pasar MT5 sedang tutup (di luar jam sesi trading)';
    }

    return {
      state: effectiveState,
      source: 'ea_native',
      reason,
      tradeMode,
      nextOpenMs,
      nextCloseMs,
      countdownText: effectiveState === 'CLOSED' ? formatMarketCountdown(nextOpenMs, nowMs) : null,
      isCrypto24x7: isCrypto,
    };
  }

  // Fallback jika trade_mode dikirim tanpa market_status
  if (typeof spec?.trade_mode === 'number') {
    if (spec.trade_mode === 0) {
      return {
        state: 'CLOSED',
        source: 'ea_native',
        reason: 'Trading dinonaktifkan oleh broker untuk simbol ini',
        tradeMode: 0,
        nextOpenMs: null,
        nextCloseMs: null,
        countdownText: null,
        isCrypto24x7: isCrypto,
      };
    }
    if (spec.trade_mode === 3) {
      return {
        state: 'CLOSE_ONLY',
        source: 'ea_native',
        reason: 'Mode Close-Only dari broker',
        tradeMode: 3,
        nextOpenMs: null,
        nextCloseMs: null,
        countdownText: null,
        isCrypto24x7: isCrypto,
      };
    }
  }

  // Prioritas 2: Smart fallback untuk EA lama (v2.10)
  if (isCrypto) {
    return {
      state: 'OPEN',
      source: 'fallback_heuristic',
      reason: 'Instrumen kripto 24/7 aktif',
      tradeMode: null,
      nextOpenMs: null,
      nextCloseMs: null,
      countdownText: null,
      isCrypto24x7: true,
    };
  }

  const open24x5 = isDukascopyMarketOpen(new Date(nowMs));
  if (!open24x5) {
    const nextOpenMs = estimateNext24x5OpenMs(nowMs);
    return {
      state: 'CLOSED',
      source: 'fallback_heuristic',
      reason: 'Akhir pekan Forex/Komoditas (estimasi jadwal 24x5)',
      tradeMode: null,
      nextOpenMs,
      nextCloseMs: null,
      countdownText: formatMarketCountdown(nextOpenMs, nowMs),
      isCrypto24x7: false,
    };
  }

  // Deteksi jeda rollover harian (21:55-23:05 UTC) bila EA v2.10 mengirim tick usang atau server time stagnan
  const utcDate = new Date(nowMs);
  const utcMinutes = utcDate.getUTCHours() * 60 + utcDate.getUTCMinutes();
  const inRolloverWindow = utcMinutes >= 21 * 60 + 55 && utcMinutes <= 23 * 60 + 5;
  const lastTickMs =
    typeof spec?.last_tick_time_ms === 'number' && spec.last_tick_time_ms > 0
      ? spec.last_tick_time_ms
      : null;
  const serverMs =
    typeof spec?.server_time_ms === 'number' && spec.server_time_ms > 0
      ? spec.server_time_ms
      : nowMs;

  if (inRolloverWindow && lastTickMs && serverMs - lastTickMs > 180_000) {
    const nextOpenMs = estimateNext24x5OpenMs(nowMs);
    return {
      state: 'CLOSED',
      source: 'fallback_heuristic',
      reason: 'Jeda rollover harian broker (tidak ada tick baru > 3 menit)',
      tradeMode: null,
      nextOpenMs,
      nextCloseMs: null,
      countdownText: formatMarketCountdown(nextOpenMs, nowMs),
      isCrypto24x7: false,
    };
  }

  return {
    state: 'OPEN',
    source: 'fallback_heuristic',
    reason: 'Pasar aktif (jadwal 24x5)',
    tradeMode: null,
    nextOpenMs: null,
    nextCloseMs: null,
    countdownText: null,
    isCrypto24x7: false,
  };
}

/**
 * Membangun jendela kalender sesi untuk `Mt5ChartProvider.getCalendar()` milik Vela.
 * Menggunakan jendela sinkronisasi berjangka pendek (<= 30 detik) agar statusline Vela
 * otomatis menyegarkan diri ketika EA mengubah status buka/tutup secara real-time.
 */
export function buildMt5CalendarWindows(
  status: ResolvedMt5MarketStatus,
  session: 'regular' | 'extended' = 'regular',
  nowMs = Date.now()
): Array<[number, number]> {
  const recheckAt = nowMs + 30_000;

  if (status.state === 'CLOSED') {
    if (session === 'regular') {
      // Tidak ada sesi reguler yang mencakup nowMs sehingga deriveMarketStatus -> 'closed'
      const out: Array<[number, number]> = [];
      if (status.nextOpenMs && status.nextOpenMs > nowMs) {
        out.push([status.nextOpenMs, status.nextOpenMs + 3_600_000]);
      }
      return out;
    }

    // Sertakan [nowMs, nowMs] agar tanggal civil hari ini selalu ada (mencegah false 'holiday'
    // menjelang 00:00 UTC) serta [recheckAt, recheckAt] sebagai batas re-polling 30 detik.
    return [
      [nowMs, nowMs],
      [recheckAt, recheckAt],
    ];
  }

  // OPEN atau CLOSE_ONLY: tampil sebagai Market Open di badge statusline dengan refresh tiap <= 30 detik
  const endMs =
    status.nextCloseMs && status.nextCloseMs > nowMs
      ? Math.min(status.nextCloseMs, recheckAt)
      : recheckAt;
  return [[nowMs - 3_600_000, Math.max(endMs, nowMs + 15_000)]];
}

