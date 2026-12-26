import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cancelPendingCloudRelaySync,
  filterHorizontalActiveAlerts,
  isCloudRelayAutoSyncHeld,
  isValidCloudRelayConfig,
  normalizeWorkerBaseUrl,
  pullTriggeredStatusFromRelay,
  resetCloudRelaySyncState,
  runStartupPullBeforeAutoSync,
  syncHorizontalAlertsToRelay,
  testCloudRelayConnection,
  type CloudRelayFetchFn,
} from '../src/lib/services/cloudAlertRelayService';
import type { PriceAlert } from '../src/lib/types/market';
import { alertService } from '../src/lib/services/alertService';

const baseConfig = {
  cloudRelayEnabled: true,
  cloudRelayWorkerUrl: 'https://relay.example.workers.dev/',
  cloudRelaySecret: 'rahasia-super-aman',
};

function makeAlert(overrides: Partial<PriceAlert> = {}): PriceAlert {
  return {
    id: overrides.id || 'alt_1',
    symbol: overrides.symbol || 'BTCUSDT',
    providerId: overrides.providerId || 'binance',
    targetPrice: overrides.targetPrice ?? 95000,
    condition: overrides.condition || 'crossing_up',
    frequency: overrides.frequency || 'once',
    label: overrides.label || 'Breakout',
    active: overrides.active ?? true,
    triggered: overrides.triggered ?? false,
    createdAt: overrides.createdAt ?? 1700000000000,
    ...overrides,
  };
}

