import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getOrderSecurityHeaders } from '@/utils/order-security';
import { getAuthenticatedUserId } from '@/utils/auth-helpers';
import { parseMarketplaceUserIdFromBuyerId, syncOrderToBuyerProfile } from '@/utils/buyerSync';
import {
  broadcastDashboardNotification,
  broadcastNotification,
  broadcastOrderUpdate,
} from '@/utils/websocketBroadcast';
import { sendExpoPushToMarketplaceUser } from '@/utils/expoPush';
import {
  translateMarketplacePricingSent,
  translateMarketplacePricingUpdated,
} from '@/utils/marketplacePushTranslations';
import { broadcastMarketplaceWsFallback } from '@/services/orders/enqueueOrderUpdateSideEffects';
import {
  decimalToNumber,
  isPricingNotifyAllowed,
  isReturnPricingNotifyAllowed,
} from '@/services/orders/utils';
import { syncOrderItemPricingFromCatalog } from '@/services/orders/resolvePendingOrderItemPricing';

class PendingPricingError extends Error {
  pendingCount: number;

  constructor(pendingCount: number) {
    super('PENDING_PRICING');
    this.pendingCount = pendingCount;
  }
}

class ClaimConflictError extends Error {
  constructor() {
    super('CLAIM_CONFLICT');
  }
}

/**
 * POST /api/orders/send-pricing
 * Notify the buyer that PO pricing is ready (first send) or updated (subsequent).
 * Does NOT change order status. Blocked until line prices change after a notify.
 * - Dashboard navbar: confirmation for the distributor
 * - Marketplace app: Expo push (+ WebSocket fallback) for the buyer
 */
