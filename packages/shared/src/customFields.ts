import { z } from 'zod';
import type { DataResource } from './data.js';
import { emailSchema, optionalHttpUrl } from './schemas/common.js';

/**
 * Custom fields: workspace-defined fields on leads, companies and contacts.
 *
 * A definition (CustomFieldDTO) describes the field; each record stores its
 * values in `customFields`, keyed by the definition's `key`. Everything here is
 * pure so the API and the web app validate and format values the same way.
 */

export const CUSTOM_FIELD_TYPES = [
  'text',
  'textarea',
  'number',
  'currency',
  'date',
  'checkbox',
  'select',
  'multiselect',
  'url',
  'email',
  'phone',
] as const;
export type CustomFieldType = (typeof CUSTOM_FIELD_TYPES)[number];

/** How a type is filtered in list views. */
export type CustomFieldFilterKind = 'text' | 'range' | 'options' | 'boolean';

export interface CustomFieldTypeInfo {
  label: string;
  description: string;
  /** Lists can be sorted by this field. */
  sortable: boolean;
  filter: CustomFieldFilterKind;
  /** The type has a list of options (select, multiselect). */
  hasOptions: boolean;
}

export const CUSTOM_FIELD_TYPE_INFO: Record<CustomFieldType, CustomFieldTypeInfo> = {
  text: {
    label: 'Text',
    description: 'One line of text',
    sortable: true,
    filter: 'text',
    hasOptions: false,
  },
  textarea: {
    label: 'Long text',
    description: 'Several lines, for notes and descriptions',
    sortable: false,
    filter: 'text',
    hasOptions: false,
  },
  number: {
    label: 'Number',
    description: 'A whole or decimal number',
    sortable: true,
    filter: 'range',
    hasOptions: false,
  },
  currency: {
    label: 'Currency',
    description: 'An amount in the workspace currency',
    sortable: true,
    filter: 'range',
    hasOptions: false,
  },
  date: { label: 'Date', description: 'A calendar date', sortable: true, filter: 'range', hasOptions: false },
  checkbox: {
    label: 'Checkbox',
    description: 'Yes or no',
    sortable: true,
    filter: 'boolean',
    hasOptions: false,
  },
  select: {
    label: 'Dropdown',
    description: 'One option from a list',
    sortable: false,
    filter: 'options',
    hasOptions: true,
  },
  multiselect: {
    label: 'Multi-select',
    description: 'Any number of options from a list',
    sortable: false,
    filter: 'options',
    hasOptions: true,
  },
  url: { label: 'Link', description: 'A web address', sortable: false, filter: 'text', hasOptions: false },
  email: {
    label: 'Email',
    description: 'An email address',
    sortable: true,
    filter: 'text',
    hasOptions: false,
  },
  phone: {
    label: 'Phone',
    description: 'A phone number',
    sortable: false,
    filter: 'text',
    hasOptions: false,
  },
};

/** Field keys: lowercase letters, digits and _, starting with a letter. Fixed once created. */
export const CUSTOM_FIELD_KEY_PATTERN = '[a-z][a-z0-9_]{0,39}';
export const CUSTOM_FIELD_KEY_RE = new RegExp(`^${CUSTOM_FIELD_KEY_PATTERN}$`);
export const CUSTOM_FIELD_MAX_OPTIONS = 50;
export const CUSTOM_FIELD_TEXT_MAX = 500;
export const CUSTOM_FIELD_TEXTAREA_MAX = 5000;
/** Hard ceiling per record type, whatever the plan says. */
export const CUSTOM_FIELD_HARD_LIMIT = 100;

/** Colours offered for dropdown options. */
export const CUSTOM_FIELD_OPTION_COLORS = [
  '#6366f1',
  '#0ea5e9',
  '#14b8a6',
  '#10b981',
  '#84cc16',
  '#f59e0b',
  '#f97316',
  '#ef4444',
  '#ec4899',
  '#8b5cf6',
  '#64748b',
] as const;

export interface CustomFieldOption {
  /** Stable id stored on records. Renaming the label keeps it. */
  key: string;
  label: string;
  color: string;
}

export interface CustomFieldDTO {
  id: string;
  resource: DataResource;
  key: string;
  label: string;
  type: CustomFieldType;
  options: CustomFieldOption[];
  required: boolean;
  helpText: string | null;
  /** Shown as a list column for people who haven't picked their own columns. */
  showInList: boolean;
  order: number;
  createdAt: string;
  updatedAt: string;
}

/** How many records hold a value, and (dropdowns) how many use each option. */
export interface CustomFieldUsage {
  records: number;
  options: Record<string, number>;
}

/** A stored value. Empty values are never stored: the key is absent instead. */
export type CustomFieldValue = string | number | boolean | string[];
export type CustomFieldValues = Record<string, CustomFieldValue>;

