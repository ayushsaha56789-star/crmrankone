import {
  GOAL_METRIC_INFO,
  type DataScope,
  type GoalAssigneeType,
  type GoalDTO,
  type GoalMetric,
  type GoalPeriod,
  type GoalStatus,
} from '@rankone/shared';
import { formatCurrency, formatNumber } from '@/lib/utils';

/** A goal's number in its unit: money for revenue goals, a count otherwise. */
export function formatGoalValue(
  metric: GoalMetric,
  value: number,
  currency: string,
  compact = false,
): string {
  if (GOAL_METRIC_INFO[metric].unit === 'currency') return formatCurrency(value, currency, compact);
  return formatNumber(value);
}

/** Status → badge tone and accent colour (CSS variable), shared by cards, bars and pills. */
export const GOAL_STATUS_STYLE: Record<
  GoalStatus,
  { tone: 'success' | 'primary' | 'warning' | 'danger' | 'neutral'; color: string }
> = {
  achieved: { tone: 'success', color: 'var(--success)' },
  on_track: { tone: 'primary', color: 'var(--primary)' },
  behind: { tone: 'warning', color: 'var(--warning)' },
  missed: { tone: 'danger', color: 'var(--danger)' },
  upcoming: { tone: 'neutral', color: 'var(--fg-subtle)' },
};

/** Short period names for pickers and captions. */
export const PERIOD_SHORT: Record<GoalPeriod, string> = {
  month: 'Monthly',
  quarter: 'Quarterly',
  year: 'Yearly',
  custom: 'Custom',
};

/** "YYYY-MM-DD" as a local date (not UTC midnight, which can land on the day before). */
export const parseDay = (day: string): Date => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y!, (m ?? 1) - 1, d ?? 1);
};

const dayMonth = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const dayMonthYear = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

/**
 * A period as a locale-aware range ("Dec 1 – 31" / "1–31 Dec"), with years
 * only when it isn't all in the current one.
 */
export function formatDayRange(startDate: string, endDate: string, today = new Date()): string {
  const start = parseDay(startDate);
  const end = parseDay(endDate);
  const thisYear = start.getFullYear() === today.getFullYear() && end.getFullYear() === today.getFullYear();
  const fmt = thisYear ? dayMonth : dayMonthYear;
  return startDate === endDate ? fmt.format(start) : fmt.formatRange(start, end);
}

/** Whole days from today to the end of the period (0 on its last day), or until it starts. */
export function daysLeft(progress: Pick<GoalDTO['progress'], 'startDate' | 'endDate'>, today = new Date()) {
  const day = 86_400_000;
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const toStart = Math.round((parseDay(progress.startDate).getTime() - start) / day);
  if (toStart > 0) return { kind: 'starts' as const, days: toStart };
  const toEnd = Math.round((parseDay(progress.endDate).getTime() - start) / day);
  if (toEnd < 0) return { kind: 'ended' as const, days: -toEnd };
  return { kind: 'left' as const, days: toEnd };
}

export function timeLeftLabel(
  progress: Pick<GoalDTO['progress'], 'startDate' | 'endDate'>,
  today = new Date(),
) {
  const { kind, days } = daysLeft(progress, today);
  const plural = (n: number) => `${n} day${n === 1 ? '' : 's'}`;
  if (kind === 'starts') return `Starts in ${plural(days)}`;
  if (kind === 'ended') return 'Ended';
  return days === 0 ? 'Last day' : `${plural(days)} left`;
}

/** Change against the previous period, as a ratio (null without one, or when it was 0). */
export function previousChange(goal: Pick<GoalDTO, 'progress'>): number | null {
  const previous = goal.progress.previous;
  if (!previous || previous.current === 0) return null;
  return (goal.progress.current - previous.current) / previous.current;
}

/** What a goal "should" be at today, if progress kept pace with the time gone. */
export const expectedByNow = (goal: Pick<GoalDTO, 'target' | 'progress'>) =>
  goal.target * Math.min(Math.max(goal.progress.elapsed, 0), 1);

