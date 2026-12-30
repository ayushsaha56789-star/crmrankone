import { COMPANY_SIZES, COMPANY_SORT_FIELDS } from '@rankone/shared';
import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { useCustomFields } from '@/features/custom-fields/api';
import {
  cleanCfFilters,
  groupCfFilters,
  readCfParam,
  readSortBy,
} from '@/features/custom-fields/filter-utils';
import type { CompanyQuery } from './api';

export interface CompanyFilters {
  q: string;
  industry: string[];
  size: string[];
  ownerId: string[];
  /** Custom-field filters, each a formatCfFilter string. */
  cf: string[];
  sortBy: string;
  page: number;
  limit: number;
}

const PAGE_SIZES = [10, 25, 50, 100];
const DEFAULT_SORT = 'name:asc';

const csv = (value: string | null) =>
  value
    ? value
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

/** Company list filters live in the URL, like the lead list. */
export function useCompanyFilters() {
  const [params, setParams] = useSearchParams();
  const { data: fields } = useCustomFields('companies');

  const filters = useMemo<CompanyFilters>(() => {
    const limit = Number(params.get('limit'));
    const page = Number(params.get('page'));
    return {
      q: params.get('q') ?? '',
      industry: csv(params.get('industry')),
      size: csv(params.get('size')).filter((s) => (COMPANY_SIZES as readonly string[]).includes(s)),
      ownerId: csv(params.get('ownerId')),
      cf: cleanCfFilters(readCfParam(params.get('cf')), fields),
      sortBy: readSortBy(params.get('sortBy'), COMPANY_SORT_FIELDS, fields, DEFAULT_SORT),
      page: Number.isInteger(page) && page > 0 ? page : 1,
      limit: PAGE_SIZES.includes(limit) ? limit : 25,
    };
  }, [params, fields]);

  const update = useCallback(
    (patch: Partial<CompanyFilters>, options: { resetPage?: boolean } = {}) => {
      const resetPage = options.resetPage ?? !('page' in patch);
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [key, value] of Object.entries(patch)) {
            const str = Array.isArray(value) ? value.join(',') : String(value ?? '');
            const isDefault =
              str === '' ||
              (key === 'sortBy' && str === DEFAULT_SORT) ||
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
    (filters.industry.length ? 1 : 0) +
    (filters.size.length ? 1 : 0) +
    (filters.ownerId.length ? 1 : 0) +
    groupCfFilters(filters.cf).size;

  const listQuery: CompanyQuery = {
    q: filters.q || undefined,
    industry: filters.industry,
    size: filters.size,
    ownerId: filters.ownerId,
    cf: filters.cf,
    sortBy: filters.sortBy,
    page: filters.page,
    limit: filters.limit,
  };

  return { filters, update, clear, activeCount, listQuery, pageSizes: PAGE_SIZES };
}
