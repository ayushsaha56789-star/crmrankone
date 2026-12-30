import { DATA_RESOURCE_LABELS, LIST_LAYOUT_MAX_COLUMNS, type DataResource } from '@rankone/shared';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Columns3,
  GripVertical,
  Lock,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { AnimatePresence, motion, Reorder, useDragControls } from 'motion/react';
import { useMemo, useState, type KeyboardEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/menu';
import { Spinner } from '@/components/ui/spinner';
import { useCustomFieldList } from '@/features/custom-fields/api';
import { CUSTOM_FIELD_TYPE_ICONS } from '@/features/custom-fields/meta';
import { cn } from '@/lib/utils';
import { useListColumns, useListLayout, useListLayoutEditor, type LayoutSaveState } from './api';
import {
  columnChoices,
  isDefaultColumns,
  moveColumn,
  reorderColumns,
  searchChoices,
  toggleColumn,
  type ColumnChoice,
} from './columns';

/** Show the search box once a list has this many columns to pick from. */
const SEARCH_FROM = 12;

function CustomTag() {
  return (
    <span className="shrink-0 rounded-md bg-primary-soft px-1.5 text-[10px] leading-[18px] font-medium text-primary">
      Custom
    </span>
  );
}

function ColumnLabel({ choice }: { choice: ColumnChoice }) {
  const Icon = choice.field ? CUSTOM_FIELD_TYPE_ICONS[choice.field.type] : null;
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2">
      {Icon && <Icon className="size-3.5 shrink-0 text-fg-subtle" aria-hidden />}
      <span className="truncate">{choice.label}</span>
      {choice.custom && <CustomTag />}
    </span>
  );
}

const rowClass =
  'group/row flex h-9 items-center gap-2 rounded-lg px-1.5 text-sm text-fg transition-colors hover:bg-surface-2';

/** A shown column: drag handle (arrow keys move it too), checkbox, label, up/down buttons. */
function ShownRow({
  choice,
  index,
  count,
  onHide,
  onMove,
}: {
  choice: ColumnChoice;
  index: number;
  count: number;
  onHide: () => void;
  onMove: (offset: number) => void;
}) {
  const controls = useDragControls();
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      onMove(e.key === 'ArrowUp' ? -1 : 1);
    }
  };
  return (
    <Reorder.Item
      value={choice.key}
      dragListener={false}
      dragControls={controls}
      className={cn(rowClass, 'relative bg-surface')}
      whileDrag={{ scale: 1.02, boxShadow: '0 8px 24px -8px rgb(0 0 0 / 0.25)', zIndex: 2 }}
      transition={{ type: 'spring', stiffness: 600, damping: 40 }}
    >
      <button
        type="button"
        aria-label={`Move ${choice.label}. Position ${index + 1} of ${count}. Use the arrow keys to move it.`}
        onPointerDown={(e) => {
          e.preventDefault();
          controls.start(e);
        }}
        onKeyDown={onKeyDown}
        className="flex h-7 w-5 shrink-0 cursor-grab touch-none items-center justify-center rounded text-fg-subtle outline-none hover:text-fg focus-visible:ring-2 focus-visible:ring-primary/40 active:cursor-grabbing"
      >
        <GripVertical className="size-4" />
      </button>
      <Checkbox checked onCheckedChange={onHide} label={`Show ${choice.label}`} />
      <ColumnLabel choice={choice} />
      <span className="flex shrink-0 items-center opacity-100 transition-opacity sm:opacity-0 sm:group-focus-within/row:opacity-100 sm:group-hover/row:opacity-100">
        <Button
          variant="ghost"
          size="icon-xs"
          className="size-6"
          aria-label={`Move ${choice.label} up`}
          disabled={index === 0}
          onClick={() => onMove(-1)}
        >
          <ChevronUp className="size-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          className="size-6"
          aria-label={`Move ${choice.label} down`}
          disabled={index === count - 1}
          onClick={() => onMove(1)}
        >
          <ChevronDown className="size-3.5" />
        </Button>
      </span>
    </Reorder.Item>
  );
}

