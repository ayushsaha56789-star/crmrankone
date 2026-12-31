import {
  type CustomFieldDTO,
  type CustomFieldValue as StoredValue,
  type CustomFieldValues,
  type DataResource,
} from '@rankone/shared';
import { ArrowRight, Check, CircleHelp, Pencil, Plus, Settings2, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { staggerContainer, fadeUp } from '@/components/motion/variants';
import { Button, buttonClasses } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Kbd } from '@/components/ui/kbd';
import { Tooltip } from '@/components/ui/menu';
import { Switch } from '@/components/ui/switch';
import { usePermission } from '@/hooks/usePermission';
import { errorToastId, isApiError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { useCustomFields } from './api';
import { CustomFieldInput, type CustomFieldInputValue } from './CustomFieldInput';
import { CustomFieldValue } from './CustomFieldValue';
import { checkCustomFields, sameCustomFieldValue } from './form';
import { CUSTOM_FIELD_TYPE_ICONS } from './meta';

export type CustomFieldPatch = Record<string, StoredValue | null>;

const NOUN: Record<DataResource, string> = {
  leads: 'lead',
  companies: 'company',
  contacts: 'contact',
  deals: 'deal',
};
const WIDE = new Set<CustomFieldDTO['type']>(['textarea', 'multiselect']);

/** The message to show inline for a failed save, or null when it isn't about this field. */
function inlineMessage(error: unknown, key: string): string | null {
  if (!isApiError(error) || error.code !== 'VALIDATION_ERROR') return null;
  const fields = error.fields ?? {};
  return fields[`customFields.${key}`]?.[0] ?? fields.customFields?.[0] ?? error.message;
}

function reportError(error: unknown) {
  if (isApiError(error) && error.status === 402) return; // the upgrade dialog handles it
  toast.error(error instanceof Error ? error.message : 'Something went wrong', { id: errorToastId(error) });
}

interface EditorProps {
  field: CustomFieldDTO;
  initial: StoredValue | null;
  onSave: (value: StoredValue | null) => Promise<void>;
  onCancel: () => void;
}

/** In-place editor: Enter (Ctrl/⌘+Enter in long text) or Save to store, Esc to cancel. */
function InlineEditor({ field, initial, onSave, onCancel }: EditorProps) {
  const [draft, setDraft] = useState<CustomFieldInputValue>(initial);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const picked = useRef(false);
  const id = `cf-inline-${field.key}`;
  // A dropdown saves as soon as an option is picked; closing it without picking cancels.
  // (Radix reports the picked value before it reports the menu closing.)
  const pickToSave = field.type === 'select';

  const save = async (value: CustomFieldInputValue = draft) => {
    if (saving) return;
    if (sameCustomFieldValue(value, initial)) return onCancel();
    const check = checkCustomFields([field], { [field.key]: value }, 'update', { [field.key]: initial });
    const problem = check.errors[field.key];
    if (problem) {
      setError(problem);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave(check.values[field.key] ?? null);
    } catch (e) {
      const message = inlineMessage(e, field.key);
      if (message) setError(message);
      else reportError(e);
      setSaving(false);
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    // Keys pressed inside a portalled dropdown bubble here through React; let the menu have them.
    if (!box.current?.contains(e.target as Node)) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onCancel();
    } else if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      const target = e.target as HTMLElement;
      const submits =
        target instanceof HTMLTextAreaElement ? e.metaKey || e.ctrlKey : target instanceof HTMLInputElement;
      if (submits) {
        e.preventDefault();
        void save();
      }
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: -2 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.14 }}
      className="-mx-1"
    >
      <div ref={box} onKeyDown={onKeyDown} className="flex items-start gap-1.5">
        <div className="min-w-0 flex-1">
          <CustomFieldInput
            field={field}
            id={id}
            value={draft}
            autoFocus
            invalid={!!error}
            disabled={saving}
            aria-label={field.label}
            aria-describedby={error ? `${id}-error` : undefined}
            onChange={(v) => {
              picked.current = true;
              setDraft(v);
              setError(null);
              if (pickToSave) void save(v);
            }}
            menu={{
              defaultOpen: field.type === 'select' || field.type === 'multiselect',
              onOpenChange: pickToSave ? (open) => !open && !picked.current && onCancel() : undefined,
            }}
          />
        </div>
        {!pickToSave && (
          <>
            <Button
              size="icon-sm"
              aria-label={`Save ${field.label}`}
              loading={saving}
              onClick={() => void save()}
            >
              <Check className="size-4" />
            </Button>
            <Button size="icon-sm" variant="ghost" aria-label="Cancel" disabled={saving} onClick={onCancel}>
              <X className="size-4" />
            </Button>
          </>
        )}
      </div>
      <AnimatePresence initial={false}>
        {error ? (
          <motion.p
            key="error"
            id={`${id}-error`}
            role="alert"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="mt-1 text-xs text-danger"
          >
            {error}
          </motion.p>
        ) : (
          !pickToSave && (
            <p className="mt-1 hidden items-center gap-1 text-[11px] text-fg-subtle sm:flex">
              <Kbd>{field.type === 'textarea' ? 'Ctrl ↵' : '↵'}</Kbd> to save <Kbd>Esc</Kbd> to cancel
            </p>
          )
        )}
      </AnimatePresence>
    </motion.div>
  );
}

