import { PLAN_CATALOG, type Permission } from '@rankone/shared';
import {
  Building2,
  ChartColumn,
  ContactRound,
  Handshake,
  LayoutDashboard,
  Mail,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  SquareCheckBig,
  Target,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { NavLink, useLocation } from 'react-router';
import { Logo } from '@/components/brand/Logo';
import { Button } from '@/components/ui/button';
import { Tooltip } from '@/components/ui/menu';
import { useTaskSummary } from '@/features/tasks/api';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useAuth } from '@/lib/auth-store';
import { hasPermission } from '@/lib/permissions';
import { useUi } from '@/lib/ui-store';
import { cn } from '@/lib/utils';

interface NavItem {
  label: string;
  icon: LucideIcon;
  to?: string;
  permission?: Permission;
  soon?: boolean;
  /** Live count shown next to the label (or as a dot when collapsed). */
  badge?: { count: number; tone: 'danger' | 'primary'; label: string };
}

const MAIN_NAV: NavItem[] = [
  { label: 'Dashboard', icon: LayoutDashboard, to: '/dashboard' },
  { label: 'Leads', icon: Users, to: '/leads', permission: 'leads:view' },
  { label: 'Deals', icon: Handshake, to: '/deals', permission: 'deals:view' },
  { label: 'Companies', icon: Building2, to: '/companies', permission: 'companies:view' },
  { label: 'Contacts', icon: ContactRound, to: '/contacts', permission: 'contacts:view' },
  { label: 'Tasks', icon: SquareCheckBig, to: '/tasks', permission: 'tasks:view' },
  { label: 'Goals', icon: Target, to: '/goals' },
  { label: 'Campaigns', icon: Mail, soon: true },
  { label: 'Reports', icon: ChartColumn, soon: true },
];

const SPRING = { type: 'spring', stiffness: 420, damping: 40 } as const;

