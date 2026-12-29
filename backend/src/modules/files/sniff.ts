import { open } from 'node:fs/promises';
import { fileTypeFromFile } from 'file-type';
import { fileExtension, fileTypeFor, type FileExtension, type FileTypeDef } from '@rankone/shared';
import { ApiError } from '../../lib/errors.js';

const unsupported = (message: string) => new ApiError(415, 'UNSUPPORTED_FILE_TYPE', message);

const NOT_ALLOWED =
  "This type of file can't be uploaded. Use images, PDFs, Office or OpenDocument files, CSV, text or ZIP.";

async function head(file: string, bytes: number): Promise<Buffer> {
  const handle = await open(file, 'r');
  try {
    const buffer = Buffer.alloc(bytes);
    const { bytesRead } = await handle.read(buffer, 0, bytes, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

/**
 * Decides what a file really is. The extension must be on the allow-list AND
 * the bytes must match it: magic-number sniffing for binary formats, and "no
 * known binary signature, no NUL bytes" for text formats. A `.png` that is
 * really HTML, or an `.exe` renamed `.pdf`, is refused.
 */
export async function verifyFileType(
  tempPath: string,
  filename: string,
): Promise<FileTypeDef & { ext: FileExtension }> {
  const type = fileTypeFor(filename);
  if (!type) throw unsupported(NOT_ALLOWED);

  const mismatch = () =>
    unsupported(`This file's contents don't match its .${fileExtension(filename)} extension`);
  const detected = await fileTypeFromFile(tempPath);

  if (type.detect === null) {
    if (detected) throw mismatch();
    const sample = await head(tempPath, 64 * 1024);
    const utf16 =
      sample.length >= 2 &&
      ((sample[0] === 0xff && sample[1] === 0xfe) || (sample[0] === 0xfe && sample[1] === 0xff));
    if (!utf16 && sample.includes(0)) throw mismatch();
  } else if (!detected || !type.detect.includes(detected.ext)) {
    throw mismatch();
  }
  return type;
}
