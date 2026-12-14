import { NextRequest, NextResponse } from 'next/server';
import { prisma, type Prisma } from '@/lib/db';
import { runInteractiveTransaction } from '@/lib/interactiveTransaction';
import { getSecurityHeaders } from '@/utils/auth-security';
import { buildMobileBuyerId, parseMarketplaceUserIdFromBuyerId, syncOrderToBuyerProfile } from '@/utils/buyerSync';
import { finalizeMarketplaceClientMatch, planMarketplaceClientMatch } from '@/lib/clientMatching/service';
import { NotificationService } from '@/app/api/graphql/modules/notifications';
import {
  validateOfferForProduct,
  trackOfferUsage as trackOfferUsageUtil,
  trackOfferUsageForAllTypes,
  updateOfferStatusesBasedOnLimits,
} from '@/utils/offerValidation';
import type { OfferValidationResult } from '@/utils/offerValidation';
import { calculateOrderItemPromotion, resolveMoqInPieces } from '@/utils/promotionUtils';
import { getOfferForClientAndProduct } from '@/lib/offers/getOfferForClientAndProduct';
import { assessLoadedVariant, validateVariant } from '@/services/variantService';
import { parsePrice } from '@/utils/currencyUtils';
import { broadcastOrderUpdate } from '@/utils/websocketBroadcast';
import { orderCreationRateLimiter, orderQueryRateLimiter } from '@/utils/rateLimiter';
import { computeTotalQtyNeededWithBuyXGetY, selectVariantOption } from '@/domain/marketplace/orderItemRules';
import { enqueueSideEffect } from '@/lib/sideEffectQueue';
import { applyBuyerPriceVisibility } from '@/services/mobileOrders/maskBuyerFacingPrices';
import { getAuthenticatedMarketplaceUserId } from '@/utils/auth-helpers';
import { getAssignedBuyer } from '@/lib/sales/marketplaceSession';
import { getMembershipAccess } from '@/lib/marketplace/access';
import {
  loadBuyerBusinessTypeByBuyerId,
  orderFlowVariantOptionsInclude,
  resolveMarketplaceStockLevelUnitPrice,
} from '@/utils/marketplaceSegmentPrice';

export interface OrderItemInput {
  productId: string;
  quantity: number;
  priceAtPurchase: string;
  subtotal: string;
  packageType?: string;
  piecesPerPackage?: number;
  packageQuantity?: number;
  pricePerPackage?: string;
  productName?: string;
  productSku?: string;
  variantId?: number;
  variantName?: string;
  category?: string;
}

function decimalToNumber(value: unknown): number {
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
}

export function buildOrderItemCreateData(params: {
  orderId: string;
  item: OrderItemInput;
  product: { productId: string; images?: unknown; userId?: number | null };
  variantOption: {
    id: number;
    attributes?: unknown;
    sellingPrice?: unknown;
    moq?: number | null;
    moqByStockLevel?: unknown;
  };
  piecesPerPackage: number;
  packageQuantity: number;
  variantNameSnapshot: string | null;
  currencySnapshot: string;
  offerValidation: OfferValidationResult;
  /** Pre-resolved unit price: offer rate, auto base, or 0 pending. */
  resolvedUnitPrice: number;
  pricingSource: 'offer' | 'base' | 'pending';
}) {
  const {
    orderId,
    item,
    product,
    variantOption,
    piecesPerPackage,
    packageQuantity,
    variantNameSnapshot,
    currencySnapshot,
    offerValidation,
    resolvedUnitPrice,
    pricingSource,
  } = params;

  const unitPrice = Math.max(0, Number(resolvedUnitPrice) || 0);
  const pricePerPackage = pricingSource === 'pending' ? 0 : unitPrice * piecesPerPackage;
  const subtotal = pricingSource === 'pending' ? 0 : pricePerPackage * packageQuantity;
  const rawLevelMoq = variantOption.moqByStockLevel;
  const moqByStockLevel =
    rawLevelMoq && typeof rawLevelMoq === 'object' && !Array.isArray(rawLevelMoq)
      ? (rawLevelMoq as Record<string, number>)
      : null;
  const moqPieces = resolveMoqInPieces({
    packageType: String(item.packageType || 'Pieces'),
    piecesPerPackage,
    moqPieces: variantOption.moq,
    moqByStockLevel,
  });
  let promotionDetailsSnapshot: string | null = offerValidation.promotionDetails
    ? JSON.stringify(offerValidation.promotionDetails)
    : null;
  if (promotionDetailsSnapshot && moqPieces != null && moqPieces > 0) {
    try {
      const parsed = JSON.parse(promotionDetailsSnapshot) as { moq?: number | null };
      if (!(Number(parsed.moq) > 0)) {
        promotionDetailsSnapshot = JSON.stringify({ ...parsed, moq: moqPieces });
      }
    } catch {
      promotionDetailsSnapshot = null;
    }
  }

  const baseData = {
    orderId,
    productId: String(item.productId || ''),
    subtotal,
    packageType: String(item.packageType || 'Box'),
    piecesPerPackage,
    packageQuantity,
    pricePerPackage,
    productNameSnapshot: String(item.productName || 'Unknown Product'),
    productSkuSnapshot: String(item.productSku || ''),
    productTypeSnapshot: String(item.category || 'Uncategorized'),
    productImageSnapshot:
      Array.isArray(product.images) && (product.images as unknown[]).length > 0 ? (product.images as string[])[0] : null,
    variantId: null as number | null,
    variantOptionId: variantOption.id || null,
    variantNameSnapshot,
    variantAttributesSnapshot:
      variantOption.attributes && typeof variantOption.attributes === 'object'
        ? (variantOption.attributes as unknown as import('@/lib/prisma-generated').Prisma.InputJsonValue)
        : undefined,
    unitPriceSnapshot: unitPrice,
    currencySnapshot,
    offerApplied: false,
    offerBadgeSnapshot: null as string | null,
    offerNameSnapshot: null as string | null,
    offerIdSnapshot: null as string | null,
    originalPriceSnapshot: null as string | null,
    discountPercentage: null as number | null,
    discountAmount: null as number | null,
    promotionDetailsSnapshot: null as string | null,
    moqSnapshot: moqPieces,
  };

  if (pricingSource === 'offer' && offerValidation?.isValid && offerValidation?.offerId) {
    return {
      ...baseData,
      offerApplied: true,
      offerBadgeSnapshot: offerValidation.offerBadge || null,
      offerNameSnapshot: offerValidation.offerName || null,
      offerIdSnapshot: offerValidation.offerId || null,
      originalPriceSnapshot: offerValidation.originalPrice?.toString() || null,
      discountPercentage: offerValidation.discountPercentage || null,
      discountAmount: offerValidation.discountAmount || null,
      promotionDetailsSnapshot,
    };
  }

  return baseData;
}

export function resolveLinePricing(params: {
  offerValidation: OfferValidationResult;
  baseUnitPrice: number;
}): { unitPrice: number; pricingSource: 'offer' | 'base' | 'pending' } {
  const hasClientRate =
    Boolean(params.offerValidation?.isValid && params.offerValidation.offerId) &&
    params.offerValidation.finalPrice != null &&
    Number.isFinite(Number(params.offerValidation.finalPrice));

  if (hasClientRate) {
    return {
      unitPrice: Math.max(0, Number(params.offerValidation.finalPrice)),
      pricingSource: 'offer',
    };
  }

  // No client rate: always keep the catalog/base price on the order so the distributor
  // sees an amount. Buyer apps see this base price until Send pricing, or right away
  // with any client rate when the distributor shows discounted prices on submit
  // (see applyBuyerPriceVisibility).
  if (Number.isFinite(params.baseUnitPrice) && params.baseUnitPrice > 0) {
    return { unitPrice: params.baseUnitPrice, pricingSource: 'base' };
  }

  return { unitPrice: 0, pricingSource: 'pending' };
}

function normalizeLeadTimeDays(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.floor(n);
}

function addCalendarDays(baseDate: Date, days: number): Date {
  const result = new Date(baseDate);
  result.setDate(result.getDate() + days);
  return result;
}

export async function resolveEstimatedDeliveryForDistributor(
  distributorUserId: number,
  orderDate: Date,
  clientMinDays: number | null,
  clientMaxDays: number | null,
): Promise<{
  estimatedArrivalMinDays: number | null;
  estimatedArrivalMaxDays: number | null;
  estimatedArrivalDate: Date | null;
}> {
  let minDays = clientMinDays;
  let maxDays = clientMaxDays;

  if (minDays == null || maxDays == null) {
    const company = await prisma.company.findFirst({
      where: { users: { some: { id: distributorUserId } } },
      select: {
        defaultDeliveryLeadTimeMinDays: true,
        defaultDeliveryLeadTimeMaxDays: true,
      },
    });

    if (minDays == null) {
      minDays = normalizeLeadTimeDays(company?.defaultDeliveryLeadTimeMinDays) ?? 3;
    }
    if (maxDays == null) {
      maxDays = normalizeLeadTimeDays(company?.defaultDeliveryLeadTimeMaxDays) ?? 7;
    }
  }

  if (minDays != null && maxDays != null && minDays > maxDays) {
    [minDays, maxDays] = [maxDays, minDays];
  }

  const estimatedArrivalDate =
    maxDays != null ? addCalendarDays(orderDate, maxDays) : null;

  return {
    estimatedArrivalMinDays: minDays,
    estimatedArrivalMaxDays: maxDays,
    estimatedArrivalDate,
  };
}

