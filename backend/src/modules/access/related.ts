import type { Permission, RelatedRef, RelatedType } from '@rankone/shared';
import { Types, type QueryFilter } from 'mongoose';
import { ApiError } from '../../lib/errors.js';
import type { Principal } from '../auth/principal.js';
import { Company, type CompanyDoc } from '../companies/company.model.js';
import { Contact, type ContactDoc } from '../contacts/contact.model.js';
import { Deal, type DealDoc } from '../deals/deal.model.js';
import { Lead, type LeadDoc } from '../leads/lead.model.js';
import { fullName } from '../users/user.mapper.js';
import { User } from '../users/user.model.js';
import { and, companyScope, contactScope, dealScope, leadScope } from './scope.js';

/**
 * Helpers for the records that tasks, notes and files hang off (a lead, a
 * company, a contact or a deal). Access to the child always follows access to the parent.
 */

export interface RelatedInput {
  type: RelatedType;
  id: string;
}

const PERMISSION: Record<RelatedType, { view: Permission; edit: Permission }> = {
  lead: { view: 'leads:view', edit: 'leads:update' },
  company: { view: 'companies:view', edit: 'companies:manage' },
  contact: { view: 'contacts:view', edit: 'contacts:manage' },
  deal: { view: 'deals:view', edit: 'deals:manage' },
};

export const RELATED_NOUN: Record<RelatedType, string> = {
  lead: 'Lead',
  company: 'Company',
  contact: 'Contact',
  deal: 'Deal',
};

export function canEditRelatedType(principal: Principal, type: RelatedType): boolean {
  return principal.permissions.has(PERMISSION[type].edit);
}

export function canViewRelatedType(principal: Principal, type: RelatedType): boolean {
  return principal.permissions.has(PERMISSION[type].view);
}

type LabelledDoc = {
  _id: Types.ObjectId;
  firstName?: string;
  lastName?: string | null;
  name?: string;
  title?: string;
};

/** Finds records of one type by id with their label, optionally inside the caller's scope. */
async function findLabelled(
  type: RelatedType,
  ids: string[],
  principal?: Principal,
): Promise<{ id: string; label: string }[]> {
  if (!ids.length) return [];
  const byId = { _id: { $in: ids.map((id) => new Types.ObjectId(id)) } };
  let docs: LabelledDoc[];
  if (type === 'lead') {
    const filter: QueryFilter<LeadDoc> = principal
      ? and<LeadDoc>(byId, await leadScope<LeadDoc>(principal))
      : byId;
    docs = await Lead.find(filter).select('firstName lastName').lean<LabelledDoc[]>();
  } else if (type === 'contact') {
    const filter: QueryFilter<ContactDoc> = principal
      ? and<ContactDoc>(byId, await contactScope<ContactDoc>(principal))
      : byId;
    docs = await Contact.find(filter).select('firstName lastName').lean<LabelledDoc[]>();
  } else if (type === 'deal') {
    const filter: QueryFilter<DealDoc> = principal
      ? and<DealDoc>(byId, await dealScope<DealDoc>(principal))
      : byId;
    docs = await Deal.find(filter).select('title').lean<LabelledDoc[]>();
  } else {
    const filter: QueryFilter<CompanyDoc> = principal
      ? and<CompanyDoc>(byId, await companyScope<CompanyDoc>(principal))
      : byId;
    docs = await Company.find(filter).select('name').lean<LabelledDoc[]>();
  }
  return docs.map((d) => ({
    id: String(d._id),
    label:
      type === 'company'
        ? (d.name ?? '')
        : type === 'deal'
          ? (d.title ?? '')
          : fullName({ firstName: d.firstName ?? '', lastName: d.lastName ?? null }),
  }));
}

/**
 * Loads the record if the caller may view it: the right permission AND inside
 * their data scope. Returns null otherwise, so callers can answer 404 without
 * revealing whether the record exists.
 */
export async function findVisibleRelated(
  principal: Principal,
  ref: RelatedInput,
): Promise<RelatedRef | null> {
  if (!Types.ObjectId.isValid(ref.id)) return null;
  if (!canViewRelatedType(principal, ref.type)) return null;
  const [found] = await findLabelled(ref.type, [ref.id], principal);
  return found ? { type: ref.type, id: found.id, label: found.label } : null;
}

/** Like findVisibleRelated, but throws 404 when the record isn't visible. */
export async function requireVisibleRelated(principal: Principal, ref: RelatedInput): Promise<RelatedRef> {
  const related = await findVisibleRelated(principal, ref);
  if (!related) throw ApiError.notFound(RELATED_NOUN[ref.type]);
  return related;
}

