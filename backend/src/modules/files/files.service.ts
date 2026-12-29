import { randomUUID } from 'node:crypto';
import type { Request } from 'express';
import type { Types } from 'mongoose';
import type { z } from 'zod';
import {
  FILE_NAME_MAX_LENGTH,
  FILE_TYPES,
  PLAN_CATALOG,
  type FileDTO,
  type fileListQuerySchema,
  type FileUrlResponse,
  type Paginated,
  type RelatedType,
  type StorageUsage,
} from '@rankone/shared';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { ApiError } from '../../lib/errors.js';
import { planLimits } from '../../lib/plan.js';
import {
  canEditRelatedType,
  findVisibleRelated,
  requireVisibleRelated,
  touchRelated,
  type RelatedInput,
} from '../access/related.js';
import { recordActivity } from '../activity/activity.service.js';
import type { Principal } from '../auth/principal.js';
import { toUserRef } from '../users/user.mapper.js';
import { StoredFile, type StoredFileDoc } from './file.model.js';
import { verifyFileType } from './sniff.js';
import { storage, type Disposition } from './storage/index.js';
import { receiveUpload } from './upload.js';

type FileListQuery = z.output<typeof fileListQuerySchema>;
type PopulatedFile = Omit<StoredFileDoc, 'uploadedBy'> & { uploadedBy: unknown };

const UPLOADER = { path: 'uploadedBy', select: 'firstName lastName email' };
const THUMBNAIL_TTL_SECONDS = 15 * 60;
const DOWNLOAD_TTL_SECONDS = 5 * 60;
const MB = 1024 * 1024;

/**
 * Files inherit access from the lead, company or contact they're on (like notes):
 *  - list / download: can view the parent (permission + data scope)
 *  - upload:          can also edit the parent
 *  - rename / delete: the uploader, or someone with org-wide scope who can edit the parent
 */

function uploaderIdOf(file: { uploadedBy: unknown }): string | null {
  const uploader = file.uploadedBy as { _id?: unknown } | null;
  if (!uploader) return null;
  return String(typeof uploader === 'object' && '_id' in uploader ? uploader._id : uploader);
}

function permissionsFor(principal: Principal, file: { parentType: RelatedType; uploadedBy: unknown }) {
  const canWrite = canEditRelatedType(principal, file.parentType);
  const isUploader = uploaderIdOf(file) === principal.userId;
  const canManage = canWrite && (isUploader || principal.dataScope === 'org');
  return { canWrite, canRename: canManage, canDelete: canManage };
}

const isInline = (ext: string) =>
  Object.hasOwn(FILE_TYPES, ext) && FILE_TYPES[ext as keyof typeof FILE_TYPES].inline;

function signedUrl(
  principal: Principal,
  file: StoredFileDoc | PopulatedFile,
  disposition: Disposition,
  ttl: number,
) {
  return storage().signedUrl({
    key: file.storageKey,
    fileId: String(file._id),
    orgId: principal.orgId,
    filename: file.name,
    contentType: file.mimeType,
    disposition,
    expiresInSeconds: ttl,
  });
}

async function toFileDTO(principal: Principal, file: PopulatedFile): Promise<FileDTO> {
  const { canRename, canDelete } = permissionsFor(principal, file);
  return {
    id: String(file._id),
    name: file.name,
    ext: file.ext,
    mimeType: file.mimeType,
    size: file.size,
    category: file.category,
    previewable: isInline(file.ext),
    parentType: file.parentType,
    parentId: String(file.parentId),
    uploadedBy: toUserRef(file.uploadedBy),
    createdAt: file.createdAt.toISOString(),
    updatedAt: file.updatedAt.toISOString(),
    thumbnailUrl:
      file.category === 'image' ? await signedUrl(principal, file, 'inline', THUMBNAIL_TTL_SECONDS) : null,
    canRename,
    canDelete,
  };
}

// eslint-disable-next-line no-control-regex
const UNSAFE_NAME_CHARS = /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g;

/**
 * A safe display name: no directories, control or bidi-override characters
 * ("invoice\u202Efdp.exe" tricks), trimmed, with the verified extension.
 */
