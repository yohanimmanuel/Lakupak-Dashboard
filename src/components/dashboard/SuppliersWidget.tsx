'use client';

import { Building2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { formatCurrency } from '@/components/analyticsperformance/FinancialAnalytics';

export type SupplierInsightRow = {
  supplierId: string;
  name: string;
  value: number;
  status: string;
};

type SuppliersWidgetProps = {
  totalSuppliers: number;
  activeSuppliers: number;
  onTimeRate: number;
  topSuppliers: SupplierInsightRow[];
  userCurrency: string;
  translateRecordStatus: (status: string) => string;
};

export default function SuppliersWidget({
  totalSuppliers,
  activeSuppliers,
  onTimeRate,
  topSuppliers,
  userCurrency,
  translateRecordStatus,
}: SuppliersWidgetProps) {
  const t = useTranslations('dashboard.home.widgets.suppliers');
  const tCommon = useTranslations('dashboard.common');

  const highestValue = Math.max(1, ...topSuppliers.map((supplier) => supplier.value));
  return (
    <div className="min-w-0 space-y-4">
      <div className="grid grid-cols-1 gap-4 border-b border-[#e6e6e6] pb-4 @sm:grid-cols-3">
        <div>
          <p className="text-xs text-gray-500">{t('totalSuppliers')}</p>
          <p className="mt-1 text-2xl font-semibold text-black">{totalSuppliers.toLocaleString()}</p>
          <p className="text-xs text-gray-500">{tCommon('active')}: {activeSuppliers.toLocaleString()}</p>
        </div>
        <div>
          <p className="text-xs text-gray-500">{t('onTimeDelivery')}</p>
          <p className="mt-1 text-2xl font-semibold text-black">{onTimeRate}%</p>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-gray-100">
            <div className="h-full rounded-full bg-[#0a61d7]" style={{ width: `${Math.min(100, Math.max(0, onTimeRate))}%` }} />
          </div>
        </div>
        <div>
          <p className="text-xs text-gray-500">{t('topSupplierValue')}</p>
          <p className="mt-1 text-xl font-semibold text-black">{formatCurrency(topSuppliers[0]?.value ?? 0, userCurrency)}</p>
          <p className="truncate text-xs text-gray-500">{topSuppliers[0]?.name ?? '—'}</p>
        </div>
      </div>
      <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">{t('prioritySuppliers')}</h3>
      {topSuppliers.length ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-xs">
            <thead className="border-b border-[#e6e6e6] text-gray-500">
              <tr>
                <th className="py-2 pr-4 font-medium">#</th>
                <th className="py-2 pr-4 font-medium">{t('totalSuppliers')}</th>
                <th className="py-2 pr-4 font-medium">{tCommon('active')}</th>
                <th className="py-2 pr-4 font-medium">{t('fulfillmentValue')}</th>
                <th className="py-2 font-medium">{t('topSupplierValue')}</th>
              </tr>
            </thead>
            <tbody>
              {topSuppliers.map((supplier, index) => (
                <tr key={supplier.supplierId} className="border-b border-[#e6e6e6] last:border-0">
                  <td className="py-3 pr-4 text-gray-500">{index + 1}</td>
                  <td className="py-3 pr-4 font-semibold text-black">{supplier.name}</td>
                  <td className="py-3 pr-4 text-gray-600">{translateRecordStatus(supplier.status)}</td>
                  <td className="py-3 pr-4 font-semibold text-black">{formatCurrency(supplier.value, userCurrency)}</td>
                  <td className="w-32 py-3">
                    <div className="h-2 overflow-hidden rounded-full bg-gray-100">
                      <div className="h-full rounded-full bg-[#0a61d7]" style={{ width: `${Math.max(0, Math.min(100, supplier.value / highestValue * 100))}%` }} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center py-6 text-center">
          <Building2 className="mb-2 h-7 w-7 text-gray-300" />
          <p className="text-sm font-semibold text-gray-600">{t('emptyTitle')}</p>
          <p className="text-xs text-gray-500">{t('emptyHint')}</p>
        </div>
      )}
    </div>
  );
}
