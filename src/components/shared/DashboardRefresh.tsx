'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, RefreshCw, XCircle } from 'lucide-react';

/** Supplier-style refresh feedback, with stale-response protection and safe cleanup. */
export function useDashboardRefresh() {
  const [refreshing, setRefreshing] = useState(false);
  const [phase, setPhase] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const generation = useRef(0);
  const busy = useRef(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const clearTimers = useCallback(() => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  }, []);

  useEffect(() => () => {
    generation.current += 1;
    clearTimers();
  }, [clearTimers]);

  const refresh = useCallback(async (fetcher: () => Promise<unknown>) => {
    if (busy.current) return;
    busy.current = true;
    const request = ++generation.current;
    clearTimers();
    setRefreshing(true);
    setPhase('loading');
    try {
      await fetcher();
      if (request === generation.current) setPhase('success');
    } catch {
      if (request === generation.current) setPhase('error');
    } finally {
      if (request === generation.current) {
        busy.current = false;
        setRefreshing(false);
        timers.current.push(setTimeout(() => {
          if (request === generation.current) setPhase('idle');
        }, 2500));
      }
    }
  }, [clearTimers]);

  return { refreshing, phase, refresh };
}

export function DashboardRefreshButton({
  onRefresh, refreshing, label = 'Refresh',
}: {
  onRefresh: () => void;
  refreshing: boolean;
  label?: string;
}) {
  return (
    <button type="button" onClick={onRefresh} disabled={refreshing}
      className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#e6e6e6] bg-white px-4 py-2 text-sm font-medium text-black transition hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-50 @4xl/main:w-auto">
      <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
      {label}
    </button>
  );
}

export function DashboardRefreshOverlay({
  phase, loadingLabel = 'Refreshing data...', successLabel = 'Data refreshed', errorLabel = 'Refresh failed',
}: {
  phase: 'idle' | 'loading' | 'success' | 'error';
  loadingLabel?: string;
  successLabel?: string;
  errorLabel?: string;
}) {
  if (phase === 'idle') return null;
  const loading = phase === 'loading';
  return (
    <div role="status" aria-live="polite"
      className="fixed top-20 right-6 z-50 min-w-[280px] rounded-lg border border-green-300 bg-white p-4 shadow-lg transform transition-all duration-500 ease-out translate-x-0 opacity-100">
      <div className="flex items-center gap-3">
        {loading ? <div className="h-5 w-5 animate-spin rounded-full border-2 border-[#0a61d7] border-t-transparent" />
          : phase === 'error' ? <XCircle className="h-6 w-6 text-red-500" />
          : <span className="flex h-6 w-6 items-center justify-center rounded-full bg-green-500"><Check className="h-4 w-4 text-white" /></span>}
        <div>
          <p className="text-sm font-medium text-gray-900">{loading ? loadingLabel : phase === 'error' ? errorLabel : successLabel}</p>
          <p className="text-xs text-gray-500">{loading ? 'Please wait' : phase === 'error' ? 'Please try again' : 'Up to date'}</p>
        </div>
      </div>
    </div>
  );
}
