'use client';

import { X } from 'lucide-react';
import { useSalesTranslations } from '@/hooks/useSalesTranslations';
import { isPieceStock, type SalesStockLevel } from '@/lib/sales/orderPieces';
import type { PeriodPieceTotal } from '@/lib/sales/targetProgress';
import { formatCurrency } from '@/utils/currencyUtils';

export default function SalesTargetMonthModal({
  period,
  goal,
  progress,
  currency,
  onClose,
}: {
  period: string;
  goal: number;
  progress: PeriodPieceTotal;
  currency: string;
  onClose: () => void;
}) {
  const { tSalesDetails } = useSalesTranslations();
  const percent = goal > 0 ? Math.min((progress.achieved / goal) * 100, 100) : 0;
  const remainder = goal > 0 ? Math.max(0, 100 - percent) : 0;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="relative max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-[#e6e6e6] bg-white p-5 shadow-xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 rounded-full p-2 text-gray-600 transition hover:bg-gray-100"
          aria-label={tSalesDetails('targetModal.close')}
        >
          <X className="h-5 w-5" />
        </button>

        <div className="mb-4 border-b border-[#e6e6e6] pb-3 pr-10">
          <h3 className="text-xl font-bold text-black">
            {tSalesDetails('targetModal.title', { period })}
          </h3>
        </div>

        <div className="mb-4 rounded-lg border border-[#e6e6e6] p-4">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-sm font-medium text-gray-700">{tSalesDetails('targetModal.progress')}</span>
            <span className="text-sm font-semibold text-gray-900">
              {tSalesDetails('achievedPercent', { percent: String(Math.round(percent)) })}
            </span>
          </div>
          <div className="mb-3 h-2.5 w-full overflow-hidden rounded-full bg-gray-200">
            <div className="flex h-full">
              <div className="h-full bg-[#0a61d7] transition-all duration-300" style={{ width: `${percent}%` }} />
              <div className="h-full bg-orange-500 transition-all duration-300" style={{ width: `${remainder}%` }} />
            </div>
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <div className="h-4 w-1 rounded bg-orange-500" />
              <span className="text-xs text-gray-500">{tSalesDetails('target')}</span>
              <span className="ml-auto text-xs font-semibold text-gray-900">{formatCurrency(goal, currency)}</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="h-4 w-1 rounded bg-[#0a61d7]" />
              <span className="text-xs text-gray-500">{tSalesDetails('achieved')}</span>
              <span className="ml-auto text-xs font-semibold text-gray-900">
                {formatCurrency(progress.achieved, currency)}
              </span>
            </div>
          </div>
        </div>

        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-lg bg-gray-50 p-3">
            <div className="text-xs text-gray-500">{tSalesDetails('targetModal.items')}</div>
            <div className="mt-1 font-semibold text-black">{progress.itemCount}</div>
          </div>
          <div className="rounded-lg bg-gray-50 p-3">
            <div className="text-xs text-gray-500">{tSalesDetails('targetModal.pieces')}</div>
            <div className="mt-1 font-semibold text-[#0a61d7]">
              {progress.unitsSold} {tSalesDetails('units')}
            </div>
          </div>
        </div>

        <div className="mb-2 text-sm font-semibold text-black">{tSalesDetails('targetModal.breakdown')}</div>
        {progress.stockLevels.length === 0 ? (
          <div className="rounded-lg border border-dashed border-gray-200 py-10 text-center text-sm text-gray-500">
            {tSalesDetails('targetModal.empty')}
          </div>
        ) : (
          <div className="w-full min-w-0 overflow-x-auto rounded-lg border border-[#e6e6e6]">
            <table className="w-max min-w-full whitespace-nowrap text-left text-sm">
              <thead className="bg-gray-100 text-xs uppercase text-gray-500">
                <tr>
                  <th className="px-3 py-3">{tSalesDetails('targetModal.stockType')}</th>
                  <th className="px-3 py-3">{tSalesDetails('targetModal.quantity')}</th>
                  <th className="px-3 py-3">{tSalesDetails('targetModal.piecesPerPackage')}</th>
                  <th className="px-3 py-3">{tSalesDetails('targetModal.linePieces')}</th>
                </tr>
              </thead>
              <tbody>
                {progress.stockLevels.map((level) => (
                  <LevelRow key={levelKey(level)} level={level} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function levelKey(level: SalesStockLevel): string {
  return `${level.packageType}|${level.piecesPerPackage}|${level.packageQuantity}`;
}

function LevelRow({ level }: { level: SalesStockLevel }) {
  const pieceStock = isPieceStock(level.packageType, level.piecesPerPackage);
  return (
    <tr className="border-t border-[#e6e6e6]">
      <td className="px-3 py-3 text-black">{level.packageType}</td>
      <td className="px-3 py-3 text-black">{pieceStock ? level.pieces : level.packageQuantity}</td>
      <td className="px-3 py-3 text-black">{pieceStock ? 1 : level.piecesPerPackage}</td>
      <td className="px-3 py-3 font-semibold text-[#0a61d7]">{level.pieces}</td>
    </tr>
  );
}
