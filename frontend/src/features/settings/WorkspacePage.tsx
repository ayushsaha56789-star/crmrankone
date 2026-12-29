import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  LEAD_STATUS_CATEGORIES,
  PLAN_CATALOG,
  updateOrganizationSchema,
  type LeadStatusCategory,
  type LeadStatusDef,
} from '@rankone/shared';
import { GripVertical, Plus, Trash } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Input, NativeSelect } from '@/components/ui/input';
import { StorageCard } from '@/features/files/StorageCard';
import { useAuth } from '@/lib/auth-store';
import { handleFormError } from '@/lib/form';
import { toKey } from '@/lib/utils';
import { useUpdateOrganization } from './api';
import { timeZones } from './ProfilePage';
import { SettingsSectionHeader } from './SettingsLayout';

const CURRENCIES = [
  'USD',
  'EUR',
  'GBP',
  'INR',
  'AUD',
  'CAD',
  'SGD',
  'AED',
  'JPY',
  'CHF',
  'SEK',
  'BRL',
  'ZAR',
  'NZD',
];
const CATEGORY_LABELS: Record<LeadStatusCategory, string> = { open: 'Open', won: 'Won', lost: 'Lost' };

const generalSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Use at least 2 characters')
    .max(80)
    .refine((v) => !/[<>]/.test(v), 'Contains invalid characters'),
  timezone: z.string().min(1),
  currency: z.string().regex(/^[A-Z]{3}$/),
});
type GeneralIn = z.input<typeof generalSchema>;
type GeneralOut = z.output<typeof generalSchema>;

function GeneralSettings() {
  const org = useAuth((s) => s.me?.organization);
  const update = useUpdateOrganization();
  const zones = useMemo(() => timeZones(), []);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isDirty },
  } = useForm<GeneralIn, unknown, GeneralOut>({ resolver: zodResolver(generalSchema) });

  useEffect(() => {
    if (org) reset({ name: org.name, timezone: org.timezone, currency: org.currency });
  }, [org, reset]);

  if (!org) return null;
  const currencies = CURRENCIES.includes(org.currency) ? CURRENCIES : [org.currency, ...CURRENCIES];

  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>General</CardTitle>
          <CardDescription>
            {PLAN_CATALOG[org.plan].name} plan · workspace URL slug{' '}
            <span className="font-mono">{org.slug}</span>
          </CardDescription>
        </div>
      </CardHeader>
      <CardContent>
        <form
          onSubmit={handleSubmit((values) =>
            update.mutate(values, {
              onSuccess: () => toast.success('Workspace saved'),
              onError: (error) => handleFormError(error, setError, ['name', 'timezone', 'currency']),
            }),
          )}
          noValidate
          className="grid gap-4 sm:grid-cols-2"
        >
          <Field
            label="Workspace name"
            htmlFor="org-name"
            error={errors.name?.message}
            className="sm:col-span-2"
          >
            <Input id="org-name" aria-invalid={!!errors.name} {...register('name')} />
          </Field>
          <Field label="Default time zone" htmlFor="org-tz" error={errors.timezone?.message}>
            <NativeSelect id="org-tz" {...register('timezone')}>
              {(zones.includes(org.timezone) ? zones : [org.timezone, ...zones]).map((tz) => (
                <option key={tz} value={tz}>
                  {tz.replace(/_/g, ' ')}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Currency" htmlFor="org-currency" error={errors.currency?.message}>
            <NativeSelect id="org-currency" {...register('currency')}>
              {currencies.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <div className="flex justify-end sm:col-span-2">
            <Button type="submit" loading={update.isPending} disabled={!isDirty}>
              Save changes
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

interface Row extends LeadStatusDef {
  uid: string;
  isNew: boolean;
}

let uidCounter = 0;
const uid = () => `s${++uidCounter}`;

function StatusRow({
  row,
  onChange,
  onRemove,
  canRemove,
}: {
  row: Row;
  onChange: (patch: Partial<Row>) => void;
  onRemove: () => void;
  canRemove: boolean;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: row.uid,
  });
  return (
    <motion.li
      ref={setNodeRef}
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, height: 0 }}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface p-2 sm:flex-nowrap ${isDragging ? 'z-10 shadow-pop ring-2 ring-primary/20' : ''}`}
    >
      <button
        type="button"
        className="cursor-grab touch-none rounded p-1 text-fg-subtle hover:text-fg"
        aria-label={`Reorder ${row.label}`}
        {...attributes}
        {...listeners}
      >
        <GripVertical className="size-4" />
      </button>
      <label
        className="relative size-8 shrink-0 cursor-pointer overflow-hidden rounded-lg ring-1 ring-border"
        style={{ backgroundColor: row.color }}
      >
        <span className="sr-only">Colour for {row.label}</span>
        <input
          type="color"
          value={row.color}
          onChange={(e) => onChange({ color: e.target.value })}
          className="absolute inset-0 cursor-pointer opacity-0"
        />
      </label>
      <Input
        value={row.label}
        onChange={(e) =>
          onChange({ label: e.target.value, ...(row.isNew ? { key: toKey(e.target.value) } : {}) })
        }
        aria-label="Status name"
        maxLength={32}
        className="h-8 min-w-32 flex-1"
      />
      <span
        className="hidden w-28 truncate font-mono text-[11px] text-fg-subtle md:block"
        title="Status key (used in filters and the API)"
      >
        {row.key}
      </span>
      <NativeSelect
        value={row.category}
        onChange={(e) => onChange({ category: e.target.value as LeadStatusCategory })}
        aria-label="Category"
        className="h-8 w-24 text-[13px]"
      >
        {LEAD_STATUS_CATEGORIES.map((c) => (
          <option key={c} value={c}>
            {CATEGORY_LABELS[c]}
          </option>
        ))}
      </NativeSelect>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Remove ${row.label}`}
        disabled={!canRemove}
        onClick={onRemove}
      >
        <Trash className="size-4" />
      </Button>
    </motion.li>
  );
}

