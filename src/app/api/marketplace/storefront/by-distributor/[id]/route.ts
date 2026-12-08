import { NextRequest, NextResponse } from 'next/server';
import { runWithSystemBypassDb } from '@/lib/db';
import { ensureUserStorefrontSlug } from '@/lib/marketplace/storefrontSlug';
import { buildDistributorStorefrontUrl } from '@/lib/marketplace/storefrontUrl';
import { getSecurityHeaders } from '@/utils/auth-security';

type Params = { params: Promise<{ id: string }> };

/** Resolve storefront slug for a distributor user id (used after marketplace login). */
export async function GET(_req: NextRequest, { params }: Params) {
  const headers = getSecurityHeaders();
  const { id } = await params;
  const distributorId = Number.parseInt(id, 10);
  if (!Number.isInteger(distributorId) || distributorId <= 0) {
    return NextResponse.json({ error: 'Invalid distributor id' }, { status: 400, headers });
  }

  try {
    return await runWithSystemBypassDb(async () => {
      const slug = await ensureUserStorefrontSlug(distributorId);
      return NextResponse.json(
        {
          distributorId,
          slug,
          url: buildDistributorStorefrontUrl({ slug }),
        },
        { headers },
      );
    });
  } catch (error) {
    console.error('[marketplace/storefront/by-distributor]', error);
    return NextResponse.json({ error: 'Failed to resolve storefront' }, { status: 500, headers });
  }
}
