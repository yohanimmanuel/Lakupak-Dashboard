'use client';
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useUserStore } from "@/store/userStore";
import ProductCatalog from "@/components/productscatalogs/ProductCatalog";
import { Product } from "@/types/product";
import { fetchGraphQL } from "@/lib/graphqlClient";
import { useProductsTranslations } from '@/hooks/useProductsTranslations';
import { SkeletonProductDetailPage } from "@/components/skeleton/SkeletonProductDetailPage";
import { useShowApplyingOverlay } from '@/components/layout/ApplyingOverlay';
import { useLakuAiPanel } from '@/components/lakuAi/LakuAiPanelContext';
import type { ProductFormFill } from '@/lib/lakuAi/productFormFill';
import {
  mergeProductFillIntoProduct,
  PENDING_PRODUCT_FILL_EVENT,
  readPendingProductFill,
  takePendingProductFill,
  writePendingProductFill,
} from '@/lib/lakuAi/pendingProductFill';

export default function EditProductPage() {
  const params = useParams();
  const router = useRouter();
  const { tDetailsPage, tCatalog } = useProductsTranslations();
  const user = useUserStore(state => state.user);
  const { registerProductAi, unregisterProductAi } = useLakuAiPanel();
  const [product, setProduct] = useState<Product | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [overlay, setOverlay] = useState<ProductFormFill | null>(null);
  const [overlayNonce, setOverlayNonce] = useState(0);
  const [aiApplying, setAiApplying] = useState(false);
  const applySeqRef = useRef(0);
  useShowApplyingOverlay(aiApplying, tCatalog('header.applyingFill'));
  const routeId = String(params?.id ?? '');

  const applyFill = useCallback((fill: ProductFormFill) => {
    if (fill.existingProductCode && fill.existingProductCode !== routeId) {
      writePendingProductFill(fill);
      router.push(`/products/list/edit/${encodeURIComponent(fill.existingProductCode)}`);
      return;
    }
    const seq = ++applySeqRef.current;
    setAiApplying(true);
    window.setTimeout(() => {
      if (seq !== applySeqRef.current) return;
      setOverlay(fill);
      setOverlayNonce((n) => n + 1);
      setAiApplying(false);
    }, 700);
  }, [routeId, router]);

  useEffect(() => {
    registerProductAi({ applyFill });
    return () => unregisterProductAi();
  }, [registerProductAi, unregisterProductAi, applyFill]);

  useEffect(() => {
    const applyPending = () => {
      const pending = readPendingProductFill();
      if (!pending) return;
      if (pending.existingProductCode && pending.existingProductCode !== routeId) return;
      const taken = takePendingProductFill();
      if (!taken) return;
      applyFill(taken);
    };
    applyPending();
    window.addEventListener(PENDING_PRODUCT_FILL_EVENT, applyPending);
    return () => window.removeEventListener(PENDING_PRODUCT_FILL_EVENT, applyPending);
  }, [applyFill, routeId]);

  useEffect(() => {
    const fetchProduct = async () => {
      if (!params?.id) {
        setError(tDetailsPage('invalidId'));
        setLoading(false);
        return;
      }
      if (!user?.id) {
        // Wait for user authentication - keep loading state
        return;
      }
      
      try {
        setLoading(true);
        
        const PRODUCT_QUERY = `
          query GetProduct($userId: Int!, $id: String!) {
            product(userId: $userId, id: $id) {
              id
              productId
              name
              description
              productType
              brand
              supplier
              status
              itemCategory
              stockUnit
              stockLevels
              sellingPriceUnit
              differentStockLevelPrices
              purchasePriceUnit
              images
              halalCertified
              bpomApproved
              originalProduct
              returnPolicyDays
              stockQuantity
              lowStockThreshold
              stockStatus
              variantOptions {
                id
                variantName
                sku
                purchasePrice
                sellingPrice
                originalSellingPrice
                moq
                moqByStockLevel
                stockLevelPrices
                segmentStockLevelPrices
                segmentPrices
                stockQuantity
                lowStockThreshold
                stockStatus
                isDefault
                isActive
                attributes
              }
              variantDefinitions
              createdAt
              updatedAt
              userId
              hasActiveOffer
              offerBadge
              customOfferClientCount
              offerId
              offerName
              discountType
              discountValue
              promotionDetails
              originalPrice
            }
          }
        `;

        const data = await fetchGraphQL<{ product: Product | null }>(PRODUCT_QUERY, {
          userId: user.id,
          id: String(params?.id),
        });
        
        if (data.product) {
          setProduct(data.product);
        } else {
          setError(tDetailsPage('notFound'));
        }
      } catch (error) {
        setError(tDetailsPage('loadFailed'));
      } finally {
        setLoading(false);
      }
    };

    fetchProduct();
  }, [user?.id, params?.id]);

  if (loading) {
    return <SkeletonProductDetailPage />;
  }

  if (error || !product) {
    return (
      <div className="flex min-h-full w-full min-w-0 flex-col items-center justify-center bg-gray-50 p-4">
        <div className="text-center">
          <p className="text-red-600 mb-4">{error || tDetailsPage('notFound')}</p>
          <button 
            onClick={() => window.history.back()}
            className="px-4 py-2 bg-[#0a61d7] text-white rounded-lg hover:bg-[#0851b8] transition-colors"
          >
            {tDetailsPage('goBack')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-full w-full min-w-0 flex-col bg-gradient-to-b from-gray-50 to-white p-4">
      <ProductCatalog
        key={overlay ? `ai-${overlayNonce}` : product.productId}
        mode="edit"
        product={overlay ? mergeProductFillIntoProduct(product, overlay) : product}
      />
    </div>
  );
}