function StatusEditor() {
  const statuses = useAuth((s) => s.me?.organization.leadStatuses);
  const update = useUpdateOrganization();
  const toRows = (list: LeadStatusDef[] | undefined): Row[] =>
    (list ?? []).map((s) => ({ ...s, uid: uid(), isNew: false }));
  const [rows, setRows] = useState<Row[]>(() => toRows(statuses));
  const [syncedStatuses, setSyncedStatuses] = useState(statuses);
  if (statuses !== syncedStatuses) {
    setSyncedStatuses(statuses);
    setRows(toRows(statuses));
  }
  const [error, setError] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const resetRows = () => setRows(toRows(statuses));

  const dirty =
    JSON.stringify(rows.map(({ key, label, color, category }) => ({ key, label, color, category }))) !==
    JSON.stringify(statuses ?? []);

  const patchRow = (id: string, patch: Partial<Row>) =>
    setRows((list) => list.map((r) => (r.uid === id ? { ...r, ...patch } : r)));

  const addRow = () => {
    const taken = new Set(rows.map((r) => r.key));
    let n = rows.length + 1;
    while (taken.has(`status_${n}`)) n++;
    setRows((list) => [
      ...list,
      {
        uid: uid(),
        key: `status_${n}`,
        label: `Status ${n}`,
        color: '#6366f1',
        category: 'open',
        isNew: true,
      },
    ]);
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    setRows((list) => {
      const from = list.findIndex((r) => r.uid === active.id);
      const to = list.findIndex((r) => r.uid === over.id);
      return from < 0 || to < 0 ? list : arrayMove(list, from, to);
    });
  };

  const save = () => {
    const leadStatuses = rows.map(({ key, label, color, category }) => ({
      key,
      label: label.trim(),
      color,
      category,
    }));
    const parsed = updateOrganizationSchema.safeParse({ leadStatuses });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check the statuses');
      return;
    }
    setError(null);
    update.mutate(
      { leadStatuses },
      { onSuccess: () => toast.success('Lead statuses saved'), onError: (e) => setError(e.message) },
    );
  };

  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Lead statuses</CardTitle>
          <CardDescription>
            The columns of your lead board. Drag to reorder; category decides what counts as converted or
            lost.
          </CardDescription>
        </div>
        <Badge>{rows.length} statuses</Badge>
      </CardHeader>
      <CardContent className="space-y-3">
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={rows.map((r) => r.uid)} strategy={verticalListSortingStrategy}>
            <ul className="space-y-2">
              <AnimatePresence initial={false}>
                {rows.map((row) => (
                  <StatusRow
                    key={row.uid}
                    row={row}
                    canRemove={rows.length > 2}
                    onChange={(patch) => patchRow(row.uid, patch)}
                    onRemove={() => setRows((list) => list.filter((r) => r.uid !== row.uid))}
                  />
                ))}
              </AnimatePresence>
            </ul>
          </SortableContext>
        </DndContext>
        <AnimatePresence>
          {error && (
            <motion.p
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              role="alert"
              className="text-sm text-danger"
            >
              {error}
            </motion.p>
          )}
        </AnimatePresence>
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<Plus className="size-4" />}
            onClick={addRow}
            disabled={rows.length >= 20}
          >
            Add status
          </Button>
          <div className="flex gap-2">
            {dirty && (
              <Button variant="ghost" size="sm" onClick={resetRows}>
                Discard
              </Button>
            )}
            <Button size="sm" onClick={save} loading={update.isPending} disabled={!dirty}>
              Save statuses
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export function WorkspacePage() {
  return (
    <div>
      <SettingsSectionHeader
        title="Workspace"
        description="Settings that apply to everyone in this workspace."
      />
      <div className="space-y-6">
        <GeneralSettings />
        <StorageCard />
        <StatusEditor />
      </div>
    </div>
  );
}
