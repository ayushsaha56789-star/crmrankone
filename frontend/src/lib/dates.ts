/**
 * Local-time helpers for tasks. The API stores instants (UTC); "today",
 * "tomorrow" and all-day due dates are about the user's own calendar day.
 */

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export function startOfLocalDay(date: Date = new Date()): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

/** 23:59:59.999 local time on the given day (what an all-day task's dueAt means). */
export function endOfLocalDay(date: Date = new Date()): Date {
  const d = new Date(date);
  d.setHours(23, 59, 59, 999);
  return d;
}

export function addLocalDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

/**
 * The ISO bounds the task sections query with. API ranges are half-open
 * (dueFrom <= dueAt < dueTo), so "today" ends at the next local midnight;
 * all-day tasks (stored at 23:59:59.999 local) then land on the right day.
 */
export function dayBounds(now: Date = new Date()) {
  return {
    now: now.toISOString(),
    todayStart: startOfLocalDay(now).toISOString(),
    todayEnd: endOfLocalDay(now).toISOString(),
    tomorrowStart: startOfLocalDay(addLocalDays(now, 1)).toISOString(),
  };
}

export type TaskBucket = 'overdue' | 'today' | 'upcoming' | 'none' | 'done';

interface DueLike {
  status: 'open' | 'done';
  dueAt: string | null;
}

/** Which section of the tasks page a task belongs in, relative to `now`. */
export function taskBucket(task: DueLike, now: Date = new Date()): TaskBucket {
  if (task.status === 'done') return 'done';
  if (!task.dueAt) return 'none';
  const due = new Date(task.dueAt).getTime();
  if (due < now.getTime()) return 'overdue';
  if (due <= endOfLocalDay(now).getTime()) return 'today';
  return 'upcoming';
}

export function isOverdue(task: DueLike, now: Date = new Date()): boolean {
  return taskBucket(task, now) === 'overdue';
}

const pad = (n: number) => String(n).padStart(2, '0');

/** ISO instant -> "YYYY-MM-DD" in local time (for <input type="date">). */
export function toDateInput(iso: string | Date | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** ISO instant -> "HH:mm" in local time (for <input type="time">). */
export function toTimeInput(iso: string | Date | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Local date (+ time) from form inputs -> ISO instant.
 * All-day (or no time) means the end of that local day.
 */
export function composeDueAt(date: string, time: string, allDay: boolean): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  if (allDay || !/^\d{2}:\d{2}$/.test(time)) return endOfLocalDay(new Date(y, m - 1, d)).toISOString();
  const [hh, mm] = time.split(':').map(Number) as [number, number];
  return new Date(y, m - 1, d, hh, mm, 0, 0).toISOString();
}

/* ---------- Reminders ---------- */

export const REMINDER_PRESETS = [
  { value: 'none', label: 'No reminder', minutes: null },
  { value: 'at', label: 'At due time', minutes: 0 },
  { value: '15m', label: '15 minutes before', minutes: 15 },
  { value: '1h', label: '1 hour before', minutes: 60 },
  { value: '1d', label: '1 day before', minutes: 24 * 60 },
] as const;

export type ReminderPreset = (typeof REMINDER_PRESETS)[number]['value'] | 'custom';

/** All-day tasks have no time, so their reminders are relative to 9:00 on the due day. */
export const ALL_DAY_REMINDER_HOUR = 9;

function reminderBase(dueAt: string, allDay: boolean): Date {
  const due = new Date(dueAt);
  if (!allDay) return due;
  const base = startOfLocalDay(due);
  base.setHours(ALL_DAY_REMINDER_HOUR, 0, 0, 0);
  return base;
}

export function computeRemindAt(
  dueAt: string | null,
  preset: ReminderPreset,
  allDay: boolean,
): string | null {
  if (!dueAt) return null;
  const match = REMINDER_PRESETS.find((p) => p.value === preset);
  if (!match || match.minutes === null) return null;
  return new Date(reminderBase(dueAt, allDay).getTime() - match.minutes * MINUTE).toISOString();
}

/** The preset that produced an existing remindAt, or 'custom' when it matches none. */
export function presetFor(dueAt: string | null, remindAt: string | null, allDay: boolean): ReminderPreset {
  if (!remindAt) return 'none';
  if (!dueAt) return 'custom';
  const target = new Date(remindAt).getTime();
  const found = REMINDER_PRESETS.find((p) => {
    const computed = computeRemindAt(dueAt, p.value, allDay);
    return computed !== null && Math.abs(new Date(computed).getTime() - target) < MINUTE;
  });
  return found?.value ?? 'custom';
}

/* ---------- Labels ---------- */

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const weekdayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const shortDateFmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const longDateFmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

/** "Today, 3:00 PM" · "Tomorrow" · "Fri, 2:30 PM" · "Jan 12" · "Yesterday". */
export function formatDue(dueAt: string, allDay: boolean, now: Date = new Date()): string {
  const due = new Date(dueAt);
  const dayDiff = Math.round((startOfLocalDay(due).getTime() - startOfLocalDay(now).getTime()) / DAY);
  let day: string;
  if (dayDiff === 0) day = 'Today';
  else if (dayDiff === 1) day = 'Tomorrow';
  else if (dayDiff === -1) day = 'Yesterday';
  else if (dayDiff > 1 && dayDiff < 7) day = weekdayFmt.format(due);
  else if (due.getFullYear() === now.getFullYear()) day = shortDateFmt.format(due);
  else day = longDateFmt.format(due);
  return allDay ? day : `${day}, ${timeFmt.format(due)}`;
}
