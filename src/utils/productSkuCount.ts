export type ProductVariantCountSource = {
  variantOptions?: Array<{ isActive?: boolean | null }> | null;
};

/**
 * Count catalog SKU rows from active product variants.
 * A product family is not itself a SKU; each active variant row is.
 */
export function countActiveProductSkus(products: readonly ProductVariantCountSource[]): number {
  return products.reduce(
    (total, product) =>
      total +
      (product.variantOptions?.filter((variant) => variant.isActive !== false).length ?? 0),
    0,
  );
}
