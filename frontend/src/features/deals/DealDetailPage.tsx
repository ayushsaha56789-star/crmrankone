import { daysBetween, type DealDTO, type DealStageDef, type PipelineDTO } from '@rankone/shared';
import {
  Activity,
  ArrowLeft,
  Building,
  CalendarClock,
  Check,
  ChevronDown,
  Clock,
  ContactRound,
  Handshake,
  NotebookPen,
  Paperclip,
  Pencil,
  Percent,
  RotateCcw,
  SquareCheckBig,
  SquareKanban,
  Trash,
  Trophy,
  UserRound,
  XCircle,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { ActivityTimeline } from '@/components/activity/ActivityTimeline';
import { AnimatedNumber } from '@/components/motion/AnimatedNumber';
import { staggerContainer } from '@/components/motion/variants';
import { Avatar } from '@/components/ui/avatar';
import { Button, buttonClasses } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Detail } from '@/components/ui/detail';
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
import { CompanyLogo } from '@/features/companies/CompanyLogo';
import { CustomFieldsCard } from '@/features/custom-fields/CustomFieldsCard';
import { FilesPanel } from '@/features/files/FilesPanel';
import { useCurrency } from '@/features/leads/hooks';
import { NotesPanel } from '@/features/notes/NotesPanel';
import { useOwnerOptions } from '@/features/settings/api';
import { TasksPanel } from '@/features/tasks/TasksPanel';
import { usePermission } from '@/hooks/usePermission';
import { isApiError } from '@/lib/api';
import { recentDeal, useForgetIfMissing, useTrackRecent } from '@/lib/recent-store';
import { cn, formatCurrency, formatDate, formatDateTime, formatRelative } from '@/lib/utils';
import { useDeal, useDealActivity, useDeleteDeal, usePipelineIndex, useUpdateDeal } from './api';
import { CloseDealDialog, type DealOutcome } from './CloseDealDialog';
import { useDealDrawer } from './deal-drawer-store';
import { CloseDate, DealStatusPill, RottingBadge, rottingDays } from './meta';

type Tab = 'overview' | 'tasks' | 'notes' | 'files' | 'activity';
const TABS: Tab[] = ['overview', 'tasks', 'notes', 'files', 'activity'];

