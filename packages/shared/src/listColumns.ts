import { cfKeyOf, cfToken, type CustomFieldDTO } from './customFields.js';
import type { DataResource } from './data.js';

/**
 * Columns of the leads, companies, contacts and deals tables. Each person can pick
 * and order their own (a list layout); custom fields are columns `cf.<key>`.
 */

export interface ListColumnDef {
  key: string;
  label: string;
  /** The sortBy field this column sorts by, if any. */
  sort?: string;
  /** Shown to people who haven't picked their own columns. */
  defaultVisible: boolean;
  /** Always shown, always first (the record's name). */
  locked?: boolean;
}

export const LIST_COLUMNS: Record<DataResource, readonly ListColumnDef[]> = {
  leads: [
    { key: 'name', label: 'Name', sort: 'firstName', defaultVisible: true, locked: true },
    { key: 'company', label: 'Company', sort: 'companyName', defaultVisible: true },
    { key: 'status', label: 'Status', sort: 'status', defaultVisible: true },
    { key: 'owner', label: 'Owner', defaultVisible: true },
    { key: 'value', label: 'Value', sort: 'value', defaultVisible: true },
    { key: 'source', label: 'Source', defaultVisible: true },
    { key: 'created', label: 'Created', sort: 'createdAt', defaultVisible: true },
    { key: 'email', label: 'Email', defaultVisible: false },
    { key: 'phone', label: 'Phone', defaultVisible: false },
    { key: 'title', label: 'Job title', defaultVisible: false },
    { key: 'tags', label: 'Tags', defaultVisible: false },
    { key: 'score', label: 'Score', sort: 'score', defaultVisible: false },
    { key: 'location', label: 'Location', defaultVisible: false },
    { key: 'website', label: 'Website', defaultVisible: false },
    { key: 'activity', label: 'Last activity', sort: 'lastActivityAt', defaultVisible: false },
    { key: 'updated', label: 'Updated', sort: 'updatedAt', defaultVisible: false },
  ],
  companies: [
    { key: 'name', label: 'Company', sort: 'name', defaultVisible: true, locked: true },
    { key: 'industry', label: 'Industry', sort: 'industry', defaultVisible: true },
    { key: 'size', label: 'Size', defaultVisible: true },
    { key: 'people', label: 'People', defaultVisible: true },
    { key: 'owner', label: 'Owner', defaultVisible: true },
    { key: 'revenue', label: 'Revenue', sort: 'annualRevenue', defaultVisible: true },
    { key: 'activity', label: 'Last activity', sort: 'lastActivityAt', defaultVisible: true },
    { key: 'domain', label: 'Domain', defaultVisible: false },
    { key: 'phone', label: 'Phone', defaultVisible: false },
    { key: 'location', label: 'Location', defaultVisible: false },
    { key: 'tags', label: 'Tags', defaultVisible: false },
    { key: 'created', label: 'Created', sort: 'createdAt', defaultVisible: false },
    { key: 'updated', label: 'Updated', sort: 'updatedAt', defaultVisible: false },
  ],
  contacts: [
    { key: 'name', label: 'Contact', sort: 'firstName', defaultVisible: true, locked: true },
    { key: 'title', label: 'Job title', sort: 'jobTitle', defaultVisible: true },
    { key: 'company', label: 'Company', defaultVisible: true },
    { key: 'phone', label: 'Phone', defaultVisible: true },
    { key: 'owner', label: 'Owner', defaultVisible: true },
    { key: 'tags', label: 'Tags', defaultVisible: true },
    { key: 'activity', label: 'Last activity', sort: 'lastActivityAt', defaultVisible: true },
    { key: 'email', label: 'Email', sort: 'email', defaultVisible: false },
    { key: 'mobile', label: 'Mobile', defaultVisible: false },
    { key: 'department', label: 'Department', defaultVisible: false },
    { key: 'location', label: 'Location', defaultVisible: false },
    { key: 'created', label: 'Created', sort: 'createdAt', defaultVisible: false },
    { key: 'updated', label: 'Updated', sort: 'updatedAt', defaultVisible: false },
  ],
  deals: [
    { key: 'name', label: 'Deal', sort: 'title', defaultVisible: true, locked: true },
    { key: 'value', label: 'Value', sort: 'value', defaultVisible: true },
    { key: 'stage', label: 'Stage', defaultVisible: true },
    { key: 'status', label: 'Status', defaultVisible: true },
    { key: 'closeDate', label: 'Expected close', sort: 'expectedCloseDate', defaultVisible: true },
    { key: 'owner', label: 'Owner', defaultVisible: true },
    { key: 'company', label: 'Company', defaultVisible: true },
    { key: 'probability', label: 'Probability', sort: 'probability', defaultVisible: false },
    { key: 'weighted', label: 'Weighted value', defaultVisible: false },
    { key: 'contact', label: 'Contact', defaultVisible: false },
    { key: 'lead', label: 'Lead', defaultVisible: false },
    { key: 'pipeline', label: 'Pipeline', defaultVisible: false },
    { key: 'inStage', label: 'In stage', sort: 'stageEnteredAt', defaultVisible: false },
    { key: 'closedAt', label: 'Closed', sort: 'closedAt', defaultVisible: false },
    { key: 'reason', label: 'Won / lost reason', defaultVisible: false },
    { key: 'tags', label: 'Tags', defaultVisible: false },
    { key: 'activity', label: 'Last activity', sort: 'lastActivityAt', defaultVisible: false },
    { key: 'created', label: 'Created', sort: 'createdAt', defaultVisible: false },
    { key: 'updated', label: 'Updated', sort: 'updatedAt', defaultVisible: false },
  ],
};

/** Columns one layout can hold (built-in plus custom). */
export const LIST_LAYOUT_MAX_COLUMNS = 60;

/** One person's columns for one list. `columns` is null until they customise it. */
export interface ListLayoutDTO {
  resource: DataResource;
  columns: string[] | null;
  updatedAt: string | null;
}

export function isBuiltInColumn(resource: DataResource, key: string): boolean {
  return LIST_COLUMNS[resource].some((c) => c.key === key);
}

/** Built-in defaults, then custom fields marked "show in list", in field order. */
export function defaultListColumns(
  resource: DataResource,
  fields: readonly Pick<CustomFieldDTO, 'key' | 'showInList' | 'order' | 'resource'>[],
): string[] {
  return [
    ...LIST_COLUMNS[resource].filter((c) => c.defaultVisible).map((c) => c.key),
    ...fields
      .filter((f) => f.resource === resource && f.showInList)
      .sort((a, b) => a.order - b.order)
      .map((f) => cfToken(f.key)),
  ];
}

/**
 * The columns to render: the saved layout without columns that no longer
 * exist (deleted custom fields), locked columns first. Defaults when there's no layout.
 */
export function resolveListColumns(
  resource: DataResource,
  saved: readonly string[] | null | undefined,
  fields: readonly Pick<CustomFieldDTO, 'key' | 'showInList' | 'order' | 'resource'>[],
): string[] {
  const own = fields.filter((f) => f.resource === resource);
  if (!saved) return defaultListColumns(resource, own);
  const customKeys = new Set(own.map((f) => f.key));
  const locked = LIST_COLUMNS[resource].filter((c) => c.locked).map((c) => c.key);
  const seen = new Set<string>(locked);
  const rest: string[] = [];
  for (const key of saved) {
    if (seen.has(key)) continue;
    const cf = cfKeyOf(key);
    if (cf ? customKeys.has(cf) : isBuiltInColumn(resource, key)) {
      seen.add(key);
      rest.push(key);
    }
  }
  return [...locked, ...rest];
}
