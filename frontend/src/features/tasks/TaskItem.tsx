import { TASK_PRIORITY_LABELS, TASK_TYPE_LABELS, type TaskDTO } from '@rankone/shared';
import { Bell, Building2, CalendarDays, Ellipsis, Flag, Pencil, Trash, UserRound } from 'lucide-react';
import { motion } from 'motion/react';
import { useState } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, Tooltip } from '@/components/ui/menu';
import { usePermission } from '@/hooks/usePermission';
import { formatDue, isOverdue } from '@/lib/dates';
import { cn, formatDateTime } from '@/lib/utils';
import { useDeleteTask, useSetTaskStatus } from './api';
import { PRIORITY_TONE, TASK_TYPE_ICONS } from './meta';
import { useTaskDialog } from './task-dialog-store';

/** Round check button: springs on press, draws the tick when done. */
export function TaskCheck({
  done,
  onToggle,
  disabled,
  label,
}: {
  done: boolean;
  onToggle: () => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <motion.button
      type="button"
      role="checkbox"
      aria-checked={done}
      aria-label={label}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      whileTap={{ scale: 0.82 }}
      animate={done ? { scale: [1, 1.18, 1] } : { scale: 1 }}
      transition={{ type: 'spring', stiffness: 520, damping: 18 }}
      className={cn(
        'group/check relative flex size-[18px] shrink-0 items-center justify-center rounded-full border-[1.5px] transition-colors duration-200 disabled:cursor-default disabled:opacity-60',
        done
          ? 'border-success bg-success text-white'
          : 'border-border-strong bg-surface hover:border-success hover:bg-success-soft',
      )}
    >
      <svg viewBox="0 0 16 16" className="size-3" fill="none" aria-hidden>
        <motion.path
          d="M3.5 8.5 6.5 11.5 12.5 4.5"
          stroke="currentColor"
          strokeWidth={2.4}
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={false}
          animate={{ pathLength: done ? 1 : 0, opacity: done ? 1 : 0 }}
          transition={{ duration: 0.22, ease: 'easeOut' }}
          className={cn(!done && 'group-hover/check:opacity-40')}
        />
      </svg>
      {done && (
        <motion.span
          aria-hidden
          className="pointer-events-none absolute inset-0 rounded-full border-2 border-success"
          initial={{ opacity: 0.7, scale: 1 }}
          animate={{ opacity: 0, scale: 2 }}
          transition={{ duration: 0.5, ease: 'easeOut' }}
        />
      )}
    </motion.button>
  );
}

