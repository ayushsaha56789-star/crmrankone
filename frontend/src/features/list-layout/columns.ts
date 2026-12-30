import {
  cfKeyOf,
  cfToken,
  CUSTOM_FIELD_TYPE_INFO,
  defaultListColumns,
  LIST_COLUMNS,
  LIST_LAYOUT_MAX_COLUMNS,
  type CustomFieldDTO,
  type DataResource,
} from '@rankone/shared';

/**
 * Pure helpers for per-person list layouts: which columns a list can show,
 * how a column sorts, and the edits the Columns menu makes (show, hide, move).
 * A layout is an ordered list of column keys; custom fields are `cf.<key>`.
 */

/** A column the Columns menu offers. */
export interface ColumnChoice {
  key: string;
  label: string;
  /** A workspace custom field (`cf.<key>`). */
  custom: boolean;
  /** Always shown, always first. */
  locked: boolean;
  field?: CustomFieldDTO;
}

/** A column ready to render: its header, sort and alignment. */
export interface ResolvedColumn {
  key: string;
  label: string;
  /** sortBy field (`createdAt`, `cf.budget`), when the column sorts. */
  sort?: string;
  /** Direction of the first click: text reads best A→Z, numbers and dates biggest/newest first. */
  firstDir: 'asc' | 'desc';
  align: 'left' | 'right';
  locked: boolean;
  field?: CustomFieldDTO;
}

/** Built-in sort fields that hold text (first click sorts A→Z). */
const TEXT_SORTS = new Set(['firstName', 'companyName', 'name', 'industry', 'jobTitle', 'email', 'status']);
/** Built-in columns with numbers, aligned right. */
const NUMERIC_COLUMNS = new Set(['value', 'revenue', 'people', 'score']);

const ownFields = (resource: DataResource, fields: readonly CustomFieldDTO[]) =>
  fields.filter((f) => f.resource === resource).sort((a, b) => a.order - b.order);

/** Every column a list can show: built-ins in their usual order, then custom fields in field order. */
export function columnChoices(resource: DataResource, fields: readonly CustomFieldDTO[]): ColumnChoice[] {
  return [
    ...LIST_COLUMNS[resource].map((c) => ({
      key: c.key,
      label: c.label,
      custom: false,
      locked: Boolean(c.locked),
    })),
    ...ownFields(resource, fields).map((f) => ({
      key: cfToken(f.key),
      label: f.label,
      custom: true,
      locked: false,
      field: f,
    })),
  ];
}

/** How one column key renders, or null when it no longer exists (a deleted field). */
export function resolveColumn(
  resource: DataResource,
  key: string,
  fieldsByKey: ReadonlyMap<string, CustomFieldDTO>,
): ResolvedColumn | null {
  const cf = cfKeyOf(key);
  if (cf) {
    const field = fieldsByKey.get(cf);
    if (!field || field.resource !== resource) return null;
    const info = CUSTOM_FIELD_TYPE_INFO[field.type];
    const numeric = field.type === 'number' || field.type === 'currency';
    return {
      key,
      label: field.label,
      sort: info.sortable ? key : undefined,
      firstDir: info.filter === 'text' ? 'asc' : 'desc',
      align: numeric ? 'right' : 'left',
      locked: false,
      field,
    };
  }
  const def = LIST_COLUMNS[resource].find((c) => c.key === key);
  if (!def) return null;
  return {
    key,
    label: def.label,
    sort: def.sort,
    firstDir: def.sort && TEXT_SORTS.has(def.sort) ? 'asc' : 'desc',
    align: NUMERIC_COLUMNS.has(key) ? 'right' : 'left',
    locked: Boolean(def.locked),
  };
}

const lockedKeys = (resource: DataResource) =>
  LIST_COLUMNS[resource].filter((c) => c.locked).map((c) => c.key);

/** The columns with locked ones first and each key once. */
function normalize(resource: DataResource, columns: readonly string[]): string[] {
  const locked = lockedKeys(resource);
  const rest = columns.filter((k, i) => !locked.includes(k) && columns.indexOf(k) === i);
  return [...locked, ...rest];
}

/** Shows (appended at the end) or hides a column. Locked columns stay; the layout never exceeds the cap. */
export function toggleColumn(
  resource: DataResource,
  columns: readonly string[],
  key: string,
  visible: boolean,
): string[] {
  const current = normalize(resource, columns);
  if (lockedKeys(resource).includes(key)) return current;
  if (!visible) return current.filter((k) => k !== key);
  if (current.includes(key) || current.length >= LIST_LAYOUT_MAX_COLUMNS) return current;
  return [...current, key];
}

/** Moves a visible column up (-1) or down (+1) among the movable ones. */
export function moveColumn(
  resource: DataResource,
  columns: readonly string[],
  key: string,
  offset: number,
): string[] {
  const locked = lockedKeys(resource);
  const current = normalize(resource, columns);
  const movable = current.filter((k) => !locked.includes(k));
  const from = movable.indexOf(key);
  const to = from + offset;
  if (from === -1 || to < 0 || to >= movable.length) return current;
  const next = [...movable];
  next.splice(from, 1);
  next.splice(to, 0, key);
  return [...locked, ...next];
}

/** The layout after a drag: the movable columns in their new order, locked ones first. */
export function reorderColumns(resource: DataResource, movable: readonly string[]): string[] {
  return normalize(resource, movable);
}

export const sameColumns = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((k, i) => k === b[i]);

/** True when the columns are what someone who never customised the list sees. */
export function isDefaultColumns(
  resource: DataResource,
  columns: readonly string[],
  fields: readonly CustomFieldDTO[],
): boolean {
  return sameColumns(columns, defaultListColumns(resource, ownFields(resource, fields)));
}

/** Columns whose label matches a search, ignoring case and accents. */
export function searchChoices(choices: readonly ColumnChoice[], term: string): ColumnChoice[] {
  const fold = (s: string) =>
    s
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '');
  const needle = fold(term.trim());
  if (!needle) return [...choices];
  return choices.filter((c) => fold(c.label).includes(needle));
}
