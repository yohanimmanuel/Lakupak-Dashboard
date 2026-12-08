import { chatWithOpenRouter } from '@/lib/automations/openrouter';
import { prisma } from '@/lib/db';
import { canonicalizeCategory, getAvailableCategories, getCategoryByValue } from '@/utils/categoryUtils';
import { segmentPriceKey } from '@/utils/priceAnchorUtils';
import {
  embedProductFillsInReply,
  productFillFromJson,
  type ProductCombinationFill,
  type ProductFormFill,
  type ProductVariantFill,
} from '@/lib/lakuAi/productFormFill';
import { jsonObjectEnd, stripAssistantActionJson } from '@/lib/lakuAi/stripAssistantActionJson';

const PRICE_UNITS = new Set(['Pieces', 'Boxes', 'Cartons']);

function unitOrPieces(value: string): string {
  const match = ['Pieces', 'Boxes', 'Cartons'].find((unit) => unit.toLowerCase() === value.trim().toLowerCase());
  return match && PRICE_UNITS.has(match) ? match : 'Pieces';
}

function cartesian(variants: ProductVariantFill[]): Record<string, string>[] {
  let rows: Record<string, string>[] = [{}];
  for (const variant of variants) {
    const next: Record<string, string>[] = [];
    for (const row of rows) {
      for (const option of variant.options) {
        next.push({ ...row, [variant.variantType]: option });
        if (next.length >= 40) return next;
      }
    }
    rows = next;
  }
  return rows.filter((row) => Object.keys(row).length > 0).slice(0, 40);
}

function withCombinations(fill: ProductFormFill): ProductFormFill {
  const category = getCategoryByValue(fill.productType);
  const productType = category?.value || (canonicalizeCategory(fill.productType) && getCategoryByValue(canonicalizeCategory(fill.productType))?.value) || fill.productType;
  let variants = fill.variants;
  let combinations = fill.combinations;
  if (variants.length > 0 && combinations.length === 0) {
    combinations = cartesian(variants).map((attributes) => ({
      attributes,
      sku: '',
      purchasePrice: '',
      sellingPrice: '',
      segmentPrices: {},
      moq: '',
      stockQuantity: '',
      lowStockThreshold: '',
    }));
  }
  if (combinations.length > 0 && variants.length === 0) {
    const grouped = new Map<string, string[]>();
    for (const row of combinations) {
      for (const [type, option] of Object.entries(row.attributes)) {
        const list = grouped.get(type) ?? [];
        if (!list.some((item) => item.toLowerCase() === option.toLowerCase())) list.push(option);
        grouped.set(type, list);
      }
    }
    variants = Array.from(grouped.entries()).map(([variantType, options]) => ({ variantType, options }));
  }
  return {
    ...fill,
    productType: productType || '',
    sellingPriceUnit: unitOrPieces(fill.sellingPriceUnit),
    purchasePriceUnit: unitOrPieces(fill.purchasePriceUnit),
    variants,
    combinations,
  };
}

function quotedField(text: string, key: string): string {
  const match = text.match(new RegExp(`"${key}"\\s*:\\s*"((?:\\\\.|[^"\\\\])*)"`));
  if (!match?.[1]) return '';
  return match[1].replace(/\\"/g, '"').replace(/\\n/g, '\n').trim();
}

function salvageCreateProductFromAssistant(raw: string): ProductFormFill | null {
  if (!/"createProduct"/.test(raw)) return null;
  const name = quotedField(raw, 'name');
  if (!name) return null;
  const variantNames = Array.from(
    raw.matchAll(/"variantName"\s*:\s*"((?:\\.|[^"\\])*)"/g),
    (match) => match[1]?.replace(/\\"/g, '"').trim() ?? '',
  ).filter((value) => value.length >= 2);
  const optionLists = Array.from(
    raw.matchAll(/"options"\s*:\s*\[([^\]]*)\]/g),
    (match) =>
      Array.from(match[1].matchAll(/"((?:\\.|[^"\\])*)"/g), (inner) => inner[1]?.replace(/\\"/g, '"').trim() ?? '').filter(
        Boolean,
      ),
  ).flat();
  const options = Array.from(new Set([...variantNames, ...optionLists].filter(Boolean)));
  const fill = productFillFromJson({
    ready: true,
    name,
    productType: quotedField(raw, 'productType'),
    brand: quotedField(raw, 'brand'),
    supplier: quotedField(raw, 'supplier'),
    itemCategory: quotedField(raw, 'itemCategory') || quotedField(raw, 'catalogName'),
    description: quotedField(raw, 'description'),
    variants: options.length ? [{ variantType: quotedField(raw, 'variantType') || 'Flavor', options }] : [],
    stockLevels: [],
    combinations: [],
    segmentPrices: {},
    status: 'Draft',
  });
  return fill ? withCombinations(fill) : null;
}

