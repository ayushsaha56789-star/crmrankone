import type { SearchHit } from '@rankone/shared';
import { describe, expect, it } from 'vitest';
import { highlightParts, hitContext, hitHref, recentFromHit } from './search-utils';

const ID = 'a'.repeat(24);
const PARENT = { type: 'company' as const, id: 'b'.repeat(24), label: 'Acme Inc' };

const hit = (patch: Partial<SearchHit>): SearchHit => ({
  type: 'lead',
  id: ID,
  title: 'Ada Lovelace',
  subtitle: 'ada@example.com',
  parent: null,
  domain: null,
  ...patch,
});

describe('hitHref', () => {
  it('opens records directly', () => {
    expect(hitHref(hit({ type: 'lead' }))).toBe(`/leads/${ID}`);
    expect(hitHref(hit({ type: 'company' }))).toBe(`/companies/${ID}`);
    expect(hitHref(hit({ type: 'contact' }))).toBe(`/contacts/${ID}`);
  });

  it('opens the right tab on the parent for tasks, notes and files', () => {
    expect(hitHref(hit({ type: 'task', parent: PARENT }))).toBe(`/companies/${PARENT.id}?tab=tasks`);
    expect(hitHref(hit({ type: 'note', parent: { ...PARENT, type: 'contact' } }))).toBe(
      `/contacts/${PARENT.id}?tab=notes`,
    );
    expect(hitHref(hit({ type: 'file', parent: { ...PARENT, type: 'lead' } }))).toBe(
      `/leads/${PARENT.id}?tab=files`,
    );
  });

  it('sends a task without a parent to the task list', () => {
    expect(hitHref(hit({ type: 'task', parent: null }))).toBe('/tasks');
  });
});

describe('recentFromHit', () => {
  it('remembers the record itself, or the parent of a task/note/file', () => {
    expect(
      recentFromHit(hit({ type: 'company', title: 'Acme', subtitle: 'acme.com', domain: 'acme.com' })),
    ).toEqual({
      type: 'company',
      id: ID,
      title: 'Acme',
      subtitle: 'acme.com',
      domain: 'acme.com',
    });
    expect(recentFromHit(hit({ type: 'note', parent: PARENT }))).toEqual({
      type: 'company',
      id: PARENT.id,
      title: 'Acme Inc',
      subtitle: null,
      domain: null,
    });
    expect(recentFromHit(hit({ type: 'task', parent: null }))).toBeNull();
  });
});

describe('highlightParts', () => {
  it('marks every query word, case-insensitively', () => {
    expect(highlightParts('Ada Lovelace at Acme', 'ada acme')).toEqual([
      { text: 'Ada', match: true },
      { text: ' Lovelace at ', match: false },
      { text: 'Acme', match: true },
    ]);
  });

  it('treats regex characters in the query literally', () => {
    expect(highlightParts('C++ (beta)', 'c++ (')).toEqual([
      { text: 'C++', match: true },
      { text: ' ', match: false },
      { text: '(', match: true },
      { text: 'beta)', match: false },
    ]);
  });

  it('returns the text untouched for an empty query', () => {
    expect(highlightParts('Acme', '  ')).toEqual([{ text: 'Acme', match: false }]);
  });
});

describe('hitContext', () => {
  const parent = { type: 'company' as const, id: 'c'.repeat(24), label: 'Quantum Leaf' };
  const base = { type: 'task' as const, id: 't'.repeat(24), title: 'Review contract draft', domain: null };

  it('drops the parent segment from the subtitle', () => {
    expect(hitContext({ ...base, subtitle: 'Done · Quantum Leaf', parent })).toEqual({
      parent: 'Quantum Leaf',
      subtitle: 'Done',
    });
  });

  it('returns no subtitle when it only named the parent', () => {
    expect(hitContext({ ...base, subtitle: 'Quantum Leaf', parent })).toEqual({
      parent: 'Quantum Leaf',
      subtitle: null,
    });
  });

  it('keeps subtitles that only mention the parent inside a segment', () => {
    expect(hitContext({ ...base, subtitle: 'Call Quantum Leaf back', parent }).subtitle).toBe(
      'Call Quantum Leaf back',
    );
  });

  it('hides a parent label equal to the title', () => {
    expect(hitContext({ ...base, title: 'Quantum Leaf', subtitle: 'Software', parent })).toEqual({
      parent: null,
      subtitle: 'Software',
    });
  });

  it('passes through hits without a parent', () => {
    expect(hitContext({ ...base, subtitle: 'Due tomorrow', parent: null })).toEqual({
      parent: null,
      subtitle: 'Due tomorrow',
    });
  });
});
