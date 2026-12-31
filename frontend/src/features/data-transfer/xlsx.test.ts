import { IMPORT_MAX_ROWS } from '@rankone/shared';
import { describe, expect, it } from 'vitest';
import { readImportFile } from './import-file';
import { templateXlsx, type ImportCustomField } from './import-utils';
import { readWorkbookBytes } from './spreadsheet';
import { makeXlsx, makeZip, row, serial } from './xlsx-fixtures';
import { classifyNumberFormat, columnName, columnOf, formatNumber, formatSerial, readXlsx } from './xlsx';
import { decodeXml, xmlEvents } from './xml';
import { listZip, readZipEntry, ZipError, zipStore } from './zip';

const bytes = (text: string) => new TextEncoder().encode(text);
const text = (data: Uint8Array) => new TextDecoder().decode(data);
const file = (data: Uint8Array, name: string) => new File([data as BlobPart], name);

describe('zip', () => {
  it('reads stored and deflated entries, case-insensitively', async () => {
    const stored = zipStore([{ name: 'A/Hello.txt', data: bytes('hello') }]);
    const entry = listZip(stored).get('a/hello.txt')!;
    expect(entry.name).toBe('A/Hello.txt');
    expect(text(await readZipEntry(stored, entry, 100))).toBe('hello');

    const deflated = await makeZip([{ name: 'big.txt', data: 'abc'.repeat(10_000) }]);
    const big = listZip(deflated).get('big.txt')!;
    expect(big.compressedSize).toBeLessThan(1000);
    expect(text(await readZipEntry(deflated, big, 1_000_000))).toBe('abc'.repeat(10_000));
  });

  it('stops a zip bomb at the limit, whatever size the archive claims', async () => {
    const zeros = new Uint8Array(8 * 1024 * 1024);
    const bomb = await makeZip([{ name: 'bomb.xml', data: zeros, declaredSize: 10 }]);
    expect(bomb.length).toBeLessThan(64 * 1024);
    const entry = listZip(bomb).get('bomb.xml')!;
    await expect(readZipEntry(bomb, entry, 1024 * 1024)).rejects.toMatchObject({ code: 'too-large' });
  });

  it('refuses damaged, truncated and encrypted archives', async () => {
    expect(() => listZip(bytes('not a zip at all, just some text here'))).toThrow(ZipError);
    const good = await makeZip([{ name: 'a.txt', data: 'hello world' }]);
    expect(() => listZip(good.subarray(0, good.length - 30))).toThrow(ZipError);

    // Central directory pointing past the end of the file.
    const broken = good.slice();
    new DataView(broken.buffer).setUint32(broken.length - 6, 0xfffffff0, true);
    expect(() => listZip(broken)).toThrow(ZipError);

    // Garbage instead of deflate data.
    const garbage = await makeZip([{ name: 'x.xml', data: bytes('<a/>'), method: 0 }]);
    const entry = { ...listZip(garbage).get('x.xml')!, method: 8 };
    await expect(readZipEntry(garbage, entry, 1000)).rejects.toMatchObject({ code: 'corrupt' });

    const locked = await makeZip([{ name: 'secret.xml', data: '<a/>', encrypted: true }]);
    await expect(readZipEntry(locked, listZip(locked).get('secret.xml')!, 1000)).rejects.toMatchObject({
      code: 'encrypted',
    });
  });
});

describe('xml scanner', () => {
  it('decodes only predefined entities and character references', () => {
    expect(decodeXml('a &lt;b&gt; &amp; &quot;c&quot; &apos;d&apos; &#233; &#x1F600; &custom;')).toBe(
      `a <b> & "c" 'd' é 😀 &custom;`,
    );
  });

  it('never expands DTD entities (no XXE or billion laughs)', () => {
    const xml =
      '<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;&lol;"><!ENTITY xxe SYSTEM "file:///etc/passwd">]>' +
      '<root><t>&lol2;</t><t>&xxe;</t></root>';
    const texts = [...xmlEvents(xml)].filter((e) => e.type === 'text').map((e) => e.text);
    expect(texts).toEqual(['&lol2;', '&xxe;']);
  });

  it('drops namespace prefixes and handles quotes, CDATA and comments', () => {
    const events = [...xmlEvents('<x:c r="A1" note=\'a > b\'><!-- hi --><x:v><![CDATA[1<2]]></x:v></x:c>')];
    expect(events).toEqual([
      { type: 'open', name: 'c', attrs: { r: 'A1', note: 'a > b' }, selfClosing: false },
      { type: 'open', name: 'v', attrs: {}, selfClosing: false },
      { type: 'text', text: '1<2' },
      { type: 'close', name: 'v' },
      { type: 'close', name: 'c' },
    ]);
  });
});

