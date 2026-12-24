import { zodResolver } from '@hookform/resolvers/zod';
import { LEAD_SOURCE_LABELS, LEAD_SOURCES, leadCreateSchema, type LeadDTO } from '@rankone/shared';
import { AtSign, Globe, Link as LinkIcon, Phone } from 'lucide-react';
import { useEffect } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import type { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Drawer } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input, NativeSelect, Textarea } from '@/components/ui/input';
import { useOwnerOptions } from '@/features/settings/api';
import { useAuth } from '@/lib/auth-store';
import { handleFormError } from '@/lib/form';
import { useCreateLead, useUpdateLead } from './api';
import { useLeadStatuses } from './hooks';
import { TagInput } from './TagInput';
import { useLeadDrawer } from './lead-drawer-store';

type FormInput = z.input<typeof leadCreateSchema>;
type FormOutput = z.output<typeof leadCreateSchema>;

const FIELDS = [
  'firstName',
  'lastName',
  'email',
  'phone',
  'title',
  'companyName',
  'website',
  'linkedinUrl',
  'status',
  'source',
  'tags',
  'ownerId',
  'value',
  'city',
  'country',
  'description',
] as const;

function toDefaults(lead: LeadDTO | null, status: string, meId: string | undefined): FormInput {
  return {
    firstName: lead?.firstName ?? '',
    lastName: lead?.lastName ?? '',
    email: lead?.email ?? '',
    phone: lead?.phone ?? '',
    title: lead?.title ?? '',
    companyName: lead?.companyName ?? '',
    website: lead?.website ?? '',
    linkedinUrl: lead?.linkedinUrl ?? '',
    status: lead?.status ?? status,
    source: lead?.source ?? 'manual',
    tags: lead?.tags ?? [],
    ownerId: lead ? (lead.owner?.id ?? null) : (meId ?? null),
    value: lead?.value ?? null,
    city: lead?.city ?? '',
    country: lead?.country ?? '',
    description: lead?.description ?? '',
  };
}

