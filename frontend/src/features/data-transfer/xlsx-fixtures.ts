/**
 * Test helpers: build .xlsx archives in memory (deflated, like Excel writes
 * them). Imported by tests only.
 */
import { crc32 } from './zip';

async function deflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export interface FixtureEntry {
  name: string;
  data: string | Uint8Array;
  /** 0 = stored, 8 = deflate (default). */
  method?: 0 | 8;
  /** Declared uncompressed size, to simulate an archive that lies about it. */
  declaredSize?: number;
  encrypted?: boolean;
}

/** A ZIP archive (deflated entries by default). */
export async function makeZip(entries: readonly FixtureEntry[]): Promise<Uint8Array> {
  const encoder = new TextEncoder();
  const locals: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const entry of entries) {
    const raw = typeof entry.data === 'string' ? encoder.encode(entry.data) : entry.data;
    const method = entry.method ?? 8;
    const body = method === 8 ? await deflateRaw(raw) : raw;
    const name = encoder.encode(entry.name);
    const flags = entry.encrypted ? 1 : 0;
    const size = entry.declaredSize ?? raw.length;
    const crc = crc32(raw);

    const local = new Uint8Array(30 + name.length);
    const l = new DataView(local.buffer);
    l.setUint32(0, 0x04034b50, true);
    l.setUint16(4, 20, true);
    l.setUint16(6, flags, true);
    l.setUint16(8, method, true);
    l.setUint32(14, crc, true);
    l.setUint32(18, body.length, true);
    l.setUint32(22, size, true);
    l.setUint16(26, name.length, true);
    local.set(name, 30);

    const dir = new Uint8Array(46 + name.length);
    const c = new DataView(dir.buffer);
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint16(8, flags, true);
    c.setUint16(10, method, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, body.length, true);
    c.setUint32(24, size, true);
    c.setUint16(28, name.length, true);
    c.setUint32(42, offset, true);
    dir.set(name, 46);

    locals.push(local, body);
    central.push(dir);
    offset += local.length + body.length;
  }
  const dirSize = central.reduce((sum, d) => sum + d.length, 0);
  const end = new Uint8Array(22);
  const e = new DataView(end.buffer);
  e.setUint32(0, 0x06054b50, true);
  e.setUint16(8, entries.length, true);
  e.setUint16(10, entries.length, true);
  e.setUint32(12, dirSize, true);
  e.setUint32(16, offset, true);
  const out = new Uint8Array(offset + dirSize + 22);
  let at = 0;
  for (const part of [...locals, ...central, end]) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

export interface FixtureSheet {
  name: string;
  /** The <sheetData> content (rows), or a whole worksheet document when it starts with "<?xml" or "<x:". */
  rows: string;
  state?: 'hidden' | 'veryHidden';
  /** A chart sheet instead of a worksheet. */
  chart?: boolean;
}

export interface FixtureBook {
  sheets: FixtureSheet[];
  shared?: string[];
  /** Raw <si> items, for rich text cases (overrides `shared`). */
  sharedXml?: string;
  /** numFmtId per cellXfs entry (index = style id). */
  styles?: number[];
  /** Custom number formats by id. */
  formats?: Record<number, string>;
  date1904?: boolean;
  activeTab?: number;
}

const escape = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A complete .xlsx workbook. */
export function makeXlsx(book: FixtureBook): Promise<Uint8Array> {
  const entries: FixtureEntry[] = [
    {
      name: '[Content_Types].xml',
      data: '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
    },
    {
      name: '_rels/.rels',
      data: `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    },
  ];
  const rels: string[] = [];
  const sheetTags = book.sheets.map((sheet, i) => {
    const id = `rId${i + 1}`;
    const kind = sheet.chart ? 'chartsheet' : 'worksheet';
    const path = sheet.chart ? `chartsheets/sheet${i + 1}.xml` : `worksheets/sheet${i + 1}.xml`;
    rels.push(`<Relationship Id="${id}" Type="${R}/${kind}" Target="${path}"/>`);
    const document =
      sheet.rows.startsWith('<?xml') || sheet.rows.startsWith('<x:')
        ? sheet.rows
        : `<?xml version="1.0"?><worksheet xmlns="${NS}"><sheetData>${sheet.rows}</sheetData></worksheet>`;
    entries.push({ name: `xl/${path}`, data: sheet.chart ? `<chartsheet xmlns="${NS}"/>` : document });
    return `<sheet name="${escape(sheet.name)}" sheetId="${i + 1}"${sheet.state ? ` state="${sheet.state}"` : ''} r:id="${id}"/>`;
  });
  if (book.shared || book.sharedXml) {
    rels.push(`<Relationship Id="rIdS" Type="${R}/sharedStrings" Target="sharedStrings.xml"/>`);
    const items =
      book.sharedXml ??
      (book.shared ?? []).map((s) => `<si><t xml:space="preserve">${escape(s)}</t></si>`).join('');
    entries.push({
      name: 'xl/sharedStrings.xml',
      data: `<?xml version="1.0"?><sst xmlns="${NS}">${items}</sst>`,
    });
  }
  if (book.styles) {
    rels.push(`<Relationship Id="rIdT" Type="${R}/styles" Target="/xl/styles.xml"/>`);
    const formats = Object.entries(book.formats ?? {})
      .map(([id, code]) => `<numFmt numFmtId="${id}" formatCode="${escape(code)}"/>`)
      .join('');
    const xfs = book.styles.map((id) => `<xf numFmtId="${id}" fontId="0"/>`).join('');
    entries.push({
      name: 'xl/styles.xml',
      // cellStyleXfs comes first and must not be mistaken for cellXfs.
      data: `<?xml version="1.0"?><styleSheet xmlns="${NS}"><numFmts>${formats}</numFmts><cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs>${xfs}</cellXfs></styleSheet>`,
    });
  }
  entries.push({
    name: 'xl/_rels/workbook.xml.rels',
    data: `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join('')}</Relationships>`,
  });
  entries.push({
    name: 'xl/workbook.xml',
    data:
      `<?xml version="1.0"?><workbook xmlns="${NS}" xmlns:r="${R}">` +
      (book.date1904 ? '<workbookPr date1904="1"/>' : '<workbookPr/>') +
      `<bookViews><workbookView activeTab="${book.activeTab ?? 0}"/></bookViews>` +
      `<sheets>${sheetTags.join('')}</sheets></workbook>`,
  });
  return makeZip(entries);
}

/** Cells for a row: strings become inline strings, numbers stay numbers. */
export function row(index: number, values: readonly (string | number | null)[]): string {
  const cells = values
    .map((value, i) => {
      if (value === null) return '';
      const ref = `${String.fromCharCode(65 + i)}${index}`;
      return typeof value === 'number'
        ? `<c r="${ref}"><v>${value}</v></c>`
        : `<c r="${ref}" t="inlineStr"><is><t>${escape(value)}</t></is></c>`;
    })
    .join('');
  return `<row r="${index}">${cells}</row>`;
}

/** Excel's serial number for a date (1900 system). */
export const serial = (iso: string) => (Date.parse(`${iso}T00:00:00Z`) - Date.UTC(1899, 11, 30)) / 86_400_000;