/** The definition fields that value validation and formatting need. */
export type CustomFieldShape = Pick<CustomFieldDTO, 'key' | 'label' | 'type' | 'options' | 'required'>;

// ── Tokens ─────────────────────────────────────────────────────────────────

/**
 * A custom field is referred to as `cf.<key>` in sortBy, list columns, import
 * mappings and activity changes, so it can never clash with a built-in field.
 */
export const CF_PREFIX = 'cf.';
export const cfToken = (key: string) => `${CF_PREFIX}${key}`;

/** "cf.budget" -> "budget"; null for anything else. */
export function cfKeyOf(token: string): string | null {
  if (!token.startsWith(CF_PREFIX)) return null;
  const key = token.slice(CF_PREFIX.length);
  return CUSTOM_FIELD_KEY_RE.test(key) ? key : null;
}

/** A key for a new field or option, from its label ("Budget range" -> "budget_range"). */
export function customFieldKeyFrom(label: string, taken: Iterable<string> = [], fallback = 'field'): string {
  const base =
    label
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^[_\d]+|_+$/g, '')
      .slice(0, 36) || fallback;
  const used = new Set([...taken, 'constructor', 'prototype']);
  if (!used.has(base)) return base;
  for (let i = 2; ; i++) {
    const candidate = `${base}_${i}`;
    if (!used.has(candidate)) return candidate;
  }
}

// ── Values ─────────────────────────────────────────────────────────────────

const emptyToNull = <T>(v: T | '') => (v === '' ? null : v);

const PHONE_RE = /^\+?[\d\s().\-/]{3,}(\s*(x|ext\.?)\s*\d{1,6})?$/i;

/**
 * The schema for one field's value. It outputs the stored form, or null, which
 * means "no value" (clears the field on update).
 */
export function customFieldValueSchema(
  def: Pick<CustomFieldShape, 'type' | 'options'>,
): z.ZodType<CustomFieldValue | null, unknown> {
  const optionKeys = def.options.map((o) => o.key);
  const isOption = (v: string) => optionKeys.includes(v);
  switch (def.type) {
    case 'text':
    case 'textarea': {
      const max = def.type === 'text' ? CUSTOM_FIELD_TEXT_MAX : CUSTOM_FIELD_TEXTAREA_MAX;
      return z
        .string({ error: 'Enter text' })
        .trim()
        .max(max, `Use at most ${max.toLocaleString('en-US')} characters`)
        .transform(emptyToNull)
        .nullable();
    }
    case 'number':
    case 'currency':
      return z
        .union([
          z.literal(''),
          z
            .number({ error: 'Enter a number' })
            .min(-1e15, 'This number is too small')
            .max(1e15, 'This number is too large'),
        ])
        .transform(emptyToNull)
        .nullable();
    case 'date':
      return z
        .union([z.literal(''), z.iso.date({ error: 'Enter a date' })], { error: 'Enter a date' })
        .transform(emptyToNull)
        .nullable();
    case 'checkbox':
      return z.boolean({ error: 'Must be yes or no' }).nullable();
    case 'select':
      return z
        .union([z.literal(''), z.string().refine(isOption, 'Pick one of the options')], {
          error: 'Pick one of the options',
        })
        .transform(emptyToNull)
        .nullable();
    case 'multiselect':
      return z
        .array(z.string().refine(isOption, 'Pick from the options'), { error: 'Pick from the options' })
        .max(CUSTOM_FIELD_MAX_OPTIONS)
        .transform((list) => {
          const unique = [...new Set(list)];
          return unique.length ? unique : null;
        })
        .nullable();
    case 'url':
      return optionalHttpUrl.transform((v) => v ?? null);
    case 'email':
      return z
        .union([z.literal(''), emailSchema], { error: 'Enter a valid email address' })
        .transform(emptyToNull)
        .nullable();
    case 'phone':
      return z
        .string({ error: 'Enter a phone number' })
        .trim()
        .max(40, 'Use at most 40 characters')
        .refine((v) => v === '' || PHONE_RE.test(v), 'Enter a valid phone number')
        .transform(emptyToNull)
        .nullable();
  }
}

export interface CustomFieldValidation {
  /** Normalised values for the keys that were sent. null means "clear this field". */
  values: Record<string, CustomFieldValue | null>;
  /** Problems keyed `customFields.<key>`, the shape a VALIDATION_ERROR uses. */
  errors: Record<string, string[]>;
}

const errorKey = (key: string) => `customFields.${key}`;

/**
 * Checks values against the workspace's definitions.
 * - create: every required field needs a value.
 * - update: only the keys sent are checked, and a required field can't be cleared.
 *   Pass the record's `current` values so an empty value for a required field
 *   the record never had counts as unchanged (a form saving other fields), not
 *   as clearing it.
 * Keys that aren't defined (deleted fields, typos) are errors.
 */
