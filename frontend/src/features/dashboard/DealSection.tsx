import type { DealDashboard } from '@rankone/shared';
import {
  AlarmClock,
  ArrowRight,
  Handshake,
  Hourglass,
  Percent,
  Plus,
  Scale,
  TrendingDown,
  TrendingUp,
  Trophy,
} from 'lucide-react';
import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { fadeUp, staggerContainer } from '@/components/motion/variants';
import { Avatar } from '@/components/ui/avatar';
import { Button, buttonClasses } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { CompanyLogo } from '@/features/companies/CompanyLogo';
import { useDealDashboard, usePipelineIndex } from '@/features/deals/api';
import { useDealDrawer } from '@/features/deals/deal-drawer-store';
import { GoalsCard } from '@/features/goals/GoalsCard';
import { useCurrency } from '@/features/leads/hooks';
import { useClock } from '@/hooks/useClock';
import { usePermission } from '@/hooks/usePermission';
import { cn, formatCurrency, formatNumber, formatPercent } from '@/lib/utils';
import { axisTick, closeDateLabel, daysUntil, localDayKey, monthLabel, tooltipProps } from './chart-style';
import { Kpi } from './Kpi';

type Totals = DealDashboard['totals'];

/** Nothing to chart yet: no open deals and nothing ever closed. */
export function isDealDashboardEmpty(d: DealDashboard): boolean {
  return (
    d.totals.openCount === 0 &&
    d.totals.winRate === null &&
    d.wonTrend.every((m) => m.count === 0) &&
    d.lostReasons.length === 0
  );
}

export function SectionHeading({ title, actions }: { title: string; actions?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h2 className="text-[13px] font-semibold tracking-wide text-fg-subtle uppercase">{title}</h2>
      {actions && <div className="flex items-center gap-1.5">{actions}</div>}
    </div>
  );
}

function MonthDelta({ current, previous }: { current: number; previous: number }) {
  if (current === 0 && previous === 0) return <span>Nothing won last month either</span>;
  if (previous === 0) return <span className="text-success">First wins since last month</span>;
  const change = (current - previous) / previous;
  const up = change >= 0;
  return (
    <span className={cn('inline-flex items-center gap-1', up ? 'text-success' : 'text-danger')}>
      {up ? <TrendingUp className="size-3.5" /> : <TrendingDown className="size-3.5" />}
      {formatPercent(Math.abs(change), 0)} <span className="text-fg-subtle">vs last month</span>
    </span>
  );
}

function Kpis({ totals, currency }: { totals: Totals; currency: string }) {
  const money = (n: number) => formatCurrency(n, currency, n >= 100_000);
  const share = totals.openValue > 0 ? totals.weightedValue / totals.openValue : null;
  return (
    <motion.div
      variants={staggerContainer}
      initial="hidden"
      animate="show"
      className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
    >
      <Kpi
        label="Deal pipeline"
        icon={<Handshake />}
        value={totals.openValue}
        format={money}
        accent="#6366f1"
        footer={
          <span>
            {formatNumber(totals.openCount)} open {totals.openCount === 1 ? 'deal' : 'deals'}
          </span>
        }
      />
      <Kpi
        label="Weighted forecast"
        icon={<Scale />}
        value={totals.weightedValue}
        format={money}
        accent="#8b5cf6"
        footer={
          <span>
            {share === null ? 'By stage probability' : `${formatPercent(share, 0)} of the pipeline`}
          </span>
        }
      />
      <Kpi
        label="Won this month"
        icon={<Trophy />}
        value={totals.wonThisMonth}
        format={money}
        accent="#10b981"
        footer={<MonthDelta current={totals.wonThisMonth} previous={totals.wonLastMonth} />}
      />
      <Kpi
        label="Win rate"
        icon={<Percent />}
        value={totals.winRate === null ? null : totals.winRate * 100}
        format={(n) => `${n.toFixed(1)}%`}
        accent="#f59e0b"
        footer={
          <span>{totals.winRate === null ? 'No deals closed yet' : 'Won of closed, last 90 days'}</span>
        }
      />
    </motion.div>
  );
}

