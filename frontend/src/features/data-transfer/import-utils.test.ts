import { IMPORT_FIELDS } from '@rankone/shared';
import { describe, expect, it } from 'vitest';
import { parseCsvText, readCsvFile } from './csv';
import { defaultExportName, exportFilters } from './export';
import { ImportFileError } from './spreadsheet';
import {
  assignField,
  autoMap,
  buildRows,
  csvCell,
  customImportFields,
  fieldLabel,
  findOversizedCell,
  missingRequired,
  requiredCustomFields,
  sampleValues,
  templateCsv,
  type ImportCustomField,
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
    expect(() => parseCsvText('\n\n')).toThrow(ImportFileError);
  });
});

describe('readCsvFile', () => {
  it('rejects spreadsheets saved in their own format', async () => {
    const file = new File(['PK\u0003\u0004binary'], 'leads.xlsx');
    await expect(readCsvFile(file)).rejects.toThrow(/looks like a spreadsheet/i);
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

describe('custom fields in the import mapping', () => {
  const base = {
    id: 'x',
    options: [],
    required: false,
    helpText: null,
    showInList: false,
    order: 0,
    createdAt: '',
    updatedAt: '',
  };
  const fields: ImportCustomField[] = [
    {
      ...base,
      resource: 'leads',
      key: 'tier',
      label: 'Tier',
      type: 'select',
      required: true,
      order: 0,
      options: [{ key: 'gold', label: 'Gold', color: '#f59e0b' }],
    },
    { ...base, resource: 'leads', key: 'renewal_date', label: 'Renewal date', type: 'date', order: 1 },
    { ...base, resource: 'leads', key: 'work_email', label: 'Work email', type: 'email', order: 2 },
    { ...base, resource: 'leads', key: 'budget', label: 'Annual budget', type: 'currency', order: 3 },
    { ...base, resource: 'companies', key: 'tier', label: 'Tier', type: 'text', order: 0 },
  ];

  it('maps headers to custom fields by label or key, ignoring case, spaces and punctuation', () => {
    expect(
      autoMap(
        'leads',
        ['First name', 'TIER', 'renewal-date', ' Annual  Budget ', 'budget', 'Colour'],
        fields,
      ),
    ).toEqual(['firstName', 'cf:tier', 'cf:renewal_date', 'cf:budget', null, null]);
  });

  it('lets built-in fields win, and uses each custom field once', () => {
    // "Email" is a built-in; a second email column can still go to the "Work email" custom field.
    expect(autoMap('leads', ['Email', 'Work email', 'Tier', 'tier'], fields)).toEqual([
      'email',
      'cf:work_email',
      'cf:tier',
      null,
    ]);
    // While the built-in is free, a column named like one of its aliases goes there.
    expect(autoMap('leads', ['Work email'], fields)).toEqual(['email']);
  });

  it('only offers the resource’s own fields', () => {
    expect(autoMap('contacts', ['Tier'], fields)).toEqual([null]);
    expect(customImportFields('companies', fields).map((f) => f.key)).toEqual(['cf:tier']);
  });

  it('accepts exported cf headers', () => {
    expect(autoMap('leads', ['cf:tier', 'cf.renewal_date'], fields)).toEqual(['cf:tier', 'cf:renewal_date']);
  });

  it('labels custom fields, with hints for how values are read', () => {
    expect(fieldLabel('leads', 'cf:renewal_date', fields)).toBe('Renewal date');
    expect(fieldLabel('leads', 'cf:unknown', fields)).toBe('unknown');
    const choices = customImportFields('leads', fields);
    expect(choices[0]).toMatchObject({ key: 'cf:tier', label: 'Tier', required: true, hint: 'One of: Gold' });
    expect(choices.find((c) => c.key === 'cf:renewal_date')?.hint).toBe('A date as YYYY-MM-DD');
  });

  it('flags required custom fields without blocking the built-in requirements', () => {
    expect(requiredCustomFields('leads', ['firstName', null], fields)).toEqual([
      { key: 'cf:tier', label: 'Tier', mapped: false },
    ]);
    expect(requiredCustomFields('leads', ['firstName', 'cf:tier'], fields)[0]?.mapped).toBe(true);
    expect(missingRequired('leads', ['firstName'])).toEqual([]);
  });

  it('sends mapped custom fields as cf:<key>', () => {
    expect(buildRows([{ Name: 'Ada', Tier: ' Gold ' }], ['Name', 'Tier'], ['fullName', 'cf:tier'])).toEqual([
      { fullName: 'Ada', 'cf:tier': 'Gold' },
    ]);
  });

  it('adds custom field columns to the template, and they map straight back', () => {
    const headers = templateCsv('leads', fields).trim().split(',');
    // "Work email" reads as the built-in Email column, so the template leaves it out.
    expect(headers.slice(-3)).toEqual(['Tier', 'Renewal date', 'Annual budget']);
    expect(headers).not.toContain('Work email');
    expect(autoMap('leads', headers, fields).slice(-3)).toEqual(['cf:tier', 'cf:renewal_date', 'cf:budget']);
  });
});
