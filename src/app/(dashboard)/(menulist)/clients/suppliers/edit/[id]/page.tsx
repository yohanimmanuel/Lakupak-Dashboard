'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import SupplierModal from '@/components/clientmanagement/SupplierModal';
import { SkeletonClientProfilePage } from '@/components/skeleton/SkeletonClientProfilePage';
import { useShowApplyingOverlay } from '@/components/layout/ApplyingOverlay';
import { useUserStore } from '@/store/userStore';
import { fetchGraphQL } from '@/lib/graphqlClient';
import type { Supplier } from '@/types/client';
import { useClientsTranslations } from '@/hooks/useClientsTranslations';
import type { SupplierFormFill } from '@/lib/lakuAi/supplierFormFill';
import {
  mapSupplierFillToSupplier,
  PENDING_SUPPLIER_FILL_EVENT,
  readPendingSupplierFill,
  takePendingSupplierFill,
  writePendingSupplierFill,
} from '@/lib/lakuAi/pendingSupplierFill';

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

export default function EditSupplierPage() {
  const params = useParams();
  const router = useRouter();
  const { tSuppliers, tCommon, tBuyersModal } = useClientsTranslations();
  const tPage = (key: string, values?: Record<string, string | number>) =>
    tSuppliers(`detailsPage.${key}` as Parameters<typeof tSuppliers>[0], values);
  const isHydrated = useUserStore((state) => state.isHydrated);
  const user = useUserStore((state) => state.user);
  const id = typeof params?.id === 'string' ? params.id : undefined;
  const [supplier, setSupplier] = useState<Supplier | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [aiApplying, setAiApplying] = useState(false);
  const applySeqRef = useRef(0);
  const supplierRef = useRef(supplier);
  supplierRef.current = supplier;
  useShowApplyingOverlay(aiApplying, tBuyersModal('applyingFill'));

  const mergeFill = useCallback((base: Supplier, fill: SupplierFormFill): Supplier => {
    const mapped = mapSupplierFillToSupplier(fill);
    return {
      ...base,
      ...mapped,
      id: base.id,
      supplierId: base.supplierId,
      name: mapped.name || base.name,
      contact: mapped.contact || base.contact,
      email: mapped.email || base.email,
      phone: mapped.phone || base.phone,
      businessType: mapped.businessType || base.businessType,
      address: mapped.address || base.address,
      status: mapped.status || base.status,
      logistics: mapped.logistics || base.logistics,
      notes: mapped.notes || base.notes,
    };
  }, []);

  const applyFill = useCallback(
    async (fill: SupplierFormFill) => {
      const current = supplierRef.current;
      const matches =
        Boolean(fill.supplierId) &&
        Boolean(current) &&
        (fill.supplierId === current?.supplierId || fill.supplierId === id);
      if (!matches) {
        writePendingSupplierFill(fill);
        if (fill.supplierId) {
          router.push(`/clients/suppliers/edit/${encodeURIComponent(fill.supplierId)}`);
        } else {
          router.push('/clients/suppliers/add');
        }
        return;
      }
      const seq = ++applySeqRef.current;
      setAiApplying(true);
      await new Promise((resolve) => window.setTimeout(resolve, 700));
      if (seq !== applySeqRef.current) return;
      setSupplier((row) => (row ? mergeFill(row, fill) : row));
      setAiApplying(false);
    },
    [id, mergeFill, router],
  );

  useEffect(() => {
    if (!user?.id || !id) return;
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await fetchGraphQL<{ supplier: Supplier | null }>(SUPPLIER_QUERY, {
          userId: user.id,
          id,
        });
        if (cancelled) return;
        if (!data.supplier) {
          setError('Supplier not found');
          setSupplier(null);
          return;
        }
        let next = data.supplier;
        const pending = readPendingSupplierFill();
        if (pending?.supplierId && (pending.supplierId === next.supplierId || pending.supplierId === id)) {
          const taken = takePendingSupplierFill();
          if (taken) next = mergeFill(next, taken);
        }
        setSupplier(next);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load supplier');
          setSupplier(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [user?.id, id, mergeFill]);

  useEffect(() => {
    const applyPending = () => {
      const pending = readPendingSupplierFill();
      if (!pending?.supplierId) return;
      const current = supplierRef.current;
      if (!current) return;
      if (pending.supplierId !== current.supplierId && pending.supplierId !== id) return;
      const taken = takePendingSupplierFill();
      if (taken) void applyFill(taken);
    };
    window.addEventListener(PENDING_SUPPLIER_FILL_EVENT, applyPending);
    return () => window.removeEventListener(PENDING_SUPPLIER_FILL_EVENT, applyPending);
  }, [applyFill, id]);

  if (!isHydrated || loading) {
    return <SkeletonClientProfilePage />;
  }

  if (!id) {
    return (
      <div className="flex min-h-full w-full min-w-0 flex-col items-center justify-center bg-gradient-to-b from-gray-50 to-white p-4">
        <p className="text-lg font-semibold text-gray-500">{tPage('notFound')}</p>
      </div>
    );
  }

  if (!user?.id) {
    return (
      <div className="flex min-h-full w-full min-w-0 flex-col items-center justify-center bg-gradient-to-b from-gray-50 to-white p-4">
        <p className="text-lg font-semibold text-red-500">{tPage('authRequired')}</p>
        <p className="text-gray-600">{tPage('loginRequired')}</p>
      </div>
    );
  }

  if (error || !supplier) {
    return (
      <div className="flex min-h-full w-full min-w-0 flex-col items-center justify-center bg-gradient-to-b from-gray-50 to-white p-4">
        <p className="mb-2 text-lg font-semibold text-red-500">{tPage('errorTitle')}</p>
        <p className="mb-4 text-gray-600">{error || tPage('unexpectedError')}</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="rounded-lg bg-[#0a61d7] px-4 py-2 text-white transition hover:bg-[#084ba6]"
        >
          {tCommon('retry')}
        </button>
      </div>
    );
  }

  return (
    <div className="flex min-h-full w-full min-w-0 flex-col bg-gradient-to-b from-gray-50 to-white p-4">
      <SupplierModal key={`edit-${supplier.supplierId}-${supplier.updatedAt || ''}`} mode="edit" initialData={supplier} />
    </div>
  );
}
