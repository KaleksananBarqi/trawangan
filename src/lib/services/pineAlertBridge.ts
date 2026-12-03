/**
 * Pine Script Alert & Warning Telemetry Bridge (Ticket #202)
 *
 * Menjembatani event runtime 'alert' dan 'warning' dari Pine Script worker engine
 * ke sistem alert trawangan (in-app toast, audio cue), notifikasi desktop sistem
 * (@tauri-apps/plugin-notification), dan konsol output Pine Editor.
 */

import { alertService } from './alertService';
import {
  dispatchExternalAlertNotifications,
  sendDesktopNotification,
  type AlertNotificationEvent,
  type NotificationChannelsConfig,
} from './systemNotificationService';

export interface PineAlertPayload {
  /** Identifier unik alert (opsional dari engine) */
  id?: string;
  /** Pesan kustom alert (argumen alert("...") atau alertcondition) */
  message: string;
  /** Judul alert spesifik jika didefinisikan (dapat berupa objek dari alertcondition named-args) */
  title?: string | { title?: string; message?: string };
  /** Timestamp bar atau pemicuan (epoch ms) */
  time?: number;
  /** Indeks bar lilin saat alert terpicu */
  barIndex?: number;
  /** Frekuensi pemicuan ('once', 'all', 'bar') */
  freq?: string;
  /** Judul tampilan indikator (indicator display title) */
  indicator?: string;
  /** ID unik instance indikator jika tersedia */
  indicatorId?: string;
}

/**
 * Menormalisasi payload alert dari PineTS/Vela, termasuk bentuk objek
 * `{ title, message }` yang dipancarkan oleh `alertcondition()` dengan named arguments.
 */
export function normalizePineAlertPayload(payload: PineAlertPayload): PineAlertPayload & { title?: string } {
  const rawTitle = payload?.title;
  if (rawTitle && typeof rawTitle === 'object') {
    const obj = rawTitle as { title?: unknown; message?: unknown };
    const resolvedTitle =
      typeof obj.title === 'string' && obj.title.trim()
        ? obj.title.trim()
        : payload.indicator;
    const resolvedMessage =
      payload.message && String(payload.message).trim()
        ? String(payload.message)
        : typeof obj.message === 'string'
          ? obj.message
          : '';
    return {
      ...payload,
      title: resolvedTitle,
      message: resolvedMessage,
    };
  }
  return {
    ...payload,
    title: typeof rawTitle === 'string' ? rawTitle : undefined,
    message: payload?.message ?? '',
  };
}

export interface PineWarningPayload {
  /** Pesan peringatan non-fatal dari runtime (division by zero, index out of bounds, dll.) */
  message: string;
  /** Nama method atau fungsi yang memicu peringatan */
  method?: string;
  /** Indeks bar saat runtime script memicu peringatan */
  bar?: number;
  /** Judul indikator jika tersedia */
  indicator?: string;
  /** ID unik instance indikator jika tersedia */
  indicatorId?: string;
  /** Timestamp terjadinya peringatan */
  time?: number;
}

export interface PineAlertRecord {
  id: string;
  indicatorId?: string;
  indicatorTitle: string;
  symbol: string;
  message: string;
  timestamp: number;
  barIndex?: number;
  freq?: string;
  silenced?: boolean;
}

/**
 * Menentukan kunci unik untuk membisukan alert indikator (prioritas ID, fallback judul).
 */
export function resolveIndicatorMuteKey(
  record: Pick<PineAlertRecord, 'indicatorId' | 'indicatorTitle'>
): string {
  return record.indicatorId || record.indicatorTitle;
}

export interface PineWarningRecord {
  id: string;
  indicatorId?: string;
  indicatorTitle?: string;
  symbol: string;
  message: string;
  method?: string;
  bar?: number;
  timestamp: number;
}

export interface PineAlertBridgeOptions {
  alertService?: typeof alertService;
  desktopNotificationSender?: (opts: { title: string; body: string; icon?: string }) => Promise<boolean>;
  externalNotificationDispatcher?: (event: AlertNotificationEvent, config: NotificationChannelsConfig) => void;
  onAlert?: (alert: PineAlertRecord) => void;
  onWarning?: (warning: PineWarningRecord) => void;
}

