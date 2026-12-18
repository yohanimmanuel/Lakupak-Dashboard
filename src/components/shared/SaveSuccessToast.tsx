'use client';

import { CheckCircle2 } from 'lucide-react';

type SaveSuccessToastProps = {
  title: string;
  description?: string;
};

/** Shared non-blocking save confirmation, positioned with DashboardRefresh. */
export default function SaveSuccessToast({ title, description }: SaveSuccessToastProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed right-6 top-20 z-[100] w-[min(360px,calc(100vw-3rem))] animate-in slide-in-from-right-4 fade-in duration-300"
    >
      <div className="flex items-start gap-2.5 rounded-lg border border-green-500 bg-green-600 px-3 py-3 text-white shadow-lg">
        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
        <div className="min-w-0">
          <p className="text-sm font-medium leading-5">{title}</p>
          {description ? <p className="mt-0.5 text-xs leading-4 text-white/90">{description}</p> : null}
        </div>
      </div>
    </div>
  );
}
