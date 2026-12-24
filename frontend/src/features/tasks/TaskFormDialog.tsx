import {
  TASK_PRIORITIES,
  TASK_PRIORITY_LABELS,
  TASK_TYPE_LABELS,
  TASK_TYPES,
  taskCreateSchema,
  type RelatedRef,
  type TaskDTO,
  type TaskPriority,
  type TaskType,
} from '@rankone/shared';
import { Bell, Flag } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input, NativeSelect, Textarea } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Segmented } from '@/components/ui/tabs';
import { useOwnerOptions } from '@/features/settings/api';
import { isApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth-store';
import {
  addLocalDays,
  composeDueAt,
  computeRemindAt,
  presetFor,
  REMINDER_PRESETS,
  toDateInput,
  toTimeInput,
  type ReminderPreset,
} from '@/lib/dates';
import { cn, formatDateTime } from '@/lib/utils';
import { useCreateTask, useUpdateTask, type TaskPayload } from './api';
import { PRIORITY_TONE, TASK_TYPE_ICONS } from './meta';
import { RelatedRecordPicker } from './RelatedRecordPicker';
import { useTaskDialog, type TaskDefaults } from './task-dialog-store';

interface Values {
  title: string;
  description: string;
  type: TaskType;
  priority: TaskPriority;
  dueDate: string;
  dueTime: string;
  allDay: boolean;
  reminder: ReminderPreset;
  assigneeId: string;
  related: RelatedRef | null;
}

type Errors = Partial<Record<keyof Values, string>>;

function initialValues(task: TaskDTO | null, defaults: TaskDefaults, meId: string): Values {
  const dueAt = task ? task.dueAt : (defaults.dueAt ?? null);
  const allDay = task ? task.allDay || !task.dueAt : (defaults.allDay ?? true);
  return {
    title: task?.title ?? defaults.title ?? '',
    description: task?.description ?? '',
    type: task?.type ?? 'todo',
    priority: task?.priority ?? 'medium',
    dueDate: toDateInput(dueAt),
    dueTime: dueAt && !allDay ? toTimeInput(dueAt) : '09:00',
    allDay,
    reminder: task ? presetFor(task.dueAt, task.remindAt, task.allDay) : 'none',
    assigneeId: task ? (task.assignee?.id ?? '') : meId,
    related: task ? task.related : (defaults.related ?? null),
  };
}

/** Form values -> API body. A "custom" reminder (set elsewhere) is kept as-is. */
function toPayload(values: Values, original: TaskDTO | null): TaskPayload {
  const dueAt = values.dueDate ? composeDueAt(values.dueDate, values.dueTime, values.allDay) : null;
  const allDay = dueAt ? values.allDay : false;
  const remindAt =
    values.reminder === 'custom'
      ? (original?.remindAt ?? null)
      : computeRemindAt(dueAt, values.reminder, allDay);
  return {
    title: values.title,
    description: values.description,
    type: values.type,
    priority: values.priority,
    dueAt,
    allDay,
    remindAt,
    assigneeId: values.assigneeId || null,
    related: values.related ? { type: values.related.type, id: values.related.id } : null,
  };
}

/** Only the fields that changed, so editing a title doesn't re-arm a reminder. */
function diff(next: TaskPayload, prev: TaskPayload): TaskPayload {
  const out: TaskPayload = {};
  for (const [key, value] of Object.entries(next)) {
    if (JSON.stringify(value ?? null) !== JSON.stringify(prev[key] ?? null)) out[key] = value;
  }
  return out;
}

const SERVER_FIELD: Record<string, keyof Values> = {
  title: 'title',
  description: 'description',
  type: 'type',
  priority: 'priority',
  dueAt: 'dueDate',
  allDay: 'dueDate',
  remindAt: 'reminder',
  assigneeId: 'assigneeId',
  related: 'related',
  'related.id': 'related',
  'related.type': 'related',
};

function mapFieldErrors(fields: Record<string, string[]>): Errors {
  const errors: Errors = {};
  for (const [key, messages] of Object.entries(fields)) {
    const target = SERVER_FIELD[key];
    if (target && messages[0]) errors[target] ??= messages[0];
  }
  return errors;
}

const QUICK_DATES = [
  { label: 'Today', days: 0 },
  { label: 'Tomorrow', days: 1 },
  { label: 'Next week', days: 7 },
];

export function TaskFormDialog() {
  const { open, task, defaults, close } = useTaskDialog();
  const meId = useAuth((s) => s.me?.user.id) ?? '';
  const owners = useOwnerOptions();
  const create = useCreateTask();
  const update = useUpdateTask();
  const [values, setValues] = useState<Values>(() => initialValues(null, {}, meId));
  const [errors, setErrors] = useState<Errors>({});
  const editing = task !== null;
  const submitting = create.isPending || update.isPending;

  // Reset the form each time the dialog opens (adjusting state during render, not in an effect).
  const [openedFor, setOpenedFor] = useState<unknown>(null);
  const openKey = open ? (task ?? defaults) : null;
  if (openKey !== openedFor) {
    setOpenedFor(openKey);
    if (open) {
      setValues(initialValues(task, defaults, meId));
      setErrors({});
    }
  }

  const set = <K extends keyof Values>(key: K, value: Values[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const hasDue = Boolean(values.dueDate);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const payload = toPayload(values, task);
    const parsed = taskCreateSchema.safeParse(payload);
    if (!parsed.success) {
      const fields: Record<string, string[]> = {};
      for (const issue of parsed.error.issues) (fields[issue.path.join('.')] ??= []).push(issue.message);
      setErrors(mapFieldErrors(fields));
      return;
    }
    const remindAt = payload.remindAt as string | null;
    const remindChanged = !task || remindAt !== task.remindAt;
    if (remindAt && remindChanged && new Date(remindAt).getTime() < Date.now()) {
      setErrors({ reminder: 'That reminder time has already passed' });
      return;
    }
    try {
      if (task) {
        const body = diff(payload, toPayload(initialValues(task, {}, meId), task));
        if (Object.keys(body).length) await update.mutateAsync({ id: task.id, body });
        toast.success('Task updated');
      } else {
        await create.mutateAsync(payload);
        toast.success('Task added');
      }
      close();
    } catch (error) {
      // Non-validation errors are toasted by the global mutation handler (402 opens the upgrade dialog).
      if (!isApiError(error) || error.code !== 'VALIDATION_ERROR') return;
      const mapped = mapFieldErrors(error.fields ?? {});
      if (Object.keys(mapped).length) setErrors(mapped);
      else toast.error(error.message);
    }
  };

  const customReminder = values.reminder === 'custom' && task?.remindAt ? task.remindAt : null;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => !next && close()}
      title={editing ? 'Edit task' : 'New task'}
      description={editing ? undefined : 'Plan a call, an email or anything else that needs doing.'}
      className="max-w-lg"
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" form="task-form" loading={submitting}>
            {editing ? 'Save changes' : 'Add task'}
          </Button>
        </>
      }
    >
      <form id="task-form" onSubmit={onSubmit} noValidate className="space-y-5">
        <Field label="Title" htmlFor="task-title" error={errors.title}>
          <Input
            id="task-title"
            autoFocus
            autoComplete="off"
            placeholder="Call Grace about the pilot"
            value={values.title}
            onChange={(e) => set('title', e.target.value)}
            aria-invalid={!!errors.title}
          />
        </Field>

        <div className="space-y-1.5">
          <span className="text-[13px] font-medium">Type</span>
          <div className="-mx-1 overflow-x-auto px-1 pb-0.5">
            <Segmented
              id="task-type"
              value={values.type}
              onChange={(type) => set('type', type)}
              items={TASK_TYPES.map((t) => {
                const Icon = TASK_TYPE_ICONS[t];
                return { value: t, label: TASK_TYPE_LABELS[t], icon: <Icon /> };
              })}
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Due date" htmlFor="task-due" error={errors.dueDate} optional>
            <Input
              id="task-due"
              type="date"
              value={values.dueDate}
              onChange={(e) => set('dueDate', e.target.value)}
              aria-invalid={!!errors.dueDate}
            />
            <div className="flex flex-wrap gap-1">
              {QUICK_DATES.map((q) => {
                const date = toDateInput(addLocalDays(new Date(), q.days));
                const on = values.dueDate === date;
                return (
                  <button
                    key={q.label}
                    type="button"
                    onClick={() => set('dueDate', on ? '' : date)}
                    className={cn(
                      'rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors',
                      on
                        ? 'border-primary/40 bg-primary-soft text-primary'
                        : 'border-border text-fg-muted hover:border-border-strong hover:text-fg',
                    )}
                  >
                    {q.label}
                  </button>
                );
              })}
            </div>
          </Field>
          <Field
            label="Time"
            htmlFor="task-time"
            labelAction={
              <span className="flex items-center gap-2 text-xs text-fg-muted">
                All day
                <Switch
                  checked={values.allDay}
                  onCheckedChange={(allDay) => set('allDay', allDay)}
                  label="All day"
                  disabled={!hasDue}
                />
              </span>
            }
          >
            <Input
              id="task-time"
              type="time"
              value={values.allDay ? '' : values.dueTime}
              onChange={(e) => set('dueTime', e.target.value)}
              disabled={!hasDue || values.allDay}
            />
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Reminder"
            htmlFor="task-reminder"
            error={errors.reminder}
            hint={
              !hasDue
                ? 'Set a due date to add a reminder'
                : values.allDay && values.reminder !== 'none'
                  ? 'All-day reminders are relative to 9:00 AM'
                  : 'Emailed to the assignee'
            }
          >
            <NativeSelect
              id="task-reminder"
              value={values.reminder}
              disabled={!hasDue}
              onChange={(e) => set('reminder', e.target.value as ReminderPreset)}
              aria-invalid={!!errors.reminder}
            >
              {REMINDER_PRESETS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
              {customReminder && <option value="custom">Custom · {formatDateTime(customReminder)}</option>}
            </NativeSelect>
          </Field>
          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium" id="task-priority-label">
              Priority
            </span>
            <div className="flex gap-1" role="radiogroup" aria-labelledby="task-priority-label">
              {TASK_PRIORITIES.map((p) => {
                const on = values.priority === p;
                return (
                  <button
                    key={p}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => set('priority', p)}
                    className={cn(
                      'flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border text-[13px] font-medium transition-colors',
                      on
                        ? 'border-primary/40 bg-primary-soft text-fg'
                        : 'border-border text-fg-muted hover:border-border-strong hover:text-fg',
                    )}
                  >
                    <Flag className={cn('size-3.5', PRIORITY_TONE[p])} />
                    {TASK_PRIORITY_LABELS[p]}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Assignee" htmlFor="task-assignee" error={errors.assigneeId}>
            <NativeSelect
              id="task-assignee"
              value={values.assigneeId}
              onChange={(e) => set('assigneeId', e.target.value)}
              aria-invalid={!!errors.assigneeId}
            >
              <option value="">Unassigned</option>
              {owners.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.fullName}
                  {o.id === meId ? ' (you)' : ''}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Related to" htmlFor="task-related" error={errors.related} optional>
            <RelatedRecordPicker
              id="task-related"
              value={values.related}
              onChange={(related) => set('related', related)}
              invalid={!!errors.related}
            />
          </Field>
        </div>

        <Field label="Details" htmlFor="task-description" error={errors.description} optional>
          <Textarea
            id="task-description"
            rows={3}
            placeholder="Agenda, talking points, links…"
            value={values.description}
            onChange={(e) => set('description', e.target.value)}
          />
        </Field>

        {task?.reminderSentAt && (
          <p className="flex items-center gap-1.5 text-xs text-fg-subtle">
            <Bell className="size-3.5" /> Reminder sent {formatDateTime(task.reminderSentAt)}. Change the
            reminder to send another.
          </p>
        )}
      </form>
    </Dialog>
  );
}
