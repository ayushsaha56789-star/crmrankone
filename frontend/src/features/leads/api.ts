import type {
  ActivityDTO,
  BulkResult,
  LeadBoardResponse,
  LeadBulkInput,
  LeadDTO,
  LeadMoveInput,
  Paginated,
} from '@rankone/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { QueryValue } from '@/lib/api';
import { api } from '@/lib/client';
import { forgetRecent } from '@/lib/recent-store';

export type LeadQuery = Record<string, QueryValue>;

export const leadKeys = {
  all: ['leads'] as const,
  list: (params: LeadQuery) => ['leads', 'list', params] as const,
  board: (params: LeadQuery) => ['leads', 'board', params] as const,
  detail: (id: string) => ['leads', 'detail', id] as const,
  activity: (id: string) => ['leads', 'activity', id] as const,
  tags: ['leads', 'tags'] as const,
};

export function useLeads(params: LeadQuery, enabled = true) {
  return useQuery({
    queryKey: leadKeys.list(params),
    queryFn: ({ signal }) => api.get<Paginated<LeadDTO>>('/leads', params, { signal }),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useLeadBoard(params: LeadQuery, enabled = true) {
  return useQuery({
    queryKey: leadKeys.board(params),
    queryFn: ({ signal }) => api.get<LeadBoardResponse>('/leads/board', params, { signal }),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useLead(id: string | undefined) {
  return useQuery({
    queryKey: leadKeys.detail(id ?? ''),
    queryFn: ({ signal }) => api.get<LeadDTO>(`/leads/${id}`, undefined, { signal }),
    enabled: Boolean(id),
  });
}

export function useLeadActivity(id: string | undefined) {
  return useQuery({
    queryKey: leadKeys.activity(id ?? ''),
    queryFn: ({ signal }) => api.get<ActivityDTO[]>(`/leads/${id}/activity`, undefined, { signal }),
    enabled: Boolean(id),
  });
}

export function useLeadTags(enabled = true) {
  return useQuery({
    queryKey: leadKeys.tags,
    queryFn: ({ signal }) => api.get<string[]>('/leads/tags', undefined, { signal }),
    staleTime: 60_000,
    enabled,
  });
}

function useInvalidateLeads() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: leadKeys.all });
    void qc.invalidateQueries({ queryKey: ['dashboard'] });
  };
}

/** Body is the parsed output of the shared lead schema. */
export type LeadPayload = Record<string, unknown>;

export function useCreateLead() {
  const invalidate = useInvalidateLeads();
  return useMutation({
    mutationFn: (body: LeadPayload) => api.post<LeadDTO>('/leads', body),
    onSuccess: invalidate,
  });
}

export function useUpdateLead() {
  const qc = useQueryClient();
  const invalidate = useInvalidateLeads();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: LeadPayload }) => api.patch<LeadDTO>(`/leads/${id}`, body),
    onSuccess: (lead) => {
      qc.setQueryData(leadKeys.detail(lead.id), lead);
      invalidate();
    },
  });
}

export function useDeleteLead() {
  const qc = useQueryClient();
  const invalidate = useInvalidateLeads();
  return useMutation({
    mutationFn: (id: string) => api.del(`/leads/${id}`),
    onSuccess: (_data, id) => {
      qc.removeQueries({ queryKey: leadKeys.detail(id) });
      forgetRecent('lead', id);
      invalidate();
    },
  });
}

export function useBulkLeads() {
  const invalidate = useInvalidateLeads();
  return useMutation({
    mutationFn: (body: LeadBulkInput) => api.post<BulkResult>('/leads/bulk', body),
    onSuccess: (_data, body) => {
      if (body.action === 'delete') for (const id of body.ids) forgetRecent('lead', id);
      invalidate();
    },
  });
}

export function useMoveLead() {
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: LeadMoveInput }) =>
      api.patch<LeadDTO>(`/leads/${id}/move`, body),
  });
}
