import type { FileDTO, FileUrlResponse, Paginated, RelatedType, StorageUsage } from '@rankone/shared';
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { toast } from 'sonner';
import { isApiError } from '@/lib/api';
import { api } from '@/lib/client';
import { RELATED_QUERY_ROOT } from '@/lib/related';

export const fileKeys = {
  all: ['files'] as const,
  list: (parentType: RelatedType, parentId: string) => ['files', 'list', parentType, parentId] as const,
  usage: ['files', 'usage'] as const,
};

const PAGE_SIZE = 50;

/**
 * Files on one record, newest first. Image thumbnails are signed URLs that
 * expire after 15 minutes, so the list goes stale well before that.
 */
export function useFiles(parentType: RelatedType, parentId: string) {
  return useInfiniteQuery({
    queryKey: fileKeys.list(parentType, parentId),
    queryFn: ({ signal, pageParam }) =>
      api.get<Paginated<FileDTO>>(
        '/files',
        { parentType, parentId, page: pageParam, limit: PAGE_SIZE },
        { signal },
      ),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
    staleTime: 5 * 60_000,
    refetchInterval: 10 * 60_000,
  });
}

export function useStorageUsage(enabled = true) {
  return useQuery({
    queryKey: fileKeys.usage,
    queryFn: ({ signal }) => api.get<StorageUsage>('/files/usage', undefined, { signal }),
    staleTime: 60_000,
    enabled,
  });
}

/** A short-lived signed link to the file's bytes (5 minutes). */
export function getFileUrl(id: string, disposition: 'attachment' | 'inline' = 'attachment') {
  return api.get<FileUrlResponse>(`/files/${id}/url`, { disposition });
}

export function uploadFile(
  parentType: RelatedType,
  parentId: string,
  file: File,
  options: { onProgress?: (fraction: number) => void; signal?: AbortSignal } = {},
): Promise<FileDTO> {
  const form = new FormData();
  form.append('file', file, file.name);
  return api.upload<FileDTO>('/files', form, {
    query: { parentType, parentId },
    onProgress: options.onProgress,
    signal: options.signal,
  });
}

/** After an upload, rename or delete: the list, the quota and the record's timeline change. */
export function invalidateFileViews(qc: QueryClient, parentType: RelatedType, parentId: string) {
  void qc.invalidateQueries({ queryKey: fileKeys.list(parentType, parentId) });
  void qc.invalidateQueries({ queryKey: fileKeys.usage });
  void qc.invalidateQueries({ queryKey: [RELATED_QUERY_ROOT[parentType], 'activity'] });
  void qc.invalidateQueries({ queryKey: ['search'] });
}

function toastFileError(error: unknown) {
  if (isApiError(error) && error.status === 402) return; // the upgrade dialog handles it
  const field = isApiError(error) && error.fields ? Object.values(error.fields)[0]?.[0] : undefined;
  toast.error(field ?? (error instanceof Error ? error.message : 'Something went wrong'));
}

export function useRenameFile(parentType: RelatedType, parentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) => api.patch<FileDTO>(`/files/${id}`, { name }),
    onSuccess: () => invalidateFileViews(qc, parentType, parentId),
    onError: toastFileError,
  });
}

export function useDeleteFile(parentType: RelatedType, parentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.del(`/files/${id}`),
    onSuccess: () => invalidateFileViews(qc, parentType, parentId),
    onError: toastFileError,
  });
}
