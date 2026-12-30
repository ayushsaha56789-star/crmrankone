import type { CustomFieldDTO, CustomFieldOption, CustomFieldValue as Value } from '@rankone/shared';
import { Check, Minus } from 'lucide-react';
import type { MouseEvent } from 'react';
import { ExternalAnchor } from '@/components/ui/detail';
import { useCurrency } from '@/features/leads/hooks';
import { cn, formatCurrency, formatNumber } from '@/lib/utils';

const dateFmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

/** "2026-03-12" -> "Mar 12, 2026", read as a local calendar date (no time-zone shift). */
export function formatFieldDate(value: string): string {
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? value : dateFmt.format(date);
}

const stop = (e: MouseEvent) => e.stopPropagation();

/** A coloured pill for a dropdown option (unknown keys, e.g. a removed option, render greyed). */
export function OptionPill({
  option,
  fallback,
}: {
  option: CustomFieldOption | undefined;
  fallback?: string;
}) {
  const color = option?.color ?? '#8a8a9b';
  return (
    <span
      className="inline-flex h-6 max-w-full items-center gap-1.5 rounded-full px-2.5 text-xs font-medium whitespace-nowrap"
      style={{ backgroundColor: `${color}1f` }}
    >
      <span className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: color }} aria-hidden />
      <span className="truncate text-fg">{option?.label ?? fallback ?? '—'}</span>
    </span>
  );
}

/**
 * Renders a stored custom field value for display. `compact` keeps it on one
 * line for table cells (long text truncates, multi-select shows the first two).
 * Links stop click propagation so they work inside clickable table rows.
 */
export function CustomFieldValue({
  field,
  value,
  compact = false,
  className,
}: {
  field: Pick<CustomFieldDTO, 'type' | 'options'>;
  value: Value | null | undefined;
  compact?: boolean;
  className?: string;
}) {
  const currency = useCurrency();
  const empty = <span className={cn('text-fg-subtle', className)}>—</span>;
  if (value === undefined || value === null || value === '') return empty;
  const option = (key: string) => field.options.find((o) => o.key === key);

  switch (field.type) {
    case 'text':
    case 'textarea':
      return (
        <span
          className={cn(
            compact ? 'block truncate' : field.type === 'textarea' && 'whitespace-pre-wrap',
            className,
          )}
          title={compact ? String(value) : undefined}
        >
          {String(value)}
        </span>
      );
    case 'number':
      return (
        <span className={cn('font-mono text-[13px] tabular', className)}>
          {typeof value === 'number' ? formatNumber(value) : String(value)}
        </span>
      );
    case 'currency':
      return (
        <span className={cn('font-mono text-[13px] tabular', className)}>
          {typeof value === 'number' ? formatCurrency(value, currency) : String(value)}
        </span>
      );
    case 'date':
      return <span className={cn('whitespace-nowrap', className)}>{formatFieldDate(String(value))}</span>;
    case 'checkbox':
      return value === true ? (
        <span className={cn('inline-flex items-center gap-1 text-success', className)}>
          <Check className="size-3.5" aria-hidden /> Yes
        </span>
      ) : (
        <span className={cn('inline-flex items-center gap-1 text-fg-subtle', className)}>
          <Minus className="size-3.5" aria-hidden /> No
        </span>
      );
    case 'select':
      return <OptionPill option={option(String(value))} fallback={String(value)} />;
    case 'multiselect': {
      const keys = Array.isArray(value) ? value : [String(value)];
      const shown = compact ? keys.slice(0, 2) : keys;
      const more = keys.length - shown.length;
      return (
        <span className={cn('flex gap-1', compact ? 'flex-nowrap' : 'flex-wrap', className)}>
          {shown.map((k) => (
            <OptionPill key={k} option={option(k)} fallback={k} />
          ))}
          {more > 0 && (
            <span className="inline-flex h-6 items-center rounded-full bg-surface-2 px-2 text-xs text-fg-muted">
              +{more}
            </span>
          )}
        </span>
      );
    }
    case 'url': {
      const href = String(value);
      return (
        <span onClick={stop} className={cn(compact && 'block truncate', className)}>
          <ExternalAnchor href={href}>{href.replace(/^https?:\/\//, '').replace(/\/$/, '')}</ExternalAnchor>
        </span>
      );
    }
    case 'email':
      return (
        <a
          href={`mailto:${String(value)}`}
          onClick={stop}
          className={cn('text-primary hover:underline', compact && 'block truncate', className)}
        >
          {String(value)}
        </a>
      );
    case 'phone':
      return (
        <a
          href={`tel:${String(value).replace(/[^\d+]/g, '')}`}
          onClick={stop}
          className={cn('whitespace-nowrap hover:text-primary', className)}
        >
          {String(value)}
        </a>
      );
  }
}
