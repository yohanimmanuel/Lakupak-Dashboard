import * as XLSX from 'xlsx';
import type { Product, StockLevel, VariantOption } from '@/types/product';

type ExportVariant = Pick<VariantOption, 'attributes' | 'variantName' | 'sku' | 'sellingPrice' | 'purchasePrice' | 'moq' | 'stockQuantity' | 'lowStockThreshold' | 'stockStatus'>;
type ExportProduct = Pick<Product, 'name' | 'productId' | 'variantDefinitions' | 'stockLevels' | 'sellingPriceUnit' | 'purchasePriceUnit'> & { variantOptions?: ExportVariant[] };

const safeRatio = (level: StockLevel) => Number(level.piecesPerUnit) > 0 ? Number(level.piecesPerUnit) : 1;
const priceNumber = (value: string | number | undefined) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : '';
};

export function exportProductSkus(products: ExportProduct[], filename: string) {
  const variantTypes = Array.from(new Set(products.flatMap(product =>
    (product.variantDefinitions ?? []).map(def => def.variantType).filter(Boolean),
  )));
  const maxLevels = Math.max(1, ...products.map(product => Math.max(1, product.stockLevels?.length ?? 0)));
  const stockHeaders = Array.from({ length: maxLevels }, (_, i) =>
    [i === 0 ? 'Stock Type' : `Stock Type ${i + 1}`, i === 0 ? 'Stock Quantity' : `Stock Quantity ${i + 1}`],
  ).flat();
  const headers = ['Product Name', ...variantTypes, 'SKU', 'Selling Price', 'Purchase Price', 'MOQ', ...stockHeaders, 'Low Stock Threshold', 'Status'];
  const rows = products.flatMap(product => (product.variantOptions ?? []).map(variant => {
    const levels = product.stockLevels?.length ? product.stockLevels : [{ name: 'Pieces', piecesPerUnit: 1 }];
    const quantities = levels.flatMap(level => [level.name, variant.stockQuantity / safeRatio(level)]);
    return [
      product.name,
      ...variantTypes.map(type => variant.attributes?.[type] ?? (variantTypes.length === 1 ? variant.variantName : '')),
      variant.sku ?? '',
      priceNumber(variant.sellingPrice),
      priceNumber(variant.purchasePrice),
      variant.moq ?? '',
      ...quantities,
      ...Array.from({ length: (maxLevels - levels.length) * 2 }, () => ''),
      variant.lowStockThreshold,
      variant.stockStatus,
    ];
  }));
  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'SKUs');
  XLSX.writeFile(wb, filename);
}