export async function getMobileMarketplaceOrders(
  request: NextRequest,
  tokenUserId: number,
  storefrontDistributorId?: number | null,
) {
  const headers = getSecurityHeaders();

  const { searchParams } = new URL(request.url);
  const userId = searchParams.get('userId');
  const page = parseInt(searchParams.get('page') || '1');
  const limit = parseInt(searchParams.get('limit') || '10');

  if (!userId || isNaN(Number(userId))) {
    return NextResponse.json({ error: 'Valid user ID is required' }, { status: 400, headers });
  }

  const userIdNum = Number(userId);

  if (tokenUserId !== userIdNum) {
    return NextResponse.json({ error: 'Unauthorized access to user data' }, { status: 403, headers });
  }

  const rateLimitResponse = await orderQueryRateLimiter(request, userIdNum);
  if (rateLimitResponse) return rateLimitResponse;

  if (page < 1 || limit < 1 || limit > 100) {
    return NextResponse.json({ error: 'Invalid pagination parameters' }, { status: 400, headers });
  }

  const skip = (page - 1) * limit;

  const { runWithDbSecurityContext } = await import('@/lib/db');
  const securityContext = {
    userId: tokenUserId,
    principalType: 'marketplace' as const,
    bypassRls: false,
    skipRateLimit: true,
    storefrontDistributorId:
      typeof storefrontDistributorId === 'number' && storefrontDistributorId > 0
        ? storefrontDistributorId
        : null,
  };

  return runWithDbSecurityContext(securityContext, async () => {
    const marketplaceUser = await prisma.marketplaceUser.findUnique({ where: { id: userIdNum } });
    if (!marketplaceUser) {
      return NextResponse.json({ error: 'User not found' }, { status: 404, headers });
    }

    let distributorId =
      typeof storefrontDistributorId === 'number' && storefrontDistributorId > 0
        ? storefrontDistributorId
        : null;
    if (distributorId == null) {
      const session = await getAuthenticatedMarketplaceUserId(request);
      distributorId = session.ok ? session.distributorId : null;
    }
    const storefrontBuyerId =
      distributorId != null ? buildMobileBuyerId(marketplaceUser.id, distributorId) : null;
    if (!storefrontBuyerId || distributorId == null) {
      return NextResponse.json(
        { orders: [], pagination: { page, limit, total: 0, pages: 0 } },
        { headers },
      );
    }

    // Inactive / Prospect / blocked clients must not see historical storefront orders.
    if ((await getMembershipAccess(userIdNum, distributorId)) !== 'active') {
      return NextResponse.json(
        { orders: [], pagination: { page, limit, total: 0, pages: 0 } },
        { headers },
      );
    }

    const orders = await prisma.order.findMany({
      where: { buyerId: storefrontBuyerId },
      skip,
      take: limit,
      orderBy: { orderDate: 'desc' },
      include: {
        user: { include: { company: true } },
        orderItemsRel: {
          include: {
            product: {
              include: {
                user: { include: { company: true } },
              },
            },
          },
        },
        returnRequests: {
          orderBy: { createdAt: 'desc' },
          include: { items: true },
        },
      },
    });

    const total = await prisma.order.count({
      where: { buyerId: storefrontBuyerId },
    });

    const ordersWithItems = orders.map((order) => {
      const orderItems = (order.orderItemsRel || []).map((oi) => ({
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
        images: oi.product?.images || [],
        productDeleted: !oi.product,
        productNameSnapshot: oi.productNameSnapshot || null,
        productSkuSnapshot: oi.productSkuSnapshot || null,
        productTypeSnapshot: oi.productTypeSnapshot || null,
        variantNameSnapshot: oi.variantNameSnapshot || null,
        offerApplied: oi.offerApplied || false,
        offerBadgeSnapshot: oi.offerBadgeSnapshot || null,
        offerNameSnapshot: oi.offerNameSnapshot || null,
        offerIdSnapshot: oi.offerIdSnapshot || null,
        originalPriceSnapshot: oi.originalPriceSnapshot ? decimalToNumber(oi.originalPriceSnapshot) : null,
        discountPercentage: oi.discountPercentage ? decimalToNumber(oi.discountPercentage) : null,
        discountAmount: oi.discountAmount ? decimalToNumber(oi.discountAmount) : null,
        promotionDetailsSnapshot: oi.promotionDetailsSnapshot || null,
        moqSnapshot: oi.moqSnapshot || null,
      }));

      return {
        ...order,
        subtotal: decimalToNumber((order as { subtotal?: unknown }).subtotal),
        discounts: decimalToNumber((order as { discounts?: unknown }).discounts),
        shippingFee: decimalToNumber((order as { shippingFee?: unknown }).shippingFee),
        totalAmount: decimalToNumber((order as { totalAmount?: unknown }).totalAmount),
        returnCreditAmount:
          (order as { returnCreditAmount?: unknown }).returnCreditAmount == null
            ? null
            : decimalToNumber((order as { returnCreditAmount?: unknown }).returnCreditAmount),
        orderItems,
      };
    });

    const buyerVisibleOrders = await applyBuyerPriceVisibility(ordersWithItems);

    return NextResponse.json(
      {
        orders: buyerVisibleOrders,
        pagination: {
          page,
          limit,
          total,
          pages: Math.ceil(total / limit),
        },
      },
      { headers },
    );
  });
}

const ORDER_NOT_EDITABLE = 'ORDER_NOT_EDITABLE';

/** Same variant, promotion, and stock checks as a new order, using the merged line quantities. */
async function assertAppendLineOrderable(
  tx: Prisma.TransactionClient,
  args: {
    product: NonNullable<Parameters<typeof assessLoadedVariant>[0]>;
    productId: string;
    productName: string;
    variantOption: {
      id: number;
      moq: number | null;
      moqByStockLevel?: Record<string, number> | null;
      stockQuantity: number | null;
      attributes: unknown;
    };
    packageQuantity: number;
    piecesPerPackage: number;
    packageType: string;
    buyerId: string | null;
    distributorUserId: number;
  },
) {
  const orderedPieces = args.packageQuantity * args.piecesPerPackage;
  const variantValidation = assessLoadedVariant(
    args.product,
    args.productId,
    args.variantOption.id,
    orderedPieces,
    args.packageQuantity,
    args.packageType,
    args.piecesPerPackage,
  );
  if (!variantValidation.isValid) {
    throw new Error(variantValidation.error || `Variant is not valid for product: ${args.productId}`);
  }

  let ordered = orderedPieces;
  let needed = orderedPieces;
  const productOffer = args.buyerId
    ? await getOfferForClientAndProduct(args.buyerId, args.productId, {
        userId: args.distributorUserId,
        db: tx,
        variantOptionId: args.variantOption.id,
        stockLevelName: args.packageType,
      })
    : null;
  const freeQty =
    productOffer?.freeQuantity != null && productOffer.freeQuantity > 0
      ? productOffer.freeQuantity
      : productOffer?.discountType === 'buy_x_get_y'
        ? Math.round(productOffer.discountValue)
        : null;
  const buyQty =
    productOffer?.buyQuantity != null && productOffer.buyQuantity > 0
      ? productOffer.buyQuantity
      : null;
  const hasBxgyPromo =
    productOffer != null &&
    buyQty != null &&
    freeQty != null &&
    freeQty > 0 &&
    (productOffer.discountType === 'buy_x_get_y' ||
      productOffer.discountType === 'percentage' ||
      productOffer.discountType === 'fixed_amount');
  if (hasBxgyPromo && buyQty != null && freeQty != null) {
    const moqPieces = resolveMoqInPieces({
      packageType: args.packageType,
      piecesPerPackage: args.piecesPerPackage,
      moqPieces: args.variantOption.moq,
      moqByStockLevel: args.variantOption.moqByStockLevel,
    });
    const promotionDetails = {
      minQuantity: buyQty,
      freeQuantity: freeQty,
      applyMode: productOffer?.promotionApplyMode ?? 'after_moq',
      moq: moqPieces,
    };
    const qty = computeTotalQtyNeededWithBuyXGetY({
      packageQuantity: args.packageQuantity,
      piecesPerPackage: args.piecesPerPackage,
      moqPieces,
      promotionDetails,
    });
    ordered = qty.orderedPieces;
    needed = qty.totalQtyNeeded;
  }

  const availableStock = Number(args.variantOption.stockQuantity) || 0;
  if (availableStock < needed) {
    const variantName =
      args.variantOption.attributes && typeof args.variantOption.attributes === 'object'
        ? Object.entries(args.variantOption.attributes as Record<string, string>)
            .map(([key, value]) => `${key}: ${value}`)
            .join(', ')
        : 'Default';
    const freeItems = needed - ordered;
    throw new Error(
      `Insufficient stock for ${args.productName} (${variantName}). Available: ${availableStock}, Required: ${needed} pieces (${ordered} ordered + ${freeItems} free)`,
    );
  }
}


/** Holds the order row so concurrent appends and edits cannot pass a stale pending check. */
async function lockPendingUnpaidOrder(tx: Prisma.TransactionClient, orderPk: number) {
  const rows = await tx.$queryRaw<Array<{
    orderStatus: string | null;
    paymentStatus: string | null;
    shippingFee: unknown;
    discounts: unknown;
  }>>`
    SELECT "orderStatus", "paymentStatus", "shippingFee", "discounts"
    FROM "Order"
    WHERE id = ${orderPk}
    FOR UPDATE
  `;
  const row = rows[0];
  const status = String(row?.orderStatus || '').toLowerCase();
  const payment = String(row?.paymentStatus || '').toLowerCase();
  if (!row || status !== 'pending' || payment !== 'unpaid') {
    throw new Error(ORDER_NOT_EDITABLE);
  }
  return {
    orderStatus: row.orderStatus,
    paymentStatus: row.paymentStatus,
    shippingFee: row.shippingFee,
    discounts: row.discounts,
  };
}

