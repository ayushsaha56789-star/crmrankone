import type { CompanyRef, ContactDTO } from '@rankone/shared';
import { create } from 'zustand';

interface ContactDrawerState {
  open: boolean;
  contact: ContactDTO | null;
  /** Pre-selected company when adding a contact from a company page. */
  company: CompanyRef | null;
  initialName: string;
  openCreate: (options?: { company?: CompanyRef | null; initialName?: string }) => void;
  openEdit: (contact: ContactDTO) => void;
  close: () => void;
}

/** One create/edit drawer for contacts (opened from the list, company and detail pages, and ⌘K). */
export const useContactDrawer = create<ContactDrawerState>()((set) => ({
  open: false,
  contact: null,
  company: null,
  initialName: '',
  openCreate: (options = {}) =>
    set({
      open: true,
      contact: null,
      company: options.company ?? null,
      initialName: options.initialName ?? '',
    }),
  openEdit: (contact) => set({ open: true, contact, company: null, initialName: '' }),
  close: () => set({ open: false }),
}));
