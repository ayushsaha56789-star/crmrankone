import type { CustomFieldDTO } from '@rankone/shared';
import { Controller, type Control, type FieldErrors, type FieldValues, type Path } from 'react-hook-form';
import { Field } from '@/components/ui/field';
import { CustomFieldInput, type CustomFieldInputValue } from './CustomFieldInput';
import { customFieldError } from './form';

const WIDE = new Set<CustomFieldDTO['type']>(['textarea', 'multiselect']);

/** A field's label, with a marker when it's required. */
export function CustomFieldLabel({ field }: { field: Pick<CustomFieldDTO, 'label' | 'required'> }) {
  return (
    <>
      {field.label}
      {field.required && (
        <>
          <span aria-hidden className="ml-0.5 text-danger">
            *
          </span>
          <span className="sr-only"> (required)</span>
        </>
      )}
    </>
  );
}

/**
 * The "Custom fields" section of a record form: one input per defined field,
 * in the admin's order, bound to `customFields.<key>`. Renders nothing when
 * the record type has no fields.
 */
export function CustomFieldsFormSection<T extends FieldValues>({
  fields,
  control,
  errors,
  idPrefix,
}: {
  fields: readonly CustomFieldDTO[];
  control: Control<T>;
  errors: FieldErrors<T>;
  idPrefix: string;
}) {
  if (!fields.length) return null;
  return (
    <section className="space-y-4">
      <h3 className="text-xs font-semibold tracking-wide text-fg-subtle uppercase">Custom fields</h3>
      <div className="grid gap-4 sm:grid-cols-2">
        {fields.map((f) => {
          const id = `${idPrefix}-cf-${f.key}`;
          const error = customFieldError(errors, f.key);
          return (
            <Field
              key={f.id}
              label={<CustomFieldLabel field={f} />}
              htmlFor={id}
              error={error}
              hint={f.helpText ?? undefined}
              optional={!f.required && f.type !== 'checkbox'}
              className={WIDE.has(f.type) ? 'sm:col-span-2' : undefined}
            >
              <Controller
                control={control}
                name={`customFields.${f.key}` as Path<T>}
                render={({ field }) => (
                  <CustomFieldInput
                    field={f}
                    id={id}
                    name={field.name}
                    value={field.value as CustomFieldInputValue | undefined}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    inputRef={field.ref}
                    invalid={!!error}
                    aria-describedby={error ? `${id}-error` : undefined}
                  />
                )}
              />
            </Field>
          );
        })}
      </div>
    </section>
  );
}
