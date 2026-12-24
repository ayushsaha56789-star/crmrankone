import { Types, type QueryFilter } from 'mongoose';
import type { z } from 'zod';
import type {
  ActivityDTO,
  BulkResult,
  LeadBoardResponse,
  leadBoardQuerySchema,
  leadBulkSchema,
  leadCreateSchema,
  LeadDTO,
  leadListQuerySchema,
  leadMoveSchema,
  leadUpdateSchema,
  Paginated,
} from '@rankone/shared';
import { ApiError } from '../../lib/errors.js';
import { escapeRegex, parseSort } from '../../lib/http.js';
import { assertWithinLimit } from '../../lib/plan.js';
import { listActivity, recordActivity, type ActivityInput } from '../activity/activity.service.js';
import type { Principal } from '../auth/principal.js';
import { getOrgSettings } from '../organizations/organizations.service.js';
import { teamScopeUserIds } from '../teams/teams.service.js';
import { fullName } from '../users/user.mapper.js';
import { User } from '../users/user.model.js';
import { toLeadDTO, type PopulatedLead } from './lead.mapper.js';
import { Lead, type LeadDoc } from './lead.model.js';

type LeadCreate = z.output<typeof leadCreateSchema>;
type LeadUpdate = z.output<typeof leadUpdateSchema>;
type LeadListQuery = z.output<typeof leadListQuerySchema>;
type LeadBoardQuery = z.output<typeof leadBoardQuerySchema>;
type LeadMove = z.output<typeof leadMoveSchema>;
type LeadBulk = z.output<typeof leadBulkSchema>;
type Filter = QueryFilter<LeadDoc>;

const RANK_GAP = 1024;
const MIN_RANK_GAP = 1e-6;
const USER_REF = 'firstName lastName email';

// ── Scope & filters ────────────────────────────────────────────────────────

/** Rows the caller may see. Combined with every lead query; out-of-scope rows are 404. */
export async function leadScope(principal: Principal): Promise<Filter> {
  if (principal.dataScope === 'org') return {};
  const ids =
    principal.dataScope === 'team'
      ? await teamScopeUserIds(principal)
      : [new Types.ObjectId(principal.userId)];
  return { $or: [{ ownerId: { $in: ids } }, { createdBy: { $in: ids } }] };
}

function and(...filters: Filter[]): Filter {
  const parts = filters.filter((f) => Object.keys(f).length > 0);
  if (parts.length === 0) return {};
  if (parts.length === 1) return parts[0]!;
  return { $and: parts };
}

/** Every search word must match at least one field: "jane acme" finds Jane at Acme. */
function searchFilter(q: string | undefined): Filter {
  const terms = (q ?? '').split(/\s+/).filter(Boolean).slice(0, 5);
  if (!terms.length) return {};
  return and(
    ...terms.map((term) => {
      const re = new RegExp(escapeRegex(term), 'i');
      return {
        $or: [{ firstName: re }, { lastName: re }, { email: re }, { companyName: re }, { phone: re }],
      };
    }),
  );
}

function ownerFilter(ownerIds: string[] | undefined): Filter {
  if (!ownerIds?.length) return {};
  const ids = ownerIds.filter((id) => id !== 'unassigned').map((id) => new Types.ObjectId(id));
  const values: (Types.ObjectId | null)[] = ownerIds.includes('unassigned') ? [...ids, null] : ids;
  return { ownerId: { $in: values } };
}

function endOfDayIfDateOnly(value: string): Date {
  const date = new Date(value);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(date.getTime() + 24 * 60 * 60 * 1000) : date;
}

function listFilters(
  query: Pick<LeadListQuery, 'q' | 'status' | 'source' | 'ownerId' | 'tag'> & Partial<LeadListQuery>,
): Filter {
  const created: Record<string, Date> = {};
  if (query.createdFrom) created.$gte = new Date(query.createdFrom);
  if (query.createdTo) created.$lt = endOfDayIfDateOnly(query.createdTo);
  return and(
    searchFilter(query.q),
    query.status?.length ? { status: { $in: query.status } } : {},
    query.source?.length ? { source: { $in: query.source } } : {},
    ownerFilter(query.ownerId),
    query.tag?.length ? { tags: { $in: query.tag.map((t) => t.toLowerCase()) } } : {},
    Object.keys(created).length ? { createdAt: created } : {},
  );
}

