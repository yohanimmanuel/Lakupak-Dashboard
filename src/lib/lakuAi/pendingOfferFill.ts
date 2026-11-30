import type { OfferWizardFormData } from '@/components/offersincentivesdisc/OfferDiscountTypeTab';
import type { OfferFormFill } from '@/lib/lakuAi/offerFormFill';
import { sanitizeOfferFill } from '@/lib/lakuAi/offerFormFill';

const STORAGE_KEY = 'laku-ai-offer-fill';

export const PENDING_OFFER_FILL_EVENT = 'laku-ai-offer-fill';

function parseFill(value: unknown): OfferFormFill | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return sanitizeOfferFill(value as OfferFormFill);
}

export function writePendingOfferFill(fill: OfferFormFill): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(sanitizeOfferFill(fill)));
  } catch {
    // Navigation still opens the form; a blocked store only skips the fill.
  }
  window.dispatchEvent(new Event(PENDING_OFFER_FILL_EVENT));
}

export function readPendingOfferFill(): OfferFormFill | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return parseFill(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function takePendingOfferFill(): OfferFormFill | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    window.sessionStorage.removeItem(STORAGE_KEY);
    if (!raw) return null;
    return parseFill(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function mapOfferFillToWizard(fill: OfferFormFill, base: OfferWizardFormData): OfferWizardFormData {
  const clean = sanitizeOfferFill(fill);
  const today = new Date().toISOString().slice(0, 10);
  const priceNumber = Number.parseFloat(clean.discountValue);
  const hasFillPrice = Number.isFinite(priceNumber) && priceNumber > 0;
  const hasFillBxgy =
    Number.parseInt(clean.buyQuantity, 10) > 0 && Number.parseInt(clean.freeQuantity, 10) > 0;
  const priceDiscountMode =
    hasFillPrice && clean.priceDiscountMode === 'percentage' && priceNumber > 100
      ? 'fixed_amount'
      : clean.priceDiscountMode;
  const startOk = /^\d{4}-\d{2}-\d{2}$/.test(clean.startDate) ? clean.startDate : '';
  const endOk = /^\d{4}-\d{2}-\d{2}$/.test(clean.endDate) ? clean.endDate : '';
  return {
    ...base,
    buyerId: clean.buyerId || base.buyerId,
    productSelections: clean.productSelections.length
      ? clean.productSelections.map((row) => ({
          productId: row.productId,
          variantScope: row.variantScope,
          variantOptionIds: row.variantOptionIds,
        }))
      : base.productSelections,
    enablePriceDiscount: hasFillPrice ? true : hasFillBxgy ? clean.enablePriceDiscount : base.enablePriceDiscount,
    enableBuyXGetY: hasFillBxgy ? true : hasFillPrice ? clean.enableBuyXGetY : base.enableBuyXGetY,
    priceDiscountMode: hasFillPrice ? priceDiscountMode : base.priceDiscountMode,
    discountValue: hasFillPrice ? clean.discountValue : base.discountValue,
    buyQuantity: hasFillBxgy ? clean.buyQuantity : base.buyQuantity,
    freeQuantity: hasFillBxgy ? clean.freeQuantity : base.freeQuantity,
    promotionApplyMode: hasFillBxgy ? clean.promotionApplyMode : base.promotionApplyMode,
    startDate: startOk || base.startDate || today,
    endDate: endOk || (startOk ? '' : base.endDate),
    unlimitedEnd: endOk ? false : startOk ? clean.unlimitedEnd : base.unlimitedEnd,
    status: clean.status || base.status,
    notes: clean.notes || base.notes,
    name: clean.offerName || base.name,
  };
}
