import type { NextRequest } from 'next/server';

import { verifyAccessToken } from '@/lib/jwt';
import { buildMobileBuyerId } from '@/utils/buyerSync';
import { getAuthenticatedMarketplaceUserId } from '@/utils/auth-helpers';

export type CampaignAudience =
  | {
      ok: true;
      distributorId: number | null;
      buyerId: string | null;
      marketplaceUserId: number | null;
    }
  | { ok: false; reason: 'missing_token' | 'invalid_token' | 'suspended' };

/**
 * Buyer accounts see the store's published campaigns. Sales accounts do not.
 */
export async function resolveCampaignAudience(req: NextRequest): Promise<CampaignAudience> {
  const authHeader = req.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) return { ok: false, reason: 'missing_token' };

  try {
    const payload = verifyAccessToken(authHeader.slice('Bearer '.length));
    if (payload.type === 'sales') {
      return { ok: true, distributorId: null, buyerId: null, marketplaceUserId: null };
    }
  } catch {
    return { ok: false, reason: 'invalid_token' };
  }

  const auth = await getAuthenticatedMarketplaceUserId(req);
  if (!auth.ok) return auth;
  return {
    ok: true,
    distributorId: auth.distributorId,
    buyerId: auth.distributorId ? buildMobileBuyerId(auth.userId, auth.distributorId) : null,
    marketplaceUserId: auth.userId,
  };
}
