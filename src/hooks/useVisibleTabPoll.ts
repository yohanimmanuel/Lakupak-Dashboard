'use client';

import { useEffect, useRef } from 'react';
import { isTabHidden } from '@/lib/tabVisibility';

export { isTabHidden };

/**
 * Poll on an interval only while the tab is visible. When the tab is shown
 * again, run once immediately so badges and lists catch up.
 */
export function useVisibleTabPoll(
  enabled: boolean,
  tick: () => void,
  intervalMs: number,
): void {
  const tickRef = useRef(tick);
  tickRef.current = tick;

  useEffect(() => {
    if (!enabled) return;

    const runIfVisible = () => {
      if (isTabHidden()) return;
      tickRef.current();
    };

    const interval = window.setInterval(runIfVisible, intervalMs);
    const onVisibility = () => {
      if (!isTabHidden()) tickRef.current();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [enabled, intervalMs]);
}
