import { Types, type QueryFilter } from 'mongoose';
import type { z } from 'zod';
import type {
  ActivityDTO,
  BulkResult,
  DealBoardResponse,
  dealBoardQuerySchema,
  dealBulkSchema,
  dealCreateSchema,
  DealDTO,
  dealListQuerySchema,
  dealMoveSchema,
  dealUpdateSchema,
  Paginated,
} from '@rankone/shared';
import { ApiError } from '../../lib/errors.js';
import { escapeRegex } from '../../lib/http.js';
import { deleteAttachedWork } from '../access/cascade.js';
import { assertActiveMember, linkableCompany, linkableContact, linkableLead } from '../access/related.js';
import { and as andFilters, dealScope as scopeFor } from '../access/scope.js';
import { listActivity, recordActivity, type ActivityInput } from '../activity/activity.service.js';
import type { Principal } from '../auth/principal.js';
import { Company } from '../companies/company.model.js';
import { Contact } from '../contacts/contact.model.js';
import {
  checkCustomFieldValues,
  customFieldListFilter,
  customFieldUpdate,
  sortFor,
  storedValues,
} from '../customFields/values.js';
import { Lead } from '../leads/lead.model.js';
import { getOrgSettings } from '../organizations/organizations.service.js';
import type { PipelineDoc } from '../pipelines/pipeline.model.js';
import {
  assertStage,
  pipelinesById,
  resolvePipeline,
  stageOf,
  toPipelineDTO,
} from '../pipelines/pipelines.service.js';
import { fullName } from '../users/user.mapper.js';
import { DEAL_POPULATE, toDealDTO, type PopulatedDeal } from './deal.mapper.js';
import { Deal, type DealDoc } from './deal.model.js';

type DealCreate = z.output<typeof dealCreateSchema>;
type DealUpdate = z.output<typeof dealUpdateSchema>;
type DealListQuery = z.output<typeof dealListQuerySchema>;
type DealBoardQuery = z.output<typeof dealBoardQuerySchema>;
type DealMove = z.output<typeof dealMoveSchema>;
type DealBulk = z.output<typeof dealBulkSchema>;
type Filter = QueryFilter<DealDoc>;
type Changes = Record<string, { from: unknown; to: unknown }>;

const RANK_GAP = 1024;
const MIN_RANK_GAP = 1e-6;

// ── Scope & filters ────────────────────────────────────────────────────────

/** Deals the caller may see: owned or created by someone in their scope. Out-of-scope deals are 404. */
const dealScope = (principal: Principal) => scopeFor<DealDoc>(principal);
const and = (...filters: Filter[]) => andFilters<DealDoc>(...filters);
const oid = (id: string) => new Types.ObjectId(id);

/** Every search word must appear in the title. */
function searchFilter(q: string | undefined): Filter {
  const terms = (q ?? '').split(/\s+/).filter(Boolean).slice(0, 5);
  if (!terms.length) return {};
  return and(...terms.map((term) => ({ title: new RegExp(escapeRegex(term), 'i') })));
}

function ownerFilter(ownerIds: string[] | undefined): Filter {
  if (!ownerIds?.length) return {};
  const ids = ownerIds.filter((id) => id !== 'unassigned').map(oid);
  const values: (Types.ObjectId | null)[] = ownerIds.includes('unassigned') ? [...ids, null] : ids;
  return { ownerId: { $in: values } };
}

const idsFilter = (field: 'companyId' | 'contactId' | 'leadId', ids: string[] | undefined): Filter =>
  ids?.length ? ({ [field]: { $in: ids.map(oid) } } as Filter) : {};

function endOfDayIfDateOnly(value: string): Date {
  const date = new Date(value);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(date.getTime() + 24 * 60 * 60 * 1000) : date;
}

type FilterInput = Partial<
  Pick<
    DealListQuery,
    | 'q'
    | 'pipelineId'
    | 'stage'
    | 'status'
    | 'ownerId'
    | 'tag'
    | 'companyId'
    | 'contactId'
    | 'leadId'
    | 'closeFrom'
    | 'closeTo'
    | 'createdFrom'
    | 'createdTo'
  >
>;