export class PineAlertBridge {
  private attachedCharts = new Map<any, () => void>();
  private alertHistory: PineAlertRecord[] = [];
  private warningHistory: PineWarningRecord[] = [];
  private alertSubscribers = new Set<(alert: PineAlertRecord) => void>();
  private warningSubscribers = new Set<(warning: PineWarningRecord) => void>();
  private changeSubscribers = new Set<() => void>();
  private mutedIndicatorIds = new Set<string>();
  private notificationsEnabled = true;
  private readonly options: PineAlertBridgeOptions;

  constructor(options: PineAlertBridgeOptions = {}) {
    this.options = options;
    if (options.onAlert) {
      this.alertSubscribers.add(options.onAlert);
    }
    if (options.onWarning) {
      this.warningSubscribers.add(options.onWarning);
    }
  }

  /**
   * Mengaitkan listener event 'alert' dan 'warning' pada instance chart Vela.
   * Mengembalikan fungsi unregister untuk chart tersebut.
   */
  public attach(chart: any, context: { symbol?: string; cellId?: string } = {}): () => void {
    if (!chart || typeof chart.on !== 'function') {
      return () => {};
    }

    // Lepas listener lama jika instance chart sudah pernah di-attach sebelumnya
    this.detach(chart);

    const alertHandler = (payload: PineAlertPayload) => {
      this.handleAlert(payload, context);
    };

    const warningHandler = (payload: PineWarningPayload) => {
      this.handleWarning(payload, context);
    };

    let unsubAlert: any = null;
    let unsubWarning: any = null;

    try {
      unsubAlert = chart.on('alert', alertHandler);
      unsubWarning = chart.on('warning', warningHandler);
    } catch (err) {
      console.warn('[PineAlertBridge] Gagal mendaftarkan event listener pada chart:', err);
    }

    const cleanup = () => {
      if (typeof unsubAlert === 'function') {
        try { unsubAlert(); } catch (_) {}
      } else if (typeof chart.off === 'function') {
        try { chart.off('alert', alertHandler); } catch (_) {}
      }

      if (typeof unsubWarning === 'function') {
        try { unsubWarning(); } catch (_) {}
      } else if (typeof chart.off === 'function') {
        try { chart.off('warning', warningHandler); } catch (_) {}
      }

      this.attachedCharts.delete(chart);
    };

    this.attachedCharts.set(chart, cleanup);
    return cleanup;
  }

  /**
   * Melepas pendengar event dari chart tertentu atau seluruh chart yang terpasang
   */
  public detach(chart?: any): void {
    if (chart) {
      const cleanup = this.attachedCharts.get(chart);
      if (cleanup) {
        cleanup();
      }
    } else {
      for (const cleanup of this.attachedCharts.values()) {
        try { cleanup(); } catch (_) {}
      }
      this.attachedCharts.clear();
    }
  }

  /**
   * Mengaktifkan atau mematikan seluruh pengiriman notifikasi dari indikator secara global.
   * Saat dimatikan, riwayat sinyal tetap dicatat secara senyap di bridge.
   */
  public setNotificationsEnabled(enabled: boolean): void {
    const next = enabled !== false;
    if (this.notificationsEnabled === next) return;
    this.notificationsEnabled = next;
    this.notifyChange();
  }

  /**
   * Memeriksa apakah pengiriman notifikasi indikator secara global sedang aktif.
   */
  public isNotificationsEnabled(): boolean {
    return this.notificationsEnabled;
  }

  /**
   * Memuat daftar kunci indikator yang dibisukan dari penyimpanan persisten.
   */
  public hydrateMutedIndicators(keys: string[]): void {
    this.mutedIndicatorIds.clear();
    for (const key of keys || []) {
      if (typeof key === 'string' && key.trim()) {
        this.mutedIndicatorIds.add(key);
      }
    }
    this.notifyChange();
  }

  /**
   * Mengambil salinan daftar kunci indikator yang sedang dibisukan.
   */
  public getMutedIndicatorIds(): string[] {
    return Array.from(this.mutedIndicatorIds);
  }

