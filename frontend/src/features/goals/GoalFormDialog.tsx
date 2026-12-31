import { zodResolver } from '@hookform/resolvers/zod';
import {
  GOAL_METRIC_INFO,
  GOAL_METRICS,
  GOAL_PERIODS,
  goalCreateSchema,
  type GoalAssigneeType,
  type GoalDTO,
  type GoalMetric,
  type GoalPeriod,
} from '@rankone/shared';
import { Building, CircleAlert, UserRound, UsersRound } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import type { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Label } from '@/components/ui/field';
import { Input, NativeSelect } from '@/components/ui/input';
import { Segmented } from '@/components/ui/tabs';
import { usePipelines } from '@/features/deals/api';
import { useCurrency } from '@/features/leads/hooks';
import { useMembers, useTeams } from '@/features/settings/api';
import { usePermission } from '@/hooks/usePermission';
import { isApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth-store';
import { handleFormError } from '@/lib/form';
import { cn } from '@/lib/utils';
import { useCreateGoal, useUpdateGoal } from './api';
import { assigneeChoices, PERIOD_SHORT, suggestGoalName, type AssigneeChoices } from './goal-utils';
import { MetricIcon } from './GoalVisuals';

type FormInput = z.input<typeof goalCreateSchema>;
type FormOutput = z.output<typeof goalCreateSchema>;

const FIELDS = [
  'name',
  'metric',
  'target',
  'period',
  'startDate',
  'endDate',
  'assignee',
  'assignee.id',
  'pipelineId',
] as const;

const ASSIGNEE_LABELS: Record<GoalAssigneeType, string> = {
  workspace: 'Workspace',
  team: 'Team',
  user: 'Person',
};

const ASSIGNEE_ICONS: Record<GoalAssigneeType, ReactNode> = {
  workspace: <Building />,
  team: <UsersRound />,
  user: <UserRound />,
};

const emptyToNull = (v: unknown) => (v === '' || v === undefined ? null : v);

function currencySymbol(currency: string): string {
  try {
    return (
      new Intl.NumberFormat(undefined, { style: 'currency', currency, currencyDisplay: 'narrowSymbol' })
        .formatToParts(0)
        .find((p) => p.type === 'currency')?.value ?? currency
    );
  } catch {
    return currency;
  }
}

function toDefaults(goal: GoalDTO | null, meId: string): FormInput {
  if (!goal) {
    return {
      name: suggestGoalName('won_value', 'month'),
      metric: 'won_value',
      target: '',
      period: 'month',
      startDate: null,
      endDate: null,
      assignee: { type: 'user', id: meId },
      pipelineId: null,
    };
  }
  return {
    name: goal.name,
    metric: goal.metric,
    target: String(goal.target),
    period: goal.period,
    startDate: goal.startDate,
    endDate: goal.endDate,
    assignee: { type: goal.assignee.type, id: goal.assignee.id },
    pipelineId: goal.pipeline?.id ?? null,
  };
}

/** Adds the goal's current assignee when the lists don't have it (e.g. a team that was renamed away). */
function withCurrent(choices: AssigneeChoices, goal: GoalDTO | null): AssigneeChoices {
  if (!goal) return choices;
  const { type, id, label } = goal.assignee;
  const types = choices.types.includes(type) ? choices.types : [...choices.types, type];
  const teams =
    type === 'team' && id && !choices.teams.some((t) => t.id === id)
      ? [...choices.teams, { id, name: label }]
      : choices.teams;
  const people =
    type === 'user' && id && !choices.people.some((p) => p.id === id)
      ? [...choices.people, { id, fullName: label }]
      : choices.people;
  return { types, teams, people };
}

export function GoalFormDialog({
  open,
  goal,
  onOpenChange,
}: {
  open: boolean;
  /** The goal to edit, or null to create one. */
  goal: GoalDTO | null;
  onOpenChange: (open: boolean) => void;
}) {
  const me = useAuth((s) => s.me);
  const meId = me?.user.id ?? '';
  const currency = useCurrency();
  const canManage = usePermission('goals:manage');
  const canViewDeals = usePermission('deals:view');
  const teams = useTeams();
  const members = useMembers();
  const pipelines = usePipelines(open && canViewDeals);
  const create = useCreateGoal();
  const update = useUpdateGoal();
  const editing = goal !== null;

  const choices = useMemo(
    () =>
      withCurrent(
        assigneeChoices({
          me: { id: meId, fullName: me?.user.fullName ?? 'Me' },
          canManage,
          dataScope: me?.dataScope ?? 'own',
          teams: teams.data ?? [],
          members: members.data
            ? members.data
                .filter((m) => m.status === 'active')
                .map((m) => ({ id: m.id, fullName: m.fullName }))
            : null,
        }),
        goal,
      ),
    [meId, me?.user.fullName, me?.dataScope, canManage, teams.data, members.data, goal],
  );

  const {
    register,
    handleSubmit,
    reset,
    control,
    setValue,
    getValues,
    setError,
    clearErrors,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(goalCreateSchema),
    defaultValues: toDefaults(null, meId),
  });

  // The suggested name follows the choices until the person types their own.
  const suggested = useRef<string>('');
  useEffect(() => {
    if (!open) return;
    const defaults = toDefaults(goal, meId);
    suggested.current = goal ? '' : String(defaults.name);
    reset(defaults);
  }, [open, goal, meId, reset]);

  const metric = useWatch({ control, name: 'metric' }) as GoalMetric;
  const period = useWatch({ control, name: 'period' }) as GoalPeriod;
  const assigneeType = useWatch({ control, name: 'assignee.type' }) as GoalAssigneeType;
  const assigneeId = useWatch({ control, name: 'assignee.id' });
  const info = GOAL_METRIC_INFO[metric] ?? GOAL_METRIC_INFO.won_value;

  useEffect(() => {
    if (!open || editing) return;
    const current = getValues('name');
    if (current !== suggested.current && current !== '') return;
    let label: string | null = null;
    if (assigneeType === 'team') label = choices.teams.find((t) => t.id === assigneeId)?.name ?? null;
    if (assigneeType === 'user' && assigneeId !== meId) {
      label = choices.people.find((p) => p.id === assigneeId)?.fullName ?? null;
    }
    const next = suggestGoalName(metric, period, label);
    suggested.current = next;
    setValue('name', next, { shouldDirty: true });
  }, [open, editing, metric, period, assigneeType, assigneeId, choices, meId, getValues, setValue]);

  const changeAssigneeType = (type: GoalAssigneeType) => {
    setValue('assignee.type', type, { shouldDirty: true });
    const id = type === 'workspace' ? null : type === 'team' ? (choices.teams[0]?.id ?? null) : meId;
    setValue('assignee.id', id, { shouldDirty: true });
    clearErrors(['assignee', 'assignee.id']);
    clearErrors('root.server');
  };

  const close = () => onOpenChange(false);

  const onSubmit = handleSubmit(async (values) => {
    clearErrors('root.server');
    const custom = values.period === 'custom';
    const body = {
      ...values,
      startDate: custom ? values.startDate : null,
      endDate: custom ? values.endDate : null,
      pipelineId: GOAL_METRIC_INFO[values.metric].deals ? (values.pipelineId ?? null) : null,
    };
    try {
      if (goal) {
        await update.mutateAsync({ id: goal.id, body });
        toast.success('Goal updated');
      } else {
        await create.mutateAsync(body);
        toast.success('Goal set', { description: body.name });
      }
      close();
    } catch (error) {
      if (isApiError(error) && error.status === 403) {
        setError('root.server', { type: 'server', message: error.message });
        return;
      }
      handleFormError(error, setError, FIELDS);
    }
  });

  const submitting = isSubmitting || create.isPending || update.isPending;
  const assigneeError = errors.assignee?.id?.message ?? errors.assignee?.message;
  const onlyMe = choices.types.length === 1 && choices.people.length === 1;

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      className="max-w-lg"
      title={editing ? 'Edit goal' : 'New goal'}
      description={
        editing
          ? 'Change the target, period or who it’s for.'
          : 'Pick what to measure, the target and the period.'
      }
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" form="goal-form" loading={submitting} disabled={editing && !isDirty}>
            {editing ? 'Save changes' : 'Set goal'}
          </Button>
        </>
      }
    >
      <form id="goal-form" onSubmit={onSubmit} noValidate className="space-y-5">
        <AnimatePresence initial={false}>
          {errors.root?.server?.message && (
            <motion.p
              role="alert"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="flex items-start gap-2 overflow-hidden rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger"
            >
              <CircleAlert className="mt-0.5 size-4 shrink-0" />
              {errors.root.server.message}
            </motion.p>
          )}
        </AnimatePresence>

        <fieldset>
          <legend className="mb-2 text-[13px] font-medium text-fg">What to measure</legend>
          <Controller
            control={control}
            name="metric"
            render={({ field }) => (
              <div role="radiogroup" className="grid gap-2 sm:grid-cols-2">
                {GOAL_METRICS.map((m) => {
                  const selected = field.value === m;
                  return (
                    <button
                      key={m}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => field.onChange(m)}
                      className={cn(
                        'flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-[border-color,background-color,box-shadow]',
                        selected
                          ? 'border-primary bg-primary-soft/60 ring-4 ring-primary/10'
                          : 'border-border hover:border-border-strong hover:bg-surface-2/60',
                      )}
                    >
                      <MetricIcon metric={m} className="size-8 rounded-lg" />
                      <span className="min-w-0">
                        <span className="block text-sm font-medium text-fg">{GOAL_METRIC_INFO[m].label}</span>
                        <span className="block truncate text-xs text-fg-subtle">
                          {GOAL_METRIC_INFO[m].description}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          />
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Target" htmlFor="goal-target" error={errors.target?.message}>
            <Input
              id="goal-target"
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              placeholder={info.unit === 'currency' ? '50000' : '20'}
              leftIcon={
                info.unit === 'currency' ? (
                  <span className="text-[13px] font-medium">{currencySymbol(currency)}</span>
                ) : undefined
              }
              aria-invalid={Boolean(errors.target)}
              {...register('target')}
            />
          </Field>
          <div className="flex flex-col gap-1.5">
            <Label>Period</Label>
            <Controller
              control={control}
              name="period"
              render={({ field }) => (
                <Segmented
                  id="goal-period"
                  className="w-full [&>button]:flex-1 [&>button]:justify-center"
                  value={field.value}
                  onChange={field.onChange}
                  items={GOAL_PERIODS.map((p) => ({ value: p, label: PERIOD_SHORT[p] }))}
                />
              )}
            />
          </div>
        </div>

        <AnimatePresence initial={false}>
          {period === 'custom' && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="-mx-1 overflow-hidden px-1"
            >
              <div className="grid gap-4 pb-1 sm:grid-cols-2">
                <Field label="Starts" htmlFor="goal-start" error={errors.startDate?.message}>
                  <Input
                    id="goal-start"
                    type="date"
                    aria-invalid={Boolean(errors.startDate)}
                    {...register('startDate', { setValueAs: emptyToNull })}
                  />
                </Field>
                <Field label="Ends" htmlFor="goal-end" error={errors.endDate?.message}>
                  <Input
                    id="goal-end"
                    type="date"
                    aria-invalid={Boolean(errors.endDate)}
                    {...register('endDate', { setValueAs: emptyToNull })}
                  />
                </Field>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={assigneeType === 'workspace' ? undefined : 'goal-assignee'}>Who it’s for</Label>
          {onlyMe ? (
            <p className="flex h-9 items-center gap-2 rounded-lg border border-dashed border-border px-3 text-sm text-fg-muted">
              <UserRound className="size-4 text-fg-subtle" /> You
              <span className="text-xs text-fg-subtle">· you can set goals for yourself</span>
            </p>
          ) : (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              {choices.types.length > 1 && (
                <Segmented
                  id="goal-assignee-type"
                  className="shrink-0"
                  value={assigneeType}
                  onChange={changeAssigneeType}
                  items={choices.types.map((t) => ({
                    value: t,
                    label: ASSIGNEE_LABELS[t],
                    icon: ASSIGNEE_ICONS[t],
                  }))}
                />
              )}
              {assigneeType === 'workspace' ? (
                <p className="flex h-9 min-w-0 flex-1 items-center truncate text-sm text-fg-muted">
                  Everyone at {me?.organization.name ?? 'the workspace'}
                </p>
              ) : (
                <NativeSelect
                  id="goal-assignee"
                  className="min-w-0 flex-1"
                  aria-invalid={Boolean(assigneeError)}
                  {...register('assignee.id', { setValueAs: emptyToNull })}
                >
                  {assigneeType === 'team' ? (
                    <>
                      {!choices.teams.length && <option value="">No teams you manage</option>}
                      {choices.teams.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </>
                  ) : (
                    choices.people.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.id === meId ? `Me (${p.fullName})` : p.fullName}
                      </option>
                    ))
                  )}
                </NativeSelect>
              )}
            </div>
          )}
          {assigneeError && (
            <p role="alert" className="text-xs text-danger">
              {assigneeError}
            </p>
          )}
        </div>

        <AnimatePresence initial={false}>
          {info.deals && canViewDeals && (pipelines.data?.length ?? 0) > 1 && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="-mx-1 overflow-hidden px-1"
            >
              <Field
                label="Pipeline"
                htmlFor="goal-pipeline"
                error={errors.pipelineId?.message}
                hint="Count deals in one pipeline only, or in all of them."
              >
                <NativeSelect id="goal-pipeline" {...register('pipelineId', { setValueAs: emptyToNull })}>
                  <option value="">All pipelines</option>
                  {pipelines.data?.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            </motion.div>
          )}
        </AnimatePresence>

        <Field label="Name" htmlFor="goal-name" error={errors.name?.message}>
          <Input id="goal-name" maxLength={80} aria-invalid={Boolean(errors.name)} {...register('name')} />
        </Field>
      </form>
    </Dialog>
  );
}