function LockedRow({ choice }: { choice: ColumnChoice }) {
  return (
    <li className={cn(rowClass, 'hover:bg-transparent')} title="This column is always shown first">
      <span className="flex h-7 w-5 shrink-0 items-center justify-center text-fg-subtle" aria-hidden>
        <Lock className="size-3.5" />
      </span>
      <Checkbox
        checked
        disabled
        onCheckedChange={() => undefined}
        label={`${choice.label} is always shown`}
      />
      <ColumnLabel choice={choice} />
      <span className="shrink-0 pr-1 text-[11px] text-fg-subtle">Always</span>
    </li>
  );
}

function ToggleRow({
  choice,
  shown,
  disabled,
  onToggle,
}: {
  choice: ColumnChoice;
  shown: boolean;
  disabled: boolean;
  onToggle: (shown: boolean) => void;
}) {
  return (
    <motion.li layout="position" transition={{ duration: 0.18 }}>
      <label className={cn(rowClass, 'cursor-pointer', disabled && 'cursor-not-allowed opacity-60')}>
        <span className="w-5 shrink-0" aria-hidden />
        <Checkbox
          checked={shown}
          disabled={disabled || choice.locked}
          onCheckedChange={onToggle}
          label={`Show ${choice.label}`}
        />
        <ColumnLabel choice={choice} />
      </label>
    </motion.li>
  );
}

