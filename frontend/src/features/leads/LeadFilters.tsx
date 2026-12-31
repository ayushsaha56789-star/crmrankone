import { LEAD_SOURCE_LABELS, LEAD_SOURCES } from '@rankone/shared';
import { CalendarRange, ChevronDown, FunnelX, Search, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/menu';
import { CustomFieldFilters } from '@/features/custom-fields/CustomFieldFilters';
import { useOwnerOptions } from '@/features/settings/api';
import { useDebounce } from '@/hooks/useDebounce';
import { useAuth } from '@/lib/auth-store';
import { cn, formatDate } from '@/lib/utils';
import { useLeadTags } from './api';
import { useLeadStatuses } from './hooks';
import type { LeadFilters } from './useLeadFilters';

export interface FilterOption {
  value: string;
  label: string;
  color?: string;
}

export function MultiFilter({
  label,
  options,
  selected,
  onChange,
  searchable,
  emptyText = 'Nothing to filter yet',
}: {
  label: string;
  options: FilterOption[];
  selected: string[];
  onChange: (values: string[]) => void;
  searchable?: boolean;
  emptyText?: string;
}) {
  const [term, setTerm] = useState('');
  const visible = options.filter((o) => o.label.toLowerCase().includes(term.toLowerCase()));
  const selectedLabels = options.filter((o) => selected.includes(o.value)).map((o) => o.label);
  const toggle = (value: string) =>
    onChange(selected.includes(value) ? selected.filter((v) => v !== value) : [...selected, value]);

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            'inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[13px] font-medium transition-colors',
            selected.length
              ? 'border-primary/40 bg-primary-soft text-primary'
              : 'border-dashed border-border-strong text-fg-muted hover:border-solid hover:bg-surface-2 hover:text-fg',
          )}
        >
          {label}
          {selected.length > 0 && (
            <span className="max-w-32 truncate font-normal">
              : {selectedLabels.length <= 2 ? selectedLabels.join(', ') : `${selectedLabels.length} selected`}
            </span>
          )}
          <ChevronDown className="size-3.5 opacity-60" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-60 p-1">
        {searchable && (
          <div className="p-1">
            <Input
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              placeholder={`Search ${label.toLowerCase()}…`}
              className="h-8"
            />
          </div>
        )}
        <div className="max-h-64 overflow-y-auto py-1" role="listbox" aria-multiselectable>
          {visible.length === 0 && (
            <p className="px-3 py-4 text-center text-xs text-fg-subtle">{emptyText}</p>
          )}
          {visible.map((o) => {
            const on = selected.includes(o.value);
            return (
              <div
                key={o.value}
                role="option"
                aria-selected={on}
                tabIndex={0}
                onClick={() => toggle(o.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    toggle(o.value);
                  }
                }}
                className="flex h-8 cursor-pointer items-center gap-2.5 rounded-lg px-2 text-sm outline-none hover:bg-surface-2 focus-visible:bg-surface-2"
              >
                <Checkbox checked={on} onCheckedChange={() => toggle(o.value)} label={o.label} />
                {o.color && <span className="size-2 rounded-full" style={{ backgroundColor: o.color }} />}
                <span className="truncate">{o.label}</span>
              </div>
            );
          })}
        </div>
        {selected.length > 0 && (
          <div className="border-t border-border p-1">
            <Button variant="ghost" size="xs" className="w-full" onClick={() => onChange([])}>
              Clear
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

export function DateFilter({
  from,
  to,
  onChange,
  label: idle = 'Created',
  id = 'filter',
}: {
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
  /** Shown while no dates are picked. */
  label?: string;
  id?: string;
}) {
  const active = Boolean(from || to);
  const label = active ? `${from ? formatDate(from) : '…'} – ${to ? formatDate(to) : '…'}` : idle;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            'inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[13px] font-medium transition-colors',
            active
              ? 'border-primary/40 bg-primary-soft text-primary'
              : 'border-dashed border-border-strong text-fg-muted hover:border-solid hover:bg-surface-2 hover:text-fg',
          )}
        >
          <CalendarRange className="size-3.5" />
          {label}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-64 space-y-3 p-3">
        <Field label="From" htmlFor={`${id}-from`}>
          <Input
            id={`${id}-from`}
            type="date"
            value={from}
            max={to || undefined}
            onChange={(e) => onChange(e.target.value, to)}
          />
        </Field>
        <Field label="To" htmlFor={`${id}-to`}>
          <Input
            id={`${id}-to`}
            type="date"
            value={to}
            min={from || undefined}
            onChange={(e) => onChange(from, e.target.value)}
          />
        </Field>
        {active && (
          <Button variant="ghost" size="xs" className="w-full" onClick={() => onChange('', '')}>
            Clear dates
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}

export function LeadFilterBar({
  filters,
  update,
  clear,
  activeCount,
  showStatus,
  showDates,
  trailing,
}: {
  filters: LeadFilters;
  update: (patch: Partial<LeadFilters>) => void;
  clear: () => void;
  activeCount: number;
  showStatus: boolean;
  showDates: boolean;
  trailing?: ReactNode;
}) {
  const { statuses } = useLeadStatuses();
  const owners = useOwnerOptions();
  const meId = useAuth((s) => s.me?.user.id);
  const { data: tags = [] } = useLeadTags();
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
          placeholder="Search name, email, company…"
          leftIcon={<Search />}
          aria-label="Search leads"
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
        {showStatus && (
          <MultiFilter
            label="Status"
            options={statuses.map((s) => ({ value: s.key, label: s.label, color: s.color }))}
            selected={filters.status}
            onChange={(status) => update({ status })}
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
          label="Source"
          options={LEAD_SOURCES.map((s) => ({ value: s, label: LEAD_SOURCE_LABELS[s] }))}
          selected={filters.source}
          onChange={(source) => update({ source })}
        />
        <MultiFilter
          label="Tag"
          options={tags.map((t) => ({ value: t, label: `#${t}` }))}
          selected={filters.tag}
          onChange={(tag) => update({ tag })}
          searchable={tags.length > 8}
          emptyText="No tags yet"
        />
        {showDates && (
          <DateFilter
            from={filters.createdFrom}
            to={filters.createdTo}
            onChange={(createdFrom, createdTo) => update({ createdFrom, createdTo })}
          />
        )}
        <CustomFieldFilters resource="leads" value={filters.cf} onChange={(cf) => update({ cf })} />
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
