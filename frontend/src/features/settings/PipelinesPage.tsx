import {
  PIPELINE_HARD_LIMIT,
  pipelineCreateSchema,
  type PipelineDTO,
  type PipelineUpdateInput,
} from '@rankone/shared';
import { Ellipsis, Info, Plus, RotateCw, SquareKanban, Star, Trash } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { fadeUp, staggerContainer } from '@/components/motion/variants';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@/components/ui/menu';
import { Skeleton } from '@/components/ui/skeleton';
import { useCreatePipeline, useDeletePipeline, usePipelines, useUpdatePipeline } from '@/features/deals/api';
import { ApiError, errorToastId, isApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth-store';
import { useUpgrade } from '@/lib/upgrade-store';
import { cn, formatNumber } from '@/lib/utils';
import { DealReasonsCard } from './pipelines/DealReasonsCard';
import {
  hasErrors,
  NO_ERRORS,
  probabilityChanges,
  removedStages,
  serverPipelineErrors,
  stagesChanged,
  toStageDrafts,
  validatePipelineDraft,
  type PipelineFormErrors,
  type StageDraft,
} from './pipelines/drafts';
import { StageEditor } from './pipelines/StageEditor';
import { SettingsSectionHeader } from './SettingsLayout';

const plural = (n: number, one: string, many = `${one}s`) => `${formatNumber(n)} ${n === 1 ? one : many}`;

// ── Picker ─────────────────────────────────────────────────────────────────

function PipelinePicker({
  pipelines,
  selectedId,
  onSelect,
}: {
  pipelines: PipelineDTO[];
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  return (
    <motion.div
      role="radiogroup"
      aria-label="Pipelines"
      variants={staggerContainer}
      initial="hidden"
      animate="show"
      className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3"
    >
      {pipelines.map((p) => {
        const selected = p.id === selectedId;
        return (
          <motion.button
            key={p.id}
            type="button"
            role="radio"
            aria-checked={selected}
            variants={fadeUp}
            onClick={() => onSelect(p.id)}
            className={cn(
              'group relative flex min-w-0 flex-col gap-2.5 rounded-xl border bg-surface p-3 text-left transition-[border-color,box-shadow]',
              selected ? 'border-transparent' : 'border-border hover:border-border-strong hover:shadow-soft',
            )}
          >
            {selected && (
              <motion.span
                layoutId="pipeline-picker-ring"
                aria-hidden
                className="absolute inset-0 rounded-xl ring-2 ring-primary"
                transition={{ type: 'spring', stiffness: 500, damping: 38 }}
              />
            )}
            <span className="flex min-w-0 items-center gap-2">
              <span className="truncate text-sm font-medium text-fg">{p.name}</span>
              {p.isDefault && (
                <Badge tone="primary" className="shrink-0">
                  <Star className="size-3" /> Default
                </Badge>
              )}
            </span>
            {/* The stages, left to right, in their colours. */}
            <span aria-hidden className="flex h-1.5 gap-0.5 overflow-hidden rounded-full">
              {p.stages.map((s) => (
                <span
                  key={s.key}
                  className="flex-1 first:rounded-l-full last:rounded-r-full"
                  style={{ backgroundColor: s.color }}
                />
              ))}
            </span>
            <span className="text-xs text-fg-subtle">
              {plural(p.stages.length, 'stage')} · {plural(p.openDeals, 'open deal')}
            </span>
          </motion.button>
        );
      })}
    </motion.div>
  );
}

// ── Create ─────────────────────────────────────────────────────────────────

function NewPipelineDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (pipeline: PipelineDTO) => void;
}) {
  const create = useCreatePipeline();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setName('');
      setError(null);
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = pipelineCreateSchema.safeParse({ name });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check the name');
      return;
    }
    create.mutate(parsed.data, {
      onSuccess: (pipeline) => {
        toast.success(`${pipeline.name} created`, { description: 'It starts with the standard stages.' });
        onCreated(pipeline);
        onOpenChange(false);
      },
      onError: (err) => {
        if (isApiError(err) && err.status === 402) {
          useUpgrade.getState().show(err);
          onOpenChange(false);
        } else if (isApiError(err) && err.fields?.name?.[0]) setError(err.fields.name[0]);
        else toast.error(err.message, { id: errorToastId(err) });
      },
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="New pipeline"
      description="For a different kind of sale (renewals, partnerships). It starts with the standard stages, which you can change."
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={create.isPending}>
            Cancel
          </Button>
          <Button type="submit" form="new-pipeline-form" loading={create.isPending}>
            Create pipeline
          </Button>
        </>
      }
    >
      <form id="new-pipeline-form" onSubmit={submit} noValidate>
        <Field label="Name" htmlFor="new-pipeline-name" error={error ?? undefined}>
          <Input
            id="new-pipeline-name"
            value={name}
            autoFocus
            maxLength={60}
            placeholder="e.g. Renewals"
            aria-invalid={!!error || undefined}
            aria-describedby={error ? 'new-pipeline-name-error' : undefined}
            onChange={(e) => {
              setName(e.target.value);
              setError(null);
            }}
          />
        </Field>
      </form>
    </Dialog>
  );
}

