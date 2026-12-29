import { constants, createReadStream } from 'node:fs';
import { copyFile, mkdir, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import { signFileToken } from '../fileTokens.js';
import type { SignedUrlInput, StorageDriver } from './types.js';

/** Keys look like `<orgId>/<yyyy>/<mm>/<uuid>`; anything else is refused before touching the disk. */
const KEY_PATTERN = /^[a-f\d]{24}\/\d{4}\/\d{2}\/[a-f\d-]{36}$/;

/**
 * Stores bytes on local disk. For development and single-server installs with a
 * persistent volume. Files are written without an extension and outside any
 * static directory, and are only ever served through the signed content route.
 */
export class LocalStorage implements StorageDriver {
  readonly name = 'local' as const;
  readonly root: string;

  constructor(root: string) {
    this.root = path.resolve(root);
  }

  private pathFor(key: string): string {
    if (!KEY_PATTERN.test(key)) throw new Error(`Invalid storage key: ${key}`);
    const full = path.resolve(this.root, key);
    if (!full.startsWith(this.root + path.sep)) throw new Error('Storage key escapes the root');
    return full;
  }

  async put(key: string, sourcePath: string): Promise<void> {
    const target = this.pathFor(key);
    await mkdir(path.dirname(target), { recursive: true, mode: 0o750 });
    // Copy (not rename): the temp dir may be on another filesystem. EXCL: never overwrite.
    await copyFile(sourcePath, target, constants.COPYFILE_EXCL);
  }

  async delete(keys: string[]): Promise<void> {
    await Promise.all(
      keys.map(async (key) => {
        try {
          await unlink(this.pathFor(key));
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
        }
      }),
    );
  }

  async signedUrl(input: SignedUrlInput): Promise<string> {
    const token = await signFileToken(
      { fileId: input.fileId, orgId: input.orgId, disposition: input.disposition },
      input.expiresInSeconds,
    );
    // Relative: the web app reaches the API on the same origin (/v1 is proxied).
    return `/v1/files/content/${token}`;
  }

  async open(key: string) {
    const full = this.pathFor(key);
    const { size } = await stat(full);
    return { stream: createReadStream(full), size };
  }
}
