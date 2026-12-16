'use client';

import { useEffect, useMemo, useState } from 'react';
import Image from 'next/image';
import { Package } from 'lucide-react';
import { useLocale } from 'next-intl';
import { useUserStore } from '@/store/userStore';
import { fetchGraphQL } from '@/lib/graphqlClient';

export type SupplierCatalogProduct = {
  productId: string;
  name: string;
  supplier?: string | null;
  brand?: string | null;
  images?: string[] | null;
};

type Props = {
  supplierName: string;
  products?: SupplierCatalogProduct[];
  loading?: boolean;
};

export default function SupplierProductsCards({ supplierName, products, loading = false }: Props) {
  const locale = useLocale();
  const userId = useUserStore((state) => state.user?.id);
  const [fetchedProducts, setFetchedProducts] = useState<SupplierCatalogProduct[]>([]);
  const [fetching, setFetching] = useState(false);
  const [failed, setFailed] = useState(false);

  // SupplierModal already loads the catalog. SupplierProfile fetches it here.
  useEffect(() => {
    if (products !== undefined || !userId) return;
    let cancelled = false;
    setFetching(true);
    setFailed(false);
    (async () => {
      try {
        const collected: SupplierCatalogProduct[] = [];
        let page = 1;
        let totalPages = 1;
        do {
          const response = await fetchGraphQL<{
            products: { nodes: SupplierCatalogProduct[]; pagination: { totalPages: number } };
          }>(`query SupplierRelatedProducts($userId: Int!, $page: Int!, $limit: Int!) {
            products(userId: $userId, page: $page, limit: $limit) {
              nodes { productId name supplier brand images }
              pagination { totalPages }
            }
          }`, { userId, page, limit: 100 });
          collected.push(...(response.products?.nodes ?? []));
          totalPages = Math.max(1, response.products?.pagination?.totalPages ?? 1);
          page += 1;
        } while (page <= totalPages && !cancelled);
        if (!cancelled) setFetchedProducts(collected);
      } catch {
        if (!cancelled) setFailed(true);
      } finally {
        if (!cancelled) setFetching(false);
      }
    })();
    return () => { cancelled = true; };
  }, [products, userId]);

  const related = useMemo(() => {
    const supplierKey = supplierName.trim().toLocaleLowerCase();
    if (!supplierKey) return [];
    const unique = new Map<string, SupplierCatalogProduct>();
    for (const product of products ?? fetchedProducts) {
      if (String(product.supplier ?? '').trim().toLocaleLowerCase() === supplierKey && product.productId) {
        unique.set(product.productId, product);
      }
    }
    return [...unique.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [products, fetchedProducts, supplierName]);

  const isId = locale === 'id';
  return (
    <section className="rounded-lg border border-[#e6e6e6] bg-white p-4">
      <h3 className="mb-3 text-sm font-semibold text-black">
        {isId ? 'Produk Supplier' : 'Supplier Products'}
      </h3>
      {loading || fetching || (products === undefined && !userId) ? (
        <p className="text-xs text-gray-500">{isId ? 'Memuat produk...' : 'Loading products...'}</p>
      ) : failed ? (
        <p className="text-xs text-gray-500">{isId ? 'Produk tidak dapat dimuat.' : 'Unable to load products.'}</p>
      ) : related.length === 0 ? (
        <div className="flex min-h-24 flex-col items-center justify-center gap-2 text-gray-500">
          <Package className="h-6 w-6 text-gray-300" />
          <p className="text-xs">{isId ? 'Belum ada produk untuk supplier ini.' : 'No products associated with this supplier yet.'}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {related.map((product) => (
            <div key={product.productId} className="flex min-w-0 items-center gap-3 rounded-lg border border-[#e6e6e6] p-3">
              {product.images?.[0] ? (
                <Image src={product.images[0]} alt={product.name} width={56} height={56} className="h-14 w-14 shrink-0 rounded-lg object-cover" />
              ) : (
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-[#f7faff]">
                  <Package className="h-5 w-5 text-[#0a61d7]" />
                </div>
              )}
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-black" title={product.name}>{product.name}</p>
                <p className="truncate text-xs text-gray-500" title={product.brand ?? ''}>{product.brand || '—'}</p>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
