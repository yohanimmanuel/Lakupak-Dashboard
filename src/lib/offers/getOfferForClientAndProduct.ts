import type { Prisma, PrismaClient } from '@/lib/db';
import { normalizePromotionApplyMode } from '@/utils/promotionUtils';
import { getStartOfDay, getEndOfDay } from '@/lib/dateUtils';
import { prisma as defaultPrisma } from '@/app/api/graphql/modules/common/prisma';

type DbClient = PrismaClient | Prisma.TransactionClient;

export type OfferDiscountType =
  | 'percentage'
  | 'fixed_amount'
  | 'buy_x_get_y';

export type ResolvedOffer = {
  id: string;
  offerId: string;
  buyerId: string | null;
  productId: string | null;
  categoryId: string | null;
  variantOptionId: number | null;
  eligibleStockLevels: string[] | null;
  discountType: OfferDiscountType;
  discountValue: number;
  buyQuantity: number | null;
  freeQuantity: number | null;
  promotionApplyMode: 'from_zero' | 'after_moq';
  startDate: Date;
  endDate: Date | null;
  status: string;
  name: string | null;
  notes: string | null;
  description: string | null;
};

export type AppliedOfferPrice = {
  /** Unit price after applying the offer (may equal base for BXGY-only). */
  unitPrice: number;
  discountAmount: number;
  discountPercentage: number | null;
  /** For buy_x_get_y / combo: promotion metadata. */
  promotionDetails: {
    type: 'buy_x_get_y';
    buyQuantity: number;
    discountValue: number;
    freeQuantity: number;
    applyMode: 'from_zero' | 'after_moq';
  } | null;
};

function toNumber(value: unknown): number {
  if (value == null) return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'object' && value !== null && typeof (value as { toNumber?: () => number }).toNumber === 'function') {
    const n = (value as { toNumber: () => number }).toNumber();
    return Number.isFinite(n) ? n : 0;
  }
  const n = Number.parseFloat(String(value));
  return Number.isFinite(n) ? n : 0;
}

function mapOffer(row: {
  id: string;
  offerId: string;
  buyerId: string | null;
  productId: string | null;
  categoryId: string | null;
  variantOptionId?: number | null;
  eligibleStockLevels?: unknown;
  discountType: string;
  discountValue: unknown;
  buyQuantity: number | null;
  freeQuantity?: number | null;
  promotionApplyMode?: string | null;
  startDate: Date;
  endDate: Date | null;
  status: string;
  name?: string | null;
  notes: string | null;
  description: string | null;
}): ResolvedOffer {
  return {
    id: row.id,
    offerId: row.offerId,
    buyerId: row.buyerId,
    productId: row.productId,
    categoryId: row.categoryId,
    variantOptionId: row.variantOptionId ?? null,
    eligibleStockLevels: row.eligibleStockLevels == null
      ? null
      : Array.isArray(row.eligibleStockLevels)
        ? row.eligibleStockLevels.filter((name): name is string => typeof name === 'string')
        : [],
    discountType: row.discountType as OfferDiscountType,
    discountValue: toNumber(row.discountValue),
    buyQuantity: row.buyQuantity,
    freeQuantity: row.freeQuantity ?? null,
    promotionApplyMode: normalizePromotionApplyMode(row.promotionApplyMode),
    startDate: row.startDate,
    endDate: row.endDate,
    status: row.status,
    name: row.name ?? null,
    notes: row.notes,
    description: row.description,
  };
}

/**
 * Resolve the ACTIVE per-client offer for a buyer + product.
 * Resolution order:
 * 1) variant-specific offer (when variantOptionId provided)
 * 2) whole-product offer (productId set, variantOptionId null)
 * 3) category offer
 * Never returns another client's offer.
 */
