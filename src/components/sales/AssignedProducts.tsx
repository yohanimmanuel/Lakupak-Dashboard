'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Search, Check, Grid, List, Package, X, Trash } from 'lucide-react';
import {
  SalesAgent,
  SalesAgentProductAssignment,
} from './TeamList';
import { useUserStore } from '@/store/userStore';
import { fetchGraphQL } from '@/lib/graphqlClient';
import { formatCurrency, getDefaultCurrency, parsePrice } from '@/utils/currencyUtils';
import { useSalesTranslations } from '@/hooks/useSalesTranslations';
import OfferPickerPagination, {
  usePagedSlice,
} from '@/components/offersincentivesdisc/OfferPickerPagination';

interface AssignedProductsProps {
  formData: Partial<SalesAgent>;
  onFormChange: (updates: Partial<SalesAgent>) => void;
  onTabCompletion: (tabId: 'products', isComplete: boolean) => void;
  mode: 'create' | 'edit';
}

type CatalogProduct = {
  productDbId: number;
  productId: string;
  name: string;
  brand?: string | null;
  productType?: string;
  status: string;
  images: string[];
  stockLevels?: Array<{ name: string; piecesPerUnit: number }>;
  variantOptions: Array<{
    id: number;
    variantName: string;
    sellingPrice: number | string;
    sku?: string | null;
  }>;
};

type FetchedProduct = {
  id: number;
  productId: string;
  name: string;
  brand?: string | null;
  productType?: string;
  status: string;
  images?: string[];
  stockLevels?: unknown;
  variantOptions?: Array<{
    id: number;
    variantName: string;
    sellingPrice?: number | string | null;
    sku?: string | null;
    isActive?: boolean;
  }>;
};

function normalizeStockLevels(
  raw: unknown,
): Array<{ name: string; piecesPerUnit: number }> {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      if (!item || typeof item !== 'object' || !('name' in item)) return null;
      const record = item as { name: unknown; piecesPerUnit?: unknown };
      const pieces = Number(record.piecesPerUnit ?? 1);
      return {
        name: String(record.name),
        piecesPerUnit: Number.isFinite(pieces) ? pieces : 1,
      };
    })
    .filter((x): x is { name: string; piecesPerUnit: number } => x !== null);
}

function GreenCheckbox({
  checked,
  disabled,
}: {
  checked: boolean;
  disabled?: boolean;
}) {
  return (
    <span
      className={`w-4 h-4 shrink-0 border-2 rounded transition-all flex items-center justify-center ${
        disabled ? 'opacity-50' : ''
      } ${
        checked ? 'bg-green-500 border-green-500' : 'bg-white border-gray-300'
      }`}
    >
      {checked && <Check className="w-3 h-3 text-white" />}
    </span>
  );
}

function ProductImageThumb({
  images,
  name,
  size = 'lg',
}: {
  images: string[];
  name: string;
  size?: 'lg' | 'sm';
}) {
  const src = images?.[0];
  const box =
    size === 'lg'
      ? 'w-full h-32 bg-gray-100 rounded-lg mb-3'
      : 'w-10 h-10 bg-gray-100 rounded shrink-0';
  if (src) {
    return (
      <div className={`${box} flex items-center justify-center overflow-hidden relative`}>
        <img
          src={src}
          alt={name}
          className="w-full h-full object-cover"
          onError={(e) => {
            const target = e.target as HTMLImageElement;
            target.style.display = 'none';
            const placeholder = target.nextElementSibling as HTMLElement | null;
            if (placeholder) placeholder.style.display = 'flex';
          }}
        />
        <div
          className="absolute inset-0 items-center justify-center text-gray-400"
          style={{ display: 'none' }}
        >
          <Package className={size === 'lg' ? 'w-10 h-10' : 'w-5 h-5'} />
        </div>
      </div>
    );
  }
  return (
    <div className={`${box} flex items-center justify-center`}>
      <Package
        className={
          size === 'lg' ? 'w-10 h-10 text-gray-300' : 'w-5 h-5 text-gray-300'
        }
      />
    </div>
  );
}

