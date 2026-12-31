/**
 * Deals move through the stages of a pipeline while they're open, then end
 * won or lost. Won and lost are statuses, not stages: a closed deal keeps the
 * stage it was in, so reports can tell where deals were lost.
 */
export const DEAL_STATUSES = ['open', 'won', 'lost'] as const;
export type DealStatus = (typeof DEAL_STATUSES)[number];

export const DEAL_STATUS_LABELS: Record<DealStatus, string> = {
  open: 'Open',
  won: 'Won',
  lost: 'Lost',
};

export const DEAL_STATUS_COLORS: Record<DealStatus, string> = {
  open: '#6366f1',
  won: '#10b981',
  lost: '#ef4444',
};

export interface DealStageDef {
  /** Stable id inside its pipeline; renaming a stage keeps it. */
  key: string;
  label: string;
  /** Chance (0–100) that a deal in this stage is won. New deals in the stage get it. */
  probability: number;
  color: string;
  /** An open deal with no activity for this many days is "rotting". Null: never. */
  rotDays: number | null;
}

export const PIPELINE_MAX_STAGES = 20;
/** Pipelines per workspace whatever the plan says (plans set lower limits). */
export const PIPELINE_HARD_LIMIT = 50;

export const DEFAULT_PIPELINE_NAME = 'Sales pipeline';

/** The pipeline every new workspace starts with. */
export const DEFAULT_DEAL_STAGES: DealStageDef[] = [
  { key: 'qualified', label: 'Qualified', probability: 10, color: '#6366f1', rotDays: 14 },
  { key: 'discovery', label: 'Discovery', probability: 25, color: '#0ea5e9', rotDays: 14 },
  { key: 'proposal', label: 'Proposal sent', probability: 50, color: '#14b8a6', rotDays: 10 },
  { key: 'negotiation', label: 'Negotiation', probability: 75, color: '#f59e0b', rotDays: 7 },
  { key: 'commitment', label: 'Verbal commit', probability: 90, color: '#8b5cf6', rotDays: 5 },
];

export const DEAL_REASONS_MAX = 30;
export const DEAL_REASON_MAX_LENGTH = 120;

export const DEFAULT_LOST_REASONS = [
  'Price too high',
  'Chose a competitor',
  'No budget',
  'Bad timing',
  'No decision made',
  'Missing features',
  'Went silent',
];

export const DEFAULT_WON_REASONS = [
  'Best fit for their needs',
  'Price and value',
  'Relationship and trust',
  'Speed of delivery',
  'Referral',
];

/** Fields the deal list can be sorted by. */
export const DEAL_SORT_FIELDS = [
  'createdAt',
  'updatedAt',
  'title',
  'value',
  'probability',
  'expectedCloseDate',
  'closedAt',
  'stageEnteredAt',
  'lastActivityAt',
] as const;
export type DealSortField = (typeof DEAL_SORT_FIELDS)[number];

/** Value weighted by the chance of winning: what an open deal is "worth" in a forecast. */
export function weightedValue(value: number, probability: number): number {
  return Math.round(value * Math.min(Math.max(probability, 0), 100)) / 100;
}

/** Whole days between two instants (floored, never negative). */
export function daysBetween(from: Date | string, to: Date | string = new Date()): number {
  const ms = new Date(to).getTime() - new Date(from).getTime();
  return ms > 0 ? Math.floor(ms / 86_400_000) : 0;
}

/**
 * An open deal is rotting when nothing has happened on it for longer than its
 * stage allows. `lastActivityAt` falls back to when it entered the stage.
 */
export function isRotting(
  deal: { status: DealStatus; lastActivityAt: string | null; stageEnteredAt: string },
  stage: Pick<DealStageDef, 'rotDays'> | undefined,
  now: Date = new Date(),
): boolean {
  if (deal.status !== 'open' || !stage?.rotDays) return false;
  return daysBetween(deal.lastActivityAt ?? deal.stageEnteredAt, now) > stage.rotDays;
}
