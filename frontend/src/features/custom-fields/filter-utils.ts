import {
  CF_FILTER_OPS_BY_TYPE,
  CUSTOM_FIELD_KEY_PATTERN,
  CUSTOM_FIELD_TYPE_INFO,
  formatCfFilter,
  parseCfFilter,
  type CfFilter,
  type CustomFieldDTO,
} from '@rankone/shared';

/**
 * Custom-field list filters. In the URL (and the API) they are the `cf` param:
 * comma-joined `key:op[:value]` strings made by formatCfFilter. The UI works
 * with one *condition* per field ("Tier is Gold or Silver", "Budget between
 * 10k and 50k"), which may take one or two of those strings.
 */

/** Filters one list request takes (the API rejects more). */
export const CF_FILTER_LIMIT = 10;

type FieldShape = Pick<CustomFieldDTO, 'key' | 'label' | 'type' | 'options'>;

export type CfCondition =
  | { kind: 'options'; values: string[] }
  | { kind: 'checked'; value: boolean }
  /** min/max as typed: numbers, or YYYY-MM-DD for dates. Either may be ''. */
  | { kind: 'range'; min: string; max: string }
  | { kind: 'contains'; value: string }
  | { kind: 'equals'; value: string }
  | { kind: 'set' }
  | { kind: 'empty' };

export type CfConditionKind = CfCondition['kind'];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isNumber = (v: string) => v.trim() !== '' && Number.isFinite(Number(v));
const isDate = (v: string) => DATE_RE.test(v) && !Number.isNaN(new Date(`${v}T00:00:00`).getTime());

// ── The URL param ──────────────────────────────────────────────────────────

/** The `cf` param as well-formed filters, canonically formatted, each once, at most 10. */
export function readCfParam(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const out: string[] = [];
  for (const part of raw.split(',')) {
    const parsed = parseCfFilter(part.trim());
    if (!parsed) continue;
    const canonical = formatCfFilter(parsed);
    if (!out.includes(canonical)) out.push(canonical);
    if (out.length === CF_FILTER_LIMIT) break;
  }
  return out;
}

/** True when a filter makes sense for the field: an operator its type takes, with a usable value. */
export function isValidCfFilter(filter: CfFilter, field: Pick<FieldShape, 'type' | 'options'>): boolean {
  if (!CF_FILTER_OPS_BY_TYPE[field.type].includes(filter.op)) return false;
  const { filter: kind } = CUSTOM_FIELD_TYPE_INFO[field.type];
  switch (filter.op) {
    case 'set':
    case 'empty':
      return filter.value === '';
    case 'in': {
      const keys = filter.value.split('|').filter(Boolean);
      return keys.length > 0 && keys.every((k) => field.options.some((o) => o.key === k));
    }
    case 'gte':
    case 'lte':
      return field.type === 'date' ? isDate(filter.value) : isNumber(filter.value);
    case 'eq':
      if (kind === 'boolean') return filter.value === 'true' || filter.value === 'false';
      if (field.type === 'date') return isDate(filter.value);
      if (kind === 'range') return isNumber(filter.value);
      return filter.value.trim() !== '';
    case 'contains':
      return filter.value.trim() !== '';
  }
}

/**
 * Drops filters that can't apply to the fields as they are now (wrong operator,
 * an option that was removed). Filters on fields that aren't known are kept:
 * the API ignores deleted fields, and while definitions load nothing is known.
 */
export function cleanCfFilters(
  filters: readonly string[],
  fields: readonly Pick<FieldShape, 'key' | 'type' | 'options'>[] | undefined,
): string[] {
  if (!fields) return [...filters];
  const byKey = new Map(fields.map((f) => [f.key, f]));
  return filters.filter((raw) => {
    const filter = parseCfFilter(raw);
    if (!filter) return false;
    const field = byKey.get(filter.key);
    return !field || isValidCfFilter(filter, field);
  });
}

/** Filters grouped by field, in the order the fields first appear. */
export function groupCfFilters(filters: readonly string[]): Map<string, CfFilter[]> {
  const out = new Map<string, CfFilter[]>();
  for (const raw of filters) {
    const filter = parseCfFilter(raw);
    if (!filter) continue;
    out.set(filter.key, [...(out.get(filter.key) ?? []), filter]);
  }
  return out;
}

/** Replaces one field's filters (none removes them), keeping its place among the others. */
export function replaceFieldFilters(
  filters: readonly string[],
  key: string,
  next: readonly CfFilter[],
): string[] {
  const at = filters.findIndex((raw) => parseCfFilter(raw)?.key === key);
  const rest = filters.filter((raw) => parseCfFilter(raw)?.key !== key);
  const insert = next.map(formatCfFilter);
  const index = at === -1 ? rest.length : at;
  return [...rest.slice(0, index), ...insert, ...rest.slice(index)];
}

