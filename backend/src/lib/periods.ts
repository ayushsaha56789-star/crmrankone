/**
 * Calendar periods (month, quarter, year, a custom range of days) as UTC
 * instants, computed in a workspace's time zone. "This month" in Sydney starts
 * at local midnight on the 1st, which is still the previous day in UTC.
 */

export type PeriodUnit = 'month' | 'quarter' | 'year';

export interface Period {
  /** Inclusive. */
  start: Date;
  /** Exclusive. */
  end: Date;
  /** First and last local day ("YYYY-MM-DD"). */
  startDate: string;
  endDate: string;
}

interface LocalDate {
  year: number;
  month: number; // 1-12
  day: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(timeZone, f);
  }
  return f;
}

/** The wall-clock fields of an instant in a time zone. */
function wallClock(date: Date, timeZone: string) {
  const parts = Object.fromEntries(
    formatter(timeZone)
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
  };
}

/** Offset of the zone from UTC at an instant, in ms (positive east of UTC). */
function offsetAt(date: Date, timeZone: string): number {
  const w = wallClock(date, timeZone);
  const asUtc = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** The instant of local midnight at the start of a calendar day. Handles DST shifts. */
export function startOfLocalDay(d: LocalDate, timeZone: string): Date {
  const guess = Date.UTC(d.year, d.month - 1, d.day);
  let instant = guess - offsetAt(new Date(guess), timeZone);
  // The offset can differ on either side of a DST change; settle on the one at the result.
  const corrected = guess - offsetAt(new Date(instant), timeZone);
  if (corrected !== instant) instant = corrected;
  return new Date(instant);
}

export function localDate(date: Date, timeZone: string): LocalDate {
  const w = wallClock(date, timeZone);
  return { year: w.year, month: w.month, day: w.day };
}

export const pad = (n: number) => String(n).padStart(2, '0');
export const dateKey = (d: LocalDate) => `${d.year}-${pad(d.month)}-${pad(d.day)}`;

export function parseDateKey(key: string): LocalDate {
  const [year, month, day] = key.split('-').map(Number);
  return { year: year!, month: month!, day: day! };
}

/** Calendar arithmetic on local dates (no time zone involved). */
export function addDays(d: LocalDate, days: number): LocalDate {
  const t = new Date(Date.UTC(d.year, d.month - 1, d.day + days));
  return { year: t.getUTCFullYear(), month: t.getUTCMonth() + 1, day: t.getUTCDate() };
}

function addMonths(d: LocalDate, months: number): LocalDate {
  const t = new Date(Date.UTC(d.year, d.month - 1 + months, 1));
  return { year: t.getUTCFullYear(), month: t.getUTCMonth() + 1, day: 1 };
}

const UNIT_MONTHS: Record<PeriodUnit, number> = { month: 1, quarter: 3, year: 12 };

function firstDayOf(unit: PeriodUnit, d: LocalDate): LocalDate {
  if (unit === 'year') return { year: d.year, month: 1, day: 1 };
  if (unit === 'quarter') return { year: d.year, month: Math.floor((d.month - 1) / 3) * 3 + 1, day: 1 };
  return { year: d.year, month: d.month, day: 1 };
}

/** A range of whole local days, first and last inclusive. */
export function dayRange(first: LocalDate, last: LocalDate, timeZone: string): Period {
  return {
    start: startOfLocalDay(first, timeZone),
    end: startOfLocalDay(addDays(last, 1), timeZone),
    startDate: dateKey(first),
    endDate: dateKey(last),
  };
}

/** The month, quarter or year containing `at` (offset -1 for the one before). */
export function periodAt(unit: PeriodUnit, at: Date, timeZone: string, offset = 0): Period {
  const first = addMonths(firstDayOf(unit, localDate(at, timeZone)), offset * UNIT_MONTHS[unit]);
  const next = addMonths(first, UNIT_MONTHS[unit]);
  return dayRange(first, addDays(next, -1), timeZone);
}

/** "YYYY-MM" of each month from `from` (inclusive), `count` months. */
export function monthKeys(from: LocalDate, count: number): string[] {
  return Array.from({ length: count }, (_, i) => {
    const d = addMonths({ ...from, day: 1 }, i);
    return `${d.year}-${pad(d.month)}`;
  });
}

export function shiftMonths(d: LocalDate, months: number): LocalDate {
  return addMonths(d, months);
}
