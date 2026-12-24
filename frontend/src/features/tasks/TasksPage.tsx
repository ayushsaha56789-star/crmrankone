import {
  TASK_PRIORITIES,
  TASK_PRIORITY_LABELS,
  TASK_TYPE_LABELS,
  TASK_TYPES,
  type TaskPriority,
  type TaskType,
} from '@rankone/shared';
import {
  AlarmClock,
  CalendarDays,
  CalendarRange,
  CircleCheckBig,
  FunnelX,
  Inbox,
  PartyPopper,
  Plus,
  UserRound,
  Users,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useState } from 'react';
import { useSearchParams } from 'react-router';
import { AnimatedNumber } from '@/components/motion/AnimatedNumber';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { Segmented } from '@/components/ui/tabs';
import { MultiFilter } from '@/features/leads/LeadFilters';
import { useClock } from '@/hooks/useClock';
import { usePermission } from '@/hooks/usePermission';
import { dayBounds } from '@/lib/dates';
import { cn } from '@/lib/utils';
import { useTaskSection, useTaskSummary, type TaskQuery } from './api';
import { QuickAddTask } from './QuickAddTask';
import { sectionTotal, TaskSection } from './TaskSection';
import { useTaskDialog } from './task-dialog-store';

type Scope = 'mine' | 'everyone';
type SectionKey = 'overdue' | 'today' | 'upcoming' | 'none' | 'done';

const csv = (value: string | null) => (value ? value.split(',').filter(Boolean) : []);

function useTaskPageFilters() {
  const [params, setParams] = useSearchParams();
  const scope: Scope = params.get('scope') === 'everyone' ? 'everyone' : 'mine';
  const type = csv(params.get('type')).filter((t): t is TaskType =>
    (TASK_TYPES as readonly string[]).includes(t),
  );
  const priority = csv(params.get('priority')).filter((p): p is TaskPriority =>
    (TASK_PRIORITIES as readonly string[]).includes(p),
  );
  const update = useCallback(
    (patch: Partial<{ scope: Scope; type: string[]; priority: string[] }>) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [key, value] of Object.entries(patch)) {
            const str = Array.isArray(value) ? value.join(',') : String(value ?? '');
            if (!str || (key === 'scope' && str === 'mine')) next.delete(key);
            else next.set(key, str);
          }
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );
  return { scope, type, priority, update };
}

function SummaryPill({
  label,
  value,
  tone,
}: {
  label: string;
  value: number | undefined;
  tone: 'danger' | 'primary' | 'muted';
}) {
  return (
    <div
      className={cn(
        'flex min-w-24 flex-col rounded-xl border px-3.5 py-2',
        tone === 'danger' && value ? 'border-danger/30 bg-danger-soft' : 'border-border bg-surface',
      )}
    >
      <span className="text-[11px] font-medium text-fg-subtle">{label}</span>
      <AnimatedNumber
        value={value ?? 0}
        className={cn(
          'font-mono text-xl font-semibold tabular',
          tone === 'danger' && value ? 'text-danger' : tone === 'primary' ? 'text-primary' : 'text-fg',
        )}
      />
    </div>
  );
}

