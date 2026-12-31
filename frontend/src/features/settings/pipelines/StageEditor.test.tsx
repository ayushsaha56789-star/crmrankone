import { DEFAULT_DEAL_STAGES } from '@rankone/shared';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { useState } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { toStageDrafts, validatePipelineDraft, type PipelineFormErrors, type StageDraft } from './drafts';
import { StageEditor } from './StageEditor';

const reserved = new Set(DEFAULT_DEAL_STAGES.map((s) => s.key));
let latest: StageDraft[] = [];

function Harness({
  initial,
  errors = { byStage: {} },
}: {
  initial?: StageDraft[];
  errors?: PipelineFormErrors;
}) {
  const [stages, setStages] = useState(() => initial ?? toStageDrafts(DEFAULT_DEAL_STAGES));
  const onChange = (next: StageDraft[]) => {
    latest = next;
    setStages(next);
  };
  return <StageEditor stages={stages} reserved={reserved} errors={errors} onChange={onChange} />;
}

const input = (name: string | RegExp) => screen.getByRole('textbox', { name }) as HTMLInputElement;

beforeAll(() => {
  MotionGlobalConfig.skipAnimations = true;
});
afterEach(cleanup);

describe('StageEditor', () => {
  it('lists the stages with their win chance and rot days', () => {
    render(<Harness />);
    const names = screen.getAllByRole('textbox', { name: /^Name of stage/ }) as HTMLInputElement[];
    expect(names.map((i) => i.value)).toEqual(DEFAULT_DEAL_STAGES.map((s) => s.label));
    expect(input(/Win probability for Negotiation/).value).toBe('75');
    expect(input(/before deals in Verbal commit/).value).toBe('5');
    expect(screen.getByText('5 of 20 stages')).toBeTruthy();
  });

  it('adds a stage with a key from its name, and keeps numbers numeric', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Add stage' }));
    fireEvent.change(input('Name of stage 6'), { target: { value: 'Contract sent' } });
    fireEvent.change(input(/Win probability for Contract sent/), { target: { value: '9x5' } });
    expect(latest.at(-1)).toMatchObject({
      key: 'contract_sent',
      label: 'Contract sent',
      probability: '95',
      isNew: true,
    });
    expect(validatePipelineDraft('Sales', latest).ok).toBe(true);
  });

  it('removes stages but always keeps one', () => {
    render(<Harness />);
    for (const label of ['Qualified', 'Discovery', 'Proposal sent', 'Negotiation']) {
      fireEvent.click(screen.getByRole('button', { name: `Remove ${label}` }));
    }
    expect(latest.map((s) => s.key)).toEqual(['commitment']);
    expect((screen.getByRole('button', { name: 'Remove Verbal commit' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it('shows errors on the row they belong to, and for the whole list', () => {
    const drafts = toStageDrafts(DEFAULT_DEAL_STAGES);
    const errors: PipelineFormErrors = {
      stages: 'Use at most 20 stages',
      byStage: { [drafts[2]!.uid]: { probability: 'Use 0 to 100' } },
    };
    render(<Harness initial={drafts} errors={errors} />);
    const alerts = screen.getAllByRole('alert').map((a) => a.textContent);
    expect(alerts).toEqual(['Use 0 to 100', 'Use at most 20 stages']);
    expect(input(/Win probability for Proposal sent/).getAttribute('aria-invalid')).toBe('true');
    expect(input('Name of stage 3').getAttribute('aria-describedby')).toBe(`stage-${drafts[2]!.uid}-error`);
  });
});
