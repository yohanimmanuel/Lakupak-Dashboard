import { NextRequest, NextResponse } from 'next/server';
import { runAsAuthedDb } from '@/lib/db';
import { getAuthenticatedUserId } from '@/utils/auth-helpers';
import { getOrdersHandler } from './getOrders';
import { updateOrderHandler } from './updateOrder';
import { deleteOrderHandler } from './deleteOrder';
import { createDistributorOrderHandler } from './createDistributorOrder';

/**
 * Dashboard order REST CRUD: hold bypass GUCs for the whole handler so FORCE RLS
 * under laku_app matches local postgres (handlers already scope by userId).
 */
async function withDashboardOrderDb(
  request: NextRequest,
  fn: () => Promise<NextResponse>,
): Promise<NextResponse> {
  const userId = await getAuthenticatedUserId(request);
  if (!userId) {
    // Let the handler emit its own auth error shape when it re-checks.
    return fn();
  }
  return runAsAuthedDb({ userId, principalType: 'dashboard' }, fn) as Promise<NextResponse>;
}

export async function GET(request: NextRequest) {
  // getOrdersHandler already wraps runWithDbSecurityContext.
  return getOrdersHandler(request);
}

export async function POST(request: NextRequest) {
  return withDashboardOrderDb(request, () => createDistributorOrderHandler(request));
}

export async function PUT(request: NextRequest) {
  return withDashboardOrderDb(request, () => updateOrderHandler(request));
}

export async function DELETE(request: NextRequest) {
  return withDashboardOrderDb(request, () => deleteOrderHandler(request));
}
