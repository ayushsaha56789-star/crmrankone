/** Recharts styling shared by the dashboard charts, so they match in both themes. */
export const axisTick = { fill: 'var(--fg-subtle)', fontSize: 11 } as const;

export const tooltipProps = {
  contentStyle: {
    background: 'var(--surface)',
    border: '1px solid var(--border)',
    borderRadius: 12,
    boxShadow: '0 12px 32px -8px rgb(0 0 0 / 0.2)',
    fontSize: 12,
  },
  labelStyle: { color: 'var(--fg-muted)' },
  itemStyle: { color: 'var(--fg)' },
} as const;

/** "2026-12" → "Dec" (with the year when it isn't the current one: "Jan 27"). */
export function monthLabel(month: string, today = new Date()): string {
  const [y, m] = month.split('-').map(Number);
  const date = new Date(y!, (m ?? 1) - 1, 1);
  return date.toLocaleDateString(undefined, {
    month: 'short',
    ...(date.getFullYear() === today.getFullYear() ? {} : { year: '2-digit' }),
  });
}

/** Today as "YYYY-MM-DD" in local time (deal close dates are calendar days). */
export function localDayKey(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Whole days from today to a "YYYY-MM-DD" day (negative when it's in the past). */
export function daysUntil(day: string, today = new Date()): number {
  const [y, m, d] = day.split('-').map(Number);
  const target = new Date(y!, (m ?? 1) - 1, d ?? 1).getTime();
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  return Math.round((target - start) / 86_400_000);
}

/** "Today", "Tomorrow", "In 5 days", "Yesterday", "3 days overdue". */
export function closeDateLabel(day: string, today = new Date()): string {
  const n = daysUntil(day, today);
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  if (n > 1) return `In ${n} days`;
  if (n === -1) return '1 day overdue';
  return `${-n} days overdue`;
}
