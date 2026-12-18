/**
 * Skeleton for the Orders page.
 * Matches layout: header → GPS map left + six metric cards right → orders table
 */
import { Skeleton } from '@/components/ui/Skeleton';

function StatCard() {
  return (
    <div className="flex min-h-[155px] flex-col gap-3 rounded-lg border border-[#e6e6e6] bg-white p-4">
      <div className="flex items-center gap-3 pb-3 border-b border-[#e6e6e6]">
        <Skeleton className="h-12 w-12 rounded-lg shrink-0" />
        <div className="flex flex-col gap-1.5">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-6 w-28" />
        </div>
      </div>
      <div className="flex items-center gap-2">
        <Skeleton className="h-4 w-4 rounded-full" />
        <Skeleton className="h-3 w-24" />
      </div>
    </div>
  );
}

function TableRow() {
  return (
    <div className="flex items-center gap-4 px-4 py-3 border-b border-[#f0f0f0] last:border-0">
      <Skeleton className="h-4 w-4 rounded" />
      <Skeleton className="h-9 w-9 rounded-full shrink-0" />
      <div className="flex-1 flex flex-col gap-1.5">
        <Skeleton className="h-3.5 w-36" />
        <Skeleton className="h-3 w-24" />
      </div>
      <Skeleton className="h-3.5 w-24 hidden md:block" />
      <Skeleton className="h-3.5 w-20 hidden lg:block" />
      <Skeleton className="h-6 w-20 rounded-full" />
      <Skeleton className="h-7 w-16 rounded-md" />
    </div>
  );
}

export function SkeletonOrdersPage() {
  return (
    <div className="flex min-h-full w-full min-w-0 flex-col bg-gradient-to-b from-gray-50 to-white p-4">
      <div className="w-full mx-auto">
        {/* Page header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-4">
          <div>
            <Skeleton className="h-7 w-36" />
          </div>
          <div className="flex items-center gap-2">
            <Skeleton className="h-9 w-24 rounded-lg" />
            <Skeleton className="h-9 w-28 rounded-lg" />
            <Skeleton className="h-9 w-28 rounded-lg" />
          </div>
        </div>

        {/* Match Orders page: map on left, six metric cards in a 2x3 grid on right. */}
        <div className="mb-3 grid min-w-0 grid-cols-1 items-stretch gap-3 @5xl/main:grid-cols-2">
          <div className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border border-[#e6e6e6] bg-white p-4">
            <div className="mb-4 flex items-center justify-between gap-3">
              <Skeleton className="h-6 w-48" />
              <div className="flex items-center gap-2">
                <Skeleton className="h-9 w-36 rounded-lg" />
                <Skeleton className="h-9 w-9 rounded-lg" />
              </div>
            </div>
            <Skeleton className="min-h-[360px] w-full flex-1 rounded-lg" />
          </div>
          <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 sm:grid-rows-3">
            {Array.from({ length: 6 }, (_, i) => <StatCard key={i} />)}
          </div>
        </div>

        {/* Orders table: status tabs, ordered-items action, search, date range and filters. */}
        <div className="overflow-hidden rounded-lg border border-[#e6e6e6] bg-white p-4">
          <div className="mb-4 flex items-center justify-between gap-3">
            <Skeleton className="h-10 w-full max-w-[850px] rounded-lg" />
            <Skeleton className="h-10 w-36 shrink-0 rounded-lg" />
          </div>
          <Skeleton className="mb-3 h-10 w-full rounded-lg" />
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Skeleton className="h-10 w-72 rounded-lg" />
            <Skeleton className="h-10 w-28 rounded-lg" />
            <Skeleton className="h-10 w-32 rounded-lg" />
            <Skeleton className="h-10 w-32 rounded-lg" />
          </div>
          {/* Column headers */}
          <div className="flex items-center gap-4 px-4 py-3 bg-gray-50 border-b border-[#e6e6e6]">
            <Skeleton className="h-3.5 w-3.5 rounded" />
            <Skeleton className="h-3.5 w-3.5 rounded" />
            <Skeleton className="h-3 w-24 flex-1" />
            <Skeleton className="h-3 w-20 hidden md:block" />
            <Skeleton className="h-3 w-16 hidden lg:block" />
            <Skeleton className="h-3 w-14" />
            <Skeleton className="h-3 w-14" />
          </div>
          {/* Rows */}
          {[...Array(8)].map((_, i) => <TableRow key={i} />)}
          {/* Pagination */}
          <div className="flex items-center justify-between px-4 py-3 border-t border-[#e6e6e6]">
            <Skeleton className="h-3.5 w-32" />
            <div className="flex items-center gap-2">
              <Skeleton className="h-8 w-8 rounded-md" />
              <Skeleton className="h-8 w-8 rounded-md" />
              <Skeleton className="h-8 w-8 rounded-md" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