export async function getOfferForClientAndProduct(
  clientId: string,
  productId: string,
  opts?: {
    userId?: number;
    at?: Date;
    db?: DbClient;
    variantOptionId?: number | null;
    stockLevelName?: string | null;
  },
): Promise<ResolvedOffer | null> {
  const buyerId = String(clientId || '').trim();
  const pid = String(productId || '').trim();
  if (!buyerId || !pid) return null;

  const db = opts?.db ?? defaultPrisma;
  const at = opts?.at ?? new Date();
  const atStart = getStartOfDay(at);
  const atEnd = getEndOfDay(at);
  const variantOptionId =
    opts?.variantOptionId != null && Number.isFinite(Number(opts.variantOptionId))
      ? Number(opts.variantOptionId)
      : null;

  const product = await db.product.findFirst({
    where: {
      productId: pid,
      ...(opts?.userId != null ? { userId: opts.userId } : {}),
    },
    select: {
      productId: true,
      merchandisingCategorySlug: true,
      userId: true,
    },
  });
  if (!product) return null;

  const dateWindow: Prisma.OfferWhereInput = {
    startDate: { lte: atEnd },
    OR: [{ endDate: null }, { endDate: { gte: atStart } }],
  };

  const baseWhere: Prisma.OfferWhereInput = {
    buyerId,
    status: 'active',
    ...dateWindow,
    ...(opts?.userId != null
      ? { userId: opts.userId }
      : product.userId != null
        ? { userId: product.userId }
        : {}),
  };

  // Null eligibility is legacy unrestricted. Explicit selections require the
  // actual ordered stock type; unknown types must not receive restricted rates.
  const eligible = (row: { eligibleStockLevels: unknown }): boolean => {
    if (row.eligibleStockLevels == null) return true;
    return Array.isArray(row.eligibleStockLevels) &&
      typeof opts?.stockLevelName === 'string' &&
      row.eligibleStockLevels.includes(opts.stockLevelName);
  };

  // 1) Variant-specific offer
  if (variantOptionId != null) {
    const variantOffers = await db.offer.findMany({
      where: {
        ...baseWhere,
        productId: pid,
        variantOptionId,
      },
      orderBy: { updatedAt: 'desc' },
    });
    const variantOffer = variantOffers.find(eligible);
    if (variantOffer) return mapOffer(variantOffer);
  }

  // 2) Whole-product offer (all variants)
  const productOffers = await db.offer.findMany({
    where: {
      ...baseWhere,
      productId: pid,
      variantOptionId: null,
    },
    orderBy: { updatedAt: 'desc' },
  });
  const productOffer = productOffers.find(eligible);
  if (productOffer) return mapOffer(productOffer);

  // 3) Category offer
  const categorySlug = product.merchandisingCategorySlug?.trim();
  if (!categorySlug) return null;

  const categoryOffers = await db.offer.findMany({
    where: {
      ...baseWhere,
      productId: null,
      categoryId: categorySlug,
      variantOptionId: null,
    },
    orderBy: { updatedAt: 'desc' },
  });

  const categoryOffer = categoryOffers.find(eligible);
  return categoryOffer ? mapOffer(categoryOffer) : null;
}

type OfferRow = Parameters<typeof mapOffer>[0] & {
  updatedAt?: Date;
  eligibleStockLevels: unknown;
};

/**
 * Same resolution order as getOfferForClientAndProduct, using offers already
 * loaded for this buyer. Callers keep the original JSON; this only avoids
 * repeating the same lookups per order line.
 */
export function resolveOfferFromLoadedOffers(
  offers: OfferRow[],
  product: { productId: string; merchandisingCategorySlug?: string | null },
  opts?: {
    variantOptionId?: number | null;
    stockLevelName?: string | null;
  },
): ResolvedOffer | null {
  const pid = String(product.productId || '').trim();
  if (!pid) return null;

  const variantOptionId =
    opts?.variantOptionId != null && Number.isFinite(Number(opts.variantOptionId))
      ? Number(opts.variantOptionId)
      : null;

  const eligible = (row: { eligibleStockLevels: unknown }): boolean => {
    if (row.eligibleStockLevels == null) return true;
    return Array.isArray(row.eligibleStockLevels) &&
      typeof opts?.stockLevelName === 'string' &&
      row.eligibleStockLevels.includes(opts.stockLevelName);
  };

  const sorted = [...offers].sort((left, right) => {
    const leftAt = left.updatedAt ? left.updatedAt.getTime() : 0;
    const rightAt = right.updatedAt ? right.updatedAt.getTime() : 0;
    return rightAt - leftAt;
  });

  if (variantOptionId != null) {
    const variantOffer = sorted.find(
      (row) =>
        row.productId === pid &&
        row.variantOptionId === variantOptionId &&
        eligible(row),
    );
    if (variantOffer) return mapOffer(variantOffer);
  }

  const productOffer = sorted.find(
    (row) => row.productId === pid && (row.variantOptionId ?? null) == null && eligible(row),
  );
  if (productOffer) return mapOffer(productOffer);

  const categorySlug = product.merchandisingCategorySlug?.trim();
  if (!categorySlug) return null;

  const categoryOffer = sorted.find(
    (row) =>
      (row.productId == null || row.productId === '') &&
      row.categoryId === categorySlug &&
      (row.variantOptionId ?? null) == null &&
      eligible(row),
  );
  return categoryOffer ? mapOffer(categoryOffer) : null;
}

