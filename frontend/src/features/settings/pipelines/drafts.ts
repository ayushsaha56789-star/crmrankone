import {
  CUSTOM_FIELD_OPTION_COLORS,
  DEAL_REASON_MAX_LENGTH,
  pipelineUpdateSchema,
  type DealStageDef,
} from '@rankone/shared';

/*
 * Editing state for a pipeline's stages and the workspace's win/loss reasons,
 * kept apart from the components so the rules (keys, dirty checks, error
 * mapping) are easy to test.
 */

// ── Stages ─────────────────────────────────────────────────────────────────

export interface StageDraft {
  uid: string;
  /** Deals refer to a stage by key, so existing stages keep theirs. New ones derive it from the label. */
  key: string;
  label: string;
  /** As typed, so a half-typed number isn't lost. */
  probability: string;
  color: string;
  /** Days without activity before an open deal rots. '' = never. */
  rotDays: string;
  isNew: boolean;
}

export type StageField = 'key' | 'label' | 'probability' | 'color' | 'rotDays';

export interface PipelineFormErrors {
  name?: string;
  /** About the list as a whole (too many stages, duplicate keys). */
  stages?: string;
  byStage: Record<string, Partial<Record<StageField, string>>>;
}

export const NO_ERRORS: PipelineFormErrors = { byStage: {} };

export const hasErrors = (e: PipelineFormErrors) =>
  Boolean(e.name || e.stages || Object.keys(e.byStage).length);

let uidCounter = 0;
export const draftUid = () => `d${++uidCounter}`;

export function toStageDrafts(stages: readonly DealStageDef[]): StageDraft[] {
  return stages.map((s) => ({
    uid: draftUid(),
    key: s.key,
    label: s.label,
    probability: String(s.probability),
    color: s.color,
    rotDays: s.rotDays === null ? '' : String(s.rotDays),
    isNew: false,
  }));
}

const KEY_MAX = 32;

/** "Proposal sent" → "proposal_sent" (the shape stageKeySchema accepts). */
export function slugifyStageKey(label: string): string {
  const slug = label
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, KEY_MAX)
    .replace(/_+$/, '');
  return slug || 'stage';
}

