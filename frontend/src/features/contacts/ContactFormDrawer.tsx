import { zodResolver } from '@hookform/resolvers/zod';
import { contactCreateSchema, type CompanyRef, type ContactDTO, type CustomFieldDTO } from '@rankone/shared';
import { AtSign, Building2, Link as LinkIcon, Phone, Smartphone } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import type { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Drawer } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input, NativeSelect, Textarea } from '@/components/ui/input';
import { CompanyCombobox } from '@/features/companies/CompanyCombobox';
import { useCustomFieldList } from '@/features/custom-fields/api';
import { CustomFieldsFormSection } from '@/features/custom-fields/CustomFieldsFormSection';
import {
  customFieldDefaults,
  customFieldErrorNames,
  omitEmptyCustomFields,
  withCustomFields,
} from '@/features/custom-fields/form';
import { TagInput } from '@/features/leads/TagInput';
import { useOwnerOptions } from '@/features/settings/api';
import { usePermission } from '@/hooks/usePermission';
import { isApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth-store';
import { handleFormError } from '@/lib/form';
import { useCreateContact, useUpdateContact } from './api';
import { useContactDrawer } from './contact-drawer-store';

type FormInput = z.input<typeof contactCreateSchema>;
type FormOutput = z.output<typeof contactCreateSchema>;

const FIELDS = [
  'firstName',
  'lastName',
  'email',
  'phone',
  'mobile',
  'jobTitle',
  'department',
  'linkedinUrl',
  'companyId',
  'city',
  'country',
  'description',
  'tags',
  'ownerId',
] as const;

/** "Ada King Lovelace" -> first "Ada", last "King Lovelace". */
export function splitFullName(name: string): { firstName: string; lastName: string } {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return { firstName: parts[0] ?? '', lastName: parts.slice(1).join(' ') };
}

function toDefaults(
  contact: ContactDTO | null,
  company: CompanyRef | null,
  initialName: string,
  meId: string | undefined,
  customFields: readonly CustomFieldDTO[] = [],
): FormInput {
  const name = splitFullName(initialName);
  return {
    firstName: contact?.firstName ?? name.firstName,
    lastName: contact?.lastName ?? name.lastName,
    email: contact?.email ?? '',
    phone: contact?.phone ?? '',
    mobile: contact?.mobile ?? '',
    jobTitle: contact?.jobTitle ?? '',
    department: contact?.department ?? '',
    linkedinUrl: contact?.linkedinUrl ?? '',
    companyId: contact ? (contact.company?.id ?? null) : (company?.id ?? null),
    city: contact?.city ?? '',
    country: contact?.country ?? '',
    description: contact?.description ?? '',
    tags: contact?.tags ?? [],
    ownerId: contact ? (contact.owner?.id ?? null) : (meId ?? null),
    customFields: customFieldDefaults(customFields, contact?.customFields),
  };
}

export function ContactFormDrawer() {
  const { open, contact, company, initialName, close } = useContactDrawer();
  const meId = useAuth((s) => s.me?.user.id);
  const owners = useOwnerOptions();
  const canSeeCompanies = usePermission('companies:view');
  const navigate = useNavigate();
  const create = useCreateContact();
  const update = useUpdateContact();
  const editing = contact !== null;
  const customFields = useCustomFieldList('contacts');
  const resolver = useMemo(
    () =>
      withCustomFields(
        zodResolver(contactCreateSchema),
        customFields,
        contact ? 'update' : 'create',
        contact?.customFields,
      ),
    [customFields, contact],
  );
  // The combobox shows a name; the form only stores the linked company's id.
  const [companyText, setCompanyText] = useState('');
  // Refill the company text each time the drawer opens (state adjusted during render, not in an effect).
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setCompanyText(contact?.company?.name ?? company?.name ?? '');
  }

  const {
    register,
    handleSubmit,
    reset,
    control,
    setError,
    formState: { errors, isDirty },
  } = useForm<FormInput, unknown, FormOutput>({
    resolver,
    defaultValues: toDefaults(null, null, '', meId),
  });

  useEffect(() => {
    if (!open) return;
    reset(toDefaults(contact, company, initialName, meId, customFields));
  }, [open, contact, company, initialName, meId, customFields, reset]);

  const companyId = useWatch({ control, name: 'companyId' });
  const unlinkedCompany = companyText.trim() !== '' && !companyId;
  const submitting = create.isPending || update.isPending;

  const onSubmit = handleSubmit(async (values) => {
    const body = omitEmptyCustomFields({ ...values });
    try {
      if (contact) {
        // Leave an unchanged company link alone, even if it has since moved out of the caller's scope.
        if ((values.companyId ?? null) === (contact.company?.id ?? null)) delete body.companyId;
        await update.mutateAsync({ id: contact.id, body });
        toast.success('Contact updated');
      } else {
        const created = await create.mutateAsync(body);
        toast.success(`${created.fullName} added`, {
          action: { label: 'Open', onClick: () => navigate(`/contacts/${created.id}`) },
        });
      }
      close();
    } catch (error) {
      if (isApiError(error) && error.code === 'CONFLICT' && error.details?.field === 'email') {
        setError('email', { type: 'server', message: 'Another contact already uses this email' });
        return;
      }
      handleFormError(error, setError, [...FIELDS, ...customFieldErrorNames(customFields)]);
    }
  });

  return (
    <Drawer
      open={open}
      onOpenChange={(next) => !next && close()}
      title={editing ? `Edit ${contact.fullName}` : 'New contact'}
      description={
        editing
          ? 'Update their details, company and owner.'
          : 'Someone you work with at a customer or partner.'
      }
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" form="contact-form" loading={submitting} disabled={editing && !isDirty}>
            {editing ? 'Save changes' : 'Create contact'}
          </Button>
        </>
      }
    >
      <form id="contact-form" onSubmit={onSubmit} noValidate className="space-y-7">
        <section className="space-y-4">
          <h3 className="text-xs font-semibold tracking-wide text-fg-subtle uppercase">Person</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="First name" htmlFor="contact-first" error={errors.firstName?.message}>
              <Input
                id="contact-first"
                autoFocus
                autoComplete="off"
                placeholder="Ada"
                aria-invalid={!!errors.firstName}
                {...register('firstName')}
              />
            </Field>
            <Field label="Last name" htmlFor="contact-last" error={errors.lastName?.message} optional>
              <Input id="contact-last" autoComplete="off" placeholder="Lovelace" {...register('lastName')} />
            </Field>
            <Field label="Job title" htmlFor="contact-title" error={errors.jobTitle?.message} optional>
              <Input id="contact-title" placeholder="Head of Finance" {...register('jobTitle')} />
            </Field>
            <Field
              label="Department"
              htmlFor="contact-department"
              error={errors.department?.message}
              optional
            >
              <Input id="contact-department" placeholder="Finance" {...register('department')} />
            </Field>
            <Field
              label="Company"
              htmlFor="contact-company"
              error={errors.companyId?.message}
              hint={
                !canSeeCompanies
                  ? "Your role can't see companies."
                  : unlinkedCompany
                    ? 'Pick a company from the list (or create it) to link it.'
                    : undefined
              }
              className="sm:col-span-2"
              optional
            >
              {canSeeCompanies ? (
                <Controller
                  control={control}
                  name="companyId"
                  render={({ field }) => (
                    <CompanyCombobox
                      id="contact-company"
                      value={{ companyName: companyText, companyId: field.value ?? null }}
                      onChange={(next) => {
                        setCompanyText(next.companyName);
                        field.onChange(next.companyId);
                      }}
                      invalid={!!errors.companyId}
                    />
                  )}
                />
              ) : (
                <Input
                  id="contact-company"
                  leftIcon={<Building2 />}
                  value={companyText || '—'}
                  disabled
                  readOnly
                />
              )}
            </Field>
          </div>
        </section>

        <section className="space-y-4">
          <h3 className="text-xs font-semibold tracking-wide text-fg-subtle uppercase">Contact details</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Email"
              htmlFor="contact-email"
              error={errors.email?.message}
              className="sm:col-span-2"
              optional
            >
              <Input
                id="contact-email"
                type="email"
                autoComplete="off"
                leftIcon={<AtSign />}
                placeholder="ada@acme.com"
                aria-invalid={!!errors.email}
                {...register('email')}
              />
            </Field>
            <Field label="Phone" htmlFor="contact-phone" error={errors.phone?.message} optional>
              <Input id="contact-phone" type="tel" leftIcon={<Phone />} {...register('phone')} />
            </Field>
            <Field label="Mobile" htmlFor="contact-mobile" error={errors.mobile?.message} optional>
              <Input id="contact-mobile" type="tel" leftIcon={<Smartphone />} {...register('mobile')} />
            </Field>
            <Field
              label="LinkedIn"
              htmlFor="contact-linkedin"
              error={errors.linkedinUrl?.message}
              className="sm:col-span-2"
              optional
            >
              <Input
                id="contact-linkedin"
                leftIcon={<LinkIcon />}
                placeholder="linkedin.com/in/…"
                aria-invalid={!!errors.linkedinUrl}
                {...register('linkedinUrl')}
              />
            </Field>
            <Field label="City" htmlFor="contact-city" error={errors.city?.message} optional>
              <Input id="contact-city" {...register('city')} />
            </Field>
            <Field label="Country" htmlFor="contact-country" error={errors.country?.message} optional>
              <Input id="contact-country" {...register('country')} />
            </Field>
          </div>
        </section>

        <CustomFieldsFormSection fields={customFields} control={control} errors={errors} idPrefix="contact" />

        <section className="space-y-4">
          <h3 className="text-xs font-semibold tracking-wide text-fg-subtle uppercase">Ownership</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Owner" htmlFor="contact-owner" error={errors.ownerId?.message}>
              <NativeSelect
                id="contact-owner"
                {...register('ownerId', {
                  setValueAs: (v: unknown) => (v === '' || v == null ? null : String(v)),
                })}
              >
                <option value="">Unassigned</option>
                {owners.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.fullName}
                    {o.id === meId ? ' (you)' : ''}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Tags" htmlFor="contact-tags" error={errors.tags?.message} optional>
              <Controller
                control={control}
                name="tags"
                render={({ field }) => (
                  <TagInput
                    id="contact-tags"
                    value={field.value ?? []}
                    onChange={field.onChange}
                    invalid={!!errors.tags}
                  />
                )}
              />
            </Field>
            <Field
              label="About"
              htmlFor="contact-description"
              error={errors.description?.message}
              className="sm:col-span-2"
              optional
            >
              <Textarea
                id="contact-description"
                rows={4}
                placeholder="How you know them, what they care about…"
                {...register('description')}
              />
            </Field>
          </div>
        </section>
      </form>
    </Drawer>
  );
}
