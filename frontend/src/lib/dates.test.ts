import { describe, expect, it } from 'vitest';
import {
  composeDueAt,
  computeRemindAt,
  dayBounds,
  endOfLocalDay,
  formatDue,
  presetFor,
  taskBucket,
  toDateInput,
  toTimeInput,
} from './dates';

// Local wall-clock times, so the tests hold in any time zone.
const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min);
const now = at(2026, 3, 10, 14, 30);

describe('day boundaries', () => {
  it('ends the local day at 23:59:59.999', () => {
    const end = endOfLocalDay(now);
    expect([end.getHours(), end.getMinutes(), end.getSeconds(), end.getMilliseconds()]).toEqual([
      23, 59, 59, 999,
    ]);
    expect(end.getDate()).toBe(10);
  });

  it('gives half-open bounds where today ends at the next local midnight', () => {
    const b = dayBounds(now);
    expect(new Date(b.tomorrowStart).getTime()).toBe(at(2026, 3, 11).getTime());
    expect(new Date(b.todayStart).getTime()).toBe(at(2026, 3, 10).getTime());
    // An all-day task due today (stored at 23:59:59.999) is inside [now, tomorrowStart).
    const allDayToday = composeDueAt('2026-03-10', '', true)!;
    expect(allDayToday < b.tomorrowStart && allDayToday >= b.now).toBe(true);
  });
});

describe('taskBucket', () => {
  const open = (dueAt: Date | null) => ({ status: 'open' as const, dueAt: dueAt?.toISOString() ?? null });

  it('buckets by local day', () => {
    expect(taskBucket(open(at(2026, 3, 10, 9)), now)).toBe('overdue');
    expect(taskBucket(open(at(2026, 3, 9, 23, 59)), now)).toBe('overdue');
    expect(taskBucket(open(at(2026, 3, 10, 18)), now)).toBe('today');
    expect(taskBucket(open(endOfLocalDay(now)), now)).toBe('today');
    expect(taskBucket(open(at(2026, 3, 11, 0, 0)), now)).toBe('upcoming');
    expect(taskBucket(open(null), now)).toBe('none');
    expect(taskBucket({ status: 'done', dueAt: at(2026, 1, 1).toISOString() }, now)).toBe('done');
  });

  it("doesn't call an all-day task overdue until its day is over", () => {
    const due = composeDueAt('2026-03-10', '', true)!;
    expect(taskBucket({ status: 'open', dueAt: due }, at(2026, 3, 10, 23, 58))).toBe('today');
    expect(taskBucket({ status: 'open', dueAt: due }, at(2026, 3, 11, 0, 1))).toBe('overdue');
  });
});

describe('composeDueAt', () => {
  it('builds local date-times and round-trips through the inputs', () => {
    const iso = composeDueAt('2026-03-12', '16:45', false)!;
    expect(toDateInput(iso)).toBe('2026-03-12');
    expect(toTimeInput(iso)).toBe('16:45');
  });

  it('uses the end of the day for all-day tasks or a missing time', () => {
    expect(composeDueAt('2026-03-12', '16:45', true)).toBe(endOfLocalDay(at(2026, 3, 12)).toISOString());
    expect(composeDueAt('2026-03-12', '', false)).toBe(endOfLocalDay(at(2026, 3, 12)).toISOString());
    expect(composeDueAt('not-a-date', '10:00', false)).toBeNull();
  });
});

describe('reminders', () => {
  const due = at(2026, 3, 12, 16, 0).toISOString();

  it('computes presets relative to the due time', () => {
    expect(computeRemindAt(due, 'none', false)).toBeNull();
    expect(computeRemindAt(due, 'at', false)).toBe(due);
    expect(computeRemindAt(due, '15m', false)).toBe(at(2026, 3, 12, 15, 45).toISOString());
    expect(computeRemindAt(due, '1d', false)).toBe(at(2026, 3, 11, 16, 0).toISOString());
    expect(computeRemindAt(null, '1h', false)).toBeNull();
  });

  it('anchors all-day reminders at 9:00 on the due day', () => {
    const allDay = composeDueAt('2026-03-12', '', true);
    expect(computeRemindAt(allDay, 'at', true)).toBe(at(2026, 3, 12, 9).toISOString());
    expect(computeRemindAt(allDay, '1h', true)).toBe(at(2026, 3, 12, 8).toISOString());
  });

  it('recognises which preset produced a stored reminder', () => {
    expect(presetFor(due, at(2026, 3, 12, 15, 0).toISOString(), false)).toBe('1h');
    expect(presetFor(due, null, false)).toBe('none');
    expect(presetFor(due, at(2026, 3, 12, 11, 7).toISOString(), false)).toBe('custom');
  });
});

describe('formatDue', () => {
  it('uses relative day names near today', () => {
    expect(formatDue(at(2026, 3, 10, 18).toISOString(), true, now)).toBe('Today');
    expect(formatDue(at(2026, 3, 11, 9).toISOString(), true, now)).toBe('Tomorrow');
    expect(formatDue(at(2026, 3, 9, 9).toISOString(), true, now)).toBe('Yesterday');
    expect(formatDue(at(2026, 3, 10, 18).toISOString(), false, now)).toMatch(/^Today, /);
  });
});
