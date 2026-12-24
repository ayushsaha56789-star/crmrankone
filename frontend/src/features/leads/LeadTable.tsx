import { LEAD_SOURCE_LABELS, type LeadDTO } from '@rankone/shared';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  Pencil,
  Trash,
} from 'lucide-react';
import { motion } from 'motion/react';
import { Link, useNavigate } from 'react-router';
import { Avatar } from '@/components/ui/avatar';
import { StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { NativeSelect } from '@/components/ui/input';
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/components/ui/menu';
import { Skeleton } from '@/components/ui/skeleton';
import { usePermission } from '@/hooks/usePermission';
import { cn, formatCurrency, formatNumber, formatRelative } from '@/lib/utils';
import { useCurrency, useLeadStatuses } from './hooks';

interface Column {
  key: string;
  label: string;
  sort?: string;
  className?: string;
}

const COLUMNS: Column[] = [
  { key: 'name', label: 'Name', sort: 'firstName', className: 'min-w-56' },
  { key: 'company', label: 'Company', sort: 'companyName', className: 'min-w-44' },
  { key: 'status', label: 'Status', sort: 'status' },
  { key: 'owner', label: 'Owner', className: 'min-w-36' },
  { key: 'value', label: 'Value', sort: 'value', className: 'text-right' },
  { key: 'source', label: 'Source' },
  { key: 'created', label: 'Created', sort: 'createdAt' },
];

function SortHeader({
  column,
  sortBy,
  onSort,
}: {
  column: Column;
  sortBy: string;
  onSort: (sortBy: string) => void;
}) {
  const [field, dir] = sortBy.split(':');
  if (!column.sort) return <span>{column.label}</span>;
  const active = field === column.sort;
  const Icon = !active ? ArrowUpDown : dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <button
      type="button"
      onClick={() => onSort(`${column.sort}:${active && dir === 'desc' ? 'asc' : 'desc'}`)}
      className={cn(
        'group inline-flex items-center gap-1 hover:text-fg',
        active && 'text-fg',
        column.className?.includes('text-right') && 'flex-row-reverse',
      )}
      aria-label={`Sort by ${column.label}`}
    >
      {column.label}
      <Icon
        className={cn(
          'size-3 transition-opacity',
          active ? 'opacity-100' : 'opacity-0 group-hover:opacity-60',
        )}
      />
    </button>
  );
}

