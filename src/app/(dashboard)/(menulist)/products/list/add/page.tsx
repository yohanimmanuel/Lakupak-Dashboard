'use client';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import ProductCatalog from '@/components/productscatalogs/ProductCatalog';
import { useShowApplyingOverlay } from '@/components/layout/ApplyingOverlay';
import { useLakuAiPanel } from '@/components/lakuAi/LakuAiPanelContext';
import { useProductsTranslations } from '@/hooks/useProductsTranslations';
import type { ProductFormFill } from '@/lib/lakuAi/productFormFill';
import {
  mapProductFillToProduct,
  PENDING_PRODUCT_FILL_EVENT,
  readPendingProductFill,
  takePendingProductFill,
  writePendingProductFill,
} from '@/lib/lakuAi/pendingProductFill';
import type { Product } from '@/types/product';

export default function AddProductPage() {
  const { tCatalog } = useProductsTranslations();
  const router = useRouter();
  const { registerProductAi, unregisterProductAi } = useLakuAiPanel();
  const [prefill, setPrefill] = useState<Product | undefined>();
  const [prefillNonce, setPrefillNonce] = useState(0);
  const [aiApplying, setAiApplying] = useState(false);
  const applySeqRef = useRef(0);
  useShowApplyingOverlay(aiApplying, tCatalog('header.applyingFill'));

  const applyFill = useCallback(async (fill: ProductFormFill) => {
    if (fill.existingProductCode) {
      writePendingProductFill(fill);
      router.push(`/products/list/edit/${encodeURIComponent(fill.existingProductCode)}`);
      return;
    }
    const seq = ++applySeqRef.current;
    setAiApplying(true);
    await new Promise((resolve) => window.setTimeout(resolve, 700));
    if (seq !== applySeqRef.current) return;
    setPrefill(mapProductFillToProduct(fill));
    setPrefillNonce((n) => n + 1);
    setAiApplying(false);
  }, [router]);

  useEffect(() => {
    registerProductAi({ applyFill });
    return () => unregisterProductAi();
  }, [registerProductAi, unregisterProductAi, applyFill]);

  useEffect(() => {
    const applyPending = () => {
      const pending = readPendingProductFill();
      if (!pending || pending.existingProductCode) return;
      const taken = takePendingProductFill();
      if (!taken) return;
      void applyFill(taken);
    };
    applyPending();
    window.addEventListener(PENDING_PRODUCT_FILL_EVENT, applyPending);
    return () => window.removeEventListener(PENDING_PRODUCT_FILL_EVENT, applyPending);
  }, [applyFill]);

  return (
    <div className="flex min-h-full w-full min-w-0 flex-col bg-gradient-to-b from-gray-50 to-white p-4">
      <ProductCatalog key={prefill ? `ai-${prefillNonce}` : 'add-product'} mode="add" product={prefill} />
    </div>
  );
}
