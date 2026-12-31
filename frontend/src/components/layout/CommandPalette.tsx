import {
  SEARCH_TYPE_LABELS,
  type RelatedType,
  type SearchHit,
  type SearchResponse,
  type SearchType,
} from '@rankone/shared';
import * as RadixDialog from '@radix-ui/react-dialog';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Command } from 'cmdk';
import {
  Building2,
  Clock3,
  ContactRound,
  FileText,
  Handshake,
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
  StickyNote,
  Target,
  UserRound,
  UserRoundPlus,
  Users,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { Avatar } from '@/components/ui/avatar';
import { Kbd } from '@/components/ui/kbd';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { useCompanyDrawer } from '@/features/companies/company-drawer-store';
import { CompanyLogo } from '@/features/companies/CompanyLogo';
import { useContactDrawer } from '@/features/contacts/contact-drawer-store';
import { useDealDrawer } from '@/features/deals/deal-drawer-store';
import { useLeadDrawer } from '@/features/leads/lead-drawer-store';
import {
  highlightParts,
  hitContext,
  hitHref,
  recentFromHit,
  recordPath,
} from '@/features/search/search-utils';
import { useTaskDialog } from '@/features/tasks/task-dialog-store';
import { useDebounce } from '@/hooks/useDebounce';
import { usePermission } from '@/hooks/usePermission';
import { api, signOut } from '@/lib/client';
import { recordRecent, useRecentRecords, type RecentEntry } from '@/lib/recent-store';
import { useTheme } from '@/lib/theme';
import { useUi } from '@/lib/ui-store';
import { cn } from '@/lib/utils';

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

/** Text with every word of the query emphasised. */
function Highlight({ text, query }: { text: string; query: string }) {
  return (
    <>
      {highlightParts(text, query).map((part, i) =>
        part.match ? (
          <mark key={i} className="rounded-[3px] bg-primary-soft px-px text-primary">
            {part.text}
          </mark>
        ) : (
          <span key={i}>{part.text}</span>
        ),
      )}
    </>
  );
}

const TYPE_ICON: Record<'deal' | 'task' | 'note' | 'file', ReactNode> = {
  deal: <Handshake />,
  task: <SquareCheckBig />,
  note: <StickyNote />,
  file: <FileText />,
};

const RELATED_LABEL: Record<RelatedType, string> = {
  lead: 'Lead',
  company: 'Company',
  contact: 'Contact',
  deal: 'Deal',
};

/** A 24px slot so avatars, logos and icons line up. */
function HitIcon({ type, title }: { type: SearchType; title: string }) {
  if (type === 'company') {
    return (
      <span className="flex size-6 shrink-0 items-center justify-center">
        <CompanyLogo name={title} size="xs" />
      </span>
    );
  }
  if (type === 'lead' || type === 'contact') return <Avatar name={title} size="sm" />;
  return (
    <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-surface-2 text-fg-muted [&_svg]:!size-3.5">
      {TYPE_ICON[type]}
    </span>
  );
}

function HitRow({ hit, query, onOpen }: { hit: SearchHit; query: string; onOpen: (hit: SearchHit) => void }) {
  const { parent, subtitle } = hitContext(hit);
  return (
    <Command.Item
      forceMount
      value={`${hit.type}-${hit.id}`}
      // The server already matched the hit; the live query keeps it counted while results refresh.
      keywords={[query, hit.title]}
      className={itemClass}
      onSelect={() => onOpen(hit)}
    >
      <HitIcon type={hit.type} title={hit.title} />
      <span className="min-w-0 flex-1 truncate">
        <span className="text-fg">
          <Highlight text={hit.title} query={query} />
        </span>
        {/* Full subtitle on phones; from sm up the parent moves to the right-hand label. */}
        {hit.subtitle && (
          <span className={cn('text-fg-subtle', parent && 'sm:hidden')}>
            {' · '}
            <Highlight text={hit.subtitle} query={query} />
          </span>
        )}
        {parent && subtitle && (
          <span className="hidden text-fg-subtle sm:inline">
            {' · '}
            <Highlight text={subtitle} query={query} />
          </span>
        )}
      </span>
      {parent && (
        <span className="hidden max-w-40 shrink-0 truncate text-xs text-fg-subtle sm:block">{parent}</span>
      )}
    </Command.Item>
  );
}

function RecentIcon({ entry }: { entry: RecentEntry }) {
  if (entry.type === 'deal') return <HitIcon type="deal" title={entry.title} />;
  if (entry.type === 'company') {
    return (
      <span className="flex size-6 shrink-0 items-center justify-center">
        <CompanyLogo name={entry.title} size="xs" />
      </span>
    );
  }
  return <Avatar name={entry.title} size="sm" />;
}

/** ⌘K / Ctrl+K: search everything, jump anywhere, run actions. */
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
  const canViewContacts = usePermission('contacts:view');
  const canManageContacts = usePermission('contacts:manage');
  const canViewDeals = usePermission('deals:view');
  const canManageDeals = usePermission('deals:manage');
  const canViewTasks = usePermission('tasks:view');
  const canManageTasks = usePermission('tasks:manage');
  const openCompany = useCompanyDrawer((s) => s.openCreate);
  const openContact = useContactDrawer((s) => s.openCreate);
  const openDeal = useDealDrawer((s) => s.openCreate);
  const openTask = useTaskDialog((s) => s.openCreate);
  const recent = useRecentRecords();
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

  const searchable = debounced.length >= 2 && query.trim().length >= 2;
  const search = useQuery({
    queryKey: ['search', debounced],
    queryFn: ({ signal }) => api.get<SearchResponse>('/search', { q: debounced, limit: 5 }, { signal }),
    enabled: open && searchable,
    staleTime: 15_000,
    placeholderData: keepPreviousData,
  });
  const groups = searchable ? (search.data?.groups ?? []) : [];
  const firstLoad = searchable && search.isLoading;
  const typing = query.trim().length >= 2 && query.trim() !== debounced;
  const showRecent = query.trim() === '' && recent.length > 0;
  // cmdk only counts items it scored itself, so force-mounted search hits don't stop it from
  // reporting "empty". Gate the message on our own state as well.
  const showEmpty = !firstLoad && !typing && groups.length === 0 && !(searchable && search.isError);

  const run = (fn: () => void) => {
    setOpen(false);
    fn();
  };

  const openHit = (hit: SearchHit) =>
    run(() => {
      const entry = recentFromHit(hit);
      if (entry) recordRecent(entry);
      void navigate(hitHref(hit));
    });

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
                  Search leads, deals, companies, contacts, tasks, notes and files, jump to pages and run
                  actions
                </RadixDialog.Description>
                <Command loop label="Command palette">
                  <div className="flex items-center gap-3 border-b border-border px-4">
                    <Search className="size-4 text-fg-subtle" />
                    <Command.Input
                      value={query}
                      onValueChange={setQuery}
                      placeholder="Search everything or type a command…"
                      className="h-13 flex-1 bg-transparent text-[15px] outline-none placeholder:text-fg-subtle"
                    />
                    {search.isFetching || typing ? <Spinner className="text-fg-subtle" /> : <Kbd>Esc</Kbd>}
                  </div>
                  <Command.List className="max-h-[min(60vh,420px)] overflow-y-auto p-2">
                    {showEmpty && (
                      <Command.Empty className="py-10 text-center text-sm text-fg-subtle">
                        No results for “{query}”.
                      </Command.Empty>
                    )}

                    {showRecent && (
                      <Command.Group heading="Recent" className={groupClass}>
                        {recent.map((entry) => (
                          <Command.Item
                            key={`${entry.type}-${entry.id}`}
                            value={`recent-${entry.type}-${entry.id}`}
                            keywords={[entry.title]}
                            className={itemClass}
                            onSelect={() =>
                              run(() => {
                                recordRecent(entry);
                                void navigate(recordPath(entry.type, entry.id));
                              })
                            }
                          >
                            <RecentIcon entry={entry} />
                            <span className="min-w-0 flex-1 truncate">
                              <span className="text-fg">{entry.title}</span>
                              {entry.subtitle && <span className="text-fg-subtle"> · {entry.subtitle}</span>}
                            </span>
                            <span className="hidden shrink-0 items-center gap-1 text-xs text-fg-subtle sm:flex [&_svg]:!size-3">
                              <Clock3 />
                              {RELATED_LABEL[entry.type]}
                            </span>
                          </Command.Item>
                        ))}
                      </Command.Group>
                    )}

                    {firstLoad && (
                      <div className="px-1 pt-2 pb-1" aria-hidden>
                        <Skeleton className="mx-2 mb-2.5 h-2.5 w-14" />
                        {['w-[46%]', 'w-[37%]', 'w-[28%]'].map((width) => (
                          <div key={width} className="flex h-10 items-center gap-3 px-2">
                            <Skeleton className="size-6 rounded-full" />
                            <Skeleton className={`h-3 ${width}`} />
                          </div>
                        ))}
                      </div>
                    )}

                    {searchable && search.isError && (
                      <p className="px-3 py-3 text-xs text-fg-subtle">
                        Search isn't available right now. Pages and actions still work.
                      </p>
                    )}

                    {groups.map((group) => (
                      <Command.Group
                        key={group.type}
                        heading={SEARCH_TYPE_LABELS[group.type]}
                        className={groupClass}
                        forceMount
                      >
                        {group.hits.map((hit) => (
                          <HitRow
                            key={`${hit.type}-${hit.id}`}
                            hit={hit}
                            query={search.data?.query ?? debounced}
                            onOpen={openHit}
                          />
                        ))}
                      </Command.Group>
                    ))}

                    <Command.Group heading="Actions" className={groupClass}>
                      {canCreateLeads && (
                        <Item icon={<Plus />} onSelect={() => run(() => openCreate())} shortcut="N">
                          Create lead
                        </Item>
                      )}
                      {canManageDeals && (
                        <Item
                          icon={<Handshake />}
                          value="Create deal opportunity"
                          onSelect={() => run(() => openDeal())}
                        >
                          Create deal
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
                      {canManageContacts && (
                        <Item
                          icon={<UserRoundPlus />}
                          value="Create contact person"
                          onSelect={() => run(() => openContact())}
                        >
                          Create contact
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
                      {canViewDeals && (
                        <>
                          <Item
                            icon={<Handshake />}
                            value="Deals opportunities"
                            onSelect={() => run(() => navigate('/deals'))}
                          >
                            Deals
                          </Item>
                          <Item
                            icon={<SquareKanban />}
                            value="Deal board sales pipeline kanban"
                            onSelect={() => run(() => navigate('/deals?view=board'))}
                          >
                            Deal pipeline
                          </Item>
                        </>
                      )}
                      <Item
                        icon={<Target />}
                        value="Goals targets quota"
                        onSelect={() => run(() => navigate('/goals'))}
                      >
                        Goals
                      </Item>
                      {canViewCompanies && (
                        <Item icon={<Building2 />} onSelect={() => run(() => navigate('/companies'))}>
                          Companies
                        </Item>
                      )}
                      {canViewContacts && (
                        <Item
                          icon={<ContactRound />}
                          value="Contacts people"
                          onSelect={() => run(() => navigate('/contacts'))}
                        >
                          Contacts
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
