import type { Permission } from '@rankone/shared';
import { ShieldX } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, Navigate, Outlet, useLocation, useSearchParams } from 'react-router';
import { buttonClasses } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { usePermission } from '@/hooks/usePermission';
import { useAuth } from '@/lib/auth-store';

/** Only signed-in users pass; others go to /login?next=<where they were>. */
export function RequireAuth() {
  const status = useAuth((s) => s.status);
  const location = useLocation();
  if (status === 'anonymous') {
    const next = `${location.pathname}${location.search}`;
    return <Navigate to={`/login?next=${encodeURIComponent(next)}`} replace />;
  }
  return <Outlet />;
}

/** Only allow same-site relative paths as post-login targets (blocks open redirects). */
export function safeNext(next: string | null): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return '/dashboard';
  return next;
}

/** Signed-in users skip the auth pages. */
export function GuestOnly() {
  const status = useAuth((s) => s.status);
  const [params] = useSearchParams();
  if (status === 'authenticated') return <Navigate to={safeNext(params.get('next'))} replace />;
  return <Outlet />;
}

export function NoAccess() {
  return (
    <EmptyState
      icon={<ShieldX />}
      title="You don't have access to this page"
      description="Your role doesn't include the permission this page needs. Ask a workspace admin if you think that's a mistake."
      action={
        <Link to="/dashboard" className={buttonClasses('secondary')}>
          Back to dashboard
        </Link>
      }
    />
  );
}

export function RequirePermission({
  permission,
  children,
}: {
  permission: Permission | Permission[];
  children: ReactNode;
}) {
  const list = Array.isArray(permission) ? permission : [permission];
  const allowed = usePermission(...list);
  return <>{allowed ? children : <NoAccess />}</>;
}
