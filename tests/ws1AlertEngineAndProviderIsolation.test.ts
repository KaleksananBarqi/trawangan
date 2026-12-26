import { describe, test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { alertService } from '../src/lib/services/alertService';
import { MarketFeedService } from '../src/lib/services/market/index';
import { MockMarketAdapter } from '../src/lib/services/market/adapters/mockAdapter';
import type { AlertCondition } from '../src/lib/types/market';

describe('WS1: Perbaikan Alert Engine & Isolasi Provider', () => {
  beforeEach(async () => {
    await alertService.clearAllAlerts();
  });

  afterEach(async () => {
    await alertService.clearAllAlerts();
  });

  describe('Slice 1: Baseline tick wajib untuk kondisi crossing/above/below', () => {
    const relativeConditions: Array<{
      condition: AlertCondition;
      target: number;
      firstTickPrice: number;
    }> = [
      { condition: 'crossing_up', target: 100, firstTickPrice: 105 },
      { condition: 'above', target: 100, firstTickPrice: 100 },
      { condition: 'crossing_down', target: 100, firstTickPrice: 95 },
      { condition: 'below', target: 100, firstTickPrice: 100 },
      { condition: 'crossing', target: 100, firstTickPrice: 100.01 },
    ];

    for (const tc of relativeConditions) {
      test(`tick pertama pada kondisi "${tc.condition}" tidak pernah memicu alert`, async () => {
        await alertService.addAlert({
          symbol: 'BTCUSDT',
          targetPrice: tc.target,
          condition: tc.condition,
          frequency: 'once',
        });

        const triggered = alertService.evaluateAlerts('BTCUSDT', tc.firstTickPrice, 1_700_000_000_000);
        assert.equal(triggered.length, 0);
      });
    }

    test('kondisi greater_than dan less_than tetap terpicu langsung pada tick pertama bila terpenuhi', async () => {
      const aGt = await alertService.addAlert({
        symbol: 'BTCUSDT',
        targetPrice: 100,
        condition: 'greater_than',
        frequency: 'once',
      });
      const aLt = await alertService.addAlert({
        symbol: 'ETHUSDT',
        targetPrice: 200,
        condition: 'less_than',
        frequency: 'once',
      });

      const trigGt = alertService.evaluateAlerts('BTCUSDT', 105, 1_700_000_000_000);
      assert.equal(trigGt.length, 1);
      assert.equal(trigGt[0].id, aGt.id);

      const trigLt = alertService.evaluateAlerts('ETHUSDT', 195, 1_700_000_000_000);
      assert.equal(trigLt.length, 1);
      assert.equal(trigLt[0].id, aLt.id);
    });

    test('tick kedua yang benar-benar menembus target memicu alert dengan akurat', async () => {
      const aUp = await alertService.addAlert({
        symbol: 'SOLUSDT',
        targetPrice: 150,
        condition: 'crossing_up',
        frequency: 'once',
      });
      const aDown = await alertService.addAlert({
        symbol: 'AVAXUSDT',
        targetPrice: 40,
        condition: 'crossing_down',
        frequency: 'once',
      });

      assert.equal(alertService.evaluateAlerts('SOLUSDT', 148, 1_700_000_000_000).length, 0);
      const upFired = alertService.evaluateAlerts('SOLUSDT', 151, 1_700_000_001_000);
      assert.equal(upFired.length, 1);
      assert.equal(upFired[0].id, aUp.id);

      assert.equal(alertService.evaluateAlerts('AVAXUSDT', 42, 1_700_000_000_000).length, 0);
      const downFired = alertService.evaluateAlerts('AVAXUSDT', 39, 1_700_000_001_000);
      assert.equal(downFired.length, 1);
      assert.equal(downFired[0].id, aDown.id);
    });
  });

  describe('Slice 2: Isolasi providerId dan previousTicks per provider:symbol', () => {
    test('tick BTCUSDT dari binance tidak pernah menggeser baseline atau memicu alert milik bitunix', async () => {
      const bitunixAlert = await alertService.addAlert({
        symbol: 'BTCUSDT',
        providerId: 'bitunix',
        targetPrice: 90_000,
        condition: 'crossing_up',
        frequency: 'once',
      });

      assert.equal(bitunixAlert.providerId, 'bitunix');

      // Tick awal bitunix menetapkan baseline di bawah target
      assert.equal(alertService.evaluateAlerts('BTCUSDT', 89_500, 1_700_000_000_000, 'bitunix').length, 0);

      // Tick binance menyeberangi 90.000 -> tidak boleh memicu alert bitunix
      assert.equal(alertService.evaluateAlerts('BTCUSDT', 89_000, 1_700_000_001_000, 'binance').length, 0);
      assert.equal(alertService.evaluateAlerts('BTCUSDT', 90_500, 1_700_000_002_000, 'binance').length, 0);

      // Alert bitunix harus masih aktif dan belum terpicu
      const stillActive = alertService.getAlerts().find((a) => a.id === bitunixAlert.id);
      assert.equal(stillActive?.triggered, false);

      // Jika bitunix tetap di bawah target, tidak terpicu walau binance sempat di atas 90.000
      assert.equal(alertService.evaluateAlerts('BTCUSDT', 89_900, 1_700_000_003_000, 'bitunix').length, 0);

      // Baru saat bitunix benar-benar menembus 90.000 -> alert terpicu
      const fired = alertService.evaluateAlerts('BTCUSDT', 90_100, 1_700_000_004_000, 'bitunix');
      assert.equal(fired.length, 1);
      assert.equal(fired[0].id, bitunixAlert.id);
    });

    test('alert legacy berakhiran .P tanpa providerId tetap diisolasi ke bitunix', async () => {
      const legacyPerp = await alertService.addAlert({
        symbol: 'BTCUSDT.P',
        targetPrice: 95_000,
        condition: 'crossing_up',
        frequency: 'once',
      });

      assert.equal(alertService.evaluateAlerts('BTCUSDT', 94_000, 1_700_000_000_000, 'binance').length, 0);
      assert.equal(alertService.evaluateAlerts('BTCUSDT', 96_000, 1_700_000_001_000, 'binance').length, 0);
      assert.equal(alertService.getAlerts().find((a) => a.id === legacyPerp.id)?.triggered, false);

      assert.equal(alertService.evaluateAlerts('BTCUSDT.P', 94_000, 1_700_000_002_000, 'bitunix').length, 0);
      const fired = alertService.evaluateAlerts('BTCUSDT.P', 95_500, 1_700_000_003_000, 'bitunix');
      assert.equal(fired.length, 1);
      assert.equal(fired[0].id, legacyPerp.id);
    });
  });

  describe('Slice 3: Drag Pause Guard', () => {
    test('alert dalam status drag-paused tidak terpicu meski harga melewati target selama drag', async () => {
      const alert = await alertService.addAlert({
        symbol: 'ETHUSDT',
        providerId: 'binance',
        targetPrice: 3_000,
        condition: 'crossing_up',
        frequency: 'once',
      });

      // Baseline tick sebelum drag
      assert.equal(alertService.evaluateAlerts('ETHUSDT', 2_950, 1_700_000_000_000, 'binance').length, 0);

      // Mulai drag -> pause evaluasi
      alertService.setAlertDragPaused(alert.id, true);
      assert.equal(alertService.evaluateAlerts('ETHUSDT', 3_050, 1_700_000_001_000, 'binance').length, 0);
      assert.equal(alertService.getAlerts().find((a) => a.id === alert.id)?.triggered, false);

      // User meletakkan garis di 3.200 lalu melepas drag -> unpause
      await alertService.updateAlert(alert.id, { targetPrice: 3_200 });
      alertService.setAlertDragPaused(alert.id, false);

      // Harga saat ini 3.050 masih di bawah 3.200 -> tidak terpicu
      assert.equal(alertService.evaluateAlerts('ETHUSDT', 3_100, 1_700_000_002_000, 'binance').length, 0);

      // Harga menembus 3.200 setelah drag selesai -> terpicu normal
      const fired = alertService.evaluateAlerts('ETHUSDT', 3_210, 1_700_000_003_000, 'binance');
      assert.equal(fired.length, 1);
      assert.equal(fired[0].id, alert.id);
    });
  });

  describe('Slice 3b: Alert frekuensi every_time tetap aktif dan dapat terpicu ulang', () => {
    test('evaluateAlerts & applyExternalTriggerStatuses menjaga triggered=false untuk every_time', async () => {
      const alert = await alertService.addAlert({
        symbol: 'BTCUSDT',
        providerId: 'binance',
        targetPrice: 95_000,
        condition: 'crossing_up',
        frequency: 'every_time',
      });

      // Baseline tick lalu crossing pertama
      assert.equal(alertService.evaluateAlerts('BTCUSDT', 94_000, 1_700_000_000_000, 'binance').length, 0);
      const firstFire = alertService.evaluateAlerts('BTCUSDT', 95_500, 1_700_000_001_000, 'binance');
      assert.equal(firstFire.length, 1);

      const afterFirst = alertService.getAlerts().find((a) => a.id === alert.id);
      assert.ok(afterFirst);
      assert.equal(afterFirst.active, true);
      assert.equal(afterFirst.triggered, false);
      assert.equal(afterFirst.triggeredAt, 1_700_000_001_000);
      assert.equal(afterFirst.triggeredPrice, 95_500);

      // Update eksternal dari Cloud Relay juga tidak boleh mematikan alert every_time
      const updatedCount = await alertService.applyExternalTriggerStatuses([
        {
          id: alert.id,
          triggered: true,
          triggeredAt: 1_700_000_002_000,
          triggeredPrice: 95_600,
        },
      ]);
      assert.equal(updatedCount, 1);
      const afterCloud = alertService.getAlerts().find((a) => a.id === alert.id);
      assert.ok(afterCloud);
      assert.equal(afterCloud.active, true);
      assert.equal(afterCloud.triggered, false);
      assert.equal(afterCloud.triggeredAt, 1_700_000_002_000);
      assert.equal(afterCloud.triggeredPrice, 95_600);

      // Turun di bawah target lalu tembus lagi -> harus bisa terpicu ulang
      assert.equal(alertService.evaluateAlerts('BTCUSDT', 94_500, 1_700_000_003_000, 'binance').length, 0);
      const secondFire = alertService.evaluateAlerts('BTCUSDT', 95_200, 1_700_000_004_000, 'binance');
      assert.equal(secondFire.length, 1);
      assert.equal(secondFire[0].id, alert.id);
    });
  });

  describe('Slice 4: Propagasi providerId dari MarketFeedService', () => {
    test('pollTick meneruskan providerId per bursa dan mem-polling bursa milik alert aktif', async () => {
      const feed = new MarketFeedService();
      const mockBinance = new MockMarketAdapter();
      const mockBitunix = new MockMarketAdapter();
      (mockBinance as any).id = 'binance';
      (mockBitunix as any).id = 'bitunix';

      feed.registerAdapter(mockBinance);
      feed.registerAdapter(mockBitunix);
      feed.setActiveProviderContext('binance');

      mockBinance.setMockPrice('BTCUSDT', 91_000);
      mockBitunix.setMockPrice('BTCUSDT', 89_000);

      const bitunixAlert = await alertService.addAlert({
        symbol: 'BTCUSDT',
        providerId: 'bitunix',
        targetPrice: 90_000,
        condition: 'crossing_up',
        frequency: 'once',
      });

      const unsub = feed.subscribeActiveTicker('binance:BTCUSDT', () => {});
      try {
        // Putaran 1: binance 91k (> 90k), bitunix 89k (< 90k)
        await feed.pollTick();
        // Alert bitunix tidak boleh terpicu oleh harga binance
        assert.equal(alertService.getAlerts().find((a) => a.id === bitunixAlert.id)?.triggered, false);

        // Putaran 2: binance tetap 91k, bitunix menembus 90.5k
        mockBitunix.setMockPrice('BTCUSDT', 90_500);
        await feed.pollTick();
        assert.equal(alertService.getAlerts().find((a) => a.id === bitunixAlert.id)?.triggered, true);
      } finally {
        unsub();
        feed.destroy();
      }
    });
  });
});
