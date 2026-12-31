/**
 * Reads the cell values of an .xlsx workbook (Office Open XML, transitional or
 * strict), as the text a person sees in Excel: dates as ISO dates, numbers
 * without float noise, TRUE/FALSE, the last calculated value of a formula.
 * Formulas are never evaluated and macros never run: only stored values are read.
 */
import { listZip, readZipEntry, ZipError, type ZipEntry } from './zip';
import { xmlEvents } from './xml';

export const XLSX_LIMITS = {
  /** Largest single part once unzipped (a sheet's XML, the shared strings). */
  partBytes: 48 * 1024 * 1024,
  /** Everything read from one workbook, unzipped. */
  totalBytes: 96 * 1024 * 1024,
};

export type XlsxErrorCode =
  'not-xlsx' | 'xlsb' | 'ods' | 'corrupt' | 'too-large' | 'encrypted' | 'unsupported-browser';

export class XlsxError extends Error {
  constructor(readonly code: XlsxErrorCode) {
    super(`xlsx: ${code}`);
    this.name = 'XlsxError';
  }
}

export interface SheetRow {
  /** 1-based row number in the sheet. */
  index: number;
  /** Non-empty cells by 1-based column number. */
  cells: Map<number, string>;
}

export interface XlsxSheet {
  name: string;
  hidden: boolean;
  /** Rows that have at least one non-empty cell, in order. */
  rows: SheetRow[];
  /** Cells holding an error value (#N/A, #REF!…), read as empty. */
  errorCells: number;
  /** Reading stopped after more than `maxRows` rows with data. */
  truncated: boolean;
}

export interface XlsxWorkbook {
  sheets: XlsxSheet[];
  /** Index (in `sheets`) of the tab that was open when the file was saved. */
  active: number;
}

export type DateKind = 'date' | 'datetime' | 'time';
/** How a number format shows a value, when that changes its text. */
export type NumberDisplay = DateKind | 'percent';

/* ---------- values ---------- */

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

/** Built-in number formats that show percentages, dates or times (ids 27–36 and 50–58 are East Asian locales). */
const BUILT_IN_FORMATS: Record<number, NumberDisplay> = {
  9: 'percent',
  10: 'percent',
  14: 'date',
  15: 'date',
  16: 'date',
  17: 'date',
  18: 'time',
  19: 'time',
  20: 'time',
  21: 'time',
  22: 'datetime',
  45: 'time',
  47: 'time',
  27: 'date',
  28: 'date',
  29: 'date',
  30: 'date',
  31: 'date',
  32: 'time',
  33: 'time',
  34: 'time',
  35: 'time',
  36: 'date',
  50: 'date',
  51: 'date',
  52: 'date',
  53: 'date',
  54: 'date',
  55: 'time',
  56: 'time',
  57: 'date',
  58: 'date',
};

/** Whether a number format code shows a date, a date and time, a time, a percentage, or a plain number (null). */
export function classifyNumberFormat(code: string): NumberDisplay | null {
  let s = (code.split(';')[0] ?? '')
    .replace(/"[^"]*"/g, '') // literal text
    .replace(/\\./g, '') // escaped characters
    .replace(/[_*]./g, ''); // padding and fill
  if (/\[(h+|m+|s+)\]/i.test(s)) return null; // elapsed time ([h]:mm) is a duration, not a clock time
  s = s.replace(/\[[^\]]*\]/g, '').toLowerCase(); // colours, locales, conditions
  const meridiem = /am\/pm|a\/p/.test(s);
  s = s.replace(/am\/pm|a\/p/g, '');
  const hasTime = meridiem || /[hs]/.test(s);
  // "m" means minutes next to hours/seconds, months otherwise.
  const hasDate = /[dy]/.test(s) || (!hasTime && s.includes('m'));
  if (hasDate && hasTime) return 'datetime';
  if (hasDate) return 'date';
  if (hasTime) return 'time';
  return s.includes('%') ? 'percent' : null;
}