function MiniStat({
  label,
  value,
  hint,
  icon,
  tone,
  to,
}: {
  label: string;
  value: string;
  hint: string;
  icon: ReactNode;
  tone?: 'warning' | 'danger';
  to?: string;
}) {
  const body = (
    <>
      <span
        className={cn(
          'flex size-8 shrink-0 items-center justify-center rounded-lg [&_svg]:size-4',
          tone === 'danger'
            ? 'bg-danger-soft text-danger'
            : tone === 'warning'
              ? 'bg-warning-soft text-warning'
              : 'bg-surface-2 text-fg-muted',
        )}
      >
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block text-xs text-fg-subtle">{label}</span>
        <span className="block font-mono text-base font-semibold tabular">{value}</span>
        <span className="block truncate text-[11px] text-fg-subtle">{hint}</span>
      </span>
    </>
  );
  const classes = 'flex min-w-0 items-center gap-3 bg-surface px-4 py-3.5';
  return to ? (
    <Link to={to} className={cn(classes, 'transition-colors hover:bg-surface-2')}>
      {body}
    </Link>
  ) : (
    <div className={classes}>{body}</div>
  );
}

function Health({ totals, currency }: { totals: Totals; currency: string }) {
  const now = useClock();
  const yesterday = localDayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}>
      {/* gap-px over the border colour draws the dividers at any column count. */}
      <Card className="grid grid-cols-1 gap-px overflow-hidden bg-border min-[480px]:grid-cols-2 lg:grid-cols-4">
        <MiniStat
          label="Average deal size"
          value={totals.avgWonValue === null ? '—' : formatCurrency(totals.avgWonValue, currency, true)}
          hint="Won in the last 90 days"
          icon={<Trophy />}
        />
        <MiniStat
          label="Average sales cycle"
          value={totals.avgCycleDays === null ? '—' : `${Math.round(totals.avgCycleDays)} days`}
          hint="From created to won"
          icon={<Hourglass />}
        />
        <MiniStat
          label="Going stale"
          value={formatNumber(totals.rotting)}
          hint={totals.rotting ? 'No activity for longer than their stage allows' : 'Every deal is moving'}
          icon={<AlarmClock />}
          tone={totals.rotting ? 'warning' : undefined}
          to="/deals?view=board"
        />
        <MiniStat
          label="Past close date"
          value={formatNumber(totals.overdue)}
          hint={totals.overdue ? 'Open deals that should have closed' : 'Nothing overdue'}
          icon={<AlarmClock />}
          tone={totals.overdue ? 'danger' : undefined}
          to={`/deals?status=open&closeTo=${yesterday}&sortBy=expectedCloseDate:asc`}
        />
      </Card>
    </motion.div>
  );
}

