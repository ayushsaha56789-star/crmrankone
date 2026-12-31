/** Records that tasks, notes and files can be attached to. */
export const RELATED_TYPES = ['lead', 'company', 'contact', 'deal'] as const;
export type RelatedType = (typeof RELATED_TYPES)[number];

export const RELATED_TYPE_LABELS: Record<RelatedType, string> = {
  lead: 'Lead',
  company: 'Company',
  contact: 'Contact',
  deal: 'Deal',
};

export const TASK_TYPES = ['todo', 'call', 'email', 'meeting', 'follow_up'] as const;
export type TaskType = (typeof TASK_TYPES)[number];

export const TASK_TYPE_LABELS: Record<TaskType, string> = {
  todo: 'To-do',
  call: 'Call',
  email: 'Email',
  meeting: 'Meeting',
  follow_up: 'Follow-up',
};

export const TASK_PRIORITIES = ['low', 'medium', 'high'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const TASK_PRIORITY_LABELS: Record<TaskPriority, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
};

export const TASK_STATUSES = ['open', 'done'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

/** Fields the task list can be sorted by. Tasks without a due date sort last when sorting by dueAt. */
export const TASK_SORT_FIELDS = ['dueAt', 'createdAt', 'updatedAt', 'completedAt', 'title'] as const;
export type TaskSortField = (typeof TASK_SORT_FIELDS)[number];

/** How many times the reminder job tries a task before giving up. */
export const TASK_REMINDER_MAX_ATTEMPTS = 3;