/** The pipeline as a row of steps: where the deal is, and a click to move it. */
function StageTrack({
  deal,
  pipeline,
  canEdit,
  onMove,
  moving,
}: {
  deal: DealDTO;
  pipeline: PipelineDTO | undefined;
  canEdit: boolean;
  onMove: (stage: DealStageDef) => void;
  moving: boolean;
}) {
  const stages = pipeline?.stages ?? [];
  const current = stages.findIndex((s) => s.key === deal.stage);
  const open = deal.status === 'open';
  return (
    <ol
      className="flex gap-1 overflow-x-auto pb-1"
      aria-label={`Stages of ${pipeline?.name ?? 'the pipeline'}`}
    >
      {stages.map((stage, i) => {
        const reached = deal.status === 'won' || i <= current;
        const here = i === current;
        const tone =
          deal.status === 'won'
            ? 'bg-success text-white'
            : deal.status === 'lost' && here
              ? 'bg-danger text-white'
              : reached
                ? 'text-white'
                : 'bg-surface-2 text-fg-muted hover:bg-surface-3 hover:text-fg';
        return (
          <li key={stage.key} className="min-w-28 flex-1">
            <button
              type="button"
              disabled={!open || !canEdit || here || moving}
              onClick={() => onMove(stage)}
              aria-current={here ? 'step' : undefined}
              title={open && canEdit && !here ? `Move to ${stage.label}` : stage.label}
              className={cn(
                'relative flex h-9 w-full items-center justify-center gap-1.5 overflow-hidden px-3 text-xs font-medium whitespace-nowrap transition-colors disabled:cursor-default',
                i === 0 ? 'rounded-l-lg' : '',
                i === stages.length - 1 ? 'rounded-r-lg' : '',
                tone,
              )}
              style={reached && deal.status === 'open' ? { backgroundColor: stage.color } : undefined}
            >
              {here && open && (
                <motion.span
                  layoutId="deal-stage-glow"
                  className="absolute inset-0 bg-white/15"
                  transition={{ type: 'spring', stiffness: 400, damping: 34 }}
                />
              )}
              {reached && !here && <Check className="relative size-3.5 shrink-0" />}
              {deal.status === 'lost' && here && <XCircle className="relative size-3.5 shrink-0" />}
              <span className="relative truncate">{stage.label}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function Header({
  deal,
  pipeline,
  onClose,
}: {
  deal: DealDTO;
  pipeline: PipelineDTO | undefined;
  onClose: (outcome: DealOutcome) => void;
}) {
  const owners = useOwnerOptions();
  const currency = useCurrency();
  const update = useUpdateDeal();
  const canEdit = usePermission('deals:manage');
  const stage = pipeline?.stages.find((s) => s.key === deal.stage);
  const quiet = rottingDays(deal, stage);
  const glow =
    deal.status === 'won' ? '#10b981' : deal.status === 'lost' ? '#ef4444' : (stage?.color ?? '#6366f1');

  const patch = (body: Record<string, unknown>, message: string) =>
    update.mutate({ id: deal.id, body }, { onSuccess: () => toast.success(message) });

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="relative overflow-hidden rounded-2xl border border-border bg-surface p-5 shadow-soft sm:p-6"
    >
      <div
        aria-hidden
        className="pointer-events-none absolute -top-24 -right-24 size-64 rounded-full opacity-20 blur-3xl"
        style={{ backgroundColor: glow }}
      />
      <div className="relative flex flex-col gap-5 sm:flex-row sm:items-start">
        <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-primary-soft text-primary">
          <Handshake className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-semibold tracking-tight break-words">{deal.title}</h1>
          <p className="mt-0.5 truncate text-sm text-fg-muted">
            {[deal.company?.name, deal.contact?.fullName].filter(Boolean).join(' · ') ||
              'No company or contact yet'}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <DealStatusPill status={deal.status} />
            <Menu>
              <MenuTrigger asChild disabled={!canEdit}>
                <button
                  type="button"
                  aria-label="Change owner"
                  className="flex h-6 items-center gap-1.5 rounded-full border border-border bg-surface px-1 pr-2.5 text-xs text-fg-muted transition hover:border-border-strong disabled:cursor-default"
                >
                  {deal.owner ? (
                    <Avatar name={deal.owner.fullName} size="xs" />
                  ) : (
                    <UserRound className="ml-1 size-3.5" />
                  )}
                  {deal.owner?.fullName ?? 'Unassigned'}
                  {canEdit && <ChevronDown className="size-3 opacity-60" />}
                </button>
              </MenuTrigger>
              <MenuContent align="start" className="max-h-72 overflow-y-auto">
                <MenuLabel>Owner</MenuLabel>
                <MenuRadioGroup
                  value={deal.owner?.id ?? ''}
                  onValueChange={(v) =>
                    patch({ ownerId: v || null }, v ? 'Owner updated' : 'Deal unassigned')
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
            {quiet !== null && <RottingBadge days={quiet} />}
            {deal.tags.map((t) => (
              <span key={t} className="rounded-full bg-surface-2 px-2 py-0.5 text-xs text-fg-muted">
                #{t}
              </span>
            ))}
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-start gap-1 sm:items-end">
          <span className="text-xs text-fg-subtle">Deal value</span>
          <span className="font-mono text-2xl font-semibold tracking-tight tabular">
            <AnimatedNumber value={deal.value} format={(v) => formatCurrency(v, currency)} />
          </span>
          {deal.status === 'open' && (
            <span className="text-xs text-fg-muted tabular">
              {formatCurrency(deal.weightedValue, currency)} weighted · {deal.probability}%
            </span>
          )}
          {canEdit && (
            <div className="mt-2 flex gap-2">
              {deal.status === 'open' ? (
                <>
                  <Button
                    size="sm"
                    variant="secondary"
                    leftIcon={<XCircle className="size-3.5 text-danger" />}
                    onClick={() => onClose('lost')}
                  >
                    Lost
                  </Button>
                  <Button
                    size="sm"
                    className="bg-success hover:brightness-110"
                    leftIcon={<Trophy className="size-3.5" />}
                    onClick={() => onClose('won')}
                  >
                    Won
                  </Button>
                </>
              ) : (
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<RotateCcw className="size-3.5" />}
                  loading={update.isPending}
                  onClick={() => patch({ status: 'open' }, 'Deal reopened')}
                >
                  Reopen
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
      <div className="relative mt-5">
        <StageTrack
          deal={deal}
          pipeline={pipeline}
          canEdit={canEdit}
          moving={update.isPending}
          onMove={(s) => patch({ stage: s.key }, `Moved to ${s.label}`)}
        />
      </div>
      {deal.status !== 'open' && (
        <div
          className={cn(
            'relative mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl px-3.5 py-2.5 text-sm',
            deal.status === 'won' ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger',
          )}
        >
          {deal.status === 'won' ? <Trophy className="size-4" /> : <XCircle className="size-4" />}
          <span className="font-medium">
            {deal.status === 'won' ? 'Won' : 'Lost'} {deal.closedAt ? formatDate(deal.closedAt) : ''}
          </span>
          {(deal.wonReason ?? deal.lostReason) && (
            <span className="text-fg">· {deal.wonReason ?? deal.lostReason}</span>
          )}
          {deal.closeNote && <span className="w-full text-fg-muted sm:w-auto">“{deal.closeNote}”</span>}
        </div>
      )}
    </motion.div>
  );
}

export function DealDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const canTasks = usePermission('tasks:view');
  const allowed = TABS.filter((t) => t !== 'tasks' || canTasks);
  const requested = params.get('tab') as Tab | null;
  const tab: Tab = requested && allowed.includes(requested) ? requested : 'overview';
  const deal = useDeal(id);
  useTrackRecent(deal.data ? recentDeal(deal.data) : null);
  useForgetIfMissing('deal', id, deal.error);
  const activity = useDealActivity(tab === 'activity' ? id : undefined);
  const { byId } = usePipelineIndex();
  const currency = useCurrency();
  const openEdit = useDealDrawer((s) => s.openEdit);
  const remove = useDeleteDeal();
  const update = useUpdateDeal();
  const canEdit = usePermission('deals:manage');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [closing, setClosing] = useState<DealOutcome | null>(null);

  const back = (
    <Link to="/deals" className={buttonClasses('ghost', 'sm', '-ml-2 mb-4')}>
      <ArrowLeft className="size-4" /> All deals
    </Link>
  );

  if (deal.isLoading) {
    return (
      <div>
        {back}
        <Skeleton className="h-56 w-full rounded-2xl" />
        <div className="mt-6 grid gap-6 lg:grid-cols-3">
          <Skeleton className="h-72 rounded-2xl lg:col-span-2" />
          <Skeleton className="h-72 rounded-2xl" />
        </div>
      </div>
    );
  }

  if (deal.isError || !deal.data) {
    const notFound = isApiError(deal.error) && deal.error.status === 404;
    return (
      <div>
        {back}
        <Card>
          <EmptyState
            icon={<Handshake />}
            title={notFound ? 'Deal not found' : "Couldn't load this deal"}
            description={
              notFound
                ? "It may have been deleted, or it's outside what your role can see."
                : deal.error?.message
            }
            action={
              <Link to="/deals" className={buttonClasses('secondary')}>
                Back to deals
              </Link>
            }
          />
        </Card>
      </div>
    );
  }

  const d = deal.data;
  const pipeline = byId.get(d.pipeline.id);
  const stage = pipeline?.stages.find((s) => s.key === d.stage);
  const label = d.title;

  return (
    <div>
      <div className="flex items-center justify-between">
        {back}
        <div className="mb-4 flex gap-2">
          {canEdit && (
            <>
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Pencil className="size-3.5" />}
                onClick={() => openEdit(d)}
              >
                Edit
              </Button>
              <Button
                variant="danger-ghost"
                size="sm"
                leftIcon={<Trash className="size-3.5" />}
                onClick={() => setConfirmDelete(true)}
              >
                Delete
              </Button>
            </>
          )}
        </div>
      </div>

      <Header deal={d} pipeline={pipeline} onClose={setClosing} />

      <Tabs
        id="deal-detail"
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
            { value: 'overview', label: 'Overview', icon: <Handshake /> },
            { value: 'tasks', label: 'Tasks', icon: <SquareCheckBig /> },
            { value: 'notes', label: 'Notes', icon: <NotebookPen /> },
            { value: 'files', label: 'Files', icon: <Paperclip /> },
            { value: 'activity', label: 'Activity', icon: <Activity /> },
          ] as const
        ).filter((i) => allowed.includes(i.value))}
      />

      {tab === 'tasks' ? (
        <TasksPanel related={{ type: 'deal', id: d.id, label }} />
      ) : tab === 'notes' ? (
        <NotesPanel parentType="deal" parentId={d.id} label={label} />
      ) : tab === 'files' ? (
        <FilesPanel parentType="deal" parentId={d.id} label={label} />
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
                  <Detail icon={<Building />} label="Company">
                    {d.company && (
                      <Link
                        to={`/companies/${d.company.id}`}
                        className="inline-flex items-center gap-2 text-primary hover:underline"
                      >
                        <CompanyLogo name={d.company.name} size="xs" />
                        {d.company.name}
                      </Link>
                    )}
                  </Detail>
                  <Detail icon={<ContactRound />} label="Contact">
                    {d.contact && (
                      <span className="flex min-w-0 flex-col">
                        <Link to={`/contacts/${d.contact.id}`} className="text-primary hover:underline">
                          {d.contact.fullName}
                        </Link>
                        {d.contact.email && (
                          <a href={`mailto:${d.contact.email}`} className="truncate text-xs text-fg-muted">
                            {d.contact.email}
                          </a>
                        )}
                      </span>
                    )}
                  </Detail>
                  <Detail icon={<CalendarClock />} label="Expected close">
                    {d.expectedCloseDate && <CloseDate deal={d} />}
                  </Detail>
                  <Detail icon={<SquareKanban />} label="Pipeline">
                    {d.pipeline.name}
                    {stage ? ` · ${stage.label}` : ''}
                  </Detail>
                  <Detail icon={<Percent />} label="Win probability">
                    <span className="tabular">
                      {d.probability}%
                      <span className="ml-1.5 text-xs text-fg-subtle">
                        {d.status !== 'open' ? '' : d.customProbability ? 'set by hand' : 'from the stage'}
                      </span>
                    </span>
                  </Detail>
                  <Detail icon={<UserRound />} label="Converted from">
                    {d.lead && (
                      <Link to={`/leads/${d.lead.id}`} className="text-primary hover:underline">
                        {d.lead.fullName}
                      </Link>
                    )}
                  </Detail>
                </motion.dl>
                <div className="mt-4 border-t border-border pt-4">
                  <h4 className="text-xs font-medium text-fg-subtle">Description</h4>
                  <p className="mt-1.5 text-sm leading-relaxed whitespace-pre-wrap text-fg">
                    {d.description ?? <span className="text-fg-subtle">No description yet.</span>}
                  </p>
                </div>
              </CardContent>
            </Card>
            <CustomFieldsCard
              resource="deals"
              values={d.customFields}
              canEdit={canEdit}
              onSave={(customFields) => update.mutateAsync({ id: d.id, body: { customFields } })}
            />
          </div>

          <Card className="lg:self-start">
            <CardHeader>
              <CardTitle>Forecast</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 pt-3 text-sm">
              <div>
                <div className="flex items-center justify-between text-xs text-fg-subtle">
                  <span>Chance to win</span>
                  <span className="font-mono text-fg tabular">{d.probability}%</span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-3">
                  <motion.div
                    className={cn(
                      'h-full rounded-full',
                      d.status === 'lost'
                        ? 'bg-danger'
                        : d.status === 'won'
                          ? 'bg-success'
                          : 'bg-gradient-to-r from-primary to-fuchsia-500',
                    )}
                    initial={{ width: 0 }}
                    animate={{ width: `${Math.min(Math.max(d.probability, 0), 100)}%` }}
                    transition={{ type: 'spring', stiffness: 120, damping: 20, delay: 0.1 }}
                  />
                </div>
              </div>
              <dl className="space-y-2.5">
                {d.status === 'open' && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-fg-subtle">Weighted value</dt>
                    <dd className="font-mono tabular">{formatCurrency(d.weightedValue, currency)}</dd>
                  </div>
                )}
                {d.status === 'open' && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-fg-subtle">In this stage</dt>
                    <dd className="tabular">
                      {daysBetween(d.stageEnteredAt)} day{daysBetween(d.stageEnteredAt) === 1 ? '' : 's'}
                    </dd>
                  </div>
                )}
                {d.closedAt && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-fg-subtle">Closed</dt>
                    <dd title={formatDateTime(d.closedAt)}>{formatDate(d.closedAt)}</dd>
                  </div>
                )}
                <div className="flex justify-between gap-3">
                  <dt className="text-fg-subtle">Created</dt>
                  <dd title={formatDateTime(d.createdAt)}>{formatDate(d.createdAt)}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-fg-subtle">Created by</dt>
                  <dd className="truncate">{d.createdBy?.fullName ?? '—'}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="flex items-center gap-1 text-fg-subtle">
                    <Clock className="size-3.5" /> Last activity
                  </dt>
                  <dd>{formatRelative(d.lastActivityAt ?? d.updatedAt)}</dd>
                </div>
              </dl>
            </CardContent>
          </Card>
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
                description="Changes to this deal will show up here."
              />
            )}
          </CardContent>
        </Card>
      )}

      <CloseDealDialog
        deal={closing ? d : null}
        outcome={closing}
        onOpenChange={(open) => !open && setClosing(null)}
      />
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Delete ${d.title}?`}
        description="This permanently removes the deal with its tasks, notes and files. This can't be undone."
        confirmLabel="Delete deal"
        loading={remove.isPending}
        onConfirm={() =>
          remove.mutate(d.id, {
            onSuccess: () => {
              toast.success(`${d.title} deleted`);
              navigate('/deals', { replace: true });
            },
          })
        }
      />
    </div>
  );
}
