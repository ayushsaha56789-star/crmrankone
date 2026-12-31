import {
  DEAL_STATUS_COLORS,
  DEAL_STATUS_LABELS,
  DEFAULT_LOST_REASONS,
  DEFAULT_WON_REASONS,
  daysBetween,
  isRotting,
  type DealDTO,
  type DealSettings,
  type DealStageDef,
  type DealStatus,
} from '@rankone/shared';
import { CalendarClock, Hourglass, Trophy, XCircle } from 'lucide-react';
import { Tooltip } from '@/components/ui/menu';
import { useAuth } from '@/lib/auth-store';
import { cn, formatDate } from '@/lib/utils';

const DEFAULT_SETTINGS: DealSettings = {
  lostReasons: [...DEFAULT_LOST_REASONS],
  wonReasons: [...DEFAULT_WON_REASONS],
  requireLostReason: true,
};

/** The workspace's won/lost reasons and whether losing needs one. */
export function useDealSettings(): DealSettings {
  return useAuth((s) => s.me?.organization.dealSettings) ?? DEFAULT_SETTINGS;
}

/** Today as YYYY-MM-DD in the browser's time zone (close dates are calendar days). */
export function todayKey(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function isOverdue(deal: Pick<DealDTO, 'status' | 'expectedCloseDate'>, today = todayKey()): boolean {
  return deal.status === 'open' && deal.expectedCloseDate !== null && deal.expectedCloseDate < today;
}

/** Days a deal has sat without activity, when that's past its stage's limit. */
export function rottingDays(deal: DealDTO, stage: DealStageDef | undefined, now = new Date()): number | null {
  if (!stage || !isRotting(deal, stage, now)) return null;
  return daysBetween(deal.lastActivityAt ?? deal.stageEnteredAt, now);
}

export function StagePill({ stage, className }: { stage: DealStageDef; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex h-6 max-w-full items-center gap-1.5 rounded-full px-2.5 text-xs font-medium whitespace-nowrap',
        className,
      )}
      style={{ backgroundColor: `${stage.color}1f` }}
    >
      <span className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: stage.color }} aria-hidden />
      <span className="truncate text-fg">{stage.label}</span>
    </span>
  );
}

const STATUS_ICONS = { won: Trophy, lost: XCircle } as const;

export function DealStatusPill({ status, className }: { status: DealStatus; className?: string }) {
  const color = DEAL_STATUS_COLORS[status];
  const Icon = status === 'open' ? null : STATUS_ICONS[status];
  return (
    <span
      className={cn(
        'inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium whitespace-nowrap',
        className,
      )}
      style={{ backgroundColor: `${color}1f`, color }}
    >
      {Icon ? (
        <Icon className="size-3" aria-hidden />
      ) : (
        <span className="size-1.5 rounded-full" style={{ backgroundColor: color }} aria-hidden />
      )}
      <span className="text-fg">{DEAL_STATUS_LABELS[status]}</span>
    </span>
  );
}

/** Expected close date, red once an open deal is past it. */
export function CloseDate({
  deal,
  className,
}: {
  deal: Pick<DealDTO, 'status' | 'expectedCloseDate'>;
  className?: string;
}) {
  if (!deal.expectedCloseDate) return <span className={cn('text-fg-subtle', className)}>No date</span>;
  const overdue = isOverdue(deal);
  return (
    <span
      className={cn(
        // relative: keeps the screen-reader text inside scroll containers (the board).
        'relative inline-flex items-center gap-1 whitespace-nowrap',
        overdue ? 'font-medium text-danger' : 'text-fg-muted',
        className,
      )}
      title={overdue ? 'Past its expected close date' : undefined}
    >
      {overdue && <CalendarClock className="size-3.5" aria-hidden />}
      {formatDate(deal.expectedCloseDate)}
      {overdue && <span className="sr-only">(overdue)</span>}
    </span>
  );
}

/** A small "gone quiet" marker for deals past their stage's rot limit. */
export function RottingBadge({ days, compact }: { days: number; compact?: boolean }) {
  const label = `No activity for ${days} days`;
  return (
    <Tooltip content={label}>
      <span
        className="inline-flex h-5 items-center gap-1 rounded-md bg-warning-soft px-1.5 text-[11px] font-medium text-warning"
        aria-label={label}
      >
        <Hourglass className="size-3" aria-hidden />
        {compact ? `${days}d` : `${days}d quiet`}
      </span>
    </Tooltip>
  );
}
