import { COMPANY_SIZE_LABELS, type CompanyDTO } from '@rankone/shared';
import { ArrowDown, ArrowUp, ArrowUpDown, ContactRound, Ellipsis, Pencil, Trash, Users } from 'lucide-react';
import { motion } from 'motion/react';
import { Link, useNavigate } from 'react-router';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/components/ui/menu';
import { Skeleton } from '@/components/ui/skeleton';
import { useCurrency } from '@/features/leads/hooks';
import { usePermission } from '@/hooks/usePermission';
import { cn, formatCurrency, formatNumber, formatRelative } from '@/lib/utils';
import { CompanyLogo } from './CompanyLogo';

interface Column {
  key: string;
  label: string;
  sort?: string;
  className?: string;
}

const COLUMNS: Column[] = [
  { key: 'name', label: 'Company', sort: 'name', className: 'min-w-60' },
  { key: 'industry', label: 'Industry', sort: 'industry', className: 'min-w-36' },
  { key: 'size', label: 'Size' },
  { key: 'people', label: 'People', className: 'text-right' },
  { key: 'owner', label: 'Owner', className: 'min-w-36' },
  { key: 'revenue', label: 'Revenue', sort: 'annualRevenue', className: 'text-right' },
  { key: 'activity', label: 'Last activity', sort: 'lastActivityAt' },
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
  const firstDir = column.sort === 'name' || column.sort === 'industry' ? 'asc' : 'desc';
  const nextDir = active ? (dir === 'asc' ? 'desc' : 'asc') : firstDir;
  return (
    <button
      type="button"
      onClick={() => onSort(`${column.sort}:${nextDir}`)}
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

const shortSize = (size: CompanyDTO['size']) =>
  size ? COMPANY_SIZE_LABELS[size].replace(' employees', '') : null;

export function CompanyTable({
  companies,
  loading,
  fetching,
  sortBy,
  onSort,
  onEdit,
  onDelete,
}: {
  companies: CompanyDTO[];
  loading: boolean;
  fetching: boolean;
  sortBy: string;
  onSort: (sortBy: string) => void;
  onEdit: (company: CompanyDTO) => void;
  onDelete: (company: CompanyDTO) => void;
}) {
  const navigate = useNavigate();
  const currency = useCurrency();
  const canManage = usePermission('companies:manage');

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
            {COLUMNS.map((c, i) => (
              <th
                key={c.key}
                scope="col"
                className={cn('px-3 py-2.5 font-medium whitespace-nowrap', i === 0 && 'pl-4', c.className)}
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
                  <td className="py-3 pr-3 pl-4">
                    <div className="flex items-center gap-3">
                      <Skeleton className="size-9 rounded-xl" />
                      <div className="space-y-1.5">
                        <Skeleton className="h-3 w-32" />
                        <Skeleton className="h-2.5 w-20" />
                      </div>
                    </div>
                  </td>
                  {COLUMNS.slice(1).map((c) => (
                    <td key={c.key} className="px-3 py-3">
                      <Skeleton className="h-3 w-16" />
                    </td>
                  ))}
                  <td />
                </tr>
              ))
            : companies.map((company, i) => (
                <motion.tr
                  key={company.id}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: Math.min(i * 0.018, 0.3), duration: 0.2 }}
                  onClick={() => navigate(`/companies/${company.id}`)}
                  className="group cursor-pointer border-b border-border/70 transition-colors hover:bg-surface-2/60"
                >
                  <td className="py-2.5 pr-3 pl-4">
                    <div className="flex items-center gap-3">
                      <CompanyLogo name={company.name} />
                      <div className="min-w-0">
                        <Link
                          to={`/companies/${company.id}`}
                          onClick={(e) => e.stopPropagation()}
                          className="block truncate font-medium text-fg hover:text-primary"
                        >
                          {company.name}
                        </Link>
                        <p className="truncate text-xs text-fg-subtle">
                          {company.domain ??
                            ([company.city, company.country].filter(Boolean).join(', ') || '—')}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-fg-muted">
                    {company.industry ?? <span className="text-fg-subtle">—</span>}
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap text-fg-muted">
                    {shortSize(company.size) ?? <span className="text-fg-subtle">—</span>}
                  </td>
                  <td className="px-3 py-2.5 text-right whitespace-nowrap">
                    <span className="inline-flex items-center gap-1">
                      <span
                        title={`${formatNumber(company.contactCount)} contacts`}
                        className={cn(
                          'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs tabular',
                          company.contactCount > 0 ? 'bg-primary-soft text-primary' : 'text-fg-subtle',
                        )}
                      >
                        <ContactRound className="size-3" />
                        {formatNumber(company.contactCount)}
                      </span>
                      <span
                        title={`${formatNumber(company.leadCount)} leads`}
                        className={cn(
                          'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs tabular',
                          company.leadCount > 0 ? 'bg-surface-2 text-fg-muted' : 'text-fg-subtle',
                        )}
                      >
                        <Users className="size-3" />
                        {formatNumber(company.leadCount)}
                      </span>
                    </span>
                  </td>
                  <td className="px-3 py-2.5">
                    {company.owner ? (
                      <span className="flex items-center gap-2">
                        <Avatar name={company.owner.fullName} size="sm" />
                        <span className="truncate text-fg-muted">{company.owner.fullName}</span>
                      </span>
                    ) : (
                      <span className="text-fg-subtle">Unassigned</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-[13px] tabular text-fg">
                    {company.annualRevenue !== null ? (
                      formatCurrency(company.annualRevenue, currency, true)
                    ) : (
                      <span className="text-fg-subtle">—</span>
                    )}
                  </td>
                  <td
                    className="px-3 py-2.5 whitespace-nowrap text-fg-muted"
                    title={company.lastActivityAt ?? company.updatedAt}
                  >
                    {formatRelative(company.lastActivityAt ?? company.updatedAt)}
                  </td>
                  <td className="pr-4 text-right" onClick={(e) => e.stopPropagation()}>
                    {canManage && (
                      <Menu>
                        <MenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            aria-label={`Actions for ${company.name}`}
                            className="opacity-60 group-hover:opacity-100"
                          >
                            <Ellipsis className="size-4" />
                          </Button>
                        </MenuTrigger>
                        <MenuContent>
                          <MenuItem onSelect={() => onEdit(company)}>
                            <Pencil /> Edit
                          </MenuItem>
                          <MenuSeparator />
                          <MenuItem danger onSelect={() => onDelete(company)}>
                            <Trash /> Delete
                          </MenuItem>
                        </MenuContent>
                      </Menu>
                    )}
                  </td>
                </motion.tr>
              ))}
        </tbody>
      </table>
    </div>
  );
}
