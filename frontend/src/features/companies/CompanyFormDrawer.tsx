import { zodResolver } from '@hookform/resolvers/zod';
import {
  COMMON_INDUSTRIES,
  COMPANY_SIZE_LABELS,
  COMPANY_SIZES,
  companyCreateSchema,
  type CompanyDTO,
  type CustomFieldDTO,
} from '@rankone/shared';
import { Globe, Link as LinkIcon, Phone } from 'lucide-react';
import { useEffect, useId, useMemo } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import type { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Drawer } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input, NativeSelect, Textarea } from '@/components/ui/input';
import { useCustomFieldList } from '@/features/custom-fields/api';
import { CustomFieldsFormSection } from '@/features/custom-fields/CustomFieldsFormSection';
import {
  customFieldDefaults,
  customFieldErrorNames,
  omitEmptyCustomFields,
  withCustomFields,
} from '@/features/custom-fields/form';
import { TagInput } from '@/features/leads/TagInput';
import { useCurrency } from '@/features/leads/hooks';
import { useOwnerOptions } from '@/features/settings/api';
import { isApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth-store';
import { handleFormError } from '@/lib/form';
import { useCompanyIndustries, useCreateCompany, useUpdateCompany } from './api';
import { useCompanyDrawer } from './company-drawer-store';

type FormInput = z.input<typeof companyCreateSchema>;
type FormOutput = z.output<typeof companyCreateSchema>;

const FIELDS = [
  'name',
  'domain',
  'website',
  'linkedinUrl',
  'industry',
  'size',
  'annualRevenue',
  'phone',
  'address',
  'city',
  'country',
  'description',
  'tags',
  'ownerId',
] as const;

function toDefaults(
  company: CompanyDTO | null,
  name: string,
  meId: string | undefined,
  customFields: readonly CustomFieldDTO[] = [],
): FormInput {
  return {
    name: company?.name ?? name,
    domain: company?.domain ?? '',
    website: company?.website ?? '',
    linkedinUrl: company?.linkedinUrl ?? '',
    industry: company?.industry ?? '',
    size: company?.size ?? null,
    annualRevenue: company?.annualRevenue ?? null,
    phone: company?.phone ?? '',
    address: company?.address ?? '',
    city: company?.city ?? '',
    country: company?.country ?? '',
    description: company?.description ?? '',
    tags: company?.tags ?? [],
    ownerId: company ? (company.owner?.id ?? null) : (meId ?? null),
    customFields: customFieldDefaults(customFields, company?.customFields),
  };
}

/** Suggestions: industries already used in the workspace first, then common ones. */
function useIndustrySuggestions(enabled: boolean): string[] {
  const { data = [] } = useCompanyIndustries(enabled);
  return [...new Set([...data, ...COMMON_INDUSTRIES])];
}

export function CompanyFormDrawer() {
  const { open, company, initialName, close } = useCompanyDrawer();
  const meId = useAuth((s) => s.me?.user.id);
  const owners = useOwnerOptions();
  const currency = useCurrency();
  const industries = useIndustrySuggestions(open);
  const industryListId = useId();
  const navigate = useNavigate();
  const create = useCreateCompany();
  const update = useUpdateCompany();
  const editing = company !== null;
  const customFields = useCustomFieldList('companies');
  const resolver = useMemo(
    () =>
      withCustomFields(
        zodResolver(companyCreateSchema),
        customFields,
        company ? 'update' : 'create',
        company?.customFields,
      ),
    [customFields, company],
  );

  const {
    register,
    handleSubmit,
    reset,
    control,
    setError,
    formState: { errors, isDirty },
  } = useForm<FormInput, unknown, FormOutput>({
    resolver,
    defaultValues: toDefaults(null, '', meId),
  });

  useEffect(() => {
    if (open) reset(toDefaults(company, initialName, meId, customFields));
  }, [open, company, initialName, meId, customFields, reset]);

  const submitting = create.isPending || update.isPending;

  const onSubmit = handleSubmit(async (values) => {
    const body = omitEmptyCustomFields({ ...values });
    try {
      if (company) {
        await update.mutateAsync({ id: company.id, body });
        toast.success('Company updated');
      } else {
        const created = await create.mutateAsync(body);
        toast.success(`${created.name} added`, {
          action: { label: 'Open', onClick: () => navigate(`/companies/${created.id}`) },
        });
      }
      close();
    } catch (error) {
      if (isApiError(error) && error.code === 'CONFLICT' && error.details?.field === 'domain') {
        setError('domain', { type: 'server', message: 'Another company already uses this domain' });
        return;
      }
      handleFormError(error, setError, [...FIELDS, ...customFieldErrorNames(customFields)]);
    }
  });

  return (
    <Drawer
      open={open}
      onOpenChange={(next) => !next && close()}
      title={editing ? `Edit ${company.name}` : 'New company'}
      description={editing ? 'Update firmographics and ownership.' : 'Add an account your team sells into.'}
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" form="company-form" loading={submitting} disabled={editing && !isDirty}>
            {editing ? 'Save changes' : 'Create company'}
          </Button>
        </>
      }
    >
      <form id="company-form" onSubmit={onSubmit} noValidate className="space-y-7">
        <section className="space-y-4">
          <h3 className="text-xs font-semibold tracking-wide text-fg-subtle uppercase">Company</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name" htmlFor="company-name" error={errors.name?.message} className="sm:col-span-2">
              <Input
                id="company-name"
                autoFocus
                autoComplete="off"
                placeholder="Acme Inc."
                aria-invalid={!!errors.name}
                {...register('name')}
              />
            </Field>
            <Field label="Website" htmlFor="company-website" error={errors.website?.message} optional>
              <Input
                id="company-website"
                leftIcon={<Globe />}
                placeholder="acme.com"
                aria-invalid={!!errors.website}
                {...register('website')}
              />
            </Field>
            <Field
              label="Domain"
              htmlFor="company-domain"
              error={errors.domain?.message}
              hint="Filled from the website when left empty"
              optional
            >
              <Input
                id="company-domain"
                placeholder="acme.com"
                autoComplete="off"
                aria-invalid={!!errors.domain}
                {...register('domain')}
              />
            </Field>
            <Field label="Industry" htmlFor="company-industry" error={errors.industry?.message} optional>
              <Input
                id="company-industry"
                list={industryListId}
                autoComplete="off"
                placeholder="Software"
                {...register('industry')}
              />
              <datalist id={industryListId}>
                {industries.map((i) => (
                  <option key={i} value={i} />
                ))}
              </datalist>
            </Field>
            <Field label="Size" htmlFor="company-size" error={errors.size?.message} optional>
              <NativeSelect
                id="company-size"
                {...register('size', { setValueAs: (v: unknown) => (v === '' || v == null ? null : v) })}
              >
                <option value="">Unknown</option>
                {COMPANY_SIZES.map((s) => (
                  <option key={s} value={s}>
                    {COMPANY_SIZE_LABELS[s]}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field
              label={`Annual revenue (${currency})`}
              htmlFor="company-revenue"
              error={errors.annualRevenue?.message}
              optional
            >
              <Input
                id="company-revenue"
                type="number"
                inputMode="decimal"
                min={0}
                step="any"
                placeholder="0"
                className="tabular"
                aria-invalid={!!errors.annualRevenue}
                {...register('annualRevenue', {
                  setValueAs: (v: unknown) => (v === '' || v == null ? null : Number(v)),
                })}
              />
            </Field>
            <Field label="LinkedIn" htmlFor="company-linkedin" error={errors.linkedinUrl?.message} optional>
              <Input
                id="company-linkedin"
                leftIcon={<LinkIcon />}
                placeholder="linkedin.com/company/…"
                aria-invalid={!!errors.linkedinUrl}
                {...register('linkedinUrl')}
              />
            </Field>
          </div>
        </section>

        <section className="space-y-4">
          <h3 className="text-xs font-semibold tracking-wide text-fg-subtle uppercase">Contact & location</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Phone" htmlFor="company-phone" error={errors.phone?.message} optional>
              <Input id="company-phone" type="tel" leftIcon={<Phone />} {...register('phone')} />
            </Field>
            <Field label="Address" htmlFor="company-address" error={errors.address?.message} optional>
              <Input id="company-address" placeholder="1 Market St" {...register('address')} />
            </Field>
            <Field label="City" htmlFor="company-city" error={errors.city?.message} optional>
              <Input id="company-city" {...register('city')} />
            </Field>
            <Field label="Country" htmlFor="company-country" error={errors.country?.message} optional>
              <Input id="company-country" {...register('country')} />
            </Field>
          </div>
        </section>

        <CustomFieldsFormSection fields={customFields} control={control} errors={errors} idPrefix="company" />

        <section className="space-y-4">
          <h3 className="text-xs font-semibold tracking-wide text-fg-subtle uppercase">Ownership</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Owner" htmlFor="company-owner" error={errors.ownerId?.message}>
              <NativeSelect
                id="company-owner"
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
            <Field label="Tags" htmlFor="company-tags" error={errors.tags?.message} optional>
              <Controller
                control={control}
                name="tags"
                render={({ field }) => (
                  <TagInput
                    id="company-tags"
                    value={field.value ?? []}
                    onChange={field.onChange}
                    invalid={!!errors.tags}
                  />
                )}
              />
            </Field>
            <Field
              label="Description"
              htmlFor="company-description"
              error={errors.description?.message}
              className="sm:col-span-2"
              optional
            >
              <Textarea
                id="company-description"
                rows={4}
                placeholder="What they do, how you work with them…"
                {...register('description')}
              />
            </Field>
          </div>
        </section>
      </form>
    </Drawer>
  );
}