  /**
   * Mengatur status mute alert untuk indikator tertentu
   */
  public setIndicatorAlertMuted(indicatorId: string, muted: boolean): void {
    if (!indicatorId) return;
    if (muted) {
      this.mutedIndicatorIds.add(indicatorId);
    } else {
      this.mutedIndicatorIds.delete(indicatorId);
    }
    this.notifyChange();
  }

  /**
   * Memeriksa apakah alert untuk indikator tertentu sedang di-mute
   */
  public isIndicatorAlertMuted(indicatorId: string): boolean {
    if (!indicatorId) return false;
    return this.mutedIndicatorIds.has(indicatorId);
  }

  /**
   * Memproses payload event 'alert' yang dipancarkan oleh worker engine Pine Script
   */
  public handleAlert(payload: PineAlertPayload, context: { symbol?: string; cellId?: string } = {}): PineAlertRecord | null {
    const normalized = normalizePineAlertPayload(payload);
    const indicatorTitle = normalized.title || normalized.indicator || 'Pine Script Alert';

    // Abaikan alert jika indikator sumber sedang di-mute (cek indicatorId maupun fallback title)
    if (normalized.indicatorId && this.isIndicatorAlertMuted(normalized.indicatorId)) {
      return null;
    }
    if (!normalized.indicatorId && this.isIndicatorAlertMuted(indicatorTitle)) {
      return null;
    }

    const timestamp = normalized.time || Date.now();
    const baseId = normalized.id || `alt_pine_${timestamp}_${Math.random().toString(36).slice(2, 7)}`;
    const id = this.alertHistory.some((item) => item.id === baseId)
      ? `${baseId}_${timestamp}_${Math.random().toString(36).slice(2, 7)}`
      : baseId;
    const symbol = (context.symbol || 'CHART').toUpperCase();

    const record: PineAlertRecord = {
      id,
      indicatorId: normalized.indicatorId,
      indicatorTitle,
      symbol,
      message: normalized.message || '',
      timestamp,
      barIndex: normalized.barIndex,
      freq: normalized.freq,
      silenced: !this.notificationsEnabled,
    };

    // Simpan ke riwayat lokal (pertahankan maksimal 100 entri terbaru)
    this.alertHistory.push(record);
    if (this.alertHistory.length > 100) {
      this.alertHistory.shift();
    }

    // Beritahu seluruh pelanggan event internal
    for (const sub of this.alertSubscribers) {
      try {
        sub(record);
      } catch (err) {
        console.warn('[PineAlertBridge] Kesalahan pada alert subscriber:', err);
      }
    }
    this.notifyChange();

    // Silent Log Mode: jika notifikasi indikator dimatikan secara global, hentikan di sini
    if (!this.notificationsEnabled) {
      return record;
    }

    // Teruskan ke alertService untuk in-app toast & audio cue
    const svc = this.options.alertService || alertService;
    const muteKey = resolveIndicatorMuteKey(record);
    try {
      svc.dispatchPineAlert({
        id: record.id,
        symbol: record.symbol,
        message: record.message,
        indicatorTitle: record.indicatorTitle,
        indicatorMuteKey: muteKey,
        timestamp: record.timestamp,
        freq: record.freq,
        barIndex: record.barIndex,
      });
    } catch (err) {
      console.warn('[PineAlertBridge] Gagal meneruskan ke alertService:', err);
    }

    // Kirim notifikasi desktop native OS jika diizinkan
    const isSysNotifActive = svc.isSystemNotificationEnabled ? svc.isSystemNotificationEnabled() : true;
    if (isSysNotifActive) {
      const sender = this.options.desktopNotificationSender || sendDesktopNotification;
      const title = `🔔 [${record.symbol}] ${record.indicatorTitle}`;
      const body = record.message;
      void sender({ title, body }).catch((err) => {
        console.warn('[PineAlertBridge] Gagal mengirim push notification desktop:', err);
      });
    }

    // Kirim notifikasi ke kanal eksternal (Telegram & Discord) secara paralel & non-blocking
    const channelsConfig = svc.getNotificationChannelsConfig
      ? svc.getNotificationChannelsConfig()
      : {};
    const externalDispatcher =
      this.options.externalNotificationDispatcher || dispatchExternalAlertNotifications;
    externalDispatcher(
      {
        kind: 'pine',
        symbol: record.symbol,
        indicatorTitle: record.indicatorTitle,
        label: record.message,
        timestamp: record.timestamp,
      },
      channelsConfig
    );

    return record;
  }

