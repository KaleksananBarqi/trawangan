/**
 * Quarterly Theory (QT) Cycle Clock Service
 * Modul kalkulasi murni waktu (stateless, zero DOM/store/Svelte) yang menjaga paritas
 * 1:1 dengan rumus 7 lapis pada QuarterlyTheory.pine (indicatorPresets.ts).
 */

import {
  formatDurationCompact,
  getTimezoneOffsetMinutes,
  getTimezoneShortCode,
} from './worldClockService';

const NY_TIMEZONE = 'America/New_York';
const SECONDS_PER_DAY = 86_400;
const SECONDS_PER_SESSION = 21_600; // 6 jam
const SECONDS_PER_90M = 5_400; // 90 menit
const SECONDS_PER_MICRO = 1_350; // 22.5 menit
const MINUTES_PER_DAY = 1_440;

const WEEKDAY_INDEX_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

const WEEKDAY_SHORT_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTH_SHORT_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

/** Palet warna Okabe-Ito untuk Q1–Q4 & Non-Q (identik dengan indicatorPresets.ts:1539-1544). */
export const QT_QUARTER_COLORS = {
  1: '#0072B2', // Q1 — Biru
  2: '#E69F00', // Q2 — Amber
  3: '#56B4E9', // Q3 — Cyan
  4: '#CC79A7', // Q4 — Magenta
  0: '#9CA3AF', // Non-Q (Friday / Weekend)
} as const;

export type QtQuarterNumber = 0 | 1 | 2 | 3 | 4;
export type QtLayerId = 'yearly' | 'quarterly' | 'monthly' | 'weekly' | 'daily' | '90m' | 'micro';
export type QtDailySessionName = 'Asia' | 'London' | 'NY AM' | 'NY PM';
export type QtMilestoneKind = 'quarter_shift' | 'true_open' | 'macro' | 'silver_bullet' | 'best_ny_90m';

export interface QtLayerState {
  id: QtLayerId;
  label: string;
  quarter: QtQuarterNumber;
  badgeText: string;
  subLabel?: string;
  accentColor: string;
  progressRatio: number;
  remainingSeconds: number;
  remainingText: string;
}

export interface QtActiveWindow {
  id: string;
  kind: 'macro' | 'silver_bullet' | 'best_ny_90m';
  shortLabel: string;
  label: string;
  remainingMinutes: number;
  countdownText: string;
}

export interface QtUpcomingMilestone {
  id: string;
  kind: QtMilestoneKind;
  title: string;
  nyTimeText: string;
  refTimeText: string;
  minutesUntil: number;
  countdownText: string;
}

export interface QtDailySegment24h {
  quarter: 1 | 2 | 3 | 4;
  label: QtDailySessionName;
  shortCode: string;
  accentColor: string;
  segments: Array<{ startPct: number; endPct: number }>;
  isActive: boolean;
}

export interface QtTimelineMarker24h {
  id: string;
  kind: 'true_open' | 'macro' | 'silver_bullet';
  label: string;
  pct: number;
  endPct?: number;
}

export interface QuarterlyTheorySummary {
  isWeekend: boolean;
  isFridayNonQ: boolean;
  nyClockText: string;
  nyTzCode: string;
  referenceTzLabel: string;
  nowCursorPct: number;
  layers: QtLayerState[];
  activeDaily: QtLayerState;
  active90m: QtLayerState;
  activeMicro: QtLayerState;
  activeWindows: QtActiveWindow[];
  pillText: string;
  pillAccentColor: string;
  nextTransitionSummary: string;
  dailySegments24h: QtDailySegment24h[];
  timelineMarkers24h: QtTimelineMarker24h[];
  upcomingMilestones: QtUpcomingMilestone[];
}

interface ZonedParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
  weekdayIndex: number; // 0=Sun..6=Sat
  hour: number;
  minute: number;
  second: number;
}

const DAILY_SESSION_NAMES: Record<1 | 2 | 3 | 4, QtDailySessionName> = {
  1: 'Asia',
  2: 'London',
  3: 'NY AM',
  4: 'NY PM',
};

const DAILY_PILL_CODES: Record<1 | 2 | 3 | 4, string> = {
  1: 'ASIA',
  2: 'LDN',
  3: 'NY AM',
  4: 'NY PM',
};

interface MilestoneCandidate {
  id: string;
  kind: QtMilestoneKind;
  title: string;
  targetUtcMs: number;
  nyWeekday: number; // 0=Sun..6=Sat
  nyHour: number;
  nyMinute: number;
  forceShowNyWeekday?: boolean;
  priority: number; // tie-breaker saat timestamp sama (lebih kecil lebih dulu)
}

