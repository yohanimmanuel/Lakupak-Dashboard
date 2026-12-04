/**
 * AI capability registry. Only expose actions with an existing, verified
 * form-fill adapter. Do not imply that a SaaS form is AI-integrated merely
 * because its GraphQL mutations exist.
 */
export type AiBusinessModule =
  | 'buyers' | 'suppliers' | 'products' | 'orders'
  | 'offer_rates' | 'offer_campaigns' | 'sales_agents' | 'sales_teams';

export type AiCapability = {
  module: AiBusinessModule;
  create: boolean;
  update: boolean;
  read: boolean;
  formAdapter: string | null;
};

export const AI_MODULE_CAPABILITIES: readonly AiCapability[] = [
  { module: 'buyers', create: true, update: true, read: true, formAdapter: 'prospect' },
  { module: 'suppliers', create: true, update: false, read: true, formAdapter: 'supplier' },
  { module: 'products', create: true, update: true, read: true, formAdapter: 'product' },
  { module: 'orders', create: false, update: false, read: true, formAdapter: null },
  { module: 'offer_rates', create: true, update: true, read: true, formAdapter: 'offer' },
  { module: 'offer_campaigns', create: true, update: false, read: true, formAdapter: 'campaign' },
  { module: 'sales_agents', create: true, update: false, read: true, formAdapter: 'sales_agent' },
  { module: 'sales_teams', create: true, update: false, read: true, formAdapter: 'sales_team' },
] as const;

export function canAiPrepareForm(module: AiBusinessModule, operation: 'create' | 'update' | 'delete'): boolean {
  if (operation === 'delete') return false;
  const capability = AI_MODULE_CAPABILITIES.find((item) => item.module === module);
  return Boolean(capability?.formAdapter && capability[operation]);
}
