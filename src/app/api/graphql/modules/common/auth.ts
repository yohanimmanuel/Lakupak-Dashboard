import { AsyncLocalStorage } from 'async_hooks';
import { GraphQLError } from 'graphql';
import { prisma, runWithDbSecurityContext, runWithSystemBypassDb } from '@/lib/db';
import {
  JWT_ISSUER_DASHBOARD,
  JWT_ISSUER_MARKETPLACE,
  type AppJwtPayload,
} from '@/lib/jwt';
import { normalizeMarketplacePhone } from '@/utils/marketplacePhone';
import { activeStorefrontDistributorId } from '@/lib/marketplace/access';
import { resolveSalesSession } from '@/lib/sales/marketplaceSession';

export type GraphQLPrincipalType = 'dashboard' | 'marketplace' | 'sales';

export type GraphQLAuthContext = {
  user: {
    id: number;
    type: GraphQLPrincipalType;
    distributorId?: number | null;
    salesAgentId?: string;
    buyerId?: string | null;
  } | null;
};

/** Pre-resolved principal from the GraphQL route (avoids re-auth under a wrong RLS GUC). */
const graphqlPreAuth = new AsyncLocalStorage<GraphQLAuthContext['user']>();

export function runWithGraphqlPreAuthUser<T>(
  user: GraphQLAuthContext['user'],
  fn: () => Promise<T> | T,
): Promise<T> | T {
  return graphqlPreAuth.run(user, fn);
}

export function getGraphqlPreAuthUser(): GraphQLAuthContext['user'] | undefined {
  return graphqlPreAuth.getStore();
}

export function getContextUser(ctx: unknown): GraphQLAuthContext['user'] {
  const user = (ctx as GraphQLAuthContext | null | undefined)?.user;
  if (user && typeof user.id === 'number' && user.id > 0) return user;
  // Apollo context can lose ALS on some runtimes; fall back to route pre-auth.
  const preAuth = getGraphqlPreAuthUser();
  if (preAuth && typeof preAuth.id === 'number' && preAuth.id > 0) return preAuth;
  return null;
}

export function requireDashboardUser(ctx: unknown, argsUserId?: number): number {
  const user = getContextUser(ctx);
  if (!user || user.type !== 'dashboard') {
    throw new GraphQLError('Authentication required', {
      extensions: { code: 'UNAUTHENTICATED' },
    });
  }
  if (argsUserId != null && argsUserId !== user.id) {
    throw new GraphQLError('Forbidden', { extensions: { code: 'FORBIDDEN' } });
  }
  return user.id;
}

export function requireMarketplaceUser(ctx: unknown, argsUserId: number): number {
  const user = getContextUser(ctx);
  if (!user) {
    throw new GraphQLError('Authentication required', {
      extensions: { code: 'UNAUTHENTICATED' },
    });
  }
  // A salesman token is signed in. Cart, profile, and activity belong to store accounts,
  // so this is a permission miss, not an expired session.
  if (user.type !== 'marketplace') {
    throw new GraphQLError('Forbidden', {
      extensions: { code: 'FORBIDDEN' },
    });
  }
  if (argsUserId !== user.id) {
    throw new GraphQLError('Forbidden', { extensions: { code: 'FORBIDDEN' } });
  }
  return user.id;
}

export type MarketplaceActor =
  | { kind: 'marketplace'; userId: number }
  | { kind: 'sales'; loginId: number };

/** Buyer activity and salesman activity share the same GraphQL operations. */
export function requireMarketplaceActor(ctx: unknown, argsUserId: number): MarketplaceActor {
  const user = getContextUser(ctx);
  if (!user) {
    throw new GraphQLError('Authentication required', {
      extensions: { code: 'UNAUTHENTICATED' },
    });
  }
  if (argsUserId !== user.id) {
    throw new GraphQLError('Forbidden', { extensions: { code: 'FORBIDDEN' } });
  }
  if (user.type === 'sales') return { kind: 'sales', loginId: user.id };
  if (user.type !== 'marketplace') {
    throw new GraphQLError('Forbidden', { extensions: { code: 'FORBIDDEN' } });
  }
  return { kind: 'marketplace', userId: user.id };
}

/** Wrap a dashboard resolver that scopes data by `args.userId`. */
export function withDashboardAuth<TArgs extends { userId: number }, TResult>(
  fn: (args: TArgs) => TResult | Promise<TResult>,
) {
  return (_: unknown, args: TArgs, ctx: unknown): TResult | Promise<TResult> => {
    requireDashboardUser(ctx, args.userId);
    return fn(args);
  };
}

/** Wrap a marketplace resolver that scopes data by `args.userId`. */
export function withMarketplaceAuth<TArgs extends { userId: number }, TResult>(
  fn: (args: TArgs) => TResult | Promise<TResult>,
) {
  return (_: unknown, args: TArgs, ctx: unknown): TResult | Promise<TResult> => {
    requireMarketplaceUser(ctx, args.userId);
    return fn(args);
  };
}

export async function resolveDashboardGraphQLUser(
  userId: number,
  /** When set (including 0), JWT tokenVersion must match. Omit for cookie sessions. */
  tokenVersion?: number,
): Promise<number | null> {
  if (!Number.isInteger(userId) || userId <= 0) return null;
  // Auth resolution before tenant GUC is reliable — privileged lookup.
  return runWithSystemBypassDb(async () => {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, isSuspended: true, accountStatus: true, tokenVersion: true },
    });
    if (!user || user.isSuspended) return null;
    if ((user.accountStatus ?? 'active') === 'pending') return null;
    if (tokenVersion !== undefined && tokenVersion !== (user.tokenVersion ?? 0)) return null;
    return user.id;
  });
}

