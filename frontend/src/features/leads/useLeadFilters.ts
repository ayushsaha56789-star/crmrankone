import { LEAD_SORT_FIELDS } from '@rankone/shared';
import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { useCustomFields } from '@/features/custom-fields/api';
import {
  cleanCfFilters,
  groupCfFilters,
  readCfParam,
  readSortBy,
} from '@/features/custom-fields/filter-utils';
import type { LeadQuery } from './api';

export type LeadView = 'list' | 'board';

export interface LeadFilters {
  view: LeadView;
  q: string;
  status: string[];
  source: string[];
  ownerId: string[];
  tag: string[];
  createdFrom: string;
  createdTo: string;
  /** Custom-field filters, each a formatCfFilter string (`tier:in:gold|silver`). */
  cf: string[];
  sortBy: string;
  page: number;
  limit: number;
}

const PAGE_SIZES = [10, 25, 50, 100];
const DEFAULT_SORT = 'createdAt:desc';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const csv = (value: string | null) =>
  value
    ? value
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

/** Local-day boundaries as ISO datetimes, so "created to 12 Mar" includes all of 12 Mar. */
function dayStart(date: string): string {
  return new Date(`${date}T00:00:00`).toISOString();
}
function dayEnd(date: string): string {
  return new Date(`${date}T23:59:59.999`).toISOString();
}

/** All list/board filters live in the URL, so views are shareable and survive reloads. */
export function useLeadFilters() {
  const [params, setParams] = useSearchParams();
  const { data: fields } = useCustomFields('leads');

  const filters = useMemo<LeadFilters>(() => {
    const limit = Number(params.get('limit'));
    const page = Number(params.get('page'));
    const createdFrom = params.get('createdFrom') ?? '';
    const createdTo = params.get('createdTo') ?? '';
    return {
      view: params.get('view') === 'board' ? 'board' : 'list',
      q: params.get('q') ?? '',
      status: csv(params.get('status')),
      source: csv(params.get('source')),
      ownerId: csv(params.get('ownerId')),
      tag: csv(params.get('tag')),
      createdFrom: DATE_RE.test(createdFrom) ? createdFrom : '',
      createdTo: DATE_RE.test(createdTo) ? createdTo : '',
      cf: cleanCfFilters(readCfParam(params.get('cf')), fields),
      sortBy: readSortBy(params.get('sortBy'), LEAD_SORT_FIELDS, fields, DEFAULT_SORT),
      page: Number.isInteger(page) && page > 0 ? page : 1,
      limit: PAGE_SIZES.includes(limit) ? limit : 25,
    };
  }, [params, fields]);

  const update = useCallback(
    (patch: Partial<LeadFilters>, options: { resetPage?: boolean } = {}) => {
      const resetPage = options.resetPage ?? !('page' in patch);
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [key, value] of Object.entries(patch)) {
            const str = Array.isArray(value) ? value.join(',') : String(value ?? '');
            const isDefault =
              str === '' ||
              (key === 'view' && str === 'list') ||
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

  const clear = useCallback(() => {
    setParams(
      (prev) => {
        const next = new URLSearchParams();
        const view = prev.get('view');
        if (view) next.set('view', view);
        return next;
      },
      { replace: true },
    );
  }, [setParams]);

  const activeCount =
    (filters.status.length ? 1 : 0) +
    (filters.source.length ? 1 : 0) +
    (filters.ownerId.length ? 1 : 0) +
    (filters.tag.length ? 1 : 0) +
    (filters.createdFrom || filters.createdTo ? 1 : 0) +
    groupCfFilters(filters.cf).size;

  const shared: LeadQuery = {
    q: filters.q || undefined,
    source: filters.source,
    ownerId: filters.ownerId,
    tag: filters.tag,
    cf: filters.cf,
  };

  const listQuery: LeadQuery = {
    ...shared,
    page: filters.page,
    limit: filters.limit,
    sortBy: filters.sortBy,
    status: filters.status,
    createdFrom: filters.createdFrom ? dayStart(filters.createdFrom) : undefined,
    createdTo: filters.createdTo ? dayEnd(filters.createdTo) : undefined,
  };

  return { filters, update, clear, activeCount, listQuery, boardQuery: shared, pageSizes: PAGE_SIZES };
}