function listFilters(query: FilterInput): Filter {
  const close: Record<string, string> = {};
  if (query.closeFrom) close.$gte = query.closeFrom;
  if (query.closeTo) close.$lte = query.closeTo;
  const created: Record<string, Date> = {};
  if (query.createdFrom) created.$gte = new Date(query.createdFrom);
  if (query.createdTo) created.$lt = endOfDayIfDateOnly(query.createdTo);
  return and(
    searchFilter(query.q),
    query.pipelineId ? { pipelineId: oid(query.pipelineId) } : {},
    query.stage?.length ? { stage: { $in: query.stage } } : {},
    query.status?.length ? { status: { $in: query.status } } : {},
    ownerFilter(query.ownerId),
    query.tag?.length ? { tags: { $in: query.tag.map((t) => t.toLowerCase()) } } : {},
    idsFilter('companyId', query.companyId),
    idsFilter('contactId', query.contactId),
    idsFilter('leadId', query.leadId),
    Object.keys(close).length ? { expectedCloseDate: close } : {},
    Object.keys(created).length ? { createdAt: created } : {},
  );
}

// ── Helpers ────────────────────────────────────────────────────────────────

const assertAssignable = (ownerId: string | null | undefined) => assertActiveMember(ownerId, 'ownerId');

/** The position above the current top card of a column (columns are open deals of one stage). */
async function topRank(pipelineId: Types.ObjectId, stage: string): Promise<number> {
  const first = await Deal.findOne({ pipelineId, stage, status: 'open' })
    .sort({ rank: 1 })
    .select('rank')
    .lean();
  return first ? first.rank - RANK_GAP : 0;
}

async function findPopulated(filter: Filter) {
  return Deal.findOne(filter).populate(DEAL_POPULATE).lean<PopulatedDeal>();
}

async function getScoped(principal: Principal, id: string): Promise<DealDTO> {
  const [deal, pipelines] = await Promise.all([
    findPopulated(and({ _id: id }, await dealScope(principal))),
    pipelinesById(),
  ]);
  if (!deal) throw ApiError.notFound('Deal');
  return toDealDTO(deal, pipelines);
}

function normalise(value: unknown): unknown {
  if (value instanceof Types.ObjectId) return String(value);
  if (Array.isArray(value)) return value.map(normalise);
  return value ?? null;
}

interface Links {
  leadId?: string | null;
  companyId?: string | null;
  contactId?: string | null;
}

/**
 * Checks the lead, company and contact a deal links to: the caller must be
 * able to see each one. Re-sending the current link always passes (forms send
 * every field), even if that record has since left the caller's scope. On
 * create, a contact's or lead's company fills in the company when none is given.
 */
async function resolveLinks(principal: Principal, input: Links, current?: DealDoc): Promise<Links> {
  const same = (field: keyof Links) =>
    current && input[field] && current[field] && String(current[field]) === input[field];
  const out: Links = {};
  let inferredCompany: Types.ObjectId | null = null;
  if (input.leadId !== undefined) {
    if (input.leadId && !same('leadId')) {
      const lead = await linkableLead(principal, input.leadId);
      inferredCompany ??= lead.companyId;
    }
    out.leadId = input.leadId;
  }
  if (input.contactId !== undefined) {
    if (input.contactId && !same('contactId')) {
      const contact = await linkableContact(principal, input.contactId);
      inferredCompany = contact.companyId ?? inferredCompany;
    }
    out.contactId = input.contactId;
  }
  if (input.companyId !== undefined) {
    if (input.companyId && !same('companyId')) await linkableCompany(principal, input.companyId);
    out.companyId = input.companyId;
  } else if (!current && inferredCompany) {
    out.companyId = String(inferredCompany);
  }
  return out;
}

/** Display names of linked records, so timeline entries say "Acme" rather than an id. */
async function linkLabel(field: 'companyId' | 'contactId' | 'leadId', id: unknown): Promise<string | null> {
  if (!id) return null;
  if (field === 'companyId') return (await Company.findById(id).select('name').lean())?.name ?? null;
  const doc =
    field === 'contactId'
      ? await Contact.findById(id).select('firstName lastName').lean()
      : await Lead.findById(id).select('firstName lastName').lean();
  return doc ? fullName(doc) : null;
}