/** Mengembalikan tanggal (UTC calendar day) Senin ke-n dalam suatu bulan (1-indexed). */
function getNthMondayDayOfMonth(year: number, month: number, nth: number): number {
  const firstDow = new Date(Date.UTC(year, month - 1, 1)).getUTCDay(); // 0=Sun..6=Sat
  const firstMonday = 1 + ((8 - firstDow) % 7);
  return firstMonday + (nth - 1) * 7;
}

function formatMilestoneNyTime(
  candidate: MilestoneCandidate,
  nowNyParts: ZonedParts
): string {
  const hhmm = `${pad2(candidate.nyHour)}:${pad2(candidate.nyMinute)}`;
  const targetNyParts = getZonedParts(new Date(candidate.targetUtcMs), NY_TIMEZONE);
  const sameNyDay =
    targetNyParts.year === nowNyParts.year &&
    targetNyParts.month === nowNyParts.month &&
    targetNyParts.day === nowNyParts.day;
  if (!sameNyDay || candidate.forceShowNyWeekday) {
    return `${WEEKDAY_SHORT_NAMES[candidate.nyWeekday]} ${hhmm} NY`;
  }
  return `${hhmm} NY`;
}

function formatMilestoneRefTime(
  targetUtcMs: number,
  nowRefParts: ZonedParts,
  refTz: string,
  refTzLabel: string
): string {
  const refParts = getZonedParts(new Date(targetUtcMs), refTz);
  const hhmm = `${pad2(refParts.hour)}:${pad2(refParts.minute)}`;
  const sameRefDay =
    refParts.year === nowRefParts.year &&
    refParts.month === nowRefParts.month &&
    refParts.day === nowRefParts.day;
  if (!sameRefDay) {
    return `${WEEKDAY_SHORT_NAMES[refParts.weekdayIndex]} ${hhmm} ${refTzLabel}`;
  }
  return `${hhmm} ${refTzLabel}`;
}

/**
 * Membangun 5 milestone terdekat secara kronologis dari waktu `nowMs`.
 * Pada akhir pekan, kandidat weekday-only dilewati sehingga item pertama selalu
 * `Weekly Q1 / Asia Q1` (Minggu 18:00 NY).
 */
