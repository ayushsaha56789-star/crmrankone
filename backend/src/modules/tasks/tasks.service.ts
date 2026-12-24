import { Types, type QueryFilter } from 'mongoose';
import type { z } from 'zod';
import type {
  Paginated,
  RelatedRef,
  taskCreateSchema,
  TaskDTO,
  taskListQuerySchema,
  TaskSummary,
  taskUpdateSchema,
} from '@rankone/shared';
import { ApiError } from '../../lib/errors.js';
import { escapeRegex, parseSort } from '../../lib/http.js';
import {
  assertActiveMember,
  findVisibleRelated,
  labelFor,
  relatedLabels,
  requireVisibleRelated,
  touchRelated,
  type RelatedInput,
} from '../access/related.js';
import { and as andFilters, taskScope as scopeFor } from '../access/scope.js';
import { recordActivity } from '../activity/activity.service.js';
import type { Principal } from '../auth/principal.js';
import { toUserRef } from '../users/user.mapper.js';
import { Task, type TaskDoc } from './task.model.js';

type TaskCreate = z.output<typeof taskCreateSchema>;
type TaskUpdate = z.output<typeof taskUpdateSchema>;
type TaskListQuery = z.output<typeof taskListQuerySchema>;
type Filter = QueryFilter<TaskDoc>;

const USER_REF = 'firstName lastName email';
const POPULATE = [
  { path: 'assigneeId', select: USER_REF },
  { path: 'completedBy', select: USER_REF },
  { path: 'createdBy', select: USER_REF },
];
/** Reminders may be set slightly in the past (clock skew, slow forms). */
const REMINDER_GRACE_MS = 60_000;

type PopulatedTask = Omit<TaskDoc, 'assigneeId' | 'completedBy' | 'createdBy'> & {
  assigneeId: unknown;
  completedBy: unknown;
  createdBy: unknown;
};

const taskScope = (principal: Principal) => scopeFor<TaskDoc>(principal);
const and = (...filters: Filter[]) => andFilters<TaskDoc>(...filters);
const iso = (date: Date | null | undefined) => (date ? date.toISOString() : null);

// ── Mapping ────────────────────────────────────────────────────────────────

function toTaskDTO(task: PopulatedTask, related: RelatedRef | null): TaskDTO {
  return {
    id: String(task._id),
    title: task.title,
    description: task.description ?? null,
    type: task.type,
    priority: task.priority,
    status: task.status,
    dueAt: iso(task.dueAt),
    allDay: Boolean(task.allDay && task.dueAt),
    remindAt: iso(task.remindAt),
    reminderSentAt: iso(task.reminderSentAt),
    assignee: toUserRef(task.assigneeId),
    related,
    completedAt: iso(task.completedAt),
    completedBy: toUserRef(task.completedBy),
    createdBy: toUserRef(task.createdBy),
    createdAt: task.createdAt.toISOString(),
    updatedAt: task.updatedAt.toISOString(),
  };
}

async function toDTOs(tasks: PopulatedTask[]): Promise<TaskDTO[]> {
  const refs: RelatedInput[] = tasks
    .filter((t) => t.relatedType && t.relatedId)
    .map((t) => ({ type: t.relatedType!, id: String(t.relatedId) }));
  const labels = await relatedLabels(refs);
  return tasks.map((t) =>
    toTaskDTO(
      t,
      t.relatedType && t.relatedId
        ? {
            type: t.relatedType,
            id: String(t.relatedId),
            label: labelFor(labels, t.relatedType, t.relatedId),
          }
        : null,
    ),
  );
}

async function getScoped(principal: Principal, id: string): Promise<TaskDTO> {
  const task = await Task.findOne(and({ _id: id }, await taskScope(principal)))
    .populate(POPULATE)
    .lean<PopulatedTask>();
  if (!task) throw ApiError.notFound('Task');
  const [dto] = await toDTOs([task]);
  return dto!;
}

// ── Validation helpers ─────────────────────────────────────────────────────

async function visibleRelatedOrInvalid(principal: Principal, ref: RelatedInput): Promise<RelatedRef> {
  const related = await findVisibleRelated(principal, ref);
  if (!related) throw ApiError.validation({ related: ['Choose a lead or company you can see'] });
  return related;
}

function assertFutureReminder(remindAt: string | null | undefined) {
  if (remindAt && new Date(remindAt).getTime() < Date.now() - REMINDER_GRACE_MS) {
    throw ApiError.validation({ remindAt: ['Pick a reminder time in the future'] });
  }
}

