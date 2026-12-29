import { describe, expect, it } from 'vitest';
import { DEFAULT_LEAD_STATUSES, guessImportField } from '@rankone/shared';
import { csvCell } from '../src/modules/data/csv.js';
import {
  matchSource,
  matchStatus,
  parseCompanySize,
  parseNumber,
  splitName,
  splitTags,
  transformRow,
  validateRow,
} from '../src/modules/data/importParse.js';

describe('import parsing', () => {
  it.each([
    ['12500', 12500],
    ['$12,500.50', 12500.5],
    ['€ 12.500,50', 12500.5],
    ['1,234,567', 1234567],
    ['3,5', 3.5],
    ['-42', -42],
  ])('parses the number %s', (raw, expected) => {
    expect(parseNumber(raw)).toBe(expected);
  });

  it('rejects non-numbers', () => {
    expect(parseNumber('lots')).toBeNaN();
    expect(parseNumber('')).toBeNaN();
  });

  it.each([
    ['11-50', '11-50'],
    ['11–50 employees', '11-50'],
    ['5,001+ employees', '5001+'],
    ['7', '1-10'],
    ['350', '201-500'],
    ['1,200', '1001-5000'],
    ['20000+', '5001+'],
    ['100-250', '201-500'],
    ['huge', null],
  ])('maps the company size %s', (raw, expected) => {
    expect(parseCompanySize(raw)).toBe(expected);
  });

  it('splits names and tags', () => {
    expect(splitName('Ada Lovelace')).toEqual({ firstName: 'Ada', lastName: 'Lovelace' });
    expect(splitName('Lovelace, Ada')).toEqual({ firstName: 'Ada', lastName: 'Lovelace' });
    expect(splitName('  Cher ')).toEqual({ firstName: 'Cher', lastName: null });
    expect(splitName('Mary Ann  Evans')).toEqual({ firstName: 'Mary', lastName: 'Ann Evans' });
    expect(splitTags('a, b;c | d,,')).toEqual(['a', 'b', 'c', 'd']);
  });

  it('matches statuses and sources by key or label', () => {
    expect(matchStatus('Qualified', DEFAULT_LEAD_STATUSES)).toBe('qualified');
    expect(matchStatus(' NEW ', DEFAULT_LEAD_STATUSES)).toBe('new');
    expect(matchStatus('hot', DEFAULT_LEAD_STATUSES)).toBeNull();
    expect(matchSource('AI assistant')).toBe('ai_assistant');
    expect(matchSource('ai-assistant')).toBe('ai_assistant');
    expect(matchSource('LinkedIn')).toBe('linkedin');
    expect(matchSource('fax')).toBeNull();
  });

  it('only marks fields present in the CSV as provided (updates touch nothing else)', () => {
    const t = transformRow(
      'leads',
      { email: 'a@b.co', title: '  ', fullName: 'Ada Lovelace' },
      {
        leadStatuses: DEFAULT_LEAD_STATUSES,
        extraTags: [],
      },
    );
    expect([...t.provided].sort()).toEqual(['email', 'firstName', 'fullName', 'lastName']);
    expect(t.input).toEqual({ email: 'a@b.co', firstName: 'Ada', lastName: 'Lovelace' });
  });

  it('validates with the create schema for new records and the update schema for matches', () => {
    expect(validateRow('leads', { email: 'a@b.co' }, 'create').issues).toEqual([
      { field: 'firstName', message: 'First name is empty' },
    ]);
    expect(validateRow('leads', { email: 'a@b.co' }, 'update').data).toEqual({ email: 'a@b.co' });
    expect(validateRow('leads', { firstName: 'A' }, 'create').data).toMatchObject({ source: 'import' });
    expect(
      validateRow('companies', { name: 'X', website: 'javascript:alert(1)' }, 'create').issues[0]!.field,
    ).toBe('website');
  });

  it('auto-maps common CSV headers', () => {
    expect(guessImportField('leads', 'E-mail Address')).toBeNull();
    expect(guessImportField('leads', 'Email Address')).toBe('email');
    expect(guessImportField('leads', 'first_name')).toBe('firstName');
    expect(guessImportField('contacts', 'Job Title')).toBe('jobTitle');
    expect(guessImportField('companies', 'Number of Employees')).toBe('size');
    expect(guessImportField('leads', 'email', new Set(['email']))).toBeNull();
    expect(guessImportField('leads', 'Favourite colour')).toBeNull();
  });
});

describe('CSV cells', () => {
  it.each([
    ['=1+1', "'=1+1"],
    ['+44 20 7946 0000', "'+44 20 7946 0000"],
    ['-2', "'-2"],
    ['@SUM(A1)', "'@SUM(A1)"],
    ['\tTab', "'\tTab"],
    ['a,b', '"a,b"'],
    ['say "hi"', '"say ""hi"""'],
    ['line\nbreak', '"line\nbreak"'],
    [' padded', '" padded"'],
    ['plain', 'plain'],
  ])('escapes %j', (raw, expected) => {
    expect(csvCell(raw)).toBe(expected);
  });

  it('writes numbers, arrays, dates and empties', () => {
    expect(csvCell(-5)).toBe('-5');
    expect(csvCell(['a', 'b'])).toBe('a; b');
    expect(csvCell(new Date('2026-01-02T03:04:05.000Z'))).toBe('2026-01-02T03:04:05.000Z');
    expect(csvCell(null)).toBe('');
    expect(csvCell(Number.NaN)).toBe('');
  });
});
