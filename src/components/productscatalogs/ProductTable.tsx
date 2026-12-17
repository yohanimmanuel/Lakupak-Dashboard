'use client';
import React, { useState, useRef, useLayoutEffect, useEffect, useCallback } from "react";
import { useRouter } from 'next/navigation';
import { useLocale } from 'next-intl';
import { Search, Edit, Filter, Calendar, ChevronDown, ChevronLeft, ChevronRight, Trash, Trash2, MoreHorizontal, Grid3X3, List, Columns4, EyeClosed, Globe, Zap, EyeOff, Gift, Package, AlertCircle, Loader2 } from "lucide-react";

import { useUserStore } from '@/store/userStore';
import ProductMarketplacePubs from '../productscatalogs/ProductMarketplacePubs';
import * as XLSX from 'xlsx';
import { Product, ProductTableRow } from "@/types/product";
import { formatCurrency, getDefaultCurrency, parsePrice } from '@/utils/currencyUtils';
import { formatNumberByCurrency } from '@/config/currencyConfig';
import { getProductTotalStock } from '../../utils/stockUtils';
import { fetchGraphQL } from '@/lib/graphqlClient';
import { useProductsTranslations } from '@/hooks/useProductsTranslations';
import { formatSkuVariants, skuLevelMoq } from '@/utils/productSkuExport';
import {
  CATALOG_COMPLETION_OPTIONS,
  getProductCompletion,
  isProductMarketplacePublishable,
  productHasMissingVariants,
} from '@/utils/productCompletion';
import { TABLE_PAGE_SIZE, getVisiblePageNumbers } from '@/utils/tablePagination';

const statusTabs = [
  { label: "All" },
  { label: "Draft" },
  { label: "Published" },
];

const stockFilters = [
  { label: "All Stock", value: "all" },
  { label: "High Stock", value: "high" },
  { label: "Low Stock", value: "low" },
  { label: "Out of Stock", value: "out" },
];

const offerFilters = [
  { label: "All Products", value: "all" },
  { label: "With Offers", value: "with_offers" },
  { label: "Without Offers", value: "without_offers" },
];

// Dynamic filters based on existing products
const getTypeFilters = (products: Product[]) => {
  const categories = new Set(products.map(product => product.productType).filter(Boolean));
  return ["All Types", ...Array.from(categories)];
};

