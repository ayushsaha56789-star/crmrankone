import type { RelatedType, SearchHit } from '@rankone/shared';
import type { RecentEntry } from '@/lib/recent-store';

const RECORD_BASE: Record<RelatedType, string> = {
  lead: '/leads',
  company: '/companies',
  contact: '/contacts',
  deal: '/deals',
};

export function recordPath(type: RelatedType, id: string): string {
  return `${RECORD_BASE[type]}/${id}`;
}

const TAB_FOR = { task: 'tasks', note: 'notes', file: 'files' } as const;

/** Where opening a search hit goes: the record itself, or the tab on its parent record. */
export function hitHref(hit: SearchHit): string {
  switch (hit.type) {
    case 'lead':
    case 'company':
    case 'contact':
    case 'deal':
      return recordPath(hit.type, hit.id);
    case 'task':
    case 'note':
    case 'file':
      if (hit.parent) return `${recordPath(hit.parent.type, hit.parent.id)}?tab=${TAB_FOR[hit.type]}`;
      return hit.type === 'task' ? '/tasks' : '/dashboard';
  }
}

/** The record to remember when a hit is opened (the parent for tasks, notes and files). */
export function recentFromHit(hit: SearchHit): RecentEntry | null {
  if (hit.type === 'lead' || hit.type === 'company' || hit.type === 'contact' || hit.type === 'deal') {
    return { type: hit.type, id: hit.id, title: hit.title, subtitle: hit.subtitle, domain: hit.domain };
  }
  if (!hit.parent) return null;
  return { type: hit.parent.type, id: hit.parent.id, title: hit.parent.label, subtitle: null, domain: null };
}

export interface TextPart {
  text: string;
  match: boolean;
}

/**
 * The parent label shown at the right of a hit, and the subtitle without it
 * (the server's subtitle often ends with the parent, e.g. "Done · Quantum Leaf").
 * The full subtitle stays useful where the right-hand label is hidden (mobile).
 */
export function hitContext(hit: SearchHit): { parent: string | null; subtitle: string | null } {
  const parent = hit.parent && hit.parent.label !== hit.title ? hit.parent.label : null;
  if (!parent || !hit.subtitle) return { parent, subtitle: hit.subtitle };
  const rest = hit.subtitle
    .split(' · ')
    .filter((part) => part.trim() !== parent)
    .join(' · ');
  return { parent, subtitle: rest || null };
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Splits `text` into matched / unmatched parts for every word of `query` (case-insensitive). */
export function highlightParts(text: string, query: string): TextPart[] {
  const terms = [
    ...new Set(
      query
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .map((t) => t.toLowerCase()),
    ),
  ]
    // Longest first, so "acme" wins over "ac" in the alternation.
    .sort((a, b) => b.length - a.length)
    .slice(0, 5);
  if (!terms.length || !text) return [{ text, match: false }];
  const re = new RegExp(`(${terms.map(escapeRegex).join('|')})`, 'gi');
  return text
    .split(re)
    .filter((part) => part !== '')
    .map((part) => ({ text: part, match: terms.includes(part.toLowerCase()) }));
}
