import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import type { Prisma } from '@/lib/db';
import { getMembershipAccess } from '@/lib/marketplace/access';
import { getAuthenticatedUserId, getAuthenticatedMarketplaceUserId } from '@/utils/auth-helpers';
import { parseMarketplaceUserIdFromBuyerId } from '@/utils/buyerSync';
import { getOrderSecurityHeaders } from '@/utils/order-security';
import { orderQueryRateLimiter } from '@/utils/rateLimiter';
import { decimalToNumber, isPricingNotifyAllowed, isReturnPricingNotifyAllowed } from './utils';
import { loadPendingOrderPricePreviews, syncOrderItemPricingFromCatalog } from './resolvePendingOrderItemPricing';

type OrdersGetActor =
  | { kind: 'dashboard'; userId: number }
  | { kind: 'marketplace'; userId: number };

async function resolveOrdersGetActor(request: NextRequest): Promise<OrdersGetActor | null> {
  const dashboardId = await getAuthenticatedUserId(request);
  if (dashboardId) return { kind: 'dashboard', userId: dashboardId };

  const marketplace = await getAuthenticatedMarketplaceUserId(request);
  if (marketplace.ok) return { kind: 'marketplace', userId: marketplace.userId };

  return null;
}

export async function getOrdersHandler(request: NextRequest) {
  const headers = getOrderSecurityHeaders();

  try {
    const actor = await resolveOrdersGetActor(request);
    if (!actor) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers });
    }

    const { runWithDbSecurityContext } = await import('@/lib/db');
    return runWithDbSecurityContext(
      {
        userId: actor.userId,
        principalType: actor.kind === 'marketplace' ? 'marketplace' : 'dashboard',
        bypassRls: false,
        skipRateLimit: true,
      },
      () => getOrdersHandlerWithActor(request, actor, headers),
    );
  } catch (error) {
    console.error('[getOrdersHandler] Failed to fetch orders:', error);
    return NextResponse.json({ error: 'Failed to fetch orders' }, { status: 500, headers });
  }
}

