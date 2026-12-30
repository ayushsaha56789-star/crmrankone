import {
  CF_FILTER_OPS_BY_TYPE,
  cfKeyOf,
  cfToken,
  parseCfFilter,
  validateCustomFields,
  type CustomFieldDTO,
  type CustomFieldValue,
  type CustomFieldValues,
  type DataResource,
} from '@rankone/shared';
import { ApiError } from '../../lib/errors.js';
import { escapeRegex, parseSort } from '../../lib/http.js';
import { fieldsFor } from './customFields.service.js';
import { valuePath } from './records.js';

type Values = Record<string, CustomFieldValue | null>;
type Changes = Record<string, { from: unknown; to: unknown }>;

/**
 * Checks the `customFields` of a create/update body against the workspace's
 * definitions and returns normalised values (null = clear). Throws a
 * VALIDATION_ERROR keyed `customFields.<key>`. Updates pass the record's
 * `current` values (an empty required field that was already empty is fine).
 */
export async function checkCustomFieldValues(
  orgId: string,
  resource: DataResource,
  input: Record<string, unknown> | undefined,
  mode: 'create' | 'update',
  current?: unknown,
): Promise<Values> {
  if (input === undefined && mode === 'update') return {};
  const fields = await fieldsFor(orgId, resource);
  if (!fields.length && !input) return {};
  const stored =
    mode === 'update'
      ? ((current && typeof current === 'object' ? current : {}) as Record<string, unknown>)
      : undefined;
  const { values, errors } = validateCustomFields(fields, input ?? {}, mode, stored);
  if (Object.keys(errors).length) throw ApiError.validation(errors);
  return values;
}

/** What a new record stores: the values without the empty ones. */
export function storedValues(values: Values): CustomFieldValues {
  const out: CustomFieldValues = {};
  for (const [key, value] of Object.entries(values)) if (value !== null) out[key] = value;
  return out;
}

export interface CustomFieldUpdate {
  /** Activity changes, keyed `cf.<key>`. */
  changes: Changes;
  /** An atomic update touching only the changed keys, or null when nothing changed. */
  update: { $set?: Record<string, unknown>; $unset?: Record<string, ''> } | null;
}

/**
 * Compares values with a record's current ones and builds a key-by-key
 * `$set/$unset customFields.<key>` update. Run it with updateOne (not by setting
 * the document): concurrent edits of different fields then never overwrite
 * each other, even on records that have no custom values yet.
 */
export function customFieldUpdate(current: unknown, values: Values): CustomFieldUpdate {
  const stored = (current && typeof current === 'object' ? current : {}) as Record<string, unknown>;
  const changes: Changes = {};
  const $set: Record<string, unknown> = {};
  const $unset: Record<string, ''> = {};
  for (const [key, value] of Object.entries(values)) {
    const before = Object.prototype.hasOwnProperty.call(stored, key) ? (stored[key] ?? null) : null;
    if (JSON.stringify(before) === JSON.stringify(value)) continue;
    if (value === null) $unset[valuePath(key)] = '';
    else $set[valuePath(key)] = value;
    changes[cfToken(key)] = { from: before, to: value };
  }
  if (!Object.keys(changes).length) return { changes, update: null };
  return {
    changes,
    update: {
      ...(Object.keys($set).length ? { $set } : {}),
      ...(Object.keys($unset).length ? { $unset } : {}),
    },
  };
}

/** `sortBy` to a Mongo sort, with `cf.<key>` mapped to where values are stored. */
export function sortFor(sortBy: string): Record<string, 1 | -1> {
  const out: Record<string, 1 | -1> = {};
  for (const [field, dir] of Object.entries(parseSort(sortBy))) {
    const key = cfKeyOf(field);
    out[key ? valuePath(key) : field] = dir;
  }
  return out;
}

const NUMBER_RE = /^-?\d+(\.\d+)?$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function comparable(def: CustomFieldDTO, value: string): number | string | null {
  if (def.type === 'date') return DATE_RE.test(value) ? value : null;
  if (!NUMBER_RE.test(value.trim())) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** One parsed filter as a Mongo condition, or an error message. */
function conditionFor(def: CustomFieldDTO, op: string, value: string): Record<string, unknown> | string {
  const path = valuePath(def.key);
  switch (op) {
    case 'set':
      return { [path]: { $exists: true } };
    case 'empty':
      return { [path]: { $exists: false } };
    case 'contains': {
      const text = value.trim().slice(0, 100);
      if (!text) return `Type something to search ${def.label} for`;
      return { [path]: { $regex: escapeRegex(text), $options: 'i' } };
    }
    case 'in': {
      const known = new Set(def.options.map((o) => o.key));
      // Options removed since the filter was saved simply match nothing.
      return { [path]: { $in: value.split('|').filter((k) => known.has(k)) } };
    }
    case 'gte':
    case 'lte': {
      const bound = comparable(def, value);
      if (bound === null)
        return `${def.label} needs a ${def.type === 'date' ? 'date' : 'number'} to compare with`;
      return { [path]: { [`$${op}`]: bound } };
    }
    case 'eq': {
      if (def.type === 'checkbox') {
        if (value === 'true') return { [path]: true };
        if (value === 'false') return { [path]: { $ne: true } };
        return `${def.label} can only be checked or not`;
      }
      if (def.type === 'number' || def.type === 'currency' || def.type === 'date') {
        const exact = comparable(def, value);
        if (exact === null) return `${def.label} needs a ${def.type === 'date' ? 'date' : 'number'}`;
        return { [path]: exact };
      }
      const text = value.trim();
      if (!text) return `Type a value for ${def.label}`;
      return { [path]: { $regex: `^${escapeRegex(text)}$`, $options: 'i' } };
    }
  }
  return `Unknown condition for ${def.label}`;
}

/**
 * The list's `cf` filters as a Mongo filter. Filters on fields that no longer
 * exist are ignored (a saved view keeps working); malformed ones are a 400.
 */
export async function customFieldListFilter(
  orgId: string,
  resource: DataResource,
  raw: readonly string[] | undefined,
): Promise<Record<string, unknown>> {
  if (!raw?.length) return {};
  const fields = new Map((await fieldsFor(orgId, resource)).map((f) => [f.key, f]));
  const conditions: Record<string, unknown>[] = [];
  const errors: string[] = [];
  for (const item of raw) {
    const filter = parseCfFilter(item);
    if (!filter) {
      errors.push('A custom field filter is malformed');
      continue;
    }
    const def = fields.get(filter.key);
    if (!def) continue;
    if (!CF_FILTER_OPS_BY_TYPE[def.type].includes(filter.op)) {
      errors.push(`${def.label} can't be filtered that way`);
      continue;
    }
    const condition = conditionFor(def, filter.op, filter.value);
    if (typeof condition === 'string') errors.push(condition);
    else conditions.push(condition);
  }
  if (errors.length) throw ApiError.validation({ cf: errors });
  if (!conditions.length) return {};
  return conditions.length === 1 ? conditions[0]! : { $and: conditions };
}