const LINK_CHANGE_KEY = { companyId: 'company', contactId: 'contact', leadId: 'lead' } as const;

// ── Queries ────────────────────────────────────────────────────────────────

/** Scope + list filters: what the list (and the CSV export) shows for this query. */
export async function dealListFilter(
  principal: Principal,
  query: Omit<DealListQuery, 'page' | 'limit'>,
): Promise<Filter> {
  return and(
    await dealScope(principal),
    listFilters(query),
    (await customFieldListFilter(principal.orgId, 'deals', query.cf)) as Filter,
  );
}

export async function listDeals(principal: Principal, query: DealListQuery): Promise<Paginated<DealDTO>> {
  const filter = await dealListFilter(principal, query);
  const [totalResults, deals, pipelines] = await Promise.all([
    Deal.countDocuments(filter),
    Deal.find(filter)
      .sort(sortFor(query.sortBy))
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .populate(DEAL_POPULATE)
      .lean<PopulatedDeal[]>(),
    pipelinesById(),
  ]);
  return {
    results: deals.map((d) => toDealDTO(d, pipelines)),
    page: query.page,
    limit: query.limit,
    totalPages: Math.max(1, Math.ceil(totalResults / query.limit)),
    totalResults,
  };
}

export async function getDeal(principal: Principal, id: string): Promise<DealDTO> {
  return getScoped(principal, id);
}

export async function boardDeals(principal: Principal, query: DealBoardQuery): Promise<DealBoardResponse> {
  const pipeline = await resolvePipeline(query.pipelineId);
  const filter = and(
    await dealScope(principal),
    listFilters(query),
    (await customFieldListFilter(principal.orgId, 'deals', query.cf)) as Filter,
    { pipelineId: pipeline._id, status: 'open' },
  );
  const pipelines = new Map([[String(pipeline._id), pipeline]]);

  const [totals, columns, open] = await Promise.all([
    Deal.aggregate<{ _id: string; total: number; totalValue: number; weightedValue: number }>([
      { $match: filter },
      {
        $group: {
          _id: '$stage',
          total: { $sum: 1 },
          totalValue: { $sum: '$value' },
          weightedValue: { $sum: { $divide: [{ $multiply: ['$value', '$probability'] }, 100] } },
        },
      },
    ]),
    Promise.all(
      pipeline.stages.map((s) =>
        Deal.find(and(filter, { stage: s.key }))
          .sort({ rank: 1, _id: 1 })
          .limit(query.perColumn)
          .populate(DEAL_POPULATE)
          .lean<PopulatedDeal[]>(),
      ),
    ),
    Deal.countDocuments({ pipelineId: pipeline._id, status: 'open' }),
  ]);

  const byStage = new Map(totals.map((t) => [t._id, t]));
  return {
    pipeline: toPipelineDTO(pipeline, open),
    columns: pipeline.stages.map((s, i) => ({
      stage: s.key,
      total: byStage.get(s.key)?.total ?? 0,
      totalValue: byStage.get(s.key)?.totalValue ?? 0,
      weightedValue: Math.round((byStage.get(s.key)?.weightedValue ?? 0) * 100) / 100,
      deals: (columns[i] ?? []).map((d) => toDealDTO(d, pipelines)),
    })),
  };
}

export async function listDealTags(principal: Principal): Promise<string[]> {
  const tags = (await Deal.distinct('tags', await dealScope(principal))) as string[];
  return tags.sort((a, b) => a.localeCompare(b)).slice(0, 500);
}

export async function dealActivity(principal: Principal, id: string): Promise<ActivityDTO[]> {
  if (!(await Deal.exists(and({ _id: id }, await dealScope(principal))))) throw ApiError.notFound('Deal');
  return listActivity({ entityType: 'deal', entityId: oid(id) }, 100);
}

// ── Mutations ──────────────────────────────────────────────────────────────

/**
 * Checks what a new deal needs from the workspace (pipeline, stage, owner,
 * custom fields) without writing anything. Lead conversion runs it first, so a
 * bad deal doesn't leave a half-made company or contact behind.
 */
