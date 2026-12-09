'use client';

import { SkeletonMarketplacePage } from '@/components/skeleton/SkeletonMarketplacePage';
import { DashboardRefreshButton, DashboardRefreshOverlay, useDashboardRefresh } from '@/components/shared/DashboardRefresh';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useUserStore } from '@/store/userStore';
import ProductsList from '@/components/marketplacecomp/ProductsList';
import MarketplacePerformance from '@/components/marketplacecomp/MarketplacePerformance';
import DistributorInfo from '@/components/marketplacecomp/DistributorInfo';
import { Calendar, RefreshCw, ChevronDown } from 'lucide-react';
import { usePendingDashboardTourStart } from '@/hooks/usePendingDashboardTourStart';
import { useMarketplaceTranslations } from '@/hooks/useMarketplaceTranslations';

const TIME_RANGE_VALUES = ['7d', '30d', '90d', '1y'] as const;

interface ProductVariantOption {
  sellingPrice: string;
}

interface MarketplaceProduct {
  id: number;
  productId: string;
  name: string;
  images: string[];
  status: string;
  marketplaceStatus: string;
  publishedAt?: string;
  returnPolicyDays?: number;
  variantOptions?: ProductVariantOption[];
  // Real marketplace metrics from UserActivity
  views: number;
  favorites: number;
  addedToCart: number;
  cartAbandoned: number;
  sales: number;
  revenue: number;
}

interface Company {
  name?: string;
  logo?: string;
  bannerImage?: string;
  businessAddress?: string;
  businessPhone?: string;
  businessEmail?: string;
  pickupAddress?: string;
  shippingPreferences?: string;
  defaultDeliveryLeadTimeMinDays?: number;
  defaultDeliveryLeadTimeMaxDays?: number;
}

// Removed GraphQL query and helper function - now using consolidated REST API

interface MarketplaceMetrics {
  totalSales: number;
  totalOrders: number;
  totalSold?: number;
  totalViews: number;
  totalFavorites?: number;
  totalAddedToCart?: number;
  cartAbandonedCount?: number;
  totalBuyers?: number;
  thisMonth?: {
    views: number;
    cart: number;
    favorites: number;
    sold: number;
  };
  lastMonth?: {
    views: number;
    cart: number;
    favorites: number;
    sold: number;
  };
  momChange?: {
    views: number | null;
    cart: number | null;
    favorites: number | null;
    sold: number | null;
  };
}

interface PaginationMetadata {
  totalCount: number;
  totalPages: number;
  currentPage: number;
  pageSize: number;
  hasMore: boolean;
  isTruncated: boolean;
}

