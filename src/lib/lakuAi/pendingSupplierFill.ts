/** Client-only draft transport. Never saves supplier data. */
export type SupplierAiFill = {
  supplierName: string;
  contact?: string;
  phone?: string;
  email?: string;
  businessType?: string;
  address?: string;
  notes?: string;
};
const KEY = 'laku-ai-supplier-fill';
export function writePendingSupplierFill(fill: SupplierAiFill): void {
  if (typeof window === 'undefined') return;
  window.sessionStorage.setItem(KEY, JSON.stringify(fill));
}
export function takePendingSupplierFill(): SupplierAiFill | null {
  if (typeof window === 'undefined') return null;
  const raw = window.sessionStorage.getItem(KEY);
  window.sessionStorage.removeItem(KEY);
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const row = value as Record<string, unknown>;
    if (typeof row.supplierName !== 'string' || !row.supplierName.trim()) return null;
    const fill: SupplierAiFill = { supplierName: row.supplierName.slice(0, 120) };
    for (const key of ['contact', 'phone', 'email', 'businessType', 'address', 'notes'] as const) {
      if (typeof row[key] === 'string') fill[key] = row[key].slice(0, 500);
    }
    return fill;
  } catch {
    return null;
  }
}
