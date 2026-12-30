import type { LeadDTO } from '@rankone/shared';
import { List, Plus, SquareKanban, Users } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { Segmented } from '@/components/ui/tabs';
import { DataMenu, ImportButton } from '@/features/data-transfer/DataMenu';
import { ColumnsMenu } from '@/features/list-layout/ColumnsMenu';
import { SavedViewsBar } from '@/features/views/SavedViewsBar';
import { usePermission } from '@/hooks/usePermission';
import { formatNumber } from '@/lib/utils';
import { useDeleteLead, useLeadBoard, useLeads } from './api';
import { BulkBar } from './BulkBar';
import { LeadBoard } from './LeadBoard';
import { LeadFilterBar } from './LeadFilters';
import { LeadTable, Pagination } from './LeadTable';
import { useLeadDrawer } from './lead-drawer-store';
import { useLeadFilters } from './useLeadFilters';

export function LeadsPage() {
  const { filters, update, clear, activeCount, listQuery, boardQuery, pageSizes } = useLeadFilters();
  const isBoard = filters.view === 'board';
  const list = useLeads(listQuery, !isBoard);
  const board = useLeadBoard(boardQuery, isBoard);
  const canCreate = usePermission('leads:create');
  const openCreate = useLeadDrawer((s) => s.openCreate);
  const openEdit = useLeadDrawer((s) => s.openEdit);
  const remove = useDeleteLead();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [toDelete, setToDelete] = useState<LeadDTO | null>(null);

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
  const total = isBoard
    ? (board.data?.columns.reduce((sum, c) => sum + c.total, 0) ?? 0)
    : (list.data?.totalResults ?? 0);

  return (
    <div>
      <PageHeader
        title={
          <span className="flex items-baseline gap-3">
            Leads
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
        description="Every prospect your team is working, in one place."
        actions={
          <>
            <Segmented
              id="lead-view"
              value={filters.view}
              onChange={(view) => update({ view }, { resetPage: true })}
              items={[
                { value: 'list', label: 'List', icon: <List /> },
                { value: 'board', label: 'Board', icon: <SquareKanban /> },
              ]}
            />
            <DataMenu resource="leads" filters={isBoard ? boardQuery : listQuery} total={total} />
            {canCreate && (
              <Button leftIcon={<Plus className="size-4" />} onClick={() => openCreate()}>
                New lead
              </Button>
            )}
          </>
        }
      />

      <SavedViewsBar resource="leads" />

      <div className="mb-4">
        <LeadFilterBar
          filters={filters}
          update={update}
          clear={clear}
          activeCount={activeCount}
          showStatus={!isBoard}
          showDates={!isBoard}
          trailing={isBoard ? undefined : <ColumnsMenu resource="leads" />}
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
            <LeadBoard columns={board.data?.columns} loading={board.isLoading} />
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
                  icon={<Users />}
                  title="Couldn't load leads"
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
                    icon={<Users />}
                    title="No leads match these filters"
                    description="Try a different search or clear the filters."
                    action={
                      <Button variant="secondary" onClick={clear}>
                        Clear filters
                      </Button>
                    }
                  />
                ) : (
                  <EmptyState
                    icon={<Users />}
                    title="Your pipeline starts here"
                    description="Add your first lead by hand, or bring your list in from a CSV file."
                    action={
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        {canCreate && (
                          <Button leftIcon={<Plus className="size-4" />} onClick={() => openCreate()}>
                            Add your first lead
                          </Button>
                        )}
                        <ImportButton resource="leads" />
                      </div>
                    }
                  />
                )
              ) : (
                <>
                  <LeadTable
                    leads={list.data?.results ?? []}
                    loading={list.isLoading}
                    fetching={list.isFetching}
                    sortBy={filters.sortBy}
                    onSort={(sortBy) => update({ sortBy })}
                    selected={selected}
                    onSelectedChange={setSelected}
                    onEdit={openEdit}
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

      <BulkBar selected={selected} onClear={() => setSelected(new Set())} />
      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => !open && setToDelete(null)}
        title={`Delete ${toDelete?.fullName ?? 'lead'}?`}
        description="This permanently removes the lead and its history. This can't be undone."
        confirmLabel="Delete lead"
        loading={remove.isPending}
        onConfirm={() => {
          if (!toDelete) return;
          remove.mutate(toDelete.id, {
            onSuccess: () => {
              toast.success(`${toDelete.fullName} deleted`);
              setToDelete(null);
            },
          });
        }}
      />
    </div>
  );
}
