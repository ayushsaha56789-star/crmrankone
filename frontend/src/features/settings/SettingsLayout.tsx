import type { Permission } from '@rankone/shared';
import {
  Building,
  KeyRound,
  ScrollText,
  SquareKanban,
  ShieldCheck,
  TextCursorInput,
  UserRound,
  Users,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { ReactNode } from 'react';
import { NavLink, useLocation, useOutlet } from 'react-router';
import { PageHeader } from '@/components/ui/page-header';
import { useAuth } from '@/lib/auth-store';
import { hasPermission } from '@/lib/permissions';
import { cn } from '@/lib/utils';

export interface SettingsSection {
  to: string;
  label: string;
  icon: LucideIcon;
  permission?: Permission;
  group: 'Account' | 'Workspace';
}

export const SETTINGS_SECTIONS: SettingsSection[] = [
  { to: 'profile', label: 'Profile', icon: UserRound, group: 'Account' },
  { to: 'security', label: 'Security', icon: ShieldCheck, group: 'Account' },
  { to: 'workspace', label: 'Workspace', icon: Building, permission: 'settings:manage', group: 'Workspace' },
  {
    to: 'fields',
    label: 'Custom fields',
    icon: TextCursorInput,
    permission: 'settings:manage',
    group: 'Workspace',
  },
  {
    to: 'pipelines',
    label: 'Pipelines',
    icon: SquareKanban,
    permission: 'settings:manage',
    group: 'Workspace',
  },
  { to: 'members', label: 'Members', icon: Users, permission: 'members:view', group: 'Workspace' },
  { to: 'teams', label: 'Teams', icon: UsersRound, permission: 'teams:view', group: 'Workspace' },
  { to: 'roles', label: 'Roles', icon: KeyRound, permission: 'members:view', group: 'Workspace' },
  { to: 'audit', label: 'Audit log', icon: ScrollText, permission: 'audit:view', group: 'Workspace' },
];

export function SettingsLayout() {
  const me = useAuth((s) => s.me);
  const location = useLocation();
  const outlet = useOutlet();
  const sections = SETTINGS_SECTIONS.filter((s) => !s.permission || hasPermission(me, s.permission));
  const groups = ['Account', 'Workspace'] as const;

  return (
    <div>
      <PageHeader title="Settings" description="Manage your account and how your workspace works." />
      <div className="flex flex-col gap-6 lg:flex-row lg:gap-10">
        <nav aria-label="Settings" className="lg:w-52 lg:shrink-0">
          <div className="flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible">
            {groups.map((group) => {
              const items = sections.filter((s) => s.group === group);
              if (!items.length) return null;
              return (
                <div key={group} className="flex gap-1 lg:mb-4 lg:flex-col">
                  <p className="hidden px-3 pb-1 text-[11px] font-medium tracking-wide text-fg-subtle uppercase lg:block">
                    {group}
                  </p>
                  {items.map((s) => {
                    const active = location.pathname.endsWith(`/${s.to}`);
                    const Icon = s.icon;
                    return (
                      <NavLink
                        key={s.to}
                        to={s.to}
                        className={cn(
                          'relative flex h-9 shrink-0 items-center gap-2.5 rounded-lg px-3 text-sm font-medium transition-colors',
                          active ? 'text-fg' : 'text-fg-muted hover:text-fg',
                        )}
                      >
                        {active && (
                          <motion.span
                            layoutId="settings-nav-pill"
                            className="absolute inset-0 rounded-lg bg-surface shadow-soft ring-1 ring-border"
                            transition={{ type: 'spring', stiffness: 450, damping: 38 }}
                          />
                        )}
                        <Icon className={cn('relative size-4', active ? 'text-primary' : 'text-fg-subtle')} />
                        <span className="relative">{s.label}</span>
                      </NavLink>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </nav>
        <div className="min-w-0 flex-1">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={location.pathname}
              initial={{ opacity: 0, x: 8 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -6 }}
              transition={{ duration: 0.18 }}
            >
              {outlet}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}

export function SettingsSectionHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
        {description && <p className="mt-0.5 text-sm text-fg-muted">{description}</p>}
      </div>
      {actions && <div className="flex gap-2">{actions}</div>}
    </div>
  );
}
