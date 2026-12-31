import type { Request } from 'express';
import { Types, type Model } from 'mongoose';
import type { z } from 'zod';
import {
  DATA_RESOURCE_LABELS,
  optionalDomain,
  PLAN_CATALOG,
  type ActivityType,
  type ImportResource,
  type importRequestSchema,
  type ImportResult,
  type RelatedType,
} from '@rankone/shared';
import { getOrgSettings } from '../organizations/organizations.service.js';
import { ApiError } from '../../lib/errors.js';
import { assertFeature, assertWithinLimit, planLimits } from '../../lib/plan.js';
import { assertActiveMember } from '../access/related.js';
import { and, companyScope, contactScope, leadScope } from '../access/scope.js';
import { recordActivity, type ActivityInput } from '../activity/activity.service.js';
import { audit } from '../audit/audit.service.js';
import type { Principal } from '../auth/principal.js';
import { Company } from '../companies/company.model.js';
import { Contact } from '../contacts/contact.model.js';
import { fieldsFor } from '../customFields/customFields.service.js';
import { valuePath } from '../customFields/records.js';
import { Lead } from '../leads/lead.model.js';
import { defaultLeadStatus, ranksOnTop } from '../leads/leads.service.js';
import { fullName } from '../users/user.mapper.js';
import { transformRow, unknownFields, validateRow } from './importParse.js';
import { RESOURCE_ACCESS } from './resources.js';

type ImportRequest = z.output<typeof importRequestSchema>;
type Data = Record<string, unknown>;
type AnyModel = Model<Data>;

interface ParsedRow {
  row: number;
  input: Data;
  provided: Set<string>;
  companyName: string | null;
  key: string | null;
}

interface CreateRow {
  row: number;
  data: Data;
  companyName: string | null;
}

interface UpdateRow extends CreateRow {
  id: Types.ObjectId;
  provided: Set<string>;
}

interface Match {
  id: Types.ObjectId;
  editable: boolean;
}

const MAX_ISSUES = 200;
const CHUNK = 500;

const ENTITY: Record<ImportResource, { type: RelatedType; created: ActivityType; updated: ActivityType }> = {
  leads: { type: 'lead', created: 'lead.created', updated: 'lead.updated' },
  companies: { type: 'company', created: 'company.created', updated: 'company.updated' },
  contacts: { type: 'contact', created: 'contact.created', updated: 'contact.updated' },
};

const modelFor = (resource: ImportResource): AnyModel =>
  (resource === 'leads' ? Lead : resource === 'companies' ? Company : Contact) as unknown as AnyModel;

/** "https://www.acme.com/x" or "Acme.com" -> "acme.com"; null if it isn't a domain. */
function domainOf(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const parsed = optionalDomain.safeParse(value);
  return parsed.success ? (parsed.data ?? null) : null;
}

/** How a row is matched to an existing record (and to earlier rows of the same file). */
function keyFor(resource: ImportResource, input: Data): string | null {
  if (resource !== 'companies') {
    return typeof input.email === 'string' && input.email.trim()
      ? `email:${input.email.trim().toLowerCase()}`
      : null;
  }
  const domain = domainOf(input.domain) ?? domainOf(input.website);
  if (domain) return `domain:${domain}`;
  return typeof input.name === 'string' && input.name.trim()
    ? `name:${input.name.trim().toLowerCase()}`
    : null;
}

const keyField = (key: string) =>
  key.startsWith('email:') ? 'email' : key.startsWith('domain:') ? 'domain' : 'name';
const keyNoun = (key: string) =>
  key.startsWith('email:') ? 'email' : key.startsWith('domain:') ? 'domain' : 'name';

const isDuplicateKey = (err: unknown) =>
  typeof err === 'object' &&
  err !== null &&
  ((err as { code?: number }).code === 11000 ||
    ((err as { writeErrors?: { code?: number }[] }).writeErrors ?? []).some((e) => e.code === 11000));

