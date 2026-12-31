import type { ContactDTO } from '@rankone/shared';
import {
  Activity,
  ArrowLeft,
  AtSign,
  Briefcase,
  Building2,
  ChevronDown,
  Clock,
  ContactRound,
  Link as LinkIcon,
  Mail,
  MapPin,
  Network,
  NotebookPen,
  Paperclip,
  Pencil,
  Phone,
  Smartphone,
  SquareCheckBig,
  Trash,
  UserRound,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { ActivityTimeline } from '@/components/activity/ActivityTimeline';
import { staggerContainer } from '@/components/motion/variants';
import { Avatar } from '@/components/ui/avatar';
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
  Tooltip,
} from '@/components/ui/menu';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, type TabItem } from '@/components/ui/tabs';
import { CompanyLogo } from '@/features/companies/CompanyLogo';
import { CustomFieldsCard } from '@/features/custom-fields/CustomFieldsCard';
import { RecordDealsCard } from '@/features/deals/RecordDealsCard';
import { FilesPanel } from '@/features/files/FilesPanel';
import { NotesPanel } from '@/features/notes/NotesPanel';
import { useOwnerOptions } from '@/features/settings/api';
import { TasksPanel } from '@/features/tasks/TasksPanel';
import { usePermission } from '@/hooks/usePermission';
import { isApiError } from '@/lib/api';
import { recentContact, useForgetIfMissing, useTrackRecent } from '@/lib/recent-store';
import { formatDate, formatDateTime, formatRelative } from '@/lib/utils';
import { useContact, useContactActivity, useContacts, useUpdateContact } from './api';
import { useContactDrawer } from './contact-drawer-store';
import { DeleteContactDialog } from './DeleteContactDialog';

type Tab = 'overview' | 'tasks' | 'notes' | 'files' | 'activity';
const TABS: Tab[] = ['overview', 'tasks', 'notes', 'files', 'activity'];

function QuickAction({
  label,
  href,
  icon,
  external,
}: {
  label: string;
  href: string;
  icon: ReactNode;
  external?: boolean;
}) {
  return (
    <Tooltip content={label}>
      <a
        href={href}
        aria-label={label}
        {...(external ? { target: '_blank', rel: 'noopener noreferrer nofollow' } : {})}
        className={buttonClasses('secondary', 'icon-sm', 'text-fg-muted hover:text-primary')}
      >
        {icon}
      </a>
    </Tooltip>
  );
}

