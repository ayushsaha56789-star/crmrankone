import {
  CUSTOM_FIELD_HARD_LIMIT,
  CUSTOM_FIELD_TYPE_INFO,
  DATA_RESOURCE_LABELS,
  DATA_RESOURCES,
  type CustomFieldDTO,
  type DataResource,
} from '@rankone/shared';
import {
  Building2,
  Columns3,
  ContactRound,
  Ellipsis,
  GripVertical,
  Handshake,
  Pencil,
  Plus,
  RotateCw,
  Sparkles,
  TextCursorInput,
  Trash,
  Users,
} from 'lucide-react';
import { AnimatePresence, motion, Reorder, useDragControls } from 'motion/react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/components/ui/menu';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs } from '@/components/ui/tabs';
import {
  useCustomFields,
  useCustomFieldUsage,
  useDeleteCustomField,
  useReorderCustomFields,
} from '@/features/custom-fields/api';
import { CustomFieldDialog, type FieldPreset } from '@/features/custom-fields/CustomFieldDialog';
import { OptionPill } from '@/features/custom-fields/CustomFieldValue';
import { CUSTOM_FIELD_TYPE_ICONS, FieldTypeIcon } from '@/features/custom-fields/meta';
import { ApiError, errorToastId } from '@/lib/api';
import { useAuth } from '@/lib/auth-store';
import { useUpgrade } from '@/lib/upgrade-store';
import { cn } from '@/lib/utils';
import { SettingsSectionHeader } from './SettingsLayout';

const RESOURCE_ICONS = {
  leads: <Users />,
  companies: <Building2 />,
  contacts: <ContactRound />,
  deals: <Handshake />,
};

const EXAMPLES: Record<DataResource, FieldPreset[]> = {
  leads: [
    { label: 'Budget', type: 'currency', helpText: 'What they expect to spend' },
    { label: 'Lead tier', type: 'select', options: ['Gold', 'Silver', 'Bronze'] },
    { label: 'Decision date', type: 'date' },
    { label: 'Use case', type: 'textarea' },
  ],
  companies: [
    { label: 'Renewal date', type: 'date' },
    { label: 'Contract value', type: 'currency' },
    { label: 'Plan', type: 'select', options: ['Starter', 'Growth', 'Enterprise'] },
    { label: 'Integrations', type: 'multiselect', options: ['Slack', 'Salesforce', 'HubSpot'] },
  ],
  contacts: [
    { label: 'Newsletter', type: 'checkbox', helpText: 'Agreed to receive our newsletter' },
    { label: 'Preferred channel', type: 'select', options: ['Email', 'Phone', 'WhatsApp'] },
    { label: 'Birthday', type: 'date' },
    { label: 'Booking link', type: 'url' },
  ],
  deals: [
    { label: 'Deal type', type: 'select', options: ['New business', 'Expansion', 'Renewal'] },
    { label: 'Contract length (months)', type: 'number' },
    { label: 'Competitors', type: 'multiselect', options: ['Incumbent', 'Spreadsheet', 'In-house'] },
    { label: 'Signed contract', type: 'url', helpText: 'Link to the countersigned order form' },
  ],
};

const isResource = (v: string | null): v is DataResource =>
  v !== null && (DATA_RESOURCES as readonly string[]).includes(v);

/** Keeps a locally dragged order, adding fields that appeared and dropping ones that went away. */
function mergeOrder(local: string[] | null, server: string[]): string[] {
  if (!local) return server;
  const present = new Set(server);
  const kept = local.filter((id) => present.has(id));
  const seen = new Set(kept);
  return [...kept, ...server.filter((id) => !seen.has(id))];
}

const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((v, i) => v === b[i]);