function PipelineFunnel({ pipeline, currency }: { pipeline: DealDashboard['pipeline']; currency: string }) {
  const stages = pipeline?.stages ?? [];
  const max = Math.max(...stages.map((s) => s.value), 1);
  const total = stages.reduce((sum, s) => sum + s.count, 0);
  return (
    <Card className="lg:col-span-2">
      <CardHeader>
        <div>
          <CardTitle>{pipeline ? pipeline.name : 'Pipeline'}</CardTitle>
          <CardDescription>Open deals by stage, sized by value</CardDescription>
        </div>
        <Link to="/deals?view=board" className={buttonClasses('ghost', 'xs')}>
          Board <ArrowRight className="size-3" />
        </Link>
      </CardHeader>
      <CardContent className="pt-4">
        {!pipeline || total === 0 ? (
          <p className="py-10 text-center text-sm text-fg-subtle">No open deals in this pipeline.</p>
        ) : (
          <ul className="space-y-2">
            {stages.map((s, i) => {
              const width = Math.max((s.value / max) * 100, s.count ? 6 : 2);
              return (
                <li key={s.key}>
                  <Link
                    to={`/deals?pipelineId=${pipeline.id}&stage=${encodeURIComponent(s.key)}&status=open`}
                    className="group grid grid-cols-[minmax(0,7.5rem)_1fr] items-center gap-3 rounded-lg px-1 py-1 transition-colors hover:bg-surface-2/60 sm:grid-cols-[minmax(0,9rem)_1fr_7rem]"
                  >
                    <span className="min-w-0">
                      <span className="flex items-center gap-1.5 truncate text-[13px] font-medium group-hover:text-primary">
                        <span
                          className="size-2 shrink-0 rounded-full"
                          style={{ backgroundColor: s.color }}
                          aria-hidden
                        />
                        <span className="truncate">{s.label}</span>
                      </span>
                      <span className="block text-[11px] text-fg-subtle">
                        {s.count} {s.count === 1 ? 'deal' : 'deals'} · {s.probability}%
                      </span>
                    </span>
                    <span className="flex h-7 items-center justify-center">
                      <motion.span
                        className="relative flex h-full items-center justify-center overflow-hidden rounded-md"
                        style={{ backgroundColor: `${s.color}26` }}
                        initial={{ width: 0 }}
                        animate={{ width: `${width}%` }}
                        transition={{ delay: 0.1 + i * 0.06, type: 'spring', stiffness: 110, damping: 20 }}
                      >
                        <motion.span
                          aria-hidden
                          className="absolute inset-y-0 left-0 rounded-md"
                          style={{ backgroundColor: s.color }}
                          initial={{ width: 0 }}
                          animate={{ width: `${s.value ? (s.weightedValue / s.value) * 100 : 0}%` }}
                          transition={{ delay: 0.35 + i * 0.06, duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
                        />
                        <span className="relative truncate px-2 font-mono text-[11px] font-semibold text-fg tabular sm:hidden">
                          {formatCurrency(s.value, currency, true)}
                        </span>
                      </motion.span>
                    </span>
                    <span className="hidden text-right sm:block">
                      <span className="block font-mono text-[13px] font-medium tabular">
                        {formatCurrency(s.value, currency, true)}
                      </span>
                      <span className="block text-[11px] text-fg-subtle">
                        {formatCurrency(s.weightedValue, currency, true)} weighted
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
        {pipeline && total > 0 && (
          <p className="mt-3 flex items-center gap-3 px-1 text-[11px] text-fg-subtle">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-3 rounded-sm bg-fg-muted" aria-hidden /> Weighted
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-3 rounded-sm bg-fg-muted/25" aria-hidden /> Total value
            </span>
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function ForecastChart({ data, currency }: { data: DealDashboard['forecast']; currency: string }) {
  const rows = data.map((d) => ({ ...d, label: monthLabel(d.month) }));
  const empty = rows.every((r) => r.count === 0);
  return (
    <Card className="lg:col-span-2">
      <CardHeader>
        <div>
          <CardTitle>Forecast</CardTitle>
          <CardDescription>Open deals by expected close month</CardDescription>
        </div>
        <div className="flex items-center gap-3 text-[11px] text-fg-subtle">
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-sm bg-primary" aria-hidden /> Weighted
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-sm bg-primary/25" aria-hidden /> Total
          </span>
        </div>
      </CardHeader>
      <CardContent className="h-64 pt-4 pr-3 pl-0">
        {empty ? (
          <p className="flex h-full items-center justify-center text-sm text-fg-subtle">
            No open deals with a close date in the next six months.
          </p>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={3}>
              <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" />
              <XAxis dataKey="label" tickLine={false} axisLine={false} tick={axisTick} />
              <YAxis
                tickLine={false}
                axisLine={false}
                width={60}
                tick={axisTick}
                tickFormatter={(v: number) => formatCurrency(v, currency, true)}
              />
              <Tooltip
                cursor={{ fill: 'var(--surface-2)' }}
                {...tooltipProps}
                formatter={(value, name) => [
                  formatCurrency(Number(value), currency),
                  name === 'weightedValue' ? 'Weighted' : 'Total value',
                ]}
              />
              <Bar
                dataKey="value"
                fill="var(--primary)"
                fillOpacity={0.25}
                radius={[6, 6, 0, 0]}
                maxBarSize={28}
                animationDuration={800}
              />
              <Bar
                dataKey="weightedValue"
                fill="var(--primary)"
                radius={[6, 6, 0, 0]}
                maxBarSize={28}
                animationDuration={900}
              />
            </BarChart>
          </ResponsiveContainer>
        )}
      </CardContent>
    </Card>
  );
}

function ClosingSoon({ deals, currency }: { deals: DealDashboard['closingSoon']; currency: string }) {
  const { stage } = usePipelineIndex();
  const today = useClock();
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Closing soon</CardTitle>
          <CardDescription>Next two weeks, and anything overdue</CardDescription>
        </div>
        <Link to="/deals?status=open&sortBy=expectedCloseDate:asc" className={buttonClasses('ghost', 'xs')}>
          View all <ArrowRight className="size-3" />
        </Link>
      </CardHeader>
      <CardContent className="pt-3">
        {deals.length === 0 ? (
          <p className="py-8 text-center text-sm text-fg-subtle">
            Nothing due to close in the next two weeks.
          </p>
        ) : (
          <ul className="-mx-2 space-y-0.5">
            {deals.map((deal, i) => {
              const overdue = deal.expectedCloseDate !== null && daysUntil(deal.expectedCloseDate, today) < 0;
              const s = stage(deal.stage, deal.pipeline.id);
              return (
                <motion.li
                  key={deal.id}
                  initial={{ opacity: 0, x: -6 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: 0.05 + i * 0.04 }}
                >
                  <Link
                    to={`/deals/${deal.id}`}
                    className={cn(
                      'flex items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-surface-2',
                      overdue && 'bg-danger-soft/50 hover:bg-danger-soft',
                    )}
                  >
                    {deal.company ? (
                      <CompanyLogo name={deal.company.name} size="sm" />
                    ) : (
                      <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-fg-muted">
                        <Handshake className="size-3.5" />
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{deal.title}</p>
                      <p
                        className={cn(
                          'flex min-w-0 items-center gap-1.5 text-xs',
                          overdue ? 'font-medium text-danger' : 'text-fg-subtle',
                        )}
                      >
                        {deal.expectedCloseDate && closeDateLabel(deal.expectedCloseDate, today)}
                        <span className="hidden truncate text-fg-subtle sm:inline">· {s.label}</span>
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-mono text-sm tabular">
                        {formatCurrency(deal.value, currency, true)}
                      </p>
                      <p className="text-[11px] text-fg-subtle">{deal.probability}%</p>
                    </div>
                  </Link>
                </motion.li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function WonTrend({ data, currency }: { data: DealDashboard['wonTrend']; currency: string }) {
  const rows = data.map((d) => ({ ...d, label: monthLabel(d.month) }));
  const total = data.reduce((sum, d) => sum + d.value, 0);
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Revenue won</CardTitle>
          <CardDescription>Last six months · {formatCurrency(total, currency, true)}</CardDescription>
        </div>
      </CardHeader>
      <CardContent className="h-56 pt-4 pr-3 pl-0">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" />
            <XAxis dataKey="label" tickLine={false} axisLine={false} tick={axisTick} />
            <YAxis
              tickLine={false}
              axisLine={false}
              width={60}
              tick={axisTick}
              tickFormatter={(v: number) => formatCurrency(v, currency, true)}
            />
            <Tooltip
              cursor={{ fill: 'var(--surface-2)' }}
              {...tooltipProps}
              formatter={(value, _name, item) => [
                `${formatCurrency(Number(value), currency)} · ${(item.payload as { count: number }).count} won`,
                'Revenue',
              ]}
            />
            <Bar dataKey="value" radius={[6, 6, 0, 0]} maxBarSize={32} animationDuration={900}>
              {rows.map((r, i) => (
                <Cell key={r.month} fill="var(--success)" fillOpacity={i === rows.length - 1 ? 1 : 0.45} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </CardContent>
    </Card>
  );
}

function LostReasons({ data, currency }: { data: DealDashboard['lostReasons']; currency: string }) {
  const max = Math.max(...data.map((d) => d.count), 1);
  const total = data.reduce((sum, d) => sum + d.count, 0);
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Why deals are lost</CardTitle>
          <CardDescription>Last 90 days</CardDescription>
        </div>
        <Link to="/deals?status=lost&sortBy=closedAt:desc" className={buttonClasses('ghost', 'xs')}>
          Lost deals <ArrowRight className="size-3" />
        </Link>
      </CardHeader>
      <CardContent className="space-y-3 pt-4">
        {data.length === 0 ? (
          <p className="py-8 text-center text-sm text-fg-subtle">No deals lost in the last 90 days.</p>
        ) : (
          data.map((d, i) => (
            <div key={d.reason}>
              <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                <span className="truncate text-fg">{d.reason}</span>
                <span className="shrink-0 font-mono text-fg-muted tabular">
                  {formatPercent(d.count / total, 0)} · {formatCurrency(d.value, currency, true)}
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-surface-2">
                <motion.div
                  className="h-full rounded-full bg-danger"
                  style={{ opacity: 1 - i * 0.08 }}
                  initial={{ width: 0 }}
                  animate={{ width: `${(d.count / max) * 100}%` }}
                  transition={{ delay: 0.15 + i * 0.05, type: 'spring', stiffness: 120, damping: 20 }}
                />
              </div>
            </div>
          ))
        )}
      </CardContent>
    </Card>
  );
}

const MEDALS = ['#f59e0b', '#94a3b8', '#d97706'];

function Leaderboard({ data, currency }: { data: DealDashboard['leaderboard']; currency: string }) {
  const max = Math.max(...data.map((d) => d.wonValue), 1);
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Leaderboard</CardTitle>
          <CardDescription>Revenue won this month</CardDescription>
        </div>
      </CardHeader>
      <CardContent className="pt-3">
        {data.length === 0 ? (
          <p className="py-8 text-center text-sm text-fg-subtle">No deals won this month yet.</p>
        ) : (
          <ol className="space-y-3">
            {data.map((row, i) => (
              <motion.li
                key={row.user.id}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.05 + i * 0.05 }}
                className="flex items-center gap-3"
              >
                <span
                  className="w-4 text-center font-mono text-xs font-semibold text-fg-subtle"
                  style={i < MEDALS.length ? { color: MEDALS[i] } : undefined}
                >
                  {i + 1}
                </span>
                <Avatar name={row.user.fullName} size="md" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="truncate text-sm font-medium">{row.user.fullName}</p>
                    <p className="shrink-0 font-mono text-sm tabular">
                      {formatCurrency(row.wonValue, currency, true)}
                    </p>
                  </div>
                  <div className="mt-1 flex items-center gap-2">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2">
                      <motion.div
                        className="h-full rounded-full bg-success"
                        initial={{ width: 0 }}
                        animate={{ width: `${(row.wonValue / max) * 100}%` }}
                        transition={{ delay: 0.2 + i * 0.05, type: 'spring', stiffness: 120, damping: 20 }}
                      />
                    </div>
                    <span className="shrink-0 text-[11px] text-fg-subtle">
                      {row.wonCount} {row.wonCount === 1 ? 'deal' : 'deals'}
                    </span>
                  </div>
                </div>
              </motion.li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}

function DealSectionSkeleton() {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-32 rounded-2xl" />
        ))}
      </div>
      <Skeleton className="h-20 rounded-2xl" />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Skeleton className="h-72 rounded-2xl lg:col-span-2" />
        <Skeleton className="h-72 rounded-2xl" />
      </div>
    </div>
  );
}

function NewDealButton({ size = 'xs' }: { size?: 'xs' | 'md' }) {
  const canManage = usePermission('deals:manage');
  const openCreate = useDealDrawer((s) => s.openCreate);
  if (!canManage) return null;
  return (
    <Button
      size={size}
      variant={size === 'xs' ? 'ghost' : 'primary'}
      leftIcon={<Plus className={size === 'xs' ? 'size-3' : 'size-4'} />}
      onClick={() => openCreate()}
    >
      New deal
    </Button>
  );
}

function EmptyDeals() {
  return (
    <Card className="relative overflow-hidden">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,var(--primary-soft),transparent_55%)]"
      />
      <div className="relative flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
            <Handshake className="size-5" />
          </span>
          <div>
            <p className="font-semibold tracking-tight">Track deals from first call to signed contract</p>
            <p className="mt-0.5 max-w-lg text-sm text-fg-muted">
              Add a deal or convert a qualified lead. Your pipeline, forecast and win rate show up here.
            </p>
          </div>
        </div>
        <NewDealButton size="md" />
      </div>
    </Card>
  );
}

/**
 * Deals on the dashboard: KPIs, pipeline health, the funnel, forecast, wins,
 * losses, what's closing and who's winning. Renders nothing without deals:view.
 */
export function DealSection({ hideWhenEmpty = false }: { hideWhenEmpty?: boolean }) {
  const canView = usePermission('deals:view');
  const dashboard = useDealDashboard(canView);
  const currency = useCurrency();
  if (!canView) return null;

  const actions = (
    <>
      <NewDealButton />
      <Link to="/deals" className={buttonClasses('ghost', 'xs')}>
        All deals <ArrowRight className="size-3" />
      </Link>
    </>
  );

  if (dashboard.isPending) {
    return hideWhenEmpty ? null : (
      <section className="space-y-4">
        <SectionHeading title="Deals" />
        <DealSectionSkeleton />
      </section>
    );
  }
  if (dashboard.isError) {
    return hideWhenEmpty ? null : (
      <section className="space-y-4">
        <SectionHeading title="Deals" />
        <Card className="flex items-center justify-between gap-3 p-5 text-sm">
          <span className="text-fg-muted">Couldn’t load the deal numbers.</span>
          <Button variant="secondary" size="sm" onClick={() => void dashboard.refetch()}>
            Try again
          </Button>
        </Card>
      </section>
    );
  }

  const d = dashboard.data;
  if (isDealDashboardEmpty(d)) {
    return hideWhenEmpty ? null : (
      <section className="space-y-4">
        <SectionHeading title="Deals" />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <EmptyDeals />
          </div>
          <GoalsCard />
        </div>
      </section>
    );
  }

  return (
    <motion.section variants={fadeUp} initial="hidden" animate="show" className="space-y-6">
      <SectionHeading title="Deals" actions={actions} />
      <Kpis totals={d.totals} currency={currency} />
      <Health totals={d.totals} currency={currency} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <PipelineFunnel pipeline={d.pipeline} currency={currency} />
        <GoalsCard />
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <ForecastChart data={d.forecast} currency={currency} />
        <ClosingSoon deals={d.closingSoon} currency={currency} />
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <WonTrend data={d.wonTrend} currency={currency} />
        <LostReasons data={d.lostReasons} currency={currency} />
        <Leaderboard data={d.leaderboard} currency={currency} />
      </div>
    </motion.section>
  );
}
