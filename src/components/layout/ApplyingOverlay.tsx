'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';

const ApplyingLabelContext = createContext<string | null>(null);
const SetApplyingLabelContext = createContext<(label: string | null) => void>(() => {});

export function ApplyingOverlayProvider({ children }: { children: React.ReactNode }) {
  const [label, setLabel] = useState<string | null>(null);
  return (
    <SetApplyingLabelContext.Provider value={setLabel}>
      <ApplyingLabelContext.Provider value={label}>{children}</ApplyingLabelContext.Provider>
    </SetApplyingLabelContext.Provider>
  );
}

/** Shows the layout-level Updating overlay while `active` is true. */
export function useShowApplyingOverlay(active: boolean, label: string) {
  const setLabel = useContext(SetApplyingLabelContext);
  useEffect(() => {
    if (!active) return;
    setLabel(label);
    return () => setLabel(null);
  }, [active, label, setLabel]);
}

/** Covers the dashboard layout, so the label stays centered while the page scrolls. */
export function ApplyingOverlayLayer() {
  const label = useContext(ApplyingLabelContext);
  if (!label) return null;
  return (
    <div
      className="absolute inset-0 z-[80] flex items-center justify-center bg-white/50"
      role="status"
      aria-live="polite"
    >
      <div className="flex items-center gap-2 rounded-lg border border-[#e6e6e6] bg-white px-4 py-3 shadow-sm">
        <Loader2 className="h-4 w-4 animate-spin text-[#0a61d7]" />
        <span className="text-sm font-medium text-black">{label}</span>
      </div>
    </div>
  );
}