export default function ProductTable({ products = [], setProductsAction, onSelectProductAction, onExportXLSXAction, profileToTableRowAction, onRefreshProductsAction, withSuppressedAutoRefreshAction, pickerMode = false, pickerConfirmLabel = 'Use selected', onConfirmPickerSelectionAction, initialSelectedProductIds, pickerSingleSelect = true }: { 
  products?: Product[]; 
  setProductsAction?: (fn: (prev: Product[]) => Product[]) => void; 
  onSelectProductAction?: (product: Product) => void; 
  onExportXLSXAction?: (wb: XLSX.WorkBook, filename: string) => void; 
  profileToTableRowAction: (product: Product) => ProductTableRow;
  onRefreshProductsAction?: (forceRefresh?: boolean, silent?: boolean) => Promise<void>;
  withSuppressedAutoRefreshAction?: (action: () => Promise<void>) => Promise<void>;
  pickerMode?: boolean;
  pickerConfirmLabel?: string;
  onConfirmPickerSelectionAction?: (products: Product[]) => void;
  /** Business productIds to pre-check */
  initialSelectedProductIds?: string[];
  /** Prefer single-select in picker (default true when pickerMode) */
  pickerSingleSelect?: boolean;
}) {
  const {
    tShared,
    tCards,
    tTable,
    tCatalog,
    translateFieldName,
    translateStatusTab,
    translateStatus,
    translateStockFilter,
    translateOfferFilter,
    translateFilter,
    translateStockStatus,
    translateCategory,
  } = useProductsTranslations();
  const user = useUserStore(state => state.user);
  const locale = useLocale();
  const userCurrency = user?.currency || getDefaultCurrency();

  const getPromotionLabel = (minQuantity: number, freeQuantity: number) =>
    tTable('offers.buyXGetY', { min: minQuantity, free: freeQuantity });

  const getBulkSelectionMessage = (
    buttons: { canPublish: boolean; canUnpublish: boolean; canRemove: boolean },
    isDesktop = false,
  ) => {
    if (buttons.canPublish && buttons.canUnpublish) {
      return tTable('selection.mixedStatuses');
    }
    if (buttons.canPublish) {
      return tTable('selection.publishHint');
    }
    if (buttons.canUnpublish) {
      return isDesktop ? tTable('selection.unpublishHintDesktop') : tTable('selection.unpublishHint');
    }
    return isDesktop ? tTable('selection.removeHintDesktop') : tTable('selection.removeHint');
  };

  const getTypeFilterLabel = (type: string) =>
    type === 'All Types' ? translateFilter(type) : translateCategory(type);

  // Helper: catalog prices are not offer-rewritten, so there is no separate "original" range
  const getOriginalPriceRange = (_originalProduct: Product | undefined): string | null => {
    return null;
  };

  const getDiscountBadgeLabel = (originalProduct: Product | undefined): string | null => {
    if (!originalProduct) return null;
    if (!originalProduct.discountType) return null;

    const numericValue = originalProduct.discountValue !== undefined && originalProduct.discountValue !== null
      ? Number(originalProduct.discountValue)
      : undefined;

    if (originalProduct.discountType === 'percentage') {
      if (numericValue === undefined || Number.isNaN(numericValue) || numericValue <= 0) {
        return null;
      }
      const formatted = Number.isInteger(numericValue)
        ? numericValue.toString()
        : numericValue.toFixed(2).replace(/\.?0+$/, '');
      return tTable('offers.percentOff', { value: formatted });
    }

    if (originalProduct.discountType === 'fixed') {
      if (numericValue === undefined || Number.isNaN(numericValue) || numericValue <= 0) {
        return null;
      }
      return tTable('offers.fixedOff', { value: formatCurrency(numericValue, userCurrency) });
    }

    return null;
  };

  const getCalculatedDiscountLabel = (originalProduct: Product | undefined, _sellingPrice: string): string => {
    const fromHelper = getDiscountBadgeLabel(originalProduct);
    if (fromHelper) return fromHelper;

    if (originalProduct?.discountType === 'fixed' && originalProduct.discountValue) {
      return tTable('offers.fixedOff', { value: formatCurrency(originalProduct.discountValue, userCurrency) });
    }

    return tTable('offers.discount');
  };

  const tableRows = products.map(profileToTableRowAction);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [selectedTab, setSelectedTab] = useState("All");
  const [selectedStockFilter, setSelectedStockFilter] = useState("all");
  const [selectedCategory, setSelectedCategory] = useState("All Types");
  const [selectedItemCategory, setSelectedItemCategory] = useState("");
  const [selectedOfferFilter, setSelectedOfferFilter] = useState("all");
  const [selectedSupplier, setSelectedSupplier] = useState("");
  const [alphabeticalSort, setAlphabeticalSort] = useState<"none" | "asc" | "desc">("none");
  const [supplierSearch, setSupplierSearch] = useState("");
  const [showSupplierDropdown, setShowSupplierDropdown] = useState(false);
  const [viewMode, setViewMode] = useState<'list' | 'grid' | 'sku'>('grid');
  
  // Get dynamic filters based on current products
  const categoryFilters = getTypeFilters(products);
  const itemCategoryFilters = Array.from(new Set(products.map(product => String(product.itemCategory ?? '').trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b));
  const supplierFilters = Array.from(new Set(products.map(product => String(product.supplier ?? "").trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b));
  const [showStockDropdown, setShowStockDropdown] = useState(false);
  const [showCategoryDropdown, setShowCategoryDropdown] = useState(false);
  const [showItemCategoryDropdown, setShowItemCategoryDropdown] = useState(false);
  const [showOfferDropdown, setShowOfferDropdown] = useState(false);
  const [showSortDropdown, setShowSortDropdown] = useState(false);
  const [showFilterDropdown, setShowFilterDropdown] = useState(false);
  const [selectedProducts, setSelectedProducts] = useState<string[]>([]);
  const pickerSeededRef = useRef(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [productToDelete, setProductToDelete] = useState<ProductTableRow | null>(null);
  const [isBulkDelete, setIsBulkDelete] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [showPublishModal, setShowPublishModal] = useState(false);
  const [productToPublish, setProductToPublish] = useState<ProductTableRow | null>(null);
  const [showUnpublishModal, setShowUnpublishModal] = useState(false);
  const [isBulkUnpublish, setIsBulkUnpublish] = useState(false);
  const [isUnpublishing, setIsUnpublishing] = useState(false);
  
  const router = useRouter();
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [indicatorStyle, setIndicatorStyle] = useState({ left: 0, width: 0 });
  const desktopGridRef = useRef<HTMLDivElement | null>(null);
  const mobileGridRef = useRef<HTMLDivElement | null>(null);
  const prevRowsPerPageRef = useRef(8);
  /** Desktop grid defaults to 4 cols (2 rows). Adapts when AI panel / viewport changes width. */
  const [gridCols, setGridCols] = useState(4);
  const GRID_ROWS = 2;
  const LIST_ROWS_PER_PAGE = TABLE_PAGE_SIZE;
  const rowsPerPage =
    viewMode === 'grid' ? Math.max(1, gridCols) * GRID_ROWS : LIST_ROWS_PER_PAGE;

  // Filter products based on search, status, category, and stock
  let filteredProducts = tableRows.filter((p: ProductTableRow) => String(p.name).toLowerCase().includes(search.toLowerCase()));
  
  if (selectedSupplier) {
    const supplierIds = new Set(products.filter(product => String(product.supplier ?? '').trim() === selectedSupplier).map(product => product.productId));
    filteredProducts = filteredProducts.filter(row => supplierIds.has(row.productId));
  }
  if (selectedTab !== "All") filteredProducts = filteredProducts.filter((p: ProductTableRow) => p.status === selectedTab);
  if (selectedCategory !== "All Types") filteredProducts = filteredProducts.filter((p: ProductTableRow) => p.productType === selectedCategory);
  if (selectedItemCategory) filteredProducts = filteredProducts.filter((p: ProductTableRow) => products.some(product => product.productId === p.productId && String(product.itemCategory ?? "").trim() === selectedItemCategory));
  
  if (selectedStockFilter !== "all") {
    filteredProducts = filteredProducts.filter((p: ProductTableRow) => {
      const productStock = getProductTotalStock(p.variantOptions || []);
      const stock = productStock.totalStock;
      const threshold = productStock.lowStockThreshold;
      if (selectedStockFilter === "high") return threshold > 0 ? stock > threshold : stock > 0;
      if (selectedStockFilter === "low") return threshold > 0 ? stock <= threshold && stock > 0 : false;
      if (selectedStockFilter === "out") return stock === 0;
      return true;
    });
  }

  // Filter by offer status
  if (selectedOfferFilter !== "all") {
    filteredProducts = filteredProducts.filter((p: ProductTableRow) => {
      const product = products.find(x => x.productId === p.productId);
      if (!product) return false;
      
      const hasOffer = product.hasActiveOffer || 
                      product.offerBadge || 
                      product.originalPrice || 
                      product.offerName || 
                      product.discountType ||
                      product.promotionDetails;
      
      if (selectedOfferFilter === "with_offers") return hasOffer;
      if (selectedOfferFilter === "without_offers") return !hasOffer;
      return true;
    });
  }

  // Apply product metadata filters to SKU rows, but evaluate search and stock at variant level.
  // A product can have in-stock and out-of-stock SKUs simultaneously.
  const normalizedSkuSearch = search.trim().toLowerCase();
  const skuProducts = products.filter(product => {
    if (selectedTab !== 'All' && product.status !== selectedTab) return false;
    if (selectedCategory !== 'All Types' && product.productType !== selectedCategory) return false;
    if (selectedItemCategory && String(product.itemCategory ?? '').trim() !== selectedItemCategory) return false;
    if (selectedSupplier && String(product.supplier ?? '').trim() !== selectedSupplier) return false;
    const hasOffer = Boolean(
      product.hasActiveOffer || product.offerBadge || product.originalPrice ||
      product.offerName || product.discountType || product.promotionDetails
    );
    if (selectedOfferFilter === 'with_offers' && !hasOffer) return false;
    if (selectedOfferFilter === 'without_offers' && hasOffer) return false;
    return true;
  });
  const skuRows = skuProducts.flatMap(product => (product.variantOptions ?? [])
    .filter(variant => {
      if (normalizedSkuSearch) {
        const searchable = [
          product.name,
          product.productId,
          variant.variantName,
          variant.sku,
          formatSkuVariants(variant),
          ...Object.values(variant.attributes ?? {}),
        ].join(' ').toLowerCase();
        if (!searchable.includes(normalizedSkuSearch)) return false;
      }
      const quantity = Number(variant.stockQuantity ?? 0);
      const threshold = Number(variant.lowStockThreshold ?? 0);
      if (selectedStockFilter === 'out' && quantity !== 0) return false;
      if (selectedStockFilter === 'low' && !(quantity > 0 && threshold > 0 && quantity <= threshold)) return false;
      if (selectedStockFilter === 'high' && !(quantity > 0 && (threshold <= 0 || quantity > threshold))) return false;
      return true;
    })
    .map(variant => ({ product, variant })));
  if (alphabeticalSort === "none") {
    const createdTime = (value: string | Date | undefined | null) => {
      const time = value ? new Date(value).getTime() : 0;
      return Number.isFinite(time) ? time : 0;
    };
    const createdByProductId = new Map(products.map(product => [product.productId, createdTime(product.createdAt)]));
    filteredProducts = [...filteredProducts].sort((a, b) =>
      (createdByProductId.get(b.productId) ?? 0) - (createdByProductId.get(a.productId) ?? 0),
    );
    skuRows.sort((a, b) =>
      createdTime(b.product.createdAt) - createdTime(a.product.createdAt),
    );
  } else {
    const direction = alphabeticalSort === "asc" ? 1 : -1;
    filteredProducts = [...filteredProducts].sort((a, b) => direction * String(a.name).localeCompare(String(b.name), undefined, { sensitivity: "base", numeric: true }));
    skuRows.sort((a, b) => direction * (a.product.name.localeCompare(b.product.name, undefined, { sensitivity: "base", numeric: true }) || formatSkuVariants(a.variant).localeCompare(formatSkuVariants(b.variant), undefined, { sensitivity: "base", numeric: true })));
  }
  const skuStockColumns = Math.max(1, ...skuRows.map(({ product }) => Math.max(1, product.stockLevels?.length ?? 0)));
  const pagedSkuRows = skuRows.slice((page - 1) * rowsPerPage, page * rowsPerPage);
  const skuPrice = (raw: string, unit: string | null | undefined, levels: NonNullable<Product['stockLevels']>) => {
    const ratio = levels.find(level => level.name === unit)?.piecesPerUnit ?? 1;
    const value = parsePrice(String(raw ?? ''), userCurrency);
    return value == null ? '' : formatCurrency(value * ratio, userCurrency);
  };
  const totalRows = viewMode === 'sku' ? skuRows.length : filteredProducts.length;
  const totalPages = Math.max(1, Math.ceil(totalRows / rowsPerPage));
  const pagedProducts = filteredProducts.slice((page - 1) * rowsPerPage, page * rowsPerPage);
  const fromRow = totalRows === 0 ? 0 : (page - 1) * rowsPerPage + 1;
  const toRow = Math.min(page * rowsPerPage, totalRows);

  // Measure live CSS grid columns so page size can fill 2 full rows (4→8, 3→9, 2→4).
  useLayoutEffect(() => {
    if (viewMode !== 'grid') return;

    const measure = () => {
      const desktop = desktopGridRef.current;
      const mobile = mobileGridRef.current;
      const desktopVisible =
        desktop && getComputedStyle(desktop).display !== 'none' ? desktop : null;
      const mobileVisible =
        mobile && getComputedStyle(mobile).display !== 'none' ? mobile : null;
      const el = desktopVisible ?? mobileVisible;
      if (!el) return;
      const cols = getComputedStyle(el)
        .gridTemplateColumns.split(/\s+/)
        .filter(Boolean).length;
      if (cols > 0) {
        setGridCols((prev) => (prev === cols ? prev : cols));
      }
    };

    measure();
    const ro = new ResizeObserver(measure);
    if (desktopGridRef.current) ro.observe(desktopGridRef.current);
    if (mobileGridRef.current) ro.observe(mobileGridRef.current);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [viewMode, pagedProducts.length]);

  // Keep the same first item roughly in view when page size changes with the panel.
  useEffect(() => {
    const prev = prevRowsPerPageRef.current;
    if (prev === rowsPerPage) return;
    setPage((current) => {
      const firstIndex = (current - 1) * prev;
      const nextPage = Math.floor(firstIndex / rowsPerPage) + 1;
      const maxPage = Math.max(1, Math.ceil(totalRows / rowsPerPage));
      return Math.min(Math.max(1, nextPage), maxPage);
    });
    prevRowsPerPageRef.current = rowsPerPage;
  }, [rowsPerPage, totalRows]);

  // GraphQL mutation to delete product
  const DELETE_PRODUCT_MUTATION = `
    mutation DeleteProduct($userId: Int!, $id: String!) {
      deleteProduct(userId: $userId, id: $id) {
        success
        deleted {
          id
          productId
        }
      }
    }
  `;

  const BULK_DELETE_PRODUCTS_MUTATION = `
    mutation BulkDeleteProducts($userId: Int!, $productIds: [String!]!) {
      bulkDeleteProducts(userId: $userId, productIds: $productIds) {
        success
        successful
        failed
        message
      }
    }
  `;

  const handleDeleteConfirm = useCallback(async () => {
    if (!user?.id) return;

    setIsDeleting(true);
    setDeleteError('');

    const runDelete = async () => {
      const deletedProductIds: string[] = [];

      if (isBulkDelete) {
        const ids = selectedProducts
          .map((productId) => tableRows.find((p) => String(p.id) === productId)?.productId)
          .filter((id): id is string => Boolean(id));
        const response = await fetchGraphQL<{
          bulkDeleteProducts: { successful: string[]; failed: string[]; message: string };
        }>(BULK_DELETE_PRODUCTS_MUTATION, { userId: user.id, productIds: ids });
        deletedProductIds.push(...response.bulkDeleteProducts.successful);
        setSelectedProducts(response.bulkDeleteProducts.failed
          .map((id) => tableRows.find((product) => product.productId === id))
          .filter((product): product is ProductTableRow => Boolean(product))
          .map((product) => String(product.id)));
        if (response.bulkDeleteProducts.failed.length) {
          setDeleteError(response.bulkDeleteProducts.message);
        }
      } else {
        if (!productToDelete) return;
        const deletedProductId = productToDelete.productId;
        await fetchGraphQL(DELETE_PRODUCT_MUTATION, {
          userId: user.id,
          id: deletedProductId,
        });
        deletedProductIds.push(deletedProductId);
        setProductToDelete(null);
      }

      if (setProductsAction && deletedProductIds.length > 0) {
        setProductsAction((prev) =>
          prev.filter((product) => !deletedProductIds.includes(product.productId)),
        );
      }

      const currentPageDeleteCount = pagedProducts.filter((product) =>
        deletedProductIds.includes(product.productId),
      ).length;

      if (page > 1 && currentPageDeleteCount > 0 && pagedProducts.length <= currentPageDeleteCount) {
        setPage(1);
      }

      setShowDeleteModal(false);
      setIsBulkDelete(false);

      if (onRefreshProductsAction) {
        await onRefreshProductsAction(true);
      }
    };

    try {
      if (withSuppressedAutoRefreshAction) {
        await withSuppressedAutoRefreshAction(runDelete);
      } else {
        await runDelete();
      }
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : tShared('deleteFailed');
      setDeleteError(errorMessage);
    } finally {
      setIsDeleting(false);
    }
  }, [
    user?.id,
    isBulkDelete,
    selectedProducts,
    tableRows,
    productToDelete,
    page,
    pagedProducts,
    setProductsAction,
    onRefreshProductsAction,
    withSuppressedAutoRefreshAction,
    tShared,
  ]);

  const handleDeleteCancel = useCallback(() => {
    setShowDeleteModal(false);
    setProductToDelete(null);
    setIsBulkDelete(false);
    setDeleteError('');
  }, []);

  const handleUnpublishCancel = () => {
    if (isUnpublishing) return;
    setShowUnpublishModal(false);
    setIsBulkUnpublish(false);
  };

  // Check if product is complete for marketplace publishing (aligns with ProductCatalog completion)
  const isProductComplete = useCallback((productId: string): boolean => {
    const product = products.find(p => p.productId === productId);
    if (!product) return false;
    return isProductMarketplacePublishable(product, userCurrency);
  }, [products, userCurrency]);

  const getSelectionState = useCallback(() => {
    const selectedProductData = tableRows.filter(product => selectedProducts.includes(String(product.id)));
    const hasDraft = selectedProductData.some(product => product.status === 'Draft');
    const hasPublished = selectedProductData.some(product => product.status === 'Published');
    const hasInactive = selectedProductData.some(product => product.status === 'Inactive');
    const hasActive = selectedProductData.some(product => product.status === 'Active');

    return {
      canPublish: hasDraft || hasInactive || hasActive,
      canUnpublish: hasPublished,
      canRemove: true,
    };
  }, [selectedProducts, tableRows]);

  // GraphQL mutation to publish/unpublish marketplace product
  const PUBLISH_MARKETPLACE_MUTATION = `
    mutation PublishMarketplaceProduct($userId: Int!, $productId: String!, $action: String!) {
      publishMarketplaceProduct(userId: $userId, productId: $productId, action: $action) {
        success
        message
        product {
        id
        productId
        status
        }
      }
    }
  `;

  const BULK_PUBLISH_MARKETPLACE_MUTATION = `
    mutation BulkPublishMarketplaceProducts($userId: Int!, $productIds: [String!]!, $action: String!) {
      bulkPublishMarketplaceProducts(userId: $userId, productIds: $productIds, action: $action) {
        success
        message
        successful
        failed
      }
    }
  `;

  const handlePublishProduct = async () => {
    // This callback is called AFTER the modal has already published products
    // Just update state to reflect the published status - don't republish!
    if (!user?.id) return;
    
    try {
      // Update state for all selected products to Published status
      // The modal already handled the actual publishing
      if (selectedProducts.length > 0 && setProductsAction) {
        const productIds = selectedProducts
          .map(productId => tableRows.find(p => String(p.id) === productId))
          .filter((product): product is ProductTableRow => product !== undefined && isProductComplete(product.productId))
          .map(product => product.productId);

        setProductsAction(prev => prev.map(p => 
          productIds.includes(p.productId)
            ? { ...p, status: 'Published' as const }
            : p
        ));
      } else if (productToPublish && isProductComplete(productToPublish.productId) && setProductsAction) {
        // Single product update
        setProductsAction(prev => prev.map(p => 
              p.productId === productToPublish.productId 
            ? { ...p, status: 'Published' as const }
                : p
            ));
          }
      
          // Clear selection and close modal
          setSelectedProducts([]);
          setShowPublishModal(false);
          setProductToPublish(null);
        } catch (error) {
      // Error updating state
      }
  };

  const handleUnpublishProducts = async () => {
    if (!user?.id || selectedProducts.length === 0 || isUnpublishing) return;

    setIsUnpublishing(true);
    try {
      // Bulk unpublish - use single bulk mutation to avoid browser connection limits
      const productsToUnpublish = selectedProducts
        .map(productId => tableRows.find(p => String(p.id) === productId))
        .filter((product): product is ProductTableRow => 
          product !== undefined && product.status === 'Published'
        );

      const productIds = productsToUnpublish.map(p => p.productId);
      
      const result = await fetchGraphQL<{
        bulkPublishMarketplaceProducts: {
          success: boolean;
          message: string;
          successful: string[];
          failed: string[];
        };
      }>(BULK_PUBLISH_MARKETPLACE_MUTATION, {
              userId: user.id,
        productIds,
        action: 'unpublish',
      });

      // Update state for all successful products
      if (setProductsAction && result.bulkPublishMarketplaceProducts?.successful.length > 0) {
        setProductsAction(prev => prev.map(p => 
          result.bulkPublishMarketplaceProducts.successful.includes(p.productId)
            ? { ...p, status: 'Draft' as const }
                : p
            ));
      }

      if (
        !result.bulkPublishMarketplaceProducts?.success ||
        (result.bulkPublishMarketplaceProducts?.failed?.length ?? 0) > 0
      ) {
        throw new Error(
          result.bulkPublishMarketplaceProducts?.message || tCatalog('alerts.unpublishError'),
        );
      }
      
      // Clear selection after unpublishing
      setSelectedProducts([]);
      
      // Close the unpublish modal
      setShowUnpublishModal(false);
      setIsBulkUnpublish(false);
          } catch (error) {
        alert(error instanceof Error ? error.message : tCatalog('alerts.unpublishError'));
      } finally {
      setIsUnpublishing(false);
    }
  };

  // Restore previously picked products when the automation picker opens.
  useEffect(() => {
    if (!pickerMode) {
      pickerSeededRef.current = false;
      return;
    }
    if (pickerSeededRef.current || products.length === 0) return;
    if (initialSelectedProductIds && initialSelectedProductIds.length > 0) {
      const ids = products
        .filter((p) => initialSelectedProductIds.includes(p.productId))
        .map((p) => String(p.id));
      setSelectedProducts(pickerSingleSelect ? ids.slice(0, 1) : ids);
    }
    pickerSeededRef.current = true;
  }, [pickerMode, products, initialSelectedProductIds, pickerSingleSelect]);

  const handleProductSelect = (productId: string) => {
    if (pickerMode && pickerSingleSelect) {
      setSelectedProducts((prev) =>
        prev.length === 1 && prev[0] === productId ? [] : [productId],
      );
      return;
    }
    setSelectedProducts(prev => 
      prev.includes(productId) 
        ? prev.filter(id => id !== productId)
        : [...prev, productId]
    );
  };

  const handleRowClick = (productId: string, event: React.MouseEvent) => {
    // Don't trigger row selection if clicking on action buttons or checkbox
    if ((event.target as HTMLElement).closest('button') || (event.target as HTMLElement).closest('th')) {
      return;
    }
    handleProductSelect(productId);
  };

  // Check if all filtered products are selected (not just current page)
  const allFilteredProductIds = React.useMemo(() => 
    filteredProducts.map(product => String(product.id)), 
    [filteredProducts]
  );
  const allFilteredSelected = React.useMemo(() => 
    allFilteredProductIds.length > 0 && allFilteredProductIds.every(id => selectedProducts.includes(id)),
    [allFilteredProductIds, selectedProducts]
  );

  const handleSelectAll = () => {
    if (pickerMode && pickerSingleSelect) {
      if (allFilteredProductIds.length === 0) return;
      setSelectedProducts((prev) =>
        prev.length === 1 && prev[0] === allFilteredProductIds[0]
          ? []
          : [allFilteredProductIds[0]],
      );
      return;
    }
    if (allFilteredSelected) {
      // Deselect all filtered products
      setSelectedProducts(prev => prev.filter(id => !allFilteredProductIds.includes(id)));
    } else {
      // Select all filtered products (add to existing selection)
      setSelectedProducts(prev => {
        const newSelection = [...prev];
        allFilteredProductIds.forEach(id => {
          if (!newSelection.includes(id)) {
            newSelection.push(id);
          }
        });
        return newSelection;
      });
    }
  };

  const handleConfirmPickerSelection = useCallback(() => {
    if (!onConfirmPickerSelectionAction || selectedProducts.length === 0) return;
    const picked = selectedProducts
      .map((id) => products.find((p) => String(p.id) === id))
      .filter((p): p is Product => Boolean(p));
    onConfirmPickerSelectionAction(picked);
  }, [onConfirmPickerSelectionAction, selectedProducts, products]);

  const handleBulkRemove = () => {
    setIsBulkDelete(true);
    setShowDeleteModal(true);
  };

  const handleBulkUnpublish = () => {
    setIsBulkUnpublish(true);
    setShowUnpublishModal(true);
  };

  const handleOpenPublishModal = (product: ProductTableRow) => {
    // Always show the modal - let ProductMarketplacePubs handle smart identification
    setProductToPublish(product);
    setShowPublishModal(true);
  };

  useLayoutEffect(() => {
    const idx = statusTabs.findIndex(tab => tab.label === selectedTab);
    const node = tabRefs.current[idx];
    if (node) {
      setIndicatorStyle({
        left: node.offsetLeft,
        width: node.offsetWidth,
      });
    }
  }, [selectedTab]);

  const handleView = (product: ProductTableRow) => {
    router.push(`/products/list/catalog/${product.productId}`);
  };

  const handleEdit = (product: ProductTableRow) => {
    router.push(`/products/list/edit/${product.productId}`);
  };

  const handleDelete = async (product: ProductTableRow) => {
    setProductToDelete(product);
    setIsBulkDelete(false);
    setShowDeleteModal(true);
  };

  const tabIdx = statusTabs.findIndex(tab => tab.label === selectedTab);

  // Status color helper
  const statusBadge = (status: string) => {
    if (status === "Published" || status === "Active") return "bg-green-100 text-green-500 font-semibold";
    if (status === "Draft" || status === "Inactive") return "bg-gray-100 text-gray-500 font-semibold";
    return "bg-gray-100 text-gray-500 font-semibold";
  };

  return (
    <div className="mx-auto mt-3 w-full min-w-0 rounded-lg border border-[#e6e6e6] bg-white p-4" data-tour="products-table">
      {/* Status Tabs - compact to label width; scroll horizontally when AI panel narrows the card */}
      <div className="mb-4 w-full min-w-0">
        <div className="w-full overflow-x-auto">
          <div className="relative inline-flex w-max overflow-hidden rounded-lg bg-gray-100">
            {/* Sliding Indicator */}
            <div
              className="absolute top-0 h-full transition-all duration-300"
              style={{
                left: indicatorStyle.left,
                width: indicatorStyle.width,
                background: '#0a61d7',
                borderRadius: '0.75rem',
                zIndex: 1,
              }}
            />
            {statusTabs.map((tab, idx) => (
              <button
                key={tab.label}
                ref={el => { tabRefs.current[idx] = el; }}
                onClick={() => {
                  setSelectedTab(tab.label);
                  setPage(1);
                  setSelectedProducts([]); // Reset selection when switching tabs
                }}
                className={`relative z-10 shrink-0 whitespace-nowrap px-4 py-2 text-[14px] font-medium transition-colors duration-200 focus:outline-none ${
                  selectedTab === tab.label
                    ? 'text-white'
                    : 'text-gray-700 hover:text-[#0a61d7]'
                }`}
                style={{
                  background: 'transparent',
                  boxShadow: 'none',
                }}
              >
                {translateStatusTab(tab.label)}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Search full width; filters stack below at full width when narrow */}
      <div className="mb-4 flex w-full min-w-0 flex-col gap-3">
        <div className="relative w-full">
          <input
            type="text"
            placeholder={tTable('searchPlaceholder')}
            aria-label={tTable('searchPlaceholder')}
            value={search}
            onChange={e => { setSearch(e.target.value); setPage(1); }}
            className="w-full rounded-lg border border-[#e6e6e6] bg-white py-2 pl-10 pr-4 text-sm text-black focus:outline-none focus:ring-2 focus:ring-[#0a61d7]"
          />
          <Search className="absolute left-3 top-2 h-5 w-5 text-gray-400" />
        </div>

        <div className="flex w-full min-w-0 flex-col gap-2 @4xl/main:flex-row @4xl/main:flex-wrap @4xl/main:items-center">

          {/* Stock Filter Dropdown */}
          <div className="relative w-full @4xl/main:w-auto">
            <button
              className="flex w-full items-center justify-between gap-1 whitespace-nowrap rounded-lg border border-[#e6e6e6] bg-white px-3 py-2 text-sm text-gray-700 hover:bg-gray-100 @4xl/main:w-auto @4xl/main:justify-start"
              onClick={() => {
                setShowStockDropdown(v => !v);
                setShowCategoryDropdown(false);
                setShowFilterDropdown(false);
                setShowOfferDropdown(false);
                setShowItemCategoryDropdown(false);
              }}
            >
              <Filter className="w-4 h-4" />
              {translateStockFilter(selectedStockFilter)}
              <ChevronDown className="w-4 h-4 ml-1 text-gray-500" />
            </button>
            {showStockDropdown && (
              <div className="absolute left-0 z-20 mt-2 w-40 rounded-lg border border-[#e6e6e6] bg-white shadow">
                {stockFilters.map((filter) => (
                  <button
                    key={filter.value}
                    onClick={() => {
                      setSelectedStockFilter(filter.value);
                      setPage(1);
                      setShowStockDropdown(false);
                    }}
                    className={`w-full text-left px-4 py-2 text-sm first:rounded-t-lg last:rounded-b-lg ${
                      selectedStockFilter === filter.value
                        ? 'text-[#0a61d7] font-semibold hover:bg-gray-100'
                        : 'text-gray-700 hover:bg-gray-100'
                    }`}
                  >
                    {translateStockFilter(filter.value)}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Type Filter Dropdown */}
          <div className="relative w-full @4xl/main:w-auto">
            <button
              className="flex w-full items-center justify-between gap-1 whitespace-nowrap rounded-lg border border-[#e6e6e6] bg-white px-3 py-2 text-sm text-gray-700 hover:bg-gray-100 @4xl/main:w-auto @4xl/main:justify-start"
              onClick={() => {
                setShowCategoryDropdown(v => !v);
                setShowStockDropdown(false);
                setShowFilterDropdown(false);
                setShowOfferDropdown(false);
                setShowItemCategoryDropdown(false);
              }}
            >
              <Filter className="w-4 h-4" />
              {getTypeFilterLabel(selectedCategory)}
              <ChevronDown className="w-4 h-4 ml-1 text-gray-500" />
            </button>
            {showCategoryDropdown && (
              <div className="absolute left-0 z-20 mt-2 w-40 rounded-lg border border-[#e6e6e6] bg-white shadow">
                {categoryFilters.map((category) => (
                  <button
                    key={category}
                    onClick={() => {
                      setSelectedCategory(category);
                      setPage(1);
                      setShowCategoryDropdown(false);
                    }}
                    className={`w-full text-left px-4 py-2 text-sm first:rounded-t-lg last:rounded-b-lg ${
                      selectedCategory === category
                        ? 'text-[#0a61d7] font-semibold hover:bg-gray-100'
                        : 'text-gray-700 hover:bg-gray-100'
                    }`}
                  >
                    {getTypeFilterLabel(category)}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Item Category Filter Dropdown — same UI pattern as Type Filter */}
          <div className="relative w-full @4xl/main:w-auto">
            <button
              className="flex w-full items-center justify-between gap-1 whitespace-nowrap rounded-lg border border-[#e6e6e6] bg-white px-3 py-2 text-sm text-gray-700 hover:bg-gray-100 @4xl/main:w-auto @4xl/main:justify-start"
              onClick={() => {
                setShowItemCategoryDropdown(v => !v);
                setShowCategoryDropdown(false);
                setShowStockDropdown(false);
                setShowFilterDropdown(false);
                setShowOfferDropdown(false);
              }}
            >
              <Filter className="w-4 h-4" />
              {selectedItemCategory || tTable('allItemCategories')}
              <ChevronDown className="w-4 h-4 ml-1 text-gray-500" />
            </button>
            {showItemCategoryDropdown && (
              <div className="absolute left-0 z-20 mt-2 w-40 rounded-lg border border-[#e6e6e6] bg-white shadow">
                {['', ...itemCategoryFilters].map((category) => (
                  <button
                    key={category || 'all'}
                    onClick={() => {
                      setSelectedItemCategory(category);
                      setPage(1);
                      setShowItemCategoryDropdown(false);
                      setPage(1);
                    }}
                    className={`w-full text-left px-4 py-2 text-sm first:rounded-t-lg last:rounded-b-lg ${
                      selectedItemCategory === category
                        ? 'text-[#0a61d7] font-semibold hover:bg-gray-100'
                        : 'text-gray-700 hover:bg-gray-100'
                    }`}
                  >
                    {category || tTable('allItemCategories')}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Searchable supplier filter — same pattern as Product Catalog supplier selection. */}
          <div className="relative w-full @4xl/main:w-auto">
            <button type="button"
              className="flex w-full items-center justify-between gap-1 whitespace-nowrap rounded-lg border border-[#e6e6e6] bg-white px-3 py-2 text-sm text-gray-700 hover:bg-gray-100 @4xl/main:w-auto @4xl/main:justify-start"
              onClick={() => {
                setShowSupplierDropdown(v => !v);
                setSupplierSearch('');
                setShowStockDropdown(false);
                setShowCategoryDropdown(false);
                setShowItemCategoryDropdown(false);
                setShowOfferDropdown(false);
              }}>
              <Filter className="h-4 w-4" />
              {selectedSupplier || (locale === 'id' ? 'Semua Supplier' : 'All Suppliers')}
              <ChevronDown className="ml-1 h-4 w-4 text-gray-500" />
            </button>
            {showSupplierDropdown && (
              <div className="absolute left-0 z-30 mt-2 w-64 rounded-lg border border-[#e6e6e6] bg-white shadow-lg">
                <div className="border-b border-[#e6e6e6] p-2">
                  <div className="flex items-center gap-2 rounded-lg border border-[#e6e6e6] px-2 py-1.5">
                    <Search className="h-3.5 w-3.5 text-gray-400" />
                    <input autoFocus type="text" value={supplierSearch}
                      onChange={e => setSupplierSearch(e.target.value)}
                      placeholder={locale === 'id' ? 'Cari supplier...' : 'Search suppliers...'}
                      className="w-full bg-transparent text-xs text-black outline-none placeholder:text-gray-400" />
                  </div>
                </div>
                <div className="max-h-56 overflow-y-auto">
                  {['', ...supplierFilters.filter(name => name.toLocaleLowerCase().includes(supplierSearch.trim().toLocaleLowerCase()))].map(name => (
                    <button type="button" key={name || 'all'} onClick={() => {
                      setSelectedSupplier(name);
                      setPage(1);
                      setShowSupplierDropdown(false);
                      setSupplierSearch('');
                      setPage(1);
                    }}
                      className={`block w-full px-3 py-2 text-left text-xs hover:bg-gray-100 ${selectedSupplier === name ? 'font-semibold text-[#0a61d7]' : 'text-gray-700'}`}>
                      {name || (locale === 'id' ? 'Semua Supplier' : 'All Suppliers')}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Offer Filter Dropdown */}
          <div className="relative w-full @4xl/main:w-auto">
            <button
              className="flex w-full items-center justify-between gap-1 whitespace-nowrap rounded-lg border border-[#e6e6e6] bg-white px-3 py-2 text-sm text-gray-700 hover:bg-gray-100 @4xl/main:w-auto @4xl/main:justify-start"
              onClick={() => {
                setShowOfferDropdown(v => !v);
                setShowStockDropdown(false);
                setShowFilterDropdown(false);
                setShowCategoryDropdown(false);
                setShowItemCategoryDropdown(false);
              }}
            >
              <Gift className="w-4 h-4" />
              {translateOfferFilter(selectedOfferFilter)}
              <ChevronDown className="w-4 h-4 ml-1 text-gray-500" />
            </button>
            {showOfferDropdown && (
              <div className="absolute left-0 z-20 mt-2 w-40 rounded-lg border border-[#e6e6e6] bg-white shadow">
                {offerFilters.map((filter) => (
                  <button
                    key={filter.value}
                    onClick={() => {
                      setSelectedOfferFilter(filter.value);
                      setPage(1);
                      setShowOfferDropdown(false);
                    }}
                    className={`w-full text-left px-4 py-2 text-sm first:rounded-t-lg last:rounded-b-lg ${
                      selectedOfferFilter === filter.value
                        ? 'text-[#0a61d7] font-semibold hover:bg-gray-100'
                        : 'text-gray-700 hover:bg-gray-100'
                    }`}
                  >
                    {translateOfferFilter(filter.value)}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Alphabetical sort follows the same custom dropdown design as other filters. */}
          <div className="relative w-full @4xl/main:w-auto">
            <button
              type="button"
              aria-expanded={showSortDropdown}
              aria-haspopup="listbox"
              onClick={() => {
                setShowSortDropdown(value => !value);
                setShowStockDropdown(false);
                setShowFilterDropdown(false);
                setShowCategoryDropdown(false);
                setShowItemCategoryDropdown(false);
                setShowSupplierDropdown(false);
                setShowOfferDropdown(false);
              }}
              className="flex w-full items-center justify-between gap-1 whitespace-nowrap rounded-lg border border-[#e6e6e6] bg-white px-3 py-2 text-sm text-gray-700 hover:bg-gray-100 @4xl/main:w-auto @4xl/main:justify-start"
            >
              <Filter className="h-4 w-4" />
              {alphabeticalSort === 'asc' ? 'Ascending' : alphabeticalSort === 'desc' ? 'Descending' : 'No Sort'}
              <ChevronDown className="ml-1 h-4 w-4 text-gray-500" />
            </button>
            {showSortDropdown && (
              <div role="listbox" aria-label="Alphabetical sort" className="absolute left-0 z-20 mt-2 w-40 rounded-lg border border-[#e6e6e6] bg-white shadow">
                {([
                  { value: 'none', label: 'No Sort' },
                  { value: 'asc', label: 'Ascending' },
                  { value: 'desc', label: 'Descending' },
                ] as const).map(option => (
                  <button
                    key={option.value}
                    type="button"
                    role="option"
                    aria-selected={alphabeticalSort === option.value}
                    onClick={() => {
                      setAlphabeticalSort(option.value);
                      setPage(1);
                      setShowSortDropdown(false);
                    }}
                    className={`w-full px-4 py-2 text-left text-sm first:rounded-t-lg last:rounded-b-lg hover:bg-gray-100 ${
                      alphabeticalSort === option.value ? 'font-semibold text-[#0a61d7]' : 'text-gray-700'
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* View Toggle - Desktop Only */}
          <div className="hidden items-center gap-1 rounded-lg bg-gray-100 p-1 @4xl/main:ml-auto md:flex">
            <button
              onClick={() => { setPage(1); setViewMode('grid'); }}
              className={`rounded-md p-2 transition-colors ${
                viewMode === 'grid' 
                  ? 'bg-white text-[#0a61d7] shadow-sm' 
                  : 'text-gray-500 hover:text-gray-700'
              }`}
              title={tTable('gridView')}
            >
              <Grid3X3 className="w-4 h-4" />
            </button>
            <button
              onClick={() => { setPage(1); setViewMode('list'); }}
              className={`rounded-md p-2 transition-colors ${
                viewMode === 'list' 
                  ? 'bg-white text-[#0a61d7] shadow-sm' 
                  : 'text-gray-500 hover:text-gray-700'
              }`}
              title={tTable('listView')}
            >
              <List className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => { setPage(1); setViewMode('sku'); }}
              className={`rounded-md p-2 transition-colors ${viewMode === 'sku' ? 'bg-white text-[#0a61d7] shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
              title="SKU Table View"
              aria-label="SKU Table View"
              aria-pressed={viewMode === 'sku'}
            >
              <Columns4 className="h-4 w-4" />
            </button>
          </div>

        </div>
      </div>

      {/* Unified catalog notices: completion first, then stock alerts. */}
      {(() => {
        const filteredProductIds = new Set(filteredProducts.map((product) => product.productId));
        const visibleOriginalProducts = products.filter((product) => filteredProductIds.has(product.productId));
        const missingDataCount = visibleOriginalProducts.filter((product) =>
          product.status !== 'Published' &&
          !getProductCompletion(product, undefined, userCurrency, CATALOG_COMPLETION_OPTIONS).isComplete,
        ).length;
        const stockCounts = visibleOriginalProducts.reduce(
          (counts, product) => {
            const legacyVariants = (product as Product & { legacyVariants?: Array<{ stockQuantity?: number; lowStockThreshold?: number }> }).legacyVariants ?? [];
            const variants = product.variantOptions ?? [];
            const totalStock = variants.reduce((sum, variant) => sum + Number(variant.stockQuantity ?? 0), 0) +
              legacyVariants.reduce((sum, variant) => sum + Number(variant.stockQuantity ?? 0), 0);
            const threshold = Math.max(
              0,
              ...variants.map((variant) => Number(variant.lowStockThreshold ?? 0)),
              ...legacyVariants.map((variant) => Number(variant.lowStockThreshold ?? 0)),
            );
            if (totalStock === 0) counts.out += 1;
            else if (threshold > 0 && totalStock <= threshold) counts.low += 1;
            return counts;
          },
          { low: 0, out: 0 },
        );
        if (!missingDataCount && !stockCounts.low && !stockCounts.out) return null;
        return (
          <div className="mb-3 space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3">
            {missingDataCount > 0 && (
              <p className="flex items-start gap-2 text-sm text-amber-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  <strong>{tShared('missing.dataCompletion')}</strong>{' '}
                  {missingDataCount === 1
                    ? tShared('missing.productsIncomplete', { count: missingDataCount })
                    : tShared('missing.productsIncompletePlural', { count: missingDataCount })}
                </span>
              </p>
            )}
            {stockCounts.low > 0 && (
              <p className="flex items-start gap-2 text-sm text-orange-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{tCards(stockCounts.low === 1 ? 'lowStockAlert' : 'lowStockAlertPlural', { count: stockCounts.low })}</span>
              </p>
            )}
            {stockCounts.out > 0 && (
              <p className="flex items-start gap-2 text-sm text-red-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{tCards(stockCounts.out === 1 ? 'outOfStockAlert' : 'outOfStockAlertPlural', { count: stockCounts.out })}</span>
              </p>
            )}
          </div>
        );
      })()}

      {/* Bulk Action Bar */}
      {selectedProducts.length > 0 && (() => {
        const selState = getSelectionState();

        return (
        <div className="bg-white border border-[#e6e6e6] border-l-4 border-l-green-500 rounded-lg p-3 md:p-4 mb-2 shadow-sm">
          {/* Mobile Layout */}
          <div className="md:hidden space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-green-700">
                {selectedProducts.length}{' '}
                {selectedProducts.length === 1
                  ? tTable('selection.oneProductSelected')
                  : tTable('selection.multipleProductsSelected')}
              </span>
            </div>
            {pickerMode ? (
              <>
                <div className="text-gray-600 text-xs font-semibold leading-relaxed">
                  {tTable('selection.confirmSelectionToContinue')}
                </div>
                <button
                  type="button"
                  onClick={handleConfirmPickerSelection}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#0a61d7] px-4 py-2 text-sm font-semibold text-white hover:bg-[#084ba6]"
                >
                  {pickerConfirmLabel}
                </button>
              </>
            ) : (
              <>
            <div className="text-gray-600 text-xs font-semibold leading-relaxed">
              {getBulkSelectionMessage(selState)}
            </div>
            <div className="flex gap-2">
              {(() => {
                const buttonElements = [];
                
                if (selState.canPublish && !selState.canUnpublish) {
                  // Only draft/inactive products - show publish and remove
                  buttonElements.push(
                    <button
                      key="publish"
                      onClick={() => {
                        if (selectedProducts.length === 1) {
                          // Single product - show preview modal
                          const product = tableRows.find(p => selectedProducts.includes(String(p.id)));
                          if (product) {
                            handleOpenPublishModal(product);
                          }
                        } else {
                          // Multiple products - show bulk publish modal with smart filtering
                          setShowPublishModal(true);
                        }
                      }}
                      className="flex-1 flex items-center justify-center gap-2 px-4 py-2 bg-green-600 text-white font-semibold text-sm rounded-lg hover:bg-green-700 transition-colors"
                    >
                      <Zap className="w-4 h-4 text-white" />
                      {tTable('bulkActions.publish')}
                    </button>
                  );
                } else if (selState.canUnpublish && !selState.canPublish) {
                  // Only published products - show unpublish and remove
                  buttonElements.push(
                    <button
                      key="unpublish"
                      onClick={handleBulkUnpublish}
                      className="flex-1 flex items-center justify-center gap-2 px-4 py-2 bg-orange-600 text-white font-semibold text-sm rounded-lg hover:bg-orange-700 transition-colors"
                    >
                      <EyeOff className="w-4 h-4 text-white" />
                      {tTable('bulkActions.unpublish')}
                    </button>
                  );
                }
                
                // Always show remove button
                buttonElements.push(
                  <button
                    key="remove"
                    onClick={() => handleBulkRemove()}
                    className="flex-1 flex items-center justify-center gap-2 px-4 py-2 bg-red-600 text-white font-semibold text-sm rounded-lg hover:bg-red-700 transition-colors"
                  >
                    <Trash className="w-4 h-4 text-white" />
                    {tTable('bulkActions.remove')}
                  </button>
                );
                
                return buttonElements;
              })()}
            </div>
              </>
            )}
          </div>
          
          {/* Desktop Layout */}
          <div className="hidden md:flex items-center justify-between">
            <span className="text-sm font-semibold text-green-700">
              {selectedProducts.length}{' '}
              {selectedProducts.length === 1
                ? tTable('selection.oneProductSelected')
                : tTable('selection.multipleProductsSelected')}
            </span>
            {pickerMode ? (
              <div className="flex items-center gap-4">
                <span className="text-gray-600 text-xs md:text-sm font-semibold">
                  {tTable('selection.confirmSelectionToContinue')}
                </span>
                <button
                  type="button"
                  onClick={handleConfirmPickerSelection}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#0a61d7] px-4 py-2 text-sm font-semibold text-white hover:bg-[#084ba6]"
                >
                  {pickerConfirmLabel}
                </button>
              </div>
            ) : (
            <div className="flex items-center gap-4">
              <span className="text-gray-600 text-xs md:text-sm font-semibold">
                {getBulkSelectionMessage(selState, true)}
              </span>
              <div className="flex gap-2">
                {(() => {
                  const buttonElements = [];
                  
                  if (selState.canPublish && !selState.canUnpublish) {
                    buttonElements.push(
                      <button
                        key="publish"
                        onClick={() => {
                          if (selectedProducts.length === 1) {
                            // Single product - show preview modal
                            const product = tableRows.find(p => selectedProducts.includes(String(p.id)));
                            if (product) {
                              handleOpenPublishModal(product);
                            }
                          } else {
                            // Multiple products - show bulk publish modal with smart filtering
                            setShowPublishModal(true);
                          }
                        }}
                        className="flex items-center gap-2 px-4 py-2 bg-green-600 text-white font-semibold text-sm rounded-lg hover:bg-green-700 transition-colors"
                      >
                        <Zap className="w-4 h-4 text-white" />
                        {tTable('bulkActions.publish')}
                      </button>
                    );
                  } else if (selState.canUnpublish && !selState.canPublish) {
                    buttonElements.push(
                      <button
                        key="unpublish"
                        onClick={handleBulkUnpublish}
                        className="flex items-center gap-2 px-4 py-2 bg-orange-600 text-white font-semibold text-sm rounded-lg hover:bg-orange-700 transition-colors"
                      >
                        <EyeOff className="w-4 h-4 text-white" />
                        {tTable('bulkActions.unpublish')}
                      </button>
                    );
                  }
                  
                  // Always show remove button
                  buttonElements.push(
                    <button
                      key="remove"
                      onClick={() => handleBulkRemove()}
                      className="flex items-center gap-2 px-4 py-2 bg-red-600 text-white font-semibold text-sm rounded-lg hover:bg-red-700 transition-colors"
                    >
                      <Trash className="w-4 h-4 text-white" />
                      {tTable('bulkActions.remove')}
                    </button>
                  );
                  
                  return buttonElements;
                })()}
              </div>
            </div>
            )}
          </div>
        </div>
        );
      })()}

      {viewMode === 'sku' && (
        <div className="overflow-x-auto hidden md:block rounded-lg bg-white">
          <table className="w-full min-w-max text-xs text-gray-900">
            <thead className="bg-gray-100 text-gray-500 whitespace-nowrap text-left text-xs uppercase font-normal">
              <tr>
                <th className="px-4 py-3 font-normal">Product Name</th>
                <th className="px-4 py-3 font-normal">Variants</th>
                <th className="px-4 py-3 font-normal">SKU</th>
                <th className="px-4 py-3 font-normal">Selling Price</th>
                <th className="px-4 py-3 font-normal">Purchase Price</th>
                {Array.from({ length: skuStockColumns }, (_, index) => (
                  <React.Fragment key={index}>
                    <th className="px-4 py-3 font-normal">{`MOQ ${index + 1}`}</th>
                    <th className="px-4 py-3 font-normal">{index ? `Stock Type ${index + 1}` : 'Stock Type'}</th>
                    <th className="px-4 py-3 font-normal">{index ? `Stock Quantity ${index + 1}` : 'Stock Quantity'}</th>
                  </React.Fragment>
                ))}
                <th className="px-4 py-3 font-normal">Low Stock Threshold</th>
                <th className="px-4 py-3 font-normal">Status</th>
                <th className="px-4 py-3 font-normal">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {pagedSkuRows.map(({ product, variant }, index) => {
                const levels = product.stockLevels?.length ? product.stockLevels : [{ name: 'Pieces', piecesPerUnit: 1 }];
                return (
                  <tr key={variant.id ?? `${product.productId}-${variant.sku ?? index}`} className="border-b border-gray-100 transition-colors hover:bg-gray-50">
                    <td className="px-4 py-3 font-normal">{product.name}</td>
                    <td className="px-4 py-3 font-normal">{formatSkuVariants(variant)}</td>
                    <td className="px-4 py-3 font-normal">{variant.sku || '—'}</td>
                    <td className="px-4 py-3 font-normal">{skuPrice(variant.sellingPrice, product.sellingPriceUnit, levels)}</td>
                    <td className="px-4 py-3 font-normal">{skuPrice(variant.purchasePrice, product.purchasePriceUnit, levels)}</td>
                    {Array.from({ length: skuStockColumns }, (_, levelIndex) => {
                      const level = levels[levelIndex];
                      return (
                        <React.Fragment key={levelIndex}>
                          <td className="px-4 py-3 font-normal">{level ? skuLevelMoq(variant, level, levelIndex) : ''}</td>
                          <td className="px-4 py-3 font-normal">{level?.name ?? ''}</td>
                          <td className="px-4 py-3 font-normal">{level ? variant.stockQuantity / (level.piecesPerUnit > 0 ? level.piecesPerUnit : 1) : ''}</td>
                        </React.Fragment>
                      );
                    })}
                    <td className="px-4 py-3 font-normal">{variant.lowStockThreshold}</td>
                    <td className="px-4 py-3 font-normal">
                      <span className={`inline-block rounded-full px-2 py-1 text-xs font-medium ${
                        variant.stockStatus === 'Out of Stock'
                          ? 'bg-red-100 text-red-600'
                          : variant.stockStatus === 'Low Stock'
                            ? 'bg-orange-100 text-orange-600'
                            : 'bg-green-100 text-green-600'
                      }`}>
                        {translateStockStatus(variant.stockStatus)}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-normal">
                      <button type="button" onClick={() => router.push(`/products/list/edit/${product.productId}`)} title="Edit SKU" aria-label={`Edit ${variant.sku || product.name}`} className="rounded-md p-2 text-gray-600 hover:bg-blue-50 hover:text-[#0a61d7]"><Edit className="h-4 w-4" /></button>
                    </td>
                  </tr>
                );
              })}
              {pagedSkuRows.length === 0 && <tr><td colSpan={9 + skuStockColumns * 3} className="px-4 py-8 text-center text-gray-500">No SKUs found.</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {/* Products Table - Desktop List View */}
       {viewMode === 'list' && (
         <div className="overflow-x-auto hidden md:block rounded-lg">
          <table className="w-full">
            <thead>
              <tr className="bg-gray-100 text-gray-500 whitespace-nowrap">
                 <th className="text-left py-3 px-4 font-medium text-xs uppercase">
                   <button
                     onClick={handleSelectAll}
                     className={`w-4 h-4 border-2 rounded transition-all duration-200 flex items-center justify-center ${
                       allFilteredSelected
                         ? 'bg-green-500 border-green-500'
                         : 'bg-white border-gray-300 hover:border-green-400'
                     }`}
                   >
                     {allFilteredSelected && (
                       <svg className="w-3 h-3 text-white" fill="currentColor" viewBox="0 0 20 20">
                         <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                       </svg>
                     )}
                   </button>
                 </th>
                 <th className="text-left py-3 px-4 font-medium text-xs uppercase">{tShared('columns.productName')}</th>
                 <th className="text-left py-3 px-4 font-medium text-xs uppercase">{tShared('columns.type')}</th>
                 <th className="text-left py-3 px-4 font-medium text-xs uppercase">{tShared('columns.brand')}</th>
                 <th className="text-left py-3 px-4 font-medium text-xs uppercase">{tShared('columns.stock')}</th>
                 <th className="text-left py-3 px-4 font-medium text-xs uppercase">{tShared('columns.sellingPrice')}</th>
                 <th className="text-left py-3 px-4 font-medium text-xs uppercase">{tShared('columns.status')}</th>
                 <th className="text-left py-3 px-4 font-medium text-xs uppercase">{tShared('columns.lastUpdated')}</th>
                 <th className="text-center py-3 px-4 font-medium text-xs uppercase">{tShared('actions')}</th>
              </tr>
            </thead>
            <tbody className="text-xs whitespace-nowrap">
              {filteredProducts.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-12 text-center text-gray-500">
                    <div className="flex flex-col items-center gap-2">
                      <Package className="w-12 h-12 text-gray-400" />
                      <p className="text-sm">{tTable('noProducts')}</p>
                    </div>
                  </td>
                </tr>
              ) : (
              pagedProducts.map((product) => {
              // Get the original product data to check for missing data
              const originalProduct = products.find(p => p.productId === product.productId);
              const completion = originalProduct ? getProductCompletion(originalProduct, undefined, userCurrency, CATALOG_COMPLETION_OPTIONS) : null;
              const hasIncompleteData = completion ? !completion.isComplete : false;
              const hasMissingVariants = productHasMissingVariants(
                originalProduct,
                userCurrency,
                completion,
              );
              
              return (
                <tr 
                  key={product.id} 
                  className={`border-b border-[#e6e6e6] transition cursor-pointer ${
                    selectedProducts.includes(String(product.id)) 
                      ? 'bg-blue-50' 
                      : hasIncompleteData
                      ? 'bg-amber-50' // Highlight incomplete rows with amber background
                      : 'hover:bg-gray-50'
                  }`}
                  onClick={(e) => handleRowClick(String(product.id), e)}
                >
                <td className="py-3 px-4 text-xs">
                  <button
                    onClick={() => handleProductSelect(String(product.id))}
                    className={`w-4 h-4 border-2 rounded transition-all duration-200 flex items-center justify-center ${
                      selectedProducts.includes(String(product.id))
                        ? 'bg-green-500 border-green-500'
                        : 'bg-white border-gray-300 hover:border-green-400'
                    }`}
                  >
                    {selectedProducts.includes(String(product.id)) && (
                      <svg className="w-3 h-3 text-white" fill="currentColor" viewBox="0 0 20 20">
                        <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                      </svg>
                    )}
                  </button>
                </td>
                 <td className="max-w-20 py-3 px-4 text-xs text-gray-900 font-medium truncate">
                   {String(product.name).trim() ? (
                     product.name
                   ) : (
                     <span className="text-red-600 font-bold">{tShared('missing.productName')}</span>
                   )}
                   <div className="text-gray-500 text-[11px] font-normal truncate">{product.productId}</div>
                 </td>
                 <td className="truncate py-3 px-4 text-xs text-gray-700">
                  {String(product.productType).trim() ? (
                     translateCategory(product.productType)
                   ) : (
                     <span className="text-red-600 font-bold">{tShared('missing.type')}</span>
                   )}
                 </td>
                 <td className="max-w-20 truncate py-3 px-4 text-xs text-gray-700">
                   {String(product.brand).trim() ? (
                     product.brand
                   ) : (
                     <span className="text-red-600 font-bold">{tShared('missing.brand')}</span>
                   )}
                 </td>
                 <td className="py-3 px-4 text-xs">
                   <div className="flex items-center gap-2">
                     <span className="text-black">
                       {(() => {
                         const productStock = getProductTotalStock(product.variantOptions || []);
                         return productStock.totalStock;
                       })()}
                     </span>
                     {(() => {
                       const productStock = getProductTotalStock(product.variantOptions || []);
                       const totalStock = productStock.totalStock;
                       const totalLowStockThreshold = productStock.lowStockThreshold;
                       
                       if (totalStock === 0) {
                         return (
                           <span className="px-2 py-1 rounded-full text-xs font-medium bg-red-100 text-red-600">
                             {translateStockStatus('out')}
                           </span>
                         );
                       }
                       if (totalLowStockThreshold > 0 && totalStock <= totalLowStockThreshold) {
                         return (
                           <span className="px-2 py-1 rounded-full text-xs font-medium bg-orange-100 text-orange-600">
                             {translateStockStatus('low')}
                           </span>
                         );
                       }
                       return null;
                     })()}
                   </div>
                 </td>
                <td className="py-3 px-4 text-xs">
                  <div className="flex flex-col gap-1">
                    {originalProduct?.offerBadge && (
                      <>
                        {originalProduct.offerBadge === 'All Offers' ? (
                          <div className="flex items-center gap-1">
                            {/* Show fixed discount amount if available, otherwise calculate percentage */}
                            <span className="px-2 py-0.5 rounded-md text-xs font-semibold bg-red-50 text-red-600 border border-red-200">
                              {getDiscountBadgeLabel(originalProduct) ?? tTable('offers.discount')}
                            </span>
                            {/* Show promotion details if available */}
                            {originalProduct.promotionDetails && (
                              <span className="flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-semibold bg-purple-50 text-purple-600 border border-purple-200">
                                <Gift className="w-4 h-4" />
                                {getPromotionLabel(originalProduct.promotionDetails.minQuantity, originalProduct.promotionDetails.freeQuantity)}
                              </span>
                            )}
                          </div>
                        ) : originalProduct.offerBadge === 'Discount' ? (
                          <span className="px-2 py-0.5 rounded-md text-xs font-semibold w-fit bg-red-50 text-red-600 border border-red-200">
                            {getDiscountBadgeLabel(originalProduct) ?? tTable('offers.discount')}
                          </span>
                        ) : originalProduct.offerBadge === 'Promotion' ? (
                          <span className="px-2 py-0.5 rounded-md text-xs font-semibold w-fit bg-purple-50 text-purple-600 border border-purple-200">
                            {originalProduct.promotionDetails 
                              ? getPromotionLabel(originalProduct.promotionDetails.minQuantity, originalProduct.promotionDetails.freeQuantity)
                              : tTable('offers.promotion')
                            }
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded text-xs font-medium w-fit bg-blue-100 text-blue-700">
                            {originalProduct.offerBadge}
                          </span>
                        )}
                      </>
                    )}
                    <div className="flex flex-col gap-1">
                      {/* Show original price with strikethrough if discount is applied */}
                      {(() => {
                        const originalPriceRange = getOriginalPriceRange(originalProduct);
                        if (originalPriceRange) {
                          // Check if any original price is higher than current price
                          const originalPrices: number[] = [];
                          const variantOptions = originalProduct?.variantOptions || [];
                          
                          variantOptions.forEach(option => {
                            if (option.originalSellingPrice && option.originalSellingPrice !== '') {
                              const price = parsePrice(String(option.originalSellingPrice), userCurrency);
                              if (price > 0) originalPrices.push(price);
                            }
                          });
                          
                          // Get current price (min if range, or single price)
                          const currentPriceStr = String(product.sellingPrice);
                          let currentPriceMin = 0;
                          if (currentPriceStr.includes('–') || currentPriceStr.includes('-')) {
                            const parts = currentPriceStr.split(/[–-]/).map(p => parsePrice(p.trim(), userCurrency));
                            currentPriceMin = Math.min(...parts);
                          } else {
                            currentPriceMin = parsePrice(currentPriceStr, userCurrency);
                          }
                          
                          const minOriginalPrice = Math.min(...originalPrices);
                          if (minOriginalPrice > currentPriceMin && minOriginalPrice > 0) {
                            return (
                              <span className="text-xs text-gray-400 line-through">
                                {originalPriceRange}
                              </span>
                            );
                          }
                        }
                        return null;
                      })()}
                      <span className="text-[#0a61d7] font-semibold">
                        {hasMissingVariants ? (
                          <span className="text-red-600 font-bold">{tShared('missing.variants')}</span>
                        ) : String(product.sellingPrice).trim() && String(product.sellingPrice) !== '0' && String(product.sellingPrice) !== 'Rp 0' && String(product.sellingPrice) !== '' ? (
                          product.sellingPrice.includes('–') || product.sellingPrice.includes('-') ? (
                            // Price range - display as is
                            product.sellingPrice
                          ) : (
                            // Single price - display as is (already formatted by profileToTableRow)
                            product.sellingPrice
                          )
                        ) : (
                          <span className="text-red-600 font-bold">{tShared('missing.sellingPrice')}</span>
                        )}
                      </span>
                    </div>
                  </div>
                </td>
                <td className="py-3 px-4 text-xs">
                  <div className="flex items-center gap-1.5">
                    <span className={`px-2 py-1 rounded-full text-xs font-medium ${statusBadge(product.status)}`}>
                      {translateStatus(String(product.status))}
                    </span>
                    {hasIncompleteData && completion && (
                      <span 
                        className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-800 border border-amber-200"
                        title={tCatalog('completion.missing', { fields: completion.missingFieldKeys.map(k => translateFieldName(k)).join(', ') })}
                      >
                        {completion.completionPercentage}%
                      </span>
                    )}
                  </div>
                </td>
                                    <td className="py-3 px-4 text-xs text-gray-700">{product.lastUpdated || tShared('notAvailable')}</td>
                <td className="py-3 px-4 text-xs text-center">
                  <div className="flex items-center justify-center gap-2">
                    {pickerMode ? (
                      <span className="text-[11px] text-gray-400">—</span>
                    ) : (
                      <>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        if (product.status === 'Published') handleView(product);
                        else handleEdit(product);
                      }}
                      className="inline-flex items-center justify-center rounded-lg p-2 hover:bg-gray-100 transition-colors focus:outline-none"
                      title={product.status === 'Published' ? tTable('viewProduct') : tTable('editProduct')}
                    >
                      <Edit className="w-4 h-4 text-gray-500" />
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDelete(product);
                      }}
                      className="inline-flex items-center justify-center rounded-lg p-2 hover:bg-red-100 transition-colors focus:outline-none"
                      title={tTable('deleteProduct')}
                    >
                      <Trash2 className="w-4 h-4 text-red-600" />
                    </button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
                );
            })
              )}
          </tbody>
         </table>
       </div>
       )}

       {/* Desktop Grid View */}
       {viewMode === 'grid' && (
         <>
           {filteredProducts.length === 0 ? (
             <div className="text-center py-12 text-gray-500">
               <Package className="w-12 h-12 mx-auto mb-4 text-gray-400" />
               <p className="text-sm">{tTable('noProducts')}</p>
             </div>
           ) : (
             <>
               {/* Select All for Grid View */}
               <div className="hidden md:flex items-center gap-2 mb-4">
                 <button
                   onClick={handleSelectAll}
                   className={`w-5 h-5 border-2 rounded transition-all duration-200 flex items-center justify-center ${
                     allFilteredSelected
                       ? 'bg-green-500 border-green-500'
                       : 'bg-white border-gray-300 hover:border-green-400'
                   }`}
                 >
                   {allFilteredSelected && (
                     <svg className="w-3 h-3 text-white" fill="currentColor" viewBox="0 0 20 20">
                       <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                     </svg>
                   )}
                 </button>
                 <span className="text-sm font-medium text-gray-700">
                   {tTable('selection.selectAllCount', { count: filteredProducts.length })}
                 </span>
               </div>
               
               <div
                 ref={desktopGridRef}
                 className="hidden gap-4 md:grid md:grid-cols-[repeat(auto-fill,minmax(max(12.5rem,calc((100%-3rem)/4)),1fr))]"
               >
               {pagedProducts.map((product) => {
             // Get the original product data to check for missing data and offers
             const originalProduct = products.find(p => p.productId === product.productId);
             const completion = originalProduct ? getProductCompletion(originalProduct, undefined, userCurrency, CATALOG_COMPLETION_OPTIONS) : null;
             const hasIncompleteData = completion ? !completion.isComplete : false;
             const hasMissingVariants = productHasMissingVariants(
               originalProduct,
               userCurrency,
               completion,
             );
             
             return (
               <div 
                 key={product.id} 
                 className={`rounded-lg border border-[#e6e6e6] p-4 relative cursor-pointer transition ${
                   selectedProducts.includes(String(product.id)) 
                     ? 'bg-blue-50' 
                     : hasIncompleteData
                     ? 'bg-amber-50' // Highlight incomplete cards with amber background
                     : 'bg-white hover:bg-gray-50'
                 }`}
                 onClick={() => handleProductSelect(String(product.id))}
               >
               {/* Checkbox - Top Right Corner */}
               <div className="absolute top-3 right-3 z-10">
                 <button
                   onClick={(e) => {
                     e.stopPropagation();
                     handleProductSelect(String(product.id));
                   }}
                   className={`w-5 h-5 border-2 rounded transition-all duration-200 flex items-center justify-center ${
                     selectedProducts.includes(String(product.id))
                       ? 'bg-green-500 border-green-500'
                       : 'bg-white border-gray-300 hover:border-green-400'
                   }`}
                 >
                   {selectedProducts.includes(String(product.id)) && (
                     <svg className="w-3 h-3 text-white" fill="currentColor" viewBox="0 0 20 20">
                       <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                     </svg>
                   )}
                 </button>
               </div>
               
               {/* Product Image */}
               <div className="w-full h-40 bg-gray-100 rounded-lg mb-3 flex items-center justify-center overflow-hidden relative">
                 {originalProduct && originalProduct.images && originalProduct.images.length > 0 ? (
                   <img 
                     src={originalProduct.images[0]} 
                     alt={product.name || tTable('productImageAlt')}
                     className="w-full h-full object-cover rounded-lg"
                     onError={(e) => {
                       // Fallback to placeholder if image fails to load
                       const target = e.target as HTMLImageElement;
                       target.style.display = 'none';
                       const placeholder = target.nextElementSibling as HTMLElement;
                       if (placeholder) placeholder.style.display = 'flex';
                     }}
                   />
                 ) : null}
                 <div 
                   className="text-gray-400 text-sm items-center justify-center w-full h-full"
                   style={{ display: originalProduct && originalProduct.images && originalProduct.images.length > 0 ? 'none' : 'flex' }}
                 >
                   {tTable('productImage')}
                 </div>
                 {/* Offer Badge on Image */}
                 {originalProduct?.offerBadge && (
                   <div className="absolute top-2 left-2">
                     {originalProduct.offerBadge === 'All Offers' ? (
                       <div className="flex items-center gap-1">
                         {/* Prefer explicit percentage; otherwise show fixed amount or calculated percent */}
                         <span className="px-2 py-0.5 rounded-md text-xs font-semibold shadow-md bg-red-50 text-red-600 border border-red-200">
                           {getDiscountBadgeLabel(originalProduct) ?? tTable('offers.discount')}
                         </span>
                         {/* Show promotion details if available */}
                         {originalProduct.promotionDetails && (
                           <span className="flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-semibold shadow-md bg-purple-50 text-purple-600 border border-purple-200">
                             <Gift className="w-4 h-4" />
                             {getPromotionLabel(originalProduct.promotionDetails.minQuantity, originalProduct.promotionDetails.freeQuantity)}
                           </span>
                         )}
                       </div>
                     ) : originalProduct.offerBadge === 'Discount' ? (
                       <span className="px-2 py-0.5 rounded-md text-xs font-semibold shadow-md bg-red-50 text-red-600 border border-red-200">
                         {getDiscountBadgeLabel(originalProduct) ?? tTable('offers.discount')}
                       </span>
                     ) : originalProduct.offerBadge === 'Promotion' ? (
                       <span className="px-2 py-0.5 rounded-md text-xs font-semibold shadow-md bg-purple-50 text-purple-600 border border-purple-200">
                         {originalProduct.promotionDetails 
                           ? getPromotionLabel(originalProduct.promotionDetails.minQuantity, originalProduct.promotionDetails.freeQuantity)
                           : tTable('offers.promotion')
                         }
                       </span>
                     ) : (
                       <span className="px-2 py-0.5 rounded text-xs font-semibold shadow-md bg-blue-500 text-white">
                         {originalProduct.offerBadge}
                       </span>
                     )}
                   </div>
                 )}
               </div>
               
               {/* Product Info */}
               <div className="space-y-3">
                 <h3 className="font-medium text-sm text-gray-900 truncate">
                   {String(product.name).trim() ? (
                     product.name
                   ) : (
                     <span className="text-red-600 font-bold">{tShared('missing.productName')}</span>
                   )}
                 </h3>
                 <p className="text-xs text-gray-500">
                   {String(product.productType).trim() ? (
                    translateCategory(product.productType)
                   ) : (
                     <span className="text-red-600 font-bold">{tShared('missing.type')}</span>
                   )}
                 </p>
                 <p className="text-xs text-gray-500">
                   {String(product.brand).trim() ? (
                     product.brand
                   ) : (
                     <span className="text-red-600 font-bold">{tShared('missing.brand')}</span>
                   )}
                 </p>
                 
                 {/* Stock Status */}
                 <div className="flex items-center gap-2">
                   <span className="text-sm font-medium text-gray-900">
                     {tTable('stockLabel')}{' '}
                     {(() => {
                       const productStock = getProductTotalStock(product.variantOptions || []);
                       return productStock.totalStock;
                     })()}
                   </span>
                   {(() => {
                     const productStock = getProductTotalStock(product.variantOptions || []);
                     const totalStock = productStock.totalStock;
                     const totalLowStockThreshold = productStock.lowStockThreshold;
                     
                     if (totalStock === 0) {
                       return (
                         <span className="px-2 py-1 rounded-full text-xs font-medium bg-red-100 text-red-600">
                           {translateStockStatus('out')}
                         </span>
                       );
                     }
                     if (totalLowStockThreshold > 0 && totalStock <= totalLowStockThreshold) {
                       return (
                         <span className="px-2 py-1 rounded-full text-xs font-medium bg-orange-100 text-orange-600">
                           {translateStockStatus('low')}
                         </span>
                       );
                     }
                     return null;
                   })()}
                 </div>
                 
                 {/* Price */}
                 <div className="flex flex-col gap-1">
                   {/* Show original price with strikethrough if discount is applied */}
                   {(() => {
                     const originalPriceRange = getOriginalPriceRange(originalProduct);
                     if (originalPriceRange) {
                       // Check if any original price is higher than current price
                       const originalPrices: number[] = [];
                       const variantOptions = originalProduct?.variantOptions || [];
                       
                       variantOptions.forEach(option => {
                         if (option.originalSellingPrice && option.originalSellingPrice !== '') {
                           const price = parsePrice(String(option.originalSellingPrice), userCurrency);
                           if (price > 0) originalPrices.push(price);
                         }
                       });
                       
                       // Get current price (min if range, or single price)
                       const currentPriceStr = String(product.sellingPrice);
                       let currentPriceMin = 0;
                       if (currentPriceStr.includes('–') || currentPriceStr.includes('-')) {
                         const parts = currentPriceStr.split(/[–-]/).map(p => parsePrice(p.trim(), userCurrency));
                         currentPriceMin = Math.min(...parts);
                       } else {
                         currentPriceMin = parsePrice(currentPriceStr, userCurrency);
                       }
                       
                       const minOriginalPrice = Math.min(...originalPrices);
                       if (minOriginalPrice > currentPriceMin && minOriginalPrice > 0) {
                         return (
                           <span className="text-xs text-gray-400 line-through">
                             {originalPriceRange}
                           </span>
                         );
                       }
                     }
                     return null;
                   })()}
                   <div className="text-sm font-semibold text-[#0a61d7]">
                     {hasMissingVariants ? (
                       <span className="text-red-600 font-bold">{tShared('missing.variants')}</span>
                     ) : String(product.sellingPrice).trim() && String(product.sellingPrice) !== '0' && String(product.sellingPrice) !== 'Rp 0' && String(product.sellingPrice) !== '' ? (
                       product.sellingPrice.includes('–') || product.sellingPrice.includes('-') ? (
                         // Price range - display as is
                         product.sellingPrice
                       ) : (
                         // Single price - display as is (already formatted by profileToTableRow)
                         product.sellingPrice
                       )
                     ) : (
                       <span className="text-red-600 font-bold">{tShared('missing.sellingPrice')}</span>
                     )}
                   </div>
                 </div>
                 
                 {/* Package Information */}
                 <div className="text-xs text-gray-500 mt-1">
                   <div className="flex items-center gap-1">
                     <span>{tTable('perPackage', { packageType: product.packageType || 'Piece' })}</span>
                     <span className="font-medium text-gray-700">
                       {product.sellingPrice.includes('–') || product.sellingPrice.includes('-') ? (
                         // Price range - display as is
                         product.sellingPrice
                       ) : (
                         // Single price - display as is (already formatted by profileToTableRow)
                         product.sellingPrice
                       )}
                     </span>
                   </div>
                   <div className="text-xs text-gray-400">
                     {tTable('piecesPerPackage', { count: product.piecesPerPackage ?? 1 })}
                   </div>
                 </div>
                 
                 {/* Status Badge */}
                 <div className="flex items-center justify-between">
                   <div className="flex items-center gap-1.5 flex-wrap">
                     <span className={`px-2 py-1 rounded-full text-xs font-medium ${statusBadge(product.status)}`}>
                       {translateStatus(String(product.status))}
                     </span>
                     {hasIncompleteData && completion && (
                       <span 
                         className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800 border border-amber-200"
                         title={tCatalog('completion.missing', { fields: completion.missingFieldKeys.map(k => translateFieldName(k)).join(', ') })}
                       >
                         {completion.completionPercentage}%
                       </span>
                     )}
                   </div>
                   
                   {/* Action Buttons */}
                   <div className="flex items-center gap-1">
                    {pickerMode ? (
                      <span className="text-[11px] text-gray-400">—</span>
                    ) : (
                      <>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        if (product.status === 'Published') handleView(product);
                        else handleEdit(product);
                      }}
                      className="p-1.5 rounded-lg hover:bg-gray-100 transition-colors focus:outline-none"
                      title={product.status === 'Published' ? tTable('viewProduct') : tTable('editProduct')}
                    >
                      <Edit className="w-4 h-4 text-gray-500" />
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDelete(product);
                      }}
                      className="p-1.5 rounded-lg hover:bg-red-100 transition-colors focus:outline-none"
                      title={tTable('deleteProduct')}
                    >
                      <Trash2 className="w-4 h-4 text-red-600" />
                    </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
              );
          })}
        </div>
        </>
        )}
        </>
      )}

      {/* Mobile Product Catalog View */}
       <div className="md:hidden">
         {filteredProducts.length === 0 ? (
           <div className="text-center py-12 text-gray-500">
             <Package className="w-12 h-12 mx-auto mb-4 text-gray-400" />
             <p className="text-sm">{tTable('noProducts')}</p>
           </div>
         ) : (
           <>
             {/* Select All for Mobile View */}
             <div className="flex items-center gap-2 mb-3">
               <button
                 onClick={handleSelectAll}
                 className={`w-4 h-4 border-2 rounded transition-all duration-200 flex items-center justify-center ${
                   allFilteredSelected
                     ? 'bg-green-500 border-green-500'
                     : 'bg-white border-gray-300 hover:border-green-400'
                 }`}
               >
                 {allFilteredSelected && (
                   <svg className="w-2.5 h-2.5 text-white" fill="currentColor" viewBox="0 0 20 20">
                     <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                   </svg>
                 )}
               </button>
               <span className="text-sm font-medium text-gray-700">
                 {tTable('selection.selectAllCount', { count: filteredProducts.length })}
               </span>
             </div>
             
             <div ref={mobileGridRef} className="grid grid-cols-2 gap-3">
               {pagedProducts.map((product) => {
             // Get the original product data to check for missing data
             const originalProduct = products.find(p => p.productId === product.productId);
             const completion = originalProduct ? getProductCompletion(originalProduct, undefined, userCurrency, CATALOG_COMPLETION_OPTIONS) : null;
             const hasIncompleteData = completion ? !completion.isComplete : false;
             const hasMissingVariants = productHasMissingVariants(
               originalProduct,
               userCurrency,
               completion,
             );
             
             return (
               <div 
                 key={product.id} 
                 className={`rounded-lg border border-[#e6e6e6] p-3 relative cursor-pointer transition ${
                   selectedProducts.includes(String(product.id)) 
                     ? 'bg-blue-50' 
                     : hasIncompleteData
                     ? 'bg-amber-50' // Highlight incomplete cards with amber background
                     : 'bg-white hover:bg-gray-50'
                 }`}
                 onClick={() => handleProductSelect(String(product.id))}
               >
               {/* Checkbox - Top Right Corner */}
               <div className="absolute top-2 right-2 z-10">
                 <button
                   onClick={(e) => {
                     e.stopPropagation();
                     handleProductSelect(String(product.id));
                   }}
                   className={`w-4 h-4 border-2 rounded transition-all duration-200 flex items-center justify-center ${
                     selectedProducts.includes(String(product.id))
                       ? 'bg-green-500 border-green-500'
                       : 'bg-white border-gray-300 hover:border-green-400'
                   }`}
                 >
                   {selectedProducts.includes(String(product.id)) && (
                     <svg className="w-2.5 h-2.5 text-white" fill="currentColor" viewBox="0 0 20 20">
                       <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                     </svg>
                   )}
                 </button>
               </div>
               
               {/* Product Image */}
               <div className="w-full h-32 bg-gray-100 rounded-lg mb-3 flex items-center justify-center overflow-hidden relative">
                 {originalProduct && originalProduct.images && originalProduct.images.length > 0 ? (
                   <img 
                     src={originalProduct.images[0]} 
                     alt={product.name || tTable('productImageAlt')}
                     className="w-full h-full object-cover rounded-lg"
                     onError={(e) => {
                       // Fallback to placeholder if image fails to load
                       const target = e.target as HTMLImageElement;
                       target.style.display = 'none';
                       const placeholder = target.nextElementSibling as HTMLElement;
                       if (placeholder) placeholder.style.display = 'flex';
                     }}
                   />
                 ) : null}
                 <div 
                   className="text-gray-400 text-xs items-center justify-center w-full h-full"
                   style={{ display: originalProduct && originalProduct.images && originalProduct.images.length > 0 ? 'none' : 'flex' }}
                 >
                   {tTable('productImage')}
                 </div>
                 {/* Offer Badge on Image */}
                 {originalProduct?.offerBadge && (
                   <div className="absolute top-1 left-1">
                     {originalProduct.offerBadge === 'All Offers' ? (
                       <div className="flex flex-wrap gap-1">
                         {/* Show fixed discount amount if available, otherwise calculate percentage */}
                         <span className="px-2 py-0.5 rounded-md text-xs font-semibold shadow-md bg-red-50 text-red-600 border border-red-200">
                           {getCalculatedDiscountLabel(originalProduct, String(product.sellingPrice))}
                         </span>
                         {/* Show promotion details if available */}
                         {originalProduct.promotionDetails && (
                           <span className="flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-semibold shadow-md bg-purple-50 text-purple-600 border border-purple-200">
                             <Gift className="w-4 h-4" /> {getPromotionLabel(originalProduct.promotionDetails.minQuantity, originalProduct.promotionDetails.freeQuantity)}
                           </span>
                         )}
                       </div>
                     ) : originalProduct.offerBadge === 'Discount' ? (
                       <span className="px-2 py-0.5 rounded-md text-xs font-semibold shadow-md bg-red-50 text-red-600 border border-red-200">
                         {getCalculatedDiscountLabel(originalProduct, String(product.sellingPrice))}
                       </span>
                     ) : originalProduct.offerBadge === 'Promotion' ? (
                       <span className="px-2 py-0.5 rounded-md text-xs font-semibold shadow-md bg-purple-50 text-purple-600 border border-purple-200">
                         {originalProduct.promotionDetails 
                           ? getPromotionLabel(originalProduct.promotionDetails.minQuantity, originalProduct.promotionDetails.freeQuantity)
                           : tTable('offers.promotion')
                         }
                       </span>
                     ) : (
                       <span className="px-2 py-0.5 rounded text-xs font-semibold shadow-md bg-blue-500 text-white">
                         {originalProduct.offerBadge}
                       </span>
                     )}
                   </div>
                 )}
               </div>
               
               {/* Product Info */}
               <div className="space-y-2">
                 <h3 className="font-medium text-sm text-gray-900 truncate">
                   {String(product.name).trim() ? (
                     product.name
                   ) : (
                     <span className="text-red-600 font-bold">{tShared('missing.productName')}</span>
                   )}
                 </h3>
                 <p className="text-xs text-gray-500">
                  {String(product.productType).trim() ? (
                    translateCategory(product.productType)
                   ) : (
                     <span className="text-red-600 font-bold">{tShared('missing.type')}</span>
                   )}
                 </p>
                 <p className="text-xs text-gray-500">
                   {String(product.brand).trim() ? (
                     product.brand
                   ) : (
                     <span className="text-red-600 font-bold">{tShared('missing.brand')}</span>
                   )}
                 </p>
                 
                 {/* Stock Status */}
                 <div className="flex items-center gap-2">
                   <span className="text-sm font-medium text-gray-900">
                     {(() => {
                       const productStock = getProductTotalStock(product.variantOptions || []);
                       return productStock.totalStock;
                     })()}
                   </span>
                   {(() => {
                     const productStock = getProductTotalStock(product.variantOptions || []);
                     const totalStock = productStock.totalStock;
                     const totalLowStockThreshold = productStock.lowStockThreshold;
                     
                     if (totalStock === 0) {
                       return (
                         <span className="px-2 py-1 rounded-full text-xs font-medium bg-red-100 text-red-600">
                           {translateStockStatus('out')}
                         </span>
                       );
                     }
                     if (totalLowStockThreshold > 0 && totalStock <= totalLowStockThreshold) {
                       return (
                         <span className="px-2 py-1 rounded-full text-xs font-medium bg-orange-100 text-orange-600">
                           {translateStockStatus('low')}
                         </span>
                       );
                     }
                     return null;
                   })()}
                 </div>
                 
                 {/* Price */}
                 <div className="flex flex-col gap-1">
                   {/* Show original price with strikethrough if discount is applied */}
                   {(() => {
                     const originalPriceRange = getOriginalPriceRange(originalProduct);
                     if (originalPriceRange) {
                       // Check if any original price is higher than current price
                       const originalPrices: number[] = [];
                       const variantOptions = originalProduct?.variantOptions || [];
                       variantOptions.forEach(option => {
                         if (option.originalSellingPrice && option.originalSellingPrice !== '') {
                           const price = parsePrice(String(option.originalSellingPrice), userCurrency);
                           if (price > 0) originalPrices.push(price);
                         }
                       });
                       
                       // Get current price (min if range, or single price)
                       const currentPriceStr = String(product.sellingPrice);
                       let currentPriceMin = 0;
                       if (currentPriceStr.includes('–') || currentPriceStr.includes('-')) {
                         const parts = currentPriceStr.split(/[–-]/).map(p => parsePrice(p.trim(), userCurrency));
                         currentPriceMin = Math.min(...parts);
                       } else {
                         currentPriceMin = parsePrice(currentPriceStr, userCurrency);
                       }
                       
                       const minOriginalPrice = Math.min(...originalPrices);
                       if (minOriginalPrice > currentPriceMin && minOriginalPrice > 0) {
                         return (
                           <span className="text-xs text-gray-400 line-through">
                             {originalPriceRange}
                           </span>
                         );
                       }
                     }
                     return null;
                   })()}
                   <div className="text-sm font-semibold text-[#0a61d7]">
                     {hasMissingVariants ? (
                       <span className="text-red-600 font-bold">{tShared('missing.variants')}</span>
                     ) : String(product.sellingPrice).trim() && String(product.sellingPrice) !== '0' && String(product.sellingPrice) !== '' ? (
                       product.sellingPrice.includes('–') || product.sellingPrice.includes('-') ? (
                         // Price range - display as is
                         product.sellingPrice
                       ) : (
                         // Single price - display as is (already formatted by profileToTableRow)
                         product.sellingPrice
                       )
                     ) : (
                       <span className="text-red-600 font-bold">{tShared('missing.sellingPrice')}</span>
                     )}
                   </div>
                 </div>
                 
                 {/* Package Information */}
                 <div className="text-xs text-gray-500 mt-1">
                   <div className="flex items-center gap-1">
                     <span>{tTable('perPackage', { packageType: product.packageType || 'Piece' })}</span>
                     <span className="font-medium text-gray-700">
                       {product.sellingPrice.includes('–') || product.sellingPrice.includes('-') ? (
                         // Price range - display as is
                         product.sellingPrice
                       ) : (
                         // Single price - display as is (already formatted by profileToTableRow)
                         product.sellingPrice
                       )}
                     </span>
                   </div>
                   <div className="text-xs text-gray-400">
                     {tTable('piecesPerPackage', { count: product.piecesPerPackage ?? 1 })}
                   </div>
                 </div>
                 
                 {/* Status Badge */}
                 <div className="flex items-center justify-between">
                   <div className="flex items-center gap-1.5 flex-wrap">
                     <span className={`px-2 py-1 rounded-full text-xs font-medium ${statusBadge(product.status)}`}>
                       {translateStatus(String(product.status))}
                     </span>
                     {hasIncompleteData && completion && (
                       <span 
                         className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800 border border-amber-200"
                         title={tCatalog('completion.missing', { fields: completion.missingFieldKeys.map(k => translateFieldName(k)).join(', ') })}
                       >
                         {completion.completionPercentage}%
                       </span>
                     )}
                   </div>
                   
                   {/* Action Buttons */}
                   <div className="flex items-center gap-1">
                    {pickerMode ? (
                      <span className="text-[11px] text-gray-400">—</span>
                    ) : (
                      <>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        if (product.status === 'Published') handleView(product);
                        else handleEdit(product);
                      }}
                      className="p-1.5 rounded-lg hover:bg-gray-100 transition-colors focus:outline-none"
                      title={product.status === 'Published' ? tTable('viewProduct') : tTable('editProduct')}
                    >
                      <Edit className="w-4 h-4 text-gray-500" />
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDelete(product);
                      }}
                      className="p-1.5 rounded-lg hover:bg-red-100 transition-colors focus:outline-none"
                      title={tTable('deleteProduct')}
                    >
                      <Trash2 className="w-4 h-4 text-red-600" />
                    </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
              );
            })}
          </div>
          </>
        )}
      </div>

      {/* Pagination */}
      <div className="flex items-center justify-between mt-4">
        <div className="text-sm text-gray-500">
          {tShared('pagination.showing', { from: fromRow, to: toRow, total: totalRows })}
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setPage(Math.max(1, page - 1))}
            disabled={page === 1}
            aria-label={tShared('previousPage')}
            className="px-3 py-1 text-sm text-gray-500 hover:text-gray-700 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          
          <div className="flex items-center gap-1">
            {getVisiblePageNumbers(page, totalPages).map((pageNum) => (
              <button
                key={pageNum}
                onClick={() => setPage(pageNum)}
                className={`px-3 py-2 text-sm rounded-lg ${
                  page === pageNum
                    ? 'bg-[#0a61d7] text-white'
                    : 'text-gray-500 hover:text-gray-700 hover:bg-gray-100'
                }`}
              >
                {pageNum}
              </button>
            ))}
          </div>
          
          <button
            onClick={() => setPage(Math.min(totalPages, page + 1))}
            disabled={page === totalPages}
            aria-label={tShared('nextPage')}
            className="px-3 py-1 text-sm text-gray-500 hover:text-gray-700 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
      
      {/* Delete Confirmation Modal */}
      {showDeleteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
          <div className="bg-white rounded-lg border border-[#e6e6e6] p-4 w-full max-w-sm">
            <h2 className="text-lg font-bold mb-2 text-red-500">
              {isBulkDelete ? tShared('deleteModal.titleBulkProducts') : tShared('deleteModal.titleSingle')}
            </h2>

            {deleteError && (
              <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg flex items-center gap-2">
                <AlertCircle className="w-5 h-5 text-red-500" />
                <span className="text-red-700 text-sm">{deleteError}</span>
              </div>
            )}

            <p className="mb-4 text-gray-500">
              {isBulkDelete
                ? tShared('deleteModal.confirmBulkProductsCount', { count: selectedProducts.length })
                : tShared('deleteModal.confirmSingleProduct')}
            </p>
            <p className="mb-4 text-xs text-orange-600 bg-orange-50 p-2 rounded">
              {isBulkDelete ? tShared('deleteModal.noteBulkProducts') : tShared('deleteModal.noteSingleProduct')}
            </p>
            <div className="flex justify-end gap-2">
              <button
                className="px-4 py-2 rounded-lg bg-gray-200 text-gray-700 hover:bg-gray-300 transition-colors focus:outline-none focus:ring-2 focus:ring-gray-500"
                onClick={handleDeleteCancel}
                disabled={isDeleting}
              >
                {tShared('cancel')}
              </button>
              <button
                className="px-4 py-2 rounded-lg bg-red-600 text-white hover:bg-red-700 transition-colors focus:outline-none focus:ring-2 focus:ring-red-500 flex items-center gap-2 disabled:opacity-50"
                onClick={handleDeleteConfirm}
                disabled={isDeleting}
              >
                {isDeleting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    {tShared('deleting')}
                  </>
                ) : (
                  tShared('deleteModal.deleteButton')
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Unpublish Confirmation Modal */}
      {showUnpublishModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
          <div className="bg-white rounded-lg border border-[#e6e6e6] p-4 w-full max-w-sm">
            <h2 className="text-lg font-bold mb-2 text-orange-500">
              {isBulkUnpublish ? tShared('unpublishModal.titleBulkProducts') : tShared('unpublishModal.titleSingle')}
            </h2>
            <p className="mb-4 text-gray-500">
              {isBulkUnpublish
                ? tShared('unpublishModal.confirmBulkProductsCount', { count: selectedProducts.length })
                : tShared('unpublishModal.confirmSingleProduct')}
            </p>
            {isBulkUnpublish && (
              <p className="mb-4 text-xs text-orange-600 bg-orange-50 p-2 rounded">
                {tShared('unpublishModal.noteBulkProducts')}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                className="px-4 py-2 rounded-lg bg-gray-200 text-gray-700 hover:bg-gray-300"
                onClick={handleUnpublishCancel}
                disabled={isUnpublishing}
              >
                {tShared('cancel')}
              </button>
              <button
                className="px-4 py-2 rounded-lg bg-orange-600 text-white hover:bg-orange-700 flex items-center gap-2 disabled:opacity-50"
                onClick={handleUnpublishProducts}
                disabled={isUnpublishing}
              >
                {isUnpublishing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    {tShared('unpublishing')}
                  </>
                ) : (
                  tTable('bulkActions.unpublish')
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Product Marketplace Publication Preview Modal */}
      {showPublishModal && (
        <ProductMarketplacePubs
          product={productToPublish!}
          isOpen={showPublishModal}
          onClose={() => {
            setShowPublishModal(false);
            setProductToPublish(null);
          }}
          onPublish={handlePublishProduct}
          isBulkPublish={!productToPublish || selectedProducts.length > 1}
          selectedCount={productToPublish ? 1 : selectedProducts.length}
          selectedProducts={selectedProducts.map(id => tableRows.find(p => String(p.id) === id)).filter(Boolean) as ProductTableRow[]}
          allProducts={products}
          isProductComplete={isProductComplete}
        />
      )}
    </div>
  );
}