/** The label's slug, suffixed (`_2`, `_3`…) until nothing in `taken` uses it. */
export function uniqueStageKey(label: string, taken: ReadonlySet<string>): string {
  const base = slugifyStageKey(label);
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const suffix = `_${n}`;
    const candidate = `${base.slice(0, KEY_MAX - suffix.length)}${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/**
 * Re-derives the keys of new stages from their labels, in list order, so they
 * stay unique. `reserved` holds every key the saved pipeline has: a new stage
 * never takes over a removed stage's key (its closed deals would silently move
 * into the new stage).
 */
export function withDerivedKeys(drafts: readonly StageDraft[], reserved: ReadonlySet<string>): StageDraft[] {
  const taken = new Set(reserved);
  for (const d of drafts) if (!d.isNew) taken.add(d.key);
  return drafts.map((d) => {
    if (!d.isNew) return d;
    const key = uniqueStageKey(d.label, taken);
    taken.add(key);
    return key === d.key ? d : { ...d, key };
  });
}

/** The first palette colour no stage uses yet (cycling once all are taken). */
export function nextStageColor(drafts: readonly Pick<StageDraft, 'color'>[]): string {
  const used = new Set(drafts.map((d) => d.color.toLowerCase()));
  return (
    CUSTOM_FIELD_OPTION_COLORS.find((c) => !used.has(c)) ??
    CUSTOM_FIELD_OPTION_COLORS[drafts.length % CUSTOM_FIELD_OPTION_COLORS.length]!
  );
}

/** A stage to append: a little likelier to win than the last one, and a fresh colour. */
export function newStageDraft(drafts: readonly StageDraft[], reserved: ReadonlySet<string>): StageDraft {
  const last = drafts[drafts.length - 1];
  const lastProbability = last ? Number(last.probability) : NaN;
  const probability = Number.isFinite(lastProbability) ? Math.min(100, Math.round(lastProbability) + 5) : 10;
  const draft: StageDraft = {
    uid: draftUid(),
    key: '',
    label: 'New stage',
    probability: String(probability),
    color: nextStageColor(drafts),
    rotDays: last?.rotDays ?? '',
    isNew: true,
  };
  return withDerivedKeys([...drafts, draft], reserved).at(-1)!;
}

/** What a draft sends. Blank or non-numeric input becomes NaN so validation reports it. */
export function stagePayload(d: StageDraft) {
  const probability = d.probability.trim();
  const rotDays = d.rotDays.trim();
  return {
    key: d.key,
    label: d.label.trim(),
    probability: probability === '' ? Number.NaN : Number(probability),
    color: d.color,
    rotDays: rotDays === '' ? null : Number(rotDays),
  };
}

export function stagesChanged(drafts: readonly StageDraft[], saved: readonly DealStageDef[]): boolean {
  if (drafts.length !== saved.length) return true;
  return drafts.some((d, i) => {
    const s = saved[i]!;
    const p = stagePayload(d);
    return (
      p.key !== s.key ||
      p.label !== s.label ||
      p.probability !== s.probability ||
      p.color.toLowerCase() !== s.color.toLowerCase() ||
      p.rotDays !== s.rotDays
    );
  });
}

/** Saved stages that the drafts no longer have. */
export function removedStages(drafts: readonly StageDraft[], saved: readonly DealStageDef[]): DealStageDef[] {
  const kept = new Set(drafts.map((d) => d.key));
  return saved.filter((s) => !kept.has(s.key));
}

/** Existing stages whose probability is being changed (open deals following them pick it up). */
export function probabilityChanges(drafts: readonly StageDraft[], saved: readonly DealStageDef[]): number {
  const before = new Map(saved.map((s) => [s.key, s.probability]));
  return drafts.filter((d) => {
    const was = before.get(d.key);
    return !d.isNew && was !== undefined && stagePayload(d).probability !== was;
  }).length;
}

const STAGE_FIELDS = new Set<string>(['key', 'label', 'probability', 'color', 'rotDays']);

function addStageError(
  errors: PipelineFormErrors,
  drafts: readonly StageDraft[],
  index: number,
  field: string,
  message: string,
) {
  const uid = drafts[index]?.uid;
  if (!uid || !STAGE_FIELDS.has(field)) {
    errors.stages ??= message;
    return;
  }
  const row = (errors.byStage[uid] ??= {});
  row[field as StageField] ??= message;
}

/** Same name twice is legal for the API but confusing on the board. */
function duplicateLabels(drafts: readonly StageDraft[], errors: PipelineFormErrors) {
  const seen = new Set<string>();
  drafts.forEach((d, i) => {
    const label = d.label.trim().toLowerCase();
    if (!label) return;
    if (seen.has(label)) addStageError(errors, drafts, i, 'label', 'Another stage has this name');
    seen.add(label);
  });
}

export type PipelineDraftResult =
  { ok: true; name: string; stages: DealStageDef[] } | { ok: false; errors: PipelineFormErrors };

/** Checks the draft against the shared schema, with errors keyed by stage row. */
export function validatePipelineDraft(name: string, drafts: readonly StageDraft[]): PipelineDraftResult {
  const parsed = pipelineUpdateSchema.safeParse({ name, stages: drafts.map(stagePayload) });
  const errors: PipelineFormErrors = { byStage: {} };
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const [first, index, field] = issue.path;
      if (first === 'name') errors.name ??= issue.message;
      else if (first === 'stages' && typeof index === 'number') {
        addStageError(errors, drafts, index, String(field ?? ''), issue.message);
      } else if (first === 'stages') errors.stages ??= issue.message;
      else errors.stages ??= issue.message;
    }
  }
  duplicateLabels(drafts, errors);
  if (hasErrors(errors) || !parsed.success) return { ok: false, errors };
  return { ok: true, name: parsed.data.name!, stages: parsed.data.stages! };
}

/** A VALIDATION_ERROR's fields ("stages.2.probability", "name", …) as form errors. */
export function serverPipelineErrors(
  fields: Record<string, string[]>,
  drafts: readonly StageDraft[],
): PipelineFormErrors {
  const errors: PipelineFormErrors = { byStage: {} };
  for (const [path, messages] of Object.entries(fields)) {
    const message = messages[0];
    if (!message) continue;
    const [first, index, field] = path.split('.');
    if (first === 'name') errors.name ??= message;
    else if (first === 'stages' && index !== undefined && /^\d+$/.test(index)) {
      addStageError(errors, drafts, Number(index), field ?? '', message);
    } else errors.stages ??= message;
  }
  return errors;
}

// ── Win / loss reasons ─────────────────────────────────────────────────────

export interface ReasonDraft {
  uid: string;
  text: string;
}

export const toReasonDrafts = (list: readonly string[]): ReasonDraft[] =>
  list.map((text) => ({ uid: draftUid(), text }));

/** What gets saved: trimmed, blanks dropped. */
export const cleanReasons = (drafts: readonly ReasonDraft[]): string[] =>
  drafts.map((d) => d.text.trim()).filter(Boolean);

export const sameReasons = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((v, i) => v === b[i]);

/** Problems per row: too long, invalid characters, or a repeat (ignoring case) of an earlier row. */
export function reasonErrors(drafts: readonly ReasonDraft[]): Record<string, string> {
  const out: Record<string, string> = {};
  const seen = new Set<string>();
  for (const d of drafts) {
    const text = d.text.trim();
    if (!text) continue;
    if (text.length > DEAL_REASON_MAX_LENGTH) out[d.uid] = `Use at most ${DEAL_REASON_MAX_LENGTH} characters`;
    else if (/[<>]/.test(text)) out[d.uid] = 'Contains invalid characters';
    else if (seen.has(text.toLowerCase())) out[d.uid] = 'Already in the list';
    seen.add(text.toLowerCase());
  }
  return out;
}
