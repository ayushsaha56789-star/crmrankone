import type { TaskPriority, TaskType } from '@rankone/shared';
import { CalendarClock, ListTodo, Mail, Phone, Repeat2, type LucideIcon } from 'lucide-react';

export const TASK_TYPE_ICONS: Record<TaskType, LucideIcon> = {
  todo: ListTodo,
  call: Phone,
  email: Mail,
  meeting: CalendarClock,
  follow_up: Repeat2,
};

/** Text colour per priority; low priority stays quiet. */
export const PRIORITY_TONE: Record<TaskPriority, string> = {
  high: 'text-danger',
  medium: 'text-warning',
  low: 'text-fg-subtle',
};
