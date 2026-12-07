import { NextRequest, NextResponse } from 'next/server';
import { runAsAuthedDb } from '@/lib/db';
import { getSecurityHeaders } from '@/utils/auth-security';
import { resolveCampaignAudience } from '@/lib/marketplace/campaignAudience';
import { listBuyerCampaigns } from '@/lib/marketplace/buyerCampaigns';

/**
 * Published campaigns for a buyer account. Sales accounts receive an empty list.
 */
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

    if (!auth.buyerId || !auth.distributorId) {
      return NextResponse.json({ ok: true, offers: [] }, { status: 200, headers });
    }

    return runAsAuthedDb(
      {
        userId: auth.marketplaceUserId!,
        principalType: 'marketplace',
        storefrontDistributorId: auth.distributorId,
      },
      async () => {
        const offers = await listBuyerCampaigns(auth.distributorId!, auth.buyerId!);
        return NextResponse.json({ ok: true, offers }, { status: 200, headers });
      },
    );
  } catch (e) {
    console.error('Mobile offers list error:', e);
    return NextResponse.json({ error: 'Failed to load offers' }, { status: 500, headers });
  }
}
