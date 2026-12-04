import { sanitizeOrderFill, type OrderFormFill } from '@/lib/lakuAi/orderFormFill';

const STORAGE_KEY = 'laku-ai-order-fill';
export const PENDING_ORDER_FILL_EVENT = 'laku-ai-order-fill';

export function writePendingOrderFill(fill: OrderFormFill): void {
  if (typeof window === 'undefined') return;
  const clean = sanitizeOrderFill(fill);
  if (!clean) return;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // Navigation still opens the form.
  }
  window.dispatchEvent(new Event(PENDING_ORDER_FILL_EVENT));
}

export function readPendingOrderFill(): OrderFormFill | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return sanitizeOrderFill(JSON.parse(raw) as Partial<OrderFormFill>);
  } catch {
    return null;
  }
}

export function takePendingOrderFill(): OrderFormFill | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    window.sessionStorage.removeItem(STORAGE_KEY);
    if (!raw) return null;
    return sanitizeOrderFill(JSON.parse(raw) as Partial<OrderFormFill>);
  } catch {
    return null;
  }
}
