import { NextRequest, NextResponse } from 'next/server';
import { getSecurityHeaders } from '../../../../utils/auth-security';
import { createMobileMarketplaceOrders, getMobileMarketplaceOrders, updatePendingOrderDetails } from '@/services/mobileOrders/mobileOrdersService';
import { orderCreationRateLimiter, orderQueryRateLimiter } from '@/utils/rateLimiter';
import { auditOrder } from '@/lib/audit';

export const maxDuration = 120;


// GET /api/mobile/orders - Get mobile marketplace user's orders
export async function GET(request: NextRequest) {
  const headers = getSecurityHeaders();
  
  try {
    const { getAuthenticatedSalesAgent } = await import('@/lib/sales/marketplaceSession');
    const salesAuth = await getAuthenticatedSalesAgent(request);
    if (salesAuth.ok) {
      const page = Number(request.nextUrl.searchParams.get('page') || '1');
      const limit = Number(request.nextUrl.searchParams.get('limit') || '10');
      if (page < 1 || limit < 1 || limit > 100) {
        return NextResponse.json({ error: 'Invalid pagination parameters' }, { status: 400, headers });
      }
      const { listSalesAgentOrders } = await import('@/lib/sales/placeMarketplaceOrder');
      const { runAsAuthedDb } = await import('@/lib/db');
      return runAsAuthedDb(
        {
          userId: salesAuth.session.distributorId,
          principalType: 'dashboard',
          storefrontDistributorId: salesAuth.session.distributorId,
        },
        () => listSalesAgentOrders(salesAuth.session, page, limit),
      );
    }
    if (salesAuth.reason === 'invalid' || salesAuth.reason === 'inactive') {
      return NextResponse.json({ error: 'Invalid or expired token' }, { status: 401, headers });
    }

    const { getAuthenticatedMarketplaceUserId } = await import('@/utils/auth-helpers');
    const auth = await getAuthenticatedMarketplaceUserId(request);
    if (!auth.ok) {
      if (auth.reason === 'suspended') {
        return NextResponse.json({ error: 'Account suspended' }, { status: 403, headers });
      }
      return NextResponse.json({ error: 'Invalid or expired token' }, { status: 401, headers });
    }
    const tokenUserId = auth.userId;

    const rateLimitResponse = await orderQueryRateLimiter(request, tokenUserId);
    if (rateLimitResponse) return rateLimitResponse;

    const { runWithDbSecurityContext } = await import('@/lib/db');
    return runWithDbSecurityContext(
      {
        userId: tokenUserId,
        principalType: 'marketplace',
        bypassRls: true,
        skipRateLimit: true,
        storefrontDistributorId: auth.distributorId,
      },
      () => getMobileMarketplaceOrders(request, tokenUserId, auth.distributorId),
    );
  } catch (error) {
    return NextResponse.json(
      { error: 'Failed to fetch orders' },
      { status: 500, headers }
    );
  }
}

