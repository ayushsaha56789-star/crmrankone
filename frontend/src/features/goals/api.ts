import type { GoalCreateInput, GoalDTO, GoalUpdateInput } from '@rankone/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/client';

export const goalKeys = {
  all: ['goals'] as const,
  detail: (id: string) => ['goals', 'detail', id] as const,
};

/** Goals the signed-in user can see, with live progress. */
export function useGoals() {
  return useQuery({
    queryKey: goalKeys.all,
    queryFn: ({ signal }) => api.get<GoalDTO[]>('/goals', undefined, { signal }),
    staleTime: 30_000,
  });
}

const noop = () => undefined;

function useInvalidateGoals() {
  const qc = useQueryClient();
  return () => void qc.invalidateQueries({ queryKey: goalKeys.all });
}

export function useCreateGoal() {
  const invalidate = useInvalidateGoals();
  return useMutation({
    mutationFn: (body: GoalCreateInput) => api.post<GoalDTO>('/goals', body),
    onSuccess: invalidate,
    // The goal form shows its own errors (inline, or as a toast).
    onError: noop,
  });
}

export function useUpdateGoal() {
  const invalidate = useInvalidateGoals();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: GoalUpdateInput }) =>
      api.patch<GoalDTO>(`/goals/${id}`, body),
    onSuccess: invalidate,
    onError: noop,
  });
}

export function useDeleteGoal() {
  const invalidate = useInvalidateGoals();
  return useMutation({
    mutationFn: (id: string) => api.del(`/goals/${id}`),
    onSuccess: invalidate,
  });
}
