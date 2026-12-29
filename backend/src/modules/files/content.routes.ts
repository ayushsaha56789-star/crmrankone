import { pipeline } from 'node:stream/promises';
import { Router } from 'express';
import { FILE_TYPES } from '@rankone/shared';
import { logger } from '../../config/logger.js';
import { contentDisposition } from '../../lib/contentDisposition.js';
import { runInTenant } from '../../lib/context.js';
import { ApiError } from '../../lib/errors.js';
import { StoredFile } from './file.model.js';
import { verifyFileToken } from './fileTokens.js';
import { storage } from './storage/index.js';

/**
 * GET /v1/files/content/:token — serves bytes for the local storage driver.
 * Public, but the token is a short-lived signature over (file, workspace,
 * disposition) issued only after an access check. The response is locked down:
 * our own content type, nosniff, a sandboxing CSP, and `attachment` for
 * anything that isn't an image or a PDF.
 */
export const fileContentRouter = Router();

fileContentRouter.get('/:token', async (req, res) => {
  const claims = await verifyFileToken(req.params.token);
  if (!claims) throw ApiError.notFound('File');
  const driver = storage();
  if (!driver.open) throw ApiError.notFound('File');

  const file = await runInTenant(claims.orgId, () => StoredFile.findById(claims.fileId).lean());
  if (!file || file.storageDriver !== driver.name) throw ApiError.notFound('File');

  let opened;
  try {
    opened = await driver.open(file.storageKey);
  } catch (err) {
    logger.error({ err, fileId: claims.fileId }, 'Stored file is missing');
    throw ApiError.notFound('File');
  }

  const type = Object.hasOwn(FILE_TYPES, file.ext) ? FILE_TYPES[file.ext as keyof typeof FILE_TYPES] : null;
  const inline = claims.disposition === 'inline' && Boolean(type?.inline);
  res.status(200);
  res.setHeader('Content-Type', file.mimeType);
  res.setHeader('Content-Length', String(opened.size));
  res.setHeader('Content-Disposition', contentDisposition(inline ? 'inline' : 'attachment', file.name));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox",
  );
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Cache-Control', inline ? 'private, max-age=600' : 'private, no-store');
  try {
    await pipeline(opened.stream, res);
  } catch (err) {
    // Usually the client went away mid-download.
    logger.debug({ err, fileId: claims.fileId }, 'File download aborted');
  }
});
