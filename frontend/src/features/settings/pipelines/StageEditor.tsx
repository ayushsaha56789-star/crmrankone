import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { CUSTOM_FIELD_OPTION_COLORS, PIPELINE_MAX_STAGES } from '@rankone/shared';
import { Check, GripVertical, Plus, Trash } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/menu';
import { OPTION_COLOR_NAMES } from '@/features/custom-fields/meta';
import { cn } from '@/lib/utils';
import {
  newStageDraft,
  withDerivedKeys,
  type PipelineFormErrors,
  type StageDraft,
  type StageField,
} from './drafts';

function StageColorPicker({
  value,
  label,
  onChange,
}: {
  value: string;
  label: string;
  onChange: (color: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const current = value.toLowerCase();
  const name = OPTION_COLOR_NAMES[current] ?? value;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`Colour for ${label}: ${name}`}
          className="flex size-8 shrink-0 items-center justify-center rounded-lg transition hover:bg-surface-2"
        >
          <span
            className="size-4 rounded-full ring-2 ring-surface ring-offset-1 ring-offset-border"
            style={{ backgroundColor: value }}
          />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-2" sideOffset={4}>
        <div role="radiogroup" aria-label="Stage colour" className="grid grid-cols-6 gap-1.5">
          {CUSTOM_FIELD_OPTION_COLORS.map((c) => {
            const selected = c === current;
            return (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={OPTION_COLOR_NAMES[c] ?? c}
                onClick={() => {
                  onChange(c);
                  setOpen(false);
                }}
                className="flex size-7 items-center justify-center rounded-full text-white transition hover:scale-110 focus-visible:outline-2 focus-visible:outline-offset-2"
                style={{ backgroundColor: c }}
              >
                {selected && <Check className="size-3.5" strokeWidth={3} />}
              </button>
            );
          })}
        </div>
        <label className="mt-2 flex cursor-pointer items-center gap-2 rounded-md px-1 py-1 text-xs text-fg-muted hover:bg-surface-2">
          <span
            className="relative size-5 overflow-hidden rounded-full ring-1 ring-border"
            style={{ backgroundColor: value }}
          >
            <input
              type="color"
              value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#6366f1'}
              onChange={(e) => onChange(e.target.value)}
              className="absolute inset-0 cursor-pointer opacity-0"
            />
          </span>
          Custom colour
        </label>
      </PopoverContent>
    </Popover>
  );
}

const FIELD_ORDER: StageField[] = ['label', 'key', 'probability', 'rotDays', 'color'];

function StageRow({
  stage,
  index,
  count,
  errors,
  canRemove,
  autoFocus,
  onChange,
  onRemove,
}: {
  stage: StageDraft;
  index: number;
  count: number;
  errors?: Partial<Record<StageField, string>>;
  canRemove: boolean;
  autoFocus: boolean;
  onChange: (patch: Partial<StageDraft>) => void;
  onRemove: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: stage.uid,
  });
  const name = stage.label.trim() || `Stage ${index + 1}`;
  const id = `stage-${stage.uid}`;
  const messages = FIELD_ORDER.map((f) => errors?.[f]).filter(Boolean);
  const probability = Math.max(0, Math.min(100, Number(stage.probability) || 0));

  return (
    // Only opacity and height animate here: dnd-kit owns the row's transform while dragging.
    <motion.li
      ref={setNodeRef}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, height: 0, marginTop: 0, transition: { duration: 0.16 } }}
      transition={{ duration: 0.18 }}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        'relative overflow-hidden rounded-xl border bg-surface p-2',
        isDragging ? 'z-10 border-border shadow-pop ring-2 ring-primary/20' : 'border-border',
        messages.length > 0 && 'border-danger/40',
      )}
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2 sm:flex-nowrap">
        <div className="flex min-w-0 flex-1 basis-56 items-center gap-1">
          <button
            type="button"
            className="flex h-8 w-6 shrink-0 cursor-grab touch-none items-center justify-center rounded text-fg-subtle transition hover:text-fg active:cursor-grabbing"
            aria-label={`Move ${name} (position ${index + 1} of ${count})`}
            {...attributes}
            {...listeners}
          >
            <GripVertical className="size-4" />
          </button>
          <StageColorPicker value={stage.color} label={name} onChange={(color) => onChange({ color })} />
          <Input
            id={`${id}-label`}
            value={stage.label}
            autoFocus={autoFocus}
            onFocus={(e) => autoFocus && e.currentTarget.select()}
            onChange={(e) => onChange({ label: e.target.value })}
            maxLength={40}
            aria-label={`Name of stage ${index + 1}`}
            aria-invalid={!!errors?.label || undefined}
            aria-describedby={messages.length ? `${id}-error` : undefined}
            className="h-8 min-w-0 flex-1"
          />
          <span
            className="hidden w-24 shrink-0 truncate pl-1 font-mono text-[11px] text-fg-subtle lg:block"
            title={
              stage.isNew
                ? 'Key for the new stage (from its name). It stays the same after saving.'
                : 'Stage key, used by filters and the API. It never changes.'
            }
          >
            {stage.key}
          </span>
        </div>
        <div className="flex w-full items-center gap-2 pl-7 sm:w-auto sm:pl-0">
          <Input
            id={`${id}-probability`}
            inputMode="numeric"
            value={stage.probability}
            onChange={(e) => onChange({ probability: e.target.value.replace(/[^\d]/g, '').slice(0, 3) })}
            aria-label={`Win probability for ${name}, in percent`}
            aria-invalid={!!errors?.probability || undefined}
            rightSlot={<span className="pr-2 text-xs text-fg-subtle">%</span>}
            className="h-8 w-[4.75rem] pr-6 pl-2 text-right tabular"
          />
          <Input
            id={`${id}-rot`}
            inputMode="numeric"
            value={stage.rotDays}
            placeholder="Never"
            onChange={(e) => onChange({ rotDays: e.target.value.replace(/[^\d]/g, '').slice(0, 3) })}
            aria-label={`Days without activity before deals in ${name} are rotting (empty for never)`}
            aria-invalid={!!errors?.rotDays || undefined}
            rightSlot={<span className="pr-2 text-xs text-fg-subtle">{stage.rotDays ? 'days' : ''}</span>}
            className={cn('h-8 w-[6.25rem] pl-2 text-right tabular', stage.rotDays ? 'pr-11' : 'pr-2')}
          />
          <Button
            variant="ghost"
            size="icon-sm"
            className="ml-auto sm:ml-0"
            aria-label={`Remove ${name}`}
            disabled={!canRemove}
            onClick={onRemove}
          >
            <Trash className="size-4" />
          </Button>
        </div>
      </div>
      <AnimatePresence initial={false}>
        {messages.length > 0 && (
          <motion.p
            id={`${id}-error`}
            role="alert"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="pt-1.5 pl-16 text-xs text-danger"
          >
            {messages.join(' · ')}
          </motion.p>
        )}
      </AnimatePresence>
      {/* Win probability at a glance, in the stage's colour. */}
      <motion.span
        aria-hidden
        className="absolute bottom-0 left-0 h-0.5 rounded-r-full"
        style={{ backgroundColor: stage.color }}
        initial={false}
        animate={{ width: `${probability}%`, opacity: probability ? 0.7 : 0 }}
        transition={{ type: 'spring', stiffness: 200, damping: 28 }}
      />
    </motion.li>
  );
}

