import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  dispatchExternalAlertNotifications,
  extractNotificationChannelsConfig,
  formatBitunixWebhookPayload,
  isValidBitunixWebhookUrl,
  sendBitunixWebhookNotification,
  sendTestBitunixWebhookNotification,
  type NotificationFetchFn,
} from '../src/lib/services/systemNotificationService';
import { DEFAULT_APP_SETTINGS, resolveAppSettings } from '../src/lib/constants/defaults';

describe('Bitunix Super Alert Webhook (WS2A)', () => {
  test('DEFAULT_APP_SETTINGS & resolveAppSettings menjaga default aman untuk Bitunix dan Cloud Relay', () => {
    assert.equal(DEFAULT_APP_SETTINGS.bitunixWebhookEnabled, false);
    assert.equal(DEFAULT_APP_SETTINGS.bitunixWebhookUrl, '');
    assert.equal(DEFAULT_APP_SETTINGS.bitunixWebhookTemplate, '');
    assert.equal(DEFAULT_APP_SETTINGS.cloudRelayEnabled, false);
    assert.equal(DEFAULT_APP_SETTINGS.cloudRelayWorkerUrl, '');
    assert.equal(DEFAULT_APP_SETTINGS.cloudRelaySecret, '');

    const resolved = resolveAppSettings({
      bitunixWebhookEnabled: true,
      bitunixWebhookUrl: 'https://www.bitunix.com/webhook/super-alert/abc123',
      bitunixWebhookTemplate: '{"msg":"{{symbol}} {{price}}"}',
      cloudRelayEnabled: true,
      cloudRelayWorkerUrl: 'https://relay.example.workers.dev',
      cloudRelaySecret: 'rahasia-123',
    });

    assert.equal(resolved.bitunixWebhookEnabled, true);
    assert.equal(resolved.bitunixWebhookUrl, 'https://www.bitunix.com/webhook/super-alert/abc123');
    assert.equal(resolved.bitunixWebhookTemplate, '{"msg":"{{symbol}} {{price}}"}');
    assert.equal(resolved.cloudRelayEnabled, true);
    assert.equal(resolved.cloudRelayWorkerUrl, 'https://relay.example.workers.dev');
    assert.equal(resolved.cloudRelaySecret, 'rahasia-123');
  });

  test('isValidBitunixWebhookUrl mewajibkan HTTPS, domain valid, dan tidak kosong', () => {
    assert.equal(isValidBitunixWebhookUrl(''), false);
    assert.equal(isValidBitunixWebhookUrl('   '), false);
    assert.equal(isValidBitunixWebhookUrl('http://www.bitunix.com/webhook/abc'), false);
    assert.equal(isValidBitunixWebhookUrl('https://'), false);
    assert.equal(isValidBitunixWebhookUrl('https://localhost/webhook'), false);
    assert.equal(isValidBitunixWebhookUrl('not-a-url'), false);
    assert.equal(isValidBitunixWebhookUrl('https://www.bitunix.com/hook with space'), false);
    assert.equal(isValidBitunixWebhookUrl('https://www.bitunix.com/webhook/super-alert/abc123'), true);
    assert.equal(isValidBitunixWebhookUrl('https://openapi.bitunix.com/api/alert/v1/trigger?token=xyz'), true);
  });

  test('formatBitunixWebhookPayload mendukung default payload dan template kustom placeholder', () => {
    const event = {
      kind: 'price' as const,
      symbol: 'BTCUSDT',
      targetPrice: 95000,
      actualPrice: 95123.45,
      condition: 'crossing_up',
      label: 'Breakout H4',
      timestamp: 1731660000000,
    };

    const defaultPayload = formatBitunixWebhookPayload(event);
    assert.equal(defaultPayload.symbol, 'BTCUSDT');
    assert.equal(defaultPayload.price, 95123.45);
    assert.equal(defaultPayload.target, 95000);
    assert.equal(defaultPayload.condition, 'crossing_up');
    assert.equal(defaultPayload.label, 'Breakout H4');
    assert.equal(typeof defaultPayload.time, 'string');
    assert.ok(String(defaultPayload.message).includes('BTCUSDT'));

    const customJson = formatBitunixWebhookPayload(
      event,
      '{"pair":"{{symbol}}","px":"{{price}}","tgt":"{{target}}","cond":"{{condition}}","note":"{{label}}","at":"{{time}}"}'
    );
    assert.equal(customJson.pair, 'BTCUSDT');
    assert.equal(customJson.px, '95123.45');
    assert.equal(customJson.tgt, '95000');
    assert.equal(customJson.cond, 'crossing_up');
    assert.equal(customJson.note, 'Breakout H4');
    assert.ok(String(customJson.at).includes('UTC'));

    const customPlain = formatBitunixWebhookPayload(event, 'Alert {{symbol}} kena {{price}} ({{label}})');
    assert.equal(customPlain.message, 'Alert BTCUSDT kena 95123.45 (Breakout H4)');
    assert.equal(customPlain.symbol, 'BTCUSDT');
  });

  test('sendBitunixWebhookNotification & sendTestBitunixWebhookNotification mengirim POST JSON via fetchImpl', async () => {
    const calls: Array<{ url: string; method?: string; body?: string }> = [];
    const mockFetch: NotificationFetchFn = async (url, opts) => {
      calls.push({ url, method: opts?.method, body: opts?.body });
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
        text: async () => '{"code":0,"msg":"ok"}',
        json: async <T = any>() => ({ code: 0, msg: 'ok' }) as T,
      };
    };

    const invalidRes = await sendBitunixWebhookNotification('http://insecure.example.com/hook', { message: 'x' }, mockFetch);
    assert.equal(invalidRes.ok, false);
    assert.equal(calls.length, 0);

    const okRes = await sendTestBitunixWebhookNotification(
      'https://www.bitunix.com/webhook/super-alert/token123',
      undefined,
      mockFetch
    );
    assert.equal(okRes.ok, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].method, 'POST');
    assert.equal(calls[0].url, 'https://www.bitunix.com/webhook/super-alert/token123');
    const parsed = JSON.parse(calls[0].body || '{}');
    assert.equal(parsed.symbol, 'BTCUSDT');

    const failFetch: NotificationFetchFn = async () => ({
      ok: false,
      status: 500,
      statusText: 'Server Error',
      text: async () => 'Webhook endpoint error',
      json: async <T = any>() => ({}) as T,
    });
    const failRes = await sendBitunixWebhookNotification(
      'https://www.bitunix.com/webhook/super-alert/token123',
      { message: 'test' },
      failFetch
    );
    assert.equal(failRes.ok, false);
    assert.ok(failRes.error?.includes('500'));
  });

  test('dispatchExternalAlertNotifications mengirim paralel ke Telegram, Discord, dan Bitunix serta fail-isolated', async () => {
    const sentUrls: string[] = [];
    const mockFetch: NotificationFetchFn = async (url) => {
      sentUrls.push(url);
      if (url.includes('bitunix.com')) {
        return {
          ok: false,
          status: 502,
          statusText: 'Bad Gateway',
          text: async () => 'upstream error',
          json: async <T = any>() => ({}) as T,
        };
      }
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
        text: async () => '{"ok":true}',
        json: async <T = any>() => ({ ok: true }) as T,
      };
    };

    const config = extractNotificationChannelsConfig({
      telegramNotificationEnabled: true,
      telegramBotToken: '123456:ABCdefGHIjklMNOpqrsTUVwxyz1234',
      telegramChatId: '123456789',
      discordNotificationEnabled: true,
      discordWebhookUrl: 'https://discord.com/api/webhooks/123/abc',
      bitunixWebhookEnabled: true,
      bitunixWebhookUrl: 'https://www.bitunix.com/webhook/super-alert/xyz',
      bitunixWebhookTemplate: '',
    });

    dispatchExternalAlertNotifications(
      {
        kind: 'price',
        symbol: 'ETHUSDT',
        targetPrice: 3500,
        actualPrice: 3505,
        condition: 'crossing_up',
      },
      config,
      mockFetch
    );

    await new Promise((r) => setTimeout(r, 20));
    assert.equal(sentUrls.length, 3);
    assert.ok(sentUrls.some((u) => u.includes('api.telegram.org')));
    assert.ok(sentUrls.some((u) => u.includes('discord.com/api/webhooks')));
    assert.ok(sentUrls.some((u) => u.includes('bitunix.com/webhook')));
  });
});