function UsageMeter({ count, limit }: { count: number; limit: number | null }) {
  const cap = limit === null ? CUSTOM_FIELD_HARD_LIMIT : Math.min(limit, CUSTOM_FIELD_HARD_LIMIT);
  const ratio = cap > 0 ? Math.min(count / cap, 1) : 1;
  const atLimit = count >= cap;
  const near = !atLimit && ratio >= 0.8;
  return (
    <div className="w-full sm:w-56">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="text-fg-muted">
          <span className="font-medium text-fg tabular">{count}</span>
          {limit === null ? (
            <> {count === 1 ? 'field' : 'fields'} · no plan limit</>
          ) : (
            <>
              {' '}
              of <span className="tabular">{cap}</span> fields
            </>
          )}
        </span>
        {atLimit && limit !== null && <span className="font-medium text-warning">Limit reached</span>}
      </div>
      {limit !== null && (
        <div
          role="meter"
          aria-label="Custom fields used"
          aria-valuemin={0}
          aria-valuemax={cap}
          aria-valuenow={count}
          className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-3"
        >
          <motion.div
            className={cn(
              'h-full rounded-full',
              atLimit ? 'bg-warning' : near ? 'bg-gradient-to-r from-primary to-warning' : 'bg-primary',
            )}
            initial={false}
            animate={{ width: `${Math.max(ratio * 100, count > 0 ? 3 : 0)}%` }}
            transition={{ type: 'spring', stiffness: 160, damping: 24 }}
          />
        </div>
      )}
    </div>
  );
}

