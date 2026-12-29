import type { FileDTO } from '@rankone/shared';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api';
import { UPLOAD_CONCURRENCY, UploadQueue } from './upload-queue';

const MB = 1024 * 1024;
const limits = { maxFileBytes: 25 * MB, remainingBytes: null };

const file = (name: string, size = 1000) => new File([new Uint8Array(size)], name);

interface Call {
  name: string;
  signal?: AbortSignal;
  onProgress?: (fraction: number) => void;
  resolve: () => void;
  reject: (error: unknown) => void;
}

/** An upload function whose calls the test settles by hand. */
function controlledUpload() {
  const calls: Call[] = [];
  const upload = vi.fn(
    (
      _type: string,
      _id: string,
      f: File,
      opts: { signal?: AbortSignal; onProgress?: (fraction: number) => void } = {},
    ) =>
      new Promise<FileDTO>((resolve, reject) => {
        opts.signal?.addEventListener('abort', () => reject(new DOMException('cancelled', 'AbortError')));
        calls.push({
          name: f.name,
          signal: opts.signal,
          onProgress: opts.onProgress,
          resolve: () => resolve({ id: f.name } as FileDTO),
          reject,
        });
      }),
  );
  return { upload, calls };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('UploadQueue', () => {
  it(`runs at most ${UPLOAD_CONCURRENCY} uploads at once and starts the next when one finishes`, async () => {
    const { upload, calls } = controlledUpload();
    const onUploaded = vi.fn();
    const queue = new UploadQueue('contact', 'c1', upload, onUploaded);

    queue.add(
      ['a.pdf', 'b.pdf', 'c.pdf', 'd.pdf', 'e.pdf'].map((n) => file(n)),
      limits,
    );
    expect(calls.map((c) => c.name)).toEqual(['a.pdf', 'b.pdf', 'c.pdf']);
    expect(queue.getSnapshot().map((i) => i.status)).toEqual([
      'uploading',
      'uploading',
      'uploading',
      'queued',
      'queued',
    ]);

    calls[0]!.onProgress?.(0.5);
    expect(queue.getSnapshot()[0]!.progress).toBe(0.5);

    calls[0]!.resolve();
    await flush();
    expect(queue.getSnapshot()[0]!.status).toBe('done');
    expect(onUploaded).toHaveBeenCalledTimes(1);
    expect(calls.map((c) => c.name)).toEqual(['a.pdf', 'b.pdf', 'c.pdf', 'd.pdf']);
  });

  it('rejects invalid files up front without sending them', () => {
    const { upload } = controlledUpload();
    const queue = new UploadQueue('lead', 'l1', upload, vi.fn());

    queue.add([file('virus.exe'), file('empty.txt', 0), file('big.zip', 26 * MB), file('ok.png')], limits);

    expect(upload).toHaveBeenCalledTimes(1);
    const items = queue.getSnapshot();
    expect(items.map((i) => i.status)).toEqual(['error', 'error', 'error', 'uploading']);
    expect(items[0]!.error).toBe(".exe files can't be uploaded");
    expect(items.every((i) => !i.retryable)).toBe(true);
  });

  it('counts queued bytes against the remaining quota', () => {
    const { upload } = controlledUpload();
    const queue = new UploadQueue('company', 'co1', upload, vi.fn());

    queue.add([file('one.pdf', 2 * MB), file('two.pdf', 2 * MB)], {
      maxFileBytes: 25 * MB,
      remainingBytes: 3 * MB,
    });
    expect(queue.getSnapshot().map((i) => i.status)).toEqual(['uploading', 'error']);
    expect(queue.getSnapshot()[1]!.error).toMatch(/Not enough storage left/);

    // A later batch still sees the first file as pending.
    queue.add([file('three.pdf', 2 * MB)], { maxFileBytes: 25 * MB, remainingBytes: 3 * MB });
    expect(queue.getSnapshot()[2]!.status).toBe('error');
  });

  it('cancels an upload in flight and removes it', async () => {
    const { upload, calls } = controlledUpload();
    const queue = new UploadQueue('contact', 'c1', upload, vi.fn());
    queue.add([file('a.pdf')], limits);
    const id = queue.getSnapshot()[0]!.id;

    queue.cancel(id);
    expect(calls[0]!.signal?.aborted).toBe(true);
    await flush();
    expect(queue.getSnapshot()).toEqual([]);
  });

  it('shows a friendly error and retries only retryable failures', async () => {
    const { upload, calls } = controlledUpload();
    const queue = new UploadQueue('contact', 'c1', upload, vi.fn());
    queue.add([file('a.pdf'), file('b.png')], limits);

    calls[0]!.reject(new ApiError({ status: 0, code: 'SERVICE_UNAVAILABLE', message: 'offline' }));
    calls[1]!.reject(
      new ApiError({
        status: 415,
        code: 'UNSUPPORTED_FILE_TYPE',
        message: "This file's contents don't match its .png extension",
      }),
    );
    await flush();

    const [a, b] = queue.getSnapshot();
    expect(a).toMatchObject({ status: 'error', retryable: true });
    expect(a!.error).toMatch(/Check your connection/);
    expect(b).toMatchObject({
      status: 'error',
      retryable: false,
      error: "This file's contents don't match its .png extension",
    });

    queue.retry(b!.id);
    expect(upload).toHaveBeenCalledTimes(2);
    queue.retry(a!.id);
    expect(upload).toHaveBeenCalledTimes(3);
    expect(queue.getSnapshot()[0]!.status).toBe('uploading');

    queue.clearErrors();
    expect(queue.getSnapshot().map((i) => i.name)).toEqual(['a.pdf']);
  });

  it('notifies subscribers on every change', () => {
    const { upload } = controlledUpload();
    const queue = new UploadQueue('contact', 'c1', upload, vi.fn());
    const listener = vi.fn();
    const unsubscribe = queue.subscribe(listener);
    queue.add([file('a.pdf')], limits);
    expect(listener).toHaveBeenCalled();
    const count = listener.mock.calls.length;
    unsubscribe();
    queue.clearErrors();
    expect(listener).toHaveBeenCalledTimes(count);
  });
});
