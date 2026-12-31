import type { DealDTO } from '@rankone/shared';
import { Handshake, List, Plus, SquareKanban } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { AnimatedNumber } from '@/components/motion/AnimatedNumber';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { Segmented } from '@/components/ui/tabs';
import { DataMenu } from '@/features/data-transfer/DataMenu';
import { Pagination } from '@/features/leads/LeadTable';
import { useCurrency } from '@/features/leads/hooks';
import { ColumnsMenu } from '@/features/list-layout/ColumnsMenu';
import { SavedViewsBar } from '@/features/views/SavedViewsBar';
import { usePermission } from '@/hooks/usePermission';
import { formatCurrency, formatNumber } from '@/lib/utils';
import { useDealBoard, useDeals, useDeleteDeal, usePipelineIndex, useUpdateDeal } from './api';
import { CloseDealDialog, type DealOutcome } from './CloseDealDialog';
import { DealBoard } from './DealBoard';
import { DealBulkBar } from './DealBulkBar';
import { DealFilterBar, PipelineSwitcher } from './DealFilters';
import { DealTable } from './DealTable';
import { useDealDrawer } from './deal-drawer-store';
import { useDealFilters } from './useDealFilters';

function BoardSummary({ count, value, weighted }: { count: number; value: number; weighted: number }) {
  const currency = useCurrency();
  const money = (v: number) => formatCurrency(v, currency, true);
  const items = [
    { label: 'Open deals', value: count, format: formatNumber },
    { label: 'Pipeline value', value, format: money },
    { label: 'Weighted forecast', value: weighted, format: money },
  ];
  return (
    <div className="mb-4 grid grid-cols-3 gap-2 sm:max-w-xl sm:gap-3">
      {items.map((item) => (
        <div key={item.label} className="rounded-xl border border-border bg-surface px-3 py-2.5 shadow-soft">
          <p className="truncate text-[11px] font-medium text-fg-subtle">{item.label}</p>
          <p className="mt-0.5 text-base font-semibold tracking-tight text-fg tabular sm:text-lg">
            <AnimatedNumber value={item.value} format={item.format} />
          </p>
        </div>
      ))}
    </div>
  );
}