/**
 * The stages of a pipeline, in board order: drag (or Space and the arrow keys
 * on the handle) to reorder; rename, recolour, set win probability and when
 * idle deals start rotting.
 */
export function StageEditor({
  stages,
  reserved,
  errors,
  onChange,
}: {
  stages: StageDraft[];
  /** Keys the saved pipeline has (new stages never reuse them). */
  reserved: ReadonlySet<string>;
  errors: PipelineFormErrors;
  onChange: (next: StageDraft[]) => void;
}) {
  const [focusUid, setFocusUid] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const full = stages.length >= PIPELINE_MAX_STAGES;

  const update = (next: StageDraft[]) => onChange(withDerivedKeys(next, reserved));
  const patch = (uid: string, p: Partial<StageDraft>) =>
    update(stages.map((s) => (s.uid === uid ? { ...s, ...p } : s)));

  const add = () => {
    if (full) return;
    const stage = newStageDraft(stages, reserved);
    setFocusUid(stage.uid);
    update([...stages, stage]);
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = stages.findIndex((s) => s.uid === active.id);
    const to = stages.findIndex((s) => s.uid === over.id);
    if (from >= 0 && to >= 0) update(arrayMove(stages, from, to));
  };

  return (
    <div className="space-y-2">
      <div
        aria-hidden
        className="hidden items-center gap-2 px-2 text-[11px] font-medium tracking-wide text-fg-subtle uppercase sm:flex"
      >
        <span className="flex-1 pl-16">Stage</span>
        <span className="w-[4.75rem] text-right">Win chance</span>
        <span className="w-[6.25rem] text-right">Rots after</span>
        <span className="w-8" />
      </div>
      <p className="text-[11px] text-fg-subtle sm:hidden">
        Under each stage: its win chance (%) and the days without activity before a deal rots (empty for
        never).
      </p>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={stages.map((s) => s.uid)} strategy={verticalListSortingStrategy}>
          <ul className="space-y-2" aria-label="Stages">
            <AnimatePresence initial={false}>
              {stages.map((stage, i) => (
                <StageRow
                  key={stage.uid}
                  stage={stage}
                  index={i}
                  count={stages.length}
                  errors={errors.byStage[stage.uid]}
                  canRemove={stages.length > 1}
                  autoFocus={stage.uid === focusUid}
                  onChange={(p) => patch(stage.uid, p)}
                  onRemove={() => update(stages.filter((s) => s.uid !== stage.uid))}
                />
              ))}
            </AnimatePresence>
          </ul>
        </SortableContext>
      </DndContext>
      <AnimatePresence>
        {errors.stages && (
          <motion.p
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            role="alert"
            className="text-xs text-danger"
          >
            {errors.stages}
          </motion.p>
        )}
      </AnimatePresence>
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <Button
          size="sm"
          variant="ghost"
          leftIcon={<Plus className="size-4" />}
          onClick={add}
          disabled={full}
          className="-ml-1 text-primary hover:text-primary"
        >
          Add stage
        </Button>
        <span className="text-[11px] text-fg-subtle tabular">
          {stages.length} of {PIPELINE_MAX_STAGES} stages
        </span>
      </div>
    </div>
  );
}
