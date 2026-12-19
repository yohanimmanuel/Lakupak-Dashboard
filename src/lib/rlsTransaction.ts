import { AsyncLocalStorage } from 'async_hooks';
import type { Prisma, PrismaClient } from './prisma-generated';
import { recordRlsGucBind, recordRlsQuery, recordRlsTransaction } from './rlsDiagnostics';

export type DbSecurityContext = {
  userId?: number | null;
  principalType?: 'dashboard' | 'marketplace' | 'sales';
  bypassRls?: boolean;
  storefrontDistributorId?: number | null;
  ip?: string;
  userAgent?: string;
  requestHeaders?: Record<string, string>;
  skipRateLimit?: boolean;
};

export type RlsTxOptions = {
  maxWait?: number;
  timeout?: number;
  isolationLevel?: Prisma.TransactionIsolationLevel;
};

type RlsSqlClient = Pick<PrismaClient, '$executeRaw'> | Pick<Prisma.TransactionClient, '$executeRaw'>;

const rlsTxDepth = new AsyncLocalStorage<number>();
const rlsTxClient = new AsyncLocalStorage<Prisma.TransactionClient>();

export function getRlsTxDepth(): number {
  return rlsTxDepth.getStore() ?? 0;
}

export function getRlsTxClient(): Prisma.TransactionClient | undefined {
  return rlsTxClient.getStore();
}

export function getRlsTxOptions(overrides?: RlsTxOptions): {
  maxWait: number;
  timeout: number;
  isolationLevel?: Prisma.TransactionIsolationLevel;
} {
  const maxWaitRaw = Number.parseInt(process.env.DB_RLS_TX_MAX_WAIT_MS || '20000', 10);
  const timeoutRaw = Number.parseInt(process.env.DB_RLS_TX_TIMEOUT_MS || '120000', 10);
  const maxWait =
    overrides?.maxWait != null && Number.isFinite(overrides.maxWait) && overrides.maxWait >= 5_000
      ? overrides.maxWait
      : Number.isFinite(maxWaitRaw) && maxWaitRaw >= 5_000
        ? maxWaitRaw
        : 20_000;
  // Order create/edit under laku_app regularly exceeds 20s; never allow a short budget.
  const timeoutCandidate =
    overrides?.timeout != null && Number.isFinite(overrides.timeout)
      ? overrides.timeout
      : Number.isFinite(timeoutRaw)
        ? timeoutRaw
        : 120_000;
  // Floor at 120s so callers cannot accidentally shrink the interactive TX window.
  const timeout = Math.max(120_000, timeoutCandidate);
  return {
    maxWait,
    timeout,
    ...(overrides?.isolationLevel ? { isolationLevel: overrides.isolationLevel } : {}),
  };
}

/** True when DATABASE_URL login role looks like laku_app. */
export function isLakuAppDatabaseUrl(url = process.env.DATABASE_URL || ''): boolean {
  return /\/\/([^:@/]*laku_app[^:@/]*)[:@]/i.test(url);
}

/**
 * Bind app.* GUCs whenever the runtime role is subject to RLS.
 * Prefer explicit DB_APPLY_RLS_GUC=true; also auto-enable for laku_app URLs so
 * a partial Vercel cutover (role switched, flag forgotten) does not blank reads.
 */
export function isRlsGucEnabled(): boolean {
  if (process.env.DB_APPLY_RLS_GUC === 'true') return true;
  if (process.env.DB_APPLY_RLS_GUC === 'false') return false;
  return isLakuAppDatabaseUrl();
}

/**
 * SEC-12: refuse contradictory RLS env (flag off on laku_app in prod; flag on without role hint in prod).
 * Safe to call at module load.
 */
export function assertRlsConfigConsistency(): void {
  if ((globalThis as { __lakuRlsConfigChecked?: boolean }).__lakuRlsConfigChecked) return;
  (globalThis as { __lakuRlsConfigChecked?: boolean }).__lakuRlsConfigChecked = true;

  const flag = process.env.DB_APPLY_RLS_GUC;
  const onLakuApp = isLakuAppDatabaseUrl();
  const isProd = process.env.NODE_ENV === 'production';

  if (isProd && onLakuApp && flag === 'false') {
    throw new Error(
      '[RLS] DATABASE_URL uses laku_app but DB_APPLY_RLS_GUC=false — tenant GUCs would never bind. Set DB_APPLY_RLS_GUC=true or use a privileged URL for rollback.',
    );
  }

  if (isProd && flag === 'true' && !onLakuApp) {
    console.warn(
      '[RLS] DB_APPLY_RLS_GUC=true but DATABASE_URL does not look like laku_app. GUC binding runs; ensure the live role is not BYPASSRLS/SUPERUSER (/api/health).',
    );
  }
}

export function shouldBindRlsGuc(context: DbSecurityContext | undefined): boolean {
  return isRlsGucEnabled() && context != null;
}

