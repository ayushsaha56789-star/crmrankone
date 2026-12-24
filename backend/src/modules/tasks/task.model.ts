import { model, Schema, type Types } from 'mongoose';
import {
  RELATED_TYPES,
  TASK_PRIORITIES,
  TASK_STATUSES,
  TASK_TYPES,
  type RelatedType,
  type TaskPriority,
  type TaskStatus,
  type TaskType,
} from '@rankone/shared';
import { tenantPlugin } from '../../db/tenantPlugin.js';

/** Sort key for tasks without a due date, so they come after dated ones. */
export const NO_DUE_DATE = new Date('9999-12-31T23:59:59.999Z');

export interface TaskDoc {
  _id: Types.ObjectId;
  orgId: Types.ObjectId;
  title: string;
  description: string | null;
  type: TaskType;
  priority: TaskPriority;
  status: TaskStatus;
  dueAt: Date | null;
  allDay: boolean;
  /** dueAt, or NO_DUE_DATE. Maintained by a validate hook; only used for sorting. */
  dueSort: Date;
  remindAt: Date | null;
  reminderSentAt: Date | null;
  reminderAttempts: number;
  assigneeId: Types.ObjectId | null;
  relatedType: RelatedType | null;
  relatedId: Types.ObjectId | null;
  completedAt: Date | null;
  completedBy: Types.ObjectId | null;
  createdBy: Types.ObjectId | null;
  updatedBy: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const taskSchema = new Schema<TaskDoc>(
  {
    title: { type: String, required: true, trim: true },
    description: { type: String, default: null },
    type: { type: String, enum: TASK_TYPES, default: 'todo' },
    priority: { type: String, enum: TASK_PRIORITIES, default: 'medium' },
    status: { type: String, enum: TASK_STATUSES, default: 'open' },
    dueAt: { type: Date, default: null },
    allDay: { type: Boolean, default: false },
    dueSort: { type: Date, default: NO_DUE_DATE },
    remindAt: { type: Date, default: null },
    reminderSentAt: { type: Date, default: null },
    reminderAttempts: { type: Number, default: 0 },
    assigneeId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    relatedType: { type: String, enum: [...RELATED_TYPES, null], default: null },
    relatedId: { type: Schema.Types.ObjectId, default: null },
    completedAt: { type: Date, default: null },
    completedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

taskSchema.pre('validate', function () {
  this.dueSort = this.dueAt ?? NO_DUE_DATE;
  if (!this.dueAt) this.allDay = false;
});

taskSchema.plugin(tenantPlugin);
taskSchema.index({ orgId: 1, assigneeId: 1, status: 1, dueSort: 1 });
taskSchema.index({ orgId: 1, createdBy: 1, status: 1, dueSort: 1 });
taskSchema.index({ orgId: 1, status: 1, dueSort: 1 });
taskSchema.index({ orgId: 1, relatedType: 1, relatedId: 1, status: 1 });
taskSchema.index({ orgId: 1, status: 1, completedAt: -1 });
// Cross-tenant scan used only by the reminder job.
taskSchema.index(
  { remindAt: 1 },
  { partialFilterExpression: { status: 'open', remindAt: { $type: 'date' } } },
);

export const Task = model<TaskDoc>('Task', taskSchema);
