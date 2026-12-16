'use client';

import useSWR from 'swr';
import { fetchGraphQL } from '@/lib/graphqlClient';

export type SupplierCatalogProduct = {
  productId: string;
  name: string;
  supplier?: string | null;
  brand?: string | null;
  images?: string[] | null;
};

const PRODUCTS_QUERY = `
  query SupplierRelatedProducts($userId: Int!, $page: Int!, $limit: Int!) {
    products(userId: $userId, page: $page, limit: $limit) {
      nodes { productId name supplier brand images }
      pagination { totalPages }
    }
  }
`;

async function loadSupplierProductCatalog(userId: number): Promise<SupplierCatalogProduct[]> {
  const all: SupplierCatalogProduct[] = [];
  let page = 1;
  let totalPages = 1;
  do {
    const response = await fetchGraphQL<{
      products: {
        nodes: SupplierCatalogProduct[];
        pagination: { totalPages?: number };
      };
    }>(PRODUCTS_QUERY, { userId, page, limit: 100 });
    all.push(...(response.products?.nodes ?? []));
    totalPages = Math.max(1, response.products?.pagination?.totalPages ?? 1);
    page += 1;
  } while (page <= totalPages);
  return all;
}

export function useSupplierProducts(
  userId: number | undefined,
  supplierName: string,
) {
  const { data, isLoading, error } = useSWR(
    userId ? ['supplier-product-catalog', userId] as const : null,
    ([, id]) => loadSupplierProductCatalog(id),
    { revalidateOnFocus: false, dedupingInterval: 60_000, keepPreviousData: true },
  );
  const key = supplierName.trim().toLocaleLowerCase();
  return {
    products: (data ?? []).filter(
      (product) => Boolean(key) &&
        String(product.supplier ?? '').trim().toLocaleLowerCase() === key,
    ),
    isLoading,
    error,
  };
}
