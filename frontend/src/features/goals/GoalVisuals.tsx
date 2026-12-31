import { GOAL_STATUS_LABELS, type GoalDTO, type GoalMetric, type GoalStatus } from '@rankone/shared';
import { CircleCheckBig, CircleDollarSign, Handshake, Trophy, UserPlus, type LucideIcon } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { useId } from 'react';
import { Area, AreaChart, ResponsiveContainer, YAxis } from 'recharts';
import { Badge } from '@/components/ui/badge';
import { Tooltip } from '@/components/ui/menu';
import { cn } from '@/lib/utils';
import { GOAL_STATUS_STYLE } from './goal-utils';

export const METRIC_ICONS: Record<GoalMetric, LucideIcon> = {
  won_value: CircleDollarSign,
  won_deals: Trophy,
  new_deals: Handshake,
  new_leads: UserPlus,
  completed_tasks: CircleCheckBig,
};

/** Accent per metric, for the icon chip. */
export const METRIC_COLORS: Record<GoalMetric, string> = {
  won_value: '#10b981',
  won_deals: '#f59e0b',
  new_deals: '#6366f1',
  new_leads: '#0ea5e9',
  completed_tasks: '#8b5cf6',
};

export function MetricIcon({ metric, className }: { metric: GoalMetric; className?: string }) {
  const Icon = METRIC_ICONS[metric];
  const color = METRIC_COLORS[metric];
  return (
    <span
      className={cn('flex size-9 shrink-0 items-center justify-center rounded-xl [&_svg]:size-4', className)}
      style={{ backgroundColor: `${color}1a`, color }}
      aria-hidden
    >
      <Icon />
    </span>
  );
}

export function GoalStatusBadge({ status, className }: { status: GoalStatus; className?: string }) {
  const style = GOAL_STATUS_STYLE[status];
  return (
    <Badge tone={style.tone} className={cn('h-6 gap-1.5 rounded-full px-2 text-xs', className)}>
      <span className="size-1.5 rounded-full" style={{ backgroundColor: style.color }} aria-hidden />
      {GOAL_STATUS_LABELS[status]}
    </Badge>
  );
}

/**
 * Progress towards the target, with a marker at where it "should" be by now
 * (the share of the period gone). Past 100% the bar stays full.
 */
export function GoalProgressBar({
  goal,
  expectedLabel,
  delay = 0,
  size = 'md',
}: {
  goal: Pick<GoalDTO, 'progress'>;
  /** Tooltip for the pace marker ("Expected by today: $12K"). */
  expectedLabel?: string;
  delay?: number;
  size?: 'sm' | 'md';
}) {
  const reduced = useReducedMotion();
  const { ratio, elapsed, status } = goal.progress;
  const fill = Math.min(Math.max(ratio, 0), 1);
  const pace = Math.min(Math.max(elapsed, 0), 1);
  const showPace = status !== 'upcoming' && status !== 'achieved' && pace > 0 && pace < 1;
  const color = GOAL_STATUS_STYLE[status].color;
  return (
    <div className="relative">
      <div
        className={cn('overflow-hidden rounded-full bg-surface-2', size === 'sm' ? 'h-1.5' : 'h-2.5')}
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(ratio * 100)}
        aria-label="Progress towards the target"
      >
        <motion.div
          className="relative h-full rounded-full"
          style={{ backgroundColor: color }}
          initial={reduced ? false : { width: 0 }}
          animate={{ width: `${fill * 100}%` }}
          transition={{ delay: 0.1 + delay, type: 'spring', stiffness: 90, damping: 20 }}
        >
          {status === 'achieved' && !reduced && (
            <motion.span
              aria-hidden
              className="absolute inset-0 bg-[linear-gradient(110deg,transparent_30%,rgb(255_255_255/0.45)_50%,transparent_70%)] bg-[length:200%_100%]"
              initial={{ backgroundPositionX: '120%' }}
              animate={{ backgroundPositionX: '-120%' }}
              transition={{ delay: 0.8 + delay, duration: 1.4, ease: 'easeInOut' }}
            />
          )}
        </motion.div>
      </div>
      {showPace && (
        <Tooltip content={expectedLabel ?? 'Expected by today'} disabled={!expectedLabel}>
          <span
            className={cn(
              'absolute top-1/2 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-fg/70 ring-2 ring-surface',
              size === 'sm' ? 'h-3' : 'h-4',
            )}
            style={{ left: `${pace * 100}%` }}
            aria-label={expectedLabel}
          />
        </Tooltip>
      )}
    </div>
  );
}

/** Circular percentage, animated from empty. */
export function GoalRing({
  ratio,
  status,
  size = 56,
  stroke = 6,
  delay = 0,
}: {
  ratio: number;
  status: GoalStatus;
  size?: number;
  stroke?: number;
  delay?: number;
}) {
  const reduced = useReducedMotion();
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  const fill = Math.min(Math.max(ratio, 0), 1);
  const color = GOAL_STATUS_STYLE[status].color;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--surface-2)"
          strokeWidth={stroke}
        />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          initial={reduced ? false : { strokeDashoffset: circumference }}
          animate={{ strokeDashoffset: circumference * (1 - fill) }}
          transition={{ delay: 0.15 + delay, type: 'spring', stiffness: 60, damping: 18 }}
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center font-mono text-[13px] font-semibold tabular">
        {Math.round(ratio * 100)}%
      </span>
    </div>
  );
}

/** The running total so far, as a small area chart. */
export function GoalSparkline({ goal, height = 44 }: { goal: Pick<GoalDTO, 'progress'>; height?: number }) {
  const id = useId().replace(/:/g, '');
  const series = goal.progress.series;
  if (series.length < 2) return <div style={{ height }} aria-hidden />;
  const color = GOAL_STATUS_STYLE[goal.progress.status].color;
  return (
    <div style={{ height }} aria-hidden>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={series} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id={`goal-spark-${id}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.3} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <YAxis hide domain={[0, 'dataMax']} />
          <Area
            type="monotone"
            dataKey="value"
            stroke={color}
            strokeWidth={1.8}
            fill={`url(#goal-spark-${id})`}
            isAnimationActive
            animationDuration={900}
            dot={false}
            activeDot={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
