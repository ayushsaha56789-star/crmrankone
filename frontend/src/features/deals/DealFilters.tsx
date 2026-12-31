import { DEAL_STATUS_COLORS, DEAL_STATUS_LABELS, DEAL_STATUSES, type PipelineDTO } from '@rankone/shared';
import { Check, ChevronDown, FunnelX, Search, SquareKanban, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from '@/components/ui/menu';
import { CustomFieldFilters } from '@/features/custom-fields/CustomFieldFilters';
import { DateFilter, MultiFilter, type FilterOption } from '@/features/leads/LeadFilters';
import { useOwnerOptions } from '@/features/settings/api';
import { useDebounce } from '@/hooks/useDebounce';
import { useAuth } from '@/lib/auth-store';
import { cn, formatNumber } from '@/lib/utils';
import { useDealTags } from './api';
import type { DealFilters } from './useDealFilters';

/** Picks the pipeline to show. Lists can also show every pipeline at once. */
export function PipelineSwitcher({
  pipelines,
  value,
  onChange,
  allowAll,
}: {
  pipelines: PipelineDTO[];
  value: string;
  onChange: (id: string) => void;
  allowAll: boolean;
}) {
  if (pipelines.length <= 1) return null;
  const current = pipelines.find((p) => p.id === value);
  const fallback = allowAll ? null : (pipelines.find((p) => p.isDefault) ?? pipelines[0]);
  const label = current?.name ?? fallback?.name ?? 'All pipelines';
  const selected = current?.id ?? fallback?.id ?? '';
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button
          variant="secondary"
          leftIcon={<SquareKanban className="size-4" />}
          rightIcon={<ChevronDown className="size-3.5 opacity-60" />}
          aria-label={`Pipeline: ${label}`}
        >
          <span className="max-w-40 truncate">{label}</span>
        </Button>
      </MenuTrigger>
      <MenuContent className="w-64">
        <MenuLabel>Pipelines</MenuLabel>
        {allowAll && (
          <>
            <MenuItem onSelect={() => onChange('')}>
              <Check className={cn(selected !== '' && 'invisible')} />
              <span className="flex-1">All pipelines</span>
            </MenuItem>
            <MenuSeparator />
          </>
        )}
        {pipelines.map((p) => (
          <MenuItem key={p.id} onSelect={() => onChange(p.isDefault && !allowAll ? '' : p.id)}>
            <Check className={cn(selected !== p.id && 'invisible')} />
            <span className="flex-1 truncate">{p.name}</span>
            <span className="text-[11px] text-fg-subtle tabular">{formatNumber(p.openDeals)} open</span>
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  );
}

export function DealFilterBar({
  filters,
  update,
  clear,
  activeCount,
  pipeline,
  board,
  trailing,
}: {
  filters: DealFilters;
  update: (patch: Partial<DealFilters>) => void;
  clear: () => void;
  activeCount: number;
  /** The pipeline whose stages can be filtered on (none when the list shows them all). */
  pipeline: PipelineDTO | null;
  board: boolean;
  trailing?: ReactNode;
}) {
  const owners = useOwnerOptions();
  const meId = useAuth((s) => s.me?.user.id);
  const { data: tags = [] } = useDealTags();
  const [search, setSearch] = useState(filters.q);
  const debounced = useDebounce(search, 300);

  // URL -> input (e.g. back button), input -> URL (debounced)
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
          placeholder="Search deals…"
          leftIcon={<Search />}
          aria-label="Search deals"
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
        {!board && pipeline && (
          <MultiFilter
            label="Stage"
            options={pipeline.stages.map((s) => ({ value: s.key, label: s.label, color: s.color }))}
            selected={filters.stage}
            onChange={(stage) => update({ stage })}
          />
        )}
        {!board && (
          <MultiFilter
            label="Status"
            options={DEAL_STATUSES.map((s) => ({
              value: s,
              label: DEAL_STATUS_LABELS[s],
              color: DEAL_STATUS_COLORS[s],
            }))}
            selected={filters.status}
            onChange={(status) => update({ status: status as DealFilters['status'] })}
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
          options={tags.map((t) => ({ value: t, label: `#${t}` }))}
          selected={filters.tag}
          onChange={(tag) => update({ tag })}
          searchable={tags.length > 8}
          emptyText="No tags yet"
        />
        <DateFilter
          id="deal-close"
          label="Close date"
          from={filters.closeFrom}
          to={filters.closeTo}
          onChange={(closeFrom, closeTo) => update({ closeFrom, closeTo })}
        />
        <CustomFieldFilters resource="deals" value={filters.cf} onChange={(cf) => update({ cf })} />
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
      {trailing && <div className="flex items-center gap-2 lg:py-0.5">{trailing}</div>}
    </div>
  );
}
