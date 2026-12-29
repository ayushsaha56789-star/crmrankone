import { DATA_RESOURCE_LABELS, type DataResource } from '@rankone/shared';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { isApiError, type QueryValue } from '@/lib/api';
import { api } from '@/lib/client';
import { saveBlob } from '@/lib/download';

/** A list query without paging: exports cover every matching record. */
export function exportFilters(query: object): Record<string, QueryValue> {
  const out: Record<string, QueryValue> = {};
  for (const [key, value] of Object.entries(query as Record<string, QueryValue>)) {
    if (key === 'page' || key === 'limit' || value === undefined || value === null || value === '') continue;
    if (Array.isArray(value) && value.length === 0) continue;
    out[key] = value;
  }
  return out;
}

function localDate(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export const defaultExportName = (resource: DataResource, date = new Date()) =>
  `${DATA_RESOURCE_LABELS[resource].plural}-${localDate(date)}.csv`;

/** Downloads the list as CSV with the current filters. */
export function useExport(resource: DataResource) {
  const toastId = `export-${resource}`;
  const plural = DATA_RESOURCE_LABELS[resource].plural;
  return useMutation({
    mutationFn: async (filters: Record<string, QueryValue>) => {
      const { blob, filename } = await api.download(`/exports/${resource}`, filters);
      const name = filename ?? defaultExportName(resource);
      saveBlob(blob, name);
      return name;
    },
    onMutate: () => {
      toast.loading(`Preparing your ${plural} export…`, { id: toastId });
    },
    onSuccess: (name) => {
      toast.success('Export ready', { id: toastId, description: name });
    },
    onError: (error) => {
      // 402 opens the upgrade dialog (global handler); don't stack a toast on it.
      if (isApiError(error) && error.status === 402) toast.dismiss(toastId);
      else toast.error(error.message, { id: toastId });
    },
  });
}
