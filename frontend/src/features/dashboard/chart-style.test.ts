import { describe, expect, it } from 'vitest';
import { closeDateLabel, daysUntil, localDayKey, monthLabel } from './chart-style';

describe('dashboard date helpers', () => {
  const today = new Date(2026, 11, 31, 18, 45);

  it('keys and counts calendar days locally', () => {
    expect(localDayKey(today)).toBe('2026-12-31');
    expect(daysUntil('2027-01-03', today)).toBe(3);
    expect(daysUntil('2026-12-31', today)).toBe(0);
    expect(daysUntil('2026-12-27', today)).toBe(-4);
  });

  it('labels close dates', () => {
    expect(closeDateLabel('2026-12-31', today)).toBe('Today');
    expect(closeDateLabel('2027-01-01', today)).toBe('Tomorrow');
    expect(closeDateLabel('2027-01-05', today)).toBe('In 5 days');
    expect(closeDateLabel('2026-12-30', today)).toBe('1 day overdue');
    expect(closeDateLabel('2026-12-20', today)).toBe('11 days overdue');
  });

  it('adds the year to months outside the current one', () => {
    expect(monthLabel('2026-12', today)).not.toMatch(/\d/);
    expect(monthLabel('2027-01', today)).toMatch(/27/);
  });
});