describe('cell values', () => {
  it('tells date, time and other number formats apart', () => {
    expect(classifyNumberFormat('yyyy-mm-dd')).toBe('date');
    expect(classifyNumberFormat('[$-409]mmmm d, yyyy;@')).toBe('date');
    expect(classifyNumberFormat('dd/mm/yyyy hh:mm')).toBe('datetime');
    expect(classifyNumberFormat('h:mm AM/PM')).toBe('time');
    expect(classifyNumberFormat('mm:ss')).toBe('time');
    expect(classifyNumberFormat('[h]:mm:ss')).toBeNull(); // a duration
    expect(classifyNumberFormat('0.00%')).toBe('percent');
    expect(classifyNumberFormat('"Done: "0%')).toBe('percent');
    expect(classifyNumberFormat('#,##0 "days"')).toBeNull();
    expect(classifyNumberFormat('[Red]#,##0.00')).toBeNull();
    expect(classifyNumberFormat('0.00E+00')).toBeNull();
    expect(classifyNumberFormat('General')).toBeNull();
    expect(classifyNumberFormat('@')).toBeNull();
  });

  it('converts serials in both date systems, including the 1900 leap-year quirk', () => {
    expect(formatSerial(1, 'date')).toBe('1900-01-01');
    expect(formatSerial(59, 'date')).toBe('1900-02-28');
    expect(formatSerial(61, 'date')).toBe('1900-03-01');
    expect(formatSerial(serial('2026-03-12'), 'date')).toBe('2026-03-12');
    expect(formatSerial(serial('2026-03-12') + 0.6041666667, 'datetime')).toBe('2026-03-12 14:30');
    expect(formatSerial(serial('2026-03-12') + 0.99999999, 'date')).toBe('2026-03-13');
    expect(formatSerial(0.75, 'time')).toBe('18:00');
    expect(formatSerial(0.5 + 15 / 86400, 'time')).toBe('12:00:15');
    expect(formatSerial(0, 'date', true)).toBe('1904-01-01');
    expect(formatSerial(-1, 'date')).toBeNull();
    expect(formatSerial(3_000_000, 'date')).toBeNull();
  });

  it('prints numbers the way people typed them', () => {
    expect(formatNumber(0.1 + 0.2)).toBe('0.3');
    expect(formatNumber(447700900123)).toBe('447700900123');
    expect(formatNumber(1234.5)).toBe('1234.5');
    expect(formatNumber(-0)).toBe('0');
    expect(formatNumber(0.0000001)).toBe('0.0000001');
  });

  it('maps column letters both ways', () => {
    expect(columnOf('A1')).toBe(1);
    expect(columnOf('ab12')).toBe(28);
    expect(columnOf('XFD1')).toBe(16384);
    expect(columnOf('12')).toBeNull();
    expect(columnName(28)).toBe('AB');
    expect(columnName(16384)).toBe('XFD');
  });
});

