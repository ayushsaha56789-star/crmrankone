import { DEAL_SORT_FIELDS, DEAL_STATUSES, type DealStatus } from '@rankone/shared';
import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { useCustomFields } from '@/features/custom-fields/api';
import {
  cleanCfFilters,
  groupCfFilters,
  readCfParam,
  readSortBy,
} from '@/features/custom-fields/filter-utils';
import type { DealQuery } from './api';

export type DealView = 'list' | 'board';

export interface DealFilters {
  view: DealView;
  q: string;
  /** Empty: every pipeline in the list, the default one on the board. */
  pipelineId: string;
  stage: string[];
  status: DealStatus[];
  ownerId: string[];
  tag: string[];
  /** Deals of one record (from "See all deals" on a company, contact or lead page). */
  companyId: string;
  contactId: string;
  leadId: string;
  closeFrom: string;
  closeTo: string;
  cf: string[];
  sortBy: string;
  page: number;
  limit: number;
}

const PAGE_SIZES = [10, 25, 50, 100];
const DEFAULT_SORT = 'createdAt:desc';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const OBJECT_ID = /^[a-f\d]{24}$/i;

const csv = (value: string | null) =>
  value
    ? value
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

const isStatus = (v: string): v is DealStatus => (DEAL_STATUSES as readonly string[]).includes(v);

/** Deal list and board filters, kept in the URL so views are shareable and survive reloads. */
export function useDealFilters() {
  const [params, setParams] = useSearchParams();
  const { data: fields } = useCustomFields('deals');

  const filters = useMemo<DealFilters>(() => {
    const limit = Number(params.get('limit'));
    const page = Number(params.get('page'));
    const closeFrom = params.get('closeFrom') ?? '';
    const closeTo = params.get('closeTo') ?? '';
    const pipelineId = params.get('pipelineId') ?? '';
    const id = (key: string) => {
      const value = params.get(key) ?? '';
      return OBJECT_ID.test(value) ? value : '';
    };
    return {
      view: params.get('view') === 'board' ? 'board' : 'list',
      q: params.get('q') ?? '',
      pipelineId: OBJECT_ID.test(pipelineId) ? pipelineId : '',
      stage: csv(params.get('stage')),
      status: csv(params.get('status')).filter(isStatus),
      ownerId: csv(params.get('ownerId')),
      tag: csv(params.get('tag')),
      companyId: id('companyId'),
      contactId: id('contactId'),
      leadId: id('leadId'),
      closeFrom: DATE_RE.test(closeFrom) ? closeFrom : '',
      closeTo: DATE_RE.test(closeTo) ? closeTo : '',
      cf: cleanCfFilters(readCfParam(params.get('cf')), fields),
      sortBy: readSortBy(params.get('sortBy'), DEAL_SORT_FIELDS, fields, DEFAULT_SORT),
      page: Number.isInteger(page) && page > 0 ? page : 1,
      limit: PAGE_SIZES.includes(limit) ? limit : 25,
    };
  }, [params, fields]);

  const update = useCallback(
    (patch: Partial<DealFilters>, options: { resetPage?: boolean } = {}) => {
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
          // Stages belong to a pipeline: switching pipelines drops the stage filter.
          if ('pipelineId' in patch && !('stage' in patch)) next.delete('stage');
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
        for (const key of ['view', 'pipelineId']) {
          const value = prev.get(key);
          if (value) next.set(key, value);
        }
        return next;
      },
      { replace: true },
    );
  }, [setParams]);

  const activeCount =
    (filters.stage.length ? 1 : 0) +
    (filters.status.length ? 1 : 0) +
    (filters.ownerId.length ? 1 : 0) +
    (filters.tag.length ? 1 : 0) +
    (filters.companyId || filters.contactId || filters.leadId ? 1 : 0) +
    (filters.closeFrom || filters.closeTo ? 1 : 0) +
    groupCfFilters(filters.cf).size;

  const shared: DealQuery = {
    q: filters.q || undefined,
    pipelineId: filters.pipelineId || undefined,
    ownerId: filters.ownerId,
    tag: filters.tag,
    closeFrom: filters.closeFrom || undefined,
    closeTo: filters.closeTo || undefined,
    cf: filters.cf,
  };

  const listQuery: DealQuery = {
    ...shared,
    page: filters.page,
    limit: filters.limit,
    sortBy: filters.sortBy,
    stage: filters.stage,
    status: filters.status,
    // The board shows a whole pipeline, so these narrow the list only.
    companyId: filters.companyId || undefined,
    contactId: filters.contactId || undefined,
    leadId: filters.leadId || undefined,
  };

  return { filters, update, clear, activeCount, listQuery, boardQuery: shared, pageSizes: PAGE_SIZES };
}
