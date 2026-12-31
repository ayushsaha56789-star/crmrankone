import { Types } from 'mongoose';
import type { DashboardSummary, DealDashboard, LeadSource } from '@rankone/shared';
import { addDays, dateKey, localDate, monthKeys, periodAt, shiftMonths } from '../../lib/periods.js';
import { dealScope, leadScope } from '../access/scope.js';
import { listActivity } from '../activity/activity.service.js';
import type { Principal } from '../auth/principal.js';
import { LEAD_POPULATE, toLeadDTO, type PopulatedLead } from '../leads/lead.mapper.js';
import { Lead } from '../leads/lead.model.js';
import { DEAL_POPULATE, toDealDTO, type PopulatedDeal } from '../deals/deal.mapper.js';
import { Deal, type DealDoc } from '../deals/deal.model.js';
import { getOrgSettings } from '../organizations/organizations.service.js';
import { pipelinesById } from '../pipelines/pipelines.service.js';
import { teamScopeUserIds } from '../teams/teams.service.js';
import { toUserRef } from '../users/user.mapper.js';
import { User } from '../users/user.model.js';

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
      .populate(LEAD_POPULATE)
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

// ── Deals ──────────────────────────────────────────────────────────────────

interface DealFacets {
  open: { n: number; value: number; weighted: number }[];
  wonThisMonth: { n: number; value: number }[];
  wonLastMonth: { n: number; value: number }[];
  closed90: { _id: 'won' | 'lost'; n: number; value: number; cycleMs: number }[];
  forecast: { _id: string; n: number; value: number; weighted: number }[];
  overdue: { n: number }[];
  wonTrend: { _id: string; n: number; value: number }[];
  lostReasons: { _id: string | null; n: number; value: number }[];
  leaderboard: { _id: Types.ObjectId; n: number; value: number }[];
  stages: { _id: string; n: number; value: number; weighted: number }[];
}

const weighted = { $divide: [{ $multiply: ['$value', '$probability'] }, 100] };
const cents = (n: number) => Math.round(n * 100) / 100;

