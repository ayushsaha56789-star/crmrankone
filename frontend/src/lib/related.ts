import type { Permission, RelatedType } from '@rankone/shared';
import { Building2, ContactRound, Handshake, UserRound, type LucideIcon } from 'lucide-react';

/**
 * One place for what differs between the records that tasks, notes and files
 * hang off (leads, companies, contacts, deals). Every map is exhaustive, so adding a
 * related type is a type error until each UI handles it.
 */

export const RELATED_ICONS: Record<RelatedType, LucideIcon> = {
  lead: UserRound,
  company: Building2,
  contact: ContactRound,
  deal: Handshake,
};

/** Seeing the record (and what's attached to it). */
export const RELATED_VIEW_PERMISSION: Record<RelatedType, Permission> = {
  lead: 'leads:view',
  company: 'companies:view',
  contact: 'contacts:view',
  deal: 'deals:view',
};

/** Adding notes, files and tasks to the record. Mirrors the API's rules. */
export const RELATED_EDIT_PERMISSION: Record<RelatedType, Permission> = {
  lead: 'leads:update',
  company: 'companies:manage',
  contact: 'contacts:manage',
  deal: 'deals:manage',
};

/** Query-key root of each record type's lists, details and timelines. */
export const RELATED_QUERY_ROOT: Record<RelatedType, string> = {
  lead: 'leads',
  company: 'companies',
  contact: 'contacts',
  deal: 'deals',
};

const BASE_PATH: Record<RelatedType, string> = {
  lead: '/leads',
  company: '/companies',
  contact: '/contacts',
  deal: '/deals',
};

/** Detail page of a record, optionally on a tab (`?tab=files`). */
export function relatedPath(type: RelatedType, id: string, tab?: string): string {
  const path = `${BASE_PATH[type]}/${id}`;
  return tab && tab !== 'overview' ? `${path}?tab=${encodeURIComponent(tab)}` : path;
}

/** "this lead" / "this company" / "this contact". */
export const THIS_RECORD: Record<RelatedType, string> = {
  lead: 'this lead',
  company: 'this company',
  contact: 'this contact',
  deal: 'this deal',
};
