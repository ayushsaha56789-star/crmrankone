import { PLAN_CATALOG, type Plan, type PlanFeature, type PlanLimits } from '@rankone/shared';
import { ApiError } from './errors.js';

const FEATURE_LABELS: Record<PlanFeature, string> = {
  customRoles: 'Custom roles',
  teams: 'Teams',
  dataImport: 'Data import',
  emailCampaigns: 'Email campaigns',
  integrations: 'Integrations',
  aiAssist: 'AI assist',
};

export function planLimits(plan: Plan): PlanLimits {
  return PLAN_CATALOG[plan].limits;
}

export function assertFeature(plan: Plan, feature: PlanFeature): void {
  if (!planLimits(plan).features[feature]) {
    throw ApiError.featureNotInPlan(
      `${FEATURE_LABELS[feature]} isn't included in the ${PLAN_CATALOG[plan].name} plan.`,
      {
        feature,
        plan,
      },
    );
  }
}

type CountedLimit = 'maxUsers' | 'maxLeads' | 'maxCustomRoles' | 'maxCustomFields' | 'maxPipelines';

export function assertWithinLimit(
  plan: Plan,
  key: CountedLimit,
  current: number,
  adding: number,
  noun: string,
): void {
  const limit = planLimits(plan)[key];
  if (limit !== null && current + adding > limit) {
    throw ApiError.limitReached(`Your ${PLAN_CATALOG[plan].name} plan includes up to ${limit} ${noun}.`, {
      resource: key,
      limit,
      current,
      plan,
    });
  }
}