function buildUpcomingMilestones(
  nowMs: number,
  nyParts: ZonedParts,
  refParts: ZonedParts,
  referenceTz: string,
  referenceTzLabel: string
): QtUpcomingMilestone[] {
  const candidates: MilestoneCandidate[] = [];

  const push = (
    id: string,
    kind: QtMilestoneKind,
    title: string,
    y: number,
    m: number,
    d: number,
    hour: number,
    minute: number,
    priority: number,
    forceShowNyWeekday = false
  ) => {
    const targetUtcMs = nyLocalToUtcMs(y, m, d, hour, minute, 0);
    if (targetUtcMs <= nowMs) return;
    const nyWeekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    candidates.push({
      id,
      kind,
      title,
      targetUtcMs,
      nyWeekday,
      nyHour: hour,
      nyMinute: minute,
      forceShowNyWeekday,
      priority,
    });
  };

  // Telusuri 10 hari kalender NY ke depan untuk milestone harian/mingguan
  for (let offset = 0; offset <= 10; offset++) {
    const dayDate = new Date(Date.UTC(nyParts.year, nyParts.month - 1, nyParts.day + offset));
    const y = dayDate.getUTCFullYear();
    const m = dayDate.getUTCMonth() + 1;
    const d = dayDate.getUTCDate();
    const dow = dayDate.getUTCDay(); // 0=Sun..6=Sat
    const dayKey = `${y}-${pad2(m)}-${pad2(d)}`;

    // Pembukaan minggu (Minggu 18:00 NY -> Weekly Q1 / Asia Q1)
    if (dow === 0) {
      push(`weekly_q1_${dayKey}`, 'quarter_shift', 'Weekly Q1 / Asia Q1', y, m, d, 18, 0, 0, true);
      push(`true_asia_open_${dayKey}`, 'true_open', 'True Asia Open', y, m, d, 19, 30, 1);
    }

    // Sesi intraday hari kerja (Senin–Jumat)
    if (dow >= 1 && dow <= 5) {
      push(`true_day_open_${dayKey}`, 'true_open', 'True Day Open', y, m, d, 0, 0, 1);
      push(`daily_q2_${dayKey}`, 'quarter_shift', 'Daily Q2 (London)', y, m, d, 0, 0, 2);
      push(`true_london_open_${dayKey}`, 'true_open', 'True London Open', y, m, d, 1, 30, 1);
      push(`sb_london_${dayKey}`, 'silver_bullet', 'Silver Bullet London', y, m, d, 3, 0, 2);
      push(`daily_q3_${dayKey}`, 'quarter_shift', 'Daily Q3 (NY AM)', y, m, d, 6, 0, 2);
      push(`true_ny_open_${dayKey}`, 'true_open', 'True NY Open', y, m, d, 7, 30, 1);
      push(`best_ny_90m_${dayKey}`, 'best_ny_90m', 'Best NY 90m', y, m, d, 9, 0, 2);
      push(`macro_1_${dayKey}`, 'macro', 'Macro Window 1', y, m, d, 9, 45, 2);
      push(`sb_ny_am_${dayKey}`, 'silver_bullet', 'Silver Bullet NY AM', y, m, d, 10, 0, 2);
      push(`macro_2_${dayKey}`, 'macro', 'Macro Window 2', y, m, d, 10, 45, 2);
      push(`macro_3_${dayKey}`, 'macro', 'Macro Window 3', y, m, d, 11, 45, 2);
      push(`daily_q4_${dayKey}`, 'quarter_shift', 'Daily Q4 (NY PM)', y, m, d, 12, 0, 2);
      push(`true_afternoon_open_${dayKey}`, 'true_open', 'True Afternoon Open', y, m, d, 13, 30, 1);
      push(`sb_ny_pm_${dayKey}`, 'silver_bullet', 'Silver Bullet NY PM', y, m, d, 14, 0, 2);
    }

    // Pergantian hari trading 18:00 NY pada Senin–Kamis
    if (dow === 1) {
      push(`true_week_open_${dayKey}`, 'true_open', 'True Week Open', y, m, d, 18, 0, 0);
      push(`weekly_q2_${dayKey}`, 'quarter_shift', 'Weekly Q2 / Asia Q1', y, m, d, 18, 0, 1);
      push(`true_asia_open_${dayKey}`, 'true_open', 'True Asia Open', y, m, d, 19, 30, 1);
    } else if (dow === 2) {
      push(`weekly_q3_${dayKey}`, 'quarter_shift', 'Weekly Q3 / Asia Q1', y, m, d, 18, 0, 1);
      push(`true_asia_open_${dayKey}`, 'true_open', 'True Asia Open', y, m, d, 19, 30, 1);
    } else if (dow === 3) {
      push(`weekly_q4_${dayKey}`, 'quarter_shift', 'Weekly Q4 / Asia Q1', y, m, d, 18, 0, 1);
      push(`true_asia_open_${dayKey}`, 'true_open', 'True Asia Open', y, m, d, 19, 30, 1);
    } else if (dow === 4) {
      push(`weekly_fri_${dayKey}`, 'quarter_shift', 'Friday (Non-Q) / Asia Q1', y, m, d, 18, 0, 1);
      push(`true_asia_open_${dayKey}`, 'true_open', 'True Asia Open', y, m, d, 19, 30, 1);
    }
  }

  // True Month Open (Senin penuh ke-2 bulan berjalan atau 2 bulan berikutnya)
  for (let mOffset = 0; mOffset <= 2; mOffset++) {
    const tmp = new Date(Date.UTC(nyParts.year, nyParts.month - 1 + mOffset, 1));
    const y = tmp.getUTCFullYear();
    const m = tmp.getUTCMonth() + 1;
    const secondMonday = getNthMondayDayOfMonth(y, m, 2);
    push(
      `true_month_open_${y}-${pad2(m)}`,
      'true_open',
      'True Month Open',
      y,
      m,
      secondMonday,
      0,
      0,
      0,
      true
    );
  }

  // True Year Open (Senin pertama bulan April 00:00 NY)
  for (let yOffset = 0; yOffset <= 1; yOffset++) {
    const y = nyParts.year + yOffset;
    const firstAprilMon = getNthMondayDayOfMonth(y, 4, 1);
    push(
      `true_year_open_${y}`,
      'true_open',
      'True Year Open',
      y,
      4,
      firstAprilMon,
      0,
      0,
      0,
      true
    );
  }

  candidates.sort((a, b) => {
    if (a.targetUtcMs !== b.targetUtcMs) return a.targetUtcMs - b.targetUtcMs;
    return a.priority - b.priority;
  });

  return candidates.slice(0, 5).map((c) => {
    const minutesUntil = Math.max(1, Math.ceil((c.targetUtcMs - nowMs) / 60_000));
    return {
      id: c.id,
      kind: c.kind,
      title: c.title,
      nyTimeText: formatMilestoneNyTime(c, nyParts),
      refTimeText: formatMilestoneRefTime(c.targetUtcMs, refParts, referenceTz, referenceTzLabel),
      minutesUntil,
      countdownText: formatDurationCompact(minutesUntil),
    };
  });
}

interface QtWindowDefinition {
  id: string;
  kind: 'macro' | 'silver_bullet' | 'best_ny_90m';
  shortLabel: string;
  label: string;
  startMinuteNy: number;
  endMinuteNy: number;
}