function FieldRow({
  field,
  index,
  count,
  onEdit,
  onDelete,
  onMove,
  onDragEnd,
  keepFocus,
}: {
  field: CustomFieldDTO;
  index: number;
  count: number;
  onEdit: () => void;
  onDelete: () => void;
  onMove: (delta: number) => void;
  onDragEnd: () => void;
  /** Moved with the keyboard: keep focus on the handle as the row changes place. */
  keepFocus: boolean;
}) {
  const controls = useDragControls();
  const grip = useRef<HTMLButtonElement>(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (keepFocus && document.activeElement !== grip.current) grip.current?.focus();
  }, [keepFocus, index]);
  const info = CUSTOM_FIELD_TYPE_INFO[field.type];
  const preview = field.options.slice(0, 3);

  const onGripKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      onMove(e.key === 'ArrowUp' ? -1 : 1);
    }
  };

  return (
    <Reorder.Item
      as="li"
      value={field.id}
      dragListener={false}
      dragControls={controls}
      onDragStart={() => setDragging(true)}
      onDragEnd={() => {
        setDragging(false);
        onDragEnd();
      }}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.15 } }}
      transition={{ type: 'spring', stiffness: 480, damping: 38 }}
      whileDrag={{ scale: 1.012 }}
      className={cn(
        'group relative flex items-center gap-2 rounded-xl border border-border bg-surface py-2 pr-1.5 pl-1 transition-shadow sm:gap-3 sm:pl-1.5',
        dragging ? 'shadow-pop ring-2 ring-primary/20' : 'hover:border-border-strong hover:shadow-soft',
      )}
    >
      <button
        ref={grip}
        type="button"
        onPointerDown={(e) => controls.start(e)}
        onKeyDown={onGripKey}
        aria-label={`Move ${field.label} (position ${index + 1} of ${count}). Use the up and down arrow keys.`}
        className="flex h-9 w-6 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-fg-subtle transition hover:text-fg active:cursor-grabbing"
      >
        <GripVertical className="size-4" />
      </button>
      <FieldTypeIcon type={field.type} />
      <button type="button" onClick={onEdit} className="min-w-0 flex-1 rounded-md text-left">
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="truncate text-sm font-medium text-fg">{field.label}</span>
          {field.required && <Badge tone="primary">Required</Badge>}
          {field.showInList && (
            <Badge>
              <Columns3 className="size-3" /> Column
            </Badge>
          )}
        </span>
        <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-fg-subtle">
          <span className="truncate font-mono text-[11px]">{field.key}</span>
          <span aria-hidden>·</span>
          <span className="shrink-0">
            {info.label}
            {info.hasOptions &&
              ` · ${field.options.length} ${field.options.length === 1 ? 'option' : 'options'}`}
          </span>
        </span>
      </button>
      {preview.length > 0 && (
        <span className="hidden shrink-0 items-center gap-1 lg:flex" aria-hidden>
          {preview.map((o) => (
            <OptionPill key={o.key} option={o} />
          ))}
          {field.options.length > preview.length && (
            <span className="text-xs text-fg-subtle">+{field.options.length - preview.length}</span>
          )}
        </span>
      )}
      <Menu>
        <MenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${field.label}`}>
            <Ellipsis className="size-4" />
          </Button>
        </MenuTrigger>
        <MenuContent>
          <MenuItem onSelect={onEdit}>
            <Pencil /> Edit
          </MenuItem>
          <MenuItem disabled={index === 0} onSelect={() => onMove(-1)}>
            <span aria-hidden className="w-4 text-center text-fg-subtle">
              ↑
            </span>
            Move up
          </MenuItem>
          <MenuItem disabled={index === count - 1} onSelect={() => onMove(1)}>
            <span aria-hidden className="w-4 text-center text-fg-subtle">
              ↓
            </span>
            Move down
          </MenuItem>
          <MenuSeparator />
          <MenuItem danger onSelect={onDelete}>
            <Trash /> Delete field
          </MenuItem>
        </MenuContent>
      </Menu>
    </Reorder.Item>
  );
}

/** One record type's fields, in order, with drag (or arrow keys on the handle) to reorder. */
function FieldList({
  resource,
  fields,
  onEdit,
  onDelete,
}: {
  resource: DataResource;
  fields: CustomFieldDTO[];
  onEdit: (field: CustomFieldDTO) => void;
  onDelete: (field: CustomFieldDTO) => void;
}) {
  const reorder = useReorderCustomFields();
  const [local, setLocal] = useState<string[] | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [keyboardMoved, setKeyboardMoved] = useState<string | null>(null);
  const latest = useRef<string[] | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const serverIds = useMemo(() => fields.map((f) => f.id), [fields]);
  const ids = mergeOrder(local, serverIds);
  const byId = useMemo(() => new Map(fields.map((f) => [f.id, f])), [fields]);

  const commit = () => {
    clearTimeout(timer.current);
    const next = latest.current;
    latest.current = null;
    if (!next) return;
    if (sameList(next, serverIds)) {
      setLocal(null);
      return;
    }
    reorder.mutate(
      { resource, ids: next },
      {
        onError: (error) =>
          toast.error(`Couldn't save the new order: ${error.message}`, { id: errorToastId(error) }),
        onSettled: () => setLocal((current) => (current === next ? null : current)),
      },
    );
  };

  // A keyboard move waits briefly before saving; save it right away if the list goes (tab switch, navigation).
  const commitRef = useRef(commit);
  useEffect(() => {
    commitRef.current = commit;
  });
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      if (latest.current) commitRef.current();
    },
    [],
  );

  const setOrder = (next: string[]) => {
    latest.current = next;
    setLocal(next);
  };

  const move = (id: string, delta: number) => {
    const from = ids.indexOf(id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= ids.length) return;
    const next = [...ids];
    next.splice(from, 1);
    next.splice(to, 0, id);
    setOrder(next);
    setKeyboardMoved(id);
    setAnnouncement(`${byId.get(id)?.label ?? 'Field'} moved to position ${to + 1} of ${next.length}`);
    // Arrow keys often move a field several places; save once they settle.
    clearTimeout(timer.current);
    timer.current = setTimeout(commit, 500);
  };

  return (
    <>
      <Reorder.Group as="ul" axis="y" values={ids} onReorder={setOrder} className="relative space-y-2">
        <AnimatePresence initial={false} mode="popLayout">
          {ids.map((id, i) => {
            const field = byId.get(id);
            if (!field) return null;
            return (
              <FieldRow
                key={id}
                field={field}
                index={i}
                count={ids.length}
                onEdit={() => onEdit(field)}
                onDelete={() => onDelete(field)}
                onMove={(delta) => move(id, delta)}
                onDragEnd={() => {
                  setKeyboardMoved(null);
                  commit();
                }}
                keepFocus={keyboardMoved === id}
              />
            );
          })}
        </AnimatePresence>
      </Reorder.Group>
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </>
  );
}

