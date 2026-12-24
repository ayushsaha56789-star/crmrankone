import type { CompanyDTO } from '@rankone/shared';
import { create } from 'zustand';

interface CompanyDrawerState {
  open: boolean;
  company: CompanyDTO | null;
  initialName: string;
  openCreate: (initialName?: string) => void;
  openEdit: (company: CompanyDTO) => void;
  close: () => void;
}

/** One create/edit drawer for companies (opened from the list, detail page and ⌘K). */
export const useCompanyDrawer = create<CompanyDrawerState>()((set) => ({
  open: false,
  company: null,
  initialName: '',
  openCreate: (initialName = '') => set({ open: true, company: null, initialName }),
  openEdit: (company) => set({ open: true, company, initialName: '' }),
  close: () => set({ open: false }),
}));
