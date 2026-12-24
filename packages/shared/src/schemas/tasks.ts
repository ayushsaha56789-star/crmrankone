import { z } from 'zod';
import { RELATED_TYPES, TASK_PRIORITIES, TASK_SORT_FIELDS, TASK_STATUSES, TASK_TYPES } from '../tasks.js';
import { csvList, isoDateTimeSchema, objectIdSchema, optionalText, paginationQuerySchema } from './common.js';

/** The lead or company a task (or note) belongs to. */
export const relatedRecordSchema = z.strictObject({
  type: z.enum(RELATED_TYPES),
  id: objectIdSchema,
});

const taskFields = {
  title: z.string().trim().min(1, 'Give the task a title').max(200, 'Use at most 200 characters'),
  description: optionalText(5000),
  type: z.enum(TASK_TYPES).optional(),
  priority: z.enum(TASK_PRIORITIES).optional(),
  /**
   * When the task is due. For all-day tasks the web app sends the end of the
   * chosen day in the user's time zone, so "overdue" means the day is over.
   */
  dueAt: isoDateTimeSchema.nullable().optional(),
  allDay: z.boolean().optional(),
  /** When to email the assignee a reminder. Changing it re-arms the reminder. */
  remindAt: isoDateTimeSchema.nullable().optional(),
  assigneeId: objectIdSchema.nullable().optional(),
  related: relatedRecordSchema.nullable().optional(),
};

export const taskCreateSchema = z.strictObject(taskFields);

export const taskUpdateSchema = z
  .strictObject({
    ...taskFields,
    title: taskFields.title.optional(),
    status: z.enum(TASK_STATUSES).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

export const taskListQuerySchema = paginationQuerySchema.extend({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  sortBy: z
    .string()
    .regex(new RegExp(`^(${TASK_SORT_FIELDS.join('|')}):(asc|desc)$`), 'Invalid sort')
    .default('dueAt:asc'),
  status: z.enum([...TASK_STATUSES, 'all']).default('open'),
  /** Member ids, `me` (the caller) or `unassigned`. */
  assignee: csvList(z.union([objectIdSchema, z.literal('me'), z.literal('unassigned')])).optional(),
  type: csvList(z.enum(TASK_TYPES)).optional(),
  priority: csvList(z.enum(TASK_PRIORITIES)).optional(),
  relatedType: z.enum(RELATED_TYPES).optional(),
  relatedId: objectIdSchema.optional(),
  /** overdue: open and past due · none: no due date · any: has a due date. */
  due: z.enum(['overdue', 'none', 'any']).optional(),
  /** Half-open range: dueFrom <= dueAt < dueTo. Use the next local midnight as the end of "today". */
  dueFrom: isoDateTimeSchema.optional(),
  dueTo: isoDateTimeSchema.optional(),
  q: z.string().trim().max(100).optional(),
});

/**
 * `dayEnd` is the end of "today" in the user's time zone (the server only knows
 * UTC): 23:59:59.999 local or the next local midnight. Tasks due at or before it count as today.
 */
export const taskSummaryQuerySchema = z.strictObject({
  dayEnd: isoDateTimeSchema,
});

export type RelatedRecordInput = z.input<typeof relatedRecordSchema>;
export type TaskCreateInput = z.input<typeof taskCreateSchema>;
export type TaskUpdateInput = z.input<typeof taskUpdateSchema>;
export type TaskListQuery = z.input<typeof taskListQuerySchema>;
