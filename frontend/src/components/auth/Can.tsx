import type { Permission } from '@rankone/shared';
import type { ReactNode } from 'react';
import { usePermission } from '@/hooks/usePermission';

/** Renders children only when the user holds every listed permission. */
export function Can({
  permission,
  children,
  fallback = null,
}: {
  permission: Permission | Permission[];
  children: ReactNode;
  fallback?: ReactNode;
}) {
  const list = Array.isArray(permission) ? permission : [permission];
  const allowed = usePermission(...list);
  return <>{allowed ? children : fallback}</>;
}
