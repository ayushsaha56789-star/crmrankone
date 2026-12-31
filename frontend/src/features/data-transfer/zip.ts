/**
 * Just enough ZIP to read and write .xlsx files, with no dependencies.
 *
 * Reading inflates with the platform's DecompressionStream, feeding it small
 * slices and stopping at a size limit, so a "zip bomb" (a tiny file that
 * inflates to gigabytes) is refused instead of exhausting memory. Sizes in the
 * archive are never trusted for that. Writing stores files uncompressed, which
 * is all the import templates need.
 */

export type ZipErrorCode = 'corrupt' | 'too-large' | 'unsupported' | 'encrypted';

export class ZipError extends Error {
  constructor(readonly code: ZipErrorCode) {
    super(`zip: ${code}`);
    this.name = 'ZipError';
  }
}

export interface ZipEntry {
  /** The name as stored, with `\` turned into `/`. */
  name: string;
  method: number;
  compressedSize: number;
  /** Declared size; informational only (it can lie). */
  size: number;
  offset: number;
  encrypted: boolean;
}

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_END = 0x06054b50;
const SIG_END64 = 0x06064b50;
const SIG_END64_LOCATOR = 0x07064b50;
const MAX_ENTRIES = 10_000;
/** Input slice fed to the inflater at a time: bounds how much one step can produce. */
const INFLATE_SLICE = 16 * 1024;

const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** True when the bytes start like a ZIP archive (an .xlsx, .docx, .ods…). */
export function looksLikeZip(head: Uint8Array): boolean {
  return head.length >= 4 && head[0] === 0x50 && head[1] === 0x4b && (head[2] === 3 || head[2] === 5);
}

/**
 * The archive's entries, keyed by lower-case name (OPC part names are
 * case-insensitive, and some writers disagree with their own references).
 */
