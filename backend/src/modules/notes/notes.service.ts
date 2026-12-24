import type { z } from 'zod';
import type {
  NoteDTO,
  noteCreateSchema,
  noteListQuerySchema,
  noteUpdateSchema,
  Paginated,
  RelatedType,
} from '@rankone/shared';
import { ApiError } from '../../lib/errors.js';
import { richTextToPlain, sanitizeRichText } from '../../lib/richText.js';
import {
  canEditRelatedType,
  findVisibleRelated,
  requireVisibleRelated,
  touchRelated,
} from '../access/related.js';
import { recordActivity } from '../activity/activity.service.js';
import type { Principal } from '../auth/principal.js';
import { toUserRef } from '../users/user.mapper.js';
import { Note, type NoteDoc } from './note.model.js';

type NoteCreate = z.output<typeof noteCreateSchema>;
type NoteUpdate = z.output<typeof noteUpdateSchema>;
type NoteListQuery = z.output<typeof noteListQuerySchema>;
type PopulatedNote = Omit<NoteDoc, 'authorId'> & { authorId: unknown };

const AUTHOR = { path: 'authorId', select: 'firstName lastName email' };

/**
 * Notes inherit access from the lead or company they're on:
 *  - read:   can view the parent (permission + data scope)
 *  - write:  can also edit the parent (leads:update / companies:manage)
 *  - edit:   the author only, so nobody can put words in someone else's mouth
 *  - delete: the author, or someone with org-wide scope who can edit the parent
 */

function authorIdOf(note: { authorId: unknown }): string | null {
  const author = note.authorId as { _id?: unknown } | null;
  if (!author) return null;
  return String(typeof author === 'object' && '_id' in author ? author._id : author);
}

function permissionsFor(principal: Principal, note: { parentType: RelatedType; authorId: unknown }) {
  const canWrite = canEditRelatedType(principal, note.parentType);
  const isAuthor = authorIdOf(note) === principal.userId;
  return {
    canWrite,
    canEdit: canWrite && isAuthor,
    canDelete: canWrite && (isAuthor || principal.dataScope === 'org'),
  };
}

function toNoteDTO(principal: Principal, note: PopulatedNote): NoteDTO {
  const { canEdit, canDelete } = permissionsFor(principal, note);
  return {
    id: String(note._id),
    parentType: note.parentType,
    parentId: String(note.parentId),
    body: note.body,
    text: note.text,
    pinned: note.pinned,
    author: toUserRef(note.authorId),
    editedAt: note.editedAt ? note.editedAt.toISOString() : null,
    createdAt: note.createdAt.toISOString(),
    updatedAt: note.updatedAt.toISOString(),
    canEdit,
    canDelete,
  };
}

/** Sanitises and returns { body, text }, rejecting notes that end up empty. */
function cleanBody(html: string): { body: string; text: string } {
  const body = sanitizeRichText(html);
  const text = richTextToPlain(body);
  if (!text) throw ApiError.validation({ body: ['Write something first'] });
  return { body, text: text.slice(0, 10_000) };
}

/** Loads a note whose parent the caller can see; 404 otherwise (no existence oracle). */
async function loadVisibleNote(principal: Principal, id: string) {
  const note = await Note.findById(id);
  if (!note) throw ApiError.notFound('Note');
  const parent = await findVisibleRelated(principal, { type: note.parentType, id: String(note.parentId) });
  if (!parent) throw ApiError.notFound('Note');
  return { note, parent };
}

async function loadDTO(principal: Principal, id: string): Promise<NoteDTO> {
  const note = await Note.findById(id).populate(AUTHOR).lean<PopulatedNote>();
  if (!note) throw ApiError.notFound('Note');
  return toNoteDTO(principal, note);
}

// ── Queries ────────────────────────────────────────────────────────────────

export async function listNotes(principal: Principal, query: NoteListQuery): Promise<Paginated<NoteDTO>> {
  await requireVisibleRelated(principal, { type: query.parentType, id: query.parentId });
  const filter = { parentType: query.parentType, parentId: query.parentId };
  const [totalResults, notes] = await Promise.all([
    Note.countDocuments(filter),
    Note.find(filter)
      .sort({ pinned: -1, createdAt: -1, _id: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .populate(AUTHOR)
      .lean<PopulatedNote[]>(),
  ]);
  return {
    results: notes.map((n) => toNoteDTO(principal, n)),
    page: query.page,
    limit: query.limit,
    totalPages: Math.max(1, Math.ceil(totalResults / query.limit)),
    totalResults,
  };
}

// ── Mutations ──────────────────────────────────────────────────────────────

export async function createNote(principal: Principal, input: NoteCreate): Promise<NoteDTO> {
  const parent = await requireVisibleRelated(principal, { type: input.parentType, id: input.parentId });
  if (!canEditRelatedType(principal, input.parentType)) throw ApiError.forbidden();

  const { body, text } = cleanBody(input.body);
  const note = await Note.create({
    parentType: parent.type,
    parentId: parent.id,
    body,
    text,
    pinned: input.pinned ?? false,
    authorId: principal.userId,
  });

  await Promise.all([
    recordActivity({
      type: 'note.added',
      entityType: parent.type,
      entityId: parent.id,
      entityLabel: parent.label,
      actorId: principal.userId,
      detail: text,
    }),
    touchRelated(parent),
  ]);
  return loadDTO(principal, note.id);
}

export async function updateNote(principal: Principal, id: string, input: NoteUpdate): Promise<NoteDTO> {
  const { note } = await loadVisibleNote(principal, id);
  const access = permissionsFor(principal, note);
  if (!access.canWrite) throw ApiError.forbidden();

  if (input.body !== undefined) {
    if (!access.canEdit) throw ApiError.forbidden('Only the author can edit this note');
    const { body, text } = cleanBody(input.body);
    if (body !== note.body) note.set({ body, text, editedAt: new Date() });
  }
  if (input.pinned !== undefined) note.pinned = input.pinned;
  if (note.isModified()) await note.save();
  return loadDTO(principal, id);
}

export async function deleteNote(principal: Principal, id: string): Promise<void> {
  const { note } = await loadVisibleNote(principal, id);
  if (!permissionsFor(principal, note).canDelete) {
    throw ApiError.forbidden('Only the author or a workspace manager can delete this note');
  }
  await Note.deleteOne({ _id: note._id });
}
