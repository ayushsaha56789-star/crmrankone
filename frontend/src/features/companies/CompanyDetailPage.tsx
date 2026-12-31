import { COMPANY_SIZE_LABELS, type CompanyDTO } from '@rankone/shared';
import {
  Activity,
  ArrowLeft,
  Building2,
  ChevronDown,
  Clock,
  ContactRound,
  Factory,
  Globe,
  Link as LinkIcon,
  MapPin,
  NotebookPen,
  Paperclip,
  Pencil,
  Phone,
  Plus,
  SquareCheckBig,
  Trash,
  UserRound,
  UserRoundPlus,
  Users,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { ActivityTimeline } from '@/components/activity/ActivityTimeline';
import { staggerContainer } from '@/components/motion/variants';
import { Avatar } from '@/components/ui/avatar';
import { StatusPill } from '@/components/ui/badge';
import { Button, buttonClasses } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Detail, ExternalAnchor } from '@/components/ui/detail';
import { EmptyState } from '@/components/ui/empty-state';
import {
  Menu,
  MenuContent,
  MenuLabel,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from '@/components/ui/menu';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, type TabItem } from '@/components/ui/tabs';
import { useContacts } from '@/features/contacts/api';
import { CustomFieldsCard } from '@/features/custom-fields/CustomFieldsCard';
import { RecordDealsCard } from '@/features/deals/RecordDealsCard';
import { useContactDrawer } from '@/features/contacts/contact-drawer-store';
import { FilesPanel } from '@/features/files/FilesPanel';
import { useLeads } from '@/features/leads/api';
import { useCurrency, useLeadStatuses } from '@/features/leads/hooks';
import { useLeadDrawer } from '@/features/leads/lead-drawer-store';
import { NotesPanel } from '@/features/notes/NotesPanel';
import { useOwnerOptions } from '@/features/settings/api';
import { TasksPanel } from '@/features/tasks/TasksPanel';
import { usePermission } from '@/hooks/usePermission';
import { isApiError } from '@/lib/api';
import { recentCompany, useForgetIfMissing, useTrackRecent } from '@/lib/recent-store';
import { formatCurrency, formatDate, formatDateTime, formatRelative } from '@/lib/utils';
import { useCompany, useCompanyActivity, useUpdateCompany } from './api';
import { useCompanyDrawer } from './company-drawer-store';
import { CompanyLogo } from './CompanyLogo';
import { DeleteCompanyDialog } from './DeleteCompanyDialog';

type Tab = 'overview' | 'people' | 'tasks' | 'notes' | 'files' | 'activity';
const TABS: Tab[] = ['overview', 'people', 'tasks', 'notes', 'files', 'activity'];