/** Definisi 7 window aktif QT (urut prioritas: Macro -> Silver Bullet -> Best NY 90m). */
const ACTIVE_WINDOW_DEFS: QtWindowDefinition[] = [
  {
    id: 'macro_1',
    kind: 'macro',
    shortLabel: 'MACRO',
    label: 'Macro Window 1 (09:45–10:15 NY)',
    startMinuteNy: 9 * 60 + 45,
    endMinuteNy: 10 * 60 + 15,
  },
  {
    id: 'macro_2',
    kind: 'macro',
    shortLabel: 'MACRO',
    label: 'Macro Window 2 (10:45–11:15 NY)',
    startMinuteNy: 10 * 60 + 45,
    endMinuteNy: 11 * 60 + 15,
  },
  {
    id: 'macro_3',
    kind: 'macro',
    shortLabel: 'MACRO',
    label: 'Macro Window 3 (11:45–12:15 NY)',
    startMinuteNy: 11 * 60 + 45,
    endMinuteNy: 12 * 60 + 15,
  },
  {
    id: 'sb_london',
    kind: 'silver_bullet',
    shortLabel: 'SB LDN',
    label: 'Silver Bullet London (03:00–04:00 NY)',
    startMinuteNy: 3 * 60,
    endMinuteNy: 4 * 60,
  },
  {
    id: 'sb_ny_am',
    kind: 'silver_bullet',
    shortLabel: 'SB NY AM',
    label: 'Silver Bullet NY AM (10:00–11:00 NY)',
    startMinuteNy: 10 * 60,
    endMinuteNy: 11 * 60,
  },
  {
    id: 'sb_ny_pm',
    kind: 'silver_bullet',
    shortLabel: 'SB NY PM',
    label: 'Silver Bullet NY PM (14:00–15:00 NY)',
    startMinuteNy: 14 * 60,
    endMinuteNy: 15 * 60,
  },
  {
    id: 'best_ny_90m',
    kind: 'best_ny_90m',
    shortLabel: 'BEST 90m',
    label: 'Best NY 90m (09:00–10:30 NY)',
    startMinuteNy: 9 * 60,
    endMinuteNy: 10 * 60 + 30,
  },
];

const DAILY_SEGMENT_DEFS: Array<{
  quarter: 1 | 2 | 3 | 4;
  label: QtDailySessionName;
  shortCode: string;
  startMinuteNy: number;
  endMinuteNy: number;
}> = [
  { quarter: 1, label: 'Asia', shortCode: 'Q1', startMinuteNy: 18 * 60, endMinuteNy: 24 * 60 },
  { quarter: 2, label: 'London', shortCode: 'Q2', startMinuteNy: 0, endMinuteNy: 6 * 60 },
  { quarter: 3, label: 'NY AM', shortCode: 'Q3', startMinuteNy: 6 * 60, endMinuteNy: 12 * 60 },
  { quarter: 4, label: 'NY PM', shortCode: 'Q4', startMinuteNy: 12 * 60, endMinuteNy: 18 * 60 },
];

const TRUE_OPEN_MARKER_DEFS: Array<{ id: string; label: string; minuteNy: number }> = [
  { id: 'true_day_open', label: 'True Day Open', minuteNy: 0 },
  { id: 'true_london_open', label: 'True London Open', minuteNy: 1 * 60 + 30 },
  { id: 'true_ny_open', label: 'True NY Open', minuteNy: 7 * 60 + 30 },
  { id: 'true_afternoon_open', label: 'True Afternoon Open', minuteNy: 13 * 60 + 30 },
  { id: 'true_asia_open', label: 'True Asia Open', minuteNy: 19 * 60 + 30 },
];

