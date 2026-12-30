import * as Dropdown from '@radix-ui/react-dropdown-menu';
import {
  CUSTOM_FIELD_TEXT_MAX,
  CUSTOM_FIELD_TEXTAREA_MAX,
  type CustomFieldDTO,
  type CustomFieldOption,
  type CustomFieldValue,
} from '@rankone/shared';
import { AtSign, Check, ChevronsUpDown, Globe, Phone } from 'lucide-react';
import type { ChangeEvent, RefCallback } from 'react';
import { controlClasses, Input, Textarea } from '@/components/ui/input';
import { MenuContent, MenuItem, MenuSeparator } from '@/components/ui/menu';
import { Switch } from '@/components/ui/switch';
import { useCurrency } from '@/features/leads/hooks';
import { cn } from '@/lib/utils';
import { OptionPill } from './CustomFieldValue';

export type CustomFieldInputValue = CustomFieldValue | null;

/** Lets a caller open a dropdown on mount and react to it closing (inline editing). */
export interface CustomFieldMenuProps {
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export interface CustomFieldInputProps {
  field: Pick<CustomFieldDTO, 'key' | 'label' | 'type' | 'options' | 'required'>;
  /** The stored shape (see CustomFieldValue); null or undefined is empty. */
  value: CustomFieldInputValue | undefined;
  onChange: (value: CustomFieldInputValue) => void;
  onBlur?: () => void;
  id?: string;
  name?: string;
  invalid?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  /** For react-hook-form focus-on-error. Attached to the focusable control. */
  inputRef?: RefCallback<HTMLElement>;
  /** Names the control when there's no <label for> (inline editing). */
  'aria-label'?: string;
  'aria-describedby'?: string;
  menu?: CustomFieldMenuProps;
  className?: string;
}

const text = (value: unknown) => (typeof value === 'string' ? value : value == null ? '' : String(value));
const fromText = (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
  e.target.value === '' ? null : e.target.value;
const fromNumber = (e: ChangeEvent<HTMLInputElement>) =>
  e.target.value === '' ? null : Number(e.target.value);

const itemClasses =
  'relative flex min-h-8 cursor-default items-center gap-2 rounded-lg py-1.5 pr-8 pl-2 text-sm text-fg outline-none select-none transition-colors data-[highlighted]:bg-surface-2 data-[disabled]:pointer-events-none data-[disabled]:opacity-50';

function Dot({ color }: { color: string }) {
  return <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />;
}

function OptionRow({ option }: { option: CustomFieldOption }) {
  return (
    <>
      <Dot color={option.color} />
      <span className="min-w-0 flex-1 truncate">{option.label}</span>
      <Dropdown.ItemIndicator className="absolute right-2 flex items-center text-primary">
        <Check className="size-4" />
      </Dropdown.ItemIndicator>
    </>
  );
}

const triggerClasses = cn(
  controlClasses,
  'flex min-h-9 items-center gap-2 py-1 pr-2.5 pl-2 text-left data-[state=open]:border-primary data-[state=open]:ring-4 data-[state=open]:ring-primary/15',
);
const menuClasses = 'max-h-72 w-[var(--radix-dropdown-menu-trigger-width)] overflow-y-auto';

function SelectInput({
  field,
  value,
  onChange,
  id,
  invalid,
  disabled,
  autoFocus,
  inputRef,
  menu,
  className,
  ...aria
}: CustomFieldInputProps) {
  const key = typeof value === 'string' ? value : null;
  const current = key ? field.options.find((o) => o.key === key) : undefined;
  const label = aria['aria-label'] ?? field.label;
  return (
    <Dropdown.Root defaultOpen={menu?.defaultOpen} onOpenChange={menu?.onOpenChange}>
      <Dropdown.Trigger asChild disabled={disabled}>
        <button
          type="button"
          id={id}
          ref={inputRef}
          autoFocus={autoFocus}
          aria-invalid={invalid || undefined}
          aria-label={`${label}: ${current?.label ?? key ?? 'none'}`}
          aria-describedby={aria['aria-describedby']}
          className={cn(triggerClasses, className)}
        >
          <span className="flex min-w-0 flex-1">
            {key ? (
              <OptionPill option={current} fallback={key} />
            ) : (
              <span className="pl-1 text-fg-subtle">Choose…</span>
            )}
          </span>
          <ChevronsUpDown aria-hidden className="size-4 shrink-0 text-fg-subtle" />
        </button>
      </Dropdown.Trigger>
      <MenuContent align="start" className={menuClasses}>
        <Dropdown.RadioGroup value={key ?? ''} onValueChange={(v) => onChange(v === '' ? null : v)}>
          <Dropdown.RadioItem value="" className={cn(itemClasses, 'text-fg-muted')}>
            <span aria-hidden className="size-2 shrink-0 rounded-full ring-1 ring-border-strong ring-inset" />
            <span className="flex-1">None</span>
            <Dropdown.ItemIndicator className="absolute right-2 flex items-center text-primary">
              <Check className="size-4" />
            </Dropdown.ItemIndicator>
          </Dropdown.RadioItem>
          {field.options.map((o) => (
            <Dropdown.RadioItem key={o.key} value={o.key} className={itemClasses}>
              <OptionRow option={o} />
            </Dropdown.RadioItem>
          ))}
        </Dropdown.RadioGroup>
      </MenuContent>
    </Dropdown.Root>
  );
}

function MultiSelectInput({
  field,
  value,
  onChange,
  id,
  invalid,
  disabled,
  autoFocus,
  inputRef,
  menu,
  className,
  ...aria
}: CustomFieldInputProps) {
  const selected = Array.isArray(value) ? value : [];
  const labels = selected.map((k) => field.options.find((o) => o.key === k)?.label ?? k);
  const label = aria['aria-label'] ?? field.label;
  const toggle = (key: string, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(key);
    else next.delete(key);
    // Keep the admin's option order, and drop keys of options that no longer exist.
    const list = field.options.filter((o) => next.has(o.key)).map((o) => o.key);
    onChange(list.length ? list : null);
  };
  return (
    <Dropdown.Root defaultOpen={menu?.defaultOpen} onOpenChange={menu?.onOpenChange}>
      <Dropdown.Trigger asChild disabled={disabled}>
        <button
          type="button"
          id={id}
          ref={inputRef}
          autoFocus={autoFocus}
          aria-invalid={invalid || undefined}
          aria-label={`${label}: ${labels.length ? labels.join(', ') : 'none'}`}
          aria-describedby={aria['aria-describedby']}
          className={cn(triggerClasses, className)}
        >
          {selected.length ? (
            <span className="flex min-w-0 flex-1 flex-wrap gap-1">
              {selected.map((k) => (
                <OptionPill key={k} option={field.options.find((o) => o.key === k)} fallback={k} />
              ))}
            </span>
          ) : (
            <span className="flex-1 pl-1 text-fg-subtle">Choose…</span>
          )}
          <ChevronsUpDown aria-hidden className="size-4 shrink-0 text-fg-subtle" />
        </button>
      </Dropdown.Trigger>
      <MenuContent align="start" className={menuClasses}>
        {field.options.map((o) => (
          <Dropdown.CheckboxItem
            key={o.key}
            checked={selected.includes(o.key)}
            onCheckedChange={(on) => toggle(o.key, on)}
            // Keep the menu open so several options can be picked in one go.
            onSelect={(e) => e.preventDefault()}
            className={itemClasses}
          >
            <OptionRow option={o} />
          </Dropdown.CheckboxItem>
        ))}
        {selected.length > 0 && (
          <>
            <MenuSeparator />
            <MenuItem onSelect={() => onChange(null)} className="text-fg-muted">
              Clear selection
            </MenuItem>
          </>
        )}
      </MenuContent>
    </Dropdown.Root>
  );
}

function CurrencyInput({
  field,
  value,
  onChange,
  onBlur,
  id,
  name,
  invalid,
  disabled,
  autoFocus,
  inputRef,
  className,
  ...aria
}: CustomFieldInputProps) {
  const currency = useCurrency();
  const suffixId = `${id ?? field.key}-currency`;
  return (
    <Input
      id={id}
      name={name}
      ref={inputRef}
      type="number"
      inputMode="decimal"
      step="any"
      placeholder="0"
      autoFocus={autoFocus}
      disabled={disabled}
      aria-invalid={invalid || undefined}
      aria-required={field.required || undefined}
      aria-label={aria['aria-label']}
      aria-describedby={[suffixId, aria['aria-describedby']].filter(Boolean).join(' ')}
      className={cn('tabular', className)}
      value={text(value)}
      onChange={(e) => onChange(fromNumber(e))}
      onBlur={onBlur}
      rightSlot={
        <span id={suffixId} className="pr-2 font-mono text-[11px] font-medium text-fg-subtle">
          {currency}
        </span>
      }
    />
  );
}

/**
 * One accessible control per custom field type, shared by record forms and
 * inline editing. The value is the stored shape: string (text, long text, link,
 * email, phone), number (number, currency), 'YYYY-MM-DD' (date), boolean
 * (checkbox), an option key (dropdown) or option keys (multi-select). Empty is null.
 */
export function CustomFieldInput(props: CustomFieldInputProps) {
  const { field, value, onChange, onBlur, id, name, invalid, disabled, autoFocus, inputRef, className } =
    props;
  const common = {
    id,
    name,
    ref: inputRef,
    autoFocus,
    disabled,
    onBlur,
    'aria-invalid': invalid || undefined,
    'aria-label': props['aria-label'],
    'aria-describedby': props['aria-describedby'],
    'aria-required': field.required || undefined,
    className,
  };

  switch (field.type) {
    case 'text':
      return (
        <Input
          {...common}
          autoComplete="off"
          maxLength={CUSTOM_FIELD_TEXT_MAX}
          value={text(value)}
          onChange={(e) => onChange(fromText(e))}
        />
      );
    case 'textarea':
      return (
        <Textarea
          {...common}
          rows={3}
          maxLength={CUSTOM_FIELD_TEXTAREA_MAX}
          className={cn('min-h-20', className)}
          value={text(value)}
          onChange={(e) => onChange(fromText(e))}
        />
      );
    case 'number':
      return (
        <Input
          {...common}
          type="number"
          inputMode="decimal"
          step="any"
          placeholder="0"
          className={cn('tabular', className)}
          value={text(value)}
          onChange={(e) => onChange(fromNumber(e))}
        />
      );
    case 'currency':
      return <CurrencyInput {...props} />;
    case 'date':
      return (
        <Input
          {...common}
          type="date"
          className={cn('tabular', className)}
          value={text(value)}
          onChange={(e) => onChange(e.target.value === '' ? null : e.target.value)}
        />
      );
    case 'checkbox':
      return (
        <div className={cn('flex h-9 items-center gap-2.5', className)}>
          <Switch
            id={id}
            checked={value === true}
            onCheckedChange={(on) => onChange(on)}
            disabled={disabled}
            label={props['aria-label']}
          />
          <span aria-hidden className="text-sm text-fg-muted">
            {value === true ? 'Yes' : 'No'}
          </span>
        </div>
      );
    case 'select':
      return <SelectInput {...props} />;
    case 'multiselect':
      return <MultiSelectInput {...props} />;
    case 'url':
      return (
        <Input
          {...common}
          type="url"
          inputMode="url"
          autoComplete="off"
          leftIcon={<Globe />}
          placeholder="https://…"
          value={text(value)}
          onChange={(e) => onChange(fromText(e))}
        />
      );
    case 'email':
      return (
        <Input
          {...common}
          type="email"
          autoComplete="off"
          leftIcon={<AtSign />}
          placeholder="name@company.com"
          value={text(value)}
          onChange={(e) => onChange(fromText(e))}
        />
      );
    case 'phone':
      return (
        <Input
          {...common}
          type="tel"
          autoComplete="off"
          leftIcon={<Phone />}
          placeholder="+1 555 0100"
          value={text(value)}
          onChange={(e) => onChange(fromText(e))}
        />
      );
  }
}
