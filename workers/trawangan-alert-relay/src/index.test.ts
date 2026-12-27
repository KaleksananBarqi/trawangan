import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateRelayCondition,
  escapeHtml,
  handleRequest,
  META_HEARTBEAT_INTERVAL_MS,
  resolveProviderId,
  runScheduledCheck,
  timingSafeEqual,
  type KVNamespaceLike,
  type WorkerEnv,
} from './index';

function createMemoryKV(): KVNamespaceLike & { store: Map<string, string>; putCount: number; getCount: number } {
  const store = new Map<string, string>();
  const kv = {
    store,
    putCount: 0,
    getCount: 0,
    async get(key: string) {
      kv.getCount++;
      return store.get(key) ?? null;
    },
    async put(key: string, value: string) {
      kv.putCount++;
      store.set(key, value);
    },
    async delete(key: string) {
      store.delete(key);
    },
  };
  return kv;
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

  test('scheduled() deduplikasi query harga, tidak false-trigger tick 1, trigger sekali untuk once, dan tembak Telegram', async () => {
    const kv = createMemoryKV();
    const env: WorkerEnv = {
      ALERTS_KV: kv,
      RELAY_SECRET: 'my-secret',
      TELEGRAM_BOT_TOKEN: '123456:ABCDEF_test_token',
      TELEGRAM_CHAT_ID: '987654321',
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
      if (url.includes('api.telegram.org')) {
        webhookCalls++;
        return new Response('{"ok":true}', { status: 200 });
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

  test('POST /test menembak notifikasi tes ke Telegram dari Worker', async () => {
    const telegramPayloads: string[] = [];
    const env: WorkerEnv = {
      ALERTS_KV: createMemoryKV(),
      RELAY_SECRET: 'my-secret',
      TELEGRAM_BOT_TOKEN: '123456:ABCDEF_test_token',
      TELEGRAM_CHAT_ID: '987654321',
    };

    const mockFetch: typeof fetch = async (_input, init) => {
      telegramPayloads.push(String(init?.body || ''));
      return new Response('{"ok":true}', { status: 200 });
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
    assert.equal(telegramPayloads.length, 1);
  });

  test('PUT /alerts mempertahankan riwayat triggered sampai di-acknowledge atau syncedAt >= triggeredAt', async () => {
    const kv = createMemoryKV();
    const env: WorkerEnv = {
      ALERTS_KV: kv,
      RELAY_SECRET: 'my-secret',
    };

    // Simpan alert dan simulasikan sudah terpicu di cloud pada t=50000
    await handleRequest(
      new Request('https://relay.test/alerts', {
        method: 'PUT',
        headers: { Authorization: 'Bearer my-secret', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          alerts: [
            {
              id: 'offline_1',
              symbol: 'BTCUSDT',
              providerId: 'binance',
              targetPrice: 95000,
              condition: 'crossing_up',
              frequency: 'once',
              label: 'Offline Hit',
              active: true,
              triggered: false,
            },
          ],
        }),
      }),
      env
    );

    let px = 94000;
    const mockFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ symbol: 'BTCUSDT', price: String(px) }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });

    await runScheduledCheck(env, 10000, mockFetch);
    px = 95500;
    const hit = await runScheduledCheck(env, 50000, mockFetch);
    assert.equal(hit.triggeredCount, 1);

    // Sync awal tanpa syncedAt / ackTriggeredIds: entri triggered wajib dipertahankan!
    await handleRequest(
      new Request('https://relay.test/alerts', {
        method: 'PUT',
        headers: { Authorization: 'Bearer my-secret', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          alerts: [
            {
              id: 'offline_1',
              symbol: 'BTCUSDT',
              providerId: 'binance',
              targetPrice: 95000,
              condition: 'crossing_up',
              frequency: 'once',
              label: 'Offline Hit',
              active: true,
              triggered: false,
            },
          ],
        }),
      }),
      env
    );

    let statusBody = (await (
      await handleRequest(new Request('https://relay.test/status', { headers: { Authorization: 'Bearer my-secret' } }), env)
    ).json()) as any;
    assert.equal(statusBody.triggered.length, 1);
    assert.equal(statusBody.triggered[0].id, 'offline_1');
    assert.equal(statusBody.alerts[0].triggered, true);
    assert.equal(statusBody.alerts[0].active, false);
    assert.equal(typeof statusBody.serverNow, 'number');

    // Sync dengan syncedAt lama (< triggeredAt): tetap dipertahankan!
    await handleRequest(
      new Request('https://relay.test/alerts', {
        method: 'PUT',
        headers: { Authorization: 'Bearer my-secret', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          syncedAt: 40000,
          alerts: [
            {
              id: 'offline_1',
              symbol: 'BTCUSDT',
              providerId: 'binance',
              targetPrice: 95000,
              condition: 'crossing_up',
              frequency: 'once',
              label: 'Offline Hit',
              active: true,
              triggered: false,
            },
          ],
        }),
      }),
      env
    );

    statusBody = (await (
      await handleRequest(new Request('https://relay.test/status', { headers: { Authorization: 'Bearer my-secret' } }), env)
    ).json()) as any;
    assert.equal(statusBody.triggered.length, 1);

    // Sync setelah client pull (syncedAt >= triggeredAt) atau ackTriggeredIds: barulah dibuang dan diaktifkan ulang
    await handleRequest(
      new Request('https://relay.test/alerts', {
        method: 'PUT',
        headers: { Authorization: 'Bearer my-secret', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          syncedAt: 60000,
          alerts: [
            {
              id: 'offline_1',
              symbol: 'BTCUSDT',
              providerId: 'binance',
              targetPrice: 95000,
              condition: 'crossing_up',
              frequency: 'once',
              label: 'Offline Hit',
              active: true,
              triggered: false,
            },
          ],
        }),
      }),
      env
    );

    statusBody = (await (
      await handleRequest(new Request('https://relay.test/status', { headers: { Authorization: 'Bearer my-secret' } }), env)
    ).json()) as any;
    assert.equal(statusBody.triggered.length, 0);
    assert.equal(statusBody.alerts[0].active, true);
    assert.equal(statusBody.alerts[0].triggered, false);
  });

  test('Telegram HTML escape mengamankan label berisi <script>&" agar tidak merusak parse_mode HTML', async () => {
    assert.equal(escapeHtml('<script>&"test"'), '&lt;script&gt;&amp;&quot;test&quot;');

    const kv = createMemoryKV();
    const env: WorkerEnv = {
      ALERTS_KV: kv,
      RELAY_SECRET: 'my-secret',
      TELEGRAM_BOT_TOKEN: '123:ABC',
      TELEGRAM_CHAT_ID: '999',
    };

    await handleRequest(
      new Request('https://relay.test/alerts', {
        method: 'PUT',
        headers: { Authorization: 'Bearer my-secret', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          alerts: [
            {
              id: 'xss_1',
              symbol: 'BTCUSDT',
              providerId: 'binance',
              targetPrice: 90000,
              condition: 'greater_than',
              frequency: 'once',
              label: 'Break <script>&"alert"',
              active: true,
              triggered: false,
            },
          ],
        }),
      }),
      env
    );

    let telegramBody: any = null;
    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('api.binance.com')) {
        return new Response(JSON.stringify({ symbol: 'BTCUSDT', price: '91000' }), { status: 200 });
      }
      if (url.includes('api.telegram.org')) {
        telegramBody = JSON.parse(String(init?.body || '{}'));
        return new Response('{"ok":true}', { status: 200 });
      }
      return new Response('Not Found', { status: 404 });
    };

    const res = await runScheduledCheck(env, 10000, mockFetch);
    assert.equal(res.triggeredCount, 1);
    assert.ok(telegramBody);
    assert.equal(telegramBody.parse_mode, 'HTML');
    assert.ok(telegramBody.text.includes('&lt;script&gt;&amp;&quot;alert&quot;'));
    assert.ok(!telegramBody.text.includes('<script>'));
  });

  test('bitunix-cfd memakai endpoint REST CFD nyata tanpa fallback ke Spot Crypto', async () => {
    const kv = createMemoryKV();
    const env: WorkerEnv = {
      ALERTS_KV: kv,
      RELAY_SECRET: 'my-secret',
    };

    await handleRequest(
      new Request('https://relay.test/alerts', {
        method: 'PUT',
        headers: { Authorization: 'Bearer my-secret', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          alerts: [
            {
              id: 'cfd_1',
              symbol: 'XAUUSD',
              providerId: 'bitunix-cfd',
              targetPrice: 2700,
              condition: 'greater_than',
              frequency: 'once',
              label: 'Gold',
              active: true,
              triggered: false,
            },
          ],
        }),
      }),
      env
    );

    const calledUrls: string[] = [];
    const okFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      calledUrls.push(url);
      if (url.includes('/b/cfd-kline/api/protected/v1/agg/realtime')) {
        return new Response(
          JSON.stringify({ code: '0', msg: 'SUCCESS', data: [['1700000000', '2701', '2705', '2700', '2704.5']] }),
          { status: 200 }
        );
      }
      return new Response('Should not call spot', { status: 500 });
    };

    const res = await runScheduledCheck(env, 10000, okFetch);
    assert.equal(res.pricesFetched, 1);
    assert.equal(res.triggeredCount, 1);
    assert.equal(calledUrls.length, 1);
    assert.ok(calledUrls[0].includes('api.bitunix.com/b/cfd-kline/api/protected/v1/agg/realtime'));
    assert.ok(calledUrls[0].includes('symbol=XAUUSD'));
    assert.ok(!calledUrls[0].includes('openapi.bitunix.com'));

    // Saat endpoint CFD gagal, wajib skip tanpa fallback ke Spot Crypto
    const failUrls: string[] = [];
    const failFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      failUrls.push(url);
      return new Response(JSON.stringify({ code: '1', msg: 'SYMBOL NOT ENABLED' }), { status: 200 });
    };
    await handleRequest(
      new Request('https://relay.test/alerts', {
        method: 'PUT',
        headers: { Authorization: 'Bearer my-secret', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ackTriggeredIds: ['cfd_1'],
          alerts: [
            {
              id: 'cfd_1',
              symbol: 'XAUUSD',
              providerId: 'bitunix-cfd',
              targetPrice: 2700,
              condition: 'greater_than',
              frequency: 'once',
              label: 'Gold',
              active: true,
              triggered: false,
            },
          ],
        }),
      }),
      env
    );
    const failRes = await runScheduledCheck(env, 20000, failFetch);
    assert.equal(failRes.pricesFetched, 0);
    assert.equal(failRes.triggeredCount, 0);
    assert.equal(failUrls.length, 1);
    assert.ok(!failUrls[0].includes('openapi.bitunix.com'));
  });

  test('resolveProviderId selaras dengan alertService: prefix eksplisit, .P -> bitunix, fallback spot binance', () => {
    assert.equal(resolveProviderId({ symbol: 'BTCUSDT', providerId: 'bybit' }), 'bybit');
    assert.equal(resolveProviderId({ symbol: 'OKX:ETHUSDT' }), 'okx');
    assert.equal(resolveProviderId({ symbol: 'BTCUSDT.P' }), 'bitunix');
    assert.equal(resolveProviderId({ symbol: 'XAUUSD', providerId: 'bitunix-cfd' }), 'bitunix-cfd');
    assert.equal(resolveProviderId({ symbol: 'BTCUSDT' }), 'binance');
  });

  test('hemat kuota KV Free Tier: 60 menit Cron tanpa crossing hanya menulis baseline + heartbeat 30 menit', async () => {
    const kv = createMemoryKV();
    const env: WorkerEnv = {
      ALERTS_KV: kv,
      RELAY_SECRET: 'my-secret',
    };

    await handleRequest(
      new Request('https://relay.test/alerts', {
        method: 'PUT',
        headers: { Authorization: 'Bearer my-secret', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          alerts: [
            {
              id: 'budget_1',
              symbol: 'BTCUSDT',
              providerId: 'binance',
              targetPrice: 95000,
              condition: 'crossing_up',
              frequency: 'once',
              label: 'Target 95k',
              active: true,
              triggered: false,
            },
          ],
        }),
      }),
      env
    );
    assert.equal(kv.putCount, 1, 'PUT /alerts hanya boleh melakukan 1 KV put ke relay:state');

    let px = 94000;
    const mockFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ symbol: 'BTCUSDT', price: String(px) }), { status: 200 });

    const baseTime = 1_700_000_000_000;
    // Simulasikan 60 menit penuh (60 tick Cron) dengan harga bergerak di bawah target 95000
    for (let m = 0; m < 60; m++) {
      px = 94000 + (m % 5) * 100;
      await runScheduledCheck(env, baseTime + m * 60_000, mockFetch);
    }

    // 1 put dari PUT /alerts + 1 put baseline tick 0 + 1 put heartbeat menit ke-30 = 3 put (bukan 120+!)
    assert.equal(kv.putCount, 3, `Total KV put dalam 60 menit harus 3, bukan ${kv.putCount}`);
  });

  test('crossing_up tetap akurat saat harga turun melewati target dulu lalu naik lagi (side-change tracking)', async () => {
    const kv = createMemoryKV();
    const env: WorkerEnv = {
      ALERTS_KV: kv,
      RELAY_SECRET: 'my-secret',
      TELEGRAM_BOT_TOKEN: '123:ABC',
      TELEGRAM_CHAT_ID: '999',
    };

    await handleRequest(
      new Request('https://relay.test/alerts', {
        method: 'PUT',
        headers: { Authorization: 'Bearer my-secret', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          alerts: [
            {
              id: 'rearm_1',
              symbol: 'BTCUSDT',
              providerId: 'binance',
              targetPrice: 95000,
              condition: 'crossing_up',
              frequency: 'every_time',
              label: 'Break 95k',
              active: true,
              triggered: false,
            },
          ],
        }),
      }),
      env
    );

    let px = 95500;
    let tgCalls = 0;
    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('api.telegram.org')) {
        tgCalls++;
        return new Response('{"ok":true}', { status: 200 });
      }
      return new Response(JSON.stringify({ symbol: 'BTCUSDT', price: String(px) }), { status: 200 });
    };

    const t0 = 1_700_000_000_000;
    // Tick 1: baseline di atas target (95500) -> 1 put
    const r1 = await runScheduledCheck(env, t0, mockFetch);
    assert.equal(r1.triggeredCount, 0);
    assert.equal(r1.kvWritten, true);

    // Tick 2: masih di atas target (95800) -> 0 put
    px = 95800;
    const r2 = await runScheduledCheck(env, t0 + 60_000, mockFetch);
    assert.equal(r2.triggeredCount, 0);
    assert.equal(r2.kvWritten, false);

    // Tick 3: turun ke bawah target (94800) -> belum trigger crossing_up, tapi sisi berubah -> wajib persist!
    px = 94800;
    const r3 = await runScheduledCheck(env, t0 + 120_000, mockFetch);
    assert.equal(r3.triggeredCount, 0);
    assert.equal(r3.kvWritten, true);

    // Tick 4: naik tembus target lagi (95100) -> wajib trigger!
    px = 95100;
    const r4 = await runScheduledCheck(env, t0 + 180_000, mockFetch);
    assert.equal(r4.triggeredCount, 1);
    assert.equal(r4.kvWritten, true);
    assert.equal(tgCalls, 1);
  });

  test('migrasi transparan dari key KV legacy v1.0.0 ke relay:state v1.1.0 tanpa kehilangan alert', async () => {
    const kv = createMemoryKV();
    kv.store.set(
      'relay:alerts',
      JSON.stringify([
        {
          id: 'legacy_1',
          symbol: 'BTCUSDT',
          providerId: 'binance',
          targetPrice: 95000,
          condition: 'greater_than',
          frequency: 'once',
          label: 'Legacy Alert',
          active: true,
          triggered: false,
        },
      ])
    );
    kv.store.set('relay:meta', JSON.stringify({ lastCronAt: 1000, lastSyncAt: 500 }));

    const env: WorkerEnv = {
      ALERTS_KV: kv,
      RELAY_SECRET: 'my-secret',
    };

    const healthRes = await handleRequest(
      new Request('https://relay.test/health', {
        headers: { Authorization: 'Bearer my-secret' },
      }),
      env
    );
    const health = (await healthRes.json()) as any;
    assert.equal(health.ok, true);
    assert.equal(health.activeCount, 1);
    assert.equal(health.lastCronAt, 1000);

    const mockFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ symbol: 'BTCUSDT', price: '95100' }), { status: 200 });
    const runRes = await runScheduledCheck(env, 1000 + META_HEARTBEAT_INTERVAL_MS, mockFetch);
    assert.equal(runRes.triggeredCount, 1);
    assert.ok(kv.store.has('relay:state'), 'Harus menulis state terkonsolidasi ke relay:state');
  });
});
