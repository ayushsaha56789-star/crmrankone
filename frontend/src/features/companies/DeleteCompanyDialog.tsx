import type { CompanyDTO } from '@rankone/shared';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/ui/dialog';
import { useDeleteCompany } from './api';

/** Confirms a company delete and spells out what happens to everything attached to it. */
export function DeleteCompanyDialog({
  company,
  onClose,
  onDeleted,
}: {
  company: CompanyDTO | null;
  onClose: () => void;
  onDeleted?: () => void;
}) {
  const remove = useDeleteCompany();
  const people =
    company && company.leadCount > 0
      ? `${company.leadCount} linked ${company.leadCount === 1 ? 'lead stays' : 'leads stay'} in your pipeline but ${company.leadCount === 1 ? 'is' : 'are'} unlinked (keeping the company name). `
      : '';
  return (
    <ConfirmDialog
      open={company !== null}
      onOpenChange={(open) => !open && onClose()}
      title={`Delete ${company?.name ?? 'company'}?`}
      description={`${people}The company's notes and tasks are deleted with it. This can't be undone.`}
      confirmLabel="Delete company"
      loading={remove.isPending}
      onConfirm={() => {
        if (!company) return;
        remove.mutate(company.id, {
          onSuccess: () => {
            toast.success(`${company.name} deleted`);
            onClose();
            onDeleted?.();
          },
        });
      }}
    />
  );
}
