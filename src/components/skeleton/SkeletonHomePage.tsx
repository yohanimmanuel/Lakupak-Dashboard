/**
 * Loading state matching the fixed commercial workspace and intelligence sidebar.
 * Uses the same responsive columns, panel radii and borders as HomeDashboard.
 */
import { Skeleton } from '@/components/ui/Skeleton';

function MetricSkeleton() {
  return (
    <div className="flex min-w-0 flex-col rounded-lg border border-[#e6e6e6] bg-white p-4">
      <div className="flex items-center gap-3 border-b border-[#e6e6e6] pb-4">
        <Skeleton className="h-12 w-12 shrink-0 rounded-lg" />
        <div className="min-w-0 flex-1 space-y-2">
          <Skeleton className="h-3 w-24 max-w-full" />
          <Skeleton className="h-6 w-24 max-w-full" />
        </div>
      </div>
      <div className="mt-4 flex items-center gap-2">
        <Skeleton className="h-6 w-6 rounded-md" />
        <Skeleton className="h-3 w-24" />
      </div>
    </div>
  );
}

function PanelSkeleton({ kind }: { kind: 'orders' | 'products' | 'table' }) {
  return (
    <div className="flex h-full min-w-0 flex-col overflow-hidden rounded-lg border border-[#e6e6e6] bg-white">
      <div className="flex items-center justify-between gap-3 border-b border-[#e6e6e6] px-3 py-4">
        <div className="flex items-center gap-2">
          <Skeleton className="h-7 w-7 rounded-md" />
          <Skeleton className="h-4 w-32" />
        </div>
        <Skeleton className="h-4 w-20" />
      </div>
      <div className="flex flex-1 flex-col gap-3 p-4">
        {kind === 'orders' && <Skeleton className="h-56 w-full rounded-lg" />}
        {kind === 'products' && Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="flex flex-1 items-center gap-3 border-b border-[#e6e6e6] py-3 last:border-0">
            <Skeleton className="h-12 w-12 shrink-0 rounded-lg" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3 w-28" />
              <Skeleton className="h-3 w-full" />
              <Skeleton className="h-2 w-4/5 rounded-full" />
            </div>
          </div>
        ))}
        {kind !== 'products' && (
          <div className="overflow-hidden rounded-lg border border-[#e6e6e6]">
            <Skeleton className="h-9 w-full rounded-none" />
            {Array.from({ length: 3 }, (_, i) => (
              <div key={i} className="flex items-center gap-4 border-t border-[#e6e6e6] p-3">
                <Skeleton className="h-3 w-1/3" />
                <Skeleton className="h-3 w-1/4" />
                <Skeleton className="h-3 w-1/5" />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function SideSkeleton({ ai = false }: { ai?: boolean }) {
  return (
    <div className="space-y-3 rounded-lg border border-[#e6e6e6] bg-white p-3">
      <div className="flex items-center gap-2">
        <Skeleton className="h-6 w-6 rounded-md" />
        <Skeleton className="h-3 w-32" />
      </div>
      {ai ? (
        <>
          <div className="space-y-3 rounded-lg bg-gray-100 p-3">
            <Skeleton className="h-3 w-20 bg-gray-200" />
            <Skeleton className="h-3 w-full bg-gray-200" />
            <Skeleton className="h-3 w-4/5 bg-gray-200" />
          </div>
          <Skeleton className="h-7 w-32 rounded-full" />
        </>
      ) : (
        <>
          <div className="flex gap-4">
            <Skeleton className="h-10 w-20" />
            <Skeleton className="h-10 w-20" />
          </div>
          <Skeleton className="h-3 w-3/4" />
        </>
      )}
    </div>
  );
}

export function SkeletonHomePage() {
  return (
    <div className="flex min-h-full w-full min-w-0 flex-col bg-gradient-to-b from-gray-50 to-white p-4">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-7 w-48" />
          <Skeleton className="h-4 w-72 max-w-full" />
        </div>
        <Skeleton className="h-9 w-36 rounded-lg" />
      </div>
      <div className="grid min-w-0 grid-cols-1 items-start gap-3 @6xl/main:grid-cols-12">
        <main className="min-w-0 space-y-3 @6xl/main:col-span-9">
          <div className="grid grid-cols-2 gap-3 @3xl/main:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => <MetricSkeleton key={i} />)}
          </div>
          <div className="grid min-w-0 grid-cols-1 items-stretch gap-3 @4xl/main:grid-cols-12">
            <div className="min-w-0 @4xl/main:col-span-6"><PanelSkeleton kind="products" /></div>
            <div className="min-w-0 @4xl/main:col-span-6"><PanelSkeleton kind="table" /></div>
            <div className="min-w-0 @4xl/main:col-span-12"><PanelSkeleton kind="orders" /></div>
            <div className="min-w-0 @4xl/main:col-span-12"><PanelSkeleton kind="table" /></div>
            <div className="min-w-0 @4xl/main:col-span-12"><PanelSkeleton kind="table" /></div>
          </div>
        </main>
        <aside className="min-w-0 space-y-3 @6xl/main:col-span-3">
          <SideSkeleton />
          <SideSkeleton ai />
          <SideSkeleton ai />
          <SideSkeleton />
        </aside>
      </div>
    </div>
  );
}
