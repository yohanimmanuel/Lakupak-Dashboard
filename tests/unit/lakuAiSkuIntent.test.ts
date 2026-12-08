import { describe, expect, it } from 'vitest';
import { classifyAssistantIntent } from '@/lib/lakuAi/intentRouter';

describe('Lakupak AI SKU count questions', () => {
  it.each([
    'How many SKUs are there?',
    'What is my total SKU count?',
    'How many variants do I have?',
    'Berapa total SKU saya?',
    'Ada berapa varian produk?',
  ])('routes "%s" to analysis', (message) => {
    expect(classifyAssistantIntent(message).kind).toBe('analysis');
  });
});
