import {
  CUSTOM_FIELD_OPTION_COLORS,
  CUSTOM_FIELD_TYPE_INFO,
  CUSTOM_FIELD_TYPES,
  customFieldCreateSchema,
  customFieldKeyFrom,
  customFieldUpdateSchema,
  DATA_RESOURCE_LABELS,
  type CustomFieldDTO,
  type CustomFieldType,
  type DataResource,
} from '@rankone/shared';
import { Lock } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import type { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Label } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { errorToastId, isApiError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { useCreateCustomField, useCustomFieldUsage, useUpdateCustomField } from './api';
import { CUSTOM_FIELD_TYPE_ICONS, FieldTypeIcon } from './meta';
import { OptionsEditor, optionUid, type OptionDraft } from './OptionsEditor';

/** A starting point for a new field (the empty state's examples). */
export interface FieldPreset {
  label: string;
  type: CustomFieldType;
  options?: string[];
  helpText?: string;
}

interface Draft {
  label: string;
  /** The key typed by the admin; ignored until `keyEdited` (it's derived from the label until then). */
  key: string;
  keyEdited: boolean;
  type: CustomFieldType;
  options: OptionDraft[];
  required: boolean;
  showInList: boolean;
  helpText: string;
}

function initialDraft(field: CustomFieldDTO | null, preset: FieldPreset | null): Draft {
  if (field) {
    return {
      label: field.label,
      key: field.key,
      keyEdited: true,
      type: field.type,
      options: field.options.map((o) => ({ uid: optionUid(), key: o.key, label: o.label, color: o.color })),
      required: field.required,
      showInList: field.showInList,
      helpText: field.helpText ?? '',
    };
  }
  return {
    label: preset?.label ?? '',
    key: '',
    keyEdited: false,
    type: preset?.type ?? 'text',
    options: (preset?.options ?? []).map((label, i) => ({
      uid: optionUid(),
      label,
      color: CUSTOM_FIELD_OPTION_COLORS[i % CUSTOM_FIELD_OPTION_COLORS.length]!,
    })),
    required: false,
    showInList: false,
    helpText: preset?.helpText ?? '',
  };
}

/** What the admin is allowed to type in a key: lowercase letters, digits and _. */
const cleanKey = (v: string) =>
  v
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 40);

type Errors = Record<string, string>;

/**
 * Turns schema issues or server field errors into form errors. Option rows are
 * keyed by uid (their index in the request isn't their index on screen once
 * blank rows are dropped); `options` holds problems with the list itself.
 */
function toErrors(entries: [string, string][], rows: OptionDraft[]): Errors {
  const out: Errors = {};
  for (const [path, message] of entries) {
    const [head, index] = path.split('.');
    const row = head === 'options' && index !== undefined ? rows[Number(index)] : undefined;
    const name = row ? row.uid : head || 'form';
    out[name] ??= message;
  }
  return out;
}

function issueEntries(error: z.ZodError): [string, string][] {
  return error.issues.map((i) => [i.path.join('.'), i.message]);
}

function sameOptions(a: OptionDraft[], b: CustomFieldDTO['options']): boolean {
  return (
    a.length === b.length &&
    a.every((o, i) => o.key === b[i]!.key && o.label.trim() === b[i]!.label && o.color === b[i]!.color)
  );
}

