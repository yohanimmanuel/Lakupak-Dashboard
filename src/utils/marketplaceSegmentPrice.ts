import type { Prisma } from '@/lib/db';
import { prisma } from '@/lib/db';
import { buildMobileBuyerId } from '@/utils/buyerSync';
import { parsePrice, safeParsePrice } from '@/utils/currencyUtils';
import { segmentPriceKey } from '@/utils/priceAnchorUtils';
import { resolveStockLevelUnitPrice } from '@/utils/stockLevelPricing';

export type MarketplaceSegmentPriceRow = {
  segmentKey: string;
  sellingPrice: unknown;
};

export const marketplaceVariantOptionsSegmentInclude = {
  where: { isActive: true },
  include: {
    segmentPriceRows: { select: { segmentKey: true, sellingPrice: true } },
  },
} satisfies Prisma.ProductInclude['variantOptions'];

export const orderFlowVariantOptionsInclude = {
  include: {
    segmentPriceRows: { select: { segmentKey: true, sellingPrice: true } },
  },
} satisfies NonNullable<Prisma.ProductInclude['variantOptions']>;

/** Default variant option unit price with optional segment override (per-Piece). */
export function resolveMarketplaceSellingPrice(
  defaultPrice: number,
  segmentRows: MarketplaceSegmentPriceRow[] | null | undefined,
  businessType: string | null | undefined,
): number {
  const key = segmentPriceKey(businessType);
  if (!key || !segmentRows?.length) {
    return defaultPrice;
  }
  const row = segmentRows.find((r) => segmentPriceKey(r.segmentKey) === key);
  if (!row) {
    return defaultPrice;
  }
  const segmentPrice = parsePrice(row.sellingPrice as Parameters<typeof parsePrice>[0]);
  if (!Number.isFinite(segmentPrice) || segmentPrice < 0) {
    return defaultPrice;
  }
  return segmentPrice;
}

/** Authoritative stock-level pricing for marketplace order snapshots. */
export function resolveMarketplaceStockLevelUnitPrice(
  product: { differentStockLevelPrices?: boolean; stockLevels?: unknown },
  option: { sellingPrice?: unknown; stockLevelPrices?: unknown; segmentStockLevelPrices?: unknown; segmentPriceRows?: MarketplaceSegmentPriceRow[] | null },
  businessType: string | null | undefined,
  levelName: string,
  piecesPerPackage: number,
): number {
  const base = resolveVariantOptionMarketplaceUnitPrice(option, businessType);
  const segmentKey = segmentPriceKey(businessType);
  const segmentApplies = Boolean(segmentKey && option.segmentPriceRows?.some(row => segmentPriceKey(row.segmentKey) === segmentKey));
  const levels = Array.isArray(product.stockLevels) ? product.stockLevels : [];
  const matching = levels.find((level: unknown) => level && typeof level === 'object' &&
    (level as { name?: string }).name === levelName &&
    (level as { piecesPerUnit?: number }).piecesPerUnit === piecesPerPackage &&
    (level as { sellOnMarketplace?: boolean }).sellOnMarketplace !== false);
  if (!matching || !product.differentStockLevelPrices) return base;
  const segmentOverrides = option.segmentStockLevelPrices && typeof option.segmentStockLevelPrices === 'object' && !Array.isArray(option.segmentStockLevelPrices)
    ? (option.segmentStockLevelPrices as Record<string, unknown>)[segmentKey] : undefined;
  const selected = segmentOverrides && typeof segmentOverrides === 'object' && !Array.isArray(segmentOverrides)
    ? (segmentOverrides as Record<string, unknown>)[levelName] : undefined;
  const raw = selected && typeof selected === 'object' && !Array.isArray(selected)
    ? (selected as Record<string, unknown>).sellingPrice : undefined;
  if (raw !== undefined && raw !== null && raw !== '' && Number.isFinite(Number(raw)) && Number(raw) > 0) {
    return Number(raw) / piecesPerPackage;
  }
  // Segment default beats generic package overrides, but only when a segment rate exists.
  if (segmentApplies) return base;
  return resolveStockLevelUnitPrice(base, option.stockLevelPrices, levelName, piecesPerPackage, true);
}

type VariantOptionWithSegments = {
  sellingPrice?: unknown;
  segmentPriceRows?: MarketplaceSegmentPriceRow[] | null;
};

export function resolveVariantOptionMarketplaceUnitPrice(
  variantOption: VariantOptionWithSegments,
  businessType: string | null | undefined,
): number {
  const base = parsePrice(
    variantOption.sellingPrice as Parameters<typeof parsePrice>[0],
  );
  return resolveMarketplaceSellingPrice(base, variantOption.segmentPriceRows, businessType);
}