export function TaskItem({
  task,
  showRelated = true,
  showAssignee = true,
  compact = false,
}: {
  task: TaskDTO;
  showRelated?: boolean;
  showAssignee?: boolean;
  compact?: boolean;
}) {
  const canManage = usePermission('tasks:manage');
  const setStatus = useSetTaskStatus();
  const remove = useDeleteTask();
  const openEdit = useTaskDialog((s) => s.openEdit);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const done = task.status === 'done';
  const overdue = isOverdue(task);
  const TypeIcon = TASK_TYPE_ICONS[task.type];
  const reminderArmed = !done && task.remindAt && !task.reminderSentAt;

  const toggle = () => {
    const status = done ? 'open' : 'done';
    setStatus.mutate(
      { task, status },
      {
        onSuccess: () => {
          if (status === 'done')
            toast.success('Task completed', {
              action: { label: 'Undo', onClick: () => setStatus.mutate({ task, status: 'open' }) },
            });
        },
      },
    );
  };

  return (
    <div
      className={cn(
        'group relative flex items-start gap-3 rounded-xl px-3 transition-colors hover:bg-surface-2/70',
        compact ? 'py-2' : 'py-2.5',
      )}
    >
      <div className="pt-0.5">
        <TaskCheck
          done={done}
          onToggle={toggle}
          disabled={!canManage}
          label={done ? `Reopen ${task.title}` : `Complete ${task.title}`}
        />
      </div>

      <div className="min-w-0 flex-1">
        <button
          type="button"
          onClick={() => canManage && openEdit(task)}
          className={cn(
            'relative max-w-full text-left text-sm leading-5 font-medium transition-colors',
            done ? 'text-fg-subtle' : 'text-fg',
            canManage ? 'cursor-pointer hover:text-primary' : 'cursor-default',
          )}
        >
          <span className="line-clamp-2 break-words">{task.title}</span>
          <motion.span
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-0 h-px w-full origin-left bg-fg-subtle"
            initial={false}
            animate={{ scaleX: done ? 1 : 0 }}
            transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
          />
        </button>

        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-subtle">
          <span className="inline-flex items-center gap-1" title={TASK_TYPE_LABELS[task.type]}>
            <TypeIcon className="size-3.5" />
            {!compact && TASK_TYPE_LABELS[task.type]}
          </span>
          {task.priority !== 'low' && (
            <span
              className={cn('inline-flex items-center gap-1', !done && PRIORITY_TONE[task.priority])}
              title={`${TASK_PRIORITY_LABELS[task.priority]} priority`}
            >
              <Flag className="size-3.5" />
              {!compact && TASK_PRIORITY_LABELS[task.priority]}
            </span>
          )}
          {task.dueAt && (
            <span
              className={cn(
                'inline-flex items-center gap-1',
                overdue && 'font-medium text-danger',
                done && 'line-through decoration-fg-subtle/60',
              )}
              title={task.allDay ? undefined : formatDateTime(task.dueAt)}
            >
              <CalendarDays className="size-3.5" />
              {formatDue(task.dueAt, task.allDay)}
              {overdue && <span className="sr-only"> (overdue)</span>}
            </span>
          )}
          {reminderArmed && task.remindAt && (
            <Tooltip content={`Reminder ${formatDateTime(task.remindAt)}`}>
              <span
                className="inline-flex items-center"
                aria-label={`Reminder ${formatDateTime(task.remindAt)}`}
              >
                <Bell className="size-3.5" />
              </span>
            </Tooltip>
          )}
          {showRelated && task.related && (
            <Link
              to={
                task.related.type === 'lead' ? `/leads/${task.related.id}` : `/companies/${task.related.id}`
              }
              className="inline-flex max-w-48 items-center gap-1 rounded-full bg-surface-2 px-2 py-0.5 text-fg-muted transition-colors hover:bg-primary-soft hover:text-primary"
            >
              {task.related.type === 'lead' ? (
                <UserRound className="size-3 shrink-0" />
              ) : (
                <Building2 className="size-3 shrink-0" />
              )}
              <span className="truncate">{task.related.label}</span>
            </Link>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        {showAssignee &&
          (task.assignee ? (
            <Avatar name={task.assignee.fullName} size="sm" title={`Assigned to ${task.assignee.fullName}`} />
          ) : (
            <span
              title="Unassigned"
              className="flex size-6 items-center justify-center rounded-full border border-dashed border-border-strong text-fg-subtle"
            >
              <UserRound className="size-3" />
            </span>
          ))}
        {canManage && (
          <Menu>
            <MenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={`Actions for ${task.title}`}
                className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 max-sm:opacity-60"
              >
                <Ellipsis className="size-4" />
              </Button>
            </MenuTrigger>
            <MenuContent>
              <MenuItem onSelect={() => openEdit(task)}>
                <Pencil /> Edit
              </MenuItem>
              <MenuSeparator />
              <MenuItem danger onSelect={() => setConfirmDelete(true)}>
                <Trash /> Delete
              </MenuItem>
            </MenuContent>
          </Menu>
        )}
      </div>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Delete this task?"
        description={`“${task.title}” will be removed for everyone. This can't be undone.`}
        confirmLabel="Delete task"
        loading={remove.isPending}
        onConfirm={() =>
          remove.mutate(task.id, {
            onSuccess: () => {
              toast.success('Task deleted');
              setConfirmDelete(false);
            },
          })
        }
      />
    </div>
  );
}