  /**
   * Memproses payload event 'warning' yang dipancarkan oleh runtime Pine Script
   */
  public handleWarning(payload: PineWarningPayload, context: { symbol?: string; cellId?: string } = {}): PineWarningRecord {
    const timestamp = payload.time || Date.now();
    const id = `warn_pine_${timestamp}_${Math.random().toString(36).slice(2, 7)}`;
    const symbol = (context.symbol || 'CHART').toUpperCase();

    const record: PineWarningRecord = {
      id,
      indicatorId: payload.indicatorId,
      indicatorTitle: payload.indicator,
      symbol,
      message: payload.message || '',
      method: payload.method,
      bar: payload.bar,
      timestamp,
    };

    // Simpan ke riwayat lokal (pertahankan maksimal 100 entri terbaru)
    this.warningHistory.push(record);
    if (this.warningHistory.length > 100) {
      this.warningHistory.shift();
    }

    // Beritahu seluruh pelanggan event warning
    for (const sub of this.warningSubscribers) {
      try {
        sub(record);
      } catch (err) {
        console.warn('[PineAlertBridge] Kesalahan pada warning subscriber:', err);
      }
    }
    this.notifyChange();

    return record;
  }

  /**
   * Memformat data warning menjadi pesan konsol yang terstruktur dan mudah dipahami
   */
  public formatWarningMessage(record: PineWarningRecord): string {
    const title = record.indicatorTitle ? `[${record.indicatorTitle}] ` : '';
    const methodStr = record.method ? ` di ${record.method}()` : '';
    const barStr = typeof record.bar === 'number' && record.bar >= 0 ? ` (bar ${record.bar})` : '';
    return `⚠️ Peringatan: ${title}${record.message}${methodStr}${barStr}`;
  }

  /**
   * Membersihkan telemetri milik indikator tertentu ketika indikator dihapus dari grafik
   */
  public handleIndicatorRemoved(indicatorId: string): void {
    if (!indicatorId) return;
    this.alertHistory = this.alertHistory.filter((a) => a.indicatorId !== indicatorId);
    this.warningHistory = this.warningHistory.filter((w) => w.indicatorId !== indicatorId);
    this.mutedIndicatorIds.delete(indicatorId);
    this.notifyChange();
  }

  /**
   * Mengambil seluruh riwayat alert aktif
   */
  public getAlertHistory(): PineAlertRecord[] {
    return [...this.alertHistory];
  }

  /**
   * Mengambil seluruh riwayat warning aktif
   */
  public getWarningHistory(): PineWarningRecord[] {
    return [...this.warningHistory];
  }

  /**
   * Membersihkan hanya riwayat alert indikator (mempertahankan riwayat warning konsol)
   */
  public clearAlertHistory(): void {
    this.alertHistory = [];
    this.notifyChange();
  }

  /**
   * Membersihkan seluruh riwayat alert dan warning
   */
  public clearHistory(): void {
    this.alertHistory = [];
    this.warningHistory = [];
    this.notifyChange();
  }

  /**
   * Berlangganan event alert baru
   */
  public onAlert(listener: (alert: PineAlertRecord) => void): () => void {
    this.alertSubscribers.add(listener);
    return () => {
      this.alertSubscribers.delete(listener);
    };
  }

  /**
   * Berlangganan event runtime warning baru
   */
  public onWarning(listener: (warning: PineWarningRecord) => void): () => void {
    this.warningSubscribers.add(listener);
    return () => {
      this.warningSubscribers.delete(listener);
    };
  }

  /**
   * Berlangganan perubahan state bridge (alert baru, mute, hapus indikator, atau clear riwayat)
   */
  public onChange(listener: () => void): () => void {
    this.changeSubscribers.add(listener);
    return () => {
      this.changeSubscribers.delete(listener);
    };
  }

  private notifyChange(): void {
    for (const sub of this.changeSubscribers) {
      try {
        sub();
      } catch (err) {
        console.warn('[PineAlertBridge] Kesalahan pada change subscriber:', err);
      }
    }
  }
}

// Instance singleton utama untuk aplikasi
export const pineAlertBridge = new PineAlertBridge();
