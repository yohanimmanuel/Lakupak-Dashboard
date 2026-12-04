import { prisma } from '@/lib/db';
import { LAKU_AI_UPDATE_ENABLED } from '@/lib/lakuAi/analysisOnly';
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
  const existingOrderId =
    grab(text, /(?:order\s*(?:id|#|number)|nomor\s*pesanan|pesanan)\s*[:=#]?\s*([A-Za-z0-9_-]{4,64})/i, 64) ||
    '';
  return {
    existingOrderId: existingOrderId || null,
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

type OrderHit = {
  orderId: string;
  storeName: string;
  contactPerson: string;
  buyerId: string | null;
  productNames: string[];
};

async function locateOrders(
  distributorId: number,
  draft: Partial<OrderFormFill>,
): Promise<{ hit: OrderHit | null; choices: string[] }> {
  const byId = (draft.existingOrderId || '').trim();
  if (byId) {
    const row = await prisma.order.findFirst({
      where: { userId: distributorId, orderId: { equals: byId, mode: 'insensitive' }, isDeleted: false },
      select: {
        orderId: true,
        storeName: true,
        contactPerson: true,
        buyerId: true,
        orderItemsRel: { select: { productNameSnapshot: true }, take: 20 },
      },
    });
    if (!row) return { hit: null, choices: [] };
    return {
      hit: {
        orderId: row.orderId,
        storeName: row.storeName,
        contactPerson: row.contactPerson,
        buyerId: row.buyerId,
        productNames: row.orderItemsRel
          .map((item) => item.productNameSnapshot || '')
          .filter(Boolean),
      },
      choices: [],
    };
  }

  const needle = (draft.buyerStoreName || '').trim().toLowerCase();
  if (!needle) return { hit: null, choices: [] };

  const rows = await prisma.order.findMany({
    where: {
      userId: distributorId,
      isDeleted: false,
      OR: [
        { storeName: { contains: needle, mode: 'insensitive' } },
        { contactPerson: { contains: needle, mode: 'insensitive' } },
      ],
    },
    select: {
      orderId: true,
      storeName: true,
      contactPerson: true,
      buyerId: true,
      orderItemsRel: { select: { productNameSnapshot: true }, take: 20 },
    },
    take: 20,
    orderBy: { updatedAt: 'desc' },
  });
  if (rows.length === 1) {
    const row = rows[0];
    return {
      hit: {
        orderId: row.orderId,
        storeName: row.storeName,
        contactPerson: row.contactPerson,
        buyerId: row.buyerId,
        productNames: row.orderItemsRel
          .map((item) => item.productNameSnapshot || '')
          .filter(Boolean),
      },
      choices: [],
    };
  }
  if (rows.length > 1) {
    return {
      hit: null,
      choices: rows.slice(0, 5).map((row) => `${row.orderId} · ${row.storeName}`),
    };
  }
  return { hit: null, choices: [] };
}

export async function runCreateOrderFromAssistant(
  distributorId: number,
  locale: 'en' | 'id',
  message: string,
  history: Array<{ role: string; content: string }>,
): Promise<{ reply: string; orderFill: OrderFormFill | null; orderFills: OrderFormFill[] }> {
  const editing = messageEditsOrder(message) && !messageCreatesOrder(message);
  if (editing && !LAKU_AI_UPDATE_ENABLED) {
    const reply =
      locale === 'id'
        ? 'Saya tidak mengubah status atau isi pesanan lewat chat. Buka Pesanan di dasbor untuk mengedit, atau tanyakan analisis pesanan.'
        : 'I do not change order contents or status from chat. Open Orders in the dashboard to edit, or ask me to analyze orders.';
    return { reply, orderFill: null, orderFills: [] };
  }

  const transcript = [...history.map((row) => row.content), message].join('\n');
  const draft = orderFromText(transcript);

  if (editing) {
    const located = await locateOrders(distributorId, draft);
    if (!located.hit) {
      const reply =
        locale === 'id'
          ? located.choices.length
            ? `Ada lebih dari satu pesanan yang cocok: ${located.choices.join('; ')}. Sebutkan nomor pesanan atau toko yang tepat.`
            : 'Saya tidak menemukan pesanan itu. Sebutkan nomor pesanan atau nama toko pembelinya.'
          : located.choices.length
            ? `More than one order matches: ${located.choices.join('; ')}. Name the exact order id or store.`
            : 'I could not find that order. Name the order id or buyer store.';
      return { reply, orderFill: null, orderFills: [] };
    }
    const fill = sanitizeOrderFill({
      existingOrderId: located.hit.orderId,
      buyerStoreName: draft.buyerStoreName || located.hit.storeName,
      buyerOwner: located.hit.contactPerson,
      buyerId: located.hit.buyerId || '',
      productNames: draft.productNames?.length ? draft.productNames : located.hit.productNames,
      notes: draft.notes || '',
    });
    if (!fill) {
      return {
        reply: locale === 'id' ? 'Sebutkan perubahan untuk pesanan ini.' : 'Name the changes for this order.',
        orderFill: null,
        orderFills: [],
      };
    }
    const lines =
      locale === 'id'
        ? [
            `Pesanan ${fill.existingOrderId} siap diisi ke formulir.`,
            fill.buyerStoreName ? `Pembeli: ${fill.buyerStoreName}` : null,
            fill.productNames.length ? `Produk: ${fill.productNames.join(', ')}` : null,
            'Pilih Isi kolom formulir, lalu Simpan. Belum ada yang disimpan.',
          ]
        : [
            `Order ${fill.existingOrderId} is ready for the form.`,
            fill.buyerStoreName ? `Buyer: ${fill.buyerStoreName}` : null,
            fill.productNames.length ? `Products: ${fill.productNames.join(', ')}` : null,
            'Use Fill form fields, then Save. Nothing has been saved.',
          ];
    return {
      reply: embedOrderFillsInReply(lines.filter(Boolean).join('\n'), [fill]),
      orderFill: fill,
      orderFills: [fill],
    };
  }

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