function EmptyFields({
  resource,
  onPick,
}: {
  resource: DataResource;
  onPick: (preset: FieldPreset | null) => void;
}) {
  const nouns = DATA_RESOURCE_LABELS[resource];
  return (
    <EmptyState
      icon={<TextCursorInput />}
      title={`No ${nouns.singular} fields yet`}
      description={`Custom fields hold the details your team tracks that RankOne doesn't have a box for. They appear in the ${nouns.singular} form, on each ${nouns.singular}'s page and as list columns.`}
      action={
        <div className="flex flex-col items-center gap-4">
          <div className="flex max-w-md flex-wrap justify-center gap-2">
            {EXAMPLES[resource].map((preset, i) => {
              const Icon = CUSTOM_FIELD_TYPE_ICONS[preset.type];
              return (
                <motion.button
                  key={preset.label}
                  type="button"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.12 + i * 0.05, type: 'spring', stiffness: 420, damping: 30 }}
                  onClick={() => onPick(preset)}
                  className="group flex h-8 items-center gap-1.5 rounded-full border border-border bg-surface px-3 text-[13px] text-fg-muted shadow-soft transition hover:border-primary/40 hover:text-fg"
                >
                  <Icon aria-hidden className="size-3.5 text-fg-subtle transition group-hover:text-primary" />
                  {preset.label}
                  <span className="text-[11px] text-fg-subtle">
                    {CUSTOM_FIELD_TYPE_INFO[preset.type].label}
                  </span>
                </motion.button>
              );
            })}
          </div>
          <Button leftIcon={<Plus className="size-4" />} onClick={() => onPick(null)}>
            Add a field
          </Button>
        </div>
      }
    />
  );
}

function DeleteFieldDialog({ field, onClose }: { field: CustomFieldDTO | null; onClose: () => void }) {
  // Keep showing the last field while the dialog animates out.
  const [shown, setShown] = useState(field);
  if (field && field !== shown) setShown(field);
  const usage = useCustomFieldUsage(field?.id);
  const remove = useDeleteCustomField();
  const nouns = shown ? DATA_RESOURCE_LABELS[shown.resource] : null;
  const records = usage.data?.records ?? 0;

  const description =
    !shown || !nouns ? null : usage.isLoading ? (
      `Checking how many ${nouns.plural} use it…`
    ) : usage.data ? (
      records > 0 ? (
        <>
          <strong className="font-medium text-fg">
            {records.toLocaleString()} {records === 1 ? nouns.singular : nouns.plural}
          </strong>{' '}
          {records === 1 ? 'has' : 'have'} a value in {shown.label}. Deleting the field removes those values
          for good, along with any list columns and filters that use it. This can&apos;t be undone.
        </>
      ) : (
        `No ${nouns.plural} have a value in ${shown.label} yet, so nothing is lost. This can't be undone.`
      )
    ) : (
      `Its value is removed from every ${nouns.singular}. This can't be undone.`
    );

  return (
    <ConfirmDialog
      open={field !== null}
      onOpenChange={(open) => !open && onClose()}
      title={`Delete ${shown?.label ?? 'field'}?`}
      description={description}
      confirmLabel="Delete field"
      loading={remove.isPending}
      onConfirm={() =>
        field &&
        remove.mutate(field, {
          onSuccess: () => {
            toast.success(`${field.label} deleted`);
            onClose();
          },
        })
      }
    />
  );
}

interface DialogState {
  open: boolean;
  session: number;
  field: CustomFieldDTO | null;
  preset: FieldPreset | null;
}

