/** Client-safe manual order fill helpers. */

export type OrderFormFill = {
  existingOrderId: string | null;
  buyerStoreName: string;
  buyerOwner: string;
  buyerId: string;
  productNames: string[];
  notes: string;
};

const ORDERS_MARK = '<!--laku-orders:';
const ORDERS_STRIP = /\n*<!--laku-orders:[\s\S]*?-->\s*/g;

function clip(value: unknown, max: number): string {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => clip(item, 120)).filter(Boolean).slice(0, 20);
}

export function sanitizeOrderFill(value: Partial<OrderFormFill> | null | undefined): OrderFormFill | null {
  if (!value) return null;
  const buyerStoreName = clip(value.buyerStoreName, 160);
  const buyerOwner = clip(value.buyerOwner, 160);
  const productNames = stringList(value.productNames);
  const notes = clip(value.notes, 500);
  if (!buyerStoreName && !buyerOwner && !productNames.length && !notes) return null;
  return {
    existingOrderId: clip(value.existingOrderId, 64) || null,
    buyerStoreName,
    buyerOwner,
    buyerId: clip(value.buyerId, 64),
    productNames,
    notes,
  };
}

export function embedOrderFillsInReply(text: string, fills: OrderFormFill[]): string {
  const visible = text.replace(ORDERS_STRIP, '').trim();
  const clean = fills.map((row) => sanitizeOrderFill(row)).filter((row): row is OrderFormFill => Boolean(row)).slice(0, 4);
  if (!clean.length) return visible;
  return `${visible}\n\n${ORDERS_MARK}${JSON.stringify(clean)}-->`;
}

export function extractOrderFillsFromReply(text: string): {
  text: string;
  orderFills: OrderFormFill[];
} {
  const match = text.match(/<!--laku-orders:([\s\S]*?)-->/);
  const visible = text.replace(ORDERS_STRIP, '').trim();
  if (!match) return { text: visible, orderFills: [] };
  try {
    const parsed = JSON.parse(match[1]) as unknown;
    if (!Array.isArray(parsed)) return { text: visible, orderFills: [] };
    const orderFills = parsed
      .map((row) => sanitizeOrderFill(row as Partial<OrderFormFill>))
      .filter((row): row is OrderFormFill => Boolean(row))
      .slice(0, 4);
    return { text: visible, orderFills };
  } catch {
    return { text: visible, orderFills: [] };
  }
}
