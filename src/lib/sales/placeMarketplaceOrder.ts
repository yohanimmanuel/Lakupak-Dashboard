import { NextRequest, NextResponse } from 'next/server';

import { NotificationService } from '@/app/api/graphql/modules/notifications';
import { prisma } from '@/lib/db';
import { runInteractiveTransaction } from '@/lib/interactiveTransaction';
import { enqueueSideEffect } from '@/lib/sideEffectQueue';
import { getOfferForClientAndProduct } from '@/lib/offers/getOfferForClientAndProduct';
import { getAssignedBuyer, type SalesAgentSession } from '@/lib/sales/marketplaceSession';
import {
  appendItemsToPendingOrder,
  buildOrderItemCreateData,
  resolveEstimatedDeliveryForDistributor,
  resolveLinePricing,
  type OrderItemInput,
} from '@/services/mobileOrders/mobileOrdersService';
import { computeTotalQtyNeededWithBuyXGetY } from '@/domain/marketplace/orderItemRules';
import { assessLoadedVariant } from '@/services/variantService';
import { syncOrderToBuyerProfile } from '@/utils/buyerSync';
import { getSecurityHeaders } from '@/utils/auth-security';
import {
  orderFlowVariantOptionsInclude,
  resolveMarketplaceStockLevelUnitPrice,
} from '@/utils/marketplaceSegmentPrice';
import {
  trackOfferUsage,
  trackOfferUsageForAllTypes,
  updateOfferStatusesBasedOnLimits,
  validateOfferForProduct,
} from '@/utils/offerValidation';
import { resolveMoqInPieces } from '@/utils/promotionUtils';
import { broadcastOrderUpdate } from '@/utils/websocketBroadcast';

function decimalToNumber(value: unknown): number {
  if (value === null || value === undefined) return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'string') return Number.parseFloat(value) || 0;
  if (typeof value === 'object') {
    const record = value as { toNumber?: () => number; toString?: () => string };
    if (typeof record.toNumber === 'function') return record.toNumber();
    if (typeof record.toString === 'function') return Number.parseFloat(record.toString()) || 0;
  }
  return Number(value) || 0;
}

function readItems(value: unknown): OrderItemInput[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is OrderItemInput => Boolean(item) && typeof item === 'object');
}

/**
 * Places one order on the buyer selected in the salesman session.
 * Contact fields come from that buyer record. Prices are resolved on the server.
 */
