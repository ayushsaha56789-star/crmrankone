import type { ActivityDTO, ContactDTO, Paginated } from '@rankone/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { QueryValue } from '@/lib/api';
import { api } from '@/lib/client';
import { forgetRecent } from '@/lib/recent-store';

export type ContactQuery = Record<string, QueryValue>;

export const contactKeys = {
  all: ['contacts'] as const,
  list: (params: ContactQuery) => ['contacts', 'list', params] as const,
  detail: (id: string) => ['contacts', 'detail', id] as const,
  activity: (id: string) => ['contacts', 'activity', id] as const,
  tags: ['contacts', 'tags'] as const,
  search: (q: string) => ['contacts', 'search', q] as const,
};

export function useContacts(params: ContactQuery, enabled = true) {
  return useQuery({
    queryKey: contactKeys.list(params),
    queryFn: ({ signal }) => api.get<Paginated<ContactDTO>>('/contacts', params, { signal }),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** Typeahead search for pickers (task "related to"). */
export function useContactSearch(q: string, enabled = true) {
  return useQuery({
    queryKey: contactKeys.search(q),
    queryFn: ({ signal }) =>
      api.get<Paginated<ContactDTO>>(
        '/contacts',
        { q: q || undefined, limit: 5, sortBy: q ? 'firstName:asc' : 'updatedAt:desc' },
        { signal },
      ),
    placeholderData: keepPreviousData,
    staleTime: 15_000,
    enabled,
  });
}

export function useContact(id: string | undefined) {
  return useQuery({
    queryKey: contactKeys.detail(id ?? ''),
    queryFn: ({ signal }) => api.get<ContactDTO>(`/contacts/${id}`, undefined, { signal }),
    enabled: Boolean(id),
  });
}

export function useContactActivity(id: string | undefined) {
  return useQuery({
    queryKey: contactKeys.activity(id ?? ''),
    queryFn: ({ signal }) => api.get<ActivityDTO[]>(`/contacts/${id}/activity`, undefined, { signal }),
    enabled: Boolean(id),
  });
}

export function useContactTags(enabled = true) {
  return useQuery({
    queryKey: contactKeys.tags,
    queryFn: ({ signal }) => api.get<string[]>('/contacts/tags', undefined, { signal }),
    staleTime: 60_000,
    enabled,
  });
}

function useInvalidateContacts() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: contactKeys.all });
    // Companies show how many contacts they have; search and the dashboard feed list contacts too.
    void qc.invalidateQueries({ queryKey: ['companies'] });
    void qc.invalidateQueries({ queryKey: ['search'] });
    void qc.invalidateQueries({ queryKey: ['dashboard'] });
  };
}

/** Body is the parsed output of the shared contact schema. */
export type ContactPayload = Record<string, unknown>;

export function useCreateContact() {
  const invalidate = useInvalidateContacts();
  return useMutation({
    mutationFn: (body: ContactPayload) => api.post<ContactDTO>('/contacts', body),
    onSuccess: invalidate,
    // The form reports errors itself (inline field errors, e.g. a duplicate email).
    onError: () => undefined,
  });
}

export function useUpdateContact() {
  const qc = useQueryClient();
  const invalidate = useInvalidateContacts();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: ContactPayload }) =>
      api.patch<ContactDTO>(`/contacts/${id}`, body),
    onSuccess: (contact) => {
      qc.setQueryData(contactKeys.detail(contact.id), contact);
      invalidate();
    },
    onError: () => undefined, // reported by the caller
  });
}

export function useDeleteContact() {
  const qc = useQueryClient();
  const invalidate = useInvalidateContacts();
  return useMutation({
    mutationFn: (id: string) => api.del(`/contacts/${id}`),
    onSuccess: (_data, id) => {
      qc.removeQueries({ queryKey: contactKeys.detail(id) });
      forgetRecent('contact', id);
      // The contact's tasks and files go with it.
      void qc.invalidateQueries({ queryKey: ['tasks'] });
      void qc.invalidateQueries({ queryKey: ['files'] });
      invalidate();
    },
  });
}
