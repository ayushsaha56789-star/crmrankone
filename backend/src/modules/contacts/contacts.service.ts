import { Types, type QueryFilter } from 'mongoose';
import type { z } from 'zod';
import type {
  ActivityDTO,
  contactCreateSchema,
  ContactDTO,
  contactListQuerySchema,
  contactUpdateSchema,
  Paginated,
} from '@rankone/shared';
import { ApiError } from '../../lib/errors.js';
import { escapeRegex } from '../../lib/http.js';
import { deleteAttachedWork } from '../access/cascade.js';
import { assertActiveMember, linkableCompany } from '../access/related.js';
import { and as andFilters, contactScope as scopeFor } from '../access/scope.js';
import { listActivity, recordActivity } from '../activity/activity.service.js';
import type { Principal } from '../auth/principal.js';
import {
  checkCustomFieldValues,
  customFieldListFilter,
  customFieldUpdate,
  sortFor,
  storedValues,
} from '../customFields/values.js';
import { Company } from '../companies/company.model.js';
import { fullName } from '../users/user.mapper.js';
import { CONTACT_POPULATE, toContactDTO, type PopulatedContact } from './contact.mapper.js';
import { Contact, type ContactDoc } from './contact.model.js';

type ContactCreate = z.output<typeof contactCreateSchema>;
type ContactUpdate = z.output<typeof contactUpdateSchema>;
type ContactListQuery = z.output<typeof contactListQuerySchema>;
type Filter = QueryFilter<ContactDoc>;

const contactScope = (principal: Principal) => scopeFor<ContactDoc>(principal);
const and = (...filters: Filter[]) => andFilters<ContactDoc>(...filters);

// ── Filters ────────────────────────────────────────────────────────────────

/** Every search word must match at least one field: "ada finance" finds Ada in Finance. */
function searchFilter(q: string | undefined): Filter {
  const terms = (q ?? '').split(/\s+/).filter(Boolean).slice(0, 5);
  if (!terms.length) return {};
  return and(
    ...terms.map((term) => {
      const re = new RegExp(escapeRegex(term), 'i');
      return {
        $or: [
          { firstName: re },
          { lastName: re },
          { email: re },
          { jobTitle: re },
          { department: re },
          { phone: re },
          { mobile: re },
        ],
      };
    }),
  );
}

function idFilter(field: 'ownerId' | 'companyId', values: string[] | undefined, emptyKey: string): Filter {
  if (!values?.length) return {};
  const ids = values.filter((v) => v !== emptyKey).map((v) => new Types.ObjectId(v));
  const list: (Types.ObjectId | null)[] = values.includes(emptyKey) ? [...ids, null] : ids;
  return { [field]: { $in: list } } as Filter;
}

function listFilters(query: Omit<ContactListQuery, 'page' | 'limit'>): Filter {
  return and(
    searchFilter(query.q),
    idFilter('companyId', query.companyId, 'none'),
    idFilter('ownerId', query.ownerId, 'unassigned'),
    query.tag?.length ? { tags: { $in: query.tag.map((t) => t.toLowerCase()) } } : {},
  );
}

/** Scope + list filters: what the list (and the CSV export) shows for this query. */
export async function contactListFilter(
  principal: Principal,
  query: Omit<ContactListQuery, 'page' | 'limit'>,
): Promise<Filter> {
  return and(
    await contactScope(principal),
    listFilters(query),
    (await customFieldListFilter(principal.orgId, 'contacts', query.cf)) as Filter,
  );
}

// ── Helpers ────────────────────────────────────────────────────────────────

function isDuplicateEmail(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: number }).code === 11000;
}

const duplicateEmail = () =>
  ApiError.conflict('A contact with this email already exists', { field: 'email' });

async function getScoped(principal: Principal, id: string): Promise<ContactDTO> {
  const contact = await Contact.findOne(and({ _id: id }, await contactScope(principal)))
    .populate(CONTACT_POPULATE)
    .lean<PopulatedContact>();
  if (!contact) throw ApiError.notFound('Contact');
  return toContactDTO(contact);
}

function normalise(value: unknown): unknown {
  if (value instanceof Types.ObjectId) return String(value);
  if (Array.isArray(value)) return value.map(normalise);
  return value ?? null;
}

async function companyName(id: unknown): Promise<string | null> {
  if (!id) return null;
  const company = await Company.findById(id).select('name').lean();
  return company?.name ?? null;
}

// ── Queries ────────────────────────────────────────────────────────────────

