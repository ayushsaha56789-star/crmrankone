import type { Permission, RelatedRef, RelatedType } from '@rankone/shared';
import { Types } from 'mongoose';
import { ApiError } from '../../lib/errors.js';
import type { Principal } from '../auth/principal.js';
import { Company } from '../companies/company.model.js';
import { Lead } from '../leads/lead.model.js';
import { fullName } from '../users/user.mapper.js';
import { User } from '../users/user.model.js';
import { and, companyScope, leadScope } from './scope.js';

/**
 * Helpers for the records that tasks and notes hang off (a lead or a company).
 * Access to the child always follows access to the parent.
 */

export interface RelatedInput {
  type: RelatedType;
  id: string;
}

const PERMISSION: Record<RelatedType, { view: Permission; edit: Permission }> = {
  lead: { view: 'leads:view', edit: 'leads:update' },
  company: { view: 'companies:view', edit: 'companies:manage' },
};

export const RELATED_NOUN: Record<RelatedType, string> = { lead: 'Lead', company: 'Company' };

export function canEditRelatedType(principal: Principal, type: RelatedType): boolean {
  return principal.permissions.has(PERMISSION[type].edit);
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
  if (!principal.permissions.has(PERMISSION[ref.type].view)) return null;
  if (ref.type === 'lead') {
    const lead = await Lead.findOne(and({ _id: ref.id }, await leadScope(principal)))
      .select('firstName lastName')
      .lean();
    return lead ? { type: 'lead', id: String(lead._id), label: fullName(lead) } : null;
  }
  const company = await Company.findOne(and({ _id: ref.id }, await companyScope(principal)))
    .select('name')
    .lean();
  return company ? { type: 'company', id: String(company._id), label: company.name } : null;
}

/** Like findVisibleRelated, but throws 404 when the record isn't visible. */
export async function requireVisibleRelated(principal: Principal, ref: RelatedInput): Promise<RelatedRef> {
  const related = await findVisibleRelated(principal, ref);
  if (!related) throw ApiError.notFound(RELATED_NOUN[ref.type]);
  return related;
}

const refKey = (type: string, id: unknown) => `${type}:${String(id)}`;

/**
 * Display labels for many related records in two queries. No scope filter:
 * the task or note being shown was already authorised, and its parent's name
 * is part of it.
 */
export async function relatedLabels(refs: RelatedInput[]): Promise<Map<string, string>> {
  const ids = (type: RelatedType) => [...new Set(refs.filter((r) => r.type === type).map((r) => r.id))];
  const leadIds = ids('lead');
  const companyIds = ids('company');
  const [leads, companies] = await Promise.all([
    leadIds.length
      ? Lead.find({ _id: { $in: leadIds } })
          .select('firstName lastName')
          .lean()
      : [],
    companyIds.length
      ? Company.find({ _id: { $in: companyIds } })
          .select('name')
          .lean()
      : [],
  ]);
  const labels = new Map<string, string>();
  for (const lead of leads) labels.set(refKey('lead', lead._id), fullName(lead));
  for (const company of companies) labels.set(refKey('company', company._id), company.name);
  return labels;
}

export function labelFor(labels: Map<string, string>, type: RelatedType, id: unknown): string {
  return labels.get(refKey(type, id)) ?? 'Deleted record';
}

/** Bumps "last activity" on the parent record. Best effort. */
export async function touchRelated(ref: RelatedInput, at = new Date()): Promise<void> {
  if (ref.type === 'lead') await Lead.updateOne({ _id: ref.id }, { $set: { lastActivityAt: at } });
  else await Company.updateOne({ _id: ref.id }, { $set: { lastActivityAt: at } });
}

/** Owners and assignees must be active members of the workspace. */
export async function assertActiveMember(userId: string | null | undefined, field: string): Promise<void> {
  if (!userId) return;
  if (!(await User.exists({ _id: userId, status: 'active' }))) {
    throw ApiError.validation({ [field]: ['Choose an active member of this workspace'] });
  }
}
