import type { RelatedType } from '@rankone/shared';
import type { Types } from 'mongoose';
import { Deal } from '../deals/deal.model.js';
import { deleteFilesFor } from '../files/files.service.js';
import { Note } from '../notes/note.model.js';
import { Task } from '../tasks/task.model.js';

/**
 * Removes the notes, tasks and files attached to deleted leads, companies,
 * contacts or deals, so no orphaned reminders fire, no notes outlive the
 * record they describe, and no stored bytes are left behind. Deals linked to
 * a deleted lead, company or contact stay, without the link.
 */
export async function deleteAttachedWork(type: RelatedType, ids: Types.ObjectId[]): Promise<void> {
  if (!ids.length) return;
  await Promise.all([
    Note.deleteMany({ parentType: type, parentId: { $in: ids } }),
    Task.deleteMany({ relatedType: type, relatedId: { $in: ids } }),
    deleteFilesFor(type, ids),
    unlinkDeals(type, ids),
  ]);
}

const DEAL_LINK: Partial<Record<RelatedType, 'leadId' | 'companyId' | 'contactId'>> = {
  lead: 'leadId',
  company: 'companyId',
  contact: 'contactId',
};

/**
 * Deals outlive the lead, company or contact they were linked to: the link is
 * cleared (all deals, not only the caller's), the deal and its history stay.
 */
export async function unlinkDeals(type: RelatedType, ids: Types.ObjectId[]): Promise<void> {
  const field = DEAL_LINK[type];
  if (!field || !ids.length) return;
  await Deal.updateMany({ [field]: { $in: ids } }, { $set: { [field]: null } }, { timestamps: false });
}
