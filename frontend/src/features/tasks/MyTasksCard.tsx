import { AlarmClock, ArrowRight, CalendarDays, PartyPopper, Plus } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Button, buttonClasses } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useClock } from '@/hooks/useClock';
import { usePermission } from '@/hooks/usePermission';
import { dayBounds } from '@/lib/dates';
import { cn } from '@/lib/utils';
import { useTaskList } from './api';
import { AnimatedTaskList, TaskListSkeleton } from './TaskSection';
import { useTaskDialog } from './task-dialog-store';

/** Dashboard card: my overdue tasks and what's due today, with one-click complete. */
export function MyTasksCard() {
  const canManage = usePermission('tasks:manage');
  const openCreate = useTaskDialog((s) => s.openCreate);
  const bounds = dayBounds(useClock());
  const overdue = useTaskList({
    assignee: 'me',
    status: 'open',
    due: 'overdue',
    sortBy: 'dueAt:asc',
    limit: 5,
  });
  const today = useTaskList({
    assignee: 'me',
    status: 'open',
    dueFrom: bounds.now,
    dueTo: bounds.tomorrowStart,
    sortBy: 'dueAt:asc',
    limit: 5,
  });
  const loading = overdue.isLoading || today.isLoading;
  const overdueTotal = overdue.data?.totalResults ?? 0;
  const todayTotal = today.data?.totalResults ?? 0;
  const empty = !loading && overdueTotal === 0 && todayTotal === 0;

  const column = (
    title: string,
    icon: ReactNode,
    total: number,
    tasks: NonNullable<typeof overdue.data>['results'],
    danger?: boolean,
  ) => (
    <div className="min-w-0">
      <div className="mb-1 flex items-center gap-2 px-1 text-xs font-medium text-fg-muted">
        <span className={cn('[&_svg]:size-3.5', danger ? 'text-danger' : 'text-primary')}>{icon}</span>
        {title}
        <span className="rounded-full bg-surface-2 px-1.5 text-[11px] tabular">{total}</span>
      </div>
      {tasks.length ? (
        <div className="-mx-2">
          <AnimatedTaskList tasks={tasks} showAssignee={false} compact />
        </div>
      ) : (
        <p className="px-1 py-3 text-sm text-fg-subtle">
          {danger ? 'Nothing overdue. Nice.' : 'Nothing else due today.'}
        </p>
      )}
    </div>
  );

  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>My tasks</CardTitle>
          <CardDescription>Overdue and due today</CardDescription>
        </div>
        <div className="flex items-center gap-1">
          {canManage && (
            <Button
              variant="ghost"
              size="xs"
              leftIcon={<Plus className="size-3" />}
              onClick={() => openCreate()}
            >
              Add
            </Button>
          )}
          <Link to="/tasks" className={buttonClasses('ghost', 'xs')}>
            All tasks <ArrowRight className="size-3" />
          </Link>
        </div>
      </CardHeader>
      <CardContent className="pt-3">
        {loading ? (
          <TaskListSkeleton rows={3} />
        ) : empty ? (
          <div className="flex items-center gap-3 rounded-xl bg-success-soft/60 px-4 py-4">
            <PartyPopper className="size-5 text-success" />
            <div>
              <p className="text-sm font-medium">You're all caught up</p>
              <p className="text-xs text-fg-muted">Nothing is overdue or due today.</p>
            </div>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {column('Overdue', <AlarmClock />, overdueTotal, overdue.data?.results ?? [], true)}
            {column('Today', <CalendarDays />, todayTotal, today.data?.results ?? [])}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
