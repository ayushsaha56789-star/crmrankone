import { Types } from 'mongoose';
import type { DashboardSummary, LeadSource } from '@rankone/shared';
import { listActivity } from '../activity/activity.service.js';
import type { Principal } from '../auth/principal.js';
import { toLeadDTO, type PopulatedLead } from '../leads/lead.mapper.js';
import { Lead } from '../leads/lead.model.js';
import { leadScope } from '../leads/leads.service.js';
import { getOrgSettings } from '../organizations/organizations.service.js';
import { teamScopeUserIds } from '../teams/teams.service.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const TREND_DAYS = 30;

interface Facets {
  total: { n: number }[];
  newThisWeek: { n: number }[];
  newLastWeek: { n: number }[];
  byStatus: { _id: string; count: number; value: number }[];
  bySource: { _id: LeadSource; count: number }[];
  trend: { _id: string; count: number }[];
}

function dayKey(date: Date, timeZone: string): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export async function dashboardSummary(principal: Principal): Promise<DashboardSummary> {
  const [settings, scope] = await Promise.all([getOrgSettings(principal.orgId), leadScope(principal)]);
  const now = Date.now();
  const weekAgo = new Date(now - 7 * DAY_MS);
  const twoWeeksAgo = new Date(now - 14 * DAY_MS);
  const trendStart = new Date(now - (TREND_DAYS - 1) * DAY_MS);
  trendStart.setUTCHours(0, 0, 0, 0);
  const timeZone = settings.timezone || 'UTC';

  const [facets] = await Lead.aggregate<Facets>([
    { $match: scope },
    {
      $facet: {
        total: [{ $count: 'n' }],
        newThisWeek: [{ $match: { createdAt: { $gte: weekAgo } } }, { $count: 'n' }],
        newLastWeek: [{ $match: { createdAt: { $gte: twoWeeksAgo, $lt: weekAgo } } }, { $count: 'n' }],
        byStatus: [
          { $group: { _id: '$status', count: { $sum: 1 }, value: { $sum: { $ifNull: ['$value', 0] } } } },
        ],
        bySource: [{ $group: { _id: '$source', count: { $sum: 1 } } }, { $sort: { count: -1 } }],
        trend: [
          { $match: { createdAt: { $gte: trendStart } } },
          {
            $group: {
              _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: timeZone } },
              count: { $sum: 1 },
            },
          },
        ],
      },
    },
  ]);

  const statusTotals = new Map((facets?.byStatus ?? []).map((s) => [s._id, s]));
  const openKeys = settings.leadStatuses.filter((s) => s.category === 'open').map((s) => s.key);
  const wonKeys = new Set(settings.leadStatuses.filter((s) => s.category === 'won').map((s) => s.key));
  const total = facets?.total[0]?.n ?? 0;
  const converted = [...statusTotals.values()]
    .filter((s) => wonKeys.has(s._id))
    .reduce((sum, s) => sum + s.count, 0);
  const openPipelineValue = openKeys.reduce((sum, key) => sum + (statusTotals.get(key)?.value ?? 0), 0);

  const trendCounts = new Map((facets?.trend ?? []).map((t) => [t._id, t.count]));
  const trend = Array.from({ length: TREND_DAYS }, (_, i) => {
    const date = dayKey(new Date(now - (TREND_DAYS - 1 - i) * DAY_MS), timeZone);
    return { date, count: trendCounts.get(date) ?? 0 };
  });

  const activityFilter =
    principal.dataScope === 'org'
      ? {}
      : {
          actorId: {
            $in:
              principal.dataScope === 'team'
                ? await teamScopeUserIds(principal)
                : [new Types.ObjectId(principal.userId)],
          },
        };

  const [topLeads, recentActivity] = await Promise.all([
    Lead.find({ $and: [scope, { status: { $in: openKeys } }] })
      .sort({ score: -1, value: -1, createdAt: -1 })
      .limit(5)
      .populate('ownerId', 'firstName lastName email')
      .populate('createdBy', 'firstName lastName email')
      .lean<PopulatedLead[]>(),
    listActivity(activityFilter, 8),
  ]);

  return {
    totals: {
      leads: total,
      newThisWeek: facets?.newThisWeek[0]?.n ?? 0,
      newLastWeek: facets?.newLastWeek[0]?.n ?? 0,
      openPipelineValue,
      converted,
      conversionRate: total ? converted / total : 0,
    },
    byStatus: settings.leadStatuses.map((s) => ({
      status: s.key,
      count: statusTotals.get(s.key)?.count ?? 0,
      value: statusTotals.get(s.key)?.value ?? 0,
    })),
    bySource: (facets?.bySource ?? []).map((s) => ({ source: s._id, count: s.count })),
    trend,
    topLeads: topLeads.map(toLeadDTO),
    recentActivity,
  };
}