export function LeadTable({
  leads,
  loading,
  fetching,
  sortBy,
  onSort,
  selected,
  onSelectedChange,
  onEdit,
  onDelete,
}: {
  leads: LeadDTO[];
  loading: boolean;
  fetching: boolean;
  sortBy: string;
  onSort: (sortBy: string) => void;
  selected: Set<string>;
  onSelectedChange: (next: Set<string>) => void;
  onEdit: (lead: LeadDTO) => void;
  onDelete: (lead: LeadDTO) => void;
}) {
  const navigate = useNavigate();
  const { get: getStatus } = useLeadStatuses();
  const currency = useCurrency();
  const canSelect = usePermission('leads:update');
  const canDelete = usePermission('leads:delete');

  const allSelected = leads.length > 0 && leads.every((l) => selected.has(l.id));
  const someSelected = !allSelected && leads.some((l) => selected.has(l.id));

  const toggleAll = () => {
    const next = new Set(selected);
    if (allSelected) leads.forEach((l) => next.delete(l.id));
    else leads.forEach((l) => next.add(l.id));
    onSelectedChange(next);
  };
  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onSelectedChange(next);
  };

  return (
    <div className="relative overflow-x-auto">
      {fetching && !loading && (
        <motion.div
          className="absolute inset-x-0 top-0 z-10 h-0.5 origin-left bg-primary"
          initial={{ scaleX: 0 }}
          animate={{ scaleX: [0, 0.7, 0.9] }}
          transition={{ duration: 1.2, ease: 'easeOut' }}
        />
      )}
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border text-left text-xs font-medium text-fg-subtle">
            {canSelect && (
              <th className="w-10 py-2.5 pl-4">
                <Checkbox
                  checked={allSelected ? true : someSelected ? 'indeterminate' : false}
                  onCheckedChange={toggleAll}
                  label="Select all leads on this page"
                  disabled={leads.length === 0}
                />
              </th>
            )}
            {COLUMNS.map((c) => (
              <th
                key={c.key}
                scope="col"
                className={cn('px-3 py-2.5 font-medium whitespace-nowrap', c.className)}
              >
                <SortHeader column={c} sortBy={sortBy} onSort={onSort} />
              </th>
            ))}
            <th className="w-12 pr-4">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {loading
            ? Array.from({ length: 8 }, (_, i) => (
                <tr key={i} className="border-b border-border/70">
                  {canSelect && (
                    <td className="py-3 pl-4">
                      <Skeleton className="size-4" />
                    </td>
                  )}
                  <td className="px-3 py-3">
                    <div className="flex items-center gap-3">
                      <Skeleton className="size-8 rounded-full" />
                      <div className="space-y-1.5">
                        <Skeleton className="h-3 w-28" />
                        <Skeleton className="h-2.5 w-36" />
                      </div>
                    </div>
                  </td>
                  {COLUMNS.slice(1).map((c) => (
                    <td key={c.key} className="px-3 py-3">
                      <Skeleton className="h-3 w-20" />
                    </td>
                  ))}
                  <td />
                </tr>
              ))
            : leads.map((lead, i) => {
                const status = getStatus(lead.status);
                const isSelected = selected.has(lead.id);
                return (
                  <motion.tr
                    key={lead.id}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: Math.min(i * 0.018, 0.3), duration: 0.2 }}
                    onClick={() => navigate(`/leads/${lead.id}`)}
                    className={cn(
                      'group cursor-pointer border-b border-border/70 transition-colors hover:bg-surface-2/60',
                      isSelected && 'bg-primary-soft/50 hover:bg-primary-soft/70',
                    )}
                  >
                    {canSelect && (
                      <td className="py-2.5 pl-4" onClick={(e) => e.stopPropagation()}>
                        <Checkbox
                          checked={isSelected}
                          onCheckedChange={() => toggle(lead.id)}
                          label={`Select ${lead.fullName}`}
                        />
                      </td>
                    )}
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-3">
                        <Avatar name={lead.fullName} />
                        <div className="min-w-0">
                          <a
                            href={`/leads/${lead.id}`}
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              navigate(`/leads/${lead.id}`);
                            }}
                            className="block truncate font-medium text-fg hover:text-primary"
                          >
                            {lead.fullName}
                          </a>
                          <p className="truncate text-xs text-fg-subtle">{lead.email ?? lead.phone ?? '—'}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      {lead.company ? (
                        <Link
                          to={`/companies/${lead.company.id}`}
                          onClick={(e) => e.stopPropagation()}
                          className="block truncate text-fg hover:text-primary"
                        >
                          {lead.company.name}
                        </Link>
                      ) : (
                        <p className="truncate text-fg">{lead.companyName ?? '—'}</p>
                      )}
                      {lead.title && <p className="truncate text-xs text-fg-subtle">{lead.title}</p>}
                    </td>
                    <td className="px-3 py-2.5">
                      <StatusPill label={status.label} color={status.color} />
                    </td>
                    <td className="px-3 py-2.5">
                      {lead.owner ? (
                        <span className="flex items-center gap-2">
                          <Avatar name={lead.owner.fullName} size="sm" />
                          <span className="truncate text-fg-muted">{lead.owner.fullName}</span>
                        </span>
                      ) : (
                        <span className="text-fg-subtle">Unassigned</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-[13px] tabular text-fg">
                      {lead.value !== null ? (
                        formatCurrency(lead.value, currency)
                      ) : (
                        <span className="text-fg-subtle">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap text-fg-muted">
                      {LEAD_SOURCE_LABELS[lead.source] ?? lead.source}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap text-fg-muted" title={lead.createdAt}>
                      {formatRelative(lead.createdAt)}
                    </td>
                    <td className="pr-4 text-right" onClick={(e) => e.stopPropagation()}>
                      <Menu>
                        <MenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            aria-label={`Actions for ${lead.fullName}`}
                            className="opacity-60 group-hover:opacity-100"
                          >
                            <Ellipsis className="size-4" />
                          </Button>
                        </MenuTrigger>
                        <MenuContent>
                          <MenuItem onSelect={() => onEdit(lead)}>
                            <Pencil /> Edit
                          </MenuItem>
                          {canDelete && (
                            <>
                              <MenuSeparator />
                              <MenuItem danger onSelect={() => onDelete(lead)}>
                                <Trash /> Delete
                              </MenuItem>
                            </>
                          )}
                        </MenuContent>
                      </Menu>
                    </td>
                  </motion.tr>
                );
              })}
        </tbody>
      </table>
    </div>
  );
}

export function Pagination({
  page,
  limit,
  total,
  totalPages,
  pageSizes,
  onPage,
  onLimit,
}: {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  pageSizes: number[];
  onPage: (page: number) => void;
  onLimit: (limit: number) => void;
}) {
  const from = total === 0 ? 0 : (page - 1) * limit + 1;
  const to = Math.min(page * limit, total);
  return (
    <div className="flex flex-col items-center justify-between gap-3 px-4 py-3 text-sm text-fg-muted sm:flex-row">
      <p>
        Showing <span className="font-medium text-fg tabular">{formatNumber(from)}</span>–
        <span className="font-medium text-fg tabular">{formatNumber(to)}</span> of{' '}
        <span className="font-medium text-fg tabular">{formatNumber(total)}</span>
      </p>
      <div className="flex items-center gap-2">
        <label className="flex items-center gap-2 text-xs">
          Rows
          <NativeSelect
            value={limit}
            onChange={(e) => onLimit(Number(e.target.value))}
            className="h-8 w-20 text-xs"
          >
            {pageSizes.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </NativeSelect>
        </label>
        <Button
          variant="secondary"
          size="icon-sm"
          aria-label="Previous page"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
        >
          <ChevronLeft className="size-4" />
        </Button>
        <span className="min-w-16 text-center text-xs tabular">
          {page} / {Math.max(totalPages, 1)}
        </span>
        <Button
          variant="secondary"
          size="icon-sm"
          aria-label="Next page"
          disabled={page >= totalPages}
          onClick={() => onPage(page + 1)}
        >
          <ChevronRight className="size-4" />
        </Button>
      </div>
    </div>
  );
}