function SaveStatus({ state }: { state: LayoutSaveState }) {
  return (
    <span className="flex h-5 items-center text-[11px] text-fg-subtle" aria-live="polite">
      <AnimatePresence mode="wait" initial={false}>
        {state === 'saving' && (
          <motion.span
            key="saving"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="flex items-center gap-1.5"
          >
            <Spinner className="size-3" /> Saving
          </motion.span>
        )}
        {state === 'saved' && (
          <motion.span
            key="saved"
            initial={{ opacity: 0, y: 2 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="flex items-center gap-1 text-success"
          >
            <Check className="size-3" /> Saved
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  );
}

const SectionTitle = ({ children }: { children: string }) => (
  <p className="px-2 pt-2 pb-1 text-[11px] font-medium text-fg-subtle">{children}</p>
);

/**
 * "Columns" for a list toolbar: pick which columns the table shows and in
 * what order. Changes show straight away and are saved for this person
 * (debounced, rolled back if the save fails).
 */
export function ColumnsMenu({ resource, className }: { resource: DataResource; className?: string }) {
  const fields = useCustomFieldList(resource);
  const { columns } = useListColumns(resource);
  const saved = useListLayout(resource).data?.columns ?? null;
  const editor = useListLayoutEditor(resource);
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState('');
  const [announcement, setAnnouncement] = useState('');

  const choices = useMemo(() => columnChoices(resource, fields), [resource, fields]);
  const byKey = useMemo(() => new Map(choices.map((c) => [c.key, c])), [choices]);
  const visible = columns.map((c) => c.key);
  const locked = choices.filter((c) => c.locked);
  const movable = visible.filter((k) => byKey.has(k) && !byKey.get(k)!.locked);
  const hidden = choices.filter((c) => !visible.includes(c.key));
  const isDefault = isDefaultColumns(resource, visible, fields);
  const atCap = visible.length >= LIST_LAYOUT_MAX_COLUMNS;
  const searching = term.trim() !== '';
  const results = searchChoices(choices, term);
  const plural = DATA_RESOURCE_LABELS[resource].plural;

  const toggle = (key: string, shown: boolean) => {
    editor.setColumns(toggleColumn(resource, visible, key, shown));
    setAnnouncement(`${byKey.get(key)?.label ?? key} ${shown ? 'shown' : 'hidden'}`);
  };
  const move = (key: string, offset: number) => {
    const next = moveColumn(resource, visible, key, offset);
    editor.setColumns(next);
    const position = next.filter((k) => !byKey.get(k)?.locked).indexOf(key) + 1;
    setAnnouncement(`${byKey.get(key)?.label ?? key} moved to position ${position} of ${movable.length}`);
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          editor.flush();
          setTerm('');
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button
          variant="secondary"
          size="sm"
          className={cn('relative', className)}
          leftIcon={<Columns3 className="size-3.5" />}
          aria-label={`Columns: ${visible.length} shown`}
        >
          Columns
          {!isDefault && (
            <span
              className="absolute -top-1 -right-1 size-2 rounded-full bg-primary ring-2 ring-surface"
              aria-hidden
            />
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        collisionPadding={12}
        className="flex max-h-[min(36rem,calc(var(--radix-popover-content-available-height)-0.5rem))] w-[min(22rem,calc(100vw-1.5rem))] flex-col p-0"
        aria-label={`Columns for ${plural}`}
      >
        <div className="flex items-start justify-between gap-3 border-b border-border px-3.5 pt-3 pb-2.5">
          <div>
            <p className="text-sm font-semibold tracking-tight">Columns</p>
            <p className="text-xs text-fg-subtle tabular">
              {visible.length} of {choices.length} shown · just for you
            </p>
          </div>
          <SaveStatus state={editor.state} />
        </div>

        {choices.length >= SEARCH_FROM && (
          <div className="border-b border-border p-2">
            <Input
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              placeholder="Search columns…"
              aria-label="Search columns"
              leftIcon={<Search />}
              className="h-8"
              rightSlot={
                term ? (
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label="Clear search"
                    onClick={() => setTerm('')}
                  >
                    <X className="size-3.5" />
                  </Button>
                ) : undefined
              }
            />
          </div>
        )}

        <motion.div layoutScroll className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1.5">
          {searching ? (
            <ul aria-label="Matching columns">
              {results.map((c) => (
                <ToggleRow
                  key={c.key}
                  choice={c}
                  shown={visible.includes(c.key)}
                  disabled={!visible.includes(c.key) && atCap}
                  onToggle={(shown) => toggle(c.key, shown)}
                />
              ))}
              {results.length === 0 && (
                <li className="px-3 py-6 text-center text-xs text-fg-subtle">
                  No columns match “{term.trim()}”
                </li>
              )}
            </ul>
          ) : (
            <>
              <SectionTitle>Shown · drag to reorder</SectionTitle>
              <ul aria-label="Locked columns">
                {locked.map((c) => (
                  <LockedRow key={c.key} choice={c} />
                ))}
              </ul>
              <Reorder.Group
                axis="y"
                values={movable}
                onReorder={(order: string[]) => editor.setColumns(reorderColumns(resource, order))}
                className="flex flex-col"
                aria-label="Shown columns"
              >
                {movable.map((key, i) => (
                  <ShownRow
                    key={key}
                    choice={byKey.get(key)!}
                    index={i}
                    count={movable.length}
                    onHide={() => toggle(key, false)}
                    onMove={(offset) => move(key, offset)}
                  />
                ))}
              </Reorder.Group>
              {hidden.length > 0 && (
                <>
                  <SectionTitle>Hidden</SectionTitle>
                  <ul aria-label="Hidden columns">
                    {hidden.map((c) => (
                      <ToggleRow
                        key={c.key}
                        choice={c}
                        shown={false}
                        disabled={atCap}
                        onToggle={(shown) => toggle(c.key, shown)}
                      />
                    ))}
                  </ul>
                </>
              )}
            </>
          )}
        </motion.div>

        <div className="flex items-center justify-between gap-2 border-t border-border px-2 py-2">
          <Button
            variant="ghost"
            size="xs"
            leftIcon={<RotateCcw className="size-3.5" />}
            disabled={saved === null}
            onClick={() => {
              editor.reset();
              setAnnouncement('Columns reset to the default');
            }}
          >
            Reset to default
          </Button>
          <Button variant="secondary" size="xs" onClick={() => setOpen(false)}>
            Done
          </Button>
        </div>
        <p className="sr-only" aria-live="polite">
          {announcement}
        </p>
      </PopoverContent>
    </Popover>
  );
}
