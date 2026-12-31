import type { QueryFilter } from 'mongoose';
import type { z } from 'zod';
import {
  SEARCH_TYPES,
  type RelatedType,
  type SearchHit,
  type SearchResponse,
  type searchQuerySchema,
  type SearchType,
} from '@rankone/shared';
import { escapeRegex } from '../../lib/http.js';
import { relatedKey, relatedLabels, visibleRelated, labelFor } from '../access/related.js';
import { and, companyScope, contactScope, dealScope, leadScope, taskScope } from '../access/scope.js';
import type { Principal } from '../auth/principal.js';
import { Company } from '../companies/company.model.js';
import { Contact } from '../contacts/contact.model.js';
import { Deal } from '../deals/deal.model.js';
import { StoredFile } from '../files/file.model.js';
import { Lead } from '../leads/lead.model.js';
import { Note } from '../notes/note.model.js';
import { Task } from '../tasks/task.model.js';
import { fullName } from '../users/user.mapper.js';

type SearchQuery = z.output<typeof searchQuerySchema>;

/** Each query gets a hard time budget so one slow collection can't stall the palette. */
const MAX_TIME_MS = 2000;

/** Every word must match at least one of `fields`. */
function matchAll<T>(terms: RegExp[], fields: string[]): QueryFilter<T> {
  return and<T>(...terms.map((re) => ({ $or: fields.map((f) => ({ [f]: re })) }) as QueryFilter<T>));
}

const joinParts = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(' · ') || null;

/** ~90 characters of `text` around the first matching word. */
function excerpt(text: string, terms: RegExp[]): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  const at = terms.map((re) => flat.search(re)).find((i) => i >= 0) ?? 0;
  const start = Math.max(0, at - 30);
  const slice = flat.slice(start, start + 90);
  return `${start > 0 ? '…' : ''}${slice}${start + 90 < flat.length ? '…' : ''}`;
}

async function searchLeads(principal: Principal, terms: RegExp[], limit: number): Promise<SearchHit[]> {
  const leads = await Lead.find(
    and(
      await leadScope(principal),
      matchAll(terms, ['firstName', 'lastName', 'email', 'companyName', 'phone']),
    ),
  )
    .select('firstName lastName email title companyName')
    .sort({ lastActivityAt: -1, _id: -1 })
    .limit(limit)
    .maxTimeMS(MAX_TIME_MS)
    .lean();
  return leads.map((l) => ({
    type: 'lead',
    id: String(l._id),
    title: fullName(l),
    subtitle: joinParts(l.title, l.companyName) ?? l.email,
    parent: null,
    domain: null,
  }));
}

async function searchDeals(principal: Principal, terms: RegExp[], limit: number): Promise<SearchHit[]> {
  const deals = await Deal.find(and(await dealScope(principal), matchAll(terms, ['title', 'tags'])))
    .select('title status value companyId')
    .populate('companyId', 'name domain')
    .sort({ status: 1, lastActivityAt: -1, _id: -1 })
    .limit(limit)
    .maxTimeMS(MAX_TIME_MS)
    .lean<
      {
        _id: unknown;
        title: string;
        status: 'open' | 'won' | 'lost';
        companyId: { name: string; domain: string | null } | null;
      }[]
    >();
  return deals.map((d) => ({
    type: 'deal',
    id: String(d._id),
    title: d.title,
    subtitle: joinParts(d.companyId?.name, d.status === 'open' ? null : d.status === 'won' ? 'Won' : 'Lost'),
    parent: null,
    domain: d.companyId?.domain ?? null,
  }));
}

async function searchCompanies(principal: Principal, terms: RegExp[], limit: number): Promise<SearchHit[]> {
  const companies = await Company.find(
    and(await companyScope(principal), matchAll(terms, ['name', 'domain', 'industry', 'city', 'country'])),
  )
    .select('name domain industry city')
    .sort({ lastActivityAt: -1, _id: -1 })
    .limit(limit)
    .maxTimeMS(MAX_TIME_MS)
    .lean();
  return companies.map((c) => ({
    type: 'company',
    id: String(c._id),
    title: c.name,
    subtitle: joinParts(c.industry, c.city) ?? c.domain,
    parent: null,
    domain: c.domain ?? null,
  }));
}

async function searchContacts(principal: Principal, terms: RegExp[], limit: number): Promise<SearchHit[]> {
  const contacts = await Contact.find(
    and(
      await contactScope(principal),
      matchAll(terms, ['firstName', 'lastName', 'email', 'jobTitle', 'phone', 'mobile']),
    ),
  )
    .select('firstName lastName email jobTitle companyId')
    .populate('companyId', 'name domain')
    .sort({ lastActivityAt: -1, _id: -1 })
    .limit(limit)
    .maxTimeMS(MAX_TIME_MS)
    .lean<
      {
        _id: unknown;
        firstName: string;
        lastName: string | null;
        email: string | null;
        jobTitle: string | null;
        companyId: { name: string; domain: string | null } | null;
      }[]
    >();
  return contacts.map((c) => ({
    type: 'contact',
    id: String(c._id),
    title: fullName(c),
    subtitle: joinParts(c.jobTitle, c.companyId?.name) ?? c.email,
    parent: null,
    domain: c.companyId?.domain ?? null,
  }));
}

