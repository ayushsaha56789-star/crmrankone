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
import {
  DEAL_REASON_MAX_LENGTH,
  DEAL_REASONS_MAX,
  DEFAULT_LOST_REASONS,
  DEFAULT_WON_REASONS,
  dealSettingsSchema,
  type DealSettings,
} from '@rankone/shared';
import { CircleX, GripVertical, Plus, Trophy, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { errorToastId, isApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth-store';
import { cn } from '@/lib/utils';
import { useUpdateOrganization } from '../api';
import {
  cleanReasons,
  draftUid,
  reasonErrors,
  sameReasons,
  toReasonDrafts,
  type ReasonDraft,
} from './drafts';

const FALLBACK: DealSettings = {
  lostReasons: DEFAULT_LOST_REASONS,
  wonReasons: DEFAULT_WON_REASONS,
  requireLostReason: true,
};

function ReasonRow({
  reason,
  index,
  error,
  autoFocus,
  onChange,
  onRemove,
  onEnter,
}: {
  reason: ReasonDraft;
  index: number;
  error?: string;
  autoFocus: boolean;
  onChange: (text: string) => void;
  onRemove: () => void;
  onEnter: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: reason.uid,
  });
  const name = reason.text.trim() || `Reason ${index + 1}`;
  const errorId = `reason-${reason.uid}-error`;
  return (
    <motion.li
      ref={setNodeRef}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, height: 0, transition: { duration: 0.14 } }}
      transition={{ duration: 0.16 }}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn('relative rounded-lg bg-surface', isDragging && 'z-10 shadow-pop ring-2 ring-primary/20')}
    >
      <div className="flex items-center gap-1">
        <button
          type="button"
          className="flex h-8 w-6 shrink-0 cursor-grab touch-none items-center justify-center rounded text-fg-subtle hover:text-fg active:cursor-grabbing"
          aria-label={`Move ${name}`}
          {...attributes}
          {...listeners}
        >
          <GripVertical className="size-4" />
        </button>
        <Input
          value={reason.text}
          autoFocus={autoFocus}
          maxLength={DEAL_REASON_MAX_LENGTH}
          placeholder="Reason"
          aria-label={`Reason ${index + 1}`}
          aria-invalid={!!error || undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              onEnter();
            }
          }}
          className="h-8 min-w-0 flex-1"
        />
        <Button variant="ghost" size="icon-sm" aria-label={`Remove ${name}`} onClick={onRemove}>
          <X className="size-4" />
        </Button>
      </div>
      {error && (
        <p id={errorId} role="alert" className="mt-1 ml-7 text-xs text-danger">
          {error}
        </p>
      )}
    </motion.li>
  );
}

/** An ordered list of reasons: type, Enter for the next one, drag to reorder. */
function ReasonList({
  title,
  icon,
  reasons,
  errors,
  listError,
  onChange,
}: {
  title: string;
  icon: ReactNode;
  reasons: ReasonDraft[];
  errors: Record<string, string>;
  listError?: string;
  onChange: (next: ReasonDraft[]) => void;
}) {
  const [focusUid, setFocusUid] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const full = reasons.length >= DEAL_REASONS_MAX;

  const insertAfter = (index: number) => {
    if (full) return;
    const added = { uid: draftUid(), text: '' };
    setFocusUid(added.uid);
    onChange([...reasons.slice(0, index + 1), added, ...reasons.slice(index + 1)]);
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = reasons.findIndex((r) => r.uid === active.id);
    const to = reasons.findIndex((r) => r.uid === over.id);
    if (from >= 0 && to >= 0) onChange(arrayMove(reasons, from, to));
  };

  return (
    <section aria-label={title} className="min-w-0">
      <h4 className="mb-2 flex items-center gap-2 text-[13px] font-medium text-fg [&_svg]:size-4">
        {icon}
        {title}
        <span className="text-xs font-normal text-fg-subtle tabular">{cleanReasons(reasons).length}</span>
      </h4>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={reasons.map((r) => r.uid)} strategy={verticalListSortingStrategy}>
          <ul className="space-y-1">
            <AnimatePresence initial={false}>
              {reasons.map((reason, i) => (
                <ReasonRow
                  key={reason.uid}
                  reason={reason}
                  index={i}
                  error={errors[reason.uid]}
                  autoFocus={reason.uid === focusUid}
                  onChange={(text) =>
                    onChange(reasons.map((r) => (r.uid === reason.uid ? { ...r, text } : r)))
                  }
                  onRemove={() => onChange(reasons.filter((r) => r.uid !== reason.uid))}
                  onEnter={() => insertAfter(i)}
                />
              ))}
            </AnimatePresence>
          </ul>
        </SortableContext>
      </DndContext>
      {reasons.length === 0 && (
        <p className="rounded-lg border border-dashed border-border px-3 py-2.5 text-xs text-fg-subtle">
          No reasons yet. People can still type their own.
        </p>
      )}
      {listError && (
        <p role="alert" className="mt-1.5 text-xs text-danger">
          {listError}
        </p>
      )}
      <Button
        size="sm"
        variant="ghost"
        leftIcon={<Plus className="size-4" />}
        onClick={() => insertAfter(reasons.length - 1)}
        disabled={full}
        className="mt-1 -ml-1 text-primary hover:text-primary"
      >
        {full ? `Up to ${DEAL_REASONS_MAX} reasons` : 'Add reason'}
      </Button>
    </section>
  );
}

