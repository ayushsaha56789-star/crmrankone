import { LEAD_SOURCE_LABELS, type LeadDTO } from '@rankone/shared';
import { ChevronLeft, ChevronRight, Ellipsis, Pencil, Trash } from 'lucide-react';
import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router';
import { Avatar } from '@/components/ui/avatar';
import { StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/input';
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/components/ui/menu';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Dash,
  EmailCell,
  LocationCell,
  MoneyCell,
  OwnerCell,
  PhoneCell,
  ScoreCell,
  TagsCell,
  TextCell,
  TimeCell,
  WebsiteCell,
} from '@/features/list-layout/cells';
import { RecordTable, type CellDef } from '@/features/list-layout/RecordTable';
import { usePermission } from '@/hooks/usePermission';
import { formatNumber } from '@/lib/utils';
import { useCurrency, useLeadStatuses } from './hooks';

const nameSkeleton = (
  <div className="flex items-center gap-3">
    <Skeleton className="size-8 rounded-full" />
    <div className="space-y-1.5">
      <Skeleton className="h-3 w-28" />
      <Skeleton className="h-2.5 w-36" />
    </div>
  </div>
);

/** The lead list, in the columns the person picked (see the Columns menu). */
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

  const cells = useMemo<Record<string, CellDef<LeadDTO>>>(
    () => ({
      name: {
        className: 'min-w-56',
        render: (lead) => (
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
        ),
      },
      company: {
        className: 'min-w-44',
        render: (lead) => (
          <>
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
          </>
        ),
      },
      status: {
        render: (lead) => {
          const status = getStatus(lead.status);
          return <StatusPill label={status.label} color={status.color} />;
        },
      },
      owner: { className: 'min-w-36', render: (lead) => <OwnerCell owner={lead.owner} /> },
      value: {
        className: 'whitespace-nowrap',
        render: (lead) => <MoneyCell value={lead.value} currency={currency} />,
      },
      source: {
        className: 'whitespace-nowrap text-fg-muted',
        render: (lead) => LEAD_SOURCE_LABELS[lead.source] ?? lead.source,
      },
      created: { render: (lead) => <TimeCell iso={lead.createdAt} /> },
      email: { render: (lead) => <EmailCell email={lead.email} /> },
      phone: { render: (lead) => <PhoneCell phone={lead.phone} /> },
      title: { className: 'min-w-36', render: (lead) => <TextCell value={lead.title} /> },
      tags: { render: (lead) => <TagsCell tags={lead.tags} /> },
      score: { render: (lead) => <ScoreCell score={lead.score} /> },
      location: {
        className: 'min-w-32',
        render: (lead) => <LocationCell city={lead.city} country={lead.country} />,
      },
      website: { render: (lead) => <WebsiteCell url={lead.website} /> },
      activity: {
        render: (lead) => (lead.lastActivityAt ? <TimeCell iso={lead.lastActivityAt} /> : <Dash />),
      },
      updated: { render: (lead) => <TimeCell iso={lead.updatedAt} /> },
    }),
    [navigate, getStatus, currency],
  );

  return (
    <RecordTable
      resource="leads"
      records={leads}
      loading={loading}
      fetching={fetching}
      sortBy={sortBy}
      onSort={onSort}
      cells={cells}
      nameSkeleton={nameSkeleton}
      href={(lead) => `/leads/${lead.id}`}
      name={(lead) => lead.fullName}
      selection={
        canSelect
          ? { selected, onChange: onSelectedChange, allLabel: 'Select all leads on this page' }
          : undefined
      }
      actions={(lead) => (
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
      )}
    />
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
