import { describe, expect, it } from 'vitest';
import { normalizeStockLevels, validateStockLevels } from '@/utils/stockUtils';

describe('renamed base stock level in variation import', () => {
  it('preserves the display name while keeping one base unit equal to one piece', () => {
    const levels = normalizeStockLevels([
      { name: 'Sachet', piecesPerUnit: 1 },
      { name: 'Pack', piecesPerUnit: 48, unitsPerPreviousLevel: 48 },
      { name: 'Cartons', piecesPerUnit: 4320, unitsPerPreviousLevel: 90 },
    ]);
    expect(levels.map((level) => level.name)).toEqual(['Sachet', 'Pack', 'Cartons']);
    expect(levels.map((level) => level.piecesPerUnit)).toEqual([1, 48, 4320]);
    expect(validateStockLevels(levels)).toBeNull();
  });

  it('rejects a base quantity other than one', () => {
    expect(validateStockLevels([{ name: 'Sachet', piecesPerUnit: 2 }])).not.toBeNull();
  });

  it('rejects duplicate stock level names', () => {
    expect(validateStockLevels([
      { name: 'Sachet', piecesPerUnit: 1 },
      { name: 'sachet', piecesPerUnit: 12, unitsPerPreviousLevel: 12 },
    ])).toMatch(/duplicated/i);
  });
});
