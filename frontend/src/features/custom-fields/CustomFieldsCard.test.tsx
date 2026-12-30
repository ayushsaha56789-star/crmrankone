import type { CustomFieldDTO, MeResponse, Permission } from '@rankone/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/menu';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth-store';
import { customFieldKeys } from './api';
import { CustomFieldsCard } from './CustomFieldsCard';

const now = new Date().toISOString();
const base = { required: false, helpText: null, showInList: false, createdAt: now, updatedAt: now };
const fields: CustomFieldDTO[] = [
  {
    ...base,
    id: 'a'.repeat(24),
    resource: 'leads',
    key: 'tier',
    label: 'Tier',
    type: 'select',
    options: [{ key: 'gold', label: 'Gold', color: '#f59e0b' }],
    order: 0,
  },
  {
    ...base,
    id: 'b'.repeat(24),
    resource: 'leads',
    key: 'budget',
    label: 'Budget',
    type: 'number',
    options: [],
    order: 1,
  },
  {
    ...base,
    id: 'c'.repeat(24),
    resource: 'companies',
    key: 'renewal',
    label: 'Renewal',
    type: 'date',
    options: [],
    order: 0,
  },
];

function signIn(permissions: Permission[]) {
  act(() =>
    useAuth.setState({
      me: { organization: { currency: 'USD' }, permissions } as unknown as MeResponse,
      status: 'authenticated',
    }),
  );
}

function renderCard(ui: ReactNode, defs: CustomFieldDTO[] = fields) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(customFieldKeys.all, defs);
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
});

afterEach(() => {
  cleanup();
  act(() => useAuth.getState().clear());
});

describe('<CustomFieldsCard>', () => {
  it('shows each field with its value, read-only without edit rights', () => {
    signIn(['leads:view']);
    renderCard(
      <CustomFieldsCard
        resource="leads"
        values={{ tier: 'gold', budget: 1500 }}
        canEdit={false}
        onSave={vi.fn()}
      />,
    );
    expect(screen.getByText('Tier')).toBeTruthy();
    expect(screen.getByText('Gold')).toBeTruthy();
    expect(screen.getByText('1,500')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Edit / })).toBeNull();
    expect(screen.queryByText('Renewal')).toBeNull(); // another record type's field
  });

  it('edits a value in place: Enter saves the stored shape', async () => {
    signIn(['leads:update']);
    const onSave = vi.fn().mockResolvedValue(undefined);
    renderCard(<CustomFieldsCard resource="leads" values={{ tier: 'gold' }} canEdit onSave={onSave} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Budget' }));
    const input = screen.getByLabelText('Budget');
    fireEvent.change(input, { target: { value: '2500' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(onSave).toHaveBeenCalledWith({ budget: 2500 }));
    await waitFor(() => expect(screen.queryByLabelText('Budget')).toBeNull());
  });

  it('Esc cancels without saving', () => {
    signIn(['leads:update']);
    const onSave = vi.fn();
    renderCard(<CustomFieldsCard resource="leads" values={{ budget: 10 }} canEdit onSave={onSave} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Budget' }));
    const input = screen.getByLabelText('Budget');
    fireEvent.change(input, { target: { value: '99' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('Budget')).toBeNull();
    expect(screen.getByText('10')).toBeTruthy();
  });

  it('shows a server validation error inline and keeps the editor open', async () => {
    signIn(['leads:update']);
    const onSave = vi.fn().mockRejectedValue(
      new ApiError({
        status: 400,
        code: 'VALIDATION_ERROR',
        message: 'Invalid input',
        fields: { 'customFields.budget': ['This number is too large'] },
      }),
    );
    renderCard(<CustomFieldsCard resource="leads" values={{}} canEdit onSave={onSave} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Budget' }));
    const input = screen.getByLabelText('Budget');
    fireEvent.change(input, { target: { value: '5' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(await screen.findByText('This number is too large')).toBeTruthy();
    expect(screen.getByLabelText('Budget')).toBeTruthy();
  });

  it('without fields: admins get a link to settings, everyone else sees nothing', () => {
    signIn(['settings:manage']);
    const admin = renderCard(<CustomFieldsCard resource="contacts" values={{}} canEdit onSave={vi.fn()} />);
    const link = screen.getByRole('link', { name: /Add custom fields/ });
    expect(link.getAttribute('href')).toBe('/settings/fields?resource=contacts');
    admin.unmount();

    signIn(['contacts:manage']);
    const member = renderCard(<CustomFieldsCard resource="contacts" values={{}} canEdit onSave={vi.fn()} />);
    expect(member.container.textContent).toBe('');
  });
});
