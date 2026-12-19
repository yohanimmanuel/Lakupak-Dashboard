export function isTabHidden(visibilityState?: string): boolean {
  const state =
    visibilityState ??
    (typeof document !== 'undefined' ? document.visibilityState : 'visible');
  return state === 'hidden';
}
