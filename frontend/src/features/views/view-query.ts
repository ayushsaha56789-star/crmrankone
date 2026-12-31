import type { DataResource } from '@rankone/shared';

/**
 * Params that aren't filters: paging, page size and the list/board mode.
 * A view stores filters and sort only, so it applies the same in either mode.
 */
const NOT_FILTERS = new Set(['page', 'limit', 'view']);

/** Values each list leaves out of the URL because they're its defaults. */
const DEFAULTS: Record<DataResource, Record<string, string>> = {
  leads: { sortBy: 'createdAt:desc' },
  companies: { sortBy: 'name:asc' },
  contacts: { sortBy: 'createdAt:desc' },
  deals: { sortBy: 'createdAt:desc' },
};

/** Single values that may legitimately contain commas (everything else is a comma list). */
const SCALARS = new Set(['q', 'sortBy', 'createdFrom', 'createdTo', 'closeFrom', 'closeTo']);

/**
 * Canonical form of a list's filter query: no paging or mode params, no
 * defaults, keys sorted, comma lists de-duplicated and sorted. Two queries that
 * show the same records produce the same string.
 */
export function normalizeViewQuery(input: string | URLSearchParams, resource: DataResource): string {
  const source = typeof input === 'string' ? new URLSearchParams(input.replace(/^\?/, '')) : input;
  const defaults = DEFAULTS[resource];
  const out = new Map<string, string>();
  for (const [key, raw] of source) {
    // The list pages read the first value of a repeated param (URLSearchParams.get).
    if (NOT_FILTERS.has(key) || out.has(key)) continue;
    const value = SCALARS.has(key)
      ? raw.trim().replace(/\s+/g, ' ')
      : [
          ...new Set(
            raw
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
          ),
        ]
          .sort()
          .join(',');
    if (!value || defaults[key] === value) continue;
    out.set(key, value);
  }
  const params = new URLSearchParams([...out.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  return params.toString();
}

/** True when the URL holds any filter (or a non-default sort) worth saving. */
export function hasViewFilters(params: URLSearchParams, resource: DataResource): boolean {
  return normalizeViewQuery(params, resource) !== '';
}

/** The URL after applying a view: its filters, keeping the current mode and page size. */
export function applyViewQuery(current: URLSearchParams, viewQuery: string): URLSearchParams {
  const next = new URLSearchParams(viewQuery.replace(/^\?/, ''));
  for (const key of NOT_FILTERS) next.delete(key);
  for (const key of ['view', 'limit']) {
    const value = current.get(key);
    if (value) next.set(key, value);
  }
  return next;
}