export function LeadFormDrawer() {
  const { open, lead, defaultStatus, close } = useLeadDrawer();
  const meId = useAuth((s) => s.me?.user.id);
  const { statuses, firstOpen } = useLeadStatuses();
  const owners = useOwnerOptions();
  const navigate = useNavigate();
  const create = useCreateLead();
  const update = useUpdateLead();
  const editing = lead !== null;

  const form = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(leadCreateSchema),
    defaultValues: toDefaults(null, firstOpen, meId),
  });
  const {
    register,
    handleSubmit,
    reset,
    control,
    setError,
    formState: { errors, isDirty },
  } = form;

  useEffect(() => {
    if (open) reset(toDefaults(lead, defaultStatus ?? firstOpen, meId));
  }, [open, lead, defaultStatus, firstOpen, meId, reset]);

  const submitting = create.isPending || update.isPending;

  const onSubmit = handleSubmit(async (values) => {
    try {
      if (lead) {
        await update.mutateAsync({ id: lead.id, body: values });
        toast.success('Lead updated');
      } else {
        const created = await create.mutateAsync(values);
        toast.success(`${created.fullName} added`, {
          action: { label: 'Open', onClick: () => navigate(`/leads/${created.id}`) },
        });
      }
      close();
    } catch (error) {
      handleFormError(error, setError, FIELDS);
    }
  });

  return (
    <Drawer
      open={open}
      onOpenChange={(next) => !next && close()}
      title={editing ? `Edit ${lead.fullName}` : 'New lead'}
      description={editing ? 'Update details, status and ownership.' : 'Add a prospect to your pipeline.'}
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" form="lead-form" loading={submitting} disabled={editing && !isDirty}>
            {editing ? 'Save changes' : 'Create lead'}
          </Button>
        </>
      }
    >
      <form id="lead-form" onSubmit={onSubmit} noValidate className="space-y-7">
        <section className="space-y-4">
          <h3 className="text-xs font-semibold tracking-wide text-fg-subtle uppercase">Person</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="First name" htmlFor="lead-firstName" error={errors.firstName?.message}>
              <Input
                id="lead-firstName"
                autoFocus
                autoComplete="off"
                aria-invalid={!!errors.firstName}
                {...register('firstName')}
              />
            </Field>
            <Field label="Last name" htmlFor="lead-lastName" error={errors.lastName?.message} optional>
              <Input
                id="lead-lastName"
                autoComplete="off"
                aria-invalid={!!errors.lastName}
                {...register('lastName')}
              />
            </Field>
            <Field label="Job title" htmlFor="lead-title" error={errors.title?.message} optional>
              <Input id="lead-title" placeholder="Head of Sales" {...register('title')} />
            </Field>
            <Field label="Email" htmlFor="lead-email" error={errors.email?.message} optional>
              <Input
                id="lead-email"
                type="email"
                leftIcon={<AtSign />}
                aria-invalid={!!errors.email}
                {...register('email')}
              />
            </Field>
            <Field label="Phone" htmlFor="lead-phone" error={errors.phone?.message} optional>
              <Input id="lead-phone" type="tel" leftIcon={<Phone />} {...register('phone')} />
            </Field>
            <Field label="LinkedIn" htmlFor="lead-linkedin" error={errors.linkedinUrl?.message} optional>
              <Input
                id="lead-linkedin"
                leftIcon={<LinkIcon />}
                placeholder="linkedin.com/in/…"
                aria-invalid={!!errors.linkedinUrl}
                {...register('linkedinUrl')}
              />
            </Field>
          </div>
        </section>

        <section className="space-y-4">
          <h3 className="text-xs font-semibold tracking-wide text-fg-subtle uppercase">Company</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Company" htmlFor="lead-company" error={errors.companyName?.message} optional>
              <Input id="lead-company" placeholder="Acme Inc." {...register('companyName')} />
            </Field>
            <Field label="Website" htmlFor="lead-website" error={errors.website?.message} optional>
              <Input
                id="lead-website"
                leftIcon={<Globe />}
                placeholder="acme.com"
                aria-invalid={!!errors.website}
                {...register('website')}
              />
            </Field>
            <Field label="City" htmlFor="lead-city" error={errors.city?.message} optional>
              <Input id="lead-city" {...register('city')} />
            </Field>
            <Field label="Country" htmlFor="lead-country" error={errors.country?.message} optional>
              <Input id="lead-country" {...register('country')} />
            </Field>
          </div>
        </section>

        <section className="space-y-4">
          <h3 className="text-xs font-semibold tracking-wide text-fg-subtle uppercase">Pipeline</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Status" htmlFor="lead-status" error={errors.status?.message}>
              <NativeSelect id="lead-status" {...register('status')}>
                {statuses.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Owner" htmlFor="lead-owner" error={errors.ownerId?.message}>
              <NativeSelect
                id="lead-owner"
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
            <Field label="Source" htmlFor="lead-source" error={errors.source?.message}>
              <NativeSelect id="lead-source" {...register('source')}>
                {LEAD_SOURCES.map((s) => (
                  <option key={s} value={s}>
                    {LEAD_SOURCE_LABELS[s]}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Estimated value" htmlFor="lead-value" error={errors.value?.message} optional>
              <Input
                id="lead-value"
                type="number"
                inputMode="decimal"
                min={0}
                step="any"
                placeholder="0"
                className="tabular"
                aria-invalid={!!errors.value}
                {...register('value', {
                  setValueAs: (v: unknown) => (v === '' || v == null ? null : Number(v)),
                })}
              />
            </Field>
            <Field
              label="Tags"
              htmlFor="lead-tags"
              error={errors.tags?.message}
              className="sm:col-span-2"
              optional
            >
              <Controller
                control={control}
                name="tags"
                render={({ field }) => (
                  <TagInput
                    id="lead-tags"
                    value={field.value ?? []}
                    onChange={field.onChange}
                    invalid={!!errors.tags}
                  />
                )}
              />
            </Field>
          </div>
        </section>

        <section className="space-y-4">
          <h3 className="text-xs font-semibold tracking-wide text-fg-subtle uppercase">Notes</h3>
          <Field label="Description" htmlFor="lead-description" error={errors.description?.message} optional>
            <Textarea
              id="lead-description"
              rows={4}
              placeholder="Context, needs, next steps…"
              {...register('description')}
            />
          </Field>
        </section>
      </form>
    </Drawer>
  );
}
