import { COMMON_INDUSTRIES, COMPANY_SIZE_LABELS, COMPANY_SIZES, type CompanyDTO } from '@rankone/shared';
import { Building2, FunnelX, Plus, Search, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { CustomFieldFilters } from '@/features/custom-fields/CustomFieldFilters';
import { DataMenu, ImportButton } from '@/features/data-transfer/DataMenu';
import { MultiFilter, type FilterOption } from '@/features/leads/LeadFilters';
import { Pagination } from '@/features/leads/LeadTable';
import { ColumnsMenu } from '@/features/list-layout/ColumnsMenu';
import { useOwnerOptions } from '@/features/settings/api';
import { SavedViewsBar } from '@/features/views/SavedViewsBar';
import { useDebounce } from '@/hooks/useDebounce';
import { usePermission } from '@/hooks/usePermission';
import { useAuth } from '@/lib/auth-store';
import { formatNumber } from '@/lib/utils';
import { useCompanies, useCompanyIndustries } from './api';
import { CompanyTable } from './CompanyTable';
import { useCompanyDrawer } from './company-drawer-store';
import { DeleteCompanyDialog } from './DeleteCompanyDialog';
import { useCompanyFilters, type CompanyFilters } from './useCompanyFilters';

function CompanyFilterBar({
  filters,
  update,
  clear,
  activeCount,
}: {
  filters: CompanyFilters;
  update: (patch: Partial<CompanyFilters>) => void;
  clear: () => void;
  activeCount: number;
}) {
  const owners = useOwnerOptions();
  const meId = useAuth((s) => s.me?.user.id);
  const { data: used = [] } = useCompanyIndustries();
  const [search, setSearch] = useState(filters.q);
  const debounced = useDebounce(search, 300);

  // URL -> input (back button), input -> URL (debounced)
  const latest = useRef({ q: filters.q, update });
  useEffect(() => {
    latest.current = { q: filters.q, update };
  });
  const [urlQ, setUrlQ] = useState(filters.q);
  if (filters.q !== urlQ) {
    setUrlQ(filters.q);
    setSearch(filters.q);
  }
  useEffect(() => {
    if (debounced !== latest.current.q) latest.current.update({ q: debounced });
  }, [debounced]);

  // Industries in use first; keep any selected value visible even if it's no longer used.
  const industries = [...new Set([...used, ...filters.industry, ...(used.length ? [] : COMMON_INDUSTRIES)])];
  const ownerOptions: FilterOption[] = [
    { value: 'unassigned', label: 'Unassigned' },
    ...owners.map((o) => ({ value: o.id, label: o.id === meId ? `${o.fullName} (you)` : o.fullName })),
  ];

  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-start">
      <div className="w-full lg:w-72">
        <Input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name, domain, city…"
          leftIcon={<Search />}
          aria-label="Search companies"
          rightSlot={
            search ? (
              <Button variant="ghost" size="icon-xs" aria-label="Clear search" onClick={() => setSearch('')}>
                <X className="size-3.5" />
              </Button>
            ) : undefined
          }
        />
      </div>
      <div className="flex flex-1 flex-wrap items-center gap-2 lg:py-0.5">
        <MultiFilter
          label="Industry"
          options={industries.map((i) => ({ value: i, label: i }))}
          selected={filters.industry}
          onChange={(industry) => update({ industry })}
          searchable={industries.length > 8}
        />
        <MultiFilter
          label="Size"
          options={COMPANY_SIZES.map((s) => ({ value: s, label: COMPANY_SIZE_LABELS[s] }))}
          selected={filters.size}
          onChange={(size) => update({ size })}
        />
        <MultiFilter
          label="Owner"
          options={ownerOptions}
          selected={filters.ownerId}
          onChange={(ownerId) => update({ ownerId })}
          searchable={ownerOptions.length > 8}
        />
        <CustomFieldFilters resource="companies" value={filters.cf} onChange={(cf) => update({ cf })} />
        <AnimatePresence>
          {activeCount > 0 && (
            <motion.div
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
            >
              <Button variant="ghost" size="sm" leftIcon={<FunnelX className="size-3.5" />} onClick={clear}>
                Clear filters
              </Button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <div className="flex items-center gap-2 lg:py-0.5">
        <ColumnsMenu resource="companies" />
      </div>
    </div>
  );
}

export function CompaniesPage() {
  const { filters, update, clear, activeCount, listQuery, pageSizes } = useCompanyFilters();
  const list = useCompanies(listQuery);
  const canManage = usePermission('companies:manage');
  const openCreate = useCompanyDrawer((s) => s.openCreate);
  const openEdit = useCompanyDrawer((s) => s.openEdit);
  const [toDelete, setToDelete] = useState<CompanyDTO | null>(null);

  const totalPages = list.data?.totalPages ?? 1;
  useEffect(() => {
    if (list.data && filters.page > Math.max(totalPages, 1)) update({ page: Math.max(totalPages, 1) });
  }, [list.data, filters.page, totalPages, update]);

  const searching = Boolean(filters.q) || activeCount > 0;

  return (
    <div>
      <PageHeader
        title={
          <span className="flex items-baseline gap-3">
            Companies
            <AnimatePresence mode="wait">
              {list.data && (
                <motion.span
                  key={list.data.totalResults}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="text-base font-normal text-fg-subtle tabular"
                >
                  {formatNumber(list.data.totalResults)}
                </motion.span>
              )}
            </AnimatePresence>
          </span>
        }
        description="The accounts you sell into, with everyone you know there."
        actions={
          <>
            <DataMenu resource="companies" filters={listQuery} total={list.data?.totalResults} />
            {canManage && (
              <Button leftIcon={<Plus className="size-4" />} onClick={() => openCreate()}>
                New company
              </Button>
            )}
          </>
        }
      />

      <SavedViewsBar resource="companies" />

      <div className="mb-4">
        <CompanyFilterBar filters={filters} update={update} clear={clear} activeCount={activeCount} />
      </div>

      <Card className="overflow-hidden">
        {list.isError ? (
          <EmptyState
            icon={<Building2 />}
            title="Couldn't load companies"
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
              icon={<Building2 />}
              title="No companies match these filters"
              description="Try a different search or clear the filters."
              action={
                <Button variant="secondary" onClick={clear}>
                  Clear filters
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={<Building2 />}
              title="No companies yet"
              description="Group leads by the company they work at, and keep tasks and notes on the account."
              action={
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {canManage && (
                    <Button leftIcon={<Plus className="size-4" />} onClick={() => openCreate()}>
                      Add your first company
                    </Button>
                  )}
                  <ImportButton resource="companies" />
                </div>
              }
            />
          )
        ) : (
          <>
            <CompanyTable
              companies={list.data?.results ?? []}
              loading={list.isLoading}
              fetching={list.isFetching}
              sortBy={filters.sortBy}
              onSort={(sortBy) => update({ sortBy })}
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

      <DeleteCompanyDialog company={toDelete} onClose={() => setToDelete(null)} />
    </div>
  );
}
