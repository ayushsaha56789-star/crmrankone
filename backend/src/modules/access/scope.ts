import { Types, type QueryFilter } from 'mongoose';
import type { Principal } from '../auth/principal.js';
import { teamScopeUserIds } from '../teams/teams.service.js';

/**
 * Data scope (own / team / org) turned into query filters. Every read and
 * write of a scoped record is combined with one of these, so a record outside
 * the caller's scope behaves exactly like one that doesn't exist (404).
 */

/** User ids whose records the caller may see, or null for the whole organization. */
export async function scopeUserIds(principal: Principal): Promise<Types.ObjectId[] | null> {
  if (principal.dataScope === 'org') return null;
  if (principal.dataScope === 'team') return teamScopeUserIds(principal);
  return [new Types.ObjectId(principal.userId)];
}

/** Records where any of `fields` points at someone in the caller's scope. */
export async function ownershipScope<T>(
  principal: Principal,
  fields: readonly string[],
): Promise<QueryFilter<T>> {
  const ids = await scopeUserIds(principal);
  if (!ids) return {};
  return { $or: fields.map((field) => ({ [field]: { $in: ids } })) } as QueryFilter<T>;
}

export const leadScope = <T>(principal: Principal) => ownershipScope<T>(principal, ['ownerId', 'createdBy']);
export const companyScope = <T>(principal: Principal) =>
  ownershipScope<T>(principal, ['ownerId', 'createdBy']);
export const contactScope = <T>(principal: Principal) =>
  ownershipScope<T>(principal, ['ownerId', 'createdBy']);
export const dealScope = <T>(principal: Principal) => ownershipScope<T>(principal, ['ownerId', 'createdBy']);
export const taskScope = <T>(principal: Principal) =>
  ownershipScope<T>(principal, ['assigneeId', 'createdBy']);

/** AND-combines filters, dropping empty ones. */
export function and<T>(...filters: QueryFilter<T>[]): QueryFilter<T> {
  const parts = filters.filter((f) => Object.keys(f).length > 0);
  if (parts.length === 0) return {};
  if (parts.length === 1) return parts[0]!;
  return { $and: parts } as QueryFilter<T>;
}
