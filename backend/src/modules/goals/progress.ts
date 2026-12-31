import { GOAL_METRIC_INFO, goalStatus, type GoalMetric, type GoalProgress } from '@rankone/shared';
import type { Model, PipelineStage, Types } from 'mongoose';
import {
  addDays,
  dateKey,
  dayRange,
  localDate,
  parseDateKey,
  periodAt,
  type Period,
} from '../../lib/periods.js';
import { Deal } from '../deals/deal.model.js';
import { Lead } from '../leads/lead.model.js';
import { Task } from '../tasks/task.model.js';
import type { GoalDoc } from './goal.model.js';

/**
 * Goal progress, computed from the records each time (nothing to keep in
 * sync). Totals count everyone's records, not only the viewer's: a team goal
 * shows the team's number to every member, but never the records behind it.
 */

interface MetricSource {
  model: Model<never>;
  /** The date that puts a record in a period. */
  dateField: string;
  /** Who the record counts for. */
  personField: string;
  match: Record<string, unknown>;
  /** Sum this field, or count records. */
  sum: string | null;
}

const SOURCES: Record<GoalMetric, MetricSource> = {
  won_value: {
    model: Deal as unknown as Model<never>,
    dateField: 'closedAt',
    personField: 'ownerId',
    match: { status: 'won' },
    sum: '$value',
  },
  won_deals: {
    model: Deal as unknown as Model<never>,
    dateField: 'closedAt',
    personField: 'ownerId',
    match: { status: 'won' },
    sum: null,
  },
  new_deals: {
    model: Deal as unknown as Model<never>,
    dateField: 'createdAt',
    personField: 'ownerId',
    match: {},
    sum: null,
  },
  new_leads: {
    model: Lead as unknown as Model<never>,
    dateField: 'createdAt',
    personField: 'ownerId',
    match: {},
    sum: null,
  },
  completed_tasks: {
    model: Task as unknown as Model<never>,
    dateField: 'completedAt',
    personField: 'completedBy',
    match: { status: 'done' },
    sum: null,
  },
};

export interface ProgressInput {
  metric: GoalMetric;
  /** People whose records count; null for the whole workspace. */
  people: Types.ObjectId[] | null;
  pipelineId: Types.ObjectId | null;
}

function matchStage(input: ProgressInput, range: { start: Date; end: Date }): PipelineStage.Match {
  const source = SOURCES[input.metric];
  const match: Record<string, unknown> = {
    ...source.match,
    [source.dateField]: { $gte: range.start, $lt: range.end },
  };
  if (input.people) match[source.personField] = { $in: input.people };
  if (input.pipelineId && GOAL_METRIC_INFO[input.metric].deals) match.pipelineId = input.pipelineId;
  return { $match: match };
}

async function total(input: ProgressInput, range: { start: Date; end: Date }): Promise<number> {
  const source = SOURCES[input.metric];
  const [row] = await source.model.aggregate<{ n: number }>([
    matchStage(input, range),
    { $group: { _id: null, n: source.sum ? { $sum: source.sum } : { $sum: 1 } } },
  ]);
  return row?.n ?? 0;
}

/** Totals per local day, for the running-total series. */
async function byDay(
  input: ProgressInput,
  range: { start: Date; end: Date },
  timeZone: string,
): Promise<Map<string, number>> {
  const source = SOURCES[input.metric];
  const rows = await source.model.aggregate<{ _id: string; n: number }>([
    matchStage(input, range),
    {
      $group: {
        _id: { $dateToString: { format: '%Y-%m-%d', date: `$${source.dateField}`, timezone: timeZone } },
        n: source.sum ? { $sum: source.sum } : { $sum: 1 },
      },
    },
  ]);
  return new Map(rows.map((r) => [r._id, r.n]));
}

/** The period a goal is measured over right now. */
export function goalPeriod(
  goal: Pick<GoalDoc, 'period' | 'startDate' | 'endDate'>,
  now: Date,
  timeZone: string,
): Period {
  if (goal.period === 'custom' && goal.startDate && goal.endDate) {
    return dayRange(parseDateKey(goal.startDate), parseDateKey(goal.endDate), timeZone);
  }
  const unit = goal.period === 'custom' ? 'month' : goal.period;
  return periodAt(unit, now, timeZone);
}

const round = (n: number) => Math.round(n * 100) / 100;

export async function computeProgress(
  goal: Pick<GoalDoc, 'metric' | 'target' | 'period' | 'startDate' | 'endDate'>,
  input: ProgressInput,
  now: Date,
  timeZone: string,
): Promise<GoalProgress> {
  const period = goalPeriod(goal, now, timeZone);
  const started = now >= period.start;
  const ended = now >= period.end;
  const span = period.end.getTime() - period.start.getTime();
  const elapsed = span > 0 ? Math.min(Math.max((now.getTime() - period.start.getTime()) / span, 0), 1) : 1;

  const days = started ? await byDay(input, period, timeZone) : new Map<string, number>();
  const series: GoalProgress['series'] = [];
  let running = 0;
  if (started) {
    // Walk local days from the first to today (or to the last day once it's over).
    const last = ended ? period.endDate : dateKey(localDate(now, timeZone));
    let day = parseDateKey(period.startDate);
    for (let i = 0; i < 400; i++) {
      const key = dateKey(day);
      running += days.get(key) ?? 0;
      series.push({ date: key, value: round(running) });
      if (key >= last) break;
      day = addDays(day, 1);
    }
  }
  const current = round([...days.values()].reduce((sum, n) => sum + n, 0));

  let previous: GoalProgress['previous'] = null;
  if (goal.period !== 'custom') {
    const before = periodAt(goal.period, now, timeZone, -1);
    const value = round(await total(input, before));
    previous = {
      startDate: before.startDate,
      endDate: before.endDate,
      current: value,
      ratio: goal.target > 0 ? value / goal.target : 0,
    };
  }

  return {
    startDate: period.startDate,
    endDate: period.endDate,
    current,
    ratio: goal.target > 0 ? current / goal.target : 0,
    elapsed: round(elapsed),
    status: goalStatus({ current, target: goal.target, elapsed, started, ended }),
    series,
    previous,
  };
}

export { total as metricTotal };