/** True when replacing a field's filters would go past what one request takes. */
export function exceedsLimit(filters: readonly string[], key: string, next: readonly CfFilter[]): boolean {
  return replaceFieldFilters(filters, key, next).length > CF_FILTER_LIMIT;
}

const CF_SORT_RE = new RegExp(`^cf\\.(${CUSTOM_FIELD_KEY_PATTERN}):(asc|desc)$`);

/**
 * A custom-field sortBy (`cf.budget:desc`) the list accepts: the field exists
 * and its type sorts. Before the definitions load (`fields` undefined) any
 * well-formed one passes, so a shared link doesn't flash the default order.
 */
export function isCfSort(
  sortBy: string,
  fields: readonly Pick<FieldShape, 'key' | 'type'>[] | undefined,
): boolean {
  const match = CF_SORT_RE.exec(sortBy);
  if (!match) return false;
  if (!fields) return true;
  const field = fields.find((f) => f.key === match[1]);
  return Boolean(field && CUSTOM_FIELD_TYPE_INFO[field.type].sortable);
}

/** The list's sortBy from the URL: a built-in field, a sortable custom field, or the default. */
export function readSortBy(
  raw: string | null,
  builtIns: readonly string[],
  fields: readonly Pick<FieldShape, 'key' | 'type'>[] | undefined,
  fallback: string,
): string {
  if (!raw) return fallback;
  const parts = raw.split(':');
  if (parts.length === 2 && builtIns.includes(parts[0]!) && (parts[1] === 'asc' || parts[1] === 'desc')) {
    return raw;
  }
  return isCfSort(raw, fields) ? raw : fallback;
}

// ── Conditions (what the filter editor edits) ─────────────────────────────

/** The conditions a field offers, in menu order. */
export function conditionKinds(field: Pick<FieldShape, 'type'>): CfConditionKind[] {
  const ops = CF_FILTER_OPS_BY_TYPE[field.type];
  const presence: CfConditionKind[] = [
    ...(ops.includes('set') ? (['set'] as const) : []),
    ...(ops.includes('empty') ? (['empty'] as const) : []),
  ];
  switch (CUSTOM_FIELD_TYPE_INFO[field.type].filter) {
    case 'options':
      return ['options', ...presence];
    case 'boolean':
      return ['checked'];
    case 'range':
      return ['range', ...presence];
    case 'text':
      return ['contains', ...(ops.includes('eq') ? (['equals'] as const) : []), ...presence];
  }
}

/** A blank condition of a kind, for the editor. */
export function emptyCondition(kind: CfConditionKind): CfCondition {
  switch (kind) {
    case 'options':
      return { kind, values: [] };
    case 'checked':
      return { kind, value: true };
    case 'range':
      return { kind, min: '', max: '' };
    case 'contains':
    case 'equals':
      return { kind, value: '' };
    case 'set':
    case 'empty':
      return { kind };
  }
}

/** Reads a field's filters back into one condition, or null if none of them apply. */
export function conditionFromFilters(field: FieldShape, filters: readonly CfFilter[]): CfCondition | null {
  const valid = filters.filter((f) => isValidCfFilter(f, field));
  const first = valid[0];
  if (!first) return null;
  const kind = CUSTOM_FIELD_TYPE_INFO[field.type].filter;
  if (first.op === 'set' || first.op === 'empty') return { kind: first.op };
  if (first.op === 'in') return { kind: 'options', values: first.value.split('|').filter(Boolean) };
  if (kind === 'boolean') return { kind: 'checked', value: first.value === 'true' };
  if (kind === 'range') {
    let min = '';
    let max = '';
    for (const f of valid) {
      if (f.op === 'gte' || f.op === 'eq') min = f.value;
      if (f.op === 'lte' || f.op === 'eq') max = f.value;
    }
    return { kind: 'range', min, max };
  }
  return first.op === 'eq'
    ? { kind: 'equals', value: first.value }
    : { kind: 'contains', value: first.value };
}

/** The filters for a condition; [] while it's incomplete (nothing ticked, no bounds, blank text). */
export function filtersFromCondition(
  field: Pick<FieldShape, 'key' | 'type'>,
  condition: CfCondition,
): CfFilter[] {
  const { key } = field;
  switch (condition.kind) {
    case 'set':
    case 'empty':
      return [{ key, op: condition.kind, value: '' }];
    case 'options': {
      const values = [...new Set(condition.values)];
      return values.length ? [{ key, op: 'in', value: values.join('|') }] : [];
    }
    case 'checked':
      return [{ key, op: 'eq', value: String(condition.value) }];
    case 'range': {
      const min = condition.min.trim();
      const max = condition.max.trim();
      if (min && max && min === max) return [{ key, op: 'eq', value: min }];
      return [
        ...(min ? [{ key, op: 'gte' as const, value: min }] : []),
        ...(max ? [{ key, op: 'lte' as const, value: max }] : []),
      ];
    }
    case 'contains':
    case 'equals': {
      const value = condition.value.trim();
      return value ? [{ key, op: condition.kind === 'contains' ? 'contains' : 'eq', value }] : [];
    }
  }
}