function wrapMinutes(minutes: number): number {
  return ((minutes % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
}

/** Membagi rentang menit 24 jam menjadi 1 atau 2 segmen persen (0..100) jika melewati 00:00. */
function splitRangeToPctSegments(
  startMinNy: number,
  endMinNy: number,
  deltaRefMinutes: number
): Array<{ startPct: number; endPct: number }> {
  const startRef = wrapMinutes(startMinNy + deltaRefMinutes);
  const endRef = wrapMinutes(endMinNy + deltaRefMinutes);

  if (startRef < endRef) {
    return [{ startPct: (startRef / MINUTES_PER_DAY) * 100, endPct: (endRef / MINUTES_PER_DAY) * 100 }];
  }

  const segments: Array<{ startPct: number; endPct: number }> = [];
  if (endRef > 0) {
    segments.push({ startPct: 0, endPct: (endRef / MINUTES_PER_DAY) * 100 });
  }
  if (startRef < MINUTES_PER_DAY) {
    segments.push({ startPct: (startRef / MINUTES_PER_DAY) * 100, endPct: 100 });
  }
  return segments;
}

function buildDailySegments24h(
  deltaRefMinutes: number,
  activeQuarter: QtQuarterNumber
): QtDailySegment24h[] {
  return DAILY_SEGMENT_DEFS.map((def) => ({
    quarter: def.quarter,
    label: def.label,
    shortCode: def.shortCode,
    accentColor: QT_QUARTER_COLORS[def.quarter],
    segments: splitRangeToPctSegments(def.startMinuteNy, def.endMinuteNy, deltaRefMinutes),
    isActive: activeQuarter === def.quarter,
  }));
}

function buildTimelineMarkers24h(deltaRefMinutes: number): QtTimelineMarker24h[] {
  const markers: QtTimelineMarker24h[] = [];

  for (const open of TRUE_OPEN_MARKER_DEFS) {
    const refMin = wrapMinutes(open.minuteNy + deltaRefMinutes);
    markers.push({
      id: open.id,
      kind: 'true_open',
      label: open.label,
      pct: (refMin / MINUTES_PER_DAY) * 100,
    });
  }

  for (const win of ACTIVE_WINDOW_DEFS) {
    if (win.kind === 'best_ny_90m') continue;
    const markerKind: 'macro' | 'silver_bullet' = win.kind;
    const segs = splitRangeToPctSegments(win.startMinuteNy, win.endMinuteNy, deltaRefMinutes);
    segs.forEach((seg, idx) => {
      markers.push({
        id: idx === 0 ? win.id : `${win.id}_wrap`,
        kind: markerKind,
        label: win.shortLabel,
        pct: seg.startPct,
        endPct: seg.endPct,
      });
    });
  }

  return markers;
}

const ZONED_FORMATTER_CACHE = new Map<string, Intl.DateTimeFormat>();

function getZonedFormatter(timezone: string): Intl.DateTimeFormat {
  let formatter = ZONED_FORMATTER_CACHE.get(timezone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      weekday: 'short',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
      hourCycle: 'h23',
    });
    ZONED_FORMATTER_CACHE.set(timezone, formatter);
  }
  return formatter;
}

