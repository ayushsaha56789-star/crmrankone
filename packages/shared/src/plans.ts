export const PLANS = ['free', 'professional', 'enterprise'] as const;
export type Plan = (typeof PLANS)[number];

export const PLAN_FEATURES = [
  'customRoles',
  'teams',
  'dataImport',
  'emailCampaigns',
  'integrations',
  'aiAssist',
] as const;
export type PlanFeature = (typeof PLAN_FEATURES)[number];

/** `null` means unlimited (JSON has no Infinity). */
export interface PlanLimits {
  maxUsers: number | null;
  maxLeads: number | null;
  maxCustomRoles: number | null;
  /** Custom fields per record type (leads, companies, contacts). */
  maxCustomFields: number | null;
  /** File storage across the workspace, in megabytes. */
  maxStorageMb: number | null;
  /** Deal pipelines. */
  maxPipelines: number | null;
  aiCreditsMonthly: number | null;
  features: Record<PlanFeature, boolean>;
}

export interface PlanInfo {
  key: Plan;
  name: string;
  tagline: string;
  limits: PlanLimits;
}

export const PLAN_CATALOG: Record<Plan, PlanInfo> = {
  free: {
    key: 'free',
    name: 'Free',
    tagline: 'For a small team getting started',
    limits: {
      maxUsers: 3,
      maxLeads: 1000,
      maxCustomRoles: 0,
      maxCustomFields: 5,
      maxStorageMb: 1024,
      maxPipelines: 1,
      aiCreditsMonthly: 50,
      features: {
        customRoles: false,
        teams: false,
        dataImport: true,
        emailCampaigns: false,
        integrations: false,
        aiAssist: true,
      },
    },
  },
  professional: {
    key: 'professional',
    name: 'Professional',
    tagline: 'For growing sales teams',
    limits: {
      maxUsers: 25,
      maxLeads: 100_000,
      maxCustomRoles: 15,
      maxCustomFields: 50,
      maxStorageMb: 100 * 1024,
      maxPipelines: 10,
      aiCreditsMonthly: 2000,
      features: {
        customRoles: true,
        teams: true,
        dataImport: true,
        emailCampaigns: true,
        integrations: true,
        aiAssist: true,
      },
    },
  },
  enterprise: {
    key: 'enterprise',
    name: 'Enterprise',
    tagline: 'For large teams with advanced needs',
    limits: {
      maxUsers: null,
      maxLeads: null,
      maxCustomRoles: null,
      maxCustomFields: null,
      maxStorageMb: null,
      maxPipelines: null,
      aiCreditsMonthly: null,
      features: {
        customRoles: true,
        teams: true,
        dataImport: true,
        emailCampaigns: true,
        integrations: true,
        aiAssist: true,
      },
    },
  },
};

export function isWithinLimit(limit: number | null, current: number, adding = 1): boolean {
  return limit === null || current + adding <= limit;
}
