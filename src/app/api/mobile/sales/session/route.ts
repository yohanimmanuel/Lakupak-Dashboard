import { NextRequest, NextResponse } from 'next/server';

import { runAsAuthedDb } from '@/lib/db';
import { getAuthenticatedSalesAgent, listAssignedBuyers } from '@/lib/sales/marketplaceSession';
import { getSecurityHeaders } from '@/utils/auth-security';

export async function GET(request: NextRequest) {
  const headers = getSecurityHeaders();
  const auth = await getAuthenticatedSalesAgent(request);
  if (!auth.ok) {
    return NextResponse.json({ error: 'Invalid or expired token' }, { status: 401, headers });
  }

  return runAsAuthedDb(
    {
      userId: auth.session.distributorId,
      principalType: 'dashboard',
      storefrontDistributorId: auth.session.distributorId,
    },
    async () => {
      const buyers = await listAssignedBuyers(auth.session.salesAgentId, auth.session.distributorId);
      return NextResponse.json(
        {
          actor: 'sales',
          agent: {
            id: auth.session.salesAgentId,
            loginId: auth.session.loginId,
            name: auth.session.name,
            email: auth.session.email,
            distributorId: auth.session.distributorId,
          },
          buyer: auth.session.buyer,
          buyers,
        },
        { headers: { ...headers, 'Cache-Control': 'no-store' } },
      );
    },
  );
}