function FieldRow({
  field,
  value,
  canEdit,
  editing,
  onEdit,
  onSave,
  onCancel,
}: {
  field: CustomFieldDTO;
  value: StoredValue | null;
  canEdit: boolean;
  editing: boolean;
  onEdit: () => void;
  onSave: (value: StoredValue | null) => Promise<void>;
  onCancel: () => void;
}) {
  const Icon = CUSTOM_FIELD_TYPE_ICONS[field.type];
  const editButton = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const [toggling, setToggling] = useState(false);

  // After saving or cancelling, put focus back on the value's edit button.
  useEffect(() => {
    if (editing || !restoreFocus.current) return;
    restoreFocus.current = false;
    editButton.current?.focus();
  }, [editing]);

  let body;
  if (field.type === 'checkbox' && canEdit) {
    // Yes/no flips in place: no editor needed.
    body = (
      <div className="flex min-h-8 items-center gap-2.5">
        <Switch
          checked={value === true}
          disabled={toggling}
          label={field.label}
          onCheckedChange={async (on) => {
            setToggling(true);
            await onSave(on).catch(() => undefined);
            setToggling(false);
          }}
        />
        <CustomFieldValue field={field} value={value} className="text-sm" />
      </div>
    );
  } else if (editing) {
    body = (
      <InlineEditor
        field={field}
        initial={value}
        onSave={async (v) => {
          restoreFocus.current = true;
          await onSave(v).catch((e: unknown) => {
            restoreFocus.current = false;
            throw e;
          });
        }}
        onCancel={() => {
          restoreFocus.current = true;
          onCancel();
        }}
      />
    );
  } else if (canEdit) {
    body = (
      <div
        onClick={onEdit}
        className="group -mx-2 flex min-h-8 cursor-pointer items-center gap-2 rounded-lg px-2 py-1 transition-colors hover:bg-surface-2"
      >
        <div className="min-w-0 flex-1 text-sm break-words text-fg">
          <CustomFieldValue field={field} value={value} />
        </div>
        <button
          ref={editButton}
          type="button"
          aria-label={`Edit ${field.label}`}
          onClick={(e) => {
            e.stopPropagation();
            onEdit();
          }}
          className="flex size-6 shrink-0 items-center justify-center rounded-md text-fg-subtle opacity-0 transition group-hover:opacity-100 hover:bg-surface-3 hover:text-fg focus-visible:opacity-100 [@media(hover:none)]:opacity-60"
        >
          <Pencil className="size-3.5" />
        </button>
      </div>
    );
  } else {
    body = (
      <div className="flex min-h-8 items-center py-1 text-sm break-words text-fg">
        <CustomFieldValue field={field} value={value} />
      </div>
    );
  }

  return (
    <motion.div variants={fadeUp} className={cn('min-w-0 py-1.5', WIDE.has(field.type) && 'sm:col-span-2')}>
      <dt className="flex items-center gap-1.5 text-xs text-fg-subtle">
        <Icon aria-hidden className="size-3.5" />
        <span className="truncate">{field.label}</span>
        {field.helpText && (
          <Tooltip content={field.helpText}>
            <button
              type="button"
              aria-label={`About ${field.label}`}
              className="rounded text-fg-subtle hover:text-fg"
            >
              <CircleHelp className="size-3" />
            </button>
          </Tooltip>
        )}
      </dt>
      <dd className="mt-0.5">{body}</dd>
    </motion.div>
  );
}

