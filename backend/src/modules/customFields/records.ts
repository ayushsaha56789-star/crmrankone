import type { Model } from 'mongoose';
import type { DataResource } from '@rankone/shared';
import { Company } from '../companies/company.model.js';
import { Contact } from '../contacts/contact.model.js';
import { Deal } from '../deals/deal.model.js';
import { Lead } from '../leads/lead.model.js';

/** The record collection a resource's custom field values live on. */
export function recordModel(resource: DataResource): Model<Record<string, unknown>> {
  const model =
    resource === 'leads' ? Lead : resource === 'companies' ? Company : resource === 'deals' ? Deal : Contact;
  return model as unknown as Model<Record<string, unknown>>;
}

/** Where a field's values are stored on records. `key` is always validated against the key pattern. */
export const valuePath = (key: string) => `customFields.${key}`;
