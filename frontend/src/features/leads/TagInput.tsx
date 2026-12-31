import { X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useId, useState, type KeyboardEvent } from 'react';
import { controlClasses } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { useLeadTags } from './api';

interface TagInputProps {
  value: string[];
  onChange: (tags: string[]) => void;
  id?: string;
  max?: number;
  invalid?: boolean;
  /** Tags to suggest; defaults to the tags in use on leads. */
  suggestions?: readonly string[];
}

/** Chips input: Enter or comma adds, Backspace removes the last tag, suggestions from tags in use. */
export function TagInput({ value, onChange, id, max = 20, invalid, suggestions: given }: TagInputProps) {
  const [draft, setDraft] = useState('');
  const [focused, setFocused] = useState(false);
  const listId = useId();
  const leadTags = useLeadTags(given === undefined);
  const allTags = given ?? leadTags.data ?? [];

  const add = (raw: string) => {
    const tag = raw.trim().toLowerCase().slice(0, 32);
    if (!tag || value.includes(tag) || value.length >= max || /[<>]/.test(tag)) return;
    onChange([...value, tag]);
    setDraft('');
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      add(draft);
    } else if (e.key === 'Backspace' && !draft && value.length) {
      onChange(value.slice(0, -1));
    }
  };

  const suggestions = allTags
    .filter((t) => !value.includes(t) && t.includes(draft.trim().toLowerCase()))
    .slice(0, 6);

  return (
    <div className="relative">
      <div
        className={cn(
          controlClasses,
          'flex min-h-9 flex-wrap items-center gap-1.5 px-2 py-1.5',
          focused && 'border-primary ring-4 ring-primary/15',
        )}
        aria-invalid={invalid || undefined}
      >
        <AnimatePresence initial={false}>
          {value.map((tag) => (
            <motion.span
              key={tag}
              layout
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.8 }}
              className="inline-flex h-6 items-center gap-1 rounded-md bg-primary-soft pr-1 pl-2 text-xs font-medium text-primary"
            >
              #{tag}
              <button
                type="button"
                aria-label={`Remove tag ${tag}`}
                className="rounded p-0.5 hover:bg-primary/15"
                onClick={() => onChange(value.filter((t) => t !== tag))}
              >
                <X className="size-3" />
              </button>
            </motion.span>
          ))}
        </AnimatePresence>
        <input
          id={id}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            if (draft) add(draft);
          }}
          placeholder={value.length ? '' : 'Add tags…'}
          aria-autocomplete="list"
          aria-controls={listId}
          className="h-6 min-w-24 flex-1 bg-transparent text-sm outline-none placeholder:text-fg-subtle"
        />
      </div>
      {focused && suggestions.length > 0 && (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-10 mt-1 w-full rounded-xl border border-border bg-surface p-1 shadow-pop animate-pop-in"
        >
          {suggestions.map((tag) => (
            <li key={tag} role="option" aria-selected={false}>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  add(tag);
                }}
                className="flex h-8 w-full items-center rounded-lg px-2 text-left text-sm hover:bg-surface-2"
              >
                #{tag}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
