import type { ZodType } from 'zod';
import {
  companyListQuerySchema,
  contactListQuerySchema,
  dealListQuerySchema,
  leadListQuerySchema,
  type DataResource,
  type Permission,
} from '@rankone/shared';

/** Per list: the permissions for viewing, importing and exporting, and its filter schema. */
export const RESOURCE_ACCESS: Record<
  DataResource,
  { view: Permission; import: Permission | null; export: Permission; listQuery: ZodType }
> = {
  leads: {
    view: 'leads:view',
    import: 'leads:import',
    export: 'leads:export',
    listQuery: leadListQuerySchema,
  },
  companies: {
    view: 'companies:view',
    import: 'companies:import',
    export: 'companies:export',
    listQuery: companyListQuerySchema,
  },
  contacts: {
    view: 'contacts:view',
    import: 'contacts:import',
    export: 'contacts:export',
    listQuery: contactListQuerySchema,
  },
  deals: {
    view: 'deals:view',
    import: null,
    export: 'deals:export',
    listQuery: dealListQuerySchema,
  },
};

/** "status=new,contacted&tag=vip&tag=eu" -> { status: 'new,contacted', tag: ['vip', 'eu'] } */
export function queryStringToObject(query: string): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const [key, value] of new URLSearchParams(query)) {
    const existing = out[key];
    if (existing === undefined) out[key] = value;
    else out[key] = Array.isArray(existing) ? [...existing, value] : [existing, value];
  }
  return out;
}
