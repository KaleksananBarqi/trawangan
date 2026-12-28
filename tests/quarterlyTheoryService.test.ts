import test from 'node:test';
import assert from 'node:assert/strict';
import {
  QT_QUARTER_COLORS,
  getQuarterlyTheorySummary,
} from '../src/lib/services/quarterlyTheoryService';

test('Quarterly Theory Service — Pure Time Engine', async (t) => {
  await t.test('1. QT_QUARTER_COLORS selaras dengan palet Okabe-Ito QuarterlyTheory.pine', () => {
    assert.deepEqual(QT_QUARTER_COLORS, {
      1: '#0072B2',
      2: '#E69F00',
      3: '#56B4E9',
      4: '#CC79A7',
      0: '#9CA3AF',
    });
  });

  await t.test('2. Paritas 7 lapis pada musim dingin (EST = UTC-5, Desember 2026)', () => {
    // Rabu 2026-12-09 10:00:00 EST = 2026-12-09 15:00:00 UTC
    // Trading day: tShifted = Rabu 16:00 EST (monIdx = 2 -> Weekly Q3)
    // tMon = 2026-12-07 (monDom = 7 -> Monthly Q1: floor((7-1)/7)+1 = 1)
    // tThu = 2026-12-10 (wMonth = 12 -> Yearly Q4, Quarterly Q3)
    // nySecOfDay = 36000; qtSecOfDay = (36000 - 64800 + 86400) % 86400 = 57600
    // Daily: floor(57600/21600)+1 = 3 (NY AM)
    // secInSession = 14400 -> 90m: floor(14400/5400)+1 = 3 (09:00-10:30 NY, sisa 1800s = 30m)
    // secIn90m = 3600 -> Micro: floor(3600/1350)+1 = 3 (09:45:00-10:07:30 NY, sisa 450s = 8m ceil)
    const now = new Date('2026-12-09T15:00:00Z');
    const summary = getQuarterlyTheorySummary(now, 'Asia/Jakarta');

    assert.equal(summary.isWeekend, false);
    assert.equal(summary.isFridayNonQ, false);
    assert.equal(summary.nyClockText, '10:00:00');
    assert.equal(summary.nyTzCode, 'EST');
    assert.equal(summary.referenceTzLabel, 'WIB');
    assert.equal(summary.layers.length, 7);

    const byId = Object.fromEntries(summary.layers.map((l) => [l.id, l]));
    assert.equal(byId.yearly.quarter, 4);
    assert.equal(byId.yearly.badgeText, 'Q4');
    assert.equal(byId.quarterly.quarter, 3);
    assert.equal(byId.quarterly.badgeText, 'Q3');
    assert.equal(byId.monthly.quarter, 1);
    assert.equal(byId.monthly.badgeText, 'Q1');
    assert.equal(byId.weekly.quarter, 3);
    assert.equal(byId.weekly.badgeText, 'Q3');
    assert.equal(byId.daily.quarter, 3);
    assert.equal(byId.daily.subLabel, 'NY AM');
    assert.equal(byId['90m'].quarter, 3);
    assert.equal(byId['90m'].remainingSeconds, 1800);
    assert.equal(byId['90m'].remainingText, '30m');
    assert.equal(byId.micro.quarter, 3);
    assert.equal(byId.micro.remainingSeconds, 450);
    assert.equal(byId.micro.accentColor, QT_QUARTER_COLORS[3]);
    assert.equal(summary.activeDaily.id, 'daily');
    assert.equal(summary.active90m.id, '90m');
    assert.equal(summary.activeMicro.id, 'micro');
  });

  await t.test('3. Paritas 7 lapis pada musim panas (EDT = UTC-4, Juli 2026) — DST otomatis', () => {
    // Selasa 2026-07-14 01:30:00 EDT = 2026-07-14 05:30:00 UTC
    // Trading day: tShifted = Selasa 07:30 EDT (monIdx = 1 -> Weekly Q2)
    // tMon = 2026-07-13 (monDom = 13 -> Monthly Q2: floor((13-1)/7)+1 = 2)
    // tThu = 2026-07-16 (wMonth = 7 -> Yearly Q3, Quarterly Q1)
    // Daily: 01:30 NY -> Q2 London (secInSession = 5400s -> 90m Q2, Micro Q1)
    const now = new Date('2026-07-14T05:30:00Z');
    const summary = getQuarterlyTheorySummary(now, 'UTC');

    assert.equal(summary.nyClockText, '01:30:00');
    assert.equal(summary.nyTzCode, 'EDT');
    assert.equal(summary.referenceTzLabel, 'UTC');

    const byId = Object.fromEntries(summary.layers.map((l) => [l.id, l]));
    assert.equal(byId.yearly.quarter, 3);
    assert.equal(byId.quarterly.quarter, 1);
    assert.equal(byId.monthly.quarter, 2);
    assert.equal(byId.weekly.quarter, 2);
    assert.equal(byId.daily.quarter, 2);
    assert.equal(byId.daily.subLabel, 'London');
    assert.equal(byId['90m'].quarter, 2);
    assert.equal(byId['90m'].remainingSeconds, 5400);
    assert.equal(byId.micro.quarter, 1);
    assert.equal(byId.micro.remainingSeconds, 1350);
  });

  await t.test('4. Batas pergantian hari trading 17:59:59 -> 18:00:00 NY (EST)', () => {
    // Senin 2026-12-07 17:59:59 EST = 22:59:59 UTC (masih Weekly Q1, Daily Q4 NY PM, 90m Q4, Micro Q4)
    const before = getQuarterlyTheorySummary(new Date('2026-12-07T22:59:59Z'), 'UTC');
    const beforeById = Object.fromEntries(before.layers.map((l) => [l.id, l]));
    assert.equal(beforeById.weekly.quarter, 1);
    assert.equal(beforeById.daily.quarter, 4);
    assert.equal(beforeById.daily.subLabel, 'NY PM');
    assert.equal(beforeById['90m'].quarter, 4);
    assert.equal(beforeById.micro.quarter, 4);
    assert.equal(beforeById.daily.remainingSeconds, 1);

    // Senin 2026-12-07 18:00:00 EST = 23:00:00 UTC (masuk Weekly Q2, Daily Q1 Asia, 90m Q1, Micro Q1)
    const after = getQuarterlyTheorySummary(new Date('2026-12-07T23:00:00Z'), 'UTC');
    const afterById = Object.fromEntries(after.layers.map((l) => [l.id, l]));
    assert.equal(afterById.weekly.quarter, 2);
    assert.equal(afterById.daily.quarter, 1);
    assert.equal(afterById.daily.subLabel, 'Asia');
    assert.equal(afterById['90m'].quarter, 1);
    assert.equal(afterById.micro.quarter, 1);
    assert.equal(afterById.daily.remainingSeconds, 21600);
  });

  await t.test('5. Friday (Non-Q) -> Friday 18:00 NY (Weekend) -> Sunday 17:59 -> Sunday 18:00 NY', () => {
    // Jumat 2026-12-11 10:00 EST = 15:00 UTC (Weekly = Fri Non-Q, Daily/90m/Micro tetap aktif)
    const friTrading = getQuarterlyTheorySummary(new Date('2026-12-11T15:00:00Z'), 'UTC');
    const friById = Object.fromEntries(friTrading.layers.map((l) => [l.id, l]));
    assert.equal(friTrading.isWeekend, false);
    assert.equal(friTrading.isFridayNonQ, true);
    assert.equal(friById.weekly.quarter, 0);
    assert.equal(friById.weekly.badgeText, 'Fri');
    assert.equal(friById.weekly.subLabel, 'Non-Q');
    assert.equal(friById.weekly.accentColor, QT_QUARTER_COLORS[0]);
    assert.equal(friById.daily.quarter, 3);
    assert.equal(friById['90m'].quarter, 3);
    assert.equal(friById.micro.quarter, 3);

    // Jumat 2026-12-11 18:00 EST = 23:00 UTC (mulai Weekend, countdown 2d menuju Minggu 18:00 NY)
    const friWknd = getQuarterlyTheorySummary(new Date('2026-12-11T23:00:00Z'), 'UTC');
    const friWkndById = Object.fromEntries(friWknd.layers.map((l) => [l.id, l]));
    assert.equal(friWknd.isWeekend, true);
    assert.equal(friWknd.isFridayNonQ, false);
    assert.equal(friWkndById.weekly.badgeText, 'Wknd');
    assert.equal(friWkndById.weekly.progressRatio, 0);
    assert.equal(friWkndById.daily.quarter, 0);
    assert.equal(friWkndById['90m'].quarter, 0);
    assert.equal(friWkndById.micro.quarter, 0);
    assert.equal(friWknd.pillText, 'QT Wknd · Q1 in 2d');

    // Minggu 2026-12-13 17:59 EST = 22:59 UTC (1m sebelum Weekly Q1)
    const sunBefore = getQuarterlyTheorySummary(new Date('2026-12-13T22:59:00Z'), 'Asia/Jakarta');
    assert.equal(sunBefore.isWeekend, true);
    assert.equal(sunBefore.pillText, 'QT Wknd · Q1 in 1m');
    assert.equal(sunBefore.upcomingMilestones[0]?.title, 'Weekly Q1 / Asia Q1');
    assert.equal(sunBefore.upcomingMilestones[0]?.nyTimeText, 'Sun 18:00 NY');
    assert.equal(sunBefore.upcomingMilestones[0]?.minutesUntil, 1);

    // Minggu 2026-12-13 18:00 EST = 23:00 UTC (Weekly Q1 / Asia Q1 aktif!)
    const sunOpen = getQuarterlyTheorySummary(new Date('2026-12-13T23:00:00Z'), 'Asia/Jakarta');
    const sunOpenById = Object.fromEntries(sunOpen.layers.map((l) => [l.id, l]));
    assert.equal(sunOpen.isWeekend, false);
    assert.equal(sunOpenById.weekly.quarter, 1);
    assert.equal(sunOpenById.daily.quarter, 1);
    assert.equal(sunOpenById.daily.subLabel, 'Asia');
    assert.equal(sunOpenById['90m'].quarter, 1);
    assert.equal(sunOpenById.micro.quarter, 1);
    assert.equal(sunOpen.pillText, 'Q1 ASIA · 90m Q1 · 1h 30m');
  });

  await t.test('6. Deteksi seluruh 7 active windows & prioritas pillText (Macro > SB > Default)', () => {
    // Selasa 2026-12-08 (EST = UTC-5)
    // 03:30 EST = 08:30 UTC -> Silver Bullet London aktif (30m tersisa)
    const sbLdn = getQuarterlyTheorySummary(new Date('2026-12-08T08:30:00Z'), 'UTC');
    assert.deepEqual(
      sbLdn.activeWindows.map((w) => w.id),
      ['sb_london']
    );
    assert.equal(sbLdn.pillText, 'SB LDN · 30m');

    // 09:15 EST = 14:15 UTC -> Best NY 90m aktif (1h 15m tersisa), belum Macro/SB -> pill default
    const best90 = getQuarterlyTheorySummary(new Date('2026-12-08T14:15:00Z'), 'UTC');
    assert.deepEqual(
      best90.activeWindows.map((w) => w.id),
      ['best_ny_90m']
    );
    assert.equal(best90.pillText, 'Q3 NY AM · 90m Q3 · 1h 15m');

    // 10:03 EST = 15:03 UTC -> Macro 1 (12m), SB NY AM (57m), Best NY 90m (27m) -> Macro menang!
    const macro1 = getQuarterlyTheorySummary(new Date('2026-12-08T15:03:00Z'), 'UTC');
    assert.deepEqual(
      macro1.activeWindows.map((w) => w.id),
      ['macro_1', 'sb_ny_am', 'best_ny_90m']
    );
    assert.equal(macro1.activeWindows[0].remainingMinutes, 12);
    assert.equal(macro1.pillText, 'MACRO · Q3 NY AM · 12m');

    // 10:50 EST = 15:50 UTC -> Macro 2 (25m) & SB NY AM (10m) -> Macro menang!
    const macro2 = getQuarterlyTheorySummary(new Date('2026-12-08T15:50:00Z'), 'UTC');
    assert.deepEqual(
      macro2.activeWindows.map((w) => w.id),
      ['macro_2', 'sb_ny_am']
    );
    assert.equal(macro2.pillText, 'MACRO · Q3 NY AM · 25m');

    // 12:00 EST = 17:00 UTC -> Macro 3 (15m tersisa, sudah masuk Daily Q4 NY PM)
    const macro3 = getQuarterlyTheorySummary(new Date('2026-12-08T17:00:00Z'), 'UTC');
    assert.deepEqual(
      macro3.activeWindows.map((w) => w.id),
      ['macro_3']
    );
    assert.equal(macro3.pillText, 'MACRO · Q4 NY PM · 15m');

    // 14:20 EST = 19:20 UTC -> Silver Bullet NY PM (40m tersisa)
    const sbPm = getQuarterlyTheorySummary(new Date('2026-12-08T19:20:00Z'), 'UTC');
    assert.deepEqual(
      sbPm.activeWindows.map((w) => w.id),
      ['sb_ny_pm']
    );
    assert.equal(sbPm.pillText, 'SB NY PM · 40m');

    // Sabtu 2026-12-12 10:03 EST = 15:03 UTC -> tidak boleh ada active window saat weekend!
    const sat = getQuarterlyTheorySummary(new Date('2026-12-12T15:03:00Z'), 'UTC');
    assert.equal(sat.isWeekend, true);
    assert.equal(sat.activeWindows.length, 0);
  });

  await t.test('7. True Opens & upcomingMilestones (5 item kronologis, True Week/Month/Year Open)', () => {
    // Senin 2026-12-07 17:00 EST = 22:00 UTC -> 1h ke True Week Open (18:00 EST) & 2h 30m ke True Asia Open
    const beforeWeekOpen = getQuarterlyTheorySummary(new Date('2026-12-07T22:00:00Z'), 'Asia/Jakarta');
    assert.equal(beforeWeekOpen.upcomingMilestones.length, 5);
    assert.equal(beforeWeekOpen.upcomingMilestones[0].title, 'True Week Open');
    assert.equal(beforeWeekOpen.upcomingMilestones[0].kind, 'true_open');
    assert.equal(beforeWeekOpen.upcomingMilestones[0].nyTimeText, '18:00 NY');
    assert.equal(beforeWeekOpen.upcomingMilestones[0].minutesUntil, 60);
    assert.equal(beforeWeekOpen.nextTransitionSummary, 'Next: True Week Open in 1h');
    assert.ok(beforeWeekOpen.upcomingMilestones.some((m) => m.title === 'True Asia Open'));

    // Verifikasi urutan kronologis ketat
    for (let i = 1; i < beforeWeekOpen.upcomingMilestones.length; i++) {
      assert.ok(
        beforeWeekOpen.upcomingMilestones[i].minutesUntil >=
          beforeWeekOpen.upcomingMilestones[i - 1].minutesUntil
      );
    }

    // Minggu 2026-12-13 20:00 EST = 2026-12-14 01:00 UTC -> 4h ke True Month Open (Senin ke-2 Des = 14 Des 00:00 NY)
    const beforeMonthOpen = getQuarterlyTheorySummary(new Date('2026-12-14T01:00:00Z'), 'UTC');
    assert.equal(beforeMonthOpen.upcomingMilestones[0].title, 'True Month Open');
    assert.equal(beforeMonthOpen.upcomingMilestones[0].nyTimeText, 'Mon 00:00 NY');
    assert.equal(beforeMonthOpen.upcomingMilestones[0].minutesUntil, 240);

    // Minggu 2027-04-04 20:00 EDT = 2027-04-05 00:00 UTC -> 4h ke True Year Open (Senin pertama April 2027 = 5 Apr 00:00 EDT)
    const beforeYearOpen = getQuarterlyTheorySummary(new Date('2027-04-05T00:00:00Z'), 'UTC');
    assert.equal(beforeYearOpen.upcomingMilestones[0].title, 'True Year Open');
    assert.equal(beforeYearOpen.upcomingMilestones[0].nyTimeText, 'Mon 00:00 NY');
    assert.equal(beforeYearOpen.upcomingMilestones[0].minutesUntil, 240);

    // Senin 2026-12-07 00:30 EST = 05:30 UTC -> True London Open (01:30 NY), SB LDN (03:00 NY), Daily Q3 (06:00 NY), True NY Open (07:30 NY)
    const earlyMon = getQuarterlyTheorySummary(new Date('2026-12-07T05:30:00Z'), 'Asia/Jakarta');
    assert.deepEqual(
      earlyMon.upcomingMilestones.map((m) => m.title),
      [
        'True London Open',
        'Silver Bullet London',
        'Daily Q3 (NY AM)',
        'True NY Open',
        'Best NY 90m',
      ]
    );
    // True London Open 01:30 EST = 13:30 WIB
    assert.equal(earlyMon.upcomingMilestones[0].refTimeText, '13:30 WIB');
  });

  await t.test('8. dailySegments24h menangani wrap-around 00:00 untuk WIB (EDT & EST) dan UTC', () => {
    // EST (Desember 2026): delta WIB (+420) - EST (-300) = +720m (+12 jam)
    // Q1 Asia (18:00-00:00 EST) = 06:00-12:00 WIB (25%..50%)
    // Q4 NY PM (12:00-18:00 EST) = 00:00-06:00 WIB (0%..25%)
    const estWib = getQuarterlyTheorySummary(new Date('2026-12-09T15:00:00Z'), 'Asia/Jakarta');
    assert.equal(estWib.dailySegments24h.length, 4);
    const q1Wib = estWib.dailySegments24h.find((s) => s.quarter === 1)!;
    const q3Wib = estWib.dailySegments24h.find((s) => s.quarter === 3)!;
    assert.equal(q1Wib.isActive, false);
    assert.equal(q3Wib.isActive, true);
    assert.equal(q1Wib.segments.length, 1);
    assert.ok(Math.abs(q1Wib.segments[0].startPct - 25) < 0.01);
    assert.ok(Math.abs(q1Wib.segments[0].endPct - 50) < 0.01);

    // EDT (Juli 2026): delta WIB (+420) - EDT (-240) = +660m (+11 jam)
    // Q4 NY PM (12:00-18:00 EDT) = 23:00-05:00 WIB -> WRAP-AROUND 2 segmen!
    const edtWib = getQuarterlyTheorySummary(new Date('2026-07-14T05:30:00Z'), 'Asia/Jakarta');
    const q4EdtWib = edtWib.dailySegments24h.find((s) => s.quarter === 4)!;
    assert.equal(q4EdtWib.segments.length, 2);
    assert.equal(q4EdtWib.segments[0].startPct, 0);
    assert.ok(Math.abs(q4EdtWib.segments[0].endPct - (5 / 24) * 100) < 0.01);
    assert.ok(Math.abs(q4EdtWib.segments[1].startPct - (23 / 24) * 100) < 0.01);
    assert.equal(q4EdtWib.segments[1].endPct, 100);

    // EST pada UTC: delta 0 - (-300) = +300m (+5 jam)
    // Q1 Asia (18:00-00:00 EST) = 23:00-05:00 UTC -> WRAP-AROUND 2 segmen!
    const estUtc = getQuarterlyTheorySummary(new Date('2026-12-09T15:00:00Z'), 'UTC');
    const q1Utc = estUtc.dailySegments24h.find((s) => s.quarter === 1)!;
    assert.equal(q1Utc.segments.length, 2);
    assert.equal(q1Utc.segments[0].startPct, 0);
    assert.ok(Math.abs(q1Utc.segments[0].endPct - (5 / 24) * 100) < 0.01);
    assert.ok(Math.abs(q1Utc.segments[1].startPct - (23 / 24) * 100) < 0.01);
    assert.equal(q1Utc.segments[1].endPct, 100);

    // Weekend: seluruh segmen isActive = false dan timelineMarkers24h kosong
    const wknd = getQuarterlyTheorySummary(new Date('2026-12-12T15:00:00Z'), 'UTC');
    assert.ok(wknd.dailySegments24h.every((s) => s.isActive === false));
    assert.equal(wknd.timelineMarkers24h.length, 0);
  });

  await t.test('9. timelineMarkers24h memetakan True Opens, Macros, dan Silver Bullets dalam 0..100%', () => {
    // 2026-12-09 EST di WIB (+12h):
    // True Day Open (00:00 EST = 12:00 WIB -> 50%)
    // Macro 3 (11:45-12:15 EST = 23:45-00:15 WIB -> WRAP-AROUND 2 marker!)
    const summaryWib = getQuarterlyTheorySummary(new Date('2026-12-09T15:00:00Z'), 'Asia/Jakarta');
    assert.ok(summaryWib.timelineMarkers24h.length >= 11);

    for (const marker of summaryWib.timelineMarkers24h) {
      assert.ok(marker.pct >= 0 && marker.pct <= 100, `${marker.id} pct di luar batas: ${marker.pct}`);
      if (marker.endPct !== undefined) {
        assert.ok(
          marker.endPct >= marker.pct && marker.endPct <= 100,
          `${marker.id} endPct tidak valid: ${marker.pct}..${marker.endPct}`
        );
      }
    }

    const trueDayOpen = summaryWib.timelineMarkers24h.find((m) => m.id === 'true_day_open')!;
    assert.ok(trueDayOpen);
    assert.equal(trueDayOpen.kind, 'true_open');
    assert.ok(Math.abs(trueDayOpen.pct - 50) < 0.01);

    const macro3Markers = summaryWib.timelineMarkers24h.filter((m) => m.id.startsWith('macro_3'));
    assert.equal(macro3Markers.length, 2, 'Macro 3 di WIB (EST) harus dipecah melewati 00:00');
    assert.equal(macro3Markers[0].pct, 0);
    assert.ok(Math.abs(macro3Markers[0].endPct! - (15 / 1440) * 100) < 0.01);
    assert.ok(Math.abs(macro3Markers[1].pct - (1425 / 1440) * 100) < 0.01);
    assert.equal(macro3Markers[1].endPct, 100);

    const sbNyAm = summaryWib.timelineMarkers24h.find((m) => m.id === 'sb_ny_am')!;
    assert.ok(sbNyAm);
    assert.equal(sbNyAm.kind, 'silver_bullet');
    // 10:00-11:00 EST = 22:00-23:00 WIB
    assert.ok(Math.abs(sbNyAm.pct - (22 / 24) * 100) < 0.01);
    assert.ok(Math.abs(sbNyAm.endPct! - (23 / 24) * 100) < 0.01);
  });
});
