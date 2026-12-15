'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { Product } from '@/types/product';
import { getProductTotalStock } from '@/utils/stockUtils';

function resolveProductStock(product: Product) {
  if (product.variantOptions && product.variantOptions.length > 0) {
    const variantStocks = product.variantOptions.map((variant) => ({
      stockQuantity: Number(variant.stockQuantity ?? 0),
      lowStockThreshold: Number(variant.lowStockThreshold ?? 0),
    }));
    const { totalStock, lowStockThreshold } = getProductTotalStock(variantStocks);
    return {
      totalStock,
      lowStockThreshold: lowStockThreshold || Number(product.lowStockThreshold ?? 0),
    };
  }

  return {
    totalStock: Number(product.stockQuantity ?? 0),
    lowStockThreshold: Number(product.lowStockThreshold ?? 0),
  };
}

type InventoryWidgetProps = {
  products: Product[];
};

export default function InventoryWidget({ products }: InventoryWidgetProps) {
  const t = useTranslations('dashboard.home.widgets.inventory');

  const {
    totalProducts,
    lowStockItems,
    criticalLowStockItems,
    lowStockPreview,
  } = useMemo(() => {
    const total = products.length;
    const productsWithStock = products.map((product) => {
      const { totalStock, lowStockThreshold } = resolveProductStock(product);
      return { product, totalStock, lowStockThreshold };
    });
    const lowStock = productsWithStock
      .filter(({ totalStock, lowStockThreshold }) => {
        if (lowStockThreshold > 0) {
          return totalStock <= lowStockThreshold;
        }
        return totalStock === 0;
      })
      .sort((a, b) => a.totalStock - b.totalStock);
    const critical = lowStock.filter(({ totalStock, lowStockThreshold }) => {
      if (lowStockThreshold > 0) {
        return totalStock < lowStockThreshold * 0.5;
      }
      return totalStock === 0;
    });

    return {
      totalProducts: total,
      lowStockItems: lowStock,
      criticalLowStockItems: critical,
      lowStockPreview: lowStock.slice(0, 3),
    };
  }, [products]);


  return (
    <div className="min-w-0 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-2xl font-semibold text-black">{lowStockItems.length.toLocaleString()}</p>
          <p className="text-xs text-gray-500">{t('lowStock')}</p>
        </div>
        <div className="text-right">
          <p className="text-2xl font-semibold text-red-600">{criticalLowStockItems.length.toLocaleString()}</p>
          <p className="text-xs text-gray-500">{t('critical')}</p>
        </div>
      </div>
      <p className="border-t border-[#e6e6e6] pt-2 text-xs text-gray-500">
        {t('totalProducts')}: <span className="font-semibold text-black">{totalProducts.toLocaleString()}</span>
      </p>
      {lowStockPreview.map((urgent) => (
        <div key={urgent.product.productId} className="rounded-lg border border-[#e6e6e6] bg-white p-3">
          <div className="flex min-w-0 items-start justify-between gap-2">
            <p className="min-w-0 truncate text-xs font-semibold text-black">{urgent.product.name}</p>
            <span className="shrink-0 rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-600">
              {criticalLowStockItems.some((item) => item.product.productId === urgent.product.productId) ? t('critical') : t('lowStock')}
            </span>
          </div>
          <div className="mt-2 rounded-lg border border-red-100 bg-red-50 p-2 text-xs text-red-700">
            {t('stock')}: <strong>{urgent.totalStock.toLocaleString()}</strong>
            {' · '}{t('threshold')}: <strong>{urgent.lowStockThreshold.toLocaleString()}</strong>
          </div>
          <Link
            href={`/products/list/catalog/${encodeURIComponent(urgent.product.productId)}`}
            className="mt-3 inline-flex w-full items-center justify-center rounded-lg bg-[#0a61d7] px-3 py-2 text-xs font-semibold text-white hover:bg-[#084ba6]"
          >
            {t('viewProduct')}
          </Link>
        </div>
      ))}
    </div>
  );
}
