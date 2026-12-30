import { z } from 'zod';
import {
  CF_FILTER_RE,
  CUSTOM_FIELD_HARD_LIMIT,
  CUSTOM_FIELD_KEY_PATTERN,
  CUSTOM_FIELD_KEY_RE,
  CUSTOM_FIELD_MAX_OPTIONS,
  CUSTOM_FIELD_TEXTAREA_MAX,
  CUSTOM_FIELD_TYPE_INFO,
  CUSTOM_FIELD_TYPES,
} from '../customFields.js';
import { DATA_RESOURCES } from '../data.js';
import { LIST_LAYOUT_MAX_COLUMNS } from '../listColumns.js';
import { csvList, noAngleBrackets, objectIdSchema, optionalText } from './common.js';

/** Keys that mean something on every JavaScript object. */
const RESERVED_KEYS = new Set(['constructor', 'prototype']);

const fieldKey = z
  .string()
  .trim()
  .regex(CUSTOM_FIELD_KEY_RE, 'Use lowercase letters, digits and _, starting with a letter')
  .refine((k) => !RESERVED_KEYS.has(k), 'This key is reserved');

const fieldLabel = z
  .string()
  .trim()
  .min(1, 'Name the field')
  .max(60, 'Use at most 60 characters')
  .refine(noAngleBrackets, 'Contains invalid characters');

const hexColor = z.string().regex(/^#[0-9a-f]{6}$/i, 'Use a hex colour like #6366f1');

const optionInput = z.strictObject({
  /** Keep an existing option's key; new options leave it out and get one. */
  key: fieldKey.optional(),
  label: z
    .string()
    .trim()
    .min(1, 'Name the option')
    .max(60, 'Use at most 60 characters')
    .refine(noAngleBrackets, 'Contains invalid characters'),
  color: hexColor.optional(),
});

const optionList = z
  .array(optionInput)
  .max(CUSTOM_FIELD_MAX_OPTIONS, `Use at most ${CUSTOM_FIELD_MAX_OPTIONS} options`)
  .refine(
    (list) => new Set(list.map((o) => o.label.toLowerCase())).size === list.length,
    'Each option needs a different name',
  )
  .refine((list) => {
    const keys = list.map((o) => o.key).filter(Boolean);
    return new Set(keys).size === keys.length;
  }, 'Option keys must be unique');

export const customFieldCreateSchema = z
  .strictObject({
    resource: z.enum(DATA_RESOURCES),
    label: fieldLabel,
    /** Made from the label when left out. Can't be changed later. */
    key: fieldKey.optional(),
    type: z.enum(CUSTOM_FIELD_TYPES),
    options: optionList.optional(),
    required: z.boolean().default(false),
    helpText: optionalText(200),
    showInList: z.boolean().default(false),
  })
  .superRefine((v, ctx) => {
    const { hasOptions } = CUSTOM_FIELD_TYPE_INFO[v.type];
    if (hasOptions && !v.options?.length) {
      ctx.addIssue({ code: 'custom', path: ['options'], message: 'Add at least one option' });
    }
    if (!hasOptions && v.options?.length) {
      ctx.addIssue({ code: 'custom', path: ['options'], message: 'Only dropdowns have options' });
    }
    if (v.type === 'checkbox' && v.required) {
      ctx.addIssue({ code: 'custom', path: ['required'], message: "A checkbox can't be required" });
    }
  });

/** The key, type and record type are fixed once a field exists. */
export const customFieldUpdateSchema = z
  .strictObject({
    label: fieldLabel.optional(),
    options: optionList.optional(),
    required: z.boolean().optional(),
    helpText: optionalText(200),
    showInList: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

export const customFieldListQuerySchema = z.strictObject({
  resource: z.enum(DATA_RESOURCES).optional(),
});

/** The new order of a record type's fields, as their ids top to bottom. */
export const customFieldReorderSchema = z.strictObject({
  resource: z.enum(DATA_RESOURCES),
  ids: z
    .array(objectIdSchema)
    .min(1)
    .max(CUSTOM_FIELD_HARD_LIMIT)
    .refine((ids) => new Set(ids).size === ids.length, 'Each field once'),
});

/**
 * `customFields` on a lead, company or contact create/update body. This only
 * checks the shape; the API then checks each value against its definition.
 */
export const customFieldsInputSchema = z
  .record(
    z.string().regex(CUSTOM_FIELD_KEY_RE, 'Unknown field'),
    z.union([
      z.string().max(CUSTOM_FIELD_TEXTAREA_MAX, 'This value is too long'),
      z.number(),
      z.boolean(),
      z.array(z.string().max(100)).max(CUSTOM_FIELD_MAX_OPTIONS),
      z.null(),
    ]),
  )
  .refine((v) => Object.keys(v).length <= CUSTOM_FIELD_HARD_LIMIT, 'Too many custom fields');

/** The `cf` list filter: up to 10 `key:op[:value]` filters (see parseCfFilter). */
export const cfFilterParam = csvList(
  z.string().max(300).regex(CF_FILTER_RE, 'Invalid custom field filter'),
  10,
);

/** sortBy for a list: one of its built-in fields, or a custom field ("cf.budget:desc"). */
export const listSortBySchema = (fields: readonly string[]) =>
  z
    .string()
    .regex(new RegExp(`^(${fields.join('|')}|cf\\.${CUSTOM_FIELD_KEY_PATTERN}):(asc|desc)$`), 'Invalid sort')
    .default('createdAt:desc');

// ── List layouts ───────────────────────────────────────────────────────────

export const listLayoutParamsSchema = z.strictObject({ resource: z.enum(DATA_RESOURCES) });

/** Column keys in display order: built-in keys (LIST_COLUMNS) and `cf.<key>`. */
export const listLayoutUpdateSchema = z.strictObject({
  columns: z
    .array(z.string().trim().min(1).max(48))
    .min(1, 'Show at least one column')
    .max(LIST_LAYOUT_MAX_COLUMNS, `Show at most ${LIST_LAYOUT_MAX_COLUMNS} columns`)
    .transform((list) => [...new Set(list)]),
});

export type CustomFieldCreateInput = z.input<typeof customFieldCreateSchema>;
export type CustomFieldUpdateInput = z.input<typeof customFieldUpdateSchema>;
export type CustomFieldReorderInput = z.input<typeof customFieldReorderSchema>;
export type CustomFieldsInput = z.input<typeof customFieldsInputSchema>;
export type ListLayoutUpdateInput = z.input<typeof listLayoutUpdateSchema>;
