import { describe, expect, it } from 'vitest';
import { classifyAiIntent } from '@/lib/lakuAi/aiIntentRouter';

describe('AI intent preflight', () => {
  it.each([
    ['delete buyer Yohan', 'reject_delete'],
    ['hapus produk Indomie', 'reject_delete'],
    ['remove supplier ABC', 'reject_delete'],
    ['can you add a subchannel in the buyer Yohan', 'buyer_update'],
    ['update product Indomie', 'product'],
    ['create offer 5 percent', 'offer'],
    ['create sales agent Andi', 'sales'],
    ['analyse my product sales', 'analysis'],
    ['how many buyers ordered last month?', 'analysis'],
    ['create automation for low stock', 'workflow'],
  ] as const)('%s -> %s', (message, expected) => {
    expect(classifyAiIntent(message)).toBe(expected);
  });

  it('prioritizes canvas context over ordinary form routing', () => {
    expect(classifyAiIntent('add product condition', true)).toBe('workflow');
  });

  it('does not classify removal of a field as record deletion', () => {
    expect(classifyAiIntent('remove the discount from offer ABC')).not.toBe('reject_delete');
  });
});