export async function loadDistributorBusinessTypesMap(
  marketplaceUserId: number,
  distributorUserIds: number[],
  db: typeof prisma = prisma,
): Promise<Map<number, string>> {
  const unique = Array.from(new Set(distributorUserIds.filter((id) => Number.isInteger(id) && id > 0)));
  const map = new Map<number, string>();
  if (!Number.isInteger(marketplaceUserId) || marketplaceUserId < 1 || unique.length === 0) {
    return map;
  }
  const buyerIds = unique.map((d) => buildMobileBuyerId(marketplaceUserId, d));
  const buyers = await db.buyer.findMany({
    where: { buyerId: { in: buyerIds } },
    select: { buyerId: true, businessType: true },
  });
  const byBuyerId = new Map(buyers.map((b) => [b.buyerId, b.businessType]));
  for (const distributorId of unique) {
    const businessType = byBuyerId.get(buildMobileBuyerId(marketplaceUserId, distributorId));
    if (businessType?.trim()) {
      map.set(distributorId, businessType);
    }
  }
  return map;
}

export async function loadBuyerBusinessTypeByBuyerId(
  buyerId: string | null | undefined,
  db: typeof prisma = prisma,
): Promise<string | null> {
  if (!buyerId?.trim()) return null;
  const buyer = await db.buyer.findUnique({
    where: { buyerId: buyerId.trim() },
    select: { businessType: true },
  });
  const bt = buyer?.businessType?.trim();
  return bt || null;
}

type ProductSnapshot = Record<string, unknown>;

