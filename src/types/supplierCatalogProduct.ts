export type SupplierCatalogProduct = {
  productId: string;
  name: string;
  supplier?: string | null;
  brand?: string | null;
  images?: string[] | null;
};