describe('readXlsx', () => {
  it('reads every kind of cell as the text Excel shows', async () => {
    const book = await makeXlsx({
      sharedXml:
        '<si><t>Ada</t></si>' +
        '<si><r><t>Rich </t></r><r><rPr><b/></rPr><t>text</t></r><rPh><t>フリガナ</t></rPh></si>' +
        '<si><t>Line_x000D_break &amp; _x005F_x000D_</t></si>',
      styles: [0, 14, 164, 165, 10],
      formats: { 164: 'dd/mm/yyyy hh:mm', 165: 'h:mm AM/PM' },
      sheets: [
        {
          name: 'Data',
          rows:
            '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row>' +
            `<row r="2"><c r="A2" s="1"><v>${serial('2026-03-12')}</v></c><c r="B2" s="2"><v>${serial('2026-03-12') + 0.5}</v></c><c r="C2" s="3"><v>0.75</v></c><c r="D2" s="4"><v>0.25</v></c></row>` +
            '<row r="3"><c r="A3" t="b"><v>1</v></c><c r="B3" t="b"><v>0</v></c><c r="C3" t="e"><v>#N/A</v></c><c r="D3"><f>A1+1</f><v>0.30000000000000004</v></c></row>' +
            // Cells without references follow on from the previous one; empty styled cells are skipped.
            '<row r="5"><c t="inlineStr"><is><t>first</t></is></c><c s="1"/><c t="str"><f>"x"</f><v>formula text</v></c></row>' +
            '<row r="6"><c r="B6" t="d"><v>2026-04-01T00:00:00</v></c><c r="C6" t="d"><v>2026-04-01T09:15:00</v></c></row>' +
            '<row r="7"><c r="A7" s="1"/><c r="B7" t="s"><v>99</v></c></row>',
        },
      ],
    });
    const { sheets } = await readXlsx(book);
    const [sheet] = sheets;
    const grid = sheet!.rows.map((r) => [r.index, Object.fromEntries(r.cells)]);
    expect(grid).toEqual([
      [1, { 1: 'Ada', 2: 'Rich text', 3: 'Line\rbreak & _x000D_' }],
      [2, { 1: '2026-03-12', 2: '2026-03-12 12:00', 3: '18:00', 4: '25%' }],
      [3, { 1: 'TRUE', 2: 'FALSE', 4: '0.3' }],
      [5, { 1: 'first', 3: 'formula text' }],
      [6, { 2: '2026-04-01', 3: '2026-04-01 09:15' }],
    ]);
    expect(sheet!.errorCells).toBe(1);
  });

  it('uses the 1904 date system when the workbook says so', async () => {
    const book = await makeXlsx({
      date1904: true,
      styles: [0, 14],
      sheets: [{ name: 'S', rows: '<row r="1"><c r="A1" s="1"><v>0</v></c></row>' }],
    });
    expect([...(await readXlsx(book)).sheets[0]!.rows[0]!.cells.values()]).toEqual(['1904-01-01']);
  });

  it('lists worksheets (not chart sheets), marks hidden ones and remembers the open tab', async () => {
    const book = await makeXlsx({
      activeTab: 3,
      sheets: [
        { name: 'Summary', rows: row(1, ['Total', 3]) },
        { name: 'Chart', rows: '', chart: true },
        { name: 'Lookup', rows: row(1, ['x']), state: 'veryHidden' },
        { name: 'Leads', rows: row(1, ['Name']) + row(2, ['Ada']) },
      ],
    });
    const result = await readXlsx(book);
    expect(result.sheets.map((s) => [s.name, s.hidden])).toEqual([
      ['Summary', false],
      ['Lookup', true],
      ['Leads', false],
    ]);
    expect(result.active).toBe(2);
  });

  it('reads prefixed (x:) markup', async () => {
    const xml =
      '<x:worksheet xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><x:sheetData>' +
      '<x:row r="1"><x:c r="A1" t="inlineStr"><x:is><x:t>Email</x:t></x:is></x:c></x:row>' +
      '<x:row r="2"><x:c r="A2" t="inlineStr"><x:is><x:t>ada@example.com</x:t></x:is></x:c></x:row>' +
      '</x:sheetData></x:worksheet>';
    const result = await readXlsx(await makeXlsx({ sheets: [{ name: 'S', rows: xml }] }));
    expect(result.sheets[0]!.rows.map((r) => r.cells.get(1))).toEqual(['Email', 'ada@example.com']);
  });

  it('stops reading a sheet past the row limit', async () => {
    const rows = Array.from({ length: 30 }, (_, i) => row(i + 1, [`r${i}`])).join('');
    const result = await readXlsx(await makeXlsx({ sheets: [{ name: 'S', rows }] }), { maxRows: 10 });
    expect(result.sheets[0]!.truncated).toBe(true);
    expect(result.sheets[0]!.rows.length).toBe(11);
  });
});

