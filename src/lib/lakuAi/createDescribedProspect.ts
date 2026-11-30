import { prisma } from '@/lib/db';
import type { DescribedProspectInput } from '@/lib/salesJobs/prospects';
import {
  embedProspectFillsInReply,
  type ProspectFormFill,
} from '@/lib/salesJobs/prospectFormFill';
import { segmentPriceKey } from '@/utils/priceAnchorUtils';

function jsonObjectEnd(text: string, start: number): number {
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escape) {
        escape = false;
        continue;
      }
      if (ch === '\\') {
        escape = true;
        continue;
      }
      if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

function clip(value: unknown, max: number): string {
  return String(value ?? '')
    .trim()
    .slice(0, max);
}

function fromJson(value: unknown): DescribedProspectInput | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const name = clip(row.name ?? row.owner, 100);
  const phone = clip(row.phone, 20);
  const address = clip(row.address, 500);
  if (!name || !phone || !address) return null;
  return {
    name,
    storeName: clip(row.storeName, 100) || name,
    phone,
    address,
    businessType: clip(row.businessType ?? row.buyerType, 100) || 'Retailer',
    email: clip(row.email, 254) || null,
    region: clip(row.region, 80) || null,
    notes: clip(row.notes, 500) || null,
    customerNumber: clip(row.customerNumber, 50) || null,
  };
}

/** Read createProspect from the model JSON blob (same pattern as placesSearch). */
export function parseCreateProspectFromAssistant(raw: string): DescribedProspectInput | null {
  const text = raw.replace(/\u2014|\u2013/g, '-');
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] !== '{') continue;
    const end = jsonObjectEnd(text, index);
    if (end < 0) continue;
    const slice = text.slice(index, end);
    if (!/"createProspect"/.test(slice)) continue;
    try {
      const parsed = JSON.parse(slice) as { createProspect?: unknown };
      const input = fromJson(parsed.createProspect);
      if (input) return input;
    } catch {
      // keep scanning
    }
    index = end - 1;
  }
  return null;
}

export function stripCreateProspectJson(reply: string) {
  let text = reply;
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] !== '{') continue;
    const end = jsonObjectEnd(text, index);
    if (end < 0) continue;
    const slice = text.slice(index, end);
    if (!/"createProspect"/.test(slice)) continue;
    text = `${text.slice(0, index)}${text.slice(end)}`;
    index -= 1;
  }
  return text.replace(/\n{3,}/g, '\n\n').trim();
}

/** Same Fill-form payload as Places preview — never assigns a buyerId until the user saves. */
function fillFromInput(input: DescribedProspectInput): ProspectFormFill {
  return {
    buyerId: null,
    customerNumber: input.customerNumber || '',
    name: input.name,
    storeName: input.storeName || input.name,
    phone: input.phone,
    address: input.address,
    region: input.region || '',
    buyerType: input.businessType || '',
    notes: input.notes || '',
  };
}

/**
 * Propose a prospect for the Clients → Buyers form.
 * Does not write to the database; the user must Fill form fields then Save.
 */
export async function runCreateProspectFromAssistant(
  _distributorId: number,
  locale: 'en' | 'id',
  input: DescribedProspectInput,
): Promise<{ reply: string; prospectFill: ProspectFormFill; prospectFills: ProspectFormFill[] }> {
  const fill = fillFromInput(input);
  const lines =
    locale === 'id'
      ? [
          `${fill.name} sudah saya susun sebagai prospek.`,
          `Nama: ${fill.name}`,
          `Toko: ${fill.storeName}`,
          `Telepon: ${fill.phone}`,
          `Alamat: ${fill.address}`,
          `Tipe bisnis: ${fill.buyerType || '—'}`,
          `Status: Prospect`,
          'Pilih Isi kolom formulir, lalu Simpan di Klien → Pembeli jika ingin menyimpan.',
        ]
      : [
          `${fill.name} is ready as a prospect.`,
          `Name: ${fill.name}`,
          `Store: ${fill.storeName}`,
          `Phone: ${fill.phone}`,
          `Address: ${fill.address}`,
          `Business type: ${fill.buyerType || '—'}`,
          `Status: Prospect`,
          'Use Fill form fields, then Save in Clients → Buyers (status Prospect) if you want to keep them.',
        ];
  return {
    reply: embedProspectFillsInReply(lines.join('\n'), [fill]),
    prospectFill: fill,
    prospectFills: [fill],
  };
}

const BUYER_EDIT_STOP = new Set([
  'change', 'edit', 'ubah', 'update', 'ganti', 'set', 'the', 'a', 'an', 'to', 'please', 'pls',
  'buyer', 'buyers', 'pembeli', 'client', 'klien', 'segment', 'market', 'type', 'tipe', 'jadi',
  'menjadi', 'into', 'ya', 'dong',
]);

