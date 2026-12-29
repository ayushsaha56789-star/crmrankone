import type { ActivityDTO } from '@rankone/shared';
import {
  ArrowRightLeft,
  Building2,
  CircleCheckBig,
  CirclePlus,
  ContactRound,
  FileUp,
  FileX,
  NotebookPen,
  Pencil,
  SquarePlus,
  Trash,
  UserPlus,
  UserRound,
  UserRoundCheck,
} from 'lucide-react';
import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useLeadStatuses } from '@/features/leads/hooks';
import { cn, formatDateTime, formatRelative } from '@/lib/utils';

const FIELD_LABELS: Record<string, string> = {
  firstName: 'first name',
  lastName: 'last name',
  name: 'name',
  email: 'email',
  phone: 'phone',
  title: 'title',
  jobTitle: 'job title',
  department: 'department',
  mobile: 'mobile',
  companyName: 'company',
  companyId: 'company',
  domain: 'domain',
  website: 'website',
  linkedinUrl: 'LinkedIn',
  industry: 'industry',
  size: 'size',
  annualRevenue: 'revenue',
  address: 'address',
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
  'company.created': <Building2 />,
  'company.updated': <Pencil />,
  'company.deleted': <Trash />,
  'contact.created': <ContactRound />,
  'contact.updated': <Pencil />,
  'contact.deleted': <Trash />,
  'file.uploaded': <FileUp />,
  'file.deleted': <FileX />,
  'task.created': <SquarePlus />,
  'task.completed': <CircleCheckBig />,
  'note.added': <NotebookPen />,
  'member.invited': <UserPlus />,
  'member.joined': <UserRound />,
};

/** Accent for the timeline dot, so completions and notes stand out from edits. */
const TONES: Partial<Record<ActivityDTO['type'], string>> = {
  'task.completed': 'text-success',
  'note.added': 'text-primary',
  'company.created': 'text-primary',
  'contact.created': 'text-primary',
  'file.uploaded': 'text-primary',
};

const DELETED_TYPES = new Set<ActivityDTO['type']>(['lead.deleted', 'company.deleted', 'contact.deleted']);

const THIS_RECORD: Record<ActivityDTO['entityType'], string> = {
  lead: 'this lead',
  company: 'this company',
  contact: 'this contact',
  member: 'the workspace',
};

function entityPath(a: ActivityDTO): string | null {
  if (DELETED_TYPES.has(a.type)) return null;
  if (a.entityType === 'lead') return `/leads/${a.entityId}`;
  if (a.entityType === 'company') return `/companies/${a.entityId}`;
  if (a.entityType === 'contact') return `/contacts/${a.entityId}`;
  return null;
}

function useDescribe() {
  const { get } = useLeadStatuses();
  return (a: ActivityDTO, showEntity: boolean): ReactNode => {
    const path = entityPath(a);
    const entity =
      showEntity && a.entityLabel ? (
        path ? (
          <Link to={path} className="font-medium text-fg hover:text-primary">
            {a.entityLabel}
          </Link>
        ) : (
          <span className="font-medium text-fg">{a.entityLabel}</span>
        )
      ) : null;
    const thisRecord = THIS_RECORD[a.entityType];
    const on = entity ? <> on {entity}</> : null;
    const detail = a.detail ? <span className="font-medium text-fg">“{a.detail}”</span> : null;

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
      case 'lead.updated':
      case 'company.updated':
      case 'contact.updated': {
        const fields = [...new Set(Object.keys(a.changes ?? {}).map((k) => FIELD_LABELS[k] ?? k))].slice(
          0,
          3,
        );
        return (
          <>
            updated {fields.length ? fields.join(', ') : 'details'}
            {on}
          </>
        );
      }
      case 'company.created':
        return <>added the company {entity ?? ''}</>;
      case 'company.deleted':
        return <>deleted the company {entity ?? ''}</>;
      case 'contact.created':
        return <>added {entity ? <>the contact {entity}</> : 'this contact'}</>;
      case 'contact.deleted':
        return <>deleted the contact {entity ?? ''}</>;
      case 'file.uploaded':
        return (
          <>
            uploaded {detail ?? 'a file'}
            {entity ? on : showEntity ? null : ` to ${thisRecord}`}
          </>
        );
      case 'file.deleted':
        return (
          <>
            deleted the file {detail ?? ''}
            {on}
          </>
        );
      case 'task.created':
        return (
          <>
            added a task {detail}
            {on}
          </>
        );
      case 'task.completed':
        return (
          <>
            completed {detail ?? 'a task'}
            {on}
          </>
        );
      case 'note.added':
        return <>added a note{entity ? <> on {entity}</> : showEntity ? null : ` to ${thisRecord}`}</>;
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
          <span
            className={cn(
              'relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full border border-border bg-surface text-fg-muted shadow-soft [&_svg]:size-3.5',
              TONES[a.type],
            )}
          >
            {ICONS[a.type] ?? <Pencil />}
          </span>
          <div className="min-w-0 pt-1.5 text-sm text-fg-muted">
            <p>
              <span className="font-medium text-fg">{a.actor?.fullName ?? 'System'}</span>{' '}
              {describe(a, showEntity)}
            </p>
            {a.type === 'note.added' && a.detail && (
              <p className="mt-1.5 line-clamp-2 rounded-lg border-l-2 border-primary/40 bg-surface-2/60 px-2.5 py-1.5 text-[13px] text-fg-muted">
                {a.detail}
              </p>
            )}
            <time
              className="mt-0.5 block text-xs text-fg-subtle"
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
