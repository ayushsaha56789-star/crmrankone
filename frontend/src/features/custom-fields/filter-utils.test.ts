import { formatCfFilter, type CustomFieldDTO } from '@rankone/shared';
import { describe, expect, it } from 'vitest';
import {
  cleanCfFilters,
  conditionError,
  conditionFromFilters,
  conditionKinds,
  describeCfFilter,
  describeCondition,
  exceedsLimit,
  filtersFromCondition,
  groupCfFilters,
  isCfSort,
  joinOr,
  readCfParam,
  readSortBy,
  replaceFieldFilters,
} from './filter-utils';

const base = {
  id: 'x',
  resource: 'leads' as const,
  options: [],
  required: false,
  helpText: null,
  showInList: false,
  order: 0,
  createdAt: '',
  updatedAt: '',
};
const tier: CustomFieldDTO = {
  ...base,
  key: 'tier',
  label: 'Tier',
  type: 'select',
  options: [
    { key: 'gold', label: 'Gold', color: '#f59e0b' },
    { key: 'silver', label: 'Silver', color: '#64748b' },
    { key: 'bronze', label: 'Bronze', color: '#f97316' },
  ],
};
const regions: CustomFieldDTO = {
  ...tier,
  key: 'regions',
  label: 'Regions',
  type: 'multiselect',
  options: [
    { key: 'emea', label: 'EMEA', color: '#6366f1' },
    { key: 'apac', label: 'APAC', color: '#0ea5e9' },
  ],
};
const budget: CustomFieldDTO = { ...base, key: 'budget', label: 'Budget', type: 'currency' };
const seats: CustomFieldDTO = { ...base, key: 'seats', label: 'Seats', type: 'number' };
const renewal: CustomFieldDTO = { ...base, key: 'renewal', label: 'Renewal date', type: 'date' };
const newsletter: CustomFieldDTO = { ...base, key: 'newsletter', label: 'Newsletter', type: 'checkbox' };
const notes: CustomFieldDTO = { ...base, key: 'notes', label: 'Notes', type: 'textarea' };
const code: CustomFieldDTO = { ...base, key: 'code', label: 'Code', type: 'text' };
const fields = [tier, regions, budget, seats, renewal, newsletter, notes, code];

const opts = { currency: 'USD', locale: 'en-US' };

describe('readCfParam', () => {
  it('keeps well-formed filters once, in canonical form, and drops the rest', () => {
    expect(readCfParam('tier:in:gold|silver,budget:gte:1000,nope,tier:in:gold%7Csilver,BAD:eq:1')).toEqual([
      'tier:in:gold%7Csilver',
      'budget:gte:1000',
    ]);
  });

  it('is empty without a param and caps at 10 filters', () => {
    expect(readCfParam(null)).toEqual([]);
    const many = Array.from({ length: 12 }, (_, i) => `f${i}:set`).join(',');
    expect(readCfParam(many)).toHaveLength(10);
  });

  it('round-trips values with commas and colons through formatCfFilter', () => {
    const raw = formatCfFilter({ key: 'notes', op: 'contains', value: 'a, b: c' });
    expect(raw).not.toContain(',');
    expect(readCfParam(raw)).toEqual([raw]);
  });
});

describe('cleanCfFilters', () => {
  it('drops filters that do not fit the field and keeps unknown fields for the API to ignore', () => {
    const cf = [
      'tier:in:gold',
      'tier:gte:5', // wrong operator for a dropdown
      'tier:in:platinum', // option that doesn't exist
      'budget:gte:abc', // not a number
      'renewal:lte:2027-02-30x',
      'newsletter:eq:maybe',
      'deleted_field:set',
    ];
    expect(cleanCfFilters(cf, fields)).toEqual(['tier:in:gold', 'deleted_field:set']);
  });

  it('keeps everything while the definitions are still loading', () => {
    expect(cleanCfFilters(['tier:gte:5'], undefined)).toEqual(['tier:gte:5']);
  });
});

