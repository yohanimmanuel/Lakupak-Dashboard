import { describe, expect, it } from 'vitest';
import { resolveStockLevelUnitPrice } from '@/utils/stockLevelPricing';

describe('optional stock-level pricing', () => {
  const prices = { Pack: { sellingPrice: 44777 }, Cartons: { sellingPrice: 1600000 } };
  it('uses the existing per-piece price when the feature is disabled', () => {
    expect(resolveStockLevelUnitPrice(4000, prices, 'Pack', 10, false)).toBe(4000);
  });
  it('uses an explicit per-package price for the selected level', () => {
    expect(resolveStockLevelUnitPrice(4000, prices, 'Pack', 10, true)).toBe(4477.7);
    expect(resolveStockLevelUnitPrice(4000, prices, 'Cartons', 400, true)).toBe(4000);
  });
  it('falls back when a price is missing, zero or a level is not validated', () => {
    expect(resolveStockLevelUnitPrice(4000, {}, 'Pack', 10, true)).toBe(4000);
    expect(resolveStockLevelUnitPrice(4000, { Pack: { sellingPrice: 0 } }, 'Pack', 10, true)).toBe(4000);
    expect(resolveStockLevelUnitPrice(4000, prices, 'Pack', 0, true)).toBe(4000);
  });
});
