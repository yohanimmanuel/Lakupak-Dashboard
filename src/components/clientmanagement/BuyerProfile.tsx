'use client';

import React from "react";
import { createPortal } from "react-dom";
import { Phone, MapPin, Tag, Truck, Info, Calendar, BarChart2, ArrowLeft, Edit, Copy, Mail, ChevronLeft, ChevronRight, User, Plus, X, Package, CheckCircle2, ArrowRight } from "lucide-react";
import Link from "next/link";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, LineChart, Line, CartesianGrid } from 'recharts';
import { useState, useEffect, useRef } from 'react';
import { Buyer, OrderDetail, ReturnDetail } from '@/types/client';
import { formatDate, formatNumber } from '@/utils/dateUtils';
import { logisticsLastVisit } from '@/utils/buyerLogistics';
import { formatCurrency, getDefaultCurrency } from '@/utils/currencyUtils';
import { parseNumberByCurrency } from '@/config/currencyConfig';
import { useUserStore } from '@/store/userStore';
import { fetchGraphQL } from '@/lib/graphqlClient';
import { useClientsTranslations } from '@/hooks/useClientsTranslations';
import { useOffersTranslations } from '@/hooks/useOffersTranslations';
import { useRouter } from 'next/navigation';
import { useBuyerAssignedSales } from '@/hooks/useBuyerAssignedSales';
import type { Offer } from '@/types/offer';
import { formatDiscount } from '@/components/offersincentivesdisc/OfferTable';
import { getVisiblePageNumbers } from '@/utils/tablePagination';
import MapFullscreenModal from '@/components/MapFullscreenModal';
import MapComponent from '@/components/ordershipment/MapComponent';
import { useMapboxToken } from '@/hooks/useMapboxToken';
import { geocodeAddress, type GeocodeResult } from '@/utils/mapboxUtils';
import {
  formatBuyerOrderQuantityDisplay,
  getBuyerOrderQuantity,
  normalizeBuyerOrderTotal,
  parseBuyerOrderTotal,
} from '@/utils/buyerOrderQuantity';
import { calculateOrderItemPromotion } from '@/utils/promotionUtils';
import { isMarketplaceAccessRequestBuyer } from '@/utils/marketplaceBuyerId';

type ProfileFieldKey =
  | 'storeName'
  | 'owner'
  | 'address'
  | 'businessType'
  | 'email'
  | 'phone'
  | 'preferredDays'
  | 'lastOrderDate'
  | 'shipmentSuccess'
  | 'orderDetails';

/**
 * Collapse repeated product names into a single entry. Order product strings are
 * stored as a ', '-joined list of per-item product names, so ordering multiple
 * variants of the same product would otherwise repeat the same name.
 */
function dedupeProductNames(product: string | null | undefined): string {
  if (!product) return '';
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const rawName of product.split(',')) {
    const name = rawName.trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(name);
  }
  return unique.join(', ');
}

/** Keep consolidated cells readable while retaining the full order in the details popup. */
function compactOrderValues(values: Array<string | null | undefined>, limit = 2): React.ReactNode {
  const valid = values.map((value) => String(value || '').trim()).filter(Boolean);
  if (!valid.length) return '—';
  return <>{valid.slice(0, limit).join(', ')}{valid.length > limit ? <span className="ml-1 whitespace-nowrap font-semibold text-gray-500">+{valid.length - limit} more</span> : null}</>;
}

/** Parse an order date for newest-first history ordering. Invalid or empty dates sort last. */
function getHistoryDateTimestamp(value: string | null | undefined): number | null {
  const normalized = String(value || '').trim();
  if (!normalized) return null;
  const timestamp = new Date(normalized).getTime();
  return Number.isFinite(timestamp) ? timestamp : null;
}

function getBuyerAnalytics(orderDetailsStr: string, locale: string) {
  if (!orderDetailsStr) return [];
  
  try {
    const orderDetails = JSON.parse(orderDetailsStr);
    if (!Array.isArray(orderDetails)) return [];
    
    // Group by month using YYYY-MM format for proper sorting
    const map: { [monthKey: string]: { orders: number; spending: number; date: Date } } = {};
    orderDetails.forEach((order: OrderDetail) => {
      if (!order.lastOrderDate) return;
      const date = new Date(order.lastOrderDate);
      if (isNaN(date.getTime())) return; // Skip invalid dates
      
      // Use YYYY-MM format for proper chronological sorting
      const monthKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
      const totalOrders = getBuyerOrderQuantity(order.totalOrders);
      // Remove non-numeric from totalSpend (e.g. 'Rp 12,000,000')
      const spending = Number((order.totalSpend || '').toString().replace(/[^\d]/g, ''));
      
      if (!map[monthKey]) {
        map[monthKey] = { orders: 0, spending: 0, date: new Date(date.getFullYear(), date.getMonth(), 1) };
      }
      map[monthKey].orders += totalOrders;
      map[monthKey].spending += spending;
    });
    
    // Sort months chronologically and format for display
    const sortedEntries = Object.entries(map).sort((a, b) => {
      return a[1].date.getTime() - b[1].date.getTime();
    });
    
    return sortedEntries.map(([monthKey, data]) => ({
      month: data.date.toLocaleDateString(locale, { month: 'long', year: 'numeric' }),
      orders: data.orders,
      spending: data.spending,
    }));
  } catch (error) {
    return [];
  }
}

interface BuyerProfileProps {
  buyer: Buyer;
  onClose?: () => void;
  onUpdate?: () => void;
}

function parseBuyerOrderDetails(raw: string | null | undefined): OrderDetail[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed as OrderDetail[] : [];
  } catch {
    return [];
  }
}

function parseBuyerReturnDetails(raw: string | null | undefined): ReturnDetail[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((row): ReturnDetail | null => {
        if (!row || typeof row !== 'object') return null;
        const r = row as Record<string, unknown>;
        return {
          orderNo: String(r.orderNo || ''),
          returnRequestId: typeof r.returnRequestId === 'number' ? r.returnRequestId : undefined,
          product: String(r.product || ''),
          productId: r.productId != null ? String(r.productId) : undefined,
          sku: r.sku != null ? String(r.sku) : undefined,
          variantName: r.variantName != null ? String(r.variantName) : undefined,
          stockType: r.stockType != null ? String(r.stockType) : undefined,
          piecesPerPackage:
            typeof r.piecesPerPackage === 'number' ? r.piecesPerPackage : undefined,
          quantityReturned: Number(r.quantityReturned) || 0,
          lineCreditAmount: Number(r.lineCreditAmount) || 0,
          reason: r.reason != null ? String(r.reason) : undefined,
          returnedAt: r.returnedAt != null ? String(r.returnedAt) : undefined,
        };
      })
      .filter((row): row is ReturnDetail => row !== null);
  } catch {
    return [];
  }
}

function isLiveBuyerOrder(order: OrderDetail): boolean {
  return order.syncedFromOrders === true || /^LKO-\d+(?:-\d+)?$/i.test(String(order.orderNo || '').trim());
}

type BuyerOrderLine = {
  id: number;
  productId?: string | null;
  productName: string;
  images: string[];
  packageQuantity: number;
  packageType?: string | null;
  piecesPerPackage: number;
  pricePerPackage?: number | null;
  subtotal: number;
  variantNameSnapshot?: string | null;
  variantOptionId?: number | null;
  variantId?: number | null;
  productSkuSnapshot?: string | null;
  promotionDetailsSnapshot?: string | null;
  moqSnapshot?: number | null;
  freePieces?: number | null;
};

/** True when the BuyerRecord already identifies a single product/variant line. */
function isLineLevelBuyerOrder(order: OrderDetail): boolean {
  const sku = String(order.sku || '').trim();
  if (sku && !sku.includes(',')) return true;
  if (order.variantOptionId != null && String(order.variantOptionId).trim() !== '') return true;
  const product = String(order.product || '').trim();
  const productId = String(order.productId || '').trim();
  return Boolean(productId && product && !product.includes(','));
}

/** Prefer the order-line that matches this BuyerRecord; avoid collapsing the whole cart. */
function matchBuyerOrderLine(order: OrderDetail, items: BuyerOrderLine[]): BuyerOrderLine | undefined {
  if (!items.length) return undefined;

  if (order.variantOptionId != null && String(order.variantOptionId).trim() !== '') {
    const byVariant = items.find(
      (item) => String(item.variantOptionId ?? item.variantId ?? '') === String(order.variantOptionId),
    );
    if (byVariant) return byVariant;
  }

  const sku = String(order.sku || '').trim().toLowerCase();
  if (sku && !sku.includes(',')) {
    const bySku = items.filter(
      (item) => String(item.productSkuSnapshot || '').trim().toLowerCase() === sku,
    );
    if (bySku.length === 1) return bySku[0];
    const productId = String(order.productId || '').trim();
    if (productId) {
      const hit = bySku.find((item) => String(item.productId || '') === productId);
      if (hit) return hit;
    }
  }

  const productId = String(order.productId || '').trim();
  if (productId) {
    const byProduct = items.filter((item) => String(item.productId || '') === productId);
    if (byProduct.length === 1) return byProduct[0];
    const productName = String(order.product || '').trim().toLowerCase();
    if (productName && !productName.includes(',')) {
      const hit = byProduct.find(
        (item) => String(item.productName || '').trim().toLowerCase() === productName,
      );
      if (hit) return hit;
    }
  }

  if (items.length === 1) return items[0];
  return undefined;
}

function lineFreePieces(item: BuyerOrderLine): number {
  if (item.freePieces != null) return Math.max(0, Number(item.freePieces) || 0);
  return Math.max(
    0,
    calculateOrderItemPromotion(
      item.promotionDetailsSnapshot,
      item.packageQuantity,
      item.piecesPerPackage,
      item.moqSnapshot,
    )?.freeQty || 0,
  );
}

function orderTotalPieces(items: BuyerOrderLine[]): number {
  return items.reduce((sum, item) => {
    const paid = Math.max(0, Number(item.packageQuantity) || 0) * Math.max(1, Number(item.piecesPerPackage) || 1);
    return sum + paid + lineFreePieces(item);
  }, 0);
}

function paidUnitSummary(items: BuyerOrderLine[]): string {
  const totals = new Map<string, number>();
  for (const item of items) {
    const unit = String(item.packageType || 'Pieces').trim() || 'Pieces';
    totals.set(unit, (totals.get(unit) || 0) + (Number(item.packageQuantity) || 0));
  }
  return Array.from(totals.entries())
    .map(([unit, quantity]) => `${parseFloat(quantity.toFixed(2))} ${unit}`)
    .join(' + ');
}

