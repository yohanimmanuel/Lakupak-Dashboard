import { describe, expect, it } from 'vitest';
import type { Order } from '@/types/order';
import { buildLoadingRows } from '@/utils/orderedItemsLoadingExport';

const order = (id: string, status: string, items: Array<{ variantOptionId: number; variantNameSnapshot: string; productSkuSnapshot: string; packageQuantity: number; packageType: string }>): Order => ({
  orderId: id,
  orderDate: '2026-12-11T10:00:00.000Z',
  orderStatus: status,
  orderItems: items.map(item => ({ productId: 'PRINGLES', productName: 'Pringles Tabung', productNameSnapshot: 'Pringles Tabung', ...item })),
} as unknown as Order);

describe('ordered items loading aggregation', () => {
  it('keeps distinct flavours separate despite identical placeholder SKU and unit', () => {
    const rows = buildLoadingRows([
      order('pending-1', 'Pending', [
        { variantOptionId: 101, variantNameSnapshot: 'Flavor: Sour Cream & Onion', productSkuSnapshot: 'SKU', packageQuantity: 25, packageType: 'Pack' },
        { variantOptionId: 102, variantNameSnapshot: 'Flavor: Cheese', productSkuSnapshot: 'SKU', packageQuantity: 3, packageType: 'Cartons' },
      ]),
      order('pending-2', 'Pending', [
        { variantOptionId: 101, variantNameSnapshot: 'Flavor: Sour Cream & Onion', productSkuSnapshot: 'SKU', packageQuantity: 5, packageType: 'Pack' },
      ]),
      order('delivered', 'Delivered', [
        { variantOptionId: 103, variantNameSnapshot: 'Flavor: Original', productSkuSnapshot: 'SKU', packageQuantity: 9, packageType: 'Cartons' },
      ]),
    ], '2026-12-10', '2026-12-14');
    expect(rows.orderCount).toBe(2);
    expect(rows.rows).toHaveLength(2);
    expect(rows.rows.map(row => [row.variant, row.unit, row.quantity])).toEqual([
      ['Flavor: Cheese', 'Cartons', 3],
      ['Flavor: Sour Cream & Onion', 'Pack', 30],
    ]);
  });
  it('does not combine different variants sharing the same unit and SKU', () => {
    const result = buildLoadingRows([order('pending', 'Pending', [
      { variantOptionId: 201, variantNameSnapshot: 'Flavor: Original', productSkuSnapshot: 'SKU', packageQuantity: 4, packageType: 'Cartons' },
      { variantOptionId: 202, variantNameSnapshot: 'Flavor: Cheese', productSkuSnapshot: 'SKU', packageQuantity: 6, packageType: 'Cartons' },
    ])], '2026-12-11', '2026-12-11');
    expect(result.rows).toHaveLength(2);
    expect(result.rows.map(row => row.quantity)).toEqual([6, 4]);
  });
});
