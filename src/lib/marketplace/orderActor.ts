import { NextRequest, NextResponse } from 'next/server';

import { runAsAuthedDb } from '@/lib/db';
import { getAssignedBuyer, getAuthenticatedSalesAgent } from '@/lib/sales/marketplaceSession';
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
 * A salesman may act on any order whose buyer is assigned to them.
 */
export async function resolveOrderActor(
  request: NextRequest,
  _options?: { requireBuyer?: boolean },
): Promise<OrderActorResult> {
  const headers = getSecurityHeaders();
  const salesAuth = await getAuthenticatedSalesAgent(request);
  if (salesAuth.ok) {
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

export async function actorOwnsOrder(
  actor: OrderActor,
  order: { buyerId: string | null; userId: number | null },
): Promise<boolean> {
  if (actor.kind === 'marketplace') {
    const ownerId = parseMarketplaceUserIdFromBuyerId(order.buyerId);
    return ownerId != null && ownerId === actor.userId;
  }
  if (!order.buyerId || order.userId !== actor.distributorId) return false;
  const assigned = await getAssignedBuyer(actor.salesAgentId, actor.distributorId, order.buyerId);
  return Boolean(assigned);
}

/** Bind tenant GUCs for the whole order action (status, pay, return, cancel, etc.). */
export function runWithOrderActorDb<T>(actor: OrderActor, fn: () => Promise<T> | T): Promise<T> | T {
  if (actor.kind === 'sales') {
    return runAsAuthedDb(
      {
        userId: actor.distributorId,
        principalType: 'sales',
        storefrontDistributorId: actor.distributorId,
      },
      fn,
    );
  }
  return runAsAuthedDb(
    {
      userId: actor.userId,
      principalType: 'marketplace',
    },
    fn,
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