export function TasksPage() {
  const { scope, type, priority, update } = useTaskPageFilters();
  const canManage = usePermission('tasks:manage');
  const openCreate = useTaskDialog((s) => s.openCreate);
  const summary = useTaskSummary();
  const now = useClock();
  const [openSections, setOpenSections] = useState<Record<SectionKey, boolean>>({
    overdue: true,
    today: true,
    upcoming: true,
    none: true,
    done: false,
  });
  const toggle = (key: SectionKey) => setOpenSections((s) => ({ ...s, [key]: !s[key] }));

  // Query keys are hashed by value, so rebuilding these each render is cheap
  // and a fresh filter array from the URL doesn't trigger a refetch.
  const bounds = dayBounds(now);
  const common: TaskQuery = {
    assignee: scope === 'mine' ? 'me' : undefined,
    type,
    priority,
    limit: 25,
  };
  const queries = {
    overdue: { ...common, status: 'open', due: 'overdue', sortBy: 'dueAt:asc' },
    today: {
      ...common,
      status: 'open',
      dueFrom: bounds.now,
      dueTo: bounds.tomorrowStart,
      sortBy: 'dueAt:asc',
    },
    upcoming: { ...common, status: 'open', dueFrom: bounds.tomorrowStart, sortBy: 'dueAt:asc' },
    none: { ...common, status: 'open', due: 'none', sortBy: 'createdAt:desc' },
    done: { ...common, status: 'done', sortBy: 'completedAt:desc' },
  } satisfies Record<SectionKey, TaskQuery>;

  const overdue = useTaskSection(queries.overdue);
  const today = useTaskSection(queries.today);
  const upcoming = useTaskSection(queries.upcoming);
  const none = useTaskSection(queries.none);
  const done = useTaskSection(queries.done, openSections.done);

  const openLoaded = [overdue, today, upcoming, none].every((q) => q.data);
  const openTotal = [overdue, today, upcoming, none].reduce((sum, q) => sum + sectionTotal(q), 0);
  const filtered = type.length > 0 || priority.length > 0;

  return (
    <div>
      <PageHeader
        title="Tasks"
        description="Calls, emails and follow-ups, sorted by when they're due."
        actions={
          <>
            <Segmented
              id="task-scope"
              value={scope}
              onChange={(next) => update({ scope: next })}
              items={[
                { value: 'mine', label: 'My tasks', icon: <UserRound /> },
                { value: 'everyone', label: 'Everyone', icon: <Users /> },
              ]}
            />
            {canManage && (
              <Button leftIcon={<Plus className="size-4" />} onClick={() => openCreate()}>
                New task
              </Button>
            )}
          </>
        }
      />

      {scope === 'mine' && (
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-5 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap"
          aria-label="My open tasks"
        >
          <SummaryPill label="Overdue" value={summary.data?.overdue} tone="danger" />
          <SummaryPill label="Due today" value={summary.data?.today} tone="primary" />
          <SummaryPill label="Upcoming" value={summary.data?.upcoming} tone="muted" />
          <SummaryPill label="No date" value={summary.data?.noDueDate} tone="muted" />
        </motion.div>
      )}

      <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center">
        {canManage && <QuickAddTask className="lg:max-w-xl lg:flex-1" />}
        <div className="flex flex-wrap items-center gap-2">
          <MultiFilter
            label="Type"
            options={TASK_TYPES.map((t) => ({ value: t, label: TASK_TYPE_LABELS[t] }))}
            selected={type}
            onChange={(next) => update({ type: next })}
          />
          <MultiFilter
            label="Priority"
            options={TASK_PRIORITIES.map((p) => ({ value: p, label: TASK_PRIORITY_LABELS[p] }))}
            selected={priority}
            onChange={(next) => update({ priority: next })}
          />
          <AnimatePresence>
            {filtered && (
              <motion.div
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
              >
                <Button
                  variant="ghost"
                  size="sm"
                  leftIcon={<FunnelX className="size-3.5" />}
                  onClick={() => update({ type: [], priority: [] })}
                >
                  Clear filters
                </Button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {openLoaded && openTotal === 0 && (
        <Card className="mb-4">
          <EmptyState
            icon={filtered ? <Inbox /> : <PartyPopper />}
            title={filtered ? 'No open tasks match these filters' : "You're all caught up"}
            description={
              filtered
                ? 'Try another type or priority.'
                : scope === 'mine'
                  ? 'Nothing is assigned to you right now. Add a task above or check what the team is doing.'
                  : 'Nobody on the team has open tasks.'
            }
            action={
              scope === 'mine' && !filtered ? (
                <Button variant="secondary" onClick={() => update({ scope: 'everyone' })}>
                  See everyone's tasks
                </Button>
              ) : undefined
            }
          />
        </Card>
      )}

      <div className="space-y-3">
        {(!openLoaded || sectionTotal(overdue) > 0) && (
          <TaskSection
            id="tasks-overdue"
            title="Overdue"
            icon={<AlarmClock />}
            tone="danger"
            query={overdue}
            open={openSections.overdue}
            onToggle={() => toggle('overdue')}
            emptyText="Nothing overdue."
            showAssignee={scope === 'everyone'}
          />
        )}
        {(!openLoaded || openTotal > 0) && (
          <>
            <TaskSection
              id="tasks-today"
              title="Today"
              icon={<CalendarDays />}
              tone="primary"
              query={today}
              open={openSections.today}
              onToggle={() => toggle('today')}
              emptyText="Nothing else due today."
              showAssignee={scope === 'everyone'}
            />
            <TaskSection
              id="tasks-upcoming"
              title="Upcoming"
              icon={<CalendarRange />}
              query={upcoming}
              open={openSections.upcoming}
              onToggle={() => toggle('upcoming')}
              emptyText="Nothing scheduled after today."
              showAssignee={scope === 'everyone'}
            />
            {(!openLoaded || sectionTotal(none) > 0) && (
              <TaskSection
                id="tasks-none"
                title="No due date"
                icon={<Inbox />}
                query={none}
                open={openSections.none}
                onToggle={() => toggle('none')}
                emptyText="Every task has a due date."
                showAssignee={scope === 'everyone'}
              />
            )}
          </>
        )}
        <TaskSection
          id="tasks-done"
          title="Completed"
          icon={<CircleCheckBig />}
          tone="success"
          query={done}
          open={openSections.done}
          onToggle={() => toggle('done')}
          emptyText="Completed tasks show up here."
          showAssignee={scope === 'everyone'}
        />
      </div>
    </div>
  );
}
