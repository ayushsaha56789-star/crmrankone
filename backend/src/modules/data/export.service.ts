import { once } from 'node:events';
import type { Request, Response } from 'express';
import type { Cursor, QueryFilter } from 'mongoose';
import {
  COMPANY_SIZE_LABELS,
  customFieldText,
  DEAL_STATUS_LABELS,
  EXPORT_MAX_ROWS,
  LEAD_SOURCE_LABELS,
  type CompanySize,
  type DataResource,
  type DealStatus,
  type LeadSource,
} from '@rankone/shared';
import { ApiError } from '../../lib/errors.js';
import { zodFieldErrors } from '../../middleware/endpoint.js';
import { audit } from '../audit/audit.service.js';
import type { Principal } from '../auth/principal.js';
import { companyListFilter } from '../companies/companies.service.js';
import { Company } from '../companies/company.model.js';
import { CONTACT_POPULATE } from '../contacts/contact.mapper.js';
import { Contact } from '../contacts/contact.model.js';
import { contactListFilter } from '../contacts/contacts.service.js';
import { fieldsFor } from '../customFields/customFields.service.js';
import { sortFor } from '../customFields/values.js';
import { DEAL_POPULATE } from '../deals/deal.mapper.js';
import { Deal } from '../deals/deal.model.js';
import { dealListFilter } from '../deals/deals.service.js';
import { LEAD_POPULATE } from '../leads/lead.mapper.js';
import { Lead } from '../leads/lead.model.js';
import { leadListFilter } from '../leads/leads.service.js';
import { getOrgSettings } from '../organizations/organizations.service.js';
import { pipelinesById } from '../pipelines/pipelines.service.js';
import { fullName } from '../users/user.mapper.js';
import { CSV_BOM, csvRow } from './csv.js';
import { queryStringToObject, RESOURCE_ACCESS } from './resources.js';

type Row = Record<string, unknown>;
interface Column {
  header: string;
  value: (row: Row) => unknown;
}

const person = (value: unknown) =>
  value && typeof value === 'object' && 'firstName' in value
    ? fullName(value as { firstName: string; lastName?: string | null })
    : null;
const emailOf = (value: unknown) =>
  value && typeof value === 'object' && 'email' in value ? (value as { email: string }).email : null;
const nameOf = (value: unknown) =>
  value && typeof value === 'object' && 'name' in value ? (value as { name: string }).name : null;
const date = (value: unknown) => (value instanceof Date ? value.toISOString() : null);

/**
 * Built-in columns, then one per custom field headed by its label (the import
 * maps it back by label), so an export can be edited and imported again.
 */
async function columnsFor(principal: Principal, resource: DataResource): Promise<Column[]> {
  const builtIn = await builtInColumns(principal, resource);
  const taken = new Set(builtIn.map((c) => c.header.toLowerCase()));
  const custom = (await fieldsFor(principal.orgId, resource)).map((def) => {
    const header = taken.has(def.label.toLowerCase()) ? `${def.label} (custom)` : def.label;
    taken.add(header.toLowerCase());
    return {
      header,
      value: (r: Row) =>
        customFieldText(def, (r.customFields as Record<string, unknown> | undefined)?.[def.key]),
    };
  });
  return [...builtIn, ...custom];
}