function labelOf(resource: ImportResource, doc: Data): string | null {
  if (resource === 'companies') return typeof doc.name === 'string' ? doc.name : null;
  return typeof doc.firstName === 'string'
    ? fullName({ firstName: doc.firstName, lastName: (doc.lastName as string | null | undefined) ?? null })
    : null;
}

/** Existing records with the same email / domain / name, and whether the caller may edit each. */
async function findExisting(
  principal: Principal,
  resource: ImportResource,
  rows: ParsedRow[],
  wantEditable: boolean,
): Promise<Map<string, Match>> {
  const matches = new Map<string, { id: Types.ObjectId }>();
  const keys = rows.map((r) => r.key).filter((k): k is string => Boolean(k));
  if (!keys.length) return new Map();

  if (resource === 'companies') {
    const domains = keys.filter((k) => k.startsWith('domain:')).map((k) => k.slice(7));
    const names = rows.filter((r) => r.key?.startsWith('name:')).map((r) => String(r.input.name).trim());
    const [byDomain, byName] = await Promise.all([
      domains.length
        ? Company.find({ domain: { $in: domains } })
            .select('_id domain')
            .lean()
        : [],
      names.length
        ? Company.find({ name: { $in: names } })
            .collation({ locale: 'en', strength: 2 })
            .select('_id name')
            .lean()
        : [],
    ]);
    for (const c of byDomain) matches.set(`domain:${c.domain}`, { id: c._id });
    for (const c of byName) {
      const key = `name:${c.name.trim().toLowerCase()}`;
      if (!matches.has(key)) matches.set(key, { id: c._id });
    }
  } else {
    const emails = keys.map((k) => k.slice(6));
    const Model = resource === 'leads' ? Lead : Contact;
    const docs = await (Model as unknown as AnyModel)
      .find({ email: { $in: emails } })
      .select('_id email')
      .lean<{ _id: Types.ObjectId; email: string }[]>();
    for (const d of docs) matches.set(`email:${d.email}`, { id: d._id });
  }

  // Updating needs the edit permission AND the record inside the caller's scope.
  let editable = new Set<string>();
  const editPermission = {
    leads: 'leads:update',
    companies: 'companies:manage',
    contacts: 'contacts:manage',
  } as const;
  if (wantEditable && matches.size && principal.permissions.has(editPermission[resource])) {
    const ids = [...matches.values()].map((m) => m.id);
    const scope =
      resource === 'leads'
        ? await leadScope(principal)
        : resource === 'companies'
          ? await companyScope(principal)
          : await contactScope(principal);
    const visible = await modelFor(resource)
      .find(and<Data>({ _id: { $in: ids } }, scope as never))
      .select('_id')
      .lean<{ _id: Types.ObjectId }[]>();
    editable = new Set(visible.map((v) => String(v._id)));
  }
  return new Map([...matches].map(([key, m]) => [key, { id: m.id, editable: editable.has(String(m.id)) }]));
}

/** Companies (visible to the caller) that rows refer to, by name and, for contacts, by email domain. */
async function companyLinks(principal: Principal, rows: CreateRow[], byEmailDomain: boolean) {
  const byName = new Map<string, { id: string; name: string }>();
  const byDomain = new Map<string, { id: string; name: string }>();
  if (!principal.permissions.has('companies:view')) return { byName, byDomain };
  const scope = await companyScope(principal);
  const names = [...new Set(rows.map((r) => r.companyName?.trim()).filter((n): n is string => Boolean(n)))];
  const domains = byEmailDomain
    ? [
        ...new Set(
          rows
            .map((r) => (typeof r.data.email === 'string' ? r.data.email.split('@')[1] : undefined))
            .filter((d): d is string => Boolean(d)),
        ),
      ]
    : [];
  const [named, domained] = await Promise.all([
    names.length
      ? Company.find(and({ name: { $in: names } }, scope))
          .collation({ locale: 'en', strength: 2 })
          .select('_id name')
          .lean()
      : [],
    domains.length
      ? Company.find(and({ domain: { $in: domains } }, scope))
          .select('_id name domain')
          .lean()
      : [],
  ]);
  for (const c of named) {
    const key = c.name.trim().toLowerCase();
    if (!byName.has(key)) byName.set(key, { id: String(c._id), name: c.name });
  }
  for (const c of domained) if (c.domain) byDomain.set(c.domain, { id: String(c._id), name: c.name });
  return { byName, byDomain };
}

