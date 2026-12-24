import {
  closestCorners,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useDroppable,
  useSensor,
  useSensors,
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
import type { LeadBoardColumn, LeadDTO } from '@rankone/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { motion } from 'motion/react';
import { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { usePermission } from '@/hooks/usePermission';
import { cn, formatCurrency } from '@/lib/utils';
import { useMoveLead } from './api';
import { useCurrency, useLeadStatuses } from './hooks';
import { useLeadDrawer } from './lead-drawer-store';

type Columns = Record<string, LeadDTO[]>;

const COLUMN_PREFIX = 'column:';

function toColumns(columns: LeadBoardColumn[]): Columns {
  return Object.fromEntries(columns.map((c) => [c.status, c.leads]));
}

function LeadCard({ lead, overlay, dragging }: { lead: LeadDTO; overlay?: boolean; dragging?: boolean }) {
  const currency = useCurrency();
  return (
    <div
      className={cn(
        'rounded-xl border border-border bg-surface p-3 text-left shadow-soft transition-[box-shadow,border-color,transform] duration-150',
        !overlay && 'hover:-translate-y-0.5 hover:border-border-strong hover:shadow-lift',
        overlay && 'rotate-[2deg] cursor-grabbing border-primary/40 shadow-pop ring-4 ring-primary/10',
        dragging && 'opacity-40',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-fg">{lead.fullName}</p>
          <p className="truncate text-xs text-fg-subtle">
            {[lead.title, lead.companyName].filter(Boolean).join(' · ') || lead.email || 'No company'}
          </p>
        </div>
        {lead.owner ? <Avatar name={lead.owner.fullName} size="sm" title={lead.owner.fullName} /> : null}
      </div>
      {(lead.value !== null || lead.tags.length > 0) && (
        <div className="mt-3 flex items-center justify-between gap-2">
          <div className="flex min-w-0 gap-1">
            {lead.tags.slice(0, 2).map((t) => (
              <span key={t} className="truncate rounded bg-surface-2 px-1.5 py-0.5 text-[10px] text-fg-muted">
                #{t}
              </span>
            ))}
          </div>
          {lead.value !== null && (
            <span className="shrink-0 font-mono text-xs font-medium text-fg tabular">
              {formatCurrency(lead.value, currency, true)}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

function SortableCard({ lead, disabled }: { lead: LeadDTO; disabled: boolean }) {
  const navigate = useNavigate();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: lead.id,
    disabled,
  });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      {...attributes}
      {...listeners}
      onClick={() => navigate(`/leads/${lead.id}`)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') navigate(`/leads/${lead.id}`);
      }}
      aria-label={`${lead.fullName}. Press space to pick up, arrows to move.`}
      className={cn(
        'touch-manipulation outline-none focus-visible:rounded-xl focus-visible:ring-2 focus-visible:ring-primary',
        !disabled && 'cursor-grab',
      )}
    >
      <LeadCard lead={lead} dragging={isDragging} />
    </div>
  );
}

function BoardColumn({
  status,
  label,
  color,
  leads,
  total,
  totalValue,
  canEdit,
  canCreate,
  index,
}: {
  status: string;
  label: string;
  color: string;
  leads: LeadDTO[];
  total: number;
  totalValue: number;
  canEdit: boolean;
  canCreate: boolean;
  index: number;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `${COLUMN_PREFIX}${status}` });
  const openCreate = useLeadDrawer((s) => s.openCreate);
  const currency = useCurrency();

  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.04, type: 'spring', stiffness: 380, damping: 32 }}
      aria-label={`${label} column`}
      className="flex w-[290px] shrink-0 flex-col rounded-2xl border border-border bg-surface-2/50"
    >
      <header className="flex items-center gap-2 px-3 pt-3 pb-2">
        <span
          className="size-2.5 rounded-full"
          style={{ backgroundColor: color, boxShadow: `0 0 0 4px ${color}22` }}
        />
        <h3 className="truncate text-sm font-semibold">{label}</h3>
        <span className="rounded-full bg-surface px-1.5 text-[11px] font-medium text-fg-muted ring-1 ring-border tabular">
          {total}
        </span>
        <span className="ml-auto font-mono text-[11px] text-fg-subtle tabular">
          {formatCurrency(totalValue, currency, true)}
        </span>
        {canCreate && (
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={`Add lead to ${label}`}
            onClick={() => openCreate(status)}
          >
            <Plus className="size-3.5" />
          </Button>
        )}
      </header>
      <div
        ref={setNodeRef}
        className={cn(
          'flex min-h-28 flex-1 flex-col gap-2 rounded-b-2xl px-2 pb-2 transition-colors',
          isOver && 'bg-primary-soft/50',
        )}
      >
        <SortableContext items={leads.map((l) => l.id)} strategy={verticalListSortingStrategy}>
          {leads.map((lead) => (
            <SortableCard key={lead.id} lead={lead} disabled={!canEdit} />
          ))}
        </SortableContext>
        {leads.length === 0 && (
          <div className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-border py-8 text-xs text-fg-subtle">
            Drop leads here
          </div>
        )}
        {total > leads.length && (
          <p className="px-1 pt-1 text-center text-[11px] text-fg-subtle">
            +{total - leads.length} more · use list view to see all
          </p>
        )}
      </div>
    </motion.section>
  );
}

export function LeadBoard({
  columns,
  loading,
}: {
  columns: LeadBoardColumn[] | undefined;
  loading: boolean;
}) {
  const { statuses, get } = useLeadStatuses();
  const canEdit = usePermission('leads:update');
  const canCreate = usePermission('leads:create');
  const move = useMoveLead();
  const qc = useQueryClient();
  const [items, setItems] = useState<Columns>({});
  const [activeId, setActiveId] = useState<string | null>(null);
  const snapshot = useRef<Columns>({});
  const startColumn = useRef<string | null>(null);

  // Sync from the server whenever fresh data arrives and nothing is being dragged.
  const [synced, setSynced] = useState<LeadBoardColumn[] | undefined>(undefined);
  if (columns !== synced && activeId === null) {
    setSynced(columns);
    if (columns) setItems(toColumns(columns));
  }

  const serverCounts = useMemo(() => {
    const map = new Map<string, LeadBoardColumn>();
    columns?.forEach((c) => map.set(c.status, c));
    return map;
  }, [columns]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const findColumn = (id: string): string | undefined => {
    if (id.startsWith(COLUMN_PREFIX)) return id.slice(COLUMN_PREFIX.length);
    return Object.keys(items).find((key) => items[key]?.some((l) => l.id === id));
  };

  const activeLead = activeId
    ? Object.values(items)
        .flat()
        .find((l) => l.id === activeId)
    : undefined;

  /** Screen-reader friendly name for a card or column id. */
  const describe = (id: string): string => {
    if (id.startsWith(COLUMN_PREFIX)) return `the ${get(id.slice(COLUMN_PREFIX.length)).label} column`;
    return (
      Object.values(items)
        .flat()
        .find((l) => l.id === id)?.fullName ?? 'lead'
    );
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
      const moving = source.find((l) => l.id === active.id);
      if (!moving) return prev;
      const overIndex = target.findIndex((l) => l.id === over.id);
      const insertAt = overIndex >= 0 ? overIndex : target.length;
      return {
        ...prev,
        [from]: source.filter((l) => l.id !== active.id),
        [to]: [...target.slice(0, insertAt), { ...moving, status: to }, ...target.slice(insertAt)],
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
    const column = findColumn(id);
    const overColumn = findColumn(String(over.id));
    if (!column || !overColumn) return;

    let list = items[column] ?? [];
    if (column === overColumn) {
      const oldIndex = list.findIndex((l) => l.id === id);
      const newIndex = list.findIndex((l) => l.id === over.id);
      if (oldIndex >= 0 && newIndex >= 0 && oldIndex !== newIndex) list = arrayMove(list, oldIndex, newIndex);
    }
    const index = list.findIndex((l) => l.id === id);
    const before = snapshot.current[startColumn.current ?? ''] ?? [];
    const unchanged = column === startColumn.current && before.findIndex((l) => l.id === id) === index;
    const next = { ...items, [column]: list };
    setItems(next);
    if (unchanged || index < 0) return;

    const rollback = snapshot.current;
    move.mutate(
      {
        id,
        body: { status: column, afterId: list[index - 1]?.id ?? null, beforeId: list[index + 1]?.id ?? null },
      },
      {
        onSuccess: (updated) => {
          setItems((prev) => ({
            ...prev,
            [column]: (prev[column] ?? []).map((l) => (l.id === updated.id ? updated : l)),
          }));
          if (column !== startColumn.current)
            toast.success(`${updated.fullName} moved to ${get(column).label}`);
          void qc.invalidateQueries({ queryKey: ['leads'] });
          void qc.invalidateQueries({ queryKey: ['dashboard'] });
        },
        onError: (error) => {
          setItems(rollback);
          toast.error(error.message || "Couldn't move the lead. Your board was restored.");
        },
      },
    );
  };

  if (loading && !columns) {
    return (
      <div className="flex gap-4 overflow-x-auto pb-4">
        {statuses.slice(0, 5).map((s) => (
          <div
            key={s.key}
            className="w-[290px] shrink-0 space-y-2 rounded-2xl border border-border bg-surface-2/50 p-3"
          >
            <Skeleton className="h-4 w-24" />
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-20 w-full rounded-xl" />
            ))}
          </div>
        ))}
      </div>
    );
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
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
              : 'Not over a column',
          onDragEnd: ({ active, over }) =>
            over
              ? `Dropped ${describe(String(active.id))} in ${get(findColumn(String(over.id)) ?? '').label}`
              : 'Dropped outside the board',
          onDragCancel: ({ active }) => `Cancelled moving ${describe(String(active.id))}`,
        },
      }}
    >
      <div className="-mx-4 flex gap-4 overflow-x-auto px-4 pb-4 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
        {statuses.map((s, i) => {
          const list = items[s.key] ?? [];
          const server = serverCounts.get(s.key);
          const serverLeads = server?.leads ?? [];
          const delta = list.length - serverLeads.length;
          const valueDelta =
            list.reduce((sum, l) => sum + (l.value ?? 0), 0) -
            serverLeads.reduce((sum, l) => sum + (l.value ?? 0), 0);
          return (
            <BoardColumn
              key={s.key}
              index={i}
              status={s.key}
              label={s.label}
              color={s.color}
              leads={list}
              total={Math.max((server?.total ?? 0) + delta, list.length)}
              totalValue={Math.max((server?.totalValue ?? 0) + valueDelta, 0)}
              canEdit={canEdit}
              canCreate={canCreate}
            />
          );
        })}
      </div>
      <DragOverlay dropAnimation={{ duration: 180, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1)' }}>
        {activeLead ? <LeadCard lead={activeLead} overlay /> : null}
      </DragOverlay>
    </DndContext>
  );
}
