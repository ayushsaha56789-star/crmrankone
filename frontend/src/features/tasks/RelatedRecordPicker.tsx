import {
  RELATED_TYPE_LABELS,
  type DealDTO,
  type LeadDTO,
  type Paginated,
  type RelatedRef,
} from '@rankone/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Search, X } from 'lucide-react';
import { useState } from 'react';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Combobox, type ComboGroup } from '@/components/ui/combobox';
import { useCompanySearch } from '@/features/companies/api';
import { CompanyLogo } from '@/features/companies/CompanyLogo';
import { useContactSearch } from '@/features/contacts/api';
import { useDebounce } from '@/hooks/useDebounce';
import { usePermission } from '@/hooks/usePermission';
import { api } from '@/lib/client';
import { RELATED_ICONS } from '@/lib/related';

const DealIcon = RELATED_ICONS.deal;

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

function useDealSearch(q: string, enabled: boolean) {
  return useQuery({
    queryKey: ['deals', 'search', q],
    queryFn: ({ signal }) =>
      api.get<Paginated<DealDTO>>(
        '/deals',
        { q: q || undefined, limit: 5, sortBy: 'updatedAt:desc' },
        { signal },
      ),
    placeholderData: keepPreviousData,
    staleTime: 15_000,
    enabled,
  });
}

/** "leads, companies and contacts" for the types the role can search. */
function joinNouns(nouns: string[]): string {
  if (nouns.length <= 1) return nouns[0] ?? '';
  return `${nouns.slice(0, -1).join(', ')} and ${nouns[nouns.length - 1]}`;
}

/** Picks the lead, deal, company or contact a task belongs to. Only searches record types the role can see. */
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
  const canContacts = usePermission('contacts:view');
  const canDeals = usePermission('deals:view');
  const [text, setText] = useState('');
  const [focused, setFocused] = useState(false);
  const q = useDebounce(text.trim(), 200);
  const active = value === null && focused;
  const leads = useLeadSearch(q, active && canLeads);
  const companies = useCompanySearch(q, active && canCompanies);
  const contacts = useContactSearch(q, active && canContacts);
  const deals = useDealSearch(q, active && canDeals);

  if (!canLeads && !canCompanies && !canContacts && !canDeals) {
    return <p className="text-sm text-fg-subtle">Your role can't link tasks to records.</p>;
  }

  if (value) {
    return (
      <div className="flex h-9 items-center gap-2 rounded-lg border border-border bg-surface-2/60 pr-1 pl-2 text-sm">
        {value.type === 'company' ? (
          <CompanyLogo name={value.label} size="xs" />
        ) : value.type === 'deal' ? (
          <DealIcon className="size-4 text-fg-subtle" />
        ) : (
          <Avatar name={value.label} size="xs" />
        )}
        <span className="min-w-0 flex-1 truncate">{value.label}</span>
        <span className="text-xs text-fg-subtle">{RELATED_TYPE_LABELS[value.type]}</span>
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
      options: canLeads
        ? (leads.data?.results ?? []).map((l) => ({
            key: `lead-${l.id}`,
            label: l.fullName,
            description: l.companyName ?? l.email ?? undefined,
            icon: <Avatar name={l.fullName} size="sm" />,
            onSelect: () => pick({ type: 'lead', id: l.id, label: l.fullName }),
          }))
        : [],
    },
    {
      key: 'deals',
      heading: 'Deals',
      options: canDeals
        ? (deals.data?.results ?? []).map((d) => ({
            key: `deal-${d.id}`,
            label: d.title,
            description: d.company?.name ?? undefined,
            icon: (
              <span className="flex size-6 items-center justify-center rounded-md bg-surface-2 text-fg-muted">
                <DealIcon className="size-3.5" />
              </span>
            ),
            onSelect: () => pick({ type: 'deal', id: d.id, label: d.title }),
          }))
        : [],
    },
    {
      key: 'contacts',
      heading: 'Contacts',
      options: canContacts
        ? (contacts.data?.results ?? []).map((c) => ({
            key: `contact-${c.id}`,
            label: c.fullName,
            description: [c.jobTitle, c.company?.name].filter(Boolean).join(' · ') || c.email || undefined,
            icon: <Avatar name={c.fullName} size="sm" />,
            onSelect: () => pick({ type: 'contact', id: c.id, label: c.fullName }),
          }))
        : [],
    },
    {
      key: 'companies',
      heading: 'Companies',
      options: canCompanies
        ? (companies.data?.results ?? []).map((c) => ({
            key: `company-${c.id}`,
            label: c.name,
            description: c.domain ?? c.industry ?? undefined,
            icon: <CompanyLogo name={c.name} size="sm" />,
            onSelect: () => pick({ type: 'company', id: c.id, label: c.name }),
          }))
        : [],
    },
  ];

  const searchable = [
    canLeads && 'leads',
    canDeals && 'deals',
    canCompanies && 'companies',
    canContacts && 'contacts',
  ].filter((n): n is string => Boolean(n));
  const only = searchable.length === 1;
  const OnlyIcon = canLeads
    ? RELATED_ICONS.lead
    : canDeals
      ? RELATED_ICONS.deal
      : canCompanies
        ? RELATED_ICONS.company
        : RELATED_ICONS.contact;

  return (
    <div onFocus={() => setFocused(true)}>
      <Combobox
        id={id}
        value={text}
        onValueChange={setText}
        groups={groups}
        loading={leads.isFetching || companies.isFetching || contacts.isFetching || deals.isFetching}
        placeholder={`Search ${joinNouns(searchable)}…`}
        invalid={invalid}
        leftIcon={only ? <OnlyIcon /> : <Search />}
        emptyText={q ? `Nothing matches “${q}”` : 'Start typing to search'}
      />
    </div>
  );
}
