import { Building2, Link2Off, Plus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Combobox, type ComboGroup } from '@/components/ui/combobox';
import { Tooltip } from '@/components/ui/menu';
import { useDebounce } from '@/hooks/useDebounce';
import { usePermission } from '@/hooks/usePermission';
import { isApiError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { useCompanySearch, useCreateCompany } from './api';
import { CompanyLogo } from './CompanyLogo';

export interface CompanyValue {
  companyName: string;
  companyId: string | null;
}

/**
 * Company field for the lead form: search existing companies to link one,
 * keep free text, or (with companies:manage) create the company on the spot.
 */
export function CompanyCombobox({
  id,
  value,
  onChange,
  invalid,
  website,
}: {
  id: string;
  value: CompanyValue;
  onChange: (value: CompanyValue) => void;
  invalid?: boolean;
  /** The lead's website, used to fill the new company's domain. */
  website?: string | null;
}) {
  const canManage = usePermission('companies:manage');
  const [focused, setFocused] = useState(false);
  const q = useDebounce(value.companyName.trim(), 200);
  const search = useCompanySearch(q, focused);
  const create = useCreateCompany();
  const linked = value.companyId !== null;
  const typed = value.companyName.trim();

  const createCompany = async () => {
    const attempt = (body: Record<string, unknown>) => create.mutateAsync(body);
    try {
      let company;
      try {
        company = await attempt({ name: typed, ...(website ? { website } : {}) });
      } catch (error) {
        // Another company already owns that domain: create it without one.
        if (website && isApiError(error) && error.code === 'CONFLICT')
          company = await attempt({ name: typed });
        else throw error;
      }
      onChange({ companyName: company.name, companyId: company.id });
      toast.success(`${company.name} created and linked`);
    } catch (error) {
      if (isApiError(error) && error.status === 402) return;
      const field = isApiError(error) && error.fields ? Object.values(error.fields)[0]?.[0] : undefined;
      toast.error(field ?? (error instanceof Error ? error.message : "Couldn't create the company"));
    }
  };

  const results = search.data?.results ?? [];
  const exact = results.some((c) => c.name.toLowerCase() === typed.toLowerCase());
  const groups: ComboGroup[] = [
    {
      key: 'companies',
      heading: results.length ? 'Companies' : undefined,
      options: results.map((c) => ({
        key: c.id,
        label: c.name,
        description: [c.domain, c.industry].filter(Boolean).join(' · ') || undefined,
        icon: <CompanyLogo name={c.name} size="sm" />,
        onSelect: () => onChange({ companyName: c.name, companyId: c.id }),
      })),
    },
    {
      key: 'actions',
      options:
        canManage && typed && !exact && !linked
          ? [
              {
                key: 'create',
                action: true,
                label: (
                  <>
                    Create company “<span className="font-medium">{typed}</span>”
                  </>
                ),
                icon: <Plus />,
                onSelect: () => void createCompany(),
              },
            ]
          : [],
    },
  ];

  return (
    <div onFocus={() => setFocused(true)}>
      <Combobox
        id={id}
        value={value.companyName}
        onValueChange={(companyName) => onChange({ companyName, companyId: null })}
        groups={linked ? [] : groups}
        loading={search.isFetching || create.isPending}
        placeholder="Acme Inc."
        invalid={invalid}
        leftIcon={<Building2 className={cn(linked && 'text-primary')} />}
        emptyText={typed ? 'No matching company. Keep typing to use free text.' : 'Type to search companies'}
        rightSlot={
          linked ? (
            <Tooltip content="Linked to the company record. Click to unlink.">
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="Unlink company"
                onClick={() => onChange({ companyName: value.companyName, companyId: null })}
              >
                <Link2Off className="size-3.5 text-primary" />
              </Button>
            </Tooltip>
          ) : undefined
        }
      />
    </div>
  );
}
