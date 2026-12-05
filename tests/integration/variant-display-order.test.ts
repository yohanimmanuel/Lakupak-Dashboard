import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { updateProduct, fetchProductsConnection } from '@/app/api/graphql/modules/products';
import { resetDb } from './helpers';
import { createPublishedProductWithColorVariants, createTestDistributor } from './helpers/productFixtures';

describe('variation list display order persistence', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('persists reordered rows across a fresh product fetch without replacing variant IDs', async () => {
    const distributor = await createTestDistributor();
    const productId = 'P-VARIANT-ORDER-1';
    await createPublishedProductWithColorVariants(distributor.id, productId);

    const before = await prisma.variantOption.findMany({
      where: { product: { productId } },
      orderBy: { id: 'asc' },
    });
    expect(before.length).toBeGreaterThan(1);

    const reordered = [...before].reverse();
    await updateProduct({
      userId: distributor.id,
      productId,
      variantOptions: reordered.map((option) => ({
        variantName: option.variantName,
        attributes: option.attributes as Record<string, string>,
        sku: option.sku,
        purchasePrice: String(option.purchasePrice),
        sellingPrice: String(option.sellingPrice),
        moq: option.moq,
        stockQuantity: option.stockQuantity,
        lowStockThreshold: option.lowStockThreshold,
        stockStatus: option.stockStatus,
        isDefault: option.isDefault,
        isActive: option.isActive,
      })),
    });

    const persisted = await prisma.variantOption.findMany({
      where: { product: { productId } },
      orderBy: [{ position: 'asc' }, { id: 'asc' }],
    });
    expect(persisted.map((option) => option.id)).toEqual(reordered.map((option) => option.id));
    expect(persisted.map((option) => option.position)).toEqual(reordered.map((_, index) => index));

    const listing = await fetchProductsConnection({ userId: distributor.id, page: 1, limit: 20 });
    const product = listing.nodes.find((row) => row.productId === productId);
    expect(product?.variantOptions.map((option) => option.id)).toEqual(reordered.map((option) => option.id));
  });
});
