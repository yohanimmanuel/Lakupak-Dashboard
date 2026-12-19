'use client';
import { SkeletonTablePage } from '@/components/skeleton/SkeletonTablePage';
import React, { useState, useEffect, useRef, useCallback } from "react";
import ProductCards from "@/components/productscatalogs/ProductCards";
import ProductTable from "@/components/productscatalogs/ProductTable";
import ProductImport from "@/components/productscatalogs/ProductImport";
import { Upload, Download, Check, LayoutGrid, RefreshCw, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useUserStore } from "@/store/userStore";
import * as XLSX from 'xlsx';
import { Product, ProductImportRow, ProductImportResult, ProductTableRow } from "@/types/product";
import { formatDate } from "@/utils/dateUtils";
import { generateUniqueProductId } from "@/utils/product-security";
import { formatCurrency, parsePrice } from "@/utils/currencyUtils";
import { fetchGraphQL } from "@/lib/graphqlClient";
import { useProductUpdateSocket } from '@/hooks/useProductUpdateSocket';
import { usePendingDashboardTourStart } from '@/hooks/usePendingDashboardTourStart';
import { useProductsTranslations } from '@/hooks/useProductsTranslations';
import { exportProductSkus } from '@/utils/productSkuExport';

function downloadXLSX(wb: XLSX.WorkBook, filename: string) {
  const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([wbout], { type: 'application/octet-stream' });
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.URL.revokeObjectURL(url);
}