describe('readWorkbookBytes', () => {
  it('finds the header row below a title, names blank headers and de-duplicates', async () => {
    const book = await makeXlsx({
      sheets: [
        {
          name: 'Leads',
          rows:
            row(1, ['Leads export, March 2026']) +
            row(3, ['First name', 'Email', 'Email', null, 'Job\ntitle']) +
            row(4, ['Ada', 'ada@example.com', 'ada@work.example', 'note', 'CTO']) +
            row(5, ['Grace', 'grace@example.com', null, null, 'VP']),
        },
      ],
    });
    const { sheets, sheet } = await readWorkbookBytes(book, IMPORT_MAX_ROWS);
    expect(sheet).toBe(0);
    const table = sheets[0]!.table!;
    expect(table.headers).toEqual(['First name', 'Email', 'Email (2)', 'Column D', 'Job title']);
    expect(table.rows).toEqual([
      {
        'First name': 'Ada',
        Email: 'ada@example.com',
        'Email (2)': 'ada@work.example',
        'Column D': 'note',
        'Job title': 'CTO',
      },
      {
        'First name': 'Grace',
        Email: 'grace@example.com',
        'Email (2)': '',
        'Column D': '',
        'Job title': 'VP',
      },
    ]);
    expect(table.warnings).toEqual(['Column names were read from row 3; the row above it was skipped.']);
  });

  it('keeps a narrow header with unnamed data columns as the header', async () => {
    const book = await makeXlsx({
      sheets: [
        {
          name: 'S',
          rows: row(1, ['Name', 'Email', 'Phone']) + row(2, ['Ada', 'a@x.io', '1', 'extra', 'more']),
        },
      ],
    });
    const table = (await readWorkbookBytes(book, IMPORT_MAX_ROWS)).sheets[0]!.table!;
    expect(table.headers).toEqual(['Name', 'Email', 'Phone', 'Column D', 'Column E']);
  });

  it('starts on the open tab, hides hidden sheets and explains sheets that cannot be imported', async () => {
    const book = await makeXlsx({
      activeTab: 2,
      sheets: [
        { name: 'Notes', rows: '' },
        { name: 'Hidden', rows: row(1, ['A']) + row(2, ['b']), state: 'hidden' },
        { name: 'Contacts', rows: row(1, ['Email']) + row(2, ['ada@example.com']) },
        { name: 'Headers only', rows: row(1, ['Email']) },
      ],
    });
    const result = await readWorkbookBytes(book, IMPORT_MAX_ROWS);
    expect(result.sheets.map((s) => [s.name, s.error])).toEqual([
      ['Notes', 'This sheet is empty.'],
      ['Contacts', null],
      ['Headers only', 'This sheet has column names but no rows.'],
    ]);
    expect(result.sheet).toBe(1);
  });

  it('refuses sheets over the row limit with the same advice as CSV', async () => {
    const rows = [
      row(1, ['Email']),
      ...Array.from({ length: IMPORT_MAX_ROWS + 1 }, (_, i) => row(i + 2, [`u${i}@x.io`])),
    ];
    await expect(
      readWorkbookBytes(await makeXlsx({ sheets: [{ name: 'Big', rows: rows.join('') }] }), IMPORT_MAX_ROWS),
    ).rejects.toThrow(/5,001 rows\. Import at most 5,000/);
  });

  it('explains files it cannot read', async () => {
    await expect(
      readWorkbookBytes(await makeXlsx({ sheets: [{ name: 'Empty', rows: '' }] }), IMPORT_MAX_ROWS),
    ).rejects.toThrow('This workbook is empty.');
    const docx = await makeZip([
      {
        name: '_rels/.rels',
        data: '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
      },
      { name: 'word/document.xml', data: '<document/>' },
    ]);
    await expect(readWorkbookBytes(docx, IMPORT_MAX_ROWS)).rejects.toThrow(/isn't an Excel workbook/);
    const ods = await makeZip([
      { name: 'mimetype', data: 'application/vnd.oasis.opendocument.spreadsheet', method: 0 },
    ]);
    await expect(readWorkbookBytes(ods, IMPORT_MAX_ROWS)).rejects.toThrow(/OpenDocument/);
    const xlsb = await makeZip([
      {
        name: '_rels/.rels',
        data: '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.bin"/></Relationships>',
      },
    ]);
    await expect(readWorkbookBytes(xlsb, IMPORT_MAX_ROWS)).rejects.toThrow(/\.xlsb/);
    await expect(readWorkbookBytes(bytes('PK\u0003\u0004 not really'), IMPORT_MAX_ROWS)).rejects.toThrow(
      /may be damaged/,
    );
  });
});

describe('readImportFile', () => {
  it('tells Excel from CSV by content, not by name', async () => {
    const book = await makeXlsx({
      sheets: [{ name: 'People', rows: row(1, ['Email']) + row(2, ['ada@example.com']) }],
    });
    const fromXlsx = await readImportFile(file(book, 'export.csv'));
    expect(fromXlsx.kind).toBe('xlsx');
    expect(fromXlsx.sheets[0]!.table!.rows).toEqual([{ Email: 'ada@example.com' }]);

    const fromCsv = await readImportFile(new File(['Email\nada@example.com\n'], 'people.csv'));
    expect(fromCsv).toMatchObject({ kind: 'csv', sheet: 0 });
    expect(fromCsv.sheets[0]!.table!.rows).toEqual([{ Email: 'ada@example.com' }]);
  });

  it('explains old .xls files and fake Excel names', async () => {
    const ole = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0, 0]);
    await expect(readImportFile(file(ole, 'old.xls'))).rejects.toThrow(/older Excel file \(\.xls\)/);
    await expect(readImportFile(new File(['<html><table></table></html>'], 'report.xls'))).rejects.toThrow(
      /named like an Excel workbook/,
    );
  });
});

