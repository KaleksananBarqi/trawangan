import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DiagnosticLogService,
  formatDiagnosticError,
  sanitizeDiagnosticContext,
  sanitizeDiagnosticText,
} from '../src/lib/services/diagnosticLogService';

describe('DiagnosticLogService', () => {
  test('menyerap log, menyertakan konteks & breadcrumbs pada error, dan menjaga batas ring buffer', () => {
    let now = 1_700_000_000_000;
    const svc = new DiagnosticLogService({
      isTauriFn: () => false,
      nowFn: () => now,
      appVersion: '0.65.1',
    });

    svc.setContextProvider(() => ({
      symbol: 'MT5:XAUUSD',
      providerId: 'mt5',
      timeframe: '15m',
      brokerId: 'mt5',
    }));

    svc.recordBreadcrumb('ui.click', 'button.prot-badge-btn');
    now += 200;
    svc.recordBreadcrumb('broker.modal', 'open ticket=1001');
    now += 200;

    const entry = svc.logError(new Error('effect_update_depth_exceeded'), 'runtime');

    assert.equal(entry.level, 'error');
    assert.equal(entry.source, 'runtime');
    assert.equal(entry.message, 'effect_update_depth_exceeded');
    assert.ok(entry.stack?.includes('effect_update_depth_exceeded'));
    assert.equal(entry.context?.symbol, 'MT5:XAUUSD');
    assert.equal(entry.context?.appVersion, '0.65.1');
    assert.equal(entry.breadcrumbs?.length, 2);
    assert.ok(entry.breadcrumbs?.[0].includes('button.prot-badge-btn'));
    // Pastikan tidak menggunakan em dash (DESIGN.md)
    assert.ok(!entry.breadcrumbs?.[0].includes('\u2014'));

    // Uji batas ring buffer (MAX_ENTRIES = 250)
    for (let i = 0; i < 270; i++) {
      now += 2000;
      svc.log({ level: 'info', source: 'app', message: `event-${i}` });
    }
    const snap = svc.getSnapshot();
    assert.equal(snap.entries.length, 250);
    assert.equal(snap.entries[snap.entries.length - 1].message, 'event-269');
  });

  test('deduplikasi error berulang dalam 1 detik dan menyinkronkan hitungan (xN) ke pendingFlush', async () => {
    let now = 1_700_000_100_000;
    const flushedBatches: Array<Array<{ message: string }>> = [];
    const svc = new DiagnosticLogService({
      isTauriFn: () => true,
      invokeFn: async <T>(_cmd: string, args?: Record<string, unknown>): Promise<T> => {
        const entries = (args?.entries as Array<{ message: string }>) ?? [];
        flushedBatches.push(entries);
        return entries.length as T;
      },
      nowFn: () => now,
    });

    svc.log({ level: 'error', source: 'runtime', message: 'loop error' });
    now += 100;
    svc.log({ level: 'error', source: 'runtime', message: 'loop error' });
    now += 100;
    const updated = svc.log({ level: 'error', source: 'runtime', message: 'loop error' });

    const snap = svc.getSnapshot();
    assert.equal(snap.entries.length, 1);
    assert.equal(updated.count, 3);
    assert.equal(snap.errorCount, 3);

    await svc.flushToBackend();
    assert.equal(flushedBatches.length, 1);
    assert.equal(flushedBatches[0].length, 1);
    assert.equal(flushedBatches[0][0].message, 'loop error (x3)');
  });

  test('menyerap log early-boot dari window.__trawanganEarlyLogs dengan mempertahankan timestamp asli', () => {
    const prevWindow = (globalThis as Record<string, unknown>).window;
    const earlyTimestamp = '2026-12-04T08:00:00.000Z';
    (globalThis as Record<string, unknown>).window = {
      __trawanganEarlyLogs: [
        {
          timestamp: earlyTimestamp,
          level: 'error',
          source: 'console',
          message: 'Early boot console failure',
          stack: 'Error: Early boot console failure\n  at boot (app.html:12)',
        },
      ],
    };

    try {
      const svc = new DiagnosticLogService({ isTauriFn: () => false });
      const count = svc.ingestEarlyBootLogs();
      assert.equal(count, 1);
      const snap = svc.getSnapshot();
      assert.equal(snap.entries.length, 1);
      assert.equal(snap.entries[0].timestamp, earlyTimestamp);
      assert.equal(snap.entries[0].source, 'console');
      assert.equal(snap.entries[0].message, 'Early boot console failure');
      assert.equal(
        ((globalThis as Record<string, unknown>).window as { __trawanganEarlyLogs: unknown[] })
          .__trawanganEarlyLogs.length,
        0
      );
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as Record<string, unknown>).window;
      } else {
        (globalThis as Record<string, unknown>).window = prevWindow;
      }
    }
  });

  test('menyaring field dan token sensitif sebelum masuk ke log atau paket diagnostik', () => {
    const cleanText = sanitizeDiagnosticText('Gagal auth api_key=SECRET123 Bearer tok_abc999');
    assert.ok(!cleanText.includes('SECRET123'));
    assert.ok(!cleanText.includes('tok_abc999'));
    assert.ok(cleanText.includes('[REDACTED]'));

    const cleanCtx = sanitizeDiagnosticContext({
      symbol: 'BTCUSDT',
      apiSecret: 'rahasia-super',
      localToken: 'trawangan-mt5-local',
    });
    assert.equal(cleanCtx?.symbol, 'BTCUSDT');
    assert.equal((cleanCtx as Record<string, string>)?.apiSecret, '[REDACTED]');
    assert.equal((cleanCtx as Record<string, string>)?.localToken, '[REDACTED]');
  });

  test('mengirim batch log error ke backend IPC Tauri dan menyusun paket diagnostik', async () => {
    const calls: Array<{ cmd: string; args?: Record<string, unknown> }> = [];
    const svc = new DiagnosticLogService({
      isTauriFn: () => true,
      invokeFn: async <T>(cmd: string, args?: Record<string, unknown>): Promise<T> => {
        calls.push({ cmd, args });
        return 1 as T;
      },
      appVersion: '0.65.1',
    });

    svc.recordBreadcrumb('ui.click', 'button.prot-badge-btn');
    svc.logError(new Error('Simulasi crash modal proteksi'), 'runtime');

    const flushed = await svc.flushToBackend();
    assert.equal(flushed, 1);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].cmd, 'append_diagnostic_logs');
    const sentEntries = calls[0].args?.entries as Array<{ message: string; level: string }>;
    assert.equal(sentEntries[0].level, 'error');
    assert.ok(sentEntries[0].message.includes('Simulasi crash modal proteksi'));

    const bundle = svc.buildDiagnosticBundle();
    assert.ok(bundle.includes('=== trawangan diagnostic bundle ==='));
    assert.ok(bundle.includes('Simulasi crash modal proteksi'));
    assert.ok(bundle.includes('button.prot-badge-btn'));
  });

  test('formatDiagnosticError menangani Error, object, dan string kosong dengan aman', () => {
    assert.equal(formatDiagnosticError(null, 'fallback').message, 'fallback');
    assert.equal(formatDiagnosticError('  pesan polos  ').message, 'pesan polos');
    const objRes = formatDiagnosticError({ message: 'obj err', stack: 'at line 1' });
    assert.equal(objRes.message, 'obj err');
    assert.equal(objRes.stack, 'at line 1');
  });
});
