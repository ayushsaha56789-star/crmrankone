import { CUSTOM_FIELD_MAX_OPTIONS, CUSTOM_FIELD_OPTION_COLORS } from '@rankone/shared';
import { Check, GripVertical, Plus, TriangleAlert, X } from 'lucide-react';
import { AnimatePresence, motion, Reorder, useDragControls } from 'motion/react';
import { useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/menu';
import { cn } from '@/lib/utils';
import { OPTION_COLOR_NAMES } from './meta';

/** An option row being edited. `key` is set for options that already exist (kept on save). */
export interface OptionDraft {
  uid: string;
  key?: string;
  label: string;
  color: string;
}

let uidCounter = 0;
export const optionUid = () => `o${++uidCounter}`;

/** The first palette colour no option uses yet (cycling once all are taken). */
export function nextOptionColor(options: readonly Pick<OptionDraft, 'color'>[]): string {
  const used = new Set(options.map((o) => o.color.toLowerCase()));
  return (
    CUSTOM_FIELD_OPTION_COLORS.find((c) => !used.has(c)) ??
    CUSTOM_FIELD_OPTION_COLORS[options.length % CUSTOM_FIELD_OPTION_COLORS.length]!
  );
}

function ColorSwatch({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (c: string) => void;
  label: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`Colour for ${label}: ${OPTION_COLOR_NAMES[value] ?? value}`}
          className="flex size-8 shrink-0 items-center justify-center rounded-lg transition hover:bg-surface-2"
        >
          <span
            className="size-4 rounded-full ring-2 ring-surface ring-offset-1 ring-offset-border"
            style={{ backgroundColor: value }}
          />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-2" sideOffset={4}>
        <div role="radiogroup" aria-label="Option colour" className="grid grid-cols-6 gap-1.5">
          {CUSTOM_FIELD_OPTION_COLORS.map((c) => {
            const selected = c === value.toLowerCase();
            return (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={OPTION_COLOR_NAMES[c] ?? c}
                onClick={() => {
                  onChange(c);
                  setOpen(false);
                }}
                className="flex size-7 items-center justify-center rounded-full text-white transition hover:scale-110 focus-visible:outline-2 focus-visible:outline-offset-2"
                style={{ backgroundColor: c }}
              >
                {selected && <Check className="size-3.5" strokeWidth={3} />}
              </button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}

interface RowProps {
  option: OptionDraft;
  index: number;
  count: number;
  used: number;
  noun: (n: number) => string;
  error?: string;
  autoFocus: boolean;
  /** Moved with the keyboard: keep focus on the handle as the row changes place. */
  keepFocus: boolean;
  onChange: (patch: Partial<OptionDraft>) => void;
  onRemove: () => void;
  onMove: (delta: number) => void;
  onEnter: () => void;
  onPasteLines: (lines: string[]) => void;
}

function OptionRow({
  option,
  index,
  count,
  used,
  noun,
  error,
  autoFocus,
  keepFocus,
  onChange,
  onRemove,
  onMove,
  onEnter,
  onPasteLines,
}: RowProps) {
  const controls = useDragControls();
  const grip = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (keepFocus && document.activeElement !== grip.current) grip.current?.focus();
  }, [keepFocus, index]);
  const [confirming, setConfirming] = useState(false);
  const name = option.label.trim() || `Option ${index + 1}`;
  const inputId = `option-${option.uid}`;

  const onGripKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      onMove(e.key === 'ArrowUp' ? -1 : 1);
    }
  };

  const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const lines = e.clipboardData
      .getData('text')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length > 1) {
      e.preventDefault();
      onPasteLines(lines);
    }
  };

  return (
    <Reorder.Item
      as="li"
      value={option.uid}
      dragListener={false}
      dragControls={controls}
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.98 }}
      transition={{ type: 'spring', stiffness: 500, damping: 40 }}
      className="relative rounded-lg bg-surface"
    >
      <div className="flex items-center gap-1">
        <button
          ref={grip}
          type="button"
          onPointerDown={(e) => controls.start(e)}
          onKeyDown={onGripKey}
          aria-label={`Move ${name}. Use the up and down arrow keys.`}
          className="flex h-8 w-6 shrink-0 cursor-grab touch-none items-center justify-center rounded text-fg-subtle hover:text-fg active:cursor-grabbing"
        >
          <GripVertical className="size-4" />
        </button>
        <ColorSwatch value={option.color} label={name} onChange={(color) => onChange({ color })} />
        <Input
          id={inputId}
          value={option.label}
          autoFocus={autoFocus}
          maxLength={60}
          placeholder={`Option ${index + 1}`}
          aria-label={`Option ${index + 1} of ${count}`}
          aria-invalid={!!error || undefined}
          aria-describedby={error ? `${inputId}-error` : undefined}
          className="h-8 min-w-0 flex-1"
          onChange={(e) => onChange({ label: e.target.value })}
          onPaste={onPaste}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              onEnter();
            }
          }}
        />
        {used > 0 && (
          <span
            className="hidden shrink-0 rounded-md bg-surface-2 px-1.5 py-0.5 text-[11px] text-fg-muted tabular sm:inline"
            title={`Used on ${used.toLocaleString()} ${noun(used)}`}
          >
            {used.toLocaleString()} {noun(used)}
          </span>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Remove ${name}`}
          onClick={() => (used > 0 ? setConfirming(true) : onRemove())}
        >
          <X className="size-4" />
        </Button>
      </div>
      <AnimatePresence initial={false}>
        {confirming && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div
              role="alert"
              className="mt-1.5 mb-1 ml-7 flex flex-col gap-2 rounded-lg bg-warning-soft px-3 py-2 text-xs text-fg sm:flex-row sm:items-center"
            >
              <span className="flex flex-1 items-start gap-1.5">
                <TriangleAlert className="mt-px size-3.5 shrink-0 text-warning" />
                <span>
                  <strong className="font-medium">{name}</strong> is set on {used.toLocaleString()}{' '}
                  {noun(used)}. Removing it clears it from them when you save.
                </span>
              </span>
              <span className="flex shrink-0 gap-1.5">
                <Button size="xs" variant="secondary" onClick={() => setConfirming(false)}>
                  Keep
                </Button>
                <Button size="xs" variant="danger" onClick={onRemove}>
                  Remove
                </Button>
              </span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      {error && (
        <p id={`${inputId}-error`} role="alert" className="mt-1 ml-[4.5rem] text-xs text-danger">
          {error}
        </p>
      )}
    </Reorder.Item>
  );
}

/**
 * Edits a dropdown's options: rename, recolour, drag (or arrow keys on the
 * handle) to reorder, add and remove. Removing an option records use asks first.
 */
export function OptionsEditor({
  options,
  onChange,
  usage,
  noun,
  errors,
  listError,
}: {
  options: OptionDraft[];
  onChange: (next: OptionDraft[]) => void;
  /** Records per option key (editing an existing field). */
  usage?: Record<string, number>;
  noun: (n: number) => string;
  /** Errors by option uid. */
  errors: Record<string, string>;
  listError?: string;
}) {
  const [focusUid, setFocusUid] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [keyboardMoved, setKeyboardMoved] = useState<string | null>(null);
  const full = options.length >= CUSTOM_FIELD_MAX_OPTIONS;

  const patch = (uid: string, p: Partial<OptionDraft>) =>
    onChange(options.map((o) => (o.uid === uid ? { ...o, ...p } : o)));

  const insertAfter = (index: number, labels: string[] = ['']) => {
    const room = CUSTOM_FIELD_MAX_OPTIONS - options.length;
    if (room <= 0) return;
    const added: OptionDraft[] = [];
    for (const label of labels.slice(0, room)) {
      added.push({ uid: optionUid(), label, color: nextOptionColor([...options, ...added]) });
    }
    onChange([...options.slice(0, index + 1), ...added, ...options.slice(index + 1)]);
    setFocusUid(added[added.length - 1]?.uid ?? null);
  };

  const move = (index: number, delta: number) => {
    const to = index + delta;
    if (to < 0 || to >= options.length) return;
    const next = [...options];
    const [item] = next.splice(index, 1);
    next.splice(to, 0, item!);
    onChange(next);
    setKeyboardMoved(item!.uid);
    setAnnouncement(`${item!.label || 'Option'} moved to position ${to + 1} of ${next.length}`);
  };

  return (
    <div className="space-y-2">
      <Reorder.Group
        as="ul"
        axis="y"
        values={options.map((o) => o.uid)}
        onReorder={(uids) => {
          const byUid = new Map(options.map((o) => [o.uid, o]));
          onChange(uids.map((u) => byUid.get(u)!).filter(Boolean));
        }}
        className="relative space-y-1"
      >
        <AnimatePresence initial={false} mode="popLayout">
          {options.map((o, i) => (
            <OptionRow
              key={o.uid}
              option={o}
              index={i}
              count={options.length}
              used={(o.key && usage?.[o.key]) || 0}
              noun={noun}
              error={errors[o.uid]}
              autoFocus={o.uid === focusUid}
              keepFocus={o.uid === keyboardMoved}
              onChange={(p) => patch(o.uid, p)}
              onRemove={() => onChange(options.filter((x) => x.uid !== o.uid))}
              onMove={(delta) => move(i, delta)}
              onEnter={() => insertAfter(i)}
              onPasteLines={(lines) => {
                if (o.label.trim() === '') {
                  const [first, ...rest] = lines;
                  const next = options.map((x) => (x.uid === o.uid ? { ...x, label: first! } : x));
                  const room = CUSTOM_FIELD_MAX_OPTIONS - next.length;
                  const added: OptionDraft[] = [];
                  for (const label of rest.slice(0, room)) {
                    added.push({ uid: optionUid(), label, color: nextOptionColor([...next, ...added]) });
                  }
                  onChange([...next.slice(0, i + 1), ...added, ...next.slice(i + 1)]);
                } else {
                  insertAfter(i, lines);
                }
              }}
            />
          ))}
        </AnimatePresence>
      </Reorder.Group>
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
      {listError && (
        <p role="alert" className="text-xs text-danger">
          {listError}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          size="sm"
          variant="ghost"
          leftIcon={<Plus className="size-4" />}
          onClick={() => insertAfter(options.length - 1)}
          disabled={full}
          className={cn('-ml-1 text-primary hover:text-primary')}
        >
          Add option
        </Button>
        <span className="text-[11px] text-fg-subtle">
          {full
            ? `Up to ${CUSTOM_FIELD_MAX_OPTIONS} options`
            : 'Enter adds the next one · paste a list to add several'}
        </span>
      </div>
    </div>
  );
}
