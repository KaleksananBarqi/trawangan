import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  dispatchExternalAlertNotifications,
  extractNotificationChannelsConfig,
  type NotificationFetchFn,
} from '../src/lib/services/systemNotificationService';
import { DEFAULT_APP_SETTINGS, resolveAppSettings } from '../src/lib/constants/defaults';

describe('Cloud Relay & Kanal Notifikasi Eksternal (Telegram & Discord)', () => {
  test('DEFAULT_APP_SETTINGS & resolveAppSettings menjaga default aman untuk Cloud Relay', () => {
    assert.equal(DEFAULT_APP_SETTINGS.cloudRelayEnabled, false);
    assert.equal(DEFAULT_APP_SETTINGS.cloudRelayWorkerUrl, '');
    assert.equal(DEFAULT_APP_SETTINGS.cloudRelaySecret, '');

    const resolved = resolveAppSettings({
      cloudRelayEnabled: true,
      cloudRelayWorkerUrl: 'https://relay.example.workers.dev',
      cloudRelaySecret: 'rahasia-123',
    });

    assert.equal(resolved.cloudRelayEnabled, true);
    assert.equal(resolved.cloudRelayWorkerUrl, 'https://relay.example.workers.dev');
    assert.equal(resolved.cloudRelaySecret, 'rahasia-123');
  });

  test('dispatchExternalAlertNotifications mengirim paralel ke Telegram & Discord serta fail-isolated', async () => {
    const sentUrls: string[] = [];
    const mockFetch: NotificationFetchFn = async (url) => {
      sentUrls.push(url);
      if (url.includes('discord.com')) {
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
    assert.equal(sentUrls.length, 2);
    assert.ok(sentUrls.some((u) => u.includes('api.telegram.org')));
    assert.ok(sentUrls.some((u) => u.includes('discord.com/api/webhooks')));
  });
});
