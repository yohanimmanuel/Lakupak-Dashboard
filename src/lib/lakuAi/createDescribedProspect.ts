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
    outletExamples: '',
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
  'change', 'edit', 'editkan', 'ubah', 'ubahkan', 'update', 'ganti', 'set', 'the', 'a', 'an', 'to',
  'please', 'pls', 'buyer', 'buyers', 'pembeli', 'client', 'klien', 'segment', 'market', 'type',
  'tipe', 'jadi', 'menjadi', 'into', 'ya', 'dong', 'add', 'tambah', 'tambahkan', 'isi', 'isikan',
  'can', 'you', 'subchannel', 'sub', 'channel', 'main', 'segmen', 'saluran', 'tolong', 'beri',
  'berikan', 'kasih', 'kepada', 'untuk', 'for', 'give', 'assign', 'put', 'nya', 'juga', 'also',
  'nama', 'pemilik', 'pemiliknya', 'owner', 'name', 'adalah', 'is', 'balik', 'back', 'again',
  'dengan', 'with', 'outlet', 'spesifik', 'specific', 'ke', 'retail', 'wholesale', 'semi',
  'toko', 'kelontong', 'minimarket', 'focused', 'continue', 'record', 'unless', 'another',
  'previously', 'suggested', 'outlets', 'prepared',
]);

const BUYER_FIELD =
  /\b(segment|segmen|subchannel|sub[\s-]?channel|main[\s-]?channel|saluran|channel|outlet|retail(?:er)?\s*gt|retail(?:er)?\s*mt|business\s*type|tipe\s*bisnis)\b/i;

const FOCUSED_BUYER_HISTORY =
  /existing buyer|sudah ada|Fill form fields|Isi kolom formulir|could not find that buyer|tidak menemukan pembeli|which buyer|pembeli yang mana|market segment list|daftar segmen|sebutkan nama|Focused buyer|<!--laku-prospects:|<!--laku-ai:|punya beberapa subchannel|has several subchannels|Sebutkan yang mana|Which one\?/i;

const BUYER_EDIT_VERB =
  /\b(edit(?:kan)?|ubah(?:kan)?|update|perbarui|change|ganti|set|beri(?:kan)?|kasih|assign|give|put|add|tambah(?:kan)?|isi(?:kan)?)\b/i;

function historyAskedWhichBuyer(history: Array<{ role: string; content: string }>): boolean {
  return history.some(
    (row) =>
      row.role === 'assistant' &&
      /could not find that buyer|tidak menemukan pembeli|which buyer|pembeli yang mana|name the store|sebutkan nama/i.test(
        row.content,
      ),
  );
}

