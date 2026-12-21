/**
 * Koordinator skala harga & viewport kanvas grafik (`ChartViewportScaleCoordinator`).
 *
 * Menyatukan pengelolaan `priceScaleCountdown` per sel, `scalePriceOnly` per sel,
 * serta normalisasi state skala harga (`getPriceScaleState` / `mergePriceScaleState`)
 * di satu **seam** kohesif di belakang `ChartSessionController`.
 */

import { DEFAULT_SCALE_PRICE_ONLY } from './chartPriceScalePolicy';

export interface PriceScaleSnapshot {
  scalePriceOnly: boolean;
  countdown?: boolean;
  [key: string]: unknown;
}

/**
 * Mengelola state per-sel untuk `priceScaleCountdown` dan `scalePriceOnly`
 * menggunakan `WeakMap` agar tidak memicu memory leak saat sel grid dihapus (`ADR-0003`).
 */
export class ChartViewportScaleCoordinator {
  private defaultCountdown: boolean;
  private countdownByCell = new WeakMap<any, boolean>();
  private scalePriceOnlyByCell = new WeakMap<any, boolean>();

  constructor(initialCountdown: boolean = false) {
    this.defaultCountdown = Boolean(initialCountdown);
  }

  getDefaultCountdown(): boolean {
    return this.defaultCountdown;
  }

  setDefaultCountdown(enabled: boolean): void {
    this.defaultCountdown = Boolean(enabled);
  }

  seedCell(cell: any): void {
    if (!cell || typeof cell !== 'object') return;
    if (!this.countdownByCell.has(cell)) {
      this.countdownByCell.set(cell, this.defaultCountdown);
    }
    if (!this.scalePriceOnlyByCell.has(cell)) {
      this.scalePriceOnlyByCell.set(cell, DEFAULT_SCALE_PRICE_ONLY);
    }
  }

  hasCountdownForCell(cell?: any): boolean {
    return Boolean(cell && typeof cell === 'object' && this.countdownByCell.has(cell));
  }

  isCountdownEnabledForCell(cell?: any): boolean {
    if (cell && typeof cell === 'object' && this.countdownByCell.has(cell)) {
      return Boolean(this.countdownByCell.get(cell));
    }
    return this.defaultCountdown;
  }

  setCountdownForCell(cell: any, enabled: boolean): void {
    if (cell && typeof cell === 'object') {
      this.countdownByCell.set(cell, Boolean(enabled));
    }
  }

  isScalePriceOnlyEnabled(cell?: any): boolean {
    if (cell && typeof cell === 'object' && this.scalePriceOnlyByCell.has(cell)) {
      return Boolean(this.scalePriceOnlyByCell.get(cell));
    }
    return DEFAULT_SCALE_PRICE_ONLY;
  }

  setScalePriceOnlyForCell(cell: any, enabled: boolean): void {
    if (cell && typeof cell === 'object') {
      this.scalePriceOnlyByCell.set(cell, Boolean(enabled));
    }
  }

  /** Menerapkan nilai `scalePriceOnly` dari patch state eksternal bila valid. */
  syncScalePriceOnlyFromState(cell: any, state: Record<string, unknown> | null | undefined): boolean {
    if (!cell || typeof cell !== 'object' || !state) return false;
    if (typeof state.scalePriceOnly === 'boolean') {
      this.scalePriceOnlyByCell.set(cell, state.scalePriceOnly);
      return true;
    }
    return false;
  }

  /** Memastikan `visibleRange` memiliki batas `from < to` yang finite. */
  isValidVisibleRange(range: unknown): range is { from: number; to: number } {
    if (!range || typeof range !== 'object') return false;
    const r = range as { from?: unknown; to?: unknown };
    return (
      typeof r.from === 'number' &&
      typeof r.to === 'number' &&
      Number.isFinite(r.from) &&
      Number.isFinite(r.to) &&
      r.from < r.to
    );
  }
}
