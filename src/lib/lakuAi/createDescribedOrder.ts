import { prisma } from '@/lib/db';
import {
  embedOrderFillsInReply,
  sanitizeOrderFill,
  type OrderFormFill,
} from '@/lib/lakuAi/orderFormFill';

function clip(value: unknown, max: number): string {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function grab(text: string, pattern: RegExp, max = 160): string {
  const match = text.match(pattern);
  return clip(match?.[1] ?? '', max);
}

function productNamesFromText(text: string): string[] {
  const blob =
    grab(text, /(?:products?|produk)\s*[:=]?\s*([^.\n]+)/i, 400) ||
    grab(text, /(?:order|pesanan)\s+(?:for|untuk)\s+.+?\s+(?:with|dengan)\s+([^.\n]+)/i, 400);
  if (!blob) return [];
  return blob
    .split(/[,;/]|\band\b|\bdan\b/i)
    .map((part) => clip(part, 120))
    .filter((part) => part.length > 1)
    .slice(0, 12);
}

function orderFromText(text: string): Partial<OrderFormFill> {
  const buyerStoreName =
    grab(text, /(?:buyer|pembeli|client|klien|toko|store)\s+[“"']?([^“"'\n,]{2,80})/i) ||
    grab(text, /(?:for|untuk)\s+[“"']?([^“"'\n,]{2,80})/i);
  return {
    buyerStoreName,
    buyerOwner: '',
    productNames: productNamesFromText(text),
    notes: grab(text, /(?:notes|catatan)\s*[:=]?\s*([^.\n]+)/i, 500),
  };
}

export function messageCreatesOrder(text: string): boolean {
  return (
    /\b(buat(?:kan)?|bikin|tambah(?:kan)?|create|add|new)\b/i.test(text) &&
    /\b(order|pesanan|sales\s+order)\b/i.test(text) &&
    !/\b(sales\s*agent|agen\s+penjualan|sales\s*team)\b/i.test(text)
  );
}

export function messageEditsOrder(text: string): boolean {
  return (
    /\b(edit|ubah|update|perbarui|change|ganti)\b/i.test(text) &&
    /\b(order|pesanan)\b/i.test(text)
  );
}

export async function runCreateOrderFromAssistant(
  distributorId: number,
  locale: 'en' | 'id',
  message: string,
  history: Array<{ role: string; content: string }>,
): Promise<{ reply: string; orderFill: OrderFormFill | null; orderFills: OrderFormFill[] }> {
  if (messageEditsOrder(message) && !messageCreatesOrder(message)) {
    const reply =
      locale === 'id'
        ? 'Saya tidak mengubah status atau isi pesanan lewat chat. Buka Pesanan di dasbor untuk mengedit, atau tanyakan analisis pesanan.'
        : 'I do not change order contents or status from chat. Open Orders in the dashboard to edit, or ask me to analyze orders.';
    return { reply, orderFill: null, orderFills: [] };
  }

  const transcript = [...history.map((row) => row.content), message].join('\n');
  const draft = orderFromText(transcript);
  if (!draft.buyerStoreName && !(draft.productNames?.length)) {
    const reply =
      locale === 'id'
        ? 'Untuk membuat pesanan, sebutkan pembeli (nama toko) dan produknya. Saya akan siapkan formulir, lalu Anda simpan di Pesanan.'
        : 'To create an order, name the buyer (store) and the products. I will prepare the form, then you save it in Orders.';
    return { reply, orderFill: null, orderFills: [] };
  }

  let buyerId = '';
  let buyerOwner = '';
  let buyerStoreName = draft.buyerStoreName || '';
  if (buyerStoreName) {
    const buyers = await prisma.buyer.findMany({
      where: { userId: distributorId },
      select: { buyerId: true, storeName: true, owner: true },
      take: 300,
      orderBy: { updatedAt: 'desc' },
    });
    const needle = buyerStoreName.toLowerCase();
    const hits = buyers.filter(
      (row) =>
        row.storeName.toLowerCase().includes(needle) ||
        row.owner.toLowerCase().includes(needle) ||
        needle.includes(row.storeName.toLowerCase()),
    );
    if (hits.length === 1) {
      buyerId = hits[0].buyerId;
      buyerOwner = hits[0].owner;
      buyerStoreName = hits[0].storeName;
    } else if (hits.length > 1) {
      const choices = hits.slice(0, 5).map((row) => `${row.storeName} · ${row.owner}`).join('; ');
      const reply =
        locale === 'id'
          ? `Ada lebih dari satu pembeli yang cocok: ${choices}. Sebutkan nama toko yang tepat.`
          : `More than one buyer matches: ${choices}. Name the exact store.`;
      return { reply, orderFill: null, orderFills: [] };
    }
  }

  const fill = sanitizeOrderFill({
    existingOrderId: null,
    buyerStoreName,
    buyerOwner,
    buyerId,
    productNames: draft.productNames || [],
    notes: draft.notes || '',
  });
  if (!fill) {
    const reply =
      locale === 'id'
        ? 'Sebutkan pembeli dan produk untuk pesanan ini.'
        : 'Name the buyer and products for this order.';
    return { reply, orderFill: null, orderFills: [] };
  }

  const lines =
    locale === 'id'
      ? [
          'Formulir pesanan sudah siap.',
          fill.buyerStoreName ? `Pembeli: ${fill.buyerStoreName}${fill.buyerOwner ? ` (${fill.buyerOwner})` : ''}` : null,
          fill.productNames.length ? `Produk: ${fill.productNames.join(', ')}` : null,
          'Pilih Isi kolom formulir, lengkapi qty/harga jika perlu, lalu Simpan. Belum ada yang disimpan.',
        ]
      : [
          'The order form is ready.',
          fill.buyerStoreName ? `Buyer: ${fill.buyerStoreName}${fill.buyerOwner ? ` (${fill.buyerOwner})` : ''}` : null,
          fill.productNames.length ? `Products: ${fill.productNames.join(', ')}` : null,
          'Use Fill form fields, complete qty/price if needed, then Save. Nothing has been saved.',
        ];
  return {
    reply: embedOrderFillsInReply(lines.filter(Boolean).join('\n'), [fill]),
    orderFill: fill,
    orderFills: [fill],
  };
}