function FreePiecesMark({ count, text }: { count?: number | null; text: string }) {
  const free = Number(count);
  if (!Number.isFinite(free) || free <= 0) return null;
  return <span className="font-bold text-purple-600"> {text}</span>;
}

type BuyerOrderDetail = {
  orderId: string;
  orderDate: string;
  totalAmount: number;
  shippingFee: number;
  orderItems: BuyerOrderLine[];
};

export default function BuyerProfile({ buyer, onClose, onUpdate }: BuyerProfileProps) {
  const user = useUserStore(state => state.user);
  const router = useRouter();
  const assignedSales = useBuyerAssignedSales(user?.id ?? undefined).filter((agent) => agent.assignedClients.some((client) => client.buyerId === buyer.buyerId));
  const { tBuyersProfile, tBuyersModal, tShared, translateStatus } = useClientsTranslations();
  const { translateOfferStatus, tTable: tOffersTable } = useOffersTranslations();
  const dateLocale = user?.language === 'id' ? 'id-ID' : 'en-US';
  const { token: mapboxToken } = useMapboxToken();
  const [showAddressMap, setShowAddressMap] = useState(false);
  const [addressGeocode, setAddressGeocode] = useState<GeocodeResult | null>(null);
  const [isGeocodingAddress, setIsGeocodingAddress] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState<OrderDetail | null>(null);
  const [orderDetail, setOrderDetail] = useState<BuyerOrderDetail | null>(null);
  const [orderDetailLoading, setOrderDetailLoading] = useState(false);
  const [orderDetailError, setOrderDetailError] = useState('');
  const [hoveredOrderKey, setHoveredOrderKey] = useState<string | null>(null);
  const [hoveredOrderPosition, setHoveredOrderPosition] = useState<{ top: number; left: number; width: number } | null>(null);
  const [hoverOrderDetails, setHoverOrderDetails] = useState<Record<string, BuyerOrderDetail>>({});
  const [hoverOrderLoading, setHoverOrderLoading] = useState<string | null>(null);
  const hoverOrderRequestsRef = useRef<Set<string>>(new Set());
  const orderDetailRequestRef = useRef(0);
  const manualProductImagesRef = useRef<Map<string, string[]>>(new Map());

  const addressText = buyer.address?.trim() || '';
  const hasAddress = Boolean(addressText);

  useEffect(() => {
    if (!hasAddress) {
      setAddressGeocode(null);
      return;
    }
    let cancelled = false;
    const run = async () => {
      setIsGeocodingAddress(true);
      try {
        const result = await geocodeAddress(addressText);
        if (!cancelled) setAddressGeocode(result);
      } finally {
        if (!cancelled) setIsGeocodingAddress(false);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [addressText, hasAddress]);

  // Get user currency for display - safe to use on both server and client
  const userCurrency = user?.currency || getDefaultCurrency();
  const getFieldLabel = (key: ProfileFieldKey) =>
    tBuyersProfile(`fields.${key}` as Parameters<typeof tBuyersProfile>[0]);
  const [buyerOffers, setBuyerOffers] = useState<Offer[]>([]);
  const [offersLoading, setOffersLoading] = useState(false);
  const [approveBusy, setApproveBusy] = useState(false);
  const [approveError, setApproveError] = useState<string | null>(null);
  const canApproveMarketplaceAccess = Boolean(buyer.businessType?.trim());
  // BuyerProfile - Raw buyer data
  
  // Keep row status changes immediately visible; reload from the buyer record when the
  // parent refreshes the profile after a successful save.
  const [orderDetails, setOrderDetails] = useState<OrderDetail[]>(() => parseBuyerOrderDetails(buyer.orderDetails));
  useEffect(() => {
    setOrderDetails(parseBuyerOrderDetails(buyer.orderDetails));
  }, [buyer.orderDetails]);

  const [returnDetails, setReturnDetails] = useState<ReturnDetail[]>(() =>
    parseBuyerReturnDetails(buyer.returnDetails),
  );
  useEffect(() => {
    setReturnDetails(parseBuyerReturnDetails(buyer.returnDetails));
  }, [buyer.returnDetails]);
  const [returnPage, setReturnPage] = useState(1);
  const returnRowsPerPage = 8;
  
  const notes: string[] = (() => {
    if (!buyer.notes) return [];
    try {
      const parsed: unknown = JSON.parse(buyer.notes);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((item): item is string => typeof item === 'string');
    } catch {
      return [];
    }
  })();

  useEffect(() => {
    if (!user?.id || !buyer.buyerId) return;
    let cancelled = false;
    (async () => {
      setOffersLoading(true);
      try {
        const data = await fetchGraphQL<{ offersForBuyer: Offer[] }>(
          `query OffersForBuyer($userId: Int!, $buyerId: String!) {
            offersForBuyer(userId: $userId, buyerId: $buyerId) {
              id offerId productId productName categoryId categoryLabel
              variantOptionId variantName
              discountType discountValue buyQuantity freeQuantity startDate endDate status notes
            }
          }`,
          { userId: user.id, buyerId: buyer.buyerId },
        );
        if (!cancelled) setBuyerOffers(data.offersForBuyer ?? []);
      } catch {
        if (!cancelled) setBuyerOffers([]);
      } finally {
        if (!cancelled) setOffersLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.id, buyer.buyerId]);
  
  const logistics = buyer.logistics ? (() => {
    try {
      const parsed = JSON.parse(buyer.logistics);
      return parsed;
    } catch (error) {
      return {};
    }
  })() : {};
  
  // BuyerProfile - Final parsed data
  
  const handleApproveMarketplaceAccess = async () => {
    const businessType = buyer.businessType?.trim() || '';
    if (!businessType) {
      setApproveError(tBuyersProfile('approveAccessNeedsSegment'));
      return;
    }
    setApproveBusy(true);
    setApproveError(null);
    try {
      const response = await fetch('/api/buyers/approve-marketplace-access', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          buyerId: buyer.buyerId,
          businessType,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setApproveError(data.error || tBuyersProfile('approveAccessFailed'));
        return;
      }
      onUpdate?.();
      router.refresh();
    } catch {
      setApproveError(tBuyersProfile('approveAccessFailed'));
    } finally {
      setApproveBusy(false);
    }
  };
  
  const handleCopy = () => {
    let text = '';
    text += `ID: ${buyer.id}\n`;
    text += `Store Name: ${buyer.storeName}\n`;
    text += `Owner: ${buyer.owner}\n`;
    text += `Email: ${buyer.email}\n`;
    text += `Phone: ${buyer.phone}\n`;
    text += `Business Type: ${buyer.businessType}\n`;
    text += `Address: ${buyer.address}\n`;
    text += `Status: ${buyer.status}\n`;
    text += `Created At: ${buyer.createdAt}\n`;
    text += `Preferred Delivery Days: ${logistics?.preferredDays || ''}\n`;
    text += `Last Shipment: ${logistics?.lastShipment || ''}\n`;
    text += `Last Visit: ${logistics?.lastVisit || ''}\n`;
    text += `Shipment Success: ${logistics?.shipmentSuccess || ''}\n`;
    text += `Notes: ${notes.join(', ')}\n`;
    text += `\nOrder & Product Details:\n`;
    for (const row of orderDetails) {
      text += `- Order No: ${row.orderNo}, Product: ${dedupeProductNames(row.product)}, Total Orders: ${row.totalOrders}, Total Spend: ${row.totalSpend}, Last Order Date: ${row.lastOrderDate}, Outstanding: ${row.outstanding}\n`;
    }
    navigator.clipboard.writeText(text);
  };
  
  const analyticsData = getBuyerAnalytics(buyer?.orderDetails || '', dateLocale);
  const totalOrders = orderDetails.reduce((sum: number, o: OrderDetail) => sum + getBuyerOrderQuantity(o.totalOrders), 0) || 0;
  let totalSpend = 0;
  let currency = '';
  orderDetails.forEach((o: OrderDetail) => {
    const match = (o.totalSpend || '').toString().match(/^([^\d]*)/);
    if (match && match[1] && !currency) currency = match[1];
    // totalSpend already includes product cost + shipping fee
    totalSpend += parseInt((o.totalSpend || '').toString().replace(/[^\d]/g, '')) || 0;
  });
  const totalOutstanding = orderDetails.reduce((sum: number, o: OrderDetail) => sum + (parseInt((o.outstanding || '').toString().replace(/[^\d]/g, '')) || 0), 0) || 0;
  const [orderPage, setOrderPage] = useState(1);
  const orderRowsPerPage = 8;
  // Sort a copy so the buyer's underlying orderDetails remain unchanged. Newest order first;
  // rows without a usable order date stay at the bottom and equal dates keep their source order.
  const sortedOrderDetails = [...orderDetails].sort((a: OrderDetail, b: OrderDetail) => {
    const dateA = getHistoryDateTimestamp(a.lastOrderDate);
    const dateB = getHistoryDateTimestamp(b.lastOrderDate);
    if (dateA === null && dateB === null) return 0;
    if (dateA === null) return 1;
    if (dateB === null) return -1;
    return dateB - dateA;
  });
  const totalOrderRows = sortedOrderDetails.length;
  const totalOrderPages = Math.max(1, Math.ceil(totalOrderRows / orderRowsPerPage));
  const pagedOrderDetails = sortedOrderDetails.slice(
    (orderPage - 1) * orderRowsPerPage,
    orderPage * orderRowsPerPage,
  );

  const sortedReturnDetails = [...returnDetails].sort((a, b) => {
    const dateA = getHistoryDateTimestamp(a.returnedAt);
    const dateB = getHistoryDateTimestamp(b.returnedAt);
    if (dateA === null && dateB === null) return 0;
    if (dateA === null) return 1;
    if (dateB === null) return -1;
    return dateB - dateA;
  });
  const totalReturnRows = sortedReturnDetails.length;
  const totalReturnPages = Math.max(1, Math.ceil(totalReturnRows / returnRowsPerPage));
  const safeReturnPage = Math.min(returnPage, totalReturnPages);
  const pagedReturnDetails = sortedReturnDetails.slice(
    (safeReturnPage - 1) * returnRowsPerPage,
    safeReturnPage * returnRowsPerPage,
  );
  const totalReturnCredit = returnDetails.reduce(
    (sum, row) => sum + (Number(row.lineCreditAmount) || 0),
    0,
  );

  const closeOrderDetail = () => {
    orderDetailRequestRef.current += 1;
    setSelectedOrder(null);
    setOrderDetail(null);
    setOrderDetailError('');
    setOrderDetailLoading(false);
  };


  // Live order summaries intentionally stay compact. Fetch the immutable line items
  // on hover so the preview can always show the exact selected product variants.
  const loadHoverOrderDetail = async (order: OrderDetail) => {
    const orderId = String(order.orderNo || '').trim();
    if (!isLiveBuyerOrder(order) || !orderId || !user?.id || !buyer.buyerId || hoverOrderDetails[orderId] || hoverOrderRequestsRef.current.has(orderId)) return;

    hoverOrderRequestsRef.current.add(orderId);
    setHoverOrderLoading(orderId);
    try {
      const data = await fetchGraphQL<{ buyerOrderDetail: BuyerOrderDetail | null }>(
        `query BuyerOrderHoverDetail($userId: Int!, $buyerId: String!, $orderId: String!) {
          buyerOrderDetail(userId: $userId, buyerId: $buyerId, orderId: $orderId) {
            orderId orderDate totalAmount shippingFee
            orderItems {
              id productId productName images packageQuantity packageType piecesPerPackage
              pricePerPackage subtotal variantNameSnapshot variantOptionId variantId productSkuSnapshot
              promotionDetailsSnapshot moqSnapshot
            }
          }
        }`,
        { userId: user.id, buyerId: buyer.buyerId, orderId },
      );
      if (data.buyerOrderDetail) {
        setHoverOrderDetails((current) => ({ ...current, [orderId]: data.buyerOrderDetail! }));
      } else {
        setHoverOrderDetails((current) => ({ ...current, [orderId]: {
          orderId, orderDate: '', totalAmount: 0, shippingFee: 0, orderItems: [],
        } }));
      }
    } catch {
      // The existing order row remains useful if the optional hover preview cannot load.
    } finally {
      hoverOrderRequestsRef.current.delete(orderId);
      setHoverOrderLoading((current) => current === orderId ? null : current);
    }
  };

  // Prefetch the visible live order items instead of waiting for a hover.
  // The SKU/variant cells render skeletons until the exact saved snapshots arrive.
  useEffect(() => {
    for (const order of pagedOrderDetails) {
      if (isLiveBuyerOrder(order) && order.orderNo) void loadHoverOrderDetail(order);
    }
    // Re-run only when the visible page or buyer changes; request deduplication
    // is handled by hoverOrderRequestsRef.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderPage, buyer.buyerId, buyer.orderDetails, user?.id]);

  const loadManualProductImages = async (productId: string | null | undefined, productName: string): Promise<string[]> => {
    if (!user?.id) return [];
    const normalizedProductId = String(productId || '').trim();
    const normalizedName = String(productName || '').trim();
    const cacheKey = normalizedProductId
      ? `id:${normalizedProductId}`
      : `name:${normalizedName.toLowerCase()}`;
    const cached = manualProductImagesRef.current.get(cacheKey);
    if (cached) return cached;

    let images: string[] = [];
    try {
      if (normalizedProductId) {
        const productData = await fetchGraphQL<{
          product: { images?: string[] | null } | null;
        }>(
          `query BuyerManualOrderProductImage($userId: Int!, $id: String!) {
            product(userId: $userId, id: $id) { images }
          }`,
          { userId: user.id, id: normalizedProductId },
        );
        images = (productData.product?.images || []).filter((image): image is string => typeof image === 'string' && image.trim().length > 0);
      }

      if (images.length === 0 && normalizedName) {
        const productData = await fetchGraphQL<{
          products: { nodes: Array<{ name: string; images?: string[] | null }> };
        }>(
          `query BuyerManualOrderProductImageByName($userId: Int!, $search: String!) {
            products(userId: $userId, page: 1, limit: 50, search: $search) {
              nodes { name images }
            }
          }`,
          { userId: user.id, search: normalizedName },
        );
        const match = productData.products?.nodes?.find((product) =>
          String(product.name || '').trim().toLowerCase() === normalizedName.toLowerCase()
        );
        images = (match?.images || []).filter((image): image is string => typeof image === 'string' && image.trim().length > 0);
      }
    } catch {
      // The order details should still open when a product image cannot be resolved.
    }

    manualProductImagesRef.current.set(cacheKey, images);
    return images;
  };

  const openOrderDetail = async (order: OrderDetail) => {
    const requestId = ++orderDetailRequestRef.current;
    setSelectedOrder(order);
    setOrderDetail(null);
    setOrderDetailError('');

    // Manual buyer records use the same detail layout as live marketplace orders.
    // Resolve their product image from the saved catalog product ID (name fallback).
    if (!isLiveBuyerOrder(order) || !order.orderNo) {
      setOrderDetailLoading(true);
      const parsedQuantity = parseBuyerOrderTotal(order.totalOrders, order.stockType || 'Pieces');
      const productName = String(order.product || '').trim();
      const images = productName
        ? await loadManualProductImages(order.productId, productName)
        : [];
      if (requestId !== orderDetailRequestRef.current) return;
      setOrderDetail({
        orderId: order.orderNo || '—',
        orderDate: order.lastOrderDate || '',
        totalAmount: parseNumberByCurrency(String(order.totalSpend || '0'), userCurrency),
        shippingFee: parseNumberByCurrency(String(order.shippingFee || '0'), userCurrency),
        orderItems: productName ? [{
          id: 0,
          productId: order.productId || null,
          productName,
          images,
          packageQuantity: Number(parsedQuantity.quantity) || 0,
          packageType: order.stockType || parsedQuantity.unit,
          piecesPerPackage: Math.max(1, Number(order.piecesPerPackage) || 1),
          pricePerPackage: null,
          subtotal: parseNumberByCurrency(String(order.totalSpend || '0'), userCurrency),
          variantNameSnapshot: order.variantName || null,
          freePieces: order.freeItems || 0,
        }] : [],
      });
      setOrderDetailLoading(false);
      return;
    }

    if (!user?.id || !buyer.buyerId) {
      setOrderDetailError('Order details are unavailable.');
      setOrderDetailLoading(false);
      return;
    }

    setOrderDetailLoading(true);
    try {
      const data = await fetchGraphQL<{ buyerOrderDetail: BuyerOrderDetail | null }>(
        `query BuyerOrderDetail($userId: Int!, $buyerId: String!, $orderId: String!) {
          buyerOrderDetail(userId: $userId, buyerId: $buyerId, orderId: $orderId) {
            orderId
            orderDate
            totalAmount
            shippingFee
            orderItems {
              id
              productId
              productName
              images
              packageQuantity
              packageType
              piecesPerPackage
              pricePerPackage
              subtotal
              variantNameSnapshot
              variantOptionId
              variantId
              productSkuSnapshot
              promotionDetailsSnapshot
              moqSnapshot
            }
          }
        }`,
        { userId: user.id, buyerId: buyer.buyerId, orderId: order.orderNo },
      );

      if (requestId !== orderDetailRequestRef.current) return;
      if (!data.buyerOrderDetail) {
        setOrderDetailError('Order details are unavailable.');
      } else {
        setOrderDetail(data.buyerOrderDetail);
      }
    } catch (error) {
      if (requestId === orderDetailRequestRef.current) {
        setOrderDetailError(error instanceof Error ? error.message : 'Failed to load order details.');
      }
    } finally {
      if (requestId === orderDetailRequestRef.current) {
        setOrderDetailLoading(false);
      }
    }
  };


  return (
    <div className="mx-auto flex w-full min-w-0 flex-col gap-4 rounded-lg border border-[#e6e6e6] bg-white p-4">
      <div className="mb-2 flex min-w-0 flex-col gap-3 @5xl/main:flex-row @5xl/main:items-center @5xl/main:justify-between">
        <div className="flex min-w-0 flex-col gap-3 @3xl/main:flex-row @3xl/main:items-center">
          <Link
            href="/clients/buyers"
            className="flex w-full shrink-0 items-center justify-center gap-2 rounded-lg px-3 py-2 text-gray-600 transition-colors hover:bg-gray-100 hover:text-gray-800 @3xl/main:w-auto @3xl/main:justify-start"
          >
            <ArrowLeft className="h-4 w-4" />
            {tBuyersProfile('back')}
          </Link>
          <h2 className="min-w-0 truncate text-2xl font-bold text-black">{tBuyersProfile('title')}</h2>
          </div>
        <div className="flex w-full min-w-0 flex-col gap-2 @4xl/main:flex-row @4xl/main:flex-wrap @4xl/main:items-center @5xl/main:w-auto">
          <button
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#e6e6e6] bg-white px-4 py-2 text-sm font-medium text-black transition hover:bg-gray-100 @4xl/main:w-auto"
            onClick={handleCopy}
          >
            <Copy className="h-4 w-4" /> {tBuyersProfile('copyData')}
          </button>
          <Link
            href={`/clients/buyers/edit/${encodeURIComponent(buyer.buyerId)}`}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#0a61d7] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#084ba6] @4xl/main:w-auto"
          >
            <Edit className="h-4 w-4" /> {tBuyersProfile('editDetails')}
          </Link>
        </div>
      </div>

      {isMarketplaceAccessRequestBuyer(buyer) ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
          <div className="flex flex-col gap-3 @3xl/main:flex-row @3xl/main:items-center @3xl/main:justify-between">
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-amber-950">{tBuyersProfile('approveAccessTitle')}</h3>
              <p className="mt-1 text-xs text-amber-900/80">{tBuyersProfile('approveAccessHint')}</p>
            </div>
            <button
              type="button"
              disabled={approveBusy || !canApproveMarketplaceAccess}
              onClick={() => void handleApproveMarketplaceAccess()}
              title={
                canApproveMarketplaceAccess ? undefined : tBuyersProfile('approveAccessNeedsSegment')
              }
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-[#0a61d7] px-4 py-2 text-sm font-semibold text-white hover:bg-[#084ba6] disabled:opacity-60"
            >
              <CheckCircle2 className="h-4 w-4" />
              {approveBusy ? tBuyersProfile('approveAccessBusy') : tBuyersProfile('approveAccess')}
          </button>
        </div>
          {approveError ? (
            <p className="mt-2 text-sm text-red-700">{approveError}</p>
          ) : null}
      </div>
      ) : null}
      
      {/* Data Completion Progress */}
      {(() => {
        // Check all profile fields for missing data (excluding notes and pictures)
        const basicFields: { key: ProfileFieldKey; value: boolean }[] = [
          { key: 'storeName', value: !!(buyer.storeName && buyer.storeName.trim()) },
          { key: 'owner', value: !!(buyer.owner && buyer.owner.trim()) },
          { key: 'address', value: !!(buyer.address && buyer.address.trim()) },
          { key: 'businessType', value: !!(buyer.businessType && buyer.businessType.trim()) },
          // Email is optional on the buyer form — do not count it against completion.
          { key: 'phone', value: !!(buyer.phone && buyer.phone.trim()) }
        ];
        
        // Check logistics fields
        const logisticsFields: { key: ProfileFieldKey; value: boolean }[] = [];
        try {
          if (buyer.logistics) {
            const logistics = JSON.parse(buyer.logistics);
            
            // Calculate if there's a valid last order date from order details
            let hasValidLastOrderDate = false;
            if (orderDetails && orderDetails.length > 0) {
              const validDates = orderDetails
                .map((order: OrderDetail) => order.lastOrderDate)
                .filter((date: string) => date && String(date).trim());
              hasValidLastOrderDate = validDates.length > 0;
            }
            
            logisticsFields.push(
              { key: 'preferredDays', value: !!logistics?.preferredDays?.trim() },
              { key: 'lastOrderDate', value: hasValidLastOrderDate },
              { key: 'shipmentSuccess', value: !!logistics?.shipmentSuccess?.trim() }
            );
          } else {
            // Calculate if there's a valid last order date from order details
            let hasValidLastOrderDate = false;
            if (orderDetails && orderDetails.length > 0) {
              const validDates = orderDetails
                .map((order: OrderDetail) => order.lastOrderDate)
                .filter((date: string) => date && String(date).trim());
              hasValidLastOrderDate = validDates.length > 0;
            }
            
            logisticsFields.push(
              { key: 'preferredDays', value: false },
              { key: 'lastOrderDate', value: hasValidLastOrderDate },
              { key: 'shipmentSuccess', value: false }
            );
          }
        } catch {
          // Calculate if there's a valid last order date from order details
          let hasValidLastOrderDate = false;
          if (orderDetails && orderDetails.length > 0) {
            const validDates = orderDetails
              .map((order: OrderDetail) => order.lastOrderDate)
              .filter((date: string) => date && String(date).trim());
            hasValidLastOrderDate = validDates.length > 0;
          }
          
          logisticsFields.push(
            { key: 'preferredDays', value: false },
            { key: 'lastOrderDate', value: hasValidLastOrderDate },
            { key: 'shipmentSuccess', value: false }
          );
        }
        
        // Check order details - must have actual order items with content
        const orderFields: { key: ProfileFieldKey; value: boolean }[] = [];
        try {
          if (buyer.orderDetails) {
            const orderDetails = JSON.parse(buyer.orderDetails);
            if (!Array.isArray(orderDetails) || orderDetails.length === 0) {
              orderFields.push({ key: 'orderDetails', value: false });
            } else {
              // Check if orders have meaningful content
              const hasValidOrders = orderDetails.some((order: OrderDetail) => 
                order.product && String(order.product).trim() &&
                order.totalOrders && String(order.totalOrders).trim() &&
                order.totalSpend && String(order.totalSpend).trim()
              );
              orderFields.push({ key: 'orderDetails', value: hasValidOrders });
            }
          } else {
            orderFields.push({ key: 'orderDetails', value: false });
          }
        } catch {
          orderFields.push({ key: 'orderDetails', value: false });
        }
        
        const allFields = [...basicFields, ...logisticsFields, ...orderFields];
        const completedFields = allFields.filter(field => field.value).length;
        const totalFields = allFields.length;
        const completionPercentage = Math.round((completedFields / totalFields) * 100);
        const missingFields = allFields.filter(field => !field.value);
        
        return (
          <div className="mb-4 p-4 bg-gradient-to-r from-blue-50 to-amber-50 border border-blue-200 rounded-lg">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm font-semibold text-gray-800">{tBuyersProfile('profileCompletion')}</h3>
              <span className={`text-sm font-bold ${completionPercentage === 100 ? 'text-green-600' : 'text-amber-700'}`}>
                {completionPercentage}%
              </span>
            </div>
            <div className="w-full bg-gray-200 rounded-full h-2 mb-2">
              <div 
                className={`h-2 rounded-full transition-all duration-300 ${
                  completionPercentage === 100 ? 'bg-green-500' : 'bg-amber-500'
                }`}
                style={{ width: `${completionPercentage}%` }}
              ></div>
            </div>
            <div className="text-xs text-gray-600">
              {tBuyersProfile('fieldsCompleted', { completed: completedFields, total: totalFields })}
              {missingFields.length > 0 && (
                <span className="ml-2 text-amber-700">
                  • {tBuyersProfile('missingFields', {
                    fields: missingFields.map(field => getFieldLabel(field.key)).join(', '),
                  })}
                </span>
              )}
            </div>
          </div>
        );
      })()}
      
      {/* Compact identity + logistics strip */}
      <div className="rounded-lg border border-[#e6e6e6] bg-white p-4">
        <div className="flex min-w-0 flex-col gap-4 @3xl/main:flex-row @3xl/main:items-stretch">
          <div className="flex min-w-0 flex-1 gap-3">
            <div className="h-14 w-14 shrink-0 overflow-hidden rounded-full border-2 border-gray-200 bg-gray-100 flex items-center justify-center">
            {buyer.avatar ? (
                <img src={buyer.avatar} alt={buyer.owner || buyer.storeName || ''} className="h-full w-full object-cover" />
            ) : (
                <User className="h-7 w-7 text-gray-400" />
            )}
          </div>
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex min-w-0 flex-col gap-2 @2xl/main:flex-row @2xl/main:items-start @2xl/main:justify-between">
                <div className="min-w-0 flex-1">
                  <h3
                    className="text-base font-bold leading-snug text-black line-clamp-2 @2xl/main:text-lg"
                    title={buyer.storeName?.trim() || undefined}
                  >
                    {buyer.storeName?.trim() ? (
                      buyer.storeName
                    ) : (
                      <span className="text-red-600">{tShared('missing.storeName')}</span>
                    )}
                  </h3>
                  <p
                    className="mt-0.5 truncate text-sm text-gray-600"
                    title={buyer.owner?.trim() || undefined}
                  >
                    {buyer.owner?.trim() ? (
                      buyer.owner
                    ) : (
                      <span className="font-medium text-red-600">{tShared('missing.ownerName')}</span>
                    )}
                  </p>
          </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  {buyer.status === 'Active' && (
                    <span className="inline-block rounded-full bg-green-100 px-2 py-0.5 text-xs font-bold text-green-600">
                      {translateStatus('Active')}
                    </span>
                  )}
                  {buyer.status === 'Prospect' && (
                    <span className="inline-block rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-600">
                      {translateStatus('Prospect')}
                    </span>
                  )}
                  {buyer.status === 'Inactive' && (
                    <span className="inline-block rounded-full bg-gray-200 px-2 py-0.5 text-xs font-bold text-gray-500">
                      {translateStatus('Inactive')}
                    </span>
                  )}
                  {buyer.status === 'Blocked' && (
                    <span className="inline-block rounded-full bg-red-100 px-2 py-0.5 text-xs font-bold text-red-500">
                      {translateStatus('Blocked')}
                    </span>
                  )}
                  {buyer.status === 'Prospect' && (
                    <Link
                      href={`/clients/buyers/buyer-matching?buyerId=${encodeURIComponent(buyer.buyerId)}`}
                      className="text-xs font-medium text-[#0a61d7] hover:underline"
                    >
                      {tBuyersProfile('matchWithOrder')}
                    </Link>
                  )}
          </div>
          </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500">
                {buyer.businessType?.trim() ? (
                  <span className="group relative inline-flex items-center gap-1 rounded-md bg-gray-100 px-1.5 py-0.5 font-medium text-gray-700">
                    <Tag className="h-3 w-3" />
                    {buyer.businessType}
                    <span className="pointer-events-none absolute left-0 top-full z-30 mt-1 hidden w-64 rounded-lg border border-[#e6e6e6] bg-white p-3 text-left font-normal shadow-lg group-hover:block">
                      <span className="block text-[11px] text-gray-500">{tBuyersProfile('segmentMain')}</span>
                      <span className="mb-2 block text-xs font-medium text-black">{buyer.businessType}</span>
                      <span className="block text-[11px] text-gray-500">{tBuyersProfile('segmentSub')}</span>
                      <span className="mb-2 block text-xs font-medium text-black">
                        {buyer.subChannel?.trim() || tBuyersProfile('segmentEmpty')}
                      </span>
                      <span className="block text-[11px] text-gray-500">{tBuyersProfile('segmentOutlet')}</span>
                      <span className="block text-xs font-medium text-black">
                        {buyer.outletExamples?.trim() || tBuyersProfile('segmentEmpty')}
                      </span>
                    </span>
                  </span>
                ) : (
                  <span className="font-medium text-red-600">{tShared('missing.businessType')}</span>
                )}
                <span className="font-medium text-gray-500">
                  {tShared('mobileLabels.id')} {buyer.buyerId}
                </span>
                <span className="inline-flex min-w-0 items-center gap-1">
                  <Phone className="h-3 w-3 shrink-0" />
                  <span className="truncate">
                    {buyer.phone?.trim() ? (
                      buyer.phone
                    ) : (
                      <span className="font-medium text-red-600">{tShared('missing.phone')}</span>
                    )}
                  </span>
                </span>
                {buyer.email?.trim() ? (
                  <span className="inline-flex min-w-0 max-w-full items-center gap-1">
                    <Mail className="h-3 w-3 shrink-0" />
                    <span className="truncate" title={buyer.email}>
                      {buyer.email}
                    </span>
                  </span>
                ) : null}
          </div>

              <div className="flex min-w-0 items-start gap-1.5 text-xs text-gray-500">
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <div className="min-w-0 flex-1">
                  {hasAddress ? (
                    <>
                      <p className="line-clamp-2 font-medium text-black" title={addressText}>
                        {addressText}
                      </p>
                      <button
                        type="button"
                        onClick={() => setShowAddressMap(true)}
                        className="mt-0.5 text-xs font-semibold text-[#0a61d7] hover:underline"
                      >
                        {tBuyersProfile('viewInMaps')}
                      </button>
                    </>
                  ) : (
                    <span className="font-medium text-red-600">{tShared('missing.address')}</span>
                  )}
        </div>
              </div>

              <div className="flex min-w-0 items-center gap-1.5 text-xs text-gray-500">
                <Calendar className="h-3.5 w-3.5 shrink-0" />
                <span>
                  {tBuyersProfile('lastVisit')}{' '}
                  <span className="font-medium text-gray-700">
                    {logisticsLastVisit(buyer) || '—'}
                </span>
                </span>
              </div>
              </div>
            </div>  

          <div className="flex w-full shrink-0 flex-col justify-center gap-2 border-t border-gray-100 pt-3 @3xl/main:w-52 @3xl/main:border-l @3xl/main:border-t-0 @3xl/main:pl-4 @3xl/main:pt-0">
            <div className="text-xs font-semibold text-black">{tBuyersProfile('logisticsNotes')}</div>
            <div className="flex items-start gap-1.5 text-xs">
              <Truck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gray-400" />
              <div className="min-w-0">
                <div className="text-gray-500">{tBuyersProfile('preferredDays')}</div>
                <div className="truncate font-medium text-black" title={logistics?.preferredDays || undefined}>
                  {logistics?.preferredDays?.trim() ? (
                    logistics.preferredDays
                  ) : (
                    <span className="font-normal text-gray-400">—</span>
                  )}
        </div>
            </div>
            </div>
            <div className="flex items-start gap-1.5 text-xs">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gray-400" />
              <div className="min-w-0">
                <div className="text-gray-500">{tBuyersProfile('lastOrderDate')}</div>
                <div className="font-medium text-black">
                {(() => {
                  if (orderDetails && orderDetails.length > 0) {
                    const validDates = orderDetails
                      .map((order: OrderDetail) => order.lastOrderDate)
                      .filter((date: string) => date && String(date).trim())
                      .map((date: string) => new Date(date))
                      .filter((date: Date) => !isNaN(date.getTime()));
                    if (validDates.length > 0) {
                      const mostRecentDate = new Date(Math.max(...validDates.map((d: Date) => d.getTime())));
                        return mostRecentDate.toISOString().split('T')[0];
                    }
                  }
                    return <span className="font-normal text-gray-400">—</span>;
                })()}
            </div>
            </div>
            </div>
            <div className="flex items-start gap-1.5 text-xs">
              <BarChart2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gray-400" />
              <div className="min-w-0">
                <div className="text-gray-500">{tBuyersProfile('shipmentSuccess')}</div>
                <div className="font-medium text-black">
                  {logistics?.shipmentSuccess?.trim() ? (
                    logistics.shipmentSuccess
                  ) : (
                    <span className="font-normal text-gray-400">—</span>
              )}
            </div>
            </div>
          </div>
        </div>
      </div>
      </div>
      <div className="grid grid-cols-1 gap-4 @3xl/main:grid-cols-7">
        <div className="min-w-0 @3xl/main:col-span-4 flex">
      {/* Business description (from notes) — between profile row and orders */}
      <div className="min-w-0 w-full h-full bg-white rounded-lg border border-[#e6e6e6] p-4 relative">
        <div className="mb-3 font-semibold text-md text-black">{tBuyersProfile('businessDescription')}</div>
        {notes.length === 0 ? (
          <p className="text-sm text-gray-500">{tBuyersProfile('noBusinessDescription')}</p>
        ) : (
          <div className="flex flex-col gap-3">
            {notes
              .filter((note) => !/^Region:\s*/i.test(note.trim()))
              .map((note, i) => (
                <p key={`desc-${i}`} className="text-sm leading-relaxed text-gray-700 whitespace-pre-wrap">
                  {note}
                </p>
              ))}
            {notes.some((note) => /^Region:\s*/i.test(note.trim())) ? (
              <div className="flex flex-wrap gap-1.5">
                {notes
                  .filter((note) => /^Region:\s*/i.test(note.trim()))
                  .map((note, i) => (
                    <span
                      key={`region-${i}`}
                      className="inline-block rounded-full bg-gray-200 px-2 py-1 text-xs text-gray-600"
                    >
                      {note}
                    </span>
                  ))}
          </div>
            ) : null}
          </div>
        )}
          </div>
        </div>
        <div className="min-w-0 @3xl/main:col-span-3 flex">
        <section className="min-w-0 w-full h-full rounded-lg border border-[#e6e6e6] bg-white p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h3 className="text-md font-semibold text-black">Assigned Sales</h3>{assignedSales.length === 1 && <Link href={`/sales/team/details?id=${encodeURIComponent(assignedSales[0].id)}`} className="inline-flex items-center gap-1 text-xs font-semibold leading-none text-[#0a61d7] hover:text-[#084ba6]" >View sales details <ArrowRight className="h-4 w-4" /></Link>}</div>
          {assignedSales.length === 0 ? (
            <p className="text-sm text-gray-500">No sales agent assigned.</p>
          ) : (
            <div className="space-y-4">
              {assignedSales.map((agent) => (
                <div key={agent.id} className="space-y-2 text-sm">
                  <div className="font-semibold text-gray-900">{agent.name}</div>
                  <div className="text-gray-600">Position: <span className="text-gray-900">{agent.role || '—'}</span></div>
                  <div className="text-gray-600">Phone: <span className="text-gray-900">{agent.phone || '—'}</span></div>
                  <div className="text-gray-600">Gender: <span className="text-gray-900">{agent.sex || '—'}</span></div>
                  {assignedSales.length > 1 && <Link href={`/sales/team/details?id=${encodeURIComponent(agent.id)}`} className="inline-flex items-center gap-1 text-xs font-semibold leading-none text-[#0a61d7] hover:text-[#084ba6]">
                    View sales details <ArrowRight className="h-4 w-4" />
                  </Link>}
                </div>
              ))}
            </div>
          )}
        </section>
        </div>
      </div>
      {/* Second Row: Order/Product Details */}
      <div className="min-w-0 max-w-full bg-white rounded-lg border border-[#e6e6e6] p-4 relative">
        <div className="mb-4">
          <div className="font-semibold text-md text-black">{tBuyersProfile('orderSection')}</div>
        </div>
        <div className="flex flex-wrap gap-4 mb-2">
          <div className="text-xs text-gray-600 bg-gray-100 rounded px-3 py-1">{tBuyersProfile('totalOrdersLabel')} <span className="font-bold text-black">{formatBuyerOrderQuantityDisplay(totalOrders)}</span></div>
          <div className="text-xs text-gray-600 bg-gray-100 rounded px-3 py-1">{tBuyersProfile('totalSpendLabel')} <span className="font-bold text-[#0a61d7]">{formatCurrency(totalSpend, userCurrency)}</span></div>
          <div className="text-xs text-gray-600 bg-gray-100 rounded px-3 py-1">{tBuyersProfile('outstandingLabel')} <span className="font-bold text-[#f65911]">{formatCurrency(totalOutstanding, userCurrency)}</span></div>
        </div>
        {/* Above Order & Product Details table */}
        <div className="min-w-0 max-w-full overflow-x-auto rounded-lg">
          <table className="w-max min-w-full whitespace-nowrap text-xs font-medium text-left">
            <thead>
              <tr className="text-gray-500 bg-gray-100 whitespace-nowrap">
                <th className="py-2 px-4 font-medium uppercase">{tBuyersModal('colNo')}</th>
                <th className="py-2 px-4 font-medium uppercase">{tBuyersProfile('productName')}</th>
                <th className="py-2 px-4 font-medium uppercase">SKU</th>
                <th className="py-2 px-4 font-medium uppercase">Variant</th>
                <th className="py-2 px-4 font-medium uppercase">{tBuyersModal('colTotalOrders')}</th>
                <th className="py-2 px-4 font-medium uppercase">{tShared('columns.totalSpend')}</th>
                <th className="py-2 px-4 font-medium uppercase">{tShared('columns.outstanding')}</th>
                <th className="py-2 px-4 font-medium uppercase">{tBuyersModal('colLastOrderDate')}</th>
              </tr>
            </thead>
            <tbody>
              {pagedOrderDetails.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 px-4 text-center text-sm text-gray-500">
                    {tBuyersProfile('noOrders')}
                  </td>
                </tr>
              ) : (
                pagedOrderDetails.map((order: OrderDetail, idx: number) => (
                <tr
                  key={idx + (orderPage - 1) * orderRowsPerPage}
                  className="border-b last:border-b-0 cursor-pointer transition-colors hover:bg-gray-100 focus-within:bg-gray-100"
                  onMouseEnter={(event) => {
                    const rect = event.currentTarget.getBoundingClientRect();
                    const margin = 8;
                    const width = Math.min(256, window.innerWidth - margin * 2);
                    const left = Math.max(margin, Math.min(rect.left, window.innerWidth - width - margin));
                    setHoveredOrderKey(`${order.orderNo || order.productId || order.product}-${idx + (orderPage - 1) * orderRowsPerPage}`);
                    setHoveredOrderPosition({ top: rect.bottom + 4, left, width });
                    void loadHoverOrderDetail(order);
                  }}
                  onMouseLeave={() => { setHoveredOrderKey(null); setHoveredOrderPosition(null); }}
                  onClick={() => void openOrderDetail(order)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      void openOrderDetail(order);
                    }
                  }}
                  role="button"
                  tabIndex={0}
                  aria-label={`View order ${order.orderNo} details`}
                >
                  <td className="py-4 px-4 font-medium text-black">{(orderPage - 1) * orderRowsPerPage + idx + 1}</td>
                  <td className="py-4 px-4 text-black">
                    <div className="relative min-w-[12rem]">
                      <div className="text-xs font-medium text-black">{dedupeProductNames(order.product)}</div>
                      {dedupeProductNames(order.product).split(',').filter((name) => name.trim()).length > 1 ? (
                        <button
                          type="button"
                          className="mt-1 inline-flex rounded-md border border-gray-200 bg-gray-50 px-2 py-0.5 text-[10px] font-medium text-gray-600 transition hover:bg-gray-100"
                          onClick={(event) => { event.stopPropagation(); void openOrderDetail(order); }}
                          onKeyDown={(event) => event.stopPropagation()}
                        >
                          Consolidated order · {dedupeProductNames(order.product).split(',').filter((name) => name.trim()).length} products
                        </button>
                      ) : null}
                      {hoveredOrderKey === `${order.orderNo || order.productId || order.product}-${idx + (orderPage - 1) * orderRowsPerPage}` && hoveredOrderPosition && typeof document !== 'undefined'
                        ? createPortal(
                          <div
                            className="pointer-events-none fixed z-[95] rounded-lg border border-gray-200 bg-white p-3 text-left shadow-xl"
                            style={{ top: hoveredOrderPosition.top, left: hoveredOrderPosition.left, width: hoveredOrderPosition.width }}
                            role="tooltip"
                          >
                            <div className="mb-2 text-xs font-semibold text-gray-900">Order details</div>
                            <div className="space-y-1 text-[11px] leading-4 text-gray-600">
                              <div className="break-words">Order: <span className="font-medium text-gray-900">{order.orderNo || '—'}</span></div>
                              <div className="flex min-w-0 gap-1">
                                <span className="shrink-0">Product:</span>
                                <span className="min-w-0 truncate font-medium text-gray-900" title={dedupeProductNames(order.product) || undefined}>{dedupeProductNames(order.product) || '—'}</span>
                              </div>
                              {(() => {
                                const liveItems = hoverOrderDetails[order.orderNo]?.orderItems || [];
                                const matchedLine = matchBuyerOrderLine(order, liveItems);
                                const lineLevel = isLineLevelBuyerOrder(order);
                                if (isLiveBuyerOrder(order) && order.orderNo && hoverOrderLoading === order.orderNo && !hoverOrderDetails[order.orderNo] && !lineLevel) {
                                  return <div className="text-gray-500">Loading ordered items…</div>;
                                }
                                if (matchedLine) {
                                  return (
                                    <div className="rounded-md bg-gray-50 px-2 py-1.5">
                                      <div className="truncate font-medium text-gray-900" title={matchedLine.productName}>{matchedLine.productName}</div>
                                      <div className="break-words">Variant: <span className="font-medium text-gray-900">{matchedLine.variantNameSnapshot || ((matchedLine.variantOptionId ?? matchedLine.variantId) != null ? `Variant #${matchedLine.variantOptionId ?? matchedLine.variantId}` : '—')}</span></div>
                                      <div className="break-words">Ordered: <span className="font-medium text-gray-900">{formatBuyerOrderQuantityDisplay(matchedLine.packageQuantity)} {matchedLine.packageType || 'Pieces'}<FreePiecesMark count={lineFreePieces(matchedLine)} text={tBuyersProfile('freePieces', { count: String(lineFreePieces(matchedLine)) })} /></span></div>
                                      <div className="break-words text-gray-500">({matchedLine.piecesPerPackage || 1} pieces per package)</div>
                                    </div>
                                  );
                                }
                                if (lineLevel || !liveItems.length) {
                                  return (
                                    <div className="rounded-md bg-gray-50 px-2 py-1.5">
                                      <div className="truncate font-medium text-gray-900" title={dedupeProductNames(order.product) || undefined}>{dedupeProductNames(order.product) || '—'}</div>
                                      <div className="break-words">Variant: <span className="font-medium text-gray-900">{order.variantName || '—'}</span></div>
                                      <div className="break-words">Ordered: <span className="font-medium text-gray-900">{order.totalOrders ? normalizeBuyerOrderTotal(order.totalOrders, order.stockType || 'Pieces') : '—'}<FreePiecesMark count={order.freeItems} text={tBuyersProfile('freePieces', { count: String(order.freeItems || 0) })} /></span></div>
                                      <div className="break-words text-gray-500">({Math.max(1, Number(order.piecesPerPackage) || 1)} pieces per package)</div>
                                    </div>
                                  );
                                }
                                return (
                                  <div className="space-y-1">
                                    {liveItems.slice(0, 2).map((item) => (
                                      <div key={item.id} className="rounded-md bg-gray-50 px-2 py-1.5">
                                        <div className="truncate font-medium text-gray-900" title={item.productName}>{item.productName}</div>
                                        <div className="break-words">Variant: <span className="font-medium text-gray-900">{item.variantNameSnapshot || ((item.variantOptionId ?? item.variantId) != null ? `Variant #${item.variantOptionId ?? item.variantId}` : '—')}</span></div>
                                        <div className="break-words">Ordered: <span className="font-medium text-gray-900">{formatBuyerOrderQuantityDisplay(item.packageQuantity)} {item.packageType || 'Pieces'}<FreePiecesMark count={lineFreePieces(item)} text={tBuyersProfile('freePieces', { count: String(lineFreePieces(item)) })} /></span></div>
                                        <div className="break-words text-gray-500">({item.piecesPerPackage || 1} pieces per package)</div>
                                      </div>
                                    ))}
                                    {liveItems.length > 2 ? (
                                      <div className="px-2 pt-1 text-[11px] font-medium text-gray-500">
                                        + {liveItems.length - 2} more...
                                      </div>
                                    ) : null}
                                  </div>
                                );
                              })()}
                              <div className="break-words">Last order: <span className="font-medium text-gray-900">{order.lastOrderDate || '—'}</span></div>
                              <div className="break-words">Total spend: <span className="font-semibold text-[#0a61d7]">{formatCurrency(parseNumberByCurrency(String(order.totalSpend || '0'), userCurrency), userCurrency)}</span></div>
                            </div>
                            <div className="mt-2 border-t border-gray-100 pt-2 text-[10px] text-gray-400">Click to view the full order breakdown.</div>
                          </div>,
                          document.body,
                        )
                        : null}
                    </div>
                  </td>
                  <td className="py-4 px-4 text-black">
                    {(() => {
                      const liveItems = hoverOrderDetails[order.orderNo]?.orderItems || [];
                      const matched = matchBuyerOrderLine(order, liveItems);
                      if (matched?.productSkuSnapshot || (isLineLevelBuyerOrder(order) && order.sku)) {
                        return String(matched?.productSkuSnapshot || order.sku || '').trim() || '—';
                      }
                      const fromRecord = String(order.sku || '').split(',').map((v) => v.trim());
                      if (liveItems.length) {
                        const fromItems = liveItems.map((item) => item.productSkuSnapshot);
                        if (fromItems.some((value) => String(value || '').trim())) {
                          return compactOrderValues(fromItems);
                        }
                      }
                      return compactOrderValues(fromRecord);
                    })()}
                  </td>
                  <td className="py-4 px-4 text-black">
                    {(() => {
                      const liveItems = hoverOrderDetails[order.orderNo]?.orderItems || [];
                      const matched = matchBuyerOrderLine(order, liveItems);
                      if (matched?.variantNameSnapshot || (isLineLevelBuyerOrder(order) && order.variantName)) {
                        return String(matched?.variantNameSnapshot || order.variantName || '').trim() || '—';
                      }
                      const fromRecord = String(order.variantName || '').split(',').map((v) => v.trim());
                      if (liveItems.length) {
                        const fromItems = liveItems.map((item) => item.variantNameSnapshot);
                        if (fromItems.some((value) => String(value || '').trim())) {
                          return compactOrderValues(fromItems);
                        }
                      }
                      return compactOrderValues(fromRecord);
                    })()}
                  </td>
                  <td className="py-4 px-4 text-black">
                    {(() => {
                      const liveItems = hoverOrderDetails[order.orderNo]?.orderItems || [];
                      const matched = matchBuyerOrderLine(order, liveItems);
                      if (matched) {
                        return (
                          <>
                            {formatBuyerOrderQuantityDisplay(matched.packageQuantity)} {matched.packageType || 'Pieces'}
                            <FreePiecesMark count={lineFreePieces(matched)} text={tBuyersProfile('freePieces', { count: String(lineFreePieces(matched)) })} />
                          </>
                        );
                      }
                      if (isLineLevelBuyerOrder(order) || !liveItems.length) {
                        return (
                          <>
                            {order.totalOrders
                              ? normalizeBuyerOrderTotal(order.totalOrders, order.stockType || 'Pieces')
                              : order.totalOrders}
                            <FreePiecesMark count={order.freeItems} text={tBuyersProfile('freePieces', { count: String(order.freeItems || 0) })} />
                          </>
                        );
                      }
                      const free = liveItems.reduce((sum, item) => sum + lineFreePieces(item), 0);
                      return (
                        <>
                          {paidUnitSummary(liveItems)}
                          <FreePiecesMark count={free} text={tBuyersProfile('freePieces', { count: String(free) })} />
                        </>
                      );
                    })()}
                  </td>
                  <td className="py-4 px-4 text-[#0a61d7] font-semibold">
                    {formatCurrency(parseNumberByCurrency(String(order.totalSpend), userCurrency), userCurrency)}
                  </td>
                  <td className="py-4 px-4 text-[#f65911] font-semibold">
                    {formatCurrency(parseNumberByCurrency(String(order.outstanding), userCurrency), userCurrency)}
                  </td>
                  <td className="py-4 px-4 text-black">{order.lastOrderDate}</td>
                </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
          {/* Pagination Info and Controls */}
          <div className="flex flex-col md:flex-row md:items-center md:justify-between mt-4 gap-2">
            <div className="text-xs text-gray-500">
              {tShared('pagination.showing', {
                from: (orderPage - 1) * orderRowsPerPage + (totalOrderRows === 0 ? 0 : 1),
                to: Math.min(orderPage * orderRowsPerPage, totalOrderRows),
                total: totalOrderRows,
              })}
            </div>
            <div className="flex items-center justify-end gap-3">
              <button
                className="p-2 rounded-lg hover:bg-gray-100 disabled:opacity-50"
                onClick={() => setOrderPage(p => Math.max(1, p - 1))}
                disabled={orderPage === 1}
                aria-label={tShared('previousPage')}
              >
                <ChevronLeft className="w-4 h-4 text-gray-500" />
              </button>
              {getVisiblePageNumbers(orderPage, totalOrderPages).map(p => (
                <button
                  key={p}
                  className={`px-3 py-2 rounded-lg font-semibold text-sm transition ${
                    p === orderPage ? 'bg-[#0a61d7] text-white' : 'bg-white text-[#0a61d7] hover:bg-[#f7faff]'
                  }`}
                  onClick={() => setOrderPage(p)}
                >
                  {p}
                </button>
              ))}
              <button
                className="p-2 rounded-lg hover:bg-gray-100 disabled:opacity-50"
                onClick={() => setOrderPage(p => Math.min(totalOrderPages, p + 1))}
                disabled={orderPage === totalOrderPages}
                aria-label={tShared('nextPage')}
              >
                <ChevronRight className="w-4 h-4 text-gray-500" />
              </button>
            </div>
          </div>
        </div>
      {/* Return History — accepted + completed returns only */}
      <div className="min-w-0 max-w-full bg-white rounded-lg border border-[#e6e6e6] p-4 relative">
        <div className="mb-4">
          <div className="font-semibold text-md text-black">{tBuyersProfile('returnSection')}</div>
        </div>
        <div className="flex flex-wrap gap-4 mb-2">
          <div className="text-xs text-gray-600 bg-gray-100 rounded px-3 py-1">
            {tBuyersProfile('totalReturnCreditLabel')}{' '}
            <span className="font-bold text-[#0a61d7]">
              {formatCurrency(totalReturnCredit, userCurrency)}
            </span>
          </div>
        </div>
        <div className="min-w-0 max-w-full overflow-x-auto rounded-lg">
          <table className="w-max min-w-full whitespace-nowrap text-xs font-medium text-left">
            <thead>
              <tr className="text-gray-500 bg-gray-100 whitespace-nowrap">
                <th className="py-2 px-4 font-medium uppercase">{tBuyersModal('colNo')}</th>
                <th className="py-2 px-4 font-medium uppercase">{tBuyersProfile('colOrderNo')}</th>
                <th className="py-2 px-4 font-medium uppercase">{tBuyersProfile('productName')}</th>
                <th className="py-2 px-4 font-medium uppercase">{tBuyersProfile('colQtyReturned')}</th>
                <th className="py-2 px-4 font-medium uppercase">{tBuyersProfile('colReturnCredit')}</th>
                <th className="py-2 px-4 font-medium uppercase">{tBuyersProfile('colReturnReason')}</th>
                <th className="py-2 px-4 font-medium uppercase">{tBuyersProfile('colReturnedAt')}</th>
              </tr>
            </thead>
            <tbody>
              {pagedReturnDetails.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 px-4 text-center text-sm text-gray-500">
                    {tBuyersProfile('noReturns')}
                  </td>
                </tr>
              ) : (
                pagedReturnDetails.map((row, idx) => (
                  <tr
                    key={`${row.orderNo}-${row.returnRequestId ?? 'r'}-${idx + (safeReturnPage - 1) * returnRowsPerPage}`}
                    className="border-b last:border-b-0"
                  >
                    <td className="py-4 px-4 font-medium text-black">
                      {(safeReturnPage - 1) * returnRowsPerPage + idx + 1}
                    </td>
                    <td className="py-4 px-4 text-black">
                      {row.orderNo ? (
                        <Link
                          href={`/orders/details/${encodeURIComponent(row.orderNo)}`}
                          className="font-medium text-[#0a61d7] hover:underline"
                        >
                          {row.orderNo}
                        </Link>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="py-4 px-4 text-black">
                      <div className="font-medium text-black">{row.product || '—'}</div>
                      {row.variantName ? (
                        <div className="text-[10px] text-gray-500">{row.variantName}</div>
                      ) : null}
                    </td>
                    <td className="py-4 px-4 text-black">
                      {row.quantityReturned} {row.stockType || 'Pieces'}
                    </td>
                    <td className="py-4 px-4 font-semibold text-[#0a61d7]">
                      {formatCurrency(Number(row.lineCreditAmount) || 0, userCurrency)}
                    </td>
                    <td className="py-4 px-4 text-black max-w-[16rem] truncate" title={row.reason || undefined}>
                      {row.reason || '—'}
                    </td>
                    <td className="py-4 px-4 text-black">
                      {formatDate(row.returnedAt) || '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
          <div className="flex flex-col md:flex-row md:items-center md:justify-between mt-4 gap-2">
            <div className="text-xs text-gray-500">
              {tShared('pagination.showing', {
                from: (safeReturnPage - 1) * returnRowsPerPage + (totalReturnRows === 0 ? 0 : 1),
                to: Math.min(safeReturnPage * returnRowsPerPage, totalReturnRows),
                total: totalReturnRows,
              })}
            </div>
            <div className="flex items-center justify-end gap-3">
              <button
                className="p-2 rounded-lg hover:bg-gray-100 disabled:opacity-50"
                onClick={() => setReturnPage((p) => Math.max(1, p - 1))}
                disabled={safeReturnPage === 1}
                aria-label={tShared('previousPage')}
              >
                <ChevronLeft className="w-4 h-4 text-gray-500" />
              </button>
              {getVisiblePageNumbers(safeReturnPage, totalReturnPages).map((p) => (
                <button
                  key={p}
                  className={`px-3 py-2 rounded-lg font-semibold text-sm transition ${
                    p === safeReturnPage ? 'bg-[#0a61d7] text-white' : 'bg-white text-[#0a61d7] hover:bg-[#f7faff]'
                  }`}
                  onClick={() => setReturnPage(p)}
                >
                  {p}
                </button>
              ))}
              <button
                className="p-2 rounded-lg hover:bg-gray-100 disabled:opacity-50"
                onClick={() => setReturnPage((p) => Math.min(totalReturnPages, p + 1))}
                disabled={safeReturnPage === totalReturnPages}
                aria-label={tShared('nextPage')}
              >
                <ChevronRight className="w-4 h-4 text-gray-500" />
              </button>
            </div>
          </div>
      </div>
      {/* Active rates / Offers — match Order & Product Details card/table styling */}
      <div className="bg-white rounded-lg border border-[#e6e6e6] p-4 relative">
        <div className="flex items-center justify-between mb-4">
          <div className="font-semibold text-md text-black">{tBuyersProfile('offersSection')}</div>
          <button
            type="button"
            className="flex items-center gap-1 px-4 py-2 rounded-lg bg-[#0a61d7] text-white font-medium hover:bg-[#084fb3] transition text-sm"
            onClick={() => router.push(`/offers/rates/new?buyerId=${encodeURIComponent(buyer.buyerId)}`)}
          >
            <Plus className="w-4 h-4" />
            {tBuyersProfile('addRate')}
          </button>
        </div>
        {offersLoading ? (
          <div className="text-sm text-gray-500 py-6 text-center">{tBuyersProfile('offersLoading')}</div>
        ) : (
          <div className="min-w-0 overflow-x-auto rounded-lg">
            <table className="min-w-full text-xs font-medium text-left">
              <thead>
                <tr className="text-gray-500 bg-gray-100 whitespace-nowrap">
                  <th className="py-2 px-4 font-medium uppercase">{tBuyersProfile('offerTarget')}</th>
                  <th className="py-2 px-4 font-medium uppercase">{tBuyersProfile('offerDiscount')}</th>
                  <th className="py-2 px-4 font-medium uppercase">{tBuyersProfile('offerDates')}</th>
                  <th className="py-2 px-4 font-medium uppercase">{tBuyersProfile('offerStatus')}</th>
                  <th className="py-2 px-4 font-medium uppercase text-right">{tBuyersProfile('offerActions')}</th>
                </tr>
              </thead>
              <tbody>
                {buyerOffers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 px-4 text-center text-sm text-gray-500">
                      {tBuyersProfile('noOffers')}
                    </td>
                  </tr>
                ) : (
                  buyerOffers.map((offer) => (
                    <tr key={offer.id} className="border-b last:border-b-0">
                      <td className="py-4 px-4 text-black">
                        {offer.productName
                          ? offer.variantName
                            ? `${offer.productName} · ${offer.variantName}`
                            : `${offer.productName} (${tOffersTable('allVariants')})`
                          : offer.categoryLabel || offer.categoryId || '—'}
                      </td>
                      <td className="py-4 px-4 text-black">
                        {formatDiscount(offer, userCurrency)}
                      </td>
                      <td className="py-4 px-4 text-black">
                        {offer.endDate
                          ? `${formatDate(offer.startDate)} → ${formatDate(offer.endDate)}`
                          : tOffersTable('unlimited')}
                      </td>
                      <td className="py-4 px-4">
                        <span
                          className={`inline-flex px-2 py-1 rounded-full text-xs font-bold ${
                            offer.status === 'active'
                              ? 'bg-green-100 text-green-500'
                              : offer.status === 'expired'
                                ? 'bg-gray-100 text-gray-500'
                                : offer.status === 'draft'
                                  ? 'bg-yellow-100 text-yellow-500'
                                  : 'bg-gray-100 text-gray-500'
                          }`}
                        >
                          {translateOfferStatus(offer.status)}
                        </span>
                      </td>
                      <td className="py-4 px-4 text-right">
                        <button
                          type="button"
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white border border-[#e6e6e6] text-black font-medium hover:bg-gray-100 transition text-xs"
                          onClick={() =>
                            router.push(`/offers/rates/details?id=${encodeURIComponent(offer.id)}`)
                          }
                          title={tBuyersProfile('editRate')}
                        >
                          <Edit className="w-3.5 h-3.5" />
                          {tBuyersProfile('editRate')}
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {/* Third Row: Analytics */}
      <div className="bg-white rounded-lg border border-[#e6e6e6] p-4">
        <div className="font-semibold text-black mb-2">{tBuyersProfile('analytics')}</div>
        
        {orderDetails.length === 0 ? (
          <div className="rounded-lg border border-dashed border-gray-200 bg-gray-50 py-12 text-center text-sm text-gray-500">
            {tBuyersProfile('noAnalytics')}
          </div>
        ) : (
        <>
        {/* Analytics Cards Row */}
        <div className="mb-4 grid grid-cols-1 gap-4 @4xl/main:grid-cols-2">
          
          {/* Monthly Orders Analytics */}
          <div className="p-3 bg-gray-50 rounded-lg">
            <div className="text-sm font-semibold text-gray-700 mb-2">{tBuyersProfile('monthlyOrdersAnalytics')}</div>
            <div className="text-xs text-gray-600">
              <div>{tBuyersProfile('totalMonthlyOrders')} <span className="font-medium">{formatBuyerOrderQuantityDisplay(totalOrders)}</span></div>
              <div className="border-b border-gray-300 pb-2">{tBuyersProfile('totalMonthlyRecords')} <span className="font-medium">{(() => {
                // Extract unique months from order dates
                const uniqueMonths = new Set();
                orderDetails.forEach((order: OrderDetail) => {
                  if (order.lastOrderDate) {
                    const monthKey = order.lastOrderDate.substring(0, 7); // Get YYYY-MM
                    uniqueMonths.add(monthKey);
                  }
                });
                return uniqueMonths.size;
              })()}</span></div>
              <div className="pt-2">{tBuyersProfile('avgMonthlyOrders')} <span className="font-semibold text-blue-500">{(() => {
                // Extract unique months from order dates
                const uniqueMonths = new Set();
                orderDetails.forEach((order: OrderDetail) => {
                  if (order.lastOrderDate) {
                    const monthKey = order.lastOrderDate.substring(0, 7); // Get YYYY-MM
                    uniqueMonths.add(monthKey);
                  }
                });
                const monthCount = uniqueMonths.size;
                return monthCount > 0 ? Math.round(totalOrders / monthCount) : 0;
              })()}</span></div>
            </div>
          </div>

          
          {/* Monthly Spending Analytics */}
          <div className="p-3 bg-gray-50 rounded-lg">
            <div className="text-sm font-semibold text-gray-700 mb-2">{tBuyersProfile('monthlySpendingAnalytics')}</div>
            <div className="text-xs text-gray-600">
              <div>{tBuyersProfile('totalMonthlySpending')} <span className="font-medium">{formatCurrency(totalSpend, userCurrency)}</span></div>
              <div className="border-b border-gray-300 pb-2">{tBuyersProfile('totalMonthlyRecords')} <span className="font-medium">{(() => {
                // Extract unique months from order dates
                const uniqueMonths = new Set();
                orderDetails.forEach((order: OrderDetail) => {
                  if (order.lastOrderDate) {
                    const monthKey = order.lastOrderDate.substring(0, 7); // Get YYYY-MM
                    uniqueMonths.add(monthKey);
                  }
                });
                return uniqueMonths.size;
              })()}</span></div>
              <div className="pt-2">{tBuyersProfile('avgMonthlySpending')} <span className="font-semibold text-green-500">{currency}{(() => {
                // Extract unique months from order dates
                const uniqueMonths = new Set();
                orderDetails.forEach((order: OrderDetail) => {
                  if (order.lastOrderDate) {
                    const monthKey = order.lastOrderDate.substring(0, 7); // Get YYYY-MM
                    uniqueMonths.add(monthKey);
                  }
                });
                const monthCount = uniqueMonths.size;
                return monthCount > 0 ? formatNumber(Math.round(totalSpend / monthCount)) : 0;
              })()}</span></div>
            </div>
          </div>
        </div>
        
        <p className="text-xs text-gray-500 italic mb-2">{tBuyersProfile('analyticsNote')}</p>
        <div className="flex flex-col gap-6 @4xl/main:flex-row">
          <div className="min-w-0 flex-1 rounded-lg border border-[#e6e6e6] bg-white p-4">
            <div className="text-lg font-semibold text-gray-900 mb-6">{tBuyersProfile('chartOrdersPerMonth')}</div>
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={analyticsData} margin={{ top: 20, right: 30, left: 20, bottom: 20 }}>
                <defs>
                  <linearGradient id="ordersGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#0a61d7" stopOpacity={0.8}/>
                    <stop offset="100%" stopColor="#0a61d7" stopOpacity={0.6}/>
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="2 4" stroke="#000000" strokeOpacity={0.2} horizontal={true} vertical={false} />
                <XAxis 
                  dataKey="month" 
                  stroke="#64748B" 
                  fontSize={12}
                  fontWeight={500}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis 
                  stroke="#64748B" 
                  fontSize={12}
                  fontWeight={500}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip 
                  formatter={(value: number) => [tBuyersProfile('tooltipOrdersCount', { count: value }), tBuyersProfile('tooltipOrders')]}
                  labelStyle={{ 
                    color: '#1E293B', 
                    fontWeight: 600,
                    fontSize: '14px'
                  }}
                  contentStyle={{ 
                    backgroundColor: 'white', 
                    border: 'none',
                    borderRadius: '12px',
                    boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 4px 6px -2px rgba(0, 0, 0, 0.05)',
                    padding: '16px'
                  }}
                  cursor={{ fill: '#F1F5F9', fillOpacity: 0.3 }}
                  itemStyle={{ color: '#0a61d7' }}
                />
                <Bar 
                  dataKey="orders" 
                  fill="url(#ordersGradient)" 
                  radius={[6, 6, 0, 0]}
                  maxBarSize={50}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="min-w-0 flex-1 rounded-lg border border-[#e6e6e6] bg-white p-4">
            <div className="text-lg font-semibold text-gray-900 mb-6">{tBuyersProfile('chartSpendingPerMonth')}</div>
            <ResponsiveContainer width="100%" height={300}>
              <LineChart data={analyticsData} margin={{ top: 20, right: 50, left: 50, bottom: 20 }}>
                <defs>
                  <linearGradient id="spendingGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#f65911" stopOpacity={0.4}/>
                    <stop offset="50%" stopColor="#f65911" stopOpacity={0.2}/>
                    <stop offset="100%" stopColor="#f65911" stopOpacity={0.05}/>
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="2 4" stroke="#000000" strokeOpacity={0.2} horizontal={true} vertical={false} />
                <XAxis 
                  dataKey="month" 
                  stroke="#64748B" 
                  fontSize={12}
                  fontWeight={500}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis 
                  stroke="#64748B" 
                  fontSize={12}
                  fontWeight={500}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(value) => formatCurrency(value, userCurrency)}
                />
                <Tooltip 
                  formatter={(value: number) => [formatCurrency(Number(value), userCurrency), tBuyersProfile('tooltipSpending')]}
                  labelStyle={{ 
                    color: '#1E293B', 
                    fontWeight: 600,
                    fontSize: '14px'
                  }}
                  contentStyle={{ 
                    backgroundColor: 'white', 
                    border: 'none',
                    borderRadius: '12px',
                    boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 4px 6px -2px rgba(0, 0, 0, 0.05)',
                    padding: '16px'
                  }}
                  cursor={{ fill: '#F1F5F9', fillOpacity: 0.3 }}
                  itemStyle={{ color: '#f65911' }}
                />
                <Line 
                  type="monotone" 
                  dataKey="spending" 
                  stroke="#f65911" 
                  strokeWidth={3}
                  dot={{ 
                    fill: '#f65911', 
                    strokeWidth: 2, 
                    r: 4,
                    stroke: 'white',
                    filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.1))'
                  }}
                  activeDot={{ 
                    r: 6, 
                    stroke: '#f65911', 
                    strokeWidth: 3,
                    fill: 'white',
                    filter: 'drop-shadow(0 4px 8px rgba(0,0,0,0.15))'
                  }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
        </>
        )}
      </div>
      {selectedOrder && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !orderDetailLoading) closeOrderDetail();
          }}
        >
          <div
            className="relative max-h-[90vh] w-full max-w-5xl overflow-y-auto rounded-2xl border border-[#e6e6e6] bg-white p-5 shadow-xl"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              onClick={closeOrderDetail}
              className="absolute right-4 top-4 rounded-full p-2 text-gray-600 transition hover:bg-gray-100"
              aria-label="Close order details"
            >
              <X className="h-5 w-5" />
            </button>

            <div className="mb-4 border-b border-[#e6e6e6] pb-3 pr-10">
              <h3 className="text-xl font-bold text-black">Order Details</h3>
              <p className="mt-1 text-sm text-gray-500">
                {selectedOrder.orderNo || '—'} · {selectedOrder.lastOrderDate || '—'}
              </p>
            </div>

            {orderDetailLoading ? (
              <div className="flex items-center justify-center gap-3 py-16 text-sm text-gray-500">
                <span className="h-5 w-5 animate-spin rounded-full border-2 border-[#0a61d7] border-t-transparent" />
                Loading order items...
              </div>
            ) : orderDetailError ? (
              <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                {orderDetailError}
              </div>
            ) : orderDetail ? (
              <>
                <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-lg bg-gray-50 p-3">
                    <div className="text-xs text-gray-500">{tBuyersProfile('orderModalTotalPrice')}</div>
                    <div className="mt-1 font-semibold text-[#0a61d7]">{formatCurrency(orderDetail.totalAmount, userCurrency)}</div>
                  </div>
                  <div className="rounded-lg bg-gray-50 p-3">
                    <div className="text-xs text-gray-500">{tBuyersProfile('orderModalTotalPieces')}</div>
                    <div className="mt-1 font-semibold text-black">
                      {orderTotalPieces(orderDetail.orderItems)} {tBuyersProfile('orderModalPiecesUnit')}
                    </div>
                  </div>
                </div>

                <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-black">
                  <Package className="h-4 w-4 text-gray-500" />
                  Ordered products ({orderDetail.orderItems.length})
                </div>

                {orderDetail.orderItems.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-gray-200 py-10 text-center text-sm text-gray-500">
                    No product lines found for this order.
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-[#e6e6e6]">
                    <table className="min-w-full text-left text-sm">
                      <thead className="bg-gray-100 text-xs uppercase text-gray-500">
                        <tr>
                          <th className="px-3 py-3">Product</th>
                          <th className="px-3 py-3">Stock type</th>
                          <th className="px-3 py-3">Quantity</th>
                          <th className="px-3 py-3">Pieces / package</th>
                          <th className="px-3 py-3">Price / package</th>
                          <th className="px-3 py-3">Subtotal</th>
                        </tr>
                      </thead>
                      <tbody>
                        {orderDetail.orderItems.map((item) => (
                          <tr key={item.id} className="border-t border-gray-100 align-middle">
                            <td className="px-3 py-3">
                              <div className="flex min-w-[220px] items-center gap-3">
                                <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-gray-200 bg-gray-50">
                                  {item.images?.[0] ? (
                                    <img src={item.images[0]} alt={item.productName} className="h-full w-full object-cover" />
                                  ) : (
                                    <div className="flex h-full w-full items-center justify-center text-gray-400">
                                      <Package className="h-6 w-6" />
                                    </div>
                                  )}
                                </div>
                                <div className="min-w-0">
                                  <div className="font-semibold text-black">{item.productName}</div>
                                  {item.variantNameSnapshot ? <div className="text-xs text-gray-500">{item.variantNameSnapshot}</div> : null}
                                  {item.productSkuSnapshot ? <div className="text-xs text-gray-500">SKU: {item.productSkuSnapshot}</div> : null}
                                </div>
                              </div>
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 text-black">{item.packageType || '—'}</td>
                            <td className="whitespace-nowrap px-3 py-3 text-black">
                              {item.packageQuantity}
                              <FreePiecesMark count={lineFreePieces(item)} text={tBuyersProfile('freePieces', { count: String(lineFreePieces(item)) })} />
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 text-black">{item.piecesPerPackage}</td>
                            <td className="whitespace-nowrap px-3 py-3 text-black">{item.pricePerPackage != null ? formatCurrency(item.pricePerPackage, userCurrency) : '—'}</td>
                            <td className="whitespace-nowrap px-3 py-3 font-semibold text-[#0a61d7]">{formatCurrency(item.subtotal, userCurrency)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            ) : null}

            <div className="mt-5 flex justify-end border-t border-[#e6e6e6] pt-4">
              <button
                type="button"
                onClick={closeOrderDetail}
                className="rounded-lg bg-gray-100 px-4 py-2 text-sm font-medium text-gray-700 transition hover:bg-gray-200"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      <MapFullscreenModal
        open={showAddressMap}
        onClose={() => setShowAddressMap(false)}
        title={tBuyersProfile('addressMapTitle')}
      >
        <div className="flex h-full min-h-0 flex-col gap-3">
          <p className="shrink-0 text-sm text-gray-700 whitespace-pre-wrap">{addressText}</p>
          {addressGeocode?.coordinates ? (
            <div className="min-h-0 flex-1">
              <MapComponent
                key={`buyer-address-map-${buyer.buyerId}`}
                accessToken={mapboxToken}
                markers={[
                  {
                    id: buyer.buyerId,
                    coordinates: addressGeocode.coordinates,
                    label: buyer.storeName || buyer.owner || addressText,
                    color: '#0a61d7',
                  },
                ]}
                center={addressGeocode.coordinates}
                zoom={15}
                height="100%"
                className="h-full min-h-0 rounded-none border-0"
                showControls={true}
              />
            </div>
          ) : (
            <p className="text-sm text-gray-500">
              {isGeocodingAddress
                ? tBuyersProfile('addressMapLoading')
                : tBuyersProfile('addressMapUnavailable')}
            </p>
          )}
        </div>
      </MapFullscreenModal>
    </div>
  );
}
