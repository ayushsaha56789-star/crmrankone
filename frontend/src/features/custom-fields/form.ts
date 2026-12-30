import {
  validateCustomFields,
  type CustomFieldShape,
  type CustomFieldValue,
  type CustomFieldValues,
} from '@rankone/shared';
import type { FieldErrors, FieldValues, Resolver } from 'react-hook-form';

/**
 * Helpers for record forms (lead, company, contact) that carry custom fields
 * under `customFields`. A form holds one value per defined field, in the stored
 * shape, with `null` for empty.
 */

export type CustomFieldFormValues = Record<string, CustomFieldValue | null>;
export type CustomFieldMode = 'create' | 'update';

const PREFIX = 'customFields.';

/** `customFields.<key>` for each field: the names server errors arrive under (for handleFormError). */
export function customFieldErrorNames(fields: readonly Pick<CustomFieldShape, 'key'>[]): string[] {
  return fields.map((f) => `${PREFIX}${f.key}`);
}

/** An input's empty states ('', [], undefined) as null; anything else unchanged. */
export function emptyToNull(value: unknown): CustomFieldValue | null {
  if (value === undefined || value === null || value === '') return null;
  if (Array.isArray(value)) return value.length ? (value as string[]) : null;
  return value as CustomFieldValue;
}

/** Same stored value? Multi-select lists compare regardless of order. */
export function sameCustomFieldValue(a: unknown, b: unknown): boolean {
  const x = emptyToNull(a);
  const y = emptyToNull(b);
  if (Array.isArray(x) || Array.isArray(y)) {
    if (!Array.isArray(x) || !Array.isArray(y) || x.length !== y.length) return false;
    const sorted = [...y].sort();
    return [...x].sort().every((v, i) => v === sorted[i]);
  }
  return x === y;
}

/** Form defaults: every defined field, with the record's value or null. */
export function customFieldDefaults(
  fields: readonly Pick<CustomFieldShape, 'key'>[],
  values?: CustomFieldValues | null,
): CustomFieldFormValues {
  const out: CustomFieldFormValues = {};
  for (const f of fields) {
    const v = values?.[f.key];
    out[f.key] = v === undefined ? null : Array.isArray(v) ? [...v] : v;
  }
  return out;
}

/** The `customFields` body: every defined key, null for empty. Keys that aren't defined are dropped. */
export function customFieldPayload(
  fields: readonly Pick<CustomFieldShape, 'key'>[],
  values: Record<string, unknown> | null | undefined,
): CustomFieldFormValues {
  const out: CustomFieldFormValues = {};
  for (const f of fields) out[f.key] = emptyToNull(values?.[f.key]);
  return out;
}

export interface CustomFieldCheck {
  /** Every defined key, normalised the way the API stores it (null = empty). */
  values: CustomFieldFormValues;
  /**
   * The `customFields` to send: every key on create; on update only the keys
   * whose value changed (null clears one).
   */
  body: CustomFieldFormValues;
  /** First problem per field key. */
  errors: Record<string, string>;
}

/**
 * Checks a form's custom field values against the definitions.
 * - create: every field is checked, so required fields need a value, and
 *   every key is sent (null for empty).
 * - update: only fields that differ from the record's `initial` values are
 *   checked and sent. A field made required after the record was saved
 *   doesn't block unrelated edits, but clearing a required field is still an
 *   error. (Sending an unchanged empty value as null would make the API
 *   reject it as "required", so unchanged keys are left out.)
 */
export function checkCustomFields(
  fields: readonly CustomFieldShape[],
  values: Record<string, unknown> | null | undefined,
  mode: CustomFieldMode,
  initial?: Record<string, unknown> | null,
): CustomFieldCheck {
  const all = customFieldPayload(fields, values);
  const toCheck =
    mode === 'create'
      ? all
      : Object.fromEntries(Object.entries(all).filter(([k, v]) => !sameCustomFieldValue(v, initial?.[k])));
  const result = validateCustomFields(fields, toCheck, mode);
  const errors: Record<string, string> = {};
  for (const [name, messages] of Object.entries(result.errors)) {
    const message = messages[0];
    if (message && name.startsWith(PREFIX)) errors[name.slice(PREFIX.length)] = message;
  }
  return { values: { ...all, ...result.values }, body: result.values, errors };
}

/**
 * Wraps a form's resolver (usually zodResolver of the record schema) so it
 * also checks `customFields`. Field errors land on `customFields.<key>`, and
 * on success `customFields` holds what to send (see checkCustomFields `body`).
 */
export function withCustomFields<TIn extends FieldValues, TCtx, TOut extends FieldValues>(
  resolver: Resolver<TIn, TCtx, TOut>,
  fields: readonly CustomFieldShape[],
  mode: CustomFieldMode,
  initial?: Record<string, unknown> | null,
): Resolver<TIn, TCtx, TOut> {
  return async (values, context, options) => {
    const base = await resolver(values, context, options);
    if (!fields.length) return base;
    const input = (values as { customFields?: Record<string, unknown> | null }).customFields;
    const check = checkCustomFields(fields, input, mode, initial);
    const problems = Object.entries(check.errors);
    const baseErrors = base.errors as Record<string, unknown>;

    if (!problems.length) {
      if (Object.keys(baseErrors).length) return base;
      return { values: { ...base.values, customFields: check.body } as TOut, errors: {} };
    }
    const existing = baseErrors.customFields;
    const customFields = {
      ...(existing && typeof existing === 'object' ? existing : {}),
      ...Object.fromEntries(problems.map(([key, message]) => [key, { type: 'validate', message }])),
    };
    return { values: {}, errors: { ...baseErrors, customFields } as unknown as FieldErrors<TIn> };
  };
}

/** The error message react-hook-form holds for one custom field, if any. */
export function customFieldError(errors: FieldErrors, key: string): string | undefined {
  const group = (errors as { customFields?: Record<string, { message?: unknown } | undefined> }).customFields;
  const message = group?.[key]?.message;
  return typeof message === 'string' ? message : undefined;
}

/** Drops `customFields` from a request body when there's nothing in it to send. */
export function omitEmptyCustomFields(body: Record<string, unknown>): Record<string, unknown> {
  const cf = body.customFields;
  if (cf === undefined || (cf && typeof cf === 'object' && Object.keys(cf).length === 0)) {
    const { customFields: _, ...rest } = body;
    return rest;
  }
  return body;
}
