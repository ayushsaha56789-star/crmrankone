import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface SortableColumn {
  key: string;
  label: string;
  /** API sort field (`createdAt`, `cf.budget`); omit for a plain header. */
  sort?: string;
  /** Direction of the first click (text columns read best A→Z, numbers and dates newest first). */
  firstDir?: 'asc' | 'desc';
  /** Right-aligned columns put the arrow before the label. */
  align?: 'left' | 'right';
  className?: string;
}

/** Splits `field:dir`. Custom field sorts contain a dot, never a colon, so the last colon splits. */
function splitSort(sortBy: string): [string, string] {
  const at = sortBy.lastIndexOf(':');
  return at === -1 ? [sortBy, ''] : [sortBy.slice(0, at), sortBy.slice(at + 1)];
}

/** The `aria-sort` value for a column's header cell. */
export function ariaSort(column: SortableColumn, sortBy: string): 'ascending' | 'descending' | undefined {
  const [field, dir] = splitSort(sortBy);
  if (!column.sort || field !== column.sort) return undefined;
  return dir === 'asc' ? 'ascending' : 'descending';
}

/** Clickable table header cycling `field:asc` / `field:desc`, with an arrow for the active column. */
export function SortHeader({
  column,
  sortBy,
  onSort,
}: {
  column: SortableColumn;
  sortBy: string;
  onSort: (sortBy: string) => void;
}) {
  const [field, dir] = splitSort(sortBy);
  if (!column.sort) return <span>{column.label}</span>;
  const active = field === column.sort;
  const Icon = !active ? ArrowUpDown : dir === 'asc' ? ArrowUp : ArrowDown;
  const nextDir = active ? (dir === 'asc' ? 'desc' : 'asc') : (column.firstDir ?? 'desc');
  const right = column.align === 'right' || column.className?.includes('text-right');
  return (
    <button
      type="button"
      onClick={() => onSort(`${column.sort}:${nextDir}`)}
      className={cn(
        'group inline-flex items-center gap-1 hover:text-fg',
        active && 'text-fg',
        right && 'flex-row-reverse',
      )}
      aria-label={`Sort by ${column.label}`}
    >
      {column.label}
      <Icon
        className={cn(
          'size-3 transition-opacity',
          active ? 'opacity-100' : 'opacity-0 group-hover:opacity-60',
        )}
      />
    </button>
  );
}