export async function checkNewDeal(
  principal: Principal,
  input: Pick<DealCreate, 'pipelineId' | 'stage' | 'ownerId' | 'customFields'>,
): Promise<void> {
  const pipeline = await resolvePipeline(input.pipelineId);
  if (input.stage) assertStage(pipeline, input.stage);
  await assertAssignable(input.ownerId);
  await checkCustomFieldValues(principal.orgId, 'deals', input.customFields, 'create');
}

export async function createDeal(principal: Principal, input: DealCreate): Promise<DealDTO> {
  const pipeline = await resolvePipeline(input.pipelineId);
  const firstStage = pipeline.stages[0];
  if (!firstStage) throw ApiError.conflict(`${pipeline.name} has no stages`);
  const stage = input.stage ? assertStage(pipeline, input.stage) : firstStage;
  await assertAssignable(input.ownerId);
  const links = await resolveLinks(principal, input);
  const customFields = storedValues(
    await checkCustomFieldValues(principal.orgId, 'deals', input.customFields, 'create'),
  );
  const ownerId =
    input.ownerId !== undefined ? input.ownerId : principal.impersonating ? null : principal.userId;
  const pinned = input.probability ?? null;
  const now = new Date();

  const deal = await Deal.create({
    title: input.title,
    value: input.value,
    pipelineId: pipeline._id,
    stage: stage.key,
    status: 'open',
    probability: pinned ?? stage.probability,
    customProbability: pinned !== null,
    expectedCloseDate: input.expectedCloseDate ?? null,
    ...links,
    ownerId,
    tags: input.tags ?? [],
    description: input.description ?? null,
    customFields,
    rank: await topRank(pipeline._id, stage.key),
    stageEnteredAt: now,
    lastActivityAt: now,
    createdBy: principal.userId,
    updatedBy: principal.userId,
  });
  await recordActivity({
    type: 'deal.created',
    entityType: 'deal',
    entityId: deal._id,
    entityLabel: deal.title,
    actorId: principal.userId,
  });
  return getScoped(principal, deal.id);
}

/** Applies a status change to the deal and says which feed entry it makes. */
async function applyStatus(
  principal: Principal,
  deal: InstanceType<typeof Deal>,
  pipeline: PipelineDoc,
  input: DealUpdate,
): Promise<ActivityInput['type'] | null> {
  const next = input.status ?? deal.status;
  const errors: Record<string, string[]> = {};
  if (input.lostReason && next !== 'lost') errors.lostReason = ['Only lost deals have a lost reason'];
  if (input.wonReason && next !== 'won') errors.wonReason = ['Only won deals have a won reason'];
  if (input.closeNote && next === 'open') errors.closeNote = ['Open deals have no closing note'];

  if (next === 'lost') {
    const reason = input.lostReason !== undefined ? input.lostReason : deal.lostReason;
    const { dealSettings } = await getOrgSettings(principal.orgId);
    if (dealSettings.requireLostReason && !reason) errors.lostReason = ['Pick a reason for losing this deal'];
  }
  if (Object.keys(errors).length) throw ApiError.validation(errors);

  if (input.status === undefined || input.status === deal.status) {
    // Same status: only the reason or note can change.
    if (input.lostReason !== undefined) deal.lostReason = input.lostReason;
    if (input.wonReason !== undefined) deal.wonReason = input.wonReason;
    if (input.closeNote !== undefined) deal.closeNote = input.closeNote;
    return null;
  }

  const now = new Date();
  if (next === 'open') {
    const stage = stageOf(pipeline, deal.stage) ?? pipeline.stages[0];
    deal.set({
      status: 'open',
      closedAt: null,
      lostReason: null,
      wonReason: null,
      closeNote: null,
      // A closed deal's probability was 100 or 0; reopening hands it back to its stage.
      customProbability: false,
      probability: stage?.probability ?? 0,
      stage: stage?.key ?? deal.stage,
      stageEnteredAt: now,
      rank: await topRank(deal.pipelineId, stage?.key ?? deal.stage),
    });
    return 'deal.reopened';
  }
  deal.set({
    status: next,
    closedAt: now,
    probability: next === 'won' ? 100 : 0,
    lostReason: next === 'lost' ? (input.lostReason ?? deal.lostReason ?? null) : null,
    wonReason: next === 'won' ? (input.wonReason ?? null) : null,
    closeNote: input.closeNote ?? null,
  });
  return next === 'won' ? 'deal.won' : 'deal.lost';
}