export function parseCreateProductFromAssistant(raw: string): ProductFormFill | null {
  const text = raw.replace(/\u2014|\u2013/g, '-');
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] !== '{') continue;
    const end = jsonObjectEnd(text, index);
    if (end < 0) continue;
    const slice = text.slice(index, end);
    if (!/"createProduct"/.test(slice)) continue;
    try {
      const parsed = JSON.parse(slice) as { createProduct?: unknown };
      const input = productFillFromJson(parsed.createProduct);
      if (input) return withCombinations(input);
    } catch {
      // keep scanning
    }
    index = end - 1;
  }
  return salvageCreateProductFromAssistant(text);
}

export function stripCreateProductJson(reply: string) {
  return stripAssistantActionJson(reply, ['createProduct', 'plan']);
}

const PASS_PATTERN =
  /\b(skip|pass|none|n\/a|that'?s all|thats all|that is all|just fill|fill it|no more|don'?t have|do not have|dont have|tidak punya|tidak tahu|tidak ada|ga ada|gak ada|nggak ada|ngga|lewati|kosongkan|sudah|cukup|tanpa varian|no variant|without variants?)\b/i;

function userBlob(message: string, history: Array<{ role: string; content: string }>): string {
  return [...history.filter((row) => row.role === 'user').map((row) => row.content), message].join('\n');
}

function variantOptionNames(fill: ProductFormFill): string[] {
  const fromVariants = fill.variants.flatMap((variant) => variant.options);
  const fromCombos = fill.combinations.flatMap((row) => Object.values(row.attributes));
  return [...fromVariants, ...fromCombos];
}

function userDeclined(text: string, label: RegExp): boolean {
  return (
    new RegExp(
      `\\b(skip|leave|blank|empty|jangan isi|lewati|kosongkan|without|no)\\b[\\s\\S]{0,30}${label.source}|${label.source}[\\s\\S]{0,30}\\b(skip|blank|empty|kosong|jangan)\\b`,
      'i',
    ).test(text)
  );
}

function firstJsonObject(text: string): unknown {
  const start = text.indexOf('{');
  if (start < 0) return null;
  const end = jsonObjectEnd(text, start);
  if (end < 0) return null;
  try {
    return JSON.parse(text.slice(start, end));
  } catch {
    return null;
  }
}

/**
 * Fills description, supplier, brand, category, item category, and public variants
 * when the user did not provide them. Values they already typed are kept.
 */
