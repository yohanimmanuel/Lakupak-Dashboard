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
    subChannel: '',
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
  'menjadi', 'into', 'ya', 'dong', 'add', 'tambah', 'tambahkan', 'isi', 'isikan', 'can', 'you',
  'subchannel', 'sub', 'channel', 'main', 'segmen', 'saluran',
]);

const BUYER_FIELD =
  /\b(segment|segmen|subchannel|sub[\s-]?channel|main[\s-]?channel|saluran|channel|retail(?:er)?\s*gt|retail(?:er)?\s*mt|business\s*type|tipe\s*bisnis)\b/i;

function historyMentionsBuyerEdit(history: Array<{ role: string; content: string }>): boolean {
  return history.some((row) => {
    if (row.role === 'user') {
      return (
        /\b(edit|ubah|update|perbarui|change|ganti|set)\b/i.test(row.content) &&
        /\b(buyer|buyers|pembeli|client|klien)\b/i.test(row.content)
      );
    }
    return (
      /existing buyer|sudah ada\. Segmen|Fill form fields|Isi kolom formulir|could not find that buyer|tidak menemukan pembeli|which buyer|pembeli yang mana|market segment list|daftar segmen/i.test(
        row.content,
      )
    );
  });
}

function messageLeavesBuyerEdit(message: string): boolean {
  const createElse =
    /\b(buat(?:kan)?|bikin|tambah(?:kan)?|create|add|new)\b/i.test(message) &&
    /\b(produk|product|penawaran|offer|sales\s*agent|agen\s+penjualan|sales\s*team|tim\s+penjualan|workflow|otomasi|automation)\b/i.test(
      message,
    );
  const workflow = /\b(workflow|otomasi|automation)\b/i.test(message);
  const orders =
    /\b(berapa|lihat|show|list)\b/i.test(message) && /\b(pesanan|order)\b/i.test(message);
  return createElse || workflow || orders;
}

export function messageEditsBuyer(
  message: string,
  history: Array<{ role: string; content: string }> = [],
): boolean {
  const verb = /\b(edit|ubah|update|perbarui|change|ganti|set)\b/i;
  const noun = /\b(buyer|buyers|pembeli|client|klien)\b/i;
  if (verb.test(message) && noun.test(message)) return true;
  if (verb.test(message) && BUYER_FIELD.test(message) && (noun.test(message) || historyMentionsBuyerEdit(history))) {
    return true;
  }
  if (/\b(add|tambah(?:kan)?|isi(?:kan)?|set)\b/i.test(message) && BUYER_FIELD.test(message)) {
    return historyMentionsBuyerEdit(history) || noun.test(message);
  }
  if (historyMentionsBuyerEdit(history) && !messageLeavesBuyerEdit(message)) {
    if (BUYER_FIELD.test(message) || noun.test(message) || /\b(retail|gt|mt)\b/i.test(message)) {
      return true;
    }
    // Short follow-ups like "Retail GT please" after an edit started.
    if (message.trim().length > 0 && message.trim().length <= 80 && !/\b(workflow|otomasi|automation)\b/i.test(message)) {
      return Boolean(requestedSegmentLabel(message) || requestedSubChannelLabel(message));
    }
  }
  const priorAsk = history.some(
    (row) =>
      row.role === 'assistant' &&
      /could not find that buyer|tidak menemukan pembeli|which buyer|pembeli yang mana/i.test(row.content),
  );
  return priorAsk && (noun.test(message) || /\b(retail|segment|gt|mt)\b/i.test(message));
}

