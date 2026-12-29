import {
  DATA_RESOURCE_LABELS,
  SAVED_VIEW_MAX_PER_USER,
  type DataResource,
  type SavedViewDTO,
} from '@rankone/shared';
import { BookmarkPlus, ChevronDown, Pencil, RefreshCw, Share2, Trash2, UsersRound } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, Tooltip } from '@/components/ui/menu';
import { Switch } from '@/components/ui/switch';
import { isApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth-store';
import { cn } from '@/lib/utils';
import { useCreateView, useDeleteView, useSavedViews, useUpdateView } from './api';
import { applyViewQuery, normalizeViewQuery } from './view-query';

type DialogState = { mode: 'create' } | { mode: 'edit'; view: SavedViewDTO } | null;

/**
 * The view last opened on this list, kept for the browser tab so it survives
 * opening a record and coming back (or a reload). Storage can be unavailable,
 * in which case it simply lasts as long as the component.
 */
function useLastView(resource: DataResource) {
  const key = `rankone-view-selected:${resource}`;
  const [id, setId] = useState<string | null>(() => {
    try {
      return sessionStorage.getItem(key);
    } catch {
      return null;
    }
  });
  const set = useCallback(
    (next: string | null) => {
      setId(next);
      try {
        if (next) sessionStorage.setItem(key, next);
        else sessionStorage.removeItem(key);
      } catch {
        // ignore: private mode or blocked storage
      }
    },
    [key],
  );
  return [id, set] as const;
}

/**
 * Saved filter sets as tabs above a list ("All leads", "My hot leads", …).
 * Applying a view writes its query into the URL; the list's own filter hook
 * does the rest. Hidden until there is a view or a filter worth saving.
 */
export function SavedViewsBar({ resource, className }: { resource: DataResource; className?: string }) {
  const [params, setParams] = useSearchParams();
  const meId = useAuth((s) => s.me?.user.id);
  const views = useSavedViews(resource);
  const list = views.data ?? [];
  const current = normalizeViewQuery(params, resource);
  const active = list.find((v) => normalizeViewQuery(v.query, resource) === current) ?? null;
  // The view last opened, so a tweak to its filters can be saved back into it.
  const [selectedId, setSelectedId] = useLastView(resource);
  const selected = active ?? list.find((v) => v.id === selectedId) ?? null;
  // Clearing the filters (or arriving with none) ends the link to the last view, so filters set
  // after that count as a new set. Only the change to empty counts: while a view is being
  // applied, React Router's transition can render the new id with the old, empty URL once.
  const previous = useRef<string | null>(null);
  useEffect(() => {
    if (previous.current !== '' && current === '') setSelectedId(null);
    previous.current = current;
  }, [current, setSelectedId]);
  const modified = active === null && selected !== null && current !== '';
  const [dialog, setDialog] = useState<DialogState>(null);
  const [toDelete, setToDelete] = useState<SavedViewDTO | null>(null);
  const plural = DATA_RESOURCE_LABELS[resource].plural;
  const ownCount = list.filter((v) => v.owner?.id === meId).length;
  const atLimit = ownCount >= SAVED_VIEW_MAX_PER_USER;

  const update = useUpdateView({
    onSuccess: (view, patch) => {
      const shareOnly = patch.shared !== undefined && patch.name === undefined && patch.query === undefined;
      if (!shareOnly) toast.success(`“${view.name}” updated`);
      else if (view.shared) toast.success(`“${view.name}” is now shared with the workspace`);
      else toast.success(`“${view.name}” is now private`);
    },
    onError: (error) => toast.error(error.message),
  });
  const remove = useDeleteView();

  const apply = (view: SavedViewDTO | null) => {
    setSelectedId(view?.id ?? null);
    setParams((prev) => applyViewQuery(prev, view?.query ?? ''));
  };

  const saveChanges = (view: SavedViewDTO) => update.mutate({ id: view.id, query: current });

  const visible = list.length > 0 || current !== '';

  return (
    <>
      <AnimatePresence initial={false}>
        {visible && (
          <motion.div
            key="bar"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className={cn('overflow-hidden', className)}
          >
            <div className="flex items-center gap-2 pb-3">
              <div
                role="tablist"
                aria-label={`Saved views for ${plural}`}
                className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              >
                <ViewTab
                  resource={resource}
                  label={`All ${plural}`}
                  active={current === ''}
                  onSelect={() => apply(null)}
                />
                {list.map((view) => (
                  <ViewTab
                    key={view.id}
                    resource={resource}
                    label={view.name}
                    shared={view.shared}
                    sharedBy={view.owner && view.owner.id !== meId ? view.owner.fullName : null}
                    active={active?.id === view.id}
                    modified={modified && selected?.id === view.id}
                    onSelect={() => apply(view)}
                    menu={
                      view.canEdit ? (
                        <ViewMenu
                          view={view}
                          canUpdate={modified && selected?.id === view.id}
                          onUpdate={() => saveChanges(view)}
                          onEdit={() => setDialog({ mode: 'edit', view })}
                          onToggleShare={() => update.mutate({ id: view.id, shared: !view.shared })}
                          onDelete={() => setToDelete(view)}
                        />
                      ) : undefined
                    }
                  />
                ))}
              </div>

              <AnimatePresence initial={false} mode="popLayout">
                {current !== '' && active === null && (
                  <motion.div
                    key="actions"
                    initial={{ opacity: 0, scale: 0.92 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.92 }}
                    transition={{ duration: 0.15 }}
                    className="flex shrink-0 items-center gap-1"
                  >
                    {modified && selected?.canEdit && (
                      <Button
                        variant="soft"
                        size="sm"
                        leftIcon={<RefreshCw className="size-3.5" />}
                        loading={update.isPending}
                        onClick={() => saveChanges(selected)}
                      >
                        <span className="hidden sm:inline">Update view</span>
                        <span className="sm:hidden">Update</span>
                      </Button>
                    )}
                    <Tooltip
                      content={`You can save up to ${SAVED_VIEW_MAX_PER_USER} views per list`}
                      disabled={!atLimit}
                    >
                      <span>
                        <Button
                          variant="ghost"
                          size="sm"
                          leftIcon={<BookmarkPlus className="size-3.5" />}
                          disabled={atLimit}
                          onClick={() => setDialog({ mode: 'create' })}
                        >
                          {modified && selected?.canEdit ? (
                            <span className="hidden sm:inline">Save as new</span>
                          ) : (
                            'Save view'
                          )}
                        </Button>
                      </span>
                    </Tooltip>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <ViewDialog
        resource={resource}
        state={dialog}
        query={current}
        onClose={() => setDialog(null)}
        onCreated={(view) => setSelectedId(view.id)}
      />

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => !open && setToDelete(null)}
        title={`Delete “${toDelete?.name ?? 'view'}”?`}
        description={
          toDelete?.shared
            ? 'It disappears for everyone in the workspace. The records themselves stay as they are.'
            : 'The records themselves stay as they are.'
        }
        confirmLabel="Delete view"
        loading={remove.isPending}
        onConfirm={() => {
          if (!toDelete) return;
          remove.mutate(toDelete, {
            onSuccess: (view) => {
              toast.success(`“${view.name}” deleted`);
              if (selectedId === view.id) setSelectedId(null);
              setToDelete(null);
            },
          });
        }}
      />
    </>
  );
}

function ViewTab({
  resource,
  label,
  active,
  modified,
  shared,
  sharedBy,
  onSelect,
  menu,
}: {
  resource: DataResource;
  label: string;
  active: boolean;
  modified?: boolean;
  shared?: boolean;
  sharedBy?: string | null;
  onSelect: () => void;
  menu?: ReactNode;
}) {
  const highlighted = active || modified;
  return (
    <div className="relative flex shrink-0 items-center rounded-lg">
      {highlighted && (
        <motion.span
          layoutId={`saved-view-${resource}`}
          className="absolute inset-0 rounded-lg bg-surface shadow-soft ring-1 ring-border"
          transition={{ type: 'spring', stiffness: 500, damping: 38 }}
        />
      )}
      <Tooltip content={sharedBy ? `Shared by ${sharedBy}` : 'Shared with the workspace'} disabled={!shared}>
        <button
          type="button"
          role="tab"
          aria-selected={active}
          onClick={onSelect}
          className={cn(
            'relative flex h-8 max-w-56 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium whitespace-nowrap transition-colors',
            highlighted ? 'text-fg' : 'text-fg-muted hover:bg-surface-2/70 hover:text-fg',
            menu && highlighted && 'pr-1',
          )}
        >
          {shared && <UsersRound className="size-3.5 shrink-0 text-fg-subtle" aria-label="Shared" />}
          <span className="truncate">{label}</span>
          {modified && (
            <span className="size-1.5 shrink-0 rounded-full bg-warning" aria-label="Filters changed" />
          )}
        </button>
      </Tooltip>
      {menu && highlighted && <div className="relative pr-1">{menu}</div>}
    </div>
  );
}

function ViewMenu({
  view,
  canUpdate,
  onUpdate,
  onEdit,
  onToggleShare,
  onDelete,
}: {
  view: SavedViewDTO;
  canUpdate: boolean;
  onUpdate: () => void;
  onEdit: () => void;
  onToggleShare: () => void;
  onDelete: () => void;
}) {
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button variant="ghost" size="icon-xs" className="size-6" aria-label={`Options for ${view.name}`}>
          <ChevronDown className="size-3.5" />
        </Button>
      </MenuTrigger>
      <MenuContent align="start" className="w-56">
        <MenuItem disabled={!canUpdate} onSelect={onUpdate}>
          <RefreshCw />
          Update with current filters
        </MenuItem>
        <MenuItem onSelect={onEdit}>
          <Pencil />
          Rename…
        </MenuItem>
        <MenuItem onSelect={onToggleShare}>
          <Share2 />
          {view.shared ? 'Stop sharing' : 'Share with workspace'}
        </MenuItem>
        <MenuSeparator />
        <MenuItem danger onSelect={onDelete}>
          <Trash2 />
          Delete view
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}

function ViewDialog({
  resource,
  state,
  query,
  onClose,
  onCreated,
}: {
  resource: DataResource;
  state: DialogState;
  query: string;
  onClose: () => void;
  onCreated: (view: SavedViewDTO) => void;
}) {
  return (
    <Dialog
      open={state !== null}
      onOpenChange={(open) => !open && onClose()}
      title={state?.mode === 'edit' ? 'Rename view' : 'Save view'}
      description={
        state?.mode === 'edit'
          ? undefined
          : `Keep these filters one click away on the ${DATA_RESOURCE_LABELS[resource].plural} list.`
      }
    >
      {state && (
        <ViewForm
          key={state.mode === 'edit' ? state.view.id : 'create'}
          resource={resource}
          state={state}
          query={query}
          onDone={(view) => {
            if (state.mode === 'create') onCreated(view);
            onClose();
          }}
          onCancel={onClose}
        />
      )}
    </Dialog>
  );
}

function ViewForm({
  resource,
  state,
  query,
  onDone,
  onCancel,
}: {
  resource: DataResource;
  state: Exclude<DialogState, null>;
  query: string;
  onDone: (view: SavedViewDTO) => void;
  onCancel: () => void;
}) {
  const editing = state.mode === 'edit' ? state.view : null;
  const [name, setName] = useState(editing?.name ?? '');
  const [shared, setShared] = useState(editing?.shared ?? false);
  const [error, setError] = useState<{ name?: string; form?: string }>({});

  const onError = (err: Error) => {
    const nameError = isApiError(err) ? err.fields?.name?.[0] : undefined;
    setError(nameError ? { name: nameError } : { form: err.message });
  };
  const create = useCreateView({
    onSuccess: (view) => {
      toast.success(`“${view.name}” saved`);
      onDone(view);
    },
    onError,
  });
  const update = useUpdateView({
    onSuccess: (view) => {
      toast.success(`“${view.name}” updated`);
      onDone(view);
    },
    onError,
  });
  const pending = create.isPending || update.isPending;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError({ name: 'Name the view' });
      return;
    }
    if (/[<>]/.test(trimmed)) {
      setError({ name: 'Contains invalid characters' });
      return;
    }
    setError({});
    if (editing) update.mutate({ id: editing.id, name: trimmed, shared });
    else create.mutate({ resource, name: trimmed, query, shared });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <Field label="Name" htmlFor="view-name" error={error.name}>
        <Input
          id="view-name"
          value={name}
          maxLength={60}
          autoFocus
          placeholder={`e.g. My open ${DATA_RESOURCE_LABELS[resource].plural}`}
          aria-invalid={error.name ? true : undefined}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <div className="flex items-start justify-between gap-4 rounded-xl border border-border bg-surface-2/40 px-3.5 py-3">
        <div>
          <label htmlFor="view-shared" className="text-[13px] font-medium text-fg">
            Share with workspace
          </label>
          <p className="mt-0.5 text-xs text-fg-subtle">
            Everyone gets this tab on the {DATA_RESOURCE_LABELS[resource].plural} list, and still sees only
            the records their role allows.
          </p>
        </div>
        <Switch id="view-shared" checked={shared} onCheckedChange={setShared} label="Share with workspace" />
      </div>
      <AnimatePresence initial={false}>
        {error.form && (
          <motion.p
            role="alert"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="text-xs text-danger"
          >
            {error.form}
          </motion.p>
        )}
      </AnimatePresence>
      <div className="-mx-5 -mb-4 flex flex-col-reverse gap-2 border-t border-border bg-surface-2/50 px-5 py-3 sm:flex-row sm:justify-end">
        <Button variant="secondary" onClick={onCancel} disabled={pending}>
          Cancel
        </Button>
        <Button type="submit" loading={pending}>
          {editing ? 'Save' : 'Save view'}
        </Button>
      </div>
    </form>
  );
}
