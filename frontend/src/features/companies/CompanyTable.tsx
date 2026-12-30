import { COMPANY_SIZE_LABELS, type CompanyDTO } from '@rankone/shared';
import { ContactRound, Ellipsis, Pencil, Trash, Users } from 'lucide-react';
import { useMemo } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/components/ui/menu';
import { Skeleton } from '@/components/ui/skeleton';
import { useCurrency } from '@/features/leads/hooks';
import {
  Dash,
  LocationCell,
  MoneyCell,
  OwnerCell,
  PhoneCell,
  TagsCell,
  TextCell,
  TimeCell,
  WebsiteCell,
} from '@/features/list-layout/cells';
import { RecordTable, type CellDef } from '@/features/list-layout/RecordTable';
import { usePermission } from '@/hooks/usePermission';
import { cn, formatNumber } from '@/lib/utils';
import { CompanyLogo } from './CompanyLogo';

const shortSize = (size: CompanyDTO['size']) =>
  size ? COMPANY_SIZE_LABELS[size].replace(' employees', '') : null;

const nameSkeleton = (
  <div className="flex items-center gap-3">
    <Skeleton className="size-9 rounded-xl" />
    <div className="space-y-1.5">
      <Skeleton className="h-3 w-32" />
      <Skeleton className="h-2.5 w-20" />
    </div>
  </div>
);

/** The company list, in the columns the person picked (see the Columns menu). */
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
  const currency = useCurrency();
  const canManage = usePermission('companies:manage');

  const cells = useMemo<Record<string, CellDef<CompanyDTO>>>(
    () => ({
      name: {
        className: 'min-w-60',
        render: (company) => (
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
                {company.domain ?? ([company.city, company.country].filter(Boolean).join(', ') || '—')}
              </p>
            </div>
          </div>
        ),
      },
      industry: { className: 'min-w-36', render: (company) => <TextCell value={company.industry} /> },
      size: {
        className: 'whitespace-nowrap text-fg-muted',
        render: (company) => shortSize(company.size) ?? <Dash />,
      },
      people: {
        className: 'whitespace-nowrap',
        render: (company) => (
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
        ),
      },
      owner: { className: 'min-w-36', render: (company) => <OwnerCell owner={company.owner} /> },
      revenue: {
        className: 'whitespace-nowrap',
        render: (company) => <MoneyCell value={company.annualRevenue} currency={currency} compact />,
      },
      activity: { render: (company) => <TimeCell iso={company.lastActivityAt ?? company.updatedAt} /> },
      domain: {
        render: (company) => (company.domain ? <WebsiteCell url={`https://${company.domain}`} /> : <Dash />),
      },
      phone: { render: (company) => <PhoneCell phone={company.phone} /> },
      location: {
        className: 'min-w-32',
        render: (company) => <LocationCell city={company.city} country={company.country} />,
      },
      tags: { render: (company) => <TagsCell tags={company.tags} /> },
      created: { render: (company) => <TimeCell iso={company.createdAt} /> },
      updated: { render: (company) => <TimeCell iso={company.updatedAt} /> },
    }),
    [currency],
  );

  return (
    <RecordTable
      resource="companies"
      records={companies}
      loading={loading}
      fetching={fetching}
      sortBy={sortBy}
      onSort={onSort}
      cells={cells}
      nameSkeleton={nameSkeleton}
      href={(company) => `/companies/${company.id}`}
      name={(company) => company.name}
      actions={(company) =>
        canManage && (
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
        )
      }
    />
  );
}
