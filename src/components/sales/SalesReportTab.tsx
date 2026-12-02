'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, ShoppingBag } from 'lucide-react';
import { SalesAgent } from './TeamList';
import SalesTarget from './SalesTarget';
import { useUserStore } from '@/store/userStore';
import { fetchGraphQL } from '@/lib/graphqlClient';
import { useSalesTranslations } from '@/hooks/useSalesTranslations';
import OfferPickerPagination from '@/components/offersincentivesdisc/OfferPickerPagination';
import { formatCurrency, getDefaultCurrency } from '@/utils/currencyUtils';
import { formatDateLong } from '@/utils/dateUtils';
import { TABLE_PAGE_SIZE } from '@/utils/tablePagination';
import type { AgentOrder } from '@/lib/sales/targetProgress';
import SalesOrderDetailModal from './SalesOrderDetailModal';

type SalesAgentOrderNode = AgentOrder;

interface SalesReportTabProps {
  formData: Partial<SalesAgent>;
  onFormChange: (updates: Partial<SalesAgent>) => void;
  onTabCompletion: (tabId: 'report', isComplete: boolean) => void;
  mode: 'create' | 'edit';
}

const SALES_AGENT_ORDERS_QUERY = `
  query SalesAgentOrders($userId: Int!, $agentId: String!, $page: Int, $limit: Int) {
    salesAgentOrders(userId: $userId, agentId: $agentId, page: $page, limit: $limit) {
      nodes {
        orderId
        storeName
        orderStatus
        orderDate
        totalAmount
        unitsSold
        itemCount
        stockLevels {
          packageType
          packageQuantity
          piecesPerPackage
          pieces
        }
        lines {
          id
          productName
          productSku
          variantName
          image
          packageType
          packageQuantity
          piecesPerPackage
          pieces
          subtotal
        }
      }
      pagination {
        page
        limit
        totalCount
        totalPages
      }
    }
  }
`;

