import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateRelayCondition,
  handleRequest,
  runScheduledCheck,
  timingSafeEqual,
  type KVNamespaceLike,
  type WorkerEnv,
} from './index';

function createMemoryKV(): KVNamespaceLike & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    async get(key: string) {
      return store.get(key) ?? null;
    },
    async put(key: string, value: string) {
      store.set(key, value);
    },
    async delete(key: string) {
      store.delete(key);
    },
  };
}

describe('trawangan-alert-relay Cloudflare Worker', () => {
  test('timingSafeEqual membandingkan string secara konstan dan menolak beda panjang/nilai', () => {
    assert.equal(timingSafeEqual('rahasia-123', 'rahasia-123'), true);
    assert.equal(timingSafeEqual('rahasia-123', 'rahasia-124'), false);
    assert.equal(timingSafeEqual('pendek', 'lebih-panjang'), false);
    assert.equal(timingSafeEqual('', ''), true);
  });

  test('evaluateRelayCondition wajib punya baseline tick pertama untuk crossing/above/below', () => {
    assert.equal(
      evaluateRelayCondition({ condition: 'crossing_up', prevDiff: null, currDiff: 10, hasPrevTick: false }),
      false
    );
    assert.equal(
      evaluateRelayCondition({ condition: 'crossing_down', prevDiff: null, currDiff: -10, hasPrevTick: false }),
      false
    );
    assert.equal(
      evaluateRelayCondition({ condition: 'crossing', prevDiff: null, currDiff: 0, hasPrevTick: false }),
      false
    );
    assert.equal(
      evaluateRelayCondition({ condition: 'above', prevDiff: null, currDiff: 5, hasPrevTick: false }),
      false
    );
    assert.equal(
      evaluateRelayCondition({ condition: 'below', prevDiff: null, currDiff: -5, hasPrevTick: false }),
      false
    );
    assert.equal(
      evaluateRelayCondition({ condition: 'crossing_up', prevDiff: -5, currDiff: 2, hasPrevTick: true }),
      true
    );
    assert.equal(
      evaluateRelayCondition({ condition: 'crossing_down', prevDiff: 5, currDiff: 0, hasPrevTick: true }),
      true
    );
    assert.equal(
      evaluateRelayCondition({ condition: 'greater_than', prevDiff: null, currDiff: 0, hasPrevTick: false }),
      true
    );
    assert.equal(
      evaluateRelayCondition({ condition: 'less_than', prevDiff: null, currDiff: -1, hasPrevTick: false }),
      true
    );
  });

  test('Auth Bearer menolak request tanpa secret atau secret salah dengan HTTP 401 dan mendukung CORS OPTIONS', async () => {
    const env: WorkerEnv = {
      ALERTS_KV: createMemoryKV(),
      RELAY_SECRET: 'super-secret-token',
    };

    const optRes = await handleRequest(new Request('https://relay.test/health', { method: 'OPTIONS' }), env);
    assert.equal(optRes.status, 204);
    assert.equal(optRes.headers.get('Access-Control-Allow-Origin'), '*');

    const noAuth = await handleRequest(new Request('https://relay.test/health'), env);
    assert.equal(noAuth.status, 401);

    const badAuth = await handleRequest(
      new Request('https://relay.test/health', {
        headers: { Authorization: 'Bearer wrong-token' },
      }),
      env
    );
    assert.equal(badAuth.status, 401);

    const okAuth = await handleRequest(
      new Request('https://relay.test/health', {
        headers: { Authorization: 'Bearer super-secret-token' },
      }),
      env
    );
    assert.equal(okAuth.status, 200);
    const body = (await okAuth.json()) as any;
    assert.equal(body.ok, true);
    assert.equal(body.activeCount, 0);
  });

  test('PUT /alerts menyaring hanya horizontal alert aktif dan GET /status mengembalikan status terpicu', async () => {
    const kv = createMemoryKV();
    const env: WorkerEnv = {
      ALERTS_KV: kv,
      RELAY_SECRET: 'my-secret',
    };

    const putRes = await handleRequest(
      new Request('https://relay.test/alerts', {
        method: 'PUT',
        headers: {
          Authorization: 'Bearer my-secret',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          alerts: [
            {
              id: 'a1',
              symbol: 'BTCUSDT',
              providerId: 'binance',
              targetPrice: 95000,
              condition: 'crossing_up',
              frequency: 'once',
              label: 'Breakout 95k',
              active: true,
              triggered: false,
            },
            {
              id: 'a2',
              symbol: 'BTCUSDT',
              providerId: 'binance',
              targetPrice: 95000,
              condition: 'crossing_up',
              frequency: 'once',
              label: 'Trendline diabaikan',
              active: true,
              triggered: false,
              alertKind: 'trendline',
            },
            {
              id: 'a3',
              symbol: 'ETHUSDT',
              providerId: 'binance',
              targetPrice: 3500,
              condition: 'crossing_up',
              frequency: 'once',
              label: 'Pine diabaikan',
              active: true,
              triggered: false,
              planRole: 'pine_alert',
            },
          ],
        }),
      }),
      env
    );
    assert.equal(putRes.status, 200);
    const putBody = (await putRes.json()) as any;
    assert.equal(putBody.syncedCount, 1);

    const statusRes = await handleRequest(
      new Request('https://relay.test/status', {
        headers: { Authorization: 'Bearer my-secret' },
      }),
      env
    );
    assert.equal(statusRes.status, 200);
    const statusBody = (await statusRes.json()) as any;
    assert.equal(statusBody.alerts.length, 1);
    assert.equal(statusBody.alerts[0].id, 'a1');
  });

  test('scheduled() deduplikasi query harga, tidak false-trigger tick 1, trigger sekali untuk once, dan tembak Bitunix Webhook', async () => {
    const kv = createMemoryKV();
    const env: WorkerEnv = {
      ALERTS_KV: kv,
      RELAY_SECRET: 'my-secret',
      BITUNIX_WEBHOOK_URL: 'https://www.bitunix.com/webhook/super-alert/test',
    };

    await handleRequest(
      new Request('https://relay.test/alerts', {
        method: 'PUT',
        headers: {
          Authorization: 'Bearer my-secret',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          alerts: [
            {
              id: 'once_1',
              symbol: 'BTCUSDT',
              providerId: 'binance',
              targetPrice: 95000,
              condition: 'crossing_up',
              frequency: 'once',
              label: 'Breakout',
              active: true,
              triggered: false,
            },
            {
              id: 'once_2',
              symbol: 'BTCUSDT',
              providerId: 'binance',
              targetPrice: 96000,
              condition: 'crossing_up',
              frequency: 'once',
              label: 'Target 96k',
              active: true,
              triggered: false,
            },
          ],
        }),
      }),
      env
    );

    let priceFetchCalls = 0;
    let webhookCalls = 0;
    let currentPrice = 94500;

    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('api.binance.com')) {
        priceFetchCalls++;
        return new Response(JSON.stringify({ symbol: 'BTCUSDT', price: String(currentPrice) }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('bitunix.com/webhook')) {
        webhookCalls++;
        return new Response('{"code":0}', { status: 200 });
      }
      return new Response('Not Found', { status: 404 });
    };

    // Tick 1: baseline 94500 -> tidak boleh trigger
    const r1 = await runScheduledCheck(env, 1000, mockFetch);
    assert.equal(priceFetchCalls, 1, 'Harus deduplikasi 2 alert dengan providerId:symbol sama');
    assert.equal(r1.triggeredCount, 0);
    assert.equal(webhookCalls, 0);

    // Tick 2: harga tembus ke 95200 -> hanya once_1 yang trigger
    currentPrice = 95200;
    const r2 = await runScheduledCheck(env, 61000, mockFetch);
    assert.equal(r2.triggeredCount, 1);
    assert.equal(webhookCalls, 1);

    // Tick 3: harga naik ke 95500 -> once_1 sudah triggered jadi tidak boleh kirim ulang
    currentPrice = 95500;
    const r3 = await runScheduledCheck(env, 121000, mockFetch);
    assert.equal(r3.triggeredCount, 0);
    assert.equal(webhookCalls, 1);

    // Pastikan GET /status mengembalikan status triggered untuk sinkronisasi lokal
    const statusRes = await handleRequest(
      new Request('https://relay.test/status', {
        headers: { Authorization: 'Bearer my-secret' },
      }),
      env
    );
    const statusBody = (await statusRes.json()) as any;
    const a1 = statusBody.triggered.find((t: any) => t.id === 'once_1');
    assert.ok(a1);
    assert.equal(a1.triggered, true);
    assert.equal(a1.triggeredPrice, 95200);
  });

  test('POST /test menembak notifikasi tes ke Bitunix Webhook dari Worker', async () => {
    const webhookPayloads: string[] = [];
    const env: WorkerEnv = {
      ALERTS_KV: createMemoryKV(),
      RELAY_SECRET: 'my-secret',
      BITUNIX_WEBHOOK_URL: 'https://www.bitunix.com/webhook/super-alert/test',
    };

    const mockFetch: typeof fetch = async (_input, init) => {
      webhookPayloads.push(String(init?.body || ''));
      return new Response('{"code":0}', { status: 200 });
    };

    const res = await handleRequest(
      new Request('https://relay.test/test', {
        method: 'POST',
        headers: { Authorization: 'Bearer my-secret' },
      }),
      env,
      mockFetch
    );
    assert.equal(res.status, 200);
    const body = (await res.json()) as any;
    assert.equal(body.ok, true);
    assert.equal(webhookPayloads.length, 1);
  });
});
