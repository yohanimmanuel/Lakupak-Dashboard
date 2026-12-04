/** AI order drafts never carry payment or price mutations. */
export type OrderAiFill = {
  buyerStoreName: string;
  deliveryAddress?: string;
  deliveryNote?: string;
  paymentTerms?: string;
};
const KEY = 'laku-ai-order-fill';
export function writePendingOrderFill(fill: OrderAiFill): void {
  if (typeof window === 'undefined') return;
  window.sessionStorage.setItem(KEY, JSON.stringify(fill));
}
export function takePendingOrderFill(): OrderAiFill | null {
  if (typeof window === 'undefined') return null;
  const raw = window.sessionStorage.getItem(KEY);
  window.sessionStorage.removeItem(KEY);
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const row = value as Record<string, unknown>;
    if (typeof row.buyerStoreName !== 'string' || !row.buyerStoreName.trim()) return null;
    const fill: OrderAiFill = { buyerStoreName: row.buyerStoreName.slice(0, 160) };
    for (const key of ['deliveryAddress', 'deliveryNote', 'paymentTerms'] as const) {
      if (typeof row[key] === 'string') fill[key] = row[key].slice(0, 500);
    }
    return fill;
  } catch { return null; }
}