/** Deal widgets for the dashboard: pipeline, forecast, wins, losses. Only deals in the caller's scope. */
export async function dealDashboard(principal: Principal): Promise<DealDashboard> {
  const [settings, scope, pipelines] = await Promise.all([
    getOrgSettings(principal.orgId),
    dealScope<DealDoc>(principal),
    pipelinesById(),
  ]);
  const timeZone = settings.timezone || 'UTC';
  const now = new Date();
  const thisMonth = periodAt('month', now, timeZone);
  const lastMonth = periodAt('month', now, timeZone, -1);
  const trendStart = periodAt('month', now, timeZone, -5);
  const since90 = new Date(now.getTime() - 90 * DAY_MS);
  const today = localDate(now, timeZone);
  const todayKey = dateKey(today);
  const monthStart = { ...today, day: 1 };
  const forecastMonths = monthKeys(monthStart, 6);
  const trendMonths = monthKeys(shiftMonths(monthStart, -5), 6);
  const forecastEnd = `${monthKeys(shiftMonths(monthStart, 6), 1)[0]}-01`;
  const defaultPipeline = [...pipelines.values()].find((p) => p.isDefault) ?? [...pipelines.values()][0];

  const [facets] = await Deal.aggregate<DealFacets>([
    { $match: scope },
    {
      $facet: {
        open: [
          { $match: { status: 'open' } },
          { $group: { _id: null, n: { $sum: 1 }, value: { $sum: '$value' }, weighted: { $sum: weighted } } },
        ],
        wonThisMonth: [
          { $match: { status: 'won', closedAt: { $gte: thisMonth.start, $lt: thisMonth.end } } },
          { $group: { _id: null, n: { $sum: 1 }, value: { $sum: '$value' } } },
        ],
        wonLastMonth: [
          { $match: { status: 'won', closedAt: { $gte: lastMonth.start, $lt: lastMonth.end } } },
          { $group: { _id: null, n: { $sum: 1 }, value: { $sum: '$value' } } },
        ],
        closed90: [
          { $match: { status: { $in: ['won', 'lost'] }, closedAt: { $gte: since90 } } },
          {
            $group: {
              _id: '$status',
              n: { $sum: 1 },
              value: { $sum: '$value' },
              cycleMs: { $avg: { $subtract: ['$closedAt', '$createdAt'] } },
            },
          },
        ],
        forecast: [
          {
            $match: {
              status: 'open',
              expectedCloseDate: { $gte: `${forecastMonths[0]}-01`, $lt: forecastEnd },
            },
          },
          {
            $group: {
              _id: { $substrBytes: ['$expectedCloseDate', 0, 7] },
              n: { $sum: 1 },
              value: { $sum: '$value' },
              weighted: { $sum: weighted },
            },
          },
        ],
        overdue: [
          { $match: { status: 'open', expectedCloseDate: { $type: 'string', $lt: todayKey } } },
          { $count: 'n' },
        ],
        wonTrend: [
          { $match: { status: 'won', closedAt: { $gte: trendStart.start, $lt: thisMonth.end } } },
          {
            $group: {
              _id: { $dateToString: { format: '%Y-%m', date: '$closedAt', timezone: timeZone } },
              n: { $sum: 1 },
              value: { $sum: '$value' },
            },
          },
        ],
        lostReasons: [
          { $match: { status: 'lost', closedAt: { $gte: since90 } } },
          { $group: { _id: '$lostReason', n: { $sum: 1 }, value: { $sum: '$value' } } },
          { $sort: { n: -1, value: -1 } },
          { $limit: 8 },
        ],
        leaderboard: [
          {
            $match: {
              status: 'won',
              ownerId: { $type: 'objectId' },
              closedAt: { $gte: thisMonth.start, $lt: thisMonth.end },
            },
          },
          { $group: { _id: '$ownerId', n: { $sum: 1 }, value: { $sum: '$value' } } },
          { $sort: { value: -1, n: -1 } },
          { $limit: 5 },
        ],
        stages: defaultPipeline
          ? [
              { $match: { status: 'open', pipelineId: defaultPipeline._id } },
              {
                $group: {
                  _id: '$stage',
                  n: { $sum: 1 },
                  value: { $sum: '$value' },
                  weighted: { $sum: weighted },
                },
              },
            ]
          : [{ $match: { _id: null } }],
      },
    },
  ]);

  // Rotting: no activity for longer than the deal's stage allows.
  const rottingRules = [...pipelines.values()].flatMap((p) =>
    p.stages
      .filter((s) => s.rotDays)
      .map((s) => {
        const cutoff = new Date(now.getTime() - (s.rotDays ?? 0) * DAY_MS);
        return {
          pipelineId: p._id,
          stage: s.key,
          $or: [
            { lastActivityAt: { $lt: cutoff } },
            { lastActivityAt: null, stageEnteredAt: { $lt: cutoff } },
          ],
        };
      }),
  );
  const soonKey = dateKey(addDays(today, 14));
  const [rotting, closingSoon, leaders] = await Promise.all([
    rottingRules.length
      ? Deal.countDocuments({ $and: [scope, { status: 'open' }, { $or: rottingRules }] })
      : Promise.resolve(0),
    Deal.find({
      $and: [scope, { status: 'open', expectedCloseDate: { $type: 'string', $lte: soonKey } }],
    })
      .sort({ expectedCloseDate: 1, value: -1 })
      .limit(6)
      .populate(DEAL_POPULATE)
      .lean<PopulatedDeal[]>(),
    User.find({ _id: { $in: (facets?.leaderboard ?? []).map((l) => l._id) } })
      .select('firstName lastName email')
      .lean(),
  ]);

  const won90 = facets?.closed90.find((c) => c._id === 'won');
  const lost90 = facets?.closed90.find((c) => c._id === 'lost');
  const closedCount = (won90?.n ?? 0) + (lost90?.n ?? 0);
  const byMonth = <T extends { _id: string }>(rows: T[] | undefined) =>
    new Map((rows ?? []).map((r) => [r._id, r]));
  const forecast = byMonth(facets?.forecast);
  const trend = byMonth(facets?.wonTrend);
  const stageTotals = byMonth(facets?.stages);
  const leaderById = new Map(leaders.map((u) => [String(u._id), u]));

  return {
    totals: {
      openCount: facets?.open[0]?.n ?? 0,
      openValue: facets?.open[0]?.value ?? 0,
      weightedValue: cents(facets?.open[0]?.weighted ?? 0),
      wonThisMonth: facets?.wonThisMonth[0]?.value ?? 0,
      wonThisMonthCount: facets?.wonThisMonth[0]?.n ?? 0,
      wonLastMonth: facets?.wonLastMonth[0]?.value ?? 0,
      wonLastMonthCount: facets?.wonLastMonth[0]?.n ?? 0,
      winRate: closedCount ? (won90?.n ?? 0) / closedCount : null,
      avgWonValue: won90?.n ? cents(won90.value / won90.n) : null,
      avgCycleDays: won90?.n ? Math.round((won90.cycleMs ?? 0) / DAY_MS) : null,
      rotting,
      overdue: facets?.overdue[0]?.n ?? 0,
    },
    pipeline: defaultPipeline
      ? {
          id: String(defaultPipeline._id),
          name: defaultPipeline.name,
          stages: defaultPipeline.stages.map((s) => ({
            key: s.key,
            label: s.label,
            probability: s.probability,
            color: s.color,
            rotDays: s.rotDays ?? null,
            count: stageTotals.get(s.key)?.n ?? 0,
            value: stageTotals.get(s.key)?.value ?? 0,
            weightedValue: cents(stageTotals.get(s.key)?.weighted ?? 0),
          })),
        }
      : null,
    forecast: forecastMonths.map((month) => ({
      month,
      count: forecast.get(month)?.n ?? 0,
      value: forecast.get(month)?.value ?? 0,
      weightedValue: cents(forecast.get(month)?.weighted ?? 0),
    })),
    wonTrend: trendMonths.map((month) => ({
      month,
      count: trend.get(month)?.n ?? 0,
      value: trend.get(month)?.value ?? 0,
    })),
    lostReasons: (facets?.lostReasons ?? []).map((r) => ({
      reason: r._id ?? 'No reason given',
      count: r.n,
      value: r.value,
    })),
    closingSoon: closingSoon.map((d) => toDealDTO(d, pipelines)),
    leaderboard: (facets?.leaderboard ?? []).flatMap((l) => {
      const user = toUserRef(leaderById.get(String(l._id)));
      return user ? [{ user, wonValue: l.value, wonCount: l.n }] : [];
    }),
  };
}
