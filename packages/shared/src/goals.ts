/**
 * Goals: a target for a number the CRM already tracks (revenue won, deals,
 * leads, tasks) over a period, for the whole workspace, a team or one person.
 * Progress is computed live from the records, so it can never drift.
 */

export const GOAL_METRICS = ['won_value', 'won_deals', 'new_deals', 'new_leads', 'completed_tasks'] as const;
export type GoalMetric = (typeof GOAL_METRICS)[number];

export interface GoalMetricInfo {
  label: string;
  /** Shown under the number ("won", "created"). */
  verb: string;
  unit: 'currency' | 'count';
  /** Deal metrics can be narrowed to one pipeline. */
  deals: boolean;
  description: string;
}

export const GOAL_METRIC_INFO: Record<GoalMetric, GoalMetricInfo> = {
  won_value: {
    label: 'Revenue won',
    verb: 'won',
    unit: 'currency',
    deals: true,
    description: 'The value of deals marked won in the period',
  },
  won_deals: {
    label: 'Deals won',
    verb: 'won',
    unit: 'count',
    deals: true,
    description: 'How many deals were marked won in the period',
  },
  new_deals: {
    label: 'Deals created',
    verb: 'created',
    unit: 'count',
    deals: true,
    description: 'New deals added in the period',
  },
  new_leads: {
    label: 'Leads created',
    verb: 'created',
    unit: 'count',
    deals: false,
    description: 'New leads added in the period',
  },
  completed_tasks: {
    label: 'Tasks completed',
    verb: 'completed',
    unit: 'count',
    deals: false,
    description: 'Tasks marked done in the period',
  },
};

/** month / quarter / year repeat: progress is always for the current one. custom is a fixed range. */
export const GOAL_PERIODS = ['month', 'quarter', 'year', 'custom'] as const;
export type GoalPeriod = (typeof GOAL_PERIODS)[number];

export const GOAL_PERIOD_LABELS: Record<GoalPeriod, string> = {
  month: 'Every month',
  quarter: 'Every quarter',
  year: 'Every year',
  custom: 'Custom dates',
};

export const GOAL_ASSIGNEE_TYPES = ['workspace', 'team', 'user'] as const;
export type GoalAssigneeType = (typeof GOAL_ASSIGNEE_TYPES)[number];

/**
 * - achieved: the target is met
 * - on_track: progress keeps pace with the time gone
 * - behind: progress trails the time gone
 * - missed: the period ended short of the target (custom goals)
 * - upcoming: the period hasn't started (custom goals)
 */
export const GOAL_STATUSES = ['achieved', 'on_track', 'behind', 'missed', 'upcoming'] as const;
export type GoalStatus = (typeof GOAL_STATUSES)[number];

export const GOAL_STATUS_LABELS: Record<GoalStatus, string> = {
  achieved: 'Achieved',
  on_track: 'On track',
  behind: 'Behind',
  missed: 'Missed',
  upcoming: 'Not started',
};

/** Progress within this share of the time gone still counts as on track. */
export const GOAL_PACE_TOLERANCE = 0.05;

export const GOAL_HARD_LIMIT = 100;

export function goalStatus(input: {
  current: number;
  target: number;
  /** Share of the period gone, 0..1. */
  elapsed: number;
  started: boolean;
  ended: boolean;
}): GoalStatus {
  if (input.target > 0 && input.current >= input.target) return 'achieved';
  if (!input.started) return 'upcoming';
  if (input.ended) return 'missed';
  const ratio = input.target > 0 ? input.current / input.target : 1;
  return ratio + GOAL_PACE_TOLERANCE >= input.elapsed ? 'on_track' : 'behind';
}
