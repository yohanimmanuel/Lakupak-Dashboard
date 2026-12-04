import { describe, expect, it } from 'vitest';
import { buildAiFormActions, validateAiFormActions } from '@/lib/lakuAi/aiActionContract';
import { messageRequestsRecordDelete } from '@/lib/lakuAi/crudFormRules';

describe('Lakupak AI form contract (no SaaS mutations)', () => {
  it('keeps buyer update identity and payload unchanged', () => {
    const buyer = { buyerId: 'B-123', storeName: 'Warung Indah', subChannel: 'Minimarket' };
    const actions = buildAiFormActions({ prospectFills: [buyer] });
    expect(actions).toEqual([{ type: 'form_fill', module: 'buyer', operation: 'update', payload: buyer }]);
    expect(actions[0].payload).toBe(buyer);
  });

  it('identifies new products without inventing an ID', () => {
    const product = { name: 'Indomie', existingProductCode: '', combinations: [] };
    expect(buildAiFormActions({ productFills: [product] })).toEqual([
      { type: 'form_fill', module: 'product', operation: 'create', payload: product },
    ]);
  });

  it('does not guess sales update identities', () => {
    const actions = buildAiFormActions({ salesAgentFills: [{ name: 'Andi' }] });
    expect(actions[0].operation).toBe('review');
  });

  it('rejects deletion or arbitrary action types', () => {
    expect(validateAiFormActions([{ type: 'delete', module: 'buyer', operation: 'delete', payload: { buyerId: 'B-123' } }])).toEqual([]);
    expect(validateAiFormActions([{ type: 'form_fill', module: 'unknown', operation: 'create', payload: {} }])).toEqual([]);
  });

  it('never mutates original form payloads', () => {
    const original = Object.freeze({ offerName: 'Discount', existingOfferId: 'O-1' });
    expect(buildAiFormActions({ offerFills: [original] })[0].payload).toBe(original);
  });
});

describe('AI deletion refusal', () => {
  it.each([
    'delete buyer Yohan',
    'hapus produk Indomie',
    'remove supplier ABC',
    'delete campaign December',
    'hapus pesanan 123',
    'destroy automation follow-up',
  ])('recognizes record deletion: %s', (message) => {
    expect(messageRequestsRecordDelete(message)).toBe(true);
  });

  it.each([
    'remove the discount from offer ABC',
    'hapus harga dari produk Indomie',
    'update buyer Yohan subchannel',
    'analyse my product sales',
  ])('does not block a non-deletion task: %s', (message) => {
    expect(messageRequestsRecordDelete(message)).toBe(false);
  });
});