function requestedSegmentLabel(message: string): string {
  const match =
    message.match(
      /\b(?:to|jadi|menjadi|into|ke|as|jadi(?:kan)?)\s+(.+?)(?:\s+(?:please|pls|subchannel|sub[\s-]?channel|saluran)\b|[\s.,!?]*$)/i,
    ) ||
    message.match(/^\s*(.+?)\s+(?:please|pls)\s*$/i) ||
    message.match(/\b(?:segment|segmen|main[\s-]?channel|saluran\s+utama)\s*(?:to|jadi|ke|:)?\s*(.+?)(?:\s+(?:please|pls)\b|[\s.,!?]*$)/i);
  if (!match) return '';
  return match[1]
    .replace(/\b(buyer|pembeli|client|klien|segment|segmen|market|please|pls|subchannel|sub[\s-]?channel|main[\s-]?channel)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

function requestedSubChannelLabel(message: string): string {
  const match =
    message.match(
      /\b(?:sub[\s-]?channel|subchannel|saluran\s+bawah|sub\s+saluran)\s*(?:to|jadi|ke|is|adalah|:)?\s*([^,\n.]+)/i,
    ) ||
    message.match(
      /\b(?:add|tambah(?:kan)?|isi(?:kan)?|set)\s+(?:the\s+)?(?:sub[\s-]?channel|subchannel|saluran\s+bawah)\s*(?:to|jadi|ke|:)?\s*([^,\n.]*)/i,
    );
  if (!match) return '';
  return match[1]
    .replace(/\b(please|pls|buyer|pembeli|for\s+me)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

function asksForSubChannel(message: string): boolean {
  return /\b(sub[\s-]?channel|subchannel|saluran\s+bawah|sub\s+saluran)\b/i.test(message);
}

function buyerNameTokens(message: string, history: Array<{ role: string; content: string }> = []): string[] {
  const withoutTarget = message.replace(/\b(?:to|jadi|menjadi|into|ke)\s+.+$/i, ' ');
  const fromMessage = withoutTarget
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 3 && !BUYER_EDIT_STOP.has(token));
  if (fromMessage.length) return fromMessage;
  // Follow-up turns often omit the buyer name; reuse tokens from the earlier edit request.
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const row = history[i];
    if (row.role !== 'user') continue;
    if (
      !(/\b(edit|ubah|update|perbarui|change|ganti|set)\b/i.test(row.content) &&
        /\b(buyer|buyers|pembeli|client|klien)\b/i.test(row.content))
    ) {
      continue;
    }
    return row.content
      .replace(/\b(?:to|jadi|menjadi|into|ke)\s+.+$/i, ' ')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .split(/\s+/)
      .filter((token) => token.length >= 3 && !BUYER_EDIT_STOP.has(token));
  }
  return [];
}

function matchChannel(query: string, channels: string[]): string | null {
  const q = segmentPriceKey(query);
  if (!q) return null;
  const exact = channels.filter((name) => segmentPriceKey(name) === q);
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) return null;
  const partial = channels.filter((name) => {
    const label = segmentPriceKey(name);
    return label.endsWith(` ${q}`) || q.endsWith(` ${label}`) || label.includes(q) || q.includes(label);
  });
  return partial.length === 1 ? partial[0] : null;
}

export async function runEditBuyerFromAssistant(
  distributorId: number,
  locale: 'en' | 'id',
  message: string,
  history: Array<{ role: string; content: string }> = [],
): Promise<{ reply: string; prospectFill: ProspectFormFill | null; prospectFills: ProspectFormFill[] }> {
  const tokens = buyerNameTokens(message, history);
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
      subChannel: true,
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

  const directory = await prisma.marketSegmentDirectory.findMany({
    where: { userId: distributorId },
    select: { mainChannel: true, subChannel: true },
    take: 200,
  });
  const channels = Array.from(new Set(directory.map((row) => row.mainChannel.trim()).filter(Boolean)));
  const askedSegment = requestedSegmentLabel(message);
  const segment = askedSegment ? matchChannel(askedSegment, channels) : hit.businessType;
  if (askedSegment && !segment) {
    const reply =
      locale === 'id'
        ? `Segmen "${askedSegment}" tidak ada di daftar segmen. Gunakan salah satu yang sudah ada.`
        : `The segment "${askedSegment}" is not in the market segment list. Use one that already exists.`;
    return { reply, prospectFill: null, prospectFills: [] };
  }

  const main = (segment || hit.businessType || '').trim();
  const subOptions = Array.from(
    new Set(
      directory
        .filter((row) => !main || row.mainChannel.trim().toLowerCase() === main.toLowerCase())
        .map((row) => row.subChannel.trim())
        .filter(Boolean),
    ),
  );
  let askedSub = requestedSubChannelLabel(message);
  if (asksForSubChannel(message) && !askedSub) {
    if (subOptions.length === 1) askedSub = subOptions[0];
    else if (subOptions.length > 1) {
      const reply =
        locale === 'id'
          ? `Segmen ${main || hit.businessType} punya beberapa subchannel: ${subOptions.join('; ')}. Sebutkan yang mana.`
          : `Segment ${main || hit.businessType} has several subchannels: ${subOptions.join('; ')}. Which one?`;
      return { reply, prospectFill: null, prospectFills: [] };
    } else {
      const reply =
        locale === 'id'
          ? `Belum ada subchannel untuk segmen ${main || hit.businessType} di daftar segmen.`
          : `There is no subchannel listed for segment ${main || hit.businessType}.`;
      return { reply, prospectFill: null, prospectFills: [] };
    }
  }
  const subChannel = askedSub
    ? matchChannel(askedSub, subOptions) || (subOptions.length === 0 ? askedSub : null)
    : hit.subChannel || '';
  if (askedSub && !subChannel) {
    const reply =
      locale === 'id'
        ? `Subchannel "${askedSub}" tidak ada untuk segmen ${main}. Pilih salah satu: ${subOptions.join('; ') || '—'}.`
        : `Subchannel "${askedSub}" is not listed for segment ${main}. Choose one of: ${subOptions.join('; ') || '—'}.`;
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
    buyerType: main || hit.businessType,
    subChannel: subChannel || '',
    notes: '',
  };
  const changeLines =
    locale === 'id'
      ? [
          askedSegment ? `Segmen: ${fill.buyerType}` : null,
          askedSub || (asksForSubChannel(message) && fill.subChannel)
            ? `Subchannel: ${fill.subChannel || '—'}`
            : null,
        ]
      : [
          askedSegment ? `Segment: ${fill.buyerType}` : null,
          askedSub || (asksForSubChannel(message) && fill.subChannel)
            ? `Subchannel: ${fill.subChannel || '—'}`
            : null,
        ];
  const readyBits = changeLines.filter(Boolean);
  const lines =
    locale === 'id'
      ? [
          `${hit.storeName} sudah ada.${readyBits.length ? ` ${readyBits.join('. ')}.` : ''}`,
          `Pemilik: ${hit.owner}`,
          'Telepon dan alamat tetap yang sekarang.',
          'Pilih Isi kolom formulir, lalu Simpan.',
        ]
      : [
          `${hit.storeName} is the existing buyer.${readyBits.length ? ` ${readyBits.join('. ')}.` : ''}`,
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