function Header({ contact }: { contact: ContactDTO }) {
  const owners = useOwnerOptions();
  const update = useUpdateContact();
  const canManage = usePermission('contacts:manage');
  const role = [contact.jobTitle, contact.department].filter(Boolean).join(' · ');
  const phone = contact.phone ?? contact.mobile;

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
          <Avatar name={contact.fullName} size="xl" className="size-16 text-xl" />
        </motion.div>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-2xl font-semibold tracking-tight">{contact.fullName}</h1>
          <p className="mt-0.5 truncate text-sm text-fg-muted">
            {role || 'No job title yet'}
            {contact.company && (
              <>
                {' at '}
                <Link
                  to={`/companies/${contact.company.id}`}
                  className="font-medium text-fg hover:text-primary"
                >
                  {contact.company.name}
                </Link>
              </>
            )}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {contact.company && (
              <Link
                to={`/companies/${contact.company.id}`}
                className="inline-flex h-6 items-center gap-1.5 rounded-full bg-primary-soft pr-2.5 pl-0.5 text-xs font-medium text-primary transition hover:brightness-95"
              >
                <CompanyLogo name={contact.company.name} size="xs" className="rounded-full" />
                {contact.company.name}
              </Link>
            )}
            <Menu>
              <MenuTrigger asChild disabled={!canManage}>
                <button
                  type="button"
                  aria-label="Change owner"
                  className="flex h-6 items-center gap-1.5 rounded-full border border-border bg-surface px-1 pr-2.5 text-xs text-fg-muted transition hover:border-border-strong disabled:cursor-default"
                >
                  {contact.owner ? (
                    <Avatar name={contact.owner.fullName} size="xs" />
                  ) : (
                    <UserRound className="ml-1 size-3.5" />
                  )}
                  {contact.owner?.fullName ?? 'Unassigned'}
                  {canManage && <ChevronDown className="size-3 text-fg-subtle" />}
                </button>
              </MenuTrigger>
              <MenuContent align="start" className="max-h-72 overflow-y-auto">
                <MenuLabel>Owner</MenuLabel>
                <MenuRadioGroup
                  value={contact.owner?.id ?? ''}
                  onValueChange={(v) =>
                    update.mutate(
                      { id: contact.id, body: { ownerId: v || null } },
                      {
                        onSuccess: () => toast.success(v ? 'Owner updated' : 'Contact unassigned'),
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
            {contact.tags.map((t) => (
              <span key={t} className="rounded-full bg-surface-2 px-2 py-0.5 text-xs text-fg-muted">
                #{t}
              </span>
            ))}
          </div>
        </div>
        {(contact.email || phone || contact.linkedinUrl) && (
          <div className="flex shrink-0 gap-2">
            {contact.email && (
              <QuickAction
                label={`Email ${contact.email}`}
                href={`mailto:${contact.email}`}
                icon={<Mail className="size-4" />}
              />
            )}
            {phone && (
              <QuickAction
                label={`Call ${phone}`}
                href={`tel:${phone}`}
                icon={<Phone className="size-4" />}
              />
            )}
            {contact.linkedinUrl && (
              <QuickAction
                label="Open LinkedIn"
                href={contact.linkedinUrl}
                icon={<LinkIcon className="size-4" />}
                external
              />
            )}
          </div>
        )}
      </div>
    </motion.div>
  );
}

function Colleagues({ contact }: { contact: ContactDTO }) {
  const company = contact.company;
  const canCompanies = usePermission('companies:view');
  const colleagues = useContacts(
    { companyId: company ? [company.id] : [], limit: 6, sortBy: 'firstName:asc' },
    Boolean(company),
  );
  if (!company) return null;
  const others = (colleagues.data?.results ?? []).filter((c) => c.id !== contact.id).slice(0, 5);
  if (!colleagues.isLoading && others.length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Also at {company.name}</CardTitle>
        {canCompanies && (
          <Link
            to={`/companies/${company.id}?tab=people`}
            className="text-xs font-medium text-primary hover:underline"
          >
            View all
          </Link>
        )}
      </CardHeader>
      <CardContent className="pt-2">
        {colleagues.isLoading ? (
          <div className="space-y-2">
            {[0, 1].map((i) => (
              <Skeleton key={i} className="h-10 rounded-lg" />
            ))}
          </div>
        ) : (
          <motion.ul
            variants={staggerContainer}
            initial="hidden"
            animate="show"
            className="-mx-2 space-y-0.5"
          >
            {others.map((c) => (
              <motion.li key={c.id} variants={{ hidden: { opacity: 0, x: -6 }, show: { opacity: 1, x: 0 } }}>
                <Link
                  to={`/contacts/${c.id}`}
                  className="flex items-center gap-3 rounded-lg px-2 py-1.5 transition-colors hover:bg-surface-2"
                >
                  <Avatar name={c.fullName} size="sm" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{c.fullName}</p>
                    <p className="truncate text-xs text-fg-subtle">{c.jobTitle ?? c.email ?? '—'}</p>
                  </div>
                </Link>
              </motion.li>
            ))}
          </motion.ul>
        )}
      </CardContent>
    </Card>
  );
}

function OverviewTab({ contact: c }: { contact: ContactDTO }) {
  const update = useUpdateContact();
  const canManage = usePermission('contacts:manage');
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
              <Detail icon={<AtSign />} label="Email">
                {c.email && (
                  <a href={`mailto:${c.email}`} className="hover:text-primary">
                    {c.email}
                  </a>
                )}
              </Detail>
              <Detail icon={<Phone />} label="Phone">
                {c.phone && (
                  <a href={`tel:${c.phone}`} className="hover:text-primary">
                    {c.phone}
                  </a>
                )}
              </Detail>
              <Detail icon={<Smartphone />} label="Mobile">
                {c.mobile && (
                  <a href={`tel:${c.mobile}`} className="hover:text-primary">
                    {c.mobile}
                  </a>
                )}
              </Detail>
              <Detail icon={<LinkIcon />} label="LinkedIn">
                {c.linkedinUrl && <ExternalAnchor href={c.linkedinUrl}>View profile</ExternalAnchor>}
              </Detail>
              <Detail icon={<Building2 />} label="Company">
                {c.company && (
                  <Link to={`/companies/${c.company.id}`} className="hover:text-primary">
                    {c.company.name}
                  </Link>
                )}
              </Detail>
              <Detail icon={<Briefcase />} label="Job title">
                {c.jobTitle}
              </Detail>
              <Detail icon={<Network />} label="Department">
                {c.department}
              </Detail>
              <Detail icon={<MapPin />} label="Location">
                {[c.city, c.country].filter(Boolean).join(', ') || null}
              </Detail>
            </motion.dl>
            <div className="mt-4 border-t border-border pt-4">
              <h4 className="text-xs font-medium text-fg-subtle">About</h4>
              <p className="mt-1.5 text-sm leading-relaxed whitespace-pre-wrap text-fg">
                {c.description ?? <span className="text-fg-subtle">Nothing written yet.</span>}
              </p>
            </div>
          </CardContent>
        </Card>
        <CustomFieldsCard
          resource="contacts"
          values={c.customFields}
          canEdit={canManage}
          onSave={(customFields) => update.mutateAsync({ id: c.id, body: { customFields } })}
        />
      </div>

      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>About this contact</CardTitle>
          </CardHeader>
          <CardContent className="pt-3 text-sm">
            <dl className="space-y-2.5">
              <div className="flex justify-between gap-3">
                <dt className="text-fg-subtle">Owner</dt>
                <dd className="truncate">{c.owner?.fullName ?? 'Unassigned'}</dd>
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
        <RecordDealsCard record={{ type: 'contact', id: c.id, label: c.fullName }} />
        <Colleagues contact={c} />
      </div>
    </div>
  );
}

function ActivityTab({ id }: { id: string }) {
  const activity = useContactActivity(id);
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
            description="Changes, tasks, notes and files on this contact will show up here."
          />
        )}
      </CardContent>
    </Card>
  );
}

