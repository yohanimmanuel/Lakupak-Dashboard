/**
 * AI-only presentation contract. This layer never executes SaaS mutations.
 * Module-specific form payloads remain authoritative and are only transported.
 */
export type AiFormModule = 'buyer' | 'product' | 'offer' | 'sales_agent' | 'sales_team' | 'supplier' | 'campaign';
export type AiFormAction = {
  type: 'form_fill';
  module: AiFormModule;
  operation: 'create' | 'update' | 'review';
  payload: Record<string, unknown>;
};

type LegacyFills = {
  prospectFills?: unknown[];
  productFills?: unknown[];
  offerFills?: unknown[];
  salesAgentFills?: unknown[];
  salesTeamFills?: unknown[];
  supplierFills?: unknown[];
  campaignFills?: unknown[];
};

const modules: ReadonlyArray<{ key: keyof LegacyFills; module: AiFormModule; id: string }> = [
  { key: 'prospectFills', module: 'buyer', id: 'buyerId' },
  { key: 'productFills', module: 'product', id: 'existingProductCode' },
  { key: 'offerFills', module: 'offer', id: 'existingOfferId' },
  { key: 'salesAgentFills', module: 'sales_agent', id: '' },
  { key: 'salesTeamFills', module: 'sales_team', id: '' },
  { key: 'supplierFills', module: 'supplier', id: '' },
  { key: 'campaignFills', module: 'campaign', id: '' },
];

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Adapter for existing fills: no business rules or field values are changed. */
export function buildAiFormActions(fills: LegacyFills): AiFormAction[] {
  const actions: AiFormAction[] = [];
  for (const entry of modules) {
    for (const payload of fills[entry.key] ?? []) {
      if (!isObject(payload)) continue;
      actions.push({
        type: 'form_fill',
        module: entry.module,
        // Sales forms lack an existing-record ID; leave operation unresolved.
        operation: entry.module === 'supplier' || entry.module === 'campaign'
          ? 'create'
          : !entry.id ? 'review' : typeof payload[entry.id] === 'string' && String(payload[entry.id]).trim()
            ? 'update' : 'create',
        payload,
      });
    }
  }
  return actions;
}

/** Reject unsupported actions at the server boundary, including deletion. */
export function validateAiFormActions(value: unknown): AiFormAction[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is AiFormAction =>
    isObject(item) &&
    item.type === 'form_fill' &&
    modules.some((entry) => entry.module === item.module) &&
    (item.operation === 'create' || item.operation === 'update' || item.operation === 'review') &&
    isObject(item.payload)
  );
}
