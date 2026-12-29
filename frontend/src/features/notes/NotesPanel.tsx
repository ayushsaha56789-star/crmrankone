import type { NoteDTO, RelatedType } from '@rankone/shared';
import { Ellipsis, NotebookPen, Pencil, Pin, PinOff, Trash } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { lazy, Suspense, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/components/ui/menu';
import { Skeleton } from '@/components/ui/skeleton';
import { usePermission } from '@/hooks/usePermission';
import { RELATED_EDIT_PERMISSION } from '@/lib/related';
import { sanitizeNoteHtml } from '@/lib/sanitize';
import { cn, formatDateTime, formatRelative } from '@/lib/utils';
import { useCreateNote, useDeleteNote, useNotes, useUpdateNote } from './api';

const NoteEditor = lazy(() => import('./NoteEditor'));

function EditorFallback() {
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-surface">
      <Skeleton className="h-9 rounded-none" />
      <div className="h-24" />
      <Skeleton className="h-11 rounded-none opacity-50" />
    </div>
  );
}

/** Renders stored note HTML, sanitised again in the browser before it reaches the DOM. */
export function NoteBody({ html, className }: { html: string; className?: string }) {
  const safe = useMemo(() => sanitizeNoteHtml(html), [html]);
  return <div className={cn('note-content', className)} dangerouslySetInnerHTML={{ __html: safe }} />;
}

function NoteCard({
  note,
  canWrite,
  parentType,
  parentId,
}: {
  note: NoteDTO;
  canWrite: boolean;
  parentType: RelatedType;
  parentId: string;
}) {
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const update = useUpdateNote(parentType, parentId);
  const remove = useDeleteNote(parentType, parentId);
  const canPin = canWrite;
  const hasMenu = canPin || note.canEdit || note.canDelete;

  const togglePin = () =>
    update.mutate(
      { id: note.id, body: { pinned: !note.pinned } },
      {
        onSuccess: () => toast.success(note.pinned ? 'Note unpinned' : 'Note pinned to the top'),
      },
    );

  return (
    <motion.article
      layout="position"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.98 }}
      transition={{ type: 'spring', stiffness: 420, damping: 36 }}
      className={cn(
        'group relative rounded-xl border bg-surface p-4 shadow-soft',
        note.pinned ? 'border-primary/30 ring-1 ring-primary/10' : 'border-border',
      )}
    >
      {note.pinned && (
        <span
          aria-hidden
          className="absolute inset-y-3 left-0 w-0.5 rounded-full bg-gradient-to-b from-primary to-fuchsia-500"
        />
      )}
      <header className="mb-2 flex items-center gap-2.5">
        <Avatar name={note.author?.fullName ?? 'Former member'} size="sm" />
        <div className="min-w-0 flex-1 text-xs">
          <span className="font-medium text-fg">{note.author?.fullName ?? 'Former member'}</span>
          <span className="text-fg-subtle">
            {' · '}
            <time dateTime={note.createdAt} title={formatDateTime(note.createdAt)}>
              {formatRelative(note.createdAt)}
            </time>
            {note.editedAt && <span title={`Edited ${formatDateTime(note.editedAt)}`}> · edited</span>}
          </span>
        </div>
        {note.pinned && (
          <span className="inline-flex items-center gap-1 rounded-full bg-primary-soft px-2 py-0.5 text-[11px] font-medium text-primary">
            <Pin className="size-3" /> Pinned
          </span>
        )}
        {hasMenu && !editing && (
          <Menu>
            <MenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="Note actions"
                className="opacity-60 group-hover:opacity-100 data-[state=open]:opacity-100"
              >
                <Ellipsis className="size-4" />
              </Button>
            </MenuTrigger>
            <MenuContent>
              {canPin && (
                <MenuItem onSelect={togglePin}>
                  {note.pinned ? <PinOff /> : <Pin />} {note.pinned ? 'Unpin' : 'Pin to top'}
                </MenuItem>
              )}
              {note.canEdit && (
                <MenuItem onSelect={() => setEditing(true)}>
                  <Pencil /> Edit
                </MenuItem>
              )}
              {note.canDelete && (
                <>
                  <MenuSeparator />
                  <MenuItem danger onSelect={() => setConfirmDelete(true)}>
                    <Trash /> Delete
                  </MenuItem>
                </>
              )}
            </MenuContent>
          </Menu>
        )}
      </header>

      {editing ? (
        <Suspense fallback={<EditorFallback />}>
          <NoteEditor
            initialHtml={note.body}
            submitLabel="Save"
            autoFocus
            submitting={update.isPending}
            onCancel={() => setEditing(false)}
            onSubmit={async (body) => {
              try {
                await update.mutateAsync({ id: note.id, body: { body } });
                setEditing(false);
                toast.success('Note updated');
              } catch {
                // Reported by the mutation's error handler.
              }
              return false;
            }}
          />
        </Suspense>
      ) : (
        <NoteBody html={note.body} className="text-sm" />
      )}

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Delete this note?"
        description="It's removed for everyone who can see this record. This can't be undone."
        confirmLabel="Delete note"
        loading={remove.isPending}
        onConfirm={() =>
          remove.mutate(note.id, {
            onSuccess: () => {
              toast.success('Note deleted');
              setConfirmDelete(false);
            },
          })
        }
      />
    </motion.article>
  );
}