/** A problem with what was typed, to show under the inputs (min above max, not a number). */
export function conditionError(field: Pick<FieldShape, 'type'>, condition: CfCondition): string | null {
  if (condition.kind !== 'range') return null;
  const min = condition.min.trim();
  const max = condition.max.trim();
  if (field.type === 'date') {
    if ((min && !isDate(min)) || (max && !isDate(max))) return 'Enter a date';
    return min && max && min > max ? 'The start date is after the end date' : null;
  }
  if ((min && !isNumber(min)) || (max && !isNumber(max))) return 'Enter a number';
  return min && max && Number(min) > Number(max) ? 'The minimum is more than the maximum' : null;
}

// ── Readable text ──────────────────────────────────────────────────────────

export interface DescribeOptions {
  /** Workspace currency, for currency fields. */
  currency?: string;
  locale?: string;
}

/** "Gold", "Gold or Silver", "Gold, Silver or Bronze", "Gold, Silver, Bronze or 2 more". */
export function joinOr(items: readonly string[], max = 3): string {
  if (items.length <= 1) return items[0] ?? '';
  if (items.length > max + 1) return `${items.slice(0, max).join(', ')} or ${items.length - max} more`;
  return `${items.slice(0, -1).join(', ')} or ${items[items.length - 1]}`;
}

/** A filter bound for display: "$10,000", "1,250", "Jan 15, 2027". */
export function formatFilterValue(
  field: Pick<FieldShape, 'type'>,
  value: string,
  options: DescribeOptions = {},
): string {
  if (field.type === 'date') {
    const date = new Date(`${value}T00:00:00`);
    return Number.isNaN(date.getTime())
      ? value
      : new Intl.DateTimeFormat(options.locale, { dateStyle: 'medium' }).format(date);
  }
  const n = Number(value);
  if (value.trim() === '' || !Number.isFinite(n)) return value;
  if (field.type === 'currency') {
    try {
      return new Intl.NumberFormat(options.locale, {
        style: 'currency',
        currency: options.currency ?? 'USD',
        maximumFractionDigits: Number.isInteger(n) ? 0 : 2,
      }).format(n);
    } catch {
      // Unknown currency code: show a plain number.
    }
  }
  return new Intl.NumberFormat(options.locale).format(n);
}

/** A condition in words, for filter chips: "Tier is Gold or Silver", "Budget ≥ $10,000". */
export function describeCondition(
  field: FieldShape,
  condition: CfCondition,
  options: DescribeOptions = {},
): string {
  const { label } = field;
  switch (condition.kind) {
    case 'set':
      return `${label} is set`;
    case 'empty':
      return `${label} is empty`;
    case 'checked':
      return `${label} is ${condition.value ? 'checked' : 'not checked'}`;
    case 'options': {
      const names = condition.values.map((k) => field.options.find((o) => o.key === k)?.label ?? k);
      return `${label} ${field.type === 'multiselect' ? 'includes' : 'is'} ${joinOr(names)}`;
    }
    case 'contains':
      return `${label} contains “${condition.value}”`;
    case 'equals':
      return `${label} is “${condition.value}”`;
    case 'range': {
      const min = condition.min.trim();
      const max = condition.max.trim();
      const fmt = (v: string) => formatFilterValue(field, v, options);
      const date = field.type === 'date';
      if (min && max && min === max) return date ? `${label} is ${fmt(min)}` : `${label} = ${fmt(min)}`;
      if (min && max) return `${label} ${fmt(min)} – ${fmt(max)}`;
      if (min) return date ? `${label} on or after ${fmt(min)}` : `${label} ≥ ${fmt(min)}`;
      if (max) return date ? `${label} on or before ${fmt(max)}` : `${label} ≤ ${fmt(max)}`;
      return label;
    }
  }
}

/** One filter string in words, or null when it can't be read for this field. */
export function describeCfFilter(
  raw: string,
  field: FieldShape,
  options: DescribeOptions = {},
): string | null {
  const filter = parseCfFilter(raw);
  if (!filter || filter.key !== field.key) return null;
  const condition = conditionFromFilters(field, [filter]);
  return condition ? describeCondition(field, condition, options) : null;
}