export async function resolveMarketplaceGraphQLUser(
  userId: number,
  /** When set (including 0), JWT tokenVersion must match. */
  tokenVersion?: number,
): Promise<number | null> {
  if (!Number.isInteger(userId) || userId <= 0) return null;
  const user = await runWithDbSecurityContext(
    {
      userId,
      principalType: 'marketplace',
      bypassRls: false,
      skipRateLimit: true,
    },
    () =>
      prisma.marketplaceUser.findUnique({
        where: { id: userId },
        select: { id: true, isSuspended: true, suspensionReason: true, tokenVersion: true },
      }),
  );
  if (!user) return null;
  if (user.isSuspended) {
    throw new GraphQLError('ACCOUNT_SUSPENDED', {
      extensions: { code: 'ACCOUNT_SUSPENDED', reason: user.suspensionReason ?? null },
    });
  }
  if (tokenVersion !== undefined && tokenVersion !== (user.tokenVersion ?? 0)) return null;
  return user.id;
}

/** Existence-only lookup for legacy namespace disambiguation (must not enforce suspension). */
async function findMarketplaceUserIdForLegacyProbe(userId: number): Promise<number | null> {
  if (!Number.isInteger(userId) || userId <= 0) return null;
  return runWithSystemBypassDb(async () => {
    const user = await prisma.marketplaceUser.findUnique({
      where: { id: userId },
      select: { id: true },
    });
    return user?.id ?? null;
  });
}

/**
 * Infer principal namespace when the token carries an explicit discriminator (`type` or `iss`).
 * Typeless legacy tokens return null and must be resolved via DB lookup.
 */
export function inferJwtPrincipalNamespace(payload: AppJwtPayload): GraphQLPrincipalType | null {
  if (payload.type === 'dashboard' || payload.type === 'marketplace') {
    return payload.type;
  }
  if (payload.type === 'driver' || payload.type === 'sales') {
    return null;
  }

  if (payload.iss === JWT_ISSUER_DASHBOARD) return 'dashboard';
  if (payload.iss === JWT_ISSUER_MARKETPLACE) return 'marketplace';

  return null;
}

/**
 * Resolve namespace for typeless legacy JWTs via DB existence checks.
 * When both tables share the same id, `phone` is the historical mobile discriminator;
 * otherwise prefer the sole match (supports phone-less legacy marketplace tokens).
 */
async function resolveLegacyJwtPrincipalNamespace(
  payload: AppJwtPayload,
): Promise<GraphQLPrincipalType | null> {
  const dashboardId = await resolveDashboardGraphQLUser(payload.sub);
  const marketplaceId = await findMarketplaceUserIdForLegacyProbe(payload.sub);

  if (dashboardId && marketplaceId) {
    if (!payload.phone?.trim()) return null;
    const marketplaceUser = await prisma.marketplaceUser.findUnique({
      where: { id: payload.sub },
      select: { phone: true },
    });
    const storedPhone = marketplaceUser?.phone?.trim();
    if (!storedPhone) return null;
    const tokenPhone =
      normalizeMarketplacePhone(payload.phone) ?? payload.phone.trim();
    const normalizedStored =
      normalizeMarketplacePhone(storedPhone) ?? storedPhone;
    return tokenPhone === normalizedStored ? 'marketplace' : null;
  }
  if (marketplaceId) return 'marketplace';
  if (dashboardId) return 'dashboard';
  return null;
}

/** Map a verified JWT payload to GraphQL auth context using namespace-aware resolution. */
export async function resolveGraphQLUserFromAccessToken(
  payload: AppJwtPayload,
): Promise<GraphQLAuthContext['user']> {
  if (payload.type === 'driver') return null;
  if (payload.type === 'sales') {
    const sales = await resolveSalesSession(payload.sub, payload.distributorId, payload.buyerId);
    if (!sales.ok) return null;
    return {
      id: sales.session.loginId,
      type: 'sales',
      distributorId: sales.session.distributorId,
      salesAgentId: sales.session.salesAgentId,
      buyerId: sales.session.buyerId,
    };
  }

  let namespace = inferJwtPrincipalNamespace(payload);
  if (!namespace && !payload.type && !payload.iss) {
    namespace = await resolveLegacyJwtPrincipalNamespace(payload);
  }
  if (!namespace) return null;

  if (namespace === 'dashboard') {
    const id = await resolveDashboardGraphQLUser(payload.sub, payload.tv ?? 0);
    return id ? { id, type: 'dashboard' } : null;
  }

  const id = await resolveMarketplaceGraphQLUser(payload.sub, payload.tv ?? 0);
  if (!id) return null;
  // Active storefront only (membership-scoped User SELECT under marketplace principal).
  const claimed =
    typeof payload.distributorId === 'number' && payload.distributorId > 0
      ? payload.distributorId
      : null;
  const distributorId = await runWithDbSecurityContext(
    {
      userId: id,
      principalType: 'marketplace',
      bypassRls: false,
      skipRateLimit: true,
      storefrontDistributorId: claimed,
    },
    () => activeStorefrontDistributorId(id, claimed),
  );
  return {
    id,
    type: 'marketplace',
    distributorId,
  };
}
