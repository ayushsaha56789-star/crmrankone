import { create } from 'zustand';
import type { ApiError } from './api';

interface UpgradeState {
  error: ApiError | null;
  show: (error: ApiError) => void;
  close: () => void;
}

/** Drives the global "Upgrade plan" dialog opened by any 402 response. */
export const useUpgrade = create<UpgradeState>()((set) => ({
  error: null,
  show: (error) => set({ error }),
  close: () => set({ error: null }),
}));
