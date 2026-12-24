import type { RelatedRef } from '@rankone/shared';
import { CornerDownLeft, Plus, SlidersHorizontal } from 'lucide-react';
import { useState, type KeyboardEvent } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Kbd } from '@/components/ui/kbd';
import { Spinner } from '@/components/ui/spinner';
import { endOfLocalDay } from '@/lib/dates';
import { cn } from '@/lib/utils';
import { useCreateTask } from './api';
import { useTaskDialog } from './task-dialog-store';

/** Type a title, press Enter: a task due today, assigned to you. "Details" opens the full form. */
export function QuickAddTask({
  related,
  placeholder = 'Add a task for today…',
  className,
}: {
  related?: RelatedRef | null;
  placeholder?: string;
  className?: string;
}) {
  const [title, setTitle] = useState('');
  const create = useCreateTask();
  const openCreate = useTaskDialog((s) => s.openCreate);
  const trimmed = title.trim();

  const submit = () => {
    if (!trimmed || create.isPending) return;
    create.mutate(
      {
        title: trimmed,
        dueAt: endOfLocalDay().toISOString(),
        allDay: true,
        ...(related ? { related: { type: related.type, id: related.id } } : {}),
      },
      {
        // Errors are toasted by the global mutation handler.
        onSuccess: () => {
          setTitle('');
          toast.success('Added to today');
        },
      },
    );
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submit();
    } else if (e.key === 'Escape') {
      setTitle('');
    }
  };

  return (
    <div
      className={cn(
        'group flex h-11 items-center gap-2 rounded-xl border border-border bg-surface px-3 shadow-soft transition-[border-color,box-shadow] focus-within:border-primary focus-within:ring-4 focus-within:ring-primary/15',
        className,
      )}
    >
      {create.isPending ? (
        <Spinner className="size-4 text-primary" />
      ) : (
        <Plus className="size-4 text-fg-subtle transition-colors group-focus-within:text-primary" />
      )}
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        aria-label="New task title"
        maxLength={200}
        className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-fg-subtle"
      />
      {trimmed && (
        <span className="hidden items-center gap-1 text-[11px] text-fg-subtle sm:flex">
          <Kbd>
            <CornerDownLeft className="size-3" />
          </Kbd>
          to add
        </span>
      )}
      <Button
        variant="ghost"
        size="xs"
        leftIcon={<SlidersHorizontal className="size-3.5" />}
        onClick={() => {
          openCreate({
            title: trimmed,
            related: related ?? null,
            dueAt: endOfLocalDay().toISOString(),
            allDay: true,
          });
          setTitle('');
        }}
      >
        Details
      </Button>
    </div>
  );
}
