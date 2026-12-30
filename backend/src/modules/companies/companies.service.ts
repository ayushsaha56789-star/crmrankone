import { Types, type QueryFilter } from 'mongoose';
import type { z } from 'zod';
import type {
  ActivityDTO,
  CompanyDTO,
  companyCreateSchema,
  companyListQuerySchema,
  companyUpdateSchema,
  Paginated,
} from '@rankone/shared';
import { ApiError } from '../../lib/errors.js';
import { escapeRegex } from '../../lib/http.js';
import { deleteAttachedWork } from '../access/cascade.js';
import { assertActiveMember } from '../access/related.js';
import { and as andFilters, companyScope as scopeFor, contactScope, leadScope } from '../access/scope.js';
import { listActivity, recordActivity } from '../activity/activity.service.js';
import type { Principal } from '../auth/principal.js';
import {
  checkCustomFieldValues,
  customFieldListFilter,
  customFieldUpdate,
  sortFor,
  storedValues,
} from '../customFields/values.js';
import { Contact, type ContactDoc } from '../contacts/contact.model.js';
import { Lead, type LeadDoc } from '../leads/lead.model.js';
import { toCompanyDTO, type PopulatedCompany } from './company.mapper.js';
import { Company, type CompanyDoc } from './company.model.js';

type CompanyCreate = z.output<typeof companyCreateSchema>;
type CompanyUpdate = z.output<typeof companyUpdateSchema>;
type CompanyListQuery = z.output<typeof companyListQuerySchema>;
type Filter = QueryFilter<CompanyDoc>;

const USER_REF = 'firstName lastName email';
const POPULATE = [
  { path: 'ownerId', select: USER_REF },
  { path: 'createdBy', select: USER_REF },
];

const companyScope = (principal: Principal) => scopeFor<CompanyDoc>(principal);
const and = (...filters: Filter[]) => andFilters<CompanyDoc>(...filters);

// ── Filters ────────────────────────────────────────────────────────────────

function searchFilter(q: string | undefined): Filter {
  const terms = (q ?? '').split(/\s+/).filter(Boolean).slice(0, 5);
  if (!terms.length) return {};
  return and(
    ...terms.map((term) => {
      const re = new RegExp(escapeRegex(term), 'i');
      return { $or: [{ name: re }, { domain: re }, { industry: re }, { city: re }, { country: re }] };
    }),
  );
}

function ownerFilter(ownerIds: string[] | undefined): Filter {
  if (!ownerIds?.length) return {};
  const ids = ownerIds.filter((id) => id !== 'unassigned').map((id) => new Types.ObjectId(id));
  const values: (Types.ObjectId | null)[] = ownerIds.includes('unassigned') ? [...ids, null] : ids;
  return { ownerId: { $in: values } };
}

function listFilters(query: Omit<CompanyListQuery, 'page' | 'limit'>): Filter {
  return and(
    searchFilter(query.q),
    query.industry?.length
      ? { industry: { $in: query.industry.map((i) => new RegExp(`^${escapeRegex(i)}$`, 'i')) } }
      : {},
    query.size?.length ? { size: { $in: query.size } } : {},
    ownerFilter(query.ownerId),
    query.tag?.length ? { tags: { $in: query.tag.map((t) => t.toLowerCase()) } } : {},
  );
}

// ── Helpers ────────────────────────────────────────────────────────────────

/** "https://www.acme.com/about" -> "acme.com". The URL was validated by the schema. */
function domainFromWebsite(website: string | null | undefined): string | null {
  if (!website) return null;
  try {
    return new URL(website).hostname.toLowerCase().replace(/^www\./, '') || null;
  } catch {
    return null;
  }
}

function isDuplicateDomain(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: number }).code === 11000;
}

const duplicateDomain = () =>
  ApiError.conflict('A company with this domain already exists', { field: 'domain' });

type Counts = Map<string, { leads: number; contacts: number }>;