export async function createSalesAgentOrder(
  request: NextRequest,
  session: SalesAgentSession,
): Promise<NextResponse> {
  const headers = getSecurityHeaders();

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400, headers });
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400, headers });
  }

  const appendToOrderIdEarly = typeof body.appendToOrderId === 'string' ? body.appendToOrderId.trim() : '';
  let requestedBuyerId = typeof body.buyerId === 'string' ? body.buyerId.trim() : session.buyerId || '';
  if (!requestedBuyerId && appendToOrderIdEarly) {
    const existing = await prisma.order.findUnique({
      where: { orderId: appendToOrderIdEarly },
      select: { buyerId: true, userId: true },
    });
    if (existing?.buyerId && existing.userId === session.distributorId) {
      requestedBuyerId = existing.buyerId;
    }
  }
  const assignedBuyer = requestedBuyerId
    ? await getAssignedBuyer(session.salesAgentId, session.distributorId, requestedBuyerId)
    : null;
  if (!assignedBuyer) {
    return NextResponse.json(
      { error: 'Choose a client before placing an order', code: 'BUYER_REQUIRED' },
      { status: 409, headers },
    );
  }

  const orderId = typeof body.orderId === 'string' ? body.orderId.trim() : '';
  const orderItems = readItems(body.orderItems);
  const appendToOrderId = typeof body.appendToOrderId === 'string' ? body.appendToOrderId.trim() : '';
  if (appendToOrderId) {
    return appendItemsToPendingOrder({
      appendToOrderId,
      orderItems,
      storefrontId: session.distributorId,
      owner: { actor: 'sales', buyerId: assignedBuyer.buyerId },
    });
  }
  if (!orderId || orderItems.length === 0) {
    return NextResponse.json({ error: 'Order ID and items are required' }, { status: 400, headers });
  }

  const buyer = assignedBuyer;
  const distributorId = session.distributorId;

  const productIds = orderItems.map((item) => String(item.productId));
  const products = await prisma.product.findMany({
    where: { productId: { in: productIds }, userId: distributorId },
    include: { variants: true, variantOptions: orderFlowVariantOptionsInclude },
  });
  const productById = new Map(products.map((product) => [product.productId, product]));

  for (const item of orderItems) {
    const product = productById.get(String(item.productId));
    const assessment = assessLoadedVariant(
      product ?? null,
      String(item.productId),
      typeof item.variantId === 'number' ? item.variantId : undefined,
      undefined,
      parseInt(String(item.packageQuantity || 1), 10),
      String(item.packageType || 'Pieces'),
      parseInt(String(item.piecesPerPackage || 1), 10),
    );
    if (!assessment.isValid) {
      return NextResponse.json({ error: assessment.error || 'Invalid variant' }, { status: 400, headers });
    }

    const variantOption =
      product?.variantOptions.find((option) => option.id === item.variantId) ||
      product?.variantOptions.find((option) => option.isDefault) ||
      product?.variantOptions[0];
    if (!product || !variantOption) {
      return NextResponse.json({ error: `Product not found: ${item.productId}` }, { status: 400, headers });
    }

    const piecesPerPackage = parseInt(String(item.piecesPerPackage || 1), 10);
    const packageQuantity = parseInt(String(item.packageQuantity || 1), 10);
    let orderedPieces = packageQuantity * piecesPerPackage;
    let totalQtyNeeded = orderedPieces;
    const productOffer = await getOfferForClientAndProduct(buyer.buyerId, product.productId, {
      userId: distributorId,
      variantOptionId: variantOption.id ?? null,
      stockLevelName: String(item.packageType || 'Pieces'),
    });
    const freeQty =
      productOffer?.freeQuantity != null && productOffer.freeQuantity > 0
        ? productOffer.freeQuantity
        : productOffer?.discountType === 'buy_x_get_y'
          ? Math.round(productOffer.discountValue)
          : null;
    const buyQty = productOffer?.buyQuantity != null && productOffer.buyQuantity > 0 ? productOffer.buyQuantity : null;
    if (productOffer && buyQty != null && freeQty != null && freeQty > 0) {
      const moqPieces = resolveMoqInPieces({
        packageType: String(item.packageType || 'Pieces'),
        piecesPerPackage,
        moqPieces: variantOption.moq,
        moqByStockLevel: variantOption.moqByStockLevel as Record<string, number> | null,
      });
      const promoQty = computeTotalQtyNeededWithBuyXGetY({
        packageQuantity,
        piecesPerPackage,
        moqPieces,
        promotionDetails: {
          minQuantity: buyQty,
          freeQuantity: freeQty,
        },
      });
      orderedPieces = promoQty.orderedPieces;
      totalQtyNeeded = promoQty.totalQtyNeeded;
    }
    const availableStock = Number(variantOption.stockQuantity) || 0;
    if (availableStock < totalQtyNeeded) {
      return NextResponse.json(
        {
          error: `Insufficient stock for ${product.name}. Available: ${availableStock}, Required: ${totalQtyNeeded} pieces`,
        },
        { status: 400, headers },
      );
    }
  }

  const orderDate = new Date();
  const estimatedDelivery = await resolveEstimatedDeliveryForDistributor(distributorId, orderDate, null, null);
  const deliveryOption = typeof body.deliveryOption === 'string' ? body.deliveryOption : null;
  const shippingLabel = typeof body.shippingMethodLabel === 'string' ? body.shippingMethodLabel : null;

  let order;
  try {
    order = await prisma.order.create({
      data: {
        orderId,
        buyerId: buyer.buyerId,
        buyerIdSnapshot: buyer.buyerId,
        orderDate,
        orderDateSnapshot: orderDate,
        orderStatus: 'Pending',
        paymentStatus: 'Unpaid',
        deliveryMethod: String(body.deliveryMethod || 'Seller/Distributor Delivery'),
        deliveryOption,
        subtotal: 0,
        discounts: 0,
        shippingFee: 0,
        totalAmount: 0,
        paymentTerms: String(body.paymentTerms || 'Cash on Delivery'),
        totalOrders: orderItems.reduce(
          (sum, item) => sum + parseInt(String(item.packageQuantity || 1), 10) * parseInt(String(item.piecesPerPackage || 1), 10),
          0,
        ),
        contactPerson: buyer.owner,
        contactPersonSnapshot: buyer.owner,
        storeName: buyer.storeName,
        storeNameSnapshot: buyer.storeName,
        contactPhone: buyer.phone,
        contactPhoneSnapshot: buyer.phone,
        customerEmail: buyer.email,
        customerEmailSnapshot: buyer.email,
        deliveryAddress: buyer.address,
        deliveryAddressSnapshot: buyer.address,
        shippingMethodLabel: shippingLabel,
        shippingMethod: typeof body.shippingMethod === 'string' ? body.shippingMethod : shippingLabel,
        estimatedArrivalMinDays: estimatedDelivery.estimatedArrivalMinDays,
        estimatedArrivalMaxDays: estimatedDelivery.estimatedArrivalMaxDays,
        estimatedArrivalDate: estimatedDelivery.estimatedArrivalDate,
        preferredPickupDate: deliveryOption === 'self_pickup' && body.preferredPickupDate
          ? new Date(String(body.preferredPickupDate))
          : null,
        preferredPickupTime: deliveryOption === 'self_pickup' && typeof body.preferredPickupTime === 'string'
          ? body.preferredPickupTime
          : null,
        userId: distributorId,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (message.includes('Unique constraint') || message.includes('orderId')) {
      return NextResponse.json({ error: 'This order was already placed' }, { status: 409, headers });
    }
    throw error;
  }

  const currency =
    (await prisma.user.findUnique({ where: { id: distributorId }, select: { currency: true } }))?.currency ?? 'IDR';
  const usedOfferIds: string[] = [];

  try {
    await runInteractiveTransaction(async (tx) => {
      const createdItems = await Promise.all(
        orderItems.map(async (item) => {
          const product = productById.get(String(item.productId));
          if (!product) throw new Error(`Product not found: ${item.productId}`);
          const variantOption =
            product.variantOptions.find((option) => option.id === item.variantId) ||
            product.variantOptions.find((option) => option.isDefault) ||
            product.variantOptions[0];
          if (!variantOption) throw new Error(`No variant for ${item.productId}`);

          const packageQuantity = parseInt(String(item.packageQuantity || 1), 10);
          const piecesPerPackage = parseInt(String(item.piecesPerPackage || 1), 10);
          const stockLevelUnitPrice = resolveMarketplaceStockLevelUnitPrice(
            product, variantOption, buyer.businessType,
            String(item.packageType || 'Pieces'), piecesPerPackage,
          );
          const offerValidation = await validateOfferForProduct(
            product.productId,
            null,
            0,
            packageQuantity * piecesPerPackage,
            tx,
            packageQuantity,
            {
              id: variantOption.id,
              sellingPrice: stockLevelUnitPrice,
              moq: variantOption.moq,
            },
            buyer.buyerId,
            String(item.packageType || 'Pieces'),
          );
          if (offerValidation.isValid && offerValidation.offerId && !usedOfferIds.includes(offerValidation.offerId)) {
            usedOfferIds.push(offerValidation.offerId);
            if (offerValidation.applicableDiscountTypes?.length) {
              await trackOfferUsageForAllTypes(offerValidation.offerId, offerValidation.applicableDiscountTypes, null, tx);
            } else if (offerValidation.discountTypeId) {
              await trackOfferUsage(
                offerValidation.offerId,
                offerValidation.discountTypeId,
                null,
                offerValidation.discountAmount || 0,
                tx,
              );
            }
          }

          const linePricing = resolveLinePricing({ offerValidation, baseUnitPrice: stockLevelUnitPrice });
          const variantNameSnapshot = variantOption.attributes
            ? Object.entries(variantOption.attributes as Record<string, string>)
                .map(([key, value]) => `${key}: ${value}`)
                .join(', ')
            : item.variantName || 'Default';

          return tx.orderItem.create({
            data: buildOrderItemCreateData({
              orderId: order.orderId,
              item,
              product,
              variantOption,
              piecesPerPackage,
              packageQuantity,
              variantNameSnapshot,
              currencySnapshot: currency,
              offerValidation,
              resolvedUnitPrice: linePricing.unitPrice,
              pricingSource: linePricing.pricingSource,
            }),
          });
        }),
      );

      const resolvedSubtotal = createdItems.reduce((sum, row) => sum + Number(row.subtotal || 0), 0);
      const anyPending = createdItems.some((row) => !(Number(row.subtotal) > 0));
      await tx.order.update({
        where: { id: order.id },
        data: {
          subtotal: resolvedSubtotal,
          totalAmount: anyPending ? 0 : resolvedSubtotal,
        },
      });
    });
  } catch (error) {
    await prisma.order.delete({ where: { id: order.id } }).catch(() => undefined);
    const message = error instanceof Error ? error.message : 'Failed to create order';
    return NextResponse.json({ error: message }, { status: 400, headers });
  }

  if (usedOfferIds.length > 0) {
    await updateOfferStatusesBasedOnLimits(usedOfferIds);
  }

  try {
    await NotificationService.createOrderNotification(
      distributorId,
      order.orderId,
      'Pending',
      buyer.storeName || 'Unknown Store',
      0,
    );
  } catch (error) {
    console.error('[sales order] notification failed', error);
  }

  try {
    await syncOrderToBuyerProfile(buyer.buyerId, distributorId);
  } catch (error) {
    console.error('[sales order] buyer profile sync failed', error);
  }

  enqueueSideEffect('broadcastOrderUpdate(salesOrder)', async () => broadcastOrderUpdate([order.orderId]), { retries: 2 });

  const created = await prisma.order.findUnique({
    where: { id: order.id },
    include: { orderItemsRel: { include: { product: true } } },
  });

  return NextResponse.json(
    { success: true, order: created, orders: created ? [created] : [] },
    { status: 201, headers: { ...headers, 'Cache-Control': 'no-store, no-cache, must-revalidate, private' } },
  );
}

export async function listSalesAgentOrders(session: SalesAgentSession, page: number, limit: number) {
  const headers = getSecurityHeaders();
  const links = await prisma.salesAgentClient.findMany({
    where: { salesAgentId: session.salesAgentId, buyer: { userId: session.distributorId } },
    select: { buyer: { select: { buyerId: true, storeName: true, owner: true, status: true } } },
  });
  const buyers = links
    .map((link) => link.buyer)
    .filter((buyer) => !['inactive', 'blocked', 'suspended'].includes(String(buyer.status || '').trim().toLowerCase()));
  const buyerById = new Map(buyers.map((buyer) => [buyer.buyerId, buyer]));
  if (buyerById.size === 0) {
    return NextResponse.json(
      { orders: [], pagination: { page, limit, total: 0, pages: 0 } },
      { headers },
    );
  }

  const where = {
    buyerId: { in: [...buyerById.keys()] },
    userId: session.distributorId,
    isDeleted: false,
  };
  const [orders, total] = await Promise.all([
    prisma.order.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { orderDate: 'desc' },
      include: {
        user: { include: { company: true } },
        orderItemsRel: { include: { product: true } },
        returnRequests: {
          orderBy: { createdAt: 'desc' },
          include: { items: true },
        },
      },
    }),
    prisma.order.count({ where }),
  ]);

  const serialized = orders.map((order) => {
    const { orderItemsRel, returnRequests, ...rest } = order;
    const buyerProfile = order.buyerId ? buyerById.get(order.buyerId) : undefined;
    return {
      ...rest,
      buyerStoreName: buyerProfile?.storeName || order.storeName || '',
      buyerOwner: buyerProfile?.owner || order.contactPerson || '',
      subtotal: decimalToNumber(order.subtotal),
      discounts: decimalToNumber(order.discounts),
      shippingFee: decimalToNumber(order.shippingFee),
      totalAmount: decimalToNumber(order.totalAmount),
      returnCreditAmount:
        order.returnCreditAmount == null ? null : decimalToNumber(order.returnCreditAmount),
      orderItems: (orderItemsRel ?? []).map((item) => ({
        id: item.id,
        productId: item.productId ?? null,
        subtotal: decimalToNumber(item.subtotal),
        packageType: item.packageType,
        piecesPerPackage: item.piecesPerPackage,
        packageQuantity: item.packageQuantity,
        pricePerPackage: item.pricePerPackage == null ? null : decimalToNumber(item.pricePerPackage),
        productName: item.product?.name || item.productNameSnapshot || 'Unknown Product',
        category: item.product?.productType || item.productTypeSnapshot || 'Uncategorized',
        brand: item.product?.brand || 'Unknown Brand',
        description: item.product?.description || '',
        images: item.product?.images || [],
        productDeleted: !item.product,
        productNameSnapshot: item.productNameSnapshot || null,
        productSkuSnapshot: item.productSkuSnapshot || null,
        productTypeSnapshot: item.productTypeSnapshot || null,
        variantNameSnapshot: item.variantNameSnapshot || null,
        offerApplied: item.offerApplied || false,
        offerBadgeSnapshot: item.offerBadgeSnapshot || null,
        offerNameSnapshot: item.offerNameSnapshot || null,
        offerIdSnapshot: item.offerIdSnapshot || null,
        originalPriceSnapshot:
          item.originalPriceSnapshot == null ? null : decimalToNumber(item.originalPriceSnapshot),
        discountPercentage: item.discountPercentage == null ? null : decimalToNumber(item.discountPercentage),
        discountAmount: item.discountAmount == null ? null : decimalToNumber(item.discountAmount),
        promotionDetailsSnapshot: item.promotionDetailsSnapshot || null,
        moqSnapshot: item.moqSnapshot || null,
      })),
      returnRequests: (returnRequests ?? []).map((request) => ({
        id: request.id,
        status: request.status,
        reason: request.reason,
        reasonDetail: request.reasonDetail,
        imageUrls: request.imageUrls ?? [],
        creditAmount: request.creditAmount == null ? null : decimalToNumber(request.creditAmount),
        createdAt: request.createdAt?.toISOString() ?? null,
        items: (request.items ?? []).map((item) => ({
          id: item.id,
          orderItemId: item.orderItemId ?? null,
          productId: item.productId ?? null,
          productNameSnapshot: item.productNameSnapshot,
          variantNameSnapshot: item.variantNameSnapshot ?? null,
          packageType: item.packageType ?? null,
          piecesPerPackage: Math.max(1, Number(item.piecesPerPackage) || 1),
          quantityReturned: Math.max(0, Number(item.quantityReturned) || 0),
          unitPriceSnapshot: decimalToNumber(item.unitPriceSnapshot),
          lineCreditAmount: decimalToNumber(item.lineCreditAmount),
        })),
      })),
    };
  });

  return NextResponse.json(
    {
      orders: serialized,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    },
    { headers },
  );
}
