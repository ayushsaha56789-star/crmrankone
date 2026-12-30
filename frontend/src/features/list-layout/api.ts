import { resolveListColumns, type DataResource, type ListLayoutDTO } from '@rankone/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useCustomFieldMap, useCustomFields } from '@/features/custom-fields/api';
import { api } from '@/lib/client';
import { resolveColumn, sameColumns, type ResolvedColumn } from './columns';

export const listLayoutKeys = {
  all: ['list-layouts'] as const,
  detail: (resource: DataResource) => ['list-layouts', resource] as const,
};

/** The caller's columns for one list. `columns` is null while they use the default. */
export function useListLayout(resource: DataResource) {
  return useQuery({
    queryKey: listLayoutKeys.detail(resource),
    queryFn: ({ signal }) => api.get<ListLayoutDTO>(`/list-layouts/${resource}`, undefined, { signal }),
    // Only this person changes it, and every change goes through the cache below.
    staleTime: 10 * 60_000,
  });
}

interface SaveVariables {
  columns: string[];
  /** What to roll back to on failure, when the cache already shows `columns` (debounced edits). */
  previous?: ListLayoutDTO;
}

type LayoutContext = { previous: ListLayoutDTO | undefined };

const failed = () =>
  toast.error("Couldn't save your columns", {
    id: 'list-layout-error',
    description: 'Your previous columns are back. Please try again.',
  });

/** Saves a layout. Shown at once, rolled back if the server says no. */
export function useSaveListLayout(resource: DataResource) {
  const qc = useQueryClient();
  const key = listLayoutKeys.detail(resource);
  return useMutation<ListLayoutDTO, Error, SaveVariables, LayoutContext>({
    mutationFn: ({ columns }) => api.put<ListLayoutDTO>(`/list-layouts/${resource}`, { columns }),
    // One request at a time per list, in the order they were made.
    scope: { id: `list-layout:${resource}` },
    onMutate: async ({ columns, previous }) => {
      const before = previous ?? qc.getQueryData<ListLayoutDTO>(key);
      await qc.cancelQueries({ queryKey: key });
      qc.setQueryData<ListLayoutDTO>(key, { resource, columns, updatedAt: before?.updatedAt ?? null });
      return { previous: before };
    },
    onSuccess: (layout, { columns }) => {
      // A newer edit may already be on screen; don't replace it with this older answer.
      const shown = qc.getQueryData<ListLayoutDTO>(key)?.columns;
      if (!shown || sameColumns(shown, columns)) qc.setQueryData(key, layout);
    },
    onError: (_error, _vars, context) => {
      qc.setQueryData(key, context?.previous);
      void qc.invalidateQueries({ queryKey: key });
      failed();
    },
  });
}

/** Goes back to the default columns (deletes the saved layout). */
export function useResetListLayout(resource: DataResource) {
  const qc = useQueryClient();
  const key = listLayoutKeys.detail(resource);
  return useMutation<void, Error, void, LayoutContext>({
    mutationFn: () => api.del(`/list-layouts/${resource}`),
    scope: { id: `list-layout:${resource}` },
    onMutate: async () => {
      const previous = qc.getQueryData<ListLayoutDTO>(key);
      await qc.cancelQueries({ queryKey: key });
      qc.setQueryData<ListLayoutDTO>(key, { resource, columns: null, updatedAt: null });
      return { previous };
    },
    onError: (_error, _vars, context) => {
      qc.setQueryData(key, context?.previous);
      void qc.invalidateQueries({ queryKey: key });
      failed();
    },
  });
}

export type LayoutSaveState = 'idle' | 'saving' | 'saved';

/**
 * Edits for the Columns menu: each change shows in the table at once and is
 * saved after a short pause, so dragging or ticking several boxes sends one
 * request. `flush` saves straight away (the menu calls it on close); a pending
 * change is also saved if the page unmounts.
 */
export function useListLayoutEditor(resource: DataResource, delay = 700) {
  const qc = useQueryClient();
  const save = useSaveListLayout(resource);
  const reset = useResetListLayout(resource);
  const pending = useRef<{
    base: ListLayoutDTO | undefined;
    columns: string[];
    timer: ReturnType<typeof setTimeout>;
  } | null>(null);
  const [dirty, setDirty] = useState(false);
  const mutate = useRef(save.mutate);
  useEffect(() => {
    mutate.current = save.mutate;
  });

  const flush = useCallback(() => {
    const p = pending.current;
    if (!p) return;
    clearTimeout(p.timer);
    pending.current = null;
    setDirty(false);
    mutate.current({ columns: p.columns, previous: p.base });
  }, []);

  const setColumns = useCallback(
    (columns: string[]) => {
      const key = listLayoutKeys.detail(resource);
      const current = qc.getQueryData<ListLayoutDTO>(key);
      const base = pending.current ? pending.current.base : current;
      if (pending.current) clearTimeout(pending.current.timer);
      void qc.cancelQueries({ queryKey: key });
      qc.setQueryData<ListLayoutDTO>(key, { resource, columns, updatedAt: current?.updatedAt ?? null });
      pending.current = { base, columns, timer: setTimeout(flush, delay) };
      setDirty(true);
    },
    [qc, resource, delay, flush],
  );

  const resetLayout = useCallback(() => {
    if (pending.current) {
      clearTimeout(pending.current.timer);
      pending.current = null;
      setDirty(false);
    }
    reset.mutate();
  }, [reset]);

  // Leaving the page (or closing the tab) with an unsaved change still saves it.
  useEffect(() => {
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [flush]);

  const busy = dirty || save.isPending || reset.isPending;
  const [state, setState] = useState<LayoutSaveState>('idle');
  const [wasBusy, setWasBusy] = useState(busy);
  if (busy !== wasBusy) {
    setWasBusy(busy);
    setState(busy ? 'saving' : save.isError || reset.isError ? 'idle' : 'saved');
  }
  useEffect(() => {
    if (state !== 'saved') return;
    const id = setTimeout(() => setState('idle'), 1600);
    return () => clearTimeout(id);
  }, [state]);

  return { setColumns, flush, reset: resetLayout, state };
}

/**
 * The columns a list renders, in order: the saved layout (or the default),
 * without deleted fields, locked column first. `ready` turns true once the
 * layout and the field definitions are known, so tables don't flash defaults.
 */
export function useListColumns(resource: DataResource): { columns: ResolvedColumn[]; ready: boolean } {
  const layout = useListLayout(resource);
  const fields = useCustomFields(resource);
  const fieldMap = useCustomFieldMap(resource);
  const saved = layout.data?.columns ?? null;
  const defs = fields.data;
  const columns = useMemo(
    () =>
      resolveListColumns(resource, saved, defs ?? [])
        .map((key) => resolveColumn(resource, key, fieldMap))
        .filter((c): c is ResolvedColumn => c !== null),
    [resource, saved, defs, fieldMap],
  );
  // A failed request (e.g. an older API) falls back to the defaults rather than blocking the list.
  const ready = !layout.isPending && !fields.isPending;
  return { columns, ready };
}
