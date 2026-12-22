// Layanan Jam UI Terpusat (Single 1Hz Interval + Visibility-Aware)
// Mengonsolidasikan timer detik/menit di StatusBar, pill sesi, kalender event, dan countdown funding.
import { createVisibilityObserver, unrefTimer } from '../utils/timerHelpers';

export type ClockListener = (nowMs: number) => void;

const SECOND_INTERVAL_MS = 1000;
const MINUTE_INTERVAL_MS = 60_000;

export class UiClockService {
  private secondListeners = new Set<ClockListener>();
  private minuteListeners = new Set<ClockListener>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastMinuteEmitMs = 0;

  private readonly visibilityObserver = createVisibilityObserver((hidden) => {
    if (hidden) {
      this.stopTimer();
      return;
    }
    this.emitTick(true);
    this.ensureTimerState();
  });

  public subscribeSecond(cb: ClockListener): () => void {
    this.secondListeners.add(cb);
    this.visibilityObserver.bind();
    this.ensureTimerState();
    return () => {
      this.secondListeners.delete(cb);
      this.ensureTimerState();
    };
  }

  public subscribeMinute(cb: ClockListener): () => void {
    this.minuteListeners.add(cb);
    this.visibilityObserver.bind();
    this.ensureTimerState();
    return () => {
      this.minuteListeners.delete(cb);
      this.ensureTimerState();
    };
  }

  public hasActiveTimer(): boolean {
    return this.timer !== null;
  }

  public getSubscriberCount(): { second: number; minute: number } {
    return {
      second: this.secondListeners.size,
      minute: this.minuteListeners.size,
    };
  }

  public reset(): void {
    this.secondListeners.clear();
    this.minuteListeners.clear();
    this.lastMinuteEmitMs = 0;
    this.stopTimer();
    this.visibilityObserver.unbind();
  }

  private isHidden(): boolean {
    return typeof document !== 'undefined' && Boolean(document.hidden);
  }

  private ensureTimerState(): void {
    const total = this.secondListeners.size + this.minuteListeners.size;
    if (total === 0) {
      this.stopTimer();
      this.visibilityObserver.unbind();
      return;
    }
    if (this.isHidden()) {
      this.stopTimer();
      return;
    }
    if (this.timer === null) {
      this.lastMinuteEmitMs = Date.now();
      this.timer = setInterval(() => {
        this.emitTick(false);
      }, SECOND_INTERVAL_MS);
      unrefTimer(this.timer);
    }
  }

  private stopTimer(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private emitTick(forceMinute: boolean): void {
    const nowMs = Date.now();
    for (const cb of this.secondListeners) {
      cb(nowMs);
    }
    if (
      this.minuteListeners.size > 0 &&
      (forceMinute || nowMs - this.lastMinuteEmitMs >= MINUTE_INTERVAL_MS)
    ) {
      this.lastMinuteEmitMs = nowMs;
      for (const cb of this.minuteListeners) {
        cb(nowMs);
      }
    }
  }
}

export const uiClockService = new UiClockService();
