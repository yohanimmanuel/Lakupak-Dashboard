'use client';

import Link from 'next/link';
import { Layers } from 'lucide-react';
import { useMemo } from 'react';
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
    activeProductCount,
    totalPieces,
    averageStock,
    lowStockItems,
    criticalLowStockItems,
    lowStockPreview,
  } = useMemo(() => {
    const total = products.length;
    const active = products.filter((p) => p.status === 'Published').length;
    const productsWithStock = products.map((product) => {
      const { totalStock, lowStockThreshold } = resolveProductStock(product);
      return { product, totalStock, lowStockThreshold };
    });
    const pieces = productsWithStock.reduce((sum, item) => sum + item.totalStock, 0);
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
      activeProductCount: active,
      totalPieces: pieces,
      averageStock: total > 0 ? pieces / total : 0,
      lowStockItems: lowStock,
      criticalLowStockItems: critical,
      lowStockPreview: lowStock.slice(0, 3),
    };
  }, [products]);

  const urgent = lowStockPreview[0];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-3xl font-bold text-black">{lowStockItems.length.toLocaleString()}</p>
          <p className="text-xs text-gray-500">{t('lowStock')}</p>
        </div>
        <div className="text-right">
          <p className="text-sm font-semibold text-red-600">{criticalLowStockItems.length.toLocaleString()} {t('critical')}</p>
          <p className="text-xs text-gray-500">{totalProducts.toLocaleString()} {t('totalProducts').toLowerCase()}</p>
        </div>
      </div>
      {urgent ? (
        <div className="rounded-lg border border-[#e6e6e6] bg-white p-3">
          <p className="text-[11px] font-semibold text-gray-500">{t('lowStockLabel')}</p>
          <p className="mt-1 truncate text-sm font-semibold text-black">{urgent.product.productName}</p>
          <p className="mt-1 text-xs text-gray-500">{t('stock')}: {urgent.totalStock.toLocaleString()} · {t('threshold')}: {urgent.lowStockThreshold.toLocaleString()}</p>
          <Link href="/products/list" className="mt-2 inline-flex text-xs font-semibold text-[#0a61d7]">{t('manageProducts')}</Link>
        </div>
      ) : <p className="text-xs text-gray-500">{t('emptyHint')}</p>}
    </div>
  );
}