export default function MarketplacePage() {
  const dashboardRefresh = useDashboardRefresh();
  const { user } = useUserStore();
  const { tPage, tShared, translateTimeRange } = useMarketplaceTranslations();
  const userCurrency = user?.currency || 'IDR';
  const [loading, setLoading] = useState(true);
  const [products, setProducts] = useState<MarketplaceProduct[]>([]);
  const [company, setCompany] = useState<Company | undefined>();
  const [overallMetrics, setOverallMetrics] = useState<MarketplaceMetrics | undefined>();
  const [followersCount, setFollowersCount] = useState<number>(0);
  const [paginationInfo, setPaginationInfo] = useState<PaginationMetadata | undefined>();
  const [timeRange, setTimeRange] = useState('30d');
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const timeRanges = TIME_RANGE_VALUES.map((value) => ({
    value,
    label: translateTimeRange(value),
  }));

  const currentRange = timeRanges.find(range => range.value === timeRange);

  const fetchMarketplaceData = useCallback(async () => {
    if (!user?.id) return;

    try {
      setLoading(true);
      
      // Single consolidated API call for all marketplace data
      // Fetches all products by default (limit=1000) for now
      // Can be updated to support client-side pagination in the future
      const response = await fetch(`/api/marketplace/data?userId=${user.id}&timeRange=${timeRange}`);
      
      if (!response.ok) {
        throw new Error('Failed to fetch marketplace data');
      }
      
      const data = await response.json();
      
      // Set all state from single response
      setProducts(data.products || []);
      setCompany(data.company);
      setOverallMetrics(data.overallMetrics);
      setPaginationInfo(data.pagination);

      // Followers count is shown prominently in Distributor section
      try {
        const r = await fetch(`/api/marketplace/followers-count?userId=${user.id}`);
        if (r.ok) {
          const fc = (await r.json()) as { followersCount?: number };
          setFollowersCount(typeof fc.followersCount === 'number' ? fc.followersCount : 0);
        }
      } catch {
        // silent
      }
      
      // Log warning if results are truncated
      if (data.pagination?.isTruncated) {
        console.warn(
          `Marketplace data truncated: Showing ${data.products?.length || 0} of ${data.pagination.totalCount} products. ` +
          `Consider implementing pagination for better performance.`
        );
      }
      
    } catch (error) {
      console.error('Error fetching marketplace data:', error);
    } finally {
      setLoading(false);
    }
  }, [user?.id, timeRange]);

  useEffect(() => {
    fetchMarketplaceData();
  }, [fetchMarketplaceData]);

  usePendingDashboardTourStart('marketplace', { ready: !loading && !!user?.id });

  // Handle dropdown click outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsDropdownOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  if (loading) {
    return <SkeletonMarketplacePage />;
  }

  const publishedCount = products.filter(p => p.marketplaceStatus === 'Published').length;

  return (
    <div className="flex min-h-full w-full min-w-0 flex-col bg-gradient-to-b from-gray-50 to-white p-4">
      {/* Header */}
      <div className="mb-4">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div data-tour="marketplace-page-header">
            <h1 className="text-2xl font-bold text-gray-900 mb-2">{tPage('title')}</h1>
          </div>
          <div className="flex items-center gap-3" data-tour="marketplace-actions">
            {/* Time Range Selector */}
            <div className="relative" ref={dropdownRef}>
              <button
                onClick={() => setIsDropdownOpen(!isDropdownOpen)}
                className="flex items-center gap-2 px-4 py-2 bg-white border border-[#e6e6e6] text-black rounded-lg hover:bg-gray-50 transition-colors text-sm font-medium"
              >
                <Calendar className="w-4 h-4" />
                {currentRange?.label}
                <ChevronDown className="w-4 h-4" />
              </button>
              
              {isDropdownOpen && (
                <div className="absolute top-full left-0 mt-1 w-full bg-white border border-[#e6e6e6] rounded-lg shadow-lg z-10">
                  {timeRanges.map((range) => (
                    <button
                      key={range.value}
                      onClick={() => {
                        setTimeRange(range.value);
                        setIsDropdownOpen(false);
                      }}
                      className={`w-full text-left px-4 py-2 text-sm hover:bg-gray-50 transition-colors first:rounded-t-lg last:rounded-b-lg ${
                        timeRange === range.value ? 'bg-blue-50 text-blue-600' : 'text-gray-700'
                      }`}
                    >
                      {range.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Refresh Button */}
            <DashboardRefreshButton onRefresh={() => void dashboardRefresh.refresh(async () => { await fetchMarketplaceData(); })} refreshing={dashboardRefresh.refreshing} label={tShared('refresh')} />
          </div>
        </div>
      </div>

      {/* Quick Stats */}
      <div className="mb-3 grid grid-cols-1 gap-3 @3xl/main:grid-cols-2 @5xl/main:grid-cols-3" data-tour="marketplace-quick-stats">
        <div className="bg-white rounded-lg border border-[#e6e6e6] p-4">
          <p className="text-sm text-gray-600 mb-1">{tPage('publishedProducts')}</p>
          <p className="text-3xl font-bold text-gray-900">{publishedCount}</p>
          <p className="text-xs text-gray-500 mt-1">{tPage('publishedHint')}</p>
        </div>
        <div className="bg-white rounded-lg border border-[#e6e6e6] p-4">
          <p className="text-sm text-gray-600 mb-1">{tPage('totalProducts')}</p>
          <p className="text-3xl font-bold text-gray-900">{products.length}</p>
          <p className="text-xs text-gray-500 mt-1">{tPage('totalHint')}</p>
        </div>
        <div className="bg-white rounded-lg border border-[#e6e6e6] p-4">
          <p className="text-sm text-gray-600 mb-1">{tPage('unpublished')}</p>
          <p className="text-3xl font-bold text-gray-900">{products.length - publishedCount}</p>
          <p className="text-xs text-gray-500 mt-1">{tPage('unpublishedHint')}</p>
        </div>
      </div>

      {/* Main Content */}
      <div className="space-y-3">
        {/* Distributor info (B2B marketplace) */}
        <div data-tour="marketplace-distributor">
        <DistributorInfo
          company={company}
          userCurrency={userCurrency}
          products={products}
          buyersCount={overallMetrics?.totalBuyers ?? 0}
          followersCount={followersCount}
          distributorUserId={typeof user?.id === 'number' ? user.id : null}
        />
        </div>

        {/* Performance Section (Main Focus) */}
        <div data-tour="marketplace-performance">
        <MarketplacePerformance
          products={products}
          userCurrency={userCurrency}
          overallMetrics={overallMetrics}
        />
        </div>

        {/* Products List Section */}
        <ProductsList products={products} />
      </div>
    <DashboardRefreshOverlay phase={dashboardRefresh.phase} />
    </div>
  );
}