// POST /api/mobile/orders - Create new order for mobile marketplace user
export async function POST(request: NextRequest) {
  const headers = getSecurityHeaders();
  
  try {
    const { getAuthenticatedSalesAgent } = await import('@/lib/sales/marketplaceSession');
    const salesAuth = await getAuthenticatedSalesAgent(request);
    if (salesAuth.ok) {
      const { createSalesAgentOrder } = await import('@/lib/sales/placeMarketplaceOrder');
      const { runWithDbSecurityContext } = await import('@/lib/db');
      const response = await runWithDbSecurityContext(
        {
          userId: salesAuth.session.distributorId,
          principalType: 'dashboard',
          bypassRls: true,
          skipRateLimit: true,
          storefrontDistributorId: salesAuth.session.distributorId,
        },
        () => createSalesAgentOrder(request, salesAuth.session),
      );
      auditOrder(request, {
        action: 'create',
        actorId: salesAuth.session.loginId,
        actorType: 'sales',
        success: response.ok,
        metadata: { salesAgentId: salesAuth.session.salesAgentId, buyerId: salesAuth.session.buyerId },
      });
      return response;
    }
    if (salesAuth.reason === 'invalid' || salesAuth.reason === 'inactive') {
      return NextResponse.json({ error: 'Invalid or expired token' }, { status: 401, headers });
    }

    const { getAuthenticatedMarketplaceUserId } = await import('@/utils/auth-helpers');
    const auth = await getAuthenticatedMarketplaceUserId(request);
    if (!auth.ok) {
      if (auth.reason === 'suspended') {
        return NextResponse.json({ error: 'Account suspended' }, { status: 403, headers });
      }
      return NextResponse.json({ error: 'Invalid or expired token' }, { status: 401, headers });
    }
    const tokenUserId = auth.userId;

    const rateLimitResponse = await orderCreationRateLimiter(request, tokenUserId);
    if (rateLimitResponse) return rateLimitResponse;

    // Keep marketplace bypass GUC alive for the whole create (enterWith alone can drop).
    const { runWithDbSecurityContext } = await import('@/lib/db');
    const response = await runWithDbSecurityContext(
      {
        userId: tokenUserId,
        principalType: 'marketplace',
        bypassRls: true,
        skipRateLimit: true,
        storefrontDistributorId: auth.distributorId,
      },
      () => createMobileMarketplaceOrders(request, tokenUserId),
    );

    // Best-effort: capture the created order id from the response for the audit trail.
    let createdOrderId: string | undefined;
    try {
      const data = await response.clone().json();
      createdOrderId =
        data?.order?.orderId ??
        data?.orderId ??
        (Array.isArray(data?.orders) ? data.orders[0]?.orderId : undefined);
    } catch {
      // ignore parse errors; still record the action
    }
    auditOrder(request, {
      action: 'create',
      resourceId: createdOrderId,
      actorId: tokenUserId,
      actorType: 'marketplace',
      success: response.ok,
    });

    return response;
  } catch (error) {
    console.error('[mobile/orders] POST error', error);
    return NextResponse.json(
      { error: 'Failed to create order' },
      { status: 500, headers }
    );
  }
}

export async function PATCH(request: NextRequest) {
  const headers = getSecurityHeaders();
  try {
    const { runAsAuthedDb } = await import('@/lib/db');
    const { getAuthenticatedSalesAgent } = await import('@/lib/sales/marketplaceSession');
    const salesAuth = await getAuthenticatedSalesAgent(request);
    if (salesAuth.ok) {
      const response = await runAsAuthedDb(
        {
          userId: salesAuth.session.distributorId,
          principalType: 'dashboard',
          storefrontDistributorId: salesAuth.session.distributorId,
        },
        () =>
          updatePendingOrderDetails(request, {
            actor: 'sales',
            salesAgentId: salesAuth.session.salesAgentId,
            distributorId: salesAuth.session.distributorId,
          }),
      );
      let updatedOrderId: string | undefined;
      try {
        const data = await response.clone().json();
        updatedOrderId = data?.order?.orderId ?? data?.orderId;
      } catch {
        // ignore parse errors; still record the action
      }
      auditOrder(request, {
        action: 'update',
        resourceId: updatedOrderId,
        actorId: salesAuth.session.loginId,
        actorType: 'sales',
        success: response.ok,
        metadata: { salesAgentId: salesAuth.session.salesAgentId, buyerId: salesAuth.session.buyerId },
      });
      return response;
    }
    if (salesAuth.reason === 'invalid' || salesAuth.reason === 'inactive') {
      return NextResponse.json({ error: 'Invalid or expired token' }, { status: 401, headers });
    }

    const { getAuthenticatedMarketplaceUserId } = await import('@/utils/auth-helpers');
    const auth = await getAuthenticatedMarketplaceUserId(request);
    if (!auth.ok) {
      if (auth.reason === 'suspended') {
        return NextResponse.json({ error: 'Account suspended' }, { status: 403, headers });
      }
      return NextResponse.json({ error: 'Invalid or expired token' }, { status: 401, headers });
    }
    const response = await runAsAuthedDb(
      {
        userId: auth.userId,
        principalType: 'marketplace',
        storefrontDistributorId: auth.distributorId,
      },
      () =>
        updatePendingOrderDetails(request, {
          actor: 'marketplace',
          userId: auth.userId,
        }),
    );
    let updatedOrderId: string | undefined;
    try {
      const data = await response.clone().json();
      updatedOrderId =
        data?.order?.orderId ??
        data?.orderId ??
        (Array.isArray(data?.orders) ? data.orders[0]?.orderId : undefined);
    } catch {
      // ignore parse errors; still record the action
    }
    auditOrder(request, {
      action: 'update',
      resourceId: updatedOrderId,
      actorId: auth.userId,
      actorType: 'marketplace',
      success: response.ok,
    });
    return response;
  } catch (error) {
    return NextResponse.json(
      { error: 'Failed to update order', details: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500, headers },
    );
  }
}

