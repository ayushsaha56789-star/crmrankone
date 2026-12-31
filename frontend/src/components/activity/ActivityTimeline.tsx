import { cfKeyOf, type ActivityDTO, type CustomFieldDTO, type DataResource } from '@rankone/shared';
import {
  ArrowRight,
  ArrowRightLeft,
  BadgeCheck,
  Building2,
  CircleCheckBig,
  CirclePlus,
  CircleX,
  ContactRound,
  FileUp,
  FileX,
  Handshake,
  NotebookPen,
  Pencil,
  RotateCcw,
  SquarePlus,
  Trash,
  Trophy,
  UserPlus,
  UserRound,
  UserRoundCheck,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useMemo, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useCustomFields } from '@/features/custom-fields/api';
import { customFieldDisplayText } from '@/features/custom-fields/format';
import { ACTIVITY_RESOURCE } from '@/features/custom-fields/meta';
import { usePipelineIndex } from '@/features/deals/api';
import { useCurrency, useLeadStatuses } from '@/features/leads/hooks';
import { usePermission } from '@/hooks/usePermission';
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
  stage: 'stage',
  pipeline: 'pipeline',
  probability: 'probability',
  expectedCloseDate: 'expected close date',
  company: 'company',
  contact: 'contact',
  lead: 'lead',
  reason: 'close reason',
};

const ICONS: Record<ActivityDTO['type'], ReactNode> = {
  'lead.created': <CirclePlus />,
  'lead.updated': <Pencil />,
  'lead.status_changed': <ArrowRightLeft />,
  'lead.assigned': <UserRoundCheck />,
  'lead.deleted': <Trash />,
  'lead.converted': <BadgeCheck />,
  'deal.created': <Handshake />,
  'deal.updated': <Pencil />,
  'deal.stage_changed': <ArrowRightLeft />,
  'deal.assigned': <UserRoundCheck />,
  'deal.won': <Trophy />,
  'deal.lost': <CircleX />,
  'deal.reopened': <RotateCcw />,
  'deal.deleted': <Trash />,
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
  'lead.converted': 'text-success',
  'deal.created': 'text-primary',
  'deal.won': 'text-success',
  'deal.lost': 'text-danger',
};

const DELETED_TYPES = new Set<ActivityDTO['type']>([
  'lead.deleted',
  'company.deleted',
  'contact.deleted',
  'deal.deleted',
]);

const THIS_RECORD: Record<ActivityDTO['entityType'], string> = {
  lead: 'this lead',
  company: 'this company',
  contact: 'this contact',
  deal: 'this deal',
  member: 'the workspace',
};

function entityPath(a: ActivityDTO): string | null {
  if (DELETED_TYPES.has(a.type)) return null;
  if (a.entityType === 'lead') return `/leads/${a.entityId}`;
  if (a.entityType === 'company') return `/companies/${a.entityId}`;
  if (a.entityType === 'contact') return `/contacts/${a.entityId}`;
  if (a.entityType === 'deal') return `/deals/${a.entityId}`;
  return null;
}

type FieldLookup = (a: ActivityDTO, key: string) => CustomFieldDTO | undefined;

/** Finds the custom field an activity's `cf.<key>` change is about, by the activity's record type. */
function useFieldLookup(): FieldLookup {
  const { data } = useCustomFields();
  return useMemo(() => {
    const byResource = new Map<DataResource, Map<string, CustomFieldDTO>>();
    for (const f of data ?? []) {
      let map = byResource.get(f.resource);
      if (!map) byResource.set(f.resource, (map = new Map()));
      map.set(f.key, f);
    }
    return (a, key) => {
      const resource = ACTIVITY_RESOURCE[a.entityType];
      return resource ? byResource.get(resource)?.get(key) : undefined;
    };
  }, [data]);
}

/** A change's field name: built-in label, the custom field's label, or its key once the field is gone. */
function changeLabel(a: ActivityDTO, name: string, lookup: FieldLookup): string {
  const key = cfKeyOf(name);
  if (key) return lookup(a, key)?.label ?? key;
  return FIELD_LABELS[name] ?? name;
}

interface CustomFieldChange {
  key: string;
  label: string;
  from: string | null;
  to: string | null;
}

function customFieldChanges(a: ActivityDTO, lookup: FieldLookup, currency: string): CustomFieldChange[] {
  const out: CustomFieldChange[] = [];
  for (const [name, change] of Object.entries(a.changes ?? {})) {
    const key = cfKeyOf(name);
    if (!key) continue;
    const def = lookup(a, key);
    out.push({
      key,
      label: def?.label ?? key,
      from: customFieldDisplayText(def, change?.from, currency),
      to: customFieldDisplayText(def, change?.to, currency),
    });
  }
  return out;
}

const MAX_CHANGES = 5;

