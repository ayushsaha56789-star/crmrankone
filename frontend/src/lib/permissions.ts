import type { MeResponse, Permission } from '@rankone/shared';

type PermissionSource = Pick<MeResponse, 'permissions'> | null | undefined;

/** True when the user holds every listed permission. */
export function hasPermission(me: PermissionSource, ...required: Permission[]): boolean {
  if (!me) return false;
  if (required.length === 0) return true;
  const granted = new Set(me.permissions);
  return required.every((p) => granted.has(p));
}

/** True when the user holds at least one of the listed permissions. */
export function hasAnyPermission(me: PermissionSource, ...required: Permission[]): boolean {
  if (!me) return false;
  if (required.length === 0) return true;
  const granted = new Set(me.permissions);
  return required.some((p) => granted.has(p));
}
