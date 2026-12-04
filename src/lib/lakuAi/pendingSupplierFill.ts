import type { Supplier } from '@/types/client';
import { sanitizeSupplierFill, type SupplierFormFill } from '@/lib/lakuAi/supplierFormFill';

const STORAGE_KEY = 'laku-ai-supplier-fill';
export const PENDING_SUPPLIER_FILL_EVENT = 'laku-ai-supplier-fill';

export function writePendingSupplierFill(fill: SupplierFormFill): void {
  if (typeof window === 'undefined') return;
  const clean = sanitizeSupplierFill(fill);
  if (!clean) return;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // Navigation still opens the form.
  }
  window.dispatchEvent(new Event(PENDING_SUPPLIER_FILL_EVENT));
}

export function readPendingSupplierFill(): SupplierFormFill | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return sanitizeSupplierFill(JSON.parse(raw) as Partial<SupplierFormFill>);
  } catch {
    return null;
  }
}

export function takePendingSupplierFill(): SupplierFormFill | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    window.sessionStorage.removeItem(STORAGE_KEY);
    if (!raw) return null;
    return sanitizeSupplierFill(JSON.parse(raw) as Partial<SupplierFormFill>);
  } catch {
    return null;
  }
}

export function mapSupplierFillToSupplier(fill: SupplierFormFill): Supplier {
  return {
    supplierId: fill.supplierId || '',
    name: fill.name,
    contact: fill.contact || fill.name,
    email: fill.email,
    phone: fill.phone,
    businessType: fill.businessType || '',
    address: fill.address,
    status: fill.status || 'Active',
    logistics: fill.logistics || '',
    notes: fill.notes || '',
  };
}
