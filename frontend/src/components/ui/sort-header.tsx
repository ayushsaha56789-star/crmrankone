import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface SortableColumn {
  key: string;
  label: string;
  /** API sort field; omit for a plain header. */
  sort?: string;
  /** Direction of the first click (text columns read best A→Z, numbers and dates newest first). */
  firstDir?: 'asc' | 'desc';
  className?: string;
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
  const [field, dir] = sortBy.split(':');
  if (!column.sort) return <span>{column.label}</span>;
  const active = field === column.sort;
  const Icon = !active ? ArrowUpDown : dir === 'asc' ? ArrowUp : ArrowDown;
  const nextDir = active ? (dir === 'asc' ? 'desc' : 'asc') : (column.firstDir ?? 'desc');
  return (
    <button
      type="button"
      onClick={() => onSort(`${column.sort}:${nextDir}`)}
      className={cn(
        'group inline-flex items-center gap-1 hover:text-fg',
        active && 'text-fg',
        column.className?.includes('text-right') && 'flex-row-reverse',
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
