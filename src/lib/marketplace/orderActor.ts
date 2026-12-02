import { NextRequest, NextResponse } from 'next/server';

import { getAuthenticatedSalesAgent } from '@/lib/sales/marketplaceSession';
import { getSecurityHeaders } from '@/utils/auth-security';
import { getAuthenticatedMarketplaceUserId } from '@/utils/auth-helpers';
import { parseMarketplaceUserIdFromBuyerId } from '@/utils/buyerSync';

export type OrderActor =
  | { kind: 'marketplace'; userId: number }
  | {
      kind: 'sales';
      loginId: number;
      buyerId: string | null;
      distributorId: number;
      salesAgentId: string;
    };

export type OrderActorResult =
  | { ok: true; actor: OrderActor }
  | { ok: false; response: NextResponse };

/**
 * Buyer and salesman share the marketplace order actions.
 * A salesman may act only for the client selected in their session.
 */
export async function resolveOrderActor(
  request: NextRequest,
  options?: { requireBuyer?: boolean },
): Promise<OrderActorResult> {
  const headers = getSecurityHeaders();
  const requireBuyer = options?.requireBuyer !== false;
  const salesAuth = await getAuthenticatedSalesAgent(request);
  if (salesAuth.ok) {
    if (requireBuyer && !salesAuth.session.buyerId) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: 'Choose a client before continuing', code: 'BUYER_REQUIRED' },
          { status: 409, headers },
        ),
      };
    }
    return {
      ok: true,
      actor: {
        kind: 'sales',
        loginId: salesAuth.session.loginId,
        buyerId: salesAuth.session.buyerId,
        distributorId: salesAuth.session.distributorId,
        salesAgentId: salesAuth.session.salesAgentId,
      },
    };
  }
  if (salesAuth.reason === 'invalid' || salesAuth.reason === 'inactive') {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Invalid or expired token' }, { status: 401, headers }),
    };
  }

  const auth = await getAuthenticatedMarketplaceUserId(request);
  if (!auth.ok) {
    if (auth.reason === 'suspended') {
      return {
        ok: false,
        response: NextResponse.json({ error: 'Account suspended' }, { status: 403, headers }),
      };
    }
    return {
      ok: false,
      response: NextResponse.json({ error: 'Invalid or expired token' }, { status: 401, headers }),
    };
  }
  return { ok: true, actor: { kind: 'marketplace', userId: auth.userId } };
}

export function actorOwnsOrder(
  actor: OrderActor,
  order: { buyerId: string | null; userId: number | null },
): boolean {
  if (actor.kind === 'marketplace') {
    const ownerId = parseMarketplaceUserIdFromBuyerId(order.buyerId);
    return ownerId != null && ownerId === actor.userId;
  }
  return (
    actor.buyerId != null &&
    order.buyerId === actor.buyerId &&
    order.userId === actor.distributorId
  );
}

export function actorRateKey(actor: OrderActor): number {
  return actor.kind === 'marketplace' ? actor.userId : actor.loginId;
}

export function actorAudit(actor: OrderActor): { actorId: number; actorType: 'marketplace' | 'sales' } {
  return actor.kind === 'marketplace'
    ? { actorId: actor.userId, actorType: 'marketplace' }
    : { actorId: actor.loginId, actorType: 'sales' };
}

/** Marketplace push target. Sales orders have no MarketplaceUser. */
export function actorMarketplaceUserId(actor: OrderActor): number | null {
  return actor.kind === 'marketplace' ? actor.userId : null;
}
