import type { CustomFieldValues, DataResource } from '@rankone/shared';
import { motion } from 'motion/react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { Checkbox } from '@/components/ui/checkbox';
import { Skeleton } from '@/components/ui/skeleton';
import { ariaSort, SortHeader } from '@/components/ui/sort-header';
import { CustomFieldValue } from '@/features/custom-fields/CustomFieldValue';
import { cn } from '@/lib/utils';
import { useListColumns } from './api';
import type { ResolvedColumn } from './columns';

/** How one built-in column renders. */
export interface CellDef<T> {
  render: (record: T) => ReactNode;
  /** Extra classes for the column's header and cells (widths, wrapping). */
  className?: string;
}

interface TableRecord {
  id: string;
  /** Older API versions may leave it out. */
  customFields?: CustomFieldValues;
}

export interface RecordTableProps<T extends TableRecord> {
  resource: DataResource;
  records: readonly T[];
  loading: boolean;
  fetching: boolean;
  sortBy: string;
  onSort: (sortBy: string) => void;
  /** Renderers for the built-in columns, by column key. Custom fields render themselves. */
  cells: Record<string, CellDef<T>>;
  /** Placeholder for the name column while loading. */
  nameSkeleton: ReactNode;
  href: (record: T) => string;
  /** The record's name, for screen-reader labels. */
  name: (record: T) => string;
  /** Row checkboxes, when the person can act on several records at once. */
  selection?: {
    selected: Set<string>;
    onChange: (next: Set<string>) => void;
    allLabel: string;
  };
  /** The row's action menu (or nothing). */
  actions: (record: T) => ReactNode;
}

/**
 * Which sides of a sideways-scrolling box have more to see, so the table can
 * fade those edges as a hint.
 */
function useScrollEdges() {
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const left = el.scrollLeft > 1;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setEdges((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => observer.disconnect();
  }, [measure]);
  return { ref, edges, onScroll: measure };
}

const columnClass = (column: ResolvedColumn, cell: CellDef<unknown> | undefined) =>
  cn(column.align === 'right' && 'text-right', !column.field && cell?.className);

/**
 * The table behind the lead, company and contact lists. It renders the
 * person's columns in their order (built-ins via `cells`, custom fields via
 * CustomFieldValue), scrolls sideways inside its card when they don't fit,
 * and keeps the same columns for the loading skeleton.
 */
