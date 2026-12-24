import type { MeResponse, Permission } from '@rankone/shared';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Can } from '@/components/auth/Can';
import { safeNext } from '@/components/auth/guards';
import { useAuth } from './auth-store';
import { hasAnyPermission, hasPermission } from './permissions';

const me = (permissions: Permission[]) => ({ permissions }) as Pick<MeResponse, 'permissions'>;

describe('permission helpers', () => {
  it('requires every listed permission', () => {
    const user = me(['leads:view', 'leads:create']);
    expect(hasPermission(user, 'leads:view')).toBe(true);
    expect(hasPermission(user, 'leads:view', 'leads:create')).toBe(true);
    expect(hasPermission(user, 'leads:view', 'leads:delete')).toBe(false);
    expect(hasPermission(user)).toBe(true);
  });

  it('denies everything without a user', () => {
    expect(hasPermission(null, 'leads:view')).toBe(false);
    expect(hasAnyPermission(undefined, 'leads:view')).toBe(false);
  });

  it('hasAnyPermission passes with one match', () => {
    expect(hasAnyPermission(me(['roles:manage']), 'members:manage', 'roles:manage')).toBe(true);
    expect(hasAnyPermission(me([]), 'members:manage')).toBe(false);
  });
});

describe('<Can>', () => {
  afterEach(() => {
    cleanup();
    act(() => useAuth.getState().clear());
  });

  it('renders children only with the permission', () => {
    act(() =>
      useAuth.setState({
        me: { permissions: ['leads:view'] } as unknown as MeResponse,
        status: 'authenticated',
      }),
    );
    render(
      <>
        <Can permission="leads:view">
          <span>can-view</span>
        </Can>
        <Can permission="leads:delete" fallback={<span>no-delete</span>}>
          <span>can-delete</span>
        </Can>
      </>,
    );
    expect(screen.queryByText('can-view')).not.toBeNull();
    expect(screen.queryByText('can-delete')).toBeNull();
    expect(screen.queryByText('no-delete')).not.toBeNull();
  });
});

describe('safeNext (open-redirect guard)', () => {
  it('only allows same-site relative paths', () => {
    expect(safeNext('/leads?view=board')).toBe('/leads?view=board');
    expect(safeNext('https://evil.example')).toBe('/dashboard');
    expect(safeNext('//evil.example')).toBe('/dashboard');
    expect(safeNext('/\\evil.example')).toBe('/dashboard');
    expect(safeNext(null)).toBe('/dashboard');
  });
});
