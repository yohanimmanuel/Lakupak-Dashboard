/** Client-safe supplier fill helpers. */

export type SupplierFormFill = {
  supplierId: string | null;
  name: string;
  contact: string;
  email: string;
  phone: string;
  businessType: string;
  address: string;
  status: 'Active' | 'Inactive' | '';
  logistics: string;
  notes: string;
};

const SUPPLIERS_MARK = '<!--laku-suppliers:';
const SUPPLIERS_STRIP = /\n*<!--laku-suppliers:[\s\S]*?-->\s*/g;

function clip(value: unknown, max: number): string {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

export function sanitizeSupplierFill(value: Partial<SupplierFormFill> | null | undefined): SupplierFormFill | null {
  if (!value) return null;
  const name = clip(value.name, 120);
  if (!name) return null;
  const statusRaw = clip(value.status, 20).toLowerCase();
  const status: SupplierFormFill['status'] =
    statusRaw === 'inactive' || statusRaw === 'nonaktif' ? 'Inactive' : statusRaw === 'active' || statusRaw === 'aktif' ? 'Active' : '';
  return {
    supplierId: clip(value.supplierId, 64) || null,
    name,
    contact: clip(value.contact, 120),
    email: clip(value.email, 120),
    phone: clip(value.phone, 32),
    businessType: clip(value.businessType, 80),
    address: clip(value.address, 500),
    status,
    logistics: clip(value.logistics, 120),
    notes: clip(value.notes, 500),
  };
}

export function embedSupplierFillsInReply(text: string, fills: SupplierFormFill[]): string {
  const visible = text.replace(SUPPLIERS_STRIP, '').trim();
  const clean = fills.map((row) => sanitizeSupplierFill(row)).filter((row): row is SupplierFormFill => Boolean(row)).slice(0, 6);
  if (!clean.length) return visible;
  return `${visible}\n\n${SUPPLIERS_MARK}${JSON.stringify(clean)}-->`;
}

export function extractSupplierFillsFromReply(text: string): {
  text: string;
  supplierFills: SupplierFormFill[];
} {
  const match = text.match(/<!--laku-suppliers:([\s\S]*?)-->/);
  const visible = text.replace(SUPPLIERS_STRIP, '').trim();
  if (!match) return { text: visible, supplierFills: [] };
  try {
    const parsed = JSON.parse(match[1]) as unknown;
    if (!Array.isArray(parsed)) return { text: visible, supplierFills: [] };
    const supplierFills = parsed
      .map((row) => sanitizeSupplierFill(row as Partial<SupplierFormFill>))
      .filter((row): row is SupplierFormFill => Boolean(row))
      .slice(0, 6);
    return { text: visible, supplierFills };
  } catch {
    return { text: visible, supplierFills: [] };
  }
}
