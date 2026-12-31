import {
  GOAL_METRIC_INFO,
  GOAL_STATUS_LABELS,
  GOAL_STATUSES,
  type GoalDTO,
  type GoalPeriod,
} from '@rankone/shared';
import {
  Building,
  CalendarRange,
  Ellipsis,
  Layers,
  Pencil,
  Plus,
  Target,
  Trash,
  TrendingDown,
  TrendingUp,
  UserRound,
  UsersRound,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { AnimatedNumber } from '@/components/motion/AnimatedNumber';
import { fadeUp, staggerContainer } from '@/components/motion/variants';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/components/ui/menu';
import { PageHeader } from '@/components/ui/page-header';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs } from '@/components/ui/tabs';
import { useCurrency } from '@/features/leads/hooks';
import { useClock } from '@/hooks/useClock';
import { cn, formatPercent } from '@/lib/utils';
import { useDeleteGoal, useGoals } from './api';
import { GoalFormDialog } from './GoalFormDialog';
import {
  expectedByNow,
  formatDayRange,
  formatGoalValue,
  GOAL_GROUPS,
  GOAL_STATUS_STYLE,
  PERIOD_SHORT,
  previousChange,
  sortGoals,
  timeLeftLabel,
  type GoalGroup,
} from './goal-utils';
import { GoalProgressBar, GoalRing, GoalSparkline, GoalStatusBadge, MetricIcon } from './GoalVisuals';

const GROUP_LABELS: Record<GoalGroup, string> = {
  all: 'All goals',
  workspace: 'Workspace',
  team: 'Teams',
  user: 'People',
};

const GROUP_ICONS: Record<GoalGroup, ReactNode> = {
  all: <Layers />,
  workspace: <Building />,
  team: <UsersRound />,
  user: <UserRound />,
};

const PREVIOUS_LABEL: Record<Exclude<GoalPeriod, 'custom'>, string> = {
  month: 'Last month',
  quarter: 'Last quarter',
  year: 'Last year',
};

const isGroup = (v: string | null): v is GoalGroup => (GOAL_GROUPS as readonly (string | null)[]).includes(v);

function Assignee({ goal }: { goal: GoalDTO }) {
  const { type, label } = goal.assignee;
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-xs text-fg-subtle">
      {type === 'user' ? (
        <Avatar name={label} size="xs" />
      ) : type === 'team' ? (
        <UsersRound className="size-3.5 shrink-0" />
      ) : (
        <Building className="size-3.5 shrink-0" />
      )}
      <span className="truncate">{label}</span>
    </span>
  );
}

function Previous({ goal, currency }: { goal: GoalDTO; currency: string }) {
  const previous = goal.progress.previous;
  if (!previous || goal.period === 'custom') return null;
  const change = previousChange(goal);
  const up = change !== null && change >= 0;
  return (
    <span className="flex items-center gap-1.5">
      <span className="text-fg-subtle">{PREVIOUS_LABEL[goal.period]}</span>
      <span className="font-mono text-fg-muted tabular">
        {formatGoalValue(goal.metric, previous.current, currency, true)}
      </span>
      {change !== null && (
        <span className={cn('inline-flex items-center gap-0.5', up ? 'text-success' : 'text-danger')}>
          {up ? <TrendingUp className="size-3" /> : <TrendingDown className="size-3" />}
          {formatPercent(Math.abs(change), 0)}
        </span>
      )}
    </span>
  );
}