export default function AssignedProducts({
  formData,
  onFormChange,
  onTabCompletion,
  mode: _mode,
}: AssignedProductsProps) {
  const { tAssignedProducts } = useSalesTranslations();
  const user = useUserStore((s) => s.user);
  const currency = user?.currency || getDefaultCurrency();

  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [modalProduct, setModalProduct] = useState<CatalogProduct | null>(null);
  const [draftScope, setDraftScope] = useState<'entire' | 'specific'>('entire');
  const [draftVariantIds, setDraftVariantIds] = useState<number[]>([]);
  const [checkedIds, setCheckedIds] = useState<string[]>([]);

  const legacyMigratedRef = useRef(false);

  const assignments = formData.productAssignments ?? [];

  const selectedIds = useMemo(
    () => new Set(assignments.map((a) => a.productId)),
    [assignments],
  );

  const selectedProducts = useMemo(
    () =>
      assignments
        .map((sel) => {
          const product = products.find((p) => p.productId === sel.productId);
          return product ? { product, sel } : { product: null, sel };
        })
        .filter(Boolean) as Array<{
        product: CatalogProduct | null;
        sel: SalesAgentProductAssignment;
      }>,
    [assignments, products],
  );

  const selectionSummaryLabel = (sel: SalesAgentProductAssignment): string => {
    if (sel.variantScope === 'entire') {
      return tAssignedProducts('allVariants');
    }
    return tAssignedProducts('variantsSelected', {
      count: String(sel.variantOptionIds.length),
    });
  };

  const priceRangeLabel = (product: CatalogProduct): string => {
    const prices = (product.variantOptions || [])
      .map((v) => parsePrice(String(v.sellingPrice ?? ''), currency))
      .filter((n) => Number.isFinite(n) && n >= 0);
    if (prices.length === 0) return '—';
    const min = Math.min(...prices);
    const max = Math.max(...prices);
    if (min === max) return formatCurrency(min, currency);
    return `${formatCurrency(min, currency)} – ${formatCurrency(max, currency)}`;
  };

  const fetchProducts = useCallback(async () => {
    if (!user?.id) return;

    setLoading(true);
    try {
      const PRODUCTS_QUERY = `
        query GetProducts($userId: Int!, $page: Int, $limit: Int) {
          products(userId: $userId, page: $page, limit: $limit) {
            nodes {
              id
              productId
              name
              productType
              brand
              status
              images
              stockLevels
              variantOptions {
                id
                variantName
                sku
                sellingPrice
                isActive
              }
            }
            pagination {
              totalCount
            }
          }
        }
      `;

      const data = await fetchGraphQL<{
        products: { nodes: FetchedProduct[] };
      }>(PRODUCTS_QUERY, {
        userId: user.id,
        page: 1,
        limit: 1000,
      });

      const nodes: CatalogProduct[] = data.products.nodes
        .filter((p) => p.status === 'Published')
        .map((p) => ({
          productDbId: p.id,
          productId: p.productId,
          name: p.name,
          brand: p.brand,
          productType: p.productType,
          status: p.status,
          images: p.images ?? [],
          stockLevels: normalizeStockLevels(p.stockLevels),
          variantOptions: (p.variantOptions ?? [])
            .filter((v) => v.isActive !== false)
            .map((v) => ({
              id: v.id,
              variantName: v.variantName,
              sellingPrice: v.sellingPrice ?? 0,
              sku: v.sku,
            })),
        }));

      setProducts(nodes);
    } catch (error) {
      console.error('Error fetching products:', error);
      setProducts([]);
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    fetchProducts();
  }, [fetchProducts]);

  useEffect(() => {
    onTabCompletion('products', true);
  }, [onTabCompletion]);

  useEffect(() => {
    if (legacyMigratedRef.current) return;
    const hasAssignments = assignments.length > 0;
    const favorites = formData.favoriteProducts ?? [];
    if (!hasAssignments && favorites.length > 0) {
      legacyMigratedRef.current = true;
      onFormChange({
        productAssignments: favorites.map((fp) => ({
          productId: fp.productId,
          productDbId: fp.productDbId,
          variantScope: 'entire' as const,
          variantOptionIds: [],
          name: fp.name,
          productType: fp.productType,
          brand: fp.brand,
          images: fp.images,
        })),
      });
    }
  }, [
    assignments.length,
    formData.favoriteProducts,
    onFormChange,
  ]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.productId.toLowerCase().includes(q) ||
        (p.brand || '').toLowerCase().includes(q) ||
        p.variantOptions.some((v) =>
          String(v.sku ?? '')
            .toLowerCase()
            .includes(q),
        ),
    );
  }, [products, search]);

  useEffect(() => {
    setPage(1);
  }, [search, viewMode]);

  const { paged, total, totalPages, safePage, fromRow, toRow } = usePagedSlice(
    filteredProducts,
    page,
  );

  const filteredIds = useMemo(
    () => filteredProducts.map((product) => product.productId),
    [filteredProducts],
  );
  const allFilteredChecked =
    filteredIds.length > 0 && filteredIds.every((id) => checkedIds.includes(id));

  useEffect(() => {
    if (page !== safePage) setPage(safePage);
  }, [page, safePage]);

  const openModal = (product: CatalogProduct) => {
    const existing = assignments.find((s) => s.productId === product.productId);
    setModalProduct(product);
    if (existing) {
      setDraftScope(existing.variantScope);
      if (existing.variantScope === 'entire') {
        setDraftVariantIds(product.variantOptions.map((v) => v.id));
      } else {
        setDraftVariantIds([...existing.variantOptionIds]);
      }
    } else {
      setDraftScope('entire');
      setDraftVariantIds(product.variantOptions.map((v) => v.id));
    }
  };

  const selectEntire = () => {
    if (!modalProduct) return;
    setDraftScope('entire');
    setDraftVariantIds(modalProduct.variantOptions.map((v) => v.id));
  };

  const selectSpecific = () => {
    setDraftScope('specific');
    if (draftScope === 'entire') {
      setDraftVariantIds([]);
    }
  };

  const toggleVariant = (id: number) => {
    if (draftScope === 'entire') return;
    setDraftVariantIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const confirmModal = () => {
    if (!modalProduct) return;
    if (draftScope === 'specific' && draftVariantIds.length === 0) return;

    const nextAssignment: SalesAgentProductAssignment = {
      productId: modalProduct.productId,
      productDbId: modalProduct.productDbId,
      variantScope: draftScope,
      variantOptionIds:
        draftScope === 'entire' ? [] : [...draftVariantIds],
      name: modalProduct.name,
      productType: modalProduct.productType,
      brand: modalProduct.brand,
      images: modalProduct.images,
    };

    const idx = assignments.findIndex(
      (s) => s.productId === modalProduct.productId,
    );
    const next =
      idx >= 0
        ? assignments.map((s, i) => (i === idx ? nextAssignment : s))
        : [...assignments, nextAssignment];

    onFormChange({ productAssignments: next });
    setModalProduct(null);
  };

  const removeSelection = (productId: string) => {
    onFormChange({
      productAssignments: assignments.filter((s) => s.productId !== productId),
    });
  };

  const clearAll = () => {
    onFormChange({ productAssignments: [] });
    setCheckedIds([]);
  };

  const toggleChecked = (productId: string) => {
    setCheckedIds((prev) =>
      prev.includes(productId)
        ? prev.filter((id) => id !== productId)
        : [...prev, productId],
    );
  };

  const handleSelectAll = () => {
    if (allFilteredChecked) {
      setCheckedIds((prev) => prev.filter((id) => !filteredIds.includes(id)));
      return;
    }
    setCheckedIds((prev) => {
      const next = [...prev];
      filteredIds.forEach((id) => {
        if (!next.includes(id)) next.push(id);
      });
      return next;
    });
  };

  const assignChecked = () => {
    const targets = products.filter((product) => checkedIds.includes(product.productId));
    if (targets.length === 0) return;
    const next = [...assignments];
    targets.forEach((product) => {
      const assignment: SalesAgentProductAssignment = {
        productId: product.productId,
        productDbId: product.productDbId,
        variantScope: 'entire',
        variantOptionIds: [],
        name: product.name,
        productType: product.productType,
        brand: product.brand,
        images: product.images,
      };
      const idx = next.findIndex((row) => row.productId === product.productId);
      if (idx >= 0) next[idx] = assignment;
      else next.push(assignment);
    });
    onFormChange({ productAssignments: next });
    setCheckedIds([]);
  };

  const removeChecked = () => {
    onFormChange({
      productAssignments: assignments.filter((row) => !checkedIds.includes(row.productId)),
    });
    setCheckedIds([]);
  };

  const checkboxClass = (checked: boolean) =>
    `w-4 h-4 border-2 rounded transition-all duration-200 flex items-center justify-center ${
      checked
        ? 'bg-green-500 border-green-500'
        : 'bg-white border-gray-300 hover:border-green-400'
    }`;

  const canConfirm =
    draftScope === 'entire' || draftVariantIds.length > 0;
  const isEditingExisting =
    modalProduct != null && selectedIds.has(modalProduct.productId);

  const displayName = (sel: SalesAgentProductAssignment) =>
    sel.name ||
    products.find((p) => p.productId === sel.productId)?.name ||
  sel.productId;

  const displayImages = (sel: SalesAgentProductAssignment) =>
    sel.images ||
    products.find((p) => p.productId === sel.productId)?.images ||
    [];

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="text-center">
          <div className="w-8 h-8 border-4 border-[#0a61d7] border-t-transparent rounded-full animate-spin mx-auto mb-4" />
          <p className="text-gray-600">{tAssignedProducts('loading')}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-semibold text-gray-900 mb-1">
          {tAssignedProducts('title')}
        </h3>
        <p className="text-sm text-gray-500">{tAssignedProducts('subtitle')}</p>
      </div>

      {selectedProducts.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-gray-600">
              {tAssignedProducts('productsSelected', {
                count: String(selectedProducts.length),
              })}
            </p>
            <button
              type="button"
              onClick={clearAll}
              className="text-xs font-medium text-[#0a61d7] hover:underline"
            >
              {tAssignedProducts('clearAll')}
            </button>
          </div>
          <div className="space-y-2">
            {selectedProducts.map(({ product, sel }) => (
              <div
                key={sel.productId}
                className="p-3 bg-blue-50 border border-blue-200 rounded-lg flex items-start justify-between gap-3"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <ProductImageThumb
                    images={product?.images ?? displayImages(sel)}
                    name={displayName(sel)}
                    size="sm"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-blue-800 truncate">
                      {displayName(sel)}
                    </p>
                    <p className="text-xs text-blue-600 mt-0.5">
                      {selectionSummaryLabel(sel)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {product && (
                    <button
                      type="button"
                      onClick={() => openModal(product)}
                      className="text-xs font-medium text-[#0a61d7] hover:underline"
                    >
                      {tAssignedProducts('changeScope')}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => removeSelection(sel.productId)}
                    className="p-1 text-blue-400 hover:text-red-500 hover:bg-white/60 rounded"
                    aria-label={tAssignedProducts('remove')}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={tAssignedProducts('searchPlaceholder')}
            className="w-full pl-10 pr-4 py-2 text-sm text-black border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0a61d7] bg-white"
          />
        </div>
        <div className="flex items-center gap-1 bg-gray-100 rounded-lg p-1 self-end sm:self-auto">
          <button
            type="button"
            onClick={() => setViewMode('grid')}
            className={`p-2 rounded transition-colors ${
              viewMode === 'grid'
                ? 'bg-white text-[#0a61d7] shadow-sm'
                : 'text-gray-500 hover:text-gray-700'
            }`}
            aria-label={tAssignedProducts('gridView')}
          >
            <Grid className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setViewMode('list')}
            className={`p-2 rounded transition-colors ${
              viewMode === 'list'
                ? 'bg-white text-[#0a61d7] shadow-sm'
                : 'text-gray-500 hover:text-gray-700'
            }`}
            aria-label={tAssignedProducts('listView')}
          >
            <List className="w-4 h-4" />
          </button>
        </div>
      </div>

      {checkedIds.length > 0 && (
        <div className="bg-white border border-[#e6e6e6] border-l-4 border-l-green-500 rounded-lg p-3 md:p-4 shadow-sm">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <span className="text-sm font-semibold text-green-700">
              {tAssignedProducts('bulkSelected', { count: String(checkedIds.length) })}
            </span>
            <div className="flex items-center gap-2 md:gap-4">
              <span className="hidden md:block text-gray-600 text-xs font-semibold">
                {tAssignedProducts('bulkHint')}
              </span>
              <div className="flex gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={assignChecked}
                  className="flex items-center gap-2 px-4 py-2 bg-[#0a61d7] text-white font-semibold text-sm rounded-lg hover:bg-[#084ba6] transition-colors"
                >
                  <Check className="w-4 h-4" />
                  {tAssignedProducts('bulkSelectProduct')}
                </button>
                <button
                  type="button"
                  onClick={removeChecked}
                  className="flex items-center gap-2 px-4 py-2 bg-red-600 text-white font-semibold text-sm rounded-lg hover:bg-red-700 transition-colors"
                >
                  <Trash className="w-4 h-4" />
                  {tAssignedProducts('bulkRemove')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {filteredProducts.length === 0 ? (
        <div className="text-center py-12 border-2 border-dashed border-gray-300 rounded-lg">
          <Package className="w-12 h-12 mx-auto mb-4 text-gray-400" />
          <p className="text-sm text-gray-500">{tAssignedProducts('empty')}</p>
          <p className="text-xs text-gray-400 mt-1">{tAssignedProducts('emptyHint')}</p>
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 gap-4 @3xl/main:grid-cols-2 @5xl/main:grid-cols-4">
          {paged.map((product) => {
            const selected = selectedIds.has(product.productId);
            const checked = checkedIds.includes(product.productId);
            return (
              <div
                key={product.productId}
                className={`relative bg-white rounded-lg border overflow-hidden text-left transition-shadow hover:shadow-md ${
                  selected || checked
                    ? 'ring-2 ring-[#0a61d7] border-[#0a61d7]'
                    : 'border-[#e6e6e6]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => toggleChecked(product.productId)}
                  aria-label={tAssignedProducts('selectRow')}
                  className={`absolute top-3 right-3 z-10 ${checkboxClass(checked)}`}
                >
                  {checked && <Check className="w-3 h-3 text-white" />}
                </button>
                <button
                  type="button"
                  onClick={() => openModal(product)}
                  className="w-full text-left"
                >
                <div className="p-4">
                  <ProductImageThumb
                    images={product.images}
                    name={product.name}
                  />
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2 pr-6">
                      <h4 className="font-medium text-black text-sm line-clamp-2">
                        {product.name}
                      </h4>
                      {selected && (
                        <span className="w-4 h-4 shrink-0 rounded bg-green-500 border-2 border-green-500 flex items-center justify-center">
                          <Check className="w-3 h-3 text-white" />
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-gray-500">
                      {product.brand || tAssignedProducts('noBrand')}
                    </p>
                    <p className="text-xs font-medium text-[#0a61d7]">
                      {priceRangeLabel(product)}
                    </p>
                  </div>
                </div>
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-[#e6e6e6]">
          <table className="min-w-full text-sm">
            <thead className="bg-gray-100 text-gray-500 whitespace-nowrap">
              <tr>
                <th className="py-3 px-4 font-medium uppercase w-10">
                  <button
                    type="button"
                    onClick={handleSelectAll}
                    aria-label={tAssignedProducts('selectAll')}
                    className={checkboxClass(allFilteredChecked)}
                  >
                    {allFilteredChecked && <Check className="w-3 h-3 text-white" />}
                  </button>
                </th>
                <th className="py-3 px-4 font-medium uppercase text-left">
                  {tAssignedProducts('product')}
                </th>
                <th className="py-3 px-4 font-medium uppercase text-left">
                  {tAssignedProducts('brand')}
                </th>
                <th className="py-3 px-4 font-medium uppercase text-left">
                  {tAssignedProducts('priceRange')}
                </th>
              </tr>
            </thead>
            <tbody className="bg-white">
              {paged.map((product) => {
                const selected = selectedIds.has(product.productId);
                const checked = checkedIds.includes(product.productId);
                return (
                  <tr
                    key={product.productId}
                    onClick={() => openModal(product)}
                    className={`border-b border-[#e6e6e6] cursor-pointer transition ${
                      checked || selected ? 'bg-blue-50' : 'hover:bg-gray-50'
                    }`}
                  >
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          toggleChecked(product.productId);
                        }}
                        aria-label={tAssignedProducts('selectRow')}
                        className={checkboxClass(checked)}
                      >
                        {checked && <Check className="w-3 h-3 text-white" />}
                      </button>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-3">
                        <ProductImageThumb
                          images={product.images}
                          name={product.name}
                          size="sm"
                        />
                        <span className="font-medium text-black">{product.name}</span>
                        {selected && (
                          <span className="w-4 h-4 shrink-0 rounded bg-green-500 border-2 border-green-500 flex items-center justify-center">
                            <Check className="w-3 h-3 text-white" />
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-gray-700">
                      {product.brand || '—'}
                    </td>
                    <td className="py-3 px-4 text-[#0a61d7] font-medium">
                      {priceRangeLabel(product)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <OfferPickerPagination
        page={safePage}
        totalPages={totalPages}
        total={total}
        showingLabel={tAssignedProducts('pagination.showing', {
          from: String(fromRow),
          to: String(toRow),
          total: String(total),
        })}
        onPageChange={setPage}
        previousLabel={tAssignedProducts('previousPage')}
        nextLabel={tAssignedProducts('nextPage')}
      />

      {modalProduct &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4">
            <div
              className="bg-white rounded-lg border border-[#e6e6e6] w-full max-w-lg max-h-[90vh] flex flex-col"
              role="dialog"
              aria-modal="true"
              aria-labelledby="assign-product-modal-title"
            >
              <div className="flex items-center justify-between p-4 border-b border-[#e6e6e6]">
                <div>
                  <h3
                    id="assign-product-modal-title"
                    className="text-lg font-semibold text-black"
                  >
                    {tAssignedProducts('variantModalTitle')}
                  </h3>
                  <p className="text-xs text-gray-500 mt-0.5">{modalProduct.name}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setModalProduct(null)}
                  className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-4 space-y-3 overflow-y-auto flex-1">
                <div
                  className={`w-full rounded-lg border-2 transition-all ${
                    draftScope === 'entire'
                      ? 'border-[#0a61d7] bg-[#f0f6ff]'
                      : 'border-gray-200 hover:border-gray-300'
                  }`}
                >
                  <button
                    type="button"
                    onClick={selectEntire}
                    className="w-full text-left p-3"
                  >
                    <div className="flex items-center gap-3">
                      <GreenCheckbox checked={draftScope === 'entire'} />
                      <div>
                        <div className="text-sm font-medium text-black">
                          {tAssignedProducts('entireProduct')}
                        </div>
                        <div className="text-xs text-gray-500">
                          {tAssignedProducts('entireProductHint')}
                        </div>
                      </div>
                    </div>
                  </button>
                </div>

                <div className="pt-1">
                  <button
                    type="button"
                    onClick={selectSpecific}
                    className="w-full text-left mb-2"
                  >
                    <p className="text-xs font-medium text-gray-700 flex items-center gap-2">
                      <GreenCheckbox checked={draftScope === 'specific'} />
                      {tAssignedProducts('specificVariants')}
                    </p>
                    <p className="text-xs text-gray-500 mt-1 ml-6">
                      {tAssignedProducts('specificVariantsHint')}
                    </p>
                  </button>
                  {modalProduct.variantOptions.length === 0 ? (
                    <p className="text-xs text-gray-500">
                      {tAssignedProducts('noVariants')}
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {modalProduct.variantOptions.map((v) => {
                        const checked =
                          draftScope === 'entire' ||
                          draftVariantIds.includes(v.id);
                        return (
                          <div
                            key={v.id}
                            className={`rounded-lg border-2 transition-all ${
                              draftScope === 'entire'
                                ? 'border-gray-200 bg-gray-50 opacity-60'
                                : checked
                                  ? 'border-[#0a61d7] bg-[#f0f6ff]'
                                  : 'border-gray-200'
                            }`}
                          >
                            <button
                              type="button"
                              disabled={draftScope === 'entire'}
                              onClick={() => toggleVariant(v.id)}
                              className="flex w-full items-center gap-3 p-3 text-left disabled:cursor-default"
                            >
                              <GreenCheckbox
                                checked={checked}
                                disabled={draftScope === 'entire'}
                              />
                              <div className="flex-1 min-w-0">
                                <span className="text-sm text-black truncate block">
                                  {v.variantName}
                                </span>
                                {v.sku ? (
                                  <span className="text-xs text-gray-500">
                                    {tAssignedProducts('sku')}: {v.sku}
                                  </span>
                                ) : null}
                              </div>
                              <span className="text-xs font-medium text-gray-700 shrink-0">
                                {formatCurrency(
                                  parsePrice(String(v.sellingPrice ?? ''), currency),
                                  currency,
                                )}
                              </span>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              <div className="p-4 border-t border-[#e6e6e6] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalProduct(null)}
                  className="px-4 py-2 rounded-lg bg-gray-200 text-gray-700 text-sm hover:bg-gray-300"
                >
                  {tAssignedProducts('cancel')}
                </button>
                <button
                  type="button"
                  onClick={confirmModal}
                  disabled={!canConfirm}
                  className={`px-4 py-2 rounded-lg text-sm font-semibold ${
                    !canConfirm
                      ? 'bg-gray-300 text-gray-500 cursor-not-allowed'
                      : 'bg-[#0a61d7] text-white hover:bg-[#084ba6]'
                  }`}
                >
                  {isEditingExisting
                    ? tAssignedProducts('updateSelection')
                    : tAssignedProducts('confirm')}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}

      <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
        <p className="text-sm text-blue-800">{tAssignedProducts('tip')}</p>
      </div>
    </div>
  );
}