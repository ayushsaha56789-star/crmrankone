import type { DealBulkInput } from '@rankone/shared';
import { SquareKanban, Tag, Trash, UserRound, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  MenuTrigger,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/menu';
import { useOwnerOptions } from '@/features/settings/api';
import { usePermission } from '@/hooks/usePermission';
import { useBulkDeals, usePipelineIndex } from './api';

type BulkAction = DealBulkInput['action'];

const DONE: Record<BulkAction, string> = {
  delete: 'Deleted',
  assign: 'Reassigned',
  stage: 'Moved',
  addTags: 'Tagged',
  removeTags: 'Updated',
};

/** Floating action bar that springs up when deals are selected in the list. */
export function DealBulkBar({ selected, onClear }: { selected: Set<string>; onClear: () => void }) {
  const { pipelines } = usePipelineIndex();
  const owners = useOwnerOptions();
  const canDelete = usePermission('deals:manage');
  const bulk = useBulkDeals();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [tag, setTag] = useState('');
  const count = selected.size;
  const ids = [...selected];

  const run = (body: DealBulkInput) => {
    bulk.mutate(body, {
      onSuccess: (res) => {
        const n = body.action === 'stage' ? res.modified : res.modified || res.matched;
        const skipped = body.action === 'stage' ? res.matched - res.modified : 0;
        toast.success(
          `${DONE[body.action]} ${n} deal${n === 1 ? '' : 's'}${skipped > 0 ? ` · ${skipped} closed left as they are` : ''}`,
        );
        setConfirmDelete(false);
        setTag('');
        onClear();
      },
    });
  };

  return (
    <>
      <AnimatePresence>
        {count > 0 && (
          <motion.div
            role="toolbar"
            aria-label="Bulk actions"
            initial={{ y: 80, opacity: 0, scale: 0.96 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 80, opacity: 0, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 420, damping: 30 }}
            className="fixed inset-x-3 bottom-5 z-40 mx-auto flex max-w-max flex-wrap items-center justify-center gap-1 rounded-2xl border border-border bg-surface/95 p-1.5 shadow-pop backdrop-blur"
          >
            <span className="flex items-center gap-2 px-2.5 text-sm font-medium">
              <motion.span
                key={count}
                initial={{ scale: 1.4 }}
                animate={{ scale: 1 }}
                className="flex h-6 min-w-6 items-center justify-center rounded-full bg-primary px-1.5 text-xs text-white tabular"
              >
                {count}
              </motion.span>
              selected
            </span>
            <span className="mx-1 h-5 w-px bg-border" />

            <Menu>
              <MenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  leftIcon={<SquareKanban className="size-4" />}
                  disabled={bulk.isPending}
                >
                  Stage
                </Button>
              </MenuTrigger>
              <MenuContent align="center" side="top" className="max-h-80 overflow-y-auto">
                {pipelines.map((p, i) => (
                  <div key={p.id}>
                    {i > 0 && <MenuSeparator />}
                    <MenuLabel>{pipelines.length > 1 ? p.name : 'Move to'}</MenuLabel>
                    {p.stages.map((s) => (
                      <MenuItem
                        key={s.key}
                        onSelect={() => run({ action: 'stage', ids, pipelineId: p.id, stage: s.key })}
                      >
                        <span className="size-2 rounded-full" style={{ backgroundColor: s.color }} />{' '}
                        {s.label}
                      </MenuItem>
                    ))}
                  </div>
                ))}
              </MenuContent>
            </Menu>

            <Menu>
              <MenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  leftIcon={<UserRound className="size-4" />}
                  disabled={bulk.isPending}
                >
                  Assign
                </Button>
              </MenuTrigger>
              <MenuContent align="center" side="top" className="max-h-72 overflow-y-auto">
                <MenuLabel>Assign to</MenuLabel>
                {owners.map((o) => (
                  <MenuItem key={o.id} onSelect={() => run({ action: 'assign', ids, ownerId: o.id })}>
                    {o.fullName}
                  </MenuItem>
                ))}
                <MenuSeparator />
                <MenuItem onSelect={() => run({ action: 'assign', ids, ownerId: null })}>Unassign</MenuItem>
              </MenuContent>
            </Menu>

            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  leftIcon={<Tag className="size-4" />}
                  disabled={bulk.isPending}
                >
                  Tag
                </Button>
              </PopoverTrigger>
              <PopoverContent side="top" align="center" className="w-64">
                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const value = tag.trim().toLowerCase();
                    if (value) run({ action: 'addTags', ids, tags: [value] });
                  }}
                >
                  <Input
                    value={tag}
                    onChange={(e) => setTag(e.target.value)}
                    placeholder="Tag name"
                    maxLength={32}
                    autoFocus
                    aria-label="Tag to add"
                  />
                  <Button type="submit" size="md" disabled={!tag.trim()} loading={bulk.isPending}>
                    Add
                  </Button>
                </form>
              </PopoverContent>
            </Popover>

            {canDelete && (
              <Button
                variant="danger-ghost"
                size="sm"
                leftIcon={<Trash className="size-4" />}
                onClick={() => setConfirmDelete(true)}
                disabled={bulk.isPending}
              >
                Delete
              </Button>
            )}
            <span className="mx-1 h-5 w-px bg-border" />
            <Button variant="ghost" size="icon-sm" aria-label="Clear selection" onClick={onClear}>
              <X className="size-4" />
            </Button>
          </motion.div>
        )}
      </AnimatePresence>
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Delete ${count} deal${count === 1 ? '' : 's'}?`}
        description="This permanently removes the selected deals with their tasks, notes and files. This can't be undone."
        confirmLabel="Delete deals"
        loading={bulk.isPending}
        onConfirm={() => run({ action: 'delete', ids })}
      />
    </>
  );
}