type AppendOrderOwner =
  | { actor: 'marketplace'; userId: number }
  | { actor: 'sales'; buyerId: string };

function appendOfferUserId(owner: AppendOrderOwner): number | null {
  return owner.actor === 'marketplace' ? owner.userId : null;
}

export async function appendItemsToPendingOrder(params: {
  appendToOrderId: string;
  orderItems: OrderItemInput[];
  storefrontId: number;
  owner: AppendOrderOwner;
}): Promise<NextResponse> {
  const headers = getSecurityHeaders();
  const { appendToOrderId, orderItems, storefrontId, owner } = params;
  const offerUserId = appendOfferUserId(owner);

  if (orderItems.length === 0) {
    return NextResponse.json({ error: 'Choose a product to add to this order' }, { status: 400, headers });
  }

  const order = await prisma.order.findUnique({
    where: { orderId: appendToOrderId },
  });
  if (!order) {
    return NextResponse.json({ error: 'Order not found' }, { status: 404, headers });
  }

  const ownsOrder =
    owner.actor === 'marketplace'
      ? parseMarketplaceUserIdFromBuyerId(order.buyerId) === owner.userId
      : order.buyerId === owner.buyerId;
  if (!ownsOrder) {
    return NextResponse.json({ error: 'You can only add products to your own order' }, { status: 403, headers });
  }

  const status = String(order.orderStatus || '').toLowerCase();
  const payment = String(order.paymentStatus || '').toLowerCase();
  if (status !== 'pending' || payment !== 'unpaid') {
    return NextResponse.json(
      { error: 'Products can only be added while the order is pending and unpaid' },
      { status: 400, headers },
    );
  }

  const distributorUserId = order.userId;
  if (!distributorUserId) {
    return NextResponse.json({ error: 'This order has no distributor' }, { status: 400, headers });
  }
  if (distributorUserId !== storefrontId) {
    return NextResponse.json(
      { error: 'You can only order from the distributor storefront you signed into', code: 'NOT_A_MEMBER' },
      { status: 403, headers },
    );
  }

  const productIds = orderItems.map((item) => String(item.productId || ''));
  const owners = await prisma.product.findMany({
    where: { productId: { in: productIds } },
    select: { productId: true, userId: true },
  });
  const ownerByProduct = new Map(owners.map((row) => [row.productId, row.userId]));
  for (const item of orderItems) {
    const owner = ownerByProduct.get(String(item.productId || ''));
    if (!owner || owner !== distributorUserId) {
      return NextResponse.json(
        { error: 'This product is from a different distributor and cannot be added to this order' },
        { status: 400, headers },
      );
    }
  }

  const distributorCurrencySnapshot =
    (await prisma.user.findUnique({
      where: { id: distributorUserId },
      select: { currency: true },
    }))?.currency ?? 'IDR';

  const buyerBusinessType = await loadBuyerBusinessTypeByBuyerId(order.buyerId as string);

  const usedOfferIds: string[] = [];
  try {
    await runInteractiveTransaction(async (tx) => {
      const locked = await lockPendingUnpaidOrder(tx, order.id);
      for (const item of orderItems) {
        const product = await tx.product.findFirst({
          where: { productId: String(item.productId || '') },
          include: { variants: true, variantOptions: orderFlowVariantOptionsInclude },
        });
        if (!product) throw new Error(`Product not found: ${item.productId}`);

        let variantOption = null;
        if (item.variantId) {
          variantOption = product.variantOptions?.find((vo) => vo.id === item.variantId);
          if (!variantOption) {
            throw new Error(`Variant option with ID ${item.variantId} not found for product: ${item.productId}`);
          }
        } else {
          variantOption = product.variantOptions?.find((vo) => vo.isDefault) || product.variantOptions?.[0];
        }
        if (!variantOption) throw new Error(`No variant options found for product: ${item.productId}.`);

        const requestedPackageType = String(item.packageType || 'Pieces');
        const requestedPiecesPerPackage = Math.max(1, parseInt(String(item.piecesPerPackage || 1), 10) || 1);
        // An order may contain the same variant in Pieces and Cartons. Never
        // combine their package counts or overwrite the original unit snapshot.
        const existing = await tx.orderItem.findFirst({
          where: {
            orderId: order.orderId,
            productId: String(item.productId || ''),
            variantOptionId: variantOption.id,
            packageType: requestedPackageType,
            piecesPerPackage: requestedPiecesPerPackage,
          },
        });
        const piecesPerPackage = requestedPiecesPerPackage;
        const addedPackages = Math.max(1, parseInt(String(item.packageQuantity || 1), 10) || 1);
        const packageQuantity = (existing ? decimalToNumber(existing.packageQuantity) : 0) + addedPackages;
        const totalQuantity = packageQuantity * piecesPerPackage;
        await assertAppendLineOrderable(tx, {
          product,
          productId: product.productId,
          productName: product.name,
          variantOption: {
            id: variantOption.id,
            moq: variantOption.moq,
            moqByStockLevel: (variantOption as { moqByStockLevel?: Record<string, number> | null })
              .moqByStockLevel,
            stockQuantity: variantOption.stockQuantity,
            attributes: variantOption.attributes,
          },
          packageQuantity,
          piecesPerPackage,
          packageType: requestedPackageType,
          buyerId: order.buyerId,
          distributorUserId,
        });
        const segmentUnitPrice = resolveMarketplaceStockLevelUnitPrice(product, variantOption, buyerBusinessType, requestedPackageType, piecesPerPackage);
        const variantForValidation = {
          id: variantOption.id ?? null,
          sellingPrice: segmentUnitPrice,
          originalSellingPrice: variantOption.originalSellingPrice
            ? parsePrice(
                variantOption.originalSellingPrice as
                  | string
                  | number
                  | { toNumber?: () => number; toString?: () => string }
                  | null
                  | undefined,
              )
            : null,
          moq: variantOption.moq || null,
        };
        const offerValidation = await validateOfferForProduct(
          product.productId,
          offerUserId,
          decimalToNumber(order.totalAmount),
          totalQuantity,
          tx,
          packageQuantity,
          variantForValidation,
          order.buyerId,
          requestedPackageType,
        );

        let variantNameSnapshot: string | null = null;
        if (variantOption.attributes) {
          const attributes = variantOption.attributes as Record<string, string>;
          variantNameSnapshot = Object.entries(attributes)
            .map(([key, value]) => `${key}: ${value}`)
            .join(', ');
        } else {
          variantNameSnapshot = item.variantName || 'Default';
        }

        const recordedOfferId = existing?.offerIdSnapshot?.trim() || '';
        const sameLineOffer = recordedOfferId !== '' && recordedOfferId === offerValidation.offerId;
        if (offerValidation.isValid && offerValidation.offerId && !sameLineOffer) {
          if (!usedOfferIds.includes(offerValidation.offerId)) usedOfferIds.push(offerValidation.offerId);
          if (offerValidation.applicableDiscountTypes && offerValidation.applicableDiscountTypes.length > 0) {
            await trackOfferUsageForAllTypes(
              offerValidation.offerId,
              offerValidation.applicableDiscountTypes,
              offerUserId,
              tx,
            );
          } else if (offerValidation.discountTypeId) {
            await trackOfferUsageUtil(
              offerValidation.offerId,
              offerValidation.discountTypeId,
              offerUserId,
              offerValidation.discountAmount || 0,
              tx,
            );
          }
        }

        const linePricing = resolveLinePricing({
          offerValidation,
          baseUnitPrice: segmentUnitPrice,
        });
        const orderItemData = buildOrderItemCreateData({
          orderId: order.orderId,
          item,
          product,
          variantOption,
          piecesPerPackage,
          packageQuantity,
          variantNameSnapshot,
          currencySnapshot: distributorCurrencySnapshot,
          offerValidation,
          resolvedUnitPrice: linePricing.unitPrice,
          pricingSource: linePricing.pricingSource,
        });

        if (existing) {
          await tx.orderItem.update({
            where: { id: existing.id },
            data: {
              subtotal: orderItemData.subtotal,
              packageQuantity: orderItemData.packageQuantity,
              piecesPerPackage: orderItemData.piecesPerPackage,
              pricePerPackage: orderItemData.pricePerPackage,
              unitPriceSnapshot: orderItemData.unitPriceSnapshot,
              offerApplied: orderItemData.offerApplied,
              offerBadgeSnapshot: orderItemData.offerBadgeSnapshot,
              offerNameSnapshot: orderItemData.offerNameSnapshot,
              offerIdSnapshot: orderItemData.offerIdSnapshot,
              originalPriceSnapshot: orderItemData.originalPriceSnapshot,
              discountPercentage: orderItemData.discountPercentage,
              discountAmount: orderItemData.discountAmount,
              promotionDetailsSnapshot: orderItemData.promotionDetailsSnapshot,
              variantNameSnapshot: orderItemData.variantNameSnapshot,
              moqSnapshot: orderItemData.moqSnapshot,
            },
          });
        } else {
          await tx.orderItem.create({ data: orderItemData });
        }
      }

      const rows = await tx.orderItem.findMany({ where: { orderId: order.orderId } });
      const subtotal = rows.reduce((sum, row) => sum + decimalToNumber(row.subtotal), 0);
      const totalOrders = rows.reduce((sum, row) => sum + decimalToNumber(row.packageQuantity), 0);
      const anyPending = rows.some((row) => !(decimalToNumber(row.subtotal) > 0));
      const totalAmount = anyPending
        ? 0
        : Math.max(0, subtotal + decimalToNumber(locked.shippingFee) - decimalToNumber(locked.discounts));
      await tx.order.update({
        where: { id: order.id },
        data: { subtotal, totalAmount, totalOrders },
      });
    });
  } catch (error) {
    if (error instanceof Error && error.message === ORDER_NOT_EDITABLE) {
      return NextResponse.json(
        { error: 'Products can only be added while the order is pending and unpaid' },
        { status: 409, headers },
      );
    }
    const message = error instanceof Error ? error.message : 'Failed to add products';
    return NextResponse.json({ error: message }, { status: 400, headers });
  }

  if (usedOfferIds.length > 0) {
    await updateOfferStatusesBasedOnLimits(usedOfferIds);
  }

  if (order.buyerId) {
    try {
      await syncOrderToBuyerProfile(order.buyerId, distributorUserId);
    } catch (err) {
      console.error('[mobileOrdersService] Failed to sync appended order to buyer profile:', err);
    }
  }

  const updated = await prisma.order.findMany({
    where: { orderId: order.orderId },
    include: { orderItemsRel: { include: { product: true } } },
  });
  enqueueSideEffect(
    'broadcastOrderUpdate(mobileOrders.append)',
    async () => broadcastOrderUpdate([order.orderId]),
    { retries: 2 },
  );

  return NextResponse.json(
    { success: true, orders: updated, order: updated[0] },
    {
      status: 200,
      headers: { ...headers, 'Cache-Control': 'no-store, no-cache, must-revalidate, private' },
    },
  );
}

