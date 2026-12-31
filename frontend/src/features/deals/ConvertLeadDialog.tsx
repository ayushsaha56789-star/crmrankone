import { zodResolver } from '@hookform/resolvers/zod';
import { dealCreateSchema, type LeadDTO } from '@rankone/shared';
import { Building2, ContactRound, Sparkles } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import type { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input, NativeSelect } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { useCustomFieldList } from '@/features/custom-fields/api';
import { CustomFieldsFormSection } from '@/features/custom-fields/CustomFieldsFormSection';
import {
  customFieldDefaults,
  customFieldErrorNames,
  omitEmptyCustomFields,
  withCustomFields,
} from '@/features/custom-fields/form';
import { useCurrency, useLeadStatuses } from '@/features/leads/hooks';
import { useOwnerOptions } from '@/features/settings/api';
import { usePermission } from '@/hooks/usePermission';
import { isApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth-store';
import { handleFormError } from '@/lib/form';
import { useConvertLead, usePipelineIndex } from './api';

const convertDealSchema = dealCreateSchema.pick({
  title: true,
  value: true,
  pipelineId: true,
  stage: true,
  expectedCloseDate: true,
  ownerId: true,
  customFields: true,
});
type FormInput = z.input<typeof convertDealSchema>;
type FormOutput = z.output<typeof convertDealSchema>;

const FIELDS = ['title', 'value', 'pipelineId', 'stage', 'expectedCloseDate', 'ownerId'] as const;

const nullableString = (v: unknown) => (v === '' || v == null ? null : String(v));

/** Turns a lead into a deal, optionally creating its company and contact records on the way. */
export function ConvertLeadDialog({
  lead,
  open,
  onOpenChange,
}: {
  lead: LeadDTO;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Convert to a deal"
      description={`Start tracking ${lead.fullName} as an opportunity in your pipeline.`}
      className="max-w-lg"
    >
      {open && <ConvertForm lead={lead} onDone={() => onOpenChange(false)} />}
    </Dialog>
  );
}

function ConvertForm({ lead, onDone }: { lead: LeadDTO; onDone: () => void }) {
  const navigate = useNavigate();
  const meId = useAuth((s) => s.me?.user.id);
  const currency = useCurrency();
  const owners = useOwnerOptions();
  const { statuses } = useLeadStatuses();
  const { pipelines, byId, defaultPipeline } = usePipelineIndex();
  const canCompanies = usePermission('companies:manage');
  const canContacts = usePermission('contacts:manage');
  const customFields = useCustomFieldList('deals');
  const convert = useConvertLead();

  const companyName = lead.company?.name ?? lead.companyName;
  const canCreateCompany = canCompanies && !lead.company && Boolean(lead.companyName);
  const hasPerson = Boolean(lead.email || lead.phone || lead.lastName);
  const [createCompany, setCreateCompany] = useState(canCreateCompany);
  const [createContact, setCreateContact] = useState(canContacts && hasPerson);
  const won = statuses.filter((s) => s.category === 'won');
  const [leadStatus, setLeadStatus] = useState(won[0]?.key ?? lead.status);

  const resolver = useMemo(
    () => withCustomFields(zodResolver(convertDealSchema), customFields, 'create', undefined),
    [customFields],
  );
  const form = useForm<FormInput, unknown, FormOutput>({
    resolver,
    defaultValues: {
      title: companyName ? `${companyName} deal` : `${lead.fullName} deal`,
      value: lead.value ?? 0,
      pipelineId: defaultPipeline?.id,
      stage: defaultPipeline?.stages[0]?.key,
      expectedCloseDate: null,
      ownerId: lead.owner?.id ?? meId ?? null,
      customFields: customFieldDefaults(customFields, undefined),
    },
  });
  const {
    register,
    handleSubmit,
    control,
    setError,
    setValue,
    formState: { errors },
  } = form;
  const pipelineId = useWatch({ control, name: 'pipelineId' });
  const pipeline = (pipelineId ? byId.get(pipelineId) : undefined) ?? defaultPipeline;

  const onSubmit = handleSubmit(async (values) => {
    try {
      const result = await convert.mutateAsync({
        leadId: lead.id,
        body: {
          deal: omitEmptyCustomFields({
            ...values,
            pipelineId: values.pipelineId ?? pipeline?.id,
            stage: values.stage ?? pipeline?.stages[0]?.key,
          }) as FormOutput,
          createCompany: createCompany && canCreateCompany,
          createContact: createContact && canContacts,
          leadStatus,
        },
      });
      const extras = [result.createdCompany && 'a company', result.createdContact && 'a contact'].filter(
        Boolean,
      );
      toast.success(`${result.deal.title} created`, {
        description: extras.length ? `Also added ${extras.join(' and ')}.` : undefined,
      });
      onDone();
      navigate(`/deals/${result.deal.id}`);
    } catch (error) {
      // The API reports deal fields as `deal.title`; map them onto this form's fields.
      if (isApiError(error) && error.code === 'VALIDATION_ERROR' && error.fields) {
        const known = new Set<string>([...FIELDS, ...customFieldErrorNames(customFields)]);
        let applied = false;
        for (const [path, messages] of Object.entries(error.fields)) {
          const name = path.replace(/^deal\./, '');
          if (known.has(name) && messages[0]) {
            setError(name as keyof FormInput, { type: 'server', message: messages[0] });
            applied = true;
          }
        }
        if (applied) return;
        const other = Object.values(error.fields)[0]?.[0];
        if (other) {
          toast.error(other);
          return;
        }
      }
      handleFormError(error, setError, FIELDS);
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Deal name"
          htmlFor="convert-title"
          error={errors.title?.message}
          className="sm:col-span-2"
        >
          <Input id="convert-title" autoFocus aria-invalid={!!errors.title} {...register('title')} />
        </Field>
        <Field label={`Value (${currency})`} htmlFor="convert-value" error={errors.value?.message}>
          <Input
            id="convert-value"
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
          htmlFor="convert-close"
          error={errors.expectedCloseDate?.message}
          optional
        >
          <Input
            id="convert-close"
            type="date"
            {...register('expectedCloseDate', { setValueAs: nullableString })}
          />
        </Field>
        {pipelines.length > 1 && (
          <Field label="Pipeline" htmlFor="convert-pipeline" error={errors.pipelineId?.message}>
            <NativeSelect
              id="convert-pipeline"
              value={pipeline?.id ?? ''}
              onChange={(e) => {
                setValue('pipelineId', e.target.value);
                setValue('stage', byId.get(e.target.value)?.stages[0]?.key);
              }}
            >
              {pipelines.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
        )}
        <Field label="Stage" htmlFor="convert-stage" error={errors.stage?.message}>
          <NativeSelect id="convert-stage" {...register('stage')}>
            {pipeline?.stages.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label} · {s.probability}%
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Owner" htmlFor="convert-owner" error={errors.ownerId?.message}>
          <NativeSelect id="convert-owner" {...register('ownerId', { setValueAs: nullableString })}>
            <option value="">Unassigned</option>
            {owners.map((o) => (
              <option key={o.id} value={o.id}>
                {o.fullName}
                {o.id === meId ? ' (you)' : ''}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Then mark the lead as" htmlFor="convert-status">
          <NativeSelect
            id="convert-status"
            value={leadStatus}
            onChange={(e) => setLeadStatus(e.target.value)}
          >
            {statuses.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>

      {(canCreateCompany || lead.company || (canContacts && hasPerson)) && (
        <div className="space-y-2 rounded-xl border border-border bg-surface-2/40 p-3">
          {lead.company ? (
            <p className="flex items-center gap-2.5 text-sm text-fg-muted">
              <Building2 className="size-4 shrink-0 text-fg-subtle" />
              Linked to <span className="font-medium text-fg">{lead.company.name}</span>
            </p>
          ) : (
            canCreateCompany && (
              <Toggle
                icon={<Building2 />}
                label={`Add ${lead.companyName} as a company`}
                hint="Or link it, if a company with that name exists"
                checked={createCompany}
                onChange={setCreateCompany}
              />
            )
          )}
          {canContacts && hasPerson && (
            <Toggle
              icon={<ContactRound />}
              label={`Add ${lead.fullName} as a contact`}
              hint={lead.email ? 'Or link the contact with the same email' : undefined}
              checked={createContact}
              onChange={setCreateContact}
            />
          )}
        </div>
      )}

      <CustomFieldsFormSection fields={customFields} control={control} errors={errors} idPrefix="convert" />

      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onDone} disabled={convert.isPending}>
          Cancel
        </Button>
        <Button type="submit" loading={convert.isPending} leftIcon={<Sparkles className="size-4" />}>
          Create deal
        </Button>
      </div>
    </form>
  );
}

function Toggle({
  icon,
  label,
  hint,
  checked,
  onChange,
}: {
  icon: ReactNode;
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-2.5 text-sm">
      <span className="shrink-0 text-fg-subtle [&_svg]:size-4">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-fg">{label}</span>
        {hint && <span className="block text-xs text-fg-subtle">{hint}</span>}
      </span>
      <Switch checked={checked} onCheckedChange={onChange} label={label} />
    </label>
  );
}
