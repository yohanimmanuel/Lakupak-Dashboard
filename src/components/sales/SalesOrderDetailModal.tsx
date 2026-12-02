'use client';

import { Package, X } from 'lucide-react';
import { useSalesTranslations } from '@/hooks/useSalesTranslations';
import type { AgentOrder } from '@/lib/sales/targetProgress';
import { formatCurrency } from '@/utils/currencyUtils';
import { formatDateLong } from '@/utils/dateUtils';

export default function SalesOrderDetailModal({
  order,
  currency,
  onClose,
}: {
  order: AgentOrder;
  currency: string;
  onClose: () => void;
}) {
  const { tSalesReport } = useSalesTranslations();
  const totalPieces = order.lines.reduce(
    (sum, line) => sum + (Number(line.pieces) || 0) + Math.max(0, Number(line.freePieces) || 0),
    0,
  );

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="relative max-h-[90vh] w-full max-w-5xl overflow-y-auto rounded-2xl border border-[#e6e6e6] bg-white p-5 shadow-xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 rounded-full p-2 text-gray-600 transition hover:bg-gray-100"
          aria-label={tSalesReport('orderDetail.close')}
        >
          <X className="h-5 w-5" />
        </button>

        <div className="mb-4 border-b border-[#e6e6e6] pb-3 pr-10">
          <h3 className="text-xl font-bold text-black">{tSalesReport('orderDetail.title')}</h3>
          <p className="mt-1 text-sm text-gray-500">
            {order.orderId} · {order.storeName} · {formatDateLong(order.orderDate)} · {order.orderStatus}
          </p>
        </div>

        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-lg bg-gray-50 p-3">
            <div className="text-xs text-gray-500">{tSalesReport('orderDetail.totalPrice')}</div>
            <div className="mt-1 font-semibold text-[#0a61d7]">
              {formatCurrency(order.totalAmount, currency)}
            </div>
          </div>
          <div className="rounded-lg bg-gray-50 p-3">
            <div className="text-xs text-gray-500">{tSalesReport('orderDetail.pieces')}</div>
            <div className="mt-1 font-semibold text-black">
              {totalPieces} {tSalesReport('orderDetail.piecesUnit')}
            </div>
          </div>
        </div>

        <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-black">
          <Package className="h-4 w-4 text-gray-500" />
          {tSalesReport('orderDetail.products', { count: String(order.lines.length) })}
        </div>

        {order.lines.length === 0 ? (
          <div className="rounded-lg border border-dashed border-gray-200 py-10 text-center text-sm text-gray-500">
            {tSalesReport('orderDetail.empty')}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-[#e6e6e6]">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-gray-100 text-xs uppercase text-gray-500">
                <tr>
                  <th className="px-3 py-3">{tSalesReport('orderDetail.product')}</th>
                  <th className="px-3 py-3">{tSalesReport('orderDetail.stockType')}</th>
                  <th className="px-3 py-3">{tSalesReport('orderDetail.quantity')}</th>
                  <th className="px-3 py-3">{tSalesReport('orderDetail.piecesPerPackage')}</th>
                  <th className="px-3 py-3">{tSalesReport('orderDetail.linePieces')}</th>
                  <th className="px-3 py-3">{tSalesReport('orderDetail.subtotal')}</th>
                </tr>
              </thead>
              <tbody>
                {order.lines.map((item) => (
                  <tr key={item.id} className="border-t border-gray-100 align-middle">
                    <td className="px-3 py-3">
                      <div className="flex min-w-[220px] items-center gap-3">
                        <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-gray-200 bg-gray-50">
                          {item.image ? (
                            <img src={item.image} alt={item.productName} className="h-full w-full object-cover" />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-gray-400">
                              <Package className="h-6 w-6" />
                            </div>
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold text-black">{item.productName}</div>
                          {item.variantName ? <div className="text-xs text-gray-500">{item.variantName}</div> : null}
                          {item.productSku ? <div className="text-xs text-gray-500">SKU: {item.productSku}</div> : null}
                        </div>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-black">{item.packageType}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-black">
                      {item.packageQuantity}
                      {(item.freePieces || 0) > 0 ? (
                        <span className="font-bold text-purple-600">
                          {' '}
                          {tSalesReport('orderDetail.freePieces', { count: String(item.freePieces) })}
                        </span>
                      ) : null}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-black">{item.piecesPerPackage}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-black">{item.pieces}</td>
                    <td className="whitespace-nowrap px-3 py-3 font-semibold text-[#0a61d7]">
                      {formatCurrency(item.subtotal, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="mt-5 flex justify-end border-t border-[#e6e6e6] pt-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-gray-100 px-4 py-2 text-sm font-medium text-gray-700 transition hover:bg-gray-200"
          >
            {tSalesReport('orderDetail.close')}
          </button>
        </div>
      </div>
    </div>
  );
}
