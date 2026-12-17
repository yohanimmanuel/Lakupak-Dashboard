import * as XLSX from 'xlsx';
import type { Product, StockLevel, VariantOption } from '@/types/product';

type ExportVariant = Pick<VariantOption, 'attributes' | 'variantName' | 'sku' | 'sellingPrice' | 'purchasePrice' | 'moq' | 'moqByStockLevel' | 'stockQuantity' | 'lowStockThreshold' | 'stockStatus'>;
type ExportProduct = Pick<Product, 'name' | 'productId' | 'variantDefinitions' | 'stockLevels' | 'sellingPriceUnit' | 'purchasePriceUnit'> & { variantOptions?: ExportVariant[] };

export function formatSkuVariants(variant: Pick<VariantOption, 'attributes' | 'variantName'>): string {
  const entries = Object.entries(variant.attributes ?? {}).filter(([type, value]) => type.trim() && String(value ?? '').trim() && String(value).trim() !== 'None');
  return entries.length
    ? entries.map(([type, value]) => `${type}: ${value}`).join(' | ')
    : (variant.variantName ?? '');
}

const safeRatio = (level: StockLevel) => Number(level.piecesPerUnit) > 0 ? Number(level.piecesPerUnit) : 1;
const priceNumber = (value: string | number | undefined, multiplier = 1) => {
  const n = Number(value);
  return Number.isFinite(n) ? n * multiplier : '';
};

export function skuLevelMoq(variant: Pick<VariantOption, 'moq' | 'moqByStockLevel'>, level: StockLevel, index: number): number | string {
  return index === 0 ? (variant.moq ?? '') : (variant.moqByStockLevel?.[level.name] ?? '');
}

export function exportProductSkus(products: ExportProduct[], filename: string) {
  const maxLevels = Math.max(1, ...products.map(product => Math.max(1, product.stockLevels?.length ?? 0)));
  const stockHeaders = Array.from({ length: maxLevels }, (_, i) =>
    [i === 0 ? 'Stock Type' : `Stock Type ${i + 1}`, i === 0 ? 'Stock Quantity' : `Stock Quantity ${i + 1}`, `MOQ ${i + 1}`],
  ).flat();
  const headers = ['Product Name', 'Variants', 'SKU', 'Selling Price', 'Purchase Price', ...stockHeaders, 'Low Stock Threshold', 'Status'];
  const rows = products.flatMap(product => (product.variantOptions ?? []).map(variant => {
    const levels = product.stockLevels?.length ? product.stockLevels : [{ name: 'Pieces', piecesPerUnit: 1 }];
    const quantities = levels.flatMap((level, index) => [level.name, variant.stockQuantity / safeRatio(level), skuLevelMoq(variant, level, index)]);
    return [
      product.name,
      formatSkuVariants(variant),
      variant.sku ?? '',
      priceNumber(variant.sellingPrice, product.sellingPriceUnit ? (levels.find(level => level.name === product.sellingPriceUnit)?.piecesPerUnit ?? 1) : 1),
      priceNumber(variant.purchasePrice, product.purchasePriceUnit ? (levels.find(level => level.name === product.purchasePriceUnit)?.piecesPerUnit ?? 1) : 1),
      ...quantities,
      ...Array.from({ length: (maxLevels - levels.length) * 3 }, () => ''),
      variant.lowStockThreshold,
      variant.stockStatus,
    ];
  }));
  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  const sellingHeader = XLSX.utils.encode_cell({ r: 0, c: 3 });
  const purchaseHeader = XLSX.utils.encode_cell({ r: 0, c: 4 });
  if (ws[sellingHeader]) ws[sellingHeader].c = [{ a: 'Lakupak', t: 'Selling prices use the configured selling price unit for each product.' }];
  if (ws[purchaseHeader]) ws[purchaseHeader].c = [{ a: 'Lakupak', t: 'Purchase prices use the configured purchase price unit for each product.' }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'SKUs');
  XLSX.writeFile(wb, filename);
}