function CustomFieldChanges({ changes }: { changes: CustomFieldChange[] }) {
  const shown = changes.slice(0, MAX_CHANGES);
  return (
    <ul className="mt-1.5 space-y-1 rounded-lg bg-surface-2/60 px-2.5 py-1.5 text-[13px]">
      {shown.map((c) => (
        <li key={c.key} className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
          <span className="text-fg-subtle">{c.label}</span>
          {c.from !== null && (
            <>
              <span className="max-w-full truncate text-fg-muted line-through decoration-fg-subtle/60">
                {c.from}
              </span>
              <ArrowRight aria-label="to" className="size-3 shrink-0 text-fg-subtle" />
            </>
          )}
          {c.to !== null ? (
            <span className="max-w-full truncate font-medium text-fg">{c.to}</span>
          ) : (
            <span className="text-fg-subtle italic">cleared</span>
          )}
        </li>
      ))}
      {changes.length > shown.length && (
        <li className="text-xs text-fg-subtle">and {changes.length - shown.length} more</li>
      )}
    </ul>
  );
}

const OBJECT_ID = /^[a-f\d]{24}$/i;

/** The deal a lead was converted into (its id is recorded as the change's new value). */
function convertedDealId(a: ActivityDTO): string | null {
  const id = a.changes?.deal?.to;
  return typeof id === 'string' && OBJECT_ID.test(id) ? id : null;
}

function useDescribe(lookup: FieldLookup, items: ActivityDTO[]) {
  const { get } = useLeadStatuses();
  // Stage keys are stored; labels come from the pipelines (fetched only when there's a stage move to show).
  const canViewDeals = usePermission('deals:view');
  const hasStageMoves = items.some((a) => a.type === 'deal.stage_changed');
  const pipelines = usePipelineIndex(canViewDeals && hasStageMoves);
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
      case 'lead.converted': {
        const dealId = convertedDealId(a);
        const deal = a.detail ? (
          dealId && canViewDeals ? (
            <Link to={`/deals/${dealId}`} className="font-medium text-fg hover:text-primary">
              {a.detail}
            </Link>
          ) : (
            <span className="font-medium text-fg">{a.detail}</span>
          )
        ) : null;
        return (
          <>
            converted {entity ?? 'this lead'} into {deal ? <>the deal {deal}</> : 'a deal'}
          </>
        );
      }
      case 'deal.created':
        return <>created {entity ? <>the deal {entity}</> : 'this deal'}</>;
      case 'deal.deleted':
        return <>deleted the deal {entity ?? ''}</>;
      case 'deal.assigned':
        return <>changed the owner of {entity ?? 'this deal'}</>;
      case 'deal.stage_changed': {
        const stage = a.changes?.stage;
        const pipeline = a.changes?.pipeline;
        const fromPipeline = typeof pipeline?.from === 'string' ? pipeline.from : null;
        const toPipeline = typeof pipeline?.to === 'string' ? pipeline.to : null;
        const from = typeof stage?.from === 'string' ? pipelines.stage(stage.from, fromPipeline).label : null;
        const to = typeof stage?.to === 'string' ? pipelines.stage(stage.to, toPipeline).label : null;
        const into = toPipeline ? pipelines.byId.get(toPipeline)?.name : undefined;
        return (
          <>
            moved {entity ?? 'this deal'}
            {from && to && (
              <>
                {' '}
                from <span className="font-medium text-fg">{from}</span> to{' '}
                <span className="font-medium text-fg">{to}</span>
              </>
            )}
            {into && (
              <>
                {' '}
                in <span className="font-medium text-fg">{into}</span>
              </>
            )}
          </>
        );
      }
      case 'deal.won':
        return (
          <>
            won {entity ?? 'this deal'}
            {detail && <> · {detail}</>}
          </>
        );
      case 'deal.lost':
        return (
          <>
            marked {entity ?? 'this deal'} as lost
            {detail && <> · {detail}</>}
          </>
        );
      case 'deal.reopened':
        return <>reopened {entity ?? 'this deal'}</>;
      case 'lead.updated':
      case 'company.updated':
      case 'contact.updated':
      case 'deal.updated': {
        const fields = [...new Set(Object.keys(a.changes ?? {}).map((k) => changeLabel(a, k, lookup)))].slice(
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
  const lookup = useFieldLookup();
  const currency = useCurrency();
  const describe = useDescribe(lookup, items);
  return (
    <ol className="relative space-y-5 before:absolute before:top-2 before:bottom-2 before:left-[15px] before:w-px before:bg-border">
      {items.map((a, i) => {
        const cfChanges = customFieldChanges(a, lookup, currency);
        return (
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
              {cfChanges.length > 0 && <CustomFieldChanges changes={cfChanges} />}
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
        );
      })}
    </ol>
  );
}
