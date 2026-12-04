import { describe, expect, it } from 'vitest';
import { parseSupplierDraft, parseCampaignDraft, stripAiDraftJson } from '@/lib/lakuAi/aiDraftParsing';

describe('AI supplier and campaign draft parsing', () => {
  it('parses supplier creation without inventing fields', () => {
    expect(parseSupplierDraft('Draft: {"createSupplier":{"supplierName":"PT ABC","phone":"123"}}')).toMatchObject({
      supplierName: 'PT ABC', phone: '123', address: '',
    });
  });
  it('parses campaign creation while preserving requested copy', () => {
    expect(parseCampaignDraft('{"createCampaign":{"title":"December Sale","discountText":"5% off"}}')).toMatchObject({
      title: 'December Sale', discountText: '5% off',
    });
  });
  it('preserves explanatory text and unrelated JSON when stripping draft payloads', () => {
    const raw = 'Prepared the supplier. {"createSupplier":{"supplierName":"PT ABC"}} Continue with review.';
    expect(stripAiDraftJson(raw)).toBe('Prepared the supplier.  Continue with review.');
    expect(stripAiDraftJson('Metrics: {"total":4}')).toBe('Metrics: {"total":4}');
  });
  it('does not fabricate an empty supplier or campaign', () => {
    expect(parseSupplierDraft('{"createSupplier":{}}')).toBeNull();
    expect(parseCampaignDraft('{"createCampaign":{}}')).toBeNull();
  });
});
