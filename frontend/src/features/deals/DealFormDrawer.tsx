import { zodResolver } from '@hookform/resolvers/zod';
import { dealCreateSchema, type CustomFieldDTO, type DealDTO, type PipelineDTO } from '@rankone/shared';
import { useEffect, useMemo, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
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
import { useCurrency } from '@/features/leads/hooks';
import { TagInput } from '@/features/leads/TagInput';
import { useOwnerOptions } from '@/features/settings/api';
import { usePermission } from '@/hooks/usePermission';
import { useAuth } from '@/lib/auth-store';
import { handleFormError } from '@/lib/form';
import { formatCurrency } from '@/lib/utils';
import { useCreateDeal, useDealTags, usePipelineIndex, useUpdateDeal } from './api';
import { useDealDrawer, type DealPrefill } from './deal-drawer-store';
import { LinkPicker, type LinkValue } from './LinkPicker';

type FormInput = z.input<typeof dealCreateSchema>;
type FormOutput = z.output<typeof dealCreateSchema>;

const FIELDS = [
  'title',
  'value',
  'pipelineId',
  'stage',
  'probability',
  'expectedCloseDate',
  'leadId',
  'companyId',
  'contactId',
  'ownerId',
  'tags',
  'description',
] as const;

interface Links {
  company: LinkValue | null;
  contact: LinkValue | null;
  lead: LinkValue | null;
}

const NO_LINKS: Links = { company: null, contact: null, lead: null };

function linksOf(deal: DealDTO | null): Links {
  if (!deal) return NO_LINKS;
  return {
    company: deal.company ? { id: deal.company.id, label: deal.company.name } : null,
    contact: deal.contact ? { id: deal.contact.id, label: deal.contact.fullName } : null,
    lead: deal.lead ? { id: deal.lead.id, label: deal.lead.fullName } : null,
  };
}

function toDefaults(
  deal: DealDTO | null,
  pipeline: PipelineDTO | null,
  meId: string | undefined,
  prefill: DealPrefill = {},
  customFields: readonly CustomFieldDTO[] = [],
): FormInput {
  const pipelineId = deal?.pipeline.id ?? prefill.pipelineId ?? pipeline?.id;
  return {
    title: deal?.title ?? '',
    value: deal?.value ?? 0,
    pipelineId,
    stage: deal?.stage ?? prefill.stage ?? pipeline?.stages[0]?.key,
    probability: deal?.customProbability ? deal.probability : null,
    expectedCloseDate: deal?.expectedCloseDate ?? null,
    leadId: deal ? (deal.lead?.id ?? null) : (prefill.leadId ?? null),
    companyId: deal ? (deal.company?.id ?? null) : (prefill.companyId ?? null),
    contactId: deal ? (deal.contact?.id ?? null) : (prefill.contactId ?? null),
    ownerId: deal ? (deal.owner?.id ?? null) : (meId ?? null),
    tags: deal?.tags ?? [],
    description: deal?.description ?? '',
    customFields: customFieldDefaults(customFields, deal?.customFields),
  };
}

const nullableNumber = (v: unknown) => (v === '' || v == null ? null : Number(v));
const nullableString = (v: unknown) => (v === '' || v == null ? null : String(v));

export function DealFormDrawer() {
  const { open, deal, prefill, close } = useDealDrawer();
  const canCompanies = usePermission('companies:view');
  const canContacts = usePermission('contacts:view');
  const canLeads = usePermission('leads:view');
  const meId = useAuth((s) => s.me?.user.id);
  const currency = useCurrency();
  const owners = useOwnerOptions();
  const { pipelines, byId, defaultPipeline } = usePipelineIndex(open);
  const { data: tags = [] } = useDealTags(open);
  const navigate = useNavigate();
  const create = useCreateDeal();
  const update = useUpdateDeal();
  const editing = deal !== null;
  const closed = deal !== null && deal.status !== 'open';
  const customFields = useCustomFieldList('deals');
  const [links, setLinks] = useState<Links>(NO_LINKS);

  const resolver = useMemo(
    () =>
      withCustomFields(
        zodResolver(dealCreateSchema),
        customFields,
        deal ? 'update' : 'create',
        deal?.customFields,
      ),
    [customFields, deal],
  );
  const form = useForm<FormInput, unknown, FormOutput>({
    resolver,
    defaultValues: toDefaults(null, defaultPipeline, meId),
  });
  const {
    register,
    handleSubmit,
    reset,
    control,
    setError,
    setValue,
    getValues,
    formState: { errors, isDirty },
  } = form;
  const [pipelineId, stageKey, value] = useWatch({ control, name: ['pipelineId', 'stage', 'value'] });
  const pipeline = (pipelineId ? byId.get(pipelineId) : undefined) ?? defaultPipeline;
  const stage = pipeline?.stages.find((s) => s.key === stageKey) ?? pipeline?.stages[0];

  // Reset on open. Prefilled links (from a company or contact page) get their labels from the prefill.
  const prefillLinks = useMemo<Links>(
    () => ({
      company: prefill.companyId ? { id: prefill.companyId, label: prefill.companyName ?? 'Company' } : null,
      contact: prefill.contactId ? { id: prefill.contactId, label: prefill.contactName ?? 'Contact' } : null,
      lead: prefill.leadId ? { id: prefill.leadId, label: prefill.leadName ?? 'Lead' } : null,
    }),
    [prefill],
  );
  const pipelinesReady = pipelines.length > 0;
  useEffect(() => {
    if (open) reset(toDefaults(deal, defaultPipeline, meId, prefill, customFields));
    // Pipelines load once; re-running when they arrive fills in the default pipeline and stage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, deal, meId, prefill, customFields, reset, pipelinesReady]);
  // Each opening starts from the deal's links (or the prefill), not from an unsaved earlier edit.
  const session = open ? (deal ?? prefill) : null;
  const [linksFor, setLinksFor] = useState<unknown>(null);
  if (session !== linksFor) {
    setLinksFor(session);
    if (session) setLinks(deal ? linksOf(deal) : prefillLinks);
  }

  const setLink = (type: keyof Links, next: LinkValue | null) => {
    setLinks((prev) => {
      const updated = { ...prev, [type]: next };
      // A contact or lead brings its company along when none is set yet.
      if (next?.company && type !== 'company' && !prev.company && canCompanies) {
        updated.company = { id: next.company.id, label: next.company.name };
        setValue('companyId', next.company.id, { shouldDirty: true });
      }
      return updated;
    });
    setValue(`${type}Id`, next?.id ?? null, { shouldDirty: true });
  };

  const onPipeline = (id: string) => {
    setValue('pipelineId', id, { shouldDirty: true });
    const first = byId.get(id)?.stages[0]?.key;
    if (first) setValue('stage', first, { shouldDirty: true });
  };

  const submitting = create.isPending || update.isPending;

  const onSubmit = handleSubmit(async (values) => {
    const body = omitEmptyCustomFields({ ...values });
    if (deal) {
      // Unchanged placement isn't sent: closed deals can't move, and it keeps the timeline clean.
      if (values.pipelineId === deal.pipeline.id && values.stage === deal.stage) {
        delete body.pipelineId;
        delete body.stage;
      }
      // Only send links that changed: an unchanged link may point at a record outside the caller's scope.
      if ((values.companyId ?? null) === (deal.company?.id ?? null)) delete body.companyId;
      if ((values.contactId ?? null) === (deal.contact?.id ?? null)) delete body.contactId;
      if ((values.leadId ?? null) === (deal.lead?.id ?? null)) delete body.leadId;
      if (!deal.customProbability && values.probability == null) delete body.probability;
    }
    try {
      if (deal) {
        await update.mutateAsync({ id: deal.id, body });
        toast.success('Deal updated');
      } else {
        const created = await create.mutateAsync(body);
        toast.success(`${created.title} added`, {
          action: { label: 'Open', onClick: () => navigate(`/deals/${created.id}`) },
        });
      }
      close();
    } catch (error) {
      handleFormError(error, setError, [...FIELDS, ...customFieldErrorNames(customFields)]);
    }
  });

  const probability = getValues('probability');
  const weighted =
    stage && typeof value === 'number'
      ? (value * (typeof probability === 'number' ? probability : stage.probability)) / 100
      : null;

  return (
    <Drawer
      open={open}
      onOpenChange={(next) => !next && close()}
      title={editing ? `Edit ${deal.title}` : 'New deal'}
      description={
        editing
          ? 'Update the amount, stage, dates and people.'
          : 'Track an opportunity through your pipeline.'
      }
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" form="deal-form" loading={submitting} disabled={editing && !isDirty}>
            {editing ? 'Save changes' : 'Create deal'}
          </Button>
        </>
      }
    >
      <form id="deal-form" onSubmit={onSubmit} noValidate className="space-y-7">
        <section className="space-y-4">
          <h3 className="text-xs font-semibold tracking-wide text-fg-subtle uppercase">Deal</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name" htmlFor="deal-title" error={errors.title?.message} className="sm:col-span-2">
              <Input
                id="deal-title"
                autoFocus
                autoComplete="off"
                placeholder="Acme — annual plan"
                aria-invalid={!!errors.title}
                {...register('title')}
              />
            </Field>
            <Field
              label={`Value (${currency})`}
              htmlFor="deal-value"
              error={errors.value?.message}
              hint={
                weighted !== null && weighted > 0
                  ? `${formatCurrency(weighted, currency)} weighted`
                  : undefined
              }
            >
              <Input
                id="deal-value"
                type="number"
                inputMode="decimal"
                min={0}
                step="any"
                className="tabular"
                aria-invalid={!!errors.value}
                {...register('value', { setValueAs: (v: unknown) => (v === '' ? 0 : Number(v)) })}
              />
            </Field>
            <Field
              label="Expected close"
              htmlFor="deal-close"
              error={errors.expectedCloseDate?.message}
              optional
            >
              <Input
                id="deal-close"
                type="date"
                aria-invalid={!!errors.expectedCloseDate}
                {...register('expectedCloseDate', { setValueAs: nullableString })}
              />
            </Field>
          </div>
        </section>

        <section className="space-y-4">
          <h3 className="text-xs font-semibold tracking-wide text-fg-subtle uppercase">Pipeline</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            {pipelines.length > 1 && (
              <Field
                label="Pipeline"
                htmlFor="deal-pipeline"
                error={errors.pipelineId?.message}
                className="sm:col-span-2"
              >
                <NativeSelect
                  id="deal-pipeline"
                  value={pipelineId ?? ''}
                  disabled={closed}
                  onChange={(e) => onPipeline(e.target.value)}
                >
                  {pipelines.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            )}
            <Field
              label="Stage"
              htmlFor="deal-stage"
              error={errors.stage?.message}
              hint={closed ? 'Reopen the deal to move it' : undefined}
            >
              <NativeSelect id="deal-stage" disabled={closed || !pipeline} {...register('stage')}>
                {pipeline?.stages.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label} · {s.probability}%
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field
              label="Win probability"
              htmlFor="deal-probability"
              error={errors.probability?.message}
              hint={closed ? undefined : 'Leave empty to follow the stage'}
              optional
            >
              <Input
                id="deal-probability"
                type="number"
                inputMode="numeric"
                min={0}
                max={100}
                step={1}
                disabled={closed}
                placeholder={stage ? `${stage.probability}` : undefined}
                rightSlot={<span className="pr-1 text-xs text-fg-subtle">%</span>}
                className="tabular"
                aria-invalid={!!errors.probability}
                {...register('probability', { setValueAs: nullableNumber })}
              />
            </Field>
            <Field label="Owner" htmlFor="deal-owner" error={errors.ownerId?.message}>
              <NativeSelect id="deal-owner" {...register('ownerId', { setValueAs: nullableString })}>
                <option value="">Unassigned</option>
                {owners.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.fullName}
                    {o.id === meId ? ' (you)' : ''}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Tags" htmlFor="deal-tags" error={errors.tags?.message} optional>
              <Controller
                control={control}
                name="tags"
                render={({ field }) => (
                  <TagInput
                    id="deal-tags"
                    value={field.value ?? []}
                    onChange={field.onChange}
                    invalid={!!errors.tags}
                    suggestions={tags}
                  />
                )}
              />
            </Field>
          </div>
        </section>

        {(canCompanies || canContacts || canLeads || links.company || links.contact || links.lead) && (
          <section className="space-y-4">
            <h3 className="text-xs font-semibold tracking-wide text-fg-subtle uppercase">People</h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <LinkField
                type="company"
                label="Company"
                allowed={canCompanies}
                value={links.company}
                onChange={(v) => setLink('company', v)}
                error={errors.companyId?.message}
              />
              <LinkField
                type="contact"
                label="Contact"
                allowed={canContacts}
                value={links.contact}
                onChange={(v) => setLink('contact', v)}
                error={errors.contactId?.message}
              />
              {(links.lead || canLeads) && (
                <LinkField
                  type="lead"
                  label="Lead"
                  allowed={canLeads}
                  value={links.lead}
                  onChange={(v) => setLink('lead', v)}
                  error={errors.leadId?.message}
                />
              )}
            </div>
          </section>
        )}

        <CustomFieldsFormSection fields={customFields} control={control} errors={errors} idPrefix="deal" />

        <section className="space-y-4">
          <h3 className="text-xs font-semibold tracking-wide text-fg-subtle uppercase">Notes</h3>
          <Field label="Description" htmlFor="deal-description" error={errors.description?.message} optional>
            <Textarea
              id="deal-description"
              rows={4}
              placeholder="What they're buying, who decides, what's next…"
              {...register('description')}
            />
          </Field>
        </section>
      </form>
    </Drawer>
  );
}

function LinkField({
  type,
  label,
  allowed,
  value,
  onChange,
  error,
}: {
  type: 'company' | 'contact' | 'lead';
  label: string;
  allowed: boolean;
  value: LinkValue | null;
  onChange: (value: LinkValue | null) => void;
  error?: string;
}) {
  const id = `deal-${type}`;
  return (
    <Field label={label} htmlFor={id} error={error} optional>
      {allowed ? (
        <LinkPicker id={id} type={type} value={value} onChange={onChange} invalid={!!error} />
      ) : (
        <p id={id} className="flex h-9 items-center truncate text-sm text-fg-muted">
          {value?.label ?? '—'}
        </p>
      )}
    </Field>
  );
}