// ── Edit ───────────────────────────────────────────────────────────────────

function PipelineEditor({
  pipeline,
  onDirtyChange,
  onDeleted,
}: {
  pipeline: PipelineDTO;
  onDirtyChange: (dirty: boolean) => void;
  onDeleted: () => void;
}) {
  const update = useUpdatePipeline();
  const makeDefault = useUpdatePipeline();
  const remove = useDeletePipeline();
  const [name, setName] = useState(pipeline.name);
  const [stages, setStages] = useState<StageDraft[]>(() => toStageDrafts(pipeline.stages));
  const [errors, setErrors] = useState<PipelineFormErrors>(NO_ERRORS);
  const [conflict, setConflict] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Start over from the server's copy when it changes (saved here, or a refetch after someone else's edit).
  const signature = JSON.stringify([pipeline.id, pipeline.name, pipeline.stages]);
  const [synced, setSynced] = useState(signature);
  const reset = () => {
    setName(pipeline.name);
    setStages(toStageDrafts(pipeline.stages));
    setErrors(NO_ERRORS);
    setConflict(null);
  };
  if (signature !== synced) {
    setSynced(signature);
    reset();
  }

  const reserved = useMemo(() => new Set(pipeline.stages.map((s) => s.key)), [pipeline.stages]);
  const nameChanged = name.trim() !== pipeline.name;
  const stagesDirty = stagesChanged(stages, pipeline.stages);
  const dirty = nameChanged || stagesDirty;
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);
  const removed = removedStages(stages, pipeline.stages);
  const reprobabled = pipeline.openDeals > 0 ? probabilityChanges(stages, pipeline.stages) : 0;

  const editStages = (next: StageDraft[]) => {
    setStages(next);
    if (hasErrors(errors)) setErrors(NO_ERRORS);
    setConflict(null);
  };

  const save = () => {
    const result = validatePipelineDraft(name, stages);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    const body: PipelineUpdateInput = {};
    if (result.name !== pipeline.name) body.name = result.name;
    if (stagesDirty) body.stages = result.stages;
    if (!Object.keys(body).length) return;
    setErrors(NO_ERRORS);
    setConflict(null);
    update.mutate(
      { id: pipeline.id, body },
      {
        onSuccess: (saved) => toast.success(`${saved.name} saved`),
        onError: (error) => {
          if (isApiError(error) && error.status === 409) {
            setConflict(error.message);
            toast.error(error.message, { id: errorToastId(error) });
          } else if (isApiError(error) && error.code === 'VALIDATION_ERROR' && error.fields) {
            setErrors(serverPipelineErrors(error.fields, stages));
          } else {
            toast.error(error.message, { id: errorToastId(error) });
          }
        },
      },
    );
  };

  const setAsDefault = () =>
    makeDefault.mutate(
      { id: pipeline.id, body: { isDefault: true } },
      {
        onSuccess: () => toast.success(`${pipeline.name} is now the default pipeline`),
        onError: (error) => toast.error(error.message, { id: errorToastId(error) }),
      },
    );

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-border px-4 py-4 sm:flex-row sm:items-end sm:px-5">
        <Field label="Pipeline name" htmlFor="pipeline-name" error={errors.name} className="min-w-0 flex-1">
          <Input
            id="pipeline-name"
            value={name}
            maxLength={60}
            aria-invalid={!!errors.name || undefined}
            aria-describedby={errors.name ? 'pipeline-name-error' : undefined}
            onChange={(e) => {
              setName(e.target.value);
              if (errors.name) setErrors({ ...errors, name: undefined });
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                save();
              }
            }}
          />
        </Field>
        <div className="flex shrink-0 items-center gap-2">
          {pipeline.isDefault ? (
            <Badge tone="primary" className="h-8 rounded-lg px-2.5 text-xs">
              <Star className="size-3.5" /> Default pipeline
            </Badge>
          ) : (
            <Button
              variant="secondary"
              leftIcon={<Star className="size-4" />}
              loading={makeDefault.isPending}
              onClick={setAsDefault}
            >
              Make default
            </Button>
          )}
          <Menu>
            <MenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label={`More actions for ${pipeline.name}`}>
                <Ellipsis className="size-4" />
              </Button>
            </MenuTrigger>
            <MenuContent align="end" className="w-64">
              <MenuItem
                danger
                disabled={pipeline.isDefault}
                onSelect={() => setConfirmDelete(true)}
                className="h-auto min-h-8 py-1.5"
              >
                <Trash />
                <span className="flex flex-col">
                  Delete pipeline
                  {pipeline.isDefault && (
                    <span className="text-[11px] font-normal text-fg-subtle">
                      Make another pipeline the default first
                    </span>
                  )}
                </span>
              </MenuItem>
            </MenuContent>
          </Menu>
        </div>
      </div>

      <CardContent className="space-y-4 px-3 sm:px-5">
        <div className="px-1 sm:px-0">
          <h3 className="text-sm font-semibold tracking-tight">Stages</h3>
          <p className="mt-0.5 text-xs text-fg-subtle">
            The columns of the deal board, left to right. Win chance sets each deal&apos;s weighted value; a
            deal with no activity for the &ldquo;rots after&rdquo; days is flagged.
          </p>
        </div>
        <StageEditor stages={stages} reserved={reserved} errors={errors} onChange={editStages} />

        <AnimatePresence initial={false}>
          {(removed.length > 0 || reprobabled > 0) && (
            <motion.div
              key="notes"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="overflow-hidden"
            >
              <div className="flex gap-2 rounded-lg bg-surface-2 px-3 py-2.5 text-xs text-fg-muted">
                <Info className="mt-px size-3.5 shrink-0 text-fg-subtle" />
                <div className="space-y-1">
                  {removed.length > 0 && (
                    <p>
                      Removing {removed.map((s) => `“${s.label}”`).join(', ')}. Open deals have to be moved
                      out first; closed deals keep the stage on record.
                    </p>
                  )}
                  {reprobabled > 0 && (
                    <p>
                      Open deals in the changed {reprobabled === 1 ? 'stage' : 'stages'} take the new win
                      chance, unless someone set theirs by hand.
                    </p>
                  )}
                </div>
              </div>
            </motion.div>
          )}
          {conflict && (
            <motion.p
              key="conflict"
              role="alert"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="rounded-lg bg-danger-soft px-3 py-2.5 text-xs text-danger"
            >
              {conflict}
            </motion.p>
          )}
        </AnimatePresence>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
          <AnimatePresence>
            {dirty && (
              <motion.span
                initial={{ opacity: 0, x: 6 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0 }}
                className="mr-auto text-xs text-fg-subtle"
              >
                Unsaved changes
              </motion.span>
            )}
          </AnimatePresence>
          {dirty && (
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<RotateCw className="size-3.5" />}
              onClick={reset}
              disabled={update.isPending}
            >
              Discard
            </Button>
          )}
          <Button size="sm" onClick={save} loading={update.isPending} disabled={!dirty}>
            Save pipeline
          </Button>
        </div>
      </CardContent>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Delete ${pipeline.name}?`}
        description={
          pipeline.openDeals > 0
            ? `It has ${plural(pipeline.openDeals, 'open deal')}. Move or delete its deals before deleting the pipeline.`
            : 'Its stages go with it. A pipeline that still has won or lost deals can’t be deleted.'
        }
        confirmLabel="Delete pipeline"
        loading={remove.isPending}
        onConfirm={() =>
          remove.mutate(pipeline.id, {
            onSuccess: () => {
              toast.success(`${pipeline.name} deleted`);
              setConfirmDelete(false);
              onDeleted();
            },
            onError: (error) => {
              setConfirmDelete(false);
              toast.error(error.message, { id: errorToastId(error) });
            },
          })
        }
      />
    </Card>
  );
}

// ── Page ───────────────────────────────────────────────────────────────────

export function PipelinesPage() {
  const query = usePipelines();
  const [params, setParams] = useSearchParams();
  const limit = useAuth((s) => s.me?.limits.maxPipelines) ?? null;
  const [creating, setCreating] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [pendingSwitch, setPendingSwitch] = useState<string | null>(null);

  const pipelines = query.data;
  const requested = params.get('pipeline');
  const selected =
    pipelines?.find((p) => p.id === requested) ??
    pipelines?.find((p) => p.isDefault) ??
    pipelines?.[0] ??
    null;

  const showPipeline = (id: string | null) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (id) next.set('pipeline', id);
        else next.delete('pipeline');
        return next;
      },
      { replace: true },
    );

  const select = (id: string) => {
    if (id === selected?.id) return;
    if (dirty) setPendingSwitch(id);
    else showPipeline(id);
  };

  const openCreate = () => {
    const count = pipelines?.length ?? 0;
    if (limit !== null && count >= limit) {
      useUpgrade.getState().show(
        new ApiError({
          status: 402,
          code: 'SUBSCRIPTION_LIMIT_REACHED',
          message: `Your plan includes ${plural(limit, 'pipeline')}. Upgrade to sell through more than one.`,
          details: { resource: 'maxPipelines', limit },
        }),
      );
      return;
    }
    if (count >= PIPELINE_HARD_LIMIT) {
      toast.error(`A workspace can have up to ${PIPELINE_HARD_LIMIT} pipelines.`);
      return;
    }
    setCreating(true);
  };

  return (
    <div>
      <SettingsSectionHeader
        title="Pipelines"
        description="The stages your deals move through, and the reasons they're won or lost."
        actions={
          <Button leftIcon={<Plus className="size-4" />} onClick={openCreate} disabled={!pipelines}>
            New pipeline
          </Button>
        }
      />

      <div className="space-y-6">
        {query.isPending ? (
          <div className="space-y-4" aria-busy>
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              <Skeleton className="h-[5.5rem] rounded-xl" />
              <Skeleton className="hidden h-[5.5rem] rounded-xl sm:block" />
            </div>
            <Skeleton className="h-96 rounded-2xl" />
          </div>
        ) : query.isError || !selected || !pipelines ? (
          <Card>
            <EmptyState
              icon={<SquareKanban />}
              title="Couldn't load your pipelines"
              description={query.error?.message ?? 'Something went wrong.'}
              action={
                <Button
                  variant="secondary"
                  leftIcon={<RotateCw className="size-4" />}
                  onClick={() => void query.refetch()}
                >
                  Try again
                </Button>
              }
            />
          </Card>
        ) : (
          <section aria-label="Pipelines" className="space-y-4">
            <div className="space-y-2">
              <PipelinePicker pipelines={pipelines} selectedId={selected.id} onSelect={select} />
              {limit !== null && (
                <p className="text-xs text-fg-subtle">
                  {formatNumber(pipelines.length)} of {plural(limit, 'pipeline')} on your plan
                </p>
              )}
            </div>
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={selected.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.18 }}
              >
                <PipelineEditor
                  pipeline={selected}
                  onDirtyChange={setDirty}
                  onDeleted={() => {
                    setDirty(false);
                    showPipeline(null);
                  }}
                />
              </motion.div>
            </AnimatePresence>
          </section>
        )}

        <DealReasonsCard />
      </div>

      <NewPipelineDialog
        open={creating}
        onOpenChange={setCreating}
        onCreated={(pipeline) => {
          // Unsaved edits to the current pipeline aren't dropped without asking.
          if (dirty) setPendingSwitch(pipeline.id);
          else showPipeline(pipeline.id);
        }}
      />
      <ConfirmDialog
        open={pendingSwitch !== null}
        onOpenChange={(open) => !open && setPendingSwitch(null)}
        title="Discard your changes?"
        description={`Your edits to ${selected?.name ?? 'this pipeline'} haven't been saved.`}
        confirmLabel="Discard changes"
        onConfirm={() => {
          const id = pendingSwitch;
          setPendingSwitch(null);
          setDirty(false);
          if (id) showPipeline(id);
        }}
      />
    </div>
  );
}
