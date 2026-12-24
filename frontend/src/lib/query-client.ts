import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { errorToastId, isApiError } from './api';
import { useUpgrade } from './upgrade-store';

function openUpgradeIfQuota(error: unknown): boolean {
  if (isApiError(error) && error.status === 402) {
    useUpgrade.getState().show(error);
    return true;
  }
  return false;
}

export const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (error) => {
      openUpgradeIfQuota(error);
    },
  }),
  mutationCache: new MutationCache({
    onError: (error, _variables, _context, mutation) => {
      if (openUpgradeIfQuota(error)) return;
      // Mutations with their own onError handle feedback themselves (e.g. field errors in forms).
      if (mutation.options.onError) return;
      if (isApiError(error) && error.code === 'VALIDATION_ERROR') return;
      toast.error(error instanceof Error ? error.message : 'Something went wrong', {
        id: errorToastId(error),
      });
    },
  }),
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      retry: (failureCount, error) => {
        if (isApiError(error) && (error.status === 0 || error.status >= 500)) return failureCount < 2;
        return false;
      },
    },
  },
});
