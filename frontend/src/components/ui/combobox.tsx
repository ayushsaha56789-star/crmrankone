import * as RadixPopover from '@radix-ui/react-popover';
import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Input } from './input';
import { PopoverAnchor } from './menu';
import { Spinner } from './spinner';

export interface ComboOption {
  key: string;
  label: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  /** Visually separates actions like "Create …" from results. */
  action?: boolean;
  onSelect: () => void;
}

export interface ComboGroup {
  key: string;
  heading?: string;
  options: ComboOption[];
}

interface ComboboxProps {
  id: string;
  value: string;
  onValueChange: (value: string) => void;
  groups: ComboGroup[];
  loading?: boolean;
  placeholder?: string;
  invalid?: boolean;
  leftIcon?: ReactNode;
  rightSlot?: ReactNode;
  emptyText?: ReactNode;
  /** Only open the list once this many characters are typed (0 = open on focus). */
  minChars?: number;
  autoFocus?: boolean;
  className?: string;
  'aria-label'?: string;
}

/**
 * Text input with a suggestion list (WAI-ARIA combobox pattern). Focus stays in
 * the input; arrows move the highlight, Enter picks, Esc closes.
 */
export function Combobox({
  id,
  value,
  onValueChange,
  groups,
  loading,
  placeholder,
  invalid,
  leftIcon,
  rightSlot,
  emptyText = 'No matches',
  minChars = 0,
  autoFocus,
  className,
  'aria-label': ariaLabel,
}: ComboboxProps) {
  const listId = useId();
  const anchorRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const options = groups.flatMap((g) => g.options);
  const ready = value.trim().length >= minChars;
  const visible = open && ready;
  const activeIndex = Math.min(active, Math.max(options.length - 1, 0));

  const pick = (option: ComboOption | undefined) => {
    if (!option) return;
    option.onSelect();
    setOpen(false);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      const delta = e.key === 'ArrowDown' ? 1 : -1;
      setActive((i) => (options.length ? (i + delta + options.length) % options.length : 0));
    } else if (e.key === 'Enter' && visible && options.length) {
      e.preventDefault();
      pick(options[activeIndex]);
    } else if (e.key === 'Escape' && visible) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  };

  // Flat index of each group's first option (for aria-activedescendant and highlighting).
  const starts = groups.reduce<number[]>(
    (acc, g, i) => [...acc, i === 0 ? 0 : acc[i - 1]! + (groups[i - 1]?.options.length ?? 0)],
    [],
  );

  return (
    <RadixPopover.Root open={visible} onOpenChange={setOpen} modal={false}>
      <PopoverAnchor asChild>
        <div ref={anchorRef} className={className}>
          <Input
            id={id}
            role="combobox"
            aria-expanded={visible}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={visible && options.length ? `${listId}-${activeIndex}` : undefined}
            aria-invalid={invalid || undefined}
            aria-label={ariaLabel}
            autoComplete="off"
            autoFocus={autoFocus}
            value={value}
            placeholder={placeholder}
            leftIcon={leftIcon}
            rightSlot={loading ? <Spinner className="mr-2 size-3.5 text-fg-subtle" /> : rightSlot}
            onChange={(e) => {
              onValueChange(e.target.value);
              setActive(0);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onClick={() => setOpen(true)}
            onKeyDown={onKeyDown}
          />
        </div>
      </PopoverAnchor>
      <RadixPopover.Portal>
        <RadixPopover.Content
          align="start"
          sideOffset={6}
          onOpenAutoFocus={(e) => e.preventDefault()}
          onCloseAutoFocus={(e) => e.preventDefault()}
          onInteractOutside={(e) => {
            if (anchorRef.current?.contains(e.target as Node)) e.preventDefault();
          }}
          className="z-[60] w-[var(--radix-popover-trigger-width)] min-w-56 overflow-hidden rounded-xl border border-border bg-surface p-1 shadow-pop outline-none animate-pop-in"
        >
          <div id={listId} role="listbox" className="max-h-72 overflow-y-auto">
            {options.length === 0 ? (
              <p className="px-3 py-4 text-center text-xs text-fg-subtle">
                {loading ? 'Searching…' : emptyText}
              </p>
            ) : (
              groups.map((group, g) =>
                group.options.length === 0 ? null : (
                  <div key={group.key} role="group" aria-label={group.heading}>
                    {group.heading && (
                      <p className="px-2 pt-2 pb-1 text-[11px] font-medium text-fg-subtle">{group.heading}</p>
                    )}
                    {group.options.map((option, o) => {
                      const i = (starts[g] ?? 0) + o;
                      const highlighted = i === activeIndex;
                      return (
                        <div
                          key={option.key}
                          id={`${listId}-${i}`}
                          role="option"
                          aria-selected={highlighted}
                          onMouseEnter={() => setActive(i)}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => pick(option)}
                          className={cn(
                            'flex min-h-9 cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm',
                            highlighted ? 'bg-surface-2 text-fg' : 'text-fg-muted',
                            option.action && 'text-primary',
                          )}
                        >
                          {option.icon && (
                            <span className="flex shrink-0 items-center [&_svg]:size-4">{option.icon}</span>
                          )}
                          <span className="min-w-0 flex-1">
                            <span className="block truncate">{option.label}</span>
                            {option.description && (
                              <span className="block truncate text-xs text-fg-subtle">
                                {option.description}
                              </span>
                            )}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                ),
              )
            )}
          </div>
        </RadixPopover.Content>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  );
}
