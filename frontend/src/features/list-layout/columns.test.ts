import { LIST_COLUMNS, LIST_LAYOUT_MAX_COLUMNS, type CustomFieldDTO } from '@rankone/shared';
import { describe, expect, it } from 'vitest';
import {
  columnChoices,
  isDefaultColumns,
  moveColumn,
  reorderColumns,
  resolveColumn,
  searchChoices,
  toggleColumn,
} from './columns';

const base = {
  options: [],
  required: false,
  helpText: null,
  createdAt: '',
  updatedAt: '',
};
const fields: CustomFieldDTO[] = [
  {
    ...base,
    id: '2',
    resource: 'leads',
    key: 'budget',
    label: 'Budget',
    type: 'currency',
    showInList: false,
    order: 1,
  },
  {
    ...base,
    id: '1',
    resource: 'leads',
    key: 'tier',
    label: 'Tier',
    type: 'select',
    showInList: true,
    order: 0,
  },
  {
    ...base,
    id: '3',
    resource: 'companies',
    key: 'renewal',
    label: 'Renewal',
    type: 'date',
    showInList: true,
    order: 0,
  },
  {
    ...base,
    id: '4',
    resource: 'leads',
    key: 'region',
    label: 'Région',
    type: 'text',
    showInList: false,
    order: 2,
  },
];
const byKey = new Map(fields.filter((f) => f.resource === 'leads').map((f) => [f.key, f]));

describe('columnChoices', () => {
  it('lists built-ins in order, then the resource’s custom fields in field order', () => {
    const choices = columnChoices('leads', fields);
    expect(choices.map((c) => c.key)).toEqual([
      ...LIST_COLUMNS.leads.map((c) => c.key),
      'cf.tier',
      'cf.budget',
      'cf.region',
    ]);
    expect(choices[0]).toMatchObject({ key: 'name', locked: true, custom: false });
    expect(choices.find((c) => c.key === 'cf.tier')).toMatchObject({ label: 'Tier', custom: true });
  });
});

describe('resolveColumn', () => {
  it('gives built-ins their sort and alignment', () => {
    expect(resolveColumn('leads', 'value', byKey)).toMatchObject({
      sort: 'value',
      align: 'right',
      firstDir: 'desc',
    });
    expect(resolveColumn('leads', 'company', byKey)).toMatchObject({ sort: 'companyName', firstDir: 'asc' });
    expect(resolveColumn('leads', 'owner', byKey)?.sort).toBeUndefined();
  });

  it('sorts custom fields as cf.<key> only when their type sorts', () => {
    expect(resolveColumn('leads', 'cf.budget', byKey)).toMatchObject({
      label: 'Budget',
      sort: 'cf.budget',
      align: 'right',
      firstDir: 'desc',
    });
    expect(resolveColumn('leads', 'cf.region', byKey)).toMatchObject({ sort: 'cf.region', firstDir: 'asc' });
    expect(resolveColumn('leads', 'cf.tier', byKey)?.sort).toBeUndefined();
  });

  it('is null for columns that no longer exist', () => {
    expect(resolveColumn('leads', 'cf.gone', byKey)).toBeNull();
    expect(resolveColumn('leads', 'industry', byKey)).toBeNull();
  });
});

describe('editing a layout', () => {
  const cols = ['name', 'status', 'cf.tier', 'value'];

  it('shows a column at the end and hides one, never the locked column', () => {
    expect(toggleColumn('leads', cols, 'email', true)).toEqual([...cols, 'email']);
    expect(toggleColumn('leads', cols, 'status', false)).toEqual(['name', 'cf.tier', 'value']);
    expect(toggleColumn('leads', cols, 'name', false)).toEqual(cols);
    expect(toggleColumn('leads', cols, 'value', true)).toEqual(cols);
  });

  it('puts the locked column first and drops duplicates', () => {
    expect(toggleColumn('leads', ['status', 'name', 'status'], 'email', true)).toEqual([
      'name',
      'status',
      'email',
    ]);
  });

  it('stops at the column limit', () => {
    const full = ['name', ...Array.from({ length: LIST_LAYOUT_MAX_COLUMNS - 1 }, (_, i) => `cf.f${i}`)];
    expect(toggleColumn('leads', full, 'email', true)).toHaveLength(LIST_LAYOUT_MAX_COLUMNS);
  });

  it('moves columns up and down among the movable ones', () => {
    expect(moveColumn('leads', cols, 'value', -1)).toEqual(['name', 'status', 'value', 'cf.tier']);
    expect(moveColumn('leads', cols, 'status', 1)).toEqual(['name', 'cf.tier', 'status', 'value']);
    // Nothing moves above the locked column or past the end.
    expect(moveColumn('leads', cols, 'status', -1)).toEqual(cols);
    expect(moveColumn('leads', cols, 'value', 1)).toEqual(cols);
    expect(moveColumn('leads', cols, 'email', 1)).toEqual(cols);
  });

  it('rebuilds the layout after a drag', () => {
    expect(reorderColumns('leads', ['value', 'status'])).toEqual(['name', 'value', 'status']);
  });

  it('recognises the default layout', () => {
    const defaults = [...LIST_COLUMNS.leads.filter((c) => c.defaultVisible).map((c) => c.key), 'cf.tier'];
    expect(isDefaultColumns('leads', defaults, fields)).toBe(true);
    expect(isDefaultColumns('leads', defaults.slice(0, -1), fields)).toBe(false);
  });

  it('searches labels ignoring case and accents', () => {
    const choices = columnChoices('leads', fields);
    expect(searchChoices(choices, 'REGION').map((c) => c.key)).toEqual(['cf.region']);
    expect(searchChoices(choices, '  ')).toHaveLength(choices.length);
  });
});
