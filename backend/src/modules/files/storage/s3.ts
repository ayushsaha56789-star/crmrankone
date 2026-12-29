import { createReadStream } from 'node:fs';
import type * as S3Sdk from '@aws-sdk/client-s3';
import type * as S3Presigner from '@aws-sdk/s3-request-presigner';
import { contentDisposition } from '../../../lib/contentDisposition.js';
import type { SignedUrlInput, StorageDriver } from './types.js';

export interface S3Options {
  bucket: string;
  region: string;
  endpoint?: string | undefined;
  forcePathStyle: boolean;
  accessKeyId?: string | undefined;
  secretAccessKey?: string | undefined;
  keyPrefix: string;
}

type Sdk = typeof S3Sdk;
type Presigner = typeof S3Presigner;

/**
 * Amazon S3 or any S3-compatible store (MinIO, Cloudflare R2). The bucket stays
 * private; downloads are presigned GETs that force our content type and
 * disposition, so the bucket never decides how a file is rendered.
 * The SDK is loaded on first use, so local-storage installs never pay for it.
 */
export class S3Storage implements StorageDriver {
  readonly name = 's3' as const;
  private loaded: Promise<{ sdk: Sdk; presigner: Presigner; client: S3Sdk.S3Client }> | null = null;

  constructor(private readonly options: S3Options) {}

  private load() {
    this.loaded ??= (async () => {
      const [sdk, presigner] = await Promise.all([
        import('@aws-sdk/client-s3'),
        import('@aws-sdk/s3-request-presigner'),
      ]);
      const { region, endpoint, forcePathStyle, accessKeyId, secretAccessKey } = this.options;
      const client = new sdk.S3Client({
        region,
        // S3-compatible stores (MinIO, R2, …) don't all accept the SDK's default
        // flexible checksums / aws-chunked uploads, so only send them when an API requires it.
        ...(endpoint
          ? {
              endpoint,
              requestChecksumCalculation: 'WHEN_REQUIRED',
              responseChecksumValidation: 'WHEN_REQUIRED',
            }
          : {}),
        forcePathStyle,
        ...(accessKeyId && secretAccessKey ? { credentials: { accessKeyId, secretAccessKey } } : {}),
      });
      return { sdk, presigner, client };
    })();
    return this.loaded;
  }

  private objectKey(key: string): string {
    const prefix = this.options.keyPrefix.replace(/^\/+|\/+$/g, '');
    return prefix ? `${prefix}/${key}` : key;
  }

  async put(key: string, sourcePath: string, meta: { contentType: string; size: number }): Promise<void> {
    const { sdk, client } = await this.load();
    await client.send(
      new sdk.PutObjectCommand({
        Bucket: this.options.bucket,
        Key: this.objectKey(key),
        Body: createReadStream(sourcePath),
        ContentLength: meta.size,
        ContentType: meta.contentType,
        // Never served straight from the bucket; presigned responses override these anyway.
        ContentDisposition: 'attachment',
        CacheControl: 'private, no-store',
      }),
    );
  }

  async delete(keys: string[]): Promise<void> {
    if (!keys.length) return;
    const { sdk, client } = await this.load();
    for (let i = 0; i < keys.length; i += 1000) {
      const chunk = keys.slice(i, i + 1000);
      const result = await client.send(
        new sdk.DeleteObjectsCommand({
          Bucket: this.options.bucket,
          Delete: { Objects: chunk.map((k) => ({ Key: this.objectKey(k) })), Quiet: true },
        }),
      );
      const failed = (result.Errors ?? []).filter((e) => e.Code !== 'NoSuchKey');
      if (failed.length)
        throw new Error(`S3 delete failed for ${failed.length} object(s): ${failed[0]?.Code}`);
    }
  }

  async signedUrl(input: SignedUrlInput): Promise<string> {
    const { sdk, presigner, client } = await this.load();
    return presigner.getSignedUrl(
      client,
      new sdk.GetObjectCommand({
        Bucket: this.options.bucket,
        Key: this.objectKey(input.key),
        ResponseContentType: input.contentType,
        ResponseContentDisposition: contentDisposition(input.disposition, input.filename),
        ResponseCacheControl: input.disposition === 'inline' ? 'private, max-age=600' : 'private, no-store',
      }),
      { expiresIn: input.expiresInSeconds },
    );
  }
}
