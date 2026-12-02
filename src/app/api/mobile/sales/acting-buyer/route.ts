import { NextRequest, NextResponse } from 'next/server';

import { auditAuth } from '@/lib/audit';
import {
  getAuthenticatedSalesAgent,
  listAssignedBuyers,
  signSalesAccessToken,
} from '@/lib/sales/marketplaceSession';
import { getSecurityHeaders } from '@/utils/auth-security';

export async function POST(request: NextRequest) {
  const headers = getSecurityHeaders();
  const auth = await getAuthenticatedSalesAgent(request);
  if (!auth.ok) {
    return NextResponse.json({ error: 'Invalid or expired token' }, { status: 401, headers });
  }

  let buyerId = '';
  try {
    const body = (await request.json()) as { buyerId?: unknown };
    buyerId = typeof body.buyerId === 'string' ? body.buyerId.trim() : '';
  } catch {
    return NextResponse.json({ error: 'Invalid request format' }, { status: 400, headers });
  }
  if (!buyerId) {
    return NextResponse.json({ error: 'Choose a client' }, { status: 400, headers });
  }

  const buyers = await listAssignedBuyers(auth.session.salesAgentId, auth.session.distributorId);
  const buyer = buyers.find((row) => row.buyerId === buyerId);
  if (!buyer) {
    return NextResponse.json({ error: 'That client is not assigned to you' }, { status: 403, headers });
  }

  const token = signSalesAccessToken(
    { loginId: auth.session.loginId, userId: auth.session.distributorId },
    buyer.buyerId,
  );
  auditAuth(request, {
    action: 'login',
    actorType: 'sales',
    actorId: auth.session.loginId,
    success: true,
    metadata: { scope: 'sales-client', buyerId: buyer.buyerId },
  });

  return NextResponse.json(
    { token, buyer },
    { headers: { ...headers, 'Cache-Control': 'no-store' } },
  );
}
