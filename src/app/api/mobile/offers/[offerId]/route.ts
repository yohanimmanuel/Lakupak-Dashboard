import { NextRequest, NextResponse } from 'next/server';
import { runAsAuthedDb } from '@/lib/db';
import { getSecurityHeaders } from '@/utils/auth-security';
import { resolveCampaignAudience } from '@/lib/marketplace/campaignAudience';
import { getBuyerCampaign } from '@/lib/marketplace/buyerCampaigns';

/** One published campaign for a buyer account. Sales accounts receive not found. */
export async function GET(
  request: NextRequest,
  ctx: { params: Promise<{ offerId: string }> }
) {
  const headers = getSecurityHeaders();

  try {
    const auth = await resolveCampaignAudience(request);
    if (!auth.ok) {
      if (auth.reason === 'suspended') {
        return NextResponse.json({ error: 'Account suspended' }, { status: 403, headers });
      }
      return NextResponse.json({ error: 'Invalid or expired token' }, { status: 401, headers });
    }

    const params = await ctx.params;
    const id = decodeURIComponent(params.offerId || '').trim();
    if (!id) {
      return NextResponse.json({ error: 'Invalid offer id' }, { status: 400, headers });
    }

    if (!auth.buyerId || !auth.distributorId || !auth.marketplaceUserId) {
      return NextResponse.json({ error: 'Not found' }, { status: 404, headers });
    }

    return runAsAuthedDb(
      {
        userId: auth.marketplaceUserId,
        principalType: 'marketplace',
        storefrontDistributorId: auth.distributorId,
      },
      async () => {
        const offer = await getBuyerCampaign(auth.distributorId!, auth.buyerId!, id);
        if (!offer) {
          return NextResponse.json({ error: 'Offer not found' }, { status: 404, headers });
        }

        return NextResponse.json({ ok: true, offer }, { status: 200, headers });
      },
    );
  } catch (e) {
    console.error('Offer detail error:', e);
    return NextResponse.json({ error: 'Failed to load offer' }, { status: 500, headers });
  }
}
