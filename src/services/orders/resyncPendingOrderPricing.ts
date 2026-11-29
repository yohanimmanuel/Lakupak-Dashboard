import { prisma } from '@/lib/db';
import { broadcastOrderUpdate } from '@/utils/websocketBroadcast';
import { syncOrderItemPricingFromCatalog } from '@/services/orders/resolvePendingOrderItemPricing';
import { syncOrderToBuyerProfile } from '@/utils/buyerSync';

/**
 * Persist live catalog/offer prices onto order lines for this distributor.
 * Applies to every order status (orders module only — not product catalog).
 * Await this from offer activate/deactivate so dashboard + marketplace see
 * the new amounts on the next fetch.
 */
export async function resyncOrdersPricingForDistributor(params: {
  userId: number;
  productId?: string | null;
  buyerId?: string | null;
  categoryId?: string | null;
}): Promise<string[]> {
  const userId = Number(params.userId);
  if (!Number.isFinite(userId) || userId <= 0) return [];

  const productId = params.productId?.trim() || null;
  const buyerId = params.buyerId?.trim() || null;
  const categoryId = params.categoryId?.trim() || null;

  let productIdsFilter: string[] | null = productId ? [productId] : null;
  if (!productIdsFilter && categoryId) {
    const categoryProducts = await prisma.product.findMany({
      where: {
        userId,
        OR: [{ merchandisingCategorySlug: categoryId }, { productType: categoryId }],
      },
      select: { productId: true },
      take: 500,
    });
    productIdsFilter = categoryProducts.map((row) => row.productId);
  }

  const orders = await prisma.order.findMany({
    where: {
      userId,
      isDeleted: false,
      ...(buyerId ? { buyerId } : {}),
      ...(productIdsFilter && productIdsFilter.length > 0
        ? { orderItemsRel: { some: { productId: { in: productIdsFilter } } } }
        : {}),
    },
    select: {
      orderId: true,
      buyerId: true,
      userId: true,
    },
    take: 500,
  });

  if (orders.length === 0) return [];

  const touched: string[] = [];
  const buyersToSync = new Set<string>();

  for (const order of orders) {
    try {
      const preview = await syncOrderItemPricingFromCatalog({
        orderId: order.orderId,
        userId,
        buyerId: order.buyerId,
        persist: true,
      });
      if (preview && preview.updates.length > 0) {
        touched.push(order.orderId);
        if (order.buyerId) buyersToSync.add(order.buyerId);
      }
    } catch (err) {
      console.error('[resyncOrdersPricing] failed', order.orderId, err);
    }
  }

  if (touched.length > 0) {
    try {
      await broadcastOrderUpdate(touched);
    } catch (err) {
      console.error('[resyncOrdersPricing] broadcast failed', err);
    }
  }

  for (const bid of buyersToSync) {
    try {
      await syncOrderToBuyerProfile(bid, userId);
    } catch (err) {
      console.error('[resyncOrdersPricing] buyer sync failed', bid, err);
    }
  }

  return touched;
}

/** @deprecated Use resyncOrdersPricingForDistributor — kept for existing imports. */
export const resyncPendingOrdersPricingForDistributor = resyncOrdersPricingForDistributor;
