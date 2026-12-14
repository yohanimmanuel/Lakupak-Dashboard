import { NextRequest, NextResponse } from 'next/server';
import { runAsAuthedDb } from '@/lib/db';
import { getAuthenticatedUserId, getAuthenticatedMarketplaceUserId } from '@/utils/auth-helpers';
import { getOrdersHandler } from './getOrders';
import { updateOrderHandler } from './updateOrder';
import { deleteOrderHandler } from './deleteOrder';
import { createDistributorOrderHandler } from './createDistributorOrder';

/**
 * Order REST mutations: bind tenant GUCs for dashboard, marketplace, or sales.
 * Never run the handler bare under GUC mode — marketplace cancel used to hit
 * "Database security context missing" when getAuthenticatedUserId returned null.
 */
async function withOrderMutationDb(
  request: NextRequest,
  fn: () => Promise<NextResponse>,
): Promise<NextResponse> {
  const userId = await getAuthenticatedUserId(request);
  if (userId) {
    return runAsAuthedDb({ userId, principalType: 'dashboard' }, fn) as Promise<NextResponse>;
  }

  const { getAuthenticatedSalesAgent } = await import('@/lib/sales/marketplaceSession');
  const salesAuth = await getAuthenticatedSalesAgent(request);
  if (salesAuth.ok) {
    return runAsAuthedDb(
      {
        userId: salesAuth.session.distributorId,
        principalType: 'sales',
        storefrontDistributorId: salesAuth.session.distributorId,
      },
      fn,
    ) as Promise<NextResponse>;
  }
  if (salesAuth.reason === 'invalid' || salesAuth.reason === 'inactive') {
    return NextResponse.json({ error: 'Invalid or expired token' }, { status: 401 });
  }

  const marketplaceAuth = await getAuthenticatedMarketplaceUserId(request);
  if (marketplaceAuth.ok) {
    return runAsAuthedDb(
      {
        userId: marketplaceAuth.userId,
        principalType: 'marketplace',
        storefrontDistributorId: marketplaceAuth.distributorId,
      },
      fn,
    ) as Promise<NextResponse>;
  }

  // No principal — handler returns its own Unauthorized without tenant queries.
  return fn();
}

export async function GET(request: NextRequest) {
  // getOrdersHandler already wraps runWithDbSecurityContext.
  return getOrdersHandler(request);
}

export async function POST(request: NextRequest) {
  return withOrderMutationDb(request, () => createDistributorOrderHandler(request));
}

export async function PUT(request: NextRequest) {
  return withOrderMutationDb(request, () => updateOrderHandler(request));
}

export async function DELETE(request: NextRequest) {
  return withOrderMutationDb(request, () => deleteOrderHandler(request));
}
