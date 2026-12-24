import type { ActivityDTO } from '@rankone/shared';
import { ArrowRightLeft, CirclePlus, Pencil, Trash, UserPlus, UserRound, UserRoundCheck } from 'lucide-react';
import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useLeadStatuses } from '@/features/leads/hooks';
import { formatDateTime, formatRelative } from '@/lib/utils';

const FIELD_LABELS: Record<string, string> = {
  firstName: 'first name',
  lastName: 'last name',
  email: 'email',
  phone: 'phone',
  title: 'title',
  companyName: 'company',
  website: 'website',
  linkedinUrl: 'LinkedIn',
  source: 'source',
  tags: 'tags',
  value: 'value',
  city: 'city',
  country: 'country',
  description: 'description',
  status: 'status',
  ownerId: 'owner',
};

const ICONS: Record<ActivityDTO['type'], ReactNode> = {
  'lead.created': <CirclePlus />,
  'lead.updated': <Pencil />,
  'lead.status_changed': <ArrowRightLeft />,
  'lead.assigned': <UserRoundCheck />,
  'lead.deleted': <Trash />,
  'member.invited': <UserPlus />,
  'member.joined': <UserRound />,
};

function useDescribe() {
  const { get } = useLeadStatuses();
  return (a: ActivityDTO, showEntity: boolean): ReactNode => {
    const entity =
      showEntity && a.entityLabel ? (
        a.entityType === 'lead' && a.type !== 'lead.deleted' ? (
          <Link to={`/leads/${a.entityId}`} className="font-medium text-fg hover:text-primary">
            {a.entityLabel}
          </Link>
        ) : (
          <span className="font-medium text-fg">{a.entityLabel}</span>
        )
      ) : null;
    switch (a.type) {
      case 'lead.created':
        return <>created {entity ?? 'this lead'}</>;
      case 'lead.deleted':
        return <>deleted {entity ?? 'a lead'}</>;
      case 'lead.status_changed': {
        const change = a.changes?.status;
        const from = typeof change?.from === 'string' ? get(change.from).label : null;
        const to = typeof change?.to === 'string' ? get(change.to).label : null;
        return (
          <>
            moved {entity ?? 'this lead'}
            {from && to && (
              <>
                {' '}
                from <span className="font-medium text-fg">{from}</span> to{' '}
                <span className="font-medium text-fg">{to}</span>
              </>
            )}
          </>
        );
      }
      case 'lead.assigned':
        return <>changed the owner of {entity ?? 'this lead'}</>;
      case 'lead.updated': {
        const fields = Object.keys(a.changes ?? {})
          .map((k) => FIELD_LABELS[k] ?? k)
          .slice(0, 3);
        return (
          <>
            updated {fields.length ? fields.join(', ') : 'details'}
            {entity && <> on {entity}</>}
          </>
        );
      }
      case 'member.invited':
        return <>invited {entity ?? 'a teammate'}</>;
      case 'member.joined':
        return <>joined the workspace</>;
      default:
        return <>made a change</>;
    }
  };
}

export function ActivityTimeline({
  items,
  showEntity = false,
}: {
  items: ActivityDTO[];
  showEntity?: boolean;
}) {
  const describe = useDescribe();
  return (
    <ol className="relative space-y-5 before:absolute before:top-2 before:bottom-2 before:left-[15px] before:w-px before:bg-border">
      {items.map((a, i) => (
        <motion.li
          key={a.id}
          initial={{ opacity: 0, x: -6 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ delay: Math.min(i * 0.03, 0.4) }}
          className="relative flex gap-3"
        >
          <span className="relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full border border-border bg-surface text-fg-muted shadow-soft [&_svg]:size-3.5">
            {ICONS[a.type]}
          </span>
          <div className="min-w-0 pt-1.5 text-sm text-fg-muted">
            <p>
              <span className="font-medium text-fg">{a.actor?.fullName ?? 'System'}</span>{' '}
              {describe(a, showEntity)}
            </p>
            <time
              className="text-xs text-fg-subtle"
              dateTime={a.createdAt}
              title={formatDateTime(a.createdAt)}
            >
              {formatRelative(a.createdAt)}
            </time>
          </div>
        </motion.li>
      ))}
    </ol>
  );
}
