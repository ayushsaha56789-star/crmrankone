import { PLAN_CATALOG, PLANS, type Plan } from '@rankone/shared';
import { Check, Sparkles } from 'lucide-react';
import { motion } from 'motion/react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { formatBytes } from '@/features/files/utils';
import { useAuth } from '@/lib/auth-store';
import { useUpgrade } from '@/lib/upgrade-store';
import { cn } from '@/lib/utils';

const FEATURE_LABELS: Record<string, string> = {
  customRoles: 'Custom roles',
  teams: 'Teams',
  dataImport: 'Data import',
  emailCampaigns: 'Email campaigns',
  integrations: 'Integrations',
  aiAssist: 'AI assist',
};

const LIMIT_LABELS: Record<string, string> = {
  maxUsers: 'members',
  maxLeads: 'leads',
  maxCustomRoles: 'custom roles',
  maxCustomFields: 'custom fields per record type',
  maxStorageMb: 'file storage',
  maxPipelines: 'deal pipelines',
};

const fmtLimit = (n: number | null) => (n === null ? 'Unlimited' : n.toLocaleString());
const fmtStorage = (mb: number | null) => (mb === null ? 'Unlimited' : formatBytes(mb * 1024 * 1024));

/** Global dialog shown for any 402 (plan limit or feature not in plan). */
export function UpgradeDialog() {
  const error = useUpgrade((s) => s.error);
  const close = useUpgrade((s) => s.close);
  const currentPlan = useAuth((s) => s.me?.organization.plan) ?? 'free';

  const details = error?.details ?? {};
  const feature =
    typeof details.feature === 'string' ? (FEATURE_LABELS[details.feature] ?? details.feature) : null;
  // The limit key ("maxUsers") is in `details.resource`, or in `details.limit` on older responses
  // where `limit` can also be the numeric cap; handle all of them.
  const limitKey =
    typeof details.resource === 'string'
      ? details.resource
      : typeof details.limit === 'string'
        ? details.limit
        : null;
  const limitValue = typeof details.limit === 'number' ? details.limit : null;

  const headline =
    error?.code === 'FEATURE_NOT_IN_PLAN' && feature
      ? `${feature} is not included in your plan`
      : limitKey && LIMIT_LABELS[limitKey]
        ? `You've reached your plan's limit of ${LIMIT_LABELS[limitKey]}`
        : limitValue !== null
          ? `You've reached your plan's limit (${limitValue.toLocaleString()})`
          : 'Upgrade to keep growing';

  return (
    <Dialog
      open={error !== null}
      onOpenChange={(open) => !open && close()}
      title={
        <span className="flex items-center gap-2">
          <Sparkles className="size-4 text-primary" /> {headline}
        </span>
      }
      description={error?.message}
      className="max-w-2xl"
      footer={
        <>
          <p className="mr-auto self-center text-xs text-fg-subtle">
            Online billing arrives in a later release.
          </p>
          <Button variant="secondary" onClick={close}>
            Not now
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-3">
        {PLANS.map((key: Plan, i) => {
          const plan = PLAN_CATALOG[key];
          const current = key === currentPlan;
          return (
            <motion.div
              key={key}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.05 * i, type: 'spring', stiffness: 380, damping: 30 }}
              className={cn(
                'relative rounded-xl border p-4',
                key === 'professional'
                  ? 'border-primary bg-primary-soft/40 shadow-lift'
                  : 'border-border bg-surface',
              )}
            >
              {current && (
                <span className="absolute top-3 right-3 rounded-full bg-surface-2 px-2 py-0.5 text-[10px] font-medium text-fg-muted">
                  Current
                </span>
              )}
              <h4 className="font-semibold">{plan.name}</h4>
              <p className="mt-0.5 text-xs text-fg-muted">{plan.tagline}</p>
              <ul className="mt-3 space-y-1.5 text-xs">
                <li className="flex items-center gap-1.5">
                  <Check className="size-3.5 text-success" /> {fmtLimit(plan.limits.maxUsers)} members
                </li>
                <li className="flex items-center gap-1.5">
                  <Check className="size-3.5 text-success" /> {fmtLimit(plan.limits.maxLeads)} leads
                </li>
                <li className="flex items-center gap-1.5">
                  <Check className="size-3.5 text-success" /> {fmtStorage(plan.limits.maxStorageMb)} file
                  storage
                </li>
                {Object.entries(plan.limits.features)
                  .filter(([, on]) => on)
                  .map(([f]) => (
                    <li key={f} className="flex items-center gap-1.5">
                      <Check className="size-3.5 text-success" /> {FEATURE_LABELS[f] ?? f}
                    </li>
                  ))}
              </ul>
            </motion.div>
          );
        })}
      </div>
      <p className="mt-4 text-sm text-fg-muted">Ask your workspace admin to upgrade the plan.</p>
    </Dialog>
  );
}