export function messageEditsBuyer(
  message: string,
  history: Array<{ role: string; content: string }> = [],
): boolean {
  const verb = /\b(edit|ubah|update|perbarui|change|ganti|set)\b/i;
  const noun = /\b(buyer|buyers|pembeli|client|klien)\b/i;
  if (verb.test(message) && noun.test(message)) return true;
  const prior = history.some(
    (row) => row.role === 'assistant' && /could not find that buyer|tidak menemukan pembeli|which buyer|pembeli yang mana/i.test(row.content),
  );
  return prior && (noun.test(message) || /\b(retail|segment|gt|mt)\b/i.test(message));
}

function requestedSegmentLabel(message: string): string {
  const match = message.match(/\b(?:to|jadi|menjadi|into|ke)\s+(.+?)(?:\s+(?:please|pls)\b|[\s.,!?]*$)/i);
  if (!match) return '';
  return match[1]
    .replace(/\b(buyer|pembeli|client|klien|segment|market|please|pls)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

function buyerNameTokens(message: string): string[] {
  const withoutTarget = message.replace(/\b(?:to|jadi|menjadi|into|ke)\s+.+$/i, ' ');
  return withoutTarget
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 3 && !BUYER_EDIT_STOP.has(token));
}

function matchChannel(query: string, channels: string[]): string | null {
  const q = segmentPriceKey(query);
  if (!q) return null;
  const exact = channels.filter((name) => segmentPriceKey(name) === q);
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) return null;
  const partial = channels.filter((name) => {
    const label = segmentPriceKey(name);
    return label.endsWith(` ${q}`) || q.endsWith(` ${label}`);
  });
  return partial.length === 1 ? partial[0] : null;
}

export async function runEditBuyerFromAssistant(
  distributorId: number,
  locale: 'en' | 'id',
  message: string,
): Promise<{ reply: string; prospectFill: ProspectFormFill | null; prospectFills: ProspectFormFill[] }> {
  const tokens = buyerNameTokens(message);
  const buyers = await prisma.buyer.findMany({
    where: { userId: distributorId },
    select: {
      buyerId: true,
      customerNumber: true,
      owner: true,
      storeName: true,
      phone: true,
      address: true,
      region: true,
      businessType: true,
    },
    take: 300,
    orderBy: { updatedAt: 'desc' },
  });
  const scored = buyers
    .map((buyer) => {
      const hay = `${buyer.owner} ${buyer.storeName} ${buyer.buyerId}`.toLowerCase();
      const score = tokens.reduce((sum, token) => sum + (hay.includes(token) ? 1 : 0), 0);
      return { buyer, score };
    })
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score);
  const hit =
    scored.length === 1 || (scored.length > 1 && scored[0].score > scored[1].score) ? scored[0].buyer : null;
  if (!hit) {
    const choices = scored.slice(0, 5).map((row) => `${row.buyer.storeName} · ${row.buyer.owner}`);
    const reply =
      locale === 'id'
        ? choices.length
          ? `Ada lebih dari satu pembeli yang cocok: ${choices.join('; ')}. Sebutkan nama toko atau pemiliknya.`
          : 'Saya tidak menemukan pembeli itu. Sebutkan nama toko atau pemiliknya.'
        : choices.length
          ? `More than one buyer matches: ${choices.join('; ')}. Name the store or the owner.`
          : 'I could not find that buyer. Name the store or the owner.';
    return { reply, prospectFill: null, prospectFills: [] };
  }

  const asked = requestedSegmentLabel(message);
  const channels = Array.from(
    new Set(
      (
        await prisma.marketSegmentDirectory.findMany({
          where: { userId: distributorId },
          select: { mainChannel: true },
          take: 200,
        })
      )
        .map((row) => row.mainChannel.trim())
        .filter(Boolean),
    ),
  );
  const segment = asked ? matchChannel(asked, channels) : hit.businessType;
  if (asked && !segment) {
    const reply =
      locale === 'id'
        ? `Segmen "${asked}" tidak ada di daftar segmen. Gunakan salah satu yang sudah ada.`
        : `The segment "${asked}" is not in the market segment list. Use one that already exists.`;
    return { reply, prospectFill: null, prospectFills: [] };
  }

  const fill: ProspectFormFill = {
    buyerId: hit.buyerId,
    customerNumber: hit.customerNumber || '',
    name: hit.owner,
    storeName: hit.storeName,
    phone: hit.phone,
    address: hit.address,
    region: hit.region || '',
    buyerType: segment || hit.businessType,
    notes: '',
  };
  const lines =
    locale === 'id'
      ? [
          `${hit.storeName} sudah ada. Segmennya saya siapkan menjadi ${fill.buyerType}.`,
          `Pemilik: ${hit.owner}`,
          `Telepon dan alamat tetap yang sekarang.`,
          'Pilih Isi kolom formulir, lalu Simpan.',
        ]
      : [
          `${hit.storeName} is the existing buyer. The segment is ready as ${fill.buyerType}.`,
          `Owner: ${hit.owner}`,
          'Phone and address stay as they are.',
          'Use Fill form fields, then Save.',
        ];
  return {
    reply: embedProspectFillsInReply(lines.join('\n'), [fill]),
    prospectFill: fill,
    prospectFills: [fill],
  };
}