export default function SalesReportTab({
  formData,
  onFormChange,
  onTabCompletion,
  mode,
}: SalesReportTabProps) {
  const { tSalesReport } = useSalesTranslations();
  const user = useUserStore((state) => state.user);
  const userCurrency = user?.currency || getDefaultCurrency();

  const [orders, setOrders] = useState<SalesAgentOrderNode[]>([]);
  const [ordersPage, setOrdersPage] = useState(1);
  const [ordersTotalPages, setOrdersTotalPages] = useState(1);
  const [ordersTotalCount, setOrdersTotalCount] = useState(0);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState<AgentOrder | null>(null);

  useEffect(() => {
    onTabCompletion('report', true);
  }, [onTabCompletion]);

  const noopTargetTabCompletion = useCallback((_tabId: 'target' | 'clients' | 'report', _isComplete: boolean) => {}, []);

  useEffect(() => {
    if (mode !== 'edit' || !formData.id || !user?.id) {
      setOrders([]);
      setOrdersTotalCount(0);
      setOrdersTotalPages(1);
      return;
    }

    let cancelled = false;
    const loadOrders = async () => {
      setLoadingOrders(true);
      try {
        const data = await fetchGraphQL<{
          salesAgentOrders: {
            nodes: SalesAgentOrderNode[];
            pagination: { totalCount: number; totalPages: number };
          };
        }>(SALES_AGENT_ORDERS_QUERY, {
          userId: user.id,
          agentId: formData.id,
          page: ordersPage,
          limit: TABLE_PAGE_SIZE,
        });
        if (cancelled) return;
        setOrders(data.salesAgentOrders?.nodes || []);
        setOrdersTotalCount(data.salesAgentOrders?.pagination?.totalCount || 0);
        setOrdersTotalPages(Math.max(1, data.salesAgentOrders?.pagination?.totalPages || 1));
      } catch (error) {
        console.error('Failed to load sales agent orders', error);
        if (!cancelled) {
          setOrders([]);
          setOrdersTotalCount(0);
          setOrdersTotalPages(1);
        }
      } finally {
        if (!cancelled) setLoadingOrders(false);
      }
    };

    void loadOrders();
    return () => {
      cancelled = true;
    };
  }, [mode, formData.id, user?.id, ordersPage]);

  const ordersSafePage = Math.min(Math.max(1, ordersPage), ordersTotalPages);
  const ordersFromRow =
    ordersTotalCount === 0 ? 0 : (ordersSafePage - 1) * TABLE_PAGE_SIZE + 1;
  const ordersToRow = Math.min(ordersSafePage * TABLE_PAGE_SIZE, ordersTotalCount);

  useEffect(() => {
    if (ordersPage !== ordersSafePage) setOrdersPage(ordersSafePage);
  }, [ordersPage, ordersSafePage]);

  return (
    <div className="min-w-0 space-y-8">
      <SalesTarget
        formData={formData}
        onFormChange={onFormChange}
        onTabCompletion={noopTargetTabCompletion}
        mode={mode}
      />

      <div className="space-y-4 pt-4 border-t border-[#e6e6e6]">
        <div>
          <h4 className="text-base font-semibold text-gray-900 mb-1">{tSalesReport('ordersTitle')}</h4>
          <p className="text-sm text-gray-500">{tSalesReport('ordersSubtitle')}</p>
        </div>

        <div className="w-full min-w-0 overflow-x-auto rounded-lg border border-[#e6e6e6]">
          <table className="w-max min-w-full whitespace-nowrap text-xs">
            <thead className="bg-gray-100 text-gray-500 whitespace-nowrap">
              <tr>
                <th className="py-3 px-4 font-medium uppercase text-left">
                  {tSalesReport('columns.orderId')}
                </th>
                <th className="py-3 px-4 font-medium uppercase text-left">
                  {tSalesReport('columns.store')}
                </th>
                <th className="py-3 px-4 font-medium uppercase text-left">
                  {tSalesReport('columns.status')}
                </th>
                <th className="py-3 px-4 font-medium uppercase text-left">
                  {tSalesReport('columns.date')}
                </th>
                <th className="py-3 px-4 font-medium uppercase text-right">
                  {tSalesReport('columns.total')}
                </th>
              </tr>
            </thead>
            <tbody className="bg-white">
              {loadingOrders ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-sm text-gray-500">
                    {tSalesReport('loadingOrders')}
                  </td>
                </tr>
              ) : orders.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-gray-500">
                    <div className="flex flex-col items-center gap-2">
                      <ShoppingBag className="w-12 h-12 text-gray-400" />
                      <p className="text-sm">
                        {mode !== 'edit' || !formData.id
                          ? tSalesReport('ordersCreateHint')
                          : tSalesReport('ordersEmpty')}
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                orders.map((order) => (
                  <tr
                    key={order.orderId}
                    className="cursor-pointer border-b border-gray-100 hover:bg-gray-50"
                    onClick={() => setSelectedOrder(order)}
                  >
                    <td className="py-3 px-4 font-medium text-[#0a61d7]">{order.orderId}</td>
                    <td className="py-3 px-4 text-gray-700">{order.storeName}</td>
                    <td className="py-3 px-4 text-gray-700">{order.orderStatus}</td>
                    <td className="py-3 px-4 text-gray-700">{formatDateLong(order.orderDate)}</td>
                    <td className="py-3 px-4 text-right text-black font-medium">
                      {formatCurrency(order.totalAmount, userCurrency)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {ordersTotalCount > 0 ? (
          <OfferPickerPagination
            page={ordersSafePage}
            totalPages={ordersTotalPages}
            total={ordersTotalCount}
            showingLabel={tSalesReport('pagination.showing', {
              from: String(ordersFromRow),
              to: String(ordersToRow),
              total: String(ordersTotalCount),
            })}
            onPageChange={setOrdersPage}
            previousLabel={tSalesReport('previousPage')}
            nextLabel={tSalesReport('nextPage')}
          />
        ) : (
          <div className="mt-6 flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
            <div className="text-sm text-gray-500">
              {tSalesReport('pagination.showing', {
                from: '0',
                to: '0',
                total: '0',
              })}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                className="rounded-lg p-2 opacity-50"
                disabled
                aria-label={tSalesReport('previousPage')}
              >
                <ChevronLeft className="h-4 w-4 text-gray-500" />
              </button>
              <button
                type="button"
                className="rounded-lg bg-[#0a61d7] px-3 py-2 text-sm font-semibold text-white"
                aria-current="page"
              >
                1
              </button>
              <button
                type="button"
                className="rounded-lg p-2 opacity-50"
                disabled
                aria-label={tSalesReport('nextPage')}
              >
                <ChevronRight className="h-4 w-4 text-gray-500" />
              </button>
            </div>
          </div>
        )}
      </div>
      {selectedOrder ? (
        <SalesOrderDetailModal
          order={selectedOrder}
          currency={userCurrency}
          onClose={() => setSelectedOrder(null)}
        />
      ) : null}
    </div>
  );
}
