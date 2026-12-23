// Modul Telemetri Real-Time Trawangan: Memantau FPS, Latensi Jaringan, dan Penggunaan RAM Nyata
// Menggunakan visibility-aware timers, burst FPS sampling, dan bypass ping saat WebSocket sehat.
import type { TelemetryData } from '../types/telemetry';
import { universalFetch } from './httpClient';
import { createVisibilityObserver, unrefTimer } from '../utils/timerHelpers';

export type { TelemetryData };

export type TelemetryListener = (data: TelemetryData) => void;

interface ProcessMemoryResult {
  working_set_bytes: number;
  private_bytes: number;
}

type TauriInvokeFn = <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

const FPS_BURST_DURATION_MS = 600;
const FPS_IDLE_GAP_MS = 2400;
const FPS_INTERACTION_HOLD_MS = 2000;
const DEFAULT_PING_INTERVAL_MS = 12_000;
const SLOW_PROVIDER_PING_INTERVAL_MS = 30_000;
const MEMORY_INTERVAL_MS = 6_000;
const STREAM_FRESH_BYPASS_MS = 10_000;

export class TelemetryService {
  private listeners = new Set<TelemetryListener>();

  private state: TelemetryData = {
    fps: 60,
    latencyMs: null,
    memoryMb: null,
    jsHeapMb: null,
    nativeProcessMb: null,
    packetDrops: 0,
    providerName: 'Binance',
    isOnline: true
  };

  private isRunning = false;
  private isPausedByVisibility = false;
  private activeProviderId = 'binance';
  private pingInFlight = false;
  private lastInteractionAt = 0;
  private lastStreamActivityAt = new Map<string, number>();
  private cachedInvoke: TauriInvokeFn | null = null;

  // Loop & Timer Handles
  private rafId: number | null = null;
  private fpsBurstTimer: ReturnType<typeof setTimeout> | null = null;
  private frameCount = 0;
  private fpsWindowStart = 0;

  private pingTimer: ReturnType<typeof setTimeout> | null = null;
  private memoryTimer: ReturnType<typeof setInterval> | null = null;

  private readonly visibilityObserver = createVisibilityObserver((hidden) => {
    if (!this.isRunning) return;
    if (hidden) {
      this.pauseLoops();
      return;
    }
    this.resumeLoops();
  });

  constructor() {
    // Inisialisasi awal
  }

  public getSnapshot(): TelemetryData {
    return { ...this.state };
  }

