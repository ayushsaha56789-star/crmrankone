import { createHash, randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, unlink } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import busboy from 'busboy';
import type { Request } from 'express';
import { ApiError } from '../../lib/errors.js';

export interface ReceivedUpload {
  /** Finished temp file. Call cleanup() when done with it. */
  tempPath: string;
  /** The name the browser sent (unsanitised). */
  filename: string;
  size: number;
  sha256: string;
  cleanup(): Promise<void>;
}

const TEMP_DIR = path.join(os.tmpdir(), 'rankone-uploads');
/** Room for multipart boundaries and part headers on top of the file itself. */
const MULTIPART_OVERHEAD = 64 * 1024;

const formatMb = (bytes: number) => `${Math.round(bytes / (1024 * 1024))} MB`;

export const tooLarge = (maxBytes: number) =>
  new ApiError(413, 'PAYLOAD_TOO_LARGE', `Files can be at most ${formatMb(maxBytes)}`, {
    details: { maxBytes },
    // Stop reading the rest of an oversized body.
    headers: { Connection: 'close' },
  });

const removeQuietly = (file: string) => unlink(file).catch(() => undefined);

/**
 * Streams a single-file multipart body to a private temp file, hashing and
 * counting bytes on the way. Never buffers the file in memory. Rejects (and
 * deletes the temp file) on anything unexpected: extra fields or files, a
 * missing file, a body over `maxBytes`, or a client that disconnects.
 */
export async function receiveUpload(req: Request, maxBytes: number): Promise<ReceivedUpload> {
  if (!req.is('multipart/form-data')) {
    throw ApiError.badRequest('Send the file as multipart/form-data');
  }
  const declared = Number(req.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes + MULTIPART_OVERHEAD) throw tooLarge(maxBytes);
  await mkdir(TEMP_DIR, { recursive: true, mode: 0o700 });

  return new Promise<ReceivedUpload>((resolve, reject) => {
    let parser: busboy.Busboy;
    try {
      parser = busboy({
        headers: req.headers,
        defParamCharset: 'utf8',
        // busboy emits filesLimit/fieldsLimit when a part goes OVER these, so they catch extras.
        limits: { files: 1, fields: 0, fileSize: maxBytes, headerPairs: 20 },
      });
    } catch {
      reject(ApiError.badRequest('Malformed upload'));
      return;
    }

    let settled = false;
    let tempPath: string | null = null;
    let written: Promise<{ size: number; sha256: string; truncated: boolean; filename: string }> | null =
      null;

    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      req.unpipe(parser);
      req.resume();
      const file = tempPath;
      if (file) {
        // Wait for the write stream to close before deleting.
        void (written ?? Promise.resolve()).catch(() => undefined).finally(() => removeQuietly(file));
      }
      reject(error);
    };

    parser.on('file', (field, stream, info) => {
      if (field !== 'file') {
        stream.resume();
        fail(ApiError.badRequest('Send the file in a form field named "file"'));
        return;
      }
      const file = path.join(TEMP_DIR, randomUUID());
      tempPath = file;
      const hash = createHash('sha256');
      let size = 0;
      let truncated = false;
      stream.on('limit', () => {
        truncated = true;
      });
      const meter = new Transform({
        transform(chunk: Buffer, _encoding, callback) {
          size += chunk.length;
          hash.update(chunk);
          callback(null, chunk);
        },
      });
      written = pipeline(stream, meter, createWriteStream(file, { flags: 'wx', mode: 0o600 })).then(() => ({
        size,
        sha256: hash.digest('hex'),
        truncated,
        filename: info.filename ?? '',
      }));
      written.catch(fail);
    });

    parser.on('fieldsLimit', () => fail(ApiError.badRequest('Send only the file, with no other fields')));
    parser.on('filesLimit', () => fail(ApiError.badRequest('Upload one file at a time')));
    parser.on('error', () => fail(ApiError.badRequest('Malformed upload')));
    parser.on('close', () => {
      if (settled) return;
      if (!written || !tempPath) {
        fail(ApiError.badRequest('Choose a file to upload'));
        return;
      }
      const file = tempPath;
      written.then(
        (result) => {
          if (settled) return;
          if (result.truncated) {
            fail(tooLarge(maxBytes));
            return;
          }
          settled = true;
          resolve({
            tempPath: file,
            filename: result.filename,
            size: result.size,
            sha256: result.sha256,
            cleanup: () => removeQuietly(file),
          });
        },
        (error: unknown) => fail(error),
      );
    });

    req.on('aborted', () => fail(ApiError.badRequest('The upload was interrupted')));
    req.pipe(parser);
  });
}