function TypePicker({ value, onChange }: { value: CustomFieldType; onChange: (t: CustomFieldType) => void }) {
  return (
    <fieldset>
      <legend className="text-[13px] font-medium text-fg">Type</legend>
      <div className="mt-1.5 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
        {CUSTOM_FIELD_TYPES.map((t) => {
          const Icon = CUSTOM_FIELD_TYPE_ICONS[t];
          const info = CUSTOM_FIELD_TYPE_INFO[t];
          const selected = t === value;
          return (
            <label
              key={t}
              title={info.description}
              className={cn(
                'relative flex h-10 cursor-pointer items-center gap-2 rounded-lg border px-2.5 text-[13px] transition-colors',
                'has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-primary/20',
                selected
                  ? 'border-primary bg-primary-soft text-fg'
                  : 'border-border text-fg-muted hover:border-border-strong hover:text-fg',
              )}
            >
              <input
                type="radio"
                name="custom-field-type"
                value={t}
                checked={selected}
                onChange={() => onChange(t)}
                className="sr-only"
                aria-describedby="custom-field-type-description"
              />
              <Icon
                aria-hidden
                className={cn('size-4 shrink-0', selected ? 'text-primary' : 'text-fg-subtle')}
              />
              <span className="truncate font-medium">{info.label}</span>
              {selected && (
                <motion.span
                  layoutId="custom-field-type-ring"
                  className="pointer-events-none absolute inset-0 rounded-lg ring-1 ring-primary"
                  transition={{ type: 'spring', stiffness: 500, damping: 38 }}
                />
              )}
            </label>
          );
        })}
      </div>
      <AnimatePresence mode="wait" initial={false}>
        <motion.p
          key={value}
          id="custom-field-type-description"
          initial={{ opacity: 0, y: -2 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.12 }}
          className="mt-1.5 text-xs text-fg-subtle"
        >
          {CUSTOM_FIELD_TYPE_INFO[value].description}
        </motion.p>
      </AnimatePresence>
    </fieldset>
  );
}

function ToggleRow({
  id,
  title,
  description,
  checked,
  onChange,
  disabled,
}: {
  id: string;
  title: string;
  description: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className={cn('flex items-start justify-between gap-4 py-3', disabled && 'opacity-60')}>
      <label htmlFor={id} className={cn('min-w-0', !disabled && 'cursor-pointer')}>
        <span className="block text-[13px] font-medium text-fg">{title}</span>
        <span className="mt-0.5 block text-xs text-fg-subtle">{description}</span>
      </label>
      <Switch id={id} checked={checked} onCheckedChange={onChange} disabled={disabled} className="mt-0.5" />
    </div>
  );
}

/**
 * Create or edit a custom field. The key, type and record type are fixed once
 * a field exists, so they're read-only when editing.
 */