  public subscribe(listener: TelemetryListener): () => void {
    this.listeners.add(listener);
    // Langsung kirim snapshot terkini ke subscriber baru
    listener(this.getSnapshot());

    if (!this.isRunning && typeof window !== 'undefined') {
      this.start();
    }

    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) {
        this.stop();
      }
    };
  }

  public setActiveProvider(providerId: string): void {
    this.activeProviderId = providerId;
    this.state.providerName = this.getProviderDisplayName(providerId);
    this.notify();
    // Segera ukur ping untuk provider baru, lalu jadwalkan timer berikutnya setelah request selesai
    if (this.isRunning && !this.isPausedByVisibility) {
      if (this.pingTimer !== null) {
        clearTimeout(this.pingTimer);
        this.pingTimer = null;
      }
      this.measurePing()
        .catch(() => {})
        .finally(() => {
          this.scheduleNextPing();
        });
    }
  }

  /**
   * Menandai adanya interaksi pan/zoom/drag agar sampler FPS menjaga rAF tetap aktif selama 2 detik.
   */
  public notifyInteraction(): void {
    this.lastInteractionAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (this.isRunning && !this.isPausedByVisibility && this.rafId === null) {
      this.clearFpsBurstTimer();
      this.startFpsBurst();
    }
  }

  /**
   * Mencatat aktivitas frame stream WebSocket/polling sehat agar ping REST periodik dapat dilewati.
   */
  public reportStreamActivity(providerId: string): void {
    const key = (providerId || this.activeProviderId).toLowerCase();
    this.lastStreamActivityAt.set(key, Date.now());
  }

  public hasActiveTimers(): boolean {
    return (
      this.rafId !== null ||
      this.fpsBurstTimer !== null ||
      this.pingTimer !== null ||
      this.memoryTimer !== null
    );
  }

  public start(): void {
    if (this.isRunning) return;
    this.isRunning = true;

    if (typeof window === 'undefined') return;

    this.visibilityObserver.bind();

    if (typeof document !== 'undefined' && document.hidden) {
      this.isPausedByVisibility = true;
      return;
    }

    this.startLoops();
  }

  public stop(): void {
    this.isRunning = false;
    this.isPausedByVisibility = false;
    this.visibilityObserver.unbind();
    this.clearLoopHandles();
  }

  private pauseLoops(): void {
    this.isPausedByVisibility = true;
    this.clearLoopHandles();
  }

  private resumeLoops(): void {
    if (!this.isRunning) return;
    this.isPausedByVisibility = false;
    this.startLoops();
  }

  private startLoops(): void {
    this.clearLoopHandles();

    // 1. Jalankan burst sampler FPS real-time
    this.startFpsBurst();

    // 2. Jalankan polling pengukuran latensi jaringan adaptif (anti-overlap)
    this.measurePing({ allowStreamBypass: true })
      .catch(() => {})
      .finally(() => {
        this.scheduleNextPing();
      });

    // 3. Jalankan polling pengukuran memori RAM (6 detik)
    this.measureMemory().catch(() => {});
    this.memoryTimer = setInterval(() => {
      if (!this.isRunning || this.isPausedByVisibility) return;
      this.measureMemory().catch(() => {});
    }, MEMORY_INTERVAL_MS);
    unrefTimer(this.memoryTimer);
  }

  private clearFpsBurstTimer(): void {
    if (this.fpsBurstTimer !== null) {
      clearTimeout(this.fpsBurstTimer);
      this.fpsBurstTimer = null;
    }
  }

  private clearLoopHandles(): void {
    if (this.rafId !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    this.clearFpsBurstTimer();

    if (this.pingTimer !== null) {
      clearTimeout(this.pingTimer);
      this.pingTimer = null;
    }

    if (this.memoryTimer !== null) {
      clearInterval(this.memoryTimer);
      this.memoryTimer = null;
    }
  }

  private getPingIntervalMs(providerId: string): number {
    const normalized = (providerId || '').toLowerCase();
    if (normalized === 'dukascopy' || normalized === 'bitunix-cfd' || normalized === 'yahoo') {
      return SLOW_PROVIDER_PING_INTERVAL_MS;
    }
    return DEFAULT_PING_INTERVAL_MS;
  }

  private scheduleNextPing(): void {
    if (!this.isRunning || this.isPausedByVisibility) return;
    if (this.pingTimer !== null) {
      clearTimeout(this.pingTimer);
      this.pingTimer = null;
    }
    const delayMs = this.getPingIntervalMs(this.activeProviderId);
    this.pingTimer = setTimeout(() => {
      this.pingTimer = null;
      if (!this.isRunning || this.isPausedByVisibility) return;
      this.measurePing({ allowStreamBypass: true })
        .catch(() => {})
        .finally(() => {
          this.scheduleNextPing();
        });
    }, delayMs);
    unrefTimer(this.pingTimer);
  }

  // ─── Kalkulator FPS Burst Sampling via requestAnimationFrame ───

  private startFpsBurst(): void {
    if (typeof requestAnimationFrame === 'undefined') return;
    if (!this.isRunning || this.isPausedByVisibility) return;

    this.frameCount = 0;
    this.fpsWindowStart = performance.now();

    const tick = (now: number) => {
      if (!this.isRunning || this.isPausedByVisibility) {
        this.rafId = null;
        return;
      }

      this.frameCount++;
      const elapsed = now - this.fpsWindowStart;

      // Hitung ulang FPS setiap 600ms
      if (elapsed >= FPS_BURST_DURATION_MS) {
        const measuredFps = Math.round((this.frameCount * 1000) / elapsed);
        // Batasi rentang wajar (misal 1 - 360 FPS)
        const clampedFps = Math.max(1, Math.min(360, measuredFps));

        if (this.state.fps !== clampedFps) {
          this.state.fps = clampedFps;
          this.notify();
        }

        this.frameCount = 0;
        this.fpsWindowStart = now;

        // Jika tidak ada interaksi aktif dalam 2 detik terakhir, jeda rAF selama 2.4 detik
        if (now - this.lastInteractionAt > FPS_INTERACTION_HOLD_MS) {
          this.rafId = null;
          this.clearFpsBurstTimer();
          this.fpsBurstTimer = setTimeout(() => {
            this.fpsBurstTimer = null;
            this.startFpsBurst();
          }, FPS_IDLE_GAP_MS);
          unrefTimer(this.fpsBurstTimer);
          return;
        }
      }

      this.rafId = requestAnimationFrame(tick);
    };

    this.rafId = requestAnimationFrame(tick);
  }

  // ─── Pengukur Latensi Jaringan (Ping RTT) Real-Time ───

  public async measurePing(options?: { allowStreamBypass?: boolean }): Promise<void> {
    if (this.pingInFlight) return;

    const normalizedProvider = (this.activeProviderId || '').toLowerCase();
    if (options?.allowStreamBypass) {
      const lastActivity = this.lastStreamActivityAt.get(normalizedProvider) ?? 0;
      if (lastActivity > 0 && Date.now() - lastActivity < STREAM_FRESH_BYPASS_MS) {
        if (!this.state.isOnline) {
          this.state.isOnline = true;
          this.notify();
        }
        return;
      }
    }

    this.pingInFlight = true;
    const target = this.getPingTarget(this.activeProviderId);
    const start = typeof performance !== 'undefined' ? performance.now() : Date.now();

    try {
      const res = await universalFetch(target.url, {
        method: target.method,
        body: target.body,
        timeoutMs: 3500,
      });

      const end = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const elapsed = Math.max(1, Math.round(end - start));

      // Jika server merespons (baik 200 maupun kode status lain asalkan server reachable)
      this.state.latencyMs = elapsed;
      this.state.isOnline = res.ok || res.status > 0;
      this.notify();
    } catch {
      // Gagal ping / timeout / offline
      this.state.packetDrops += 1;
      this.state.latencyMs = null;
      this.state.isOnline = false;
      this.notify();
    } finally {
      this.pingInFlight = false;
    }
  }

  // ─── Pengukur Memori RAM Real-Time ───

  public async measureMemory(): Promise<void> {
    let jsHeap: number | null = null;
    let nativeProcess: number | null = null;

    // 1. Periksa Webview Chromium heap
    if (typeof performance !== 'undefined' && (performance as any).memory) {
      const mem = (performance as any).memory;
      if (typeof mem.usedJSHeapSize === 'number') {
        jsHeap = Math.round((mem.usedJSHeapSize / (1024 * 1024)) * 10) / 10;
      }
    }

    // 2. Jika di Tauri desktop, baca memori proses via Tauri IPC (cache referensi invoke bertipe ketat)
    if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
      try {
        if (!this.cachedInvoke) {
          const core = await import('@tauri-apps/api/core');
          this.cachedInvoke = core.invoke;
        }
        const procMem = await this.cachedInvoke<ProcessMemoryResult>('get_process_memory');
        if (procMem && procMem.working_set_bytes > 0) {
          nativeProcess = Math.round((procMem.working_set_bytes / (1024 * 1024)) * 10) / 10;
        }
      } catch (err) {
        console.warn('[TelemetryService] Gagal memanggil get_process_memory:', err);
      }
    }

    this.state.jsHeapMb = jsHeap;
    this.state.nativeProcessMb = nativeProcess;

    if (nativeProcess !== null) {
      this.state.memoryMb = nativeProcess;
    } else if (jsHeap !== null) {
      this.state.memoryMb = jsHeap;
    }

    this.notify();
  }

  private notify(): void {
    const snapshot = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }

  private getPingTarget(providerId: string): { url: string; method?: 'GET' | 'POST'; body?: string } {
    if (providerId === 'indodax') {
      return { url: 'https://indodax.com/api/ticker/btc_idr' };
    }
    if (providerId === 'bitunix') {
      return { url: 'https://fapi.bitunix.com/api/v1/futures/market/tickers?symbols=BTCUSDT' };
    }
    if (providerId === 'bitunix-cfd') {
      return {
        url: 'https://api.bitunix.com/b/cfd-kline/api/protected/v1/agg/realtime?end=0&interval=15min&limit=1&symbol=EURUSD&price_type=bid',
      };
    }
    if (providerId === 'bybit') {
      return { url: 'https://api.bybit.com/v5/market/time' };
    }
    if (providerId === 'hyperliquid') {
      return {
        url: 'https://api.hyperliquid.xyz/info',
        method: 'POST',
        body: '{"type":"meta"}',
      };
    }
    if (providerId === 'coinbase') {
      return { url: 'https://api.exchange.coinbase.com/time' };
    }
    if (providerId === 'yahoo') {
      return { url: 'https://query1.finance.yahoo.com/v8/finance/chart/GC=F?interval=1d&range=1d' };
    }
    if (providerId === 'dukascopy') {
      return { url: 'https://datafeed.dukascopy.com/datafeed/EURUSD/2024/00/02/BID_candles_day_1.bi5' };
    }
    if (providerId === 'mt5') {
      return { url: 'http://127.0.0.1:15555/health' };
    }
    // Default: Binance spot ping endpoint yang sangat ringan dan cepat
    return { url: 'https://api.binance.com/api/v3/ping' };
  }

  private getProviderDisplayName(providerId: string): string {
    switch (providerId) {
      case 'binance':
        return 'Binance';
      case 'indodax':
        return 'Indodax';
      case 'bitunix':
        return 'Bitunix';
      case 'bitunix-cfd':
        return 'Bitunix CFD';
      case 'bybit':
        return 'Bybit';
      case 'hyperliquid':
        return 'Hyperliquid';
      case 'coinbase':
        return 'Coinbase';
      case 'yahoo':
        return 'Yahoo Finance';
      case 'dukascopy':
        return 'Dukascopy Bank';
      case 'mt5':
        return 'MetaTrader 5';
      case 'macro':
        return 'Macro Index';
      default:
        return 'Custom Feed';
    }
  }
}

export const telemetryService = new TelemetryService();
