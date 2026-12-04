import { prisma } from '@/lib/db';
import {
  embedOfferFillsInReply,
  sanitizeOfferFill,
  type OfferFormFill,
  type OfferProductSelectionFill,
} from '@/lib/lakuAi/offerFormFill';
import { jsonObjectEnd, stripAssistantActionJson } from '@/lib/lakuAi/stripAssistantActionJson';

function clip(value: unknown, max: number): string {
  return String(value ?? '')
    .trim()
    .slice(0, max);
}

function asStringList(value: unknown, max: number, itemMax: number): string[] {
  if (!Array.isArray(value)) {
    const one = clip(value, itemMax);
    return one ? [one] : [];
  }
  const out: string[] = [];
  for (const item of value) {
    const text = clip(item, itemMax);
    if (!text) continue;
    out.push(text);
    if (out.length >= max) break;
  }
  return out;
}

function dateOrEmpty(value: unknown): string {
  const text = clip(value, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : '';
}

type OfferDraft = {
  productNames: string[];
  variantNames: string[];
  buyerStoreName: string;
  discountType: string;
  discountValue: string;
  buyQuantity: string;
  freeQuantity: string;
  promotionApplyMode: 'from_zero' | 'after_moq';
  startDate: string;
  endDate: string;
  unlimitedEnd: boolean;
  status: 'draft' | 'active';
  notes: string;
  offerName: string;
  existingOfferId: string;
  existingStatus: '' | 'draft' | 'active' | 'expired';
};

function draftFromJson(value: unknown): OfferDraft | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (row.ready !== true) return null;
  const productNames = asStringList(row.productNames ?? row.products ?? row.productName, 8, 200);
  const discountValue = clip(row.discountValue, 16);
  const buyQuantity = clip(row.buyQuantity, 8);
  const freeQuantity = clip(row.freeQuantity, 8);
  const buyerStoreName = clip(row.buyerStoreName ?? row.buyer ?? row.storeName, 120);
  const notes = clip(row.notes, 500);
  const offerName = clip(row.offerName ?? row.name, 80);
  const discountType = clip(row.discountType, 32).toLowerCase();
  if (!productNames.length && !discountValue && !buyQuantity && !freeQuantity && !buyerStoreName && !notes && !discountType && !offerName) {
    return null;
  }
  return {
    productNames,
    variantNames: asStringList(row.variantNames ?? row.variants, 12, 80),
    buyerStoreName,
    discountType,
    discountValue,
    buyQuantity,
    freeQuantity,
    promotionApplyMode: clip(row.promotionApplyMode, 20) === 'from_zero' ? 'from_zero' : 'after_moq',
    startDate: dateOrEmpty(row.startDate),
    endDate: dateOrEmpty(row.endDate),
    unlimitedEnd: dateOrEmpty(row.endDate) ? false : row.unlimitedEnd !== false,
    status: clip(row.status, 16).toLowerCase() === 'active' ? 'active' : 'draft',
    notes,
    offerName,
    existingOfferId: '',
    existingStatus: '',
  };
}

export function parseCreateOfferFromAssistant(raw: string): OfferDraft | null {
  const text = raw.replace(/\u2014|\u2013/g, '-');
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] !== '{') continue;
    const end = jsonObjectEnd(text, index);
    if (end < 0) continue;
    const slice = text.slice(index, end);
    if (!/"createOffer"/.test(slice)) continue;
    try {
      const parsed = JSON.parse(slice) as { createOffer?: unknown };
      const input = draftFromJson(parsed.createOffer);
      if (input) return input;
    } catch {
      // keep scanning
    }
    index = end - 1;
  }
  return null;
}

export function stripCreateOfferJson(reply: string) {
  return stripAssistantActionJson(reply, ['createOffer', 'plan']);
}

const PASS_PATTERN =
  /\b(skip|pass|none|n\/a|that'?s all|thats all|that is all|just fill|fill it|no more|don'?t have|do not have|dont have|tidak punya|tidak tahu|tidak ada|ga ada|gak ada|nggak ada|lewati|kosongkan|sudah|cukup)\b/i;