export function CustomFieldsPage() {
  const [params, setParams] = useSearchParams();
  const requested = params.get('resource');
  const resource: DataResource = isResource(requested) ? requested : 'leads';
  const query = useCustomFields();
  const limit = useAuth((s) => s.me?.limits.maxCustomFields) ?? null;
  const [dialog, setDialog] = useState<DialogState>({ open: false, session: 0, field: null, preset: null });
  const [toDelete, setToDelete] = useState<CustomFieldDTO | null>(null);

  const all = query.data;
  const byResource = useMemo(() => {
    const out: Record<DataResource, CustomFieldDTO[]> = { leads: [], companies: [], contacts: [], deals: [] };
    for (const f of all ?? []) out[f.resource]?.push(f);
    return out;
  }, [all]);
  const fields = byResource[resource];
  const nouns = DATA_RESOURCE_LABELS[resource];
  const cap = limit === null ? CUSTOM_FIELD_HARD_LIMIT : Math.min(limit, CUSTOM_FIELD_HARD_LIMIT);

  const setResource = (next: DataResource) =>
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        if (next === 'leads') p.delete('resource');
        else p.set('resource', next);
        return p;
      },
      { replace: true },
    );

  const openCreate = (preset: FieldPreset | null = null) => {
    if (fields.length >= cap) {
      if (limit !== null && fields.length >= limit) {
        useUpgrade.getState().show(
          new ApiError({
            status: 402,
            code: 'SUBSCRIPTION_LIMIT_REACHED',
            message: `Your plan includes ${limit} custom fields per record type, and ${nouns.plural} use all of them.`,
            details: { resource: 'maxCustomFields', limit },
          }),
        );
      } else {
        toast.error(`A record type can have at most ${CUSTOM_FIELD_HARD_LIMIT} custom fields.`);
      }
      return;
    }
    setDialog((d) => ({ open: true, session: d.session + 1, field: null, preset }));
  };
  const openEdit = (field: CustomFieldDTO) =>
    setDialog((d) => ({ open: true, session: d.session + 1, field, preset: null }));

  return (
    <div>
      <SettingsSectionHeader
        title="Custom fields"
        description="Track what matters to your team on leads, companies, contacts and deals."
        actions={
          <Button leftIcon={<Plus className="size-4" />} onClick={() => openCreate()} disabled={!all}>
            New field
          </Button>
        }
      />

      <Tabs
        id="custom-field-resource"
        className="mb-4"
        value={resource}
        onChange={setResource}
        items={DATA_RESOURCES.map((r) => ({
          value: r,
          label: DATA_RESOURCE_LABELS[r].plural.replace(/^./, (c) => c.toUpperCase()),
          icon: RESOURCE_ICONS[r],
          count: all ? byResource[r].length : undefined,
        }))}
      />

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-border px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold tracking-tight">
              {nouns.singular.replace(/^./, (c) => c.toUpperCase())} fields
            </h3>
            <p className="mt-0.5 text-xs text-fg-subtle">
              Drag to set the order they appear in forms and on {nouns.singular} pages.
            </p>
          </div>
          {all && <UsageMeter count={fields.length} limit={limit} />}
        </div>

        <div className="p-3 sm:p-4">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={query.isLoading ? 'loading' : query.isError ? 'error' : resource}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.15 }}
            >
              {query.isLoading ? (
                <div className="space-y-2" aria-label="Loading fields">
                  {[0, 1, 2].map((i) => (
                    <Skeleton key={i} className="h-[58px] rounded-xl" />
                  ))}
                </div>
              ) : query.isError ? (
                <EmptyState
                  icon={<Sparkles />}
                  title="Couldn't load custom fields"
                  description={query.error.message}
                  action={
                    <Button
                      variant="secondary"
                      leftIcon={<RotateCw className="size-4" />}
                      onClick={() => void query.refetch()}
                    >
                      Try again
                    </Button>
                  }
                />
              ) : fields.length === 0 ? (
                <EmptyFields resource={resource} onPick={openCreate} />
              ) : (
                <>
                  <FieldList
                    key={resource}
                    resource={resource}
                    fields={fields}
                    onEdit={openEdit}
                    onDelete={setToDelete}
                  />
                  <button
                    type="button"
                    onClick={() => openCreate()}
                    className="mt-2 flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-border text-sm text-fg-muted transition hover:border-primary/40 hover:bg-primary-soft/40 hover:text-primary"
                  >
                    <Plus className="size-4" /> Add a {nouns.singular} field
                  </button>
                </>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </Card>

      <CustomFieldDialog
        open={dialog.open}
        onOpenChange={(open) => setDialog((d) => ({ ...d, open }))}
        session={dialog.session}
        resource={dialog.field?.resource ?? resource}
        field={dialog.field}
        preset={dialog.preset}
        siblings={byResource[dialog.field?.resource ?? resource]}
      />
      <DeleteFieldDialog field={toDelete} onClose={() => setToDelete(null)} />
    </div>
  );
}