export function RecordTable<T extends TableRecord>({
  resource,
  records,
  loading,
  fetching,
  sortBy,
  onSort,
  cells,
  nameSkeleton,
  href,
  name,
  selection,
  actions,
}: RecordTableProps<T>) {
  const navigate = useNavigate();
  const { columns, ready } = useListColumns(resource);
  const { ref: scrollRef, edges, onScroll } = useScrollEdges();
  const showSkeleton = loading || !ready;

  const allSelected = selection
    ? records.length > 0 && records.every((r) => selection.selected.has(r.id))
    : false;
  const someSelected = selection ? !allSelected && records.some((r) => selection.selected.has(r.id)) : false;
  const toggleAll = () => {
    if (!selection) return;
    const next = new Set(selection.selected);
    if (allSelected) records.forEach((r) => next.delete(r.id));
    else records.forEach((r) => next.add(r.id));
    selection.onChange(next);
  };
  const toggle = (id: string) => {
    if (!selection) return;
    const next = new Set(selection.selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    selection.onChange(next);
  };

  // With no checkbox column, the first data column takes the card's left padding.
  const edge = (i: number) => (i === 0 && !selection ? 'pl-4' : '');

  return (
    <div className="relative">
      <div
        aria-hidden
        className={cn(
          'pointer-events-none absolute inset-y-0 left-0 z-[1] w-6 bg-gradient-to-r from-surface to-transparent transition-opacity duration-200',
          edges.left ? 'opacity-100' : 'opacity-0',
        )}
      />
      <div
        aria-hidden
        className={cn(
          'pointer-events-none absolute inset-y-0 right-0 z-[1] w-8 bg-gradient-to-l from-surface to-transparent transition-opacity duration-200',
          edges.right ? 'opacity-100' : 'opacity-0',
        )}
      />
      <div ref={scrollRef} onScroll={onScroll} className="relative overflow-x-auto">
        {fetching && !showSkeleton && (
          <motion.div
            className="absolute inset-x-0 top-0 z-10 h-0.5 origin-left bg-primary"
            initial={{ scaleX: 0 }}
            animate={{ scaleX: [0, 0.7, 0.9] }}
            transition={{ duration: 1.2, ease: 'easeOut' }}
          />
        )}
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs font-medium text-fg-subtle">
              {selection && (
                <th className="w-10 py-2.5 pl-4">
                  <Checkbox
                    checked={allSelected ? true : someSelected ? 'indeterminate' : false}
                    onCheckedChange={toggleAll}
                    label={selection.allLabel}
                    disabled={records.length === 0}
                  />
                </th>
              )}
              {columns.map((c, i) => (
                <th
                  key={c.key}
                  scope="col"
                  aria-sort={ariaSort(c, sortBy)}
                  className={cn(
                    'px-3 py-2.5 font-medium whitespace-nowrap',
                    edge(i),
                    columnClass(c, cells[c.key] as CellDef<unknown> | undefined),
                  )}
                >
                  <SortHeader column={c} sortBy={sortBy} onSort={onSort} />
                </th>
              ))}
              <th className="w-12 pr-4">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {showSkeleton
              ? Array.from({ length: 8 }, (_, row) => (
                  <tr key={row} className="border-b border-border/70">
                    {selection && (
                      <td className="py-3 pl-4">
                        <Skeleton className="size-4" />
                      </td>
                    )}
                    {columns.map((c, i) => (
                      <td key={c.key} className={cn('px-3 py-3', edge(i))}>
                        {c.locked ? (
                          nameSkeleton
                        ) : (
                          <Skeleton className={cn('h-3', c.align === 'right' ? 'ml-auto w-14' : 'w-20')} />
                        )}
                      </td>
                    ))}
                    <td />
                  </tr>
                ))
              : records.map((record, row) => {
                  const isSelected = selection?.selected.has(record.id) ?? false;
                  return (
                    <motion.tr
                      key={record.id}
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: Math.min(row * 0.018, 0.3), duration: 0.2 }}
                      onClick={() => navigate(href(record))}
                      className={cn(
                        'group cursor-pointer border-b border-border/70 transition-colors hover:bg-surface-2/60',
                        isSelected && 'bg-primary-soft/50 hover:bg-primary-soft/70',
                      )}
                    >
                      {selection && (
                        <td className="py-2.5 pl-4" onClick={(e) => e.stopPropagation()}>
                          <Checkbox
                            checked={isSelected}
                            onCheckedChange={() => toggle(record.id)}
                            label={`Select ${name(record)}`}
                          />
                        </td>
                      )}
                      {columns.map((c, i) => {
                        const cell = cells[c.key];
                        return (
                          <td
                            key={c.key}
                            className={cn(
                              'px-3 py-2.5',
                              edge(i),
                              columnClass(c, cell as CellDef<unknown> | undefined),
                            )}
                          >
                            {c.field ? (
                              <div className={cn('max-w-64', c.align === 'right' && 'ml-auto w-fit')}>
                                <CustomFieldValue
                                  field={c.field}
                                  value={record.customFields?.[c.field.key]}
                                  compact
                                />
                              </div>
                            ) : (
                              cell?.render(record)
                            )}
                          </td>
                        );
                      })}
                      <td className="pr-4 text-right" onClick={(e) => e.stopPropagation()}>
                        {actions(record)}
                      </td>
                    </motion.tr>
                  );
                })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
