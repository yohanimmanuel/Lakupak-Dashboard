import { describe, expect, it } from 'vitest';
import { countActiveProductSkus } from '@/utils/productSkuCount';

describe('countActiveProductSkus', () => {
  it('counts active variant rows across all product families', () => {
    expect(
      countActiveProductSkus([
        { variantOptions: [{ isActive: true }, { isActive: true }] },
        { variantOptions: [{ isActive: true }] },
      ]),
    ).toBe(3);
  });

  it('excludes explicitly inactive variants', () => {
    expect(
      countActiveProductSkus([
        { variantOptions: [{ isActive: true }, { isActive: false }, { isActive: true }] },
      ]),
    ).toBe(2);
  });

  it('treats a variant without an active flag as active and handles missing lists', () => {
    expect(
      countActiveProductSkus([
        { variantOptions: [{}, { isActive: null }] },
        {},
        { variantOptions: null },
      ]),
    ).toBe(2);
  });

  it('returns zero for an empty catalog', () => {
    expect(countActiveProductSkus([])).toBe(0);
  });
});
