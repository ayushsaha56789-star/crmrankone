import { GOAL_METRIC_INFO, GOAL_STATUS_LABELS, type GoalDTO } from '@rankone/shared';
import { ArrowRight, Target } from 'lucide-react';
import { motion } from 'motion/react';
import { Link } from 'react-router';
import { buttonClasses } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useCurrency } from '@/features/leads/hooks';
import { useClock } from '@/hooks/useClock';
import { useAuth } from '@/lib/auth-store';
import { cn } from '@/lib/utils';
import { useGoals } from './api';
import { expectedByNow, formatGoalValue, GOAL_STATUS_STYLE, sortGoals, timeLeftLabel } from './goal-utils';
import { GoalProgressBar, MetricIcon } from './GoalVisuals';

const MAX = 3;

/** The goals most worth a glance: the user's own, then the workspace's and teams', skipping unstarted ones. */
export function pickDashboardGoals(goals: readonly GoalDTO[], meId: string | undefined): GoalDTO[] {
  const live = goals.filter((g) => g.progress.status !== 'upcoming');
  const pool = live.length ? live : [...goals];
  const mine = pool.filter((g) => g.assignee.type === 'user' && g.assignee.id === meId);
  const rest = sortGoals(pool.filter((g) => !mine.includes(g)));
  return [...mine, ...rest].slice(0, MAX);
}

/** Dashboard card: up to three goals with their progress and pace. */
export function GoalsCard({ className }: { className?: string }) {
  const goals = useGoals();
  const meId = useAuth((s) => s.me?.user.id);
  const currency = useCurrency();
  const today = useClock();
  const picked = pickDashboardGoals(goals.data ?? [], meId);
  const more = (goals.data?.length ?? 0) - picked.length;

  return (
    <Card className={cn('flex flex-col', className)}>
      <CardHeader>
        <div>
          <CardTitle>Goals</CardTitle>
          <CardDescription>Progress against this period’s targets</CardDescription>
        </div>
        <Link to="/goals" className={buttonClasses('ghost', 'xs')}>
          {more > 0 ? `All ${goals.data?.length}` : 'Open'} <ArrowRight className="size-3" />
        </Link>
      </CardHeader>
      <CardContent className="flex-1 pt-4">
        {goals.isPending ? (
          <div className="space-y-5">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-12 rounded-xl" />
            ))}
          </div>
        ) : picked.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 py-6 text-center">
            <span className="flex size-10 items-center justify-center rounded-xl bg-primary-soft text-primary">
              <Target className="size-4" />
            </span>
            <p className="max-w-56 text-sm text-fg-muted">
              Set a target for revenue, deals or activity and track the pace here.
            </p>
            <Link to="/goals" className={buttonClasses('secondary', 'sm')}>
              Set a goal
            </Link>
          </div>
        ) : (
          <ul className="space-y-4">
            {picked.map((goal, i) => {
              const format = (n: number) => formatGoalValue(goal.metric, n, currency, true);
              return (
                <motion.li
                  key={goal.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.1 + i * 0.06 }}
                >
                  <Link to="/goals" className="group block rounded-xl">
                    <div className="mb-2 flex items-center gap-2.5">
                      <MetricIcon metric={goal.metric} className="size-7 rounded-lg [&_svg]:size-3.5" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium group-hover:text-primary">{goal.name}</p>
                        <p className="flex min-w-0 items-center gap-1.5 text-[11px] text-fg-subtle">
                          <span
                            className="inline-flex shrink-0 items-center gap-1 font-medium"
                            style={{ color: GOAL_STATUS_STYLE[goal.progress.status].color }}
                          >
                            <span
                              className="size-1.5 rounded-full"
                              style={{ backgroundColor: GOAL_STATUS_STYLE[goal.progress.status].color }}
                              aria-hidden
                            />
                            {GOAL_STATUS_LABELS[goal.progress.status]}
                          </span>
                          <span className="truncate">
                            · {goal.assignee.label} · {timeLeftLabel(goal.progress, today)}
                          </span>
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-mono text-sm font-semibold tabular">
                          {format(goal.progress.current)}
                          <span className="font-normal text-fg-subtle"> / {format(goal.target)}</span>
                        </p>
                        <p className="sr-only">{GOAL_METRIC_INFO[goal.metric].label}</p>
                      </div>
                    </div>
                    <GoalProgressBar
                      goal={goal}
                      size="sm"
                      delay={i * 0.06}
                      expectedLabel={`Expected by today: ${format(expectedByNow(goal))}`}
                    />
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
