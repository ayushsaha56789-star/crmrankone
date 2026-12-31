import { daysBetween, type DealDTO } from '@rankone/shared';
import { Ellipsis, Handshake, Pencil, RotateCcw, Trash, Trophy, XCircle } from 'lucide-react';
import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/components/ui/menu';
import { Skeleton } from '@/components/ui/skeleton';
import { Dash, MoneyCell, OwnerCell, TagsCell, TextCell, TimeCell } from '@/features/list-layout/cells';
import { RecordTable, type CellDef } from '@/features/list-layout/RecordTable';
import { useCurrency } from '@/features/leads/hooks';
import { usePermission } from '@/hooks/usePermission';
import { formatDate } from '@/lib/utils';
import { usePipelineIndex } from './api';
import type { DealOutcome } from './CloseDealDialog';
import { CloseDate, DealStatusPill, RottingBadge, rottingDays, StagePill } from './meta';

const nameSkeleton = (
  <div className="flex items-center gap-3">
    <Skeleton className="size-8 rounded-lg" />
    <div className="space-y-1.5">
      <Skeleton className="h-3 w-36" />
      <Skeleton className="h-2.5 w-24" />
    </div>
  </div>
);

const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();

/** The deal list, in the columns the person picked (see the Columns menu). */
export function DealTable({
  deals,
  loading,
  fetching,
  sortBy,
  onSort,
  selected,
  onSelectedChange,
  onEdit,
  onClose,
  onReopen,
  onDelete,
}: {
  deals: DealDTO[];
  loading: boolean;
  fetching: boolean;
  sortBy: string;
  onSort: (sortBy: string) => void;
  selected: Set<string>;
  onSelectedChange: (next: Set<string>) => void;
  onEdit: (deal: DealDTO) => void;
  onClose: (deal: DealDTO, outcome: DealOutcome) => void;
  onReopen: (deal: DealDTO) => void;
  onDelete: (deal: DealDTO) => void;
}) {
  const navigate = useNavigate();
  const currency = useCurrency();
  const canManage = usePermission('deals:manage');
  const { stage: stageOf } = usePipelineIndex();

  const cells = useMemo<Record<string, CellDef<DealDTO>>>(
    () => ({
      name: {
        className: 'min-w-64',
        render: (deal) => {
          const quiet = rottingDays(deal, stageOf(deal.stage, deal.pipeline.id));
          return (
            <div className="flex items-center gap-3">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
                <Handshake className="size-4" />
              </span>
              <div className="min-w-0">
                <a
                  href={`/deals/${deal.id}`}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    navigate(`/deals/${deal.id}`);
                  }}
                  className="block truncate font-medium text-fg hover:text-primary"
                >
                  {deal.title}
                </a>
                <p className="flex items-center gap-1.5 truncate text-xs text-fg-subtle">
                  {deal.contact?.fullName ?? deal.lead?.fullName ?? deal.company?.name ?? 'No contact'}
                  {quiet !== null && <RottingBadge days={quiet} compact />}
                </p>
              </div>
            </div>
          );
        },
      },
      value: {
        className: 'whitespace-nowrap',
        render: (deal) => <MoneyCell value={deal.value} currency={currency} />,
      },
      weighted: {
        className: 'whitespace-nowrap',
        render: (deal) =>
          deal.status === 'open' ? <MoneyCell value={deal.weightedValue} currency={currency} /> : <Dash />,
      },
      stage: {
        className: 'min-w-36',
        render: (deal) => <StagePill stage={stageOf(deal.stage, deal.pipeline.id)} />,
      },
      status: { render: (deal) => <DealStatusPill status={deal.status} /> },
      probability: {
        className: 'whitespace-nowrap tabular text-fg-muted',
        render: (deal) => (
          <span title={deal.customProbability ? 'Set by hand' : 'From the stage'}>
            {deal.probability}%{deal.customProbability ? '*' : ''}
          </span>
        ),
      },
      closeDate: { render: (deal) => <CloseDate deal={deal} /> },
      owner: { className: 'min-w-36', render: (deal) => <OwnerCell owner={deal.owner} /> },
      company: {
        className: 'min-w-40',
        render: (deal) =>
          deal.company ? (
            <Link
              to={`/companies/${deal.company.id}`}
              onClick={stop}
              className="block max-w-52 truncate text-fg hover:text-primary"
            >
              {deal.company.name}
            </Link>
          ) : (
            <Dash />
          ),
      },
      contact: {
        className: 'min-w-36',
        render: (deal) =>
          deal.contact ? (
            <Link
              to={`/contacts/${deal.contact.id}`}
              onClick={stop}
              className="block max-w-48 truncate text-fg hover:text-primary"
            >
              {deal.contact.fullName}
            </Link>
          ) : (
            <Dash />
          ),
      },
      lead: {
        className: 'min-w-36',
        render: (deal) =>
          deal.lead ? (
            <Link
              to={`/leads/${deal.lead.id}`}
              onClick={stop}
              className="block max-w-48 truncate text-fg hover:text-primary"
            >
              {deal.lead.fullName}
            </Link>
          ) : (
            <Dash />
          ),
      },
      pipeline: { className: 'min-w-32', render: (deal) => <TextCell value={deal.pipeline.name} /> },
      inStage: {
        className: 'whitespace-nowrap text-fg-muted tabular',
        render: (deal) => (deal.status === 'open' ? `${daysBetween(deal.stageEnteredAt)}d` : <Dash />),
      },
      closedAt: {
        className: 'whitespace-nowrap text-fg-muted',
        render: (deal) => (deal.closedAt ? formatDate(deal.closedAt) : <Dash />),
      },
      reason: {
        className: 'min-w-40',
        render: (deal) => <TextCell value={deal.lostReason ?? deal.wonReason} />,
      },
      tags: { render: (deal) => <TagsCell tags={deal.tags} /> },
      activity: {
        render: (deal) => (deal.lastActivityAt ? <TimeCell iso={deal.lastActivityAt} /> : <Dash />),
      },
      created: { render: (deal) => <TimeCell iso={deal.createdAt} /> },
      updated: { render: (deal) => <TimeCell iso={deal.updatedAt} /> },
    }),
    [navigate, currency, stageOf],
  );

  return (
    <RecordTable
      resource="deals"
      records={deals}
      loading={loading}
      fetching={fetching}
      sortBy={sortBy}
      onSort={onSort}
      cells={cells}
      nameSkeleton={nameSkeleton}
      href={(deal) => `/deals/${deal.id}`}
      name={(deal) => deal.title}
      selection={
        canManage
          ? { selected, onChange: onSelectedChange, allLabel: 'Select all deals on this page' }
          : undefined
      }
      actions={(deal) =>
        canManage ? (
          <Menu>
            <MenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={`Actions for ${deal.title}`}
                className="opacity-60 group-hover:opacity-100"
              >
                <Ellipsis className="size-4" />
              </Button>
            </MenuTrigger>
            <MenuContent>
              <MenuItem onSelect={() => onEdit(deal)}>
                <Pencil /> Edit
              </MenuItem>
              {deal.status === 'open' ? (
                <>
                  <MenuItem onSelect={() => onClose(deal, 'won')}>
                    <Trophy /> Mark as won
                  </MenuItem>
                  <MenuItem onSelect={() => onClose(deal, 'lost')}>
                    <XCircle /> Mark as lost
                  </MenuItem>
                </>
              ) : (
                <MenuItem onSelect={() => onReopen(deal)}>
                  <RotateCcw /> Reopen
                </MenuItem>
              )}
              <MenuSeparator />
              <MenuItem danger onSelect={() => onDelete(deal)}>
                <Trash /> Delete
              </MenuItem>
            </MenuContent>
          </Menu>
        ) : null
      }
    />
  );
}
