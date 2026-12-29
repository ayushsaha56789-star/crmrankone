import { createServer, type IncomingMessage, type Server } from 'node:http';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { S3Storage } from '../src/modules/files/storage/s3.js';

interface Seen {
  method: string;
  url: string;
  headers: IncomingMessage['headers'];
  body: Buffer;
}

/**
 * A stand-in S3 endpoint that records what the driver sends. It doesn't check
 * signatures (the SDK owns those); it checks that our requests are shaped the
 * way S3-compatible stores expect: plain bodies, right paths and headers.
 */
describe('S3 storage driver (against a fake S3-compatible endpoint)', () => {
  let server: Server;
  let endpoint: string;
  let dir: string;
  const seen: Seen[] = [];
  let deleteResponse = '<DeleteResult></DeleteResult>';

  beforeAll(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'rankone-s3-'));
    server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        seen.push({ method: req.method!, url: req.url!, headers: req.headers, body: Buffer.concat(chunks) });
        if (req.method === 'POST' && req.url?.includes('delete')) {
          res.writeHead(200, { 'content-type': 'application/xml' }).end(deleteResponse);
        } else if (req.method === 'PUT') {
          res.writeHead(200, { etag: '"abc"' }).end();
        } else {
          res.writeHead(200, { 'content-type': 'image/png' }).end('bytes');
        }
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  });

  const driver = () =>
    new S3Storage({
      bucket: 'crm-files',
      region: 'eu-west-1',
      endpoint,
      forcePathStyle: true,
      accessKeyId: 'AKIDEXAMPLE',
      secretAccessKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY',
      keyPrefix: '/rankone/',
    });

  it('uploads the exact bytes under the prefixed key, without aws-chunked framing', async () => {
    const source = path.join(dir, 'upload.bin');
    const bytes = Buffer.from('%PDF-1.4 demo bytes \u0000\u0001\u0002');
    await writeFile(source, bytes);
    seen.length = 0;
    await driver().put('org1/2026/12/uuid-1', source, { contentType: 'application/pdf', size: bytes.length });

    expect(seen).toHaveLength(1);
    const put = seen[0]!;
    expect(put.method).toBe('PUT');
    expect(put.url.split('?')[0]).toBe('/crm-files/rankone/org1/2026/12/uuid-1');
    expect(put.headers['content-type']).toBe('application/pdf');
    expect(put.headers['content-length']).toBe(String(bytes.length));
    expect(put.headers['content-disposition']).toBe('attachment');
    expect(put.headers['cache-control']).toBe('private, no-store');
    expect(put.headers['content-encoding'] ?? '').not.toContain('aws-chunked');
    expect(put.headers.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\//);
    expect(Buffer.compare(put.body, bytes)).toBe(0);
  });

  it('deletes in one batch request and tolerates missing objects', async () => {
    seen.length = 0;
    await driver().delete(['a/1', 'a/2']);
    expect(seen).toHaveLength(1);
    expect(seen[0]!.method).toBe('POST');
    expect(seen[0]!.url).toMatch(/^\/crm-files\/?\?delete/);
    const xml = seen[0]!.body.toString();
    expect(xml).toContain('<Key>rankone/a/1</Key>');
    expect(xml).toContain('<Key>rankone/a/2</Key>');
    expect(xml).toContain('<Quiet>true</Quiet>');

    deleteResponse =
      '<DeleteResult><Error><Key>rankone/a/1</Key><Code>NoSuchKey</Code></Error></DeleteResult>';
    await expect(driver().delete(['a/1'])).resolves.toBeUndefined();
    deleteResponse =
      '<DeleteResult><Error><Key>rankone/a/1</Key><Code>AccessDenied</Code></Error></DeleteResult>';
    await expect(driver().delete(['a/1'])).rejects.toThrow(/AccessDenied/);
    deleteResponse = '<DeleteResult></DeleteResult>';

    seen.length = 0;
    await driver().delete([]);
    expect(seen).toHaveLength(0);
  });

  it('presigns a GET that forces our content type, disposition and expiry', async () => {
    const url = new URL(
      await driver().signedUrl({
        key: 'org1/2026/12/uuid-1',
        fileId: 'f1',
        orgId: 'org1',
        filename: 'Q4 “plan”.pdf',
        contentType: 'application/pdf',
        disposition: 'inline',
        expiresInSeconds: 300,
      }),
    );
    expect(url.origin).toBe(endpoint);
    expect(url.pathname).toBe('/crm-files/rankone/org1/2026/12/uuid-1');
    const q = url.searchParams;
    expect(q.get('X-Amz-Expires')).toBe('300');
    expect(q.get('response-content-type')).toBe('application/pdf');
    expect(q.get('response-content-disposition')).toMatch(
      /^inline; filename="Q4 _plan_.pdf"; filename\*=UTF-8''/,
    );
    expect(q.get('response-cache-control')).toBe('private, max-age=600');
    // Only the host is signed, so a plain browser GET (no extra headers) is valid.
    expect(q.get('X-Amz-SignedHeaders')).toBe('host');
    expect(q.has('x-amz-checksum-mode')).toBe(false);

    seen.length = 0;
    const res = await fetch(url);
    expect(res.status).toBe(200);
    expect(seen[0]!.method).toBe('GET');
  });
});
