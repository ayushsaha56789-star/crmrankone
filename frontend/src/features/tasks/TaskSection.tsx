import type { Paginated, TaskDTO } from '@rankone/shared';
import type { InfiniteData } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { TaskItem } from './TaskItem';

export interface SectionQuery {
  data: InfiniteData<Paginated<TaskDTO>> | undefined;
  isLoading: boolean;
  isError: boolean;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  fetchNextPage: () => unknown;
}

export function sectionTotal(query: SectionQuery): number {
  return query.data?.pages[0]?.totalResults ?? 0;
}

export function TaskListSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-1 px-3 py-1">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-start gap-3 py-2.5">
          <Skeleton className="size-[18px] rounded-full" />
          <div className="flex-1 space-y-1.5">
            <Skeleton className="h-3.5 w-2/3" />
            <Skeleton className="h-2.5 w-1/3" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Animated list of tasks: completed or moved items fold away instead of jumping. */
export function AnimatedTaskList({
  tasks,
  showRelated,
  showAssignee,
  compact,
}: {
  tasks: TaskDTO[];
  showRelated?: boolean;
  showAssignee?: boolean;
  compact?: boolean;
}) {
  return (
    <ul>
      <AnimatePresence initial={false}>
        {tasks.map((task) => (
          <motion.li
            key={task.id}
            layout="position"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ type: 'spring', stiffness: 420, damping: 38, opacity: { duration: 0.15 } }}
            className="overflow-hidden"
          >
            <TaskItem task={task} showRelated={showRelated} showAssignee={showAssignee} compact={compact} />
          </motion.li>
        ))}
      </AnimatePresence>
    </ul>
  );
}

/** One collapsible section of the tasks page (Overdue, Today, …). */
export function TaskSection({
  id,
  title,
  icon,
  tone,
  query,
  open,
  onToggle,
  emptyText,
  showAssignee,
}: {
  id: string;
  title: string;
  icon: ReactNode;
  tone?: 'danger' | 'primary' | 'muted' | 'success';
  query: SectionQuery;
  open: boolean;
  onToggle: () => void;
  emptyText: string;
  showAssignee: boolean;
}) {
  const tasks = query.data?.pages.flatMap((p) => p.results) ?? [];
  const total = sectionTotal(query);
  const toneClass = {
    danger: 'text-danger bg-danger-soft',
    primary: 'text-primary bg-primary-soft',
    muted: 'text-fg-muted bg-surface-2',
    success: 'text-success bg-success-soft',
  }[tone ?? 'muted'];

  return (
    <section
      aria-labelledby={`${id}-heading`}
      className="rounded-2xl border border-border bg-surface shadow-soft"
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center gap-3 px-4 py-3 text-left"
      >
        <motion.span
          animate={{ rotate: open ? 90 : 0 }}
          transition={{ type: 'spring', stiffness: 500, damping: 30 }}
        >
          <ChevronRight className="size-4 text-fg-subtle" />
        </motion.span>
        <span className={cn('flex size-7 items-center justify-center rounded-lg [&_svg]:size-4', toneClass)}>
          {icon}
        </span>
        <h2 id={`${id}-heading`} className="flex-1 text-sm font-semibold tracking-tight">
          {title}
        </h2>
        {query.data && (
          <motion.span
            key={total}
            initial={{ scale: 0.7, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="rounded-full bg-surface-2 px-2 py-0.5 text-xs font-medium text-fg-muted tabular"
          >
            {total}
          </motion.span>
        )}
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 380, damping: 36, opacity: { duration: 0.15 } }}
            className="overflow-hidden"
          >
            <div className="border-t border-border px-1 py-1.5">
              {query.isLoading ? (
                <TaskListSkeleton />
              ) : query.isError ? (
                <p className="px-4 py-5 text-sm text-danger">Couldn't load these tasks.</p>
              ) : tasks.length === 0 ? (
                <p className="px-4 py-5 text-sm text-fg-subtle">{emptyText}</p>
              ) : (
                <>
                  <AnimatedTaskList tasks={tasks} showAssignee={showAssignee} />
                  {query.hasNextPage && (
                    <div className="px-3 pt-1 pb-2">
                      <Button
                        variant="ghost"
                        size="xs"
                        loading={query.isFetchingNextPage}
                        onClick={() => void query.fetchNextPage()}
                      >
                        Show more ({total - tasks.length})
                      </Button>
                    </div>
                  )}
                </>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
