'use client';
import React, { useState, useRef, useLayoutEffect, useEffect, useCallback, useMemo } from "react";
import { useRouter } from 'next/navigation';
import { Search, Edit, Filter, ChevronDown, ChevronLeft, ChevronRight, Archive, Trash, Trash2, ShoppingCart, AlertCircle, Loader2, Calendar, Download, X } from "lucide-react";
import * as XLSX from 'xlsx';
import { useUserStore } from '@/store/userStore';
import { formatDateLong } from '@/utils/dateUtils';
import { formatCurrency, getDefaultCurrency } from '@/utils/currencyUtils';
import { Order, OrderTableRow } from '@/types/order';
import { calculateNetOrderAmount } from '@/utils/orderCalculations';
import { useOrdersTranslations } from '@/hooks/useOrdersTranslations';
import { TABLE_PAGE_SIZE, getVisiblePageNumbers } from '@/utils/tablePagination';
import { buildLoadingRows, downloadLoadingDocx, downloadLoadingPdf } from '@/utils/orderedItemsLoadingExport';

/** Order totals arrive from the API as numeric decimal values, not locale-formatted input. */
function formatOrderTableTotal(value: number | string | null | undefined, currency: string): string {
  const amount = Number(value ?? 0);
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  if (currency === 'IDR') {
    return `Rp${safeAmount.toLocaleString('id-ID', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }
  return formatCurrency(safeAmount, currency);
}

const statusTabs = [
  { label: "All" },
  { label: "Pending" },
  { label: "Confirmed" },
  { label: "Packed" },
  { label: "Shipped" },
  { label: "Delivered" },
  { label: "Failed" },
  { label: "Cancelled" },
  { label: "Returned" },
];

const paymentTabs = [
  { label: "All" },
  { label: "Unpaid" },
  { label: "Paid" },
];

const deliveryMethodTabs = [
  { label: "All Methods" },
  { label: "Self Pickup" },
  { label: "Seller/Distributor Delivery" },
  { label: "Buyer-arranged Courier" },
];

const bulkOrderStatusOptions = [
  'Pending',
  'Confirmed',
  'Packed',
  'Shipped',
  'Delivered',
  'Failed',
  'Cancelled',
  'Returned',
] as const;

const bulkPaymentStatusOptions = ['Unpaid', 'Paid'] as const;

function orderTimestamp(order: Order): number | null {
  const date = order.orderDate instanceof Date ? order.orderDate : new Date(order.orderDate);
  const time = date.getTime();
  return Number.isNaN(time) ? null : time;
}

function orderDay(order: Order): string | null {
  const time = orderTimestamp(order);
  if (time == null) return null;
  const date = new Date(time);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export default function OrdersTable({ 
  orders = [], 
  setOrdersAction, 
  onExportXLSXAction, 
  orderToTableRowAction,
  onRefreshAction,
}: { 
  orders?: Order[]; 
  setOrdersAction?: (fn: (prev: Order[]) => Order[]) => void; 
  onExportXLSXAction?: (wb: XLSX.WorkBook, filename: string) => void; 
  orderToTableRowAction: (order: Order) => OrderTableRow;
  onRefreshAction?: () => void;
}) {
  const {
    tShared,
    tTable,
    translateStatusTab,
    translateOrderStatus,
    translatePaymentStatus,
    translatePaymentTab,
    translateDeliveryMethod,
  } = useOrdersTranslations();
  const user = useUserStore(state => state.user);
  
  // Get user currency for display - safe to use on both server and client
  const userCurrency = user?.currency || getDefaultCurrency();
  
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [showLoadingModal, setShowLoadingModal] = useState(false);
  const [loadingExportBusy, setLoadingExportBusy] = useState(false);
  const [loadingExportFormat, setLoadingExportFormat] = useState<"pdf" | "docx" | null>(null);
  const [loadingExportError, setLoadingExportError] = useState("");
  const [loadingFrom, setLoadingFrom] = useState("");
  const [loadingTo, setLoadingTo] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [selectedStatusTab, setSelectedStatusTab] = useState("All");
  const [selectedPaymentTab, setSelectedPaymentTab] = useState("All");
  const [selectedDeliveryMethod, setSelectedDeliveryMethod] = useState("All Methods");
  const [showFilterDropdown, setShowFilterDropdown] = useState(false);
  const [showPaymentDropdown, setShowPaymentDropdown] = useState(false);
  const [showDeliveryDropdown, setShowDeliveryDropdown] = useState(false);
  
  const router = useRouter();
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [indicatorStyle, setIndicatorStyle] = useState({ left: 0, width: 0 });
  const rowsPerPage = TABLE_PAGE_SIZE;

  const datedOrders = useMemo(() => {
    const list = Array.isArray(orders) ? orders : [];
    if (!dateFrom && !dateTo) return list;
    return list
      .filter((order) => { const day = orderDay(order); return day !== null && (!dateFrom || day >= dateFrom) && (!dateTo || day <= dateTo); })
      .sort((a, b) => (orderTimestamp(a) ?? 0) - (orderTimestamp(b) ?? 0));
  }, [orders, dateFrom, dateTo]);

  const companyName = useUserStore(state => state.user?.company?.name) || 'Distributor';
  const validLoadingDates = Boolean(loadingFrom && loadingTo && loadingFrom <= loadingTo);
  const exportFreshLoadingManifest = async (format: 'pdf' | 'docx') => {
    if (!validLoadingDates || loadingExportBusy) return;
    setLoadingExportBusy(true);
    setLoadingExportFormat(format);
    setLoadingExportError('');
    try {
      // Never export the potentially stale dashboard snapshot. Fetch current
      // statuses and order lines from the authenticated Orders API.
      const freshOrders: Order[] = [];
      let pageNumber = 1;
      let pageCount = 1;
      do {
        const params = new URLSearchParams({ page: String(pageNumber), limit: '1000', _: String(Date.now()) });
        if (user?.id) params.set('userId', String(user.id));
        const response = await fetch(`/api/orders?${params.toString()}`, { cache: 'no-store' });
        if (!response.ok) throw new Error(tTable('orderedItemsLoading.fetchFailed', { status: response.status }));
        const payload = await response.json();
        const batch = Array.isArray(payload) ? payload : payload.orders;
        if (!Array.isArray(batch)) throw new Error(tTable('orderedItemsLoading.unexpectedResponse'));
        freshOrders.push(...batch as Order[]);
        pageCount = Math.ceil(Number(payload.pagination?.total ?? freshOrders.length) / 1000);
        pageNumber++;
      } while (pageNumber <= pageCount);
      const manifest = buildLoadingRows(freshOrders, loadingFrom, loadingTo);
      if (!manifest.rows.length) {
        setLoadingExportError(tTable('orderedItemsLoading.noEligibleItems'));
        return;
      }
      if (format === 'pdf') downloadLoadingPdf(companyName, loadingFrom, loadingTo, manifest.rows, manifest.orderCount, manifest.missingSkus);
      else await downloadLoadingDocx(companyName, loadingFrom, loadingTo, manifest.rows, manifest.orderCount, manifest.missingSkus);
    } catch (error) {
      setLoadingExportError(error instanceof Error ? error.message : tTable('orderedItemsLoading.generateFailed'));
    } finally {
      setLoadingExportBusy(false);
      setLoadingExportFormat(null);
    }
  };

  const netTotalByOrderId = new Map(datedOrders.map(order => [order.orderId, calculateNetOrderAmount(order)]));
  const tableRows = datedOrders.map(orderToTableRowAction);
  
  let filteredOrders = tableRows;
  
  // Apply status filter
  if (selectedStatusTab !== "All") {
    filteredOrders = filteredOrders.filter((o: OrderTableRow) => o.orderStatus === selectedStatusTab);
  }
  
  // Apply payment filter
  if (selectedPaymentTab !== "All") {
    filteredOrders = filteredOrders.filter((o: OrderTableRow) => o.paymentStatus === selectedPaymentTab);
  }
  
  // Apply delivery method filter
  if (selectedDeliveryMethod !== "All Methods") {
    filteredOrders = filteredOrders.filter((o: OrderTableRow) => o.deliveryMethod === selectedDeliveryMethod);
  }
  
  // Search order identifiers, buyer details, tracking numbers, and the products in each order.
  if (search && search.trim().length > 0) {
    const sanitizedSearch = search.trim().toLowerCase();
    const ordersById = new Map(datedOrders.map((order) => [order.orderId, order]));
    filteredOrders = filteredOrders.filter((row: OrderTableRow) => {
      const order = ordersById.get(row.orderId);
      const matchesOrder =
        String(row.orderId || '').toLowerCase().includes(sanitizedSearch) ||
        String(row.buyerName || '').toLowerCase().includes(sanitizedSearch) ||
        String(row.trackingNumber || '').toLowerCase().includes(sanitizedSearch);
      const matchesProduct = (order?.orderItems ?? []).some((item) =>
        [
          item.productName,
          item.productNameSnapshot,
          item.productSkuSnapshot,
          item.variantNameSnapshot,
        ].some((value) => String(value || '').toLowerCase().includes(sanitizedSearch)),
      );
      return matchesOrder || matchesProduct;
    });
  }
  
  const emptyMessage = datedOrders.length === 0
    ? (dateFrom || dateTo ? tTable('emptyOnDate') : tTable('empty'))
    : tTable('noMatchingResults');

  const totalRows = filteredOrders.length;
  const totalPages = Math.max(1, Math.ceil(totalRows / rowsPerPage));
  const pagedOrders = filteredOrders.slice((page - 1) * rowsPerPage, page * rowsPerPage);
  const fromRow = totalRows === 0 ? 0 : (page - 1) * rowsPerPage + 1;
  const toRow = Math.min(page * rowsPerPage, totalRows);

  const [selectedOrders, setSelectedOrders] = useState<string[]>([]); // stores orderId values
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [orderToDelete, setOrderToDelete] = useState<OrderTableRow | null>(null);
  const [isBulkDelete, setIsBulkDelete] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [showBulkOrderStatusDropdown, setShowBulkOrderStatusDropdown] = useState(false);
  const [showBulkPaymentStatusDropdown, setShowBulkPaymentStatusDropdown] = useState(false);
  const [isBulkUpdating, setIsBulkUpdating] = useState(false);
  const [insufficientStockMessage, setInsufficientStockMessage] = useState<string | null>(null);
  const showStockError = (message: string): boolean => {
    if (!/insufficient stock/i.test(message)) return false;
    setInsufficientStockMessage(message);
    return true;
  };
  
  // Handle tab indicator animation
  useLayoutEffect(() => {
    if (tabRefs.current.length > 0) {
      const activeTab = tabRefs.current.find((tab, index) => 
        statusTabs[index]?.label === selectedStatusTab
      );
      if (activeTab) {
        setIndicatorStyle({
          left: activeTab.offsetLeft,
          width: activeTab.offsetWidth,
        });
      }
    }
  }, [selectedStatusTab]);

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'Pending': return 'bg-yellow-100 text-yellow-500';
      case 'Confirmed': return 'bg-blue-100 text-blue-500';
      case 'Packed': return 'bg-purple-100 text-purple-500';
      case 'Shipped': return 'bg-indigo-100 text-indigo-500';
      case 'Delivered': return 'bg-green-100 text-green-500';
      case 'Received': return 'bg-green-100 text-green-500';
      case 'Failed': return 'bg-red-100 text-red-500';
      case 'Cancelled': return 'bg-red-100 text-red-500';
      case 'Returned': return 'bg-orange-100 text-orange-500';
      default: return 'bg-gray-100 text-gray-500';
    }
  };

  const getPaymentStatusColor = (status: string) => {
    switch (status) {
      case 'Unpaid': return 'bg-red-100 text-red-500';
      case 'Paid': return 'bg-green-100 text-green-500';
      default: return 'bg-gray-100 text-gray-500';
    }
  };

  const handleExport = () => {
    if (!user?.id) {
      return;
    }
    
    if (onExportXLSXAction) {
      try {
        const wb = XLSX.utils.book_new();
        const ws = XLSX.utils.json_to_sheet(filteredOrders);
        XLSX.utils.book_append_sheet(wb, ws, "Orders");
        onExportXLSXAction(wb, `orders_${new Date().toISOString().split('T')[0]}.xlsx`);
      } catch (error) {
      }
    }
  };

  const handleOrderClick = (order: OrderTableRow) => {
    // Validate orderId format before navigation
    if (!order.orderId || typeof order.orderId !== 'string') {
      return;
    }
    
    // Navigate to order details page using orderId instead of id
    router.push(`/orders/details/${order.orderId}`);
  };

  const handleOrderSelect = (orderId: string) => {
    if (isBulkUpdating) return;
    setSelectedOrders(prev => 
      prev.includes(orderId) 
        ? prev.filter(id => id !== orderId)
        : [...prev, orderId]
    );
  };

  const handleRowClick = (orderId: string, event: React.MouseEvent) => {
    if (isBulkUpdating) return;
    // Don't trigger row selection if clicking on action buttons or checkbox
    if ((event.target as HTMLElement).closest('button') || (event.target as HTMLElement).closest('th')) {
      return;
    }
    handleOrderSelect(orderId);
  };

  // Check if all filtered orders are selected (not just current page)
  const allFilteredOrderIds = React.useMemo(() => 
    filteredOrders.map(order => order.orderId), 
    [filteredOrders]
  );
  const allFilteredSelected = React.useMemo(() => 
    allFilteredOrderIds.length > 0 && allFilteredOrderIds.every(id => selectedOrders.includes(id)),
    [allFilteredOrderIds, selectedOrders]
  );

  const selectedCancelledOrderIds = useMemo(
    () =>
      selectedOrders.filter((orderId) => {
        const order = filteredOrders.find((o) => o.orderId === orderId);
        return order?.orderStatus === 'Cancelled';
      }),
    [selectedOrders, filteredOrders],
  );

  const handleSelectAll = () => {
    if (isBulkUpdating) return;
    if (allFilteredSelected) {
      // Deselect all filtered orders
      setSelectedOrders(prev => prev.filter(id => !allFilteredOrderIds.includes(id)));
    } else {
      // Select all filtered orders (add to existing selection)
      setSelectedOrders(prev => {
        const newSelection = [...prev];
        allFilteredOrderIds.forEach(id => {
          if (!newSelection.includes(id)) {
            newSelection.push(id);
          }
        });
        return newSelection;
      });
    }
  };

  const bulkUpdateSelectedOrders = async (
    field: 'orderStatus' | 'paymentStatus',
    value: string,
  ) => {
    if (selectedOrders.length === 0 || !user?.id || isBulkUpdating) return;

    const batchOrderIds = [...new Set(selectedOrders)];
    setIsBulkUpdating(true);
    setShowBulkOrderStatusDropdown(false);
    setShowBulkPaymentStatusDropdown(false);

    try {
      const response = await fetch('/api/orders', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(field === 'orderStatus'
            ? { bulkOrderStatus: true, orderStatus: value }
            : { bulkPaymentStatus: true, paymentStatus: value }),
          orderIds: batchOrderIds,
          userId: user.id,
        }),
      });
      const result = (await response.json().catch(() => ({}))) as {
        error?: string;
        successfulOrderIds?: string[];
        failedOrderIds?: string[];
      };
      if (!response.ok) {
        throw new Error(result.error || `Request failed (${response.status})`);
      }

      const successes = Array.isArray(result.successfulOrderIds) ? result.successfulOrderIds : batchOrderIds;
      const failures = Array.isArray(result.failedOrderIds) ? result.failedOrderIds : [];

      if (successes.length > 0 && setOrdersAction) {
        setOrdersAction((previous) => previous.map((order) =>
          successes.includes(order.orderId) ? { ...order, [field]: value } : order,
        ));
      }
      setSelectedOrders((previous) => previous.filter((orderId) => !successes.includes(orderId)));

      if (failures.length > 0) {
        // A partial batch can fail because stock is insufficient for one order.
        const message = result.error || tTable('bulkActions.updatePartialSuccess', { success: successes.length, failed: failures.length });
        if (!showStockError(message)) alert(message);
      }
      if (successes.length > 0) onRefreshAction?.();
    } catch (error) {
      const detail = error instanceof Error ? error.message : '';
      const message = detail || tTable('bulkActions.updateFailed', { count: batchOrderIds.length });
      if (!showStockError(message)) alert(message);
    } finally {
      setIsBulkUpdating(false);
    }
  };

  const handleBulkArchive = async () => {
    if (selectedOrders.length === 0 || !user?.id || isBulkUpdating) return;
    const batchOrderIds = [...new Set(selectedOrders)];
    setIsBulkUpdating(true);
    try {
      const response = await fetch('/api/orders', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ archiveOrderIds: batchOrderIds, userId: user.id }),
      });
      const result = (await response.json().catch(() => ({}))) as { error?: string; successfulOrderIds?: string[] };
      if (!response.ok) throw new Error(result.error || `Request failed (${response.status})`);
      const successes = Array.isArray(result.successfulOrderIds) ? result.successfulOrderIds : batchOrderIds;
      if (setOrdersAction && successes.length > 0) {
        setOrdersAction((previous) => previous.filter((order) => !successes.includes(order.orderId)));
      }
      setSelectedOrders((previous) => previous.filter((id) => !successes.includes(id)));
      if (successes.length > 0) onRefreshAction?.();
    } catch (error) {
      alert(error instanceof Error ? error.message : tTable('bulkActions.updateFailed', { count: batchOrderIds.length }));
    } finally {
      setIsBulkUpdating(false);
    }
  };

  const handleDelete = (order: OrderTableRow) => {
    if (order.orderStatus !== 'Cancelled') {
      return;
    }
    setOrderToDelete(order);
    setIsBulkDelete(false);
    setShowDeleteModal(true);
  };

  const handleDeleteCancel = useCallback(() => {
    setShowDeleteModal(false);
    setOrderToDelete(null);
    setIsBulkDelete(false);
    setDeleteError('');
  }, []);

  const handleDeleteConfirm = useCallback(async () => {
    const ordersToDelete = orderToDelete
      ? [orderToDelete.orderId]
      : selectedCancelledOrderIds;

    if (ordersToDelete.length === 0) {
      setShowDeleteModal(false);
      setOrderToDelete(null);
      return;
    }

    setIsDeleting(true);
    setDeleteError('');

    try {
      const res = await fetch('/api/orders', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderIds: ordersToDelete }),
      });
      const result = (await res.json().catch(() => ({}))) as {
        error?: string;
        deletedOrderIds?: string[];
      };
      if (!res.ok) throw new Error(result.error || `Failed to delete ${ordersToDelete.length} order(s)`);
      const deletedOrderIds = Array.isArray(result.deletedOrderIds) ? result.deletedOrderIds : ordersToDelete;

      if (!onRefreshAction && setOrdersAction) {
        setOrdersAction((prev) =>
          prev.filter((order) => !deletedOrderIds.includes(order.orderId))
        );
      }

      setSelectedOrders((prev) => prev.filter((id) => !deletedOrderIds.includes(id)));
      setOrderToDelete(null);

      if (page > 1 && pagedOrders.length <= ordersToDelete.length) {
        setPage(1);
      }

      setShowDeleteModal(false);
      setIsBulkDelete(false);

      if (onRefreshAction) {
        onRefreshAction();
      }
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : tTable('deleteFailed');
      setDeleteError(errorMessage);
    } finally {
      setIsDeleting(false);
    }
  }, [
    orderToDelete,
    selectedCancelledOrderIds,
    page,
    pagedOrders.length,
    setOrdersAction,
    onRefreshAction,
    tTable,
  ]);

  return (
    <div className="mx-auto mt-3 w-full min-w-0 rounded-lg border border-[#e6e6e6] bg-white p-4" data-tour="orders-table">
      {showLoadingModal && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4" role="presentation">
          <div role="dialog" aria-modal="true" aria-labelledby="ordered-items-modal-title" className="flex w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white text-gray-900 shadow-xl">
            <div className="flex items-center justify-between border-b border-gray-200 px-5 py-4">
              <h2 id="ordered-items-modal-title" className="text-lg font-semibold">{tTable('orderedItemsLoading.title')}</h2>
              <button type="button" aria-label={tTable("orderedItemsLoading.close")} onClick={() => setShowLoadingModal(false)}><X className="h-5 w-5" /></button>
            </div>
            <div className="space-y-4 px-5 py-5">
              <p className="text-sm text-gray-600">{tTable('orderedItemsLoading.description')}</p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-sm">{tTable('orderedItemsLoading.fromDate')}<input type="date" value={loadingFrom} max={loadingTo || undefined} onChange={e=>setLoadingFrom(e.target.value)} className="rounded-lg border border-gray-200 px-3 py-2" /></label>
                <label className="flex flex-col gap-1 text-sm">{tTable('orderedItemsLoading.toDate')}<input type="date" value={loadingTo} min={loadingFrom || undefined} onChange={e=>setLoadingTo(e.target.value)} className="rounded-lg border border-gray-200 px-3 py-2" /></label>
              </div>
              {!validLoadingDates && <p className="text-sm text-gray-600">{tTable('orderedItemsLoading.invalidDateRange')}</p>}
              {loadingExportError && <p role="alert" className="text-sm text-red-600">{loadingExportError}</p>}
            </div>
            <div className="flex flex-wrap justify-end gap-2 border-t border-gray-200 px-5 py-4">
              <button type="button" onClick={() => setShowLoadingModal(false)} className="rounded-lg border border-gray-200 px-4 py-2 text-sm">{tTable('orderedItemsLoading.cancel')}</button>
              <button type="button" disabled={!validLoadingDates || loadingExportBusy} onClick={() => void exportFreshLoadingManifest('docx')} className="inline-flex items-center gap-2 rounded-lg border border-[#0a61d7] px-4 py-2 text-sm font-medium text-[#0a61d7] disabled:opacity-50">{loadingExportFormat === "docx" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true"/> : <Download className="h-4 w-4"/>}{loadingExportFormat === "docx" ? tTable("orderedItemsLoading.preparingDocx") : tTable("orderedItemsLoading.downloadDocx")}</button>
              <button type="button" disabled={!validLoadingDates || loadingExportBusy} onClick={() => void exportFreshLoadingManifest('pdf')} className="inline-flex items-center gap-2 rounded-lg bg-[#0a61d7] px-4 py-2 text-sm font-medium text-white disabled:opacity-50">{loadingExportFormat === "pdf" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true"/> : <Download className="h-4 w-4"/>}{loadingExportFormat === "pdf" ? tTable("orderedItemsLoading.preparingPdf") : tTable("orderedItemsLoading.downloadPdf")}</button>
            </div>
          </div>
        </div>
      )}
      {/* Status Tabs - compact to label width; scroll horizontally when AI panel narrows the card */}
      <div className="mb-4 w-full min-w-0">
        <div className="flex w-full min-w-0 items-center gap-3">
        <div className="min-w-0 flex-1 overflow-x-auto">
          <div className="relative inline-flex w-max overflow-hidden rounded-lg bg-gray-100">
            {/* Sliding Indicator */}
            <div
              className="absolute top-0 h-full transition-all duration-300"
              style={{
                left: indicatorStyle.left,
                width: indicatorStyle.width,
                background: '#0a61d7',
                borderRadius: '0.75rem',
                zIndex: 1,
              }}
            />
            {statusTabs.map((tab, idx) => (
              <button
                key={tab.label}
                ref={(el) => { tabRefs.current[idx] = el; }}
                onClick={() => {
                  if (isBulkUpdating) return;
                  setSelectedStatusTab(tab.label);
                  setPage(1);
                  setSelectedOrders([]); // Reset selection when switching tabs
                }}
                className={`relative z-10 shrink-0 whitespace-nowrap px-4 py-2 text-[14px] font-medium transition-colors duration-200 focus:outline-none ${
                  selectedStatusTab === tab.label
                    ? 'text-white'
                    : 'text-gray-700 hover:text-[#0a61d7]'
                }`}
                style={{
                  background: 'transparent',
                  boxShadow: 'none',
                }}
              >
                {translateStatusTab(tab.label)}
              </button>
            ))}
          </div>
        </div>
        <button type="button" onClick={() => { setLoadingFrom(dateFrom); setLoadingTo(dateTo); setShowLoadingModal(true); }} className="ml-auto inline-flex shrink-0 items-center gap-2 rounded-lg border border-[#e6e6e6] bg-white px-3 py-2 text-sm font-medium text-gray-800 hover:bg-gray-50">
          <Download className="h-4 w-4" /> {tTable("orderedItemsLoading.button")}
        </button>
        </div>
      </div>
      
      {/* Search full width; filters stack below */}
      <div className="mb-4 flex w-full min-w-0 flex-col gap-3">
        <div className="relative w-full">
          <input
            type="text"
            placeholder={tTable('searchPlaceholder')}
            value={search}
            onChange={e => { setSearch(e.target.value); setPage(1); }}
            className="w-full rounded-lg border border-[#e6e6e6] bg-white py-2 pl-10 pr-4 text-sm text-black focus:outline-none focus:ring-2 focus:ring-[#0a61d7]"
            aria-label={tTable('searchAriaLabel')}
            maxLength={100}
          />
          <Search className="absolute left-3 top-2 h-5 w-5 text-gray-400" />
        </div>

        <div className="flex w-full min-w-0 flex-col gap-2 @4xl/main:flex-row @4xl/main:flex-wrap @4xl/main:items-center">
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#e6e6e6] bg-white px-3 py-2 text-sm text-gray-700">
            <Calendar className="h-4 w-4 text-gray-500" />
            <label htmlFor="orders-date-from">From</label>
            <input id="orders-date-from" type="date" value={dateFrom} max={dateTo || undefined} onChange={e => { setDateFrom(e.target.value); setSelectedOrders([]); setPage(1); }} className="bg-transparent text-sm text-black focus:outline-none" />
            <span className="text-gray-400">–</span>
            <label htmlFor="orders-date-to">To</label>
            <input id="orders-date-to" type="date" value={dateTo} min={dateFrom || undefined} onChange={e => { setDateTo(e.target.value); setSelectedOrders([]); setPage(1); }} className="bg-transparent text-sm text-black focus:outline-none" />
          </div>

          {/* Payment Status Filter */}
          <div className="relative w-full @4xl/main:w-auto">
            <button
              className="flex w-full items-center justify-between gap-1 whitespace-nowrap rounded-lg border border-[#e6e6e6] bg-white px-3 py-2 text-sm text-gray-700 hover:bg-gray-100 @4xl/main:w-auto @4xl/main:justify-start"
              onClick={() => {
                setShowPaymentDropdown(v => !v);
                setShowFilterDropdown(false);
                setShowDeliveryDropdown(false);
              }}
            >
              <span className="inline-flex items-center gap-1">
                <Filter className="h-4 w-4" />
                {translatePaymentTab(selectedPaymentTab)}
              </span>
              <ChevronDown className="ml-1 h-4 w-4 text-gray-500" />
            </button>
            {showPaymentDropdown && (
              <div className="absolute left-0 right-0 z-20 mt-2 rounded-lg border border-[#e6e6e6] bg-white shadow @4xl/main:right-auto @4xl/main:w-40">
                {paymentTabs.map(opt => (
                  <button
                    key={opt.label}
                    onClick={() => { setSelectedPaymentTab(opt.label); setPage(1); setShowPaymentDropdown(false); }}
                    className={`w-full px-4 py-2 text-left text-sm hover:bg-gray-100 ${selectedPaymentTab === opt.label ? 'font-bold text-[#0a61d7]' : 'text-gray-700'}`}
                  >
                    {translatePaymentTab(opt.label)}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Delivery Method Filter */}
          <div className="relative w-full @4xl/main:w-auto">
            <button
              className="flex w-full items-center justify-between gap-1 whitespace-nowrap rounded-lg border border-[#e6e6e6] bg-white px-3 py-2 text-sm text-gray-700 hover:bg-gray-100 @4xl/main:w-auto @4xl/main:justify-start"
              onClick={() => {
                setShowDeliveryDropdown(v => !v);
                setShowFilterDropdown(false);
                setShowPaymentDropdown(false);
              }}
            >
              <span className="inline-flex items-center gap-1">
                <Filter className="h-4 w-4" />
                {translateDeliveryMethod(selectedDeliveryMethod)}
              </span>
              <ChevronDown className="ml-1 h-4 w-4 text-gray-500" />
            </button>
            {showDeliveryDropdown && (
              <div className="absolute left-0 right-0 z-20 mt-2 rounded-lg border border-[#e6e6e6] bg-white shadow @4xl/main:right-auto @4xl/main:w-48">
                {deliveryMethodTabs.map(opt => (
                  <button
                    key={opt.label}
                    onClick={() => { setSelectedDeliveryMethod(opt.label); setShowDeliveryDropdown(false); }}
                    className={`w-full px-4 py-2 text-left text-sm hover:bg-gray-100 ${selectedDeliveryMethod === opt.label ? 'font-bold text-[#0a61d7]' : 'text-gray-700'}`}
                  >
                    {translateDeliveryMethod(opt.label)}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
      
      {/* Bulk Action Bar - match ProductTable style */}
      {(selectedOrders.length > 0 || isBulkUpdating) && (
        <div className="bg-white border border-[#e6e6e6] border-l-4 border-l-green-500 rounded-lg p-3 md:p-4 mb-2 shadow-sm flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="text-sm font-semibold text-green-700">
            {isBulkUpdating
              ? tTable('bulkActions.updating')
              : tTable('bulkActions.selected', { count: selectedOrders.length })}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <button
                type="button"
                disabled={isBulkUpdating}
                onClick={() => {
                  setShowBulkPaymentStatusDropdown(false);
                  setShowBulkOrderStatusDropdown((v) => !v);
                }}
                className={`inline-flex items-center gap-2 px-4 py-2 bg-green-600 text-white font-semibold text-sm rounded-lg hover:bg-green-700 transition-colors disabled:opacity-60 ${
                  showBulkOrderStatusDropdown ? 'ring-2 ring-green-300' : ''
                }`}
              >
                {tTable('bulkActions.setOrderStatus')}
                <ChevronDown className="w-4 h-4" />
              </button>
              {showBulkOrderStatusDropdown && (
                <div className="absolute left-0 md:right-0 md:left-auto mt-2 w-44 bg-white border border-[#e6e6e6] rounded-lg shadow-lg z-30 max-h-64 overflow-y-auto">
                  {bulkOrderStatusOptions.map((status) => (
                    <button
                      key={status}
                      type="button"
                      onClick={() => bulkUpdateSelectedOrders('orderStatus', status)}
                      className="w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-100 first:rounded-t-lg last:rounded-b-lg"
                    >
                      {translateOrderStatus(status)}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="relative">
              <button
                type="button"
                disabled={isBulkUpdating}
                onClick={() => {
                  setShowBulkOrderStatusDropdown(false);
                  setShowBulkPaymentStatusDropdown((v) => !v);
                }}
                className={`inline-flex items-center gap-2 px-4 py-2 bg-green-600 text-white font-semibold text-sm rounded-lg hover:bg-green-700 transition-colors disabled:opacity-60 ${
                  showBulkPaymentStatusDropdown ? 'ring-2 ring-green-300' : ''
                }`}
              >
                {tTable('bulkActions.setPaymentStatus')}
                <ChevronDown className="w-4 h-4" />
              </button>
              {showBulkPaymentStatusDropdown && (
                <div className="absolute left-0 md:right-0 md:left-auto mt-2 w-40 bg-white border border-[#e6e6e6] rounded-lg shadow-lg z-30">
                  {bulkPaymentStatusOptions.map((status) => (
                    <button
                      key={status}
                      type="button"
                      onClick={() => bulkUpdateSelectedOrders('paymentStatus', status)}
                      className="w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-100 first:rounded-t-lg last:rounded-b-lg"
                    >
                      {translatePaymentStatus(status)}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <button
              onClick={handleBulkArchive}
              disabled={isBulkUpdating}
              className="inline-flex items-center gap-2 px-4 py-2 bg-green-600 text-white font-semibold text-sm rounded-lg hover:bg-green-700 transition-colors disabled:opacity-60"
            >
              <Archive className="w-4 h-4" /> {tTable('bulkActions.archiveOrders')}
            </button>
            {/* Show delete button when cancelled orders are selected (even with mixed statuses) */}
            {selectedCancelledOrderIds.length > 0 && (
              <button
                onClick={() => {
                  setIsBulkDelete(true);
                  setOrderToDelete(null);
                  setShowDeleteModal(true);
                }}
                disabled={isBulkUpdating}
                className="inline-flex items-center gap-2 px-4 py-2 bg-red-600 text-white font-semibold text-sm rounded-lg hover:bg-red-700 transition-colors disabled:opacity-60"
              >
                <Trash className="w-4 h-4" /> {tTable('bulkActions.deleteCancelled')}
              </button>
            )}
          </div>
        </div>
      )}
      
      <div className="overflow-x-auto hidden md:block rounded-lg">
          <table className="min-w-full text-sm text-left whitespace-nowrap text-xs">
            <thead className="bg-gray-100 text-gray-500 whitespace-nowrap">
              <tr>
                <th className="py-3 px-4 font-medium uppercase">
                  <button
                    type="button"
                    disabled={isBulkUpdating}
                    onClick={handleSelectAll}
                    className={`w-4 h-4 border-2 rounded transition-all duration-200 flex items-center justify-center disabled:opacity-60 disabled:cursor-not-allowed ${
                      allFilteredSelected
                        ? 'bg-green-500 border-green-500'
                        : 'bg-white border-gray-300 hover:border-green-400'
                    }`}
                  >
                    {allFilteredSelected && (
                      <svg className="w-3 h-3 text-white" fill="currentColor" viewBox="0 0 20 20">
                        <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                      </svg>
                    )}
                  </button>
                </th>
                               <th className="py-3 px-4 font-medium uppercase">{tTable('columns.order')}</th>
                 <th className="py-3 px-4 font-medium uppercase">{tTable('columns.date')}</th>
                 <th className="py-3 px-4 font-medium uppercase">{tTable('columns.buyer')}</th>
                 <th className="py-3 px-4 font-medium uppercase">{tTable('columns.status')}</th>
                 <th className="py-3 px-4 font-medium uppercase">{tTable('columns.total')}</th>
                 <th className="py-3 px-4 font-medium uppercase">{tTable('columns.items')}</th>
                 <th className="py-3 px-4 font-medium uppercase">{tTable('columns.delivery')}</th>
                 <th className="py-3 px-4 font-medium uppercase">{tTable('columns.tracking')}</th>
                 <th className="py-3 px-4 font-medium uppercase">{tTable('columns.payment')}</th>
                 <th className="py-3 px-4 font-medium uppercase text-center">{tShared('actions')}</th>
              </tr>
            </thead>
            <tbody className="bg-white">
              {filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-12 text-center text-gray-500">
                    <div className="flex flex-col items-center gap-2">
                      <ShoppingCart className="w-12 h-12 text-gray-400" />
                      <p className="text-sm">{emptyMessage}</p>
                    </div>
                  </td>
                </tr>
              ) : (
              pagedOrders.map((order) => (
              <tr 
                key={order.orderId} 
                className={`border-b transition ${
                  isBulkUpdating ? 'cursor-default' : 'cursor-pointer'
                } ${
                  selectedOrders.includes(order.orderId) 
                    ? 'bg-blue-50' 
                    : 'hover:bg-gray-50'
                }`} 
                onClick={(e) => handleRowClick(order.orderId, e)}
              >
                <td className="py-3 px-4 text-xs">
                  <button
                    type="button"
                    disabled={isBulkUpdating}
                    onClick={() => handleOrderSelect(order.orderId)}
                    className={`w-4 h-4 border-2 rounded transition-all duration-200 flex items-center justify-center disabled:opacity-60 disabled:cursor-not-allowed ${
                      selectedOrders.includes(order.orderId)
                        ? 'bg-green-500 border-green-500'
                        : 'bg-white border-gray-300 hover:border-green-400'
                    }`}
                  >
                    {selectedOrders.includes(order.orderId) && (
                      <svg className="w-3 h-3 text-white" fill="currentColor" viewBox="0 0 20 20">
                        <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                      </svg>
                    )}
                  </button>
                </td>
                                 <td className="max-w-30 py-3 px-4 font-medium text-black truncate">{order.orderId}</td>
                 <td className="py-3 px-4 text-black">{formatDateLong(order.orderDate)}</td>
                 <td className="max-w-30 py-3 px-4 font-medium text-black truncate">{order.buyerName}</td>
                 <td className="py-3 px-4">
                   <span className={`inline-block px-2 py-1 rounded-full text-xs font-bold ${getStatusColor(order.orderStatus)}`}>
                     {translateOrderStatus(order.orderStatus)}
                   </span>
                 </td>
                 <td className="py-3 px-4 text-[#0a61d7] font-semibold">{formatOrderTableTotal(netTotalByOrderId.get(order.orderId) ?? order.totalAmount, userCurrency)}</td>
                 <td className="py-3 px-4 text-black">{order.items}</td>
                 <td className="py-3 px-4 text-black">{translateDeliveryMethod(order.deliveryMethod)}</td>
                 <td className="py-3 px-4 text-black">{order.trackingNumber || tShared('notAvailable')}</td>
                 <td className="py-3 px-4">
                   <span className={`inline-block px-2 py-1 rounded-full text-xs font-bold ${getPaymentStatusColor(order.paymentStatus)}`}>
                     {translatePaymentStatus(order.paymentStatus)}
                   </span>
                 </td>
                 <td className="py-3 px-4 text-center">
                  <div className="flex items-center justify-center gap-2">
                    <button
                      className="inline-flex items-center justify-center rounded-lg p-2 hover:bg-gray-100 transition-colors focus:outline-none"
                      onClick={() => handleOrderClick(order)}
                      aria-label={tTable('editOrder', { orderId: order.orderId })}
                      title={tTable('editOrder', { orderId: order.orderId })}
                    >
                      <Edit className="w-4 h-4 text-gray-500" />
                    </button>
                    {order.orderStatus === 'Cancelled' && (
                      <button
                        className="inline-flex items-center justify-center rounded-lg p-2 hover:bg-red-100 transition-colors focus:outline-none"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDelete(order);
                        }}
                        aria-label={tTable('deleteOrder', { orderId: order.orderId })}
                        title={tTable('deleteOrder', { orderId: order.orderId })}
                      >
                        <Trash2 className="w-4 h-4 text-red-600" />
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))
              )}
          </tbody>
        </table>
      </div>

      {/* Mobile Cards */}
      <div className="md:hidden">
        {filteredOrders.length === 0 ? (
          <div className="text-center py-12 text-gray-500">
            <ShoppingCart className="w-12 h-12 mx-auto mb-4 text-gray-400" />
            <p className="text-sm">{emptyMessage}</p>
          </div>
        ) : (
          <>
            {/* Select All for Mobile View */}
            <div className="flex items-center gap-2 mb-3">
              <button
                type="button"
                disabled={isBulkUpdating}
                onClick={handleSelectAll}
                className={`w-4 h-4 border-2 rounded transition-all duration-200 flex items-center justify-center disabled:opacity-60 disabled:cursor-not-allowed ${
                  allFilteredSelected
                    ? 'bg-green-500 border-green-500'
                    : 'bg-white border-gray-300 hover:border-green-400'
                }`}
              >
                {allFilteredSelected && (
                  <svg className="w-2.5 h-2.5 text-white" fill="currentColor" viewBox="0 0 20 20">
                    <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                  </svg>
                )}
              </button>
              <span className="text-sm font-medium text-gray-700">
                {tTable('selection.selectAllCount', { count: filteredOrders.length })}
              </span>
            </div>
            
            <div className="flex flex-col gap-4">
              {pagedOrders.map(order => (
            <div 
              key={order.orderId} 
              className={`rounded-lg border border-[#e6e6e6] p-4 flex flex-col gap-2 relative transition ${
                isBulkUpdating ? 'cursor-default' : 'cursor-pointer'
              } ${
                selectedOrders.includes(order.orderId) 
                  ? 'bg-blue-50' 
                  : 'bg-white hover:bg-gray-50'
              }`}
              onClick={() => handleOrderSelect(order.orderId)}
            >
              {/* Checkbox - Top Right Corner */}
              <div className="absolute top-3 right-3 z-10">
                <button
                  type="button"
                  disabled={isBulkUpdating}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleOrderSelect(order.orderId);
                  }}
                  className={`w-4 h-4 border-2 rounded transition-all duration-200 flex items-center justify-center disabled:opacity-60 disabled:cursor-not-allowed ${
                    selectedOrders.includes(order.orderId)
                      ? 'bg-green-500 border-green-500'
                      : 'bg-white border-gray-300 hover:border-green-400'
                  }`}
                >
                  {selectedOrders.includes(order.orderId) && (
                    <svg className="w-2.5 h-2.5 text-white" fill="currentColor" viewBox="0 0 20 20">
                      <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                    </svg>
                  )}
                </button>
              </div>
              
              <div className="text-xs text-gray-500">{tTable('mobileLabels.order')} <span className="text-black font-medium">{order.orderId}</span></div>
              <div className="flex items-center justify-between">
                <span className="font-bold text-[#0a61d7]">{order.buyerName}</span>
                <div className="flex items-center gap-2">
                  <button
                    className="inline-flex items-center justify-center rounded-lg p-2 hover:bg-gray-100 transition-colors focus:outline-none"
                    onClick={() => handleOrderClick(order)}
                    aria-label={tTable('editOrder', { orderId: order.orderId })}
                    title={tTable('editOrder', { orderId: order.orderId })}
                  >
                    <Edit className="w-4 h-4 text-gray-500" />
                  </button>
                  {order.orderStatus === 'Cancelled' && (
                    <button
                      className="inline-flex items-center justify-center rounded-lg p-2 hover:bg-red-100 transition-colors focus:outline-none"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDelete(order);
                      }}
                      aria-label={tTable('deleteOrder', { orderId: order.orderId })}
                      title={tTable('deleteOrder', { orderId: order.orderId })}
                    >
                      <Trash2 className="w-4 h-4 text-red-600" />
                    </button>
                  )}
                </div>
              </div>
                             <div className="text-xs text-gray-500">{tTable('mobileLabels.date')} <span className="text-black font-medium">{formatDateLong(order.orderDate)}</span></div>
               <div className="text-xs text-gray-500">{tTable('mobileLabels.status')} <span className={`inline-block px-2 py-1 rounded-full font-bold ${getStatusColor(order.orderStatus)}`}>{translateOrderStatus(order.orderStatus)}</span></div>
                               <div className="text-xs text-gray-500">{tTable('mobileLabels.total')} <span className="text-[#0a61d7] font-semibold">{formatOrderTableTotal(netTotalByOrderId.get(order.orderId) ?? order.totalAmount, userCurrency)}</span></div>
               <div className="text-xs text-gray-500">{tTable('mobileLabels.items')} <span className="text-black font-medium">{order.items}</span></div>
               <div className="text-xs text-gray-500">{tTable('mobileLabels.delivery')} <span className="text-black font-medium">{translateDeliveryMethod(order.deliveryMethod)}</span></div>
               <div className="text-xs text-gray-500">{tTable('mobileLabels.tracking')} <span className="text-black font-medium">{order.trackingNumber || tShared('notAvailable')}</span></div>
               <div className="text-xs text-gray-500">{tTable('mobileLabels.payment')} <span className={`inline-block px-2 py-1 rounded-full font-bold ${getPaymentStatusColor(order.paymentStatus)}`}>{translatePaymentStatus(order.paymentStatus)}</span></div>
            </div>
          ))}
        </div>
        </>
        )}
      </div>

      {/* Pagination */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between mt-6 gap-2">
        {/* Left: Showing X to Y of Z */}
        <div className="text-sm text-gray-500">
          {tTable('pagination.showing', { from: fromRow, to: toRow, total: totalRows })}
        </div>
        {/* Right: Pagination Controls */}
        <div className="flex items-center gap-3">
          <button
            className="p-2 rounded-lg hover:bg-gray-100 disabled:opacity-50"
            onClick={() => setPage(p => Math.max(1, p - 1))}
            disabled={page === 1}
            aria-label={tShared('previousPage')}
          >
            <ChevronLeft className="w-4 h-4 text-gray-500" />
          </button>
          {getVisiblePageNumbers(page, totalPages).map(p => (
            <button
              key={p}
              className={`px-3 py-2 rounded-lg font-semibold text-sm transition ${
                p === page ? 'bg-[#0a61d7] text-white' : 'bg-white text-[#0a61d7] hover:bg-[#f7faff]'
              }`}
              onClick={() => setPage(p)}
            >
              {p}
            </button>
          ))}
          <button
            className="p-2 rounded-lg hover:bg-gray-100 disabled:opacity-50"
            onClick={() => setPage(p => Math.min(totalPages, p + 1))}
            disabled={page === totalPages}
            aria-label={tShared('nextPage')}
          >
            <ChevronRight className="w-4 h-4 text-gray-500" />
          </button>
        </div>
      </div>

      {/* Stock validation failure: preserve the server's exact required/available pieces message. */}
      {insufficientStockMessage && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 px-4" role="presentation">
          <div role="alertdialog" aria-modal="true" aria-labelledby="insufficient-stock-title" aria-describedby="insufficient-stock-detail" className="w-full max-w-md rounded-xl border border-gray-200 bg-white p-5 shadow-xl">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-50">
                <AlertCircle className="h-5 w-5 text-red-600" />
              </div>
              <div className="min-w-0 flex-1">
                <h2 id="insufficient-stock-title" className="text-lg font-semibold text-gray-900">Insufficient stock</h2>
                <p id="insufficient-stock-detail" className="mt-2 whitespace-pre-wrap break-words text-sm text-gray-600">{insufficientStockMessage}</p>
              </div>
            </div>
            <div className="mt-6 flex justify-end">
              <button type="button" autoFocus onClick={() => setInsufficientStockMessage(null)} className="rounded-lg bg-[#0a61d7] px-5 py-2 text-sm font-semibold text-white hover:bg-[#0851b8] focus:outline-none focus:ring-2 focus:ring-[#0a61d7]/30">OK</button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {showDeleteModal && (() => {
        const isSingleDelete = orderToDelete !== null;
        const cancelledCount = isSingleDelete ? 1 : selectedCancelledOrderIds.length;

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
            <div className="bg-white rounded-lg border border-[#e6e6e6] p-4 w-full max-w-sm">
              <h2 className="text-lg font-bold mb-2 text-red-500">
                {isSingleDelete
                  ? tTable('deleteModal.titleSingle')
                  : tTable('deleteModal.titleBulk')}
              </h2>

              {deleteError && (
                <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg flex items-center gap-2">
                  <AlertCircle className="w-5 h-5 text-red-500" />
                  <span className="text-red-700 text-sm">{deleteError}</span>
                </div>
              )}

              <p className="mb-4 text-gray-500">
                {isSingleDelete
                  ? tTable('deleteModal.confirmSingle')
                  : tTable('deleteModal.confirmBulk', { count: cancelledCount })}
              </p>
              <p className="mb-4 text-xs text-orange-600 bg-orange-50 p-2 rounded">
                <strong>{tTable('deleteModal.warningLabel')}</strong>{' '}
                {isSingleDelete
                  ? tTable('deleteModal.warningSingle')
                  : tTable('deleteModal.warningBulk', { count: cancelledCount })}
              </p>
              <div className="flex justify-end gap-2">
                <button
                  className="px-4 py-2 rounded-lg bg-gray-200 text-gray-700 hover:bg-gray-300 transition-colors focus:outline-none focus:ring-2 focus:ring-gray-500"
                  onClick={handleDeleteCancel}
                  disabled={isDeleting}
                >
                  {tShared('cancel')}
                </button>
                <button
                  className="px-4 py-2 rounded-lg bg-red-600 text-white hover:bg-red-700 transition-colors focus:outline-none focus:ring-2 focus:ring-red-500 flex items-center gap-2 disabled:opacity-50"
                  onClick={handleDeleteConfirm}
                  disabled={isDeleting}
                >
                  {isDeleting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      {tShared('deleting')}
                    </>
                  ) : (
                    tTable('deleteModal.deleteButton')
                  )}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