// Headers match the import aliases, so an export can be edited and imported back.
async function builtInColumns(principal: Principal, resource: DataResource): Promise<Column[]> {
  if (resource === 'leads') {
    const { leadStatuses } = await getOrgSettings(principal.orgId);
    const statusLabel = new Map(leadStatuses.map((s) => [s.key, s.label]));
    return [
      { header: 'First name', value: (r) => r.firstName },
      { header: 'Last name', value: (r) => r.lastName },
      { header: 'Email', value: (r) => r.email },
      { header: 'Phone', value: (r) => r.phone },
      { header: 'Job title', value: (r) => r.title },
      { header: 'Company', value: (r) => r.companyName },
      { header: 'Website', value: (r) => r.website },
      { header: 'LinkedIn', value: (r) => r.linkedinUrl },
      { header: 'Status', value: (r) => statusLabel.get(String(r.status)) ?? r.status },
      { header: 'Source', value: (r) => LEAD_SOURCE_LABELS[r.source as LeadSource] ?? r.source },
      { header: 'Deal value', value: (r) => r.value },
      { header: 'Score', value: (r) => r.score },
      { header: 'Tags', value: (r) => r.tags },
      { header: 'City', value: (r) => r.city },
      { header: 'Country', value: (r) => r.country },
      { header: 'Owner', value: (r) => person(r.ownerId) },
      { header: 'Owner email', value: (r) => emailOf(r.ownerId) },
      { header: 'Created', value: (r) => date(r.createdAt) },
      { header: 'Last activity', value: (r) => date(r.lastActivityAt) },
      { header: 'Notes', value: (r) => r.description },
    ];
  }
  if (resource === 'companies') {
    return [
      { header: 'Company name', value: (r) => r.name },
      { header: 'Domain', value: (r) => r.domain },
      { header: 'Website', value: (r) => r.website },
      { header: 'LinkedIn', value: (r) => r.linkedinUrl },
      { header: 'Industry', value: (r) => r.industry },
      { header: 'Company size', value: (r) => (r.size ? COMPANY_SIZE_LABELS[r.size as CompanySize] : null) },
      { header: 'Annual revenue', value: (r) => r.annualRevenue },
      { header: 'Phone', value: (r) => r.phone },
      { header: 'Address', value: (r) => r.address },
      { header: 'City', value: (r) => r.city },
      { header: 'Country', value: (r) => r.country },
      { header: 'Tags', value: (r) => r.tags },
      { header: 'Owner', value: (r) => person(r.ownerId) },
      { header: 'Owner email', value: (r) => emailOf(r.ownerId) },
      { header: 'Created', value: (r) => date(r.createdAt) },
      { header: 'Last activity', value: (r) => date(r.lastActivityAt) },
      { header: 'Notes', value: (r) => r.description },
    ];
  }
  if (resource === 'deals') {
    const pipelines = await pipelinesById();
    const pipelineOf = (r: Row) => pipelines.get(String(r.pipelineId));
    const stageLabel = (r: Row) =>
      pipelineOf(r)?.stages.find((s) => s.key === r.stage)?.label ?? (r.stage as string | null);
    const value = (r: Row) => (typeof r.value === 'number' ? r.value : 0);
    const probability = (r: Row) => (typeof r.probability === 'number' ? r.probability : 0);
    return [
      { header: 'Deal', value: (r) => r.title },
      { header: 'Value', value },
      { header: 'Weighted value', value: (r) => Math.round(value(r) * probability(r)) / 100 },
      { header: 'Pipeline', value: (r) => pipelineOf(r)?.name ?? null },
      { header: 'Stage', value: stageLabel },
      { header: 'Status', value: (r) => DEAL_STATUS_LABELS[r.status as DealStatus] ?? r.status },
      { header: 'Probability', value: (r) => `${probability(r)}%` },
      { header: 'Expected close', value: (r) => r.expectedCloseDate },
      { header: 'Closed', value: (r) => date(r.closedAt) },
      { header: 'Lost reason', value: (r) => r.lostReason },
      { header: 'Won reason', value: (r) => r.wonReason },
      { header: 'Company', value: (r) => nameOf(r.companyId) },
      { header: 'Contact', value: (r) => person(r.contactId) },
      { header: 'Contact email', value: (r) => emailOf(r.contactId) },
      { header: 'Lead', value: (r) => person(r.leadId) },
      { header: 'Tags', value: (r) => r.tags },
      { header: 'Owner', value: (r) => person(r.ownerId) },
      { header: 'Owner email', value: (r) => emailOf(r.ownerId) },
      { header: 'Created', value: (r) => date(r.createdAt) },
      { header: 'Last activity', value: (r) => date(r.lastActivityAt) },
      { header: 'Notes', value: (r) => r.description },
    ];
  }
  return [
    { header: 'First name', value: (r) => r.firstName },
    { header: 'Last name', value: (r) => r.lastName },
    { header: 'Email', value: (r) => r.email },
    { header: 'Phone', value: (r) => r.phone },
    { header: 'Mobile', value: (r) => r.mobile },
    { header: 'Job title', value: (r) => r.jobTitle },
    { header: 'Department', value: (r) => r.department },
    { header: 'Company', value: (r) => nameOf(r.companyId) },
    { header: 'LinkedIn', value: (r) => r.linkedinUrl },
    { header: 'City', value: (r) => r.city },
    { header: 'Country', value: (r) => r.country },
    { header: 'Tags', value: (r) => r.tags },
    { header: 'Owner', value: (r) => person(r.ownerId) },
    { header: 'Owner email', value: (r) => emailOf(r.ownerId) },
    { header: 'Created', value: (r) => date(r.createdAt) },
    { header: 'Last activity', value: (r) => date(r.lastActivityAt) },
    { header: 'Notes', value: (r) => r.description },
  ];
}

