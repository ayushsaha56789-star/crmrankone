import type { RelatedRef } from '@rankone/shared';
import { ChevronRight, Plus, SquareCheckBig } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { usePermission } from '@/hooks/usePermission';
import { useTaskList } from './api';
import { QuickAddTask } from './QuickAddTask';
import { AnimatedTaskList, TaskListSkeleton } from './TaskSection';
import { useTaskDialog } from './task-dialog-store';

/** Tasks attached to one lead, company or contact, with quick add. Used on record detail pages. */
export function TasksPanel({ related }: { related: RelatedRef }) {
  const canManage = usePermission('tasks:manage');
  const openCreate = useTaskDialog((s) => s.openCreate);
  const [showDone, setShowDone] = useState(false);
  const base = { relatedType: related.type, relatedId: related.id };
  const open = useTaskList({ ...base, status: 'open', sortBy: 'dueAt:asc', limit: 100 });
  const done = useTaskList({ ...base, status: 'done', sortBy: 'completedAt:desc', limit: 25 });
  const openTasks = open.data?.results ?? [];
  const doneTasks = done.data?.results ?? [];
  const doneTotal = done.data?.totalResults ?? 0;

  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Open tasks</CardTitle>
          <p className="mt-0.5 text-xs text-fg-subtle">
            {open.data ? `${open.data.totalResults} open` : 'Loading…'}
            {doneTotal > 0 && ` · ${doneTotal} completed`}
          </p>
        </div>
        {canManage && (
          <Button
            size="sm"
            variant="secondary"
            leftIcon={<Plus className="size-3.5" />}
            onClick={() => openCreate({ related })}
          >
            New task
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-3 pt-4">
        {canManage && <QuickAddTask related={related} placeholder={`Add a task for ${related.label}…`} />}
        {open.isLoading ? (
          <TaskListSkeleton />
        ) : openTasks.length === 0 ? (
          <EmptyState
            className="py-8"
            icon={<SquareCheckBig />}
            title="No open tasks"
            description={`Plan the next call or follow-up for ${related.label}.`}
          />
        ) : (
          <div className="-mx-3">
            <AnimatedTaskList tasks={openTasks} showRelated={false} />
          </div>
        )}

        {doneTotal > 0 && (
          <div className="border-t border-border pt-2">
            <button
              type="button"
              onClick={() => setShowDone((v) => !v)}
              aria-expanded={showDone}
              className="flex items-center gap-1.5 py-1.5 text-xs font-medium text-fg-muted hover:text-fg"
            >
              <motion.span animate={{ rotate: showDone ? 90 : 0 }}>
                <ChevronRight className="size-3.5" />
              </motion.span>
              Completed ({doneTotal})
            </button>
            <AnimatePresence initial={false}>
              {showDone && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  className="-mx-3 overflow-hidden"
                >
                  <AnimatedTaskList tasks={doneTasks} showRelated={false} compact />
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