async function searchTasks(principal: Principal, terms: RegExp[], limit: number): Promise<SearchHit[]> {
  const tasks = await Task.find(and(await taskScope(principal), matchAll(terms, ['title'])))
    .select('title status relatedType relatedId')
    .sort({ status: 1, dueSort: 1, _id: -1 })
    .limit(limit)
    .maxTimeMS(MAX_TIME_MS)
    .lean();
  const labels = await relatedLabels(
    tasks
      .filter((t) => t.relatedType && t.relatedId)
      .map((t) => ({ type: t.relatedType!, id: String(t.relatedId) })),
  );
  return tasks.map((t) => {
    const parent =
      t.relatedType && t.relatedId
        ? {
            type: t.relatedType,
            id: String(t.relatedId),
            label: labelFor(labels, t.relatedType, t.relatedId),
          }
        : null;
    return {
      type: 'task',
      id: String(t._id),
      title: t.title,
      subtitle: joinParts(t.status === 'done' ? 'Done' : null, parent?.label),
      parent,
      domain: null,
    };
  });
}

/**
 * Notes and files have no scope of their own: fetch a few more candidates than
 * needed, then keep those whose parent the caller can see.
 */
async function withVisibleParents<T extends { parentType: RelatedType; parentId: unknown }>(
  principal: Principal,
  docs: T[],
  limit: number,
) {
  const visible = await visibleRelated(
    principal,
    docs.map((d) => ({ type: d.parentType, id: String(d.parentId) })),
  );
  const out: { doc: T; parent: NonNullable<ReturnType<typeof visible.get>> }[] = [];
  for (const doc of docs) {
    const parent = visible.get(relatedKey(doc.parentType, doc.parentId));
    if (parent) out.push({ doc, parent });
    if (out.length >= limit) break;
  }
  return out;
}

async function searchNotes(principal: Principal, terms: RegExp[], limit: number): Promise<SearchHit[]> {
  const notes = await Note.find(matchAll(terms, ['text']))
    .select('text parentType parentId')
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit * 5)
    .maxTimeMS(MAX_TIME_MS)
    .lean();
  return (await withVisibleParents(principal, notes, limit)).map(({ doc, parent }) => ({
    type: 'note',
    id: String(doc._id),
    title: excerpt(doc.text, terms),
    subtitle: parent.label,
    parent,
    domain: null,
  }));
}

async function searchFiles(principal: Principal, terms: RegExp[], limit: number): Promise<SearchHit[]> {
  const files = await StoredFile.find(matchAll(terms, ['name']))
    .select('name parentType parentId')
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit * 5)
    .maxTimeMS(MAX_TIME_MS)
    .lean();
  return (await withVisibleParents(principal, files, limit)).map(({ doc, parent }) => ({
    type: 'file',
    id: String(doc._id),
    title: doc.name,
    subtitle: parent.label,
    parent,
    domain: null,
  }));
}

const SEARCHERS: Record<
  SearchType,
  {
    allowed: (p: Principal) => boolean;
    run: (p: Principal, terms: RegExp[], limit: number) => Promise<SearchHit[]>;
  }
> = {
  lead: { allowed: (p) => p.permissions.has('leads:view'), run: searchLeads },
  deal: { allowed: (p) => p.permissions.has('deals:view'), run: searchDeals },
  company: { allowed: (p) => p.permissions.has('companies:view'), run: searchCompanies },
  contact: { allowed: (p) => p.permissions.has('contacts:view'), run: searchContacts },
  task: { allowed: (p) => p.permissions.has('tasks:view'), run: searchTasks },
  // Parent visibility is checked per hit.
  note: { allowed: () => true, run: searchNotes },
  file: { allowed: () => true, run: searchFiles },
};

/** One box, every record type: each searched only with its permission and inside the caller's scope. */
export async function searchAll(principal: Principal, query: SearchQuery): Promise<SearchResponse> {
  const terms = query.q
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 5)
    .map((term) => new RegExp(escapeRegex(term), 'i'));
  const wanted = new Set<SearchType>(query.types?.length ? query.types : SEARCH_TYPES);
  const types = SEARCH_TYPES.filter((t) => wanted.has(t) && SEARCHERS[t].allowed(principal));
  const results = await Promise.all(types.map((t) => SEARCHERS[t].run(principal, terms, query.limit)));
  return {
    query: query.q,
    groups: types.map((type, i) => ({ type, hits: results[i]! })).filter((g) => g.hits.length > 0),
  };
}