function historyMentionsBuyerEdit(history: Array<{ role: string; content: string }>): boolean {
  return history.some((row) => {
    if (row.role === 'user') {
      return (
        BUYER_EDIT_VERB.test(row.content) &&
        (/\b(buyer|buyers|pembeli|client|klien)\b/i.test(row.content) || BUYER_FIELD.test(row.content))
      );
    }
    return FOCUSED_BUYER_HISTORY.test(row.content);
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
  const noun = /\b(buyer|buyers|pembeli|client|klien)\b/i;
  if (BUYER_EDIT_VERB.test(message) && (noun.test(message) || BUYER_FIELD.test(message))) return true;
  if (BUYER_FIELD.test(message) && noun.test(message)) return true;
  if (
    BUYER_EDIT_VERB.test(message) &&
    BUYER_FIELD.test(message) &&
    (noun.test(message) || historyMentionsBuyerEdit(history) || /\b(?:untuk|for|kepada)\s+[A-Za-z]/i.test(message))
  ) {
    return true;
  }
  if (/\b(add|tambah(?:kan)?|isi(?:kan)?|set|beri(?:kan)?|kasih)\b/i.test(message) && BUYER_FIELD.test(message)) {
    return historyMentionsBuyerEdit(history) || noun.test(message);
  }
  // "editkan untuk Jane, ganti subchannel ke …" — name without the word buyer.
  if (BUYER_EDIT_VERB.test(message) && BUYER_FIELD.test(message)) return true;
  if (historyMentionsBuyerEdit(history) && !messageLeavesBuyerEdit(message)) {
    if (BUYER_FIELD.test(message) || noun.test(message) || /\b(retail|gt|mt|wholesale|semi)\b/i.test(message)) {
      return true;
    }
    if (message.trim().length > 0 && message.trim().length <= 120 && !/\b(workflow|otomasi|automation)\b/i.test(message)) {
      if (requestedSegmentLabel(message) || requestedSubChannelLabel(message, history)) return true;
      // Clarifications: "Nama pemiliknya Jane" / "owner is Jane" / quick "Semi Wholesale"
      if (/\b(nama|pemilik|owner|store|toko)\b/i.test(message)) return true;
      if (/^[A-Za-z][\w'.-]*(?:\s+[A-Za-z][\w'.-]*){0,4}$/.test(message.trim())) return true;
    }
  }
  if (historyAskedWhichBuyer(history) && !messageLeavesBuyerEdit(message) && message.trim().length > 0) {
    return true;
  }
  if (historyAskedWhichSubChannel(history) && !messageLeavesBuyerEdit(message) && message.trim().length > 0) {
    return true;
  }
  return false;
}

function asksForSubChannel(message: string): boolean {
  return /\b(sub[\s-]?channel|subchannel|saluran\s+bawah|sub\s+saluran)\b/i.test(message);
}

function asksForOutlet(message: string): boolean {
  return /\boutlet(?:\s+spesifik|\s+specific)?\b/i.test(message);
}

function asksForMainSegment(message: string): boolean {
  return /\b(segment|segmen|main[\s-]?channel|saluran\s+utama|jenis\s+bisnis|business\s*type)\b/i.test(message);
}

function requestedSegmentLabel(message: string): string {
  // "ganti sub-channel ke retail" is a subchannel edit — never a main-segment change.
  if (asksForSubChannel(message) && !asksForMainSegment(message)) return '';
  if (asksForOutlet(message) && !asksForMainSegment(message) && !asksForSubChannel(message)) return '';

  const match =
    message.match(/\b(?:ganti|ubah(?:kan)?|change)\s+balik\s+ke\s+(retail(?:er)?\s*(?:gt|mt)|[^,\n.]+)/i) ||
    message.match(/\b(?:to|jadi|menjadi|into|ke|as)\s+(retail(?:er)?\s*(?:gt|mt)|gt|mt)\b/i) ||
    message.match(
      /\b(?:segment|segmen|main[\s-]?channel|saluran\s+utama|jenis\s+bisnis)\s*(?:to|jadi|ke|:)?\s*([^,\n]+?)(?:\s+(?:please|pls|dengan|with|outlet|sub[\s-]?channel)\b|[.,]|$)/i,
    ) ||
    message.match(
      /\b(?:to|jadi|menjadi|into|ke|as|jadi(?:kan)?)\s+([^,\n]+?)(?:\s+(?:please|pls|subchannel|sub[\s-]?channel|saluran|dengan|with|outlet)\b|[.,]|$)/i,
    );
  if (!match) return '';
  const label = match[1]
    .replace(
      /\b(buyer|pembeli|client|klien|segment|segmen|market|please|pls|subchannel|sub[\s-]?channel|main[\s-]?channel|balik|back|bukan|semi\s*wholesale)\b/gi,
      '',
    )
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  // Bare "retail" without GT/MT usually means a subchannel label, not main channel "Retail GT".
  if (/^retail(?:er)?$/i.test(label) && !asksForMainSegment(message)) return '';
  return label;
}

function cleanSubChannelValue(raw: string): string {
  return raw
    .replace(/\b(?:bukan|not|instead\s+of)\s+[^,\n.]+$/i, '')
    .replace(/\b(?:dengan|with)\s+outlet\b.*$/i, '')
    .replace(/,\s*dengan\b.*$/i, '')
    .replace(/^(?:ke|to|jadi|into|adalah|is|lagi|balik|back|again)\s+/i, '')
    .replace(/\b(please|pls|buyer|pembeli|client|klien|for\s+me|tolong|nya|spesifik|specific|lagi|balik)\b/gi, '')
    .replace(/\b(?:buyer|pembeli|client|klien)\s+[A-Za-z][\w'.-]{0,40}/gi, '')
    .replace(/\b[A-Za-z][\w'.-]{1,40}\s+(?:ke|to|jadi)\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

function historyAskedWhichSubChannel(history: Array<{ role: string; content: string }>): boolean {
  return history.some(
    (row) =>
      row.role === 'assistant' &&
      /punya beberapa subchannel|has several subchannels|Sebutkan yang mana|Which one\?|Pilih salah satu.*subchannel|Choose one of:.*Retail|subchannel:/i.test(
        row.content,
      ),
  );
}

function requestedSubChannelLabel(
  message: string,
  history: Array<{ role: string; content: string }> = [],
): string {
  const candidates: Array<string | undefined> = [
    // "ganti lagi ke sub channel semi wholesale" / "ganti sub-channel ke Retail"
    message.match(
      /\b(?:ganti|ubah(?:kan)?|change|set)(?:\s+\w+){0,4}\s+(?:ke\s+|to\s+|jadi\s+)?(?:the\s+)?(?:sub[\s-]?channel|subchannel|saluran\s+bawah)\s*(?:to|jadi|ke|into|:)?\s*([^,\n.]+)/i,
    )?.[1],
    // "sub channel semi wholesale" (value right after the field name)
    message.match(
      /\b(?:sub[\s-]?channel|subchannel|saluran\s+bawah)\s+(?!buyer\b|pembeli\b|client\b|klien\b|ke\b|to\b|jadi\b)([^,\n.]+)/i,
    )?.[1],
    // "sub-channel buyer Jane ke Retail" / "sub-channel, ganti ke retail"
    message.match(
      /\b(?:sub[\s-]?channel|subchannel|saluran\s+bawah)\b(?:\s+\S+){0,8}?\s+(?:ganti\s+(?:ke|to|jadi)|ubah(?:kan)?\s+(?:ke|to|jadi)|change\s+to|ke|to|jadi|into|:)\s*([^,\n.]+)/i,
    )?.[1],
    message.match(
      /\b(?:beri(?:kan)?|kasih|give|assign|add|tambah(?:kan)?|isi(?:kan)?|set)\s+(?:the\s+)?(?:sub[\s-]?channel|subchannel|saluran\s+bawah|sub\s+saluran)\s+([^,\n]+?)(?=\s+(?:kepada|ke|to|for|buat|untuk|pada)\b|[.,]|$)/i,
    )?.[1],
    asksForSubChannel(message)
      ? message.match(/\b(?:ganti|ubah(?:kan)?|change)\s+(?:balik\s+|lagi\s+)?(?:ke|to|jadi|into)\s+([^,\n.]+)/i)?.[1]
      : undefined,
    // "ganti balik ke retail, dengan outlet…" — retail is the subchannel, outlet is separate.
    !asksForOutlet(message)
      ? undefined
      : message.match(/\b(?:ganti|ubah(?:kan)?|change)\s+(?:balik\s+|lagi\s+)?(?:ke|to|jadi|into)\s+([^,\n.]+)/i)?.[1],
  ];
  for (const raw of candidates) {
    if (!raw) continue;
    const cleaned = cleanSubChannelValue(raw);
    if (!cleaned) continue;
    // Reject captures that are clearly still naming the buyer, not the channel value.
    if (/^(?:buyer|pembeli|client|klien|lagi|balik|back|again)\b/i.test(cleaned)) continue;
    if (/^[A-Za-z][\w'.-]{1,40}\s+(?:ke|to|jadi)\b/i.test(cleaned)) continue;
    if (asksForOutlet(message) && /^toko\b/i.test(cleaned) && !asksForSubChannel(message)) continue;
    return cleaned;
  }

  // Quick pick after "Sebutkan yang mana": "Semi Wholesale" / "Retail" / "wholesale"
  if (
    historyAskedWhichSubChannel(history) &&
    /^[A-Za-z][\w'.-]*(?:\s+[A-Za-z][\w'.-]*){0,4}$/.test(message.trim())
  ) {
    return message.trim();
  }
  return '';
}

function requestedOutletLabel(message: string): string {
  if (!asksForOutlet(message)) return '';
  const raw =
    message.match(/\b(?:outlet)(?:\s+spesifik|\s+specific)?\s*[:=]?\s*([^,\n.]+)/i)?.[1] ||
    message.match(/\b(?:dengan|with)\s+outlet(?:\s+spesifik|\s+specific)?\s+([^,\n.]+)/i)?.[1] ||
    '';
  return cleanSubChannelValue(raw);
}

function tokensFromNameBlob(named: string): string[] {
  return named
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 2 && !BUYER_EDIT_STOP.has(token));
}

function extractBuyerNameBlob(message: string): string {
  // Read the name from the raw message first — do not strip field clauses before this.
  const raw =
    message.match(/\b(?:nama\s+)?pemilik(?:nya)?\s*[:=]?\s*([A-Za-z][\w'.-]{1,40}(?:\s+[A-Za-z][\w'.-]{1,40}){0,2})/i)?.[1] ||
    message.match(/\bnama\s+(?:pemilik(?:nya)?|owner)\s*[:=]?\s*([A-Za-z][\w'.-]{1,40}(?:\s+[A-Za-z][\w'.-]{1,40}){0,2})/i)?.[1] ||
    message.match(/\bowner(?:\s*name)?\s*[:=]?\s*([A-Za-z][\w'.-]{1,40}(?:\s+[A-Za-z][\w'.-]{1,40}){0,2})/i)?.[1] ||
    message.match(/\b(?:buyer|pembeli|client|klien)\s+([A-Za-z][\w'.-]{1,40})/i)?.[1] ||
    message.match(/\b(?:kepada|untuk|for)\s+(?:buyer|pembeli|client|klien)\s+([A-Za-z][\w'.-]{1,40})/i)?.[1] ||
    message.match(/\b(?:kepada|untuk|for)\s+([A-Za-z][\w'.-]{1,40})/i)?.[1] ||
    '';
  const name = raw.trim();
  if (!name || BUYER_EDIT_STOP.has(name.toLowerCase())) return '';
  return name;
}

function tokensFromFocusedFill(fill: { name?: string; storeName?: string; buyerId?: string }): string[] {
  const parts = [fill.name, fill.storeName, fill.buyerId].filter(Boolean).join(' ');
  return tokensFromNameBlob(parts);
}

function lastFocusedBuyerTokens(history: Array<{ role: string; content: string }>): string[] {
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const row = history[i];
    if (row.role !== 'assistant') continue;
    const content = row.content;

    const prospectsMark = content.match(/<!--laku-prospects:([\s\S]*?)-->/);
    if (prospectsMark) {
      try {
        const parsed = JSON.parse(prospectsMark[1]) as Array<{ name?: string; storeName?: string; buyerId?: string }>;
        if (Array.isArray(parsed) && parsed[0]) {
          const tokens = tokensFromFocusedFill(parsed[0]);
          if (tokens.length) return tokens;
        }
      } catch {
        /* ignore bad marker */
      }
    }

    const aiMark = content.match(/<!--laku-ai:([\s\S]*?)-->/);
    if (aiMark) {
      try {
        const parsed = JSON.parse(aiMark[1]) as { prospectFills?: Array<{ name?: string; storeName?: string; buyerId?: string }> };
        const fill = parsed.prospectFills?.[0];
        if (fill) {
          const tokens = tokensFromFocusedFill(fill);
          if (tokens.length) return tokens;
        }
      } catch {
        /* ignore bad marker */
      }
    }

    const owner =
      content.match(/\b(?:Pemilik|Owner)\s*:\s*([^\n]+)/i)?.[1]?.trim() ||
      content.match(/\bowner\s+([A-Za-z][\w'.-]{1,40})\b/i)?.[1]?.trim() ||
      '';
    if (owner) {
      const tokens = tokensFromNameBlob(owner.split(/[·|]/)[0] || owner);
      if (tokens.length) return tokens;
    }

    const store = content.match(/^(.+?)\s+sudah ada\b/im)?.[1]?.trim()
      || content.match(/^(.+?)\s+is the existing buyer\b/im)?.[1]?.trim()
      || content.match(/\bFocused buyer[^\n]*\n-\s*([^·\n]+)/i)?.[1]?.trim()
      || '';
    if (store) {
      const tokens = tokensFromNameBlob(store);
      if (tokens.length) return tokens;
    }
  }

  for (let i = history.length - 1; i >= 0; i -= 1) {
    const row = history[i];
    if (row.role !== 'user') continue;
    if (!(BUYER_EDIT_VERB.test(row.content) || BUYER_FIELD.test(row.content))) continue;
    const prior = tokensFromNameBlob(extractBuyerNameBlob(row.content));
    if (prior.length) return prior;
    const priorFor = row.content.match(/\b(?:untuk|for|kepada)\s+([A-Za-z][\w'.-]{1,40})\b/i)?.[1] || '';
    if (priorFor && !BUYER_EDIT_STOP.has(priorFor.toLowerCase())) return tokensFromNameBlob(priorFor);
  }
  return [];
}

function messageIsFieldOnlyBuyerEdit(message: string): boolean {
  const namesSomeone = Boolean(extractBuyerNameBlob(message)) ||
    Boolean(message.match(/\b(?:untuk|for|kepada)\s+([A-Za-z][\w'.-]{1,40})\b/i)?.[1]);
  if (namesSomeone) return false;
  return (
    BUYER_EDIT_VERB.test(message) ||
    BUYER_FIELD.test(message) ||
    /\b(retail|gt|mt|outlet|toko\s+kelontong|minimarket|semi\s*wholesale)\b/i.test(message)
  );
}

function buyerNameTokens(message: string, history: Array<{ role: string; content: string }> = []): string[] {
  const fromNamed = tokensFromNameBlob(extractBuyerNameBlob(message));
  if (fromNamed.length) return fromNamed;

  // Keep "untuk Jane" even when the sentence continues with ", ganti subchannel…".
  const forName = message.match(/\b(?:untuk|for|kepada)\s+([A-Za-z][\w'.-]{1,40})\b/i)?.[1] || '';
  if (forName && !BUYER_EDIT_STOP.has(forName.toLowerCase())) {
    return tokensFromNameBlob(forName);
  }

  // Bare clarification after "which buyer?": "Jane" / "Jane Doe"
  if (
    historyAskedWhichBuyer(history) &&
    /^[A-Za-z][\w'.-]*(?:\s+[A-Za-z][\w'.-]*){0,3}$/.test(message.trim())
  ) {
    return tokensFromNameBlob(message.trim());
  }

  // "Ganti balik ke retail…" must reuse Jane from the prior turn — do not scrape "balik".
  if (messageIsFieldOnlyBuyerEdit(message) || historyMentionsBuyerEdit(history)) {
    const focused = lastFocusedBuyerTokens(history);
    if (focused.length) return focused;
  }

  const withoutField = message
    .replace(/\b(?:ganti|ubah(?:kan)?|change|set)\s+(?:the\s+)?(?:sub[\s-]?channel|subchannel|segment|segmen|outlet)[^,\n]*/gi, ' ')
    .replace(/\b(?:to|jadi|menjadi|into|ke|kepada|balik)\s+.+$/i, ' ');
  const fromMessage = tokensFromNameBlob(withoutField);
  if (fromMessage.length) return fromMessage;

  return lastFocusedBuyerTokens(history);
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
  if (partial.length === 1) return partial[0];
  // Prefer the shortest label that starts with the query ("retail" → "Retail", not "Retail GT" when both exist).
  const starts = channels.filter((name) => segmentPriceKey(name).startsWith(q));
  if (starts.length === 1) return starts[0];
  if (starts.length > 1) {
    return [...starts].sort((a, b) => a.length - b.length)[0] ?? null;
  }
  // Token overlap: "wholesale" → "Semi Wholesale"
  const qTokens = q.split(/\s+/).filter(Boolean);
  if (qTokens.length) {
    const scored = channels
      .map((name) => {
        const label = segmentPriceKey(name);
        const labelTokens = new Set(label.split(/\s+/).filter(Boolean));
        const hits = qTokens.filter((token) => labelTokens.has(token) || [...labelTokens].some((t) => t.includes(token) || token.includes(t))).length;
        return { name, hits };
      })
      .filter((row) => row.hits > 0)
      .sort((a, b) => b.hits - a.hits || a.name.length - b.name.length);
    if (scored.length === 1 || (scored.length > 1 && scored[0].hits > scored[1].hits)) {
      return scored[0].name;
    }
  }
  return null;
}

function fallbackChangeTarget(message: string): string {
  const raw =
    message.match(/\b(?:ganti|ubah(?:kan)?|change)\s+(?:balik\s+)?(?:ke|to|jadi|into)\s+([^,\n.]+)/i)?.[1] ||
    '';
  return raw
    .replace(/\b(please|pls|buyer|pembeli|bukan|semi\s*wholesale|dengan|with|outlet).*$/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

export async function runEditBuyerFromAssistant(
  distributorId: number,
  locale: 'en' | 'id',
  message: string,
  history: Array<{ role: string; content: string }> = [],
): Promise<{ reply: string; prospectFill: ProspectFormFill | null; prospectFills: ProspectFormFill[] }> {
  const tokens = buyerNameTokens(message, history);
  const nameFilters = tokens.flatMap((token) => [
    { owner: { contains: token, mode: 'insensitive' as const } },
    { storeName: { contains: token, mode: 'insensitive' as const } },
    { buyerId: { contains: token, mode: 'insensitive' as const } },
  ]);
  const buyers = await prisma.buyer.findMany({
    where: {
      userId: distributorId,
      ...(nameFilters.length ? { OR: nameFilters } : undefined),
    },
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
      outletExamples: true,
    },
    take: nameFilters.length ? 50 : 300,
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
    select: { mainChannel: true, subChannel: true, outletExamples: true },
    take: 200,
  });
  const channels = Array.from(new Set(directory.map((row) => row.mainChannel.trim()).filter(Boolean)));
  let askedSegment = requestedSegmentLabel(message);
  let askedSub = requestedSubChannelLabel(message, history);
  const changeTarget = !askedSegment && !askedSub ? fallbackChangeTarget(message) : '';

  // Prefer subchannel when the user named the field, or when the target only matches a sub option.
  const subOptionsForHit = Array.from(
    new Set(
      directory
        .filter((row) => !hit.businessType || row.mainChannel.trim().toLowerCase() === hit.businessType.trim().toLowerCase())
        .map((row) => row.subChannel.trim())
        .filter(Boolean),
    ),
  );
  const allSubs = Array.from(new Set(directory.map((row) => row.subChannel.trim()).filter(Boolean)));

  if (!askedSub && (asksForSubChannel(message) || changeTarget)) {
    const candidate = askedSub || changeTarget;
    if (candidate) {
      const asSub =
        matchChannel(candidate, subOptionsForHit) ||
        matchChannel(candidate, allSubs);
      if (asSub) askedSub = asSub;
      else if (asksForSubChannel(message)) askedSub = candidate;
    }
  }
  if (!askedSub && !askedSegment && changeTarget) {
    const asSub = matchChannel(changeTarget, subOptionsForHit) || matchChannel(changeTarget, allSubs);
    if (asSub) askedSub = asSub;
    else if (matchChannel(changeTarget, channels)) askedSegment = changeTarget;
  }

  const segment = askedSegment ? matchChannel(askedSegment, channels) : hit.businessType;
  if (askedSegment && !segment) {
    const reply =
      locale === 'id'
        ? `Segmen "${askedSegment}" tidak ada di daftar segmen. Gunakan salah satu yang sudah ada: ${channels.join('; ') || '—'}.`
        : `The segment "${askedSegment}" is not in the market segment list. Use one that already exists: ${channels.join('; ') || '—'}.`;
    return { reply, prospectFill: null, prospectFills: [] };
  }

  let main = (segment || hit.businessType || '').trim();
  // If the subchannel belongs to another main channel, move the main channel with it.
  if (askedSub) {
    const home = directory.find(
      (row) => segmentPriceKey(row.subChannel) === segmentPriceKey(askedSub) ||
        segmentPriceKey(row.subChannel).includes(segmentPriceKey(askedSub)),
    );
    if (home?.mainChannel?.trim()) main = home.mainChannel.trim();
  }

  const subOptions = Array.from(
    new Set(
      directory
        .filter((row) => !main || row.mainChannel.trim().toLowerCase() === main.toLowerCase())
        .map((row) => row.subChannel.trim())
        .filter(Boolean),
    ),
  );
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
    ? matchChannel(askedSub, subOptions) ||
      matchChannel(askedSub, allSubs) ||
      (subOptions.length === 0 ? askedSub : null)
    : hit.subChannel || '';
  if (askedSub && !subChannel) {
    const reply =
      locale === 'id'
        ? `Subchannel "${askedSub}" tidak ada untuk segmen ${main}. Pilih salah satu: ${subOptions.join('; ') || allSubs.join('; ') || '—'}.`
        : `Subchannel "${askedSub}" is not listed for segment ${main}. Choose one of: ${subOptions.join('; ') || allSubs.join('; ') || '—'}.`;
    return { reply, prospectFill: null, prospectFills: [] };
  }

  const askedOutlet = requestedOutletLabel(message);
  const outletOptions = Array.from(
    new Set(
      directory
        .filter((row) => {
          const sameMain = !main || row.mainChannel.trim().toLowerCase() === main.toLowerCase();
          const sameSub =
            !subChannel || row.subChannel.trim().toLowerCase() === String(subChannel).trim().toLowerCase();
          return sameMain && sameSub;
        })
        .map((row) => row.outletExamples.trim())
        .filter(Boolean),
    ),
  );
  const outletExamples = askedOutlet
    ? matchChannel(askedOutlet, outletOptions) ||
      matchChannel(
        askedOutlet,
        Array.from(new Set(directory.map((row) => row.outletExamples.trim()).filter(Boolean))),
      ) ||
      (outletOptions.length === 0 ? askedOutlet : null)
    : hit.outletExamples || '';
  if (askedOutlet && !outletExamples) {
    const reply =
      locale === 'id'
        ? `Outlet "${askedOutlet}" tidak ada untuk subchannel ${subChannel || '—'}. Pilih salah satu: ${outletOptions.join('; ') || '—'}.`
        : `Outlet "${askedOutlet}" is not listed for subchannel ${subChannel || '—'}. Choose one of: ${outletOptions.join('; ') || '—'}.`;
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
    outletExamples: outletExamples || '',
    notes: '',
  };
  const changeLines =
    locale === 'id'
      ? [
          askedSegment ? `Segmen: ${fill.buyerType}` : null,
          askedSub || (asksForSubChannel(message) && fill.subChannel)
            ? `Subchannel: ${fill.subChannel || '—'}`
            : null,
          askedOutlet ? `Outlet: ${fill.outletExamples || '—'}` : null,
        ]
      : [
          askedSegment ? `Segment: ${fill.buyerType}` : null,
          askedSub || (asksForSubChannel(message) && fill.subChannel)
            ? `Subchannel: ${fill.subChannel || '—'}`
            : null,
          askedOutlet ? `Outlet: ${fill.outletExamples || '—'}` : null,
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
