import type { Permission } from '@rankone/shared';
import { useAuth } from '@/lib/auth-store';
import { hasAnyPermission, hasPermission } from '@/lib/permissions';

/** True when the signed-in user holds every listed permission. */
export function usePermission(...required: Permission[]): boolean {
  const me = useAuth((s) => s.me);
  return hasPermission(me, ...required);
}

export function useAnyPermission(...required: Permission[]): boolean {
  const me = useAuth((s) => s.me);
  return hasAnyPermission(me, ...required);
}