describe('cloudAlertRelayService (WS2B)', () => {
  test('normalizeWorkerBaseUrl & isValidCloudRelayConfig memvalidasi URL dan secret', () => {
    assert.equal(normalizeWorkerBaseUrl('https://relay.example.workers.dev///'), 'https://relay.example.workers.dev');
    assert.equal(normalizeWorkerBaseUrl('http://localhost:8787/'), 'http://localhost:8787');
    assert.equal(normalizeWorkerBaseUrl('http://evil.example.com'), '');
    assert.equal(normalizeWorkerBaseUrl('bukan-url'), '');

    assert.equal(isValidCloudRelayConfig({ cloudRelayEnabled: false, cloudRelayWorkerUrl: 'https://relay.example.workers.dev', cloudRelaySecret: 'abc' }), false);
    assert.equal(isValidCloudRelayConfig({ cloudRelayEnabled: true, cloudRelayWorkerUrl: '', cloudRelaySecret: 'abc' }), false);
    assert.equal(isValidCloudRelayConfig({ cloudRelayEnabled: true, cloudRelayWorkerUrl: 'https://relay.example.workers.dev', cloudRelaySecret: '' }), false);
    assert.equal(isValidCloudRelayConfig(baseConfig), true);
  });

  test('filterHorizontalActiveAlerts menyaring trendline, pine_alert, alert nonaktif, dan alert triggered', () => {
    const filtered = filterHorizontalActiveAlerts([
      makeAlert({ id: 'keep_1', alertKind: 'price' }),
      makeAlert({ id: 'keep_2' }),
      makeAlert({ id: 'drop_trend', alertKind: 'trendline' }),
      makeAlert({ id: 'drop_pine', planRole: 'pine_alert' }),
      makeAlert({ id: 'drop_paused', active: false }),
      makeAlert({ id: 'drop_triggered', triggered: true }),
    ]);

    assert.deepEqual(
      filtered.map((a) => a.id),
      ['keep_1', 'keep_2']
    );
  });

  test('syncHorizontalAlertsToRelay melakukan debounce 1500ms, mengirim Authorization Bearer, dan hanya menyinkronkan alert horizontal aktif', async () => {
    const calls: Array<{ url: string; method?: string; auth?: string; body?: string }> = [];
    const mockFetch: CloudRelayFetchFn = async (url, opts) => {
      calls.push({
        url,
        method: opts?.method,
        auth: opts?.headers?.Authorization,
        body: opts?.body,
      });
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
        text: async () => JSON.stringify({ ok: true, syncedCount: 1, lastSyncAt: 1700000010000 }),
        json: async <T = any>() => ({ ok: true, syncedCount: 1, lastSyncAt: 1700000010000 }) as T,
      };
    };

    try {
      const p1 = syncHorizontalAlertsToRelay(
        [makeAlert({ id: 'a1' })],
        baseConfig,
        { debounceMs: 80, fetchImpl: mockFetch }
      );
      const p2 = syncHorizontalAlertsToRelay(
        [makeAlert({ id: 'a2' }), makeAlert({ id: 'trend_1', alertKind: 'trendline' })],
        baseConfig,
        { debounceMs: 80, fetchImpl: mockFetch }
      );

      const [r1, r2] = await Promise.all([p1, p2]);
      assert.equal(calls.length, 1, 'Pemanggilan beruntun harus di-debounce menjadi satu PUT /alerts');
      assert.equal(calls[0].url, 'https://relay.example.workers.dev/alerts');
      assert.equal(calls[0].method, 'PUT');
      assert.equal(calls[0].auth, 'Bearer rahasia-super-aman');
      const sentPayload = JSON.parse(calls[0].body || '{}');
      assert.equal(sentPayload.alerts.length, 1);
      assert.equal(sentPayload.alerts[0].id, 'a2');
      assert.equal(r1.ok, true);
      assert.equal(r2.ok, true);
    } finally {
      cancelPendingCloudRelaySync();
    }
  });

  test('testCloudRelayConnection memanggil GET /health dan opsional POST /test', async () => {
    const visited: string[] = [];
    const mockFetch: CloudRelayFetchFn = async (url, opts) => {
      visited.push(`${opts?.method || 'GET'} ${url}`);
      if (url.endsWith('/health')) {
        return {
          ok: true,
          status: 200,
          statusText: 'OK',
          text: async () => JSON.stringify({ ok: true, activeCount: 3, version: '1.0.0', lastCronAt: 1700000000000 }),
          json: async <T = any>() => ({ ok: true, activeCount: 3, version: '1.0.0', lastCronAt: 1700000000000 }) as T,
        };
      }
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
        text: async () => JSON.stringify({ ok: true, results: { telegram: 'ok' } }),
        json: async <T = any>() => ({ ok: true, results: { telegram: 'ok' } }) as T,
      };
    };

    const res = await testCloudRelayConnection(baseConfig, { sendTestNotification: true, fetchImpl: mockFetch });
    assert.equal(res.ok, true);
    assert.equal(res.activeCount, 3);
    assert.equal(res.testSent, true);
    assert.deepEqual(visited, [
      'GET https://relay.example.workers.dev/health',
      'POST https://relay.example.workers.dev/test',
    ]);
  });

  test('pullTriggeredStatusFromRelay memperbarui status alert lokal yang sudah terpicu di cloud', async () => {
    const created = await alertService.addAlert({
      symbol: 'ETHUSDT',
      providerId: 'binance',
      targetPrice: 3500,
      condition: 'crossing_up',
      frequency: 'once',
      label: 'Cloud Test Alert',
    });

    const mockFetch: CloudRelayFetchFn = async (url, opts) => {
      assert.equal(opts?.headers?.Authorization, 'Bearer rahasia-super-aman');
      assert.equal(url, 'https://relay.example.workers.dev/status');
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
        text: async () =>
          JSON.stringify({
            ok: true,
            triggered: [
              {
                id: created.id,
                symbol: 'ETHUSDT',
                triggered: true,
                triggeredAt: 1731661234567,
                triggeredPrice: 3512.5,
              },
            ],
          }),
        json: async <T = any>() =>
          ({
            ok: true,
            triggered: [
              {
                id: created.id,
                symbol: 'ETHUSDT',
                triggered: true,
                triggeredAt: 1731661234567,
                triggeredPrice: 3512.5,
              },
            ],
          }) as T,
      };
    };

    try {
      const pullRes = await pullTriggeredStatusFromRelay(
        baseConfig,
        (statuses) => alertService.applyExternalTriggerStatuses(statuses),
        mockFetch
      );
      assert.equal(pullRes.ok, true);
      assert.equal(pullRes.updatedCount, 1);

      const updatedLocal = alertService.getAlerts().find((a) => a.id === created.id);
      assert.ok(updatedLocal);
      assert.equal(updatedLocal.triggered, true);
      assert.equal(updatedLocal.active, false);
      assert.equal(updatedLocal.triggeredPrice, 3512.5);
      assert.equal(updatedLocal.triggeredAt, 1731661234567);
    } finally {
      await alertService.deleteAlert(created.id);
      resetCloudRelaySyncState();
    }
  });

  test('runStartupPullBeforeAutoSync menahan auto-sync selama pull dan selalu melepas tahanan saat sukses maupun gagal', async () => {
    resetCloudRelaySyncState();
    const seenHeldDuringFetch: boolean[] = [];

    const okFetch: CloudRelayFetchFn = async () => {
      seenHeldDuringFetch.push(isCloudRelayAutoSyncHeld());
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
        text: async () => JSON.stringify({ ok: true, serverNow: 1731669999000, triggered: [] }),
        json: async <T = any>() => ({ ok: true, serverNow: 1731669999000, triggered: [] }) as T,
      };
    };

    try {
      const okRes = await runStartupPullBeforeAutoSync(baseConfig, undefined, okFetch);
      assert.equal(okRes.ok, true);
      assert.equal(okRes.serverNow, 1731669999000);
      assert.deepEqual(seenHeldDuringFetch, [true]);
      assert.equal(isCloudRelayAutoSyncHeld(), false);

      // Pastikan syncedAt hasil pull otomatis diteruskan pada PUT /alerts berikutnya
      let sentBody: any = null;
      const putFetch: CloudRelayFetchFn = async (_url, opts) => {
        sentBody = JSON.parse(opts?.body || '{}');
        return {
          ok: true,
          status: 200,
          statusText: 'OK',
          text: async () => JSON.stringify({ ok: true, syncedCount: 1, lastSyncAt: 1731670000000 }),
          json: async <T = any>() => ({ ok: true, syncedCount: 1, lastSyncAt: 1731670000000 }) as T,
        };
      };
      await syncHorizontalAlertsToRelay([makeAlert({ id: 'sync_after_pull' })], baseConfig, {
        debounceMs: 10,
        ackTriggeredIds: ['ack_1'],
        fetchImpl: putFetch,
      });
      assert.equal(sentBody.syncedAt, 1731669999000);
      assert.deepEqual(sentBody.ackTriggeredIds, ['ack_1']);

      // Simulasi error jaringan saat pull startup -> tahanan tetap wajib dilepas (tidak deadlock)
      const failFetch: CloudRelayFetchFn = async () => {
        seenHeldDuringFetch.push(isCloudRelayAutoSyncHeld());
        throw new Error('Network unreachable');
      };
      const failRes = await runStartupPullBeforeAutoSync(baseConfig, undefined, failFetch);
      assert.equal(failRes.ok, false);
      assert.equal(isCloudRelayAutoSyncHeld(), false);
      assert.deepEqual(seenHeldDuringFetch, [true, true]);
    } finally {
      resetCloudRelaySyncState();
    }
  });
});
