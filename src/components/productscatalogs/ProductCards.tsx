'use client';
import React from "react";
import { Package, CheckCircle, Gift, Barcode } from "lucide-react";
import { Product } from "@/types/product";
import { useProductsTranslations } from '@/hooks/useProductsTranslations';
import { countActiveProductSkus } from '@/utils/productSkuCount';
import {
  STAT_ICON_BG_BLUE,
  STAT_ICON_BG_GREEN,
  STAT_ICON_BLUE,
  STAT_ICON_GREEN,
} from '@/utils/statCardStyles';

interface ProductCardsProps {
  products: Product[];
}

export default function ProductCards({ products = [] }: ProductCardsProps) {
  const { tCards } = useProductsTranslations();

  const totalProducts = products.length;
  const totalSkus = countActiveProductSkus(products);
  const activeProducts = products.filter(product => product.status === 'Published').length;
  const productsWithOffers = products.filter(product => 
    product.hasActiveOffer || 
    product.offerBadge || 
    product.originalPrice || 
    product.offerName || 
    product.discountType ||
    product.promotionDetails
  ).length;

  const stats = [
    {
      label: tCards('totalProducts'),
      value: totalProducts,
      icon: <Package className={`w-6 h-6 ${STAT_ICON_BLUE}`} />,
      color: STAT_ICON_BG_BLUE,
    },
    {
      label: tCards('publishedProducts'),
      value: activeProducts,
      icon: <CheckCircle className={`w-6 h-6 ${STAT_ICON_GREEN}`} />,
      color: STAT_ICON_BG_GREEN,
    },
    {
      label: tCards('totalSkus'),
      value: totalSkus,
      icon: <Barcode className={`w-6 h-6 ${STAT_ICON_BLUE}`} />,
      color: STAT_ICON_BG_BLUE,
    },
    {
      label: tCards('productsWithOffers'),
      value: productsWithOffers,
      icon: <Gift className={`w-6 h-6 ${STAT_ICON_BLUE}`} />,
      color: STAT_ICON_BG_BLUE,
    }
  ];

  return (
    <div className="mx-auto w-full min-w-0 space-y-4">
      <div className="grid grid-cols-1 gap-3 @3xl/main:grid-cols-2 @5xl/main:grid-cols-4">
        {stats.map((stat) => (
          <div
            key={stat.label}
            className="flex min-w-0 items-center gap-4 rounded-lg border border-[#e6e6e6] bg-white p-4"
          >
            <div className={`flex items-center justify-center w-12 h-12 rounded-lg ${stat.color}`}>
              {stat.icon}
            </div>
            <div>
              <div className="text-xs text-gray-500 font-semibold uppercase tracking-wide">{stat.label}</div>
              <div className="text-xl font-bold text-black">{stat.value}</div>
            </div>
          </div>
        ))}
      </div>


    </div>
  );
}