export function CustomFieldDialog({
  open,
  onOpenChange,
  session,
  resource,
  field,
  preset,
  siblings,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Changes each time the dialog opens, to start from a fresh draft. */
  session: number;
  resource: DataResource;
  field: CustomFieldDTO | null;
  preset: FieldPreset | null;
  /** The record type's other fields (their keys are taken). */
  siblings: readonly CustomFieldDTO[];
}) {
  const create = useCreateCustomField();
  const update = useUpdateCustomField();
  const usage = useCustomFieldUsage(open && field ? field.id : null);
  const [draft, setDraft] = useState(() => initialDraft(field, preset));
  const [errors, setErrors] = useState<Errors>({});
  const [seen, setSeen] = useState(session);
  if (session !== seen) {
    setSeen(session);
    setDraft(initialDraft(field, preset));
    setErrors({});
  }

  const editing = field !== null;
  const nouns = DATA_RESOURCE_LABELS[resource];
  const noun = (n: number) => (n === 1 ? nouns.singular : nouns.plural);
  const info = CUSTOM_FIELD_TYPE_INFO[draft.type];
  const taken = useMemo(
    () => siblings.filter((f) => f.id !== field?.id).map((f) => f.key),
    [siblings, field],
  );
  const key = editing
    ? (field?.key ?? '')
    : draft.keyEdited
      ? draft.key
      : draft.label.trim()
        ? customFieldKeyFrom(draft.label, taken)
        : '';
  const pending = create.isPending || update.isPending;

  const set = <K extends keyof Draft>(name: K, value: Draft[K], clear: string = name) => {
    setDraft((d) => ({ ...d, [name]: value }));
    if (errors[clear]) setErrors(({ [clear]: _, ...rest }) => rest);
  };

  // Blank rows the admin added but never named are dropped rather than reported.
  const rows = draft.options.filter((o) => o.key || o.label.trim());
  const optionsBody = rows.map((o) => ({ ...(o.key ? { key: o.key } : {}), label: o.label, color: o.color }));
  const required = draft.type === 'checkbox' ? false : draft.required;
  const helpText = draft.helpText.trim();

  const updateBody = field
    ? {
        ...(draft.label.trim() !== field.label ? { label: draft.label } : {}),
        ...(info.hasOptions && !sameOptions(rows, field.options) ? { options: optionsBody } : {}),
        ...(required !== field.required ? { required } : {}),
        ...(helpText !== (field.helpText ?? '') ? { helpText: draft.helpText } : {}),
        ...(draft.showInList !== field.showInList ? { showInList: draft.showInList } : {}),
      }
    : null;
  const dirty = !updateBody || Object.keys(updateBody).length > 0;

  const removedInUse = field
    ? field.options.filter((o) => !rows.some((r) => r.key === o.key) && (usage.data?.options[o.key] ?? 0) > 0)
    : [];

  const submit = async () => {
    try {
      if (field && updateBody) {
        const parsed = customFieldUpdateSchema.safeParse(updateBody);
        if (!parsed.success) return setErrors(toErrors(issueEntries(parsed.error), rows));
        setErrors({});
        await update.mutateAsync({ id: field.id, body: updateBody });
        toast.success(`${draft.label.trim()} saved`);
      } else {
        const body = {
          resource,
          label: draft.label,
          ...(key ? { key } : {}),
          type: draft.type,
          ...(info.hasOptions ? { options: optionsBody } : {}),
          required,
          helpText: draft.helpText,
          showInList: draft.showInList,
        };
        const parsed = customFieldCreateSchema.safeParse(body);
        if (!parsed.success) return setErrors(toErrors(issueEntries(parsed.error), rows));
        setErrors({});
        const created = await create.mutateAsync(body);
        toast.success(`${created.label} added to ${nouns.plural}`);
      }
      onOpenChange(false);
    } catch (error) {
      if (isApiError(error) && error.status === 402) return; // the upgrade dialog opens on its own
      if (isApiError(error) && error.code === 'CONFLICT' && error.details?.field === 'key') {
        setErrors({ key: `Another ${nouns.singular} field already uses this key` });
        return;
      }
      if (isApiError(error) && error.code === 'VALIDATION_ERROR' && error.fields) {
        const entries = Object.entries(error.fields).flatMap(([path, messages]) =>
          messages[0] ? [[path, messages[0]] as [string, string]] : [],
        );
        if (entries.length) return setErrors(toErrors(entries, rows));
      }
      toast.error(error instanceof Error ? error.message : 'Something went wrong', {
        id: errorToastId(error),
      });
    }
  };

  const records = usage.data?.records ?? 0;

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      className="sm:max-w-xl"
      title={editing ? `Edit ${field.label}` : `New ${nouns.singular} field`}
      description={
        editing
          ? usage.data
            ? `Set on ${records.toLocaleString()} ${noun(records)}.`
            : `A custom field on ${nouns.plural}.`
          : `Capture something extra on every ${nouns.singular}. It appears in forms, on record pages and in lists.`
      }
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" form="custom-field-form" loading={pending} disabled={!dirty}>
            {editing ? 'Save changes' : 'Create field'}
          </Button>
        </>
      }
    >
      <form
        id="custom-field-form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        className="space-y-5"
      >
        <div className="grid gap-4 sm:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <Field label="Name" htmlFor="custom-field-label" error={errors.label}>
            <Input
              id="custom-field-label"
              autoFocus
              autoComplete="off"
              maxLength={60}
              placeholder="e.g. Budget range"
              aria-invalid={!!errors.label}
              value={draft.label}
              onChange={(e) => set('label', e.target.value)}
            />
          </Field>
          <Field
            label="Key"
            htmlFor="custom-field-key"
            error={errors.key}
            hint={editing ? "Keys can't change" : 'Used by the API and imports'}
          >
            {editing ? (
              <div
                id="custom-field-key"
                className="flex h-9 items-center gap-2 rounded-lg border border-dashed border-border bg-surface-2/50 px-3 font-mono text-[13px] text-fg-muted"
              >
                <Lock aria-hidden className="size-3.5 shrink-0 text-fg-subtle" />
                <span className="truncate">{key}</span>
              </div>
            ) : (
              <Input
                id="custom-field-key"
                autoComplete="off"
                spellCheck={false}
                maxLength={40}
                placeholder="budget_range"
                className="font-mono text-[13px]"
                aria-invalid={!!errors.key}
                value={key}
                onChange={(e) => {
                  setDraft((d) => ({ ...d, key: cleanKey(e.target.value), keyEdited: true }));
                  if (errors.key) setErrors(({ key: _, ...rest }) => rest);
                }}
              />
            )}
          </Field>
        </div>

        {editing ? (
          <div>
            <Label>Type</Label>
            <div className="mt-1.5 flex items-center gap-3 rounded-lg border border-dashed border-border bg-surface-2/50 p-2 pr-3">
              <FieldTypeIcon type={draft.type} className="bg-surface" />
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-medium">{info.label}</p>
                <p className="truncate text-xs text-fg-subtle">{info.description}</p>
              </div>
              <Lock aria-label="Can't be changed" className="size-3.5 shrink-0 text-fg-subtle" />
            </div>
          </div>
        ) : (
          <TypePicker
            value={draft.type}
            onChange={(type) => {
              setDraft((d) => ({
                ...d,
                type,
                // Start a dropdown with one empty option ready to type into.
                options:
                  CUSTOM_FIELD_TYPE_INFO[type].hasOptions && d.options.length === 0
                    ? [{ uid: optionUid(), label: '', color: CUSTOM_FIELD_OPTION_COLORS[0] }]
                    : d.options,
              }));
              setErrors({});
            }}
          />
        )}

        <AnimatePresence initial={false}>
          {info.hasOptions && (
            <motion.div
              key="options"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="-mx-1 overflow-hidden px-1"
            >
              <div className="rounded-xl border border-border bg-surface-2/40 p-3">
                <div className="mb-2 flex items-baseline justify-between gap-2">
                  <Label>Options</Label>
                  <span className="text-[11px] text-fg-subtle tabular">{rows.length} / 50</span>
                </div>
                <OptionsEditor
                  options={draft.options}
                  onChange={(options) => {
                    setDraft((d) => ({ ...d, options }));
                    // Option problems are re-checked on save; clear them as soon as the list changes.
                    const uids = new Set(draft.options.map((o) => o.uid));
                    setErrors(({ options: _, ...rest }) =>
                      Object.fromEntries(Object.entries(rest).filter(([k]) => !uids.has(k))),
                    );
                  }}
                  usage={usage.data?.options}
                  noun={noun}
                  errors={errors}
                  listError={errors.options}
                />
              </div>
              {removedInUse.length > 0 && (
                <p role="status" className="mt-2 text-xs text-warning">
                  Saving clears {removedInUse.map((o) => o.label).join(', ')} from{' '}
                  {removedInUse.reduce((n, o) => n + (usage.data?.options[o.key] ?? 0), 0).toLocaleString()}{' '}
                  {nouns.plural}.
                </p>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        <Field
          label="Help text"
          htmlFor="custom-field-help"
          error={errors.helpText}
          hint="Shown under the field in forms"
          optional
        >
          <Input
            id="custom-field-help"
            maxLength={200}
            placeholder="e.g. Their expected annual spend"
            aria-invalid={!!errors.helpText}
            value={draft.helpText}
            onChange={(e) => set('helpText', e.target.value)}
          />
        </Field>

        <div className="divide-y divide-border rounded-xl border border-border px-3.5">
          <ToggleRow
            id="custom-field-required"
            title="Required"
            description={
              draft.type === 'checkbox'
                ? "A checkbox is always yes or no, so it can't be required."
                : `People must fill it in when they add a ${nouns.singular}.`
            }
            checked={required}
            onChange={(v) => set('required', v)}
            disabled={draft.type === 'checkbox'}
          />
          <ToggleRow
            id="custom-field-column"
            title="Show as a column by default"
            description="Adds it to the list for people who haven't picked their own columns."
            checked={draft.showInList}
            onChange={(v) => set('showInList', v)}
          />
        </div>
        {(errors.required || errors.form || errors.type || errors.resource) && (
          <p role="alert" className="text-xs text-danger">
            {errors.required ?? errors.type ?? errors.resource ?? errors.form}
          </p>
        )}
      </form>
    </Dialog>
  );
}
