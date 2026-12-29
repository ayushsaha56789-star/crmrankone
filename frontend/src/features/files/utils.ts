import { fileExtension, fileTypeFor } from '@rankone/shared';
import { isApiError } from '@/lib/api';

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'] as const;

/** Joins number and unit with a no-break space so "25 MB" never wraps between them. */
const NBSP = '\u00A0';

/** 1536 -> "1.5 KB", 26_214_400 -> "25 MB". Binary units, one decimal below 10. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return `0${NBSP}B`;
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit++;
  }
  let rounded = unit === 0 ? Math.round(value) : value < 10 ? Math.round(value * 10) / 10 : Math.round(value);
  // 1023.7 KB rounds up to 1024 KB: carry into the next unit.
  if (rounded >= 1024 && unit < UNITS.length - 1) {
    rounded = 1;
    unit++;
  }
  return `${rounded}${NBSP}${UNITS[unit]}`;
}

/** "Proposal v2.pdf" -> { base: "Proposal v2", ext: "pdf" }. */
export function splitFileName(name: string): { base: string; ext: string } {
  const ext = fileExtension(name);
  return { base: ext ? name.slice(0, name.length - ext.length - 1) : name, ext };
}

export interface UploadLimits {
  maxFileBytes: number;
  /** Space left in the workspace, or null when the plan is unlimited. */
  remainingBytes: number | null;
}

/**
 * Checks a file before it is sent. The API repeats every check (and also
 * inspects the bytes), this just fails fast with a friendly message.
 */
export function validateUpload(file: { name: string; size: number }, limits: UploadLimits): string | null {
  const ext = fileExtension(file.name);
  if (!ext) return 'Files need an extension (like .pdf) to be uploaded';
  if (!fileTypeFor(file.name)) return `.${ext} files can't be uploaded`;
  if (file.size === 0) return 'This file is empty';
  if (file.size > limits.maxFileBytes) return `Larger than the ${formatBytes(limits.maxFileBytes)} limit`;
  if (limits.remainingBytes !== null && file.size > limits.remainingBytes) {
    return `Not enough storage left (${formatBytes(Math.max(0, limits.remainingBytes))} free)`;
  }
  return null;
}

export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

/** A message for a failed upload, in the words a person would use. */
export function uploadErrorMessage(error: unknown, maxFileBytes: number): string {
  if (isAbortError(error)) return 'Cancelled';
  if (!isApiError(error)) return error instanceof Error ? error.message : 'Upload failed';
  if (error.isNetwork) return 'Upload failed. Check your connection and try again.';
  switch (error.status) {
    case 413:
      return `Larger than the ${formatBytes(maxFileBytes)} limit`;
    case 415:
      return error.message || "This file type isn't supported";
    case 402:
      return error.details?.resource === 'maxStorageMb'
        ? 'Your workspace is out of storage. Free up space or upgrade the plan.'
        : error.message;
    case 403:
      return "You can't add files to this record";
    case 404:
      return 'This record no longer exists';
    case 429:
      return 'Too many uploads. Wait a few minutes and try again.';
    default:
      return error.message || 'Upload failed';
  }
}

/** Whether trying the same upload again might work (not for a bad type or size). */
export function isRetryable(error: unknown): boolean {
  if (isAbortError(error)) return true;
  if (!isApiError(error)) return true;
  return ![400, 403, 404, 413, 415].includes(error.status);
}
