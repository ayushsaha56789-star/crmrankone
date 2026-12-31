import { DEFAULT_DEAL_STAGES } from '@rankone/shared';
import { describe, expect, it } from 'vitest';
import {
  cleanReasons,
  newStageDraft,
  probabilityChanges,
  reasonErrors,
  removedStages,
  serverPipelineErrors,
  slugifyStageKey,
  stagesChanged,
  toReasonDrafts,
  toStageDrafts,
  uniqueStageKey,
  validatePipelineDraft,
  withDerivedKeys,
  type StageDraft,
} from './drafts';

const saved = DEFAULT_DEAL_STAGES;
const reserved = new Set(saved.map((s) => s.key));

describe('stage keys', () => {
  it('slugifies labels into the shape the API accepts', () => {
    expect(slugifyStageKey('Proposal sent')).toBe('proposal_sent');
    expect(slugifyStageKey('  Démo / Trial!  ')).toBe('demo_trial');
    expect(slugifyStageKey('🚀')).toBe('stage');
    expect(slugifyStageKey('a'.repeat(40))).toHaveLength(32);
  });

  it('suffixes a key until it is free, within 32 characters', () => {
    expect(uniqueStageKey('Discovery', reserved)).toBe('discovery_2');
    expect(uniqueStageKey('Discovery', new Set([...reserved, 'discovery_2']))).toBe('discovery_3');
    const long = 'x'.repeat(32);
    expect(uniqueStageKey(long, new Set([long]))).toBe(`${'x'.repeat(30)}_2`);
  });

  it('keeps existing keys and derives new ones, never reusing a removed stage’s key', () => {
    const drafts = toStageDrafts(saved).filter((d) => d.key !== 'proposal');
    const added: StageDraft = { ...drafts[0]!, uid: 'n1', key: '', label: 'Proposal', isNew: true };
    const next = withDerivedKeys([...drafts, added], reserved);
    expect(next.slice(0, -1).map((d) => d.key)).toEqual(drafts.map((d) => d.key));
    expect(next.at(-1)!.key).toBe('proposal_2');
  });

  it('appends a stage with a fresh colour and a slightly higher probability', () => {
    const drafts = toStageDrafts(saved);
    const stage = newStageDraft(drafts, reserved);
    expect(stage).toMatchObject({ key: 'new_stage', label: 'New stage', probability: '95', isNew: true });
    expect(drafts.map((d) => d.color)).not.toContain(stage.color);
  });
});

describe('dirty checks', () => {
  it('sees no change in untouched drafts, even with a differently cased colour', () => {
    const drafts = toStageDrafts(saved).map((d) => ({ ...d, color: d.color.toUpperCase() }));
    expect(stagesChanged(drafts, saved)).toBe(false);
  });

  it('notices edits, reorders and removals', () => {
    const drafts = toStageDrafts(saved);
    expect(stagesChanged([drafts[1]!, drafts[0]!, ...drafts.slice(2)], saved)).toBe(true);
    expect(stagesChanged(drafts.slice(1), saved)).toBe(true);
    expect(stagesChanged([{ ...drafts[0]!, rotDays: '' }, ...drafts.slice(1)], saved)).toBe(true);
    expect(removedStages(drafts.slice(1), saved).map((s) => s.key)).toEqual(['qualified']);
    expect(probabilityChanges([{ ...drafts[0]!, probability: '15' }, ...drafts.slice(1)], saved)).toBe(1);
  });
});

describe('validatePipelineDraft', () => {
  it('returns the parsed stages when everything is valid', () => {
    const result = validatePipelineDraft(' Sales ', toStageDrafts(saved));
    expect(result).toEqual({ ok: true, name: 'Sales', stages: saved });
  });

  it('puts each problem on the row and field it belongs to', () => {
    const drafts = toStageDrafts(saved);
    drafts[0] = { ...drafts[0]!, label: ' ' };
    drafts[1] = { ...drafts[1]!, probability: '' };
    drafts[2] = { ...drafts[2]!, probability: '101', rotDays: '0' };
    drafts[3] = { ...drafts[3]!, label: 'discovery' };
    const result = validatePipelineDraft('', drafts);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.name).toBe('Name the pipeline');
    expect(result.errors.byStage[drafts[0]!.uid]).toEqual({ label: 'Name the stage' });
    expect(result.errors.byStage[drafts[1]!.uid]?.probability).toBeDefined();
    expect(result.errors.byStage[drafts[2]!.uid]).toEqual({
      probability: 'Use 0 to 100',
      rotDays: 'Use at least 1 day',
    });
    expect(result.errors.byStage[drafts[3]!.uid]).toEqual({ label: 'Another stage has this name' });
  });

  it('reports list-level problems', () => {
    const result = validatePipelineDraft('Sales', []);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.stages).toBe('Keep at least one stage');
  });

  it('maps server field errors back onto rows', () => {
    const drafts = toStageDrafts(saved);
    const errors = serverPipelineErrors(
      {
        'stages.1.label': ['Contains invalid characters'],
        stages: ['Use at most 20 stages'],
        name: ['Taken'],
      },
      drafts,
    );
    expect(errors).toEqual({
      name: 'Taken',
      stages: 'Use at most 20 stages',
      byStage: { [drafts[1]!.uid]: { label: 'Contains invalid characters' } },
    });
  });
});

describe('reasons', () => {
  it('trims, drops blanks and flags repeats ignoring case', () => {
    const drafts = toReasonDrafts(['Price', ' price ', '', 'Too <slow>', 'x'.repeat(121)]);
    expect(cleanReasons(drafts)).toEqual(['Price', 'price', 'Too <slow>', 'x'.repeat(121)]);
    const errors = reasonErrors(drafts);
    expect(errors).toEqual({
      [drafts[1]!.uid]: 'Already in the list',
      [drafts[3]!.uid]: 'Contains invalid characters',
      [drafts[4]!.uid]: 'Use at most 120 characters',
    });
  });
});