export function ContactDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const contact = useContact(id);
  useTrackRecent(contact.data ? recentContact(contact.data) : null);
  useForgetIfMissing('contact', id, contact.error);
  const openEdit = useContactDrawer((s) => s.openEdit);
  const canManage = usePermission('contacts:manage');
  const canTasks = usePermission('tasks:view');
  const [toDelete, setToDelete] = useState<ContactDTO | null>(null);

  const allowed: Tab[] = TABS.filter((t) => t !== 'tasks' || canTasks);
  const requested = params.get('tab') as Tab | null;
  const tab: Tab = requested && allowed.includes(requested) ? requested : 'overview';

  const back = (
    <Link to="/contacts" className={buttonClasses('ghost', 'sm', '-ml-2 mb-4')}>
      <ArrowLeft className="size-4" /> All contacts
    </Link>
  );

  if (contact.isLoading) {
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

  if (contact.isError || !contact.data) {
    const notFound = isApiError(contact.error) && contact.error.status === 404;
    return (
      <div>
        {back}
        <Card>
          <EmptyState
            icon={<ContactRound />}
            title={notFound ? 'Contact not found' : "Couldn't load this contact"}
            description={
              notFound
                ? "It may have been deleted, or it's outside what your role can see."
                : contact.error?.message
            }
            action={
              <Link to="/contacts" className={buttonClasses('secondary')}>
                Back to contacts
              </Link>
            }
          />
        </Card>
      </div>
    );
  }

  const c = contact.data;
  const items: TabItem<Tab>[] = [
    { value: 'overview', label: 'Overview', icon: <ContactRound /> },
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

      <Header contact={c} />

      <Tabs
        id="contact-detail"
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
        {tab === 'overview' && <OverviewTab contact={c} />}
        {tab === 'tasks' && <TasksPanel related={{ type: 'contact', id: c.id, label: c.fullName }} />}
        {tab === 'notes' && <NotesPanel parentType="contact" parentId={c.id} label={c.fullName} />}
        {tab === 'files' && <FilesPanel parentType="contact" parentId={c.id} label={c.fullName} />}
        {tab === 'activity' && <ActivityTab id={c.id} />}
      </motion.div>

      <DeleteContactDialog
        contact={toDelete}
        onClose={() => setToDelete(null)}
        onDeleted={() => navigate('/contacts', { replace: true })}
      />
    </div>
  );
}