const EDITABLE_DELIVERY = {
  self_pickup: {
    method: 'Self Pickup',
    label: 'Self Pickup',
  },
  seller_delivery: {
    method: 'Seller/Distributor Delivery',
    label: 'Seller/Distributor Delivery',
  },
  buyer_courier: {
    method: 'Buyer-arranged Courier',
    label: 'Buyer-arranged Courier',
  },
} as const;

const EDITABLE_PAYMENT = {
  cod: 'Cash on Delivery',
  bank_transfer: 'Bank Transfer',
} as const;

function trimmedText(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, max);
}

export type PendingOrderActor =
  | { actor: 'marketplace'; userId: number }
  | { actor: 'sales'; salesAgentId: string; distributorId: number };

export async function updatePendingOrderDetails(
  request: NextRequest,
  editor: PendingOrderActor,
): Promise<NextResponse> {
  const headers = getSecurityHeaders();
  let bodyUnknown: unknown;
  try {
    bodyUnknown = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400, headers });
  }
  if (!bodyUnknown || typeof bodyUnknown !== 'object' || Array.isArray(bodyUnknown)) {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400, headers });
  }
  const body = bodyUnknown as Record<string, unknown>;
  const orderId = trimmedText(body.orderId, 80);
  const userIdNum = Number(body.userId);
  if (!orderId || (editor.actor === 'marketplace' && !Number.isFinite(userIdNum))) {
    return NextResponse.json({ error: 'Order ID and User ID are required' }, { status: 400, headers });
  }
  if (editor.actor === 'marketplace' && editor.userId !== userIdNum) {
    return NextResponse.json({ error: 'Unauthorized access to user data' }, { status: 403, headers });
  }

  const deliveryKey = trimmedText(body.deliveryOption, 40) as keyof typeof EDITABLE_DELIVERY;
  const paymentKey = trimmedText(body.paymentMethod, 40) as keyof typeof EDITABLE_PAYMENT;
  const delivery = EDITABLE_DELIVERY[deliveryKey];
  const paymentTerms = EDITABLE_PAYMENT[paymentKey];
  const deliveryAddress = trimmedText(body.deliveryAddress, 500);
  const contactPerson = trimmedText(body.contactPerson, 120);
  const contactPhone = trimmedText(body.contactPhone, 40);
  const storeName = trimmedText(body.storeName, 160);
  if (!delivery || !paymentTerms || !deliveryAddress || !contactPerson || !contactPhone) {
    return NextResponse.json({ error: 'Address, contact, delivery, and payment are required' }, { status: 400, headers });
  }

  const order = await prisma.order.findUnique({ where: { orderId } });
  if (!order) {
    return NextResponse.json({ error: 'Order not found' }, { status: 404, headers });
  }
  const ownsOrder =
    editor.actor === 'marketplace'
      ? parseMarketplaceUserIdFromBuyerId(order.buyerId) === editor.userId
      : order.userId === editor.distributorId &&
        Boolean(order.buyerId) &&
        Boolean(await getAssignedBuyer(editor.salesAgentId, editor.distributorId, order.buyerId as string));
  if (!ownsOrder) {
    return NextResponse.json({ error: 'You can only edit your own order' }, { status: 403, headers });
  }
  const status = String(order.orderStatus || '').toLowerCase();
  const payment = String(order.paymentStatus || '').toLowerCase();
  if (status !== 'pending' || payment !== 'unpaid') {
    return NextResponse.json(
      { error: 'This order can only be edited while it is pending and unpaid' },
      { status: 400, headers },
    );
  }

  const pickupDate = (() => {
    if (!body.preferredPickupDate) return null;
    const parsed = new Date(String(body.preferredPickupDate));
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  })();
  const pickupTime = typeof body.preferredPickupTime === 'string' && body.preferredPickupTime.trim()
    ? body.preferredPickupTime.trim()
    : null;

  let updated;
  try {
    updated = await prisma.$transaction(async (tx) => {
      await lockPendingUnpaidOrder(tx, order.id);
      return tx.order.update({
        where: { id: order.id },
        data: {
          contactPerson,
          contactPhone,
          storeName: storeName || contactPerson,
          deliveryAddress,
          deliveryMethod: delivery.method,
          deliveryOption: deliveryKey,
          shippingMethod: delivery.label,
          shippingMethodLabel: delivery.label,
          paymentTerms,
          ...(deliveryKey === 'self_pickup'
            ? { preferredPickupDate: pickupDate, preferredPickupTime: pickupTime }
            : { preferredPickupDate: null, preferredPickupTime: null }),
        },
        include: { orderItemsRel: { include: { product: true } } },
      });
    });
  } catch (error) {
    if (error instanceof Error && error.message === ORDER_NOT_EDITABLE) {
      return NextResponse.json(
        { error: 'This order can only be edited while it is pending and unpaid' },
        { status: 409, headers },
      );
    }
    throw error;
  }

  enqueueSideEffect(
    'broadcastOrderUpdate(mobileOrders.edit)',
    async () => broadcastOrderUpdate([order.orderId]),
    { retries: 2 },
  );

  return NextResponse.json(
    { success: true, order: updated },
    { headers: { ...headers, 'Cache-Control': 'no-store, no-cache, must-revalidate, private' } },
  );
}

