import { PLAN_CATALOG } from '@rankone/shared';
import { HardDrive } from 'lucide-react';
import { motion } from 'motion/react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/lib/auth-store';
import { cn, formatNumber } from '@/lib/utils';
import { useStorageUsage } from './api';
import { formatBytes } from './utils';

/** "1.2 MB" as a large number with a smaller unit. */
function UsedFigure({ text }: { text: string }) {
  const [value, unit] = text.split('\u00A0');
  return (
    <span className="text-fg">
      <span className="font-mono text-2xl font-semibold tracking-tight tabular">{value}</span>
      <span className="ml-1 text-sm font-medium">{unit}</span>
    </span>
  );
}

/** Workspace settings: how much of the plan's file storage is used. */
export function StorageCard() {
  const usage = useStorageUsage();
  const plan = useAuth((s) => s.me?.organization.plan);
  const u = usage.data;
  const pct = u && u.limitBytes ? Math.min(100, (u.usedBytes / u.limitBytes) * 100) : 0;
  const tone = pct >= 95 ? 'bg-danger' : pct >= 80 ? 'bg-warning' : 'bg-primary';

  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle className="flex items-center gap-2">
            <HardDrive className="size-4 text-fg-subtle" /> Storage
          </CardTitle>
          <CardDescription>
            Files uploaded to leads, companies and contacts
            {plan ? ` · ${PLAN_CATALOG[plan].name} plan` : ''}
          </CardDescription>
        </div>
      </CardHeader>
      <CardContent>
        {usage.isLoading ? (
          <div className="space-y-3">
            <Skeleton className="h-6 w-40" />
            <Skeleton className="h-2.5 w-full rounded-full" />
            <Skeleton className="h-3 w-56" />
          </div>
        ) : !u ? (
          <p className="text-sm text-fg-subtle">{usage.error?.message ?? "Couldn't load storage usage."}</p>
        ) : (
          <>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-sm text-fg-muted">
                <UsedFigure text={formatBytes(u.usedBytes)} /> of{' '}
                {u.limitBytes === null ? 'unlimited storage' : formatBytes(u.limitBytes)} used
              </p>
              {u.limitBytes !== null && (
                <span
                  className={cn(
                    'text-xs font-medium tabular',
                    pct >= 95 ? 'text-danger' : pct >= 80 ? 'text-warning' : 'text-fg-subtle',
                  )}
                >
                  {pct < 1 && u.usedBytes > 0 ? '<1' : Math.round(pct)}%
                </span>
              )}
            </div>
            {u.limitBytes !== null && (
              <div
                role="meter"
                aria-label="Storage used"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(pct)}
                className="mt-3 h-2.5 overflow-hidden rounded-full bg-surface-2"
              >
                <motion.div
                  className={cn('h-full rounded-full', tone)}
                  initial={{ width: 0 }}
                  animate={{ width: `${Math.max(pct, u.usedBytes > 0 ? 1 : 0)}%` }}
                  transition={{ type: 'spring', stiffness: 90, damping: 20, delay: 0.1 }}
                />
              </div>
            )}
            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-xs text-fg-subtle">Files</dt>
                <dd className="font-medium tabular">{formatNumber(u.fileCount)}</dd>
              </div>
              <div>
                <dt className="text-xs text-fg-subtle">Largest upload</dt>
                <dd className="font-medium tabular">{formatBytes(u.maxFileBytes)} per file</dd>
              </div>
              {u.limitBytes !== null && (
                <div>
                  <dt className="text-xs text-fg-subtle">Free</dt>
                  <dd className="font-medium tabular">
                    {formatBytes(Math.max(0, u.limitBytes - u.usedBytes))}
                  </dd>
                </div>
              )}
            </dl>
            {pct >= 80 && (
              <p className="mt-4 rounded-lg bg-warning-soft px-3 py-2 text-xs text-warning">
                {pct >= 100
                  ? 'Storage is full. New uploads are blocked until files are deleted or the plan is upgraded.'
                  : 'Storage is almost full. Delete files you no longer need, or upgrade the plan.'}
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
