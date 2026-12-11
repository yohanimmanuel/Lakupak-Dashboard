/** Resolve an optional package price to a per-Piece price; blank overrides use the canonical price. */
export function resolveStockLevelUnitPrice(
  defaultUnitPrice: number,
  levelPrices: unknown,
  levelName: string,
  piecesPerUnit: number,
  enabled: boolean,
): number {
  if (!enabled || !levelPrices || typeof levelPrices !== 'object' || Array.isArray(levelPrices)) return defaultUnitPrice;
  const entry = (levelPrices as Record<string, unknown>)[levelName];
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return defaultUnitPrice;
  const raw = (entry as Record<string, unknown>).sellingPrice;
  if (raw === undefined || raw === null || raw === '') return defaultUnitPrice;
  const price = Number(raw);
  return Number.isFinite(price) && price > 0 && piecesPerUnit > 0 ? price / piecesPerUnit : defaultUnitPrice;
}