export async function POST(request: NextRequest) {
  const headers = getOrderSecurityHeaders();

  try {
    const { runAsAuthedDb } = await import('@/lib/db');
    const authUserId = await getAuthenticatedUserId(request);
    if (authUserId == null) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers });
    }

    return runAsAuthedDb({ userId: authUserId, principalType: 'dashboard' }, async () => {
    const body = (await request.json()) as { orderId?: string; userId?: number };
    const orderId = String(body.orderId || '').trim();
    const userId = Number(body.userId ?? authUserId);

    if (!orderId) {
      return NextResponse.json({ error: 'orderId is required' }, { status: 400, headers });
    }
    if (userId !== authUserId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers });
    }

    const order = await prisma.order.findFirst({
      where: { orderId, userId, isDeleted: false },
      select: {
        orderId: true,
        buyerId: true,
        storeName: true,
        orderStatus: true,
        pricingSentAt: true,
        returnedAt: true,
        returnCreditAmount: true,
        totalAmount: true,
        orderItemsRel: { select: { id: true, subtotal: true, updatedAt: true } },
      },
    });
    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404, headers });
    }

    const returnCreditAmount = decimalToNumber(order.returnCreditAmount);
    const isReturnPricingCase =
      order.orderStatus === 'Returned' && returnCreditAmount > 0;
    if (order.orderStatus !== 'Pending' && !isReturnPricingCase) {
      return NextResponse.json(
        {
          error:
            'Pricing can only be sent while the order is Pending, or Returned with a return credit. Current status does not allow sending pricing.',
        },
        { status: 409, headers },
      );
    }

    const pricePreview = await syncOrderItemPricingFromCatalog({
      orderId: order.orderId,
      userId,
      buyerId: order.buyerId,
      persist: false,
    });
    const pricedItems = order.orderItemsRel ?? [];
    if (!pricePreview || pricedItems.length === 0) {
      return NextResponse.json(
        { error: 'Order has no line items to price.' },
        { status: 409, headers },
      );
    }
    if (pricePreview.anyPending) {
      const pendingCount = pricePreview.updates.length
        ? pricedItems.filter((row) => {
            const next = pricePreview.updates.find((update) => update.id === row.id);
            const subtotal = next ? next.subtotal : Number(row.subtotal);
            return !(subtotal > 0);
          }).length
        : pricedItems.filter((row) => !(Number(row.subtotal) > 0)).length;
      return NextResponse.json(
        {
          error: `Cannot send pricing: ${pendingCount} item(s) still need a price greater than zero.`,
        },
        { status: 409, headers },
      );
    }

    const isPricingUpdate = order.pricingSentAt != null;
    const returnPricingPending = isReturnPricingNotifyAllowed({
      orderStatus: order.orderStatus,
      returnCreditAmount: order.returnCreditAmount,
      returnedAt: order.returnedAt,
      pricingSentAt: order.pricingSentAt,
    });
    const pricingChanged =
      returnPricingPending ||
      pricePreview.updates.length > 0 ||
      isPricingNotifyAllowed(
        order.pricingSentAt,
        pricedItems.map((row) => row.updatedAt),
      );
    if (!pricingChanged) {
      return NextResponse.json(
        {
          error:
            'Pricing already sent for the current amounts. Change a line price before sending an update.',
        },
        { status: 409, headers },
      );
    }

    const orderTotal = decimalToNumber(order.totalAmount);
    const nettAfterReturn = Math.max(0, orderTotal - returnCreditAmount);

    const eventType = isPricingUpdate ? 'pricing_updated' : 'pricing_sent';
    const storeName = order.storeName || 'buyer';
    const dashboardTitle = isPricingUpdate
      ? 'Pricing update sent to buyer'
      : 'Pricing sent to buyer';
    const dashboardMessage = isPricingUpdate
      ? `Updated pricing for order #${order.orderId} was sent to ${storeName}.`
      : `Pricing for order #${order.orderId} was sent to ${storeName}.`;

    try {
      await prisma.$transaction(async (tx) => {
        const persisted = await syncOrderItemPricingFromCatalog({
          orderId: order.orderId,
          userId,
          buyerId: order.buyerId,
          persist: true,
          tx,
        });
        if (!persisted || persisted.anyPending) {
          throw new PendingPricingError(persisted?.pendingCount ?? pricedItems.length);
        }

        // Claim only after the persisted lines are confirmed sendable.
        // A failed claim rolls this transaction's price writes back.
        const claim = await tx.order.updateMany({
          where: {
            orderId: order.orderId,
            userId,
            pricingSentAt: order.pricingSentAt ?? null,
          },
          data: { pricingSentAt: new Date() },
        });
        if (claim.count !== 1) throw new ClaimConflictError();

        await tx.notification.create({
          data: {
            userId,
            type: 'order',
            title: dashboardTitle,
            message: dashboardMessage,
            metadata: {
              orderId: order.orderId,
              type: eventType,
            },
            actionUrl: `/orders/details/${order.orderId}`,
          },
        });
      });
    } catch (err) {
      if (err instanceof PendingPricingError) {
        return NextResponse.json(
          {
            error: `Cannot send pricing: ${err.pendingCount} item(s) still need a price greater than zero.`,
          },
          { status: 409, headers },
        );
      }
      if (err instanceof ClaimConflictError) {
        return NextResponse.json(
          {
            error:
              'Pricing already sent for the current amounts. Change a line price before sending an update.',
          },
          { status: 409, headers },
        );
      }
      throw err;
    }

    // Refresh buyer profile Total Spend / Outstanding from priced order lines.
    if (order.buyerId) {
      try {
        await syncOrderToBuyerProfile(order.buyerId, userId);
      } catch (err) {
        console.error('[send-pricing] syncOrderToBuyerProfile failed', err);
      }
    }

    try {
      await broadcastDashboardNotification(userId);
      await broadcastNotification(
        'order',
        dashboardTitle,
        dashboardMessage,
        { orderId: order.orderId, type: eventType },
        userId,
        'dashboard',
      );
    } catch {
      // best-effort realtime
    }

    const marketplaceUserId = parseMarketplaceUserIdFromBuyerId(order.buyerId);
    if (marketplaceUserId != null) {
      const translations = isReturnPricingCase
        ? translateMarketplacePricingUpdated({
            orderId: order.orderId,
            returnCreditAmount,
            nettAfterReturn,
          })
        : isPricingUpdate
          ? translateMarketplacePricingUpdated({ orderId: order.orderId })
          : translateMarketplacePricingSent({ orderId: order.orderId });
      // `type: 'order'` matches marketplace push/WS handlers; synthetic orderStatus + event
      // distinguish pricing (same pattern as fleet_assigned).
      const payload = {
        orderId: order.orderId,
        type: 'order',
        orderStatus: eventType,
        event: eventType,
        ...(isReturnPricingCase
          ? { returnCreditAmount, nettAfterReturn, returnPricing: true as const }
          : {}),
      };
      try {
        const { tokenCount } = await sendExpoPushToMarketplaceUser(
          marketplaceUserId,
          translations,
          payload,
        );
        if (tokenCount === 0) {
          await broadcastMarketplaceWsFallback(
            marketplaceUserId,
            translations,
            'order',
            payload,
          );
        } else {
          // Also ping in-app WS so foreground marketplace clients refresh.
          await broadcastMarketplaceWsFallback(
            marketplaceUserId,
            translations,
            'order',
            payload,
          );
        }
      } catch (err) {
        console.error('[send-pricing] marketplace notify failed', err);
      }
    }

    try {
      await broadcastOrderUpdate([order.orderId]);
    } catch (err) {
      console.error('[send-pricing] order update broadcast failed', err);
    }

    return NextResponse.json(
      {
        success: true,
        orderId: order.orderId,
        orderStatus: order.orderStatus,
        pricingEvent: eventType,
        isPricingUpdate,
      },
      { status: 200, headers },
    );
    });
  } catch (error) {
    console.error('[send-pricing]', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to send pricing' },
      { status: 500, headers },
    );
  }
}
