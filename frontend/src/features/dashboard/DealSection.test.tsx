import {
  DEFAULT_DEAL_STAGES,
  type DealDashboard,
  type DealDTO,
  type MeResponse,
  type Permission,
} from '@rankone/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/menu';
import { dashboardKeys, pipelineKeys } from '@/features/deals/api';
import { goalKeys } from '@/features/goals/api';
import { useAuth } from '@/lib/auth-store';
import { localDayKey } from './chart-style';
import { DealSection, isDealDashboardEmpty } from './DealSection';

const now = new Date().toISOString();
const pipelineId = 'p'.repeat(24);
const owner = { id: 'u'.repeat(24), fullName: 'Sam Lee', email: 'sam@x.test' };

function deal(id: string, title: string, expectedCloseDate: string): DealDTO {
  return {
    id,
    title,
    value: 12_000,
    weightedValue: 6_000,
    pipeline: { id: pipelineId, name: 'Sales pipeline' },
    stage: 'proposal',
    status: 'open',
    probability: 50,
    customProbability: false,
    expectedCloseDate,
    closedAt: null,
    lostReason: null,
    wonReason: null,
    closeNote: null,
    lead: null,
    company: { id: 'c'.repeat(24), name: 'Globex', domain: null },
    contact: null,
    owner,
    tags: [],
    description: null,
    customFields: {},
    rank: 0,
    stageEnteredAt: now,
    lastActivityAt: now,
    createdBy: owner,
    createdAt: now,
    updatedAt: now,
  };
}

const lastWeek = localDayKey(new Date(Date.now() - 7 * 86_400_000));
const nextWeek = localDayKey(new Date(Date.now() + 7 * 86_400_000));

const dashboard: DealDashboard = {
  totals: {
    openCount: 3,
    openValue: 36_000,
    weightedValue: 18_000,
    wonThisMonth: 20_000,
    wonThisMonthCount: 2,
    wonLastMonth: 10_000,
    wonLastMonthCount: 1,
    winRate: 0.6,
    avgWonValue: 10_000,
    avgCycleDays: 21.4,
    rotting: 1,
    overdue: 1,
  },
  pipeline: {
    id: pipelineId,
    name: 'Sales pipeline',
    stages: DEFAULT_DEAL_STAGES.map((s, i) => ({
      ...s,
      count: i === 2 ? 3 : 0,
      value: i === 2 ? 36_000 : 0,
      weightedValue: i === 2 ? 18_000 : 0,
    })),
  },
  forecast: [{ month: '2027-01', count: 3, value: 36_000, weightedValue: 18_000 }],
  wonTrend: [{ month: '2026-12', count: 2, value: 20_000 }],
  lostReasons: [{ reason: 'Chose a competitor', count: 2, value: 30_000 }],
  closingSoon: [
    deal('d'.repeat(24), 'Globex pilot', lastWeek),
    deal('e'.repeat(24), 'Globex rollout', nextWeek),
  ],
  leaderboard: [{ user: owner, wonValue: 20_000, wonCount: 2 }],
};

function renderSection(data: DealDashboard, permissions: Permission[] = ['deals:view']) {
  act(() =>
    useAuth.setState({
      me: {
        user: { id: owner.id },
        organization: { currency: 'USD' },
        permissions,
        dataScope: 'org',
      } as unknown as MeResponse,
      status: 'authenticated',
    }),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(dashboardKeys.deals, data);
  client.setQueryData(pipelineKeys.all, []);
  client.setQueryData(goalKeys.all, []);
  return render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <MemoryRouter>
          <DealSection />
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

beforeAll(() => {
  MotionGlobalConfig.skipAnimations = true;
  Reflect.deleteProperty(Element.prototype, 'animate');
  vi.spyOn(globalThis, 'fetch').mockImplementation(
    async () => new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } }),
  );
});

afterEach(() => {
  cleanup();
  act(() => useAuth.getState().clear());
});

describe('<DealSection>', () => {
  it('shows the KPIs, pipeline, closing deals, losses and the leaderboard', () => {
    renderSection(dashboard);
    for (const text of ['Deal pipeline', 'Weighted forecast', 'Won this month', 'Win rate']) {
      expect(screen.getByText(text)).toBeTruthy();
    }
    expect(screen.getByText('Proposal sent')).toBeTruthy();
    expect(screen.getByText('21 days')).toBeTruthy();
    expect(screen.getByText('7 days overdue')).toBeTruthy();
    expect(screen.getByText('In 7 days')).toBeTruthy();
    expect(screen.getByText('Chose a competitor')).toBeTruthy();
    expect(screen.getByText('Sam Lee')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Globex pilot/ }).getAttribute('href')).toBe(
      `/deals/${'d'.repeat(24)}`,
    );
    // No deals:manage, no "New deal".
    expect(screen.queryByRole('button', { name: 'New deal' })).toBeNull();
  });

  it('invites adding a first deal when there is nothing to show', () => {
    const empty: DealDashboard = {
      ...dashboard,
      totals: { ...dashboard.totals, openCount: 0, winRate: null },
      wonTrend: [{ month: '2026-12', count: 0, value: 0 }],
      lostReasons: [],
    };
    expect(isDealDashboardEmpty(empty)).toBe(true);
    renderSection(empty, ['deals:view', 'deals:manage']);
    expect(screen.getByText('Track deals from first call to signed contract')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'New deal' })).toBeTruthy();
  });

  it('renders nothing without deals:view', () => {
    const { container } = renderSection(dashboard, []);
    expect(container.textContent).toBe('');
  });
});
