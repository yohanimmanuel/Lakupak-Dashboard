import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedMarketplaceUserId } from '@/utils/auth-helpers';
import { isMarketplaceMember } from '@/lib/marketplace/access';

type GuardResult = { ok: true; marketplaceUserId: number } | { ok: false; response: NextResponse };

/** Signed-in retailer who belongs to this distributor's closed storefront. */
export async function requireDistributorMember(
  request: NextRequest,
  distributorId: number,
  headers: HeadersInit,
): Promise<GuardResult> {
  const auth = await getAuthenticatedMarketplaceUserId(request);
  if (!auth.ok) {
    return {
      ok: false,
      response: NextResponse.json(
        auth.reason === 'suspended' ? { error: 'Account suspended' } : { error: 'Sign in to continue' },
        { status: auth.reason === 'suspended' ? 403 : 401, headers },
      ),
    };
  }
  // Prefer Active storefront from auth; also accept membership if ALS missed distributorId.
  const { runWithSystemBypassDb } = await import('@/lib/db');
  const isMember = await runWithSystemBypassDb(() =>
    isMarketplaceMember(auth.userId, distributorId),
  );
  if (
    (auth.distributorId != null && auth.distributorId !== distributorId) ||
    !isMember
  ) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'This storefront is only open to approved retailers', code: 'NOT_A_MEMBER' },
        { status: 403, headers },
      ),
    };
  }
  return { ok: true, marketplaceUserId: auth.userId };
}
