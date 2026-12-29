import type { RelatedType } from '@rankone/shared';
import { useState, useSyncExternalStore } from 'react';
import { isApiError } from '@/lib/api';
import { queryClient } from '@/lib/query-client';
import { useUpgrade } from '@/lib/upgrade-store';
import { invalidateFileViews, uploadFile } from './api';
import { isAbortError, isRetryable, uploadErrorMessage, validateUpload, type UploadLimits } from './utils';

export type UploadStatus = 'queued' | 'uploading' | 'done' | 'error';

export interface UploadItem {
  id: string;
  file: File;
  name: string;
  size: number;
  status: UploadStatus;
  /** 0..1 while uploading. */
  progress: number;
  error: string | null;
  /** False for problems another attempt won't fix (wrong type, too big). */
  retryable: boolean;
}

/** Uploads at once per record. Browsers allow ~6 connections per host; leave room for the app. */
export const UPLOAD_CONCURRENCY = 3;
/** How long a finished upload stays in the queue (its row animates out). */
const DONE_LINGER_MS = 1400;

type Upload = typeof uploadFile;

let nextId = 0;

/**
 * Upload queue for one record: validates files up front, runs a few uploads at
 * a time with progress, and supports cancel and retry. A plain store (not React
 * state), so it keeps working if the panel unmounts mid-upload.
 */
export class UploadQueue {
  private items: UploadItem[] = [];
  private readonly listeners = new Set<() => void>();
  private readonly controllers = new Map<string, AbortController>();
  private maxFileBytes = Number.POSITIVE_INFINITY;

  constructor(
    private readonly parentType: RelatedType,
    private readonly parentId: string,
    private readonly upload: Upload = uploadFile,
    private readonly onUploaded: () => void = () => invalidateFileViews(queryClient, parentType, parentId),
  ) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = () => this.items;

  /** Bytes queued or uploading, which the quota hasn't counted yet. */
  get pendingBytes(): number {
    return this.items
      .filter((i) => i.status === 'queued' || i.status === 'uploading')
      .reduce((sum, i) => sum + i.size, 0);
  }

  add(files: File[], limits: UploadLimits): void {
    this.maxFileBytes = limits.maxFileBytes;
    let remaining = limits.remainingBytes === null ? null : limits.remainingBytes - this.pendingBytes;
    const added = files.map<UploadItem>((file) => {
      const error = validateUpload(file, { maxFileBytes: limits.maxFileBytes, remainingBytes: remaining });
      if (!error && remaining !== null) remaining -= file.size;
      return {
        id: `upload-${++nextId}`,
        file,
        name: file.name,
        size: file.size,
        status: error ? 'error' : 'queued',
        progress: 0,
        error,
        retryable: false,
      };
    });
    this.set([...this.items, ...added]);
    this.pump();
  }

  cancel(id: string): void {
    const controller = this.controllers.get(id);
    if (controller) controller.abort();
    else this.remove(id);
  }

  retry(id: string): void {
    const item = this.items.find((i) => i.id === id);
    if (!item || item.status !== 'error' || !item.retryable) return;
    this.patch(id, { status: 'queued', progress: 0, error: null });
    this.pump();
  }

  dismiss(id: string): void {
    if (this.controllers.has(id)) return;
    this.remove(id);
  }

  /** Drops failed rows (e.g. a batch of rejected files). */
  clearErrors(): void {
    this.set(this.items.filter((i) => i.status !== 'error'));
  }

  private set(items: UploadItem[]) {
    this.items = items;
    for (const listener of this.listeners) listener();
  }

  private patch(id: string, patch: Partial<UploadItem>) {
    this.set(this.items.map((i) => (i.id === id ? { ...i, ...patch } : i)));
  }

  private remove(id: string) {
    this.set(this.items.filter((i) => i.id !== id));
  }

  private pump() {
    const active = this.items.filter((i) => i.status === 'uploading').length;
    const next = this.items
      .filter((i) => i.status === 'queued')
      .slice(0, Math.max(0, UPLOAD_CONCURRENCY - active));
    for (const item of next) this.start(item);
  }

  private start(item: UploadItem) {
    const controller = new AbortController();
    this.controllers.set(item.id, controller);
    this.patch(item.id, { status: 'uploading', progress: 0, error: null });

    this.upload(this.parentType, this.parentId, item.file, {
      signal: controller.signal,
      onProgress: (progress) => this.patch(item.id, { progress }),
    })
      .then(() => {
        this.patch(item.id, { status: 'done', progress: 1 });
        this.onUploaded();
        setTimeout(() => this.remove(item.id), DONE_LINGER_MS);
      })
      .catch((error: unknown) => {
        if (isAbortError(error)) {
          this.remove(item.id);
          return;
        }
        if (isApiError(error) && error.status === 402) useUpgrade.getState().show(error);
        this.patch(item.id, {
          status: 'error',
          error: uploadErrorMessage(error, this.maxFileBytes),
          retryable: isRetryable(error),
        });
      })
      .finally(() => {
        this.controllers.delete(item.id);
        this.pump();
      });
  }
}

/** The queue for one record. Mount the caller with `key={parentId}` so each record gets its own. */
export function useUploadQueue(parentType: RelatedType, parentId: string) {
  const [queue] = useState(() => new UploadQueue(parentType, parentId));
  const items = useSyncExternalStore(queue.subscribe, queue.getSnapshot, queue.getSnapshot);
  return { queue, items };
}