/** Notes on a lead, company or contact: composer on top, pinned notes first, then newest. */
export function NotesPanel({
  parentType,
  parentId,
  label,
}: {
  parentType: RelatedType;
  parentId: string;
  label: string;
}) {
  const canWrite = usePermission(RELATED_EDIT_PERMISSION[parentType]);
  const notes = useNotes(parentType, parentId);
  const create = useCreateNote(parentType, parentId);
  const [pinNew, setPinNew] = useState(false);
  const items = notes.data?.pages.flatMap((p) => p.results) ?? [];
  const total = notes.data?.pages[0]?.totalResults ?? 0;

  return (
    <div className="space-y-4">
      {canWrite && (
        <Suspense fallback={<EditorFallback />}>
          <NoteEditor
            placeholder={`Write a note about ${label}…`}
            submitLabel="Add note"
            submitting={create.isPending}
            extra={
              <button
                type="button"
                onClick={() => setPinNew((v) => !v)}
                aria-pressed={pinNew}
                className={cn(
                  'inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium transition-colors',
                  pinNew ? 'bg-primary-soft text-primary' : 'text-fg-muted hover:bg-surface-2 hover:text-fg',
                )}
              >
                <Pin className="size-3.5" /> {pinNew ? 'Will be pinned' : 'Pin'}
              </button>
            }
            onSubmit={async (body) => {
              try {
                await create.mutateAsync({ body, pinned: pinNew || undefined });
                setPinNew(false);
                toast.success('Note added');
                return true;
              } catch {
                return false; // reported by the mutation's error handler
              }
            }}
          />
        </Suspense>
      )}

      {notes.isLoading ? (
        <div className="space-y-3">
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-28 rounded-xl" />
          ))}
        </div>
      ) : notes.isError ? (
        <Card>
          <EmptyState
            icon={<NotebookPen />}
            title="Couldn't load notes"
            description={notes.error.message}
            action={
              <Button variant="secondary" onClick={() => void notes.refetch()}>
                Try again
              </Button>
            }
          />
        </Card>
      ) : items.length === 0 ? (
        <Card>
          <CardContent>
            <EmptyState
              className="py-8"
              icon={<NotebookPen />}
              title="No notes yet"
              description={
                canWrite
                  ? 'Capture context from calls and meetings so the whole team stays in the loop.'
                  : 'Notes your team writes about this record will show up here.'
              }
            />
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="space-y-3">
            <AnimatePresence initial={false}>
              {items.map((note) => (
                <NoteCard
                  key={note.id}
                  note={note}
                  canWrite={canWrite}
                  parentType={parentType}
                  parentId={parentId}
                />
              ))}
            </AnimatePresence>
          </div>
          {notes.hasNextPage && (
            <div className="flex justify-center">
              <Button
                variant="secondary"
                size="sm"
                loading={notes.isFetchingNextPage}
                onClick={() => void notes.fetchNextPage()}
              >
                Show older notes ({total - items.length})
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
