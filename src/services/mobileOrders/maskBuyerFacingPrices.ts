type BuyerPriceLine = {
  offerApplied?: boolean | null;
  subtotal?: unknown;
  pricePerPackage?: unknown;
  piecesPerPackage?: number | null;
  packageQuantity?: number | null;
  offerBadgeSnapshot?: string | null;
  offerNameSnapshot?: string | null;
  offerIdSnapshot?: string | null;
  originalPriceSnapshot?: unknown;
  discountPercentage?: unknown;
  discountAmount?: unknown;
  promotionDetailsSnapshot?: string | null;
};

type BuyerPriceOrder = {
  orderId: string;
  buyerId?: string | null;
  userId?: number | null;
  pricingSentAt?: Date | string | null;
  subtotal?: unknown;
  discounts?: unknown;
  shippingFee?: unknown;
  totalAmount?: unknown;
  user?: {
    company?: { autoApplyBasePriceForFirstBuyers?: boolean | null } | null;
  } | null;
  orderItems: BuyerPriceLine[];
};

/**
 * Buyers always see the stored OrderItem amounts (offers, rates, return-driven
 * totals). Catalog/offer changes are persisted onto Pending POs when offers
 * change or the distributor opens order details — no Send pricing gate.
 */
export async function applyBuyerPriceVisibility<T extends BuyerPriceOrder>(
  orders: T[],
): Promise<T[]> {
  return orders;
}
