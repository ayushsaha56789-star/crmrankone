import type { CompanyDTO, LeadDTO, Paginated, RelatedRef } from '@rankone/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Building2, Search, UserRound, X } from 'lucide-react';
import { useState } from 'react';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Combobox, type ComboGroup } from '@/components/ui/combobox';
import { useCompanySearch } from '@/features/companies/api';
import { CompanyLogo } from '@/features/companies/CompanyLogo';
import { useDebounce } from '@/hooks/useDebounce';
import { usePermission } from '@/hooks/usePermission';
import { api } from '@/lib/client';

function useLeadSearch(q: string, enabled: boolean) {
  return useQuery({
    queryKey: ['leads', 'search', q],
    queryFn: ({ signal }) =>
      api.get<Paginated<LeadDTO>>(
        '/leads',
        { q: q || undefined, limit: 5, sortBy: 'updatedAt:desc' },
        { signal },
      ),
    placeholderData: keepPreviousData,
    staleTime: 15_000,
    enabled,
  });
}

/** Picks the lead or company a task belongs to. Only searches record types the role can see. */
export function RelatedRecordPicker({
  id,
  value,
  onChange,
  invalid,
}: {
  id: string;
  value: RelatedRef | null;
  onChange: (value: RelatedRef | null) => void;
  invalid?: boolean;
}) {
  const canLeads = usePermission('leads:view');
  const canCompanies = usePermission('companies:view');
  const [text, setText] = useState('');
  const [focused, setFocused] = useState(false);
  const q = useDebounce(text.trim(), 200);
  const active = value === null && focused;
  const leads = useLeadSearch(q, active && canLeads);
  const companies = useCompanySearch(q, active && canCompanies);

  if (!canLeads && !canCompanies) {
    return <p className="text-sm text-fg-subtle">Your role can't link tasks to leads or companies.</p>;
  }

  if (value) {
    return (
      <div className="flex h-9 items-center gap-2 rounded-lg border border-border bg-surface-2/60 pr-1 pl-2 text-sm">
        {value.type === 'lead' ? (
          <Avatar name={value.label} size="xs" />
        ) : (
          <CompanyLogo name={value.label} size="xs" />
        )}
        <span className="min-w-0 flex-1 truncate">{value.label}</span>
        <span className="text-xs text-fg-subtle">{value.type === 'lead' ? 'Lead' : 'Company'}</span>
        <Button variant="ghost" size="icon-xs" aria-label="Remove link" onClick={() => onChange(null)}>
          <X className="size-3.5" />
        </Button>
      </div>
    );
  }

  const pick = (ref: RelatedRef) => {
    onChange(ref);
    setText('');
  };

  const groups: ComboGroup[] = [
    {
      key: 'leads',
      heading: 'Leads',
      options: (leads.data?.results ?? []).map((l) => ({
        key: `lead-${l.id}`,
        label: l.fullName,
        description: l.companyName ?? l.email ?? undefined,
        icon: <Avatar name={l.fullName} size="sm" />,
        onSelect: () => pick({ type: 'lead', id: l.id, label: l.fullName }),
      })),
    },
    {
      key: 'companies',
      heading: 'Companies',
      options: (companies.data?.results ?? []).map((c: CompanyDTO) => ({
        key: `company-${c.id}`,
        label: c.name,
        description: c.domain ?? c.industry ?? undefined,
        icon: <CompanyLogo name={c.name} size="sm" />,
        onSelect: () => pick({ type: 'company', id: c.id, label: c.name }),
      })),
    },
  ];

  const placeholder =
    canLeads && canCompanies
      ? 'Search leads and companies…'
      : canLeads
        ? 'Search leads…'
        : 'Search companies…';

  return (
    <div onFocus={() => setFocused(true)}>
      <Combobox
        id={id}
        value={text}
        onValueChange={setText}
        groups={groups}
        loading={leads.isFetching || companies.isFetching}
        placeholder={placeholder}
        invalid={invalid}
        leftIcon={
          canLeads && !canCompanies ? <UserRound /> : !canLeads && canCompanies ? <Building2 /> : <Search />
        }
        emptyText={q ? `Nothing matches “${q}”` : 'Start typing to search'}
      />
    </div>
  );
}
