import type { Paginated, TaskDTO, TaskSummary } from '@rankone/shared';
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { toast } from 'sonner';
import { usePermission } from '@/hooks/usePermission';
import type { QueryValue } from '@/lib/api';
import { api } from '@/lib/client';
import { endOfLocalDay, toDateInput } from '@/lib/dates';

export type TaskQuery = Record<string, QueryValue>;

export const taskKeys = {
  all: ['tasks'] as const,
  list: (params: TaskQuery) => ['tasks', 'list', params] as const,
  section: (params: TaskQuery) => ['tasks', 'section', params] as const,
  summary: (day: string) => ['tasks', 'summary', day] as const,
};

export function useTaskList(params: TaskQuery, enabled = true) {
  return useQuery({
    queryKey: taskKeys.list(params),
    queryFn: ({ signal }) => api.get<Paginated<TaskDTO>>('/tasks', params, { signal }),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** A paginated section of the tasks page ("Show more" loads the next page). */
export function useTaskSection(params: TaskQuery, enabled = true) {
  return useInfiniteQuery({
    queryKey: taskKeys.section(params),
    queryFn: ({ signal, pageParam }) =>
      api.get<Paginated<TaskDTO>>('/tasks', { ...params, page: pageParam }, { signal }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** Open tasks assigned to me, bucketed around my local "today". Polled for the sidebar badge. */
export function useTaskSummary() {
  const canView = usePermission('tasks:view');
  const dayEnd = endOfLocalDay();
  return useQuery({
    queryKey: taskKeys.summary(toDateInput(dayEnd)),
    queryFn: ({ signal }) =>
      api.get<TaskSummary>('/tasks/summary', { dayEnd: dayEnd.toISOString() }, { signal }),
    enabled: canView,
    refetchInterval: 60_000,
    staleTime: 20_000,
  });
}

/** Everything that shows tasks or their side effects (activity feeds, dashboard). */
function invalidateTaskViews(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: taskKeys.all });
  void qc.invalidateQueries({ queryKey: ['leads', 'activity'] });
  void qc.invalidateQueries({ queryKey: ['companies', 'activity'] });
  void qc.invalidateQueries({ queryKey: ['contacts', 'activity'] });
  void qc.invalidateQueries({ queryKey: ['dashboard'] });
}

type TaskCache = Paginated<TaskDTO> | InfiniteData<Paginated<TaskDTO>> | TaskSummary | undefined;

/** Applies a patch to a task in every cached list and section. */
function patchCachedTask(qc: QueryClient, id: string, patch: Partial<TaskDTO>) {
  const apply = (page: Paginated<TaskDTO>): Paginated<TaskDTO> => ({
    ...page,
    results: page.results.map((t) => (t.id === id ? { ...t, ...patch } : t)),
  });
  qc.setQueriesData<TaskCache>({ queryKey: taskKeys.all }, (data) => {
    if (!data || typeof data !== 'object') return data;
    if ('pages' in data) return { ...data, pages: data.pages.map(apply) };
    if ('results' in data) return apply(data);
    return data;
  });
}

/** Body is the parsed output of the shared task schema (or a subset for PATCH). */
export type TaskPayload = Record<string, unknown>;

export function useCreateTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: TaskPayload) => api.post<TaskDTO>('/tasks', body),
    onSuccess: () => invalidateTaskViews(qc),
  });
}

export function useUpdateTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: TaskPayload }) => api.patch<TaskDTO>(`/tasks/${id}`, body),
    onSuccess: (task) => {
      patchCachedTask(qc, task.id, task);
      invalidateTaskViews(qc);
    },
  });
}

/**
 * Complete / reopen with an optimistic update: the check animates instantly,
 * rolls back if the server refuses, and lists re-sort shortly after.
 */
export function useSetTaskStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ task, status }: { task: TaskDTO; status: TaskDTO['status'] }) =>
      api.patch<TaskDTO>(`/tasks/${task.id}`, { status }),
    onMutate: async ({ task, status }) => {
      await qc.cancelQueries({ queryKey: taskKeys.all });
      const snapshot = qc.getQueriesData<TaskCache>({ queryKey: taskKeys.all });
      patchCachedTask(qc, task.id, {
        status,
        completedAt: status === 'done' ? new Date().toISOString() : null,
      });
      return { snapshot };
    },
    onError: (error, _vars, context) => {
      context?.snapshot.forEach(([key, data]: [QueryKey, TaskCache]) => qc.setQueryData(key, data));
      toast.error(error instanceof Error ? error.message : "Couldn't update the task");
    },
    onSuccess: (task) => patchCachedTask(qc, task.id, task),
    onSettled: () => {
      // Give the check-off animation a moment before the task moves section.
      setTimeout(() => invalidateTaskViews(qc), 700);
    },
  });
}

export function useDeleteTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.del(`/tasks/${id}`),
    onSuccess: () => invalidateTaskViews(qc),
  });
}
