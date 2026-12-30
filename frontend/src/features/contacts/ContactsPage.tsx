import type { ContactDTO } from '@rankone/shared';
import { ContactRound, FunnelX, Plus, Search, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { useCompanies } from '@/features/companies/api';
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
import { useContacts, useContactTags } from './api';
import { useContactDrawer } from './contact-drawer-store';
import { ContactTable } from './ContactTable';
import { DeleteContactDialog } from './DeleteContactDialog';
import { useContactFilters, type ContactFilters } from './useContactFilters';

function ContactFilterBar({
  filters,
  update,
  clear,
  activeCount,
}: {
  filters: ContactFilters;
  update: (patch: Partial<ContactFilters>) => void;
  clear: () => void;
  activeCount: number;
}) {
  const owners = useOwnerOptions();
  const meId = useAuth((s) => s.me?.user.id);
  const canCompanies = usePermission('companies:view');
  const companies = useCompanies({ limit: 100, sortBy: 'name:asc' }, canCompanies);
  const { data: tags = [] } = useContactTags();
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

  const companyOptions: FilterOption[] = [
    { value: 'none', label: 'No company' },
    ...(companies.data?.results ?? []).map((c) => ({ value: c.id, label: c.name })),
  ];
  const ownerOptions: FilterOption[] = [
    { value: 'unassigned', label: 'Unassigned' },
    ...owners.map((o) => ({ value: o.id, label: o.id === meId ? `${o.fullName} (you)` : o.fullName })),
  ];
  const tagOptions = [...new Set([...tags, ...filters.tag])].map((t) => ({ value: t, label: `#${t}` }));

  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-start">
      <div className="w-full lg:w-72">
        <Input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name, email, title…"
          leftIcon={<Search />}
          aria-label="Search contacts"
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
        {canCompanies && (
          <MultiFilter
            label="Company"
            options={companyOptions}
            selected={filters.companyId}
            onChange={(companyId) => update({ companyId })}
            searchable={companyOptions.length > 8}
          />
        )}
        <MultiFilter
          label="Owner"
          options={ownerOptions}
          selected={filters.ownerId}
          onChange={(ownerId) => update({ ownerId })}
          searchable={ownerOptions.length > 8}
        />
        <MultiFilter
          label="Tag"
          options={tagOptions}
          selected={filters.tag}
          onChange={(tag) => update({ tag })}
          searchable={tagOptions.length > 8}
          emptyText="No tags on contacts yet"
        />
        <CustomFieldFilters resource="contacts" value={filters.cf} onChange={(cf) => update({ cf })} />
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
        <ColumnsMenu resource="contacts" />
      </div>
    </div>
  );
}

export function ContactsPage() {
  const { filters, update, clear, activeCount, listQuery, pageSizes } = useContactFilters();
  const list = useContacts(listQuery);
  const canManage = usePermission('contacts:manage');
  const openCreate = useContactDrawer((s) => s.openCreate);
  const openEdit = useContactDrawer((s) => s.openEdit);
  const [toDelete, setToDelete] = useState<ContactDTO | null>(null);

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
            Contacts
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
        description="Everyone you work with at your customers and partners."
        actions={
          <>
            <DataMenu resource="contacts" filters={listQuery} total={list.data?.totalResults} />
            {canManage && (
              <Button leftIcon={<Plus className="size-4" />} onClick={() => openCreate()}>
                New contact
              </Button>
            )}
          </>
        }
      />

      <SavedViewsBar resource="contacts" />

      <div className="mb-4">
        <ContactFilterBar filters={filters} update={update} clear={clear} activeCount={activeCount} />
      </div>

      <Card className="overflow-hidden">
        {list.isError ? (
          <EmptyState
            icon={<ContactRound />}
            title="Couldn't load contacts"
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
              icon={<ContactRound />}
              title="No contacts match these filters"
              description="Try a different search or clear the filters."
              action={
                <Button variant="secondary" onClick={clear}>
                  Clear filters
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={<ContactRound />}
              title="No contacts yet"
              description="Keep track of the finance leads, assistants and champions at the companies you work with."
              action={
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {canManage && (
                    <Button leftIcon={<Plus className="size-4" />} onClick={() => openCreate()}>
                      Add your first contact
                    </Button>
                  )}
                  <ImportButton resource="contacts" />
                </div>
              }
            />
          )
        ) : (
          <>
            <ContactTable
              contacts={list.data?.results ?? []}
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

      <DeleteContactDialog contact={toDelete} onClose={() => setToDelete(null)} />
    </div>
  );
}