async function getOrdersHandlerWithActor(
  request: NextRequest,
  actor: OrdersGetActor,
  headers: HeadersInit,
) {
  try {

    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    const archivedFlag = searchParams.get('archived');
    const checkExists = searchParams.get('checkExists');
    const orderIds = searchParams.get('orderIds');

    const rateLimitResponse = await orderQueryRateLimiter(request, actor.userId);
    if (rateLimitResponse) return rateLimitResponse;

    // Marketplace buyers: single-order read only, ownership required, no catalog price sync.
    if (actor.kind === 'marketplace') {
      if (!id) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers });
      }
      const includeDeleted = searchParams.get('includeDeleted') === 'true';
      const order = await prisma.order.findFirst({
        where: {
          orderId: id,
          ...(includeDeleted ? {} : { isDeleted: false }),
        },
        include: {
          buyer: true,
          user: { include: { company: true } },
          orderItemsRel: { include: { product: true } },
          orderFailedReasons: {
            orderBy: { createdAt: 'asc' },
            select: { id: true, reason: true, detail: true, imageUrls: true, createdAt: true },
          },
          returnRequests: {
            orderBy: { createdAt: 'asc' },
            select: {
              id: true,
              reason: true,
              reasonDetail: true,
              status: true,
              imageUrls: true,
              creditAmount: true,
              createdAt: true,
              items: {
                orderBy: { id: 'asc' },
                select: {
                  id: true,
                  orderItemId: true,
                  productId: true,
                  productNameSnapshot: true,
                  variantNameSnapshot: true,
                  productSkuSnapshot: true,
                  packageType: true,
                  piecesPerPackage: true,
                  quantityReturned: true,
                  unitPriceSnapshot: true,
                  lineCreditAmount: true,
                },
              },
            },
          },
        },
      });
      if (!order) {
        return NextResponse.json({ error: 'Order not found' }, { status: 404, headers });
      }
      const buyerMarketplaceId = parseMarketplaceUserIdFromBuyerId(order.buyerId);
      if (buyerMarketplaceId !== actor.userId) {
        return NextResponse.json({ error: 'Order not found' }, { status: 404, headers });
      }
      // Match list/create: revoked storefront membership cannot read order detail.
      if (!order.userId || (await getMembershipAccess(actor.userId, order.userId)) !== 'active') {
        return NextResponse.json({ error: 'Order not found' }, { status: 404, headers });
      }

      const enrichedOrderItems = (order.orderItemsRel || []).map((oi) => ({
        id: oi.id,
        productId: oi.productId ?? null,
        subtotal: decimalToNumber(oi.subtotal),
        packageType: oi.packageType,
        piecesPerPackage: oi.piecesPerPackage,
        packageQuantity: oi.packageQuantity,
        pricePerPackage: oi.pricePerPackage ? decimalToNumber(oi.pricePerPackage) : null,
        productName: oi.product?.name || oi.productNameSnapshot || 'Unknown Product',
        category: oi.product?.productType || oi.productTypeSnapshot || 'Uncategorized',
        brand: oi.product?.brand || 'Unknown Brand',
        description: oi.product?.description || '',
        images: oi.product?.images?.length
          ? oi.product.images
          : oi.productImageSnapshot
            ? [oi.productImageSnapshot]
            : [],
        productDeleted: !oi.product,
        productNameSnapshot: oi.productNameSnapshot || null,
        productSkuSnapshot: (oi.variantOptionId != null ? skuByVariantId.get(oi.variantOptionId) : null) || oi.productSkuSnapshot || null,
        productTypeSnapshot: oi.productTypeSnapshot || null,
        variantNameSnapshot: oi.variantNameSnapshot || null,
        variantId: oi.variantId || null,
        variantOptionId: oi.variantOptionId || null,
        offerApplied: oi.offerApplied || false,
        offerBadgeSnapshot: oi.offerBadgeSnapshot || null,
        offerNameSnapshot: oi.offerNameSnapshot || null,
        originalPriceSnapshot: oi.originalPriceSnapshot
          ? typeof oi.originalPriceSnapshot === 'number'
            ? oi.originalPriceSnapshot
            : Number(oi.originalPriceSnapshot)
          : null,
        discountPercentage: oi.discountPercentage ? decimalToNumber(oi.discountPercentage) : null,
        discountAmount: oi.discountAmount ? decimalToNumber(oi.discountAmount) : null,
        promotionDetailsSnapshot: oi.promotionDetailsSnapshot || null,
        moqSnapshot: oi.moqSnapshot ?? null,
      }));

      const mappedReturnRequests = (order.returnRequests ?? []).map((rr) => ({
        ...rr,
        creditAmount: rr.creditAmount == null ? null : decimalToNumber(rr.creditAmount),
        items: (rr.items ?? []).map((item) => ({
          ...item,
          unitPriceSnapshot: decimalToNumber(item.unitPriceSnapshot),
          lineCreditAmount: decimalToNumber(item.lineCreditAmount),
        })),
      }));

      return NextResponse.json(
        {
          ...order,
          sellerUserId: order.userId,
          distributorUserId: order.userId,
          subtotal: decimalToNumber(order.subtotal),
          discounts: decimalToNumber(order.discounts),
          shippingFee: decimalToNumber(order.shippingFee),
          totalAmount: decimalToNumber(order.totalAmount),
          amountPaid: order.amountPaid == null ? null : decimalToNumber(order.amountPaid),
          returnCreditAmount:
            order.returnCreditAmount == null ? null : decimalToNumber(order.returnCreditAmount),
          returnRequests: mappedReturnRequests,
          orderItems: enrichedOrderItems,
          pricingNotifyAllowed: false,
        },
        { headers },
      );
    }

    // Dashboard distributor: tenant scope always from authenticated principal.
    const ownerUserId = actor.userId;

    if (checkExists === 'true' && orderIds) {
      try {
        const orderIdArray = JSON.parse(orderIds);
        if (!Array.isArray(orderIdArray) || !orderIdArray.every((id) => typeof id === 'string')) {
          return NextResponse.json({ error: 'Invalid orderIds format' }, { status: 400, headers });
        }
        const existingOrders = await prisma.order.findMany({
          where: { orderId: { in: orderIdArray }, isDeleted: false, userId: ownerUserId },
          select: { orderId: true },
        });
        const existingOrderIds = existingOrders.map((order: { orderId: string }) => order.orderId);
        return NextResponse.json({ existingOrderIds }, { headers });
      } catch {
        return NextResponse.json({ error: 'Invalid orderIds format' }, { status: 400, headers });
      }
    }

    const userWhere: Prisma.OrderWhereInput = { userId: ownerUserId };

    const orderDetailInclude = {
      buyer: true,
      user: { include: { company: true } },
      orderItemsRel: { include: { product: true } },
      orderFailedReasons: {
        orderBy: { createdAt: 'asc' },
        select: { id: true, reason: true, detail: true, imageUrls: true, createdAt: true },
      },
      returnRequests: {
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          reason: true,
          reasonDetail: true,
          status: true,
          imageUrls: true,
          creditAmount: true,
          createdAt: true,
          items: {
            orderBy: { id: 'asc' },
            select: {
              id: true,
              orderItemId: true,
              productId: true,
              productNameSnapshot: true,
              variantNameSnapshot: true,
              productSkuSnapshot: true,
              packageType: true,
              piecesPerPackage: true,
              quantityReturned: true,
              unitPriceSnapshot: true,
              lineCreditAmount: true,
            },
          },
        },
      },
    } satisfies Prisma.OrderInclude;

    if (id) {
      const includeDeleted = searchParams.get('includeDeleted') === 'true';
      const order = await prisma.order.findFirst({
        where: {
          orderId: id,
          ...userWhere,
          ...(includeDeleted ? {} : { isDeleted: false }),
        },
        include: orderDetailInclude,
      });

      if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404, headers });

      // Persist live Offers/catalog rates onto this order (any status) so the
      // dashboard and marketplace stay in sync without Send pricing.
      let pricePreview: Awaited<ReturnType<typeof syncOrderItemPricingFromCatalog>> = null;
      if (order.userId) {
        try {
          pricePreview = await syncOrderItemPricingFromCatalog({
            orderId: order.orderId,
            userId: order.userId,
            buyerId: order.buyerId,
            persist: true,
          });
          if (pricePreview && pricePreview.updates.length > 0) {
            const { broadcastOrderUpdate } = await import('@/utils/websocketBroadcast');
            void broadcastOrderUpdate([order.orderId]).catch(() => {});
          }
        } catch (err) {
          console.error('[getOrders] syncOrderItemPricingFromCatalog failed', err);
        }
      }

      const detailOrder = order;
      const previewByItemId = new Map((pricePreview?.updates ?? []).map((update) => [update.id, update]));

      const enrichedOrderItems = (detailOrder.orderItemsRel || []).map((oi) => ({
        id: oi.id,
        productId: oi.productId ?? null,
        subtotal: previewByItemId.get(oi.id)?.subtotal ?? decimalToNumber(oi.subtotal),
        packageType: oi.packageType,
        piecesPerPackage: oi.piecesPerPackage,
        packageQuantity: oi.packageQuantity,
        pricePerPackage: previewByItemId.get(oi.id)
          ? previewByItemId.get(oi.id)!.pricePerPackage
          : oi.pricePerPackage
            ? decimalToNumber(oi.pricePerPackage)
            : null,
        productName: oi.product?.name || oi.productNameSnapshot || 'Unknown Product',
        category: oi.product?.productType || oi.productTypeSnapshot || 'Uncategorized',
        brand: oi.product?.brand || 'Unknown Brand',
        description: oi.product?.description || '',
        images: oi.product?.images?.length
          ? oi.product.images
          : oi.productImageSnapshot
            ? [oi.productImageSnapshot]
            : [],
        productDeleted: !oi.product,
        productNameSnapshot: oi.productNameSnapshot || null,
        productSkuSnapshot: oi.productSkuSnapshot || null,
        productTypeSnapshot: oi.productTypeSnapshot || null,
        variantNameSnapshot: oi.variantNameSnapshot || null,
        variantId: oi.variantId || null,
        variantOptionId: oi.variantOptionId || null,
        offerApplied: previewByItemId.get(oi.id)?.offerApplied ?? (oi.offerApplied || false),
        offerBadgeSnapshot: previewByItemId.has(oi.id)
          ? previewByItemId.get(oi.id)!.offerBadgeSnapshot
          : oi.offerBadgeSnapshot || null,
        offerNameSnapshot: previewByItemId.has(oi.id)
          ? previewByItemId.get(oi.id)!.offerNameSnapshot
          : oi.offerNameSnapshot || null,
        originalPriceSnapshot: (() => {
          const previewLine = previewByItemId.get(oi.id);
          if (previewLine) {
            return previewLine.originalPriceSnapshot != null ? Number(previewLine.originalPriceSnapshot) : null;
          }
          return oi.originalPriceSnapshot
            ? typeof oi.originalPriceSnapshot === 'number'
              ? oi.originalPriceSnapshot
              : Number(oi.originalPriceSnapshot)
            : null;
        })(),
        discountPercentage: previewByItemId.has(oi.id)
          ? previewByItemId.get(oi.id)!.discountPercentage
          : oi.discountPercentage
            ? decimalToNumber(oi.discountPercentage)
            : null,
        discountAmount: previewByItemId.has(oi.id)
          ? previewByItemId.get(oi.id)!.discountAmount
          : oi.discountAmount
            ? decimalToNumber(oi.discountAmount)
            : null,
        promotionDetailsSnapshot: previewByItemId.has(oi.id)
          ? previewByItemId.get(oi.id)!.promotionDetailsSnapshot
          : oi.promotionDetailsSnapshot || null,
        moqSnapshot: oi.moqSnapshot ?? null,
      }));

      const company = detailOrder.user?.company;
      const num = (v: unknown) => (v != null && !Number.isNaN(Number(v)) ? Number(v) : null);
      let shippingOptionMinDays: number | null = null;
      let shippingOptionMaxDays: number | null = null;
      if (company) {
        shippingOptionMinDays = num(company.defaultDeliveryLeadTimeMinDays) ?? 3;
        shippingOptionMaxDays = num(company.defaultDeliveryLeadTimeMaxDays) ?? 7;
      }

      const mappedReturnRequests = (detailOrder.returnRequests ?? []).map((rr) => ({
        ...rr,
        creditAmount: rr.creditAmount == null ? null : decimalToNumber(rr.creditAmount),
        items: (rr.items ?? []).map((item) => ({
          ...item,
          unitPriceSnapshot: decimalToNumber(item.unitPriceSnapshot),
          lineCreditAmount: decimalToNumber(item.lineCreditAmount),
        })),
      }));

      const orderResponse = {
        ...detailOrder,
        sellerUserId: detailOrder.userId,
        distributorUserId: detailOrder.userId,
        subtotal: pricePreview?.subtotal ?? decimalToNumber(detailOrder.subtotal),
        discounts: decimalToNumber(detailOrder.discounts),
        shippingFee: decimalToNumber(detailOrder.shippingFee),
        totalAmount: pricePreview?.totalAmount ?? decimalToNumber(detailOrder.totalAmount),
        amountPaid: detailOrder.amountPaid == null ? null : decimalToNumber(detailOrder.amountPaid),
        returnCreditAmount:
          detailOrder.returnCreditAmount == null
            ? null
            : decimalToNumber(detailOrder.returnCreditAmount),
        returnRequests: mappedReturnRequests,
        orderItems: enrichedOrderItems,
        shippingOptionMinDays: shippingOptionMinDays ?? null,
        shippingOptionMaxDays: shippingOptionMaxDays ?? null,
        // Send stays available until the preview matches the last prices written for the buyer.
        // Returned + credit also unlocks one notify for the return nett.
        pricingNotifyAllowed:
          isPricingNotifyAllowed(
            detailOrder.pricingSentAt,
            (detailOrder.orderItemsRel || []).map((oi) => oi.updatedAt),
          ) ||
          (pricePreview?.updates.length ?? 0) > 0 ||
          isReturnPricingNotifyAllowed({
            orderStatus: detailOrder.orderStatus,
            returnCreditAmount: detailOrder.returnCreditAmount,
            returnedAt: detailOrder.returnedAt,
            pricingSentAt: detailOrder.pricingSentAt,
          }),
      };
      return NextResponse.json(orderResponse, { headers });
    }

    const page = parseInt(searchParams.get('page') || '1');
    const limit = parseInt(searchParams.get('limit') || '10');
    const status = searchParams.get('status');
    const buyerId = searchParams.get('buyerId');

    if (Number.isNaN(page) || Number.isNaN(limit) || page < 1 || limit < 1 || limit > 1000) {
      return NextResponse.json({ error: 'Invalid pagination parameters' }, { status: 400, headers });
    }

    const skip = (page - 1) * limit;
    const where: Prisma.OrderWhereInput = { ...userWhere };
    if (archivedFlag === '1' || archivedFlag === 'true') where.archivedAt = { not: null };
    else where.archivedAt = null;

    const includeDeleted = searchParams.get('includeDeleted') === 'true';
    if (!includeDeleted) where.isDeleted = false;

    if (status && status !== 'All') where.orderStatus = status;
    if (buyerId) where.buyerId = buyerId;

    const orderListInclude = {
      buyer: true,
      user: true,
      orderItemsRel: { include: { product: true } },
    } satisfies Prisma.OrderInclude;

    type OrderListRow = Prisma.OrderGetPayload<{ include: typeof orderListInclude }>;

    const [initialOrders, total] = await Promise.all([
      prisma.order.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: orderListInclude,
      }),
      prisma.order.count({ where }),
    ]);

    const orders = initialOrders;

    // Resolve historical order lines to their actual variant SKU, in one batched query.
    // Snapshot SKU remains the fallback when the original variant has been deleted.
    const variantIds = [...new Set(orders.flatMap(order =>
      order.orderItemsRel.map(item => item.variantOptionId).filter((id): id is number => id != null),
    ))];
    const variantSkuRows = variantIds.length
      ? await prisma.variantOption.findMany({
          where: { id: { in: variantIds } },
          select: { id: true, sku: true },
        })
      : [];
    const skuByVariantId = new Map(variantSkuRows.map(variant => [variant.id, variant.sku]));

    // Persist live rates onto Pending POs (same as order detail) for marketplace buyers.
    const previewByOrderId = await loadPendingOrderPricePreviews(orders);

    const ordersWithParsedItems = orders.map((order: OrderListRow) => {
      const pricePreview = previewByOrderId.get(order.orderId) ?? null;
      const previewByItemId = new Map((pricePreview?.updates ?? []).map((update) => [update.id, update]));
      const enrichedOrderItems = (order.orderItemsRel || []).map((oi) => ({
        id: oi.id,
        productId: oi.productId ?? null,
        subtotal: previewByItemId.get(oi.id)?.subtotal ?? decimalToNumber(oi.subtotal),
        packageType: oi.packageType,
        piecesPerPackage: oi.piecesPerPackage,
        packageQuantity: oi.packageQuantity,
        pricePerPackage: previewByItemId.get(oi.id)
          ? previewByItemId.get(oi.id)!.pricePerPackage
          : oi.pricePerPackage
            ? decimalToNumber(oi.pricePerPackage)
            : null,
        productName: oi.product?.name || oi.productNameSnapshot || 'Unknown Product',
        category: oi.product?.productType || oi.productTypeSnapshot || 'Uncategorized',
        brand: oi.product?.brand || 'Unknown Brand',
        description: oi.product?.description || '',
        images: oi.product?.images?.length
          ? oi.product.images
          : oi.productImageSnapshot
            ? [oi.productImageSnapshot]
            : [],
        productDeleted: !oi.product,
        productNameSnapshot: oi.productNameSnapshot || null,
        productSkuSnapshot: oi.productSkuSnapshot || null,
        productTypeSnapshot: oi.productTypeSnapshot || null,
        variantNameSnapshot: oi.variantNameSnapshot || null,
        variantId: oi.variantId || null,
        variantOptionId: oi.variantOptionId || null,
        offerApplied: previewByItemId.get(oi.id)?.offerApplied ?? (oi.offerApplied || false),
        offerBadgeSnapshot: previewByItemId.has(oi.id)
          ? previewByItemId.get(oi.id)!.offerBadgeSnapshot
          : oi.offerBadgeSnapshot || null,
        offerNameSnapshot: previewByItemId.has(oi.id)
          ? previewByItemId.get(oi.id)!.offerNameSnapshot
          : oi.offerNameSnapshot || null,
        originalPriceSnapshot: (() => {
          const previewLine = previewByItemId.get(oi.id);
          if (previewLine) {
            return previewLine.originalPriceSnapshot != null ? Number(previewLine.originalPriceSnapshot) : null;
          }
          return oi.originalPriceSnapshot
            ? typeof oi.originalPriceSnapshot === 'number'
              ? oi.originalPriceSnapshot
              : Number(oi.originalPriceSnapshot)
            : null;
        })(),
        discountPercentage: previewByItemId.has(oi.id)
          ? previewByItemId.get(oi.id)!.discountPercentage
          : oi.discountPercentage
            ? decimalToNumber(oi.discountPercentage)
            : null,
        discountAmount: previewByItemId.has(oi.id)
          ? previewByItemId.get(oi.id)!.discountAmount
          : oi.discountAmount
            ? decimalToNumber(oi.discountAmount)
            : null,
        promotionDetailsSnapshot: previewByItemId.has(oi.id)
          ? previewByItemId.get(oi.id)!.promotionDetailsSnapshot
          : oi.promotionDetailsSnapshot || null,
        moqSnapshot: oi.moqSnapshot ?? null,
      }));
      return {
        ...order,
        subtotal: pricePreview?.subtotal ?? decimalToNumber(order.subtotal),
        discounts: decimalToNumber(order.discounts),
        shippingFee: decimalToNumber(order.shippingFee),
        totalAmount: pricePreview?.totalAmount ?? decimalToNumber(order.totalAmount),
        amountPaid: order.amountPaid == null ? null : decimalToNumber(order.amountPaid),
        orderItems: enrichedOrderItems,
      };
    });

    return NextResponse.json(
      {
        orders: ordersWithParsedItems,
        pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      },
      { headers },
    );
  } catch (error) {
    console.error('[getOrdersHandler] Failed to fetch orders:', error);
    return NextResponse.json({ error: 'Failed to fetch orders' }, { status: 500, headers });
  }
}

