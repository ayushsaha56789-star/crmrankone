import type { RelatedType } from '@rankone/shared';
import type { Types } from 'mongoose';
import { deleteFilesFor } from '../files/files.service.js';
import { Note } from '../notes/note.model.js';
import { Task } from '../tasks/task.model.js';

/**
 * Removes the notes, tasks and files attached to deleted leads, companies or
 * contacts, so no orphaned reminders fire, no notes outlive the record they
 * describe, and no stored bytes are left behind.
 */
export async function deleteAttachedWork(type: RelatedType, ids: Types.ObjectId[]): Promise<void> {
  if (!ids.length) return;
  await Promise.all([
    Note.deleteMany({ parentType: type, parentId: { $in: ids } }),
    Task.deleteMany({ relatedType: type, relatedId: { $in: ids } }),
    deleteFilesFor(type, ids),
  ]);
}