export async function updateDeal(principal: Principal, id: string, input: DealUpdate): Promise<DealDTO> {
  const deal = await Deal.findOne(and({ _id: id }, await dealScope(principal)));
  if (!deal) throw ApiError.notFound('Deal');
  const before = deal.toObject();
  const customValues = await checkCustomFieldValues(
    principal.orgId,
    'deals',
    input.customFields,
    'update',
    deal.get('customFields'),
  );
  if (input.ownerId !== undefined) await assertAssignable(input.ownerId);
  const links = await resolveLinks(principal, input, before);

  // Pipeline and stage. A new pipeline without a stage starts at its first stage.
  const pipelineChanged = input.pipelineId !== undefined && input.pipelineId !== String(deal.pipelineId);
  const pipeline = await resolvePipeline(pipelineChanged ? input.pipelineId : String(deal.pipelineId));
  const stageKey = input.stage ?? (pipelineChanged ? pipeline.stages[0]?.key : deal.stage);
  if (!stageKey) throw ApiError.conflict(`${pipeline.name} has no stages`);
  const stage = pipelineChanged || input.stage !== undefined ? assertStage(pipeline, stageKey) : null;
  const stageChanged = pipelineChanged || (stage !== null && stage.key !== deal.stage);

  const statusEntry = await applyStatus(principal, deal, pipeline, input);

  const patch: Record<string, unknown> = {};
  for (const key of ['title', 'value', 'expectedCloseDate', 'description', 'tags', 'ownerId'] as const) {
    if (input[key] !== undefined) patch[key] = input[key];
  }
  Object.assign(patch, links);
  deal.set(patch);
  if (stageChanged && stage) {
    deal.set({ pipelineId: pipeline._id, stage: stage.key, stageEnteredAt: new Date() });
    if (deal.status === 'open') deal.rank = await topRank(pipeline._id, stage.key);
  }
  // Probability: a number pins it, null hands it back to the stage. Closed deals stay 100/0.
  if (deal.status === 'open') {
    const current = stageOf(pipeline, deal.stage);
    if (input.probability !== undefined && statusEntry !== 'deal.reopened') {
      deal.customProbability = input.probability !== null;
      deal.probability = input.probability ?? current?.probability ?? deal.probability;
    } else if (stageChanged && !deal.customProbability && current) {
      deal.probability = current.probability;
    }
  }

  const changes: Changes = {};
  const tracked = [
    'title',
    'value',
    'expectedCloseDate',
    'description',
    'tags',
    'ownerId',
    'probability',
    'companyId',
    'contactId',
    'leadId',
  ] as const;
  for (const key of tracked) {
    const from = normalise(before[key]);
    const to = normalise(deal.get(key));
    if (JSON.stringify(from) !== JSON.stringify(to)) changes[key] = { from, to };
  }
  const custom = customFieldUpdate(deal.get('customFields'), customValues);
  Object.assign(changes, custom.changes);
  const reasonChanged =
    statusEntry === null &&
    (before.lostReason !== deal.lostReason ||
      before.wonReason !== deal.wonReason ||
      before.closeNote !== deal.closeNote);
  if (!Object.keys(changes).length && !stageChanged && !statusEntry && !reasonChanged) {
    return getScoped(principal, id);
  }

  deal.set({ updatedBy: principal.userId, lastActivityAt: new Date() });
  await deal.save();
  if (custom.update) await Deal.updateOne({ _id: deal._id }, custom.update);

  const base = {
    entityType: 'deal' as const,
    entityId: deal._id,
    entityLabel: deal.title,
    actorId: principal.userId,
  };
  const entries: ActivityInput[] = [];
  if (stageChanged) {
    const stageChange: Changes = { stage: { from: before.stage, to: deal.stage } };
    if (pipelineChanged) stageChange.pipeline = { from: String(before.pipelineId), to: String(pipeline._id) };
    entries.push({ ...base, type: 'deal.stage_changed', changes: stageChange });
  }
  if (statusEntry) {
    entries.push({
      ...base,
      type: statusEntry,
      detail:
        statusEntry === 'deal.lost' ? deal.lostReason : statusEntry === 'deal.won' ? deal.wonReason : null,
    });
  } else if (reasonChanged) {
    changes.reason = {
      from: before.lostReason ?? before.wonReason ?? null,
      to: deal.lostReason ?? deal.wonReason ?? null,
    };
  }
  const { ownerId, companyId, contactId, leadId, ...rest } = changes;
  if (ownerId) entries.push({ ...base, type: 'deal.assigned', changes: { ownerId } });
  const linkChanges: Changes = {};
  for (const [field, change] of [
    ['companyId', companyId],
    ['contactId', contactId],
    ['leadId', leadId],
  ] as const) {
    if (!change) continue;
    linkChanges[LINK_CHANGE_KEY[field]] = {
      from: await linkLabel(field, change.from),
      to: await linkLabel(field, change.to),
    };
  }
  // Probability follows the stage on its own; only a hand-set one is worth a timeline entry.
  if (rest.probability && (stageChanged || statusEntry) && !deal.customProbability) delete rest.probability;
  const updated = { ...rest, ...linkChanges };
  if (Object.keys(updated).length) entries.push({ ...base, type: 'deal.updated', changes: updated });
  await recordActivity(...entries);

  return getScoped(principal, id);
}