export async function enrichProductFill(
  fill: ProductFormFill,
  locale: 'en' | 'id',
  userText: string,
): Promise<ProductFormFill> {
  const skipDescription = userDeclined(userText, /description|deskripsi/);
  const skipSupplier = userDeclined(userText, /supplier|pemasok/);
  const skipBrand = userDeclined(userText, /brand|merek/);
  const skipCategory = userDeclined(userText, /category|kategori/);
  const skipVariants = userDeclined(userText, /variant|varian/);
  const needsLookup =
    (!fill.description && !skipDescription) ||
    (!fill.supplier && !skipSupplier) ||
    (!fill.brand && !skipBrand) ||
    (!fill.productType && !skipCategory) ||
    (!fill.itemCategory && !skipDescription) ||
    (fill.variants.length === 0 && !skipVariants);
  if (!needsLookup) return fill;

  const categories = getAvailableCategories().map((category) => category.value).join('; ');
  try {
    const result = await chatWithOpenRouter({
      temperature: 0.2,
      maxTokens: 1400,
      webSearch: true,
      reasoning: false,
      messages: [
        {
          role: 'system',
          content: [
            'Look up this consumer product and return one JSON object only.',
            'Prefill public facts the distributor may not know: description, brand, supplier (the manufacturer or brand owner), itemCategory, productType, and common variants.',
            'description is 2 to 4 factual sentences in ' + (locale === 'id' ? 'Indonesian' : 'English') + '. No prices.',
            'productType must be one of: ' + categories + '.',
            'variants is an array of {variantType, options}. Use the common public options. Do not invent prices, SKU, or stock.',
            'halalCertified and bpomApproved are true only when a public source clearly says so, otherwise false.',
            'If you cannot find a field, use an empty string or an empty array.',
          ].join(' '),
        },
        {
          role: 'user',
          content: `Product name: ${fill.name}`,
        },
      ],
    });
    const parsed = firstJsonObject(String(result.content ?? ''));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return fill;
    const row = parsed as Record<string, unknown>;
    const lookedUp = productFillFromJson({ ...row, ready: true, name: fill.name });
    if (!lookedUp) return fill;
    const variants = fill.variants.length > 0 || skipVariants ? fill.variants : lookedUp.variants;
    const combinations = fill.combinations.length > 0 || fill.variants.length > 0 || skipVariants
      ? fill.combinations
      : lookedUp.combinations;
    return withCombinations({
      ...fill,
      description: fill.description || (skipDescription ? '' : lookedUp.description),
      brand: fill.brand || (skipBrand ? '' : lookedUp.brand),
      supplier: fill.supplier || (skipSupplier ? '' : lookedUp.supplier),
      productType: fill.productType || (skipCategory ? '' : lookedUp.productType),
      itemCategory: fill.itemCategory || lookedUp.itemCategory || lookedUp.brand,
      halalCertified: /\bhalal\b/i.test(userText) ? fill.halalCertified : lookedUp.halalCertified,
      bpomApproved: /\bbpom\b/i.test(userText) ? fill.bpomApproved : lookedUp.bpomApproved,
      variants,
      combinations,
    });
  } catch {
    return fill;
  }
}

