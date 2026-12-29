import { CONTACT_SORT_FIELDS } from '@rankone/shared';
import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import type { ContactQuery } from './api';

export interface ContactFilters {
  q: string;
  /** Company ids, or `none` for contacts without a company. */
  companyId: string[];
  ownerId: string[];
  tag: string[];
  sortBy: string;
  page: number;
  limit: number;
}

const PAGE_SIZES = [10, 25, 50, 100];
export const CONTACT_DEFAULT_SORT = 'createdAt:desc';
const SORT_RE = new RegExp(`^(${CONTACT_SORT_FIELDS.join('|')}):(asc|desc)$`);

const csv = (value: string | null) =>
  value
    ? value
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

/** Contact list filters live in the URL (shareable, back-button friendly, saved views). */
export function useContactFilters() {
  const [params, setParams] = useSearchParams();

  const filters = useMemo<ContactFilters>(() => {
    const limit = Number(params.get('limit'));
    const page = Number(params.get('page'));
    const sortBy = params.get('sortBy') ?? '';
    return {
      q: params.get('q') ?? '',
      companyId: csv(params.get('companyId')),
      ownerId: csv(params.get('ownerId')),
      tag: csv(params.get('tag')),
      sortBy: SORT_RE.test(sortBy) ? sortBy : CONTACT_DEFAULT_SORT,
      page: Number.isInteger(page) && page > 0 ? page : 1,
      limit: PAGE_SIZES.includes(limit) ? limit : 25,
    };
  }, [params]);

  const update = useCallback(
    (patch: Partial<ContactFilters>, options: { resetPage?: boolean } = {}) => {
      const resetPage = options.resetPage ?? !('page' in patch);
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [key, value] of Object.entries(patch)) {
            const str = Array.isArray(value) ? value.join(',') : String(value ?? '');
            const isDefault =
              str === '' ||
              (key === 'sortBy' && str === CONTACT_DEFAULT_SORT) ||
              (key === 'page' && str === '1') ||
              (key === 'limit' && str === '25');
            if (isDefault) next.delete(key);
            else next.set(key, str);
          }
          if (resetPage) next.delete('page');
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  const clear = useCallback(() => setParams(new URLSearchParams(), { replace: true }), [setParams]);

  const activeCount =
    (filters.companyId.length ? 1 : 0) + (filters.ownerId.length ? 1 : 0) + (filters.tag.length ? 1 : 0);

  const listQuery: ContactQuery = {
    q: filters.q || undefined,
    companyId: filters.companyId,
    ownerId: filters.ownerId,
    tag: filters.tag,
    sortBy: filters.sortBy,
    page: filters.page,
    limit: filters.limit,
  };

  return { filters, update, clear, activeCount, listQuery, pageSizes: PAGE_SIZES };
}