/** Evenly re-spaces a column when repeated midpoint inserts have used up the precision. */
async function rebalanceColumn(pipelineId: Types.ObjectId, stage: string) {
  const deals = await Deal.find({ pipelineId, stage, status: 'open' })
    .sort({ rank: 1, _id: 1 })
    .select('_id')
    .lean();
  await Promise.all(
    deals.map((d, i) =>
      Deal.updateOne({ _id: d._id }, { $set: { rank: (i + 1) * RANK_GAP } }, { timestamps: false }),
    ),
  );
}

export async function moveDeal(principal: Principal, id: string, input: DealMove): Promise<DealDTO> {
  const scope = await dealScope(principal);
  const deal = await Deal.findOne(and({ _id: id }, scope));
  if (!deal) throw ApiError.notFound('Deal');
  if (deal.status !== 'open') throw ApiError.conflict('Reopen this deal to move it on the board.');
  const pipeline = await resolvePipeline(String(deal.pipelineId));
  const stage = assertStage(pipeline, input.stage);

  const neighbour = (neighbourId: string | null | undefined) =>
    neighbourId && neighbourId !== id
      ? Deal.findOne(
          and({ _id: neighbourId, pipelineId: deal.pipelineId, stage: stage.key, status: 'open' }, scope),
        )
          .select('rank')
          .lean()
      : Promise.resolve(null);

  let [above, below] = await Promise.all([neighbour(input.afterId), neighbour(input.beforeId)]);
  if (above && below && Math.abs(below.rank - above.rank) < MIN_RANK_GAP) {
    await rebalanceColumn(deal.pipelineId, stage.key);
    [above, below] = await Promise.all([neighbour(input.afterId), neighbour(input.beforeId)]);
  }
  const rank =
    above && below
      ? (above.rank + below.rank) / 2
      : above
        ? above.rank + RANK_GAP
        : below
          ? below.rank - RANK_GAP
          : await topRank(deal.pipelineId, stage.key);

  const previousStage = deal.stage;
  const now = new Date();
  deal.set({ rank, updatedBy: principal.userId });
  if (previousStage !== stage.key) {
    deal.set({ stage: stage.key, stageEnteredAt: now, lastActivityAt: now });
    if (!deal.customProbability) deal.probability = stage.probability;
  }
  await deal.save();

  if (previousStage !== stage.key) {
    await recordActivity({
      type: 'deal.stage_changed',
      entityType: 'deal',
      entityId: deal._id,
      entityLabel: deal.title,
      actorId: principal.userId,
      changes: { stage: { from: previousStage, to: stage.key } },
    });
  }
  return getScoped(principal, id);
}