function GoalCard({
  goal,
  index,
  onEdit,
  onDelete,
}: {
  goal: GoalDTO;
  index: number;
  onEdit: (goal: GoalDTO) => void;
  onDelete: (goal: GoalDTO) => void;
}) {
  const currency = useCurrency();
  const today = useClock();
  const info = GOAL_METRIC_INFO[goal.metric];
  const { progress } = goal;
  const format = (n: number) => formatGoalValue(goal.metric, n, currency, n >= 100_000);
  const expected = expectedByNow(goal);
  const delay = Math.min(index * 0.05, 0.4);
  const accent = GOAL_STATUS_STYLE[progress.status].color;
  const remaining = Math.max(goal.target - progress.current, 0);

  return (
    <motion.div variants={fadeUp} layout className="h-full">
      <Card className="group relative flex h-full flex-col overflow-hidden p-5 transition-shadow hover:shadow-lift">
        <div
          aria-hidden
          className="pointer-events-none absolute -top-16 -right-16 size-40 rounded-full opacity-[0.07] blur-2xl transition-opacity duration-500 group-hover:opacity-20"
          style={{ backgroundColor: accent }}
        />
        <div className="relative flex items-start gap-3">
          <MetricIcon metric={goal.metric} />
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-sm font-semibold tracking-tight" title={goal.name}>
              {goal.name}
            </h3>
            <div className="mt-0.5 flex min-w-0 items-center gap-2">
              <Assignee goal={goal} />
              {goal.pipeline && (
                <span className="truncate text-xs text-fg-subtle">· {goal.pipeline.name}</span>
              )}
            </div>
          </div>
          {goal.canEdit && (
            <Menu>
              <MenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Actions for ${goal.name}`}
                  className="-mt-1 -mr-1.5 opacity-70 group-hover:opacity-100"
                >
                  <Ellipsis className="size-4" />
                </Button>
              </MenuTrigger>
              <MenuContent>
                <MenuItem onSelect={() => onEdit(goal)}>
                  <Pencil /> Edit goal
                </MenuItem>
                <MenuSeparator />
                <MenuItem danger onSelect={() => onDelete(goal)}>
                  <Trash /> Delete goal
                </MenuItem>
              </MenuContent>
            </Menu>
          )}
        </div>

        <div className="relative mt-4 flex items-end justify-between gap-3">
          <div className="min-w-0">
            <AnimatedNumber
              value={progress.current}
              format={format}
              className="block truncate font-mono text-[26px] leading-none font-semibold tracking-tight tabular"
            />
            <p className="mt-1.5 truncate text-xs text-fg-subtle">
              {info.verb} of <span className="font-medium text-fg-muted">{format(goal.target)}</span>
              {progress.status !== 'achieved' && progress.status !== 'missed' && remaining > 0 && (
                <> · {format(remaining)} to go</>
              )}
            </p>
          </div>
          <GoalRing ratio={progress.ratio} status={progress.status} delay={delay} />
        </div>

        <div className="relative mt-4 flex items-center justify-between gap-2">
          <GoalStatusBadge status={progress.status} />
          <span className="text-xs text-fg-subtle">{timeLeftLabel(progress, today)}</span>
        </div>
        <div className="relative mt-2.5">
          <GoalProgressBar
            goal={goal}
            delay={delay}
            expectedLabel={`Expected by today: ${format(expected)}`}
          />
        </div>

        <div className="relative mt-3 -mx-1">
          <GoalSparkline goal={goal} />
        </div>

        <div className="relative mt-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-border pt-3 text-xs">
          <span className="flex items-center gap-1.5 text-fg-muted">
            <CalendarRange className="size-3.5 text-fg-subtle" />
            {goal.period !== 'custom' && <span>{PERIOD_SHORT[goal.period]} ·</span>}
            {formatDayRange(progress.startDate, progress.endDate, today)}
          </span>
          <Previous goal={goal} currency={currency} />
        </div>
      </Card>
    </motion.div>
  );
}

function GoalsSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <Skeleton key={i} className="h-72 rounded-2xl" />
      ))}
    </div>
  );
}

function StatusSummary({ goals }: { goals: GoalDTO[] }) {
  const counts = GOAL_STATUSES.map((s) => ({
    status: s,
    count: goals.filter((g) => g.progress.status === s).length,
  })).filter((c) => c.count > 0);
  if (!counts.length) return null;
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {counts.map((c) => (
        <span key={c.status} className="inline-flex items-center gap-1.5">
          <span
            className="size-1.5 rounded-full"
            style={{ backgroundColor: GOAL_STATUS_STYLE[c.status].color }}
            aria-hidden
          />
          <span className="font-medium text-fg tabular">{c.count}</span>{' '}
          {GOAL_STATUS_LABELS[c.status].toLowerCase()}
        </span>
      ))}
    </span>
  );
}

export function GoalsPage() {
  const goals = useGoals();
  const remove = useDeleteGoal();
  const [params, setParams] = useSearchParams();
  const requested = params.get('group');
  const group: GoalGroup = isGroup(requested) ? requested : 'all';
  const [dialog, setDialog] = useState<{ open: boolean; goal: GoalDTO | null }>({ open: false, goal: null });
  const [toDelete, setToDelete] = useState<GoalDTO | null>(null);

  const all = useMemo(() => sortGoals(goals.data ?? []), [goals.data]);
  const counts = useMemo(() => {
    const out: Record<GoalGroup, number> = { all: all.length, workspace: 0, team: 0, user: 0 };
    for (const g of all) out[g.assignee.type] += 1;
    return out;
  }, [all]);
  const shown = group === 'all' ? all : all.filter((g) => g.assignee.type === group);

  const setGroup = (next: GoalGroup) =>
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        if (next === 'all') p.delete('group');
        else p.set('group', next);
        return p;
      },
      { replace: true },
    );

  const openCreate = () => setDialog({ open: true, goal: null });
  const openEdit = (goal: GoalDTO) => setDialog({ open: true, goal });

  const confirmDelete = () => {
    if (!toDelete) return;
    const name = toDelete.name;
    remove.mutate(toDelete.id, {
      onSuccess: () => {
        toast.success('Goal deleted', { description: name });
        setToDelete(null);
      },
    });
  };

  return (
    <div>
      <PageHeader
        title="Goals"
        description={
          all.length ? (
            <StatusSummary goals={all} />
          ) : (
            'Targets for revenue, deals, leads and tasks, with progress that updates live.'
          )
        }
        actions={
          <Button leftIcon={<Plus className="size-4" />} onClick={openCreate}>
            New goal
          </Button>
        }
      />

      {goals.isPending ? (
        <GoalsSkeleton />
      ) : goals.isError ? (
        <Card>
          <EmptyState
            icon={<Target />}
            title="Couldn't load goals"
            description={goals.error.message}
            action={
              <Button variant="secondary" onClick={() => void goals.refetch()}>
                Try again
              </Button>
            }
          />
        </Card>
      ) : all.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Target />}
            title="No goals yet"
            description="Set a target for revenue won, deals, new leads or completed tasks. Progress, pace and last period's result update on their own."
            action={
              <Button leftIcon={<Plus className="size-4" />} onClick={openCreate}>
                Set your first goal
              </Button>
            }
          />
        </Card>
      ) : (
        <>
          {(counts.workspace > 0 ? 1 : 0) + (counts.team > 0 ? 1 : 0) + (counts.user > 0 ? 1 : 0) > 1 && (
            <Tabs
              id="goal-groups"
              className="mb-5"
              value={group}
              onChange={setGroup}
              items={GOAL_GROUPS.filter((g) => g === 'all' || counts[g] > 0).map((g) => ({
                value: g,
                label: GROUP_LABELS[g],
                icon: GROUP_ICONS[g],
                count: counts[g],
              }))}
            />
          )}
          <AnimatePresence mode="wait">
            <motion.div
              key={group}
              variants={staggerContainer}
              initial="hidden"
              animate="show"
              exit={{ opacity: 0, transition: { duration: 0.1 } }}
              className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3"
            >
              {shown.map((goal, i) => (
                <GoalCard key={goal.id} goal={goal} index={i} onEdit={openEdit} onDelete={setToDelete} />
              ))}
            </motion.div>
          </AnimatePresence>
          {shown.length === 0 && (
            <p className="py-10 text-center text-sm text-fg-subtle">
              No {GROUP_LABELS[group].toLowerCase()} goals.
            </p>
          )}
        </>
      )}

      <GoalFormDialog
        open={dialog.open}
        goal={dialog.goal}
        onOpenChange={(open) => setDialog((d) => ({ ...d, open }))}
      />
      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => !open && setToDelete(null)}
        title="Delete this goal?"
        description={
          toDelete
            ? `“${toDelete.name}” will be removed for everyone. The records it counted aren’t affected.`
            : ''
        }
        confirmLabel="Delete goal"
        loading={remove.isPending}
        onConfirm={confirmDelete}
      />
    </div>
  );
}
