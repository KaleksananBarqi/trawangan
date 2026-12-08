import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatLocalClockTime,
  formatUtcOffsetLabel,
  getMarketSessionsSummary,
  getTimezoneCatalog,
  getTimezoneMeta,
  getTimezoneOffsetMinutes,
  getTimezoneShortCode,
} from '../src/lib/services/worldClockService';
import { createTooltipController } from '../src/lib/services/tooltipService';
import { ChartSessionController } from '../src/lib/services/chartSessionController';
import { formatSnapshotTimestamp } from '../src/lib/services/chartSnapshotService';
import { getTimezoneShortLabel } from '../src/lib/services/macroEventsService';

function createMockContainer(): any {
  return {
    nodeType: 1,
    tagName: 'DIV',
    clientWidth: 1200,
    clientHeight: 800,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1200, height: 800, right: 1200, bottom: 800 }),
    addEventListener: () => {},
    removeEventListener: () => {},
  };
}

test('Timezone & Clock Rework Regression Suite', async (t) => {
  await t.test('1. Deteksi DST dinamis: New York, London, dan Sydney berbeda antara musim dingin dan musim panas', () => {
    const winterDate = new Date('2026-12-08T12:00:00Z');
    const summerDate = new Date('2026-07-08T12:00:00Z');

    // New York: Desember = EST (UTC-5 / -300), Juli = EDT (UTC-4 / -240)
    assert.equal(getTimezoneShortCode(winterDate, 'America/New_York'), 'EST');
    assert.equal(getTimezoneOffsetMinutes(winterDate, 'America/New_York'), -300);
    assert.equal(formatUtcOffsetLabel(-300), 'UTC-5');
    assert.equal(getTimezoneMeta('America/New_York', winterDate).dropdownLabel, '(UTC-5) New York · EST');

    assert.equal(getTimezoneShortCode(summerDate, 'America/New_York'), 'EDT');
    assert.equal(getTimezoneOffsetMinutes(summerDate, 'America/New_York'), -240);
    assert.equal(formatUtcOffsetLabel(-240), 'UTC-4');
    assert.equal(getTimezoneMeta('America/New_York', summerDate).dropdownLabel, '(UTC-4) New York · EDT');

    // London: Desember = GMT (UTC+0), Juli = BST (UTC+1)
    assert.equal(getTimezoneShortCode(winterDate, 'Europe/London'), 'GMT');
    assert.equal(getTimezoneOffsetMinutes(winterDate, 'Europe/London'), 0);
    assert.equal(getTimezoneShortCode(summerDate, 'Europe/London'), 'BST');
    assert.equal(getTimezoneOffsetMinutes(summerDate, 'Europe/London'), 60);

    // Sydney (belahan selatan, kebalikannya): Desember = AEDT (UTC+11), Juli = AEST (UTC+10)
    assert.equal(getTimezoneShortCode(winterDate, 'Australia/Sydney'), 'AEDT');
    assert.equal(getTimezoneOffsetMinutes(winterDate, 'Australia/Sydney'), 660);
    assert.equal(getTimezoneShortCode(summerDate, 'Australia/Sydney'), 'AEST');
    assert.equal(getTimezoneOffsetMinutes(summerDate, 'Australia/Sydney'), 600);
  });

  await t.test('2. getTimezoneCatalog terurut berdasarkan offsetMinutes dan memakai format jam 24-jam', () => {
    // 00:15 UTC -> UTC-5 New York = 19:15 (24 jam), Asia/Jakarta = 07:15
    const date = new Date('2026-12-08T00:15:00Z');
    const catalog = getTimezoneCatalog(date);
    assert.ok(catalog.length >= 18);

    for (let i = 1; i < catalog.length; i++) {
      assert.ok(
        catalog[i].offsetMinutes >= catalog[i - 1].offsetMinutes,
        `Urutan offset salah di ${catalog[i - 1].timezone} vs ${catalog[i].timezone}`
      );
    }

    const ny = catalog.find((c) => c.timezone === 'America/New_York')!;
    const jkt = catalog.find((c) => c.timezone === 'Asia/Jakarta')!;
    assert.equal(ny.currentTime, '19:15');
    assert.equal(jkt.currentTime, '07:15');

    // Pastikan tepat tengah malam di Jakarta (17:00 UTC) berformat 00:xx bukan 24:xx
    const midnightJkt = new Date('2026-12-08T17:05:09Z');
    const clockJkt = formatLocalClockTime(midnightJkt, 'Asia/Jakarta');
    assert.equal(clockJkt.time, '00:05:09');
    assert.equal(clockJkt.tzLabel, 'WIB');
  });

  await t.test('3. getMarketSessionsSummary menyertakan referenceTzLabel yang DST-aware', () => {
    const winterDate = new Date('2026-12-08T12:00:00Z');
    const summaryNy = getMarketSessionsSummary(winterDate, 'America/New_York');
    assert.equal(summaryNy.referenceTzLabel, 'EST');

    const summaryJkt = getMarketSessionsSummary(winterDate, 'Asia/Jakarta');
    assert.equal(summaryJkt.referenceTzLabel, 'WIB');

    const summaryUtc = getMarketSessionsSummary(winterDate, 'UTC');
    assert.equal(summaryUtc.referenceTzLabel, 'UTC');
  });

  await t.test('4. tooltipController.updateIfActive menghindari notify saat data sama dan menunda notify ke microtask', () => {
    const queued: Array<() => void> = [];
    const ctrl = createTooltipController({
      now: () => 1000,
      setTimer: (fn) => {
        fn();
        return 1 as unknown as ReturnType<typeof setTimeout>;
      },
      clearTimer: () => {},
      scheduleMicrotask: (fn) => {
        queued.push(fn);
      },
    });

    let notifyCount = 0;
    const unsub = ctrl.subscribe(() => {
      notifyCount++;
    });
    assert.equal(notifyCount, 1); // initial snapshot

    const owner = { id: 'clock-pill' };
    const rect = { top: 680, left: 1100, right: 1200, bottom: 700, width: 100, height: 20 };

    ctrl.show(owner, { label: 'Jakarta (UTC+7 · WIB)', placement: 'top' }, rect);
    assert.equal(notifyCount, 2);

    // Update dengan payload identik -> tidak boleh menjadwalkan atau memicu notify
    ctrl.updateIfActive(owner, { label: 'Jakarta (UTC+7 · WIB)', placement: 'top' }, { ...rect });
    assert.equal(queued.length, 0);
    assert.equal(notifyCount, 2);

    // Update dengan label baru -> tidak boleh notify secara sinkron di dalam updateIfActive
    ctrl.updateIfActive(owner, { label: 'New York (UTC-5 · EST)', placement: 'top' }, { ...rect });
    assert.equal(notifyCount, 2, 'notify harus ditunda ke microtask agar tidak mutasi state di render_effect');
    assert.equal(queued.length, 1);

    // Jalankan microtask -> notify terpanggil sekali dengan label terbaru
    queued.shift()!();
    assert.equal(notifyCount, 3);
    assert.equal(ctrl.getSnapshot().label, 'New York (UTC-5 · EST)');

    // Jika updateIfActive menerima disabled: true saat visible, penutupan harus ditunda ke microtask
    ctrl.updateIfActive(owner, { label: '   ', placement: 'top', disabled: true }, { ...rect });
    assert.equal(notifyCount, 3, 'hide() saat disabled tidak boleh sinkron dari dalam action.update()');
    assert.equal(queued.length, 1);
    queued.shift()!();
    assert.equal(notifyCount, 4);
    assert.equal(ctrl.getSnapshot().visible, false);

    // Jika hide dipanggil sebelum microtask sempat berjalan, notify tertunda harus diabaikan
    ctrl.show(owner, { label: 'UTC (UTC+0 · UTC)', placement: 'top' }, rect);
    assert.equal(notifyCount, 5);
    ctrl.updateIfActive(owner, { label: 'Tokyo (UTC+9 · JST)', placement: 'top' }, { ...rect });
    assert.equal(queued.length, 1);
    ctrl.hide(owner);
    assert.equal(notifyCount, 6);
    queued.shift()!();
    assert.equal(notifyCount, 6);

    unsub();
  });

  await t.test('5. ChartSessionController.setTimezone menyinkronkan Vela applyFeature, applyConfig, dan mempertahankan timezone di interceptApplyConfig', () => {
    const featureCalls: Array<{ key: string; value: any }> = [];
    const configPatches: any[] = [];
    let invalidateCalls = 0;

    const createNative = () => {
      const native = {
        scene: { timezone: 'UTC', showPriceLine: true, showCountdown: false } as Record<string, any>,
        coords: { timezone: 'UTC' },
        scheduler: {
          invalidate: () => {
            invalidateCalls++;
          },
        },
        applyFeature: (key: string, value: any) => {
          featureCalls.push({ key, value });
          if (key === 'timezone') {
            native.scene.timezone = value;
          }
        },
        applyConfig: (patch: any) => {
          configPatches.push(patch);
          if (patch?.timeScale?.timezone) {
            native.scene.timezone = patch.timeScale.timezone;
          }
        },
      };
      return native;
    };

    const nativeA = createNative();
    const nativeB = createNative();

    const cellChart = {
      id: 'cell_a',
      chart: { renderer: { renderer: nativeA } },
    };
    const cellInner = {
      id: 'cell_b',
      inner: { renderer: nativeB },
    };

    const ctrl = new ChartSessionController({
      symbol: 'BTCUSDT',
      timeframe: '15m',
      timezone: 'Asia/Jakarta',
    });
    (ctrl as any).container = createMockContainer();
    (ctrl as any).isAttached = true;
    (ctrl as any).workspace = {
      cells: () => [cellChart, cellInner],
      active: cellChart,
      on: () => {},
      destroy: () => {},
    };

    ctrl.interceptApplyConfig(cellChart);
    ctrl.interceptApplyConfig(cellInner);

    ctrl.setTimezone('America/New_York');

    assert.equal(nativeA.scene.timezone, 'America/New_York');
    assert.equal(nativeB.scene.timezone, 'America/New_York');
    assert.equal(
      featureCalls.filter((c) => c.key === 'timezone' && c.value === 'America/New_York').length,
      2
    );
    assert.ok(
      configPatches.some((p) => p?.timeScale?.timezone === 'America/New_York'),
      'applyConfig harus dipanggil dengan timeScale.timezone'
    );
    assert.ok(invalidateCalls >= 2);

    // Simulasi patch parsial tanpa timeScale.timezone (misal update tema/priceScale)
    // tidak boleh mereset scene.timezone kembali ke UTC
    nativeA.applyConfig({ priceScale: { autoScale: true } });
    assert.equal(nativeA.scene.timezone, 'America/New_York');
  });

  await t.test('6. formatSnapshotTimestamp & getTimezoneShortLabel konsisten DST-aware dengan format HH:mm', () => {
    const winterNy = new Date('2026-12-08T12:05:00Z'); // 07:05 EST
    const summerNy = new Date('2026-07-08T12:05:00Z'); // 08:05 EDT

    const snapWinter = formatSnapshotTimestamp(winterNy, 'America/New_York');
    const snapSummer = formatSnapshotTimestamp(summerNy, 'America/New_York');

    assert.ok(snapWinter.includes('07:05'), `Harus memakai separator titik dua HH:mm, dapat: ${snapWinter}`);
    assert.ok(snapWinter.endsWith('EST'), `Musim dingin NY harus EST, dapat: ${snapWinter}`);
    assert.ok(snapSummer.includes('08:05'), `Harus memakai separator titik dua HH:mm, dapat: ${snapSummer}`);
    assert.ok(snapSummer.endsWith('EDT'), `Musim panas NY harus EDT, dapat: ${snapSummer}`);

    assert.equal(getTimezoneShortLabel('America/New_York', winterNy), 'EST');
    assert.equal(getTimezoneShortLabel('America/New_York', summerNy), 'EDT');
    assert.equal(getTimezoneShortLabel('Europe/London', winterNy), 'GMT');
    assert.equal(getTimezoneShortLabel('Europe/London', summerNy), 'BST');
  });
});
