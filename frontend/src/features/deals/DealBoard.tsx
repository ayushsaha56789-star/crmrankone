import {
  closestCorners,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { weightedValue, type DealBoardResponse, type DealDTO, type DealStageDef } from '@rankone/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Plus, Trophy, XCircle } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useCurrency } from '@/features/leads/hooks';
import { usePermission } from '@/hooks/usePermission';
import { cn, formatCurrency } from '@/lib/utils';
import { useMoveDeal, useInvalidateDeals } from './api';
import { CloseDealDialog, type DealOutcome } from './CloseDealDialog';
import { useDealDrawer } from './deal-drawer-store';
import { CloseDate, RottingBadge, rottingDays } from './meta';

type Columns = Record<string, DealDTO[]>;

const COLUMN_PREFIX = 'column:';
const OUTCOME_PREFIX = 'outcome:';

function toColumns(board: DealBoardResponse): Columns {
  return Object.fromEntries(board.columns.map((c) => [c.stage, c.deals]));
}

/** Outcome zones win over columns while the pointer is inside them. */
const collisions: CollisionDetection = (args) => {
  const outcome = pointerWithin({
    ...args,
    droppableContainers: args.droppableContainers.filter((c) => String(c.id).startsWith(OUTCOME_PREFIX)),
  });
  return outcome.length ? outcome : closestCorners(args);
};

function DealCard({
  deal,
  stage,
  overlay,
  dragging,
}: {
  deal: DealDTO;
  stage: DealStageDef | undefined;
  overlay?: boolean;
  dragging?: boolean;
}) {
  const currency = useCurrency();
  const quiet = rottingDays(deal, stage);
  return (
    <div
      className={cn(
        'rounded-xl border border-border bg-surface p-3 text-left shadow-soft transition-[box-shadow,border-color,transform] duration-150',
        !overlay && 'hover:-translate-y-0.5 hover:border-border-strong hover:shadow-lift',
        overlay && 'rotate-[2deg] cursor-grabbing border-primary/40 shadow-pop ring-4 ring-primary/10',
        dragging && 'opacity-40',
        quiet !== null && !overlay && 'border-l-2 border-l-warning',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="line-clamp-2 text-sm font-medium text-fg">{deal.title}</p>
          <p className="truncate text-xs text-fg-subtle">
            {deal.company?.name ?? deal.contact?.fullName ?? 'No company'}
          </p>
        </div>
        {deal.owner ? <Avatar name={deal.owner.fullName} size="sm" title={deal.owner.fullName} /> : null}
      </div>
      <div className="mt-3 flex items-end justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-[11px]">
          <CloseDate deal={deal} className="text-[11px]" />
          {quiet !== null && <RottingBadge days={quiet} compact />}
        </div>
        <div className="shrink-0 text-right">
          <p className="font-mono text-xs font-semibold text-fg tabular">
            {formatCurrency(deal.value, currency, true)}
          </p>
          <p className="text-[10px] text-fg-subtle tabular">{deal.probability}%</p>
        </div>
      </div>
    </div>
  );
}

function SortableCard({
  deal,
  stage,
  disabled,
}: {
  deal: DealDTO;
  stage: DealStageDef | undefined;
  disabled: boolean;
}) {
  const navigate = useNavigate();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: deal.id,
    disabled,
  });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      {...attributes}
      {...listeners}
      onClick={() => navigate(`/deals/${deal.id}`)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') navigate(`/deals/${deal.id}`);
      }}
      aria-label={`${deal.title}. Press space to pick up, arrows to move.`}
      className={cn(
        'touch-manipulation outline-none focus-visible:rounded-xl focus-visible:ring-2 focus-visible:ring-primary',
        !disabled && 'cursor-grab',
      )}
    >
      <DealCard deal={deal} stage={stage} dragging={isDragging} />
    </div>
  );
}

