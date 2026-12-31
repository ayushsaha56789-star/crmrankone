import { z } from 'zod';
import { GOAL_ASSIGNEE_TYPES, GOAL_METRICS, GOAL_PERIODS } from '../goals.js';
import { noAngleBrackets, objectIdSchema } from './common.js';
import { dateOnlySchema } from './deals.js';

const goalName = z
  .string()
  .trim()
  .min(1, 'Name the goal')
  .max(80, 'Use at most 80 characters')
  .refine(noAngleBrackets, 'Contains invalid characters');

const assigneeSchema = z
  .strictObject({
    type: z.enum(GOAL_ASSIGNEE_TYPES),
    /** The team or member; null for the workspace. */
    id: objectIdSchema.nullable().default(null),
  })
  .refine((a) => (a.type === 'workspace') === (a.id === null), {
    message: 'Choose who the goal is for',
    path: ['id'],
  });

const goalFields = {
  name: goalName,
  metric: z.enum(GOAL_METRICS),
  target: z.coerce
    .number({ error: 'Enter a target' })
    .positive('Set a target above 0')
    .max(1_000_000_000_000, 'That target is too large'),
  period: z.enum(GOAL_PERIODS),
  /** custom period only: first and last day, inclusive, in the workspace's time zone. */
  startDate: dateOnlySchema.nullable().optional(),
  endDate: dateOnlySchema.nullable().optional(),
  assignee: assigneeSchema,
  /** Deal metrics only: count one pipeline. */
  pipelineId: objectIdSchema.nullable().optional(),
};

type DateRange = { period?: string; startDate?: string | null; endDate?: string | null };

function checkRange(v: DateRange, ctx: z.RefinementCtx) {
  if (v.period !== 'custom') return;
  if (!v.startDate) ctx.addIssue({ code: 'custom', message: 'Pick a start date', path: ['startDate'] });
  if (!v.endDate) ctx.addIssue({ code: 'custom', message: 'Pick an end date', path: ['endDate'] });
  if (v.startDate && v.endDate && v.endDate < v.startDate) {
    ctx.addIssue({ code: 'custom', message: 'End after the start date', path: ['endDate'] });
  }
}

export const goalCreateSchema = z.strictObject(goalFields).superRefine(checkRange);

export const goalUpdateSchema = z
  .strictObject({
    name: goalFields.name.optional(),
    metric: goalFields.metric.optional(),
    target: goalFields.target.optional(),
    period: goalFields.period.optional(),
    startDate: goalFields.startDate,
    endDate: goalFields.endDate,
    assignee: assigneeSchema.optional(),
    pipelineId: goalFields.pipelineId,
  })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

export type GoalCreateInput = z.input<typeof goalCreateSchema>;
export type GoalUpdateInput = z.input<typeof goalUpdateSchema>;