/** Leads and contacts per company, counting only those the caller can see. */
async function peopleCounts(principal: Principal, companyIds: Types.ObjectId[]): Promise<Counts> {
  const counts: Counts = new Map(companyIds.map((id) => [String(id), { leads: 0, contacts: 0 }]));
  if (!companyIds.length) return counts;
  const group = { $group: { _id: '$companyId', n: { $sum: 1 } } };
  const [leads, contacts] = await Promise.all([
    principal.permissions.has('leads:view')
      ? Lead.aggregate<{ _id: Types.ObjectId; n: number }>([
          {
            $match: andFilters<LeadDoc>(
              { companyId: { $in: companyIds } },
              await leadScope<LeadDoc>(principal),
            ),
          },
          group,
        ])
      : [],
    principal.permissions.has('contacts:view')
      ? Contact.aggregate<{ _id: Types.ObjectId; n: number }>([
          {
            $match: andFilters<ContactDoc>(
              { companyId: { $in: companyIds } },
              await contactScope<ContactDoc>(principal),
            ),
          },
          group,
        ])
      : [],
  ]);
  for (const row of leads) counts.get(String(row._id))!.leads = row.n;
  for (const row of contacts) counts.get(String(row._id))!.contacts = row.n;
  return counts;
}

const NO_PEOPLE = { leads: 0, contacts: 0 };

async function getScoped(principal: Principal, id: string): Promise<CompanyDTO> {
  const company = await Company.findOne(and({ _id: id }, await companyScope(principal)))
    .populate(POPULATE)
    .lean<PopulatedCompany>();
  if (!company) throw ApiError.notFound('Company');
  const counts = await peopleCounts(principal, [company._id]);
  return toCompanyDTO(company, counts.get(String(company._id)) ?? NO_PEOPLE);
}

function normalise(value: unknown): unknown {
  if (value instanceof Types.ObjectId) return String(value);
  if (Array.isArray(value)) return value.map(normalise);
  return value ?? null;
}

// ── Queries ────────────────────────────────────────────────────────────────

/** Scope + list filters: what the list (and the CSV export) shows for this query. */
export async function companyListFilter(
  principal: Principal,
  query: Omit<CompanyListQuery, 'page' | 'limit'>,
): Promise<Filter> {
  return and(
    await companyScope(principal),
    listFilters(query),
    (await customFieldListFilter(principal.orgId, 'companies', query.cf)) as Filter,
  );
}

export async function listCompanies(
  principal: Principal,
  query: CompanyListQuery,
): Promise<Paginated<CompanyDTO>> {
  const filter = await companyListFilter(principal, query);
  const [totalResults, companies] = await Promise.all([
    Company.countDocuments(filter),
    Company.find(filter)
      .sort(sortFor(query.sortBy))
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .populate(POPULATE)
      .lean<PopulatedCompany[]>(),
  ]);
  const counts = await peopleCounts(
    principal,
    companies.map((c) => c._id),
  );
  return {
    results: companies.map((c) => toCompanyDTO(c, counts.get(String(c._id)) ?? NO_PEOPLE)),
    page: query.page,
    limit: query.limit,
    totalPages: Math.max(1, Math.ceil(totalResults / query.limit)),
    totalResults,
  };
}

export async function getCompany(principal: Principal, id: string): Promise<CompanyDTO> {
  return getScoped(principal, id);
}

/** Industries already used in the caller's companies, for filter options and suggestions. */
export async function listIndustries(principal: Principal): Promise<string[]> {
  const industries = (await Company.distinct(
    'industry',
    and(await companyScope(principal), { industry: { $type: 'string' } }),
  )) as string[];
  return industries.sort((a, b) => a.localeCompare(b)).slice(0, 200);
}

export async function companyActivity(principal: Principal, id: string): Promise<ActivityDTO[]> {
  if (!(await Company.exists(and({ _id: id }, await companyScope(principal))))) {
    throw ApiError.notFound('Company');
  }
  return listActivity({ entityType: 'company', entityId: new Types.ObjectId(id) }, 100);
}

