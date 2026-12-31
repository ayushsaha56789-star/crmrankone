import { weightedValue, type ContactRef, type DealDTO, type LeadRef } from '@rankone/shared';
import { toCompanyRef } from '../companies/company.mapper.js';
import type { PipelineDoc } from '../pipelines/pipeline.model.js';
import { fullName, toUserRef } from '../users/user.mapper.js';
import type { DealDoc } from './deal.model.js';

/** A deal with its people and records populated (or null). */
export type PopulatedDeal = Omit<DealDoc, 'ownerId' | 'createdBy' | 'companyId' | 'contactId' | 'leadId'> & {
  ownerId: unknown;
  createdBy: unknown;
  companyId: unknown;
  contactId: unknown;
  leadId: unknown;
};

const USER_REF = 'firstName lastName email';

/** Pass to `.populate()` on any deal query whose results go through toDealDTO. */
export const DEAL_POPULATE = [
  { path: 'ownerId', select: USER_REF },
  { path: 'createdBy', select: USER_REF },
  { path: 'companyId', select: 'name domain' },
  { path: 'contactId', select: 'firstName lastName email' },
  { path: 'leadId', select: 'firstName lastName' },
];

function toPersonRef(value: unknown): { id: string; fullName: string; email: string | null } | null {
  if (!value || typeof value !== 'object' || !('firstName' in value)) return null;
  const p = value as { _id: unknown; firstName: string; lastName?: string | null; email?: string | null };
  return { id: String(p._id), fullName: fullName(p), email: p.email ?? null };
}

export function toLeadRef(value: unknown): LeadRef | null {
  const ref = toPersonRef(value);
  return ref ? { id: ref.id, fullName: ref.fullName } : null;
}

export function toContactRef(value: unknown): ContactRef | null {
  return toPersonRef(value);
}

/** `pipelines` labels the deal's pipeline; a deleted one shows as "Removed pipeline". */
export function toDealDTO(deal: PopulatedDeal, pipelines: Map<string, PipelineDoc>): DealDTO {
  const pipeline = pipelines.get(String(deal.pipelineId));
  return {
    id: String(deal._id),
    title: deal.title,
    value: deal.value ?? 0,
    weightedValue: weightedValue(deal.value ?? 0, deal.probability ?? 0),
    pipeline: { id: String(deal.pipelineId), name: pipeline?.name ?? 'Removed pipeline' },
    stage: deal.stage,
    status: deal.status,
    probability: deal.probability ?? 0,
    customProbability: Boolean(deal.customProbability),
    expectedCloseDate: deal.expectedCloseDate ?? null,
    closedAt: deal.closedAt ? deal.closedAt.toISOString() : null,
    lostReason: deal.lostReason ?? null,
    wonReason: deal.wonReason ?? null,
    closeNote: deal.closeNote ?? null,
    lead: toLeadRef(deal.leadId),
    company: toCompanyRef(deal.companyId),
    contact: toContactRef(deal.contactId),
    owner: toUserRef(deal.ownerId),
    tags: deal.tags ?? [],
    description: deal.description ?? null,
    customFields: { ...(deal.customFields ?? {}) },
    rank: deal.rank,
    stageEnteredAt: (deal.stageEnteredAt ?? deal.createdAt).toISOString(),
    lastActivityAt: deal.lastActivityAt ? deal.lastActivityAt.toISOString() : null,
    createdBy: toUserRef(deal.createdBy),
    createdAt: deal.createdAt.toISOString(),
    updatedAt: deal.updatedAt.toISOString(),
  };
}
