import { NextRequest, NextResponse } from 'next/server';
import { getSecurityHeaders } from '@/utils/auth-security';
import { getAuthenticatedMarketplaceUserId } from '@/utils/auth-helpers';
import { bumpMarketplaceTokenVersion } from '@/lib/tokenRevocation';
import { auditAuth } from '@/lib/audit';

/**
 * POST /api/mobile/auth/logout
 * Invalidates marketplace access JWTs for this account (tokenVersion bump).
 */
export async function POST(req: NextRequest) {
  const headers = getSecurityHeaders();
  try {
    const auth = await getAuthenticatedMarketplaceUserId(req);
    if (!auth.ok) {
      if (auth.reason === 'suspended') {
        return NextResponse.json({ error: 'Account suspended' }, { status: 403, headers });
      }
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers });
    }

    const { runAsAuthedDb } = await import('@/lib/db');
    await runAsAuthedDb({ userId: auth.userId, principalType: 'marketplace' }, () =>
      bumpMarketplaceTokenVersion(auth.userId),
    );

    auditAuth(req, {
      action: 'logout',
      actorType: 'marketplace',
      actorId: auth.userId,
      success: true,
      metadata: { scope: 'marketplace' },
    });

    return NextResponse.json({ ok: true }, { status: 200, headers });
  } catch (error) {
    console.error('[mobile/auth/logout] POST error', error);
    return NextResponse.json({ error: 'Failed to logout' }, { status: 500, headers });
  }
}
