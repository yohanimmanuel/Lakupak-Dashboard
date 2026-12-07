import { existsSync, readFileSync } from 'fs'
import { join } from 'path'
import { PrismaClient, type Prisma } from './prisma-generated'
import { Pool } from 'pg'
import { PrismaPg } from '@prisma/adapter-pg'
import { AsyncLocalStorage } from 'async_hooks'
import { NextRequest } from 'next/server'
import { logDatabaseAccess, checkDatabaseQueryRateLimit } from './db-security'
import { getClientIp } from '@/utils/rateLimiter'

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient }

/**
 * Request context for database security (rate limiting, logging)
 * Stored in AsyncLocalStorage so Prisma middleware can access it
 */
interface DbSecurityContext {
  userId?: number | null
  /** dashboard = User.id; marketplace = MarketplaceUser.id; sales = sales agent user id */
  principalType?: 'dashboard' | 'marketplace' | 'sales'
  /** When true, SET app.bypass_rls for trusted batch jobs (never from request input). */
  bypassRls?: boolean
  /**
   * Closed-storefront distributor User.id for marketplace/sales JWTs.
   * Stashed so GraphQL resolvers can scope catalog/orders if Apollo context
   * missed Buyer membership under RLS.
   */
  storefrontDistributorId?: number | null
  ip?: string
  userAgent?: string
  requestHeaders?: Record<string, string>
  /** Skip per-query Redis rate limiting (e.g. for endpoints that already enforce route-level rate limiting) */
  skipRateLimit?: boolean
}

const dbSecurityContext = new AsyncLocalStorage<DbSecurityContext>()
/** Depth of RLS-aware transactions; avoids wrapping queries that already have SET LOCAL. */
const rlsTxDepth = new AsyncLocalStorage<number>()
/** Active RLS transaction client — nested prisma calls must reuse this connection. */
const rlsTxClient = new AsyncLocalStorage<Prisma.TransactionClient>()

function getRlsTxOptions(): { maxWait: number; timeout: number } {
  const maxWaitRaw = Number.parseInt(process.env.DB_RLS_TX_MAX_WAIT_MS || '15000', 10);
  const timeoutRaw = Number.parseInt(process.env.DB_RLS_TX_TIMEOUT_MS || '60000', 10);
  return {
    maxWait: Number.isFinite(maxWaitRaw) && maxWaitRaw >= 5_000 ? maxWaitRaw : 15_000,
    // Marketplace catalog includes regularly exceed Prisma's 5s default under laku_app.
    // Never allow a configured value below 60s — empty/wrong Vercel env was masking this.
    timeout: Number.isFinite(timeoutRaw) && timeoutRaw >= 60_000 ? timeoutRaw : 60_000,
  };
}

/**
 * Set database security context for current async execution.
 * Prefer `runWithDbSecurityContext` around request handlers when possible —
 * `enterWith` can be lost across some async pool boundaries on serverless.
 */
export function setDbSecurityContext(context: DbSecurityContext): void {
  dbSecurityContext.enterWith(context)
}

/**
 * Run `fn` with a stable ALS store for RLS / audit context (preferred over enterWith).
 */
export function runWithDbSecurityContext<T>(
  context: DbSecurityContext,
  fn: () => Promise<T> | T,
): Promise<T> | T {
  return dbSecurityContext.run(context, fn)
}

/**
 * Get database security context from current async execution
 */
export function getDbSecurityContext(): DbSecurityContext | undefined {
  return dbSecurityContext.getStore()
}

function getRlsTxDepth(): number {
  return rlsTxDepth.getStore() ?? 0
}

function prismaModelDelegateKey(model: string): string {
  return model.charAt(0).toLowerCase() + model.slice(1)
}

// Ensure PgBouncer-friendly URL (no prepared statement cache) when using pooler
const rawDbUrl = process.env.DATABASE_URL ?? '';
const isSupabaseDb = /supabase\.(co|com)/i.test(rawDbUrl);

function withPgBouncerCacheDisabled(url: string): string {
  if (!url.includes('pgbouncer=true') || url.includes('statement_cache_size')) return url;
  return `${url}${url.includes('?') ? '&' : '?'}statement_cache_size=0`;
}

/** node-postgres treats URL sslmode=require as full verify; that conflicts with our ssl object. */
function stripSslModeParams(url: string): string {
  if (!url) return url;
  try {
    const parsed = new URL(url);
    parsed.searchParams.delete('sslmode');
    parsed.searchParams.delete('sslrootcert');
    return parsed.toString();
  } catch {
    return url
      .replace(/([?&])sslmode=[^&]*/gi, '$1')
      .replace(/[?&]$/, '')
      .replace(/\?&/, '?');
  }
}

