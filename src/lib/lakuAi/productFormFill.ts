/** Client-safe product fill helpers. Do not import server-only modules here. */

export type ProductVariantFill = {
  variantType: string;
  options: string[];
};

export type ProductStockLevelFill = {
  name: string;
  piecesPerUnit: string;
};

export type ProductCombinationFill = {
  attributes: Record<string, string>;
  sku: string;
  purchasePrice: string;
  sellingPrice: string;
  /** Selling price by market segment label. Keys are matched to the distributor's segments later. */
  segmentPrices: Record<string, string>;
  moq: string;
  stockQuantity: string;
  lowStockThreshold: string;
};

export type ProductFormFill = {
  name: string;
  description: string;
  productType: string;
  brand: string;
  supplier: string;
  itemCategory: string;
  status: 'Draft' | 'Published';
  /** Catalog productId when this fill updates a product the distributor already has. */
  existingProductCode: string;
  existingStatus: '' | 'Draft' | 'Published';
  halalCertified: boolean;
  bpomApproved: boolean;
  originalProduct: boolean;
  returnPolicyDays: string;
  sellingPriceUnit: string;
  purchasePriceUnit: string;
  /** Extra packages besides Pieces. piecesPerUnit is how many pieces one package holds. */
  stockLevels: ProductStockLevelFill[];
  variants: ProductVariantFill[];
  combinations: ProductCombinationFill[];
};

const PRODUCTS_MARK = '<!--laku-products:';
const PRODUCTS_STRIP = /\n*<!--laku-products:[\s\S]*?-->\s*/g;

function clip(value: unknown, max: number): string {
  return String(value ?? '')
    .trim()
    .slice(0, max);
}

function asBool(value: unknown): boolean {
  return value === true || value === 'true' || value === 1 || value === '1';
}

function cleanOptions(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const options: string[] = [];
  for (const item of value) {
    const name = clip(item, 80);
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    options.push(name);
    if (options.length >= 20) break;
  }
  return options;
}

function cleanStockLevels(value: unknown): ProductStockLevelFill[] {
  if (!Array.isArray(value)) return [];
  const levels: ProductStockLevelFill[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    const row = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
    const name = clip(row.name, 40);
    const pieces = String(row.piecesPerUnit ?? row.unitsPerPreviousLevel ?? '').replace(/[^\d]/g, '');
    const count = Number(pieces);
    if (!name || name.toLowerCase() === 'pieces') continue;
    if (!Number.isSafeInteger(count) || count < 2 || count > 100000) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    levels.push({ name, piecesPerUnit: String(count) });
    if (levels.length >= 4) break;
  }
  return levels;
}

function cleanSegmentPrices(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const prices: Record<string, string> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    const label = clip(key, 100);
    const price = clip(raw, 24).replace(/[^\d.,]/g, '');
    if (!label || !price) continue;
    prices[label] = price;
    if (Object.keys(prices).length >= 12) break;
  }
  return prices;
}

function mergeVariantFills(variants: ProductVariantFill[]): ProductVariantFill[] {
  const merged: ProductVariantFill[] = [];
  for (const variant of variants) {
    const existing = merged.find((row) => row.variantType.toLowerCase() === variant.variantType.toLowerCase());
    if (!existing) {
      merged.push({ variantType: variant.variantType, options: [...variant.options] });
      continue;
    }
    for (const option of variant.options) {
      if (existing.options.some((item) => item.toLowerCase() === option.toLowerCase())) continue;
      existing.options.push(option);
    }
  }
  return merged.slice(0, 4);
}

function combinationKey(attributes: Record<string, string>): string {
  return Object.entries(attributes)
    .map(([type, option]) => `${type.toLowerCase()}=${option.toLowerCase()}`)
    .sort()
    .join('|');
}

function mergeCombinationFills(rows: ProductCombinationFill[]): ProductCombinationFill[] {
  const merged: ProductCombinationFill[] = [];
  for (const row of rows) {
    const key = combinationKey(row.attributes);
    const existing = merged.find((item) => combinationKey(item.attributes) === key);
    if (!existing) {
      merged.push({ ...row, attributes: { ...row.attributes }, segmentPrices: { ...row.segmentPrices } });
      continue;
    }
    existing.sku = existing.sku || row.sku;
    existing.purchasePrice = existing.purchasePrice || row.purchasePrice;
    existing.sellingPrice = existing.sellingPrice || row.sellingPrice;
    existing.moq = existing.moq || row.moq;
    existing.stockQuantity = existing.stockQuantity || row.stockQuantity;
    existing.lowStockThreshold = existing.lowStockThreshold || row.lowStockThreshold;
    existing.segmentPrices = { ...existing.segmentPrices, ...row.segmentPrices };
  }
  return merged.slice(0, 40);
}

function cleanAttributes(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const attributes: Record<string, string> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    const type = clip(key, 40);
    const option = clip(raw, 80);
    if (!type || !option) continue;
    attributes[type] = option;
    if (Object.keys(attributes).length >= 6) break;
  }
  return attributes;
}

