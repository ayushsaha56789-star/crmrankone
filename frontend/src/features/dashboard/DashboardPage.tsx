import { LEAD_SOURCE_LABELS, type DashboardSummary } from '@rankone/shared';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  ArrowRight,
  CircleDollarSign,
  Plus,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
  Users,
  Zap,
} from 'lucide-react';
import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ActivityTimeline } from '@/components/activity/ActivityTimeline';
import { AnimatedNumber } from '@/components/motion/AnimatedNumber';
import { fadeUp, staggerContainer } from '@/components/motion/variants';
import { RequirePermission } from '@/components/auth/guards';
import { Avatar } from '@/components/ui/avatar';
import { StatusPill } from '@/components/ui/badge';
import { Button, buttonClasses } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { useCurrency, useLeadStatuses } from '@/features/leads/hooks';
import { useLeadDrawer } from '@/features/leads/lead-drawer-store';
import { MyTasksCard } from '@/features/tasks/MyTasksCard';
import { usePermission } from '@/hooks/usePermission';
import { useAuth } from '@/lib/auth-store';
import { api } from '@/lib/client';
import { cn, formatCurrency, formatPercent, greeting } from '@/lib/utils';

function useSummary() {
  return useQuery({
    queryKey: ['dashboard', 'summary'],
    queryFn: ({ signal }) => api.get<DashboardSummary>('/dashboard/summary', undefined, { signal }),
  });
}

function Kpi({
  label,
  icon,
  value,
  format,
  footer,
  accent,
}: {
  label: string;
  icon: ReactNode;
  value: number;
  format?: (n: number) => string;
  footer?: ReactNode;
  accent: string;
}) {
  return (
    <motion.div
      variants={fadeUp}
      whileHover={{ y: -3 }}
      transition={{ type: 'spring', stiffness: 400, damping: 28 }}
    >
      <Card className="group relative h-full overflow-hidden p-5 transition-shadow hover:shadow-lift">
        <div
          aria-hidden
          className="pointer-events-none absolute -top-10 -right-10 size-32 rounded-full opacity-0 blur-2xl transition-opacity duration-500 group-hover:opacity-60"
          style={{ backgroundColor: accent }}
        />
        <div className="relative flex items-center justify-between">
          <span className="text-[13px] font-medium text-fg-muted">{label}</span>
          <span
            className="flex size-8 items-center justify-center rounded-lg [&_svg]:size-4"
            style={{ backgroundColor: `${accent}1a`, color: accent }}
          >
            {icon}
          </span>
        </div>
        <AnimatedNumber
          value={value}
          format={format}
          className="relative mt-3 block font-mono text-[28px] font-semibold tracking-tight tabular"
        />
        {footer && <div className="relative mt-1 text-xs text-fg-subtle">{footer}</div>}
      </Card>
    </motion.div>
  );
}

function Delta({ current, previous }: { current: number; previous: number }) {
  if (previous === 0 && current === 0) return <span>No new leads in the last two weeks</span>;
  if (previous === 0) return <span className="text-success">New this week</span>;
  const change = (current - previous) / previous;
  const up = change >= 0;
  return (
    <span className={cn('inline-flex items-center gap-1', up ? 'text-success' : 'text-danger')}>
      {up ? <TrendingUp className="size-3.5" /> : <TrendingDown className="size-3.5" />}
      {formatPercent(Math.abs(change), 0)} <span className="text-fg-subtle">vs last week</span>
    </span>
  );
}

