import type { Request } from 'express';
import type { Types } from 'mongoose';
import type { z } from 'zod';
import {
  DEFAULT_DEAL_STAGES,
  DEFAULT_PIPELINE_NAME,
  PIPELINE_HARD_LIMIT,
  type DealStageDef,
  type pipelineCreateSchema,
  type PipelineDTO,
  type pipelineUpdateSchema,
} from '@rankone/shared';
import { ApiError } from '../../lib/errors.js';
import { assertWithinLimit } from '../../lib/plan.js';
import { audit } from '../audit/audit.service.js';
import type { Principal } from '../auth/principal.js';
import { Deal } from '../deals/deal.model.js';
import { Pipeline, type PipelineDoc } from './pipeline.model.js';

type PipelineCreate = z.output<typeof pipelineCreateSchema>;
type PipelineUpdate = z.output<typeof pipelineUpdateSchema>;

const isDuplicateKey = (err: unknown) =>
  typeof err === 'object' && err !== null && (err as { code?: number }).code === 11000;

const copyStages = (stages: readonly DealStageDef[]) =>
  stages.map(({ key, label, probability, color, rotDays }) => ({
    key,
    label,
    probability,
    color,
    rotDays: rotDays ?? null,
  }));

export function toPipelineDTO(doc: PipelineDoc, openDeals = 0): PipelineDTO {
  return {
    id: String(doc._id),
    name: doc.name,
    isDefault: doc.isDefault,
    stages: copyStages(doc.stages),
    openDeals,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

/**
 * The workspace's pipelines, default first. A workspace with none (created
 * before deals existed) gets the standard pipeline on first use.
 */
async function allPipelines(): Promise<PipelineDoc[]> {
  const found = await Pipeline.find().sort({ isDefault: -1, createdAt: 1, _id: 1 }).lean();
  if (found.length) return found;
  try {
    await Pipeline.create({
      name: DEFAULT_PIPELINE_NAME,
      stages: copyStages(DEFAULT_DEAL_STAGES),
      isDefault: true,
    });
  } catch (err) {
    // Another request created it first.
    if (!isDuplicateKey(err)) throw err;
  }
  return Pipeline.find().sort({ isDefault: -1, createdAt: 1, _id: 1 }).lean();
}

/** Creates the standard pipeline for a new workspace (runs inside its tenant context). */
export async function seedDefaultPipeline(): Promise<void> {
  await allPipelines();
}

export async function defaultPipeline(): Promise<PipelineDoc> {
  const [first] = await allPipelines();
  if (!first) throw new Error('No pipeline');
  return first;
}

/** A pipeline by id, or the default one. Unknown ids are a validation error on `field`. */
export async function resolvePipeline(id: string | undefined, field = 'pipelineId'): Promise<PipelineDoc> {
  if (!id) return defaultPipeline();
  const pipeline = await Pipeline.findById(id).lean();
  if (!pipeline) throw ApiError.validation({ [field]: ['Choose one of your pipelines'] });
  return pipeline;
}

/** Pipelines by id (for labels on deals). */
export async function pipelinesById(): Promise<Map<string, PipelineDoc>> {
  return new Map((await allPipelines()).map((p) => [String(p._id), p]));
}

export function stageOf(pipeline: PipelineDoc, key: string): DealStageDef | undefined {
  return pipeline.stages.find((s) => s.key === key);
}

export function assertStage(pipeline: PipelineDoc, key: string, field = 'stage'): DealStageDef {
  const stage = stageOf(pipeline, key);
  if (!stage) throw ApiError.validation({ [field]: [`Choose a stage of ${pipeline.name}`] });
  return stage;
}

async function openDealCounts(): Promise<Map<string, number>> {
  const rows = await Deal.aggregate<{ _id: Types.ObjectId; n: number }>([
    { $match: { status: 'open' } },
    { $group: { _id: '$pipelineId', n: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r) => [String(r._id), r.n]));
}

export async function listPipelines(): Promise<PipelineDTO[]> {
  const [pipelines, counts] = await Promise.all([allPipelines(), openDealCounts()]);
  return pipelines.map((p) => toPipelineDTO(p, counts.get(String(p._id)) ?? 0));
}

async function getDTO(id: string | Types.ObjectId): Promise<PipelineDTO> {
  const pipeline = await Pipeline.findById(id).lean();
  if (!pipeline) throw ApiError.notFound('Pipeline');
  const open = await Deal.countDocuments({ pipelineId: pipeline._id, status: 'open' });
  return toPipelineDTO(pipeline, open);
}

export async function createPipeline(
  principal: Principal,
  input: PipelineCreate,
  req: Request,
): Promise<PipelineDTO> {
  const count = (await allPipelines()).length;
  assertWithinLimit(principal.plan, 'maxPipelines', count, 1, 'pipelines');
  if (count >= PIPELINE_HARD_LIMIT) {
    throw ApiError.conflict(`A workspace can have up to ${PIPELINE_HARD_LIMIT} pipelines.`);
  }
  const pipeline = await Pipeline.create({
    name: input.name,
    stages: copyStages(input.stages ?? DEFAULT_DEAL_STAGES),
    isDefault: false,
    createdBy: principal.userId,
  });
  await audit({
    action: 'pipeline.created',
    orgId: principal.orgId,
    actorId: principal.userId,
    req,
    meta: { pipelineId: pipeline.id, name: pipeline.name },
  });
  return getDTO(pipeline._id);
}

export async function updatePipeline(
  principal: Principal,
  id: string,
  input: PipelineUpdate,
  req: Request,
): Promise<PipelineDTO> {
  const pipeline = await Pipeline.findById(id);
  if (!pipeline) throw ApiError.notFound('Pipeline');

  const probabilityChanges: { key: string; probability: number }[] = [];
  if (input.stages) {
    const kept = new Set(input.stages.map((s) => s.key));
    const removed = pipeline.stages.filter((s) => !kept.has(s.key));
    if (removed.length) {
      // Closed deals keep the stage they closed in; open ones must be moved first.
      const inUse = await Deal.aggregate<{ _id: string; count: number }>([
        { $match: { pipelineId: pipeline._id, status: 'open', stage: { $in: removed.map((s) => s.key) } } },
        { $group: { _id: '$stage', count: { $sum: 1 } } },
      ]);
      if (inUse.length) {
        const labels = inUse.map((u) => removed.find((s) => s.key === u._id)?.label ?? u._id);
        const total = inUse.reduce((sum, u) => sum + u.count, 0);
        throw ApiError.conflict(
          `Move the ${total} open ${total === 1 ? 'deal' : 'deals'} out of ${labels
            .map((l) => `“${l}”`)
            .join(', ')} before removing it.`,
          { stages: inUse },
        );
      }
    }
    for (const stage of input.stages) {
      const before = pipeline.stages.find((s) => s.key === stage.key);
      if (before && before.probability !== stage.probability) {
        probabilityChanges.push({ key: stage.key, probability: stage.probability });
      }
    }
    pipeline.set('stages', copyStages(input.stages));
  }
  if (input.name !== undefined) pipeline.name = input.name;
  await pipeline.save();

  // Open deals that follow their stage's probability pick up the new one.
  await Promise.all(
    probabilityChanges.map(({ key, probability }) =>
      Deal.updateMany(
        { pipelineId: pipeline._id, stage: key, status: 'open', customProbability: false },
        { $set: { probability } },
        { timestamps: false },
      ),
    ),
  );

  if (input.isDefault && !pipeline.isDefault) {
    await Pipeline.updateMany(
      { isDefault: true, _id: { $ne: pipeline._id } },
      { $set: { isDefault: false } },
    );
    await Pipeline.updateOne({ _id: pipeline._id }, { $set: { isDefault: true } });
  }

  await audit({
    action: 'pipeline.updated',
    orgId: principal.orgId,
    actorId: principal.userId,
    req,
    meta: { pipelineId: id, changes: Object.keys(input) },
  });
  return getDTO(pipeline._id);
}

export async function deletePipeline(principal: Principal, id: string, req: Request): Promise<void> {
  const pipeline = await Pipeline.findById(id).lean();
  if (!pipeline) throw ApiError.notFound('Pipeline');
  if (pipeline.isDefault) {
    throw ApiError.conflict('Make another pipeline the default before deleting this one.');
  }
  const deals = await Deal.countDocuments({ pipelineId: pipeline._id });
  if (deals) {
    throw ApiError.conflict(
      `Move or delete the ${deals} ${deals === 1 ? 'deal' : 'deals'} in “${pipeline.name}” first.`,
      { deals },
    );
  }
  await Pipeline.deleteOne({ _id: pipeline._id });
  await audit({
    action: 'pipeline.deleted',
    orgId: principal.orgId,
    actorId: principal.userId,
    req,
    meta: { pipelineId: id, name: pipeline.name },
  });
}
