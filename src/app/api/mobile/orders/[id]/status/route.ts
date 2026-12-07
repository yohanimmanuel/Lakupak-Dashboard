import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@/lib/prisma-generated';
import { prisma } from '@/lib/db';
import { getSecurityHeaders } from '@/utils/auth-security';
import { broadcastOrderUpdate, broadcastNotification } from '@/utils/websocketBroadcast';
import {
  actorAudit,
  actorMarketplaceUserId,
  actorOwnsOrder,
  actorRateKey,
  resolveOrderActor,
  runWithOrderActorDb,
} from '@/lib/marketplace/orderActor';
import { sendExpoPushToMarketplaceUser } from '@/utils/expoPush';
import { translateMarketplaceBuyerOrderStatus } from '@/utils/marketplacePushTranslations';
import { NotificationService } from '@/app/api/graphql/modules/notifications';
import { marketplaceMutationRateLimiter } from '@/utils/rateLimiter';
import { auditOrder } from '@/lib/audit';

const decimalToNumber = (value: unknown): number => {
  if (value === null || value === undefined) return 0;
  if (typeof value === 'number') return value;
  if (typeof value === 'string') return parseFloat(value) || 0;
  if (typeof value === 'object' && value !== null) {
    if (typeof (value as { toNumber?: () => number }).toNumber === 'function') {
      return (value as { toNumber: () => number }).toNumber();
    }
    if (typeof (value as { toString?: () => string }).toString === 'function') {
      return parseFloat((value as { toString: () => string }).toString()) || 0;
    }
  }
  return Number(value) || 0;
};

/**
 * PUT /api/mobile/orders/[id]/status
 * Body: { status: 'Received' }
 * Marks order as received by the buyer (marketplace). Sets orderStatus to Received and receivedAt.
 */
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const headers = getSecurityHeaders();

  try {
    const resolved = await resolveOrderActor(request);
    if (!resolved.ok) return resolved.response;
    const actor = resolved.actor;

    return runWithOrderActorDb(actor, async () => {
    const marketplaceUserId = actorMarketplaceUserId(actor);

    const rateLimitResponse = await marketplaceMutationRateLimiter(request, actorRateKey(actor), 'order-mark-received');
    if (rateLimitResponse) return rateLimitResponse;

    const { id } = await params;
    const rawId = String(id ?? '').trim();
    const numericId = /^\d+$/.test(rawId) ? Number(rawId) : NaN;

    const body = await request.json().catch(() => ({}));
    const status = body.status;
    if (status !== 'Received') {
      return NextResponse.json(
        { error: 'Only status "Received" is allowed' },
        { status: 400, headers }
      );
    }

    // Order details send the numeric id. The purchases list sends the business order id.
    const order = Number.isFinite(numericId) && numericId >= 1
      ? await prisma.order.findUnique({ where: { id: numericId } })
      : rawId
        ? await prisma.order.findUnique({ where: { orderId: rawId } })
        : null;

    if (!order) {
      return NextResponse.json(
        { error: 'Order not found' },
        { status: 404, headers }
      );
    }

    if (!(await actorOwnsOrder(actor, order))) {
      return NextResponse.json(
        { error: 'You can only update your own orders' },
        { status: 403, headers }
      );
    }

    if (order.orderStatus !== 'Delivered') {
      return NextResponse.json(
        { error: 'Only delivered orders can be marked as received' },
        { status: 400, headers }
      );
    }

    try {
      await prisma.order.update({
        where: {
          id: order.id,
          orderStatus: 'Delivered',
        },
        data: {
          orderStatus: 'Received',
          receivedAt: new Date(),
        },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025') {
        return NextResponse.json(
          { error: 'Order status has changed, please refresh' },
          { status: 409, headers }
        );
      }
      throw err;
    }

    // Broadcast so dashboard/live views refresh
    try {
      await broadcastOrderUpdate([order.orderId]);
    } catch {
      // Ignore broadcast errors
    }

    // Notify distributor: "Order Received" only when marketplace (buyer) triggers it (not when dashboard sets status)
    if (order.userId) {
      try {
        const storeName = order.storeName ?? (order as { storeNameSnapshot?: string }).storeNameSnapshot ?? 'Unknown Store';
        await NotificationService.createOrderNotification(
          order.userId,
          order.orderId,
          'Received',
          storeName,
          decimalToNumber(order.totalAmount)
        );
      } catch {
        // Don't fail the status update if notification fails
      }
    }

    // Notify marketplace buyer with "Order Received" only (Expo first; WebSocket fallback when no Expo tokens).
    // Do not use generic "order update" for Received — use only this dedicated notification.
    if (marketplaceUserId != null) {
      try {
        const receivedTranslations = translateMarketplaceBuyerOrderStatus({
          orderId: order.orderId,
          status: 'Received',
        });
        const payload = { orderId: order.orderId, orderStatus: 'Received', type: 'order' };
        const { tokenCount } = await sendExpoPushToMarketplaceUser(
          marketplaceUserId,
          receivedTranslations,
          payload,
        );
        if (tokenCount === 0) {
          await broadcastNotification(
            'order',
            receivedTranslations.en.title,
            receivedTranslations.en.body,
            payload,
            marketplaceUserId,
            'marketplace',
          );
        }
      } catch {
        // Don't fail the status update if notification fails
      }
    }

    const auditActor = actorAudit(actor);
    auditOrder(request, {
      action: 'status_change',
      resourceId: order.orderId,
      actorId: auditActor.actorId,
      actorType: auditActor.actorType,
      metadata: { fromStatus: order.orderStatus, toStatus: 'Received' },
    });

    return NextResponse.json(
      { message: 'Order marked as received successfully!' },
      { status: 200, headers }
    );
    });
  } catch (error) {
    console.error('[mobile/orders/[id]/status] PUT error', error);
    return NextResponse.json(
      { error: 'Failed to update order status' },
      { status: 500, headers }
    );
  }
}