describe('sorting by custom fields', () => {
  it('accepts sortable custom fields that exist', () => {
    expect(isCfSort('cf.budget:desc', fields)).toBe(true);
    expect(isCfSort('cf.renewal:asc', fields)).toBe(true);
    expect(isCfSort('cf.tier:asc', fields)).toBe(false); // dropdowns don't sort
    expect(isCfSort('cf.gone:asc', fields)).toBe(false);
    expect(isCfSort('cf.budget:sideways', fields)).toBe(false);
    expect(isCfSort('cf.gone:asc', undefined)).toBe(true); // not loaded yet
  });

  it('reads sortBy: built-ins, custom fields, or the default', () => {
    const builtIns = ['createdAt', 'value'];
    expect(readSortBy('value:asc', builtIns, fields, 'createdAt:desc')).toBe('value:asc');
    expect(readSortBy('cf.budget:desc', builtIns, fields, 'createdAt:desc')).toBe('cf.budget:desc');
    expect(readSortBy('cf.tier:desc', builtIns, fields, 'createdAt:desc')).toBe('createdAt:desc');
    expect(readSortBy('score:asc', builtIns, fields, 'createdAt:desc')).toBe('createdAt:desc');
    expect(readSortBy('value:asc:x', builtIns, fields, 'createdAt:desc')).toBe('createdAt:desc');
    expect(readSortBy(null, builtIns, fields, 'name:asc')).toBe('name:asc');
  });
});

describe('conditions', () => {
  it('offers the conditions each type supports', () => {
    expect(conditionKinds(tier)).toEqual(['options', 'set', 'empty']);
    expect(conditionKinds(newsletter)).toEqual(['checked']);
    expect(conditionKinds(budget)).toEqual(['range', 'set', 'empty']);
    expect(conditionKinds(code)).toEqual(['contains', 'equals', 'set', 'empty']);
    expect(conditionKinds(notes)).toEqual(['contains', 'set', 'empty']);
  });

  it('turns conditions into filters', () => {
    expect(filtersFromCondition(tier, { kind: 'options', values: ['gold', 'silver', 'gold'] })).toEqual([
      { key: 'tier', op: 'in', value: 'gold|silver' },
    ]);
    expect(filtersFromCondition(newsletter, { kind: 'checked', value: false })).toEqual([
      { key: 'newsletter', op: 'eq', value: 'false' },
    ]);
    expect(filtersFromCondition(budget, { kind: 'range', min: '10000', max: '' })).toEqual([
      { key: 'budget', op: 'gte', value: '10000' },
    ]);
    expect(filtersFromCondition(renewal, { kind: 'range', min: '2027-01-01', max: '2027-03-31' })).toEqual([
      { key: 'renewal', op: 'gte', value: '2027-01-01' },
      { key: 'renewal', op: 'lte', value: '2027-03-31' },
    ]);
    expect(filtersFromCondition(seats, { kind: 'range', min: '5', max: '5' })).toEqual([
      { key: 'seats', op: 'eq', value: '5' },
    ]);
    expect(filtersFromCondition(notes, { kind: 'contains', value: '  acme ' })).toEqual([
      { key: 'notes', op: 'contains', value: 'acme' },
    ]);
    expect(filtersFromCondition(tier, { kind: 'empty' })).toEqual([{ key: 'tier', op: 'empty', value: '' }]);
  });

  it('gives no filters for an incomplete condition', () => {
    expect(filtersFromCondition(tier, { kind: 'options', values: [] })).toEqual([]);
    expect(filtersFromCondition(budget, { kind: 'range', min: ' ', max: '' })).toEqual([]);
    expect(filtersFromCondition(code, { kind: 'contains', value: '  ' })).toEqual([]);
  });

  it('reads filters back into the condition they came from', () => {
    const range = { kind: 'range' as const, min: '100', max: '500' };
    const groups = groupCfFilters(filtersFromCondition(budget, range).map(formatCfFilter));
    expect(conditionFromFilters(budget, groups.get('budget')!)).toEqual(range);
    expect(conditionFromFilters(seats, [{ key: 'seats', op: 'eq', value: '5' }])).toEqual({
      kind: 'range',
      min: '5',
      max: '5',
    });
    expect(conditionFromFilters(code, [{ key: 'code', op: 'eq', value: 'X1' }])).toEqual({
      kind: 'equals',
      value: 'X1',
    });
    expect(conditionFromFilters(tier, [{ key: 'tier', op: 'gte', value: '1' }])).toBeNull();
  });

  it('flags ranges that make no sense', () => {
    expect(conditionError(budget, { kind: 'range', min: '500', max: '100' })).toMatch(/more than/);
    expect(conditionError(budget, { kind: 'range', min: '1e', max: '' })).toBe('Enter a number');
    expect(conditionError(renewal, { kind: 'range', min: '2027-05-01', max: '2027-01-01' })).toMatch(/after/);
    expect(conditionError(budget, { kind: 'range', min: '100', max: '500' })).toBeNull();
  });
});

