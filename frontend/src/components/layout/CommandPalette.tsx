import type { CompanyDTO, LeadDTO, Paginated } from '@rankone/shared';
import * as RadixDialog from '@radix-ui/react-dialog';
import { useQuery } from '@tanstack/react-query';
import { Command } from 'cmdk';
import {
  Building2,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Moon,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  SquareCheckBig,
  SquareKanban,
  SquarePlus,
  UserRound,
  Users,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { Avatar } from '@/components/ui/avatar';
import { Kbd } from '@/components/ui/kbd';
import { Spinner } from '@/components/ui/spinner';
import { useCompanyDrawer } from '@/features/companies/company-drawer-store';
import { CompanyLogo } from '@/features/companies/CompanyLogo';
import { useLeadDrawer } from '@/features/leads/lead-drawer-store';
import { useTaskDialog } from '@/features/tasks/task-dialog-store';
import { useDebounce } from '@/hooks/useDebounce';
import { usePermission } from '@/hooks/usePermission';
import { api, signOut } from '@/lib/client';
import { useTheme } from '@/lib/theme';
import { useUi } from '@/lib/ui-store';

const itemClass =
  'flex h-10 cursor-default select-none items-center gap-3 rounded-lg px-3 text-sm text-fg-muted outline-none data-[selected=true]:bg-surface-2 data-[selected=true]:text-fg [&_svg]:size-4 [&_svg]:shrink-0';
const groupClass =
  '[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:pb-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-fg-subtle';

function Item({
  icon,
  children,
  onSelect,
  shortcut,
  value,
}: {
  icon: ReactNode;
  children: ReactNode;
  onSelect: () => void;
  shortcut?: string;
  value?: string;
}) {
  return (
    <Command.Item className={itemClass} onSelect={onSelect} value={value}>
      {icon}
      <span className="flex-1 truncate">{children}</span>
      {shortcut && <Kbd>{shortcut}</Kbd>}
    </Command.Item>
  );
}

/** ⌘K / Ctrl+K: jump anywhere, search leads, run actions. */
export function CommandPalette() {
  const open = useUi((s) => s.paletteOpen);
  const setOpen = useUi((s) => s.setPalette);
  const navigate = useNavigate();
  const openCreate = useLeadDrawer((s) => s.openCreate);
  const toggleTheme = useTheme((s) => s.toggle);
  const canViewLeads = usePermission('leads:view');
  const canCreateLeads = usePermission('leads:create');
  const canViewCompanies = usePermission('companies:view');
  const canManageCompanies = usePermission('companies:manage');
  const canViewTasks = usePermission('tasks:view');
  const canManageTasks = usePermission('tasks:manage');
  const openCompany = useCompanyDrawer((s) => s.openCreate);
  const openTask = useTaskDialog((s) => s.openCreate);
  const [query, setQuery] = useState('');
  const debounced = useDebounce(query.trim(), 200);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen(!useUi.getState().paletteOpen);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setOpen]);

  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (!open) setQuery('');
  }

  const leadSearch = useQuery({
    queryKey: ['palette-leads', debounced],
    queryFn: ({ signal }) => api.get<Paginated<LeadDTO>>('/leads', { q: debounced, limit: 6 }, { signal }),
    enabled: open && canViewLeads && debounced.length >= 2,
    staleTime: 15_000,
  });

  const companySearch = useQuery({
    queryKey: ['palette-companies', debounced],
    queryFn: ({ signal }) =>
      api.get<Paginated<CompanyDTO>>('/companies', { q: debounced, limit: 4 }, { signal }),
    enabled: open && canViewCompanies && debounced.length >= 2,
    staleTime: 15_000,
  });
  const searching = leadSearch.isFetching || companySearch.isFetching;

  const run = (fn: () => void) => {
    setOpen(false);
    fn();
  };

  return (
    <RadixDialog.Root open={open} onOpenChange={setOpen}>
      <AnimatePresence>
        {open && (
          <RadixDialog.Portal forceMount>
            <RadixDialog.Overlay asChild forceMount>
              <motion.div
                className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[3px] dark:bg-black/55"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.15 }}
              />
            </RadixDialog.Overlay>
            <RadixDialog.Content asChild forceMount>
              <motion.div
                initial={{ opacity: 0, scale: 0.97, y: -8 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.98, y: -4 }}
                transition={{ type: 'spring', stiffness: 480, damping: 34 }}
                className="fixed top-[12vh] left-1/2 z-50 w-[calc(100%-1.5rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-2xl border border-border bg-surface shadow-pop"
              >
                <RadixDialog.Title className="sr-only">Command palette</RadixDialog.Title>
                <RadixDialog.Description className="sr-only">
                  Search leads and companies, jump to pages and run actions
                </RadixDialog.Description>
                <Command loop label="Command palette">
                  <div className="flex items-center gap-3 border-b border-border px-4">
                    <Search className="size-4 text-fg-subtle" />
                    <Command.Input
                      value={query}
                      onValueChange={setQuery}
                      placeholder="Search leads, companies or type a command…"
                      className="h-13 flex-1 bg-transparent text-[15px] outline-none placeholder:text-fg-subtle"
                    />
                    {searching ? <Spinner className="text-fg-subtle" /> : <Kbd>Esc</Kbd>}
                  </div>
                  <Command.List className="max-h-[min(60vh,420px)] overflow-y-auto p-2">
                    <Command.Empty className="py-10 text-center text-sm text-fg-subtle">
                      No results for “{query}”.
                    </Command.Empty>

                    {leadSearch.data && leadSearch.data.results.length > 0 && (
                      <Command.Group heading="Leads" className={groupClass} forceMount>
                        {leadSearch.data.results.map((lead) => (
                          <Command.Item
                            key={lead.id}
                            forceMount
                            value={`lead-${lead.id}`}
                            className={itemClass}
                            onSelect={() => run(() => navigate(`/leads/${lead.id}`))}
                          >
                            <Avatar name={lead.fullName} size="sm" />
                            <span className="flex-1 truncate">
                              <span className="text-fg">{lead.fullName}</span>
                              {lead.companyName && (
                                <span className="text-fg-subtle"> · {lead.companyName}</span>
                              )}
                            </span>
                            {lead.email && (
                              <span className="hidden truncate text-xs text-fg-subtle sm:block">
                                {lead.email}
                              </span>
                            )}
                          </Command.Item>
                        ))}
                      </Command.Group>
                    )}

                    {companySearch.data && companySearch.data.results.length > 0 && (
                      <Command.Group heading="Companies" className={groupClass} forceMount>
                        {companySearch.data.results.map((company) => (
                          <Command.Item
                            key={company.id}
                            forceMount
                            value={`company-${company.id}`}
                            className={itemClass}
                            onSelect={() => run(() => navigate(`/companies/${company.id}`))}
                          >
                            <CompanyLogo name={company.name} size="xs" />
                            <span className="flex-1 truncate">
                              <span className="text-fg">{company.name}</span>
                              {company.industry && (
                                <span className="text-fg-subtle"> · {company.industry}</span>
                              )}
                            </span>
                            {company.domain && (
                              <span className="hidden truncate text-xs text-fg-subtle sm:block">
                                {company.domain}
                              </span>
                            )}
                          </Command.Item>
                        ))}
                      </Command.Group>
                    )}

                    <Command.Group heading="Actions" className={groupClass}>
                      {canCreateLeads && (
                        <Item icon={<Plus />} onSelect={() => run(() => openCreate())} shortcut="N">
                          Create lead
                        </Item>
                      )}
                      {canManageCompanies && (
                        <Item
                          icon={<Building2 />}
                          value="Create company account"
                          onSelect={() => run(() => openCompany())}
                        >
                          Create company
                        </Item>
                      )}
                      {canManageTasks && (
                        <Item
                          icon={<SquarePlus />}
                          value="Create task todo reminder call follow-up"
                          onSelect={() => run(() => openTask())}
                        >
                          Create task
                        </Item>
                      )}
                      <Item icon={<Moon />} onSelect={() => run(toggleTheme)}>
                        Toggle dark mode
                      </Item>
                      <Item
                        icon={<LogOut />}
                        onSelect={() => run(() => void signOut().then(() => navigate('/login')))}
                      >
                        Sign out
                      </Item>
                    </Command.Group>

                    <Command.Group heading="Go to" className={groupClass}>
                      <Item icon={<LayoutDashboard />} onSelect={() => run(() => navigate('/dashboard'))}>
                        Dashboard
                      </Item>
                      {canViewLeads && (
                        <>
                          <Item icon={<Users />} onSelect={() => run(() => navigate('/leads'))}>
                            Leads
                          </Item>
                          <Item
                            icon={<SquareKanban />}
                            value="Lead board pipeline kanban"
                            onSelect={() => run(() => navigate('/leads?view=board'))}
                          >
                            Lead board
                          </Item>
                        </>
                      )}
                      {canViewCompanies && (
                        <Item icon={<Building2 />} onSelect={() => run(() => navigate('/companies'))}>
                          Companies
                        </Item>
                      )}
                      {canViewTasks && (
                        <Item
                          icon={<SquareCheckBig />}
                          value="Tasks my tasks todo"
                          onSelect={() => run(() => navigate('/tasks'))}
                        >
                          Tasks
                        </Item>
                      )}
                      <Item icon={<UserRound />} onSelect={() => run(() => navigate('/settings/profile'))}>
                        Profile settings
                      </Item>
                      <Item
                        icon={<ShieldCheck />}
                        value="Security sessions password"
                        onSelect={() => run(() => navigate('/settings/security'))}
                      >
                        Security & sessions
                      </Item>
                      <Item icon={<KeyRound />} onSelect={() => run(() => navigate('/settings/roles'))}>
                        Roles & permissions
                      </Item>
                      <Item icon={<Settings />} onSelect={() => run(() => navigate('/settings'))}>
                        All settings
                      </Item>
                    </Command.Group>
                  </Command.List>
                </Command>
              </motion.div>
            </RadixDialog.Content>
          </RadixDialog.Portal>
        )}
      </AnimatePresence>
    </RadixDialog.Root>
  );
}