/** The workspace's win and loss reasons, offered when a deal is closed. */
export function DealReasonsCard() {
  const saved = useAuth((s) => s.me?.organization.dealSettings) ?? FALLBACK;
  const update = useUpdateOrganization();
  const [lost, setLost] = useState(() => toReasonDrafts(saved.lostReasons));
  const [won, setWon] = useState(() => toReasonDrafts(saved.wonReasons));
  const [requireLost, setRequireLost] = useState(saved.requireLostReason);
  const [listErrors, setListErrors] = useState<{ lost?: string; won?: string }>({});
  // Reset to the server's copy when it changes (saved here, or elsewhere and refetched).
  const signature = JSON.stringify(saved);
  const [synced, setSynced] = useState(signature);
  if (signature !== synced) {
    setSynced(signature);
    setLost(toReasonDrafts(saved.lostReasons));
    setWon(toReasonDrafts(saved.wonReasons));
    setRequireLost(saved.requireLostReason);
    setListErrors({});
  }

  const lostReasons = cleanReasons(lost);
  const wonReasons = cleanReasons(won);
  const dirty =
    !sameReasons(lostReasons, saved.lostReasons) ||
    !sameReasons(wonReasons, saved.wonReasons) ||
    requireLost !== saved.requireLostReason;
  const rowErrors = { ...reasonErrors(lost), ...reasonErrors(won) };

  const discard = () => {
    setLost(toReasonDrafts(saved.lostReasons));
    setWon(toReasonDrafts(saved.wonReasons));
    setRequireLost(saved.requireLostReason);
    setListErrors({});
  };

  const save = () => {
    if (Object.keys(rowErrors).length) return;
    const dealSettings = { lostReasons, wonReasons, requireLostReason: requireLost };
    const parsed = dealSettingsSchema.safeParse(dealSettings);
    if (!parsed.success) {
      const next: { lost?: string; won?: string } = {};
      for (const issue of parsed.error.issues) {
        if (issue.path[0] === 'lostReasons') next.lost ??= issue.message;
        else if (issue.path[0] === 'wonReasons') next.won ??= issue.message;
      }
      setListErrors(next);
      return;
    }
    setListErrors({});
    update.mutate(
      { dealSettings: parsed.data },
      {
        onSuccess: () => toast.success('Deal reasons saved'),
        onError: (error) => {
          if (isApiError(error) && error.code === 'VALIDATION_ERROR' && error.fields) {
            const fields = Object.entries(error.fields);
            const find = (prefix: string) => fields.find(([k]) => k.startsWith(prefix))?.[1][0];
            const next = { lost: find('dealSettings.lostReasons'), won: find('dealSettings.wonReasons') };
            if (next.lost || next.won) {
              setListErrors(next);
              return;
            }
          }
          toast.error(error.message, { id: errorToastId(error) });
        },
      },
    );
  };

  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Deal reasons</CardTitle>
          <CardDescription>
            Offered when someone marks a deal won or lost, so reports can show why. People can always type
            their own.
          </CardDescription>
        </div>
        <AnimatePresence>
          {dirty && (
            <motion.span
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
            >
              <Badge tone="warning">Unsaved</Badge>
            </motion.span>
          )}
        </AnimatePresence>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="grid gap-6 md:grid-cols-2">
          <ReasonList
            title="Lost reasons"
            icon={<CircleX className="text-danger" />}
            reasons={lost}
            errors={rowErrors}
            listError={listErrors.lost}
            onChange={setLost}
          />
          <ReasonList
            title="Won reasons"
            icon={<Trophy className="text-success" />}
            reasons={won}
            errors={rowErrors}
            listError={listErrors.won}
            onChange={setWon}
          />
        </div>
        <div className="flex items-start justify-between gap-4 rounded-xl border border-border bg-surface-2/50 px-4 py-3">
          <div className="min-w-0">
            <label htmlFor="require-lost-reason" className="text-[13px] font-medium text-fg">
              Require a reason for lost deals
            </label>
            <p className="mt-0.5 text-xs text-fg-subtle">
              A deal can&apos;t be marked lost without one. Won reasons are always optional.
            </p>
          </div>
          <Switch id="require-lost-reason" checked={requireLost} onCheckedChange={setRequireLost} />
        </div>
        <div className="flex justify-end gap-2">
          {dirty && (
            <Button variant="ghost" size="sm" onClick={discard} disabled={update.isPending}>
              Discard
            </Button>
          )}
          <Button
            size="sm"
            onClick={save}
            loading={update.isPending}
            disabled={!dirty || Object.keys(rowErrors).length > 0}
          >
            Save reasons
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
