import type { GoalDTO, MeResponse, Permission } from '@rankone/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/menu';
import { useAuth } from '@/lib/auth-store';
import { goalKeys } from './api';
import { GoalsCard } from './GoalsCard';
import { GoalsPage } from './GoalsPage';

const now = new Date().toISOString();
const me = { id: 'u'.repeat(24), fullName: 'Mia Me', email: 'mia@x.test' };

function goal(over: Partial<GoalDTO> & Pick<GoalDTO, 'id' | 'name'>): GoalDTO {
  return {
    metric: 'won_value',
    target: 100_000,
    period: 'month',
    startDate: null,
    endDate: null,
    assignee: { type: 'workspace', id: null, label: 'Everyone at Acme' },
    pipeline: null,
    progress: {
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      current: 40_000,
      ratio: 0.4,
      elapsed: 0.6,
      status: 'behind',
      series: [
        { date: '2026-12-01', value: 0 },
        { date: '2026-12-02', value: 40_000 },
      ],
      previous: { startDate: '2026-11-01', endDate: '2026-11-30', current: 20_000, ratio: 0.2 },
    },
    createdBy: me,
    canEdit: true,
    createdAt: now,
    updatedAt: now,
    ...over,
  };
}

const goals: GoalDTO[] = [
  goal({ id: 'a'.repeat(24), name: 'Monthly revenue' }),
  goal({
    id: 'b'.repeat(24),
    name: 'My calls',
    metric: 'completed_tasks',
    target: 20,
    assignee: { type: 'user', id: me.id, label: me.fullName },
    canEdit: false,
    progress: {
      ...goal({ id: 'x', name: 'x' }).progress,
      current: 20,
      ratio: 1,
      status: 'achieved',
      previous: null,
    },
  }),
];

function signIn(permissions: Permission[]) {
  act(() =>
    useAuth.setState({
      me: {
        user: { id: me.id, fullName: me.fullName, email: me.email },
        organization: { name: 'Acme', currency: 'USD' },
        permissions,
        dataScope: 'own',
      } as unknown as MeResponse,
      status: 'authenticated',
    }),
  );
}

function renderWith(ui: React.ReactNode, data: GoalDTO[] = goals) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(goalKeys.all, data);
  return render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <MemoryRouter>{ui}</MemoryRouter>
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

describe('<GoalsPage>', () => {
  it('shows each goal with its progress, status and last period', () => {
    signIn([]);
    renderWith(<GoalsPage />);
    const revenue = screen.getByText('Monthly revenue').closest('.group') as HTMLElement;
    expect(within(revenue).getByText('Behind')).toBeTruthy();
    expect(within(revenue).getByText('40%')).toBeTruthy();
    expect(within(revenue).getByText('Last month')).toBeTruthy();
    expect(within(revenue).getByRole('button', { name: /Actions for Monthly revenue/ })).toBeTruthy();

    const calls = screen.getByText('My calls').closest('.group') as HTMLElement;
    expect(within(calls).getAllByText('Achieved').length).toBeGreaterThan(0);
    // Not editable: no actions menu.
    expect(within(calls).queryByRole('button', { name: /Actions for/ })).toBeNull();
    // Both kinds are present, so the group tabs show.
    expect(screen.getByRole('tab', { name: /Workspace/ })).toBeTruthy();
  });

  it('filters by who the goal is for', async () => {
    signIn([]);
    renderWith(<GoalsPage />);
    fireEvent.click(screen.getByRole('tab', { name: /People/ }));
    // The previous grid animates out first.
    await waitFor(() => expect(screen.queryByText('Monthly revenue')).toBeNull());
    expect(screen.getByText('My calls')).toBeTruthy();
  });

  it('only offers "you" as the assignee without goals:manage', () => {
    signIn([]);
    renderWith(<GoalsPage />);
    fireEvent.click(screen.getByRole('button', { name: 'New goal' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('you can set goals for yourself', { exact: false })).toBeTruthy();
    expect(
      within(dialog)
        .getByRole('radio', { name: /Revenue won/ })
        .getAttribute('aria-checked'),
    ).toBe('true');
    expect((within(dialog).getByLabelText('Name') as HTMLInputElement).value).toBe('Monthly revenue won');
    fireEvent.click(within(dialog).getByRole('radio', { name: /Leads created/ }));
    expect((within(dialog).getByLabelText('Name') as HTMLInputElement).value).toBe('Monthly leads created');
  });

  it('invites setting a first goal when there are none', () => {
    signIn([]);
    renderWith(<GoalsPage />, []);
    expect(screen.getByText('No goals yet')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Set your first goal' })).toBeTruthy();
  });
});

describe('<GoalsCard>', () => {
  it('puts the user’s own goals first', () => {
    signIn([]);
    renderWith(<GoalsCard />);
    const items = screen.getAllByRole('listitem').map((li) => li.textContent ?? '');
    expect(items[0]).toMatch(/My calls/);
    expect(items[1]).toMatch(/Monthly revenue/);
  });
});
