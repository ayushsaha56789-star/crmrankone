import type { LeadDTO } from '@rankone/shared';
import { create } from 'zustand';

interface LeadDrawerState {
  open: boolean;
  lead: LeadDTO | null;
  defaultStatus: string | null;
  openCreate: (defaultStatus?: string) => void;
  openEdit: (lead: LeadDTO) => void;
  close: () => void;
}

/** One create/edit drawer for the whole app (opened from lists, board, dashboard and ⌘K). */
export const useLeadDrawer = create<LeadDrawerState>()((set) => ({
  open: false,
  lead: null,
  defaultStatus: null,
  openCreate: (defaultStatus) => set({ open: true, lead: null, defaultStatus: defaultStatus ?? null }),
  openEdit: (lead) => set({ open: true, lead, defaultStatus: null }),
  close: () => set({ open: false }),
}));