export async function applyDbRlsGuc(
  client: RlsSqlClient,
  context: DbSecurityContext | undefined,
): Promise<void> {
  if (!isRlsGucEnabled()) return;
  const userId =
    context?.userId != null && Number.isInteger(context.userId) && context.userId > 0
      ? String(context.userId)
      : '';
  const principalType = context?.principalType ?? '';
  const bypass = context?.bypassRls ? 'on' : '';
  await client.$executeRaw`
    SELECT
      set_config('app.user_id', ${userId}, true),
      set_config('app.principal_type', ${principalType}, true),
      set_config('app.bypass_rls', ${bypass}, true)
  `;
  recordRlsGucBind();
}

function prismaModelDelegateKey(model: string): string {
  return model.charAt(0).toLowerCase() + model.slice(1);
}

export function runOnRlsTxClient<T>(
  tx: Prisma.TransactionClient,
  operation: string,
  model: string | undefined,
  args: unknown,
  query: (args: unknown) => Promise<T>,
): Promise<T> {
  if (model) {
    const delegate = (tx as unknown as Record<string, unknown>)[prismaModelDelegateKey(model)] as
      | Record<string, (opArgs: unknown) => Promise<T>>
      | undefined;
    const method = delegate?.[operation];
    if (typeof method === 'function') {
      return method.call(delegate, args);
    }
  }
  const raw = (tx as unknown as Record<string, unknown>)[operation] as
    | ((opArgs: unknown) => Promise<T>)
    | undefined;
  if (typeof raw === 'function') {
    return raw.call(tx, args);
  }
  return query(args);
}

/**
 * Run `fn` inside one DB transaction after SET LOCAL app.* GUCs.
 * Nested calls reuse the same transaction (no pool deadlocks).
 */
export async function runInRlsTransaction<T>(
  basePrisma: PrismaClient,
  context: DbSecurityContext | undefined,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  options?: RlsTxOptions,
): Promise<T> {
  const existingTx = rlsTxClient.getStore();
  if (existingTx) {
    return fn(existingTx);
  }

  const txOptions = getRlsTxOptions(options);

  // Local/dev (postgres role, flag off): behave like plain Prisma — no GUC dance.
  if (!isRlsGucEnabled()) {
    return basePrisma.$transaction((tx) => fn(tx), txOptions);
  }

  // Prod under laku_app: never open a TX without GUCs (FORCE RLS → empty reads / failed writes).
  if (!context) {
    console.error('[RLS] interactive transaction started without DbSecurityContext');
    throw new Error('Database security context missing');
  }

  return rlsTxDepth.run(getRlsTxDepth() + 1, async () => {
    const startedAt = Date.now();
    let acquiredAt = startedAt;
    try {
      return await basePrisma.$transaction(async (tx) => {
        acquiredAt = Date.now();
        await applyDbRlsGuc(tx, context);
        return rlsTxClient.run(tx, () => fn(tx));
      }, txOptions);
    } finally {
      recordRlsTransaction(Date.now() - startedAt, Math.max(0, acquiredAt - startedAt));
    }
  });
}

/**
 * Per-query binder for PgBouncer transaction mode.
 * Reuses an open RLS transaction when present; otherwise opens a short one.
 */
export async function runWithOptionalRlsTransaction<T>(
  basePrisma: PrismaClient,
  operation: string,
  model: string | undefined,
  args: unknown,
  query: (args: unknown) => Promise<T>,
  context: DbSecurityContext | undefined,
): Promise<T> {
  // Local/dev: no GUC binding.
  if (!isRlsGucEnabled()) {
    return query(args);
  }

  // SEC-04/12: never run unscoped under GUC mode (health/auth/jobs must pass explicit context).
  if (!context) {
    console.error(
      `[RLS] ${model || 'unknown'}.${operation} ran without DbSecurityContext under RLS GUC mode`,
    );
    throw new Error('Database security context missing');
  }

  recordRlsQuery();

  const existingTx = rlsTxClient.getStore();
  if (existingTx) {
    return runOnRlsTxClient(existingTx, operation, model, args, query);
  }

  return runInRlsTransaction(basePrisma, context, (tx) =>
    runOnRlsTxClient(tx, operation, model, args, query),
  );
}

/**
 * Callback-style prisma.$transaction under RLS: SET LOCAL once, then run.
 * Array-form batches fall back to the engine transaction (each statement still
 * goes through the query extension and binds GUCs when unbound).
 */
export function createRlsAwareTransaction(
  basePrisma: PrismaClient,
  getContext: () => DbSecurityContext | undefined,
) {
  function $transaction<R>(
    fn: (tx: Prisma.TransactionClient) => Promise<R>,
    options?: RlsTxOptions,
  ): Promise<R>;
  function $transaction<R>(
    arg: Prisma.PrismaPromise<R>[],
    options?: RlsTxOptions,
  ): Promise<R[]>;
  function $transaction(arg: unknown, options?: RlsTxOptions): Promise<unknown> {
    const context = getContext();

    if (typeof arg === 'function') {
      return runInRlsTransaction(
        basePrisma,
        context,
        arg as (tx: Prisma.TransactionClient) => Promise<unknown>,
        options,
      );
    }

    // Array / batch form — keep Prisma's batch semantics; per-query extension
    // still binds GUCs when no interactive TX is open.
    return (basePrisma.$transaction as (...a: unknown[]) => Promise<unknown>)(arg, getRlsTxOptions(options));
  }

  return $transaction;
}
