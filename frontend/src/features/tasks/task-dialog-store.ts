import type { RelatedRef, TaskDTO } from '@rankone/shared';
import { create } from 'zustand';

export interface TaskDefaults {
  title?: string;
  related?: RelatedRef | null;
  dueAt?: string | null;
  allDay?: boolean;
}

interface TaskDialogState {
  open: boolean;
  task: TaskDTO | null;
  defaults: TaskDefaults;
  openCreate: (defaults?: TaskDefaults) => void;
  openEdit: (task: TaskDTO) => void;
  close: () => void;
}

/** One create/edit dialog for tasks, opened from the tasks page, record pages, the dashboard and ⌘K. */
export const useTaskDialog = create<TaskDialogState>()((set) => ({
  open: false,
  task: null,
  defaults: {},
  openCreate: (defaults = {}) => set({ open: true, task: null, defaults }),
  openEdit: (task) => set({ open: true, task, defaults: {} }),
  close: () => set({ open: false }),
}));
