import { segmentPriceKey } from '@/utils/priceAnchorUtils';
import { normalizeStockLevels } from '@/utils/stockUtils';
import type { ProductFormFill } from '@/lib/lakuAi/productFormFill';
import { sanitizeProductFill } from '@/lib/lakuAi/productFormFill';
import type { Product, ProductVariantDefinition, VariantOption } from '@/types/product';

const STORAGE_KEY = 'laku-ai-product-fill';

export const PENDING_PRODUCT_FILL_EVENT = 'laku-ai-product-fill';

function parseFill(value: unknown): ProductFormFill | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as ProductFormFill;
  const fill = sanitizeProductFill(row);
  return fill.name ? fill : null;
}

export function writePendingProductFill(fill: ProductFormFill): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(sanitizeProductFill(fill)));
  } catch {
    // Navigation still opens the form; a blocked store only skips the fill.
  }
  window.dispatchEvent(new Event(PENDING_PRODUCT_FILL_EVENT));
}

export function readPendingProductFill(): ProductFormFill | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return parseFill(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function takePendingProductFill(): ProductFormFill | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    window.sessionStorage.removeItem(STORAGE_KEY);
    if (!raw) return null;
    return parseFill(JSON.parse(raw));
  } catch {
    return null;
  }
}

function stockNumber(value: string): number {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

/** Maps an AI product fill onto the add-product form. No id, so Save creates a new product. */
export function mapProductFillToProduct(fill: ProductFormFill): Product {
  const clean = sanitizeProductFill(fill);
  const variants: ProductVariantDefinition[] = clean.variants.map((variant, index) => ({
    variantType: variant.variantType,
    options: variant.options,
    position: index + 1,
  }));
  const variantOptions: VariantOption[] = clean.combinations.map((row, index) => {
    const variantName = Object.entries(row.attributes)
      .map(([type, option]) => `${type}: ${option}`)
      .join(' | ');
    const moq = Number.parseInt(row.moq, 10);
    return {
      id: index + 1,
      variantName: variantName || `Variant ${index + 1}`,
      attributes: row.attributes,
      sku: row.sku || undefined,
      purchasePrice: row.purchasePrice || '',
      sellingPrice: row.sellingPrice || '',
      moq: Number.isFinite(moq) && moq > 0 ? moq : undefined,
      segmentPrices: Object.fromEntries(
        Object.entries(row.segmentPrices)
          .map(([label, price]) => {
            const amount = Number(String(price).replace(/,/g, ''));
            return [segmentPriceKey(label), amount] as const;
          })
          .filter((entry) => entry[0] && Number.isFinite(entry[1]) && entry[1] > 0),
      ),
      stockQuantity: stockNumber(row.stockQuantity),
      lowStockThreshold: stockNumber(row.lowStockThreshold),
      stockStatus: 'In Stock',
      isDefault: index === 0,
      isActive: true,
    };
  });
  const returnDays = Number.parseInt(clean.returnPolicyDays, 10);
  return {
    productId: '',
    name: clean.name,
    description: clean.description,
    productType: clean.productType,
    brand: clean.brand,
    supplier: clean.supplier,
    status: clean.status,
    itemCategory: clean.itemCategory,
    images: [],
    halalCertified: clean.halalCertified,
    bpomApproved: clean.bpomApproved,
    originalProduct: clean.originalProduct,
    returnPolicyDays: Number.isFinite(returnDays) && returnDays >= 0 ? returnDays : undefined,
    sellingPriceUnit: clean.sellingPriceUnit,
    purchasePriceUnit: clean.purchasePriceUnit,
    stockLevels: normalizeStockLevels(
      clean.stockLevels.map((level) => ({
        name: level.name,
        piecesPerUnit: Number(level.piecesPerUnit),
        unitsPerPreviousLevel: Number(level.piecesPerUnit),
      })),
    ),
    variants: variants.length ? variants : undefined,
    variantOptions: variantOptions.length ? variantOptions : undefined,
  };
}

function attributeKey(attributes: Record<string, unknown> | undefined): string {
  return Object.entries(attributes ?? {})
    .map(([type, option]) => `${String(type).trim().toLowerCase()}=${String(option).trim().toLowerCase()}`)
    .sort()
    .join('|');
}

function definitionOptions(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => String(item).trim()).filter(Boolean);
}

/** Applies an AI fill onto a catalog product without adding a second copy of the same variant. */
export function mergeProductFillIntoProduct(existing: Product, fill: ProductFormFill): Product {
  const clean = sanitizeProductFill(fill);
  const patch = mapProductFillToProduct(clean);
  const currentDefs = (existing.variants ?? existing.variantDefinitions ?? []) as Array<{
    variantType?: string;
    options?: unknown;
    position?: number;
  }>;
  const mergedDefs: ProductVariantDefinition[] = [];
  const pushDef = (type: string, options: string[], position: number) => {
    const name = type.trim();
    if (!name) return;
    const found = mergedDefs.find((row) => row.variantType.toLowerCase() === name.toLowerCase());
    if (!found) {
      mergedDefs.push({ variantType: name, options: [...options], position });
      return;
    }
    for (const option of options) {
      if (!found.options.some((item) => item.toLowerCase() === option.toLowerCase())) found.options.push(option);
    }
  };
  currentDefs.forEach((def, index) => pushDef(String(def.variantType ?? ''), definitionOptions(def.options), def.position || index + 1));
  (patch.variants ?? []).forEach((def) => pushDef(def.variantType, def.options, def.position || mergedDefs.length + 1));

  const options = (existing.variantOptions ?? []).map((row) => ({
    ...row,
    attributes: { ...(row.attributes ?? {}) },
    segmentPrices: { ...(row.segmentPrices ?? {}) },
  }));
  clean.combinations.forEach((row, index) => {
    const patchOption = patch.variantOptions?.[index];
    const found = options.find((item) => attributeKey(item.attributes) === attributeKey(row.attributes));
    if (!found) {
      if (patchOption) {
        options.push({
          ...patchOption,
          attributes: { ...(patchOption.attributes ?? {}) },
          segmentPrices: { ...(patchOption.segmentPrices ?? {}) },
        });
      }
      return;
    }
    if (row.sellingPrice) found.sellingPrice = row.sellingPrice;
    if (row.purchasePrice) found.purchasePrice = row.purchasePrice;
    if (row.sku) found.sku = row.sku;
    if (row.stockQuantity.trim()) found.stockQuantity = stockNumber(row.stockQuantity);
    if (row.moq.trim()) {
      const moq = Number.parseInt(row.moq, 10);
      if (Number.isFinite(moq) && moq > 0) found.moq = moq;
    }
    if (patchOption?.segmentPrices) {
      found.segmentPrices = { ...(found.segmentPrices ?? {}), ...patchOption.segmentPrices };
    }
  });

  return {
    ...existing,
    name: existing.name || clean.name,
    description: existing.description || clean.description,
    productType: existing.productType || clean.productType,
    brand: existing.brand || clean.brand,
    supplier: existing.supplier || clean.supplier,
    itemCategory: existing.itemCategory || clean.itemCategory,
    status: existing.status,
    stockLevels: normalizeStockLevels([...(existing.stockLevels ?? []), ...(patch.stockLevels ?? [])]),
    variants: mergedDefs.length ? mergedDefs : existing.variants,
    variantDefinitions: mergedDefs.length ? mergedDefs : existing.variantDefinitions,
    variantOptions: options.length ? options : existing.variantOptions,
  };
}