// ── Helpers ────────────────────────────────────────────────────────────────

async function assertValidStatus(principal: Principal, status: string) {
  const { leadStatuses } = await getOrgSettings(principal.orgId);
  if (!leadStatuses.some((s) => s.key === status)) throw ApiError.validation({ status: ['Unknown status'] });
}

async function defaultStatus(principal: Principal): Promise<string> {
  const { leadStatuses } = await getOrgSettings(principal.orgId);
  return (leadStatuses.find((s) => s.category === 'open') ?? leadStatuses[0])!.key;
}

async function assertAssignable(ownerId: string | null | undefined) {
  if (!ownerId) return;
  if (!(await User.exists({ _id: ownerId, status: 'active' }))) {
    throw ApiError.validation({ ownerId: ['Choose an active member of this workspace'] });
  }
}

async function topRank(status: string): Promise<number> {
  const first = await Lead.findOne({ status }).sort({ rank: 1 }).select('rank').lean();
  return first ? first.rank - RANK_GAP : 0;
}

function isDuplicateEmail(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: number }).code === 11000;
}

async function findPopulated(filter: Filter) {
  return Lead.findOne(filter)
    .populate('ownerId', USER_REF)
    .populate('createdBy', USER_REF)
    .lean<PopulatedLead>();
}

async function getScoped(principal: Principal, id: string): Promise<LeadDTO> {
  const lead = await findPopulated(and({ _id: id }, await leadScope(principal)));
  if (!lead) throw ApiError.notFound('Lead');
  return toLeadDTO(lead);
}

function normalise(value: unknown): unknown {
  if (value instanceof Types.ObjectId) return String(value);
  if (Array.isArray(value)) return value.map(normalise);
  return value ?? null;
}

// ── Queries ────────────────────────────────────────────────────────────────

export async function listLeads(principal: Principal, query: LeadListQuery): Promise<Paginated<LeadDTO>> {
  const filter = and(await leadScope(principal), listFilters(query));
  const [totalResults, leads] = await Promise.all([
    Lead.countDocuments(filter),
    Lead.find(filter)
      .sort(parseSort(query.sortBy))
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .populate('ownerId', USER_REF)
      .populate('createdBy', USER_REF)
      .lean<PopulatedLead[]>(),
  ]);
  return {
    results: leads.map(toLeadDTO),
    page: query.page,
    limit: query.limit,
    totalPages: Math.max(1, Math.ceil(totalResults / query.limit)),
    totalResults,
  };
}

export async function getLead(principal: Principal, id: string): Promise<LeadDTO> {
  return getScoped(principal, id);
}

export async function boardLeads(principal: Principal, query: LeadBoardQuery): Promise<LeadBoardResponse> {
  const { leadStatuses } = await getOrgSettings(principal.orgId);
  const filter = and(await leadScope(principal), listFilters(query));

  const [totals, columns] = await Promise.all([
    Lead.aggregate<{ _id: string; total: number; totalValue: number }>([
      { $match: filter },
      { $group: { _id: '$status', total: { $sum: 1 }, totalValue: { $sum: { $ifNull: ['$value', 0] } } } },
    ]),
    Promise.all(
      leadStatuses.map((s) =>
        Lead.find(and(filter, { status: s.key }))
          .sort({ rank: 1, _id: 1 })
          .limit(query.perColumn)
          .populate('ownerId', USER_REF)
          .populate('createdBy', USER_REF)
          .lean<PopulatedLead[]>(),
      ),
    ),
  ]);

  const byStatus = new Map(totals.map((t) => [t._id, t]));
  return {
    columns: leadStatuses.map((s, i) => ({
      status: s.key,
      total: byStatus.get(s.key)?.total ?? 0,
      totalValue: byStatus.get(s.key)?.totalValue ?? 0,
      leads: (columns[i] ?? []).map(toLeadDTO),
    })),
  };
}

export async function listTags(principal: Principal): Promise<string[]> {
  const tags = (await Lead.distinct('tags', await leadScope(principal))) as string[];
  return tags.sort((a, b) => a.localeCompare(b)).slice(0, 500);
}

export async function leadActivity(principal: Principal, id: string): Promise<ActivityDTO[]> {
  if (!(await Lead.exists(and({ _id: id }, await leadScope(principal))))) throw ApiError.notFound('Lead');
  return listActivity({ entityType: 'lead', entityId: new Types.ObjectId(id) }, 100);
}