/**
 * The "Custom fields" card on a record's overview. Values can be edited in
 * place when the user may edit the record. With no fields defined, admins get
 * a hint linking to the settings page and everyone else sees nothing.
 */
export function CustomFieldsCard({
  resource,
  values,
  canEdit,
  onSave,
  className,
}: {
  resource: DataResource;
  values: CustomFieldValues | null | undefined;
  canEdit: boolean;
  /** PATCHes `{ customFields: patch }` on the record (the update mutation's mutateAsync). */
  onSave: (patch: CustomFieldPatch) => Promise<unknown>;
  className?: string;
}) {
  const query = useCustomFields(resource);
  const isAdmin = usePermission('settings:manage');
  const [editing, setEditing] = useState<string | null>(null);
  const fields = query.data ?? [];
  const settingsPath = `/settings/fields?resource=${resource}`;

  if (query.isLoading || query.isError) return null;

  if (!fields.length) {
    if (!isAdmin) return null;
    return (
      <Link
        to={settingsPath}
        className={cn(
          'group flex items-center gap-3 rounded-2xl border border-dashed border-border px-5 py-3.5 text-sm transition-colors hover:border-primary/40 hover:bg-surface',
          className,
        )}
      >
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
          <Plus className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-medium text-fg">Add custom fields</span>
          <span className="block text-xs text-fg-subtle">
            Track the details your team cares about on every {NOUN[resource]}.
          </span>
        </span>
        <ArrowRight className="size-4 shrink-0 text-fg-subtle transition group-hover:translate-x-0.5 group-hover:text-primary" />
      </Link>
    );
  }

  const save = async (field: CustomFieldDTO, value: StoredValue | null) => {
    try {
      await onSave({ [field.key]: value });
    } catch (error) {
      if (field.type === 'checkbox') reportError(error);
      throw error;
    }
    setEditing(null);
    toast.success(value === null ? `${field.label} cleared` : `${field.label} updated`);
  };

  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle>Custom fields</CardTitle>
        {isAdmin && (
          <Link
            to={settingsPath}
            className={buttonClasses('ghost', 'xs', '-mt-1 -mr-2 text-fg-subtle')}
            aria-label="Manage custom fields"
          >
            <Settings2 className="size-3.5" /> Manage
          </Link>
        )}
      </CardHeader>
      <CardContent className="pt-2">
        <motion.dl
          variants={staggerContainer}
          initial="hidden"
          animate="show"
          className="grid gap-x-8 gap-y-1 sm:grid-cols-2"
        >
          {fields.map((f) => (
            <FieldRow
              key={f.id}
              field={f}
              value={values?.[f.key] ?? null}
              canEdit={canEdit}
              editing={editing === f.key}
              onEdit={() => setEditing(f.key)}
              onCancel={() => setEditing((k) => (k === f.key ? null : k))}
              onSave={(v) => save(f, v)}
            />
          ))}
        </motion.dl>
      </CardContent>
    </Card>
  );
}