describe('Excel template', () => {
  const fields: ImportCustomField[] = [
    {
      key: 'tier',
      label: 'Tier',
      type: 'select',
      options: [
        { key: 'gold', label: 'Gold', color: '#f59e0b' },
        { key: 'silver', label: 'Silver', color: '#94a3b8' },
      ],
      required: true,
      resource: 'leads',
      order: 0,
    },
    {
      key: 'renewal',
      label: 'Renewal date',
      type: 'date',
      options: [],
      required: false,
      resource: 'leads',
      order: 1,
    },
    { key: 'vip', label: 'VIP', type: 'checkbox', options: [], required: false, resource: 'leads', order: 2 },
  ];

  it('is a workbook our own reader opens, with the template columns', async () => {
    const book = await readXlsx(templateXlsx('leads', fields));
    expect(book.sheets.map((s) => s.name)).toEqual(['Leads']);
    const headers = [...book.sheets[0]!.rows[0]!.cells.values()];
    expect(headers.slice(0, 2)).toEqual(['First name', 'Last name']);
    expect(headers.slice(-3)).toEqual(['Tier', 'Renewal date', 'VIP']);
  });

  it('offers dropdowns, date checks and hints', async () => {
    const zip = templateXlsx('leads', fields);
    const sheet = text(await readZipEntry(zip, listZip(zip).get('xl/worksheets/sheet1.xml')!, 1e6));
    expect(sheet).toContain('<formula1>&quot;Gold,Silver&quot;</formula1>');
    expect(sheet).toContain('<formula1>&quot;Yes,No&quot;</formula1>');
    expect(sheet).toContain('type="date"');
    expect(sheet).toContain('prompt="Yes or No."');
    expect(sheet).toContain('prompt="Required for new leads. One of: Gold, Silver."');
    expect(sheet).toContain('state="frozen"');
    expect(sheet).toMatch(/sqref="[A-Z]+2:[A-Z]+5001"/);
  });
});