// ── Mutations ──────────────────────────────────────────────────────────────

export async function createCompany(principal: Principal, input: CompanyCreate): Promise<CompanyDTO> {
  await assertActiveMember(input.ownerId, 'ownerId');
  const ownerId =
    input.ownerId !== undefined ? input.ownerId : principal.impersonating ? null : principal.userId;
  const customFields = storedValues(
    await checkCustomFieldValues(principal.orgId, 'companies', input.customFields, 'create'),
  );

  let company;
  try {
    company = await Company.create({
      ...input,
      customFields,
      domain: input.domain ?? domainFromWebsite(input.website),
      ownerId,
      createdBy: principal.userId,
      updatedBy: principal.userId,
      lastActivityAt: new Date(),
    });
  } catch (err) {
    if (isDuplicateDomain(err)) throw duplicateDomain();
    throw err;
  }
  await recordActivity({
    type: 'company.created',
    entityType: 'company',
    entityId: company._id,
    entityLabel: company.name,
    actorId: principal.userId,
  });
  return getScoped(principal, company.id);
}

export async function updateCompany(
  principal: Principal,
  id: string,
  input: CompanyUpdate,
): Promise<CompanyDTO> {
  const company = await Company.findOne(and({ _id: id }, await companyScope(principal)));
  if (!company) throw ApiError.notFound('Company');
  if (input.ownerId !== undefined) await assertActiveMember(input.ownerId, 'ownerId');
  const { customFields: customInput, ...fields } = input;
  const customValues = await checkCustomFieldValues(
    principal.orgId,
    'companies',
    customInput,
    'update',
    company.get('customFields'),
  );

  const patch: Record<string, unknown> = { ...fields };
  // A new website fills an empty domain, unless the caller set the domain explicitly.
  if (input.domain === undefined && input.website && !company.domain) {
    patch.domain = domainFromWebsite(input.website);
  }

  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const [key, value] of Object.entries(patch)) {
    const before = normalise(company.get(key));
    const after = normalise(value);
    if (JSON.stringify(before) !== JSON.stringify(after)) changes[key] = { from: before, to: after };
  }
  const custom = customFieldUpdate(company.get('customFields'), customValues);
  Object.assign(changes, custom.changes);
  if (!Object.keys(changes).length) return getScoped(principal, id);

  company.set(patch);
  company.set({ updatedBy: principal.userId, lastActivityAt: new Date() });
  try {
    await company.save();
  } catch (err) {
    if (isDuplicateDomain(err)) throw duplicateDomain();
    throw err;
  }
  // Custom fields go in their own key-by-key update (see customFieldUpdate).
  if (custom.update) await Company.updateOne({ _id: company._id }, custom.update);

  // Linked leads mirror the company name (all of them, not just the caller's).
  if (changes.name) {
    await Lead.updateMany({ companyId: company._id }, { $set: { companyName: company.name } });
  }
  await recordActivity({
    type: 'company.updated',
    entityType: 'company',
    entityId: company._id,
    entityLabel: company.name,
    actorId: principal.userId,
    changes,
  });
  return getScoped(principal, id);
}

export async function deleteCompany(principal: Principal, id: string): Promise<void> {
  const company = await Company.findOneAndDelete(and({ _id: id }, await companyScope(principal))).lean();
  if (!company) throw ApiError.notFound('Company');
  // Leads stay (with the company name as text) and contacts stay (without a company);
  // the company's own notes, tasks and files go.
  await Promise.all([
    Lead.updateMany({ companyId: company._id }, { $set: { companyId: null } }),
    Contact.updateMany({ companyId: company._id }, { $set: { companyId: null } }),
  ]);
  await deleteAttachedWork('company', [company._id]);
  await recordActivity({
    type: 'company.deleted',
    entityType: 'company',
    entityId: company._id,
    entityLabel: company.name,
    actorId: principal.userId,
  });
}