/** Re-apply segment prices on stored cart/activity product JSON from live catalog rows. */
export async function applySegmentPricesToMarketplaceProductSnapshot(
  productData: ProductSnapshot,
  productId: string,
  marketplaceUserId: number,
  distributorUserId: number,
  db: typeof prisma = prisma,
  /** When set, skip the retailer lookup and price for this channel. Null uses the default selling price. */
  segmentBusinessType?: string | null,
): Promise<ProductSnapshot> {
  const product = await db.product.findFirst({
    where: {
      productId,
      userId: distributorUserId,
      status: 'Published',
      marketplaceStatus: 'Published',
    },
    include: {
      variantOptions: orderFlowVariantOptionsInclude,
    },
  });
  if (!product?.variantOptions?.length) {
    return productData;
  }

  const businessType =
    segmentBusinessType !== undefined
      ? segmentBusinessType
      : (await loadDistributorBusinessTypesMap(marketplaceUserId, [distributorUserId], db)).get(distributorUserId) ?? null;

  const visibleLevels = Array.isArray(product.stockLevels) ? product.stockLevels : [];
  const levelPricesByVariantId = new Map<number, Record<string, { sellingPrice: number }>>();
  for (const vo of product.variantOptions) {
    const segmentKey = segmentPriceKey(businessType);
    const segmentApplies = Boolean(segmentKey && vo.segmentPriceRows.some(row => segmentPriceKey(row.segmentKey) === segmentKey));
    const prices: Record<string, { sellingPrice: number }> = {};
    if (product.differentStockLevelPrices && !segmentApplies && vo.stockLevelPrices && typeof vo.stockLevelPrices === 'object' && !Array.isArray(vo.stockLevelPrices)) {
      for (const [name, entry] of Object.entries(vo.stockLevelPrices as Record<string, unknown>)) {
        if (!visibleLevels.some(level => level && typeof level === 'object' && (level as { name?: string }).name === name && (level as { sellOnMarketplace?: boolean }).sellOnMarketplace !== false)) continue;
        const raw = entry && typeof entry === 'object' && !Array.isArray(entry) ? (entry as Record<string, unknown>).sellingPrice : null;
        const price = raw == null ? NaN : Number(raw);
        if (Number.isFinite(price) && price > 0) prices[name] = { sellingPrice: price };
      }
    }
    // Expose only the selected buyer's segment package prices; never expose other segments.
    if (product.differentStockLevelPrices && segmentKey && vo.segmentStockLevelPrices && typeof vo.segmentStockLevelPrices === 'object' && !Array.isArray(vo.segmentStockLevelPrices)) {
      const selected = (vo.segmentStockLevelPrices as Record<string, unknown>)[segmentKey];
      if (selected && typeof selected === 'object' && !Array.isArray(selected)) {
        for (const [name, entry] of Object.entries(selected as Record<string, unknown>)) {
          if (!visibleLevels.some(level => level && typeof level === 'object' && (level as { name?: string }).name === name && (level as { sellOnMarketplace?: boolean }).sellOnMarketplace !== false)) continue;
          const raw = entry && typeof entry === 'object' && !Array.isArray(entry) ? (entry as Record<string, unknown>).sellingPrice : null;
          const price = raw == null ? NaN : Number(raw);
          if (Number.isFinite(price) && price > 0) prices[name] = { sellingPrice: price };
        }
      }
    }
    levelPricesByVariantId.set(vo.id, prices);
  }

  const priceByVariantId = new Map<number, number>();
  for (const vo of product.variantOptions) {
    priceByVariantId.set(vo.id, resolveVariantOptionMarketplaceUnitPrice(vo, businessType));
  }

  const next: ProductSnapshot = { ...productData };

  const formatted = Array.isArray(productData.variantOptionsFormatted)
    ? (productData.variantOptionsFormatted as Array<Record<string, unknown>>)
    : null;
  if (formatted) {
    next.variantOptionsFormatted = formatted.map((row) => {
      const id = Number(row.id);
      if (!Number.isInteger(id) || !priceByVariantId.has(id)) return row;
      const { segmentStockLevelPrices: _privateSegmentPrices, ...safeRow } = row;
      void _privateSegmentPrices;
      return { ...safeRow, sellingPrice: priceByVariantId.get(id), stockLevelPrices: levelPricesByVariantId.get(id) ?? {} };
    });
  }

  if (Array.isArray(productData.variantOptions)) {
    next.variantOptions = (productData.variantOptions as Array<Record<string, unknown>>).map(row => {
      const id = Number(row.id);
      if (!priceByVariantId.has(id)) return row;
      const { segmentStockLevelPrices: _privateSegmentPrices, ...safeRow } = row;
      void _privateSegmentPrices;
      return { ...safeRow, sellingPrice: priceByVariantId.get(id), stockLevelPrices: levelPricesByVariantId.get(id) ?? {} };
    });
  }
  next.differentStockLevelPrices = product.differentStockLevelPrices;

  const defaultVo = product.variantOptions.find((v) => v.isDefault) ?? product.variantOptions[0];
  const headline = defaultVo ? priceByVariantId.get(defaultVo.id) : undefined;
  if (headline != null && Number.isFinite(headline)) {
    next.sellingPrice = headline;
    next.price = headline;
  }

  const prices = [...priceByVariantId.values()];
  if (prices.length > 0) {
    const min = Math.min(...prices);
    const max = Math.max(...prices);
    if (min === max) {
      next.sellingPrice = min;
      next.price = min;
    }
  }

  if (Array.isArray(productData.variantOptions)) {
    next.variantOptions = (productData.variantOptions as Array<Record<string, unknown>>).map((row) => {
      const id = Number(row.id);
      if (!Number.isInteger(id) || !priceByVariantId.has(id)) return row;
      const patched: Record<string, unknown> = { ...row, sellingPrice: priceByVariantId.get(id), stockLevelPrices: levelPricesByVariantId.get(id) ?? {} };
      delete patched.segmentPrices;
      delete patched.segmentPriceRows;
      delete patched.segmentStockLevelPrices;
      return patched;
    });
  }

  return next;
}

/** Format resolved per-piece price for public variant option payloads. */
export function formatResolvedVariantSellingPrice(value: number): number {
  return safeParsePrice(value);
}

type DbClient = Prisma.TransactionClient | typeof prisma;

/**
 * After CRM buyers are removed: drop VariantSegmentPrice rows for any segment
 * that no longer has a remaining buyer. Marketplace pricing then falls back to
 * the variant default selling price immediately.
 */
export async function clearOrphanVariantSegmentPrices(opts: {
  distributorUserId: number;
  removedBusinessTypes: Array<string | null | undefined>;
  db?: DbClient;
}): Promise<void> {
  const db = opts.db ?? prisma;
  const candidateKeys = [
    ...new Set(
      opts.removedBusinessTypes
        .map((type) => segmentPriceKey(type))
        .filter((key) => key.length > 0),
    ),
  ];
  if (candidateKeys.length === 0) return;

  const directoryRows = await db.marketSegmentDirectory.findMany({
    where: { userId: opts.distributorUserId },
    select: { mainChannel: true },
  });
  const remainingKeys = new Set(
    directoryRows.map((row) => segmentPriceKey(row.mainChannel)).filter((key) => key.length > 0),
  );
  const orphanKeys = candidateKeys.filter((key) => !remainingKeys.has(key));
  if (orphanKeys.length === 0) return;

  await db.variantSegmentPrice.deleteMany({
    where: {
      segmentKey: { in: orphanKeys },
      variantOption: {
        product: { userId: opts.distributorUserId },
      },
    },
  });
}