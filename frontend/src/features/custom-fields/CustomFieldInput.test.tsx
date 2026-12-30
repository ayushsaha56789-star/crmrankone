import type { CustomFieldDTO, MeResponse } from '@rankone/shared';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { useAuth } from '@/lib/auth-store';
import { CustomFieldInput } from './CustomFieldInput';

const now = new Date().toISOString();
const field = (over: Partial<CustomFieldDTO>): CustomFieldDTO => ({
  id: 'f'.repeat(24),
  resource: 'leads',
  key: 'field',
  label: 'Field',
  type: 'text',
  options: [],
  required: false,
  helpText: null,
  showInList: false,
  order: 0,
  createdAt: now,
  updatedAt: now,
  ...over,
});

beforeAll(() => {
  MotionGlobalConfig.skipAnimations = true;
  Reflect.deleteProperty(Element.prototype, 'animate');
  act(() =>
    useAuth.setState({
      me: { organization: { currency: 'EUR' }, permissions: [] } as unknown as MeResponse,
      status: 'authenticated',
    }),
  );
});

afterEach(cleanup);

describe('<CustomFieldInput>', () => {
  it('text: reports typed text, and null once cleared', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <CustomFieldInput
        field={field({ type: 'text' })}
        id="t"
        aria-label="Nickname"
        value={null}
        onChange={onChange}
      />,
    );
    const input = screen.getByLabelText('Nickname');
    fireEvent.change(input, { target: { value: 'Ace' } });
    expect(onChange).toHaveBeenLastCalledWith('Ace');
    rerender(
      <CustomFieldInput
        field={field({ type: 'text' })}
        id="t"
        aria-label="Nickname"
        value="Ace"
        onChange={onChange}
      />,
    );
    fireEvent.change(input, { target: { value: '' } });
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it('currency: a numeric input that shows the workspace currency and reports numbers', () => {
    const onChange = vi.fn();
    render(
      <CustomFieldInput
        field={field({ type: 'currency', key: 'budget' })}
        id="b"
        aria-label="Budget"
        value={1200}
        onChange={onChange}
      />,
    );
    const input = screen.getByLabelText('Budget') as HTMLInputElement;
    expect(input.type).toBe('number');
    expect(input.value).toBe('1200');
    expect(screen.getByText('EUR')).toBeTruthy();
    expect(input.getAttribute('aria-describedby')).toContain('b-currency');
    fireEvent.change(input, { target: { value: '99.5' } });
    expect(onChange).toHaveBeenLastCalledWith(99.5);
  });

  it('date, email, url and phone use the matching input types', () => {
    const types = { date: 'date', email: 'email', url: 'url', phone: 'tel' } as const;
    for (const [type, expected] of Object.entries(types)) {
      render(
        <CustomFieldInput
          field={field({ type: type as CustomFieldDTO['type'] })}
          aria-label={type}
          value={null}
          onChange={() => {}}
        />,
      );
      expect((screen.getByLabelText(type) as HTMLInputElement).type).toBe(expected);
    }
  });

  it('checkbox: a switch that reports true/false', () => {
    const onChange = vi.fn();
    render(
      <CustomFieldInput
        field={field({ type: 'checkbox' })}
        aria-label="Newsletter"
        value={null}
        onChange={onChange}
      />,
    );
    const toggle = screen.getByRole('switch', { name: 'Newsletter' });
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(toggle);
    expect(onChange).toHaveBeenLastCalledWith(true);
  });

  it('select and multi-select: triggers name the field and show the chosen options', () => {
    const options = [
      { key: 'gold', label: 'Gold', color: '#f59e0b' },
      { key: 'silver', label: 'Silver', color: '#64748b' },
    ];
    render(
      <>
        <CustomFieldInput
          field={field({ type: 'select', label: 'Tier', options })}
          id="tier"
          value="gold"
          onChange={() => {}}
        />
        <CustomFieldInput
          field={field({ type: 'multiselect', label: 'Metals', options })}
          id="metals"
          value={['gold', 'silver']}
          onChange={() => {}}
        />
        <CustomFieldInput
          field={field({ type: 'select', label: 'Empty', options })}
          id="empty"
          value={null}
          invalid
          onChange={() => {}}
        />
      </>,
    );
    expect(screen.getByRole('button', { name: 'Tier: Gold' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Metals: Gold, Silver' })).toBeTruthy();
    const empty = screen.getByRole('button', { name: 'Empty: none' });
    expect(empty.textContent).toContain('Choose…');
    expect(empty.getAttribute('aria-invalid')).toBe('true');
    expect(empty.getAttribute('aria-haspopup')).toBe('menu');
  });
});
