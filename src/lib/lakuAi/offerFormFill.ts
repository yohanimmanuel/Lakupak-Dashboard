/** Client-safe offer fill helpers. Do not import server-only modules here. */

export type OfferProductSelectionFill = {
  productId: string;
  productName: string;
  variantScope: 'entire' | 'specific';
  variantOptionIds: number[];
};

export type OfferFormFill = {
  buyerId: string;
  buyerStoreName: string;
  productSelections: OfferProductSelectionFill[];
  unmatchedProductNames: string[];
  unmatchedVariantNames: string[];
  enablePriceDiscount: boolean;
  enableBuyXGetY: boolean;
  priceDiscountMode: 'percentage' | 'fixed_amount';
  discountValue: string;
  buyQuantity: string;
  freeQuantity: string;
  promotionApplyMode: 'from_zero' | 'after_moq';
  startDate: string;
  endDate: string;
  unlimitedEnd: boolean;
  status: 'draft' | 'active';
  notes: string;
  offerName: string;
  /** Existing rate id when this fill updates an offer the distributor already has. */
  existingOfferId: string;
  existingOfferStatus: '' | 'draft' | 'active' | 'expired';
};

const OFFERS_MARK = '<!--laku-offers:';
const OFFERS_STRIP = /\n*<!--laku-offers:[\s\S]*?-->\s*/g;

function clip(value: unknown, max: number): string {
  return String(value ?? '')
    .trim()
    .slice(0, max);
}

function asBool(value: unknown): boolean {
  return value === true || value === 'true' || value === 1 || value === '1';
}

export function sanitizeOfferFill(fill: OfferFormFill): OfferFormFill {
  const productSelections = (fill.productSelections ?? [])
    .map((row) => ({
      productId: clip(row.productId, 64),
      productName: clip(row.productName, 200),
      variantScope: row.variantScope === 'specific' ? 'specific' as const : 'entire' as const,
      variantOptionIds: (row.variantOptionIds ?? [])
        .map((id) => Number(id))
        .filter((id) => Number.isInteger(id) && id > 0)
        .slice(0, 30),
    }))
    .filter((row) => row.productId)
    .slice(0, 12);
  const enablePriceDiscount = fill.enablePriceDiscount === true;
  const enableBuyXGetY = fill.enableBuyXGetY === true;
  return {
    buyerId: clip(fill.buyerId, 64),
    buyerStoreName: clip(fill.buyerStoreName, 120),
    productSelections,
    unmatchedProductNames: (fill.unmatchedProductNames ?? []).map((name) => clip(name, 200)).filter(Boolean).slice(0, 8),
    unmatchedVariantNames: (fill.unmatchedVariantNames ?? []).map((name) => clip(name, 80)).filter(Boolean).slice(0, 12),
    enablePriceDiscount: enablePriceDiscount || !enableBuyXGetY,
    enableBuyXGetY,
    priceDiscountMode: fill.priceDiscountMode === 'fixed_amount' ? 'fixed_amount' : 'percentage',
    discountValue: clip(fill.discountValue, 16),
    buyQuantity: clip(fill.buyQuantity, 8),
    freeQuantity: clip(fill.freeQuantity, 8),
    promotionApplyMode: fill.promotionApplyMode === 'from_zero' ? 'from_zero' : 'after_moq',
    startDate: clip(fill.startDate, 10),
    endDate: clip(fill.endDate, 10),
    unlimitedEnd: fill.unlimitedEnd !== false,
    status: fill.status === 'active' ? 'active' : 'draft',
    notes: clip(fill.notes, 500),
    offerName: clip(fill.offerName, 80),
    existingOfferId: clip(fill.existingOfferId, 64),
    existingOfferStatus:
      fill.existingOfferStatus === 'active' || fill.existingOfferStatus === 'expired'
        ? fill.existingOfferStatus
        : fill.existingOfferStatus === 'draft'
          ? 'draft'
          : '',
  };
}

export function embedOfferFillsInReply(text: string, fills: OfferFormFill[]): string {
  const visible = text.replace(OFFERS_STRIP, '').trim();
  const clean = fills.map(sanitizeOfferFill).slice(0, 3);
  if (!clean.length) return visible;
  return `${visible}\n\n${OFFERS_MARK}${JSON.stringify(clean)}-->`;
}

export function extractOfferFillsFromReply(text: string): {
  text: string;
  offerFills: OfferFormFill[];
} {
  const match = text.match(/<!--laku-offers:([\s\S]*?)-->/);
  const visible = text.replace(OFFERS_STRIP, '').trim();
  if (!match) return { text: visible, offerFills: [] };
  try {
    const parsed = JSON.parse(match[1]) as unknown;
    if (!Array.isArray(parsed)) return { text: visible, offerFills: [] };
    return {
      text: visible,
      offerFills: parsed.map((row) => sanitizeOfferFill(row as OfferFormFill)).slice(0, 3),
    };
  } catch {
    return { text: visible, offerFills: [] };
  }
}
