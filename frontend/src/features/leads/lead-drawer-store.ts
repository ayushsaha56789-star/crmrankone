import type { LeadDTO } from '@rankone/shared';
import { create } from 'zustand';

/** Values to start a new lead with (e.g. the company when adding a person from a company page). */
export interface LeadPrefill {
  companyId?: string;
  companyName?: string;
}

interface LeadDrawerState {
  open: boolean;
  lead: LeadDTO | null;
  defaultStatus: string | null;
  prefill: LeadPrefill;
  openCreate: (defaultStatus?: string, prefill?: LeadPrefill) => void;
  openEdit: (lead: LeadDTO) => void;
  close: () => void;
}

/** One create/edit drawer for the whole app (opened from lists, board, dashboard and ⌘K). */
export const useLeadDrawer = create<LeadDrawerState>()((set) => ({
  open: false,
  lead: null,
  defaultStatus: null,
  prefill: {},
  openCreate: (defaultStatus, prefill = {}) =>
    set({ open: true, lead: null, defaultStatus: defaultStatus ?? null, prefill }),
  openEdit: (lead) => set({ open: true, lead, defaultStatus: null, prefill: {} }),
  close: () => set({ open: false }),
}));
