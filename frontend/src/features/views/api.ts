import type { DataResource, SavedViewCreateInput, SavedViewDTO, SavedViewUpdateInput } from '@rankone/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/client';

export const viewKeys = {
  all: ['views'] as const,
  list: (resource: DataResource) => ['views', resource] as const,
};

/** The caller's saved views for a list, then the workspace's shared ones. */
export function useSavedViews(resource: DataResource) {
  return useQuery({
    queryKey: viewKeys.list(resource),
    queryFn: ({ signal }) => api.get<SavedViewDTO[]>('/views', { resource }, { signal }),
    staleTime: 60_000,
  });
}

function useInvalidate() {
  const qc = useQueryClient();
  return (resource: DataResource) => void qc.invalidateQueries({ queryKey: viewKeys.list(resource) });
}

type MutationHandlers<T, V = unknown> = {
  onError?: (error: Error) => void;
  onSuccess?: (data: T, variables: V) => void;
};

export function useCreateView(handlers: MutationHandlers<SavedViewDTO, SavedViewCreateInput> = {}) {
  const qc = useQueryClient();
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: SavedViewCreateInput) => api.post<SavedViewDTO>('/views', input),
    onSuccess: (view, input) => {
      qc.setQueryData<SavedViewDTO[]>(viewKeys.list(view.resource), (old) => (old ? [...old, view] : [view]));
      invalidate(view.resource);
      handlers.onSuccess?.(view, input);
    },
    onError: handlers.onError,
  });
}

export function useUpdateView(handlers: MutationHandlers<SavedViewDTO, SavedViewUpdateInput> = {}) {
  const qc = useQueryClient();
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, ...patch }: SavedViewUpdateInput & { id: string }) =>
      api.patch<SavedViewDTO>(`/views/${id}`, patch),
    onSuccess: (view, { id: _id, ...patch }) => {
      qc.setQueryData<SavedViewDTO[]>(viewKeys.list(view.resource), (old) =>
        old?.map((v) => (v.id === view.id ? view : v)),
      );
      invalidate(view.resource);
      handlers.onSuccess?.(view, patch);
    },
    onError: handlers.onError,
  });
}

export function useDeleteView() {
  const qc = useQueryClient();
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (view: SavedViewDTO) => api.del(`/views/${view.id}`).then(() => view),
    onSuccess: (view) => {
      qc.setQueryData<SavedViewDTO[]>(viewKeys.list(view.resource), (old) =>
        old?.filter((v) => v.id !== view.id),
      );
      invalidate(view.resource);
    },
  });
}