function compactName(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Keep a supplier only when it matches one the distributor already has. Never creates a supplier. */
export async function matchProductSupplier(distributorId: number, fill: ProductFormFill): Promise<ProductFormFill> {
  const candidate = fill.supplier.trim();
  if (!candidate) return { ...fill, supplier: '' };
  const rows = await prisma.supplier.findMany({
    where: { userId: distributorId },
    select: { name: true },
    take: 1000,
  });
  const names = rows.map((row) => row.name.trim()).filter(Boolean);
  const query = compactName(candidate);
  const exact = names.filter((name) => compactName(name) === query);
  if (exact.length === 1) return { ...fill, supplier: exact[0] };
  if (exact.length > 1) return { ...fill, supplier: '' };
  const partial = names.filter((name) => {
    const current = compactName(name);
    return current.includes(query) || query.includes(current);
  });
  return { ...fill, supplier: partial.length === 1 ? partial[0] : '' };
}

function userNamedSegment(text: string, label: string): boolean {
  const key = segmentPriceKey(label);
  if (!key) return false;
  const lower = text.toLowerCase();
  if (lower.includes(key)) return true;
  const last = key.split(' ').pop() ?? '';
  return last.length >= 2 && new RegExp(`\\b${last}\\b`, 'i').test(text);
}

function textHasNumber(text: string, value: string): boolean {
  const digits = value.replace(/\D/g, '');
  if (!digits) return false;
  return new RegExp(`(?<!\\d)${digits}(?!\\d)`).test(text);
}

function userDeclinedMoq(text: string): boolean {
  return /\bmoq\b[\s\S]{0,40}\b(tidak ada|nggak ada|ngga ada|ga ada|gak ada|none|no|kosong|skip|lewati)\b|\b(tidak ada|nggak ada|ga ada|gak ada|none|no)\b[\s\S]{0,24}\bmoq\b/i.test(
    text,
  );
}

/** Drop SKUs and prices the user never typed, so a chat summary cannot invent them. */
export function keepStatedProductNumbers(fill: ProductFormFill, userText: string): ProductFormFill {
  const text = userText.toLowerCase();
  const noMoq = userDeclinedMoq(userText);
  return {
    ...fill,
    stockLevels: fill.stockLevels.filter(
      (level) => text.includes(level.name.toLowerCase()) && textHasNumber(userText, level.piecesPerUnit),
    ),
    combinations: fill.combinations.map((row) => ({
      ...row,
      sku: row.sku && text.includes(row.sku.toLowerCase()) ? row.sku : '',
      purchasePrice: textHasNumber(userText, row.purchasePrice) ? row.purchasePrice : '',
      sellingPrice: textHasNumber(userText, row.sellingPrice) ? row.sellingPrice : '',
      moq: noMoq || !textHasNumber(userText, row.moq) ? '' : row.moq,
      stockQuantity: textHasNumber(userText, row.stockQuantity) ? row.stockQuantity : '',
      lowStockThreshold: textHasNumber(userText, row.lowStockThreshold) ? row.lowStockThreshold : '',
      segmentPrices: Object.fromEntries(
        Object.entries(row.segmentPrices).filter(
          ([label, price]) => textHasNumber(userText, price) && userNamedSegment(userText, label),
        ),
      ),
    })),
  };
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

/** Point segment prices at the distributor's existing market segments. Never creates a segment. */
export async function matchProductSegments(distributorId: number, fill: ProductFormFill): Promise<ProductFormFill> {
  const rows = await prisma.marketSegmentDirectory.findMany({
    where: { userId: distributorId },
    select: { mainChannel: true },
    take: 200,
  });
  const channels = Array.from(new Set(rows.map((row) => row.mainChannel.trim()).filter(Boolean)));
  if (!channels.length) return fill;
  return {
    ...fill,
    combinations: fill.combinations.map((row) => {
      const prices: Record<string, string> = {};
      for (const [label, price] of Object.entries(row.segmentPrices)) {
        const matched = matchChannel(label, channels);
        if (!matched) continue;
        prices[matched] = price;
      }
      return { ...row, segmentPrices: prices };
    }),
  };
}

export function messageEditsProduct(message: string): boolean {
  return /\b(edit|ubah|update|perbarui|perbaharui|sunting|change|ganti)\b/i.test(message) && /\b(produk|product)\b/i.test(message);
}

function historyMentionsProductFill(history: Array<{ role: string; content: string }>): boolean {
  return history.some((row) => {
    if (row.role === 'user') {
      return (
        /\b(produk|product)\b/i.test(row.content) &&
        /\b(buat|buatkan|tambah|bikin|create|add|new|edit|ubah|update|perbarui|change|ganti)\b/i.test(row.content)
      );
    }
    return /Fill form fields|Isi kolom formulir|already in the catalog|sudah ada di katalog/i.test(row.content);
  });
}

export function messageNeedsProductFill(
  message: string,
  history: Array<{ role: string; content: string }>,
): boolean {
  if (messageEditsProduct(message)) return true;
  const users = userBlob(message, history);
  const aboutProduct = /\b(produk|product)\b/i.test(users) && /\b(buat|buatkan|tambah|bikin|create|add|new)\b/i.test(users);
  const fillingNow = /\b(carton|karton|box|dus|segment|harga|price|moq|qty|stok|stock|varian|variant)\b/i.test(
    message,
  );
  if (aboutProduct && fillingNow) return true;
  // Keep create/update follow-ups on the product fill instead of a prose-only reply.
  return historyMentionsProductFill(history) && fillingNow;
}

function fillMissesAskedDetails(fill: ProductFormFill, message: string): boolean {
  if (/\b(carton|karton|box|dus)\b/i.test(message) && fill.stockLevels.length === 0) return true;
  if (/\b(segment)\b/i.test(message) && !fill.combinations.some((row) => Object.keys(row.segmentPrices).length > 0)) {
    return true;
  }
  if (/\b(qty|stok|stock)\b/i.test(message) && !fill.combinations.some((row) => row.stockQuantity.trim())) return true;
  return false;
}

function mergeProductFills(base: ProductFormFill, extra: ProductFormFill): ProductFormFill {
  const extraHasNumbers = extra.combinations.some(
    (row) =>
      row.stockQuantity ||
      row.sellingPrice ||
      row.purchasePrice ||
      row.moq ||
      Object.keys(row.segmentPrices).length > 0,
  );
  return withCombinations({
    ...base,
    name: base.name || extra.name,
    description: base.description || extra.description,
    productType: base.productType || extra.productType,
    brand: base.brand || extra.brand,
    supplier: base.supplier || extra.supplier,
    itemCategory: base.itemCategory || extra.itemCategory,
    variants: base.variants.length ? base.variants : extra.variants,
    combinations: extraHasNumbers ? extra.combinations : base.combinations,
    stockLevels: extra.stockLevels.length ? extra.stockLevels : base.stockLevels,
  });
}

/** When the chat answers in prose, pull a form fill out of the conversation so the button still appears. */
export async function recoverProductFillFromConversation(
  locale: 'en' | 'id',
  history: Array<{ role: string; content: string }>,
  message: string,
): Promise<ProductFormFill | null> {
  const transcript = [...history, { role: 'user', content: message }]
    .map((row) => `${row.role}: ${row.content}`)
    .join('\n')
    .slice(0, 12000);
  try {
    const result = await chatWithOpenRouter({
      temperature: 0,
      maxTokens: 1800,
      reasoning: false,
      messages: [
        {
          role: 'system',
          content: [
            'Extract one JSON object only: {"createProduct":{...}}.',
            'ready must be true. Use the product name and variants already established in the conversation.',
            'Copy only numbers and names the user typed. Never invent SKU, purchase price, selling price, stock, or margin.',
            'stockLevels lists packages besides pieces. Cartons with 15 bottles each is {"name":"Cartons","piecesPerUnit":"15"}.',
            'Each combination needs attributes for its variant, plus segmentPrices when the user gave a price per segment, for example {"Retail GT":"9000","Retail MT":"9500"}.',
            'Leave sellingPrice empty when every price belongs to a segment. Leave moq empty when the user said there is no MOQ.',
            'stockQuantity is the piece quantity they gave. Apply it to each variant they named, or to all variants when they gave one quantity for the product.',
            'status is Draft. Do not add fields they did not mention.',
          ].join(' '),
        },
        { role: 'user', content: transcript },
      ],
    });
    return parseCreateProductFromAssistant(String(result.content ?? ''));
  } catch {
    return null;
  }
}

export type ResolvedProduct =
  | { kind: 'fill'; fill: ProductFormFill }
  | { kind: 'edit-miss'; reason: 'none' | 'many'; choices: string[] };

function editQuery(message: string): string {
  const firstLine = (message.split('\n')[0] ?? message).replace(/^\s*\d+\.\s*/, '');
  return firstLine
    .replace(/\b(edit|ubah|update|perbarui|perbaharui|sunting|produk|product|tolong|please|saya|the|this|ini)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function nameTokens(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((token) => token.length >= 2);
}

function coversName(name: string, query: string): boolean {
  const wanted = nameTokens(query);
  if (!wanted.length) return false;
  const have = new Set(nameTokens(name));
  return wanted.every((token) => have.has(token));
}

type CatalogProductHit = { productId: string; name: string; status: string };

function pickCatalogProduct(query: string, rows: CatalogProductHit[]): { hit: CatalogProductHit | null; choices: string[] } {
  const q = query.trim();
  if (!q) return { hit: null, choices: [] };
  const exact = rows.filter((row) => compactName(row.name) === compactName(q) || row.productId.toLowerCase() === q.toLowerCase());
  if (exact.length === 1) return { hit: exact[0], choices: [] };
  if (exact.length > 1) return { hit: null, choices: exact.map((row) => row.name) };
  const covered = rows.filter((row) => coversName(row.name, q));
  if (covered.length === 1) return { hit: covered[0], choices: [] };
  if (covered.length > 1) return { hit: null, choices: covered.slice(0, 5).map((row) => row.name) };
  return { hit: null, choices: [] };
}

async function locateCatalogProduct(
  distributorId: number,
  message: string,
  fillName: string,
): Promise<{ hit: CatalogProductHit | null; choices: string[] }> {
  const queries = Array.from(new Set([editQuery(message), fillName.trim()].filter((query) => query.length >= 2)));
  let choices: string[] = [];
  for (const query of queries) {
    const words = nameTokens(query).slice(0, 4);
    if (!words.length) continue;
    const rows = await prisma.product.findMany({
      where: {
        userId: distributorId,
        OR: words.map((word) => ({ name: { contains: word, mode: 'insensitive' as const } })),
      },
      select: { productId: true, name: true, status: true },
      take: 50,
      orderBy: { updatedAt: 'desc' },
    });
    const picked = pickCatalogProduct(query, rows);
    if (picked.hit) return picked;
    if (picked.choices.length) choices = picked.choices;
  }
  return { hit: null, choices };
}

export function editProductMissReply(locale: 'en' | 'id', reason: 'none' | 'many', choices: string[]): string {
  if (locale === 'id') {
    if (reason === 'many') {
      return `Ada lebih dari satu produk yang cocok: ${choices.join(', ')}. Sebutkan nama yang tepat.`;
    }
    return 'Saya tidak menemukan produk itu di katalog. Sebutkan nama yang ada di daftar produk.';
  }
  if (reason === 'many') {
    return `More than one product matches: ${choices.join(', ')}. Name the exact one.`;
  }
  return 'I could not find that product in the catalog. Use the name from the product list.';
}

export async function resolveDescribedProduct(
  distributorId: number,
  locale: 'en' | 'id',
  history: Array<{ role: string; content: string }>,
  message: string,
  parsed: ProductFormFill | null,
): Promise<ResolvedProduct | null> {
  let fill = parsed;
  const userText = userBlob(message, history);
  if (messageNeedsProductFill(message, history) && (!fill || fillMissesAskedDetails(fill, message))) {
    const recovered = await recoverProductFillFromConversation(locale, history, message);
    if (recovered) fill = fill ? mergeProductFills(fill, recovered) : recovered;
  }
  const editing = messageEditsProduct(message);
  if (!fill && !editing) return null;
  const stated = fill ? keepStatedProductNumbers(fill, userText) : null;
  const enriched = stated ? await enrichProductFill(stated, locale, userText) : null;
  const supplied = enriched ? await matchProductSupplier(distributorId, enriched) : null;
  const priced = supplied ? await matchProductSegments(distributorId, supplied) : null;
  if (!editing) {
    return priced ? { kind: 'fill', fill: { ...priced, existingProductCode: '', existingStatus: '' } } : null;
  }
  const located = await locateCatalogProduct(distributorId, message, priced?.name ?? '');
  if (!located.hit) {
    return { kind: 'edit-miss', reason: located.choices.length ? 'many' : 'none', choices: located.choices };
  }
  const base = priced ?? {
    name: located.hit.name,
    description: '',
    productType: '',
    brand: '',
    supplier: '',
    itemCategory: '',
    status: 'Draft' as const,
    existingProductCode: '',
    existingStatus: '' as const,
    halalCertified: false,
    bpomApproved: false,
    originalProduct: true,
    returnPolicyDays: '',
    sellingPriceUnit: 'Pieces',
    purchasePriceUnit: 'Pieces',
    stockLevels: [],
    variants: [],
    combinations: [],
  };
  return {
    kind: 'fill',
    fill: {
      ...base,
      name: located.hit.name,
      existingProductCode: located.hit.productId,
      existingStatus: located.hit.status === 'Published' ? 'Published' : 'Draft',
    },
  };
}

/** Public variants stay proposals until the user names them, accepts them, or skips variants. */
export function productVariantsConfirmed(
  message: string,
  history: Array<{ role: string; content: string }>,
  fill: ProductFormFill,
): boolean {
  const names = variantOptionNames(fill);
  if (names.length === 0) return true;
  const users = userBlob(message, history);
  if (/\b(that'?s all|thats all|that is all|just fill|fill it|sudah|cukup|use those|use these|those variants|these variants|pakai itu|pakai yang itu|varian itu|pakai varian)\b/i.test(message)) {
    return true;
  }
  if (PASS_PATTERN.test(users) && /\b(variant|varian)\b/i.test(users)) return true;
  const lower = users.toLowerCase();
  return names.some((name) => name.trim().length >= 2 && lower.includes(name.trim().toLowerCase()));
}

/** A bare "create this product" still needs one follow-up before the form is filled. */
export function productFillNeedsFollowUp(
  message: string,
  history: Array<{ role: string; content: string }>,
  fill: ProductFormFill,
): boolean {
  if (PASS_PATTERN.test(userBlob(message, history))) return false;
  const users = userBlob(message, history);
  const withoutName = users.replace(new RegExp(fill.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig'), ' ');
  const rest = withoutName
    .replace(/\b(create|add|new|buat|tambah|bikin|tolong|please|produk|product|a|an|the|ini|itu)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return rest.length < 8;
}

export function productFollowUpReply(locale: 'en' | 'id', fill: ProductFormFill, reason: 'bare' | 'variants'): string {
  const proposed = variantOptionNames(fill);
  const unique = Array.from(new Set(proposed.map((name) => name.trim()).filter(Boolean)));
  if (locale === 'id') {
    if (reason === 'variants' && unique.length) {
      return [
        `Saya menemukan varian publik untuk ${fill.name}: ${unique.join(', ')}.`,
        'Pakai daftar itu, sebutkan varian Anda sendiri, atau katakan lewati jika produk ini tidak punya varian.',
        'Varian yang Anda sebut tetap dipakai walaupun tidak ada di daftar publik.',
        'Harga, stok, supplier, dan kolom lain boleh dikosongkan. Katakan saja jika Anda tidak punya angkanya.',
      ].join('\n');
    }
    return [
      `${fill.name} bisa saya siapkan.`,
      'Kalau Anda punya, sebutkan kategori, merek, varian, harga beli, harga jual, stok, atau supplier.',
      'Tidak wajib. Kalau tidak punya, katakan lewati dan saya siapkan formulir dengan kolom itu kosong.',
    ].join('\n');
  }
  if (reason === 'variants' && unique.length) {
    return [
      `I found these public variants for ${fill.name}: ${unique.join(', ')}.`,
      'Use that list, name your own variants, or say skip if this product has no variants.',
      'A variant you name is kept even when it is not on the public list.',
      'Price, stock, supplier, and the other fields can stay empty. Say so if you do not have them.',
    ].join('\n');
  }
  return [
    `I can set up ${fill.name}.`,
    'If you have them, add category, brand, variants, purchase price, selling price, stock, or supplier.',
    'None of those are required. Say skip and I will prepare the form with the rest left blank.',
  ].join('\n');
}

function line(label: string, value: string): string | null {
  const text = value.trim();
  if (!text) return null;
  return `${label}: ${text}`;
}

export function runCreateProductFromAssistant(
  locale: 'en' | 'id',
  fill: ProductFormFill,
): { reply: string; productFill: ProductFormFill; productFills: ProductFormFill[] } {
  const variantSummary = fill.variants
    .map((variant) => `${variant.variantType}: ${variant.options.join(', ')}`)
    .join('; ');
  const packageSummary = fill.stockLevels.map((level) => `${level.name} (${level.piecesPerUnit} pcs)`).join(', ');
  const segmentSummary = fill.combinations
    .map((row) => {
      const who = Object.values(row.attributes).join(' ') || row.sku;
      const prices = Object.entries(row.segmentPrices)
        .map(([label, price]) => `${label} ${price}`)
        .join(', ');
      if (!prices) return '';
      return who ? `${who}: ${prices}` : prices;
    })
    .filter(Boolean)
    .join('; ');
  const stockValues = Array.from(new Set(fill.combinations.map((row) => row.stockQuantity.trim()).filter(Boolean)));
  const priced = fill.combinations.filter((row) => row.sellingPrice || row.purchasePrice).length;
  const hasNumbers = Boolean(packageSummary || segmentSummary || stockValues.length || priced);
  const editing = Boolean(fill.existingProductCode);
  const published = fill.existingStatus === 'Published';
  const intro =
    locale === 'id'
      ? editing
        ? published
          ? `${fill.name} sudah ada di katalog dan masih tayang. Pilih Isi kolom formulir, unpublish dulu, lalu Simpan.`
          : `${fill.name} sudah ada di katalog. Pilih Isi kolom formulir untuk memasukkan perubahan, lalu Simpan.`
        : `${fill.name} sudah saya susun. Cek rinciannya, lalu masukkan ke formulir.`
      : editing
        ? published
          ? `${fill.name} is already in the catalog and still published. Use Fill form fields, unpublish it first, then Save.`
          : `${fill.name} is already in the catalog. Use Fill form fields to apply the changes, then Save.`
        : `${fill.name} is ready. Check the details, then add them to the form.`;
  const lines =
    locale === 'id'
      ? [
          intro,
          line('Nama', fill.name),
          line('Kategori', fill.productType),
          line('Merek', fill.brand),
          line('Supplier', fill.supplier),
          line('Varian', variantSummary),
          packageSummary ? `Kemasan: ${packageSummary}` : null,
          segmentSummary ? `Harga segmen: ${segmentSummary}` : null,
          stockValues.length ? `Stok: ${stockValues.join(', ')}` : null,
          fill.description ? 'Deskripsi dan merek diisi dari informasi produk publik. Anda bisa mengubahnya sebelum simpan.' : null,
          fill.supplier
            ? null
            : 'Supplier dikosongkan karena tidak cocok dengan supplier yang sudah ada. Tidak ada supplier baru yang dibuat.',
          priced ? `Harga beli atau harga jual terisi pada ${priced} varian.` : null,
          hasNumbers ? null : 'Harga dan stok tetap kosong kalau Anda tidak menyebut angkanya.',
          editing ? null : 'Pilih Isi kolom formulir, lalu Simpan di katalog produk.',
        ]
      : [
          intro,
          line('Name', fill.name),
          line('Category', fill.productType),
          line('Brand', fill.brand),
          line('Supplier', fill.supplier),
          line('Variants', variantSummary),
          packageSummary ? `Packages: ${packageSummary}` : null,
          segmentSummary ? `Segment prices: ${segmentSummary}` : null,
          stockValues.length ? `Stock: ${stockValues.join(', ')}` : null,
          fill.description ? 'Description and brand are suggested from public product information. Edit them before you save.' : null,
          fill.supplier
            ? null
            : 'Supplier was left empty because it does not match a supplier you already have. No new supplier was created.',
          priced ? `Purchase or selling price is filled on ${priced} variant row${priced === 1 ? '' : 's'}.` : null,
          hasNumbers ? null : 'Price and stock stay empty unless you gave the numbers.',
          editing ? null : 'Use Fill form fields, then Save on the product form.',
        ];
  const reply = embedProductFillsInReply(lines.filter(Boolean).join('\n'), [fill]);
  return { reply, productFill: fill, productFills: [fill] };
}

export type { ProductCombinationFill };
