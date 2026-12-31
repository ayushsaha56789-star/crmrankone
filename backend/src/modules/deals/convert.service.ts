import type { z } from 'zod';
import type { CompanyRef, ContactRef, leadConvertSchema, LeadConvertResult } from '@rankone/shared';
import { ApiError } from '../../lib/errors.js';
import { escapeRegex } from '../../lib/http.js';
import { and, companyScope, contactScope, leadScope } from '../access/scope.js';
import { recordActivity } from '../activity/activity.service.js';
import type { Principal } from '../auth/principal.js';
import { createCompany } from '../companies/companies.service.js';
import { Company, type CompanyDoc } from '../companies/company.model.js';
import { createContact } from '../contacts/contacts.service.js';
import { Contact, type ContactDoc } from '../contacts/contact.model.js';
import { getLead, updateLead } from '../leads/leads.service.js';
import { Lead, type LeadDoc } from '../leads/lead.model.js';
import { getOrgSettings } from '../organizations/organizations.service.js';
import { fullName } from '../users/user.mapper.js';
import { checkNewDeal, createDeal } from './deals.service.js';

type LeadConvert = z.output<typeof leadConvertSchema>;

/**
 * Re-labels another record's validation errors (e.g. a required company field
 * the lead can't fill) so the person knows which part of the conversion failed.
 */
async function explained<T>(what: 'company' | 'contact', run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof ApiError && err.code === 'VALIDATION_ERROR') {
      const noun = what === 'company' ? 'company' : 'contact';
      const fields = Object.keys(err.fields ?? {}).filter((f) => f !== '_form');
      const detail = fields.some((f) => f.startsWith('customFields.'))
        ? `New ${noun === 'company' ? 'companies' : 'contacts'} need custom fields this lead doesn't have.`
        : `The lead's details don't make a valid ${noun}.`;
      throw ApiError.validation({
        [what === 'company' ? 'createCompany' : 'createContact']: [
          `${detail} Create the ${noun} first, or convert without it.`,
        ],
      });
    }
    throw err;
  }
}

/** The lead's company record: linked already, found by name, or created from its company name. */
async function companyFor(
  principal: Principal,
  lead: LeadDoc,
  create: boolean,
): Promise<{ ref: CompanyRef | null; created: boolean }> {
  if (lead.companyId) {
    const linked = await Company.findById(lead.companyId).select('name domain').lean();
    if (linked)
      return {
        ref: { id: String(linked._id), name: linked.name, domain: linked.domain ?? null },
        created: false,
      };
  }
  if (!create || !lead.companyName) return { ref: null, created: false };
  const existing = await Company.findOne(
    and<CompanyDoc>(
      { name: new RegExp(`^${escapeRegex(lead.companyName)}$`, 'i') },
      await companyScope<CompanyDoc>(principal),
    ),
  )
    .select('name domain')
    .lean();
  if (existing) {
    return {
      ref: { id: String(existing._id), name: existing.name, domain: existing.domain ?? null },
      created: false,
    };
  }
  try {
    const company = await explained('company', () =>
      createCompany(principal, { name: lead.companyName!, website: lead.website ?? null }),
    );
    return { ref: { id: company.id, name: company.name, domain: company.domain }, created: true };
  } catch (err) {
    // Same website as a company the caller can't see: link nothing rather than fail.
    if (err instanceof ApiError && err.code === 'CONFLICT') {
      const company = await explained('company', () =>
        createCompany(principal, { name: lead.companyName!, website: null }),
      );
      return { ref: { id: company.id, name: company.name, domain: company.domain }, created: true };
    }
    throw err;
  }
}

/** A contact for the lead's person: the visible one with the same email, or a new one. */
async function contactFor(
  principal: Principal,
  lead: LeadDoc,
  companyId: string | null,
): Promise<{ ref: ContactRef; created: boolean }> {
  if (lead.email) {
    const sameEmail = await Contact.findOne({ email: lead.email }).select('_id').lean();
    if (sameEmail) {
      const visible = await Contact.findOne(
        and<ContactDoc>({ _id: sameEmail._id }, await contactScope<ContactDoc>(principal)),
      )
        .select('firstName lastName email')
        .lean();
      if (!visible) {
        throw ApiError.conflict(
          "A contact with this lead's email already exists, but it isn't one you can see. Convert without creating a contact.",
          { field: 'createContact' },
        );
      }
      return {
        ref: { id: String(visible._id), fullName: fullName(visible), email: visible.email },
        created: false,
      };
    }
  }
  const contact = await explained('contact', () =>
    createContact(principal, {
      firstName: lead.firstName,
      lastName: lead.lastName,
      email: lead.email,
      phone: lead.phone,
      jobTitle: lead.title,
      linkedinUrl: lead.linkedinUrl,
      companyId,
      city: lead.city,
      country: lead.country,
      tags: lead.tags,
    }),
  );
  return { ref: { id: contact.id, fullName: contact.fullName, email: contact.email }, created: true };
}

/**
 * Turns a qualified lead into a deal: links (or creates) the company and the
 * contact, creates the deal linked to all three, then moves the lead to a
 * "won" status. The deal and the lead status are checked before anything is
 * written; a company or contact the lead can't fill fails with a clear message.
 */
export async function convertLead(
  principal: Principal,
  leadId: string,
  input: LeadConvert,
): Promise<LeadConvertResult> {
  if (input.createCompany && !principal.permissions.has('companies:manage')) {
    throw ApiError.forbidden("Your role can't create companies. Convert without creating one.");
  }
  if (input.createContact && !principal.permissions.has('contacts:manage')) {
    throw ApiError.forbidden("Your role can't create contacts. Convert without creating one.");
  }
  const lead = await Lead.findOne(and<LeadDoc>({ _id: leadId }, await leadScope<LeadDoc>(principal))).lean();
  if (!lead) throw ApiError.notFound('Lead');

  const { leadStatuses } = await getOrgSettings(principal.orgId);
  if (input.leadStatus && !leadStatuses.some((s) => s.key === input.leadStatus)) {
    throw ApiError.validation({ leadStatus: ['Unknown status'] });
  }
  const leadStatus = input.leadStatus ?? leadStatuses.find((s) => s.category === 'won')?.key ?? null;
  await checkNewDeal(principal, input.deal);

  const company = await companyFor(principal, lead, input.createCompany);
  const contact = input.createContact ? await contactFor(principal, lead, company.ref?.id ?? null) : null;

  const deal = await createDeal(principal, {
    ...input.deal,
    leadId: String(lead._id),
    companyId: company.ref?.id ?? null,
    contactId: contact?.ref.id ?? null,
    tags: lead.tags,
  });

  // The lead keeps its history; it points at the company and moves to "converted".
  const leadPatch: Record<string, unknown> = {};
  if (company.ref && String(lead.companyId ?? '') !== company.ref.id) leadPatch.companyId = company.ref.id;
  if (leadStatus && leadStatus !== lead.status) leadPatch.status = leadStatus;
  if (Object.keys(leadPatch).length) await updateLead(principal, String(lead._id), leadPatch);

  await recordActivity({
    type: 'lead.converted',
    entityType: 'lead',
    entityId: lead._id,
    entityLabel: fullName(lead),
    actorId: principal.userId,
    detail: deal.title,
    changes: { deal: { from: null, to: deal.id } },
  });

  return {
    lead: await getLead(principal, String(lead._id)),
    deal,
    company: company.ref,
    contact: contact?.ref ?? null,
    createdCompany: company.created,
    createdContact: contact?.created ?? false,
  };
}
