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
import { escapeRegex } from '../../lib/http.js';
import { assertWithinLimit } from '../../lib/plan.js';
import { deleteAttachedWork } from '../access/cascade.js';
import { assertActiveMember, linkableCompany } from '../access/related.js';
import { and as andFilters, leadScope as scopeFor } from '../access/scope.js';
import { listActivity, recordActivity, type ActivityInput } from '../activity/activity.service.js';
import type { Principal } from '../auth/principal.js';
import {
  checkCustomFieldValues,
  customFieldListFilter,
  customFieldUpdate,
  sortFor,
  storedValues,
} from '../customFields/values.js';
import { getOrgSettings } from '../organizations/organizations.service.js';
import { fullName } from '../users/user.mapper.js';
import { LEAD_POPULATE, toLeadDTO, type PopulatedLead } from './lead.mapper.js';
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

// ── Scope & filters ────────────────────────────────────────────────────────

/** Rows the caller may see. Combined with every lead query; out-of-scope rows are 404. */
const leadScope = (principal: Principal) => scopeFor<LeadDoc>(principal);
const and = (...filters: Filter[]) => andFilters<LeadDoc>(...filters);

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
    query.companyId?.length
      ? { companyId: { $in: query.companyId.map((id) => new Types.ObjectId(id)) } }
      : {},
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

const assertAssignable = (ownerId: string | null | undefined) => assertActiveMember(ownerId, 'ownerId');

/**
 * Resolves the company fields of a create/update: linking a company copies
 * its name; typing a different company name on a linked lead unlinks it.
 */
async function resolveCompanyFields(
  principal: Principal,
  input: { companyId?: string | null | undefined; companyName?: string | null | undefined },
  current?: { companyId: Types.ObjectId | null; companyName: string | null },
): Promise<{ companyId?: string | null; companyName?: string | null }> {
  // Re-sending the existing link (forms send every field) keeps it, even if the
  // company has since moved outside the caller's scope.
  if (input.companyId && current?.companyId && String(current.companyId) === input.companyId) {
    return { companyName: current.companyName };
  }
  if (input.companyId) {
    const company = await linkableCompany(principal, input.companyId);
    return { companyId: company.id, companyName: company.name };
  }
  const out: { companyId?: string | null; companyName?: string | null } = {};
  if (input.companyId === null) out.companyId = null;
  if (input.companyName !== undefined) {
    out.companyName = input.companyName;
    if (current?.companyId && input.companyName !== current.companyName) out.companyId = null;
  }
  return out;
}

/** The status new leads get when none is given: the first "open" status. */
export async function defaultLeadStatus(principal: Principal): Promise<string> {
  return defaultStatus(principal);
}

/** `count` board positions above the current top of a column, in top-to-bottom order. */
export async function ranksOnTop(status: string, count: number): Promise<number[]> {
  const first = await Lead.findOne({ status }).sort({ rank: 1 }).select('rank').lean();
  const base = first ? first.rank : 0;
  return Array.from({ length: count }, (_, i) => base - (count - i) * RANK_GAP);
}

async function topRank(status: string): Promise<number> {
  const first = await Lead.findOne({ status }).sort({ rank: 1 }).select('rank').lean();
  return first ? first.rank - RANK_GAP : 0;
}

function isDuplicateEmail(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: number }).code === 11000;
}

async function findPopulated(filter: Filter) {
  return Lead.findOne(filter).populate(LEAD_POPULATE).lean<PopulatedLead>();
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

/** Scope + list filters: what the list (and the CSV export) shows for this query. */
export async function leadListFilter(
  principal: Principal,
  query: Omit<LeadListQuery, 'page' | 'limit'>,
): Promise<Filter> {
  return and(
    await leadScope(principal),
    listFilters(query),
    (await customFieldListFilter(principal.orgId, 'leads', query.cf)) as Filter,
  );
}

export async function listLeads(principal: Principal, query: LeadListQuery): Promise<Paginated<LeadDTO>> {
  const filter = await leadListFilter(principal, query);
  const [totalResults, leads] = await Promise.all([
    Lead.countDocuments(filter),
    Lead.find(filter)
      .sort(sortFor(query.sortBy))
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .populate(LEAD_POPULATE)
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
  const filter = and(
    await leadScope(principal),
    listFilters(query),
    (await customFieldListFilter(principal.orgId, 'leads', query.cf)) as Filter,
  );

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
          .populate(LEAD_POPULATE)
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
  const company = await resolveCompanyFields(principal, input);
  const customFields = storedValues(
    await checkCustomFieldValues(principal.orgId, 'leads', input.customFields, 'create'),
  );

  const ownerId =
    input.ownerId !== undefined ? input.ownerId : principal.impersonating ? null : principal.userId;
  let lead;
  try {
    lead = await Lead.create({
      ...input,
      ...company,
      customFields,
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
  const { customFields: customInput, ...fields } = input;
  const customValues = await checkCustomFieldValues(
    principal.orgId,
    'leads',
    customInput,
    'update',
    lead.get('customFields'),
  );

  if (input.status !== undefined && input.status !== lead.status) {
    await assertValidStatus(principal, input.status);
    lead.rank = await topRank(input.status);
  }
  if (input.ownerId !== undefined) await assertAssignable(input.ownerId);
  const patch: Record<string, unknown> = {
    ...fields,
    ...(await resolveCompanyFields(principal, fields, lead)),
  };

  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const [key, value] of Object.entries(patch)) {
    const before = normalise(lead.get(key));
    const after = normalise(value);
    if (JSON.stringify(before) !== JSON.stringify(after)) changes[key] = { from: before, to: after };
  }
  const custom = customFieldUpdate(lead.get('customFields'), customValues);
  Object.assign(changes, custom.changes);
  if (!Object.keys(changes).length) return getScoped(principal, id);

  lead.set(patch);
  lead.set({ updatedBy: principal.userId, lastActivityAt: new Date() });
  try {
    await lead.save();
  } catch (err) {
    if (isDuplicateEmail(err))
      throw ApiError.conflict('A lead with this email already exists', { field: 'email' });
    throw err;
  }
  // Custom fields go in their own key-by-key update (see customFieldUpdate).
  if (custom.update) await Lead.updateOne({ _id: lead._id }, custom.update);

  const label = fullName(lead);
  const base = {
    entityType: 'lead' as const,
    entityId: lead._id,
    entityLabel: label,
    actorId: principal.userId,
  };
  // The company link shows up as its companyName change; raw ids mean nothing on a timeline.
  const { status, ownerId, companyId: _companyId, ...rest } = changes;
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
  await deleteAttachedWork('lead', [lead._id]);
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
      await deleteAttachedWork(
        'lead',
        targets.map((t) => t._id),
      );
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
