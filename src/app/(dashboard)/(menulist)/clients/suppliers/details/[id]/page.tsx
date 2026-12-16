'use client';

import SupplierProfile from '@/components/clientmanagement/SupplierProfile';
import { SkeletonClientProfilePage } from '@/components/skeleton/SkeletonClientProfilePage';
import useSWR from 'swr';
import { useParams } from 'next/navigation';
import React from 'react';
import { useUserStore } from '@/store/userStore';
import { fetchGraphQL } from '@/lib/graphqlClient';
import type { Supplier } from '@/types/client';
import type { SupplierCatalogProduct } from '@/types/supplierCatalogProduct';
import { useClientsTranslations } from '@/hooks/useClientsTranslations';

const SUPPLIER_QUERY = `
  query GetSupplier($userId: Int!, $id: String!) {
    supplier(userId: $userId, id: $id) {
      id
      supplierId
      name
      contact
      email
      phone
      businessType
      address
      status
      logistics
      notes
      supplies
      avgMonthlyPurchaseValue
      totalPurchases
      totalSupplies
      onTimeDeliveryRate
      userId
      createdAt
      updatedAt
    }
  }
`;

type SupplierResponse = { supplier: Supplier | { error: string }; products: SupplierCatalogProduct[] };

const PRODUCT_QUERY = `
  query SupplierDetailProducts($userId: Int!, $page: Int!, $limit: Int!) {
    products(userId: $userId, page: $page, limit: $limit) {
      nodes { productId name supplier brand images }
      pagination { totalPages }
    }
  }
`;

const fetcher = async (key: string): Promise<SupplierResponse | null> => {
  const [userId, id] = key.split('|');
  if (!userId || !id) return null;
  const numericUserId = Number(userId);
  const productsPromise = (async () => {
    const all: SupplierCatalogProduct[] = [];
    let page = 1;
    let totalPages = 1;
    do {
      const response = await fetchGraphQL<{
        products: { nodes: SupplierCatalogProduct[]; pagination: { totalPages?: number } };
      }>(PRODUCT_QUERY, { userId: numericUserId, page, limit: 100 });
      all.push(...(response.products?.nodes ?? []));
      totalPages = Math.max(1, response.products?.pagination?.totalPages ?? 1);
      page += 1;
    } while (page <= totalPages);
    return all;
  })();
  const [supplierResult, products] = await Promise.all([
    fetchGraphQL<{ supplier: Supplier | null }>(SUPPLIER_QUERY, {
      userId: numericUserId,
      id,
    }),
    productsPromise,
  ]);
  if (!supplierResult.supplier) {
    return { supplier: { error: 'Supplier not found' }, products: [] };
  }
  return { supplier: supplierResult.supplier, products };
};

export default function SupplierDetailsPage() {
  const { tSuppliers, tCommon } = useClientsTranslations();
  const tPage = (key: string, values?: Record<string, string | number>) =>
    tSuppliers(`detailsPage.${key}` as Parameters<typeof tSuppliers>[0], values);
  const params = useParams();
  const isHydrated = useUserStore(state => state.isHydrated);
  const user = useUserStore(state => state.user);
  const id = typeof params?.id === 'string' ? params.id : undefined;

  const { data: supplierData, error, isLoading, mutate } = useSWR(
    user?.id && id ? `${user.id}|${id}` : null,
    fetcher,
    {
      revalidateOnFocus: true,
      revalidateOnReconnect: true,
      errorRetryCount: 3,
      errorRetryInterval: 1000,
      // A supplier may have just been saved and its AUTO rows reconciled from
      // Product stock. Do not reuse a very recent pre-save response for this route.
      dedupingInterval: 0,
      revalidateOnMount: true,
    },
  );

  const supplier = supplierData?.supplier;

  const showSkeleton =
    !isHydrated ||
    isLoading ||
    (Boolean(user?.id && id) && !supplier && !error);

  if (showSkeleton) {
    return <SkeletonClientProfilePage supplierProducts />;
  }

  if (!id) {
    return (
      <div className="flex min-h-full w-full min-w-0 flex-col items-center justify-center bg-gradient-to-b from-gray-50 to-white p-4">
        <div className="text-center">
          <div className="text-gray-500 text-lg font-semibold mb-2">{tPage('notFound')}</div>
          <div className="text-gray-600">{tPage('notFoundDescription')}</div>
        </div>
      </div>
    );
  }

  if (!user?.id) {
    return (
      <div className="flex min-h-full w-full min-w-0 flex-col items-center justify-center bg-gradient-to-b from-gray-50 to-white p-4">
        <div className="text-center">
          <div className="text-red-500 text-lg font-semibold mb-2">{tPage('authRequired')}</div>
          <div className="text-gray-600">{tPage('loginRequired')}</div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex min-h-full w-full min-w-0 flex-col items-center justify-center bg-gradient-to-b from-gray-50 to-white p-4">
        <div className="text-center">
          <div className="text-red-500 text-lg font-semibold mb-2">{tPage('errorTitle')}</div>
          <div className="text-gray-600 mb-4">{error.message || tPage('unexpectedError')}</div>
          <button
            onClick={() => mutate()}
            className="px-4 py-2 bg-[#0a61d7] text-white rounded-lg hover:bg-[#084ba6] transition"
          >
            {tCommon('retry')}
          </button>
        </div>
      </div>
    );
  }

  if (!supplier) {
    return (
      <div className="flex min-h-full w-full min-w-0 flex-col items-center justify-center bg-gradient-to-b from-gray-50 to-white p-4">
        <div className="text-center">
          <div className="text-gray-500 text-lg font-semibold mb-2">{tPage('notFound')}</div>
          <div className="text-gray-600">{tPage('notFoundDescription')}</div>
        </div>
      </div>
    );
  }

  if ('error' in supplier) {
    return (
      <div className="flex min-h-full w-full min-w-0 flex-col items-center justify-center bg-gradient-to-b from-gray-50 to-white p-4">
        <div className="text-center">
          <div className="text-red-500 text-lg font-semibold mb-2">{tPage('error')}</div>
          <div className="text-gray-600">{supplier.error}</div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-full w-full min-w-0 flex-col items-stretch justify-start bg-gradient-to-b from-gray-50 to-white p-4">
      <SupplierProfile supplier={supplier} products={supplierData?.products ?? []} onUpdate={mutate} />
    </div>
  );
}
