import type {
  ActivityDTO,
  BulkResult,
  DealBoardResponse,
  DealBulkInput,
  DealDashboard,
  DealDTO,
  DealMoveInput,
  DealStageDef,
  LeadConvertInput,
  LeadConvertResult,
  Paginated,
  PipelineCreateInput,
  PipelineDTO,
  PipelineUpdateInput,
} from '@rankone/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { QueryValue } from '@/lib/api';
import { api } from '@/lib/client';
import { forgetRecent } from '@/lib/recent-store';

export type DealQuery = Record<string, QueryValue>;

export const dealKeys = {
  all: ['deals'] as const,
  list: (params: DealQuery) => ['deals', 'list', params] as const,
  board: (params: DealQuery) => ['deals', 'board', params] as const,
  detail: (id: string) => ['deals', 'detail', id] as const,
  activity: (id: string) => ['deals', 'activity', id] as const,
  tags: ['deals', 'tags'] as const,
};

export const pipelineKeys = { all: ['pipelines'] as const };

export const dashboardKeys = { deals: ['dashboard', 'deals'] as const };

export function useDeals(params: DealQuery, enabled = true) {
  return useQuery({
    queryKey: dealKeys.list(params),
    queryFn: ({ signal }) => api.get<Paginated<DealDTO>>('/deals', params, { signal }),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useDealBoard(params: DealQuery, enabled = true) {
  return useQuery({
    queryKey: dealKeys.board(params),
    queryFn: ({ signal }) => api.get<DealBoardResponse>('/deals/board', params, { signal }),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useDeal(id: string | undefined) {
  return useQuery({
    queryKey: dealKeys.detail(id ?? ''),
    queryFn: ({ signal }) => api.get<DealDTO>(`/deals/${id}`, undefined, { signal }),
    enabled: Boolean(id),
  });
}

export function useDealActivity(id: string | undefined) {
  return useQuery({
    queryKey: dealKeys.activity(id ?? ''),
    queryFn: ({ signal }) => api.get<ActivityDTO[]>(`/deals/${id}/activity`, undefined, { signal }),
    enabled: Boolean(id),
  });
}

export function useDealTags(enabled = true) {
  return useQuery({
    queryKey: dealKeys.tags,
    queryFn: ({ signal }) => api.get<string[]>('/deals/tags', undefined, { signal }),
    staleTime: 60_000,
    enabled,
  });
}

export function useDealDashboard(enabled = true) {
  return useQuery({
    queryKey: dashboardKeys.deals,
    queryFn: ({ signal }) => api.get<DealDashboard>('/dashboard/deals', undefined, { signal }),
    staleTime: 30_000,
    enabled,
  });
}

/** Deals, their dashboard and goal progress all move together. */
export function useInvalidateDeals() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: dealKeys.all });
    void qc.invalidateQueries({ queryKey: pipelineKeys.all });
    void qc.invalidateQueries({ queryKey: ['dashboard'] });
    void qc.invalidateQueries({ queryKey: ['goals'] });
  };
}

/** Body is the parsed output of the shared deal schema. */
export type DealPayload = Record<string, unknown>;

export function useCreateDeal() {
  const invalidate = useInvalidateDeals();
  return useMutation({
    mutationFn: (body: DealPayload) => api.post<DealDTO>('/deals', body),
    onSuccess: invalidate,
  });
}

export function useUpdateDeal() {
  const qc = useQueryClient();
  const invalidate = useInvalidateDeals();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: DealPayload }) => api.patch<DealDTO>(`/deals/${id}`, body),
    onSuccess: (deal) => {
      qc.setQueryData(dealKeys.detail(deal.id), deal);
      invalidate();
    },
  });
}

export function useDeleteDeal() {
  const qc = useQueryClient();
  const invalidate = useInvalidateDeals();
  return useMutation({
    mutationFn: (id: string) => api.del(`/deals/${id}`),
    onSuccess: (_data, id) => {
      qc.removeQueries({ queryKey: dealKeys.detail(id) });
      forgetRecent('deal', id);
      invalidate();
    },
  });
}

