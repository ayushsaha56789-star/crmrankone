import type { ActivityDTO, CompanyDTO, Paginated } from '@rankone/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { QueryValue } from '@/lib/api';
import { api } from '@/lib/client';
import { forgetRecent } from '@/lib/recent-store';

export type CompanyQuery = Record<string, QueryValue>;

export const companyKeys = {
  all: ['companies'] as const,
  list: (params: CompanyQuery) => ['companies', 'list', params] as const,
  detail: (id: string) => ['companies', 'detail', id] as const,
  activity: (id: string) => ['companies', 'activity', id] as const,
  industries: ['companies', 'industries'] as const,
  search: (q: string) => ['companies', 'search', q] as const,
};

export function useCompanies(params: CompanyQuery, enabled = true) {
  return useQuery({
    queryKey: companyKeys.list(params),
    queryFn: ({ signal }) => api.get<Paginated<CompanyDTO>>('/companies', params, { signal }),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** Typeahead search for pickers (lead company field, task related record). */
export function useCompanySearch(q: string, enabled = true) {
  return useQuery({
    queryKey: companyKeys.search(q),
    queryFn: ({ signal }) =>
      api.get<Paginated<CompanyDTO>>(
        '/companies',
        { q: q || undefined, limit: 6, sortBy: q ? 'name:asc' : 'updatedAt:desc' },
        { signal },
      ),
    placeholderData: keepPreviousData,
    staleTime: 15_000,
    enabled,
  });
}

export function useCompany(id: string | undefined) {
  return useQuery({
    queryKey: companyKeys.detail(id ?? ''),
    queryFn: ({ signal }) => api.get<CompanyDTO>(`/companies/${id}`, undefined, { signal }),
    enabled: Boolean(id),
  });
}

export function useCompanyActivity(id: string | undefined) {
  return useQuery({
    queryKey: companyKeys.activity(id ?? ''),
    queryFn: ({ signal }) => api.get<ActivityDTO[]>(`/companies/${id}/activity`, undefined, { signal }),
    enabled: Boolean(id),
  });
}

export function useCompanyIndustries(enabled = true) {
  return useQuery({
    queryKey: companyKeys.industries,
    queryFn: ({ signal }) => api.get<string[]>('/companies/industries', undefined, { signal }),
    staleTime: 60_000,
    enabled,
  });
}

function useInvalidateCompanies() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: companyKeys.all });
    // Company names are mirrored onto leads, and companies show up on the dashboard feed.
    void qc.invalidateQueries({ queryKey: ['leads'] });
    void qc.invalidateQueries({ queryKey: ['dashboard'] });
  };
}

/** Body is the parsed output of the shared company schema. */
export type CompanyPayload = Record<string, unknown>;

export function useCreateCompany() {
  const invalidate = useInvalidateCompanies();
  return useMutation({
    mutationFn: (body: CompanyPayload) => api.post<CompanyDTO>('/companies', body),
    onSuccess: invalidate,
    // Callers report errors themselves (inline field errors, e.g. a duplicate domain).
    onError: () => undefined,
  });
}

export function useUpdateCompany() {
  const qc = useQueryClient();
  const invalidate = useInvalidateCompanies();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: CompanyPayload }) =>
      api.patch<CompanyDTO>(`/companies/${id}`, body),
    onSuccess: (company) => {
      qc.setQueryData(companyKeys.detail(company.id), company);
      invalidate();
    },
    onError: () => undefined, // reported inline by the form
  });
}

export function useDeleteCompany() {
  const qc = useQueryClient();
  const invalidate = useInvalidateCompanies();
  return useMutation({
    mutationFn: (id: string) => api.del(`/companies/${id}`),
    onSuccess: (_data, id) => {
      qc.removeQueries({ queryKey: companyKeys.detail(id) });
      forgetRecent('company', id);
      void qc.invalidateQueries({ queryKey: ['tasks'] });
      invalidate();
    },
  });
}
