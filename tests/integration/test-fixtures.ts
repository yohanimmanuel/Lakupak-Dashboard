import { randomUUID } from 'node:crypto';
import { prisma } from '@/lib/db';
import { createProduct } from '@/app/api/graphql/modules/products';

export async function createDistributor(email?: string) {
  return prisma.user.create({
    data: { email: email ?? `dist_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.com`, password: 'x' },
    select: { id: true },
  });
}

export async function createMarketplaceBuyer() {
  // Time-only phone suffixes can collide when parallel integration tests create
  // marketplace users in the same millisecond. Use a UUID-backed unique value.
  const suffix = randomUUID().replace(/-/g, '').slice(0, 16);
  return prisma.marketplaceUser.create({
    data: { username: `buyer_${suffix}`, phone: `+6200000${suffix}` },
    select: { id: true },
  });
}

const COLOR_OPTIONS = ['Black', 'White', 'Blue', 'Yellow'] as const;

export function colorVariantDefinitions(colors: readonly string[] = COLOR_OPTIONS) {
  return [{ variantType: 'Color', options: [...colors], position: 0 }];
}

export function colorVariantOptionsPayload(colors: readonly string[] = COLOR_OPTIONS) {
  return colors.map((color, i) => ({
    variantName: `Color: ${color}`,
    attributes: { Color: color },
    sku: `SKU-${color.toUpperCase()}`,
    purchasePrice: '1000',
    sellingPrice: '2000',
    originalSellingPrice: '2000',
    moq: 1,
    stockQuantity: 10,
    lowStockThreshold: 0,
    stockStatus: 'In Stock',
    isDefault: i === 0,
    isActive: true,
  }));
}

export async function createPublishedColorProduct(opts: {
  userId: number;
  productId: string;
  name: string;
  colors?: readonly string[];
}) {
  const colors = opts.colors ?? COLOR_OPTIONS;
  return createProduct({
    userId: opts.userId,
    productId: opts.productId,
    name: opts.name,
    description: 'Integration test product',
    productType: 'Apparel',
    brand: 'TestBrand',
    supplier: 'TestSupplier',
    status: 'Published',
    itemCategory: 'Default',
    images: ['https://example.com/product.jpg'],
    variantDefinitions: colorVariantDefinitions(colors),
    variantOptions: colorVariantOptionsPayload(colors),
  });
}

export function colorOptionsFromMarketplaceNode(node: {
  variants?: unknown;
  variantOptions?: Array<{ attributes?: unknown; isActive?: boolean }>;
}) {
  const defs = (node.variants ?? []) as Array<{ variantType?: string; options?: unknown }>;
  const colorDef = defs.find((d) => d.variantType === 'Color');
  const defOptions = Array.isArray(colorDef?.options) ? (colorDef!.options as string[]) : [];
  const activeAttrs = (node.variantOptions ?? [])
    .filter((vo) => vo.isActive !== false)
    .map((vo) => {
      const attrs = vo.attributes as Record<string, string> | null;
      return attrs?.Color ?? null;
    })
    .filter((v): v is string => !!v);
  return { defOptions, activeAttrs };
}