function Header({ company }: { company: CompanyDTO }) {
  const owners = useOwnerOptions();
  const currency = useCurrency();
  const update = useUpdateCompany();
  const canManage = usePermission('companies:manage');

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="relative overflow-hidden rounded-2xl border border-border bg-surface p-5 shadow-soft sm:p-6"
    >
      <div
        aria-hidden
        className="pointer-events-none absolute -top-24 -right-16 size-72 rounded-full bg-[radial-gradient(circle,var(--primary)_0%,transparent_65%)] opacity-15 blur-2xl"
      />
      <div aria-hidden className="grid-dots pointer-events-none absolute inset-0 opacity-[0.15]" />
      <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center">
        <motion.div
          initial={{ scale: 0.8, rotate: -6 }}
          animate={{ scale: 1, rotate: 0 }}
          transition={{ type: 'spring', stiffness: 300, damping: 18 }}
        >
          <CompanyLogo name={company.name} size="xl" />
        </motion.div>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-2xl font-semibold tracking-tight">{company.name}</h1>
          <p className="mt-0.5 truncate text-sm text-fg-muted">
            {company.domain && company.website ? (
              <ExternalAnchor href={company.website}>{company.domain}</ExternalAnchor>
            ) : (
              (company.domain ?? 'No domain yet')
            )}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {company.industry && (
              <span className="inline-flex h-6 items-center gap-1.5 rounded-full bg-primary-soft px-2.5 text-xs font-medium text-primary">
                <Factory className="size-3.5" /> {company.industry}
              </span>
            )}
            {company.size && (
              <span className="inline-flex h-6 items-center gap-1.5 rounded-full bg-surface-2 px-2.5 text-xs text-fg-muted">
                <Users className="size-3.5" /> {COMPANY_SIZE_LABELS[company.size]}
              </span>
            )}
            <Menu>
              <MenuTrigger asChild disabled={!canManage}>
                <button
                  type="button"
                  aria-label="Change owner"
                  className="flex h-6 items-center gap-1.5 rounded-full border border-border bg-surface px-1 pr-2.5 text-xs text-fg-muted transition hover:border-border-strong disabled:cursor-default"
                >
                  {company.owner ? (
                    <Avatar name={company.owner.fullName} size="xs" />
                  ) : (
                    <UserRound className="ml-1 size-3.5" />
                  )}
                  {company.owner?.fullName ?? 'Unassigned'}
                  {canManage && <ChevronDown className="size-3 text-fg-subtle" />}
                </button>
              </MenuTrigger>
              <MenuContent align="start" className="max-h-72 overflow-y-auto">
                <MenuLabel>Owner</MenuLabel>
                <MenuRadioGroup
                  value={company.owner?.id ?? ''}
                  onValueChange={(v) =>
                    update.mutate(
                      { id: company.id, body: { ownerId: v || null } },
                      {
                        onSuccess: () => toast.success(v ? 'Owner updated' : 'Company unassigned'),
                        onError: (e) => toast.error(e.message),
                      },
                    )
                  }
                >
                  {owners.map((o) => (
                    <MenuRadioItem key={o.id} value={o.id}>
                      {o.fullName}
                    </MenuRadioItem>
                  ))}
                  <MenuSeparator />
                  <MenuRadioItem value="">Unassigned</MenuRadioItem>
                </MenuRadioGroup>
              </MenuContent>
            </Menu>
            {company.tags.map((t) => (
              <span key={t} className="rounded-full bg-surface-2 px-2 py-0.5 text-xs text-fg-muted">
                #{t}
              </span>
            ))}
          </div>
        </div>
        <div className="flex shrink-0 gap-6 sm:flex-col sm:items-end sm:gap-1">
          <div className="sm:text-right">
            <span className="block text-xs text-fg-subtle">Annual revenue</span>
            <span className="font-mono text-2xl font-semibold tracking-tight tabular">
              {company.annualRevenue !== null ? formatCurrency(company.annualRevenue, currency, true) : '—'}
            </span>
          </div>
          <div className="flex gap-5 sm:text-right">
            <div>
              <span className="block text-xs text-fg-subtle">Contacts</span>
              <span className="font-mono text-lg font-semibold tabular">{company.contactCount}</span>
            </div>
            <div>
              <span className="block text-xs text-fg-subtle">Leads</span>
              <span className="font-mono text-lg font-semibold tabular">{company.leadCount}</span>
            </div>
          </div>
        </div>
      </div>
    </motion.div>
  );
}

const rowVariants = { hidden: { opacity: 0, x: -6 }, show: { opacity: 1, x: 0 } };

function ListSkeleton() {
  return (
    <div className="space-y-2">
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} className="h-12 rounded-lg" />
      ))}
    </div>
  );
}