function BoardColumn({
  pipelineId,
  stage,
  deals,
  total,
  totalValue,
  weighted,
  canEdit,
  index,
}: {
  pipelineId: string;
  stage: DealStageDef;
  deals: DealDTO[];
  total: number;
  totalValue: number;
  weighted: number;
  canEdit: boolean;
  index: number;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `${COLUMN_PREFIX}${stage.key}` });
  const openCreate = useDealDrawer((s) => s.openCreate);
  const currency = useCurrency();

  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.04, type: 'spring', stiffness: 380, damping: 32 }}
      aria-label={`${stage.label} stage`}
      className="flex w-[290px] shrink-0 flex-col rounded-2xl border border-border bg-surface-2/50"
    >
      <header className="px-3 pt-3 pb-2">
        <div className="flex items-center gap-2">
          <span
            className="size-2.5 shrink-0 rounded-full"
            style={{ backgroundColor: stage.color, boxShadow: `0 0 0 4px ${stage.color}22` }}
          />
          <h3 className="truncate text-sm font-semibold">{stage.label}</h3>
          <span className="rounded-full bg-surface px-1.5 text-[11px] font-medium text-fg-muted ring-1 ring-border tabular">
            {total}
          </span>
          <span className="ml-auto text-[11px] text-fg-subtle tabular">{stage.probability}%</span>
          {canEdit && (
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={`Add deal to ${stage.label}`}
              onClick={() => openCreate({ pipelineId, stage: stage.key })}
            >
              <Plus className="size-3.5" />
            </Button>
          )}
        </div>
        <div className="mt-1.5 flex items-baseline justify-between gap-2 pl-[18px]">
          <span className="font-mono text-xs font-medium text-fg tabular">
            {formatCurrency(totalValue, currency, true)}
          </span>
          <span className="text-[11px] text-fg-subtle tabular" title="Weighted by win probability">
            {formatCurrency(weighted, currency, true)} weighted
          </span>
        </div>
        {/* How full the stage is, relative to its value: a quick visual of where the money sits. */}
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-surface-3">
          <motion.div
            className="h-full rounded-full"
            style={{ backgroundColor: stage.color }}
            initial={{ width: 0 }}
            animate={{ width: `${totalValue > 0 ? Math.max((weighted / totalValue) * 100, 4) : 0}%` }}
            transition={{ type: 'spring', stiffness: 160, damping: 26 }}
          />
        </div>
      </header>
      <div
        ref={setNodeRef}
        className={cn(
          'flex min-h-28 flex-1 flex-col gap-2 rounded-b-2xl px-2 pb-2 transition-colors',
          isOver && 'bg-primary-soft/50',
        )}
      >
        <SortableContext items={deals.map((d) => d.id)} strategy={verticalListSortingStrategy}>
          {deals.map((deal) => (
            <SortableCard key={deal.id} deal={deal} stage={stage} disabled={!canEdit} />
          ))}
        </SortableContext>
        {deals.length === 0 && (
          <div className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-border py-8 text-xs text-fg-subtle">
            Drop deals here
          </div>
        )}
        {total > deals.length && (
          <p className="px-1 pt-1 text-center text-[11px] text-fg-subtle">
            +{total - deals.length} more · use list view to see all
          </p>
        )}
      </div>
    </motion.section>
  );
}

function OutcomeZone({ outcome }: { outcome: DealOutcome }) {
  const { setNodeRef, isOver } = useDroppable({ id: `${OUTCOME_PREFIX}${outcome}` });
  const won = outcome === 'won';
  const Icon = won ? Trophy : XCircle;
  return (
    <div
      ref={setNodeRef}
      className={cn(
        'flex h-16 flex-1 items-center justify-center gap-2 rounded-2xl border-2 border-dashed text-sm font-semibold backdrop-blur-md transition-all',
        won
          ? 'border-success/50 bg-success-soft/80 text-success'
          : 'border-danger/50 bg-danger-soft/80 text-danger',
        isOver && 'scale-[1.03] border-solid shadow-pop',
      )}
    >
      <Icon className={cn('size-5 transition-transform', isOver && 'scale-125')} />
      {won ? 'Won' : 'Lost'}
    </div>
  );
}

