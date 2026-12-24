import type { RelatedType } from '@rankone/shared';
import type { Types } from 'mongoose';
import { Note } from '../notes/note.model.js';
import { Task } from '../tasks/task.model.js';

/**
 * Removes the notes and tasks attached to deleted leads or companies, so no
 * orphaned reminders fire and no notes outlive the record they describe.
 */
export async function deleteAttachedWork(type: RelatedType, ids: Types.ObjectId[]): Promise<void> {
  if (!ids.length) return;
  await Promise.all([
    Note.deleteMany({ parentType: type, parentId: { $in: ids } }),
    Task.deleteMany({ relatedType: type, relatedId: { $in: ids } }),
  ]);
}
