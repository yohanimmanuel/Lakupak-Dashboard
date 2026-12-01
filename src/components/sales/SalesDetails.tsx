'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Edit, Package, ShoppingBag, ChevronLeft, ChevronRight } from 'lucide-react';
import { SalesAgent } from './TeamList';
import { useUserStore } from '@/store/userStore';
import { formatCurrency, getDefaultCurrency } from '@/utils/currencyUtils';
import { formatDateLong } from '@/utils/dateUtils';
import { useSalesTranslations } from '@/hooks/useSalesTranslations';
import { getVisiblePageNumbers } from '@/utils/tablePagination';
import { loadAgentOrders, sumTargetProgress, totalsForPeriod, type AgentOrder } from '@/lib/sales/targetProgress';

interface SalesDetailsProps {
  agent: SalesAgent;
  onEdit?: () => void;
  onBack?: () => void;
}

interface SalesTarget {
  id?: string;
  period: string;
  goal: number;
  achieved: number;
  unitsSold: number;
}

interface FavoriteProduct {
  productId: string;
  name: string;
  productType: string;
  brand?: string;
  images?: string[];
  sellingPrice?: string | number;
  variantScope?: string;
  variantOptionIds?: number[];
}

export default function SalesDetails({ agent, onEdit, onBack }: SalesDetailsProps) {
  const { tSalesDetails, tSalesReport, translateAgentRole, translateAgentStatus } = useSalesTranslations();
  const router = useRouter();
  const user = useUserStore(state => state.user);
  const [orders, setOrders] = useState<AgentOrder[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [reportPage, setReportPage] = useState(1);
  const reportsPerPage = 5;
  const [targetPage, setTargetPage] = useState(1);
  const targetsPerPage = 5;

  useEffect(() => {
    if (!user?.id || !agent.id) return;
    let cancelled = false;
    setLoadingOrders(true);
    loadAgentOrders(user.id, agent.id)
      .then((rows) => {
        if (!cancelled) setOrders(rows);
      })
      .catch(() => {
        if (!cancelled) setOrders([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingOrders(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id, agent.id]);

  // Get user currency for display - safe to use on both server and client
  const userCurrency = user?.currency || getDefaultCurrency();

  const salesTargets: SalesTarget[] = agent.salesTargets || [];
  const progressFor = (target: SalesTarget) => totalsForPeriod(target.period, orders);
  const totals = sumTargetProgress(salesTargets, orders);

  // Use favorite products from agent data (limit to 3 for display)
  const favoriteProducts: FavoriteProduct[] = (agent.favoriteProducts || []).slice(0, 3);

  const handleBack = () => {
    if (onBack) {
      onBack();
    } else {
      router.push('/sales/team');
    }
  };

  const formatCurrencyAmount = (amount: number) => {
    return formatCurrency(amount, userCurrency);
  };

  const getProgressPercentage = (achieved: number, goal: number) => {
    return Math.min((achieved / goal) * 100, 100);
  };

  const progressPercentage = totals.goal > 0
    ? getProgressPercentage(totals.achieved, totals.goal)
    : 0;

  return (
    <div className="bg-white p-4 rounded-lg border border-[#e6e6e6]">
      <div className="w-full mx-auto">
        {/* Breadcrumb Navigation */}
        <div className="mb-4 flex min-w-0 flex-col gap-3 @5xl/main:flex-row @5xl/main:items-center @5xl/main:justify-between">
          <div className="flex min-w-0 flex-col gap-3 @3xl/main:flex-row @3xl/main:items-center">
            <button
              onClick={handleBack}
              className="flex w-full shrink-0 items-center justify-center gap-2 rounded-lg px-3 py-2 text-gray-600 transition-colors hover:bg-gray-100 hover:text-gray-800 @3xl/main:w-auto @3xl/main:justify-start"
            >
              <ArrowLeft className="h-4 w-4" />
              {tSalesDetails('backToTeamList')}
            </button>
            <h1 className="min-w-0 truncate text-2xl font-bold text-gray-900">{agent.name}</h1>
          </div>
          {onEdit && (
            <div className="flex w-full min-w-0 flex-col gap-2 @4xl/main:flex-row @5xl/main:w-auto">
              <button
                onClick={onEdit}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#0a61d7] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#0851b8] @4xl/main:w-auto"
              >
                <Edit className="h-4 w-4" />
                {tSalesDetails('editDetails')}
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 @5xl/main:grid-cols-3 @5xl/main:items-stretch">
          {/* Left Column - Profile Summary; fill height to match right column */}
          <div className="flex min-h-0 flex-col gap-4 @5xl/main:col-span-1">
          {/* Profile Card */}
          <div className="bg-white rounded-lg border border-[#e6e6e6] p-4 flex-shrink-0">
            {/* Profile Header */}
            <div className="flex flex-col items-center pb-4 border-b border-gray-200">
              <div className="relative mb-4">
                <div className="w-24 h-24 bg-gray-200 rounded-full flex items-center justify-center overflow-hidden border-4 border-white shadow-md">
                  {agent.avatar ? (
                    <img src={agent.avatar} alt={agent.name} className="w-full h-full object-cover" />
                  ) : (
                    <span className="text-2xl font-medium text-gray-600">
                      {agent.name.split(' ').map(n => n[0]).join('')}
                    </span>
                  )}
                </div>
              </div>
              <h2 className="text-xl font-bold text-gray-900 mb-1">{agent.name}</h2>
              <p className="text-sm text-gray-600">{agent.role ? translateAgentRole(agent.role) : '—'}</p>
            </div>

            {/* Sales Target Summary */}
            {salesTargets.length > 0 && (
              <div className="py-4 border-b border-[#e6e6e6]">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-sm font-medium text-gray-700">{tSalesDetails('totalTarget')}</span>
                  <span className="text-sm font-semibold text-gray-900">
                    {tSalesDetails('achievedPercent', { percent: Math.round(progressPercentage) })}
                  </span>
                </div>
                <div className="w-full bg-gray-200 rounded-full h-2.5 mb-3 overflow-hidden">
                  <div className="flex h-full">
                    <div
                      className="bg-[#0a61d7] h-full transition-all duration-300"
                      style={{ width: `${Math.min(progressPercentage, 100)}%` }}
                    />
                    <div
                      className="bg-orange-500 h-full transition-all duration-300"
                      style={{ width: `${Math.max(0, 100 - progressPercentage)}%` }}
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    <div className="w-1 h-4 bg-orange-500 rounded"></div>
                    <span className="text-xs text-gray-500">{tSalesDetails('target')}</span>
                    <span className="text-xs font-semibold text-gray-900 ml-auto">{formatCurrencyAmount(totals.goal)}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="w-1 h-4 bg-[#0a61d7] rounded"></div>
                    <span className="text-xs text-gray-500">{tSalesDetails('achieved')}</span>
                    <span className="text-xs font-semibold text-gray-900 ml-auto">{formatCurrencyAmount(totals.achieved)}</span>
                  </div>
                </div>
              </div>
            )}

            {/* Other Info */}
            <div className="py-4 border-b border-[#e6e6e6]">
              <h3 className="text-sm font-semibold text-gray-900 mb-3">{tSalesDetails('otherInfo')}</h3>
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 justify-between">
                  <span className="text-sm text-gray-500">{tSalesDetails('phone')}</span>
                  <span className="text-sm text-gray-900 text-right">{agent.phone}</span>
                </div>
                <div className="flex items-center gap-2 justify-between">
                  <span className="text-sm text-gray-500">{tSalesDetails('sex')}</span>
                  <span className="text-sm text-gray-900 text-right">{agent.sex || '-'}</span>
                </div>
                <div className="flex items-center gap-2 justify-between">
                  <span className="text-sm text-gray-500">{tSalesDetails('email')}</span>
                  <span className="text-sm text-gray-900 text-right">{agent.email}</span>
                </div>
              </div>
            </div>

            {/* Employee Status */}
            <div className="py-4">
              <h3 className="text-sm font-semibold text-gray-900 mb-3">{tSalesDetails('employeeLocationStatus')}</h3>
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm text-gray-500">{tSalesDetails('location')}</span>
                <div className="flex items-center gap-2">
                  <span className="text-sm text-gray-900">{agent.territory || '-'}</span>
                  <span
                    className={`inline-block px-3 py-1.5 rounded-full text-xs font-bold ${
                      agent.status === 'active'
                        ? 'bg-green-100 text-green-700'
                        : 'bg-gray-100 text-gray-700'
                    }`}
                  >
                    {translateAgentStatus(agent.status || 'active')}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Favourite Products to be Sold - grows to fill remaining left column height */}
          <div className="bg-white rounded-lg border border-[#e6e6e6] p-4 flex-1 min-h-0 flex flex-col">
            <div className="flex items-center justify-between mb-4 flex-shrink-0">
              <div className="flex items-center gap-2">
                <Package className="w-4 h-4 text-gray-400" />
                <h3 className="text-sm font-semibold text-gray-900">{tSalesDetails('favouriteProducts')}</h3>
              </div>
            </div>
            <div className="space-y-3 flex-shrink-0">
              {favoriteProducts.length > 0 ? (
                favoriteProducts.map((product) => (
                  <div key={product.productId} className="border border-[#e6e6e6] rounded-lg p-3 hover:bg-gray-50 transition-colors">
                    <div className="flex items-start gap-3">
                      {/* Product Image */}
                      <div className="w-16 h-16 rounded-lg overflow-hidden flex-shrink-0 bg-gray-100">
                        {product.images && product.images.length > 0 ? (
                          <img 
                            src={product.images[0]} 
                            alt={product.name} 
                            className="w-full h-full object-cover"
                            onError={(e) => {
                              (e.target as HTMLImageElement).src = '/placeholder-product.png';
                            }}
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center">
                            <Package className="w-6 h-6 text-gray-400" />
                          </div>
                        )}
                      </div>
                      {/* Product Info */}
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-gray-900 mb-1">{product.name}</p>
                        <p className="text-xs text-gray-500">{product.productType}</p>
                        {product.brand && (
                          <p className="text-xs text-gray-400 mt-1">{tSalesDetails('brand', { brand: product.brand })}</p>
                        )}
                      </div>
                    </div>
                  </div>
                ))
              ) : (
                <p className="text-sm text-gray-500 text-center py-4">{tSalesDetails('noFavoriteProducts')}</p>
              )}
            </div>
          </div>
        </div>

        {/* Right Column - Detailed Information */}
        <div className="flex min-h-0 flex-col gap-4 @5xl/main:col-span-2">
          {/* About Section */}
          <div className="bg-white rounded-lg border border-[#e6e6e6] p-4">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-gray-900">{tSalesDetails('about', { name: agent.name.split(' ')[0] })}</h3>
            </div>
            <p className="text-sm text-gray-600 leading-relaxed">
              {agent.bio || tSalesDetails('noBiography')}
            </p>
          </div>

          <div className="bg-white rounded-lg border border-[#e6e6e6] p-4">
            <div className="mb-4">
              <h3 className="text-lg font-semibold text-gray-900">{tSalesReport('ordersTitle')}</h3>
              <p className="text-sm text-gray-500 mt-1">{tSalesReport('ordersSubtitle')}</p>
            </div>

            {(() => {
              const totalReportPages = Math.max(1, Math.ceil(orders.length / reportsPerPage));
              const fromReport = orders.length === 0 ? 0 : (reportPage - 1) * reportsPerPage + 1;
              const toReport = Math.min(reportPage * reportsPerPage, orders.length);
              const paginatedOrders = orders.slice((reportPage - 1) * reportsPerPage, reportPage * reportsPerPage);

              return (
                <>
                  <div className="overflow-x-auto rounded-lg border border-[#e6e6e6]">
                    <table className="min-w-full text-xs">
                      <thead className="bg-gray-100 text-gray-500 whitespace-nowrap">
                        <tr>
                          <th className="py-3 px-4 font-medium uppercase text-left">{tSalesReport('columns.orderId')}</th>
                          <th className="py-3 px-4 font-medium uppercase text-left">{tSalesReport('columns.store')}</th>
                          <th className="py-3 px-4 font-medium uppercase text-left">{tSalesReport('columns.status')}</th>
                          <th className="py-3 px-4 font-medium uppercase text-left">{tSalesReport('columns.date')}</th>
                          <th className="py-3 px-4 font-medium uppercase text-right">{tSalesReport('columns.total')}</th>
                        </tr>
                      </thead>
                      <tbody className="bg-white">
                        {loadingOrders ? (
                          <tr>
                            <td colSpan={5} className="py-12 text-center text-sm text-gray-500">{tSalesReport('loadingOrders')}</td>
                          </tr>
                        ) : paginatedOrders.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="py-12 text-center text-gray-500">
                              <div className="flex flex-col items-center gap-2">
                                <ShoppingBag className="w-12 h-12 text-gray-400" />
                                <p className="text-sm">{tSalesReport('ordersEmpty')}</p>
                              </div>
                            </td>
                          </tr>
                        ) : (
                          paginatedOrders.map((order) => (
                            <tr key={order.orderId} className="border-b border-gray-100">
                              <td className="py-3 px-4">
                                <Link
                                  href={`/orders/details/${encodeURIComponent(order.orderId)}`}
                                  className="font-medium text-[#0a61d7] hover:underline"
                                >
                                  {order.orderId}
                                </Link>
                              </td>
                              <td className="py-3 px-4 text-gray-700">{order.storeName}</td>
                              <td className="py-3 px-4 text-gray-700">{order.orderStatus}</td>
                              <td className="py-3 px-4 text-gray-700">{formatDateLong(order.orderDate)}</td>
                              <td className="py-3 px-4 text-right text-black font-medium">{formatCurrencyAmount(order.totalAmount)}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>

                  <div className="flex flex-col md:flex-row md:items-center md:justify-between mt-6 gap-2">
                      <div className="text-sm text-gray-500">
                        {tSalesDetails('pagination.showing', { from: fromReport, to: toReport, total: orders.length })}
                      </div>
                      {/* Right: Pagination Controls */}
                      <div className="flex items-center gap-3">
                        <button
                          className="p-2 rounded-lg hover:bg-gray-100 disabled:opacity-50 disabled:cursor-not-allowed"
                          onClick={() => setReportPage(p => Math.max(1, p - 1))}
                          disabled={reportPage === 1 || totalReportPages === 0}
                          aria-label={tSalesDetails('previousPage')}
                        >
                          <ChevronLeft className="w-4 h-4 text-gray-500" />
                        </button>
                        {totalReportPages > 0 &&
                          getVisiblePageNumbers(reportPage, totalReportPages).map((pageNum) => (
                            <button
                              key={pageNum}
                              className={`px-3 py-2 rounded-lg font-semibold text-sm transition ${
                                pageNum === reportPage
                                  ? 'bg-[#0a61d7] text-white'
                                  : 'bg-white text-[#0a61d7] hover:bg-[#f7faff]'
                              }`}
                              onClick={() => setReportPage(pageNum)}
                            >
                              {pageNum}
                            </button>
                          ))}
                        <button
                          className="p-2 rounded-lg hover:bg-gray-100 disabled:opacity-50 disabled:cursor-not-allowed"
                          onClick={() => setReportPage(p => Math.min(totalReportPages, p + 1))}
                          disabled={reportPage === totalReportPages || totalReportPages === 0}
                          aria-label={tSalesDetails('nextPage')}
                        >
                          <ChevronRight className="w-4 h-4 text-gray-500" />
                        </button>
                      </div>
                    </div>
                </>
              );
            })()}
          </div>

          {/* Sales Target */}
          <div className="bg-white rounded-lg border border-[#e6e6e6] p-4">
            <div className="mb-4">
              <h3 className="text-lg font-semibold text-gray-900">{tSalesDetails('salesTarget')}</h3>
            </div>
            
            {(() => {
              const totalTargetPages = Math.ceil(salesTargets.length / targetsPerPage);
              const fromTarget = (targetPage - 1) * targetsPerPage + 1;
              const toTarget = Math.min(targetPage * targetsPerPage, salesTargets.length);
              const paginatedTargets = salesTargets.slice((targetPage - 1) * targetsPerPage, targetPage * targetsPerPage);
              
              return (
                <>
                  <div className="overflow-x-auto rounded-lg border border-[#e6e6e6]">
                    <table className="w-full">
                      <thead>
                        <tr className="bg-gray-100 border-b border-[#e6e6e6]">
                          <th className="text-left py-3 px-4 text-xs font-semibold text-gray-500 uppercase tracking-wider">{tSalesDetails('columns.period')}</th>
                          <th className="text-right py-3 px-4 text-xs font-semibold text-gray-500 uppercase tracking-wider">{tSalesDetails('columns.goal', { currency: userCurrency })}</th>
                          <th className="text-right py-3 px-4 text-xs font-semibold text-gray-500 uppercase tracking-wider">{tSalesDetails('columns.achieved', { currency: userCurrency })}</th>
                          <th className="text-right py-3 px-4 text-xs font-semibold text-gray-500 uppercase tracking-wider">{tSalesDetails('columns.unitsSold')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {paginatedTargets.map((target, idx) => (
                          <tr key={idx} className="border-b border-[#e6e6e6] transition-colors">
                            <td className="py-3 px-4 text-xs font-medium text-gray-900">{target.period}</td>
                            <td className="py-3 px-4 text-xs text-black text-right">{formatCurrencyAmount(target.goal)}</td>
                            <td className="py-3 px-4 text-xs text-black text-right">{formatCurrencyAmount(progressFor(target).achieved)}</td>
                            <td className="py-3 px-4 text-xs text-black text-right">{progressFor(target).unitsSold} {tSalesDetails('units')}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {salesTargets.length > 0 && (
                    <div className="flex flex-col md:flex-row md:items-center md:justify-between mt-5 gap-2">
                      {/* Left: Showing X to Y of Z */}
                      <div className="text-sm text-gray-500">
                        {tSalesDetails('pagination.showing', { from: fromTarget, to: toTarget, total: salesTargets.length })}
                      </div>
                      {/* Right: Pagination Controls */}
                      <div className="flex items-center gap-3">
                        <button
                          className="p-2 rounded-lg hover:bg-gray-100 disabled:opacity-50 disabled:cursor-not-allowed"
                          onClick={() => setTargetPage(p => Math.max(1, p - 1))}
                          disabled={targetPage === 1 || totalTargetPages === 0}
                          aria-label={tSalesDetails('previousPage')}
                        >
                          <ChevronLeft className="w-4 h-4 text-gray-500" />
                        </button>
                        {totalTargetPages > 0 &&
                          getVisiblePageNumbers(targetPage, totalTargetPages).map((pageNum) => (
                            <button
                              key={pageNum}
                              className={`px-3 py-2 rounded-lg font-semibold text-sm transition ${
                                pageNum === targetPage
                                  ? 'bg-[#0a61d7] text-white'
                                  : 'bg-white text-[#0a61d7] hover:bg-[#f7faff]'
                              }`}
                              onClick={() => setTargetPage(pageNum)}
                            >
                              {pageNum}
                            </button>
                          ))}
                        <button
                          className="p-2 rounded-lg hover:bg-gray-100 disabled:opacity-50 disabled:cursor-not-allowed"
                          onClick={() => setTargetPage(p => Math.min(totalTargetPages, p + 1))}
                          disabled={targetPage === totalTargetPages || totalTargetPages === 0}
                          aria-label={tSalesDetails('nextPage')}
                        >
                          <ChevronRight className="w-4 h-4 text-gray-500" />
                        </button>
                      </div>
                    </div>
                  )}
                </>
              );
            })()}
          </div>
          </div>
        </div>
      </div>
    </div>
  );
}