/** An Excel date serial as ISO text ("2026-03-12", "2026-03-12 14:30", "14:30"), or null if out of range. */
export function formatSerial(serial: number, kind: DateKind, date1904 = false): string | null {
  if (!Number.isFinite(serial) || serial < 0 || serial >= 2958466) return null; // past 9999-12-31
  let days = Math.floor(serial);
  let seconds = Math.round((serial - days) * 86400);
  if (seconds >= 86400) {
    days += 1;
    seconds -= 86400;
  }
  const time =
    `${pad(Math.floor(seconds / 3600))}:${pad(Math.floor(seconds / 60) % 60)}` +
    (seconds % 60 ? `:${pad(seconds % 60)}` : '');
  if (kind === 'time') return time;
  // The 1900 system counts a 29 Feb 1900 that never was (Lotus compatibility).
  if (!date1904 && days < 60) days += 1;
  const base = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  const d = new Date(base + days * 86_400_000);
  const date = `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  return kind === 'datetime' ? `${date} ${time}` : date;
}

/** A number as plain text, without float noise (0.1 + 0.2 → "0.3") or exponents for ordinary values. */
export function formatNumber(n: number): string {
  if (Object.is(n, -0)) return '0';
  if (Number.isInteger(n)) return Math.abs(n) < 1e21 ? n.toFixed(0) : String(n);
  const text = String(Number(n.toPrecision(15)));
  if (text.includes('e') && Math.abs(n) < 1) return n.toFixed(15).replace(/\.?0+$/, '');
  return text;
}

/** ISO text from a `t="d"` cell: the date, plus the time when it isn't midnight. */
function isoCellText(raw: string): string {
  const m = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(raw.trim());
  if (!m) return raw.trim();
  const [, date, hh = '00', mm = '00', ss = '00'] = m;
  if (hh === '00' && mm === '00' && ss === '00') return date!;
  return `${date} ${hh}:${mm}${ss !== '00' ? `:${ss}` : ''}`;
}

/** OOXML escapes characters XML can't hold as `_xHHHH_` (and a literal "_x" as `_x005F_x`). */
const unescapeOoxml = (s: string) =>
  s.includes('_x')
    ? s.replace(/_x([0-9a-fA-F]{4})_/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    : s;

/** 1-based column number of a cell reference ("AB12" → 28), or null. */
export function columnOf(ref: string): number | null {
  let col = 0;
  let i = 0;
  for (; i < ref.length; i++) {
    const c = ref.charCodeAt(i) | 0x20;
    if (c < 97 || c > 122) break;
    col = col * 26 + (c - 96);
  }
  return i === 0 || col > 16384 ? null : col;
}

/** Column letters for a 1-based column number (28 → "AB"). */
export function columnName(col: number): string {
  let name = '';
  for (let n = col; n > 0; n = Math.floor((n - 1) / 26))
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}

const toInt = (value: string | undefined, fallback: number) => {
  const n = value === undefined ? NaN : parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

/* ---------- package parts ---------- */

function decodeText(data: Uint8Array): string {
  if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder('utf-16le').decode(data);
  if (data[0] === 0xfe && data[1] === 0xff) return new TextDecoder('utf-16be').decode(data);
  return new TextDecoder().decode(data);
}

/** Reads parts by name with a running budget, so the whole workbook stays under the limits. */
class Parts {
  private used = 0;
  constructor(
    private readonly bytes: Uint8Array,
    private readonly entries: Map<string, ZipEntry>,
  ) {}

  has(path: string) {
    return this.entries.has(path.toLowerCase());
  }

  async text(path: string): Promise<string | null> {
    const entry = this.entries.get(path.toLowerCase());
    if (!entry) return null;
    const room = XLSX_LIMITS.totalBytes - this.used;
    if (room <= 0) throw new XlsxError('too-large');
    const data = await readZipEntry(this.bytes, entry, Math.min(XLSX_LIMITS.partBytes, room));
    this.used += data.length;
    return decodeText(data);
  }
}

interface Relationship {
  type: string;
  target: string;
}

function resolvePart(baseDir: string, target: string): string {
  const parts = (target.startsWith('/') ? target.slice(1) : baseDir + target).split('/');
  const out: string[] = [];
  for (const part of parts) {
    if (part === '..') out.pop();
    else if (part && part !== '.') out.push(part);
  }
  return out.join('/');
}

function parseRelationships(xml: string | null, baseDir: string): Map<string, Relationship> {
  const rels = new Map<string, Relationship>();
  if (!xml) return rels;
  for (const ev of xmlEvents(xml)) {
    if (ev.type !== 'open' || ev.name !== 'Relationship') continue;
    const { Id: id, Type: type = '', Target: target, TargetMode: mode } = ev.attrs;
    if (!id || !target || mode === 'External') continue;
    rels.set(id, { type, target: resolvePart(baseDir, target) });
  }
  return rels;
}

/** Relationship types end the same way in transitional and strict OOXML. */
const isType = (rel: Relationship | undefined, kind: string) => !!rel && rel.type.endsWith(`/${kind}`);

const relsPathFor = (part: string) => {
  const slash = part.lastIndexOf('/');
  return `${part.slice(0, slash + 1)}_rels/${part.slice(slash + 1)}.rels`;
};

interface WorkbookInfo {
  isWorkbook: boolean;
  date1904: boolean;
  active: number;
  sheets: { name: string; hidden: boolean; rid: string | undefined }[];
}

function parseWorkbook(xml: string): WorkbookInfo {
  const info: WorkbookInfo = { isWorkbook: false, date1904: false, active: 0, sheets: [] };
  let first = true;
  let sawView = false;
  for (const ev of xmlEvents(xml)) {
    if (ev.type !== 'open') continue;
    if (first) {
      info.isWorkbook = ev.name === 'workbook';
      first = false;
      if (!info.isWorkbook) break;
    }
    if (ev.name === 'workbookPr') {
      const v = ev.attrs.date1904;
      info.date1904 = v === '1' || v === 'true';
    } else if (ev.name === 'workbookView' && !sawView) {
      sawView = true;
      info.active = toInt(ev.attrs.activeTab, 0);
    } else if (ev.name === 'sheet') {
      const state = ev.attrs.state;
      info.sheets.push({
        name: ev.attrs.name || `Sheet${info.sheets.length + 1}`,
        hidden: state === 'hidden' || state === 'veryHidden',
        rid: ev.attrs.id,
      });
    }
  }
  return info;
}

function parseSharedStrings(xml: string): string[] {
  const strings: string[] = [];
  let current: string | null = null;
  let inText = false;
  let phonetic = 0;
  for (const ev of xmlEvents(xml)) {
    if (ev.type === 'open') {
      if (ev.name === 'si') {
        if (ev.selfClosing) strings.push('');
        else current = '';
      } else if (ev.name === 'rPh' && !ev.selfClosing) {
        phonetic++;
      } else if (ev.name === 't') {
        inText = !ev.selfClosing && current !== null && phonetic === 0;
      }
    } else if (ev.type === 'text') {
      if (inText) current += ev.text;
    } else if (ev.name === 't') {
      inText = false;
    } else if (ev.name === 'rPh') {
      phonetic = Math.max(0, phonetic - 1);
    } else if (ev.name === 'si') {
      strings.push(unescapeOoxml(current ?? ''));
      current = null;
    }
  }
  return strings;
}

/** For each cell style (the `s` attribute), whether it shows a date, time or percentage. */
function parseStyles(xml: string): (NumberDisplay | null)[] {
  const formats = new Map<number, string>();
  const xfs: number[] = [];
  let inCellXfs = false;
  for (const ev of xmlEvents(xml)) {
    if (ev.type === 'open') {
      if (ev.name === 'numFmt') formats.set(toInt(ev.attrs.numFmtId, -1), ev.attrs.formatCode ?? '');
      else if (ev.name === 'cellXfs') inCellXfs = !ev.selfClosing;
      else if (ev.name === 'xf' && inCellXfs) xfs.push(toInt(ev.attrs.numFmtId, 0));
    } else if (ev.type === 'close' && ev.name === 'cellXfs') {
      inCellXfs = false;
    }
  }
  return xfs.map((id) => {
    const custom = formats.get(id);
    return custom !== undefined ? classifyNumberFormat(custom) : (BUILT_IN_FORMATS[id] ?? null);
  });
}

interface CellState {
  type: string;
  style: number;
  value: string;
  inline: string;
}

function parseSheet(
  xml: string,
  shared: readonly string[],
  styles: readonly (NumberDisplay | null)[],
  date1904: boolean,
  maxRows: number,
): Pick<XlsxSheet, 'rows' | 'errorCells' | 'truncated'> {
  const rows: SheetRow[] = [];
  let rowIndex = 0;
  let col = 0;
  let cells: Map<number, string> | null = null;
  let cell: CellState | null = null;
  let inValue = false;
  let inInline = false;
  let inText = false;
  let phonetic = 0;
  let errorCells = 0;
  let truncated = false;

  const text = (c: CellState): string | null => {
    switch (c.type) {
      case 's':
        return shared[parseInt(c.value, 10)] ?? '';
      case 'inlineStr':
        return unescapeOoxml(c.inline || c.value);
      case 'str':
        return unescapeOoxml(c.value);
      case 'b': {
        const v = c.value.trim().toLowerCase();
        return v === '' ? '' : v === '1' || v === 'true' ? 'TRUE' : 'FALSE';
      }
      case 'e':
        return null;
      case 'd':
        return isoCellText(c.value);
      default: {
        const raw = c.value.trim();
        if (!raw) return '';
        const n = Number(raw);
        if (!Number.isFinite(n)) return raw;
        const kind = styles[c.style];
        // Shown as Excel shows it: "35%" (the import reads that as 35), dates as ISO text.
        if (kind === 'percent') return `${formatNumber(n * 100)}%`;
        return (kind && formatSerial(n, kind, date1904)) ?? formatNumber(n);
      }
    }
  };

  scan: for (const ev of xmlEvents(xml)) {
    if (ev.type === 'open') {
      switch (ev.name) {
        case 'row':
          rowIndex = toInt(ev.attrs.r, rowIndex + 1);
          col = 0;
          cells = ev.selfClosing ? null : new Map();
          break;
        case 'c':
          col = (ev.attrs.r && columnOf(ev.attrs.r)) || col + 1;
          cell = ev.selfClosing
            ? null
            : { type: ev.attrs.t ?? 'n', style: toInt(ev.attrs.s, 0), value: '', inline: '' };
          break;
        case 'v':
          inValue = !ev.selfClosing && cell !== null;
          break;
        case 'is':
          inInline = !ev.selfClosing && cell !== null;
          break;
        case 'rPh':
          if (!ev.selfClosing) phonetic++;
          break;
        case 't':
          inText = inInline && !ev.selfClosing && phonetic === 0;
          break;
      }
    } else if (ev.type === 'text') {
      if (inValue) cell!.value += ev.text;
      else if (inText) cell!.inline += ev.text;
    } else {
      switch (ev.name) {
        case 'v':
          inValue = false;
          break;
        case 't':
          inText = false;
          break;
        case 'is':
          inInline = false;
          break;
        case 'rPh':
          phonetic = Math.max(0, phonetic - 1);
          break;
        case 'c':
          if (cell && cells) {
            const value = text(cell);
            if (value === null) errorCells++;
            else if (value.trim() !== '') cells.set(col, value);
          }
          cell = null;
          break;
        case 'row':
          if (cells?.size) {
            rows.push({ index: rowIndex, cells });
            if (rows.length > maxRows) {
              truncated = true;
              break scan;
            }
          }
          cells = null;
          break;
      }
    }
  }
  return { rows, errorCells, truncated };
}

function toXlsxError(err: unknown): XlsxError {
  if (err instanceof XlsxError) return err;
  if (err instanceof ZipError) {
    if (err.code === 'too-large') return new XlsxError('too-large');
    if (err.code === 'encrypted') return new XlsxError('encrypted');
    if (err.code === 'unsupported' && typeof DecompressionStream === 'undefined') {
      return new XlsxError('unsupported-browser');
    }
  }
  return new XlsxError('corrupt');
}

/**
 * Reads every worksheet of an .xlsx file. Throws XlsxError. `maxRows` stops a
 * sheet early (it is then marked `truncated`), so huge sheets don't cost time.
 */
export async function readXlsx(bytes: Uint8Array, { maxRows = Infinity } = {}): Promise<XlsxWorkbook> {
  try {
    const parts = new Parts(bytes, listZip(bytes));
    if (!parts.has('_rels/.rels')) {
      const mimetype = parts.has('mimetype') ? await parts.text('mimetype') : null;
      throw new XlsxError(mimetype?.includes('opendocument') ? 'ods' : 'not-xlsx');
    }
    const root = parseRelationships(await parts.text('_rels/.rels'), '');
    const bookPath =
      [...root.values()].find((rel) => isType(rel, 'officeDocument'))?.target ?? 'xl/workbook.xml';
    if (bookPath.toLowerCase().endsWith('.bin')) throw new XlsxError('xlsb');
    const bookXml = await parts.text(bookPath);
    if (bookXml === null) throw new XlsxError('not-xlsx');
    const book = parseWorkbook(bookXml);
    if (!book.isWorkbook) throw new XlsxError('not-xlsx');

    const baseDir = bookPath.slice(0, bookPath.lastIndexOf('/') + 1);
    const rels = parseRelationships(await parts.text(relsPathFor(bookPath)), baseDir);
    const related = (kind: string) => [...rels.values()].find((rel) => isType(rel, kind));
    const sharedPart = related('sharedStrings');
    const stylesPart = related('styles');
    const shared = sharedPart ? parseSharedStrings((await parts.text(sharedPart.target)) ?? '') : [];
    const styles = stylesPart ? parseStyles((await parts.text(stylesPart.target)) ?? '') : [];

    const sheets: XlsxSheet[] = [];
    let active = 0;
    for (const [i, info] of book.sheets.entries()) {
      const rel = info.rid ? rels.get(info.rid) : undefined;
      if (!isType(rel, 'worksheet')) continue; // chart sheets, dialog sheets, macro sheets
      const xml = await parts.text(rel!.target);
      if (xml === null) continue;
      if (i === book.active) active = sheets.length;
      sheets.push({
        name: info.name,
        hidden: info.hidden,
        ...parseSheet(xml, shared, styles, book.date1904, maxRows),
      });
    }
    return { sheets, active };
  } catch (err) {
    throw toXlsxError(err);
  }
}