// ── Mutations ──────────────────────────────────────────────────────────────

export async function createLead(principal: Principal, input: LeadCreate): Promise<LeadDTO> {
  assertWithinLimit(principal.plan, 'maxLeads', await Lead.countDocuments(), 1, 'leads');
  const status = input.status ?? (await defaultStatus(principal));
  await assertValidStatus(principal, status);
  await assertAssignable(input.ownerId);

  const ownerId =
    input.ownerId !== undefined ? input.ownerId : principal.impersonating ? null : principal.userId;
  let lead;
  try {
    lead = await Lead.create({
      ...input,
      status,
      ownerId,
      rank: await topRank(status),
      createdBy: principal.userId,
      updatedBy: principal.userId,
      lastActivityAt: new Date(),
    });
  } catch (err) {
    if (isDuplicateEmail(err))
      throw ApiError.conflict('A lead with this email already exists', { field: 'email' });
    throw err;
  }
  await recordActivity({
    type: 'lead.created',
    entityType: 'lead',
    entityId: lead._id,
    entityLabel: fullName(lead),
    actorId: principal.userId,
  });
  return getScoped(principal, lead.id);
}

export async function updateLead(principal: Principal, id: string, input: LeadUpdate): Promise<LeadDTO> {
  const lead = await Lead.findOne(and({ _id: id }, await leadScope(principal)));
  if (!lead) throw ApiError.notFound('Lead');

  if (input.status !== undefined && input.status !== lead.status) {
    await assertValidStatus(principal, input.status);
    lead.rank = await topRank(input.status);
  }
  if (input.ownerId !== undefined) await assertAssignable(input.ownerId);

  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const [key, value] of Object.entries(input) as [keyof LeadUpdate, unknown][]) {
    const before = normalise(lead.get(key));
    const after = normalise(value);
    if (JSON.stringify(before) !== JSON.stringify(after)) changes[key] = { from: before, to: after };
  }
  if (!Object.keys(changes).length) return getScoped(principal, id);

  lead.set(input);
  lead.set({ updatedBy: principal.userId, lastActivityAt: new Date() });
  try {
    await lead.save();
  } catch (err) {
    if (isDuplicateEmail(err))
      throw ApiError.conflict('A lead with this email already exists', { field: 'email' });
    throw err;
  }

  const label = fullName(lead);
  const base = {
    entityType: 'lead' as const,
    entityId: lead._id,
    entityLabel: label,
    actorId: principal.userId,
  };
  const { status, ownerId, ...rest } = changes;
  const entries: ActivityInput[] = [];
  if (status) entries.push({ ...base, type: 'lead.status_changed', changes: { status } });
  if (ownerId) entries.push({ ...base, type: 'lead.assigned', changes: { ownerId } });
  if (Object.keys(rest).length) entries.push({ ...base, type: 'lead.updated', changes: rest });
  await recordActivity(...entries);

  return getScoped(principal, id);
}

export async function deleteLead(principal: Principal, id: string): Promise<void> {
  const lead = await Lead.findOneAndDelete(and({ _id: id }, await leadScope(principal))).lean();
  if (!lead) throw ApiError.notFound('Lead');
  await recordActivity({
    type: 'lead.deleted',
    entityType: 'lead',
    entityId: lead._id,
    entityLabel: fullName(lead),
    actorId: principal.userId,
  });
}

/** Evenly re-spaces a column when repeated midpoint inserts have used up the precision. */
async function rebalanceColumn(status: string) {
  const leads = await Lead.find({ status }).sort({ rank: 1, _id: 1 }).select('_id').lean();
  await Promise.all(
    leads.map((l, i) => Lead.updateOne({ _id: l._id }, { $set: { rank: (i + 1) * RANK_GAP } })),
  );
}

