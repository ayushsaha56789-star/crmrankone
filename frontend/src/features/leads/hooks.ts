import { DEFAULT_LEAD_STATUSES, type LeadStatusDef } from '@rankone/shared';
import { useMemo } from 'react';
import { useAuth } from '@/lib/auth-store';

const FALLBACK_COLOR = '#8a8a9b';

/** The workspace's lead statuses (ordered) plus a safe lookup for unknown keys. */
export function useLeadStatuses() {
  const statuses = useAuth((s) => s.me?.organization.leadStatuses) ?? DEFAULT_LEAD_STATUSES;
  return useMemo(() => {
    const map = new Map(statuses.map((s) => [s.key, s]));
    const get = (key: string): LeadStatusDef =>
      map.get(key) ?? { key, label: key.replace(/_/g, ' '), color: FALLBACK_COLOR, category: 'open' };
    const firstOpen = statuses.find((s) => s.category === 'open')?.key ?? statuses[0]?.key ?? 'new';
    return { statuses, get, firstOpen };
  }, [statuses]);
}

export function useCurrency(): string {
  return useAuth((s) => s.me?.organization.currency) ?? 'USD';
}