export async function loadActiveOffersForBuyer(
  buyerId: string,
  opts?: {
    userId?: number;
    at?: Date;
    db?: DbClient;
  },
): Promise<OfferRow[]> {
  const id = String(buyerId || '').trim();
  if (!id) return [];

  const db = opts?.db ?? defaultPrisma;
  const at = opts?.at ?? new Date();
  const atStart = getStartOfDay(at);
  const atEnd = getEndOfDay(at);

  return db.offer.findMany({
    where: {
      buyerId: id,
      status: 'active',
      startDate: { lte: atEnd },
      OR: [{ endDate: null }, { endDate: { gte: atStart } }],
      ...(opts?.userId != null ? { userId: opts.userId } : {}),
    },
    orderBy: { updatedAt: 'desc' },
  });
}

function resolveFreeQuantity(
  offer: Pick<ResolvedOffer, 'discountType' | 'discountValue' | 'buyQuantity' | 'freeQuantity'>,
): number | null {
  if (offer.freeQuantity != null && offer.freeQuantity > 0) {
    return offer.freeQuantity;
  }
  // Legacy BXGY: free Y stored in discountValue
  if (offer.discountType === 'buy_x_get_y') {
    const fromValue = Math.round(offer.discountValue);
    return fromValue > 0 ? fromValue : null;
  }
  return null;
}

/**
 * Apply a resolved offer to a base unit price.
 * - Price discount (percentage / fixed_amount): adjusts unit price.
 * - BXGY (buy_x_get_y or combo buyQuantity+freeQuantity): attaches promotionDetails.
 * - Combination: both apply.
 */
export function applyOfferToPrice(
  basePrice: number,
  offer: Pick<
    ResolvedOffer,
    'discountType' | 'discountValue' | 'buyQuantity' | 'freeQuantity'
  > & { promotionApplyMode?: string | null },
): AppliedOfferPrice {
  const base = Number.isFinite(basePrice) ? Math.max(0, basePrice) : 0;
  const value = Number.isFinite(offer.discountValue) ? offer.discountValue : 0;

  let unitPrice = base;
  let discountAmount = 0;
  let discountPercentage: number | null = null;

  if (offer.discountType === 'percentage') {
    const pct = Math.min(100, Math.max(0, value));
    discountAmount = (base * pct) / 100;
    unitPrice = Math.max(0, base - discountAmount);
    discountPercentage = pct;
  } else if (offer.discountType === 'fixed_amount') {
    discountAmount = Math.min(base, Math.max(0, value));
    unitPrice = Math.max(0, base - discountAmount);
    // Do not derive a % — UI must show the fixed amount (e.g. Rp4.000 OFF).
    discountPercentage = null;
  }

  const freeQty = resolveFreeQuantity(offer);
  const buyQty =
    offer.buyQuantity && offer.buyQuantity > 0
      ? offer.buyQuantity
      : offer.discountType === 'buy_x_get_y'
        ? 1
        : null;
  const hasBxgy =
    offer.discountType === 'buy_x_get_y' ||
    (buyQty != null && freeQty != null && freeQty > 0);

  const promotionDetails =
    hasBxgy && buyQty != null && freeQty != null
      ? {
          type: 'buy_x_get_y' as const,
          buyQuantity: buyQty,
          discountValue: freeQty,
          freeQuantity: freeQty,
          applyMode: normalizePromotionApplyMode(offer.promotionApplyMode),
        }
      : null;

  // Pure BXGY: unit price unchanged
  if (offer.discountType === 'buy_x_get_y') {
    return {
      unitPrice: base,
      discountAmount: 0,
      discountPercentage: null,
      promotionDetails,
    };
  }

  return {
    unitPrice,
    discountAmount,
    discountPercentage,
    promotionDetails,
  };
}