export function validateCustomFields(
  defs: readonly CustomFieldShape[],
  input: Record<string, unknown> | null | undefined,
  mode: 'create' | 'update',
  current?: Readonly<Record<string, unknown>> | null,
): CustomFieldValidation {
  const values: Record<string, CustomFieldValue | null> = {};
  const errors: Record<string, string[]> = {};
  const given = input ?? {};
  const byKey = new Map(defs.map((d) => [d.key, d]));

  for (const key of Object.keys(given)) {
    if (!byKey.has(key)) errors[errorKey(key)] = ['This field no longer exists. Reload and try again.'];
  }
  for (const def of defs) {
    if (!Object.prototype.hasOwnProperty.call(given, def.key)) {
      if (mode === 'create' && def.required) errors[errorKey(def.key)] = [`${def.label} is required`];
      continue;
    }
    const parsed = customFieldValueSchema(def).safeParse(given[def.key]);
    if (!parsed.success) {
      errors[errorKey(def.key)] = [parsed.error.issues[0]?.message ?? 'Invalid value'];
    } else if (parsed.data === null && def.required) {
      const had = current?.[def.key];
      // Nothing to clear: leave it as it is (it was empty, it stays empty).
      if (mode === 'update' && current !== undefined && (had === undefined || had === null)) continue;
      errors[errorKey(def.key)] = [`${def.label} is required`];
    } else {
      values[def.key] = parsed.data;
    }
  }
  return { values, errors };
}

/**
 * Plain-text form of a stored value, for CSV export and the activity timeline:
 * option labels instead of keys, "Yes"/"No" for checkboxes, ISO dates, raw numbers.
 */
export function customFieldText(
  def: Pick<CustomFieldShape, 'type' | 'options'>,
  value: unknown,
): string | null {
  if (value === undefined || value === null || value === '') return null;
  const label = (key: unknown) => def.options.find((o) => o.key === key)?.label ?? String(key);
  switch (def.type) {
    case 'checkbox':
      return value === true ? 'Yes' : value === false ? 'No' : null;
    case 'select':
      return label(value);
    case 'multiselect':
      return Array.isArray(value) && value.length ? value.map(label).join('; ') : null;
    default:
      return Array.isArray(value) ? value.join('; ') : String(value);
  }
}

// ── List filters ───────────────────────────────────────────────────────────

/**
 * A custom-field filter travels as `key:op[:value]` in the list's `cf` query
 * parameter (comma-separated, like the other list filters). The value is
 * URI-encoded so it never contains a comma. For `in`, the value is option keys
 * separated by "|".
 */
export const CF_FILTER_OPS = ['eq', 'in', 'gte', 'lte', 'contains', 'set', 'empty'] as const;
export type CfFilterOp = (typeof CF_FILTER_OPS)[number];

export const CF_FILTER_RE = new RegExp(`^${CUSTOM_FIELD_KEY_PATTERN}:(${CF_FILTER_OPS.join('|')})(:[^,]*)?$`);

/** Which operators each type accepts. */
export const CF_FILTER_OPS_BY_TYPE: Record<CustomFieldType, readonly CfFilterOp[]> = {
  text: ['contains', 'eq', 'set', 'empty'],
  textarea: ['contains', 'set', 'empty'],
  number: ['gte', 'lte', 'eq', 'set', 'empty'],
  currency: ['gte', 'lte', 'eq', 'set', 'empty'],
  date: ['gte', 'lte', 'eq', 'set', 'empty'],
  checkbox: ['eq'],
  select: ['in', 'set', 'empty'],
  multiselect: ['in', 'set', 'empty'],
  url: ['contains', 'set', 'empty'],
  email: ['contains', 'eq', 'set', 'empty'],
  phone: ['contains', 'set', 'empty'],
};

export interface CfFilter {
  key: string;
  op: CfFilterOp;
  /** Decoded value; '' for set/empty. */
  value: string;
}

export function formatCfFilter(filter: CfFilter): string {
  const base = `${filter.key}:${filter.op}`;
  return filter.value === '' ? base : `${base}:${encodeURIComponent(filter.value)}`;
}

/** "budget:gte:1000" -> { key: 'budget', op: 'gte', value: '1000' }; null if malformed. */
export function parseCfFilter(raw: string): CfFilter | null {
  if (!CF_FILTER_RE.test(raw)) return null;
  const first = raw.indexOf(':');
  const second = raw.indexOf(':', first + 1);
  const key = raw.slice(0, first);
  const op = (second === -1 ? raw.slice(first + 1) : raw.slice(first + 1, second)) as CfFilterOp;
  let value = '';
  if (second !== -1) {
    try {
      value = decodeURIComponent(raw.slice(second + 1));
    } catch {
      return null;
    }
  }
  return { key, op, value };
}
