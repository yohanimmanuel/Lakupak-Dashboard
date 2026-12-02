export type SalesStockLevel = {
  packageType: string;
  packageQuantity: number;
  piecesPerPackage: number;
  pieces: number;
};

export type SalesOrderLine = {
  id: number;
  productName: string;
  productSku: string | null;
  variantName: string | null;
  image: string | null;
  packageType: string;
  packageQuantity: number;
  piecesPerPackage: number;
  pieces: number;
  freePieces?: number;
  subtotal: number;
};

export function linePieces(
  packageQuantity: number | null | undefined,
  piecesPerPackage: number | null | undefined,
): number {
  const quantity = Math.max(0, Math.trunc(packageQuantity ?? 0));
  const perPackage = piecesPerPackage && piecesPerPackage > 0 ? Math.trunc(piecesPerPackage) : 1;
  return quantity * perPackage;
}

export function isPieceStock(packageType: string, piecesPerPackage: number): boolean {
  if (piecesPerPackage <= 1) return true;
  return /^(piece|pieces|pcs|pc|satuan)$/i.test(packageType.trim());
}

export function stockLevelsFromLines(
  lines: Array<Pick<SalesOrderLine, 'packageType' | 'packageQuantity' | 'piecesPerPackage' | 'pieces'>>,
): SalesStockLevel[] {
  const grouped = new Map<string, SalesStockLevel>();
  for (const line of lines) {
    const packageType = line.packageType.trim() || 'Piece';
    const key = `${packageType.toLowerCase()}|${line.piecesPerPackage}`;
    const current = grouped.get(key);
    if (current) {
      current.packageQuantity += line.packageQuantity;
      current.pieces += line.pieces;
    } else {
      grouped.set(key, {
        packageType,
        packageQuantity: line.packageQuantity,
        piecesPerPackage: line.piecesPerPackage,
        pieces: line.pieces,
      });
    }
  }
  return [...grouped.values()];
}

export function mergeStockLevels(groups: SalesStockLevel[][]): SalesStockLevel[] {
  return stockLevelsFromLines(
    groups.flat().map((level) => ({
      packageType: level.packageType,
      packageQuantity: level.packageQuantity,
      piecesPerPackage: level.piecesPerPackage,
      pieces: level.pieces,
    })),
  );
}