export function useBulkDeals() {
  const invalidate = useInvalidateDeals();
  return useMutation({
    mutationFn: (body: DealBulkInput) => api.post<BulkResult>('/deals/bulk', body),
    onSuccess: (_data, body) => {
      if (body.action === 'delete') for (const id of body.ids) forgetRecent('deal', id);
      invalidate();
    },
  });
}

/** Board drag. The caller updates the board optimistically and invalidates when it settles. */
export function useMoveDeal() {
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: DealMoveInput }) =>
      api.patch<DealDTO>(`/deals/${id}/move`, body),
  });
}

export function useConvertLead() {
  const qc = useQueryClient();
  const invalidate = useInvalidateDeals();
  return useMutation({
    mutationFn: ({ leadId, body }: { leadId: string; body: LeadConvertInput }) =>
      api.post<LeadConvertResult>(`/leads/${leadId}/convert`, body),
    onSuccess: (result) => {
      qc.setQueryData(['leads', 'detail', result.lead.id], result.lead);
      qc.setQueryData(dealKeys.detail(result.deal.id), result.deal);
      invalidate();
      void qc.invalidateQueries({ queryKey: ['leads'] });
      void qc.invalidateQueries({ queryKey: ['companies'] });
      void qc.invalidateQueries({ queryKey: ['contacts'] });
    },
  });
}

// ── Pipelines ──────────────────────────────────────────────────────────────

export function usePipelines(enabled = true) {
  return useQuery({
    queryKey: pipelineKeys.all,
    queryFn: ({ signal }) => api.get<PipelineDTO[]>('/pipelines', undefined, { signal }),
    staleTime: 5 * 60_000,
    enabled,
  });
}

const FALLBACK_STAGE_COLOR = '#94a3b8';

/** Pipelines by id, and a stage lookup that never fails (removed stages get a readable label). */
export function usePipelineIndex(enabled = true) {
  const { data, isPending } = usePipelines(enabled);
  return useMemo(() => {
    const pipelines = data ?? [];
    const byId = new Map(pipelines.map((p) => [p.id, p]));
    const fallback = (key: string): DealStageDef => ({
      key,
      label: key.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()),
      probability: 0,
      color: FALLBACK_STAGE_COLOR,
      rotDays: null,
    });
    /** The stage in a pipeline, or (without one) the first pipeline that has the key. */
    const stage = (key: string, pipelineId?: string | null): DealStageDef => {
      const own = pipelineId ? byId.get(pipelineId)?.stages.find((s) => s.key === key) : undefined;
      if (own) return own;
      for (const p of pipelines) {
        const match = p.stages.find((s) => s.key === key);
        if (match) return match;
      }
      return fallback(key);
    };
    const defaultPipeline = pipelines.find((p) => p.isDefault) ?? pipelines[0] ?? null;
    return { pipelines, byId, stage, defaultPipeline, isPending };
  }, [data, isPending]);
}

function useInvalidatePipelines() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: pipelineKeys.all });
    void qc.invalidateQueries({ queryKey: dealKeys.all });
    void qc.invalidateQueries({ queryKey: ['dashboard'] });
  };
}

export function useCreatePipeline() {
  const invalidate = useInvalidatePipelines();
  return useMutation({
    mutationFn: (body: PipelineCreateInput) => api.post<PipelineDTO>('/pipelines', body),
    onSuccess: invalidate,
  });
}

export function useUpdatePipeline() {
  const invalidate = useInvalidatePipelines();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: PipelineUpdateInput }) =>
      api.patch<PipelineDTO>(`/pipelines/${id}`, body),
    onSuccess: invalidate,
  });
}

export function useDeletePipeline() {
  const invalidate = useInvalidatePipelines();
  return useMutation({
    mutationFn: (id: string) => api.del(`/pipelines/${id}`),
    onSuccess: invalidate,
  });
}
