import { LEAD_SOURCE_LABELS, type LeadDTO } from '@rankone/shared';
import {
  Activity,
  ArrowLeft,
  AtSign,
  Building,
  ChevronDown,
  Clock,
  Globe,
  Link as LinkIcon,
  MapPin,
  NotebookPen,
  Paperclip,
  Pencil,
  Phone,
  Sparkles,
  SquareCheckBig,
  Trash,
  UserRound,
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
import { ConfirmDialog } from '@/components/ui/dialog';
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
import { Tabs } from '@/components/ui/tabs';
import { CustomFieldsCard } from '@/features/custom-fields/CustomFieldsCard';
import { ConvertLeadDialog } from '@/features/deals/ConvertLeadDialog';
import { RecordDealsCard } from '@/features/deals/RecordDealsCard';
import { FilesPanel } from '@/features/files/FilesPanel';
import { NotesPanel } from '@/features/notes/NotesPanel';
import { useOwnerOptions } from '@/features/settings/api';
import { TasksPanel } from '@/features/tasks/TasksPanel';
import { usePermission } from '@/hooks/usePermission';
import { isApiError } from '@/lib/api';
import { recentLead, useForgetIfMissing, useTrackRecent } from '@/lib/recent-store';
import { formatCurrency, formatDate, formatDateTime, formatRelative } from '@/lib/utils';
import { useDeleteLead, useLead, useLeadActivity, useUpdateLead } from './api';
import { useCurrency, useLeadStatuses } from './hooks';
import { useLeadDrawer } from './lead-drawer-store';

type Tab = 'overview' | 'tasks' | 'notes' | 'files' | 'activity';
const TABS: Tab[] = ['overview', 'tasks', 'notes', 'files', 'activity'];

function Header({ lead }: { lead: LeadDTO }) {
  const { statuses, get } = useLeadStatuses();
  const owners = useOwnerOptions();
  const currency = useCurrency();
  const update = useUpdateLead();
  const canEdit = usePermission('leads:update');
  const status = get(lead.status);

  const patch = (body: Record<string, unknown>, message: string) =>
    update.mutate({ id: lead.id, body }, { onSuccess: () => toast.success(message) });

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="relative overflow-hidden rounded-2xl border border-border bg-surface p-5 shadow-soft sm:p-6"
    >
      <div
        aria-hidden
        className="pointer-events-none absolute -top-24 -right-24 size-64 rounded-full opacity-20 blur-3xl"
        style={{ backgroundColor: status.color }}
      />
      <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center">
        <Avatar name={lead.fullName} size="xl" />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-2xl font-semibold tracking-tight">{lead.fullName}</h1>
          <p className="mt-0.5 truncate text-sm text-fg-muted">
            {[lead.title, lead.companyName].filter(Boolean).join(' at ') || 'No title or company yet'}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Menu>
              <MenuTrigger asChild disabled={!canEdit}>
                <button
                  type="button"
                  className="group flex items-center gap-1 rounded-full disabled:cursor-default"
                  aria-label="Change status"
                >
                  <StatusPill label={status.label} color={status.color} />
                  {canEdit && (
                    <ChevronDown className="size-3.5 text-fg-subtle transition group-hover:text-fg" />
                  )}
                </button>
              </MenuTrigger>
              <MenuContent align="start">
                <MenuLabel>Status</MenuLabel>
                <MenuRadioGroup
                  value={lead.status}
                  onValueChange={(v) => v !== lead.status && patch({ status: v }, `Moved to ${get(v).label}`)}
                >
                  {statuses.map((s) => (
                    <MenuRadioItem key={s.key} value={s.key}>
                      <span className="size-2 rounded-full" style={{ backgroundColor: s.color }} /> {s.label}
                    </MenuRadioItem>
                  ))}
                </MenuRadioGroup>
              </MenuContent>
            </Menu>

            <Menu>
              <MenuTrigger asChild disabled={!canEdit}>
                <button
                  type="button"
                  aria-label="Change owner"
                  className="flex h-6 items-center gap-1.5 rounded-full border border-border bg-surface px-1 pr-2.5 text-xs text-fg-muted transition hover:border-border-strong disabled:cursor-default"
                >
                  {lead.owner ? (
                    <Avatar name={lead.owner.fullName} size="xs" />
                  ) : (
                    <UserRound className="ml-1 size-3.5" />
                  )}
                  {lead.owner?.fullName ?? 'Unassigned'}
                </button>
              </MenuTrigger>
              <MenuContent align="start" className="max-h-72 overflow-y-auto">
                <MenuLabel>Owner</MenuLabel>
                <MenuRadioGroup
                  value={lead.owner?.id ?? ''}
                  onValueChange={(v) =>
                    patch({ ownerId: v || null }, v ? 'Owner updated' : 'Lead unassigned')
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
            {lead.tags.map((t) => (
              <span key={t} className="rounded-full bg-surface-2 px-2 py-0.5 text-xs text-fg-muted">
                #{t}
              </span>
            ))}
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-start gap-1 sm:items-end">
          <span className="text-xs text-fg-subtle">Estimated value</span>
          <span className="font-mono text-2xl font-semibold tracking-tight tabular">
            {lead.value !== null ? formatCurrency(lead.value, currency) : '—'}
          </span>
        </div>
      </div>
    </motion.div>
  );
}

export function LeadDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const canTasks = usePermission('tasks:view');
  const allowed = TABS.filter((t) => t !== 'tasks' || canTasks);
  const requested = params.get('tab') as Tab | null;
  const tab: Tab = requested && allowed.includes(requested) ? requested : 'overview';
  const lead = useLead(id);
  useTrackRecent(lead.data ? recentLead(lead.data) : null);
  useForgetIfMissing('lead', id, lead.error);
  const activity = useLeadActivity(tab === 'activity' ? id : undefined);
  const openEdit = useLeadDrawer((s) => s.openEdit);
  const remove = useDeleteLead();
  const update = useUpdateLead();
  const canEdit = usePermission('leads:update');
  const canDelete = usePermission('leads:delete');
  const canConvert = usePermission('leads:update', 'deals:manage');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [converting, setConverting] = useState(false);

  const back = (
    <Link to="/leads" className={buttonClasses('ghost', 'sm', '-ml-2 mb-4')}>
      <ArrowLeft className="size-4" /> All leads
    </Link>
  );

  if (lead.isLoading) {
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

  if (lead.isError || !lead.data) {
    const notFound = isApiError(lead.error) && lead.error.status === 404;
    return (
      <div>
        {back}
        <Card>
          <EmptyState
            icon={<UserRound />}
            title={notFound ? 'Lead not found' : "Couldn't load this lead"}
            description={
              notFound
                ? "It may have been deleted, or it's outside what your role can see."
                : lead.error?.message
            }
            action={
              <Link to="/leads" className={buttonClasses('secondary')}>
                Back to leads
              </Link>
            }
          />
        </Card>
      </div>
    );
  }

  const l = lead.data;

  return (
    <div>
      <div className="flex items-center justify-between">
        {back}
        <div className="mb-4 flex gap-2">
          {canConvert && (
            <Button
              size="sm"
              leftIcon={<Sparkles className="size-3.5" />}
              onClick={() => setConverting(true)}
            >
              <span className="hidden sm:inline">Convert to deal</span>
              <span className="sm:hidden">Convert</span>
            </Button>
          )}
          {canEdit && (
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Pencil className="size-3.5" />}
              onClick={() => openEdit(l)}
            >
              Edit
            </Button>
          )}
          {canDelete && (
            <Button
              variant="danger-ghost"
              size="sm"
              leftIcon={<Trash className="size-3.5" />}
              onClick={() => setConfirmDelete(true)}
            >
              Delete
            </Button>
          )}
        </div>
      </div>

      <Header lead={l} />

      <Tabs
        id="lead-detail"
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
        items={(
          [
            { value: 'overview', label: 'Overview', icon: <UserRound /> },
            { value: 'tasks', label: 'Tasks', icon: <SquareCheckBig /> },
            { value: 'notes', label: 'Notes', icon: <NotebookPen /> },
            { value: 'files', label: 'Files', icon: <Paperclip /> },
            { value: 'activity', label: 'Activity', icon: <Activity /> },
          ] as const
        ).filter((i) => allowed.includes(i.value))}
      />

      {tab === 'tasks' ? (
        <TasksPanel related={{ type: 'lead', id: l.id, label: l.fullName }} />
      ) : tab === 'notes' ? (
        <NotesPanel parentType="lead" parentId={l.id} label={l.fullName} />
      ) : tab === 'files' ? (
        <FilesPanel parentType="lead" parentId={l.id} label={l.fullName} />
      ) : tab === 'overview' ? (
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
                    {l.email && (
                      <a href={`mailto:${l.email}`} className="text-primary hover:underline">
                        {l.email}
                      </a>
                    )}
                  </Detail>
                  <Detail icon={<Phone />} label="Phone">
                    {l.phone && (
                      <a href={`tel:${l.phone}`} className="hover:text-primary">
                        {l.phone}
                      </a>
                    )}
                  </Detail>
                  <Detail icon={<Building />} label="Company">
                    {l.company ? (
                      <Link to={`/companies/${l.company.id}`} className="text-primary hover:underline">
                        {l.company.name}
                      </Link>
                    ) : (
                      l.companyName
                    )}
                  </Detail>
                  <Detail icon={<Globe />} label="Website">
                    {l.website && (
                      <ExternalAnchor href={l.website}>
                        {l.website.replace(/^https?:\/\//, '')}
                      </ExternalAnchor>
                    )}
                  </Detail>
                  <Detail icon={<LinkIcon />} label="LinkedIn">
                    {l.linkedinUrl && <ExternalAnchor href={l.linkedinUrl}>View profile</ExternalAnchor>}
                  </Detail>
                  <Detail icon={<MapPin />} label="Location">
                    {[l.city, l.country].filter(Boolean).join(', ') || null}
                  </Detail>
                </motion.dl>
                <div className="mt-4 border-t border-border pt-4">
                  <h4 className="text-xs font-medium text-fg-subtle">Description</h4>
                  <p className="mt-1.5 text-sm leading-relaxed whitespace-pre-wrap text-fg">
                    {l.description ?? <span className="text-fg-subtle">No notes yet.</span>}
                  </p>
                </div>
              </CardContent>
            </Card>
            <CustomFieldsCard
              resource="leads"
              values={l.customFields}
              canEdit={canEdit}
              onSave={(customFields) => update.mutateAsync({ id: l.id, body: { customFields } })}
            />
          </div>

          <div className="space-y-6 lg:self-start">
            <Card>
              <CardHeader>
                <CardTitle>About this lead</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-3 text-sm">
                <div>
                  <div className="flex items-center justify-between text-xs text-fg-subtle">
                    <span>Engagement score</span>
                    <span className="font-mono text-fg tabular">{l.score}/100</span>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-3">
                    <motion.div
                      className="h-full rounded-full bg-gradient-to-r from-primary to-fuchsia-500"
                      initial={{ width: 0 }}
                      animate={{ width: `${Math.min(Math.max(l.score, 0), 100)}%` }}
                      transition={{ type: 'spring', stiffness: 120, damping: 20, delay: 0.1 }}
                    />
                  </div>
                </div>
                <dl className="space-y-2.5">
                  <div className="flex justify-between gap-3">
                    <dt className="text-fg-subtle">Source</dt>
                    <dd>{LEAD_SOURCE_LABELS[l.source] ?? l.source}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-fg-subtle">Created</dt>
                    <dd title={formatDateTime(l.createdAt)}>{formatDate(l.createdAt)}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-fg-subtle">Created by</dt>
                    <dd className="truncate">{l.createdBy?.fullName ?? '—'}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="flex items-center gap-1 text-fg-subtle">
                      <Clock className="size-3.5" /> Last activity
                    </dt>
                    <dd>{formatRelative(l.lastActivityAt ?? l.updatedAt)}</dd>
                  </div>
                </dl>
              </CardContent>
            </Card>
            <RecordDealsCard record={{ type: 'lead', id: l.id, label: l.fullName }} />
          </div>
        </div>
      ) : (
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
                description="Changes to this lead will show up here."
              />
            )}
          </CardContent>
        </Card>
      )}

      {canConvert && <ConvertLeadDialog lead={l} open={converting} onOpenChange={setConverting} />}
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Delete ${l.fullName}?`}
        description="This permanently removes the lead and its history. This can't be undone."
        confirmLabel="Delete lead"
        loading={remove.isPending}
        onConfirm={() =>
          remove.mutate(l.id, {
            onSuccess: () => {
              toast.success(`${l.fullName} deleted`);
              navigate('/leads', { replace: true });
            },
          })
        }
      />
    </div>
  );
}
