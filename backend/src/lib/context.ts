import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Per-request context carried through every await via AsyncLocalStorage.
 * The tenant plugin reads `orgId` from here, so a query can never run
 * against the wrong workspace even if a service forgets to filter.
 */
export interface RequestContext {
  requestId: string;
  orgId?: string;
  userId?: string;
  /** Only set by runAsSystem(): lets trusted code read or write across tenants. */
  bypassTenant?: boolean;
}

const storage = new AsyncLocalStorage<RequestContext>();

export function getContext(): RequestContext | undefined {
  return storage.getStore();
}

export function runWithContext<T>(ctx: RequestContext, fn: () => T): T {
  return storage.run(ctx, fn);
}

/*
 * Both helpers below AWAIT `fn` inside the context. That matters: Mongoose
 * queries are lazy thenables, so `runAsSystem(() => User.exists(...))` would
 * otherwise execute the query after the context has already been left.
 */

/** Run `fn` scoped to one workspace (e.g. after accepting an invite, in jobs, in tests). */
export function runInTenant<T>(orgId: string, fn: () => T | PromiseLike<T>, userId?: string): Promise<T> {
  const current = storage.getStore();
  return storage.run(
    {
      requestId: current?.requestId ?? 'internal',
      orgId,
      ...(userId ? { userId } : {}),
      bypassTenant: false,
    },
    async () => await fn(),
  );
}

/**
 * Run `fn` without tenant scoping. Use only for genuinely cross-tenant work:
 * login lookups by email, token lookups, platform-admin tooling, migrations.
 */
export function runAsSystem<T>(fn: () => T | PromiseLike<T>): Promise<T> {
  const current = storage.getStore();
  return storage.run(
    { requestId: current?.requestId ?? 'system', bypassTenant: true },
    async () => await fn(),
  );
}