export async function createMobileMarketplaceOrders(
  request: NextRequest,
  tokenUserId: number,
): Promise<NextResponse> {
  const headers = getSecurityHeaders();

  let bodyUnknown: unknown;
  try {
    bodyUnknown = await request.json();
  } catch (err) {
    console.error('[mobileOrdersService] Invalid JSON body:', err);
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400, headers });
  }

  if (!bodyUnknown || typeof bodyUnknown !== 'object' || Array.isArray(bodyUnknown)) {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400, headers });
  }

  const body = bodyUnknown as Record<string, unknown>;
  const {
    orderId,
    orderDate,
    distributorUserId: distributorUserIdFromClient,
    orderItems,
    discounts,
    shippingFee,
    contactPerson,
    storeName,
    contactPhone,
    customerEmail,
    deliveryAddress,
    deliveryMethod,
    deliveryOption,
    orderStatus,
    paymentStatus,
    paymentTerms,
    preferredPickupDate,
    preferredPickupTime,
    shippingMethodLabel,
    shippingMethod,
    estimatedArrivalMinDays,
    estimatedArrivalMaxDays,
    userId,
    appendToOrderId: appendToOrderIdRaw,
  } = body;

  if (!orderId || !userId) {
    return NextResponse.json({ error: 'Order ID and User ID are required' }, { status: 400, headers });
  }

  const userIdNum = Number(userId);
  if (isNaN(userIdNum)) {
    return NextResponse.json({ error: 'Invalid user ID format' }, { status: 400, headers });
  }

  if (tokenUserId !== userIdNum) {
    return NextResponse.json({ error: 'Unauthorized access to user data' }, { status: 403, headers });
  }

  const rateLimitResponse = await orderCreationRateLimiter(request, userIdNum);
  if (rateLimitResponse) return rateLimitResponse;

  const marketplaceUser = await prisma.marketplaceUser.findUnique({ where: { id: userIdNum } });
  if (!marketplaceUser) {
    return NextResponse.json({ error: 'User not found' }, { status: 404, headers });
  }

  const session = await getAuthenticatedMarketplaceUserId(request);
  const storefrontId = session.ok ? session.distributorId : null;
  if (!storefrontId) {
    return NextResponse.json(
      { error: 'Sign in with your distributor referral code to open their storefront', code: 'REFERRAL_CODE_REQUIRED' },
      { status: 403, headers },
    );
  }

  const membershipAccess = await getMembershipAccess(userIdNum, storefrontId);
  if (membershipAccess !== 'active') {
    return NextResponse.json(
      {
        error:
          membershipAccess === 'revoked'
            ? 'Your access to this storefront was revoked by the distributor. Contact them if you need access again.'
            : 'Your access request is waiting for distributor approval. You will see their products after they approve you.',
        code: membershipAccess === 'revoked' ? 'ACCESS_REVOKED' : 'MEMBERSHIP_PENDING',
      },
      { status: 403, headers },
    );
  }

  const appendToOrderId =
    typeof appendToOrderIdRaw === 'string' ? appendToOrderIdRaw.trim() : '';
  if (appendToOrderId) {
    return appendItemsToPendingOrder({
      appendToOrderId,
      orderItems: Array.isArray(orderItems) ? (orderItems as OrderItemInput[]) : [],
      storefrontId,
      owner: { actor: 'marketplace', userId: userIdNum },
    });
  }

  const normalizeDeliveryOption = (value: unknown) => {
    if (!value) return null;
    const trimmed = String(value).trim().toLowerCase();
    return trimmed.length > 0 ? trimmed : null;
  };

  const parseOptionalDate = (value: unknown) => {
    if (!value) return null;
    const parsed = new Date(String(value));
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  };

  const normalizeTimeValue = (value: unknown) => {
    if (!value) return null;
    const trimmed = String(value).trim();
    return trimmed.length > 0 ? trimmed : null;
  };

  const normalizedDeliveryOption = normalizeDeliveryOption(deliveryOption);
  const normalizedShippingLabel =
    typeof shippingMethodLabel === 'string' && shippingMethodLabel.trim().length > 0
      ? shippingMethodLabel.trim()
      : null;
  const normalizedShippingMethod =
    typeof shippingMethod === 'string' && shippingMethod.trim().length > 0
      ? shippingMethod.trim()
      : normalizedShippingLabel;
  const normalizedPreferredPickupDate = parseOptionalDate(preferredPickupDate);
  const normalizedPreferredPickupTime = normalizeTimeValue(preferredPickupTime);

  const normalizeDuration = (value: unknown) => {
    if (value === null || value === undefined || value === '') return null;
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0) return null;
    return Math.floor(n);
  };

  let normalizedEstimatedMinDays = normalizeDuration(estimatedArrivalMinDays);
  let normalizedEstimatedMaxDays = normalizeDuration(estimatedArrivalMaxDays);

  if (
    normalizedEstimatedMinDays != null &&
    normalizedEstimatedMaxDays != null &&
    normalizedEstimatedMinDays > normalizedEstimatedMaxDays
  ) {
    const tmp = normalizedEstimatedMinDays;
    normalizedEstimatedMinDays = normalizedEstimatedMaxDays;
    normalizedEstimatedMaxDays = tmp;
  }

  if (typeof distributorUserIdFromClient === 'number') {
    const productIds = Array.isArray(orderItems) ? orderItems.map((i: OrderItemInput) => String(i.productId)) : [];
    if (productIds.length === 0) {
      return NextResponse.json({ error: 'Order items required' }, { status: 400, headers });
    }
    const products = await prisma.product.findMany({
      where: { productId: { in: productIds } },
      select: { productId: true, userId: true },
    });
    const mismatched = products.find((p) => p.userId !== distributorUserIdFromClient);
    if (mismatched) {
      return NextResponse.json(
        { error: `Product ${mismatched.productId} does not belong to distributor ${distributorUserIdFromClient}` },
        { status: 400, headers },
      );
    }
    if (distributorUserIdFromClient !== storefrontId) {
      return NextResponse.json(
        { error: 'You can only order from the distributor storefront you signed into', code: 'NOT_A_MEMBER' },
        { status: 403, headers },
      );
    }

    const buyerPerDistributorId = buildMobileBuyerId(marketplaceUser.id, distributorUserIdFromClient);
    const matchPlan = await planMarketplaceClientMatch({
      distributorId: distributorUserIdFromClient,
      intendedBuyerId: buyerPerDistributorId,
      phone: String(contactPhone || marketplaceUser.phone || ''),
      storeName: String(storeName || marketplaceUser.storeName || ''),
      ownerName: String(contactPerson || marketplaceUser.name || ''),
      address: String(deliveryAddress || marketplaceUser.chosenAddress || ''),
      email: customerEmail ? String(customerEmail) : marketplaceUser.email || '',
      avatar: marketplaceUser.image || null,
    });

    if (!matchPlan.preserveExistingClient) {
    await prisma.buyer.upsert({
      where: { buyerId: buyerPerDistributorId },
      update: {
        ...(marketplaceUser.name ? { owner: marketplaceUser.name } : {}),
        ...(marketplaceUser.email ? { email: marketplaceUser.email } : {}),
        ...(marketplaceUser.phone ? { phone: marketplaceUser.phone } : {}),
        ...(marketplaceUser.storeName ? { storeName: marketplaceUser.storeName } : {}),
        ...(marketplaceUser.chosenAddress ? { address: marketplaceUser.chosenAddress } : {}),
        ...(marketplaceUser.image ? { avatar: marketplaceUser.image } : {}),
        userId: distributorUserIdFromClient,
      },
      create: {
        buyerId: buyerPerDistributorId,
        owner: marketplaceUser.name || 'Mobile User',
        email: marketplaceUser.email || '',
        phone: marketplaceUser.phone || '',
        storeName: marketplaceUser.storeName || 'Mobile Store',
        // Leave blank until distributor sets segment / merge fills from CRM buyer.
        businessType: '',
        address: marketplaceUser.chosenAddress || '',
        avatar: marketplaceUser.image || null,
        status: 'Active',
        userId: distributorUserIdFromClient,
      },
    });
    }

    const buyerBusinessType = await loadBuyerBusinessTypeByBuyerId(matchPlan.buyerId);

    const groupSubtotal = Array.isArray(orderItems)
      ? orderItems.reduce((sum: number, it: OrderItemInput) => sum + parseFloat(String(it.subtotal || 0)), 0)
      : 0;
    const groupTotalOrders = Array.isArray(orderItems)
      ? orderItems.reduce((sum: number, it: OrderItemInput) => sum + parseInt(String(it.packageQuantity || 1)), 0)
      : 0;
    const groupShipping = parseFloat(String(shippingFee || 0));
    const groupDiscounts = parseFloat(String(discounts || 0));
    const groupTotalAmount = groupSubtotal + groupShipping - groupDiscounts;

    const groupOrderId = String(orderId);
    const orderDateValue = parseOptionalDate(orderDate) ?? new Date();
    const estimatedDelivery = await resolveEstimatedDeliveryForDistributor(
      distributorUserIdFromClient,
      orderDateValue,
      normalizedEstimatedMinDays,
      normalizedEstimatedMaxDays,
    );
    const orderData = {
      orderId: groupOrderId,
      buyerId: matchPlan.buyerId,
      buyerIdSnapshot: matchPlan.buyerId,
      orderDate: orderDateValue,
      orderDateSnapshot: orderDateValue,
      orderStatus: String(orderStatus || 'Pending'),
      paymentStatus: String(paymentStatus || 'Unpaid'),
      deliveryMethod: String(deliveryMethod || 'Seller/Distributor Delivery'),
      deliveryOption: normalizedDeliveryOption,
      subtotal: groupSubtotal,
      discounts: groupDiscounts,
      shippingFee: groupShipping,
      totalAmount: groupTotalAmount,
      paymentTerms: String(paymentTerms || 'Cash on Delivery'),
      totalOrders: groupTotalOrders,
      contactPerson: String(contactPerson || marketplaceUser.name || ''),
      contactPersonSnapshot: String(contactPerson || marketplaceUser.name || ''),
      storeName: String(storeName || marketplaceUser.storeName || ''),
      storeNameSnapshot: String(storeName || marketplaceUser.storeName || ''),
      contactPhone: String(contactPhone || marketplaceUser.phone || ''),
      contactPhoneSnapshot: String(contactPhone || marketplaceUser.phone || ''),
      customerEmail: customerEmail ? String(customerEmail) : marketplaceUser.email || '',
      customerEmailSnapshot: customerEmail ? String(customerEmail) : marketplaceUser.email || '',
      deliveryAddress: String(deliveryAddress || marketplaceUser.chosenAddress || ''),
      deliveryAddressSnapshot: String(deliveryAddress || marketplaceUser.chosenAddress || ''),
      preferredPickupDate: normalizedPreferredPickupDate,
      preferredPickupTime: normalizedPreferredPickupTime,
      shippingMethodLabel: normalizedShippingLabel,
      shippingMethod: normalizedShippingMethod,
      estimatedArrivalMinDays: estimatedDelivery.estimatedArrivalMinDays,
      estimatedArrivalMaxDays: estimatedDelivery.estimatedArrivalMaxDays,
      estimatedArrivalDate: estimatedDelivery.estimatedArrivalDate,
      userId: distributorUserIdFromClient,
    };
    const order = await prisma.order.create({ data: orderData });
    try {
      await finalizeMarketplaceClientMatch(matchPlan, order.orderId);
    } catch (error) {
      console.warn('[Mobile Orders] Client match finalize failed:', error);
    }

    if (order.userId) {
      try {
        await NotificationService.createOrderNotification(
          order.userId,
          order.orderId,
          'Pending',
          order.storeName || 'Unknown Store',
          groupTotalAmount,
        );
      } catch (err) {
        console.error('Failed to create order notification:', err);
      }

      if (order.buyerId) {
        try {
          await prisma.$transaction(async (tx) => {
            await tx.buyer.upsert({
              where: { buyerId: order.buyerId as string },
              update: {},
              create: {
                buyerId: order.buyerId as string,
                storeName: order.storeName || 'Unknown Store',
                userId: order.userId || undefined,
                owner: order.contactPerson || 'Unknown',
                email: order.customerEmail || '',
                phone: order.contactPhone || '',
                businessType: '',
                address: order.deliveryAddress || '',
                status: 'Active',
              },
              select: { id: true, buyerId: true },
            });

            const orderCount = await tx.order.count({
              where: {
                userId: order.userId,
                buyerId: order.buyerId as string,
                isDeleted: false,
              },
            });

            if (orderCount === 1 && order.userId) {
              await NotificationService.createNewBuyerNotification(
                order.userId,
                order.buyerId as string,
                order.storeName || 'Unknown Store',
                true,
              );
            }
          });
        } catch (error) {
          console.warn('[Mobile Orders] Failed to check/notify first order for buyer:', {
            buyerId: order.buyerId,
            orderId: order.orderId,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }

      try {
        const { invalidateDashboardCache } = await import('@/lib/queryCache');
        await invalidateDashboardCache(order.userId);
      } catch (error) {
        console.warn('[Mobile Orders] Failed to invalidate dashboard cache:', {
          userId: order.userId,
          orderId: order.orderId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    if (Array.isArray(orderItems) && orderItems.length > 0) {
      const usedOfferIds: string[] = [];
      const distributorCurrencySnapshot =
        (await prisma.user.findUnique({
          where: { id: distributorUserIdFromClient },
          select: { currency: true },
        }))?.currency ?? 'IDR';
      await runInteractiveTransaction(async (tx) => {
        const orderItemPromises = orderItems.map(async (item: OrderItemInput) => {
          const product = await tx.product.findFirst({
            where: { productId: String(item.productId || '') },
            include: { variants: true, variantOptions: orderFlowVariantOptionsInclude },
          });
          if (!product) throw new Error(`Product not found: ${item.productId}`);

          let variantOption = null;
          if (item.variantId) {
            variantOption = product.variantOptions?.find((vo) => vo.id === item.variantId);
            if (!variantOption) {
              throw new Error(`Variant option with ID ${item.variantId} not found for product: ${item.productId}`);
            }
          } else {
            variantOption = product.variantOptions?.find((vo) => vo.isDefault) || product.variantOptions?.[0];
          }

          if (!variantOption) throw new Error(`No variant options found for product: ${item.productId}.`);
          const packageQuantity = parseInt(String(item.packageQuantity || 1));
          const piecesPerPackage = parseInt(String(item.piecesPerPackage || 1));
          const totalQuantity = packageQuantity * piecesPerPackage;
          const orderTotal = groupTotalAmount;
          const segmentUnitPrice = resolveMarketplaceStockLevelUnitPrice(product, variantOption, buyerBusinessType, String(item.packageType || 'Pieces'), piecesPerPackage);
          const variantForValidation = {
            id: variantOption.id ?? null,
            sellingPrice: segmentUnitPrice,
            originalSellingPrice: variantOption.originalSellingPrice
              ? parsePrice(
                  variantOption.originalSellingPrice as
                    | string
                    | number
                    | { toNumber?: () => number; toString?: () => string }
                    | null
                    | undefined,
                )
              : null,
            moq: variantOption.moq || null,
          };
          const offerValidation = await validateOfferForProduct(
            product.productId,
            userIdNum,
            orderTotal,
            totalQuantity,
            tx,
            packageQuantity,
            variantForValidation,
            matchPlan.buyerId,
            String(item.packageType || 'Pieces'),
          );

          let variantNameSnapshot: string | null = null;
          if (variantOption.attributes) {
            const attributes = variantOption.attributes as Record<string, string>;
            variantNameSnapshot = Object.entries(attributes)
              .map(([key, value]) => `${key}: ${value}`)
              .join(', ');
          } else {
            variantNameSnapshot = item.variantName || 'Default';
          }

          if (offerValidation.isValid && offerValidation.offerId) {
            if (!usedOfferIds.includes(offerValidation.offerId)) usedOfferIds.push(offerValidation.offerId);
            if (offerValidation.applicableDiscountTypes && offerValidation.applicableDiscountTypes.length > 0) {
              await trackOfferUsageForAllTypes(
                offerValidation.offerId,
                offerValidation.applicableDiscountTypes,
                userIdNum,
                tx,
              );
            } else if (offerValidation.discountTypeId) {
              await trackOfferUsageUtil(
                offerValidation.offerId,
                offerValidation.discountTypeId,
                userIdNum,
                offerValidation.discountAmount || 0,
                tx,
              );
            }
          }

          const linePricing = resolveLinePricing({
              offerValidation,
              baseUnitPrice: segmentUnitPrice,
            });
          const orderItemData = buildOrderItemCreateData({
            orderId: order.orderId,
            item,
            product,
            variantOption,
            piecesPerPackage,
            packageQuantity,
            variantNameSnapshot,
            currencySnapshot: distributorCurrencySnapshot,
            offerValidation,
            resolvedUnitPrice: linePricing.unitPrice,
            pricingSource: linePricing.pricingSource,
          });

          return tx.orderItem.create({ data: orderItemData });
        });
        const createdItems = await Promise.all(orderItemPromises);
        const resolvedSubtotal = createdItems.reduce(
          (sum, row) => sum + Number(row.subtotal || 0),
          0,
        );
        const anyPending = createdItems.some((row) => !(Number(row.subtotal) > 0));
        const resolvedTotal = anyPending
          ? 0
          : Math.max(
              0,
              resolvedSubtotal + Number(order.shippingFee || 0) - Number(order.discounts || 0),
            );
        if (resolvedSubtotal !== Number(order.subtotal || 0) || resolvedTotal !== Number(order.totalAmount || 0)) {
          await tx.order.update({
            where: { id: order.id },
            data: {
              subtotal: resolvedSubtotal,
              totalAmount: resolvedTotal,
            },
          });
        }
      });
      if (usedOfferIds.length > 0) {
        await updateOfferStatusesBasedOnLimits(usedOfferIds);
      }
    }

    try {
      await syncOrderToBuyerProfile(matchPlan.buyerId, distributorUserIdFromClient);
    } catch (err) {
      console.error('[mobileOrdersService] Failed to sync order to buyer profile:', err);
    }

    const createdOrdersFull = await prisma.order.findMany({
      where: { orderId: { in: [order.orderId] } },
      include: { orderItemsRel: { include: { product: true } } },
    });
    enqueueSideEffect('broadcastOrderUpdate(mobileOrders.single)', async () => broadcastOrderUpdate([order.orderId]), {
      retries: 2,
    });

    return NextResponse.json(
      { success: true, orders: createdOrdersFull, order: createdOrdersFull[0] },
      {
        status: 201,
        headers: { ...headers, 'Cache-Control': 'no-store, no-cache, must-revalidate, private' },
      },
    );
  }

  const distributorToItems: Map<number, OrderItemInput[]> = new Map();
  if (Array.isArray(orderItems) && orderItems.length > 0) {
    const productIds = orderItems.map((item: OrderItemInput) => String(item.productId));
    const products = await prisma.product.findMany({
      where: { productId: { in: productIds } },
      select: { productId: true, userId: true },
    });
    const productIdToUserId = new Map<string, number>();
    products.forEach((p) => {
      if (p.userId) productIdToUserId.set(p.productId, p.userId);
    });

    for (const item of orderItems) {
      const ownerId = productIdToUserId.get(String(item.productId));
      if (!ownerId) {
        return NextResponse.json(
          { error: `Unable to resolve distributor for product ${String(item.productId)}. Please retry.` },
          { status: 400, headers },
        );
      }
      if (!distributorToItems.has(ownerId)) distributorToItems.set(ownerId, []);
      distributorToItems.get(ownerId)!.push(item as OrderItemInput);
    }
  }

  if (distributorToItems.size === 0) {
    return NextResponse.json({ error: 'Unable to determine distributors for products' }, { status: 400, headers });
  }

  if (distributorToItems.size !== 1 || !distributorToItems.has(storefrontId)) {
    return NextResponse.json(
      { error: 'You can only order from the distributor storefront you signed into', code: 'NOT_A_MEMBER' },
      { status: 403, headers },
    );
  }

  // Validate items (variants + promo free qty + stock precheck) BEFORE creating any orders to avoid partial writes.
  // Stock precheck here is advisory only — no reservation or decrement; inventory is deducted on dashboard confirm.
  if (Array.isArray(orderItems) && orderItems.length > 0) {
    const plannedBuyerByDistributor = new Map<number, string>();
    for (const item of orderItems) {
      const product = await prisma.product.findFirst({
        where: { productId: String(item.productId || '') },
        include: { variants: true, variantOptions: orderFlowVariantOptionsInclude },
      });

      if (!product) {
        return NextResponse.json({ error: `Product not found: ${item.productId}` }, { status: 404, headers });
      }

      let variantOption = null;
      if (item.variantId) {
        variantOption = product.variantOptions?.find((vo) => vo.id === item.variantId);
        if (!variantOption) {
          return NextResponse.json(
            { error: `Variant option with ID ${item.variantId} not found for product: ${item.productId}` },
            { status: 404, headers },
          );
        }
      } else {
        variantOption = product.variantOptions?.find((vo) => vo.isDefault) || product.variantOptions?.[0];
      }

      if (!variantOption) {
        return NextResponse.json(
          { error: `No variant options found for product: ${item.productId}` },
          { status: 404, headers },
        );
      }
      const packageQuantity = item.packageQuantity || 1;
      const piecesPerPackage = item.piecesPerPackage || 1;
      const totalPieces = packageQuantity * piecesPerPackage;

      const variantValidation = await validateVariant(
        String(item.productId || ''),
        item.variantId,
        totalPieces,
        packageQuantity,
        String(item.packageType || 'Pieces'),
        piecesPerPackage,
      );
      if (!variantValidation.isValid) {
        return NextResponse.json({ error: variantValidation.error }, { status: 404, headers });
      }

      const orderedQty = parseInt(String(item.packageQuantity || 1));
      const qtyForPrecheck = computeTotalQtyNeededWithBuyXGetY({
        packageQuantity: orderedQty,
        piecesPerPackage,
        moqPieces: variantOption.moq,
        promotionDetails: null,
      });
      let orderedPieces = qtyForPrecheck.orderedPieces;
      let totalQtyNeeded = qtyForPrecheck.totalQtyNeeded;

      let precheckBuyerId = '';
      if (product.userId) {
        const cachedBuyerId = plannedBuyerByDistributor.get(product.userId);
        if (cachedBuyerId) {
          precheckBuyerId = cachedBuyerId;
        } else {
          const precheckPlan = await planMarketplaceClientMatch({
            distributorId: product.userId,
            intendedBuyerId: buildMobileBuyerId(marketplaceUser.id, product.userId),
            phone: String(contactPhone || marketplaceUser.phone || ''),
            storeName: String(storeName || marketplaceUser.storeName || ''),
            ownerName: String(contactPerson || marketplaceUser.name || ''),
            address: String(deliveryAddress || marketplaceUser.chosenAddress || ''),
            email: customerEmail ? String(customerEmail) : marketplaceUser.email || '',
            avatar: marketplaceUser.image || null,
          });
          precheckBuyerId = precheckPlan.buyerId;
          plannedBuyerByDistributor.set(product.userId, precheckPlan.buyerId);
        }
      }
      const productOffer = precheckBuyerId
        ? await getOfferForClientAndProduct(precheckBuyerId, product.productId, {
            userId: product.userId ?? undefined,
            variantOptionId: variantOption.id ?? null,
            stockLevelName: String(item.packageType || 'Pieces'),
          })
        : null;

      const freeQty =
        productOffer?.freeQuantity != null && productOffer.freeQuantity > 0
          ? productOffer.freeQuantity
          : productOffer?.discountType === 'buy_x_get_y'
            ? Math.round(productOffer.discountValue)
            : null;
      const buyQty =
        productOffer?.buyQuantity != null && productOffer.buyQuantity > 0
          ? productOffer.buyQuantity
          : null;
      const hasBxgyPromo =
        productOffer != null &&
        buyQty != null &&
        freeQty != null &&
        freeQty > 0 &&
        (productOffer.discountType === 'buy_x_get_y' ||
          productOffer.discountType === 'percentage' ||
          productOffer.discountType === 'fixed_amount' ||
          productOffer.discountType === 'fixed_amount');

      if (hasBxgyPromo) {
        const moqPieces = resolveMoqInPieces({
          packageType: String(item.packageType || 'Pieces'),
          piecesPerPackage,
          moqPieces: variantOption.moq,
          moqByStockLevel: (variantOption as { moqByStockLevel?: Record<string, number> | null }).moqByStockLevel,
        });
        const promotionDetails = {
          minQuantity: buyQty,
          freeQuantity: freeQty,
          applyMode: productOffer?.promotionApplyMode ?? 'after_moq',
          moq: moqPieces,
        };

        const promoQty = computeTotalQtyNeededWithBuyXGetY({
          packageQuantity: orderedQty,
          piecesPerPackage,
          moqPieces,
          promotionDetails,
        });
        orderedPieces = promoQty.orderedPieces;
        totalQtyNeeded = promoQty.totalQtyNeeded;
      }

      const availableStock = Number(variantOption.stockQuantity) || 0;
      if (availableStock < totalQtyNeeded) {
        const variantName = variantOption.attributes
          ? Object.entries(variantOption.attributes)
              .map(([k, v]) => `${k}: ${v}`)
              .join(', ')
          : 'Default';

        const freeItems = totalQtyNeeded - orderedPieces;
        return NextResponse.json(
          {
            error: `Insufficient stock for ${product.name} (${variantName}). Available: ${availableStock}, Required: ${totalQtyNeeded} pieces (${orderedPieces} ordered + ${freeItems} free)`,
          },
          { status: 400, headers },
        );
      }
    }
  }

  const createdOrders: Array<{ orderId: string }> = [];
  let groupIndex = 0;
  for (const [distributorUserId, itemsForDistributor] of distributorToItems.entries()) {
    groupIndex += 1;
    const buyerPerDistributorId = buildMobileBuyerId(marketplaceUser.id, distributorUserId);
    const matchPlan = await planMarketplaceClientMatch({
      distributorId: distributorUserId,
      intendedBuyerId: buyerPerDistributorId,
      phone: String(contactPhone || marketplaceUser.phone || ''),
      storeName: String(storeName || marketplaceUser.storeName || ''),
      ownerName: String(contactPerson || marketplaceUser.name || ''),
      address: String(deliveryAddress || marketplaceUser.chosenAddress || ''),
      email: customerEmail ? String(customerEmail) : marketplaceUser.email || '',
      avatar: marketplaceUser.image || null,
    });

    if (!matchPlan.preserveExistingClient) {
    await prisma.buyer.upsert({
      where: { buyerId: buyerPerDistributorId },
      update: {
        ...(marketplaceUser.name ? { owner: marketplaceUser.name } : {}),
        ...(marketplaceUser.email ? { email: marketplaceUser.email } : {}),
        ...(marketplaceUser.phone ? { phone: marketplaceUser.phone } : {}),
        ...(marketplaceUser.storeName ? { storeName: marketplaceUser.storeName } : {}),
        ...(marketplaceUser.chosenAddress ? { address: marketplaceUser.chosenAddress } : {}),
        ...(marketplaceUser.image ? { avatar: marketplaceUser.image } : {}),
        userId: distributorUserId,
      },
      create: {
        buyerId: buyerPerDistributorId,
        owner: marketplaceUser.name || 'Mobile User',
        email: marketplaceUser.email || '',
        phone: marketplaceUser.phone || '',
        storeName: marketplaceUser.storeName || 'Mobile Store',
        businessType: '',
        address: marketplaceUser.chosenAddress || '',
        avatar: marketplaceUser.image || null,
        status: 'Active',
        userId: distributorUserId,
      },
    });
    }

    const buyerBusinessType = await loadBuyerBusinessTypeByBuyerId(matchPlan.buyerId);

    const groupSubtotal = itemsForDistributor.reduce(
      (sum: number, it: OrderItemInput) => sum + parseFloat(String(it.subtotal || 0)),
      0,
    );
    const groupTotalOrders = itemsForDistributor.reduce(
      (sum: number, it: OrderItemInput) => sum + parseInt(String(it.packageQuantity || 1)),
      0,
    );
    const groupsCount = distributorToItems.size;
    const groupIndex0 = groupIndex - 1;

    const totalShippingCents = Math.round(parseFloat(String(shippingFee || 0)) * 100);
    const totalDiscountsCents = Math.round(parseFloat(String(discounts || 0)) * 100);

    const baseShippingCents = Math.floor(totalShippingCents / groupsCount);
    const shippingRemainder = totalShippingCents % groupsCount;
    const groupShippingCents = baseShippingCents + (groupIndex0 < shippingRemainder ? 1 : 0);

    const baseDiscountsCents = Math.floor(totalDiscountsCents / groupsCount);
    const discountsRemainder = totalDiscountsCents % groupsCount;
    const groupDiscountsCents = baseDiscountsCents + (groupIndex0 < discountsRemainder ? 1 : 0);

    const groupShipping = groupShippingCents / 100;
    const groupDiscounts = groupDiscountsCents / 100;
    const groupTotalAmount = groupSubtotal + groupShipping - groupDiscounts;

    const groupOrderId = distributorToItems.size > 1 ? `${String(orderId)}-${groupIndex}` : String(orderId);
    const orderDateValue = parseOptionalDate(orderDate) ?? new Date();
    const estimatedDelivery = await resolveEstimatedDeliveryForDistributor(
      distributorUserId,
      orderDateValue,
      normalizedEstimatedMinDays,
      normalizedEstimatedMaxDays,
    );
    const orderData = {
      orderId: groupOrderId,
      buyerId: matchPlan.buyerId,
      buyerIdSnapshot: matchPlan.buyerId,
      orderDate: orderDateValue,
      orderDateSnapshot: orderDateValue,
      orderStatus: String(orderStatus || 'Pending'),
      paymentStatus: String(paymentStatus || 'Unpaid'),
      deliveryMethod: String(deliveryMethod || 'Seller/Distributor Delivery'),
      deliveryOption: normalizedDeliveryOption,
      subtotal: groupSubtotal,
      discounts: groupDiscounts,
      shippingFee: groupShipping,
      totalAmount: groupTotalAmount,
      paymentTerms: String(paymentTerms || 'Cash on Delivery'),
      totalOrders: groupTotalOrders,
      contactPerson: String(contactPerson || marketplaceUser.name || ''),
      contactPersonSnapshot: String(contactPerson || marketplaceUser.name || ''),
      storeName: String(storeName || marketplaceUser.storeName || ''),
      storeNameSnapshot: String(storeName || marketplaceUser.storeName || ''),
      contactPhone: String(contactPhone || marketplaceUser.phone || ''),
      contactPhoneSnapshot: String(contactPhone || marketplaceUser.phone || ''),
      customerEmail: customerEmail ? String(customerEmail) : marketplaceUser.email || '',
      customerEmailSnapshot: customerEmail ? String(customerEmail) : marketplaceUser.email || '',
      deliveryAddress: String(deliveryAddress || marketplaceUser.chosenAddress || ''),
      deliveryAddressSnapshot: String(deliveryAddress || marketplaceUser.chosenAddress || ''),
      preferredPickupDate: normalizedPreferredPickupDate,
      preferredPickupTime: normalizedPreferredPickupTime,
      shippingMethodLabel: normalizedShippingLabel,
      shippingMethod: normalizedShippingMethod,
      estimatedArrivalMinDays: estimatedDelivery.estimatedArrivalMinDays,
      estimatedArrivalMaxDays: estimatedDelivery.estimatedArrivalMaxDays,
      estimatedArrivalDate: estimatedDelivery.estimatedArrivalDate,
      userId: distributorUserId,
    };

    const usedOfferIds: string[] = [];
    let order;
    try {
      const distributorCurrencySnapshot =
        (await prisma.user.findUnique({
          where: { id: distributorUserId },
          select: { currency: true },
        }))?.currency ?? 'IDR';
      order = await runInteractiveTransaction(async (tx) => {
        const createdOrder = await tx.order.create({ data: orderData });

        if (itemsForDistributor.length > 0) {
          const orderItemPromises = itemsForDistributor.map(async (item: OrderItemInput) => {
            const product = await tx.product.findFirst({
              where: { productId: String(item.productId || '') },
              include: { variants: true, variantOptions: orderFlowVariantOptionsInclude },
            });
            if (!product) throw new Error(`Product not found: ${item.productId}`);

            const variantOption = selectVariantOption(product, { variantId: item.variantId ?? null });
            if (!variantOption) throw new Error(`No variant options found for product: ${item.productId}.`);

            // Compute total quantity needed INCLUDING buy_x_get_y free items inside the transaction.
            const packageQuantity = parseInt(String(item.packageQuantity || 1));
            const piecesPerPackage = parseInt(String(item.piecesPerPackage || 1));
            let orderedPieces = packageQuantity * piecesPerPackage;
            let totalQtyNeeded = orderedPieces;

            const productOffer = await getOfferForClientAndProduct(
              buyerPerDistributorId,
              product.productId,
              {
                userId: product.userId ?? undefined,
                db: tx,
                variantOptionId: variantOption.id ?? null,
                stockLevelName: String(item.packageType || 'Pieces'),
              },
            );

            const freeQty =
              productOffer?.freeQuantity != null && productOffer.freeQuantity > 0
                ? productOffer.freeQuantity
                : productOffer?.discountType === 'buy_x_get_y'
                  ? Math.round(productOffer.discountValue)
                  : null;
            const buyQty =
              productOffer?.buyQuantity != null && productOffer.buyQuantity > 0
                ? productOffer.buyQuantity
                : null;
            const hasBxgyPromo =
              productOffer != null &&
              buyQty != null &&
              freeQty != null &&
              freeQty > 0 &&
              (productOffer.discountType === 'buy_x_get_y' ||
                productOffer.discountType === 'percentage' ||
                productOffer.discountType === 'fixed_amount' ||
                productOffer.discountType === 'fixed_amount');

            if (hasBxgyPromo) {
              const moqPieces = resolveMoqInPieces({
                packageType: String(item.packageType || 'Pieces'),
                piecesPerPackage,
                moqPieces: variantOption.moq,
                moqByStockLevel: (variantOption as { moqByStockLevel?: Record<string, number> | null }).moqByStockLevel,
              });
              const promotionDetails = {
                minQuantity: buyQty,
                freeQuantity: freeQty,
                applyMode: productOffer?.promotionApplyMode ?? 'after_moq',
                moq: moqPieces,
              };
              const qty = computeTotalQtyNeededWithBuyXGetY({
                packageQuantity,
                piecesPerPackage,
                moqPieces,
                promotionDetails,
              });
              orderedPieces = qty.orderedPieces;
              totalQtyNeeded = qty.totalQtyNeeded;
            }

            // No stock decrement here. Checkout pre-check (above) is advisory only; deduction runs when the
            // dashboard confirms the order (Pending → Confirmed via updateOrder). Concurrent oversells are
            // possible until that confirmation.
            const totalQuantity = orderedPieces;
            const orderTotal = groupTotalAmount;
            const segmentUnitPrice = resolveMarketplaceStockLevelUnitPrice(product, variantOption, buyerBusinessType, String(item.packageType || 'Pieces'), piecesPerPackage);
            const variantForValidation = {
              id: variantOption.id ?? null,
              sellingPrice: segmentUnitPrice,
              originalSellingPrice: variantOption.originalSellingPrice
                ? parsePrice(
                    variantOption.originalSellingPrice as
                      | string
                      | number
                      | { toNumber?: () => number; toString?: () => string }
                      | null
                      | undefined,
                  )
                : null,
              moq: variantOption.moq || null,
            };
            const offerValidation = await validateOfferForProduct(
              product.productId,
              userIdNum,
              orderTotal,
              totalQuantity,
              tx,
              packageQuantity,
              variantForValidation,
              matchPlan.buyerId,
              String(item.packageType || 'Pieces'),
            );

            let variantNameSnapshot: string | null = null;
            if (variantOption.attributes) {
              const attributes = variantOption.attributes as Record<string, string>;
              variantNameSnapshot = Object.entries(attributes)
                .map(([key, value]) => `${key}: ${value}`)
                .join(', ');
            } else {
              variantNameSnapshot = item.variantName || 'Default';
            }

            if (offerValidation.isValid && offerValidation.offerId) {
              if (!usedOfferIds.includes(offerValidation.offerId)) usedOfferIds.push(offerValidation.offerId);
              if (offerValidation.applicableDiscountTypes && offerValidation.applicableDiscountTypes.length > 0) {
                await trackOfferUsageForAllTypes(
                  offerValidation.offerId,
                  offerValidation.applicableDiscountTypes,
                  userIdNum,
                  tx,
                );
              } else if (offerValidation.discountTypeId) {
                await trackOfferUsageUtil(
                  offerValidation.offerId,
                  offerValidation.discountTypeId,
                  userIdNum,
                  offerValidation.discountAmount || 0,
                  tx,
                );
              }
            }

            const linePricing = resolveLinePricing({
                offerValidation,
                baseUnitPrice: segmentUnitPrice,
              });
            const orderItemData = buildOrderItemCreateData({
              orderId: createdOrder.orderId,
              item,
              product,
              variantOption,
              piecesPerPackage,
              packageQuantity,
              variantNameSnapshot,
              currencySnapshot: distributorCurrencySnapshot,
              offerValidation,
              resolvedUnitPrice: linePricing.unitPrice,
              pricingSource: linePricing.pricingSource,
            });

            return tx.orderItem.create({ data: orderItemData });
          });

          const createdItems = await Promise.all(orderItemPromises);
          const resolvedSubtotal = createdItems.reduce(
            (sum, row) => sum + Number(row.subtotal || 0),
            0,
          );
          const anyPending = createdItems.some((row) => !(Number(row.subtotal) > 0));
          const resolvedTotal = anyPending
            ? 0
            : Math.max(0, resolvedSubtotal + groupShipping - groupDiscounts);
          if (
            resolvedSubtotal !== Number(createdOrder.subtotal || 0) ||
            resolvedTotal !== Number(createdOrder.totalAmount || 0)
          ) {
            return tx.order.update({
              where: { id: createdOrder.id },
              data: {
                subtotal: resolvedSubtotal,
                totalAmount: resolvedTotal,
              },
            });
          }
        }

        return createdOrder;
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to create order';
      return NextResponse.json({ error: message }, { status: 400, headers });
    }

    createdOrders.push({ orderId: order.orderId });
    try {
      await finalizeMarketplaceClientMatch(matchPlan, order.orderId);
    } catch (error) {
      console.warn('[Mobile Orders] Client match finalize failed:', error);
    }

    if (order.userId) {
      try {
        await NotificationService.createOrderNotification(
          order.userId,
          order.orderId,
          'Pending',
          order.storeName || 'Unknown Store',
          Number(order.totalAmount) || 0,
        );
      } catch (err) {
        console.warn('[Mobile Orders] Failed to create order notification:', {
          userId: order.userId,
          orderId: order.orderId,
          error: err instanceof Error ? err.message : String(err),
        });
      }

      if (order.buyerId) {
        try {
          await prisma.$transaction(async (tx) => {
            await tx.buyer.upsert({
              where: { buyerId: order.buyerId as string },
              update: {},
              create: {
                buyerId: order.buyerId as string,
                storeName: order.storeName || 'Unknown Store',
                userId: order.userId || undefined,
                owner: order.contactPerson || 'Unknown',
                email: order.customerEmail || '',
                phone: order.contactPhone || '',
                businessType: '',
                address: order.deliveryAddress || '',
                status: 'Active',
              },
              select: { id: true, buyerId: true },
            });

            const orderCount = await tx.order.count({
              where: {
                userId: order.userId,
                buyerId: order.buyerId as string,
                isDeleted: false,
              },
            });

            if (orderCount === 1 && order.userId) {
              await NotificationService.createNewBuyerNotification(
                order.userId,
                order.buyerId as string,
                order.storeName || 'Unknown Store',
                true,
              );
            }
          });
        } catch (error) {
          console.warn('[Mobile Orders] Failed to check/notify first order for buyer (second path):', {
            buyerId: order.buyerId,
            orderId: order.orderId,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }

      try {
        const { invalidateDashboardCache } = await import('@/lib/queryCache');
        await invalidateDashboardCache(order.userId);
      } catch (error) {
        console.warn('[Mobile Orders] Failed to invalidate dashboard cache (second path):', {
          userId: order.userId,
          orderId: order.orderId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    if (usedOfferIds.length > 0) {
      await updateOfferStatusesBasedOnLimits(usedOfferIds);
    }

    try {
      await syncOrderToBuyerProfile((await prisma.order.findUnique({ where: { orderId: order.orderId } }))!.buyerId!, distributorUserId);
    } catch (err) {
      console.error('[mobileOrdersService] Failed to sync order to buyer profile:', err);
    }
  }

  const createdOrdersFull = await prisma.order.findMany({
    where: { orderId: { in: createdOrders.map((o) => o.orderId) } },
    include: { orderItemsRel: { include: { product: true } } },
  });
  if (createdOrders.length > 0) {
    enqueueSideEffect(
      'broadcastOrderUpdate(mobileOrders.multi)',
      async () => broadcastOrderUpdate(createdOrders.map((o) => o.orderId)),
      { retries: 2 },
    );
  }
  return NextResponse.json(
    { success: true, orders: createdOrdersFull, order: createdOrdersFull[0] },
    {
      status: 201,
      headers: { ...headers, 'Cache-Control': 'no-store, no-cache, must-revalidate, private' },
    },
  );
}

