'use client';
import { SkeletonOrdersPage } from '@/components/skeleton/SkeletonOrdersPage';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { Download, Archive, Eye, Check, RefreshCw, Plus, LayoutGrid } from 'lucide-react';
import { formatCurrency, getDefaultCurrency } from '@/utils/currencyUtils';
import { parseNumberByCurrency } from '@/config/currencyConfig';
import OrdersCards from '@/components/ordershipment/OrdersCards';
import { calculateNetOrderAmount } from '@/utils/orderCalculations';
import OrdersGPS from '@/components/ordershipment/OrdersGPS';
import OrdersTable from '@/components/ordershipment/OrdersTable';
import { Order, OrderTableRow } from '@/types/order';
import { calculateOrderTotalAmount } from '@/utils/orderCalculations';
import * as XLSX from 'xlsx';
import { useUserStore } from '@/store/userStore';
import { OrdersTourBanner } from '@/components/tours/OrdersTourBanner';
import { usePendingDashboardTourStart } from '@/hooks/usePendingDashboardTourStart';
import { useOrdersTranslations } from '@/hooks/useOrdersTranslations';

export default function OrdersPage() {
  const { tList } = useOrdersTranslations();
  const pathname = usePathname();
  const user = useUserStore(state => state.user);
  const [orders, setOrders] = useState<Order[]>([]);
  const [showArchivedModal, setShowArchivedModal] = useState(false);
  const [archivedOrders, setArchivedOrders] = useState<Order[]>([]);
  const userCurrency = (useUserStore.getState().user?.currency) || getDefaultCurrency();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showOverlay, setShowOverlay] = useState(false);
  const [overlayMessage, setOverlayMessage] = useState('');
  const [isSlidingIn, setIsSlidingIn] = useState(false);
  const [isSlidingOut, setIsSlidingOut] = useState(false);
  const overlayTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const hasLoadedOrdersRef = useRef(false);
  const fetchAbortRef = useRef<AbortController | null>(null);
  const fetchGenerationRef = useRef(0);

  // Unified fetch function (used on load and by Refresh button).
  // Abort + generation guard: an older in-flight list response must not overwrite
  // a newer one after offer activate/deactivate + soft-nav back.
  const fetchOrders = useCallback(async () => {
    fetchAbortRef.current?.abort();
    const controller = new AbortController();
    fetchAbortRef.current = controller;
    const generation = ++fetchGenerationRef.current;

    try {
      setLoading(true);
      if (overlayTimeoutRef.current) {
        clearTimeout(overlayTimeoutRef.current);
      }
      if (hasLoadedOrdersRef.current) {
        setIsSlidingOut(false);
        setIsSlidingIn(true);
        setOverlayMessage(tList('refreshingOverlay'));
      } else {
        setIsSlidingIn(true);
        setOverlayMessage(tList('loadingOverlay'));
      }

      const ts = Date.now();
      // For backward compatibility, fetch orders without userId if user not authenticated
      const url = user?.id
        ? `/api/orders?userId=${user.id}&limit=1000&_=${ts}`
        : `/api/orders?limit=1000&_=${ts}`;
      const response = await fetch(url, { cache: 'no-store', signal: controller.signal });
      if (!response.ok) {
        throw new Error('Failed to fetch orders');
      }
      const data = await response.json();
      if (generation !== fetchGenerationRef.current) return;
      const list: Order[] = data.orders || [];
      setOrders(list);
      hasLoadedOrdersRef.current = true;
      setOverlayMessage(tList('loadedOverlay', { count: list.length }));
      setError(null);
    } catch (err) {
      if (controller.signal.aborted || generation !== fetchGenerationRef.current) return;
      setError(err instanceof Error ? err.message : tList('errorOverlay'));
      setOrders([]);
      setOverlayMessage(tList('errorOverlay'));
    } finally {
      if (generation !== fetchGenerationRef.current) return;
      setLoading(false);
      // Complete slide-in animation and show overlay
      setTimeout(() => {
        if (generation !== fetchGenerationRef.current) return;
        setIsSlidingIn(false);
        setShowOverlay(true);
      }, 1500);
      // Auto-hide overlay after 2.5 seconds
      overlayTimeoutRef.current = setTimeout(() => {
        if (generation !== fetchGenerationRef.current) return;
        setIsSlidingOut(true);
        setShowOverlay(false);
        setTimeout(() => {
          setIsSlidingOut(false);
        }, 500);
      }, 2500);
    }
  }, [user?.id, tList]);

  // Refetch whenever this list route is active (mount, soft-nav return, offer edits).
  // Pathname is the source of truth so a preserved client tree still refreshes.
  useEffect(() => {
    if (!pathname) return;
    const onOrdersList =
      /\/orders\/?$/.test(pathname) || pathname.endsWith('/orders');
    if (!onOrdersList) return;
    void fetchOrders();
    return () => {
      fetchGenerationRef.current += 1;
      fetchAbortRef.current?.abort();
      if (overlayTimeoutRef.current) {
        clearTimeout(overlayTimeoutRef.current);
      }
    };
  }, [pathname, fetchOrders]);

  // Also refresh when the tab/window becomes visible again (offer edited in another tab).
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      if (!hasLoadedOrdersRef.current) return;
      const onOrdersList =
        !!pathname &&
        (/\/orders\/?$/.test(pathname) || pathname.endsWith('/orders'));
      if (!onOrdersList) return;
      void fetchOrders();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [fetchOrders, pathname]);

  usePendingDashboardTourStart('orders', { ready: !loading && !error });

  const fetchArchived = async () => {
    try {
      const ts = Date.now();
      const url = user?.id
        ? `/api/orders?userId=${user.id}&archived=1&limit=1000&_=${ts}`
        : `/api/orders?archived=1&limit=1000&_=${ts}`;
      const response = await fetch(url);
      if (!response.ok) throw new Error('Failed to fetch archived orders');
      const data = await response.json();
      setArchivedOrders(data.orders || []);
    } catch {}
  };

  const orderToTableRow = (order: Order): OrderTableRow => {
    return {
      id: order.id,
      orderId: order.orderId,
      buyerId: order.buyerId,
      buyerName: order.contactPerson,
      orderDate: new Date(order.orderDate).toISOString(), // Convert string to Date first
      orderStatus: order.orderStatus,
      paymentStatus: order.paymentStatus,
      totalAmount: order.totalAmount.toString(),
 // Use user's currency instead of order's
      items: `${order.orderItems.length} items`,
      deliveryMethod: order.deliveryMethod,
      trackingNumber: order.trackingNumber,
      createdAt: new Date(order.createdAt).toISOString(), // Convert string to Date first
      updatedAt: new Date(order.updatedAt).toISOString()  // Convert string to Date first
    };
  };

  // Export current orders to XLSX (parent-level export)
  const exportOrdersXLSX = () => {
    try {
      // Shape rows with human-friendly headers
      const rows = orders.map(o => ({
        OrderID: o.orderId,
        Buyer: o.contactPerson,
        OrderDate: new Date(o.orderDate).toISOString().split('T')[0],
        Status: o.orderStatus,
        PaymentStatus: o.paymentStatus,
        Items: o.orderItems.length,
        TotalAmount: Number(calculateOrderTotalAmount(o)),
        DeliveryMethod: o.deliveryMethod,
        TrackingNumber: o.trackingNumber || ''
      }));

      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.json_to_sheet(rows);
      XLSX.utils.book_append_sheet(wb, ws, 'Orders');
      XLSX.writeFile(wb, `orders_${new Date().toISOString().split('T')[0]}.xlsx`);
    } catch (_) {
      // noop per user preference to avoid console logs
    }
  };

  const handleExportXLSX = (workbook: XLSX.WorkBook, filename: string) => {
    XLSX.writeFile(workbook, filename);
  };

  if (loading && !hasLoadedOrdersRef.current) {
    return <SkeletonOrdersPage />;
  }

  return (
    <div className="flex min-h-full w-full min-w-0 flex-col bg-gradient-to-b from-gray-50 to-white p-4">
      <div className="w-full min-w-0">
        {/* Header Section */}
        <OrdersTourBanner />

        <div className="mb-4">
          <div className="flex min-w-0 flex-col gap-4 @5xl/main:flex-row @5xl/main:items-center @5xl/main:justify-between">
            <div className="min-w-0" data-tour="orders-page-header">
              <h1 className="truncate text-2xl font-bold text-gray-900">{tList('title')}</h1>
            </div>
            <div className="flex w-full min-w-0 flex-col gap-2 @4xl/main:flex-row @4xl/main:flex-wrap @4xl/main:items-center @5xl/main:w-auto" data-tour="orders-actions">
              <button type="button" onClick={fetchOrders} disabled={loading} className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#e6e6e6] bg-white px-4 py-2 text-sm font-medium text-black transition hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-50 @4xl/main:w-auto">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            {tList('refresh')}
          </button>
              <button
                onClick={async () => { await fetchArchived(); setShowArchivedModal(true); }}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#e6e6e6] bg-white px-4 py-2 text-sm font-medium text-black transition hover:bg-gray-100 @4xl/main:w-auto"
              >
                <Archive className="h-4 w-4" />
                {tList('archivedOrders')}
              </button>
              <Link
                href="/products/heatmap"
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#e6e6e6] bg-white px-4 py-2 text-sm font-medium text-black transition hover:bg-gray-100 @4xl/main:w-auto"
              >
                <LayoutGrid className="h-4 w-4" />
                {tList('openHeatmap')}
              </Link>
              <button
                onClick={exportOrdersXLSX}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#e6e6e6] bg-white px-4 py-2 text-sm font-medium text-black transition hover:bg-gray-100 @4xl/main:w-auto"
              >
                <Download className="h-4 w-4" />
                {tList('exportData')}
              </button>
              <Link
                href="/orders/new"
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#0a61d7] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#0851b8] @4xl/main:w-auto"
              >
                <Plus className="h-4 w-4" />
                {tList('createOrder')}
              </Link>
            </div>
          </div>
        </div>

        {/* Error State */}
        {error && !loading && (
          <div className="text-center py-12">
            <div className="text-red-600 mb-4">
              <p className="text-lg font-semibold">{tList('errorTitle')}</p>
              <p className="text-sm">{error}</p>
            </div>
            <button
              onClick={() => window.location.reload()}
              className="px-4 py-2 bg-[#0a61d7] text-white rounded-lg hover:bg-[#0851b8] transition-colors"
            >
              {tList('retry')}
            </button>
          </div>
        )}

        {/* Orders Content — keep mounted while loading so product-tour anchors exist */}
        {!error && (
          <>
            {/* Map and metrics share one responsive row with matching height. */}
            <div className="mb-3 grid min-w-0 grid-cols-1 items-stretch gap-3 @5xl/main:grid-cols-2">
              <div className="min-h-0 min-w-0" data-tour="orders-map"><OrdersGPS orders={orders} /></div>
              <div className="min-w-0" data-tour="orders-cards"><OrdersCards orders={orders} /></div>
            </div>

            {/* Orders Table Section */}
            <OrdersTable
              orders={orders}
              setOrdersAction={setOrders}
              onExportXLSXAction={handleExportXLSX}
              orderToTableRowAction={orderToTableRow}
              onRefreshAction={fetchOrders}
            />
          </>
        )}

        {/* Data Status Overlay */}
        {(showOverlay || isSlidingIn || isSlidingOut) && (
          <div className={`fixed top-20 right-6 z-50 bg-white border border-green-300 rounded-lg shadow-lg p-4 min-w-[280px] transform transition-all duration-500 ease-out ${
            isSlidingIn ? 'translate-x-0 opacity-100' : 
            isSlidingOut ? 'translate-x-full opacity-0' : 
            'translate-x-full opacity-0'
          }`}>
            <div className="flex items-center gap-3">
              {loading ? (
                <div className="w-5 h-5 border-2 border-[#0a61d7] border-t-transparent rounded-full animate-spin"></div>
              ) : (
                <div className="w-6 h-6 bg-green-500 rounded-full flex items-center justify-center">
                  <Check className="w-4 h-4 text-white" />
                </div>
              )}
              <div>
                <p className="text-sm font-medium text-gray-900">{overlayMessage}</p>
                <p className="text-xs text-gray-500">
                  {loading ? tList('pleaseWait') : orders.length === 1 ? tList('ordersLoaded', { count: orders.length }) : tList('ordersLoadedPlural', { count: orders.length })}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Archived Modal */}
        {showArchivedModal && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
            <div className="bg-white rounded-lg border border-[#e6e6e6] w-[95vw] max-w-4xl max-h-[85vh] overflow-hidden">
              <div className="p-4 border-b flex items-center justify-between">
                <h3 className="text-lg font-semibold text-gray-900">{tList('archivedTitle')}</h3>
                <button onClick={() => setShowArchivedModal(false)} className="px-4 py-2 border border-[#e6e6e6] rounded-lg text-sm text-gray-700 hover:bg-gray-100">{tList('close')}</button>
              </div>
              <div className="p-4 overflow-auto" style={{maxHeight:'70vh'}}>
                {archivedOrders.length === 0 ? (
                  <div className="text-center text-gray-500 text-sm py-8">{tList('noArchived')}</div>
                ) : (
                  <ul className="divide-y divide-gray-200">
                    {archivedOrders.map((o) => (
                      <li key={o.id} className="py-3 flex items-center justify-between">
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-gray-900">{o.orderId}</div>
                          <div className="text-xs text-gray-500">
                            {o.contactPerson} • {new Date(o.orderDate).toLocaleDateString()} • {tList('itemsCount', { count: o.orderItems.length })}
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          <div className="text-sm font-semibold text-[#0a61d7]">
                            {formatCurrency(parseNumberByCurrency(String(calculateNetOrderAmount(o)), userCurrency), userCurrency)}
                          </div>
                          <button
                            onClick={() => window.location.href = `/orders/details/${o.orderId}`}
                            className="px-3 py-1 text-sm text-[#0a61d7] border border-[#e6e6e6] rounded-lg hover:bg-gray-50 inline-flex items-center gap-1"
                          >
                            <Eye className="w-4 h-4" /> {tList('view')}
                          </button>
                          <button
                            onClick={async () => {
                              await fetch('/api/orders', {
                                method: 'PUT',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ orderId: o.orderId, unarchive: true, userId: user?.id })
                              });
                              // Move back to active list immediately
                              setArchivedOrders(prev => prev.filter(x => x.orderId !== o.orderId));
                              setOrders(prev => [{ ...o, archivedAt: null }, ...prev]);
                            }}
                            className="px-3 py-1 text-sm text-gray-700 border border-[#e6e6e6] rounded-lg hover:bg-gray-50"
                          >
                            {tList('unarchive')}
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
