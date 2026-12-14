import { describe, expect, it } from 'vitest';
import { classifyClientSignals } from '@/lib/clientMatching/signals';

describe('manual Buyer match scoring', () => {
  it('matches store names regardless of capitalization', () => {
    const result = classifyClientSignals({
      incomingStoreName: 'Zaskia pasar tambak wedi',
      existingStoreName: 'ZASKIA PASAR TAMBAK WEDI',
    });
    expect(result.signals).toContain('store_match');
    expect(result.score).toBe(25);
  });
  it('does not imply a match when no identity signals are present', () => {
    const result = classifyClientSignals({
      incomingStoreName: 'Zaskia pasar tambak wedi',
      existingStoreName: 'Different store',
    });
    expect(result.score).toBe(0);
  });
});
