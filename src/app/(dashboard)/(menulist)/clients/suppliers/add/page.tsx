'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import SupplierModal from '@/components/clientmanagement/SupplierModal';
import { useShowApplyingOverlay } from '@/components/layout/ApplyingOverlay';
import { useClientsTranslations } from '@/hooks/useClientsTranslations';
import type { Supplier } from '@/types/client';
import type { SupplierFormFill } from '@/lib/lakuAi/supplierFormFill';
import {
  mapSupplierFillToSupplier,
  PENDING_SUPPLIER_FILL_EVENT,
  readPendingSupplierFill,
  takePendingSupplierFill,
  writePendingSupplierFill,
} from '@/lib/lakuAi/pendingSupplierFill';

export default function AddSupplierPage() {
  const router = useRouter();
  const { tBuyersModal } = useClientsTranslations();
  const [prefill, setPrefill] = useState<Supplier | undefined>();
  const [prefillNonce, setPrefillNonce] = useState(0);
  const [aiApplying, setAiApplying] = useState(false);
  const applySeqRef = useRef(0);
  useShowApplyingOverlay(aiApplying, tBuyersModal('applyingFill'));

  const applyFill = useCallback(
    async (fill: SupplierFormFill) => {
      if (fill.supplierId) {
        writePendingSupplierFill(fill);
        router.push(`/clients/suppliers/edit/${encodeURIComponent(fill.supplierId)}`);
        return;
      }
      const seq = ++applySeqRef.current;
      setAiApplying(true);
      await new Promise((resolve) => window.setTimeout(resolve, 700));
      if (seq !== applySeqRef.current) return;
      setPrefill(mapSupplierFillToSupplier(fill));
      setPrefillNonce((n) => n + 1);
      setAiApplying(false);
    },
    [router],
  );

  useEffect(() => {
    const applyPending = () => {
      const pending = readPendingSupplierFill();
      if (!pending || pending.supplierId) return;
      const taken = takePendingSupplierFill();
      if (taken) void applyFill(taken);
    };
    applyPending();
    window.addEventListener(PENDING_SUPPLIER_FILL_EVENT, applyPending);
    return () => window.removeEventListener(PENDING_SUPPLIER_FILL_EVENT, applyPending);
  }, [applyFill]);

  return (
    <div className="flex min-h-full w-full min-w-0 flex-col bg-gradient-to-b from-gray-50 to-white p-4">
      <SupplierModal
        key={prefill ? `ai-${prefillNonce}` : 'add-supplier'}
        mode="add"
        initialData={prefill}
      />
    </div>
  );
}
