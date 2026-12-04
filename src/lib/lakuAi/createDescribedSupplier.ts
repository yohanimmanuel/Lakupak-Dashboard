import { prisma } from '@/lib/db';
import {
  embedSupplierFillsInReply,
  sanitizeSupplierFill,
  type SupplierFormFill,
} from '@/lib/lakuAi/supplierFormFill';

function clip(value: unknown, max: number): string {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function grab(text: string, pattern: RegExp, max = 120): string {
  const match = text.match(pattern);
  return clip(match?.[1] ?? '', max);
}

function supplierFromText(text: string): Partial<SupplierFormFill> {
  const emails = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) ?? [];
  const phones = text.match(/(?:\+\d{1,3}[\s-]?)?(?:\d[\s-]?){8,14}\d/g) ?? [];
  const name =
    grab(text, /(?:bernama|dengan nama|named|called)\s+([^,\n.]{2,80})/i) ||
    grab(text, /(?:supplier|pemasok|vendor)\s+([^,\n.]{2,80})/i) ||
    grab(text, /(?:nama)\s*[:=]\s*([^,\n.]{2,80})/i);
  return {
    name,
    contact: grab(text, /(?:contact|kontak|pic|owner|pemilik)\s*[:=]?\s*([^,\n.]+)/i) || name,
    email: emails[0] ?? '',
    phone: phones[0] ?? '',
    businessType: grab(text, /(?:business type|tipe bisnis|jenis)\s*[:=]?\s*([^,\n.]+)/i),
    address: grab(text, /(?:address|alamat)\s*[:=]?\s*([^.\n]+)/i, 500),
    status: /\binactive|nonaktif\b/i.test(text) ? 'Inactive' : /\bactive|aktif\b/i.test(text) ? 'Active' : '',
    logistics: grab(text, /(?:logistics|logistik)\s*[:=]?\s*([^,\n.]+)/i),
    notes: grab(text, /(?:notes|catatan)\s*[:=]?\s*([^.\n]+)/i, 500),
  };
}

export function messageCreatesSupplier(text: string): boolean {
  return /\b(buat(?:kan)?|bikin|tambah(?:kan)?|create|add|new)\b/i.test(text) && /\b(supplier|pemasok|vendor)\b/i.test(text);
}

export function messageEditsSupplier(
  message: string,
  history: Array<{ role: string; content: string }> = [],
): boolean {
  if (/\b(edit|ubah|update|perbarui|change|ganti)\b/i.test(message) && /\b(supplier|pemasok|vendor)\b/i.test(message)) {
    return true;
  }
  return history.some(
    (row) =>
      row.role === 'assistant' &&
      /supplier form|formulir pemasok|existing supplier|pemasok yang sudah ada/i.test(row.content),
  ) && /\b(phone|telepon|email|address|alamat|status|name|nama)\b/i.test(message);
}

export function resolveSupplierFillFromConversation(
  message: string,
  history: Array<{ role: string; content: string }>,
): SupplierFormFill | null {
  const transcript = [...history.map((row) => row.content), message].join('\n');
  return sanitizeSupplierFill(supplierFromText(transcript));
}

export async function runCreateOrEditSupplierFromAssistant(
  distributorId: number,
  locale: 'en' | 'id',
  message: string,
  history: Array<{ role: string; content: string }>,
): Promise<{ reply: string; supplierFill: SupplierFormFill | null; supplierFills: SupplierFormFill[] }> {
  const draft = resolveSupplierFillFromConversation(message, history);
  if (!draft?.name) {
    const reply =
      locale === 'id'
        ? 'Siapa nama pemasoknya? Tambahkan kontak, telepon, email, atau alamat kalau sudah ada.'
        : 'What is the supplier name? Add a contact, phone, email, or address if you have them.';
    return { reply, supplierFill: null, supplierFills: [] };
  }

  const editing = messageEditsSupplier(message, history) && !messageCreatesSupplier(message);
  let existingId: string | null = null;
  if (editing || !messageCreatesSupplier(message)) {
    const suppliers = await prisma.supplier.findMany({
      where: { userId: distributorId },
      select: { supplierId: true, name: true, contact: true, phone: true, email: true, address: true, businessType: true, status: true, logistics: true, notes: true },
      take: 300,
      orderBy: { updatedAt: 'desc' },
    });
    const needle = draft.name.toLowerCase();
    const hits = suppliers.filter((row) => row.name.toLowerCase().includes(needle) || needle.includes(row.name.toLowerCase()));
    if (hits.length === 1) {
      const hit = hits[0];
      existingId = hit.supplierId;
      draft.supplierId = hit.supplierId;
      draft.contact = draft.contact || hit.contact || '';
      draft.phone = draft.phone || hit.phone || '';
      draft.email = draft.email || hit.email || '';
      draft.address = draft.address || hit.address || '';
      draft.businessType = draft.businessType || hit.businessType || '';
      draft.logistics = draft.logistics || hit.logistics || '';
      draft.notes = draft.notes || hit.notes || '';
      if (!draft.status) draft.status = hit.status === 'Inactive' ? 'Inactive' : hit.status === 'Active' ? 'Active' : '';
    } else if (editing && hits.length !== 1) {
      const choices = hits.slice(0, 5).map((row) => row.name).join('; ');
      const reply =
        locale === 'id'
          ? choices
            ? `Ada lebih dari satu pemasok yang cocok: ${choices}. Sebutkan nama lengkapnya.`
            : 'Saya tidak menemukan pemasok itu. Sebutkan nama lengkapnya.'
          : choices
            ? `More than one supplier matches: ${choices}. Use the full name.`
            : 'I could not find that supplier. Use the full name.';
      return { reply, supplierFill: null, supplierFills: [] };
    }
  }

  const fill = sanitizeSupplierFill({ ...draft, supplierId: existingId || draft.supplierId });
  if (!fill) {
    const reply =
      locale === 'id'
        ? 'Siapa nama pemasoknya?'
        : 'What is the supplier name?';
    return { reply, supplierFill: null, supplierFills: [] };
  }

  const lines =
    locale === 'id'
      ? [
          existingId
            ? `${fill.name} sudah ada. Perubahan siap diisi ke formulir.`
            : `Formulir pemasok untuk ${fill.name} sudah siap.`,
          fill.phone ? `Telepon: ${fill.phone}` : null,
          fill.email ? `Email: ${fill.email}` : null,
          fill.address ? `Alamat: ${fill.address}` : null,
          'Pilih Isi kolom formulir, lalu Simpan. Belum ada yang disimpan.',
        ]
      : [
          existingId
            ? `${fill.name} already exists. The changes are ready for the form.`
            : `The supplier form for ${fill.name} is ready.`,
          fill.phone ? `Phone: ${fill.phone}` : null,
          fill.email ? `Email: ${fill.email}` : null,
          fill.address ? `Address: ${fill.address}` : null,
          'Use Fill form fields, then Save. Nothing has been saved.',
        ];
  return {
    reply: embedSupplierFillsInReply(lines.filter(Boolean).join('\n'), [fill]),
    supplierFill: fill,
    supplierFills: [fill],
  };
}
