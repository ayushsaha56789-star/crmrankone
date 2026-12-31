import type { DealDTO } from '@rankone/shared';
import { create } from 'zustand';

/** Values to start a new deal with (e.g. the company when adding one from a company page). */
export interface DealPrefill {
  pipelineId?: string;
  stage?: string;
  companyId?: string;
  /** Shown on the prefilled link until the form is saved. */
  companyName?: string;
  contactId?: string;
  contactName?: string;
  leadId?: string;
  leadName?: string;
}

interface DealDrawerState {
  open: boolean;
  deal: DealDTO | null;
  prefill: DealPrefill;
  openCreate: (prefill?: DealPrefill) => void;
  openEdit: (deal: DealDTO) => void;
  close: () => void;
}

/** One create/edit drawer for the whole app (opened from lists, the board, records and ⌘K). */
export const useDealDrawer = create<DealDrawerState>()((set) => ({
  open: false,
  deal: null,
  prefill: {},
  openCreate: (prefill = {}) => set({ open: true, deal: null, prefill }),
  openEdit: (deal) => set({ open: true, deal, prefill: {} }),
  close: () => set({ open: false }),
}));
