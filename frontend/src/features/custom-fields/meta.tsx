import type { CustomFieldType, DataResource } from '@rankone/shared';
import {
  AlignLeft,
  AtSign,
  Calendar,
  CircleDollarSign,
  Hash,
  Link,
  ListChecks,
  Phone,
  SquareCheck,
  SquareChevronDown,
  Type,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';

export const CUSTOM_FIELD_TYPE_ICONS: Record<CustomFieldType, LucideIcon> = {
  text: Type,
  textarea: AlignLeft,
  number: Hash,
  currency: CircleDollarSign,
  date: Calendar,
  checkbox: SquareCheck,
  select: SquareChevronDown,
  multiselect: ListChecks,
  url: Link,
  email: AtSign,
  phone: Phone,
};

/** A small tile with the type's icon, used in the settings list and on record pages. */
export function FieldTypeIcon({ type, className }: { type: CustomFieldType; className?: string }) {
  const Icon = CUSTOM_FIELD_TYPE_ICONS[type];
  return (
    <span
      aria-hidden
      className={cn(
        'flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-fg-muted ring-1 ring-border [&_svg]:size-4',
        className,
      )}
    >
      <Icon />
    </span>
  );
}

/** Names for the option colour swatches (CUSTOM_FIELD_OPTION_COLORS), for screen readers. */
export const OPTION_COLOR_NAMES: Record<string, string> = {
  '#6366f1': 'Indigo',
  '#0ea5e9': 'Sky',
  '#14b8a6': 'Teal',
  '#10b981': 'Emerald',
  '#84cc16': 'Lime',
  '#f59e0b': 'Amber',
  '#f97316': 'Orange',
  '#ef4444': 'Red',
  '#ec4899': 'Pink',
  '#8b5cf6': 'Violet',
  '#64748b': 'Slate',
};

/** The record type an activity entry is about, for looking up its custom fields. */
export const ACTIVITY_RESOURCE: Record<string, DataResource | undefined> = {
  lead: 'leads',
  company: 'companies',
  contact: 'contacts',
  deal: 'deals',
};