export async function moveLead(principal: Principal, id: string, input: LeadMove): Promise<LeadDTO> {
  const scope = await leadScope(principal);
  const lead = await Lead.findOne(and({ _id: id }, scope));
  if (!lead) throw ApiError.notFound('Lead');
  await assertValidStatus(principal, input.status);

  const neighbour = (neighbourId: string | null | undefined) =>
    neighbourId && neighbourId !== id
      ? Lead.findOne(and({ _id: neighbourId, status: input.status }, scope))
          .select('rank')
          .lean()
      : Promise.resolve(null);

  let [above, below] = await Promise.all([neighbour(input.afterId), neighbour(input.beforeId)]);
  if (above && below && Math.abs(below.rank - above.rank) < MIN_RANK_GAP) {
    await rebalanceColumn(input.status);
    [above, below] = await Promise.all([neighbour(input.afterId), neighbour(input.beforeId)]);
  }

  const rank =
    above && below
      ? (above.rank + below.rank) / 2
      : above
        ? above.rank + RANK_GAP
        : below
          ? below.rank - RANK_GAP
          : await topRank(input.status);

  const previousStatus = lead.status;
  lead.set({ status: input.status, rank, updatedBy: principal.userId, lastActivityAt: new Date() });
  await lead.save();

  if (previousStatus !== input.status) {
    await recordActivity({
      type: 'lead.status_changed',
      entityType: 'lead',
      entityId: lead._id,
      entityLabel: fullName(lead),
      actorId: principal.userId,
      changes: { status: { from: previousStatus, to: input.status } },
    });
  }
  return getScoped(principal, id);
}

export async function bulkLeads(principal: Principal, input: LeadBulk): Promise<BulkResult> {
  const required = input.action === 'delete' ? 'leads:delete' : 'leads:update';
  if (!principal.permissions.has(required)) throw ApiError.forbidden();

  const filter = and(
    { _id: { $in: input.ids.map((i) => new Types.ObjectId(i)) } },
    await leadScope(principal),
  );
  const targets = await Lead.find(filter).select('firstName lastName status ownerId').lean();
  if (!targets.length) return { matched: 0, modified: 0 };
  const targetFilter: Filter = { _id: { $in: targets.map((t) => t._id) } };
  const stamp = { updatedBy: new Types.ObjectId(principal.userId), lastActivityAt: new Date() };
  const activity = (
    lead: (typeof targets)[number],
    type: ActivityInput['type'],
    changes?: ActivityInput['changes'],
  ) => ({
    type,
    entityType: 'lead' as const,
    entityId: lead._id,
    entityLabel: fullName(lead),
    actorId: principal.userId,
    changes: changes ?? null,
  });

  switch (input.action) {
    case 'delete': {
      const result = await Lead.deleteMany(targetFilter);
      await recordActivity(...targets.map((t) => activity(t, 'lead.deleted')));
      return { matched: targets.length, modified: result.deletedCount };
    }
    case 'assign': {
      await assertAssignable(input.ownerId);
      const result = await Lead.updateMany(targetFilter, { $set: { ownerId: input.ownerId, ...stamp } });
      await recordActivity(
        ...targets
          .filter((t) => String(t.ownerId) !== String(input.ownerId))
          .map((t) =>
            activity(t, 'lead.assigned', { ownerId: { from: normalise(t.ownerId), to: input.ownerId } }),
          ),
      );
      return { matched: result.matchedCount, modified: result.modifiedCount };
    }
    case 'status': {
      await assertValidStatus(principal, input.status);
      const rank = await topRank(input.status);
      const result = await Lead.updateMany(targetFilter, { $set: { status: input.status, rank, ...stamp } });
      await recordActivity(
        ...targets
          .filter((t) => t.status !== input.status)
          .map((t) => activity(t, 'lead.status_changed', { status: { from: t.status, to: input.status } })),
      );
      return { matched: result.matchedCount, modified: result.modifiedCount };
    }
    case 'addTags': {
      // $literal: inside a pipeline a user tag like "$email" would otherwise be read as a field path.
      const result = await Lead.updateMany(
        targetFilter,
        [
          {
            $set: {
              tags: { $slice: [{ $setUnion: ['$tags', { $literal: input.tags }] }, 20] },
              updatedBy: { $literal: stamp.updatedBy },
              lastActivityAt: { $literal: stamp.lastActivityAt },
            },
          },
        ],
        { updatePipeline: true },
      );
      return { matched: result.matchedCount, modified: result.modifiedCount };
    }
    case 'removeTags': {
      const result = await Lead.updateMany(targetFilter, {
        $pull: { tags: { $in: input.tags } },
        $set: stamp,
      });
      return { matched: result.matchedCount, modified: result.modifiedCount };
    }
  }
}