const sameInstant = (a: Date | null | undefined, b: string | null | undefined) =>
  (a ? a.getTime() : null) === (b ? new Date(b).getTime() : null);

// ── Queries ────────────────────────────────────────────────────────────────

function assigneeFilter(principal: Principal, values: string[] | undefined): Filter {
  if (!values?.length) return {};
  const ids: (Types.ObjectId | null)[] = values
    .filter((v) => v !== 'unassigned')
    .map((v) => new Types.ObjectId(v === 'me' ? principal.userId : v));
  if (values.includes('unassigned')) ids.push(null);
  return { assigneeId: { $in: ids } };
}

function dueFilter(query: TaskListQuery, now: Date): Filter {
  const range: Record<string, Date> = {};
  if (query.dueFrom) range.$gte = new Date(query.dueFrom);
  if (query.dueTo) range.$lt = new Date(query.dueTo);
  return and(
    query.due === 'overdue' ? { status: 'open', dueAt: { $ne: null, $lt: now } } : {},
    query.due === 'none' ? { dueAt: null } : {},
    query.due === 'any' ? { dueAt: { $ne: null } } : {},
    Object.keys(range).length ? { dueAt: range } : {},
  );
}

/** Sorting by due date uses dueSort so tasks without a date come last. */
function taskSort(sortBy: string): Record<string, 1 | -1> {
  const sort = parseSort(sortBy);
  if (!('dueAt' in sort)) return sort;
  const { dueAt: direction, ...rest } = sort;
  return { dueSort: direction!, ...rest };
}

export async function listTasks(principal: Principal, query: TaskListQuery): Promise<Paginated<TaskDTO>> {
  const related: Filter = {};
  if (query.relatedId) {
    // Listing a record's tasks requires seeing the record (404 otherwise).
    if (!query.relatedType) throw ApiError.validation({ relatedType: ['Required with relatedId'] });
    await requireVisibleRelated(principal, { type: query.relatedType, id: query.relatedId });
    Object.assign(related, {
      relatedType: query.relatedType,
      relatedId: new Types.ObjectId(query.relatedId),
    });
  } else if (query.relatedType) {
    related.relatedType = query.relatedType;
  }

  const filter = and(
    await taskScope(principal),
    query.status === 'all' ? {} : { status: query.status },
    assigneeFilter(principal, query.assignee),
    query.type?.length ? { type: { $in: query.type } } : {},
    query.priority?.length ? { priority: { $in: query.priority } } : {},
    related,
    dueFilter(query, new Date()),
    query.q ? { title: new RegExp(escapeRegex(query.q), 'i') } : {},
  );

  const [totalResults, tasks] = await Promise.all([
    Task.countDocuments(filter),
    Task.find(filter)
      .sort(taskSort(query.sortBy))
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .populate(POPULATE)
      .lean<PopulatedTask[]>(),
  ]);
  return {
    results: await toDTOs(tasks),
    page: query.page,
    limit: query.limit,
    totalPages: Math.max(1, Math.ceil(totalResults / query.limit)),
    totalResults,
  };
}

export async function getTask(principal: Principal, id: string): Promise<TaskDTO> {
  return getScoped(principal, id);
}

/** Open tasks assigned to the caller, bucketed around the end of their local "today". */
export async function taskSummary(principal: Principal, dayEndIso: string): Promise<TaskSummary> {
  const now = new Date();
  // Clamp to a sane window so a bad client clock can't produce nonsense.
  const dayEnd = new Date(
    Math.min(Math.max(new Date(dayEndIso).getTime(), now.getTime()), now.getTime() + 48 * 3600_000),
  );
  const hasDue = { $ne: ['$dueAt', null] };
  const count = (condition: unknown) => ({ $sum: { $cond: [condition, 1, 0] } });
  const [row] = await Task.aggregate<TaskSummary>([
    { $match: { status: 'open', assigneeId: new Types.ObjectId(principal.userId) } },
    {
      $group: {
        _id: null,
        overdue: count({ $and: [hasDue, { $lt: ['$dueAt', now] }] }),
        // Inclusive: all-day tasks are stored at 23:59:59.999, which is exactly dayEnd.
        today: count({ $and: [hasDue, { $gte: ['$dueAt', now] }, { $lte: ['$dueAt', dayEnd] }] }),
        upcoming: count({ $and: [hasDue, { $gt: ['$dueAt', dayEnd] }] }),
        noDueDate: count({ $eq: ['$dueAt', null] }),
        open: { $sum: 1 },
      },
    },
    { $project: { _id: 0 } },
  ]);
  return row ?? { overdue: 0, today: 0, upcoming: 0, noDueDate: 0, open: 0 };
}

