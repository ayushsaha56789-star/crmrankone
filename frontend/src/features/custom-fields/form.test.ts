import type { CustomFieldShape } from '@rankone/shared';
import type { Resolver } from 'react-hook-form';
import { describe, expect, it } from 'vitest';
import {
  checkCustomFields,
  customFieldDefaults,
  customFieldError,
  customFieldErrorNames,
  customFieldPayload,
  omitEmptyCustomFields,
  sameCustomFieldValue,
  withCustomFields,
} from './form';
import { customFieldDisplayText } from './format';

const tier: CustomFieldShape = {
  key: 'tier',
  label: 'Tier',
  type: 'select',
  required: true,
  options: [
    { key: 'gold', label: 'Gold', color: '#f59e0b' },
    { key: 'silver', label: 'Silver', color: '#64748b' },
  ],
};
const budget: CustomFieldShape = {
  key: 'budget',
  label: 'Budget',
  type: 'currency',
  required: false,
  options: [],
};
const site: CustomFieldShape = { key: 'site', label: 'Site', type: 'url', required: false, options: [] };
const tags: CustomFieldShape = {
  key: 'tags',
  label: 'Tags',
  type: 'multiselect',
  required: false,
  options: [
    { key: 'a', label: 'Alpha', color: '#6366f1' },
    { key: 'b', label: 'Beta', color: '#0ea5e9' },
  ],
};
const fields = [tier, budget, site, tags];

describe('form value mapping', () => {
  it('gives every defined field a default, null when the record has none', () => {
    const values = { tier: 'gold', tags: ['a'], deleted_field: 'x' };
    const defaults = customFieldDefaults(fields, values);
    expect(defaults).toEqual({ tier: 'gold', budget: null, site: null, tags: ['a'] });
    expect(defaults.tags).not.toBe(values.tags); // copied, so editing the form can't touch the record
    expect(customFieldDefaults(fields, undefined)).toEqual({
      tier: null,
      budget: null,
      site: null,
      tags: null,
    });
  });

  it('builds a payload with every defined key and null for empty inputs', () => {
    expect(customFieldPayload(fields, { tier: '', budget: 0, tags: [], stray: 'x' })).toEqual({
      tier: null,
      budget: 0,
      site: null,
      tags: null,
    });
  });

  it('compares values like the API stores them', () => {
    expect(sameCustomFieldValue('', null)).toBe(true);
    expect(sameCustomFieldValue([], undefined)).toBe(true);
    expect(sameCustomFieldValue(['a', 'b'], ['b', 'a'])).toBe(true);
    expect(sameCustomFieldValue(['a'], ['a', 'b'])).toBe(false);
    expect(sameCustomFieldValue(0, null)).toBe(false);
    expect(sameCustomFieldValue(false, null)).toBe(false);
  });

  it('names server errors customFields.<key> for handleFormError', () => {
    expect(customFieldErrorNames([tier, budget])).toEqual(['customFields.tier', 'customFields.budget']);
  });

  it('drops an empty customFields object from a request body', () => {
    expect(omitEmptyCustomFields({ name: 'x', customFields: {} })).toEqual({ name: 'x' });
    expect(omitEmptyCustomFields({ name: 'x', customFields: { a: null } })).toEqual({
      name: 'x',
      customFields: { a: null },
    });
  });
});