export default function ProductsListPage() {
  const router = useRouter();
  const { tList } = useProductsTranslations();
  const user = useUserStore(state => state.user);
  const userCurrency = user?.currency || 'IDR';
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  
  // Enhanced state management for overlay animations
  const [showOverlay, setShowOverlay] = useState(false);
  const [overlayMessage, setOverlayMessage] = useState('');
  const [isSlidingIn, setIsSlidingIn] = useState(false);
  const [isSlidingOut, setIsSlidingOut] = useState(false);
  const overlayTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const overlayEnterTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const hasLoadedProductsRef = useRef(false);
  const refreshInFlightRef = useRef(false);
  const refreshQueuedRef = useRef(false);
  const suppressSocketRefreshRef = useRef(false);

  const withSuppressedAutoRefresh = useCallback(async (action: () => Promise<void>) => {
    suppressSocketRefreshRef.current = true;
    try {
      await action();
    } finally {
      suppressSocketRefreshRef.current = false;
    }
  }, []);

  // GraphQL query to fetch products
  const PRODUCTS_QUERY = `
    query GetProducts($userId: Int!, $page: Int, $limit: Int) {
      products(userId: $userId, page: $page, limit: $limit) {
        nodes {
          id
          productId
          name
          description
          productType
          brand
          supplier
          status
          itemCategory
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
            purchasePrice
            sellingPrice
            originalSellingPrice
            moq
            moqByStockLevel
            segmentPrices
            stockQuantity
            lowStockThreshold
            stockStatus
            isDefault
            isActive
            sku
            attributes
          }
          variantDefinitions
          stockLevels
          sellingPriceUnit
          purchasePriceUnit
          createdAt
          updatedAt
          userId
          hasActiveOffer
          offerBadge
          offerId
          offerName
          discountType
          discountValue
          promotionDetails
          originalPrice
        }
        pagination {
          page
          limit
          totalCount
          totalPages
        }
      }
    }
  `;

  // Fetch products from GraphQL API
  const fetchProducts = useCallback(async (forceRefresh = false, silent = false) => {
    if (!user?.id) return;
    if (refreshInFlightRef.current) {
      refreshQueuedRef.current = true;
      return;
    }
    refreshInFlightRef.current = true;

    if (!silent) {
      if (!hasLoadedProductsRef.current) setLoading(true);
      else setRefreshing(true);

      if (overlayEnterTimeoutRef.current) clearTimeout(overlayEnterTimeoutRef.current);
      if (overlayTimeoutRef.current) {
        clearTimeout(overlayTimeoutRef.current);
      }

      setShowOverlay(false);
      setIsSlidingOut(false);
      setIsSlidingIn(true);
      setOverlayMessage(hasLoadedProductsRef.current ? tList('refreshingOverlay') : tList('loadingOverlay'));
    }

    const refreshStartedAt = Date.now();
    try {
      const data = await fetchGraphQL<{
        products: {
          nodes: Product[];
          pagination: {
            page: number;
            limit: number;
            totalCount: number;
            totalPages: number;
          };
        };
      }>(PRODUCTS_QUERY, {
        userId: user.id,
        page: 1,
        limit: 1000,
      }, forceRefresh ? { cache: 'no-store' } : {});

      const productsData = data.products.nodes;
      setProducts(productsData);
      hasLoadedProductsRef.current = true;

      if (!silent) {
        setOverlayMessage(tList('loadedOverlay', { count: productsData.length }));
      }
    } catch (error) {
      if (!silent) {
        // Keep the previously loaded product table visible on a failed refresh.
        setOverlayMessage(tList('errorOverlay'));
      }
    } finally {
      if (!silent) {
        // Keep the button spinner and overlay visible even when the API responds instantly.
        if (hasLoadedProductsRef.current) {
          const remaining = Math.max(0, 650 - (Date.now() - refreshStartedAt));
          if (remaining > 0) await new Promise<void>((resolve) => setTimeout(resolve, remaining));
        }
        setLoading(false);
        setRefreshing(false);

        overlayEnterTimeoutRef.current = setTimeout(() => {
          setIsSlidingIn(false);
          setShowOverlay(true);
        }, 300);

        overlayTimeoutRef.current = setTimeout(() => {
          setIsSlidingOut(true);
          setShowOverlay(false);
          overlayEnterTimeoutRef.current = setTimeout(() => {
            setIsSlidingOut(false);
          }, 500);
        }, 2500);
      }
      refreshInFlightRef.current = false;
      if (refreshQueuedRef.current) {
        refreshQueuedRef.current = false;
        void fetchProducts(true, true);
      }
    }
  }, [user?.id]);

  useEffect(() => {
    // Start slide-in animation immediately for initial page load
    setIsSlidingIn(true);
    setOverlayMessage(tList('loadingOverlay'));
    
    fetchProducts();
    
    // Cleanup timeout on unmount
    return () => {
      if (overlayTimeoutRef.current) clearTimeout(overlayTimeoutRef.current);
      if (overlayEnterTimeoutRef.current) clearTimeout(overlayEnterTimeoutRef.current);
    };
  }, [fetchProducts]); // Use fetchProducts instead of user?.id since fetchProducts is properly memoized

  // Keep product table in sync with stock/price changes triggered elsewhere (e.g. order status transitions).
  // When we receive a product broadcast, force-refresh to bypass any cache.
  useProductUpdateSocket(user?.id, () => {
    if (suppressSocketRefreshRef.current) return;
    fetchProducts(true, true);
  });

  usePendingDashboardTourStart('products', { ready: !loading && !!user?.id });

  // Convert product data to table row format
  const profileToTableRow = (product: Product): ProductTableRow => {
    const variantOptions = product.variantOptions || [];
    const variantOptionsStock = variantOptions.reduce(
      (total, option) => ({
        totalStock: total.totalStock + (option.stockQuantity || 0),
        lowStockThreshold: total.lowStockThreshold + (option.lowStockThreshold || 0),
      }),
      { totalStock: 0, lowStockThreshold: 0 },
    );

    const totalStock = variantOptionsStock.totalStock;
    const totalLowStockThreshold = variantOptionsStock.lowStockThreshold;
    
    // Calculate price range for selling price
    let sellingPrice = 'Rp 0';
    if (variantOptions.length > 0) {
      const prices = variantOptions
        .map(option => parsePrice(String(option.sellingPrice), userCurrency) || 0)
        .filter(price => price > 0);
      
      if (prices.length > 0) {
        const minPrice = Math.min(...prices);
        const maxPrice = Math.max(...prices);
        
        if (minPrice === maxPrice) {
          sellingPrice = formatCurrency(minPrice, userCurrency);
        } else {
          sellingPrice = `${formatCurrency(minPrice, userCurrency)} – ${formatCurrency(maxPrice, userCurrency)}`;
        }
      }
    }
    
    const firstVariantOption = variantOptions[0];
    
    return {
      id: product.id || 0,
      productId: product.productId,
      name: product.name,
      productType: product.productType,
      brand: product.brand,
      supplier: product.supplier,
      stockQuantity: totalStock, // Total stock from all variants
      lowStockThreshold: totalLowStockThreshold, // Total threshold from all variants
      purchasePrice: firstVariantOption?.purchasePrice || '0',
      sellingPrice: sellingPrice, // Price range or single price
      packageType: 'Piece', // Default to piece-based
      piecesPerPackage: 1, // Default to 1 piece per package
      variantOptions: variantOptions, // Include variantOptions for price calculation
      
      status: product.status,
      createdAt: product.createdAt ? formatDate(product.createdAt) : 'N/A',
      lastUpdated: product.updatedAt ? formatDate(product.updatedAt) : 'N/A',
      userId: product.userId || 0
    };
  };

  // Use the enhanced generateUniqueProductId from security utils
  const generateLKPProductId = () => generateUniqueProductId();

  const BULK_IMPORT_PRODUCTS_MUTATION = `
    mutation BulkCreateDraftProducts($userId: Int!, $products: [BulkDraftProductInput!]!) {
      bulkCreateDraftProducts(userId: $userId, products: $products) {
        success
        successful
        failed
        message
      }
    }
  `;

  const showImportOverlay = (message: string) => {
    setOverlayMessage(message);
    setIsSlidingIn(true);
    setShowOverlay(true);

    if (overlayTimeoutRef.current) {
      clearTimeout(overlayTimeoutRef.current);
    }
    overlayTimeoutRef.current = setTimeout(() => {
      setIsSlidingOut(true);
      setShowOverlay(false);
      setTimeout(() => {
        setIsSlidingOut(false);
      }, 500);
    }, 4000);
  };

  const handleImport = async (data: ProductImportRow[]): Promise<ProductImportResult> => {
    if (!user?.id) {
      throw new Error('User not authenticated');
    }

    let succeeded = 0;
    let failed = 0;
    suppressSocketRefreshRef.current = true;
    try {
      // One GraphQL request for the entire import; the backend creates draft
      // products and consolidates cache/broadcast work after the batch.
      const result = await fetchGraphQL<{
        bulkCreateDraftProducts: { successful: string[]; failed: string[] };
      }>(BULK_IMPORT_PRODUCTS_MUTATION, {
        userId: user.id,
        products: data.map((product) => ({
          productId: generateLKPProductId(),
          name: product['Product Name'] || '',
          description: product['Description'] || '',
          productType: product['Product Type'] || '',
          brand: product['Brand'] || '',
          supplier: product['Supplier'] || '',
          itemCategory: product['Item Category'] || null,
          currency: userCurrency,
        })),
      });
      succeeded = result.bulkCreateDraftProducts.successful.length;
      failed = result.bulkCreateDraftProducts.failed.length;
      await fetchProducts(true, true);
    } finally {
      suppressSocketRefreshRef.current = false;
    }

    if (succeeded === 0) {
      showImportOverlay(tList('importAllFailed', { count: failed }));
      throw new Error('Import failed');
    }

    if (failed > 0) {
      showImportOverlay(
        tList('importPartialSuccess', { succeeded, failed }) +
          ' ' +
          tList('importDraftReminder')
      );
    } else {
      showImportOverlay(
        tList('importSuccess', { count: succeeded }) + ' ' + tList('importDraftReminder')
      );
    }

    return { succeeded, failed };
  };

  const handleExport = () => {
    // Export products data to XLSX
    const headers = ['Product Name', 'Description', 'Product Type', 'Brand', 'Supplier', 'Item Category'];
    const rows = products.map((product) => [
      product.name || '',
      product.description || '',
      product.productType || '',
      product.brand || '',
      product.supplier || '',
      product.itemCategory || '',
    ]);
    
    const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Products');
    
    // Generate filename with current date
    const currentDate = new Date().toISOString().split('T')[0];
    const filename = `products_export_${currentDate}.xlsx`;
    
    downloadXLSX(wb, filename);
  };

  if (loading && !hasLoadedProductsRef.current) {
    return <SkeletonTablePage statCards={4} rows={8} />;
  }

  return (
    <div className="flex min-h-full w-full min-w-0 flex-col bg-gradient-to-b from-gray-50 to-white p-4">
      {/* Page Header */}
      <div className="mb-4 flex min-w-0 flex-col gap-4 @5xl/main:flex-row @5xl/main:items-center @5xl/main:justify-between">
        <div className="min-w-0" data-tour="products-page-header">
          <h1 className="mb-2 truncate text-2xl font-bold text-gray-900">{tList('title')}</h1>
        </div>
        {/* Action Buttons - full-width stack when AI panel compresses the page */}
        <div className="flex w-full min-w-0 flex-col gap-2 @4xl/main:flex-row @4xl/main:flex-wrap @4xl/main:items-center @5xl/main:w-auto" data-tour="products-actions">
          <button type="button" onClick={() => void fetchProducts(true)} disabled={loading || refreshing} className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#e6e6e6] bg-white px-4 py-2 text-sm font-medium text-black transition hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-50 @4xl/main:w-auto">
            <RefreshCw className={`h-4 w-4 ${loading || refreshing ? 'animate-spin' : ''}`} />
            {tList('refresh')}
          </button>
          <button
            onClick={() => setIsImportModalOpen(true)}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#e6e6e6] bg-white px-4 py-2 text-sm font-medium text-black transition-colors hover:bg-gray-50 @4xl/main:w-auto"
          >
            <Upload className="h-4 w-4" />
            {tList('importDraftProducts')}
          </button>
          <button
            onClick={() => router.push('/products/heatmap')}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#e6e6e6] bg-white px-4 py-2 text-sm font-medium text-black transition-colors hover:bg-gray-50 @4xl/main:w-auto"
          >
            <LayoutGrid className="h-4 w-4" />
            {tList('openHeatmap')}
          </button>
          <button
            onClick={() => setIsExportModalOpen(true)}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#e6e6e6] bg-white px-4 py-2 text-sm font-medium text-black transition-colors hover:bg-gray-50 @4xl/main:w-auto"
          >
            <Download className="h-4 w-4" />
            {tList('exportData')}
          </button>
          <button
            onClick={() => router.push('/products/list/add')}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#0a61d7] px-6 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#0851b8] @4xl/main:w-auto"
          >
            {tList('addProduct')}
          </button>
        </div>
      </div>

      {/* Stats Cards */}
      <div data-tour="products-cards">
        <ProductCards products={products} />
      </div>

      {/* Data Status Overlay */}
      {(showOverlay || isSlidingIn || isSlidingOut) && (
        <div className={`fixed top-20 right-6 z-50 bg-white border border-green-300 rounded-lg shadow-lg p-4 min-w-[280px] transform transition-all duration-500 ease-out ${
          isSlidingIn ? 'translate-x-0 opacity-100' : 
          isSlidingOut ? 'translate-x-full opacity-0' : 
          'translate-x-full opacity-0'
        }`}>
          <div className="flex items-center gap-3">
            {loading || refreshing ? (
              <div className="w-5 h-5 border-2 border-[#0a61d7] border-t-transparent rounded-full animate-spin"></div>
            ) : (
              <div className="w-6 h-6 bg-green-500 rounded-full flex items-center justify-center">
                <Check className="w-4 h-4 text-white" />
              </div>
            )}
            <div>
              <p className="text-sm font-medium text-gray-900">{overlayMessage}</p>
              <p className="text-xs text-gray-500">
                {loading || refreshing ? tList('pleaseWait') : products.length === 1 ? tList('productsLoaded', { count: products.length }) : tList('productsLoadedPlural', { count: products.length })}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Action Buttons and Table */}
      <div>
        {isExportModalOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) setIsExportModalOpen(false); }}>
            <div role="dialog" aria-modal="true" aria-labelledby="products-export-title" className="relative flex w-full max-w-md max-h-[90vh] flex-col overflow-hidden rounded-2xl border border-[#e6e6e6] bg-white text-black shadow-xl">
              <div className="flex shrink-0 items-center justify-between border-b border-gray-200 px-5 py-4"><h2 id="products-export-title" className="text-xl font-bold text-black">Export Data</h2><button type="button" aria-label="Close export dialog" className="rounded-full p-2 text-black hover:bg-gray-100" onClick={() => setIsExportModalOpen(false)}><X className="h-5 w-5 text-black" /></button></div>
              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
                <button type="button" className="flex w-full items-center justify-between gap-3 rounded-lg border border-[#e6e6e6] bg-white p-4 text-left text-black transition-colors hover:bg-gray-50" onClick={() => { setIsExportModalOpen(false); handleExport(); }}><span><span className="block font-semibold text-black">Export Product</span><span className="text-sm text-gray-500">Export product-level data.</span></span><Download className="h-5 w-5 shrink-0 text-[#0a61d7]" /></button>
                <button type="button" className="flex w-full items-center justify-between gap-3 rounded-lg border border-[#e6e6e6] bg-white p-4 text-left text-black transition-colors hover:bg-gray-50" onClick={() => { setIsExportModalOpen(false); exportProductSkus(products, `products_sku_export_${new Date().toISOString().slice(0, 10)}.xlsx`); }}><span><span className="block font-semibold text-black">Export SKU</span><span className="text-sm text-gray-500">Export variants with stock quantities by unit.</span></span><Download className="h-5 w-5 shrink-0 text-[#0a61d7]" /></button>
              </div>
            </div>
          </div>
        )}
        <ProductImport 
          open={isImportModalOpen}
          onCloseAction={() => setIsImportModalOpen(false)}
          onImportAction={handleImport}
        />
        <ProductTable 
          products={products}
          setProductsAction={setProducts}
          profileToTableRowAction={profileToTableRow}
          onExportXLSXAction={downloadXLSX}
          onRefreshProductsAction={fetchProducts}
          withSuppressedAutoRefreshAction={withSuppressedAutoRefresh}
        />
      </div>
    </div>
  );
}