// ── Mutations ──────────────────────────────────────────────────────────────

export async function createTask(principal: Principal, input: TaskCreate): Promise<TaskDTO> {
  const related = input.related ? await visibleRelatedOrInvalid(principal, input.related) : null;
  const assigneeId =
    input.assigneeId !== undefined ? input.assigneeId : principal.impersonating ? null : principal.userId;
  await assertActiveMember(assigneeId, 'assigneeId');
  assertFutureReminder(input.remindAt);

  const task = await Task.create({
    title: input.title,
    description: input.description ?? null,
    type: input.type ?? 'todo',
    priority: input.priority ?? 'medium',
    dueAt: input.dueAt ?? null,
    allDay: Boolean(input.allDay && input.dueAt),
    remindAt: input.remindAt ?? null,
    assigneeId,
    relatedType: related?.type ?? null,
    relatedId: related?.id ?? null,
    createdBy: principal.userId,
    updatedBy: principal.userId,
  });

  if (related) {
    await Promise.all([
      recordActivity({
        type: 'task.created',
        entityType: related.type,
        entityId: related.id,
        entityLabel: related.label,
        actorId: principal.userId,
        detail: task.title,
      }),
      touchRelated(related),
    ]);
  }
  return getScoped(principal, task.id);
}

export async function updateTask(principal: Principal, id: string, input: TaskUpdate): Promise<TaskDTO> {
  const task = await Task.findOne(and({ _id: id }, await taskScope(principal)));
  if (!task) throw ApiError.notFound('Task');

  const patch: Partial<Record<keyof TaskDoc, unknown>> = {};
  if (input.title !== undefined) patch.title = input.title;
  if (input.description !== undefined) patch.description = input.description;
  if (input.type !== undefined) patch.type = input.type;
  if (input.priority !== undefined) patch.priority = input.priority;
  if (input.dueAt !== undefined) patch.dueAt = input.dueAt;
  if (input.allDay !== undefined) patch.allDay = input.allDay;

  if (input.assigneeId !== undefined) {
    await assertActiveMember(input.assigneeId, 'assigneeId');
    patch.assigneeId = input.assigneeId;
  }

  if (input.related !== undefined) {
    const sameRecord =
      input.related && task.relatedType === input.related.type && String(task.relatedId) === input.related.id;
    if (!sameRecord) {
      const related = input.related ? await visibleRelatedOrInvalid(principal, input.related) : null;
      patch.relatedType = related?.type ?? null;
      patch.relatedId = related?.id ?? null;
    }
  }

  // A new reminder time re-arms the email.
  if (input.remindAt !== undefined && !sameInstant(task.remindAt, input.remindAt)) {
    assertFutureReminder(input.remindAt);
    patch.remindAt = input.remindAt;
    patch.reminderSentAt = null;
    patch.reminderAttempts = 0;
  }

  const completing = input.status === 'done' && task.status !== 'done';
  if (input.status !== undefined && input.status !== task.status) {
    patch.status = input.status;
    patch.completedAt = completing ? new Date() : null;
    patch.completedBy = completing ? principal.userId : null;
  }

  if (!Object.keys(patch).length) return getScoped(principal, id);
  task.set({ ...patch, updatedBy: principal.userId });
  await task.save();

  if (completing && task.relatedType && task.relatedId) {
    const ref = { type: task.relatedType, id: String(task.relatedId) };
    const labels = await relatedLabels([ref]);
    await Promise.all([
      recordActivity({
        type: 'task.completed',
        entityType: ref.type,
        entityId: ref.id,
        entityLabel: labelFor(labels, ref.type, ref.id),
        actorId: principal.userId,
        detail: task.title,
      }),
      touchRelated(ref),
    ]);
  }
  return getScoped(principal, id);
}

export async function deleteTask(principal: Principal, id: string): Promise<void> {
  const task = await Task.findOneAndDelete(and({ _id: id }, await taskScope(principal))).lean();
  if (!task) throw ApiError.notFound('Task');
}