export function listZip(bytes: Uint8Array): Map<string, ZipEntry> {
  const dv = view(bytes);
  const corrupt = () => new ZipError('corrupt');
  if (bytes.length < 22) throw corrupt();

  // The end-of-central-directory record sits in the last 22 + 65,535 bytes (it may carry a comment).
  let end = -1;
  for (let i = bytes.length - 22, min = Math.max(0, bytes.length - 22 - 0xffff); i >= min; i--) {
    if (dv.getUint32(i, true) === SIG_END) {
      end = i;
      break;
    }
  }
  if (end < 0) throw corrupt();
  let count = dv.getUint16(end + 10, true);
  let dirSize = dv.getUint32(end + 12, true);
  let dirOffset = dv.getUint32(end + 16, true);
  if (count === 0xffff || dirSize === 0xffffffff || dirOffset === 0xffffffff) {
    const locator = end - 20;
    if (locator < 0 || dv.getUint32(locator, true) !== SIG_END64_LOCATOR) throw corrupt();
    const record = Number(dv.getBigUint64(locator + 8, true));
    if (record + 56 > bytes.length || dv.getUint32(record, true) !== SIG_END64) throw corrupt();
    count = Number(dv.getBigUint64(record + 32, true));
    dirSize = Number(dv.getBigUint64(record + 40, true));
    dirOffset = Number(dv.getBigUint64(record + 48, true));
  }
  if (count > MAX_ENTRIES || dirOffset + dirSize > bytes.length) throw corrupt();

  const decoder = new TextDecoder();
  const entries = new Map<string, ZipEntry>();
  let p = dirOffset;
  for (let n = 0; n < count; n++) {
    if (p + 46 > bytes.length || dv.getUint32(p, true) !== SIG_CENTRAL) throw corrupt();
    const flags = dv.getUint16(p + 8, true);
    const method = dv.getUint16(p + 10, true);
    let compressedSize = dv.getUint32(p + 20, true);
    let size = dv.getUint32(p + 24, true);
    const nameLength = dv.getUint16(p + 28, true);
    const extraLength = dv.getUint16(p + 30, true);
    const commentLength = dv.getUint16(p + 32, true);
    let offset = dv.getUint32(p + 42, true);
    const nameEnd = p + 46 + nameLength;
    const next = nameEnd + extraLength + commentLength;
    if (next > bytes.length) throw corrupt();

    // ZIP64: the fields set to 0xffffffff are in the 0x0001 extra field, in this order.
    if (size === 0xffffffff || compressedSize === 0xffffffff || offset === 0xffffffff) {
      for (let e = nameEnd; e + 4 <= nameEnd + extraLength;) {
        const id = dv.getUint16(e, true);
        const length = dv.getUint16(e + 2, true);
        if (id === 1) {
          let q = e + 4;
          const read = () => {
            if (q + 8 > e + 4 + length) throw corrupt();
            const value = Number(dv.getBigUint64(q, true));
            q += 8;
            return value;
          };
          if (size === 0xffffffff) size = read();
          if (compressedSize === 0xffffffff) compressedSize = read();
          if (offset === 0xffffffff) offset = read();
          break;
        }
        e += 4 + length;
      }
    }

    const name = decoder
      .decode(bytes.subarray(p + 46, nameEnd))
      .replace(/\\/g, '/')
      .replace(/^\//, '');
    entries.set(name.toLowerCase(), {
      name,
      method,
      compressedSize,
      size,
      offset,
      encrypted: (flags & 1) === 1,
    });
    p = next;
  }
  return entries;
}

/** One entry's contents. Throws ZipError('too-large') past `limit` bytes. */
export async function readZipEntry(bytes: Uint8Array, entry: ZipEntry, limit: number): Promise<Uint8Array> {
  const dv = view(bytes);
  const p = entry.offset;
  if (p + 30 > bytes.length || dv.getUint32(p, true) !== SIG_LOCAL) throw new ZipError('corrupt');
  const start = p + 30 + dv.getUint16(p + 26, true) + dv.getUint16(p + 28, true);
  const data = bytes.subarray(start, start + entry.compressedSize);
  if (data.length !== entry.compressedSize) throw new ZipError('corrupt');
  if (entry.encrypted) throw new ZipError('encrypted');
  if (entry.method === 0) {
    if (data.length > limit) throw new ZipError('too-large');
    return data;
  }
  if (entry.method !== 8) throw new ZipError('unsupported');
  return inflateRaw(data, limit);
}

async function inflateRaw(data: Uint8Array, limit: number): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') throw new ZipError('unsupported');
  let position = 0;
  const input = new ReadableStream<BufferSource>({
    pull(controller) {
      if (position >= data.length) {
        controller.close();
        return;
      }
      controller.enqueue(data.slice(position, position + INFLATE_SLICE));
      position += INFLATE_SLICE;
    },
  });
  const reader = input.pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > limit) throw new ZipError('too-large');
      chunks.push(value);
    }
  } catch (err) {
    void reader.cancel().catch(() => undefined);
    throw err instanceof ZipError ? err : new ZipError('corrupt');
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

/* ---------- writing (stored, no compression) ---------- */

let crcTable: Uint32Array | null = null;

export function crc32(bytes: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** A ZIP archive holding `files` uncompressed, in order. */
export function zipStore(files: readonly { name: string; data: Uint8Array }[]): Uint8Array {
  const encoder = new TextEncoder();
  const DOS_DATE = (0 << 9) | (1 << 5) | 1; // 1980-01-01, the earliest ZIP date
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const file of files) {
    const name = encoder.encode(file.name);
    const crc = crc32(file.data);
    const local = new Uint8Array(30 + name.length);
    const l = view(local);
    l.setUint32(0, SIG_LOCAL, true);
    l.setUint16(4, 20, true); // version needed
    l.setUint16(6, 0x0800, true); // UTF-8 names
    l.setUint16(8, 0, true); // stored
    l.setUint16(10, 0, true); // time
    l.setUint16(12, DOS_DATE, true);
    l.setUint32(14, crc, true);
    l.setUint32(18, file.data.length, true);
    l.setUint32(22, file.data.length, true);
    l.setUint16(26, name.length, true);
    local.set(name, 30);

    const entry = new Uint8Array(46 + name.length);
    const c = view(entry);
    c.setUint32(0, SIG_CENTRAL, true);
    c.setUint16(4, 20, true); // made by
    c.setUint16(6, 20, true);
    c.setUint16(8, 0x0800, true);
    c.setUint16(14, DOS_DATE, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, file.data.length, true);
    c.setUint32(24, file.data.length, true);
    c.setUint16(28, name.length, true);
    c.setUint32(42, offset, true);
    entry.set(name, 46);

    parts.push(local, file.data);
    central.push(entry);
    offset += local.length + file.data.length;
  }
  const dirSize = central.reduce((sum, e) => sum + e.length, 0);
  const end = new Uint8Array(22);
  const e = view(end);
  e.setUint32(0, SIG_END, true);
  e.setUint16(8, files.length, true);
  e.setUint16(10, files.length, true);
  e.setUint32(12, dirSize, true);
  e.setUint32(16, offset, true);

  const out = new Uint8Array(offset + dirSize + end.length);
  let at = 0;
  for (const part of [...parts, ...central, end]) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
