import { describe, expect, it } from 'vitest';
import { applyViewQuery, hasViewFilters, normalizeViewQuery } from './view-query';

describe('normalizeViewQuery', () => {
  it('sorts keys and comma lists, and drops duplicates', () => {
    expect(normalizeViewQuery('status=qualified,new,new&ownerId=b,a', 'leads')).toBe(
      'ownerId=a%2Cb&status=new%2Cqualified',
    );
  });

  it('treats the same filters in a different order as equal', () => {
    const a = normalizeViewQuery('?tag=vip,eu&q=acme&sortBy=value:desc', 'leads');
    const b = normalizeViewQuery(new URLSearchParams('sortBy=value:desc&q=acme&tag=eu,vip'), 'leads');
    expect(a).toBe(b);
  });

  it('ignores paging, page size and the list/board mode', () => {
    expect(normalizeViewQuery('page=3&limit=50&view=board&status=new', 'leads')).toBe('status=new');
    expect(normalizeViewQuery('page=2&limit=100', 'companies')).toBe('');
  });

  it('drops each list’s default sort and empty values', () => {
    expect(normalizeViewQuery('sortBy=createdAt:desc&status=', 'leads')).toBe('');
    expect(normalizeViewQuery('sortBy=name:asc', 'companies')).toBe('');
    expect(normalizeViewQuery('sortBy=createdAt:desc', 'companies')).toBe('sortBy=createdAt%3Adesc');
  });

  it('keeps commas inside the search text and collapses its spaces', () => {
    expect(normalizeViewQuery('q=  acme,  inc ', 'companies')).toBe('q=acme%2C+inc');
  });

  it('uses the first value of a repeated key, like the list pages do', () => {
    expect(normalizeViewQuery('status=new&status=lost', 'leads')).toBe('status=new');
  });
});

describe('hasViewFilters', () => {
  it('is false for a plain list (even in board mode) and true with filters', () => {
    expect(hasViewFilters(new URLSearchParams('view=board&page=2'), 'leads')).toBe(false);
    expect(hasViewFilters(new URLSearchParams('industry=SaaS'), 'companies')).toBe(true);
  });
});

describe('applyViewQuery', () => {
  it('replaces the filters but keeps the mode and page size, and starts at page 1', () => {
    const next = applyViewQuery(
      new URLSearchParams('view=board&limit=50&page=4&status=lost&q=old'),
      'status=new,qualified&sortBy=value:desc',
    );
    expect(Object.fromEntries(next)).toEqual({
      status: 'new,qualified',
      sortBy: 'value:desc',
      view: 'board',
      limit: '50',
    });
  });

  it('clears every filter for the "All" tab', () => {
    expect(applyViewQuery(new URLSearchParams('status=new&q=x'), '').toString()).toBe('');
  });

  it('never takes paging or mode from a stored view', () => {
    expect(applyViewQuery(new URLSearchParams(), 'page=9&view=board&tag=vip').toString()).toBe('tag=vip');
  });
});

describe('custom field filters in views', () => {
  const tier = 'tier:in:gold%7Csilver';
  const notes = 'notes:contains:a%2C%20b'; // "a, b" stays one filter: its comma is encoded

  it('keeps cf filters, sorted, and treats the same set in another order as equal', () => {
    const a = normalizeViewQuery(new URLSearchParams({ cf: `${tier},budget:gte:1000` }), 'leads');
    const b = normalizeViewQuery(new URLSearchParams({ cf: `budget:gte:1000,${tier},${tier}` }), 'leads');
    expect(a).toBe(b);
    expect(new URLSearchParams(a).get('cf')).toBe(`budget:gte:1000,${tier}`);
  });

  it('keeps a custom-field sort', () => {
    expect(new URLSearchParams(normalizeViewQuery('sortBy=cf.budget:desc', 'leads')).get('sortBy')).toBe(
      'cf.budget:desc',
    );
  });

  it('round-trips through a saved view without changing a filter', () => {
    const url = new URLSearchParams({
      cf: `${notes},newsletter:eq:true`,
      sortBy: 'cf.renewal:asc',
      page: '3',
    });
    const saved = normalizeViewQuery(url, 'contacts');
    const applied = applyViewQuery(new URLSearchParams('limit=50'), saved);
    expect(applied.get('cf')?.split(',').sort()).toEqual([notes, 'newsletter:eq:true'].sort());
    expect(applied.get('sortBy')).toBe('cf.renewal:asc');
    expect(applied.get('page')).toBeNull();
    expect(normalizeViewQuery(applied, 'contacts')).toBe(saved);
    expect(hasViewFilters(applied, 'contacts')).toBe(true);
  });
});
