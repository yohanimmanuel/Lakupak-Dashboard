import { NextRequest, NextResponse } from 'next/server';
import { runAsAuthedDb } from '@/lib/db';
import { getSecurityHeaders } from '@/utils/auth-security';
import { resolveCampaignAudience } from '@/lib/marketplace/campaignAudience';
import { listBuyerCampaigns } from '@/lib/marketplace/buyerCampaigns';

/** First published campaign for a buyer account. Empty for sales accounts. */
export async function GET(request: NextRequest) {
  const headers = getSecurityHeaders();

  try {
    const auth = await resolveCampaignAudience(request);
    if (!auth.ok) {
      if (auth.reason === 'suspended') {
        return NextResponse.json({ error: 'Account suspended' }, { status: 403, headers });
      }
      return NextResponse.json({ error: 'Invalid or expired token' }, { status: 401, headers });
    }

    if (!auth.buyerId || !auth.distributorId || !auth.marketplaceUserId) {
      return NextResponse.json({ ok: true, offer: null }, { status: 200, headers });
    }

    return runAsAuthedDb(
      {
        userId: auth.marketplaceUserId,
        principalType: 'marketplace',
        storefrontDistributorId: auth.distributorId,
      },
      async () => {
        const offers = await listBuyerCampaigns(auth.distributorId!, auth.buyerId!);
        return NextResponse.json({ ok: true, offer: offers[0] ?? null }, { status: 200, headers });
      },
    );
  } catch (e) {
    console.error('Home offer error:', e);
    return NextResponse.json({ error: 'Failed to load offer' }, { status: 500, headers });
  }
}
