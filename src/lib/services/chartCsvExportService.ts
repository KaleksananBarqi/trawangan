import type { Candle } from '../types/market';
import type { SaveSnapshotResult } from './chartSnapshotService';
import { isTauriEnvironment } from '../utils/tauriEnv';

/**
 * Menyaring dan menormalkan array candle mentah menjadi entri OHLCV valid.
 */
export function normalizeValidCandles(rawBars: ReadonlyArray<any>): Candle[] {
  if (!Array.isArray(rawBars) || rawBars.length === 0) {
    return [];
  }

  return rawBars
    .filter(
      (b) =>
        b &&
        typeof b.time === 'number' &&
        Number.isFinite(b.time) &&
        typeof b.open === 'number' &&
        typeof b.high === 'number' &&
        typeof b.low === 'number' &&
        typeof b.close === 'number'
    )
    .map((b) => ({
      time: b.time,
      open: b.open,
      high: b.high,
      low: b.low,
      close: b.close,
      volume: typeof b.volume === 'number' && Number.isFinite(b.volume) ? b.volume : 0,
    }));
}

/**
 * Mengubah array bar OHLCV menjadi string CSV terurut kronologis.
 */
export function buildOhlcvCsv(candles: ReadonlyArray<Candle>): string {
  const header = 'time_iso,timestamp_ms,open,high,low,close,volume';
  const valid = normalizeValidCandles(candles).sort((a, b) => a.time - b.time);
  if (valid.length === 0) {
    return `${header}\n`;
  }

  const rows = valid.map((c) => {
    const iso = new Date(c.time).toISOString();
    return `${iso},${c.time},${c.open},${c.high},${c.low},${c.close},${c.volume ?? 0}`;
  });

  return `${header}\n${rows.join('\n')}\n`;
}

/**
 * Membuat nama file CSV yang aman dari karakter spesial simbol/provider.
 */
export function buildCsvFilename(symbol: string, timeframe: string, providerId?: string): string {
  const sanitize = (val: string) =>
    val
      .replace(/^.*:/, '')
      .replace(/[^A-Za-z0-9._-]+/g, '_')
      .replace(/^_+|_+$/g, '');

  const cleanSym = sanitize(symbol || 'chart') || 'chart';
  const cleanTf = sanitize(timeframe || 'tf') || 'tf';
  const cleanProv = providerId ? sanitize(providerId) : '';
  const dateStamp = new Date().toISOString().slice(0, 10);

  const parts = ['trawangan', cleanProv, cleanSym, cleanTf, dateStamp].filter(Boolean);
  return `${parts.join('_')}.csv`;
}

/**
 * Menyimpan string CSV ke sistem berkas lokal (via Tauri IPC) dengan fallback unduhan browser.
 */
export async function saveCsvToFile(
  csvContent: string,
  filename: string,
  customDirectory?: string
): Promise<SaveSnapshotResult> {
  if (isTauriEnvironment()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const bytes = new TextEncoder().encode(csvContent);
      const savedPath = await invoke<string>('save_snapshot_file', {
        directory: customDirectory && customDirectory.trim().length > 0 ? customDirectory.trim() : null,
        filename,
        bytes,
        base64Data: null,
      });
      return { success: true, filePath: savedPath, isFallback: false };
    } catch (err) {
      console.warn('[CSV Export] Gagal menyimpan via Tauri command, beralih ke unduhan browser:', err);
    }
  }

  if (typeof document !== 'undefined' && typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  return {
    success: true,
    filePath: `Downloads/${filename}`,
    isFallback: true,
  };
}