const connectionString = stripSslModeParams(withPgBouncerCacheDisabled(rawDbUrl));

function loadSupabaseCa(): string | undefined {
  const fromEnv = process.env.DB_SSL_CA?.trim();
  if (fromEnv) return fromEnv.includes('-----BEGIN') ? fromEnv : undefined;
  try {
    const caPath =
      process.env.DB_SSL_CA_PATH?.trim() || join(process.cwd(), 'certs', 'supabase-ca.crt');
    if (existsSync(caPath)) {
      const pem = readFileSync(caPath, 'utf8').trim();
      if (pem.includes('-----BEGIN')) return pem;
    }
  } catch {
    // CA file is optional until operators install it for trusted verify.
  }
  return undefined;
}

const supabaseCa = isSupabaseDb ? loadSupabaseCa() : undefined;
const wantStrictTls = process.env.DB_SSL_REJECT_UNAUTHORIZED === 'true';
const supabaseSsl = isSupabaseDb
  ? supabaseCa
    ? { rejectUnauthorized: true as const, ca: supabaseCa }
    : {
        // Encrypt without peer verify until certs/supabase-ca.crt or DB_SSL_CA is set.
        // Forcing rejectUnauthorized=true without a CA breaks Vercel (self-signed chain).
        rejectUnauthorized: false as const,
      }
  : undefined;

/** Ops/health: whether Supabase peer cert verification is active (CA loaded). */
export function getDbTlsStatus(): {
  supabase: boolean;
  peerVerify: boolean;
  caConfigured: boolean;
} {
  return {
    supabase: isSupabaseDb,
    caConfigured: Boolean(supabaseCa),
    peerVerify: Boolean(supabaseSsl && supabaseSsl.rejectUnauthorized === true),
  };
}

if (
  isSupabaseDb &&
  process.env.NODE_ENV === 'production' &&
  !supabaseCa &&
  !(globalThis as { __lakuSslCaWarned?: boolean }).__lakuSslCaWarned
) {
  (globalThis as { __lakuSslCaWarned?: boolean }).__lakuSslCaWarned = true;
  console.warn(
    '[db] Supabase TLS is encrypted but not CA-verified. Add certs/supabase-ca.crt or DB_SSL_CA (see certs/README.md).',
  );
  if (wantStrictTls) {
    console.warn(
      '[db] DB_SSL_REJECT_UNAUTHORIZED=true was ignored because no Supabase CA is loaded.',
    );
  }
}

// Vercel runs one short-lived instance per request. Supabase's pooler already
// shares connections, so a local pool of 2–20 connections only adds cold-start delay.
const onVercel = process.env.VERCEL === '1';
const pool = new Pool({
  connectionString,
  max: onVercel ? 1 : parseInt(process.env.DB_POOL_MAX || '10', 10),
  min: onVercel ? 0 : parseInt(process.env.DB_POOL_MIN || '2', 10),
  // Connection timeout settings - relaxed for better reliability
  connectionTimeoutMillis: parseInt(process.env.DB_CONNECTION_TIMEOUT_MS || '15000', 10), // Increased from 10s
  idleTimeoutMillis: parseInt(process.env.DB_IDLE_TIMEOUT_MS || '60000', 10), // Increased from 30s to keep connections longer
  // Query timeout (applied per query) - increased for complex queries
  query_timeout: parseInt(process.env.DB_QUERY_TIMEOUT_MS || '45000', 10), // Increased from 30s
  ssl: supabaseSsl,
})
// Supabase connections use TLS via the ssl config above; no extra URL check needed.

const adapter = new PrismaPg(pool)

// Prisma client with query timeout and logging extension
const basePrisma = globalForPrisma.prisma ?? new PrismaClient({
  adapter,
  log: process.env.NODE_ENV === 'development' ? ['query', 'error', 'warn'] : ['error'],
})

function shouldBindRlsGuc(context: DbSecurityContext | undefined = getDbSecurityContext()): boolean {
  return process.env.DB_APPLY_RLS_GUC === 'true' && context != null;
}

function runOnRlsTxClient<T>(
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
  // Fallback: should be rare; prefer failing closed over skipping GUC.
  return query(args);
}

