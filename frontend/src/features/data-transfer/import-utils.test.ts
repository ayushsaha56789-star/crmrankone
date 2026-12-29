import { IMPORT_FIELDS } from '@rankone/shared';
import { describe, expect, it } from 'vitest';
import { CsvError, parseCsvText, readCsvFile } from './csv';
import { defaultExportName, exportFilters } from './export';
import {
  assignField,
  autoMap,
  buildRows,
  csvCell,
  findOversizedCell,
  missingRequired,
  sampleValues,
  templateCsv,
} from './import-utils';

describe('autoMap', () => {
  it('maps common headers to fields and leaves unknown columns unmapped', () => {
    expect(
      autoMap('leads', [
        'First Name',
        'Last_Name',
        'E-mail',
        'Company Name',
        'Favourite colour',
        'Job Title',
      ]),
    ).toEqual(['firstName', 'lastName', 'email', 'companyName', null, 'title']);
  });

  it('uses each field once: a second matching column stays unmapped', () => {
    expect(autoMap('contacts', ['Email', 'Work email', 'Phone', 'Mobile'])).toEqual([
      'email',
      null,
      'phone',
      'mobile',
    ]);
  });

  it('maps a single "Name" column to the full name for people and to the name for companies', () => {
    expect(autoMap('leads', ['Name'])).toEqual(['fullName']);
    expect(autoMap('companies', ['Name', 'Employees', 'Revenue'])).toEqual(['name', 'size', 'annualRevenue']);
  });
});

describe('assignField', () => {
  it('moves a field to the chosen column and clears it elsewhere', () => {
    expect(assignField(['email', null, 'phone'], 1, 'email')).toEqual([null, 'email', 'phone']);
  });

  it('unmaps a column', () => {
    expect(assignField(['email', 'phone'], 0, null)).toEqual([null, 'phone']);
  });
});

describe('missingRequired', () => {
  it('accepts either a first name or a full name for people', () => {
    expect(missingRequired('leads', ['email'])).toEqual(['First name or Full name']);
    expect(missingRequired('leads', ['fullName'])).toEqual([]);
    expect(missingRequired('contacts', ['firstName', null])).toEqual([]);
  });

  it('needs a name for companies', () => {
    expect(missingRequired('companies', ['domain'])).toEqual(['Company name']);
    expect(missingRequired('companies', ['name'])).toEqual([]);
  });
});

describe('buildRows', () => {
  const headers = ['Name', 'Email', 'Notes', 'Ignored'];
  const mapping = ['fullName', 'email', 'description', null];

  it('keeps mapped fields only, trims values and omits empty cells', () => {
    const rows = buildRows(
      [
        { Name: ' Ada Lovelace ', Email: 'ada@example.com', Notes: '', Ignored: 'x' },
        { Name: 'Grace Hopper', Email: '   ', Notes: 'Navy', Ignored: 'y' },
      ],
      headers,
      mapping,
    );
    expect(rows).toEqual([
      { fullName: 'Ada Lovelace', email: 'ada@example.com' },
      { fullName: 'Grace Hopper', description: 'Navy' },
    ]);
  });

  it('keeps empty rows so row numbers still match the file', () => {
    const rows = buildRows([{ Name: '', Email: '' }, { Name: 'Ada' }], headers, mapping);
    expect(rows).toEqual([{}, { fullName: 'Ada' }]);
  });

  it('finds cells longer than the API accepts', () => {
    expect(findOversizedCell([{ email: 'a@b.co' }, { description: 'x'.repeat(5001) }])).toEqual({
      row: 2,
      field: 'description',
    });
    expect(findOversizedCell([{ description: 'x'.repeat(5000) }])).toBeNull();
  });
});

describe('sampleValues', () => {
  it('returns distinct non-empty values, up to the limit', () => {
    const records = [{ A: 'x' }, { A: '' }, { A: 'x' }, { A: 'y' }, { A: 'z' }, { A: 'w' }];
    expect(sampleValues(records, 'A')).toEqual(['x', 'y', 'z']);
  });
});

describe('templateCsv', () => {
  it.each(['leads', 'companies', 'contacts'] as const)(
    'has a header row for %s whose columns map straight back to their fields',
    (resource) => {
      const csv = templateCsv(resource);
      expect(csv.endsWith('\r\n')).toBe(true);
      const headers = csv.trim().split(',');
      const expected = IMPORT_FIELDS[resource].map((f) => f.key).filter((k) => k !== 'fullName');
      expect(autoMap(resource, headers)).toEqual(expected);
    },
  );

  it('quotes cells that need it', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a, b')).toBe('"a, b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('line\nbreak')).toBe('"line\nbreak"');
  });
});

describe('parseCsvText', () => {
  it('strips the BOM, trims headers and detects semicolons', () => {
    const parsed = parseCsvText('\uFEFF First name ;Email\r\nAda;ada@example.com\r\n\r\n   \r\nGrace;\r\n');
    expect(parsed.headers).toEqual(['First name', 'Email']);
    expect(parsed.rows).toEqual([
      { 'First name': 'Ada', Email: 'ada@example.com' },
      { 'First name': 'Grace', Email: '' },
    ]);
    expect(parsed.warnings).toEqual([]);
  });

  it('handles quoted cells with commas and new lines', () => {
    const parsed = parseCsvText('Name,Notes\n"Lovelace, Ada","Line 1\nLine 2"\n');
    expect(parsed.rows[0]).toEqual({ Name: 'Lovelace, Ada', Notes: 'Line 1\nLine 2' });
  });

  it('warns about characters that did not decode', () => {
    expect(parseCsvText('Name\nJos\uFFFD\n').warnings).toHaveLength(1);
  });

  it('rejects a file without column names', () => {
    expect(() => parseCsvText('\n\n')).toThrow(CsvError);
  });
});

describe('readCsvFile', () => {
  it('rejects spreadsheets saved in their own format', async () => {
    const file = new File(['PK\u0003\u0004binary'], 'leads.xlsx');
    await expect(readCsvFile(file)).rejects.toThrow(/save it as CSV/i);
  });

  it('rejects files with headers but no rows', async () => {
    await expect(readCsvFile(new File(['Name,Email\n'], 'empty.csv'))).rejects.toThrow(/no rows/);
  });

  it('rejects more rows than one import takes', async () => {
    const body = `Name\n${Array.from({ length: 5001 }, (_, i) => `P${i}`).join('\n')}\n`;
    await expect(readCsvFile(new File([body], 'big.csv'))).rejects.toThrow(/5,001 rows/);
  });
});

describe('export helpers', () => {
  it('drops paging and empty values from the list query', () => {
    expect(
      exportFilters({
        page: 3,
        limit: 50,
        q: 'acme',
        status: ['new'],
        tag: [],
        ownerId: undefined,
        sortBy: 'name:asc',
      }),
    ).toEqual({ q: 'acme', status: ['new'], sortBy: 'name:asc' });
  });

  it('names exports by list and local date', () => {
    expect(defaultExportName('contacts', new Date(2026, 11, 29, 23, 30))).toBe('contacts-2026-12-29.csv');
  });
});
