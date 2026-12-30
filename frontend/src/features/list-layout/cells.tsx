import type { UserRef } from '@rankone/shared';
import type { MouseEvent } from 'react';
import { Avatar } from '@/components/ui/avatar';
import { ExternalAnchor } from '@/components/ui/detail';
import { cn, formatCurrency, formatRelative } from '@/lib/utils';

/**
 * Cell renderers shared by the lead, company and contact tables. Links stop
 * the click so they work inside rows that open the record.
 */

const stop = (e: MouseEvent) => e.stopPropagation();

export const Dash = () => <span className="text-fg-subtle">—</span>;

/** Muted single-line text, or a dash. */
export function TextCell({ value, className }: { value: string | null | undefined; className?: string }) {
  if (!value) return <Dash />;
  return (
    <span className={cn('block max-w-56 truncate text-fg-muted', className)} title={value}>
      {value}
    </span>
  );
}

export function OwnerCell({ owner }: { owner: UserRef | null }) {
  if (!owner) return <span className="text-fg-subtle">Unassigned</span>;
  return (
    <span className="flex items-center gap-2">
      <Avatar name={owner.fullName} size="sm" />
      <span className="truncate text-fg-muted">{owner.fullName}</span>
    </span>
  );
}

export function TagsCell({ tags }: { tags: readonly string[] }) {
  if (!tags.length) return <Dash />;
  return (
    <div className="flex gap-1">
      {tags.slice(0, 2).map((t) => (
        <span
          key={t}
          className="rounded-full bg-surface-2 px-2 py-0.5 text-xs whitespace-nowrap text-fg-muted"
        >
          #{t}
        </span>
      ))}
      {tags.length > 2 && <span className="px-1 py-0.5 text-xs text-fg-subtle">+{tags.length - 2}</span>}
    </div>
  );
}

/** "3 days ago", with the exact time on hover. */
export function TimeCell({ iso }: { iso: string | null | undefined }) {
  if (!iso) return <Dash />;
  return (
    <span className="whitespace-nowrap text-fg-muted" title={iso}>
      {formatRelative(iso)}
    </span>
  );
}

export function EmailCell({ email }: { email: string | null | undefined }) {
  if (!email) return <Dash />;
  return (
    <a
      href={`mailto:${email}`}
      onClick={stop}
      className="block max-w-60 truncate text-fg-muted hover:text-primary"
      title={email}
    >
      {email}
    </a>
  );
}

export function PhoneCell({ phone }: { phone: string | null | undefined }) {
  if (!phone) return <Dash />;
  return (
    <a
      href={`tel:${phone.replace(/[^\d+]/g, '')}`}
      onClick={stop}
      className="whitespace-nowrap text-fg-muted hover:text-primary"
    >
      {phone}
    </a>
  );
}

export function LocationCell({ city, country }: { city: string | null; country: string | null }) {
  return <TextCell value={[city, country].filter(Boolean).join(', ')} />;
}

export function WebsiteCell({ url }: { url: string | null | undefined }) {
  if (!url) return <Dash />;
  return (
    <span onClick={stop} className="block max-w-56 truncate">
      <ExternalAnchor href={url}>{url.replace(/^https?:\/\//, '').replace(/\/$/, '')}</ExternalAnchor>
    </span>
  );
}

export function MoneyCell({
  value,
  currency,
  compact,
}: {
  value: number | null;
  currency: string;
  compact?: boolean;
}) {
  if (value === null) return <Dash />;
  return (
    <span className="font-mono text-[13px] tabular text-fg">{formatCurrency(value, currency, compact)}</span>
  );
}

/** A lead score out of 100 as a small meter. */
export function ScoreCell({ score }: { score: number }) {
  const pct = Math.max(0, Math.min(100, score));
  const tone = pct >= 70 ? 'bg-success' : pct >= 40 ? 'bg-warning' : 'bg-fg-subtle';
  return (
    <span className="inline-flex items-center justify-end gap-2" title={`Score ${score} of 100`}>
      <span className="h-1.5 w-12 overflow-hidden rounded-full bg-surface-3" aria-hidden>
        <span className={cn('block h-full rounded-full', tone)} style={{ width: `${pct}%` }} />
      </span>
      <span className="w-6 text-right font-mono text-[13px] tabular text-fg">{score}</span>
    </span>
  );
}