describe('the cf list', () => {
  it('groups filters by field in the order they appear', () => {
    const groups = groupCfFilters(['budget:gte:1', 'tier:in:gold', 'budget:lte:9', 'garbage']);
    expect([...groups.keys()]).toEqual(['budget', 'tier']);
    expect(groups.get('budget')).toHaveLength(2);
  });

  it("replaces one field's filters in place, or removes them", () => {
    const cf = ['tier:in:gold', 'budget:gte:1', 'budget:lte:9', 'newsletter:eq:true'];
    expect(replaceFieldFilters(cf, 'budget', [{ key: 'budget', op: 'gte', value: '5' }])).toEqual([
      'tier:in:gold',
      'budget:gte:5',
      'newsletter:eq:true',
    ]);
    expect(replaceFieldFilters(cf, 'budget', [])).toEqual(['tier:in:gold', 'newsletter:eq:true']);
    expect(replaceFieldFilters(cf, 'code', [{ key: 'code', op: 'set', value: '' }])).toEqual([
      ...cf,
      'code:set',
    ]);
  });

  it('knows when a change would pass the 10-filter limit', () => {
    const nine = Array.from({ length: 9 }, (_, i) => `f${i}:set`);
    const range = [
      { key: 'budget', op: 'gte' as const, value: '1' },
      { key: 'budget', op: 'lte' as const, value: '2' },
    ];
    expect(exceedsLimit(nine, 'budget', range.slice(0, 1))).toBe(false);
    expect(exceedsLimit(nine, 'budget', range)).toBe(true);
    expect(exceedsLimit([...nine, 'budget:gte:1'], 'budget', range.slice(0, 1))).toBe(false);
  });
});

describe('describing filters', () => {
  it('joins option names readably', () => {
    expect(joinOr(['Gold'])).toBe('Gold');
    expect(joinOr(['Gold', 'Silver'])).toBe('Gold or Silver');
    expect(joinOr(['A', 'B', 'C'])).toBe('A, B or C');
    expect(joinOr(['A', 'B', 'C', 'D'])).toBe('A, B, C or D');
    expect(joinOr(['A', 'B', 'C', 'D', 'E'])).toBe('A, B, C or 2 more');
  });

  it('reads like a sentence for every kind of field', () => {
    expect(describeCondition(tier, { kind: 'options', values: ['gold', 'silver'] }, opts)).toBe(
      'Tier is Gold or Silver',
    );
    expect(describeCondition(regions, { kind: 'options', values: ['apac'] }, opts)).toBe(
      'Regions includes APAC',
    );
    expect(describeCondition(budget, { kind: 'range', min: '10000', max: '' }, opts)).toBe(
      'Budget ≥ $10,000',
    );
    expect(describeCondition(budget, { kind: 'range', min: '', max: '50000.5' }, opts)).toBe(
      'Budget ≤ $50,000.50',
    );
    expect(describeCondition(seats, { kind: 'range', min: '5', max: '50' }, opts)).toBe('Seats 5 – 50');
    expect(describeCondition(seats, { kind: 'range', min: '5', max: '5' }, opts)).toBe('Seats = 5');
    expect(describeCondition(renewal, { kind: 'range', min: '2027-01-15', max: '' }, opts)).toBe(
      'Renewal date on or after Jan 15, 2027',
    );
    expect(describeCondition(renewal, { kind: 'range', min: '', max: '2027-01-15' }, opts)).toBe(
      'Renewal date on or before Jan 15, 2027',
    );
    expect(describeCondition(newsletter, { kind: 'checked', value: true }, opts)).toBe(
      'Newsletter is checked',
    );
    expect(describeCondition(newsletter, { kind: 'checked', value: false }, opts)).toBe(
      'Newsletter is not checked',
    );
    expect(describeCondition(notes, { kind: 'contains', value: 'acme' }, opts)).toBe('Notes contains “acme”');
    expect(describeCondition(tier, { kind: 'set' }, opts)).toBe('Tier is set');
    expect(describeCondition(tier, { kind: 'empty' }, opts)).toBe('Tier is empty');
  });

  it('describes a single filter string, and shows unknown option keys as they are', () => {
    expect(describeCfFilter('tier:in:gold%7Csilver', tier, opts)).toBe('Tier is Gold or Silver');
    expect(describeCfFilter('budget:gte:10000', budget, opts)).toBe('Budget ≥ $10,000');
    expect(describeCfFilter('budget:gte:10000', tier, opts)).toBeNull();
    expect(describeCondition(tier, { kind: 'options', values: ['platinum'] }, opts)).toBe('Tier is platinum');
  });
});
