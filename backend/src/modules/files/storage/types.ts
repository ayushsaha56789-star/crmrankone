import type { Readable } from 'node:stream';

export type Disposition = 'attachment' | 'inline';

export interface SignedUrlInput {
  key: string;
  fileId: string;
  orgId: string;
  filename: string;
  contentType: string;
  disposition: Disposition;
  expiresInSeconds: number;
}

/**
 * Where file bytes live. Metadata and access checks stay in MongoDB and the
 * files service; a driver only stores, deletes and hands out short-lived URLs.
 */
export interface StorageDriver {
  readonly name: 'local' | 's3';
  /** Stores the file at `sourcePath` (a finished temp file) under `key`. */
  put(key: string, sourcePath: string, meta: { contentType: string; size: number }): Promise<void>;
  /** Deletes objects; missing ones are ignored. */
  delete(keys: string[]): Promise<void>;
  /** A URL that serves the bytes until it expires. */
  signedUrl(input: SignedUrlInput): Promise<string>;
  /** Local driver only: read the bytes for the signed content route. */
  open?(key: string): Promise<{ stream: Readable; size: number }>;
}