async function runWithOptionalRlsTransaction<T>(
  operation: string,
  model: string | undefined,
  args: unknown,
  query: (args: unknown) => Promise<T>,
  /** Capture ALS at query entry — do not re-read after awaits (serverless pool gaps). */
  boundContext?: DbSecurityContext,
): Promise<T> {
  const context = boundContext ?? getDbSecurityContext();
  if (!shouldBindRlsGuc(context)) {
    return query(args);
  }

  // Reuse the request-scoped RLS transaction when present (SET LOCAL already applied).
  const existingTx = rlsTxClient.getStore();
  if (existingTx) {
    return runOnRlsTxClient(existingTx, operation, model, args, query);
  }

  // Depth without a bound client means a legacy caller set depth only — do not
  // open a nested interactive transaction; run the query as-is.
  if (getRlsTxDepth() > 0) {
    return query(args);
  }

  // PgBouncer transaction mode: SET LOCAL only sticks inside the same transaction
  // as the query. Wrap each top-level operation so prod can use laku_app safely.
  return rlsTxDepth.run(getRlsTxDepth() + 1, async () => {
    return basePrisma.$transaction(async (tx) => {
      await applyDbRlsGuc(tx, context);
      return rlsTxClient.run(tx, () => runOnRlsTxClient(tx, operation, model, args, query));
    }, getRlsTxOptions());
  });
}

// Extend Prisma with security features (rate limiting, logging, timeout)
export const prisma = basePrisma.$extends({
  query: {
    $allOperations: async ({
      operation,
      model,
      args,
      query,
    }: {
      operation: string;
      model?: string;
      args: unknown;
      query: (args: unknown) => Promise<unknown>;
    }) => {
      const startTime = Date.now();
      const context = getDbSecurityContext();
      
      // Apply database query rate limiting if context is available and not skipped
      if (context && !context.skipRateLimit) {
        const rateLimitCheck = await checkDatabaseQueryRateLimit({
          maxQueries: parseInt(process.env.DB_QUERY_RATE_LIMIT || '1000', 10), // 1000 queries per minute
          windowMs: 60 * 1000, // 1 minute
          userId: context.userId,
          ip: context.ip,
          userAgent: context.userAgent,
          requestHeaders: context.requestHeaders,
        });
        
        if (!rateLimitCheck.allowed) {
          // Log rate limit violation
          logDatabaseAccess({
            userId: context.userId,
            ip: context.ip,
            operation: `${model || 'unknown'}.${operation}`,
            table: model || undefined,
            success: false,
            error: rateLimitCheck.reason || 'Database query rate limit exceeded',
          });
          
          throw new Error(rateLimitCheck.reason || 'Database query rate limit exceeded');
        }
      }
      
      try {
        // Pass the context captured above so SET LOCAL still works if ALS drops mid-await.
        const result = await runWithOptionalRlsTransaction(
          operation,
          model,
          args,
          query,
          context,
        );
        
        const duration = Date.now() - startTime;
        
        // Log database access for audit (if context available)
        if (context) {
          logDatabaseAccess({
            userId: context.userId,
            ip: context.ip,
            operation: `${model || 'unknown'}.${operation}`,
            table: model || undefined,
            duration,
            success: true,
          });
        }
        
        // Log slow queries (> 5 seconds)
        if (duration > 5000 && process.env.NODE_ENV === 'production') {
          console.warn(`[DB_SLOW_QUERY] ${model || 'unknown'}.${operation} took ${duration}ms`);
        }
        
        return result;
      } catch (error) {
        const duration = Date.now() - startTime;
        const errorMessage = error instanceof Error ? error.message : String(error);
        
        // Log database access errors for audit (if context available)
        if (context) {
          const safeCode =
            typeof error === 'object' && error && 'code' in error
              ? String((error as { code?: unknown }).code ?? 'UNKNOWN')
              : 'UNKNOWN';
          logDatabaseAccess({
            userId: context.userId,
            ip: context.ip,
            operation: `${model || 'unknown'}.${operation}`,
            table: model || undefined,
            duration,
            success: false,
            error:
              process.env.NODE_ENV === 'production'
                ? `query_failed:${safeCode}`
                : errorMessage,
          });
        }
        
        // Production: opaque server log only (no SQL / connection strings / Prisma meta to clients).
        if (process.env.NODE_ENV === 'production') {
          const safeCode =
            typeof error === 'object' && error && 'code' in error
              ? String((error as { code?: unknown }).code ?? 'UNKNOWN')
              : 'UNKNOWN';
          console.error(
            `[DB_QUERY_ERROR] ${model || 'unknown'}.${operation} failed after ${duration}ms code=${safeCode}`,
          );
        } else {
          console.error(`[DB_QUERY_ERROR] ${model || 'unknown'}.${operation} failed after ${duration}ms:`, errorMessage);
        }
        
        throw error;
      }
    },
  },
}) as PrismaClient;

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma
}

type RlsSqlClient = Pick<PrismaClient, '$executeRaw'> | Pick<Prisma.TransactionClient, '$executeRaw'>

/**
 * Push context into Postgres GUCs used by RLS policies (SET LOCAL when
 * already inside a transaction; otherwise session-level set_config).
 * Enabled when DB_APPLY_RLS_GUC=true (required before switching DATABASE_URL to laku_app).
 */
