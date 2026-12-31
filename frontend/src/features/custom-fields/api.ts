import type {
  CustomFieldCreateInput,
  CustomFieldDTO,
  CustomFieldUpdateInput,
  CustomFieldUsage,
  DataResource,
} from '@rankone/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { api } from '@/lib/client';

export const customFieldKeys = {
  all: ['custom-fields'] as const,
  usage: (id: string) => ['custom-fields', 'usage', id] as const,
};

const EMPTY: CustomFieldDTO[] = [];

/** Query keys of the records a resource's fields live on (their values change when a field does). */
const RECORD_KEYS: Record<DataResource, readonly string[]> = {
  leads: ['leads'],
  companies: ['companies'],
  contacts: ['contacts'],
  deals: ['deals'],
};

/**
 * Every custom field in the workspace, fetched once and shared by forms,
 * tables, filters and detail pages. Pass a resource to get only its fields
 * (ordered as the admin arranged them).
 */
export function useCustomFields(resource?: DataResource) {
  const select = useCallback(
    (all: CustomFieldDTO[]) => (resource ? all.filter((f) => f.resource === resource) : all),
    [resource],
  );
  return useQuery({
    queryKey: customFieldKeys.all,
    queryFn: ({ signal }) => api.get<CustomFieldDTO[]>('/custom-fields', undefined, { signal }),
    staleTime: 5 * 60_000,
    select,
  });
}

/** A resource's fields as a stable array ([] while loading). */
export function useCustomFieldList(resource: DataResource): CustomFieldDTO[] {
  return useCustomFields(resource).data ?? EMPTY;
}

/** A resource's fields by key, for rendering values and activity changes. */
export function useCustomFieldMap(resource: DataResource): Map<string, CustomFieldDTO> {
  const fields = useCustomFieldList(resource);
  return useMemo(() => new Map(fields.map((f) => [f.key, f])), [fields]);
}

/** How many records use a field (and each option); for delete and option-removal warnings. */
export function useCustomFieldUsage(id: string | null | undefined) {
  return useQuery({
    queryKey: customFieldKeys.usage(id ?? ''),
    queryFn: ({ signal }) => api.get<CustomFieldUsage>(`/custom-fields/${id}/usage`, undefined, { signal }),
    enabled: Boolean(id),
    staleTime: 10_000,
  });
}

function useInvalidate() {
  const qc = useQueryClient();
  return (resource?: DataResource) => {
    void qc.invalidateQueries({ queryKey: customFieldKeys.all });
    // Deleting a field or an option clears values on records, so refetch them too.
    if (resource) void qc.invalidateQueries({ queryKey: RECORD_KEYS[resource] });
  };
}

export function useCreateCustomField() {
  const qc = useQueryClient();
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: CustomFieldCreateInput) => api.post<CustomFieldDTO>('/custom-fields', input),
    onSuccess: (field) => {
      qc.setQueryData<CustomFieldDTO[]>(customFieldKeys.all, (old) => (old ? [...old, field] : [field]));
      invalidate();
    },
    onError: () => undefined, // reported inline by the field dialog (402s still open the upgrade dialog)
  });
}

export function useUpdateCustomField() {
  const qc = useQueryClient();
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: CustomFieldUpdateInput }) =>
      api.patch<CustomFieldDTO>(`/custom-fields/${id}`, body),
    onSuccess: (field, { body }) => {
      qc.setQueryData<CustomFieldDTO[]>(customFieldKeys.all, (old) =>
        old?.map((f) => (f.id === field.id ? field : f)),
      );
      invalidate(body.options ? field.resource : undefined);
    },
    onError: () => undefined, // reported inline by the field dialog
  });
}

export function useDeleteCustomField() {
  const qc = useQueryClient();
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (field: CustomFieldDTO) => api.del(`/custom-fields/${field.id}`).then(() => field),
    onSuccess: (field) => {
      qc.setQueryData<CustomFieldDTO[]>(customFieldKeys.all, (old) => old?.filter((f) => f.id !== field.id));
      // Its usage can't be fetched any more; drop it so the invalidation below doesn't refetch it (404).
      void qc.cancelQueries({ queryKey: customFieldKeys.usage(field.id) });
      qc.removeQueries({ queryKey: customFieldKeys.usage(field.id) });
      invalidate(field.resource);
    },
  });
}

/** Saves a new order (ids top to bottom). Applied optimistically, rolled back on error. */
export function useReorderCustomFields() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ resource, ids }: { resource: DataResource; ids: string[] }) =>
      api.put<CustomFieldDTO[]>('/custom-fields/order', { resource, ids }),
    onMutate: async ({ resource, ids }) => {
      await qc.cancelQueries({ queryKey: customFieldKeys.all });
      const previous = qc.getQueryData<CustomFieldDTO[]>(customFieldKeys.all);
      if (previous) {
        const position = new Map(ids.map((id, i) => [id, i]));
        const moved = (f: CustomFieldDTO) => f.resource === resource && position.has(f.id);
        // Sort only this resource's fields and put them back in the slots they held, so the other
        // resources keep their order (a comparator returning 0 across resources isn't a valid sort).
        const sorted = previous
          .filter(moved)
          .sort((a, b) => position.get(a.id)! - position.get(b.id)!)
          .map((f) => ({ ...f, order: position.get(f.id)! }));
        let next = 0;
        qc.setQueryData<CustomFieldDTO[]>(
          customFieldKeys.all,
          previous.map((f) => (moved(f) ? sorted[next++]! : f)),
        );
      }
      return { previous };
    },
    onError: (_error, _vars, context) => {
      if (context?.previous) qc.setQueryData(customFieldKeys.all, context.previous);
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: customFieldKeys.all }),
  });
}