function TrendCard({ data }: { data: DashboardSummary['trend'] }) {
  const rows = data.map((d) => ({
    ...d,
    label: new Date(`${d.date}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
  }));
  return (
    <Card className="lg:col-span-2">
      <CardHeader>
        <div>
          <CardTitle>New leads</CardTitle>
          <CardDescription>Last 30 days</CardDescription>
        </div>
      </CardHeader>
      <CardContent className="h-64 pt-4 pr-3 pl-0">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id="trend-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.35} />
                <stop offset="100%" stopColor="var(--primary)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" />
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={false}
              tick={{ fill: 'var(--fg-subtle)', fontSize: 11 }}
              minTickGap={24}
            />
            <YAxis
              allowDecimals={false}
              tickLine={false}
              axisLine={false}
              width={32}
              tick={{ fill: 'var(--fg-subtle)', fontSize: 11 }}
            />
            <Tooltip
              cursor={{ stroke: 'var(--border-strong)' }}
              contentStyle={{
                background: 'var(--surface)',
                border: '1px solid var(--border)',
                borderRadius: 12,
                boxShadow: '0 12px 32px -8px rgb(0 0 0 / 0.2)',
                fontSize: 12,
              }}
              labelStyle={{ color: 'var(--fg-muted)' }}
              itemStyle={{ color: 'var(--fg)' }}
              formatter={(value) => [value, 'New leads']}
            />
            <Area
              type="monotone"
              dataKey="count"
              stroke="var(--primary)"
              strokeWidth={2.2}
              fill="url(#trend-fill)"
              animationDuration={900}
              activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--surface)' }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </CardContent>
    </Card>
  );
}

function StatusBreakdown({ data }: { data: DashboardSummary['byStatus'] }) {
  const { statuses, get } = useLeadStatuses();
  const currency = useCurrency();
  const counts = new Map(data.map((d) => [d.status, d]));
  const ordered = statuses.map((s) => ({
    ...s,
    count: counts.get(s.key)?.count ?? 0,
    value: counts.get(s.key)?.value ?? 0,
  }));
  // Include statuses the API reports that are no longer configured.
  data
    .filter((d) => !statuses.some((s) => s.key === d.status))
    .forEach((d) => ordered.push({ ...get(d.status), count: d.count, value: d.value }));
  const max = Math.max(...ordered.map((s) => s.count), 1);

  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Pipeline by status</CardTitle>
          <CardDescription>Lead count and value</CardDescription>
        </div>
      </CardHeader>
      <CardContent className="space-y-3 pt-4">
        {ordered.map((s, i) => (
          <Link key={s.key} to={`/leads?status=${encodeURIComponent(s.key)}`} className="group block">
            <div className="mb-1 flex items-center justify-between text-xs">
              <span className="flex items-center gap-2 text-fg group-hover:text-primary">
                <span className="size-2 rounded-full" style={{ backgroundColor: s.color }} /> {s.label}
              </span>
              <span className="font-mono text-fg-muted tabular">
                {s.count} · {formatCurrency(s.value, currency, true)}
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-surface-2">
              <motion.div
                className="h-full rounded-full"
                style={{ backgroundColor: s.color }}
                initial={{ width: 0 }}
                animate={{ width: `${(s.count / max) * 100}%` }}
                transition={{ delay: 0.15 + i * 0.05, type: 'spring', stiffness: 120, damping: 20 }}
              />
            </div>
          </Link>
        ))}
      </CardContent>
    </Card>
  );
}

const SOURCE_COLORS = [
  '#6366f1',
  '#0ea5e9',
  '#14b8a6',
  '#f59e0b',
  '#ec4899',
  '#8b5cf6',
  '#10b981',
  '#94a3b8',
];

function SourceBreakdown({ data }: { data: DashboardSummary['bySource'] }) {
  const total = data.reduce((sum, d) => sum + d.count, 0) || 1;
  const sorted = [...data].sort((a, b) => b.count - a.count);
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Lead sources</CardTitle>
          <CardDescription>Where leads come from</CardDescription>
        </div>
      </CardHeader>
      <CardContent className="pt-4">
        <div className="flex h-3 overflow-hidden rounded-full bg-surface-2">
          {sorted.map((d, i) => (
            <motion.div
              key={d.source}
              title={`${LEAD_SOURCE_LABELS[d.source] ?? d.source}: ${d.count}`}
              style={{ backgroundColor: SOURCE_COLORS[i % SOURCE_COLORS.length] }}
              initial={{ width: 0 }}
              animate={{ width: `${(d.count / total) * 100}%` }}
              transition={{ delay: 0.2 + i * 0.06, duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
            />
          ))}
        </div>
        <ul className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs">
          {sorted.map((d, i) => (
            <li key={d.source} className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-fg-muted">
                <span
                  className="size-2 rounded-sm"
                  style={{ backgroundColor: SOURCE_COLORS[i % SOURCE_COLORS.length] }}
                />
                {LEAD_SOURCE_LABELS[d.source] ?? d.source}
              </span>
              <span className="font-mono text-fg tabular">{formatPercent(d.count / total, 0)}</span>
            </li>
          ))}
          {sorted.length === 0 && <li className="col-span-2 text-fg-subtle">No data yet</li>}
        </ul>
      </CardContent>
    </Card>
  );
}

function TopLeads({ leads }: { leads: DashboardSummary['topLeads'] }) {
  const { get } = useLeadStatuses();
  const currency = useCurrency();
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Top leads</CardTitle>
          <CardDescription>Highest engagement and value</CardDescription>
        </div>
        <Link to="/leads?sortBy=score:desc" className={buttonClasses('ghost', 'xs')}>
          View all <ArrowRight className="size-3" />
        </Link>
      </CardHeader>
      <CardContent className="pt-3">
        {leads.length === 0 ? (
          <p className="py-6 text-center text-sm text-fg-subtle">No open leads yet.</p>
        ) : (
          <ul className="-mx-2 space-y-0.5">
            {leads.map((l) => {
              const s = get(l.status);
              return (
                <li key={l.id}>
                  <Link
                    to={`/leads/${l.id}`}
                    className="flex items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-surface-2"
                  >
                    <Avatar name={l.fullName} size="md" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{l.fullName}</p>
                      <p className="truncate text-xs text-fg-subtle">{l.companyName ?? l.email ?? '—'}</p>
                    </div>
                    <div className="hidden sm:block">
                      <StatusPill label={s.label} color={s.color} />
                    </div>
                    <div className="w-20 text-right">
                      <p className="font-mono text-sm tabular">
                        {l.value !== null ? formatCurrency(l.value, currency, true) : '—'}
                      </p>
                      <p className="text-[11px] text-fg-subtle">score {l.score}</p>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-32 rounded-2xl" />
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <Skeleton className="h-80 rounded-2xl lg:col-span-2" />
        <Skeleton className="h-80 rounded-2xl" />
      </div>
    </div>
  );
}

function Welcome() {
  const openCreate = useLeadDrawer((s) => s.openCreate);
  const canCreate = usePermission('leads:create');
  const steps = [
    {
      icon: <Users />,
      title: 'Add your first lead',
      text: 'Capture a prospect with name, company and value.',
    },
    {
      icon: <Target />,
      title: 'Move it through the pipeline',
      text: 'Drag cards across statuses on the board.',
    },
    { icon: <Zap />, title: 'Invite your team', text: 'Give teammates roles that match how they sell.' },
  ];
  return (
    <Card className="relative overflow-hidden">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,var(--primary-soft),transparent_60%)]"
      />
      <div className="relative grid gap-8 p-6 sm:p-10 lg:grid-cols-[1.2fr_1fr] lg:items-center">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-primary-soft px-2.5 py-1 text-xs font-medium text-primary">
            <Sparkles className="size-3.5" /> Your workspace is ready
          </span>
          <h2 className="mt-4 text-3xl font-semibold tracking-tight text-balance">
            Let's fill your <span className="text-gradient">pipeline</span>.
          </h2>
          <p className="mt-2 max-w-md text-fg-muted">
            Your dashboard comes alive as soon as you add leads: trends, conversion and the hottest prospects,
            all in one view.
          </p>
          {canCreate && (
            <Button
              size="lg"
              className="mt-6"
              leftIcon={<Plus className="size-4" />}
              onClick={() => openCreate()}
            >
              Add your first lead
            </Button>
          )}
        </div>
        <motion.ol variants={staggerContainer} initial="hidden" animate="show" className="space-y-3">
          {steps.map((s, i) => (
            <motion.li
              key={s.title}
              variants={fadeUp}
              className="flex gap-3 rounded-xl border border-border bg-surface/80 p-4 backdrop-blur"
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary [&_svg]:size-4">
                {s.icon}
              </span>
              <div>
                <p className="text-sm font-medium">
                  <span className="mr-1.5 font-mono text-fg-subtle">{i + 1}.</span>
                  {s.title}
                </p>
                <p className="text-xs text-fg-muted">{s.text}</p>
              </div>
            </motion.li>
          ))}
        </motion.ol>
      </div>
    </Card>
  );
}

function Dashboard() {
  const me = useAuth((s) => s.me);
  const summary = useSummary();
  const currency = useCurrency();
  const canTasks = usePermission('tasks:view');
  const firstName = me?.user.firstName ?? '';

  return (
    <div>
      <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="mb-6">
        <p className="text-sm text-fg-subtle">
          {new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
          {greeting()}, {firstName}{' '}
          <span className="inline-block origin-[70%_70%] animate-[wave_1.6s_ease-in-out_1]">👋</span>
        </h1>
      </motion.div>

      {summary.isLoading ? (
        <DashboardSkeleton />
      ) : summary.isError ? (
        <Card>
          <EmptyState
            icon={<Activity />}
            title="Couldn't load your dashboard"
            description={summary.error.message}
            action={
              <Button variant="secondary" onClick={() => void summary.refetch()}>
                Try again
              </Button>
            }
          />
        </Card>
      ) : summary.data && summary.data.totals.leads === 0 ? (
        <Welcome />
      ) : summary.data ? (
        <div className="space-y-6">
          <motion.div
            variants={staggerContainer}
            initial="hidden"
            animate="show"
            className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
          >
            <Kpi
              label="Total leads"
              icon={<Users />}
              value={summary.data.totals.leads}
              accent="#6366f1"
              footer={<span>{summary.data.totals.converted} converted</span>}
            />
            <Kpi
              label="New this week"
              icon={<TrendingUp />}
              value={summary.data.totals.newThisWeek}
              accent="#0ea5e9"
              footer={
                <Delta current={summary.data.totals.newThisWeek} previous={summary.data.totals.newLastWeek} />
              }
            />
            <Kpi
              label="Open pipeline"
              icon={<CircleDollarSign />}
              value={summary.data.totals.openPipelineValue}
              format={(n) => formatCurrency(n, currency, n >= 100_000)}
              accent="#10b981"
              footer={<span>Estimated value of open leads</span>}
            />
            <Kpi
              label="Conversion rate"
              icon={<Target />}
              value={summary.data.totals.conversionRate * 100}
              format={(n) => `${n.toFixed(1)}%`}
              accent="#f59e0b"
              footer={<span>Leads marked converted</span>}
            />
          </motion.div>

          {canTasks && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.15 }}
            >
              <MyTasksCard />
            </motion.div>
          )}

          <div className="grid gap-6 lg:grid-cols-3">
            <TrendCard data={summary.data.trend} />
            <StatusBreakdown data={summary.data.byStatus} />
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            <TopLeads leads={summary.data.topLeads} />
            <SourceBreakdown data={summary.data.bySource} />
            <Card>
              <CardHeader>
                <div>
                  <CardTitle>Recent activity</CardTitle>
                  <CardDescription>What your team has been doing</CardDescription>
                </div>
              </CardHeader>
              <CardContent className="max-h-96 overflow-y-auto pt-4">
                {summary.data.recentActivity.length ? (
                  <ActivityTimeline items={summary.data.recentActivity} showEntity />
                ) : (
                  <p className="py-6 text-center text-sm text-fg-subtle">Nothing yet.</p>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function DashboardPage() {
  return (
    <RequirePermission permission="leads:view">
      <Dashboard />
    </RequirePermission>
  );
}