export const GOAL_GROUPS = ['all', 'workspace', 'team', 'user'] as const;
export type GoalGroup = (typeof GOAL_GROUPS)[number];

const GROUP_ORDER: Record<GoalAssigneeType, number> = { workspace: 0, team: 1, user: 2 };

/** Workspace goals first, then teams, then people; alphabetical within each. */
export function sortGoals<T extends Pick<GoalDTO, 'assignee' | 'name'>>(goals: readonly T[]): T[] {
  return [...goals].sort(
    (a, b) =>
      GROUP_ORDER[a.assignee.type] - GROUP_ORDER[b.assignee.type] ||
      a.assignee.label.localeCompare(b.assignee.label) ||
      a.name.localeCompare(b.name),
  );
}

/** A suggested name from the choices made so far ("Monthly revenue won"). */
export function suggestGoalName(
  metric: GoalMetric,
  period: GoalPeriod,
  assigneeLabel?: string | null,
): string {
  const what = GOAL_METRIC_INFO[metric].label.toLowerCase();
  const base = period === 'custom' ? GOAL_METRIC_INFO[metric].label : `${PERIOD_SHORT[period]} ${what}`;
  return assigneeLabel ? `${base} · ${assigneeLabel}`.slice(0, 80) : base;
}

// ── Who a goal can be for ──────────────────────────────────────────────────

export interface PersonOption {
  id: string;
  fullName: string;
}

export interface TeamOption {
  id: string;
  name: string;
}

export interface AssigneeChoices {
  types: GoalAssigneeType[];
  teams: TeamOption[];
  people: PersonOption[];
}

interface TeamLike {
  id: string;
  name: string;
  managers: { id: string; fullName: string }[];
  members: { id: string; fullName: string }[];
}

/**
 * The assignees the API will accept from this user (goals.service canAssign):
 * - anyone may set their own goals;
 * - others need goals:manage, and reach: org scope reaches everyone, team
 *   scope reaches the teams they manage and the people in their teams, own
 *   scope only themselves.
 * `members` is the active member list when the role can see it.
 */
export function assigneeChoices(input: {
  me: PersonOption;
  canManage: boolean;
  dataScope: DataScope;
  teams: readonly TeamLike[];
  members: readonly PersonOption[] | null;
}): AssigneeChoices {
  const { me, canManage, dataScope, teams } = input;
  const only = (people: readonly PersonOption[]) => {
    const out = new Map<string, PersonOption>([[me.id, me]]);
    for (const p of people) if (!out.has(p.id)) out.set(p.id, p);
    // "Me" first, then by name.
    const [self, ...rest] = [...out.values()];
    return [self!, ...rest.sort((a, b) => a.fullName.localeCompare(b.fullName))];
  };
  if (!canManage) return { types: ['user'], teams: [], people: [me] };

  if (dataScope === 'org') {
    const people = only(input.members ?? teams.flatMap((t) => [...t.managers, ...t.members]));
    const allTeams = teams
      .map((t) => ({ id: t.id, name: t.name }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return {
      types: allTeams.length ? ['workspace', 'team', 'user'] : ['workspace', 'user'],
      teams: allTeams,
      people,
    };
  }

  if (dataScope === 'team') {
    const mine = teams.filter((t) => [...t.managers, ...t.members].some((p) => p.id === me.id));
    const managed = mine
      .filter((t) => t.managers.some((p) => p.id === me.id))
      .map((t) => ({ id: t.id, name: t.name }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const reach = new Set(mine.flatMap((t) => [...t.managers, ...t.members].map((p) => p.id)));
    const pool = input.members ?? mine.flatMap((t) => [...t.managers, ...t.members]);
    return {
      types: managed.length ? ['team', 'user'] : ['user'],
      teams: managed,
      people: only(pool.filter((p) => reach.has(p.id))),
    };
  }

  return { types: ['user'], teams: [], people: [me] };
}
