import path from 'node:path';
import { env } from '../../../config/env.js';
import { LocalStorage } from './local.js';
import { S3Storage } from './s3.js';
import type { StorageDriver } from './types.js';

let driver: StorageDriver | null = null;

/** The configured storage driver (FILE_STORAGE). */
export function storage(): StorageDriver {
  driver ??=
    env.FILE_STORAGE === 's3'
      ? new S3Storage({
          bucket: env.S3_BUCKET!,
          region: env.S3_REGION,
          endpoint: env.S3_ENDPOINT,
          forcePathStyle: env.S3_FORCE_PATH_STYLE,
          accessKeyId: env.S3_ACCESS_KEY_ID,
          secretAccessKey: env.S3_SECRET_ACCESS_KEY,
          keyPrefix: env.S3_KEY_PREFIX,
        })
      : new LocalStorage(env.FILE_STORAGE_DIR ?? path.resolve('.data', 'uploads'));
  return driver;
}

/** Test hook. */
export function setStorage(next: StorageDriver | null): void {
  driver = next;
}

export type { Disposition, StorageDriver } from './types.js';
