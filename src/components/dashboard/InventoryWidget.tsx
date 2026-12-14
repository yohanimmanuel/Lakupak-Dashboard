'use client';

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

  const urgent = lowStockPreview[0];
  return (
    <p className="text-xs leading-5 text-gray-600">
      {lowStockItems.length === 0
        ? `${totalProducts.toLocaleString()} ${t('totalProducts').toLowerCase()} monitored. ${t('emptyTitle')}. ${t('emptyHint')}`
        : (
          <>
            <span className="text-base font-semibold text-black">{lowStockItems.length.toLocaleString()}</span>{' '}
            {t('lowStock').toLowerCase()} · <span className="font-semibold">{criticalLowStockItems.length.toLocaleString()}</span>{' '}
            {t('critical').toLowerCase()}. {urgent ? `${urgent.product.name}: ${t('stock')} ${urgent.totalStock.toLocaleString()}, ${t('threshold')} ${urgent.lowStockThreshold.toLocaleString()}.` : ''}
          </>
        )}
    </p>
  );
}