export async function deleteDeal(principal: Principal, id: string): Promise<void> {
  const deal = await Deal.findOneAndDelete(and({ _id: id }, await dealScope(principal))).lean();
  if (!deal) throw ApiError.notFound('Deal');
  await deleteAttachedWork('deal', [deal._id]);
  await recordActivity({
    type: 'deal.deleted',
    entityType: 'deal',
    entityId: deal._id,
    entityLabel: deal.title,
    actorId: principal.userId,
  });
}

export async function bulkDeals(principal: Principal, input: DealBulk): Promise<BulkResult> {
  const filter = and({ _id: { $in: input.ids.map(oid) } }, await dealScope(principal));
  const targets = await Deal.find(filter)
    .select('title status stage pipelineId ownerId customProbability')
    .lean();
  if (!targets.length) return { matched: 0, modified: 0 };
  const targetFilter: Filter = { _id: { $in: targets.map((t) => t._id) } };
  const stamp = { updatedBy: oid(principal.userId), lastActivityAt: new Date() };
  const activity = (
    deal: (typeof targets)[number],
    type: ActivityInput['type'],
    changes?: ActivityInput['changes'],
  ): ActivityInput => ({
    type,
    entityType: 'deal',
    entityId: deal._id,
    entityLabel: deal.title,
    actorId: principal.userId,
    changes: changes ?? null,
  });

  switch (input.action) {
    case 'delete': {
      const result = await Deal.deleteMany(targetFilter);
      await deleteAttachedWork(
        'deal',
        targets.map((t) => t._id),
      );
      await recordActivity(...targets.map((t) => activity(t, 'deal.deleted')));
      return { matched: targets.length, modified: result.deletedCount };
    }
    case 'assign': {
      await assertAssignable(input.ownerId);
      const result = await Deal.updateMany(targetFilter, { $set: { ownerId: input.ownerId, ...stamp } });
      await recordActivity(
        ...targets
          .filter((t) => String(t.ownerId) !== String(input.ownerId))
          .map((t) =>
            activity(t, 'deal.assigned', { ownerId: { from: normalise(t.ownerId), to: input.ownerId } }),
          ),
      );
      return { matched: result.matchedCount, modified: result.modifiedCount };
    }
    case 'stage': {
      const pipeline = await resolvePipeline(input.pipelineId);
      const stage = assertStage(pipeline, input.stage);
      const open = targets.filter(
        (t) =>
          t.status === 'open' && (String(t.pipelineId) !== String(pipeline._id) || t.stage !== stage.key),
      );
      if (!open.length) return { matched: targets.length, modified: 0 };
      const rank = await topRank(pipeline._id, stage.key);
      const move = { pipelineId: pipeline._id, stage: stage.key, stageEnteredAt: stamp.lastActivityAt, rank };
      const ids = (custom: boolean) =>
        open.filter((t) => Boolean(t.customProbability) === custom).map((t) => t._id);
      const [follow, pinned] = await Promise.all([
        Deal.updateMany(
          { _id: { $in: ids(false) } },
          { $set: { ...move, probability: stage.probability, ...stamp } },
        ),
        Deal.updateMany({ _id: { $in: ids(true) } }, { $set: { ...move, ...stamp } }),
      ]);
      await recordActivity(
        ...open.map((t) => {
          const changes: Changes = { stage: { from: t.stage, to: stage.key } };
          if (String(t.pipelineId) !== String(pipeline._id)) {
            changes.pipeline = { from: String(t.pipelineId), to: String(pipeline._id) };
          }
          return activity(t, 'deal.stage_changed', changes);
        }),
      );
      return { matched: targets.length, modified: follow.modifiedCount + pinned.modifiedCount };
    }
    case 'addTags': {
      // $literal: inside a pipeline a user tag like "$title" would otherwise be read as a field path.
      const result = await Deal.updateMany(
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
      const result = await Deal.updateMany(targetFilter, {
        $pull: { tags: { $in: input.tags } },
        $set: stamp,
      });
      return { matched: result.matchedCount, modified: result.modifiedCount };
    }
  }
}
