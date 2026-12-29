import { describe, expect, it } from 'vitest';
import { ApiError } from '@/lib/api';
import { formatBytes, isRetryable, splitFileName, uploadErrorMessage, validateUpload } from './utils';

const MB = 1024 * 1024;
/** formatBytes joins number and unit with a no-break space: s('25 MB') is the formatted size. */
const s = (size: string) => size.replace(' ', '\u00A0');

describe('formatBytes', () => {
  it('uses binary units with one decimal below 10', () => {
    expect(formatBytes(0)).toBe(s('0 B'));
    expect(formatBytes(512)).toBe(s('512 B'));
    expect(formatBytes(1536)).toBe(s('1.5 KB'));
    expect(formatBytes(1.25 * MB)).toBe(s('1.3 MB'));
    expect(formatBytes(25 * MB)).toBe(s('25 MB'));
    expect(formatBytes(1024 * MB)).toBe(s('1 GB'));
    expect(formatBytes(100 * 1024 * MB)).toBe(s('100 GB'));
  });

  it('carries values that round up to 1024 into the next unit', () => {
    expect(formatBytes(1023.7 * 1024)).toBe(s('1 MB'));
    expect(formatBytes(1023)).toBe(s('1023 B'));
  });

  it('treats negative and non-finite input as zero', () => {
    expect(formatBytes(-5)).toBe(s('0 B'));
    expect(formatBytes(Number.NaN)).toBe(s('0 B'));
  });

  it('never breaks a line between number and unit', () => {
    expect(formatBytes(25 * MB)).not.toContain(' ');
  });
});

describe('splitFileName', () => {
  it('splits off the last extension', () => {
    expect(splitFileName('Proposal v2.pdf')).toEqual({ base: 'Proposal v2', ext: 'pdf' });
    expect(splitFileName('archive.tar.gz').ext).toBe('gz');
  });

  it('keeps names without an extension whole', () => {
    expect(splitFileName('README')).toEqual({ base: 'README', ext: '' });
  });
});

describe('validateUpload', () => {
  const limits = { maxFileBytes: 25 * MB, remainingBytes: 100 * MB };

  it('accepts a supported file within the limits', () => {
    expect(validateUpload({ name: 'deck.pptx', size: 2 * MB }, limits)).toBeNull();
    expect(validateUpload({ name: 'PHOTO.JPG', size: 10 }, limits)).toBeNull();
  });

  it('rejects files without an extension or with an unsupported one', () => {
    expect(validateUpload({ name: 'Makefile', size: 10 }, limits)).toMatch(/need an extension/);
    expect(validateUpload({ name: 'setup.exe', size: 10 }, limits)).toBe(".exe files can't be uploaded");
    expect(validateUpload({ name: 'page.html', size: 10 }, limits)).toBe(".html files can't be uploaded");
  });

  it('rejects empty files', () => {
    expect(validateUpload({ name: 'notes.txt', size: 0 }, limits)).toBe('This file is empty');
  });

  it('rejects files over the per-file limit', () => {
    expect(validateUpload({ name: 'video.zip', size: 26 * MB }, limits)).toBe(
      `Larger than the ${s('25 MB')} limit`,
    );
  });

  it('rejects files that do not fit in the remaining quota', () => {
    expect(
      validateUpload({ name: 'a.pdf', size: 3 * MB }, { maxFileBytes: 25 * MB, remainingBytes: 2 * MB }),
    ).toBe(`Not enough storage left (${s('2 MB')} free)`);
    expect(
      validateUpload({ name: 'a.pdf', size: 3 * MB }, { maxFileBytes: 25 * MB, remainingBytes: -10 }),
    ).toBe(`Not enough storage left (${s('0 B')} free)`);
  });

  it('skips the quota check on unlimited plans', () => {
    expect(
      validateUpload({ name: 'a.pdf', size: 3 * MB }, { maxFileBytes: 25 * MB, remainingBytes: null }),
    ).toBeNull();
  });
});

describe('uploadErrorMessage', () => {
  const err = (status: number, code: ConstructorParameters<typeof ApiError>[0]['code'], extra = {}) =>
    new ApiError({ status, code, message: 'server says no', ...extra });

  it('explains each upload failure in plain words', () => {
    expect(uploadErrorMessage(err(413, 'PAYLOAD_TOO_LARGE'), 25 * MB)).toBe(
      `Larger than the ${s('25 MB')} limit`,
    );
    expect(uploadErrorMessage(err(415, 'UNSUPPORTED_FILE_TYPE'), 25 * MB)).toBe('server says no');
    expect(uploadErrorMessage(err(403, 'FORBIDDEN'), 25 * MB)).toBe("You can't add files to this record");
    expect(uploadErrorMessage(err(404, 'NOT_FOUND'), 25 * MB)).toBe('This record no longer exists');
    expect(uploadErrorMessage(err(429, 'RATE_LIMITED'), 25 * MB)).toMatch(/Too many uploads/);
    expect(uploadErrorMessage(err(0, 'SERVICE_UNAVAILABLE'), 25 * MB)).toMatch(/Check your connection/);
  });

  it('calls out a full workspace on a storage 402', () => {
    const storage = err(402, 'SUBSCRIPTION_LIMIT_REACHED', { details: { resource: 'maxStorageMb' } });
    expect(uploadErrorMessage(storage, 25 * MB)).toMatch(/out of storage/);
    const other = err(402, 'SUBSCRIPTION_LIMIT_REACHED', { details: { resource: 'maxLeads' } });
    expect(uploadErrorMessage(other, 25 * MB)).toBe('server says no');
  });

  it('handles aborts and plain errors', () => {
    expect(uploadErrorMessage(new DOMException('x', 'AbortError'), 25 * MB)).toBe('Cancelled');
    expect(uploadErrorMessage(new Error('boom'), 25 * MB)).toBe('boom');
  });
});

describe('isRetryable', () => {
  it('only offers retry when another attempt could succeed', () => {
    expect(isRetryable(new ApiError({ status: 0, code: 'SERVICE_UNAVAILABLE', message: '' }))).toBe(true);
    expect(isRetryable(new ApiError({ status: 500, code: 'INTERNAL', message: '' }))).toBe(true);
    expect(isRetryable(new ApiError({ status: 429, code: 'RATE_LIMITED', message: '' }))).toBe(true);
    expect(isRetryable(new ApiError({ status: 415, code: 'UNSUPPORTED_FILE_TYPE', message: '' }))).toBe(
      false,
    );
    expect(isRetryable(new ApiError({ status: 413, code: 'PAYLOAD_TOO_LARGE', message: '' }))).toBe(false);
    expect(isRetryable(new ApiError({ status: 403, code: 'FORBIDDEN', message: '' }))).toBe(false);
  });
});