export function DealsPage() {
  const { filters, update, clear, activeCount, listQuery, boardQuery, pageSizes } = useDealFilters();
  const isBoard = filters.view === 'board';
  const list = useDeals(listQuery, !isBoard);
  const board = useDealBoard(boardQuery, isBoard);
  const { pipelines, byId } = usePipelineIndex();
  const canManage = usePermission('deals:manage');
  const openCreate = useDealDrawer((s) => s.openCreate);
  const openEdit = useDealDrawer((s) => s.openEdit);
  const remove = useDeleteDeal();
  const reopen = useUpdateDeal();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [toDelete, setToDelete] = useState<DealDTO | null>(null);
  const [closing, setClosing] = useState<{ deal: DealDTO; outcome: DealOutcome } | null>(null);

  // A new page or filter set means a new selection.
  const selectionKey = `${filters.view}:${JSON.stringify(listQuery)}`;
  const [selectionFor, setSelectionFor] = useState(selectionKey);
  if (selectionFor !== selectionKey) {
    setSelectionFor(selectionKey);
    setSelected(new Set());
  }

  // If a filter change leaves us past the last page, step back.
  const totalPages = list.data?.totalPages ?? 1;
  useEffect(() => {
    if (list.data && filters.page > Math.max(totalPages, 1)) update({ page: Math.max(totalPages, 1) });
  }, [list.data, filters.page, totalPages, update]);

  const searching = Boolean(filters.q) || activeCount > 0;
  const columns = board.data?.columns ?? [];
  const boardCount = columns.reduce((sum, c) => sum + c.total, 0);
  const total = isBoard ? boardCount : (list.data?.totalResults ?? 0);
  // Stage filters only make sense within one pipeline.
  const stagePipeline = filters.pipelineId
    ? (byId.get(filters.pipelineId) ?? null)
    : pipelines.length === 1
      ? (pipelines[0] ?? null)
      : null;

  const onReopen = (deal: DealDTO) =>
    reopen.mutate(
      { id: deal.id, body: { status: 'open' } },
      { onSuccess: (updated) => toast.success(`${updated.title} reopened`) },
    );

  return (
    <div>
      <PageHeader
        title={
          <span className="flex items-baseline gap-3">
            Deals
            <AnimatePresence mode="wait">
              {(list.data || board.data) && (
                <motion.span
                  key={total}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="text-base font-normal text-fg-subtle tabular"
                >
                  {formatNumber(total)}
                </motion.span>
              )}
            </AnimatePresence>
          </span>
        }
        description="Every opportunity, from first conversation to signed contract."
        actions={
          <>
            <Segmented
              id="deal-view"
              value={filters.view}
              onChange={(view) => update({ view }, { resetPage: true })}
              items={[
                { value: 'list', label: 'List', icon: <List /> },
                { value: 'board', label: 'Board', icon: <SquareKanban /> },
              ]}
            />
            <PipelineSwitcher
              pipelines={pipelines}
              value={filters.pipelineId}
              onChange={(pipelineId) => update({ pipelineId })}
              allowAll={!isBoard}
            />
            <DataMenu resource="deals" filters={isBoard ? boardQuery : listQuery} total={total} />
            {canManage && (
              <Button
                leftIcon={<Plus className="size-4" />}
                onClick={() => openCreate(filters.pipelineId ? { pipelineId: filters.pipelineId } : {})}
              >
                New deal
              </Button>
            )}
          </>
        }
      />

      <SavedViewsBar resource="deals" />

      <div className="mb-4">
        <DealFilterBar
          filters={filters}
          update={update}
          clear={clear}
          activeCount={activeCount}
          pipeline={stagePipeline}
          board={isBoard}
          trailing={isBoard ? undefined : <ColumnsMenu resource="deals" />}
        />
      </div>

      <AnimatePresence mode="wait" initial={false}>
        {isBoard ? (
          <motion.div
            key="board"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
          >
            {board.isError ? (
              <Card>
                <EmptyState
                  icon={<Handshake />}
                  title="Couldn't load the pipeline"
                  description={board.error.message}
                  action={
                    <Button variant="secondary" onClick={() => void board.refetch()}>
                      Try again
                    </Button>
                  }
                />
              </Card>
            ) : (
              <>
                {board.data && (
                  <BoardSummary
                    count={boardCount}
                    value={columns.reduce((sum, c) => sum + c.totalValue, 0)}
                    weighted={columns.reduce((sum, c) => sum + c.weightedValue, 0)}
                  />
                )}
                <DealBoard board={board.data} loading={board.isLoading} />
              </>
            )}
          </motion.div>
        ) : (
          <motion.div
            key="list"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
          >
            <Card className="overflow-hidden">
              {list.isError ? (
                <EmptyState
                  icon={<Handshake />}
                  title="Couldn't load deals"
                  description={list.error.message}
                  action={
                    <Button variant="secondary" onClick={() => void list.refetch()}>
                      Try again
                    </Button>
                  }
                />
              ) : !list.isLoading && list.data && list.data.results.length === 0 ? (
                searching ? (
                  <EmptyState
                    icon={<Handshake />}
                    title="No deals match these filters"
                    description="Try a different search or clear the filters."
                    action={
                      <Button variant="secondary" onClick={clear}>
                        Clear filters
                      </Button>
                    }
                  />
                ) : (
                  <EmptyState
                    icon={<Handshake />}
                    title="No deals yet"
                    description="Create a deal for an opportunity, or convert a qualified lead from its page."
                    action={
                      canManage ? (
                        <Button leftIcon={<Plus className="size-4" />} onClick={() => openCreate()}>
                          Create your first deal
                        </Button>
                      ) : undefined
                    }
                  />
                )
              ) : (
                <>
                  <DealTable
                    deals={list.data?.results ?? []}
                    loading={list.isLoading}
                    fetching={list.isFetching}
                    sortBy={filters.sortBy}
                    onSort={(sortBy) => update({ sortBy })}
                    selected={selected}
                    onSelectedChange={setSelected}
                    onEdit={openEdit}
                    onClose={(deal, outcome) => setClosing({ deal, outcome })}
                    onReopen={onReopen}
                    onDelete={setToDelete}
                  />
                  {list.data && (
                    <Pagination
                      page={list.data.page}
                      limit={list.data.limit}
                      total={list.data.totalResults}
                      totalPages={list.data.totalPages}
                      pageSizes={pageSizes}
                      onPage={(page) => update({ page })}
                      onLimit={(limit) => update({ limit })}
                    />
                  )}
                </>
              )}
            </Card>
          </motion.div>
        )}
      </AnimatePresence>

      <DealBulkBar selected={selected} onClear={() => setSelected(new Set())} />
      <CloseDealDialog
        deal={closing?.deal ?? null}
        outcome={closing?.outcome ?? null}
        onOpenChange={(open) => !open && setClosing(null)}
      />
      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => !open && setToDelete(null)}
        title={`Delete ${toDelete?.title ?? 'deal'}?`}
        description="This permanently removes the deal with its tasks, notes and files. This can't be undone."
        confirmLabel="Delete deal"
        loading={remove.isPending}
        onConfirm={() => {
          if (!toDelete) return;
          remove.mutate(toDelete.id, {
            onSuccess: () => {
              toast.success(`${toDelete.title} deleted`);
              setToDelete(null);
            },
          });
        }}
      />
    </div>
  );
}