/** Inserts in chunks; rows that lose a uniqueness race are reported, not fatal. */
async function insertChunked(
  Model: AnyModel,
  docs: (Data & { _id: Types.ObjectId })[],
): Promise<Set<string>> {
  const inserted = new Set<string>();
  for (let i = 0; i < docs.length; i += CHUNK) {
    const chunk = docs.slice(i, i + CHUNK);
    try {
      await Model.insertMany(chunk, { ordered: false });
      for (const d of chunk) inserted.add(String(d._id));
    } catch (err) {
      if (!isDuplicateKey(err)) throw err;
      const present = await Model.find({ _id: { $in: chunk.map((d) => d._id) } })
        .select('_id')
        .lean<{ _id: Types.ObjectId }[]>();
      for (const d of present) inserted.add(String(d._id));
    }
  }
  return inserted;
}

/**
 * CSV import: validates every row, matches duplicates, and on a real run
 * creates and updates records. A dry run (the default) only reports.
 */
export async function runImport(
  principal: Principal,
  resource: ImportResource,
  body: ImportRequest,
  req: Request,
): Promise<ImportResult> {
  const permission = RESOURCE_ACCESS[resource].import;
  if (!permission || !principal.permissions.has(permission)) throw ApiError.forbidden();
  assertFeature(principal.plan, 'dataImport');
  const customFields = await fieldsFor(principal.orgId, resource);
  const unknown = unknownFields(resource, body.rows, new Set(customFields.map((f) => f.key)));
  if (unknown.length) {
    throw ApiError.validation({
      rows: [`Unknown field${unknown.length > 1 ? 's' : ''}: ${unknown.slice(0, 5).join(', ')}`],
    });
  }
  if (body.ownerId) await assertActiveMember(body.ownerId, 'ownerId');

  const labels = DATA_RESOURCE_LABELS[resource];
  const result: ImportResult = {
    dryRun: body.dryRun,
    total: body.rows.length,
    created: 0,
    updated: 0,
    skipped: 0,
    failed: 0,
    issues: [],
    warnings: [],
  };
  const issue = (row: number, field: string | null, message: string) => {
    if (result.issues.length < MAX_ISSUES) result.issues.push({ row, field, message });
  };

  // 1. Parse every row.
  const ctx = {
    leadStatuses: resource === 'leads' ? (await getOrgSettings(principal.orgId)).leadStatuses : [],
    extraTags: body.tags ?? [],
    customFields,
  };
  const parsed: ParsedRow[] = [];
  body.rows.forEach((raw, i) => {
    const t = transformRow(resource, raw, ctx);
    if (t.issues.length) {
      result.failed++;
      for (const x of t.issues) issue(i + 1, x.field, x.message);
      // Report the row's other bad fields too, so it can be fixed in one pass. The update
      // schema checks formats without requiring fields the row may legitimately leave out.
      const reported = new Set(t.issues.map((x) => x.field));
      for (const x of validateRow(resource, t.input, 'update', customFields).issues) {
        const sent = x.field && (x.field in t.input || x.field.startsWith('cf:'));
        if (sent && !reported.has(x.field)) issue(i + 1, x.field, x.message);
      }
      return;
    }
    parsed.push({ row: i + 1, ...t, key: keyFor(resource, t.input) });
  });

  // 2. The same record twice in one file: keep the first.
  const firstRow = new Map<string, number>();
  const unique: ParsedRow[] = [];
  for (const r of parsed) {
    if (r.key) {
      const first = firstRow.get(r.key);
      if (first !== undefined) {
        result.skipped++;
        issue(r.row, keyField(r.key), `Same ${keyNoun(r.key)} as row ${first}`);
        continue;
      }
      firstRow.set(r.key, r.row);
    }
    unique.push(r);
  }

  // 3. Match existing records, then validate each row for what will happen to it.
  const existing = await findExisting(principal, resource, unique, body.duplicates === 'update');
  const creates: CreateRow[] = [];
  const updates: UpdateRow[] = [];
  for (const r of unique) {
    const match = r.key ? existing.get(r.key) : undefined;
    if (match && body.duplicates === 'skip') {
      result.skipped++;
      continue;
    }
    if (match && !match.editable) {
      result.skipped++;
      issue(
        r.row,
        keyField(r.key!),
        `A ${labels.singular} with this ${keyNoun(r.key!)} exists and you can't edit it`,
      );
      continue;
    }
    const { data, issues } = validateRow(resource, r.input, match ? 'update' : 'create', customFields);
    if (!data) {
      result.failed++;
      for (const x of issues) issue(r.row, x.field, x.message);
      continue;
    }
    if (match)
      updates.push({ row: r.row, data, companyName: r.companyName, id: match.id, provided: r.provided });
    else creates.push({ row: r.row, data, companyName: r.companyName });
  }

  // 4. Link people to companies already in the CRM.
  if (resource !== 'companies') {
    const links = await companyLinks(principal, [...creates, ...updates], resource === 'contacts');
    let unmatched = 0;
    for (const item of [...creates, ...updates]) {
      const named = item.companyName ? links.byName.get(item.companyName.trim().toLowerCase()) : undefined;
      if (resource === 'leads') {
        if (named) {
          item.data.companyId = named.id;
          item.data.companyName = named.name;
        } else if (item.companyName) {
          item.data.companyId = null;
        }
      } else {
        const domain = typeof item.data.email === 'string' ? item.data.email.split('@')[1] : undefined;
        const link = named ?? (domain ? links.byDomain.get(domain) : undefined);
        if (link) item.data.companyId = link.id;
        else if (item.companyName) unmatched++;
      }
    }
    if (unmatched) {
      result.warnings.push(
        unmatched === 1
          ? `1 ${labels.singular} names a company that isn't in your CRM yet, so it was imported without one.`
          : `${unmatched} ${labels.plural} name a company that isn't in your CRM yet, so they were imported without one.`,
      );
    }
  }

  // 5. Plan limits (leads only).
  if (resource === 'leads' && creates.length) {
    const limit = planLimits(principal.plan).maxLeads;
    const current = limit === null ? 0 : await Lead.countDocuments();
    if (limit !== null && current + creates.length > limit) {
      if (body.dryRun) {
        result.warnings.push(
          `Your ${PLAN_CATALOG[principal.plan].name} plan includes up to ${limit.toLocaleString('en-US')} leads and you have ${current.toLocaleString('en-US')}, so this import won't fit.`,
        );
      } else {
        assertWithinLimit(principal.plan, 'maxLeads', current, creates.length, 'leads');
      }
    }
  }

  if (body.dryRun) {
    result.created = creates.length;
    result.updated = updates.length;
    return result;
  }

  // 6. Write.
  const Model = modelFor(resource);
  const now = new Date();
  const ownerId =
    body.ownerId !== undefined ? body.ownerId : principal.impersonating ? null : principal.userId;
  const docs = creates.map((c) => ({
    _id: new Types.ObjectId(),
    ...c.data,
    ownerId,
    createdBy: principal.userId,
    updatedBy: principal.userId,
    lastActivityAt: now,
  })) as (Data & { _id: Types.ObjectId })[];

  if (resource === 'leads') {
    const fallback = await defaultLeadStatus(principal);
    const byStatus = new Map<string, Data[]>();
    for (const d of docs) {
      d.status ??= fallback;
      const list = byStatus.get(String(d.status)) ?? [];
      list.push(d);
      byStatus.set(String(d.status), list);
    }
    for (const u of updates) {
      if (!u.provided.has('status') || u.data.status === undefined) continue;
      const list = byStatus.get(String(u.data.status)) ?? [];
      list.push(u.data);
      byStatus.set(String(u.data.status), list);
    }
    for (const [status, list] of byStatus) {
      const ranks = await ranksOnTop(status, list.length);
      list.forEach((d, i) => (d.rank = ranks[i]));
    }
  }
  if (resource === 'companies') {
    for (const d of docs) d.domain ??= domainOf(d.website);
  }

  const inserted = await insertChunked(Model, docs);
  const createdDocs = docs.filter((d) => inserted.has(String(d._id)));
  result.created = createdDocs.length;
  docs.forEach((d, i) => {
    if (inserted.has(String(d._id))) return;
    result.failed++;
    issue(
      creates[i]!.row,
      resource === 'companies' ? 'domain' : 'email',
      `This ${labels.singular} was added by someone else during the import`,
    );
  });

  const updated: UpdateRow[] = [];
  for (let i = 0; i < updates.length; i += 25) {
    await Promise.all(
      updates.slice(i, i + 25).map(async (u) => {
        const set: Data = { updatedBy: principal.userId, lastActivityAt: now };
        for (const [key, value] of Object.entries(u.data)) {
          if (key === 'tags' || key === 'email') continue;
          // Only the custom fields in the file change; the record's others stay.
          if (key === 'customFields' && value && typeof value === 'object') {
            for (const [field, v] of Object.entries(value)) set[valuePath(field)] = v;
            continue;
          }
          if (key === 'companyId' || key === 'rank' || u.provided.has(key)) set[key] = value;
        }
        const update: Data = { $set: set };
        const tags = u.data.tags;
        if (Array.isArray(tags) && tags.length) update.$addToSet = { tags: { $each: tags } };
        try {
          await Model.updateOne({ _id: u.id }, update);
          if (resource === 'companies' && typeof set.name === 'string') {
            await Lead.updateMany({ companyId: u.id }, { $set: { companyName: set.name } });
          }
          updated.push(u);
        } catch (err) {
          if (!isDuplicateKey(err)) throw err;
          result.failed++;
          issue(u.row, 'domain', 'Another company already uses this domain');
        }
      }),
    );
  }
  result.updated = updated.length;

  // 7. Timelines and the audit log.
  const entity = ENTITY[resource];
  const updatedLabels = new Map<string, string | null>();
  if (updated.length) {
    const rows = await Model.find({ _id: { $in: updated.map((u) => u.id) } })
      .select('firstName lastName name')
      .lean<Data[]>();
    for (const r of rows) updatedLabels.set(String(r._id), labelOf(resource, r));
  }
  const entries: ActivityInput[] = [
    ...createdDocs.map((d) => ({
      type: entity.created,
      entityType: entity.type,
      entityId: d._id,
      entityLabel: labelOf(resource, d),
      actorId: principal.userId,
      detail: 'Imported from CSV',
    })),
    ...updated.map((u) => ({
      type: entity.updated,
      entityType: entity.type,
      entityId: u.id,
      entityLabel: updatedLabels.get(String(u.id)) ?? null,
      actorId: principal.userId,
      detail: 'Updated by CSV import',
    })),
  ];
  await recordActivity(...entries);
  await audit({
    action: 'data.imported',
    orgId: principal.orgId,
    actorId: principal.userId,
    req,
    meta: {
      resource,
      rows: result.total,
      created: result.created,
      updated: result.updated,
      skipped: result.skipped,
      failed: result.failed,
      duplicates: body.duplicates,
    },
  });
  return result;
}