const USER_REF = 'firstName lastName email';

/** A cursor over the rows the caller's list would show for these filters (scope included). */
async function openCursor(
  principal: Principal,
  resource: DataResource,
  query: Record<string, unknown> & { sortBy: string },
): Promise<Cursor<Row>> {
  const sort = sortFor(query.sortBy);
  const options = { batchSize: 500 };
  if (resource === 'leads') {
    const filter = await leadListFilter(principal, query as never);
    return Lead.find(filter)
      .sort(sort)
      .limit(EXPORT_MAX_ROWS)
      .populate(LEAD_POPULATE)
      .lean<Row[]>()
      .cursor(options) as unknown as Cursor<Row>;
  }
  if (resource === 'companies') {
    const filter = (await companyListFilter(principal, query as never)) as QueryFilter<unknown>;
    return Company.find(filter as never)
      .sort(sort)
      .limit(EXPORT_MAX_ROWS)
      .populate({ path: 'ownerId', select: USER_REF })
      .lean<Row[]>()
      .cursor(options) as unknown as Cursor<Row>;
  }
  if (resource === 'deals') {
    const filter = await dealListFilter(principal, query as never);
    return Deal.find(filter)
      .sort(sort)
      .limit(EXPORT_MAX_ROWS)
      .populate(DEAL_POPULATE)
      .lean<Row[]>()
      .cursor(options) as unknown as Cursor<Row>;
  }
  const filter = await contactListFilter(principal, query as never);
  return Contact.find(filter)
    .sort(sort)
    .limit(EXPORT_MAX_ROWS)
    .populate(CONTACT_POPULATE)
    .lean<Row[]>()
    .cursor(options) as unknown as Cursor<Row>;
}

/**
 * Streams the list as CSV with the same filters and scope as the list itself.
 * Validation happens before any byte is written, so errors are normal JSON.
 */
export async function exportCsv(
  principal: Principal,
  resource: DataResource,
  req: Request,
  res: Response,
): Promise<void> {
  const access = RESOURCE_ACCESS[resource];
  if (!principal.permissions.has(access.export)) throw ApiError.forbidden();

  const params = queryStringToObject(new URL(req.originalUrl, 'http://x').search);
  delete params.page;
  delete params.limit;
  const parsed = access.listQuery.safeParse(params);
  if (!parsed.success) throw ApiError.validation(zodFieldErrors(parsed.error));
  const query = parsed.data as Record<string, unknown> & { sortBy: string };

  const columns = await columnsFor(principal, resource);
  const cursor = await openCursor(principal, resource, query);
  const stamp = new Date().toISOString().slice(0, 10);

  res.status(200);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${resource}-${stamp}.csv"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');

  let count = 0;
  try {
    res.write(CSV_BOM + csvRow(columns.map((c) => c.header)));
    for await (const row of cursor) {
      if (!res.write(csvRow(columns.map((c) => c.value(row))))) await once(res, 'drain');
      count++;
    }
  } finally {
    await cursor.close().catch(() => undefined);
  }
  res.end();

  const { page: _page, limit: _limit, ...filters } = params;
  await audit({
    action: 'data.exported',
    orgId: principal.orgId,
    actorId: principal.userId,
    req,
    meta: { resource, rows: count, filters },
  });
}