function ContactsSection({ company }: { company: CompanyDTO }) {
  const contacts = useContacts({ companyId: [company.id], limit: 100, sortBy: 'firstName:asc' });
  const canManage = usePermission('contacts:manage');
  const openCreate = useContactDrawer((s) => s.openCreate);
  const add = () => openCreate({ company: { id: company.id, name: company.name, domain: company.domain } });
  const total = contacts.data?.totalResults ?? 0;
  const shown = contacts.data?.results.length ?? 0;

  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Contacts</CardTitle>
          <p className="mt-0.5 text-xs text-fg-subtle">The people you work with at {company.name}</p>
        </div>
        {canManage && (
          <Button
            size="sm"
            variant="secondary"
            leftIcon={<UserRoundPlus className="size-3.5" />}
            onClick={add}
          >
            Add contact
          </Button>
        )}
      </CardHeader>
      <CardContent className="pt-3">
        {contacts.isLoading ? (
          <ListSkeleton />
        ) : !contacts.data?.results.length ? (
          <EmptyState
            className="py-8"
            icon={<ContactRound />}
            title="No contacts yet"
            description={
              canManage
                ? 'Add the people you talk to here, so their details, tasks and files live in one place.'
                : 'Contacts linked to this company will show up here.'
            }
          />
        ) : (
          <>
            <motion.ul
              variants={staggerContainer}
              initial="hidden"
              animate="show"
              className="-mx-2 space-y-0.5"
            >
              {contacts.data.results.map((c) => (
                <motion.li key={c.id} variants={rowVariants}>
                  <Link
                    to={`/contacts/${c.id}`}
                    className="flex items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-surface-2"
                  >
                    <Avatar name={c.fullName} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{c.fullName}</p>
                      <p className="truncate text-xs text-fg-subtle">
                        {[c.jobTitle, c.department].filter(Boolean).join(' · ') || c.email || '—'}
                      </p>
                    </div>
                    <span className="hidden max-w-48 truncate text-xs text-fg-muted sm:block">
                      {c.email ?? c.phone ?? c.mobile ?? ''}
                    </span>
                    <span className="hidden w-32 truncate text-right text-xs text-fg-muted md:block">
                      {c.owner?.fullName ?? 'Unassigned'}
                    </span>
                  </Link>
                </motion.li>
              ))}
            </motion.ul>
            {total > shown && (
              <Link
                to={`/contacts?companyId=${company.id}`}
                className="mt-3 inline-block text-xs font-medium text-primary hover:underline"
              >
                View all {total} contacts
              </Link>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

function LeadsSection({ company }: { company: CompanyDTO }) {
  const people = useLeads({ companyId: company.id, limit: 100, sortBy: 'updatedAt:desc' });
  const { get } = useLeadStatuses();
  const canCreate = usePermission('leads:create');
  const openCreate = useLeadDrawer((s) => s.openCreate);
  const add = () => openCreate(undefined, { companyId: company.id, companyName: company.name });

  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Leads</CardTitle>
          <p className="mt-0.5 text-xs text-fg-subtle">Leads linked to this company that you can see</p>
        </div>
        {canCreate && (
          <Button size="sm" variant="secondary" leftIcon={<Plus className="size-3.5" />} onClick={add}>
            Add lead
          </Button>
        )}
      </CardHeader>
      <CardContent className="pt-3">
        {people.isLoading ? (
          <ListSkeleton />
        ) : !people.data?.results.length ? (
          <EmptyState
            className="py-8"
            icon={<Users />}
            title="No leads linked yet"
            description="Link leads to this company from the lead form, or add one here."
          />
        ) : (
          <motion.ul
            variants={staggerContainer}
            initial="hidden"
            animate="show"
            className="-mx-2 space-y-0.5"
          >
            {people.data.results.map((lead) => {
              const status = get(lead.status);
              return (
                <motion.li key={lead.id} variants={rowVariants}>
                  <Link
                    to={`/leads/${lead.id}`}
                    className="flex items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-surface-2"
                  >
                    <Avatar name={lead.fullName} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{lead.fullName}</p>
                      <p className="truncate text-xs text-fg-subtle">{lead.title ?? lead.email ?? '—'}</p>
                    </div>
                    <div className="hidden sm:block">
                      <StatusPill label={status.label} color={status.color} />
                    </div>
                    <span className="hidden w-32 truncate text-right text-xs text-fg-muted md:block">
                      {lead.owner?.fullName ?? 'Unassigned'}
                    </span>
                  </Link>
                </motion.li>
              );
            })}
          </motion.ul>
        )}
      </CardContent>
    </Card>
  );
}

function PeopleTab({ company }: { company: CompanyDTO }) {
  const canContacts = usePermission('contacts:view');
  const canLeads = usePermission('leads:view');
  return (
    <div className="space-y-6">
      {canContacts && <ContactsSection company={company} />}
      {canLeads && <LeadsSection company={company} />}
    </div>
  );
}

function OverviewTab({ company: c }: { company: CompanyDTO }) {
  const update = useUpdateCompany();
  const canManage = usePermission('companies:manage');
  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="min-w-0 space-y-6 lg:col-span-2">
        <Card>
          <CardHeader>
            <CardTitle>Details</CardTitle>
          </CardHeader>
          <CardContent className="pt-2">
            <motion.dl
              variants={staggerContainer}
              initial="hidden"
              animate="show"
              className="grid gap-x-8 sm:grid-cols-2"
            >
              <Detail icon={<Globe />} label="Website">
                {c.website && (
                  <ExternalAnchor href={c.website}>{c.website.replace(/^https?:\/\//, '')}</ExternalAnchor>
                )}
              </Detail>
              <Detail icon={<LinkIcon />} label="LinkedIn">
                {c.linkedinUrl && <ExternalAnchor href={c.linkedinUrl}>View company page</ExternalAnchor>}
              </Detail>
              <Detail icon={<Phone />} label="Phone">
                {c.phone && (
                  <a href={`tel:${c.phone}`} className="hover:text-primary">
                    {c.phone}
                  </a>
                )}
              </Detail>
              <Detail icon={<Factory />} label="Industry">
                {c.industry}
              </Detail>
              <Detail icon={<Users />} label="Company size">
                {c.size && COMPANY_SIZE_LABELS[c.size]}
              </Detail>
              <Detail icon={<MapPin />} label="Location">
                {[c.address, c.city, c.country].filter(Boolean).join(', ') || null}
              </Detail>
            </motion.dl>
            <div className="mt-4 border-t border-border pt-4">
              <h4 className="text-xs font-medium text-fg-subtle">Description</h4>
              <p className="mt-1.5 text-sm leading-relaxed whitespace-pre-wrap text-fg">
                {c.description ?? <span className="text-fg-subtle">No description yet.</span>}
              </p>
            </div>
          </CardContent>
        </Card>
        <CustomFieldsCard
          resource="companies"
          values={c.customFields}
          canEdit={canManage}
          onSave={(customFields) => update.mutateAsync({ id: c.id, body: { customFields } })}
        />
      </div>

      <div className="space-y-6 lg:self-start">
        <Card>
          <CardHeader>
            <CardTitle>About this company</CardTitle>
          </CardHeader>
          <CardContent className="pt-3 text-sm">
            <dl className="space-y-2.5">
              <div className="flex justify-between gap-3">
                <dt className="text-fg-subtle">Domain</dt>
                <dd className="truncate">{c.domain ?? '—'}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-fg-subtle">Contacts</dt>
                <dd className="tabular">{c.contactCount}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-fg-subtle">Leads</dt>
                <dd className="tabular">{c.leadCount}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-fg-subtle">Created</dt>
                <dd title={formatDateTime(c.createdAt)}>{formatDate(c.createdAt)}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-fg-subtle">Created by</dt>
                <dd className="truncate">{c.createdBy?.fullName ?? '—'}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="flex items-center gap-1 text-fg-subtle">
                  <Clock className="size-3.5" /> Last activity
                </dt>
                <dd>{formatRelative(c.lastActivityAt ?? c.updatedAt)}</dd>
              </div>
            </dl>
          </CardContent>
        </Card>
        <RecordDealsCard record={{ type: 'company', id: c.id, label: c.name }} />
      </div>
    </div>
  );
}

function ActivityTab({ id }: { id: string }) {
  const activity = useCompanyActivity(id);
  return (
    <Card>
      <CardContent>
        {activity.isLoading ? (
          <div className="space-y-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex gap-3">
                <Skeleton className="size-8 rounded-full" />
                <div className="space-y-1.5 pt-1">
                  <Skeleton className="h-3 w-64" />
                  <Skeleton className="h-2.5 w-20" />
                </div>
              </div>
            ))}
          </div>
        ) : activity.data && activity.data.length > 0 ? (
          <ActivityTimeline items={activity.data} />
        ) : (
          <EmptyState
            icon={<Activity />}
            title="No activity yet"
            description="Changes, tasks, notes and files on this company will show up here."
          />
        )}
      </CardContent>
    </Card>
  );
}

export function CompanyDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const company = useCompany(id);
  useTrackRecent(company.data ? recentCompany(company.data) : null);
  useForgetIfMissing('company', id, company.error);
  const openEdit = useCompanyDrawer((s) => s.openEdit);
  const canManage = usePermission('companies:manage');
  const canLeads = usePermission('leads:view');
  const canContacts = usePermission('contacts:view');
  const canTasks = usePermission('tasks:view');
  const [toDelete, setToDelete] = useState<CompanyDTO | null>(null);

  const allowed: Tab[] = TABS.filter(
    (t) => (t !== 'people' || canLeads || canContacts) && (t !== 'tasks' || canTasks),
  );
  const requested = params.get('tab') as Tab | null;
  const tab: Tab = requested && allowed.includes(requested) ? requested : 'overview';

  const back = (
    <Link to="/companies" className={buttonClasses('ghost', 'sm', '-ml-2 mb-4')}>
      <ArrowLeft className="size-4" /> All companies
    </Link>
  );

  if (company.isLoading) {
    return (
      <div>
        {back}
        <Skeleton className="h-40 w-full rounded-2xl" />
        <div className="mt-6 grid gap-6 lg:grid-cols-3">
          <Skeleton className="h-72 rounded-2xl lg:col-span-2" />
          <Skeleton className="h-72 rounded-2xl" />
        </div>
      </div>
    );
  }

  if (company.isError || !company.data) {
    const notFound = isApiError(company.error) && company.error.status === 404;
    return (
      <div>
        {back}
        <Card>
          <EmptyState
            icon={<Building2 />}
            title={notFound ? 'Company not found' : "Couldn't load this company"}
            description={
              notFound
                ? "It may have been deleted, or it's outside what your role can see."
                : company.error?.message
            }
            action={
              <Link to="/companies" className={buttonClasses('secondary')}>
                Back to companies
              </Link>
            }
          />
        </Card>
      </div>
    );
  }

  const c = company.data;
  const items: TabItem<Tab>[] = [
    { value: 'overview', label: 'Overview', icon: <Building2 /> },
    {
      value: 'people',
      label: 'People',
      icon: <Users />,
      count: (canContacts ? c.contactCount : 0) + (canLeads ? c.leadCount : 0),
    },
    { value: 'tasks', label: 'Tasks', icon: <SquareCheckBig /> },
    { value: 'notes', label: 'Notes', icon: <NotebookPen /> },
    { value: 'files', label: 'Files', icon: <Paperclip /> },
    { value: 'activity', label: 'Activity', icon: <Activity /> },
  ];

  return (
    <div>
      <div className="flex items-center justify-between">
        {back}
        {canManage && (
          <div className="mb-4 flex gap-2">
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Pencil className="size-3.5" />}
              onClick={() => openEdit(c)}
            >
              Edit
            </Button>
            <Button
              variant="danger-ghost"
              size="sm"
              leftIcon={<Trash className="size-3.5" />}
              onClick={() => setToDelete(c)}
            >
              Delete
            </Button>
          </div>
        )}
      </div>

      <Header company={c} />

      <Tabs
        id="company-detail"
        className="mt-6 mb-5"
        value={tab}
        onChange={(t) =>
          setParams(
            (prev) => {
              const next = new URLSearchParams(prev);
              if (t === 'overview') next.delete('tab');
              else next.set('tab', t);
              return next;
            },
            { replace: true },
          )
        }
        items={items.filter((i) => allowed.includes(i.value))}
      />

      <motion.div
        key={tab}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2 }}
      >
        {tab === 'overview' && <OverviewTab company={c} />}
        {tab === 'people' && <PeopleTab company={c} />}
        {tab === 'tasks' && <TasksPanel related={{ type: 'company', id: c.id, label: c.name }} />}
        {tab === 'notes' && <NotesPanel parentType="company" parentId={c.id} label={c.name} />}
        {tab === 'files' && <FilesPanel parentType="company" parentId={c.id} label={c.name} />}
        {tab === 'activity' && <ActivityTab id={c.id} />}
      </motion.div>

      <DeleteCompanyDialog
        company={toDelete}
        onClose={() => setToDelete(null)}
        onDeleted={() => navigate('/companies', { replace: true })}
      />
    </div>
  );
}
