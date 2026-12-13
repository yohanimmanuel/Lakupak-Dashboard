import { NextRequest } from 'next/server';
import { verifyAccessToken } from '../lib/jwt';
import { prisma, runWithSystemBypassDb, setDbSecurityContext } from '@/lib/db';
import { activeStorefrontDistributorId } from '@/lib/marketplace/access';
import { getClientIp } from '@/utils/rateLimiter';

async function resolveDashboardUserId(
  userId: number,
  opts?: { tokenVersion?: number; enforceTokenVersion?: boolean },
): Promise<number | null> {
  if (!Number.isInteger(userId) || userId <= 0) return null;
  // Session/JWT resolution runs before tenant GUC is set — server-only bootstrap for this lookup.
  return runWithSystemBypassDb(async () => {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, isSuspended: true, accountStatus: true, tokenVersion: true },
    });
    if (!user || user.isSuspended) return null;
    if ((user.accountStatus ?? 'active') === 'pending') return null;
    if (opts?.enforceTokenVersion) {
      const claimed = opts.tokenVersion ?? 0;
      if (claimed !== (user.tokenVersion ?? 0)) return null;
    }
    return user.id;
  });
}

/**
 * Extract authenticated **dashboard** user id from JWT (ws-token / API clients) or NextAuth session.
 *
 * Rejects marketplace and driver JWTs even when `sub` is numeric. Legacy tokens without a `type`
 * claim are accepted only when `sub` matches an active, non-suspended row in `User`.
 */
export async function getAuthenticatedUserId(req: NextRequest): Promise<number | null> {
  const authHeader = req.headers.get('authorization');
  if (authHeader?.startsWith('Bearer ')) {
    try {
      const payload = verifyAccessToken(authHeader.replace('Bearer ', ''));
      if (payload.type === 'marketplace' || payload.type === 'driver' || payload.type === 'sales') {
        return null;
      }
      const userId = await resolveDashboardUserId(payload.sub, {
        tokenVersion: payload.tv,
        enforceTokenVersion: true,
      });
      if (userId != null) {
        // Bind authenticated tenant context; normal authenticated requests do not bypass RLS.
        setDbSecurityContext({
          userId,
          principalType: 'dashboard',
          bypassRls: false,
          skipRateLimit: false,
          ip: getClientIp(req),
          userAgent: req.headers.get('user-agent') || undefined,
        });
      }
      return userId;
    } catch {
      // Invalid JWT — fall through to NextAuth
    }
  }

  try {
    const { getServerSession } = await import('next-auth');
    const { authOptions } = await import('@/lib/auth-options');
    const session = await getServerSession(authOptions);
    if (session?.user) {
      const raw = (session.user as { id?: number | string }).id;
      const userId =
        typeof raw === 'number'
          ? raw
          : typeof raw === 'string'
            ? parseInt(raw, 10)
            : NaN;
      if (!Number.isNaN(userId)) {
        // Cookie session is authoritative; JWT tokenVersion does not apply.
        const resolved = await resolveDashboardUserId(userId);
        if (resolved != null) {
          setDbSecurityContext({
            userId: resolved,
            principalType: 'dashboard',
            bypassRls: false,
            skipRateLimit: false,
            ip: getClientIp(req),
            userAgent: req.headers.get('user-agent') || undefined,
          });
        }
        return resolved;
      }
    }
  } catch {
    // Session check failed
  }

  return null;
}

type MarketplaceAuthResult =
  | { ok: true; userId: number; distributorId: number | null }
  | { ok: false; reason: 'missing_token' | 'invalid_token' | 'suspended' };

/**
 * Auth helper for Marketplace mobile JWT flows.
 * - Validates token
 * - Ensures marketplace account is not suspended
 */
export async function getAuthenticatedMarketplaceUserId(req: NextRequest): Promise<MarketplaceAuthResult> {
  const authHeader = req.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) return { ok: false, reason: 'missing_token' };

  let userId: number;
  let claimedDistributorId: number | undefined;
  let claimedTv = 0;
  try {
    const payload = verifyAccessToken(authHeader.replace('Bearer ', ''));
    if (payload.type === 'dashboard' || payload.type === 'driver' || payload.type === 'sales') {
      return { ok: false, reason: 'invalid_token' };
    }
    userId = payload.sub;
    claimedDistributorId = payload.distributorId;
    claimedTv = payload.tv ?? 0;
  } catch {
    return { ok: false, reason: 'invalid_token' };
  }

  if (!Number.isInteger(userId) || userId <= 0) return { ok: false, reason: 'invalid_token' };

  try {
    const u = await prisma.marketplaceUser.findUnique({
      where: { id: userId },
      select: { isSuspended: true, tokenVersion: true },
    });
    if (!u) return { ok: false, reason: 'invalid_token' };
    if (u.isSuspended) return { ok: false, reason: 'suspended' };
    if (claimedTv !== (u.tokenVersion ?? 0)) return { ok: false, reason: 'invalid_token' };
  } catch {
    // If DB check fails, prefer denying rather than allowing expensive access.
    return { ok: false, reason: 'invalid_token' };
  }

  // Bind marketplace principal before Buyer membership reads (FORCE RLS under laku_app).
  // Prefer JWT storefront claim; bypass avoids ALS/GUC flakes on membership lookup.
  const { runWithDbSecurityContext, setDbSecurityContext } = await import('@/lib/db');
  const securityContext = {
    userId,
    principalType: 'marketplace' as const,
    bypassRls: false,
    skipRateLimit: false,
    storefrontDistributorId:
      typeof claimedDistributorId === 'number' && claimedDistributorId > 0
        ? claimedDistributorId
        : null,
    ip: getClientIp(req),
    userAgent: req.headers.get('user-agent') || undefined,
  };
  // Active membership only. Do not fall back to the JWT claim — a revoked /
  // pending client must not keep storefront access via an old token claim.
  const distributorId = await runWithDbSecurityContext(securityContext, () =>
    activeStorefrontDistributorId(userId, claimedDistributorId),
  );
  // Keep principal on ALS for the rest of this request (REST handlers after auth).
  setDbSecurityContext({
    ...securityContext,
    storefrontDistributorId: distributorId,
  });

  return {
    ok: true,
    userId,
    distributorId,
  };
}