export async function applyDbRlsGuc(
  client: RlsSqlClient = prisma,
  boundContext: DbSecurityContext | undefined = getDbSecurityContext(),
): Promise<void> {
  if (process.env.DB_APPLY_RLS_GUC !== 'true') return;
  const context = boundContext ?? getDbSecurityContext();
  const userId =
    context?.userId != null && Number.isInteger(context.userId) && context.userId > 0
      ? String(context.userId)
      : '';
  const principalType = context?.principalType ?? '';
  const bypass = context?.bypassRls ? 'on' : '';
  // is_local=true ≈ SET LOCAL (transaction-scoped). Outside a transaction PG warns
  // and the setting has no effect — wrap critical work in withDbRlsTransaction or use
  // session-mode pooling / DIRECT_URL when enabling laku_app.
  await client.$executeRaw`
    SELECT
      set_config('app.user_id', ${userId}, true),
      set_config('app.principal_type', ${principalType}, true),
      set_config('app.bypass_rls', ${bypass}, true)
  `;
}

/**
 * Run `fn` inside a transaction after SET LOCAL app.* GUCs (safe with PgBouncer
 * transaction pooling once DATABASE_URL uses laku_app).
 */
export async function withDbRlsTransaction<T>(
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  const context = getDbSecurityContext();
  const existingTx = rlsTxClient.getStore();
  if (existingTx) {
    return fn(existingTx);
  }
  return rlsTxDepth.run(getRlsTxDepth() + 1, async () => {
    return basePrisma.$transaction(async (tx) => {
      await applyDbRlsGuc(tx, context);
      return rlsTxClient.run(tx, () => fn(tx));
    }, getRlsTxOptions());
  });
}

/**
 * Bind all `prisma.*` calls inside `fn` to one RLS transaction (one SET LOCAL).
 * Use around GraphQL/resolvers that issue many related reads under laku_app.
 */
export async function runWithDbRlsBound<T>(fn: () => Promise<T>): Promise<T> {
  if (process.env.DB_APPLY_RLS_GUC !== 'true') {
    return fn();
  }
  if (rlsTxClient.getStore()) {
    return fn();
  }
  const context = getDbSecurityContext();
  return rlsTxDepth.run(getRlsTxDepth() + 1, async () => {
    return basePrisma.$transaction(async (tx) => {
      await applyDbRlsGuc(tx, context);
      return rlsTxClient.run(tx, fn);
    }, getRlsTxOptions());
  });
}

export type DbSecurityContextOptions = {
  skipRateLimit?: boolean
  principalType?: DbSecurityContext['principalType']
  bypassRls?: boolean
}

/** Build request-scoped RLS/audit context without installing it into ALS. */
export async function buildDbSecurityContextFromRequest(
  req: NextRequest,
  userId?: number | null,
  options?: DbSecurityContextOptions,
): Promise<DbSecurityContext> {
  let authenticatedUserId = userId;
  if (authenticatedUserId === undefined) {
    try {
      const { getAuthenticatedUserId } = await import('@/utils/auth-helpers');
      authenticatedUserId = await getAuthenticatedUserId(req);
    } catch {
      authenticatedUserId = userId ?? null;
    }
  }

  const ip = getClientIp(req);
  const userAgent = req.headers.get('user-agent') || undefined;

  const requestHeaders: Record<string, string> = {};
  const acceptLanguage = req.headers.get('accept-language');
  const acceptEncoding = req.headers.get('accept-encoding');
  if (acceptLanguage) requestHeaders['accept-language'] = acceptLanguage;
  if (acceptEncoding) requestHeaders['accept-encoding'] = acceptEncoding;

  return {
    userId: authenticatedUserId,
    principalType: options?.principalType ?? 'dashboard',
    bypassRls: options?.bypassRls,
    ip,
    userAgent,
    requestHeaders: Object.keys(requestHeaders).length > 0 ? requestHeaders : undefined,
    skipRateLimit: options?.skipRateLimit,
  };
}

/**
 * Helper to set database security context from NextRequest.
 * Extracts userId, IP, and headers automatically.
 * GUCs are applied inside the same transaction as each query when
 * DB_APPLY_RLS_GUC=true (see runWithOptionalRlsTransaction).
 */
export async function setDbSecurityContextFromRequest(
  req: NextRequest,
  userId?: number | null,
  options?: DbSecurityContextOptions,
): Promise<DbSecurityContext> {
  const context = await buildDbSecurityContextFromRequest(req, userId, options);
  setDbSecurityContext(context);
  return context;
}

// Re-export commonly used types for convenience (single source of truth)
export type { Prisma, PrismaClient }

// Re-export model types and enums that are commonly used
export type {
  VariantOption,
  Buyer,
  Supplier,
  Company,
} from './prisma-generated'