const refKey = (type: string, id: unknown) => `${type}:${String(id)}`;

function idsByType(refs: RelatedInput[]): Map<RelatedType, string[]> {
  const map = new Map<RelatedType, Set<string>>();
  for (const ref of refs) {
    if (!Types.ObjectId.isValid(ref.id)) continue;
    let set = map.get(ref.type);
    if (!set) map.set(ref.type, (set = new Set()));
    set.add(String(ref.id));
  }
  return new Map([...map].map(([type, set]) => [type, [...set]]));
}

/**
 * Display labels for many related records, one query per type. No scope
 * filter: the task, note or file being shown was already authorised, and its
 * parent's name is part of it.
 */
export async function relatedLabels(refs: RelatedInput[]): Promise<Map<string, string>> {
  const labels = new Map<string, string>();
  await Promise.all(
    [...idsByType(refs)].map(async ([type, ids]) => {
      for (const { id, label } of await findLabelled(type, ids)) labels.set(refKey(type, id), label);
    }),
  );
  return labels;
}

/**
 * Of many parent records, the ones the caller may view (permission + scope),
 * with their labels. Used to filter notes and files in search results.
 */
export async function visibleRelated(
  principal: Principal,
  refs: RelatedInput[],
): Promise<Map<string, RelatedRef>> {
  const visible = new Map<string, RelatedRef>();
  await Promise.all(
    [...idsByType(refs)].map(async ([type, ids]) => {
      if (!canViewRelatedType(principal, type)) return;
      for (const { id, label } of await findLabelled(type, ids, principal)) {
        visible.set(refKey(type, id), { type, id, label });
      }
    }),
  );
  return visible;
}

export function labelFor(labels: Map<string, string>, type: RelatedType, id: unknown): string {
  return labels.get(refKey(type, id)) ?? 'Deleted record';
}

export function relatedKey(type: RelatedType, id: unknown): string {
  return refKey(type, id);
}

/** Bumps "last activity" on the parent record. Best effort. */
export async function touchRelated(ref: RelatedInput, at = new Date()): Promise<void> {
  const update = { $set: { lastActivityAt: at } };
  if (ref.type === 'lead') await Lead.updateOne({ _id: ref.id }, update);
  else if (ref.type === 'contact') await Contact.updateOne({ _id: ref.id }, update);
  else if (ref.type === 'deal') await Deal.updateOne({ _id: ref.id }, update);
  else await Company.updateOne({ _id: ref.id }, update);
}

/** Owners and assignees must be active members of the workspace. */
export async function assertActiveMember(userId: string | null | undefined, field: string): Promise<void> {
  if (!userId) return;
  if (!(await User.exists({ _id: userId, status: 'active' }))) {
    throw ApiError.validation({ [field]: ['Choose an active member of this workspace'] });
  }
}

/** A contact the caller may link a deal to: they must be able to see it. */
export async function linkableContact(
  principal: Principal,
  contactId: string,
  field = 'contactId',
): Promise<{ id: string; companyId: Types.ObjectId | null }> {
  const contact = principal.permissions.has('contacts:view')
    ? await Contact.findOne(and<ContactDoc>({ _id: contactId }, await contactScope<ContactDoc>(principal)))
        .select('companyId')
        .lean()
    : null;
  if (!contact) throw ApiError.validation({ [field]: ['Choose a contact you can see'] });
  return { id: String(contact._id), companyId: contact.companyId ?? null };
}

/** A lead the caller may link a deal to: they must be able to see it. */
export async function linkableLead(
  principal: Principal,
  leadId: string,
  field = 'leadId',
): Promise<{ id: string; companyId: Types.ObjectId | null }> {
  const lead = principal.permissions.has('leads:view')
    ? await Lead.findOne(and<LeadDoc>({ _id: leadId }, await leadScope<LeadDoc>(principal)))
        .select('companyId')
        .lean()
    : null;
  if (!lead) throw ApiError.validation({ [field]: ['Choose a lead you can see'] });
  return { id: String(lead._id), companyId: lead.companyId ?? null };
}

/** A company the caller may link a lead or contact to: they must be able to see it. */
export async function linkableCompany(
  principal: Principal,
  companyId: string,
  field = 'companyId',
): Promise<{ id: string; name: string }> {
  const company = principal.permissions.has('companies:view')
    ? await Company.findOne(and<CompanyDoc>({ _id: companyId }, await companyScope<CompanyDoc>(principal)))
        .select('name')
        .lean()
    : null;
  if (!company) throw ApiError.validation({ [field]: ['Choose a company you can see'] });
  return { id: String(company._id), name: company.name };
}