describe('checkCustomFields', () => {
  it('on create checks every field and sends every key, normalised', () => {
    const result = checkCustomFields(fields, { budget: 1200, site: 'acme.com' }, 'create');
    expect(result.errors).toEqual({ tier: 'Tier is required' });

    const ok = checkCustomFields(fields, { tier: 'gold', site: ' acme.com ', tags: ['b', 'b'] }, 'create');
    expect(ok.errors).toEqual({});
    expect(ok.body).toEqual({ tier: 'gold', budget: null, site: 'https://acme.com', tags: ['b'] });
  });

  it('reports invalid values per field', () => {
    const result = checkCustomFields(fields, { tier: 'platinum', site: 'not a url' }, 'create');
    expect(result.errors.tier).toBe('Pick one of the options');
    expect(result.errors.site).toBeDefined();
  });

  it('on update only checks and sends what changed', () => {
    const initial = { budget: 500 };
    // Tier is required but was never set on this record: an unrelated edit still goes through.
    const edit = checkCustomFields(
      fields,
      { tier: null, budget: 750, site: null, tags: null },
      'update',
      initial,
    );
    expect(edit.errors).toEqual({});
    expect(edit.body).toEqual({ budget: 750 });
    expect(edit.values).toEqual({ tier: null, budget: 750, site: null, tags: null });

    const untouched = checkCustomFields(fields, { tier: null, budget: 500 }, 'update', initial);
    expect(untouched.body).toEqual({});
  });

  it('on update refuses to clear a required field and allows clearing an optional one', () => {
    const initial = { tier: 'gold', budget: 500 };
    const result = checkCustomFields(fields, { tier: null, budget: null }, 'update', initial);
    expect(result.errors).toEqual({ tier: 'Tier is required' });

    const cleared = checkCustomFields(fields, { tier: 'gold', budget: null }, 'update', initial);
    expect(cleared.errors).toEqual({});
    expect(cleared.body).toEqual({ budget: null });
  });
});

describe('withCustomFields resolver', () => {
  type Values = { name: string; customFields?: Record<string, unknown> };
  const base =
    (errors: Record<string, unknown> = {}): Resolver<Values, unknown, Values> =>
    async (values) =>
      Object.keys(errors).length ? { values: {}, errors: errors as never } : { values, errors: {} };
  const options = { fields: {}, shouldUseNativeValidation: false } as never;

  it('passes through untouched when the record type has no fields', async () => {
    const resolver = withCustomFields(base(), [], 'create');
    const result = await resolver({ name: 'Ada', customFields: {} }, undefined, options);
    expect(result).toEqual({ values: { name: 'Ada', customFields: {} }, errors: {} });
  });

  it('puts the normalised body on success', async () => {
    const resolver = withCustomFields(base(), [tier, budget], 'create');
    const result = await resolver(
      { name: 'Ada', customFields: { tier: 'gold', budget: '' } },
      undefined,
      options,
    );
    expect(result.errors).toEqual({});
    expect(result.values).toEqual({ name: 'Ada', customFields: { tier: 'gold', budget: null } });
  });

  it('merges custom field errors with the base schema errors', async () => {
    const resolver = withCustomFields(
      base({ name: { type: 'too_small', message: 'Name is required' } }),
      [tier, budget],
      'create',
    );
    const result = await resolver({ name: '', customFields: {} }, undefined, options);
    expect(result.values).toEqual({});
    expect(result.errors).toEqual({
      name: { type: 'too_small', message: 'Name is required' },
      customFields: { tier: { type: 'validate', message: 'Tier is required' } },
    });
    expect(customFieldError(result.errors, 'tier')).toBe('Tier is required');
    expect(customFieldError(result.errors, 'budget')).toBeUndefined();
  });

  it('keeps base errors when the custom fields are fine', async () => {
    const resolver = withCustomFields(base({ name: { type: 'x', message: 'Bad' } }), [budget], 'create');
    const result = await resolver({ name: '', customFields: {} }, undefined, options);
    expect(result.errors).toEqual({ name: { type: 'x', message: 'Bad' } });
  });
});

describe('customFieldDisplayText', () => {
  it('formats values for people', () => {
    expect(customFieldDisplayText(tier, 'gold')).toBe('Gold');
    expect(customFieldDisplayText(tags, ['b', 'a'])).toBe('Beta, Alpha');
    expect(customFieldDisplayText({ type: 'checkbox', options: [] }, false)).toBe('No');
    expect(customFieldDisplayText({ type: 'checkbox', options: [] }, true)).toBe('Yes');
    expect(customFieldDisplayText(budget, 1500, 'USD')).toMatch(/1,500/);
    expect(customFieldDisplayText({ type: 'date', options: [] }, '2027-01-15')).toMatch(/2027/);
    expect(customFieldDisplayText(budget, null)).toBeNull();
  });

  it('falls back to the raw value once a field is deleted', () => {
    expect(customFieldDisplayText(undefined, 'gold')).toBe('gold');
    expect(customFieldDisplayText(undefined, ['a', 'b'])).toBe('a; b');
    expect(customFieldDisplayText(undefined, null)).toBeNull();
  });
});