export function sanitizeProductFill(fill: ProductFormFill): ProductFormFill {
  const variants = mergeVariantFills(
    (fill.variants ?? [])
      .map((variant) => ({
        variantType: clip(variant.variantType, 40),
        options: cleanOptions(variant.options),
      }))
      .filter((variant) => variant.variantType && variant.options.length > 0),
  );
  const combinations = mergeCombinationFills(
    (fill.combinations ?? [])
      .map((row) => ({
        attributes: cleanAttributes(row.attributes),
        sku: clip(row.sku, 64),
        purchasePrice: clip(row.purchasePrice, 24),
        sellingPrice: clip(row.sellingPrice, 24),
        segmentPrices: cleanSegmentPrices(row.segmentPrices),
        moq: clip(row.moq, 12),
        stockQuantity: clip(row.stockQuantity, 12),
        lowStockThreshold: clip(row.lowStockThreshold, 12),
      }))
      .filter((row) => Object.keys(row.attributes).length > 0),
  );
  const status = fill.status === 'Published' ? 'Published' : 'Draft';
  const existingStatus = fill.existingStatus === 'Published' ? 'Published' : fill.existingStatus === 'Draft' ? 'Draft' : '';
  return {
    name: clip(fill.name, 200),
    description: clip(fill.description, 2000),
    productType: clip(fill.productType, 80),
    brand: clip(fill.brand, 120),
    supplier: clip(fill.supplier, 120),
    itemCategory: clip(fill.itemCategory, 120),
    status,
    existingProductCode: clip(fill.existingProductCode, 64),
    existingStatus,
    halalCertified: fill.halalCertified === true,
    bpomApproved: fill.bpomApproved === true,
    originalProduct: fill.originalProduct !== false,
    returnPolicyDays: clip(fill.returnPolicyDays, 4),
    sellingPriceUnit: clip(fill.sellingPriceUnit, 40) || 'Pieces',
    purchasePriceUnit: clip(fill.purchasePriceUnit, 40) || 'Pieces',
    stockLevels: cleanStockLevels(fill.stockLevels),
    variants,
    combinations,
  };
}

export function productFillFromJson(value: unknown): ProductFormFill | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (row.ready !== true) return null;
  const name = clip(row.name, 200);
  if (!name) return null;
  const variants = Array.isArray(row.variants)
    ? row.variants.map((item) => {
        const variant = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
        const single =
          variant.variantName != null || variant.name != null || variant.option != null
            ? [variant.variantName ?? variant.name ?? variant.option]
            : [];
        return {
          variantType: clip(variant.variantType ?? variant.type, 40),
          options: cleanOptions(variant.options ?? single),
        };
      })
    : [];
  const combinations = Array.isArray(row.combinations)
    ? row.combinations.map((item) => {
        const combo = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
        return {
          attributes: cleanAttributes(combo.attributes),
          sku: clip(combo.sku, 64),
          purchasePrice: clip(combo.purchasePrice, 24),
          sellingPrice: clip(combo.sellingPrice, 24),
          segmentPrices: cleanSegmentPrices(combo.segmentPrices),
          moq: clip(combo.moq, 12),
          stockQuantity: clip(combo.stockQuantity, 12),
          lowStockThreshold: clip(combo.lowStockThreshold, 12),
        };
      })
    : [];
  return sanitizeProductFill({
    name,
    description: clip(row.description, 2000),
    productType: clip(row.productType ?? row.category, 80),
    brand: clip(row.brand, 120),
    supplier: clip(row.supplier, 120),
    itemCategory: clip(row.itemCategory ?? row.catalogName, 120),
    status: row.status === 'Published' ? 'Published' : 'Draft',
    existingProductCode: '',
    existingStatus: '',
    halalCertified: asBool(row.halalCertified),
    bpomApproved: asBool(row.bpomApproved),
    originalProduct: row.originalProduct === false ? false : true,
    returnPolicyDays: clip(row.returnPolicyDays, 4),
    sellingPriceUnit: clip(row.sellingPriceUnit, 40),
    purchasePriceUnit: clip(row.purchasePriceUnit, 40),
    stockLevels: cleanStockLevels(row.stockLevels),
    variants,
    combinations,
  });
}

export function embedProductFillsInReply(text: string, fills: ProductFormFill[]): string {
  const visible = text.replace(PRODUCTS_STRIP, '').trim();
  const clean = fills.map(sanitizeProductFill).filter((row) => row.name).slice(0, 3);
  if (!clean.length) return visible;
  return `${visible}\n\n${PRODUCTS_MARK}${JSON.stringify(clean)}-->`;
}

export function extractProductFillsFromReply(text: string): {
  text: string;
  productFills: ProductFormFill[];
} {
  const match = text.match(/<!--laku-products:([\s\S]*?)-->/);
  const visible = text.replace(PRODUCTS_STRIP, '').trim();
  if (!match) return { text: visible, productFills: [] };
  try {
    const parsed = JSON.parse(match[1]) as unknown;
    if (!Array.isArray(parsed)) return { text: visible, productFills: [] };
    const productFills = parsed
      .map((row) => sanitizeProductFill(row as ProductFormFill))
      .filter((row) => row.name)
      .slice(0, 3);
    return { text: visible, productFills };
  } catch {
    return { text: visible, productFills: [] };
  }
}
