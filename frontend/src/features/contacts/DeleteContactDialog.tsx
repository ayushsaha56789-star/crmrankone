import type { ContactDTO } from '@rankone/shared';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/ui/dialog';
import { useDeleteContact } from './api';

/** Confirms a contact delete and says what goes with it. */
export function DeleteContactDialog({
  contact,
  onClose,
  onDeleted,
}: {
  contact: ContactDTO | null;
  onClose: () => void;
  onDeleted?: () => void;
}) {
  const remove = useDeleteContact();
  return (
    <ConfirmDialog
      open={contact !== null}
      onOpenChange={(open) => !open && onClose()}
      title={`Delete ${contact?.fullName ?? 'contact'}?`}
      description="Their tasks, notes and files are deleted with them. This can't be undone."
      confirmLabel="Delete contact"
      loading={remove.isPending}
      onConfirm={() => {
        if (!contact) return;
        remove.mutate(contact.id, {
          onSuccess: () => {
            toast.success(`${contact.fullName} deleted`);
            onClose();
            onDeleted?.();
          },
        });
      }}
    />
  );
}
