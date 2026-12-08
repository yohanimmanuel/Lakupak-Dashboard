import { NextRequest, NextResponse } from 'next/server';

import { auditAuth } from '@/lib/audit';
import { runWithSystemBypassDb } from '@/lib/db';
import { authenticateSalesAgent } from '@/lib/sales/marketplaceSession';
import { getSecurityHeaders } from '@/utils/auth-security';
import { loginRateLimiter } from '@/utils/rateLimiter';

/** Salesman marketplace sign-in. Separate from the buyer login. */
export async function POST(req: NextRequest) {
  const rateLimitResponse = await loginRateLimiter(req);
  if (rateLimitResponse) return rateLimitResponse;

  const headers = getSecurityHeaders();

  let body: { username?: unknown; password?: unknown; referralCode?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request format' }, { status: 400, headers });
  }

  if (!body.username || typeof body.username !== 'string') {
    return NextResponse.json({ error: 'Username is required' }, { status: 400, headers });
  }
  if (!body.password || typeof body.password !== 'string') {
    return NextResponse.json({ error: 'Password is required' }, { status: 400, headers });
  }

  try {
    // Pre-auth: SalesAgent + User referral lookup have no tenant GUC yet.
    return await runWithSystemBypassDb(async () => {
      const salesLogin = await authenticateSalesAgent({
        username: body.username as string,
        password: body.password as string,
        referralCode: body.referralCode,
      });

      if (!salesLogin || !salesLogin.ok) {
        const failure = salesLogin ?? { status: 401, error: 'Invalid username or password', code: undefined };
        auditAuth(req, {
          action: 'login',
          actorType: 'sales',
          success: false,
          metadata: { scope: 'sales', reason: failure.code || 'invalid_credentials' },
        });
        return NextResponse.json(
          { error: failure.error, ...(failure.code ? { code: failure.code } : {}) },
          { status: failure.status, headers },
        );
      }

      auditAuth(req, {
        action: 'login',
        actorType: 'sales',
        actorId: salesLogin.agent.loginId,
        success: true,
        metadata: {
          scope: 'sales',
          distributorId: salesLogin.agent.distributorId,
          salesAgentId: salesLogin.agent.id,
        },
      });

      const { ensureUserStorefrontSlug } = await import('@/lib/marketplace/storefrontSlug');
      const storefrontSlug = await ensureUserStorefrontSlug(salesLogin.agent.distributorId);

      return NextResponse.json(
        {
          token: salesLogin.token,
          actor: 'sales',
          membershipAccess: 'active',
          storefrontSlug: storefrontSlug || null,
          distributorId: salesLogin.agent.distributorId,
          user: salesLogin.user,
          salesAgent: salesLogin.agent,
          buyers: salesLogin.buyers,
        },
        {
          status: 200,
          headers: { ...headers, 'Cache-Control': 'no-store, no-cache, must-revalidate, private' },
        },
      );
    });
  } catch (error) {
    console.error('[sales-login]', error);
    return NextResponse.json(
      { error: 'An unexpected error occurred. Please try again.' },
      { status: 500, headers },
    );
  }
}
