import { Types, type Aggregate, type PipelineStage, type Query, type Schema } from 'mongoose';
import { getContext } from '../lib/context.js';
import { TenantIsolationError } from '../lib/errors.js';

/**
 * Enforces multi-tenancy in the data layer.
 *
 * - Adds a required, immutable `orgId` to the schema.
 * - Injects `{ orgId }` into every query, update, delete, count and distinct.
 * - Prepends `{ $match: { orgId } }` to every aggregate, and refuses lookups
 *   that could read another tenant's documents.
 * - Stamps `orgId` on new documents and blocks writes into another tenant.
 * - Fails closed: with no tenant in context the operation throws instead of
 *   silently running across all tenants. Use runAsSystem() to opt out explicitly.
 *
 * Never call Model.collection.* directly on tenant models: it bypasses this guard.
 */

const QUERY_HOOKS = [
  'countDocuments',
  'deleteMany',
  'deleteOne',
  'distinct',
  'find',
  'findOne',
  'findOneAndDelete',
  'findOneAndReplace',
  'findOneAndUpdate',
  'replaceOne',
  'updateMany',
  'updateOne',
] as const;

function tenantFor(modelName: string): string | null {
  const ctx = getContext();
  if (ctx?.bypassTenant) return null;
  if (!ctx?.orgId) throw new TenantIsolationError(`No tenant in context for ${modelName} operation`);
  return ctx.orgId;
}

function assertSafeAggregate(stages: readonly PipelineStage[], modelName: string) {
  for (const stage of stages) {
    if ('$facet' in stage) {
      for (const sub of Object.values(stage.$facet)) assertSafeAggregate(sub as PipelineStage[], modelName);
    }
    if ('$unionWith' in stage) {
      throw new TenantIsolationError(`$unionWith is not allowed on tenant model ${modelName}`);
    }
    if ('$lookup' in stage) {
      const lookup = stage.$lookup as { pipeline?: unknown; localField?: unknown };
      // A pipeline lookup without a join key can read any document of the
      // target collection. Allowed only via runAsSystem() with explicit filters.
      if (lookup.pipeline && !lookup.localField) {
        throw new TenantIsolationError(`Uncorrelated $lookup is not allowed on tenant model ${modelName}`);
      }
    }
  }
}

export function tenantPlugin(schema: Schema) {
  schema.add({
    orgId: { type: Types.ObjectId, ref: 'Organization', required: true, immutable: true },
  });

  schema.pre(
    QUERY_HOOKS as unknown as 'find'[],
    { document: false, query: true },
    function (this: Query<unknown, unknown>) {
      const orgId = tenantFor(this.model.modelName);
      // A real ObjectId, not a string: query cursors don't cast conditions added by hooks.
      if (orgId) this.where({ orgId: new Types.ObjectId(orgId) });
    },
  );

  schema.pre('estimatedDocumentCount', function (this: Query<unknown, unknown>) {
    if (tenantFor(this.model.modelName)) {
      throw new TenantIsolationError(
        'estimatedDocumentCount ignores filters; use countDocuments on tenant models',
      );
    }
  });

  schema.pre('aggregate', function (this: Aggregate<unknown>) {
    const modelName = (this as unknown as { _model?: { modelName: string } })._model?.modelName ?? 'unknown';
    const orgId = tenantFor(modelName);
    if (!orgId) return;
    const pipeline = this.pipeline();
    assertSafeAggregate(pipeline, modelName);
    pipeline.unshift({ $match: { orgId: new Types.ObjectId(orgId) } });
  });

  schema.pre('validate', function () {
    const ctx = getContext();
    if (ctx?.bypassTenant) return;
    if (!ctx?.orgId) throw new TenantIsolationError('No tenant in context for document write');
    if (!this.get('orgId')) this.set('orgId', ctx.orgId);
  });

  schema.pre('save', function () {
    const ctx = getContext();
    if (ctx?.bypassTenant) return;
    if (!ctx?.orgId || String(this.get('orgId')) !== ctx.orgId) {
      throw new TenantIsolationError('Cross-tenant write blocked');
    }
  });

  schema.pre('insertMany', function (this: { modelName: string }, docs: unknown) {
    const orgId = tenantFor(this.modelName);
    if (!orgId) return;
    const list = (Array.isArray(docs) ? docs : [docs]) as Record<string, unknown>[];
    for (const doc of list) {
      if (doc.orgId && String(doc.orgId) !== orgId)
        throw new TenantIsolationError('Cross-tenant insert blocked');
      doc.orgId = new Types.ObjectId(orgId);
    }
  });

  schema.pre('bulkWrite', function (this: { modelName: string }) {
    if (tenantFor(this.modelName)) {
      throw new TenantIsolationError('bulkWrite is not tenant-scoped; use updateMany/insertMany instead');
    }
  });
}