function getZonedParts(date: Date, timezone: string): ZonedParts {
  const formatter = getZonedFormatter(timezone);

  const out: ZonedParts = {
    year: 1970,
    month: 1,
    day: 1,
    weekdayIndex: 0,
    hour: 0,
    minute: 0,
    second: 0,
  };

  for (const part of formatter.formatToParts(date)) {
    if (part.type === 'year') out.year = parseInt(part.value, 10);
    else if (part.type === 'month') out.month = parseInt(part.value, 10);
    else if (part.type === 'day') out.day = parseInt(part.value, 10);
    else if (part.type === 'weekday') out.weekdayIndex = WEEKDAY_INDEX_MAP[part.value] ?? 0;
    else if (part.type === 'hour') out.hour = parseInt(part.value, 10) % 24;
    else if (part.type === 'minute') out.minute = parseInt(part.value, 10);
    else if (part.type === 'second') out.second = parseInt(part.value, 10);
  }

  return out;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function formatRemainingSeconds(seconds: number): string {
  const safe = Math.max(0, seconds);
  if (safe === 0) return '0m';
  return formatDurationCompact(Math.ceil(safe / 60));
}

/**
 * Mengonversi waktu dinding America/New_York ke timestamp UTC epoch ms (DST-aware).
 */
function nyLocalToUtcMs(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second = 0
): number {
  const targetWallMs = Date.UTC(year, month - 1, day, hour, minute, second);
  let guessMs = targetWallMs;
  for (let i = 0; i < 2; i++) {
    const offsetMin = getTimezoneOffsetMinutes(new Date(guessMs), NY_TIMEZONE);
    guessMs = targetWallMs - offsetMin * 60_000;
  }
  return guessMs;
}

/**
 * Menghitung state minggu trading (qYear, qQuart, qMonth) dari tanggal Senin (UTC calendar math)
 * persis seperti rumus Pine di indicatorPresets.ts:1568-1582.
 */
function computeWeekMetaFromMonUtcMs(monUtcMs: number): {
  monDom: number;
  wMonth: number;
  qYear: 1 | 2 | 3 | 4;
  qQuart: 1 | 2 | 3;
  qMonth: 1 | 2 | 3 | 4;
} {
  const monDate = new Date(monUtcMs);
  const thuDate = new Date(monUtcMs + 3 * SECONDS_PER_DAY * 1000);
  const monDom = monDate.getUTCDate();
  const wMonth = thuDate.getUTCMonth() + 1;
  const qYear = (Math.floor((wMonth - 1) / 3) + 1) as 1 | 2 | 3 | 4;
  const qQuart = (((wMonth - 1) % 3) + 1) as 1 | 2 | 3;
  const qMonth = Math.min(Math.floor((monDom - 1) / 7) + 1, 4) as 1 | 2 | 3 | 4;
  return { monDom, wMonth, qYear, qQuart, qMonth };
}

/** Mengubah Senin kalender trading menjadi timestamp pembukaan Minggu 18:00 NY. */
function weekStartUtcMsFromMonUtcMs(monUtcMs: number): number {
  const sunDate = new Date(monUtcMs - SECONDS_PER_DAY * 1000);
  return nyLocalToUtcMs(
    sunDate.getUTCFullYear(),
    sunDate.getUTCMonth() + 1,
    sunDate.getUTCDate(),
    18,
    0,
    0
  );
}

/** Mencari rentang mulai & berakhir saat nilai kuartal HTF tertentu (yearly/quarterly/monthly) aktif. */
function computeWeeklyBucketBounds(
  currentMonUtcMs: number,
  selector: (meta: ReturnType<typeof computeWeekMetaFromMonUtcMs>) => number
): { startUtcMs: number; endUtcMs: number } {
  const currentVal = selector(computeWeekMetaFromMonUtcMs(currentMonUtcMs));
  const weekMs = 7 * SECONDS_PER_DAY * 1000;

  let startMonUtcMs = currentMonUtcMs;
  for (let i = 0; i < 16; i++) {
    const prevMon = startMonUtcMs - weekMs;
    if (selector(computeWeekMetaFromMonUtcMs(prevMon)) !== currentVal) break;
    startMonUtcMs = prevMon;
  }

  let endMonUtcMs = currentMonUtcMs + weekMs;
  for (let i = 0; i < 16; i++) {
    if (selector(computeWeekMetaFromMonUtcMs(endMonUtcMs)) !== currentVal) break;
    endMonUtcMs += weekMs;
  }

  return {
    startUtcMs: weekStartUtcMsFromMonUtcMs(startMonUtcMs),
    endUtcMs: weekStartUtcMsFromMonUtcMs(endMonUtcMs),
  };
}

/**
 * Mengembalikan ringkasan lengkap QT Cycle Clock 7 lapis untuk waktu `now` dan zona referensi pengguna.
 */
export function getQuarterlyTheorySummary(
  now: Date = new Date(),
  referenceTz: string = 'UTC'
): QuarterlyTheorySummary {
  const safeRefTz = referenceTz || 'UTC';
  const nowMs = now.getTime();

  const nyParts = getZonedParts(now, NY_TIMEZONE);
  const nyTzCode = getTimezoneShortCode(now, NY_TIMEZONE);
  const nyClockText = `${pad2(nyParts.hour)}:${pad2(nyParts.minute)}:${pad2(nyParts.second)}`;
  const nySecOfDay = nyParts.hour * 3600 + nyParts.minute * 60 + nyParts.second;

  const refParts = getZonedParts(now, safeRefTz);
  const referenceTzLabel = getTimezoneShortCode(now, safeRefTz);
  const nowCursorPct = ((refParts.hour * 60 + refParts.minute + refParts.second / 60) / MINUTES_PER_DAY) * 100;

  // Pergeseran hari trading QT dimulai pukul 18:00 NY (persis QuarterlyTheory.pine)
  const shiftedParts = getZonedParts(new Date(nowMs + 6 * 3600 * 1000), NY_TIMEZONE);
  const monIdx = (shiftedParts.weekdayIndex + 6) % 7; // 0=Mon, 1=Tue, ..., 4=Fri, 5=Sat, 6=Sun
  const isWeekend = monIdx === 5 || monIdx === 6;
  const isFridayNonQ = !isWeekend && monIdx === 4;

  const shiftedDayUtcMs = Date.UTC(shiftedParts.year, shiftedParts.month - 1, shiftedParts.day);
  const currentMonUtcMs = shiftedDayUtcMs - monIdx * SECONDS_PER_DAY * 1000;
  const weekMeta = computeWeekMetaFromMonUtcMs(currentMonUtcMs);

  // Hitung batas untuk Yearly, Quarterly, Monthly
  const yearBounds = computeWeeklyBucketBounds(currentMonUtcMs, (m) => m.qYear);
  const quartBounds = computeWeeklyBucketBounds(currentMonUtcMs, (m) => m.wMonth);
  const monthBounds = computeWeeklyBucketBounds(currentMonUtcMs, (m) => m.wMonth * 10 + m.qMonth);

  const buildHtfLayer = (
    id: 'yearly' | 'quarterly' | 'monthly',
    label: string,
    quarter: 1 | 2 | 3 | 4,
    bounds: { startUtcMs: number; endUtcMs: number },
    subLabel?: string
  ): QtLayerState => {
    const duration = Math.max(1, bounds.endUtcMs - bounds.startUtcMs);
    const remainingSeconds = Math.max(0, Math.ceil((bounds.endUtcMs - nowMs) / 1000));
    return {
      id,
      label,
      quarter,
      badgeText: `Q${quarter}`,
      subLabel,
      accentColor: QT_QUARTER_COLORS[quarter],
      progressRatio: clamp01((nowMs - bounds.startUtcMs) / duration),
      remainingSeconds,
      remainingText: formatRemainingSeconds(remainingSeconds),
    };
  };

  // Hitung waktu menuju pembukaan Weekly Q1 / Asia Q1 (Minggu 18:00 NY berikutnya)
  const daysToNextSunday =
    nyParts.weekdayIndex === 0 && nySecOfDay < 18 * 3600 ? 0 : 7 - nyParts.weekdayIndex;
  const nextSunDate = new Date(Date.UTC(nyParts.year, nyParts.month - 1, nyParts.day + daysToNextSunday));
  const nextSun1800UtcMs = nyLocalToUtcMs(
    nextSunDate.getUTCFullYear(),
    nextSunDate.getUTCMonth() + 1,
    nextSunDate.getUTCDate(),
    18,
    0,
    0
  );
  const secondsUntilNextSun1800 = Math.max(0, Math.ceil((nextSun1800UtcMs - nowMs) / 1000));

  const yearlyLayer = buildHtfLayer('yearly', 'Yearly', weekMeta.qYear, yearBounds);
  const quarterlyLayer = buildHtfLayer(
    'quarterly',
    'Quarterly',
    weekMeta.qQuart,
    quartBounds,
    MONTH_SHORT_NAMES[weekMeta.wMonth - 1]
  );
  const monthlyLayer = buildHtfLayer('monthly', 'Monthly', weekMeta.qMonth, monthBounds);

  const qtSecOfDay = (nySecOfDay - 18 * 3600 + SECONDS_PER_DAY) % SECONDS_PER_DAY;
  const qDay = (Math.floor(qtSecOfDay / SECONDS_PER_SESSION) + 1) as 1 | 2 | 3 | 4;
  const secInSession = qtSecOfDay % SECONDS_PER_SESSION;
  const q90m = (Math.floor(secInSession / SECONDS_PER_90M) + 1) as 1 | 2 | 3 | 4;
  const secIn90m = secInSession % SECONDS_PER_90M;
  const qMicro = (Math.floor(secIn90m / SECONDS_PER_MICRO) + 1) as 1 | 2 | 3 | 4;
  const secInMicro = secIn90m % SECONDS_PER_MICRO;

  let weeklyLayer: QtLayerState;
  let dailyLayer: QtLayerState;
  let layer90m: QtLayerState;
  let microLayer: QtLayerState;

  if (isWeekend) {
    const wkndRemText = formatRemainingSeconds(secondsUntilNextSun1800);
    weeklyLayer = {
      id: 'weekly',
      label: 'Weekly',
      quarter: 0,
      badgeText: 'Wknd',
      subLabel: 'Weekend',
      accentColor: QT_QUARTER_COLORS[0],
      progressRatio: 0,
      remainingSeconds: secondsUntilNextSun1800,
      remainingText: wkndRemText,
    };
    dailyLayer = {
      id: 'daily',
      label: 'Daily',
      quarter: 0,
      badgeText: 'Wknd',
      subLabel: 'Weekend',
      accentColor: QT_QUARTER_COLORS[0],
      progressRatio: 0,
      remainingSeconds: secondsUntilNextSun1800,
      remainingText: wkndRemText,
    };
    layer90m = {
      id: '90m',
      label: '90m',
      quarter: 0,
      badgeText: 'Wknd',
      accentColor: QT_QUARTER_COLORS[0],
      progressRatio: 0,
      remainingSeconds: secondsUntilNextSun1800,
      remainingText: wkndRemText,
    };
    microLayer = {
      id: 'micro',
      label: 'Micro',
      quarter: 0,
      badgeText: 'Wknd',
      accentColor: QT_QUARTER_COLORS[0],
      progressRatio: 0,
      remainingSeconds: secondsUntilNextSun1800,
      remainingText: wkndRemText,
    };
  } else {
    const qWeek: QtQuarterNumber = monIdx <= 3 ? ((monIdx + 1) as 1 | 2 | 3 | 4) : 0;
    const weeklyRemSec = SECONDS_PER_DAY - qtSecOfDay;
    weeklyLayer = {
      id: 'weekly',
      label: 'Weekly',
      quarter: qWeek,
      badgeText: qWeek > 0 ? `Q${qWeek}` : 'Fri',
      subLabel: qWeek === 0 ? 'Non-Q' : undefined,
      accentColor: QT_QUARTER_COLORS[qWeek],
      progressRatio: clamp01(qtSecOfDay / SECONDS_PER_DAY),
      remainingSeconds: weeklyRemSec,
      remainingText: formatRemainingSeconds(weeklyRemSec),
    };

    const dailyRemSec = SECONDS_PER_SESSION - secInSession;
    dailyLayer = {
      id: 'daily',
      label: 'Daily',
      quarter: qDay,
      badgeText: `Q${qDay}`,
      subLabel: DAILY_SESSION_NAMES[qDay],
      accentColor: QT_QUARTER_COLORS[qDay],
      progressRatio: clamp01(secInSession / SECONDS_PER_SESSION),
      remainingSeconds: dailyRemSec,
      remainingText: formatRemainingSeconds(dailyRemSec),
    };

    const rem90mSec = SECONDS_PER_90M - secIn90m;
    layer90m = {
      id: '90m',
      label: '90m',
      quarter: q90m,
      badgeText: `Q${q90m}`,
      accentColor: QT_QUARTER_COLORS[q90m],
      progressRatio: clamp01(secIn90m / SECONDS_PER_90M),
      remainingSeconds: rem90mSec,
      remainingText: formatRemainingSeconds(rem90mSec),
    };

    const remMicroSec = SECONDS_PER_MICRO - secInMicro;
    microLayer = {
      id: 'micro',
      label: 'Micro',
      quarter: qMicro,
      badgeText: `Q${qMicro}`,
      accentColor: QT_QUARTER_COLORS[qMicro],
      progressRatio: clamp01(secInMicro / SECONDS_PER_MICRO),
      remainingSeconds: remMicroSec,
      remainingText: formatRemainingSeconds(remMicroSec),
    };
  }

  const layers: QtLayerState[] = [
    yearlyLayer,
    quarterlyLayer,
    monthlyLayer,
    weeklyLayer,
    dailyLayer,
    layer90m,
    microLayer,
  ];

  const activeWindows: QtActiveWindow[] = [];
  if (!isWeekend) {
    for (const def of ACTIVE_WINDOW_DEFS) {
      const startSec = def.startMinuteNy * 60;
      const endSec = def.endMinuteNy * 60;
      if (nySecOfDay >= startSec && nySecOfDay < endSec) {
        const remainingMinutes = Math.max(1, Math.ceil((endSec - nySecOfDay) / 60));
        activeWindows.push({
          id: def.id,
          kind: def.kind,
          shortLabel: def.shortLabel,
          label: def.label,
          remainingMinutes,
          countdownText: formatDurationCompact(remainingMinutes),
        });
      }
    }
  }

  let pillText: string;
  let pillAccentColor: string;
  if (isWeekend) {
    pillText = `QT Wknd · Q1 in ${dailyLayer.remainingText}`;
    pillAccentColor = QT_QUARTER_COLORS[0];
  } else {
    const activeMacro = activeWindows.find((w) => w.kind === 'macro');
    const activeSb = activeWindows.find((w) => w.kind === 'silver_bullet');
    if (activeMacro) {
      pillText = `MACRO · Q${qDay} ${DAILY_PILL_CODES[qDay]} · ${activeMacro.countdownText}`;
      pillAccentColor = QT_QUARTER_COLORS[2];
    } else if (activeSb) {
      pillText = `${activeSb.shortLabel} · ${activeSb.countdownText}`;
      pillAccentColor = QT_QUARTER_COLORS[qDay];
    } else {
      pillText = `Q${qDay} ${DAILY_PILL_CODES[qDay]} · 90m Q${q90m} · ${layer90m.remainingText}`;
      pillAccentColor = QT_QUARTER_COLORS[qDay];
    }
  }

  const upcomingMilestones = buildUpcomingMilestones(
    nowMs,
    nyParts,
    refParts,
    safeRefTz,
    referenceTzLabel
  );
  const nextMilestone = upcomingMilestones[0];
  const nextTransitionSummary = nextMilestone
    ? `Next: ${nextMilestone.title} in ${nextMilestone.countdownText}`
    : '';

  const nyOffsetMin = getTimezoneOffsetMinutes(now, NY_TIMEZONE);
  const refOffsetMin = getTimezoneOffsetMinutes(now, safeRefTz);
  const deltaRefMinutes = refOffsetMin - nyOffsetMin;
  const dailySegments24h = buildDailySegments24h(deltaRefMinutes, isWeekend ? 0 : qDay);
  const timelineMarkers24h = buildTimelineMarkers24h(deltaRefMinutes);

  return {
    isWeekend,
    isFridayNonQ,
    nyClockText,
    nyTzCode,
    referenceTzLabel,
    nowCursorPct,
    layers,
    activeDaily: dailyLayer,
    active90m: layer90m,
    activeMicro: microLayer,
    activeWindows,
    pillText,
    pillAccentColor,
    nextTransitionSummary,
    dailySegments24h,
    timelineMarkers24h,
    upcomingMilestones,
  };
}