function NavEntry({
  item,
  collapsed,
  onNavigate,
}: {
  item: NavItem;
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  const location = useLocation();
  const Icon = item.icon;
  const active = item.to
    ? location.pathname === item.to || location.pathname.startsWith(`${item.to}/`)
    : false;

  const inner = (
    <>
      {active && (
        <motion.span
          layoutId="sidebar-active-pill"
          className="absolute inset-0 rounded-lg bg-surface shadow-soft ring-1 ring-border dark:bg-surface-3"
          transition={SPRING}
        />
      )}
      <span className="relative flex w-full items-center gap-3">
        <span className="relative shrink-0">
          <Icon
            className={cn(
              'size-[18px]',
              active ? 'text-primary' : 'text-fg-subtle group-hover:text-fg-muted',
            )}
          />
          <AnimatePresence>
            {collapsed && item.badge && item.badge.count > 0 && (
              <motion.span
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                exit={{ scale: 0 }}
                className={cn(
                  'absolute -top-1 -right-1 size-2 rounded-full ring-2 ring-bg',
                  item.badge.tone === 'danger' ? 'bg-danger' : 'bg-primary',
                )}
              />
            )}
          </AnimatePresence>
        </span>
        <AnimatePresence initial={false}>
          {!collapsed && (
            <motion.span
              initial={{ opacity: 0, x: -4 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -4 }}
              transition={{ duration: 0.15 }}
              className="flex flex-1 items-center justify-between truncate"
            >
              {item.label}
              <AnimatePresence mode="popLayout">
                {item.badge && item.badge.count > 0 && (
                  <motion.span
                    key={item.badge.count}
                    initial={{ scale: 0.5, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ scale: 0.5, opacity: 0 }}
                    transition={{ type: 'spring', stiffness: 600, damping: 26 }}
                    aria-label={item.badge.label}
                    className={cn(
                      'min-w-5 rounded-full px-1.5 py-px text-center text-[11px] font-semibold tabular',
                      item.badge.tone === 'danger' ? 'bg-danger text-white' : 'bg-primary-soft text-primary',
                    )}
                  >
                    {item.badge.count > 99 ? '99+' : item.badge.count}
                  </motion.span>
                )}
              </AnimatePresence>
              {item.soon && (
                <span className="rounded-full border border-border px-1.5 py-px text-[10px] font-medium text-fg-subtle">
                  Soon
                </span>
              )}
            </motion.span>
          )}
        </AnimatePresence>
      </span>
    </>
  );

  const classes = cn(
    'group relative flex h-9 items-center rounded-lg px-2.5 text-sm font-medium transition-colors',
    active ? 'text-fg' : 'text-fg-muted hover:bg-surface-2/70 hover:text-fg',
    item.soon && 'cursor-not-allowed opacity-60 hover:bg-transparent hover:text-fg-muted',
  );

  const node =
    item.to && !item.soon ? (
      <NavLink
        to={item.to}
        className={classes}
        onClick={onNavigate}
        aria-current={active ? 'page' : undefined}
      >
        {inner}
      </NavLink>
    ) : (
      <span className={classes} aria-disabled="true">
        {inner}
      </span>
    );

  return (
    <Tooltip
      content={
        item.soon
          ? `${item.label} · coming soon`
          : item.badge?.count
            ? `${item.label} · ${item.badge.label}`
            : item.label
      }
      side="right"
      disabled={!collapsed}
    >
      {node}
    </Tooltip>
  );
}

function SidebarBody({
  collapsed,
  onNavigate,
  onClose,
}: {
  collapsed: boolean;
  onNavigate?: () => void;
  onClose?: () => void;
}) {
  const me = useAuth((s) => s.me);
  const toggle = useUi((s) => s.toggleSidebar);
  const summary = useTaskSummary();
  const due = (summary.data?.overdue ?? 0) + (summary.data?.today ?? 0);
  const taskBadge: NavItem['badge'] = summary.data
    ? {
        count: due,
        tone: summary.data.overdue > 0 ? 'danger' : 'primary',
        label: `${summary.data.overdue} overdue, ${summary.data.today} due today`,
      }
    : undefined;
  const items = MAIN_NAV.filter((item) => !item.permission || hasPermission(me, item.permission)).map(
    (item) => (item.to === '/tasks' ? { ...item, badge: taskBadge } : item),
  );
  const plan = me ? PLAN_CATALOG[me.organization.plan] : null;

  return (
    <div className="flex h-full flex-col">
      <div
        className={cn('flex h-14 items-center px-4', collapsed ? 'justify-center px-0' : 'justify-between')}
      >
        <Logo collapsed={collapsed} />
        {onClose ? (
          <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close navigation">
            <X className="size-4" />
          </Button>
        ) : (
          !collapsed && (
            <Button variant="ghost" size="icon-sm" onClick={toggle} aria-label="Collapse sidebar">
              <PanelLeftClose className="size-4" />
            </Button>
          )
        )}
      </div>

      <nav aria-label="Main" className="mt-2 flex flex-1 flex-col gap-0.5 px-3">
        {!collapsed && (
          <p className="px-2.5 pt-2 pb-1.5 text-[11px] font-medium tracking-wide text-fg-subtle uppercase">
            Workspace
          </p>
        )}
        {items.map((item) => (
          <NavEntry key={item.label} item={item} collapsed={collapsed} onNavigate={onNavigate} />
        ))}
      </nav>

      <div className="flex flex-col gap-2 p-3">
        <NavEntry
          item={{ label: 'Settings', icon: Settings, to: '/settings' }}
          collapsed={collapsed}
          onNavigate={onNavigate}
        />
        {collapsed && !onClose ? (
          <Tooltip content="Expand sidebar" side="right">
            <Button
              variant="ghost"
              size="icon"
              onClick={toggle}
              aria-label="Expand sidebar"
              className="mx-auto"
            >
              <PanelLeftOpen className="size-4" />
            </Button>
          </Tooltip>
        ) : (
          me && (
            <div className="rounded-xl border border-border bg-surface p-3 shadow-soft">
              <p className="truncate text-sm font-medium">{me.organization.name}</p>
              <p className="mt-0.5 text-xs text-fg-subtle">{plan?.name} plan</p>
            </div>
          )
        )}
      </div>
    </div>
  );
}

export function Sidebar() {
  const collapsed = useUi((s) => s.sidebarCollapsed);
  const mobileOpen = useUi((s) => s.mobileNavOpen);
  const setMobile = useUi((s) => s.setMobileNav);
  const isDesktop = useMediaQuery('(min-width: 1024px)');

  if (!isDesktop) {
    return (
      <AnimatePresence>
        {mobileOpen && (
          <>
            <motion.div
              className="fixed inset-0 z-40 bg-black/40 backdrop-blur-[2px]"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobile(false)}
            />
            <motion.aside
              role="dialog"
              aria-modal="true"
              aria-label="Navigation"
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={SPRING}
              className="fixed inset-y-0 left-0 z-50 w-[280px] border-r border-border bg-bg shadow-pop"
              onKeyDown={(e) => e.key === 'Escape' && setMobile(false)}
            >
              <SidebarBody
                collapsed={false}
                onNavigate={() => setMobile(false)}
                onClose={() => setMobile(false)}
              />
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    );
  }

  return (
    <motion.aside
      aria-label="Sidebar"
      initial={false}
      animate={{ width: collapsed ? 84 : 250 }}
      transition={SPRING}
      className="sticky top-0 z-30 h-dvh shrink-0 overflow-hidden border-r border-border bg-bg"
    >
      <SidebarBody collapsed={collapsed} />
    </motion.aside>
  );
}