export function cleanFileName(raw: string, ext: string): string {
  const leaf = raw.normalize('NFC').split(/[\\/]/).pop() ?? '';
  const name = leaf.replace(UNSAFE_NAME_CHARS, '').replace(/\s+/g, ' ').trim();
  const dot = name.lastIndexOf('.');
  let base = (dot > 0 ? name.slice(0, dot) : name).replace(/^\.+/, '').trim();
  const maxBase = FILE_NAME_MAX_LENGTH - ext.length - 1;
  if (base.length > maxBase) base = base.slice(0, maxBase).trim();
  return `${base || 'file'}.${ext}`;
}

function storageKeyFor(orgId: string, now = new Date()): string {
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${orgId}/${now.getUTCFullYear()}/${month}/${randomUUID()}`;
}

async function loadVisibleFile(principal: Principal, id: string) {
  const file = await StoredFile.findById(id);
  if (!file) throw ApiError.notFound('File');
  const parent = await findVisibleRelated(principal, { type: file.parentType, id: String(file.parentId) });
  if (!parent) throw ApiError.notFound('File');
  return { file, parent };
}

async function loadDTO(principal: Principal, id: string | Types.ObjectId): Promise<FileDTO> {
  const file = await StoredFile.findById(id).populate(UPLOADER).lean<PopulatedFile>();
  if (!file) throw ApiError.notFound('File');
  return toFileDTO(principal, file);
}

// ── Storage quota ──────────────────────────────────────────────────────────

export async function storageUsage(principal: Principal): Promise<StorageUsage> {
  const [row] = await StoredFile.aggregate<{ bytes: number; count: number }>([
    { $group: { _id: null, bytes: { $sum: '$size' }, count: { $sum: 1 } } },
  ]);
  const limitMb = planLimits(principal.plan).maxStorageMb;
  return {
    usedBytes: row?.bytes ?? 0,
    limitBytes: limitMb === null ? null : limitMb * MB,
    maxFileBytes: env.maxFileBytes,
    fileCount: row?.count ?? 0,
  };
}

function assertQuota(principal: Principal, usage: StorageUsage, adding: number): void {
  if (usage.limitBytes === null || usage.usedBytes + adding <= usage.limitBytes) return;
  const limitMb = usage.limitBytes / MB;
  const size = limitMb >= 1024 ? `${Math.round(limitMb / 1024)} GB` : `${limitMb} MB`;
  throw ApiError.limitReached(
    `Your ${PLAN_CATALOG[principal.plan].name} plan includes ${size} of file storage.`,
    {
      resource: 'maxStorageMb',
      limit: limitMb,
      current: Math.round((usage.usedBytes / MB) * 10) / 10,
      plan: principal.plan,
    },
  );
}

// ── Queries ────────────────────────────────────────────────────────────────

export async function listFiles(principal: Principal, query: FileListQuery): Promise<Paginated<FileDTO>> {
  await requireVisibleRelated(principal, { type: query.parentType, id: query.parentId });
  const filter = { parentType: query.parentType, parentId: query.parentId };
  const [totalResults, files] = await Promise.all([
    StoredFile.countDocuments(filter),
    StoredFile.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .populate(UPLOADER)
      .lean<PopulatedFile[]>(),
  ]);
  return {
    results: await Promise.all(files.map((f) => toFileDTO(principal, f))),
    page: query.page,
    limit: query.limit,
    totalPages: Math.max(1, Math.ceil(totalResults / query.limit)),
    totalResults,
  };
}

/** A short-lived link to the bytes. `inline` only for images and PDFs. */
export async function fileUrl(
  principal: Principal,
  id: string,
  disposition: Disposition,
): Promise<FileUrlResponse> {
  const { file } = await loadVisibleFile(principal, id);
  if (disposition === 'inline' && !isInline(file.ext)) {
    throw ApiError.badRequest('Only images and PDFs can be opened in the browser');
  }
  const url = await signedUrl(principal, file, disposition, DOWNLOAD_TTL_SECONDS);
  return { url, expiresAt: new Date(Date.now() + DOWNLOAD_TTL_SECONDS * 1000).toISOString() };
}

// ── Mutations ──────────────────────────────────────────────────────────────

/**
 * Checks access and quota BEFORE reading the body, streams it to a temp file,
 * verifies the real type, stores it under a random key, then records metadata.
 */
export async function uploadFile(
  principal: Principal,
  parentRef: RelatedInput,
  req: Request,
): Promise<FileDTO> {
  const parent = await requireVisibleRelated(principal, parentRef);
  if (!canEditRelatedType(principal, parent.type)) throw ApiError.forbidden();
  const declared = Number(req.get('content-length')) || 0;
  assertQuota(principal, await storageUsage(principal), Math.max(0, declared - 8 * 1024));

  const upload = await receiveUpload(req, env.maxFileBytes);
  try {
    if (upload.size === 0) throw ApiError.badRequest('This file is empty');
    const type = await verifyFileType(upload.tempPath, upload.filename);
    // Re-check with the real size: other uploads may have landed meanwhile.
    assertQuota(principal, await storageUsage(principal), upload.size);

    const name = cleanFileName(upload.filename, type.ext);
    const key = storageKeyFor(principal.orgId);
    const driver = storage();
    await driver.put(key, upload.tempPath, { contentType: type.mime, size: upload.size });

    let file;
    try {
      file = await StoredFile.create({
        parentType: parent.type,
        parentId: parent.id,
        name,
        ext: type.ext,
        mimeType: type.mime,
        category: type.category,
        size: upload.size,
        sha256: upload.sha256,
        storageKey: key,
        storageDriver: driver.name,
        uploadedBy: principal.userId,
      });
    } catch (err) {
      await driver.delete([key]).catch((e: unknown) => logger.error({ err: e, key }, 'Orphaned upload'));
      throw err;
    }

    await Promise.all([
      recordActivity({
        type: 'file.uploaded',
        entityType: parent.type,
        entityId: parent.id,
        entityLabel: parent.label,
        actorId: principal.userId,
        detail: name,
      }),
      touchRelated(parent),
    ]);
    return loadDTO(principal, file._id);
  } finally {
    await upload.cleanup();
  }
}

export async function renameFile(principal: Principal, id: string, baseName: string): Promise<FileDTO> {
  const { file } = await loadVisibleFile(principal, id);
  if (!permissionsFor(principal, file).canRename) {
    throw ApiError.forbidden('Only the uploader or a workspace manager can rename this file');
  }
  const name = cleanFileName(`${baseName}.${file.ext}`, file.ext);
  if (name !== file.name) {
    file.name = name;
    await file.save();
  }
  return loadDTO(principal, file._id);
}

/** Deletes stored bytes, logging (not throwing) on failure: the metadata is already gone. */
async function deleteObjects(keys: string[]): Promise<void> {
  if (!keys.length) return;
  try {
    await storage().delete(keys);
  } catch (err) {
    logger.error({ err, count: keys.length, keys: keys.slice(0, 20) }, 'Failed to delete stored files');
  }
}

export async function deleteFile(principal: Principal, id: string): Promise<void> {
  const { file, parent } = await loadVisibleFile(principal, id);
  if (!permissionsFor(principal, file).canDelete) {
    throw ApiError.forbidden('Only the uploader or a workspace manager can delete this file');
  }
  await StoredFile.deleteOne({ _id: file._id });
  await deleteObjects([file.storageKey]);
  await recordActivity({
    type: 'file.deleted',
    entityType: parent.type,
    entityId: parent.id,
    entityLabel: parent.label,
    actorId: principal.userId,
    detail: file.name,
  });
}

/** Cascade: removes every file attached to the given records (metadata and bytes). */
export async function deleteFilesFor(type: RelatedType, parentIds: Types.ObjectId[]): Promise<void> {
  if (!parentIds.length) return;
  const filter = { parentType: type, parentId: { $in: parentIds } };
  const files = await StoredFile.find(filter).select('storageKey').lean();
  if (!files.length) return;
  await StoredFile.deleteMany(filter);
  await deleteObjects(files.map((f) => f.storageKey));
}
