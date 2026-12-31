import { describe, expect, it } from 'vitest';
import {
  assigneeChoices,
  daysLeft,
  expectedByNow,
  formatDayRange,
  previousChange,
  sortGoals,
  suggestGoalName,
  timeLeftLabel,
} from './goal-utils';

const me = { id: 'me', fullName: 'Mia Me' };
const ann = { id: 'ann', fullName: 'Ann Able' };
const bob = { id: 'bob', fullName: 'Bob Brown' };
const cat = { id: 'cat', fullName: 'Cat Cole' };
const teams = [
  { id: 't1', name: 'Closers', managers: [me], members: [ann] },
  { id: 't2', name: 'Admins', managers: [bob], members: [me] },
  { id: 't3', name: 'Others', managers: [cat], members: [] },
];

describe('assigneeChoices', () => {
  it('only offers "me" without goals:manage', () => {
    expect(assigneeChoices({ me, canManage: false, dataScope: 'org', teams, members: [ann, bob] })).toEqual({
      types: ['user'],
      teams: [],
      people: [me],
    });
  });

  it('offers everyone and every team with the org scope', () => {
    const c = assigneeChoices({ me, canManage: true, dataScope: 'org', teams, members: [cat, ann, me, bob] });
    expect(c.types).toEqual(['workspace', 'team', 'user']);
    expect(c.teams.map((t) => t.name)).toEqual(['Admins', 'Closers', 'Others']);
    expect(c.people.map((p) => p.id)).toEqual(['me', 'ann', 'bob', 'cat']);
  });

  it('limits a team-scoped manager to teams they manage and people in their teams', () => {
    const c = assigneeChoices({ me, canManage: true, dataScope: 'team', teams, members: [ann, bob, cat] });
    expect(c.types).toEqual(['team', 'user']);
    expect(c.teams.map((t) => t.id)).toEqual(['t1']);
    expect(c.people.map((p) => p.id)).toEqual(['me', 'ann', 'bob']);
  });

  it('keeps the own scope to the user themselves', () => {
    const c = assigneeChoices({ me, canManage: true, dataScope: 'own', teams, members: [ann] });
    expect(c).toEqual({ types: ['user'], teams: [], people: [me] });
  });

  it('falls back to team rosters when the member list is hidden', () => {
    const c = assigneeChoices({ me, canManage: true, dataScope: 'org', teams: [], members: null });
    expect(c).toEqual({ types: ['workspace', 'user'], teams: [], people: [me] });
  });
});

describe('dates', () => {
  it('formats period ranges compactly', () => {
    const today = new Date(2026, 11, 15);
    const same = formatDayRange('2026-12-01', '2026-12-31', today);
    expect(same).toMatch(/Dec/);
    expect(same.match(/Dec/g)).toHaveLength(1);
    expect(same).not.toMatch(/2026/);
    expect(formatDayRange('2026-10-01', '2026-12-31', today)).toMatch(/Oct.*Dec|Dec.*Oct/);
    expect(formatDayRange('2026-12-01', '2027-01-31', today)).toMatch(/2026.*2027/);
    expect(formatDayRange('2026-12-05', '2026-12-05', today)).not.toMatch(/–/);
  });

  it('counts days left, to the start, and after the end', () => {
    const today = new Date(2026, 11, 29, 15, 30);
    const progress = { startDate: '2026-12-01', endDate: '2026-12-31' };
    expect(daysLeft(progress, today)).toEqual({ kind: 'left', days: 2 });
    expect(timeLeftLabel(progress, today)).toBe('2 days left');
    expect(timeLeftLabel({ startDate: '2026-12-01', endDate: '2026-12-29' }, today)).toBe('Last day');
    expect(timeLeftLabel({ startDate: '2027-01-01', endDate: '2027-01-31' }, today)).toBe('Starts in 3 days');
    expect(timeLeftLabel({ startDate: '2026-11-01', endDate: '2026-11-30' }, today)).toBe('Ended');
  });
});

describe('progress helpers', () => {
  const progress = {
    startDate: '2026-12-01',
    endDate: '2026-12-31',
    current: 150,
    ratio: 0.5,
    elapsed: 0.25,
    status: 'on_track' as const,
    series: [],
    previous: { startDate: '2026-11-01', endDate: '2026-11-30', current: 100, ratio: 0.33 },
  };

  it('compares with the previous period', () => {
    expect(previousChange({ progress })).toBeCloseTo(0.5);
    expect(previousChange({ progress: { ...progress, previous: null } })).toBeNull();
    expect(
      previousChange({ progress: { ...progress, previous: { ...progress.previous, current: 0 } } }),
    ).toBeNull();
  });

  it('knows where progress should be by now', () => {
    expect(expectedByNow({ target: 300, progress })).toBe(75);
    expect(expectedByNow({ target: 300, progress: { ...progress, elapsed: 1.4 } })).toBe(300);
  });
});

describe('sortGoals and names', () => {
  it('puts the workspace first, then teams, then people', () => {
    const goal = (type: 'workspace' | 'team' | 'user', label: string, name: string) => ({
      assignee: { type, id: type === 'workspace' ? null : label, label },
      name,
    });
    const sorted = sortGoals([
      goal('user', 'Zed', 'B'),
      goal('team', 'Closers', 'A'),
      goal('user', 'Amy', 'C'),
      goal('workspace', 'Everyone', 'Z'),
    ]);
    expect(sorted.map((g) => g.assignee.label)).toEqual(['Everyone', 'Closers', 'Amy', 'Zed']);
  });

  it('suggests a readable name', () => {
    expect(suggestGoalName('won_value', 'month')).toBe('Monthly revenue won');
    expect(suggestGoalName('new_leads', 'custom', 'Closers')).toBe('Leads created · Closers');
  });
});
