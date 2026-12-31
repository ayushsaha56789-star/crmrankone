import { Handshake, Plus } from 'lucide-react';
import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { fadeUp, staggerContainer } from '@/components/motion/variants';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useCurrency } from '@/features/leads/hooks';
import { usePermission } from '@/hooks/usePermission';
import { formatCurrency } from '@/lib/utils';
import { useDeals, usePipelineIndex } from './api';
import { useDealDrawer, type DealPrefill } from './deal-drawer-store';
import { CloseDate, DealStatusPill, StagePill } from './meta';

const LIMIT = 6;

interface RecordRef {
  type: 'lead' | 'company' | 'contact';
  id: string;
  label: string;
}

const FILTER: Record<RecordRef['type'], string> = {
  lead: 'leadId',
  company: 'companyId',
  contact: 'contactId',
};

/** Deals linked to a lead, company or contact, with what's open and won. Hidden without deals:view. */
export function RecordDealsCard({ record, action }: { record: RecordRef; action?: ReactNode }) {
  const canView = usePermission('deals:view');
  if (!canView) return null;
  return <DealsCardInner record={record} action={action} />;
}

function DealsCardInner({ record, action }: { record: RecordRef; action?: ReactNode }) {
  const canManage = usePermission('deals:manage');
  const currency = useCurrency();
  const openCreate = useDealDrawer((s) => s.openCreate);
  const { stage } = usePipelineIndex();
  const deals = useDeals({ [FILTER[record.type]]: record.id, limit: LIMIT, sortBy: 'updatedAt:desc' });
  const results = deals.data?.results ?? [];
  const total = deals.data?.totalResults ?? 0;
  const open = results.filter((d) => d.status === 'open');
  const openValue = open.reduce((sum, d) => sum + d.value, 0);
  const wonValue = results.filter((d) => d.status === 'won').reduce((sum, d) => sum + d.value, 0);

  const prefill: DealPrefill =
    record.type === 'company'
      ? { companyId: record.id, companyName: record.label }
      : record.type === 'contact'
        ? { contactId: record.id, contactName: record.label }
        : { leadId: record.id, leadName: record.label };

  return (
    <Card className="lg:self-start">
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2">
          Deals
          {total > 0 && <span className="text-sm font-normal text-fg-subtle tabular">{total}</span>}
        </CardTitle>
        <div className="flex items-center gap-1">
          {action}
          {canManage && !action && (
            <Button variant="ghost" size="icon-sm" aria-label="New deal" onClick={() => openCreate(prefill)}>
              <Plus className="size-4" />
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="pt-2">
        {deals.isLoading ? (
          <div className="space-y-2">
            {[0, 1].map((i) => (
              <Skeleton key={i} className="h-14 w-full rounded-xl" />
            ))}
          </div>
        ) : results.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-4 text-center">
            <span className="flex size-10 items-center justify-center rounded-xl bg-surface-2 text-fg-subtle">
              <Handshake className="size-5" />
            </span>
            <p className="text-sm text-fg-muted">No deals yet</p>
            {canManage && !action && (
              <Button size="sm" variant="secondary" onClick={() => openCreate(prefill)}>
                Add a deal
              </Button>
            )}
          </div>
        ) : (
          <>
            {(openValue > 0 || wonValue > 0) && (
              <div className="mb-3 grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-lg bg-surface-2/60 px-2.5 py-2">
                  <p className="text-fg-subtle">Open</p>
                  <p className="font-mono text-sm font-semibold text-fg tabular">
                    {formatCurrency(openValue, currency, true)}
                  </p>
                </div>
                <div className="rounded-lg bg-success-soft px-2.5 py-2">
                  <p className="text-success">Won</p>
                  <p className="font-mono text-sm font-semibold text-fg tabular">
                    {formatCurrency(wonValue, currency, true)}
                  </p>
                </div>
              </div>
            )}
            <motion.ul variants={staggerContainer} initial="hidden" animate="show" className="space-y-1.5">
              {results.map((deal) => (
                <motion.li key={deal.id} variants={fadeUp}>
                  <Link
                    to={`/deals/${deal.id}`}
                    className="block rounded-xl border border-border px-3 py-2.5 transition-colors hover:border-border-strong hover:bg-surface-2/50"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="min-w-0 truncate text-sm font-medium text-fg">{deal.title}</p>
                      <span className="shrink-0 font-mono text-xs font-medium tabular">
                        {formatCurrency(deal.value, currency, true)}
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                      {deal.status === 'open' ? (
                        <StagePill stage={stage(deal.stage, deal.pipeline.id)} className="h-5 text-[11px]" />
                      ) : (
                        <DealStatusPill status={deal.status} className="h-5 text-[11px]" />
                      )}
                      {deal.status === 'open' && <CloseDate deal={deal} />}
                    </div>
                  </Link>
                </motion.li>
              ))}
            </motion.ul>
            {total > results.length && (
              <Link
                to={`/deals?${FILTER[record.type]}=${record.id}`}
                className="mt-3 block text-center text-xs font-medium text-primary hover:underline"
              >
                See all {total} deals
              </Link>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
