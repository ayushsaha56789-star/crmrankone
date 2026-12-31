import type { LeadDTO, Paginated } from '@rankone/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useState } from 'react';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Combobox, type ComboOption } from '@/components/ui/combobox';
import { useCompanySearch } from '@/features/companies/api';
import { CompanyLogo } from '@/features/companies/CompanyLogo';
import { useContactSearch } from '@/features/contacts/api';
import { useDebounce } from '@/hooks/useDebounce';
import { api } from '@/lib/client';
import { RELATED_ICONS } from '@/lib/related';

export type LinkType = 'company' | 'contact' | 'lead';

export interface LinkValue {
  id: string;
  label: string;
  /** Company of a picked contact or lead, so the form can fill it in. */
  company?: { id: string; name: string } | null;
}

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

const NOUNS: Record<LinkType, string> = { company: 'companies', contact: 'contacts', lead: 'leads' };

/** Picks one company, contact or lead to link a deal to. */
export function LinkPicker({
  id,
  type,
  value,
  onChange,
  invalid,
}: {
  id: string;
  type: LinkType;
  value: LinkValue | null;
  onChange: (value: LinkValue | null) => void;
  invalid?: boolean;
}) {
  const [text, setText] = useState('');
  const [focused, setFocused] = useState(false);
  const q = useDebounce(text.trim(), 200);
  const active = value === null && focused;
  const companies = useCompanySearch(q, active && type === 'company');
  const contacts = useContactSearch(q, active && type === 'contact');
  const leads = useLeadSearch(q, active && type === 'lead');
  const Icon = RELATED_ICONS[type];

  if (value) {
    return (
      <div className="flex h-9 items-center gap-2 rounded-lg border border-border bg-surface-2/60 pr-1 pl-2 text-sm">
        {type === 'company' ? (
          <CompanyLogo name={value.label} size="xs" />
        ) : (
          <Avatar name={value.label} size="xs" />
        )}
        <span className="min-w-0 flex-1 truncate">{value.label}</span>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={`Remove ${value.label}`}
          onClick={() => onChange(null)}
        >
          <X className="size-3.5" />
        </Button>
      </div>
    );
  }

  const pick = (next: LinkValue) => {
    onChange(next);
    setText('');
  };

  let options: ComboOption[];
  if (type === 'company') {
    options = (companies.data?.results ?? []).map((c) => ({
      key: c.id,
      label: c.name,
      description: c.domain ?? c.industry ?? undefined,
      icon: <CompanyLogo name={c.name} size="sm" />,
      onSelect: () => pick({ id: c.id, label: c.name }),
    }));
  } else if (type === 'contact') {
    options = (contacts.data?.results ?? []).map((c) => ({
      key: c.id,
      label: c.fullName,
      description: [c.jobTitle, c.company?.name].filter(Boolean).join(' · ') || c.email || undefined,
      icon: <Avatar name={c.fullName} size="sm" />,
      onSelect: () => pick({ id: c.id, label: c.fullName, company: c.company }),
    }));
  } else {
    options = (leads.data?.results ?? []).map((l) => ({
      key: l.id,
      label: l.fullName,
      description: l.companyName ?? l.email ?? undefined,
      icon: <Avatar name={l.fullName} size="sm" />,
      onSelect: () => pick({ id: l.id, label: l.fullName, company: l.company }),
    }));
  }
  const query = type === 'company' ? companies : type === 'contact' ? contacts : leads;

  return (
    <div onFocus={() => setFocused(true)}>
      <Combobox
        id={id}
        value={text}
        onValueChange={setText}
        groups={[{ key: type, options }]}
        loading={query.isFetching}
        placeholder={`Search ${NOUNS[type]}…`}
        invalid={invalid}
        leftIcon={<Icon />}
        emptyText={q ? `Nothing matches “${q}”` : 'Start typing to search'}
      />
    </div>
  );
}
