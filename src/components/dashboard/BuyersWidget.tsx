'use client';

import { Users } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { formatCurrency } from '@/components/analyticsperformance/FinancialAnalytics';

export type BuyerInsightRow = {
  buyerId: string;
  name: string;
  orders: number;
  revenue: number;
  pieces: number;
  status: string;
};

type BuyersWidgetProps = {
  totalBuyers: number;
  activeBuyers: number;
  topBuyers: BuyerInsightRow[];
  avgOrderValue: number;
  totalOrders: number;
  totalPiecesSold: number;
  totalUnitsSold: number;
  userCurrency: string;
  translateRecordStatus: (status: string) => string;
};

export default function BuyersWidget({
  totalBuyers,
  activeBuyers,
  topBuyers,
  avgOrderValue,
  totalOrders,
  totalPiecesSold,
  totalUnitsSold,
  userCurrency,
  translateRecordStatus,
}: BuyersWidgetProps) {
  const t = useTranslations('dashboard.home.widgets.buyers');
  const tCommon = useTranslations('dashboard.common');

  const maxRevenue = Math.max(1, ...topBuyers.map((buyer) => buyer.revenue));
  return (
    <div className="min-w-0 space-y-4">
      <div className="grid grid-cols-2 gap-4 border-b border-[#e6e6e6] pb-4 @md:grid-cols-4">
        <div>
          <p className="text-xs text-gray-500">{t('totalBuyers')}</p>
          <p className="mt-1 text-2xl font-semibold text-black">{totalBuyers.toLocaleString()}</p>
          <p className="text-xs text-gray-500">{tCommon('active')}: {activeBuyers.toLocaleString()}</p>
        </div>
        <div>
          <p className="text-xs text-gray-500">{t('avgOrderValue')}</p>
          <p className="mt-1 text-xl font-semibold text-black">{formatCurrency(avgOrderValue, userCurrency)}</p>
          <p className="text-xs text-gray-500">{t('acrossOrders', { count: totalOrders.toLocaleString() })}</p>
        </div>
        <div>
          <p className="text-xs text-gray-500">{t('piecesSold')}</p>
          <p className="mt-1 text-2xl font-semibold text-black">{totalPiecesSold.toLocaleString()}</p>
          <p className="text-xs text-gray-500">{tCommon('units')} {totalUnitsSold.toLocaleString()}</p>
        </div>
        <div>
          <p className="text-xs text-gray-500">{tCommon('orders')}</p>
          <p className="mt-1 text-2xl font-semibold text-black">{totalOrders.toLocaleString()}</p>
        </div>
      </div>
      <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">{t('topBuyers')}</h3>
      {topBuyers.length ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[620px] text-left text-xs">
            <thead className="border-b border-[#e6e6e6] text-gray-500">
              <tr>
                <th className="py-2 pr-4 font-medium">#</th>
                <th className="py-2 pr-4 font-medium">{t('totalBuyers')}</th>
                <th className="py-2 pr-4 font-medium">{tCommon('orders')}</th>
                <th className="py-2 pr-4 font-medium">{tCommon('revenue')}</th>
                <th className="py-2 pr-4 font-medium">{tCommon('pieces')}</th>
                <th className="py-2 font-medium">{t('topBuyers')}</th>
              </tr>
            </thead>
            <tbody>
              {topBuyers.map((buyer, index) => (
                <tr key={buyer.buyerId} className="border-b border-[#e6e6e6] last:border-0">
                  <td className="py-3 pr-4 text-gray-500">{index + 1}</td>
                  <td className="py-3 pr-4">
                    <p className="font-semibold text-black">{buyer.name}</p>
                    <p className="text-gray-500">{translateRecordStatus(buyer.status)}</p>
                  </td>
                  <td className="py-3 pr-4">{buyer.orders.toLocaleString()}</td>
                  <td className="py-3 pr-4 font-semibold text-black">{formatCurrency(buyer.revenue, userCurrency)}</td>
                  <td className="py-3 pr-4">{buyer.pieces.toLocaleString()}</td>
                  <td className="w-32 py-3">
                    <div className="h-2 overflow-hidden rounded-full bg-gray-100">
                      <div className="h-full rounded-full bg-[#0a61d7]" style={{ width: `${Math.max(0, Math.min(100, buyer.revenue / maxRevenue * 100))}%` }} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center py-6 text-center">
          <Users className="mb-2 h-7 w-7 text-gray-300" />
          <p className="text-sm font-semibold text-gray-600">{t('emptyTitle')}</p>
          <p className="text-xs text-gray-500">{t('emptyHint')}</p>
        </div>
      )}
    </div>
  );
}
