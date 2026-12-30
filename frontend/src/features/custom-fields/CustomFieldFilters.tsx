import {
  CUSTOM_FIELD_TYPE_INFO,
  type CfFilter,
  type CustomFieldDTO,
  type DataResource,
} from '@rankone/shared';
import { ArrowLeft, ListFilterPlus, Search, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useId, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/menu';
import { useCurrency } from '@/features/leads/hooks';
import { cn } from '@/lib/utils';
import { useCustomFields } from './api';
import {
  CF_FILTER_LIMIT,
  conditionError,
  conditionFromFilters,
  conditionKinds,
  describeCondition,
  emptyCondition,
  exceedsLimit,
  filtersFromCondition,
  groupCfFilters,
  replaceFieldFilters,
  type CfCondition,
  type CfConditionKind,
} from './filter-utils';
import { CUSTOM_FIELD_TYPE_ICONS } from './meta';

function currencySymbol(currency: string): string {
  try {
    return (
      new Intl.NumberFormat(undefined, { style: 'currency', currency })
        .formatToParts(0)
        .find((p) => p.type === 'currency')?.value ?? currency
    );
  } catch {
    return currency;
  }
}

const KIND_LABELS: Record<Exclude<CfConditionKind, 'checked'>, string> = {
  options: 'is any of',
  range: 'is between',
  contains: 'contains',
  equals: 'is exactly',
  set: 'is set',
  empty: 'is empty',
};

function kindLabel(field: CustomFieldDTO, kind: CfConditionKind): string {
  if (kind === 'options' && field.type === 'multiselect') return 'includes any of';
  if (kind === 'range' && field.type === 'date') return 'is in a date range';
  if (kind === 'range') return 'is in a range';
  return kind === 'checked' ? '' : KIND_LABELS[kind];
}

/** A radio row in the condition list. */
function ConditionOption({
  label,
  selected,
  onSelect,
  children,
}: {
  label: string;
  selected: boolean;
  onSelect: () => void;
  children?: ReactNode;
}) {
  return (
    <div className={cn('rounded-lg transition-colors', selected && 'bg-surface-2/70')}>
      <button
        type="button"
        role="radio"
        aria-checked={selected}
        onClick={onSelect}
        className="flex h-8 w-full items-center gap-2.5 rounded-lg px-2 text-left text-sm text-fg outline-none hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-primary/40"
      >
        <span
          className={cn(
            'flex size-4 shrink-0 items-center justify-center rounded-full border transition-colors',
            selected ? 'border-primary' : 'border-border-strong',
          )}
        >
          <motion.span
            initial={false}
            animate={{ scale: selected ? 1 : 0 }}
            transition={{ type: 'spring', stiffness: 600, damping: 30 }}
            className="size-2 rounded-full bg-primary"
          />
        </span>
        {label}
      </button>
      <AnimatePresence initial={false}>
        {selected && children && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="overflow-hidden"
          >
            <div className="px-2 pt-1 pb-2">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function OptionsInput({
  field,
  values,
  onChange,
}: {
  field: CustomFieldDTO;
  values: string[];
  onChange: (values: string[]) => void;
}) {
  const [term, setTerm] = useState('');
  const visible = field.options.filter((o) => o.label.toLowerCase().includes(term.trim().toLowerCase()));
  const toggle = (key: string) =>
    onChange(values.includes(key) ? values.filter((v) => v !== key) : [...values, key]);
  return (
    <div>
      {field.options.length > 8 && (
        <Input
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          placeholder="Search options…"
          aria-label={`Search ${field.label} options`}
          className="mb-1 h-8"
        />
      )}
      <div className="max-h-48 overflow-y-auto" role="group" aria-label={`${field.label} options`}>
        {visible.map((o) => {
          const on = values.includes(o.key);
          return (
            <label
              key={o.key}
              className="flex h-8 cursor-pointer items-center gap-2.5 rounded-md px-1.5 text-sm hover:bg-surface-3/60"
            >
              <Checkbox checked={on} onCheckedChange={() => toggle(o.key)} label={o.label} />
              <span
                className="size-2 shrink-0 rounded-full"
                style={{ backgroundColor: o.color }}
                aria-hidden
              />
              <span className="truncate">{o.label}</span>
            </label>
          );
        })}
        {visible.length === 0 && (
          <p className="px-2 py-3 text-center text-xs text-fg-subtle">No options match</p>
        )}
      </div>
    </div>
  );
}

function RangeInput({
  field,
  min,
  max,
  onChange,
}: {
  field: CustomFieldDTO;
  min: string;
  max: string;
  onChange: (min: string, max: string) => void;
}) {
  const currency = useCurrency();
  const id = useId();
  const date = field.type === 'date';
  const prefix =
    field.type === 'currency' ? (
      <span className="text-xs font-medium">{currencySymbol(currency)}</span>
    ) : undefined;
  const common = date
    ? { type: 'date' as const }
    : { type: 'number' as const, inputMode: 'decimal' as const, step: 'any' };
  return (
    <div className="grid grid-cols-2 gap-2">
      <label htmlFor={`${id}-min`} className="block">
        <span className="mb-1 block text-[11px] font-medium text-fg-subtle">{date ? 'From' : 'Min'}</span>
        <Input
          id={`${id}-min`}
          {...common}
          value={min}
          max={date && max ? max : undefined}
          onChange={(e) => onChange(e.target.value, max)}
          leftIcon={prefix}
          placeholder={date ? undefined : 'Any'}
          className="h-8 text-[13px]"
        />
      </label>
      <label htmlFor={`${id}-max`} className="block">
        <span className="mb-1 block text-[11px] font-medium text-fg-subtle">{date ? 'To' : 'Max'}</span>
        <Input
          id={`${id}-max`}
          {...common}
          value={max}
          min={date && min ? min : undefined}
          onChange={(e) => onChange(min, e.target.value)}
          leftIcon={prefix}
          placeholder={date ? undefined : 'Any'}
          className="h-8 text-[13px]"
        />
      </label>
    </div>
  );
}

/** Picks a condition for one field and applies it. */
function ConditionEditor({
  field,
  filters,
  onApply,
  onBack,
}: {
  field: CustomFieldDTO;
  /** Every custom-field filter on the list, to check the limit. */
  filters: string[];
  onApply: (next: CfFilter[]) => void;
  onBack?: () => void;
}) {
  const kinds = conditionKinds(field);
  const existing = useMemo(
    () => conditionFromFilters(field, groupCfFilters(filters).get(field.key) ?? []),
    [field, filters],
  );
  const [condition, setCondition] = useState<CfCondition>(existing ?? emptyCondition(kinds[0]!));
  const Icon = CUSTOM_FIELD_TYPE_ICONS[field.type];
  const next = filtersFromCondition(field, condition);
  const error = conditionError(field, condition);
  const tooMany = next.length > 0 && exceedsLimit(filters, field.key, next);
  const canApply = next.length > 0 && !error && !tooMany;

  const choose = (kind: CfConditionKind) => {
    if (kind !== condition.kind) setCondition(emptyCondition(kind));
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (canApply) onApply(next);
  };

  const inputs = (kind: CfConditionKind): ReactNode => {
    if (condition.kind !== kind) return null;
    switch (condition.kind) {
      case 'options':
        return (
          <OptionsInput
            field={field}
            values={condition.values}
            onChange={(values) => setCondition({ kind: 'options', values })}
          />
        );
      case 'range':
        return (
          <RangeInput
            field={field}
            min={condition.min}
            max={condition.max}
            onChange={(min, max) => setCondition({ kind: 'range', min, max })}
          />
        );
      case 'contains':
      case 'equals': {
        const kindNow = condition.kind;
        return (
          <Input
            autoFocus
            value={condition.value}
            onChange={(e) => setCondition({ kind: kindNow, value: e.target.value })}
            placeholder="Type a value…"
            aria-label={`${field.label} ${KIND_LABELS[kindNow]}`}
            className="h-8 text-[13px]"
            maxLength={200}
          />
        );
      }
      default:
        return null;
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col">
      <div className="flex items-center gap-2 border-b border-border px-2 pt-1 pb-2">
        {onBack && (
          <Button variant="ghost" size="icon-xs" aria-label="Back to fields" onClick={onBack}>
            <ArrowLeft className="size-4" />
          </Button>
        )}
        <Icon className="size-4 shrink-0 text-fg-subtle" aria-hidden />
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{field.label}</span>
        <span className="shrink-0 text-[11px] text-fg-subtle">
          {CUSTOM_FIELD_TYPE_INFO[field.type].label}
        </span>
      </div>
      <div
        role="radiogroup"
        aria-label={`Condition for ${field.label}`}
        className="flex flex-col gap-0.5 p-1"
      >
        {kinds[0] === 'checked'
          ? [true, false].map((value) => (
              <ConditionOption
                key={String(value)}
                label={value ? 'is checked' : 'is not checked'}
                selected={condition.kind === 'checked' && condition.value === value}
                onSelect={() => setCondition({ kind: 'checked', value })}
              />
            ))
          : kinds.map((kind) => (
              <ConditionOption
                key={kind}
                label={kindLabel(field, kind)}
                selected={condition.kind === kind}
                onSelect={() => choose(kind)}
              >
                {inputs(kind)}
              </ConditionOption>
            ))}
      </div>
      {(error || tooMany) && (
        <p role="alert" className="px-3 pb-1 text-xs text-danger">
          {error ?? `A list takes up to ${CF_FILTER_LIMIT} custom field filters. Remove one first.`}
        </p>
      )}
      <div className="flex items-center justify-end gap-2 border-t border-border px-2 pt-2 pb-1">
        <Button type="submit" size="xs" disabled={!canApply}>
          {existing ? 'Update filter' : 'Apply filter'}
        </Button>
      </div>
    </form>
  );
}

const chipBase = 'inline-flex h-8 items-center rounded-lg border text-[13px] font-medium transition-colors';

/** One active custom-field condition: click to edit, × to remove. */
function FilterChip({
  fieldKey,
  field,
  text,
  filters,
  onChange,
}: {
  fieldKey: string;
  /** Undefined for a field that was deleted. */
  field: CustomFieldDTO | undefined;
  text: string;
  filters: string[];
  onChange: (cf: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const remove = () => onChange(replaceFieldFilters(filters, fieldKey, []));
  return (
    <motion.span
      layout
      initial={{ opacity: 0, scale: 0.92 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.92 }}
      transition={{ duration: 0.16 }}
      className={cn(chipBase, 'max-w-full border-primary/40 bg-primary-soft text-primary')}
    >
      {field ? (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="h-full max-w-64 truncate rounded-l-lg pr-1.5 pl-2.5 hover:brightness-95 dark:hover:brightness-125"
              title={text}
            >
              {text}
            </button>
          </PopoverTrigger>
          <PopoverContent className="w-[min(18rem,calc(100vw-2rem))] p-1" collisionPadding={12}>
            <ConditionEditor
              field={field}
              filters={filters}
              onApply={(next) => {
                onChange(replaceFieldFilters(filters, field.key, next));
                setOpen(false);
              }}
            />
          </PopoverContent>
        </Popover>
      ) : (
        <span className="max-w-64 truncate pr-1.5 pl-2.5" title={text}>
          {text}
        </span>
      )}
      <button
        type="button"
        onClick={remove}
        aria-label={`Remove filter: ${text}`}
        className="flex h-full items-center rounded-r-lg border-l border-primary/20 px-1.5 hover:bg-primary/10"
      >
        <X className="size-3.5" />
      </button>
    </motion.span>
  );
}

/** "+ Custom field": pick a field, then its condition. */
function AddFilter({
  fields,
  filters,
  onChange,
}: {
  fields: CustomFieldDTO[];
  filters: string[];
  onChange: (cf: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<CustomFieldDTO | null>(null);
  const [term, setTerm] = useState('');
  const active = groupCfFilters(filters);
  const needle = term.trim().toLowerCase();
  const visible = fields.filter((f) => f.label.toLowerCase().includes(needle));

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setPicked(null);
          setTerm('');
        }
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            chipBase,
            'gap-1.5 border-dashed border-border-strong px-2.5 text-fg-muted hover:border-solid hover:bg-surface-2 hover:text-fg',
          )}
        >
          <ListFilterPlus className="size-3.5" />
          Custom field
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-[min(18rem,calc(100vw-2rem))] p-1" collisionPadding={12}>
        {picked ? (
          <ConditionEditor
            key={picked.key}
            field={picked}
            filters={filters}
            onBack={() => setPicked(null)}
            onApply={(next) => {
              onChange(replaceFieldFilters(filters, picked.key, next));
              setOpen(false);
              setPicked(null);
              setTerm('');
            }}
          />
        ) : (
          <div>
            <p className="px-2 pt-1.5 pb-1 text-[11px] font-medium text-fg-subtle">
              Filter by a custom field
            </p>
            {fields.length > 7 && (
              <div className="p-1">
                <Input
                  value={term}
                  onChange={(e) => setTerm(e.target.value)}
                  placeholder="Search fields…"
                  aria-label="Search custom fields"
                  leftIcon={<Search />}
                  className="h-8"
                  autoFocus
                />
              </div>
            )}
            <div className="max-h-72 overflow-y-auto py-1">
              {visible.map((f) => {
                const Icon = CUSTOM_FIELD_TYPE_ICONS[f.type];
                return (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => setPicked(f)}
                    className="flex h-8 w-full items-center gap-2.5 rounded-lg px-2 text-left text-sm text-fg outline-none hover:bg-surface-2 focus-visible:bg-surface-2"
                  >
                    <Icon className="size-4 shrink-0 text-fg-subtle" aria-hidden />
                    <span className="min-w-0 flex-1 truncate">{f.label}</span>
                    {active.has(f.key) && (
                      <span className="size-1.5 shrink-0 rounded-full bg-primary" aria-label="Filtered" />
                    )}
                  </button>
                );
              })}
              {visible.length === 0 && (
                <p className="px-3 py-4 text-center text-xs text-fg-subtle">No fields match</p>
              )}
            </div>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

/**
 * Custom-field filters for a list's filter bar: a chip per active condition
 * ("Tier is Gold or Silver") and a button to add one. `value` is the list's
 * `cf` filters; `onChange` gets the new list (it goes back into the URL).
 */
export function CustomFieldFilters({
  resource,
  value,
  onChange,
}: {
  resource: DataResource;
  value: string[];
  onChange: (cf: string[]) => void;
}) {
  const query = useCustomFields(resource);
  const fields = useMemo(() => query.data ?? [], [query.data]);
  const currency = useCurrency();
  const byKey = useMemo(() => new Map(fields.map((f) => [f.key, f])), [fields]);
  const groups = [...groupCfFilters(value)];

  const chips = groups.flatMap(([key, filters]): { key: string; field?: CustomFieldDTO; text: string }[] => {
    const field = byKey.get(key);
    if (!field) {
      // Still loading, or a field that was deleted (the API ignores those). Offer a way out.
      if (!query.isSuccess) return [];
      return [{ key, text: 'Removed field' }];
    }
    const condition = conditionFromFilters(field, filters);
    return condition ? [{ key, field, text: describeCondition(field, condition, { currency }) }] : [];
  });

  if (!fields.length && !chips.length) return null;

  return (
    <>
      <AnimatePresence initial={false}>
        {chips.map((chip) => (
          <FilterChip
            key={chip.key}
            fieldKey={chip.key}
            field={chip.field}
            text={chip.text}
            filters={value}
            onChange={onChange}
          />
        ))}
      </AnimatePresence>
      {fields.length > 0 && <AddFilter fields={fields} filters={value} onChange={onChange} />}
    </>
  );
}