export function offerFillNeedsFollowUp(
  message: string,
  history: Array<{ role: string; content: string }>,
): boolean {
  const users = [...history.filter((row) => row.role === 'user').map((row) => row.content), message].join('\n');
  if (PASS_PATTERN.test(users)) return false;
  const rest = users
    .replace(/\b(create|add|new|buat|tambah|bikin|tolong|please|offer|penawaran|diskon|discount|promo|rate|campaign)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return rest.length < 4;
}

export function offerFollowUpReply(locale: 'en' | 'id'): string {
  return locale === 'id'
    ? [
        'Penawaran ini bisa saya susun.',
        'Sebutkan produk yang sudah ada di katalog, jenis diskon (persen, nominal, atau beli X gratis Y), dan nilainya kalau Anda punya.',
        'Pembeli, tanggal, dan catatan boleh dikosongkan. Katakan lewati jika Anda tidak punya datanya.',
      ].join('\n')
    : [
        'I can set this offer up.',
        'Name a product already in your catalog, the discount type (percent, fixed amount, or buy X get Y), and the value if you have it.',
        'Buyer, dates, and notes can stay empty. Say skip if you do not have them.',
      ].join('\n');
}

export function messageEditsOffer(
  message: string,
  history: Array<{ role: string; content: string }> = [],
): boolean {
  const offerNoun = /\b(offer|penawaran|diskon|discount|rate|promo|rp\s*\d+|\d+\s*off)\b/i;
  const editVerb = /\b(edit|ubah|update|perbarui|perbaharui|sunting|change|ganti|select)\b/i;
  const offerField =
    /\b(discount|diskon|buyer|pembeli|client|klien|product|produk|start|end|date|tanggal|percent|persen|buy\s*x|gratis)\b/i;
  if (/\b(offer name|nama penawaran|nama offer)\b/i.test(message)) return true;
  if (editVerb.test(message) && offerNoun.test(message)) return true;
  const priorEdit = history.some(
    (row) =>
      (row.role === 'user' && editVerb.test(row.content) && offerNoun.test(row.content)) ||
      (row.role === 'assistant' &&
        /could not find that offer|tidak menemukan penawaran|which offer|penawaran yang cocok|more than one offer|Fill form fields|Isi kolom formulir|existing rate|sudah ada/i.test(
          row.content,
        )),
  );
  if (priorEdit && (offerNoun.test(message) || offerField.test(message))) return true;
  return false;
}

function statedOfferName(text: string): string {
  const match = text.match(/(?:offer name|nama penawaran|nama offer)\s*(?:is|adalah|:)?\s*["“']?(.+?)["”']?(?:\s*$|\s*[.\n])/i);
  return match?.[1]?.trim().slice(0, 80) || '';
}

function statedFixedAmount(text: string): string {
  const match = text.match(/(?:rp|idr|\$)\s*(\d+(?:[.,]\d+)?)|\b(\d+(?:[.,]\d+)?)\s*(?:off|rupiah)\b/i);
  return (match?.[1] || match?.[2] || '').replace(',', '.');
}

function statedProductNames(text: string): string[] {
  const match =
    text.match(/\b(?:select only|only select|ganti ke|ubah ke|change to)\s+([^\n.]+)/i) ||
    text.match(/\b(?:produk(?:nya)?|products?(?:\s+are)?|product\s+names?)\s*[:=]?\s*([^\n]+)/i);
  if (!match) return [];
  const list = match[1]
    .replace(/\b(?:durasinya|duration|tak terbatas|unlimited|no\s*end).*$/i, '')
    .trim();
  return list
    .split(/\s*(?:,|;|\+| and | dan )\s*/i)
    .map((name) =>
      name
        .replace(/^(?:and|dan)\s+/i, '')
        .replace(/\b(?:as the product|as the products|product|products|produknya|produk)\b/gi, '')
        .replace(/[.,;:]+$/g, '')
        .trim(),
    )
    .filter((name) => name.length > 1)
    .slice(0, 8);
}

function statedBuyer(text: string): string {
  const match =
    text.match(/\b(?:add|select|set|with|pakai)\s+([A-Za-z][\w'.\- ]{1,40}?)\s+as the (?:client|buyer)\b/i) ||
    text.match(/\b(?:untuk|for)\s+(?:klien|client|buyer|pembeli)\s+([A-Za-z][\w'.\- ]{1,40}?)(?:\.|,|$|\n)/i) ||
    text.match(/\b(?:client|buyer|pembeli|klien)\s*(?:is|to|ke|:)\s*([A-Za-z][\w'.\- ]{1,40})/i) ||
    text.match(/\b(?:klien|client|buyer|pembeli)\s+([A-Za-z][\w'.-]{1,40})\b/i);
  return match?.[1]?.trim().replace(/[.,;:]+$/, '') || '';
}

/** The offer name in this sentence, such as "edit the Rp700 Off to add Jane". */
function referredOfferName(message: string): string {
  const explicit = statedOfferName(message);
  if (explicit) return explicit;
  const match = message.match(
    /\b(?:edit|ubah|update|perbarui|perbaharui|sunting|change|ganti)\s+(?:the\s+)?(.+?)\s+(?:to|and|so|agar|supaya|lalu)\b/i,
  );
  if (!match) return '';
  return match[1]
    .replace(/^(?:offer|penawaran|rate|diskon|discount)\s+/i, '')
    .replace(/\s+(?:offer|penawaran|rate|diskon|discount)$/i, '')
    .trim()
    .slice(0, 80);
}

const EMPTY_OFFER_DRAFT: OfferDraft = {
  productNames: [],
  variantNames: [],
  buyerStoreName: '',
  discountType: '',
  discountValue: '',
  buyQuantity: '',
  freeQuantity: '',
  promotionApplyMode: 'after_moq',
  startDate: '',
  endDate: '',
  unlimitedEnd: true,
  status: 'draft',
  notes: '',
  offerName: '',
  existingOfferId: '',
  existingStatus: '',
};

/** Pull a percentage and buy-X-get-Y out of the user's words when the model only kept one of them. */
export function withUserOfferNumbers(draft: OfferDraft, userText: string): OfferDraft {
  const referred = referredOfferName(userText);
  const instruction = referred ? userText.replace(referred, ' ') : userText;
  const bxgy = instruction.match(/\b(?:buy|beli)\s*(\d+)\s*(?:get|gratis|dapat)\s*(\d+)\b/i);
  const percent = instruction.match(/(\d+(?:[.,]\d+)?)\s*%/);
  const fixed = statedFixedAmount(instruction);
  const buyQuantity = draft.buyQuantity || bxgy?.[1] || '';
  const freeQuantity = draft.freeQuantity || bxgy?.[2] || '';
  const discountValue = draft.discountValue || (percent ? percent[1].replace(',', '.') : '') || fixed;
  const hasBxgy = Boolean(buyQuantity) && Boolean(freeQuantity);
  const hasPrice = Boolean(discountValue);
  let discountType = draft.discountType;
  if (hasBxgy && hasPrice) discountType = 'both';
  else if (hasBxgy) discountType = 'buy_x_get_y';
  else if ((fixed && !percent) || (Number(discountValue) > 100 && discountType !== 'fixed_amount' && discountType !== 'fixed')) {
    discountType = 'fixed_amount';
  } else if (hasPrice && !discountType) discountType = 'percentage';
  const requestedProducts = statedProductNames(instruction);
  const requestedBuyer = statedBuyer(instruction);
  const unlimited = /\b(tak terbatas|tidak terbatas|tanpa batas|unlimited|no\s*end|no\s*expiry)\b/i.test(instruction);
  const offerName =
    draft.offerName ||
    statedOfferName(userText) ||
    (hasBxgy ? `Buy ${buyQuantity} Get ${freeQuantity}` : '') ||
    (hasPrice ? `${discountValue}${percent ? '%' : ''} Discount` : '');
  return {
    ...draft,
    productNames: requestedProducts.length ? requestedProducts : draft.productNames,
    buyerStoreName: requestedBuyer || draft.buyerStoreName,
    buyQuantity,
    freeQuantity,
    discountValue,
    discountType,
    offerName,
    unlimitedEnd: unlimited ? true : draft.unlimitedEnd,
    endDate: unlimited ? '' : draft.endDate,
  };
}

/** Deterministic create draft from the user message — works without model JSON in the same chat. */
export function offerDraftFromUserMessage(message: string): OfferDraft | null {
  const text = String(message ?? '').trim();
  if (!text) return null;
  const creating =
    /\b(buat(?:kan)?|bikin|tambah(?:kan)?|create|add|new)\b/i.test(text) ||
    /\b(offer|penawaran|diskon|discount|buy\s*\d+|beli\s*\d+)\b/i.test(text);
  if (!creating) return null;
  const draft = withUserOfferNumbers({ ...EMPTY_OFFER_DRAFT }, text);
  if (
    !draft.productNames.length &&
    !draft.buyQuantity &&
    !draft.freeQuantity &&
    !draft.discountValue &&
    !draft.buyerStoreName &&
    !draft.offerName
  ) {
    return null;
  }
  return draft;
}

function norm(value: string): string {
  return value.toLowerCase().replace(/\s+/g, ' ').trim();
}

function matchOne<T>(query: string, rows: T[], label: (row: T) => string): T | null {
  const q = norm(query);
  if (!q) return null;
  const exact = rows.filter((row) => norm(label(row)) === q);
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) return null;
  const partial = rows.filter((row) => {
    const name = norm(label(row));
    return name.includes(q) || q.includes(name);
  });
  return partial.length === 1 ? partial[0] : null;
}

export async function runCreateOfferFromAssistant(
  distributorId: number,
  locale: 'en' | 'id',
  draft: OfferDraft,
  userText = '',
): Promise<{ reply: string; offerFill: OfferFormFill; offerFills: OfferFormFill[] }> {
  const stated = withUserOfferNumbers(draft, userText);
  const [products, buyers] = await Promise.all([
    prisma.product.findMany({
      where: { userId: distributorId },
      select: {
        productId: true,
        name: true,
        variantOptions: { select: { id: true, variantName: true }, where: { isActive: true } },
      },
      take: 300,
      orderBy: { updatedAt: 'desc' },
    }),
    prisma.buyer.findMany({
      where: { userId: distributorId },
      select: { buyerId: true, storeName: true, owner: true },
      take: 300,
      orderBy: { updatedAt: 'desc' },
    }),
  ]);

  const productSelections: OfferProductSelectionFill[] = [];
  const unmatchedProductNames: string[] = [];
  const unmatchedVariantNames: string[] = [];
  for (const name of stated.productNames) {
    const product = matchOne(name, products, (row) => row.name);
    if (!product) {
      unmatchedProductNames.push(name);
      continue;
    }
    const variantIds: number[] = [];
    for (const variantName of stated.variantNames) {
      const variant = matchOne(variantName, product.variantOptions, (row) => row.variantName);
      if (variant) variantIds.push(variant.id);
      else if (!unmatchedVariantNames.includes(variantName)) unmatchedVariantNames.push(variantName);
    }
    productSelections.push({
      productId: product.productId,
      productName: product.name,
      variantScope: variantIds.length > 0 ? 'specific' : 'entire',
      variantOptionIds: variantIds,
    });
  }

  const buyer =
    matchOne(stated.buyerStoreName, buyers, (row) => row.storeName || '') ||
    matchOne(stated.buyerStoreName, buyers, (row) => row.owner || '');

  const type = stated.discountType;
  const hasBxgy = Boolean(stated.buyQuantity) && Boolean(stated.freeQuantity);
  const hasPrice = Boolean(stated.discountValue);
  const enableBuyXGetY =
    hasBxgy ||
    type === 'buy_x_get_y' ||
    type === 'both' ||
    type === 'bxgy' ||
    type === 'combination';
  const enablePriceDiscount =
    hasPrice ||
    type === 'percentage' ||
    type === 'fixed_amount' ||
    type === 'fixed' ||
    type === 'both' ||
    type === 'combination';
  const notes = [
    stated.notes,
    unmatchedProductNames.length
      ? locale === 'id'
        ? `Tidak ada di katalog: ${unmatchedProductNames.join(', ')}`
        : `Not in catalog: ${unmatchedProductNames.join(', ')}`
      : '',
    unmatchedVariantNames.length
      ? locale === 'id'
        ? `Varian tidak ada di produk, jadi penawaran memakai seluruh produk: ${unmatchedVariantNames.join(', ')}`
        : `Variant not on the product, so the offer covers the whole product: ${unmatchedVariantNames.join(', ')}`
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  const fill = sanitizeOfferFill({
    buyerId: buyer?.buyerId || '',
    buyerStoreName: buyer?.storeName || stated.buyerStoreName,
    productSelections,
    unmatchedProductNames,
    unmatchedVariantNames,
    enablePriceDiscount: enablePriceDiscount || !enableBuyXGetY,
    enableBuyXGetY,
    priceDiscountMode:
      type === 'fixed_amount' || type === 'fixed' || Number(stated.discountValue) > 100
        ? 'fixed_amount'
        : 'percentage',
    discountValue: enablePriceDiscount || stated.discountValue ? stated.discountValue : '',
    buyQuantity: stated.buyQuantity,
    freeQuantity: stated.freeQuantity,
    promotionApplyMode: stated.promotionApplyMode,
    startDate: stated.startDate,
    endDate: stated.endDate,
    unlimitedEnd: stated.unlimitedEnd,
    status: stated.status,
    notes,
    offerName: stated.offerName,
    existingOfferId: stated.existingOfferId,
    existingOfferStatus: stated.existingStatus,
  });

  const productLabel = fill.productSelections.map((row) => row.productName).join(', ');
  const editing = Boolean(fill.existingOfferId);
  const priceLabel =
    fill.enablePriceDiscount && fill.discountValue
      ? `${fill.discountValue}${fill.priceDiscountMode === 'percentage' ? '%' : ''}`
      : '';
  const bxgyLabel =
    fill.enableBuyXGetY && (fill.buyQuantity || fill.freeQuantity)
      ? `Buy ${fill.buyQuantity || '—'} get ${fill.freeQuantity || '—'}`
      : '';
  const discountLabel = [priceLabel, bxgyLabel].filter(Boolean).join(' + ');
  const named = fill.offerName || productLabel || fill.buyerStoreName;
  const intro =
    locale === 'id'
      ? editing
        ? `${named || 'Penawaran ini'} sudah ada. Cek perubahannya, lalu pilih Isi kolom formulir dan simpan.`
        : 'Penawaran ini sudah saya susun. Cek detailnya, lalu masukkan ke formulir.'
      : editing
        ? `${named || 'This offer'} is the existing rate. Check the changes, then use Fill form fields and save.`
        : 'This offer is ready. Check the details, then add them to the form.';
  const lines =
    locale === 'id'
      ? [
          intro,
          fill.offerName ? `Nama: ${fill.offerName}` : null,
          productLabel ? `Produk: ${productLabel}` : null,
          unmatchedProductNames.length ? `Tidak ada di katalog, kolom produk dikosongkan: ${unmatchedProductNames.join(', ')}` : null,
          discountLabel ? `Diskon: ${discountLabel}` : null,
          fill.buyerStoreName ? `Pembeli: ${fill.buyerStoreName}` : null,
          'Kolom yang kosong tetap kosong. Pilih Isi kolom formulir, lalu simpan di penawaran.',
        ]
      : [
          intro,
          fill.offerName ? `Name: ${fill.offerName}` : null,
          productLabel ? `Products: ${productLabel}` : null,
          unmatchedProductNames.length ? `Not in the catalog, so the product field stays empty: ${unmatchedProductNames.join(', ')}` : null,
          discountLabel ? `Discount: ${discountLabel}` : null,
          fill.buyerStoreName ? `Buyer: ${fill.buyerStoreName}` : null,
          'Empty fields stay empty. Use Fill form fields, then save the offer.',
        ];
  const reply = embedOfferFillsInReply(lines.filter(Boolean).join('\n'), [fill]);
  return { reply, offerFill: fill, offerFills: [fill] };
}

export type LocatedOffer = {
  id: string;
  name: string;
  status: '' | 'draft' | 'active' | 'expired';
  productNames: string[];
  buyerStoreName: string;
  discountType: string;
  discountValue: string;
  buyQuantity: string;
  freeQuantity: string;
  label: string;
};

function offerStatus(value: string): LocatedOffer['status'] {
  if (value === 'active' || value === 'expired' || value === 'draft') return value;
  return '';
}

export async function locateCatalogOffer(
  distributorId: number,
  message: string,
): Promise<{ hit: LocatedOffer | null; choices: string[] }> {
  const rows = await prisma.offer.findMany({
    where: { userId: distributorId },
    select: {
      id: true,
      offerId: true,
      name: true,
      groupId: true,
      status: true,
      discountType: true,
      discountValue: true,
      buyQuantity: true,
      freeQuantity: true,
      notes: true,
      buyer: { select: { storeName: true, owner: true } },
      product: { select: { name: true } },
    },
    take: 200,
    orderBy: { updatedAt: 'desc' },
  });
  const groups = new Map<string, typeof rows>();
  for (const row of rows) {
    const key = row.groupId || row.id;
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }
  const located: LocatedOffer[] = Array.from(groups.values()).map((group) => {
    const seed = group[0];
    const productNames = Array.from(new Set(group.map((row) => row.product?.name?.trim() || '').filter(Boolean)));
    const buyerStoreName = seed.buyer?.storeName || seed.buyer?.owner || '';
    const discountValue = String(seed.discountValue ?? '');
    const name = seed.name?.trim() || '';
    const label = [name, productNames.join(', '), buyerStoreName, discountValue && `${discountValue}${seed.discountType === 'percentage' ? '%' : ''}`]
      .filter(Boolean)
      .join(' · ');
    return {
      id: seed.id,
      name,
      status: offerStatus(seed.status),
      productNames,
      buyerStoreName,
      discountType: seed.discountType,
      discountValue,
      buyQuantity: seed.buyQuantity != null ? String(seed.buyQuantity) : '',
      freeQuantity: seed.freeQuantity != null ? String(seed.freeQuantity) : '',
      label: label || seed.offerId,
    };
  });
  const referred = referredOfferName(message);
  if (referred) {
    const named = located.filter((row) => offerNameCovers(row.name, referred));
    if (named.length === 1) return { hit: named[0], choices: [] };
    if (named.length > 1) return { hit: null, choices: named.slice(0, 5).map((row) => row.label) };
    return { hit: null, choices: [] };
  }

  const amounts = Array.from(message.matchAll(/(?:rp|idr|\$)?\s*(\d+(?:[.,]\d+)?)/gi))
    .map((match) => Number((match[1] || '').replace(',', '.')))
    .filter((value) => Number.isFinite(value) && value > 0);
  const scored = located
    .map((row) => {
      const value = Number(row.discountValue);
      const score = value > 0 && amounts.some((amount) => Math.abs(amount - value) < 0.001) ? 8 : 0;
      return { row, score };
    })
    .filter((item) => item.score >= 8)
    .sort((a, b) => b.score - a.score);
  if (scored.length === 1 || (scored.length > 1 && scored[0].score > scored[1].score)) {
    return { hit: scored[0].row, choices: [] };
  }
  if (scored.length > 1) return { hit: null, choices: scored.slice(0, 5).map((item) => item.row.label) };
  return { hit: null, choices: [] };
}

function offerNameCovers(offerName: string, query: string): boolean {
  const offer = norm(offerName);
  const q = norm(query);
  if (!offer || q.length < 2) return false;
  if (offer === q || offer.startsWith(`${q} `) || ` ${offer} `.includes(` ${q} `)) return true;
  const tokens = q.split(' ').filter((token) => token.length >= 3 || /\d/.test(token));
  return tokens.length > 0 && tokens.every((token) => new RegExp(`(?:^| )${token}(?: |$)`).test(offer));
}

export function seedOfferDraft(draft: OfferDraft | null, hit: LocatedOffer): OfferDraft {
  const base: OfferDraft = draft ?? {
    productNames: [],
    variantNames: [],
    buyerStoreName: '',
    discountType: '',
    discountValue: '',
    buyQuantity: '',
    freeQuantity: '',
    promotionApplyMode: 'after_moq',
    startDate: '',
    endDate: '',
    unlimitedEnd: true,
    status: 'draft',
    notes: '',
    offerName: '',
    existingOfferId: '',
    existingStatus: '',
  };
  return {
    ...base,
    offerName: hit.name,
    productNames: hit.productNames,
    variantNames: [],
    buyerStoreName: hit.buyerStoreName,
    discountType: hit.discountType,
    discountValue: hit.discountValue,
    buyQuantity: hit.buyQuantity,
    freeQuantity: hit.freeQuantity,
    notes: '',
    existingOfferId: hit.id,
    existingStatus: hit.status,
    status: hit.status === 'active' ? 'active' : base.status === 'active' ? 'active' : 'draft',
  };
}

export function editOfferMissReply(locale: 'en' | 'id', reason: 'none' | 'many', choices: string[]): string {
  if (locale === 'id') {
    if (reason === 'many') {
      return `Ada lebih dari satu penawaran yang cocok: ${choices.join('; ')}. Sebutkan produk dan pembelinya.`;
    }
    return 'Saya tidak menemukan penawaran itu. Sebutkan produk dan pembeli yang ada di daftar penawaran.';
  }
  if (reason === 'many') {
    return `More than one offer matches: ${choices.join('; ')}. Name the product and the buyer.`;
  }
  return 'I could not find that offer. Name the product and buyer from the offer list.';
}
