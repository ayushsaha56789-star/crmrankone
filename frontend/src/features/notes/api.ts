import type { NoteDTO, Paginated, RelatedType } from '@rankone/shared';
import { useInfiniteQuery, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { isApiError } from '@/lib/api';
import { api } from '@/lib/client';
import { RELATED_QUERY_ROOT } from '@/lib/related';

export const noteKeys = {
  all: ['notes'] as const,
  list: (parentType: RelatedType, parentId: string) => ['notes', parentType, parentId] as const,
};

export function useNotes(parentType: RelatedType, parentId: string) {
  return useInfiniteQuery({
    queryKey: noteKeys.list(parentType, parentId),
    queryFn: ({ signal, pageParam }) =>
      api.get<Paginated<NoteDTO>>('/notes', { parentType, parentId, page: pageParam, limit: 20 }, { signal }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
  });
}

/** Note mutations report their own errors (including field errors like "Write something first"). */
function toastNoteError(error: unknown) {
  if (isApiError(error) && error.status === 402) return; // the upgrade dialog handles it
  const field = isApiError(error) && error.fields ? Object.values(error.fields)[0]?.[0] : undefined;
  toast.error(field ?? (error instanceof Error ? error.message : 'Something went wrong'));
}

function invalidateNoteViews(qc: QueryClient, parentType: RelatedType, parentId: string) {
  void qc.invalidateQueries({ queryKey: noteKeys.list(parentType, parentId) });
  // A new note shows on the record's timeline and bumps its "last activity".
  void qc.invalidateQueries({ queryKey: [RELATED_QUERY_ROOT[parentType]] });
  void qc.invalidateQueries({ queryKey: ['dashboard'] });
}

export function useCreateNote(parentType: RelatedType, parentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { body: string; pinned?: boolean }) =>
      api.post<NoteDTO>('/notes', { parentType, parentId, ...body }),
    onSuccess: () => invalidateNoteViews(qc, parentType, parentId),
    onError: toastNoteError,
  });
}

export function useUpdateNote(parentType: RelatedType, parentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: { body?: string; pinned?: boolean } }) =>
      api.patch<NoteDTO>(`/notes/${id}`, body),
    onSuccess: () => void qc.invalidateQueries({ queryKey: noteKeys.list(parentType, parentId) }),
    onError: toastNoteError,
  });
}

export function useDeleteNote(parentType: RelatedType, parentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.del(`/notes/${id}`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: noteKeys.list(parentType, parentId) }),
    onError: toastNoteError,
  });
}
