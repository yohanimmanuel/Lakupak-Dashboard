import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { updateProduct, fetchSingleProduct, reorderProductVariations } from '@/app/api/graphql/modules/products';
import { resetDb } from './helpers';
import { createPublishedProductWithColorVariants, createTestDistributor } from './helpers/productFixtures';

describe('variation list display order persistence', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it.each(['Draft', 'Published'])('persists a position-only reorder for %s products', async (status) => {
    const distributor = await createTestDistributor();
    const productId = `P-ORDER-${status}`;
    await createPublishedProductWithColorVariants(distributor.id, productId);
    if (status === 'Draft') {
      await prisma.product.update({ where: { productId }, data: { status: 'Draft' } });
    }
    const before = await prisma.variantOption.findMany({
      where: { product: { productId } },
      orderBy: [{ position: 'asc' }, { id: 'asc' }],
    });
    const reversed = before.map((row) => row.id).reverse();
    expect(await reorderProductVariations({
      userId: distributor.id, productId, variantOptionIds: reversed,
    })).toBe(true);
    const after = await fetchSingleProduct({ userId: distributor.id, id: productId });
    expect(after?.variantOptions.map((row) => row.id)).toEqual(reversed);
    const identities = await prisma.variantOption.findMany({ where: { product: { productId } } });
    expect(identities.map((row) => row.id).sort()).toEqual(before.map((row) => row.id).sort());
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

    const product = await fetchSingleProduct({ userId: distributor.id, id: productId });
    expect(product?.variantOptions.map((option) => option.id)).toEqual(reordered.map((option) => option.id));
  });
});