export async function listContacts(
  principal: Principal,
  query: ContactListQuery,
): Promise<Paginated<ContactDTO>> {
  const filter = await contactListFilter(principal, query);
  const [totalResults, contacts] = await Promise.all([
    Contact.countDocuments(filter),
    Contact.find(filter)
      .sort(sortFor(query.sortBy))
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .populate(CONTACT_POPULATE)
      .lean<PopulatedContact[]>(),
  ]);
  return {
    results: contacts.map(toContactDTO),
    page: query.page,
    limit: query.limit,
    totalPages: Math.max(1, Math.ceil(totalResults / query.limit)),
    totalResults,
  };
}

export async function getContact(principal: Principal, id: string): Promise<ContactDTO> {
  return getScoped(principal, id);
}

/** Tags already used on the caller's contacts, for filters and suggestions. */
export async function listContactTags(principal: Principal): Promise<string[]> {
  const tags = (await Contact.distinct('tags', await contactScope(principal))) as string[];
  return tags.sort((a, b) => a.localeCompare(b)).slice(0, 200);
}

export async function contactActivity(principal: Principal, id: string): Promise<ActivityDTO[]> {
  if (!(await Contact.exists(and({ _id: id }, await contactScope(principal))))) {
    throw ApiError.notFound('Contact');
  }
  return listActivity({ entityType: 'contact', entityId: new Types.ObjectId(id) }, 100);
}

// ── Mutations ──────────────────────────────────────────────────────────────

export async function createContact(principal: Principal, input: ContactCreate): Promise<ContactDTO> {
  await assertActiveMember(input.ownerId, 'ownerId');
  if (input.companyId) await linkableCompany(principal, input.companyId);
  const ownerId =
    input.ownerId !== undefined ? input.ownerId : principal.impersonating ? null : principal.userId;
  const customFields = storedValues(
    await checkCustomFieldValues(principal.orgId, 'contacts', input.customFields, 'create'),
  );

  let contact;
  try {
    contact = await Contact.create({
      ...input,
      customFields,
      ownerId,
      createdBy: principal.userId,
      updatedBy: principal.userId,
      lastActivityAt: new Date(),
    });
  } catch (err) {
    if (isDuplicateEmail(err)) throw duplicateEmail();
    throw err;
  }
  await recordActivity({
    type: 'contact.created',
    entityType: 'contact',
    entityId: contact._id,
    entityLabel: fullName(contact),
    actorId: principal.userId,
  });
  return getScoped(principal, contact.id);
}

export async function updateContact(
  principal: Principal,
  id: string,
  input: ContactUpdate,
): Promise<ContactDTO> {
  const contact = await Contact.findOne(and({ _id: id }, await contactScope(principal)));
  if (!contact) throw ApiError.notFound('Contact');
  if (input.ownerId !== undefined) await assertActiveMember(input.ownerId, 'ownerId');
  // Re-sending the current link is fine even if that company has left the caller's scope.
  if (input.companyId && input.companyId !== String(contact.companyId ?? '')) {
    await linkableCompany(principal, input.companyId);
  }
  const { customFields: customInput, ...fields } = input;
  const customValues = await checkCustomFieldValues(
    principal.orgId,
    'contacts',
    customInput,
    'update',
    contact.get('customFields'),
  );

  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const [key, value] of Object.entries(fields)) {
    const before = normalise(contact.get(key));
    const after = normalise(value);
    if (JSON.stringify(before) !== JSON.stringify(after)) changes[key] = { from: before, to: after };
  }
  const custom = customFieldUpdate(contact.get('customFields'), customValues);
  Object.assign(changes, custom.changes);
  if (!Object.keys(changes).length) return getScoped(principal, id);

  // Timelines show the company by name; raw ids mean nothing to people.
  if (changes.companyId) {
    const [from, to] = await Promise.all([
      companyName(changes.companyId.from),
      companyName(changes.companyId.to),
    ]);
    delete changes.companyId;
    changes.company = { from, to };
  }

  contact.set(fields);
  contact.set({ updatedBy: principal.userId, lastActivityAt: new Date() });
  try {
    await contact.save();
  } catch (err) {
    if (isDuplicateEmail(err)) throw duplicateEmail();
    throw err;
  }
  // Custom fields go in their own key-by-key update (see customFieldUpdate).
  if (custom.update) await Contact.updateOne({ _id: contact._id }, custom.update);

  await recordActivity({
    type: 'contact.updated',
    entityType: 'contact',
    entityId: contact._id,
    entityLabel: fullName(contact),
    actorId: principal.userId,
    changes,
  });
  return getScoped(principal, id);
}

export async function deleteContact(principal: Principal, id: string): Promise<void> {
  const contact = await Contact.findOneAndDelete(and({ _id: id }, await contactScope(principal))).lean();
  if (!contact) throw ApiError.notFound('Contact');
  await deleteAttachedWork('contact', [contact._id]);
  await recordActivity({
    type: 'contact.deleted',
    entityType: 'contact',
    entityId: contact._id,
    entityLabel: fullName(contact),
    actorId: principal.userId,
  });
}
