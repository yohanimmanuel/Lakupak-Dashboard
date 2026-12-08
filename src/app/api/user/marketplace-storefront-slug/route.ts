import { NextRequest, NextResponse } from 'next/server';
import { runAsAuthedDb } from '@/lib/db';
import { ensureUserStorefrontSlug } from '@/lib/marketplace/storefrontSlug';
import { buildDistributorStorefrontUrl } from '@/lib/marketplace/storefrontUrl';
import { getAuthenticatedUserId } from '@/utils/auth-helpers';
import { getSecurityHeaders } from '@/utils/auth-security';

/** Current distributor's public marketplace slug + absolute URL. */
export async function GET(req: NextRequest) {
  const headers = getSecurityHeaders();
  const userId = await getAuthenticatedUserId(req);
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers });
  }

  return runAsAuthedDb({ userId, principalType: 'dashboard' }, async () => {
    const slug = await ensureUserStorefrontSlug(userId);
    return NextResponse.json(
      {
        slug,
        url: buildDistributorStorefrontUrl({ slug }),
      },
      { headers },
    );
  });
}