export function DealBoard({ board, loading }: { board: DealBoardResponse | undefined; loading: boolean }) {
  const canEdit = usePermission('deals:manage');
  const move = useMoveDeal();
  const invalidate = useInvalidateDeals();
  const qc = useQueryClient();
  const [items, setItems] = useState<Columns>({});
  const [activeId, setActiveId] = useState<string | null>(null);
  const [closing, setClosing] = useState<{ deal: DealDTO; outcome: DealOutcome } | null>(null);
  const snapshot = useRef<Columns>({});
  const startColumn = useRef<string | null>(null);
  const stages = useMemo(() => board?.pipeline.stages ?? [], [board]);
  const stageByKey = useMemo(() => new Map(stages.map((s) => [s.key, s])), [stages]);

  // Sync from the server whenever fresh data arrives and nothing is being dragged.
  const [synced, setSynced] = useState<DealBoardResponse | undefined>(undefined);
  if (board !== synced && activeId === null) {
    setSynced(board);
    if (board) setItems(toColumns(board));
  }

  const server = useMemo(() => new Map(board?.columns.map((c) => [c.stage, c]) ?? []), [board]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const findColumn = (id: string): string | undefined => {
    if (id.startsWith(COLUMN_PREFIX)) return id.slice(COLUMN_PREFIX.length);
    if (id.startsWith(OUTCOME_PREFIX)) return undefined;
    return Object.keys(items).find((key) => items[key]?.some((d) => d.id === id));
  };
  const findDeal = (id: string) =>
    Object.values(items)
      .flat()
      .find((d) => d.id === id);
  const activeDeal = activeId ? findDeal(activeId) : undefined;

  const describe = (id: string): string => {
    if (id.startsWith(COLUMN_PREFIX)) {
      return `the ${stageByKey.get(id.slice(COLUMN_PREFIX.length))?.label ?? ''} stage`;
    }
    if (id.startsWith(OUTCOME_PREFIX)) return id.endsWith('won') ? 'Won' : 'Lost';
    return findDeal(id)?.title ?? 'deal';
  };

  const onDragStart = ({ active }: DragStartEvent) => {
    const id = String(active.id);
    snapshot.current = items;
    startColumn.current = findColumn(id) ?? null;
    setActiveId(id);
  };

  const onDragOver = ({ active, over }: DragOverEvent) => {
    if (!over) return;
    const from = findColumn(String(active.id));
    const to = findColumn(String(over.id));
    if (!from || !to || from === to) return;
    setItems((prev) => {
      const source = prev[from] ?? [];
      const target = prev[to] ?? [];
      const moving = source.find((d) => d.id === active.id);
      if (!moving) return prev;
      const overIndex = target.findIndex((d) => d.id === over.id);
      const insertAt = overIndex >= 0 ? overIndex : target.length;
      const stage = stageByKey.get(to);
      const probability = moving.customProbability ? moving.probability : (stage?.probability ?? 0);
      return {
        ...prev,
        [from]: source.filter((d) => d.id !== active.id),
        [to]: [
          ...target.slice(0, insertAt),
          { ...moving, stage: to, probability, weightedValue: weightedValue(moving.value, probability) },
          ...target.slice(insertAt),
        ],
      };
    });
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    const id = String(active.id);
    setActiveId(null);
    if (!over) {
      setItems(snapshot.current);
      return;
    }
    const overId = String(over.id);
    if (overId.startsWith(OUTCOME_PREFIX)) {
      // Back to where it was; it leaves the board once it's actually closed.
      const deal = Object.values(snapshot.current)
        .flat()
        .find((d) => d.id === id);
      setItems(snapshot.current);
      if (deal) setClosing({ deal, outcome: overId.endsWith('won') ? 'won' : 'lost' });
      return;
    }
    const column = findColumn(id);
    const overColumn = findColumn(overId);
    if (!column || !overColumn) return;

    let list = items[column] ?? [];
    if (column === overColumn) {
      const oldIndex = list.findIndex((d) => d.id === id);
      const newIndex = list.findIndex((d) => d.id === overId);
      if (oldIndex >= 0 && newIndex >= 0 && oldIndex !== newIndex) list = arrayMove(list, oldIndex, newIndex);
    }
    const index = list.findIndex((d) => d.id === id);
    const before = snapshot.current[startColumn.current ?? ''] ?? [];
    const unchanged = column === startColumn.current && before.findIndex((d) => d.id === id) === index;
    setItems({ ...items, [column]: list });
    if (unchanged || index < 0) return;

    const rollback = snapshot.current;
    move.mutate(
      {
        id,
        body: { stage: column, afterId: list[index - 1]?.id ?? null, beforeId: list[index + 1]?.id ?? null },
      },
      {
        onSuccess: (updated) => {
          setItems((prev) => ({
            ...prev,
            [column]: (prev[column] ?? []).map((d) => (d.id === updated.id ? updated : d)),
          }));
          if (column !== startColumn.current) {
            toast.success(`${updated.title} moved to ${stageByKey.get(column)?.label ?? column}`);
          }
          qc.setQueryData(['deals', 'detail', updated.id], updated);
          invalidate();
        },
        onError: (error) => {
          setItems(rollback);
          toast.error(error.message || "Couldn't move the deal. Your board was restored.");
        },
      },
    );
  };

  if (loading && !board) {
    return (
      <div className="flex gap-4 overflow-x-auto pb-4">
        {[0, 1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="w-[290px] shrink-0 space-y-2 rounded-2xl border border-border bg-surface-2/50 p-3"
          >
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-3 w-32" />
            {[0, 1, 2].map((j) => (
              <Skeleton key={j} className="h-24 w-full rounded-xl" />
            ))}
          </div>
        ))}
      </div>
    );
  }
  if (!board) return null;

  return (
    <>
      <DndContext
        sensors={sensors}
        collisionDetection={collisions}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDragEnd={onDragEnd}
        onDragCancel={() => {
          setActiveId(null);
          setItems(snapshot.current);
        }}
        accessibility={{
          announcements: {
            onDragStart: ({ active }) => `Picked up ${describe(String(active.id))}`,
            onDragOver: ({ active, over }) =>
              over
                ? `${describe(String(active.id))} is over ${describe(String(over.id))}`
                : 'Not over a stage',
            onDragEnd: ({ active, over }) =>
              over
                ? `Dropped ${describe(String(active.id))} on ${describe(String(over.id))}`
                : 'Dropped outside',
            onDragCancel: ({ active }) => `Cancelled moving ${describe(String(active.id))}`,
          },
        }}
      >
        <div className="-mx-4 flex gap-4 overflow-x-auto px-4 pb-4 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
          {stages.map((stage, i) => {
            const list = items[stage.key] ?? [];
            const column = server.get(stage.key);
            const loaded = column?.deals ?? [];
            const sum = (deals: DealDTO[], pick: (d: DealDTO) => number) =>
              deals.reduce((total, d) => total + pick(d), 0);
            return (
              <BoardColumn
                key={stage.key}
                index={i}
                pipelineId={board.pipeline.id}
                stage={stage}
                deals={list}
                total={Math.max((column?.total ?? 0) + list.length - loaded.length, list.length)}
                totalValue={Math.max(
                  (column?.totalValue ?? 0) + sum(list, (d) => d.value) - sum(loaded, (d) => d.value),
                  0,
                )}
                weighted={Math.max(
                  (column?.weightedValue ?? 0) +
                    sum(list, (d) => d.weightedValue) -
                    sum(loaded, (d) => d.weightedValue),
                  0,
                )}
                canEdit={canEdit}
              />
            );
          })}
        </div>
        {createPortal(
          <AnimatePresence>
            {activeId && (
              <motion.div
                initial={{ opacity: 0, y: 24 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 24 }}
                transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                className="fixed inset-x-0 bottom-4 z-40 mx-auto flex max-w-xl gap-3 px-4"
              >
                <OutcomeZone outcome="lost" />
                <OutcomeZone outcome="won" />
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
        <DragOverlay dropAnimation={{ duration: 180, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1)' }}>
          {activeDeal ? (
            <DealCard deal={activeDeal} stage={stageByKey.get(activeDeal.stage)} overlay />
          ) : null}
        </DragOverlay>
      </DndContext>
      <CloseDealDialog
        deal={closing?.deal ?? null}
        outcome={closing?.outcome ?? null}
        onOpenChange={(open) => !open && setClosing(null)}
      />
    </>
  );
}
